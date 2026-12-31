import {
  ABILITY_SLOTS,
  FOUNTAIN_RADIUS,
  SUMMONERS,
  SUMMONER_SLOTS,
  WARDING,
  atRank,
  igniteDamage,
  type AbilityDef,
  type AbilitySlot,
  type SummonerId,
  type SummonerSlot,
} from './defs';
import { add, clamp, dist, len, lerpVec, normalize, scale, sub, type Vec } from './math';
import { BRUSHES, brushAt } from './terrain';
import { bonusAttackDamage, canDrinkPotion, canPlaceWard, canRankUp, chargedRange, chargingOf, evasionOf, hasFury, isAirborne, isChampion, isMinion, isStructure, isStunned, mitigate, potionOf, readiedOf, recastOf, riteOf, stormStacks, type PlayerCommand, type Unit, type World } from './world';

export interface BotOptions {
  /** Seconds before it reacts to a skillshot it can see coming (from the start of the cast). */
  reaction: number;
  /** Chance it tries to dodge a given skillshot at all. */
  dodgeChance: number;
  /** Random aim offset, in world units, applied sideways to its skillshots. */
  aimError: number;
  /** How much of your current velocity it leads its skillshots by (0 = aims where you stand). */
  lead: number;
}

/** Ezreal's usual pair. */
export const BOT_SUMMONERS: Record<SummonerSlot, SummonerId> = { D: 'flash', F: 'heal' };
/** Below this share of health it heals, shields or flashes away. */
const LOW_HP = 0.3;

export const DEFAULT_BOT: BotOptions = { reaction: 0.25, dodgeChance: 0.6, aimError: 45, lead: 0.7 };

/** Decisions per second, roughly: a human-ish click rate rather than a perfect per-tick reflex. */
const THINK_SECONDS = 0.12;
const MELEE_RANGE = 300;
/** Extra clearance it aims for when sidestepping a missile. */
const DODGE_MARGIN = 35;
/** How far outside enemy turret range it keeps when it has to stay out. */
const TURRET_MARGIN = 120;
/** How far behind its frontmost minion it waits for the wave. */
const WAVE_SPACING = 300;
/** A foe last seen this close to a patch of brush went into it. */
const INTO_BRUSH = 100;
/** Seconds it remembers where it last saw the foe. */
const REMEMBERS = 6;

/**
 * Practice opponent that plays any champion through the same commands a player uses:
 * auto-attacks (orb-walking when ranged), casts its abilities by kind, and sidesteps
 * skillshots after a reaction delay, but not always, so it stays beatable. On a lane it
 * also farms minions and respects the enemy turret. It only knows what its side sees: when you
 * disappear into brush in front of it, it wards that brush if it can.
 */
export class PracticeBot {
  private thinkIn = 0;
  private strafeIn = 0;
  private strafeSide = 1;
  private time = 0;
  private foeVel: Vec = { x: 0, y: 0 };
  private lastFoePos: Vec | null = null;
  /** Where it last saw a foe now out of sight, until it stops looking for it. */
  private lostAt: { pos: Vec; time: number } | null = null;
  /** Threats already judged (dodge or not), so each skillshot is decided once. */
  private readonly judged = new Map<string, { dodge: boolean; at: number }>();

  constructor(
    private readonly world: World,
    private readonly selfId: number,
    private readonly foeId: number,
    private readonly rng: () => number = Math.random,
    private readonly options: BotOptions = DEFAULT_BOT,
  ) {}

  /** A potion once it has room for most of one, one at a time. Its fountain heals faster. */
  private usePotion(me: Unit): void {
    const home = this.world.fountains[me.team];
    if (potionOf(me) || !canDrinkPotion(me) || (home && dist(me.pos, home) <= FOUNTAIN_RADIUS)) return;
    if (me.hp / me.stats.maxHp < 0.65) this.issue({ type: 'potion' });
  }

