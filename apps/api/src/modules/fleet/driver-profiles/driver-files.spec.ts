// The car's and the driver's file authorizers after «السيارات» and «السائقين» went full-writers-only
// for writes (owner, 2026-12-22). What is held: a write through the platform's file routes needs a
// FULL writer (organization-wide, or a grant reaching the full-edit branch), so a branch user
// outside it — or a holder of the narrow licence key alone — changes no file there, whatever
// `file.*` keys he holds (D6). The narrow Fleet service's own context writes ONE driver file's
// picture, and nothing else. Reads are unchanged.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type DataScope } from '@ecms/contracts';
import { type AuthContext } from '../../../shared/types';

const settings = vi.hoisted(() => ({ resolve: vi.fn() }));
const branches = vi.hoisted(() => ({ findByName: vi.fn() }));
const directory = vi.hoisted(() => ({ getDirectoryEmployees: vi.fn() }));
const profiles = vi.hoisted(() => ({ getById: vi.fn() }));
const vehicles = vi.hoisted(() => ({ getById: vi.fn() }));

vi.mock('../../../platform/settings', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  settingsService: settings,
}));
vi.mock('../../../platform/organization', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  branchRepository: branches,
}));
vi.mock('../../../platform/directory', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...directory,
}));
vi.mock('./driver-profile.repository', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  fleetDriverProfileRepository: profiles,
}));
vi.mock('../vehicles/vehicle.repository', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  fleetVehicleRepository: vehicles,
}));

const { driverProfileFileAuthorizer, licenceWriteContext } = await import('./driver-files');
const { vehicleFileAuthorizer } = await import('../vehicles/vehicle-files');

const HOME = '650000000000000000000101';
const A = '650000000000000000000102';
const PROFILE = '650000000000000000000201';
const OTHER_PROFILE = '650000000000000000000202';
const EMPLOYEE = '650000000000000000000301';
const CAR = '650000000000000000000401';

const ctxOf = (permissions: Record<string, DataScope>, branchId: string = A): AuthContext => ({
  userId: '650000000000000000000999',
  sessionId: 's',
  branchId,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});

/** Every platform file key, as an administrator might hand them out for an unrelated reason. */
const FILE_KEYS: Record<string, DataScope> = {
  'file.view': 'organization',
  'file.create': 'organization',
  'file.edit': 'organization',
  'file.delete': 'organization',
  'file.purge': 'organization',
};

const driver = (ctx: AuthContext, intent: 'read' | 'write', entityId = PROFILE) =>
  driverProfileFileAuthorizer.authorize({ ctx, entityId, intent });
const car = (ctx: AuthContext, intent: 'read' | 'write') =>
  vehicleFileAuthorizer.authorize({ ctx, entityId: CAR, intent });

beforeEach(() => {
  vi.clearAllMocks();
  settings.resolve.mockResolvedValue('المهندسين');
  branches.findByName.mockResolvedValue({ _id: HOME, status: 'active' });
  profiles.getById.mockResolvedValue({ _id: PROFILE, employeeId: EMPLOYEE });
  // The driver sits in branch A.
  directory.getDirectoryEmployees.mockResolvedValue(new Map([[EMPLOYEE, { branchId: A }]]));
  vehicles.getById.mockResolvedValue({ _id: CAR, branchId: A });
});

describe('the driver file authorizer', () => {
  it('a restricted `manage` holder writes no driver file, file keys or not', async () => {
    expect(await driver(ctxOf({ 'fleetDriver.manage': 'branch', ...FILE_KEYS }), 'write')).toBe(
      false,
    );
  });

  it('a full `manage` holder still does: org-wide, or his grant reaches the full-edit branch', async () => {
    expect(await driver(ctxOf({ 'fleetDriver.manage': 'organization' }), 'write')).toBe(true);
    directory.getDirectoryEmployees.mockResolvedValue(new Map([[EMPLOYEE, { branchId: HOME }]]));
    expect(await driver(ctxOf({ 'fleetDriver.manage': 'branch' }, HOME), 'write')).toBe(true);
  });

  it('a holder of the narrow picture key alone writes nothing through the file routes', async () => {
    const narrow = ctxOf({
      'fleetDriver.view': 'branch',
      'fleetDriver.uploadLicenseImage': 'branch',
      ...FILE_KEYS,
    });
    expect(await driver(narrow, 'write')).toBe(false);
  });

  it("the narrow service's context writes its ONE file's picture, and no other file", async () => {
    const narrow = ctxOf({
      'fleetDriver.view': 'branch',
      'fleetDriver.uploadLicenseImage': 'branch',
    });
    const token = licenceWriteContext(narrow, PROFILE);
    expect(await driver(token, 'write')).toBe(true);
    expect(await driver(token, 'write', OTHER_PROFILE)).toBe(false);
    // The request's own context is not the copy: it never carries the right.
    expect(await driver(narrow, 'write')).toBe(false);
  });

  it('reads are unchanged: the driver view, inside its reach', async () => {
    expect(await driver(ctxOf({ 'fleetDriver.view': 'branch' }), 'read')).toBe(true);
    expect(await driver(ctxOf({ 'fleetDriver.view': 'branch' }, HOME), 'read')).toBe(false);
    expect(await driver(ctxOf({ 'fleetDriver.uploadLicenseImage': 'branch' }), 'read')).toBe(false);
    expect(branches.findByName).not.toHaveBeenCalled();
  });
});

describe('the car file authorizer', () => {
  it('a restricted car editor writes no car file, file keys or not', async () => {
    expect(await car(ctxOf({ 'fleetVehicle.edit': 'branch', ...FILE_KEYS }), 'write')).toBe(false);
    expect(vehicles.getById).not.toHaveBeenCalled();
  });

  it('a full car editor still does', async () => {
    expect(await car(ctxOf({ 'fleetVehicle.edit': 'organization' }), 'write')).toBe(true);
    expect(await car(ctxOf({ 'fleetVehicle.edit': 'branch' }, HOME), 'write')).toBe(true);
  });

  it('no full-edit branch: only an organization-wide editor writes', async () => {
    branches.findByName.mockResolvedValue(null);
    expect(await car(ctxOf({ 'fleetVehicle.edit': 'branch' }, HOME), 'write')).toBe(false);
    expect(await car(ctxOf({ 'fleetVehicle.edit': 'organization' }), 'write')).toBe(true);
  });

  it('reads are unchanged', async () => {
    expect(await car(ctxOf({ 'fleetVehicle.view': 'branch' }), 'read')).toBe(true);
    expect(branches.findByName).not.toHaveBeenCalled();
  });
});
