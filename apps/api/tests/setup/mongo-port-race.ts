// An in-memory MongoDB that lost its port starts again on another.
//
// The library asks the system for a free port, lets it go, and only then starts `mongod` on it. Specs
// run in several processes, each opening its own connections all the while, and one of those can be
// given the port in between: «Port "39841" already in use», and a whole spec file fails before its
// first test. On 2026-12-23 that turned `main` red and held a release back.
//
// Only that failure is tried again, and with a new port each time. Any other is the spec's to report.
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { MONGO_STARTS, startsAgain } from './starts-again';

// Loading the library is not free, and few specs under `src/` start a server.
const spec = expect.getState().testPath ?? '';
const usesMongo =
  /[\\/]tests[\\/]/.test(spec) ||
  (spec !== '' && readFileSync(spec, 'utf8').includes('mongodb-memory-server'));

if (usesMongo) {
  const { MongoMemoryReplSet, MongoMemoryServer } = await import('mongodb-memory-server');
  MongoMemoryReplSet.create = startsAgain(
    MongoMemoryReplSet.create.bind(MongoMemoryReplSet),
    MONGO_STARTS,
  );
  MongoMemoryServer.create = startsAgain(
    MongoMemoryServer.create.bind(MongoMemoryServer),
    MONGO_STARTS,
  );
}
