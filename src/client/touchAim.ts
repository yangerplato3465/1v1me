import { FLASH, SUMMONERS, WARDING, type AbilityDef, type AbilitySlot, type SummonerSlot } from '../sim/defs';
import { add, dist, dot, fromAngle, normalize, scale, sub, type Vec } from '../sim/math';
import { BRUSHES, brushAt } from '../sim/terrain';
import type { TargetPriority } from './touchLayout';
import { AROUND_SELF, attackRangeOf, ignoresAbilities, isAirborne, isChampion, isMinion, isStructure, isUntargetable, isWard, leapGoal, recastOf, riteOf, stormStacks, type GameView, type Unit } from '../sim/world';

/**
 * Where touch aims, without a cursor: what a tap goes for by itself, and what a dragged button
 * points at. Everything ends up as a point or a unit, the same orders the mouse gives.
 */

/** A direction on the ground (length 1) and how far the thumb is pushed that way, 0 to 1. */
export interface Push {
  dir: Vec;
  push: number;
}

/** The big attack button, and the two beside it that only hit minions or turrets. */
export type AttackButton = 'any' | 'minion' | 'turret';

/** The attack buttons also find enemies this far beyond your attack range, and walk up to them. */
const ATTACK_NOTICE = 350;
/** A turret stands still, so its button finds it from further off. */
const TURRET_NOTICE = 900;
/** A locked target is let go of this far beyond your attack range. */
const LOCK_LEASH = 700;
/** A tap on an ability for one target walks up to someone this far beyond its range. */
const CAST_NOTICE = 300;
/** A dragged button only picks units within this angle of where it points. */
const PICK_CONE = Math.PI / 3;
/** A ward you placed this recently is what a leap goes to. */
const FRESH_WARD_SECONDS = 3;
/** Ultimates that cross the map are kept for champions. */
const LONG_SHOT = 3000;

type View = Pick<GameView, 'units' | 'isAlive' | 'canSee' | 'shadows'>;

/** Enemies you could target right now. */
export const enemiesOf = (view: View, u: Unit): Unit[] =>
  [...view.units.values()].filter((o) => o.team !== u.team && view.isAlive(o) && !isUntargetable(o) && view.canSee(u.team, o));

/** How far `o` is outside your attack range; 0 or less is within it. */
export const outOfReach = (u: Unit, o: Unit): number => dist(u.pos, o.pos) - u.def.radius - o.def.radius - attackRangeOf(u);

/** The one with the lowest `score`. */
function least(among: readonly Unit[], score: (o: Unit) => number): Unit | null {
  let best: Unit | null = null;
  let low = Infinity;
  for (const o of among) {
    const s = score(o);
    if (s < low) [best, low] = [o, s];
  }
  return best;
}
const nearest = (u: Unit, among: readonly Unit[]): Unit | null => least(among, (o) => dist(u.pos, o.pos) - o.def.radius);

/**
 * Who an attack button goes for: a champion in range first, then the nearest enemy in range, then
 * a champion and anyone else a little further off. With another `priority` a champion is only one
 * enemy among others, and it is the nearest in range or the one with the least health; turrets
 * still come last, since hitting one is seldom what you want while anything else is near. The minion button takes the minion in range
 * with the least health, since the nearest is often not the one about to die.
 */
export function pickAttack(view: View, u: Unit, button: AttackButton, priority: TargetPriority = 'champion'): Unit | null {
  const all = enemiesOf(view, u);
  const within = (only: (o: Unit) => boolean, extra: number) => all.filter((o) => only(o) && outOfReach(u, o) <= extra);
  if (button === 'minion') return least(within(isMinion, 0), (o) => o.hp) ?? nearest(u, within(isMinion, ATTACK_NOTICE));
  if (button === 'turret') return nearest(u, within(isStructure, TURRET_NOTICE));
  const anyone = () => true;
  const fighters = (o: Unit) => isChampion(o) || isMinion(o);
  if (priority !== 'champion') {
    const inRange = within(fighters, 0);
    const pick = priority === 'lowest' ? least(inRange, (o) => o.hp) : nearest(u, inRange);
    return pick ?? nearest(u, within(anyone, 0)) ?? nearest(u, within(fighters, ATTACK_NOTICE)) ?? nearest(u, within(anyone, ATTACK_NOTICE));
  }
  return (
    nearest(u, within(isChampion, 0)) ??
    nearest(u, within(isMinion, 0)) ??
    nearest(u, within(anyone, 0)) ??
    nearest(u, within(isChampion, ATTACK_NOTICE)) ??
    nearest(u, within(isMinion, ATTACK_NOTICE)) ??
    nearest(u, within(anyone, ATTACK_NOTICE))
  );
}

