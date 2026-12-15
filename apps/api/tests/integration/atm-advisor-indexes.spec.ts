// The ATM reads Atlas's Performance Advisor named on 2026-12-13, each read back with `explain`
// against a real mongod: the shipped code's own commands, caught on the wire
// (helpers/explain-plan).
//
//   · the mail reader's «have I filed this message?» (`findByProviderMessageId`) — the advisor's
//     largest suggestion. The unique `ux_provider_message` existed all along, but it is partial on
//     `$type: 'string'` and a bare equality does not imply that, so every message of every reading
//     — every minute, and a message left unread is read again each minute — scanned the tickets.
//     The lookup now names the index's condition (`byProviderMessageId`); no index is added;
//   · the reader's «which machine is this mail about» — every branch, by code (`ix_code_active`);
//   · «كل الماكينات» as it opens: a branch's active machines by code, and its total
//     (`ix_branch_active_code`), and the ID picker's code search over the same order.
//
// And the register's two, named on 2026-12-14:
//
//   · «سجل الماكينات» as it opens for a company-wide reader — one page in DEC-21 order and its total
//     (`ix_live_created`), read through the service so a change of the default order breaks this;
//     the register's other reads keep their own indexes beside it;
//   · the nightly key sweep (DEC-33), whose `$ne` the sparse `ix_combination_keyId` could never
//     serve, so it read the whole register every night. It now names the partial
//     `ix_sealed_combination_key`'s condition. The last describe replays the deploy that swaps one
//     for the other: the platform sync builds the new index beside the old, the ATM boot drops the
//     old by name.
//
// The dataset is written straight into the collections: a plan depends on how many rows there are,
// not on how they got there. Every code, bank, area and message id is synthetic (the `9999xxxx`
// terminal convention), and so is every sealed combination's `ref`.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ATM_MACHINE_SORT_FIELDS, ListAtmRegisterEntriesQuerySchema } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { syncDeclaredIndexes } from '../../src/shared/base/index-sync';
import { type AuthContext, type ScopeSelector } from '../../src/shared/types';
import { migrateAtmIndexes } from '../../src/modules/atm/atm-indexes';
import { AtmMachineModel } from '../../src/modules/atm/machines/machine.model';
import { atmMachineRepository } from '../../src/modules/atm/machines/machine.repository';
import {
  allOf,
  machineFilterClauses,
  type AtmMachineFilterQuery,
} from '../../src/modules/atm/machines/machine-filter';
import { AtmMailTicketModel } from '../../src/modules/atm/mail-tickets/mail-ticket.model';
import { atmMailTicketRepository } from '../../src/modules/atm/mail-tickets/mail-ticket.repository';
import { atmMailIngestionService } from '../../src/modules/atm/mail-tickets/mail-ingestion.service';
import { AtmRegisterEntryModel } from '../../src/modules/atm/register/register.model';
import { atmRegisterEntryRepository } from '../../src/modules/atm/register/register.repository';
import { atmRegisterService } from '../../src/modules/atm/register/register.service';
import { registerBankRows } from '../../src/modules/atm/settlements/shared/register-bank';
import { openEntryLocationTexts } from '../../src/modules/atm/map/location.service';
import { commandsOn, explainAggregate, explainFind } from './helpers/explain-plan';

let replSet: MongoMemoryReplSet | null = null;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-atm-advisor-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

/** Enough rows that reading all of them is a plan the server would really weigh. */
const MACHINES = 1_800;
const TICKETS = 3_000;
const BRANCHES = Array.from({ length: 6 }, () => new Types.ObjectId());
const USER = new Types.ObjectId();
const PAGE = 25;

const code = (i: number): string => String(99_990_000 + i);
/** Every fifth machine is archived; every thirty-seventh deleted. */
const activeAt = (i: number): boolean => i % 5 !== 0;
const deletedAt = (i: number): boolean => i % 37 === 0;

const base = (i: number) => ({
  schemaVersion: 1,
  deletedAt: null,
  deletedBy: null,
  createdBy: null,
  updatedBy: null,
  createdAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000),
  updatedAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000),
  __v: 0,
});

