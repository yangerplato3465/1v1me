import { Container, Graphics, Text } from 'pixi.js';
import { t } from './i18n';
import type { Vec } from '../sim/math';
import { isChampion, isMinion, isStructure, isWard, shieldOf, type Unit } from '../sim/world';
import { phoneMark } from './phoneIcon';
import { COLORS, FONT, hpColor, resourceColor } from './theme';

/** Gap in screen pixels between the top of a unit's model and its health bar. */
const BAR_GAP_PX = 10;

/**
 * Screen-space labels that ride above a unit's model: health and resource bars, name, level
 * and respawn timer. Like LoL's, they keep the same pixel size at any zoom.
 */
export interface UnitBar {
  readonly root: Container;
  /** Puts a phone next to the name: played by touch. */
  byTouch?: boolean;
  /** `head` is the screen point just above the model's top; `feet`, where it stands. */
  update(unit: Unit, alive: boolean, head: Vec, feet: Vec): void;
}

export function makeBar(unit: Unit, isPlayer: boolean, allied: boolean): UnitBar {
  if (isStructure(unit)) return new TurretBar(allied);
  if (isMinion(unit)) return new MinionBar(unit, allied);
  if (isWard(unit)) return new WardBar(allied);
  return new ChampionBar(isPlayer);
}

class ChampionBar implements UnitBar {
  readonly root = new Container();
  byTouch = false;
  private readonly bars = new Graphics();
  private readonly name: Text;
  private readonly phone = phoneMark();
  private readonly level: Text;
  private readonly respawn: Text;

  constructor(private readonly isPlayer: boolean) {
    this.name = new Text({
      text: isPlayer ? t().hud.you : t().hud.enemy,
      style: { fontFamily: FONT, fontSize: 14, fontWeight: 'bold', fill: COLORS.text, stroke: { color: 0x000000, width: 3 } },
    });
    this.name.anchor.set(0.5, 1);
    this.name.position.set(0, -BAR_GAP_PX - 20);
    this.phone.position.set(this.name.width / 2 + 9, this.name.y - this.name.height / 2);
    this.level = new Text({ text: '', style: { fontFamily: FONT, fontSize: 12, fontWeight: 'bold', fill: COLORS.gold } });
    this.level.anchor.set(0.5);
    this.respawn = new Text({
      text: '',
      style: { fontFamily: FONT, fontSize: 20, fontWeight: 'bold', fill: COLORS.text, stroke: { color: 0x000000, width: 4 } },
    });
    this.respawn.anchor.set(0.5);
    this.root.addChild(this.bars, this.name, this.phone, this.level, this.respawn);
  }

  update(unit: Unit, alive: boolean, head: Vec, feet: Vec): void {
    this.root.position.set(head.x, head.y);
    this.respawn.text = alive ? '' : unit.respawnIn.toFixed(1);
    this.respawn.position.set(feet.x - head.x, (feet.y - head.y) / 2);
    this.name.visible = alive;
    this.phone.visible = alive && this.byTouch;
    this.level.visible = alive;
    const b = this.bars.clear();
    if (!alive) return;
    const bw = 90;
    const bh = 10;
    const by = -BAR_GAP_PX - bh - 4;
    b.roundRect(-bw / 2 - 2, by - 2, bw + 4, bh + 8, 3).fill({ color: 0x0b0b0b, alpha: 0.85 });
    const { maxHp, maxMana } = unit.stats;
    // A shield adds a white stretch; past full health the bar shrinks to fit it, like LoL's.
    const shield = shieldOf(unit);
    const scaleTo = Math.max(maxHp, unit.hp + shield);
    b.rect(-bw / 2, by, (bw * unit.hp) / scaleTo, bh).fill(hpColor(false, this.isPlayer));
    if (shield > 0) b.rect(-bw / 2 + (bw * unit.hp) / scaleTo, by, (bw * shield) / scaleTo, bh).fill(0xf4f1e8);
    for (let hp = 100; hp < scaleTo; hp += 100) {
      b.rect(-bw / 2 + (bw * hp) / scaleTo, by, 1, bh).fill({ color: 0x000000, alpha: 0.5 });
    }
    if (maxMana > 0) b.rect(-bw / 2, by + bh + 1, (bw * unit.mana) / maxMana, 3).fill(resourceColor(unit.def));
    // Level, in a box at the left end of the bar, like LoL.
    b.roundRect(-bw / 2 - 24, by - 3, 20, bh + 8, 3).fill({ color: 0x0b0b0b, alpha: 0.9 }).stroke({ width: 1, color: COLORS.gold, alpha: 0.8 });
    this.level.text = String(unit.level);
    this.level.position.set(-bw / 2 - 14, by + bh / 2 + 1);
    // Passive attack-speed stacks as pips above the health bar.
    const stacks = unit.statuses.find((st) => st.kind === 'attackSpeed');
    if (stacks?.kind === 'attackSpeed') {
      for (let i = 0; i < stacks.stacks; i++) b.circle(-bw / 2 + 5 + i * 11, by - 7, 4).fill(COLORS.gold);
    }
  }
}

