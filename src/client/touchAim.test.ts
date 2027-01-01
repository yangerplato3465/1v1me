import { describe, expect, it } from 'vitest';
import { ARCANE_ASCENDANT, CRESCENT_MAW, EMBER_WARDEN, EXILED_BLADE, MELEE_MINION, PLAYABLE, SHADEBLADE, VEILED_FIST, WARD, WAYFINDER, type AbilitySlot, type ChampionDef } from '../sim/defs';
import { dist, type Vec } from '../sim/math';
import { BRUSHES, brushAt } from '../sim/terrain';
import { World } from '../sim/world';
import { dragPoint, outOfReach, pickAttack, pickAttackToward, summonerPoint, tapPoint, touchStyle, wardPoint } from './touchAim';

const ME: Vec = { x: 3000, y: 800 };
const RIGHT: Vec = { x: 1, y: 0 };
const LEFT: Vec = { x: -1, y: 0 };

function setup(def: ChampionDef) {
  const world = new World();
  const me = world.addUnit(def, 'blue', ME);
  const at = (d: ChampionDef, x: number, y = 0, team: 'red' | 'blue' = 'red') => world.addUnit(d, team, { x: ME.x + x, y: ME.y + y });
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 30) world.step(1 / 30);
  };
  const cast = (slot: AbilitySlot, target: Vec) => world.issue({ type: 'cast', slot, target, unitId: me.id });
  return { world, me, at, run, cast };
}

describe('attack buttons', () => {
  it('go for a champion in range first, then the nearest minion, then whoever is a step away', () => {
    const { world, me, at } = setup(WAYFINDER);
    const minion = at(MELEE_MINION, 200);
    expect(pickAttack(world, me, 'any')).toBe(minion);
    const foe = at(EXILED_BLADE, 800);
    expect(outOfReach(me, foe)).toBeGreaterThan(0);
    expect(pickAttack(world, me, 'any')).toBe(minion);
    foe.pos = { x: ME.x + 500, y: ME.y };
    expect(pickAttack(world, me, 'any')).toBe(foe);
    minion.pos = { x: ME.x + 5000, y: ME.y };
    foe.pos = { x: ME.x + 800, y: ME.y };
    expect(pickAttack(world, me, 'any')).toBe(foe);
    foe.pos = { x: ME.x + 3000, y: ME.y };
    expect(pickAttack(world, me, 'any')).toBeNull();
  });

  it('go for whoever is closest or weakest instead, if you set them to', () => {
    const { world, me, at } = setup(WAYFINDER);
    const near = at(MELEE_MINION, 150);
    const weak = at(MELEE_MINION, 350);
    weak.hp = 30;
    const foe = at(EXILED_BLADE, 450);
    expect(pickAttack(world, me, 'any')).toBe(foe);
    expect(pickAttack(world, me, 'any', 'nearest')).toBe(near);
    expect(pickAttack(world, me, 'any', 'lowest')).toBe(weak);
    foe.hp = 20;
    expect(pickAttack(world, me, 'any', 'lowest')).toBe(foe);
    // Someone a step away only counts with nobody in range.
    near.pos = weak.pos = { x: ME.x + 5000, y: ME.y };
    foe.pos = { x: ME.x + 800, y: ME.y };
    expect([pickAttack(world, me, 'any', 'nearest'), pickAttack(world, me, 'any', 'lowest')]).toEqual([foe, foe]);
  });

  it('the minion button takes the weakest minion in range, never a champion', () => {
    const { world, me, at } = setup(WAYFINDER);
    at(EXILED_BLADE, 150);
    expect(pickAttack(world, me, 'minion')).toBeNull();
    at(MELEE_MINION, 200);
    const weak = at(MELEE_MINION, 450);
    weak.hp = 20;
    expect(pickAttack(world, me, 'minion')).toBe(weak);
    expect(pickAttack(world, me, 'turret')).toBeNull();
  });

  it('dragging points at a unit, and how far you drag tells two in a row apart', () => {
    const { world, me, at } = setup(WAYFINDER);
    const near = at(MELEE_MINION, 200);
    const far = at(MELEE_MINION, 700);
    const behind = at(MELEE_MINION, -300);
    expect(pickAttackToward(world, me, { dir: RIGHT, push: 0.25 })).toBe(near);
    expect(pickAttackToward(world, me, { dir: RIGHT, push: 1 })).toBe(far);
    expect(pickAttackToward(world, me, { dir: LEFT, push: 1 })).toBe(behind);
    expect(pickAttackToward(world, me, { dir: { x: 0, y: 1 }, push: 1 })).toBeNull();
  });
});

