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
// The dataset is written straight into the collections: a plan depends on how many rows there are,
// not on how they got there. Every code, bank, area and message id is synthetic (the `9999xxxx`
// terminal convention).
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ATM_MACHINE_SORT_FIELDS } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { moduleManifests } from '../../src/modules';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type ScopeSelector } from '../../src/shared/types';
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
  await Promise.all([AtmMachineModel.createIndexes(), AtmMailTicketModel.createIndexes()]);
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
