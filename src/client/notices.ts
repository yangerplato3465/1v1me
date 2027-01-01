import { Container } from 'pixi.js';
import { VERSION } from '../net/version';
import { hudLabel } from './hudLabel';
import { t } from './i18n';
import { COLORS } from './theme';

export interface NoticeInfo {
  fps: number;
  tickRate: number;
  cameraLocked: boolean;
  /** Mode / connection line, e.g. "offline" or "online · room abc". */
  status: string;
  /** Big notice at the top of the screen, e.g. the room code while waiting for a friend. */
  banner: string | null;
}

/** The text over the match: the connection in a corner, and big notices at the top. */
export class Notices {
  readonly root = new Container();
  private readonly info = hudLabel(13, { mono: true, color: COLORS.muted });
  /** The banner's first line, big (the room code), and the rest under it. */
  private readonly banner = hudLabel(34, { bold: true, color: COLORS.gold });
  private readonly bannerNote = hudLabel(15, { color: COLORS.text });

  constructor() {
    this.banner.anchor.set(0.5, 0);
    this.bannerNote.anchor.set(0.5, 0);
    this.root.addChild(this.info, this.banner, this.bannerNote);
  }

  /**
   * `touch`: the touch HUD has its buttons top right and your health at the top, so the connection
   * goes top left, smaller, and the banner lower. `insetLeft` keeps it clear of a phone's notch.
   */
  update(screenW: number, info: NoticeInfo, touch: boolean, insetLeft = 0): void {
    const fps = Math.round(info.fps);
    this.info.text = touch ? `${info.status}\n${fps} fps · v${VERSION}` : `${info.status}\n${t().hud.info(fps, info.tickRate, info.cameraLocked)} · v${VERSION}`;
    this.info.anchor.set(touch ? 0 : 1, 0);
    this.info.scale.set(touch ? 0.75 : 1);
    this.info.alpha = touch ? 0.7 : 1;
    this.info.position.set(touch ? insetLeft + 12 : screenW - 16, touch ? 8 : 14);
    const top = touch ? 56 : 24;
    const [headline = '', ...rest] = (info.banner ?? '').split('\n');
    this.banner.text = headline;
    this.bannerNote.text = rest.join('\n');
    // Between the sticks' side and the row for learning abilities, which starts about there.
    this.banner.scale.set(1);
    this.banner.scale.set(touch ? Math.min(0.7, (screenW * 0.42) / this.banner.width) : 1);
    this.bannerNote.scale.set(touch ? 0.85 : 1);
    this.banner.position.set(screenW / 2, top);
    this.bannerNote.position.set(screenW / 2, top + (touch ? this.banner.height + 2 : 48));
  }
}
