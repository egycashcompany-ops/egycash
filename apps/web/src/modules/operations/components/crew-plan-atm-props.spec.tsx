// The ATM crew board's opt-in props on the shared crew pieces (docs/12-planning/atm-crew-board.md
// §10.4, §12.8; slice S5) — one case per prop, each read beside today's default:
//   · P1 the pool without its requirement icons (A5: «الجزء بتاع الفلاتر اللى فوق الاخصائيين والقادة
//     اللى تحت السيرش شيله بس سيب السيرش») — the search alone narrows it;
//   · P2 a slot of one (B1: «ان القادة واحد بس و أخصائي 1 يبقى 1 بس و أخصائي 2 يبقى 1 بس»);
//   · P3 the slot's list as the page hands it (B2's offer);
//   · P4 the screen scope `atm`: ATM's words for four shared keys, the day's facts, the read key;
//   · P5 the person's card without the Operations requirement flags, its phone behind `atmCrew.view`;
//   · the `scopedKey` call sites — the pool's and the slot list's empty lines, the swap window's slot
//     labels — in ATM's words under `CrewPlanScopeProvider value="atm"`, in CIT's by default.
// P6 (the swap's model) is driven in `lib/crew-swap-model.spec.ts`; this file draws its dialog half.
// P7 `byHand` on the row's colour (2026-12-08, «عاوز انا اللى احدد اللون … او محطش الوان خالص»):
//   only the colour picked on the row — no «لون النوع», «بدون لون» is null.
// §21 (RT-16, «احتياطي»): P9 one more role in its own tone and word, P8 a pool's tail under its own
//   heading, and P3's `extraLast`.
//
// The suite runs in node with no DOM (`vitest.config.ts`): the pieces are rendered to static markup,
// the hooks read through a probe, and the one hover card that cannot open here read as source.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type Locale,
  type MeDto,
  type OperationsCrewMemberDto,
  type OperationsCrewRequirementsDto,
} from '@ecms/contracts';
import type { ReactNode } from 'react';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { translate } from '../../../platform/localization/i18n';
import { formatNumber } from '../../../shared/lib/format';
import { EMPTY_POOL_QUERY, vehiclelessRow, type PlanPool, type PlanRow } from '../lib/crew-plan';
import { type PickOption } from '../lib/crew-picker';
import { type SwapModel, type SwapRules } from '../lib/crew-swap';
import { CrewPlanChip } from './CrewPlanChip';
import { PlanMemberCardBody } from './CrewPlanMemberCard';
import { CrewPlanPool } from './CrewPlanPools';
import { CrewPlanSlot } from './CrewPlanSlot';
import { useSlotPickerParts, type SlotPickerProps } from './CrewSlotPicker';
import { CrewSwapDialog } from './CrewSwapDialog';
import { CrewPlanExtraRoleProvider, type CrewPlanExtraRole } from './crew-plan-tone';
import { isColourChange, RowColourPicker, RowColourSwatches } from './CrewPlanControls';
import { PALETTE, rowColourChoices } from '../lib/type-colours';
import {
  ATM_WORD_KEYS,
  CrewPlanScopeProvider,
  crewReadKey,
  scopedKey,
  showsDayFacts,
  showsRequirementFlags,
  type CrewPlanScope,
} from './crew-plan-scope';

// The swap window's frame portals to `document.body` and moves the focus on the next frame: in
// node the portal is a plain child, and there are no frames.
(globalThis as Record<string, unknown>).document ??= { body: {} };
(globalThis as Record<string, unknown>).requestAnimationFrame ??= () => 0;
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const t = (key: string, vars?: Record<string, string>, locale: Locale = 'ar'): string =>
  translate(locale, key, vars);
const text = (html: string): string =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

const requirements = (
  over: Partial<OperationsCrewRequirementsDto>,
): OperationsCrewRequirementsDto => ({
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
  notes: null,
  version: 1,
  createdAt: '',
  updatedAt: '',
  ...over,
});

/** Invented people: a leader and a specialist, as the ATM page's adapter draws them. */
const person = (
  id: string,
  name: string,
  over: Partial<OperationsCrewRequirementsDto>,
): OperationsCrewMemberDto => ({
  employeeId: `e-${id}`,
  code: id,
  fullNameAr: name,
  status: 'active',
  jobTitle: null,
  phone: '01000000001',
  branchId: null,
  hasWeapon: false,
  hasLicense: false,
  hasTemporaryLicense: false,
  requirements: requirements(over),
  assignedVehicleId: null,
});
const LEADER = person('9100001', 'حسام عادل نبيل', { isCaptain: true });
const SPECIALIST = person('9200001', 'كريم سامي فوزي', { isSpecialist: true });
const MEMBERS: Record<string, OperationsCrewMemberDto> = {
  [LEADER.employeeId]: LEADER,
  [SPECIALIST.employeeId]: SPECIALIST,
};