const branchScope = (branchId: Types.ObjectId): ScopeSelector => ({
  scope: 'branch',
  userId: String(USER),
  branchId: String(branchId),
  departmentId: null,
  sectionId: null,
});

/** The register's size in production (about 3,500 imported rows, atm-efficiency-register.md). */
const ENTRIES = 3_500;
/** Above the machines' `99990000..99991799`, so no register code is a machine's. */
const entryCode = (i: number): string => String(99_992_000 + i);
const ENTRY_MACHINES = Array.from({ length: ENTRIES }, () => new Types.ObjectId());
const ENTRY_BANKS = ['NBE', 'BM', 'CIB', 'HDB'] as const;
/** Every fifth entry has ended; every fiftieth is deleted. */
const entryOpenAt = (i: number): boolean => i % 5 !== 0;
const entryDeletedAt = (i: number): boolean => i % 50 === 0;
/**
 * Seven entries in ten hold a sealed combination. One in twenty is still on the old key, and seven
 * were sealed with no key id at all — a null one, or none — which a `$ne` matches too.
 */
const sealedAt = (i: number): boolean => i % 10 < 7;
const OLD_KEY = 'syn-key-old';
const CURRENT_KEY = 'syn-key-current';
const combinationAt = (i: number): Record<string, unknown> | null => {
  if (!sealedAt(i)) return null;
  if (i % 1_000 === 1) return { provider: 'platformCrypto', keyId: null, ref: { syn: i } };
  if (i % 1_000 === 501) return { provider: 'platformCrypto', ref: { syn: i } };
  return {
    provider: 'platformCrypto',
    keyId: i % 20 === 0 ? OLD_KEY : CURRENT_KEY,
    ref: { syn: i },
  };
};
/** The entries the sweep must move, deleted ones included (DEC-33), by their synthetic `ref`. */
const STALE = Array.from({ length: ENTRIES }, (_unused, i) => i).filter((i) => {
  const combination = combinationAt(i);
  return combination !== null && combination['keyId'] !== CURRENT_KEY;
});

