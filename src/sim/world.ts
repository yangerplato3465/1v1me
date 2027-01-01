import {
  ABILITY_SLOTS,
  BASIC_MAX_RANK,
  CHAMPION_BOUNTY,
  CHAMPION_KILL_XP,
  CHAMPION_XP_RANGE,
  CS_TO_WIN,
  DEFAULT_SUMMONERS,
  BARRIER,
  EXHAUST,
  FLASH,
  HEAL,
  IGNITE,
  SUMMONERS,
  SUMMONER_SLOTS,
  barrierShield,
  healAmount,
  igniteDamage,
  MAX_LEVEL,
  MINION_XP_RANGE,
  ULTIMATE_LEVELS,
  ULTIMATE_MAX_RANK,
  XP_FOR_LEVEL,
  XP_SHARE,
  isAreaAbility,
  atRank,
  damageMultiplier,
  damageTypeOf,
  growthAt,
  FOUNTAIN_RADIUS,
  FOUNTAIN_REGEN,
  ITEMS,
  POTION,
  RESPAWN_SECONDS,
  TICK_RATE,
  WARD,
  SIGHT,
  WARDING,
  atAverageLevel,
  type AbilityDef,
  type AbilitySlot,
  type ArcanopulseAbility,
  type DragonsRageAbility,
  type SafeguardAbility,
  type SonicWaveAbility,
  type TempestAbility,
  type AreaAbility,
  type RiteAbility,
  type BlinkAbility,
  type ChampionDef,
  type DeathMarkAbility,
  type LastBreathAbility,
  type SkillshotAbility,
  type SteelTempestAbility,
  type SweepingBladeAbility,
  type WindWallAbility,
  type CullAbility,
  type DominusAbility,
  type EmpowerAbility,
  type GrandmasterAbility,
  type LeapStrikeAbility,
  type RendAbility,
  type SliceAbility,
  type SummonerId,
  type SummonerSlot,
  type UnitKind,
  type WinReason,
  type DamageType,
} from './defs';
import {
  add,
  angleOf,
  clamp,
  dist,
  fromAngle,
  len,
  lerpVec,
  normalize,
  scale,
  dot,
  laneTouchesCircle,
  segmentCircleHit,
  segmentsCross,
  sub,
  turnToward,
  type Vec,
} from './math';
import { seesPoint, type Sight } from './sight';
import { clampToWorld, nextStop } from './terrain';

// Pure game rules: no DOM, no rendering. The authoritative server runs this module; the
// client runs it directly in offline practice and reuses it for prediction.

export type Team = 'blue' | 'red';

export type Order =
  | { kind: 'idle' }
  | { kind: 'move'; target: Vec }
  /** `auto`: picked up by auto-attack while idle; it isn't chased out of range. */
  | { kind: 'attack'; targetId: number; auto?: boolean }
  | { kind: 'attackMove'; target: Vec; championsOnly?: boolean }
  /** Walking into range of a unit-targeted ability, to cast it on arrival (LoL's move-to-cast). */
  | { kind: 'castMove'; slot: AbilitySlot; targetId: number }
  /** The same for a unit-targeted summoner spell (Ignite, Exhaust). */
  | { kind: 'summonerMove'; slot: SummonerSlot; targetId: number };

/** Timed effects on a unit. */
export type Status =
  | { kind: 'attackSpeed'; stacks: number; perStack: number; remaining: number }
  | { kind: 'mark'; sourceId: number; remaining: number; damage: number; damageType: DamageType; manaRefund: number }
  /** `decayTo` and `total`: the slow eases from `amount` down to `decayTo` over its duration. */
  | { kind: 'slow'; amount: number; remaining: number; decayTo?: number; total?: number }
  | { kind: 'stun'; remaining: number }
  /** Charging a beam (Arcanopulse): `elapsed` grows its range; `remaining` until it fizzles. */
  | { kind: 'charging'; slot: AbilitySlot; elapsed: number; remaining: number; cost: number }
  /** Channeling artillery (Rite of the Arcane). */
  | { kind: 'rite'; slot: AbilitySlot; elapsed: number; remaining: number; shotsLeft: number; fired: number; nextShotIn: number; stacks: number }
  /** Mana Surge recharging. */
  | { kind: 'surgeCooldown'; remaining: number }
  /** The second part of a two-part ability is ready; `targetId` is what it goes after (a mark). */
  | { kind: 'recast'; slot: AbilitySlot; remaining: number; total: number; targetId: number | null; delay?: number }
  /** Drinking a Health Potion; `queued` more follow it. `cooldown`: seconds until another can be drunk. */
  | { kind: 'potion'; ticksLeft: number; nextTick: number; queued: number; cooldown: number; remaining: number }
  /** Marked by an Echo Strike missile, or by Thunder Stomp, for their recasts. */
  | { kind: 'sonicMark'; sourceId: number; remaining: number }
  | { kind: 'tempestMark'; sourceId: number; remaining: number }
  /** Flurry: the next `stacks` attacks are faster and restore energy. */
  | { kind: 'flurry'; stacks: number; attackSpeed: number; remaining: number }
  /** Heals for this share of all damage dealt. */
  | { kind: 'omnivamp'; amount: number; remaining: number }
  /** Can't move (but can attack and cast). */
  | { kind: 'root'; remaining: number }
  /** Kicked away (Dragon's Rage): flies from `from` to `to`, crashing into the kicker's enemies. */
  | { kind: 'kicked'; from: Vec; to: Vec; remaining: number; total: number; sourceId: number; slot: AbilitySlot; damage: number; hitIds: number[] }
  | { kind: 'untargetable'; remaining: number }
  | { kind: 'deathMark'; sourceId: number; remaining: number; stored: number; pct: number; baseDamage: number; damageType: DamageType }
  | { kind: 'executeCooldown'; sourceId: number; remaining: number }
  /** Ignite: true damage every second from its caster. */
  | { kind: 'burn'; sourceId: number; perTick: number; ticksLeft: number; nextTick: number; remaining: number }
  /** Less healing and health regeneration, by `amount`. */
  | { kind: 'grievousWounds'; amount: number; remaining: number }
  /** Exhaust: deals `amount` less damage (true damage excepted). */
  | { kind: 'exhausted'; amount: number; remaining: number }
  /** Absorbs damage before health. */
  | { kind: 'shield'; amount: number; remaining: number }
  /** Bonus move speed, as a fraction. */
  | { kind: 'haste'; amount: number; remaining: number }
  /** A turret's temporary armor and magic resist, after losing a chunk of health. */
  | { kind: 'bulwark'; amount: number; remaining: number }
  /** Knocked up: can't move, attack or cast; a windup, cast or dash in progress is interrupted. */
  | { kind: 'airborne'; remaining: number; total: number }
  /** In the air with `targetId` (Last Breath), cutting it: can't act until they land, which deals the damage. */
  | { kind: 'lastBreath'; slot: AbilitySlot; targetId: number; remaining: number; total: number }
  /** Steel Tempest stacks toward the whirlwind. */
  | { kind: 'gatheringStorm'; stacks: number; remaining: number }
  /** Recent Sweeping Blade dashes, each making the next hit harder. */
  | { kind: 'sweepStacks'; stacks: number; remaining: number }
  /** Recently dashed through by `sourceId`'s Sweeping Blade, which can't target it again yet. */
  | { kind: 'sweptBy'; sourceId: number; remaining: number }
  /** The next basic attack carries this ability (Empower, Ruthless Predator); its cooldown starts when this ends. */
  | { kind: 'readied'; slot: AbilitySlot; remaining: number }
  /** Striking `targetId` several times in a row (Ruthless Predator). */
  | { kind: 'rending'; slot: AbilitySlot; targetId: number; strikesLeft: number; nextIn: number; empowered: boolean; remaining: number }
  /** No attacks and none of these abilities for a moment; `rooted`: no walking either. */
  | { kind: 'lockout'; slots: AbilitySlot[]; rooted: boolean; remaining: number }
  /** Fought recently: Fury doesn't drain. */
  | { kind: 'combat'; remaining: number }
  /** Transformed (Dominus): `bonusHp` is part of the unit's max health while it lasts. */
  | { kind: 'dominus'; slot: AbilitySlot; bonusHp: number; nextTick: number; remaining: number }
  /** This share of its armor is gone. */
  | { kind: 'armorShred'; sourceId: number; amount: number; remaining: number }
  /** Dodging basic attacks (Counter Strike), counting them for the strike that ends it. */
  | { kind: 'evasion'; slot: AbilitySlot; elapsed: number; dodged: number; remaining: number }
  /** Plain attacks landed toward the next empowered one (Grandmaster-at-Arms). */
  | { kind: 'mastery'; stacks: number; remaining: number }
  /** Grandmaster-at-Arms is active; the resistances are 0 when its swing missed every champion. */
  | { kind: 'grandmaster'; slot: AbilitySlot; armor: number; magicResist: number; remaining: number }
  /** A ward, until it runs out. */
  | { kind: 'ward'; ownerId: number; remaining: number; total: number }
  /** A ward the enemy can see for a moment: just placed, or just leapt to. */
  | { kind: 'seen'; remaining: number }
  /** Seen by the enemy wherever it is, with a little ground around it: it attacked from out of their sight, say. */
  | { kind: 'revealed'; remaining: number };

/** A unit's stats at its current level. */
export interface UnitStats {
  maxHp: number;
  maxMana: number;
  hpRegen: number;
  manaRegen: number;
  attackDamage: number;
  /** Bonus attack speed from levels, as a fraction. */
  bonusAttackSpeed: number;
  abilityPower: number;
  abilityHaste: number;
  lifeSteal: number;
  armor: number;
  magicResist: number;
}

/** LoL's per-level stat growth. Units without growth (minions, turrets) stay at their base stats. */
export function statsAt(def: ChampionDef, level: number, itemId: string | null = null): UnitStats {
  const g = def.growth;
  const grow = (base: number, per: number | undefined) => base + (per ? growthAt(per, level) : 0);
  const item = itemId ? ITEMS[itemId] : undefined;
  const add = item?.stats ?? {};
  // Recovery: per 5 s, folded into regen. The Orb's mana goes to health for champions without mana.
  const usesMana = (def.resource ?? 'mana') === 'mana' && def.maxMana > 0;
  const rec = item?.recovery;
  const hpPer5 = (rec?.hp ?? 0) + (usesMana ? 0 : (rec?.hpWithoutMana ?? 0));
  const manaPer5 = usesMana ? (rec?.mana ?? 0) : 0;
  return {
    maxHp: grow(def.maxHp, g?.maxHp) + (add.maxHp ?? 0),
    maxMana: grow(def.maxMana, g?.maxMana),
    hpRegen: grow(def.hpRegen, g?.hpRegen) + hpPer5 / 5,
    manaRegen: grow(def.manaRegen, g?.manaRegen) + manaPer5 / 5,
    attackDamage: grow(def.attackDamage, g?.attackDamage) + (add.attackDamage ?? 0),
    bonusAttackSpeed: g ? growthAt(g.attackSpeed, level) : 0,
    abilityPower: add.abilityPower ?? 0,
    abilityHaste: add.abilityHaste ?? 0,
    lifeSteal: add.lifeSteal ?? 0,
    armor: grow(def.armor, g?.armor),
    magicResist: grow(def.magicResist, g?.magicResist),
  };
}

/**
 * LoL's skill point rules: an ultimate's ranks unlock at levels 6, 11 and 16; a basic
 * ability's next rank unlocks at every odd level (rank 2 at 3, rank 3 at 5, … rank 5 at 9).
 */
export function canRankUp(u: Unit, slot: AbilitySlot): boolean {
  if (u.skillPoints <= 0 || !u.def.abilities[slot]) return false;
  const next = u.ranks[slot] + 1;
  if (slot === 'R') return next <= ULTIMATE_MAX_RANK && u.level >= ULTIMATE_LEVELS[next - 1];
  return next <= BASIC_MAX_RANK && next <= Math.ceil(u.level / 2);
}

export interface Unit {
  id: number;
  team: Team;
  def: ChampionDef;
  level: number;
  /** Total experience earned. */
  xp: number;
  /** Unspent skill points. */
  skillPoints: number;
  /** Rank of each ability; 0 = not learned yet. */
  ranks: Record<AbilitySlot, number>;
  stats: UnitStats;
  spawn: Vec;
  pos: Vec;
  facing: number;
  hp: number;
  /** Mana, energy, Flow or Fury, per def.resource. */
  mana: number;
  order: Order;
  /** Seconds until the next auto-attack may start. */
  attackCooldown: number;
  /** `sure`: an empowered attack, which orders can't cancel. */
  windup: { remaining: number; total: number; targetId: number; sure?: boolean } | null;
  /** `range`: a charged beam's reach, fixed when it was released. */
  cast: { slot: AbilitySlot; remaining: number; total: number; dir: Vec; target: Vec; targetId: number | null; range?: number } | null;
  /**
   * A forced movement (the death-mark dash, Sweeping Blade); orders wait until it ends.
   * `sweep` marks a Sweeping Blade dash, and `circleQ` a Steel Tempest cast during it,
   * which cuts its circle when the dash ends.
   */
  dash: {
    from: Vec;
    to: Vec;
    remaining: number;
    total: number;
    markTargetId: number | null;
    sweep?: boolean;
    circleQ?: boolean;
    /** Chases a unit at `speed` instead of flying to a fixed point (Resonating Strike, Safeguard). */
    follow?: { targetId: number; speed: number; slot: AbilitySlot };
    /** Cuts every enemy it passes once (Slice and Dice). `fury` is what it has generated so far. */
    slice?: { slot: AbilitySlot; second: boolean; empowered: boolean; hitIds: number[]; fury: number };
  } | null;
  cooldowns: Record<AbilitySlot, number>;
  statuses: Status[];
  /** The starting item, once chosen (one per champion). */
  item: string | null;
  /** Health Potions left. */
  potions: number;
  /**
   * Wards in hand, seconds until the next one (of `total`; 0 with all of them in hand), and until
   * one can be placed again. Null for units that place none.
   */
  wards: { charges: number; next: number; total: number; cooldown: number } | null;
  /** > 0 while dead. */
  respawnIn: number;
  /** A spell pressed while it couldn't be cast yet, cast as soon as it can be (LoL's "postponed spell"). */
  postponed: { slot: AbilitySlot; target: Vec; remaining: number } | null;
  /** LoL's "Auto Attack" setting: when idle, attack enemies that come into range. */
  autoAttack: boolean;
  /** Set by Stop: auto-attack waits until the next order, like LoL. */
  holdPosition: boolean;
  /** Summoner spells on D and F, and their cooldowns. */
  summoners: Record<SummonerSlot, SummonerId>;
  summonerCooldowns: Record<SummonerSlot, number>;
}

/** A champion's shadow: it dashes into place, copies mimicked abilities, and can be swapped with once. */
export interface Shadow {
  id: number;
  ownerId: number;
  team: Team;
  /** The ability that created it; recasting that ability swaps with it. */
  slot: AbilitySlot;
  pos: Vec;
  /** Position at the start of the last step, for render interpolation. */
  prev: Vec;
  dashTo: Vec | null;
  dashSpeed: number;
  remaining: number;
  swapped: boolean;
}

/** A wall of wind that destroys enemy missiles (not turret shots) crossing it. */
export interface WindWall {
  id: number;
  ownerId: number;
  team: Team;
  /** Center of the wall; it stretches `width` across, perpendicular to `dir`. */
  pos: Vec;
  /** The way the wall faces (the caster's aim). */
  dir: Vec;
  width: number;
  remaining: number;
  total: number;
}

/** A blast that lands where it was aimed after a delay (Eye of Ruin, Rite of Ascension's shots). */
export interface Zone {
  id: number;
  ownerId: number;
  team: Team;
  slot: AbilitySlot;
  kind: 'eye' | 'rite';
  /** Where the caster stood: a rite shot flies from here to `pos`, landing as the delay ends. */
  from: Vec;
  pos: Vec;
  /**
   * An eye hits units whose edge is within `radius`, with its sweet spot within `centerRadius`.
   * A rite shot is stricter, as in LoL: the unit's center has to be within `radius`.
   */
  radius: number;
  centerRadius: number;
  remaining: number;
  total: number;
  damage: number;
  centerDamage: number;
  slow: number;
  centerSlow: number;
  slowDuration: number;
}

/** What a player asks for. The server attaches the unitId it owns; clients never choose it. */
export type PlayerCommand =
  | { type: 'move'; target: Vec }
  | { type: 'attack'; targetId: number }
  /**
   * `onCursor`: look for a target around the cursor first (LoL's "Attack Move on Cursor"),
   * then around the champion. `championsOnly`: LoL's "target champions only" key.
   */
  | { type: 'attackMove'; target: Vec; onCursor?: boolean; championsOnly?: boolean }
  /** `release`: let go of a charged ability (key up); it never starts a new cast. */
  | { type: 'cast'; slot: AbilitySlot; target: Vec; release?: boolean }
  | { type: 'levelUp'; slot: AbilitySlot }
  /** Choose the starting item (once). */
  | { type: 'buy'; item: string }
  | { type: 'summoner'; slot: SummonerSlot; target: Vec }
  /** Drink a Health Potion. */
  | { type: 'potion' }
  | { type: 'ward'; target: Vec }
  | { type: 'autoAttack'; enabled: boolean }
  /** Give up the match, dead or alive. */
  | { type: 'forfeit' }
  | { type: 'stop' };

export type Command = PlayerCommand & { unitId: number };

/** What a missile or strike carries: an auto-attack or one of the attacker's ability slots. */
export type HitBy = 'attack' | AbilitySlot;
/** What dealt damage: a hit, or Ignite's burn (true damage). */
export type HitSource = HitBy | 'ignite';

interface ProjectileBase {
  id: number;
  ownerId: number;
  /** What kind of unit threw it (a UNIT_DEFS id): you may see the missile and not its thrower. */
  champ: string;
  team: Team;
  pos: Vec;
  /** Position at the start of the last step, for render interpolation. */
  prev: Vec;
  speed: number;
  damage: number;
}

/** Auto-attacks and homing ability bolts: they follow the target and cannot miss. */
export interface HomingProjectile extends ProjectileBase {
  kind: 'homing';
  source: HitBy;
  targetId: number;
}

export interface SkillshotProjectile extends ProjectileBase {
  kind: 'skillshot';
  slot: AbilitySlot;
  dir: Vec;
  width: number;
  range: number;
  travelled: number;
  stopsAtFirstHit: boolean;
  /** Damage to each enemy after the first. */
  subsequentDamage: number;
  /** Units already hit, so a piercing missile hits each one once. */
  hitIds: number[];
  /** Groups the caster's and its shadows' copies of one cast (0 = none). */
  castId: number;
  fromShadow: boolean;
  /** Seconds airborne for each unit it hits (Steel Tempest's whirlwind). */
  knockup?: number;
  /** Stun on the unit hit: `min`, plus `perUnit` per unit flown, up to `max` (Shocking Orb). */
  stun?: { min: number; max: number; perUnit: number };
  /** Marks the unit hit for its owner's recast (Sonic Wave). */
  sonicMark?: boolean;
}

export type Projectile = HomingProjectile | SkillshotProjectile;

/** The read-only slice of game state the client renders: a World, or a mirror of server snapshots. */
export interface GameView {
  readonly units: ReadonlyMap<number, Unit>;
  readonly projectiles: readonly Projectile[];
  readonly shadows: readonly Shadow[];
  readonly walls: readonly WindWall[];
  readonly zones: readonly Zone[];
  /** Ground lit up by abilities. */
  readonly sights: readonly Sight[];
  isAlive(u: Unit): boolean;
  canSee(team: Team, u: Unit): boolean;
}

export type SimEvent =
  | { type: 'damage'; targetId: number; sourceId: number; amount: number; source: HitSource; detonation: boolean; pos: Vec }
  | { type: 'death'; unitId: number; killerId: number; kind: UnitKind; pos: Vec; bounty: number }
  | { type: 'levelUp'; unitId: number; level: number }
  | { type: 'itemBought'; unitId: number; item: string }
  | { type: 'xp'; unitId: number; amount: number }
  | { type: 'respawn'; unitId: number }
  | { type: 'attackStart'; unitId: number }
  | { type: 'attackFired'; unitId: number; targetId: number }
  | { type: 'attackCanceled'; unitId: number }
  | { type: 'castStart'; unitId: number; slot: AbilitySlot }
  /** An ability went off. `form` is set when it did so as its second part, or (Steel Tempest) as the whirlwind. */
  | { type: 'castFired'; unitId: number; slot: AbilitySlot; pos: Vec; dir: Vec; target: Vec; form?: 'again' | 'whirlwind' }
  /** A blink spell, or the Flash summoner spell (`flash`). */
  | { type: 'blink'; unitId: number; from: Vec; to: Vec; flash?: boolean }
  | { type: 'swap'; unitId: number; from: Vec; to: Vec }
  /** A cut or blast all around `pos`. `slot` and `empowered` (it spent Fury, or dodged attacks) tell the newer ones apart. */
  | { type: 'slash'; unitId: number; pos: Vec; radius: number; slot?: AbilitySlot; empowered?: boolean }
  /** A basic attack missed: its target was dodging. */
  | { type: 'dodged'; unitId: number; attackerId: number; pos: Vec }
  | { type: 'healed'; unitId: number; amount: number }
  | { type: 'potion'; unitId: number }
  | { type: 'wardPlaced'; unitId: number; pos: Vec }
  | { type: 'marked'; unitId: number; sourceId: number }
  /** Resonating Strike arrived on the unit Sonic Wave marked. */
  | { type: 'resonate'; unitId: number; targetId: number; pos: Vec }
  | { type: 'deathMarked'; unitId: number; sourceId: number }
  | { type: 'skillshotExpired'; pos: Vec; team: Team }
  /** Steel Tempest's thrust, as a line from `pos` along `dir`. */
  | { type: 'thrust'; unitId: number; pos: Vec; dir: Vec; range: number; width: number }
  | { type: 'knockup'; unitId: number; sourceId: number }
  /** A wind wall destroyed a missile here. */
  | { type: 'blocked'; pos: Vec; team: Team }
  | { type: 'flowShield'; unitId: number; amount: number }
  | { type: 'lastBreath'; unitId: number; targetId: number; from: Vec; to: Vec; seconds: number }
  /** A charged beam went off along this line. */
  | { type: 'beam'; unitId: number; pos: Vec; dir: Vec; range: number; width: number }
  | { type: 'zoneBurst'; pos: Vec; radius: number; centerRadius: number; kind: Zone['kind']; team: Team }
  | { type: 'stunned'; unitId: number; seconds: number }
  | { type: 'manaSurge'; unitId: number; amount: number }
  | { type: 'gameOver'; winner: Team; reason: WinReason }
  /** A summoner spell went off; `amount` is the health restored or shield given, if any. */
  | { type: 'summoner'; unitId: number; spell: SummonerId; targetId: number | null; amount: number };

