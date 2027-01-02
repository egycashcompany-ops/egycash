// What the suites of the material requests share (P6 plan §12.2): who asks the stores, in the world of the
// stock adjustments, whose stores and items they ask for; and a request brought by the module's own routes
// to wherever a case begins. `administration-material-requests.spec.ts` has the draft, its record and its
// readers, `administration-material-request-decisions.spec.ts` what is submitted and decided, and
// `administration-material-request-notices.spec.ts` whom it tells, its daily task and senior management's
// page (P6.2).
import { Types } from 'mongoose';
import request from 'supertest';
import { expect } from 'vitest';
import {
  type AdministrationItemDto,
  type AdministrationMaterialRequestDetailDto,
  type DataScope,
} from '@ecms/contracts';
import { AuditLogModel } from '../../../src/platform/audit/audit.model';
import { rbacService } from '../../../src/platform/rbac';
import { MATERIAL_REQUEST_APPROVAL_TYPE } from '../../../src/modules/administration/shared/approvals';
import { AdministrationMaterialRequestModel } from '../../../src/modules/administration/warehouses/material-requests/material-request.model';
import { data, plantEmployee, type Placement, type Reach } from './administration-fixtures';
import {
  answered,
  as,
  bootAdjustments,
  branchChain,
  chainWriter,
  departmentChain,
  pdf,
  person,
  type AdjustmentWorld,
  type Answer,
  type Lines,
  type Person,
} from './stock-adjustment-world';

export const VIEW = 'administrationMaterialRequest.view';
export const CREATE = 'administrationMaterialRequest.create';
export const EDIT = 'administrationMaterialRequest.edit';
export const APPROVE = 'administrationMaterialRequest.approve';
export const CANCEL = 'administrationMaterialRequest.cancel';
/** What a department's requester holds (P6 plan §9.1). */
export const ASKER_KEYS = [VIEW, CREATE, EDIT];

export const BLOCKED = 'ADMINISTRATION_TRANSITION_BLOCKED';
export const NOT_IN_STATUS = 'ADMINISTRATION_INVALID_TRANSITION';
export const RETIRED = 'ADMINISTRATION_REFERENCE_INACTIVE';

export type Detail = AdministrationMaterialRequestDetailDto;
/** What an act needs of the request as its caller last read it. */
export type Read = Pick<Detail, 'id' | 'version'>;

/** Someone signed in, and the employee HR has them as; '' of a login that names none. */
export interface Requester extends Person {
  employeeId: string;
  branchId: string;
  departmentId: string;
}

export interface RequestWorld extends Pick<AdjustmentWorld, 'world' | 'wh' | 'piece' | 'box'> {
  /** A second department of branch A, beside the one of the stores' world. */
  departmentA2Id: string;
  /** Two of one department of A. The first also holds the platform's file keys, to try its routes. */
  asker: Requester;
  colleague: Requester;
  /** One of A's other department, and one of B. */
  neighbour: Requester;
  away: Requester;
  /** Who keeps A's stores: reads and cancels what they are asked, and asks for nothing. */
  keeper: Person;
  /** Reads the company's requests and writes none. */
  reader: Person;
}

let here: RequestWorld;
let serial = 0;

interface Hired {
  keys?: string[];
  scope?: DataScope;
  /** What their grant names, as the Users screen writes it: without it they stand on no rung of a chain. */
  reach?: Reach;
  /** Where HR has them, when that is not where their login stands; null of a login that names nobody. */
  employee?: { branchId: string; departmentId: string; status?: 'active' | 'exited' } | null;
}
/** Someone who works in a department and may ask its branch's stores. */
export const requester = async (
  who: string,
  place: { branchId: string; departmentId: string },
  { keys = ASKER_KEYS, scope = 'department', reach, employee = place }: Hired = {},
): Promise<Requester> => {
  const signed = await person(`request-${who}`, keys, scope, place satisfies Placement, reach);
  serial += 1;
  const employeeId =
    employee === null
      ? ''
      : await plantEmployee(
          `MRQ-${String(serial).padStart(3, '0')}`,
          `موظف ${who}`,
          employee.branchId,
          employee.departmentId,
          'status' in employee ? (employee.status ?? 'active') : 'active',
          signed.id,
        );
  return { ...signed, ...place, employeeId };
};

