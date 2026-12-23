// The quotations suppliers answer an RFQ with, over real HTTP, real RBAC, real files and a real
// database (P3 plan §12.2; P3.4): the paper's upload, the recording, its edit, its file's
// replacement, its withdrawal, the list and the bytes; what the RFQ's cancel settles; and, once
// bidding is closed, their comparison, the award that settles them, its sheet and the sheet's signed
// copy (P3.6), and the comparison taken away as a file (P3.7).
//
// What a mocked spec cannot see: a file read from Files itself, whose record, category, version,
// state and scan decide; one live quotation per supplier and per file, held by the two unique
// indexes when two recordings pass the check together; scope by real grants, under the RFQ alone;
// the platform's own file paths asking the RFQ's authorizer; each act on a quotation meeting an act
// on its RFQ, whichever lands first, since both write the RFQ's one row; and an award that settles
// every quotation with its RFQ, or none of them.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import {
  AdministrationEvents,
  MONEY_MAX_AMOUNT,
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationProcurementPolicyDto,
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationQuotationDto,
  type AdministrationQuotationUploadDto,
  type AdministrationRfqAwardSheetPaperDto,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqComparisonLineDto,
  type AdministrationRfqDetailDto,
  type AdministrationRfqDto,
  type AdministrationSupplierDetailDto,
  type DataScope,
  type EventEnvelope,
} from '@ecms/contracts';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { fileService } from '../../src/platform/files';
import { FileCategoryModel } from '../../src/platform/files/file-category.model';
import { FileModel } from '../../src/platform/files/file.model';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { seedAdministration } from '../../src/modules/administration/administration.seed';
import { AdministrationQuotationModel } from '../../src/modules/administration/procurement/quotations/quotation.model';
import { AdministrationPurchaseRequestModel } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.model';
import { administrationQuotationRepository } from '../../src/modules/administration/procurement/quotations/quotation.repository';
import { INVALIDITIES } from '../../src/modules/administration/procurement/rfqs/rfq-comparison';
import { AdministrationRfqModel } from '../../src/modules/administration/procurement/rfqs/rfq.model';
import { administrationRfqRepository } from '../../src/modules/administration/procurement/rfqs/rfq.repository';
import { cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import {
  setAdministrationHookForTests,
  type AdministrationHookPoint,
} from '../../src/modules/administration/shared/test-hooks';
import {
  administrationApi,
  approvedRequest,
  bootAdministration,
  data,
  plantEmployee,
  refusal,
  stopAdministration,
  type AdministrationWorld,
  type Placement,
} from './helpers/administration-fixtures';

const VIEW = 'administrationRfq.view';
const CREATE = 'administrationRfq.create';
const EDIT = 'administrationRfq.edit';
const AWARD = 'administrationRfq.award';
const EXPORT = 'administrationRfq.export';
const BUYER_KEYS = ['administrationPurchaseRequest.view', VIEW, CREATE, EDIT];
const CATEGORY = 'administration-quotations';
const SIGNED_PAPERS = 'administration-signed-papers';
/** What the platform's own paths ask to read and to change a file: no bundle of the module's holds one. */
const FILE_KEYS = ['file.view', 'file.edit', 'file.delete', 'file.purge'];

let world: AdministrationWorld;
let deptA: string;
let deptB: string;
let paper: AdministrationItemDto;
let toner: AdministrationItemDto;
/** Three suppliers every RFQ here invites, the first with its registrations, and one it does not. */
let suppliers: AdministrationSupplierDetailDto[];
let stranger: AdministrationSupplierDetailDto;

interface Person {
  id: string;
  email: string;
  token: string;
}
/** A holder of the seeded officer bundle, organization-wide, placed in A. */
let officer: Person;
/** A holder of the seeded manager bundle, organization-wide: the one who awards. */
let manager: Person;
/** A holder of the seeded auditor bundle, organization-wide: the one who exports. */
let auditor: Person;
/** Whose approved requests the RFQs cite. */
let focal: Person;

const as = (token: string, activeBranchId?: string) =>
  administrationApi(world.app, token, activeBranchId);
type Answer = Awaited<ReturnType<ReturnType<typeof as>['get']>>;

const refused = (res: Answer, status: number, code: string, details?: string[]): void => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(refusal(res).code).toBe(code);
  if (details !== undefined) {
    expect(refusal(res).details?.map((detail) => `${detail.field ?? ''}:${detail.code}`)).toEqual(
      details,
    );
  }
};
const answered = <T>(res: Answer, status: number): T => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return data<T>(res);
};

let serial = 0;
const next = (): string => String((serial += 1)).padStart(3, '0');

const supplier = async (
  over: Record<string, unknown> = {},
): Promise<AdministrationSupplierDetailDto> => {
  const n = next();
  return answered(
    await as(world.adminToken).post('/suppliers', {
      name: { ar: `مورد ${n}`, en: `Supplier ${n}` },
      ...over,
    }),
    201,
  );
};

/** One act on an RFQ, at the version it was read at. */
const act = (
  who: { token: string },
  path: string,
  rfq: { id: string; version: number },
  body: Record<string, unknown> = {},
) => as(who.token).post(`/rfqs/${rfq.id}/${path}`, { version: rfq.version, ...body });
const readRfq = async (id: string): Promise<AdministrationRfqDetailDto> =>
  answered(await as(officer.token).get(`/rfqs/${id}`), 200);
/** The same act, at the version the RFQ stands at now: every quotation's act raises it. */
const acted = async (
  path: string,
  { id }: { id: string },
  body: Record<string, unknown> = {},
): Promise<AdministrationRfqDetailDto> =>
  answered(await act(officer, path, await readRfq(id), body), 200);

/** An RFQ sent to the three suppliers, or to those named, for ten reams and four cartridges. */
const issued = async (
  supplierIds = suppliers.map((one) => one.id),
): Promise<AdministrationRfqDetailDto> => {
  const pr = await approvedRequest(
    world.app,
    focal.token,
    [
      { itemId: paper.id, qty: 10 },
      { itemId: toner.id, qty: 4 },
    ],
    { number: `PR-2025-${next().padStart(6, '0')}` },
  );
  const drafted = answered<AdministrationRfqDetailDto>(
    await as(officer.token).post('/rfqs', {
      subject: 'ورق وأحبار',
      lines: pr.lines.map((line) => ({
        sources: [{ purchaseRequestId: pr.id, prLineId: line.lineId, qty: line.qty }],
      })),
    }),
    201,
  );
  answered(
    await as(officer.token).patch(`/rfqs/${drafted.id}`, {
      version: drafted.version,
      responseDueAt: '2099-06-30T12:00:00.000Z',
      supplierIds,
    }),
    200,
  );
  return acted('issue', drafted);
};
/** Its response time come, so that its bidding may close. */
const due = async (rfq: { id: string }): Promise<void> => {
  await AdministrationRfqModel.collection.updateOne(
    { _id: new Types.ObjectId(rfq.id) },
    { $set: { responseDueAt: new Date(Date.now() - 1_000) } },
  );
};
const closed = async (rfq: { id: string }): Promise<AdministrationRfqDetailDto> => {
  await due(rfq);
  return acted('close-bidding', rfq);
};

const pdf = (label = next()) => ({
  buffer: Buffer.from(`%PDF-1.4 quotation ${label}`),
  filename: `عرض ${label}.pdf`,
  contentType: 'application/pdf',
});
const uploadAs = (who: { token: string }, rfq: { id: string }, file = pdf()) =>
  as(who.token).upload(`/rfqs/${rfq.id}/quotations/file`, {}, file);
const uploaded = async (rfq: { id: string }): Promise<string> =>
  answered<AdministrationQuotationUploadDto>(await uploadAs(officer, rfq), 201).fileId;

/** What the first supplier offers: the ten reams at 100.50, and 14% on them. */
const offer = (
  rfq: AdministrationRfqDetailDto,
  fileId: string,
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({
  supplierId: suppliers[0]?.id,
  validUntil: '2099-06-30',
  currency: 'EGP',
  tax: 140.7,
  total: 1145.7,
  fileId,
  lines: [{ rfqLineId: rfq.lines[0]?.lineId, offeredQty: 10, unitPrice: 100.5 }],
  ...over,
});
const record = (who: { token: string }, rfq: { id: string }, body: Record<string, unknown>) =>
  as(who.token).post(`/rfqs/${rfq.id}/quotations`, body);
/** The `i`-th supplier's quotation, its paper uploaded for it unless `over` names one. */
const recorded = async (
  rfq: AdministrationRfqDetailDto,
  i = 0,
  over: Record<string, unknown> = {},
): Promise<AdministrationQuotationDto> => {
  const fileId = typeof over.fileId === 'string' ? over.fileId : await uploaded(rfq);
  const body = offer(rfq, fileId, { supplierId: suppliers[i]?.id, ...over });
  return answered(await record(officer, rfq, body), 201);
};

type Read = Pick<AdministrationQuotationDto, 'id' | 'rfqId' | 'version'>;
const path = (quotation: Pick<Read, 'id' | 'rfqId'>): string =>
  `/rfqs/${quotation.rfqId}/quotations/${quotation.id}`;
const edit = (who: { token: string }, quotation: Read, body: Record<string, unknown>) =>
  as(who.token).patch(path(quotation), { version: quotation.version, ...body });
const replace = (who: { token: string }, quotation: Read, file = pdf()) =>
  as(who.token).upload(`${path(quotation)}/file`, { version: String(quotation.version) }, file);
const withdraw = (who: { token: string }, quotation: Read, reason: string | null = 'سحبه المورد') =>
  as(who.token).post(`${path(quotation)}/withdraw`, {
    version: quotation.version,
    ...(reason === null ? {} : { reason }),
  });
const list = async (
  rfq: { id: string },
  who: { token: string } = officer,
): Promise<AdministrationQuotationDto[]> =>
  answered(await as(who.token).get(`/rfqs/${rfq.id}/quotations`), 200);
const readBack = async (quotation: Read): Promise<AdministrationQuotationDto | undefined> =>
  (await list({ id: quotation.rfqId })).find((one) => one.id === quotation.id);
const actsOf = (one: AdministrationQuotationDto | AdministrationRfqDetailDto | undefined) =>
  one?.availableActions.map((a) => `${a.key}:${a.enabled ? 'on' : (a.reason ?? '')}`);

/** A multipart body whose parts are not the one `file` a route takes. */
const misfiled = (who: { token: string }, at: string, ...parts: string[]) => {
  let req = request(world.app)
    .post(`/api/v1/administration${at}`)
    .set('Authorization', `Bearer ${who.token}`);
  for (const part of parts) req = req.attach(part, pdf().buffer, { ...pdf() });
  return req;
};

/** A file's bytes, read whole: superagent keeps no body of its own for a PDF. */
const bytes = (who: { token: string }, quotation: Pick<Read, 'id' | 'rfqId'>) =>
  as(who.token)
    .get(`${path(quotation)}/file`)
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        done(null, Buffer.concat(chunks));
      });
    });

const storedRfq = (id: string) => AdministrationRfqModel.findById(id).lean().exec();
const storedOf = (rfq: { id: string }) =>
  AdministrationQuotationModel.find({ rfqId: new Types.ObjectId(rfq.id) })
    .sort({ _id: 1 })
    .lean()
    .exec();
/** The files Files holds under an RFQ, oldest first. */
const filesUnder = (rfq: { id: string }) =>
  FileModel.find({
    'entityRef.moduleId': 'administration',
    'entityRef.entityType': 'rfq',
    'entityRef.entityId': rfq.id,
  })
    .sort({ _id: 1 })
    .lean()
    .exec();
const setFile = async (fileId: string, set: Record<string, unknown>): Promise<void> => {
  await FileModel.updateOne({ _id: fileId }, { $set: set }).exec();
};

/**
 * No path of the platform's changes a file of that RFQ for this person, who holds `FILE_KEYS`: each
 * request is complete, and it is the RFQ that refuses it, not a key they lack.
 */
const untouchedByPlatform = async (who: Person, rfq: { id: string }): Promise<void> => {
  const files = await filesUnder(rfq);
  const refusedByRfq = () =>
    AuditLogModel.countDocuments({
      'actor.userId': new Types.ObjectId(who.id),
      action: 'permissionDenied',
      'changes.field': 'fileEntity',
    }).exec();
  const before = await refusedByRfq();
  let asked = 0;
  for (const file of files) {
    const at = `/api/v1/platform/files/${String(file._id)}`;
    for (const write of [
      request(world.app).patch(at).send({ version: file.__v, displayName: 'اسم آخر' }),
      request(world.app)
        .post(`${at}/replace`)
        .attach('file', pdf().buffer, { ...pdf() }),
      request(world.app).post(`${at}/archive`),
      request(world.app).post(`${at}/restore`),
      request(world.app).delete(at),
      request(world.app).delete(`${at}/permanent`),
    ]) {
      refused(await write.set('Authorization', `Bearer ${who.token}`), 403, 'FORBIDDEN');
      asked += 1;
    }
  }
  expect(asked, 'the RFQ has files to ask about').toBeGreaterThan(0);
  expect(await refusedByRfq()).toBe(before + asked);
  expect(await filesUnder(rfq)).toEqual(files);
};

const trail = (entityType: 'quotation' | 'rfq', entityId: string) =>
  AuditLogModel.find({
    'entityRef.moduleId': 'administration',
    'entityRef.entityType': entityType,
    'entityRef.entityId': entityId,
  })
    .sort({ _id: 1 })
    .lean()
    .exec();

/** Lands `rival` after the paused act's checks, before it opens its transaction. */
const landAt = (point: AdministrationHookPoint, rival: () => Promise<unknown>): void => {
  setAdministrationHookForTests(point, async () => {
    await rival();
  });
};
/** Lands `rival` as the act makes sure of its collection: after its checks, before it writes. */
const landFirst = (rival: () => Promise<unknown>): void => {
  vi.spyOn(administrationRfqRepository, 'ensureCollection').mockImplementationOnce(async () => {
    await rival();
  });
};

/** The issues and the awards the bus carried, in order. */
const heard: EventEnvelope[] = [];

/** What a supplier asks for a ream and for a cartridge; null where they leave the line out. */
type Prices = readonly [ream: number | null, cartridge: number | null];

/** The `i`-th supplier's quotation at those prices, for all the RFQ asks for unless `over` says less. */
const quoted = (
  rfq: AdministrationRfqDetailDto,
  i: number,
  prices: Prices,
  over: Record<string, unknown> = {},
): Promise<AdministrationQuotationDto> => {
  const lines = [10, 4].flatMap((offeredQty, at) => {
    const unitPrice = prices[at] ?? null;
    return unitPrice === null ? [] : [{ rfqLineId: rfq.lines[at]?.lineId, offeredQty, unitPrice }];
  });
  const total = lines.reduce((sum, line) => sum + line.offeredQty * line.unitPrice, 0);
  return recorded(rfq, i, { lines, tax: 0, total, ...over });
};
interface Compared {
  rfq: AdministrationRfqDetailDto;
  quotations: [AdministrationQuotationDto, ...AdministrationQuotationDto[]];
}
/** An RFQ whose bidding closed over one quotation per supplier, at those prices. */
const evaluated = async (first: Prices, ...others: Prices[]): Promise<Compared> => {
  const rfq = await issued();
  const quotations: Compared['quotations'] = [await quoted(rfq, 0, first)];
  for (const [i, prices] of others.entries()) quotations.push(await quoted(rfq, i + 1, prices));
  return { rfq: await closed(rfq), quotations };
};

const compare = async (
  { id }: { id: string },
  who: { token: string } = officer,
): Promise<AdministrationRfqComparisonDto> =>
  answered(await as(who.token).get(`/rfqs/${id}/comparison`), 200);
const exported = (rfq: { id: string }, who: { token: string } = auditor, activeBranchId?: string) =>
  as(who.token, activeBranchId).get(`/rfqs/${rfq.id}/comparison/export`);
/** The trail's rows of an RFQ's exports, once `n` have landed: each does after its file has gone. */
const exportsOf = async (rfq: { id: string }, n: number) => {
  const rows = async () =>
    (await trail('rfq', 'export')).filter(({ changes }) =>
      changes.some(({ field, new: said }) => field === 'filter' && String(said).includes(rfq.id)),
    );
  await vi.waitFor(async () => expect(await rows()).toHaveLength(n), {
    timeout: 10_000,
    interval: 20,
  });
  return rows();
};
/** A line of an RFQ — the reams first, the cartridges second — and the quotation it goes to. */
const choice = (
  rfq: AdministrationRfqDetailDto,
  line: 0 | 1,
  quotation: { id: string } | undefined,
  justification?: string,
): Record<string, unknown> => ({
  lineId: rfq.lines[line]?.lineId,
  quotationId: quotation?.id,
  ...(justification === undefined ? {} : { justification }),
});
const award = (
  who: { token: string },
  rfq: { id: string; version: number },
  selections: Record<string, unknown>[],
  over: Record<string, unknown> = {},
) => act(who, 'award', rfq, { selections, ...over });
/** The same, at the version the RFQ stands at now, by the procurement manager. */
const awarded = async (
  rfq: { id: string },
  selections: Record<string, unknown>[],
  over: Record<string, unknown> = {},
): Promise<AdministrationRfqDetailDto> =>
  answered(await award(manager, await readRfq(rfq.id), selections, over), 200);
const notAwarded = (res: Answer, details: string[]): void => {
  refused(res, 422, 'ADMINISTRATION_TRANSITION_BLOCKED', details);
};

/** Per line of a request in the queue, whether each RFQ asking for it awarded it; undefined out of it. */
const awardedHints = async (requestId: string | undefined): Promise<boolean[][] | undefined> =>
  answered<AdministrationPurchaseRequestAwaitingSourcingDto[]>(
    await as(officer.token).get('/purchase-requests/awaiting-sourcing?pageSize=100'),
    200,
  )
    .find((row) => row.id === requestId)
    ?.lines.map((line) => line.rfqs.map((hint) => hint.awarded));

/**
 * Saves the policy's bands: each its limit in pounds, null for the open one, and its minimum. All of
 * them new, since no case here reads who approves a band's orders.
 */
const setBands = async (
  ...bands: [upTo: number | null, minimumQuotations: number][]
): Promise<void> => {
  const { version } = answered<AdministrationProcurementPolicyDto>(
    await as(world.adminToken).get('/procurement-policy'),
    200,
  );
  answered(
    await as(world.adminToken).patch('/procurement-policy', {
      version,
      quotationBands: bands.map(([upTo, minimumQuotations]) => ({
        upTo,
        minimumQuotations,
        approvalBand: null,
      })),
    }),
    200,
  );
};
const plantRfq = async (id: string, set: Record<string, unknown>): Promise<void> => {
  await AdministrationRfqModel.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: set });
};
const plantQuotation = async (id: string, set: Record<string, unknown>): Promise<void> => {
  await AdministrationQuotationModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: set },
  );
};
const today = (): Date => new Date(`${cairoYmd(new Date())}T00:00:00.000Z`);
const yesterday = (): Date => new Date(today().getTime() - 86_400_000);

