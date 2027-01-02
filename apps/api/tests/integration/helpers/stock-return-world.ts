// What the suites of the stock returns share (P6 plan §12.2): who takes goods back into a store, in the world of
// the stock issues that gave them out; an issue brought to where a return of it begins; a return written and
// posted by the module's own routes; and what is held after every case. `administration-stock-returns.spec.ts`
// has the draft, its evidence and what it does to its store, `administration-stock-return-reads.spec.ts` the
// register, what may still come back, what an issue and a request say of it, and the returner's box (P6.4a),
// `administration-stock-return-postings.spec.ts` and `-races.spec.ts` its posting (P6.4b), and
// `administration-stock-issue-papers.spec.ts` and `administration-issue-signed-copies.spec.ts` its form and the
// copy of it that was signed, beside its issue's (P6.6).
import { Types } from 'mongoose';
import { expect } from 'vitest';
import type {
  AdministrationIssueReturnableLinesDto,
  AdministrationStockReturnDetailDto,
} from '@ecms/contracts';
import { AuditLogModel } from '../../../src/platform/audit/audit.model';
import { FileModel } from '../../../src/platform/files/file.model';
import { AdministrationStockIssueModel } from '../../../src/modules/administration/warehouses/stock-issues/stock-issue.model';
import { AdministrationStockReturnModel } from '../../../src/modules/administration/warehouses/stock-returns/stock-return.model';
import { stockBooks } from './administration-fixtures';
import {
  movementsOf,
  numbersGiven as numbersGivenBy,
  numbersHeld,
  onDay,
  onHand,
  printsTold,
} from './goods-receipt-world';
import { toldBy } from './order-closing-world';
import { stored as requestStored, trail as requestTrail } from './material-request-world';
import {
  answered,
  as,
  heldAfterEach,
  holding,
  paperRoutes,
  pdf,
  person,
  type Answer,
  type Lines,
  type Person,
} from './stock-adjustment-world';
import {
  askedFor,
  askedInB,
  begun as issueBegun,
  bootIssues,
  heldFor,
  posted as issuePosted,
  some,
  stored as issueStored,
  trail as issueTrail,
  type Issue,
  type IssueWorld,
  type MaterialRequest,
} from './stock-issue-world';

export const VIEW = 'administrationStockReturn.view';
export const CREATE = 'administrationStockReturn.create';

export type Return = AdministrationStockReturnDetailDto;
/** What an act needs of the return as its caller last read it. */
export type Read = Pick<Return, 'id' | 'version'>;
export type { Issue };
export { plantIssue } from './stock-issue-world';

export interface ReturnWorld extends IssueWorld {
  /**
   * Two who take goods back into A's stores, one of B's, and one for the whole company; none of them holds a
   * key of the issues. The first also holds the platform's file keys, to try its routes.
   */
  taker: Person;
  mate: Person;
  takerOfB: Person;
  takerOfAll: Person;
  /** Takes back into A's stores and may open no return, and whoever opens the company's and writes none. */
  unseeing: Person;
  lister: Person;
  /** Both keys over their department alone. */
  takerOfUnit: Person;
}
let here: ReturnWorld;

// ── The issue that a return brings goods back of ────────────────────────────

/** The day that the goods went out on, by the server's own clock. */
const GONE = new Date('2024-05-01T09:00:00.000Z');
/** Given out whole on 1 May 2024, of what its store held that day and no more: nothing of it is left there. */
const given = async (
  of: MaterialRequest,
  who: Person,
  over: Record<string, unknown>,
): Promise<Issue> => {
  const lines = of.lines.map(({ qty }, place) => some(of, place, qty));
  const drafted = await issueBegun(of, lines, who, over);
  await onDay(GONE, async () => {
    for (const [place, { qty }] of of.lines.entries()) await heldFor(of, place, qty);
  });
  return issuePosted(drafted, GONE, who);
};
/** Of A: what its asker was given, each quantity of an item of its own. */
export const givenOut = async (
  quantities: readonly number[] = [5],
  over: Record<string, unknown> = {},
): Promise<Issue> => given(await askedFor(quantities), here.giver, over);
/** Of B, to whoever works there. */
export const givenInB = async (qty = 5): Promise<Issue> =>
  given(await askedInB(qty), here.company, { recipientEmployeeId: here.wh.keeperBId });

