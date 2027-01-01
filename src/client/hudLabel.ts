import { Text } from 'pixi.js';
import { COLORS, FONT, MONO } from './theme';

/** Outlined text, readable over anything. */
export function hudLabel(size: number, opts: { color?: number; bold?: boolean; mono?: boolean } = {}): Text {
  return new Text({
    text: '',
    style: {
      fontFamily: opts.mono ? MONO : FONT,
      fontSize: size,
      fill: opts.color ?? COLORS.text,
      fontWeight: opts.bold ? 'bold' : 'normal',
      stroke: { color: 0x000000, width: 3 },
      lineHeight: size * 1.45,
    },
  });
}
