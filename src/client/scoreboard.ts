import './scoreboard.css';
import { CS_TO_WIN, ITEMS, SUMMONERS, SUMMONER_SLOTS } from '../sim/defs';
import type { Unit } from '../sim/world';
import { POTION_ICON } from './abilityIcons';
import { t, tName } from './i18n';
import { ITEM_COLORS, ITEM_GLYPHS } from './itemPicker';
import { SPELL_GLYPHS } from './spellGlyphs';
import { COLORS, SUMMONER_COLORS } from './theme';
import { renderPortraits } from './three/showcase';

export interface ScoreRow {
  unit: Unit;
  cs: number;
  kills: number;
  deaths: number;
}

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const glyph = (path: string, color: string, title: string) =>
  `<span class="sb-icon" style="--c:${color}" title="${title}"><svg viewBox="0 0 24 24"><path d="${path}"/></svg></span>`;

/**
 * Held open with Tab, like LoL's: both champions' CS, kills, level, spells and items. The
 * match goes on behind it, and clicks go through it.
 */
export class Scoreboard {
  private readonly root = document.createElement('div');
  private readonly portraits = new Map<string, string>();
  private asked = '';
  private shown = '';

  constructor() {
    this.root.id = 'scoreboard';
    this.root.hidden = true;
    document.body.append(this.root);
  }

  /** `rows`: you first, then the enemy once there is one. */
  update(visible: boolean, rows: ScoreRow[]): void {
    this.loadPortraits(rows);
    this.root.hidden = !visible;
    if (!visible) return;
    // Rebuilt only when something on it changed.
    const html = this.html(rows);
    if (html === this.shown) return;
    this.shown = html;
    this.root.innerHTML = html;
  }

  destroy(): void {
    this.root.remove();
  }

  /** Drawn once both champions are in, so opening the board doesn't have to wait for them. */
  private loadPortraits(rows: ScoreRow[]): void {
    const key = rows.map((r) => `${r.unit.def.id}:${r.unit.team}`).join();
    if (key === this.asked) return;
    this.asked = key;
    for (const { unit } of rows) {
      const id = `${unit.def.id}:${unit.team}`;
      if (this.portraits.has(id)) continue;
      renderPortraits([unit.def.id], unit.team === 'blue' ? COLORS.blue : COLORS.red)
        .then((made) => {
          const icon = made[unit.def.id]?.icon;
          if (icon) this.portraits.set(id, icon);
        })
        .catch((err) => console.warn('Scoreboard portrait failed', err));
    }
  }

  private html(rows: ScoreRow[]): string {
    const s = t().score;
    const [you, enemy] = rows;
    const lead = enemy ? you.cs - enemy.cs : 0;
    const verdict = !enemy ? '' : lead > 0 ? s.ahead(lead) : lead < 0 ? s.behind(-lead) : s.even;
    return `<div class="sb-panel"><header><h2>${s.title}</h2><p>${s.race(CS_TO_WIN)}</p></header>
      <div class="sb-row sb-head"><span>${s.champion}</span><span>${s.level}</span><span>${s.spells}</span><span>${s.items}</span><span>${s.kd}</span><span>CS</span></div>
      ${rows.map((row, i) => this.row(row, i === 0)).join('')}
      <footer class="${lead > 0 ? 'up' : lead < 0 ? 'down' : ''}">${verdict}</footer></div>`;
  }

  private row({ unit, cs, kills, deaths }: ScoreRow, you: boolean): string {
    const portrait = this.portraits.get(`${unit.def.id}:${unit.team}`);
    const spells = SUMMONER_SLOTS.map((slot) => {
      const id = unit.summoners[slot];
      return glyph(SPELL_GLYPHS[id], hex(SUMMONER_COLORS[id]), tName(SUMMONERS[id].name));
    }).join('');
    const item = unit.item && ITEMS[unit.item];
    const items = `${item ? glyph(ITEM_GLYPHS[item.id] ?? '', ITEM_COLORS[item.id] ?? '#c8aa6e', tName(item.name)) : '<span class="sb-icon empty"></span>'}
      <span class="sb-icon ${unit.potions ? '' : 'used'}" style="--c:#ff4d5e" title="${t().hud.potion}"><img alt="" src="data:image/svg+xml,${encodeURIComponent(POTION_ICON)}"><b>${unit.potions}</b></span>`;
    return `<div class="sb-row ${you ? 'you' : 'enemy'}" style="--team:${hex(unit.team === 'blue' ? COLORS.blue : COLORS.red)}">
      <span class="sb-champ"><i>${portrait ? `<img alt="" src="${portrait}">` : ''}</i><span><strong>${tName(unit.def.name)}</strong><small>${you ? t().hud.you : t().hud.enemy}</small></span></span>
      <span class="sb-num">${unit.level}</span><span class="sb-icons">${spells}</span><span class="sb-icons">${items}</span>
      <span class="sb-num">${kills} / ${deaths}</span>
      <span class="sb-cs"><b>${cs}</b><em><u style="width:${Math.min(100, (cs / CS_TO_WIN) * 100)}%"></u></em></span></div>`;
  }
}
