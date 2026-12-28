// «رخص السلاح», tested as decisions with the repository and the directory mocked.
//
// Five things have to hold:
//
//   · the HALVES are kept clean — a company licence stores no «إعفاء ق م», a personal one stores no
//     «مؤمنة/مؤقتة» and no issue date, and CORRECTING the ownership clears the half that no longer
//     applies. The EXPIRY is both halves' and survives a correction, which is the one thing here
//     that the owner's sheet does not say and the live data did;
//   · the holder's code and branch are DENORMALIZED from the directory at write time, and refreshed
//     on an edit — a holder who changed branch is corrected, not left where they were filed;
//   · a licence cannot be filed for somebody who has LEFT (422), while an existing one can still be
//     corrected;
//   · a write is refused (403) when the caller's grant does not reach the holder's branch, and a
//     holder HR places in no branch is reachable by an organization-wide grant only;
//   · the register resolves the holders' names in ONE directory read for the whole page.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { BusinessRuleError, ForbiddenError, ValidationError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { type DirectoryEmployee } from '../../../platform/directory';
import { type SecurityWeaponLicenseDoc } from './weapon-license.model';

const mocks = vi.hoisted(() => ({
  getDirectoryEmployee: vi.fn(),
  getDirectoryEmployees: vi.fn(),
  list: vi.fn(),
  listByEmployee: vi.fn(),
  getById: vi.fn(),
  create: vi.fn(),
  updateById: vi.fn(),
  softDeleteById: vi.fn(),
  record: vi.fn(),
  publishAuditedChange: vi.fn(),
}));

vi.mock('../../../platform/directory', () => ({
  getDirectoryEmployee: mocks.getDirectoryEmployee,
  getDirectoryEmployees: mocks.getDirectoryEmployees,
}));
vi.mock('./weapon-license.repository', () => ({
  securityWeaponLicenseRepository: {
    list: mocks.list,
    listByEmployee: mocks.listByEmployee,
    getById: mocks.getById,
    create: mocks.create,
    updateById: mocks.updateById,
    softDeleteById: mocks.softDeleteById,
  },
}));
vi.mock('../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../platform/realtime', () => ({
  publishAuditedChange: mocks.publishAuditedChange,
}));

const { halvesOf, securityWeaponLicenseService } = await import('./weapon-license.service');

const EMPLOYEE = '65b000000000000000000001';
const BRANCH = '65b0000000000000000000b1';
const OTHER_BRANCH = '65b0000000000000000000b2';
const LICENCE = '65b0000000000000000000c1';
const USER = '65b00000000000000000000a';

const ctx = (scopes: Record<string, string>, branchId: string | null = BRANCH): AuthContext =>
  ({
    userId: USER,
    permissions: scopes,
    branchId,
    departmentId: null,
    sectionId: null,
    activeBranchId: null,
    roles: [],
  }) as unknown as AuthContext;

/** Every write grant, organization-wide — the caller the half and leaver tests care about. */
const ORG = ctx({
  'weaponLicense.view': 'organization',
  'weaponLicense.create': 'organization',
  'weaponLicense.edit': 'organization',
  'weaponLicense.delete': 'organization',
});

const person = (overrides: Partial<DirectoryEmployee> = {}): DirectoryEmployee => ({
  employeeId: EMPLOYEE,
  code: '9910026',
  fullNameAr: 'محمد أحمد على',
  status: 'active',
  branchId: BRANCH,
  departmentId: null,
  jobTitleId: null,
  phone: null,
  governorate: null,
  hiredAt: null,
  address: null,
  ...overrides,
});

