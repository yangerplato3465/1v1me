import { Container, Graphics, GraphicsPath, Sprite, Text } from 'pixi.js';
import { clamp } from '../sim/math';
import { ABILITY_SLOTS, BASIC_MAX_RANK, POTION, SUMMONERS, WARDING, SUMMONER_SLOTS, type SummonerId, type SummonerSlot, MAX_LEVEL, ULTIMATE_MAX_RANK, XP_FOR_LEVEL, atRank, type AbilitySlot } from '../sim/defs';
import { canDrinkPotion, canPlaceWard, canRankUp, chargingOf, cooldownOf, dominusOf, evasionOf, grandmasterOf, hasFury, potionOf, readiedOf, recastInReach, recastOf, resistsOf, riteOf, shieldOf, tempestHaste, type GameView, type Unit } from '../sim/world';
import { VERSION } from '../net/version';
import { POTION_ICON, WARD_ICON, abilityIcon, showsSecond } from './abilityIcons';
import { iconTexture } from './iconTexture';
import { t, tName } from './i18n';
import { keyLabel, type KeyBindings } from './keys';
import { GLYPH_SIZE, SPELL_GLYPHS } from './spellGlyphs';
import { COLORS, FONT, MONO, SUMMONER_COLORS, resourceColor } from './theme';

export interface HudInfo {
  /** The match, for what your second parts can reach. */
  view: GameView;
  fps: number;
  tickRate: number;
  cameraLocked: boolean;
  aiming: AbilitySlot | null;
  /** Mode / connection line shown top-right, e.g. "offline" or "online · room abc". */
  status: string;
  /** Big notice at the top of the screen, e.g. the room code while waiting for a friend. */
  banner: string | null;
}

const SLOT = 64;
const SLOT_GAP = 10;
const PANEL_W = 582;
const SUMMONER = 48;
const SUMMONER_GAP = 8;
/** The icon inside a summoner spell's button. */
const GLYPH = 32;
/** Space between R and the summoner spells. */
const GROUP_GAP = 16;
const PANEL_H = 142;
const PLUS = 22;

function label(size: number, opts: { color?: number; bold?: boolean; mono?: boolean } = {}): Text {
  return new Text({
    text: '',
    style: {
      fontFamily: opts.mono ? MONO : FONT,
      fontSize: size,
      fill: opts.color ?? COLORS.text,
      fontWeight: opts.bold ? 'bold' : 'normal',
      stroke: { color: 0x000000, width: 3 },
      lineHeight: size * 1.45,
    },
  });
}

/** Writes a key's name in the corner of its slot, small if it is long ("Space"). */
function writeKey(text: Text, code: string, size: number): void {
  text.text = keyLabel(code);
  text.style.fontSize = text.text.length > 2 ? 9 : size;
}

function keyText(code: string, size: number): Text {
  const text = label(size, { bold: true });
  writeKey(text, code, size);
  return text;
}

/** Whole seconds, then tenths in the last one, never reading 0 while there's still some left. */
const seconds = (left: number): string => (left < 1 ? Math.max(0.1, left).toFixed(1) : String(Math.ceil(left)));

/** Darkens the part of a square still to wait for (`share`), sweeping away clockwise from the top like LoL's. */
function pie(g: Graphics, x: number, y: number, size: number, share: number): void {
  const left = clamp(share, 0, 1);
  if (left <= 0) return;
  const h = size / 2;
  /** The square's edge in the direction `turn` (0 = up, clockwise). */
  const edge = (turn: number) => {
    const a = turn * Math.PI * 2;
    const dx = Math.sin(a);
    const dy = -Math.cos(a);
    const k = h / Math.max(Math.abs(dx), Math.abs(dy));
    return [x + h + dx * k, y + h + dy * k];
  };
  const from = 1 - left;
  const corners = [0.125, 0.375, 0.625, 0.875].filter((c) => c > from);
  g.poly([x + h, y + h, ...[from, ...corners, 1].flatMap(edge)]).fill({ color: 0x000000, alpha: 0.5 });
}

interface SummonerLabels {
  /** The spell's icon, the same as in champion select; redrawn when the spell changes. */
  icon: Graphics;
  spell: SummonerId | null;
  key: Text;
  cooldown: Text;
  name: Text;
}

