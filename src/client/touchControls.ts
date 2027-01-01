import { ABILITY_SLOTS, FLASH, WARD, WARDING, type AbilitySlot, type SummonerSlot } from '../sim/defs';
import { add, dot, fromAngle, len, scale, type Vec } from '../sim/math';
import { clampToWorld } from '../sim/terrain';
import { SPELL_BUFFER_SECONDS, canDrinkPotion, canPlaceWard, chargingOf, isChampion, riteOf, wardSpot, type GameView, type PlayerCommand, type Unit } from '../sim/world';
import type { Camera } from './camera';
import type { Aimer } from './controls';
import { slotState } from './slotState';
import type { TargetPriority } from './touchLayout';
import { canSwap, dragPoint, lockHolds, outOfReach, pickAttack, pickAttackToward, summonerPoint, tapPoint, touchStyle, wardDragPoint, wardPoint, type AttackButton, type Push } from './touchAim';

/** A button that isn't one of the attack buttons. */
export type TouchButton = AbilitySlot | SummonerSlot | 'potion' | 'ward';

/** The stick asks for a point this far ahead, further than you walk before the next order. */
const WALK_AHEAD = 600;
/** The stick's order is given again when it turns this much (as a cosine), at most this often, and at least this often. */
const TURN = Math.cos((2 * Math.PI) / 180);
const MIN_REPEAT_SECONDS = 0.05;
const MAX_REPEAT_SECONDS = 0.2;
/** How long an attack order has to start swinging before the stick takes over again. */
const SWING_START_SECONDS = 0.2;
/**
 * Kept still this much longer after a hit goes out. Online the next step can reach the server just
 * before the hit there, and cancel it: without this, ordinary jitter cost a third of the attacks.
 */
const AFTER_HIT_SECONDS = 0.04;
/** A tap on attack while walking waits at most this long for someone to come into range. */
const TAP_PATIENCE_SECONDS = 0.4;

const isAbilitySlot = (b: TouchButton): b is AbilitySlot => (ABILITY_SLOTS as readonly string[]).includes(b);

interface Attack {
  button: AttackButton;
  /** The button is still down: keeps attacking. */
  held: boolean;
  /** Who it has been hitting, so holding it doesn't jump between targets. */
  targetId: number | null;
  /** The button is being dragged onto a target. */
  push: Push | null;
  /** It has given an order already. */
  ordered: boolean;
  /** For a tap: seconds until it is given up. */
  patience: number;
}

interface Aim {
  button: TouchButton;
  /** Null until the thumb moves: it aims by itself. */
  push: Push | null;
  /** The thumb is on the cancel button. */
  canceled: boolean;
}

/**
 * Playing by touch: a stick under the left thumb, and under the right one an attack button and a
 * button per ability, which a tap aims by itself and a drag aims by hand. It gives the same orders
 * as the mouse and keyboard (see controls.ts), so the sim and the server don't know the difference.
 */
export class TouchControls implements Aimer {
  readonly attackMoveArmed = false;
  hoverId: number | null = null;
  /** The target locked by dragging the attack button onto it. */
  lockId: number | null = null;
  /** Where the stick points on the ground; null at rest. */
  private heading: Vec | null = null;
  /** The stick was already held when the artillery channel began: only a new push ends the channel. */
  private stale = false;
  private channeling = false;
  private attack: Attack | null = null;
  private aim: Aim | null = null;
  /** An attack given while the stick is pushed, which waits for the hit. `started`: the swing has begun. */
  private swing: { started: boolean; left: number } | null = null;
  /** The last order given was the stick's. */
  private walking = false;
  private sentDir: Vec | null = null;
  private sinceSent = Infinity;
  /** The last spot tapped while channeling artillery. */
  private shotAt: Vec | null = null;

  constructor(
    private readonly view: GameView,
    private readonly camera: Camera,
    private readonly playerId: number,
    private readonly send: (cmd: PlayerCommand) => void,
    private readonly priority: TargetPriority = 'champion',
  ) {}

  private get player(): Unit | null {
    const u = this.view.units.get(this.playerId);
    return u && this.view.isAlive(u) ? u : null;
  }

  // --- what the renderer draws --------------------------------------------

