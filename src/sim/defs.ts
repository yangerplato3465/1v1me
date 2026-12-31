/** Simulation rate. The authoritative server ticks at this rate too. */
export const TICK_RATE = 30;
/** The map is one mid lane running left (blue base) to right (red base), walled in top and bottom. */
export const WORLD_SIZE = { width: 8000, height: 1500 };
export const LANE_Y = WORLD_SIZE.height / 2;
export const RESPAWN_SECONDS = 3;
/** Gold for killing a champion (LoL's base kill gold). */
export const CHAMPION_BOUNTY = 300;

/**
 * How a lane match is won: the first of these ends it. First blood: the first champion to
 * die (to anything) loses. First turret: the first turret to fall loses. CS: the first
 * champion to last-hit this many minions wins. Forfeit: leaving a match in progress loses it.
 */
export const CS_TO_WIN = 50;
export type WinReason = 'firstBlood' | 'firstTurret' | 'cs' | 'forfeit';

type Sides<T> = { blue: T; red: T };

/** Where each side's champion spawns, respawns and heals. */
export const FOUNTAINS: Sides<{ x: number; y: number }> = {
  blue: { x: 400, y: LANE_Y },
  red: { x: WORLD_SIZE.width - 400, y: LANE_Y },
};
/** Standing this close to your own fountain heals, like LoL's fountain. */
export const FOUNTAIN_RADIUS = 550;
/** Fraction of max health and mana restored per second in the fountain. */
export const FOUNTAIN_REGEN = 0.1;
/** Where minion waves appear, just outside each base. */
export const MINION_SPAWNS: Sides<{ x: number; y: number }> = {
  blue: { x: 800, y: LANE_Y },
  red: { x: WORLD_SIZE.width - 800, y: LANE_Y },
};
export const TURRET_POSITIONS: Sides<{ x: number; y: number }> = {
  blue: { x: 1700, y: LANE_Y },
  red: { x: WORLD_SIZE.width - 1700, y: LANE_Y },
};

/**
 * Skillshot missiles fly at about knee height, in world units (drawing only). Low, because the
 * slanted camera shows anything in the air further up the screen than the floor it hits.
 */
export const MISSILE_HEIGHT = 32;

/**
 * Wave rules from the LoL wiki (patch 26.x), except that the first wave comes early: 0:10
 * here (0:30 in LoL), so practice gets going sooner. Waves come every 30 s, every 25 s from 14:00 and every 20 s from 30:00. A wave walks out one minion
 * at a time, 0.792 s apart: melee, then siege, then casters. A siege minion joins wave 3
 * and every 3rd wave after, every 2nd from 14:00 and every wave from 25:00. From 14:00 a
 * wave with a siege minion has one melee fewer; from 30:00 every wave has one caster fewer.
 */
export const WAVES = {
  firstAt: 10,
  /** [from game time, seconds between waves] */
  interval: [
    [0, 30],
    [14 * 60, 25],
    [30 * 60, 20],
  ] as [number, number][],
  /** Seconds between minions of one wave leaving the base. */
  spawnSpacing: 0.792,
  /** [from game time, a siege minion every Nth wave] */
  siegeEvery: [
    [0, 3],
    [14 * 60, 2],
    [25 * 60, 1],
  ] as [number, number][],
  melee: 3,
  casters: 3,
  fewerMeleeWithSiegeFrom: 14 * 60,
  fewerCastersFrom: 30 * 60,
};

export const ABILITY_SLOTS = ['Q', 'W', 'E', 'R'] as const;
export type AbilitySlot = (typeof ABILITY_SLOTS)[number];

// --- levels and experience -----------------------------------------------------
// From the LoL wiki: Experience (champion), Champion ability and Champion statistic.

export const MAX_LEVEL = 18;
/** Champions on the lane start at this level, with this many skill points to spend. */
export const START_LEVEL = 1;
/** What the creator of a code room can choose instead. */
export const START_LEVELS = [1, 3, 6] as const;
export type StartLevel = (typeof START_LEVELS)[number];
/** Total experience needed to reach each level (index 0 = level 1). */
export const XP_FOR_LEVEL = [
  0, 280, 660, 1140, 1720, 2400, 3180, 4060, 5040, 6120, 7300, 8580, 9960, 11440, 13020, 14700, 16480, 18360,
];
/** Ultimates can be learned and ranked up only at these levels. */
export const ULTIMATE_LEVELS = [6, 11, 16];
export const BASIC_MAX_RANK = 5;
export const ULTIMATE_MAX_RANK = 3;
/** Minion experience goes to enemy champions this close to where it died. */
export const MINION_XP_RANGE = 1500;
/** Champion kill experience goes to enemy champions this close (and always to the killer). */
export const CHAMPION_XP_RANGE = 1600;
/** Each champion's share of a minion's experience, by how many champions share it. */
export const XP_SHARE = [1, 0.65, 0.433, 0.325, 0.26, 0.217];
/**
 * Experience for killing a champion, by its level. The wiki gives 42 at level 1 and 990 at
 * level 18; the levels between are the commonly cited table and unconfirmed.
 */
export const CHAMPION_KILL_XP = [42, 114, 144, 174, 204, 234, 308, 392, 486, 590, 640, 690, 740, 790, 840, 890, 940, 990];

/** A value that changes with ability rank (index 0 = rank 1), or one value for every rank. */
export type Ranked = number | readonly number[];

export const atRank = (value: Ranked, rank: number): number =>
  typeof value === 'number' ? value : value[Math.min(value.length, Math.max(1, rank)) - 1];

/** Per-level growth of a champion's stats; regen is per second, attack speed a bonus fraction. */
export interface StatGrowth {
  maxHp: number;
  maxMana: number;
  hpRegen: number;
  manaRegen: number;
  attackDamage: number;
  attackSpeed: number;
  armor: number;
  magicResist: number;
}

/** LoL's growth curve: the total gained by level n, for a growth stat of g. */
export const growthAt = (g: number, level: number): number => g * (level - 1) * (0.7025 + 0.0175 * (level - 1));

/** Armor reduces physical damage and magic resist reduces magic damage; nothing reduces true damage. */
export type DamageType = 'physical' | 'magic' | 'true';

/**
 * LoL's armor and magic resist formula, the share of damage that gets through: 100 / (100 + resist),
 * so each point is worth 1% more effective health. Below 0 it amplifies damage instead, up to double.
 */
export const damageMultiplier = (resist: number): number => (resist >= 0 ? 100 / (100 + resist) : 2 - 100 / (100 - resist));

/** A mark left on a unit; the caster's next attack or ability on it detonates it. */
export interface MarkEffect {
  duration: number;
  detonateDamage: Ranked;
  damageType: DamageType;
  /** Mana restored when an ability (not an attack) detonates it, on top of that ability's cost. */
  abilityManaRefund: number;
}

/** Extra effects when an ability hits an enemy. */
export interface OnAbilityHit {
  /** Seconds taken off all of the caster's ability cooldowns. */
  reduceCooldowns?: number;
  /** Marks the target instead of detonating an existing mark. */
  mark?: MarkEffect;
}

interface AbilityBase {
  name: string;
  cooldown: Ranked;
  manaCost: Ranked;
  /** Seconds the caster is rooted before the ability takes effect. */
  castTime: number;
}

interface DamagingAbility extends AbilityBase {
  damageType: DamageType;
}

export interface SkillshotAbility extends DamagingAbility {
  kind: 'skillshot';
  /** Passes through minions and only collides with champions. */
  championsOnly?: boolean;
  /** Damage to minions instead of `damage` (LoL's global ults deal less to them). */
  minionDamage?: Ranked;
  /** Extra damage as a fraction of the caster's total attack damage. */
  adRatio?: number;
  /** Extra damage as a fraction of the attack damage gained from items. */
  bonusAdRatio?: number;
  range: number;
  speed: number;
  /** Missile width; a hit lands when it passes within width/2 of a unit's edge. */
  width: number;
  damage: Ranked;
  /** True: stops on the first enemy. False: passes through, hitting each enemy once. */
  stopsAtFirstHit: boolean;
  /** Damage to each enemy after the first, for piercing missiles (default: same as `damage`). */
  subsequentDamage?: Ranked;
  onHit?: OnAbilityHit;
  /** Extra damage as a fraction of the caster's ability power. */
  apRatio?: number;
  /** Counts as a basic attack for dodging (LoL's Mystic Shot against Counter Strike). */
  dodgeable?: boolean;
  /** Stuns the enemy hit, longer the further the missile flew (LoL's Shocking Orb). */
  stun?: { min: number; max: number; perUnit: number };
  /** Its side sees this far around the missile as it flies. */
  sight?: number;
}

/**
 * A charged beam (LoL's Arcanopulse). The first cast starts charging: the caster may walk,
 * slowed more and more, but not attack or cast. Its range grows from `minRange` to `maxRange`
 * over `chargeTime`. Recasting releases it: the caster stands still for `castTime`, then the
 * beam hits every enemy in the line. Held past `maxHold`, it fizzles and refunds part of the cost.
 */