beforeAll(async () => {
  world = await bootAdministration('quotations');
  const org = async (at: string, body: Record<string, unknown>): Promise<string> => {
    const res = await request(world.app)
      .post(`/api/v1/platform${at}`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send(body);
    expect(res.status, `${at}: ${JSON.stringify(res.body)}`).toBe(201);
    return data<{ id: string }>(res).id;
  };
  const catalogId = await org('/department-catalog', {
    code: 'ADM-QUO',
    name: { ar: 'المشتريات', en: 'Purchasing' },
  });
  deptA = await org('/departments', { code: 'QUO-A', branchId: world.branchAId, catalogId });
  deptB = await org('/departments', { code: 'QUO-B', branchId: world.branchBId, catalogId });

  const admin = as(world.adminToken);
  const unit = answered<AdministrationCatalogItemDto>(
    await admin.post('/catalog-items', { kind: 'unit', name: { ar: 'رزمة', en: 'Ream' } }),
    201,
  );
  const category = answered<AdministrationItemCategoryDto>(
    await admin.post('/item-categories', { name: { ar: 'قرطاسية', en: 'Stationery' } }),
    201,
  );
  const item = async (ar: string, en: string): Promise<AdministrationItemDto> =>
    answered(
      await admin.post('/items', {
        name: { ar, en },
        categoryId: category.id,
        unitId: unit.id,
      }),
      201,
    );
  paper = await item('ورق تصوير', 'Copy paper');
  toner = await item('حبر طابعة', 'Printer toner');
  suppliers = [
    await supplier({
      taxNumber: '100-200-300',
      commercialRegistry: '4455',
      address: 'المنطقة الصناعية',
    }),
    await supplier(),
    await supplier(),
  ];
  stranger = await supplier();

  const atA = { branchId: world.branchAId, departmentId: deptA };
  const placed = async (who: string, keys: string[], scope: DataScope, at: typeof atA) => {
    const signed = await world.person(who, keys, scope, at);
    await plantEmployee(
      `QUO-${next()}`,
      `موظف ${who}`,
      at.branchId,
      at.departmentId,
      'active',
      signed.id,
    );
    return signed;
  };
  focal = await placed(
    'focal',
    ['administrationPurchaseRequest.view', 'administrationPurchaseRequest.create'],
    'department',
    atA,
  );
  // The seeded bundles, not roles made for the case: what each holds is what its holder has (§9.3).
  const bundled = async (who: string, key: string): Promise<Person> => {
    const signed = await placed(who, [], 'own', atA);
    const bundle = await RoleModel.findOne({ key }).lean().exec();
    await rbacService.ensureAssignment(signed.id, String(bundle?._id), 'organization');
    return { ...signed, token: await world.login(signed.email) };
  };
  officer = await bundled('officer', 'administration-procurement-officer');
  manager = await bundled('head-buyer', 'administration-procurement-manager');
  auditor = await bundled('auditor', 'administration-auditor');
  for (const name of [AdministrationEvents.RfqIssued, AdministrationEvents.RfqAwarded]) {
    subscribe(name, 'p3.6-integration', (envelope) => {
      heard.push(envelope);
    });
  }
}, 240_000);

afterEach(() => {
  vi.restoreAllMocks();
  const points: AdministrationHookPoint[] = [
    'rfq.closeBidding.beforeWrite',
    'rfq.cancel.beforeWrite',
    'rfq.award.beforeWrite',
    'rfq.signedCopy.beforeWrite',
    'quotation.record.beforeWrite',
    'quotation.replaceFile.beforeWrite',
    'quotation.withdraw.beforeWrite',
  ];
  for (const point of points) setAdministrationHookForTests(point, null);
});

afterAll(async () => {
  await stopAdministration();
});

describe('a supplier’s quotation recorded from its paper (Q1; P3 plan §4.2)', () => {
  it('files the paper under the RFQ first, then holds what it says with the server’s own totals', async () => {
    const rfq = await issued();
    const paperFile = pdf('مورد أول');
    const file = answered<AdministrationQuotationUploadDto>(
      await uploadAs(officer, rfq, paperFile),
      201,
    );
    expect(file).toEqual({
      fileId: file.fileId,
      fileName: 'عرض مورد أول.pdf',
      mime: 'application/pdf',
      size: paperFile.buffer.length,
    });
    const category = await FileCategoryModel.findOne({ key: CATEGORY }).lean().exec();
    const [row] = await filesUnder(rfq);
    expect([String(row?._id), String(row?.categoryId)]).toEqual([
      file.fileId,
      String(category?._id),
    ]);
    // The upload is Files' own act: no quotation yet, and no row of the module's.
    expect(await list(rfq)).toEqual([]);
    expect(await storedRfq(rfq.id)).toMatchObject({ __v: rfq.version });

    const [first] = suppliers;
    const quotation = answered<AdministrationQuotationDto>(
      await record(
        officer,
        rfq,
        offer(rfq, file.fileId, {
          supplierQuoteRef: 'ع/17',
          deliveryTerms: 'التسليم بالفرع',
          paymentTerms: 'آجل 30 يومًا',
          adjustment: -5.7,
          total: 2140,
          notes: 'خصم تقريب',
          lines: [
            {
              rfqLineId: rfq.lines[0]?.lineId,
              offeredQty: 10,
              unitPrice: 100.5,
              leadTimeDays: 7,
              notes: 'نوع بديل',
            },
            { rfqLineId: rfq.lines[1]?.lineId, offeredQty: 2, unitPrice: 500 },
          ],
        }),
      ),
      201,
    );
    expect(quotation).toEqual({
      id: quotation.id,
      rfqId: rfq.id,
      rfqNumber: rfq.number,
      branchId: world.branchAId,
      status: 'received',
      supplier: {
        supplierId: first?.id,
        code: first?.code,
        name: first?.name,
        taxNumber: '100-200-300',
        commercialRegistry: '4455',
        address: 'المنطقة الصناعية',
      },
      supplierQuoteRef: 'ع/17',
      validUntil: '2099-06-30',
      expired: false,
      deliveryTerms: 'التسليم بالفرع',
      paymentTerms: 'آجل 30 يومًا',
      notes: 'خصم تقريب',
      receivedAt: quotation.receivedAt,
      receivedByUserId: officer.id,
      currency: 'EGP',
      adjustment: -5.7,
      tax: 140.7,
      total: 2140,
      lines: [
        {
          lineId: quotation.lines[0]?.lineId,
          rfqLineId: rfq.lines[0]?.lineId,
          offeredQty: 10,
          unitPrice: 100.5,
          lineTotal: 1005,
          leadTimeDays: 7,
          notes: 'نوع بديل',
        },
        {
          lineId: quotation.lines[1]?.lineId,
          rfqLineId: rfq.lines[1]?.lineId,
          offeredQty: 2,
          unitPrice: 500,
          lineTotal: 1000,
          leadTimeDays: null,
          notes: null,
        },
      ],
      quotationFile: {
        ...file,
        uploadedAt: row?.uploadedAt.toISOString(),
        scanStatus: 'unscanned',
      },
      withdrawnAt: null,
      withdrawnByUserId: null,
      withdrawReason: null,
      settledAt: null,
      version: 0,
      availableActions: ['edit', 'replaceFile', 'withdraw'].map((key) => ({
        key,
        permission: EDIT,
        enabled: true,
        reason: null,
      })),
    });
    expect(await list(rfq)).toEqual([quotation]);

    // In piasters, whole; and the RFQ is as it was but for its version (the touch-write).
    const [stored] = await storedOf(rfq);
    expect(stored).toMatchObject({
      adjustmentMinor: -570,
      taxMinor: 14_070,
      totalMinor: 214_000,
      validUntil: new Date('2099-06-30T00:00:00.000Z'),
      lines: [{ lineTotalMinor: 100_500 }, { lineTotalMinor: 100_000 }],
    });
    const after = await readRfq(rfq.id);
    expect(after).toEqual({ ...rfq, version: rfq.version + 1 });

    const rows = await trail('quotation', quotation.id);
    expect(rows.map((entry) => [entry.action, String(entry.actor.userId)])).toEqual([
      ['create', officer.id],
    ]);
    expect(rows[0]?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'total', new: 2140 }),
        expect.objectContaining({ field: 'supplier', new: first?.code }),
      ]),
    );
    expect((await trail('rfq', rfq.id)).map((entry) => entry.action)).toEqual([
      'create',
      'update',
      'statusChange',
    ]);
  });

  it('keeps the supplier as they were that day, whatever the register says later', async () => {
    const rfq = await issued();
    const mine = await supplier({ taxNumber: '900-100-200' });
    await AdministrationRfqModel.collection.updateOne(
      { _id: new Types.ObjectId(rfq.id) },
      { $set: { 'invitedSuppliers.0.supplierId': new Types.ObjectId(mine.id) } },
    );
    const quotation = await recorded(rfq, 0, { supplierId: mine.id });
    answered(
      await as(world.adminToken).patch(`/suppliers/${mine.id}`, {
        version: mine.version,
        name: { ar: 'اسم جديد', en: 'New name' },
        taxNumber: null,
      }),
      200,
    );
    expect((await readBack(quotation))?.supplier).toMatchObject({
      name: mine.name,
      taxNumber: '900-100-200',
    });
  });

  it('one invited whom the register does not hold is 404, and nothing is written', async () => {
    const rfq = await issued();
    const gone = new Types.ObjectId();
    await AdministrationRfqModel.collection.updateOne(
      { _id: new Types.ObjectId(rfq.id) },
      { $set: { 'invitedSuppliers.0.supplierId': gone } },
    );
    const body = offer(rfq, await uploaded(rfq), { supplierId: String(gone) });
    refused(await record(officer, rfq, body), 404, 'NOT_FOUND');
    expect(await storedOf(rfq)).toEqual([]);
  });

  it('takes a body’s known fields within their bounds, and nothing else: 400', async () => {
    const rfq = await issued();
    const fileId = await uploaded(rfq);
    const line = { rfqLineId: rfq.lines[0]?.lineId, offeredQty: 10, unitPrice: 100.5 };
    for (const over of [
      { supplierId: 'x' },
      { fileId: undefined },
      { validUntil: undefined },
      { validUntil: '2026-02-30' },
      { currency: undefined },
      { currency: 'USD' },
      { tax: undefined },
      { tax: -1 },
      { total: 1145.701 },
      { lines: [] },
      { lines: [{ ...line, offeredQty: 0 }] },
      { lines: [{ ...line, offeredQty: 1.5 }] },
      { lines: [{ ...line, unitPrice: -1 }] },
      { lines: [{ ...line, lineTotal: 1005 }] },
      { lines: [{ ...line, leadTimeDays: 366 }] },
      { status: 'selected' },
      { receivedAt: '2026-01-01T00:00:00.000Z' },
      { branchId: world.branchBId },
    ]) {
      const res = await record(officer, rfq, offer(rfq, fileId, over));
      expect(res.status, JSON.stringify(over)).toBe(400);
      expect(refusal(res).code).toBe('VALIDATION_FAILED');
    }
    expect(await list(rfq)).toEqual([]);
    expect(await storedRfq(rfq.id)).toMatchObject({ __v: rfq.version });
  });

  it('is judged beside its RFQ, every failed rule at once: 422, and nothing is written', async () => {
    const rfq = await issued();
    const other = await issued();
    const [paperLine, tonerLine] = rfq.lines.map((line) => line.lineId);
    refused(
      await record(
        officer,
        rfq,
        offer(rfq, await uploaded(other), {
          supplierId: stranger.id,
          adjustment: 10,
          lines: [
            { rfqLineId: paperLine, offeredQty: 11, unitPrice: 1 },
            { rfqLineId: other.lines[0]?.lineId, offeredQty: 1, unitPrice: 1 },
            { rfqLineId: paperLine, offeredQty: 1, unitPrice: 1 },
            { rfqLineId: tonerLine, offeredQty: 4, unitPrice: 250 },
          ],
        }),
      ),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      [
        'supplierId:notInvited',
        'lines.0.offeredQty:qtyTooLarge',
        'lines.1.rfqLineId:unknownLine',
        'lines.2.rfqLineId:duplicateLine',
        'total:mismatch',
        'notes:required',
        'fileId:wrongFile',
      ],
    );
    // Figures the body's own bounds allow, past what the shared money helpers can hold.
    refused(
      await record(
        officer,
        rfq,
        offer(rfq, await uploaded(rfq), {
          lines: [{ rfqLineId: paperLine, offeredQty: 10, unitPrice: MONEY_MAX_AMOUNT }],
        }),
      ),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      ['lines.0.unitPrice:tooLarge'],
    );
    expect(await storedOf(rfq)).toEqual([]);
  });

  it('takes the whole of a line merged from many requests, above what one of them may ask', async () => {
    const rfq = await issued();
    await AdministrationRfqModel.collection.updateOne(
      { _id: new Types.ObjectId(rfq.id) },
      { $set: { 'lines.0.qty': 1_600_000 } },
    );
    const whole = (offeredQty: number) => ({
      lines: [{ rfqLineId: rfq.lines[0]?.lineId, offeredQty, unitPrice: 0.5 }],
      tax: 0,
      total: offeredQty / 2,
    });
    refused(
      await record(officer, rfq, offer(rfq, await uploaded(rfq), whole(1_600_001))),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      ['lines.0.offeredQty:qtyTooLarge'],
    );
    expect(await recorded(rfq, 0, whole(1_600_000))).toMatchObject({ total: 800_000 });
  });

  it('is taken as it came in, and pinned as such: one past its validity, and a retired supplier’s', async () => {
    const rfq = await issued();
    const late = await recorded(rfq, 0, { validUntil: '2020-01-31' });
    expect([late.status, late.expired]).toEqual(['received', true]);

    const gone = await supplier();
    await AdministrationRfqModel.collection.updateOne(
      { _id: new Types.ObjectId(rfq.id) },
      { $set: { 'invitedSuppliers.1.supplierId': new Types.ObjectId(gone.id) } },
    );
    answered(
      await as(world.adminToken).patch(`/suppliers/${gone.id}`, {
        isActive: false,
        version: gone.version,
      }),
      200,
    );
    expect((await recorded(rfq, 1, { supplierId: gone.id })).supplier.code).toBe(gone.code);
  });
});

describe('the file a quotation stands on (P3 plan §4.3)', () => {
  it('takes PDF and images within 20 MB, under its one field: else 422 or 400, and stores nothing', async () => {
    const rfq = await issued();
    refused(
      await uploadAs(officer, rfq, {
        buffer: Buffer.from('docx-bytes'),
        filename: 'offer.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      422,
      'FILE_TYPE_NOT_ALLOWED',
    );
    // Over the category's limit, and under the upload's own cap.
    const large = { ...pdf(), buffer: Buffer.alloc(21 * 1024 * 1024, 1) };
    refused(await uploadAs(officer, rfq, large), 422, 'FILE_TOO_LARGE');
    refused(
      await as(officer.token).post(`/rfqs/${rfq.id}/quotations/file`, {}),
      400,
      'VALIDATION_FAILED',
      ['file:REQUIRED'],
    );
    refused(
      await as(officer.token).upload(
        `/rfqs/${rfq.id}/quotations/file`,
        { supplierId: suppliers[0]?.id ?? '' },
        pdf(),
      ),
      400,
      'VALIDATION_FAILED',
    );
    for (const parts of [['paper'], ['file', 'file']]) {
      refused(
        await misfiled(officer, `/rfqs/${rfq.id}/quotations/file`, ...parts),
        400,
        'VALIDATION_FAILED',
        ['file:INVALID'],
      );
    }
    expect(await filesUnder(rfq)).toEqual([]);
  });

  it('refuses another RFQ’s file, another category’s, a replaced version, an archived, a deleted and a blocked one', async () => {
    const rfq = await issued();
    const papers = await FileCategoryModel.findOne({ key: 'administration-supplier-documents' })
      .lean()
      .exec();
    expect(papers, 'the suppliers’ papers have a category of their own').not.toBeNull();
    for (const [set, problem] of [
      [{ 'entityRef.entityId': String(new Types.ObjectId()) }, 'wrongFile'],
      [{ categoryId: papers?._id }, 'wrongFile'],
      [{ isLatest: false }, 'wrongFile'],
      [{ status: 'archived' }, 'fileUnavailable'],
      [{ isDeleted: true, deletedAt: new Date() }, 'fileUnavailable'],
      [{ scanStatus: 'blocked' }, 'fileBlocked'],
    ] as const) {
      const fileId = await uploaded(rfq);
      await setFile(fileId, set);
      refused(
        await record(officer, rfq, offer(rfq, fileId)),
        422,
        'ADMINISTRATION_TRANSITION_BLOCKED',
        [`fileId:${problem}`],
      );
    }
    refused(
      await record(officer, rfq, offer(rfq, String(new Types.ObjectId()))),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      ['fileId:fileUnavailable'],
    );
    expect(await storedOf(rfq)).toEqual([]);
  });

  it('takes one still being scanned (OD-76 A), sends no byte of it before, and logs no reading (P3Q-6)', async () => {
    const rfq = await issued();
    const file = pdf('قيد الفحص');
    const { fileId } = answered<AdministrationQuotationUploadDto>(
      await uploadAs(officer, rfq, file),
      201,
    );
    await setFile(fileId, { scanStatus: 'pending' });
    const quotation = await recorded(rfq, 0, { fileId });
    expect(quotation.quotationFile.scanStatus).toBe('pending');
    refused(await as(officer.token).get(`${path(quotation)}/file`), 422, 'FILE_SCAN_PENDING');

    await setFile(fileId, { scanStatus: 'blocked' });
    expect((await readBack(quotation))?.quotationFile.scanStatus).toBe('blocked');
    refused(await as(officer.token).get(`${path(quotation)}/file`), 422, 'FILE_BLOCKED');

    await setFile(fileId, { scanStatus: 'clean' });
    const before = await AuditLogModel.countDocuments({}).exec();
    const res = await bytes(officer, quotation);
    expect(res.status).toBe(200);
    expect(Buffer.compare(res.body as Buffer, file.buffer)).toBe(0);
    expect(res.headers).toMatchObject({
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      'cache-control': 'private, no-store',
    });
    expect(await AuditLogModel.countDocuments({}).exec()).toBe(before);

    await setFile(fileId, { status: 'archived' });
    expect((await readBack(quotation))?.quotationFile.scanStatus).toBeNull();
    refused(await as(officer.token).get(`${path(quotation)}/file`), 404, 'NOT_FOUND');
    // Another RFQ's quotation is not found under this one.
    const other = await issued();
    refused(
      await as(officer.token).get(`/rfqs/${other.id}/quotations/${quotation.id}/file`),
      404,
      'NOT_FOUND',
    );
  });

  it('accepted, and pinned as such: `.edit` beside the platform’s own file key changes it there while the offers are compared, and Files audits it; once the RFQ is cancelled, no key does (§1.4 item 15)', async () => {
    const holder = await world.person('files', [VIEW, EDIT, ...FILE_KEYS], 'organization');
    const rfq = await issued();
    const quotation = await recorded(rfq);
    const { fileId } = quotation.quotationFile;
    await closed(rfq);
    // The module's own route refuses what the platform's, which knows no slot, lets through.
    refused(await replace(holder, quotation), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      'quotationFile:frozen',
    ]);
    const replaced = answered<{ id: string }>(
      await request(world.app)
        .post(`/api/v1/platform/files/${fileId}/replace`)
        .set('Authorization', `Bearer ${holder.token}`)
        .attach('file', pdf().buffer, { ...pdf() }),
      201,
    );
    expect((await readBack(quotation))?.quotationFile.fileId, 'the quotation keeps its own').toBe(
      fileId,
    );
    const rows = await AuditLogModel.find({ 'entityRef.entityId': replaced.id }).lean().exec();
    expect(rows.map((row) => [row.action, String(row.actor.userId)])).toEqual([
      ['update', holder.id],
    ]);
    // Once the RFQ has ended, those keys change nothing of it, nor do they beside `.award`.
    await acted('cancel', rfq, { reason: 'ألغي الاحتياج' });
    const awarder = await world.person('files-award', [VIEW, AWARD, ...FILE_KEYS], 'organization');
    for (const who of [holder, awarder]) await untouchedByPlatform(who, rfq);
  });

  it('accepted, and pinned as such: a file the platform moves into the quotations’ category backs a quotation whatever its type, one it moves out takes its next version by the other category’s rules, and Files audits each move (§1.4 item 15)', async () => {
    const holder = await world.person(
      'files-moved',
      [VIEW, EDIT, 'file.create', 'file.edit'],
      'organization',
    );
    const rfq = await issued();
    const [quotations, notes] = await Promise.all([
      FileCategoryModel.findOne({ key: CATEGORY }).lean().exec(),
      FileCategoryModel.create({
        key: 'spec-notes',
        name: { ar: 'ملاحظات', en: 'Notes' },
        allowedMimeTypes: ['text/plain'],
        maxSizeMb: 1,
      }),
    ]);
    const note = { filename: 'note.txt', contentType: 'text/plain' };
    const filed = (categoryId: unknown) =>
      request(world.app)
        .post('/api/v1/platform/files')
        .set('Authorization', `Bearer ${holder.token}`)
        .field({
          moduleId: 'administration',
          entityType: 'rfq',
          entityId: rfq.id,
          categoryId: String(categoryId),
        })
        .attach('file', Buffer.from('a note'), note);
    // The category's own rule stops the type at the door.
    refused(await filed(quotations?._id), 422, 'FILE_TYPE_NOT_ALLOWED');
    const { id } = answered<{ id: string }>(await filed(notes._id), 201);
    refused(await record(officer, rfq, offer(rfq, id)), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      'fileId:wrongFile',
    ]);
    // Files' own edit asks for the keys and the RFQ's answer, and for neither the type nor the size.
    const moved = async (fileId: string, categoryId: unknown): Promise<void> => {
      const stored = await FileModel.findById(fileId).lean().exec();
      answered(
        await request(world.app)
          .patch(`/api/v1/platform/files/${fileId}`)
          .set('Authorization', `Bearer ${holder.token}`)
          .send({ version: stored?.__v, categoryId: String(categoryId) }),
        200,
      );
      const last = await AuditLogModel.findOne({ 'entityRef.entityId': fileId })
        .sort({ _id: -1 })
        .lean()
        .exec();
      expect([last?.action, String(last?.actor.userId)]).toEqual(['update', holder.id]);
    };
    await moved(id, quotations?._id);
    const quotation = await recorded(rfq, 0, { fileId: id });
    expect(quotation.quotationFile).toMatchObject({ fileId: id, mime: 'text/plain' });

    // The other way: the module's own replacement is judged by the category its file is now in.
    const other = await recorded(rfq, 1);
    const paper = { buffer: Buffer.from('a note'), ...note };
    refused(await replace(officer, other, paper), 422, 'FILE_TYPE_NOT_ALLOWED');
    await moved(other.quotationFile.fileId, notes._id);
    const next = answered<AdministrationQuotationDto>(await replace(officer, other, paper), 200);
    expect(next.quotationFile.mime).toBe('text/plain');
  });
});

