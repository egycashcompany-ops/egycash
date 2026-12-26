// The procurement policy (P3 plan §6.3, §8.3; P3.5): the default its first read writes, once, and no
// later read touches; an edit over the version it was read at, audited with the bands before and
// after, and nothing written when they are the same; the signatories' save, which writes only the
// values sent that differ from the one stored or the one in force, and then sends the policy's own
// signal, cut short or not; the approval chains set for each band, as the page reads them and as a
// new band's number avoids them (P4 plan §6.4); and the policy's key, asked before anything is read
// or written, on all three. The repository, the settings, the audit, the realtime and the platform's
// list of chains are mocked; which bodies are taken
// is the contracts' spec's, and the races are the integration file's.
import {
  AdministrationSettingKeys,
  ErrorCodes,
  type AdministrationSignatoryDto,
  type ApprovalWorkflowDto,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, StaleDocumentError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import { type AdministrationProcurementPolicyDoc } from './procurement-policy.model';

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  ready: vi.fn(),
  inForce: vi.fn(),
  stored: vi.fn(),
  set: vi.fn(),
  record: vi.fn(),
  publish: vi.fn(),
  chains: vi.fn(),
}));
vi.mock('./procurement-policy.repository', () => ({
  administrationProcurementPolicyRepository: {
    ensureCollection: mocks.ready,
    findPolicy: mocks.find,
    create: mocks.create,
    updateById: mocks.update,
  },
}));
vi.mock('../../shared/signatories', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  signatoriesInForce: mocks.inForce,
}));
vi.mock('../../../../platform/settings', () => ({
  settingsService: { resolveAll: mocks.stored, set: mocks.set },
}));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));
vi.mock('../../../../platform/organization', () => ({ departmentRepository: {} }));
vi.mock('../../../../platform/approvals', () => ({
  approvalService: { listWorkflows: mocks.chains },
  // Read as the module's files load: its types, which `administration.module.spec.ts` pins, and the
  // pin a purchase request's schema holds.
  registerApprovalRequestType: () => undefined,
  approvalPinFields: {},
}));

const { administrationProcurementPolicyService: service, procurementPolicyEntityRef } =
  await import('./procurement-policy.service');
const { toAdministrationProcurementPolicyDto } = await import('../../administration.mappers');

const KEY = 'administrationProcurementPolicy.manage';
const POLICY = '64a0000000000000000000c1';
const USER = '64a0000000000000000000aa';

const caller = (permissions: Record<string, DataScope> = { [KEY]: 'organization' }) =>
  ({ userId: USER, permissions }) as unknown as AuthContext;

const policy = (
  over: Partial<AdministrationProcurementPolicyDoc> = {},
): AdministrationProcurementPolicyDoc =>
  ({
    _id: new Types.ObjectId(POLICY),
    key: 'organization',
    quotationBands: [{ upToMinor: null, minimumQuotations: 3 }],
    currency: 'EGP',
    __v: 0,
    ...over,
  }) as unknown as AdministrationProcurementPolicyDoc;

const IN_FORCE: AdministrationSignatoryDto[] = [
  { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: null },
  { role: 'procurementManager', title: 'مدير المشتريات', name: 'مدير تجريبي' },
  { role: 'affairsManager', title: 'مدير الشئون الإدارية', name: null },
];

/** Who signs now, as the cached read answers it: IN_FORCE's, one of them changed. */
const inForce = (changed: Partial<AdministrationSignatoryDto>) =>
  IN_FORCE.map((signatory) =>
    signatory.role === changed.role ? { ...signatory, ...changed } : signatory,
  );

/** The settings as the database holds them: IN_FORCE's six, any of them changed. */
const storedSettings = (over: Record<string, string> = {}) =>
  Object.entries({
    [AdministrationSettingKeys.ProcurementOfficerTitle]: 'مسؤول المشتريات',
    [AdministrationSettingKeys.ProcurementOfficerName]: '',
    [AdministrationSettingKeys.ProcurementManagerTitle]: 'مدير المشتريات',
    [AdministrationSettingKeys.ProcurementManagerName]: 'مدير تجريبي',
    [AdministrationSettingKeys.AffairsManagerTitle]: 'مدير الشئون الإدارية',
    [AdministrationSettingKeys.AffairsManagerName]: '',
    ...over,
  }).map(([key, value]) => ({ key, value, resolvedFrom: 'organization' }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.find.mockResolvedValue(policy());
  mocks.inForce.mockResolvedValue(IN_FORCE);
  mocks.stored.mockResolvedValue(storedSettings());
  mocks.chains.mockResolvedValue([]);
});

