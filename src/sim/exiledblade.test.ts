import { describe, expect, it } from 'vitest';
import {
  EXILED_BLADE,
  ITEMS,
  OUTER_TURRET,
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
import { dist } from './math';
import { mitigate, World, isAirborne, lastBreathOf, shieldOf, stormStacks, type SimEvent, type Unit } from './world';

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
    expect(damageTo(events, foe).map((d) => d.amount)).toEqual([mitigate(Q_DAMAGE, 'physical', foe)]);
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
    expect(damageTo(events, a).map((d) => d.amount)).toEqual([mitigate(r1(E.damage) + E.bonusAdRatio * BONUS_AD, 'magic', a)]);

    // The same enemy can't be targeted again yet.
    const before = { ...me.pos };
    cast(world, me, 'E', a.pos);
    run(world, 0.6);
    expect(me.dash).toBeNull();
    expect(me.pos).toEqual(before);

    cast(world, me, 'E', b.pos);
    events = run(world, 1);
    expect(damageTo(events, b).map((d) => d.amount)).toEqual([mitigate(r1(E.damage) * (1 + E.stackBonus) + E.bonusAdRatio * BONUS_AD, 'magic', b)]);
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
    expect(qHits.map((d) => d.amount)).toEqual([mitigate(Q_DAMAGE, 'physical', foe)]);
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

  /** He stands at 1000 and the foe, already knocked up, at 2200; he casts. */
  function strike() {
    const { world, me, foes } = setup([{ x: 2200, y: 750 }]);
    const foe = foes[0];
    foe.hp = foe.stats.maxHp = 1e5;
    foe.statuses.push({ kind: 'airborne', remaining: 0.2, total: 1 });
    cast(world, me, 'R', foe.pos);
    return { world, me, foe };
  }

  it('comes out on the far side, facing the target, with full Flow', () => {
    const { world, me, foe } = strike();
    expect(run(world, STEP).some((e) => e.type === 'lastBreath')).toBe(true);
    expect(me.pos.x).toBeGreaterThan(foe.pos.x);
    expect(me.pos.x - foe.pos.x).toBeLessThan(EXILED_BLADE.attackRange + foe.def.radius);
    expect(Math.cos(me.facing)).toBeCloseTo(-1);
    expect(me.mana).toBe(me.stats.maxMana);
    expect(shieldOf(me)).toBe(0);
  });

  it('holds the target for the whole time, unable to act, and deals the damage as they land', () => {
    const { world, me, foe } = strike();
    const spot = { ...foe.pos };
    world.issue({ type: 'move', unitId: foe.id, target: { x: 2200, y: 1200 } });
    world.issue({ type: 'move', unitId: me.id, target: { x: 1000, y: 750 } });
    const mine = { ...me.pos };
    const held = run(world, R.suspend - 2 * STEP);
    expect(isAirborne(foe)).toBe(true);
    expect(foe.pos).toEqual(spot);
    expect(me.pos).toEqual(mine);
    cast(world, foe, 'Q', me.pos);
    expect(foe.cast).toBeNull();
    expect(damageTo(held, foe)).toEqual([]);
    const landing = run(world, 3 * STEP);
    expect(damageTo(landing, foe).map((d) => d.amount)).toEqual([mitigate(r1(R.damage) + R.bonusAdRatio * BONUS_AD, 'physical', foe)]);
    expect(isAirborne(foe)).toBe(false);
    run(world, 0.3);
    expect(me.pos).not.toEqual(mine);
  });

  it('comes out on another side when the far one is under an enemy turret', () => {
    const { world, me, foes } = setup([{ x: 2200, y: 750 }]);
    const turret = world.addUnit(OUTER_TURRET, 'red', { x: 2200 + OUTER_TURRET.attackRange + 200, y: 750 });
    foes[0].statuses.push({ kind: 'airborne', remaining: 0.5, total: 1 });
    cast(world, me, 'R', foes[0].pos);
    run(world, STEP);
    expect(dist(me.pos, foes[0].pos)).toBeLessThan(150);
    expect(dist(me.pos, turret.pos)).toBeGreaterThan(OUTER_TURRET.attackRange + OUTER_TURRET.radius + me.def.radius);
  });

  it('lets go when either of them dies, with no damage from the landing', () => {
    const kill = (u: Unit, by: Unit) => u.statuses.push({ kind: 'burn', sourceId: by.id, perTick: 1e6, ticksLeft: 1, nextTick: STEP, remaining: 1 });
    const a = strike();
    run(a.world, 0.5);
    kill(a.foe, a.me);
    run(a.world, 2 * STEP);
    expect(lastBreathOf(a.me)).toBeUndefined();

    const b = strike();
    run(b.world, 0.5);
    kill(b.me, b.foe);
    const after = run(b.world, 0.4);
    expect(isAirborne(b.foe)).toBe(false);
    expect(damageTo([...after, ...run(b.world, R.suspend)], b.foe)).toEqual([]);
  });
});