  /**
   * Heal or Barrier when low with the foe close, Flash away when about to die, Ignite a foe
   * it can burn down (or that is low), Exhaust a foe that is winning the fight.
   */
  private useSummoners(me: Unit, foe: Unit): void {
    const hpShare = me.hp / me.stats.maxHp;
    const gap = dist(me.pos, foe.pos);
    for (const slot of SUMMONER_SLOTS) {
      if (me.summonerCooldowns[slot] > 0) continue;
      const id = me.summoners[slot];
      const cast = (target: Vec) => this.issue({ type: 'summoner', slot, target });
      switch (id) {
        case 'heal':
        case 'barrier':
          if (hpShare < LOW_HP && gap < 900) return cast(me.pos);
          break;
        case 'flash':
          if (hpShare < LOW_HP * 0.6 && gap < 500) return cast(add(me.pos, scale(normalize(sub(me.spawn, me.pos)), 1000)));
          break;
        case 'ignite':
          if (gap <= SUMMONERS.ignite.range && (foe.hp < igniteDamage(me.level) * 1.2 || foe.hp < foe.stats.maxHp * 0.35)) return cast(foe.pos);
          break;
        case 'exhaust':
          if (gap <= SUMMONERS.exhaust.range && hpShare < 0.5 && foe.hp > me.hp) return cast(foe.pos);
          break;
      }
    }
  }

  update(dt: number): void {
    if (this.world.result) return;
    this.time += dt;
    const me = this.world.units.get(this.selfId);
    const foe = this.world.units.get(this.foeId);
    if (!me || !foe) return;
    this.spendSkillPoints(me);
    // Its starting item: the one its champion suggests.
    if (!me.item) this.issue({ type: 'buy', item: me.def.starterItem ?? 'guardiansHorn' });
    const seesFoe = this.world.canSee(me.team, foe);
    if (seesFoe) this.trackFoe(foe, dt);
    else if (this.lastFoePos) {
      this.lostAt = { pos: this.lastFoePos, time: this.time };
      this.lastFoePos = null;
      this.foeVel = { x: 0, y: 0 };
    }
    if (!this.world.isAlive(me) || me.cast || me.dash) return;

    this.thinkIn -= dt;
    this.strafeIn -= dt;
    if (this.thinkIn > 0) return;
    this.thinkIn = THINK_SECONDS * (0.7 + this.rng() * 0.6);

    const laning = !!this.world.fountains[me.team];
    if (!seesFoe) {
      this.withoutFoe(me, laning);
      return;
    }
    this.lostAt = null;
    if (!this.world.isAlive(foe)) {
      if (laning) this.farm(me);
      else if (dist(me.pos, me.spawn) > 50) this.issue({ type: 'move', target: me.spawn });
      return;
    }
    // Summoner spells don't interrupt anything, so they never take the bot's turn.
    this.useSummoners(me, foe);
    this.usePotion(me);
    // Channeling artillery: stand still and keep firing (moving would end it).
    if (riteOf(me)) {
      this.fireRite(me, foe);
      return;
    }
    if (this.dodge(me)) return;
    // Charging a beam: let go once it reaches, or before it fizzles.
    if (chargingOf(me)) {
      this.releaseCharge(me, foe);
      return;
    }
    if (laning && this.avoidTurret(me)) return;
    const turret = this.enemyTurret(me);
    // A foe under its own turret is only worth poking, not diving.
    const foeSafe = !!turret && this.inTurretRange(turret, foe.pos, foe.def.radius);
    if (this.useAbility(me, foe, foeSafe)) return;
    if (laning && !this.shouldFight(me, foe, foeSafe)) {
      this.farm(me);
      return;
    }
    this.fight(me, foe);
  }

  /** The foe is somewhere out of sight: it finishes what it was casting, wards the brush the foe went into, and farms. */
  private withoutFoe(me: Unit, laning: boolean): void {
    this.usePotion(me);
    const rite = riteOf(me);
    if (rite) {
      // Nothing to shoot: walk off to end it once it may.
      const ability = me.def.abilities[rite.slot];
      if (ability?.kind === 'rite' && rite.elapsed > ability.rootTime) this.issue({ type: 'move', target: me.spawn });
      return;
    }
    if (this.dodge(me)) return;
    if (this.lostAt && this.time - this.lostAt.time > REMEMBERS) this.lostAt = null;
    const lost = this.lostAt?.pos;
    const charge = chargingOf(me);
    if (charge) {
      this.issue({ type: 'cast', slot: charge.slot, target: lost ?? me.pos, release: true });
      return;
    }
    if (lost) this.wardBrush(me, lost);
    if (laning) {
      if (!this.avoidTurret(me)) this.farm(me);
    } else if (lost && dist(me.pos, lost) > 50) this.issue({ type: 'move', target: lost });
  }