const render = (
  node: ReactNode,
  {
    locale = 'ar',
    scope,
    permissions = ['operationsCrew.view', 'operationsCrew.plan'],
  }: { locale?: Locale; scope?: CrewPlanScope; permissions?: string[] } = {},
): string =>
  renderToStaticMarkup(
    <Provider
      store={configureStore({
        reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
        preloadedState: {
          locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
          auth: {
            me: {
              id: 'u1',
              permissions: Object.fromEntries(permissions.map((k) => [k, 'organization'])),
            } as unknown as MeDto,
            status: 'signedIn' as const,
          },
        },
      })}
    >
      <QueryClientProvider client={new QueryClient()}>
        {scope === undefined ? (
          node
        ) : (
          <CrewPlanScopeProvider value={scope}>{node}</CrewPlanScopeProvider>
        )}
      </QueryClientProvider>
    </Provider>,
  );

// ── P1 — the pool, its icon filters opt-out ────────────────────────────────────────────────────────

const pool = (
  over: Partial<Parameters<typeof CrewPlanPool>[0]> & { pool?: PlanPool } = {},
): JSX.Element => (
  <CrewPlanPool
    pool="captains"
    listed={[LEADER]}
    total={1}
    free={1}
    ready
    query={EMPTY_POOL_QUERY}
    onQueryChange={() => undefined}
    chips={{
      selected: null,
      dragging: null,
      canPlan: true,
      placedAt: () => null,
      onSelect: () => undefined,
      onDragStart: () => undefined,
      onDragEnd: () => undefined,
    }}
    drop={{ armed: false, over: false }}
    returnSelected={null}
    {...over}
  />
);

describe('P1 — `flagFilters={false}`: the pool keeps its search, without the requirement icons', () => {
  it('draws the icons by default (CIT), none with the prop off — the search box stays', () => {
    expect(render(pool())).toContain('data-pool-flag=');
    const html = render(pool({ flagFilters: false }));
    expect(html).not.toContain('data-pool-flag=');
    expect(html).not.toContain(`aria-label="${t('operations.crewPlan.pools.filters')}"`);
    expect(html).toContain('type="search"');
  });

  it('reads the search alone for «no match»: a flag left in the query narrows nothing', () => {
    const stale = { search: '', flags: ['hasWeapon' as const] };
    // CIT: a flag narrows, so an empty list is «no match».
    expect(text(render(pool({ listed: [], query: stale })))).toContain(
      t('operations.crewPlan.pools.noMatch'),
    );
    // Without the icons the flag is not a filter: the list is empty, not narrowed.
    const off = text(render(pool({ listed: [], query: stale, flagFilters: false })));
    expect(off).not.toContain(t('operations.crewPlan.pools.noMatch'));
    expect(off).toContain(t('operations.crewPlan.pools.empty.captains'));
    // The search still narrows.
    expect(
      text(render(pool({ listed: [], query: { search: 'حسام', flags: [] }, flagFilters: false }))),
    ).toContain(t('operations.crewPlan.pools.noMatch'));
  });

  it('says its empty line in the screen’s words: CIT’s by default, ATM’s under the atm scope', () => {
    for (const [name, atmKey] of [
      ['captains', 'atm.crew.pools.emptyLeaders'],
      ['specialists', 'atm.crew.pools.emptySpecialists'],
    ] as const) {
      const cit = text(render(pool({ pool: name, listed: [] })));
      expect(cit).toContain(t(`operations.crewPlan.pools.empty.${name}`));
      const atm = text(
        render(pool({ pool: name, listed: [], flagFilters: false }), { scope: 'atm' }),
      );
      expect(atm).toContain(t(atmKey));
      expect(atm).not.toContain(t(`operations.crewPlan.pools.empty.${name}`));
    }
  });
});

// §20 (docs/12-planning/atm-crew-board.md) — `emptyHint`: a pool empty because nobody is marked for
// it says why, and where to mark, in place of its empty line. Opt-in: without it, as before.
describe('`emptyHint` (§20): an empty pool says why, in place of its empty line', () => {
  const hint = <span data-test-pool-hint="true">تلميح تجريبي</span>;

  it('replaces the empty line when the pool lists nobody and nothing narrows it', () => {
    const html = render(pool({ listed: [], total: 0, emptyHint: hint }));
    expect(html).toContain('data-test-pool-hint="true"');
    expect(text(html)).not.toContain(t('operations.crewPlan.pools.empty.captains'));
    // Without it: the pool's own words, as before.
    const plain = render(pool({ listed: [], total: 0 }));
    expect(plain).not.toContain('data-test-pool-hint');
    expect(text(plain)).toContain(t('operations.crewPlan.pools.empty.captains'));
  });

  it('says nothing while the roster has not answered, and «no match» under a search', () => {
    expect(render(pool({ listed: [], total: 0, ready: false, emptyHint: hint }))).not.toContain(
      'data-test-pool-hint',
    );
    const searched = render(
      pool({ listed: [], total: 0, query: { search: 'حسام', flags: [] }, emptyHint: hint }),
    );
    expect(searched).not.toContain('data-test-pool-hint');
    expect(text(searched)).toContain(t('operations.crewPlan.pools.noMatch'));
    // A pool that lists people draws no hint.
    expect(render(pool({ emptyHint: hint }))).not.toContain('data-test-pool-hint');
  });
});

// ── P2 — a slot of one ─────────────────────────────────────────────────────────────────────────────

