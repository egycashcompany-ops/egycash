// What the two suites of Marketing's contracts share (docs/12-planning/marketing-module-design.md §15,
// M2): a real mongo booted with every module, as production boots; signed-in people holding the
// department's ready-made roles, or exactly the keys a case needs; and a contract taken as far through its
// life as a case starts from, by the same requests a person sends.
//
// NO VALUE HERE IS THE COMPANY'S. The clients, the areas and every price are invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { expect } from 'vitest';
import {
  addDaysYmd,
  cairoYmd,
  type CreateMarketingAnnex,
  type CreateMarketingContract,
  type DataScope,
  type MarketingAnnexDetailDto,
  type MarketingContractDetailDto,
  type MarketingPriceTableDto,
  type MarketingPrices,
} from '@ecms/contracts';
import { bootPlatform } from '../../../src/platform/kernel/bootstrap';
import { buildApp } from '../../../src/app';
import { moduleManifests } from '../../../src/modules';
import { MARKETING_ROLE_BUNDLES } from '../../../src/modules/marketing/marketing-roles';
import { OperationsCurrencyModel } from '../../../src/modules/operations/currencies/currency.model';
import { rbacService } from '../../../src/platform/rbac';
import { RoleModel } from '../../../src/platform/rbac/role.model';
import { settingsService } from '../../../src/platform/settings';
import { userService } from '../../../src/platform/users';
import { disconnectMongo } from '../../../src/infrastructure/database/mongo';

const PASSWORD = 'Str0ng#Pass!';
const API = '/api/v1';

export const TODAY = cairoYmd(new Date());
export const inDays = (days: number): string => addDaysYmd(TODAY, days);

export const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

interface Refusal {
  code: string;
  details?: { field: string; code: string; message: string }[];
}
export const errorOf = (res: request.Response): Refusal => (res.body as { error: Refusal }).error;

/** The answer is this refusal, its first detail holding what is named. */
export const refused = (
  res: request.Response,
  status: number,
  code: string,
  detail?: { field?: string; code?: string; message?: string },
): void => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(errorOf(res).code).toBe(code);
  if (detail !== undefined) expect(errorOf(res).details?.[0]).toMatchObject(detail);
};

/** The answer's data, once it is the success it should be. */
export const done = <T>(res: request.Response, status = 200): T => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return data<T>(res);
};

const apiOf = (app: Express, token: string, userId: string) => {
  const as = (req: request.Test): request.Test => req.set('Authorization', `Bearer ${token}`);
  const at = (path: string): string => `${API}/marketing${path}`;
  const withFile = (path: string, fields: Record<string, string>, name: string) => {
    const req = as(request(app).post(at(path)));
    for (const [field, value] of Object.entries(fields)) void req.field(field, value);
    return req.attach('file', Buffer.from('%PDF-1.4 sample'), {
      filename: name,
      contentType: 'application/pdf',
    });
  };
  return {
    userId,
    get: (path: string) => as(request(app).get(at(path))),
    post: (path: string, body: object = {}) => as(request(app).post(at(path))).send(body),
    put: (path: string, body: object) => as(request(app).put(at(path))).send(body),
    patch: (path: string, body: object) => as(request(app).patch(at(path))).send(body),
    delete: (path: string) => as(request(app).delete(at(path))),
    paper: (path: string, version: number, kindId: string) =>
      withFile(
        `${path}/papers`,
        { kindId, label: 'ملحق فني', version: String(version) },
        'ورقة.pdf',
      ),
    /** `signing` or `registration`, with the signed copy. */
    signed: (path: string, version: number, signedOn: string, how = 'signing') =>
      withFile(`${path}/${how}`, { signedOn, version: String(version) }, 'النسخة الموقعة.pdf'),
    /** Any other path of the API. */
    anywhere: (path: string) => as(request(app).get(`${API}${path}`)),
    send: (path: string, body: object) => as(request(app).post(`${API}${path}`)).send(body),
  };
};
export type Api = ReturnType<typeof apiOf>;

export interface Grant {
  keys: readonly string[];
  scope?: DataScope;
}

let serial = 0;
export const serialNo = (): string => {
  serial += 1;
  return String(serial);
};
export const fresh = (ar: string) => {
  const no = serialNo();
  return { ar: `${ar} ${no}`, en: `Sample ${no}` };
};

