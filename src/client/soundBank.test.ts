import { expect, it } from 'vitest';
import { loudness } from './soundBank';

it('sounds fade with distance from your champion', () => {
  const me = { x: 1000, y: 0 };
  expect(loudness({ x: 1000, y: 0 }, me)).toBe(1);
  expect(loudness({ x: 1650, y: 0 }, me)).toBe(1); // an Ignite at full range
  expect(loudness({ x: 2800, y: 0 }, me)).toBeCloseTo(0.5);
  expect(loudness({ x: 5000, y: 0 }, me)).toBe(0);
});
