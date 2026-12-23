// A Redis for the specs that need a real one. Everything else in the suite runs without Redis (the
// cache is in memory and jobs run inline under test); what a job queue keeps in Redis can only be
// checked there.
//
// `QUEUE_TEST_REDIS_URL` when it is set (CI's service container), otherwise a `redis-server` from
// PATH, started for the spec and stopped after it. Never `REDIS_URL`: that is a developer's own
// Redis, and a spec empties the database it is given.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Redis } from 'ioredis';

export interface TestRedis {
  url: string;
  stop: () => Promise<void>;
}

const HOW_TO_GET_ONE =
  'This spec needs a real Redis. Either install redis-server so that it is on PATH ' +
  '(apt-get install redis-server, brew install redis), or set QUEUE_TEST_REDIS_URL to an EMPTY ' +
  'database of a running one, e.g. docker compose up -d redis and ' +
  'QUEUE_TEST_REDIS_URL=redis://localhost:6379/15.';

const START_DEADLINE_MS = 10_000;

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer().once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

const ownServer = async (tries = 3): Promise<TestRedis> => {
  const port = await freePort();
  const dir = await mkdtemp(path.join(tmpdir(), 'ecms-test-redis-'));
  const server = spawn(
    'redis-server',
    // No persistence, and reachable from this machine alone.
    ['--port', `${port}`, '--bind', '127.0.0.1', '--dir', dir, '--save', '', '--appendonly', 'no'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const kill = (): void => void server.kill();
  process.once('exit', kill);
  // Emitted for a server that never started as well.
  const closed = new Promise<void>((resolve) => {
    server.once('close', () => resolve());
  });
  const stop = async (): Promise<void> => {
    process.off('exit', kill);
    kill();
    await closed;
    await rm(dir, { recursive: true, force: true });
  };

  let output = '';
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`redis-server did not start in time.\n${output}`)),
        START_DEADLINE_MS,
      );
      const read = (chunk: Buffer): void => {
        output += chunk.toString();
        if (!output.includes('Ready to accept connections')) return;
        clearTimeout(timer);
        resolve();
      };
      server.stdout.on('data', read);
      server.stderr.on('data', read);
      // Not on PATH, or not runnable.
      server.once('error', (cause) => {
        clearTimeout(timer);
        reject(new Error(HOW_TO_GET_ONE, { cause }));
      });
      server.once('close', () => {
        clearTimeout(timer);
        reject(new Error(`redis-server stopped at its start.\n${output}`));
      });
    });
  } catch (error) {
    await stop();
    // Another process took the port between the probe and the start.
    if (tries > 1 && output.includes('Address already in use')) return ownServer(tries - 1);
    throw error;
  }
  return { url: `redis://127.0.0.1:${port}`, stop };
};

/** The Redis at `url`, once it is known to hold nothing the spec would wipe. */
const givenServer = async (url: string): Promise<TestRedis> => {
  const client = new Redis(url, { lazyConnect: true, retryStrategy: () => null });
  // The refusal is thrown below; without a listener ioredis prints it as well.
  client.on('error', () => undefined);
  try {
    await client.connect();
    const keys = await client.dbsize();
    if (keys > 0) {
      throw new Error(
        `the database holds ${keys} keys, and this spec would empty it. Point the variable at an ` +
          'empty one, or empty it yourself if an interrupted run left them.',
      );
    }
  } catch (cause) {
    throw new Error(`QUEUE_TEST_REDIS_URL cannot be used: ${String(cause)}\n${HOW_TO_GET_ONE}`, {
      cause,
    });
  } finally {
    client.disconnect();
  }
  return { url, stop: async () => undefined };
};

/** An empty Redis of the caller's own. Fails, and says how to get one, when there is none. */
export const startTestRedis = (): Promise<TestRedis> => {
  const given = process.env.QUEUE_TEST_REDIS_URL;
  return given === undefined || given === '' ? ownServer() : givenServer(given);
};
