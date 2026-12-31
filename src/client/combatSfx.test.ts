import { describe, expect, it } from 'vitest';
import { ABILITY_SLOTS, CASTER_MINION, EXILED_BLADE, MELEE_MINION, OUTER_TURRET, PLAYABLE, TICK_RATE, WAYFINDER, type AbilitySlot, type ChampionDef } from '../sim/defs';
import { World, type Unit } from '../sim/world';
import { CHAMPION_SOUNDS, COMBAT_SOUNDS, CombatSfx, heardIn, stillCasting } from './combatSfx';
import type { PlayOptions, SoundBank, Voice } from './soundBank';

const STEP = 1 / TICK_RATE;
const FILES = Object.keys(import.meta.glob('../../public/sfx/combat/*')).map((path) => path.split('/').at(-1));

/** A champion facing an enemy who stands still and doesn't die, and everything heard since. */
function fight(def: ChampionDef, gap = 200, foeDef: ChampionDef = WAYFINDER) {
  const world = new World();
  const me = world.addUnit(def, 'blue', { x: 1000, y: 750 });
  const foe = world.addUnit(foeDef, 'red', { x: 1000 + gap, y: 750 });
  me.autoAttack = foe.autoAttack = false;
  foe.stats.maxHp = foe.hp = 1e6;
  const run = (seconds: number): string[] => {
    const heard: string[] = [];
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      world.step(STEP);
      for (const ev of world.drainEvents()) for (const cue of heardIn(ev, world.units)?.cues ?? []) heard.push(cue.sound);
    }
    return heard;
  };
  const cast = (slot: AbilitySlot, seconds: number): string[] => {
    world.issue({ type: 'cast', unitId: me.id, slot, target: { ...foe.pos } });
    return run(seconds);
  };
  const attack = (by: Unit, on: Unit, seconds: number) => {
    world.issue({ type: 'attack', unitId: by.id, targetId: on.id });
    const heard = run(seconds);
    world.issue({ type: 'stop', unitId: by.id });
    return heard;
  };
  return { world, me, foe, run, cast, attack };
}
const byId = (id: string) => PLAYABLE.find((c) => c.id === id)!;

