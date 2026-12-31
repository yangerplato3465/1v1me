import type { AbilitySlot } from '../sim/defs';
import { recastOf, stormStacks, type Unit } from '../sim/world';

/**
 * Ability icons, drawn as 64×64 SVG scenes in each champion's colors. An ability whose key
 * does something else for a while (a second part, a charged-up version) has a second icon.
 */
interface IconSet {
  /** Background, center then edge. */
  bg: [string, string];
  /** Main shape gradient, light then dark, and the color of glows and trails. */
  main: [string, string];
  glow: string;
  icons: Record<AbilitySlot, string>;
  /** `bg` overrides the background, so the second icon reads as another skill at a glance. */
  second?: Partial<Record<AbilitySlot, { bg?: [string, string]; main?: [string, string]; glow?: string; body: string }>>;
}

// Shorthand used in the drawings: M = main gradient, G = glow color, `soft` = blurred copy behind.
const M = 'url(#m)';
const G = 'var(--g)';
const INK = '#0a0f16';
const shape = (d: string, extra = '') => `<path d="${d}" fill="${M}" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round" ${extra}/>`;
const line = (d: string, w = 3, color = G, extra = '') =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const soft = (body: string) => `<g filter="url(#blur)">${body}</g>`;
const glowing = (body: string) => soft(body) + body;
const dot = (x: number, y: number, r: number, fill = '#fff') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const ring = (x: number, y: number, r: number, w = 2.5, color = G, extra = '') =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${color}" stroke-width="${w}" ${extra}/>`;

