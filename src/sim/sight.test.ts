import { describe, expect, it } from 'vitest';
import { Authority } from '../net/authority';
import { PracticeBot } from './bot';
import {
  ARCANE_ASCENDANT,
  CASTER_MINION,
  EXILED_BLADE,
  FOUNTAINS,
  MELEE_MINION,
  OUTER_TURRET,
  SIGHT,
  TICK_RATE,
  TURRET_POSITIONS,
  VEILED_FIST,
  WAYFINDER,
  WORLD_SIZE,
  type ChampionDef,
} from './defs';
import { Knowledge } from './knowledge';
import { Lane } from './lane';
import { dist, type Vec } from './math';
import { seesPoint } from './sight';
import { BRUSHES, BRUSH_CORNER, brushAt, clampToWorld, MAP_BOTTOM } from './terrain';
import { World, isWard, type SimEvent, type Unit } from './world';

const STEP = 1 / TICK_RATE;
const MID = WORLD_SIZE.width / 2;
/** The patch on the red side of the river. */
const [, , PATCH] = BRUSHES;
const IN: Vec = { x: PATCH.x, y: PATCH.y + 20 };
/** In the open right below it. */
const BELOW: Vec = { x: PATCH.x, y: PATCH.y + PATCH.height / 2 + 100 };

function setup(meAt: Vec = BELOW, foeAt: Vec = IN, me: ChampionDef = WAYFINDER, foe: ChampionDef = WAYFINDER) {
  const world = new World();
  world.fogOfWar = true;
  const blue = world.addUnit(me, 'blue', meAt, { level: 6 });
  const red = world.addUnit(foe, 'red', foeAt, { level: 6 });
  for (const u of [blue, red]) {
    u.skillPoints = 0;
    u.ranks = { Q: 1, W: 1, E: 1, R: 1 };
  }
  const events: SimEvent[] = [];
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      each?.();
      world.step(STEP);
      events.push(...world.drainEvents());
    }
  };
  const attack = (u: Unit, target: Unit) => world.issue({ type: 'attack', unitId: u.id, targetId: target.id });
  const cast = (u: Unit, slot: 'Q' | 'W' | 'E' | 'R', target: Vec) => world.issue({ type: 'cast', unitId: u.id, slot, target });
  return { world, blue, red, events, run, attack, cast };
}

describe('brush', () => {
  it('stands along the upper wall, the same for both bases, clear of the turrets and the alcove', () => {
    expect(BRUSHES).toHaveLength(4);
    BRUSHES.forEach((b, i) => {
      const twin = BRUSHES[BRUSHES.length - 1 - i];
      expect([b.x + twin.x, b.y, b.width, b.height]).toEqual([2 * MID, twin.y, twin.width, twin.height]);
      expect(b.y + b.height / 2).toBeLessThan(WORLD_SIZE.height / 3);
      const reach = OUTER_TURRET.attackRange + OUTER_TURRET.radius + WAYFINDER.radius;
      for (const t of Object.values(TURRET_POSITIONS)) expect(Math.abs(t.x - b.x) - b.width / 2).toBeGreaterThan(reach * 0.8);
    });
  });

  it('has round corners, and covers the ground right up to the wall', () => {
    const b = BRUSHES[0];
    const left = b.x - b.width / 2;
    const bottom = b.y + b.height / 2;
    expect([brushAt(b), brushAt({ x: left + 2, y: b.y }), brushAt({ x: left - 2, y: b.y })]).toEqual([0, 0, -1]);
    expect([brushAt({ x: left + 5, y: bottom - 5 }), brushAt({ x: left + BRUSH_CORNER, y: bottom - 5 })]).toEqual([-1, 0]);
    expect(brushAt(clampToWorld({ x: b.x, y: -500 }))).toBe(0);
  });

  it('hides whoever is inside from outside, however close, and not the other way round', () => {
    const { world, blue, red } = setup();
    expect(dist(blue.pos, red.pos)).toBeLessThan(250);
    expect([world.canSee('blue', red), world.canSee('red', blue)]).toEqual([false, true]);
    // Stepping in shows everyone in the same patch; the one across the river stays dark.
    blue.pos = { x: IN.x - 150, y: IN.y };
    expect([world.canSee('blue', red), world.canSee('red', blue)]).toEqual([true, true]);
    blue.pos = { x: BRUSHES[1].x, y: BRUSHES[1].y };
    expect([world.canSee('blue', red), world.canSee('red', blue)]).toEqual([false, false]);
  });

  it('is shown by a ward standing inside, with the ground around it, and not by one next to it', () => {
    const { world, blue, red, run } = setup({ x: IN.x - 500, y: IN.y + 150 });
    world.issue({ type: 'ward', unitId: blue.id, target: BELOW });
    expect(world.canSee('blue', red)).toBe(false);
    run(2.1);
    world.issue({ type: 'ward', unitId: blue.id, target: IN });
    expect(world.canSee('blue', red)).toBe(true);
    // It goes on seeing for its owner after they leave: into the patch, and out of it as far as a ward sees.
    blue.pos = { ...FOUNTAINS.blue };
    expect(world.canSee('blue', red)).toBe(true);
    red.pos = { x: IN.x + SIGHT.ward - 60, y: 450 };
    expect(world.canSee('blue', red)).toBe(true);
    red.pos.x += 60;
    expect(world.canSee('blue', red)).toBe(false);
    red.pos = { ...IN };
    for (const w of [...world.units.values()].filter(isWard)) world.removeUnit(w.id);
    expect(world.canSee('blue', red)).toBe(false);
  });
});