describe('a tap aims by itself', () => {
  it('skillshots: the champion before a nearer minion, then the minion, then straight ahead', () => {
    const { world, me, at } = setup(WAYFINDER);
    const ahead = tapPoint(world, me, 'Q', LEFT)!;
    expect(ahead.x).toBeLessThan(ME.x);
    const minion = at(MELEE_MINION, 300);
    expect(tapPoint(world, me, 'Q', LEFT)).toEqual(minion.pos);
    const foe = at(EXILED_BLADE, 900, 100);
    expect(tapPoint(world, me, 'Q', LEFT)).toEqual(foe.pos);
    expect(tapPoint(world, me, 'Q', null, minion.id)).toEqual(minion.pos); // locked
  });

  it('a map-wide ultimate is not wasted on minions', () => {
    const { world, me, at } = setup(WAYFINDER);
    at(MELEE_MINION, 300);
    expect(tapPoint(world, me, 'R', LEFT)!.x).toBeLessThan(ME.x);
    const foe = at(EXILED_BLADE, 2500);
    expect(tapPoint(world, me, 'R', LEFT)).toEqual(foe.pos);
  });

  it('Phase Step and Flash go where the stick points', () => {
    const { world, me, at } = setup(WAYFINDER);
    at(EXILED_BLADE, 300);
    const flash = summonerPoint(world, me, 'D', LEFT)!;
    expect(flash.x).toBeCloseTo(ME.x - 400);
    expect(tapPoint(world, me, 'E', LEFT)!.x).toBeCloseTo(ME.x - 475);
  });

  it('Ignite finds the champion, and nobody is nobody', () => {
    const { world, me, at } = setup(WAYFINDER);
    at(MELEE_MINION, 100);
    expect(summonerPoint(world, me, 'F', null)).toBeNull();
    const foe = at(EXILED_BLADE, 500);
    expect(summonerPoint(world, me, 'F', null)).toEqual(foe.pos);
  });

  it('Drifting Cut goes through the enemy nearest where the stick points, and not twice', () => {
    const { world, me, at, cast, run } = setup(EXILED_BLADE);
    const left = at(MELEE_MINION, -350);
    const right = at(MELEE_MINION, 250);
    expect(tapPoint(world, me, 'E', LEFT)).toEqual(left.pos);
    expect(tapPoint(world, me, 'E', null)).toEqual(right.pos);
    cast('E', tapPoint(world, me, 'E', LEFT)!);
    run(1);
    expect(me.pos.x).toBeLessThan(ME.x - 300);
    left.pos = { x: me.pos.x - 200, y: me.pos.y };
    expect(tapPoint(world, me, 'E', LEFT)).toBeNull();
  });

  it('Guardian Leap shields you, even with a minion of yours beside you', () => {
    const { world, me, at, cast, run } = setup(VEILED_FIST);
    for (const [x, y] of [[100, 0], [-80, 90], [0, -120]]) at(MELEE_MINION, x, y, 'blue');
    cast('W', tapPoint(world, me, 'W', RIGHT)!);
    run(0.5);
    expect(dist(me.pos, ME)).toBeLessThan(30);
    expect(me.statuses.some((s) => s.kind === 'shield')).toBe(true);
  });

  it.each([['Guardian Leap', VEILED_FIST, 'W'], ['Brazier Leap', EMBER_WARDEN, 'Q']] as const)('%s hops to a ward just placed', (_, def, slot) => {
    const { world, me, at, cast, run } = setup(def);
    at(WAYFINDER, 300);
    world.issue({ type: 'ward', target: { x: ME.x - 600, y: ME.y }, unitId: me.id });
    const ward = [...world.units.values()].find((u) => u.def === WARD)!;
    expect(tapPoint(world, me, slot, RIGHT)).toEqual(ward.pos);
    cast(slot, tapPoint(world, me, slot, RIGHT)!);
    run(1);
    expect(dist(me.pos, ward.pos)).toBeLessThan(150);
  });

  it('an old ward is left alone', () => {
    const { world, me, run, at } = setup(EMBER_WARDEN);
    world.issue({ type: 'ward', target: { x: ME.x - 600, y: ME.y }, unitId: me.id });
    run(4);
    const foe = at(WAYFINDER, 600);
    expect(tapPoint(world, me, 'Q', null)).toEqual(foe.pos);
  });

  it('Serpent Kick and Final Mark only ever take the champion', () => {
    for (const [def, slot] of [[VEILED_FIST, 'R'], [SHADEBLADE, 'R']] as const) {
      const { world, me, at } = setup(def);
      at(MELEE_MINION, 100);
      expect(tapPoint(world, me, slot, null)).toBeNull();
      const foe = at(WAYFINDER, 350);
      expect(tapPoint(world, me, slot, null)).toEqual(foe.pos);
    }
  });
});