/** «سجل الماكينات» for a company-wide reader: no branch, no active branch chosen. */
const ORG_CTX: AuthContext = {
  userId: String(USER),
  sessionId: 'syn',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: { 'atmRegister.view': 'organization' },
  permissionVersion: 1,
  isPrivileged: false,
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });

  await AtmMachineModel.collection.insertMany(
    Array.from({ length: MACHINES }, (_unused, i) => ({
      ...base(i),
      branchId: BRANCHES[i % BRANCHES.length],
      bankName: `SYN BANK ${String(i % 4)}`,
      machineCode: code(i),
      name: `SYN ATM ${String(i)}`,
      zone: '',
      area: `SYN AREA ${String(i % 12)}`,
      isActive: activeAt(i),
      isDeleted: deletedAt(i),
    })) as never[],
  );
  await AtmMailTicketModel.collection.insertMany(
    Array.from({ length: TICKETS }, (_unused, i) => ({
      ...base(i),
      branchId: BRANCHES[i % BRANCHES.length],
      machineId: null,
      machineCode: code(i % MACHINES),
      bankName: 'SYN BANK 0',
      machineName: `SYN ATM ${String(i % MACHINES)}`,
      area: 'SYN AREA 0',
      receivedAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000),
      status: 'accepted',
      issueText: 'SYN issue',
      senderEmail: 'bank-alerts@example.com',
      foundInMaster: true,
      duplicationAtIngest: false,
      actionById: null,
      actionByName: null,
      actionAt: null,
      // A quarter predate the idempotency key (the legacy import's rows), as production holds.
      providerMessageId: i % 4 === 0 ? null : `syn-msg-${String(i)}`,
      isDeleted: i % 50 === 0,
    })) as never[],
  );
  await AtmRegisterEntryModel.collection.insertMany(
    Array.from({ length: ENTRIES }, (_unused, i) => ({
      ...base(i),
      branchId: BRANCHES[i % BRANCHES.length],
      area: `SYN AREA ${String(i % 12)}`,
      bankCode: ENTRY_BANKS[i % ENTRY_BANKS.length],
      opsBankLabel: null,
      // Unique, so `ux_open_period_per_code` never refuses one.
      machineCode: entryCode(i),
      machineId: ENTRY_MACHINES[i],
      name: `SYN ATM ${String(i)}`,
      keys: {},
      cassettes: {},
      safeCombination: combinationAt(i),
      status: entryOpenAt(i) ? 'open' : 'ended',
      openPeriodExempt: false,
      source: 'import',
      dataIncomplete: false,
      importRunId: null,
      importRow: null,
      importIssues: [],
      legacyMarks: null,
      isDeleted: entryDeletedAt(i),
    })) as never[],
  );
  await Promise.all([
    AtmMachineModel.createIndexes(),
    AtmMailTicketModel.createIndexes(),
    AtmRegisterEntryModel.createIndexes(),
  ]);
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('the mail reader', () => {
  it('asks «have I filed this message?» through ux_provider_message — filed or not', async () => {
    const sent = await commandsOn('atm_mail_tickets', async () => {
      expect(await atmMailTicketRepository.findByProviderMessageId('syn-msg-1')).not.toBeNull();
      // The common case every minute: a message the reader has never filed.
      expect(await atmMailTicketRepository.findByProviderMessageId('syn-msg-never')).toBeNull();
    });
    const finds = sent.filter((c) => c.commandName === 'find');
    expect(finds).toHaveLength(2);
    for (const find of finds) {
      const plan = await explainFind(AtmMailTicketModel.collection, find);
      expect(plan.indexes, plan.text).toEqual(['ux_provider_message']);
      expect(plan.stages, plan.text).not.toContain('COLLSCAN');
      expect(plan.keysExamined, plan.text).toBeLessThanOrEqual(1);
      expect(plan.docsExamined, plan.text).toBeLessThanOrEqual(1);
    }
  });

  it('finds the machine a mail names, in every branch, through ix_code_active', async () => {
    const i = 7;
    expect(activeAt(i) && !deletedAt(i)).toBe(true);
    const sent = await commandsOn('atm_machines', async () => {
      const outcome = await atmMailIngestionService.ingest({
        providerMessageId: 'syn-msg-advisor-new',
        receivedAt: new Date(),
        senderEmail: 'bank-alerts@example.com',
        subject: '',
        bodyText: `Managed client:BM${code(i)} Status code Description : SYN cash out`,
      });
      expect(outcome.outcome).toBe('created');
      expect(outcome.branchId).toBe(String(BRANCHES[i % BRANCHES.length]));
    });
    const lookups = sent.filter(
      (c) =>
        c.commandName === 'find' && JSON.stringify(c.command['filter']).includes('"machineCode"'),
    );
    expect(lookups).toHaveLength(1);
    const plan = await explainFind(AtmMachineModel.collection, lookups[0]!);
    expect(plan.indexes, plan.text).toEqual(['ix_code_active']);
    expect(plan.returned, plan.text).toBe(1);
    expect(plan.docsExamined, plan.text).toBe(1);
    expect(plan.keysExamined, plan.text).toBeLessThanOrEqual(2);
  });
});