const slot = (
  seats: readonly OperationsCrewMemberDto[],
  over: Partial<Parameters<typeof CrewPlanSlot>[0]> = {},
): JSX.Element => (
  <CrewPlanSlot
    rowKey="van:v-1"
    rowName="ATM-T01"
    slot="captain"
    seats={seats.map((member) => ({ member, wrong: null, refused: false, seatedAt: null }))}
    canPlan
    selected={null}
    dragging={null}
    overDecision={null}
    decide={() => null}
    listOpen={false}
    onSelect={() => undefined}
    onRemove={() => undefined}
    onOpenList={() => undefined}
    onPlace={() => undefined}
    onDragStart={() => undefined}
    onDragEnd={() => undefined}
    {...over}
  />
);

describe('P2 — `capacity`: how many people the slot holds', () => {
  it('offers a «+» beside a seated chip with room (CIT’s two), none when the slot holds one', () => {
    expect(render(slot([LEADER]))).toContain('data-slot-add="true"');
    expect(render(slot([LEADER], { capacity: 1 }))).not.toContain('data-slot-add="true"');
    // Empty, a slot of one still opens its list.
    expect(render(slot([], { capacity: 1 }))).toContain('data-slot-pick="van:v-1|captain"');
  });

  it('names the leader’s slot in the screen’s words', () => {
    const cit = render(slot([]));
    expect(cit).toContain(`aria-label="${t('operations.crewPlan.columns.captain')} — ATM-T01"`);
    const atm = render(slot([], { capacity: 1 }), { scope: 'atm' });
    expect(atm).toContain(`aria-label="${t('atm.crew.columns.leader')} — ATM-T01"`);
  });
});

// ── P3 — the slot's list, as the page offers it ────────────────────────────────────────────────────

const Parts = (props: Omit<SlotPickerProps, 'anchor' | 'trigger'>): JSX.Element => {
  const parts = useSlotPickerParts(props);
  return (
    <div>
      {parts.head}
      {parts.offers}
      {parts.searchBox}
      {parts.list}
    </div>
  );
};

const LOOSE: PlanRow = { ...vehiclelessRow(1), key: 'loose:c-1', crewId: 'c-1' };
const picker = (
  over: Partial<Omit<SlotPickerProps, 'anchor' | 'trigger'>> = {},
  scope?: CrewPlanScope,
): string =>
  render(
    <Parts
      target={{ key: LOOSE.key, slot: 'captain' }}
      slotName={t('operations.crewPlan.columns.captain')}
      rowName="بدون سيارة (١)"
      sheet={false}
      members={[LEADER, SPECIALIST]}
      rows={[LOOSE]}
      ready
      seatLabel={() => null}
      onPick={() => undefined}
      onClose={() => undefined}
      {...over}
    />,
    scope === undefined ? {} : { scope },
  );

describe('P3 — `offer`: the page hands the slot its list and the roles it offers', () => {
  it('draws CIT’s list by default — the leader’s slot never offers a specialist-only', () => {
    const html = picker();
    expect(html).toContain(`data-pick-option="${LEADER.employeeId}"`);
    expect(html).not.toContain(`data-pick-option="${SPECIALIST.employeeId}"`);
    expect(html).toContain('data-picker-offers-role="captain"');
    expect(html).toContain('data-picker-offers-role="dual"');
  });

  // atm-crew-board.md §27 — «اسم الشهرة»: an ATM person carries one; a cash-transfer crew never does.
  it('draws a nickname after the code for whoever has one, and nothing for a crew without', () => {
    const called = { ...LEADER, nickname: 'أبو علي' };
    const html = picker({ members: [called, SPECIALIST] }, 'atm');
    expect(html.match(/data-pick-nickname="true"[^>]*>أبو علي</gu)).toHaveLength(1);
    expect(picker()).not.toContain('data-pick-nickname');
  });

  it('draws the injected list and roles instead — the search handed to it', () => {
    const asked: string[] = [];
    const options: PickOption[] = [LEADER, SPECIALIST].map((member) => ({
      member,
      section: 'free',
      seat: null,
      away: null,
      pickable: true,
    }));
    const html = picker({
      offer: {
        list: (search) => {
          asked.push(search);
          return { options, free: 7 };
        },
        roles: ['captain', 'specialist'],
      },
    });
    expect(asked).toEqual(['']);
    expect(html).toContain(`data-pick-option="${LEADER.employeeId}"`);
    expect(html).toContain(`data-pick-option="${SPECIALIST.employeeId}"`);
    // Leaders, then specialists — and no captain-specialist.
    const roles = [...html.matchAll(/data-picker-offers-role="([a-z]+)"/g)].map((m) => m[1]);
    expect(roles).toEqual(['captain', 'specialist']);
    expect(text(html)).toContain(
      t('operations.crewPlan.pools.free', { count: formatNumber(7, 'ar') }),
    );
  });

  it('says its empty line in the screen’s words: CIT’s by default, ATM’s for the leader’s slot', () => {
    const none = { list: () => ({ options: [], free: 0 }), roles: ['captain'] as const };
    expect(text(picker({ offer: none }))).toContain(t('operations.crewPlan.pools.empty.captains'));
    const atm = text(picker({ offer: none }, 'atm'));
    expect(atm).toContain(t('atm.crew.pools.emptyLeaders'));
    expect(atm).not.toContain(t('operations.crewPlan.pools.empty.captains'));
    const specialists = text(
      picker({ offer: none, target: { key: LOOSE.key, slot: 'specialist1' } }, 'atm'),
    );
    expect(specialists).toContain(t('atm.crew.pools.emptySpecialists'));
  });
});

