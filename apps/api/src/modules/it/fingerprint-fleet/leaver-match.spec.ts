// The rules that decide whose finger comes off a door.
//
// Every name and number below is invented SAMPLE data. The shapes are real: 7-digit codes with a
// 3-digit branch prefix, and machine ids that are those codes with the leading zero dropped, which
// is what the terminal stores.
import { describe, expect, it } from 'vitest';
import {
  daysBetween,
  exitedRecently,
  graceEndsAt,
  graceOver,
  inSelectAll,
  isTestEntry,
  judgeMachinePerson,
  leaverBlockers,
  leaverGroup,
  leaverTags,
  machineIdAsEmployeeCode,
  mayRemoveAutomatically,
  nameKey,
  nameLeads,
  scannedRecently,
  type ItFpEmployeeFacts,
  type ItFpLeaverVerdict,
  type ItFpMachineFacts,
  type ItFpMachinePersonFacts,
  type ItFpScanFacts,
} from './leaver-match';

const NOW = new Date('2026-12-09T09:00:00.000Z');
const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const employee = (over: Partial<ItFpEmployeeFacts> = {}): ItFpEmployeeFacts => ({
  id: '650000000000000000000001',
  code: '0109001',
  status: 'exited',
  nationalId: '29001010100001',
  exit: { type: 'resignation', effectiveDate: new Date('2026-06-30T00:00:00.000Z') },
  ...over,
});

const person = (over: Partial<ItFpMachinePersonFacts> = {}): ItFpMachinePersonFacts => ({
  id: '109001',
  name: 'سالم عبدالله راشد',
  admin: false,
  ...over,
});

const machine = (over: Partial<ItFpMachineFacts> = {}): ItFpMachineFacts => ({
  serverOnline: true,
  enabled: true,
  peopleAt: new Date('2026-12-09T07:30:00.000Z'),
  ...over,
});

/** No scan ever seen — the quiet case, so a test that cares about scans has to say so. */
const scans = (over: Partial<ItFpScanFacts> = {}): ItFpScanFacts => ({
  lastScanAt: null,
  lastScanOnMachineAt: null,
  ...over,
});

const leaverOf = (
  over: Partial<ItFpEmployeeFacts> = {},
  matchedBy: 'enrollment' | 'code' = 'enrollment',
): ItFpLeaverVerdict => ({ kind: 'leaver', employee: employee(over), matchedBy, nationalIdKnown: true });

describe('a machine id read as an employee code', () => {
  it('puts back the leading zero the terminal drops', () => {
    // The terminal's own rule is digits with no leading zero, so a 7-digit code arrives 6 digits
    // long. This is the inverse of that, and the only reason the code rule works at all.
    expect(machineIdAsEmployeeCode('102815')).toBe('0102815');
    expect(machineIdAsEmployeeCode('109001')).toBe('0109001');
  });

  it('leaves a code-width id alone rather than padding it into a different number', () => {
    expect(machineIdAsEmployeeCode('10281599')).toBe('10281599');
  });

  it('refuses what cannot be a code at all, instead of guessing a person', () => {
    expect(machineIdAsEmployeeCode('abc')).toBeNull();
    expect(machineIdAsEmployeeCode('')).toBeNull();
    expect(machineIdAsEmployeeCode('12.5')).toBeNull();
    expect(machineIdAsEmployeeCode('1234567890123')).toBeNull(); // past the 12-digit ceiling
  });

  it('shapes a short id into a code and lets the LOOKUP decide whether it is anybody', () => {
    // The low ids a machine collects — `1`, `2`, an engineer's test entry — pad to `0000001` and
    // friends. That is a well-formed code, so this function returns it; no branch uses prefix
    // `000`, so the lookup finds nobody and the row comes out «unknown». The safety is in the
    // lookup, not in a prefix list hard-coded here, which would go stale the day a branch is added.
    expect(machineIdAsEmployeeCode('1')).toBe('0000001');
    expect(machineIdAsEmployeeCode('42')).toBe('0000042');
  });
});

