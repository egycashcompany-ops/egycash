// One MongoDB driver in the whole tree, the one mongoose uses (GHSA-qmhq-mh7j-xr7c,
// GHSA-77w5-j825-v4qm). The test tool counts: mongodb-memory-server-core 10.x asked for
// `mongodb ^6.9.0`, and its own 6.x copy kept both advisories in a full `npm audit` (dev
// included) after the API had moved to driver 7. Since 12.x it asks for driver 7 itself, so the
// two share one copy with no override; this fails when a release of either splits them again.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

type LockEntry = { readonly version?: string };
type Lockfile = { readonly packages: Readonly<Record<string, LockEntry>> };

const lockfile = JSON.parse(
  readFileSync(new URL('../../../../../package-lock.json', import.meta.url), 'utf8'),
) as Lockfile;

/** Every version of `name` the lockfile installs, wherever it is placed. */
const lockedVersions = (name: string): readonly string[] =>
  [
    ...new Set(
      Object.entries(lockfile.packages)
        .filter(([path]) => path.endsWith(`node_modules/${name}`))
        .map(([, entry]) => entry.version ?? ''),
    ),
  ].sort();

const requireHere = createRequire(import.meta.url);

/** The version of the `mongodb` package that the module at `from` loads. */
const driverLoadedBy = (from: string): string =>
  (createRequire(from)('mongodb/package.json') as { version: string }).version;

const mongooseDriver = driverLoadedBy(requireHere.resolve('mongoose'));

describe('the MongoDB driver in the dependency tree', () => {
  it('mongoose is on driver 7', () => {
    expect(mongooseDriver).toMatch(/^7\./);
  });

  it('the lockfile installs one mongodb, the one mongoose uses, dev tools included', () => {
    expect(lockedVersions('mongodb')).toEqual([mongooseDriver]);
  });

  it('the lockfile installs one bson, the driver 7 one, with no 6.x copy left', () => {
    const bson = lockedVersions('bson');
    expect(bson).toHaveLength(1);
    expect(bson[0]).toMatch(/^7\./);
  });

  it('mongodb-memory-server-core loads the same driver as mongoose', () => {
    const fromServer = createRequire(requireHere.resolve('mongodb-memory-server'));
    expect(driverLoadedBy(fromServer.resolve('mongodb-memory-server-core'))).toBe(mongooseDriver);
  });
});