export interface MatchResult {
  winner: Team;
  reason: WinReason;
}

/** What a champion has to show for the match so far. */
export interface Score {
  kills: number;
  deaths: number;
  /** Minions last-hit. */
  cs: number;
  /** From everything it killed. */
  gold: number;
}
export const NO_SCORE: Readonly<Score> = { kills: 0, deaths: 0, cs: 0, gold: 0 };

export interface WorldOptions {
  /**
   * False for the client's prediction copy: units still move, attack, cast, blink, dash
   * and place shadows, but nothing spawns missiles or deals damage. Hits belong to the
   * server alone.
   */
  authoritative?: boolean;
}

/**
 * LoL's grace period: in the last game tick of a windup, move/stop commands no longer
 * cancel the attack. Clicking away a hair early still lets the shot go, which makes
 * orb-walking forgiving.
 */
const WINDUP_GRACE = 1 / TICK_RATE + 1e-9;

/** With "attack move on cursor", an A-click this close to an enemy's edge targets that enemy. */
const ATTACK_MOVE_SNAP = 200;
/**
 * How long a spell pressed too early stays queued: during another cast or dash, or in the
 * last moments of its cooldown. Riot says only "a set duration"; this is an estimate.
 */
export const SPELL_BUFFER_SECONDS = 0.4;

/** LoL applies health and mana (and energy) regeneration in 0.5-second ticks (LoL wiki). */
export const REGEN_TICK_SECONDS = 0.5;
/** A unit-targeted cast picks the enemy nearest the cursor within this distance of it. */
const TARGET_PICK_RADIUS = 250;
/** LoL's leaps look for a ward this close to the cursor. */
const WARD_PICK_RADIUS = 100;
/** Cooldown left on a death mark whose target died before the dash. */
const DEATH_MARK_FIZZLE_COOLDOWN = 0.5;
const CAST_TRACKING_SECONDS = 5;
/**
 * How long a hit counts as a call for help (see lane.ts). LoL minions keep a champion that
 * hit their ally targeted "for a short time afterwards"; the wiki gives no number.
 */
export const CALL_SECONDS = 2;

const IDLE: Order = { kind: 'idle' };

const noCooldowns = (): Record<AbilitySlot, number> => ({ Q: 0, W: 0, E: 0, R: 0 });

/** How a new unit starts: at a level with skill points to spend (a real match), or with everything at rank 1 (a sandbox). */
export interface Progression {
  level: number;
  summoners?: Record<SummonerSlot, SummonerId>;
}

/** Attacks per second including bonus attack speed from levels and statuses. */
export function attackSpeedOf(u: Unit): number {
  let bonus = u.stats.bonusAttackSpeed;
  for (const s of u.statuses) {
    if (s.kind === 'attackSpeed') bonus += s.stacks * s.perStack;
    if (s.kind === 'flurry') bonus += s.attackSpeed;
  }
  return u.def.attackSpeed * (1 + bonus);
}

/** Stats including what lasting effects add to max health (Dominus). */
export function unitStats(u: Pick<Unit, 'def' | 'level' | 'item' | 'statuses'>): UnitStats {
  const stats = statsAt(u.def, u.level, u.item);
  for (const s of u.statuses) if (s.kind === 'dominus') stats.maxHp += s.bonusHp;
  return stats;
}

type ReadiedStatus = Extract<Status, { kind: 'readied' }>;
type EvasionStatus = Extract<Status, { kind: 'evasion' }>;
type DominusStatus = Extract<Status, { kind: 'dominus' }>;
type GrandmasterStatus = Extract<Status, { kind: 'grandmaster' }>;
/** The ability waiting on this unit's next basic attack, if any. */
export const readiedOf = (u: Unit): ReadiedStatus | undefined => u.statuses.find((s): s is ReadiedStatus => s.kind === 'readied');
export const evasionOf = (u: Unit): EvasionStatus | undefined => u.statuses.find((s): s is EvasionStatus => s.kind === 'evasion');
export const dominusOf = (u: Unit): DominusStatus | undefined => u.statuses.find((s): s is DominusStatus => s.kind === 'dominus');
export const grandmasterOf = (u: Unit): GrandmasterStatus | undefined => u.statuses.find((s): s is GrandmasterStatus => s.kind === 'grandmaster');

/** Attack range (from the unit's edge) with what readied attacks and transformations add. */
export function attackRangeOf(u: Unit): number {
  let range = u.def.attackRange;
  for (const s of u.statuses) {
    if (s.kind !== 'readied' && s.kind !== 'dominus') continue;
    const a = u.def.abilities[s.slot];
    if (a?.kind === 'empower' || a?.kind === 'rend' || a?.kind === 'dominus') range += a.rangeBonus;
  }
  return range;
}

/** How big a unit is drawn, 1 being normal. */
export function sizeOf(u: Unit): number {
  for (const s of u.statuses) {
    if (s.kind !== 'dominus' && !(s.kind === 'grandmaster' && s.armor > 0)) continue;
    const a = u.def.abilities[s.slot];
    if (a?.kind === 'dominus' || a?.kind === 'grandmaster') return a.size;
  }
  return 1;
}

/** Enough Fury for the next basic ability to spend it on a stronger version. */
export const hasFury = (u: Unit): boolean => u.def.passive?.kind === 'fury' && u.mana >= u.def.passive.cost;

/** Whether the next basic attack carries the every-third-hit bonus. */
export function masteryReady(u: Unit): boolean {
  const slot = ABILITY_SLOTS.find((k) => u.def.abilities[k]?.kind === 'grandmaster');
  const a = slot && u.ranks[slot] > 0 ? u.def.abilities[slot] : undefined;
  if (a?.kind !== 'grandmaster') return false;
  const stacks = u.statuses.find((s) => s.kind === 'mastery');
  return stacks?.kind === 'mastery' && stacks.stacks >= (grandmasterOf(u) ? a.activeAttacks : a.attacks);
}

/** Abilities that work around the caster and don't turn them toward the cursor. */
export const AROUND_SELF: readonly AbilityDef['kind'][] = ['empower', 'rend', 'cull', 'dominus', 'counterStrike', 'grandmaster'];
/** What can be cast in the middle of a dash, by the kind of dash. */
const DURING_DASH: Partial<Record<AbilityDef['kind'], AbilityDef['kind'][]>> = {
  leapStrike: ['empower', 'counterStrike', 'grandmaster'],
  slice: ['cull', 'rend'],
};

/** Move speed with bonus speed (Heal), then the strongest slow (slows don't stack in LoL). */
export function moveSpeedOf(u: Unit): number {
  let slow = 0;
  let bonus = 0;
  for (const s of u.statuses) {
    if (s.kind === 'slow') {
      // A decaying slow eases from its full strength down to `decayTo`.
      const amount = s.decayTo !== undefined && s.total ? s.decayTo + (s.amount - s.decayTo) * (s.remaining / s.total) : s.amount;
      slow = Math.max(slow, amount);
    }
    if (s.kind === 'haste') bonus += s.amount;
    if (s.kind === 'root') return 0;
    // Charging a beam slows its caster more and more as it grows.
    if (s.kind === 'charging') {
      const a = u.def.abilities[s.slot];
      if (a?.kind === 'arcanopulse') slow = Math.max(slow, a.maxSlow * Math.min(1, s.elapsed / a.chargeTime));
    }
  }
  return u.def.moveSpeed * (1 + bonus) * (1 - slow);
}

/** How much of any healing or health regeneration lands (Grievous Wounds cuts it). */
export function healingFactor(u: Unit): number {
  let cut = 0;
  for (const s of u.statuses) if (s.kind === 'grievousWounds') cut = Math.max(cut, s.amount);
  return 1 - cut;
}

/** Shield left on a unit (Barrier). */
export function shieldOf(u: Unit): number {
  let total = 0;
  for (const s of u.statuses) if (s.kind === 'shield') total += s.amount;
  return total;
}

/** Armor and magic resist with what lasting effects add and take away. */
export function resistsOf(u: Unit): { armor: number; magicResist: number } {
  let { armor, magicResist } = u.stats;
  let shred = 0;
  for (const s of u.statuses) {
    if (s.kind === 'bulwark') {
      armor += s.amount;
      magicResist += s.amount;
    } else if (s.kind === 'grandmaster') {
      armor += s.armor;
      magicResist += s.magicResist;
    } else if (s.kind === 'armorShred') shred = Math.max(shred, s.amount);
  }
  if (armor > 0) armor *= 1 - shred;
  return { armor, magicResist };
}

/**
 * What's left of `amount` after the target's armor (physical) or magic resist (magic). The
 * dealer's penetration ignores part of it first; only turrets have any, against armor.
 */
export function mitigate(amount: number, type: DamageType, target: Unit, dealer?: Unit): number {
  if (type === 'true') return amount;
  const { armor, magicResist } = resistsOf(target);
  let resist = type === 'physical' ? armor : magicResist;
  // As in LoL, penetration never makes a resistance at or below 0 any lower.
  if (type === 'physical' && resist > 0) resist *= 1 - (dealer?.def.turret?.armorPenetration ?? 0);
  return amount * damageMultiplier(resist);
}

const noSummonerCooldowns = (): Record<SummonerSlot, number> => ({ D: 0, F: 0 });

/** How far from the target's edge Last Breath puts its caster. */
const LAST_BREATH_GAP = 55;
/** Seconds the target takes to fall if the caster dies holding it up. */
const LAST_BREATH_DROP = 0.3;
type LastBreathStatus = Extract<Status, { kind: 'lastBreath' }>;
/** The Last Breath this unit is performing, if any. */
export const lastBreathOf = (u: Unit): LastBreathStatus | undefined => u.statuses.find((s): s is LastBreathStatus => s.kind === 'lastBreath');

export const isAirborne = (u: Unit): boolean => u.statuses.some((s) => s.kind === 'airborne');

/** Airborne or locked in an animation: no moving, attacking or casting. */
export const isDisabled = (u: Unit): boolean => u.statuses.some((s) => s.kind === 'airborne' || s.kind === 'lastBreath' || s.kind === 'stun');

export const isStunned = (u: Unit): boolean => u.statuses.some((s) => s.kind === 'stun');

/** Ability power, for AP ratios: the champion's stand-in items. */
export const abilityPowerOf = (u: Unit): number => u.stats.abilityPower;

/** How far a charging beam reaches right now (its range on release). */
export function chargedRange(u: Unit, a: ArcanopulseAbility): number {
  const charge = u.statuses.find((s) => s.kind === 'charging');
  const t = charge?.kind === 'charging' ? Math.min(1, charge.elapsed / a.chargeTime) : 0;
  return a.minRange + (a.maxRange - a.minRange) * t;
}

export const chargingOf = (u: Unit) => u.statuses.find((s): s is Extract<Status, { kind: 'charging' }> => s.kind === 'charging') ?? null;
export const potionOf = (u: Unit) => u.statuses.find((s): s is Extract<Status, { kind: 'potion' }> => s.kind === 'potion') ?? null;

/** LoL: not at full health, unless one is already running (then the next one waits its turn). */
export function canDrinkPotion(u: Unit): boolean {
  if (u.potions <= 0 || u.respawnIn > 0) return false;
  const active = potionOf(u);
  return active ? active.cooldown <= 0 : u.hp < u.stats.maxHp;
}

export function canPlaceWard(u: Unit): boolean {
  return !!u.wards && u.wards.charges > 0 && u.wards.cooldown <= 0 && u.respawnIn <= 0 && !isDisabled(u);
}

/**
 * Whether an open second part would do anything now: Echo Strike's mark within reach, or
 * something Thunder Stomp marked nearby. The others always can.
 */
export function recastInReach(view: Pick<GameView, 'units' | 'isAlive'>, u: Unit, slot: AbilitySlot): boolean {
  const recast = recastOf(u, slot);
  const ability = u.def.abilities[slot];
  if (!recast) return false;
  if (ability?.kind === 'sonicWave') {
    const marked = recast.targetId === null ? undefined : view.units.get(recast.targetId);
    return !!marked && view.isAlive(marked) && !isUntargetable(marked) && dist(u.pos, marked.pos) <= ability.recastRange;
  }
  if (ability?.kind === 'tempest') {
    for (const other of view.units.values()) {
      if (!view.isAlive(other) || dist(u.pos, other.pos) > ability.recastRange) continue;
      if (other.statuses.some((s) => s.kind === 'tempestMark' && s.sourceId === u.id)) return true;
    }
    return false;
  }
  return true;
}

export const recastOf = (u: Unit, slot: AbilitySlot) =>
  u.statuses.find((s): s is Extract<Status, { kind: 'recast' }> => s.kind === 'recast' && s.slot === slot) ?? null;
export const riteOf = (u: Unit) => u.statuses.find((s): s is Extract<Status, { kind: 'rite' }> => s.kind === 'rite') ?? null;

/** Attack damage beyond the champion's base at level 1: level growth, plus items. */
export const bonusAttackDamage = (u: Unit): number => u.stats.attackDamage - u.def.attackDamage;

/** A cooldown shortened by ability haste, LoL's way: 100 haste halves it. */
export const cooldownOf = (u: Unit, cooldown: Parameters<typeof atRank>[0], rank: number): number =>
  (atRank(cooldown, rank) * 100) / (100 + u.stats.abilityHaste);

/** How much shorter Steel Tempest's cooldown and cast time are, from bonus attack speed. */
export function tempestHaste(u: Unit, a: SteelTempestAbility): number {
  const bonus = attackSpeedOf(u) / u.def.attackSpeed - 1;
  return clamp(bonus * a.attackSpeedHaste, 0, a.maxHaste);
}

/** Steel Tempest's cast time after bonus attack speed; the whirlwind has a higher floor. */
export function tempestCastTime(u: Unit, a: SteelTempestAbility): number {
  const bonus = Math.max(0, attackSpeedOf(u) / u.def.attackSpeed - 1);
  const floor = stormStacks(u) >= a.stacksForTornado ? a.minCastTime.tornado : a.minCastTime.thrust;
  return Math.max(floor, a.castTime * (1 - bonus * a.castTimeHaste));
}

/** Steel Tempest stacks a unit has. */
export function stormStacks(u: Unit): number {
  const s = u.statuses.find((st) => st.kind === 'gatheringStorm');
  return s?.kind === 'gatheringStorm' ? s.stacks : 0;
}

export function isUntargetable(u: Unit): boolean {
  return u.statuses.some((s) => s.kind === 'untargetable');
}

export const kindOf = (u: Unit): UnitKind => u.def.kind ?? 'champion';
export const isChampion = (u: Unit): boolean => kindOf(u) === 'champion';
export const isMinion = (u: Unit): boolean => kindOf(u) === 'minion';
/** Structures (turrets) only take damage from basic attacks, as in LoL. */
export const isStructure = (u: Unit): boolean => kindOf(u) === 'turret';
export const isWard = (u: Unit): boolean => kindOf(u) === 'ward';
/** Abilities pass turrets and wards by. */
export const ignoresAbilities = (u: Unit): boolean => isStructure(u) || isWard(u);
/** Enemies only see a ward for a moment after it is placed or leapt to, however close they are. */
export const isHiddenFrom = (u: Unit, team: Team): boolean => isWard(u) && u.team !== team && !u.statuses.some((s) => s.kind === 'seen');

/** Where a ward aimed at `point` ends up: as far that way as it reaches, on walkable ground and beside any turret. */
export function wardSpot(view: Pick<GameView, 'units' | 'isAlive'>, u: Unit, point: Vec): Vec {
  const away = sub(point, u.pos);
  let spot = clampToWorld(len(away) > WARDING.range ? add(u.pos, scale(away, WARDING.range / len(away))) : point);
  for (const t of view.units.values()) {
    const gap = t.def.radius + WARD.radius;
    if (!isStructure(t) || !view.isAlive(t) || dist(spot, t.pos) >= gap) continue;
    const out = normalize(sub(spot, t.pos));
    spot = clampToWorld(add(t.pos, scale(out.x || out.y ? out : normalize(sub(u.pos, t.pos)), gap)));
  }
  return spot;
}

/**
 * The unit nearest the cursor (`point`) that `u` can aim at: allowed by `only`, within `range`
 * of it, and close enough to the cursor. With nobody there, a ward standing where one aimed at
 * the cursor would end up will do, so it can be leapt to at once from any cursor.
 */
export function pickNear(view: Pick<GameView, 'units' | 'isAlive' | 'canSee'>, u: Unit, point: Vec, range: number, only: (other: Unit) => boolean): Unit | null {
  const all = [...view.units.values()].filter(
    (o) => only(o) && view.isAlive(o) && !isUntargetable(o) && view.canSee(u.team, o) && dist(u.pos, o.pos) <= range,
  );
  const nearest = (from: Vec, among: Unit[], reach: (o: Unit) => number): Unit | null => {
    let best: Unit | null = null;
    let bestDist = Infinity;
    for (const o of among) {
      const d = dist(from, o.pos);
      if (d <= reach(o) && d < bestDist) {
        best = o;
        bestDist = d;
      }
    }
    return best;
  };
  const picked = nearest(point, all, (o) => TARGET_PICK_RADIUS + o.def.radius);
  return picked ?? nearest(wardSpot(view, u, point), all.filter(isWard), () => WARD_PICK_RADIUS);
}

/** What a leap would go to with the cursor at `point`: any unit but a turret, or only allies for Guardian Leap. */
export const leapGoal = (view: Pick<GameView, 'units' | 'isAlive' | 'canSee'>, u: Unit, ability: LeapStrikeAbility | SafeguardAbility, point: Vec): Unit | null =>
  pickNear(view, u, point, ability.range, (o) => o.id !== u.id && !isStructure(o) && (ability.kind === 'leapStrike' || o.team === u.team));

/** An attack or ability that landed on someone, which their allied minions and turrets respond to. */
export interface CallForHelp {
  attackerId: number;
  victimId: number;
  time: number;
  /**
   * Whether minions answer it. In LoL that takes a basic attack or a unit-targeted ability;
   * skillshots don't draw minions. Turrets answer any damage to an allied champion.
   */
  drawsMinions: boolean;
}

/** Hits from one cast by the caster and by its shadows, for the shared-hit refund. */
interface CastRecord {
  ownerId: number;
  time: number;
  own: Set<number>;
  shadow: Set<number>;
  refunded: boolean;
}

interface HitContext {
  castId?: number;
  fromShadow?: boolean;
}

export class World {
  time = 0;
  /** The lane match's win conditions (first blood, first turret, CS_TO_WIN); Lane turns them on. */
  winConditions = false;
  /** Set when a win condition is met; the world stops there. */
  result: MatchResult | null = null;
  /** By champion; one without any yet isn't in it. */
  readonly scores = new Map<number, Score>();
  /** Time since the last regeneration tick, and whether this step is one. */
  private regenClock = 0;
  private regenTick = false;
  readonly units = new Map<number, Unit>();
  projectiles: Projectile[] = [];
  shadows: Shadow[] = [];
  walls: WindWall[] = [];
  zones: Zone[] = [];
  sights: Sight[] = [];
  /**
   * Whether anyone can be out of the enemy's sight (see sight.ts); Lane turns it on. Without it only
   * wards hide. The client's prediction does without: it holds nothing but what its side sees.
   */
  fogOfWar = false;
  readonly authoritative: boolean;
  /** Recent hits, newest last, for minion and turret targeting. Authoritative worlds only. */
  calls: CallForHelp[] = [];
  /** Each team's fountain, where its champions heal. Set by the lane; none by default. */
  fountains: Partial<Record<Team, Vec>> = {};
  private nextId = 1;
  private events: SimEvent[] = [];
  private readonly casts = new Map<number, CastRecord>();
  /** Turret id → how heated its shots at champions are, and when it last shot one. */
  private readonly heat = new Map<number, { stacks: number; lastShot: number }>();

  constructor(options: WorldOptions = {}) {
    this.authoritative = options.authoritative ?? true;
  }