  /** Puts a ward in the brush the foe went into, if there is one in reach. */
  private wardBrush(me: Unit, lost: Vec): void {
    if (!canPlaceWard(me)) return;
    const inside = (b: (typeof BRUSHES)[number], p: Vec): Vec => ({
      x: clamp(p.x, b.x - b.width / 2 + 60, b.x + b.width / 2 - 60),
      y: clamp(p.y, b.y - b.height / 2 + 60, b.y + b.height / 2 - 60),
    });
    const brush = BRUSHES.findIndex((b) => dist(lost, inside(b, lost)) <= INTO_BRUSH + 60);
    if (brush < 0 || brush === brushAt(me.pos)) return;
    // The nearest of it, a little way in.
    const spot = inside(BRUSHES[brush], me.pos);
    if (dist(me.pos, spot) > WARDING.range) return;
    this.issue({ type: 'ward', target: spot });
    this.lostAt = null;
  }

  private issue(cmd: PlayerCommand): void {
    this.world.issue({ ...cmd, unitId: this.selfId });
  }

  /**
   * Like most players: the ultimate whenever it can, one rank in each basic ability first,
   * then max Q, then W (E for shadow champions, whose E is their wave clear).
   */
  private spendSkillPoints(me: Unit): void {
    const order: AbilitySlot[] = me.def.shadowMimics ? ['Q', 'E', 'W'] : ['Q', 'W', 'E'];
    // A dodging stance wins the first trade, so it comes first.
    const stance = order.find((slot) => me.def.abilities[slot]?.kind === 'counterStrike');
    const learn = stance ? [stance, ...order.filter((slot) => slot !== stance)] : order;
    while (me.skillPoints > 0) {
      const unlearned = learn.find((slot) => me.ranks[slot] === 0 && canRankUp(me, slot));
      const slot = canRankUp(me, 'R') ? 'R' : (unlearned ?? order.find((s) => canRankUp(me, s)));
      if (!slot) return;
      this.issue({ type: 'levelUp', slot });
    }
  }

  private cost(me: Unit, slot: AbilitySlot, ability: AbilityDef): number {
    return atRank(ability.manaCost, me.ranks[slot]);
  }

  private trackFoe(foe: Unit, dt: number): void {
    if (this.lastFoePos && dt > 0) {
      const v = scale(sub(foe.pos, this.lastFoePos), 1 / dt);
      // Teleports (blinks, respawns) aren't movement; ignore them.
      if (len(v) < 2000) this.foeVel = lerpVec(this.foeVel, v, 0.3);
    }
    this.lastFoePos = { ...foe.pos };
  }

  // --- dodging -------------------------------------------------------------

  /** Sidesteps the most urgent skillshot heading its way, if it decides to and can see it in time. */
  private dodge(me: Unit): boolean {
    for (const [key, j] of this.judged) if (this.time - j.at > 5) this.judged.delete(key);

    let best: { key: string; perp: Vec; needed: number; impactIn: number } | null = null;
    const consider = (key: string, origin: Vec, dir: Vec, width: number, speed: number, rangeLeft: number, seenFor: number, delay: number) => {
      const r = sub(me.pos, origin);
      const along = r.x * dir.x + r.y * dir.y;
      if (along < -me.def.radius || along > rangeLeft + me.def.radius) return;
      const cross = dir.x * r.y - dir.y * r.x;
      const clearance = width / 2 + me.def.radius + DODGE_MARGIN;
      if (Math.abs(cross) >= clearance) return;
      if (seenFor < this.options.reaction) return; // hasn't reacted yet
      let judged = this.judged.get(key);
      if (!judged) {
        judged = { dodge: this.rng() < this.options.dodgeChance, at: this.time };
        this.judged.set(key, judged);
      }
      if (!judged.dodge) return;
      const side = cross >= 0 ? 1 : -1;
      const impactIn = delay + Math.max(0, along) / speed;
      if (!best || impactIn < best.impactIn) {
        best = { key, perp: scale({ x: -dir.y, y: dir.x }, side), needed: clearance - Math.abs(cross), impactIn };
      }
    };

    for (const p of this.world.projectiles) {
      if (p.kind !== 'skillshot' || p.team === me.team || p.hitIds.includes(me.id) || !this.world.sees(me.team, p.pos)) continue;
      // It saw the cast telegraph before the missile left, so count that time too.
      consider(`p${p.id}`, p.pos, p.dir, p.width, p.speed, p.range - p.travelled, p.travelled / p.speed + 0.25, 0);
    }
    for (const u of this.world.units.values()) {
      if (u.team === me.team || !u.cast || !this.world.canSee(me.team, u)) continue;
      const ability = u.def.abilities[u.cast.slot];
      if (ability?.kind !== 'skillshot') continue;
      const castStart = Math.round((this.time - (u.cast.total - u.cast.remaining)) * 10);
      consider(`c${u.id}:${castStart}`, u.pos, u.cast.dir, ability.width, ability.speed, ability.range, u.cast.total - u.cast.remaining, u.cast.remaining);
    }
    if (!best) return false;
    const threat = best as { perp: Vec; needed: number; impactIn: number };

    // Walk out if there's time; otherwise burn a blink sideways if it has one.
    const walkTime = threat.needed / me.def.moveSpeed;
    if (walkTime > threat.impactIn) {
      const blink = this.readySlot(me, (a) => a.kind === 'blink');
      if (blink) {
        this.issue({ type: 'cast', slot: blink, target: add(me.pos, scale(threat.perp, 400)) });
        return true;
      }
    }
    this.issue({ type: 'move', target: add(me.pos, scale(threat.perp, threat.needed + 60)) });
    return true;
  }

