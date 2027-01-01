// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { ARCANE_ASCENDANT, EXILED_BLADE, MELEE_MINION, VEILED_FIST, WAYFINDER, type ChampionDef } from '../sim/defs';
import { dist, sub, type Vec } from '../sim/math';
import { World, chargingOf, riteOf, type GameView, type PlayerCommand, type Unit } from '../sim/world';
import { Camera } from './camera';
import { laggyMatch } from './laggyMatch';
import { TouchControls } from './touchControls';

const ME: Vec = { x: 3000, y: 800 };
/** Toward the red base: up and to the right on screen. */
const UP_LANE: Vec = { x: 0.7, y: -0.7 };

function setup(def: ChampionDef, autoAttack = false) {
  const world = new World();
  const me = world.addUnit(def, 'blue', ME);
  me.autoAttack = autoAttack;
  const camera = new Camera(ME);
  camera.resize(844, 390);
  const sent: PlayerCommand[] = [];
  const touch = new TouchControls(world, camera, me.id, (cmd) => {
    sent.push(cmd);
    world.issue({ ...cmd, unitId: me.id });
  });
  const hits: number[] = [];
  let now = 0;
  // Two frames to a tick, like the game at 60 fps.
  const run = (seconds: number) => {
    for (const end = now + seconds; now < end - 1e-9; now += 1 / 30) {
      touch.update(1 / 60);
      touch.update(1 / 60);
      world.step(1 / 30);
      for (const e of world.drainEvents()) if (e.type === 'attackFired' && e.unitId === me.id) hits.push(now);
    }
  };
  const foe = (d: ChampionDef, x: number, y = 0) => {
    const u = world.addUnit(d, 'red', { x: ME.x + x, y: ME.y + y });
    u.hp = u.stats.maxHp = 1e6;
    return u;
  };
  const count = (type: PlayerCommand['type']) => sent.filter((c) => c.type === type).length;
  return { world, me, touch, sent, run, foe, hits, count };
}

describe('the stick', () => {
  it('walks the way it points on screen, and stops when let go, still ready to fight', () => {
    const { me, touch, run, sent, count, foe, hits } = setup(WAYFINDER, true);
    touch.stick(UP_LANE);
    run(1);
    const way = sub(me.pos, ME);
    expect(way.x).toBeGreaterThan(250);
    expect(Math.abs(way.y)).toBeLessThan(way.x * 0.15);
    expect(count('move')).toBeLessThan(10); // not one a frame
    touch.stick(null);
    run(0.1);
    const stopped = { ...me.pos };
    foe(MELEE_MINION, stopped.x - ME.x + 300);
    run(1.5);
    expect(dist(me.pos, stopped)).toBeLessThan(5);
    expect(sent.some((c) => c.type === 'stop')).toBe(false);
    expect(hits.length).toBeGreaterThan(0);
  });

  it('turning it answers at once', () => {
    const { me, touch, run } = setup(WAYFINDER);
    touch.stick(UP_LANE);
    run(0.5);
    const x = me.pos.x;
    touch.stick({ x: -0.7, y: 0.7 });
    run(0.5);
    expect(me.pos.x).toBeLessThan(x - 100);
  });
});