describe('who the person on the machine is', () => {
  it('takes the enrolment when there is one — a stored fact beats a derivation', () => {
    const enrolled = employee({ code: '0109001', id: 'enrolled' });
    const guessed = employee({ code: '0109001', id: 'guessed' });
    const v = judgeMachinePerson({ byEnrollment: enrolled, byCode: guessed, liveElsewhere: null });
    expect(v.kind).toBe('leaver');
    expect(v.kind === 'leaver' && v.matchedBy).toBe('enrollment');
    expect(v.kind === 'leaver' && v.employee.id).toBe('enrolled');
  });

  it('takes the enrolment even when the code rule would have named SOMEBODY ELSE', () => {
    // The case `hr-attendance.ts` warns about: the two namespaces disagreeing. The enrolment is
    // what a person asserted, so it decides, and the disagreement is not quietly resolved the
    // other way.
    const enrolled = employee({ id: 'theRightPerson', code: '0109001', status: 'active' });
    const wrong = employee({ id: 'someoneElse', code: '0109001', status: 'exited' });
    const v = judgeMachinePerson({ byEnrollment: enrolled, byCode: wrong, liveElsewhere: null });
    expect(v.kind).toBe('employed');
    expect(v.kind === 'employed' && v.employee.id).toBe('theRightPerson');
  });

  it('falls back to the code rule, and says that is what it did', () => {
    const v = judgeMachinePerson({ byEnrollment: null, byCode: employee(), liveElsewhere: null });
    expect(v.kind).toBe('leaver');
    expect(v.kind === 'leaver' && v.matchedBy).toBe('code');
  });

  it('is unknown when nobody claims the id — not a leaver', () => {
    expect(judgeMachinePerson({ byEnrollment: null, byCode: null, liveElsewhere: null })).toEqual({ kind: 'unknown' });
  });

  it('calls an employee who still works here employed, whatever their status', () => {
    for (const status of ['active', 'probation', 'onLeave', 'suspended']) {
      const v = judgeMachinePerson({ byEnrollment: employee({ status }), byCode: null, liveElsewhere: null });
      expect(v.kind, status).toBe('employed');
    }
  });

  it('REHIRED: an exited record is not a leaver when the same person holds a live one', () => {
    // The person walks in tomorrow on a new code. Deleting them off the door would be exactly the
    // mistake this whole list exists to avoid.
    const gone = employee({ code: '0109001', status: 'exited' });
    const live = employee({ code: '0209044', status: 'active' });
    const v = judgeMachinePerson({ byEnrollment: gone, byCode: null, liveElsewhere: live });
    expect(v.kind).toBe('rehired');
    expect(v.kind === 'rehired' && v.liveCode).toBe('0209044');
  });

  it('says so when the rehire test could not be made at all', () => {
    // No national id: there is no way to look for the person's other records. The row still counts
    // as a leaver — the matched record IS exited — but it carries the doubt rather than hiding it.
    const v = judgeMachinePerson({ byEnrollment: employee({ nationalId: null }), byCode: null, liveElsewhere: null });
    expect(v.kind).toBe('leaver');
    expect(v.kind === 'leaver' && v.nationalIdKnown).toBe(false);
  });
});

describe('a name as a lead on an unknown person', () => {
  const staff = [
    { employeeId: 'a', nameAr: 'أحمد صالح عبد الفتاح', nameEn: 'Ahmed Saleh Abdelfattah' },
    { employeeId: 'b', nameAr: 'منى كمال إبراهيم حسن', nameEn: null },
    { employeeId: 'c', nameAr: 'أحمد صالح محمود', nameEn: null },
  ];

  it('folds hamza, ta-marbuta and the alef variants, as HR search does', () => {
    expect(nameKey('أحمد')).toBe(nameKey('احمد'));
    expect(nameKey('فاطمة')).toBe(nameKey('فاطمه'));
    expect(nameKey('مصطفى')).toBe(nameKey('مصطفي'));
  });

  it('ignores the spaces inside a compound name', () => {
    expect(nameKey('عبد الفتاح سعيد')).toBe(nameKey('عبدالفتاح سعيد'));
  });

  it("treats what the machine holds as the START of the file's name", () => {
    // The case that drove this: the terminal keeps 24 bytes, so it holds «عامل نظافة» where the
    // file holds «عامل نظافة محمود». Comparing the two three-part keys as EQUALS found nothing,
    // and the leads column sat empty against real data.
    const cleaner = [{ employeeId: 'd', nameAr: 'عامل نظافة محمود', nameEn: null }];
    expect(nameLeads('عامل نظافة', cleaner).map((e) => e.employeeId)).toEqual(['d']);
  });

  it('compares the first three parts only — a terminal holds about that much', () => {
    // «منى كمال إبراهيم» is what fits; the file's fourth name is not on the machine at all.
    expect(nameLeads('منى كمال إبراهيم', staff).map((e) => e.employeeId)).toEqual(['b']);
  });

  it('returns every employee the name could mean, and resolves nothing', () => {
    // Two people whose first two names agree: an ambiguity, shown as it is rather than picked.
    expect(nameLeads('أحمد صالح', staff).map((e) => e.employeeId)).toEqual(['a', 'c']);
    // With all three parts it is one of them.
    expect(nameLeads('احمد صالح محمود', staff).map((e) => e.employeeId)).toEqual(['c']);
  });

  it('matches the English spelling too', () => {
    expect(nameLeads('Ahmed Saleh Abdelfattah', staff).map((e) => e.employeeId)).toEqual(['a']);
  });

  it('refuses a single name — half the company starts with «محمد»', () => {
    expect(nameLeads('أحمد', staff)).toEqual([]);
    expect(nameLeads(null, staff)).toEqual([]);
    expect(nameLeads('', staff)).toEqual([]);
  });
});

