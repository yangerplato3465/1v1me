import { describe, expect, it } from 'vitest';
import {
  EXILED_BLADE,
  ITEMS,
  TICK_RATE,
  WAYFINDER,
  atRank,
  type FlowShieldPassive,
  type LastBreathAbility,
  type SkillshotAbility,
  type SteelTempestAbility,
  type SweepingBladeAbility,
  type WindWallAbility,
} from './defs';
import { World, isAirborne, shieldOf, stormStacks, type SimEvent, type Unit } from './world';

const STEP = 1 / TICK_RATE;
const r1 = (v: Parameters<typeof atRank>[0]) => atRank(v, 1);
const Q = EXILED_BLADE.abilities.Q as SteelTempestAbility;
const W = EXILED_BLADE.abilities.W as WindWallAbility;
const E = EXILED_BLADE.abilities.E as SweepingBladeAbility;
const R = EXILED_BLADE.abilities.R as LastBreathAbility;
const PASSIVE = EXILED_BLADE.passive as FlowShieldPassive;
/** He starts with Guardian's Hammer: all his bonus AD at level 1. */
const BONUS_AD = ITEMS.guardiansHammer.stats.attackDamage!;
const Q_DAMAGE = r1(Q.damage) + Q.adRatio * (EXILED_BLADE.attackDamage + BONUS_AD);

function setup(enemies: { x: number; y: number }[]) {
  const world = new World();
  const me = world.addUnit(EXILED_BLADE, 'blue', { x: 1000, y: 750 });
  world.buy(me, 'guardiansHammer');
  me.mana = 0; // empty Flow, so the shield doesn't get in the way
  const foes = enemies.map((p) => world.addUnit(WAYFINDER, 'red', p));
  return { world, me, foes };
}

function run(world: World, seconds: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    world.step(STEP);
    events.push(...world.drainEvents());
  }
  return events;
}

const damageTo = (events: SimEvent[], unit: Unit) =>
  events.filter((e): e is Extract<SimEvent, { type: 'damage' }> => e.type === 'damage' && e.targetId === unit.id);
const cast = (world: World, me: Unit, slot: 'Q' | 'W' | 'E' | 'R', target: { x: number; y: number }) =>
  world.issue({ type: 'cast', unitId: me.id, slot, target });

describe('Exiled Blade: Flow', () => {
  it('fills as he walks, then shields the first hit from a champion and empties', () => {
    const { world, me, foes } = setup([{ x: 3000, y: 750 }]);
    world.issue({ type: 'move', unitId: me.id, target: { x: 1590, y: 750 } });
    run(world, 2);
    expect(me.mana).toBeCloseTo(590 / PASSIVE.unitsPerFlow[0][1], 1);

    me.mana = me.stats.maxMana;
    foes[0].pos = { x: me.pos.x + 500, y: 750 };
    world.issue({ type: 'attack', unitId: foes[0].id, targetId: me.id });
    const events = run(world, 1.5);
    expect(events.some((e) => e.type === 'flowShield')).toBe(true);
    expect(me.mana).toBeLessThan(1);
    // The shield (125 at level 1) soaked the whole first attack.
    expect(me.hp).toBe(me.stats.maxHp);
  });
});

describe('Exiled Blade: Steel Tempest', () => {
  it('thrusts in a line, stacks on hits, and the third cast throws a whirlwind that knocks up', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750 }]);
    const foe = foes[0];
    foe.hp = foe.stats.maxHp = 1e5;

    cast(world, me, 'Q', foe.pos);
    let events = run(world, Q.castTime + 0.1);
    expect(damageTo(events, foe).map((d) => d.amount)).toEqual([Q_DAMAGE]);
    expect(stormStacks(me)).toBe(1);

    run(world, Q.cooldown as number);
    cast(world, me, 'Q', foe.pos);
    run(world, Q.cooldown as number);
    expect(stormStacks(me)).toBe(2);

    cast(world, me, 'Q', foe.pos);
    run(world, Q.castTime + 0.05);
    expect(stormStacks(me)).toBe(0);
    expect(world.projectiles.some((p) => p.kind === 'skillshot' && p.knockup === Q.tornado.knockup)).toBe(true);
    events = run(world, 0.3);
    expect(events.some((e) => e.type === 'knockup' && e.unitId === foe.id)).toBe(true);
    expect(isAirborne(foe)).toBe(true);

    // Airborne: orders don't move it until it lands.
    const at = { ...foe.pos };
    world.issue({ type: 'move', unitId: foe.id, target: { x: 2000, y: 750 } });
    run(world, 0.5);
    expect(foe.pos).toEqual(at);
    run(world, Q.tornado.knockup);
    expect(isAirborne(foe)).toBe(false);
    expect(foe.pos.x).toBeGreaterThan(at.x);
  });

  it('misses outside its thin line', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750 + 65 + Q.width / 2 + 5 }]);
    cast(world, me, 'Q', { x: 1400, y: 750 });
    const events = run(world, 0.6);
    expect(damageTo(events, foes[0])).toHaveLength(0);
    expect(stormStacks(me)).toBe(0);
  });

  it('bonus attack speed shortens its cooldown and cast time', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750 }]);
    me.statuses.push({ kind: 'attackSpeed', stacks: 1, perStack: 0.5, remaining: 99 });
    cast(world, me, 'Q', foes[0].pos);
    expect(me.cast!.total).toBeCloseTo(Q.castTime * (1 - 0.5 * Q.castTimeHaste));
    expect(me.cooldowns.Q).toBeCloseTo((Q.cooldown as number) * (1 - 0.5 * Q.attackSpeedHaste));
  });

  it('stops shortening at LoL\'s floors: 1.33 s cooldown, 0.175 s thrust', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750 }]);
    me.statuses.push({ kind: 'attackSpeed', stacks: 1, perStack: 3, remaining: 99 });
    cast(world, me, 'Q', foes[0].pos);
    expect(me.cast!.total).toBeCloseTo(Q.minCastTime.thrust);
    expect(me.cooldowns.Q).toBeCloseTo(4 / 3);
  });
});

