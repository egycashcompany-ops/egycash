// What the suites of the stock issues share (P6 plan §12.2): who gives goods out of a store, in the world of
// the material requests that they answer; a request brought to where an issue of it begins; and an issue
// written by the module's own routes. `administration-stock-issues.spec.ts` has the draft and what it does to
// its request, and `administration-stock-issue-reads.spec.ts` the register, what is left to issue, the issues
// of one request and the recipient's box (P6.3).
import { Types } from 'mongoose';
import type {
  AdministrationIssuableLinesDto,
  AdministrationItemDto,
  AdministrationRequestStockIssueDto,
  AdministrationStockIssueDetailDto,
} from '@ecms/contracts';
import { AuditLogModel } from '../../../src/platform/audit/audit.model';
import { AdministrationStockIssueModel } from '../../../src/modules/administration/warehouses/stock-issues/stock-issue.model';
import { administrationApi } from './administration-fixtures';
import {
  approved,
  bootDecisions,
  draft as draftRequest,
  line,
  plantNumbered,
  record as requestRecord,
  type DecisionWorld,
  type Detail as MaterialRequest,
} from './material-request-world';
import {
  answered,
  as,
  item,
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

let planted = 0;
/** Written past the routes, as P6.5's posting will leave it, in a past year's series: no act posts one yet. */
export const plantPosted = async (
  { id }: { id: string },
  postedAt = new Date('2024-05-01T09:00:00.000Z'),
  who: Person = here.giver,
): Promise<string> => {
  planted += 1;
  const number = `ISS-2024-${String(planted).padStart(6, '0')}`;
  await AdministrationStockIssueModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    {
      $set: {
        ...{ status: 'posted', number, postedAt },
        businessDate: new Date('2024-05-01T00:00:00.000Z'),
        postedByUserId: new Types.ObjectId(who.id),
      },
    },
  );
  return number;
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
