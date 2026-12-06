// The two pools, rendered for real in both locales.
//
// `crew-board.spec.ts` proves the split; this proves what a planner sees of it: two columns,
// captains first (so on the right in Arabic, as the legacy board had them), each with its own
// search, nobody listed twice and nobody already on a card listed at all.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import {
  type Locale,
  type OperationsCrewMemberDto,
  type OperationsCrewRequirementsDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { translate } from '../../../platform/localization/i18n';
import { SLOT_POSITIONS, type BoardRow } from '../lib/crew-board';
import { CrewPools, EMPTY_POOL_QUERIES, POOL_FILTERS } from './CrewPools';

const requirements = (
  over: Partial<OperationsCrewRequirementsDto>,
): OperationsCrewRequirementsDto =>
  ({
    id: 'r',
    employeeId: 'e',
    isCaptain: false,
    isSpecialist: false,
    hasWeapon: false,
    hasSignature: false,
    hasLicense: false,
    hasTemporaryLicense: false,
    isOpsAdmin: false,
    isNewJoiner: false,
    isAssignedSpecialTask: false,
    isPriority: false,
    ...over,
  }) as OperationsCrewRequirementsDto;

const member = (
  id: string,
  name: string,
  req: Partial<OperationsCrewRequirementsDto> | null,
): OperationsCrewMemberDto => ({
  employeeId: id,
  code: `BR${id}`,
  fullNameAr: name,
  status: 'active',
  jobTitle: null,
  phone: null,
  branchId: null,
  // The three the Security register answers now sit on the MEMBER (SEC-4b): «سلاح», «مزاولة
  // المهنة» and «مزاولة مؤقتة». A fixture that asks for one as a requirement still lands where the
  // screens read it, and the frozen copies inside `requirements` stay false so a screen that went
  // back to reading them there would fail rather than pass by accident.
  hasWeapon: req?.hasWeapon === true,
  hasLicense: req?.hasLicense === true,
  hasTemporaryLicense: req?.hasTemporaryLicense === true,
  requirements:
    req === null
      ? null
      : requirements({ ...req, hasWeapon: false, hasLicense: false, hasTemporaryLicense: false }),
  assignedVehicleId: null,
});

// Plain personal names on purpose. The first version used «قائد متاح» and «أخصائي متاح», which are
// substrings of the empty-state copy («لا يوجد قائد متاح للتعيين») — so "the captains column
// contains this name" passed even when the column listed nobody and showed its empty message.
// Membership is asserted on `data-employee-id` below; the names only have to be unmistakable.
const CAPTAIN_FREE = member('c1', 'حازم الشربيني', { isCaptain: true });
const CAPTAIN_ON_BOARD = member('c2', 'سامح عبد الهادي', { isCaptain: true });
const SPECIALIST = member('s1', 'نادر فوزي', { isSpecialist: true, hasWeapon: true });
const NOTHING_RECORDED = member('n1', 'وجدي سليمان', null);
// §20: a requirements row with neither «قائد» nor «أخصائي» ticked.
const NOTHING_TICKED = member('u1', 'رامي فاروق', { hasSignature: true });

/** The ids listed in a slice of markup, in order — what a column actually SHOWS. */
const ids = (markup: string): string[] =>
  [...markup.matchAll(/data-employee-id="([^"]+)"/g)].map((m) => m[1] as string);

const emptyCells = SLOT_POSITIONS.map(() => null);
const BOARD: BoardRow[] = [
  {
    vehicleId: 'v1',
    vehicleCode: '211',
    missionTypeId: null,
    captainEmployeeIds: SLOT_POSITIONS.map((p) => (p === 0 ? 'c2' : null)),
    specialist1EmployeeIds: emptyCells,
    specialist2EmployeeIds: emptyCells,
    direction: null,
    plannedTime: null,
    notes: null,
  },
];

const render = (
  members: OperationsCrewMemberDto[],
  {
    locale = 'ar' as Locale,
    rows = BOARD,
    loading = false,
    error = null as unknown,
  }: { locale?: Locale; rows?: BoardRow[]; loading?: boolean; error?: unknown } = {},
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <MemoryRouter>
        <CrewPools
          members={members}
          rows={rows}
          queries={EMPTY_POOL_QUERIES}
          onQueryChange={() => undefined}
          loading={loading}
          error={error}
          onRetry={() => undefined}
          rosterIsDerived
          canPlan
          onReturn={() => undefined}
        />
      </MemoryRouter>
    </Provider>,
  );
};

/** The markup of one pool column, by its `data-pool` attribute. */
const column = (html: string, kind: 'captains' | 'specialists'): string => {
  const start = html.indexOf(`data-pool="${kind}"`);
  expect(start).toBeGreaterThan(-1);
  const next = html.indexOf('data-pool="', start + 1);
  return html.slice(start, next === -1 ? undefined : next);
};

