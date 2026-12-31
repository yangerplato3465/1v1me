import { describe, expect, it } from 'vitest';
import {
  CRESCENT_MAW,
  ITEMS,
  MELEE_MINION,
  TICK_RATE,
  OUTER_TURRET,
  WAYFINDER,
  atRank,
  type ChampionDef,
  type CullAbility,
  type DominusAbility,
  type FuryPassive,
  type RendAbility,
  type SliceAbility,
} from './defs';
import { attackRangeOf, bonusAttackDamage, dominusOf, isStunned, mitigate, readiedOf, recastOf, resistsOf, shieldOf, sizeOf, World, type SimEvent, type Unit } from './world';
import { fromUnitSnapshot, toUnitSnapshot } from '../net/protocol';

const STEP = 1 / TICK_RATE;
const r1 = (v: Parameters<typeof atRank>[0]) => atRank(v, 1);
const Q = CRESCENT_MAW.abilities.Q as CullAbility;
const W = CRESCENT_MAW.abilities.W as RendAbility;
const E = CRESCENT_MAW.abilities.E as SliceAbility;
const R = CRESCENT_MAW.abilities.R as DominusAbility;
const FURY = CRESCENT_MAW.passive as FuryPassive;
const BONUS_AD = ITEMS.guardiansBlade.stats.attackDamage!;

function setup(enemies: { x: number; y: number; def?: ChampionDef }[]) {
  const world = new World();
  const me = world.addUnit(CRESCENT_MAW, 'blue', { x: 1000, y: 750 });
  world.buy(me, 'guardiansBlade');
  const foes = enemies.map((p) => world.addUnit(p.def ?? WAYFINDER, 'red', p));
  return { world, me, foes };
}

/** As if he had just been fighting: Fury drains otherwise. */
function setFury(me: Unit, amount: number): void {
  me.mana = amount;
  me.statuses.push({ kind: 'combat', remaining: FURY.combatSeconds });
}

function run(world: World, seconds: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    world.step(STEP);
    events.push(...world.drainEvents());
  }
  return events;
}

const damageTo = (events: SimEvent[], unit: Unit, source?: string) =>
  events.filter((e): e is Extract<SimEvent, { type: 'damage' }> => e.type === 'damage' && e.targetId === unit.id && (!source || e.source === source));
const cast = (world: World, me: Unit, slot: 'Q' | 'W' | 'E' | 'R', target = { x: 1500, y: 750 }) => world.issue({ type: 'cast', unitId: me.id, slot, target });

describe('Crescent Maw: Fury', () => {
  it('starts empty, gains 5 per attack (half again below half health), and none from turrets', () => {
    const { world, me, foes } = setup([{ x: 1200, y: 750 }]);
    expect(me.mana).toBe(0);
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    run(world, 0.5);
    expect(me.mana).toBe(FURY.perAttack);
    me.hp = me.stats.maxHp * 0.4;
    run(world, 1.5);
    expect(me.mana).toBeCloseTo(FURY.perAttack * 2.5);

    const siege = setup([{ x: 1300, y: 750, def: OUTER_TURRET }]);
    siege.world.issue({ type: 'attack', unitId: siege.me.id, targetId: siege.foes[0].id });
    const events = run(siege.world, 1);
    expect(damageTo(events, siege.foes[0]).length).toBeGreaterThan(0);
    expect(siege.me.mana).toBe(0);
  });

  it('drains 4 a second after 12 seconds without fighting', () => {
    const { world, me, foes } = setup([{ x: 1200, y: 750 }]);
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    run(world, 0.5);
    world.issue({ type: 'stop', unitId: me.id });
    me.mana = 60;
    run(world, FURY.combatSeconds - 0.6);
    expect(me.mana).toBeCloseTo(60);
    run(world, 5.6);
    expect(me.mana).toBeGreaterThan(60 - 5.6 * FURY.decayPerSecond - 1);
    expect(me.mana).toBeLessThan(60 - 4 * FURY.decayPerSecond);
  });

  it('comes back from the dead with none', () => {
    const { world, me, foes } = setup([{ x: 1200, y: 750 }]);
    me.mana = 80;
    me.hp = 1;
    world.issue({ type: 'attack', unitId: foes[0].id, targetId: me.id });
    const events = run(world, 20);
    expect(events.some((e) => e.type === 'respawn' && e.unitId === me.id)).toBe(true);
    expect(me.mana).toBe(0);
  });
});

