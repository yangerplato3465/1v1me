import { describe, expect, it } from 'vitest';
import {
  EMBER_WARDEN,
  ITEMS,
  MELEE_MINION,
  TICK_RATE,
  OUTER_TURRET,
  VEILED_FIST,
  WAYFINDER,
  atRank,
  type AttackStacksPassive,
  type ChampionDef,
  type CounterStrikeAbility,
  type EmpowerAbility,
  type GrandmasterAbility,
  type LeapStrikeAbility,
} from './defs';
import { attackRangeOf, attackSpeedOf, evasionOf, grandmasterOf, isStunned, mitigate, readiedOf, recastOf, resistsOf, sizeOf, World, type SimEvent, type Unit } from './world';

const STEP = 1 / TICK_RATE;
const r1 = (v: Parameters<typeof atRank>[0]) => atRank(v, 1);
const Q = EMBER_WARDEN.abilities.Q as LeapStrikeAbility;
const W = EMBER_WARDEN.abilities.W as EmpowerAbility;
const E = EMBER_WARDEN.abilities.E as CounterStrikeAbility;
const R = EMBER_WARDEN.abilities.R as GrandmasterAbility;
const PASSIVE = EMBER_WARDEN.passive as AttackStacksPassive;
const BONUS_AD = ITEMS.guardiansHammer.stats.attackDamage!;

function setup(enemies: { x: number; y: number; def?: ChampionDef }[]) {
  const world = new World();
  const me = world.addUnit(EMBER_WARDEN, 'blue', { x: 1000, y: 750 });
  world.buy(me, 'guardiansHammer');
  const foes = enemies.map((p) => world.addUnit(p.def ?? WAYFINDER, 'red', p));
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

const damageTo = (events: SimEvent[], unit: Unit, source?: string) =>
  events.filter((e): e is Extract<SimEvent, { type: 'damage' }> => e.type === 'damage' && e.targetId === unit.id && (!source || e.source === source));
const cast = (world: World, me: Unit, slot: 'Q' | 'W' | 'E' | 'R', target = { x: 1500, y: 750 }) => world.issue({ type: 'cast', unitId: me.id, slot, target });
const stacks = (u: Unit) => {
  const s = u.statuses.find((st) => st.kind === 'attackSpeed');
  return s?.kind === 'attackSpeed' ? s.stacks : 0;
};

describe('Ember Warden: Rising Tempo', () => {
  it('gains attack speed with each attack up to 8 stacks, which fall off one by one', () => {
    const { world, me, foes } = setup([{ x: 1180, y: 750 }]);
    foes[0].stats.maxHp = foes[0].hp = 1e6;
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    run(world, 0.6);
    expect(stacks(me)).toBe(1);
    expect(attackSpeedOf(me)).toBeCloseTo(0.638 * 1.05);
    run(world, 14);
    expect(stacks(me)).toBe(PASSIVE.maxStacks);
    expect(attackSpeedOf(me)).toBeCloseTo(0.638 * 1.4);
    world.issue({ type: 'stop', unitId: me.id });
    run(world, PASSIVE.duration - 1.2);
    expect(stacks(me)).toBe(8);
    run(world, 1.3 + PASSIVE.falloff * 2);
    expect(stacks(me)).toBeLessThan(8);
    expect(stacks(me)).toBeGreaterThan(2);
    run(world, 3);
    expect(stacks(me)).toBe(0);
  });
});

describe('Ember Warden: Brazier Leap and Kindled Strike', () => {
  it('leaps to an enemy, hits it on arrival, and starts attacking a champion', () => {
    const { world, me, foes } = setup([{ x: 1650, y: 750 }]);
    cast(world, me, 'Q', foes[0].pos);
    expect(me.dash).not.toBeNull();
    const events = run(world, 0.6);
    expect(damageTo(events, foes[0], 'Q')[0].amount).toBeCloseTo(mitigate(r1(Q.damage) + Q.bonusAdRatio * BONUS_AD, 'physical', foes[0]));
    expect(me.order).toMatchObject({ kind: 'attack', targetId: foes[0].id });
    expect(me.pos.x).toBeGreaterThan(1500);
  });

  it('leaps to an ally without hitting anything, never to a turret, and walks up to an enemy out of range', () => {
    const { world, me } = setup([]);
    const ally = world.addUnit(MELEE_MINION, 'blue', { x: 1500, y: 750 });
    cast(world, me, 'Q', ally.pos);
    expect(run(world, 0.5).some((e) => e.type === 'damage')).toBe(false);
    expect(me.pos.x).toBeGreaterThan(1350);

    const siege = setup([{ x: 1500, y: 750, def: OUTER_TURRET }]);
    cast(siege.world, siege.me, 'Q', siege.foes[0].pos);
    expect(siege.me.dash).toBeNull();

    const far = setup([{ x: 2200, y: 750 }]);
    cast(far.world, far.me, 'Q', far.foes[0].pos);
    expect(far.me.dash).toBeNull();
    expect(damageTo(run(far.world, 3), far.foes[0], 'Q')).toHaveLength(1);
  });

  it('puts bonus magic damage on the next attack, with more reach and a fresh attack timer', () => {
    const { world, me, foes } = setup([{ x: 1180, y: 750 }]);
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    while (!world.drainEvents().some((e) => e.type === 'attackFired')) world.step(STEP);
    expect(me.attackCooldown).toBeGreaterThan(1);
    cast(world, me, 'W');
    expect(me.attackCooldown).toBe(0);
    expect(me.cooldowns.W).toBe(0);
    expect(attackRangeOf(me)).toBe(175);
    const events = run(world, 0.5);
    expect(damageTo(events, foes[0], 'attack')).toHaveLength(1);
    expect(damageTo(events, foes[0], 'W')[0].amount).toBeCloseTo(mitigate(r1(W.damage), 'magic', foes[0]));
    expect(me.cooldowns.W).toBeGreaterThan(6);
    expect(attackRangeOf(me)).toBe(125);
  });

  it('the readied attack cannot be cancelled by moving, and structures take half', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750, def: OUTER_TURRET }]);
    cast(world, me, 'W');
    world.issue({ type: 'attack', unitId: me.id, targetId: foes[0].id });
    run(world, 0.1);
    expect(me.windup).not.toBeNull();
    world.issue({ type: 'move', unitId: me.id, target: { x: 500, y: 750 } });
    const events = run(world, 0.6);
    expect(damageTo(events, foes[0], 'W')[0].amount).toBeCloseTo(mitigate(r1(W.damage) * W.vsStructures, 'magic', foes[0]));
    expect(me.pos.x).toBeLessThan(1000);
  });

  it('Leap Strike carries Empower too, even when it is cast in mid-air', () => {
    const { world, me, foes } = setup([{ x: 1650, y: 750 }]);
    cast(world, me, 'Q', foes[0].pos);
    run(world, 0.1);
    cast(world, me, 'W');
    const events = run(world, 0.4);
    expect(damageTo(events, foes[0], 'Q')).toHaveLength(1);
    expect(damageTo(events, foes[0], 'W')).toHaveLength(1);
    expect(readiedOf(me)).toBeUndefined();
  });
});

