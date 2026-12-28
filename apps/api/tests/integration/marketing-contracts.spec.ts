// Marketing's contracts, annexes and price tables AS DRAFTS, over real HTTP, real RBAC, real Files and a
// real database (docs/12-planning/marketing-module-design.md §5.5–§5.7, §8, §12.2 M2.3). What follows a
// draft is `marketing-contract-life.spec.ts`.
//
// What a mocked spec cannot see: a contract and its table written together or not at all; two saves of
// one table at one moment; what a reader without the prices' key is sent, on every way to a price there
// is; and every route shut to a key held for less than the whole company.
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type MarketingContractDetailDto,
  type MarketingContractDto,
  type MarketingPriceTableDto,
} from '@ecms/contracts';
import { MarketingAreaModel } from '../../src/modules/marketing/lists';
import { MarketingAnnexModel } from '../../src/modules/marketing/annexes/annex.model';
import { MarketingContractModel } from '../../src/modules/marketing/contracts/contract.model';
import { marketingContractRepository } from '../../src/modules/marketing/contracts/contract.repository';
import { MarketingPriceTableModel } from '../../src/modules/marketing/price-tables/price-table.model';
import { MarketingCounterModel } from '../../src/modules/marketing/shared/counter';
import { OperationsCurrencyModel } from '../../src/modules/operations/currencies/currency.model';
import { operationsCurrencyRepository } from '../../src/modules/operations/currencies/currency.repository';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { FileModel } from '../../src/platform/files/file.model';
import {
  bootContractsWorld,
  data,
  done,
  errorOf,
  inDays,
  refused,
  type Api,
  type ContractsWorld,
} from './helpers/marketing-contracts-world';

let world: ContractsWorld;
let specialist: Api;
/** Every key of contracts, and none of prices. */
let blind: Api;

const READS = ['marketingContract.view', 'marketingContract.export'];
const WRITES = ['marketingContract.create', 'marketingContract.edit', 'marketingContract.delete'];

const auditText = async (entityId: string): Promise<string> =>
  JSON.stringify(await AuditLogModel.find({ 'entityRef.entityId': entityId }).lean().exec());

beforeAll(async () => {
  world = await bootContractsWorld('drafts');
  specialist = world.people.specialist;
  blind = await world.holder('blind', { keys: [...READS, ...WRITES] }, { keys: ['file.view'] });
}, 240_000);

afterAll(async () => {
  await world.stop();
});