describe('fog of war', () => {
  it('covers whatever is further away than anyone on your side sees', () => {
    const { world, blue, red } = setup({ x: 3000, y: 750 }, { x: 3000 + SIGHT.champion - 5, y: 750 });
    expect(world.canSee('blue', red)).toBe(true);
    red.pos.x += 10;
    expect(world.canSee('blue', red)).toBe(false);
    // A minion further up the lane shares what it sees; a dead one doesn't.
    const minion = world.addUnit(MELEE_MINION, 'blue', { x: 3300, y: 750 });
    expect(world.canSee('blue', red)).toBe(true);
    minion.respawnIn = Infinity;
    expect(world.canSee('blue', red)).toBe(false);
    // So does a champion while dead, and everyone can see where one lies.
    blue.pos.x += 100;
    expect(world.canSee('blue', red)).toBe(true);
    blue.respawnIn = 5;
    expect([world.canSee('blue', red), world.canSee('red', blue)]).toEqual([false, true]);
  });

  it('never covers turrets, or your own base', () => {
    const { world } = setup();
    const turret = world.addUnit(OUTER_TURRET, 'red', TURRET_POSITIONS.red);
    expect(world.sees('blue', turret.pos)).toBe(false);
    expect(world.canSee('blue', turret)).toBe(true);
    expect(seesPoint(world, 'blue', FOUNTAINS.blue)).toBe(true);
  });

  it('is not seen through by the wall around the alcove', () => {
    const inside = { x: MID - 420, y: MAP_BOTTOM - 100 };
    const { world, blue, red } = setup({ x: 3200, y: 1400 }, inside);
    expect(dist(blue.pos, clampToWorld(inside))).toBeLessThan(SIGHT.champion);
    red.pos = clampToWorld(inside);
    expect([world.canSee('blue', red), world.canSee('red', blue)]).toEqual([false, false]);
    blue.pos = { x: MID - 200, y: 1200 };
    expect([world.canSee('blue', red), world.canSee('red', blue)]).toEqual([true, true]);
  });
});

