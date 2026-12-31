/**
 * The mouse cursors of a match, drawn here and told apart the way LoL does: an arrowhead whose
 * gem shows what is under it, a sword over an enemy, a round sight while aiming.
 */
export type CursorKind =
  | 'normal'
  /** Over someone on your side. */
  | 'ally'
  /** The "target champions only" key is held. */
  | 'championsOnly'
  /** Over an enemy a click would attack. */
  | 'enemy'
  /** The same with the "target champions only" key held. */
  | 'enemyChampion'
  /** Aiming an ability or an attack-move. */
  | 'aim'
  | 'aimEnemy';

/**
 * CSS pixels. Browsers put the plain arrow back for a cursor over 32 pixels wherever it would
 * stick out of the window, which is where the mouse goes to pan the camera.
 */
const SIZE = 32;

const INK = '#0a0d14';
const OUTLINE = `stroke="${INK}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"`;

/** A swept arrowhead in two facets, pale gold, with a kite-shaped gem. */
const arrow = (gem: string, shine: string): string => `
  <path d="M5 4 58 33 36 39 27 60Z" fill="${INK}" ${OUTLINE}/>
  <path d="M5 4 36 39 27 60Z" fill="#f6ecd2"/><path d="M5 4 58 33 36 39Z" fill="#c3a56b"/>
  <path d="M5 4 27 60 29.500 54 10 12Z" fill="#fffaf0"/><path d="M5 4 58 33 51 35 13 12Z" fill="#8f7440"/>
  <path d="M14 14 45 32 34 36.500 28 48Z" fill="${gem}" stroke="${INK}" stroke-width="2.500" stroke-linejoin="round"/>
  <path d="M17 18.500 32 35.500 28 44Z" fill="${shine}"/>`;

/** A broad sword, point first, with a gold winged guard. */
const sword = (light: string, dark: string, gem: string): string => `
  <path d="M4 4 19 9 41 31 31 41 9 19Z" fill="${INK}" ${OUTLINE}/>
  <path d="M40 40 54 54" stroke="${INK}" stroke-width="13" stroke-linecap="round"/>
  <path d="M50 24Q45 32 38 38 32 45 24 50" fill="none" stroke="${INK}" stroke-width="13" stroke-linecap="round"/>
  <path d="M4 4 36 36 31 41 9 19Z" fill="${light}"/><path d="M4 4 19 9 41 31 36 36Z" fill="${dark}"/>
  <path d="M40 40 53 53" stroke="#5a4a35" stroke-width="6" stroke-linecap="round"/>
  <path d="M50 24Q45 32 38 38 32 45 24 50" fill="none" stroke="#c89b3c" stroke-width="6.500" stroke-linecap="round"/>
  <path d="M49 24Q44 31 37 37" fill="none" stroke="#f6dc95" stroke-width="2.500" stroke-linecap="round"/>
  <circle cx="55" cy="55" r="5" fill="${gem}" stroke="${INK}" stroke-width="3"/>`;

/** A ring in four arcs, with ticks pointing at the exact spot. */
const sight = (mark: string, ring: string | null): string => {
  const arcs = [0, 90, 180, 270].map((a) => `<path d="M38 13.500A19.500 19.500 0 0 1 50.500 26" transform="rotate(${a} 32 32)"/>`).join('');
  const ticks = [0, 90, 180, 270].map((a) => `<path d="M32 9V20" transform="rotate(${a} 32 32)"/>`).join('');
  const both = (width: number, color: string) => `<g fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round">${arcs}${ticks}</g>`;
  return `${ring ? `<circle cx="32" cy="32" r="27.500" fill="none" stroke="${INK}" stroke-width="8.500"/><circle cx="32" cy="32" r="27.500" fill="none" stroke="${ring}" stroke-width="4.500"/>` : ''}
  ${both(9, INK)}${both(4, '#f6ecd2')}
  <path d="M32 27 37 32 32 37 27 32Z" fill="${mark}" stroke="${INK}" stroke-width="3" stroke-linejoin="round" paint-order="stroke"/>`;
};

/** A little red sight in the corner the sword leaves free. */
const BADGE = `<g fill="none" stroke-linecap="round"><g stroke="${INK}" stroke-width="7.500"><circle cx="49" cy="14" r="8"/><path d="M49 3V9M49 19V25M38 14H44M54 14H60"/></g>
  <g stroke="#ff3b3b" stroke-width="3"><circle cx="49" cy="14" r="8"/><path d="M49 3V9M49 19V25M38 14H44M54 14H60"/></g></g>`;

const ART: Record<CursorKind, string> = {
  normal: arrow('#1b2a41', '#4a6285'),
  ally: arrow('#1187e0', '#7fd0ff'),
  championsOnly: arrow('#d3202b', '#ff8a80'),
  enemy: sword('#ffb3a8', '#dc2f36', '#ff4d4d'),
  enemyChampion: sword('#ffffff', '#aab4c0', '#ff4d4d') + BADGE,
  aim: sight('#f6ecd2', null),
  aimEnemy: sight('#ff5a4d', '#f0392f'),
};
/** Where the click lands: the tip of the arrow and the sword, the middle of the sight. */
const hotspot = (kind: CursorKind): number => (kind === 'aim' || kind === 'aimEnemy' ? SIZE / 2 : 2);

export const cursorSvg = (kind: CursorKind): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 64 64">${ART[kind].replace(/\s*\n\s*/g, '')}</svg>`;

const css = new Map<CursorKind, string>();
/** The CSS `cursor` value, with the browser's own as a fallback. */
export function cursorCss(kind: CursorKind): string {
  let value = css.get(kind);
  if (!value) {
    const at = hotspot(kind);
    value = `url("data:image/svg+xml,${encodeURIComponent(cursorSvg(kind))}") ${at} ${at}, ${at > 2 ? 'crosshair' : 'default'}`;
    css.set(kind, value);
  }
  return value;
}

/** The arrowhead over everything that floats above the match too: the item pick, the menu, the end screen. */
export function showMatchCursor(): void {
  const style = document.createElement('style');
  style.textContent = `body, body *:not(canvas) { cursor: ${cursorCss('normal')} !important; }`;
  document.head.append(style);
}
