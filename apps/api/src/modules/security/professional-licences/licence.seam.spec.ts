// Which cycle the seam answers with, when somebody has had more than one (SEC-4b).
//
// A person collects a row per extraction — a refusal, then the attempt that replaced it — and the
// consumer asks one question: does this person hold a practising licence today. So one row has to
// be chosen, and choosing wrong is a tick on a crew board that says who may legally guard money.
//
// THE NEWEST CYCLE, not «the issued one». A guard whose licence lapsed and whose fresh packet is
// at the station holds no licence today; answering with last year's issued row would say he does.
import { describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { currentCycle } from './licence.seam';
import { type SecurityProfessionalLicenceDoc } from './licence.model';

const doc = (over: Partial<SecurityProfessionalLicenceDoc>): SecurityProfessionalLicenceDoc =>
  ({
    _id: new Types.ObjectId(),
    employeeId: new Types.ObjectId(),
    employeeCode: '0100031',
    branchId: null,
    status: 'notStarted',
    kind: null,
    issuedAt: null,
    renewedAt: null,
    expiresAt: null,
    policeStation: null,
    documents: [],
    notes: null,
    ...over,
  }) as SecurityProfessionalLicenceDoc;

describe('currentCycle', () => {
  it('answers nothing for somebody with no cycle at all', () => {
    expect(currentCycle([])).toBeNull();
  });

  it('answers the FIRST row — the repository returns a person\u2019s cycles newest first', () => {
    const newest = doc({ status: 'filedWithStation' });
    const older = doc({ status: 'issued', kind: 'secured', expiresAt: new Date('2026-01-01') });
    expect(currentCycle([newest, older])?.status).toBe('filedWithStation');
  });

  it('does NOT prefer an issued row over a newer packet still at the station', () => {
    // The case this function exists for: his licence lapsed, a fresh packet is being extracted,
    // and he holds nothing today. Answering with the old issued row would put a tick on the board.
    const fresh = doc({ status: 'underCriminalCheck' });
    const lapsed = doc({ status: 'issued', kind: 'secured', expiresAt: new Date('2025-06-30') });
    const facts = currentCycle([fresh, lapsed]);
    expect(facts?.status).toBe('underCriminalCheck');
    expect(facts?.expiresAt).toBeNull();
  });

  it('hands over the stage, the kind and the expiry as a Cairo day — and nothing else', () => {
    const facts = currentCycle([
      doc({
        status: 'issued',
        kind: 'temporary',
        expiresAt: new Date('2027-06-30T00:00:00.000Z'),
        policeStation: 'قسم شرطة العجوزة',
        notes: 'ملاحظة',
      }),
    ]);
    expect(facts).toEqual({ status: 'issued', kind: 'temporary', expiresAt: '2027-06-30' });
    // The station, the notes and the letters stay inside the module — no consumer needs them.
    expect(Object.keys(facts ?? {}).sort()).toEqual(['expiresAt', 'kind', 'status']);
  });

  it('answers a dateless cycle with a null expiry rather than inventing one', () => {
    expect(currentCycle([doc({ status: 'issued', kind: 'secured' })])?.expiresAt).toBeNull();
  });
});