describe('«كل الماكينات»', () => {
  const branch = BRANCHES[0] as Types.ObjectId;
  const activeInBranch = Array.from({ length: MACHINES }, (_unused, i) => i).filter(
    (i) => i % BRANCHES.length === 0 && activeAt(i) && !deletedAt(i),
  ).length;

  const listed = (query: AtmMachineFilterQuery, pageSize: number) =>
    commandsOn('atm_machines', async () => {
      const page = await atmMachineRepository.list({
        filter: allOf(machineFilterClauses(query, {})),
        page: 1,
        pageSize,
        sortBy: 'machineCode',
        sortDir: 'asc',
        sortableFields: [...ATM_MACHINE_SORT_FIELDS, 'createdAt'],
        scope: branchScope(branch),
      });
      return page;
    });

  it('opens on one page of the branch’s active machines by code, read in that order', async () => {
    const sent = await listed({ isActive: true } as AtmMachineFilterQuery, PAGE);
    const find = sent.find((c) => c.commandName === 'find');
    expect(find).toBeDefined();
    const plan = await explainFind(AtmMachineModel.collection, find!);
    expect(plan.indexes, plan.text).toEqual(['ix_branch_active_code']);
    expect(plan.sortsInMemory, plan.text).toBe(false);
    expect(plan.returned, plan.text).toBe(PAGE);
    expect(plan.docsExamined, plan.text).toBe(PAGE);
  });

  it('counts the whole list without fetching a machine', async () => {
    const sent = await listed({ isActive: true } as AtmMachineFilterQuery, PAGE);
    const count = sent.find((c) => c.commandName === 'aggregate');
    expect(count).toBeDefined();
    const plan = await explainAggregate(AtmMachineModel.collection, count!);
    expect(plan.indexes, plan.text).toEqual(['ix_branch_active_code']);
    expect(plan.docsExamined, plan.text).toBe(0);
    expect(plan.keysExamined, plan.text).toBeLessThanOrEqual(activeInBranch + 1);
  });

  it('serves the ID picker’s code search from the same order, fetching only what it shows', async () => {
    const sent = await listed({ isActive: true, code: '999900' } as AtmMachineFilterQuery, 50);
    const find = sent.find((c) => c.commandName === 'find');
    expect(find).toBeDefined();
    const plan = await explainFind(AtmMachineModel.collection, find!);
    expect(plan.indexes, plan.text).toEqual(['ix_branch_active_code']);
    expect(plan.sortsInMemory, plan.text).toBe(false);
    expect(plan.docsExamined, plan.text).toBe(plan.returned);
  });
});

describe('the register’s key sweep (advisor 10)', () => {
  const sweep = async (limit = 200) => {
    let rows: Awaited<ReturnType<typeof atmRegisterEntryRepository.listCombinationsNotOnKey>> = [];
    const sent = await commandsOn('atm_register_entries', async () => {
      rows = await atmRegisterEntryRepository.listCombinationsNotOnKey(CURRENT_KEY, limit);
    });
    const finds = sent.filter((c) => c.commandName === 'find');
    expect(finds).toHaveLength(1);
    return { rows, plan: await explainFind(AtmRegisterEntryModel.collection, finds[0]!) };
  };

  it('reads only the combinations it moves — deleted ones and key-less ones included', async () => {
    expect(STALE.length).toBeLessThan(200);
    expect(STALE.some(entryDeletedAt)).toBe(true);
    const { rows, plan } = await sweep();
    const moved = rows
      .map((row) => (row.safeCombination?.ref as { syn: number } | undefined)?.syn)
      .sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(moved).toEqual(STALE);
    expect(plan.indexes, plan.text).toEqual(['ix_sealed_combination_key']);
    expect(plan.stages, plan.text).not.toContain('COLLSCAN');
    expect(plan.docsExamined, plan.text).toBe(plan.returned);
    // A `$ne` is two ranges, either side of the current key.
    expect(plan.keysExamined, plan.text).toBeLessThanOrEqual(plan.returned + 2);
  });

  it('with every combination on the current key, it reads one key and no entry', async () => {
    const staleIds = (
      await AtmRegisterEntryModel.collection
        .find(
          { safeCombination: { $type: 'object' }, 'safeCombination.keyId': { $ne: CURRENT_KEY } },
          { projection: { _id: 1, 'safeCombination.keyId': 1 } },
        )
        .toArray()
    ).map((row) => ({
      _id: row._id,
      keyId: (row['safeCombination'] as { keyId?: string | null }).keyId,
    }));
    expect(staleIds).toHaveLength(STALE.length);
    try {
      await AtmRegisterEntryModel.collection.updateMany(
        { _id: { $in: staleIds.map((row) => row._id) } },
        { $set: { 'safeCombination.keyId': CURRENT_KEY } },
      );
      const { rows, plan } = await sweep();
      expect(rows).toEqual([]);
      expect(plan.indexes, plan.text).toEqual(['ix_sealed_combination_key']);
      expect(plan.returned, plan.text).toBe(0);
      expect(plan.docsExamined, plan.text).toBe(0);
      expect(plan.keysExamined, plan.text).toBeLessThanOrEqual(1);
    } finally {
      for (const row of staleIds) {
        await AtmRegisterEntryModel.collection.updateOne(
          { _id: row._id },
          row.keyId === undefined
            ? { $unset: { 'safeCombination.keyId': '' } }
            : { $set: { 'safeCombination.keyId': row.keyId } },
        );
      }
    }
    expect((await sweep()).rows).toHaveLength(STALE.length);
  });
});

