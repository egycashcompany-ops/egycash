// Which one-phone rule refused a registration (D13): read from the duplicate key the database
// names, so «you already have a phone» is told apart from «this credential is taken».
import { describe, expect, it } from 'vitest';
import { mobileDeviceDuplicateOf } from './mobile-device.repository';

const duplicate = (keyPattern: unknown) =>
  Object.assign(new Error('E11000 duplicate key'), { code: 11000, keyPattern });

describe('mobileDeviceDuplicateOf', () => {
  it('names the one-active-phone rule, the credential and the key', () => {
    expect(mobileDeviceDuplicateOf(duplicate({ employeeId: 1 }))).toBe('activeEmployee');
    expect(mobileDeviceDuplicateOf(duplicate({ credentialId: 1 }))).toBe('credential');
    expect(mobileDeviceDuplicateOf(duplicate({ keyId: 1 }))).toBe('key');
  });

  it('is nothing for any other error, or a duplicate it does not know', () => {
    expect(mobileDeviceDuplicateOf(new Error('network'))).toBeNull();
    expect(mobileDeviceDuplicateOf(duplicate(null))).toBeNull();
    expect(mobileDeviceDuplicateOf(duplicate({ employeeId: 1, registeredAt: -1 }))).toBeNull();
    expect(mobileDeviceDuplicateOf(duplicate({ label: 1 }))).toBeNull();
    expect(mobileDeviceDuplicateOf({ code: 11001, keyPattern: { keyId: 1 } })).toBeNull();
    expect(mobileDeviceDuplicateOf(null)).toBeNull();
  });
});
