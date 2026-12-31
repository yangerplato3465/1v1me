import './gameMenu.css';
import { t } from './i18n';
import { setupMuteButton } from './muteButton';
import { saveSettings, type Settings } from './settings';
import { sfx } from './sfx';
import { setupSfxSlider } from './sfxSlider';

/**
 * The menu Escape opens during a match: music on or off, how loud the sounds are,
 * and giving up. A modal dialog, so
 * clicks can't reach the game behind it; keys are kept from it too. The match goes on.
 */
export class GameMenu {
  private readonly dialog = document.createElement('dialog');
  private readonly main = document.createElement('div');
  private readonly confirm = document.createElement('div');
  private readonly resume: HTMLButtonElement;
  private readonly keepPlaying: HTMLButtonElement;

  constructor(settings: Settings, onForfeit: () => void) {
    const text = t().gameMenu;
    this.dialog.id = 'game-menu';
    this.dialog.setAttribute('aria-label', text.title);

    this.resume = this.button(text.resume, () => this.close());
    const mute = this.button('', () => {});
    setupMuteButton(mute, settings);
    const forfeit = this.button(text.forfeit, () => this.ask(true));
    forfeit.className = 'danger';
    this.main.append(this.text('h2', text.title), this.text('p', text.note), this.resume, mute, this.sfxVolume(settings), forfeit);

    // Giving up takes a second click. "Keep playing" is where Forfeit was, so a double click is harmless.
    this.keepPlaying = this.button(text.keepPlaying, () => this.close());
    const yes = this.button(text.confirmForfeit, () => {
      this.close();
      onForfeit();
    });
    yes.className = 'danger';
    this.confirm.append(this.text('h2', text.forfeit), this.text('p', text.question), yes, this.keepPlaying);

    this.dialog.append(this.main, this.confirm);
    // A click beside the panel closes it.
    this.dialog.addEventListener('mousedown', (e) => {
      if (e.target === this.dialog) this.close();
    });
    this.dialog.addEventListener('contextmenu', (e) => e.preventDefault());
    document.body.append(this.dialog);
  }

  get open(): boolean {
    return this.dialog.open;
  }

  show(): void {
    if (this.open || !this.dialog.isConnected) return;
    this.dialog.showModal();
    this.ask(false);
    window.addEventListener('keydown', this.onKey, true);
  }

  close(): void {
    window.removeEventListener('keydown', this.onKey, true);
    if (this.open) this.dialog.close();
  }

  /** Takes it away for good: the match is over. */
  destroy(): void {
    this.close();
    this.dialog.remove();
  }

  /** Swaps between the menu and the "are you sure" question. */
  private ask(sure: boolean): void {
    this.main.hidden = sure;
    this.confirm.hidden = !sure;
    (sure ? this.keepPlaying : this.resume).focus();
  }

  /** Runs before the game's own key handlers, and keeps every key press from them. */
  private onKey = (e: KeyboardEvent) => {
    e.stopImmediatePropagation();
    if (e.code !== 'Escape') return;
    e.preventDefault();
    if (!e.repeat) this.close();
  };

  /** Changes what is heard at once, and is saved when let go. */
  private sfxVolume(settings: Settings): HTMLElement {
    const label = document.createElement('label');
    const slider = document.createElement('input');
    setupSfxSlider(slider);
    slider.value = String(settings.sfxVolume);
    slider.addEventListener('change', () => {
      settings.sfxVolume = slider.valueAsNumber;
      saveSettings(settings);
    });
    label.append(t().settings.sfxVolume, slider);
    return label;
  }

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('mouseenter', () => sfx.hover());
    button.addEventListener('click', onClick);
    return button;
  }

  private text(tag: 'h2' | 'p', content: string): HTMLElement {
    const el = document.createElement(tag);
    el.textContent = content;
    return el;
  }
}