  // --- abilities -----------------------------------------------------------

  private releaseCharge(me: Unit, foe: Unit): void {
    const charge = chargingOf(me)!;
    const ability = me.def.abilities[charge.slot];
    if (ability?.kind !== 'arcanopulse') return;
    const needed = dist(me.pos, foe.pos) + foe.def.radius * 0.3;
    const timeUp = charge.remaining < 0.4;
    if (chargedRange(me, ability) >= needed || timeUp || !this.world.isAlive(foe)) {
      this.issue({ type: 'cast', slot: charge.slot, target: this.aim(me, foe, Infinity, ability.castTime), release: true });
    }
  }

  private fireRite(me: Unit, foe: Unit): void {
    const rite = riteOf(me)!;
    const ability = me.def.abilities[rite.slot];
    if (ability?.kind !== 'rite' || rite.nextShotIn > 0) return;
    if (!this.world.isAlive(foe) || !this.world.isTargetable(foe) || dist(me.pos, foe.pos) > ability.range) {
      // Nothing to shoot: walk off to end it once it may.
      if (rite.elapsed > ability.rootTime) this.issue({ type: 'move', target: me.spawn });
      return;
    }
    this.issue({ type: 'cast', slot: rite.slot, target: this.aim(me, foe, Infinity, ability.delay) });
  }

  /** An enemy skillshot about to reach it, for a wind wall. */
  private incomingSkillshot(me: Unit): Vec | null {
    for (const p of this.world.projectiles) {
      if (p.kind !== 'skillshot' || p.team === me.team || p.hitIds.includes(me.id) || !this.world.sees(me.team, p.pos)) continue;
      const r = sub(me.pos, p.pos);
      const along = r.x * p.dir.x + r.y * p.dir.y;
      const cross = Math.abs(p.dir.x * r.y - p.dir.y * r.x);
      if (along > 0 && along < 700 && cross < p.width / 2 + me.def.radius + 20) return p.pos;
    }
    return null;
  }

  private readySlot(me: Unit, match: (a: AbilityDef) => boolean): AbilitySlot | null {
    for (const slot of ABILITY_SLOTS) {
      const a = me.def.abilities[slot];
      if (a && match(a) && me.ranks[slot] > 0 && me.cooldowns[slot] <= 0 && me.mana >= this.cost(me, slot, a)) return slot;
    }
    return null;
  }

  private ownShadow(me: Unit, slot: AbilitySlot) {
    return this.world.ownShadows(me).find((s) => s.slot === slot && !s.swapped);
  }

  /** Where to throw a missile so it meets a target moving like it is now, plus some human error. */
  private aim(me: Unit, foe: Unit, speed: number, castTime: number): Vec {
    const t = dist(me.pos, foe.pos) / speed + castTime;
    const lead = add(foe.pos, scale(this.foeVel, t * this.options.lead));
    const dir = normalize(sub(lead, me.pos));
    const error = (this.rng() * 2 - 1) * this.options.aimError;
    return add(lead, scale({ x: -dir.y, y: dir.x }, error));
  }

