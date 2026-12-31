import { describe, expect, it } from 'vitest';
import { fromUnitSnapshot, toUnitSnapshot } from '../net/protocol';
import {
  ARCANE_ASCENDANT,
  CASTER_MINION,
  EXILED_BLADE,
  MELEE_MINION,
  OUTER_TURRET,
  SHADEBLADE,
  SIEGE_MINION,
  TICK_RATE,
  VEILED_FIST,
  CRESCENT_MAW,
  EMBER_WARDEN,
  WAYFINDER,
  damageMultiplier,
  igniteDamage,
  type ChampionDef,
} from './defs';
import { Lane } from './lane';
import { World, mitigate, shieldOf, statsAt, type SimEvent, type Unit } from './world';

const STEP = 1 / TICK_RATE;

function run(world: World, seconds: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    world.step(STEP);
    events.push(...world.drainEvents());
  }
  return events;
}

const damageTo = (events: SimEvent[], unit: Unit, source?: string) =>
  events
    .filter((e): e is Extract<SimEvent, { type: 'damage' }> => e.type === 'damage' && e.targetId === unit.id && (!source || e.source === source))
    .map((e) => e.amount);

/** Two champions in attack range of each other; the second one's resistances are set for the test. */
function duel(attacker: ChampionDef, armor: number, magicResist: number) {
  const world = new World();
  const me = world.addUnit(attacker, 'blue', { x: 1000, y: 750 });
  const foe = world.addUnit(WAYFINDER, 'red', { x: 1200, y: 750 });
  foe.stats.armor = armor;
  foe.stats.magicResist = magicResist;
  return { world, me, foe };
}

describe("LoL's armor and magic resist formula", () => {
  it('lets 100 / (100 + resist) through, and amplifies below 0', () => {
    expect(damageMultiplier(0)).toBe(1);
    expect(damageMultiplier(25)).toBeCloseTo(0.8);
    expect(damageMultiplier(100)).toBe(0.5);
    expect(damageMultiplier(300)).toBe(0.25);
    expect(damageMultiplier(-25)).toBeCloseTo(1.2);
    expect(damageMultiplier(-100)).toBe(1.5);
  });

  // [armor, magic resist] at levels 1, 6 and 18, worked out by hand from the game files.
  it.each([
    ['Wayfinder (Ezreal)', WAYFINDER, [24, 33], [40.59, 37.345], [95.4, 51.7]],
    ['Exiled Blade (Yasuo)', EXILED_BLADE, [32, 32], [50.17, 40.0975], [110.2, 66.85]],
    ['Arcane Ascendant (Xerath)', ARCANE_ASCENDANT, [22, 30], [40.565, 35.135], [101.9, 52.1]],
    ['Veiled Fist (Lee Sin)', VEILED_FIST, [36, 32], [53.775, 40.0975], [112.5, 66.85]],
    ['Crescent Maw (Renekton)', CRESCENT_MAW, [35, 28], [55.54, 36.0975], [123.4, 62.85]],
    ['Ember Warden (Jax)', EMBER_WARDEN, [36, 32], [52.59, 40.0975], [107.4, 66.85]],
    ['Shadeblade (Zed)', SHADEBLADE, [32, 29], [50.565, 37.0975], [111.9, 63.85]],
  ])('%s grows on the stat curve', (_name, def, one, six, eighteen) => {
    for (const [level, [armor, mr]] of [[1, one], [6, six], [18, eighteen]] as const) {
      const stats = statsAt(def, level);
      expect(stats.armor).toBeCloseTo(armor, 6);
      expect(stats.magicResist).toBeCloseTo(mr, 6);
    }
  });

  it('gives minions none and the outer turret 60 of each', () => {
    for (const def of [MELEE_MINION, CASTER_MINION, SIEGE_MINION]) expect([def.armor, def.magicResist]).toEqual([0, 0]);
    expect([OUTER_TURRET.armor, OUTER_TURRET.magicResist]).toEqual([60, 60]);
  });

  it('reaches the client: a unit rebuilt from a snapshot has the same resistances', () => {
    const unit = new World().addUnit(VEILED_FIST, 'blue', { x: 500, y: 750 }, { level: 11 });
    expect(fromUnitSnapshot(toUnitSnapshot(unit)).stats).toEqual(unit.stats);
  });
});

