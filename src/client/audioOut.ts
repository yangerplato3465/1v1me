import { DEFAULT_SETTINGS } from './settings';

/** Where every sound but the music comes out: one audio context, behind the "Sound effects volume" setting. */
export interface AudioOut {
  ctx: AudioContext;
  /** Connect sounds to this, not to the context's own output. */
  master: GainNode;
}

let out: AudioOut | null = null;
let volume = DEFAULT_SETTINGS.sfxVolume;

/** How loud a volume setting of 0–100 is; 1 at the default. Squared, so the slider feels even to the ear. */
export function sfxGain(setting: number): number {
  return (Math.min(100, Math.max(0, setting)) / DEFAULT_SETTINGS.sfxVolume) ** 2;
}

/** The output, opened on first use; null where there is no sound. */
export function audioOut(): AudioOut | null {
  if (typeof AudioContext === 'undefined') return null;
  if (!out) {
    const ctx = new AudioContext();
    const master = new GainNode(ctx, { gain: sfxGain(volume) });
    master.connect(ctx.destination);
    out = { ctx, master };
  }
  return out;
}

/** Applies a volume setting, 0–100, also to what is playing already. */
export function setSfxVolume(setting: number): void {
  volume = setting;
  // A short glide: a jump would click.
  out?.master.gain.setTargetAtTime(sfxGain(setting), out.ctx.currentTime, 0.02);
}
