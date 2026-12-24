// «الطاقم الثابت» on «لوحة تشغيلة الصراف الآلي» — what the mark says was not carried onto the day
// (docs/12-planning/atm-crew-board.md §22.9.2, SC-12): one line per entry, each code family in its
// own words. Every id, code, plate and name below is invented.
import { describe, expect, it } from 'vitest';
import type { AtmCrewLeftOffDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import {
  linesAfterLoad,
  standingLeftOffLines,
  standingMarkOf,
  type StandingLine,
} from './atm-standing-words';

const t = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);
const en = (key: string, params?: Record<string, string | number>): string =>
  translate('en', key, params);

const V1 = 'v7000000000000000000a001';
const V2 = 'v7000000000000000000a002';
const E1 = 'e7000000000000000000a001';
const names = new Map([[E1, 'موظف تجريبي']]);
const nameOf = (employeeId: string): string => names.get(employeeId) ?? '—';
/** V2 has a code that names nothing: it goes by its plate. */
const vanName = (vehicleId: string): string | null => (vehicleId === V2 ? 'ط ت 1234' : null);

const entry = (over: Partial<AtmCrewLeftOffDto>): AtmCrewLeftOffDto => ({
  vehicleId: V1,
  vehicleCode: 'ATM-T71',
  vanSlot: 'main',
  shift: 'morning',
  what: 'row',
  code: 'IN_WORKSHOP',
  employeeId: null,
  ...over,
});

const line = (van: string, shift: string, why: string): string =>
  t('atm.crew.standing.leftOffLine', { van, shift: t(`atm.crew.shift.${shift}`), why });

