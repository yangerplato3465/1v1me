import { describe, expect, it, vi } from 'vitest';
import { retry, track } from './retry';

describe('retry', () => {
  it('tries again after a failure, and gives up with the last one', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let calls = 0;
    const worksThird = async () => {
      if (++calls < 3) throw new Error(`try ${calls}`);
      return 'done';
    };
    expect(await retry(worksThird, 3, 1)).toBe('done');
    expect(calls).toBe(3);
    calls = 0;
    await expect(retry(worksThird, 2, 1)).rejects.toThrow('try 2');
    expect(calls).toBe(2);
    quiet.mockRestore();
  });
});

describe('track', () => {
  it('reports each step as it finishes, and 100 only with all of them', async () => {
    const seen: number[] = [];
    const finish: (() => void)[] = [];
    const steps = ['a', 'b', 'c'].map((v) => new Promise<string>((resolve) => finish.push(() => resolve(v))));
    const all = track(steps, (percent) => seen.push(percent));
    for (const i of [2, 0]) {
      finish[i]();
      await steps[i];
    }
    expect(seen).toEqual([0, 33, 66]);
    finish[1]();
    expect(await all).toEqual(['a', 'b', 'c']);
    expect(seen).toEqual([0, 33, 66, 100]);
  });

  it('never gets to 100 if a step fails', async () => {
    const seen: number[] = [];
    await expect(track([Promise.resolve(1), Promise.reject(new Error('no'))], (percent) => seen.push(percent))).rejects.toThrow('no');
    expect(seen).toEqual([0, 50]);
  });
});
