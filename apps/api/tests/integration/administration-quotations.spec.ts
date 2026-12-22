// The quotations suppliers answer an RFQ with, over real HTTP, real RBAC, real files and a real
// database (P3 plan §12.2; P3.4): the paper's upload, the recording, its edit, its file's
// replacement, its withdrawal, the list and the bytes; and what the RFQ's cancel settles.
//
// What a mocked spec cannot see: a file read from Files itself, whose record, category, version,
// state and scan decide; one live quotation per supplier and per file, held by the two unique
// indexes when two recordings pass the check together; scope by real grants, under the RFQ alone;
// the platform's own file paths asking the RFQ's authorizer; and each act on a quotation meeting an
// act on its RFQ, whichever lands first, since both write the RFQ's one row.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import {
  MONEY_MAX_AMOUNT,
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationQuotationDto,
  type AdministrationQuotationUploadDto,
  type AdministrationRfqDetailDto,
  type AdministrationSupplierDetailDto,
  type DataScope,
} from '@ecms/contracts';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { fileService } from '../../src/platform/files';
import { FileCategoryModel } from '../../src/platform/files/file-category.model';
import { FileModel } from '../../src/platform/files/file.model';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { seedAdministration } from '../../src/modules/administration/administration.seed';
import { AdministrationQuotationModel } from '../../src/modules/administration/procurement/quotations/quotation.model';
import { administrationQuotationRepository } from '../../src/modules/administration/procurement/quotations/quotation.repository';
import { AdministrationRfqModel } from '../../src/modules/administration/procurement/rfqs/rfq.model';
import { administrationRfqRepository } from '../../src/modules/administration/procurement/rfqs/rfq.repository';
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
const BUYER_KEYS = ['administrationPurchaseRequest.view', VIEW, CREATE, EDIT];
const CATEGORY = 'administration-quotations';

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

/** An RFQ sent to the three suppliers, for ten reams and four cartridges. */
const issued = async (): Promise<AdministrationRfqDetailDto> => {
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
      supplierIds: suppliers.map((one) => one.id),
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

const trail = (entityType: 'quotation' | 'rfq', entityId: string) =>
  AuditLogModel.find({
    'entityRef.moduleId': 'administration',
    'entityRef.entityType': entityType,
    'entityRef.entityId': entityId,
  })
    .sort({ _id: 1 })
    .lean()
    .exec();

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
  // The seeded bundle, not a role made for the case: what it holds is what a buyer has (§9.3).
  const signed = await placed('officer', [], 'own', atA);
  const bundle = await RoleModel.findOne({ key: 'administration-procurement-officer' })
    .lean()
    .exec();
  await rbacService.ensureAssignment(signed.id, String(bundle?._id), 'organization');
  officer = { ...signed, token: await world.login(signed.email) };
}, 240_000);

afterEach(() => {
  vi.restoreAllMocks();
  const points: AdministrationHookPoint[] = [
    'rfq.closeBidding.beforeWrite',
    'rfq.cancel.beforeWrite',
    'quotation.record.beforeWrite',
    'quotation.replaceFile.beforeWrite',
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

  it('accepted, and pinned as such: `.edit` beside the platform’s own file key changes it there while the offers are compared, and Files audits it (§1.4 item 15)', async () => {
    const holder = await world.person(
      'files',
      [VIEW, EDIT, 'file.view', 'file.edit'],
      'organization',
    );
    const platform = (fileId: string, what: 'replace' | 'archive') => {
      const req = request(world.app)
        .post(`/api/v1/platform/files/${fileId}/${what}`)
        .set('Authorization', `Bearer ${holder.token}`);
      return what === 'replace' ? req.attach('file', pdf().buffer, { ...pdf() }) : req;
    };
    const rfq = await issued();
    const quotation = await recorded(rfq);
    const { fileId } = quotation.quotationFile;
    await closed(rfq);
    // The module's own route refuses what the platform's, which knows no slot, lets through.
    refused(await replace(holder, quotation), 422, 'ADMINISTRATION_TRANSITION_BLOCKED', [
      'quotationFile:frozen',
    ]);
    const replaced = answered<{ id: string }>(await platform(fileId, 'replace'), 201);
    expect((await readBack(quotation))?.quotationFile.fileId, 'the quotation keeps its own').toBe(
      fileId,
    );
    const rows = await AuditLogModel.find({ 'entityRef.entityId': replaced.id }).lean().exec();
    expect(rows.map((row) => [row.action, String(row.actor.userId)])).toEqual([
      ['update', holder.id],
    ]);
    // Once the RFQ has ended, those keys change nothing of it.
    await acted('cancel', rfq, { reason: 'ألغي الاحتياج' });
    refused(await platform(replaced.id, 'replace'), 403, 'FORBIDDEN');
    refused(await platform(replaced.id, 'archive'), 403, 'FORBIDDEN');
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

describe('the seed (P3 plan §12.2)', () => {
  it('run twice, keeps one category for the quotations, with an operator’s own rules', async () => {
    const rows = () => FileCategoryModel.find({ key: CATEGORY }).lean().exec();
    const [seeded] = await rows();
    expect(seeded).toMatchObject({
      name: { ar: 'عروض أسعار الموردين', en: 'Supplier quotations' },
      allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
      maxSizeMb: 20,
      retentionDays: null,
    });
    await FileCategoryModel.updateOne({ key: CATEGORY }, { $set: { retentionDays: 3650 } }).exec();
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
