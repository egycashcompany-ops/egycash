// The licence date a branch user may set on «السائقين» (owner, 2026-12-22): one calendar day inside
// the window, never emptied, never the epoch a `null` would coerce to.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FLEET_FULL_EDIT_KEYS,
  FLEET_LICENCE_EXPIRY_KEYS,
  FLEET_LICENCE_IMAGE_KEYS,
  LICENCE_EXPIRY_FIRST_DAY,
  SetFleetDriverLicenseExpirySchema,
  SetFleetDriverLicenseImageFieldsSchema,
  licenceExpiryLastDay,
} from './fleet-driver-licence.js';
import { FleetSettingKeys } from './fleet.js';

const NOW = new Date('2026-12-22T10:00:00.000Z');

const parse = (licenseExpiresAt: unknown, version: unknown = 3) =>
  SetFleetDriverLicenseExpirySchema.safeParse({ licenseExpiresAt, version });

afterEach(() => {
  vi.useRealTimers();
});

describe('the licence window', () => {
  it('ends 20 years from Cairo today', () => {
    expect(licenceExpiryLastDay(NOW)).toBe('2046-12-22');
    // 23:30 UTC on the 31st is already 1 January in Cairo.
    expect(licenceExpiryLastDay(new Date('2026-12-31T23:30:00.000Z'))).toBe('2047-01-01');
  });

  it('moves 29 February to 28 February in a year with no 29th', () => {
    expect(licenceExpiryLastDay(new Date('2028-02-29T10:00:00.000Z'))).toBe('2048-02-29');
    expect(licenceExpiryLastDay(new Date('2024-02-29T10:00:00.000Z'))).toBe('2044-02-29');
    expect(licenceExpiryLastDay(new Date('2032-02-29T10:00:00.000Z'))).toBe('2052-02-29');
    // A leap year plus 20 is a leap year, except across a century: 2100 has no 29 February.
    expect(licenceExpiryLastDay(new Date('2080-02-29T10:00:00.000Z'))).toBe('2100-02-28');
  });
});

describe('SetFleetDriverLicenseExpirySchema', () => {
  it('takes the first day and the last day, both included', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const first = parse(LICENCE_EXPIRY_FIRST_DAY);
    expect(first.success).toBe(true);
    expect(first.data?.licenseExpiresAt.toISOString()).toBe('2000-01-01T00:00:00.000Z');
    expect(parse('2046-12-22').success).toBe(true);
  });

  it('refuses the day before the first and the day after the last', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(parse('1999-12-31').success).toBe(false);
    expect(parse('2046-12-23').success).toBe(false);
  });

  it('reads the window when it parses, not when the module loaded', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-12-22T10:00:00.000Z'));
    expect(parse('2047-12-22').success).toBe(true);
  });

  it.each([null, '', true, false, 0, 1, 'abc', '2027-02-30', undefined])(
    'refuses %j — never the 1970 a coerced null would be',
    (value) => {
      expect(parse(value).success).toBe(false);
    },
  );

  it('reduces an ISO instant to the Cairo day it falls on', () => {
    const late = parse('2027-03-05T22:30:00.000Z');
    expect(late.success).toBe(true);
    expect(late.data?.licenseExpiresAt.toISOString()).toBe('2027-03-06T00:00:00.000Z');
  });

  it('takes a version, or null for a driver with no file yet', () => {
    expect(parse('2027-03-05', null).success).toBe(true);
    expect(parse('2027-03-05', 0).success).toBe(true);
    expect(parse('2027-03-05', -1).success).toBe(false);
    expect(parse('2027-03-05', 1.5).success).toBe(false);
    expect(
      SetFleetDriverLicenseExpirySchema.safeParse({ licenseExpiresAt: '2027-03-05' }).success,
    ).toBe(false);
  });

  it('refuses any other field (strict)', () => {
    expect(
      SetFleetDriverLicenseExpirySchema.safeParse({
        licenseExpiresAt: '2027-03-05',
        version: 1,
        licenseNumber: 'X',
      }).success,
    ).toBe(false);
  });
});

describe('SetFleetDriverLicenseImageFieldsSchema — the text field beside the picture', () => {
  const fields = (body: unknown) => SetFleetDriverLicenseImageFieldsSchema.safeParse(body);

  it('reads the version the client saw, and an empty field as «no file yet»', () => {
    expect(fields({ version: '4' })).toMatchObject({ success: true, data: { version: 4 } });
    expect(fields({ version: '0' })).toMatchObject({ success: true, data: { version: 0 } });
    expect(fields({ version: '' })).toMatchObject({ success: true, data: { version: null } });
  });

  it('refuses a missing field, a word, a sign or a fraction, and any other field', () => {
    for (const body of [
      {},
      { version: 'x' },
      { version: '-1' },
      { version: '1.5' },
      { version: '1', licenseNumber: 'X' },
    ]) {
      expect(fields(body).success, JSON.stringify(body)).toBe(false);
    }
  });
});

describe('the keys', () => {
  it('a full write: the four car keys and the driver key', () => {
    expect([...FLEET_FULL_EDIT_KEYS]).toEqual([
      'fleetVehicle.create',
      'fleetVehicle.edit',
      'fleetVehicle.changeStatus',
      'fleetVehicle.delete',
      'fleetDriver.manage',
    ]);
  });

  it('each narrow action: its own key, or the full driver key', () => {
    expect([...FLEET_LICENCE_EXPIRY_KEYS]).toEqual([
      'fleetDriver.editLicenseExpiry',
      'fleetDriver.manage',
    ]);
    expect([...FLEET_LICENCE_IMAGE_KEYS]).toEqual([
      'fleetDriver.uploadLicenseImage',
      'fleetDriver.manage',
    ]);
  });

  it('the full-edit branch is its own setting, apart from the new-car default', () => {
    expect(FleetSettingKeys.FullEditBranchName).toBe('fleet.edit.fullEditBranchName');
    expect(FleetSettingKeys.FullEditBranchName).not.toBe(FleetSettingKeys.DefaultBranchName);
  });
});
