import './touchHud.css';
import { ABILITY_SLOTS, MAX_LEVEL, POTION, SUMMONERS, SUMMONER_SLOTS, WARDING, XP_FOR_LEVEL, type AbilitySlot } from '../sim/defs';
import { clamp, type Vec } from '../sim/math';
import { canDrinkPotion, canPlaceWard, canRankUp, hasFury, potionOf, riteOf, shieldOf, type GameView, type Unit } from '../sim/world';
import { POTION_ICON, WARD_ICON, abilityIcon } from './abilityIcons';
import { t, tName } from './i18n';
import { seconds, slotState } from './slotState';
import { SPELL_GLYPHS } from './spellGlyphs';
import { COLORS, SUMMONER_COLORS, resourceColor } from './theme';
import type { AttackButton } from './touchAim';
import type { TouchButton, TouchControls } from './touchControls';
import { CANCEL, MOVABLE, levelsHeight, placeOf, sizeOf, unitFor, type Movable, type TouchSettings } from './touchLayout';

/** How far a button is dragged for a full push, and the stick, in units of --u. */
const DRAG = 18;
const STICK = 13;
/** Shares of a full push: a smaller move is still a tap, or the stick at rest. */
const TAP_SLACK = 0.18;
const STICK_SLACK = 0.14;
/** A fixed stick is grabbed within this of its middle, in units of --u; further off is a tap on the ground. */
const STICK_GRAB = 22;

type ButtonId = Exclude<Movable, 'stick'> | 'cancel';
const BUTTONS: readonly ButtonId[] = [...MOVABLE.filter((id) => id !== 'stick'), 'cancel'];

const GLYPHS = {
  attack: '<path d="M19.5 2.5h2v2L10.8 15.2l1.6 1.6-1.5 1.5-2.3-2.3-3.9 3.9a1.5 1.5 0 0 1-2.1-2.1l3.9-3.9-2.3-2.3 1.5-1.5 1.6 1.6z"/>',
  minion: '<path d="M12 3c4.4 0 7 3.2 7 7.4v2.3l1.5 2.3H3.5L5 12.7v-2.3C5 6.2 7.6 3 12 3zm-3.4 7.2a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm6.8 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM7 16.5h10L15.5 21h-7z"/>',
  turret: '<path d="M6 2h3v2h1.8V2h2.4v2H15V2h3v5l-1.6 1.6.9 9.4H19v4H5v-4h1.7l.9-9.4L6 7zm6 8a1.6 1.6 0 0 0-1.6 1.6V15h3.2v-3.4A1.6 1.6 0 0 0 12 10z"/>',
  cancel: '<path d="M6 6l12 12M18 6 6 18"/>',
  score: '<path d="M4 20v-7M10 20V5M16 20v-9M21 20H3"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
};
const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const dataUri = (source: string) => `data:image/svg+xml,${encodeURIComponent(source)}`;
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** An element that only touches the page when something on it changed: most frames, nothing has. */
class Part {
  private readonly last = new Map<string, unknown>();

  constructor(readonly el: HTMLElement) {}

  private changed(key: string, value: unknown): boolean {
    if (this.last.get(key) === value) return false;
    this.last.set(key, value);
    return true;
  }
  set hidden(on: boolean) {
    if (this.changed('hidden', on)) this.el.hidden = on;
  }
  set text(value: string) {
    if (this.changed('text', value)) this.el.textContent = value;
  }
  css(name: string, value: string): void {
    if (this.changed(name, value)) this.el.style.setProperty(name, value);
  }
  /** A share from 0 to 1, in steps too small to see. */
  share(name: string, value: number): void {
    this.css(name, String(Math.round(value * 250) / 250));
  }
  flag(name: string, on: boolean): void {
    if (this.changed(`.${name}`, on)) this.el.classList.toggle(name, on);
  }
}

/** One of the round buttons. Its place and size come from the layout. */
export class RoundButton extends Part {
  readonly face = document.createElement('span');
  private readonly label: Part;
  private readonly count: Part;
  private icon = '';

  constructor(id: ButtonId, name: string) {
    super(document.createElement('button'));
    (this.el as HTMLButtonElement).type = 'button';
    this.el.className = `th-button th-${id}`;
    this.el.dataset.button = id;
    this.el.setAttribute('aria-label', name);
    this.face.className = 'th-face';
    const ring = document.createElement('span');
    ring.className = 'th-ring';
    const label = document.createElement('span');
    label.className = 'th-label';
    const count = document.createElement('span');
    count.className = 'th-count';
    this.label = new Part(label);
    this.count = new Part(count);
    this.el.append(this.face, ring, label, count);
    if (id in GLYPHS) this.draw(id, () => svg(GLYPHS[id as keyof typeof GLYPHS]));
    if (id === 'potion') this.draw(id, () => `<img alt="" src="${dataUri(POTION_ICON)}">`);
    if (id === 'ward') this.draw(id, () => `<img alt="" src="${dataUri(WARD_ICON)}">`);
  }

