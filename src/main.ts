import { Application } from 'pixi.js';
import './client/menu.css';
import { WebGLRenderer } from 'three';
import { showMatchCursor } from './client/cursors';
import { Camera } from './client/camera';
import { Controls } from './client/controls';
import { showEndScreen } from './client/endScreen';
import { setupFullscreenButton } from './client/fullscreen';
import { GameMenu } from './client/gameMenu';
import { Hud } from './client/hud';
import { Notices } from './client/notices';
import { ItemPicker } from './client/itemPicker';
import { Scoreboard } from './client/scoreboard';
import { OfflineLobby } from './client/offline';
import { ChampSelectScreen } from './client/champSelectScreen';
import { OnlineSession, defaultServerUrl } from './client/online';
import { isRoomCode } from './net/protocol';
import { readRoomLink } from './client/roomLink';
import { VERSION } from './net/version';
import { Renderer } from './client/renderer';
import type { Lobby, Session } from './client/session';
import { KeyBinder } from './client/keyBinder';
import { CAST_MODES, loadSettings, saveSettings, type CameraLockMode, type CastMode, type Settings } from './client/settings';
import { LANE_Y, WORLD_SIZE } from './sim/defs';
import { isChampion, riteOf } from './sim/world';
import { MenuStage } from './client/three/showcase';
import { setSfxVolume } from './client/audioOut';
import { music } from './client/music';
import { setupMuteButton } from './client/muteButton';
import { sfx } from './client/sfx';
import { setupSfxSlider } from './client/sfxSlider';
import { TouchControls } from './client/touchControls';
import { TouchHud } from './client/touchHud';
import { watchTouch } from './client/touchMode';
import { COLORS } from './client/theme';
import { PLAYABLE, START_LEVELS, UNIT_DEFS } from './sim/defs';
import { LANGUAGES, setLanguage, t, type Lang } from './client/i18n';

/** How much wider the view is while you channel artillery. */
const CHANNEL_VIEW = 1.25;
/** Camera zoom when playing by touch: a little closer, since everything is smaller on a phone. */
const TOUCH_ZOOM = 0.85;
/** How long a forfeit may take to be confirmed by the server. */
const FORFEIT_TIMEOUT_MS = 3000;

type Mode = 'offline' | 'practice' | 'duel' | 'create' | 'join';

/** Matchmaking: a room (or the offline bot) to pick champions in. */
async function openLobby(mode: Mode, settings: Settings, code?: string): Promise<Lobby> {
  if (mode === 'offline') return new OfflineLobby(settings.summoners, settings.practiceOpponent, settings.practiceLevel);
  // ?predict=0 turns client-side prediction off, to compare against plain interpolation.
  const predict = new URLSearchParams(location.search).get('predict') !== '0';
  return OnlineSession.join(defaultServerUrl(), { mode, code, predict, summoners: settings.summoners, startLevel: mode === 'practice' ? settings.practiceLevel : settings.roomLevel });
}

/** Fills every element tagged with data-i18n (text), data-i18n-placeholder or data-i18n-aria. */
function translatePage(): void {
  const lookup = (path: string): string => {
    const value = path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], t());
    return typeof value === 'string' ? value : path;
  };
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = lookup(el.dataset.i18n!);
  for (const el of document.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) el.placeholder = lookup(el.dataset.i18nPlaceholder!);
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) el.setAttribute('aria-label', lookup(el.dataset.i18nAria!));
}

