// What the suites of the stock issues share (P6 plan §12.2): who gives goods out of a store, in the world of
// the material requests that they answer; a request brought to where an issue of it begins; an issue written
// and posted by the module's own routes; and what is held after every case of a posting.
// `administration-stock-issues.spec.ts` has the draft and what it does to its request,
// `administration-stock-issue-reads.spec.ts` the register, what is left to issue, the issues of one request
// and the recipient's box (P6.3), `administration-stock-issue-postings.spec.ts` and `-races.spec.ts` its posting
// (P6.5a), and `administration-stock-issue-papers.spec.ts` and `administration-issue-signed-copies.spec.ts` its
// paper and the copy of it that was signed (P6.6).
import { Types } from 'mongoose';
import { expect } from 'vitest';
import type {
  AdministrationIssuableLinesDto,
  AdministrationItemDto,
  AdministrationRequestStockIssueDto,
  AdministrationStockIssueDetailDto,
} from '@ecms/contracts';
import { AuditLogModel } from '../../../src/platform/audit/audit.model';
import { FileModel } from '../../../src/platform/files/file.model';
import { AdministrationMaterialRequestModel } from '../../../src/modules/administration/warehouses/material-requests/material-request.model';
import { AdministrationStockIssueModel } from '../../../src/modules/administration/warehouses/stock-issues/stock-issue.model';
import { administrationApi, stockBooks } from './administration-fixtures';
import {
  movementsOf,
  numbersGiven as numbersGivenBy,
  numbersHeld,
  onDay,
  onHand,
  printsTold,
} from './goods-receipt-world';
import {
  approved,
  bootDecisions,
  draft as draftRequest,
  line,
  plantNumbered,
  record as requestRecord,
  stored as requestStored,
  trail as requestTrail,
  type DecisionWorld,
  type Detail as MaterialRequest,
} from './material-request-world';
import { toldBy } from './order-closing-world';
import {
  answered,
  as,
  heldAfterEach,
  holding,
  item,
  paperRoutes,
  person,
  store,
  type Answer,
  type Lines,
  type Person,
} from './stock-adjustment-world';

export const VIEW = 'administrationStockIssue.view';
export const CREATE = 'administrationStockIssue.create';

export type Issue = AdministrationStockIssueDetailDto;
/** What an act needs of the issue as its caller last read it. */
export type Read = Pick<Issue, 'id' | 'version'>;
export type { MaterialRequest };

export interface IssueWorld extends DecisionWorld {
  /** Two who keep A's stores, one of B's, and one for the whole company. */
  giver: Person;
  second: Person;
  elsewhere: Person;
  company: Person;
  /** Keeps A's stores and may open no issue, and whoever opens the company's and writes none. */
  blind: Person;
  auditor: Person;
  /** Both keys over their department alone. */
  unit: Person;
}
let here: IssueWorld;

// ── The request that an issue answers ───────────────────────────────────────

/** Of A, past its whole chain: what its asker asked for, each of an item of its own. */
export const askedFor = async (
  quantities: readonly number[] = [5],
  over: Record<string, unknown> = {},
): Promise<MaterialRequest> => {
  const lines: Lines = [];
  for (const qty of quantities) lines.push(line(await item(), qty));
  return approved(await draftRequest(await store(), lines, here.asker, over));
};
/** Of B, whose chain no case here is about: it is written there, and approved past the routes. */
export const askedInB = async (qty = 5): Promise<MaterialRequest> => {
  const shelf = await store({ branchId: here.world.branchBId });
  const drafted = await draftRequest(shelf, [line(await item(), qty)], here.away);
  await plantNumbered(drafted, { status: 'approved', approvedAt: new Date() });
  return requestRecord(drafted, here.away);
};

/** The item that the request's line at `place` asks for, as the catalog has it. */
export const itemOf = async (
  { lines }: Pick<MaterialRequest, 'lines'>,
  place = 0,
): Promise<AdministrationItemDto> =>
  answered<AdministrationItemDto>(
    await administrationApi(here.world.app, here.world.adminToken).get(
      `/items/${lines[place]?.itemId ?? ''}`,
    ),
  );

/** So many of the item that stands at `place` brought into its store, of no document on file. */
export const heldFor = async (
  of: Pick<MaterialRequest, 'lines' | 'warehouse'>,
  place: number,
  qty: number,
): Promise<void> => {
  const { itemId = '', itemCode = '', unitId = '' } = of.lines[place] ?? {};
  await holding({ id: of.warehouse.warehouseId }, { id: itemId, code: itemCode, unitId }, qty);
};
/** What the store holds of the item at `place`. */
export const onHandFor = (
  of: Pick<MaterialRequest, 'lines' | 'warehouse'>,
  place: number,
): Promise<number> =>
  onHand({ id: of.warehouse.warehouseId }, { id: of.lines[place]?.itemId ?? '' });