/** Whether a target you locked by dragging the attack button can still be attacked. */
export const lockHolds = (view: View, u: Unit, o: Unit | undefined): o is Unit =>
  !!o && view.isAlive(o) && !isUntargetable(o) && view.canSee(u.team, o) && outOfReach(u, o) <= LOCK_LEASH;

/**
 * The unit a push points at. Full push reaches `reach` out, so of two in a row you can have either.
 * Without `reach`, whoever is most directly that way.
 */
export function pickToward(u: Unit, { dir, push }: Push, among: readonly Unit[], reach?: number): Unit | null {
  const angle = (o: Unit) => Math.acos(Math.min(1, Math.max(-1, dot(normalize(sub(o.pos, u.pos)), dir))));
  const ahead = among.filter((o) => angle(o) <= PICK_CONE);
  return least(ahead, (o) => {
    if (reach === undefined) return angle(o) + dist(u.pos, o.pos) / 1e4;
    const rel = sub(o.pos, u.pos);
    return Math.abs(rel.x * dir.y - rel.y * dir.x) + 0.4 * Math.abs(dot(rel, dir) - push * reach);
  });
}

/** Who a dragged attack button points at. */
export const pickAttackToward = (view: View, u: Unit, push: Push): Unit | null =>
  pickToward(
    u,
    push,
    enemiesOf(view, u).filter((o) => outOfReach(u, o) <= LOCK_LEASH),
    attackRangeOf(u) + ATTACK_NOTICE,
  );

/** Your own ward from a moment ago, within `range`: what a ward-hop leaps to. */
const freshWard = (view: View, u: Unit, range: number): Unit | null =>
  nearest(
    u,
    [...view.units.values()].filter(
      (o) =>
        isWard(o) && view.isAlive(o) && dist(u.pos, o.pos) <= range && o.statuses.some((s) => s.kind === 'ward' && s.ownerId === u.id && s.total - s.remaining <= FRESH_WARD_SECONDS),
    ),
  );

/** Whether this slot would swap you with your shadow: it costs nothing and has no cooldown of its own. */
export const canSwap = (view: View, u: Unit, slot: AbilitySlot): boolean => view.shadows.some((s) => s.ownerId === u.id && s.slot === slot && !s.swapped);

/**
 * How a slot works under a thumb:
 * - press: goes off at once, there is nothing to aim
 * - aim: a tap aims by itself, a drag aims by hand, and it goes off on release
 * - charge: charges while held, and goes off on release
 * - shot: fires a shot of the artillery being channeled
 */
export type TouchStyle = 'press' | 'aim' | 'charge' | 'shot';

export function touchStyle(view: View, u: Unit, slot: AbilitySlot): TouchStyle {
  const ability = u.def.abilities[slot];
  if (!ability) return 'press';
  if (ability.kind === 'rite') return riteOf(u) ? 'shot' : 'press';
  if (ability.kind === 'arcanopulse') return 'charge';
  if (AROUND_SELF.includes(ability.kind) || ability.kind === 'area' || ability.kind === 'tempest') return 'press';
  // A second part goes at once too, except a dash, which can go another way than the first.
  if (recastOf(u, slot) && ability.kind !== 'slice') return 'press';
  if (canSwap(view, u, slot)) return 'press';
  if (ability.kind === 'steelTempest' && u.dash?.sweep) return 'press';
  return 'aim';
}