async function runGame(session: Session, settings: Settings): Promise<void> {
  // Right-click is an order here, so the browser's menu stays shut over everything: the game, its panels and
  // the end screen, which can come up under a click. Leaving the match reloads the page, which ends this.
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  const resolution = Math.min(window.devicePixelRatio, 2);
  // Two layers: three.js draws the 3D world, and a transparent Pixi canvas on top draws the
  // HUD, health bars and combat text. Input goes to the top canvas.
  const gl = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  gl.setPixelRatio(resolution);
  gl.setSize(window.innerWidth, window.innerHeight);
  gl.domElement.id = 'world';
  const app = new Application();
  await app.init({
    backgroundAlpha: 0,
    resizeTo: window,
    antialias: true,
    autoDensity: true,
    resolution,
  });
  app.canvas.id = 'overlay';
  showMatchCursor();
  // The match's own cursors stay up over the HUD's buttons.
  Object.assign(app.renderer.events.cursorStyles, { default: () => {}, pointer: () => {} });
  document.getElementById('app')!.append(gl.domElement, app.canvas);
  const fullscreenButton = document.getElementById('fullscreen-game') as HTMLButtonElement;
  fullscreenButton.hidden = false;
  setupFullscreenButton(fullscreenButton, { enter: t().menu.fullscreen, exit: t().menu.exitFullscreen });

  const camera = new Camera(session.view.units.get(session.playerId)?.pos ?? { x: WORLD_SIZE.width / 2, y: LANE_Y });
  camera.locked = settings.cameraLocked;
  session.send({ type: 'autoAttack', enabled: settings.autoAttack });
  /** Set once your champion first appears (online, that's after the first snapshot). */
  let framed = false;
  const controls = new Controls(
    app.canvas,
    session.view,
    camera,
    session.playerId,
    (cmd) => session.send(cmd),
    (pos, kind) => renderer.addMarker(pos, kind),
    settings,
    (u) => ({ pos: session.renderPos(u), lift: renderer.lifts.get(u.id) ?? 0 }),
  );
  const renderer = new Renderer(gl, app.stage, session.view, camera, controls, session.playerId);
  const hud = new Hud(
    (slot) => session.send({ type: 'levelUp', slot }),
    () => session.send({ type: 'potion' }),
    settings.keys,
  );
  const notices = new Notices();
  app.stage.addChild(hud.root, notices.root);
  // The match opens with the starting-item pick; the game runs behind it.
  const itemPicker = new ItemPicker(session.view, session.playerId, (cmd) => session.send(cmd));
  const scoreboard = new Scoreboard();
  const gameMenu = new GameMenu(settings, () => {
    session.send({ type: 'forfeit' });
    // The Victory/Defeat screen follows. If the connection is gone it never will: back to the start page.
    setTimeout(() => over || location.reload(), FORFEIT_TIMEOUT_MS);
  });
  const openMenu = () => {
    controls.letGo();
    touchHud.letGo();
    gameMenu.show();
  };
  controls.onMenu = openMenu;

  // On a phone or tablet the match has its own controls and HUD, and the camera stays on your champion.
  const touch = new TouchControls(session.view, camera, session.playerId, (cmd) => session.send(cmd));
  const touchHud = new TouchHud(app.canvas, touch, session.view, { levelUp: (slot) => session.send({ type: 'levelUp', slot }), menu: openMenu });
  let byTouch = false;
  watchTouch((on) => {
    byTouch = on;
    controls.ignoreMouse = on;
    controls.letGo();
    renderer.aimer = on ? touch : controls;
    touchHud.setActive(on);
    camera.locked = on || settings.cameraLocked;
    camera.zoomTo(on ? TOUCH_ZOOM : 1);
  });

  let kills = 0;
  let deaths = 0;
  /** Gold from every kill you landed. */
  let gold = 0;
  /** Minions each champion last-hit, for the race to CS_TO_WIN. */
  const csBy = new Map<number, number>();
  let over = false;

  /** The enemy champion; out of sight, as you last saw it. */
  const enemyOf = () => {
    const me = session.view.units.get(session.playerId);
    const seen = [...session.view.units.values()].find((u) => isChampion(u) && u.team !== me?.team);
    const last = session.missing[0];
    return seen ?? (last && { ...last, def: UNIT_DEFS[last.champ] });
  };
  const csOf = (id: number | undefined) => (id === undefined ? 0 : (csBy.get(id) ?? 0));

  app.ticker.add((ticker) => {
    const dt = Math.min(ticker.deltaMS / 1000, 0.25);
    if (gl.domElement.clientWidth !== app.screen.width || gl.domElement.clientHeight !== app.screen.height) {
      gl.setSize(app.screen.width, app.screen.height);
    }
    camera.resize(app.screen.width, app.screen.height);
    if (byTouch) touch.update(dt);
    else controls.update(dt);

    for (const ev of session.update(dt)) {
      if (ev.type === 'death') {
        if (ev.unitId === session.playerId) deaths++;
        else if (ev.kind === 'champion' && ev.killerId === session.playerId) kills++;
        if (ev.killerId === session.playerId) gold += ev.bounty;
        if (ev.kind === 'minion') csBy.set(ev.killerId, (csBy.get(ev.killerId) ?? 0) + 1);
      }
      if (ev.type === 'gameOver' && !over) {
        over = true;
        itemPicker.destroy();
        gameMenu.destroy();
        scoreboard.destroy();
        touchHud.destroy();
        const myTeam = session.view.units.get(session.playerId)?.team;
        showEndScreen(ev.winner === myTeam, ev.reason, { kills, deaths, cs: csOf(session.playerId), enemyCs: csOf(enemyOf()?.id), gold });
      }
      // LoL's "move camera on revive": a free camera jumps back to you when you respawn.
      if (ev.type === 'respawn' && ev.unitId === session.playerId) {
        const me = session.view.units.get(session.playerId);
        if (me) camera.centerOn(me.pos);
      }
      renderer.handleEvent(ev);
    }

    const player = session.view.units.get(session.playerId);
    if (player && !framed) {
      framed = true;
      // Per-side offset: look toward the enemy base, up-right from the blue side and down-left from the red side.
      if (settings.cameraLockMode === 'perSide') camera.setSideOffset({ x: player.team === 'blue' ? 1 : -1, y: 0 });
      camera.centerOn(session.renderPos(player));
    }
    // Channeling artillery pulls the view back, to see more of what's in range.
    camera.widenTo(player && riteOf(player) ? CHANNEL_VIEW : 1, dt);
    const follow = player && (camera.locked || controls.followHeld) ? session.renderPos(player) : null;
    camera.update(dt, follow, { mouse: controls.mouse, mouseInWindow: controls.mouseInWindow && !gameMenu.open, keys: controls.arrowPan, drag: controls.takeDrag() });
    renderer.render(
      (u) => session.renderPos(u),
      (p) => session.projectilePos(p),
      (sh) => session.shadowPos(sh),
      dt,
    );
    itemPicker.update();
    hud.root.visible = !!player && !byTouch;
    notices.update(app.screen.width, { fps: ticker.FPS, tickRate: session.tickRate, cameraLocked: camera.locked, status: session.status(), banner: session.banner?.() ?? null }, byTouch, touchHud.insetLeft);
    if (player) {
      const enemy = enemyOf();
      scoreboard.update((controls.scoreHeld || touchHud.scoreOpen) && !over, [
        { unit: player, cs: csOf(player.id), kills, deaths },
        ...(enemy ? [{ unit: enemy, cs: csOf(enemy.id), kills: deaths, deaths: kills }] : []),
      ]);
      const alive = session.view.isAlive(player);
      if (byTouch) touchHud.update(player, alive);
      else hud.update(app.screen.width, app.screen.height, player, alive, { view: session.view, aiming: controls.aiming });
    }
  });
}

