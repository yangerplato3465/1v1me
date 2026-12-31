import type { AbilitySlot, SummonerSlot } from '../sim/defs';
import type { Vec } from '../sim/math';
import { AROUND_SELF, chargingOf, isChampion, isUntargetable, recastOf, riteOf, type GameView, type PlayerCommand, type Unit } from '../sim/world';
import type { Camera } from './camera';
import { cursorCss, type CursorKind } from './cursors';
import { pickUnit, type Drawn } from './picking';
import { castModeFor, type Settings } from './settings';

export type MarkerKind = 'move' | 'attack';

/** Holding right-click re-issues the move toward the cursor at this interval, like LoL. */
const MOVE_REPEAT_SECONDS = 0.1;

const SLOT_KEYS: Record<string, AbilitySlot> = { KeyQ: 'Q', KeyW: 'W', KeyE: 'E', KeyR: 'R' };
const SUMMONER_KEYS: Record<string, SummonerSlot> = { KeyD: 'D', KeyF: 'F' };

/** Turns mouse/keyboard input into player commands, which go to the local sim or the server. */
export class Controls {
  mouse: Vec = { x: 0, y: 0 };
  mouseInWindow = false;
  /** The ability slot whose indicator is showing, if any. */
  aiming: AbilitySlot | null = null;
  attackMoveArmed = false;
  /** Space or F1 held: the camera follows your champion until released, like LoL. */
  spaceHeld = false;
  private selfHeld = false;
  private backquoteHeld = false;
  hoverId: number | null = null;
  /** The mouse cursor showing. */
  cursor: CursorKind | null = null;
  /** Tab held: the scoreboard is up. */
  scoreHeld = false;
  /** Escape pressed with nothing to cancel. */
  onMenu: () => void = () => {};
  private rightHeld = false;
  /** The charged ability whose key is held down. */
  private chargeKey: AbilitySlot | null = null;
  private repeatIn = 0;
  private readonly arrows = new Set<string>();
  /** Middle-button drag in progress: the last mouse position seen. */
  private dragFrom: Vec | null = null;
  private dragged: Vec = { x: 0, y: 0 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly view: GameView,
    private readonly camera: Camera,
    private readonly playerId: number,
    private readonly send: (cmd: PlayerCommand) => void,
    private readonly onMarker: (pos: Vec, kind: MarkerKind) => void,
    private readonly settings: Settings,
    /** Where a unit is drawn right now, so clicks test what you see. */
    private readonly drawnAt: (u: Unit) => Drawn = (u) => ({ pos: u.pos, lift: 0 }),
  ) {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => this.onMouseDown(e));
    // LoL's mouse-wheel zoom: scroll down to zoom out, up to zoom in.
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (e.deltaY !== 0) this.camera.zoomBy(Math.sign(e.deltaY));
      },
      { passive: false },
    );
    window.addEventListener('mousemove', (e) => {
      this.mouse = { x: e.clientX, y: e.clientY };
      this.mouseInWindow = true;
      if (this.dragFrom) {
        // Grab-and-drag: the ground moves with the mouse, so the view moves the other way.
        this.dragged.x += this.dragFrom.x - e.clientX;
        this.dragged.y += this.dragFrom.y - e.clientY;
        this.dragFrom = { x: e.clientX, y: e.clientY };
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) this.rightHeld = false;
      if (e.button === 1) this.dragFrom = null;
    });
    document.documentElement.addEventListener('mouseleave', () => (this.mouseInWindow = false));
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.onKeyUp(e));
    window.addEventListener('blur', () => this.letGo());
  }

  /** Lets go of every held key and button: their release may never arrive here. */
  letGo(): void {
    this.rightHeld = false;
    this.aiming = null;
    this.spaceHeld = false;
    this.selfHeld = false;
    this.backquoteHeld = false;
    this.scoreHeld = false;
    this.arrows.clear();
    this.dragFrom = null;
  }

  get mouseWorld(): Vec {
    return this.camera.screenToWorld(this.mouse);
  }

  /** LoL's "target champions only" key (default `) held: clicks and attack-moves ignore minions and turrets. */
  get championsOnly(): boolean {
    return this.backquoteHeld;
  }

  /** Space or F1 held: follow your champion. */
  get followHeld(): boolean {
    return this.spaceHeld || this.selfHeld;
  }

  /** Arrow keys held, as a screen direction. */
  get arrowPan(): Vec {
    const a = this.arrows;
    return { x: (a.has('ArrowRight') ? 1 : 0) - (a.has('ArrowLeft') ? 1 : 0), y: (a.has('ArrowDown') ? 1 : 0) - (a.has('ArrowUp') ? 1 : 0) };
  }

  /** Screen pixels dragged with the middle button since the last call. */
  takeDrag(): Vec {
    const d = this.dragged;
    this.dragged = { x: 0, y: 0 };
    return d;
  }

  private get player(): Unit | null {
    return this.view.units.get(this.playerId) ?? null;
  }

  update(dt: number): void {
    this.hoverId = this.pickEnemy()?.id ?? null;
    const cursor = this.cursorKind();
    if (cursor !== this.cursor) {
      this.cursor = cursor;
      this.canvas.style.cursor = cursorCss(cursor);
    }
    if (!this.rightHeld) return;
    this.repeatIn -= dt;
    if (this.repeatIn <= 0) {
      this.issueMove(false);
      this.repeatIn = MOVE_REPEAT_SECONDS;
    }
  }

  /** What a click would do here, as LoL's cursors tell it. */
  private cursorKind(): CursorKind {
    const enemy = this.hoverId !== null;
    if (this.attackMoveArmed || this.aiming) return enemy ? 'aimEnemy' : 'aim';
    if (enemy) return this.championsOnly ? 'enemyChampion' : 'enemy';
    if (this.championsOnly) return 'championsOnly';
    return this.pickAlly() ? 'ally' : 'normal';
  }

  private onMouseDown(e: MouseEvent): void {
    // A click can arrive without a mousemove first (e.g. right after switching windows).
    this.mouse = { x: e.clientX, y: e.clientY };
    this.mouseInWindow = true;
    if (e.button === 1) {
      e.preventDefault(); // no browser autoscroll
      this.dragFrom = { ...this.mouse };
      return;
    }
    if (e.button === 2) {
      // Right-click while aiming cancels the spell instead of moving.
      if (this.aiming) {
        this.aiming = null;
        return;
      }
      this.attackMoveArmed = false;
      const target = this.pickEnemy();
      if (target) {
        this.send({ type: 'attack', targetId: target.id });
        this.onMarker(this.drawnAt(target).pos, 'attack');
        return;
      }
      this.issueMove(true);
      this.rightHeld = true;
      this.repeatIn = MOVE_REPEAT_SECONDS;
    } else if (e.button === 0 && this.player && chargingOf(this.player)) {
      // Charging a beam: a click lets it go.
      this.release(chargingOf(this.player)!.slot);
    } else if (e.button === 0 && this.player && riteOf(this.player)) {
      // Channeling artillery: each click fires a shot at the cursor.
      this.cast(riteOf(this.player)!.slot);
    } else if (e.button === 0 && this.aiming && castModeFor(this.settings, this.aiming) === 'normal') {
      this.cast(this.aiming);
    } else if (e.button === 0 && this.attackMoveArmed) {
      this.attackMoveArmed = false;
      const target = this.pickEnemy();
      if (target) this.send({ type: 'attack', targetId: target.id });
      else {
        this.send({
          type: 'attackMove',
          target: this.mouseWorld,
          onCursor: this.settings.attackMoveOnCursor,
          championsOnly: this.championsOnly,
        });
      }
      this.onMarker(target ? this.drawnAt(target).pos : this.mouseWorld, 'attack');
    }
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.code === 'Space' || e.code === 'F1' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.code.startsWith('Arrow')) this.arrows.add(e.code);
    if (e.repeat) return;
    const slot = SLOT_KEYS[e.code];
    // LoL levels abilities up with Ctrl + key. Browsers keep Ctrl+W (close tab), so Alt + key works too.
    if (slot && (e.ctrlKey || e.altKey)) {
      e.preventDefault();
      this.send({ type: 'levelUp', slot });
      return;
    }
    if (slot) {
      if (this.player?.def.abilities[slot]) this.pressSlot(slot);
      return;
    }
    // Summoner spells always quick cast at the cursor, like LoL's default for them.
    const summoner = SUMMONER_KEYS[e.code];
    if (summoner) {
      // Ignite and Exhaust over an enemy champion's body (often its head, above its feet) aim at
      // that champion. Flash always goes to the cursor itself.
      const id = this.player?.summoners[summoner];
      const hovered = id === 'ignite' || id === 'exhaust' ? this.pickEnemy(true) : null;
      this.send({ type: 'summoner', slot: summoner, target: hovered ? { ...hovered.pos } : this.mouseWorld });
      return;
    }
    switch (e.code) {
      case 'KeyA':
        this.attackMoveArmed = true;
        this.aiming = null;
        break;
      case 'KeyS':
        this.send({ type: 'stop' });
        this.rightHeld = false;
        break;
      case 'Space':
        this.spaceHeld = true;
        break;
      case 'F1':
        this.selfHeld = true;
        break;
      case 'Backquote':
        this.backquoteHeld = true;
        break;
      case 'Tab':
        this.scoreHeld = true;
        break;
      case 'Digit1':
      case 'Numpad1':
        // At the start of the match, 1 picks an item instead.
        if (!e.defaultPrevented && this.player?.item) this.send({ type: 'potion' });
        break;
      case 'KeyY':
        this.camera.locked = !this.camera.locked;
        break;
      case 'Escape':
        // By default this same press would close the menu it opens.
        e.preventDefault();
        // Puts away an indicator first; with none up, it opens the menu.
        if (!this.aiming && !this.attackMoveArmed) this.onMenu();
        this.aiming = null;
        this.attackMoveArmed = false;
        break;
    }
  }

  private pressSlot(slot: AbilitySlot): void {
    this.attackMoveArmed = false;
    const player = this.player;
    // Charged abilities start charging on key down in every cast mode, and fire on key up (or a click).
    if (player?.def.abilities[slot]?.kind === 'arcanopulse') {
      const charge = chargingOf(player);
      if (charge?.slot === slot) this.release(slot);
      else this.cast(slot);
      this.chargeKey = slot;
      return;
    }
    // Abilities that go off around the caster, or ready the next attack, have nothing to aim.
    const kind = player?.def.abilities[slot]?.kind;
    if (kind && AROUND_SELF.includes(kind)) {
      this.cast(slot);
      return;
    }
    // A second part (Resonating Strike, Iron Will, Cripple) has nothing to aim: it goes at once.
    if (player && recastOf(player, slot)) {
      this.cast(slot);
      return;
    }
    // While channeling artillery, the key fires a shot (with an indicator in the indicator modes).
    if (player && riteOf(player)?.slot === slot && castModeFor(this.settings, slot) === 'quick') {
      this.cast(slot);
      return;
    }
    switch (castModeFor(this.settings, slot)) {
      case 'quick':
        this.cast(slot);
        break;
      case 'quickIndicator':
        this.aiming = slot;
        break;
      case 'normal':
        // Pressing the aimed key again puts the indicator away, like LoL.
        this.aiming = this.aiming === slot ? null : slot;
        break;
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    // "Quick cast with indicator": aim while held, fire on release.
    const slot = SLOT_KEYS[e.code];
    if (slot && this.chargeKey === slot) {
      this.chargeKey = null;
      // Normal cast keeps charging until a click or a second press.
      if (castModeFor(this.settings, slot) !== 'normal') this.release(slot);
    }
    if (slot && this.aiming === slot && castModeFor(this.settings, slot) === 'quickIndicator') this.cast(slot);
    if (e.code === 'Space') this.spaceHeld = false;
    if (e.code === 'F1') this.selfHeld = false;
    if (e.code === 'Backquote') this.backquoteHeld = false;
    if (e.code === 'Tab') this.scoreHeld = false;
    this.arrows.delete(e.code);
  }

  private cast(slot: AbilitySlot): void {
    this.aiming = null;
    this.send({ type: 'cast', slot, target: this.mouseWorld });
  }

  /** Lets go of a charging ability toward the cursor. */
  private release(slot: AbilitySlot): void {
    this.send({ type: 'cast', slot, target: this.mouseWorld, release: true });
  }

  private issueMove(withMarker: boolean): void {
    const target = this.mouseWorld;
    this.send({ type: 'move', target });
    if (withMarker) this.onMarker(target, 'move');
  }

  /** Someone on your side under the cursor, other than you. */
  private pickAlly(): Unit | null {
    const player = this.player;
    if (!player) return null;
    const allies = [...this.view.units.values()].filter((u) => u.team === player.team && u.id !== player.id && this.view.isAlive(u));
    return pickUnit(allies, this.camera, this.mouse, this.drawnAt);
  }

  /** The enemy under the cursor (see picking.ts), if any. */
  private pickEnemy(championsOnly = this.championsOnly): Unit | null {
    const player = this.player;
    if (!player) return null;
    const enemies = [...this.view.units.values()].filter(
      (u) => u.team !== player.team && this.view.isAlive(u) && !isUntargetable(u) && (!championsOnly || isChampion(u)),
    );
    return pickUnit(enemies, this.camera, this.mouse, this.drawnAt);
  }
}
