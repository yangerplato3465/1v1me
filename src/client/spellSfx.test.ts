import { describe, expect, it } from 'vitest';
import { CastFilter, loudness } from './spellSfx';

describe('summoner spell sounds', () => {
  it('fade with distance from your champion', () => {
    const me = { x: 1000, y: 0 };
    expect(loudness({ x: 1000, y: 0 }, me)).toBe(1);
    expect(loudness({ x: 1650, y: 0 }, me)).toBe(1); // an Ignite at full range
    expect(loudness({ x: 2800, y: 0 }, me)).toBeCloseTo(0.5);
    expect(loudness({ x: 5000, y: 0 }, me)).toBe(0);
  });

  it('play once per cast, though prediction and server both report your own', () => {
    const casts = new CastFilter();
    expect(casts.isNew(1, 'flash', 10)).toBe(true);
    expect(casts.isNew(1, 'flash', 10.2)).toBe(false);
    expect(casts.isNew(2, 'flash', 10.2)).toBe(true); // the enemy's own Flash
    expect(casts.isNew(1, 'ignite', 10.2)).toBe(true);
    expect(casts.isNew(1, 'flash', 310)).toBe(true);
  });
});
