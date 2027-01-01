import './champSelect.css';
import { randomChampion } from '../net/champSelect';
import type { SeatView, SelectState } from '../net/protocol';
import { PLAYABLE, SUMMONERS, SUMMONER_IDS, SUMMONER_SLOTS, type SummonerId, type SummonerSlot } from '../sim/defs';
import { t, tName } from './i18n';
import { copyText, roomLink } from './roomLink';
import type { Lobby } from './session';
import { saveSettings, type Settings } from './settings';
import { phoneIcon } from './phoneIcon';
import { sfx } from './sfx';
import { SPELL_GLYPHS } from './spellGlyphs';
import { COLORS, SUMMONER_COLORS } from './theme';
import { Showcase, renderPortraits, type PortraitKind } from './three/showcase';

/** Seconds between everyone locking in and the loading screen. */
const LOCK_BEAT = 1.3;

/** A die, for the Random tile. */
const DIE = `<svg viewBox="0 0 48 48"><rect x="6" y="6" width="36" height="36" rx="7"/>${[[15, 15], [33, 15], [24, 24], [15, 33], [33, 33]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.6"/>`).join('')}</svg>`;

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

function spellIcon(id: SummonerId | null): HTMLElement {
  const el = document.createElement('span');
  el.className = 'cs-spell';
  if (!id) {
    el.classList.add('hidden');
    return el;
  }
  el.style.setProperty('--c', hex(SUMMONER_COLORS[id]));
  el.innerHTML = `<svg viewBox="0 0 24 24"><path d="${SPELL_GLYPHS[id]}"/></svg>`;
  el.title = tName(SUMMONERS[id].name);
  return el;
}

const champName = (id: string | null) => {
  const def = PLAYABLE.find((c) => c.id === id);
  return def ? tName(def.name) : '';
};
const isRanged = (id: string) => (PLAYABLE.find((c) => c.id === id)?.attackProjectileSpeed ?? 0) > 0;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

type Portraits = Record<'blue' | 'red', Record<string, Partial<Record<PortraitKind, string>>>>;

/**
 * LoL-style champion select over a Lobby: finding a match, then a blind pick with a timer
 * (your card on the left, the hidden enemy on the right, the grid in the middle and LOCK IN
 * at the bottom), then the loading screen that reveals both picks.
 */
export class ChampSelectScreen {
  private readonly root = el('div', 'cs');
  private readonly showcase: Showcase;
  private readonly timer = el('div', 'cs-timer');
  private readonly bar = el('i');
  private readonly title = el('h1', 'cs-title', t().cs.choose);
  private readonly ally = el('aside', 'cs-team cs-ally');
  private readonly enemy = el('aside', 'cs-team cs-enemy');
  private readonly grid = el('div', 'cs-grid');
  private readonly search = el('input', 'cs-search');
  private readonly lock = el('button', 'cs-lock', t().cs.lockIn);
  private readonly spellButtons = el('div', 'cs-spell-buttons');
  private readonly picker = el('div', 'cs-spell-picker');
  private readonly waiting = el('div', 'cs-waiting');
  private readonly mode = el('div', 'cs-mode', t().cs.blindPick);
  /** Code rooms: the starting level, which only the room's creator chose. */
  private readonly level = el('div', 'cs-level');
  private readonly elapsed = el('div', 'cs-elapsed', '0:00');
  private readonly offline = el('div', 'cs-offline', `${t().status.connectionLost} · ${t().status.reconnecting}`);
  private readonly loading = el('div', 'cs-loading');
  private readonly loadingTitle = el('div', 'cs-ltitle');
  /** How much this page has loaded, in percent. */
  private loaded = 0;
  private readonly tiles = new Map<string, HTMLButtonElement>();
  private readonly randomTile = el('button', 'cs-tile cs-random');
  /** Practice: the bot's card, and the champions you can set it to play. */
  private readonly enemyCard = el('div', 'cs-card-slot');
  private readonly opponents = el('div', 'cs-opponents');
  private readonly opponentTiles = new Map<string, HTMLButtonElement>();
  private opponentSynced = false;
  private portraits: Portraits = { blue: {}, red: {} };
  private filter: 'all' | 'melee' | 'ranged' = 'all';
  private state: SelectState | null = null;
  private lastPhase: SelectState['phase'] | null = null;
  private lastSecond = -1;
  private wasLocked = false;
  private pickerSlot: SummonerSlot | null = null;
  private readonly started = performance.now();
  private readonly clock: ReturnType<typeof setInterval>;

  constructor(
    private readonly lobby: Lobby,
    private readonly settings: Settings,
    private readonly onCancel: () => void,
  ) {
    this.showcase = new Showcase(COLORS.blue);
    this.showcase.canvas.className = 'cs-splash';
    const embers = el('div', 'cs-embers');
    for (let i = 0; i < 26; i++) {
      const e = el('i');
      e.style.left = `${Math.random() * 100}%`;
      e.style.setProperty('--d', `${7 + Math.random() * 8}s`);
      e.style.setProperty('--delay', `${-Math.random() * 12}s`);
      e.style.setProperty('--drift', `${(Math.random() - 0.5) * 160}px`);
      embers.append(e);
    }
    this.enemy.append(el('div', 'cs-side-label', t().hud.enemy), this.enemyCard, this.opponentPanel());
    this.root.append(this.showcase.canvas, el('div', 'cs-vignette'), embers, this.header(), this.ally, this.enemy, this.gridPanel(), this.bottom(), this.picker, this.waitingPanel(), this.loading, this.offline);
    this.offline.setAttribute('role', 'status');
    this.offline.hidden = this.picker.hidden = true;
    lobby.onLink?.((up) => (this.offline.hidden = up));
    this.loading.hidden = true;
    document.body.append(this.root);

    void Promise.all([renderPortraits(PLAYABLE.map((c) => c.id), COLORS.blue), renderPortraits(PLAYABLE.map((c) => c.id), COLORS.red)])
      .then(([blue, red]) => {
        this.portraits = { blue, red };
        this.fillTiles();
        if (this.state) this.render(this.state);
      })
      .catch((err) => console.warn('Champion portraits failed', err));

    this.clock = setInterval(() => {
      const s = Math.floor((performance.now() - this.started) / 1000);
      this.elapsed.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }, 250);
    lobby.onSelect((state) => this.render(state));
    if (lobby.selectState) this.render(lobby.selectState);
    window.addEventListener('keydown', this.onKey);
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') this.picker.hidden = true;
    if (e.key === 'Enter' && document.activeElement !== this.search && !this.lock.disabled) this.lock.click();
  };

  private header(): HTMLElement {
    const top = el('header', 'cs-top');
    const bar = el('div', 'cs-bar');
    bar.append(this.bar);
    top.append(this.mode, this.title, this.timer, bar);
    return top;
  }

  private gridPanel(): HTMLElement {
    const panel = el('section', 'cs-grid-panel');
    const filters = el('div', 'cs-filters');
    const tabs: [typeof this.filter, string][] = [['all', t().cs.all], ['melee', t().melee], ['ranged', t().ranged]];
    for (const [value, label] of tabs) {
      const tab = el('button', 'cs-tab', label);
      tab.type = 'button';
      tab.classList.toggle('on', value === this.filter);
      tab.addEventListener('click', () => {
        this.filter = value;
        filters.querySelectorAll('.cs-tab').forEach((b) => b.classList.toggle('on', b === tab));
        this.applyFilter();
      });
      filters.append(tab);
    }
    this.search.placeholder = t().cs.search;
    this.search.addEventListener('input', () => this.applyFilter());
    filters.append(this.search);
    this.setupRandomTile();
    this.grid.append(this.randomTile);
    for (const champ of PLAYABLE) {
      const tile = el('button', 'cs-tile');
      tile.type = 'button';
      tile.dataset.champ = champ.id;
      const face = el('div', 'cs-face');
      face.append(el('span', 'cs-fallback', tName(champ.name).slice(0, 1)));
      tile.append(face, el('div', 'cs-name', tName(champ.name)));
      tile.addEventListener('mouseenter', () => sfx.hover());
      tile.addEventListener('click', () => {
        if (this.state?.you?.locked) return;
        sfx.select();
        this.lobby.pick({ champ: champ.id });
      });
      this.tiles.set(champ.id, tile);
      this.grid.append(tile);
    }
    panel.append(filters, this.grid);
    return panel;
  }

  /** LoL's Random: hovers another champion on every press. You still lock in yourself. */
  private setupRandomTile(): void {
    const tile = this.randomTile;
    tile.type = 'button';
    const face = el('div', 'cs-face');
    face.innerHTML = DIE;
    tile.append(face, el('div', 'cs-name', t().cs.random));
    tile.addEventListener('mouseenter', () => sfx.hover());
    tile.addEventListener('click', () => {
      const you = this.state?.you;
      if (!you || you.locked) return;
      sfx.select();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        face.firstElementChild!.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(360deg)' }], { duration: 350, easing: 'ease-out' });
      }
      this.lobby.pick({ champ: randomChampion(you.champ) });
    });
  }

  /** Practice only: a row of champions to choose for the bot, under its card. */
  private opponentPanel(): HTMLElement {
    this.opponents.hidden = true;
    const row = el('div', 'cs-opponent-row');
    for (const champ of PLAYABLE) {
      const tile = el('button', 'cs-opponent');
      tile.type = 'button';
      tile.dataset.champ = champ.id;
      tile.title = tName(champ.name);
      tile.append(el('span', 'cs-fallback', tName(champ.name).slice(0, 1)));
      tile.addEventListener('mouseenter', () => sfx.hover());
      tile.addEventListener('click', () => this.chooseOpponent(champ.id));
      this.opponentTiles.set(champ.id, tile);
      row.append(tile);
    }
    this.opponents.append(el('div', 'cs-opponent-label', t().cs.opponent), row);
    return this.opponents;
  }

  private chooseOpponent(id: string): void {
    sfx.select();
    this.settings.practiceOpponent = id;
    saveSettings(this.settings);
    this.lobby.pick({ botChamp: id });
  }

  private fillTiles(): void {
    const enemyTeam = this.state?.enemy?.team ?? 'red';
    for (const [id, tile] of this.opponentTiles) {
      const src = this.portraits[enemyTeam][id]?.icon;
      if (!src || tile.querySelector('img')) continue;
      const img = el('img');
      img.src = src;
      img.alt = '';
      tile.replaceChildren(img);
    }
    const team = this.state?.you?.team ?? 'blue';
    for (const [id, tile] of this.tiles) {
      const src = this.portraits[team][id]?.icon;
      const face = tile.querySelector('.cs-face')!;
      if (!src || face.querySelector('img')) continue;
      const img = el('img');
      img.src = src;
      img.alt = '';
      face.replaceChildren(img);
    }
  }

  private applyFilter(): void {
    const q = this.search.value.trim().toLowerCase();
    // It picks from everyone, so it only shows with everyone.
    this.randomTile.hidden = this.filter !== 'all' || q !== '';
    for (const [id, tile] of this.tiles) {
      const def = PLAYABLE.find((c) => c.id === id)!;
      const names = `${def.name} ${tName(def.name)}`.toLowerCase();
      const role = this.filter === 'all' || (this.filter === 'ranged') === isRanged(id);
      tile.hidden = !role || (q !== '' && !names.includes(q));
    }
  }

  private bottom(): HTMLElement {
    const bottom = el('footer', 'cs-bottom');
    const row = el('div', 'cs-bottom-row');
    this.lock.type = 'button';
    this.lock.disabled = true;
    this.lock.addEventListener('click', () => {
      const you = this.state?.you;
      if (you?.champ && !you.locked) this.lobby.pick({ champ: you.champ, lock: true });
    });
    row.append(this.spellButtons, this.lock);
    bottom.append(row, el('p', 'cs-note', t().cs.randomNote));
    return bottom;
  }

  private waitingPanel(): HTMLElement {
    const cancel = el('button', 'cs-cancel', t().cs.cancel);
    cancel.type = 'button';
    cancel.addEventListener('click', () => this.onCancel());
    const title = el('h2', undefined, this.lobby.roomCode ? t().cs.waitingFriend : t().cs.findingMatch);
    this.waiting.append(el('div', 'cs-ring'), title, this.elapsed);
    if (this.lobby.roomCode) {
      const code = el('div', 'cs-code');
      const link = roomLink(location.href, this.lobby.roomCode);
      const copy = el('div', 'cs-copy');
      copy.append(this.copyButton(t().cs.copyCode, this.lobby.roomCode), this.copyButton(t().cs.copyLink, link));
      code.append(el('b', undefined, this.lobby.roomCode), this.level, copy, el('div', 'cs-link', link), document.createTextNode(t().status.share));
      this.waiting.append(code);
    }
    this.waiting.append(cancel);
    return this.waiting;
  }

  /** Copies `text` and says so on itself for a moment. */
  private copyButton(label: string, text: string): HTMLButtonElement {
    const button = el('button', undefined, label);
    button.type = 'button';
    let reset: ReturnType<typeof setTimeout>;
    button.addEventListener('click', async () => {
      const copied = await copyText(text);
      if (copied) sfx.select();
      button.textContent = copied ? t().cs.copied : t().cs.copyFailed;
      button.classList.toggle('done', copied);
      clearTimeout(reset);
      reset = setTimeout(() => {
        button.textContent = label;
        button.classList.remove('done');
      }, 1800);
    });
    return button;
  }

  private card(seat: SeatView | null, own: boolean): HTMLElement {
    const card = el('div', 'cs-card');
    const portrait = el('div', 'cs-portrait');
    const champ = seat?.champ ?? null;
    const src = champ && seat ? this.portraits[seat.team][champ]?.icon : undefined;
    if (src) {
      const img = el('img');
      img.src = src;
      img.alt = '';
      portrait.append(img);
    } else portrait.classList.add('unknown');
    const info = el('div', 'cs-info');
    const picking = !!seat && !seat.locked && this.state?.phase === 'select';
    // The enemy's champion stays hidden; only whether they have locked in shows.
    const name = champ ? champName(champ) : !seat ? '' : seat.locked ? t().cs.lockedIn : t().cs.picking;
    info.append(el('div', 'cs-champ', name));
    const player = own ? t().hud.you : seat?.bot ? `${t().hud.enemy} · ${t().cs.bot}` : t().hud.enemy;
    const line = el('div', 'cs-player', seat?.away ? `${player} · ${t().status.reconnecting}` : player);
    if (seat?.touch) line.insertAdjacentHTML('beforeend', phoneIcon());
    info.append(line);
    const spells = el('div', 'cs-card-spells');
    for (const slot of SUMMONER_SLOTS) spells.append(spellIcon(seat?.summoners?.[slot] ?? null));
    card.append(portrait, info, spells);
    card.classList.toggle('picking', picking);
    card.classList.toggle('locked', !!seat?.locked);
    if (!own && !champ) card.title = t().cs.hidden;
    return card;
  }

  private renderSpellButtons(you: SeatView | null): void {
    this.spellButtons.replaceChildren();
    for (const slot of SUMMONER_SLOTS) {
      const button = el('button', 'cs-spell-button');
      button.type = 'button';
      button.append(spellIcon(you?.summoners?.[slot] ?? null), el('span', 'cs-key', slot));
      button.addEventListener('click', () => this.openPicker(slot));
      this.spellButtons.append(button);
    }
  }

  private openPicker(slot: SummonerSlot): void {
    const current = this.state?.you?.summoners;
    if (!current) return;
    if (this.pickerSlot === slot && !this.picker.hidden) {
      this.picker.hidden = true;
      return;
    }
    this.pickerSlot = slot;
    this.picker.replaceChildren();
    const options = el('div', 'cs-spell-options');
    const blurb = el('p', 'cs-spell-blurb', t().summonerBlurbs[current[slot]]);
    for (const id of SUMMONER_IDS) {
      const option = el('button', 'cs-spell-option');
      option.type = 'button';
      option.classList.toggle('on', current[slot] === id);
      option.append(spellIcon(id), document.createTextNode(tName(SUMMONERS[id].name)));
      option.addEventListener('mouseenter', () => (blurb.textContent = t().summonerBlurbs[id]));
      option.addEventListener('click', () => {
        // The two keys always hold different spells: picking the other key's spell swaps them.
        const other: SummonerSlot = slot === 'D' ? 'F' : 'D';
        const next = { ...current, [slot]: id };
        if (current[other] === id) next[other] = current[slot];
        sfx.select();
        this.settings.summoners = next;
        saveSettings(this.settings);
        this.lobby.pick({ summoners: next });
        this.picker.hidden = true;
      });
      options.append(option);
    }
    this.picker.append(el('h3', undefined, `${t().cs.chooseSpell} · ${slot}`), options, blurb);
    this.picker.hidden = false;
  }

  private render(state: SelectState): void {
    const prev = this.lastPhase;
    this.state = state;
    this.lastPhase = state.phase;
    const you = state.you;

    this.waiting.hidden = state.phase !== 'waiting';
    // Only where it was somebody's choice: a found duel always starts at level 1.
    if (state.startLevel && (this.lobby.roomCode || state.enemy?.bot)) {
      this.level.textContent = t().cs.startLevel(state.startLevel);
      this.mode.textContent = `${t().cs.blindPick} · ${t().cs.startLevel(state.startLevel)}`;
    }
    if (state.phase === 'select' && prev !== 'select') {
      // Match found: the chime and banner, then the pick.
      sfx.matchFound();
      const found = el('div', 'cs-found');
      found.append(el('span', undefined, t().cs.matchFound));
      this.root.append(found);
      setTimeout(() => found.remove(), 1700);
      this.wasLocked = false;
      this.fillTiles();
    }
    if (state.phase === 'waiting' && prev === 'select') this.wasLocked = false;

    // Timer and its bar.
    const secs = state.phase === 'select' ? Math.ceil(state.remaining) : 0;
    this.timer.textContent = state.phase === 'select' ? String(secs) : '';
    this.timer.classList.toggle('urgent', state.phase === 'select' && secs <= 10);
    this.bar.style.width = state.phase === 'select' ? `${(100 * state.remaining) / state.total}%` : '0%';
    if (state.phase === 'select' && secs !== this.lastSecond && secs <= 5 && secs > 0 && !you?.locked) sfx.tick();
    this.lastSecond = secs;

    // Cards.
    this.ally.replaceChildren(el('div', 'cs-side-label', t().hud.you), this.card(you, true));
    this.enemyCard.replaceChildren(this.card(state.enemy, false));
    // Practice: choose the bot's champion until the loading screen (the last choice is remembered).
    const choosing = !!state.enemy?.bot && (state.phase === 'select' || state.phase === 'waiting');
    this.opponents.hidden = !choosing;
    for (const [id, tile] of this.opponentTiles) tile.classList.toggle('on', state.enemy?.champ === id);
    if (choosing && !this.opponentSynced) {
      this.opponentSynced = true;
      if (state.enemy?.champ !== this.settings.practiceOpponent) this.lobby.pick({ botChamp: this.settings.practiceOpponent });
    }
    const locked = !!you?.locked;
    if (locked && !this.wasLocked && state.phase !== 'waiting') {
      sfx.lockIn();
      this.ally.querySelector('.cs-card')?.classList.add('flash');
      const flash = el('div', 'cs-screen-flash');
      this.root.append(flash);
      setTimeout(() => flash.remove(), 800);
    }
    this.wasLocked = locked;
    this.root.classList.toggle('locked', locked);

    // Grid, splash, LOCK IN and spells.
    for (const [id, tile] of this.tiles) tile.classList.toggle('on', you?.champ === id);
    this.showcase.show(state.phase === 'waiting' ? null : (you?.champ ?? null));
    this.lock.disabled = state.phase !== 'select' || !you?.champ || locked;
    this.lock.textContent = locked ? t().cs.lockedIn : t().cs.lockIn;
    this.lock.classList.toggle('done', locked);
    const spellsKey = JSON.stringify(you?.summoners);
    if (this.spellButtons.dataset.key !== spellsKey) {
      this.spellButtons.dataset.key = spellsKey;
      this.renderSpellButtons(you);
    }

    // The loading screen comes up a beat after the last lock-in, so its flash plays first.
    const intoFinal = state.total - state.remaining;
    if (state.phase === 'done' || (state.phase === 'final' && (intoFinal >= LOCK_BEAT || state.total < LOCK_BEAT * 2))) this.showLoading(state);
    // The other player left during it: back to waiting for one.
    else if (state.phase !== 'final') this.loading.hidden = true;
  }

  /** This page has loaded so much of the match. */
  setLoaded(percent: number): void {
    this.loaded = percent;
    if (!this.loading.hidden && this.state) this.showLoading(this.state);
  }

  private showLoading(state: SelectState): void {
    if (this.loading.hidden) {
      this.loading.hidden = false;
      this.picker.hidden = true;
      const card = (seat: SeatView | null, own: boolean, side: 'left' | 'right') => {
        const c = el('div', `cs-lcard ${side}`);
        c.dataset.side = own ? 'you' : 'enemy';
        const frame = el('div', 'cs-lframe');
        const art = el('div', 'cs-lart');
        art.style.setProperty('--tint', seat?.team === 'red' ? '#4a1420' : '#173d5e');
        const src = seat?.champ ? this.portraits[seat.team][seat.champ]?.card : undefined;
        if (src) {
          const img = el('img');
          img.src = src;
          img.alt = '';
          art.append(img);
        }
        const plate = el('div', 'cs-lplate');
        const spells = el('div', 'cs-lspells');
        for (const slot of SUMMONER_SLOTS) spells.append(spellIcon(seat?.summoners?.[slot] ?? null));
        const who = own ? t().hud.you : seat?.bot ? t().cs.bot : t().hud.enemy;
        plate.append(el('div', 'cs-lname', champName(seat?.champ ?? null)), el('div', 'cs-lplayer', who), spells);
        art.append(plate);
        frame.append(art);
        const progress = el('div', 'cs-lprogress');
        progress.append(el('i'));
        c.append(frame, progress, el('div', 'cs-lpct', '0%'));
        return c;
      };
      this.loading.replaceChildren(
        this.loadingTitle,
        card(state.you, true, 'left'),
        el('div', 'cs-vs', 'VS'),
        card(state.enemy, false, 'right'),
      );
    }
    // What is really loaded, filling up no faster than the screen lasts: 100% is when it can start.
    const shown = 100 * (1 - state.remaining / Math.max(state.total, 1e-6));
    const progress = { you: Math.min(shown, this.loaded), enemy: Math.min(shown, state.enemy?.loaded ?? 100) };
    for (const [side, percent] of Object.entries(progress)) {
      const card = this.loading.querySelector(`[data-side="${side}"]`)!;
      card.querySelector<HTMLElement>('.cs-lprogress i')!.style.width = `${percent}%`;
      card.querySelector('.cs-lpct')!.textContent = `${Math.floor(percent)}%`;
    }
    this.loadingTitle.textContent = progress.you >= 100 && progress.enemy < 100 ? t().cs.waitingLoad : t().cs.loading;
  }

  destroy(): void {
    clearInterval(this.clock);
    window.removeEventListener('keydown', this.onKey);
    this.showcase.dispose();
    this.root.remove();
  }
}
