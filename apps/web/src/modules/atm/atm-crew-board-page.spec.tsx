// «لوحة تشغيلة الصراف الآلي» — the page (docs/12-planning/atm-crew-board.md §10.3, §10.8–§10.12,
// §12.7). The suite runs in node with no DOM, as the module's other page specs (`control-page.spec.tsx`):
// the page is read as source — what it imports, declares and passes — and server-rendered on a seeded
// cache — what it draws. Every id, code, plate and name below is invented.
//
// §22 S14.4: the board's body is `AtmCrewPlanBody` (SC-26), the page keeps the day. A source
// assertion reads the file that holds its text — `BODY` for the moved code, `PAGE` for the day's — and
// a negative one reads both. The rendered cases render the page, the body inside.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type {
  AtmCrewBoardDto,
  AtmCrewContextDto,
  AtmCrewPersonDto,
  AtmCrewRowDto,
  Locale,
  MeDto,
  OperationsShiftTypeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../../platform/localization/i18n';
import { ROW_BAR, rowTint } from '../operations/components/shift-type-look';
import { cairoToday } from '../operations/lib/shipment-history';
import { formatNumber } from '../../shared/lib/format';
import { AtmCrewBoardPage } from './pages/AtmCrewBoardPage';
import { atmCrewBoardKey, atmCrewContextKey } from './api/crew-queries';
import { withReaderDigits } from '../../shared/lib/reader-digits-fixture';

const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const PAGE = read('./pages/AtmCrewBoardPage.tsx');
const BODY = read('./components/crew/AtmCrewPlanBody.tsx');
const API = read('./api/crew-api.ts');

const t = (key: string, params?: Record<string, string | number>, locale: Locale = 'ar'): string =>
  translate(locale, key, params);
