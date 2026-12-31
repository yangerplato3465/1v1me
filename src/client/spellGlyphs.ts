import type { SummonerId } from '../sim/defs';

/** Line-art glyphs for the summoner spells (SVG paths, 24×24), shared by champion select and the HUD. */
export const SPELL_GLYPHS: Record<SummonerId, string> = {
  flash: 'M13 2 4 14h6l-1 8 9-12h-6z',
  ignite: 'M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-3 2-4 2-7 2 1 3 3 3 5 1-2 1-5 0-9z',
  exhaust: 'M4 6h12a3 3 0 1 1-3 3H4zm0 5h15a3 3 0 1 1-3 3H4zm0 5h9a3 3 0 1 1-3 3H4z',
  heal: 'M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z',
  barrier: 'M12 2 3 6v6c0 5 4 9 9 10 5-1 9-5 9-10V6z',
};
export const GLYPH_SIZE = 24;