/** So many of the item at `place` of an issue brought into its store, of no document on file. */
export const heldBy = async (of: Issue, place: number, qty: number): Promise<void> => {
  const { itemId = '', itemCode = '', unitId = '' } = of.lines[place] ?? {};
  await holding({ id: of.warehouse.warehouseId }, { id: itemId, code: itemCode, unitId }, qty);
};
/** What the store that gave the goods out holds of the item at `place`. */
export const onHandOf = (of: Issue, place: number): Promise<number> =>
  onHand({ id: of.warehouse.warehouseId }, { id: of.lines[place]?.itemId ?? '' });

// ── The return ──────────────────────────────────────────────────────────────

export const BASE = '/stock-returns';
export const at = ({ id }: { id: string }): string => `${BASE}/${id}`;

/** Some of the issue's line that stands at `place`, sound and left over unless the case says otherwise. */
export const back = (
  of: Pick<Issue, 'lines'>,
  place: number,
  qty: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({
  issueLineId: of.lines[place]?.lineId,
  qty,
  condition: 'good',
  reasonCode: 'surplus',
  ...over,
});

export const write = (
  who: Person,
  of: { id: string },
  lines: Lines = [],
  over: Record<string, unknown> = {},
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).post(BASE, {
    stockIssueId: of.id,
    returnedByEmployeeId: here.asker.employeeId,
    lines,
    ...over,
  });
export const begun = async (
  of: { id: string },
  lines: Lines = [],
  who: Person = here.taker,
  over: Record<string, unknown> = {},
): Promise<Return> => answered<Return>(await write(who, of, lines, over), 201);
export const record = async (
  doc: { id: string },
  who: Person = here.taker,
  activeBranchId?: string,
): Promise<Return> => answered<Return>(await as(who, activeBranchId).get(at(doc)));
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
export const posted = (doc: Read, day?: Date, who: Person = here.taker): Promise<Return> =>
  onDay(day, async () => answered<Return>(await post(who, doc)));
/** How many numbers the returns were ever given, whatever their years. */
export const numbersGiven = (): Promise<number> => numbersGivenBy('stockReturn');

/** What may still come back of an issue, which the issues' own route tells. */
export const askReturnable = (
  who: Person,
  of: { id: string },
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).get(`/stock-issues/returnable-lines?stockIssueId=${of.id}`);
export const returnable = async (
  of: { id: string },
  who: Person = here.taker,
): Promise<AdministrationIssueReturnableLinesDto> =>
  answered<AdministrationIssueReturnableLinesDto>(await askReturnable(who, of));

export const stored = async ({ id }: { id: string }) => {
  const row = await AdministrationStockReturnModel.findById(id).lean().exec();
  if (row === null) throw new Error('the return is stored');
  return row;
};
/** How many stand on an issue or ended there. */
export const returnsOf = (of: { id: string }): Promise<number> =>
  AdministrationStockReturnModel.countDocuments({ stockIssueId: new Types.ObjectId(of.id) }).exec();
export const trail = ({ id }: { id: string }) =>
  AuditLogModel.find({ 'entityRef.entityType': 'stockReturn', 'entityRef.entityId': id })
    .sort({ _id: 1 })
    .lean()
    .exec();

// ── Its evidence and its paper ────────────────────────────────────────────────────────────

/** What its evidence is called, unless the case names it. */
export const SHOWN = 'صورة المرتجع';
export const attach = (
  who: Person,
  doc: Read,
  file: ReturnType<typeof pdf> = pdf(SHOWN),
): Promise<Answer> =>
  as(who).upload(`${at(doc)}/attachments`, { label: SHOWN, version: String(doc.version) }, file);
/** The route of the file that stands at `place`, or of none. */
export const fileAt = (doc: Return, place = 0): string =>
  `${at(doc)}/attachments/${doc.attachments[place]?.attachmentId ?? String(new Types.ObjectId())}`;
export const takeOff = (who: Person, doc: Return): Promise<Answer> =>
  as(who).delete(`${fileAt(doc)}?version=${String(doc.version)}`);
/** Its form, and the copy of it that whoever brought the goods signed. */
export const { copyAt, fileCopy, print, withdrawCopy } = paperRoutes(at);
/** What the platform keeps of a return's files, one taken off among them. */
export const filesOf = ({ id }: { id: string }) =>
  FileModel.find({ 'entityRef.entityType': 'stockReturn', 'entityRef.entityId': id })
    .sort({ _id: 1 })
    .lean()
    .exec();

/** Written past the routes: what a case needs and no route can leave, which the case says why. */
export const plantReturn = async (
  { id }: { id: string },
  set: Record<string, unknown>,
): Promise<void> => {
  await AdministrationStockReturnModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: set },
  );
};