const ALL = [CAPTAIN_FREE, CAPTAIN_ON_BOARD, SPECIALIST, NOTHING_RECORDED, NOTHING_TICKED];

describe('CrewPools — two pools, captains and specialists', () => {
  for (const locale of ['ar', 'en'] as Locale[]) {
    it(`titles both pools in ${locale}`, () => {
      const html = render(ALL, { locale });
      for (const kind of ['captains', 'specialists'] as const) {
        const key = `operations.crew.pools.${kind}`;
        expect(translate(locale, key)).not.toBe(key);
        expect(column(html, kind)).toContain(translate(locale, key));
      }
    });
  }

  // First in the markup is first in the grid — the RIGHT-hand column in Arabic, where the legacy
  // board drew the leaders.
  it('draws the captains before the specialists', () => {
    const html = render(ALL);
    expect(html.indexOf('data-pool="captains"')).toBeLessThan(
      html.indexOf('data-pool="specialists"'),
    );
  });

  it('lists each available marked member in exactly one pool', () => {
    const html = render(ALL);
    expect(ids(column(html, 'captains'))).toEqual(['c1']);
    expect(ids(column(html, 'specialists'))).toEqual(['s1']);
    // And the names are actually drawn, not just the ids.
    expect(column(html, 'captains')).toContain(CAPTAIN_FREE.fullNameAr);
    expect(column(html, 'specialists')).toContain(SPECIALIST.fullNameAr);
  });

  // §20 — the owner, 2026-12-06: «وانا اللى احدد مين قائد ومين اخصائى». Nothing recorded, or nothing
  // ticked, is neither a captain nor a specialist: in neither column until ticked on «كشف الأطقم».
  it('lists nobody ticked neither «قائد» nor «أخصائي» in either column', () => {
    const html = render(ALL);
    for (const id of ['n1', 'u1']) expect(ids(html), id).not.toContain(id);
    expect(html).not.toContain(NOTHING_RECORDED.fullNameAr);
    expect(html).not.toContain(NOTHING_TICKED.fullNameAr);
  });

  // A column that lists people is not also announcing that nobody is left.
  it('shows no empty message beside a list that has people in it', () => {
    const html = render(ALL);
    expect(column(html, 'captains')).not.toContain(
      translate('ar', 'operations.crew.pools.empty.captains'),
    );
    expect(column(html, 'specialists')).not.toContain(
      translate('ar', 'operations.crew.pools.empty.specialists'),
    );
  });

  it('leaves out whoever is already on a card', () => {
    const html = render(ALL);
    expect(ids(html)).not.toContain('c2');
    expect(html).not.toContain(CAPTAIN_ON_BOARD.fullNameAr);
  });

  it('counts what each pool lists', () => {
    const html = render(ALL);
    expect(column(html, 'captains')).toContain('(1)');
    expect(column(html, 'specialists')).toContain('(1)');
  });

  // Each legacy column had its own search box; one shared box would make the two lists answer a
  // question asked of only one of them.
  it('gives each pool its own search, labelled with the pool it searches', () => {
    const html = render(ALL);
    for (const kind of ['captains', 'specialists'] as const) {
      expect(column(html, kind)).toContain(
        `aria-label="${translate('ar', `operations.crew.pools.${kind}`)} — ${translate('ar', 'operations.crew.searchPool')}"`,
      );
    }
  });

  // The pools are split on the captain flag, so a captain filter would empty one of them.
  it('no longer offers the captain flag as a filter', () => {
    expect(POOL_FILTERS).not.toContain('isCaptain');
    // The filter BUTTONS only — the member card still carries a captain badge, as it should.
    const filterLabels = [
      ...render(ALL).matchAll(/aria-pressed="(?:true|false)"[^>]*>([^<]*)</g),
    ].map((match) => match[1]);
    expect(filterLabels).toHaveLength(POOL_FILTERS.length * 2);
    expect(filterLabels).not.toContain(translate('ar', 'operations.crew.flag.isCaptain'));
  });

  // Every row in the captains column is a captain, so the badge would say nothing there; in the
  // specialists column it would still mean something if a captain ever landed there.
  it('drops the captain badge inside the captains column only', () => {
    const badge = `>${translate('ar', 'operations.crew.role.captain')}</span>`;
    expect(column(render(ALL), 'captains')).not.toContain(badge);
  });

  // Two of every filter on the page — each must say which pool it narrows, starting with the word
  // that is on screen.
  it('names every filter button with its pool', () => {
    const html = render(ALL);
    for (const kind of ['captains', 'specialists'] as const) {
      const title = translate('ar', `operations.crew.pools.${kind}`);
      for (const flag of POOL_FILTERS) {
        expect(column(html, kind)).toContain(
          `aria-label="${translate('ar', `operations.crew.flag.${flag}`)} — ${title}"`,
        );
      }
    }
  });

  it('says plainly when a pool has nobody left', () => {
    const html = render([CAPTAIN_ON_BOARD, SPECIALIST]);
    expect(ids(column(html, 'captains'))).toEqual([]);
    expect(column(html, 'captains')).toContain(
      translate('ar', 'operations.crew.pools.empty.captains'),
    );
  });
});

