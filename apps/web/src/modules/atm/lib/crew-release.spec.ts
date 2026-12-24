// «وقت نزول التشغيلة» in words (docs/12-planning/atm-crew-board.md §25). Winter in Cairo: UTC+2.
import { describe, expect, it } from 'vitest';
import {
  type AtmCrewDayReleaseDto,
  type MyAtmCrewDayDto,
  type MyAtmCrewRowDto,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { crewReleasePreview, crewReleaseState, crewWhenWords, myCrewDaysOn } from './crew-release';

const t = (key: string, params?: Record<string, string>): string => translate('ar', key, params);
const NOW = new Date('2026-12-23T12:00:00.000Z'); // Wednesday, 14:00 in Cairo
const DUE = '2026-12-23T18:00:00.000Z'; // 20:00 the same evening
const release = (over: Partial<AtmCrewDayReleaseDto> = {}): AtmCrewDayReleaseDto => ({
  time: '20:00',
  dayBefore: true,
  dueAt: DUE,
  releasedAt: null,
  ...over,
});

describe('crewReleaseState', () => {
  const after = new Date('2026-12-23T18:00:00.000Z');
  it.each([
    ['unset', release({ time: null, dueAt: null }), true, NOW],
    ['waiting', release(), true, NOW],
    ['waiting', release(), false, NOW],
    ['going', release(), true, after],
    ['late', release(), false, after],
    ['out', release({ releasedAt: DUE }), true, after],
    // Out stays out, whatever became of the time since.
    ['out', release({ time: null, dueAt: null, releasedAt: DUE }), true, NOW],
  ] as const)('%s', (state, value, saved, now) => {
    expect(crewReleaseState(value, saved, now)).toBe(state);
  });
});

describe('crewWhenWords — Cairo’s clock, whatever the device’s', () => {
  it.each([
    ['2026-12-23T18:00:00.000Z', 'اليوم 8:00 م'],
    ['2026-12-23T22:30:00.000Z', 'غدًا 12:30 ص'], // past midnight in Cairo, not yet in London
    ['2026-12-22T18:05:00.000Z', 'أمس 8:05 م'],
    ['2026-12-25T04:00:00.000Z', 'الجمعة 25 ديسمبر 6:00 ص'],
  ])('%s → %s', (at, words) => {
    // The date's own spelling varies by ICU («الجمعة، 25 ديسمبر»): the comma is not ours.
    expect(crewWhenWords(at, NOW, 'ar', t).replace('،', '')).toBe(words);
  });
});

describe('myCrewDaysOn — an answer read later than it was given', () => {
  const row = (shift: 'morning' | 'evening' | 'both') =>
    ({ shift, seats: [], drivers: [] }) as unknown as MyAtmCrewRowDto;
  const day = (date: string, ...rows: MyAtmCrewRowDto[]): MyAtmCrewDayDto => ({
    date,
    state: 'out',
    dueAt: null,
    rows,
  });
  const answer = [
    day('2026-12-23', row('morning'), row('evening')),
    day('2026-12-24', row('morning')),
  ];
  const on = (at: string) =>
    myCrewDaysOn(answer, new Date(at)).map((one) => [one.date, one.rows.map((r) => r.shift)]);

  it('is as it was given on its own day', () => {
    expect(on('2026-12-23T12:00:00.000Z')).toEqual([
      ['2026-12-23', ['morning', 'evening']],
      ['2026-12-24', ['morning']],
    ]);
  });
  it('keeps the night’s rows until six, then the days still to come', () => {
    expect(on('2026-12-24T03:59:00.000Z')).toEqual([
      ['2026-12-23', ['evening']],
      ['2026-12-24', ['morning']],
    ]);
    expect(on('2026-12-24T04:00:00.000Z')).toEqual([['2026-12-24', ['morning']]]);
    expect(on('2026-12-26T01:00:00.000Z')).toEqual([]);
  });
});

describe('crewReleasePreview — what a time would do, before it is saved', () => {
  const chosen = { time: '20:00', dayBefore: true };
  const tomorrow = {
    day: '2026-12-24',
    saved: true,
    release: release({ time: null, dueAt: null }),
  };
  const say = (
    setting: { time: string | null; dayBefore: boolean },
    board: { day: string; saved: boolean; release: AtmCrewDayReleaseDto },
  ): string => crewReleasePreview(setting, board, NOW, 'ar', t).join(' ');

  it('names the day and when it goes out', () => {
    expect(say(chosen, tomorrow)).toContain('تنزل اليوم 8:00 م');
  });
  it('says nothing with no time chosen', () => {
    expect(say({ time: null, dayBefore: true }, tomorrow)).toBe('');
  });
  it('says a time already come sends a saved day at once, and an unsaved one with its save', () => {
    const early = { time: '08:00', dayBefore: true };
    expect(say(early, tomorrow)).toContain('بعد حفظ هذا الوقت مباشرةً');
    expect(say(early, { ...tomorrow, saved: false })).toContain('فور حفظها');
  });
  it('says a first time shows today’s plan without a notice, whatever its hour — a changed one sends it', () => {
    const today = { ...tomorrow, day: '2026-12-23' };
    expect(say(chosen, today)).toContain('من دون إشعار');
    expect(say({ time: '22:00', dayBefore: false }, today)).toContain('من دون إشعار');
    expect(say(chosen, { ...today, release: release() })).toContain('بعد حفظ هذا الوقت مباشرةً');
    // Not saved, it is no plan yet: it goes out at its hour, or with its save.
    expect(say({ time: '22:00', dayBefore: false }, { ...today, saved: false })).toContain(
      'تنزل اليوم 10:00 م',
    );
  });
  it('from another day’s board, says that tomorrow’s goes at once when its time is past too', () => {
    const today = { ...tomorrow, day: '2026-12-23' };
    const early = { time: '09:00', dayBefore: true };
    expect(say(early, today)).toContain('حان موعد تشغيلة الغد أيضًا');
    expect(say(early, { ...tomorrow, day: '2026-12-26' })).toContain('حان موعد تشغيلة الغد أيضًا');
    expect(say(early, tomorrow)).not.toContain('الغد أيضًا');
    expect(say(chosen, today)).not.toContain('الغد أيضًا');
  });
  it('says a day already out is not sent again', () => {
    expect(say(chosen, { ...tomorrow, release: release({ releasedAt: DUE }) })).toContain(
      'نزلت بالفعل',
    );
  });
});