// ── P4 — the screen scope `atm` ────────────────────────────────────────────────────────────────────

describe('P4 — the scope `atm`', () => {
  it('maps exactly the five keys of `ATM_WORDS`; every other key, and the other screens, as today', () => {
    expect(scopedKey('atm', 'operations.crewPlan.columns.captain')).toBe('atm.crew.columns.leader');
    expect(scopedKey('atm', 'operations.crewPlan.pools.empty.captains')).toBe(
      'atm.crew.pools.emptyLeaders',
    );
    expect(scopedKey('atm', 'operations.crewPlan.pools.empty.specialists')).toBe(
      'atm.crew.pools.emptySpecialists',
    );
    expect(scopedKey('atm', 'operations.crewPlan.viewOnly')).toBe('atm.crew.viewOnly');
    expect(scopedKey('atm', 'operations.crewPlan.pools.search')).toBe('atm.crew.pools.search');
    expect([...ATM_WORD_KEYS].sort()).toEqual(
      [
        'atm.crew.columns.leader',
        'atm.crew.pools.emptyLeaders',
        'atm.crew.pools.emptySpecialists',
        'atm.crew.pools.search',
        'atm.crew.viewOnly',
      ].sort(),
    );
    // Shared as they are: the specialists' slots, the seat words, a standing-crew word.
    for (const key of [
      'operations.crewPlan.columns.specialist1',
      'operations.crewPlan.columns.specialist2',
      'operations.crewPlan.card.seat',
      'operations.crewPlan.pools.dropBack',
    ]) {
      expect(scopedKey('atm', key)).toBe(key);
    }
    // The board and the standing crew read as before.
    expect(scopedKey('board', 'operations.crewPlan.columns.captain')).toBe(
      'operations.crewPlan.columns.captain',
    );
    expect(scopedKey('standing', 'operations.crewPlan.columns.captain')).toBe(
      'operations.crewPlan.columns.captain',
    );
    expect(scopedKey('standing', 'operations.crewPlan.viewOnly')).toBe(
      'operations.standingCrew.viewOnly',
    );
  });

  it('shows the day’s facts on atm as on the board; the requirement flags everywhere but atm', () => {
    expect(showsDayFacts('atm')).toBe(true);
    expect(showsDayFacts('board')).toBe(true);
    expect(showsDayFacts('standing')).toBe(false);
    expect(showsRequirementFlags('atm')).toBe(false);
    expect(showsRequirementFlags('board')).toBe(true);
    expect(showsRequirementFlags('standing')).toBe(true);
  });

  it('reads a person’s phone with ATM’s view key on atm, with Operations’ elsewhere', () => {
    expect(crewReadKey('atm')).toBe('atmCrew.view');
    expect(crewReadKey('board')).toBe('operationsCrew.view');
    expect(crewReadKey('standing')).toBe('operationsCrew.view');
  });
});

// ── P5 — the person's card ─────────────────────────────────────────────────────────────────────────

describe('P5 — the person’s card on atm', () => {
  const holds = t('operations.crew.requirements.holds');

  it('says what he holds on the board, and not on atm', () => {
    const body = <PlanMemberCardBody member={LEADER} mayReadCrew seat={null} />;
    expect(text(render(body))).toContain(holds);
    expect(text(render(body, { scope: 'standing' }))).toContain(holds);
    const atm = text(render(body, { scope: 'atm' }));
    expect(atm).not.toContain(holds);
    expect(atm).not.toContain(t('operations.crew.flag.carriesNothing'));
    // The rest of the card is the board's: the role, the facts, the seat line.
    expect(atm).toContain(t('operations.crewPlan.role.captain'));
    expect(atm).toContain(t('operations.crewPlan.card.seat'));
  });

  it('says «اسم الشهرة» of a person who has one (§27), and nothing of it for anybody else', () => {
    const called = { ...LEADER, nickname: 'أبو تجربة' };
    const html = render(<PlanMemberCardBody member={called} mayReadCrew seat={null} />, {
      scope: 'atm',
    });
    expect(html).toContain('data-plan-member-nickname="true">أبو تجربة<');
    expect(text(html)).toContain(t('atm.crewRoles.columns.nickname'));
    // A cash-transfer person carries none, so their card is what it was.
    for (const scope of ['board', 'standing', 'atm'] as const) {
      const plain = render(<PlanMemberCardBody member={LEADER} mayReadCrew seat={null} />, {
        scope,
      });
      expect(plain).not.toContain('data-plan-member-nickname');
      expect(text(plain)).not.toContain(t('atm.crewRoles.columns.nickname'));
    }
  });

  it('keeps the attendance line on atm (the day’s facts)', () => {
    const html = render(
      <PlanMemberCardBody
        member={LEADER}
        mayReadCrew
        seat={null}
        attendance={
          <>
            <dt>attendance</dt>
            <dd>line</dd>
          </>
        }
      />,
      { scope: 'atm' },
    );
    expect(html).toContain('<dt>attendance</dt>');
  });

  it('asks the screen’s read key for the phone (the card opens on a hover, so read as source)', () => {
    const card = read('./CrewPlanMemberCard.tsx');
    expect(card).toContain('mayReadCrew={can(crewReadKey(scope))}');
    expect(card).not.toContain("can('operationsCrew.view')");
    expect(card).toContain('{showsRequirementFlags(scope) && (');
  });
});

