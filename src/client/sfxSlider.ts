import { setSfxVolume } from './audioOut';
import { SoundBank } from './soundBank';

const SAMPLE = 'combat/slash';

/** Makes a slider set the sound effects volume as it moves, with a sword cut to judge it by when let go. */
export function setupSfxSlider(slider: HTMLInputElement): void {
  Object.assign(slider, { type: 'range', min: '0', max: '100', step: '5' });
  let bank: SoundBank | null = null;
  const load = () => (bank ??= new SoundBank([SAMPLE]));
  slider.addEventListener('focus', load);
  slider.addEventListener('input', () => {
    load();
    setSfxVolume(slider.valueAsNumber);
  });
  slider.addEventListener('change', () => load().play(SAMPLE, { volume: 0.45 }));
}