export interface ArcanopulseAbility extends DamagingAbility {
  kind: 'arcanopulse';
  minRange: number;
  maxRange: number;
  chargeTime: number;
  maxHold: number;
  /** Self-slow at full charge; it ramps up from 0 with the range. */
  maxSlow: number;
  width: number;
  damage: Ranked;
  apRatio: number;
  /** Fraction of the mana cost refunded when the charge fizzles. */
  fizzleRefund: number;
}

/**
 * A ground-targeted blast that lands after a delay (LoL's Eye of Destruction). Enemies in the
 * center take more damage and a stronger slow, which decays to the outer slow.
 */
export interface EyeAbility extends DamagingAbility {
  kind: 'eye';
  range: number;
  /** Both measured to the center of whoever is hit. */
  radius: number;
  centerRadius: number;
  delay: number;
  damage: Ranked;
  apRatio: number;
  centerMultiplier: number;
  slow: number;
  centerSlow: Ranked;
  slowDuration: number;
  /** Its side sees this far around where it lands, for a moment. */
  sight: number;
}

/**
 * A long channel (LoL's Rite of the Arcane): rooted at first, the caster recasts to call down
 * artillery anywhere in `range`. Each shot lands after `delay`; each one that hits a champion
 * makes the later ones stronger. Moving after `rootTime` ends it; ending it without firing
 * refunds part of the cooldown.
 */
export interface RiteAbility extends DamagingAbility {
  kind: 'rite';
  range: number;
  shots: Ranked;
  duration: number;
  /** Seconds from the start of the channel to the first possible shot, and between shots. */
  firstShotDelay: number;
  shotInterval: number;
  /** Seconds a shot spends in the air. */
  delay: number;
  /** Measured to the center of whoever is hit, not to their edge. */
  radius: number;
  damage: Ranked;
  apRatio: number;
  /** Bonus per champion hit for the later shots, plus a share of ability power per stack. */
  stackDamage: Ranked;
  stackApRatio: number;
  rootTime: number;
  /** Fraction of the cooldown refunded when the channel ends with no shot fired. */
  unusedRefund: number;
}

/**
 * A two-part strike (LoL's Sonic Wave / Resonating Strike). The first cast throws a missile
 * that marks the first enemy hit. Within `markDuration`, recasting dashes to the mark and hits
 * harder the more health it is missing. The cooldown starts with the first cast.
 */
export interface SonicWaveAbility extends DamagingAbility {
  kind: 'sonicWave';
  range: number;
  speed: number;
  width: number;
  damage: Ranked;
  bonusAdRatio: number;
  markDuration: number;
  recastCost: Ranked;
  /** The recast reaches marks this far away. */
  recastRange: number;
  dashSpeed: number;
  dashSpeedMoveRatio: number;
  /** The recast deals up to this much more (as a fraction) against a target missing all its health. */
  missingHpBonus: number;
}

/**
 * Dash to an ally and shield (LoL's Safeguard / Iron Will). With no ally under the cursor it
 * shields the caster where it stands. Within `recastWindow`, recasting grants omnivamp.
 */
export interface SafeguardAbility extends AbilityBase {
  kind: 'safeguard';
  range: number;
  dashSpeed: number;
  dashSpeedMoveRatio: number;
  shield: Ranked;
  apRatio: number;
  shieldDuration: number;
  recastWindow: number;
  recastCost: Ranked;
  /** Healing from all damage dealt, as a fraction, for `vampDuration`. */
  vamp: Ranked;
  vampDuration: number;
}

/**
 * A stomp around the caster that marks everything it hits (LoL's Tempest / Cripple). Within
 * `recastWindow`, recasting slows every marked enemy within `recastRange`; the slow fades out.
 */
export interface TempestAbility extends DamagingAbility {
  kind: 'tempest';
  radius: number;
  damage: Ranked;
  /** Of total attack damage. */
  adRatio: number;
  markDuration: number;
  recastWindow: number;
  /** Seconds after the stomp before the second part can be cast. */
  recastDelay: number;
  recastCost: Ranked;
  recastRange: number;
  slow: Ranked;
  slowDuration: number;
}

/**
 * A kick that launches an enemy champion away (LoL's Dragon's Rage): rooted for the cast, then
 * airborne and flung `knockDistance` over `knockTime`. Enemies it crashes into take the same
 * damage and are knocked up.
 */
export interface DragonsRageAbility extends DamagingAbility {
  kind: 'dragonsRage';
  range: number;
  damage: Ranked;
  bonusAdRatio: number;
  knockDistance: number;
  knockTime: number;
  airborne: number;
  collisionRadius: number;
  collisionKnockup: number;
}

export interface BlinkAbility extends AbilityBase {
  kind: 'blink';
  /** Maximum teleport distance; aiming further blinks this far in that direction. */
  range: number;
  /** Homing bolt fired on landing at the nearest enemy in range, preferring ones you marked. */
  bolt?: {
    range: number;
    speed: number;
    damage: Ranked;
    damageType: DamageType;
    /** Seconds its target is revealed. It needn't be in sight to be hit. */
    reveals: number;
  };
}

/**
 * Sends out a shadow that dashes to the target point and copies the caster's mimicked
 * abilities from where it stands. Recasting swaps places with it, once.
 */
export interface ShadowAbility extends AbilityBase {
  kind: 'shadow';
  range: number;
  dashSpeed: number;
  duration: number;
  /** Resource restored (once per cast) when the caster and a shadow hit the same enemy with one ability. */
  sharedHitRefund: Ranked;
}

/** Instant damage in a circle around the caster and each of its shadows; one hit per enemy per cast. */
export interface AreaAbility extends DamagingAbility {
  kind: 'area';
  /** Out from the caster to the center of whoever is hit. */
  radius: number;
  /** The same for each shadow's copy, when it differs. */
  shadowRadius?: number;
  damage: Ranked;
  /** Slow on enemies hit by a shadow's copy; the stronger amount when hit by two or more. */
  shadowSlow?: { amount: Ranked; enhancedAmount: Ranked; duration: number };
  /** Seconds off another ability's cooldown per enemy hit by the caster's own copy. */
  cooldownRefund?: { slot: AbilitySlot; seconds: number };
}

/**
 * Unit-targeted assassination: untargetable, a short wait, a dash to just behind the target,
 * then a mark that detonates for a share of the damage dealt to it meanwhile. A shadow
 * stays at the cast position, and recasting swaps with it, once.
 */
export interface DeathMarkAbility extends DamagingAbility {
  kind: 'deathMark';
  /** Center to center. */
  range: number;
  dashTime: number;
  /** How far past the target the dash ends. */
  landBehind: number;
  markDuration: number;
  /** Detonation base damage, as a fraction of the caster's total attack damage. */
  adRatio: number;
  /** Fraction of the damage dealt to the marked target that the detonation repeats. */
  storedPct: Ranked;
  shadowDuration: number;
  /** The swap recast is unavailable in the shadow's final seconds. */
  recastCutoff: number;
}

/**
 * A quick sword thrust in a line. Each cast that hits builds a stack; with enough stacks the
 * next cast throws a whirlwind skillshot that knocks enemies airborne instead. Cast during
 * a dash, it cuts a circle around where the dash ends. Bonus attack speed shortens its
 * cooldown and cast time.
 */
export interface SteelTempestAbility extends DamagingAbility {
  kind: 'steelTempest';
  /** Thrust length from the caster's center, and its full width. */
  range: number;
  width: number;
  damage: Ranked;
  /** Extra damage as a fraction of the caster's total attack damage. */
  adRatio: number;
  /** Stacks needed for the whirlwind, and how long they last. */
  stacksForTornado: number;
  stackDuration: number;
  tornado: { range: number; speed: number; width: number; knockup: number };
  /** Radius of the circle cut when cast during a dash. */
  dashRadius: number;
  /** Cooldown shrinks by this fraction per 100% bonus attack speed, up to `maxHaste`. */
  attackSpeedHaste: number;
  maxHaste: number;
  /** Cast time shrinks by this fraction of `castTime` per 100% bonus attack speed, down to these floors. */
  castTimeHaste: number;
  minCastTime: { thrust: number; tornado: number };
}

/** A wall in front of the caster that destroys enemy missiles (not turret shots) that cross it. */
export interface WindWallAbility extends AbilityBase {
  kind: 'windWall';
  width: Ranked;
  /** How far in front of the caster's center the wall stands. */
  distance: number;
  duration: number;
  /** Its side sees this far around the wall while it stands. */
  sight: number;
}

/**
 * Dashes a fixed distance through a targeted enemy (not turrets), hitting it. Each dash
 * makes the next one hit harder for a while; the same enemy can't be dashed through again
 * for a few seconds.
 */
