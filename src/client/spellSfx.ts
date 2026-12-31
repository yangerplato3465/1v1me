import type { SummonerId } from '../sim/defs';
import type { Vec } from '../sim/math';
import { loudness, type SoundBank } from './soundBank';

/** Summoner spell sounds: one recorded file per spell in public/sfx, named after its id. */
const VOLUME = 0.6;
/**
 * Online, your own cast is reported twice: at once by the prediction, then by the server. No
 * spell comes back this fast, so a repeat within these seconds is the same cast.
 */
const REPEAT_SECONDS = 3;

/** Lets each cast through once, however often it is reported. */
export class CastFilter {
  private readonly last = new Map<string, number>();

  isNew(unitId: number, spell: SummonerId, now: number): boolean {
    const key = `${unitId} ${spell}`;
    const before = this.last.get(key);
    if (before !== undefined && now - before < REPEAT_SECONDS) return false;
    this.last.set(key, now);
    return true;
  }
}

export class SpellSfx {
  private readonly casts = new CastFilter();

  constructor(private readonly bank: SoundBank) {}

  cast(unitId: number, spell: SummonerId, pos: Vec, listener: Vec): void {
    if (this.casts.isNew(unitId, spell, performance.now() / 1000)) this.bank.play(spell, { volume: VOLUME * loudness(pos, listener) });
  }
}