describe('one quotation that stands per supplier, and one per file (P3 plan §6.4)', () => {
  it('a second for the supplier, or a file that backs another, is 409; a withdrawal makes room for both', async () => {
    const rfq = await issued();
    const first = await recorded(rfq);
    const { fileId } = first.quotationFile;
    refused(
      await record(officer, rfq, offer(rfq, await uploaded(rfq))),
      409,
      'ADMINISTRATION_DUPLICATE',
      ['supplierId:duplicate'],
    );
    refused(
      await record(officer, rfq, offer(rfq, fileId, { supplierId: suppliers[1]?.id })),
      409,
      'ADMINISTRATION_DUPLICATE',
      ['fileId:duplicate'],
    );
    expect(await storedRfq(rfq.id)).toMatchObject({ __v: rfq.version + 1 });

    const gone = answered<AdministrationQuotationDto>(await withdraw(officer, first), 200);
    const again = await recorded(rfq, 0, { fileId });
    expect((await list(rfq)).map((one) => [one.id, one.status])).toEqual([
      [gone.id, 'withdrawn'],
      [again.id, 'received'],
    ]);
  });
});

describe('a quotation corrected (P3 plan §4.2)', () => {
  it('keeps what the body leaves out, counts its totals again, and says what changed', async () => {
    const rfq = await issued();
    const before = await recorded(rfq, 0, {
      notes: 'كما ورد',
      deliveryTerms: 'التسليم بالفرع',
      paymentTerms: 'آجل 30 يومًا',
    });
    const after = answered<AdministrationQuotationDto>(
      await edit(officer, before, {
        validUntil: '2099-12-31',
        deliveryTerms: 'التسليم بالمخزن',
        paymentTerms: null,
        lines: [{ rfqLineId: rfq.lines[1]?.lineId, offeredQty: 4, unitPrice: 250 }],
        tax: 0,
        total: 1000,
      }),
      200,
    );
    expect(await readBack(before)).toEqual(after);
    expect(after).toEqual({
      ...before,
      validUntil: '2099-12-31',
      deliveryTerms: 'التسليم بالمخزن',
      paymentTerms: null,
      tax: 0,
      total: 1000,
      lines: [
        {
          lineId: after.lines[0]?.lineId,
          rfqLineId: rfq.lines[1]?.lineId,
          offeredQty: 4,
          unitPrice: 250,
          lineTotal: 1000,
          leadTimeDays: null,
          notes: null,
        },
      ],
      version: 1,
    });
    expect(await storedRfq(rfq.id)).toMatchObject({ status: 'issued', __v: rfq.version + 2 });
    const rows = await trail('quotation', before.id);
    expect(rows.map((row) => row.action)).toEqual(['create', 'update']);
    expect(rows[1]?.changes.map((change) => change.field).sort()).toEqual([
      'deliveryTerms',
      'lines',
      'paymentTerms',
      'tax',
      'total',
      'validUntil',
    ]);
    expect(rows[1]?.changes).toEqual(
      expect.arrayContaining([
        { field: 'deliveryTerms', old: 'التسليم بالفرع', new: 'التسليم بالمخزن' },
        { field: 'paymentTerms', old: 'آجل 30 يومًا', new: null },
      ]),
    );
    // A save of the same facts is a write all the same: it raises the RFQ's version, which its signal
    // tells (`quotation-audit.spec.ts`), and leaves no row. Lines it does not send keep their ids.
    const same = answered<AdministrationQuotationDto>(await edit(officer, after, { tax: 0 }), 200);
    expect(same).toEqual({ ...after, version: 2 });
    expect(await trail('quotation', before.id)).toHaveLength(2);
    expect(await storedRfq(rfq.id)).toMatchObject({ __v: rfq.version + 3 });
  });

  it('is judged as it would stand: the note under a stored adjustment is not cleared alone', async () => {
    const rfq = await issued();
    const quotation = await recorded(rfq, 0, { adjustment: 4.3, total: 1150, notes: 'توصيل' });
    refused(
      await edit(officer, quotation, { notes: null }),
      422,
      'ADMINISTRATION_TRANSITION_BLOCKED',
      ['notes:required'],
    );
    refused(await edit(officer, quotation, { tax: 0 }), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      'total:mismatch',
    ]);
    const cleared = answered<AdministrationQuotationDto>(
      await edit(officer, quotation, { notes: null, adjustment: null, total: 1145.7 }),
      200,
    );
    expect(cleared).toMatchObject({ adjustment: 0, notes: null, total: 1145.7 });
  });

  it('changes neither its supplier nor its file, and holds the version it was read at', async () => {
    const rfq = await issued();
    const quotation = await recorded(rfq);
    for (const body of [
      { supplierId: suppliers[1]?.id },
      { fileId: quotation.quotationFile.fileId },
      { version: undefined },
      { validUntil: null },
      { currency: 'USD' },
    ]) {
      refused(await edit(officer, quotation, body), 400, 'VALIDATION_FAILED');
    }
    answered(await edit(officer, quotation, { supplierQuoteRef: 'أ' }), 200);
    refused(await edit(officer, quotation, { supplierQuoteRef: 'ب' }), 409, 'STALE_DOCUMENT');
    refused(await withdraw(officer, quotation), 409, 'STALE_DOCUMENT');
    refused(await replace(officer, quotation), 409, 'STALE_DOCUMENT');
    expect(await filesUnder(rfq), 'the refused replacement stored nothing').toHaveLength(1);
  });
});

describe('its file replaced (P3 plan §4.2)', () => {
  it('names the new version while bidding is open, and keeps the old one in Files', async () => {
    const rfq = await issued();
    const before = await recorded(rfq);
    const file = pdf('معدل');
    const after = answered<AdministrationQuotationDto>(await replace(officer, before, file), 200);
    expect(after).toEqual({
      ...before,
      quotationFile: {
        fileId: after.quotationFile.fileId,
        fileName: file.filename,
        mime: 'application/pdf',
        size: file.buffer.length,
        uploadedAt: after.quotationFile.uploadedAt,
        scanStatus: 'unscanned',
      },
      version: 1,
    });
    const versions = await filesUnder(rfq);
    expect(versions.map((row) => [String(row._id), row.isLatest, row.isDeleted])).toEqual([
      [before.quotationFile.fileId, false, false],
      [after.quotationFile.fileId, true, false],
    ]);
    expect(String(versions[0]?.groupId)).toBe(String(versions[1]?.groupId));
    expect(Buffer.compare((await bytes(officer, after)).body as Buffer, file.buffer)).toBe(0);
    expect((await trail('quotation', before.id)).at(-1)).toMatchObject({
      action: 'update',
      changes: [
        {
          field: 'quotationFile',
          old: { fileId: before.quotationFile.fileId },
          new: { fileId: after.quotationFile.fileId, fileName: file.filename },
        },
      ],
    });
  });

  it('once bidding is closed is frozen, and one found infected is the exception', async () => {
    const rfq = await issued();
    const quotation = await recorded(rfq);
    await closed(rfq);
    expect(actsOf(await readBack(quotation))).toEqual(['withdraw:on']);
    refused(await replace(officer, quotation), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      'quotationFile:frozen',
    ]);
    expect(await filesUnder(rfq), 'no byte was stored').toHaveLength(1);

    await setFile(quotation.quotationFile.fileId, { scanStatus: 'blocked' });
    expect(actsOf(await readBack(quotation))).toEqual(['replaceFile:on', 'withdraw:on']);
    const after = answered<AdministrationQuotationDto>(await replace(officer, quotation), 200);
    expect(after.quotationFile.scanStatus).toBe('unscanned');
    // The new file is healthy, so it is frozen in its turn.
    expect(actsOf(after)).toEqual(['withdraw:on']);
  });

  it.each([
    ['archived', { status: 'archived' }],
    ['deleted', { isDeleted: true, deletedAt: new Date() }],
  ])(
    'one %s in Files since takes no new version: shown disabled, refused by name, and the offer recorded again',
    async (_what, set) => {
      const rfq = await issued();
      const quotation = await recorded(rfq);
      await setFile(quotation.quotationFile.fileId, set);
      const seen = await readBack(quotation);
      expect(seen?.quotationFile.scanStatus).toBeNull();
      expect(actsOf(seen)).toEqual(['edit:on', 'replaceFile:fileUnavailable', 'withdraw:on']);
      refused(await replace(officer, quotation), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
        'quotationFile:fileUnavailable',
      ]);
      answered(await withdraw(officer, quotation), 200);
      expect((await recorded(rfq)).status).toBe('received');
    },
  );

  it('asks for the file and the version: 400', async () => {
    const quotation = await recorded(await issued());
    const at = `${path(quotation)}/file`;
    refused(await as(officer.token).upload(at, {}, pdf()), 400, 'VALIDATION_FAILED');
    refused(await as(officer.token).upload(at, { version: 'x' }, pdf()), 400, 'VALIDATION_FAILED');
    refused(await as(officer.token).post(at, { version: 0 }), 400, 'VALIDATION_FAILED', [
      'file:REQUIRED',
    ]);
    refused(await misfiled(officer, at, 'paper'), 400, 'VALIDATION_FAILED', ['file:INVALID']);
  });
});

describe('a withdrawal (Q2)', () => {
  it('gives its reason, keeps what the offer said, and is final', async () => {
    const rfq = await issued();
    const quotation = await recorded(rfq);
    refused(await withdraw(officer, quotation, null), 422, 'ADMINISTRATION_REASON_REQUIRED', [
      'reason:required',
    ]);
    const gone = answered<AdministrationQuotationDto>(
      await withdraw(officer, quotation, 'اعتذر المورد'),
      200,
    );
    expect(gone).toEqual({
      ...quotation,
      status: 'withdrawn',
      withdrawnAt: gone.withdrawnAt,
      withdrawnByUserId: officer.id,
      withdrawReason: 'اعتذر المورد',
      version: 1,
      availableActions: [],
    });
    expect(gone.withdrawnAt).not.toBeNull();
    expect((await trail('quotation', quotation.id)).at(-1)).toMatchObject({
      action: 'statusChange',
      changes: [
        { field: 'status', old: 'received', new: 'withdrawn' },
        { field: 'reason', old: null, new: 'اعتذر المورد' },
      ],
    });
    // Before the version: the act is not defined from here at all.
    for (const res of [
      await withdraw(officer, quotation),
      await edit(officer, quotation, { tax: 0 }),
      await replace(officer, quotation),
    ]) {
      refused(res, 422, 'ADMINISTRATION_INVALID_TRANSITION', ['status:withdrawn']);
    }
    // Its paper is still there to read.
    expect((await bytes(officer, gone)).status).toBe(200);
  });

  it('is allowed while the offers are compared, when nothing else of it is', async () => {
    const rfq = await issued();
    const quotation = await recorded(rfq);
    await closed(rfq);
    refused(
      await edit(officer, quotation, { supplierQuoteRef: 'أ' }),
      422,
      'ADMINISTRATION_INVALID_TRANSITION',
      ['status:evaluating'],
    );
    expect(
      answered<AdministrationQuotationDto>(await withdraw(officer, quotation), 200).status,
    ).toBe('withdrawn');
    // Its supplier may not come back: bidding is closed.
    refused(
      await record(officer, rfq, offer(rfq, quotation.quotationFile.fileId)),
      422,
      'ADMINISTRATION_INVALID_TRANSITION',
      ['status:evaluating'],
    );
  });
});

describe('the RFQ’s status decides first (P3 plan §4.2)', () => {
  it('a draft takes no file and no quotation, and an RFQ that ended changes none of its own', async () => {
    const rfq = await issued();
    const quotation = await recorded(rfq);
    const spare = await uploaded(rfq);
    const plant = (status: string) =>
      AdministrationRfqModel.collection.updateOne(
        { _id: new Types.ObjectId(rfq.id) },
        { $set: { status } },
      );
    const stored = await filesUnder(rfq);
    for (const status of ['draft', 'evaluating', 'awarded', 'cancelled']) {
      await plant(status);
      for (const res of [
        await uploadAs(officer, rfq),
        await record(officer, rfq, offer(rfq, spare, { supplierId: suppliers[1]?.id })),
        await edit(officer, quotation, { version: 9 }),
      ]) {
        refused(res, 422, 'ADMINISTRATION_INVALID_TRANSITION', [`status:${status}`]);
      }
    }
    for (const status of ['draft', 'awarded', 'cancelled']) {
      await plant(status);
      expect(actsOf(await readBack(quotation)), status).toEqual([]);
      refused(await withdraw(officer, quotation), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
        `status:${status}`,
      ]);
      refused(await replace(officer, quotation), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
        `status:${status}`,
      ]);
    }
    expect(await filesUnder(rfq)).toEqual(stored);
    expect((await storedOf(rfq)).map((one) => [one.status, one.__v])).toEqual([['received', 0]]);
  });
});

describe('who reads and who writes (P3 plan §4.2; design §7.2)', () => {
  let rfq: AdministrationRfqDetailDto;
  let quotation: AdministrationQuotationDto;
  let fileId: string;
  const atA = (): Placement => ({ branchId: world.branchAId, departmentId: deptA });

  /** The five writes, each complete, so that nothing but the caller's reach refuses them. */
  const writes = (who: { token: string }) => [
    uploadAs(who, rfq),
    record(who, rfq, offer(rfq, fileId, { supplierId: suppliers[1]?.id })),
    edit(who, quotation, { supplierQuoteRef: 'أ' }),
    replace(who, quotation),
    withdraw(who, quotation),
  ];
  const reads = (who: { token: string }) => [
    as(who.token).get(`/rfqs/${rfq.id}/quotations`),
    as(who.token).get(`${path(quotation)}/file`),
  ];

  beforeAll(async () => {
    rfq = await issued();
    quotation = await recorded(rfq);
    fileId = await uploaded(rfq);
  });

  afterEach(async () => {
    expect(await filesUnder(rfq), 'no refused upload stored a file').toHaveLength(2);
    expect((await storedOf(rfq)).map((one) => [one.status, one.__v])).toEqual([['received', 0]]);
  });

  it('no key of the module is 403 on every route, and nobody signed in is 401', async () => {
    const outsider = { token: world.outsiderToken };
    for (const answer of [...writes(outsider), ...reads(outsider)]) {
      refused(await answer, 403, 'FORBIDDEN');
    }
    const open = await request(world.app).get(`/api/v1/administration/rfqs/${rfq.id}/quotations`);
    expect(open.status).toBe(401);
  });

  it('another branch’s buyer finds no such RFQ: 404 on every route', async () => {
    const buyerB = await world.person('buyer-b', BUYER_KEYS, 'branch', {
      branchId: world.branchBId,
      departmentId: deptB,
    });
    for (const answer of [...writes(buyerB), ...reads(buyerB)]) {
      refused(await answer, 404, 'NOT_FOUND');
    }
  });

  it('`.view` alone reads the prices and the paper, writes nothing and is offered no act', async () => {
    const reader = await world.person('reader', [VIEW], 'branch', atA());
    const [seen] = await list(rfq, reader);
    expect([seen?.id, seen?.total, actsOf(seen)]).toEqual([quotation.id, 1145.7, []]);
    expect((await bytes(reader, quotation)).status).toBe(200);
    for (const answer of writes(reader)) refused(await answer, 403, 'FORBIDDEN');
  });

  it('a department’s grant reads its branch’s and writes none: 403, its acts shown out of reach', async () => {
    const clerk = await world.person('clerk', BUYER_KEYS, 'department', atA());
    const [seen] = await list(rfq, clerk);
    expect(actsOf(seen)).toEqual([
      'edit:outOfReach',
      'replaceFile:outOfReach',
      'withdraw:outOfReach',
    ]);
    const read = answered<AdministrationRfqDetailDto>(
      await as(clerk.token).get(`/rfqs/${rfq.id}`),
      200,
    );
    expect(actsOf(read)).toEqual([
      'recordQuotation:outOfReach',
      'closeBidding:outOfReach',
      'cancel:outOfReach',
    ]);
    for (const answer of writes(clerk)) refused(await answer, 403, 'FORBIDDEN');
  });

  it('the top bar narrows the officer to the branch it names', async () => {
    const elsewhere = as(officer.token, world.branchBId);
    refused(await elsewhere.get(`/rfqs/${rfq.id}/quotations`), 404, 'NOT_FOUND');
    refused(
      await elsewhere.patch(path(quotation), { version: quotation.version }),
      404,
      'NOT_FOUND',
    );
  });

  it('a quotation is found under its own RFQ alone: 404 under another, for each act', async () => {
    const other = { ...quotation, rfqId: (await issued()).id };
    for (const res of [
      await edit(officer, other, { supplierQuoteRef: 'أ' }),
      await replace(officer, other),
      await withdraw(officer, other),
      await as(officer.token).get(`${path(other)}/file`),
    ]) {
      refused(res, 404, 'NOT_FOUND');
    }
    refused(
      await as(officer.token).get(`/rfqs/${String(new Types.ObjectId())}/quotations`),
      404,
      'NOT_FOUND',
    );
  });
});

