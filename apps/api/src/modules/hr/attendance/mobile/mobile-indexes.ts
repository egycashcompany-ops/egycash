// The unique indexes the phone check-in stands on, built BEFORE the first write that relies on
// them.
//
// `autoIndex` is off in production and the deploy's index sync only reports, so without this the
// rules that are the database's to keep — one active phone a person, a key and a credential to one
// phone, one phone check-in and one check-out a work date — might never exist, and the duplicates
// they refuse would simply go in. The passkey store does the same for the same reason
// (`passkeyIndexesReady`).
//
// The three new collections are built whole. On the punch collection only the ONE index this
// feature declared is built: the others are older and are the index sync's to report, and one of
// them failing on an old duplicate must not stop a phone punch.
import { type Model } from 'mongoose';
import { indexBuildPlan, indexNameOf } from '../../../../shared/base/index-plan';
import { AttendancePunchModel } from '../punches/punch.model';
import { AttendanceAreaModel } from './attendance-area.model';
import { MobileDeviceModel } from './mobile-device.model';
import { PunchAttemptModel } from './punch-attempt.model';

/** The phone punch's one-a-day rule on `hr_attendance_punches` (punch.model.ts). */
export const MOBILE_PUNCH_UNIQUE_INDEX = 'ux_mobile_employee_workDate_direction';

/** Build one index exactly as the schema declares it, found by its name. */
const buildDeclaredIndex = async <T>(model: Model<T>, name: string): Promise<void> => {
  const entry = indexBuildPlan(model.schema.indexes()).find((plan) => indexNameOf(plan) === name);
  if (entry === undefined) throw new Error(`${model.modelName} declares no index named ${name}`);
  await model.collection.createIndex(entry.keys as Record<string, 1 | -1>, entry.options);
};

let ready: Promise<void> | null = null;

/**
 * Once per process: the first caller builds, every later one waits on the same promise. A failure
 * is forgotten, so the next request tries again instead of inheriting the error forever.
 */
export const mobileAttendanceIndexesReady = async (): Promise<void> => {
  ready ??= Promise.all([
    MobileDeviceModel.createIndexes(),
    PunchAttemptModel.createIndexes(),
    AttendanceAreaModel.createIndexes(),
    buildDeclaredIndex(AttendancePunchModel, MOBILE_PUNCH_UNIQUE_INDEX),
  ]).then(
    () => undefined,
    (error: unknown) => {
      ready = null;
      throw error;
    },
  );
  await ready;
};
