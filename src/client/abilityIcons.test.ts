import { describe, expect, it } from 'vitest';
import { ABILITY_SLOTS, EXILED_BLADE, PLAYABLE, VEILED_FIST } from '../sim/defs';
import { World } from '../sim/world';
import { abilityIcon, showsSecond } from './abilityIcons';

describe('ability icons', () => {
  it('every playable champion has a different one for each ability', () => {
    const all = PLAYABLE.flatMap((c) => ABILITY_SLOTS.map((slot) => abilityIcon(c.id, slot)));
    expect(all.every(Boolean)).toBe(true);
    expect(new Set(all).size).toBe(all.length);
  });

  it('every ability with a second part has a second icon', () => {
    for (const c of PLAYABLE) {
      for (const slot of ABILITY_SLOTS) {
        if (!['sonicWave', 'safeguard', 'tempest', 'slice', 'counterStrike', 'steelTempest'].includes(c.abilities[slot]?.kind ?? '')) continue;
        expect(abilityIcon(c.id, slot, true), `${c.name} ${slot}`).not.toBe(abilityIcon(c.id, slot));
      }
    }
  });

  it('shows the second one while the second part is open, or the whirlwind is ready', () => {
    const world = new World();
    const monk = world.addUnit(VEILED_FIST, 'blue', { x: 1000, y: 750 });
    expect(showsSecond(monk, 'W')).toBe(false);
    world.issue({ type: 'cast', unitId: monk.id, slot: 'W', target: monk.pos });
    expect(showsSecond(monk, 'W')).toBe(true);
    world.issue({ type: 'cast', unitId: monk.id, slot: 'W', target: monk.pos });
    expect(showsSecond(monk, 'W')).toBe(false);
    const blade = world.addUnit(EXILED_BLADE, 'red', { x: 3000, y: 750 });
    blade.statuses.push({ kind: 'gatheringStorm', stacks: 2, remaining: 5 });
    expect(showsSecond(blade, 'Q')).toBe(true);
  });
});
