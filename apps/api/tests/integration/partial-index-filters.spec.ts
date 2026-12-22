// Every index the schemas declare, built the way production builds it, on a real mongod.
//
// THE FAILURE THIS GUARDS WAS VISIBLE ONLY AT BUILD TIME. Two indexes said «every status but one»
// with `$ne` — `hr_training_enrollments.ux_live_employee_session` and
// `security_incidents.ix_incident_open` — and MongoDB refuses `$ne` in a partial filter
// (CannotCreateIndex, 67). Production's index step logged the refusal on every deploy, so neither
// index ever existed there. Development and this suite never saw it: there `autoIndex` builds in
// the background, and a refused build is an event on the model that nobody listens to.
//
// So this builds them as production does — `autoIndex` off, every model the deploy step loads, the
// deploy step's own sync in `apply` — on an EMPTY database, where nothing but a declaration itself
// can refuse a build. A duplicate in somebody's data is the sync's report to make; a declaration
// the server cannot build is a bug, and it fails here.
//
// AND IT PINS WHAT A PARTIAL FILTER MAY SAY, on the server it runs on — the default 7.0, and
// production's major with MONGOMS_VERSION=8.0.4. Measured on 7.0.24 and 8.0.4 (2026-12-13), with
// the same answer on both: equality (null included), `$eq`, `$in` (null included), `$exists: true`,
// `$type`, `$gt`/`$gte`/`$lt`/`$lte`, `$and` and `$or` are built; `$ne`, `$nin`, `$not`,
// `$exists: false`, `$regex` and `$nor` are refused. «Every status but X» is written as `$in` of
// the others.
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectMongo, disconnectMongo } from '../../src/infrastructure/database/mongo';
import { syncDeclaredIndexes } from '../../src/shared/base/index-sync';

let replSet: MongoMemoryReplSet | null = null;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-partial-filters-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

beforeAll(async () => {
  await connectMongo(await resolveMongoUri());
  // As the deploy step runs: nothing builds on its own, so what is on the server afterwards was
  // put there by the sync. Set after connecting (`connectMongo` turns it on outside production)
  // and before the models load, since a model reads it when it initialises.
  mongoose.set('autoIndex', false);
  await import('../../src/sync-indexes.models');
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('what a partial filter may say, on this server', () => {
  const ACCEPTED: [string, Record<string, unknown>][] = [
    ['equality', { status: 'a' }],
    ['$eq', { status: { $eq: 'a' } }],
    ['equality to null', { status: null }],
    ['$in', { status: { $in: ['a', 'b'] } }],
    ['$in with null', { status: { $in: ['a', null] } }],
    ['$in beside an equality', { status: { $in: ['a', 'b'] }, isDeleted: false }],
    ['$exists: true', { status: { $exists: true } }],
    ['$type', { status: { $type: 'string' } }],
    ['$gt', { n: { $gt: 1 } }],
    ['$lte', { n: { $lte: 1 } }],
    ['$and', { $and: [{ status: 'a' }, { isDeleted: false }] }],
    ['$or', { $or: [{ status: 'a' }, { status: 'b' }] }],
  ];
  const REFUSED: [string, Record<string, unknown>][] = [
    ['$ne', { status: { $ne: 'a' } }],
    ['$nin', { status: { $nin: ['a'] } }],
    ['$not', { status: { $not: { $eq: 'a' } } }],
    ['$exists: false', { status: { $exists: false } }],
    ['$regex', { status: { $regex: '^a' } }],
    ['$nor', { $nor: [{ status: 'a' }] }],
  ];

  let probe = 0;
  const build = async (filter: Record<string, unknown>): Promise<unknown> => {
    probe += 1;
    return mongoose.connection.db
      ?.collection(`partial_filter_probe_${String(probe)}`)
      .createIndex({ x: 1 }, { name: 'ix_probe', partialFilterExpression: filter });
  };

  it.each(ACCEPTED)('builds a filter with %s', async (_label, filter) => {
    await expect(build(filter)).resolves.toBe('ix_probe');
  });

  it.each(REFUSED)('refuses a filter with %s', async (_label, filter) => {
    await expect(build(filter)).rejects.toMatchObject({ code: 67 });
  });
});

describe('every declared index builds on an empty database', () => {
  it('is built by the deploy step, and none is refused', async () => {
    const report = await syncDeclaredIndexes('apply');

    expect(report.failed).toEqual([]);
    expect(report.conflicts).toEqual([]);
    expect(report.built.length).toBe(report.missing.length);
    // The two that were refused on every deploy until 2026-12-13.
    expect(report.built).toContain('hr_training_enrollments.ux_live_employee_session');
    expect(report.built).toContain('security_incidents.ix_incident_open');
    // The TOTP re-wrap's index (DB-4), partial on the filter the sweep itself spreads, as built.
    // Imported here, not at the top: the models load after `autoIndex` is off (see `beforeAll`).
    const { UserModel, sealedTotpFilter } = await import('../../src/platform/users/user.model');
    expect(report.built).toContain('users.ix_totp_secret_key');
    const totpKey = (await UserModel.collection.indexes()).find(
      (index) => index.name === 'ix_totp_secret_key',
    );
    expect(totpKey?.key).toEqual({ 'security.totp.secretRef.keyId': 1 });
    expect(totpKey?.partialFilterExpression).toEqual(sealedTotpFilter());
    // And the fuel-card PINs' (DB-6), the same way.
    const { FleetFuelCardModel, sealedPinFilter } =
      await import('../../src/modules/fleet/fuel-cards/fuel-card.model');
    expect(report.built).toContain('fleet_fuel_cards.ix_sealed_pin_key');
    const pinKey = (await FleetFuelCardModel.collection.indexes()).find(
      (index) => index.name === 'ix_sealed_pin_key',
    );
    expect(pinKey?.key).toEqual({ 'passwordRef.keyId': 1 });
    expect(pinKey?.partialFilterExpression).toEqual(sealedPinFilter());

    // And a second run finds every one of them as declared — nothing built differs from its
    // declaration, which is what the deploy step compares on the next deploy.
    const again = await syncDeclaredIndexes('report');
    expect(again.missing).toEqual([]);
    expect(again.drifted).toEqual([]);
    expect(again.alreadyPresent).toBe(again.declared);
  }, 300_000);
});
