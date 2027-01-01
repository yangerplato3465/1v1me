import { describe, expect, it } from 'vitest';
import { Authority } from '../net/authority';
import { parsePlayerCommand } from '../net/protocol';
import {
  EMBER_WARDEN,
  MELEE_MINION,
  OUTER_TURRET,
  TICK_RATE,
  VEILED_FIST,
  WARD,
  WARDING,
  WAYFINDER,
  atRank,
  type ChampionDef,
  type LeapStrikeAbility,
  type SafeguardAbility,
} from './defs';
import { Lane } from './lane';
import { dist, type Vec } from './math';
import { World, canPlaceWard, isHiddenFrom, isWard, recastOf, shieldOf, type SimEvent, type Unit } from './world';

const STEP = 1 / TICK_RATE;

function setup(def: ChampionDef = VEILED_FIST, foes: { def?: ChampionDef; x: number; y?: number }[] = []) {
  const world = new World();
  const me = world.addUnit(def, 'blue', { x: 1000, y: 750 });
  const enemies = foes.map((f) => world.addUnit(f.def ?? WAYFINDER, 'red', { x: f.x, y: f.y ?? 750 }));
  const events: SimEvent[] = [];
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      world.step(STEP);
      events.push(...world.drainEvents());
    }
  };
  const place = (target: Vec) => world.issue({ type: 'ward', unitId: me.id, target });
  const cast = (slot: 'Q' | 'W' | 'E' | 'R', target: Vec) => world.issue({ type: 'cast', unitId: me.id, slot, target });
  const wards = () => [...world.units.values()].filter(isWard);
  return { world, me, enemies, events, run, place, cast, wards };
}

describe('placing wards', () => {
  it('goes to the cursor, or as far that way as it reaches', () => {
    const { me, place, run, wards } = setup();
    place({ x: 1300, y: 800 });
    expect(wards()[0].pos).toEqual({ x: 1300, y: 800 });
    run(WARDING.cooldown + STEP);
    place({ x: 2900, y: 750 });
    expect(wards()[1].pos).toEqual({ x: me.pos.x + WARDING.range, y: 750 });
  });

  it('stays on the walkable ground and out of turrets', () => {
    const { world, place, run, wards } = setup();
    place({ x: 1000, y: 100 - 400 });
    const wall = wards()[0].pos;
    expect(wall.y).toBeGreaterThan(0);
    expect(dist(wall, { x: 1000, y: 750 })).toBeLessThanOrEqual(WARDING.range + 1e-6);
    const turret = world.addUnit(OUTER_TURRET, 'blue', { x: 1400, y: 750 });
    run(WARDING.cooldown + STEP);
    place(turret.pos);
    expect(dist(wards()[1].pos, turret.pos)).toBeCloseTo(OUTER_TURRET.radius + WARD.radius);
  });

  it('has two charges, two seconds apart, that come back one at a time', () => {
    const { me, place, run, wards } = setup();
    place({ x: 1300, y: 750 });
    place({ x: 1200, y: 750 }); // too soon
    expect([wards().length, me.wards!.charges]).toEqual([1, 1]);
    run(WARDING.cooldown + STEP);
    place({ x: 1200, y: 750 });
    run(WARDING.cooldown + STEP);
    expect(canPlaceWard(me)).toBe(false);
    place({ x: 1100, y: 750 });
    expect([wards().length, me.wards!.charges]).toEqual([2, 0]);
    run(WARDING.recharge[0]);
    expect(me.wards!.charges).toBe(1);
    run(WARDING.recharge[0]);
    expect(me.wards).toMatchObject({ charges: 2, next: 0 });
  });

  it('recharges faster and stands longer the higher both champions are', () => {
    const { world, me, enemies, place, wards } = setup(VEILED_FIST, [{ x: 4000 }]);
    me.level = 18;
    place({ x: 1300, y: 750 });
    const life = wards()[0].statuses.find((s) => s.kind === 'ward')!;
    expect(life.remaining).toBeCloseTo((WARDING.duration[0] + WARDING.duration[1]) / 2);
    expect(me.wards!.next).toBeCloseTo((WARDING.recharge[0] + WARDING.recharge[1]) / 2);
    expect(world.units.has(enemies[0].id)).toBe(true);
  });

  it('runs out by itself, with nobody getting paid', () => {
    const { place, run, wards, events } = setup();
    place({ x: 1300, y: 750 });
    run(WARDING.duration[0] - 1);
    expect(wards()).toHaveLength(1);
    run(1 + STEP);
    expect(wards()).toHaveLength(0);
    expect(events.some((e) => e.type === 'death')).toBe(false);
  });

  it('leaves what you were doing alone, and works in the middle of a dash but not while stunned', () => {
    const { me, world, place, cast, run, wards } = setup(VEILED_FIST);
    const friend = world.addUnit(MELEE_MINION, 'blue', { x: 1600, y: 750 });
    world.issue({ type: 'move', unitId: me.id, target: { x: 2000, y: 750 } });
    place({ x: 1200, y: 750 });
    expect(me.order.kind).toBe('move');
    run(WARDING.cooldown + STEP);
    me.pos = { x: 1000, y: 750 };
    friend.pos = { x: 1600, y: 750 }; // the walk pushed it along
    cast('W', friend.pos);
    run(STEP * 2);
    expect(me.dash).not.toBeNull();
    me.statuses.push({ kind: 'stun', remaining: STEP });
    place({ x: 1500, y: 750 });
    expect(wards()).toHaveLength(1);
    me.statuses = me.statuses.filter((s) => s.kind !== 'stun');
    place({ x: 1500, y: 750 });
    expect(wards()).toHaveLength(2);
  });
});

