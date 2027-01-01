import { parseStartLevel, parseSummoners } from '../net/protocol';
import { detectLanguage, isLang, type Lang } from './i18n';
import { GRAPHICS, type GraphicsChoice } from './graphics';
import { DEFAULT_TOUCH, parseTouch, type TouchSettings } from './touchLayout';
import { DEFAULT_KEYS, parseKeys, type KeyBindings } from './keys';
import { ABILITY_SLOTS, DEFAULT_SUMMONERS, PLAYABLE, START_LEVEL, WAYFINDER, type AbilitySlot, type StartLevel, type SummonerId, type SummonerSlot } from '../sim/defs';

/**
 * LoL's three cast modes:
 * - normal: press the key to show the indicator, left-click to cast (right-click or the key again cancels)
 * - quickIndicator: hold the key to aim, release to cast (right-click cancels)
 * - quick: cast at the cursor the moment the key goes down
 */
export type CastMode = 'normal' | 'quickIndicator' | 'quick';

export const CAST_MODES: { value: CastMode; label: string; hint: string }[] = [
  { value: 'quick', label: 'Quick cast', hint: 'Casts at the cursor on key press. No indicator.' },
  { value: 'quickIndicator', label: 'Quick cast with indicator', hint: 'Hold to aim, release to cast.' },
  { value: 'normal', label: 'Normal cast', hint: 'Press to aim, left-click to cast.' },
];

export interface Settings {
  /** UI language. */
  language: Lang;
  /** Used by every slot without an override. */
  castMode: CastMode;
  /** Per-key overrides; null means "use the default". */
  slotCastModes: Record<AbilitySlot, CastMode | null>;
  /** Which key does what in a match. */
  keys: KeyBindings;
  /** LoL's "Default Camera Mode": whether the camera starts locked to your champion. */
  cameraLocked: boolean;
  /** LoL's "Camera Lock Mode": offset toward the enemy side, or your champion dead center. */
  cameraLockMode: CameraLockMode;
  /** LoL's "Auto Attack": when idle, attack enemies that come into range. */
  autoAttack: boolean;
  /** LoL's "Attack Move on Cursor": A-click targets the enemy nearest the cursor first. */
  attackMoveOnCursor: boolean;
  /** Summoner spells on D and F, as last picked in champion select; always two different ones. */
  summoners: Record<SummonerSlot, SummonerId>;
  /** The champion the practice bot plays, as last picked in champion select. */
  practiceOpponent: string;
  /** The starting level last chosen against the bot. */
  practiceLevel: StartLevel;
  /** The starting level last chosen for "Create a room". */
  roomLevel: StartLevel;
  /** 0 (off) to 100. The battle track is quieter than the menu's at every setting. */
  musicVolume: number;
  /** The start page's mute button: silences both tracks and keeps the volume for later. */
  musicMuted: boolean;
  /** 0 (off) to 100: everything you hear but the music. */
  sfxVolume: number;
  graphics: GraphicsChoice;
  /** The controls on a touch screen. */
  touch: TouchSettings;
}

export type CameraLockMode = 'perSide' | 'fixed';

const STORAGE_KEY = '1v1me.settings';

export const DEFAULT_SETTINGS: Settings = {
  language: detectLanguage(),
  castMode: 'quick',
  slotCastModes: { Q: null, W: null, E: null, R: null },
  keys: { ...DEFAULT_KEYS },
  cameraLocked: false,
  cameraLockMode: 'perSide',
  autoAttack: true,
  attackMoveOnCursor: false,
  summoners: { ...DEFAULT_SUMMONERS },
  practiceOpponent: WAYFINDER.id,
  practiceLevel: START_LEVEL,
  roomLevel: START_LEVEL,
  musicVolume: 70,
  musicMuted: false,
  sfxVolume: 80,
  graphics: 'auto',
  touch: DEFAULT_TOUCH,
};

const isCastMode = (v: unknown): v is CastMode => CAST_MODES.some((m) => m.value === v);

export function castModeFor(settings: Settings, slot: AbilitySlot): CastMode {
  return settings.slotCastModes[slot] ?? settings.castMode;
}

/** The music volume to play at, 0–100: 0 while muted. */
export const heardMusicVolume = (settings: Settings): number => (settings.musicMuted ? 0 : settings.musicVolume);

/** The mute button. Turning music back on when its volume was dragged to 0 restores the default. */
export function toggleMusic(settings: Settings): void {
  settings.musicMuted = heardMusicVolume(settings) > 0;
  if (!settings.musicMuted && settings.musicVolume <= 0) settings.musicVolume = DEFAULT_SETTINGS.musicVolume;
}

/** Reads saved settings, falling back to defaults for anything missing or invalid. */
export function loadSettings(): Settings {
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    // Storage blocked or corrupt: play with defaults.
  }
  const saved = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Settings>;
  const slotCastModes = { ...DEFAULT_SETTINGS.slotCastModes };
  for (const slot of ABILITY_SLOTS) {
    const mode = saved.slotCastModes?.[slot];
    if (isCastMode(mode)) slotCastModes[slot] = mode;
  }
  const cameraLocked = typeof saved.cameraLocked === 'boolean' ? saved.cameraLocked : DEFAULT_SETTINGS.cameraLocked;
  const cameraLockMode = saved.cameraLockMode === 'fixed' || saved.cameraLockMode === 'perSide' ? saved.cameraLockMode : DEFAULT_SETTINGS.cameraLockMode;
  const flag = (key: 'autoAttack' | 'attackMoveOnCursor' | 'musicMuted') => (typeof saved[key] === 'boolean' ? saved[key] : DEFAULT_SETTINGS[key]);
  const volume = (key: 'musicVolume' | 'sfxVolume') => (typeof saved[key] === 'number' ? Math.min(100, Math.max(0, saved[key])) : DEFAULT_SETTINGS[key]);
  return {
    language: isLang(saved.language) ? saved.language : DEFAULT_SETTINGS.language,
    castMode: isCastMode(saved.castMode) ? saved.castMode : DEFAULT_SETTINGS.castMode,
    slotCastModes,
    keys: parseKeys(saved.keys),
    cameraLocked,
    cameraLockMode,
    autoAttack: flag('autoAttack'),
    attackMoveOnCursor: flag('attackMoveOnCursor'),
    summoners: parseSummoners(saved.summoners),
    practiceOpponent: PLAYABLE.some((c) => c.id === saved.practiceOpponent) ? saved.practiceOpponent! : DEFAULT_SETTINGS.practiceOpponent,
    practiceLevel: parseStartLevel(saved.practiceLevel),
    roomLevel: parseStartLevel(saved.roomLevel),
    musicVolume: volume('musicVolume'),
    musicMuted: flag('musicMuted'),
    sfxVolume: volume('sfxVolume'),
    graphics: GRAPHICS.find((g) => g === saved.graphics) ?? DEFAULT_SETTINGS.graphics,
    touch: parseTouch(saved.touch),
  };
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private mode or blocked storage: the settings still apply for this visit.
  }
}