function setupSettings(settings: Settings, applyMusic: () => void): void {
  const menu = document.getElementById('menu')!;
  const form = document.getElementById('settings') as HTMLFormElement;
  const language = document.getElementById('language') as HTMLSelectElement;
  const fallback = document.getElementById('cast-default') as HTMLSelectElement;
  const cameraMode = document.getElementById('camera-mode') as HTMLSelectElement;
  const cameraLockMode = document.getElementById('camera-lock-mode') as HTMLSelectElement;
  const autoAttack = document.getElementById('auto-attack') as HTMLInputElement;
  const attackMoveCursor = document.getElementById('attack-move-cursor') as HTMLInputElement;
  const musicVolume = document.getElementById('music-volume') as HTMLInputElement;
  const sfxVolume = document.getElementById('sfx-volume') as HTMLInputElement;
  const hint = document.getElementById('cast-hint')!;
  const perSlot = [...form.querySelectorAll<HTMLSelectElement>('select[data-slot]')];
  const option = (value: string, label: string) => new Option(label, value);
  const keys = new KeyBinder(document.getElementById('hotkeys')!);

  const castLabel = (mode: CastMode) => t().castModes[mode].label;
  for (const l of LANGUAGES) language.add(option(l.value, l.label));
  for (const m of CAST_MODES) fallback.add(option(m.value, castLabel(m.value)));
  for (const select of perSlot) {
    select.add(option('', t().settings.useCastMode));
    for (const m of CAST_MODES) select.add(option(m.value, castLabel(m.value)));
  }
  const showHint = () => (hint.textContent = t().castModes[fallback.value as CastMode].hint);
  const fill = () => {
    language.value = settings.language;
    fallback.value = settings.castMode;
    cameraMode.value = settings.cameraLocked ? 'locked' : 'free';
    cameraLockMode.value = settings.cameraLockMode;
    autoAttack.checked = settings.autoAttack;
    attackMoveCursor.checked = settings.attackMoveOnCursor;
    musicVolume.value = String(settings.musicVolume);
    sfxVolume.value = String(settings.sfxVolume);
    for (const select of perSlot) select.value = settings.slotCastModes[select.dataset.slot as keyof Settings['slotCastModes']] ?? '';
    keys.fill(settings.keys);
    showHint();
  };

  fallback.addEventListener('change', showHint);
  document.getElementById('open-settings')!.addEventListener('click', () => {
    fill();
    menu.classList.add('show-settings');
  });
  // Heard while you drag it, even if muted; Back returns to how it was.
  musicVolume.addEventListener('input', () => music.setVolume(musicVolume.valueAsNumber));
  setupSfxSlider(sfxVolume);
  document.getElementById('settings-back')!.addEventListener('click', () => {
    applyMusic();
    setSfxVolume(settings.sfxVolume);
    menu.classList.remove('show-settings');
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const languageChanged = settings.language !== language.value;
    settings.language = language.value as Lang;
    settings.castMode = fallback.value as CastMode;
    settings.cameraLocked = cameraMode.value === 'locked';
    settings.cameraLockMode = cameraLockMode.value as CameraLockMode;
    settings.autoAttack = autoAttack.checked;
    settings.attackMoveOnCursor = attackMoveCursor.checked;
    // Moving the slider means you want to hear it.
    if (musicVolume.valueAsNumber !== settings.musicVolume) settings.musicMuted = false;
    settings.musicVolume = musicVolume.valueAsNumber;
    settings.sfxVolume = sfxVolume.valueAsNumber;
    applyMusic();
    for (const select of perSlot) {
      settings.slotCastModes[select.dataset.slot as keyof Settings['slotCastModes']] = (select.value || null) as CastMode | null;
    }
    settings.keys = keys.value;
    saveSettings(settings);
    // Reload so every label on the page comes up in the new language.
    if (languageChanged) location.reload();
    else menu.classList.remove('show-settings');
  });
}