describe('leaping to wards', () => {
  const W = VEILED_FIST.abilities.W as SafeguardAbility;
  const Q = EMBER_WARDEN.abilities.Q as LeapStrikeAbility;

  it('Veiled Fist lands on it with W, shielded, and can still press W again', () => {
    const { me, place, cast, run, wards } = setup();
    const spot = { x: 1500, y: 600 };
    place(spot);
    cast('W', spot);
    expect(me.cooldowns.W).toBeGreaterThan(0);
    run(0.6);
    expect(dist(me.pos, spot)).toBeLessThan(1e-6);
    expect(shieldOf(me)).toBeCloseTo(atRank(W.shield, 1));
    expect(shieldOf(wards()[0])).toBe(0);
    expect(recastOf(me, 'W')).not.toBeNull();
  });

  it('Ember Warden lands on it with Q', () => {
    const { me, place, cast, run } = setup(EMBER_WARDEN);
    const spot = { x: 1550, y: 800 };
    place(spot);
    cast('Q', spot);
    run(0.6);
    expect(dist(me.pos, spot)).toBeLessThan(1e-6);
    expect(me.dash).toBeNull();
  });

  it.each([
    ['Veiled Fist', VEILED_FIST, 'W'],
    ['Ember Warden', EMBER_WARDEN, 'Q'],
  ] as const)('%s: ward then leap at once, with the cursor far past its reach', (_, def, slot) => {
    const { me, place, cast, run } = setup(def);
    const cursor = { x: 200, y: 750 };
    me.pos = { x: 2000, y: 750 };
    place(cursor);
    cast(slot, cursor);
    run(0.6);
    expect(me.pos.x).toBeCloseTo(2000 - WARDING.range);
  });

  it.each([
    ['Veiled Fist', VEILED_FIST, 'W'],
    ['Ember Warden', EMBER_WARDEN, 'Q'],
  ] as const)('%s: the same with the cursor out over the trees, or on a turret', (_, def, slot) => {
    const { world, me, place, cast, run, wards } = setup(def);
    me.pos = { x: 2000, y: 450 };
    place({ x: 2100, y: -150 });
    cast(slot, { x: 2100, y: -150 });
    run(0.6);
    expect(dist(me.pos, wards()[0].pos)).toBeLessThan(1e-6);
    expect(me.pos.y).toBeLessThan(200);
    const turret = world.addUnit(OUTER_TURRET, 'blue', { x: 2400, y: 300 });
    run(WARDING.cooldown);
    me.cooldowns[slot] = 0;
    me.statuses = [];
    me.pos = { x: 2000, y: 300 };
    wards()[0].pos = { x: 900, y: 750 };
    place(turret.pos);
    cast(slot, turret.pos);
    expect(me.dash?.follow?.targetId).toBe(wards()[1].id);
  });

  it('goes to a ward rather than an enemy only when the ward is nearer the cursor', () => {
    const { me, enemies, place, cast } = setup(EMBER_WARDEN, [{ x: 1500 }]);
    place({ x: 1300, y: 750 });
    cast('Q', { x: 1480, y: 750 });
    expect(me.dash?.follow?.targetId).toBe(enemies[0].id);
  });

  it('walks up to one of yours that is too far off, when the cursor is right on it', () => {
    const { world, me, place, cast, run } = setup();
    place({ x: 1600, y: 750 });
    me.pos = { x: 700, y: 750 };
    cast('W', { x: 1590, y: 760 });
    expect(me.order.kind).toBe('castMove');
    run(1.8);
    expect(me.pos.x).toBeCloseTo(1600);
    // A ward that is merely nearby doesn't pull him along: he shields himself.
    me.pos = { x: 700, y: 750 };
    me.cooldowns.W = 0;
    me.statuses = [];
    world.issue({ type: 'stop', unitId: me.id });
    cast('W', { x: 1400, y: 900 });
    expect([me.order.kind, shieldOf(me) > 0]).toEqual(['idle', true]);
  });

  it("can't leap to a hidden enemy ward", () => {
    const { world, me, enemies, cast, run, wards } = setup(EMBER_WARDEN, [{ x: 1900 }]);
    world.issue({ type: 'ward', unitId: enemies[0].id, target: { x: 1500, y: 750 } });
    run(WARDING.seen + STEP);
    enemies[0].pos = { x: 4000, y: 750 };
    expect(dist(me.pos, wards()[0].pos)).toBeLessThan(Q.range);
    cast('Q', wards()[0].pos);
    expect([me.dash, me.cooldowns.Q]).toEqual([null, 0]);
  });
});