/** The same person, with a second role of these keys at another scope. */
export const withRole = async (
  who: Person,
  permissionKeys: string[],
  scope: 'branch' | 'organization',
): Promise<Person> => {
  const role = await rbacService.createRole(
    { name: { en: `Second of ${who.email}`, ar: `دور ثانٍ ${who.email}` }, permissionKeys },
    here.world.adminId,
  );
  await rbacService.ensureAssignment(who.id, String(role._id), scope);
  return { ...who, token: await here.world.login(who.email) };
};

/** A line, in the unit its item had when the case last read it. */
export const line = (
  { id, unitId }: Pick<AdministrationItemDto, 'id' | 'unitId'>,
  qty = 3,
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({ itemId: id, unitId, qty, ...over });

export const BASE = '/material-requests';
export const at = ({ id }: { id: string }): string => `${BASE}/${id}`;
export const write = (
  who: Person,
  warehouse: { id: string },
  lines: Lines = [],
  over: Record<string, unknown> = {},
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).post(BASE, { warehouseId: warehouse.id, lines, ...over });
export const draft = async (
  warehouse: { id: string },
  lines: Lines = [],
  who: Person = here.asker,
  over: Record<string, unknown> = {},
): Promise<Detail> => answered<Detail>(await write(who, warehouse, lines, over), 201);
export const record = async (
  doc: { id: string },
  who: Person = here.asker,
  activeBranchId?: string,
): Promise<Detail> => answered<Detail>(await as(who, activeBranchId).get(at(doc)));
export const edit = (
  who: Person,
  doc: Read,
  body: Record<string, unknown>,
  activeBranchId?: string,
): Promise<Answer> => as(who, activeBranchId).patch(at(doc), { version: doc.version, ...body });
export const cancel = (who: Person, doc: Read, reason?: string): Promise<Answer> =>
  as(who).post(`${at(doc)}/cancel`, {
    version: doc.version,
    ...(reason === undefined ? {} : { reason }),
  });
/** The cancel of what is left of one that was partly issued: all of it, or what `lines` names. */
export const cancelLeft = (
  who: Person,
  doc: Read,
  lines?: { lineId: string | undefined; qty: number }[],
  reason = 'لم يعد مطلوبًا',
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).post(`${at(doc)}/cancel-remainder`, {
    ...{ version: doc.version, reason },
    ...(lines === undefined ? {} : { lines }),
  });
export const attach = (
  who: Person,
  doc: Read,
  label = 'صورة التلف',
  file = pdf(label),
): Promise<Answer> =>
  as(who).upload(`${at(doc)}/attachments`, { label, version: String(doc.version) }, file);

const act = (who: Person, doc: Read, name: string, body: Record<string, unknown>) =>
  as(who).post(`${at(doc)}/${name}`, { version: doc.version, ...body });
export const submit = (doc: Read, who: Person = here.asker): Promise<Answer> =>
  act(who, doc, 'submit', {});
export const decide = (
  who: Person,
  doc: Read,
  decision: string,
  comment?: string,
  cuts?: { lineId: string | undefined; qty: number }[],
): Promise<Answer> =>
  act(who, doc, 'decide', {
    decision,
    ...(comment === undefined ? {} : { comment }),
    ...(cuts === undefined ? {} : { cuts }),
  });
export const returned = (who: Person, doc: Read, reason = 'راجع الكميات'): Promise<Answer> =>
  act(who, doc, 'return', { reason });

/** The ids of the register's rows, as one reader has them. */
export const listed = async (
  who: Person,
  query: Record<string, string> = {},
  activeBranchId?: string,
): Promise<string[]> =>
  answered<{ id: string }[]>(
    await as(who, activeBranchId).get(
      `${BASE}?${new URLSearchParams({ pageSize: '100', ...query }).toString()}`,
    ),
  ).map(({ id }) => id);

export const stored = async ({ id }: { id: string }) => {
  const row = await AdministrationMaterialRequestModel.findById(id).lean().exec();
  if (row === null) throw new Error('the request is stored');
  return row;
};
/** Written past the routes: what a case needs and no route can leave, which the case says why. */
export const plant = async (
  { id }: { id: string },
  set: Record<string, unknown>,
): Promise<void> => {
  await AdministrationMaterialRequestModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: set },
  );
};
let planted = 0;
/** A request as an act leaves it that the case is not about: a status, and a past year's number. */
export const plantNumbered = async (
  doc: { id: string },
  set: Record<string, unknown>,
): Promise<string> => {
  planted += 1;
  const number = `MR-2024-${String(planted).padStart(6, '0')}`;
  await plant(doc, { number, businessDate: new Date('2024-05-01T00:00:00.000Z'), ...set });
  return number;
};
export const trail = ({ id }: { id: string }) =>
  AuditLogModel.find({ 'entityRef.entityType': 'materialRequest', 'entityRef.entityId': id })
    .sort({ _id: 1 })
    .lean()
    .exec();