// ── The issue ───────────────────────────────────────────────────────────────

export const BASE = '/stock-issues';
export const at = ({ id }: { id: string }): string => `${BASE}/${id}`;

/** Some of the request's line that stands at `place`. */
export const some = (
  of: Pick<MaterialRequest, 'lines'>,
  place: number,
  qty: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({ mrLineId: of.lines[place]?.lineId, qty, ...over });

export const write = (
  who: Person,
  of: { id: string },
  lines: Lines = [],
  over: Record<string, unknown> = {},
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).post(BASE, {
    materialRequestId: of.id,
    recipientEmployeeId: here.asker.employeeId,
    lines,
    ...over,
  });
export const begun = async (
  of: { id: string },
  lines: Lines = [],
  who: Person = here.giver,
  over: Record<string, unknown> = {},
): Promise<Issue> => answered<Issue>(await write(who, of, lines, over), 201);
export const record = async (
  doc: { id: string },
  who: Person = here.giver,
  activeBranchId?: string,
): Promise<Issue> => answered<Issue>(await as(who, activeBranchId).get(at(doc)));
export const edit = (
  who: Person,
  doc: Read,
  body: Record<string, unknown>,
  activeBranchId?: string,
): Promise<Answer> => as(who, activeBranchId).patch(at(doc), { version: doc.version, ...body });
export const letGo = (who: Person, doc: Read, activeBranchId?: string): Promise<Answer> =>
  as(who, activeBranchId).post(`${at(doc)}/cancel`, { version: doc.version });
export const post = (who: Person, doc: Read, activeBranchId?: string): Promise<Answer> =>
  as(who, activeBranchId).post(`${at(doc)}/post`, { version: doc.version });
/** A draft posted by whoever keeps its store; on `day`, by the server's own clock, where a case names one. */
export const posted = (doc: Read, day?: Date, who: Person = here.giver): Promise<Issue> =>
  onDay(day, async () => answered<Issue>(await post(who, doc)));
/** How many numbers the issues were ever given, whatever their years. */
export const numbersGiven = (): Promise<number> => numbersGivenBy('stockIssue');

/** Its paper, and the copy of it that whoever took the goods signed. */
export const { copyAt, fileCopy, print, withdrawCopy } = paperRoutes(at);
/** What the platform keeps of an issue's files: its signed copies, one withdrawn among them. */
export const filesOf = ({ id }: { id: string }) =>
  FileModel.find({ 'entityRef.entityType': 'stockIssue', 'entityRef.entityId': id })
    .sort({ _id: 1 })
    .lean()
    .exec();

export const askIssuable = (
  who: Person,
  of: { id: string },
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).get(`${BASE}/issuable-lines?materialRequestId=${of.id}`);
export const issuable = async (
  of: { id: string },
  who: Person = here.giver,
): Promise<AdministrationIssuableLinesDto> =>
  answered<AdministrationIssuableLinesDto>(await askIssuable(who, of));
export const askOfRequest = (
  who: Person,
  of: { id: string },
  activeBranchId?: string,
): Promise<Answer> => as(who, activeBranchId).get(`${BASE}/of-request/${of.id}`);
export const ofRequest = async (
  of: { id: string },
  who: Person,
): Promise<AdministrationRequestStockIssueDto[]> =>
  answered<AdministrationRequestStockIssueDto[]>(await askOfRequest(who, of));

export const stored = async ({ id }: { id: string }) => {
  const row = await AdministrationStockIssueModel.findById(id).lean().exec();
  if (row === null) throw new Error('the issue is stored');
  return row;
};
/** How many stand on a request or ended there. */
export const issuesOf = (of: { id: string }): Promise<number> =>
  AdministrationStockIssueModel.countDocuments({
    materialRequestId: new Types.ObjectId(of.id),
  }).exec();
export const trail = ({ id }: { id: string }) =>
  AuditLogModel.find({ 'entityRef.entityType': 'stockIssue', 'entityRef.entityId': id })
    .sort({ _id: 1 })
    .lean()
    .exec();

/** Written past the routes: what a case needs and no route can leave, which the case says why. */
export const plantIssue = async (
  { id }: { id: string },
  set: Record<string, unknown>,
): Promise<void> => {
  await AdministrationStockIssueModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: set },
  );
};