describe('losing sight', () => {
  it('stops an attack before it lands and walks on to where the target was last seen', () => {
    const { blue, red, attack, run } = setup({ x: IN.x - 300, y: 500 }, { x: IN.x, y: 500 });
    attack(blue, red);
    run(0.05);
    expect(blue.windup).not.toBeNull();
    red.pos = { ...IN };
    run(STEP);
    expect(blue.windup).toBeNull();
    expect(blue.order).toEqual({ kind: 'move', target: IN });
    // Once in the brush it sees the target again, but has to be told to attack.
    run(2);
    expect(blue.order.kind).toBe('idle');
    expect(red.hp).toBe(red.stats.maxHp);
  });

  it('keeps attack orders and unit-targeted spells from starting on someone unseen', () => {
    const { world, blue, red, attack, cast } = setup(BELOW, IN, VEILED_FIST);
    attack(blue, red);
    expect(blue.order.kind).toBe('idle');
    cast(blue, 'R', red.pos);
    expect([blue.cast, blue.cooldowns.R]).toEqual([null, 0]);
    world.issue({ type: 'attackMove', unitId: blue.id, target: { x: BELOW.x + 50, y: BELOW.y } });
    world.step(STEP);
    expect(blue.windup).toBeNull();
  });

  it('lets a missile already on its way land, and skillshots hit the unseen', () => {
    const { world, blue, red, attack, cast, run } = setup({ x: IN.x - 450, y: 500 }, { x: IN.x, y: 500 });
    attack(blue, red);
    while (!world.projectiles.length) run(STEP);
    red.pos = { ...IN };
    run(0.6);
    expect(red.hp).toBeLessThan(red.stats.maxHp);
    const before = red.hp;
    cast(blue, 'Q', red.pos);
    run(0.8);
    expect(red.hp).toBeLessThan(before - 5);
  });

  it('makes minions and turrets let go of a target that got out of sight', () => {
    const { world, blue, red } = setup({ x: 100, y: 1400 }, { x: 7900, y: 1400 });
    const lane = new Lane(world);
    const minion = world.addUnit(CASTER_MINION, 'red', { x: IN.x, y: 550 });
    blue.pos = { x: IN.x, y: 300 };
    red.pos = { x: 7900, y: 1400 };
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / STEP); i++) {
        lane.update(STEP);
        world.step(STEP);
      }
    };
    run(0.3);
    expect(minion.order).toMatchObject({ kind: 'attack', targetId: blue.id });
    blue.pos = { ...IN };
    run(0.3);
    expect(minion.order.kind).not.toBe('attack');
    expect(world.canSee('red', blue)).toBe(false);
  });
});

describe('giving yourself away', () => {
  it('attacking someone from brush shows you for two seconds; a skillshot does not', () => {
    const { world, blue, red, attack, cast, run } = setup();
    cast(red, 'Q', blue.pos);
    run(0.6);
    expect(blue.hp).toBeLessThan(blue.stats.maxHp);
    expect(world.canSee('blue', red)).toBe(false);
    attack(red, blue);
    run(0.1);
    expect(world.canSee('blue', red)).toBe(false); // still winding up
    while (!red.statuses.some((s) => s.kind === 'revealed')) run(STEP);
    expect(world.canSee('blue', red)).toBe(true);
    world.issue({ type: 'stop', unitId: red.id });
    red.autoAttack = false;
    run(SIGHT.reveal.seconds - 0.1);
    expect(world.canSee('blue', red)).toBe(true);
    run(0.2);
    expect(world.canSee('blue', red)).toBe(false);
  });

  it('an attacker in plain sight is not marked at all', () => {
    const { red, blue, attack, run } = setup(BELOW, { x: BELOW.x + 300, y: BELOW.y });
    attack(red, blue);
    run(1);
    expect(blue.hp).toBeLessThan(blue.stats.maxHp);
    expect(red.statuses.some((s) => s.kind === 'revealed')).toBe(false);
  });

  it('Echo Strike and Ignite keep their target in sight', () => {
    const { world, blue, red, cast, run } = setup(BELOW, IN, VEILED_FIST);
    cast(blue, 'Q', red.pos);
    run(0.5);
    expect(red.statuses.some((s) => s.kind === 'sonicMark')).toBe(true);
    expect(world.canSee('blue', red)).toBe(true);
    red.statuses = [];
    expect(world.canSee('blue', red)).toBe(false);
    red.statuses.push({ kind: 'burn', sourceId: blue.id, perTick: 1, ticksLeft: 5, nextTick: 1, remaining: 5 });
    expect(world.canSee('blue', red)).toBe(true);
  });
});