describe('the attack button', () => {
  it('held while walking: stands still only for each hit, and covers ground in between', () => {
    const { me, touch, run, hits, foe } = setup(WAYFINDER);
    const target = foe(EXILED_BLADE, 300, 200);
    touch.stick(UP_LANE);
    touch.pressAttack('any');
    run(3);
    expect(target.hp).toBeLessThan(1e6);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    // As many hits as standing still would have given in the time it was in range, and a good walk as well.
    expect(me.pos.x - ME.x).toBeGreaterThan(500);
  });

  it('a tap while walking hits once; standing, it keeps attacking', () => {
    const walking = setup(WAYFINDER);
    walking.foe(EXILED_BLADE, 300, 200);
    walking.touch.stick({ x: 0.2, y: -0.98 });
    walking.touch.pressAttack('any');
    walking.touch.releaseAttack();
    walking.run(0.9);
    expect(walking.hits).toHaveLength(1);
    expect(walking.me.order.kind).toBe('move');
    const standing = setup(WAYFINDER);
    standing.foe(EXILED_BLADE, 500);
    standing.touch.pressAttack('any');
    standing.touch.releaseAttack();
    standing.run(4);
    expect(standing.hits.length).toBeGreaterThan(1);
  });

  it('pushing the stick anew gets you out of an attack at once', () => {
    const { me, touch, run, hits, foe } = setup(WAYFINDER);
    foe(EXILED_BLADE, 400);
    touch.pressAttack('any');
    touch.releaseAttack();
    run(0.1);
    expect(me.windup).not.toBeNull();
    touch.stick({ x: -0.7, y: 0.7 });
    run(0.2);
    expect(hits).toHaveLength(0);
    expect(me.pos.x).toBeLessThan(ME.x - 20);
  });

  it('dragged onto a target it locks it, over a champion that is closer, until it dies', () => {
    const { world, me, touch, run, foe } = setup(WAYFINDER);
    foe(EXILED_BLADE, 200);
    const minion = foe(MELEE_MINION, -400);
    touch.pressAttack('any');
    touch.dragAttack({ x: -0.5, y: 0.5 });
    run(0.1);
    expect(touch.hoverId).toBe(minion.id);
    touch.releaseAttack();
    run(0.1);
    expect(touch.lockId).toBe(minion.id);
    expect(me.order).toMatchObject({ kind: 'attack', targetId: minion.id });
    world.units.delete(minion.id);
    run(0.1);
    expect(touch.lockId).toBeNull();
  });

  it('says so when there is nobody', () => {
    expect(setup(WAYFINDER).touch.pressAttack('any')).toBe(false);
  });
});

describe('ability buttons', () => {
  it('a tap casts on release; sliding onto cancel casts nothing', () => {
    const { touch, sent, foe } = setup(WAYFINDER);
    const target = foe(EXILED_BLADE, 600);
    expect(touch.press('Q')).toBe(true);
    expect(touch.aiming).toBe('Q');
    expect(sent).toHaveLength(0);
    touch.release('Q');
    expect(sent).toEqual([{ type: 'cast', slot: 'Q', target: target.pos }]);
    touch.press('W');
    touch.drag('W', { x: 0, y: -1 }, true);
    expect(touch.aiming).toBeNull();
    touch.release('W');
    expect(sent).toHaveLength(1);
  });

  it('a drag aims where you point, not at the enemy', () => {
    const { touch, sent, foe } = setup(WAYFINDER);
    foe(EXILED_BLADE, 600);
    touch.press('Q');
    touch.drag('Q', { x: -0.7, y: 0.7 }, false);
    touch.release('Q');
    expect(sent[0].type === 'cast' && sent[0].target.x).toBeLessThan(ME.x - 800);
  });

  it('the stick does not throw away a spell pressed a moment early', () => {
    const { me, touch, run } = setup(WAYFINDER);
    touch.stick(UP_LANE);
    run(0.2);
    me.cooldowns.Q = 0.3;
    touch.press('Q');
    touch.release('Q');
    run(0.5);
    expect(me.cooldowns.Q).toBeGreaterThan(1);
    expect(me.pos.x).toBeGreaterThan(ME.x + 100);
  });

  it('refuses what is on cooldown, not learned or too costly', () => {
    const { me, touch } = setup(WAYFINDER);
    me.cooldowns.Q = 5;
    me.ranks.W = 0;
    expect([touch.press('Q'), touch.press('W'), touch.press('E')]).toEqual([false, false, true]);
    me.mana = 0;
    expect(touch.press('R')).toBe(false);
  });

  it('a dragged ward and Flash show where they will go', () => {
    const { touch, sent, run } = setup(WAYFINDER);
    touch.press('ward');
    touch.drag('ward', { x: 0.35, y: -0.35 }, false);
    expect(touch.placing!.range).toBe(625);
    expect(dist(touch.placing!.at, ME)).toBeGreaterThan(200);
    expect(dist(touch.placing!.at, ME)).toBeLessThan(400);
    touch.release('ward');
    expect(sent.at(-1)!.type).toBe('ward');
    run(0.1);
    touch.press('D');
    touch.release('D');
    expect(sent.at(-1)).toMatchObject({ type: 'summoner', slot: 'D' });
  });
});

