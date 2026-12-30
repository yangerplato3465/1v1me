import { describe, expect, it } from 'vitest';
import {
  ARCANE_ASCENDANT,
  ITEMS,
  TICK_RATE,
  WAYFINDER,
  atRank,
  type ArcanopulseAbility,
  type EyeAbility,
  type ManaSurgePassive,
  type RiteAbility,
  type SkillshotAbility,
} from './defs';
import { mitigate, World, chargingOf, isStunned, moveSpeedOf, riteOf, type SimEvent, type Unit } from './world';

const STEP = 1 / TICK_RATE;
const r1 = (v: Parameters<typeof atRank>[0]) => atRank(v, 1);
const Q = ARCANE_ASCENDANT.abilities.Q as ArcanopulseAbility;
const W = ARCANE_ASCENDANT.abilities.W as EyeAbility;
const E = ARCANE_ASCENDANT.abilities.E as SkillshotAbility;
const R = ARCANE_ASCENDANT.abilities.R as RiteAbility;
const PASSIVE = ARCANE_ASCENDANT.passive as ManaSurgePassive;
/** He starts with Guardian's Orb. */
const ITEM_AP = ITEMS.guardiansOrb.stats.abilityPower!;

function setup(enemies: { x: number; y: number }[]) {
  const world = new World();
  const me = world.addUnit(ARCANE_ASCENDANT, 'blue', { x: 1000, y: 750 });
  world.buy(me, 'guardiansOrb');
  const foes = enemies.map((p) => world.addUnit(WAYFINDER, 'red', p));
  for (const f of foes) f.autoAttack = false;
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
const cast = (world: World, me: Unit, slot: 'Q' | 'W' | 'E' | 'R', target: { x: number; y: number }, release = false) =>
  world.issue({ type: 'cast', unitId: me.id, slot, target, ...(release ? { release: true } : {}) });

describe('Arcane Ascendant: Arc Lance (charged beam)', () => {
  it('reaches only its minimum range on a quick release', () => {
    const { world, me, foes } = setup([{ x: 1000 + 900, y: 750 }]);
    cast(world, me, 'Q', foes[0].pos);
    cast(world, me, 'Q', foes[0].pos, true);
    expect(damageTo(run(world, 1), foes[0])).toHaveLength(0);
  });

  it('grows to full range over its charge time, then hits everyone in the line', () => {
    const { world, me, foes } = setup([
      { x: 1000 + 600, y: 750 },
      { x: 1000 + 1400, y: 760 },
    ]);
    const manaBefore = me.mana;
    cast(world, me, 'Q', foes[1].pos);
    expect(me.mana).toBeCloseTo(manaBefore - r1(Q.manaCost));
    run(world, Q.chargeTime + 0.1);
    cast(world, me, 'Q', foes[1].pos, true);
    // Rooted for the cast time before the beam goes off.
    const before = run(world, Q.castTime - 0.1);
    expect(damageTo(before, foes[0])).toHaveLength(0);
    const events = run(world, 0.2);
    const expected = mitigate(r1(Q.damage) + Q.apRatio * ITEM_AP, 'magic', foes[0]);
    expect(damageTo(events, foes[0])[0]?.amount).toBeCloseTo(expected);
    expect(damageTo(events, foes[1])[0]?.amount).toBeCloseTo(expected);
    expect(me.cooldowns.Q).toBeGreaterThan(0);
  });

  it('slows its caster as it charges and blocks attacks and other spells', () => {
    const { world, me, foes } = setup([{ x: 1000 + 400, y: 750 }]);
    cast(world, me, 'Q', foes[0].pos);
    run(world, Q.chargeTime);
    expect(moveSpeedOf(me)).toBeCloseTo(ARCANE_ASCENDANT.moveSpeed * (1 - Q.maxSlow), 0);
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    cast(world, me, 'E', foes[0].pos);
    const events = run(world, 0.5);
    expect(events.some((e) => e.type === 'attackStart' && e.unitId === me.id)).toBe(false);
    expect(me.cooldowns.E).toBe(0);
    expect(chargingOf(me)).not.toBeNull();
  });

  it('fizzles when held too long, refunding half its mana', () => {
    const { world, me } = setup([]);
    const manaBefore = me.mana;
    cast(world, me, 'Q', { x: 2000, y: 750 });
    run(world, Q.maxHold + 0.1);
    expect(chargingOf(me)).toBeNull();
    // Regen over the hold is small next to the refund.
    expect(me.mana).toBeGreaterThan(manaBefore - r1(Q.manaCost) * (1 - Q.fizzleRefund));
    expect(me.mana).toBeLessThan(manaBefore - r1(Q.manaCost) * (1 - Q.fizzleRefund) + 15);
    expect(me.cooldowns.Q).toBeGreaterThan(0);
  });
});

describe('Arcane Ascendant: Eye of Ruin', () => {
  it('lands after a delay, hitting harder and slowing more in the center', () => {
    const { world, me, foes } = setup([
      { x: 1800, y: 750 },
      { x: 1800, y: 750 + 200 },
    ]);
    cast(world, me, 'W', { x: 1800, y: 750 });
    const early = run(world, W.castTime + W.delay - 0.1);
    expect(damageTo(early, foes[0])).toHaveLength(0);
    const events = run(world, 0.2);
    const base = mitigate(r1(W.damage) + W.apRatio * ITEM_AP, 'magic', foes[0]);
    expect(damageTo(events, foes[0])[0]?.amount).toBeCloseTo(base * W.centerMultiplier);
    expect(damageTo(events, foes[1])[0]?.amount).toBeCloseTo(base);
    expect(moveSpeedOf(foes[0])).toBeLessThan(moveSpeedOf(foes[1]));
    // The center slow decays toward the outer slow.
    run(world, W.slowDuration - 0.2);
    expect(moveSpeedOf(foes[0])).toBeCloseTo(WAYFINDER.moveSpeed * (1 - W.slow), -1);
  });
});

describe('Arcane Ascendant: Static Orb', () => {
  it('stuns the first enemy hit, longer the further it flew', () => {
    const near = setup([{ x: 1000 + 200, y: 750 }]);
    cast(near.world, near.me, 'E', near.foes[0].pos);
    const nearEvents = run(near.world, 1);
    const nearStun = nearEvents.find((e) => e.type === 'stunned');
    const far = setup([{ x: 1000 + 1100, y: 750 }]);
    cast(far.world, far.me, 'E', far.foes[0].pos);
    const farEvents = run(far.world, 1.5);
    const farStun = farEvents.find((e) => e.type === 'stunned');
    expect(nearStun?.type === 'stunned' && nearStun.seconds).toBeCloseTo(E.stun!.min + E.stun!.perUnit * (200 - 65 - 60), 1);
    expect(farStun?.type === 'stunned' && farStun.seconds).toBeGreaterThan(2);
    expect(damageTo(farEvents, far.foes[0])[0]?.amount).toBeCloseTo(mitigate(r1(E.damage) + E.apRatio! * ITEM_AP, 'magic', far.foes[0]));
    expect(isStunned(far.foes[0])).toBe(true);
  });
});

describe('Arcane Ascendant: Rite of Ascension', () => {
  it('fires a limited number of shots that grow stronger with each champion hit', () => {
    const { world, me, foes } = setup([{ x: 4000, y: 750 }]);
    cast(world, me, 'R', foes[0].pos);
    expect(riteOf(me)?.shotsLeft).toBe(r1(R.shots));
    const hits: number[] = [];
    for (let i = 0; i < r1(R.shots); i++) {
      run(world, R.shotInterval + 0.02);
      cast(world, me, 'R', foes[0].pos);
      hits.push(...damageTo(run(world, R.delay + 0.05), foes[0]).map((e) => e.amount));
      foes[0].hp = foes[0].stats.maxHp;
    }
    const base = r1(R.damage) + R.apRatio * ITEM_AP;
    const stack = r1(R.stackDamage) + R.stackApRatio * ITEM_AP;
    expect(hits).toHaveLength(r1(R.shots));
    hits.forEach((h, i) => expect(h).toBeCloseTo(mitigate(base + i * stack, 'magic', foes[0])));
    expect(riteOf(me)).toBeNull();
  });

  it('hits only within its radius of the center of a unit, not of its edge', () => {
    const hitAt = (offset: number) => {
      const { world, me, foes } = setup([{ x: 4000, y: 750 }]);
      cast(world, me, 'R', foes[0].pos);
      run(world, R.firstShotDelay + 0.02);
      cast(world, me, 'R', { x: 4000 - offset, y: 750 });
      return damageTo(run(world, R.delay + 0.05), foes[0]).length;
    };
    expect(hitAt(R.radius - 5)).toBe(1);
    expect(hitAt(R.radius + 5)).toBe(0);
  });

  it('flies each shot from him to its target, turning him to face it', () => {
    const { world, me } = setup([]);
    cast(world, me, 'R', { x: 3000, y: 750 });
    run(world, R.firstShotDelay + 0.02);
    cast(world, me, 'R', { x: 1000, y: 1250 });
    expect(world.zones[0]).toMatchObject({ kind: 'rite', from: { x: 1000, y: 750 }, pos: { x: 1000, y: 1250 }, total: R.delay });
    expect(me.facing).toBeCloseTo(Math.PI / 2);
  });

  it('roots at first, ends on moving after that, and refunds half the cooldown if unused', () => {
    const { world, me } = setup([]);
    cast(world, me, 'R', { x: 3000, y: 750 });
    world.issue({ type: 'move', unitId: me.id, target: { x: 0, y: 750 } });
    run(world, 0.5);
    expect(riteOf(me)).not.toBeNull();
    expect(me.pos.x).toBe(1000);
    run(world, R.rootTime);
    world.issue({ type: 'move', unitId: me.id, target: { x: 0, y: 750 } });
    expect(riteOf(me)).toBeNull();
    expect(me.cooldowns.R).toBeCloseTo(r1(R.cooldown) * (1 - R.unusedRefund) - (R.rootTime + 0.5), 0);
  });
});

describe('Arcane Ascendant: Mana Torrent', () => {
  it('restores mana on an attack every so often, double against champions', () => {
    const { world, me, foes } = setup([{ x: 1000 + 400, y: 750 }]);
    me.mana = 100;
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    const events = run(world, 1.5);
    const surge = events.find((e) => e.type === 'manaSurge');
    expect(surge?.type === 'manaSurge' && surge.amount).toBe(PASSIVE.restore[0] * PASSIVE.championMultiplier);
    const after = events.filter((e) => e.type === 'manaSurge');
    expect(after).toHaveLength(1);
  });

  it('waits rather than going off at full mana', () => {
    const { world, me, foes } = setup([{ x: 1000 + 400, y: 750 }]);
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    expect(run(world, 1.5).some((e) => e.type === 'manaSurge')).toBe(false);
  });
});
