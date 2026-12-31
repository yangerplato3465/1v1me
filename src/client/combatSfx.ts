import type { AbilitySlot } from '../sim/defs';
import type { Vec } from '../sim/math';
import type { SimEvent, Unit } from '../sim/world';
import { loudness, type SoundBank, type Voice } from './soundBank';

/**
 * What champions' attacks and abilities sound like. The sounds are recordings in
 * public/sfx/combat (README, "Combat sounds", says where each is from), all equally loud, so
 * the volumes below are the mix. Minions and turrets are silent on purpose.
 */
const VOLUME = 0.6;
/** Attacks vary this much in pitch and volume from one to the next, so a flurry doesn't sound mechanical. */
const ATTACK_VARIATION = 0.05;
/** A held sound fades this fast once its cast is over or interrupted. */
const RELEASE_SECONDS = 0.25;

export const COMBAT_SOUNDS = [
  'absorb', 'bite', 'block', 'charge', 'claw', 'cut', 'debuff', 'earth-crash', 'earth-rumble', 'encounter', 'equip', 'evade', 'fire',
  'guard', 'hit', 'ice', 'jump', 'power-up', 'punch', 'rise', 'shimmer', 'slash', 'swing', 'teleport', 'thunder', 'wind',
] as const;
export type CombatSound = (typeof COMBAT_SOUNDS)[number];

export interface Cue {
  sound: CombatSound;
  volume: number;
  rate?: number;
  seconds?: number;
  /** Goes on only while the caster is charging or casting. */
  held?: boolean;
}

/** The moments of an ability that can be heard. */
interface AbilityCues {
  /** The cast begins (for those with something to hear before it goes off). */
  start?: Cue[];
  /** It goes off. */
  fired?: Cue[];
  /** Its second part goes off. */
  again?: Cue[];
  /** Gale Thrust goes off as the whirlwind. */
  whirlwind?: Cue[];
  /** It hits someone, when that comes later than the cast. */
  hit?: Cue[];
  /** Its delayed blast lands. */
  burst?: Cue[];
  /** Final Gale's three cuts, and the fall that ends it. */
  cut?: Cue[];
  slam?: Cue[];
}
type Moment = keyof AbilityCues;