describe('a contract’s draft', () => {
  it('is made with an empty price table, and its end worked out from its term', async () => {
    const made = await world.draft({ startsOn: '2026-01-01', termMonths: 12 });
    expect(made).toMatchObject({
      status: 'draft',
      endsOn: '2026-12-31',
      termEndsOn: '2026-12-31',
      standing: null,
      pricesShown: true,
      trail: null,
      version: 0,
    });
    expect(made.code).toMatch(/^MC-\d{5}$/u);
    expect(made.tables).toHaveLength(1);
    expect(made.tables[0]).toMatchObject({
      annexId: null,
      effectiveFrom: '2026-01-01',
      activationNo: null,
      inForceToday: false,
    });
    expect([...made.acts].sort()).toEqual(['delete', 'edit', 'submit']);
    expect((await world.tableOf(made.tables[0]?.id ?? '')).rows).toEqual([]);
  });

  it('takes the next code, two at once and after its counter is lost included', async () => {
    const clientId = await world.client();
    const pair = await Promise.all([world.draft({ clientId }), world.draft({ clientId })]);
    await MarketingCounterModel.deleteMany({ key: 'contract:global' });
    const third = await world.draft({ clientId });
    const numbers = [...pair, third].map((row) => Number(row.code.slice(3)));
    expect(new Set(numbers).size).toBe(3);
    expect(numbers[2]).toBe(Math.max(...numbers));
  });

  it('is refused for dates that do not hold together', async () => {
    const create = async (over: object) =>
      specialist.post('/contracts', {
        clientId: await world.client(),
        serviceIds: [world.cash],
        title: 'عقد',
        startsOn: '2026-03-01',
        renewal: { mode: 'none', noticeDays: null, increaseBasisPoints: null, note: null },
        ...over,
      });
    refused(await create({}), 422, 'MARKETING_DATES_INVALID', {
      field: 'endsOn',
      code: 'required',
    });
    refused(await create({ endsOn: '2026-02-28' }), 422, 'MARKETING_DATES_INVALID', {
      field: 'endsOn',
      code: 'beforeStart',
    });
    refused(
      await create({
        endsOn: '2027-02-28',
        renewal: { mode: 'automatic', noticeDays: 30, increaseBasisPoints: null, note: null },
      }),
      422,
      'MARKETING_DATES_INVALID',
      { field: 'termMonths', code: 'required' },
    );
  });

  it('is corrected at the version seen, and keeps an end typed over its term', async () => {
    const made = await world.draft({
      startsOn: '2026-01-01',
      termMonths: 12,
      endsOn: '2026-10-31',
    });
    const moved = done<MarketingContractDetailDto>(
      await specialist.patch(`/contracts/${made.id}`, { version: 0, title: 'عقد معدل' }),
    );
    expect(moved).toMatchObject({ title: 'عقد معدل', endsOn: '2026-10-31', version: 1 });
    // An end sent empty is worked out from the term again.
    const again = done<MarketingContractDetailDto>(
      await specialist.patch(`/contracts/${made.id}`, {
        version: 1,
        endsOn: null,
        startsOn: '2026-02-01',
      }),
    );
    expect(again).toMatchObject({ startsOn: '2026-02-01', endsOn: '2027-01-31' });
    refused(
      await specialist.patch(`/contracts/${made.id}`, { version: 0, title: 'قديم' }),
      409,
      'STALE_DOCUMENT',
    );
  });

  it('chooses no retired client or service, and keeps the ones it already names', async () => {
    const clientId = await world.client();
    const service = await world.service();
    const made = await world.draft({ clientId, serviceIds: [service] });
    done(await specialist.patch(`/clients/${clientId}`, { version: 0, isActive: false }));
    done(await specialist.patch(`/services/${service}`, { version: 0, isActive: false }));
    refused(
      await specialist.patch(`/contracts/${(await world.draft()).id}`, { version: 0, clientId }),
      422,
      'MARKETING_RETIRED_REFERENCE',
      { field: 'clientId' },
    );
    refused(
      await specialist.patch(`/contracts/${(await world.draft()).id}`, {
        version: 0,
        serviceIds: [service],
      }),
      422,
      'MARKETING_RETIRED_REFERENCE',
      { field: 'serviceId' },
    );
    done(
      await specialist.patch(`/contracts/${made.id}`, {
        version: 0,
        clientId,
        serviceIds: [service, world.cash],
      }),
    );
  });

  it('leaves no table and no file behind when it is deleted', async () => {
    const made = await world.draft();
    const withPaper = done<MarketingContractDetailDto>(
      await specialist.paper(`/contracts/${made.id}`, made.version, await world.paperKind()),
      201,
    );
    expect(withPaper.papers).toHaveLength(1);
    refused(await specialist.delete(`/contracts/${made.id}?version=0`), 409, 'STALE_DOCUMENT');
    const gone = await specialist.delete(
      `/contracts/${made.id}?version=${String(withPaper.version)}`,
    );
    expect(gone.status).toBe(204);
    refused(await specialist.get(`/contracts/${made.id}`), 404, 'NOT_FOUND');
    const contractId = new Types.ObjectId(made.id);
    expect(await MarketingPriceTableModel.countDocuments({ contractId, isDeleted: false })).toBe(0);
    expect(
      await FileModel.countDocuments({ 'entityRef.entityId': made.id, isDeleted: false }),
    ).toBe(0);
  });

  it('keeps its files when its deletion is refused at the last moment', async () => {
    const made = await world.draft();
    const withPaper = done<MarketingContractDetailDto>(
      await specialist.paper(`/contracts/${made.id}`, made.version, await world.paperKind()),
      201,
    );
    // Somebody else's write lands between the read and the deletion.
    const missed = vi.spyOn(marketingContractRepository, 'deleteDraft').mockResolvedValueOnce(null);
    refused(
      await specialist.delete(`/contracts/${made.id}?version=${String(withPaper.version)}`),
      409,
      'STALE_DOCUMENT',
    );
    missed.mockRestore();
    const paperId = withPaper.papers[0]?.paperId ?? '';
    expect((await specialist.get(`/contracts/${made.id}/papers/${paperId}`)).status).toBe(200);
  });

  it('writes no contract when its table cannot be written', async () => {
    const before = await MarketingContractModel.countDocuments();
    const failing = vi
      .spyOn(MarketingPriceTableModel, 'create')
      .mockRejectedValueOnce(new Error('no table'));
    const clientId = await world.client();
    const res = await specialist.post('/contracts', {
      clientId,
      serviceIds: [world.cash],
      title: 'عقد',
      startsOn: '2026-01-01',
      termMonths: 12,
      renewal: { mode: 'none', noticeDays: null, increaseBasisPoints: null, note: null },
    });
    failing.mockRestore();
    expect(res.status).toBe(500);
    expect(await MarketingContractModel.countDocuments()).toBe(before);
  });
});