export interface SweepingBladeAbility extends DamagingAbility {
  kind: 'sweepingBlade';
  /** Center to center. */
  range: number;
  dashDistance: number;
  /** Dash speed: base plus a share of the caster's move speed. */
  dashSpeed: number;
  dashSpeedMoveRatio: number;
  damage: Ranked;
  /** Extra damage as a fraction of the caster's bonus attack damage. */
  bonusAdRatio: number;
  /** Each recent dash adds this fraction of base damage, up to `maxStacks`. */
  stackBonus: number;
  maxStacks: number;
  stackDuration: number;
  /** Seconds before the same enemy can be dashed through again. */
  targetCooldown: Ranked;
}

/**
 * Blinks behind an airborne enemy champion in range and holds it in the air, cutting it; the
 * damage lands as they come down. The caster can't act either, and comes out with full Flow.
 */
export interface LastBreathAbility extends DamagingAbility {
  kind: 'lastBreath';
  range: number;
  damage: Ranked;
  bonusAdRatio: number;
  /** Seconds the target is held in the air (and the caster busy) after the blink. LoL: 1. */
  suspend: number;
}

/** An ability that readies the next basic attack. It resets the attack timer, and its cooldown starts once the attack lands (or the time runs out). */
interface ReadiedAttack extends DamagingAbility {
  /** Seconds the attack stays ready. */
  duration: number;
  /** Extra attack range while it is ready. */
  rangeBonus: number;
}

/** The next basic attack, or the next Leap Strike, deals bonus magic damage (LoL's Empower). */
export interface EmpowerAbility extends ReadiedAttack {
  kind: 'empower';
  damage: Ranked;
  apRatio: number;
  /** Share of the bonus damage that structures take. */
  vsStructures: number;
}

/**
 * The next basic attack becomes a flurry that stuns (LoL's Ruthless Predator): two strikes, or
 * three with enough Fury, which also break the target's shields and stun for longer. The
 * attacker stands still for `lockout` while striking. It doesn't go off on structures.
 */
export interface RendAbility extends ReadiedAttack {
  kind: 'rend';
  /** Wind-up of the readied attack, whatever the attack speed. */
  windup: number;
  strikes: number;
  furyStrikes: number;
  /** Seconds between strikes. */
  strikeInterval: number;
  /** Per strike, plus `adRatio` of total attack damage. */
  damage: Ranked;
  adRatio: number;
  stun: number;
  furyStun: number;
  lockout: number;
  /** Fury for striking a champion, on top of each strike's own. */
  championFury: number;
}

/** A swing around the caster that heals for each enemy hit (LoL's Cull the Meek); more of both with enough Fury. */
export interface CullAbility extends DamagingAbility {
  kind: 'cull';
  radius: number;
  /** Radius while the champion's transformation (Dominus) is on. */
  dominusRadius: number;
  damage: Ranked;
  bonusAdRatio: number;
  furyDamage: Ranked;
  furyBonusAdRatio: number;
  /** Healing per enemy that isn't a champion, and per champion; `healCap` limits one cast. */
  heal: Ranked;
  healBonusAdRatio: number;
  championHeal: Ranked;
  championHealBonusAdRatio: number;
  healCap: Ranked;
  /** With Fury, healing is multiplied by this, and the cap by the next. */
  furyHealMultiplier: number;
  furyHealCapMultiplier: number;
  /** Fury per enemy hit (none on the Fury version), up to `furyCap` per cast. */
  fury: number;
  championFury: number;
  furyCap: number;
  /** After it, no attacks, dash or ultimate for this long. */
  lockout: number;
}

/**
 * A dash of fixed length that cuts everything in its path (LoL's Slice and Dice). Hitting
 * someone allows a second dash within `recastWindow`; with enough Fury that one hits harder
 * and strips armor.
 */
export interface SliceAbility extends DamagingAbility {
  kind: 'slice';
  dashDistance: number;
  dashSpeed: number;
  dashSpeedMoveRatio: number;
  recastWindow: number;
  damage: Ranked;
  bonusAdRatio: number;
  furyDamage: Ranked;
  furyBonusAdRatio: number;
  /** Share of the target's armor the Fury version takes away, for `shredDuration`. */
  armorShred: Ranked;
  shredDuration: number;
  fury: number;
  championFury: number;
  furyCap: number;
}

/** A transformation (LoL's Dominus): bonus health, reach and size, Fury over time, and damage to everyone near. */
export interface DominusAbility extends DamagingAbility {
  kind: 'dominus';
  duration: number;
  bonusHp: Ranked;
  rangeBonus: number;
  fury: number;
  furyPerSecond: number;
  radius: number;
  tickInterval: number;
  /** Per tick. */
  damage: Ranked;
  bonusAdRatio: number;
  apRatio: number;
  /** How much bigger the champion is drawn. */
  size: number;
}

/** Leaps to any unit but a structure, hitting it if it is an enemy (LoL's Leap Strike). Self-cast abilities work in mid-air. */
export interface LeapStrikeAbility extends DamagingAbility {
  kind: 'leapStrike';
  range: number;
  dashSpeed: number;
  damage: Ranked;
  bonusAdRatio: number;
}

/**
 * Dodges every basic attack (not turrets') and shrugs off part of champions' area damage for
 * `duration`, then strikes everyone around, stunning them (LoL's Counter Strike). It can be
 * ended early after `minTime`. Each attack dodged makes the strike hit harder.
 */
export interface CounterStrikeAbility extends DamagingAbility {
  kind: 'counterStrike';
  duration: number;
  minTime: number;
  /** Share of champions' area ability damage ignored. */
  areaReduction: number;
  radius: number;
  damage: Ranked;
  apRatio: number;
  /** Plus this share of each target's max health. */
  maxHpPct: number;
  perDodge: number;
  maxDodges: number;
  stun: number;
}

/**
 * Passive, once learned: every third basic attack in a row deals bonus magic damage. Active: a
 * swing around the caster; if it hits a champion he gains armor and magic resist, and while it
 * lasts every second attack carries the bonus (LoL's Grandmaster-at-Arms). He can walk during the cast.
 */
export interface GrandmasterAbility extends DamagingAbility {
  kind: 'grandmaster';
  /** Bonus damage of the empowered attack. */
  attackDamage: Ranked;
  attackApRatio: number;
  vsStructures: number;
  /** Plain attacks before each empowered one, normally and while active. */
  attacks: number;
  activeAttacks: number;
  stackDuration: number;
  radius: number;
  damage: Ranked;
  apRatio: number;
  duration: number;
  armor: Ranked;
  armorBonusAdRatio: number;
  /** For each champion hit after the first. */
  armorPerExtra: Ranked;
  armorPerExtraBonusAdRatio: number;
  /** Magic resist gained, as a share of the armor. */
  magicResistShare: number;
  size: number;
}

/** Every ability kind. New kinds get added to this union. */
export type AbilityDef =
  | SkillshotAbility
  | BlinkAbility
  | ShadowAbility
  | AreaAbility
  | DeathMarkAbility
  | SteelTempestAbility
  | WindWallAbility
  | SweepingBladeAbility
  | LastBreathAbility
  | ArcanopulseAbility
  | EyeAbility
  | RiteAbility
  | SonicWaveAbility
  | SafeguardAbility
  | TempestAbility
  | DragonsRageAbility
  | EmpowerAbility
  | RendAbility
  | CullAbility
  | SliceAbility
  | DominusAbility
  | LeapStrikeAbility
  | CounterStrikeAbility
  | GrandmasterAbility;

/** Abilities that hit an area rather than one target, for what weakens area damage. */
export const isAreaAbility = (a: AbilityDef): boolean =>
  a.kind === 'skillshot' ? !a.stopsAtFirstHit : ['area', 'arcanopulse', 'eye', 'rite', 'tempest', 'steelTempest', 'cull', 'slice', 'dominus', 'counterStrike', 'grandmaster'].includes(a.kind);

/** What an ability's hits deal. */
export const damageTypeOf = (ability: AbilityDef): DamageType =>
  ability.kind === 'blink' ? (ability.bolt?.damageType ?? 'magic') : 'damageType' in ability ? ability.damageType : 'physical';

/** Each enemy hit by an ability grants a stack of bonus attack speed, refreshing the duration. */
export interface AbilityHitAttackSpeedPassive {
  kind: 'abilityHitAttackSpeed';
  name: string;
  /** Bonus attack speed per stack, as a fraction (0.1 = +10%). */
  perStack: number;
  maxStacks: number;
  duration: number;
}

/** Auto-attacks on a target below a health threshold deal a % of its max health, once per target per cooldown. */
export interface ExecuteAttackPassive {
  kind: 'executeAttacks';
  name: string;
  hpThreshold: number;
  /** [from champion level, fraction of max health] */
  maxHpPctByLevel: [number, number][];
  perTargetCooldown: number;
  damageType: DamageType;
}

/**
 * Flow: the resource bar fills as the champion moves. When it is full, the next damage from
 * an enemy champion spends it all on a short shield, which soaks that hit first.
 */