/**
 * That an act left the return as it was, its row and its trail, its issue and the request of that, all that
 * the stores hold and its series; and told nobody of anything.
 */
export const untouched = async (
  doc: { id: string },
  act: () => Promise<unknown>,
): Promise<void> => {
  const of = { id: String((await stored(doc)).stockIssueId) };
  const ofRequest = { id: String((await issueStored(of)).materialRequestId) };
  const state = async () => [
    ...[await stored(doc), await trail(doc)],
    ...[await issueStored(of), await issueTrail(of)],
    ...[await requestStored(ofRequest), await requestTrail(ofRequest)],
    ...[await stockBooks(), await movementsOf(doc), await numbersGiven()],
  ];
  const before = await state();
  expect(await toldBy(act)).toEqual([]);
  expect(await state()).toEqual(before);
};

/**
 * Whatever a case was about: what each store holds is what moved in it, and the integrity report finds a
 * movement for every posted return and none for another; each year's series gave as many numbers as there are
 * posted returns, with no gap; each line of an issue says what its posted returns brought back; only a posted
 * return has a number, a day and the names of that day, and may hold a signed copy, only a cancelled one the
 * stamp of it; and no print of one is on the trail, for its form is not counted.
 */
export const returnsHeldAfterEach = async (): Promise<void> => {
  await heldAfterEach();
  const [issues, returns] = await Promise.all([
    AdministrationStockIssueModel.find().lean().exec(),
    AdministrationStockReturnModel.find().lean().exec(),
  ]);
  await numbersHeld('stockReturn', returns);
  expect([...(await printsTold('stockReturn')).keys()], 'the prints of returns').toEqual([]);
  const came = new Map<string, number>();
  for (const { status, lines } of returns) {
    for (const { issueLineId, qty } of status === 'posted' ? lines : []) {
      came.set(String(issueLineId), (came.get(String(issueLineId)) ?? 0) + qty);
    }
  }
  for (const { number, lines } of issues) {
    expect(
      lines.map(({ returnedQty }) => returnedQty),
      `${String(number)}: what came back of each line`,
    ).toEqual(lines.map(({ _id }) => came.get(String(_id)) ?? 0));
  }
  for (const doc of returns) {
    const name = `${String(doc._id)} ${doc.status}`;
    const stamps = [doc.number, doc.businessDate, doc.postedAt, doc.postedByUserId];
    expect(
      stamps.map((one) => one !== null),
      name,
    ).toEqual(stamps.map(() => doc.status === 'posted'));
    if (doc.status !== 'posted') {
      const { postedByName, keeperEmployeeId, keeperName, signedCopy } = doc;
      const ofADay = [postedByName, keeperEmployeeId, keeperName, signedCopy];
      expect(ofADay, name).toEqual([null, null, null, null]);
    }
    expect(doc.cancelledAt !== null, name).toBe(doc.status === 'cancelled');
  }
};

export const bootStockReturns = async (label: string): Promise<ReturnWorld> => {
  const world = await bootIssues(label);
  const { branchAId, branchBId } = world.world;
  const inA = { branchId: branchAId };
  const both = [VIEW, CREATE];
  const files = ['file.view', 'file.edit', 'file.delete'];
  here = {
    ...world,
    taker: await person('return-taker', [...both, ...files], 'branch', inA),
    mate: await person('return-mate', both, 'branch', inA),
    takerOfB: await person('return-of-b', both, 'branch', { branchId: branchBId }),
    takerOfAll: await person('return-of-all', both, 'organization'),
    unseeing: await person('return-unseeing', [CREATE], 'branch', inA),
    lister: await person('return-lister', [VIEW], 'organization'),
    takerOfUnit: await person('return-of-unit', both, 'department', {
      ...inA,
      departmentId: world.wh.departmentAId,
    }),
  };
  return here;
};
