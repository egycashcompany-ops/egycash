// Who has a way to check in at all: a fingerprint linked on a machine, or a phone registered. A day
// with no scan means something for them, and nothing for anybody else.
import { attendanceEnrollmentRepository } from '../enrollments/attendance-enrollment.repository';
import { mobileDeviceRepository } from '../mobile/mobile-device.repository';

export const registeredToCheckIn = async (): Promise<Set<string>> => {
  const [fingerprints, phones] = await Promise.all([
    attendanceEnrollmentRepository.enrolledEmployeeIdsSystem(),
    mobileDeviceRepository.registeredEmployeeIdsSystem(),
  ]);
  return new Set([...fingerprints, ...phones]);
};
