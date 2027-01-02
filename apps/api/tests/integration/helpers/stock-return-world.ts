// What the suites of the stock returns share (P6 plan §12.2): who takes goods back into a store, in the world of
// the stock issues that gave them out; an issue brought to where a return of it begins; and a return written by
// the module's own routes. `administration-stock-returns.spec.ts` has the draft, its evidence and what it does
// to its store, and `administration-stock-return-reads.spec.ts` the register, what may still come back, what an
// issue and a request say of it, and the returner's box (P6.4a).
import { Types } from 'mongoose';
import type {
  AdministrationIssueReturnableLinesDto,
  AdministrationStockReturnDetailDto,
} from '@ecms/contracts';
import { AuditLogModel } from '../../../src/platform/audit/audit.model';
import { FileModel } from '../../../src/platform/files/file.model';
import { AdministrationStockIssueModel } from '../../../src/modules/administration/warehouses/stock-issues/stock-issue.model';
import { AdministrationStockReturnModel } from '../../../src/modules/administration/warehouses/stock-returns/stock-return.model';
import { plant as plantRequest } from './material-request-world';
import {
  answered,
  as,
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
  plantPosted,
  record as issueRecord,
  some,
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

/** Given out whole, on the day that is asked: no act posts an issue yet, so its posting is planted (P6.5). */
const given = async (
  of: MaterialRequest,
  who: Person,
  over: Record<string, unknown>,
): Promise<Issue> => {
  const lines = of.lines.map(({ qty }, place) => some(of, place, qty));
  const drafted = await issueBegun(of, lines, who, over);
  await plantPosted(drafted, undefined, who);
  await plantRequest(of, {
    issueStatus: 'fullyIssued',
    ...Object.fromEntries(of.lines.map(({ qty }, i) => [`lines.${String(i)}.issuedQty`, qty])),
  });
  return issueRecord(drafted, who);
};
/** Of A: what its asker was given, each quantity of an item of its own. */
export const givenOut = async (
  quantities: readonly number[] = [5],
  over: Record<string, unknown> = {},
): Promise<Issue> => given(await askedFor(quantities), here.giver, over);
/** Of B, to whoever works there. */
export const givenInB = async (qty = 5): Promise<Issue> =>
  given(await askedInB(qty), here.company, { recipientEmployeeId: here.wh.keeperBId });

/** An issue as an act leaves it that the case is not about. */
export const plantIssue = async (
  { id }: { id: string },
  set: Record<string, unknown>,
): Promise<void> => {
  await AdministrationStockIssueModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: set },
  );
};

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

// ── Its evidence ────────────────────────────────────────────────────────────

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
let planted = 0;
/**
 * Written past the routes, as P6.4b's posting will leave it, in a past year's series: no act posts one yet. What
 * it brought back is counted on its issue's lines too.
 */
export const plantReturned = async (
  doc: { id: string },
  postedAt = new Date('2024-06-01T09:00:00.000Z'),
  who: Person = here.taker,
): Promise<string> => {
  planted += 1;
  const number = `RTN-2024-${String(planted).padStart(6, '0')}`;
  const { stockIssueId, lines } = await stored(doc);
  await plantReturn(doc, {
    ...{ status: 'posted', number, postedAt },
    businessDate: new Date('2024-06-01T00:00:00.000Z'),
    postedByUserId: new Types.ObjectId(who.id),
  });
  for (const { issueLineId, qty } of lines) {
    await AdministrationStockIssueModel.collection.updateOne(
      { _id: stockIssueId, 'lines._id': issueLineId },
      { $inc: { 'lines.$.returnedQty': qty } },
    );
  }
  return number;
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