  /** Casts at most one ability per decision. Returns true if it did. */
  private useAbility(me: Unit, foe: Unit, foeSafe = false): boolean {
    // Never cancel its own attack: finish the windup first.
    if (me.windup) return false;
    const d = dist(me.pos, foe.pos);
    const myHp = me.hp / me.stats.maxHp;
    const foeHp = foe.hp / foe.stats.maxHp;
    const targetable = this.world.isTargetable(foe);

    for (const slot of ['R', 'W', 'E', 'Q'] as AbilitySlot[]) {
      const ability = me.def.abilities[slot];
      if (!ability || me.ranks[slot] <= 0) continue;

      // Recasts: swap to a shadow to escape when low, or to close in on a fleeing low target.
      if (ability.kind === 'shadow' || ability.kind === 'deathMark') {
        const shadow = this.ownShadow(me, slot);
        if (shadow) {
          const shadowToFoe = dist(shadow.pos, foe.pos);
          const escape = myHp < 0.3 && shadowToFoe > d + 150;
          const chase = ability.kind === 'shadow' && foeHp < 0.35 && shadowToFoe < d - 200;
          if (escape || chase) {
            this.issue({ type: 'cast', slot, target: shadow.pos });
            return true;
          }
          continue;
        }
      }

      // Second parts: dash to the mark, drink life, cripple a runner.
      const recast = recastOf(me, slot);
      if (recast) {
        if (this.useRecast(me, foe, slot, ability, recast.remaining, recast.targetId, foeSafe)) return true;
        continue;
      }

      // Already waiting on its next attack, or mid-stance.
      if (readiedOf(me)?.slot === slot || evasionOf(me)?.slot === slot) continue;
      if (me.cooldowns[slot] > 0 || me.mana < this.cost(me, slot, ability)) continue;
      const reach = me.def.attackRange + me.def.radius + foe.def.radius;
      switch (ability.kind) {
        case 'skillshot': {
          if (!targetable) break;
          const global = ability.range >= 5000;
          if (global) {
            // Save the big one for a kill, or a lucky long shot.
            const raw = atRank(ability.damage, me.ranks[slot]) + (ability.adRatio ?? 0) * me.stats.attackDamage;
            const damage = mitigate(raw, ability.damageType, foe, me);
            if (d > 2500 || (foe.hp > damage * 1.1 && !(foeHp < 0.4 && this.rng() < 0.1))) break;
          } else if (d > ability.range) {
            break;
          }
          this.issue({ type: 'cast', slot, target: this.aim(me, foe, ability.speed, ability.castTime) });
          return true;
        }
        case 'blink': {
          const away = normalize(sub(me.pos, foe.pos));
          if (myHp < 0.35 && d < 500) {
            this.issue({ type: 'cast', slot, target: add(me.pos, scale(away, ability.range)) });
            return true;
          }
          const blinkReach = ability.range + reach;
          const bolt = ability.bolt ? mitigate(atRank(ability.bolt.damage, me.ranks[slot]), ability.bolt.damageType, foe, me) : 0;
          const finish = bolt + mitigate(me.stats.attackDamage, 'physical', foe, me);
          if (targetable && !foeSafe && foe.hp <= finish && d <= blinkReach && myHp > 0.4) {
            this.issue({ type: 'cast', slot, target: foe.pos });
            return true;
          }
          break;
        }
        case 'shadow': {
          // Send the shadow in to set up its copies when the follow-up is ready.
          const followUp = me.def.shadowMimics?.some((s) => s !== slot && me.cooldowns[s] <= 0);
          if (!targetable || foeSafe || !followUp || d > ability.range + 600) break;
          const toward = normalize(sub(foe.pos, me.pos));
          this.issue({ type: 'cast', slot, target: add(me.pos, scale(toward, Math.min(ability.range, Math.max(0, d - 150)))) });
          return true;
        }
        case 'area': {
          const shadowReach = ability.shadowRadius ?? ability.radius;
          const fromShadow = me.def.shadowMimics?.includes(slot) && this.world.ownShadows(me).some((s) => dist(s.pos, foe.pos) <= shadowReach);
          if (targetable && (d <= ability.radius || fromShadow)) {
            this.issue({ type: 'cast', slot, target: foe.pos });
            return true;
          }
          break;
        }
        case 'steelTempest': {
          if (!targetable) break;
          const tornado = stormStacks(me) >= ability.stacksForTornado;
          const range = tornado ? ability.tornado.range : ability.range;
          if (d > range + (tornado ? 0 : foe.def.radius * 0.5)) break; // the thrust reaches to an edge
          this.issue({ type: 'cast', slot, target: this.aim(me, foe, tornado ? ability.tornado.speed : Infinity, ability.castTime) });
          return true;
        }
        case 'windWall': {
          const threat = this.incomingSkillshot(me);
          if (!threat) break;
          this.issue({ type: 'cast', slot, target: threat });
          return true;
        }
        case 'sweepingBlade': {
          // Dash in to fight, or onto the foe to finish it; never twice through the same one.
          const swept = foe.statuses.some((st) => st.kind === 'sweptBy' && st.sourceId === me.id);
          if (!targetable || foeSafe || swept || d > ability.range || d < 250) break;
          if (myHp < 0.4 || (foeHp > 0.6 && me.cooldowns.Q > 0)) break;
          this.issue({ type: 'cast', slot, target: foe.pos });
          return true;
        }
        case 'lastBreath': {
          if (!isChampion(foe) || !isAirborne(foe) || d > ability.range) break;
          this.issue({ type: 'cast', slot, target: foe.pos });
          return true;
        }
        case 'arcanopulse': {
          if (!targetable || d > ability.maxRange + foe.def.radius * 0.5) break;
          this.issue({ type: 'cast', slot, target: foe.pos });
          return true;
        }
        case 'eye': {
          if (!targetable || d > ability.range + ability.radius * 0.5) break;
          this.issue({ type: 'cast', slot, target: this.aim(me, foe, Infinity, ability.castTime + ability.delay) });
          return true;
        }
        case 'rite': {
          // Sieging from afar: when the foe is hurt, or it is safe to stand still for a while.
          if (!targetable || d > 3000 || d < 700 || myHp < 0.35 || foeHp > 0.6) break;
          this.issue({ type: 'cast', slot, target: foe.pos });
          return true;
        }
        case 'sonicWave': {
          if (!targetable || d > ability.range) break;
          this.issue({ type: 'cast', slot, target: this.aim(me, foe, ability.speed, ability.castTime) });
          return true;
        }
        case 'safeguard': {
          // A shield when trading or hurt (it has no allies to leap to in a duel).
          if (d > 500 || myHp > 0.75) break;
          this.issue({ type: 'cast', slot, target: me.pos });
          return true;
        }
        case 'tempest': {
          if (!targetable || d > ability.radius) break;
          this.issue({ type: 'cast', slot, target: me.pos });
          return true;
        }
        case 'dragonsRage': {
          const raw = atRank(ability.damage, me.ranks[slot]) + ability.bonusAdRatio * bonusAttackDamage(me);
          const kick = mitigate(raw, ability.damageType, foe, me);
          if (!targetable || !isChampion(foe) || d > ability.range) break;
          if (foe.hp > kick * 1.1 && foeHp > 0.45) break;
          this.issue({ type: 'cast', slot, target: foe.pos });
          return true;
        }
        case 'empower':
        case 'rend': {
          // Ready it as it gets into reach, right after an attack when it can: it resets the attack timer.
          if (!targetable || d > reach + ability.rangeBonus + 80) break;
          this.issue({ type: 'cast', slot, target: foe.pos });
          return true;
        }
        case 'cull': {
          const near = (u: Unit) => u.team !== me.team && !isStructure(u) && this.world.canTarget(me, u) && dist(me.pos, u.pos) <= ability.radius;
          const crowd = [...this.world.units.values()].filter((u) => isMinion(u) && near(u)).length;
          // On the foe, or on a wave to build Fury (never spending it there).
          if (!(targetable && near(foe)) && (crowd < 3 || hasFury(me))) break;
          this.issue({ type: 'cast', slot, target: foe.pos });
          return true;
        }
        case 'slice': {
          if (myHp < 0.25 && d < 500) {
            this.issue({ type: 'cast', slot, target: add(me.pos, scale(normalize(sub(me.pos, foe.pos)), ability.dashDistance)) });
            return true;
          }
          if (!targetable || foeSafe || myHp < 0.35 || d > ability.dashDistance + 80 || (d < 200 && foeHp > 0.4)) break;
          this.issue({ type: 'cast', slot, target: foe.pos });
          return true;
        }
        case 'dominus': {
          if (!targetable || foeSafe || d > 500 || (foeHp > 0.75 && myHp > 0.6)) break;
          this.issue({ type: 'cast', slot, target: foe.pos });
          return true;
        }
        case 'counterStrike': {
          // Up as the fight starts: in reach, or about to leap in.
          const leaping = d < 700 && !foeSafe && myHp > 0.35 && !!this.readySlot(me, (a) => a.kind === 'leapStrike');
          if (!targetable || (d > ability.radius && !leaping)) break;
          this.issue({ type: 'cast', slot, target: foe.pos });
          return true;
        }
        case 'leapStrike': {
          if (!targetable || foeSafe || myHp < 0.35 || d > ability.range || (d < reach && foeHp > 0.4)) break;
          this.issue({ type: 'cast', slot, target: foe.pos });
          return true;
        }
        case 'grandmaster': {
          if (!targetable || d > ability.radius || (foeHp > 0.75 && myHp > 0.6)) break;
          this.issue({ type: 'cast', slot, target: foe.pos });
          return true;
        }
        case 'deathMark': {
          const comboReady = me.cooldowns.Q <= 0 || me.cooldowns.E <= 0;
          if (targetable && !foeSafe && d <= ability.range && (foeHp < 0.7 || comboReady) && myHp > 0.25) {
            this.issue({ type: 'cast', slot, target: foe.pos });
            return true;
          }
          break;
        }
      }
    }
    return false;
  }