class MinionBar implements UnitBar {
  readonly root = new Graphics();
  private readonly width: number;

  constructor(unit: Unit, private readonly allied: boolean) {
    this.width = unit.def.id === 'minion-siege' ? 54 : 42;
  }

  update(unit: Unit, alive: boolean, head: Vec): void {
    this.root.visible = alive;
    if (!alive) return;
    this.root.position.set(head.x, head.y);
    const bw = this.width;
    const by = -BAR_GAP_PX - 5;
    this.root.clear();
    this.root.rect(-bw / 2 - 1, by - 1, bw + 2, 7).fill({ color: 0x0b0b0b, alpha: 0.85 });
    this.root.rect(-bw / 2, by, (bw * unit.hp) / unit.stats.maxHp, 5).fill(hpColor(this.allied, false));
  }
}

/** One block for each hit it can still take, over how long yours will stand. */
class WardBar implements UnitBar {
  readonly root = new Graphics();

  constructor(private readonly allied: boolean) {}

  update(unit: Unit, alive: boolean, head: Vec): void {
    this.root.visible = alive;
    if (!alive) return;
    this.root.position.set(head.x, head.y);
    const { maxHp } = unit.stats;
    const block = 11;
    const gap = 2;
    const bw = maxHp * block + (maxHp - 1) * gap;
    const by = -BAR_GAP_PX - 5;
    const b = this.root.clear();
    b.rect(-bw / 2 - 1, by - 1, bw + 2, this.allied ? 10 : 7).fill({ color: 0x0b0b0b, alpha: 0.85 });
    for (let i = 0; i < unit.hp; i++) b.rect(-bw / 2 + i * (block + gap), by, block, 5).fill(hpColor(this.allied, false));
    const life = unit.statuses.find((s) => s.kind === 'ward');
    if (this.allied && life?.kind === 'ward') b.rect(-bw / 2, by + 6, (bw * life.remaining) / life.total, 2).fill(COLORS.gold);
  }
}

class TurretBar implements UnitBar {
  readonly root = new Graphics();

  constructor(private readonly allied: boolean) {}

  update(unit: Unit, alive: boolean, head: Vec): void {
    this.root.visible = alive;
    if (!alive) return;
    this.root.position.set(head.x, head.y);
    const bw = 130;
    const by = -BAR_GAP_PX - 10;
    const maxHp = unit.stats.maxHp;
    const b = this.root.clear();
    b.roundRect(-bw / 2 - 2, by - 2, bw + 4, 14, 3).fill({ color: 0x0b0b0b, alpha: 0.85 });
    b.rect(-bw / 2, by, (bw * unit.hp) / maxHp, 10).fill(hpColor(this.allied, false));
    for (let hp = 1000; hp < maxHp; hp += 1000) b.rect(-bw / 2 + (bw * hp) / maxHp, by, 1, 10).fill({ color: 0x000000, alpha: 0.5 });
  }
}

/** Champions draw over minions, and your own bar over everything. */
export const barOrder = (unit: Unit, isPlayer: boolean): number => (isPlayer ? 3 : isChampion(unit) ? 2 : isStructure(unit) ? 1 : 0);
