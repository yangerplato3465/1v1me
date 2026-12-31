import type { ChampionDef, SummonerId } from '../sim/defs';
import { sizeOf, type Team, type Unit } from '../sim/world';

export const COLORS = {
  blue: 0x3d8bff,
  blueLight: 0xa9cdff,
  red: 0xff4d5e,
  redLight: 0xffb3ba,
  hpAlly: 0x46d36b,
  hpEnemy: 0xe8424f,
  hpFriend: 0x4f9dff,
  mana: 0x4aa3ff,
  energy: 0xf2d16b,
  flow: 0xdfe9ef,
  fury: 0xd9482b,
  gold: 0xc8aa6e,
  text: 0xf4f1e8,
  muted: 0x9aa7a0,
  moveMarker: 0x7dff9a,
  attackMarker: 0xff5a5a,
};

/** The resource bar's color: mana, energy, Flow or Fury. */
export const resourceColor = (def: ChampionDef): number =>
  def.resource === 'energy' ? COLORS.energy : def.resource === 'flow' ? COLORS.flow : def.resource === 'fury' ? COLORS.fury : COLORS.mana;

/** Each summoner spell's color, after its LoL icon. */
export const SUMMONER_COLORS: Record<SummonerId, number> = {
  flash: 0xf2d16b,
  ignite: 0xff7a2f,
  exhaust: 0xb59a5a,
  heal: 0x46d36b,
  barrier: 0xe8dcb0,
};

export const FONT = 'Inter, "Segoe UI", system-ui, sans-serif';
export const MONO = 'ui-monospace, Menlo, Consolas, monospace';

export const teamColor = (team: Team): number => (team === 'blue' ? COLORS.blue : COLORS.red);
export const teamLight = (team: Team): number => (team === 'blue' ? COLORS.blueLight : COLORS.redLight);

/**
 * How tall units are drawn, in world units: a champion without an entry in CHAMPION_HEIGHT, a
 * melee minion, a turret, a ward.
 */
export const MODEL_HEIGHT = { champion: 225, minion: 80, turret: 450, ward: 110 };

/**
 * How tall each champion stands, so a range looks as long next to it as in LoL. Set by measuring
 * LoL's own models (mesh times skin scale, in their idle pose) against ours from the game's camera
 * angle: halfway between matching how tall they stand and matching how much of the screen they
 * fill, since LoL's fighters crouch behind big weapons.
 */
const CHAMPION_HEIGHT: Record<string, number> = {
  wayfinder: 190,
  exiledblade: 235,
  ascendant: 250,
  veiledfist: 265,
  crescentmaw: 285,
  emberwarden: 230,
};

/** Each model's height in units of its bodyRadius (how slim it is), as built in three/models.ts. */
const HEIGHT_IN_RADII = { champion: 2.65, minion: 1.84, turret: 5.9, ward: 5 };
/** Hitbox radius of the reference unit of each kind (melee minion for minions). */
const REFERENCE_RADIUS = { champion: 65, minion: 48, turret: 88.4, ward: 30 };

/**
 * Visual body size. The drawn body is narrower than the hitbox (def.radius), as in LoL;
 * bigger hitboxes (the siege minion) draw proportionally bigger.
 */
export const bodyRadius = (def: ChampionDef): number => {
  return modelHeight(def) / HEIGHT_IN_RADII[def.kind ?? 'champion'];
};

/** How tall a unit's model stands, in world units: its head, or a turret's crystal. */
export const modelHeight = (def: ChampionDef): number => {
  const kind = def.kind ?? 'champion';
  return CHAMPION_HEIGHT[def.id] ?? MODEL_HEIGHT[kind] * (def.radius / REFERENCE_RADIUS[kind]);
};

/** The same for a unit in the match, which some ultimates make bigger. */
export const unitHeight = (u: Unit): number => modelHeight(u.def) * sizeOf(u);

/** Health bar colors seen from the player's side. */
export const hpColor = (allied: boolean, isPlayer: boolean): number =>
  isPlayer ? COLORS.hpAlly : allied ? COLORS.hpFriend : COLORS.hpEnemy;