  /** Its center from the bottom right corner, and its width, in units of --u. */
  put(x: number, y: number, size: number): void {
    this.css('--x', String(x));
    this.css('--y', String(y));
    this.css('--size', String(size));
  }

  /** `key` names what `html` makes, which is only made when it changes. */
  draw(key: string, html: () => string): void {
    if (key === this.icon) return;
    this.icon = key;
    this.face.innerHTML = html();
  }

  show(wait: number, label: string, count = ''): void {
    this.share('--wait', wait);
    this.flag('waiting', wait > 0);
    this.label.text = label;
    this.count.text = count;
  }

  deny(): void {
    this.el.classList.remove('denied');
    void this.el.offsetWidth; // starts the shake again
    this.el.classList.add('denied');
  }
}

/** What a finger on the screen is doing. */
type Finger =
  | { on: 'stick'; from: Vec; pushed: boolean }
  | { on: 'attack'; button: AttackButton; from: Vec; part: RoundButton; dragged: boolean }
  | { on: 'button'; button: TouchButton; from: Vec; part: RoundButton; dragged: boolean };

/** The match's controls on a touch screen, and what the HUD shows there. Fingers go to a TouchControls. */
export class TouchHud {
  /** The scoreboard has been tapped open. */
  scoreOpen = false;
  /** How far the screen's left edge is taken up by a notch, in CSS pixels. */
  insetLeft = 0;
  private readonly root = document.createElement('div');
  private readonly parts = {} as Record<ButtonId, RoundButton>;
  private readonly levelRow = new Part(document.createElement('div'));
  private readonly base = new Part(document.createElement('div'));
  private readonly aim = new Part(document.createElement('div'));
  private readonly hint = new Part(document.createElement('p'));
  private readonly levels = {} as Record<AbilitySlot, { part: Part; img: HTMLImageElement; icon: string }>;
  private readonly badge: Part;
  private readonly hp: { fill: Part; shield: Part; text: Part };
  private readonly mana: { bar: Part; fill: Part; text: Part };
  private readonly score: HTMLButtonElement;
  private readonly fingers = new Map<number, Finger>();
  private unit = 4;
  /** The stick's own place, from the bottom left corner, in units of --u. */
  private stickHome: readonly [number, number] = [0, 0];
  private active = false;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly controls: TouchControls,
    private readonly view: GameView,
    private readonly settings: TouchSettings,
    actions: { levelUp: (slot: AbilitySlot) => void; menu: () => void },
  ) {
    const text = t().touch;
    this.root.id = 'touch-hud';
    this.root.hidden = true;

    const zone = document.createElement('div');
    zone.className = 'th-stick-zone';
    this.base.el.className = 'th-base';
    this.base.el.innerHTML = '<div class="th-knob"></div>';
    this.aim.el.className = 'th-aim';
    this.hint.el.className = 'th-hint';
    this.hint.hidden = this.aim.hidden = true;
    this.root.append(zone, this.base.el);

    const names: Record<ButtonId, string> = {
      attack: text.attack, minion: text.minions, turret: text.turrets, cancel: text.cancel,
      Q: 'Q', W: 'W', E: 'E', R: 'R', D: 'D', F: 'F', ward: t().hud.ward, potion: t().hud.potion,
    };
    for (const id of BUTTONS) {
      const part = new RoundButton(id, names[id]);
      this.parts[id] = part;
      this.root.append(part.el);
      if (id === 'cancel') continue;
      part.el.addEventListener('pointerdown', (e) => this.press(e, id, part));
    }
    this.parts.cancel.hidden = true;

    const levels = this.levelRow.el;
    levels.className = 'th-levels';
    for (const slot of ABILITY_SLOTS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'th-level';
      button.dataset.level = slot;
      button.setAttribute('aria-label', text.levelUp(slot));
      const img = new Image();
      img.alt = '';
      button.append(img);
      button.addEventListener('pointerdown', () => actions.levelUp(slot));
      levels.append(button);
      this.levels[slot] = { part: new Part(button), img, icon: '' };
    }

    const vitals = document.createElement('div');
    vitals.className = 'th-vitals';
    vitals.innerHTML =
      '<span class="th-badge"></span><div class="th-bars"><div class="th-bar hp"><i></i><i class="shield"></i><b></b></div><div class="th-bar mana"><i></i><b></b></div></div>';
    const part = (selector: string) => new Part(vitals.querySelector<HTMLElement>(selector)!);
    this.badge = part('.th-badge');
    this.hp = { fill: part('.hp i'), shield: part('.hp .shield'), text: part('.hp b') };
    this.hp.fill.css('--c', hex(COLORS.hpAlly));
    this.mana = { bar: part('.mana'), fill: part('.mana i'), text: part('.mana b') };

    const corner = document.createElement('div');
    corner.className = 'th-corner';
    this.score = this.cornerButton(text.scoreboard, GLYPHS.score, () => (this.scoreOpen = !this.scoreOpen));
    corner.append(this.score, this.cornerButton(text.menu, GLYPHS.menu, actions.menu));

    this.root.append(levels, vitals, corner, this.hint.el, this.aim.el);
    document.body.append(this.root);

    zone.addEventListener('pointerdown', (e) => this.grabStick(e));
    canvas.addEventListener('pointerdown', (e) => {
      if (this.active && e.pointerType !== 'mouse') this.controls.tapGround({ x: e.clientX, y: e.clientY });
    });
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.lift(e, false));
    window.addEventListener('pointercancel', (e) => this.lift(e, true));
    window.addEventListener('blur', () => this.letGo());
    document.addEventListener('visibilitychange', () => document.hidden && this.letGo());
    // No made-up mouse clicks after a touch, no magnifier, no scrolling: fingers belong to the game.
    for (const el of [this.root, canvas]) el.addEventListener('touchstart', (e) => this.active && e.cancelable && e.preventDefault(), { passive: false });
    window.addEventListener('resize', () => this.resize());
    // Turned over mid-press: the thumbs are somewhere else on the screen now.
    window.matchMedia?.('(orientation: portrait)').addEventListener('change', () => this.letGo());
    this.resize();
  }

  private cornerButton(name: string, glyph: string, onPress: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', name);
    button.innerHTML = svg(glyph);
    button.addEventListener('pointerdown', () => button.classList.add('down'));
    // On lifting the finger: the menu it opens must not get the rest of this same tap.
    button.addEventListener('pointerup', () => {
      button.classList.remove('down');
      onPress();
    });
    button.addEventListener('pointercancel', () => button.classList.remove('down'));
    return button;
  }

  setActive(on: boolean): void {
    this.active = on;
    this.root.hidden = !on;
    document.documentElement.classList.toggle('touch', on);
    if (on) this.resize();
    else {
      this.letGo();
      this.scoreOpen = false;
    }
  }

  /** The match is over: nothing left to control. */
  destroy(): void {
    this.setActive(false);
    this.root.remove();
  }

  private resize(): void {
    const { innerWidth: w, innerHeight: h } = window;
    this.unit = unitFor(w, h);
    document.documentElement.style.setProperty('--u', `${this.unit}px`);
    this.insetLeft = parseFloat(getComputedStyle(this.base.el).getPropertyValue('--left')) || 0;
    const screen = { w: w / this.unit, h: h / this.unit };
    for (const id of MOVABLE) if (id !== 'stick') this.parts[id].put(...placeOf(id, this.settings, screen), sizeOf(id, this.settings));
    this.parts.cancel.put(CANCEL.x, CANCEL.y, CANCEL.size);
    this.levelRow.css('--y', String(levelsHeight(this.settings, screen)));
    this.stickHome = placeOf('stick', this.settings, screen);
    this.restStick();
  }

  /** Lets go of every finger: their release may never arrive. */
  letGo(): void {
    this.fingers.clear();
    this.controls.letGo();
    for (const part of Object.values(this.parts)) part.el.classList.remove('down');
    this.aim.hidden = this.parts.cancel.hidden = true;
    this.restStick();
  }

  // --- fingers ------------------------------------------------------------

  private restStick(): void {
    this.place(this.base, this.stickRest);
    this.base.flag('down', false);
  }

  private get stickRest(): Vec {
    return { x: this.stickHome[0] * this.unit, y: window.innerHeight - this.stickHome[1] * this.unit };
  }

  private place(part: Part, at: Vec, knob: Vec = { x: 0, y: 0 }): void {
    // The notch only matters to where the stick rests: a thumb puts it where the thumb is.
    const left = part === this.base && !this.stickFinger ? 'calc(var(--left) + ' : 'calc(0px + ';
    part.css('--px', `${left}${at.x.toFixed(1)}px)`);
    part.css('--py', `${at.y.toFixed(1)}px`);
    part.css('--kx', `${knob.x.toFixed(1)}px`);
    part.css('--ky', `${knob.y.toFixed(1)}px`);
  }

  private get stickFinger(): boolean {
    return [...this.fingers.values()].some((f) => f.on === 'stick');
  }

  private grabStick(e: PointerEvent): void {
    if (this.stickFinger) return;
    const at = { x: e.clientX, y: e.clientY };
    const rest = this.stickRest;
    const from = this.settings.stick === 'fixed' ? { x: rest.x + this.insetLeft, y: rest.y } : at;
    if (Math.hypot(at.x - from.x, at.y - from.y) > STICK_GRAB * this.unit) {
      this.controls.tapGround(at);
      return;
    }
    this.fingers.set(e.pointerId, { on: 'stick', from, pushed: false });
    this.base.flag('down', true);
    this.place(this.base, from);
    // A fixed stick is pushed at once, toward where the thumb came down.
    this.move(e);
  }

  private press(e: PointerEvent, id: ButtonId, part: RoundButton): void {
    const from = { x: e.clientX, y: e.clientY };
    part.el.classList.add('down');
    const attack = id === 'attack' ? 'any' : id === 'minion' || id === 'turret' ? id : null;
    const ok = attack ? this.controls.pressAttack(attack) : this.controls.press(id as TouchButton);
    if (!ok) part.deny();
    this.fingers.set(e.pointerId, attack ? { on: 'attack', button: attack, from, part, dragged: false } : { on: 'button', button: id as TouchButton, from, part, dragged: false });
  }

  private move(e: PointerEvent): void {
    const finger = this.fingers.get(e.pointerId);
    if (!finger) return;
    const at = { x: e.clientX, y: e.clientY };
    const full = (finger.on === 'stick' ? STICK : DRAG) * this.unit;
    const off = { x: at.x - finger.from.x, y: at.y - finger.from.y };
    const far = Math.hypot(off.x, off.y);
    const capped = far > full ? { x: (off.x / far) * full, y: (off.y / far) * full } : off;
    const v = { x: capped.x / full, y: capped.y / full };
    const push = far / full;

    if (finger.on === 'stick') {
      // Past its edge the stick comes along, so turning back answers at once.
      if (far > full && this.settings.stick === 'floating') finger.from = { x: at.x - capped.x, y: at.y - capped.y };
      if (push > STICK_SLACK) finger.pushed = true;
      this.controls.stick(push > STICK_SLACK ? v : null);
      this.place(this.base, finger.from, capped);
      return;
    }
    if (push > TAP_SLACK) finger.dragged = true;
    if (!finger.dragged) return;
    if (finger.on === 'attack') {
      if (finger.button !== 'any') return;
      this.controls.dragAttack(push > TAP_SLACK ? v : null);
      this.showAim(finger.from, capped, false);
      return;
    }
    const canceled = this.controls.cancelable && this.overCancel(at);
    this.controls.drag(finger.button, push > 0.05 ? v : null, canceled);
    if (this.controls.aiming || this.controls.placing || canceled) this.showAim(finger.from, capped, canceled);
  }

  private showAim(from: Vec, knob: Vec, canceled: boolean): void {
    this.aim.hidden = false;
    this.aim.flag('canceled', canceled);
    this.parts.cancel.flag('down', canceled);
    this.place(this.aim, from, knob);
  }

  private overCancel(at: Vec): boolean {
    const box = this.parts.cancel.el.getBoundingClientRect();
    return box.width > 0 && Math.hypot(at.x - box.left - box.width / 2, at.y - box.top - box.height / 2) < box.width * 0.75;
  }

  private lift(e: PointerEvent, canceled: boolean): void {
    const finger = this.fingers.get(e.pointerId);
    if (!finger) return;
    this.fingers.delete(e.pointerId);
    if (finger.on === 'stick') {
      this.controls.stick(null);
      // Only a tap: with artillery channeled, a shot on the ground there.
      if (!finger.pushed && !canceled) this.controls.tapGround({ x: e.clientX, y: e.clientY });
      this.restStick();
      return;
    }
    finger.part.el.classList.remove('down');
    this.aim.hidden = true;
    this.parts.cancel.flag('down', false);
    if (finger.on === 'attack') this.controls.releaseAttack();
    else {
      // The system took the finger away (a call, a gesture): nothing goes off.
      if (canceled) this.controls.drag(finger.button, null, true);
      if (!this.controls.release(finger.button)) finger.part.deny();
    }
  }

  // --- every frame --------------------------------------------------------

  update(player: Unit, alive: boolean): void {
    for (const slot of ABILITY_SLOTS) this.showAbility(player, slot);
    for (const slot of SUMMONER_SLOTS) {
      const part = this.parts[slot];
      const id = player.summoners[slot];
      part.draw(id, () => {
        part.el.setAttribute('aria-label', tName(SUMMONERS[id].name));
        return svg(`<path d="${SPELL_GLYPHS[id]}"/>`);
      });
      part.css('--c', hex(SUMMONER_COLORS[id]));
      const left = player.summonerCooldowns[slot];
      part.show(left / SUMMONERS[id].cooldown, left > 0 ? seconds(left) : '');
    }

    const potion = potionOf(player);
    this.parts.potion.show(potion ? 1 - clamp(potion.remaining / POTION.duration, 0, 1) : 0, potion ? String(Math.ceil(potion.remaining + potion.queued * POTION.duration)) : '', String(player.potions));
    this.parts.potion.flag('lit', !!potion);
    this.parts.potion.flag('spent', !potion && !canDrinkPotion(player));
    const wards = player.wards ?? { charges: 0, next: 0, total: 1, cooldown: 0 };
    this.parts.ward.show(wards.charges > 0 ? wards.cooldown / WARDING.cooldown : wards.next / Math.max(1e-6, wards.total), wards.charges > 0 ? '' : seconds(wards.next), wards.charges > 0 ? String(wards.charges) : '');
    this.parts.ward.flag('spent', !canPlaceWard(player));

    this.parts.attack.flag('locked', this.controls.lockId !== null);
    // Only for a button being dragged: a tap is over before you could slide anywhere.
    this.parts.cancel.hidden = !this.controls.cancelable || ![...this.fingers.values()].some((f) => f.on === 'button' && f.dragged);
    this.hint.hidden = !riteOf(player);
    this.hint.text = t().touch.artillery;
    this.score.classList.toggle('down', this.scoreOpen);
    this.showVitals(player, alive);
  }

  private showAbility(player: Unit, slot: AbilitySlot): void {
    const part = this.parts[slot];
    const state = slotState(this.view, player, slot);
    part.hidden = !state;
    const level = this.levels[slot];
    const learn = canRankUp(player, slot);
    level.part.hidden = !learn;
    if (!state) return;
    const champ = player.def.id;
    part.draw(`${champ}-${slot}-${state.second}`, () => {
      const ability = player.def.abilities[slot];
      if (ability) part.el.setAttribute('aria-label', tName(ability.name));
      return `<img alt="" src="${dataUri(abilityIcon(champ, slot, state.second) ?? abilityIcon(champ, slot) ?? '<svg xmlns="http://www.w3.org/2000/svg"/>')}">`;
    });
    if (learn && level.icon !== champ) {
      level.icon = champ;
      level.img.src = dataUri(abilityIcon(champ, slot) ?? '<svg xmlns="http://www.w3.org/2000/svg"/>');
    }
    part.show(state.wait, state.label);
    for (const look of ['unlearned', 'noMana', 'outOfReach'] as const) part.flag(look, state.look === look);
    part.flag('lit', state.lit || this.controls.aiming === slot);
    part.flag('open', state.recast > 0);
    part.share('--open', state.recast);
  }

  private showVitals(player: Unit, alive: boolean): void {
    const { maxHp, maxMana } = player.stats;
    const from = XP_FOR_LEVEL[player.level - 1];
    this.badge.text = String(player.level);
    this.badge.share('--xp', player.level >= MAX_LEVEL ? 1 : clamp((player.xp - from) / (XP_FOR_LEVEL[player.level] - from), 0, 1));
    const hp = alive ? player.hp : 0;
    const shield = alive ? shieldOf(player) : 0;
    // Past full health the bar shrinks to fit a shield, like LoL's.
    const span = Math.max(maxHp, hp + shield);
    this.hp.fill.share('--fill', clamp(hp / span, 0, 1));
    this.hp.shield.share('--from', clamp(hp / span, 0, 1));
    this.hp.shield.share('--fill', shield / span);
    this.hp.text.text = `${alive ? Math.max(1, Math.round(hp)) : 0} / ${Math.round(maxHp)}`;
    this.mana.bar.hidden = maxMana <= 0;
    if (maxMana <= 0) return;
    this.mana.fill.css('--c', hex(hasFury(player) ? 0xff8a5c : resourceColor(player.def)));
    this.mana.fill.share('--fill', clamp(player.mana / maxMana, 0, 1));
    this.mana.text.text = `${alive ? Math.round(player.mana) : 0} / ${Math.round(maxMana)}`;
  }
}
