// The derivation core, held to the §4 properties the design makes tests of: the resolution order
// IS the specification, recomputation is byte-identical, punch order never matters, leave wins
// over absence, and a night shift's day is its start date (D3) — the choice that decides which
// payroll month owns the day.
import { describe, expect, it } from 'vitest';
import {
  attributedTo,
  cairoInstant,
  countedPunches,
  deriveDay,
  shiftWindow,
  type DeriveDayInput,
  type EnginePunch,
  type EngineShift,
} from './derive-day';

const DAY = new Date(Date.UTC(2026, 6, 15)); // 2026-07-15, a Wednesday, Cairo DST (UTC+3)
const WINTER_DAY = new Date(Date.UTC(2026, 0, 14)); // 2026-01-14, Cairo standard time (UTC+2)

const GENERAL: EngineShift = {
  startTime: '09:00',
  endTime: '17:00',
  crossesMidnight: false,
  breakMinutes: 30,
  graceInMinutes: 15,
  graceOutMinutes: 0,
};

const NIGHT: EngineShift = {
  startTime: '22:00',
  endTime: '06:00',
  crossesMidnight: true,
  breakMinutes: 0,
  graceInMinutes: 10,
  graceOutMinutes: 0,
};

const BRANCH = 'branch-1';

const punch = (at: Date, over: Partial<EnginePunch> = {}): EnginePunch => ({
  at,
  direction: 'unknown',
  source: 'device',
  branchIdAtPunch: BRANCH,
  ...over,
});

const base = (over: Partial<DeriveDayInput> = {}): DeriveDayInput => ({
  workDate: DAY,
  employed: true,
  leave: null,
  holiday: false,
  weekend: false,
  shift: GENERAL,
  punches: [],
  employeeBranchId: BRANCH,
  ...over,
});

// Cairo is UTC+3 on the July test day: 09:00 Cairo = 06:00 UTC.
const at = (hourCairo: number, minute = 0): Date =>
  new Date(Date.UTC(2026, 6, 15, hourCairo - 3, minute));

describe('cairoInstant', () => {
  it('converts Cairo wall-clock to the right instant under DST (UTC+3)', () => {
    expect(cairoInstant(DAY, '09:00').toISOString()).toBe('2026-07-15T06:00:00.000Z');
  });

  it('converts under standard time (UTC+2)', () => {
    expect(cairoInstant(WINTER_DAY, '09:00').toISOString()).toBe('2026-01-14T07:00:00.000Z');
  });
});

describe('the resolution order — first match wins', () => {
  it('not employed → no row, whatever else is true', () => {
    expect(deriveDay(base({ employed: false, punches: [punch(at(9))] }))).toBeNull();
  });

  it('leave wins over absence — and over the calendar', () => {
    const row = deriveDay(
      base({ leave: { leaveId: 'lv-1', halfDay: false }, holiday: true, weekend: true }),
    );
    expect(row?.status).toBe('onLeave');
    expect(row?.leaveId).toBe('lv-1');
    expect(row?.workedMinutes).toBe(0);
  });

  it('a half-day leave keeps the worked half', () => {
    const row = deriveDay(
      base({
        leave: { leaveId: 'lv-2', halfDay: true },
        punches: [punch(at(13)), punch(at(17))],
      }),
    );
    expect(row?.status).toBe('onLeave');
    // 4 hours minus the 30-minute break.
    expect(row?.workedMinutes).toBe(210);
    expect(row?.lateMinutes).toBe(0);
  });

  it('holiday beats weekend beats dayOff beats absent', () => {
    expect(deriveDay(base({ holiday: true, weekend: true }))?.status).toBe('holiday');
    expect(deriveDay(base({ weekend: true }))?.status).toBe('weekend');
    expect(deriveDay(base({ shift: null }))?.status).toBe('dayOff');
    expect(deriveDay(base())?.status).toBe('absent');
  });

  it('one punch is an incomplete day, never a guessed one (D6)', () => {
    const row = deriveDay(base({ punches: [punch(at(9))] }));
    expect(row?.status).toBe('incomplete');
    expect(row?.workedMinutes).toBe(0);
    expect(row?.firstInAt?.toISOString()).toBe(at(9).toISOString());
  });
});