describe('Exiled Blade: Sweeping Blade', () => {
  it('dashes a fixed distance through the target, hits harder each time, and not through the same enemy twice', () => {
    const { world, me, foes } = setup([
      { x: 1300, y: 750 },
      { x: 1600, y: 1100 }, // in dash range after the first dash, but not near the first target's spot
    ]);
    const [a, b] = foes;
    cast(world, me, 'E', a.pos);
    let events = run(world, 1);
    expect(me.pos.x).toBeCloseTo(1000 + E.dashDistance, 0);
    expect(damageTo(events, a).map((d) => d.amount)).toEqual([r1(E.damage) + E.bonusAdRatio * BONUS_AD]);

    // The same enemy can't be targeted again yet.
    const before = { ...me.pos };
    cast(world, me, 'E', a.pos);
    run(world, 0.6);
    expect(me.dash).toBeNull();
    expect(me.pos).toEqual(before);

    cast(world, me, 'E', b.pos);
    events = run(world, 1);
    expect(damageTo(events, b).map((d) => d.amount)).toEqual([r1(E.damage) * (1 + E.stackBonus) + E.bonusAdRatio * BONUS_AD]);
  });

  it('Steel Tempest during the dash cuts a circle where it ends', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750 }]);
    const foe = foes[0];
    foe.hp = foe.stats.maxHp = 1e5;
    cast(world, me, 'E', foe.pos);
    world.step(STEP);
    cast(world, me, 'Q', foe.pos);
    const events = run(world, 1);
    const qHits = damageTo(events, foe).filter((d) => d.source === 'Q');
    expect(qHits.map((d) => d.amount)).toEqual([Q_DAMAGE]);
    expect(events.some((e) => e.type === 'slash' && e.radius === Q.dashRadius)).toBe(true);
    expect(stormStacks(me)).toBe(1);
  });
});

describe('Exiled Blade: Wind Wall', () => {
  it('stops enemy skillshots and attacks, but not his own team\'s', () => {
    const { world, me, foes } = setup([{ x: 2000, y: 750 }]);
    const foe = foes[0];
    cast(world, me, 'W', foe.pos);
    expect(world.walls).toHaveLength(1);
    expect(world.walls[0].width).toBe(r1(W.width));

    cast(world, foe, 'Q', me.pos);
    let events = run(world, 1.5);
    expect(events.some((e) => e.type === 'blocked')).toBe(true);
    expect(damageTo(events, me)).toHaveLength(0);

    world.issue({ type: 'attack', unitId: foe.id, targetId: me.id });
    events = run(world, 2);
    expect(damageTo(events, me)).toHaveLength(0);

    run(world, W.duration);
    expect(world.walls).toHaveLength(0);
    const wq = WAYFINDER.abilities.Q as SkillshotAbility;
    foe.cooldowns.Q = 0;
    cast(world, foe, 'Q', me.pos);
    events = run(world, 1.5);
    expect(damageTo(events, me).length).toBeGreaterThan(0);
    expect(wq.kind).toBe('skillshot');
  });
});

describe('Exiled Blade: Last Breath', () => {
  it('needs an airborne enemy champion in range', () => {
    const { world, me, foes } = setup([{ x: 1800, y: 750 }]);
    cast(world, me, 'R', foes[0].pos);
    expect(me.cooldowns.R).toBe(0);
  });

  it('blinks to the airborne target, keeps it up, hits it, and fills Flow', () => {
    const { world, me, foes } = setup([{ x: 2200, y: 750 }]);
    const foe = foes[0];
    foe.hp = foe.stats.maxHp = 1e5;
    foe.statuses.push({ kind: 'airborne', remaining: 0.2, total: 1 });
    cast(world, me, 'R', foe.pos);
    const events = run(world, STEP);
    expect(events.some((e) => e.type === 'lastBreath')).toBe(true);
    expect(Math.abs(me.pos.x - foe.pos.x)).toBeLessThan(100);
    expect(damageTo(events, foe).map((d) => d.amount)).toEqual([r1(R.damage) + R.bonusAdRatio * BONUS_AD]);
    expect(me.mana).toBe(me.stats.maxMana);
    expect(shieldOf(me)).toBe(0);
    run(world, 0.5);
    expect(isAirborne(foe)).toBe(true);
    run(world, R.suspend);
    expect(isAirborne(foe)).toBe(false);
  });
});