describe('a writer who may not read (P3 plan §4.2, step 10)', () => {
  it('`.edit` without `.view` writes, and is answered 204 with no body', async () => {
    const rfq = await issued();
    const editor = await world.person('editor', [EDIT], 'branch', {
      branchId: world.branchAId,
      departmentId: deptA,
    });
    const { fileId } = answered<AdministrationQuotationUploadDto>(await uploadAs(editor, rfq), 201);
    const at = async (): Promise<Read> => {
      const [one] = await list(rfq);
      if (one === undefined) throw new Error('the quotation stands');
      return one;
    };
    for (const write of [
      () => record(editor, rfq, offer(rfq, fileId)),
      async () => edit(editor, await at(), { supplierQuoteRef: 'أ' }),
      async () => replace(editor, await at()),
      async () => withdraw(editor, await at()),
    ]) {
      const res = await write();
      expect([res.status, res.text]).toEqual([204, '']);
    }
    expect((await list(rfq)).map((one) => [one.status, one.version])).toEqual([['withdrawn', 3]]);
    refused(await as(editor.token).get(`/rfqs/${rfq.id}/quotations`), 403, 'FORBIDDEN');
  });
});

describe('the RFQ’s cancel settles what is in hand (Q4; P3 plan §4.2)', () => {
  it.each(['issued', 'evaluating'] as const)(
    'from %s: every offer still in hand was not chosen, a withdrawn one stays withdrawn, and each says so in its trail',
    async (from) => {
      const rfq = await issued();
      const [first, second, third] = [
        await recorded(rfq, 0, { validUntil: '2020-01-31' }),
        await recorded(rfq, 1),
        await recorded(rfq, 2),
      ];
      answered(await withdraw(officer, third), 200);
      if (from === 'evaluating') await closed(rfq);
      // Someone else ends the RFQ than the officer who recorded: the settlement is stamped as theirs.
      const canceller = { token: world.adminToken };
      const ended = answered<AdministrationRfqDetailDto>(
        await act(canceller, 'cancel', await readRfq(rfq.id), { reason: 'ألغي الاحتياج' }),
        200,
      );
      expect(ended.status).toBe('cancelled');
      expect((await storedOf(rfq)).map((one) => String(one.updatedBy))).toEqual([
        world.adminId,
        world.adminId,
        officer.id,
      ]);

      const after = await list(rfq);
      expect(after.map((one) => [one.id, one.status, one.settledAt, one.version])).toEqual([
        [first.id, 'notSelected', ended.cancelledAt, 1],
        [second.id, 'notSelected', ended.cancelledAt, 1],
        [third.id, 'withdrawn', null, 1],
      ]);
      expect(after.map(actsOf)).toEqual([[], [], []]);
      for (const { id } of [first, second]) {
        expect((await trail('quotation', id)).at(-1)).toMatchObject({
          action: 'statusChange',
          changes: [{ field: 'status', old: 'received', new: 'notSelected' }],
        });
      }
      expect((await trail('quotation', third.id)).at(-1)).toMatchObject({
        changes: expect.arrayContaining([expect.objectContaining({ new: 'withdrawn' })]) as unknown,
      });
      expect((await trail('rfq', rfq.id)).filter((row) => row.action === 'cancel')).toHaveLength(1);
    },
  );

  it('one settled reads as it stood that day, expired or not, whatever today is (P3 plan §7.6)', async () => {
    const rfq = await issued();
    const quotation = await recorded(rfq, 0, { validUntil: '2020-01-31' });
    await acted('cancel', rfq, { reason: 'ألغي الاحتياج' });
    // That day is Cairo's, two hours ahead of UTC in winter: its midnight is 22:00Z the day before.
    for (const [settledAt, expired] of [
      ['2020-01-31T10:00:00.000Z', false],
      ['2020-01-31T21:30:00.000Z', false],
      ['2020-01-31T22:30:00.000Z', true],
      ['2020-02-01T10:00:00.000Z', true],
    ] as const) {
      await AdministrationQuotationModel.collection.updateOne(
        { _id: new Types.ObjectId(quotation.id) },
        { $set: { settledAt: new Date(settledAt) } },
      );
      expect((await readBack(quotation))?.expired, settledAt).toBe(expired);
    }
  });

  it('does both or neither: a settlement that fails leaves the RFQ as it was', async () => {
    const rfq = await issued();
    const quotation = await recorded(rfq);
    const before = await readRfq(rfq.id);
    vi.spyOn(administrationQuotationRepository, 'settle').mockRejectedValueOnce(
      new Error('the settlement failed'),
    );
    expect((await act(officer, 'cancel', before, { reason: 'سبب' })).status).toBe(500);
    expect(await readRfq(rfq.id)).toEqual(before);
    expect((await readBack(quotation))?.status).toBe('received');
    expect((await trail('rfq', rfq.id)).filter((row) => row.action === 'cancel')).toEqual([]);
  });
});

describe('two acts at once (P3 plan §12.2)', () => {
  describe('the close of bidding against a recording', () => {
    it('the close first: the recording is refused, and no offer comes in after it', async () => {
      const rfq = await issued();
      const body = offer(rfq, await uploaded(rfq));
      landAt('quotation.record.beforeWrite', () => closed(rfq));
      refused(await record(officer, rfq, body), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
        'status:evaluating',
      ]);
      expect(await storedOf(rfq)).toEqual([]);
      expect(await storedRfq(rfq.id)).toMatchObject({
        status: 'evaluating',
        __v: rfq.version + 1,
      });
    });

    it('the recording first: the close is asked again, and then takes the offer with it', async () => {
      const rfq = await issued();
      await due(rfq);
      landAt('rfq.closeBidding.beforeWrite', () => recorded(rfq));
      refused(await act(officer, 'close-bidding', rfq), 409, 'STALE_DOCUMENT');
      expect(await storedRfq(rfq.id)).toMatchObject({ status: 'issued', biddingClosedAt: null });
      expect((await acted('close-bidding', rfq)).status).toBe('evaluating');
      expect((await list(rfq)).map((one) => one.status)).toEqual(['received']);
    });
  });

  describe('the close of bidding against a file’s replacement', () => {
    it('the close first: a healthy file is frozen, its new version left to history, and the next starts from that one', async () => {
      const rfq = await issued();
      const quotation = await recorded(rfq);
      landAt('quotation.replaceFile.beforeWrite', () => closed(rfq));
      refused(await replace(officer, quotation), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
        'quotationFile:frozen',
      ]);
      expect(await readBack(quotation)).toMatchObject({
        quotationFile: { fileId: quotation.quotationFile.fileId },
        version: 0,
      });
      const [linked, missed] = await filesUnder(rfq);
      expect([linked?.isLatest, missed?.isLatest]).toEqual([false, true]);

      // Found infected since: the linked file is no longer its group's latest, and is replaced yet.
      await setFile(quotation.quotationFile.fileId, { scanStatus: 'blocked' });
      const after = answered<AdministrationQuotationDto>(await replace(officer, quotation), 200);
      const versions = await filesUnder(rfq);
      expect(versions.map((row) => row.fileVersion)).toEqual([1, 2, 3]);
      expect(after.quotationFile.fileId).toBe(String(versions[2]?._id));
    });

    it('the close first, of a file found infected: the replacement is asked again', async () => {
      const rfq = await issued();
      const quotation = await recorded(rfq);
      await setFile(quotation.quotationFile.fileId, { scanStatus: 'blocked' });
      landAt('quotation.replaceFile.beforeWrite', () => closed(rfq));
      refused(await replace(officer, quotation), 409, 'STALE_DOCUMENT');
      expect(
        answered<AdministrationQuotationDto>(await replace(officer, quotation), 200).version,
      ).toBe(1);
    });

    it('the replacement first: the close is asked again', async () => {
      const rfq = await issued();
      const quotation = await recorded(rfq);
      const before = await readRfq(rfq.id);
      await due(rfq);
      landAt('rfq.closeBidding.beforeWrite', async () => {
        answered(await replace(officer, quotation), 200);
      });
      refused(await act(officer, 'close-bidding', before), 409, 'STALE_DOCUMENT');
      expect(await storedRfq(rfq.id)).toMatchObject({ status: 'issued' });
      expect((await readBack(quotation))?.version).toBe(1);
    });
  });

  describe('two recordings', () => {
    it('for one supplier: the later is 409 on the supplier, by the index, and leaves the RFQ alone', async () => {
      const rfq = await issued();
      const body = offer(rfq, await uploaded(rfq));
      let first: AdministrationQuotationDto | undefined;
      landAt('quotation.record.beforeWrite', async () => {
        first = await recorded(rfq);
      });
      refused(await record(officer, rfq, body), 409, 'ADMINISTRATION_DUPLICATE', [
        'supplierId:duplicate',
      ]);
      expect((await list(rfq)).map((one) => one.id)).toEqual([first?.id]);
      expect(await storedRfq(rfq.id)).toMatchObject({ __v: rfq.version + 1 });
    });

    it('of one file: the later is 409 on the file', async () => {
      const rfq = await issued();
      const fileId = await uploaded(rfq);
      landAt('quotation.record.beforeWrite', () => recorded(rfq, 1, { fileId }));
      refused(await record(officer, rfq, offer(rfq, fileId)), 409, 'ADMINISTRATION_DUPLICATE', [
        'fileId:duplicate',
      ]);
      expect((await list(rfq)).map((one) => one.supplier.supplierId)).toEqual([suppliers[1]?.id]);
    });

    it('sent together for one supplier: exactly one is recorded', async () => {
      const rfq = await issued();
      const bodies = [offer(rfq, await uploaded(rfq)), offer(rfq, await uploaded(rfq))];
      const answers = await Promise.all(bodies.map((body) => record(officer, rfq, body)));
      expect(answers.map((res) => res.status).sort()).toEqual([201, 409]);
      expect(await storedOf(rfq)).toHaveLength(1);
      expect(await storedRfq(rfq.id)).toMatchObject({ __v: rfq.version + 1 });
    });

    it('sent together for three suppliers: all three are, for the RFQ’s version is raised and never asked', async () => {
      const rfq = await issued();
      const quotations = await Promise.all([0, 1, 2].map((i) => recorded(rfq, i)));
      expect(new Set(quotations.map((one) => one.supplier.supplierId)).size).toBe(3);
      expect(await storedRfq(rfq.id)).toMatchObject({ __v: rfq.version + 3 });
    });
  });

  describe('a cancel against a recording', () => {
    it('the cancel first: the recording is refused, and nothing is left unsettled', async () => {
      const rfq = await issued();
      const body = offer(rfq, await uploaded(rfq));
      landAt('quotation.record.beforeWrite', () => acted('cancel', rfq, { reason: 'سبب' }));
      refused(await record(officer, rfq, body), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
        'status:cancelled',
      ]);
      expect(await storedOf(rfq)).toEqual([]);
    });

    it('the recording first: the cancel is asked again, and then settles it', async () => {
      const rfq = await issued();
      landAt('rfq.cancel.beforeWrite', () => recorded(rfq));
      refused(await act(officer, 'cancel', rfq, { reason: 'سبب' }), 409, 'STALE_DOCUMENT');
      expect(await storedRfq(rfq.id)).toMatchObject({ status: 'issued', cancelReason: null });
      expect((await list(rfq)).map((one) => one.status)).toEqual(['received']);
      await acted('cancel', rfq, { reason: 'سبب' });
      expect((await list(rfq)).map((one) => one.status)).toEqual(['notSelected']);
    });
  });

  describe('an edit and a withdrawal, which have no point of their own (P3 plan §1.4 item 13)', () => {
    it('the close first: the edit is refused, and the withdrawal, which it allows, goes through', async () => {
      const rfq = await issued();
      const [first, second] = [await recorded(rfq, 0), await recorded(rfq, 1)];
      landFirst(() => withdraw(officer, second));
      answered(await edit(officer, first, { supplierQuoteRef: 'أ' }), 200);
      const [edited] = await list(rfq);
      if (edited === undefined) throw new Error('the quotation stands');
      landFirst(() => closed(rfq));
      refused(
        await edit(officer, edited, { supplierQuoteRef: 'ب' }),
        422,
        'ADMINISTRATION_INVALID_TRANSITION',
        ['status:evaluating'],
      );
      expect(await readBack(edited)).toMatchObject({ supplierQuoteRef: 'أ', version: 1 });

      const other = await issued();
      const quotation = await recorded(other);
      landFirst(() => closed(other));
      expect(
        answered<AdministrationQuotationDto>(await withdraw(officer, quotation), 200).status,
      ).toBe('withdrawn');
    });

    it('the cancel first: the withdrawal is refused, and the offer stays settled', async () => {
      const rfq = await issued();
      const quotation = await recorded(rfq);
      landFirst(() => acted('cancel', rfq, { reason: 'سبب' }));
      refused(await withdraw(officer, quotation), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
        'status:cancelled',
      ]);
      expect(await readBack(quotation)).toMatchObject({ status: 'notSelected', withdrawnAt: null });
    });

    it('two withdrawals of one quotation: the later finds it withdrawn, for the first reason', async () => {
      const rfq = await issued();
      const quotation = await recorded(rfq);
      landFirst(() => withdraw(officer, quotation, 'السبب الأول'));
      refused(
        await withdraw(officer, quotation, 'السبب الثاني'),
        422,
        'ADMINISTRATION_INVALID_TRANSITION',
        ['status:withdrawn'],
      );
      expect((await readBack(quotation))?.withdrawReason).toBe('السبب الأول');
    });

    it('an edit first: another edit, and a withdrawal, are asked again, and what it corrected stands', async () => {
      const rfq = await issued();
      const quotation = await recorded(rfq);
      const first = { supplierQuoteRef: 'الأول', tax: 0, total: 1005 };
      landFirst(async () => answered(await edit(officer, quotation, first), 200));
      refused(
        await edit(officer, quotation, { supplierQuoteRef: 'الثاني' }),
        409,
        'STALE_DOCUMENT',
      );
      const corrected = await readBack(quotation);
      expect(corrected).toMatchObject({ ...first, version: 1 });
      // The refused edit took its touch of the RFQ back with it.
      expect(await storedRfq(rfq.id)).toMatchObject({ __v: rfq.version + 2 });

      if (corrected === undefined) throw new Error('the quotation stands');
      landFirst(async () => answered(await edit(officer, corrected, { notes: 'مراجع' }), 200));
      refused(await withdraw(officer, corrected), 409, 'STALE_DOCUMENT');
      expect(await readBack(quotation)).toMatchObject({
        status: 'received',
        withdrawReason: null,
        notes: 'مراجع',
        version: 2,
      });
      expect((await trail('quotation', quotation.id)).map((row) => row.action)).toEqual([
        'create',
        'update',
        'update',
      ]);
    });
  });

  describe('a file’s replacement against the quotation’s own acts', () => {
    it('an edit first is asked again, a withdrawal first is final, and neither links the new version', async () => {
      const rfq = await issued();
      const quotation = await recorded(rfq);
      const { fileId } = quotation.quotationFile;
      landAt('quotation.replaceFile.beforeWrite', async () =>
        answered(await edit(officer, quotation, { supplierQuoteRef: 'أ' }), 200),
      );
      refused(await replace(officer, quotation), 409, 'STALE_DOCUMENT');
      const edited = await readBack(quotation);
      expect(edited).toMatchObject({
        supplierQuoteRef: 'أ',
        quotationFile: { fileId },
        version: 1,
      });

      if (edited === undefined) throw new Error('the quotation stands');
      landAt('quotation.replaceFile.beforeWrite', async () =>
        answered(await withdraw(officer, edited), 200),
      );
      refused(await replace(officer, edited), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
        'status:withdrawn',
      ]);
      expect(await readBack(quotation)).toMatchObject({
        status: 'withdrawn',
        quotationFile: { fileId },
        version: 2,
      });
      // Each version stored for nothing stays in Files, as history.
      expect((await filesUnder(rfq)).map((row) => row.fileVersion)).toEqual([1, 2, 3]);
    });
  });

  describe('a cancel that lands before Files is asked, whose authorizer then refuses', () => {
    it('answers the RFQ’s status to a replacement and to an upload, not a key they hold', async () => {
      const rfq = await issued();
      const quotation = await recorded(rfq);
      landFirst(() => acted('cancel', rfq, { reason: 'سبب' }));
      refused(await replace(officer, quotation), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
        'status:cancelled',
      ]);
      expect(await filesUnder(rfq)).toHaveLength(1);

      const other = await issued();
      const upload = fileService.upload.bind(fileService);
      vi.spyOn(fileService, 'upload').mockImplementationOnce(async (...args) => {
        await acted('cancel', other, { reason: 'سبب' });
        return upload(...args);
      });
      refused(await uploadAs(officer, other), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
        'status:cancelled',
      ]);
      expect(await filesUnder(other)).toEqual([]);
    });
  });
});

