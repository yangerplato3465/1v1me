import { Graphics } from 'pixi.js';
import { t } from './i18n';
import { COLORS } from './theme';

/** Filled in and tilted: an upright outline this small looks like a missing letter. */
const TILT_DEG = 14;

/** Next to the name of someone playing by touch. Its size follows the text's. */
export const phoneIcon = (): string =>
  `<svg class="phone-icon" viewBox="0 0 16 20" width="0.96em" height="1.2em" role="img" aria-label="${t().hud.byTouch}" style="margin-left: 0.35em; vertical-align: -0.22em; fill: currentColor"><title>${t().hud.byTouch}</title><path transform="rotate(${TILT_DEG} 8 10)" fill-rule="evenodd" d="M5 1h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2zM4.6 3.6v10.8h6.8V3.6zM7 16h2v1.4H7z"/></svg>`;

/** The same over a champion's head, around its middle. */
export function phoneMark(): Graphics {
  const mark = new Graphics();
  mark.roundRect(-5.5, -9, 11, 18, 3).fill(0x000000);
  mark.roundRect(-4, -7.5, 8, 15, 2).fill(COLORS.text);
  mark.rect(-2.7, -5.3, 5.4, 8.6).fill(0x0b0b0b);
  mark.rect(-1, 4.8, 2, 1.2).fill(0x0b0b0b);
  mark.angle = TILT_DEG;
  return mark;
}