  /**
   * Adds a unit. With `progression` a champion starts at that level with all its skill
   * points unspent, as in a real match. Without it every ability starts at rank 1 at
   * level 1, which suits tests and sandboxes.
   */
  addUnit(def: ChampionDef, team: Team, spawn: Vec, progression?: Progression, id = this.nextId++): Unit {
    const level = def.growth ? Math.min(MAX_LEVEL, progression?.level ?? 1) : 1;
    const stats = statsAt(def, level);
    const ranks = noCooldowns();
    if (!progression) for (const slot of ABILITY_SLOTS) if (def.abilities[slot]) ranks[slot] = 1;
    const unit: Unit = {
      id,
      team,
      def,
      level,
      xp: XP_FOR_LEVEL[level - 1],
      skillPoints: progression && def.growth ? level : 0,
      ranks,
      stats,
      spawn: { ...spawn },
      pos: { ...spawn },
      facing: team === 'blue' ? 0 : Math.PI,
      hp: stats.maxHp,
      mana: def.resource === 'fury' ? 0 : stats.maxMana,
      order: IDLE,
      attackCooldown: 0,
      windup: null,
      cast: null,
      dash: null,
      cooldowns: noCooldowns(),
      statuses: [],
      item: null,
      potions: (def.kind ?? 'champion') === 'champion' ? POTION.startWith : 0,
      wards: (def.kind ?? 'champion') === 'champion' ? { charges: WARDING.charges, next: 0, total: 0, cooldown: 0 } : null,
      respawnIn: 0,
      postponed: null,
      autoAttack: false,
      holdPosition: false,
      summoners: { ...(progression?.summoners ?? DEFAULT_SUMMONERS) },
      summonerCooldowns: noSummonerCooldowns(),
    };
    this.units.set(unit.id, unit);
    return unit;
  }

  removeUnit(id: number): void {
    this.units.delete(id);
    this.projectiles = this.projectiles.filter((p) => p.ownerId !== id);
    this.shadows = this.shadows.filter((s) => s.ownerId !== id);
    this.walls = this.walls.filter((w) => w.ownerId !== id);
    this.zones = this.zones.filter((z) => z.ownerId !== id);
  }

  /** Makes future ids larger than `id` (used when copying server entities into a world). */
  reserveIds(id: number): void {
    this.nextId = Math.max(this.nextId, id + 1);
  }

  isAlive(u: Unit): boolean {
    return u.respawnIn <= 0;
  }

  isTargetable(u: Unit): boolean {
    return this.isAlive(u) && !isUntargetable(u);
  }

  /** Whether a side knows where this unit is. Turrets always show, and so do the dead. */
  canSee(team: Team, u: Unit): boolean {
    if (u.team === team || isStructure(u) || !this.isAlive(u)) return true;
    return !isHiddenFrom(u, team) && this.sees(team, u.pos);
  }

  /** Whether a side sees this spot. */
  sees(team: Team, p: Vec): boolean {
    return !this.fogOfWar || seesPoint(this, team, p);
  }

  /** Whether `u` can aim at `other`: it is targetable, and in sight. */
  canTarget(u: Unit, other: Unit): boolean {
    return this.isTargetable(other) && this.canSee(u.team, other);
  }

  attackPeriod(u: Unit): number {
    return 1 / attackSpeedOf(u);
  }

  /** Edge to edge, like LoL. */
  inAttackRange(u: Unit, target: Unit): boolean {
    return dist(u.pos, target.pos) <= attackRangeOf(u) + u.def.radius + target.def.radius;
  }

  ownShadows(u: Unit): Shadow[] {
    return this.shadows.filter((s) => s.ownerId === u.id);
  }

  drainEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  issue(cmd: Command): void {
    const u = this.units.get(cmd.unitId);
    if (!u) return;
    // Skill points and settings can be changed while dead, as in LoL.
    if (cmd.type === 'levelUp') {
      if (canRankUp(u, cmd.slot)) {
        u.ranks[cmd.slot]++;
        u.skillPoints--;
      }
      return;
    }
    if (cmd.type === 'autoAttack') {
      u.autoAttack = cmd.enabled;
      return;
    }
    if (cmd.type === 'buy') {
      this.buy(u, cmd.item);
      return;
    }
    if (cmd.type === 'forfeit') {
      if (this.authoritative) this.concede(u.team);
      return;
    }
    if (!this.isAlive(u)) return;
    // Summoner spells aren't orders: they keep what you were doing.
    if (cmd.type === 'summoner') {
      this.castSummoner(u, cmd.slot, cmd.target);
      return;
    }
    // Neither are potions, and they work while stunned or mid-dash too.
    if (cmd.type === 'potion') {
      this.drinkPotion(u);
      return;
    }
    // Nor are wards, which can be placed in the middle of a cast or a dash.
    if (cmd.type === 'ward') {
      this.placeWard(u, cmd.target);
      return;
    }
    // Channeling artillery: rooted at first; after that, any order but a cast ends the channel.
    const rite = riteOf(u);
    if (rite && cmd.type !== 'cast') {
      const ability = u.def.abilities[rite.slot];
      if (ability?.kind === 'rite' && rite.elapsed < ability.rootTime) return;
      this.endRite(u);
    }
    if (cmd.type !== 'cast') {
      // A new order clears a queued spell, and only Stop holds back auto-attacks.
      u.postponed = null;
      u.holdPosition = cmd.type === 'stop';
    }
    switch (cmd.type) {
      case 'move':
        this.setOrder(u, { kind: 'move', target: clampToWorld(cmd.target) });
        break;
      case 'attack': {
        const target = this.units.get(cmd.targetId);
        if (target && target.team !== u.team && this.canTarget(u, target)) {
          this.setOrder(u, { kind: 'attack', targetId: target.id });
        }
        break;
      }
      case 'attackMove': {
        // LoL scans for the enemy nearest the champion (or first near the cursor, with that option on).
        const only = cmd.championsOnly ? isChampion : undefined;
        const target =
          (cmd.onCursor ? this.nearestEnemy(u, cmd.target, ATTACK_MOVE_SNAP, only) : null) ??
          this.nearestEnemy(u, u.pos, attackRangeOf(u) + u.def.radius, only);
        this.setOrder(
          u,
          target
            ? { kind: 'attack', targetId: target.id }
            : { kind: 'attackMove', target: clampToWorld(cmd.target), championsOnly: cmd.championsOnly },
        );
        break;
      }
      case 'cast':
        if (cmd.release) this.releaseCharge(u, cmd.slot, cmd.target);
        else this.cast(u, cmd.slot, cmd.target);
        break;
      case 'stop':
        this.setOrder(u, IDLE);
        break;
    }
  }

  step(dt: number): void {
    if (this.result) return; // the match is over: everything stays where it ended
    this.time += dt;
    // One clock for everyone, like LoL's regen ticks.
    this.regenClock += dt;
    this.regenTick = this.regenClock >= REGEN_TICK_SECONDS - 1e-9;
    if (this.regenTick) this.regenClock -= REGEN_TICK_SECONDS;
    for (const u of this.units.values()) {
      const from = u.pos;
      this.stepUnit(u, dt);
      this.gainFlow(u, dist(from, u.pos));
    }
    this.resolveCollisions();
    this.stepShadows(dt);
    this.walls = this.walls.filter((w) => (w.remaining -= dt) > 0);
    this.sights = this.sights.filter((s) => (s.remaining -= dt) > 0);
    this.stepZones(dt);
    this.stepProjectiles(dt);
    if (this.fogOfWar) this.dropUnseenTargets();
    for (const [id, record] of this.casts) if (this.time - record.time > CAST_TRACKING_SECONDS) this.casts.delete(id);
    this.calls = this.calls.filter((c) => this.time - c.time <= CALL_SECONDS);
    // Minions and turrets don't respawn. Their missiles already in flight still land.
    for (const u of this.units.values()) {
      if (u.respawnIn !== Infinity) continue;
      this.units.delete(u.id);
      this.heat.delete(u.id);
    }
  }

  // --- sight --------------------------------------------------------------

  /** Shows a side the ground around `pos` for a while; the same `id` again moves it. */
  private lightUp(id: number, team: Team, pos: Vec, radius: number, seconds: number): void {
    if (this.fogOfWar) this.sights = [...this.sights.filter((s) => s.id !== id), { id, team, pos: { ...pos }, radius, remaining: seconds }];
  }

  private reveal(u: Unit, seconds: number): void {
    if (!this.fogOfWar || !this.isAlive(u)) return;
    const current = u.statuses.find((s) => s.kind === 'revealed');
    if (current) current.remaining = Math.max(current.remaining, seconds);
    else u.statuses.push({ kind: 'revealed', remaining: seconds });
  }

  /** An attack or spell aimed at an enemy from out of its side's sight gives the attacker away. */
  private giveAway(u: Unit, target: Unit | undefined): void {
    if (!this.fogOfWar || !target || target.team === u.team || isStructure(u)) return;
    if (!seesPoint(this, target.team, u.pos, u)) this.reveal(u, SIGHT.reveal.seconds);
  }

  /** Whoever was going for someone now out of sight stops. */
  private dropUnseenTargets(): void {
    for (const u of this.units.values()) {
      if (u.order.kind !== 'attack' && u.order.kind !== 'castMove' && u.order.kind !== 'summonerMove') continue;
      const target = this.units.get(u.order.targetId);
      if (target && !this.canSee(u.team, target)) this.loseTarget(u, target);
    }
  }

  /** The target went out of sight: a champion told to go after it walks on to where it was last seen. */
  private loseTarget(u: Unit, target: Unit): void {
    const chasing = isChampion(u) && !isWard(target) && !(u.order.kind === 'attack' && u.order.auto);
    u.order = chasing ? { kind: 'move', target: clampToWorld(target.pos) } : IDLE;
  }

  // --- orders -------------------------------------------------------------

  private setOrder(u: Unit, order: Order): void {
    // Spam-clicking the target you are already winding up on must not restart the attack,
    // and in the grace tick at the end of a windup the attack is already committed.
    const sameTarget = order.kind === 'attack' && u.windup?.targetId === order.targetId;
    const committed = !!u.windup && (u.windup.remaining <= WINDUP_GRACE || !!u.windup.sure);
    if (!sameTarget && !committed) this.cancelWindup(u);
    u.order = order;
  }

  private cancelWindup(u: Unit): void {
    if (!u.windup) return;
    // The attack never fired, so it is not spent: the next one may start immediately.
    u.windup = null;
    u.attackCooldown = 0;
    this.events.push({ type: 'attackCanceled', unitId: u.id });
  }

  /**
   * Casts if it can. Pressed during another cast or dash, or in the last moments of its
   * cooldown, the spell is postponed and goes off as soon as it can (a newer press replaces
   * it, and other orders clear it). Returns whether it cast, or started walking to cast.
   */
  private cast(u: Unit, slot: AbilitySlot, target: Vec, fromBuffer = false): boolean {
    const ability = u.def.abilities[slot];
    const rank = u.ranks[slot];
    if (!ability || rank <= 0) return false;
    // Charging a beam: pressing it again lets go; nothing else can be cast meanwhile.
    const charge = chargingOf(u);
    if (charge) return charge.slot === slot && this.releaseCharge(u, slot, target);
    // Channeling artillery: each recast fires a shot (queued until the next is ready).
    const rite = riteOf(u);
    if (rite) {
      if (rite.slot !== slot || ability.kind !== 'rite') return false;
      if (!this.riteShot(u, ability, target)) u.postponed = { slot, target: { ...target }, remaining: SPELL_BUFFER_SECONDS };
      return true;
    }
    // Steel Tempest during a Sweeping Blade dash: it cuts a circle where the dash ends.
    if (ability.kind === 'steelTempest' && u.dash?.sweep && !u.dash.circleQ && u.cooldowns[slot] <= 0 && !isDisabled(u)) {
      u.postponed = null;
      u.cooldowns[slot] = cooldownOf(u, ability.cooldown, rank) * (1 - tempestHaste(u, ability));
      u.dash.circleQ = true;
      this.events.push({ type: 'castStart', unitId: u.id, slot });
      return true;
    }
    // Already readied, or dodging: nothing to cast until it is over (the cooldown starts then).
    if (readiedOf(u)?.slot === slot) return false;
    const evading = evasionOf(u);
    if (evading?.slot === slot && !recastOf(u, slot)) {
      if (!fromBuffer) u.postponed = { slot, target: { ...target }, remaining: SPELL_BUFFER_SECONDS };
      return false;
    }
    const locked = u.statuses.some((s) => s.kind === 'lockout' && s.slots.includes(slot));
    const busy = !!u.cast || (!!u.dash && !this.castableInDash(u, ability)) || isDisabled(u) || locked;
    const almostReady = u.cooldowns[slot] > 0 && u.cooldowns[slot] <= SPELL_BUFFER_SECONDS && !this.hasRecast(u, slot, ability);
    // The second part of Thunder Stomp opens a moment after it hits.
    const opening = (recastOf(u, slot)?.delay ?? 0) > 0;
    if (busy || almostReady || opening) {
      if (!fromBuffer) u.postponed = { slot, target: { ...target }, remaining: SPELL_BUFFER_SECONDS };
      return false;
    }
    if (!fromBuffer) u.postponed = null;
    if (this.trySwapRecast(u, slot, ability)) return true;
    const recast = recastOf(u, slot);
    if (recast) return this.secondCast(u, slot, ability, recast, target);
    const cost = atRank(ability.manaCost, rank);
    if (u.cooldowns[slot] > 0 || u.mana < cost) return false;

    let targetId: number | null = null;
    if (ability.kind === 'deathMark') {
      const victim = this.pickDeathMarkTarget(u, ability, target);
      if (!victim) {
        // An enemy champion near the cursor but out of range: walk up to it, then cast.
        const outOfRange = this.pickDeathMarkTarget(u, ability, target, Infinity);
        if (!outOfRange) return false;
        this.setOrder(u, { kind: 'castMove', slot, targetId: outOfRange.id });
        return true;
      }
      targetId = victim.id;
    } else if (ability.kind === 'sweepingBlade') {
      const victim = this.pickSweepTarget(u, ability, target);
      if (!victim) {
        const outOfRange = this.pickSweepTarget(u, ability, target, Infinity);
        if (!outOfRange) return false;
        this.setOrder(u, { kind: 'castMove', slot, targetId: outOfRange.id });
        return true;
      }
      targetId = victim.id;
    } else if (ability.kind === 'lastBreath') {
      const victim = this.pickAirborneTarget(u, ability, target);
      if (!victim) return false;
      targetId = victim.id;
    } else if (ability.kind === 'dragonsRage') {
      const enemyChampion = (o: Unit) => o.team !== u.team && isChampion(o);
      const victim = this.pickNear(u, target, ability.range, enemyChampion);
      if (!victim) {
        const outOfRange = this.pickNear(u, target, Infinity, enemyChampion);
        if (!outOfRange) return false;
        this.setOrder(u, { kind: 'castMove', slot, targetId: outOfRange.id });
        return true;
      }
      targetId = victim.id;
    } else if (ability.kind === 'leapStrike') {
      const goal = leapGoal(this, u, ability, target);
      if (!goal) {
        const outOfRange = this.pickNear(u, target, Infinity, (o) => o.team !== u.team && !isStructure(o)) ?? this.farWard(u, target);
        if (!outOfRange) return false;
        this.setOrder(u, { kind: 'castMove', slot, targetId: outOfRange.id });
        return true;
      }
      targetId = goal.id;
    } else if (ability.kind === 'safeguard') {
      // An ally (not a turret) under the cursor; a ward too far off is walked up to first. Otherwise it shields the caster in place.
      targetId = leapGoal(this, u, ability, target)?.id ?? null;
      const outOfRange = targetId === null ? this.farWard(u, target) : null;
      if (outOfRange) {
        this.setOrder(u, { kind: 'castMove', slot, targetId: outOfRange.id });
        return true;
      }
    }

    // Empower joins an attack already winding up instead of restarting it.
    if (ability.kind !== 'empower') this.cancelWindup(u);
    let dir = normalize(sub(target, u.pos));
    if (dir.x === 0 && dir.y === 0) dir = fromAngle(u.facing);
    u.mana -= cost;
    if (ability.kind === 'empower' || ability.kind === 'rend') {
      this.readyAttack(u, slot, ability);
      return true;
    }
    if (ability.kind === 'counterStrike') {
      u.statuses.push({ kind: 'evasion', slot, elapsed: 0, dodged: 0, remaining: ability.duration });
      this.events.push({ type: 'castStart', unitId: u.id, slot });
      return true;
    }
    if (ability.kind === 'arcanopulse') {
      // Starts charging; the cooldown starts when it is let go (or fizzles).
      u.statuses.push({ kind: 'charging', slot, elapsed: 0, remaining: ability.maxHold, cost });
      this.events.push({ type: 'castStart', unitId: u.id, slot });
      return true;
    }
    if (ability.kind === 'rite') {
      u.cooldowns[slot] = cooldownOf(u, ability.cooldown, rank);
      u.order = IDLE;
      u.statuses.push({
        kind: 'rite',
        slot,
        elapsed: 0,
        remaining: ability.duration,
        shotsLeft: atRank(ability.shots, rank),
        fired: 0,
        nextShotIn: ability.firstShotDelay,
        stacks: 0,
      });
      this.events.push({ type: 'castStart', unitId: u.id, slot });
      return true;
    }
    // Bonus attack speed shortens Steel Tempest's cooldown and cast time.
    const haste = ability.kind === 'steelTempest' ? tempestHaste(u, ability) : 0;
    const castTime = ability.kind === 'steelTempest' ? tempestCastTime(u, ability) : ability.castTime;
    u.cooldowns[slot] = cooldownOf(u, ability.cooldown, rank) * (1 - haste);
    if (AROUND_SELF.includes(ability.kind)) dir = fromAngle(u.facing);
    else u.facing = angleOf(dir);
    u.cast = { slot, remaining: castTime, total: castTime, dir, target: { ...target }, targetId };
    this.events.push({ type: 'castStart', unitId: u.id, slot });
    this.grantFlurry(u);
    // Dragon's Rage roots its target for the wind-up, so it can't walk out of the kick.
    if (ability.kind === 'dragonsRage' && targetId !== null) this.units.get(targetId)?.statuses.push({ kind: 'root', remaining: castTime });

    if (ability.kind === 'deathMark') {
      u.statuses.push({ kind: 'untargetable', remaining: ability.castTime + ability.dashTime });
      this.spawnShadow(u, slot, u.pos, null, 0, ability.shadowDuration);
    }
    // Abilities without a cast time happen at once and never root.
    if (castTime <= 0) this.finishCast(u);
    return true;
  }

  /** Lets go of a charging beam: rooted for its cast time, then it hits along the line. */
  private releaseCharge(u: Unit, slot: AbilitySlot, target: Vec): boolean {
    const charge = chargingOf(u);
    const ability = u.def.abilities[slot];
    if (!charge || charge.slot !== slot || ability?.kind !== 'arcanopulse' || isDisabled(u)) return false;
    const range = chargedRange(u, ability);
    u.statuses = u.statuses.filter((s) => s !== charge);
    let dir = normalize(sub(target, u.pos));
    if (dir.x === 0 && dir.y === 0) dir = fromAngle(u.facing);
    u.cooldowns[slot] = cooldownOf(u, ability.cooldown, u.ranks[slot]);
    u.facing = angleOf(dir);
    u.cast = { slot, remaining: ability.castTime, total: ability.castTime, dir, target: { ...target }, targetId: null, range };
    return true;
  }

  /** A charge that timed out or was interrupted: part of the mana back, and the cooldown starts. */
  private fizzleCharge(u: Unit): void {
    const charge = chargingOf(u);
    if (!charge) return;
    u.statuses = u.statuses.filter((s) => s !== charge);
    const ability = u.def.abilities[charge.slot];
    if (ability?.kind !== 'arcanopulse') return;
    u.mana = Math.min(u.stats.maxMana, u.mana + charge.cost * ability.fizzleRefund);
    u.cooldowns[charge.slot] = cooldownOf(u, ability.cooldown, u.ranks[charge.slot]);
  }

  /** Fires one artillery shot if the next is ready. */
  private riteShot(u: Unit, ability: RiteAbility, target: Vec): boolean {
    const rite = riteOf(u);
    if (!rite || rite.nextShotIn > 0 || rite.shotsLeft <= 0) return false;
    const rank = u.ranks[rite.slot];
    const offset = sub(target, u.pos);
    const d = len(offset);
    const pos = clampToWorld(d > ability.range ? add(u.pos, scale(offset, ability.range / d)) : target);
    const ap = abilityPowerOf(u);
    const damage = atRank(ability.damage, rank) + ability.apRatio * ap + rite.stacks * (atRank(ability.stackDamage, rank) + ability.stackApRatio * ap);
    this.spawnZone(u, rite.slot, 'rite', pos, ability.radius, 0, ability.delay, damage, damage, 0, 0, 0);
    rite.shotsLeft--;
    rite.fired++;
    rite.nextShotIn = ability.shotInterval;
    // He turns to face each target as he fires at it.
    const dir = d > 0 ? scale(offset, 1 / d) : fromAngle(u.facing);
    u.facing = angleOf(dir);
    this.events.push({ type: 'castFired', unitId: u.id, slot: rite.slot, pos: { ...u.pos }, dir, target: pos });
    if (rite.shotsLeft <= 0) this.endRite(u);
    return true;
  }

  /** The channel is over. With no shot fired, part of the cooldown comes back. */
  private endRite(u: Unit): void {
    const rite = riteOf(u);
    if (!rite) return;
    u.statuses = u.statuses.filter((s) => s !== rite);
    if (u.postponed?.slot === rite.slot) u.postponed = null;
    const ability = u.def.abilities[rite.slot];
    if (ability?.kind === 'rite' && rite.fired === 0) {
      const full = cooldownOf(u, ability.cooldown, u.ranks[rite.slot]);
      u.cooldowns[rite.slot] = Math.max(0, u.cooldowns[rite.slot] - full * ability.unusedRefund);
    }
  }

