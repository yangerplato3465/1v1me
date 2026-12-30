import { describe, expect, it } from 'vitest';
import { musicGain } from './music';
import { DEFAULT_SETTINGS, heardMusicVolume, toggleMusic } from './settings';

describe('music volume', () => {
  it('keeps the battle track at least 6 dB under the menu track at every setting', () => {
    for (let v = 5; v <= 100; v += 5) expect(musicGain('battle', v)).toBeLessThanOrEqual(musicGain('menu', v) / 2);
  });

  it('is silent at 0, never above full, and rises with the setting', () => {
    expect(musicGain('menu', 0)).toBe(0);
    expect(musicGain('menu', 250)).toBe(1);
    for (let v = 5; v <= 100; v += 5) expect(musicGain('battle', v)).toBeGreaterThan(musicGain('battle', v - 5));
  });
});

describe('mute button', () => {
  it('silences the music and brings back the same volume', () => {
    const s = { ...DEFAULT_SETTINGS, musicVolume: 35 };
    toggleMusic(s);
    expect(heardMusicVolume(s)).toBe(0);
    toggleMusic(s);
    expect(heardMusicVolume(s)).toBe(35);
  });

  it('turns music back on even when the slider was left at 0', () => {
    const s = { ...DEFAULT_SETTINGS, musicVolume: 0 };
    toggleMusic(s);
    expect(heardMusicVolume(s)).toBe(DEFAULT_SETTINGS.musicVolume);
  });
});