describe('a test entry on the machine', () => {
  it('reads the name, in either language', () => {
    expect(isTestEntry(person({ id: '111111', name: 'test' }))).toBe(true);
    expect(isTestEntry(person({ id: '77', name: 'Test Admin' }))).toBe(true);
    expect(isTestEntry(person({ id: '78', name: 'جهاز تجريبي' }))).toBe(true);
    expect(isTestEntry(person({ id: '79', name: 'اختبار البصمة' }))).toBe(true);
  });

  it('reads an id that is one digit five times or more', () => {
    expect(isTestEntry(person({ id: '99999', name: null }))).toBe(true);
    expect(isTestEntry(person({ id: '111111', name: null }))).toBe(true);
  });

  it('leaves a real person alone — including ids that merely look odd', () => {
    expect(isTestEntry(person())).toBe(false);
    // 12337 is one of the ids the owner named, and it is NOT a repeated digit: it is tagged only
    // if its own name says so, which is the honest answer.
    expect(isTestEntry(person({ id: '12337', name: null }))).toBe(false);
    expect(isTestEntry(person({ id: '1111', name: null }))).toBe(false); // four digits, not five
    expect(isTestEntry(person({ id: '102815', name: 'مصطفى أمين' }))).toBe(false);
  });
});

describe('the windows the rules count in', () => {
  it('counts whole days between two moments', () => {
    expect(daysBetween(day(37), NOW)).toBe(37);
    expect(daysBetween(NOW, NOW)).toBe(0);
  });

  it('calls a scan inside fourteen days recent, and one outside it not', () => {
    expect(scannedRecently(scans({ lastScanAt: day(1) }), NOW)).toBe(true);
    expect(scannedRecently(scans({ lastScanAt: day(13) }), NOW)).toBe(true);
    expect(scannedRecently(scans({ lastScanAt: day(15) }), NOW)).toBe(false);
    expect(scannedRecently(scans(), NOW)).toBe(false);
  });

  it('calls an exit inside thirty days recent', () => {
    expect(exitedRecently(day(3), NOW)).toBe(true);
    expect(exitedRecently(day(29), NOW)).toBe(true);
    expect(exitedRecently(day(30), NOW)).toBe(false);
    expect(exitedRecently(null, NOW)).toBe(false);
  });

  it('holds the grace period open until the days have passed', () => {
    expect(graceOver(day(2), 3, NOW)).toBe(false);
    expect(graceOver(day(3), 3, NOW)).toBe(true);
    expect(graceOver(day(0), 0, NOW)).toBe(true);
  });

  it('cannot grace an exit with no date — there is nothing to count from', () => {
    expect(graceOver(null, 3, NOW)).toBe(false);
    expect(graceEndsAt(null, 3)).toBeNull();
  });

  it('says which day the grace period ends on, for «will be removed on …»', () => {
    expect(graceEndsAt(new Date('2026-12-01T00:00:00.000Z'), 3)?.toISOString()).toBe('2026-12-04T00:00:00.000Z');
  });
});

