// «وقت نزول التشغيلة» drawn (docs/12-planning/atm-crew-board.md §25): the board's button — or the same
// words, to a viewer — and «تشغيلتي», a crew member's own days on the home page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type Locale, type MyAtmCrewDto, type MyAtmCrewRowDto } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { translate } from '../../platform/localization/i18n';
import { myAtmCrewKey } from './api/crew-queries';
import { CrewReleaseControl, type CrewReleaseBoard } from './components/crew/CrewReleaseControl';
import { MyCrewCard } from './components/my-crew/MyCrewCard';

const NOW = new Date('2026-12-23T12:00:00.000Z'); // 14:00 in Cairo

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const draw = (node: JSX.Element, locale: Locale = 'ar', mine?: MyAtmCrewDto): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale, dir: locale === 'ar' ? 'rtl' : 'ltr' } as const },
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (mine !== undefined) qc.setQueryData(myAtmCrewKey(), mine);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

describe('the board’s button', () => {
  const board = (
    over: Partial<CrewReleaseBoard['release']> = {},
    saved = true,
  ): CrewReleaseBoard => ({
    branchId: 'b1',
    branchName: 'فرع تجريبي',
    day: '2026-12-24',
    saved,
    release: {
      time: '20:00',
      dayBefore: true,
      dueAt: '2026-12-23T18:00:00.000Z',
      releasedAt: null,
      ...over,
    },
  });
  const control = (value: CrewReleaseBoard, canSet = true, touch = false): string =>
    draw(<CrewReleaseControl board={value} canSet={canSet} touch={touch} locale="ar" />);

  it('offers a time to a branch with none, and says the one it has', () => {
    const none = control(board({ time: null, dueAt: null }));
    expect(none).toContain('data-crew-release="unset"');
    expect(none).toContain('تحديد وقت النزول');
    expect(control(board())).toContain('تنزل للطاقم اليوم 8:00 م');
    expect(control(board({ releasedAt: '2026-12-22T18:00:00.000Z' }))).toContain(
      'نزلت للطاقم أمس 8:00 م',
    );
  });

  it('warns when the time has come and the day is not saved', () => {
    const past = { dueAt: '2026-12-23T11:00:00.000Z' };
    expect(control(board(past, false))).toContain('فات وقت النزول: احفظ التشغيلة');
    expect(control(board(past))).toContain('تنزل للطاقم الآن');
  });

  it('is a button for whoever plans the branch, and words for whoever only reads it', () => {
    for (const touch of [false, true]) {
      expect(control(board(), true, touch)).toMatch(/^<button[^>]*aria-haspopup="dialog"/);
      const viewer = control(board(), false, touch);
      expect(viewer).not.toContain('<button');
      expect(viewer).toContain('تنزل للطاقم اليوم 8:00 م');
    }
    expect(control(board({ time: null, dueAt: null }), false)).toBe('');
  });
});

