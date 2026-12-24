// `tests/support/mongo-memory-ports.ts`: an in-memory MongoDB never listens on a port the system
// could hand to another spec's server between the moment it is picked and the moment it is used.
import net from 'node:net';
import { MongoClient } from 'mongodb';
import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server';
import { afterEach, describe, expect, it } from 'vitest';

const started: { stop: () => Promise<unknown> }[] = [];
const kept = <T extends { stop: () => Promise<unknown> }>(server: T): T => {
  started.push(server);
  return server;
};
const portOf = (uri: string): number => Number(new URL(uri).port);
const outsideTheHandedOut = (port: number): void => {
  expect(port).toBeGreaterThanOrEqual(10_000);
  expect(port).toBeLessThan(32_768);
};

afterEach(async () => {
  await Promise.all(started.splice(0).map((server) => server.stop()));
});

describe('the port of an in-memory MongoDB', () => {
  it('is below the ones the system hands out, for a replica set and a single server', async () => {
    const [set, one] = await Promise.all([
      MongoMemoryReplSet.create({ replSet: { count: 1 } }).then(kept),
      MongoMemoryServer.create().then(kept),
    ]);
    outsideTheHandedOut(portOf(set.getUri()));
    outsideTheHandedOut(one.instanceInfo?.port ?? 0);
  });

  it('is picked without losing what the spec asked of the server', async () => {
    const set = kept(
      await MongoMemoryReplSet.create({
        instanceOpts: [{ args: ['--setParameter', 'ttlMonitorSleepSecs=7'] }],
        replSet: { count: 1, storageEngine: 'wiredTiger' },
      }),
    );
    outsideTheHandedOut(portOf(set.getUri()));
    const client = await MongoClient.connect(set.getUri());
    try {
      const answer = await client.db('admin').command({ getParameter: 1, ttlMonitorSleepSecs: 1 });
      expect(answer['ttlMonitorSleepSecs']).toBe(7);
    } finally {
      await client.close();
    }
  });

  it('gives way when the picked one is already in use: the server still starts', async () => {
    const holder = net.createServer();
    await new Promise<void>((resolve) => holder.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = holder.address() as net.AddressInfo;
      const set = kept(
        await MongoMemoryReplSet.create({ instanceOpts: [{ port }], replSet: { count: 1 } }),
      );
      expect(portOf(set.getUri())).not.toBe(port);
    } finally {
      await new Promise((resolve) => holder.close(resolve));
    }
  });
});