  private spawnZone(
    u: Unit,
    slot: AbilitySlot,
    kind: Zone['kind'],
    pos: Vec,
    radius: number,
    centerRadius: number,
    delay: number,
    damage: number,
    centerDamage: number,
    slow: number,
    centerSlow: number,
    slowDuration: number,
  ): void {
    if (!this.authoritative) return;
    this.zones.push({
      id: this.nextId++,
      ownerId: u.id,
      team: u.team,
      slot,
      kind,
      from: { ...u.pos },
      pos: { ...pos },
      radius,
      centerRadius,
      remaining: delay,
      total: delay,
      damage,
      centerDamage,
      slow,
      centerSlow,
      slowDuration,
    });
  }

  /** Delayed blasts land: damage (more in the center), slows, and Rite's stacking bonus. */
  private stepZones(dt: number): void {
    const landing = this.zones.filter((z) => (z.remaining -= dt) <= 0);
    if (!landing.length) return;
    this.zones = this.zones.filter((z) => z.remaining > 0);
    for (const z of landing) {
      this.events.push({ type: 'zoneBurst', pos: { ...z.pos }, radius: z.radius, centerRadius: z.centerRadius, kind: z.kind, team: z.team });
      let championHit = false;
      for (const enemy of [...this.units.values()]) {
        if (enemy.team === z.team || ignoresAbilities(enemy) || !this.isTargetable(enemy)) continue;
        const d = dist(z.pos, enemy.pos);
        if (d > z.radius) continue;
        const center = z.centerRadius > 0 && d <= z.centerRadius;
        this.hit(enemy, z.ownerId, center ? z.centerDamage : z.damage, z.slot);
        if (!this.isAlive(enemy)) continue;
        if (isChampion(enemy)) championHit = true;
        if (z.slowDuration > 0) {
          enemy.statuses.push(
            center
              ? { kind: 'slow', amount: z.centerSlow, decayTo: z.slow, total: z.slowDuration, remaining: z.slowDuration }
              : { kind: 'slow', amount: z.slow, remaining: z.slowDuration },
          );
        }
      }
      // Arcane Perfection: shots that hit a champion strengthen the rest of the channel.
      const owner = this.units.get(z.ownerId);
      const blast = owner?.def.abilities[z.slot];
      this.lightUp(z.id, z.team, z.pos, blast?.kind === 'eye' ? blast.sight : z.radius, SIGHT.blastSeconds);
      const rite = owner && z.kind === 'rite' ? riteOf(owner) : null;
      if (rite && championHit) rite.stacks++;
    }
  }

  /** Whether casting this slot now would be a swap recast (those aren't blocked by cooldown). */
  private hasRecast(u: Unit, slot: AbilitySlot, ability: AbilityDef): boolean {
    if (recastOf(u, slot)) return true;
    if (ability.kind !== 'shadow' && ability.kind !== 'deathMark') return false;
    return this.shadows.some((s) => s.ownerId === u.id && s.slot === slot && !s.swapped);
  }

  /** Recasting a shadow ability swaps places with its shadow, once. */
  private trySwapRecast(u: Unit, slot: AbilitySlot, ability: AbilityDef): boolean {
    if (ability.kind !== 'shadow' && ability.kind !== 'deathMark') return false;
    const shadow = this.shadows.find((s) => s.ownerId === u.id && s.slot === slot && !s.swapped);
    if (!shadow) return false;
    if (ability.kind === 'deathMark' && shadow.remaining <= ability.recastCutoff) return true;
    this.cancelWindup(u);
    const from = { ...u.pos };
    u.pos = { ...shadow.pos };
    shadow.pos = from;
    shadow.prev = { ...from };
    shadow.dashTo = null;
    shadow.swapped = true;
    this.events.push({ type: 'swap', unitId: u.id, from, to: { ...u.pos } });
    return true;
  }

  private pickNear(u: Unit, point: Vec, range: number, only: (other: Unit) => boolean): Unit | null {
    return pickNear(this, u, point, range, only);
  }

  /**
   * The second part of a two-part ability, while its window is open: Resonating Strike dashes
   * to the mark, Iron Will grants omnivamp, Cripple slows everything Tempest marked, Counter
   * Strike lands early, and Dice dashes again.
   */
  private secondCast(u: Unit, slot: AbilitySlot, ability: AbilityDef, recast: Extract<Status, { kind: 'recast' }>, target: Vec): boolean {
    if (ability.kind === 'counterStrike') {
      const evasion = evasionOf(u);
      if (!evasion) return false;
      this.cancelWindup(u);
      u.postponed = null;
      this.strikeBack(u, evasion);
      return true;
    }
    if (ability.kind === 'slice') {
      this.cancelWindup(u);
      let dir = normalize(sub(target, u.pos));
      if (dir.x === 0 && dir.y === 0) dir = fromAngle(u.facing);
      u.statuses = u.statuses.filter((s) => s !== recast);
      u.postponed = null;
      this.events.push({ type: 'castStart', unitId: u.id, slot });
      this.slice(u, slot, ability, dir, true);
      this.events.push({ type: 'castFired', unitId: u.id, slot, pos: { ...u.pos }, dir, target: { ...target }, form: 'again' });
      return true;
    }
    if (ability.kind !== 'sonicWave' && ability.kind !== 'safeguard' && ability.kind !== 'tempest') return false;
    const cost = atRank(ability.recastCost, u.ranks[slot]);
    if (u.mana < cost) return false;
    if (ability.kind === 'sonicWave') {
      const marked = recast.targetId === null ? undefined : this.units.get(recast.targetId);
      if (!marked || !recastInReach(this, u, slot)) return false;
      this.cancelWindup(u);
      this.giveAway(u, marked);
      const speed = ability.dashSpeed + ability.dashSpeedMoveRatio * moveSpeedOf(u);
      u.dash = { from: { ...u.pos }, to: { ...marked.pos }, remaining: Infinity, total: Infinity, markTargetId: null, follow: { targetId: marked.id, speed, slot } };
      u.facing = angleOf(sub(marked.pos, u.pos));
    } else if (ability.kind === 'safeguard') {
      const rank = u.ranks[slot];
      u.statuses.push({ kind: 'omnivamp', amount: atRank(ability.vamp, rank), remaining: ability.vampDuration });
    } else {
      // Without a marked enemy nearby it can't be cast, so it isn't wasted.
      if (!recastInReach(this, u, slot)) return false;
      const rank = u.ranks[slot];
      const slow = atRank(ability.slow, rank);
      for (const enemy of this.units.values()) {
        const mark = enemy.statuses.find((s) => s.kind === 'tempestMark' && s.sourceId === u.id);
        if (!mark || !this.isAlive(enemy)) continue;
        enemy.statuses = enemy.statuses.filter((s) => s !== mark);
        if (dist(u.pos, enemy.pos) > ability.recastRange) continue;
        // The slow fades from full strength to nothing over its duration.
        enemy.statuses.push({ kind: 'slow', amount: slow, decayTo: 0, total: ability.slowDuration, remaining: ability.slowDuration });
      }
    }
    u.mana -= cost;
    u.statuses = u.statuses.filter((s) => s !== recast);
    u.postponed = null;
    this.events.push({ type: 'castStart', unitId: u.id, slot });
    this.events.push({ type: 'castFired', unitId: u.id, slot, pos: { ...u.pos }, dir: fromAngle(u.facing), target: { ...u.pos }, form: 'again' });
    this.grantFlurry(u);
    return true;
  }

  /** Opens (or reopens) a recast window. */
  private openRecast(u: Unit, slot: AbilitySlot, seconds: number, targetId: number | null, delay = 0): void {
    u.statuses = u.statuses.filter((s) => !(s.kind === 'recast' && s.slot === slot));
    u.statuses.push({ kind: 'recast', slot, remaining: seconds + delay, total: seconds + delay, targetId, ...(delay > 0 ? { delay } : {}) });
  }

  /** Flurry: every ability readies the next attacks. */
  private grantFlurry(u: Unit): void {
    const passive = u.def.passive;
    if (passive?.kind !== 'flurry') return;
    u.statuses = u.statuses.filter((s) => s.kind !== 'flurry');
    u.statuses.push({ kind: 'flurry', stacks: passive.attacks, attackSpeed: passive.attackSpeed, remaining: passive.duration });
  }

  /** A Flurry attack landed: energy back (more on the first), one charge spent. */
  private spendFlurry(u: Unit): void {
    const passive = u.def.passive;
    const status = u.statuses.find((s) => s.kind === 'flurry');
    if (passive?.kind !== 'flurry' || status?.kind !== 'flurry') return;
    let tier = passive.energy[0];
    for (const t of passive.energy) if (u.level >= t[0]) tier = t;
    const first = status.stacks === passive.attacks;
    u.mana = Math.min(u.stats.maxMana, u.mana + (first ? tier[1] : tier[2]));
    status.stacks--;
    if (status.stacks <= 0) u.statuses = u.statuses.filter((s) => s !== status);
  }

  private pickDeathMarkTarget(u: Unit, ability: DeathMarkAbility, point: Vec, range = ability.range): Unit | null {
    let best: Unit | null = null;
    let bestDist = Infinity;
    for (const other of this.units.values()) {
      if (other.team === u.team || !isChampion(other) || !this.canTarget(u, other)) continue;
      if (dist(u.pos, other.pos) > range) continue;
      const d = dist(point, other.pos);
      if (d <= TARGET_PICK_RADIUS + other.def.radius && d < bestDist) {
        best = other;
        bestDist = d;
      }
    }
    return best;
  }

  /** Sweeping Blade: an enemy minion or champion near the cursor, in range, not dashed through by this unit lately. */
  private pickSweepTarget(u: Unit, ability: SweepingBladeAbility, point: Vec, range = ability.range): Unit | null {
    let best: Unit | null = null;
    let bestDist = Infinity;
    for (const other of this.units.values()) {
      if (other.team === u.team || ignoresAbilities(other) || !this.canTarget(u, other)) continue;
      if (other.statuses.some((s) => s.kind === 'sweptBy' && s.sourceId === u.id)) continue;
      if (dist(u.pos, other.pos) > range) continue;
      const d = dist(point, other.pos);
      if (d <= TARGET_PICK_RADIUS + other.def.radius && d < bestDist) {
        best = other;
        bestDist = d;
      }
    }
    return best;
  }

  /** Last Breath: the airborne enemy champion in range nearest the cursor. */
  private pickAirborneTarget(u: Unit, ability: LastBreathAbility, point: Vec): Unit | null {
    let best: Unit | null = null;
    let bestDist = Infinity;
    for (const other of this.units.values()) {
      if (other.team === u.team || !isChampion(other) || !this.canTarget(u, other) || !isAirborne(other)) continue;
      if (dist(u.pos, other.pos) > ability.range) continue;
      const d = dist(point, other.pos);
      if (d < bestDist) {
        best = other;
        bestDist = d;
      }
    }
    return best;
  }

  // --- summoner spells ----------------------------------------------------

  /**
   * Summoner spells go off at once and aren't orders: they work mid-cast and mid-attack
   * (LoL lets you Flash during a cast time), but not mid-dash. Ignite and Exhaust need an
   * enemy champion near the cursor; out of range, the champion walks up to it first.
   * Returns whether it cast, or started walking to cast.
   */
  private castSummoner(u: Unit, slot: SummonerSlot, target: Vec): boolean {
    const id = u.summoners[slot];
    if (!isChampion(u) || u.summonerCooldowns[slot] > 0 || u.dash || isDisabled(u)) return false;
    let targetId: number | null = null;
    let amount = 0;
    switch (id) {
      case 'flash': {
        const from = { ...u.pos };
        const to = sub(target, u.pos);
        const d = len(to);
        if (d > 1e-6) {
          u.pos = clampToWorld(add(u.pos, scale(to, Math.min(d, FLASH.range) / d)));
          u.facing = angleOf(to);
        }
        this.events.push({ type: 'blink', unitId: u.id, from, to: { ...u.pos }, flash: true });
        break;
      }
      case 'ignite':
      case 'exhaust': {
        const range = SUMMONERS[id].range;
        const victim = this.pickSummonerTarget(u, target, range);
        if (!victim) {
          const far = this.pickSummonerTarget(u, target, Infinity);
          if (!far) return false;
          u.postponed = null;
          u.holdPosition = false;
          this.setOrder(u, { kind: 'summonerMove', slot, targetId: far.id });
          return true;
        }
        targetId = victim.id;
        this.giveAway(u, victim);
        if (!this.authoritative) break;
        if (id === 'ignite') {
          const total = igniteDamage(u.level);
          victim.statuses = victim.statuses.filter((st) => !(st.kind === 'burn' && st.sourceId === u.id));
          victim.statuses.push({
            kind: 'burn',
            sourceId: u.id,
            perTick: total / IGNITE.ticks,
            ticksLeft: IGNITE.ticks,
            nextTick: IGNITE.duration / IGNITE.ticks,
            remaining: IGNITE.duration,
          });
          victim.statuses.push({ kind: 'grievousWounds', amount: IGNITE.grievousWounds, remaining: IGNITE.duration });
          amount = total;
        } else {
          victim.statuses.push({ kind: 'slow', amount: EXHAUST.slow, remaining: EXHAUST.duration });
          victim.statuses.push({ kind: 'exhausted', amount: EXHAUST.damageReduction, remaining: EXHAUST.duration });
        }
        break;
      }
      case 'heal': {
        if (!this.authoritative) break;
        const before = u.hp;
        u.hp = Math.min(u.stats.maxHp, u.hp + healAmount(u.level) * healingFactor(u));
        amount = u.hp - before;
        u.statuses = u.statuses.filter((st) => st.kind !== 'haste');
        u.statuses.push({ kind: 'haste', amount: HEAL.moveSpeed, remaining: HEAL.moveSpeedDuration });
        break;
      }
      case 'barrier': {
        if (!this.authoritative) break;
        amount = barrierShield(u.level);
        u.statuses.push({ kind: 'shield', amount, remaining: BARRIER.duration });
        break;
      }
    }
    u.summonerCooldowns[slot] = SUMMONERS[id].cooldown;
    this.events.push({ type: 'summoner', unitId: u.id, spell: id, targetId, amount });
    return true;
  }

  /** The enemy champion nearest the cursor (within the usual pick radius) and within `range`, center to center. */
  private pickSummonerTarget(u: Unit, point: Vec, range: number): Unit | null {
    let best: Unit | null = null;
    let bestDist = Infinity;
    for (const other of this.units.values()) {
      if (other.team === u.team || !isChampion(other) || !this.canTarget(u, other)) continue;
      if (dist(u.pos, other.pos) > range) continue;
      const d = dist(point, other.pos);
      if (d <= TARGET_PICK_RADIUS + other.def.radius && d < bestDist) {
        best = other;
        bestDist = d;
      }
    }
    return best;
  }

  // --- unit step ----------------------------------------------------------

  private stepUnit(u: Unit, dt: number): void {
    this.rechargeWards(u, dt);
    if (!this.isAlive(u)) {
      u.respawnIn -= dt;
      if (u.respawnIn <= 0) this.respawn(u);
      return;
    }

    const fountain = this.fountains[u.team];
    const healing = fountain && isChampion(u) && dist(u.pos, fountain) <= FOUNTAIN_RADIUS ? FOUNTAIN_REGEN : 0;
    const { maxHp, maxMana, hpRegen, manaRegen } = u.stats;
    // Base regeneration lands every half second; the fountain heals smoothly on top.
    const regen = this.regenTick ? REGEN_TICK_SECONDS : 0;
    u.hp = Math.min(maxHp, u.hp + (hpRegen * regen + healing * maxHp * dt) * healingFactor(u));
    if (u.def.passive?.kind === 'fury') this.drainFury(u, dt);
    else u.mana = Math.min(maxMana, u.mana + manaRegen * regen + healing * maxMana * dt);
    for (const slot of ABILITY_SLOTS) u.cooldowns[slot] = Math.max(0, u.cooldowns[slot] - dt);
    for (const slot of SUMMONER_SLOTS) u.summonerCooldowns[slot] = Math.max(0, u.summonerCooldowns[slot] - dt);
    u.attackCooldown = Math.max(0, u.attackCooldown - dt);
    if (u.postponed && (u.postponed.remaining -= dt) < 0) u.postponed = null;
    this.stepKick(u, dt);
    this.tickStatuses(u, dt);
    if (!this.isAlive(u)) return; // a detonation can kill

    // Knocked up (or locked in an animation): nothing happens until it ends. Orders are kept.
    if (isDisabled(u)) {
      this.cancelWindup(u);
      u.cast = null;
      if (isAirborne(u)) u.dash = null;
      u.statuses = u.statuses.filter((s) => s.kind !== 'rending');
      // Stuns and knock-ups break a charge (half the mana back) and end a channel.
      this.fizzleCharge(u);
      this.endRite(u);
      return;
    }

    const charge = chargingOf(u);
    if (charge) charge.elapsed += dt;
    // Channeling artillery: rooted, no attacks; a queued shot fires when it can.
    const rite = riteOf(u);
    if (rite) {
      rite.elapsed += dt;
      rite.nextShotIn = Math.max(0, rite.nextShotIn - dt);
      const ability = u.def.abilities[rite.slot];
      // From his first shot on, he shows himself to any enemy champion he could hit.
      if (rite.fired > 0 && ability?.kind === 'rite' && [...this.units.values()].some((o) => o.team !== u.team && isChampion(o) && this.isAlive(o) && dist(u.pos, o.pos) <= ability.range)) {
        this.reveal(u, dt * 2);
      }
      if (u.postponed?.slot === rite.slot && ability?.kind === 'rite' && this.riteShot(u, ability, u.postponed.target)) u.postponed = null;
      return;
    }

    this.stepRend(u, dt);
    // Rooted while casting. The order is kept, so a move resumes after the cast, like in LoL.
    if (u.cast) {
      // Grandmaster-at-Arms lets him keep moving (but not attack) through its cast time.
      const mobile = u.def.abilities[u.cast.slot]?.kind === 'grandmaster';
      u.cast.remaining -= dt;
      if (u.cast.remaining <= 0) this.finishCast(u);
      if (!mobile) return;
    }

    if (u.dash) {
      this.stepDash(u, dt);
      return;
    }

    // A postponed spell goes off as soon as nothing blocks it, until it expires.
    if (u.postponed) {
      const { slot, target } = u.postponed;
      if (this.cast(u, slot, target, true)) u.postponed = null;
      if (u.dash || (u.cast && u.def.abilities[u.cast.slot]?.kind !== 'grandmaster')) return;
    }
    const lockedOut = u.statuses.some((s) => s.kind === 'lockout');
    if (u.statuses.some((s) => s.kind === 'lockout' && s.rooted)) return;

    if (u.windup) {
      const target = this.units.get(u.windup.targetId);
      if (!target || !this.canTarget(u, target)) {
        this.cancelWindup(u);
      } else {
        u.facing = angleOf(sub(target.pos, u.pos));
        u.windup.remaining -= dt;
        if (u.windup.remaining <= 0) {
          u.windup = null;
          this.fireAttack(u, target);
        }
        return;
      }
    }

    switch (u.order.kind) {
      case 'idle':
        // LoL's auto-attack: an idle champion attacks the nearest enemy that comes into range.
        if (u.autoAttack && !u.holdPosition && !charge) {
          const target = this.nearestEnemy(u, u.pos, attackRangeOf(u) + u.def.radius);
          if (target) u.order = { kind: 'attack', targetId: target.id, auto: true };
        }
        break;
      case 'move':
        if (this.moveToward(u, u.order.target, dt)) u.order = IDLE;
        break;
      case 'attack': {
        const target = this.units.get(u.order.targetId);
        if (!target || !this.isAlive(target)) {
          u.order = IDLE;
        } else if (!this.canSee(u.team, target)) {
          this.loseTarget(u, target);
        } else if (isUntargetable(target)) {
          // Wait it out, like LoL: the order resumes when the target is targetable again.
        } else if (this.inAttackRange(u, target)) {
          u.facing = angleOf(sub(target.pos, u.pos));
          // No attacks while charging a beam.
          if (u.attackCooldown <= 0 && !charge && !u.cast && !lockedOut) this.startWindup(u, target);
        } else if (u.order.auto) {
          u.order = IDLE; // auto-attack doesn't chase
        } else {
          this.moveToward(u, target.pos, dt);
        }
        break;
      }
      case 'attackMove': {
        const target = this.nearestEnemy(u, u.pos, attackRangeOf(u) + u.def.radius, u.order.championsOnly ? isChampion : undefined);
        if (target) u.order = { kind: 'attack', targetId: target.id };
        else if (this.moveToward(u, u.order.target, dt)) u.order = IDLE;
        break;
      }
      case 'castMove': {
        const { slot, targetId } = u.order;
        const target = this.units.get(targetId);
        const ability = u.def.abilities[slot];
        if (!target || !this.canTarget(u, target) || (ability?.kind !== 'deathMark' && ability?.kind !== 'sweepingBlade' && ability?.kind !== 'dragonsRage' && ability?.kind !== 'leapStrike' && ability?.kind !== 'safeguard')) {
          u.order = IDLE;
        } else if (dist(u.pos, target.pos) <= ability.range) {
          u.order = IDLE;
          this.cast(u, slot, target.pos);
        } else {
          this.moveToward(u, target.pos, dt);
        }
        break;
      }
      case 'summonerMove': {
        const { slot, targetId } = u.order;
        const target = this.units.get(targetId);
        const spell = SUMMONERS[u.summoners[slot]];
        if (!target || !this.canTarget(u, target) || !('range' in spell) || u.summonerCooldowns[slot] > 0) {
          u.order = IDLE;
        } else if (dist(u.pos, target.pos) <= spell.range) {
          u.order = IDLE;
          this.castSummoner(u, slot, target.pos);
        } else {
          this.moveToward(u, target.pos, dt);
        }
        break;
      }
    }
  }