interface SlotLabels {
  icon: Sprite;
  key: Text;
  cooldown: Text;
  /** Level-up button above the slot, shown while a skill point can go into it. */
  plus: Container;
}

/** A slot after the summoner spells: how many are left in its corner, and a countdown. */
interface ItemSlot {
  icon: Sprite;
  key: Text;
  count: Text;
  left: Text;
  name: Text;
}

function itemSlot(code: string, title: string): ItemSlot {
  const slot = { icon: new Sprite(), key: keyText(code, 12), count: label(13, { bold: true }), left: label(16, { bold: true }), name: label(10, { color: COLORS.muted }) };
  slot.count.anchor.set(1);
  slot.left.anchor.set(0.5);
  slot.name.anchor.set(0.5, 0);
  slot.name.text = title;
  return slot;
}

export class Hud {
  readonly root = new Container();
  private readonly panel = new Graphics();
  /** Cooldown shades and frames, over the icons. */
  private readonly over = new Graphics();
  private readonly potion: ItemSlot;
  private readonly ward: ItemSlot;
  private readonly slots: Record<AbilitySlot, SlotLabels>;
  private readonly summonerSlots: Record<SummonerSlot, SummonerLabels>;
  private readonly info = label(13, { mono: true, color: COLORS.muted });
  /** The banner's first line, big (the room code), and the rest under it. */
  private readonly banner = label(34, { bold: true, color: COLORS.gold });
  private readonly bannerNote = label(15, { color: COLORS.text });
  private readonly level = label(20, { bold: true, color: COLORS.gold });
  private readonly points = label(14, { bold: true, color: COLORS.gold });
  /** Armor and magic resist, left of the level badge. */
  private readonly resists = label(12, { bold: true });
  /** Health and mana bars with "current / max" and regeneration per second, like LoL's HUD. */
  private readonly hpText = label(12, { bold: true });
  private readonly hpRegen = label(12, { bold: true, color: 0xbfe8c8 });
  private readonly manaText = label(11, { bold: true });
  private readonly manaRegen = label(11, { bold: true, color: 0xc6dcff });

  constructor(onLevelUp: (slot: AbilitySlot) => void, onPotion: () => void, keys: KeyBindings) {
    this.info.anchor.set(1, 0);
    this.banner.anchor.set(0.5, 0);
    this.bannerNote.anchor.set(0.5, 0);
    this.level.anchor.set(0.5);
    this.points.anchor.set(0.5, 1);
    this.resists.style.align = 'right';
    this.resists.anchor.set(1, 0.5);
    for (const t of [this.hpText, this.manaText]) t.anchor.set(0.5);
    for (const t of [this.hpRegen, this.manaRegen]) t.anchor.set(1, 0.5);
    this.root.addChild(
      this.panel, this.info, this.level, this.points, this.resists,
      this.hpText, this.hpRegen, this.manaText, this.manaRegen, this.banner, this.bannerNote,
    );
    const slots = {} as Record<AbilitySlot, SlotLabels>;
    const icons = Object.fromEntries(ABILITY_SLOTS.map((slot) => [slot, new Sprite()])) as Record<AbilitySlot, Sprite>;
    // Icons sit on the panel, under the shades, and those under the text.
    this.root.addChildAt(this.over, 1);
    this.potion = itemSlot(keys.potion, t().hud.potion);
    this.ward = itemSlot(keys.ward, t().hud.ward);
    for (const icon of [...Object.values(icons), this.potion.icon, this.ward.icon]) this.root.addChildAt(icon, 1);
    for (const slot of ABILITY_SLOTS) {
      const key = keyText(keys[slot], 14);
      const cooldown = label(24, { bold: true });
      cooldown.anchor.set(0.5);
      const plus = new Container();
      const button = new Graphics()
        .roundRect(0, 0, PLUS, PLUS, 5)
        .fill(0xc8aa6e)
        .stroke({ width: 2, color: 0x3b2f17 })
        .rect(PLUS / 2 - 1.5, 5, 3, PLUS - 10)
        .rect(5, PLUS / 2 - 1.5, PLUS - 10, 3)
        .fill(0x1b1408);
      plus.addChild(button);
      plus.eventMode = 'static';
      plus.cursor = 'pointer';
      plus.on('pointerdown', (e) => {
        e.stopPropagation();
        onLevelUp(slot);
      });
      this.root.addChild(key, cooldown, plus);
      slots[slot] = { icon: icons[slot], key, cooldown, plus };
    }
    this.slots = slots;
    const summonerSlots = {} as Record<SummonerSlot, SummonerLabels>;
    for (const slot of SUMMONER_SLOTS) {
      const key = keyText(keys[slot], 12);
      const cooldown = label(18, { bold: true });
      cooldown.anchor.set(0.5);
      const name = label(10, { color: COLORS.muted });
      name.anchor.set(0.5, 0);
      const icon = new Graphics();
      icon.pivot.set(GLYPH_SIZE / 2);
      icon.scale.set(GLYPH / GLYPH_SIZE);
      this.root.addChild(icon, key, cooldown, name);
      summonerSlots[slot] = { icon, spell: null, key, cooldown, name };
    }
    this.summonerSlots = summonerSlots;
    for (const { key, count, left, name } of [this.potion, this.ward]) this.root.addChild(key, count, left, name);
    this.potion.icon.eventMode = 'static';
    this.potion.icon.cursor = 'pointer';
    this.potion.icon.on('pointerdown', (e) => {
      e.stopPropagation();
      onPotion();
    });
  }