export interface FlowShieldPassive {
  kind: 'flowShield';
  name: string;
  /** [from champion level, units moved per point of Flow] */
  unitsPerFlow: [number, number][];
  /** Shield at levels 1 and 18; it grows along the stat growth curve in between. */
  shield: [number, number];
  shieldDuration: number;
}

/**
 * Every `cooldown` seconds the next basic attack restores mana (double against champions).
 * Kills take time off the cooldown. It doesn't go off at full mana.
 */
export interface ManaSurgePassive {
  kind: 'manaSurge';
  name: string;
  cooldown: number;
  /** Mana restored by level (1-18) against minions and structures. */
  restore: number[];
  championMultiplier: number;
  killReduction: number;
}

/**
 * After each ability, the next `attacks` basic attacks within `duration` gain bonus attack
 * speed and restore energy: the first `energy[i][1]`, the second `energy[i][2]`.
 */
export interface FlurryPassive {
  kind: 'flurry';
  name: string;
  attackSpeed: number;
  attacks: number;
  duration: number;
  /** [from champion level, first attack, second attack] */
  energy: [number, number, number][];
}

/** Each basic attack adds a stack of bonus attack speed; they fall off one at a time once he stops (LoL's Relentless Assault). */
export interface AttackStacksPassive {
  kind: 'attackStacks';
  name: string;
  /** [from champion level, bonus attack speed per stack] */
  perStack: [number, number][];
  maxStacks: number;
  duration: number;
  /** Seconds between stacks falling off after that. */
  falloff: number;
}

/**
 * Fury: attacks and abilities fill the bar, faster while badly hurt, and it drains out of
 * combat. With `cost` of it, the next basic ability spends that for a stronger version (LoL's Reign of Anger).
 */
export interface FuryPassive {
  kind: 'fury';
  name: string;
  perAttack: number;
  /** Below this share of health, all Fury gained is multiplied by 1 + `lowHpBonus`. */
  lowHp: number;
  lowHpBonus: number;
  cost: number;
  combatSeconds: number;
  /** Fury lost per second out of combat. */
  decayPerSecond: number;
}

export type PassiveDef =
  | AbilityHitAttackSpeedPassive
  | ExecuteAttackPassive
  | FlowShieldPassive
  | ManaSurgePassive
  | FlurryPassive
  | AttackStacksPassive
  | FuryPassive;

/** Champions are played; minions and turrets are run by the lane (see lane.ts); champions place wards. */
export type UnitKind = 'champion' | 'minion' | 'turret' | 'ward';

/** Rules only turrets have. */
export interface TurretRules {
  /** Each shot that hits a champion makes later shots deal this much more, as a fraction of base. */
  heatPerShot: number;
  maxHeatStacks: number;
  /** The heat wears off this long after the last shot at a champion (switching targets keeps it). */
  heatResetSeconds: number;
  /** Damage multiplier on basic attacks from melee champions. */
  meleeChampionDamageTaken: number;
  /** Share of the target's armor its shots ignore. */
  armorPenetration: number;
  /** Bulwark: falling to each of these shares of its health adds `resist` armor and magic resist for `seconds`. */
  bulwark: { thresholds: readonly number[]; resist: number; seconds: number };
  /** From this time on it loses armor and magic resist every minute, down to 0. */
  resistDecay: { from: number; perMinute: number };
}

/** How a minion's attacks scale against each kind of target. */
export interface MinionRules {
  /** Multiplier on damage to champions. */
  vsChampions: number;
  /** Multiplier on damage to turrets. */
  vsStructures: number;
  /** Bonus damage to other minions, as a fraction of their current health. */
  vsMinionsCurrentHp: number;
}

/** A unit's stats. Despite the name it also describes minions and turrets (see `kind`). */
export interface ChampionDef {
  id: string;
  name: string;
  /** Default: champion. */
  kind?: UnitKind;
  /** Gold to whoever lands the killing blow. */
  bounty?: number;
  /** Turret shots at this unit deal this fraction of its max health instead of the turret's damage (minions). */
  turretDamagePct?: number;
  turret?: TurretRules;
  minion?: MinionRules;
  /** Gameplay radius (hitbox): used for attack range, skillshot collision and spacing. LoL's typical value is 65. */
  radius: number;
  moveSpeed: number;
  /** Radians per second. LoL champions turn almost instantly, which is a big part of the snappy feel. */
  turnRate: number;
  maxHp: number;
  /** Mana or energy, per `resource`. Ability costs (`manaCost`) spend it. */
  maxMana: number;
  resource?: 'mana' | 'energy' | 'flow' | 'fury';
  hpRegen: number;
  manaRegen: number;
  /** Edge to edge, as in LoL: 550 reaches 550 + both radii (680 between centers at radius 65). */
  attackRange: number;
  /** Base attacks per second, before bonus attack speed. */
  attackSpeed: number;
  /** Fraction of the attack period spent winding up. Moving during it cancels the attack. */
  windupPct: number;
  attackDamage: number;
  /** Reduces physical damage taken (see `damageMultiplier`). */
  armor: number;
  /** Reduces magic damage taken. */
  magicResist: number;
  /** The starting item it suggests (and the practice bot buys). */
  starterItem?: string;
  /** 0 = melee (instant hit when the windup completes). */
  attackProjectileSpeed: number;
  passive?: PassiveDef;
  abilities: Partial<Record<AbilitySlot, AbilityDef>>;
  /** Abilities this champion's shadows copy when it casts them. */
  shadowMimics?: AbilitySlot[];
  /** Stat gains per level; none means the unit doesn't level (minions, turrets). */
  growth?: StatGrowth;
  /** Experience to nearby enemy champions when it dies (minions). */
  xp?: number;
}

/** Stats an item adds. Ability haste shortens cooldowns: cooldown × 100 / (100 + haste). */
export interface ItemStats {
  attackDamage?: number;
  abilityPower?: number;
  maxHp?: number;
  abilityHaste?: number;
  /** Healing from basic attack damage, as a fraction. */
  lifeSteal?: number;
}

/**
 * Each player picks one starting item at the start of the match, from Howling Abyss's
 * Guardian's items (LoL patch 26.24 values, unchanged since 14.12; see research_notes/ARAM
 * starting items). They cost 950 of ARAM's 1400 starting gold, and only one can be owned.
 */
export interface StarterItem {
  id: string;
  name: string;
  cost: number;
  stats: ItemStats;
  /** Recovery, per 5 s: health, mana, or (Orb) health instead for champions without mana. */
  recovery?: { hp?: number; mana?: number; hpWithoutMana?: number };
  /** Undaunted: damage blocked from each champion attack or ability, before armor and magic resist. Not true damage. */
  block?: number;
}

export const STARTER_ITEMS: readonly StarterItem[] = [
  { id: 'guardiansBlade', name: "Guardian's Blade", cost: 950, stats: { attackDamage: 30, maxHp: 150, abilityHaste: 15 } },
  { id: 'guardiansHammer', name: "Guardian's Hammer", cost: 950, stats: { attackDamage: 25, maxHp: 150, lifeSteal: 0.05 } },
  {
    id: 'guardiansOrb',
    name: "Guardian's Orb",
    cost: 950,
    stats: { abilityPower: 50, maxHp: 150 },
    recovery: { mana: 10, hpWithoutMana: 15 },
  },
  {
    id: 'guardiansHorn',
    name: "Guardian's Horn",
    cost: 950,
    stats: { maxHp: 150 },
    recovery: { hp: 20 },
    block: 15,
  },
];

/**
 * LoL's Health Potion (patch 26.24): 120 health over 15 s, in ticks of 4 every half second.
 * Every champion starts with two; there is no shop to buy more from.
 */
export const POTION = { heal: 120, duration: 15, ticks: 30, cooldown: 1, startWith: 2 };

/**
 * LoL's Stealth Ward trinket (wiki, patch 26.03 numbers). Two charges can never have more than
 * LoL's limit of three wards standing, so there is no rule for a fourth.
 */
export const WARDING = {
  range: 625,
  charges: 2,
  /** Seconds to get a charge back, and that a ward stands, from level 1 to 18 on both champions' average level. */
  recharge: [210, 90],
  duration: [90, 120],
  /** Seconds between two placements. */
  cooldown: 2,
  /** Seconds the enemy sees it: once placed, and again each time someone leaps to it. */
  seen: 2,
} as const;

/**
 * LoL's sight (wiki: Sight, Brush). Everyone on a side shares what any of them sees; distances are
 * center to center. A basic attack or a spell aimed at someone, from out of the enemy's sight, shows
 * them the attacker and `reveal.radius` around it for a while.
 */
export const SIGHT = {
  champion: 1350,
  turret: 1350,
  minion: 1200,
  ward: 900,
  /** Around its own fountain. */
  base: 1350,
  reveal: { radius: 300, seconds: 2 },
  /** How long a blast lights up where it landed ("briefly" on the wiki). */
  blastSeconds: 1,
} as const;

