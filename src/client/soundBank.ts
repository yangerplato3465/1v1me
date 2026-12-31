import { dist, type Vec } from '../sim/math';
import { audioOut, type AudioOut } from './audioOut';

/** Heard in full this close to your champion, fading to nothing at FAR. */
const NEAR = 1000;
const FAR = 2600;
/**
 * The same sound twice within these seconds is one. Online, prediction may report your attack
 * again a tick or two later, and coming back to a hidden tab delivers many events at once.
 * The fastest real repeat, Savage Rend's strikes, is 0.13 s apart.
 */
const MIN_GAP = 0.08;

/** How loud something at `pos` is to a listener, 0–1. */
export function loudness(pos: Vec, listener: Vec): number {
  return Math.min(1, Math.max(0, (FAR - dist(pos, listener)) / (FAR - NEAR)));
}

export interface PlayOptions {
  volume: number;
  /** Playback speed; the pitch goes with it, so below 1 is deeper and longer. */
  rate?: number;
  /** Fades out by this many seconds instead of playing to the end. */
  seconds?: number;
}

/** A sound that is playing. */
export interface Voice {
  fadeOut(seconds: number): void;
}

/** Recorded sounds from public/sfx, by file name. */
export class SoundBank {
  private readonly out: AudioOut | null = audioOut();
  private readonly sounds = new Map<string, AudioBuffer>();
  private readonly lastStart = new Map<string, number>();

  /** Fetches every sound up front, so the first one isn't late. The game plays on without any that fail. */
  constructor(ids: readonly string[]) {
    const ctx = this.out?.ctx;
    if (!ctx) return;
    for (const id of ids) {
      fetch(`${import.meta.env.BASE_URL}sfx/${id}.m4a`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((data) => ctx.decodeAudioData(data))
        .then((sound) => this.sounds.set(id, sound))
        .catch((err) => console.warn(`No sound for ${id}`, err));
    }
  }

  play(id: string, { volume, rate = 1, seconds }: PlayOptions): Voice | null {
    const sound = this.sounds.get(id);
    if (!this.out || !sound || volume <= 0) return null;
    const { ctx, master } = this.out;
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    if (now - (this.lastStart.get(id) ?? -Infinity) < MIN_GAP) return null;
    this.lastStart.set(id, now);

    const source = new AudioBufferSourceNode(ctx, { buffer: sound, playbackRate: rate });
    const gain = new GainNode(ctx, { gain: volume });
    source.connect(gain).connect(master);
    source.start();
    if (seconds !== undefined && seconds < sound.duration / rate) {
      gain.gain.setValueAtTime(volume, now + seconds * 0.5);
      gain.gain.linearRampToValueAtTime(0, now + seconds);
      source.stop(now + seconds);
    }
    return {
      fadeOut(over) {
        const at = ctx.currentTime;
        gain.gain.cancelScheduledValues(at);
        gain.gain.setTargetAtTime(0, at, over / 4);
        source.stop(at + over);
      },
    };
  }
}