/** How far out a full push points. Only matters to what lands at a point; the rest take the direction. */
function reachOf(u: Unit, a: AbilityDef): number {
  switch (a.kind) {
    case 'arcanopulse':
      return a.maxRange;
    case 'slice':
      return a.dashDistance;
    case 'windWall':
      return a.distance;
    case 'steelTempest':
      return stormStacks(u) >= a.stacksForTornado ? a.tornado.range : a.range;
    default:
      return 'range' in a ? a.range : 1000;
  }
}

/** Who an ability that goes to a unit may be used on; null for those that go to a point or a direction. */
function targetsOf(view: View, u: Unit, a: AbilityDef): Unit[] | null {
  const seen = (o: Unit) => o.id !== u.id && view.isAlive(o) && !isUntargetable(o) && view.canSee(u.team, o);
  const all = (only: (o: Unit) => boolean) => [...view.units.values()].filter((o) => seen(o) && only(o));
  switch (a.kind) {
    case 'leapStrike':
      return all((o) => !isStructure(o));
    case 'safeguard':
      return all((o) => o.team === u.team && !isStructure(o));
    case 'sweepingBlade':
      return all((o) => o.team !== u.team && !ignoresAbilities(o) && !o.statuses.some((s) => s.kind === 'sweptBy' && s.sourceId === u.id));
    case 'deathMark':
    case 'dragonsRage':
      return all((o) => o.team !== u.team && isChampion(o));
    case 'lastBreath':
      return all((o) => o.team !== u.team && isChampion(o) && isAirborne(o));
    default:
      return null;
  }
}

/** Somewhere Guardian Leap finds nobody to leap to, so it shields you where you stand. */
function onSelf(view: View, u: Unit, a: Extract<AbilityDef, { kind: 'safeguard' }>): Vec {
  // Further than any ally in range could be picked from; turned if a ward happens to stand there.
  const far = a.range * 2 + 400;
  const spots = Array.from({ length: 8 }, (_, i) => add(u.pos, scale(fromAngle(u.facing + (i * Math.PI) / 4), far)));
  return spots.find((p) => !leapGoal(view, u, a, p)) ?? spots[0];
}

/** A ground point `push` of the way to `reach`, never right on top of you. */
const pointAt = (u: Unit, { dir, push }: Push, reach: number): Vec => add(u.pos, scale(dir, Math.max(1, push * reach)));

/** Where a dragged ability button points. */
export function dragPoint(view: View, u: Unit, slot: AbilitySlot, push: Push): Vec {
  const a = u.def.abilities[slot]!;
  const reach = reachOf(u, a);
  const targets = targetsOf(view, u, a);
  if (!targets) return pointAt(u, push, reach);
  const target = pickToward(u, push, targets.filter((o) => dist(u.pos, o.pos) <= reach), reach) ?? pickToward(u, push, targets.filter((o) => o.team !== u.team && dist(u.pos, o.pos) <= reach + CAST_NOTICE), reach);
  if (target) return { ...target.pos };
  return a.kind === 'safeguard' ? onSelf(view, u, a) : pointAt(u, push, reach);
}

/**
 * Where a tapped ability goes: at the enemy champion where they stand now (no leading the shot, so
 * aiming by hand stays better), then the nearest minion, then where you're heading. Dashes and
 * blinks go where you're heading first. `heading` is null while the stick is at rest. Null when
 * there is nobody to use it on.
 */