describe('standingLeftOffLines', () => {
  it('a row off the roster and in the workshop: the board’s own words for the van', () => {
    expect(standingLeftOffLines([entry({})], nameOf, vanName, t)).toEqual([
      line('ATM-T71', 'morning', t('atm.crew.refusal.vehicle.IN_WORKSHOP', { code: 'ATM-T71' })),
    ]);
  });

  it('a seat withdrawn by the workshop names the person', () => {
    const [said] = standingLeftOffLines(
      [entry({ what: 'leaderEmployeeId', employeeId: E1, shift: 'both' })],
      nameOf,
      vanName,
      t,
    );
    expect(said).toBe(
      line('ATM-T71', 'both', t('atm.crew.standing.why.workshopSeat', { name: 'موظف تجريبي' })),
    );
    expect(said).toContain('موظف تجريبي');
    expect(said).toContain('صباحي ومسائي');
  });

  it.each([
    'NOT_CREW',
    'EXITED',
    'ABSENT',
    'ON_LEAVE',
    'NO_ROLE',
    'WRONG_SLOT',
    'RESERVE_SLOT',
  ] as const)('a seat refused %s: the save’s words for the person', (code) => {
    expect(
      standingLeftOffLines(
        [
          entry({
            what: 'specialist1EmployeeId',
            code,
            employeeId: E1,
            vanSlot: 'evening',
            shift: 'evening',
          }),
        ],
        nameOf,
        vanName,
        t,
      ),
    ).toEqual([
      line('ATM-T71', 'evening', t(`atm.crew.refusal.person.${code}`, { name: 'موظف تجريبي' })),
    ]);
  });

  it('a van by its plate when its code names nothing; TAKEN for a row and for a seat', () => {
    expect(
      standingLeftOffLines(
        [
          entry({ vehicleId: V2, vehicleCode: '0', code: 'TAKEN' }),
          entry({ what: 'specialist2EmployeeId', code: 'TAKEN', employeeId: E1 }),
        ],
        nameOf,
        vanName,
        t,
      ),
    ).toEqual([
      line('ط ت 1234', 'morning', t('atm.crew.error.ATM_CREW_VEHICLE_TAKEN', { code: 'ط ت 1234' })),
      line(
        'ATM-T71',
        'morning',
        t('atm.crew.error.ATM_CREW_PERSON_TAKEN', { name: 'موظف تجريبي' }),
      ),
    ]);
  });

  it('the direction’s plan keys; an archived sector or type, a stopped line, no line', () => {
    expect(
      standingLeftOffLines(
        [
          entry({ what: 'direction', code: 'TOO_SMALL' }),
          entry({ what: 'direction', code: 'TOO_BIG' }),
          entry({ what: 'sectorId', code: 'NOT_ACTIVE' }),
          entry({ what: 'shiftTypeId', code: 'NOT_ACTIVE' }),
          entry({ what: 'direction', code: 'NOT_ACTIVE' }),
          entry({ what: 'direction', code: 'NOT_A_LINE' }),
        ],
        nameOf,
        vanName,
        t,
      ),
    ).toEqual([
      line('ATM-T71', 'morning', t('atm.crew.refusal.plan.TOO_SMALL')),
      line('ATM-T71', 'morning', t('atm.crew.refusal.plan.TOO_BIG')),
      line('ATM-T71', 'morning', t('atm.crew.standing.why.sector')),
      line('ATM-T71', 'morning', t('atm.crew.standing.why.type')),
      line('ATM-T71', 'morning', t('atm.crew.standing.why.line')),
      line('ATM-T71', 'morning', t('atm.crew.standing.why.notALine')),
    ]);
  });

  it('the guard’s codes: a person twice, a van’s slot taken', () => {
    expect(
      standingLeftOffLines(
        [
          entry({ what: 'specialist2EmployeeId', code: 'SAME_PERSON_IN_ROW', employeeId: E1 }),
          entry({ what: 'leaderEmployeeId', code: 'PERSON_SHIFT_TAKEN', employeeId: E1 }),
          entry({ vanSlot: 'evening', shift: 'evening', code: 'VAN_SHIFT_TAKEN' }),
        ],
        nameOf,
        vanName,
        t,
      ),
    ).toEqual([
      line(
        'ATM-T71',
        'morning',
        t('atm.crew.refusal.plan.SAME_PERSON_IN_ROW', { name: 'موظف تجريبي' }),
      ),
      line(
        'ATM-T71',
        'morning',
        t('atm.crew.refusal.plan.PERSON_SHIFT_TAKEN', { name: 'موظف تجريبي' }),
      ),
      line('ATM-T71', 'evening', t('atm.crew.refusal.plan.VAN_SHIFT_TAKEN')),
    ]);
  });

  it('every line is filled in English too — no placeholder left', () => {
    const said = standingLeftOffLines(
      [
        entry({ what: 'leaderEmployeeId', employeeId: E1 }),
        entry({ what: 'sectorId', code: 'NOT_ACTIVE' }),
      ],
      nameOf,
      vanName,
      en,
    );
    expect(said).toHaveLength(2);
    for (const one of said) {
      expect(one).toContain('ATM-T71');
      expect(one).not.toMatch(/\{\{|atm\.crew\./u);
    }
  });

  it('nothing left off: no line', () => {
    expect(standingLeftOffLines([], nameOf, vanName, t)).toEqual([]);
  });
});

// §26 — two standing crews: whose line it is, and which of the two the mark names.
describe('the list and the mark with two crews', () => {
  const said = (vehicleId: string, ordinal: 'first' | 'second', text: string): StandingLine => ({
    vehicleId,
    ordinal,
    line: text,
  });
  const S1_AWAY = said(V1, 'first', 'V1 — S1');
  const load = (over: Partial<Parameters<typeof linesAfterLoad>[1]> = {}) => ({
    ordinal: 'second' as const,
    changed: true,
    settled: new Set<string>(),
    kept: new Set<string>(),
    still: [],
    left: [],
    ...over,
  });

  it('a load that changed nothing takes nothing off the list: another crew not set up, or refused whole', () => {
    expect(linesAfterLoad([S1_AWAY], load({ changed: false }))).toEqual([S1_AWAY]);
    const refused = said(V2, 'second', 'V2 — taken');
    const listed = linesAfterLoad([S1_AWAY], load({ changed: false, left: [refused] }));
    expect(listed).toEqual([S1_AWAY, refused]);
    // Pressed again, its own line is there once.
    expect(linesAfterLoad(listed, load({ changed: false, left: [refused] }))).toEqual(listed);
  });

  it('a load that changed the draft keeps what was said of the vans it left, and adds what is still true of them', () => {
    const gone = said(V2, 'first', 'V2 — S2');
    const alike = said(V2, 'second', 'V2 — S9');
    expect(
      linesAfterLoad(
        [S1_AWAY, gone],
        load({ settled: new Set([V1]), kept: new Set([V1]), still: [S1_AWAY, alike] }),
      ),
    ).toEqual([S1_AWAY, alike]);
  });

  it('a van both crews man alike: once the other is loaded, what was said of it as the first is over', () => {
    const second = said(V1, 'second', 'V1 — S9');
    const alike = load({ settled: new Set([V1]) });
    expect(linesAfterLoad([S1_AWAY], alike)).toEqual([]);
    // Of the crew loaded it still holds, and a load that changed nothing takes neither away.
    expect(linesAfterLoad([S1_AWAY, second], alike)).toEqual([second]);
    expect(linesAfterLoad([S1_AWAY, second], { ...alike, changed: false })).toEqual([
      S1_AWAY,
      second,
    ]);
  });

  it('names the crew on the screen; on a saved day no load changed, the crew the lines are of', () => {
    const none = { projected: false, loaded: null, day: [], loads: [] };
    expect(standingMarkOf(none)).toBeNull();
    expect(standingMarkOf({ ...none, loaded: 'second' })).toBeNull();
    // Never saved: the first by itself, with the day's own lines and the load's.
    expect(standingMarkOf({ ...none, projected: true, day: ['a'] })).toEqual({
      crew: 'first',
      own: ['a'],
      other: [],
    });
    // The second pressed there and refused whole: the first is still on the screen.
    expect(
      standingMarkOf({
        projected: true,
        loaded: null,
        day: ['a'],
        loads: [{ ordinal: 'second', line: 'b' }],
      }),
    ).toEqual({ crew: 'first', own: ['a'], other: ['b'] });
    // The second over it: the first's own lines go, but for those the load kept.
    expect(
      standingMarkOf({
        projected: true,
        loaded: 'second',
        day: ['a', 'c'],
        loads: [
          { ordinal: 'second', line: 'b' },
          { ordinal: 'first', line: 'a' },
        ],
      }),
    ).toEqual({ crew: 'second', own: ['b'], other: ['a'] });
    // Saved, and the load changed nothing: the lines are the second's, and so is the mark.
    expect(standingMarkOf({ ...none, loads: [{ ordinal: 'second', line: 'b' }] })).toEqual({
      crew: 'second',
      own: ['b'],
      other: [],
    });
  });
});