describe('which section a row belongs to', () => {
  it('lists an unknown person as unknown', () => {
    expect(leaverGroup({ kind: 'unknown' }, NOW)).toBe('unknown');
  });

  it('lists a leaver whose exit is older than the recent window as a leaver', () => {
    expect(leaverGroup(leaverOf({ exit: { type: 'resignation', effectiveDate: day(60) } }), NOW)).toBe('leaver');
  });

  it('puts an exit inside thirty days in its own section instead', () => {
    expect(leaverGroup(leaverOf({ exit: { type: 'resignation', effectiveDate: day(5) } }), NOW)).toBe('recentExit');
  });

  it('does not list an employee who works here, nor a rehire', () => {
    expect(leaverGroup({ kind: 'employed', employee: employee({ status: 'active' }), matchedBy: 'enrollment' }, NOW)).toBeNull();
    expect(leaverGroup({ kind: 'rehired', employee: employee(), matchedBy: 'enrollment', liveCode: '0209044' }, NOW)).toBeNull();
  });
});

describe('what stops a row being removed', () => {
  const base = { verdict: leaverOf(), person: person(), machine: machine(), scans: scans(), now: NOW };

  it('is nothing, for a quiet leaver on a machine that is on and synced', () => {
    expect(leaverBlockers(base)).toEqual([]);
  });

  it('names the admin first — the one thing the person must undo themselves', () => {
    expect(leaverBlockers({ ...base, person: person({ admin: true }) })).toEqual(['admin']);
  });

  it('refuses somebody whose status is no longer exited', () => {
    const employed: ItFpLeaverVerdict = { kind: 'employed', employee: employee({ status: 'active' }), matchedBy: 'enrollment' };
    expect(leaverBlockers({ ...base, verdict: employed })).toEqual(['employedNow']);
  });

  it('refuses a rehire — the same national ID holds a record that has not ended', () => {
    const rehired: ItFpLeaverVerdict = { kind: 'rehired', employee: employee(), matchedBy: 'enrollment', liveCode: '0209044' };
    expect(leaverBlockers({ ...base, verdict: rehired })).toEqual(['liveRecord']);
  });

  it('refuses anybody who scanned inside the quiet window', () => {
    expect(leaverBlockers({ ...base, scans: scans({ lastScanAt: day(2) }) })).toEqual(['recentScan']);
    expect(leaverBlockers({ ...base, scans: scans({ lastScanAt: day(40) }) })).toEqual([]);
  });

  it('refuses an unknown id that is scanning right now, exactly as it would an employee', () => {
    // 101889 and 101261 on the live fleet: no ECMS record at all, and in through the door daily.
    expect(leaverBlockers({ ...base, verdict: { kind: 'unknown' }, scans: scans({ lastScanAt: day(1) }) })).toEqual(['recentScan']);
  });

  it('names a machine turned off and one never synced, each with its own way out', () => {
    expect(leaverBlockers({ ...base, machine: machine({ enabled: false }) })).toEqual(['machineOff']);
    expect(leaverBlockers({ ...base, machine: machine({ peopleAt: null }) })).toEqual(['neverSynced']);
  });

  it('does NOT count an offline branch server: that removal waits in the queue', () => {
    expect(leaverBlockers({ ...base, machine: machine({ serverOnline: false }) })).toEqual([]);
  });

  it('names every one of them at once, so a row is not fixed one refusal at a time', () => {
    const all = leaverBlockers({
      ...base,
      person: person({ admin: true }),
      machine: machine({ enabled: false, peopleAt: null }),
      scans: scans({ lastScanAt: day(1) }),
    });
    expect(all).toEqual(['admin', 'recentScan', 'machineOff', 'neverSynced']);
  });
});

describe('what the row tells the person reading it', () => {
  const base = { verdict: leaverOf(), person: person(), scans: scans(), nameLeadCount: 0, now: NOW };

  it('flags a recent exit and a scan after the exit date', () => {
    const tags = leaverTags({
      ...base,
      verdict: leaverOf({ exit: { type: 'termination', effectiveDate: day(10) } }),
      scans: scans({ lastScanAt: day(4) }),
    });
    expect(tags).toContain('leftRecently');
    expect(tags).toContain('scannedAfterExit');
  });

  it('flags an unknown id that is scanning now', () => {
    expect(leaverTags({ ...base, verdict: { kind: 'unknown' }, scans: scans({ lastScanAt: day(1) }) })).toContain('scanningNow');
  });

  it('flags a test entry, a row that never scanned, and a name lead', () => {
    expect(leaverTags({ ...base, person: person({ id: '99999', name: 'Test Admin' }) })).toContain('testEntry');
    expect(leaverTags(base)).toContain('neverScanned');
    expect(leaverTags({ ...base, nameLeadCount: 2 })).toContain('possibleNameMatch');
  });

  it('says when the rehire test could not be made', () => {
    const noId: ItFpLeaverVerdict = { kind: 'leaver', employee: employee({ nationalId: null }), matchedBy: 'code', nationalIdKnown: false };
    expect(leaverTags({ ...base, verdict: noId })).toContain('noNationalId');
  });
});