/** What `range` (level 1 to 18) comes to at this average level. */
export const atAverageLevel = ([first, last]: readonly [number, number], level: number): number =>
  first + ((last - first) * (level - 1)) / (MAX_LEVEL - 1);

export const ITEMS: Record<string, StarterItem> = Object.fromEntries(STARTER_ITEMS.map((i) => [i.id, i]));

/** The original prototype champion: a plain ranged attacker with one skillshot, and no resistances. */
export const MARKSMAN: ChampionDef = {
  id: 'marksman',
  name: 'Marksman',
  radius: 35,
  moveSpeed: 330,
  turnRate: 25,
  maxHp: 600,
  maxMana: 300,
  hpRegen: 3,
  manaRegen: 6,
  attackRange: 550,
  attackSpeed: 0.75,
  windupPct: 0.2,
  attackDamage: 60,
  armor: 0,
  magicResist: 0,
  attackProjectileSpeed: 2000,
  abilities: {
    Q: {
      kind: 'skillshot',
      name: 'Piercing Arrow',
      damageType: 'physical',
      cooldown: 4,
      manaCost: 40,
      castTime: 0.25,
      range: 1100,
      speed: 1700,
      width: 60,
      damage: 90,
      stopsAtFirstHit: true,
    },
  },
};

/**
 * A poke marksman whose kit mirrors Ezreal's mechanics (level 1, rank 1 numbers from the
 * LoL wiki, with 60 AD and no bonus AD/AP). Names are original; Riot's are trademarks.
 */
export const WAYFINDER: ChampionDef = {
  id: 'wayfinder',
  starterItem: 'guardiansBlade',
  name: 'Wayfinder',
  radius: 65,
  moveSpeed: 325,
  turnRate: 25,
  maxHp: 600,
  maxMana: 375,
  hpRegen: 0.8,
  manaRegen: 1.7,
  attackRange: 550,
  attackSpeed: 0.625,
  windupPct: 0.18839,
  attackDamage: 60, // Ezreal's
  armor: 24,
  magicResist: 33,
  attackProjectileSpeed: 2000,
  growth: { maxHp: 102, maxMana: 70, hpRegen: 0.13, manaRegen: 0.2, attackDamage: 3.75, attackSpeed: 0.025, armor: 4.2, magicResist: 1.1 },
  passive: { kind: 'abilityHitAttackSpeed', name: 'Spell Momentum', perStack: 0.1, maxStacks: 5, duration: 6 },
  abilities: {
    Q: {
      kind: 'skillshot',
      name: 'Arcane Bolt',
      damageType: 'physical',
      cooldown: [5.5, 5.25, 5, 4.75, 4.5],
      manaCost: [28, 31, 34, 37, 40],
      castTime: 0.25,
      range: 1200,
      speed: 2000,
      width: 120,
      damage: [20, 45, 70, 95, 120],
      adRatio: 1.3,
      stopsAtFirstHit: true,
      dodgeable: true, // Mystic Shot applies on-hit effects, so it can be dodged
      onHit: { reduceCooldowns: 1.5 },
    },
    W: {
      kind: 'skillshot',
      name: 'Rune Orb',
      damageType: 'magic',
      cooldown: 8,
      manaCost: 50,
      castTime: 0.25,
      range: 1200,
      speed: 1700,
      width: 160,
      damage: 0,
      stopsAtFirstHit: true,
      championsOnly: true,
      onHit: { mark: { duration: 4, detonateDamage: [80, 135, 190, 245, 300], damageType: 'magic', abilityManaRefund: 60 } },
    },
    E: {
      kind: 'blink',
      name: 'Phase Step',
      cooldown: [26, 23, 20, 17, 14],
      manaCost: 70,
      castTime: 0.25,
      range: 475,
      bolt: { range: 750, speed: 2000, damage: [80, 130, 180, 230, 280], damageType: 'magic', reveals: 1 },
    },
    R: {
      kind: 'skillshot',
      name: 'Skyline Barrage',
      damageType: 'magic',
      cooldown: [120, 105, 90],
      manaCost: 100,
      castTime: 1,
      range: 5000, // map-wide
      speed: 2000,
      width: 320,
      damage: [350, 600, 850],
      bonusAdRatio: 1.1,
      apRatio: 1.2,
      stopsAtFirstHit: false,
      minionDamage: [150, 225, 300], // against minions and non-epic monsters
      sight: 650,
    },
  },
};

/**
 * A melee assassin whose kit mirrors Zed's mechanics (level 1, rank 1 numbers from the LoL
 * wiki, with 63 AD and no bonus AD). Names are original; Riot's are trademarks.
 */
export const SHADEBLADE: ChampionDef = {
  id: 'shadeblade',
  starterItem: 'guardiansBlade',
  name: 'Shadeblade',
  radius: 65,
  moveSpeed: 345,
  turnRate: 25,
  maxHp: 654,
  maxMana: 200,
  resource: 'energy',
  hpRegen: 1.4, // 7 per 5 s
  manaRegen: 10, // 50 energy per 5 s
  attackRange: 125,
  attackSpeed: 0.651,
  windupPct: 0.19759,
  attackDamage: 63, // Zed's
  armor: 32,
  magicResist: 29,
  attackProjectileSpeed: 0,
  growth: { maxHp: 99, maxMana: 0, hpRegen: 0.13, manaRegen: 0, attackDamage: 3.4, attackSpeed: 0.033, armor: 4.7, magicResist: 2.05 },
  passive: {
    kind: 'executeAttacks',
    name: 'Prey on the Weak',
    hpThreshold: 0.5,
    // The wiki lists 5% / 7.5% / 10% "based on level"; the breakpoints (7, 17) are Zed's usual ones.
    maxHpPctByLevel: [
      [1, 0.05],
      [7, 0.075],
      [17, 0.1],
    ],
    perTargetCooldown: 10,
    damageType: 'magic',
  },
  shadowMimics: ['Q', 'E'],
  abilities: {
    Q: {
      kind: 'skillshot',
      name: 'Night Star',
      damageType: 'physical',
      cooldown: 6,
      manaCost: [75, 70, 65, 60, 55],
      castTime: 0.25,
      range: 925,
      speed: 1700,
      width: 100,
      damage: [80, 120, 160, 200, 240],
      subsequentDamage: [48, 72, 96, 120, 144],
      stopsAtFirstHit: false,
    },
    W: {
      kind: 'shadow',
      name: 'Echo Shadow',
      cooldown: [20, 19, 18, 17, 16],
      manaCost: [40, 35, 30, 25, 20],
      castTime: 0,
      range: 650,
      dashSpeed: 2500,
      duration: 5.25,
      sharedHitRefund: [30, 35, 40, 45, 50],
    },
    E: {
      kind: 'area',
      name: 'Umbral Slash',
      damageType: 'physical',
      cooldown: [5, 4.5, 4, 3.5, 3],
      manaCost: 40,
      castTime: 0,
      radius: 315,
      shadowRadius: 290,
      damage: [70, 92.5, 115, 137.5, 160],
      shadowSlow: { amount: [0.2, 0.25, 0.3, 0.35, 0.4], enhancedAmount: [0.3, 0.375, 0.45, 0.525, 0.6], duration: 1.5 },
      cooldownRefund: { slot: 'W', seconds: 3 },
    },
    R: {
      kind: 'deathMark',
      name: 'Final Mark',
      damageType: 'physical',
      cooldown: [120, 110, 100],
      manaCost: 0,
      castTime: 0.6, // untargetable wait before the dash
      range: 625,
      dashTime: 0.35,
      landBehind: 125,
      markDuration: 3,
      adRatio: 1, // 100% AD
      storedPct: [0.25, 0.4, 0.55],
      shadowDuration: 9,
      recastCutoff: 1.25,
    },
  },
};

/**
 * A wandering swordsman whose kit mirrors Yasuo's mechanics (level 1, rank 1 numbers from
 * the LoL wiki, with 60 AD and no bonus AD besides items). Names are original; Riot's are
 * trademarks. Yasuo's doubled critical strike chance is left out: there are no crits yet.
 * His resource is Flow, filled by walking (see the passive), so his abilities cost nothing.
 */