export const bootRequests = async (label: string): Promise<RequestWorld> => {
  const { world, wh, piece, box } = await bootAdjustments(label);
  const made = await request(world.app)
    .post('/api/v1/platform/departments')
    .set('Authorization', `Bearer ${world.adminToken}`)
    .send({
      code: 'ADM-MR-A2',
      branchId: world.branchAId,
      name: { ar: 'الصيانة', en: 'Maintenance' },
    });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const departmentA2Id = data<{ id: string }>(made).id;
  const inA = { branchId: world.branchAId, departmentId: wh.departmentAId };
  const files = ['file.view', 'file.edit', 'file.delete'];
  here = {
    ...{ world, wh, piece, box, departmentA2Id },
    asker: await requester('asker', inA, { keys: [...ASKER_KEYS, ...files] }),
    colleague: await requester('colleague', inA),
    neighbour: await requester('neighbour', {
      branchId: world.branchAId,
      departmentId: departmentA2Id,
    }),
    away: await requester('away', { branchId: world.branchBId, departmentId: wh.departmentBId }),
    keeper: await person('request-keeper', [VIEW, CANCEL], 'branch', {
      branchId: world.branchAId,
    }),
    reader: await person('request-reader', [VIEW], 'organization'),
  };
  return here;
};

// ── Its chain (P6.2) ────────────────────────────────────────────────────────

/** A chain of the requests, whose every rung asks their own `.approve`. */
export const writeRequestChain = chainWriter(MATERIAL_REQUEST_APPROVAL_TYPE, APPROVE);

/** The world of the requests, with the people who decide them. */
export interface DecisionWorld extends RequestWorld {
  /** The first rung of the asker's department, the first of every other department of A, and the last of both. */
  unitHead: Person;
  branchHead: Person;
  companyHead: Person;
}
let deciding: DecisionWorld;

/** The draft sent to its chain. */
export const submitted = async (doc: Read, who: Person = here.asker): Promise<Detail> =>
  answered<Detail>(await submit(doc, who));
/** Of the asker's department, and past its first rung: one approval is left. */
export const atLastRung = async (doc: Read): Promise<Detail> =>
  answered<Detail>(await decide(deciding.unitHead, await submitted(doc), 'approved'));
export const approved = async (doc: Read): Promise<Detail> =>
  answered<Detail>(await decide(deciding.companyHead, await atLastRung(doc), 'approved'));

export const bootDecisions = async (label: string): Promise<DecisionWorld> => {
  const world = await bootRequests(label);
  const { branchAId: branchId } = world.world;
  const { departmentAId: departmentId, departmentCatalogId } = world.wh;
  deciding = {
    ...world,
    unitHead: await person(
      'request-unit-head',
      [APPROVE],
      'department',
      { branchId, departmentId },
      { departmentCatalogId, branchIds: [] },
    ),
    branchHead: await person(
      'request-branch-head',
      [APPROVE],
      'branch',
      { branchId },
      {
        branchIds: [],
      },
    ),
    companyHead: await person('request-company-head', [VIEW, APPROVE], 'organization'),
  };
  // None for the whole company: a department of B that is not the stores' has no chain, which a case needs.
  await writeRequestChain(branchChain(), ['branch', 'organization']);
  await writeRequestChain(departmentChain(), ['unit', 'organization']);
  return deciding;
};