describe('the register', () => {
  it('is searched by the contract and by its client, filtered, sorted and paged', async () => {
    const clientId = await world.client();
    const other = await world.service('atm');
    const first = await world.draft({ clientId, title: 'توريد فئات', startsOn: '2026-05-01' });
    const second = await world.draft({
      clientId,
      title: 'عقد ثان',
      startsOn: '2026-01-01',
      serviceIds: [other],
      clientReference: 'REF-778',
    });
    const codes = async (query: object) =>
      data<MarketingContractDto[]>(await specialist.get('/contracts').query(query)).map(
        (row) => row.code,
      );
    expect(await codes({ search: first.client.code })).toEqual([second.code, first.code]);
    expect(await codes({ search: first.client.name.ar })).toEqual([second.code, first.code]);
    expect(await codes({ search: 'توريد' })).toEqual([first.code]);
    expect(await codes({ search: 'ref-778' })).toEqual([second.code]);
    expect(await codes({ clientId, serviceId: other })).toEqual([second.code]);
    expect(await codes({ clientId, sortBy: 'startsOn', sortDir: 'asc' })).toEqual([
      second.code,
      first.code,
    ]);
    expect(await codes({ clientId, status: 'active' })).toEqual([]);
    const paged = await specialist.get('/contracts').query({ clientId, page: 2, pageSize: 1 });
    expect(data<MarketingContractDto[]>(paged).map((row) => row.code)).toEqual([first.code]);
    expect((paged.body as { meta: object }).meta).toMatchObject({ totalItems: 2, totalPages: 2 });
  });

  it('is exported as a file, in the reader’s language, and audited', async () => {
    const made = await world.draft({ title: '=1+1' });
    const res = await specialist
      .get('/contracts/export')
      .query({ clientId: made.client.id, locale: 'en' });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const [header, row, ...rest] = res.text.trim().split('\n');
    expect(header).toContain('Contract code');
    expect(row).toContain(made.code);
    // What somebody typed is never a formula in the reader's sheet.
    expect(row).not.toContain(',=1+1');
    expect(rest).toEqual([]);
    const entry = await AuditLogModel.findOne({
      'entityRef.moduleId': 'marketing',
      action: 'export',
    })
      .sort({ _id: -1 })
      .lean<{ changes: { field: string; new: unknown }[] }>()
      .orFail();
    expect(entry.changes[0]).toMatchObject({ field: 'rowCount', new: 1 });
  });
});

