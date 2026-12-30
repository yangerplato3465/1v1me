/**
 * Background music: one looping track per scene, streamed from public/music. Both files are
 * mastered to the same loudness (-16 LUFS), so `level` alone says how loud a scene is.
 */
export type Scene = 'menu' | 'battle';

const TRACKS: Record<Scene, { file: string; level: number }> = {
  menu: { file: 'menu.m4a', level: 1 },
  // Well under the menu's (-8 dB): it sits behind the fight.
  battle: { file: 'battle.m4a', level: 0.4 },
};

/** Seconds to fade a scene's track out, and the next one in. */
const FADE_OUT = 1;
const FADE_IN = 2.5;

/** How loud a scene plays, 0–1, at a volume setting of 0–100. Squared, so the slider feels even to the ear. */
export function musicGain(scene: Scene, volume: number): number {
  return TRACKS[scene].level * (Math.min(100, Math.max(0, volume)) / 100) ** 2;
}

class Music {
  /** One element for every scene: browsers let it keep playing once a click has started it. */
  private el: HTMLAudioElement | null = null;
  private scene: Scene | null = null;
  private loaded: Scene | null = null;
  private volume = 0;
  /** 0 = faded out, 1 = faded in. */
  private fade = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  /** Switches to a scene's track, fading the current one out first. */
  play(scene: Scene): void {
    this.scene = scene;
    this.run();
  }

  /** The volume setting, 0–100. At 0 nothing plays or downloads. */
  setVolume(volume: number): void {
    this.volume = volume;
    this.run();
  }

  private run(): void {
    if (!this.scene) return;
    if (this.volume <= 0) {
      this.el?.pause();
      this.fade = 0;
      return;
    }
    if (!this.el) {
      this.el = new Audio();
      this.el.loop = true;
      // Until it plays, fetch only the file's header, not minutes of music nobody may hear.
      this.el.preload = 'metadata';
      // Browsers block sound until the first click or key press, so try again on each until it plays.
      for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => this.start(), true);
    }
    if (this.loaded === this.scene) this.start();
    this.apply();
    if (this.timer !== null) return;
    let last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      this.step((now - last) / 1000);
      last = now;
    }, 40);
  }

  private step(dt: number): void {
    const el = this.el!;
    if (this.loaded !== this.scene) {
      this.fade = this.loaded && !el.paused ? Math.max(0, this.fade - dt / FADE_OUT) : 0;
      if (this.fade === 0) {
        this.loaded = this.scene;
        el.src = `${import.meta.env.BASE_URL}music/${TRACKS[this.scene!].file}`;
        this.start();
      }
    } else if (!el.paused && el.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
      this.fade = Math.min(1, this.fade + dt / FADE_IN);
    }
    this.apply();
    if (this.volume <= 0 || (this.fade === 1 && this.loaded === this.scene)) {
      clearInterval(this.timer!);
      this.timer = null;
    }
  }

  private start(): void {
    if (this.volume > 0 && this.loaded && this.el?.paused) this.el.play().catch(() => {});
  }

  private apply(): void {
    if (this.el && this.loaded) this.el.volume = this.fade * musicGain(this.loaded, this.volume);
  }
}

export const music = new Music();