describe('abilities that light up the ground', () => {
  it('a blast shows where it landed for a moment, brush included only from inside', () => {
    const far = { x: 4600, y: 700 };
    const { world, blue, cast, run } = setup({ x: 3650, y: 700 }, { x: 7600, y: 750 }, ARCANE_ASCENDANT);
    blue.stats.maxMana = blue.mana = 1000;
    cast(blue, 'W', far);
    run(0.85);
    blue.pos = { x: 1000, y: 700 };
    expect([world.sees('blue', far), world.sees('blue', { x: far.x + 300, y: far.y })]).toEqual([true, false]);
    run(SIGHT.blastSeconds);
    expect(world.sees('blue', far)).toBe(false);
  });

  it('a wall of wind and a barrage in flight show what is around them', () => {
    const wall = setup({ x: 3000, y: 700 }, { x: 7600, y: 750 }, EXILED_BLADE);
    wall.cast(wall.blue, 'W', { x: 3500, y: 700 });
    wall.run(0.2);
    wall.blue.pos = { x: 500, y: 700 };
    expect([wall.world.sees('blue', { x: 3700, y: 700 }), wall.world.sees('blue', { x: 3800, y: 700 })]).toEqual([true, false]);
    wall.run(4);
    expect(wall.world.sees('blue', { x: 3700, y: 700 })).toBe(false);

    const shot = setup({ x: 2000, y: 700 }, { x: 7600, y: 750 });
    shot.cast(shot.blue, 'R', { x: 7000, y: 700 });
    shot.run(2.2);
    const at = shot.world.projectiles[0].pos;
    expect(at.x).toBeGreaterThan(3500);
    expect(shot.world.sees('blue', { x: at.x + 600, y: 700 })).toBe(true);
    shot.run(3);
    expect(shot.world.sees('blue', at)).toBe(false);
  });

  it('Phase Step finds and shows someone unseen', () => {
    const { world, blue, red, cast, run } = setup({ x: IN.x - 200, y: 700 }, IN);
    cast(blue, 'E', { x: IN.x, y: 500 });
    run(0.35);
    expect(world.canSee('blue', red)).toBe(true);
    run(1.1);
    expect(red.hp).toBeLessThan(red.stats.maxHp);
    expect(world.canSee('blue', red)).toBe(false);
  });
});