/** A chain as the platform's screen keeps it: a purchase order's, for the band of that number. */
const chain = (band: number, over: Partial<ApprovalWorkflowDto> = {}): ApprovalWorkflowDto => ({
  id: String(new Types.ObjectId()),
  requestType: `administration.purchaseOrder.band${band}`,
  department: null,
  branch: null,
  steps: [
    { permissionKey: 'administrationPurchaseOrder.approve', level: 'organization', label: null },
  ],
  isActive: true,
  version: 0,
  updatedAt: '2026-12-23T08:00:00.000Z',
  ...over,
});

describe('the one read of the policy', () => {
  it('writes the default when there is no policy, once its unique index stands, as nobody’s act', async () => {
    mocks.find.mockResolvedValue(null);
    mocks.create.mockResolvedValue(policy());
    expect(await service.ensure()).toEqual(policy());
    expect(mocks.create.mock.calls).toEqual([
      [
        {
          key: 'organization',
          quotationBands: [{ upToMinor: null, minimumQuotations: 3, approvalBand: 1 }],
          currency: 'EGP',
        },
        { by: null },
      ],
    ]);
    expect(mocks.ready.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.create.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('never touches a policy that is there', async () => {
    const edited = policy({ quotationBands: [{ upToMinor: null, minimumQuotations: 1 }], __v: 4 });
    mocks.find.mockResolvedValue(edited);
    expect(await service.ensure()).toBe(edited);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('answers the policy another reader wrote first, and any other failure as it came', async () => {
    const theirs = policy();
    mocks.find.mockResolvedValueOnce(null).mockResolvedValueOnce(theirs);
    mocks.create.mockRejectedValueOnce(new ConflictError(ErrorCodes.DUPLICATE));
    expect(await service.ensure()).toBe(theirs);

    const down = new Error('the database is down');
    mocks.find.mockResolvedValue(null);
    mocks.create.mockRejectedValueOnce(down);
    await expect(service.ensure()).rejects.toBe(down);
  });
});

describe('what the page reads', () => {
  it('is the bands in pounds, the version, and who signs now', async () => {
    mocks.find.mockResolvedValue(
      policy({
        quotationBands: [
          { upToMinor: 5_000_025, minimumQuotations: 1 },
          { upToMinor: null, minimumQuotations: 3 },
        ],
        __v: 2,
      }),
    );
    expect(toAdministrationProcurementPolicyDto(await service.get(caller()))).toEqual({
      quotationBands: [
        // Saved before the approval numbers existed: each reads as its place.
        { upTo: 50_000.25, minimumQuotations: 1, approvalBand: 1, chains: [] },
        { upTo: null, minimumQuotations: 3, approvalBand: 2, chains: [] },
      ],
      signatories: IN_FORCE,
      version: 2,
    });
  });

  it('is each band’s chains by its own number, whatever its place: whom each serves and its desks, no person', async () => {
    mocks.find.mockResolvedValue(
      policy({
        quotationBands: [
          { upToMinor: 100_000, minimumQuotations: 1, approvalBand: 7 },
          { upToMinor: null, minimumQuotations: 3, approvalBand: 1 },
        ],
      }),
    );
    const desk = { ar: 'المدير العام', en: 'General manager' };
    const branch = { ar: 'فرع تجريبي', en: 'Example branch' };
    mocks.chains.mockResolvedValue([
      chain(1, {
        steps: [
          { permissionKey: 'administrationPurchaseOrder.approve', level: 'unit', label: null },
          {
            permissionKey: 'administrationPurchaseOrder.approve',
            level: 'organization',
            label: desk,
          },
        ],
      }),
      chain(1, { branch: { id: 'b1', name: branch } }),
      // Switched off, another document's, and one of a number that no band holds.
      chain(7, { isActive: false }),
      chain(7, { requestType: 'administration.purchaseRequest' }),
      chain(3),
    ]);
    const { quotationBands } = toAdministrationProcurementPolicyDto(await service.get(caller()));
    expect(quotationBands.map(({ approvalBand, chains }) => ({ approvalBand, chains }))).toEqual([
      { approvalBand: 7, chains: [] },
      {
        approvalBand: 1,
        chains: [
          {
            department: null,
            branch: null,
            rungs: [
              { level: 'unit', label: null },
              { level: 'organization', label: desk },
            ],
          },
          { department: null, branch, rungs: [{ level: 'organization', label: null }] },
        ],
      },
    ]);
  });
});

describe('an edit of the bands', () => {
  const body = {
    version: 0,
    quotationBands: [
      { upTo: 1_000.5, minimumQuotations: 1, approvalBand: null },
      { upTo: null, minimumQuotations: 3, approvalBand: null },
    ],
  };
  const stored = [
    { upToMinor: 100_050, minimumQuotations: 1, approvalBand: 1 },
    { upToMinor: null, minimumQuotations: 3, approvalBand: 2 },
  ];

  it('stores them in piasters over the version it read, and audits them before and after', async () => {
    mocks.update.mockResolvedValue(policy({ quotationBands: stored, __v: 1 }));
    const view = await service.update(body, caller());
    expect(mocks.update.mock.calls).toEqual([
      [POLICY, { quotationBands: stored }, { by: USER, version: 0 }],
    ]);
    expect(mocks.record.mock.calls).toEqual([
      [
        {
          entityRef: {
            moduleId: 'administration',
            entityType: 'procurementPolicy',
            entityId: POLICY,
          },
          action: 'update',
          changes: [
            {
              field: 'quotationBands',
              old: [{ upToMinor: null, minimumQuotations: 3, approvalBand: 1 }],
              new: stored,
            },
          ],
        },
      ],
    ]);
    expect(view.policy.__v).toBe(1);
    expect(view.signatories).toBe(IN_FORCE);
  });

  it('gives a new band a number no chain is set for, a switched-off one too, and answers its chains', async () => {
    mocks.chains.mockResolvedValue([chain(1), chain(2, { isActive: false }), chain(3)]);
    mocks.update.mockImplementation((_id: string, set: object) =>
      Promise.resolve(policy({ ...set, __v: 1 })),
    );
    const view = await service.update(
      {
        version: 0,
        quotationBands: [
          { upTo: 1_000, minimumQuotations: 1, approvalBand: null },
          { upTo: null, minimumQuotations: 3, approvalBand: 1 },
        ],
      },
      caller(),
    );
    expect(
      toAdministrationProcurementPolicyDto(view).quotationBands.map(({ approvalBand, chains }) => [
        approvalBand,
        chains.length,
      ]),
    ).toEqual([
      [4, 0],
      [1, 1],
    ]);
  });

  it('writes nothing when the bands sent are the ones stored: no row, and the version stays', async () => {
    const view = await service.update(
      // The number is sent back; the policy, saved before it existed, holds none.
      { version: 0, quotationBands: [{ upTo: null, minimumQuotations: 3, approvalBand: 1 }] },
      caller(),
    );
    expect(view).toEqual({ policy: policy(), chains: new Map(), signatories: IN_FORCE });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('refuses a version the policy has left behind, and writes nothing', async () => {
    mocks.find.mockResolvedValue(policy({ __v: 1 }));
    await expect(service.update(body, caller())).rejects.toBeInstanceOf(StaleDocumentError);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });
});

describe('the signatories’ save', () => {
  const written = () =>
    mocks.set.mock.calls.map(([, entry]) => entry as { key: string; value: unknown });
  const signal = {
    entityRef: procurementPolicyEntityRef(POLICY),
    action: 'update',
    at: expect.any(String) as string,
  };

  it('writes the one value of six that changed, then sends the policy’s signal', async () => {
    // The whole card sent back, one name typed.
    await service.saveSignatories(
      {
        signatories: IN_FORCE.map(({ role, title, name }) => ({
          role,
          title,
          name: role === 'affairsManager' ? 'مدير شئون تجريبي' : (name ?? ''),
        })),
      },
      caller(),
    );
    expect(written()).toEqual([
      {
        key: AdministrationSettingKeys.AffairsManagerName,
        scope: 'organization',
        value: 'مدير شئون تجريبي',
      },
    ]);
    expect(mocks.publish.mock.calls).toEqual([[signal]]);
    expect(mocks.set.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.publish.mock.invocationCallOrder[0] ?? 0,
    );
    // The settings leave their own rows; the policy, which did not change, leaves none.
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('keeps a value not sent, and clears a name sent blank', async () => {
    await service.saveSignatories(
      {
        signatories: [
          { role: 'procurementManager', name: '' },
          { role: 'procurementOfficer', title: 'رئيس قسم الشراء' },
        ],
      },
      caller(),
    );
    expect(written().map(({ key, value }) => [key, value])).toEqual([
      [AdministrationSettingKeys.ProcurementManagerName, ''],
      [AdministrationSettingKeys.ProcurementOfficerTitle, 'رئيس قسم الشراء'],
    ]);
    expect(mocks.publish).toHaveBeenCalledOnce();
  });

  it('writes nothing and signals nothing when nothing sent differs, a blank name included', async () => {
    await service.saveSignatories(
      { signatories: IN_FORCE.map(({ role, title, name }) => ({ role, title, name: name ?? '' })) },
      caller(),
    );
    await service.saveSignatories({ signatories: [] }, caller());
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it('writes a value that differs from the one stored, or from the one still in force', async () => {
    // Someone has saved another name, and the cached read still answers the one before it.
    mocks.stored.mockResolvedValue(
      storedSettings({ [AdministrationSettingKeys.ProcurementManagerName]: 'اسم لاحق' }),
    );
    const save = async (name: string) => {
      mocks.set.mockClear();
      await service.saveSignatories(
        { signatories: [{ role: 'procurementManager', name }] },
        caller(),
      );
      return written().map(({ key, value }) => [key, value]);
    };
    // Both are written: the write is also what clears the cache.
    for (const name of ['مدير تجريبي', 'اسم لاحق']) {
      expect(await save(name)).toEqual([[AdministrationSettingKeys.ProcurementManagerName, name]]);
    }
    expect(mocks.publish).toHaveBeenCalledTimes(2);

    // The later name in force too: sent again, it is no change.
    mocks.inForce.mockResolvedValue(inForce({ role: 'procurementManager', name: 'اسم لاحق' }));
    expect(await save('اسم لاحق')).toEqual([]);
    expect(mocks.publish).toHaveBeenCalledTimes(2);
  });

  it('cut short, answers the failure and still sends the signal; saved again, writes what is not both stored and in force', async () => {
    const title = 'مدير عام الشئون الإدارية';
    const save = () =>
      service.saveSignatories(
        { signatories: [{ role: 'affairsManager', title, name: 'اسم تجريبي' }] },
        caller(),
      );
    const again = async () => {
      mocks.set.mockClear();
      await save();
      return written().map(({ key, value }) => [key, value]);
    };
    const theTitle = [AdministrationSettingKeys.AffairsManagerTitle, title];
    const theName = [AdministrationSettingKeys.AffairsManagerName, 'اسم تجريبي'];
    const down = new Error('the cache is down');
    // At the first value, stored before the cache failed to clear: the old title is still in force.
    mocks.set.mockRejectedValueOnce(down);
    await expect(save()).rejects.toBe(down);
    expect(mocks.set).toHaveBeenCalledOnce();
    expect(mocks.publish.mock.calls).toEqual([[signal]]);
    mocks.stored.mockResolvedValue(
      storedSettings({ [AdministrationSettingKeys.AffairsManagerTitle]: title }),
    );
    expect(await again()).toEqual([theTitle, theName]);

    // At the second, with the first in and in force.
    mocks.stored.mockResolvedValue(storedSettings());
    mocks.publish.mockClear();
    mocks.set.mockResolvedValueOnce(undefined).mockRejectedValueOnce(down);
    await expect(save()).rejects.toBe(down);
    expect(mocks.publish.mock.calls).toEqual([[signal]]);
    mocks.stored.mockResolvedValue(
      storedSettings({ [AdministrationSettingKeys.AffairsManagerTitle]: title }),
    );
    mocks.inForce.mockResolvedValue(inForce({ role: 'affairsManager', title }));
    expect(await again()).toEqual([theName]);
    expect(mocks.publish).toHaveBeenCalledTimes(2);
  });

  it('adds `setting.edit` to the caller for those writes, and nothing else', async () => {
    const ctx = caller({ [KEY]: 'organization', 'administrationItem.view': 'branch' });
    await service.saveSignatories({ signatories: [{ role: 'affairsManager', name: 'أ' }] }, ctx);
    expect(mocks.set.mock.calls[0]?.[0]).toEqual({
      userId: USER,
      permissions: {
        [KEY]: 'organization',
        'administrationItem.view': 'branch',
        'setting.edit': 'organization',
      },
    });
    expect(ctx.permissions).not.toHaveProperty('setting.edit');
  });
});

describe('the policy’s key, at organization scope', () => {
  it.each<[string, Record<string, DataScope>]>([
    // A delegated grant is never organization-wide, so this is a delegate's case too.
    ['held for a branch', { [KEY]: 'branch' }],
    ['not held, `setting.edit` in its place', { 'setting.edit': 'organization' }],
    ['not held at all', {}],
  ])('%s: refused on all three before anything is read or written', async (_case, permissions) => {
    const ctx = caller(permissions);
    for (const act of [
      () => service.get(ctx),
      () => service.update({ version: 0, quotationBands: [] }, ctx),
      () => service.saveSignatories({ signatories: [{ role: 'affairsManager', name: 'أ' }] }, ctx),
    ]) {
      await expect(act()).rejects.toMatchObject({ httpStatus: 403 });
    }
    for (const call of [
      mocks.find,
      mocks.create,
      mocks.update,
      mocks.inForce,
      mocks.stored,
      mocks.set,
      mocks.publish,
      mocks.chains,
    ]) {
      expect(call).not.toHaveBeenCalled();
    }
  });
});