export const EXILED_BLADE: ChampionDef = {
  id: 'exiledblade',
  starterItem: 'guardiansHammer',
  name: 'Exiled Blade',
  radius: 65,
  moveSpeed: 345,
  turnRate: 25,
  maxHp: 590,
  maxMana: 100,
  resource: 'flow',
  hpRegen: 1.3, // 6.5 per 5 s
  manaRegen: 0,
  attackRange: 175,
  attackSpeed: 0.697,
  windupPct: 0.22,
  attackDamage: 60, // Yasuo's
  armor: 32,
  magicResist: 32,
  attackProjectileSpeed: 0,
  growth: { maxHp: 110, maxMana: 0, hpRegen: 0.18, manaRegen: 0, attackDamage: 2.5, attackSpeed: 0.035, armor: 4.6, magicResist: 2.05 },
  passive: {
    kind: 'flowShield',
    name: 'Wanderer\'s Resolve',
    unitsPerFlow: [
      [1, 59],
      [7, 52.5],
      [13, 46],
    ],
    shield: [125, 600],
    shieldDuration: 1,
  },
  abilities: {
    Q: {
      kind: 'steelTempest',
      name: 'Gale Thrust',
      damageType: 'physical',
      cooldown: 4,
      manaCost: 0,
      castTime: 0.35,
      range: 450,
      width: 80,
      damage: [20, 45, 70, 95, 120],
      adRatio: 1,
      stacksForTornado: 2,
      stackDuration: 6,
      tornado: { range: 1150, speed: 1200, width: 180, knockup: 0.9 },
      dashRadius: 215,
      // LoL: cooldown 1% less per 1.67% bonus attack speed, at most 66.7% less (from 111% bonus).
      attackSpeedHaste: 1 / 1.67,
      maxHaste: 2 / 3,
      // LoL: cast time 0.035 s less per 24% bonus attack speed, to 0.175 s (thrust) or 0.28 s (whirlwind).
      castTimeHaste: 0.035 / 0.24 / 0.35,
      minCastTime: { thrust: 0.175, tornado: 0.28 },
    },
    W: {
      kind: 'windWall',
      name: 'Squall Wall',
      cooldown: [25, 23, 21, 19, 17],
      manaCost: 0,
      castTime: 0,
      width: [320, 390, 460, 530, 600],
      distance: 300, // LoL: it drifts out to about 300 in front of him
      duration: 4,
      sight: 450,
    },
    E: {
      kind: 'sweepingBlade',
      name: 'Drifting Cut',
      damageType: 'magic',
      cooldown: [0.5, 0.4, 0.3, 0.2, 0.1],
      manaCost: 0,
      castTime: 0,
      range: 475,
      dashDistance: 475,
      dashSpeed: 750,
      dashSpeedMoveRatio: 0.6,
      damage: [70, 85, 100, 115, 130],
      bonusAdRatio: 0.2,
      stackBonus: 0.25,
      maxStacks: 4,
      stackDuration: 5,
      targetCooldown: [10, 9, 8, 7, 6],
    },
    R: {
      kind: 'lastBreath',
      name: 'Final Gale',
      damageType: 'physical',
      cooldown: [70, 50, 30],
      manaCost: 0,
      castTime: 0,
      range: 1400,
      damage: [200, 350, 500],
      bonusAdRatio: 1.5,
      suspend: 2,
    },
  },
};

// --- lane units -------------------------------------------------------------
// Stats at the start of the game, from the LoL wiki (patch 26.x). LoL minions upgrade every
// 90 s and turret damage grows by the minute; neither is modeled yet.

const minion = (def: Omit<ChampionDef, 'kind' | 'turnRate' | 'maxMana' | 'manaRegen' | 'hpRegen' | 'moveSpeed' | 'armor' | 'magicResist' | 'abilities'>): ChampionDef => ({
  kind: 'minion',
  moveSpeed: 350,
  turnRate: 25,
  maxMana: 0,
  hpRegen: 0,
  manaRegen: 0,
  // LoL minions start with neither. Only melee minions gain armor (up to 20), from the upgrades that aren't modeled.
  armor: 0,
  magicResist: 0,
  abilities: {},
  ...def,
});

/** LoL minions deal 60% damage to champions and structures. */
const MINION_VS_CHAMPIONS = 0.6;

export const MELEE_MINION = minion({
  id: 'minion-melee',
  name: 'Melee minion',
  radius: 48,
  maxHp: 465,
  attackRange: 110,
  attackSpeed: 1.25,
  windupPct: 0.25,
  attackDamage: 11,
  attackProjectileSpeed: 0,
  bounty: 20,
  xp: 62,
  turretDamagePct: 0.45,
  minion: { vsChampions: MINION_VS_CHAMPIONS, vsStructures: 0.6, vsMinionsCurrentHp: 0.02 },
});

export const CASTER_MINION = minion({
  id: 'minion-caster',
  name: 'Caster minion',
  radius: 48,
  maxHp: 284,
  attackRange: 550,
  attackSpeed: 0.667,
  windupPct: 0.25,
  attackDamage: 21,
  attackProjectileSpeed: 650,
  bounty: 14,
  xp: 31,
  turretDamagePct: 0.7,
  minion: { vsChampions: MINION_VS_CHAMPIONS, vsStructures: 0.6, vsMinionsCurrentHp: 0.035 },
});

export const SIEGE_MINION = minion({
  id: 'minion-siege',
  name: 'Siege minion',
  radius: 65,
  maxHp: 835,
  attackRange: 300,
  attackSpeed: 1,
  windupPct: 0.25,
  attackDamage: 37.5,
  attackProjectileSpeed: 1200,
  bounty: 50,
  xp: 75,
  turretDamagePct: 0.14,
  minion: { vsChampions: MINION_VS_CHAMPIONS, vsStructures: 0.84, vsMinionsCurrentHp: 0.05 },
});

/** LoL's turret range is 750 from its center to the target's edge. */
const TURRET_RANGE = 750;
const TURRET_RADIUS = 88.4;

export const OUTER_TURRET: ChampionDef = {
  id: 'turret-outer',
  name: 'Outer turret',
  kind: 'turret',
  radius: TURRET_RADIUS,
  moveSpeed: 0,
  turnRate: 100,
  maxHp: 9000,
  maxMana: 0,
  hpRegen: 0,
  manaRegen: 0,
  attackRange: TURRET_RANGE - TURRET_RADIUS, // world.ts measures range edge to edge
  attackSpeed: 0.833,
  windupPct: 0.15,
  attackDamage: 182,
  armor: 60,
  magicResist: 60,
  attackProjectileSpeed: 1200,
  bounty: 50,
  turret: {
    heatPerShot: 0.5,
    maxHeatStacks: 3,
    heatResetSeconds: 5,
    meleeChampionDamageTaken: 1.2,
    armorPenetration: 0.3,
    // LoL: 30 with one enemy champion nearby, up to 50 with five.
    bulwark: { thresholds: [0.9, 0.75, 0.55, 0.3], resist: 30, seconds: 20 },
    resistDecay: { from: 11 * 60, perMinute: 15 },
  },
  abilities: {},
};

/**
 * An artillery mage whose kit mirrors Xerath's (live patch 26.24 numbers from LoL's game data
 * and wiki; see reports/Xerath stats and ability scaling.md). Names are original; Riot's are
 * trademarks.
 */
export const ARCANE_ASCENDANT: ChampionDef = {
  id: 'ascendant',
  starterItem: 'guardiansOrb',
  name: 'Arcane Ascendant',
  radius: 65,
  moveSpeed: 340,
  turnRate: 25,
  maxHp: 575,
  maxMana: 400,
  hpRegen: 1.1, // 5.5 per 5 s
  manaRegen: 1.37, // 6.85 per 5 s
  attackRange: 525,
  attackSpeed: 0.658,
  windupPct: 0.2,
  attackDamage: 55,
  armor: 22,
  magicResist: 30,
  attackProjectileSpeed: 2000,
  growth: { maxHp: 106, maxMana: 22, hpRegen: 0.11, manaRegen: 0.16, attackDamage: 3, attackSpeed: 0.0136, armor: 4.7, magicResist: 1.3 },
  passive: {
    kind: 'manaSurge',
    name: 'Mana Torrent',
    cooldown: 16,
    restore: [30, 33, 36, 42, 48, 54, 63, 72, 81, 90, 102, 114, 126, 138, 150, 165, 180, 195],
    championMultiplier: 2,
    killReduction: 3.5,
  },
  abilities: {
    Q: {
      kind: 'arcanopulse',
      name: 'Arc Lance',
      damageType: 'magic',
      cooldown: [9, 8, 7, 6, 5],
      manaCost: [80, 90, 100, 110, 120],
      castTime: 0.528, // standing still after the release, before the beam hits
      minRange: 700,
      maxRange: 1450,
      chargeTime: 1.5,
      maxHold: 3,
      maxSlow: 0.4,
      width: 145,
      damage: [70, 110, 150, 190, 230],
      apRatio: 0.9,
      fizzleRefund: 0.5,
    },
    W: {
      kind: 'eye',
      name: 'Eye of Ruin',
      damageType: 'magic',
      cooldown: [14, 13, 12, 11, 10],
      manaCost: [80, 90, 100, 110, 120],
      castTime: 0.25,
      range: 1000,
      radius: 275,
      centerRadius: 125,
      delay: 0.5,
      damage: [50, 85, 120, 155, 190],
      apRatio: 0.65,
      centerMultiplier: 1.667,
      slow: 0.25,
      centerSlow: [0.6, 0.65, 0.7, 0.75, 0.8],
      slowDuration: 2.5,
      sight: 250,
    },
    E: {
      kind: 'skillshot',
      name: 'Static Orb',
      damageType: 'magic',
      cooldown: [13, 12.5, 12, 11.5, 11],
      manaCost: [60, 65, 70, 75, 80],
      castTime: 0.25,
      range: 1125,
      speed: 1400,
      width: 120,
      damage: [70, 100, 130, 160, 190],
      apRatio: 0.45,
      stopsAtFirstHit: true,
      stun: { min: 0.75, max: 2.25, perUnit: 0.0017 }, // ~0.17 s per 100 units flown
    },
    R: {
      kind: 'rite',
      name: 'Rite of Ascension',
      damageType: 'magic',
      cooldown: [130, 115, 100],
      manaCost: 100,
      castTime: 0,
      range: 5000,
      shots: [4, 5, 6],
      duration: 10,
      firstShotDelay: 0.5,
      shotInterval: 0.627,
      delay: 0.627,
      radius: 200,
      damage: [170, 220, 270],
      apRatio: 0.45,
      stackDamage: [20, 25, 30],
      stackApRatio: 0.05,
      rootTime: 1.25,
      unusedRefund: 0.5,
    },
  },
};