// ── The swap window's slot labels ──────────────────────────────────────────────────────────────────

const van = (code: string, over: Partial<PlanRow> = {}): PlanRow => ({
  key: `van:v-${code}`,
  vehicleId: `v-${code}`,
  vehicleCode: code,
  onRoster: true,
  crewId: `crew-${code}`,
  drivers: [],
  slots: { captain: [], specialist1: [], specialist2: [] },
  direction: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  notes: null,
  ...over,
});
const A = van('ATM-T01', {
  slots: { captain: [LEADER.employeeId], specialist1: [SPECIALIST.employeeId], specialist2: [] },
  direction: 'التجمع الخامس',
});
const B = van('ATM-T02');
const RULES: SwapRules = {
  roleOf: (id) => (id === LEADER.employeeId ? 'captain' : 'specialist'),
  awayOf: () => null,
  typeMayGo: () => true,
};
const swap = (scope?: CrewPlanScope): string =>
  render(
    <CrewSwapDialog
      aKey={A.key}
      rows={[A, B]}
      rowName={(row) => row.vehicleCode ?? '—'}
      member={(id) => MEMBERS[id] ?? LEADER}
      rules={RULES}
      shiftTypes={[]}
      colourName={(colour) => colour}
      locale="ar"
      onApply={() => undefined}
      onClose={() => undefined}
      initial={{ bKey: B.key }}
    />,
    scope === undefined ? {} : { scope },
  );

describe('the swap window names the leader’s slot in the screen’s words', () => {
  it('«قائد الطاقم» by default, «القائد» under the atm scope — the specialists’ slots shared', () => {
    const cit = text(swap());
    expect(cit).toContain(t('operations.crewPlan.columns.captain'));
    const atm = swap('atm');
    expect(text(atm)).toContain(t('atm.crew.columns.leader'));
    expect(text(atm)).not.toContain(t('operations.crewPlan.columns.captain'));
    // The person's box says the slot too.
    expect(atm).toContain(
      `aria-label="${t('operations.crewPlan.swap.item', {
        item: `${LEADER.fullNameAr} — ${t('atm.crew.columns.leader')}`,
        to: 'ATM-T02',
      })}"`,
    );
    expect(text(atm)).toContain(t('operations.crewPlan.columns.specialist1'));
  });
});

// ── P6 — the swap window draws the model's fields ──────────────────────────────────────────────────

/** A row of a board that adds a field of its own — the ATM board's «القطاع». */
type SectorRow = PlanRow & { sectorId: string | null };
const SECTOR_NAMES: Record<string, string> = { 'sec-east': 'شرق القاهرة' };
const ATM_LIKE: SwapModel<SectorRow> = {
  capacity: 1,
  fits: (role, slot) => slot === 'captain' || role !== 'captain',
  fields: ['sectorId', 'direction', 'plannedTime', 'shiftTypeId', 'rowColour'],
};

describe('P6 — `model` and `fieldWords`: the swap window lists the board’s own fields', () => {
  const notes = t('operations.crewPlan.columns.notes');

  it('lists CIT’s five by default, «ملاحظات» among them', () => {
    expect(text(swap())).toContain(notes);
  });

  it('lists the model’s fields — «القطاع» named by the page’s words, no «ملاحظات»', () => {
    const html = render(
      <CrewSwapDialog
        aKey={A.key}
        rows={[
          { ...A, sectorId: 'sec-east' },
          { ...B, sectorId: null },
        ]}
        rowName={(row) => row.vehicleCode ?? '—'}
        member={(id) => MEMBERS[id] ?? LEADER}
        rules={RULES}
        shiftTypes={[]}
        colourName={(colour) => colour}
        locale="ar"
        onApply={() => undefined}
        onClose={() => undefined}
        initial={{ bKey: B.key }}
        model={ATM_LIKE}
        fieldWords={{
          sectorId: { label: 'القطاع', text: (id) => SECTOR_NAMES[id] ?? '—' },
        }}
      />,
      { scope: 'atm' },
    );
    expect(html).toContain('data-swap-item="field:sectorId"');
    expect(html).toContain(
      `aria-label="${t('operations.crewPlan.swap.item', {
        item: 'القطاع: شرق القاهرة',
        to: 'ATM-T02',
      })}"`,
    );
    // The sector by its name — never its id; and no notes, which the ATM board does not have.
    expect(html).not.toContain('sec-east');
    expect(text(html)).not.toContain(notes);
    // The model's order: the sector before the direction.
    expect(html.indexOf('data-swap-item="field:sectorId"')).toBeLessThan(
      html.indexOf('data-swap-item="field:direction"'),
    );
  });
});

