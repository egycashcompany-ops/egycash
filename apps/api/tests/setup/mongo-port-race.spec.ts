// The start that is tried again, and the real library behind it.
import { createServer, type AddressInfo } from 'node:net';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { describe, expect, it, vi } from 'vitest';
import { startsAgain } from './starts-again';

const taken = (): Error => new Error('Port "39841" already in use');

describe('a start that lost its port', () => {
  it('is tried again, and answers with the server that did start', async () => {
    const start = vi.fn().mockRejectedValueOnce(taken()).mockResolvedValue('up');
    await expect(startsAgain(start, 3)({ replSet: 1 })).resolves.toBe('up');
    expect(start.mock.calls).toEqual([[{ replSet: 1 }], [{ replSet: 1 }]]);
  });

  it('gives up after the last one, and never hides another failure', async () => {
    const never = vi.fn().mockRejectedValue(taken());
    await expect(startsAgain(never, 3)()).rejects.toThrow('already in use');
    expect(never).toHaveBeenCalledTimes(3);
    const broken = vi.fn().mockRejectedValue(new Error('no space left on device'));
    await expect(startsAgain(broken, 3)()).rejects.toThrow('no space');
    expect(broken).toHaveBeenCalledTimes(1);
  });
});

describe('the library', () => {
  it('still words a taken port as the retry reads it, and is the one the specs are given', async () => {
    const holder = createServer();
    await new Promise<void>((resolve) => holder.listen(0, '127.0.0.1', resolve));
    const { port } = holder.address() as AddressInfo;
    const start = vi.spyOn(MongoMemoryServer.prototype, 'start');
    try {
      // `portGeneration: false` keeps it on the port that is held, so every start loses it.
      await expect(
        MongoMemoryServer.create({ instance: { port, portGeneration: false } }),
      ).rejects.toThrow(/already in use/);
      expect(start).toHaveBeenCalledTimes(3);
    } finally {
      start.mockRestore();
      await new Promise((resolve) => holder.close(resolve));
    }
  });
});