  get aiming(): AbilitySlot | null {
    const aim = this.aim;
    return aim && !aim.canceled && isAbilitySlot(aim.button) ? aim.button : null;
  }

  get aimPoint(): Vec {
    const u = this.view.units.get(this.playerId);
    if (!u) return { x: 0, y: 0 };
    const ahead = add(u.pos, scale(this.heading ?? fromAngle(u.facing), 300));
    const rite = riteOf(u);
    if (rite) return this.shotAt ?? tapPoint(this.view, u, rite.slot, null, this.lockId) ?? ahead;
    const slot = this.aim && isAbilitySlot(this.aim.button) ? this.aim.button : chargingOf(u)?.slot;
    return slot ? (this.abilityPoint(u, slot) ?? ahead) : ahead;
  }

  get placing(): { range: number; at: Vec; radius: number } | null {
    const u = this.player;
    const aim = this.aim;
    if (!u || !aim || aim.canceled || isAbilitySlot(aim.button)) return null;
    const point = this.otherPoint(u, aim);
    if (!point) return null;
    if (aim.button === 'ward') return { range: WARDING.range, at: wardSpot(this.view, u, point), radius: WARD.radius + 20 };
    return { range: FLASH.range, at: clampToWorld(point), radius: u.def.radius };
  }

  private abilityPoint(u: Unit, slot: AbilitySlot): Vec | null {
    const push = this.aim?.button === slot ? this.aim.push : null;
    return push ? dragPoint(this.view, u, slot, push) : tapPoint(this.view, u, slot, this.heading, this.lockId);
  }

  /** Where a ward or a summoner spell goes. */
  private otherPoint(u: Unit, { button, push }: Aim): Vec | null {
    if (button === 'ward') return push ? wardDragPoint(u, push) : wardPoint(this.view, u, this.heading);
    return summonerPoint(this.view, u, button as SummonerSlot, this.heading, push);
  }

  // --- the thumbs ---------------------------------------------------------

  private toGround(screen: Vec): Push {
    return { dir: this.camera.dirToGround(screen), push: Math.min(1, len(screen)) };
  }

  /** The stick, as a screen direction up to 1 long; null once it's let go or back in the middle. */
  stick(v: Vec | null): void {
    const heading = v && len(v) > 0 ? this.toGround(v).dir : null;
    // Pushing it from rest means now: an attack in progress doesn't hold it back.
    if (heading && !this.heading) {
      this.swing = null;
      this.stale = false;
      this.sinceSent = Infinity;
    }
    this.heading = heading;
  }

  /** Returns false if there is nobody to attack. */
  pressAttack(button: AttackButton): boolean {
    const u = this.player;
    if (!u) return false;
    // Channeling artillery there is nothing to attack with: the big button fires a shot.
    const rite = riteOf(u);
    if (rite) return this.press(rite.slot);
    if (button !== 'any') this.lockId = null;
    const target = this.attackTarget(u, button, null);
    this.attack = { button, held: true, targetId: target?.id ?? null, push: null, ordered: false, patience: TAP_PATIENCE_SECONDS + u.attackCooldown };
    return !!target;
  }

  /** The attack button dragged, as a screen vector up to 1 long; null back in the middle. */
  dragAttack(v: Vec | null): void {
    if (this.attack) this.attack.push = v && this.toGround(v);
  }

  releaseAttack(): void {
    const attack = this.attack;
    const u = this.player;
    if (!attack) return;
    attack.held = false;
    if (!attack.push || !u) return;
    // Dragged onto someone: locks them, and attacks.
    const target = pickAttackToward(this.view, u, attack.push);
    attack.push = null;
    if (!target) return;
    this.lockId = attack.targetId = target.id;
    attack.button = 'any';
  }

