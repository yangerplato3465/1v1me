import { describe, expect, it } from 'vitest';
import {
  ITEMS,
  MELEE_MINION,
  TICK_RATE,
  VEILED_FIST,
  WAYFINDER,
  atRank,
  type DragonsRageAbility,
  type FlurryPassive,
  type SafeguardAbility,
  type SonicWaveAbility,
  type TempestAbility,
} from './defs';
import { mitigate, World, attackSpeedOf, isAirborne, moveSpeedOf, recastInReach, recastOf, shieldOf, type SimEvent, type Unit } from './world';

const STEP = 1 / TICK_RATE;
const r1 = (v: Parameters<typeof atRank>[0]) => atRank(v, 1);
const Q = VEILED_FIST.abilities.Q as SonicWaveAbility;
const W = VEILED_FIST.abilities.W as SafeguardAbility;
const E = VEILED_FIST.abilities.E as TempestAbility;
const R = VEILED_FIST.abilities.R as DragonsRageAbility;
const PASSIVE = VEILED_FIST.passive as FlurryPassive;
/** At level 1 his bonus AD is just his starting item, Guardian's Hammer. */
const BONUS_AD = ITEMS.guardiansHammer.stats.attackDamage!;

function setup(enemies: { x: number; y: number }[]) {
  const world = new World();
  const me = world.addUnit(VEILED_FIST, 'blue', { x: 1000, y: 750 });
  world.buy(me, 'guardiansHammer');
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

describe('Veiled Fist: Echo Strike', () => {
  it('marks the first enemy hit, then dashes to it for more damage the more health it is missing', () => {
    const { world, me, foes } = setup([{ x: 1800, y: 750 }]);
    const energy = me.mana;
    cast(world, me, 'Q', foes[0].pos);
    const first = run(world, 1);
    const q1 = mitigate(r1(Q.damage) + Q.bonusAdRatio * BONUS_AD, 'physical', foes[0]);
    expect(damageTo(first, foes[0])[0]?.amount).toBeCloseTo(q1);
    expect(recastOf(me, 'Q')?.targetId).toBe(foes[0].id);
    // The cooldown runs from the first cast, through the recast window.
    expect(me.cooldowns.Q).toBeGreaterThan(0);

    foes[0].hp = foes[0].stats.maxHp / 2;
    cast(world, me, 'Q', foes[0].pos);
    expect(me.dash).not.toBeNull();
    const second = run(world, 1);
    expect(damageTo(second, foes[0])[0]?.amount).toBeCloseTo(q1 * 1.5);
    // The arrival is its own moment, for the client's impact effect.
    expect(second.filter((e) => e.type === 'resonate' && e.unitId === me.id && e.targetId === foes[0].id)).toHaveLength(1);
    expect(first.some((e) => e.type === 'resonate')).toBe(false);
    expect(me.pos.x).toBeGreaterThan(1800 - 200);
    expect(recastOf(me, 'Q')).toBeNull();
    // 50 for the throw, 25 for the dash (Flurry and regen give a little back).
    expect(me.mana).toBeLessThan(energy - r1(Q.manaCost) - r1(Q.recastCost) + 40);
  });

  it('has no recast when the missile misses', () => {
    const { world, me } = setup([{ x: 1000, y: 1600 }]);
    cast(world, me, 'Q', { x: 2500, y: 750 });
    run(world, 1);
    expect(recastOf(me, 'Q')).toBeNull();
  });
});

describe('Veiled Fist: Guardian Leap', () => {
  it('shields himself in place with no ally under the cursor, then the recast grants omnivamp', () => {
    const { world, me, foes } = setup([{ x: 1150, y: 750 }]);
    cast(world, me, 'W', { x: 1000, y: 750 });
    run(world, STEP);
    expect(shieldOf(me)).toBeCloseTo(r1(W.shield));
    expect(recastOf(me, 'W')).not.toBeNull();

    cast(world, me, 'W', me.pos);
    expect(me.statuses.some((s) => s.kind === 'omnivamp')).toBe(true);
    me.hp = 300;
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    const events = run(world, 1);
    const dealt = events.filter((e) => e.type === 'damage' && e.sourceId === me.id).reduce((n, e) => n + (e.type === 'damage' ? e.amount : 0), 0);
    expect(dealt).toBeGreaterThan(0);
    expect(me.hp).toBeGreaterThanOrEqual(300 + dealt * r1(W.vamp) - 1);
  });

  it('dashes to an allied minion under the cursor', () => {
    const { world, me } = setup([]);
    const minion = world.addUnit(MELEE_MINION, 'blue', { x: 1600, y: 750 });
    cast(world, me, 'W', minion.pos);
    expect(me.dash).not.toBeNull();
    run(world, 0.6);
    expect(me.dash).toBeNull();
    expect(me.pos.x).toBeGreaterThan(1600 - 150);
    expect(shieldOf(me)).toBeCloseTo(r1(W.shield));
  });
});

describe('Veiled Fist: Thunder Stomp', () => {
  it('hits and marks everything around him, and the recast slows the marked, fading out', () => {
    const { world, me, foes } = setup([
      { x: 1300, y: 750 },
      { x: 2000, y: 750 },
    ]);
    cast(world, me, 'E', me.pos);
    const events = run(world, 0.4);
    expect(damageTo(events, foes[0])[0]?.amount).toBeCloseTo(mitigate(r1(E.damage) + E.adRatio * me.stats.attackDamage, 'magic', foes[0]));
    expect(damageTo(events, foes[1])).toHaveLength(0);
    expect(recastOf(me, 'E')).not.toBeNull();

    cast(world, me, 'E', me.pos);
    run(world, STEP);
    const full = WAYFINDER.moveSpeed;
    expect(moveSpeedOf(foes[0])).toBeCloseTo(full * (1 - r1(E.slow)), -1);
    run(world, E.slowDuration * 0.75);
    expect(moveSpeedOf(foes[0])).toBeGreaterThan(full * (1 - r1(E.slow) * 0.3));
    expect(moveSpeedOf(foes[1])).toBe(full);
  });
});

describe('Veiled Fist: Serpent Kick', () => {
  it('roots, then kicks the champion 800 away, airborne, crashing into whoever is behind it', () => {
    const { world, me, foes } = setup([
      { x: 1250, y: 750 },
      { x: 1700, y: 760 },
    ]);
    cast(world, me, 'R', foes[0].pos);
    expect(moveSpeedOf(foes[0])).toBe(0);
    run(world, R.castTime + STEP);
    expect(isAirborne(foes[0])).toBe(true);
    const events = run(world, R.knockTime);
    expect(foes[0].pos.x).toBeCloseTo(1250 + R.knockDistance, -1);
    const kick = mitigate(r1(R.damage) + R.bonusAdRatio * BONUS_AD, 'physical', foes[1]);
    expect(damageTo(events, foes[1])[0]?.amount).toBeCloseTo(kick);
    expect(events.some((e) => e.type === 'knockup' && e.unitId === foes[1].id)).toBe(true);
  });

  it('walks into range when the target is too far', () => {
    const { world, me, foes } = setup([{ x: 1900, y: 750 }]);
    cast(world, me, 'R', foes[0].pos);
    expect(me.order.kind).toBe('castMove');
  });
});

describe('Veiled Fist: Momentum', () => {
  it('after an ability, the next two attacks are faster and restore energy', () => {
    const { world, me, foes } = setup([{ x: 1150, y: 750 }]);
    foes[0].autoAttack = false;
    const base = attackSpeedOf(me);
    cast(world, me, 'W', me.pos);
    expect(attackSpeedOf(me)).toBeCloseTo(base + VEILED_FIST.attackSpeed * PASSIVE.attackSpeed, 3);
    me.mana = 0;
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    run(world, 3);
    // 20 + 10 from Flurry, plus about 30 regenerated over 3 s.
    expect(me.mana).toBeGreaterThan(PASSIVE.energy[0][1] + PASSIVE.energy[0][2] + 20);
    expect(me.statuses.some((s) => s.kind === 'flurry')).toBe(false);
  });
});

describe('Veiled Fist: cooldowns through both parts', () => {
  it('starts the cooldown on the first cast, and the second part neither restarts nor shortens it', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750 }]);
    cast(world, me, 'Q', foes[0].pos);
    run(world, 2);
    const before = me.cooldowns.Q;
    expect(before).toBeCloseTo(r1(Q.cooldown) - 2, 1);
    cast(world, me, 'Q', foes[0].pos);
    run(world, STEP);
    expect(recastOf(me, 'Q')).toBeNull();
    expect(me.cooldowns.Q).toBeCloseTo(before - STEP);
  });

  it('an unused second part lapses, leaving the rest of the cooldown', () => {
    const { world, me } = setup([]);
    cast(world, me, 'W', me.pos);
    run(world, W.recastWindow + 0.1);
    expect(recastOf(me, 'W')).toBeNull();
    expect(me.cooldowns.W).toBeCloseTo(r1(W.cooldown) - W.recastWindow - 0.1, 1);
  });

  it('loses the dash when the marked target dies', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750 }]);
    cast(world, me, 'Q', foes[0].pos);
    run(world, 0.6);
    expect(recastOf(me, 'Q')).not.toBeNull();
    foes[0].hp = 0;
    foes[0].respawnIn = 5;
    run(world, STEP);
    expect(recastOf(me, 'Q')).toBeNull();
  });

  it('only dashes to a mark within reach', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750 }]);
    cast(world, me, 'Q', foes[0].pos);
    run(world, 0.6);
    expect(recastInReach(world, me, 'Q')).toBe(true);
    foes[0].pos = { x: me.pos.x + Q.recastRange + 20, y: 750 };
    expect(recastInReach(world, me, 'Q')).toBe(false);
  });

  it('keeps Cripple until something marked is near, and opens it 0.1 s after the stomp', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750 }]);
    cast(world, me, 'E', me.pos);
    while (!recastOf(me, 'E')) world.step(STEP);
    const energy = me.mana;
    cast(world, me, 'E', me.pos); // too early: it waits, then goes off
    expect(recastOf(me, 'E')).not.toBeNull();
    foes[0].pos = { x: me.pos.x + E.recastRange + 200, y: 750 };
    run(world, 0.2);
    expect(recastOf(me, 'E')).not.toBeNull(); // nobody in reach: not spent
    expect(me.mana).toBeGreaterThanOrEqual(energy);
    foes[0].pos = { x: me.pos.x + 200, y: 750 };
    cast(world, me, 'E', me.pos);
    expect(recastOf(me, 'E')).toBeNull();
    expect(foes[0].statuses.some((s) => s.kind === 'slow')).toBe(true);
  });
});