describe('P7 — `byHand`: a row takes only the colour picked on it', () => {
  const NONE_WORD = t('operations.crewPlan.colour.none');
  const swatches = (value: 'sky' | 'none' | null, byHand?: boolean): string =>
    render(
      <RowColourSwatches
        value={value}
        typeColour="rose"
        hasType
        choices={rowColourChoices(PALETTE, value)}
        wornBy={() => ['صيانة']}
        {...(byHand === undefined ? {} : { byHand })}
        onPick={() => undefined}
      />,
    );
  const picker = (value: 'sky' | 'none' | null, byHand?: boolean): string =>
    render(
      <RowColourPicker
        rowKey="van:v-1"
        value={value}
        typeColour="rose"
        hasType
        choices={rowColourChoices(PALETTE, value)}
        wornBy={() => ['صيانة']}
        catalog="ready"
        onRetry={() => undefined}
        disabled={false}
        {...(byHand === undefined ? {} : { byHand })}
        onChange={() => undefined}
      />,
    );
  const offs = (html: string): string[] =>
    [...html.matchAll(/data-colour="(type|none)"/g)].map((m) => m[1] ?? '');

  it('by default the CIT board’s three states stay: «لون النوع» and «بدون لون» first', () => {
    expect(offs(swatches(null))).toEqual(['type', 'none']);
    // null draws the type's colour, dashed.
    const auto = picker(null);
    expect(auto).toContain('data-colour-source="type"');
    expect(auto).toContain('data-colour-shown="rose"');
    expect(auto).toContain('data-colour-value="type"');
  });

  it('by hand: no «لون النوع»; null is «بدون لون», drawn as no colour over the type’s', () => {
    expect(offs(swatches(null, true))).toEqual(['none']);
    const html = picker(null, true);
    expect(html).toContain('data-colour-source="none"');
    expect(html).toContain('data-colour-value="none"');
    expect(html).not.toContain('data-colour-shown="rose"');
    // Its name — its label and tip — says «بدون لون».
    expect(html).toContain(NONE_WORD);
  });

  it('by hand: «بدون لون» is pressed for null and for a row saved as `none`, and only then', () => {
    const pressed = (html: string) =>
      /data-colour="none"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-colour="none"/.test(
        html,
      );
    expect(pressed(swatches(null, true))).toBe(true);
    expect(pressed(swatches('none', true))).toBe(true);
    expect(pressed(swatches('sky', true))).toBe(false);
  });

  it('by hand: a swatch names its colour alone — not the types wearing it', () => {
    const html = swatches(null, true);
    expect(html).not.toContain('صيانة');
    expect(swatches(null)).toContain('صيانة');
  });

  it('by hand: «بدون لون» on a row saved as `none` changes nothing — nothing to save', () => {
    expect(isColourChange('none', null, true)).toBe(false);
    expect(isColourChange(null, null, true)).toBe(false);
    expect(isColourChange('sky', null, true)).toBe(true);
    expect(isColourChange('none', 'sky', true)).toBe(true);
    // The CIT board's three states: «لون النوع» (null) over «بدون لون» (`none`) is a change.
    expect(isColourChange('none', null)).toBe(true);
    expect(isColourChange('sky', 'sky')).toBe(false);
  });

  it('the picker asks `isColourChange` before it changes the row (read as source: nothing clicks here)', () => {
    const source = read('./CrewPlanControls.tsx');
    const picker = source.slice(source.indexOf('export const RowColourPicker = '));
    const pick = picker.slice(picker.indexOf('const pick = '), picker.indexOf('const none = '));
    expect(pick).toContain('if (isColourChange(value, next, byHand)) onChange(next);');
    expect(pick).not.toContain('next !== value');
  });
});

// ── P9 — one more role drawn in its own tone (§21, RT-16) ──────────────────────────────────────────
// The ATM board's «احتياطي»: a reserve reaches these pieces as a «قائد» (`isCaptain`), and the page
// says who he is through `CrewPlanExtraRoleProvider` — his tone, his word, his held ring's words.
// CIT passes nothing, so every piece draws as today.

const RESERVE = person('9300001', 'ماجد رفعت شكري', { isCaptain: true });
const EXTRA: CrewPlanExtraRole = {
  has: (employeeId) => employeeId === RESERVE.employeeId,
  look: {
    fill: 'test-extra-fill',
    pale: 'test-extra-pale',
    flat: 'test-extra-flat',
    dot: 'test-extra-dot',
    mark: 'test-extra-mark',
    pill: 'test-extra-pill',
  },
  wordKey: 'atm.crewRoles.role.reserve',
  heldKey: 'atm.crew.wrongSlot.held.reserve',
};
const extra = (node: ReactNode): JSX.Element => (
  <CrewPlanExtraRoleProvider value={EXTRA}>{node}</CrewPlanExtraRoleProvider>
);
const word = t('atm.crewRoles.role.reserve');

const chip = (
  member: OperationsCrewMemberDto,
  over: Partial<Parameters<typeof CrewPlanChip>[0]> = {},
): JSX.Element => (
  <CrewPlanChip
    member={member}
    variant="pool"
    selected={false}
    dragging={false}
    canPlan
    onSelect={() => undefined}
    onRemove={() => undefined}
    onDragStart={() => undefined}
    onDragEnd={() => undefined}
    {...over}
  />
);
/** The opening tag of the chip of one person. */
const chipTag = (html: string, member: OperationsCrewMemberDto): string =>
  new RegExp(`<div[^>]*data-crew-chip="${member.employeeId}"[^>]*>`).exec(html)?.[0] ?? '';
