import { describe, expect, it } from 'vitest';
import { EXILED_BLADE, LANE_Y, MELEE_MINION, PLAYABLE, UNIT_DEFS, type ChampionDef } from '../sim/defs';
import type { Vec } from '../sim/math';
import { World } from '../sim/world';
import { Camera } from './camera';
import { clickZone, pickUnit } from './picking';
import { bodyRadius, modelHeight } from './theme';

const C = { x: 4000, y: LANE_Y };
const camera = new Camera(C);
camera.resize(1920, 1080);

function field(...placed: [ChampionDef, Vec][]) {
  const world = new World();
  const units = placed.map(([def, pos]) => world.addUnit(def, 'red', pos));
  return { units, at: (cursor: Vec, lift = 0) => pickUnit(units, camera, cursor, (u) => ({ pos: u.pos, lift })) };
}
const on = (p: Vec, height = 0) => camera.worldToScreen(p, height);

describe('pickUnit', () => {
  it('takes a click anywhere in the zone around a unit, and none past it', () => {
    for (const def of Object.values(UNIT_DEFS)) {
      const { units, at } = field([def, C]);
      const { radius } = clickZone(def);
      for (let a = 0; a < Math.PI * 2; a += 0.3) {
        const edge = (k: number) => on({ x: C.x + Math.cos(a) * radius * k, y: C.y + Math.sin(a) * radius * k });
        expect(at(edge(0.98)), def.id).toBe(units[0]);
      }
      // Straight toward the camera there is nothing but the zone's foot.
      const near = camera.screenToWorld({ x: 960, y: 1000 });
      const l = Math.hypot(near.x - C.x, near.y - C.y);
      const reach = Math.max(radius, bodyRadius(def) * 1.8) * 1.05;
      expect(at(on({ x: C.x + ((near.x - C.x) / l) * reach, y: C.y + ((near.y - C.y) / l) * reach })), def.id).toBeNull();
      expect(at(on(C, modelHeight(def) * 0.95)), def.id).toBe(units[0]); // its head
    }
  });

  it('gives minions a zone more than twice as wide as their body', () => {
    expect(clickZone(MELEE_MINION).radius).toBeGreaterThan(bodyRadius(MELEE_MINION) * 2);
  });

  it('has a zone of its own for every champion', () => {
    const fallback = clickZone({ ...EXILED_BLADE, id: 'nobody' });
    for (const def of PLAYABLE) expect(clickZone(def), def.id).not.toBe(fallback);
  });

  it('in a crowd, picks the body the cursor is on over the zones that overlap it', () => {
    const crowd: [ChampionDef, Vec][] = [
      [EXILED_BLADE, C],
      [MELEE_MINION, { x: C.x + 110, y: C.y }],
      [MELEE_MINION, { x: C.x, y: C.y + 110 }],
      [MELEE_MINION, { x: C.x + 110, y: C.y + 110 }],
    ];
    const { units, at } = field(...crowd);
    for (const u of units) expect(at(on(u.pos, modelHeight(u.def) / 2))?.id).toBe(u.id);
  });

  it('between two bodies, picks the nearer one', () => {
    const { units, at } = field([MELEE_MINION, C], [MELEE_MINION, { x: C.x + 200, y: C.y }]);
    expect(at(on({ x: C.x + 70, y: C.y }, 40))).toBe(units[0]);
    expect(at(on({ x: C.x + 130, y: C.y }, 40))).toBe(units[1]);
  });

  it('finds a unit thrown into the air where it is drawn', () => {
    const { units, at } = field([EXILED_BLADE, C]);
    expect(at(on(C, 420), 300)).toBe(units[0]);
    expect(at(on(C, 420))).toBeNull();
  });
});
