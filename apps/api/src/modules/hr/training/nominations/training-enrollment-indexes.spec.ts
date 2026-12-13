// `hr_training_enrollments.ux_live_employee_session` — one live seat per (person, session).
//
// Declared until 2026-12-13 with `status: { $ne: 'cancelled' }`, which MongoDB refuses in a
// partial filter, so the deploy step logged CannotCreateIndex on every deploy and the guard never
// existed in production. Pinned here: its keys, that it is unique, its filter as `$in` of the
// seat-holding statuses, that the reads in front of it ask the same thing, and its name (the
// deploy step builds by name). That it actually builds, and that the reads use it, is proven on a
// real mongod in tests/integration/hr-training-live-seat.spec.ts.
import { describe, expect, it } from 'vitest';
import { indexBuildPlan } from '../../../../shared/base/index-plan';
import { liveSeatFilter, TrainingEnrollmentModel } from './training-enrollment.model';
import { SEAT_HOLDING_STATUSES } from './nomination-rules';

type IndexSpec = [Record<string, unknown>, Record<string, unknown> | undefined];

const declared = (): IndexSpec[] => TrainingEnrollmentModel.schema.indexes() as IndexSpec[];
const byName = (name: string): IndexSpec | undefined =>
  declared().find(([, options]) => options?.name === name);

/** Every operator a filter uses, at any depth — `$in`'s values are values, not operators. */
const operatorsIn = (filter: unknown): string[] => {
  if (Array.isArray(filter)) return filter.flatMap(operatorsIn);
  if (filter === null || typeof filter !== 'object') return [];
  return Object.entries(filter as Record<string, unknown>).flatMap(([key, value]) => [
    ...(key.startsWith('$') ? [key] : []),
    ...(key === '$in' ? [] : operatorsIn(value)),
  ]);
};

describe('ux_live_employee_session', () => {
  it('is unique on the person and the session', () => {
    const [fields, options] = byName('ux_live_employee_session') ?? [];
    expect(fields).toEqual({ employeeId: 1, sessionId: 1 });
    expect(options?.unique).toBe(true);
  });

  it('holds the seats that still exist: the seat-holding statuses, not deleted', () => {
    const [, options] = byName('ux_live_employee_session') ?? [];
    expect(options?.partialFilterExpression).toEqual({
      status: { $in: ['enrolled', 'attended', 'absent', 'excused', 'completed'] },
      isDeleted: false,
    });
    expect(SEAT_HOLDING_STATUSES).not.toContain('cancelled');
  });

  it('says it only with operators MongoDB builds in a partial filter', () => {
    const [, options] = byName('ux_live_employee_session') ?? [];
    expect(operatorsIn(options?.partialFilterExpression)).toEqual(['$in']);
  });

  it('is asked exactly what it holds, by the reads that must use it', () => {
    // `findLive` and `countOccupied` spread this into their predicates; an equal filter is what
    // lets the server prove the query implies the index's and read it from the index.
    const [, options] = byName('ux_live_employee_session') ?? [];
    expect(liveSeatFilter()).toEqual(options?.partialFilterExpression);
    // A fresh object per call, so nothing that holds one can change the other.
    expect(liveSeatFilter()).not.toBe(liveSeatFilter());
    expect(liveSeatFilter().status.$in).not.toBe(SEAT_HOLDING_STATUSES);
  });

  it('reaches the deploy step by its name, with the filter and the uniqueness', () => {
    const entry = indexBuildPlan(declared()).find(
      (item) => item.options['name'] === 'ux_live_employee_session',
    );
    expect(entry?.unique).toBe(true);
    expect(entry?.options['partialFilterExpression']).toEqual(liveSeatFilter());
  });
});
