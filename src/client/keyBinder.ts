import { t } from './i18n';
import { ACTIONS, DEFAULT_KEYS, canBind, keyLabel, rebind, type Action, type KeyBindings } from './keys';

/**
 * The Hotkeys part of Settings: a button per action with its key on it. Click one, then press the
 * key it should have; Escape or a click elsewhere leaves it as it was. A key that is taken swaps.
 */
export class KeyBinder {
  private keys: KeyBindings = { ...DEFAULT_KEYS };
  private readonly buttons = {} as Record<Action, HTMLButtonElement>;
  private readonly note = document.createElement('p');
  private waiting: Action | null = null;

  constructor(root: HTMLElement) {
    const text = t().keys;
    const grid = document.createElement('div');
    grid.className = 'keys';
    for (const action of ACTIONS) {
      const row = document.createElement('div');
      const name = document.createElement('span');
      name.textContent = text.actions[action];
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.action = action;
      button.addEventListener('click', () => this.wait(this.waiting === action ? null : action));
      this.buttons[action] = button;
      row.append(name, button);
      grid.append(row);
    }
    this.note.className = 'hint';
    this.note.setAttribute('role', 'status');
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'reset-keys';
    reset.textContent = text.reset;
    reset.addEventListener('click', () => {
      this.wait(null);
      this.fill(DEFAULT_KEYS);
    });
    root.append(grid, this.note, reset);
  }

  /** The keys as set here; the game gets them once Settings is saved. */
  get value(): KeyBindings {
    return { ...this.keys };
  }

  /** Shows these keys, and forgets what was being changed. */
  fill(keys: KeyBindings): void {
    this.keys = { ...keys };
    this.wait(null);
  }

  private draw(changed: readonly (Action | null)[] = []): void {
    for (const action of ACTIONS) {
      const button = this.buttons[action];
      const waiting = this.waiting === action;
      const key = waiting ? t().keys.press : keyLabel(this.keys[action]);
      button.textContent = key;
      button.setAttribute('aria-label', `${t().keys.actions[action]}: ${key}`);
      button.classList.toggle('waiting', waiting);
      button.classList.toggle('custom', this.keys[action] !== DEFAULT_KEYS[action]);
      button.classList.toggle('changed', changed.includes(action));
    }
  }

  /** Waits for the next key press for `action`, or stops waiting. */
  private wait(action: Action | null): void {
    this.waiting = action;
    this.note.textContent = t().keys.hint;
    this.draw();
    const toggle = action ? window.addEventListener : window.removeEventListener;
    toggle.call(window, 'keydown', this.onKey as EventListener, true);
    toggle.call(window, 'mousedown', this.onMouse as EventListener, true);
  }

  private onKey = (e: KeyboardEvent) => {
    // Every key is for the button that waits: no Tab to the next field, no Enter that saves.
    e.preventDefault();
    e.stopImmediatePropagation();
    const action = this.waiting;
    if (!action || e.repeat) return;
    // Letting go of Space or Enter would click the button again.
    window.addEventListener('keyup', (up) => up.preventDefault(), { capture: true, once: true });
    if (e.code === 'Escape') return this.wait(null);
    if (!canBind(e.code)) {
      this.note.textContent = t().keys.cantUse;
      return;
    }
    const { keys, swapped } = rebind(this.keys, action, e.code);
    this.keys = keys;
    this.wait(null);
    this.draw([action, swapped]);
    if (swapped) this.note.textContent = t().keys.swapped(t().keys.actions[swapped], keyLabel(keys[swapped]));
  };

  private onMouse = (e: MouseEvent) => {
    // The waiting button itself puts it away on its click.
    if (this.waiting && e.target !== this.buttons[this.waiting]) this.wait(null);
  };
}
