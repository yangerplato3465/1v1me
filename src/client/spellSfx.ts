import { SUMMONER_IDS, type SummonerId } from '../sim/defs';
import { dist, type Vec } from '../sim/math';

/** Summoner spell sounds: recorded files in public/sfx, one per spell, named after its id. */
const VOLUME = 0.6;
/** Heard in full this close to your champion, fading to nothing at FAR. */
const NEAR = 1000;
const FAR = 2600;
/**
 * Online, your own cast is reported twice: at once by the prediction, then by the server. No
 * spell comes back this fast, so a repeat within these seconds is the same cast.
 */
const REPEAT_SECONDS = 3;

/** How loud a cast at `pos` is to a listener, 0–1. */
export function loudness(pos: Vec, listener: Vec): number {
  return Math.min(1, Math.max(0, (FAR - dist(pos, listener)) / (FAR - NEAR)));
}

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
  private ctx: AudioContext | null = null;
  private readonly sounds = new Map<SummonerId, AudioBuffer>();
  private readonly casts = new CastFilter();

  /** Fetches every sound up front, so the first cast isn't late. The game plays on without any that fail. */
  constructor() {
    if (typeof AudioContext === 'undefined') return;
    const ctx = (this.ctx = new AudioContext());
    for (const id of SUMMONER_IDS) {
      fetch(`${import.meta.env.BASE_URL}sfx/${id}.m4a`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((data) => ctx.decodeAudioData(data))
        .then((sound) => this.sounds.set(id, sound))
        .catch((err) => console.warn(`No sound for ${id}`, err));
    }
  }

  cast(unitId: number, spell: SummonerId, pos: Vec, listener: Vec): void {
    const { ctx } = this;
    const sound = this.sounds.get(spell);
    if (!ctx || !sound || !this.casts.isNew(unitId, spell, performance.now() / 1000)) return;
    const volume = VOLUME * loudness(pos, listener);
    if (volume <= 0) return;
    if (ctx.state === 'suspended') void ctx.resume();
    const source = new AudioBufferSourceNode(ctx, { buffer: sound });
    source.connect(new GainNode(ctx, { gain: volume })).connect(ctx.destination);
    source.start();
  }
}