describe('combat sounds', () => {
  it('exist for every champion, attack and ability, and every file is there and used', () => {
    const used = new Set<string>(['evade']);
    for (const def of PLAYABLE) {
      const { attack, abilities } = CHAMPION_SOUNDS[def.id];
      used.add(attack.sound);
      for (const slot of ABILITY_SLOTS) {
        expect(abilities[slot].fired, `${def.id} ${slot}`).toBeTruthy();
        for (const cue of Object.values(abilities[slot]).flat()) used.add(cue.sound);
      }
    }
    expect([...used].sort()).toEqual([...COMBAT_SOUNDS].sort());
    expect(FILES.sort()).toEqual(COMBAT_SOUNDS.map((id) => `${id}.m4a`).sort());
  });

  it.each(PLAYABLE.map((def) => [def.id, def] as const))('%s is heard once per attack', (id, def) => {
    const { me, foe, attack } = fight(def, 150);
    expect(attack(me, foe, 0.6)).toEqual([CHAMPION_SOUNDS[id].attack.sound]);
  });

  it('leave minions and turrets silent', () => {
    for (const def of [MELEE_MINION, CASTER_MINION, OUTER_TURRET]) {
      const { me, foe, attack } = fight(def, 150);
      expect(attack(me, foe, 2), def.id).toEqual([]);
      expect(foe.hp, def.id).toBeLessThan(foe.stats.maxHp);
    }
  });

  it('charge up, go off and land in turn', () => {
    const wayfinder = fight(WAYFINDER);
    expect(wayfinder.cast('R', 0.9)).toEqual(['charge']);
    expect(wayfinder.run(0.3)).toEqual(['encounter']);

    const ascendant = fight(byId('ascendant'), 400);
    expect(ascendant.cast('Q', 0.5)).toEqual(['charge']);
    expect(ascendant.cast('Q', 0.4)).toEqual([]);
    expect(ascendant.run(0.3)).toEqual(['thunder']);
    expect(ascendant.cast('W', 0.4)).toEqual(['earth-rumble']);
    expect(ascendant.run(0.5)).toEqual(['ice']);
    expect(ascendant.cast('R', 0.7)).toEqual(['rise']);
    expect(ascendant.cast('R', 0.3)).toEqual(['thunder']);
    expect(ascendant.run(0.6)).toEqual(['earth-crash']);
  });

  it('tell the whirlwind from the thrust', () => {
    const { me, cast } = fight(EXILED_BLADE);
    expect(cast('Q', 0.5)).toEqual(['evade']);
    me.cooldowns.Q = 0;
    expect(cast('Q', 0.5)).toEqual(['evade']);
    me.cooldowns.Q = 0;
    expect(cast('Q', 0.5)).toEqual(['wind']);
  });

  it('tell second parts from first ones', () => {
    const fist = fight(byId('veiledfist'), 600);
    expect(fist.cast('Q', 1)).toEqual(['wind']);
    expect(fist.cast('Q', 1)).toEqual(['evade', 'hit']);
    expect(fist.cast('W', 0.5)).toEqual(['guard']);
    expect(fist.cast('W', 0.5)).toEqual(['absorb']);
    fist.me.mana = 200;
    expect(fist.cast('E', 0.8)).toEqual(['earth-crash']);
    expect(fist.cast('E', 0.5)).toEqual(['debuff']);

    const maw = fight(byId('crescentmaw'));
    const [claw] = CHAMPION_SOUNDS.crescentmaw.abilities.E.fired!;
    const [again] = CHAMPION_SOUNDS.crescentmaw.abilities.E.again!;
    expect(claw).not.toEqual(again);
    expect(maw.cast('E', 0.8)).toEqual(['claw']);
    expect(maw.cast('E', 0.8)).toEqual(['claw']);
  });

  it('let the readied attacks be heard as what they are', () => {
    const maw = fight(byId('crescentmaw'), 150);
    expect(maw.cast('W', 0.1)).toEqual(['equip']);
    expect(maw.attack(maw.me, maw.foe, 0.6)).toEqual(['bite', 'bite']); // and no ordinary attack

    const warden = fight(byId('emberwarden'), 150);
    expect(warden.cast('W', 0.1)).toEqual(['fire']);
    expect(warden.attack(warden.me, warden.foe, 0.4)).toEqual(['hit', 'fire']);
  });

  it('answer an attack that Ashen Guard dodges', () => {
    const { me, foe, cast, attack } = fight(byId('emberwarden'));
    expect(cast('E', 0.1)).toEqual(['block']);
    expect(attack(foe, me, 0.8)).toEqual(['swing', 'evade']);
  });

  it('stop the charging sound when the beam goes off or the charge is broken', () => {
    const played: { id: string; options: PlayOptions; stopped: boolean }[] = [];
    const bank = {
      play(id: string, options: PlayOptions): Voice {
        const sound = { id, options, stopped: false };
        played.push(sound);
        return { fadeOut: () => (sound.stopped = true) };
      },
    } as unknown as SoundBank;
    const { world, me, foe } = fight(byId('ascendant'), 400);
    const sfx = new CombatSfx(bank, world, foe.id);
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / STEP); i++) {
        world.step(STEP);
        world.drainEvents().forEach((ev) => sfx.handle(ev));
        sfx.update();
      }
    };
    const pressQ = () => world.issue({ type: 'cast', unitId: me.id, slot: 'Q', target: { ...foe.pos } });
    pressQ();
    run(1);
    pressQ();
    run(0.4); // let go, but the beam is still to come
    expect(played.map((p) => [p.id, p.stopped])).toEqual([['combat/charge', false]]);
    run(0.3);
    expect(played.map((p) => [p.id, p.stopped])).toEqual([['combat/charge', true], ['combat/thunder', false]]);

    me.cooldowns.Q = 0;
    pressQ();
    run(4); // held too long
    expect(stillCasting(me, 'Q')).toBe(false);
    expect(played.at(-1)).toMatchObject({ id: 'combat/charge', stopped: true });
    expect(played).toHaveLength(3);
  });
});
