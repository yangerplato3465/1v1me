import { audioOut, type AudioOut } from './audioOut';

/**
 * Small synthesized interface sounds for champion select, in the spirit of LoL's client
 * (no audio files): a chime when the match is found, a metallic "shing" on lock-in, a soft
 * click on hover and a tick for the last seconds.
 */

function audio(): AudioOut | null {
  try {
    const out = audioOut();
    if (out?.ctx.state === 'suspended') void out.ctx.resume();
    return out;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, length: number, volume: number, type: OscillatorType = 'sine'): void {
  const out = audio();
  if (!out) return;
  const { ctx: a, master } = out;
  const t0 = a.currentTime + start;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
  osc.connect(gain).connect(master);
  osc.start(t0);
  osc.stop(t0 + length + 0.05);
}

function noise(start: number, length: number, volume: number, from: number, to: number): void {
  const out = audio();
  if (!out) return;
  const { ctx: a, master } = out;
  const t0 = a.currentTime + start;
  const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * length), a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  src.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(from, t0);
  filter.frequency.exponentialRampToValueAtTime(to, t0 + length);
  const gain = a.createGain();
  gain.gain.setValueAtTime(volume, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
  src.connect(filter).connect(gain).connect(master);
  src.start(t0);
}

export const sfx = {
  matchFound(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.09, 0.9, 0.08, 'triangle'));
  },
  hover(): void {
    tone(1800, 0, 0.05, 0.02, 'square');
  },
  select(): void {
    tone(880, 0, 0.12, 0.05, 'triangle');
    tone(1320, 0.03, 0.12, 0.03, 'triangle');
  },
  lockIn(): void {
    noise(0, 0.5, 0.25, 600, 6000);
    [1567.98, 2093, 3135.96].forEach((f, i) => tone(f, 0.02 + i * 0.015, 1.1, 0.05, 'sine'));
    tone(196, 0, 0.5, 0.12, 'triangle');
  },
  tick(): void {
    tone(1250, 0, 0.06, 0.04, 'square');
  },
};