describe('a price table', () => {
  it('is saved whole, unfinished too, and moves its draft’s version', async () => {
    const made = await world.draft();
    const tableId = made.tables[0]?.id ?? '';
    const saved = await world.save(tableId, world.prices(7.25));
    expect(saved).toMatchObject({ version: 1, status: 'draft', mayEdit: true, base: null });
    expect(saved.rows[0]?.lines[0]).toMatchObject({ price: 7.25, minimumUnits: 3 });
    expect((await world.contractOf(made.id)).version).toBe(made.version + 1);
    // Nobody submits a contract whose prices they have not seen.
    refused(
      await specialist.post(`/contracts/${made.id}/submission`, { version: made.version }),
      409,
      'STALE_DOCUMENT',
    );
    const unfinished = await world.save(tableId, { ...world.prices(), rows: [] });
    expect(unfinished.rows).toEqual([]);
  });

  it('lets one of two saves at one moment through', async () => {
    const made = await world.draft();
    const path = `/price-tables/${made.tables[0]?.id ?? ''}`;
    const answers = await Promise.all(
      [5, 6].map((price) => specialist.put(path, { ...world.prices(price), version: 0 })),
    );
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    const kept = answers.find((res) => res.status === 200);
    const price = kept && data<MarketingPriceTableDto>(kept).rows[0]?.lines[0]?.price;
    expect((await world.tableOf(made.tables[0]?.id ?? '')).rows[0]?.lines[0]?.price).toBe(price);
  });

  it('names only areas, services and currencies that are there and in use', async () => {
    const made = await world.draft();
    const path = `/price-tables/${made.tables[0]?.id ?? ''}`;
    const saveWith = (table: object) =>
      specialist.put(path, { ...world.prices(), ...table, version: 0 });
    const [row] = world.prices().rows;
    const [unit] = world.prices().units;
    const old = await world.area();
    done(await specialist.patch(`/areas/${old}`, { version: 0, isActive: false }));
    refused(
      await saveWith({
        rows: [{ ...row, route: { fromAreaIds: [old], toAreaIds: [world.to], bothWays: false } }],
      }),
      422,
      'MARKETING_RETIRED_REFERENCE',
      { field: 'areaId', message: old },
    );
    const nobody = String(new Types.ObjectId());
    refused(await saveWith({ rows: [{ ...row, serviceId: nobody }] }), 404, 'NOT_FOUND');
    refused(
      await saveWith({ units: [{ ...unit, currencyId: nobody }] }),
      422,
      'MARKETING_SOURCE_ROW_UNKNOWN',
      { field: 'currencyId', message: nobody },
    );
    const retired = await world.currency('9005', 'عملة قديمة');
    await OperationsCurrencyModel.updateOne({ _id: retired }, { isActive: false });
    refused(
      await saveWith({ units: [{ ...unit, currencyId: retired }] }),
      422,
      'MARKETING_RETIRED_REFERENCE',
      { field: 'currencyId', message: retired },
    );
  });

  it('is read but not saved while Operations’ currencies do not answer', async () => {
    const made = await world.draft();
    const tableId = made.tables[0]?.id ?? '';
    const silent = vi
      .spyOn(operationsCurrencyRepository, 'listAll')
      .mockRejectedValue(new Error('down'));
    const read = await world.tableOf(tableId);
    const saved = await specialist.put(`/price-tables/${tableId}`, {
      ...world.prices(),
      version: 0,
    });
    const listed = await specialist.get('/currencies');
    silent.mockRestore();
    expect(read.currencies).toBeNull();
    refused(saved, 503, 'MARKETING_SOURCE_UNAVAILABLE', { code: 'currencies' });
    refused(listed, 503, 'MARKETING_SOURCE_UNAVAILABLE');
  });

  it('tells its page the areas, the currencies and the contract’s services', async () => {
    const inside = await world.area(world.from);
    const other = await world.service('atm');
    const made = await world.draft({ serviceIds: [other, world.cash] });
    const table = await world.tableOf(made.tables[0]?.id ?? '');
    expect(table.services.map(({ id }) => id)).toEqual([world.cash, other]);
    expect(table.areas.find(({ id }) => id === inside)?.insideAreaId).toBe(world.from);
    expect(table.currencies?.find(({ id }) => id === world.pound)?.isPound).toBe(true);
    expect(table.currencies?.find(({ id }) => id === world.dollar)?.isPound).toBe(false);
    expect(table.contract).toMatchObject({ id: made.id, code: made.code });
  });
});