  /** Heals over time. More potions queue up behind the one running, as in LoL. */
  private drinkPotion(u: Unit): void {
    if (!canDrinkPotion(u)) return;
    u.potions--;
    const active = potionOf(u);
    if (active) {
      active.queued++;
      active.cooldown = POTION.cooldown;
    } else {
      const every = POTION.duration / POTION.ticks;
      u.statuses.push({ kind: 'potion', ticksLeft: POTION.ticks, nextTick: every, queued: 0, cooldown: POTION.cooldown, remaining: POTION.duration });
    }
    this.events.push({ type: 'potion', unitId: u.id });
  }

  /** Champions' average level, which wards go by. */
  private averageLevel(): number {
    const levels = [...this.units.values()].filter(isChampion).map((u) => u.level);
    return levels.reduce((sum, level) => sum + level, 0) / Math.max(1, levels.length);
  }

  /** Puts a ward at the cursor, or as near it as one can go. It isn't an order: whatever the champion was doing goes on. */
  private placeWard(u: Unit, target: Vec): void {
    const wards = u.wards;
    if (!wards || !canPlaceWard(u)) return;
    const pos = wardSpot(this, u, target);
    const level = this.averageLevel();
    wards.charges--;
    wards.cooldown = WARDING.cooldown;
    if (wards.next <= 0) wards.next = wards.total = atAverageLevel(WARDING.recharge, level);
    // The client's prediction shows its own ward until the server's arrives: an id of its own, the same in every replay.
    const ward = this.addUnit(WARD, u.team, pos, undefined, this.authoritative ? undefined : -u.id);
    const duration = atAverageLevel(WARDING.duration, level);
    ward.statuses.push({ kind: 'ward', ownerId: u.id, remaining: duration, total: duration });
    this.showWard(ward);
    this.events.push({ type: 'wardPlaced', unitId: u.id, pos: { ...pos } });
  }

  /** The enemy sees this ward for a moment. */
  private showWard(ward: Unit): void {
    ward.statuses = [...ward.statuses.filter((s) => s.kind !== 'seen'), { kind: 'seen', remaining: WARDING.seen }];
  }

  /** A ward of your side right under the cursor, however far off. */
  private farWard(u: Unit, point: Vec): Unit | null {
    const ward = this.pickNear(u, point, Infinity, (o) => isWard(o) && o.team === u.team);
    return ward && dist(point, ward.pos) <= WARD_PICK_RADIUS ? ward : null;
  }

  /** Charges come back one at a time, dead or alive. */
  private rechargeWards(u: Unit, dt: number): void {
    const wards = u.wards;
    if (!wards) return;
    wards.cooldown = Math.max(0, wards.cooldown - dt);
    if (wards.next <= 0 || (wards.next -= dt) > 0) return;
    wards.charges++;
    wards.next = wards.total = wards.charges < WARDING.charges ? atAverageLevel(WARDING.recharge, this.averageLevel()) : 0;
  }

  private tickPotion(u: Unit, dt: number): void {
    const potion = potionOf(u);
    if (!potion) return;
    potion.cooldown = Math.max(0, potion.cooldown - dt);
    potion.remaining -= dt;
    potion.nextTick -= dt;
    if (potion.nextTick > 1e-9) return;
    u.hp = Math.min(u.stats.maxHp, u.hp + (POTION.heal / POTION.ticks) * healingFactor(u));
    potion.nextTick += POTION.duration / POTION.ticks;
    potion.ticksLeft--;
    if (potion.ticksLeft > 0) return;
    if (potion.queued <= 0) {
      potion.remaining = 0;
      return;
    }
    potion.queued--;
    potion.ticksLeft = POTION.ticks;
    potion.remaining = POTION.duration;
  }

  private tickStatuses(u: Unit, dt: number): void {
    // Ignite's burn ticks once a second; its caster gets the kill.
    for (const s of u.statuses) {
      if (s.kind !== 'burn') continue;
      s.nextTick -= dt;
      if (s.nextTick > 1e-9 || s.ticksLeft <= 0) continue;
      s.nextTick += IGNITE.duration / IGNITE.ticks;
      s.ticksLeft--;
      if (s.ticksLeft <= 0) s.remaining = 0;
      if (this.authoritative) this.damage(u, s.sourceId, s.perTick, 'true', 'ignite', false);
      if (!this.isAlive(u)) return;
    }
    this.tickPotion(u, dt);
    for (const s of u.statuses) {
      if (s.kind !== 'burn' && s.kind !== 'potion') s.remaining -= dt;
      if (s.kind !== 'recast') continue;
      if (s.delay) s.delay = Math.max(0, s.delay - dt);
      // The mark died with its target: nothing left to dash to.
      const marked = s.targetId === null ? null : this.units.get(s.targetId);
      if (marked === undefined || (marked && !this.isAlive(marked))) s.remaining = 0;
    }
    const evasion = evasionOf(u);
    if (evasion) {
      const ability = u.def.abilities[evasion.slot];
      evasion.elapsed += dt;
      if (ability?.kind === 'counterStrike' && evasion.elapsed >= ability.minTime - 1e-9 && evasion.remaining > 0 && !recastOf(u, evasion.slot)) {
        this.openRecast(u, evasion.slot, evasion.remaining, null);
      }
      if (evasion.remaining <= 0) this.strikeBack(u, evasion);
    }
    this.burnAround(u, dt);
    // A charge held too long fizzles; a channel that runs out ends (both handle their own refunds).
    for (const s of u.statuses) {
      if (s.remaining > 0) continue;
      if (s.kind === 'charging') this.fizzleCharge(u);
      if (s.kind === 'rite') this.endRite(u);
    }
    // Last Breath lets go early if its target is gone.
    const held = lastBreathOf(u);
    const victim = held && this.units.get(held.targetId);
    if (held && (!victim || !this.isAlive(victim))) u.statuses = u.statuses.filter((s) => s !== held);
    const expired = u.statuses.filter((s) => s.remaining <= 0);
    u.statuses = u.statuses.filter((s) => s.remaining > 0);
    for (const s of expired) {
      if (s.kind === 'deathMark' && this.authoritative) {
        this.damage(u, s.sourceId, s.baseDamage + s.pct * s.stored, s.damageType, 'R', true);
        if (!this.isAlive(u)) return;
      }
      if (s.kind === 'lastBreath' && this.authoritative) this.landLastBreath(u, s.slot, this.units.get(s.targetId)!);
      if (s.kind === 'readied') this.startCooldown(u, s.slot);
      if (s.kind === 'ward') u.respawnIn = Infinity; // its time is up
      // Attack stacks fall off one at a time.
      if (s.kind === 'attackSpeed' && u.def.passive?.kind === 'attackStacks' && s.stacks > 1) {
        u.statuses.push({ ...s, stacks: s.stacks - 1, remaining: u.def.passive.falloff });
      }
      if (s.kind === 'dominus') {
        // The bonus health stays as long as it fits under his normal maximum.
        u.stats = unitStats(u);
        u.hp = Math.min(u.hp, u.stats.maxHp);
      }
    }
  }

  private stepDash(u: Unit, dt: number): void {
    const dash = u.dash!;
    if (dash.follow) {
      this.stepFollowDash(u, dash.follow, dt);
      return;
    }
    dash.remaining -= dt;
    const t = clamp(1 - dash.remaining / dash.total, 0, 1);
    const from = u.pos;
    u.pos = lerpVec(dash.from, dash.to, t);
    if (dash.slice) this.sliceThrough(u, from, dash.slice);
    if (dash.remaining > 0) return;
    u.pos = { ...dash.to };
    u.dash = null;
    if (dash.circleQ) this.tempestCircle(u);
    const victim = dash.markTargetId === null ? undefined : this.units.get(dash.markTargetId);
    const ability = u.def.abilities.R;
    if (!victim || !this.isAlive(victim) || ability?.kind !== 'deathMark' || !this.authoritative) return;
    victim.statuses.push({
      kind: 'deathMark',
      sourceId: u.id,
      remaining: ability.markDuration,
      stored: 0,
      damageType: ability.damageType,
      pct: atRank(ability.storedPct, u.ranks.R),
      baseDamage: ability.adRatio * u.stats.attackDamage,
    });
    this.events.push({ type: 'deathMarked', unitId: victim.id, sourceId: u.id });
  }

  /** A dash that chases its target and lands on contact (Resonating Strike, Safeguard). */
  private stepFollowDash(u: Unit, follow: { targetId: number; speed: number; slot: AbilitySlot }, dt: number): void {
    const target = this.units.get(follow.targetId);
    if (!target && !this.authoritative) {
      // Out of your sight, not out of the match: hold course until the server says where it leads.
      u.pos = clampToWorld(add(u.pos, scale(fromAngle(u.facing), follow.speed * dt)));
      return;
    }
    if (!target || !this.isTargetable(target)) {
      u.dash = null; // it vanished or died: stop where we are
      return;
    }
    const to = sub(target.pos, u.pos);
    const d = len(to);
    // Onto the very spot of a ward; next to anyone else.
    const contact = isWard(target) ? 0 : u.def.radius + target.def.radius;
    const stepLen = follow.speed * dt;
    if (d > 0) u.facing = angleOf(to);
    if (d - contact > stepLen) {
      u.pos = clampToWorld(add(u.pos, scale(to, stepLen / Math.max(d, 1e-6))));
      return;
    }
    if (d > contact) u.pos = clampToWorld(add(u.pos, scale(to, (d - contact) / d)));
    u.dash = null;
    const ability = u.def.abilities[follow.slot];
    if (ability?.kind === 'leapStrike') {
      this.landLeap(u, target, follow.slot, ability);
    } else if (ability?.kind === 'safeguard') {
      this.shieldFromSafeguard(u, target, follow.slot, ability);
    } else if (ability?.kind === 'sonicWave') {
      // Resonating Strike: up to double damage against a target missing all its health.
      target.statuses = target.statuses.filter((s) => !(s.kind === 'sonicMark' && s.sourceId === u.id));
      if (!this.authoritative) return;
      const base = atRank(ability.damage, u.ranks[follow.slot]) + ability.bonusAdRatio * bonusAttackDamage(u);
      const missing = 1 - target.hp / target.stats.maxHp;
      this.events.push({ type: 'resonate', unitId: u.id, targetId: target.id, pos: { ...target.pos } });
      this.hit(target, u.id, base * (1 + ability.missingHpBonus * missing), follow.slot);
    }
  }

  /** Walks toward `target`, around the alcove's corners; true once the unit has arrived. */
  private moveToward(u: Unit, target: Vec, dt: number): boolean {
    const stop = nextStop(u.pos, target);
    return this.walkStraight(u, stop, dt) && stop === target;
  }

  /** Returns true once the unit has arrived. */
  private walkStraight(u: Unit, target: Vec, dt: number): boolean {
    const to = sub(target, u.pos);
    const d = len(to);
    if (d < 1e-6) return true;
    const stepLen = moveSpeedOf(u) * dt;
    if (d <= stepLen) {
      u.facing = turnToward(u.facing, angleOf(to), u.def.turnRate * dt);
      u.pos = clampToWorld(target);
      return true;
    }
    const dir = this.steerAroundStructures(u, scale(to, 1 / d), stepLen);
    u.facing = turnToward(u.facing, angleOf(dir), u.def.turnRate * dt);
    u.pos = clampToWorld(add(u.pos, scale(dir, stepLen)));
    return false;
  }

  /** Walking into a turret slides along its edge, toward whichever side is closer to where the unit is heading. */
  private steerAroundStructures(u: Unit, dir: Vec, stepLen: number): Vec {
    for (const t of this.units.values()) {
      if (t === u || !isStructure(t) || !this.isAlive(t)) continue;
      const next = add(u.pos, scale(dir, stepLen));
      if (dist(next, t.pos) >= u.def.radius + t.def.radius) continue;
      const out = normalize(sub(u.pos, t.pos));
      if (dir.x * out.x + dir.y * out.y >= 0) continue; // already heading away
      const left = { x: -out.y, y: out.x };
      const side = dir.x * left.x + dir.y * left.y >= 0 ? 1 : -1;
      dir = scale(left, side);
    }
    return dir;
  }

  private startWindup(u: Unit, target: Unit): void {
    const period = this.attackPeriod(u);
    const readied = this.readiedAgainst(u, target);
    const windup = readied?.ability.kind === 'rend' ? readied.ability.windup : period * u.def.windupPct;
    u.windup = { remaining: windup, total: windup, targetId: target.id, ...(readied || masteryReady(u) ? { sure: true } : {}) };
    u.attackCooldown = period;
    this.events.push({ type: 'attackStart', unitId: u.id });
  }

  private fireAttack(u: Unit, target: Unit): void {
    this.events.push({ type: 'attackFired', unitId: u.id, targetId: target.id });
    this.giveAway(u, target);
    this.addTempo(u);
    this.enterCombat(u);
    const readied = this.readiedAgainst(u, target);
    if (readied) this.endReadied(u);
    if (readied?.ability.kind === 'rend') {
      this.startRend(u, target, readied.slot, readied.ability);
      return;
    }
    if (!this.authoritative) return;
    const damage = this.attackDamage(u, target);
    if (u.def.attackProjectileSpeed <= 0) {
      if (!this.hit(target, u.id, damage, 'attack')) return;
      if (readied?.ability.kind === 'empower') this.empoweredHit(u, target, readied.slot, readied.ability);
      this.masteryHit(u, target);
      return;
    }
    this.fireHoming(u, target, 'attack', u.def.attackProjectileSpeed, damage);
  }

  /** Damage of one basic attack against this target, with LoL's turret and minion rules. */
  private attackDamage(u: Unit, target: Unit): number {
    const turret = u.def.turret;
    if (turret) {
      // Shots at minions take a fixed share of their max health.
      if (!isChampion(target)) return target.def.turretDamagePct ? target.stats.maxHp * target.def.turretDamagePct : u.stats.attackDamage;
      // Each shot at a champion heats the turret up (+50%, up to +150%) until it stops shooting champions for a while.
      const heat = this.heat.get(u.id);
      const stacks = heat && this.time - heat.lastShot <= turret.heatResetSeconds ? heat.stacks : 0;
      this.heat.set(u.id, { stacks: Math.min(turret.maxHeatStacks, stacks + 1), lastShot: this.time });
      return u.stats.attackDamage * (1 + turret.heatPerShot * stacks);
    }
    const minion = u.def.minion;
    if (minion) {
      if (isChampion(target)) return u.stats.attackDamage * minion.vsChampions;
      if (isStructure(target)) return u.stats.attackDamage * minion.vsStructures;
      if (isMinion(target)) return u.stats.attackDamage + target.hp * minion.vsMinionsCurrentHp;
    }
    const meleeVsTurret = isStructure(target) && u.def.attackProjectileSpeed <= 0 ? (target.def.turret?.meleeChampionDamageTaken ?? 1) : 1;
    return u.stats.attackDamage * meleeVsTurret;
  }

  private fireHoming(u: Unit, target: Unit, source: HitBy, speed: number, damage: number): void {
    const muzzle = add(u.pos, scale(normalize(sub(target.pos, u.pos)), u.def.radius));
    this.projectiles.push({
      kind: 'homing',
      id: this.nextId++,
      ownerId: u.id,
      champ: u.def.id,
      team: u.team,
      pos: muzzle,
      prev: { ...muzzle },
      speed,
      damage,
      source,
      targetId: target.id,
    });
  }

  private finishCast(u: Unit): void {
    const { slot, dir, target, targetId, range } = u.cast!;
    u.cast = null;
    const ability = u.def.abilities[slot];
    if (!ability) return;
    const castPos = { ...u.pos };
    if (targetId !== null) this.giveAway(u, this.units.get(targetId));
    const whirlwind = ability.kind === 'steelTempest' && stormStacks(u) >= ability.stacksForTornado;
    switch (ability.kind) {
      case 'skillshot':
        if (this.authoritative) this.fireSkillshots(u, slot, ability, dir, target);
        break;
      case 'blink':
        this.blink(u, slot, ability, dir, target);
        break;
      case 'shadow': {
        const dest = clampToWorld(add(u.pos, scale(dir, Math.min(ability.range, dist(u.pos, target)))));
        this.spawnShadow(u, slot, u.pos, dest, ability.dashSpeed, ability.duration);
        break;
      }
      case 'area':
        this.slash(u, slot, ability);
        break;
      case 'deathMark':
        this.startDeathMarkDash(u, ability, targetId);
        break;
      case 'steelTempest':
        this.tempest(u, slot, ability, dir);
        break;
      case 'windWall':
        if (this.authoritative) this.raiseWall(u, slot, ability, dir);
        break;
      case 'sweepingBlade':
        this.sweep(u, slot, ability, targetId);
        break;
      case 'lastBreath':
        this.lastBreath(u, slot, ability, targetId);
        break;
      case 'arcanopulse':
        this.beam(u, slot, ability, dir, range ?? ability.minRange);
        break;
      case 'sonicWave':
        if (this.authoritative) this.sonicWave(u, slot, ability, dir);
        break;
      case 'safeguard':
        this.safeguard(u, slot, ability, targetId);
        break;
      case 'tempest':
        this.tempestStomp(u, slot, ability);
        break;
      case 'dragonsRage':
        this.dragonsRage(u, slot, ability, targetId);
        break;
      case 'cull':
        this.cull(u, slot, ability);
        break;
      case 'slice':
        this.slice(u, slot, ability, dir, false);
        break;
      case 'dominus':
        this.dominus(u, slot, ability);
        break;
      case 'leapStrike':
        this.leap(u, slot, ability, targetId);
        break;
      case 'grandmaster':
        this.grandmaster(u, slot, ability);
        break;
      case 'eye': {
        const rank = u.ranks[slot];
        const offset = sub(target, u.pos);
        const d = len(offset);
        const pos = clampToWorld(d > ability.range ? add(u.pos, scale(offset, ability.range / d)) : target);
        const damage = atRank(ability.damage, rank) + ability.apRatio * abilityPowerOf(u);
        this.spawnZone(u, slot, 'eye', pos, ability.radius, ability.centerRadius, ability.delay, damage, damage * ability.centerMultiplier, ability.slow, atRank(ability.centerSlow, rank), ability.slowDuration);
        break;
      }
    }
    this.events.push({ type: 'castFired', unitId: u.id, slot, pos: castPos, dir, target: { ...target }, ...(whirlwind ? { form: 'whirlwind' } : {}) });
  }

  private mimics(u: Unit, slot: AbilitySlot): Shadow[] {
    return u.def.shadowMimics?.includes(slot) ? this.ownShadows(u) : [];
  }

  private newCast(ownerId: number): number {
    const id = this.nextId++;
    this.casts.set(id, { ownerId, time: this.time, own: new Set(), shadow: new Set(), refunded: false });
    return id;
  }

  /** Range is measured from the caster's center, like LoL. Shadows throw copies at the same point. */
  private fireSkillshots(u: Unit, slot: AbilitySlot, ability: SkillshotAbility, dir: Vec, target: Vec): void {
    const shadows = this.mimics(u, slot);
    const castId = shadows.length ? this.newCast(u.id) : 0;
    this.fireSkillshot(u, slot, ability, u.pos, dir, castId, false);
    for (const shadow of shadows) {
      const shadowDir = normalize(sub(target, shadow.pos));
      this.fireSkillshot(u, slot, ability, shadow.pos, shadowDir.x || shadowDir.y ? shadowDir : dir, castId, true);
    }
  }

  private fireSkillshot(
    u: Unit,
    slot: AbilitySlot,
    ability: SkillshotAbility,
    from: Vec,
    dir: Vec,
    castId: number,
    fromShadow: boolean,
  ): void {
    this.projectiles.push({
      kind: 'skillshot',
      id: this.nextId++,
      ownerId: u.id,
      champ: u.def.id,
      team: u.team,
      pos: { ...from },
      prev: { ...from },
      speed: ability.speed,
      damage: atRank(ability.damage, u.ranks[slot]) + (ability.adRatio ?? 0) * u.stats.attackDamage + (ability.bonusAdRatio ?? 0) * bonusAttackDamage(u) + (ability.apRatio ?? 0) * abilityPowerOf(u),
      slot,
      dir,
      width: ability.width,
      range: ability.range,
      travelled: 0,
      stopsAtFirstHit: ability.stopsAtFirstHit,
      subsequentDamage: ability.subsequentDamage === undefined ? atRank(ability.damage, u.ranks[slot]) : atRank(ability.subsequentDamage, u.ranks[slot]),
      hitIds: [],
      castId,
      fromShadow,
      ...(ability.stun ? { stun: ability.stun } : {}),
    });
  }