export const bootContractsWorld = async (suite: string) => {
  let replSet: MongoMemoryReplSet | null = null;
  const dbName = `ecms-marketing-${suite}-${String(Date.now())}`;
  const external = process.env.MONGO_TEST_URI;
  let mongoUri: string;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    mongoUri = url.toString();
  } else {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    mongoUri = replSet.getUri(dbName);
  }
  await bootPlatform({ mongoUri, modules: moduleManifests });
  const app = buildApp();

  const signedIn = async (who: string, roles: { id: string; scope: DataScope }[]): Promise<Api> => {
    const email = `marketing-${who}@ecms.local`;
    const { user } = await userService.create(
      {
        email,
        firstName: { ar: 'موظف', en: 'Staff' },
        lastName: { ar: who, en: who },
        locale: 'ar',
        organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
      },
      null,
    );
    const id = String(user._id);
    await userService.setPassword(id, PASSWORD, 'passwordReset');
    await userService.forceActivate(id);
    for (const role of roles) await rbacService.ensureAssignment(id, role.id, role.scope);
    const res = await request(app).post(`${API}/auth/login`).send({ email, password: PASSWORD });
    return apiOf(app, done<{ accessToken: string }>(res).accessToken, id);
  };

  /** Somebody holding exactly these keys, for the whole company unless said otherwise. */
  const holder = async (who: string, ...grants: Grant[]): Promise<Api> => {
    const roles = [];
    for (const [index, { keys, scope = 'organization' }] of grants.entries()) {
      const name = `${who} ${String(index)}`;
      const role = await rbacService.createRole(
        { name: { ar: name, en: name }, permissionKeys: [...keys] },
        String(new Types.ObjectId()),
      );
      roles.push({ id: String(role._id), scope });
    }
    return signedIn(who, roles);
  };

  /** A holder of one of the module's ready-made roles. */
  const inRole = async (
    who: string,
    key: string,
    scope: DataScope = 'organization',
  ): Promise<Api> => {
    expect(MARKETING_ROLE_BUNDLES.map((bundle) => bundle.key)).toContain(key);
    const role = await RoleModel.findOne({ key }).orFail().lean<{ _id: Types.ObjectId }>().exec();
    return signedIn(who, [{ id: String(role._id), scope }]);
  };

  // Told by its name, as the live rows are: their codes are the old program's numbers.
  const currency = async (code: string, name: string): Promise<string> =>
    String((await OperationsCurrencyModel.create({ code, name }))._id);
  const pound = await currency('9001', 'جنيه مصري');
  const dollar = await currency('9002', 'دولار');

  const specialist = await inRole('specialist', 'marketing-specialist');
  const manager = await inRole('manager', 'marketing-manager');
  const director = await inRole('director', 'marketing-final-approval');

  const listRow = async (list: string, body: object): Promise<string> =>
    done<{ id: string }>(await specialist.post(`/${list}`, body), 201).id;
  const service = (line = 'cashTransport') => listRow('services', { name: fresh('خدمة'), line });
  const area = (insideAreaId: string | null = null) =>
    listRow('areas', { name: fresh('منطقة'), insideAreaId });
  const paperKind = () => listRow('paper-kinds', { name: fresh('مستند') });
  const client = () => listRow('clients', { name: fresh('عميل'), kind: 'bank' });

  const cash = await service();
  const from = await area();
  const to = await area();

  /** One service on one route, counted by the thousand pounds, with a minimum: figures made up. */
  const prices = (
    price = 7,
    over: Partial<MarketingPrices['rows'][number]> = {},
  ): MarketingPrices => ({
    units: [
      {
        key: 'thousand',
        name: 'ألف جنيه',
        roundUp: true,
        measure: 'amount',
        size: 1000,
        currencyId: pound,
        covers: 'named',
        coveredCurrencyIds: [pound],
      },
    ],
    rows: [
      {
        key: 'row',
        name: 'صف',
        serviceId: cash,
        route: { fromAreaIds: [from], toAreaIds: [to], bothWays: true },
        fixed: null,
        lines: [
          {
            unitKey: 'thousand',
            charge: 'each',
            price,
            currencyId: pound,
            minimumUnits: 3,
            first: null,
          },
        ],
        ...over,
      },
    ],
  });

  const draft = async (
    over: Partial<CreateMarketingContract> = {},
    by: Api = specialist,
  ): Promise<MarketingContractDetailDto> =>
    done(
      await by.post('/contracts', {
        clientId: over.clientId ?? (await client()),
        serviceIds: [cash],
        title: 'عقد نقل أموال',
        startsOn: inDays(-100),
        termMonths: 12,
        renewal: { mode: 'byAgreement', noticeDays: null, increaseBasisPoints: null, note: null },
        ...over,
      }),
      201,
    );

  const contractOf = async (
    id: string,
    by: Api = specialist,
  ): Promise<MarketingContractDetailDto> => done(await by.get(`/contracts/${id}`));
  const annexOf = async (id: string, by: Api = specialist): Promise<MarketingAnnexDetailDto> =>
    done(await by.get(`/annexes/${id}`));
  const tableOf = async (id: string, by: Api = specialist): Promise<MarketingPriceTableDto> =>
    done(await by.get(`/price-tables/${id}`));

  const save = async (tableId: string, table: MarketingPrices): Promise<MarketingPriceTableDto> => {
    const { version } = await tableOf(tableId);
    return done(await specialist.put(`/price-tables/${tableId}`, { ...table, version }));
  };

  /** A draft with its prices typed. */
  const pricedDraft = async (
    over: Partial<CreateMarketingContract> = {},
    table = prices(),
  ): Promise<MarketingContractDetailDto> => {
    const made = await draft(over);
    await save(made.tables[0]?.id ?? '', table);
    return contractOf(made.id);
  };

  type Document = MarketingContractDetailDto | MarketingAnnexDetailDto;
  const pathOf = (document: Document): string =>
    'contractId' in document ? `/annexes/${document.id}` : `/contracts/${document.id}`;

  const submitted = async <D extends Document>(document: D): Promise<D> =>
    done(await specialist.post(`${pathOf(document)}/submission`, { version: document.version }));
  const decided = async <D extends Document>(by: Api, document: D, over: object = {}): Promise<D> =>
    done(
      await by.post(`${pathOf(document)}/approval-decisions`, {
        decision: 'approved',
        version: document.version,
        ...over,
      }),
    );
  /** Through both steps of the chain. */
  const approved = async <D extends Document>(document: D): Promise<D> =>
    decided(director, await decided(manager, await submitted(document)));
  /** Approved, then signed yesterday. */
  const active = async <D extends Document>(document: D): Promise<D> => {
    const ready = await approved(document);
    return done(await manager.signed(pathOf(ready), ready.version, inDays(-1)));
  };

  const annex = async (
    contractId: string,
    over: Partial<CreateMarketingAnnex> = {},
  ): Promise<MarketingAnnexDetailDto> =>
    done(
      await specialist.post(`/contracts/${contractId}/annexes`, {
        kind: 'amendment',
        subject: 'تعديل الأسعار',
        effectiveFrom: inDays(-10),
        changesPrices: true,
        ...over,
      }),
      201,
    );

  const setting = async (key: string, value: unknown): Promise<void> => {
    await settingsService.set(
      {
        userId: manager.userId,
        sessionId: 'seed',
        branchId: null,
        departmentId: null,
        sectionId: null,
        locale: 'en',
        permissions: { 'setting.edit': 'organization' },
        permissionVersion: 1,
        isPrivileged: true,
      },
      { key, scope: 'organization', value },
    );
  };

  return {
    app,
    people: { specialist, manager, director },
    holder,
    inRole,
    pound,
    dollar,
    currency,
    cash,
    from,
    to,
    service,
    area,
    paperKind,
    client,
    prices,
    draft,
    pricedDraft,
    save,
    contractOf,
    annexOf,
    tableOf,
    pathOf,
    submitted,
    decided,
    approved,
    active,
    annex,
    setting,
    stop: async (): Promise<void> => {
      await disconnectMongo();
      if (replSet !== null) await replSet.stop();
    },
  };
};
export type ContractsWorld = Awaited<ReturnType<typeof bootContractsWorld>>;
