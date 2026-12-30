// «الطاقم الثابت للصراف الآلي» — the standing page (docs/12-planning/atm-crew-board.md §22.8, SC-1,
// SC-3, SC-20, SC-26–SC-28). The suite runs in node with no DOM, as the module's other page specs:
// the page is read as source — what it imports and passes — and server-rendered on a seeded cache —
// what it draws. Its save hook is driven through a probe over a real QueryClient and a mocked API.
// Every id, code, plate and name below is invented.
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ErrorCodes,
  type AtmCrewContextDto,
  type AtmCrewPersonDto,
  type AtmStandingCrewDto,
  type AtmStandingCrewResultDto,
  type SaveAtmStandingCrew,
  type AtmStandingRowDto,
  type AtmStandingVanDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../../platform/localization/i18n';
import { keysForTopic } from '../../platform/realtime/invalidation-registry';
import { ApiError } from '../../shared/lib/api-client';
import * as api from './api/crew-api';
import {
  atmCrewBoardKey,
  atmCrewContextKey,
  atmStandingCrewKey,
  useSaveAtmStandingCrew,
} from './api/crew-queries';
import { AtmStandingCrewPage } from './pages/AtmStandingCrewPage';

vi.mock('./api/crew-api', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  saveAtmStandingCrew: vi.fn(),
}));

afterEach(() => {
  vi.mocked(api.saveAtmStandingCrew).mockReset();
});

const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const PAGE = read('./pages/AtmStandingCrewPage.tsx');
const BODY = read('./components/crew/AtmCrewPlanBody.tsx');

const t = (key: string, params?: Record<string, string | number>, locale: Locale = 'ar'): string =>
  translate(locale, key, params);
/** What a slice of markup reads as: its tags gone, the spaces one. */
const text = (html: string): string => html.replace(/<[^>]+>/gu, ' ').replace(/\s+/gu, ' ');

const BRANCH = 'b6000000000000000000a001';
const V1 = 'v6000000000000000000a001'; // nothing standing
const V2 = 'v6000000000000000000a002'; // a standing main row and evening row
const V3 = 'v6000000000000000000a003'; // in the workshop today
const L1 = 'e6000000000000000000a001';
const R1 = 'e6000000000000000000a031';
const S1 = 'e6000000000000000000a011';

const standing = (id: string, over: Partial<AtmStandingRowDto> = {}): AtmStandingRowDto => ({
  id,
  vehicleId: V2,
  shift: 'morning',
  sectorId: null,
  direction: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  leaderEmployeeId: null,
  specialist1EmployeeId: null,
  specialist2EmployeeId: null,
  createdAt: '2099-01-01T08:00:00.000Z',
  ...over,
});

