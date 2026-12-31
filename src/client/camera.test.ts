import { describe, expect, it } from 'vitest';
import { FOUNTAINS, LANE_Y, WORLD_SIZE } from '../sim/defs';
import { Camera, MIN_ZOOM, SIDE_OFFSET, VIEW_HEIGHT_UNITS } from './camera';

describe('Camera', () => {
  const camera = new Camera({ x: WORLD_SIZE.width / 2, y: LANE_Y });
  camera.resize(1600, 900);

  it('maps a click back to the exact ground point it shows', () => {
    for (const p of [{ x: 3900, y: 600 }, { x: 4400, y: 1000 }, { x: 4000, y: LANE_Y }]) {
      const back = camera.screenToWorld(camera.worldToScreen(p));
      expect(back.x).toBeCloseTo(p.x, 3);
      expect(back.y).toBeCloseTo(p.y, 3);
    }
  });

  it('looks at its target from LoL’s angle: the target sits at the center, and things farther up the screen are smaller', () => {
    expect(camera.worldToScreen({ x: camera.x, y: camera.y })).toEqual({ x: expect.closeTo(800, 6), y: expect.closeTo(450, 6) });
    // From LoL's 2250 away, about 1640 units across the screen at the center fill the screen height.
    expect(camera.distance).toBe(2250);
    expect(Math.round(VIEW_HEIGHT_UNITS)).toBe(1638);
    expect(camera.pixelsPerUnit).toBeCloseTo(900 / VIEW_HEIGHT_UNITS, 6);
    const from = camera.screenToWorld({ x: 799, y: 450 });
    const to = camera.screenToWorld({ x: 801, y: 450 });
    expect(2 / Math.hypot(from.x - to.x, from.y - to.y)).toBeCloseTo(camera.pixelsPerUnit, 3);
    // Perspective: the same ground length looks shorter farther away.
    const width = (y: number) => {
      const a = camera.screenToWorld({ x: 700, y });
      const b = camera.screenToWorld({ x: 900, y });
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    expect(width(100)).toBeGreaterThan(width(800));
    // Something standing up shows above its feet.
    const feet = camera.worldToScreen({ x: 4000, y: LANE_Y });
    const head = camera.worldToScreen({ x: 4000, y: LANE_Y }, 170);
    expect(head.y).toBeLessThan(feet.y - 50);
  });

  it('draws the lane diagonally: blue base bottom left, red base top right', () => {
    const cam = new Camera({ x: WORLD_SIZE.width / 2, y: LANE_Y });
    cam.resize(1600, 900);
    const blueSide = cam.worldToScreen({ x: 3300, y: LANE_Y });
    const redSide = cam.worldToScreen({ x: 4700, y: LANE_Y });
    expect(blueSide.x).toBeLessThan(redSide.x);
    expect(blueSide.y).toBeGreaterThan(redSide.y);
    const lane = cam.dirToScreen({ x: 1, y: 0 });
    expect(lane.x).toBeGreaterThan(0.5);
    expect(lane.y).toBeLessThan(-0.5);
    expect(FOUNTAINS.blue.x).toBeLessThan(FOUNTAINS.red.x);
  });

  it('free camera pans with the screen edge and arrow keys, and follows when told to', () => {
    const cam = new Camera({ x: 4000, y: LANE_Y });
    cam.resize(1600, 900);
    const still = { mouse: { x: 800, y: 450 }, mouseInWindow: true, keys: { x: 0, y: 0 }, drag: { x: 0, y: 0 } };
    cam.update(0.1, null, still);
    expect({ x: cam.x, y: cam.y }).toEqual({ x: 4000, y: LANE_Y });

    // Mouse on the right edge: the view slides right on screen, by exactly the pan distance.
    const before = cam.worldToScreen({ x: 4000, y: LANE_Y });
    cam.update(0.1, null, { ...still, mouse: { x: 1599, y: 450 } });
    const after = cam.worldToScreen({ x: 4000, y: LANE_Y });
    expect(after.x).toBeCloseTo(before.x - 140, 3); // 1400 px/s for 0.1 s
    expect(after.y).toBeCloseTo(before.y, 3);

    // Up arrow: the ground at the center slides straight down the screen, by about the pan
    // distance (perspective stretches it a little).
    const center = cam.screenToWorld({ x: 800, y: 450 });
    cam.update(0.1, null, { ...still, keys: { x: 0, y: -1 } });
    const up = cam.worldToScreen(center);
    expect(up.y - 450).toBeGreaterThan(110);
    expect(up.y - 450).toBeLessThan(170);
    expect(up.x).toBeCloseTo(800, 3);

    cam.update(0.1, { x: 1000, y: 700 }, still);
    expect({ x: cam.x, y: cam.y }).toEqual({ x: 1000, y: 700 });
  });

  it('per-side offset: from the blue side the champion sits down-left of center, from the red side up-right', () => {
    for (const [team, ahead] of [['blue', 1], ['red', -1]] as const) {
      const cam = new Camera({ x: 0, y: 0 });
      cam.resize(1600, 900);
      cam.setSideOffset({ x: ahead, y: 0 });
      const champ = { x: 4000, y: LANE_Y };
      cam.centerOn(champ);
      const s = cam.worldToScreen(champ);
      expect(Math.hypot(s.x - 800, s.y - 450)).toBeCloseTo(SIDE_OFFSET * 900, 3);
      if (team === 'blue') expect([s.x < 800, s.y > 450]).toEqual([true, true]);
      else expect([s.x > 800, s.y < 450]).toEqual([true, true]);
    }
    const fixed = new Camera({ x: 0, y: 0 });
    fixed.resize(1600, 900);
    fixed.centerOn({ x: 4000, y: LANE_Y });
    const s = fixed.worldToScreen({ x: 4000, y: LANE_Y });
    expect(s.x).toBeCloseTo(800, 6);
    expect(s.y).toBeCloseTo(450, 6);
  });

  it('mouse-wheel zoom stays between LoL-like limits and keeps clicks exact', () => {
    const cam = new Camera({ x: 4000, y: LANE_Y });
    cam.resize(1600, 900);
    const far = cam.distance;
    cam.zoomBy(-100);
    expect(cam.zoomLevel).toBe(MIN_ZOOM);
    expect(cam.distance).toBeCloseTo(far * MIN_ZOOM, 6);
    cam.zoomBy(100);
    expect(cam.zoomLevel).toBe(1);
    cam.zoomBy(-2);
    const p = { x: 4100, y: 900 };
    const back = cam.screenToWorld(cam.worldToScreen(p));
    expect(back.x).toBeCloseTo(p.x, 3);
    expect(back.y).toBeCloseTo(p.y, 3);
  });
});
