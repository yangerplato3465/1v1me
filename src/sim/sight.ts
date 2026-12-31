import { FOUNTAINS, SIGHT } from './defs';
import { add, dist, fromAngle, scale, type Vec } from './math';
import { brushAt, wallBetween } from './terrain';
import type { Team, Unit } from './world';

// Who sees what, after LoL: a side sees around each of its units, wards included. From outside, a
// patch of brush hides whoever is in it; from inside, everything in the patch and around it is in view.

/** Ground a side sees without anyone standing there: a blast, a wall of wind, a barrage passing over. */
export interface Sight {
  /** What it belongs to, so a moving one replaces itself. */
  id: number;
  team: Team;
  pos: Vec;
  radius: number;
  remaining: number;
}

export interface SightView {
  readonly units: ReadonlyMap<number, Unit>;
  readonly sights: readonly Sight[];
}

/** Marked by Echo Strike or Thunder Stomp, burning from Ignite, or having just attacked from out of sight. */
const isRevealed = (u: Unit): boolean =>
  u.statuses.some((s) => s.kind === 'revealed' || s.kind === 'sonicMark' || s.kind === 'tempestMark' || s.kind === 'burn');

/**
 * Whether anything a side sees from passes `test`: its base, its living units, its lit-up ground,
 * and the enemies revealed to it, which it sees a little around too. `source` is whose sight it is; none for the base.
 */
export function someSight(view: SightView, team: Team, test: (from: Vec, radius: number, source?: Unit | Sight) => boolean): boolean {
  for (const u of view.units.values()) {
    if (u.respawnIn > 0) continue;
    if (u.team === team) {
      if (test(u.pos, SIGHT[u.def.kind ?? 'champion'], u)) return true;
    } else if (isRevealed(u) && test(u.pos, SIGHT.reveal.radius, u)) return true;
  }
  return test(FOUNTAINS[team], SIGHT.base) || view.sights.some((s) => s.team === team && test(s.pos, s.radius, s));
}

/** Whether a side sees this spot. `without` leaves one unit's sight, or its being revealed, out of it. */
export function seesPoint(view: SightView, team: Team, p: Vec, without?: Unit): boolean {
  const brush = brushAt(p);
  return someSight(
    view,
    team,
    (from, radius, source) => (!without || source !== without) && dist(from, p) <= radius && (brush < 0 || brushAt(from) === brush) && !wallBetween(from, p),
  );
}

/** Whether a side sees any of a circle: its middle, or its rim in one of eight directions. */
export function seesCircle(view: SightView, team: Team, p: Vec, radius: number): boolean {
  if (seesPoint(view, team, p)) return true;
  for (let i = 0; i < 8; i++) if (seesPoint(view, team, add(p, scale(fromAngle((i * Math.PI) / 4), radius)))) return true;
  return false;
}

/** Whether a side sees any of a line `length` long. */
export function seesLine(view: SightView, team: Team, from: Vec, dir: Vec, length: number): boolean {
  const steps = Math.ceil(length / 150);
  for (let i = 0; i <= steps; i++) if (seesPoint(view, team, add(from, scale(dir, (length * i) / steps)))) return true;
  return false;
}