/** The chip's button's accessible name. */
const chipName = (html: string): string =>
  /data-cell-control="chip"[^>]*aria-label="([^"]*)"|aria-label="([^"]*)"[^>]*data-cell-control="chip"/u
    .exec(html)
    ?.slice(1)
    .find((one) => one !== undefined) ?? '';

describe('P9 — `CrewPlanExtraRoleProvider`: one more role, in its own tone and word', () => {
  it('absent (CIT): every chip as today — the role’s own fill, no tone mark', () => {
    const html = render(chip(RESERVE));
    expect(chipTag(html, RESERVE)).toContain('data-role="captain"');
    expect(chipTag(html, RESERVE)).not.toContain('data-role-tone');
    expect(chipTag(html, RESERVE)).toContain('bg-emerald-600');
    expect(chipName(html)).not.toContain(word);
  });

  it('present: the extra look and word for `has` only — a leader keeps his', () => {
    const html = render(extra(chip(RESERVE)));
    const tag = chipTag(html, RESERVE);
    expect(tag).toContain('data-role-tone="extra"');
    expect(tag).toContain('test-extra-fill');
    expect(tag).not.toContain('bg-emerald-600');
    // Still CIT's captain to every rule that reads the role.
    expect(tag).toContain('data-role="captain"');
    const leader = render(extra(chip(LEADER)));
    expect(chipTag(leader, LEADER)).not.toContain('data-role-tone');
    expect(chipTag(leader, LEADER)).toContain('bg-emerald-600');
  });

  it('the chip’s accessible name ends « — {word}» — plain, in a wrong slot, and away', () => {
    expect(chipName(render(extra(chip(RESERVE))))).toMatch(new RegExp(` — ${word}$`, 'u'));
    const wrong = render(
      extra(
        chip(RESERVE, {
          variant: 'seat',
          wrongSlot: { why: 'notSpecialist', badge: 'ب', reason: 'سبب تجريبي' },
        }),
      ),
    );
    expect(chipName(wrong)).toMatch(new RegExp(`سبب تجريبي — ${word}$`, 'u'));
    const away = render(extra(chip({ ...RESERVE, availability: 'absent' })));
    expect(chipTag(away, RESERVE)).toContain('test-extra-pale');
    expect(chipName(away)).toMatch(new RegExp(` — ${word}$`, 'u'));
  });

  it('a seated chip’s ✕ sits on the extra flat tone', () => {
    const html = render(extra(chip(RESERVE, { variant: 'seat' })));
    expect(html).toMatch(
      /data-chip-actions="true"[^>]*test-extra-flat|test-extra-flat[^>]*data-chip-actions/u,
    );
  });

  it('the card: the pill in the extra tone and word; `data-plan-member-role` still CIT’s', () => {
    const plain = render(<PlanMemberCardBody member={RESERVE} mayReadCrew seat={null} />);
    expect(plain).not.toContain('data-role-tone');
    expect(text(plain)).toContain(t('operations.crewPlan.role.captain'));
    const html = render(extra(<PlanMemberCardBody member={RESERVE} mayReadCrew seat={null} />));
    expect(html).toContain('data-plan-member-card="captain"');
    expect(html).toMatch(
      /data-plan-member-role="captain"[^>]*data-role-tone="extra"|data-role-tone="extra"[^>]*data-plan-member-role="captain"/u,
    );
    expect(html).toContain('test-extra-pill');
    expect(text(html)).toContain(word);
  });

  it('a held ring says `heldKey` for `notSpecialist`; anybody else keeps today’s words', () => {
    const held = (member: OperationsCrewMemberDto): JSX.Element => (
      <CrewPlanSlot
        rowKey="van:v-1"
        rowName="ATM-T01"
        slot="specialist1"
        seats={[{ member, wrong: 'notSpecialist', refused: false, seatedAt: null }]}
        canPlan
        selected={null}
        dragging={null}
        overDecision={null}
        decide={() => null}
        listOpen={false}
        onSelect={() => undefined}
        onRemove={() => undefined}
        onOpenList={() => undefined}
        onPlace={() => undefined}
        onDragStart={() => undefined}
        onDragEnd={() => undefined}
        capacity={1}
      />
    );
    expect(render(extra(held(RESERVE)))).toContain(t('atm.crew.wrongSlot.held.reserve'));
    const leader = render(extra(held(LEADER)));
    expect(leader).not.toContain(t('atm.crew.wrongSlot.held.reserve'));
    expect(leader).toContain(t('operations.crewPlan.wrongSlot.held.notSpecialist'));
    expect(render(held(RESERVE))).not.toContain(t('atm.crew.wrongSlot.held.reserve'));
  });

  it('the slot list’s avatar takes the extra mark', () => {
    const options: PickOption[] = [RESERVE, LEADER].map((member) => ({
      member,
      section: 'free',
      seat: null,
      away: null,
      pickable: true,
    }));
    const offer = { list: () => ({ options, free: 2 }), roles: ['captain'] as const };
    expect(picker({ offer })).not.toContain('test-extra-mark');
    const html = render(
      extra(
        <Parts
          target={{ key: LOOSE.key, slot: 'captain' }}
          slotName={t('atm.crew.columns.leader')}
          rowName="بدون سيارة (١)"
          sheet={false}
          members={[LEADER, RESERVE]}
          rows={[LOOSE]}
          ready
          seatLabel={() => null}
          onPick={() => undefined}
          onClose={() => undefined}
          offer={offer}
        />,
      ),
    );
    expect(html.match(/test-extra-mark/gu)).toHaveLength(1);
  });

  it('«تبديل»’s dot takes the extra dot', () => {
    const rows = [
      van('ATM-T01', {
        slots: { captain: [RESERVE.employeeId], specialist1: [], specialist2: [] },
      }),
      van('ATM-T02'),
    ];
    const dialog = (
      <CrewSwapDialog
        aKey={rows[0]?.key ?? ''}
        rows={rows}
        rowName={(row) => row.vehicleCode ?? '—'}
        member={() => RESERVE}
        rules={{ roleOf: () => 'captain', awayOf: () => null, typeMayGo: () => true }}
        shiftTypes={[]}
        colourName={(colour) => colour}
        locale="ar"
        onApply={() => undefined}
        onClose={() => undefined}
        initial={{ bKey: rows[1]?.key ?? '' }}
      />
    );
    expect(render(dialog)).not.toContain('test-extra-dot');
    expect(render(extra(dialog))).toContain('test-extra-dot');
  });
});

// ── P8 — a pool's tail under its own heading (§21, RT-10) ──────────────────────────────────────────

describe('P8 — `tail`: more people after `listed`, under a heading of their own', () => {
  const heading = 'الاحتياطي · ١';

  it('absent: the pool as today', () => {
    const html = render(pool());
    expect(html).not.toContain('data-plan-pool-tail');
  });

  it('present: the tail after `listed`, under its heading, with P9’s dot', () => {
    const html = render(extra(pool({ tail: { heading, listed: [RESERVE] } })));
    expect(html).toContain('data-plan-pool-tail="true"');
    expect(text(html)).toContain(heading);
    expect(html.indexOf(`data-crew-chip="${LEADER.employeeId}"`)).toBeLessThan(
      html.indexOf('data-plan-pool-tail'),
    );
    expect(html.indexOf('data-plan-pool-tail')).toBeLessThan(
      html.indexOf(`data-crew-chip="${RESERVE.employeeId}"`),
    );
    expect(html).toContain('test-extra-dot');
    // Without P9, no dot.
    expect(render(pool({ tail: { heading, listed: [RESERVE] } }))).not.toContain('test-extra-dot');
  });

  it('the empty line and `emptyHint` only when both parts are empty', () => {
    const hint = <span data-test-pool-hint="true">تلميح تجريبي</span>;
    const tailOnly = render(
      pool({ listed: [], total: 1, emptyHint: hint, tail: { heading, listed: [RESERVE] } }),
    );
    expect(tailOnly).not.toContain('data-test-pool-hint');
    expect(text(tailOnly)).not.toContain(t('operations.crewPlan.pools.empty.captains'));
    const searched = render(
      pool({
        listed: [],
        total: 1,
        query: { search: 'ماجد', flags: [] },
        tail: { heading, listed: [RESERVE] },
      }),
    );
    expect(text(searched)).not.toContain(t('operations.crewPlan.pools.noMatch'));
    const both = render(
      pool({ listed: [], total: 0, emptyHint: hint, tail: { heading, listed: [] } }),
    );
    expect(both).toContain('data-test-pool-hint');
  });
});

// ── P3 — `extraLast`: «ثم {word}» at the end of the strip (§21, RT-12) ─────────────────────────────

describe('P3 — `offer.extraLast`', () => {
  const offer = (extraLast?: boolean) => ({
    list: () => ({ options: [], free: 0 }),
    roles: ['captain', 'specialist'] as const,
    ...(extraLast === undefined ? {} : { extraLast }),
  });
  const strip = (html: string): string =>
    /<div[^>]*data-picker-offers=[\s\S]*?<\/div>/u.exec(html)?.[0] ?? '';

  const parts = (extraLast?: boolean): string =>
    render(
      extra(
        <Parts
          target={{ key: LOOSE.key, slot: 'captain' }}
          slotName={t('atm.crew.columns.leader')}
          rowName="بدون سيارة (١)"
          sheet={false}
          members={[]}
          rows={[LOOSE]}
          ready
          seatLabel={() => null}
          onPick={() => undefined}
          onClose={() => undefined}
          offer={offer(extraLast)}
        />,
      ),
    );

  it('absent or false: the strip as today', () => {
    expect(strip(parts())).not.toContain('data-picker-offers-extra');
    expect(strip(parts(false))).not.toContain('data-picker-offers-extra');
    expect(strip(picker({ offer: offer(true) }))).not.toContain('data-picker-offers-extra');
  });

  it('true: ends «ثم {word}» with P9’s dot', () => {
    const html = parts(true);
    expect(html).toContain('data-picker-offers-extra="true"');
    const after = text(html.slice(html.indexOf('data-picker-offers-role="specialist"')));
    expect(after).toContain(`${t('operations.crewPlan.picker.then')} ${word}`);
    expect(html).toContain('test-extra-dot');
  });
});