/**
 * "Create a room" and both bot matches open a row with the starting level and the button that
 * begins. Only one row is open at a time.
 */
function setupLevelRows(settings: Settings): void {
  const find = <T extends HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];
  const rows = [
    { row: document.getElementById('create-row')!, openers: find<HTMLButtonElement>('#open-create'), setting: 'roomLevel' },
    { row: document.getElementById('bot-row')!, openers: find<HTMLButtonElement>('[data-bot]'), setting: 'practiceLevel' },
  ] as const;
  for (const { row, openers, setting } of rows) {
    const levels = row.querySelector('.levels')!;
    for (const level of START_LEVELS) {
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = setting;
      input.value = String(level);
      input.checked = level === settings[setting];
      input.addEventListener('change', () => {
        settings[setting] = level;
        saveSettings(settings);
      });
      const label = document.createElement('label');
      label.append(input, String(level));
      levels.append(label);
    }
    for (const opener of openers) {
      opener.addEventListener('click', () => {
        // Pressed again, the same button puts its row away.
        const open = opener.getAttribute('aria-expanded') !== 'true';
        for (const other of rows) {
          other.row.hidden = !open || other.row !== row;
          for (const o of other.openers) o.setAttribute('aria-expanded', String(open && o === opener));
        }
        if (opener.dataset.bot) row.querySelector<HTMLButtonElement>('[data-mode]')!.dataset.mode = opener.dataset.bot;
        if (open) levels.querySelector<HTMLInputElement>('input:checked')!.focus();
      });
    }
  }
}

