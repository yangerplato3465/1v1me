import { describe, expect, it } from 'vitest';
import { EXILED_BLADE, FOUNTAINS, TICK_RATE, WAYFINDER, WORLD_SIZE } from './defs';
import { dist, type Vec } from './math';
import { ALCOVE_FLOOR, ALCOVE_WALL, MAP_BOTTOM, clampToWorld, nextStop } from './terrain';
import { World, type Unit } from './world';

const DT = 1 / TICK_RATE;
const MID = WORLD_SIZE.width / 2;
const DEEP = { x: MID, y: MAP_BOTTOM - 60 };
const allowed = (p: Vec) => dist(p, clampToWorld(p)) < 1e-6;

/** Walks to `target`, checking every step; returns the way it took. */
function walk(world: World, u: Unit, target: Vec): Vec[] {
  world.issue({ type: 'move', target, unitId: u.id });
  const path = [{ ...u.pos }];
  for (let i = 0; i < 20 * TICK_RATE && u.order.kind === 'move'; i++) {
    world.step(DT);
    expect(allowed(u.pos)).toBe(true);
    path.push({ ...u.pos });
  }
  return path;
}
const lengthOf = (path: Vec[]) => path.slice(1).reduce((sum, p, i) => sum + dist(p, path[i]), 0);

describe('the alcove', () => {
  it('is as far from one base as from the other', () => {
    for (const shape of [ALCOVE_WALL, ALCOVE_FLOOR]) {
      shape.forEach((p, i) => {
        const twin = shape[shape.length - 1 - i];
        expect(p.x + twin.x).toBeCloseTo(2 * MID, 6);
        expect(p.y).toBeCloseTo(twin.y, 6);
      });
    }
    expect(dist(FOUNTAINS.blue, DEEP)).toBeCloseTo(dist(FOUNTAINS.red, DEEP), 6);
  });

  it('is open to stand in, and the wall around it is not', () => {
    expect(clampToWorld(DEEP)).toEqual(DEEP);
    // The lane's edge is where it always was everywhere else.
    expect(clampToWorld({ x: 2000, y: 1700 })).toEqual({ x: 2000, y: 1460 });
    expect(clampToWorld({ x: 2000, y: -50 })).toEqual({ x: 2000, y: 40 });
    expect(clampToWorld({ x: 9000, y: 700 })).toEqual({ x: 7960, y: 700 });
    // Past the back or a side: the nearest spot on its floor, 40 from the wall.
    expect(clampToWorld({ x: MID, y: 5000 })).toEqual({ x: MID, y: MAP_BOTTOM - 40 });
    const side = clampToWorld({ x: MID - 560, y: 1700 });
    expect(allowed(side)).toBe(true);
    expect(side.x).toBeGreaterThan(MID - 480);
  });

  it('is walked into and out of around its corners, by a shortest way, from either side', () => {
    for (const x of [MID - 1500, MID, MID + 1500]) {
      const world = new World();
      const u = world.addUnit(WAYFINDER, 'blue', { x, y: 1440 });
      const inward = walk(world, u, DEEP);
      expect(dist(u.pos, DEEP)).toBeLessThan(1e-6);
      const outward = walk(world, u, { x, y: 1440 });
      expect(dist(u.pos, { x, y: 1440 })).toBeLessThan(1e-6);
      const stop = nextStop({ x, y: 1440 }, DEEP);
      const best = dist({ x, y: 1440 }, stop) + dist(stop, DEEP);
      for (const path of [inward, outward]) expect(lengthOf(path)).toBeLessThan(best + 1);
    }
  });

  it('can be chased into', () => {
    const world = new World();
    const hunter = world.addUnit(EXILED_BLADE, 'blue', { x: MID - 1000, y: 1400 });
    const prey = world.addUnit(WAYFINDER, 'red', { x: MID - 300, y: MAP_BOTTOM - 180 });
    world.issue({ type: 'attack', targetId: prey.id, unitId: hunter.id });
    const full = prey.hp;
    for (let i = 0; i < 6 * TICK_RATE && prey.hp === full; i++) {
      world.step(DT);
      expect(allowed(hunter.pos)).toBe(true);
    }
    expect(prey.hp).toBeLessThan(full);
  });

  it('can be flashed into over its corner, and never out of the map', () => {
    for (let i = 0; i < 200; i++) {
      const world = new World();
      const from = clampToWorld({ x: MID - 800 + (i * 1600) / 200, y: 1300 + ((i * 97) % 700) });
      const u = world.addUnit(WAYFINDER, 'blue', from);
      const angle = i * 2.399;
      world.issue({ type: 'summoner', slot: 'D', target: { x: from.x + Math.cos(angle) * 900, y: from.y + Math.sin(angle) * 900 }, unitId: u.id });
      world.step(DT);
      expect(allowed(u.pos)).toBe(true);
    }
    const world = new World();
    const u = world.addUnit(WAYFINDER, 'blue', { x: MID - 560, y: 1440 });
    world.issue({ type: 'summoner', slot: 'D', target: { x: MID - 250, y: 1740 }, unitId: u.id });
    world.step(DT);
    expect(u.pos.y).toBeGreaterThan(1650);
  });
});