  update(screenW: number, screenH: number, player: Unit, alive: boolean, info: HudInfo): void {
    const px = Math.round(screenW / 2 - PANEL_W / 2);
    const py = Math.round(screenH - PANEL_H - 14);
    const g = this.panel.clear();
    const over = this.over.clear();
    g.roundRect(px, py, PANEL_W, PANEL_H, 12)
      .fill({ color: 0x0c1410, alpha: 0.9 })
      .stroke({ width: 2, color: COLORS.gold, alpha: 0.7 });

    // Level badge on the left edge, with the experience toward the next level around it.
    const bx0 = px - 4;
    const by0 = py + 46;
    const maxed = player.level >= MAX_LEVEL;
    const from = XP_FOR_LEVEL[player.level - 1];
    const xpProgress = maxed ? 1 : clamp((player.xp - from) / (XP_FOR_LEVEL[player.level] - from), 0, 1);
    g.circle(bx0, by0, 30).fill(0x0c1410).stroke({ width: 3, color: 0x3a3320 });
    if (xpProgress > 0) {
      g.moveTo(bx0, by0 - 30)
        .arc(bx0, by0, 30, -Math.PI / 2, -Math.PI / 2 + xpProgress * Math.PI * 2)
        .stroke({ width: 5, color: 0x9b6cff });
    }
    this.level.text = String(player.level);
    this.level.position.set(bx0, by0);
    const resists = resistsOf(player);
    this.resists.text = `${t().hud.armor} ${Math.round(resists.armor)}\n${t().hud.magicResist} ${Math.round(resists.magicResist)}`;
    this.resists.position.set(bx0 - 40, by0);

    // Ability slots with a top-down cooldown shade; empty slots are dimmed.
    const rowW = ABILITY_SLOTS.length * SLOT + (ABILITY_SLOTS.length - 1) * SLOT_GAP;
    const groupW = rowW + GROUP_GAP + SUMMONER_SLOTS.length * SUMMONER + (SUMMONER_SLOTS.length - 1) * SUMMONER_GAP + GROUP_GAP + 2 * SUMMONER + SUMMONER_GAP;
    const rowX = px + (PANEL_W - groupW) / 2;

    // Summoner spells right of R, like LoL: the spell's icon on its color, dark while on cooldown.
    SUMMONER_SLOTS.forEach((slot, i) => {
      const id = player.summoners[slot];
      const spell = SUMMONERS[id];
      const sx = rowX + rowW + GROUP_GAP + i * (SUMMONER + SUMMONER_GAP);
      const sy = py + 12 + (SLOT - SUMMONER) / 2;
      const cd = player.summonerCooldowns[slot];
      const color = SUMMONER_COLORS[id];
      g.roundRect(sx, sy, SUMMONER, SUMMONER, 8)
        .fill({ color, alpha: cd > 0 ? 0.12 : 0.3 })
        .stroke({ width: 2, color: cd > 0 ? 0x44515c : color });
      if (cd > 0) g.rect(sx, sy, SUMMONER, (SUMMONER * cd) / spell.cooldown).fill({ color: 0x000000, alpha: 0.5 });
      const labels = this.summonerSlots[slot];
      if (labels.spell !== id) {
        labels.spell = id;
        labels.icon.clear().path(new GraphicsPath(SPELL_GLYPHS[id])).fill(0xffffff).stroke({ width: 1, color: 0x0c1410, alpha: 0.6 });
        labels.icon.tint = color;
      }
      labels.icon.position.set(sx + SUMMONER / 2, sy + SUMMONER / 2 + 2);
      labels.icon.alpha = cd > 0 ? 0.3 : 1;
      labels.key.position.set(sx + 5, sy + 2);
      labels.cooldown.position.set(sx + SUMMONER / 2, sy + SUMMONER / 2 + 2);
      labels.cooldown.text = cd <= 0 ? '' : seconds(cd);
      labels.name.text = tName(spell.name);
      labels.name.position.set(sx + SUMMONER / 2, sy + SUMMONER + 3);
    });

    const itemY = py + 12 + (SLOT - SUMMONER) / 2;
    this.drawPotion(g, over, player, rowX + groupW - 2 * SUMMONER - SUMMONER_GAP, itemY);
    this.drawWard(g, over, player, rowX + groupW - SUMMONER, itemY);

    const active = new Set([readiedOf(player), evasionOf(player), dominusOf(player), grandmasterOf(player), chargingOf(player)].map((s) => s?.slot));
    ABILITY_SLOTS.forEach((slot, i) => {
      const ability = player.def.abilities[slot];
      const sx = rowX + i * (SLOT + SLOT_GAP);
      const sy = py + 12;
      const labels = this.slots[slot];
      labels.key.position.set(sx + 6, sy + 3);
      labels.cooldown.position.set(sx + SLOT / 2, sy + SLOT / 2);
      labels.key.alpha = ability ? 1 : 0.35;
      labels.plus.position.set(sx + (SLOT - PLUS) / 2, py - PLUS - 6);
      labels.plus.visible = canRankUp(player, slot);
      if (!ability) {
        g.roundRect(sx, sy, SLOT, SLOT, 8).fill({ color: 0x141c18, alpha: 0.9 }).stroke({ width: 1, color: 0x2c3833 });
        labels.cooldown.text = '';
        labels.icon.visible = false;
        return;
      }
      const rank = player.ranks[slot];
      const cd = player.cooldowns[slot];
      const ready = cd <= 0;
      // A second part is another skill for as long as it's open: its own icon and cost, and no cooldown
      // shown. The first part's cooldown runs on underneath and shows once this is used or lapses, like LoL.
      const recast = recastOf(player, slot);
      // Channeling artillery: each press fires a shot, and the number is how many are left.
      const rite = riteOf(player)?.slot === slot ? riteOf(player) : null;
      const cost = recast ? ('recastCost' in ability ? ability.recastCost : 0) : ability.manaCost;
      const affordable = player.mana >= atRank(cost, rank);
      const usable = affordable && (!recast || ((recast.delay ?? 0) <= 0 && recastInReach(info.view, player, slot)));
      // Being aimed, readied for the next attack, or still running.
      const lit = info.aiming === slot || active.has(slot) || !!recast || !!rite;
      // Both are asked for every time, so the second is ready before it's first needed.
      const [first, second] = [false, true].map((alt) => iconTexture(`${player.def.id}-${slot}-${alt}`, () => abilityIcon(player.def.id, slot, alt)));
      const texture = showsSecond(player, slot) ? (second ?? first) : first;
      labels.icon.visible = !!texture;
      if (texture) {
        labels.icon.texture = texture;
        labels.icon.setSize(SLOT - 2);
        labels.icon.position.set(sx + 1, sy + 1);
        // LoL's tints: gray before it's learned, blue without the mana for it.
        labels.icon.tint = rank === 0 ? 0x4a5257 : usable ? 0xffffff : rite ? 0xffffff : recast && affordable ? 0x7d858a : ready || recast ? 0x5f7fd0 : 0xffffff;
        labels.icon.alpha = rank === 0 ? 0.55 : 1;
      }
      if (rank === 0) {
        // Not learned yet.
        g.roundRect(sx, sy, SLOT, SLOT, 4).fill({ color: 0x10171a, alpha: 0.95 });
        over.roundRect(sx, sy, SLOT, SLOT, 4).stroke({ width: 2, color: 0x2c3833 });
        labels.key.alpha = 0.45;
        labels.cooldown.text = '';
      } else {
        g.roundRect(sx, sy, SLOT, SLOT, 4).fill(0x1a2a36);
        const waiting = !ready && !recast && !rite;
        if (waiting) {
          const full = cooldownOf(player, ability.cooldown, rank) * (ability.kind === 'steelTempest' ? 1 - tempestHaste(player, ability) : 1);
          over.rect(sx + 1, sy + 1, SLOT - 2, SLOT - 2).fill({ color: 0x050a10, alpha: 0.45 });
          pie(over, sx + 1, sy + 1, SLOT - 2, cd / full);
        }
        if (recast) {
          // How long the second part stays open.
          over.rect(sx + 1, sy + SLOT - 6, SLOT - 2, 5).fill({ color: 0x000000, alpha: 0.7 });
          over.rect(sx + 1, sy + SLOT - 6, (SLOT - 2) * clamp(recast.remaining / recast.total, 0, 1), 5).fill(0xffe08a);
        }
        over.roundRect(sx, sy, SLOT, SLOT, 4).stroke({ width: lit ? 3 : 2, color: lit ? 0xffd97a : waiting ? 0x44515c : 0xa08a55 });
        labels.cooldown.text = rite ? String(rite.shotsLeft) : !waiting ? '' : seconds(cd);
      }
      // Rank pips under the slot.
      const maxRank = slot === 'R' ? ULTIMATE_MAX_RANK : BASIC_MAX_RANK;
      const pipW = (SLOT - (maxRank - 1) * 3) / maxRank;
      for (let r = 0; r < maxRank; r++) {
        g.rect(sx + r * (pipW + 3), sy + SLOT + 4, pipW, 4).fill(r < rank ? COLORS.gold : 0x2c3833);
      }
    });

    this.points.text = player.skillPoints > 0 ? t().hud.skillPoints(player.skillPoints) : '';
    this.points.position.set(px + PANEL_W / 2, py - PLUS - 12);

    // Health and mana (or energy), with their regeneration per second at the right end.
    const { maxHp, maxMana, hpRegen, manaRegen } = player.stats;
    const barX = px + 16;
    const barW = PANEL_W - 32;
    const hpY = py + 96;
    const hpH = 16;
    const manaY = hpY + hpH + 3;
    const manaH = 13;
    // A shield shows as a white stretch after the health; past full health the bar shrinks to fit it, like LoL's.
    const shieldAmount = alive ? shieldOf(player) : 0;
    const barScale = Math.max(maxHp, (alive ? player.hp : 0) + shieldAmount);
    const hpFrac = alive ? clamp(player.hp / barScale, 0, 1) : 0;
    g.rect(barX, hpY, barW, hpH).fill(0x0a0f0c).stroke({ width: 1, color: 0x2c3833 });
    g.rect(barX, hpY, barW * hpFrac, hpH).fill(COLORS.hpAlly);
    if (shieldAmount > 0) g.rect(barX + barW * hpFrac, hpY, (barW * shieldAmount) / barScale, hpH).fill(0xf4f1e8);
    // Rounded like the max, but never 0 while alive.
    this.hpText.text = `${alive ? Math.max(1, Math.round(player.hp)) : 0} / ${Math.round(maxHp)}`;
    this.hpText.position.set(barX + barW / 2, hpY + hpH / 2);
    this.hpRegen.text = `+${hpRegen.toFixed(1)}`;
    this.hpRegen.position.set(barX + barW - 4, hpY + hpH / 2);
    const hasMana = maxMana > 0;
    this.manaText.visible = this.manaRegen.visible = hasMana;
    if (hasMana) {
      const manaFrac = alive ? clamp(player.mana / maxMana, 0, 1) : 0;
      g.rect(barX, manaY, barW, manaH).fill(0x0a0f0c).stroke({ width: 1, color: 0x2c3833 });
      g.rect(barX, manaY, barW * manaFrac, manaH).fill(resourceColor(player.def));
      this.manaText.text = `${alive ? Math.round(player.mana) : 0} / ${Math.round(maxMana)}`;
      this.manaText.position.set(barX + barW / 2, manaY + manaH / 2);
      // Flow fills by walking and Fury by fighting, not over time. Fury is marked where an ability can spend it.
      const { resource, passive } = player.def;
      if (passive?.kind === 'fury') {
        const x = barX + (barW * passive.cost) / maxMana;
        g.rect(x - 1, manaY, 2, manaH).fill(hasFury(player) ? 0xffd9a0 : 0x5c6a64);
      }
      this.manaRegen.text =
        resource === 'fury' ? '' : resource === 'flow' ? (player.mana >= maxMana - 1e-6 ? t().hud.shieldReady : '') : `+${manaRegen.toFixed(1)}`;
      this.manaRegen.position.set(barX + barW - 4, manaY + manaH / 2);
    }

    this.info.text = `${info.status}\n${t().hud.info(Math.round(info.fps), info.tickRate, info.cameraLocked)} · v${VERSION}`;
    this.info.position.set(screenW - 16, 14);
    const [headline = '', ...rest] = (info.banner ?? '').split('\n');
    this.banner.text = headline;
    this.bannerNote.text = rest.join('\n');
    this.banner.position.set(screenW / 2, 24);
    this.bannerNote.position.set(screenW / 2, 72);
  }

