import { describe, expect, it } from 'vitest';
import { PLAYABLE } from '../sim/defs';
import { ChampSelect, LOAD_SECONDS, SELECT_SECONDS, randomChampion } from './champSelect';

const run = (select: ChampSelect, seconds: number) => {
  let started = false;
  for (let t = 0; t < seconds; t += 0.1) started = select.update(0.1) || started;
  return started;
};

describe('champion select', () => {
  it('waits for two players, then gives 60 seconds to pick', () => {
    const select = new ChampSelect();
    select.add('a', 'blue');
    expect(select.phase).toBe('waiting');
    expect(run(select, 120)).toBe(false); // no timer while waiting
    select.add('b', 'red');
    expect(select.phase).toBe('select');
    expect(select.remaining).toBe(SELECT_SECONDS);
  });

  it('starts after the loading screen once both lock in', () => {
    const select = new ChampSelect({ finalizeSeconds: 5 });
    select.add('a', 'blue');
    select.add('b', 'red');
    select.pick('a', { champ: 'exiledblade', lock: true });
    expect(select.phase).toBe('select');
    select.pick('b', { champ: 'wayfinder' });
    select.pick('b', { lock: true });
    expect(select.phase).toBe('final');
    expect(run(select, 4.5)).toBe(false);
    expect(run(select, 1)).toBe(true);
    expect(select.seats.map((s) => s.champ)).toEqual(['exiledblade', 'wayfinder']);
  });

  describe('the loading screen', () => {
    /** Both locked in, both pages loading. */
    const loading = () => {
      const select = new ChampSelect({ finalizeSeconds: 5 });
      for (const [id, team] of [['a', 'blue'], ['b', 'red']] as const) {
        select.add(id, team);
        select.setLoaded(id, 0);
      }
      for (const id of ['a', 'b']) select.pick(id, { champ: 'wayfinder', lock: true });
      expect(select.phase).toBe('final');
      return select;
    };

    it('lasts until both have loaded, and each sees how far the other is', () => {
      const select = loading();
      select.setLoaded('a', 100);
      select.setLoaded('b', 75);
      expect(run(select, 10)).toBe(false);
      expect(select.stateFor('a')).toMatchObject({ phase: 'final', remaining: 0, you: { loaded: 100 }, enemy: { loaded: 75 } });
      select.setLoaded('b', 100);
      expect(select.update(0.1)).toBe(true);
    });

    it('is no shorter for having loaded at once', () => {
      const select = loading();
      for (const id of ['a', 'b']) select.setLoaded(id, 100);
      expect(run(select, 4.5)).toBe(false);
      expect(run(select, 1)).toBe(true);
    });

    it('does not wait forever', () => {
      const select = loading();
      select.setLoaded('a', 100);
      expect(run(select, 5 + LOAD_SECONDS - 1)).toBe(false);
      expect(run(select, 1.5)).toBe(true);
    });

    it('waits again for a page that starts over, and not at all for one too old to say', () => {
      const select = loading();
      select.setLoaded('a', 100);
      select.setLoaded('b', 100);
      select.unload('b');
      expect(run(select, 6)).toBe(false);
      select.setLoaded('b', 100);
      expect(select.update(0.1)).toBe(true);

      const old = new ChampSelect({ finalizeSeconds: 5 });
      old.add('a', 'blue');
      old.add('b', 'red');
      old.setLoaded('a', 100);
      old.unload('b'); // lost the connection for a moment
      for (const id of ['a', 'b']) old.pick(id, { champ: 'wayfinder', lock: true });
      expect(run(old, 5.5)).toBe(true);
    });
  });

  it('when time runs out, locks the hovered champion, or a random one', () => {
    const select = new ChampSelect({ selectSeconds: 3, finalizeSeconds: 0 }, () => 0.99);
    select.add('a', 'blue');
    select.add('b', 'red');
    select.pick('a', { champ: 'wayfinder' });
    expect(run(select, 3.5)).toBe(true);
    expect(select.seats[0].champ).toBe('wayfinder');
    expect(select.seats[1].champ).toBe(PLAYABLE.at(-1)!.id);
  });

  it('Random can land on every champion, but never on the one already hovered', () => {
    const rolls = Array.from({ length: 200 }, (_, i) => i / 200);
    const all = PLAYABLE.map((c) => c.id);
    expect(new Set(rolls.map((r) => randomChampion(null, () => r)))).toEqual(new Set(all));
    for (const hovered of all) {
      expect(new Set(rolls.map((r) => randomChampion(hovered, () => r)))).toEqual(new Set(all.filter((id) => id !== hovered)));
    }
  });

  it('keeps the enemy pick hidden until the loading screen', () => {
    const select = new ChampSelect();
    select.add('a', 'blue');
    select.add('b', 'red');
    select.pick('b', { champ: 'exiledblade', lock: true, summoners: { D: 'flash', F: 'heal' } });
    const seen = select.stateFor('a');
    expect(seen.enemy).toMatchObject({ champ: null, summoners: null, locked: true });
    expect(select.stateFor('b').you).toMatchObject({ champ: 'exiledblade', summoners: { D: 'flash', F: 'heal' } });
    select.pick('a', { champ: 'wayfinder', lock: true });
    expect(select.stateFor('a').enemy).toMatchObject({ champ: 'exiledblade', summoners: { D: 'flash', F: 'heal' } });
  });

  it('ignores unknown champions and changes after locking; a leaver sends it back to waiting', () => {
    const select = new ChampSelect();
    select.add('a', 'blue');
    select.add('b', 'red');
    select.pick('a', { champ: 'shadeblade', lock: true });
    expect(select.seats[0]).toMatchObject({ champ: null, locked: false });
    select.pick('a', { champ: 'wayfinder', lock: true });
    select.pick('a', { champ: 'exiledblade' });
    expect(select.seats[0].champ).toBe('wayfinder');
    select.remove('b');
    expect(select.phase).toBe('waiting');
    expect(select.seats[0].locked).toBe(false);
  });

  it('practice: you choose the bot\'s champion, which it shows openly, until the loading screen', () => {
    const select = new ChampSelect({ finalizeSeconds: 5 });
    select.add('you', 'blue');
    select.add('bot', 'red', undefined, 'wayfinder');
    expect(select.stateFor('you').enemy?.champ).toBe('wayfinder');
    select.pick('you', { botChamp: 'ascendant' });
    expect(select.stateFor('you').enemy?.champ).toBe('ascendant');
    select.pick('you', { botChamp: 'shadeblade' }); // not playable
    select.pick('you', { botChamp: 'nobody' });
    expect(select.seats[1].champ).toBe('ascendant');
    select.pick('you', { champ: 'exiledblade', lock: true });
    expect(select.phase).toBe('final');
    select.pick('you', { botChamp: 'wayfinder' });
    expect(select.seats[1].champ).toBe('ascendant');
  });

  it('only practice has a bot to choose for', () => {
    const select = new ChampSelect();
    select.add('a', 'blue');
    select.add('b', 'red');
    select.pick('a', { botChamp: 'ascendant' });
    expect(select.seats.map((s) => s.champ)).toEqual([null, null]);
  });
});