/** A flame, 24 wide and 34 tall, standing on (0, 0). */
const FLAME = 'M0 0C-9 0-13-7-11-14C-10-19-6-20-6-26C-2-24 0-21 1-17C3-20 3-26 0-34C9-29 13-19 12-11C11-4 7 0 0 0Z';
const flame = (x: number, y: number, s: number, rot = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">${soft(`<path d="${FLAME}" fill="${G}"/>`)}<path d="${FLAME}" fill="#ff7a1f" stroke="${INK}" stroke-width="1.2"/><path d="${FLAME}" fill="#ffd23f" transform="translate(.5 -1) scale(.62)"/><path d="${FLAME}" fill="#fff6d0" transform="translate(.5 -1.5) scale(.3)"/></g>`;
/** A blade pointing up, 44 long, its guard at (0, 0). */
const sword = (x: number, y: number, rot: number, s = 1) =>
  `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">${shape('M-3 0L-3-34L2-43L3.5-34L3.5 0Z')}<path d="M.8-1V-37" stroke="#fff" stroke-width="1" opacity=".7"/><rect x="-7" y="-1" width="14" height="4" rx="1.5" fill="#c8963c" stroke="${INK}" stroke-width="1.2"/><rect x="-2" y="3" width="4.4" height="11" rx="1.5" fill="#3b2a22" stroke="${INK}" stroke-width="1.2"/></g>`;
/** A crescent opening to the right, 40 tall, centered on (0, 0). */
const crescent = (x: number, y: number, rot: number, s = 1) =>
  `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">${shape('M8-22C-14-18-14 18 8 22C-3 12-3-12 8-22Z')}</g>`;
/** A flying kick: a trouser leg from the lower left, the foot flat toward the upper right. */
const LEG = `<g transform="translate(47 23) rotate(-118) translate(-37 -42)">${shape('M25 4H37V26C44 28 55 31 56 38V42H24Z')}${line('M25 19H37M25 25H37', 2, '#f4ead6')}<path d="M20-24H44L40 13H22Z" fill="#7c2f1d" stroke="${INK}" stroke-width="1.5"/>${line('M22 9H40', 2.5, '#c8963c')}</g>`;
const FIST = 'M18 30C18 25 22 23 25 24C26 20 32 19 34 22C37 19 42 20 43 24C47 23 50 26 50 30L49 41C48 48 43 52 36 52H29C22 52 17 47 17 41Z';
const fistLines = line('M26 25V33M34.5 23V33M43 25V33M19 36C26 34 30 36 31 41', 1.8, INK);

const SETS: Record<string, IconSet> = {
  wayfinder: {
    bg: ['#1f5f9e', '#07162e'], main: ['#fff7cf', '#f2b84b'], glow: '#6fd8ff',
    icons: {
      Q:
        glowing(line('M7 57L36 28', 6)) + line('M6 44L22 28M20 58L36 42', 2.5) +
        shape('M58 6L50 34L42 27L20 48L16 44L37 22L30 14Z'),
      W:
        soft(dot(32, 32, 19, G)) + `<circle cx="32" cy="32" r="15" fill="${M}" stroke="${INK}" stroke-width="1.5"/>` +
        line('M32 21L40 32L32 43L24 32ZM32 27V37', 2.5, '#8a4b10') +
        `<ellipse cx="32" cy="32" rx="26" ry="9" fill="none" stroke="${G}" stroke-width="2.5" transform="rotate(-28 32 32)"/>` + dot(55, 20, 3.5) + dot(9, 44, 2.5),
      E:
        `<g opacity=".45">${line('M12 52C8 42 11 32 18 27', 3)}${ring(17, 45, 9, 2.5, G, 'stroke-dasharray="4 4"')}</g>` +
        glowing(line('M19 40C24 24 32 18 42 20', 4)) +
        shape('M45 5L49 17L61 21L49 26L45 40L40 26L28 21L40 17Z') + dot(45, 21, 3),
      R:
        glowing(line('M34 6C54 16 54 48 34 58', 7)) + shape('M34 4C62 14 62 50 34 60C48 46 48 18 34 4Z') +
        line('M6 20H30M3 32H36M6 44H30M14 12H24M14 52H24', 3),
    },
  },
  exiledblade: {
    bg: ['#3d6f86', '#0a1a26'], main: ['#ffffff', '#9fb8c8'], glow: '#aef0ff',
    icons: {
      Q: line('M6 38C16 30 20 40 32 30M20 60C30 54 32 60 44 46', 3) + sword(18, 46, 45, 1.08) + glowing(line('M50 8L58 6L56 14', 2.5)),
      W:
        soft(`<path d="M24 5C40 16 40 48 24 59H42C54 46 54 18 42 5Z" fill="${G}" opacity=".7"/>`) +
        `<path d="M24 5C40 16 40 48 24 59H42C54 46 54 18 42 5Z" fill="${M}" opacity=".9" stroke="${INK}" stroke-width="1.5"/>` +
        line('M34 14C42 22 42 42 34 50M42 13C48 24 48 40 42 51', 2.2, '#4f8298') + line('M5 22H20M3 32H24M5 42H20', 3),
      E:
        glowing(line('M5 50C22 52 44 40 58 12', 5)) + shape('M4 53C28 54 48 38 60 6C58 36 38 60 4 53Z') +
        line('M6 38H20M4 28H15M12 18H22', 2.8) + dot(59, 7, 2.5),
      R:
        `<g opacity=".8">${line('M50 32C50 44 40 51 30 50C19 49 13 40 15 31C17 22 26 17 34 20C41 23 43 31 39 36', 3)}</g>` +
        soft(line('M8 12L56 52M56 12L8 52M32 4V60', 5)) +
        shape('M6 10L33 30L58 54L31 35Z') + shape('M58 10L35 34L6 54L30 30Z') + shape('M32 2L35.5 32L32 62L28.5 32Z'),
    },
    second: {
      Q: {
        bg: ['#7fa9b8', '#12303f'], glow: '#ffffff',
        body:
          soft(`<path d="M8 10H56L36 60H30Z" fill="${G}" opacity=".6"/>`) +
          line('M8 12C16 20 48 20 56 12C48 5 16 5 8 12', 4.5, M) + line('M14 24C22 31 44 30 50 23', 4.5, M) + line('M19 35C26 41 40 40 45 34', 4.5, M) +
          line('M25 46C29 50 37 49 40 44', 4, M) + line('M30 55C32 58 35 57 36 54', 3.5, M),
      },
    },
  },
  ascendant: {
    bg: ['#4b3fa8', '#0c0a2a'], main: ['#ffffff', '#7fb4ff'], glow: '#7c9bff',
    icons: {
      Q:
        soft('<path d="M4 60L60 4" stroke="var(--g)" stroke-width="16"/>') + `<path d="M4 60L60 4" stroke="${G}" stroke-width="11" opacity=".75"/><path d="M4 60L60 4" stroke="#fff" stroke-width="5"/>` +
        line('M10 38L20 34L18 26L30 20M34 46L44 42L43 33L54 28', 2.5, '#cfe0ff'),
      W:
        soft(dot(32, 32, 20, G)) + shape('M4 32C14 16 50 16 60 32C50 48 14 48 4 32Z') + `<circle cx="32" cy="32" r="10.5" fill="#3a2f9c" stroke="${INK}" stroke-width="1.5"/>` +
        `<path d="M32 23L35 32L32 41L29 32Z" fill="#fff"/>` + line('M32 4V11M12 9L16 16M52 9L48 16M32 60V53M12 55L16 48M52 55L48 48', 3),
      E:
        soft(dot(34, 30, 20, G)) + `<circle cx="34" cy="30" r="15" fill="${M}" stroke="${INK}" stroke-width="1.5"/>` +
        `<path d="M37 18L27 32H34L31 43L42 28H35Z" fill="#3a2f9c"/>` + line('M20 42L13 46L14 52L5 58M48 18L53 15L52 10L59 5M50 38L57 41L56 47', 2.8, '#dfe8ff'),
      R:
        `<ellipse cx="32" cy="52" rx="25" ry="8" fill="${G}" opacity=".3"/><ellipse cx="32" cy="52" rx="25" ry="8" fill="none" stroke="${G}" stroke-width="2.5"/>` +
        glowing(line('M46 4L34 34M25 3L17 24M60 14L50 34', 5)) + dot(32, 40, 8, G) + dot(32, 40, 5) + dot(16, 28, 5, G) + dot(16, 28, 3) + dot(49, 38, 5, G) + dot(49, 38, 3),
    },
  },
  veiledfist: {
    bg: ['#a3612a', '#26110a'], main: ['#ffe2bd', '#c98a55'], glow: '#ffcf5a',
    icons: {
      // A fist throwing rings of sound.
      Q: `<g transform="translate(-13 -3)">${shape(FIST)}${fistLines}</g>` + glowing(line('M41 20C46 28 46 38 41 46', 4) + line('M48 14C56 26 56 41 48 52', 4)) + line('M55 8C66 24 66 43 55 58', 3.5),
      // A shield rising.
      W:
        soft(`<path d="M32 6L53 13V31C53 45 43 54 32 59C21 54 11 45 11 31V13Z" fill="${G}"/>`) + shape('M32 6L53 13V31C53 45 43 54 32 59C21 54 11 45 11 31V13Z') +
        `<path d="M32 12L48 17V31C48 41 41 48 32 52Z" fill="#8a4f22" opacity=".35"/>` + line('M21 34L32 23L43 34M21 45L32 34L43 45', 4.5, '#7a3f14'),
      // A foot coming down on cracking ground.
      E:
        shape('M24 4H38V26C44 29 54 31 55 39V42H23Z') + line('M24 14H38M24 21H38', 2, '#7a3f14') +
        glowing(line('M5 47H59', 3.5)) + line('M32 47L27 54L31 61M18 47L12 56M46 47L52 56', 3) + line('M8 38L14 41M6 29L15 35', 2.5),
      // A flying kick with a serpent of fire around it.
      R:
        glowing(line('M30 60C48 62 60 52 60 38M4 34C2 18 12 7 26 8', 5)) +
        `<path d="M22 2L36 3L43 10L34 11L42 16L28 18L20 13Z" fill="#ffb02e" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/><path d="M22 2L16-1M26 2L22-3" stroke="#ffb02e" stroke-width="2.5"/>` + dot(30, 7, 1.6, INK) +
        `<g transform="translate(3 9) scale(.9)">${LEG}</g>`,
    },
    second: {
      // Kick to the mark.
      Q: {
        bg: ['#d99a2b', '#3d1a06'], glow: '#fff0b0',
        body: line('M5 14H24M4 23H18M4 32H12', 3) + soft(ring(47, 20, 14, 4)) + ring(47, 20, 14, 3) + line('M47 1V9M47 31V39M28 20H36M58 20H63', 3) + `<g transform="translate(-3 9) scale(.88)">${LEG}</g>`,
      },
      // Lifesteal: an iron fist in blood red.
      W: {
        bg: ['#b3202c', '#2a0509'], main: ['#f2f4f7', '#8d97a5'], glow: '#ff7078',
        body:
          soft(`<path d="${FIST}" fill="${G}"/>`) + `<g transform="translate(-2 3)">${shape(FIST)}${fistLines}</g>` +
          `<path d="M50 4C56 12 59 16 59 21A8.5 8.5 0 0 1 42 21C42 16 45 12 50 4Z" fill="#ff3b48" stroke="${INK}" stroke-width="1.5"/><path d="M47 21A4 4 0 0 0 51 25" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>` + line('M8 26V14M4 18L8 13L12 18', 3),
      },
      // A shackled ankle.
      E: {
        bg: ['#3b6f9c', '#081626'], glow: '#a8e2ff',
        body:
          shape('M27 3H42V28C48 31 58 33 59 41V45H26Z') + `<rect x="23" y="15" width="23" height="10" rx="3" fill="#59636f" stroke="${INK}" stroke-width="1.5"/>` + line('M27 18H42', 1.8, '#b9c6d3') +
          `<g fill="none" stroke="#8c98a6" stroke-width="3.5"><ellipse cx="18" cy="28" rx="6" ry="4" transform="rotate(-50 18 28)"/><ellipse cx="11" cy="38" rx="6" ry="4" transform="rotate(-70 11 38)"/><ellipse cx="11" cy="49" rx="6" ry="4" transform="rotate(75 11 49)"/></g>` +
          glowing(line('M26 54H56M36 61H50', 3)),
      },
    },
  },
  crescentmaw: {
    bg: ['#2f6b3d', '#08170d'], main: ['#ffffff', '#b9a068'], glow: '#ff5a3c',
    icons: {
      Q: glowing(ring(32, 32, 25, 4.5, G, 'stroke-dasharray="52 26.5" stroke-dashoffset="10"')) + crescent(24, 24, 45, 0.9) + crescent(40, 40, 225, 0.9) + dot(32, 32, 4, '#c8963c'),
      W: glowing(line('M14 8C20 24 18 42 8 58M32 5C39 24 36 44 25 60M50 8C57 24 54 42 43 58', 5)) + shape('M13 5C24 24 21 44 6 60C14 42 15 24 13 5Z') + shape('M31 2C43 24 40 46 23 62C32 44 34 24 31 2Z') + shape('M49 5C61 24 58 44 41 60C50 42 51 24 49 5Z'),
      E: glowing(line('M5 48L30 36', 6)) + line('M4 34L22 26M14 60L32 50', 3) + crescent(42, 22, 145, 1.35),
      // Jaws.
      R:
        soft('<path d="M6 22H58V44H6Z" fill="var(--g)"/>') + `<path d="M4 6C20-1 44-1 60 6V24H4Z" fill="#3f8a4e" stroke="${INK}" stroke-width="1.5"/><path d="M4 58C20 65 44 65 60 58V42H4Z" fill="#357442" stroke="${INK}" stroke-width="1.5"/>` +
        shape('M5 23H59L54 35L48 24L42 37L35 24L29 37L22 24L16 36L10 24Z') + shape('M5 43H59L52 32L46 42L39 30L32 42L25 30L19 42L12 32Z') +
        `<path d="M12 12L24 16L14 19ZM52 12L40 16L50 19Z" fill="#ffd23f" stroke="${INK}" stroke-width="1.2"/>`,
    },
    second: {
      E: {
        bg: ['#a5301d', '#230605'],
        body: glowing(line('M10 54L54 10M10 10L54 54', 6)) + shape('M5 59C24 46 46 24 60 4C52 28 30 50 5 59Z') + shape('M4 5C26 16 48 38 59 60C36 50 14 30 4 5Z') + dot(32, 31, 4),
      },
    },
  },
  emberwarden: {
    bg: ['#5a3b86', '#130a22'], main: ['#e9d3a8', '#8a5a2e'], glow: '#ff8a2b',
    icons: {
      Q: line('M6 56C8 28 22 10 40 14', 4, G, 'stroke-dasharray="7 6"') + `<ellipse cx="46" cy="55" rx="15" ry="4.5" fill="${G}" opacity=".5"/>` + flame(46, 52, 1.12, 14),
      W: shape('M8 60L4 56L34 26L38 30Z') + `<path d="M29 24L40 35L46 29L35 18Z" fill="#59636f" stroke="${INK}" stroke-width="1.5"/>` + flame(40, 26, 0.95, 40) + line('M14 20L20 24M20 10L25 17M46 46L52 50', 2.8),
      E: glowing(ring(32, 32, 24, 4.5, G, 'stroke-dasharray="60 15.4" stroke-dashoffset="-8"')) + shape('M13 54L10 51L51 10L54 13Z') + flame(51, 15, 0.42, 45) + flame(13, 50, 0.42, 225) + dot(32, 32, 4.5, '#c8963c'),
      R: soft(dot(32, 38, 22, G)) + flame(32, 60, 1.62) + `<path d="M20 43L29 46L22 50ZM45 43L36 46L43 50Z" fill="#5a1606"/>`,
    },
    second: {
      E: {
        bg: ['#e0701c', '#3a0f04'], glow: '#ffe27a',
        body:
          soft(dot(32, 32, 20, G)) + shape('M32 2L38 20L54 9L45 26L62 32L45 38L54 55L38 45L32 62L26 45L10 55L19 38L2 32L19 26L10 9L26 20Z') +
          `<circle cx="32" cy="32" r="8" fill="#fff6d0" stroke="${INK}" stroke-width="1.5"/>`,
      },
    },
  },
};

const wrap = (bg: [string, string], main: [string, string], glow: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="128" height="128" style="--g:${glow}"><defs>` +
  `<radialGradient id="b" cx=".5" cy=".42" r=".75"><stop stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/></radialGradient>` +
  `<linearGradient id="m" x1="0" y1="0" x2=".6" y2="1"><stop stop-color="${main[0]}"/><stop offset="1" stop-color="${main[1]}"/></linearGradient>` +
  `<filter id="blur" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.2"/></filter></defs>` +
  `<rect width="64" height="64" fill="url(#b)"/>${body}</svg>`;

/** `second`: the icon while the key does something else; the ordinary one if it has no other. */
export function abilityIcon(champ: string, slot: AbilitySlot, second = false): string | null {
  const set = SETS[champ];
  if (!set) return null;
  const alt = second ? set.second?.[slot] : undefined;
  return alt ? wrap(alt.bg ?? set.bg, alt.main ?? set.main, alt.glow ?? set.glow, alt.body) : wrap(set.bg, set.main, set.glow, set.icons[slot]);
}

export const POTION_ICON = wrap(
  ['#5b2230', '#16070c'], ['#ff8a8a', '#c3142b'], '#ff4d5e',
  soft(dot(32, 41, 17, G)) + `<path d="M26 8H38V23C48 27 52 34 52 42A20 18 0 0 1 12 42C12 34 16 27 26 23Z" fill="#cfe3ea" opacity=".35" stroke="${INK}" stroke-width="1.5"/>` +
    shape('M16 37C24 33 38 41 48 36C50 47 44 57 32 57C20 57 14 48 16 37Z') + `<rect x="24" y="4" width="16" height="8" rx="2" fill="#a8743c" stroke="${INK}" stroke-width="1.5"/>` +
    line('M20 35C21 31 23 29 26 27', 2.5, '#fff', 'opacity=".8"') + dot(27, 47, 2.4, '#ffd0d0') + dot(36, 50, 1.8, '#ffd0d0') + dot(38, 44, 1.5, '#ffd0d0'),
);

export const WARD_ICON = wrap(
  ['#566a2c', '#10170a'], ['#fff0b8', '#c98f2e'], '#ffe27a',
  soft(dot(32, 21, 15, G)) + `<path d="M27 38H37L39 58H25Z" fill="#7a5230" stroke="${INK}" stroke-width="1.5"/><path d="M20 56H44L47 61H17Z" fill="#8f948a" stroke="${INK}" stroke-width="1.5"/>` +
    shape('M32 44C14 42 8 24 15 7C17 22 22 32 32 34C42 32 47 22 49 7C56 24 50 42 32 44Z') +
    shape('M32 6L41 20L32 34L23 20Z') + `<path d="M32 11L37 20L32 29L27 20Z" fill="#4fc3ff" stroke="${INK}" stroke-width="1"/>` + dot(30, 17, 2) + line('M27 49H37', 2.5, '#d9ae55'),
);

/**
 * Whether this key shows its second icon now: its second part is open, or Gale Thrust has
 * gathered its whirlwind.
 */
export function showsSecond(u: Unit, slot: AbilitySlot): boolean {
  if (u.def.abilities[slot]?.kind === 'steelTempest') return stormStacks(u) >= 2;
  return !!recastOf(u, slot);
}