  private useRecast(me: Unit, foe: Unit, slot: AbilitySlot, ability: AbilityDef, left: number, targetId: number | null, foeSafe: boolean): boolean {
    if (ability.kind === 'counterStrike') {
      // Strike before the foe slips out of it, or once it has dodged enough; otherwise it goes off by itself.
      const gap = dist(me.pos, foe.pos);
      const worth = gap < ability.radius && (gap > ability.radius - 120 || (evasionOf(me)?.dodged ?? 0) >= 3);
      if (worth) this.issue({ type: 'cast', slot, target: foe.pos });
      return worth;
    }
    if (ability.kind === 'slice') {
      const gap = dist(me.pos, foe.pos);
      const low = me.hp / me.stats.maxHp < 0.3;
      if (low || foeSafe) {
        this.issue({ type: 'cast', slot, target: me.spawn });
        return true;
      }
      // Back through the foe to stay on it, to strip its armor, or before the window closes; not while it is stunned in reach.
      if (gap > ability.dashDistance + 80 || (isStunned(foe) && gap < 250) || (gap < 250 && !hasFury(me) && left > 0.6)) return false;
      this.issue({ type: 'cast', slot, target: foe.pos });
      return true;
    }
    if (me.mana < (ability.kind === 'sonicWave' || ability.kind === 'safeguard' || ability.kind === 'tempest' ? atRank(ability.recastCost, me.ranks[slot]) : Infinity)) return false;
    const d = dist(me.pos, foe.pos);
    const foeHp = foe.hp / foe.stats.maxHp;
    const myHp = me.hp / me.stats.maxHp;
    const go = () => {
      this.issue({ type: 'cast', slot, target: me.pos });
      return true;
    };
    switch (ability.kind) {
      case 'sonicWave': {
        // Only chases a marked champion, and not under its turret.
        if (targetId !== foe.id || foeSafe || myHp < 0.3) return false;
        const reach = me.def.attackRange + me.def.radius + foe.def.radius;
        return d > reach || foeHp < 0.6 || left < 0.4 ? go() : false;
      }
      case 'safeguard':
        return d < 400 || left < 0.3 ? go() : false;
      case 'tempest': {
        const marked = foe.statuses.some((s) => s.kind === 'tempestMark' && s.sourceId === me.id);
        if (!marked || d > ability.recastRange) return false;
        return d > 250 || left < 0.5 ? go() : false;
      }
    }
    return false;
  }