  private blink(u: Unit, slot: AbilitySlot, ability: BlinkAbility, dir: Vec, target: Vec): void {
    const from = { ...u.pos };
    u.pos = clampToWorld(add(u.pos, scale(dir, Math.min(ability.range, dist(from, target)))));
    this.events.push({ type: 'blink', unitId: u.id, from, to: { ...u.pos } });
    if (!ability.bolt || !this.authoritative) return;

    // Bolt the nearest enemy in range, preferring one carrying this unit's mark.
    let best: Unit | null = null;
    let bestScore = Infinity;
    for (const other of this.units.values()) {
      if (other.team === u.team || ignoresAbilities(other) || !this.isTargetable(other)) continue;
      const d = dist(u.pos, other.pos);
      if (d > ability.bolt.range) continue;
      const marked = other.statuses.some((s) => s.kind === 'mark' && s.sourceId === u.id);
      const score = d - (marked ? 1e6 : 0);
      if (score < bestScore) {
        best = other;
        bestScore = score;
      }
    }
    if (!best) return;
    this.reveal(best, ability.bolt.reveals);
    this.fireHoming(u, best, slot, ability.bolt.speed, atRank(ability.bolt.damage, u.ranks[slot]));
  }

  private spawnShadow(u: Unit, slot: AbilitySlot, at: Vec, dashTo: Vec | null, dashSpeed: number, duration: number): void {
    this.shadows = this.shadows.filter((s) => !(s.ownerId === u.id && s.slot === slot));
    this.shadows.push({
      id: this.nextId++,
      ownerId: u.id,
      team: u.team,
      slot,
      pos: { ...at },
      prev: { ...at },
      dashTo,
      dashSpeed,
      remaining: duration,
      swapped: false,
    });
  }

  /** One slash per enemy per cast, from the caster and from each shadow. */
  private slash(u: Unit, slot: AbilitySlot, ability: AreaAbility): void {
    const shadows = this.mimics(u, slot);
    this.events.push({ type: 'slash', unitId: u.id, pos: { ...u.pos }, radius: ability.radius });
    const shadowRadius = ability.shadowRadius ?? ability.radius;
    for (const s of shadows) this.events.push({ type: 'slash', unitId: u.id, pos: { ...s.pos }, radius: shadowRadius });
    if (!this.authoritative) return;

    const castId = shadows.length ? this.newCast(u.id) : 0;
    for (const enemy of this.units.values()) {
      if (enemy.team === u.team || ignoresAbilities(enemy) || !this.isTargetable(enemy)) continue;
      const byOwn = dist(u.pos, enemy.pos) <= ability.radius;
      const byShadows = shadows.filter((s) => dist(s.pos, enemy.pos) <= shadowRadius).length;
      if (!byOwn && !byShadows) continue;

      if (castId) {
        if (byOwn) this.recordCastHit(castId, enemy.id, false);
        if (byShadows) this.recordCastHit(castId, enemy.id, true);
      }
      this.hit(enemy, u.id, atRank(ability.damage, u.ranks[slot]), slot);
      if (!this.isAlive(enemy)) continue;
      if (byShadows && ability.shadowSlow) {
        const { amount, enhancedAmount, duration } = ability.shadowSlow;
        const strength = atRank(byShadows + (byOwn ? 1 : 0) >= 2 ? enhancedAmount : amount, u.ranks[slot]);
        enemy.statuses.push({ kind: 'slow', amount: strength, remaining: duration });
      }
      if (byOwn && ability.cooldownRefund && isChampion(enemy)) {
        const { slot: refundSlot, seconds } = ability.cooldownRefund;
        u.cooldowns[refundSlot] = Math.max(0, u.cooldowns[refundSlot] - seconds);
      }
    }
  }

  private startDeathMarkDash(u: Unit, ability: DeathMarkAbility, targetId: number | null): void {
    const victim = targetId === null ? undefined : this.units.get(targetId);
    if (!victim || !this.isAlive(victim) || !this.canSee(u.team, victim)) {
      // The target died or got out of sight during the wait: the cast fizzles, like LoL.
      u.statuses = u.statuses.filter((s) => s.kind !== 'untargetable');
      this.shadows = this.shadows.filter((s) => !(s.ownerId === u.id && s.slot === 'R'));
      u.cooldowns.R = DEATH_MARK_FIZZLE_COOLDOWN;
      return;
    }
    const away = normalize(sub(victim.pos, u.pos));
    const to = clampToWorld(add(victim.pos, scale(away.x || away.y ? away : fromAngle(u.facing), ability.landBehind)));
    u.facing = angleOf(away);
    u.dash = { from: { ...u.pos }, to, remaining: ability.dashTime, total: ability.dashTime, markTargetId: victim.id };
  }

  // --- the wandering swordsman (Steel Tempest, Wind Wall, Sweeping Blade, Last Breath) ---

  /** A thrust down the aim line, or, with enough stacks, the whirlwind. */
  private tempest(u: Unit, slot: AbilitySlot, ability: SteelTempestAbility, dir: Vec): void {
    const damage = atRank(ability.damage, u.ranks[slot]) + ability.adRatio * u.stats.attackDamage;
    if (stormStacks(u) >= ability.stacksForTornado) {
      u.statuses = u.statuses.filter((s) => s.kind !== 'gatheringStorm');
      if (!this.authoritative) return;
      const { range, speed, width, knockup } = ability.tornado;
      this.projectiles.push({
        kind: 'skillshot',
        id: this.nextId++,
        ownerId: u.id,
        champ: u.def.id,
        team: u.team,
        pos: { ...u.pos },
        prev: { ...u.pos },
        speed,
        damage,
        slot,
        dir,
        width,
        range,
        travelled: 0,
        stopsAtFirstHit: false,
        subsequentDamage: damage,
        hitIds: [],
        castId: 0,
        fromShadow: false,
        knockup,
      });
      return;
    }
    this.events.push({ type: 'thrust', unitId: u.id, pos: { ...u.pos }, dir, range: ability.range, width: ability.width });
    if (!this.authoritative) return;
    let hitAny = false;
    for (const enemy of this.units.values()) {
      if (enemy.team === u.team || ignoresAbilities(enemy) || !this.isTargetable(enemy)) continue;
      if (!laneTouchesCircle(u.pos, dir, ability.range, ability.width, enemy.pos, enemy.def.radius)) continue;
      this.hit(enemy, u.id, damage, slot);
      hitAny = true;
    }
    if (hitAny) this.addStormStack(u, ability);
  }

  /** A released charged beam: everything in the line takes the hit at once. Wind walls don't stop it. */
  private beam(u: Unit, slot: AbilitySlot, ability: ArcanopulseAbility, dir: Vec, range: number): void {
    this.events.push({ type: 'beam', unitId: u.id, pos: { ...u.pos }, dir, range, width: ability.width });
    if (!this.authoritative) return;
    const damage = atRank(ability.damage, u.ranks[slot]) + ability.apRatio * abilityPowerOf(u);
    for (const enemy of [...this.units.values()]) {
      if (enemy.team === u.team || ignoresAbilities(enemy) || !this.isTargetable(enemy)) continue;
      if (!laneTouchesCircle(u.pos, dir, range, ability.width, enemy.pos, enemy.def.radius)) continue;
      this.hit(enemy, u.id, damage, slot);
    }
  }

  private sonicWave(u: Unit, slot: AbilitySlot, ability: SonicWaveAbility, dir: Vec): void {
    this.projectiles.push({
      kind: 'skillshot',
      id: this.nextId++,
      ownerId: u.id,
      champ: u.def.id,
      team: u.team,
      pos: { ...u.pos },
      prev: { ...u.pos },
      speed: ability.speed,
      damage: atRank(ability.damage, u.ranks[slot]) + ability.bonusAdRatio * bonusAttackDamage(u),
      slot,
      dir,
      width: ability.width,
      range: ability.range,
      travelled: 0,
      stopsAtFirstHit: true,
      subsequentDamage: 0,
      hitIds: [],
      castId: 0,
      fromShadow: false,
      sonicMark: true,
    });
  }

  /** The missile hit: mark the target and open the recast that dashes to it. */
  private applySonicMark(owner: Unit, target: Unit, slot: AbilitySlot): void {
    const ability = owner.def.abilities[slot];
    if (ability?.kind !== 'sonicWave' || !this.isAlive(target) || !this.isAlive(owner)) return;
    target.statuses = target.statuses.filter((s) => !(s.kind === 'sonicMark' && s.sourceId === owner.id));
    target.statuses.push({ kind: 'sonicMark', sourceId: owner.id, remaining: ability.markDuration });
    this.openRecast(owner, slot, ability.markDuration, target.id);
    this.events.push({ type: 'marked', unitId: target.id, sourceId: owner.id });
  }

  /** Dash to an ally and shield you both, or shield yourself in place. */
  private safeguard(u: Unit, slot: AbilitySlot, ability: SafeguardAbility, targetId: number | null): void {
    this.openRecast(u, slot, ability.recastWindow, null);
    const ally = targetId === null ? undefined : this.units.get(targetId);
    if (ally && this.isAlive(ally)) {
      if (isWard(ally)) this.showWard(ally);
      const speed = ability.dashSpeed + ability.dashSpeedMoveRatio * moveSpeedOf(u);
      u.dash = { from: { ...u.pos }, to: { ...ally.pos }, remaining: Infinity, total: Infinity, markTargetId: null, follow: { targetId: ally.id, speed, slot } };
      u.facing = angleOf(sub(ally.pos, u.pos));
      return;
    }
    this.shieldFromSafeguard(u, u, slot, ability);
  }

  private shieldFromSafeguard(u: Unit, ally: Unit, slot: AbilitySlot, ability: SafeguardAbility): void {
    const amount = atRank(ability.shield, u.ranks[slot]) + ability.apRatio * abilityPowerOf(u);
    // The caster is always shielded; an allied champion it lands on is too.
    for (const unit of ally !== u && isChampion(ally) ? [u, ally] : [u]) {
      unit.statuses.push({ kind: 'shield', amount, remaining: ability.shieldDuration });
    }
  }

  /** A stomp around the caster: damage and a mark on everything hit, which opens the recast. */
  private tempestStomp(u: Unit, slot: AbilitySlot, ability: TempestAbility): void {
    this.events.push({ type: 'slash', unitId: u.id, pos: { ...u.pos }, radius: ability.radius });
    if (!this.authoritative) return;
    const damage = atRank(ability.damage, u.ranks[slot]) + ability.adRatio * u.stats.attackDamage;
    let hitAny = false;
    for (const enemy of [...this.units.values()]) {
      if (enemy.team === u.team || ignoresAbilities(enemy) || !this.isTargetable(enemy)) continue;
      if (dist(u.pos, enemy.pos) > ability.radius) continue;
      this.hit(enemy, u.id, damage, slot);
      if (!this.isAlive(enemy)) continue;
      enemy.statuses = enemy.statuses.filter((s) => !(s.kind === 'tempestMark' && s.sourceId === u.id));
      enemy.statuses.push({ kind: 'tempestMark', sourceId: u.id, remaining: ability.markDuration });
      hitAny = true;
    }
    if (hitAny) this.openRecast(u, slot, ability.recastWindow, null, ability.recastDelay);
  }

  /** The kick: damage, then the target flies straight away, airborne, crashing into others. */
  private dragonsRage(u: Unit, slot: AbilitySlot, ability: DragonsRageAbility, targetId: number | null): void {
    const victim = targetId === null ? undefined : this.units.get(targetId);
    if (!victim || !this.canTarget(u, victim)) {
      u.cooldowns[slot] = 0; // the target got away or out of sight during the wind-up: no cooldown, like LoL
      return;
    }
    if (!this.authoritative) return;
    const damage = atRank(ability.damage, u.ranks[slot]) + ability.bonusAdRatio * bonusAttackDamage(u);
    let dir = normalize(sub(victim.pos, u.pos));
    if (dir.x === 0 && dir.y === 0) dir = fromAngle(u.facing);
    this.hit(victim, u.id, damage, slot);
    if (!this.isAlive(victim)) return;
    const to = clampToWorld(add(victim.pos, scale(dir, ability.knockDistance)));
    victim.statuses = victim.statuses.filter((s) => s.kind !== 'kicked');
    victim.statuses.push({ kind: 'kicked', from: { ...victim.pos }, to, remaining: ability.knockTime, total: ability.knockTime, sourceId: u.id, slot, damage, hitIds: [] });
    this.knockUp(victim, ability.airborne, u.id);
    victim.order = IDLE;
  }

  /** Flies a kicked unit along its path; every enemy of the kicker it touches takes the hit once. */
  private stepKick(u: Unit, dt: number): void {
    const kick = u.statuses.find((s): s is Extract<Status, { kind: 'kicked' }> => s.kind === 'kicked');
    if (!kick) return;
    const t = clamp(1 - (kick.remaining - dt) / kick.total, 0, 1);
    u.pos = lerpVec(kick.from, kick.to, t);
    const kicker = this.units.get(kick.sourceId);
    const ability = kicker?.def.abilities[kick.slot];
    if (!this.authoritative || !kicker || ability?.kind !== 'dragonsRage') return;
    for (const other of [...this.units.values()]) {
      if (other.id === u.id || other.team === kicker.team || ignoresAbilities(other) || !this.isTargetable(other) || kick.hitIds.includes(other.id)) continue;
      if (dist(u.pos, other.pos) > ability.collisionRadius) continue;
      kick.hitIds.push(other.id);
      this.hit(other, kicker.id, kick.damage, kick.slot);
      if (this.isAlive(other)) this.knockUp(other, ability.collisionKnockup, kicker.id);
    }
  }

  /** Steel Tempest cast during a dash: a circle around where it ended, knocking up if the whirlwind was ready. */
  private tempestCircle(u: Unit): void {
    const ability = u.def.abilities.Q;
    if (ability?.kind !== 'steelTempest' || !this.isAlive(u)) return;
    const tornado = stormStacks(u) >= ability.stacksForTornado;
    if (tornado) u.statuses = u.statuses.filter((s) => s.kind !== 'gatheringStorm');
    this.events.push({ type: 'slash', unitId: u.id, pos: { ...u.pos }, radius: ability.dashRadius });
    this.events.push({ type: 'castFired', unitId: u.id, slot: 'Q', pos: { ...u.pos }, dir: fromAngle(u.facing), target: { ...u.pos }, ...(tornado ? { form: 'whirlwind' } : {}) });
    if (!this.authoritative) return;
    const damage = atRank(ability.damage, u.ranks.Q) + ability.adRatio * u.stats.attackDamage;
    let hitAny = false;
    for (const enemy of this.units.values()) {
      if (enemy.team === u.team || ignoresAbilities(enemy) || !this.isTargetable(enemy)) continue;
      if (dist(u.pos, enemy.pos) > ability.dashRadius) continue;
      this.hit(enemy, u.id, damage, 'Q');
      if (tornado && this.isAlive(enemy)) this.knockUp(enemy, ability.tornado.knockup, u.id);
      hitAny = true;
    }
    if (hitAny && !tornado) this.addStormStack(u, ability);
  }

  private addStormStack(u: Unit, ability: SteelTempestAbility): void {
    const status = u.statuses.find((s) => s.kind === 'gatheringStorm');
    if (status?.kind === 'gatheringStorm') {
      status.stacks = Math.min(ability.stacksForTornado, status.stacks + 1);
      status.remaining = ability.stackDuration;
    } else {
      u.statuses.push({ kind: 'gatheringStorm', stacks: 1, remaining: ability.stackDuration });
    }
  }

  /** Airborne for `seconds`, or longer if already airborne for longer. */
  private knockUp(target: Unit, seconds: number, sourceId: number): void {
    if (ignoresAbilities(target) || !this.isAlive(target)) return;
    const status = target.statuses.find((s) => s.kind === 'airborne');
    if (status?.kind === 'airborne') {
      if (status.remaining < seconds) {
        status.total += seconds - status.remaining;
        status.remaining = seconds;
      }
    } else {
      target.statuses.push({ kind: 'airborne', remaining: seconds, total: seconds });
    }
    this.events.push({ type: 'knockup', unitId: target.id, sourceId });
  }

  private raiseWall(u: Unit, slot: AbilitySlot, ability: WindWallAbility, dir: Vec): void {
    const id = this.nextId++;
    const pos = clampToWorld(add(u.pos, scale(dir, ability.distance)));
    this.lightUp(id, u.team, pos, ability.sight, ability.duration);
    this.walls.push({
      id,
      ownerId: u.id,
      team: u.team,
      pos,
      dir,
      width: atRank(ability.width, u.ranks[slot]),
      remaining: ability.duration,
      total: ability.duration,
    });
  }

  /** Dashes a fixed distance through the target, hitting it on the way in. */
  private sweep(u: Unit, slot: AbilitySlot, ability: SweepingBladeAbility, targetId: number | null): void {
    const victim = targetId === null ? undefined : this.units.get(targetId);
    if (!victim) return;
    let dir = normalize(sub(victim.pos, u.pos));
    if (dir.x === 0 && dir.y === 0) dir = fromAngle(u.facing);
    const to = clampToWorld(add(u.pos, scale(dir, ability.dashDistance)));
    const speed = ability.dashSpeed + ability.dashSpeedMoveRatio * moveSpeedOf(u);
    const time = Math.max(1e-3, dist(u.pos, to) / speed);
    u.facing = angleOf(dir);
    u.dash = { from: { ...u.pos }, to, remaining: time, total: time, markTargetId: null, sweep: true };
    victim.statuses.push({ kind: 'sweptBy', sourceId: u.id, remaining: atRank(ability.targetCooldown, u.ranks[slot]) });

    const status = u.statuses.find((s) => s.kind === 'sweepStacks');
    const stacks = status?.kind === 'sweepStacks' ? status.stacks : 0;
    if (status?.kind === 'sweepStacks') {
      status.stacks = Math.min(ability.maxStacks, stacks + 1);
      status.remaining = ability.stackDuration;
    } else {
      u.statuses.push({ kind: 'sweepStacks', stacks: 1, remaining: ability.stackDuration });
    }
    if (!this.authoritative) return;
    const damage = atRank(ability.damage, u.ranks[slot]) * (1 + ability.stackBonus * stacks) + ability.bonusAdRatio * bonusAttackDamage(u);
    this.hit(victim, u.id, damage, slot);
  }

  /**
   * Where Last Breath comes out: on the target's far side, or as near to it as he can stand
   * out of reach of the enemy turrets.
   */
  private behind(u: Unit, victim: Unit): Vec {
    let away = normalize(sub(victim.pos, u.pos));
    if (away.x === 0 && away.y === 0) away = fromAngle(u.facing);
    const turrets = [...this.units.values()].filter((o) => o.team !== u.team && isStructure(o) && this.isAlive(o));
    const spot = (turn: number) => clampToWorld(add(victim.pos, scale(fromAngle(angleOf(away) + turn), victim.def.radius + LAST_BREATH_GAP)));
    const safe = (p: Vec) => turrets.every((t) => dist(t.pos, p) > t.def.attackRange + t.def.radius + u.def.radius);
    for (const turn of [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1]) {
      const p = spot(turn * Math.PI);
      if (safe(p)) return p;
    }
    return spot(0);
  }

  /** Blinks behind an airborne enemy champion and holds it in the air; the damage comes as they land. */
  private lastBreath(u: Unit, slot: AbilitySlot, ability: LastBreathAbility, targetId: number | null): void {
    const victim = targetId === null ? undefined : this.units.get(targetId);
    if (!victim || !this.isAlive(victim)) return;
    const from = { ...u.pos };
    u.pos = this.behind(u, victim);
    u.facing = angleOf(sub(victim.pos, u.pos));
    u.mana = u.stats.maxMana; // full Flow
    u.order = IDLE;
    u.statuses.push({ kind: 'lastBreath', slot, targetId: victim.id, remaining: ability.suspend, total: ability.suspend });
    this.events.push({ type: 'lastBreath', unitId: u.id, targetId: victim.id, from, to: { ...u.pos }, seconds: ability.suspend });
    if (!this.authoritative) return;
    victim.facing = angleOf(sub(u.pos, victim.pos));
    this.knockUp(victim, ability.suspend, u.id);
  }

  /** The end of Last Breath: both come down, and the target takes the damage. */
  private landLastBreath(u: Unit, slot: AbilitySlot, victim: Unit): void {
    const ability = u.def.abilities[slot];
    if (ability?.kind !== 'lastBreath') return;
    victim.statuses = victim.statuses.filter((s) => s.kind !== 'airborne');
    this.hit(victim, u.id, atRank(ability.damage, u.ranks[slot]) + ability.bonusAdRatio * bonusAttackDamage(u), slot);
  }

  // --- attacks readied by an ability ---

  /** The readied ability this attack would carry, if it works on this target. */
  private readiedAgainst(u: Unit, target: Unit): { slot: AbilitySlot; ability: EmpowerAbility | RendAbility } | null {
    const status = readiedOf(u);
    const ability = status && u.def.abilities[status.slot];
    if (ability?.kind === 'empower') return { slot: status!.slot, ability };
    if (isWard(target)) return null;
    if (ability?.kind === 'rend' && !isStructure(target)) return { slot: status!.slot, ability };
    return null;
  }

  private readyAttack(u: Unit, slot: AbilitySlot, ability: EmpowerAbility | RendAbility): void {
    // The attack timer resets, unless this joins an attack already on its way.
    if (!u.windup) u.attackCooldown = 0;
    else u.windup.sure = true;
    u.statuses.push({ kind: 'readied', slot, remaining: ability.duration });
    this.events.push({ type: 'castStart', unitId: u.id, slot });
    this.events.push({ type: 'castFired', unitId: u.id, slot, pos: { ...u.pos }, dir: fromAngle(u.facing), target: { ...u.pos } });
  }

  /** The readied attack went off (or never will): its ability starts cooling down. */
  private endReadied(u: Unit): void {
    const status = readiedOf(u);
    if (!status) return;
    u.statuses = u.statuses.filter((s) => s !== status);
    this.startCooldown(u, status.slot);
  }

