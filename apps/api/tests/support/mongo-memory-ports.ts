// Where an in-memory MongoDB listens, for every spec that starts one.
//
// Left to itself, mongodb-memory-server asks the system for any free port, lets go of it, and starts
// mongod on it a moment later. supertest asks the system the same way, for a server of its own on
// every request, so a spec running beside this one sometimes got that very port in that moment:
// mongod stopped with «Port "39841" already in use» and the whole file failed. On `main` that held
// back a deployment (2026-12-24).
//
// Here the port is picked below the ones the system hands out, so nobody is given it. A picked port
// that is in use is still seen and passed over by the library, as before.
//
// Loaded by `vitest.config.ts`. A spec that never imports the library pays nothing for it: the
// factory below runs on the first import.
import { randomInt } from 'node:crypto';
import { vi } from 'vitest';

/** From 10000 up to the first port Linux hands out (macOS and Windows start at 49152). */
const LOWEST = 10_000;
const FIRST_HANDED_OUT = 32_768;

const pickPort = (): number => randomInt(LOWEST, FIRST_HANDED_OUT);

vi.mock(import('mongodb-memory-server'), async (importOriginal) => {
  const real = await importOriginal();
  type ServerOpts = Parameters<typeof real.MongoMemoryServer.create>[0];
  type ReplSetOpts = Parameters<typeof real.MongoMemoryReplSet.create>[0];
  return {
    ...real,
    MongoMemoryServer: class extends real.MongoMemoryServer {
      static override create(opts: ServerOpts = {}) {
        return super.create({ ...opts, instance: { port: pickPort(), ...opts.instance } });
      }
    },
    MongoMemoryReplSet: class extends real.MongoMemoryReplSet {
      static override create(opts: ReplSetOpts = {}) {
        const asked = opts.instanceOpts ?? [];
        const members = Math.max(opts.replSet?.count ?? 1, asked.length);
        const instanceOpts = Array.from({ length: members }, (_, i) => ({
          port: pickPort(),
          ...asked[i],
        }));
        return super.create({ ...opts, instanceOpts });
      }
    },
  };
});