describe('special cases', () => {
  it('Arc Lance charges while held and fires where you drag', () => {
    const { me, touch, run, sent } = setup(ARCANE_ASCENDANT);
    touch.press('Q');
    run(1);
    expect(chargingOf(me)).not.toBeNull();
    touch.drag('Q', UP_LANE, false);
    touch.release('Q');
    expect(sent.at(-1)).toMatchObject({ type: 'cast', slot: 'Q', release: true });
    run(0.1);
    expect(chargingOf(me)).toBeNull();
  });

  it('a charge that starts after the thumb has left goes off by itself', () => {
    const { me, touch, run } = setup(ARCANE_ASCENDANT);
    me.cooldowns.Q = 0.3;
    touch.press('Q');
    run(0.1);
    touch.release('Q');
    run(0.6);
    expect(chargingOf(me)).toBeNull();
    expect(me.cooldowns.Q).toBeGreaterThan(1);
  });

  it('artillery: a stick already held keeps it going, taps fire, and a new push ends it', () => {
    const { me, touch, run, foe, world } = setup(ARCANE_ASCENDANT);
    foe(EXILED_BLADE, 2000);
    touch.stick(UP_LANE);
    run(0.3);
    touch.press('R');
    run(1.2);
    expect(riteOf(me)).not.toBeNull();
    const shots = riteOf(me)!.shotsLeft;
    touch.tapGround({ x: 600, y: 100 });
    run(0.1);
    expect(riteOf(me)!.shotsLeft).toBe(shots - 1);
    expect(world.zones).toHaveLength(1);
    run(1);
    touch.pressAttack('any'); // the big button fires too
    touch.releaseAttack();
    run(0.1);
    expect(riteOf(me)!.shotsLeft).toBe(shots - 2);
    touch.stick(null);
    run(0.3);
    expect(riteOf(me)).not.toBeNull();
    touch.stick(UP_LANE);
    run(0.3);
    expect(riteOf(me)).toBeNull();
  });

  it('Echo Strike again needs no aim', () => {
    const { touch, run, foe, sent, me } = setup(VEILED_FIST);
    foe(EXILED_BLADE, 500);
    touch.press('Q');
    touch.release('Q');
    run(0.7);
    expect(me.statuses.some((s) => s.kind === 'recast')).toBe(true);
    const before = sent.length;
    touch.press('Q');
    expect(sent).toHaveLength(before + 1);
    expect(touch.aiming).toBeNull();
  });

  it('dead, nothing answers', () => {
    const { me, touch, run, sent } = setup(WAYFINDER);
    me.hp = 0;
    me.respawnIn = 5;
    touch.stick(UP_LANE);
    expect([touch.press('Q'), touch.pressAttack('any')]).toEqual([false, false]);
    run(0.2);
    expect(sent).toHaveLength(0);
  });
});

describe('online', () => {
  it('attacking on the move loses no hits to a connection that jitters by 130 ms', () => {
    const match = laggyMatch((tick) => 2 + ((tick * 7919) % 5), 'wayfinder');
    match.run(90);
    const { world } = match.server;
    const me = world.units.get(match.unitId)!;
    const foe = world.units.get(match.dummyId)!;
    foe.pos = { x: me.pos.x + 350, y: me.pos.y };
    let hits = 0;
    let lost = 0;
    // What the server makes of it.
    const inside = world as unknown as Record<'fireAttack' | 'cancelWindup', (u: Unit, ...rest: unknown[]) => void>;
    const { fireAttack, cancelWindup } = inside;
    inside.fireAttack = function (u, ...rest) {
      if (u === me) hits++;
      fireAttack.call(this, u, ...rest);
    };
    inside.cancelWindup = function (u) {
      if (u === me && u.windup) lost++;
      cancelWindup.call(this, u);
    };
    const view = {
      get units() {
        return new Map(world.units).set(match.unitId, match.predictor.unit()!);
      },
      shadows: [],
      isAlive: () => true,
      canSee: () => true,
    } as unknown as GameView;
    const camera = new Camera(me.pos);
    camera.resize(844, 390);
    const touch = new TouchControls(view, camera, match.unitId, match.issue);
    match.run(5);
    touch.pressAttack('any');
    // Twenty seconds of walking in circles with the attack button held.
    for (let i = 0; i < 600; i++) {
      foe.hp = foe.stats.maxHp;
      touch.stick({ x: Math.cos(i / 25), y: Math.sin(i / 25) });
      touch.update(1 / 60);
      touch.update(1 / 60);
      match.run(1);
    }
    expect(lost).toBe(0);
    expect(hits).toBeGreaterThan(10);
  });
});