  /** The potion slot: how many are left, and while one runs, its seconds left (with the queued ones). */
  private drawPotion(g: Graphics, over: Graphics, player: Unit, x: number, y: number): void {
    const active = potionOf(player);
    this.drawItem(g, over, this.potion, 'potion', POTION_ICON, x, y, player.potions, player.potions > 0 || !!active, canDrinkPotion(player));
    if (active) {
      over.rect(x + 1, y + 1, SUMMONER - 2, SUMMONER - 2).fill({ color: 0x050a10, alpha: 0.35 });
      pie(over, x + 1, y + 1, SUMMONER - 2, 1 - clamp(active.remaining / POTION.duration, 0, 1));
      over.roundRect(x, y, SUMMONER, SUMMONER, 4).stroke({ width: 3, color: 0x7dff9a });
    }
    this.potion.left.text = active ? String(Math.ceil(active.remaining + active.queued * POTION.duration)) : '';
  }

  /** The ward slot: charges in hand, and with none, how long until the next. Dark for the moment between two wards. */
  private drawWard(g: Graphics, over: Graphics, player: Unit, x: number, y: number): void {
    const { charges, next, total, cooldown } = player.wards ?? { charges: 0, next: 0, total: 1, cooldown: 0 };
    this.drawItem(g, over, this.ward, 'ward', WARD_ICON, x, y, charges, charges > 0, canPlaceWard(player));
    if (charges > 0) pie(over, x + 1, y + 1, SUMMONER - 2, cooldown / WARDING.cooldown);
    else pie(over, x + 1, y + 1, SUMMONER - 2, next / total);
    // While there is one to place, the next one's progress is a thin line at the bottom.
    if (charges > 0 && next > 0) over.rect(x + 2, y + SUMMONER - 4, (SUMMONER - 4) * (1 - next / total), 2).fill(COLORS.gold);
    this.ward.left.text = charges > 0 ? '' : seconds(next);
    if (charges <= 0) this.ward.count.text = ''; // the countdown says it
    this.ward.left.y += 4; // clear of the key: it can have three digits
  }

  private drawItem(g: Graphics, over: Graphics, slot: ItemSlot, id: string, svg: string, x: number, y: number, count: number, lit: boolean, usable: boolean): void {
    const texture = iconTexture(id, () => svg);
    if (texture) slot.icon.texture = texture;
    slot.icon.setSize(SUMMONER - 2);
    slot.icon.position.set(x + 1, y + 1);
    slot.icon.tint = lit ? 0xffffff : 0x4a5257;
    slot.icon.alpha = lit ? 1 : 0.55;
    g.roundRect(x, y, SUMMONER, SUMMONER, 4).fill(0x1a1013);
    over.roundRect(x, y, SUMMONER, SUMMONER, 4).stroke({ width: 2, color: usable ? 0xa08a55 : 0x44515c });
    slot.key.position.set(x + 5, y + 2);
    slot.count.text = String(count);
    slot.count.position.set(x + SUMMONER - 4, y + SUMMONER);
    slot.left.position.set(x + SUMMONER / 2, y + SUMMONER / 2 - 2);
    slot.name.position.set(x + SUMMONER / 2, y + SUMMONER + 3);
  }
}