describe('the computed day', () => {
  it('on time, full day: present, worked minus break', () => {
    const row = deriveDay(base({ punches: [punch(at(9)), punch(at(17))] }));
    expect(row?.status).toBe('present');
    expect(row?.workedMinutes).toBe(450); // 8h − 30min break
    expect(row?.lateMinutes).toBe(0);
    expect(row?.earlyLeaveMinutes).toBe(0);
    expect(row?.overtimeMinutes).toBe(0);
  });

  it('inside grace is not late; one minute past grace is late by the RAW minutes (D4)', () => {
    expect(deriveDay(base({ punches: [punch(at(9, 14)), punch(at(17))] }))?.lateMinutes).toBe(0);
    const row = deriveDay(base({ punches: [punch(at(9, 16)), punch(at(17))] }));
    expect(row?.status).toBe('late');
    // Raw minutes from shift START, not from the grace boundary: 09:16 − 09:00 = 16.
    expect(row?.lateMinutes).toBe(16);
  });

  it('leaving early is measured against the end, minus graceOut', () => {
    const row = deriveDay(base({ punches: [punch(at(9)), punch(at(16))] }));
    expect(row?.status).toBe('earlyLeave');
    expect(row?.earlyLeaveMinutes).toBe(60);
  });

  it('late and early together classify as lateAndEarly', () => {
    const row = deriveDay(base({ punches: [punch(at(10)), punch(at(16))] }));
    expect(row?.status).toBe('lateAndEarly');
    expect(row?.lateMinutes).toBe(60);
    expect(row?.earlyLeaveMinutes).toBe(60);
  });

  it('overtime is derived after the end and is NOT auto-approved (D5)', () => {
    const row = deriveDay(base({ punches: [punch(at(9)), punch(at(19, 30))] }));
    expect(row?.status).toBe('present');
    expect(row?.overtimeMinutes).toBe(150);
    // approvedOvertimeMinutes is not this function's to grant: the row starts at 0 and only the
    // AT-5 approval raises it — asserted here by the shape not carrying it at all.
    expect('approvedOvertimeMinutes' in (row ?? {})).toBe(false);
  });
});

describe('§4 properties', () => {
  it('idempotent and order-independent: shuffled punches, byte-identical output', () => {
    const punches = [punch(at(17)), punch(at(9, 20)), punch(at(12)), punch(at(13))];
    const a = deriveDay(base({ punches }));
    const b = deriveDay(base({ punches: [...punches].reverse() }));
    const c = deriveDay(base({ punches }));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a)).toBe(JSON.stringify(c));
  });

  it('the input array is not mutated by sorting', () => {
    const punches = [punch(at(17)), punch(at(9))];
    deriveDay(base({ punches }));
    expect(punches[0]?.at.toISOString()).toBe(at(17).toISOString());
  });
});

describe('D3 — the night shift belongs to its start date', () => {
  it('the window ends on the NEXT calendar day', () => {
    const { start, end } = shiftWindow(DAY, NIGHT);
    expect(start.toISOString()).toBe('2026-07-15T19:00:00.000Z'); // 22:00 Cairo
    expect(end.toISOString()).toBe('2026-07-16T03:00:00.000Z'); // 06:00 Cairo next day
    expect(end.getTime()).toBeGreaterThan(start.getTime());
  });

  it('a full night shift computes as one present day on the start date', () => {
    const row = deriveDay(
      base({
        shift: NIGHT,
        punches: [
          punch(new Date('2026-07-15T19:00:00.000Z')),
          punch(new Date('2026-07-16T03:00:00.000Z')),
        ],
      }),
    );
    expect(row?.status).toBe('present');
    expect(row?.workedMinutes).toBe(480);
  });
});

describe('D8 flags — signals, never arithmetic', () => {
  it('flags a punch from another branch and a manual punch', () => {
    const row = deriveDay(
      base({
        punches: [
          punch(at(9), { branchIdAtPunch: 'branch-2' }),
          punch(at(17), { source: 'manual' }),
        ],
      }),
    );
    expect(row?.flags).toEqual(['crossBranchPunch', 'manualPunch']);
    // Same minutes as the unflagged day — the flags changed nothing numeric.
    expect(row?.workedMinutes).toBe(450);
  });
});

/**
 * D13 (owner, 2026-11-30) — the phone beside the fingerprint device. Punched on the device is
 * punched; punched on both, the FIRST counts, for the check-out too: «الاولى لان لو حسبت التانية
 * هيتحسب متأخر ! بس هنسجلها عادى» — the second is recorded, not counted. And a check-out on the
 * phone closes the day.
 */