describe('a drag aims by hand', () => {
  it('points as far as you push, and targeted abilities snap to whoever is there', () => {
    const { world, me } = setup(ARCANE_ASCENDANT);
    expect(dragPoint(world, me, 'W', { dir: RIGHT, push: 0.5 }).x).toBeCloseTo(ME.x + 500);
    const kick = setup(VEILED_FIST);
    const foe = kick.at(WAYFINDER, 300, 60);
    expect(dragPoint(kick.world, kick.me, 'R', { dir: RIGHT, push: 1 })).toEqual(foe.pos);
  });

  it('dragging Guardian Leap at nobody shields you', () => {
    const { world, me, cast, run, at } = setup(VEILED_FIST);
    at(MELEE_MINION, -100, 0, 'blue');
    cast('W', dragPoint(world, me, 'W', { dir: RIGHT, push: 1 }));
    run(0.5);
    expect(dist(me.pos, ME)).toBeLessThan(30);
  });
});

describe('how each ability works under a thumb', () => {
  it('every ability of every champion', () => {
    const styles = Object.fromEntries(
      [...PLAYABLE, SHADEBLADE].map((def) => {
        const { world, me } = setup(def);
        return [def.name, (['Q', 'W', 'E', 'R'] as const).map((slot) => touchStyle(world, me, slot)).join(' ')];
      }),
    );
    expect(styles).toEqual({
      Wayfinder: 'aim aim aim aim',
      Shadeblade: 'aim aim press aim',
      'Exiled Blade': 'aim aim aim aim',
      'Arcane Ascendant': 'charge aim aim press',
      'Veiled Fist': 'aim aim press aim',
      'Crescent Maw': 'press press aim press',
      'Ember Warden': 'aim press press press',
    });
  });

  it('a second dash can still be aimed, and a shadow swap is instant', () => {
    const maw = setup(CRESCENT_MAW);
    maw.at(MELEE_MINION, 200);
    maw.cast('E', { x: ME.x + 400, y: ME.y });
    maw.run(0.6);
    expect(maw.me.statuses.some((s) => s.kind === 'recast')).toBe(true);
    expect(touchStyle(maw.world, maw.me, 'E')).toBe('aim');
    const shade = setup(SHADEBLADE);
    shade.cast('W', { x: ME.x + 400, y: ME.y });
    shade.run(0.5);
    expect(touchStyle(shade.world, shade.me, 'W')).toBe('press');
  });
});

describe('a tapped ward', () => {
  const near = BRUSHES[1];
  const place = (x: number, y: number) => {
    const s = setup(WAYFINDER);
    s.me.pos = { x, y };
    return s;
  };
  it('goes into brush in reach, skips one that has yours, and otherwise lands ahead of you', () => {
    const { world, me } = place(near.x, near.y + 450);
    expect(brushAt(wardPoint(world, me, null))).toBe(1);
    world.issue({ type: 'ward', target: wardPoint(world, me, null), unitId: me.id });
    const next = wardPoint(world, me, RIGHT);
    expect(brushAt(next)).not.toBe(1);
  });
  it('ignores brush behind you while you walk, so a ward-hop goes your way', () => {
    const { world, me } = place(near.x, near.y + 450);
    const p = wardPoint(world, me, { x: 0, y: 1 });
    expect(brushAt(p)).toBe(-1);
    expect(p.y).toBeCloseTo(me.pos.y + 625);
  });
});