const van = (
  vehicleId: string,
  code: string,
  over: Partial<AtmStandingVanDto> = {},
): AtmStandingVanDto => ({
  vehicleId,
  vehicleCode: code,
  uncoded: null,
  main: null,
  evening: null,
  ...over,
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

const pageOf = (over: Partial<AtmStandingCrewDto> = {}): AtmStandingCrewDto => ({
  branch: { id: BRANCH, name: { ar: 'فرع تجريبي', en: 'Test branch' } },
  ordinal: 'first',
  canPlan: true,
  version: 2,
  filedAs: [BRANCH],
  vans: [
    van(V1, 'ATM-T61'),
    van(V2, 'ATM-T62', {
      main: standing('s6000000000000000000a002', { leaderEmployeeId: L1, rowColour: 'teal' }),
      evening: standing('s6000000000000000000a012', {
        shift: 'evening',
        specialist1EmployeeId: S1,
      }),
    }),
    van(V3, 'ATM-T63'),
  ],
  workshopVehicleIds: [V3],
  unidentifiedVehicles: 0,
  rowsStamp: 'stamp-of-the-rows-read',
  people: [person(R1, { role: 'reserve' }), person(L1, { role: 'leader' }), person(S1)],
  peopleSource: 'configured',
  notInCrew: 0,
  sectors: [],
  directions: [],
  shiftTypes: [],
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
const PLANNER = ['atmCrew.view', 'atmCrew.plan'];

const render = (
  options: {
    page?: Partial<AtmStandingCrewDto>;
    second?: Partial<AtmStandingCrewDto>;
    context?: AtmCrewContextDto;
    permissions?: readonly string[];
    at?: string;
  } = {},
): string => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  qc.setQueryData(atmCrewContextKey(), options.context ?? ONE_BRANCH);
  // Each crew its own answer (§26); the second's is what a case gives it.
  qc.setQueryData(atmStandingCrewKey(BRANCH, 'first'), pageOf(options.page));
  qc.setQueryData(
    atmStandingCrewKey(BRANCH, 'second'),
    pageOf({ version: 0, vans: [van(V1, 'ATM-T61')], ...options.second, ordinal: 'second' }),
  );
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      auth: { me: me(options.permissions ?? PLANNER), status: 'signedIn' as const },
      ui: { theme: 'dark' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[options.at ?? '/atm/standing-crew']}>
          <Routes>
            <Route path="/atm/standing-crew" element={<AtmStandingCrewPage />} />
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

/** A row's «السيارة» cell. */
const vanCellOf = (html: string, key: string): string => {
  const row = html.slice(html.indexOf(`data-plan-row="${key}"`));
  return row.slice(row.indexOf('<td'), row.indexOf('</td>'));
};

/** What a slice of markup shows: its screen-reader-only words gone. */
const shown = (html: string): string =>
  text(html.replace(/<span class="sr-only">[^<]*<\/span>/gu, ''));

describe('the standing page as drawn', () => {
  it('«الفرع» first and no day box; no van-less row; no record mark', () => {
    const html = render();
    const bar = html.slice(html.indexOf('data-crew-plan-bar="true"'));
    expect(bar.indexOf('data-crew-branch="true"')).toBeGreaterThan(-1);
    expect(html).not.toContain('data-distribution-day');
    expect(html).not.toContain('data-add-loose-row');
    expect(html).not.toContain('data-vehicleless');
    expect(html).not.toContain('data-crew-record-mark');
    expect(html).not.toContain('data-standing-mark');
    expect(html).not.toContain('data-workshop-count');
  });

  it('every van is a row, the colour picker on every row, the colour kept (ST-colour)', () => {
    const html = render();
    for (const key of [`van:${V1}`, `van:${V2}`, `van:${V2}:evening`, `van:${V3}`]) {
      expect(html).toContain(`data-plan-row="${key}"`);
      expect(html).toContain(`data-colour-picker="${key}"`);
    }
    expect(tagOf(html, `data-plan-row="van:${V2}"`)).toContain('data-row-colour="teal"');
  });

  it('a van with a standing evening row is drawn as one card', () => {
    const html = render();
    expect(tagOf(html, `data-plan-row="van:${V2}"`)).toContain('data-van-pair="top"');
    expect(tagOf(html, `data-plan-row="van:${V2}:evening"`)).toContain('data-van-pair="bottom"');
    expect(tagOf(html, `data-plan-row="van:${V1}"`)).not.toContain('data-van-pair');
  });

  it('«+» on a van in the workshop today, which its card names as context only (SC-20)', () => {
    const html = render();
    expect(html).toContain(`data-row-add-evening="van:${V3}"`);
    const row = html.slice(html.indexOf(`data-plan-row="van:${V3}"`));
    const cell = row.slice(0, row.indexOf('</td>'));
    expect(cell).toContain('data-van-workshop="true"');
    expect(text(cell)).toContain(t('atm.standingCrew.workshopToday'));
    expect(html.split('data-van-workshop="true"')).toHaveLength(2);
  });

  // Revision 6 — the owner, 2026-12-14: «مش عاوز الاسكرول اللى تحت دا». The words spelled out on the
  // card (96px, unshrinkable) made the van's column 56px wider than its header, and the table ran
  // 21px past its frame at 1920 beside the narrow menu: the shift chip's pattern since revision 4.
  it('the workshop tag is the wrench alone; its words its label, its tip and a screen reader’s (SC-20, revision 6)', () => {
    const words = t('atm.standingCrew.workshopToday');
    const tag = elementOf(vanCellOf(render(), `van:${V3}`), 'data-van-workshop="true"');
    expect(tag).toMatch(/^<span role="img" data-van-workshop="true"/u);
    expect(tagOf(tag, 'data-van-workshop')).toContain(`aria-label="${words}"`);
    expect(tagOf(tag, 'data-van-workshop')).toContain(`title="${words}"`);
    expect(tag).toContain(`<span class="sr-only">${words}</span>`);
    expect(tag).toContain('<svg');
    // Nothing shown but the wrench: the size of the card's other icon tags.
    expect(shown(tag).trim()).toBe('');
    expect(BODY).not.toContain("<span aria-hidden>{t('atm.standingCrew.workshopToday')}</span>");
  });

  // Revision 6, after its review (2026-12-14): on the second line the ⚠ (16px) made a van's row short
  // of crew one line taller wherever the van's column held the shift chip and «⇄» but not the ⚠ too.
  // Beside the code (a three-digit code and the ⚠ need 43px; the column gives 46 or more) it costs
  // no height, and it never widens the column: the line wraps. An evening half shows no code; its ⚠
  // stays on the second line, where two lines fit its box.
  it('a van short of crew: the ⚠ beside the code on a line that wraps; an evening half’s on its second line (revision 6)', () => {
    const html = render();
    // V2's main row holds its leader only, its evening row one specialist (DA-16).
    for (const key of [`van:${V2}`, `van:${V2}:evening`]) {
      const cell = vanCellOf(html, key);
      const warn = tagOf(cell, 'data-crew-short="true"');
      expect(warn).toMatch(/^<span role="img" data-crew-short="true"/u);
      expect(warn).toContain('aria-label=');
      expect(warn).toContain('title=');
      expect(cell.split('data-crew-short="true"')).toHaveLength(2);
      // In the code stack: nothing beside the stack, as before revision 6.
      expect(elementOf(cell, 'data-van-code-stack="true"')).toContain('data-crew-short="true"');
    }
    // The top half: the code and the ⚠ on one line that wraps; the second line without it.
    const top = vanCellOf(html, `van:${V2}`);
    const first = elementOf(top, 'data-van-first-line="true"');
    expect(tagOf(first, 'data-van-first-line')).toBe(
      '<span class="flex flex-wrap items-center gap-0.5" data-van-first-line="true">',
    );
    expect(text(first)).toContain('ATM-T62');
    expect(first).toContain('data-crew-short="true"');
    expect(elementOf(top, 'data-van-second-line="true"')).not.toContain('data-crew-short');
    // The evening half shows no code: the ⚠ on its second line.
    const evening = vanCellOf(html, `van:${V2}:evening`);
    expect(evening).not.toContain('data-van-first-line');
    expect(elementOf(evening, 'data-van-second-line="true"')).toContain('data-crew-short="true"');
    expect(vanCellOf(html, `van:${V1}`)).not.toContain('data-crew-short');
  });

  // Revision 6's review (2026-12-14): the card's wrench says «في الصيانة اليوم» only in its label and
  // its tip, and a tip shows to a mouse alone. The strip says it in words, beside the wrench, wherever
  // a van of the page is in the workshop — a key to the wrench, not the board's count (SC-20).
  it('the wrench explained in words in the strip while a listed van is in the workshop (SC-20, revision 6)', () => {
    const words = t('atm.standingCrew.workshopToday');
    const html = render();
    const strip = elementOf(html, 'data-type-counts="true"');
    const legend = elementOf(strip, 'data-workshop-legend="true"');
    expect(legend).toMatch(/^<span data-workshop-legend="true"/u);
    expect(legend).toContain('<svg');
    expect(shown(legend).trim()).toBe(words);
    expect(html.split('data-workshop-legend="true"')).toHaveLength(2);
    // No count and no list of codes: the board's chip, not drawn here (SC-20).
    expect(html).not.toContain('data-workshop-count');
    expect(text(legend)).not.toContain('ATM-T63');
    // No van of the page in the workshop: no wrench, so no key.
    for (const workshopVehicleIds of [[], ['v6000000000000000000a099']]) {
      const none = render({ page: { workshopVehicleIds } });
      expect(none).not.toContain('data-van-workshop');
      expect(none).not.toContain('data-workshop-legend');
    }
  });

  it('the reserves last in «القادة»; nobody faded as away', () => {
    const html = render();
    const at = html.indexOf('data-plan-pool="captains"');
    const leaders = html.slice(at, html.indexOf('</section>', at));
    const tail = leaders.indexOf('data-plan-pool-tail="true"');
    expect(tail).toBeGreaterThan(leaders.indexOf(`data-crew-chip="${L1}"`));
    expect(leaders.indexOf(`data-crew-chip="${R1}"`)).toBeGreaterThan(tail);
    expect(html).not.toContain('data-away=');
  });

  it('the header and its rule line, above the frame; no subtitle', () => {
    const html = render();
    const frame = html.indexOf('data-crew-plan="true"');
    const title = html.indexOf(t('atm.standingCrew.title'));
    const rule = html.indexOf(t('atm.standingCrew.rule.first'));
    expect(title).toBeGreaterThan(-1);
    expect(rule).toBeGreaterThan(title);
    expect(frame).toBeGreaterThan(rule);
    expect(html).toContain('data-atm-standing-rule="first"');
  });

  // §26 — the owner, 2026-12-24: «يبقى فى اتنين طقم ثابت مش واحد».
  it('two crews, two tabs beside the title: the first opens; the address names the second, its own rows and its own rule', () => {
    const first = render();
    const tab = (html: string, one: string): string => tagOf(html, `data-standing-tab="${one}"`);
    expect(tab(first, 'first')).toContain('aria-selected="true"');
    expect(tab(first, 'second')).toContain('aria-selected="false"');
    expect(first.indexOf('data-standing-tab="first"')).toBeLessThan(
      first.indexOf('data-atm-standing-rule'),
    );
    expect(first).toContain(`data-plan-row="van:${V2}:evening"`);

    const second = render({ at: '/atm/standing-crew?crew=second' });
    expect(tab(second, 'second')).toContain('aria-selected="true"');
    expect(second).toContain(t('atm.standingCrew.rule.second'));
    expect(second).not.toContain(t('atm.standingCrew.rule.first'));
    expect(second).not.toContain(`data-plan-row="van:${V2}"`);
    // A word that is no crew opens the first.
    expect(tab(render({ at: '/atm/standing-crew?crew=third' }), 'first')).toContain(
      'aria-selected="true"',
    );
  });

  it('the other crew is another draft: through the leave dialog, its own key, never remembered', () => {
    expect(PAGE).toMatch(/onChange=\{\(next\) =>\s*api\.confirmLeave\(/u);
    expect(PAGE).toContain('`${data.branch.id}|${data.ordinal}`');
    expect(PAGE).toContain("const REMEMBERED_FILTERS = ['branch'] as const;");
  });

  it('a branch with no active ATM van: the table says so, and no second notice', () => {
    const html = render({ page: { vans: [], workshopVehicleIds: [] } });
    expect(html).toContain(t('atm.standingCrew.noVans'));
    expect(html).not.toContain('data-atm-crew-notice="noVans"');
  });

  it('a branch whose only active ATM vans have no code and no plate: the notice counts them, and the table never says the branch has none (code review of §22)', () => {
    const html = render({ page: { vans: [], workshopVehicleIds: [], unidentifiedVehicles: 2 } });
    expect(html).toContain('data-atm-crew-notice="unidentified"');
    expect(html).not.toContain(t('atm.standingCrew.noVans'));
    expect(html).toContain(t('atm.standingCrew.noListedVans'));
  });

  it('unidentified vans no row holds are counted in their own notice (SC-28)', () => {
    const html = render({ page: { unidentifiedVehicles: 2 } });
    expect(html).toContain('data-atm-crew-notice="unidentified"');
    expect(render()).not.toContain('data-atm-crew-notice="unidentified"');
  });

  it('a date in the address changes nothing: no day, never a record, still editable', () => {
    const html = render({ at: '/atm/standing-crew?date=2020-01-01' });
    expect(html).not.toContain('data-crew-view-only');
    expect(html).not.toContain('data-crew-record-mark');
    expect(html).toContain('data-crew-plan-save=');
    expect(html).toContain(`data-row-add-evening="van:${V1}"`);
  });

  it('a reader without the plan grant: view only', () => {
    const html = render({ permissions: ['atmCrew.view'] });
    expect(html).toContain('data-crew-view-only="true"');
    expect(html).not.toContain('data-crew-plan-save');
  });

  it('none in reach — the page’s own words', () => {
    expect(render({ context: { branches: [], defaultBranchId: null } })).toContain(
      t('atm.standingCrew.branchNone'),
    );
  });
});

describe('the standing page as written', () => {
  it('is never a record and has no van-less rows: no day, no record test', () => {
    expect(PAGE).toContain('frozen={false}');
    expect(PAGE).toContain('projected={false}');
    expect(PAGE).toContain('vanless={null}');
    expect(PAGE).toContain('noVans={null}');
    expect(PAGE).toContain('workshopChip={false}');
    expect(PAGE).not.toContain('isCrewRecord');
    expect(PAGE).not.toContain('useCairoToday');
    expect(PAGE).not.toContain("sp.get('date')");
    expect(PAGE).toContain('<CrewPlanScopeProvider value="atm">');
  });

  it('its own read and save, its toast, its sheet', () => {
    expect(PAGE).toContain('useAtmStandingCrew(branch, ordinal)');
    // The vans it drew go back too (code review of §22): `toAtmStandingPlan` reads them off `data`.
    expect(PAGE).toContain('toAtmStandingPlan(branch, data, draft)');
    expect(PAGE).toContain('savedKey="atm.standingCrew.saved"');
    // The sheet and the file say which crew.
    expect(PAGE).toMatch(/name: t\('atm\.standingCrew\.sheet', \{ which: /u);
    expect(PAGE).toContain(
      "`${t('atm.standingCrew.fileStem')}-${ordinal === 'first' ? '1' : '2'}`",
    );
    expect(PAGE).toContain("const REMEMBERED_FILTERS = ['branch'] as const;");
  });

  it('its bin, through the body: a row on a van the answer no longer lists leaves the page, and is said so (second code review of §22)', () => {
    // `vanless={null}` is this page; the board's bin is unchanged.
    expect(BODY).toMatch(
      /vanless === null\s*\?\s*discardStandingRow\(current, serverRows, row\.key\)\s*:\s*discardAtmRow\(current, row\.key\)/u,
    );
    expect(BODY).toContain('vanless === null ? asStandingBinRow(row, serverRows) : row');
    expect(BODY).toContain('isRemovableAtmRow(rows, binned(row))');
    expect(BODY).toContain('!binned(row).onRoster');
  });
});

describe('useSaveAtmStandingCrew', () => {
  const SAVED: AtmStandingCrewResultDto = { ...pageOf({ version: 3 }), changedCount: 2 };
  const probe = (): {
    qc: QueryClient;
    save: () => ReturnType<typeof useSaveAtmStandingCrew>;
  } => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(atmStandingCrewKey(BRANCH, 'first'), pageOf());
    qc.setQueryData(
      atmStandingCrewKey(BRANCH, 'second'),
      pageOf({ ordinal: 'second', version: 7 }),
    );
    qc.setQueryData(atmCrewBoardKey(null, BRANCH), { date: '2099-01-15' });
    let save: ReturnType<typeof useSaveAtmStandingCrew> | undefined;
    const Probe = (): null => {
      save = useSaveAtmStandingCrew();
      return null;
    };
    renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(Probe)));
    return {
      qc,
      save: () => {
        if (save === undefined) throw new Error('the hook did not render');
        return save;
      },
    };
  };
  const body: SaveAtmStandingCrew = {
    branchId: BRANCH,
    ordinal: 'first',
    version: 2,
    filedAs: [BRANCH],
    vehicleIds: [],
    rowsStamp: 'stamp-of-the-rows-read',
    rows: [],
  };

  it('writes the answer into the read, without its count, and stales every board of the branch', async () => {
    vi.mocked(api.saveAtmStandingCrew).mockResolvedValueOnce(SAVED);
    const { qc, save } = probe();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    await save().mutateAsync(body);
    expect(api.saveAtmStandingCrew).toHaveBeenCalledWith(body);
    const kept = qc.getQueryData<AtmStandingCrewDto & { changedCount?: number }>(
      atmStandingCrewKey(BRANCH, 'first'),
    );
    expect(kept?.version).toBe(3);
    // The other crew's page is not this answer's (§26).
    expect(qc.getQueryData<AtmStandingCrewDto>(atmStandingCrewKey(BRANCH, 'second'))?.version).toBe(
      7,
    );
    expect(kept).not.toHaveProperty('changedCount');
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      ['atm', 'crewBoard'],
    ]);
  });

  it('re-reads the page on a stale save, and leaves the refusal to the page', async () => {
    vi.mocked(api.saveAtmStandingCrew).mockRejectedValueOnce(
      new ApiError(ErrorCodes.ATM_STANDING_CREW_STALE, 'stale', 409),
    );
    const { qc, save } = probe();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    await expect(save().mutateAsync(body)).rejects.toBeInstanceOf(ApiError);
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      atmStandingCrewKey(BRANCH, 'first'),
    ]);
    expect(qc.getQueryData<AtmStandingCrewDto>(atmStandingCrewKey(BRANCH, 'first'))?.version).toBe(
      2,
    );
  });
});

// §22.10.4 (SC-17) — the standing page reads the people, their roles, ATM's own lists (sectors, lines,
// types) and the areas: what stales the board stales it too. `atm.standingCrew`'s own row is S14.2's.
describe('the realtime registry', () => {
  it.each([
    'atm.crewBoard',
    'atm.crewRole',
    'atm.crewLists',
    'atm.crewSector',
    'atm.crewLine',
    'atm.crewType',
    'operations.area',
  ])('%s refreshes the standing page', (topic) => {
    expect(keysForTopic(topic)).toContainEqual(['atm', 'standingCrew']);
    expect(keysForTopic(topic)).toContainEqual(['atm', 'crewBoard']);
  });

  it('a standing save refreshes the page and the board', () => {
    expect(keysForTopic('atm.standingCrew')).toEqual([
      ['atm', 'standingCrew'],
      ['atm', 'crewBoard'],
    ]);
  });
});