describe('D13 — which punches count', () => {
  const mobile = (when: Date, direction: 'in' | 'out'): EnginePunch =>
    punch(when, { source: 'mobile', direction, branchIdAtPunch: BRANCH });

  it('machine 08:50 + phone 09:00 → the check-in is 08:50', () => {
    const row = deriveDay(
      base({ punches: [punch(at(8, 50)), mobile(at(9), 'in'), punch(at(17))] }),
    );
    expect(row?.firstInAt?.toISOString()).toBe(at(8, 50).toISOString());
    expect(row?.lastOutAt?.toISOString()).toBe(at(17).toISOString());
    expect(row?.status).toBe('present');
  });

  it('machine 16:58 + phone check-out 17:05 → the check-out is 16:58', () => {
    const row = deriveDay(
      base({ punches: [punch(at(9)), punch(at(16, 58)), mobile(at(17, 5), 'out')] }),
    );
    expect(row?.lastOutAt?.toISOString()).toBe(at(16, 58).toISOString());
    // The first counts even when it is the earlier, «early» one: two minutes before the end.
    expect(row?.earlyLeaveMinutes).toBe(2);
  });

  it('phone check-out 17:00 + machine 17:10 → the check-out is 17:00', () => {
    const row = deriveDay(
      base({ punches: [punch(at(9)), mobile(at(17), 'out'), punch(at(17, 10))] }),
    );
    expect(row?.lastOutAt?.toISOString()).toBe(at(17).toISOString());
    expect(row?.status).toBe('present');
  });

  it('phone check-out 17:00 + machine 19:00 → the phone closed the day at 17:00', () => {
    const row = deriveDay(base({ punches: [punch(at(9)), mobile(at(17), 'out'), punch(at(19))] }));
    expect(row?.lastOutAt?.toISOString()).toBe(at(17).toISOString());
    expect(row?.overtimeMinutes).toBe(0);
  });

  it('machine 17:00 + machine 17:02 → the check-out is 17:00 (a double tap)', () => {
    const row = deriveDay(base({ punches: [punch(at(9)), punch(at(17)), punch(at(17, 2))] }));
    expect(row?.lastOutAt?.toISOString()).toBe(at(17).toISOString());
  });

  it('two taps 09:00 / 09:05 are one punch → incomplete, never a five-minute day', () => {
    const row = deriveDay(base({ punches: [punch(at(9)), punch(at(9, 5))] }));
    expect(row?.status).toBe('incomplete');
    expect(row?.firstInAt?.toISOString()).toBe(at(9).toISOString());
    expect(row?.lastOutAt).toBeNull();
    expect(row?.workedMinutes).toBe(0);
  });

  it('machine 17:00 then 19:00, no phone → the check-out is 19:00 (the last counts)', () => {
    const row = deriveDay(base({ punches: [punch(at(9)), punch(at(17)), punch(at(19))] }));
    expect(row?.lastOutAt?.toISOString()).toBe(at(19).toISOString());
    expect(row?.overtimeMinutes).toBe(120);
  });

  it('a phone check-in does not close the day — only a phone check-out does', () => {
    const row = deriveDay(base({ punches: [mobile(at(9), 'in'), punch(at(13)), punch(at(17))] }));
    expect(row?.lastOutAt?.toISOString()).toBe(at(17).toISOString());
  });

  it('machine 08:40 + phone check-in 09:00 → checked in at 08:40, no check-out yet', () => {
    // The device punch was imported after the phone's check-in: the phone's is a repeated
    // check-in, recorded and not counted — never the day's check-out.
    const row = deriveDay(base({ punches: [punch(at(8, 40)), mobile(at(9), 'in')] }));
    expect(row?.status).toBe('incomplete');
    expect(row?.firstInAt?.toISOString()).toBe(at(8, 40).toISOString());
    expect(row?.lastOutAt).toBeNull();
  });

  it('machine 08:40 + phone check-in 09:00 + phone check-out 17:00 → 08:40–17:00', () => {
    const row = deriveDay(
      base({ punches: [mobile(at(17), 'out'), mobile(at(9), 'in'), punch(at(8, 40))] }),
    );
    expect(row?.firstInAt?.toISOString()).toBe(at(8, 40).toISOString());
    expect(row?.lastOutAt?.toISOString()).toBe(at(17).toISOString());
    expect(row?.status).toBe('present');
  });

  it('is order-independent with the phone in the mix', () => {
    const punches = [punch(at(19)), mobile(at(17), 'out'), punch(at(8, 50)), mobile(at(9), 'in')];
    const a = deriveDay(base({ punches }));
    const b = deriveDay(base({ punches: [...punches].reverse() }));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a?.firstInAt?.toISOString()).toBe(at(8, 50).toISOString());
    expect(a?.lastOutAt?.toISOString()).toBe(at(17).toISOString());
  });

  it('flags still read every punch, counted or not — a dropped punch is still evidence', () => {
    const row = deriveDay(
      base({ punches: [punch(at(9)), punch(at(9, 5), { source: 'manual' }), punch(at(17))] }),
    );
    expect(row?.flags).toEqual(['manualPunch']);
    expect(row?.firstInAt?.toISOString()).toBe(at(9).toISOString());
  });

  it('a half-day leave counts the same punches', () => {
    const row = deriveDay(
      base({
        leave: { leaveId: 'lv-3', halfDay: true },
        punches: [punch(at(13)), punch(at(13, 4)), mobile(at(17), 'out'), punch(at(17, 30))],
      }),
    );
    expect(row?.firstInAt?.toISOString()).toBe(at(13).toISOString());
    expect(row?.lastOutAt?.toISOString()).toBe(at(17).toISOString());
    expect(row?.workedMinutes).toBe(210);
  });
});