describe('what a side knows', () => {
  it('leaves out unseen enemies and what they do, and keeps how they looked when last seen', () => {
    const { world, blue, red, run } = setup(BELOW, { x: IN.x + 300, y: 500 });
    const known = new Knowledge(world, 'blue');
    expect(known.units.has(red.id)).toBe(true);
    expect(known.missing).toEqual([]);
    red.pos = { ...IN };
    red.level = 9;
    known.update();
    expect([...known.units.keys()]).toEqual([blue.id]);
    expect(known.missing).toMatchObject([{ id: red.id, champ: red.def.id, level: 6 }]);

    const fired: SimEvent = { type: 'castStart', unitId: red.id, slot: 'Q' };
    const hurt: SimEvent = { type: 'damage', targetId: blue.id, sourceId: red.id, amount: 5, source: 'Q', detonation: false, pos: blue.pos };
    const theirs: SimEvent = { ...hurt, targetId: red.id, sourceId: blue.id };
    const over: SimEvent = { type: 'gameOver', winner: 'red', reason: 'cs' };
    expect(known.events([fired, hurt, theirs, over])).toEqual([hurt, over]);
    // Only the end of a blink that is in view.
    const blink = known.events([{ type: 'blink', unitId: red.id, from: BELOW, to: IN }]);
    expect(blink).toEqual([{ type: 'blink', unitId: red.id, from: BELOW, to: BELOW }]);
    // Seeing someone place a ward doesn't tell you where in the brush it went.
    red.pos = { x: IN.x + 300, y: 500 };
    known.update();
    const placed = (pos: Vec): SimEvent => ({ type: 'wardPlaced', unitId: red.id, pos });
    expect(known.events([placed(IN), placed({ x: IN.x + 200, y: 500 })])).toEqual([placed({ x: IN.x + 200, y: 500 })]);
    run(STEP);
  });

  it('shows a blast or a beam that reaches into view, but not where it came from', () => {
    const { world, blue, red } = setup({ x: 3000, y: 700 }, { x: 5000, y: 700 }, WAYFINDER, ARCANE_ASCENDANT);
    const known = new Knowledge(world, 'blue');
    const beam: SimEvent = { type: 'beam', unitId: red.id, pos: red.pos, dir: { x: -1, y: 0 }, range: 1500, width: 140 };
    expect(known.events([beam, { ...beam, dir: { x: 1, y: 0 } }])).toEqual([beam]);
    const zone = { id: 99, ownerId: red.id, team: 'red', slot: 'R', kind: 'rite', from: { ...red.pos }, pos: { x: blue.pos.x + 200, y: 700 }, radius: 200, centerRadius: 0, remaining: 0.5, total: 0.6 } as (typeof world.zones)[number];
    world.zones = [zone, { ...zone, id: 100, pos: { x: 6000, y: 700 } }];
    known.update();
    expect(known.zones).toEqual([{ ...zone, from: zone.pos }]);
  });

  it('is all the server sends each player', () => {
    const match = new Authority();
    const [a, b] = [match.join('a', false, WAYFINDER.id), match.join('b', false, VEILED_FIST.id)].map((w) => match.world.units.get(w.unitId)!);
    const of = (seat: string) => {
      const shared = match.step(STEP)!;
      return match.snapshotFor(seat, shared);
    };
    const first = of('a');
    expect(first.units.some((u) => u.id === b.id)).toBe(false);
    expect(first.missing).toMatchObject([{ id: b.id, champ: VEILED_FIST.id, team: 'red' }]);
    expect(first.units.filter((u) => u.champ === OUTER_TURRET.id)).toHaveLength(2);
    b.pos = { x: a.pos.x + 500, y: a.pos.y };
    const near = of('a');
    expect(near.units.some((u) => u.id === b.id)).toBe(true);
    expect(near.missing).toBeUndefined();
    // Not a word about its missiles while they are out of sight either.
    b.pos = { x: 6000, y: 700 };
    b.ranks.Q = 1;
    match.world.issue({ type: 'cast', unitId: b.id, slot: 'Q', target: { x: 7000, y: 700 } });
    let flew = false;
    for (let i = 0; i < 20; i++) {
      const s = of('a');
      flew ||= match.world.projectiles.length > 0;
      expect([s.projectiles, s.events.filter((e) => 'unitId' in e && e.unitId === b.id)]).toEqual([[], []]);
    }
    expect(flew).toBe(true);
  });
});

describe('the practice bot', () => {
  it('wards the brush you disappear into, and then sees you', () => {
    const { world, blue, red } = setup({ x: IN.x - 60, y: 300 }, { x: IN.x + 250, y: 520 });
    const bot = new PracticeBot(world, red.id, blue.id, () => 0.5);
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / STEP); i++) {
        bot.update(STEP);
        world.step(STEP);
      }
    };
    run(0.2);
    blue.hp = blue.stats.maxHp;
    blue.pos = { x: IN.x - 60, y: 200 };
    run(0.4);
    const wards = [...world.units.values()].filter((u) => isWard(u) && u.team === 'red');
    expect(wards).toHaveLength(1);
    expect(brushAt(wards[0].pos)).toBe(brushAt(IN));
    expect(world.canSee('red', blue)).toBe(true);
  });

  it('does not know where you are when it cannot see you', () => {
    const { world, blue, red } = setup({ x: 2500, y: 700 }, { x: 6000, y: 700 });
    const lane = new Lane(world);
    const bot = new PracticeBot(world, red.id, blue.id, () => 0.5);
    // Whatever you do out of its sight, it does the same.
    const play = (where: Vec) => {
      blue.pos = { ...where };
      const orders: string[] = [];
      for (let i = 0; i < 30; i++) {
        bot.update(STEP);
        orders.push(JSON.stringify(red.order));
      }
      return orders.at(-1);
    };
    void lane;
    expect(world.canSee('red', blue)).toBe(false);
    expect(play({ x: 2500, y: 700 })).toBe(play({ x: 1000, y: 200 }));
  });
});
