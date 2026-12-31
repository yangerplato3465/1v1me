import type { ChampionDef } from '../sim/defs';
import type { Vec } from '../sim/math';
import { sizeOf, type Unit } from '../sim/world';
import type { Camera } from './camera';
import { bodyRadius, unitHeight } from './theme';

/** An invisible zone around a unit that counts as clicking it: a dome this wide and high, with a disc at its foot and its top. */
interface ClickZone {
  radius: number;
  height: number;
}

/** LoL's selection radius and height for each unit's original (its game data): far wider than a minion's body. */
const CLICK_ZONES: Record<string, ClickZone> = {
  'minion-melee': { radius: 115, height: 75 },
  'minion-caster': { radius: 115, height: 75 },
  'minion-siege': { radius: 140, height: 95 },
  'turret-outer': { radius: 130, height: 200 },
  ward: { radius: 70, height: 100 },
  wayfinder: { radius: 115, height: 170 },
  exiledblade: { radius: 120, height: 180 },
  ascendant: { radius: 120, height: 303 },
  veiledfist: { radius: 103, height: 225 },
  crescentmaw: { radius: 125, height: 155 },
  emberwarden: { radius: 120, height: 130 },
};
const DEFAULT_ZONE: ClickZone = { radius: 120, height: 180 };
export const clickZone = (def: ChampionDef): ClickZone => CLICK_ZONES[def.id] ?? DEFAULT_ZONE;

/** The clickable outline around a body is at least this much wider than the body, and never thinner than this many pixels. */
const BODY_SLACK = 1.25;
const MIN_BODY_PX = 10;

/** Where a unit is drawn this frame: online that trails its latest known position. */
export interface Drawn {
  pos: Vec;
  /** Height off the ground, while knocked up or leaping. */
  lift: number;
}

/**
 * The unit under the cursor, picked like LoL does: first by the bodies themselves, so in a
 * crowd you get the one you point at; only if the cursor is on none of them, by the bigger
 * zones around them, where the nearest body wins.
 */
export function pickUnit(units: Iterable<Unit>, camera: Camera, cursor: Vec, drawnAt: (u: Unit) => Drawn): Unit | null {
  let onBody: Unit | null = null;
  let bodyBest = Infinity;
  let near: Unit | null = null;
  let nearBest = Infinity;
  for (const u of units) {
    const { pos, lift } = drawnAt(u);
    // The body as it stands on screen: a capsule from its feet to the top of its model.
    const feet = camera.worldToScreen(pos, lift);
    const head = camera.worldToScreen(pos, lift + unitHeight(u));
    const r = bodyRadius(u.def) * sizeOf(u) * camera.pixelsPerUnitAt(pos);
    const d = distanceToSegment(cursor, feet, head);
    if (d <= r && d / r < bodyBest) {
      onBody = u;
      bodyBest = d / r;
    }
    if (d - r < nearBest && (d <= Math.max(r * BODY_SLACK, MIN_BODY_PX) || inZone(camera, cursor, pos, clickZone(u.def)))) {
      near = u;
      nearBest = d - r;
    }
  }
  return onBody ?? near;
}

/** Does the line of sight through the cursor touch the zone standing at `at`? */
function inZone(camera: Camera, cursor: Vec, at: Vec, { radius, height }: ClickZone): boolean {
  const ground = camera.screenToWorld(cursor);
  if (Math.hypot(ground.x - at.x, ground.y - at.y) <= radius) return true;
  // The sight line runs from the camera (t = 0) to the ground (t = 1). Measured in zone sizes
  // around its foot, so the dome is a unit half-sphere.
  const eye = camera.three.position;
  const from = { x: (eye.x - at.x) / radius, y: (eye.z - at.y) / radius, h: eye.y / height };
  const step = { x: (ground.x - eye.x) / radius, y: (ground.y - eye.z) / radius, h: -eye.y / height };
  const top = (1 - from.h) / step.h;
  if (Math.hypot(from.x + step.x * top, from.y + step.y * top) <= 1) return true;
  // Entering the sphere before reaching the ground means entering its upper half, the dome.
  const a = step.x ** 2 + step.y ** 2 + step.h ** 2;
  const b = from.x * step.x + from.y * step.y + from.h * step.h;
  const c = from.x ** 2 + from.y ** 2 + from.h ** 2 - 1;
  const root = b * b - a * c;
  return root >= 0 && (-b - Math.sqrt(root)) / a <= 1;
}

function distanceToSegment(p: Vec, a: Vec, b: Vec): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2)) : 0;
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
}