describe('what a reader without the prices’ key is sent', () => {
  /** In the texts, the comment, the figures and the file names, wherever one could come out. */
  const SECRET = '7313';

  const priced = async (): Promise<MarketingContractDetailDto> => {
    const made = await world.pricedDraft(
      {
        paymentTerms: `شهري ${SECRET}`,
        penalties: `غرامة ${SECRET}`,
        notes: `ملاحظة ${SECRET}`,
        renewal: {
          mode: 'none',
          noticeDays: null,
          increaseBasisPoints: 500,
          note: `زيادة ${SECRET}`,
        },
      },
      world.prices(Number(SECRET)),
    );
    return done(
      await specialist.paper(`/contracts/${made.id}`, made.version, await world.paperKind()),
      201,
    );
  };

  it('holds no amount: not in the contract, the export, the trail, the papers or Files', async () => {
    const made = await priced();
    const paperId = made.papers[0]?.paperId ?? '';
    const read = await blind.get(`/contracts/${made.id}`);
    expect(read.status).toBe(200);
    expect(read.text).not.toContain(SECRET);
    expect(data<MarketingContractDetailDto>(read)).toMatchObject({
      pricesShown: false,
      papers: [],
      paymentTerms: null,
      renewal: { note: null, increaseBasisPoints: 500 },
    });
    refused(await blind.get(`/price-tables/${made.tables[0]?.id ?? ''}`), 403, 'FORBIDDEN');
    refused(await blind.get(`/contracts/${made.id}/papers/${paperId}`), 403, 'FORBIDDEN');
    refused(await blind.get('/currencies'), 403, 'FORBIDDEN');
    expect((await blind.get('/contracts/export')).text).not.toContain(SECRET);
    expect(await auditText(made.id)).not.toContain(SECRET);

    const stored = await FileModel.findOne({ 'entityRef.entityId': made.id }).orFail().exec();
    const filePath = `/platform/files/${String(stored._id)}`;
    expect((await blind.anywhere(filePath)).status).not.toBe(200);
    const sighted = await world.holder('sighted', {
      keys: ['file.view', 'marketingContract.view', 'marketingPrice.view'],
    });
    expect((await sighted.anywhere(filePath)).status).toBe(200);
    expect((await sighted.get(`/contracts/${made.id}/papers/${paperId}`)).status).toBe(200);
  });

  it('may be corrected by them, but for the texts they cannot read', async () => {
    const made = await priced();
    const path = `/contracts/${made.id}`;
    const { version } = made;
    for (const sent of [
      { paymentTerms: 'نص' },
      { notes: null },
      { renewal: { ...made.renewal, note: 'نص' } },
    ]) {
      refused(await blind.patch(path, { ...sent, version }), 403, 'FORBIDDEN');
    }
    done(
      await blind.patch(path, {
        title: 'عنوان جديد',
        renewal: { ...made.renewal, note: null, noticeDays: 60 },
        version,
      }),
    );
    // Sent empty by somebody who could not read it, the note stays.
    const { renewal } = await world.contractOf(made.id);
    expect(renewal).toMatchObject({ noticeDays: 60, note: `زيادة ${SECRET}` });
  });

  it('is a draft like any other when they make one, with none of those texts', async () => {
    const made = await world.draft({}, blind);
    expect(made).toMatchObject({ pricesShown: false, paymentTerms: null });
    const clientId = await world.client();
    refused(
      await blind.post('/contracts', {
        clientId,
        serviceIds: [world.cash],
        title: 'عقد',
        startsOn: '2026-01-01',
        termMonths: 12,
        notes: 'نص',
        renewal: { mode: 'none', noticeDays: null, increaseBasisPoints: null, note: null },
      }),
      403,
      'FORBIDDEN',
    );
  });
});

describe('an annex’s draft', () => {
  it('is made for a contract in force only, and copies its prices, raised', async () => {
    const early = await world.pricedDraft();
    refused(
      await specialist.post(`/contracts/${early.id}/annexes`, {
        kind: 'amendment',
        subject: 'تعديل',
        effectiveFrom: inDays(0),
        changesPrices: false,
      }),
      422,
      'MARKETING_INVALID_TRANSITION',
      { code: 'draft' },
    );
    const contract = await world.active(await world.pricedDraft({}, world.prices(7.25)));
    const annex = await world.annex(contract.id, { increaseBasisPoints: 1000 });
    expect(annex).toMatchObject({ no: 1, status: 'draft', contractId: contract.id });
    const table = await world.tableOf(annex.priceTableId ?? '');
    // 7.25 raised by a tenth is 7.975, which is 7.98 to the piaster.
    expect(table.rows[0]?.lines[0]?.price).toBe(7.98);
    expect(table.base).toMatchObject({ id: contract.tables[0]?.id });
    expect(table.base?.rows[0]?.lines[0]?.price).toBe(7.25);
    expect(table).toMatchObject({ outdated: false, laterTable: null, annex: { no: 1 } });

    const plain = await world.annex(contract.id, { changesPrices: false });
    expect(plain).toMatchObject({ no: 2, priceTableId: null });
    const gone = await specialist.delete(`/annexes/${plain.id}?version=${String(plain.version)}`);
    expect(gone.status).toBe(204);
    const seen = await world.contractOf(contract.id);
    expect(seen.annexes.map(({ no }) => no)).toEqual([1]);
    expect(seen.tables).toHaveLength(2);
  });

  it('keeps its dates inside its contract’s', async () => {
    const contract = await world.active(await world.pricedDraft());
    const create = (over: object) =>
      specialist.post(`/contracts/${contract.id}/annexes`, {
        kind: 'amendment',
        subject: 'تعديل',
        effectiveFrom: inDays(0),
        changesPrices: false,
        ...over,
      });
    refused(await create({ effectiveFrom: inDays(-101) }), 422, 'MARKETING_DATES_INVALID', {
      field: 'effectiveFrom',
      code: 'beforeContract',
    });
    refused(await create({ effectiveFrom: inDays(900) }), 422, 'MARKETING_DATES_INVALID', {
      field: 'effectiveFrom',
      code: 'afterEnd',
    });
    refused(await create({ kind: 'renewal' }), 422, 'MARKETING_DATES_INVALID', {
      field: 'newEndsOn',
      code: 'required',
    });
    refused(await create({ newEndsOn: inDays(-1) }), 422, 'MARKETING_DATES_INVALID', {
      field: 'newEndsOn',
      code: 'beforeStart',
    });
  });

  it('gives two made at one moment a number each', async () => {
    const contract = await world.active(await world.pricedDraft());
    const made = await Promise.all([1, 2, 3].map(() => world.annex(contract.id)));
    expect(made.map(({ no }) => no).sort()).toEqual([1, 2, 3]);
    expect(await MarketingAnnexModel.countDocuments({ isDeleted: false })).toBeGreaterThan(2);
  });
});