const doc = (overrides: Partial<SecurityWeaponLicenseDoc> = {}): SecurityWeaponLicenseDoc =>
  ({
    _id: new Types.ObjectId(LICENCE),
    employeeId: new Types.ObjectId(EMPLOYEE),
    employeeCode: '9910026',
    branchId: new Types.ObjectId(BRANCH),
    ownership: 'company',
    weaponRef: 'W-991',
    notes: null,
    kind: 'secured',
    issuedAt: new Date('2024-01-01T00:00:00.000Z'),
    renewedAt: null,
    expiresAt: new Date('2027-06-30T00:00:00.000Z'),
    militaryExemption: null,
    renewed: null,
    isDeleted: false,
    __v: 3,
    createdAt: new Date('2024-01-01T08:00:00.000Z'),
    updatedAt: new Date('2024-01-01T08:00:00.000Z'),
    ...overrides,
  }) as unknown as SecurityWeaponLicenseDoc;

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.getDirectoryEmployee.mockResolvedValue(person());
  mocks.getDirectoryEmployees.mockResolvedValue(new Map([[EMPLOYEE, person()]]));
  mocks.create.mockImplementation((data: Partial<SecurityWeaponLicenseDoc>) =>
    Promise.resolve(doc(data)),
  );
  mocks.updateById.mockImplementation((_id: string, set: Partial<SecurityWeaponLicenseDoc>) =>
    Promise.resolve(doc(set)),
  );
  mocks.getById.mockResolvedValue(doc());
  mocks.softDeleteById.mockResolvedValue(doc({ isDeleted: true }));
  mocks.record.mockResolvedValue(undefined);
});

describe('halvesOf — the fields that belong to one half only', () => {
  it('keeps the company half and nulls the personal one', () => {
    expect(
      halvesOf({
        ownership: 'company',
        kind: 'temporary',
        issuedAt: '2024-01-01',
        renewedAt: '2026-01-01',
        expiresAt: '2027-06-30',
        militaryExemption: true,
        renewed: true,
      }),
    ).toEqual({
      kind: 'temporary',
      issuedAt: new Date('2024-01-01T00:00:00.000Z'),
      renewedAt: new Date('2026-01-01T00:00:00.000Z'),
      expiresAt: new Date('2027-06-30T00:00:00.000Z'),
      militaryExemption: null,
      renewed: null,
    });
  });

  it('keeps the personal half and the shared dates, and nulls the company-only fields', () => {
    expect(
      halvesOf({
        ownership: 'personal',
        kind: 'secured',
        issuedAt: '2024-01-01',
        renewedAt: null,
        expiresAt: '2027-06-30',
        militaryExemption: true,
        renewed: false,
      }),
    ).toEqual({
      kind: null,
      renewedAt: null,
      // SHARED — a personal weapon licence expires too (123 of them do in the live data).
      expiresAt: new Date('2027-06-30T00:00:00.000Z'),
      // SHARED for the same reason: 33 of the owner's weapon rows carry «إعفاء ق . م» AND an issue
      // date, so a personal licence that could not hold one could not hold his paper.
      issuedAt: new Date('2024-01-01T00:00:00.000Z'),
      militaryExemption: true,
      renewed: false,
    });
  });

  it('reads a missing flag as "not recorded", never as false', () => {
    // «تم التجديد» unanswered is not «لم يتم التجديد»: one is a blank on the sheet, the other is a
    // statement about the licence, and a report counting un-renewed licences must not confuse them.
    expect(halvesOf({ ownership: 'personal' }).renewed).toBeNull();
    expect(halvesOf({ ownership: 'personal', renewed: false }).renewed).toBe(false);
  });
});