  private startCooldown(u: Unit, slot: AbilitySlot): void {
    const ability = u.def.abilities[slot];
    if (ability) u.cooldowns[slot] = cooldownOf(u, ability.cooldown, u.ranks[slot]);
  }

  private castableInDash(u: Unit, ability: AbilityDef): boolean {
    const slot = u.dash?.follow?.slot ?? u.dash?.slice?.slot;
    const dashing = slot && u.def.abilities[slot];
    return !!dashing && !!DURING_DASH[dashing.kind]?.includes(ability.kind);
  }

  /** Every living enemy but structures standing (by its center, like LoL's areas) within `radius` of the unit. */
  private enemiesAround(u: Unit, radius: number): Unit[] {
    return [...this.units.values()].filter(
      (o) => o.team !== u.team && !ignoresAbilities(o) && this.isTargetable(o) && dist(u.pos, o.pos) <= radius,
    );
  }

  // --- the crocodile (Cull the Meek, Ruthless Predator, Slice and Dice, Dominus) and his Fury ---

  private gainFury(u: Unit, amount: number): void {
    const passive = u.def.passive;
    if (passive?.kind !== 'fury' || amount <= 0 || !this.isAlive(u)) return;
    const bonus = u.hp < u.stats.maxHp * passive.lowHp ? 1 + passive.lowHpBonus : 1;
    u.mana = Math.min(u.stats.maxMana, u.mana + amount * bonus);
  }

  /** Spends Fury on the ability being cast if there is enough. Returns whether it is empowered. */
  private spendFury(u: Unit): boolean {
    if (!hasFury(u) || u.def.passive?.kind !== 'fury') return false;
    u.mana -= u.def.passive.cost;
    return true;
  }

  /** Dealing or taking damage, or attacking, keeps Fury from draining for a while. */
  private enterCombat(u: Unit): void {
    const passive = u.def.passive;
    if (passive?.kind !== 'fury') return;
    const status = u.statuses.find((s) => s.kind === 'combat');
    if (status) status.remaining = passive.combatSeconds;
    else u.statuses.push({ kind: 'combat', remaining: passive.combatSeconds });
  }

  private drainFury(u: Unit, dt: number): void {
    const passive = u.def.passive;
    if (passive?.kind !== 'fury') return;
    if (dominusOf(u)) this.enterCombat(u);
    if (!u.statuses.some((s) => s.kind === 'combat')) u.mana = Math.max(0, u.mana - passive.decayPerSecond * dt);
  }

  /** The swing around him. It heals for each enemy hit, up to a cap. */
  private cull(u: Unit, slot: AbilitySlot, a: CullAbility): void {
    const empowered = this.spendFury(u);
    const radius = dominusOf(u) ? a.dominusRadius : a.radius;
    this.events.push({ type: 'slash', unitId: u.id, pos: { ...u.pos }, radius, slot, empowered });
    u.statuses.push({ kind: 'lockout', slots: ['E', 'R'], rooted: false, remaining: a.lockout });
    if (!this.authoritative) return;
    const rank = u.ranks[slot];
    const bonusAd = bonusAttackDamage(u);
    const damage = empowered ? atRank(a.furyDamage, rank) + a.furyBonusAdRatio * bonusAd : atRank(a.damage, rank) + a.bonusAdRatio * bonusAd;
    let heal = 0;
    let fury = 0;
    for (const enemy of this.enemiesAround(u, radius)) {
      const champion = isChampion(enemy);
      if (!this.hit(enemy, u.id, damage, slot)) continue;
      heal += champion ? atRank(a.championHeal, rank) + a.championHealBonusAdRatio * bonusAd : atRank(a.heal, rank) + a.healBonusAdRatio * bonusAd;
      fury += champion ? a.championFury : a.fury;
    }
    if (!empowered) this.gainFury(u, Math.min(a.furyCap, fury));
    const cap = atRank(a.healCap, rank) * (empowered ? a.furyHealCapMultiplier : 1);
    heal = Math.min(cap, heal * (empowered ? a.furyHealMultiplier : 1)) * healingFactor(u);
    const healed = Math.min(u.stats.maxHp - u.hp, heal);
    if (healed <= 0) return;
    u.hp += healed;
    this.events.push({ type: 'healed', unitId: u.id, amount: healed });
  }

  /** The readied attack lands its first strike; the rest follow while he stands still. */
  private startRend(u: Unit, target: Unit, slot: AbilitySlot, a: RendAbility): void {
    const empowered = this.spendFury(u);
    const strikes = empowered ? a.furyStrikes : a.strikes;
    u.statuses.push({ kind: 'lockout', slots: ['Q', 'E'], rooted: true, remaining: a.lockout });
    u.statuses.push({ kind: 'rending', slot, targetId: target.id, strikesLeft: strikes - 1, nextIn: a.strikeInterval, empowered, remaining: a.strikeInterval * strikes + 1 });
    if (!this.authoritative) return;
    // With Fury, the first strike breaks every shield before it lands.
    if (empowered) target.statuses = target.statuses.filter((s) => s.kind !== 'shield');
    const champion = isChampion(target);
    if (!this.rendStrike(u, target, slot, a, empowered)) return;
    if (champion && !empowered) this.gainFury(u, a.championFury);
    this.stun(target, empowered ? a.furyStun : a.stun);
  }

  private rendStrike(u: Unit, target: Unit, slot: AbilitySlot, a: RendAbility, empowered: boolean): boolean {
    const landed = this.hit(target, u.id, atRank(a.damage, u.ranks[slot]) + a.adRatio * u.stats.attackDamage, slot);
    if (landed && !empowered && u.def.passive?.kind === 'fury') this.gainFury(u, u.def.passive.perAttack);
    return landed;
  }

  private stepRend(u: Unit, dt: number): void {
    const rend = u.statuses.find((s): s is Extract<Status, { kind: 'rending' }> => s.kind === 'rending');
    if (!rend) return;
    const target = this.units.get(rend.targetId);
    const ability = u.def.abilities[rend.slot];
    rend.nextIn -= dt;
    if (rend.nextIn <= 1e-9 && rend.strikesLeft > 0 && target && ability?.kind === 'rend') {
      rend.nextIn += ability.strikeInterval;
      rend.strikesLeft--;
      if (this.authoritative) this.rendStrike(u, target, rend.slot, ability, rend.empowered);
    }
    if (rend.strikesLeft <= 0 || !target || !this.isAlive(target)) u.statuses = u.statuses.filter((s) => s !== rend);
  }

  private slice(u: Unit, slot: AbilitySlot, a: SliceAbility, dir: Vec, second: boolean): void {
    // Only the second dash (Dice) spends Fury.
    const empowered = second && this.spendFury(u);
    const to = clampToWorld(add(u.pos, scale(dir, a.dashDistance)));
    const speed = a.dashSpeed + a.dashSpeedMoveRatio * moveSpeedOf(u);
    const time = Math.max(1e-3, dist(u.pos, to) / speed);
    u.facing = angleOf(dir);
    u.dash = { from: { ...u.pos }, to, remaining: time, total: time, markTargetId: null, slice: { slot, second, empowered, hitIds: [], fury: 0 } };
  }

  /** Cuts whoever he passed this tick. Hitting anyone on the first dash opens the second. */
  private sliceThrough(u: Unit, from: Vec, slice: NonNullable<NonNullable<Unit['dash']>['slice']>): void {
    const a = u.def.abilities[slice.slot];
    if (a?.kind !== 'slice' || !this.authoritative) return;
    const rank = u.ranks[slice.slot];
    const bonusAd = bonusAttackDamage(u);
    const damage = slice.empowered ? atRank(a.furyDamage, rank) + a.furyBonusAdRatio * bonusAd : atRank(a.damage, rank) + a.bonusAdRatio * bonusAd;
    for (const enemy of [...this.units.values()]) {
      if (enemy.team === u.team || ignoresAbilities(enemy) || !this.isTargetable(enemy) || slice.hitIds.includes(enemy.id)) continue;
      if (segmentCircleHit(from, u.pos, enemy.pos, u.def.radius + enemy.def.radius) === null) continue;
      const first = slice.hitIds.length === 0;
      slice.hitIds.push(enemy.id);
      const champion = isChampion(enemy);
      this.hit(enemy, u.id, damage, slice.slot);
      if (!slice.empowered) {
        const fury = Math.min(a.furyCap - slice.fury, champion ? a.championFury : a.fury);
        slice.fury += fury;
        this.gainFury(u, fury);
      } else if (this.isAlive(enemy)) {
        enemy.statuses = enemy.statuses.filter((s) => !(s.kind === 'armorShred' && s.sourceId === u.id));
        enemy.statuses.push({ kind: 'armorShred', sourceId: u.id, amount: atRank(a.armorShred, rank), remaining: a.shredDuration });
      }
      if (first && !slice.second) this.openRecast(u, slice.slot, a.recastWindow, null);
    }
  }

  private dominus(u: Unit, slot: AbilitySlot, a: DominusAbility): void {
    const bonusHp = atRank(a.bonusHp, u.ranks[slot]);
    // Going into it ends Ruthless Predator's lockout early.
    u.statuses = u.statuses.filter((s) => s.kind !== 'lockout');
    u.statuses.push({ kind: 'dominus', slot, bonusHp, nextTick: a.tickInterval, remaining: a.duration });
    u.stats = unitStats(u);
    u.hp += bonusHp;
    this.gainFury(u, a.fury);
  }

  /** Dominus: Fury all the time, and damage to everyone near twice a second. */
  private burnAround(u: Unit, dt: number): void {
    const status = dominusOf(u);
    const a = status && u.def.abilities[status.slot];
    if (!status || a?.kind !== 'dominus') return;
    this.gainFury(u, a.furyPerSecond * dt);
    status.nextTick -= dt;
    if (status.nextTick > 1e-9) return;
    status.nextTick += a.tickInterval;
    if (!this.authoritative) return;
    const damage = atRank(a.damage, u.ranks[status.slot]) + a.bonusAdRatio * bonusAttackDamage(u) + a.apRatio * abilityPowerOf(u);
    for (const enemy of this.enemiesAround(u, a.radius)) this.hit(enemy, u.id, damage, status.slot);
  }

  // --- the lantern bearer (Leap Strike, Empower, Counter Strike, Grandmaster-at-Arms) ---

  /** Each basic attack adds a stack of attack speed, whether or not it lands. */
  private addTempo(u: Unit): void {
    const passive = u.def.passive;
    if (passive?.kind !== 'attackStacks') return;
    let perStack = passive.perStack[0][1];
    for (const [from, amount] of passive.perStack) if (u.level >= from) perStack = amount;
    const status = u.statuses.find((s) => s.kind === 'attackSpeed');
    if (status?.kind === 'attackSpeed') {
      status.stacks = Math.min(passive.maxStacks, status.stacks + 1);
      status.perStack = perStack;
      status.remaining = passive.duration;
    } else {
      u.statuses.push({ kind: 'attackSpeed', stacks: 1, perStack, remaining: passive.duration });
    }
  }

  private empoweredHit(u: Unit, target: Unit, slot: AbilitySlot, a: EmpowerAbility): void {
    const share = isStructure(target) ? a.vsStructures : 1;
    this.damage(target, u.id, (atRank(a.damage, u.ranks[slot]) + a.apRatio * abilityPowerOf(u)) * share, a.damageType, slot, false);
  }

  /** Counts basic attacks that land; every third one (second, while the ultimate is active) hits harder. */
  private masteryHit(u: Unit, target: Unit): void {
    const slot = ABILITY_SLOTS.find((k) => u.def.abilities[k]?.kind === 'grandmaster');
    const a = slot && u.def.abilities[slot];
    if (!slot || a?.kind !== 'grandmaster' || u.ranks[slot] <= 0) return;
    if (masteryReady(u)) {
      u.statuses = u.statuses.filter((s) => s.kind !== 'mastery');
      const share = isStructure(target) ? a.vsStructures : 1;
      this.damage(target, u.id, (atRank(a.attackDamage, u.ranks[slot]) + a.attackApRatio * abilityPowerOf(u)) * share, a.damageType, slot, false);
      return;
    }
    const status = u.statuses.find((s) => s.kind === 'mastery');
    if (status?.kind === 'mastery') {
      status.stacks++;
      status.remaining = a.stackDuration;
    } else {
      u.statuses.push({ kind: 'mastery', stacks: 1, remaining: a.stackDuration });
    }
  }

  private leap(u: Unit, slot: AbilitySlot, a: LeapStrikeAbility, targetId: number | null): void {
    const goal = targetId === null ? undefined : this.units.get(targetId);
    if (!goal) return;
    if (isWard(goal)) this.showWard(goal);
    u.facing = angleOf(sub(goal.pos, u.pos));
    u.dash = { from: { ...u.pos }, to: { ...goal.pos }, remaining: Infinity, total: Infinity, markTargetId: null, follow: { targetId: goal.id, speed: a.dashSpeed, slot } };
  }

  /** Arrives: hits an enemy, with Empower's bonus if it is ready, and goes on attacking a champion. */
  private landLeap(u: Unit, target: Unit, slot: AbilitySlot, a: LeapStrikeAbility): void {
    if (target.team === u.team) return;
    const readied = this.readiedAgainst(u, target);
    if (readied) this.endReadied(u);
    if (isChampion(target)) this.setOrder(u, { kind: 'attack', targetId: target.id });
    if (!this.authoritative) return;
    if (!this.hit(target, u.id, atRank(a.damage, u.ranks[slot]) + a.bonusAdRatio * bonusAttackDamage(u), slot)) return;
    if (readied?.ability.kind === 'empower') this.empoweredHit(u, target, readied.slot, readied.ability);
  }

  /** The end of Counter Strike: everyone around takes a hit, harder for each attack dodged, and is stunned. */
  private strikeBack(u: Unit, evasion: EvasionStatus): void {
    const { slot, dodged } = evasion;
    const a = u.def.abilities[slot];
    u.statuses = u.statuses.filter((s) => s !== evasion && !(s.kind === 'recast' && s.slot === slot));
    if (a?.kind !== 'counterStrike') return;
    this.startCooldown(u, slot);
    this.events.push({ type: 'slash', unitId: u.id, pos: { ...u.pos }, radius: a.radius, slot, empowered: dodged > 0 });
    this.events.push({ type: 'castFired', unitId: u.id, slot, pos: { ...u.pos }, dir: fromAngle(u.facing), target: { ...u.pos } });
    if (!this.authoritative) return;
    const base = atRank(a.damage, u.ranks[slot]) + a.apRatio * abilityPowerOf(u);
    const bonus = 1 + a.perDodge * Math.min(a.maxDodges, dodged);
    for (const enemy of this.enemiesAround(u, a.radius)) {
      if (this.hit(enemy, u.id, (base + a.maxHpPct * enemy.stats.maxHp) * bonus, slot)) this.stun(enemy, a.stun);
    }
  }

  private grandmaster(u: Unit, slot: AbilitySlot, a: GrandmasterAbility): void {
    this.events.push({ type: 'slash', unitId: u.id, pos: { ...u.pos }, radius: a.radius, slot });
    let armor = 0;
    if (this.authoritative) {
      const rank = u.ranks[slot];
      const damage = atRank(a.damage, rank) + a.apRatio * abilityPowerOf(u);
      let champions = 0;
      for (const enemy of this.enemiesAround(u, a.radius)) if (this.hit(enemy, u.id, damage, slot) && isChampion(enemy)) champions++;
      const bonusAd = bonusAttackDamage(u);
      if (champions) {
        armor = atRank(a.armor, rank) + a.armorBonusAdRatio * bonusAd + (champions - 1) * (atRank(a.armorPerExtra, rank) + a.armorPerExtraBonusAdRatio * bonusAd);
      }
    }
    u.statuses = u.statuses.filter((s) => s.kind !== 'grandmaster');
    u.statuses.push({ kind: 'grandmaster', slot, armor, magicResist: armor * a.magicResistShare, remaining: a.duration });
  }

  /** Flow fills as the champion moves (dashes included). */
  private gainFlow(u: Unit, moved: number): void {
    const passive = u.def.passive;
    if (passive?.kind !== 'flowShield' || !this.isAlive(u) || moved <= 0 || moved > 1500) return;
    let per = passive.unitsPerFlow[0][1];
    for (const [from, units] of passive.unitsPerFlow) if (u.level >= from) per = units;
    u.mana = Math.min(u.stats.maxMana, u.mana + moved / per);
  }

  /** The point where a missile moving from `a` to `b` first crosses an enemy wind wall, as a fraction of the way, or null. */
  private wallCrossing(team: Team, a: Vec, b: Vec): number | null {
    let first: number | null = null;
    for (const w of this.walls) {
      if (w.team === team) continue;
      const half = scale({ x: -w.dir.y, y: w.dir.x }, w.width / 2);
      const t = segmentsCross(a, b, add(w.pos, half), sub(w.pos, half));
      if (t !== null && (first === null || t < first)) first = t;
    }
    return first;
  }

  private respawn(u: Unit): void {
    u.respawnIn = 0;
    u.pos = { ...u.spawn };
    if (isChampion(u)) u.stats = unitStats({ ...u, statuses: [] });
    u.hp = u.stats.maxHp;
    u.mana = u.def.resource === 'fury' ? 0 : u.stats.maxMana;
    u.order = IDLE;
    u.attackCooldown = 0;
    u.cooldowns = noCooldowns();
    u.statuses = [];
    u.dash = null;
    u.postponed = null;
    u.holdPosition = false;
    this.events.push({ type: 'respawn', unitId: u.id });
  }

  /** Who an attack-move or auto-attack goes for. Wards are only attacked when told to. */
  private nearestEnemy(u: Unit, point: Vec, maxEdgeDist: number, only?: (other: Unit) => boolean): Unit | null {
    let best: Unit | null = null;
    let bestDist = Infinity;
    for (const other of this.units.values()) {
      if (other.team === u.team || isWard(other) || !this.canTarget(u, other) || (only && !only(other))) continue;
      const d = dist(point, other.pos) - other.def.radius;
      if (d <= maxEdgeDist && d < bestDist) {
        best = other;
        bestDist = d;
      }
    }
    return best;
  }

  // --- shadows and projectiles ----------------------------------------------

  private stepShadows(dt: number): void {
    this.shadows = this.shadows.filter((s) => {
      s.prev = { ...s.pos };
      if (s.dashTo) {
        const to = sub(s.dashTo, s.pos);
        const d = len(to);
        const stepLen = s.dashSpeed * dt;
        if (d <= stepLen) {
          s.pos = { ...s.dashTo };
          s.dashTo = null;
        } else {
          s.pos = add(s.pos, scale(to, stepLen / d));
        }
      }
      s.remaining -= dt;
      const owner = this.units.get(s.ownerId);
      return s.remaining > 0 && !!owner && this.isAlive(owner);
    });
  }

  private stepProjectiles(dt: number): void {
    const survivors: Projectile[] = [];
    for (const p of this.projectiles) {
      p.prev = { ...p.pos };
      const alive = p.kind === 'homing' ? this.stepHoming(p, dt) : this.stepSkillshot(p, dt);
      if (alive) survivors.push(p);
    }
    this.projectiles = survivors;
  }

  private stepHoming(p: HomingProjectile, dt: number): boolean {
    const target = this.units.get(p.targetId);
    // Missiles at a target that turns untargetable fizzle, as in LoL.
    if (!target || !this.isTargetable(target)) return false;
    const to = sub(target.pos, p.pos);
    const d = len(to);
    const stepLen = p.speed * dt;
    // Wind walls stop every enemy missile except turret shots.
    const owner = this.units.get(p.ownerId);
    if (!(owner && isStructure(owner))) {
      const end = d <= stepLen ? target.pos : add(p.pos, scale(to, stepLen / d));
      const t = this.wallCrossing(p.team, p.pos, end);
      if (t !== null) {
        this.events.push({ type: 'blocked', pos: lerpVec(p.pos, end, t), team: p.team });
        return false;
      }
    }
    if (d <= stepLen) {
      p.pos = { ...target.pos };
      this.hit(target, p.ownerId, p.damage, p.source);
      return false;
    }
    p.pos = add(p.pos, scale(to, stepLen / d));
    return true;
  }