describe('the comparison of an RFQ’s offers (P3 plan §7.6)', () => {
  it('sets them side by side, line by line, with what each flag raises, and writes nothing', async () => {
    const [cheap, blocked, retired] = [await supplier(), await supplier(), await supplier()];
    const rfq = await issued([cheap, blocked, retired].map((one) => one.id));
    const supplierIds = [cheap, blocked, retired].map((one) => ({ supplierId: one.id }));
    const first = await quoted(rfq, 0, [100, 900], {
      ...supplierIds[0],
      supplierQuoteRef: 'ع-15',
      adjustment: -50,
      notes: 'خصم تقريب',
      tax: 45.5,
      total: 4595.5,
      deliveryTerms: 'بالمقر',
    });
    const second = await quoted(rfq, 0, [90, null], supplierIds[1]);
    const third = await quoted(rfq, 0, [100, 800], {
      ...supplierIds[2],
      lines: [
        { rfqLineId: rfq.lines[0]?.lineId, offeredQty: 6, unitPrice: 100 },
        { rfqLineId: rfq.lines[1]?.lineId, offeredQty: 4, unitPrice: 800, leadTimeDays: 3 },
      ],
      total: 3800,
    });
    const before = await compare(rfq);
    expect(before).toMatchObject({ validQuotations: 3, awardFigures: null, status: 'issued' });

    // Since: one file found infected, and one supplier retired.
    await setFile(second.quotationFile.fileId, { scanStatus: 'blocked' });
    answered(
      await as(world.adminToken).patch(`/suppliers/${retired.id}`, {
        version: retired.version,
        isActive: false,
      }),
      200,
    );
    const read = await closed(rfq);
    const stored = [await storedRfq(rfq.id), await storedOf(rfq), await trail('rfq', rfq.id)];
    const comparison = await compare(rfq);
    expect(comparison).toMatchObject({
      rfqId: rfq.id,
      status: 'evaluating',
      version: read.version,
      validQuotations: 1,
      quotationBands: [{ upTo: null, minimumQuotations: 3 }],
      awardFigures: null,
    });
    const [reams, cartridges] = comparison.lines;
    expect(reams).toMatchObject({
      lineId: rfq.lines[0]?.lineId,
      itemCode: paper.code,
      itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
      unitName: { ar: 'رزمة', en: 'Ream' },
      qty: 10,
    });
    const flags = {
      expired: false,
      fileBlocked: false,
      fileUnavailable: false,
      supplierInactive: false,
      partial: false,
      lowest: false,
      awarded: false,
    };
    const said = (line: AdministrationRfqComparisonLineDto | undefined) =>
      line?.offers.map(({ quotationLineId: _line, supplier: from, ...offered }) => ({
        ...offered,
        supplier: from.code,
      }));
    const figures = { offeredQty: 10, unitPrice: 100, lineTotal: 1000, leadTimeDays: null };
    expect(said(reams)).toEqual([
      { quotationId: first.id, supplier: cheap.code, ...figures, ...flags },
      {
        quotationId: second.id,
        supplier: blocked.code,
        ...figures,
        unitPrice: 90,
        lineTotal: 900,
        ...flags,
        fileBlocked: true,
        // The price to beat, though it may not be chosen.
        lowest: true,
      },
      {
        quotationId: third.id,
        supplier: retired.code,
        ...figures,
        offeredQty: 6,
        lineTotal: 600,
        ...flags,
        supplierInactive: true,
        partial: true,
      },
    ]);
    expect(said(cartridges)?.map((one) => [one.supplier, one.unitPrice, one.lowest])).toEqual([
      [cheap.code, 900, false],
      [retired.code, 800, true],
    ]);
    expect(comparison.quotations.map((one) => [one.quotationId, one.valid])).toEqual([
      [first.id, true],
      [second.id, false],
      [third.id, false],
    ]);
    expect(comparison.quotations[0]).toMatchObject({
      supplier: { supplierId: cheap.id, code: cheap.code },
      supplierQuoteRef: 'ع-15',
      status: 'received',
      validUntil: '2099-06-30',
      deliveryTerms: 'بالمقر',
      paymentTerms: null,
      currency: 'EGP',
      linesTotal: 4600,
      adjustment: -50,
      tax: 45.5,
      total: 4595.5,
    });
    expect([await storedRfq(rfq.id), await storedOf(rfq), await trail('rfq', rfq.id)]).toEqual(
      stored,
    );
  });

  it('answers in every status: the bands and the count until the RFQ ends, then the award’s figures or neither', async () => {
    const rfq = await issued();
    const quotation = await quoted(rfq, 0, [100, 900]);
    const gone = await quoted(rfq, 1, [1, 1]);
    answered(await withdraw(officer, gone), 200);
    const seen: unknown[] = [];
    const look = async (): Promise<void> => {
      const { status, quotations, validQuotations, quotationBands, awardFigures } =
        await compare(rfq);
      // A withdrawn offer is in the quotations' list alone, and its price is no price to beat.
      expect(quotations.map((one) => one.quotationId)).toEqual([quotation.id]);
      seen.push([
        status,
        quotations[0]?.valid,
        validQuotations,
        quotationBands?.length ?? null,
        awardFigures,
      ]);
    };
    await plantRfq(rfq.id, { status: 'draft' });
    await look();
    await plantRfq(rfq.id, { status: 'issued' });
    await look();
    await closed(rfq);
    await look();
    await awarded(rfq, [choice(rfq, 0, quotation)], { shortfallReason: 'لم يصل غيره' });
    await look();
    await plantRfq(rfq.id, {
      status: 'cancelled',
      awardedAt: null,
      awardedTotalMinor: null,
      currency: null,
      requiredQuotations: null,
      cancelledAt: new Date(),
    });
    await look();
    const figures = {
      awardedTotal: 1000,
      currency: 'EGP',
      requiredQuotations: 3,
      validQuotations: 1,
      shortfallReason: 'لم يصل غيره',
    };
    expect(seen).toEqual([
      ['draft', true, 1, 1, null],
      ['issued', true, 1, 1, null],
      ['evaluating', true, 1, 1, null],
      ['awarded', true, null, null, figures],
      ['cancelled', null, null, null, null],
    ]);
  });

  it('says beside each line what is still to buy of it, which another order may have taken since (P4.4)', async () => {
    const rfq = await closed(await issued());
    const left = async () =>
      (await compare(rfq)).lines.map((line) => [line.qty, line.sourceableQty]);
    expect(await left()).toEqual([
      [10, 10],
      [4, 4],
    ]);
    const change = (set: Record<string, unknown>) =>
      AdministrationPurchaseRequestModel.collection.updateOne(
        { _id: new Types.ObjectId(rfq.lines[0]?.sources[0]?.purchaseRequestId) },
        { $set: set },
      );
    // Seven of the first line ordered, and one of the second cut.
    await change({ 'lines.0.orderedQty': 7, 'lines.1.cancelledQty': 1 });
    expect(await left()).toEqual([
      [10, 3],
      [4, 3],
    ]);
    await change({ status: 'cancelled' });
    expect(await left()).toEqual([
      [10, 0],
      [4, 0],
    ]);
  });

  it('is where an RFQ’s reader finds the policy’s bands: not in its record, its row of the register or the comparison’s file', async () => {
    const { rfq } = await evaluated([100, 900]);
    refused(await as(auditor.token).get('/procurement-policy'), 403, 'FORBIDDEN');
    await setBands([123_456.78, 7], [null, 19]);
    try {
      // The bands by any name they may go under, their limit in pounds or in piasters.
      const said = async (res: Answer): Promise<string[]> => {
        expect(res.status, res.text).toBe(200);
        return ['band', 'minimum', '123456.78', '12345678'].filter((word) =>
          res.text.toLowerCase().includes(word),
        );
      };
      const compared = await as(auditor.token).get(`/rfqs/${rfq.id}/comparison`);
      expect(await said(compared)).toEqual(['band', 'minimum', '123456.78']);
      expect(data<AdministrationRfqComparisonDto>(compared).quotationBands).toEqual([
        { upTo: 123_456.78, minimumQuotations: 7 },
        { upTo: null, minimumQuotations: 19 },
      ]);

      expect(await said(await as(auditor.token).get(`/rfqs/${rfq.id}`))).toEqual([]);
      const register = await as(auditor.token).get(`/rfqs?search=${rfq.number ?? ''}`);
      expect(data<AdministrationRfqDto[]>(register).map((row) => row.id)).toEqual([rfq.id]);
      expect(await said(register)).toEqual([]);
      expect(await said(await exported(rfq))).toEqual([]);
    } finally {
      await setBands([null, 3]);
    }
  });
});

describe('the award (RF4; P3 plan §4.2, §7.5)', () => {
  beforeAll(async () => {
    // A minimum the two quotations most of these cases need can meet.
    await setBands([null, 2]);
  });
  afterAll(async () => {
    await setBands([null, 3]);
  });

  it('gives each line to its offer, settles every quotation, and stores what it was judged on', async () => {
    const {
      rfq,
      quotations: [cheap, better, unchosen],
    } = await evaluated([100, 900], [110, 850], [120, 950]);
    heard.length = 0;
    const selections = [choice(rfq, 0, better, 'مدة توريد أقصر'), choice(rfq, 1, better)];
    const after = answered<AdministrationRfqDetailDto>(await award(manager, rfq, selections), 200);
    const chosen = (at: 0 | 1, justification: string | null) => ({
      lineId: rfq.lines[at]?.lineId,
      quotationId: better?.id,
      quotationLineId: better?.lines[at]?.lineId,
      supplierId: suppliers[1]?.id,
      justification,
    });
    expect(after).toMatchObject({
      status: 'awarded',
      version: rfq.version + 1,
      awards: [chosen(0, 'مدة توريد أقصر'), chosen(1, null)],
      awardFigures: {
        awardedTotal: 4500,
        currency: 'EGP',
        requiredQuotations: 2,
        validQuotations: 3,
        shortfallReason: null,
      },
      awardedByUserId: manager.id,
      awardSignedCopy: null,
      cancelledAt: null,
      papers: ['request', 'awardSheet'],
    });
    expect(actsOf(after)).toEqual(['signedCopy:on']);

    const all = await list(rfq);
    expect(all.map((one) => [one.id, one.status, one.settledAt, one.version])).toEqual([
      [cheap.id, 'notSelected', after.awardedAt, 1],
      [better?.id, 'selected', after.awardedAt, 1],
      [unchosen?.id, 'notSelected', after.awardedAt, 1],
    ]);
    expect(all.map(actsOf)).toEqual([[], [], []]);
    expect((await storedOf(rfq)).map((one) => String(one.updatedBy))).toEqual([
      manager.id,
      manager.id,
      manager.id,
    ]);
    const kept = await storedRfq(rfq.id);
    expect(kept?.validQuotationIds.map(String)).toEqual(all.map((one) => one.id));
    expect(kept?.invalidQuotations).toEqual([]);

    expect((await trail('rfq', rfq.id)).at(-1)).toMatchObject({
      action: 'statusChange',
      changes: [
        { field: 'status', old: 'evaluating', new: 'awarded' },
        { field: 'quotationIds', new: [better?.id] },
        {
          field: 'justifications',
          new: [{ rfqLineId: rfq.lines[0]?.lineId, justification: 'مدة توريد أقصر' }],
        },
      ],
    });
    for (const [one, status] of [
      [cheap, 'notSelected'],
      [better, 'selected'],
      [unchosen, 'notSelected'],
    ] as const) {
      expect((await trail('quotation', one?.id ?? '')).at(-1)).toMatchObject({
        action: 'statusChange',
        changes: [{ field: 'status', old: 'received', new: status }],
      });
    }
    expect(heard.map(({ name, payload }) => [name, payload])).toEqual([
      [
        'administration.rfq.awarded',
        {
          rfqId: rfq.id,
          number: rfq.number,
          branchId: world.branchAId,
          lineCount: 2,
          quotationIds: [better?.id],
          supplierIds: [suppliers[1]?.id],
          status: 'awarded',
        },
      ],
    ]);
  });

  it('may give two lines to two suppliers, or leave one to nobody, whose request waits in the queue still', async () => {
    const both = await evaluated([100, 900], [110, 850]);
    const [first, second] = both.quotations;
    const split = await awarded(both.rfq, [
      choice(both.rfq, 0, first),
      choice(both.rfq, 1, second),
    ]);
    expect(split.awards.map((one) => one.supplierId)).toEqual([suppliers[0]?.id, suppliers[1]?.id]);
    expect(split.awardFigures?.awardedTotal).toBe(4400);
    expect((await list(both.rfq)).map((one) => one.status)).toEqual(['selected', 'selected']);

    const one = await evaluated([100, 900], [110, 850]);
    const partly = await awarded(one.rfq, [choice(one.rfq, 0, one.quotations[0])]);
    expect(partly.awards).toHaveLength(1);
    const [source] = one.rfq.lines[1]?.sources ?? [];
    expect(await awardedHints(source?.purchaseRequestId)).toEqual([[true], [false]]);
    // An awarded RFQ holds its requests no longer (P3Q-4): one cancelled leaves the queue.
    const pr = await AdministrationPurchaseRequestModel.findById(source?.purchaseRequestId).lean();
    answered(
      await as(world.adminToken).post(
        `/purchase-requests/${source?.purchaseRequestId ?? ''}/cancel`,
        {
          version: pr?.__v,
          reason: 'ألغي الاحتياج',
        },
      ),
      200,
    );
    expect(await awardedHints(source?.purchaseRequestId)).toBeUndefined();
  });

  it('is refused for every rule it breaks, all at once, and changes nothing', async () => {
    const [retired, spare] = [await supplier(), await supplier()];
    const rfq = await issued([retired.id, spare.id, ...suppliers.map((one) => one.id)]);
    const by = (one: AdministrationSupplierDetailDto) => ({ supplierId: one.id });
    const cheapest = await quoted(rfq, 0, [50, 500], by(retired));
    const infected = await quoted(rfq, 0, [60, 600], by(spare));
    const archived = await quoted(rfq, 0, [70, 700]);
    const expired = await quoted(rfq, 1, [10, 100], { validUntil: '2020-01-31' });
    const valid = await quoted(rfq, 2, [80, null]);
    await closed(rfq);
    await setFile(infected.quotationFile.fileId, { scanStatus: 'blocked' });
    await setFile(archived.quotationFile.fileId, { status: 'archived' });
    answered(
      await as(world.adminToken).patch(`/suppliers/${retired.id}`, {
        version: retired.version,
        isActive: false,
      }),
      200,
    );
    const elsewhere = await evaluated([1, 1]);
    const now = await readRfq(rfq.id);
    const stored = [await storedRfq(rfq.id), await storedOf(rfq), await trail('rfq', rfq.id)];
    const attempt = (...selections: Record<string, unknown>[]) => award(manager, now, selections);

    notAwarded(await attempt(), ['selections:empty']);
    // Each choice names an offer, so the total is known, and the one valid quotation is short of two.
    for (const [quotation, ...problems] of [
      [cheapest, 'quotationId:supplierInactive'],
      [infected, 'quotationId:fileBlocked', 'justification:required'],
      [archived, 'quotationId:fileUnavailable', 'justification:required'],
      [expired, 'quotationId:expired'],
      [valid, 'justification:required'],
    ] as const) {
      notAwarded(await attempt(choice(rfq, 0, quotation)), [
        ...problems.map((problem) => `selections.0.${problem}`),
        'shortfallReason:required',
      ]);
    }
    notAwarded(
      await attempt(
        { ...choice(rfq, 0, valid), lineId: String(new Types.ObjectId()) },
        choice(rfq, 1, valid),
        choice(rfq, 0, elsewhere.quotations[0]),
        choice(rfq, 0, valid),
      ),
      [
        'selections.0.lineId:unknownLine',
        'selections.1.quotationId:noOffer',
        'selections.2.quotationId:notReceived',
        'selections.3.lineId:duplicateLine',
      ],
    );

    // A request cancelled since, which only a race brings about under an RFQ (P3 plan §7.8).
    const [source] = rfq.lines[0]?.sources ?? [];
    const plantRequest = (status: string) =>
      AdministrationPurchaseRequestModel.collection.updateOne(
        { _id: new Types.ObjectId(source?.purchaseRequestId) },
        { $set: { status } },
      );
    await plantRequest('cancelled');
    notAwarded(await attempt(choice(rfq, 0, valid, 'الوحيد الصالح')), [
      'selections.0.lineId:notSourceable',
      'shortfallReason:required',
    ]);
    await plantRequest('approved');

    expect([await storedRfq(rfq.id), await storedOf(rfq), await trail('rfq', rfq.id)]).toEqual(
      stored,
    );
    // The same choice, each reason given.
    const after = await awarded(rfq, [choice(rfq, 0, valid, 'الوحيد الصالح')], {
      shortfallReason: 'انتهت صلاحية غيره',
    });
    expect(after.awardFigures).toEqual({
      awardedTotal: 800,
      currency: 'EGP',
      requiredQuotations: 2,
      validQuotations: 1,
      shortfallReason: 'انتهت صلاحية غيره',
    });
    expect((await trail('rfq', rfq.id)).at(-1)?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'shortfallReason', new: 'انتهت صلاحية غيره' }),
      ]),
    );
  });

  it('takes a body’s known fields alone: 400', async () => {
    const { rfq, quotations } = await evaluated([100, 900]);
    const [quotation] = quotations;
    for (const body of [
      {},
      { selections: [choice(rfq, 0, { id: 'x' })] },
      { selections: [{ ...choice(rfq, 0, quotation), unitPrice: 1 }] },
      { selections: [choice(rfq, 0, quotation, ' ')] },
      { selections: [choice(rfq, 0, quotation)], awardedTotal: 1 },
    ]) {
      refused(await act(manager, 'award', rfq, body), 400, 'VALIDATION_FAILED');
    }
    expect((await storedRfq(rfq.id))?.status).toBe('evaluating');
  });

  it('asks the minimum of the band its total falls in: below its limit, at it, and above it', async () => {
    await setBands([1000, 1], [2000, 2], [null, 3]);
    try {
      const attempt = async (ream: number, others: Prices[] = []) => {
        const { rfq, quotations } = await evaluated([ream, null], ...others);
        return award(manager, rfq, [choice(rfq, 0, quotations[0])]);
      };
      const required = async (...args: Parameters<typeof attempt>) =>
        answered<AdministrationRfqDetailDto>(await attempt(...args), 200).awardFigures
          ?.requiredQuotations;
      expect(await required(99.99)).toBe(1);
      expect(await required(100)).toBe(1);
      notAwarded(await attempt(100.01), ['shortfallReason:required']);
      expect(await required(100.01, [[101, null]])).toBe(2);
      expect(await required(200, [[201, null]])).toBe(2);
      notAwarded(await attempt(200.01, [[201, null]]), ['shortfallReason:required']);
    } finally {
      await setBands([null, 2]);
    }
  });

  it('counts the valid quotations of the whole RFQ, not a line’s offers (P3Q-7)', async () => {
    const { rfq, quotations } = await evaluated([100, null], [null, 900]);
    const after = await awarded(rfq, [choice(rfq, 0, quotations[0])]);
    expect(after.awardFigures).toMatchObject({ requiredQuotations: 2, validQuotations: 2 });
  });

  it('either of two equal lowest offers is taken with no justification', async () => {
    const { rfq, quotations } = await evaluated([100, null], [100, null]);
    expect((await compare(rfq)).lines[0]?.offers.map((one) => one.lowest)).toEqual([true, true]);
    await awarded(rfq, [choice(rfq, 0, quotations[1])]);
  });

  it('takes a partial offer, and stores the total of what it offers, not of what the line asks for', async () => {
    const rfq = await issued();
    const partial = await quoted(rfq, 0, [100, null], {
      lines: [{ rfqLineId: rfq.lines[0]?.lineId, offeredQty: 6, unitPrice: 100 }],
      tax: 84,
      total: 684,
    });
    await quoted(rfq, 1, [110, null]);
    await closed(rfq);
    const offered = (await compare(rfq)).lines[0]?.offers[0];
    expect(offered).toMatchObject({ quotationId: partial.id, offeredQty: 6, partial: true });
    const after = await awarded(rfq, [choice(rfq, 0, partial)]);
    expect(after.awardFigures?.awardedTotal).toBe(offered?.lineTotal);
    const [line] = (await storedOf(rfq))[0]?.lines ?? [];
    expect(line?.lineTotalMinor).toBe(60_000);
    expect((await storedRfq(rfq.id))?.awardedTotalMinor).toBe(line?.lineTotalMinor);
  });

  it('stores what the comparison said just before it: the total, the minimum, who counted and why each other did not', async () => {
    await setBands([1000, 1], [5000, 2], [null, 3]);
    try {
      const [spare, late] = [await supplier(), await supplier()];
      const rfq = await issued([...suppliers, spare, late].map((one) => one.id));
      const first = await quoted(rfq, 0, [100, 900]);
      const second = await quoted(rfq, 1, [110, 850]);
      // Valid and not chosen: more offers count than the award chooses, and than its minimum asks.
      await quoted(rfq, 2, [120, 950]);
      const infected = await quoted(rfq, 0, [90, null], { supplierId: spare.id });
      await quoted(rfq, 0, [80, null], { supplierId: late.id, validUntil: '2020-01-31' });
      await setFile(infected.quotationFile.fileId, { scanStatus: 'blocked' });
      answered(
        await as(world.adminToken).patch(`/suppliers/${late.id}`, {
          version: late.version,
          isActive: false,
        }),
        200,
      );
      await closed(rfq);

      const read = await compare(rfq);
      // Some count and some do not, so that neither list is compared while empty.
      expect(read.quotations.map((one) => one.valid)).toEqual([true, true, true, false, false]);
      const chosen = read.lines.map(({ offers }, at) =>
        offers.find((one) => one.quotationId === [first, second][at]?.id),
      );
      // The award's lowest offers are the read's: a reason is asked for the others alone.
      notAwarded(
        await award(manager, { id: rfq.id, version: read.version }, [
          choice(rfq, 0, first),
          choice(rfq, 1, second),
        ]),
        chosen.flatMap((one, at) =>
          one?.lowest === true ? [] : [`selections.${String(at)}.justification:required`],
        ),
      );
      answered(
        await award(manager, { id: rfq.id, version: read.version }, [
          choice(rfq, 0, first, 'الأرخص ملفه مصاب'),
          choice(rfq, 1, second),
        ]),
        200,
      );

      const total = chosen.reduce((sum, one) => sum + (one?.lineTotal ?? 0), 0);
      const minimum = read.quotationBands?.find(({ upTo }) => upTo === null || total <= upTo);
      const reasonsOf = (quotationId: string) => {
        const offered = read.lines
          .flatMap(({ offers }) => offers)
          .find((one) => one.quotationId === quotationId);
        return INVALIDITIES.filter((reason) => offered?.[reason]);
      };
      const stored = await storedRfq(rfq.id);
      expect({
        total: (stored?.awardedTotalMinor ?? 0) / 100,
        minimum: stored?.requiredQuotations,
        valid: stored?.validQuotationIds.map(String),
        invalid: stored?.invalidQuotations?.map(({ quotationId, reasons }) => [
          String(quotationId),
          [...reasons],
        ]),
      }).toEqual({
        total,
        minimum: minimum?.minimumQuotations,
        valid: read.quotations.filter((one) => one.valid).map((one) => one.quotationId),
        invalid: read.quotations
          .filter((one) => !one.valid)
          .map(({ quotationId }) => [quotationId, reasonsOf(quotationId)]),
      });
      // And read again once awarded, each line's offers are as they were, the lowest among them;
      // what is still to buy is asked no more (P4.4).
      const after = await compare(rfq);
      expect(after.lines).toEqual(
        read.lines.map((line, at) => ({
          ...line,
          sourceableQty: null,
          offers: line.offers.map((one) => ({ ...one, awarded: one === chosen[at] })),
        })),
      );
      expect(after.awardFigures).toMatchObject({
        awardedTotal: total,
        requiredQuotations: minimum?.minimumQuotations,
        validQuotations: read.validQuotations,
      });
    } finally {
      await setBands([null, 2]);
    }
  });

  it('an offer read as valid on its last day is refused after Cairo’s midnight', async () => {
    const { rfq, quotations } = await evaluated([100, null], [110, null], [120, null]);
    const [last, next] = quotations;
    await plantQuotation(last.id, { validUntil: today() });
    const before = await compare(rfq);
    expect([before.validQuotations, before.lines[0]?.offers[0]]).toMatchObject([
      3,
      { expired: false, lowest: true },
    ]);
    // The day turns between the read and the award: what was today's date is yesterday's.
    await plantQuotation(last.id, { validUntil: yesterday() });
    const moved = { id: rfq.id, version: before.version };
    notAwarded(await award(manager, moved, [choice(rfq, 0, last)]), [
      'selections.0.quotationId:expired',
    ]);
    // Out of the ranking, it leaves the next one the lowest, which needs no reason.
    const after = await awarded(rfq, [choice(rfq, 0, next)]);
    expect(after.awardFigures?.validQuotations).toBe(2);
  });

  it('adds up the largest amounts a quotation takes, to the pound', async () => {
    const { rfq, quotations } = await evaluated(
      [MONEY_MAX_AMOUNT / 10, null],
      [null, MONEY_MAX_AMOUNT / 4],
    );
    expect((await compare(rfq)).quotations.map((one) => one.linesTotal)).toEqual([
      MONEY_MAX_AMOUNT,
      MONEY_MAX_AMOUNT,
    ]);
    const after = await awarded(rfq, [
      choice(rfq, 0, quotations[0]),
      choice(rfq, 1, quotations[1]),
    ]);
    expect(after.awardFigures?.awardedTotal).toBe(2 * MONEY_MAX_AMOUNT);
    expect((await storedRfq(rfq.id))?.awardedTotalMinor).toBe(200 * MONEY_MAX_AMOUNT);
  });

  it('is judged on its status, then its version, then its rules', async () => {
    const { rfq, quotations } = await evaluated([100, null]);
    for (const status of ['draft', 'issued', 'awarded', 'cancelled']) {
      await plantRfq(rfq.id, { status });
      refused(
        await award(manager, { ...rfq, version: 0 }, []),
        422,
        'ADMINISTRATION_INVALID_TRANSITION',
        [`status:${status}`],
      );
    }
    await plantRfq(rfq.id, { status: 'evaluating' });
    refused(await award(manager, { ...rfq, version: 0 }, []), 409, 'STALE_DOCUMENT');
    // A withdrawal raises the RFQ's version, so what was compared before it awards nothing.
    const { version } = await compare(rfq);
    answered(await withdraw(officer, quotations[0]), 200);
    refused(await award(manager, { id: rfq.id, version }, []), 409, 'STALE_DOCUMENT');
    notAwarded(await award(manager, await readRfq(rfq.id), [choice(rfq, 0, quotations[0])]), [
      'selections.0.quotationId:notReceived',
    ]);
    const missing = { id: String(new Types.ObjectId()), version: 0 };
    refused(await award(manager, missing, []), 404, 'NOT_FOUND');
  });

  it.each([
    ['archiving', (file: string) => request(world.app).post(`${file}/archive`), 200],
    ['deleting', (file: string) => request(world.app).delete(file), 204],
  ] as const)(
    '%s the cheapest offer’s file while the offers are compared still leaves another its justification to give (§1.4 item 15)',
    async (how, remove, status) => {
      const { rfq, quotations } = await evaluated([100, null], [110, null], [120, null]);
      const [cheapest, next] = quotations;
      const holder = await world.person(how, [EDIT, ...FILE_KEYS], 'organization');
      const removed = await remove(`/api/v1/platform/files/${cheapest.quotationFile.fileId}`).set(
        'Authorization',
        `Bearer ${holder.token}`,
      );
      expect(removed.status, JSON.stringify(removed.body)).toBe(status);
      const now = await readRfq(rfq.id);
      notAwarded(await award(manager, now, [choice(rfq, 0, cheapest)]), [
        'selections.0.quotationId:fileUnavailable',
      ]);
      notAwarded(await award(manager, now, [choice(rfq, 0, next)]), [
        'selections.0.justification:required',
      ]);
    },
  );

  it('an offer whose file still waits for its scan is taken, and counts among the valid (OD-76 A)', async () => {
    const { rfq, quotations } = await evaluated([100, null], [110, null]);
    const [waiting] = quotations;
    await setFile(waiting.quotationFile.fileId, { scanStatus: 'pending' });
    const after = await awarded(rfq, [choice(rfq, 0, waiting)]);
    expect(after.awards.map((one) => one.quotationId)).toEqual([waiting.id]);
    expect(after.awardFigures).toMatchObject({ requiredQuotations: 2, validQuotations: 2 });
    expect(await readBack(waiting)).toMatchObject({
      status: 'selected',
      quotationFile: { scanStatus: 'pending' },
    });
  });

  it('does all of it or none: a settlement that fails, or counts another number than it read, leaves the RFQ as it was', async () => {
    const { rfq, quotations } = await evaluated([100, 900], [110, 850]);
    const before = [await storedRfq(rfq.id), await storedOf(rfq), await trail('rfq', rfq.id)];
    const settle = administrationQuotationRepository.settle.bind(administrationQuotationRepository);
    vi.spyOn(administrationQuotationRepository, 'settle')
      .mockImplementationOnce(settle)
      .mockRejectedValueOnce(new Error('the settlement failed'));
    expect((await award(manager, rfq, [choice(rfq, 0, quotations[0])])).status).toBe(500);
    vi.restoreAllMocks();
    expect([await storedRfq(rfq.id), await storedOf(rfq), await trail('rfq', rfq.id)]).toEqual(
      before,
    );

    // Changed behind its RFQ's back, as no act of the module does: the chosen row is not `received`.
    setAdministrationHookForTests('rfq.award.beforeWrite', () =>
      plantQuotation(quotations[0].id, { status: 'withdrawn' }),
    );
    refused(await award(manager, rfq, [choice(rfq, 0, quotations[0])]), 409, 'STALE_DOCUMENT');
    expect(await storedRfq(rfq.id)).toEqual(before[0]);
    expect((await storedOf(rfq)).map((one) => one.status)).toEqual(['withdrawn', 'received']);
  });

  it('once awarded reads as it was judged, whatever the policy, a file, a supplier or the day says since', async () => {
    const [mine, other, infected, late] = [
      await supplier(),
      await supplier(),
      await supplier(),
      await supplier(),
    ];
    const rfq = await issued([mine.id, other.id, infected.id, late.id]);
    const cheap = await quoted(rfq, 0, [100, 900], { supplierId: mine.id });
    await quoted(rfq, 0, [110, 850], { supplierId: other.id });
    const third = await quoted(rfq, 0, [90, null], { supplierId: infected.id });
    const fourth = await quoted(rfq, 0, [80, null], { supplierId: late.id });
    const retire = async (one: AdministrationSupplierDetailDto, isActive: boolean) => {
      const { version } = answered<AdministrationSupplierDetailDto>(
        await as(world.adminToken).get(`/suppliers/${one.id}`),
        200,
      );
      answered(
        await as(world.adminToken).patch(`/suppliers/${one.id}`, { version, isActive }),
        200,
      );
    };
    // The third found infected, then archived, and its supplier retired beside it; the fourth past
    // its day.
    await setFile(third.quotationFile.fileId, { scanStatus: 'blocked', status: 'archived' });
    await retire(infected, false);
    await plantQuotation(fourth.id, { validUntil: yesterday() });
    await closed(rfq);
    const after = await awarded(rfq, [choice(rfq, 0, cheap, 'الأرخص ملفه مصاب')]);
    expect((await storedRfq(rfq.id))?.invalidQuotations).toEqual([
      {
        quotationId: new Types.ObjectId(third.id),
        reasons: ['fileUnavailable', 'fileBlocked', 'supplierInactive'],
      },
      { quotationId: new Types.ObjectId(fourth.id), reasons: ['expired'] },
    ]);
    const sheet = async () =>
      answered<AdministrationRfqAwardSheetPaperDto>(
        await as(officer.token).post(`/rfqs/${rfq.id}/print`, { kind: 'awardSheet' }),
        200,
      );
    const [before, printed] = [await compare(rfq), await sheet()];
    const said = ({ lines }: AdministrationRfqComparisonDto) =>
      lines[0]?.offers.map((one) => [
        one.expired,
        one.fileUnavailable,
        one.fileBlocked,
        one.supplierInactive,
        one.lowest,
        one.awarded,
      ]);
    expect(said(before)).toEqual([
      [false, false, false, false, false, true],
      [false, false, false, false, false, false],
      [false, true, true, true, true, false],
      [true, false, false, false, false, false],
    ]);
    expect(before.quotations.map((one) => one.valid)).toEqual([true, true, false, false]);

    // Since: the chosen file found infected and the other's supplier retired; the third's file made
    // good and its supplier taken back; and the minimum raised.
    await setBands([null, 9]);
    await setFile(cheap.quotationFile.fileId, { scanStatus: 'blocked' });
    await retire(other, false);
    await setFile(third.quotationFile.fileId, { scanStatus: 'clean', status: 'active' });
    await retire(infected, true);
    // Awarded on the first two offers' last day, long ago.
    const day = new Date('2020-01-31T00:00:00.000Z');
    await plantRfq(rfq.id, { awardedAt: new Date('2020-01-31T21:30:00.000Z') });
    await AdministrationQuotationModel.collection.updateMany(
      { rfqId: new Types.ObjectId(rfq.id), _id: { $ne: new Types.ObjectId(fourth.id) } },
      { $set: { validUntil: day } },
    );
    await plantQuotation(fourth.id, { validUntil: new Date('2020-01-30T00:00:00.000Z') });
    try {
      const asItWas = {
        ...before,
        quotations: before.quotations.map((one) => ({
          ...one,
          validUntil: one.quotationId === fourth.id ? '2020-01-30' : '2020-01-31',
        })),
      };
      expect(await compare(rfq)).toEqual(asItWas);
      // The sheet printed again is the sheet that was signed.
      expect(await sheet()).toEqual({
        ...printed,
        awardedAt: '2020-01-31T21:30:00.000Z',
        comparison: asItWas,
      });
      const read = await readRfq(rfq.id);
      expect([read.awards, read.awardFigures]).toEqual([after.awards, after.awardFigures]);

      // Awarded before the reasons were stored (P3.7): the row has no such field, and needs none. The
      // valid ones still read as they were, and the day still tells which of the others had expired.
      // A supplier retired since the award is not why the third did not count, and is not said to be.
      await retire(infected, false);
      await AdministrationRfqModel.collection.updateOne(
        { _id: new Types.ObjectId(rfq.id) },
        { $unset: { invalidQuotations: '' } },
      );
      const old = await compare(rfq);
      expect(old.quotations.map((one) => one.valid)).toEqual([true, true, false, false]);
      expect(said(old)).toEqual([
        [false, false, false, false, false, true],
        [false, false, false, false, false, false],
        [false, false, false, false, true, false],
        [true, false, false, false, false, false],
      ]);
      expect((await readRfq(rfq.id)).awardFigures).toEqual(after.awardFigures);
      expect((await exported(rfq)).status).toBe(200);
    } finally {
      await setBands([null, 2]);
    }
  });
});