describe('«تشغيلتي»', () => {
  const row = (over: Partial<MyAtmCrewRowDto> = {}): MyAtmCrewRowDto => ({
    shift: 'morning',
    plannedTime: '07:30',
    vehicle: { vehicleCode: 'ATM-T01', uncoded: null },
    sector: { ar: 'قطاع تجريبي', en: 'SYN sector' },
    direction: 'خط تجريبي',
    type: { ar: 'تغذية', en: 'Feeding' },
    seats: [
      { slot: 'leader', fullNameAr: 'قائد تجريبي', self: false },
      { slot: 'specialist1', fullNameAr: 'أخصائي تجريبي', self: true },
    ],
    drivers: ['سائق تجريبي'],
    ...over,
  });
  const card = (mine: MyAtmCrewDto | undefined, locale: Locale = 'ar'): string =>
    draw(<MyCrewCard enabled />, locale, mine);
  const days = (...list: MyAtmCrewDto['days']): MyAtmCrewDto => ({
    today: '2026-12-23',
    days: list,
  });
  const text = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('is nothing for whoever is of no ATM crew, and nothing before the first answer', () => {
    expect(card(days())).toBe('');
    expect(card(undefined)).toBe('');
  });

  it('says the shift, the time, the van, the line and who rides with the reader', () => {
    const html = card(days({ date: '2026-12-24', state: 'out', dueAt: null, rows: [row()] }));
    const words = text(html);
    for (const part of [
      'غدًا',
      'صباحي',
      '7:30 ص',
      'ATM-T01',
      'قطاع تجريبي — خط تجريبي',
      'تغذية',
      'القائد قائد تجريبي',
      'أخصائي 1 أخصائي تجريبي (أنت)',
      'السائق سائق تجريبي',
    ]) {
      expect(words).toContain(part);
    }
  });

  it('names a van without a code by its plate and its make, and says a van is not set yet', () => {
    const uncoded = { plateNumber: 'ص ت 7', typeName: { ar: 'فان', en: 'Van' } };
    const html = card(
      days({
        date: '2026-12-23',
        state: 'out',
        dueAt: null,
        rows: [
          row({ vehicle: { vehicleCode: '0', uncoded } }),
          row({ shift: 'evening', vehicle: null, sector: null, direction: null, type: null }),
        ],
      }),
    );
    expect(text(html)).toContain('ص ت 7');
    expect(text(html)).toContain('فان');
    expect(text(html)).toContain('لم تُحدَّد السيارة بعد');
    expect(html).not.toContain('null');
  });

  it('says when a day is coming, that it is late, and that the reader is not on it', () => {
    const words = text(
      card(
        days(
          { date: '2026-12-23', state: 'off', dueAt: null, rows: [] },
          { date: '2026-12-24', state: 'waiting', dueAt: '2026-12-23T18:00:00.000Z', rows: [] },
        ),
      ),
    );
    expect(words).toContain('لست ضمن تشغيلة فرعك في هذا اليوم.');
    expect(words).toContain('تنزل التشغيلة اليوم 8:00 م.');
    const late = days({
      date: '2026-12-24',
      state: 'waiting',
      dueAt: '2026-12-23T11:00:00.000Z',
      rows: [],
    });
    expect(text(card(late))).toContain('لم تنزل التشغيلة بعد.');
  });

  it('keeps last night’s van until six in the morning, under its own name', () => {
    vi.setSystemTime(new Date('2026-12-23T03:00:00.000Z')); // 05:00 in Cairo
    const night = { date: '2026-12-22', state: 'out' as const, dueAt: null };
    expect(text(card(days({ ...night, rows: [row({ shift: 'evening' })] })))).toContain(
      'الليلة الماضية',
    );
    vi.setSystemTime(new Date('2026-12-23T04:00:00.000Z'));
    expect(card(days({ ...night, rows: [row({ shift: 'evening' })] }))).toBe('');
  });

  it('heads the days by the clock it is read on: an answer kept past midnight is no longer tomorrow’s', () => {
    vi.setSystemTime(new Date('2026-12-24T05:00:00.000Z'));
    const words = text(
      card(days({ date: '2026-12-24', state: 'out', dueAt: null, rows: [row()] })),
    );
    expect(words).toContain('اليوم');
    expect(words).not.toContain('غدًا');
  });

  it('reads in English too', () => {
    const words = text(
      card(days({ date: '2026-12-24', state: 'out', dueAt: null, rows: [row()] }), 'en'),
    );
    for (const part of ['My crew plan', 'tomorrow', '7:30 AM', 'SYN sector', '(you)']) {
      expect(words).toContain(part);
    }
  });

  it('every state of the board’s button has its words in both languages', () => {
    for (const state of ['unset', 'waiting', 'going', 'late', 'out']) {
      for (const locale of ['ar', 'en'] as const) {
        const key = `atm.crew.release.state.${state}`;
        expect(translate(locale, key, { when: 'x' })).not.toBe(key);
      }
    }
  });
});