export function tapPoint(view: View, u: Unit, slot: AbilitySlot, heading: Vec | null, lockId: number | null = null): Vec | null {
  const a = u.def.abilities[slot]!;
  const reach = reachOf(u, a);
  const ahead = heading ?? fromAngle(u.facing);
  const straight = add(u.pos, scale(ahead, reach));
  const foes = enemiesOf(view, u).filter((o) => !ignoresAbilities(o));
  const inRange = (o: Unit, extra = 0) => dist(u.pos, o.pos) <= reach + extra;
  const champion = (extra = 0) => nearest(u, foes.filter((o) => isChampion(o) && inRange(o, extra)));
  /** The locked target, a champion, or a minion, reached by its edge. */
  const foe = (minions = true) => {
    const near = (o: Unit) => inRange(o, o.def.radius);
    return foes.find((o) => o.id === lockId && near(o)) ?? nearest(u, foes.filter((o) => isChampion(o) && near(o))) ?? (minions ? nearest(u, foes.filter(near)) : null);
  };
  const at = (o: Unit | null) => (o ? { ...o.pos } : null);

  switch (a.kind) {
    case 'blink':
      return straight;
    case 'slice':
      return heading ? straight : (at(champion(200)) ?? straight);
    case 'windWall':
      return at(nearest(u, foes.filter(isChampion))) ?? straight;
    case 'shadow': {
      // On top of them when they're close, and as far toward them as it goes when they aren't.
      const target = champion(reach);
      return target ? { ...target.pos } : straight;
    }
    case 'rite':
      return at(foe());
    case 'safeguard':
      return at(freshWard(view, u, reach)) ?? onSelf(view, u, a);
    case 'leapStrike': {
      const ward = freshWard(view, u, reach);
      if (ward) return { ...ward.pos };
      const units = targetsOf(view, u, a)!.filter((o) => inRange(o));
      if (heading) {
        const push = { dir: heading, push: 1 };
        return at(pickToward(u, push, units.filter((o) => o.team !== u.team && isChampion(o))) ?? pickToward(u, push, units));
      }
      return at(champion() ?? nearest(u, units.filter((o) => o.team !== u.team)) ?? champion(CAST_NOTICE));
    }
    case 'sweepingBlade': {
      const units = targetsOf(view, u, a)!.filter((o) => inRange(o));
      if (heading) return at(pickToward(u, { dir: heading, push: 1 }, units));
      return at(nearest(u, units.filter(isChampion)) ?? nearest(u, units));
    }
    case 'deathMark':
    case 'dragonsRage':
      return at(champion(CAST_NOTICE));
    case 'lastBreath':
      return at(nearest(u, targetsOf(view, u, a)!.filter((o) => inRange(o))));
    default:
      // Skillshots, blasts and beams.
      return at(foe(reach < LONG_SHOT)) ?? straight;
  }
}

/** Where a summoner spell goes on a tap (or a drag, for Flash); null with nobody to use it on. */
export function summonerPoint(view: View, u: Unit, slot: SummonerSlot, heading: Vec | null, drag: Push | null = null): Vec | null {
  const id = u.summoners[slot];
  if (id === 'flash') return pointAt(u, drag ?? { dir: heading ?? fromAngle(u.facing), push: 1 }, FLASH.range);
  if (id !== 'ignite' && id !== 'exhaust') return { ...u.pos };
  const champion = nearest(u, enemiesOf(view, u).filter((o) => isChampion(o) && dist(u.pos, o.pos) <= SUMMONERS[id].range + CAST_NOTICE));
  return champion && { ...champion.pos };
}

/**
 * Where a tapped ward goes: into the nearest patch of brush in reach that has none of yours yet (of
 * those you're heading for, if you're moving), or else as far ahead of you as it reaches.
 */
export function wardPoint(view: View, u: Unit, heading: Vec | null): Vec {
  const warded = new Set([...view.units.values()].filter((o) => isWard(o) && o.team === u.team && view.isAlive(o)).map((o) => brushAt(o.pos)));
  let best: Vec | null = null;
  let bestDist = Infinity;
  BRUSHES.forEach((brush, i) => {
    if (warded.has(i)) return;
    // Its middle, or as near that as the ward reaches.
    const middle = { x: brush.x, y: brush.y };
    const away = dist(u.pos, middle);
    const spot = away <= WARDING.range ? middle : add(u.pos, scale(sub(middle, u.pos), (WARDING.range - 1) / away));
    if (brushAt(spot) !== i || away >= bestDist) return;
    if (heading && away > 1 && dot(normalize(sub(middle, u.pos)), heading) < Math.cos(PICK_CONE)) return;
    [best, bestDist] = [spot, away];
  });
  return best ?? add(u.pos, scale(heading ?? fromAngle(u.facing), WARDING.range));
}

/** Where a dragged ward button points. */
export const wardDragPoint = (u: Unit, push: Push): Vec => pointAt(u, push, WARDING.range);
