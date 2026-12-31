import type { AbilitySlot, SummonerSlot } from '../sim/defs';

/**
 * Everything a key can be set to do, in the order Settings lists it. The abilities and summoner
 * spells go by the key LoL gives them, whatever key they are on now.
 */
export const ACTIONS = ['Q', 'W', 'E', 'R', 'D', 'F', 'potion', 'ward', 'attackMove', 'stop', 'championsOnly', 'follow', 'cameraLock', 'scoreboard'] as const;
export type Action = (typeof ACTIONS)[number];

/** The physical key (`KeyboardEvent.code`) for each action; no two are the same. */
export type KeyBindings = Record<Action, string>;

/** LoL's keys. */
export const DEFAULT_KEYS: KeyBindings = {
  Q: 'KeyQ',
  W: 'KeyW',
  E: 'KeyE',
  R: 'KeyR',
  D: 'KeyD',
  F: 'KeyF',
  potion: 'Digit1',
  ward: 'Digit4',
  attackMove: 'KeyA',
  stop: 'KeyS',
  championsOnly: 'Backquote',
  follow: 'Space',
  cameraLock: 'KeyY',
  scoreboard: 'Tab',
};

/** How keys whose name isn't in their code are written on buttons and in the HUD. */
const NAMES: Record<string, string> = {
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  IntlBackslash: '<',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Space: 'Space',
  Tab: 'Tab',
  Enter: 'Enter',
  Backspace: 'Bksp',
  Insert: 'Ins',
  Delete: 'Del',
  Home: 'Home',
  End: 'End',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -',
  NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /',
  NumpadDecimal: 'Num .',
  NumpadEnter: 'Num Enter',
};

/**
 * Whether a key can be given to an action. Escape and the arrows keep their own jobs, Ctrl and Alt
 * level abilities up, and the browser keeps F5, F11 and F12 to itself.
 */
export const canBind = (code: string): boolean => /^(Key[A-Z]|(Digit|Numpad)\d|F([1-46-9]|10))$/.test(code) || code in NAMES;

export const keyLabel = (code: string): string => NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');

/** `keys` with `code` doing `action`. An action that was on that key takes the freed one: `swapped`. */
export function rebind(keys: KeyBindings, action: Action, code: string): { keys: KeyBindings; swapped: Action | null } {
  const swapped = ACTIONS.find((a) => a !== action && keys[a] === code) ?? null;
  const next = { ...keys, [action]: code };
  if (swapped) next[swapped] = keys[action];
  return { keys: next, swapped };
}

/**
 * What a key does. F1 also follows your champion, as in LoL, and a number on the numpad does what
 * the same number above the letters does, unless they are given something else.
 */
export function actionFor(keys: KeyBindings, code: string): Action | null {
  const on = (c: string) => ACTIONS.find((a) => keys[a] === c) ?? null;
  return on(code) ?? (code === 'F1' ? 'follow' : /^Numpad\d$/.test(code) ? on(code.replace('Numpad', 'Digit')) : null);
}

/** For an action newer than the saved bindings, when its default key was already taken. */
const SPARE_KEYS = ['Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'];

/**
 * Saved bindings, or the defaults if any of them is not allowed or on two actions. An action
 * they don't have (it is newer than they are) gets its default key, or a free one if that is taken.
 */
export function parseKeys(raw: unknown): KeyBindings {
  const saved: Partial<Record<Action, unknown>> = typeof raw === 'object' && raw !== null ? { ...raw } : {};
  for (const a of ACTIONS) {
    if (saved[a] !== undefined) continue;
    const taken = new Set(ACTIONS.map((other) => saved[other]));
    saved[a] = [DEFAULT_KEYS[a], ...SPARE_KEYS].find((code) => !taken.has(code));
  }
  const codes = ACTIONS.map((a) => saved[a]);
  const valid = codes.every((c) => typeof c === 'string' && canBind(c)) && new Set(codes).size === ACTIONS.length;
  return valid ? (Object.fromEntries(ACTIONS.map((a) => [a, saved[a]])) as KeyBindings) : { ...DEFAULT_KEYS };
}

export const isAbility = (action: Action | null): action is AbilitySlot => action === 'Q' || action === 'W' || action === 'E' || action === 'R';
export const isSummoner = (action: Action | null): action is SummonerSlot => action === 'D' || action === 'F';
