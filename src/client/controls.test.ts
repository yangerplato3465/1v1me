// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { EXILED_BLADE, MELEE_MINION, WAYFINDER } from '../sim/defs';
import { World, type PlayerCommand } from '../sim/world';
import { Camera } from './camera';
import { Controls } from './controls';
import { DEFAULT_KEYS } from './keys';
import { DEFAULT_SETTINGS, castModeFor, loadSettings, saveSettings, type CastMode, type Settings } from './settings';

function setup(castMode: CastMode, overrides: Partial<Settings['slotCastModes']> = {}) {
  const world = new World();
  const me = world.addUnit(WAYFINDER, 'blue', { x: 1000, y: 800 });
  const camera = new Camera(me.pos);
  camera.resize(1000, 800);
  const canvas = document.createElement('canvas');
  document.body.appendChild(canvas);
  const sent: PlayerCommand[] = [];
  const settings: Settings = { ...DEFAULT_SETTINGS, castMode, slotCastModes: { ...DEFAULT_SETTINGS.slotCastModes, ...overrides } };
  const controls = new Controls(canvas, world, camera, me.id, (c) => sent.push(c), () => {}, settings);
  window.dispatchEvent(new MouseEvent('mousemove', { clientX: 700, clientY: 400 }));
  const key = (type: 'keydown' | 'keyup', code: string) => window.dispatchEvent(new KeyboardEvent(type, { code }));
  const click = (button: 0 | 2) => canvas.dispatchEvent(new MouseEvent('mousedown', { button, clientX: 700, clientY: 400 }));
  return { world, me, camera, settings, controls, sent, key, click, casts: () => sent.filter((c) => c.type === 'cast') };
}

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('cast modes', () => {
  it('quick cast fires on key down, with no indicator', () => {
    const { controls, key, casts } = setup('quick');
    key('keydown', 'KeyQ');
    expect(casts()).toEqual([{ type: 'cast', slot: 'Q', target: expect.any(Object) }]);
    expect(controls.aiming).toBeNull();
  });

  it('quick cast with indicator aims while held and fires on release', () => {
    const { controls, key, click, casts } = setup('quickIndicator');
    key('keydown', 'KeyW');
    expect(controls.aiming).toBe('W');
    expect(casts()).toHaveLength(0);
    key('keyup', 'KeyW');
    expect(casts().map((c) => c.type === 'cast' && c.slot)).toEqual(['W']);

    key('keydown', 'KeyW');
    click(2); // right-click cancels
    key('keyup', 'KeyW');
    expect(casts()).toHaveLength(1);
  });

  it('normal cast aims on press and fires on left-click; pressing the key again cancels', () => {
    const { controls, key, click, casts } = setup('normal');
    key('keydown', 'KeyE');
    key('keyup', 'KeyE');
    expect(controls.aiming).toBe('E');
    expect(casts()).toHaveLength(0);
    click(0);
    expect(casts().map((c) => c.type === 'cast' && c.slot)).toEqual(['E']);

    key('keydown', 'KeyE');
    key('keydown', 'KeyE'); // toggled off (a fresh press, not a key repeat)
    expect(controls.aiming).toBeNull();
    click(0);
    expect(casts()).toHaveLength(1);
  });

  it('per-key overrides beat the default mode', () => {
    const { key, casts } = setup('normal', { Q: 'quick' });
    key('keydown', 'KeyQ');
    key('keydown', 'KeyW');
    expect(casts().map((c) => c.type === 'cast' && c.slot)).toEqual(['Q']);
  });
});

describe('summoner spells', () => {
  it('D and F cast their summoner spell at the cursor at once, in any cast mode', () => {
    const { controls, sent, key } = setup('normal');
    key('keydown', 'KeyD');
    key('keydown', 'KeyF');
    expect(sent).toEqual([
      { type: 'summoner', slot: 'D', target: controls.mouseWorld },
      { type: 'summoner', slot: 'F', target: controls.mouseWorld },
    ]);
    expect(controls.aiming).toBeNull();
  });

  it('Ignite goes on the champion under the cursor, Flash to the cursor itself', () => {
    const { world, camera, controls, sent, key, settings } = setup('quick');
    const foe = world.addUnit(EXILED_BLADE, 'red', { x: 1200, y: 800 });
    const chest = camera.worldToScreen(foe.pos, 120);
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: chest.x, clientY: chest.y }));
    expect(settings.summoners).toEqual({ D: 'flash', F: 'ignite' });
    key('keydown', 'KeyD');
    key('keydown', 'KeyF');
    expect(sent.map((c) => c.type === 'summoner' && c.target)).toEqual([controls.mouseWorld, foe.pos]);
  });
});

