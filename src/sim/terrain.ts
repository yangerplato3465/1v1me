import { WORLD_SIZE } from './defs';
import { add, clamp, dist, sub, type Vec } from './math';

/** Units keep their center this far from the walls. */
const WORLD_MARGIN = 40;

/**
 * The pocket in the lane's outer wall, after the alcove in bot lane on Summoner's Rift: across
 * from where the river comes in, so it is as far from one base as from the other. These are the
 * corners of its wall, from the blue side of its mouth around to the red side; it is convex.
 */
export const ALCOVE_WALL: readonly Vec[] = (
  [
    [-520, 0],
    [-455, 300],
    [-308, 440],
    [308, 440],
    [455, 300],
    [520, 0],
  ] as const
).map(([x, y]) => ({ x: WORLD_SIZE.width / 2 + x, y: WORLD_SIZE.height + y }));

/** How far down the map goes: the back of the alcove. */
export const MAP_BOTTOM = Math.max(...ALCOVE_WALL.map((p) => p.y));

/** Where the lane ends for a unit's center, away from the alcove. */
const LANE_EDGE = WORLD_SIZE.height - WORLD_MARGIN;

/** Where a unit's center can be inside the alcove: its wall moved in by the margin, up to the lane's edge. */
export const ALCOVE_FLOOR: readonly Vec[] = (() => {
  // Each stretch of wall moved in, as a point and a direction.
  const sides = ALCOVE_WALL.slice(1).map((b, i) => {
    const a = ALCOVE_WALL[i];
    const d = sub(b, a);
    const k = WORLD_MARGIN / Math.hypot(d.x, d.y);
    return { p: add(a, { x: d.y * k, y: -d.x * k }), d };
  });
  const mouth = { p: { x: 0, y: LANE_EDGE }, d: { x: 1, y: 0 } };
  const lines = [mouth, ...sides, mouth];
  return lines.slice(1).map((m, i) => {
    const l = lines[i];
    const t = ((m.p.x - l.p.x) * m.d.y - (m.p.y - l.p.y) * m.d.x) / (l.d.x * m.d.y - l.d.y * m.d.x);
    return { x: l.p.x + l.d.x * t, y: l.p.y + l.d.y * t };
  });
})();
const MOUTH_LEFT = ALCOVE_FLOOR[0].x;
const MOUTH_RIGHT = ALCOVE_FLOOR[ALCOVE_FLOOR.length - 1].x;

/** A patch of brush: a rectangle with round corners, by its center. */
export interface Brush {
  x: number;
  y: number;
  width: number;
  height: number;
}
export const BRUSH_CORNER = 70;

/**
 * Four patches along the upper wall, laid out like the ones on the upper-left side of the Howling
 * Abyss bridge: one toward each outer turret, just past its reach, and a pair in the middle, here
 * on either side of the river. The same distance from both bases.
 */
export const BRUSHES: readonly Brush[] = [-1300, -510, 510, 1300].map((x) => ({ x: WORLD_SIZE.width / 2 + x, y: 130, width: Math.abs(x) > 1000 ? 480 : 440, height: 240 }));

/** Which patch of brush (its place in BRUSHES) a point is in; -1 for none. */
export function brushAt(p: Vec): number {
  return BRUSHES.findIndex((b) => {
    const dx = Math.abs(p.x - b.x) - b.width / 2 + BRUSH_CORNER;
    const dy = Math.abs(p.y - b.y) - b.height / 2 + BRUSH_CORNER;
    return Math.hypot(Math.max(0, dx), Math.max(0, dy)) + Math.min(0, Math.max(dx, dy)) <= BRUSH_CORNER;
  });
}

/** Whether the lane's lower wall stands between two points, one of them in the alcove. */
export function wallBetween(a: Vec, b: Vec): boolean {
  const { height } = WORLD_SIZE;
  if (a.y > height === b.y > height) return false;
  const x = a.x + ((b.x - a.x) * (height - a.y)) / (b.y - a.y);
  return x < ALCOVE_WALL[0].x || x > ALCOVE_WALL[ALCOVE_WALL.length - 1].x;
}

/** Whether a point past the lane's edge is on the alcove's floor. */
function inAlcove(p: Vec): boolean {
  return ALCOVE_FLOOR.every((a, i) => {
    const b = ALCOVE_FLOOR[(i + 1) % ALCOVE_FLOOR.length];
    return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) <= 1e-6;
  });
}

function nearestOnSegment(p: Vec, a: Vec, b: Vec): Vec {
  const d = sub(b, a);
  const t = clamp(((p.x - a.x) * d.x + (p.y - a.y) * d.y) / (d.x * d.x + d.y * d.y), 0, 1);
  return { x: a.x + d.x * t, y: a.y + d.y * t };
}

/** The nearest place to `p` where a unit can stand: `p` itself, unless it is in a wall. */
export function clampToWorld(p: Vec): Vec {
  const lane = { x: clamp(p.x, WORLD_MARGIN, WORLD_SIZE.width - WORLD_MARGIN), y: clamp(p.y, WORLD_MARGIN, LANE_EDGE) };
  if (p.y <= LANE_EDGE) return lane;
  if (inAlcove(p)) return { ...p };
  let best = lane;
  for (let i = 1; i < ALCOVE_FLOOR.length; i++) {
    const q = nearestOnSegment(p, ALCOVE_FLOOR[i - 1], ALCOVE_FLOOR[i]);
    if (dist(p, q) < dist(p, best)) best = q;
  }
  return best;
}

/**
 * Where to walk now to get to `to`: straight there, or first to the corner of the alcove's mouth
 * that is in the way. The lane and the alcove are both convex, so one corner is all there ever is.
 */
export function nextStop(from: Vec, to: Vec): Vec {
  const inside = (p: Vec) => p.y > LANE_EDGE + 1e-6;
  if (inside(from) === inside(to)) return to;
  const x = from.x + ((to.x - from.x) * (LANE_EDGE - from.y)) / (to.y - from.y);
  return x >= MOUTH_LEFT - 1e-6 && x <= MOUTH_RIGHT + 1e-6 ? to : { x: clamp(x, MOUTH_LEFT, MOUTH_RIGHT), y: LANE_EDGE };
}