export const CHAMPION_SOUNDS: Record<string, { attack: Cue; abilities: Record<AbilitySlot, AbilityCues> }> = {
  wayfinder: {
    attack: { sound: 'swing', volume: 0.45, rate: 1.25 },
    abilities: {
      Q: { fired: [{ sound: 'ice', volume: 0.6, rate: 1.3, seconds: 0.6 }] },
      W: { fired: [{ sound: 'shimmer', volume: 0.6, seconds: 1.1 }] },
      E: { fired: [{ sound: 'teleport', volume: 0.7, rate: 1.15, seconds: 1.2 }] },
      R: {
        start: [{ sound: 'charge', volume: 0.5, held: true }],
        fired: [{ sound: 'encounter', volume: 1 }],
      },
    },
  },
  exiledblade: {
    attack: { sound: 'slash', volume: 0.5 },
    abilities: {
      Q: {
        fired: [{ sound: 'evade', volume: 0.75 }],
        whirlwind: [{ sound: 'wind', volume: 0.85 }],
      },
      W: { fired: [{ sound: 'wind', volume: 0.75, rate: 0.7 }] },
      E: { fired: [{ sound: 'cut', volume: 0.7 }] },
      R: {
        fired: [{ sound: 'wind', volume: 0.7, rate: 1.25 }],
        cut: [{ sound: 'slash', volume: 0.8, rate: 0.9 }],
        slam: [{ sound: 'earth-crash', volume: 1 }],
      },
    },
  },
  ascendant: {
    attack: { sound: 'thunder', volume: 0.4, rate: 1.3, seconds: 0.35 },
    abilities: {
      Q: {
        start: [{ sound: 'charge', volume: 0.45, rate: 0.8, held: true }],
        fired: [{ sound: 'thunder', volume: 0.9, seconds: 1.6 }],
      },
      // The rumble lasts as long as the blast takes to land.
      W: {
        fired: [{ sound: 'earth-rumble', volume: 0.5 }],
        burst: [{ sound: 'ice', volume: 0.8, rate: 0.85 }],
      },
      E: { fired: [{ sound: 'charge', volume: 0.55, rate: 1.2, seconds: 0.7 }] },
      R: {
        start: [{ sound: 'rise', volume: 0.8 }],
        fired: [{ sound: 'thunder', volume: 0.55, rate: 1.1, seconds: 0.7 }],
        burst: [{ sound: 'earth-crash', volume: 0.8 }],
      },
    },
  },
  veiledfist: {
    attack: { sound: 'punch', volume: 0.5 },
    abilities: {
      Q: {
        fired: [{ sound: 'wind', volume: 0.65, rate: 1.4, seconds: 0.6 }],
        again: [{ sound: 'evade', volume: 0.7 }],
        hit: [{ sound: 'hit', volume: 0.9 }],
      },
      W: {
        fired: [{ sound: 'guard', volume: 0.7 }],
        again: [{ sound: 'absorb', volume: 0.65, seconds: 1.4 }],
      },
      E: {
        fired: [{ sound: 'earth-crash', volume: 0.8, rate: 1.1 }],
        again: [{ sound: 'debuff', volume: 0.6, seconds: 1.2 }],
      },
      // The kick, then the air rushing past whoever it sent flying.
      R: {
        fired: [
          { sound: 'hit', volume: 1, rate: 0.75 },
          { sound: 'wind', volume: 0.7 },
        ],
      },
    },
  },
  crescentmaw: {
    attack: { sound: 'slash', volume: 0.5, rate: 0.85 },
    abilities: {
      Q: {
        fired: [
          { sound: 'slash', volume: 0.75, rate: 0.65 },
          { sound: 'evade', volume: 0.5, rate: 0.8 },
        ],
      },
      W: {
        fired: [{ sound: 'equip', volume: 0.45 }],
        hit: [{ sound: 'bite', volume: 0.8 }],
      },
      E: {
        fired: [{ sound: 'claw', volume: 0.75 }],
        again: [{ sound: 'claw', volume: 0.85, rate: 0.85 }],
      },
      R: {
        fired: [
          { sound: 'earth-crash', volume: 1, rate: 0.85 },
          { sound: 'debuff', volume: 0.7, rate: 0.8 },
        ],
      },
    },
  },
  emberwarden: {
    attack: { sound: 'hit', volume: 0.55 },
    abilities: {
      Q: {
        fired: [{ sound: 'jump', volume: 0.65 }],
        hit: [{ sound: 'hit', volume: 0.85, rate: 0.85 }],
      },
      W: {
        fired: [{ sound: 'fire', volume: 0.4, rate: 1.5, seconds: 0.5 }],
        hit: [{ sound: 'fire', volume: 0.7, rate: 1.2, seconds: 0.8 }],
      },
      E: {
        start: [{ sound: 'block', volume: 0.7 }],
        fired: [{ sound: 'fire', volume: 0.85, rate: 1.1 }],
      },
      R: {
        start: [{ sound: 'power-up', volume: 0.6 }],
        fired: [{ sound: 'fire', volume: 1, rate: 0.85 }],
      },
    },
  },
};

/** An attack slipping past Ashen Guard. */
const DODGE: Cue = { sound: 'evade', volume: 0.6, rate: 1.2 };
const WARD_PLACED: Cue = { sound: 'equip', volume: 0.6, rate: 0.8 };

/** Sounds to play, and where they come from. */
export interface Heard {
  cues: readonly Cue[];
  pos: Vec;
  /** Who is casting what, for the held ones. */
  caster?: { unitId: number; slot: AbilitySlot };
  attack?: boolean;
}

const abilityOf = (u: Unit | undefined, slot: AbilitySlot): AbilityCues | undefined => (u ? CHAMPION_SOUNDS[u.def.id]?.abilities[slot] : undefined);