describe('every path', () => {
  const ID = String(new Types.ObjectId());
  const record = (base: string): [string, string, string][] => [
    ['get', `${base}/${ID}`, 'marketingContract.view'],
    ['patch', `${base}/${ID}`, 'marketingContract.edit'],
    ['delete', `${base}/${ID}?version=0`, 'marketingContract.delete'],
    ['post', `${base}/${ID}/papers`, 'marketingContract.edit'],
    ['get', `${base}/${ID}/papers/${ID}`, 'marketingContract.view'],
    ['delete', `${base}/${ID}/papers/${ID}?version=0`, 'marketingContract.edit'],
    ['post', `${base}/${ID}/submission`, 'marketingContract.edit'],
    ['delete', `${base}/${ID}/submission?version=0`, 'marketingContract.edit'],
    ['post', `${base}/${ID}/approval-decisions`, 'marketingContract.approve'],
    ['post', `${base}/${ID}/reopening`, 'marketingContract.edit'],
    ['post', `${base}/${ID}/signing`, 'marketingContract.sign'],
    ['post', `${base}/${ID}/registration`, 'marketingContract.register'],
  ];
  const paths: [string, string, string][] = [
    ['get', '/contracts', 'marketingContract.view'],
    ['post', '/contracts', 'marketingContract.create'],
    ['get', '/contracts/export', 'marketingContract.export'],
    ...record('/contracts'),
    ['post', `/contracts/${ID}/annexes`, 'marketingContract.create'],
    ['post', `/contracts/${ID}/termination`, 'marketingContract.sign'],
    ...record('/annexes'),
    ['get', `/price-tables/${ID}`, 'marketingContract.view'],
    ['put', `/price-tables/${ID}`, 'marketingPrice.edit'],
    ['post', `/price-tables/${ID}/base`, 'marketingPrice.edit'],
    ['get', '/currencies', 'marketingPrice.view'],
  ];
  const all = [...new Set(paths.map(([, , key]) => key))];
  const call = (by: Api, method: string, path: string) =>
    method === 'get' || method === 'delete'
      ? by[method](path)
      : by[method as 'post' | 'put' | 'patch'](path, {});

  it('is shut without its key, and to its key held for less than the company', async () => {
    const own = await world.holder('own-only', { keys: all, scope: 'own' });
    for (const [method, path] of paths) {
      const res = await call(own, method, path);
      expect(res.status, `${method} ${path} at own scope`).toBe(403);
    }
    // Each key opens its own paths and no other's.
    for (const key of all) {
      const without = await world.holder(`without-${key.replace('.', '-').toLowerCase()}`, {
        keys: ['file.view', ...all.filter((other) => other !== key)],
      });
      for (const [method, path] of paths.filter(([, , needs]) => needs === key)) {
        const res = await call(without, method, path);
        // A decision is open to the final step's key and to the override's, which nobody here holds.
        expect(res.status, `${method} ${path} without ${key}`).toBe(403);
        expect(errorOf(res).code).toBe('FORBIDDEN');
      }
    }
  });

  it('that adds an annex with prices takes the prices’ key too', async () => {
    const contract = await world.active(await world.pricedDraft());
    refused(
      await blind.post(`/contracts/${contract.id}/annexes`, {
        kind: 'amendment',
        subject: 'تعديل',
        effectiveFrom: inDays(0),
        changesPrices: true,
      }),
      403,
      'FORBIDDEN',
    );
  });
});

it('keeps a retired area named by a table readable', async () => {
  const made = await world.pricedDraft();
  await MarketingAreaModel.updateOne({ _id: world.from }, { isActive: false });
  const table = await world.tableOf(made.tables[0]?.id ?? '');
  await MarketingAreaModel.updateOne({ _id: world.from }, { isActive: true });
  expect(table.areas.find(({ id }) => id === world.from)?.isActive).toBe(false);
});
