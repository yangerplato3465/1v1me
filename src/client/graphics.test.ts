import { describe, expect, it } from 'vitest';
import { SlowWatch } from './graphics';

/** Seconds until it says the match is slow; null if it doesn't within `seconds`. */
function noticed(watch: SlowWatch, seconds: number, frame: (t: number) => number): number | null {
  for (let t = 0; t < seconds; ) {
    const dt = frame(t);
    t += dt;
    if (watch.update(dt)) return t;
  }
  return null;
}

describe('SlowWatch', () => {
  it('leaves a smooth match alone, and one that only stutters now and then', () => {
    expect(noticed(new SlowWatch(), 120, () => 1 / 60)).toBeNull();
    expect(noticed(new SlowWatch(), 120, () => 1 / 50)).toBeNull();
    // A bad three seconds every half a minute, and hitches.
    expect(noticed(new SlowWatch(), 240, (t) => (t % 30 < 3 ? 1 / 25 : t % 7 < 0.02 ? 0.4 : 1 / 60))).toBeNull();
  });

  it('notices a slow match, but not by its first seconds', () => {
    expect(noticed(new SlowWatch(), 60, (t) => (t < 7 ? 1 / 15 : 1 / 60))).toBeNull();
    const t = noticed(new SlowWatch(), 60, () => 1 / 30);
    expect(t).toBeGreaterThan(12);
    expect(t).toBeLessThan(16);
  });
});
