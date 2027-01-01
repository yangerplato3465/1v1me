import { describe, expect, it } from 'vitest';
import { CANCEL, DEFAULT_TOUCH, MAX_SIZE, MIN_SIZE, MOVABLE, collides, fit, levelsHeight, placeOf, sizeOf, unitFor, type TouchSettings } from './touchLayout';

const screenOf = (w: number, h: number) => ({ w: w / unitFor(w, h), h: h / unitFor(w, h) });
/** From a small old phone to a tablet. */
const SCREENS = { '568x320': screenOf(568, 320), '667x375': screenOf(667, 375), '844x390': screenOf(844, 390), '932x430': screenOf(932, 430), '1024x768': screenOf(1024, 768), '1180x820': screenOf(1180, 820) };

describe('the touch layout', () => {
  it('has nothing overlapping and everything on the screen, at any size on any screen', () => {
    for (const [name, screen] of Object.entries(SCREENS)) {
      for (const size of [MIN_SIZE, 100, MAX_SIZE]) {
        const touch: TouchSettings = { ...DEFAULT_TOUCH, size };
        for (const id of MOVABLE) {
          const [x, y] = placeOf(id, touch, screen);
          const r = sizeOf(id, touch) / 2;
          const where = `${id} at ${size}% on ${name}`;
          expect(collides(id, [x, y], touch, screen), where).toBe(false);
          expect(Math.min(x - r, y - r, screen.h - y - r), where).toBeGreaterThan(0);
          // The stick's side is the left 42%.
          if (id !== 'stick') expect(screen.w - x - r, where).toBeGreaterThan(screen.w * 0.42);
        }
      }
    }
  });

  it('keeps what you moved where you put it, as far as the screen allows', () => {
    const screen = SCREENS['844x390'];
    const touch: TouchSettings = { ...DEFAULT_TOUCH, places: { potion: [70, 60], ward: [500, -20] } };
    expect(placeOf('potion', touch, screen)).toEqual([70, 60]);
    const [x, y] = placeOf('ward', touch, screen);
    expect(x).toBeLessThan(screen.w * 0.58);
    expect(y).toBeGreaterThan(5);
    expect(placeOf('Q', touch, screen)).toEqual(placeOf('Q', DEFAULT_TOUCH, screen));
  });

  it('puts no button on another, nor where aiming it would reach the cancel button', () => {
    const screen = SCREENS['844x390'];
    expect(collides('potion', placeOf('Q', DEFAULT_TOUCH, screen), DEFAULT_TOUCH, screen)).toBe(true);
    expect(collides('W', [CANCEL.x + 15, CANCEL.y - 10], DEFAULT_TOUCH, screen)).toBe(true);
    expect(collides('potion', [75, 60], DEFAULT_TOUCH, screen)).toBe(false);
    expect(fit('stick', [0, 99], DEFAULT_TOUCH, screen)[1]).toBeLessThan(50);
  });

  it('shows the row for learning abilities above the buttons under it', () => {
    const screen = SCREENS['844x390'];
    expect(levelsHeight(DEFAULT_TOUCH, screen)).toBe(60);
    expect(levelsHeight({ ...DEFAULT_TOUCH, places: { potion: [40, 58] } }, screen)).toBeCloseTo(58 + 5.75 + 5.5);
    expect(levelsHeight({ ...DEFAULT_TOUCH, places: { potion: [80, 70] } }, screen)).toBe(60);
  });
});