  /** Skillshots fly straight; they stop on the first enemy or pierce, per the ability. */
  private stepSkillshot(p: SkillshotProjectile, dt: number): boolean {
    const stepLen = Math.min(p.speed * dt, p.range - p.travelled);
    let next = add(p.pos, scale(p.dir, stepLen));
    // A wind wall in the way: the missile still hits what it reaches before the wall, then breaks.
    const wallAt = this.wallCrossing(p.team, p.pos, next);
    if (wallAt !== null) next = lerpVec(p.pos, next, wallAt);

    const owner = this.units.get(p.ownerId);
    const ability = owner?.def.abilities[p.slot];
    const championsOnly = ability?.kind === 'skillshot' && !!ability.championsOnly;
    if (ability?.kind === 'skillshot' && ability.sight) this.lightUp(p.id, p.team, next, ability.sight, SIGHT.blastSeconds / 2);
    const minionDamage =
      ability?.kind === 'skillshot' && ability.minionDamage !== undefined ? atRank(ability.minionDamage, owner!.ranks[p.slot]) : undefined;
    const hits: { unit: Unit; at: number }[] = [];
    for (const u of this.units.values()) {
      if (u.team === p.team || !this.isTargetable(u) || p.hitIds.includes(u.id)) continue;
      // Skillshots fly past turrets; some only collide with champions.
      if (ignoresAbilities(u) || (championsOnly && !isChampion(u))) continue;
      // LoL's hitboxes: plain circles on the ground, the same from every side. The missile's
      // width counts to the body's edge, but its range only to the body's center.
      if (p.travelled + dot(sub(u.pos, p.pos), p.dir) > p.range + 1e-6) continue;
      const at = segmentCircleHit(p.pos, next, u.pos, u.def.radius + p.width / 2);
      if (at !== null) hits.push({ unit: u, at });
    }
    hits.sort((a, b) => a.at - b.at);

    const ctx: HitContext = { castId: p.castId, fromShadow: p.fromShadow };
    const scaled = (unit: Unit, amount: number) => (isMinion(unit) && minionDamage !== undefined ? minionDamage : amount);
    if (p.stopsAtFirstHit && hits.length) {
      p.pos = lerpVec(p.pos, next, hits[0].at);
      this.hit(hits[0].unit, p.ownerId, scaled(hits[0].unit, p.damage), p.slot, ctx);
      if (p.knockup) this.knockUp(hits[0].unit, p.knockup, p.ownerId);
      if (p.sonicMark && owner) this.applySonicMark(owner, hits[0].unit, p.slot);
      if (p.stun) this.stun(hits[0].unit, clamp(p.stun.min + p.stun.perUnit * (p.travelled + stepLen * hits[0].at), p.stun.min, p.stun.max));
      return false;
    }
    for (const { unit } of hits) {
      const amount = p.hitIds.length === 0 ? p.damage : p.subsequentDamage;
      p.hitIds.push(unit.id);
      this.hit(unit, p.ownerId, scaled(unit, amount), p.slot, ctx);
      if (p.knockup) this.knockUp(unit, p.knockup, p.ownerId);
    }

    if (wallAt !== null) {
      this.events.push({ type: 'blocked', pos: { ...next }, team: p.team });
      return false;
    }
    p.pos = next;
    p.travelled += stepLen;
    if (p.travelled >= p.range - 1e-6) {
      this.events.push({ type: 'skillshotExpired', pos: { ...p.pos }, team: p.team });
      return false;
    }
    return true;
  }

  private stun(target: Unit, seconds: number): void {
    if (!this.isAlive(target) || ignoresAbilities(target)) return;
    const current = target.statuses.find((s) => s.kind === 'stun');
    if (current) current.remaining = Math.max(current.remaining, seconds);
    else target.statuses.push({ kind: 'stun', remaining: seconds });
    this.events.push({ type: 'stunned', unitId: target.id, seconds });
  }

  /** Mana Surge: a ready passive turns this attack into a mana refill (double on champions). */
  private manaSurge(attacker: Unit, target: Unit): void {
    const passive = attacker.def.passive;
    if (passive?.kind !== 'manaSurge' || attacker.statuses.some((s) => s.kind === 'surgeCooldown')) return;
    if (attacker.mana >= attacker.stats.maxMana - 1e-6) return; // waits rather than going to waste
    const base = passive.restore[Math.min(passive.restore.length, attacker.level) - 1];
    const amount = base * (isChampion(target) ? passive.championMultiplier : 1);
    attacker.mana = Math.min(attacker.stats.maxMana, attacker.mana + amount);
    attacker.statuses.push({ kind: 'surgeCooldown', remaining: passive.cooldown });
    this.events.push({ type: 'manaSurge', unitId: attacker.id, amount });
  }

  // --- hits ---------------------------------------------------------------

  /** Resolves one attack or ability reaching its target: damage, passives, marks, then on-hit effects. False if it did nothing or was dodged. */
  private hit(target: Unit, sourceId: number, amount: number, source: HitBy, ctx: HitContext = {}): boolean {
    if (!this.isTargetable(target)) return false;
    if (source !== 'attack' && ignoresAbilities(target)) return false;
    const attacker = this.units.get(sourceId);
    if (isWard(target)) return this.hitWard(target, attacker);
    const ability = attacker && source !== 'attack' ? attacker.def.abilities[source] : undefined;
    const appliesMark = ability?.kind === 'skillshot' ? ability.onHit?.mark : undefined;
    const drawsMinions = source === 'attack' || ability?.kind === 'deathMark' || ability?.kind === 'sweepingBlade' || ability?.kind === 'lastBreath' || ability?.kind === 'leapStrike' || ability?.kind === 'rend';
    this.calls.push({ attackerId: sourceId, victimId: target.id, time: this.time, drawsMinions });

    const evasion = evasionOf(target);
    if (evasion && attacker) {
      // Dodging: basic attacks (not turrets') and abilities that count as one do nothing.
      const dodgeable = source === 'attack' ? !isStructure(attacker) : ability?.kind === 'rend' || (ability?.kind === 'skillshot' && !!ability.dodgeable);
      if (dodgeable) {
        evasion.dodged++;
        this.enterCombat(target);
        this.events.push({ type: 'dodged', unitId: target.id, attackerId: sourceId, pos: { ...target.pos } });
        return false;
      }
      const stance = target.def.abilities[evasion.slot];
      if (stance?.kind === 'counterStrike' && ability && isAreaAbility(ability) && isChampion(attacker)) amount *= 1 - stance.areaReduction;
    }
    if (source === 'attack' && attacker?.def.passive?.kind === 'fury' && !isStructure(target)) this.gainFury(attacker, attacker.def.passive.perAttack);

    if (source === 'attack' && attacker && !isStructure(target)) this.applyExecutePassive(attacker, target);
    if (source === 'attack' && attacker) this.manaSurge(attacker, target);
    if (source === 'attack' && attacker) this.spendFlurry(attacker);
    if (amount > 0) this.damage(target, sourceId, amount, ability ? damageTypeOf(ability) : 'physical', source, false);
    if (ctx.castId) this.recordCastHit(ctx.castId, target.id, !!ctx.fromShadow);

    // The attacker's own mark detonates on their next attack or ability, except the one that applies marks.
    const markIndex = target.statuses.findIndex((s) => s.kind === 'mark' && s.sourceId === sourceId);
    if (markIndex >= 0 && !appliesMark && this.isAlive(target)) {
      const mark = target.statuses[markIndex] as Extract<Status, { kind: 'mark' }>;
      target.statuses.splice(markIndex, 1);
      this.damage(target, sourceId, mark.damage, mark.damageType, source, true);
      if (attacker && ability && source !== 'attack') {
        const refund = mark.manaRefund + atRank(ability.manaCost, attacker.ranks[source]);
        attacker.mana = Math.min(attacker.stats.maxMana, attacker.mana + refund);
      }
    }

    if (!attacker || !ability) return true;
    const onHit = ability.kind === 'skillshot' ? ability.onHit : undefined;
    if (onHit?.reduceCooldowns) {
      for (const slot of ABILITY_SLOTS) attacker.cooldowns[slot] = Math.max(0, attacker.cooldowns[slot] - onHit.reduceCooldowns);
    }
    if (appliesMark && this.isAlive(target)) {
      target.statuses = target.statuses.filter((s) => !(s.kind === 'mark' && s.sourceId === sourceId));
      const rank = source === 'attack' ? 1 : attacker.ranks[source];
      target.statuses.push({
        kind: 'mark',
        sourceId,
        remaining: appliesMark.duration,
        damage: atRank(appliesMark.detonateDamage, rank),
        damageType: appliesMark.damageType,
        manaRefund: appliesMark.abilityManaRefund,
      });
      this.events.push({ type: 'marked', unitId: target.id, sourceId });
    }
    this.grantPassiveStack(attacker);
    return true;
  }

  /** A champion's basic attack takes one health off a ward, and carries nothing else. */
  private hitWard(ward: Unit, attacker: Unit | undefined): false {
    if (!attacker || !isChampion(attacker)) return false;
    ward.hp--;
    this.events.push({ type: 'damage', targetId: ward.id, sourceId: attacker.id, amount: 1, source: 'attack', detonation: false, pos: { ...ward.pos } });
    if (ward.hp > 0) return false;
    ward.respawnIn = Infinity;
    this.events.push({ type: 'death', unitId: ward.id, killerId: attacker.id, kind: 'ward', pos: { ...ward.pos }, bounty: ward.def.bounty ?? 0 });
    this.keepScore(ward, 'ward', attacker.id, ward.def.bounty ?? 0);
    return false;
  }

  /** Bonus damage on attacks against low-health targets, once per target per cooldown. */
  private applyExecutePassive(attacker: Unit, target: Unit): void {
    const passive = attacker.def.passive;
    if (passive?.kind !== 'executeAttacks') return;
    if (target.hp >= target.stats.maxHp * passive.hpThreshold) return;
    if (target.statuses.some((s) => s.kind === 'executeCooldown' && s.sourceId === attacker.id)) return;
    target.statuses.push({ kind: 'executeCooldown', sourceId: attacker.id, remaining: passive.perTargetCooldown });
    let pct = 0;
    for (const [from, value] of passive.maxHpPctByLevel) if (attacker.level >= from) pct = value;
    this.damage(target, attacker.id, target.stats.maxHp * pct, passive.damageType, 'attack', false);
  }

  /** Refunds the shared-hit resource once, when the caster and a shadow hit the same enemy with one cast. */
  private recordCastHit(castId: number, targetId: number, fromShadow: boolean): void {
    const record = this.casts.get(castId);
    if (!record) return;
    (fromShadow ? record.shadow : record.own).add(targetId);
    if (record.refunded || !record.own.has(targetId) || !record.shadow.has(targetId)) return;
    record.refunded = true;
    const owner = this.units.get(record.ownerId);
    if (!owner) return;
    for (const slot of ABILITY_SLOTS) {
      const shadowAbility = owner.def.abilities[slot];
      if (shadowAbility?.kind !== 'shadow') continue;
      owner.mana = Math.min(owner.stats.maxMana, owner.mana + atRank(shadowAbility.sharedHitRefund, owner.ranks[slot]));
      return;
    }
  }

  private grantPassiveStack(u: Unit): void {
    const passive = u.def.passive;
    if (passive?.kind !== 'abilityHitAttackSpeed' || !this.isAlive(u)) return;
    const status = u.statuses.find((s) => s.kind === 'attackSpeed');
    if (status) {
      status.stacks = Math.min(passive.maxStacks, status.stacks + 1);
      status.remaining = passive.duration;
    } else {
      u.statuses.push({ kind: 'attackSpeed', stacks: 1, perStack: passive.perStack, remaining: passive.duration });
    }
  }

  /**
   * Deals damage in LoL's order: what weakens the dealer (Exhaust), then flat blocks, then the
   * target's armor or magic resist. Healing from damage and shields use what's left after that.
   */
  private damage(target: Unit, sourceId: number, amount: number, type: DamageType, source: HitSource, detonation: boolean): void {
    if (!this.isAlive(target)) return;
    // Exhaust: an exhausted unit deals less damage, except true damage (Ignite).
    const dealer = this.units.get(sourceId);
    this.enterCombat(target);
    if (dealer) this.enterCombat(dealer);
    if (dealer && type !== 'true') {
      for (const s of dealer.statuses) if (s.kind === 'exhausted') amount *= 1 - s.amount;
    }
    // A death mark repeats a share of the physical and magic damage its owner deals during it, as it
    // was before armor and magic resist (not its own detonation).
    if (type !== 'true' && !(detonation && source === 'R')) {
      for (const s of target.statuses) if (s.kind === 'deathMark' && s.sourceId === sourceId) s.stored += amount;
    }
    // Full Flow turns into a shield against the first damage from an enemy champion.
    const flow = target.def.passive;
    if (flow?.kind === 'flowShield' && dealer && isChampion(dealer) && dealer.team !== target.team && amount > 0 && target.mana >= target.stats.maxMana - 1e-6) {
      const shield = flow.shield[0] + growthAt((flow.shield[1] - flow.shield[0]) / 17, target.level);
      target.mana = 0;
      target.statuses.push({ kind: 'shield', amount: shield, remaining: flow.shieldDuration });
      this.events.push({ type: 'flowShield', unitId: target.id, amount: shield });
    }
    // Undaunted (Guardian's Horn): a flat block on each champion attack or ability, except true damage.
    const block = target.item ? ITEMS[target.item]?.block : undefined;
    if (block && type !== 'true' && dealer && isChampion(dealer) && dealer.team !== target.team && !detonation) {
      amount = Math.max(0, amount - block);
    }
    amount = mitigate(amount, type, target, dealer);
    // Life steal heals on basic attacks.
    if (dealer && source === 'attack' && dealer.stats.lifeSteal > 0 && this.isAlive(dealer)) {
      dealer.hp = Math.min(dealer.stats.maxHp, dealer.hp + amount * dealer.stats.lifeSteal);
    }
    // Omnivamp: the dealer heals for a share of what it deals.
    if (dealer && this.isAlive(dealer)) {
      for (const s of dealer.statuses) if (s.kind === 'omnivamp') dealer.hp = Math.min(dealer.stats.maxHp, dealer.hp + amount * s.amount);
    }
    // Shields (Barrier, Flow) soak it up first.
    let left = amount;
    for (const s of target.statuses) {
      if (s.kind !== 'shield' || left <= 0) continue;
      const soaked = Math.min(s.amount, left);
      s.amount -= soaked;
      left -= soaked;
      if (s.amount <= 0) s.remaining = 0;
    }
    target.statuses = target.statuses.filter((s) => s.kind !== 'shield' || s.amount > 0);
    const before = target.hp;
    target.hp = Math.max(0, target.hp - left);
    // Bulwark: a turret toughens up for a while each time it loses a chunk of health.
    const bulwark = target.def.turret?.bulwark;
    if (bulwark) {
      for (const share of bulwark.thresholds) {
        const at = share * target.stats.maxHp;
        if (before > at && target.hp <= at) target.statuses.push({ kind: 'bulwark', amount: bulwark.resist, remaining: bulwark.seconds });
      }
    }
    this.events.push({ type: 'damage', targetId: target.id, sourceId, amount, source, detonation, pos: { ...target.pos } });
    if (target.hp > 0) return;
    const kind = kindOf(target);
    // Champions respawn at their fountain; everything else is removed at the end of the step.
    target.respawnIn = kind === 'champion' ? RESPAWN_SECONDS : Infinity;
    target.order = IDLE;
    target.windup = null;
    target.cast = null;
    target.dash = null;
    // Killed during Last Breath: whoever he was holding up drops.
    const held = lastBreathOf(target);
    const air = held && this.units.get(held.targetId)?.statuses.find((s) => s.kind === 'airborne');
    if (air) air.remaining = Math.min(air.remaining, LAST_BREATH_DROP);
    target.statuses = [];
    if (kind === 'champion') target.stats = unitStats(target); // without a transformation's health
    this.shadows = this.shadows.filter((s) => s.ownerId !== target.id);
    // Mana Surge: each kill takes time off its cooldown.
    if (dealer?.def.passive?.kind === 'manaSurge') {
      const reduction = dealer.def.passive.killReduction;
      for (const s of dealer.statuses) if (s.kind === 'surgeCooldown') s.remaining -= reduction;
    }
    const bounty = target.def.bounty ?? (kind === 'champion' ? CHAMPION_BOUNTY : 0);
    this.events.push({ type: 'death', unitId: target.id, killerId: sourceId, kind, pos: { ...target.pos }, bounty });
    this.keepScore(target, kind, sourceId, bounty);
    if (this.authoritative) this.awardXp(target, sourceId);
    if (this.authoritative && this.winConditions) this.checkWin(target, kind, sourceId);
  }

  private scoreOf(id: number): Score {
    const score = this.scores.get(id) ?? { ...NO_SCORE };
    this.scores.set(id, score);
    return score;
  }

  private keepScore(victim: Unit, kind: UnitKind, killerId: number, bounty: number): void {
    if (kind === 'champion') this.scoreOf(victim.id).deaths++;
    const killer = this.units.get(killerId);
    if (!killer || !isChampion(killer)) return;
    const score = this.scoreOf(killer.id);
    score.gold += bounty;
    if (kind === 'champion') score.kills++;
    if (kind === 'minion') score.cs++;
  }

  /** The first win condition met ends the match. */
  private checkWin(victim: Unit, kind: UnitKind, killerId: number): void {
    if (this.result) return;
    const other: Team = victim.team === 'blue' ? 'red' : 'blue';
    let result: MatchResult | null = null;
    if (kind === 'champion') result = { winner: other, reason: 'firstBlood' };
    else if (kind === 'turret') result = { winner: other, reason: 'firstTurret' };
    else if (kind === 'minion') {
      const killer = this.units.get(killerId);
      if (killer && (this.scores.get(killer.id)?.cs ?? 0) >= CS_TO_WIN) result = { winner: killer.team, reason: 'cs' };
    }
    if (result) this.end(result);
  }

  /** A champion's team gives up the match (its player forfeited or left); the other team wins. */
  concede(loser: Team): void {
    if (this.result || !this.winConditions) return;
    this.end({ winner: loser === 'blue' ? 'red' : 'blue', reason: 'forfeit' });
  }

  private end(result: MatchResult): void {
    this.result = result;
    this.events.push({ type: 'gameOver', ...result });
  }

  // --- experience and levels ---------------------------------------------------

  /**
   * LoL's experience on death: a minion's goes to enemy champions within 1500, split by how
   * many share it; a champion's (by its level) to enemy champions within 1600 and always to
   * the killer, adjusted by level difference. Turrets give none.
   */
  private awardXp(victim: Unit, killerId: number): void {
    const enemies = [...this.units.values()].filter((u) => isChampion(u) && u.team !== victim.team);
    if (isMinion(victim) && victim.def.xp) {
      const near = enemies.filter((u) => this.isAlive(u) && dist(u.pos, victim.pos) <= MINION_XP_RANGE);
      const share = XP_SHARE[Math.min(near.length, XP_SHARE.length) - 1];
      for (const u of near) this.gainXp(u, victim.def.xp * share);
      return;
    }
    if (!isChampion(victim)) return;
    const base = CHAMPION_KILL_XP[victim.level - 1];
    const near = enemies.filter((u) => u.id === killerId || (this.isAlive(u) && dist(u.pos, victim.pos) <= CHAMPION_XP_RANGE));
    const share = near.length ? XP_SHARE[Math.min(near.length, XP_SHARE.length) - 1] : 0;
    for (const u of near) {
      // 20% less (or more) per level of difference beyond the first, never below 40%.
      const diff = u.level - victim.level;
      const factor = diff > 1 ? Math.max(0.4, 1 - 0.2 * (diff - 1)) : diff < -1 ? 1 + 0.2 * (-diff - 1) : 1;
      this.gainXp(u, base * share * factor);
    }
  }

  /** The one starting item: its stats apply at once, and its health is added to current health too. */
  buy(u: Unit, itemId: string): void {
    if (u.item || !ITEMS[itemId] || !isChampion(u) || !u.def.growth) return;
    const before = u.stats;
    u.item = itemId;
    u.stats = unitStats(u);
    if (this.isAlive(u)) u.hp += u.stats.maxHp - before.maxHp;
    this.events.push({ type: 'itemBought', unitId: u.id, item: itemId });
  }

  /** Adds experience, levelling up as thresholds are crossed. */
  gainXp(u: Unit, amount: number): void {
    if (!u.def.growth || u.level >= MAX_LEVEL || amount <= 0) return;
    u.xp = Math.min(XP_FOR_LEVEL[MAX_LEVEL - 1], u.xp + amount);
    this.events.push({ type: 'xp', unitId: u.id, amount });
    while (u.level < MAX_LEVEL && u.xp >= XP_FOR_LEVEL[u.level]) {
      const before = u.stats;
      u.level++;
      u.skillPoints++;
      u.stats = unitStats(u);
      // Like LoL, the health and mana a level adds are added to the current amounts too.
      if (this.isAlive(u)) {
        u.hp += u.stats.maxHp - before.maxHp;
        u.mana += u.stats.maxMana - before.maxMana;
      }
      this.events.push({ type: 'levelUp', unitId: u.id, level: u.level });
    }
  }

  // --- collisions -----------------------------------------------------------

  /**
   * Nothing walks through a turret. Minions also keep apart from each other and step
   * around champions, so a wave spreads out instead of stacking. Champions pass through
   * minions here (LoL's unit collision and pathing around minions aren't modeled).
   */
  private resolveCollisions(): void {
    const alive = [...this.units.values()].filter((u) => this.isAlive(u));
    const turrets = alive.filter(isStructure);
    const pushOut = (u: Unit, from: Vec, minDist: number, share: number) => {
      const away = sub(u.pos, from);
      const d = len(away);
      if (d >= minDist) return;
      const dir = d > 1e-6 ? scale(away, 1 / d) : fromAngle(u.id); // any stable direction
      u.pos = clampToWorld(add(u.pos, scale(dir, (minDist - d) * share)));
    };
    for (const u of alive) {
      if (u.def.moveSpeed <= 0 || u.dash) continue;
      for (const t of turrets) pushOut(u, t.pos, u.def.radius + t.def.radius, 1);
    }
    // Only the server moves minions; to the prediction they are scenery.
    if (!this.authoritative) return;
    const minions = alive.filter(isMinion);
    for (let i = 0; i < minions.length; i++) {
      const m = minions[i];
      for (let j = i + 1; j < minions.length; j++) {
        const o = minions[j];
        const minDist = (m.def.radius + o.def.radius) * 0.8;
        const before = { ...m.pos };
        pushOut(m, o.pos, minDist, 0.5);
        pushOut(o, before, minDist, 0.5);
      }
      for (const c of alive) if (isChampion(c)) pushOut(m, c.pos, (m.def.radius + c.def.radius) * 0.8, 0.5);
    }
  }
}
