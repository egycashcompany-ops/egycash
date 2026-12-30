// The ATM crew board and its standing crew on a phone and a tablet (docs/12-planning/atm-crew-board.md
// §23) — the owner, 2026-12-23: «عايز ديزاين أحسن من ده … ينفع للموبايل والتابلت», «نفّذ التصميم». The web
// suite has no window: the pages are server-rendered with the width answered narrow, and each sheet over
// the model the page itself built. What a finger does is checked in a browser. Every id, code, plate and
// name below is invented.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type {
  AtmCrewBoardDto,
  AtmCrewPersonDto,
  AtmCrewRowDto,
  AtmCrewSectorDto,
  AtmStandingCrewDto,
  Locale,
  MeDto,
  OperationsShiftTypeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../../platform/localization/i18n';
import { toast } from '../../shared/ui/toast/toast-store';
import { CrewPlanScopeProvider } from '../operations/components/crew-plan-scope';
import { cairoToday } from '../operations/lib/shipment-history';
import { AtmCrewBoardPage } from './pages/AtmCrewBoardPage';
import { AtmStandingCrewPage } from './pages/AtmStandingCrewPage';
import { atmCrewBoardKey, atmCrewContextKey, atmStandingCrewKey } from './api/crew-queries';
import { type AtmCrewTouchModel, type TouchSheet } from './components/crew/atm-crew-touch-model';
import type * as CardModule from './components/crew/AtmCrewTouchCard';
import { TouchSheets } from './components/crew/AtmCrewTouchSheets';
import { withReaderDigits } from '../../shared/lib/reader-digits-fixture';

/** The window's width, as the pages ask for it. */
let width = 390;
vi.mock('./lib/useMinWidth', () => ({ useMinWidth: (px: number) => width >= px }));

// An OPEN sheet drawn in place: the real one portals to `document.body`, which node has none of.
vi.mock('../fleet/components/roster/RosterBottomSheet', () => ({
  BottomSheet: (props: {
    name: string;
    title: string;
    subtitle?: ReactNode;
    toolbar?: ReactNode;
    children: ReactNode;
  }): JSX.Element => (
    <section data-sheet={props.name} data-title={props.title}>
      {props.subtitle}
      {props.toolbar}
      {props.children}
    </section>
  ),
}));

/** The model the page handed its cards — each sheet is drawn over it. */
let model: AtmCrewTouchModel | null = null;
vi.mock('./components/crew/AtmCrewTouchCard', async (importOriginal) => {
  const real = await importOriginal<typeof CardModule>();
  return {
    ...real,
    AtmCrewTouchCard: (props: Parameters<typeof real.AtmCrewTouchCard>[0]): JSX.Element => {
      model = props.m;
      return real.AtmCrewTouchCard(props);
    },
  };
});

const t = (key: string, params?: Record<string, string | number>, locale: Locale = 'ar'): string =>
  translate(locale, key, params);