describe('the award sheet (P3 plan §8.2)', () => {
  const sheet = (rfq: { id: string }, who: { token: string } = officer) =>
    as(who.token).post(`/rfqs/${rfq.id}/print`, { kind: 'awardSheet' });

  it('prints from the close of bidding on: the offers alone, then the choices, and after a cancel', async () => {
    const rfq = await issued();
    const quotation = await quoted(rfq, 0, [100, 900]);
    refused(await sheet(rfq), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', ['kind:notAvailable']);
    expect((await closed(rfq)).papers).toEqual(['request', 'awardSheet']);
    const undecided = answered<AdministrationRfqAwardSheetPaperDto>(await sheet(rfq), 200);
    expect(undecided).toEqual({
      kind: 'awardSheet',
      number: rfq.number,
      businessDate: cairoYmd(new Date()),
      status: 'evaluating',
      branch: undecided.branch,
      subject: 'ورق وأحبار',
      responseDueAt: undecided.responseDueAt,
      cancelledAt: null,
      awardedAt: null,
      signatories: [
        { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: null },
        { role: 'procurementManager', title: 'مدير المشتريات', name: null },
        { role: 'affairsManager', title: 'مدير الشئون الإدارية', name: null },
      ],
      comparison: await compare(rfq),
      awards: [],
    });

    // A name saved before the award is not this RFQ's: its sheet keeps those it was issued with.
    const named = async (name: string): Promise<void> => {
      const signatories = [{ role: 'procurementManager', name }];
      const res = await as(world.adminToken).patch('/procurement-policy/signatories', {
        signatories,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(204);
    };
    await named('مدير لاحق');
    const after = await awarded(rfq, [choice(rfq, 0, quotation)], { shortfallReason: 'مورد وحيد' });
    const stored = [await storedRfq(rfq.id), await trail('rfq', rfq.id)];
    const decided = answered<AdministrationRfqAwardSheetPaperDto>(await sheet(rfq), 200);
    await named('');
    expect(decided).toMatchObject({
      status: 'awarded',
      signatories: undecided.signatories,
      awards: after.awards,
    });
    expect([decided.awardedAt, after.awardedAt]).toEqual([after.awardedAt, expect.any(String)]);
    expect(decided.comparison).toEqual(await compare(rfq));
    expect(decided.comparison.awardFigures?.shortfallReason).toBe('مورد وحيد');
    // It writes nothing, and is not audited (OD-59 A).
    expect([await storedRfq(rfq.id), await trail('rfq', rfq.id)]).toEqual(stored);

    const { rfq: other } = await evaluated([100, 900]);
    const ended = await acted('cancel', other, { reason: 'ألغي الاحتياج' });
    expect(ended.papers).toEqual(['request', 'awardSheet']);
    expect(answered(await sheet(other), 200)).toMatchObject({
      status: 'cancelled',
      cancelledAt: ended.cancelledAt,
      awardedAt: null,
      awards: [],
      comparison: { quotationBands: null, awardFigures: null },
    });
  });
});

describe('the comparison taken away as a file (P3 plan §8.4)', () => {
  /** What Excel would hold: the headers, then a row per offer, each cell the text it was sent as. */
  const sheetOf = async (res: Answer): Promise<Record<string, string>[]> => {
    expect(res.status, res.text).toBe(200);
    const sheet = await new ExcelJS.Workbook().csv.read(Readable.from([res.text]), {
      map: (cell: string) => cell,
    });
    const [headers = [], ...rows] = sheet
      .getSheetValues()
      .slice(1)
      .map((row) => (row as string[]).slice(1));
    return rows.map((row) => Object.fromEntries(headers.map((name, at) => [name, row[at] ?? ''])));
  };
  /** The same file, each cell read as a spreadsheet does: a number is a number, a date a date. */
  const valuesOf = async (res: Answer, column: string): Promise<unknown[]> => {
    const sheet = await new ExcelJS.Workbook().csv.read(Readable.from([res.text]));
    const [headers = [], ...rows] = sheet
      .getSheetValues()
      .slice(1)
      .map((row) => (row as unknown[]).slice(1));
    return rows.map((row) => row[headers.indexOf(column)]);
  };

  it('holds what the comparison answers, a row per offer, in the reader’s language, and says who took it', async () => {
    const typed = '=HYPERLINK("https://example.com","عرض")';
    const named = await supplier({ name: { ar: typed, en: typed } });
    const rfq = await issued([...suppliers.map((one) => one.id), named.id]);
    await quoted(rfq, 0, [100, 900], {
      adjustment: -50.25,
      notes: '-50.25, خصم "تقريب"',
      total: 4549.75,
    });
    await quoted(rfq, 0, [90.5, null], { supplierId: named.id, notes: '+2 أيام\nبعد الإجازة' });
    await closed(rfq);
    const stored = [await storedRfq(rfq.id), await storedOf(rfq), await trail('rfq', rfq.id)];

    const res = await exported(rfq);
    expect(res.headers).toMatchObject({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="rfq-comparison-${rfq.number ?? ''}.csv"`,
      'cache-control': 'private, no-store',
    });
    expect(res.text.startsWith('\uFEFF')).toBe(true);
    const rows = await sheetOf(res);
    const comparison = await compare(rfq);
    const yes = (flag: boolean | null | undefined) => (flag === true ? 'yes' : 'no');
    expect(rows).toEqual(
      comparison.lines.flatMap((line, at) =>
        line.offers.map((one) => {
          const by = comparison.quotations.find((q) => q.quotationId === one.quotationId);
          const guarded = (text: string | null | undefined) =>
            text === null || text === undefined ? '' : `'${text}`;
          return {
            'Line number': String(at + 1),
            'Item code': line.itemCode,
            Item: line.itemName.en,
            Unit: 'Ream',
            'Line notes': '',
            'Supplier code': one.supplier.code,
            Supplier: one.supplier.supplierId === named.id ? `'${typed}` : one.supplier.name.en,
            'Requested quantity': String(line.qty),
            'Offered quantity': String(one.offeredQty),
            'Unit price before tax (EGP)': one.unitPrice.toFixed(2),
            'Line total before tax (EGP)': one.lineTotal.toFixed(2),
            'Adjustment to the whole quotation before tax (EGP)': by?.adjustment.toFixed(2),
            'Quotation notes': guarded(by?.notes),
            'Lead time (days)': '',
            'Valid until': '2099-06-30',
            Valid: yes(by?.valid),
            Expired: yes(one.expired),
            'File unavailable': yes(one.fileUnavailable),
            'File blocked': yes(one.fileBlocked),
            'Supplier retired': yes(one.supplierInactive),
            'Partial quantity': yes(one.partial),
            'Lowest price': yes(one.lowest),
            Awarded: yes(one.awarded),
          };
        }),
      ),
    );
    expect(rows.map((row) => [row['Line number'], row['Unit price before tax (EGP)']])).toEqual([
      ['1', '100.00'],
      ['1', '90.50'],
      ['2', '900.00'],
    ]);
    // A spreadsheet adds the discount up, minus and all; the note that starts as it does is text.
    expect(await valuesOf(res, 'Adjustment to the whole quotation before tax (EGP)')).toEqual([
      -50.25, 0, -50.25,
    ]);
    expect(await valuesOf(res, 'Quotation notes')).toEqual([
      `'-50.25, خصم "تقريب"`,
      `'+2 أيام\nبعد الإجازة`,
      `'-50.25, خصم "تقريب"`,
    ]);

    // One row of the trail for the download, on the module's exports and not on the RFQ, which it
    // leaves as it was.
    const [taken] = await exportsOf(rfq, 1);
    expect(taken).toMatchObject({
      entityRef: { moduleId: 'administration', entityType: 'rfq', entityId: 'export' },
      action: 'export',
      changes: [
        { field: 'rowCount', old: null, new: 3 },
        { field: 'completed', old: null, new: true },
        {
          field: 'filter',
          old: null,
          new: JSON.stringify({ rfqId: rfq.id, number: rfq.number }),
        },
      ],
    });
    expect(String(taken?.actor.userId)).toBe(auditor.id);
    expect([await storedRfq(rfq.id), await storedOf(rfq), await trail('rfq', rfq.id)]).toEqual(
      stored,
    );

    // The same file, once the reader turns their account to Arabic.
    const speak = async (locale: 'ar' | 'en'): Promise<void> => {
      const turned = await request(world.app)
        .patch('/api/v1/auth/me/preferences')
        .set('Authorization', `Bearer ${auditor.token}`)
        .send({ locale });
      expect(turned.status, JSON.stringify(turned.body)).toBe(200);
    };
    await speak('ar');
    try {
      const [first] = await sheetOf(await exported(rfq));
      expect(first).toMatchObject({
        'رقم البند': '1',
        الصنف: 'ورق تصوير',
        الوحدة: 'رزمة',
        المورد: suppliers[0]?.name.ar,
        'سعر الوحدة قبل الضريبة (بالجنيه)': '100.00',
        'صالح حتى': '2099-06-30',
        'عرض صالح': 'نعم',
        'تمت الترسية': 'لا',
      });
    } finally {
      await speak('en');
    }
  });

  it('answers in every status, a draft’s named by the word, and nothing recorded is the headers alone', async () => {
    const empty = await issued();
    const none = await exported(empty);
    expect(none.status).toBe(200);
    expect(none.text.split('\n')).toEqual([expect.stringContaining('Line number'), '']);
    expect((await exportsOf(empty, 1))[0]?.changes).toMatchObject([
      { field: 'rowCount', new: 0 },
      { field: 'completed', new: true },
      {},
    ]);

    const rfq = await issued();
    const quotation = await quoted(rfq, 0, [100, null]);
    await quoted(rfq, 1, [120, 900]);
    const seen: unknown[] = [];
    const look = async (): Promise<void> => {
      const res = await exported(rfq);
      seen.push([
        /filename="(.*)"/.exec(res.headers['content-disposition'] as string)?.[1],
        ...(await sheetOf(res)).map((row) =>
          ['Line number', 'Valid', 'Lowest price', 'Awarded'].map((name) => row[name]).join(' '),
        ),
      ]);
    };
    await plantRfq(rfq.id, { status: 'draft', number: null });
    await look();
    await plantRfq(rfq.id, { status: 'issued', number: rfq.number });
    await look();
    await closed(rfq);
    await look();
    await awarded(rfq, [choice(rfq, 0, quotation)], { shortfallReason: 'لم يصل غيرهما' });
    await look();
    await plantRfq(rfq.id, { status: 'cancelled', awards: [], cancelledAt: new Date() });
    await look();
    const named = `rfq-comparison-${rfq.number ?? ''}.csv`;
    const undecided = ['1 yes yes no', '1 yes no no', '2 yes yes no'];
    expect(seen).toEqual([
      ['rfq-comparison-draft.csv', ...undecided],
      [named, ...undecided],
      [named, ...undecided],
      [named, '1 yes yes yes', '1 yes no no', '2 yes yes no'],
      // Nobody judged a cancelled RFQ's offers: the cell is empty, as the comparison's null.
      [named, '1  yes no', '1  no no', '2  yes no'],
    ]);
  });

  it('writes the largest amounts to the piaster, and shows what older rows may hold as text', async () => {
    const rfq = await issued();
    const quotation = await quoted(rfq, 0, [MONEY_MAX_AMOUNT / 10, null]);
    // The contracts trim what is typed; a row planted or brought in another way may begin with these.
    const starts = [
      ['=1+1', "'=1+1"],
      ['+1+1', "'+1+1"],
      ['-1+1', "'-1+1"],
      ['@SUM(A1)', "'@SUM(A1)"],
      ['\t=1+1', `"'\t'=1+1"`],
      ['\r=1+1', `"'\r'=1+1"`],
      ['\n=1+1', `"'\n'=1+1"`],
      // Nor does it begin a cell where the semicolon separates them.
      ['x;=1+1', `"x;'=1+1"`],
    ] as const;
    for (const [typed, cell] of starts) {
      await plantQuotation(quotation.id, {
        notes: typed,
        'supplier.name': { ar: typed, en: typed },
        adjustmentMinor: -100 * MONEY_MAX_AMOUNT,
      });
      const res = await exported(rfq);
      expect(res.text, JSON.stringify(typed)).toContain(`,${cell},10,10,`);
      expect(res.text, JSON.stringify(typed)).toContain(`,-1000000000000.00,${cell},`);
      expect(await valuesOf(res, 'Line total before tax (EGP)')).toEqual([MONEY_MAX_AMOUNT]);
      expect(await valuesOf(res, 'Adjustment to the whole quotation before tax (EGP)')).toEqual([
        -MONEY_MAX_AMOUNT,
      ]);
    }
  });

  it('HEAD answers the headers, reads no less strictly, and leaves no row in the trail', async () => {
    const { rfq } = await evaluated([100, 900]);
    const head = (who: { token: string }) =>
      request(world.app)
        .head(`/api/v1/administration/rfqs/${rfq.id}/comparison/export`)
        .set('Authorization', `Bearer ${who.token}`);
    const res = await head(auditor);
    expect(res.status).toBe(200);
    expect(res.headers).toMatchObject({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="rfq-comparison-${rfq.number ?? ''}.csv"`,
      'cache-control': 'private, no-store',
    });
    expect(res.text ?? '').toBe('');
    expect((await head(officer)).status).toBe(403);
    // The one row is the file's that was then taken.
    expect((await exported(rfq)).status).toBe(200);
    await exportsOf(rfq, 1);
  });

  it('a refusal and a read that fails are answered as such, before any of the file’s headers, and audited as no export', async () => {
    const { rfq } = await evaluated([100, 900]);
    const answers: [Answer, number][] = [
      [await exported({ id: String(new Types.ObjectId()) }), 404],
      [await exported({ id: 'not-an-id' }), 400],
    ];
    vi.spyOn(administrationQuotationRepository, 'ofRfq').mockRejectedValueOnce(new Error('gone'));
    answers.push([await exported(rfq), 500]);
    for (const [res, status] of answers) {
      expect(res.status).toBe(status);
      expect(res.headers['content-type']).toContain('application/json');
      expect(res.headers['content-disposition']).toBeUndefined();
    }
    expect((await exported(rfq)).status).toBe(200);
    await exportsOf(rfq, 1);
  });

  it('a client that leaves is audited all the same, as a download that did not complete', async () => {
    const { rfq } = await evaluated([100, 900]);
    const server = world.app.listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const answering = new Promise<http.ServerResponse>((resolve) => {
        server.once('request', (_req, res: http.ServerResponse) => {
          resolve(res);
        });
      });
      // The offers are read after the client has gone.
      const read = administrationQuotationRepository.ofRfq.bind(administrationQuotationRepository);
      vi.spyOn(administrationQuotationRepository, 'ofRfq').mockImplementationOnce(async (id) => {
        const res = await answering;
        const left = new Promise((resolve) => res.once('close', resolve));
        client.destroy();
        await left;
        return read(id);
      });
      const client = http.get({
        port,
        path: `/api/v1/administration/rfqs/${rfq.id}/comparison/export`,
        headers: { Authorization: `Bearer ${auditor.token}` },
      });
      client.on('error', () => undefined);
      expect((await exportsOf(rfq, 1))[0]?.changes).toMatchObject([
        { field: 'rowCount', new: 0 },
        { field: 'completed', new: false },
        { field: 'filter', new: JSON.stringify({ rfqId: rfq.id, number: rfq.number }) },
      ]);
    } finally {
      server.close();
    }
  });

  describe('who may take it (P3 plan §9.3; OD-60 A)', () => {
    let rfq: AdministrationRfqDetailDto;
    const atA = (): Placement => ({ branchId: world.branchAId, departmentId: deptA });
    beforeEach(async () => {
      ({ rfq } = await evaluated([100, 900]));
    });

    it('the internal auditor, who opens the RFQ too and writes nothing', async () => {
      expect((await exported(rfq)).status).toBe(200);
      const seen = answered<AdministrationRfqDetailDto>(
        await as(auditor.token).get(`/rfqs/${rfq.id}`),
        200,
      );
      expect(actsOf(seen)).toEqual([]);
      refused(await award(auditor, rfq, []), 403, 'FORBIDDEN');
    });

    it('not `.view` alone, nor the buyers who hold every other key, nor anyone without one: 403; signed out, 401', async () => {
      const reader = await world.person('export-reader', [VIEW], 'organization');
      expect((await as(reader.token).get(`/rfqs/${rfq.id}/comparison`)).status).toBe(200);
      const outsider = { token: world.outsiderToken };
      for (const who of [reader, officer, manager, outsider]) {
        refused(await exported(rfq, who), 403, 'FORBIDDEN');
      }
      const nobody = await request(world.app).get(
        `/api/v1/administration/rfqs/${rfq.id}/comparison/export`,
      );
      expect(nobody.status).toBe(401);
      await exportsOf(rfq, 0);
    });

    it('a branch’s holder on their own branch alone: 404 on another’s, as under another’s top bar', async () => {
      const near = await world.person('export-a', [EXPORT], 'branch', atA());
      // The key needs no other: the file is all it opens.
      expect((await exported(rfq, near)).status).toBe(200);
      refused(await as(near.token).get(`/rfqs/${rfq.id}/comparison`), 403, 'FORBIDDEN');
      const far = await world.person('export-b', [VIEW, EXPORT], 'branch', {
        branchId: world.branchBId,
        departmentId: deptB,
      });
      refused(await exported(rfq, far), 404, 'NOT_FOUND');
      refused(await exported(rfq, auditor, world.branchBId), 404, 'NOT_FOUND');
      expect((await exported(rfq, auditor, world.branchAId)).status).toBe(200);
      // An `own` grant reaches no RFQ (design §7.2).
      const own = await world.person('export-own', [EXPORT], 'own', atA());
      refused(await exported(rfq, own), 404, 'NOT_FOUND');
    });

    it('a department’s grant, held or handed to a delegate, on its branch’s, as it reads them', async () => {
      const clerk = await world.person('export-clerk', [EXPORT], 'department', atA());
      const deputy = await world.person('export-deputy', [], 'own', atA());
      const handed = await request(world.app)
        .put(`/api/v1/platform/delegations/users/${deputy.id}/grants`)
        .set('Authorization', `Bearer ${world.adminToken}`)
        .send({ ...atA(), permissionKeys: [EXPORT] });
      expect(handed.status, JSON.stringify(handed.body)).toBe(200);
      const delegate = { id: deputy.id, token: await world.login(deputy.email) };
      for (const [i, who] of [clerk, delegate].entries()) {
        expect((await exported(rfq, who)).status).toBe(200);
        expect(String((await exportsOf(rfq, i + 1)).at(-1)?.actor.userId)).toBe(who.id);
      }
      const elsewhere = await world.person('export-clerk-b', [EXPORT], 'department', {
        branchId: world.branchBId,
        departmentId: deptB,
      });
      refused(await exported(rfq, elsewhere), 404, 'NOT_FOUND');
    });
  });
});

describe('the signed copy of the award sheet (P3 plan §4.2, §8.1)', () => {
  const at = (rfq: { id: string }): string => `/rfqs/${rfq.id}/award-signed-copy`;
  const file = (
    who: { token: string },
    rfq: { id: string; version: number },
    paperFile: Parameters<ReturnType<typeof as>['upload']>[2] = pdf(),
  ) => as(who.token).upload(at(rfq), { version: String(rfq.version) }, paperFile);
  const remove = (who: { token: string }, rfq: { id: string; version: number }) =>
    as(who.token).delete(`${at(rfq)}?version=${String(rfq.version)}`);
  const decided = async (): Promise<AdministrationRfqDetailDto> => {
    const { rfq, quotations } = await evaluated([100, 900]);
    return awarded(rfq, [choice(rfq, 0, quotations[0])], { shortfallReason: 'مورد وحيد' });
  };
  const signedFiles = async (rfq: { id: string }) => {
    const category = await FileCategoryModel.findOne({ key: SIGNED_PAPERS }).lean().exec();
    return (await filesUnder(rfq)).filter(
      (row) => String(row.categoryId) === String(category?._id),
    );
  };

  it('is filed, filed again as a new version, read back and withdrawn, each audited on the RFQ', async () => {
    const rfq = await decided();
    refused(await as(officer.token).get(at(rfq)), 404, 'NOT_FOUND');
    const first = answered<AdministrationRfqDetailDto>(
      await file(manager, rfq, { ...pdf('sheet'), filename: 'محضر موقع.pdf' }),
      200,
    );
    expect(first).toMatchObject({
      version: rfq.version + 1,
      status: 'awarded',
      awardSignedCopy: {
        fileName: 'محضر موقع.pdf',
        mime: 'application/pdf',
        size: pdf('sheet').buffer.length,
      },
    });
    const fileOf = (one: AdministrationRfqDetailDto) => one.awardSignedCopy?.fileId ?? null;
    // A file still being scanned is on the record, and its bytes wait for the scan.
    await setFile(fileOf(first) ?? '', { scanStatus: 'pending' });
    refused(await as(officer.token).get(at(rfq)), 422, 'FILE_SCAN_PENDING');
    expect((await readRfq(rfq.id)).awardSignedCopy?.scanStatus).toBe('pending');
    await setFile(fileOf(first) ?? '', { scanStatus: 'clean' });
    // Whoever may open the RFQ reads it, inline and uncached.
    const read = await as(officer.token).get(at(rfq));
    expect(read.status).toBe(200);
    expect(read.headers).toMatchObject({
      'content-type': 'application/pdf',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    });

    const second = answered<AdministrationRfqDetailDto>(await file(manager, first), 200);
    expect((await signedFiles(rfq)).map((row) => [String(row._id), row.fileVersion])).toEqual([
      [fileOf(first), 1],
      [fileOf(second), 2],
    ]);
    const third = answered<AdministrationRfqDetailDto>(await remove(manager, second), 200);
    expect([third.awardSignedCopy, third.version]).toEqual([null, second.version + 1]);
    expect(await FileModel.findById(fileOf(second)).lean()).toMatchObject({ isDeleted: true });
    refused(await as(officer.token).get(at(rfq)), 404, 'NOT_FOUND');
    refused(await remove(manager, third), 404, 'NOT_FOUND');

    const rows = (await trail('rfq', rfq.id)).filter((row) => row.action === 'update');
    expect(rows.slice(-3).map((row) => row.changes)).toMatchObject([
      [{ field: 'signedCopy', old: null, new: fileOf(first) }],
      [{ field: 'signedCopy', old: fileOf(first), new: fileOf(second) }],
      [{ field: 'signedCopy', old: fileOf(second), new: null }],
    ]);
    // The slot takes another, a file of its own.
    const again = answered<AdministrationRfqDetailDto>(await file(manager, third), 200);
    expect((await signedFiles(rfq)).at(-1)).toMatchObject({ fileVersion: 1, isLatest: true });
    expect(fileOf(again)).not.toBeNull();
  });

  it('one archived since reads as unavailable, and the slot takes a file of its own', async () => {
    const rfq = await decided();
    const filed = answered<AdministrationRfqDetailDto>(await file(manager, rfq), 200);
    await setFile(filed.awardSignedCopy?.fileId ?? '', { status: 'archived' });
    expect((await readRfq(rfq.id)).awardSignedCopy?.scanStatus).toBeNull();
    refused(await as(officer.token).get(at(rfq)), 404, 'NOT_FOUND');
    const after = answered<AdministrationRfqDetailDto>(await file(manager, filed), 200);
    expect(after.awardSignedCopy?.fileId).not.toBe(filed.awardSignedCopy?.fileId);
    expect((await signedFiles(rfq)).map((row) => row.fileVersion)).toEqual([1, 1]);
  });

  it('takes PDF and images within 10 MB, on an awarded RFQ at the version it was read at; else stores nothing', async () => {
    const rfq = await decided();
    const large = { ...pdf(), buffer: Buffer.alloc(11 * 1024 * 1024, 1) };
    refused(await file(manager, rfq, large), 422, 'FILE_TOO_LARGE');
    const sheet = {
      buffer: Buffer.from('PK'),
      filename: 'sheet.zip',
      contentType: 'application/zip',
    };
    refused(await file(manager, rfq, sheet), 422, 'FILE_TYPE_NOT_ALLOWED');
    refused(await as(manager.token).upload(at(rfq), {}, pdf()), 400, 'VALIDATION_FAILED');
    refused(await as(manager.token).delete(at(rfq)), 400, 'VALIDATION_FAILED');
    refused(
      await as(manager.token).post(at(rfq), { version: rfq.version }),
      400,
      'VALIDATION_FAILED',
      ['file:REQUIRED'],
    );
    for (const answer of [file, remove]) {
      refused(await answer(manager, { ...rfq, version: 0 }), 409, 'STALE_DOCUMENT');
      for (const status of ['draft', 'issued', 'evaluating', 'cancelled']) {
        await plantRfq(rfq.id, { status });
        refused(
          await answer(manager, { ...rfq, version: 0 }),
          422,
          'ADMINISTRATION_INVALID_TRANSITION',
          [`status:${status}`],
        );
      }
      await plantRfq(rfq.id, { status: 'awarded' });
    }
    expect(await signedFiles(rfq)).toEqual([]);
    expect(await storedRfq(rfq.id)).toMatchObject({ __v: rfq.version, awardSignedCopy: null });
  });

  it('of two filed at once the first to land stands, and the other’s file is withdrawn', async () => {
    const rfq = await decided();
    let first: AdministrationRfqDetailDto | undefined;
    landAt('rfq.signedCopy.beforeWrite', async () => {
      setAdministrationHookForTests('rfq.signedCopy.beforeWrite', null);
      first = answered<AdministrationRfqDetailDto>(await file(manager, rfq), 200);
    });
    refused(await file(manager, rfq), 409, 'STALE_DOCUMENT');
    expect((await readRfq(rfq.id)).awardSignedCopy?.fileId).toBe(first?.awardSignedCopy?.fileId);
    const [lost, kept] = await signedFiles(rfq);
    expect([lost?.isDeleted, kept?.isDeleted]).toEqual([true, false]);
    expect(String(kept?._id)).toBe(first?.awardSignedCopy?.fileId);
  });

  it('of two that replace it at once the first to land stands, and the other is asked again, not told what Files said', async () => {
    const filed = answered<AdministrationRfqDetailDto>(await file(manager, await decided()), 200);
    let first: AdministrationRfqDetailDto | undefined;
    landFirst(async () => {
      first = answered<AdministrationRfqDetailDto>(await file(manager, filed), 200);
    });
    refused(await file(manager, filed), 409, 'STALE_DOCUMENT');
    expect((await readRfq(filed.id)).awardSignedCopy?.fileId).toBe(first?.awardSignedCopy?.fileId);
    expect((await signedFiles(filed)).map((row) => [row.fileVersion, row.isDeleted])).toEqual([
      [1, false],
      [2, false],
    ]);
  });
});

describe('the path from an approved request to a signed award (P3 plan §12.2)', () => {
  it('is walked by the officer and the manager, each act on its record, in its trail and on the bus', async () => {
    heard.length = 0;
    const rfq = await issued();
    const requestId = rfq.lines[0]?.sources[0]?.purchaseRequestId;
    expect(await awardedHints(requestId)).toEqual([[false], [false]]);
    const request = await as(officer.token).post(`/rfqs/${rfq.id}/print`, {
      kind: 'request',
      supplierId: suppliers[0]?.id,
    });
    expect(answered(request, 200)).toMatchObject({ kind: 'request', number: rfq.number });

    const first = await quoted(rfq, 0, [100, 900]);
    const second = await quoted(rfq, 1, [110, 850]);
    const third = await quoted(rfq, 2, [120, 950]);
    await closed(rfq);
    const comparison = await compare(rfq);
    expect(comparison.validQuotations).toBe(3);
    expect(
      comparison.lines.map(({ offers }) => offers.find((one) => one.lowest)?.quotationId),
    ).toEqual([first.id, second.id]);
    // Each line to its lowest offer, on the default policy, which three valid quotations meet.
    const decided = await awarded(rfq, [choice(rfq, 0, first), choice(rfq, 1, second)]);
    const signed = answered<AdministrationRfqDetailDto>(
      await as(manager.token).upload(
        `/rfqs/${rfq.id}/award-signed-copy`,
        { version: String(decided.version) },
        pdf(),
      ),
      200,
    );
    expect(signed).toMatchObject({
      status: 'awarded',
      awards: [{ supplierId: suppliers[0]?.id }, { supplierId: suppliers[1]?.id }],
      awardFigures: { awardedTotal: 4400, requiredQuotations: 3, validQuotations: 3 },
      awardSignedCopy: { mime: 'application/pdf' },
    });
    // The comparison leaves as a file, with the auditor who asked for it in the trail (P3.7).
    const taken = await exported(rfq);
    expect(taken.status).toBe(200);
    expect(taken.headers['content-disposition']).toContain(`${rfq.number ?? ''}.csv`);
    const [download] = await exportsOf(rfq, 1);
    expect(String(download?.actor.userId)).toBe(auditor.id);
    expect(download?.changes).toMatchObject([
      { field: 'rowCount', new: 6 },
      { field: 'completed', new: true },
      { field: 'filter', new: JSON.stringify({ rfqId: rfq.id, number: rfq.number }) },
    ]);
    expect((await list(rfq)).map((one) => [one.id, one.status])).toEqual([
      [first.id, 'selected'],
      [second.id, 'selected'],
      [third.id, 'notSelected'],
    ]);
    // The request stays in the queue: P4's orders buy it, and an award does not.
    expect(await awardedHints(requestId)).toEqual([[true], [true]]);

    expect(
      (await trail('rfq', rfq.id)).map((row) => [row.action, String(row.actor.userId)]),
    ).toEqual([
      ['create', officer.id],
      ['update', officer.id],
      ['statusChange', officer.id],
      ['statusChange', officer.id],
      ['statusChange', manager.id],
      ['update', manager.id],
    ]);
    expect(
      (await trail('quotation', third.id)).map((row) => [row.action, String(row.actor.userId)]),
    ).toEqual([
      ['create', officer.id],
      ['statusChange', manager.id],
    ]);
    expect(heard.map((envelope) => envelope.name)).toEqual([
      'administration.rfq.issued',
      'administration.rfq.awarded',
    ]);
  });
});

describe('who compares, who awards and who files the signed sheet (P3 plan §4.2, §9.3)', () => {
  let open: Compared;
  let done: AdministrationRfqDetailDto;
  const atA = (): Placement => ({ branchId: world.branchAId, departmentId: deptA });
  const signedCopy = (): string => `/rfqs/${done.id}/award-signed-copy`;
  /** The three writes under `.award`, each complete, so that nothing but the caller's reach refuses. */
  const writes = (who: { token: string }) => [
    award(who, open.rfq, [choice(open.rfq, 0, open.quotations[0])], { shortfallReason: 'سبب' }),
    as(who.token).upload(signedCopy(), { version: String(done.version) }, pdf()),
    as(who.token).delete(`${signedCopy()}?version=${String(done.version)}`),
  ];
  const reads = (who: { token: string }) => [
    as(who.token).get(`/rfqs/${open.rfq.id}/comparison`),
    as(who.token).post(`/rfqs/${open.rfq.id}/print`, { kind: 'awardSheet' }),
    as(who.token).get(signedCopy()),
  ];

  beforeAll(async () => {
    open = await evaluated([100, 900]);
    const other = await evaluated([100, 900]);
    done = await awarded(other.rfq, [choice(other.rfq, 0, other.quotations[0])], {
      shortfallReason: 'سبب',
    });
    done = answered(
      await as(manager.token).upload(signedCopy(), { version: String(done.version) }, pdf()),
      200,
    );
  });

  afterEach(async () => {
    expect(await storedRfq(open.rfq.id)).toMatchObject({
      status: 'evaluating',
      __v: open.rfq.version,
    });
    expect(await storedRfq(done.id)).toMatchObject({ __v: done.version });
    expect(await filesUnder(done), 'no refused upload stored a file').toHaveLength(2);
  });

  it('the officer, who holds `.edit`, compares and never awards: 403, and is offered neither act', async () => {
    for (const answer of writes(officer)) refused(await answer, 403, 'FORBIDDEN');
    for (const answer of reads(officer)) expect((await answer).status).toBe(200);
    expect(actsOf(await readRfq(open.rfq.id))).toEqual(['cancel:on']);
    expect(actsOf(await readRfq(done.id))).toEqual([]);
    const seen = answered<AdministrationRfqDetailDto>(
      await as(manager.token).get(`/rfqs/${open.rfq.id}`),
      200,
    );
    expect(actsOf(seen)).toEqual(['award:on', 'cancel:on']);
  });

  it('the master-data administrator, who sets the policy, neither reads an RFQ nor awards one (OD-21)', async () => {
    const signed = await world.person('master', [], 'own', atA());
    const bundle = await RoleModel.findOne({ key: 'administration-master-data' }).lean().exec();
    await rbacService.ensureAssignment(signed.id, String(bundle?._id), 'organization');
    const master = { token: await world.login(signed.email) };
    expect((await as(master.token).get('/procurement-policy')).status).toBe(200);
    for (const answer of [...writes(master), ...reads(master)]) {
      refused(await answer, 403, 'FORBIDDEN');
    }
    // And the manager, who awards, does not set the minimums the award is judged by.
    refused(await as(manager.token).get('/procurement-policy'), 403, 'FORBIDDEN');
  });

  it('no key of the module is 403 on every route, and nobody signed in is 401', async () => {
    const outsider = { token: world.outsiderToken };
    for (const answer of [...writes(outsider), ...reads(outsider)]) {
      refused(await answer, 403, 'FORBIDDEN');
    }
    const nobody = await request(world.app).post(`/api/v1/administration/rfqs/${done.id}/award`);
    expect(nobody.status).toBe(401);
  });

  it('another branch’s holder finds no such RFQ: 404 on every route, as under another branch’s top bar', async () => {
    const elsewhere = await world.person('award-b', [VIEW, AWARD], 'branch', {
      branchId: world.branchBId,
      departmentId: deptB,
    });
    for (const answer of [...writes(elsewhere), ...reads(elsewhere)]) {
      refused(await answer, 404, 'NOT_FOUND');
    }
    const narrowed = as(manager.token, world.branchBId);
    refused(
      await narrowed.post(`/rfqs/${open.rfq.id}/award`, {
        version: open.rfq.version,
        selections: [choice(open.rfq, 0, open.quotations[0])],
      }),
      404,
      'NOT_FOUND',
    );
  });

  it('a department’s grant, held or handed to a delegate, reads its branch’s and awards none: 403, out of reach', async () => {
    const clerk = await world.person('award-clerk', [VIEW, AWARD], 'department', atA());
    const deputy = await world.person('award-deputy', [], 'own', atA());
    const handed = await request(world.app)
      .put(`/api/v1/platform/delegations/users/${deputy.id}/grants`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send({ ...atA(), permissionKeys: [VIEW, AWARD] });
    expect(handed.status, JSON.stringify(handed.body)).toBe(200);
    for (const who of [clerk, { token: await world.login(deputy.email) }]) {
      for (const answer of writes(who)) refused(await answer, 403, 'FORBIDDEN');
      for (const answer of reads(who)) expect((await answer).status).toBe(200);
      const seen = answered<AdministrationRfqDetailDto>(
        await as(who.token).get(`/rfqs/${done.id}`),
        200,
      );
      expect(actsOf(seen)).toEqual(['signedCopy:outOfReach']);
    }
  });

  it('a holder of the platform’s file keys without `.award` changes no file of an awarded RFQ through the platform (P3 plan §12.2)', async () => {
    await untouchedByPlatform(
      await world.person('award-files', [VIEW, EDIT, ...FILE_KEYS], 'organization'),
      done,
    );
  });
});

describe('an awarder who may not read (P3 plan §4.2, step 10)', () => {
  let awarder: Person;
  beforeAll(async () => {
    awarder = await world.person('awarder', [AWARD], 'branch', {
      branchId: world.branchAId,
      departmentId: deptA,
    });
  });
  const at = (rfq: { id: string }): string => `/rfqs/${rfq.id}/award-signed-copy`;
  const version = async (rfq: { id: string }) => String((await readRfq(rfq.id)).version);
  const file = async (rfq: { id: string }) =>
    as(awarder.token).upload(at(rfq), { version: await version(rfq) }, pdf());

  it('`.award` without `.view` awards and files the sheet, and is answered 204 with no body', async () => {
    const { rfq, quotations } = await evaluated([100, 900]);
    for (const write of [
      () => award(awarder, rfq, [choice(rfq, 0, quotations[0])], { shortfallReason: 'سبب' }),
      () => file(rfq),
      () => file(rfq),
      async () => as(awarder.token).delete(`${at(rfq)}?version=${await version(rfq)}`),
    ]) {
      const res = await write();
      expect([res.status, res.text]).toEqual([204, '']);
    }
    refused(await as(awarder.token).get(at(rfq)), 403, 'FORBIDDEN');
    refused(await as(awarder.token).get(`/rfqs/${rfq.id}/comparison`), 403, 'FORBIDDEN');
  });

  it('files it again after a link that missed, whose version is the latest and not the one on record', async () => {
    const { rfq, quotations } = await evaluated([100, 900]);
    await awarded(rfq, [choice(rfq, 0, quotations[0])], { shortfallReason: 'سبب' });
    expect((await file(rfq)).status).toBe(204);
    landAt('rfq.signedCopy.beforeWrite', () =>
      AdministrationRfqModel.collection.updateOne(
        { _id: new Types.ObjectId(rfq.id) },
        { $inc: { __v: 1 } },
      ),
    );
    refused(await file(rfq), 409, 'STALE_DOCUMENT');
    setAdministrationHookForTests('rfq.signedCopy.beforeWrite', null);

    const again = await file(rfq);
    expect([again.status, again.text], again.text).toEqual([204, '']);
    const versions = (await filesUnder(rfq)).slice(-3);
    expect(versions.map((row) => [row.fileVersion, row.isLatest])).toEqual([
      [1, false],
      [2, false],
      [3, true],
    ]);
    expect((await readRfq(rfq.id)).awardSignedCopy?.fileId).toBe(String(versions[2]?._id));
    // Nor does the trail say that they were refused the file they had just filed.
    const denied = {
      'actor.userId': new Types.ObjectId(awarder.id),
      'changes.new': 'administration/rfq:read',
    };
    expect(await AuditLogModel.countDocuments(denied)).toBe(0);
  });
});

describe('the platform’s own file paths, once awarded (§1.4 item 15)', () => {
  it('accepted, and pinned as such: `.award` beside the platform’s own file key changes a quotation’s file there, and the signed copy itself, and Files audits each', async () => {
    const holder = await world.person(
      'award-platform',
      [VIEW, AWARD, 'file.view', 'file.edit'],
      'organization',
    );
    const { rfq, quotations } = await evaluated([100, 900]);
    const { fileId } = quotations[0].quotationFile;
    const replaced = (one: string) =>
      request(world.app)
        .post(`/api/v1/platform/files/${one}/replace`)
        .set('Authorization', `Bearer ${holder.token}`)
        .attach('file', pdf().buffer, { ...pdf() });
    refused(await replaced(fileId), 403, 'FORBIDDEN');
    const { version } = await awarded(rfq, [choice(rfq, 0, quotations[0])], {
      shortfallReason: 'سبب',
    });
    const filed = answered<AdministrationRfqDetailDto>(
      await as(manager.token).upload(
        `/rfqs/${rfq.id}/award-signed-copy`,
        { version: String(version) },
        pdf(),
      ),
      200,
    );
    const signedId = filed.awardSignedCopy?.fileId ?? '';
    for (const one of [fileId, signedId]) {
      const { id } = answered<{ id: string }>(await replaced(one), 201);
      expect(await FileModel.findById(id).lean()).toMatchObject({ fileVersion: 2, isLatest: true });
      const rows = await AuditLogModel.find({ 'entityRef.entityId': id }).lean().exec();
      expect(rows.map((row) => [row.action, String(row.actor.userId)])).toEqual([
        ['update', holder.id],
      ]);
    }
    const kept = await readRfq(rfq.id);
    expect(
      [(await readBack(quotations[0]))?.quotationFile.fileId, kept.awardSignedCopy?.fileId],
      'the records keep their own',
    ).toEqual([fileId, signedId]);
    expect(kept.version).toBe(filed.version);
  });
});

describe('an award against another act at once (P3 plan §12.2)', () => {
  beforeAll(async () => {
    await setBands([null, 1]);
  });
  afterAll(async () => {
    await setBands([null, 3]);
  });

  const statuses = async (rfq: { id: string }) => (await list(rfq)).map((one) => one.status);
  /** No award is ever half done: one RFQ, its choices settled with it. */
  const twoOffers = () => evaluated([100, 900], [110, 850]);

  it('another award first: the later finds it awarded, and the first’s choice stands', async () => {
    const { rfq, quotations } = await twoOffers();
    const [first, second] = quotations;
    landAt('rfq.award.beforeWrite', async () => {
      setAdministrationHookForTests('rfq.award.beforeWrite', null);
      await awarded(rfq, [choice(rfq, 0, first)]);
    });
    refused(
      await award(manager, rfq, [choice(rfq, 1, second)]),
      422,
      'ADMINISTRATION_INVALID_TRANSITION',
      ['status:awarded'],
    );
    expect(await statuses(rfq)).toEqual(['selected', 'notSelected']);
    expect((await readRfq(rfq.id)).awards.map((one) => one.quotationId)).toEqual([first.id]);
  });

  it('two sent together: exactly one is recorded, and settles every quotation', async () => {
    const { rfq, quotations } = await twoOffers();
    const [first, second] = quotations;
    const answers = await Promise.all([
      award(manager, rfq, [choice(rfq, 0, first)]),
      award(manager, rfq, [choice(rfq, 1, second)]),
    ]);
    const won = answers.findIndex((res) => res.status === 200);
    expect(answers.map((res) => res.status).filter((status) => status === 200)).toHaveLength(1);
    expect([409, 422]).toContain(answers[1 - won]?.status);
    expect(await statuses(rfq)).toEqual(
      won === 0 ? ['selected', 'notSelected'] : ['notSelected', 'selected'],
    );
    expect(await storedRfq(rfq.id)).toMatchObject({ __v: rfq.version + 1 });
    expect(
      (await trail('rfq', rfq.id)).filter((row) =>
        row.changes?.some((change) => change.new === 'awarded'),
      ),
    ).toHaveLength(1);
  });

  it('a withdrawal first, of the offer chosen or of another: the award is asked again, and nothing of it stands', async () => {
    /** The first offer withdrawn under an award that chose the line's lowest, the first or the second. */
    const overtaken = async (line: 0 | 1) => {
      const { rfq, quotations } = await twoOffers();
      landAt('rfq.award.beforeWrite', async () => {
        setAdministrationHookForTests('rfq.award.beforeWrite', null);
        answered(await withdraw(officer, quotations[0]), 200);
      });
      const selections = [choice(rfq, line, quotations[line])];
      refused(await award(manager, rfq, selections), 409, 'STALE_DOCUMENT');
      expect(await storedRfq(rfq.id)).toMatchObject({ status: 'evaluating', awards: [] });
      expect(await statuses(rfq)).toEqual(['withdrawn', 'received']);
      return { rfq, selections };
    };

    // The very offer it chose: pressed again with that one still chosen, it is no longer in hand.
    const its = await overtaken(0);
    const before = [await storedRfq(its.rfq.id), await storedOf(its.rfq)];
    notAwarded(await award(manager, await readRfq(its.rfq.id), its.selections), [
      'selections.0.quotationId:notReceived',
    ]);
    expect([await storedRfq(its.rfq.id), await storedOf(its.rfq)]).toEqual(before);

    // Even an award that chose the other: the count and the lowest offer were judged with this one.
    const others = await overtaken(1);
    await awarded(others.rfq, others.selections);
    expect(await statuses(others.rfq)).toEqual(['withdrawn', 'selected']);
  });

  it('the award first: the withdrawal is refused, and the offer stays chosen', async () => {
    const { rfq, quotations } = await twoOffers();
    landAt('quotation.withdraw.beforeWrite', () => awarded(rfq, [choice(rfq, 0, quotations[0])]));
    refused(await withdraw(officer, quotations[0]), 422, 'ADMINISTRATION_INVALID_TRANSITION', [
      'status:awarded',
    ]);
    expect((await readBack(quotations[0]))?.withdrawReason).toBeNull();
    expect(await statuses(rfq)).toEqual(['selected', 'notSelected']);
  });

  it('a cancel first: the award is refused, and nobody is chosen', async () => {
    const { rfq, quotations } = await twoOffers();
    landAt('rfq.award.beforeWrite', () => acted('cancel', rfq, { reason: 'ألغي الاحتياج' }));
    refused(
      await award(manager, rfq, [choice(rfq, 0, quotations[0])]),
      422,
      'ADMINISTRATION_INVALID_TRANSITION',
      ['status:cancelled'],
    );
    expect(await storedRfq(rfq.id)).toMatchObject({ awards: [], awardedAt: null });
    expect(await statuses(rfq)).toEqual(['notSelected', 'notSelected']);
  });

  it('the award first: the cancel is refused, and the award stands', async () => {
    const { rfq, quotations } = await twoOffers();
    landAt('rfq.cancel.beforeWrite', () => awarded(rfq, [choice(rfq, 0, quotations[0])]));
    refused(
      await act(officer, 'cancel', rfq, { reason: 'ألغي الاحتياج' }),
      422,
      'ADMINISTRATION_INVALID_TRANSITION',
      ['status:awarded'],
    );
    expect(await storedRfq(rfq.id)).toMatchObject({ status: 'awarded', cancelReason: null });
    expect(await statuses(rfq)).toEqual(['selected', 'notSelected']);
  });
});

describe('the seed (P3 plan §12.2)', () => {
  it.each([
    [CATEGORY, { ar: 'عروض أسعار الموردين', en: 'Supplier quotations' }, 20],
    [SIGNED_PAPERS, { ar: 'المستندات الموقعة', en: 'Signed papers' }, 10],
  ])('run twice, keeps one %s category, with an operator’s own rules', async (key, name, mb) => {
    const rows = () => FileCategoryModel.find({ key }).lean().exec();
    const [seeded] = await rows();
    expect(seeded).toMatchObject({
      name,
      allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
      maxSizeMb: mb,
      retentionDays: null,
    });
    await FileCategoryModel.updateOne({ key }, { $set: { retentionDays: 3650 } }).exec();
    await seedAdministration();
    await seedAdministration();
    expect((await rows()).map((row) => [String(row._id), row.retentionDays])).toEqual([
      [String(seeded?._id), 3650],
    ]);
  });

  it('builds the quotation’s indexes, the two unique ones among them', async () => {
    const names = async () =>
      (await AdministrationQuotationModel.collection.indexes()).map((index) => index.name).sort();
    await AdministrationQuotationModel.init();
    await AdministrationQuotationModel.collection.dropIndexes();
    expect(await names()).toEqual(['_id_']);
    await seedAdministration();
    expect(await names()).toEqual([
      '_id_',
      'ix_rfq_status',
      'ux_quotation_file',
      'ux_rfq_supplier',
    ]);
  });
});