/**
 * That an act left the issue as it was, its row and its trail, and its request, all that the stores hold and
 * the issues' series; and told nobody of anything.
 */
export const untouched = async (
  doc: { id: string },
  act: () => Promise<unknown>,
): Promise<void> => {
  const of = { id: String((await stored(doc)).materialRequestId) };
  const state = async () => [
    ...[await stored(doc), await trail(doc)],
    ...[await requestStored(of), await requestTrail(of)],
    ...[await stockBooks(), await movementsOf(doc), await numbersGiven()],
  ];
  const before = await state();
  expect(await toldBy(act)).toEqual([]);
  expect(await state()).toEqual(before);
};

/**
 * Whatever a case was about: what each store holds is what moved in it, and the integrity report finds a
 * movement for every posted issue and none for another; each year's series gave as many numbers as there are
 * posted issues, with no gap; each line of a request says what its posted issues gave out, and the request
 * where that leaves it: closed when nothing of it is left, and not before; and only a posted issue has a
 * number, a day and the names of that day, is ever counted as printed, by a row of the trail for each
 * number, and may hold a signed copy; only a cancelled one has the stamp of it.
 */
export const issuesHeldAfterEach = async (): Promise<void> => {
  await heldAfterEach();
  const [requests, issues, printed] = await Promise.all([
    AdministrationMaterialRequestModel.find().lean().exec(),
    AdministrationStockIssueModel.find().lean().exec(),
    printsTold('stockIssue'),
  ]);
  await numbersHeld('stockIssue', issues);
  const went = new Map<string, number>();
  for (const { status, lines } of issues) {
    for (const { mrLineId, qty } of status === 'posted' ? lines : []) {
      went.set(String(mrLineId), (went.get(String(mrLineId)) ?? 0) + qty);
    }
  }
  for (const { number, lines, issueStatus, status, closedAt } of requests) {
    const name = `${String(number)}: what went out of it`;
    expect(
      lines.map(({ issuedQty }) => issuedQty),
      name,
    ).toEqual(lines.map(({ _id }) => went.get(String(_id)) ?? 0));
    const given = lines.some(({ issuedQty }) => issuedQty > 0);
    const left = lines.some(({ qty, issuedQty, cancelledQty }) => issuedQty + cancelledQty < qty);
    expect(
      lines.every((one) => one.issuedQty + one.cancelledQty <= one.qty),
      name,
    ).toBe(true);
    if (!given) expect(issueStatus, name).toBe('notIssued');
    else {
      expect([issueStatus, status, closedAt !== null], name).toEqual(
        left ? ['partiallyIssued', 'approved', false] : ['fullyIssued', 'closed', true],
      );
    }
  }
  for (const doc of issues) {
    const name = `${String(doc._id)} ${doc.status}`;
    const stamps = [doc.number, doc.businessDate, doc.postedAt, doc.postedByUserId];
    expect(
      stamps.map((one) => one !== null),
      name,
    ).toEqual(stamps.map(() => doc.status === 'posted'));
    if (doc.status !== 'posted') {
      const { postedByName, keeperEmployeeId, keeperName } = doc;
      expect([postedByName, keeperEmployeeId, keeperName], name).toEqual([null, null, null]);
      expect([doc.printCount, doc.signedCopy], name).toEqual([0, null]);
    }
    expect(printed.get(String(doc._id)) ?? [], `${name}: a row for each print`).toEqual(
      Array.from({ length: doc.printCount }, (_, i) => i + 1),
    );
    expect(doc.lastPrintedAt !== null, `${name}: when it was`).toBe(doc.printCount > 0);
    expect(doc.cancelledAt !== null, name).toBe(doc.status === 'cancelled');
  }
};

export const bootIssues = async (label: string): Promise<IssueWorld> => {
  const world = await bootDecisions(label);
  const { branchAId, branchBId } = world.world;
  const inA = { branchId: branchAId };
  const both = [VIEW, CREATE];
  here = {
    ...world,
    giver: await person('issue-giver', both, 'branch', inA),
    second: await person('issue-second', both, 'branch', inA),
    elsewhere: await person('issue-elsewhere', both, 'branch', { branchId: branchBId }),
    company: await person('issue-company', both, 'organization'),
    blind: await person('issue-blind', [CREATE], 'branch', inA),
    auditor: await person('issue-auditor', [VIEW], 'organization'),
    unit: await person('issue-unit', both, 'department', {
      ...inA,
      departmentId: world.wh.departmentAId,
    }),
  };
  return here;
};