  // --- auto-attacks and spacing ----------------------------------------------

  private fight(me: Unit, foe: Unit): void {
    if (!this.world.isTargetable(foe)) return;
    const reach = me.def.attackRange + me.def.radius + foe.def.radius;
    const d = dist(me.pos, foe.pos);
    const attacking = me.order.kind === 'attack' && me.order.targetId === foe.id;

    if (me.def.attackRange < MELEE_RANGE) {
      // Melee: stick to the target; the attack order chases and swings.
      if (!attacking) this.issue({ type: 'attack', targetId: foe.id });
      return;
    }

    // Ranged: attack when the timer is up, then use the backswing to reposition (orb-walk).
    if (me.windup) return; // never cancel its own windup
    if (me.attackCooldown <= 0 && d <= reach + 150) {
      if (!attacking) this.issue({ type: 'attack', targetId: foe.id });
      return;
    }
    if (this.strafeIn <= 0 || attacking) {
      if (this.strafeIn <= 0) {
        this.strafeSide = this.rng() < 0.5 ? -1 : 1;
        this.strafeIn = 0.5 + this.rng() * 0.7;
      }
      const away = normalize(sub(me.pos, foe.pos));
      const perp = { x: -away.y, y: away.x };
      const radial = clamp(reach * 0.9 - d, -250, 250); // drift toward ~90% of attack reach
      const step = add(scale(perp, this.strafeSide * 120), scale(away, radial));
      this.issue({ type: 'move', target: this.outsideTurret(me, add(me.pos, step)) });
    }
  }