  /** Returns false if it can't be used now. What needs no aiming goes off right here. */
  press(button: TouchButton): boolean {
    const u = this.player;
    if (!u) return false;
    if (button === 'potion') {
      if (!canDrinkPotion(u)) return false;
      this.send({ type: 'potion' });
      return true;
    }
    if (button === 'ward') return canPlaceWard(u) && this.startAim(button);
    if (!isAbilitySlot(button)) {
      if (u.summonerCooldowns[button] > 0) return false;
      if (u.summoners[button] === 'flash') return this.startAim(button);
      const target = summonerPoint(this.view, u, button, this.heading);
      if (target) this.send({ type: 'summoner', slot: button, target });
      return !!target;
    }

    if (!canSwap(this.view, u, button)) {
      const state = slotState(this.view, u, button);
      if (state?.look !== 'plain') return false;
      // Nearly ready is fine: the sim keeps it for a moment.
      if (state.wait && u.cooldowns[button] > SPELL_BUFFER_SECONDS) return false;
    }
    switch (touchStyle(this.view, u, button)) {
      case 'aim':
        return this.startAim(button);
      case 'charge':
        this.cast(button, this.abilityPoint(u, button));
        return this.startAim(button);
      case 'shot': {
        const target = tapPoint(this.view, u, button, null, this.lockId);
        if (target) this.cast(button, (this.shotAt = target));
        return !!target;
      }
      case 'press':
        this.cast(button, tapPoint(this.view, u, button, this.heading, this.lockId) ?? u.pos);
        return true;
    }
  }

  private startAim(button: TouchButton): boolean {
    this.aim = { button, push: null, canceled: false };
    return true;
  }

  /** The pressed button dragged, as a screen vector up to 1 long; `canceled` while the thumb is on the cancel button. */
  drag(button: TouchButton, v: Vec | null, canceled: boolean): void {
    if (this.aim?.button !== button) return;
    // Once aimed by hand it stays so: back in the middle it points where it last did.
    if (v) this.aim.push = this.toGround(v);
    this.aim.canceled = canceled;
  }

  /** Lets go of a button: what it was aiming goes off, unless it was canceled. Returns false with nobody to use it on. */
  release(button: TouchButton): boolean {
    const aim = this.aim;
    const u = this.player;
    if (aim?.button !== button) return true;
    const point = u && (isAbilitySlot(button) ? this.abilityPoint(u, button) : this.otherPoint(u, aim));
    this.aim = null;
    if (!u) return true;
    // A charge can't be taken back: it goes off wherever the thumb is.
    if (isAbilitySlot(button) && u.def.abilities[button]?.kind === 'arcanopulse') {
      if (chargingOf(u)) this.send({ type: 'cast', slot: button, target: point ?? u.pos, release: true });
      return true;
    }
    if (aim.canceled) return true;
    if (!point) return false;
    if (isAbilitySlot(button)) this.cast(button, point);
    else if (button === 'ward') this.send({ type: 'ward', target: point });
    else this.send({ type: 'summoner', slot: button as SummonerSlot, target: point });
    return true;
  }

  /** Whether the pressed button can still be taken back by sliding onto the cancel button. */
  get cancelable(): boolean {
    const u = this.player;
    const aim = this.aim;
    return !!u && !!aim && !(isAbilitySlot(aim.button) && u.def.abilities[aim.button]?.kind === 'arcanopulse');
  }

  /** A tap on the ground: where the next artillery shot lands, while channeling. */
  tapGround(screen: Vec): void {
    const u = this.player;
    const rite = u && riteOf(u);
    if (rite) this.cast(rite.slot, (this.shotAt = this.camera.screenToWorld(screen)));
  }

  /** Lets go of everything: the thumbs' release may never arrive here. Nothing is cast. */
  letGo(): void {
    this.heading = null;
    this.attack = null;
    this.aim = null;
    this.swing = null;
  }

  private cast(slot: AbilitySlot, target: Vec | null): void {
    const u = this.player;
    if (u) this.send({ type: 'cast', slot, target: target ?? u.pos });
  }

  // --- every frame --------------------------------------------------------