/** Opened from a friend's link: joins their room, once the page is actually looked at. */
function joinFromLink(codeInput: HTMLInputElement, join: HTMLButtonElement): void {
  const { code, rest } = readRoomLink(location.href);
  if (!code) return;
  history.replaceState(null, '', rest);
  codeInput.value = code;
  const go = () => {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', go);
    join.click();
  };
  document.addEventListener('visibilitychange', go);
  go();
}

function showMenu(): void {
  const menu = document.getElementById('menu')!;
  const error = document.getElementById('menu-error')!;
  const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button[data-mode], #open-settings, #open-create, [data-bot]')];
  document.getElementById('version')!.textContent = `v${VERSION}`;
  const settings = loadSettings();
  setLanguage(settings.language);
  translatePage();
  setupSettings(settings, setupMuteButton(document.getElementById('mute-music') as HTMLButtonElement, settings));
  setupLevelRows(settings);
  setSfxVolume(settings.sfxVolume);
  music.play('menu');
  setupFullscreenButton(document.getElementById('fullscreen-menu') as HTMLButtonElement, { enter: t().menu.fullscreen, exit: t().menu.exitFullscreen });

  // The backdrop: a live duel between the champions, and embers rising through it.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const art = new MenuStage(PLAYABLE.map((c) => c.id), { blue: COLORS.blue, red: COLORS.red }, reduced);
  document.getElementById('menu-art')!.append(art.canvas);
  document.getElementById('menu-embers')!.innerHTML = Array.from({ length: 26 }, (_, i) => {
    const r = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
    return `<i style="left:${35 + r(1) * 62}%;--drift:${(r(2) - 0.5) * 80}px;animation-duration:${7 + r(3) * 8}s;animation-delay:${-r(4) * 15}s"></i>`;
  }).join('');
  for (const button of menu.querySelectorAll('button')) button.addEventListener('mouseenter', () => sfx.hover());

  const codeInput = document.getElementById('room-code') as HTMLInputElement;
  // Digits only, at most 4.
  codeInput.addEventListener('input', () => (codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 4)));
  codeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') menu.querySelector<HTMLButtonElement>('button[data-mode="join"]')!.click();
  });

  for (const button of buttons.filter((b) => b.dataset.mode)) {
    button.addEventListener('click', async () => {
      const mode = button.dataset.mode as Mode;
      const code = codeInput.value;
      if (mode === 'join' && !isRoomCode(code)) {
        error.textContent = t().menu.joinNeedsCode;
        codeInput.focus();
        return;
      }
      buttons.forEach((b) => (b.disabled = true));
      error.textContent = mode === 'offline' ? '' : t().menu.connecting;
      let lobby: Lobby;
      try {
        lobby = await openLobby(mode, settings, code);
      } catch (err) {
        console.error(err);
        const reason = err instanceof Error ? err.message : String(err);
        error.textContent =
          mode === 'join' && !/fetch|network|ECONN|connect/i.test(reason)
            ? t().menu.noRoom(code)
            : t().menu.cantConnect(defaultServerUrl());
        buttons.forEach((b) => (b.disabled = false));
        return;
      }
      // Matched (or waiting for a match): champion select takes over until the fight.
      menu.hidden = true;
      art.dispose();
      const leave = () => {
        lobby.leave();
        location.reload();
      };
      const screen = new ChampSelectScreen(lobby, settings, leave);
      let session: Session;
      try {
        session = await lobby.ready;
      } catch (err) {
        // The server went away during champion select.
        console.error(err);
        location.reload();
        return;
      }
      menu.remove();
      music.play('battle');
      await runGame(session, settings);
      screen.destroy();
    });
  }
  joinFromLink(codeInput, menu.querySelector<HTMLButtonElement>('button[data-mode="join"]')!);
}

showMenu();
