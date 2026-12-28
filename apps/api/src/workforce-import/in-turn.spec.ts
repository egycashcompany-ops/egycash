import { describe, expect, it } from 'vitest';
import { inTurn } from './in-turn';

describe('steps taken in turn', () => {
  it('runs one at a time, in the order asked, and gives each caller its own answer', async () => {
    const take = inTurn();
    const log: string[] = [];
    const step = (name: string, ms: number) => async () => {
      log.push(`${name} starts`);
      await new Promise((resolve) => setTimeout(resolve, ms));
      log.push(`${name} ends`);
      return name;
    };
    expect(await Promise.all([take(step('a', 15)), take(step('b', 1))])).toEqual(['a', 'b']);
    expect(log).toEqual(['a starts', 'a ends', 'b starts', 'b ends']);
  });

  it('gives an error back to its own caller only, and goes on', async () => {
    const take = inTurn();
    const failed = take(() => Promise.reject(new Error('no')));
    const next = take(() => Promise.resolve('yes'));
    await expect(failed).rejects.toThrow('no');
    expect(await next).toBe('yes');
  });
});
