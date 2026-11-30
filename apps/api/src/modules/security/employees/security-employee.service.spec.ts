// «بيانات الموظف الرئيسية», tested as decisions with the directory seam mocked.
//
// Four things have to hold, and three of them are about the national ID.
//
// The register reads in the READER'S scope and joins the identity facts to the roster. The
// national ID is MASKED unless the caller was granted `securityEmployee.viewSensitive` — and the
// row says which it is, so no screen has to infer it. A person HR cannot answer for shows blank
// identity columns rather than an invented value. And the identity facts are fetched for the
// whole page in ONE call, which is the reason the batch lookup exists at all: a register that
// asked per row would issue twenty-five queries to draw one page.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type DirectoryEmployeeListing,
  type DirectoryIdentityFacts,
} from '../../../platform/directory';
import { NotFoundError } from '../../../shared/errors';
import { type ScopeSelector } from '../../../shared/types';

const mocks = vi.hoisted(() => ({
  searchDirectoryEmployees: vi.fn(),
  getDirectoryIdentityFactsBatch: vi.fn(),
}));

vi.mock('../../../platform/directory', () => ({
  searchDirectoryEmployees: mocks.searchDirectoryEmployees,
  getDirectoryIdentityFactsBatch: mocks.getDirectoryIdentityFactsBatch,
}));

const { securityEmployeeService } = await import('./security-employee.service');

const EMPLOYEE = '65b000000000000000000001';
const OTHER = '65b000000000000000000002';
const SCOPE: ScopeSelector = {
  scope: 'organization',
  userId: '65b00000000000000000000a',
  branchId: null,
  departmentId: null,
  sectionId: null,
};

const listing = (employeeId: string, code: string): DirectoryEmployeeListing => ({
  employeeId,
  code,
  fullNameAr: 'محمد أحمد على',
  status: 'active',
  branchId: null,
  departmentId: null,
  jobTitleId: null,
  phone: null,
  governorate: null,
  hiredAt: null,
  address: 'شارع أحمد عرابى، العجوزة',
  userId: null,
  exitedAt: null,
});

const facts = (nationalId: string | null): DirectoryIdentityFacts => ({
  nationalId,
  sectionId: null,
  birthDate: new Date('1990-03-14T00:00:00.000Z'),
  educationLevel: 'bachelor',
  militaryStatus: 'completed',
});

const page = (items: DirectoryEmployeeListing[]) => ({
  items,
  meta: { page: 1, pageSize: 25, totalItems: items.length, totalPages: 1 },
});

const query = {
  status: 'all' as const,
  sortBy: 'name' as const,
  sortDir: 'asc' as const,
  page: 1,
  pageSize: 25,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.searchDirectoryEmployees.mockResolvedValue(page([listing(EMPLOYEE, '0100026')]));
  mocks.getDirectoryIdentityFactsBatch.mockResolvedValue(
    new Map([[EMPLOYEE, facts('29003141234567')]]),
  );
});

describe('security employee register', () => {
  it('masks the national ID for a reader without viewSensitive, and says so', async () => {
    const result = await securityEmployeeService.list(query, SCOPE, false);

    const row = result.items[0];
    expect(row?.nationalId).toBe('290*******4567');
    expect(row?.nationalIdUnmasked).toBe(false);
    // The rest of the identity facts are NOT sensitive and are printed either way.
    expect(row?.birthDate).toBe('1990-03-14');
    expect(row?.educationLevel).toBe('bachelor');
    expect(row?.militaryStatus).toBe('completed');
  });

  it('prints the national ID in full for a reader who holds viewSensitive', async () => {
    const result = await securityEmployeeService.list(query, SCOPE, true);

    expect(result.items[0]?.nationalId).toBe('29003141234567');
    expect(result.items[0]?.nationalIdUnmasked).toBe(true);
  });

  it('reads the directory in the caller’s scope', async () => {
    await securityEmployeeService.list(query, SCOPE, false);

    expect(mocks.searchDirectoryEmployees).toHaveBeenCalledWith(
      expect.objectContaining({ scope: SCOPE, status: 'all' }),
    );
  });

  it('asks for the whole page’s identity facts in one call', async () => {
    mocks.searchDirectoryEmployees.mockResolvedValue(
      page([listing(EMPLOYEE, '0100026'), listing(OTHER, '0100027')]),
    );
    mocks.getDirectoryIdentityFactsBatch.mockResolvedValue(new Map());

    await securityEmployeeService.list(query, SCOPE, false);

    expect(mocks.getDirectoryIdentityFactsBatch).toHaveBeenCalledTimes(1);
    expect(mocks.getDirectoryIdentityFactsBatch).toHaveBeenCalledWith([EMPLOYEE, OTHER]);
  });

  it('leaves the identity columns blank for somebody HR cannot answer for', async () => {
    mocks.getDirectoryIdentityFactsBatch.mockResolvedValue(new Map());

    const row = (await securityEmployeeService.list(query, SCOPE, true)).items[0];

    expect(row?.nationalId).toBeNull();
    expect(row?.nationalIdUnmasked).toBe(false);
    expect(row?.birthDate).toBeNull();
    expect(row?.educationLevel).toBeNull();
    expect(row?.militaryStatus).toBeNull();
    // The roster facts are still there — the row is a person, just one with no file on them.
    expect(row?.code).toBe('0100026');
  });

  it('answers a null national ID as null rather than masking nothing', async () => {
    mocks.getDirectoryIdentityFactsBatch.mockResolvedValue(new Map([[EMPLOYEE, facts(null)]]));

    const row = (await securityEmployeeService.list(query, SCOPE, false)).items[0];

    expect(row?.nationalId).toBeNull();
    expect(row?.nationalIdUnmasked).toBe(false);
  });
});

describe('one security employee', () => {
  it('returns the person found in the caller’s scope', async () => {
    const row = await securityEmployeeService.get(EMPLOYEE, SCOPE, true);

    expect(row.employeeId).toBe(EMPLOYEE);
    expect(row.nationalId).toBe('29003141234567');
    expect(mocks.searchDirectoryEmployees).toHaveBeenCalledWith(
      expect.objectContaining({ employeeIds: [EMPLOYEE], status: 'all', scope: SCOPE }),
    );
  });

  it('404s for somebody the caller’s scope does not reach', async () => {
    mocks.searchDirectoryEmployees.mockResolvedValue(page([]));

    await expect(securityEmployeeService.get(EMPLOYEE, SCOPE, true)).rejects.toThrow(
      NotFoundError,
    );
  });
});
