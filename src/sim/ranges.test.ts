import { describe, expect, it } from 'vitest';
import {
  ARCANE_ASCENDANT,
  CRESCENT_MAW,
  EMBER_WARDEN,
  EXILED_BLADE,
  SHADEBLADE,
  TICK_RATE,
  VEILED_FIST,
  WAYFINDER,
  type AbilitySlot,
  type ChampionDef,
} from './defs';
import { World, type SimEvent, type Unit } from './world';

/**
 * How far each spell really reaches, checked a few units inside and outside its number. LoL
 * measures circles and targeted spells to the target's center; adding the target's body on top
 * made everything hit from further away than it looked.
 */

const STEP = 1 / TICK_RATE;
const AT = { x: 3000, y: 800 };

interface Scene {
  world: World;
  me: Unit;
  foe: Unit;
  events: SimEvent[];
}

function scene(def: ChampionDef, gap: number): Scene {
  const world = new World();
  const me = world.addUnit(def, 'blue', { ...AT });
  const foe = world.addUnit(WAYFINDER, 'red', { x: AT.x + gap, y: AT.y });
  me.ranks = { Q: 1, W: 1, E: 1, R: 1 };
  me.mana = me.stats.maxMana;
  me.autoAttack = foe.autoAttack = false;
  return { world, me, foe, events: [] };
}

function run(s: Scene, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    s.world.step(STEP);
    s.events.push(...s.world.drainEvents());
  }
}

const cast = (s: Scene, slot: AbilitySlot, target = s.foe.pos) => s.world.issue({ type: 'cast', unitId: s.me.id, slot, target: { ...target } });
const wasHit = (s: Scene, slot: AbilitySlot) => [...s.events, ...s.world.drainEvents()].some((e) => e.type === 'damage' && e.targetId === s.foe.id && e.source === slot);

/** Casts at a foe `gap` away (between centers) and says whether that spell damaged it. */
function lands(def: ChampionDef, slot: AbilitySlot, gap: number, before?: (s: Scene) => void, seconds = 1.5): boolean {
  const s = scene(def, gap);
  before?.(s);
  cast(s, slot);
  run(s, seconds);
  return wasHit(s, slot);
}

describe('circles hit whoever stands in them, by its center', () => {
  const dominus = (s: Scene) => {
    cast(s, 'R');
    run(s, 0.4);
  };
  const circles: [string, ChampionDef, AbilitySlot, number, ((s: Scene) => void)?, number?][] = [
    ['Crescent Reap', CRESCENT_MAW, 'Q', 400],
    ['Crescent Reap in Sunken Tyrant', CRESCENT_MAW, 'Q', 480, dominus],
    ['Sunken Tyrant', CRESCENT_MAW, 'R', 375],
    ['Ashen Guard', EMBER_WARDEN, 'E', 375, undefined, 2.5],
    ['Everburning', EMBER_WARDEN, 'R', 375],
    ['Thunder Stomp', VEILED_FIST, 'E', 450],
    ['Umbral Slash', SHADEBLADE, 'E', 315],
  ];
  it.each(circles)('%s', (_name, def, slot, radius, before, seconds) => {
    expect(lands(def, slot, radius - 4, before, seconds)).toBe(true);
    expect(lands(def, slot, radius + 4, before, seconds)).toBe(false);
  });

  it('Eye of Ruin, and its center', () => {
    const at = (off: number) => {
      const s = scene(ARCANE_ASCENDANT, 700 + off);
      cast(s, 'W', { x: AT.x + 700, y: AT.y });
      run(s, 1.5);
      return s.events.reduce((sum, e) => sum + (e.type === 'damage' && e.targetId === s.foe.id && e.source === 'W' ? e.amount : 0), 0);
    };
    expect(at(279)).toBe(0);
    expect(at(271)).toBeGreaterThan(0);
    expect(at(129)).toBeCloseTo(at(271));
    expect(at(121)).toBeGreaterThan(at(129) * 1.5);
  });

  it("a shadow's Umbral Slash reaches 290", () => {
    const from = (gap: number) =>
      lands(SHADEBLADE, 'E', 600 + gap, (s) => {
        cast(s, 'W', { x: AT.x + 600, y: AT.y });
        run(s, 0.5);
      });
    expect(from(286)).toBe(true);
    expect(from(294)).toBe(false);
  });
});

describe('targeted spells reach to the center of their target', () => {
  const targeted: [string, ChampionDef, AbilitySlot, number][] = [
    ['Brazier Leap', EMBER_WARDEN, 'Q', 700],
    ['Serpent Kick', VEILED_FIST, 'R', 375],
    ['Drifting Cut', EXILED_BLADE, 'E', 475],
    ['Final Mark', SHADEBLADE, 'R', 625],
  ];
  it.each(targeted)('%s', (_name, def, slot, range) => {
    // Out of range they walk in first, so look at what the order became.
    const goes = (gap: number) => {
      const s = scene(def, gap);
      cast(s, slot);
      return s.me.order.kind !== 'castMove';
    };
    expect(goes(range - 4)).toBe(true);
    expect(goes(range + 4)).toBe(false);
  });
});

describe("basic attacks have LoL's ranges, from edge to edge", () => {
  const attackers: [string, ChampionDef, number][] = [
    ['Wayfinder (Ezreal)', WAYFINDER, 550],
    ['Arcane Ascendant (Xerath)', ARCANE_ASCENDANT, 525],
    ['Exiled Blade (Yasuo)', EXILED_BLADE, 175],
    ['Veiled Fist (Lee Sin)', VEILED_FIST, 125],
    ['Crescent Maw (Renekton)', CRESCENT_MAW, 125],
    ['Ember Warden (Jax)', EMBER_WARDEN, 125],
  ];
  it.each(attackers)('%s', (_name, def, range) => {
    // Attacks from where he stands, or has to walk in first.
    const starts = (gap: number) => {
      const s = scene(def, gap);
      s.world.issue({ type: 'attack', unitId: s.me.id, targetId: s.foe.id });
      run(s, STEP);
      return !!s.me.windup && s.me.pos.x === AT.x;
    };
    const reach = range + def.radius + WAYFINDER.radius;
    expect(starts(reach - 1)).toBe(true);
    expect(starts(reach + 1)).toBe(false);
  });
});

describe('missiles and lanes', () => {
  const missiles: [string, ChampionDef, AbilitySlot, number][] = [
    ['Arcane Bolt', WAYFINDER, 'Q', 1200],
    ['Echo Strike', VEILED_FIST, 'Q', 1200],
    ['Static Orb', ARCANE_ASCENDANT, 'E', 1125],
  ];
  it.each(missiles)('%s only hits centers within its range', (_name, def, slot, range) => {
    expect(lands(def, slot, range - 4)).toBe(true);
    expect(lands(def, slot, range + 4)).toBe(false);
  });

  it('Gale Thrust is a square-ended lane: it hits any body it touches', () => {
    const reach = 450 + WAYFINDER.radius;
    expect(lands(EXILED_BLADE, 'Q', reach - 4)).toBe(true);
    expect(lands(EXILED_BLADE, 'Q', reach + 4)).toBe(false);
    const beside = (off: number) => {
      const s = scene(EXILED_BLADE, 200);
      s.foe.pos.y += off;
      cast(s, 'Q', { x: AT.x + 400, y: AT.y });
      run(s, 1);
      return wasHit(s, 'Q');
    };
    expect(beside(40 + WAYFINDER.radius - 4)).toBe(true);
    expect(beside(40 + WAYFINDER.radius + 4)).toBe(false);
  });
});
