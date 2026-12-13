// `security_incidents.ix_incident_open` — «ما لم يُغلق بعد», a branch's unsettled incidents.
//
// Declared until 2026-12-13 with `status: { $ne: 'closed' }`, which MongoDB refuses in a partial
// filter, so the deploy step logged CannotCreateIndex on every deploy and the index never existed
// in production. Pinned here: its keys, its filter as `$in` of the unsettled statuses, that the
// count in front of it asks the same thing, that every status of the vocabulary is placed, and its
// name (the deploy step builds by name). That it builds beside the plain index on the same keys,
// and that the count reads it, is proven on a real mongod in
// tests/integration/security-incident-open-index.spec.ts.
import { describe, expect, it } from 'vitest';
import { SECURITY_INCIDENT_STATUSES } from '@ecms/contracts';
import { indexBuildPlan } from '../../../shared/base/index-plan';
import {
  SecurityIncidentModel,
  UNSETTLED_INCIDENT_STATUSES,
  unsettledIncidentFilter,
} from './incident.model';

type IndexSpec = [Record<string, unknown>, Record<string, unknown> | undefined];

const declared = (): IndexSpec[] => SecurityIncidentModel.schema.indexes() as IndexSpec[];
const byName = (name: string): IndexSpec | undefined =>
  declared().find(([, options]) => options?.name === name);

describe('ix_incident_open', () => {
  it('is led by the branch, newest incident first, and constrains nothing', () => {
    const [fields, options] = byName('ix_incident_open') ?? [];
    expect(fields).toEqual({ branchId: 1, occurredAt: -1 });
    expect(options?.unique).not.toBe(true);
  });

  it('holds the unsettled incidents, said as $in — never $ne, which MongoDB refuses', () => {
    const [, options] = byName('ix_incident_open') ?? [];
    expect(options?.partialFilterExpression).toEqual({
      status: { $in: ['open', 'underReview'] },
    });
  });

  /**
   * «Not closed» is SPELLED OUT, so a status added to the vocabulary is unsettled to nobody — the
   * supervisor's count and the index both leave it out — until somebody decides here what it is.
   */
  it('places every status: the unsettled ones and closed, nothing left over', () => {
    expect(
      [...UNSETTLED_INCIDENT_STATUSES, 'closed'].sort(),
      'a new incident status must be placed: add it to UNSETTLED_INCIDENT_STATUSES if it is not ' +
        'settled — that changes ix_incident_open, so give the index a new name too',
    ).toEqual([...SECURITY_INCIDENT_STATUSES].sort());
    expect(new Set(UNSETTLED_INCIDENT_STATUSES).size).toBe(UNSETTLED_INCIDENT_STATUSES.length);
  });

  it('is asked exactly what it holds, by the count that reads it', () => {
    const [, options] = byName('ix_incident_open') ?? [];
    expect(unsettledIncidentFilter()).toEqual(options?.partialFilterExpression);
    expect(unsettledIncidentFilter()).not.toBe(unsettledIncidentFilter());
  });

  it('sits beside the plain index on the same keys, which the period report reads', () => {
    const sameKeys = declared().filter(
      ([fields]) => JSON.stringify(fields) === JSON.stringify({ branchId: 1, occurredAt: -1 }),
    );
    expect(sameKeys).toHaveLength(2);
    expect(
      sameKeys.filter(([, options]) => options?.partialFilterExpression === undefined),
    ).toHaveLength(1);
  });

  it('reaches the deploy step by its name, with the filter', () => {
    const entry = indexBuildPlan(declared()).find(
      (item) => item.options['name'] === 'ix_incident_open',
    );
    expect(entry?.options['partialFilterExpression']).toEqual(unsettledIncidentFilter());
  });
});
