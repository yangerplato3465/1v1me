// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { KeyBinder } from './keyBinder';
import { ACTIONS, DEFAULT_KEYS, actionFor, canBind, keyLabel, parseKeys, rebind } from './keys';

describe('key bindings', () => {
  it('start as in LoL, each on a key of its own that is allowed', () => {
    expect(new Set(Object.values(DEFAULT_KEYS)).size).toBe(ACTIONS.length);
    for (const a of ACTIONS) {
      expect(canBind(DEFAULT_KEYS[a])).toBe(true);
      expect(actionFor(DEFAULT_KEYS, DEFAULT_KEYS[a])).toBe(a);
    }
    expect(ACTIONS.map((a) => keyLabel(DEFAULT_KEYS[a]))).toEqual(['Q', 'W', 'E', 'R', 'D', 'F', '1', '4', 'A', 'S', '`', 'Space', 'Y', 'Tab']);
  });

  it('swap when the key is taken, so nothing is left without one', () => {
    expect(rebind(DEFAULT_KEYS, 'Q', 'KeyT')).toEqual({ keys: { ...DEFAULT_KEYS, Q: 'KeyT' }, swapped: null });
    expect(rebind(DEFAULT_KEYS, 'Q', 'KeyA')).toEqual({ keys: { ...DEFAULT_KEYS, Q: 'KeyA', attackMove: 'KeyQ' }, swapped: 'attackMove' });
    expect(rebind(DEFAULT_KEYS, 'Q', 'KeyQ')).toEqual({ keys: DEFAULT_KEYS, swapped: null });
  });

  it('leave Escape, arrows, modifiers and browser keys alone', () => {
    for (const code of ['Escape', 'ArrowUp', 'ControlLeft', 'AltRight', 'ShiftLeft', 'MetaLeft', 'F5', 'F11', 'F12', 'CapsLock', '']) expect(canBind(code)).toBe(false);
    for (const code of ['KeyZ', 'Digit0', 'Numpad5', 'NumpadEnter', 'F1', 'F10', 'Slash', 'PageUp']) expect(canBind(code)).toBe(true);
  });

  it('give F1 and the numpad their second jobs only while they are free', () => {
    expect(actionFor(DEFAULT_KEYS, 'F1')).toBe('follow');
    expect(actionFor(DEFAULT_KEYS, 'Numpad1')).toBe('potion');
    expect(actionFor(DEFAULT_KEYS, 'Numpad2')).toBeNull();
    const keys = { ...DEFAULT_KEYS, stop: 'F1', Q: 'Numpad1' };
    expect([actionFor(keys, 'F1'), actionFor(keys, 'Numpad1'), actionFor(keys, 'Digit1')]).toEqual(['stop', 'Q', 'potion']);
  });

  it('are read back as saved, or as the defaults when they make no sense', () => {
    const mine = { ...DEFAULT_KEYS, Q: 'KeyT' };
    expect(parseKeys(JSON.parse(JSON.stringify(mine)))).toEqual(mine);
    for (const bad of [undefined, null, 'KeyQ', {}, { ...mine, Q: 'KeyW' }, { ...mine, Q: 'Escape' }, { ...mine, Q: 7 }]) expect(parseKeys(bad)).toEqual(DEFAULT_KEYS);
  });

  it('saved before an action existed keep everything, and give it its key or a free one', () => {
    const { ward: _, ...old } = { ...DEFAULT_KEYS, Q: 'KeyT' };
    expect(parseKeys(old)).toEqual({ ...DEFAULT_KEYS, Q: 'KeyT' });
    expect(parseKeys({ ...old, stop: 'Digit4', D: 'Digit2' })).toEqual({ ...DEFAULT_KEYS, Q: 'KeyT', stop: 'Digit4', D: 'Digit2', ward: 'Digit3' });
  });
});

describe('the Hotkeys settings', () => {
  let binder: KeyBinder;
  const button = (action: string) => document.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`)!;
  const note = () => document.querySelector('[role=status]')!.textContent;
  const press = (code: string) => {
    const e = new KeyboardEvent('keydown', { code, cancelable: true });
    window.dispatchEvent(e);
    return e;
  };
  beforeEach(() => {
    document.body.innerHTML = '<div id="hotkeys"></div>';
    binder = new KeyBinder(document.getElementById('hotkeys')!);
    binder.fill(DEFAULT_KEYS);
  });

  it('click, then press: the action gets the key, and a taken one swaps', () => {
    button('Q').click();
    expect(button('Q').textContent).toBe('Press a key');
    expect(press('KeyT').defaultPrevented).toBe(true);
    expect([button('Q').textContent, binder.value.Q]).toEqual(['T', 'KeyT']);
    expect(press('KeyG').defaultPrevented).toBe(false); // no longer waiting

    button('D').click();
    press('KeyT');
    expect([binder.value.D, binder.value.Q]).toEqual(['KeyT', 'KeyD']);
    expect(note()).toContain('Ability Q is now on D');
  });

  it('Escape, a click elsewhere or the same button leave it as it was; a reserved key keeps waiting', () => {
    button('stop').click();
    press('F5');
    expect(note()).toContain('can\'t be used');
    expect(button('stop').textContent).toBe('Press a key');
    press('Escape');
    button('stop').click();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    button('stop').click();
    button('stop').click();
    expect(button('stop').textContent).toBe('S');
    expect(press('KeyG').defaultPrevented).toBe(false);
    expect(binder.value).toEqual(DEFAULT_KEYS);
  });

  it('go back to the defaults with one button', () => {
    binder.fill({ ...DEFAULT_KEYS, Q: 'KeyT', stop: 'KeyG' });
    expect(button('Q').classList.contains('custom')).toBe(true);
    document.querySelector<HTMLButtonElement>('.reset-keys')!.click();
    expect(binder.value).toEqual(DEFAULT_KEYS);
    expect(button('Q').textContent).toBe('Q');
  });
});