const text = (html: string): string =>
  html
    .replace(/<[^>]+>/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
const count = (html: string, mark: string): number => html.split(mark).length - 1;

const BRANCH = 'b7000000000000000000a001';
const V1 = 'v7000000000000000000a001';
const V2 = 'v7000000000000000000a002';
const L1 = 'e7000000000000000000a001';
const L2 = 'e7000000000000000000a002';
const S1 = 'e7000000000000000000a011';
const S2 = 'e7000000000000000000a012';
const R1 = 'e7000000000000000000a031';
const SECTOR = 'c7000000000000000000a001';
const LINE = 'n7000000000000000000a001';
const TYPE = 't7000000000000000000a001';
const DAY = '2099-01-15';
const LONG_LINE = 'خط المنطقة الصناعية والمدن الجديدة 1';

const person = (employeeId: string, over: Partial<AtmCrewPersonDto> = {}): AtmCrewPersonDto => ({
  employeeId,
  code: employeeId.slice(-4),
  fullNameAr: `موظف تجريبي ${employeeId.slice(-2)}`,
  nickname: null,
  status: 'active',
  jobTitle: null,
  phone: null,
  branchId: BRANCH,
  role: 'specialist',
  roleRecorded: true,
  inCrew: true,
  availability: null,
  ...over,
});
const PEOPLE = [
  person(L1, { role: 'leader' }),
  person(L2, { role: 'leader', availability: 'onLeave' as AtmCrewPersonDto['availability'] }),
  person(S1),
  person(S2),
  person(R1, { role: 'reserve' }),
];

const saved = (id: string, over: Partial<AtmCrewRowDto> = {}): AtmCrewRowDto => ({
  id,
  vehicleId: V1,
  shift: 'morning',
  sectorId: null,
  direction: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  leaderEmployeeId: null,
  specialist1EmployeeId: null,
  specialist2EmployeeId: null,
  pairToken: null,
  createdAt: '2099-01-14T08:00:00.000Z',
  ...over,
});
const main = saved('r7000000000000000000a001', {
  sectorId: SECTOR,
  direction: LONG_LINE,
  plannedTime: '07:30',
  shiftTypeId: TYPE,
  rowColour: 'teal',
  leaderEmployeeId: L1,
  specialist1EmployeeId: S1,
});

const LISTS = {
  sectors: [
    {
      id: SECTOR,
      name: 'قطاع تجريبي',
      nameEn: null,
      isActive: true,
      lines: [
        { id: LINE, name: LONG_LINE, isActive: true, formerKeys: [] },
        { id: 'n7000000000000000000a002', name: 'خط ثان', isActive: true, formerKeys: [] },
      ],
    },
  ] as unknown as AtmCrewSectorDto[],
  shiftTypes: [
    {
      id: TYPE,
      name: 'نوع تجريبي',
      nameEn: null,
      colour: 'rose',
      sortOrder: 0,
      isActive: true,
      version: 0,
      createdAt: '2099-01-01T00:00:00.000Z',
      updatedAt: '2099-01-01T00:00:00.000Z',
    },
  ] as OperationsShiftTypeDto[],
};

const boardOf = (over: Partial<AtmCrewBoardDto> = {}): AtmCrewBoardDto => ({
  date: DAY,
  today: `${cairoToday()}T00:00:00.000Z`,
  past: false,
  branch: { id: BRANCH, name: { ar: 'فرع تجريبي', en: 'Test branch' } },
  canPlan: true,
  version: 2,
  filedAs: [BRANCH],
  vans: [V1, V2].map((vehicleId, at) => ({
    vehicleId,
    vehicleCode: `ATM-T7${at + 1}`,
    uncoded: null,
    onRoster: true,
    drivers: [],
    isAtmVan: true,
    main: vehicleId === V1 ? main : null,
    evening: null,
  })),
  vehiclelessRows: [],
  freeVans: [],
  workshopVehicleIds: [],
  unidentifiedVehicles: 0,
  people: PEOPLE,
  peopleSource: 'configured',
  notInCrew: 0,
  directions: ['منطقة تجريبية'],
  projection: null,
  release: { time: null, dayBefore: true, dueAt: null, releasedAt: null },
  ...LISTS,
  ...over,
});
const standingOf = (over: Partial<AtmStandingCrewDto> = {}): AtmStandingCrewDto => ({
  branch: { id: BRANCH, name: { ar: 'فرع تجريبي', en: 'Test branch' } },
  ordinal: 'first',
  canPlan: true,
  version: 2,
  filedAs: [BRANCH],
  vans: [{ vehicleId: V1, vehicleCode: 'ATM-T71', uncoded: null, main: null, evening: null }],
  workshopVehicleIds: [V1],
  unidentifiedVehicles: 0,
  rowsStamp: 'stamp-of-the-rows-read',
  people: PEOPLE.map((one) => ({ ...one, availability: null })),
  peopleSource: 'configured',
  notInCrew: 0,
  directions: [],
  ...LISTS,
  ...over,
});

const wrap = (children: ReactNode, permissions: readonly string[], locale: Locale): string => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  qc.setQueryData(atmCrewContextKey(), {
    branches: [{ id: BRANCH, name: { ar: 'فرع تجريبي', en: 'Test branch' }, canPlan: true }],
    defaultBranchId: BRANCH,
  });
  for (const [key, data] of cache) qc.setQueryData(key, data);
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: {
        me: {
          id: 'u-1',
          permissions: Object.fromEntries(permissions.map((key) => [key, 'organization'])),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      ui: { theme: 'dark' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </Provider>,
  );
};
let cache: [readonly unknown[], unknown][] = [];
const PLANNER = ['atmCrew.view', 'atmCrew.plan'];

const at = (path: string, page: JSX.Element, permissions: readonly string[], locale: Locale) =>
  wrap(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={page} />
      </Routes>
    </MemoryRouter>,
    permissions,
    locale,
  );
const board = (
  over: Partial<AtmCrewBoardDto> = {},
  permissions: readonly string[] = PLANNER,
  day = DAY,
  locale: Locale = 'ar',
): string => {
  cache = [[atmCrewBoardKey(day, BRANCH), boardOf({ date: day, ...over })]];
  return at(`/atm/crew-board?date=${day}`, <AtmCrewBoardPage />, permissions, locale);
};
const standing = (over: Partial<AtmStandingCrewDto> = {}): string => {
  cache = [[atmStandingCrewKey(BRANCH, 'first'), standingOf(over)]];
  return at('/atm/standing-crew', <AtmStandingCrewPage />, PLANNER, 'ar');
};
/** A sheet over the page last drawn. */
const sheet = (open: TouchSheet): string => {
  if (model === null) throw new Error('No card drawn');
  return wrap(
    <CrewPlanScopeProvider value="atm">
      <TouchSheets
        m={model}
        sheet={open}
        onOpen={() => undefined}
        onClose={() => undefined}
        onLeave={() => undefined}
      />
    </CrewPlanScopeProvider>,
    PLANNER,
    'ar',
  );
};
const KEY = `van:${V1}`;

describe('the board as cards', () => {
  it('begins under the table’s width: cards at 1279, the table at 1280', () => {
    try {
      width = 1279;
      expect(board()).toContain('data-atm-crew-touch="board"');
      width = 1280;
      const table = board();
      expect(table).toContain('data-crew-plan-table="true"');
      expect(table).not.toContain('data-atm-crew-touch');
    } finally {
      width = 390;
    }
  });

  it('keeps the menu strip’s own bar away, as the table does (revision 6)', () => {
    expect(board()).toContain('data-nav-strip-fit="true"');
    expect(standing()).toContain('data-nav-strip-fit="true"');
  });

  it('lays its words for a screen reader inside the card, never against the page', () => {
    // Against the page they made it as long as every card, blank under the pinned foot.
    expect(board()).toMatch(/<article[^>]*class="relative /u);
  });

  it('draws a card a van in place of the table and its pools', () => {
    const html = board();
    expect(html).toContain('data-atm-crew-touch="board"');
    expect(count(html, '<article')).toBe(2);
    expect(html).not.toContain('<table');
    expect(html).not.toContain('data-crew-plan-table');
  });

  it('writes the line’s name whole, the time, the type and the people', () => {
    const card = board().split('<article')[1] ?? '';
    const words = text(card);
    for (const said of ['ATM-T71', 'قطاع تجريبي', LONG_LINE, '07:30', 'نوع تجريبي']) {
      expect(words, said).toContain(said);
    }
    expect(card).not.toMatch(/truncate/u);
    expect(words).toContain('موظف تجريبي 01');
    expect(words).toContain(t('operations.crewPlan.picker.choose.specialist'));
    // Its shift and what it is short of are words, not an icon with a tip.
    expect(words).toContain(t('atm.crew.shift.morning'));
    expect(words).toContain(t('operations.crewPlan.short.specialists1'));
    // A row nobody is on is short of nothing, as in the table.
    expect(board().split('<article')[2]).not.toContain('data-touch-missing');
  });

  it('every part of a card opens its own list, by a name that says the van', () => {
    const card = board().split('<article')[1] ?? '';
    for (const part of ['line', 'time', 'type']) {
      expect(card).toContain(`data-touch-open="${part}"`);
    }
    expect(count(card, 'data-touch-seat=')).toBe(3);
    expect(count(card, 'aria-haspopup="dialog"')).toBe(7);
    // The name a screen reader says holds what the button shows.
    expect(card).toContain(
      `aria-label="${t('atm.crew.touch.line')}: قطاع تجريبي، ${LONG_LINE} — ATM-T71"`,
    );
    expect(card).toContain(`aria-label="${t('atm.crew.columns.time')}: 07:30 — ATM-T71"`);
  });

  it('pins the branch and the day, and leads to the other page on the same branch', () => {
    const html = board();
    const head = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
    expect(head).toContain('data-crew-branch="true"');
    expect(head).toContain(`data-touch-day="${DAY}"`);
    expect(head).toContain(`href="/atm/standing-crew?branch=${BRANCH}"`);
    // The open page's tab is no link: it would open the board again without its day.
    expect(head).toMatch(/<span aria-current="page" data-touch-tab="board"/u);
    expect(head).not.toContain('href="/atm/crew-board');
  });

  it('keeps «تراجع», «متاح» and «حفظ» at the foot, and the row without a van', () => {
    const html = board();
    expect(html).toContain('data-crew-plan-undo="true"');
    // Two free of five: one is on leave, two are seated; the reserve counts with the leaders.
    expect(text(html.slice(html.indexOf('data-touch-bar')))).toContain(
      t('operations.crewPlan.pools.free', { count: 2 }),
    );
    expect(html).toContain('data-crew-plan-save="0"');
    expect(html).toContain('data-add-loose-row="true"');
  });

  it('says a day never saved shows the standing crew, and what was not carried', () => {
    const html = board({
      projection: {
        rows: [main],
        leftOff: [
          {
            vehicleId: V2,
            vehicleCode: 'ATM-T72',
            vanSlot: 'main',
            shift: 'morning',
            what: 'sectorId',
            code: 'NOT_ACTIVE',
            employeeId: null,
          },
        ],
      } as unknown as NonNullable<AtmCrewBoardDto['projection']>,
      vans: boardOf().vans.map((van) => ({ ...van, main: null })),
    });
    const words = text(html);
    expect(words).toContain(
      t('atm.crew.standing.markHint', { which: t('atm.standingCrew.ordinal.first') }),
    );
    expect(words).toContain(t('atm.crew.standing.why.sector'));
    expect(words).toContain(LONG_LINE);
    // Kept as shown: «حفظ» is live with nothing changed.
    const save = html.slice(html.lastIndexOf('<', html.indexOf('data-crew-plan-save')));
    expect(save.slice(0, save.indexOf('>'))).not.toContain('disabled=""');
  });

  it('«تحميل الطاقم الثابت» in words, over the cards — on the day, not on the standing crew itself (§24.2)', () => {
    const html = board();
    const at = html.indexOf('data-standing-load="true"');
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(html.indexOf('<article'));
    expect(text(html)).toContain(t('atm.crew.standing.load.act'));
    // A press for each of the two (§26), named whole for a screen reader.
    for (const one of ['first', 'second']) {
      const act = t('atm.crew.standing.load.one', { which: t(`atm.standingCrew.ordinal.${one}`) });
      expect(html).toMatch(
        new RegExp(`data-standing-load-ordinal="${one}"[^>]*aria-label="${act}"`, 'u'),
      );
    }
    expect(standing()).not.toContain('data-standing-load');
  });

  it('a reader without the grant sees the plan and no act', () => {
    const html = board({}, ['atmCrew.view']);
    expect(text(html)).toContain(t('atm.crew.viewOnly'));
    expect(text(html)).toContain(LONG_LINE);
    for (const act of [
      'data-touch-more',
      'data-crew-plan-save',
      'data-add-loose-row',
      'data-standing-load',
    ]) {
      expect(html, act).not.toContain(act);
    }
    expect(html.split('<article')[1]).not.toContain('<button');
  });

  it('a past day never saved is for reading only, and says so', () => {
    const html = board(
      { past: true, projection: { rows: [main], leftOff: [] } as never },
      PLANNER,
      '2020-01-15',
    );
    expect(text(html)).toContain(
      t('atm.crew.standing.markHintPast', { which: t('atm.standingCrew.ordinal.first') }),
    );
    expect(text(html)).toContain(t('operations.crewPlan.viewOnlyMark'));
  });

  it('a past day says the line it was planned under, whatever became of it since', () => {
    const sectors = LISTS.sectors.map((sector) => ({
      ...sector,
      lines: sector.lines.map((line) => ({ ...line, isActive: line.id !== LINE })),
    }));
    const stopped = t('atm.crew.sector.archived', { name: LONG_LINE });
    expect(text(board({ sectors }))).toContain(stopped);
    expect(text(board({ sectors, past: true }, PLANNER, '2020-01-15'))).not.toContain(stopped);
  });

  it('marks a direction that is none of its sector’s lines', () => {
    const vans = boardOf().vans.map((van) =>
      van.vehicleId === V1 ? { ...van, main: { ...main, direction: 'اتجاه مكتوب' } } : van,
    );
    expect(text(board({ vans }))).toContain(t('atm.crew.line.notALine', { name: 'اتجاه مكتوب' }));
  });

  it('asks for no line on a sector that has none', () => {
    const none = { ...LISTS.sectors[0], id: 'c7000000000000000000a009', lines: [] };
    const vans = boardOf().vans.map((van) =>
      van.vehicleId === V1
        ? {
            ...van,
            main: { ...main, sectorId: none.id, direction: null, specialist2EmployeeId: S2 },
          }
        : van,
    );
    const card =
      board({ vans, sectors: [...LISTS.sectors, none as AtmCrewSectorDto] }).split('<article')[1] ??
      '';
    expect(card).not.toContain('data-touch-missing');
    expect(text(card)).toContain(t('operations.crewPlan.direction.empty'));
  });

  it('counts nobody, and says nobody is missing, before the board has answered', () => {
    cache = [];
    const html = at('/atm/crew-board?date=2099-02-01', <AtmCrewBoardPage />, PLANNER, 'ar');
    expect(text(html)).toContain(t('operations.crewPlan.pools.free', { count: '…' }));
    expect(text(html)).not.toContain(t('atm.crew.pools.emptyLeaders'));
  });

  it('names a stopped type on its chip, as the table marks it', () => {
    const shiftTypes = LISTS.shiftTypes.map((type) => ({ ...type, isActive: false }));
    const html = board({ shiftTypes });
    const chips = html.slice(html.indexOf('data-type-counts'), html.indexOf('data-touch-side'));
    expect(text(chips.split('<article')[0] ?? '')).toContain(
      t('atm.crew.sector.archived', { name: 'نوع تجريبي' }),
    );
  });

  it('a past day is its record, with the way back to today', () => {
    const html = board({ past: true }, PLANNER, '2020-01-15');
    expect(html).toContain('data-crew-record="2020-01-15"');
    expect(html).toContain('data-crew-record-today="true"');
    expect(html).not.toContain('data-crew-plan-save');
  });

  it('speaks the reader’s language and digits', () => {
    expect(text(board({}, PLANNER, DAY, 'en'))).toContain('Test branch');
    withReaderDigits('arab', () => {
      expect(text(board())).toContain('١٥');
    });
  });
});

describe('the standing crew as cards', () => {
  it('has no day and no row without a van, and spells the workshop on the van’s card', () => {
    const html = standing();
    expect(html).toContain('data-atm-crew-touch="standing"');
    expect(text(html)).toContain(t('atm.standingCrew.rule.first'));
    // Its two crews stand pinned where the board has its day (§26).
    const head = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
    expect(head).toMatch(/aria-selected="true" data-standing-tab="first"/u);
    expect(head).toMatch(/aria-selected="false" data-standing-tab="second"/u);
    expect(html).not.toContain('data-touch-day=');
    expect(html).not.toContain('data-add-loose-row');
    expect(text(html.split('<article')[1] ?? '')).toContain(t('atm.standingCrew.workshopToday'));
  });
});

describe('the lists a card opens', () => {
  it('a full slot offers to take its person off, then who may take the place', () => {
    board();
    const html = sheet({ kind: 'seat', key: KEY, slot: 'captain' });
    expect(html).toContain(`data-touch-take-off="${L1}"`);
    expect(html).not.toContain(`data-touch-person="${L1}"`);
    // Free: the specialist nobody seated and the reserve, last; seated here: the other specialist.
    const free = html.slice(
      html.indexOf('data-touch-section="free"'),
      html.indexOf('data-touch-section="seated"'),
    );
    expect(free).toContain(`data-touch-person="${S2}"`);
    expect(free).toContain(`data-touch-person="${R1}"`);
    expect(free.indexOf(S2)).toBeLessThan(free.indexOf(R1));
    expect(html.indexOf(`data-touch-person="${S1}"`)).toBeGreaterThan(
      html.indexOf('data-touch-section="seated"'),
    );
    // On leave: listed, and not to be picked.
    expect(html).toMatch(new RegExp(`data-touch-person="${L2}"[^>]*disabled`, 'u'));
  });

  // §27 — «اسم الشهرة»: drawn after the code, so whoever a search found by it is known by it.
  it('a person called by a nickname shows it beside the code; nobody else shows anything', () => {
    board({
      people: PEOPLE.map((one) => (one.employeeId === S2 ? { ...one, nickname: 'أبو علي' } : one)),
    });
    const html = sheet({ kind: 'seat', key: KEY, slot: 'captain' });
    const at = html.indexOf(`data-touch-person="${S2}"`);
    const own = html.slice(at, html.indexOf('</button>', at));
    expect(own.replace(/<[^>]+>/gu, '')).toContain(`${S2.slice(-4)} · أبو علي`);
    expect(html.match(/أبو علي/gu)).toHaveLength(1);
  });

  it('a specialist’s slot never offers a leader or a reserve (B2, §21)', () => {
    board();
    const html = sheet({ kind: 'seat', key: KEY, slot: 'specialist2' });
    expect(html).toContain(`data-touch-person="${S2}"`);
    for (const id of [L1, L2, R1]) expect(html, id).not.toContain(id);
  });

  it('the lines stand under their sector, the row’s own marked, and the sector alone can be had', () => {
    board();
    const html = sheet({ kind: 'line', key: KEY });
    expect(html).toMatch(new RegExp(`aria-pressed="true" data-touch-line-option="${LINE}"`, 'u'));
    expect(html).toContain(`data-touch-sector="${SECTOR}"`);
    expect(html).toContain('data-touch-line-clear');
    // A branch with lines types no direction by hand (CL-6)…
    expect(html).not.toContain('data-touch-directions');
    // …one without offers its areas.
    board({ sectors: [] });
    expect(sheet({ kind: 'line', key: `van:${V2}` })).toContain('data-touch-direction="area"');
  });

  it('a van’s shift sheet offers all three; with its evening row there, «صباحي» alone is open (2026-12-23)', () => {
    board();
    const shiftsOf = (key: string): [string, boolean][] =>
      [
        ...sheet({ kind: 'shift', key }).matchAll(
          /<button[^>]*data-touch-shift-option="(\w+)"[^>]*>/gu,
        ),
      ].map(([tag, shift]) => [shift ?? '', tag.includes('disabled=""')]);
    expect(shiftsOf(KEY)).toEqual([
      ['morning', false],
      ['evening', false],
      ['both', false],
    ]);
    const night = saved('r7000000000000000000a011', { shift: 'evening' });
    board({ vans: boardOf().vans.map((van) => ({ ...van, evening: night })) });
    expect(shiftsOf(KEY)).toEqual([
      ['morning', false],
      ['evening', true],
      ['both', true],
    ]);
    expect(sheet({ kind: 'shift', key: KEY })).toContain(t('atm.crew.shift.eveningExists'));
  });

  it('a van planned «مسائي» only: one card, its ⋮ adding the morning shift', () => {
    const night = saved('r7000000000000000000a011', { shift: 'evening' });
    const vans = boardOf().vans.map((van) =>
      van.vehicleId === V1 ? { ...van, main: null, evening: night } : van,
    );
    const html = board({ vans });
    expect(html).not.toContain(`data-plan-row="${KEY}"`);
    expect(html).toContain(`data-plan-row="${KEY}:evening"`);
    const menu = sheet({ kind: 'menu', key: `${KEY}:evening` });
    expect(menu).toContain('data-touch-act="morning"');
    expect(menu).toContain(t('atm.crew.touch.addMorning'));
    expect(menu).toContain('data-touch-act="shift"');
  });

  it('⋮ holds the table’s row buttons: the swap, the evening row, the shift, the colour, the bin', () => {
    board();
    const html = sheet({ kind: 'menu', key: KEY });
    for (const act of ['swap', 'evening', 'shift', 'colour', 'discard']) {
      expect(html, act).toContain(`data-touch-act="${act}"`);
    }
    expect(sheet({ kind: 'swap', key: KEY })).toContain(`data-touch-swap-with="van:${V2}"`);
    expect(sheet({ kind: 'colour', key: KEY })).toMatch(
      /aria-pressed="true"[^>]*data-touch-colour="teal"/u,
    );
    expect(sheet({ kind: 'time', key: KEY })).toMatch(
      /aria-pressed="true" data-touch-time="07:30"/u,
    );
    expect(sheet({ kind: 'type', key: KEY })).toMatch(
      new RegExp(`aria-pressed="true" data-touch-type="${TYPE}"`, 'u'),
    );
  });

  it('a row without a van is told of the vans nothing names', () => {
    board({
      unidentifiedVehicles: 3,
      vehiclelessRows: [saved('r7000000000000000000a009', { vehicleId: null })],
    });
    const key = model?.rows.find((row) => row.vehicleId === null)?.key ?? '';
    expect(text(sheet({ kind: 'van', key }))).toContain(
      t('operations.crewPlan.vehicles.unidentified', { count: 3 }),
    );
  });

  it('a reader without the grant reads the people as a list, not as choices all closed', () => {
    board({}, ['atmCrew.view']);
    const html = sheet({ kind: 'people' });
    expect(html).toContain(`<div data-touch-person="${S2}"`);
    expect(html).not.toContain('disabled=""');
  });

  it('nothing opens for a row that went', () => {
    board();
    expect(sheet({ kind: 'line', key: 'van:gone' })).toBe('');
  });
});

// The suite cannot press a button: the two acts the cards add to the table are read in the body, and
// their rules run in `lib/atm-crew-touch.spec.ts`.
describe('what a pick does', () => {
  const body = readFileSync(
    fileURLToPath(new URL('./components/crew/AtmCrewPlanBody.tsx', import.meta.url)),
    'utf8',
  );

  it('is judged with the full seat empty: the drop’s rule refuses a full one (DA-5)', () => {
    expect(body).toMatch(
      /const decision = decide\(\s*\{ kind: 'slot', key, slot \},\s*employeeId,\s*from,\s*withoutSeated\(rows, key, slot\),\s*\);/u,
    );
    expect(body).toContain('seatAtm(current, key, slot, employeeId, from)');
  });

  it('the one-press swap says what a rule kept, in one sentence each', () => {
    board({
      people: PEOPLE.map((one) =>
        one.employeeId === L1
          ? { ...one, availability: 'absent' as AtmCrewPersonDto['availability'] }
          : one,
      ),
    });
    const warning = vi.spyOn(toast, 'warning').mockReturnValue('');
    vi.spyOn(toast, 'success').mockReturnValue('');
    model?.swap(KEY, `van:${V2}`, 'crew');
    expect(warning).toHaveBeenCalledWith(
      t('operations.crewPlan.swap.kept'),
      expect.stringContaining('موظف تجريبي 01'),
    );
    vi.restoreAllMocks();
  });
});

describe('its words', () => {
  it.each(['ar', 'en'] as const)('every key the cards ask for is said in %s', (locale) => {
    const files = ['AtmCrewTouch', 'AtmCrewTouchCard', 'AtmCrewTouchSheets', 'AtmCrewTouchDay'].map(
      (name) =>
        readFileSync(
          fileURLToPath(new URL(`./components/crew/${name}.tsx`, import.meta.url)),
          'utf8',
        ),
    );
    const keys = files.flatMap((source) => source.match(/'atm\.crew\.touch\.[\w.]+'/gu) ?? []);
    expect(keys.length).toBeGreaterThan(20);
    for (const key of [
      ...keys.map((quoted) => quoted.slice(1, -1)),
      'atm.crew.touch.tab.board',
      'atm.crew.touch.tab.standing',
    ]) {
      expect(translate(locale, key), key).not.toBe(key);
    }
  });
});
