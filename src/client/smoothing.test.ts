import { describe, expect, it } from 'vitest';
import { Smoothing } from './smoothing';

/** Feeds `count` snapshots, each `late(i)` ticks later than the quickest possible. */
function feed(s: Smoothing, count: number, late: (i: number) => number, from = 0): number {
  for (let i = from; i < from + count; i++) s.onSnapshot(i, 5000 + i + late(i));
  return from + count;
}

describe('smoothing', () => {
  it('stays at its shortest on a steady connection, however far away the server is', () => {
    const s = new Smoothing();
    feed(s, 300, (i) => 12 + (i % 3) * 0.3);
    expect(s.delay).toBe(2);
  });

  it('waits longer when snapshots come unevenly, within limits', () => {
    const uneven = new Smoothing();
    feed(uneven, 300, (i) => (i * 7) % 4);
    expect(uneven.delay).toBeGreaterThan(3);
    const awful = new Smoothing();
    feed(awful, 300, (i) => (i * 7) % 30);
    expect(awful.delay).toBe(6);
  });

  it('shortens again once the connection recovers', () => {
    const s = new Smoothing();
    const next = feed(s, 100, (i) => (i * 7) % 6);
    expect(s.delay).toBeGreaterThan(4);
    feed(s, 200, () => 0, next);
    expect(s.delay).toBe(2);
  });

  it('is not fooled by a tab that was away: only arrival times count', () => {
    const s = new Smoothing();
    const next = feed(s, 200, () => 0);
    feed(s, 1, () => 5, next);
    expect(s.delay).toBe(2);
  });
});
