import './itemPicker.css';
import { ITEMS, STARTER_ITEMS, type StarterItem } from '../sim/defs';
import type { GameView, PlayerCommand } from '../sim/world';
import { t, tName } from './i18n';
import { sfx } from './sfx';

/** Line-art glyphs for the Guardian's items (24×24). */
export const ITEM_GLYPHS: Record<string, string> = {
  guardiansBlade: 'M14 3h7v7L10 21l-3-3 3-3-2-2-3 3-2-2 5-5zm2 2-8 8 2 2 8-8V5z',
  guardiansHammer: 'M3 6l6-3 5 5-3 3 9 9-2 2-9-9-3 3-5-5zm6 0-3 1.5 3 3 1.5-1.5z',
  guardiansOrb: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm0 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
  guardiansHorn: 'M3 9c6 0 11-3 15-6l2 1-1 7c0 6-4 10-9 10l-1-3c3 0 6-2 6-6-3 1-7 2-12 1z',
};

export const ITEM_COLORS: Record<string, string> = {
  guardiansBlade: '#e7a24b',
  guardiansHammer: '#d9644c',
  guardiansOrb: '#5cc8ff',
  guardiansHorn: '#8fd16a',
};

/** The stat lines a card lists, translated. */
function statLines(item: StarterItem): string[] {
  const s = t().items.stats;
  const { stats } = item;
  const lines: string[] = [];
  if (stats.attackDamage) lines.push(s.attackDamage(stats.attackDamage));
  if (stats.abilityPower) lines.push(s.abilityPower(stats.abilityPower));
  if (stats.maxHp) lines.push(s.health(stats.maxHp));
  if (stats.abilityHaste) lines.push(s.abilityHaste(stats.abilityHaste));
  if (stats.lifeSteal) lines.push(s.lifeSteal(Math.round(stats.lifeSteal * 100)));
  return lines;
}

/**
 * The start of the match: pick one starting item, as from the Howling Abyss shop. The game
 * runs behind it; it goes away once your champion owns the item. Keys 1–4 pick too.
 */
export class ItemPicker {
  private readonly root = document.createElement('div');
  private done = false;

  constructor(
    private readonly view: GameView,
    private readonly playerId: number,
    private readonly send: (cmd: PlayerCommand) => void,
  ) {
    this.root.id = 'item-picker';
    this.root.hidden = true;
    const panel = document.createElement('div');
    panel.className = 'ip-panel';
    const title = document.createElement('h2');
    title.textContent = t().items.choose;
    const note = document.createElement('p');
    note.className = 'ip-note';
    note.textContent = t().items.note;
    const cards = document.createElement('div');
    cards.className = 'ip-cards';
    STARTER_ITEMS.forEach((item, i) => cards.append(this.card(item, i + 1)));
    panel.append(title, note, cards);
    this.root.append(panel);
    document.body.append(this.root);
    window.addEventListener('keydown', this.onKey);
  }

  private card(item: StarterItem, key: number): HTMLButtonElement {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'ip-card';
    card.dataset.item = item.id;
    card.style.setProperty('--c', ITEM_COLORS[item.id] ?? '#c8aa6e');
    const icon = document.createElement('span');
    icon.className = 'ip-icon';
    icon.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ITEM_GLYPHS[item.id] ?? ''}"/></svg>`;
    const name = document.createElement('div');
    name.className = 'ip-name';
    name.textContent = tName(item.name);
    const stats = document.createElement('ul');
    stats.className = 'ip-stats';
    for (const line of statLines(item)) {
      const li = document.createElement('li');
      li.textContent = line;
      stats.append(li);
    }
    const passive = document.createElement('p');
    passive.className = 'ip-passive';
    passive.textContent = t().items.passives[item.id] ?? '';
    const cost = document.createElement('div');
    cost.className = 'ip-cost';
    cost.textContent = `${item.cost} · ${key}`;
    card.append(icon, name, stats, passive, cost);
    card.addEventListener('mouseenter', () => sfx.hover());
    card.addEventListener('click', () => this.pick(item.id));
    return card;
  }

  private onKey = (e: KeyboardEvent) => {
    if (this.root.hidden || e.ctrlKey || e.altKey) return;
    const index = Number(e.key) - 1;
    const item = STARTER_ITEMS[index];
    if (!item) return;
    e.preventDefault();
    this.pick(item.id);
  };

  private pick(id: string): void {
    if (!ITEMS[id] || this.done) return;
    sfx.lockIn();
    this.send({ type: 'buy', item: id });
  }

  /** Shows the picker until your champion owns its item; marks the one your champion suggests. */
  update(): void {
    if (this.done) return;
    const me = this.view.units.get(this.playerId);
    if (me?.item) {
      this.done = true;
      this.root.classList.add('closing');
      setTimeout(() => this.root.remove(), 300);
      window.removeEventListener('keydown', this.onKey);
      return;
    }
    if (!me) return;
    if (this.root.hidden) {
      this.root.hidden = false;
      const suggested = me.def.starterItem;
      for (const card of this.root.querySelectorAll<HTMLElement>('.ip-card')) {
        const on = card.dataset.item === suggested;
        card.classList.toggle('suggested', on);
        if (on) card.dataset.badge = t().items.suggested;
      }
    }
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKey);
    this.root.remove();
  }
}