/**
 * A martial artist whose kit mirrors Lee Sin's (live patch 26.24 numbers from LoL's game data
 * and wiki; see reports/Lee Sin stats and ability scaling.md). Names are original; Riot's are
 * trademarks. Energy instead of mana; abilities recast within a few seconds for a second part.
 */
export const VEILED_FIST: ChampionDef = {
  id: 'veiledfist',
  starterItem: 'guardiansHammer',
  name: 'Veiled Fist',
  radius: 65,
  moveSpeed: 345,
  turnRate: 25,
  maxHp: 645,
  maxMana: 200,
  resource: 'energy',
  hpRegen: 1.5, // 7.5 per 5 s
  manaRegen: 10, // 50 energy per 5 s
  attackRange: 125,
  attackSpeed: 0.651,
  windupPct: 0.19531,
  attackDamage: 66, // Lee Sin's
  armor: 36,
  magicResist: 32,
  attackProjectileSpeed: 0,
  growth: { maxHp: 108, maxMana: 0, hpRegen: 0.14, manaRegen: 0, attackDamage: 3.4, attackSpeed: 0.03, armor: 4.5, magicResist: 2.05 },
  passive: {
    kind: 'flurry',
    name: 'Momentum',
    attackSpeed: 0.4,
    attacks: 2,
    duration: 3,
    energy: [
      [1, 20, 10],
      [7, 30, 15],
      [13, 40, 20],
    ],
  },
  abilities: {
    Q: {
      kind: 'sonicWave',
      name: 'Echo Strike',
      damageType: 'physical',
      cooldown: [10, 9, 8, 7, 6],
      manaCost: 50,
      castTime: 0.25,
      range: 1200,
      speed: 1800,
      width: 120,
      damage: [60, 90, 120, 150, 180],
      bonusAdRatio: 0.9,
      markDuration: 3,
      recastCost: 25,
      recastRange: 1250,
      dashSpeed: 1350,
      dashSpeedMoveRatio: 1,
      missingHpBonus: 1,
    },
    W: {
      kind: 'safeguard',
      name: 'Guardian Leap',
      cooldown: 8,
      manaCost: 50,
      castTime: 0,
      range: 700,
      dashSpeed: 1350,
      dashSpeedMoveRatio: 1,
      shield: [60, 105, 150, 195, 240],
      apRatio: 0.8,
      shieldDuration: 2,
      recastWindow: 3,
      recastCost: 25,
      vamp: [0.1, 0.14, 0.18, 0.22, 0.26],
      vampDuration: 4,
    },
    E: {
      kind: 'tempest',
      name: 'Thunder Stomp',
      damageType: 'magic',
      cooldown: 8,
      manaCost: 50,
      castTime: 0.25,
      radius: 450,
      damage: [35, 60, 85, 110, 135],
      adRatio: 0.9,
      markDuration: 4,
      recastWindow: 3,
      recastDelay: 0.1,
      recastCost: 25,
      recastRange: 575,
      slow: [0.35, 0.45, 0.55, 0.65, 0.75],
      slowDuration: 4,
    },
    R: {
      kind: 'dragonsRage',
      name: 'Serpent Kick',
      damageType: 'physical',
      cooldown: [110, 85, 60],
      manaCost: 0,
      castTime: 0.25,
      range: 375,
      damage: [150, 350, 550],
      bonusAdRatio: 2,
      knockDistance: 800,
      knockTime: 0.8,
      airborne: 1,
      collisionRadius: 160,
      collisionKnockup: 1,
    },
  },
};

/**
 * A crocodile warlord with a double-ended crescent blade, whose kit mirrors Renekton's (live
 * patch 26.24 numbers from LoL's game data and wiki; see reports/Renekton stats and ability
 * scaling.md). Names are original; Riot's are trademarks. He runs on Fury: it starts empty,
 * fills by fighting, and at 50 the next basic ability spends it for a stronger version.
 */
export const CRESCENT_MAW: ChampionDef = {
  id: 'crescentmaw',
  starterItem: 'guardiansBlade',
  name: 'Crescent Maw',
  radius: 80, // Renekton's; most champions have 65
  moveSpeed: 345,
  turnRate: 25,
  maxHp: 660,
  maxMana: 100,
  resource: 'fury',
  hpRegen: 1.6, // 8 per 5 s
  manaRegen: 0,
  attackRange: 125,
  attackSpeed: 0.665,
  windupPct: 0.1773,
  attackDamage: 69, // Renekton's
  armor: 35,
  magicResist: 28,
  attackProjectileSpeed: 0,
  growth: { maxHp: 111, maxMana: 0, hpRegen: 0.15, manaRegen: 0, attackDamage: 4.15, attackSpeed: 0.0275, armor: 5.2, magicResist: 2.05 },
  passive: {
    kind: 'fury',
    name: 'Rising Wrath',
    perAttack: 5,
    lowHp: 0.5,
    lowHpBonus: 0.5,
    cost: 50,
    combatSeconds: 12,
    decayPerSecond: 4,
  },
  abilities: {
    Q: {
      kind: 'cull',
      name: 'Crescent Reap',
      damageType: 'physical',
      cooldown: 7,
      manaCost: 0,
      castTime: 0,
      radius: 400,
      dominusRadius: 480,
      damage: [60, 90, 120, 150, 180],
      bonusAdRatio: 1,
      furyDamage: [90, 135, 180, 225, 270],
      furyBonusAdRatio: 1.4,
      heal: [2, 3, 4, 5, 6],
      healBonusAdRatio: 0.02,
      championHeal: [12, 20, 28, 36, 44],
      championHealBonusAdRatio: 0.17,
      healCap: [50, 75, 100, 125, 150],
      furyHealMultiplier: 3,
      furyHealCapMultiplier: 4,
      fury: 2.5,
      championFury: 10,
      furyCap: 30,
      lockout: 0.25,
    },
    W: {
      kind: 'rend',
      name: 'Savage Rend',
      damageType: 'physical',
      cooldown: [16, 14, 12, 10, 8],
      manaCost: 0,
      castTime: 0,
      duration: 7, // the wiki's; the data file's buff lasts 6
      rangeBonus: 50,
      windup: 0.2,
      strikes: 2,
      furyStrikes: 3,
      strikeInterval: 0.15,
      damage: [5, 20, 35, 50, 65],
      adRatio: 0.75,
      stun: 0.75,
      furyStun: 1.5,
      lockout: 0.525,
      championFury: 10,
    },
    E: {
      kind: 'slice',
      name: 'Tearing Rush',
      damageType: 'physical',
      cooldown: [16, 14.5, 13, 11.5, 10],
      manaCost: 0,
      castTime: 0,
      dashDistance: 450,
      dashSpeed: 750, // the data file's; the wiki says 760
      dashSpeedMoveRatio: 1,
      recastWindow: 4,
      damage: [40, 70, 100, 130, 160],
      bonusAdRatio: 0.9,
      furyDamage: [70, 115, 160, 205, 250],
      furyBonusAdRatio: 1.35,
      armorShred: [0.25, 0.275, 0.3, 0.325, 0.35],
      shredDuration: 4,
      fury: 2,
      championFury: 10,
      furyCap: 30,
    },
    R: {
      kind: 'dominus',
      name: 'Sunken Tyrant',
      damageType: 'magic',
      cooldown: [120, 100, 80],
      manaCost: 0,
      castTime: 0.25,
      duration: 15,
      bonusHp: [300, 500, 700],
      rangeBonus: 25,
      fury: 20,
      furyPerSecond: 5,
      radius: 375,
      tickInterval: 0.5,
      damage: [30, 75, 120],
      bonusAdRatio: 0.05,
      apRatio: 0.05,
      size: 1.2,
    },
  },
};

