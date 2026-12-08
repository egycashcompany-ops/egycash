// The photo half of the employee-directory seam (it-employee-tasks design §13.2).
//
// HR keeps the photos and registers the reader; IT's employee tasks read through it and never
// import HR. What has to hold on the platform side is the fail-closed answer: a deployment with no
// HR registered has no photo of anybody — null, never a throw — and a registered reader is asked
// for exactly the employee named.
import { describe, expect, it } from 'vitest';
import { readEmployeePhoto, registerEmployeePhotoReader } from './index';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('the employee photo reader', () => {
  // First, before anything is registered: module state is this file's own.
  it('answers null while nothing is registered', async () => {
    expect(await readEmployeePhoto('64b000000000000000000001')).toBeNull();
  });

  it('asks the registered reader for that employee, and answers what it answers', async () => {
    const asked: string[] = [];
    registerEmployeePhotoReader(async (employeeId) => {
      asked.push(employeeId);
      return employeeId === 'with-photo' ? { buffer: PNG, mimeType: 'image/png' } : null;
    });
    expect(await readEmployeePhoto('with-photo')).toEqual({ buffer: PNG, mimeType: 'image/png' });
    expect(await readEmployeePhoto('without-photo')).toBeNull();
    expect(asked).toEqual(['with-photo', 'without-photo']);
  });
});