describe('wards and everyone else', () => {
  it('are seen by the enemy for two seconds, and again when leapt to', () => {
    const { me, place, cast, run, wards } = setup();
    place({ x: 1500, y: 750 });
    const [ward] = wards();
    expect([isHiddenFrom(ward, 'red'), isHiddenFrom(ward, 'blue')]).toEqual([false, false]);
    run(WARDING.seen + STEP);
    expect([isHiddenFrom(ward, 'red'), isHiddenFrom(ward, 'blue')]).toEqual([true, false]);
    expect(me.pos.x).toBe(1000);
    cast('W', { x: 1500, y: 750 });
    expect(isHiddenFrom(ward, 'red')).toBe(false);
  });

  it('take three basic attacks, whatever the damage, and pay 10 gold', () => {
    const { world, me, enemies, place, run, wards, events } = setup(VEILED_FIST, [{ x: 1700 }]);
    place({ x: 1400, y: 750 });
    const [ward] = wards();
    ward.statuses.push({ kind: 'seen', remaining: 99 });
    enemies[0].stats.attackDamage = 500;
    world.issue({ type: 'attack', unitId: enemies[0].id, targetId: ward.id });
    run(2);
    expect(ward.hp).toBeLessThan(3);
    expect(ward.hp).toBeGreaterThan(0);
    run(4);
    expect(wards()).toHaveLength(0);
    const hits = events.filter((e) => e.type === 'damage' && e.targetId === ward.id);
    expect(hits.map((e) => e.type === 'damage' && e.amount)).toEqual([1, 1, 1]);
    expect(events.find((e) => e.type === 'death')).toMatchObject({ kind: 'ward', killerId: enemies[0].id, bounty: 10 });
    expect(me.hp).toBe(me.stats.maxHp);
    expect([...world.scores.values()].every((s) => s.cs === 0)).toBe(true);
  });

  it('an attack on one is dropped when it disappears', () => {
    const { world, enemies, place, run, wards } = setup(VEILED_FIST, [{ x: 1700 }]);
    place({ x: 1400, y: 750 });
    world.issue({ type: 'attack', unitId: enemies[0].id, targetId: wards()[0].id });
    run(WARDING.seen + 0.5);
    expect(enemies[0].order.kind).toBe('idle');
    world.issue({ type: 'attack', unitId: enemies[0].id, targetId: wards()[0].id });
    expect(enemies[0].order.kind).toBe('idle');
  });

  it("don't stop skillshots, and aren't picked by attack-moves, minions or turrets", () => {
    const { world, me, enemies, place, run, wards } = setup(VEILED_FIST, [{ x: 1900 }, { def: MELEE_MINION, x: 1500, y: 800 }, { def: OUTER_TURRET, x: 1800, y: 500 }]);
    const lane = new Lane(world);
    place({ x: 1400, y: 750 });
    const [ward] = wards();
    ward.statuses.push({ kind: 'seen', remaining: 99 });
    world.issue({ type: 'cast', unitId: enemies[0].id, slot: 'Q', target: { x: 1000, y: 750 } });
    world.issue({ type: 'attackMove', unitId: enemies[0].id, target: ward.pos, onCursor: true });
    for (let i = 0; i < 20; i++) {
      lane.update(STEP);
      run(STEP);
    }
    for (const u of world.units.values()) expect(u.order.kind === 'attack' && u.order.targetId === ward.id).toBe(false);
    run(1);
    expect(me.hp).toBeLessThan(me.stats.maxHp);
    expect(ward.hp).toBe(3);
  });
});

describe('wards online', () => {
  const setupServer = () => {
    const server = new Authority({ lane: false });
    const a = server.join('a', false, VEILED_FIST.id);
    server.join('b');
    server.receive('a', { seq: 0, cmd: { type: 'ward', target: { x: 0, y: 750 } } });
    return { server, a };
  };

  it('the opponent is only sent the ones they can see', () => {
    const { server } = setupServer();
    const wardsFor = (seat: string) => server.snapshotFor(seat, server.step(STEP)!).units.filter((u) => u.champ === WARD.id).length;
    expect([wardsFor('a'), wardsFor('b')]).toEqual([1, 1]);
    for (let i = 0; i < WARDING.seen * TICK_RATE; i++) server.step(STEP);
    expect([wardsFor('a'), wardsFor('b')]).toEqual([1, 0]);
  });

  it('accepts only well-formed ward commands', () => {
    expect(parsePlayerCommand({ type: 'ward', target: { x: 1, y: 2 }, extra: 1 })).toEqual({ type: 'ward', target: { x: 1, y: 2 } });
    for (const target of [undefined, null, 5, { x: 1 }, { x: 'a', y: 2 }, { x: Infinity, y: 0 }]) expect(parsePlayerCommand({ type: 'ward', target })).toBeNull();
  });

  it('charges reach the client', () => {
    const { server, a } = setupServer();
    const mine = server.snapshotFor('a', server.step(STEP)!).units.find((u) => u.id === a.unitId) as unknown as Unit;
    expect(mine.wards?.charges).toBe(1);
  });
});