describe('Ember Warden: Ashen Guard', () => {
  it('dodges champion and minion attacks, and each one makes the strike hit harder', () => {
    const { world, me, foes } = setup([
      { x: 1200, y: 750 },
      { x: 1100, y: 850, def: MELEE_MINION },
    ]);
    cast(world, me, 'E');
    for (const f of foes) world.issue({ type: 'attack', unitId: f.id, targetId: me.id });
    const events = run(world, E.duration - 0.1);
    const dodged = events.filter((e) => e.type === 'dodged').length;
    expect(dodged).toBeGreaterThanOrEqual(3);
    expect(damageTo(events, me)).toHaveLength(0);
    expect(evasionOf(me)?.dodged).toBe(dodged);
    const strike = run(world, 0.2);
    const total = (evasion: number) => (r1(E.damage) + E.maxHpPct * foes[0].stats.maxHp) * (1 + E.perDodge * Math.min(E.maxDodges, evasion));
    const amount = damageTo(strike, foes[0], 'E')[0].amount;
    expect([dodged, dodged + 1].map((n) => mitigate(total(n), 'magic', foes[0]).toFixed(3))).toContain(amount.toFixed(3));
    expect(isStunned(foes[0])).toBe(true);
    expect(me.cooldowns.E).toBeGreaterThan(16);
  });

  it('can be ended early, but only after a second', () => {
    const { world, me, foes } = setup([{ x: 1300, y: 750 }]);
    cast(world, me, 'E');
    run(world, 0.4);
    cast(world, me, 'E');
    run(world, 0.45);
    expect(evasionOf(me)).toBeDefined();
    run(world, 0.2);
    expect(recastOf(me, 'E')).not.toBeNull();
    cast(world, me, 'E');
    expect(evasionOf(me)).toBeUndefined();
    expect(damageTo(world.drainEvents(), foes[0], 'E')).toHaveLength(1);
  });

  it('dodges Arcane Bolt, takes a quarter less from area abilities, and nothing off turret shots', () => {
    const bolt = setup([{ x: 1500, y: 750 }]);
    cast(bolt.world, bolt.me, 'E');
    cast(bolt.world, bolt.foes[0], 'Q', bolt.me.pos);
    const events = run(bolt.world, 1);
    expect(events.some((e) => e.type === 'dodged')).toBe(true);
    expect(damageTo(events, bolt.me)).toHaveLength(0);

    const stomp = (guard: boolean) => {
      const s = setup([{ x: 1200, y: 750, def: VEILED_FIST }]);
      if (guard) cast(s.world, s.me, 'E');
      cast(s.world, s.foes[0], 'E', s.me.pos);
      return damageTo(run(s.world, 0.5), s.me, 'E')[0].amount;
    };
    expect(stomp(true)).toBeCloseTo(stomp(false) * 0.75);

    const siege = setup([{ x: 1300, y: 750, def: OUTER_TURRET }]);
    cast(siege.world, siege.me, 'E');
    siege.world.issue({ type: 'attack', unitId: siege.foes[0].id, targetId: siege.me.id });
    expect(damageTo(run(siege.world, 1.5), siege.me, 'attack').length).toBeGreaterThan(0);
  });
});