describe('right-click', () => {
  it('attacks a minion clicked a little beside its body, where it is drawn, and moves otherwise', () => {
    const { world, me, camera, settings } = setup('quick');
    const minion = world.addUnit(MELEE_MINION, 'red', { x: 1300, y: 800 });
    const canvas = document.createElement('canvas');
    const sent: PlayerCommand[] = [];
    const drawn = { x: 1200, y: 800 };
    new Controls(canvas, world, camera, me.id, (c) => sent.push(c), () => {}, settings, (u) => ({ pos: u === minion ? drawn : u.pos, lift: 0 }));
    const click = (x: number, y: number) => {
      const s = camera.worldToScreen({ x, y });
      canvas.dispatchEvent(new MouseEvent('mousedown', { button: 2, clientX: s.x, clientY: s.y }));
      return sent.at(-1);
    };
    expect(click(drawn.x, drawn.y + 100)).toEqual({ type: 'attack', targetId: minion.id });
    expect(click(drawn.x + 180, drawn.y)?.type).toBe('move');
    minion.statuses.push({ kind: 'untargetable', remaining: 1 } as never);
    expect(click(drawn.x, drawn.y)?.type).toBe('move');
  });
});

describe('cursor', () => {
  it('shows what a click would do: move, attack, aim, or champions only', () => {
    const { world, camera, controls, key } = setup('normal');
    const minion = world.addUnit(MELEE_MINION, 'red', { x: 1250, y: 800 });
    const foe = world.addUnit(EXILED_BLADE, 'red', { x: 1000, y: 1150 });
    const friend = world.addUnit(MELEE_MINION, 'blue', { x: 750, y: 800 });
    const canvas = document.querySelector('canvas')!;
    const over = (p: { x: number; y: number }) => {
      const s = camera.worldToScreen(p, 40);
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: s.x, clientY: s.y }));
      controls.update(1 / 60);
      return controls.cursor;
    };
    const ground = { x: 1000, y: 500 };
    expect([over(ground), over(friend.pos), over(minion.pos), over(foe.pos)]).toEqual(['normal', 'ally', 'enemy', 'enemy']);
    expect(canvas.style.cursor).toContain('url(');
    key('keydown', 'Backquote');
    expect([over(ground), over(minion.pos), over(foe.pos)]).toEqual(['championsOnly', 'championsOnly', 'enemyChampion']);
    key('keyup', 'Backquote');
    key('keydown', 'KeyA');
    expect([over(ground), over(minion.pos)]).toEqual(['aim', 'aimEnemy']);
    key('keydown', 'Escape');
    key('keydown', 'KeyQ');
    expect([over(ground), over(friend.pos), over(foe.pos)]).toEqual(['aim', 'aim', 'aimEnemy']);
  });
});

describe('Escape', () => {
  it('puts away what is being aimed first, and opens the menu when nothing is', () => {
    const { controls, key } = setup('normal');
    let opened = 0;
    controls.onMenu = () => opened++;
    key('keydown', 'KeyW');
    key('keydown', 'Escape');
    expect([controls.aiming, opened]).toEqual([null, 0]);
    key('keydown', 'KeyA');
    key('keydown', 'Escape');
    expect([controls.attackMoveArmed, opened]).toEqual([false, 0]);
    const press = new KeyboardEvent('keydown', { code: 'Escape', cancelable: true });
    window.dispatchEvent(press);
    expect(opened).toBe(1);
    expect(press.defaultPrevented).toBe(true); // or the browser closes the menu again
  });
});