describe('create', () => {
  it('denormalizes the holder’s code and branch from the directory', async () => {
    await securityWeaponLicenseService.create(
      { employeeId: EMPLOYEE, ownership: 'company', kind: 'secured', expiresAt: '2027-06-30' },
      ORG,
    );
    const [written] = mocks.create.mock.calls[0] as [Partial<SecurityWeaponLicenseDoc>];
    expect(written.employeeCode).toBe('9910026');
    expect(String(written.branchId)).toBe(BRANCH);
  });

  it('refuses a licence for somebody who has left (422)', async () => {
    mocks.getDirectoryEmployee.mockResolvedValue(person({ status: 'exited' }));
    await expect(
      securityWeaponLicenseService.create({ employeeId: EMPLOYEE, ownership: 'personal' }, ORG),
    ).rejects.toThrow(BusinessRuleError);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('refuses an employee the directory does not know (400, field named)', async () => {
    mocks.getDirectoryEmployee.mockResolvedValue(null);
    await expect(
      securityWeaponLicenseService.create({ employeeId: EMPLOYEE, ownership: 'personal' }, ORG),
    ).rejects.toThrow(ValidationError);
  });

  it('refuses a holder whose branch the grant does not reach (403)', async () => {
    const branchScoped = ctx({ 'weaponLicense.create': 'branch' }, OTHER_BRANCH);
    await expect(
      securityWeaponLicenseService.create(
        { employeeId: EMPLOYEE, ownership: 'personal' },
        branchScoped,
      ),
    ).rejects.toThrow(ForbiddenError);
  });

  it('files for a holder whose branch the grant does reach', async () => {
    const branchScoped = ctx({ 'weaponLicense.create': 'branch' }, BRANCH);
    await securityWeaponLicenseService.create(
      { employeeId: EMPLOYEE, ownership: 'personal', militaryExemption: true },
      branchScoped,
    );
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('refuses an own-scoped grant, whatever branch the holder is in', async () => {
    // `own` is "the records I created", which is not a reach over anybody: the write test is
    // `keyReachesBranch`, and it rejects `own` and `section` outright. Pinned because the obvious
    // wrong implementation — comparing the holder's branch against the caller's HOME branch — lets
    // an own-scoped clerk write for everybody in their own branch.
    await expect(
      securityWeaponLicenseService.create(
        { employeeId: EMPLOYEE, ownership: 'personal' },
        ctx({ 'weaponLicense.create': 'own' }, BRANCH),
      ),
    ).rejects.toThrow(ForbiddenError);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('refuses a caller who holds the key at section scope', async () => {
    await expect(
      securityWeaponLicenseService.create(
        { employeeId: EMPLOYEE, ownership: 'personal' },
        ctx({ 'weaponLicense.create': 'section' }, BRANCH),
      ),
    ).rejects.toThrow(ForbiddenError);
  });

  it('needs an organization-wide grant for a holder HR places in no branch', async () => {
    mocks.getDirectoryEmployee.mockResolvedValue(person({ branchId: null }));
    await expect(
      securityWeaponLicenseService.create(
        { employeeId: EMPLOYEE, ownership: 'personal' },
        ctx({ 'weaponLicense.create': 'branch' }, BRANCH),
      ),
    ).rejects.toThrow(ForbiddenError);
    await securityWeaponLicenseService.create({ employeeId: EMPLOYEE, ownership: 'personal' }, ORG);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });
});

describe('update', () => {
  it('clears the company-only fields when the ownership is corrected, and KEEPS both shared dates', async () => {
    // Filed as a company licence, corrected to personal: «مؤمنة/مؤقتة» and the renewal date must
    // go, because they mean nothing on a personal licence — but the expiry and the issue date are
    // both halves', so a correction must not throw away the date the renewal queue reads, nor the
    // one the owner's «إعفاء ق . م» rows carry beside the exemption.
    await securityWeaponLicenseService.update(
      LICENCE,
      {
        ownership: 'personal',
        expiresAt: '2027-06-30',
        issuedAt: '2024-01-01',
        militaryExemption: true,
        version: 3,
      },
      ORG,
    );
    const [, set] = mocks.updateById.mock.calls[0] as [string, Partial<SecurityWeaponLicenseDoc>];
    expect(set.kind).toBeNull();
    expect(set.renewedAt).toBeNull();
    expect(set.expiresAt).toEqual(new Date('2027-06-30T00:00:00.000Z'));
    expect(set.issuedAt).toEqual(new Date('2024-01-01T00:00:00.000Z'));
    expect(set.militaryExemption).toBe(true);
  });

  it('refreshes the denormalized code and branch from the directory', async () => {
    mocks.getDirectoryEmployee.mockResolvedValue(
      person({ code: '9910099', branchId: OTHER_BRANCH }),
    );
    await securityWeaponLicenseService.update(
      LICENCE,
      { ownership: 'company', kind: 'secured', version: 3 },
      ORG,
    );
    const [, set] = mocks.updateById.mock.calls[0] as [string, Partial<SecurityWeaponLicenseDoc>];
    expect(set.employeeCode).toBe('9910099');
    expect(String(set.branchId)).toBe(OTHER_BRANCH);
  });

  it('leaves the stored code and branch alone when the directory cannot answer', async () => {
    // A holder HR no longer knows is not a reason to blank the code the register prints.
    mocks.getDirectoryEmployee.mockResolvedValue(null);
    await securityWeaponLicenseService.update(
      LICENCE,
      { ownership: 'company', kind: 'secured', version: 3 },
      ORG,
    );
    const [, set] = mocks.updateById.mock.calls[0] as [string, Partial<SecurityWeaponLicenseDoc>];
    expect(set.employeeCode).toBeUndefined();
    expect(set.branchId).toBeUndefined();
  });

  it('corrects a leaver’s existing licence — only a NEW one is refused', async () => {
    mocks.getDirectoryEmployee.mockResolvedValue(person({ status: 'exited' }));
    await securityWeaponLicenseService.update(
      LICENCE,
      { ownership: 'company', kind: 'temporary', version: 3 },
      ORG,
    );
    expect(mocks.updateById).toHaveBeenCalledTimes(1);
  });

  it('refuses when the grant reaches neither the filed branch nor the holder’s current one', async () => {
    mocks.getDirectoryEmployee.mockResolvedValue(person({ branchId: OTHER_BRANCH }));
    await expect(
      securityWeaponLicenseService.update(
        LICENCE,
        { ownership: 'company', version: 3 },
        ctx({ 'weaponLicense.edit': 'branch' }, BRANCH),
      ),
    ).rejects.toThrow(ForbiddenError);
  });
});

describe('the register', () => {
  it('resolves every holder’s name in ONE directory read', async () => {
    mocks.list.mockResolvedValue({
      items: [doc(), doc({ _id: new Types.ObjectId('65b0000000000000000000c2') })],
      meta: { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 },
    });
    const page = await securityWeaponLicenseService.list(
      { page: 1, pageSize: 25, sortBy: 'expiresAt', sortDir: 'asc' },
      ORG,
    );
    expect(mocks.getDirectoryEmployees).toHaveBeenCalledTimes(1);
    expect(page.items.map((row) => row.employeeNameAr)).toEqual(['محمد أحمد على', 'محمد أحمد على']);
  });

  it('keeps a row whose holder the directory cannot name', async () => {
    mocks.getDirectoryEmployees.mockResolvedValue(new Map());
    mocks.list.mockResolvedValue({
      items: [doc()],
      meta: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
    });
    const page = await securityWeaponLicenseService.list(
      { page: 1, pageSize: 25, sortBy: 'expiresAt', sortDir: 'asc' },
      ORG,
    );
    // The licence is a fact about a weapon: a missing name blanks a column, it never drops the row.
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.employeeNameAr).toBeNull();
    expect(page.items[0]?.employeeCode).toBe('9910026');
  });

  it('asks only for rows that HAVE an expiry when filtering the renewal queue', async () => {
    mocks.list.mockResolvedValue({
      items: [],
      meta: { page: 1, pageSize: 25, totalItems: 0, totalPages: 1 },
    });
    await securityWeaponLicenseService.list(
      {
        page: 1,
        pageSize: 25,
        sortBy: 'expiresAt',
        sortDir: 'asc',
        expiringBefore: '2027-01-01',
      },
      ORG,
    );
    const [params] = mocks.list.mock.calls[0] as [{ filter: { $and: unknown[] } }];
    expect(JSON.stringify(params.filter)).toContain('$ne');
  });
});
