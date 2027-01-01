import { atRank, type AbilitySlot } from '../sim/defs';
import { clamp } from '../sim/math';
import { chargingOf, cooldownOf, dominusOf, evasionOf, grandmasterOf, readiedOf, recastInReach, recastOf, riteOf, tempestHaste, type GameView, type Unit } from '../sim/world';
import { showsSecond } from './abilityIcons';

/** What an ability's button shows, whichever HUD draws it. */
export interface SlotState {
  rank: number;
  /** Shows the ability's second icon. */
  second: boolean;
  /** How its icon is tinted: LoL's gray before it's learned, and blue without the mana for it. */
  look: 'unlearned' | 'plain' | 'noMana' | 'outOfReach';
  /** On cooldown, with nothing else to do meanwhile: the share left to wait, 0 when not. */
  wait: number;
  /** How long its second part stays open, as a share; 0 when there is none. */
  recast: number;
  /** Readied for the next attack, or still running. */
  lit: boolean;
  /** Seconds left to wait, or artillery shots left. */
  label: string;
}

/** Whole seconds, then tenths in the last one, never reading 0 while there's still some left. */
export const seconds = (left: number): string => (left < 1 ? Math.max(0.1, left).toFixed(1) : String(Math.ceil(left)));

/** Null for a slot without an ability. */
export function slotState(view: GameView, u: Unit, slot: AbilitySlot): SlotState | null {
  const ability = u.def.abilities[slot];
  if (!ability) return null;
  const rank = u.ranks[slot];
  const second = showsSecond(u, slot);
  if (rank === 0) return { rank, second, look: 'unlearned', wait: 0, recast: 0, lit: false, label: '' };
  const cd = u.cooldowns[slot];
  // A second part is another skill for as long as it's open: its own icon and cost, and no cooldown
  // shown. The first part's cooldown runs on underneath and shows once this is used or lapses, like LoL.
  const recast = recastOf(u, slot);
  // Channeling artillery: each press fires a shot, and the number is how many are left.
  const rite = riteOf(u)?.slot === slot ? riteOf(u) : null;
  const cost = recast ? ('recastCost' in ability ? ability.recastCost : 0) : ability.manaCost;
  const affordable = u.mana >= atRank(cost, rank);
  const usable = affordable && (!recast || ((recast.delay ?? 0) <= 0 && recastInReach(view, u, slot)));
  const waiting = cd > 0 && !recast && !rite;
  const full = cooldownOf(u, ability.cooldown, rank) * (ability.kind === 'steelTempest' ? 1 - tempestHaste(u, ability) : 1);
  const running = [readiedOf(u), evasionOf(u), dominusOf(u), grandmasterOf(u), chargingOf(u)].some((s) => s?.slot === slot);
  return {
    rank,
    second,
    look: usable || rite || waiting ? 'plain' : recast && affordable ? 'outOfReach' : 'noMana',
    wait: waiting ? clamp(cd / full, 0, 1) : 0,
    recast: recast ? clamp(recast.remaining / recast.total, 0, 1) : 0,
    lit: running || !!recast || !!rite,
    label: rite ? String(rite.shotsLeft) : waiting ? seconds(cd) : '',
  };
}