describe('Crescent Maw: Crescent Reap', () => {
  it('hits everyone within 400, heals more for champions, and gives Fury', () => {
    const { world, me, foes } = setup([
      { x: 1350, y: 750 },
      { x: 1000, y: 1000, def: MELEE_MINION },
      { x: 1600, y: 750 },
    ]);
    me.hp = 500;
    const events = (cast(world, me, 'Q'), world.drainEvents());
    const amount = mitigate(r1(Q.damage) + Q.bonusAdRatio * BONUS_AD, 'physical', foes[0]);
    expect(damageTo(events, foes[0])[0].amount).toBeCloseTo(amount);
    expect(damageTo(events, foes[1])).toHaveLength(1);
    expect(damageTo(events, foes[2])).toHaveLength(0);
    const heal = r1(Q.championHeal) + Q.championHealBonusAdRatio * BONUS_AD + r1(Q.heal) + Q.healBonusAdRatio * BONUS_AD;
    expect(me.hp).toBeCloseTo(500 + heal);
    expect(me.mana).toBeCloseTo(12.5);
    expect(me.cooldowns.Q).toBeGreaterThan(0);
  });

  it('with 50 Fury spends it for more damage and triple healing, and gives none back', () => {
    const { world, me, foes } = setup([{ x: 1350, y: 750 }]);
    me.hp = 500;
    me.mana = 70;
    cast(world, me, 'Q');
    const events = world.drainEvents();
    expect(damageTo(events, foes[0])[0].amount).toBeCloseTo(mitigate(r1(Q.furyDamage) + Q.furyBonusAdRatio * BONUS_AD, 'physical', foes[0]));
    expect(me.hp).toBeCloseTo(500 + 3 * (r1(Q.championHeal) + Q.championHealBonusAdRatio * BONUS_AD));
    expect(me.mana).toBe(20);
  });
});

describe('Crescent Maw: Savage Rend', () => {
  it('makes the next attack two stunning strikes and starts its cooldown only then', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750 }]);
    cast(world, me, 'W');
    expect(readiedOf(me)?.slot).toBe('W');
    expect(me.cooldowns.W).toBe(0);
    expect(attackRangeOf(me)).toBe(175);
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    const events = run(world, 1);
    const strike = mitigate(r1(W.damage) + W.adRatio * me.stats.attackDamage, 'physical', foes[0]);
    const hits = damageTo(events, foes[0], 'W');
    expect(hits).toHaveLength(2);
    for (const h of hits) expect(h.amount).toBeCloseTo(strike);
    expect(events.filter((e) => e.type === 'stunned')).toMatchObject([{ seconds: W.stun }]);
    expect(me.mana).toBe(2 * FURY.perAttack + W.championFury);
    expect(me.cooldowns.W).toBeGreaterThan(10);
  });

  it('with Fury strikes three times, breaks shields first and stuns for 1.5 seconds', () => {
    const { world, me, foes } = setup([{ x: 1230, y: 750 }]);
    setFury(me, 50);
    foes[0].statuses.push({ kind: 'shield', amount: 5000, remaining: 10 });
    cast(world, me, 'W');
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    const events = run(world, 0.7);
    expect(damageTo(events, foes[0], 'W')).toHaveLength(3);
    expect(shieldOf(foes[0])).toBe(0);
    expect(foes[0].hp).toBeLessThan(foes[0].stats.maxHp);
    expect(isStunned(foes[0])).toBe(true);
    expect(me.mana).toBe(0);
  });

  it('stands still for the lockout, and does not go off on a turret', () => {
    const { world, me, foes } = setup([{ x: 1230, y: 750 }]);
    cast(world, me, 'W');
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    while (readiedOf(me)) world.step(STEP);
    const at = { ...me.pos };
    world.issue({ type: 'move', unitId: me.id, target: { x: 500, y: 750 } });
    run(world, 0.4);
    expect(me.pos).toEqual(at);
    run(world, 0.4);
    expect(me.pos.x).toBeLessThan(at.x);

    const siege = setup([{ x: 1300, y: 750, def: OUTER_TURRET }]);
    cast(siege.world, siege.me, 'W');
    siege.world.issue({ type: 'attack', unitId: siege.me.id, targetId: siege.foes[0].id });
    const events = run(siege.world, 1);
    expect(damageTo(events, siege.foes[0], 'attack').length).toBeGreaterThan(0);
    expect(readiedOf(siege.me)).toBeDefined();
  });

  it('runs out after 7 seconds and then cools down', () => {
    const { world, me } = setup([{ x: 3000, y: 750 }]);
    cast(world, me, 'W');
    run(world, W.duration + 0.1);
    expect(readiedOf(me)).toBeUndefined();
    expect(me.cooldowns.W).toBeGreaterThan(10);
  });
});

