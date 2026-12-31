import { expect, it } from 'vitest';
import { sfxGain } from './audioOut';
import { DEFAULT_SETTINGS } from './settings';

it('sound effects are silent at 0, as mixed at the default, and rise with the setting', () => {
  expect(sfxGain(0)).toBe(0);
  expect(sfxGain(DEFAULT_SETTINGS.sfxVolume)).toBe(1);
  expect(sfxGain(250)).toBe(sfxGain(100));
  for (let v = 5; v <= 100; v += 5) expect(sfxGain(v)).toBeGreaterThan(sfxGain(v - 5));
});