// An empty list is not the same as an empty pool. While the roster loads — on every date change
// of the daily board — and after it fails, "nobody is left to assign" with a count of 0 would tell
// the planner the whole crew is already placed.
describe('CrewPools — before the roster has answered', () => {
  const empties = [
    translate('ar', 'operations.crew.pools.empty.captains'),
    translate('ar', 'operations.crew.pools.empty.specialists'),
  ];

  it('says nobody is left only once the roster has loaded', () => {
    const html = render([], { loading: true });
    for (const text of empties) expect(html).not.toContain(text);
    expect(html).not.toContain('(0)');
  });

  it('says nothing of the kind under an error either', () => {
    const html = render([], { error: new Error('boom') });
    for (const text of empties) expect(html).not.toContain(text);
    expect(html).not.toContain('(0)');
  });

  it('still says it for a roster that loaded and really is all placed', () => {
    const html = render([CAPTAIN_ON_BOARD]);
    expect(html).toContain(empties[0]);
    expect(column(html, 'captains')).toContain('(0)');
  });
});

describe('CrewPools — nobody marked as a captain', () => {
  const html = render([SPECIALIST, NOTHING_RECORDED], { rows: [] });

  // Without a single captain flag the split has nothing to split on, and an empty captains column
  // with no reason given reads as a broken screen.
  it('explains the empty captains column and links to where captains are marked', () => {
    const captains = column(html, 'captains');
    expect(captains).toContain(translate('ar', 'operations.crew.pools.noCaptainsFlagged'));
    expect(captains).toContain('href="/operations/requirements"');
  });

  it('says it once, in the column that looks wrong', () => {
    expect(column(html, 'specialists')).not.toContain(
      translate('ar', 'operations.crew.pools.noCaptainsFlagged'),
    );
  });

  it('stays quiet once anybody on the roster is a captain, assigned or not', () => {
    expect(render([CAPTAIN_ON_BOARD, SPECIALIST])).not.toContain(
      translate('ar', 'operations.crew.pools.noCaptainsFlagged'),
    );
  });
});

// The pages decide what "not answered yet" means, and `isLoading` is the wrong question: offline, a
// first fetch is PAUSED — pending but not loading — and an `isLoading` gate read that empty roster
// as "nobody left to assign". The component cannot see which flag it was given, so the choice is
// pinned where it is made. (Round 20: «لوحة التشغيلة» hands its pools `ready`, read off the same
// flag — `!directory.isPending && !directory.isError` — rather than `loading`.)
describe('the crew screens wait for the roster with isPending', () => {
  const PAGES = fileURLToPath(new URL('../pages/', import.meta.url));
  // Each page's own spelling of the same flag, pinned whole: a bare `directory.isPending` anywhere
  // in the file would not prove the roster gate reads it.
  const GATE: Record<string, string> = {
    'CrewBoardPage.tsx': 'const rosterReady = !directory.isPending && !directory.isError;',
    // Round 27 — the board's twin, with the board's own gate.
    'StandingCrewPage.tsx': 'const rosterReady = !directory.isPending && !directory.isError;',
  };
  for (const [page, gate] of Object.entries(GATE)) {
    it(page, () => {
      const src = readFileSync(`${PAGES}${page}`, 'utf8');
      expect(src).toContain(gate);
      expect(src).not.toContain('directory.isLoading');
    });
  }
});

// §20 — the hint covers the specialists' column too, for the same reason: nobody on the roster is
// ticked «أخصائي» (without «قائد»), so the column is empty for a reason the planner cannot see here.
describe('CrewPools — nobody marked as a specialist (§20)', () => {
  const html = render([CAPTAIN_FREE, NOTHING_RECORDED, NOTHING_TICKED], { rows: [] });

  it('explains the empty specialists column and links to where specialists are marked', () => {
    const specialists = column(html, 'specialists');
    expect(specialists).toContain(translate('ar', 'operations.crew.pools.noSpecialistsFlagged'));
    expect(specialists).toContain('href="/operations/requirements"');
    expect(specialists).toContain(translate('ar', 'operations.crew.pools.flagSpecialists'));
  });

  it('says it in the column that looks wrong only', () => {
    expect(column(html, 'captains')).not.toContain(
      translate('ar', 'operations.crew.pools.noSpecialistsFlagged'),
    );
    expect(column(html, 'captains')).not.toContain(
      translate('ar', 'operations.crew.pools.noCaptainsFlagged'),
    );
  });

  it('stays quiet once anybody on the roster is ticked «أخصائي», assigned or not', () => {
    expect(render([CAPTAIN_FREE, SPECIALIST], { rows: [] })).not.toContain(
      translate('ar', 'operations.crew.pools.noSpecialistsFlagged'),
    );
  });
});