/** What an event sounds like, if anything. */
export function heardIn(ev: SimEvent, units: ReadonlyMap<number, Unit>): Heard | null {
  switch (ev.type) {
    case 'attackFired': {
      const u = units.get(ev.unitId);
      const attack = u && CHAMPION_SOUNDS[u.def.id]?.attack;
      // Savage Rend's strikes are heard as they land.
      if (!attack || u.statuses.some((s) => s.kind === 'rending')) return null;
      return { cues: [attack], pos: u.pos, attack: true };
    }
    case 'castStart':
    case 'castFired': {
      const u = units.get(ev.unitId);
      const cues = abilityOf(u, ev.slot)?.[ev.type === 'castStart' ? 'start' : (ev.form ?? 'fired')];
      return u && cues ? { cues, pos: u.pos, caster: { unitId: u.id, slot: ev.slot } } : null;
    }
    case 'damage': {
      const { source } = ev;
      if (source !== 'Q' && source !== 'W' && source !== 'E' && source !== 'R') return null;
      const u = units.get(ev.sourceId);
      // Echo Strike hits twice, and only its arrival is heard (see resonate).
      const cues = u?.def.abilities[source]?.kind === 'sonicWave' ? undefined : abilityOf(u, source)?.hit;
      return cues ? { cues, pos: ev.pos } : null;
    }
    case 'resonate': {
      const cues = abilityOf(units.get(ev.unitId), 'Q')?.hit;
      return cues ? { cues, pos: ev.pos } : null;
    }
    case 'zoneBurst': {
      const cues = CHAMPION_SOUNDS.ascendant.abilities[ev.kind === 'eye' ? 'W' : 'R'].burst;
      return cues ? { cues, pos: ev.pos } : null;
    }
    case 'dodged':
      return { cues: [DODGE], pos: ev.pos };
    case 'wardPlaced':
      return { cues: [WARD_PLACED], pos: ev.pos };
    default:
      return null;
  }
}

/** Whether a unit is still charging or casting this ability. */
export const stillCasting = (u: Unit | undefined, slot: AbilitySlot): boolean =>
  !!u && (u.cast?.slot === slot || u.statuses.some((s) => s.kind === 'charging' && s.slot === slot));

export class CombatSfx {
  private held: { voice: Voice; unitId: number; slot: AbilitySlot }[] = [];

  constructor(
    private readonly bank: SoundBank,
    /** Not just its units: online, every snapshot brings a new map of them. */
    private readonly view: { readonly units: ReadonlyMap<number, Unit> },
    private readonly playerId: number,
    /** Champions as they were last seen. */
    private readonly met: ReadonlyMap<number, Unit> = new Map(),
  ) {}

  handle(ev: SimEvent): void {
    // A hit sounds the same whether or not you see whose it was.
    const unseen = ev.type === 'damage' && !this.view.units.has(ev.sourceId);
    const heard = heardIn(ev, unseen ? this.met : this.view.units);
    if (heard) this.play(heard);
  }

  /** A moment the effects know about and the game doesn't. */
  moment(champion: string, slot: AbilitySlot, moment: Moment, pos: Vec): void {
    const cues = CHAMPION_SOUNDS[champion]?.abilities[slot][moment];
    if (cues) this.play({ cues, pos });
  }

  /** Every frame: silences held sounds whose cast is over. */
  update(): void {
    this.held = this.held.filter((h) => {
      if (stillCasting(this.view.units.get(h.unitId), h.slot)) return true;
      h.voice.fadeOut(RELEASE_SECONDS);
      return false;
    });
  }

  private play({ cues, pos, caster, attack }: Heard): void {
    const near = loudness(pos, this.view.units.get(this.playerId)?.pos ?? pos);
    const vary = () => (attack ? 1 + (Math.random() * 2 - 1) * ATTACK_VARIATION : 1);
    for (const cue of cues) {
      const voice = this.bank.play(`combat/${cue.sound}`, { volume: VOLUME * near * cue.volume * vary(), rate: (cue.rate ?? 1) * vary(), seconds: cue.seconds });
      if (voice && cue.held && caster) this.held.push({ voice, ...caster });
    }
  }
}