/** What a slice of markup reads as: its tags gone, the quotes read back, the spaces one. */
const text = (html: string): string =>
  html
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&quot;/gu, '"')
    .replace(/&#x27;/gu, "'")
    .replace(/\s+/gu, ' ');

const BRANCH = 'b5000000000000000000a001';
const OTHER = 'b5000000000000000000a002';
const V1 = 'v5000000000000000000a001';
const V2 = 'v5000000000000000000a002';
const L1 = 'e5000000000000000000a001';
const S1 = 'e5000000000000000000a011';
const DAY = '2099-01-15';
const TYPE = 't5000000000000000000a001';

const saved = (id: string, over: Partial<AtmCrewRowDto> = {}): AtmCrewRowDto => ({
  id,
  vehicleId: null,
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

const shiftType = (
  id: string,
  colour: OperationsShiftTypeDto['colour'],
): OperationsShiftTypeDto => ({
  id,
  name: 'نوع تجريبي',
  nameEn: null,
  colour,
  sortOrder: 0,
  isActive: true,
  version: 0,
  createdAt: '2099-01-01T00:00:00.000Z',
  updatedAt: '2099-01-01T00:00:00.000Z',
});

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

const boardOf = (over: Partial<AtmCrewBoardDto> = {}): AtmCrewBoardDto => ({
  date: DAY,
  today: `${cairoToday()}T00:00:00.000Z`,
  past: false,
  branch: { id: BRANCH, name: { ar: 'فرع تجريبي', en: 'Test branch' } },
  canPlan: true,
  version: 2,
  filedAs: [BRANCH],
  vans: [
    {
      vehicleId: V1,
      vehicleCode: 'ATM-T51',
      uncoded: null,
      onRoster: true,
      drivers: [],
      isAtmVan: true,
      main: null,
      evening: null,
    },
    {
      vehicleId: V2,
      vehicleCode: 'ATM-T52',
      uncoded: null,
      onRoster: true,
      drivers: [],
      isAtmVan: true,
      main: saved('r5000000000000000000a002', { vehicleId: V2, leaderEmployeeId: L1 }),
      evening: saved('r5000000000000000000a012', {
        vehicleId: V2,
        shift: 'evening',
        specialist1EmployeeId: S1,
      }),
    },
  ],
  vehiclelessRows: [],
  freeVans: [],
  workshopVehicleIds: [],
  unidentifiedVehicles: 0,
  people: [person(L1, { role: 'leader' }), person(S1)],
  peopleSource: 'configured',
  notInCrew: 0,
  sectors: [],
  directions: ['منطقة تجريبية'],
  shiftTypes: [],
  projection: null,
  release: { time: null, dayBefore: true, dueAt: null, releasedAt: null },
  ...over,
});

const ONE_BRANCH: AtmCrewContextDto = {
  branches: [{ id: BRANCH, name: { ar: 'فرع تجريبي', en: 'Test branch' }, canPlan: true }],
  defaultBranchId: BRANCH,
};

const me = (permissions: readonly string[]): MeDto =>
  ({
    id: 'u-1',
    permissions: Object.fromEntries(permissions.map((key) => [key, 'organization'])),
  }) as unknown as MeDto;
const PLANNER = ['atmCrew.view', 'atmCrew.plan', 'atmSettings.manage'];

const render = (
  options: {
    board?: Partial<AtmCrewBoardDto>;
    /** The branch whose board is answered (the page asks only the branch it opens on). */
    boardBranch?: string;
    context?: AtmCrewContextDto;
    permissions?: readonly string[];
    locale?: Locale;
  } = {},
): string => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  qc.setQueryData(atmCrewContextKey(), options.context ?? ONE_BRANCH);
  qc.setQueryData(atmCrewBoardKey(DAY, options.boardBranch ?? BRANCH), boardOf(options.board));
  const locale = options.locale ?? 'ar';
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: me(options.permissions ?? PLANNER), status: 'signedIn' as const },
      ui: { theme: 'dark' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/atm/crew-board?date=${DAY}`]}>
          <Routes>
            <Route path="/atm/crew-board" element={<AtmCrewBoardPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** An element's opening tag, by an attribute it carries. */
const tagOf = (html: string, mark: string): string => {
  const at = html.indexOf(mark);
  expect(at, mark).toBeGreaterThan(-1);
  return html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
};

/** A whole element, its children too, by an attribute its opening tag carries. */
const elementOf = (html: string, mark: string): string => {
  const at = html.indexOf(mark);
  expect(at, mark).toBeGreaterThan(-1);
  const start = html.lastIndexOf('<', at);
  const tags = /<(\/?)[a-zA-Z][^>]*?(\/?)>/gu;
  tags.lastIndex = start;
  let depth = 0;
  for (let tag = tags.exec(html); tag !== null; tag = tags.exec(html)) {
    if (tag[2] === '/') continue;
    depth += tag[1] === '/' ? -1 : 1;
    if (depth === 0) return html.slice(start, tags.lastIndex);
  }
  throw new Error(`${mark}: not closed`);
};

describe('assembled from the CIT board’s pieces (D12 option (b), §10.3)', () => {
  it('imports the shared pieces and defines none of them', () => {
    // The body (one folder deeper): the table's, the pools' and the acts' pieces.
    const bodyPieces = [
      'CrewPlanPool',
      'CrewPlanSlot',
      'CrewSlotPicker',
      'CrewVehiclePicker',
      'CrewSwapDialog',
      'CrewVehicleHoverCode',
      'DirectionPicker',
      'TimePicker',
      'ShiftTypePicker',
      'RowColourPicker',
      'VanPicker',
      'CrewPlanHand',
      'ViewOnlyMark',
    ];
    for (const piece of bodyPieces) {
      expect(BODY, piece).toMatch(
        new RegExp(`\\b${piece}\\b[^\\n]*\\n?[^]*from '\\.\\./\\.\\./\\.\\./operations/`),
      );
    }
    for (const lib of ['crew-drag', 'crew-undo', 'crew-plan-filter']) {
      expect(BODY).toContain(`from '../../../operations/lib/${lib}'`);
    }
    // The page: the day's record.
    expect(PAGE).toMatch(/\bRecordMark\b[^\n]*\n?[^]*from '\.\.\/\.\.\/operations\//u);
    for (const lib of ['crew-record', 'crew-branch']) {
      expect(PAGE).toContain(`from '../../operations/lib/${lib}'`);
    }
    for (const piece of [...bodyPieces, 'RecordMark']) {
      for (const source of [PAGE, BODY]) {
        expect(source, piece).not.toMatch(new RegExp(`const ${piece}\\b`));
      }
    }
  });

  it('passes the opt-in props: the pools’ search only, one a slot, its own list, its own swap model', () => {
    expect(PAGE).toContain('<CrewPlanScopeProvider value="atm">');
    expect(BODY).toContain('flagFilters={false}');
    expect(BODY).toContain('capacity={1}');
    expect(BODY).toMatch(
      /offer=\{\{\s*list: \(search\) => atmSlotPickList\(crew, rows, picker, search, roleOf\),\s*roles: atmSlotRoles\(picker\.slot\),/u,
    );
    // The board's own sectors say what crosses (`atmSwapModel`): a stopped «القطاع» or line stays on
    // its row — the save refuses one newly given — unless the receiving row's saved row holds it.
    expect(BODY).toContain('model={swapModel}');
    expect(BODY).toContain('useMemo(() => atmSwapModel(sectors), [sectors])');
    expect(BODY).toMatch(
      /pairFieldMayGo\(\s*sectors,\s*field,\s*from as AtmPlanRow,\s*serverRows\.find\(\(row\) => row\.key === toKey\),/u,
    );
    expect(BODY).toContain('replaySwap(a, b, steps, swapRules, swapModel)');
    expect(BODY).toContain('swapChanged({ a, b }, after, swapModel)');
  });

  it('declares what it remembers, in the page itself (§10.1 step 3)', () => {
    expect(PAGE).toContain("const REMEMBERED_FILTERS = ['branch'] as const;");
    expect(PAGE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('sends the branch with every read and the save', () => {
    expect(PAGE).toContain('useAtmCrewBoard(date, branch)');
    expect(API).toContain('buildQuery({ date: date ?? undefined, branchId })');
    expect(PAGE).toContain('toAtmPlan(day, branch, board.data.version, board.data.filedAs, draft)');
    // The web's pre-save check is the plan schema's own function (§8.1), over the rows sent.
    expect(BODY).toContain('const sent = atmSentRows(rows)');
    expect(BODY).toContain('atmCrewPlanIssues(sent.rows)');
  });

  // §22 S14.4 (SC-26) — one body, the day around it.
  it('the page passes the day’s facts to the body, which holds the draft, its guard and the van-less rows', () => {
    expect(PAGE).toContain('frozen={isRecord}');
    expect(PAGE).toContain('vanless={{ freeVans:');
    for (const held of ['useUnsavedGuard', 'applyRows', 'giveVan']) {
      expect(PAGE, held).not.toContain(held);
      expect(BODY, held).toContain(held);
    }
  });

  it('carries none of the acts of §1.4', () => {
    for (const absent of [
      'TypeColoursCard',
      'useOperationsStandingCrew',
      'useDirectionAreaAdd',
      'data-standing-toggle',
      'data-type-colours-open',
      'CrewRosterNotice',
    ]) {
      for (const source of [PAGE, BODY]) expect(source, absent).not.toContain(absent);
    }
    const html = render();
    expect(html).not.toContain('data-standing-toggle');
    expect(html).not.toContain('data-type-colours-open');
  });
});

describe('the board as drawn', () => {
  // §18 — the owner, 2026-12-06: «شيل كلمة يوم التشغيلة دى». The day box draws no words on the bar;
  // the date keeps its name for a screen reader.
  it('the day box draws no «يوم التشغيلة», in both languages; the date keeps its name', () => {
    expect(PAGE.replace(/\s+/gu, ' ')).toContain(
      '<DayBox label={t(\'operations.crewPlan.day\')} value={day} min="" onChange={setDay} hideLabel />',
    );
    for (const locale of ['ar', 'en'] as const) {
      const html = render({ locale });
      const bar = html.slice(html.indexOf('data-crew-plan-bar="true"'));
      const words = t('operations.crewPlan.day', undefined, locale);
      expect(tagOf(bar, 'data-distribution-day="true"')).toContain(`aria-label="${words}"`);
      const shown = bar
        .slice(0, bar.indexOf('<table'))
        .replace(/<[^>]+>/gu, ' ')
        .replace(/\s+/gu, ' ');
      expect(shown).not.toContain(words);
    }
  });

  it('«الفرع» is the bar’s first control', () => {
    const html = render();
    const bar = html.slice(html.indexOf('data-crew-plan-bar="true"'));
    expect(bar.indexOf('data-crew-branch="true"')).toBeGreaterThan(-1);
    expect(bar.indexOf('data-crew-branch="true"')).toBeLessThan(
      bar.indexOf('data-distribution-day="true"'),
    );
  });

  it('has D11’s columns in order, and no notes anywhere (A2)', () => {
    const html = render();
    const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
    const headers = [...head.matchAll(/<th\b[^>]*>([^]*?)<\/th>/gu)]
      .map((m) => (m[1] ?? '').replace(/<[^>]+>/gu, '').trim())
      .filter((word) => word !== '');
    expect(headers).toEqual([
      'السيارة',
      'القائد',
      'أخصائي 1',
      'أخصائي 2',
      'القطاع',
      'الاتجاه',
      'التوقيت',
      'النوع',
      'اللون',
    ]);
    expect(html).not.toContain(t('operations.crewPlan.columns.notes'));
    // No notes box, field or column: the page never reads or writes a row's `notes`.
    for (const source of [PAGE, BODY]) {
      expect(source).not.toMatch(/\.notes\b|\bnotes:|columns\.notes/u);
    }
  });

  it('marks each row’s shift; an evening row with no colour picked is plain — no night tone (2026-12-08)', () => {
    const html = render();
    expect(tagOf(html, `data-plan-row="van:${V1}"`)).toContain('data-row-shift="morning"');
    const evening = tagOf(html, `data-plan-row="van:${V2}:evening"`)
      .replaceAll('&amp;', '&')
      .replaceAll('&gt;', '>');
    expect(evening).toContain('data-row-shift="evening"');
    expect(evening).not.toContain('repeating-linear-gradient');
    expect(evening).not.toContain('data-row-colour=');
    for (const part of ROW_BAR.split(' ')) expect(evening).not.toContain(part);
    for (const source of [PAGE, BODY]) expect(source).not.toContain('EVENING_ROW');
  });

  it('puts «+» right after the bin, its label naming the van — only on a «صباحي» row with no evening row', () => {
    const html = render();
    const row = html.slice(html.indexOf(`data-plan-row="van:${V1}"`));
    const actions = row.slice(row.indexOf('data-row-actions-line="true"'));
    const bin = actions.indexOf(`data-row-discard="van:${V1}"`);
    const plus = actions.indexOf(`data-row-add-evening="van:${V1}"`);
    expect(bin).toBeGreaterThan(-1);
    expect(plus).toBeGreaterThan(bin);
    expect(tagOf(html, `data-row-add-evening="van:${V1}"`)).toContain(
      `aria-label="${t('atm.crew.row.addEvening', { van: 'ATM-T51' })}"`,
    );
    expect(html).not.toContain(`data-row-add-evening="van:${V2}"`);
  });

  // The owner, 2026-12-23: «لما اجدد العربيه بيجيب توقيتتين بس ف انا عاوز اجيب ال3 توقيتات عادى».
  it('a van planned «مسائي» only is that row alone: its chip a button, «+» adding the «صباحي» row, its marks on it', () => {
    const night = saved('r5000000000000000000a022', { vehicleId: V1, shift: 'evening' });
    const vans = boardOf().vans.map((one) =>
      one.vehicleId === V1 ? { ...one, onRoster: false, evening: night } : one,
    );
    const html = render({ board: { vans } });
    const key = `van:${V1}:evening`;
    expect(html).not.toContain(`data-plan-row="van:${V1}"`);
    expect(tagOf(html, `data-plan-row="${key}"`)).not.toContain('data-van-pair');
    const row = html.slice(html.indexOf(`data-plan-row="${key}"`));
    const cell = row.slice(row.indexOf('<td'), row.indexOf('</td>'));
    expect(tagOf(cell, 'data-row-shift-chip="evening"')).toMatch(/^<button\b/u);
    expect(cell).toContain('data-off-roster="true"');
    expect(tagOf(html, `data-row-add-morning="${key}"`)).toContain(
      `aria-label="${t('atm.crew.row.addMorning', { van: 'ATM-T51' })}"`,
    );
    // V2's evening row, under its main row: held, no «+».
    const tied = html.slice(html.indexOf(`data-plan-row="van:${V2}:evening"`));
    expect(tagOf(tied, 'data-row-shift-chip="evening"')).toMatch(/^<span\b/u);
    expect(html).not.toContain(`data-row-add-morning="van:${V2}:evening"`);
  });

  // Rev 5 — the owner, 2026-12-08: «العربيه تكون اكنها كارد على بعضه» and «لما بتكون صف من غير عربيه
  // مبيكونش فيه + لا خليه عادى يبقى فيه ولما احط العربيه تتحطلهم فيهم الاتنين».
  it('draws a van’s two rows as one card: the van once, on its top half; no line between the halves', () => {
    const html = render();
    expect(tagOf(html, `data-plan-row="van:${V2}"`)).toContain('data-van-pair="top"');
    expect(tagOf(html, `data-plan-row="van:${V2}:evening"`)).toContain('data-van-pair="bottom"');
    expect(tagOf(html, `data-plan-row="van:${V1}"`)).not.toContain('data-van-pair');
    const rowCell = (key: string): string => {
      const row = html.slice(html.indexOf(`data-plan-row="${key}"`));
      return row.slice(row.indexOf('<td'), row.indexOf('</td>'));
    };
    const topCell = rowCell(`van:${V2}`);
    const bottomCell = rowCell(`van:${V2}:evening`);
    expect(topCell).toContain('data-van-card="top"');
    expect(bottomCell).toContain('data-van-card="bottom"');
    // The van's code is drawn on the top half; the bottom half says it to a screen reader only
    // (and in its acts' labels), and keeps its own ☾ chip and «⇄».
    const drawnCodes = (cell: string): number => cell.split('>ATM-T52</span>').length - 1;
    expect(drawnCodes(topCell)).toBe(1);
    expect(topCell).not.toContain('<span class="sr-only">ATM-T52</span>');
    expect(drawnCodes(bottomCell)).toBe(1);
    expect(bottomCell).toContain('<span class="sr-only">ATM-T52</span>');
    expect(bottomCell).toContain('data-row-shift-chip="evening"');
    expect(bottomCell).toContain(`data-row-swap="van:${V2}:evening"`);
    expect(rowCell(`van:${V1}`)).not.toContain('data-van-card');
    expect(BODY).toContain(
      "'[&_tr[data-van-pair=bottom]>td:first-child]:[border-top-style:hidden]'",
    );
  });

  it('«+» on a «صباحي» row without a van; a saved pair comes back as one card, its van picked once', () => {
    const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
    const MORNING = 'r5000000000000000000a031';
    const OTHER = 'r5000000000000000000a032';
    const EVENING = 'r5000000000000000000a033';
    const html = render({
      board: {
        vehiclelessRows: [
          saved(MORNING, { pairToken: TOKEN }),
          saved(OTHER, { leaderEmployeeId: L1 }),
          saved(EVENING, { shift: 'evening', pairToken: TOKEN }),
        ],
      },
    });
    // Drawn as one: the pair's «مسائي» row directly under its «صباحي» row.
    const order = [MORNING, OTHER, EVENING]
      .map((id) => [id, html.indexOf(`data-plan-row="loose:${id}"`)] as const)
      .sort((a, b) => a[1] - b[1])
      .map(([id]) => id);
    expect(order).toEqual([MORNING, EVENING, OTHER]);
    expect(tagOf(html, `data-plan-row="loose:${MORNING}"`)).toContain('data-van-pair="top"');
    expect(tagOf(html, `data-plan-row="loose:${EVENING}"`)).toContain('data-van-pair="bottom"');
    // Each row's own markup, from its <tr> to the next row's.
    const rowHtml = (id: string): string => {
      const at = html.indexOf(`data-plan-row="loose:${id}"`);
      const next = html.indexOf('data-plan-row=', at + 1);
      return html.slice(at, next === -1 ? undefined : next);
    };
    // The card's frame over the two «السيارة» cells, its top half on the «صباحي» row.
    expect(rowHtml(MORNING)).toContain('data-van-card="top"');
    expect(rowHtml(EVENING)).toContain('data-van-card="bottom"');
    expect(rowHtml(OTHER)).not.toContain('data-van-card=');
    // «+» on the row with no pair; none on the pair's rows.
    expect(html).toContain(`data-row-add-evening="loose:${OTHER}"`);
    expect(html).not.toContain(`data-row-add-evening="loose:${MORNING}"`);
    expect(html).not.toContain(`data-row-add-evening="loose:${EVENING}"`);
    // One «بدون سيارة» for the card, on its top half — the van picked there goes to both rows.
    expect(html).toContain(`data-van-picker="loose:${MORNING}"`);
    expect(html).not.toContain(`data-van-picker="loose:${EVENING}"`);
    // The pair's «مسائي» chip is said, not switched; the bin on its «صباحي» row takes both.
    expect(tagOf(rowHtml(EVENING), 'data-row-shift-chip="evening"')).not.toContain(
      'data-cell-control',
    );
    expect(tagOf(html, `data-row-discard="loose:${MORNING}"`)).toContain(
      `title="${t('atm.crew.row.removeBoth')}"`,
    );
    expect(tagOf(html, `data-row-discard="loose:${EVENING}"`)).toContain(
      `title="${t('atm.crew.row.removeEvening')}"`,
    );
  });

  // Revision 6 (2026-12-14, «مش عاوز الاسكرول اللى تحت دا»): the ⚠ beside the code stack added 20px to
  // the van's column whenever a row held part of its crew — normal while planning — and the table ran
  // past its frame beside the narrow menu. After its review a van's card has it beside the code, on a
  // line that wraps (on the second line it made the row a line taller). Where nothing short stands
  // first it stays on the second line: an evening half (no code; two lines fit its box), a van-less
  // row (its «بدون سيارة» fills the first line).
  it('a row short of crew: the ⚠ beside a van’s code; on the second line of an evening half and of a van-less row (revision 6)', () => {
    const LOOSE = 'r5000000000000000000a041';
    const MORNING = 'r5000000000000000000a051';
    const EVENING = 'r5000000000000000000a052';
    const TOKEN = 'p5000000000000000000a051';
    const html = render({
      board: {
        vehiclelessRows: [
          saved(LOOSE, { leaderEmployeeId: L1 }),
          saved(MORNING, { pairToken: TOKEN, leaderEmployeeId: L1 }),
          saved(EVENING, { shift: 'evening', pairToken: TOKEN, specialist1EmployeeId: S1 }),
        ],
      },
    });
    const cellOf = (key: string): string => {
      const row = html.slice(html.indexOf(`data-plan-row="${key}"`));
      return row.slice(row.indexOf('<td'), row.indexOf('</td>'));
    };
    const onSecondLine = (key: string): boolean =>
      elementOf(cellOf(key), 'data-van-second-line="true"').includes('data-crew-short');
    // V2's main row holds its leader only, its evening row one specialist; the van-less rows too.
    const keys = [
      `van:${V2}`,
      `van:${V2}:evening`,
      `loose:${LOOSE}`,
      `loose:${MORNING}`,
      `loose:${EVENING}`,
    ];
    for (const key of keys) {
      const cell = cellOf(key);
      expect(cell.split('data-crew-short="true"'), key).toHaveLength(2);
      expect(tagOf(cell, 'data-crew-short')).toMatch(/^<span role="img" data-crew-short="true"/u);
      // Never beside the code stack, as before revision 6.
      expect(elementOf(cell, 'data-van-code-stack="true"'), key).toContain('data-crew-short');
    }
    // The van's top half: beside the code, on its first line.
    const first = elementOf(cellOf(`van:${V2}`), 'data-van-first-line="true"');
    expect(first).toContain('data-crew-short="true"');
    expect(text(first)).toContain('ATM-T52');
    expect(onSecondLine(`van:${V2}`)).toBe(false);
    // Everywhere else: the second line.
    for (const key of [
      `van:${V2}:evening`,
      `loose:${LOOSE}`,
      `loose:${MORNING}`,
      `loose:${EVENING}`,
    ]) {
      expect(onSecondLine(key), key).toBe(true);
      expect(cellOf(key), key).not.toContain('data-van-first-line');
    }
    expect(cellOf(`van:${V1}`)).not.toContain('data-crew-short');
    // Its two tints stay (DA-16): on a row with a colour and on one without.
    expect(BODY).toContain('tinted ? ON_TINT.short.tinted : ON_TINT.short.plain');
  });

  it('the board says the workshop by its count chip, never by the standing page’s key (SC-20)', () => {
    const html = render({ board: { workshopVehicleIds: [V1] } });
    expect(html).toContain('data-workshop-count="1"');
    expect(html).not.toContain('data-workshop-legend');
    expect(html).not.toContain('data-van-workshop');
  });

  it('a colour picker on every row — the evening row’s too (2026-12-08)', () => {
    const html = render();
    expect(html).toContain(`data-colour-picker="van:${V2}"`);
    expect(html).toContain(`data-colour-picker="van:${V2}:evening"`);
  });

  it('a row is coloured only by the colour picked on it — any shift; never by its type (2026-12-08)', () => {
    const LOOSE = 'r5000000000000000000a020';
    const PICKED = 'r5000000000000000000a021';
    const html = render({
      board: {
        vehiclelessRows: [
          saved(LOOSE, { shift: 'evening', shiftTypeId: TYPE }),
          saved(PICKED, { shift: 'evening', shiftTypeId: TYPE, rowColour: 'sky' }),
        ],
        shiftTypes: [shiftType(TYPE, 'violet')],
      },
    });
    const trOf = (key: string) =>
      tagOf(html, `data-plan-row="loose:${key}"`).replaceAll('&amp;', '&').replaceAll('&gt;', '>');
    // Its type wears violet, nothing picked: the row is plain.
    const plain = trOf(LOOSE);
    expect(plain).toContain('data-row-shift="evening"');
    expect(plain).not.toContain('data-row-colour=');
    expect(plain).not.toContain('repeating-linear-gradient');
    // Sky picked on an evening row: the row is sky, marked as picked by hand.
    const picked = trOf(PICKED);
    expect(picked).toContain('data-row-colour="sky"');
    expect(picked).toContain('data-row-colour-source="row"');
    for (const part of rowTint('sky').split(' ')) expect(picked).toContain(part);
    // Both carry the picker; the shift stays a button of three choices (DA-7).
    expect(html).toContain(`data-colour-picker="loose:${LOOSE}"`);
    expect(html).toContain(`data-colour-picker="loose:${PICKED}"`);
    const row = html.slice(html.indexOf(`data-plan-row="loose:${LOOSE}"`));
    expect(row).not.toContain('data-evening-tone');
    expect(tagOf(row, 'data-row-shift-chip="evening"')).toContain('data-cell-control="shift"');
  });

  it('«+» only on a van the save takes for a new seat: never one no longer ATM, nor one off the roster in the workshop (DA-14)', () => {
    const V3 = 'v5000000000000000000a003';
    const V4 = 'v5000000000000000000a004';
    const offRoster = (vehicleId: string, code: string, isAtmVan: boolean) => ({
      vehicleId,
      vehicleCode: code,
      uncoded: null,
      onRoster: false,
      drivers: [],
      isAtmVan,
      main: saved(`r${vehicleId.slice(1)}`, { vehicleId, plannedTime: '07:00' }),
      evening: null,
    });
    const base = boardOf();
    const html = render({
      board: {
        vans: [...base.vans, offRoster(V3, 'ATM-T53', true), offRoster(V4, 'ATM-T54', false)],
        workshopVehicleIds: [V1, V3],
      },
    });
    // On the roster, the workshop does not refuse (the CIT rule).
    expect(html).toContain(`data-row-add-evening="van:${V1}"`);
    expect(html).not.toContain(`data-row-add-evening="van:${V3}"`);
    expect(html).not.toContain(`data-row-add-evening="van:${V4}"`);
    expect(BODY).toContain('addableShift(rows, row, workshopIds)');
  });
});

// §20 (docs/12-planning/atm-crew-board.md) — the owner, 2026-12-06: «الصراف الالى مش هيختار ادارات
// هيعلم على الناس بس اللى عنده ان يكون قائد او اخصائى». The pools hold only those whose role is
// recorded on «القادة والأخصائيون»; somebody with none is in neither (D7's specialist no longer fills
// them); with nobody of the branch recorded, the pools say so and link to «القادة والأخصائيون».
describe('§20 — the pools hold the recorded only', () => {
  const S2 = 'e5000000000000000000a012';
  /** One pool's markup, by its `data-plan-pool`. */
  const poolOf = (html: string, pool: 'captains' | 'specialists'): string => {
    const at = html.indexOf(`data-plan-pool="${pool}"`);
    expect(at, pool).toBeGreaterThan(-1);
    return html.slice(at, html.indexOf('</section>', at));
  };
  const nameOf = (employeeId: string): string => `موظف تجريبي ${employeeId.slice(-2)}`;

  it('somebody with no role recorded is in neither pool; the recorded are in theirs', () => {
    const html = render({
      board: {
        people: [
          person(L1, { role: 'leader' }),
          person(S1),
          person(S2, { role: 'specialist', roleRecorded: false }),
        ],
      },
    });
    expect(text(poolOf(html, 'captains'))).toContain(nameOf(L1));
    expect(text(poolOf(html, 'specialists'))).toContain(nameOf(S1));
    for (const pool of ['captains', 'specialists'] as const) {
      expect(text(poolOf(html, pool)), pool).not.toContain(nameOf(S2));
    }
    expect(html).not.toContain('data-atm-crew-pool-hint');
  });

  it('nobody of the branch recorded: each pool says so, linking to «القادة والأخصائيون»', () => {
    for (const locale of ['ar', 'en'] as const) {
      const html = render({
        locale,
        board: {
          people: [
            person(L1, { role: 'specialist', roleRecorded: false }),
            person(S1, { role: 'specialist', roleRecorded: false }),
          ],
        },
      });
      for (const pool of ['captains', 'specialists'] as const) {
        const markup = poolOf(html, pool);
        expect(text(markup), `${locale} ${pool}`).toContain(
          t('atm.crew.pools.noRoles', undefined, locale),
        );
        expect(markup).toContain(`href="/atm/crew-roles?branch=${BRANCH}"`);
        expect(text(markup)).toContain(t('atm.crew.pools.rolesLink', undefined, locale));
      }
    }
  });

  it('leaders recorded, no specialist: the specialists’ pool says where they are set', () => {
    const html = render({
      board: {
        people: [person(L1, { role: 'leader' }), person(S2, { roleRecorded: false })],
      },
    });
    expect(text(poolOf(html, 'specialists'))).toContain(t('atm.crew.pools.emptySpecialists'));
    expect(html).not.toContain('data-atm-crew-pool-hint');
  });
});

// Code review of §20, finding 3 (case 3): the save refuses somebody newly placed with no role
// recorded (`NO_ROLE`), so every way of seating him anew — the drop, a pick, «ضع هنا», «تبديل» —
// asks `roleRecorded`, and says the refusal in the save's own words.
describe('§20 — nobody with no role recorded is seated anew', () => {
  it('the drop, a pick and «ضع هنا» ask whether his role is recorded; the swap keeps him on his row', () => {
    expect(BODY).toContain('const recordedOf = (employeeId: string): boolean =>');
    expect(BODY).toContain('personById.get(employeeId)?.roleRecorded !== false');
    expect(BODY).toMatch(
      /atmResolveDrop\(\s*among,\s*target,\s*employeeId,\s*roleOf\(employeeId\),\s*awayOf\(memberOf\(employeeId\)\),\s*from,\s*recordedOf\(employeeId\),\s*ofCrew\(employeeId\),\s*\)/u,
    );
    expect(BODY).toContain('marked: recordedOf,');
  });

  it('says it in NO_ROLE’s words, not B2’s', () => {
    const say = BODY.slice(
      BODY.indexOf('const sayRefusal = ('),
      BODY.indexOf("// ── A slot's list (P3)"),
    );
    expect(say).toContain('refusedAsNoRole(decision.reason)');
    expect(say).toContain("t('atm.crew.refusal.person.NO_ROLE', vars)");
  });

  // Second review of §20's fixes, finding 2: §20.3 and the CHANGELOG said every gesture refuses
  // «in NO_ROLE's words». Only the toast of a drop, a pick or «ضع هنا» does; «تبديل» and the slot
  // under a drag say it in the shared words of §20.5 — what the documents say now.
  it('«تبديل» and the slot under a drag say it in the shared words; the toast alone in NO_ROLE’s', () => {
    expect(BODY.match(/'atm\.crew\.refusal\.person\.NO_ROLE'/gu)).toHaveLength(1);
    const swap = BODY.slice(BODY.indexOf('<CrewSwapDialog<AtmPlanRow>'));
    expect(swap.slice(0, swap.indexOf('/>\n'))).toContain('rules={swapRules}');
    expect(read('../operations/components/CrewSwapDialog.tsx')).toContain(
      't(`operations.crewPlan.swap.reason.${reason}`, { row: toRow })',
    );
    expect(BODY).toContain('overDecision={overDecision}');
    expect(read('../operations/components/CrewPlanSlot.tsx')).toContain(
      'refusedAsNoRole(overDecision.reason)',
    );
    // The review of §26 — no longer of the crew: every gesture asks it, each in words of its own.
    expect(BODY).toMatch(/recordedOf\(employeeId\),\s*ofCrew\(employeeId\),/u);
    expect(BODY).toMatch(/marked: recordedOf,\s*ofCrew,/u);
    expect(BODY).toContain("t('atm.crew.refusal.person.NOT_CREW', vars)");
    expect(t('operations.crewPlan.wrongSlot.over.notCrew')).toBe('ليس من طاقم هذا الفرع');
    expect(t('operations.crewPlan.swap.reason.noRole')).toBe(
      'لم يُحدَّد دوره بعد — لا يأخذ خانة جديدة حتى يُحدَّد',
    );
    expect(t('operations.crewPlan.wrongSlot.over.noRole')).toBe('لم يُحدَّد دوره بعد');
    expect(t('operations.crewPlan.swap.reason.noRole', undefined, 'en')).toBe(
      'no role set yet — takes no new slot until one is set',
    );
    expect(t('operations.crewPlan.wrongSlot.over.noRole', undefined, 'en')).toBe('No role set yet');
  });
});

describe('the notices of §10.8 item 4', () => {
  it('no ATM vans in the branch', () => {
    expect(render({ board: { vans: [] } })).toContain('data-atm-crew-notice="noVans"');
    expect(render()).not.toContain('data-atm-crew-notice="noVans"');
  });

  it('no ATM crew department at all — with the link to the ATM settings for their holder', () => {
    const html = render({ board: { peopleSource: 'none' } });
    expect(html).toContain('data-atm-crew-notice="rosterNone"');
    expect(html).toContain('data-atm-crew-settings-link="true"');
    expect(
      render({ board: { peopleSource: 'none' }, permissions: ['atmCrew.view'] }),
    ).not.toContain('data-atm-crew-settings-link');
  });

  it('departments ticked, nobody of this branch in them', () => {
    expect(render({ board: { people: [person(L1, { inCrew: false })] } })).toContain(
      'data-atm-crew-notice="emptyBranch"',
    );
    expect(render()).not.toContain('data-atm-crew-notice="emptyBranch"');
  });

  // §21 (RT-5): titles ticked, nobody of the branch holding one — its own notice.
  it('titles ticked, nobody of this branch holding one', () => {
    const html = render({
      board: { peopleSource: 'jobTitles', people: [person(L1, { inCrew: false })] },
    });
    expect(html).toContain('data-atm-crew-notice="emptyTitles"');
    expect(html).toContain(t('atm.crew.roster.emptyTitles'));
    expect(html).not.toContain('data-atm-crew-notice="emptyBranch"');
    expect(render({ board: { peopleSource: 'jobTitles' } })).not.toContain(
      'data-atm-crew-notice="emptyTitles"',
    );
  });

  // The review of §26: the setting is right and so are its people — the roles page says who is out.
  it('everybody of the branch «ليس ضمن التشغيلة»: said so, with the way to «القادة والأخصائيون», not to the settings', () => {
    for (const peopleSource of ['jobTitles', 'configured', 'byName'] as const) {
      const html = render({ board: { peopleSource, people: [], notInCrew: 2 } });
      expect(html, peopleSource).toContain('data-atm-crew-notice="allLeftOut"');
      expect(html).toContain(t('atm.crew.roster.allLeftOut'));
      expect(html).toContain(`href="/atm/crew-roles?branch=${BRANCH}"`);
      expect(html).not.toMatch(/data-atm-crew-notice="empty(?:Titles|Branch)"/u);
    }
    // Somebody of the crew is left: nothing to say.
    expect(render({ board: { notInCrew: 2 } })).not.toContain('data-atm-crew-notice');
  });

  it('none in reach — one line, and no table', () => {
    const none = render({ context: { branches: [], defaultBranchId: null } });
    expect(none).toContain(t('atm.crew.branchNone'));
    expect(none).not.toContain('data-crew-plan-grid');
  });
});

describe('several branches: the page opens with data at once (§19)', () => {
  const branches: AtmCrewContextDto['branches'] = [
    { id: BRANCH, name: { ar: 'فرع تجريبي', en: 'Test branch' }, canPlan: true },
    { id: OTHER, name: { ar: 'فرع تجريبي آخر', en: 'Other test branch' }, canPlan: true },
  ];
  /** «الفرع»: its tag, and its options as [value, selected]. */
  const branchSelect = (html: string) => {
    const at = html.indexOf('data-crew-branch="true"');
    const select = html.slice(html.lastIndexOf('<', at), html.indexOf('</select>', at));
    return {
      tag: tagOf(html, 'data-crew-branch="true"'),
      options: [...select.matchAll(/<option value="([^"]*)"( selected="")?/gu)].map((m) => [
        m[1],
        m[2] !== undefined,
      ]),
    };
  };

  it('opens on the context’s default — the caller’s branch — with its board drawn, no choice asked', () => {
    const html = render({ context: { branches, defaultBranchId: OTHER }, boardBranch: OTHER });
    expect(html).toContain('data-crew-plan-grid');
    expect(html).toContain('ATM-T52');
    expect(html).not.toContain('data-crew-branch-prompt');
    // «الفرع» stays, open, listing both in the server's order — the default chosen in it.
    const select = branchSelect(html);
    expect(select.tag).not.toContain(' disabled=""');
    expect(select.options).toEqual([
      [BRANCH, false],
      [OTHER, true],
    ]);
  });

  it('an answer that names no default: the first branch «الفرع» lists, never a choice', () => {
    const html = render({ context: { branches, defaultBranchId: null } });
    expect(html).toContain('data-crew-plan-grid');
    expect(html).not.toContain('data-crew-branch-prompt');
    expect(branchSelect(html).options).toEqual([
      [BRANCH, true],
      [OTHER, false],
    ]);
  });
});

describe('the keyboard and the words', () => {
  const shiftChipSource = BODY.slice(
    BODY.indexOf('const ShiftChip = ('),
    BODY.indexOf('export const AtmCrewPlanBody'),
  );

  it('the shift chip’s list takes the focus on open, walks by the arrows, and gives it back on a pick', () => {
    // The focus moves into the list on the next frame — before the read-only chip's early return,
    // so the hooks keep their order.
    const effect = shiftChipSource.indexOf('[data-shift-list="${row.key}"]');
    expect(effect).toBeGreaterThan(-1);
    expect(shiftChipSource.slice(0, effect)).toContain('requestAnimationFrame');
    expect(effect).toBeLessThan(shiftChipSource.indexOf('if (!canChange || fixed)'));
    // The arrows walk the options (the list's Escape is FloatingPanel's own).
    const panel = shiftChipSource.slice(
      shiftChipSource.indexOf('<FloatingPanel'),
      shiftChipSource.indexOf('{choices.map('),
    );
    expect(panel).toContain('data-shift-list={row.key}');
    expect(panel).toContain('onKeyDown={walk}');
    expect(BODY).toMatch(/const walk = \(event: ReactKeyboardEvent<HTMLElement>\): void => \{/u);
    // A pick gives the focus back to the chip.
    expect(shiftChipSource).toContain("anchor.current?.querySelector('button')?.focus(");
  });

  it('a leader dropped on a specialist’s slot is told ATM’s rule — no «قائد وأخصائي معًا» (B2)', () => {
    const say = BODY.slice(
      BODY.indexOf('const sayRefusal = ('),
      BODY.indexOf('// ── A slot’s list (P3)'),
    );
    expect(say).toContain("'atm.crew.refusal.person.WRONG_SLOT'");
    expect(say).not.toContain('Why`');
    expect(t('atm.crew.refusal.person.WRONG_SLOT', { name: 'س' })).not.toContain('معًا');
  });
});

describe('who may plan', () => {
  it('a reader without the plan grant gets the view-only mark in ATM’s words, and no act', () => {
    const html = render({ permissions: ['atmCrew.view'] });
    expect(html).toContain('data-crew-view-only="true"');
    expect(html).toContain(t('atm.crew.viewOnly'));
    expect(html).not.toContain('data-crew-plan-save');
    expect(html).not.toContain('data-row-add-evening');
  });
});

// §21 (RT-9–RT-12) — the owner, 2026-12-08: «الاحتياطى يظهر مكان القائد بس فى الاخر خالص لون مختلف
// عن القادة», and asked where he sits: «خانة القائد بس».
describe('§21 — the reserve on the board', () => {
  const R1 = 'e5000000000000000000a031';
  const R2 = 'e5000000000000000000a032';
  const S2 = 'e5000000000000000000a012';
  const poolOf = (html: string, pool: 'captains' | 'specialists'): string => {
    const at = html.indexOf(`data-plan-pool="${pool}"`);
    expect(at, pool).toBeGreaterThan(-1);
    return html.slice(at, html.indexOf('</section>', at));
  };
  const withReserves = (): AtmCrewPersonDto[] => [
    person(R1, { role: 'reserve' }),
    person(L1, { role: 'leader' }),
    person(R2, { role: 'reserve' }),
    person(S1),
  ];

  it('the leaders’ pool draws the reserves after every leader, under «الاحتياطي · N», in their tone', () => {
    const html = render({ board: { people: withReserves() } });
    const leaders = poolOf(html, 'captains');
    const tail = leaders.indexOf('data-plan-pool-tail="true"');
    expect(tail).toBeGreaterThan(leaders.indexOf(`data-crew-chip="${L1}"`));
    expect(leaders.indexOf(`data-crew-chip="${R1}"`)).toBeGreaterThan(tail);
    expect(leaders.indexOf(`data-crew-chip="${R2}"`)).toBeGreaterThan(tail);
    // The count in the reader's digits («الأرقام»): Latin by default, Arabic-Indic on request.
    expect(text(leaders)).toContain(t('atm.crew.pools.reserves', { count: '2' }));
    const arabic = withReaderDigits('arab', () =>
      text(poolOf(render({ board: { people: withReserves() } }), 'captains')),
    );
    expect(arabic).toContain(t('atm.crew.pools.reserves', { count: '٢' }));
    for (const id of [R1, R2]) {
      const chip = tagOf(leaders, `data-crew-chip="${id}"`);
      expect(chip).toContain('data-role-tone="extra"');
      expect(chip).toContain('bg-purple-600');
    }
    expect(tagOf(leaders, `data-crew-chip="${L1}"`)).not.toContain('data-role-tone');
    // Never colour alone: the chip says it.
    expect(leaders).toMatch(
      new RegExp(`aria-label="[^"]* — ${t('atm.crewRoles.role.reserve')}"`, 'u'),
    );
    // The specialists' pool is unchanged.
    const specialists = poolOf(html, 'specialists');
    expect(specialists).not.toContain('data-plan-pool-tail');
    expect(specialists).not.toContain(`data-crew-chip="${R1}"`);
  });

  it('no reserve in the branch: no heading', () => {
    expect(poolOf(render(), 'captains')).not.toContain('data-plan-pool-tail');
  });

  it('N is every reserve of the pool, before the search; the heading only while the tail lists one', () => {
    const pools = BODY.slice(BODY.indexOf('{PLAN_POOLS.map((pool) => {'));
    expect(pools).toContain('atmPoolListing(crew, pool, rows, queries[pool], isReserve)');
    expect(pools).toMatch(
      /listing\.reserves\.listed\.length > 0\s*\?\s*\{\s*heading: t\('atm\.crew\.pools\.reserves', \{\s*count: formatNumber\(listing\.reserves\.total, locale\),?\s*\}\),/u,
    );
  });

  it('a refused drop of a reserve toasts his own words; a leader’s keeps WRONG_SLOT’s', () => {
    const say = BODY.slice(
      BODY.indexOf('const sayRefusal = ('),
      BODY.indexOf('// ── A slot’s list (P3)'),
    );
    expect(say).toMatch(
      /refusedAsWrongSlot\(decision\.reason\) && roleOf\(employeeId\) === 'reserve'/u,
    );
    expect(say).toContain("t('atm.crew.drop.reserveSlot', vars)");
    expect(say).toContain("t('atm.crew.refusal.person.RESERVE_SLOT', vars)");
    expect(say).toContain("'atm.crew.refusal.person.WRONG_SLOT'");
    expect(t('atm.crew.refusal.person.RESERVE_SLOT', { name: 'س' })).toContain('احتياطي');
  });

  it('«القائد»’s strip ends «ثم الاحتياطي» only while the branch has a reserve', () => {
    expect(BODY).toMatch(
      /roles: atmSlotRoles\(picker\.slot\),[^}]*?extraLast:\s*picker\.slot === 'captain' && crew\.some\(\(member\) => isReserve\(member\.employeeId\)\),/u,
    );
  });

  it('a reserve held in a specialist’s slot keeps it, ringed in his own words', () => {
    const html = render({
      board: {
        people: [...withReserves(), person(S2)],
        vans: [
          {
            vehicleId: V1,
            vehicleCode: 'ATM-T51',
            uncoded: null,
            onRoster: true,
            drivers: [],
            isAtmVan: true,
            main: saved('r5000000000000000000a001', {
              vehicleId: V1,
              specialist1EmployeeId: R1,
            }),
            evening: null,
          },
        ],
      },
    });
    // His seat — the pool lists him too, placed.
    expect(html).toMatch(
      new RegExp(`data-crew-chip="${R1}"[^>]*data-wrong-slot="notSpecialist"`, 'u'),
    );
    expect(html).toContain(t('atm.crew.wrongSlot.held.reserve'));
  });

  it('the page gives the shared pieces the reserve’s tone through P9', () => {
    expect(BODY).toContain('<CrewPlanExtraRoleProvider value={extraRole}>');
    expect(BODY).toMatch(/has: isReserve,\s*look: RESERVE_LOOK,/u);
    expect(BODY).toContain("wordKey: 'atm.crewRoles.role.reserve'");
    expect(BODY).toContain("heldKey: 'atm.crew.wrongSlot.held.reserve'");
  });
});

// §22 S14.5 (§22.9) — «يظهر لوحده زي الحركة»: on a day the branch never saved, the board draws the
// standing crew «الطاقم الثابت» as its draft, marked so; «الطاقم الثابت بعلامة» on a past one.
describe('§22 — the standing crew on an unsaved day', () => {
  const projectedRow = (
    over: Partial<NonNullable<AtmCrewBoardDto['projection']>['rows'][number]>,
  ): NonNullable<AtmCrewBoardDto['projection']>['rows'][number] => ({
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
    ...over,
  });
  const unsaved = (over: Partial<AtmCrewBoardDto> = {}): Partial<AtmCrewBoardDto> => ({
    version: 0,
    vans: boardOf().vans.map((van) => ({ ...van, main: null, evening: null })),
    projection: {
      rows: [
        projectedRow({ leaderEmployeeId: L1 }),
        projectedRow({ vehicleId: V2, shift: 'evening', specialist1EmployeeId: S1 }),
      ],
      leftOff: [],
    },
    ...over,
  });
  const actsOf = (html: string): string => {
    const at = html.indexOf('data-crew-plan-acts="true"');
    expect(at).toBeGreaterThan(-1);
    return html.slice(at, html.indexOf('data-crew-plan-bar="true"', at));
  };

  /** The crew a day never saved shows by itself (§26). */
  const FIRST = { which: t('atm.standingCrew.ordinal.first') };

  it('draws the projection as the draft, with the mark «الطاقم الثابت الأول» and the words of a day to come', () => {
    const html = render({ board: unsaved() });
    const mark = tagOf(html, 'data-standing-mark="true"');
    expect(mark).toContain(`title="${t('atm.crew.standing.markHint', FIRST)}"`);
    expect(mark).toContain('tabindex="0"');
    expect(mark).toMatch(/aria-describedby="[^"]+"/u);
    expect(text(actsOf(html))).toContain(t('atm.crew.standing.mark', FIRST));
    expect(html).not.toContain(t('atm.crew.standing.leftOff', { count: '0' }));
    expect(html).not.toContain('data-crew-record-mark');
    // The draft is the projection: V1's leader is seated, V2 has its projected evening row.
    const v1 = html.slice(html.indexOf(`data-plan-row="van:${V1}"`));
    expect(v1.slice(0, v1.indexOf('</tr>'))).toContain(`data-crew-chip="${L1}"`);
    expect(html).toContain(`data-plan-row="van:${V2}:evening"`);
  });

  // §24.2 — the owner, 2026-12-23: «عاوز زرار ادوس عليه يحمل الطاقم الثابت تلققائى فى اليومى».
  it('«تحميل الطاقم الثابت» stands before «إضافة صف» on a day that is planned — saved or not; never on a record, nor for a reader', () => {
    for (const board of [{}, unsaved()]) {
      const acts = actsOf(render({ board }));
      expect(tagOf(acts, 'data-standing-load="true"')).toContain(t('atm.crew.standing.load.hint'));
      expect(text(acts)).toContain(t('atm.crew.standing.load.act'));
      // §26 — the owner, 2026-12-24: «تحميل طقم ثابت واحد او اتنين»: a press for each.
      for (const one of ['first', 'second']) {
        const button = tagOf(acts, `data-standing-load-ordinal="${one}"`);
        expect(button).toMatch(/^<button\b/u);
        expect(button).not.toContain('disabled=""');
        expect(button).toContain(
          `aria-label="${t('atm.crew.standing.load.one', { which: t(`atm.standingCrew.ordinal.${one}`) })}"`,
        );
      }
      expect(acts.indexOf('data-standing-load="true"')).toBeLessThan(
        acts.indexOf('data-add-loose-row="true"'),
      );
    }
    expect(render({ board: { past: true } })).not.toContain('data-standing-load');
    expect(render({ permissions: ['atmCrew.view'] })).not.toContain('data-standing-load');
  });

  it('the load is one operation over the draft of the day the board answered, dropped if another day opened since', () => {
    // The page asks the server for the answered day and branch; the body alone touches the draft.
    expect(PAGE).toContain('getAtmCrewStandingFor(board.data.date, board.data.branch.id, ordinal)');
    // Which crew it was goes back with «تراجع», as what it did not carry does (§26).
    expect(BODY).toMatch(/rows: loadedRows, laid, loaded: ordinal/u);
    // The review of §26: a draft of the second is rebased apart from the first the server shows.
    expect(BODY).toContain("stillUnsaved && state.loaded === 'second'");
    // Not saved, whether the day shows a first crew or none was set up yet when it was read.
    expect(BODY).toContain('const stillUnsaved = seen.unsaved && unsaved;');
    expect(PAGE).toContain(
      'unsaved={board.data?.version === 0 && serverRows.every((row) => row.crewId === null)}',
    );
    // The mark's words say which crew the load did not carry whole.
    expect(PAGE).toContain("'atm.crew.standing.load.markHint', { which: whichOf(mark.crew) }");
    // A crew nobody set up is said so first, whatever vans a hand has kept.
    expect(BODY.indexOf('answer.projection === null')).toBeGreaterThan(-1);
    expect(BODY.indexOf('answer.projection === null')).toBeLessThan(
      BODY.indexOf("t('atm.crew.standing.load.nothing', { which })"),
    );
    expect(BODY).toContain('if (now.identity !== identity || !now.canPlan) return;');
    expect(BODY).toMatch(/record\([^;]*\{ kind: 'standingLoad' \}/u);
    // Asked for one board: another opened meanwhile neither waits for it nor is held by it.
    expect(BODY).toContain('loadingFor !== null && loadingFor === identity');
    // «تراجع» names it in the words cash transfer's load has.
    expect(t('operations.crewPlan.undo.kind.standingLoad')).toBe(t('atm.crew.standing.load.act'));
  });

  it('a past unsaved day: the past words, «للعرض فقط» beside the mark, no record mark', () => {
    const html = render({ board: unsaved({ past: true }) });
    expect(tagOf(html, 'data-standing-mark="true"')).toContain(
      `title="${t('atm.crew.standing.markHintPast', FIRST)}"`,
    );
    const acts = actsOf(html);
    expect(acts).toContain('data-crew-view-only="true"');
    expect(acts.indexOf('data-standing-mark="true"')).toBeLessThan(
      acts.indexOf('data-crew-view-only="true"'),
    );
    expect(acts).toContain('data-crew-record-today="true"');
    expect(html).not.toContain('data-crew-record-mark');
    expect(html).not.toContain('data-crew-plan-save');
  });

  it('a saved past day: the record mark, and no standing mark', () => {
    const html = render({ board: { past: true } });
    expect(html).toContain('data-crew-record-mark="true"');
    expect(html).not.toContain('data-standing-mark');
    // A saved day today or later: no mark either.
    expect(render()).not.toContain('data-standing-mark');
  });

  it('what was left off: «لم يُنقل N» on the mark, and a line for each in its words', () => {
    const html = render({
      board: unsaved({
        projection: {
          rows: [projectedRow({})],
          leftOff: [
            {
              vehicleId: V1,
              vehicleCode: 'ATM-T51',
              vanSlot: 'main',
              shift: 'morning',
              what: 'leaderEmployeeId',
              code: 'ABSENT',
              employeeId: L1,
            },
            {
              vehicleId: V2,
              vehicleCode: 'ATM-T52',
              vanSlot: 'evening',
              shift: 'evening',
              what: 'sectorId',
              code: 'NOT_ACTIVE',
              employeeId: null,
            },
          ],
        },
      }),
    });
    expect(text(actsOf(html))).toContain(
      `${t('atm.crew.standing.mark', FIRST)} · ${t('atm.crew.standing.leftOff', { count: formatNumber(2, 'ar') })}`,
    );
    const lines = [
      t('atm.crew.standing.leftOffTitle'),
      t('atm.crew.standing.leftOffLine', {
        van: 'ATM-T51',
        shift: t('atm.crew.shift.morning'),
        why: t('atm.crew.refusal.person.ABSENT', { name: 'موظف تجريبي 01' }),
      }),
      t('atm.crew.standing.leftOffLine', {
        van: 'ATM-T52',
        shift: t('atm.crew.shift.evening'),
        why: t('atm.crew.standing.why.sector'),
      }),
    ];
    const described = /aria-describedby="([^"]+)"/u.exec(tagOf(html, 'data-standing-mark="true"'));
    const id = described?.[1] ?? '';
    const words = html.slice(html.indexOf(`id="${id}"`));
    for (const one of lines) expect(text(words.slice(0, words.indexOf('</span>')))).toContain(one);
    expect(tagOf(html, 'data-standing-mark="true"')).toContain(
      t('atm.crew.standing.markHint', FIRST),
    );
  });

  it('«حفظ» is live on an untouched projection, with its own hint; an untouched saved day’s is not', () => {
    const projected = tagOf(render({ board: unsaved() }), 'data-crew-plan-save=');
    expect(projected).not.toContain('disabled=""');
    expect(projected).toContain(`title="${t('atm.crew.standing.keepHint')}"`);
    const savedDay = tagOf(render(), 'data-crew-plan-save=');
    expect(savedDay).toContain('disabled=""');
    expect(savedDay).not.toContain(t('atm.crew.standing.keepHint'));
    // Nothing projected that is content (a roster van's blank row): nothing to keep.
    const blank = tagOf(
      render({ board: unsaved({ projection: { rows: [projectedRow({})], leftOff: [] } }) }),
      'data-crew-plan-save=',
    );
    expect(blank).toContain('disabled=""');
  });

  it('the body’s rule for «حفظ», its toast’s count, and the page’s `projected` and Excel line', () => {
    expect(BODY.replace(/\s+/gu, ' ')).toContain(
      'const canSave = canPlan && !loadingStanding && (dirty || (projected && rows.some((row) => isAtmContent(rows, row))));',
    );
    expect(BODY).toContain('disabled={!canSave || saving}');
    expect(BODY).toContain(
      'if (!canSave || saving || branch.id === null || identity === null) return;',
    );
    expect(BODY).toContain(
      'toast.success(t(savedKey, { count: formatNumber(answer.changedCount, locale) }));',
    );
    expect(PAGE).toContain('projected={board.data?.projection != null}');
    expect(PAGE).toContain('trailer: standingHint');
    expect(PAGE).toMatch(
      /isRecord\s*\?\s*'atm\.crew\.standing\.markHintPast'\s*:\s*'atm\.crew\.standing\.markHint'/u,
    );
  });
});