describe('settings storage', () => {
  it('round-trips and falls back to defaults for junk', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    saveSettings({ language: 'ko', castMode: 'quick', slotCastModes: { Q: 'normal', W: null, E: null, R: null }, keys: { ...DEFAULT_KEYS, Q: 'KeyT' }, cameraLocked: true, cameraLockMode: 'fixed', autoAttack: false, attackMoveOnCursor: true, summoners: { D: 'heal', F: 'barrier' }, practiceOpponent: 'ascendant', practiceLevel: 3, roomLevel: 6, musicVolume: 35, musicMuted: true, sfxVolume: 15, graphics: 'low', touch: { size: 110, stick: 'fixed', target: 'lowest', places: { Q: [50, 20] } } });
    const loaded = loadSettings();
    expect(loaded.keys).toEqual({ ...DEFAULT_KEYS, Q: 'KeyT' });
    expect(loaded.cameraLocked).toBe(true);
    expect(loaded.cameraLockMode).toBe('fixed');
    expect(loaded.autoAttack).toBe(false);
    expect(loaded.attackMoveOnCursor).toBe(true);
    expect(castModeFor(loaded, 'Q')).toBe('normal');
    expect(castModeFor(loaded, 'W')).toBe('quick');
    expect(loaded.language).toBe('ko');
    expect(loaded.summoners).toEqual({ D: 'heal', F: 'barrier' });
    expect(loaded.practiceOpponent).toBe('ascendant');
    expect(loaded.musicVolume).toBe(35);
    expect(loaded.musicMuted).toBe(true);
    expect(loaded.sfxVolume).toBe(15);
    expect(loaded.graphics).toBe('low');
    expect(loaded.touch).toEqual({ size: 110, stick: 'fixed', target: 'lowest', places: { Q: [50, 20] } });

    localStorage.setItem('1v1me.settings', '{"champion":"shadeblade","castMode":"turbo","slotCastModes":{"Q":42},"graphics":"ultra","touch":{"size":"big","stick":7,"target":"me","places":{"Q":[1],"W":["a",2],"cancel":[1,2]}}}');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe('reassigned keys', () => {
  it('do their action, with everything that hangs on it, and the old keys do nothing', () => {
    const { me, settings, controls, sent, key, casts } = setup('quickIndicator');
    settings.keys = { ...DEFAULT_KEYS, Q: 'KeyT', D: 'Slash', championsOnly: 'KeyC', follow: 'KeyV', scoreboard: 'KeyB', potion: 'KeyG', stop: 'KeyX', attackMove: 'KeyZ' };
    for (const code of ['KeyQ', 'KeyD', 'Backquote', 'Space', 'Tab', 'Digit1', 'KeyS', 'KeyA']) key('keydown', code);
    expect([sent, controls.aiming, controls.championsOnly, controls.followHeld, controls.scoreHeld, controls.attackMoveArmed]).toEqual([[], null, false, false, false, false]);

    key('keydown', 'KeyT');
    expect(controls.aiming).toBe('Q');
    key('keyup', 'KeyT');
    expect(casts().map((c) => c.type === 'cast' && c.slot)).toEqual(['Q']);
    for (const code of ['KeyC', 'KeyV', 'KeyB']) key('keydown', code);
    expect([controls.championsOnly, controls.followHeld, controls.scoreHeld]).toEqual([true, true, true]);
    for (const code of ['KeyC', 'KeyV', 'KeyB']) key('keyup', code);
    expect([controls.championsOnly, controls.followHeld, controls.scoreHeld]).toEqual([false, false, false]);
    sent.length = 0;
    for (const code of ['Slash', 'KeyG', 'KeyX', 'KeyZ']) key('keydown', code);
    expect(sent.map((c) => c.type)).toEqual(['summoner', 'potion', 'stop']);
    expect(controls.attackMoveArmed).toBe(true);
    sent.length = 0;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', altKey: true }));
    expect(sent).toEqual([{ type: 'levelUp', slot: 'Q' }]);
    expect(me.item).toBeFalsy();
  });

  it('1 to 4 only pick the starting item until you own one', () => {
    const { me, settings, sent, key } = setup('quick');
    settings.keys = { ...DEFAULT_KEYS, Q: 'Digit2' };
    for (const code of ['Digit2', 'Digit1', 'Digit4']) key('keydown', code);
    expect(sent).toEqual([]);
    me.item = 'dorans-blade';
    for (const code of ['Digit2', 'Digit1', 'Digit4']) key('keydown', code);
    expect(sent.map((c) => c.type)).toEqual(['cast', 'potion', 'ward']);
  });

  it('a ward goes where the cursor is, on whatever key it is given', () => {
    const { me, settings, controls, sent, key } = setup('normal');
    me.item = 'dorans-blade';
    settings.keys = { ...DEFAULT_KEYS, ward: 'KeyG' };
    key('keydown', 'Digit4');
    key('keydown', 'KeyG');
    expect(sent).toEqual([{ type: 'ward', target: controls.mouseWorld }]);
  });
});

describe('camera controls', () => {
  it('follows while Space or F1 is held, pans with arrow keys and middle-button drag', () => {
    const { controls } = setup('quick');
    const key = (type: 'keydown' | 'keyup', code: string) => window.dispatchEvent(new KeyboardEvent(type, { code }));
    expect(controls.followHeld).toBe(false);
    key('keydown', 'Space');
    expect(controls.followHeld).toBe(true);
    key('keyup', 'Space');
    key('keydown', 'F1');
    expect(controls.followHeld).toBe(true);
    key('keyup', 'F1');
    expect(controls.followHeld).toBe(false);

    key('keydown', 'ArrowUp');
    key('keydown', 'ArrowRight');
    expect(controls.arrowPan).toEqual({ x: 1, y: -1 });
    key('keyup', 'ArrowUp');
    expect(controls.arrowPan).toEqual({ x: 1, y: 0 });

    const canvas = document.querySelector('canvas')!;
    canvas.dispatchEvent(new MouseEvent('mousedown', { button: 1, clientX: 500, clientY: 400 }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 460, clientY: 430 }));
    window.dispatchEvent(new MouseEvent('mouseup', { button: 1, clientX: 460, clientY: 430 }));
    expect(controls.takeDrag()).toEqual({ x: 40, y: -30 }); // the view moves opposite to the drag
    expect(controls.takeDrag()).toEqual({ x: 0, y: 0 });
  });
});
