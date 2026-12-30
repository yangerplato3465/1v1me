import { t } from './i18n';
import { music } from './music';
import { heardMusicVolume, saveSettings, toggleMusic, type Settings } from './settings';

/**
 * Wires a button to mute both music tracks or bring them back, and remember it. Returns what
 * puts the button and the music in line with the settings after something else changed them.
 */
export function setupMuteButton(button: HTMLButtonElement, settings: Settings): () => void {
  const apply = () => {
    const off = heardMusicVolume(settings) <= 0;
    button.textContent = off ? t().menu.musicOff : t().menu.musicOn;
    button.classList.toggle('off', off);
    music.setVolume(heardMusicVolume(settings));
  };
  button.addEventListener('click', () => {
    toggleMusic(settings);
    saveSettings(settings);
    apply();
  });
  apply();
  return apply;
}