describe('damage types', () => {
  it('armor reduces physical damage, magic resist reduces magic damage', () => {
    const physical = duel(WAYFINDER, 100, 0);
    physical.world.issue({ type: 'attack', unitId: physical.me.id, targetId: physical.foe.id });
    expect(damageTo(run(physical.world, 1), physical.foe)[0]).toBeCloseTo(WAYFINDER.attackDamage / 2);

    const magic = duel(WAYFINDER, 0, 100);
    magic.world.issue({ type: 'cast', unitId: magic.me.id, slot: 'R', target: magic.foe.pos });
    expect(damageTo(run(magic.world, 2), magic.foe, 'R')[0]).toBeCloseTo(350 / 2);
  });

  it("Ignite is true damage: no armor, magic resist or Guardian's Horn block", () => {
    const { world, me, foe } = duel(WAYFINDER, 300, 300);
    world.buy(foe, 'guardiansHorn');
    foe.stats.armor = foe.stats.magicResist = 300;
    me.summoners = { D: 'ignite', F: 'flash' };
    world.issue({ type: 'summoner', unitId: me.id, slot: 'D', target: foe.pos });
    expect(damageTo(run(world, 1.5), foe, 'ignite')[0]).toBe(igniteDamage(1) / 5);
  });
});

describe('order of effects', () => {
  it('Exhaust, then the flat block, then armor; shields soak what is left', () => {
    const { world, me, foe } = duel(WAYFINDER, 0, 0);
    world.buy(foe, 'guardiansHorn');
    foe.stats.armor = 100;
    me.statuses.push({ kind: 'exhausted', amount: 0.35, remaining: 10 });
    foe.statuses.push({ kind: 'shield', amount: 100, remaining: 10 });
    world.issue({ type: 'attack', unitId: me.id, targetId: foe.id });
    const expected = (WAYFINDER.attackDamage * 0.65 - 15) / 2;
    expect(damageTo(run(world, 1), foe)[0]).toBeCloseTo(expected);
    expect(shieldOf(foe)).toBeCloseTo(100 - expected);
  });

  it('life steal heals from the damage left after armor', () => {
    const { world, me, foe } = duel(WAYFINDER, 100, 0);
    me.stats.lifeSteal = 0.5;
    me.stats.hpRegen = 0;
    me.hp = 300;
    world.issue({ type: 'attack', unitId: me.id, targetId: foe.id });
    run(world, 1);
    expect(me.hp).toBeCloseTo(300 + (WAYFINDER.attackDamage / 2) * 0.5);
  });
});

describe('turret resistances', () => {
  const turretIn = (world: World) => [...world.units.values()].find((u) => u.def === OUTER_TURRET)!;

  it('its shots ignore 30% of armor', () => {
    const world = new World();
    const turret = world.addUnit(OUTER_TURRET, 'blue', { x: 1000, y: 750 });
    const champ = world.addUnit(WAYFINDER, 'red', { x: 1500, y: 750 });
    champ.stats.armor = 100;
    expect(mitigate(182, 'physical', champ, turret)).toBeCloseTo(182 / 1.7);
    champ.stats.armor = -50; // penetration has nothing to ignore
    expect(mitigate(182, 'physical', champ, turret)).toBeCloseTo(182 * damageMultiplier(-50));
  });

  it('Bulwark: falling to 90% health adds 30 of each for 20 s, once', () => {
    const world = new World();
    const turret = world.addUnit(OUTER_TURRET, 'red', { x: 2000, y: 750 });
    const me = world.addUnit(WAYFINDER, 'blue', { x: 1500, y: 750 });
    turret.hp = turret.stats.maxHp * 0.9 + 1;
    world.issue({ type: 'attack', unitId: me.id, targetId: turret.id });
    const shots = damageTo(run(world, 4), turret);
    expect(shots[0]).toBeCloseTo(WAYFINDER.attackDamage / 1.6);
    expect(shots[1]).toBeCloseTo(WAYFINDER.attackDamage / 1.9);
    expect(turret.statuses.filter((s) => s.kind === 'bulwark')).toHaveLength(1);
    world.issue({ type: 'stop', unitId: me.id });
    me.pos = { x: 200, y: 750 };
    run(world, 20);
    expect(mitigate(100, 'magic', turret)).toBeCloseTo(100 / 1.6);
  });

  it('loses 15 of each per minute from 11:00, down to none at 15:00', () => {
    const world = new World();
    const lane = new Lane(world);
    const at = (minutes: number) => {
      lane.time = minutes * 60;
      lane.update(1);
      const { armor, magicResist } = turretIn(world).stats;
      return [armor, magicResist];
    };
    expect([5, 11, 12, 14, 15, 20].map(at)).toEqual([[60, 60], [60, 60], [45, 45], [15, 15], [0, 0], [0, 0]]);
  });
});
