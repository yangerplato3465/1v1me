import './touchHud.css';
import './touchEditor.css';
import { t } from './i18n';
import { RoundButton } from './touchHud';
import { MAX_SIZE, MIN_SIZE, MOVABLE, collides, fit, placeOf, sizeOf, unitFor, type Movable, type Place, type TouchSettings } from './touchLayout';

const LETTERS: readonly Movable[] = ['Q', 'W', 'E', 'R', 'D', 'F'];
/** How far an arrow key moves a button, in units of --u. */
const NUDGE = 1;
const ARROWS: Partial<Record<string, Place>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

/** Arranging the touch controls: drag each to where your thumbs want it. Gives `save` the new settings; otherwise nothing changes. */
export function openTouchEditor(current: TouchSettings, save: (settings: TouchSettings) => void): void {
  const text = t().touchSettings;
  let draft: TouchSettings = { ...current, places: { ...current.places } };

  const dialog = document.createElement('dialog');
  dialog.id = 'touch-editor';
  dialog.setAttribute('aria-labelledby', 'touch-editor-title');
  const parts = {} as Record<Exclude<Movable, 'stick'>, RoundButton>;
  const stick = document.createElement('div');
  stick.className = 'th-base';
  stick.tabIndex = 0;
  stick.setAttribute('aria-label', text.stick);
  stick.innerHTML = '<div class="th-knob"></div>';
  const elementOf = (id: Movable): HTMLElement => (id === 'stick' ? stick : parts[id].el);

  const units = () => {
    const u = unitFor(window.innerWidth, window.innerHeight);
    return { u, screen: { w: window.innerWidth / u, h: window.innerHeight / u } };
  };
  const put = (id: Movable, [x, y]: Place) => {
    const { u } = units();
    if (id !== 'stick') return parts[id].put(x, y, sizeOf(id, draft));
    stick.style.setProperty('--px', `calc(var(--left) + ${x * u}px)`);
    stick.style.setProperty('--py', `${window.innerHeight - y * u}px`);
  };
  const layOut = () => {
    const { u, screen } = units();
    dialog.style.setProperty('--u', `${u}px`);
    for (const id of MOVABLE) put(id, placeOf(id, draft, screen));
  };
  /** Moves it there, unless something is in the way. */
  const settle = (id: Movable, place: Place) => {
    const { screen } = units();
    if (!collides(id, place, draft, screen)) draft = { ...draft, places: { ...draft.places, [id]: place } };
    layOut();
  };

  for (const id of MOVABLE) {
    if (id !== 'stick') {
      const names: Partial<Record<Movable, string>> = { attack: t().touch.attack, minion: t().touch.minions, turret: t().touch.turrets, ward: t().hud.ward, potion: t().hud.potion };
      const part = new RoundButton(id, names[id] ?? id);
      if (LETTERS.includes(id)) {
        part.show(0, id);
        part.el.classList.add('te-letter');
      }
      parts[id] = part;
    }
    const el = elementOf(id);
    let drag: { pointer: number; from: Place; x: number; y: number; to: Place } | null = null;
    el.addEventListener('pointerdown', (e) => {
      if (drag) return;
      const from = placeOf(id, draft, units().screen);
      drag = { pointer: e.pointerId, from, x: e.clientX, y: e.clientY, to: from };
      el.setPointerCapture(e.pointerId);
      el.classList.add('moving');
    });
    el.addEventListener('pointermove', (e) => {
      if (drag?.pointer !== e.pointerId) return;
      const { u, screen } = units();
      const right = ((e.clientX - drag.x) / u) * (id === 'stick' ? 1 : -1);
      drag.to = fit(id, [drag.from[0] + right, drag.from[1] - (e.clientY - drag.y) / u], draft, screen);
      put(id, drag.to);
      el.classList.toggle('blocked', collides(id, drag.to, draft, screen));
    });
    const drop = (e: PointerEvent) => {
      if (drag?.pointer !== e.pointerId) return;
      const { from, to } = drag;
      drag = null;
      el.classList.remove('moving', 'blocked');
      // A mere tap isn't an arrangement.
      if (to !== from && e.type === 'pointerup') settle(id, to);
      else layOut();
    };
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);
    el.addEventListener('keydown', (e) => {
      const step = ARROWS[e.key];
      if (!step) return;
      e.preventDefault();
      const { screen } = units();
      const [x, y] = placeOf(id, draft, screen);
      settle(id, fit(id, [x + step[0] * NUDGE * (id === 'stick' ? 1 : -1), y + step[1] * NUDGE], draft, screen));
    });
    dialog.append(el);
  }

  const panel = document.createElement('div');
  panel.className = 'te-panel';
  const title = document.createElement('h2');
  title.id = 'touch-editor-title';
  title.textContent = text.arrange;
  const hint = document.createElement('p');
  hint.textContent = text.arrangeHint;
  const size = document.createElement('label');
  const slider = document.createElement('input');
  Object.assign(slider, { type: 'range', min: String(MIN_SIZE), max: String(MAX_SIZE), step: '5' });
  slider.value = String(draft.size);
  slider.addEventListener('input', () => {
    draft = { ...draft, size: slider.valueAsNumber };
    // What no longer fits between the others goes back to where it came from.
    const { screen } = units();
    for (const id of MOVABLE) {
      if (!draft.places[id] || !collides(id, placeOf(id, draft, screen), draft, screen)) continue;
      const { [id]: _, ...places } = draft.places;
      draft = { ...draft, places };
    }
    layOut();
  });
  size.append(text.size, slider);
  const actions = document.createElement('div');
  actions.className = 'te-actions';
  const button = (label: string, onClick: () => void, look = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.className = look;
    b.addEventListener('click', onClick);
    actions.append(b);
  };
  button(text.reset, () => {
    draft = { ...draft, size: 100, places: {} };
    slider.value = '100';
    layOut();
  });
  button(t().settings.back, () => dialog.close());
  button(t().settings.save, () => {
    save(draft);
    dialog.close();
  }, 'save');
  panel.append(title, hint, size, actions);
  dialog.append(panel);

  window.addEventListener('resize', layOut);
  dialog.addEventListener('close', () => {
    window.removeEventListener('resize', layOut);
    dialog.remove();
  });
  document.body.append(dialog);
  layOut();
  dialog.showModal();
}
