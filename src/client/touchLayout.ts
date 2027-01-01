import { clamp } from '../sim/math';

/**
 * Where the touch controls sit and how big they are, in units of --u (about a hundredth of the
 * screen's height): as they come, and as the player has arranged them.
 */

/** Each button's center from the bottom right corner (the stick's from the bottom left), and its width. */
export type Place = readonly [x: number, y: number];

/** The abilities ring the attack button within a thumb's reach; what you press less is further out. */
const LAYOUT = {
  attack: [16, 16, 20],
  minion: [32.6, 18, 10],
  turret: [21.4, 31.8, 10],
  Q: [46.6, 11.2, 15],
  W: [44.5, 28.1, 15],
  E: [33.8, 41.4, 15],
  R: [17.6, 47, 15],
  D: [61.4, 10.4, 11.5],
  F: [61.1, 23.5, 11.5],
  ward: [57.1, 36, 11.5],
  potion: [49.7, 46.9, 11.5],
  /** Where it waits for a thumb. */
  stick: [22, 24, 26],
} as const;
/** Further from every button than a full drag, so aiming that way never cancels. It stays where it is. */
export const CANCEL = { x: 13, y: 80, size: 14 };
const CANCEL_CLEARANCE = 24;

export type Movable = keyof typeof LAYOUT;
export const MOVABLE = Object.keys(LAYOUT) as Movable[];

export const MIN_SIZE = 80;
export const MAX_SIZE = 120;

/** Who the big attack button goes for. */
export type TargetPriority = 'champion' | 'nearest' | 'lowest';
export const TARGET_PRIORITIES: readonly TargetPriority[] = ['champion', 'nearest', 'lowest'];

export interface TouchSettings {
  /** In percent. */
  size: number;
  /** floating: the stick starts wherever the thumb comes down. fixed: it stays in its place. */
  stick: 'floating' | 'fixed';
  target: TargetPriority;
  /** What the player has moved, and where to. */
  places: Partial<Record<Movable, Place>>;
}

export const DEFAULT_TOUCH: TouchSettings = { size: 100, stick: 'floating', target: 'champion', places: {} };

/** Reads saved settings, leaving out whatever makes no sense. */
export function parseTouch(raw: unknown): TouchSettings {
  const saved = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const places: TouchSettings['places'] = {};
  for (const id of MOVABLE) {
    const at = (saved.places as Record<string, unknown> | undefined)?.[id];
    if (Array.isArray(at) && at.length === 2 && at.every(isNumber)) places[id] = [at[0], at[1]];
  }
  return {
    size: isNumber(saved.size) ? clamp(saved.size, MIN_SIZE, MAX_SIZE) : DEFAULT_TOUCH.size,
    stick: saved.stick === 'fixed' ? 'fixed' : 'floating',
    target: TARGET_PRIORITIES.find((p) => p === saved.target) ?? DEFAULT_TOUCH.target,
    places,
  };
}

/** The screen in units of --u. */
export interface ScreenUnits {
  w: number;
  h: number;
}

/** The biggest --u gets: on a tablet the buttons stay in a thumb's reach. */
const MAX_UNIT = 5.4;
/** --u in CSS pixels. */
export const unitFor = (w: number, h: number): number => Math.min(h / 100, w * 0.0056, MAX_UNIT);

/** The stick's side of the screen; the rest is the buttons'. Also in touchHud.css, as .th-stick-zone. */
const STICK_SIDE = 0.42;
/** The health bar and the corner buttons are up there. */
const TOP_ROWS = 14;
/** Higher, and it would be under the top of the stick's zone. */
const STICK_TOP = 50;

/** How wide a button is. The stick always fits a thumb. */
export const sizeOf = (id: Movable, { size }: Pick<TouchSettings, 'size'>): number => (id === 'stick' ? LAYOUT.stick[2] : (LAYOUT[id][2] * size) / 100);

/** As near to `place` as the button fits on this screen, on its own side. */
export function fit(id: Movable, [x, y]: Place, touch: Pick<TouchSettings, 'size'>, { w, h }: ScreenUnits): Place {
  const r = sizeOf(id, touch) / 2 + 1;
  if (id === 'stick') return [clamp(x, r, Math.max(r, w * STICK_SIDE - r)), clamp(y, r, STICK_TOP - r)];
  return [clamp(x, r, Math.max(r, w * (1 - STICK_SIDE) - r)), clamp(y, r, Math.max(r, h - TOP_ROWS - r))];
}

/** Where a button goes. Bigger buttons also spread out, from the corner the thumb comes from. */
export function placeOf(id: Movable, touch: TouchSettings, screen: ScreenUnits): Place {
  const moved = touch.places[id];
  if (moved) return fit(id, moved, touch, screen);
  const [x, y] = LAYOUT[id];
  const k = id === 'stick' ? 1 : touch.size / 100;
  return fit(id, [x * k, y * k], touch, screen);
}

/** Whether a button would be on another one at `place`, or have the cancel button within its drag. */
export function collides(id: Movable, place: Place, touch: TouchSettings, screen: ScreenUnits): boolean {
  if (id === 'stick') return false;
  const gap = (x: number, y: number) => Math.hypot(place[0] - x, place[1] - y);
  if (gap(CANCEL.x, CANCEL.y) < CANCEL_CLEARANCE) return true;
  return MOVABLE.some((other) => other !== 'stick' && other !== id && gap(...placeOf(other, touch, screen)) < (sizeOf(id, touch) + sizeOf(other, touch)) / 2);
}

/** How high the row for learning abilities goes: above whatever is under it. */
export function levelsHeight(touch: TouchSettings, screen: ScreenUnits): number {
  const ROW = { from: 5, to: 62, lowest: 60, highest: 74 };
  const tops = MOVABLE.filter((id) => id !== 'stick').flatMap((id) => {
    const [x, y] = placeOf(id, touch, screen);
    const r = sizeOf(id, touch) / 2;
    return x + r > ROW.from && x - r < ROW.to ? y + r + 5.5 : [];
  });
  return clamp(Math.max(...tops, ROW.lowest), ROW.lowest, ROW.highest);
}
