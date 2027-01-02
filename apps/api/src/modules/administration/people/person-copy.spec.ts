// What a store's document copies of a person: their name, and the code, the job title and the department that
// HR has them under now, the department by its id as well, in the shape its model stores. Nowhere is null,
// and never the text that HR's directory writes for it. The people's reads are mocked.
import { Types } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';
import type { DirectoryEmployee } from '../../../platform/directory';

const mocks = vi.hoisted(() => ({ jobs: vi.fn(), departments: vi.fn() }));
vi.mock('../../../platform/organization', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  jobTitleRepository: { findByIdsSystem: mocks.jobs },
  departmentRepository: { findByIdsSystem: mocks.departments },
}));

const { personCopied } = await import('./person-copy');

const [JOB, DEPARTMENT] = ['64a0000000000000000000c1', '64a0000000000000000000d1'];
const named = (ar: string) => ({ ar, en: ar });
const employee = (over: Partial<DirectoryEmployee> = {}): DirectoryEmployee =>
  ({
    employeeId: '64a0000000000000000000e1',
    code: 'E-010',
    fullNameAr: 'منى سمير',
    jobTitleId: JOB,
    departmentId: DEPARTMENT,
    ...over,
  }) as unknown as DirectoryEmployee;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.jobs.mockResolvedValue([{ name: named('كاتب') }]);
  mocks.departments.mockResolvedValue([{ name: named('الحسابات') }]);
});

it('copies the name, the code, the job title and the department as HR has them', async () => {
  expect(await personCopied(employee())).toEqual({
    name: 'منى سمير',
    snap: {
      employeeCode: 'E-010',
      jobTitle: named('كاتب'),
      departmentId: new Types.ObjectId(DEPARTMENT),
      departmentName: named('الحسابات'),
    },
  });
});

it('of somebody placed nowhere, the department is null, though the directory spells it', async () => {
  for (const departmentId of [null, 'null']) {
    const { snap } = await personCopied(employee({ departmentId } as Partial<DirectoryEmployee>));
    expect(snap).toMatchObject({ departmentId: null, departmentName: null });
  }
  expect(mocks.departments).not.toHaveBeenCalled();
});