describe('«سجل الماكينات» as it opens (advisor 12)', () => {
  const listed = (query: Record<string, unknown>) =>
    commandsOn('atm_register_entries', () =>
      atmRegisterService.list(ListAtmRegisterEntriesQuerySchema.parse(query), ORG_CTX),
    );
  const live = Array.from({ length: ENTRIES }, (_unused, i) => i).filter(
    (i) => !entryDeletedAt(i),
  ).length;

  it('reads one page in DEC-21 order through ix_live_created, with no sort in memory', async () => {
    const sent = await listed({});
    const find = sent.find((c) => c.commandName === 'find');
    expect(find).toBeDefined();
    // The service's own default (DEC-21), as sent: oldest row first, `_id` closing it.
    const sort = find!.command['sort'] as Map<string, number> | Record<string, number>;
    expect(sort instanceof Map ? [...sort] : Object.entries(sort)).toEqual([
      ['createdAt', 1],
      ['_id', 1],
    ]);
    const plan = await explainFind(AtmRegisterEntryModel.collection, find!);
    expect(plan.indexes, plan.text).toEqual(['ix_live_created']);
    expect(plan.sortsInMemory, plan.text).toBe(false);
    expect(plan.returned, plan.text).toBe(PAGE);
    expect(plan.docsExamined, plan.text).toBe(PAGE);
  });

  it('a later page fetches only the rows it shows', async () => {
    const sent = await listed({ page: '3' });
    const find = sent.find((c) => c.commandName === 'find');
    expect(find).toBeDefined();
    const plan = await explainFind(AtmRegisterEntryModel.collection, find!);
    expect(plan.indexes, plan.text).toEqual(['ix_live_created']);
    expect(plan.sortsInMemory, plan.text).toBe(false);
    expect(plan.docsExamined, plan.text).toBe(PAGE);
    expect(plan.keysExamined, plan.text).toBeLessThanOrEqual(3 * PAGE);
  });

  it('counts the list from the keys, without fetching an entry', async () => {
    const sent = await listed({});
    const count = sent.find((c) => c.commandName === 'aggregate');
    expect(count).toBeDefined();
    const plan = await explainAggregate(AtmRegisterEntryModel.collection, count!);
    expect(plan.indexes, plan.text).toEqual(['ix_live_created']);
    expect(plan.docsExamined, plan.text).toBe(0);
    expect(plan.keysExamined, plan.text).toBeLessThanOrEqual(live + 1);
  });

  it('leaves the register’s other reads on their own indexes', async () => {
    const branch = BRANCHES[0] as Types.ObjectId;
    const bankRows = await commandsOn('atm_register_entries', async () => {
      expect(await registerBankRows({ branchId: branch, bankCode: 'NBE' })).not.toHaveLength(0);
    });
    const bankPlan = await explainFind(
      AtmRegisterEntryModel.collection,
      bankRows.find((c) => c.commandName === 'find')!,
    );
    expect(bankPlan.indexes, bankPlan.text).toEqual(['ix_branch_status_bank']);

    const located = await commandsOn('atm_register_entries', async () => {
      expect(await openEntryLocationTexts(ENTRY_MACHINES.slice(0, 30))).not.toHaveLength(0);
    });
    const locatedPlan = await explainFind(
      AtmRegisterEntryModel.collection,
      located.find((c) => c.commandName === 'find')!,
    );
    expect(locatedPlan.indexes, locatedPlan.text).toEqual(['ix_machine_status']);

    const i = 1;
    expect(entryOpenAt(i) && !entryDeletedAt(i)).toBe(true);
    const byCode = await commandsOn('atm_register_entries', async () => {
      expect(await atmRegisterEntryRepository.findOpenByCode(entryCode(i))).toHaveLength(1);
    });
    const byCodePlan = await explainFind(
      AtmRegisterEntryModel.collection,
      byCode.find((c) => c.commandName === 'find')!,
    );
    expect(byCodePlan.indexes, byCodePlan.text).toEqual(['ix_code_status']);
  });
});