  update(dt: number): void {
    const u = this.player;
    this.sinceSent += dt;
    if (!u) {
      this.attack = this.aim = this.swing = null;
      this.lockId = this.hoverId = null;
      this.walking = false;
      return;
    }
    if (this.lockId !== null) {
      const locked = this.view.units.get(this.lockId);
      // Out of sight it stays locked; dead, gone or well out of range it doesn't.
      if (!locked || !this.view.isAlive(locked) || (this.view.canSee(u.team, locked) && !lockHolds(this.view, u, locked))) this.lockId = null;
    }
    const channeling = !!riteOf(u);
    if (channeling && !this.channeling) {
      this.stale = true;
      this.attack = this.swing = null;
    }
    if (!channeling) this.shotAt = null;
    this.channeling = channeling;

    // A charge nobody is holding (it started late, after the thumb had left) goes off by itself.
    const charge = chargingOf(u);
    if (charge && this.aim?.button !== charge.slot) this.send({ type: 'cast', slot: charge.slot, target: this.abilityPoint(u, charge.slot) ?? u.pos, release: true });

    if (!this.attacks(u, dt)) this.walks(u);

    const pointed = this.attack?.push ? pickAttackToward(this.view, u, this.attack.push) : null;
    this.hoverId = pointed?.id ?? (u.order.kind === 'attack' ? u.order.targetId : null) ?? this.lockId;
  }

  private attackTarget(u: Unit, button: AttackButton, currentId: number | null): Unit | null {
    const locked = this.lockId === null ? undefined : this.view.units.get(this.lockId);
    if (button === 'any' && lockHolds(this.view, u, locked)) return locked;
    const pick = pickAttack(this.view, u, button, this.priority);
    const current = currentId === null ? undefined : this.view.units.get(currentId);
    // Stays on who it's hitting, unless champions come first and one comes into range.
    if (!lockHolds(this.view, u, current) || outOfReach(u, current) > 0) return pick;
    return this.priority === 'champion' && pick && isChampion(pick) && !isChampion(current) && outOfReach(u, pick) <= 0 ? pick : current;
  }

  /** Gives the attack button's orders. Returns whether the stick has to wait, so that the hit goes out. */
  private attacks(u: Unit, dt: number): boolean {
    if (this.swing) {
      if (u.windup) {
        this.swing = { started: true, left: AFTER_HIT_SECONDS };
        return true;
      }
      if ((this.swing.left -= dt) > 0) return true;
      // It went out (or never could): a tap is done.
      if (this.attack && !this.attack.held) this.attack = null;
      this.swing = null;
    }
    const attack = this.attack;
    // A new order would throw away a spell waiting its turn.
    if (!attack || attack.push || u.postponed) return false;
    const target = this.attackTarget(u, attack.button, attack.targetId);
    attack.targetId = target?.id ?? null;
    if (!attack.held && (attack.patience -= dt) <= 0) this.attack = null;
    if (!target) return false;

    if (!this.heading) {
      // Standing: goes up to it and keeps hitting it, like a right-click.
      const { order } = u;
      // Held down, it lets a spell that is walking up to its target go first.
      const walkingToCast = attack.ordered && (order.kind === 'castMove' || order.kind === 'summonerMove');
      if (!walkingToCast && (order.kind !== 'attack' || order.targetId !== target.id || order.auto)) this.sendAttack(target);
      attack.ordered = true;
      if (!attack.held) this.attack = null;
      return false;
    }
    // Walking: keeps walking until a hit can go out, then stands still just for that.
    const ready = u.attackCooldown <= 0 && !u.cast && !u.dash && !u.postponed && !chargingOf(u) && !riteOf(u);
    if (!ready || outOfReach(u, target) > 0) return false;
    this.sendAttack(target);
    this.swing = { started: false, left: SWING_START_SECONDS };
    return true;
  }

  private sendAttack(target: Unit): void {
    this.send({ type: 'attack', targetId: target.id });
    this.walking = false;
    this.sinceSent = Infinity;
  }

  private walks(u: Unit): void {
    // A new order would throw away a spell waiting its turn, or end an artillery channel.
    if (u.postponed || (riteOf(u) && this.stale)) return;
    const dir = this.heading;
    if (!dir) {
      // Let go: stops here. Not with a Stop order, which would hold back auto-attacks.
      if (this.walking && u.order.kind === 'move') this.send({ type: 'move', target: { ...u.pos } });
      this.walking = false;
      this.sentDir = null;
      return;
    }
    const turned = !this.sentDir || dot(this.sentDir, dir) < TURN;
    if (this.sinceSent < (turned ? MIN_REPEAT_SECONDS : MAX_REPEAT_SECONDS)) return;
    this.send({ type: 'move', target: add(u.pos, scale(dir, WALK_AHEAD)) });
    this.walking = true;
    this.sentDir = dir;
    this.sinceSent = 0;
  }
}