describe('countedPunches — the one rule the welcome card reads too', () => {
  it('measures the window from the KEPT punch, not chained from the dropped one', () => {
    const { kept } = countedPunches([punch(at(9)), punch(at(9, 10)), punch(at(9, 20))]);
    expect(kept.map((p) => p.at.toISOString())).toEqual(
      [at(9), at(9, 20)].map((d) => d.toISOString()),
    );
  });

  it('collapses inclusive of the window: fifteen minutes is still the same punch', () => {
    expect(countedPunches([punch(at(9)), punch(at(9, 15))]).kept).toHaveLength(1);
    expect(countedPunches([punch(at(9)), punch(at(9, 16))]).kept).toHaveLength(2);
  });

  it('answers the first and last counted punch, and no check-out for a lone one', () => {
    expect(countedPunches([])).toEqual({ kept: [], checkIn: null, checkOut: null });
    const lone = countedPunches([punch(at(9))]);
    expect(lone.checkIn?.at.toISOString()).toBe(at(9).toISOString());
    expect(lone.checkOut).toBeNull();
    const day = countedPunches([punch(at(17)), punch(at(9)), punch(at(12))]);
    expect(day.checkIn?.at.toISOString()).toBe(at(9).toISOString());
    expect(day.checkOut?.at.toISOString()).toBe(at(17).toISOString());
  });

  it('keeps the caller’s own rows, so the card can read their area and origin', () => {
    const rows = [
      { ...punch(at(9)), source: 'mobile' as const, direction: 'in' as const, areaName: 'HQ' },
      { ...punch(at(17)), areaName: null },
    ];
    expect(countedPunches(rows).checkIn?.areaName).toBe('HQ');
  });

  it('at the same instant, the phone check-out comes first and closes the day', () => {
    const same = at(17);
    const rows = [punch(at(9)), punch(same), punch(same, { source: 'mobile', direction: 'out' })];
    const a = countedPunches(rows);
    const b = countedPunches([...rows].reverse());
    expect(a.checkOut?.source).toBe('mobile');
    expect(b.checkOut?.source).toBe('mobile');
  });

  it('does not mutate its input', () => {
    const rows = [punch(at(17)), punch(at(9))];
    countedPunches(rows);
    expect(rows[0]?.at.toISOString()).toBe(at(17).toISOString());
  });

  it('a phone check-in counts only as the first punch, however late it comes', () => {
    const rows = [
      punch(at(8, 40)),
      punch(at(13)),
      { ...punch(at(14)), source: 'mobile' as const, direction: 'in' as const },
    ];
    const { kept, checkIn, checkOut } = countedPunches(rows);
    expect(kept.map((p) => p.at.toISOString())).toEqual(
      [at(8, 40), at(13)].map((d) => d.toISOString()),
    );
    expect(checkIn?.source).toBe('device');
    expect(checkOut?.at.toISOString()).toBe(at(13).toISOString());
  });
});

describe('attributedTo — a phone punch counts on the work date it was written for', () => {
  const NEXT_DAY = new Date(Date.UTC(2026, 6, 16));

  it('keeps a phone punch on its own work date, and off the neighbouring one', () => {
    const phone = { source: 'mobile' as const, workDate: DAY };
    expect(attributedTo(DAY, phone)).toBe(true);
    expect(attributedTo(NEXT_DAY, phone)).toBe(false);
  });

  it('attributes every other punch, and a phone punch with no work date, by its time alone', () => {
    expect(attributedTo(NEXT_DAY, { source: 'device' })).toBe(true);
    expect(attributedTo(NEXT_DAY, { source: 'manual', workDate: DAY })).toBe(true);
    expect(attributedTo(NEXT_DAY, { source: 'mobile', workDate: null })).toBe(true);
    expect(attributedTo(NEXT_DAY, { source: 'mobile' })).toBe(true);
  });

  it('compares calendar days, whatever the time of day the work date carries', () => {
    const noon = { source: 'mobile' as const, workDate: new Date('2026-07-15T12:00:00Z') };
    expect(attributedTo(DAY, noon)).toBe(true);
  });
});