describe('Crescent Maw: Tearing Rush', () => {
  it('cuts through enemies, and hitting one allows a second dash', () => {
    const { world, me, foes } = setup([{ x: 1250, y: 750 }]);
    cast(world, me, 'E');
    const events = run(world, 0.6);
    expect(me.pos.x).toBeCloseTo(1000 + E.dashDistance);
    expect(damageTo(events, foes[0], 'E')).toHaveLength(1);
    expect(damageTo(events, foes[0], 'E')[0].amount).toBeCloseTo(mitigate(r1(E.damage) + E.bonusAdRatio * BONUS_AD, 'physical', foes[0]));
    expect(me.mana).toBe(E.championFury);
    expect(recastOf(me, 'E')).not.toBeNull();
    cast(world, me, 'E', { x: 500, y: 750 });
    const second = run(world, 0.6);
    expect(damageTo(second, foes[0], 'E')).toHaveLength(1);
    expect(me.pos.x).toBeCloseTo(1000);
    expect(recastOf(me, 'E')).toBeNull();
  });

  it('spends Fury only on the second dash, which strips armor', () => {
    const { world, me, foes } = setup([{ x: 1250, y: 750 }]);
    setFury(me, 55);
    cast(world, me, 'E');
    run(world, 0.6);
    expect(me.mana).toBe(65);
    const armor = resistsOf(foes[0]).armor;
    const expected = mitigate(r1(E.furyDamage) + E.furyBonusAdRatio * BONUS_AD, 'physical', foes[0]);
    cast(world, me, 'E', { x: 500, y: 750 });
    const events = run(world, 0.6);
    expect(damageTo(events, foes[0], 'E')[0].amount).toBeCloseTo(expected);
    expect(me.mana).toBe(15);
    expect(resistsOf(foes[0]).armor).toBeCloseTo(armor * (1 - r1(E.armorShred)));
    run(world, E.shredDuration);
    expect(resistsOf(foes[0]).armor).toBeCloseTo(armor);
  });

  it('missing everyone gives no second dash; Q can be cast on the way', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 1050 }]);
    cast(world, me, 'E');
    run(world, 0.2);
    cast(world, me, 'Q');
    expect(damageTo(world.drainEvents(), foes[0], 'Q')).toHaveLength(1);
    run(world, 0.5);
    expect(me.pos.x).toBeCloseTo(1000 + E.dashDistance);
    expect(recastOf(me, 'E')).toBeNull();
  });
});

describe('Crescent Maw: Sunken Tyrant', () => {
  it('adds health, reach, size and Fury, and burns everyone near twice a second for 15 seconds', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750 }]);
    foes[0].stats.maxHp = foes[0].hp = 1e5;
    const before = me.stats.maxHp;
    cast(world, me, 'R');
    const events = run(world, R.castTime + 0.05);
    expect(me.stats.maxHp).toBe(before + r1(R.bonusHp));
    expect(me.hp).toBe(before + r1(R.bonusHp));
    expect(attackRangeOf(me)).toBe(150);
    expect(sizeOf(me)).toBe(1.2);
    events.push(...run(world, R.duration + 0.2));
    const ticks = damageTo(events, foes[0], 'R');
    expect(ticks).toHaveLength(30);
    expect(ticks[0].amount).toBeCloseTo(mitigate(r1(R.damage) + R.bonusAdRatio * bonusAttackDamage(me), 'magic', foes[0]));
    expect(me.mana).toBeCloseTo(20 + 75, 0);
    expect(dominusOf(me)).toBeUndefined();
    expect(me.stats.maxHp).toBe(before);
    expect(me.hp).toBe(before);
  });

  it('keeps its bonus health if it fits under the normal maximum, and mirrors it to clients', () => {
    const { world, me } = setup([]);
    me.hp = 200;
    cast(world, me, 'R');
    run(world, 0.4);
    expect(me.hp).toBeGreaterThanOrEqual(500);
    expect(fromUnitSnapshot(structuredClone(toUnitSnapshot(me))).stats.maxHp).toBe(me.stats.maxHp);
    run(world, 15);
    expect(me.hp).toBeGreaterThanOrEqual(500);
  });
});