/**
 * A hooded wanderer who fights with a burning brazier on a staff, whose kit mirrors Jax's (live
 * patch 26.24 numbers from LoL's game data and wiki; see reports/Jax stats and ability
 * scaling.md). Names are original; Riot's are trademarks.
 */
export const EMBER_WARDEN: ChampionDef = {
  id: 'emberwarden',
  starterItem: 'guardiansHammer',
  name: 'Ember Warden',
  radius: 65,
  moveSpeed: 350,
  turnRate: 25,
  maxHp: 650,
  maxMana: 339,
  hpRegen: 1.7, // 8.5 per 5 s
  manaRegen: 1.64, // 8.2 per 5 s
  attackRange: 125,
  attackSpeed: 0.638,
  windupPct: 0.2081,
  attackDamage: 68, // Jax's
  armor: 36,
  magicResist: 32,
  attackProjectileSpeed: 0,
  growth: { maxHp: 103, maxMana: 52, hpRegen: 0.11, manaRegen: 0.14, attackDamage: 4.25, attackSpeed: 0.034, armor: 4.2, magicResist: 2.05 },
  passive: {
    kind: 'attackStacks',
    name: 'Rising Tempo',
    perStack: [
      [1, 0.05],
      [4, 0.065],
      [7, 0.08],
      [10, 0.095],
      [13, 0.11],
      [16, 0.125],
    ],
    maxStacks: 8,
    duration: 2.5,
    falloff: 0.25, // the wiki's; the data file says 0.35
  },
  abilities: {
    Q: {
      kind: 'leapStrike',
      name: 'Brazier Leap',
      damageType: 'physical',
      cooldown: [8, 7.5, 7, 6.5, 6],
      manaCost: 50,
      castTime: 0,
      range: 700,
      dashSpeed: 1400, // not documented anywhere: an estimate
      damage: [65, 105, 145, 185, 225],
      bonusAdRatio: 1,
    },
    W: {
      kind: 'empower',
      name: 'Kindled Strike',
      damageType: 'magic',
      cooldown: [7, 6, 5, 4, 3],
      manaCost: 30,
      castTime: 0,
      duration: 10,
      rangeBonus: 50,
      damage: [50, 85, 120, 155, 190],
      apRatio: 0.6,
      vsStructures: 0.5,
    },
    E: {
      kind: 'counterStrike',
      name: 'Ashen Guard',
      damageType: 'magic',
      cooldown: [17, 15, 13, 11, 9],
      manaCost: [50, 60, 70, 80, 90],
      castTime: 0,
      duration: 2,
      minTime: 1,
      areaReduction: 0.25,
      radius: 375,
      damage: [40, 70, 100, 130, 160],
      apRatio: 0.7,
      maxHpPct: 0.04,
      perDodge: 0.2,
      maxDodges: 5,
      stun: 1,
    },
    R: {
      kind: 'grandmaster',
      name: 'Everburning',
      damageType: 'magic',
      cooldown: [110, 100, 90],
      manaCost: 100,
      castTime: 0.25,
      attackDamage: [75, 130, 185],
      attackApRatio: 0.6,
      vsStructures: 0.5,
      attacks: 2,
      activeAttacks: 1,
      stackDuration: 2.5,
      radius: 375,
      damage: [100, 175, 250],
      apRatio: 1,
      duration: 8,
      armor: [45, 60, 75],
      armorBonusAdRatio: 0.4,
      armorPerExtra: [20, 25, 30],
      armorPerExtraBonusAdRatio: 0.1,
      magicResistShare: 0.6,
      size: 1.1,
    },
  },
};

export const CHAMPIONS: Record<string, ChampionDef> = {
  [MARKSMAN.id]: MARKSMAN,
  [WAYFINDER.id]: WAYFINDER,
  [SHADEBLADE.id]: SHADEBLADE,
  [EXILED_BLADE.id]: EXILED_BLADE,
  [ARCANE_ASCENDANT.id]: ARCANE_ASCENDANT,
  [VEILED_FIST.id]: VEILED_FIST,
  [CRESCENT_MAW.id]: CRESCENT_MAW,
  [EMBER_WARDEN.id]: EMBER_WARDEN,
};

/** Every unit definition by id, for rebuilding units from snapshots. */
/** A ward: each basic attack from a champion takes one of its three health, and nothing else hurts it. */
export const WARD: ChampionDef = {
  id: 'ward',
  name: 'Ward',
  kind: 'ward',
  radius: 30,
  moveSpeed: 0,
  turnRate: 0,
  maxHp: 3,
  maxMana: 0,
  hpRegen: 0,
  manaRegen: 0,
  attackRange: 0,
  attackSpeed: 1,
  windupPct: 0,
  attackDamage: 0,
  armor: 0,
  magicResist: 0,
  attackProjectileSpeed: 0,
  bounty: 10,
  abilities: {},
};

export const UNIT_DEFS: Record<string, ChampionDef> = {
  ...CHAMPIONS,
  [MELEE_MINION.id]: MELEE_MINION,
  [CASTER_MINION.id]: CASTER_MINION,
  [SIEGE_MINION.id]: SIEGE_MINION,
  [OUTER_TURRET.id]: OUTER_TURRET,
  [WARD.id]: WARD,
};

/** Champions offered in champion select. */
export const PLAYABLE = [WAYFINDER, EXILED_BLADE, ARCANE_ASCENDANT, VEILED_FIST, CRESCENT_MAW, EMBER_WARDEN];

// --- summoner spells ------------------------------------------------------------
// Numbers from the LoL wiki pages for each spell (Summoner's Rift values). Unit-targeted
// spells use LoL's "centered" range: center to center.

export const SUMMONER_SLOTS = ['D', 'F'] as const;
export type SummonerSlot = (typeof SUMMONER_SLOTS)[number];
export type SummonerId = 'flash' | 'ignite' | 'exhaust' | 'heal' | 'barrier';

interface SummonerBase {
  id: SummonerId;
  name: string;
  /** Seconds. */
  cooldown: number;
  /** One line for the HUD and settings. */
  blurb: string;
}

/** Blinks up to 400 toward the cursor (the full 400 if aimed farther). No cast time. */
export const FLASH = {
  id: 'flash',
  name: 'Flash',
  cooldown: 300,
  range: 400,
  blurb: 'blink 400 toward the cursor',
} as const satisfies SummonerBase & Record<string, unknown>;

/**
 * True damage over 5 s to an enemy champion, by the caster's level: 70 at level 1, +20 per
 * level to 150 at 5, then +25 per level (175 at 6, 300 at 11, 475 at 18). It also applies
 * Grievous Wounds (40% less healing and regeneration) for the duration.
 */
export const IGNITE = {
  id: 'ignite',
  name: 'Ignite',
  cooldown: 180,
  range: 600,
  duration: 5,
  /** The wiki: 5 ticks of a fifth each. */
  ticks: 5,
  grievousWounds: 0.4,
  blurb: 'true damage over 5 s + 40% Grievous Wounds',
} as const satisfies SummonerBase & Record<string, unknown>;
export const igniteDamage = (level: number): number => (level <= 5 ? 50 + 20 * level : 25 + 25 * level);

/** An enemy champion is slowed 40% and deals 35% less damage (not true damage) for 3 s. */
export const EXHAUST = {
  id: 'exhaust',
  name: 'Exhaust',
  cooldown: 240,
  range: 650,
  slow: 0.4,
  damageReduction: 0.35,
  duration: 3,
  blurb: '40% slow, 35% less damage dealt for 3 s',
} as const satisfies SummonerBase & Record<string, unknown>;

/**
 * Restores 80 + 14 per level after the first (80 at 1, 318 at 18) and grants 30% move speed
 * for 1 s. In LoL it also heals an ally near the cursor; a 1v1 has none.
 */
export const HEAL = {
  id: 'heal',
  name: 'Heal',
  cooldown: 240,
  moveSpeed: 0.3,
  moveSpeedDuration: 1,
  blurb: 'heal by level + 30% move speed for 1 s',
} as const satisfies SummonerBase & Record<string, unknown>;
export const healAmount = (level: number): number => 80 + 14 * (level - 1);

/** A shield of 100 to 460 by level (linear; the wiki's table) for 2.5 s. */
export const BARRIER = {
  id: 'barrier',
  name: 'Barrier',
  cooldown: 180,
  duration: 2.5,
  blurb: 'shield by level for 2.5 s',
} as const satisfies SummonerBase & Record<string, unknown>;
export const barrierShield = (level: number): number => 100 + (360 / 17) * (level - 1);

export const SUMMONERS = {
  flash: FLASH,
  ignite: IGNITE,
  exhaust: EXHAUST,
  heal: HEAL,
  barrier: BARRIER,
} satisfies Record<SummonerId, SummonerBase>;
export const SUMMONER_IDS = Object.keys(SUMMONERS) as SummonerId[];
/** Flash on D and Ignite on F unless changed in the settings. */
export const DEFAULT_SUMMONERS: Record<SummonerSlot, SummonerId> = { D: 'flash', F: 'ignite' };