  // --- laning: turrets and minions -----------------------------------------------

  private enemyTurret(me: Unit): Unit | null {
    let best: Unit | null = null;
    for (const u of this.world.units.values()) {
      if (u.team === me.team || !isStructure(u) || !this.world.isAlive(u)) continue;
      if (!best || dist(me.pos, u.pos) < dist(me.pos, best.pos)) best = u;
    }
    return best;
  }

  /** Whether a unit of radius `radius` at `pos` is inside the turret's attack range. */
  private inTurretRange(turret: Unit, pos: Vec, radius: number, margin = 0): boolean {
    return dist(turret.pos, pos) <= turret.def.attackRange + turret.def.radius + radius + margin;
  }

  /** Moves a point it wants to walk to back out of enemy turret range. */
  private outsideTurret(me: Unit, p: Vec): Vec {
    const turret = this.enemyTurret(me);
    if (!turret || !this.inTurretRange(turret, p, me.def.radius, TURRET_MARGIN)) return p;
    const side = me.team === 'blue' ? -1 : 1;
    const edge = turret.def.attackRange + turret.def.radius + me.def.radius + TURRET_MARGIN;
    return { x: turret.pos.x + side * edge, y: p.y };
  }

  /** Steps out of enemy turret range when the turret is shooting it, or has none of its minions to shoot instead. */
  private avoidTurret(me: Unit): boolean {
    const turret = this.enemyTurret(me);
    if (!turret || !this.inTurretRange(turret, me.pos, me.def.radius, 40)) return false;
    const onMe = turret.order.kind === 'attack' && turret.order.targetId === me.id;
    const tanks = [...this.world.units.values()].some(
      (u) => u.team === me.team && isMinion(u) && this.world.isAlive(u) && this.inTurretRange(turret, u.pos, u.def.radius),
    );
    if (!onMe && tanks) return false;
    this.issue({ type: 'move', target: this.outsideTurret(me, me.pos) });
    return true;
  }

  /** Trades when the foe is close and not hiding under its turret; otherwise farms. */
  private shouldFight(me: Unit, foe: Unit, foeSafe: boolean): boolean {
    if (foeSafe || !this.world.isTargetable(foe)) return false;
    const reach = me.def.attackRange + me.def.radius + foe.def.radius;
    const chase = foe.hp / foe.stats.maxHp < 0.3 ? 600 : 250;
    return dist(me.pos, foe.pos) <= reach + chase;
  }

  /** Last-hits minions it can kill in one attack, otherwise pushes the lowest one in reach, otherwise follows its wave. */
  private farm(me: Unit): void {
    if (me.windup) return;
    const reach = (u: Unit) => me.def.attackRange + me.def.radius + u.def.radius;
    const minions = [...this.world.units.values()]
      .filter((u) => u.team !== me.team && isMinion(u) && this.world.canTarget(me, u))
      .sort((a, b) => a.hp - b.hp);
    const target =
      minions.find((m) => m.hp <= mitigate(me.stats.attackDamage, 'physical', m, me) && dist(me.pos, m.pos) <= reach(m) + 200) ??
      minions.find((m) => dist(me.pos, m.pos) <= reach(m));
    if (target) {
      if (me.order.kind !== 'attack' || me.order.targetId !== target.id) this.issue({ type: 'attack', targetId: target.id });
      return;
    }

    // Wait just behind its own wave, or in front of its turret when there is none.
    const ahead = me.team === 'blue' ? 1 : -1;
    const allies = [...this.world.units.values()].filter((u) => u.team === me.team && isMinion(u) && this.world.isAlive(u));
    let spot: Vec;
    if (allies.length) {
      const front = allies.reduce((a, b) => (b.pos.x * ahead > a.pos.x * ahead ? b : a));
      spot = { x: front.pos.x - ahead * WAVE_SPACING, y: front.pos.y };
    } else {
      const home = [...this.world.units.values()].find((u) => u.team === me.team && isStructure(u));
      spot = home ? { x: home.pos.x + ahead * 500, y: home.pos.y } : me.spawn;
    }
    spot = this.outsideTurret(me, spot);
    if (dist(me.pos, spot) > 80) this.issue({ type: 'move', target: spot });
  }
}