describe('Ember Warden: Everburning', () => {
  const attackFor = (world: World, me: Unit, foe: Unit, seconds: number) => {
    world.issue({ type: 'attack', unitId: me.id, targetId: foe.id });
    return run(world, seconds);
  };

  it('every third attack in a row deals bonus magic damage, once it is learned', () => {
    const { world, me, foes } = setup([{ x: 1180, y: 750 }]);
    foes[0].stats.maxHp = foes[0].hp = 1e6;
    const events = attackFor(world, me, foes[0], 9);
    const attacks = damageTo(events, foes[0], 'attack').length;
    const bonus = damageTo(events, foes[0], 'R');
    expect(attacks).toBeGreaterThanOrEqual(6);
    expect(bonus).toHaveLength(Math.floor(attacks / 3));
    expect(bonus[0].amount).toBeCloseTo(mitigate(r1(R.attackDamage), 'magic', foes[0]));

    const fresh = setup([{ x: 1180, y: 750 }]);
    fresh.me.ranks.R = 0;
    expect(damageTo(attackFor(fresh.world, fresh.me, fresh.foes[0], 5), fresh.foes[0], 'R')).toHaveLength(0);
  });

  it('swings while walking; hitting a champion gives armor and magic resist, and every second attack hits harder', () => {
    const { world, me, foes } = setup([{ x: 1180, y: 750 }]);
    foes[0].stats.maxHp = foes[0].hp = 1e6;
    const before = resistsOf(me);
    world.issue({ type: 'move', unitId: me.id, target: { x: 1000, y: 1000 } });
    cast(world, me, 'R');
    const swing = run(world, R.castTime + 0.05);
    expect(me.pos.y).toBeGreaterThan(780);
    expect(damageTo(swing, foes[0], 'R')[0].amount).toBeCloseTo(mitigate(r1(R.damage), 'magic', foes[0]));
    const armor = r1(R.armor) + R.armorBonusAdRatio * BONUS_AD;
    expect(resistsOf(me).armor).toBeCloseTo(before.armor + armor);
    expect(resistsOf(me).magicResist).toBeCloseTo(before.magicResist + armor * 0.6);
    expect(sizeOf(me)).toBe(1.1);

    const events = attackFor(world, me, foes[0], R.duration - 0.5);
    const attacks = damageTo(events, foes[0], 'attack').length;
    expect(damageTo(events, foes[0], 'R')).toHaveLength(Math.floor(attacks / 2));
    run(world, 0.6);
    expect(grandmasterOf(me)).toBeUndefined();
    expect(resistsOf(me).armor).toBeCloseTo(before.armor);
  });

  it('a swing that misses every champion gives no resistances', () => {
    const { world, me } = setup([{ x: 1180, y: 750, def: MELEE_MINION }]);
    const before = resistsOf(me);
    cast(world, me, 'R');
    run(world, 0.4);
    expect(grandmasterOf(me)).toBeDefined();
    expect(resistsOf(me)).toEqual(before);
    expect(sizeOf(me)).toBe(1);
  });
});
