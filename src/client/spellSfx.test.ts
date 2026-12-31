import { expect, it } from 'vitest';
import { CastFilter } from './spellSfx';

it('summoner spell sounds play once per cast, though prediction and server both report your own', () => {
  const casts = new CastFilter();
  expect(casts.isNew(1, 'flash', 10)).toBe(true);
  expect(casts.isNew(1, 'flash', 10.2)).toBe(false);
  expect(casts.isNew(2, 'flash', 10.2)).toBe(true); // the enemy's own Flash
  expect(casts.isNew(1, 'ignite', 10.2)).toBe(true);
  expect(casts.isNew(1, 'flash', 310)).toBe(true);
});