describe('what «select all» may tick', () => {
  it('a clear leaver, and nothing else', () => {
    expect(inSelectAll('leaver', [])).toBe(true);
  });

  it('never a recent exit, never an unknown — the owner drew this line himself', () => {
    expect(inSelectAll('recentExit', [])).toBe(false);
    expect(inSelectAll('unknown', [])).toBe(false);
  });

  it('never a blocked row, however clear the leaver is', () => {
    expect(inSelectAll('leaver', ['admin'])).toBe(false);
    expect(inSelectAll('leaver', ['recentScan'])).toBe(false);
  });
});

describe('what may be removed with nobody watching', () => {
  const base = {
    verdict: leaverOf({ exit: { type: 'resignation', effectiveDate: day(30) } }),
    person: person(),
    machine: machine(),
    scans: scans(),
    graceDays: 3,
    now: NOW,
  };

  it('an enrolled, quiet leaver past the grace period — the case the owner actually has', () => {
    expect(mayRemoveAutomatically(base)).toBe(true);
    expect(mayRemoveAutomatically({ ...base, requireEnrollment: true })).toBe(true);
  });

  it('never an unknown person, whatever the settings say', () => {
    for (const requireEnrollment of [true, false]) {
      expect(mayRemoveAutomatically({ ...base, verdict: { kind: 'unknown' }, requireEnrollment })).toBe(false);
    }
  });

  it('never someone who still works here, and never a rehire', () => {
    const employed: ItFpLeaverVerdict = { kind: 'employed', employee: employee({ status: 'active' }), matchedBy: 'enrollment' };
    const rehired: ItFpLeaverVerdict = { kind: 'rehired', employee: employee(), matchedBy: 'enrollment', liveCode: '0209044' };
    expect(mayRemoveAutomatically({ ...base, verdict: employed })).toBe(false);
    expect(mayRemoveAutomatically({ ...base, verdict: rehired })).toBe(false);
  });

  it('never a machine admin — that is a decision, not a sweep', () => {
    expect(mayRemoveAutomatically({ ...base, person: person({ admin: true }) })).toBe(false);
  });

  it('never a test entry, even when it is an id nothing claims and nothing blocks', () => {
    expect(mayRemoveAutomatically({ ...base, person: person({ id: '99999', name: 'Test Admin' }) })).toBe(false);
  });

  it('never anybody who scanned inside the quiet window', () => {
    expect(mayRemoveAutomatically({ ...base, scans: scans({ lastScanAt: day(2) }) })).toBe(false);
  });

  it('never before the grace period has passed', () => {
    const fresh = leaverOf({ exit: { type: 'resignation', effectiveDate: day(1) } });
    expect(mayRemoveAutomatically({ ...base, verdict: fresh, graceDays: 3 })).toBe(false);
    expect(mayRemoveAutomatically({ ...base, verdict: fresh, graceDays: 0 })).toBe(true);
  });

  it('never an exit with no date at all', () => {
    expect(mayRemoveAutomatically({ ...base, verdict: leaverOf({ exit: { type: 'resignation', effectiveDate: null } }) })).toBe(false);
    expect(mayRemoveAutomatically({ ...base, verdict: leaverOf({ exit: null }) })).toBe(false);
  });

  it('a guessed match only while the owner allows guesses', () => {
    const guessed = { ...base, verdict: leaverOf({ exit: { type: 'resignation', effectiveDate: day(30) } }, 'code') };
    expect(mayRemoveAutomatically({ ...guessed, requireEnrollment: true })).toBe(false);
    expect(mayRemoveAutomatically({ ...guessed, requireEnrollment: false })).toBe(true);
  });

  it('never on a machine that is off or has never been synced', () => {
    expect(mayRemoveAutomatically({ ...base, machine: machine({ enabled: false }) })).toBe(false);
    expect(mayRemoveAutomatically({ ...base, machine: machine({ peopleAt: null }) })).toBe(false);
  });
});