// LAST in this file: it changes the register's indexes under the describes above. `bootPlatform`
// builds every declared index (autoIndex outside production, then the ATM boot step), so the
// database a deploy meets — the sparse index and not the partial one — is made here first.
describe('the deploy replaces ix_combination_keyId', () => {
  const names = async (): Promise<string[]> =>
    (await AtmRegisterEntryModel.collection.listIndexes().toArray()).map((index) =>
      String(index.name),
    );
  const atPreviousRelease = async (): Promise<void> => {
    if ((await names()).includes('ix_sealed_combination_key')) {
      await AtmRegisterEntryModel.collection.dropIndex('ix_sealed_combination_key');
    }
    await AtmRegisterEntryModel.collection.createIndex(
      { 'safeCombination.keyId': 1 },
      { name: 'ix_combination_keyId', sparse: true },
    );
  };

  it('the pre-deploy sync builds the new index beside the old; the boot then drops the old', async () => {
    await atPreviousRelease();
    expect(await names()).toEqual(expect.arrayContaining(['ix_combination_keyId']));
    expect(await names()).not.toContain('ix_sealed_combination_key');

    // Partial and sparse tell the two apart, so the old one is not taken for a twin.
    const synced = await syncDeclaredIndexes('apply', [AtmRegisterEntryModel as never]);
    expect(synced.built).toEqual(['atm_register_entries.ix_sealed_combination_key']);
    expect(synced.conflicts).toEqual([]);
    expect(synced.drifted).toEqual([]);
    expect(synced.failed).toEqual([]);
    expect(await names()).toEqual(
      expect.arrayContaining(['ix_combination_keyId', 'ix_sealed_combination_key']),
    );

    const migrated = await migrateAtmIndexes();
    expect(migrated.dropped).toEqual([
      { collection: 'atm_register_entries', index: 'ix_combination_keyId' },
    ]);
    expect(migrated.failed).toEqual([]);
    expect(await names()).not.toContain('ix_combination_keyId');
    expect(await names()).toEqual(
      expect.arrayContaining(['ix_sealed_combination_key', 'ix_live_created']),
    );

    // Idempotent: nothing left to drop, and the retired name is never built again.
    expect((await migrateAtmIndexes()).dropped).toEqual([]);
    expect(await names()).not.toContain('ix_combination_keyId');
    // The sweep reads through the new one at once.
    const sent = await commandsOn('atm_register_entries', () =>
      atmRegisterEntryRepository.listCombinationsNotOnKey(CURRENT_KEY, 200),
    );
    const plan = await explainFind(AtmRegisterEntryModel.collection, sent[0]!);
    expect(plan.indexes, plan.text).toEqual(['ix_sealed_combination_key']);
  });

  // The api and the worker boot together and both see the old index: the later drop answers
  // IndexNotFound (27). That is the index gone, not a failure.
  it('takes a drop that another booting process made first as done, not as a failure', async () => {
    await atPreviousRelease();
    const collection = AtmRegisterEntryModel.collection;
    const drop = collection.dropIndex.bind(collection);
    const raced = vi.spyOn(collection, 'dropIndex').mockImplementationOnce(async (name) => {
      await drop(name as string); // the other process
      return drop(name as string); // this one, a moment later
    });
    try {
      const migrated = await migrateAtmIndexes();
      expect(raced).toHaveBeenCalledWith('ix_combination_keyId');
      expect(migrated.failed).toEqual([]);
      expect(migrated.dropped).toEqual([]);
      expect(migrated.built).toBe(1); // the new index, which the previous release lacked
      expect(await names()).not.toContain('ix_combination_keyId');
      expect(await names()).toContain('ix_sealed_combination_key');
    } finally {
      raced.mockRestore();
    }
  });
});
