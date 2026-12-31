// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { GameMenu } from './gameMenu';
import { DEFAULT_SETTINGS, loadSettings } from './settings';

function setup() {
  const settings = { ...DEFAULT_SETTINGS };
  let forfeits = 0;
  const menu = new GameMenu(settings, () => forfeits++);
  const seen: string[] = [];
  const onKey = (e: KeyboardEvent) => seen.push(e.code);
  window.addEventListener('keydown', onKey);
  const press = (code: string) => window.dispatchEvent(new KeyboardEvent('keydown', { code, cancelable: true }));
  const click = (label: string) => {
    const button = [...document.querySelectorAll<HTMLButtonElement>('#game-menu div:not([hidden]) > button')].find((b) => b.textContent === label);
    if (!button) throw new Error(`No "${label}" button showing`);
    button.click();
  };
  return { settings, menu, seen, press, click, forfeits: () => forfeits, done: () => window.removeEventListener('keydown', onKey) };
}

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('game menu', () => {
  it('keeps key presses from the game while open, and closes on Escape', () => {
    const { menu, seen, press, done } = setup();
    menu.show();
    expect(menu.open).toBe(true);
    press('KeyQ');
    press('Escape');
    expect(menu.open).toBe(false);
    expect(seen).toEqual([]);
    press('KeyQ');
    expect(seen).toEqual(['KeyQ']);
    done();
  });

  it('forfeits only after a second click, and starts over when reopened', () => {
    const { menu, click, forfeits, done } = setup();
    menu.show();
    click('Forfeit');
    expect(forfeits()).toBe(0);
    click('Keep playing');
    expect([menu.open, forfeits()]).toEqual([false, 0]);
    menu.show();
    click('Forfeit');
    click('Yes, forfeit');
    expect([menu.open, forfeits()]).toEqual([false, 1]);
    done();
  });

  it('mutes the music, remembers it, and never opens again after the match', () => {
    const { settings, menu, click, done } = setup();
    menu.show();
    click('Music: on');
    expect(settings.musicMuted).toBe(true);
    expect(loadSettings().musicMuted).toBe(true);
    click('Music: off');
    expect(loadSettings().musicMuted).toBe(false);
    menu.destroy();
    menu.show();
    expect(menu.open).toBe(false);
    done();
  });

  it('sets the sound effects volume and remembers it, off included', () => {
    const { settings, menu, done } = setup();
    menu.show();
    const slider = document.querySelector<HTMLInputElement>('#game-menu input[type=range]')!;
    expect(slider.valueAsNumber).toBe(DEFAULT_SETTINGS.sfxVolume);
    for (const value of [35, 0]) {
      slider.value = String(value);
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(new Event('change'));
      expect(settings.sfxVolume).toBe(value);
      expect(loadSettings().sfxVolume).toBe(value);
    }
    done();
  });
});
