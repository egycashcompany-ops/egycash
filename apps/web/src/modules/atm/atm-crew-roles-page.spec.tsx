// «القادة والأخصائيون» — the roles screen (docs/12-planning/atm-crew-board.md §9, §10.1, §10.13,
// §12.7; B3 «وعاوز شاشة اقدر احدد برضو هو اخصائى ولا قائد», D9, DA-13). The suite runs in node with no
// DOM, as the module's other page specs: the page is read as source — what it declares and asks —
// and server-rendered on a seeded cache — what it draws. The press's hook is driven through a probe
// over a mocked API. Every id, code and name below is invented.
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
  ATM_CREW_NICKNAME_MAX,
  type AtmCrewContextDto,
  type AtmCrewRolePersonDto,
  type AtmCrewRolesDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../../platform/localization/i18n';
import { ApiError } from '../../shared/lib/api-client';
import * as api from './api/crew-api';
import {
  atmCrewBoardKey,
  atmCrewContextKey,
  atmCrewRolesKey,
  atmCrewKeys,
  useSetAtmCrewNickname,
  useSetAtmCrewRole,
} from './api/crew-queries';
import { atmLeaderOptionsKey } from './api/atm-queries';
import {
  AtmCrewRolesPage,
  NicknameBox,
  crewRoleCounts,
  crewRolesShown,
  roleStep,
} from './pages/AtmCrewRolesPage';
import { withReaderDigits } from '../../shared/lib/reader-digits-fixture';

vi.mock('./api/crew-api', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  setAtmCrewRole: vi.fn(),
  setAtmCrewNickname: vi.fn(),
}));

const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const PAGE = read('./pages/AtmCrewRolesPage.tsx');
const API = read('./api/crew-api.ts');

const t = (key: string, params?: Record<string, string | number>, locale: Locale = 'ar'): string =>
  translate(locale, key, params);

const BRANCH = 'b7000000000000000000a001';
const OTHER = 'b7000000000000000000a002';
const L1 = 'e7000000000000000000a001';
const S1 = 'e7000000000000000000a002';
const U1 = 'e7000000000000000000a003';
const R1 = 'e7000000000000000000a004';

const BRANCH_NAME = { ar: 'فرع تجريبي', en: 'Test branch' };

const rolePerson = (
  employeeId: string,
  over: Partial<AtmCrewRolePersonDto> = {},
): AtmCrewRolePersonDto => ({
  employeeId,
  code: `9100${employeeId.slice(-1)}`,
  fullNameAr: `موظف تجريبي ${employeeId.slice(-1)}`,
  nickname: null,
  jobTitle: { id: 'j7000000000000000000a001', name: { ar: 'وظيفة تجريبية', en: 'Test title' } },
  role: 'specialist',
  roleRecorded: true,
  ...over,
});

const PEOPLE: AtmCrewRolePersonDto[] = [
  rolePerson(L1, { role: 'leader', fullNameAr: 'موظف تجريبي أول' }),
  rolePerson(S1, { fullNameAr: 'موظف تجريبي ثان', jobTitle: null }),
  rolePerson(U1, { fullNameAr: 'موظف تجريبي ثالث', roleRecorded: false }),
];

const rolesOf = (over: Partial<AtmCrewRolesDto> = {}): AtmCrewRolesDto => ({
  branch: { id: BRANCH, name: BRANCH_NAME },
  canPlan: true,
  peopleSource: 'configured',
  people: PEOPLE,
  ...over,
});

const ONE_BRANCH: AtmCrewContextDto = {
  branches: [{ id: BRANCH, name: BRANCH_NAME, canPlan: true }],
  defaultBranchId: BRANCH,
};
const SEVERAL: AtmCrewContextDto = {
  branches: [
    { id: BRANCH, name: BRANCH_NAME, canPlan: true },
    { id: OTHER, name: { ar: 'فرع تجريبي آخر', en: 'Other test branch' }, canPlan: false },
  ],
  // The server's default (§19): here the caller's own branch, the second listed.
  defaultBranchId: OTHER,
};

const me = (permissions: readonly string[]): MeDto =>
  ({
    id: 'u-1',
    permissions: Object.fromEntries(permissions.map((key) => [key, 'organization'])),
  }) as unknown as MeDto;
const PLANNER = ['atmCrew.view', 'atmCrew.plan', 'atmSettings.manage'];

const render = (
  options: {
    roles?: Partial<AtmCrewRolesDto>;
    /** The branch whose list is answered (the page asks only the branch it opens on). */
    rolesBranch?: string;
    context?: AtmCrewContextDto;
    permissions?: readonly string[];
    query?: string;
    locale?: Locale;
  } = {},
): string => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  qc.setQueryData(atmCrewContextKey(), options.context ?? ONE_BRANCH);
  qc.setQueryData(atmCrewRolesKey(options.rolesBranch ?? BRANCH), rolesOf(options.roles));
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
        <MemoryRouter initialEntries={[`/atm/crew-roles${options.query ?? ''}`]}>
          <Routes>
            <Route path="/atm/crew-roles" element={<AtmCrewRolesPage />} />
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

/** Whether an opening tag carries the `disabled` attribute (not a `disabled:` class). */
const DISABLED = / disabled=""/u;

/** The body rows' person ids, in order. */
const rowIds = (html: string): string[] =>
  [...html.matchAll(/data-atm-crew-role="([^"]+)"/gu)].map((m) => m[1] as string);

describe('the page as source', () => {
  it('declares what it remembers, in the page itself (§10.1 step 3)', () => {
    expect(PAGE).toContain("const REMEMBERED_FILTERS = ['branch', 'q'] as const;");
    expect(PAGE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('asks the context first, then the branch it offered — the board’s rule (§10.1)', () => {
    expect(PAGE).toContain('const context = useAtmCrewContext();');
    expect(PAGE).toContain("pickBoardBranch(sp.get('branch'), context.data)");
    expect(PAGE).toContain('useAtmCrewRoles(branch)');
    expect(API).toContain('buildQuery({ branchId })');
  });

  it('sends the branch it shows with every press, through the optimistic hook', () => {
    expect(PAGE).toContain('useSetAtmCrewRole()');
    expect(PAGE).toContain('body: { branchId: branch, role }');
    expect(API).toMatch(
      /put<AtmCrewRolePersonDto>\(`\$\{ROLES\}\/\$\{encodeURIComponent\(employeeId\)\}`, body\)/u,
    );
  });

  it('says the view-only words in ATM’s scope', () => {
    expect(PAGE).toContain('<CrewPlanScopeProvider value="atm">');
    expect(PAGE).toContain('ViewOnlyMark');
  });
});

describe('«الفرع» (§10.1, DA-22)', () => {
  it('is the toolbar’s first control: one branch offered shows its name, disabled', () => {
    const html = render();
    const bar = html.slice(html.indexOf('data-atm-crew-roles-bar="true"'));
    const select = bar.indexOf('data-crew-branch="true"');
    expect(select).toBeGreaterThan(-1);
    expect(select).toBeLessThan(bar.indexOf('data-atm-crew-roles-search="true"'));
    expect(tagOf(html, 'data-crew-branch="true"')).toMatch(DISABLED);
    expect(html).toContain(`<option value="${BRANCH}" selected="">${BRANCH_NAME.ar}</option>`);
  });

  it('several offered: a list to switch; the address’s branch, when offered, wins', () => {
    const chosen = render({ context: SEVERAL, query: `?branch=${BRANCH}` });
    expect(tagOf(chosen, 'data-crew-branch="true"')).not.toMatch(DISABLED);
    expect(chosen).toContain('فرع تجريبي آخر');
    expect(chosen).toContain(`<option value="${BRANCH}" selected="">${BRANCH_NAME.ar}</option>`);
    expect(chosen).toContain('data-atm-crew-roles-table');
  });

  it('several offered, no branch in the address: opens at once on the default, its list drawn (§19)', () => {
    const html = render({ context: SEVERAL, rolesBranch: OTHER });
    expect(html).toContain('data-atm-crew-roles-table');
    expect(html).toContain('موظف تجريبي أول');
    expect(html).not.toContain('data-crew-branch-prompt');
    expect(html).not.toContain(t('atm.crew.branchSelect'));
    // «الفرع» stays open to switch, the default chosen in it.
    expect(tagOf(html, 'data-crew-branch="true"')).not.toMatch(DISABLED);
    expect(html).toContain(`<option value="${OTHER}" selected="">فرع تجريبي آخر</option>`);
  });

  it('an answer that names no default: the first branch «الفرع» lists, never a choice', () => {
    const html = render({ context: { ...SEVERAL, defaultBranchId: null } });
    expect(html).toContain('data-atm-crew-roles-table');
    expect(html).not.toContain('data-crew-branch-prompt');
    expect(html).toContain(`<option value="${BRANCH}" selected="">${BRANCH_NAME.ar}</option>`);
  });

  it('none in reach — one line, and nothing more is asked', () => {
    const html = render({ context: { branches: [], defaultBranchId: null } });
    expect(html).toContain(t('atm.crew.branchNone'));
    expect(html).not.toContain('data-atm-crew-roles-table');
  });
});

describe('the table (§10.13)', () => {
  it('has «م», «الكود», «الاسم», «اسم الشهرة», «الوظيفة», «الدور», in that order', () => {
    const html = render();
    const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
    const headers = [...head.matchAll(/<th\b[^>]*>([^]*?)<\/th>/gu)]
      .map((m) => (m[1] ?? '').replace(/<[^>]+>/gu, '').trim())
      .filter((word) => word !== '');
    expect(headers).toEqual(['م', 'الكود', 'الاسم', 'اسم الشهرة', 'الوظيفة', 'الدور']);
    expect(rowIds(html)).toEqual([L1, S1, U1]);
  });

  // §21 (RT-13): «وانا احدد قائد ولا اخصائى ولا احتياطى»; §26: «عاوز يبقى فيه اوبشن رابع انه ليس ضمن
  // التشغيله» — four options.
  it('the role is a four-option toggle, «قائد» / «أخصائي» / «احتياطي» / «ليس ضمن التشغيلة», the person’s own checked', () => {
    const html = render();
    expect(tagOf(html, `data-atm-crew-role="${L1}"`)).toContain('role="radiogroup"');
    const leader = html.slice(html.indexOf(`data-atm-crew-role="${L1}"`));
    expect(tagOf(leader, 'data-role-option="leader"')).toContain('aria-checked="true"');
    expect(tagOf(leader, 'data-role-option="specialist"')).toContain('aria-checked="false"');
    expect(tagOf(leader, 'data-role-option="leader"')).toContain('role="radio"');
    expect(tagOf(leader, 'data-role-option="reserve"')).toContain('aria-checked="false"');
    expect(leader).toContain(`>${t('atm.crewRoles.role.leader')}<`);
    expect(leader).toContain(`>${t('atm.crewRoles.role.specialist')}<`);
    expect(leader).toContain(`>${t('atm.crewRoles.role.reserve')}<`);
    const options = leader.slice(0, leader.indexOf('</tr>')).match(/data-role-option="\w+"/gu);
    expect(options).toEqual(
      ['leader', 'specialist', 'reserve', 'notInCrew'].map((one) => `data-role-option="${one}"`),
    );
    expect(leader).toContain('>ليس ضمن التشغيلة<');
    const specialist = html.slice(html.indexOf(`data-atm-crew-role="${S1}"`));
    expect(tagOf(specialist, 'data-role-option="specialist"')).toContain('aria-checked="true"');
  });

  // §26 — listed still, or nobody could bring them back; no role checked, and counted apart.
  it('somebody not in the crew: listed, the fourth checked and nothing else, not «لم يُحدَّد بعد»', () => {
    const people = [...PEOPLE, rolePerson(R1, { role: 'notInCrew' })];
    const html = render({ roles: { people } });
    expect(rowIds(html)).toContain(R1);
    const row = html.slice(html.indexOf(`data-atm-crew-role="${R1}"`));
    const own = row.slice(0, row.indexOf('</tr>'));
    expect(own.match(/aria-checked="true"/gu)).toHaveLength(1);
    expect(tagOf(own, 'data-role-option="notInCrew"')).toContain('aria-checked="true"');
    expect(own).not.toContain('data-atm-crew-role-unset');
    expect(crewRoleCounts(people)).toEqual({
      leaders: 1,
      specialists: 1,
      reserves: 0,
      out: 1,
      unset: 1,
    });
    expect(PAGE).toContain("notInCrew: 'atm.crewRoles.saved.notInCrew',");
  });

  it('a person with no role recorded reads «أخصائي», with the badge «لم يُحدَّد بعد»', () => {
    const html = render();
    const unset = html.slice(html.indexOf(`data-atm-crew-role="${U1}"`));
    expect(tagOf(unset, 'data-role-option="specialist"')).toContain('aria-checked="true"');
    expect(unset).toContain(`data-atm-crew-role-unset="${U1}"`);
    expect(unset).toContain(t('atm.crewRoles.unset'));
    expect(html.match(/data-atm-crew-role-unset=/gu)).toHaveLength(1);
  });

  // §20 — the owner, 2026-12-06: «هيعلم على الناس بس اللى عنده ان يكون قائد او اخصائى». Whoever is
  // not set yet is not on the board: the screen says so while anybody is not set.
  it('says that whoever is not set yet is not on the board — only while somebody is not set', () => {
    const html = render();
    expect(html).toContain('data-atm-crew-roles-unset="true"');
    expect(html).toContain(t('atm.crewRoles.unsetNotice'));
    const allSet = render({
      roles: { people: PEOPLE.map((one) => ({ ...one, roleRecorded: true })) },
    });
    expect(allSet).not.toContain('data-atm-crew-roles-unset');
  });

  it('counts the branch’s leaders, specialists, reserves, those not in the crew and those not set yet, and says the rule (B2)', () => {
    expect(crewRoleCounts(PEOPLE)).toEqual({
      leaders: 1,
      specialists: 1,
      reserves: 0,
      out: 0,
      unset: 1,
    });
    const html = render();
    expect(html).toContain(
      t('atm.crewRoles.counts', {
        leaders: '1',
        specialists: '1',
        reserves: '0',
        out: '0',
        unset: '1',
      }),
    );
    expect(html).toContain(t('atm.crewRoles.rule'));
  });

  // §21 (RT-13): the reserve, checked in his own tone; the counts disjoint, adding up.
  it('a reserve: «احتياطي» checked in its tone; the counts add up to the list', () => {
    const people = [...PEOPLE, rolePerson(R1, { role: 'reserve', fullNameAr: 'موظف تجريبي رابع' })];
    const counts = crewRoleCounts(people);
    expect(counts).toEqual({ leaders: 1, specialists: 1, reserves: 1, out: 0, unset: 1 });
    expect(Object.values(counts).reduce((sum, one) => sum + one, 0)).toBe(people.length);
    const html = render({ roles: { people } });
    const reserve = html.slice(html.indexOf(`data-atm-crew-role="${R1}"`));
    const option = tagOf(reserve, 'data-role-option="reserve"');
    expect(option).toContain('aria-checked="true"');
    expect(option).toContain('bg-purple-600');
    expect(html).toContain(
      t('atm.crewRoles.counts', {
        leaders: '1',
        specialists: '1',
        reserves: '1',
        out: '0',
        unset: '1',
      }),
    );
    // A reader who chose Arabic-Indic digits counts them in those («الأرقام»).
    expect(withReaderDigits('arab', () => render({ roles: { people } }))).toContain(
      t('atm.crewRoles.counts', {
        leaders: '١',
        specialists: '١',
        reserves: '١',
        out: '٠',
        unset: '١',
      }),
    );
    expect(PAGE).toContain("reserve: 'atm.crewRoles.saved.reserve',");
  });

  // G-29 stays open: an unrecorded person still shows «أخصائي» pressed, with «لم يُحدَّد بعد».
  it('an unrecorded person still on «أخصائي» with «لم يُحدَّد بعد» (G-29 unchanged)', () => {
    const html = render();
    const unset = html.slice(html.indexOf(`data-atm-crew-role="${U1}"`));
    expect(tagOf(unset, 'data-role-option="specialist"')).toContain('aria-checked="true"');
    expect(tagOf(unset, 'data-role-option="reserve"')).toContain('aria-checked="false"');
    expect(unset).toContain(t('atm.crewRoles.unset'));
  });

  it('says why it is empty: nobody in the branch’s crew', () => {
    expect(render({ roles: { people: [], peopleSource: 'byName' } })).toContain(
      t('atm.crewRoles.empty'),
    );
  });
});

// §27 — the owner, 2026-12-30: «عاوز اضيف بعد الاسم nice name اقدر اعمل سيرش به فى التشغيلة او
// الصيانات او التغذية يعتبر فى الatm كله».
describe('«اسم الشهرة» (§27)', () => {
  const CALLED = PEOPLE.map((one) =>
    one.employeeId === S1 ? { ...one, nickname: 'أبو علي' } : one,
  );

  it('a planner has a box in every row, holding what is recorded, named by its person', () => {
    const html = render({ roles: { people: CALLED } });
    expect([...html.matchAll(/data-atm-crew-nickname="([^"]+)"/gu)].map((m) => m[1])).toEqual([
      L1,
      S1,
      U1,
    ]);
    const box = tagOf(html, `data-atm-crew-nickname="${S1}"`);
    expect(box).toContain('value="أبو علي"');
    expect(box).toContain('aria-label="اسم الشهرة — موظف تجريبي ثان"');
    expect(box).toContain(`maxLength="${ATM_CREW_NICKNAME_MAX}"`);
    expect(tagOf(html, `data-atm-crew-nickname="${L1}"`)).toContain('value=""');
  });

  it('a reader reads it, or «—», and has no box', () => {
    const html = render({ roles: { people: CALLED }, permissions: ['atmCrew.view'] });
    expect(html).not.toContain('data-atm-crew-nickname');
    expect(html).toContain('>أبو علي<');
    const first = html.slice(html.indexOf('<tbody'), html.indexOf(`data-atm-crew-role="${L1}"`));
    expect(first).toContain('>—<');
  });

  it('the search finds it, folded, on this page', () => {
    expect(crewRolesShown(CALLED, 'ابو على').map((p) => p.employeeId)).toEqual([S1]);
    expect(rowIds(render({ roles: { people: CALLED }, query: '?q=ابو على' }))).toEqual([S1]);
  });

  it('leaving the box is what saves: Enter only leaves, Escape puts back, and the same words ask nothing', () => {
    const box = PAGE.slice(
      PAGE.indexOf('export const NicknameBox = ('),
      PAGE.indexOf('export const AtmCrewRolesPage'),
    );
    expect(box).toContain('onBlur={leave}');
    expect(box.match(/onSave\(person, typed\)/gu)).toHaveLength(1);
    expect(box.indexOf('if (typed === recorded)')).toBeLessThan(
      box.indexOf('onSave(person, typed)'),
    );
    expect(box).toContain('if (event.nativeEvent.isComposing) return;');
    expect(box).toContain('else next.focus();');
    expect(PAGE).toContain('body: { branchId: branch, nickname },');
    expect(API).toMatch(
      /put<AtmCrewRolePersonDto>\(`\$\{ROLES\}\/\$\{encodeURIComponent\(employeeId\)\}\/nickname`, body\)/u,
    );
  });

  // The second review (2026-12-30): a row a search takes away and brings back is a new box, so what is
  // on its way and what was refused are the page's. The box that kept them itself came back with the
  // text refused before, and passing through it saved that over the nickname just recorded.
  it('a box that comes back shows what the page holds: on its way read-only, refused in red', () => {
    const store = configureStore({ reducer: { locale: localeSlice.reducer } });
    const box = (held?: { text: string; state: 'saving' | 'refused' }): string =>
      tagOf(
        renderToStaticMarkup(
          <Provider store={store}>
            <NicknameBox
              person={CALLED.find((one) => one.employeeId === S1)!}
              held={held}
              onSave={() => undefined}
              onRest={() => undefined}
            />
          </Provider>,
        ),
        `data-atm-crew-nickname="${S1}"`,
      );
    const going = box({ text: 'أبو كريم', state: 'saving' });
    expect(going).toContain('value="أبو كريم"');
    expect(going).toMatch(/readonly=""/iu);
    expect(going).toContain('aria-busy="true"');
    expect(going).not.toContain('aria-invalid="true"');
    const refused = box({ text: 'أبو كريم', state: 'refused' });
    expect(refused).toContain('value="أبو كريم"');
    expect(refused).toContain('aria-invalid="true"');
    expect(refused).not.toMatch(/readonly/iu);
    // A nickname taken back and refused shows empty, not what is still recorded.
    expect(box({ text: '', state: 'refused' })).toContain('value=""');
    expect(box()).toContain('value="أبو علي"');

    // The page holds it from the moment it is sent, and lets go only when the server has taken it.
    const save = PAGE.slice(PAGE.indexOf('const saveNickname = async ('));
    const sent = save.indexOf("holdNickname(person.employeeId, { text, state: 'saving' });");
    const asked = save.indexOf('await setNickname.mutateAsync({');
    const refusal = save.indexOf("holdNickname(person.employeeId, { text, state: 'refused' });");
    const taken = save.indexOf('holdNickname(person.employeeId, null);');
    expect(sent).toBeGreaterThan(-1);
    expect(sent).toBeLessThan(asked);
    expect(asked).toBeLessThan(refusal);
    expect(refusal).toBeLessThan(taken);
    expect(PAGE).toContain('held={heldNicknames.get(row.employeeId)}');
  });

  it('each outcome is one toast; whose nickname, and which, is on the line that wraps', () => {
    // The first line is cut at the toast's width, and four names fill it.
    expect(PAGE).toContain("toast.success(t('atm.crewRoles.nickname.cleared'), name)");
    expect(PAGE).toContain(
      "toast.success(t('atm.crewRoles.nickname.saved'), withNickname(name, nickname))",
    );
    expect(PAGE).toContain("t('atm.crewRoles.nickname.failed', { name })");
    for (const locale of ['ar', 'en'] as const) {
      expect(translate(locale, 'atm.crewRoles.nickname.failed', { name: 'NAME' })).toContain(
        'NAME',
      );
      for (const key of ['saved', 'cleared']) {
        expect(translate(locale, `atm.crewRoles.nickname.${key}`)).not.toMatch(/\{\{/u);
      }
    }
  });

  it('a re-read that failed leaves the rows, and what is being typed in one', () => {
    expect(PAGE).toContain('error={roles.data === undefined ? roles.error : null}');
  });
});

// The owner's picture of 2026-12-30: «ليس ضمن التشغيلة» stood outside the frame of the four.
describe('the role options stand inside their frame', () => {
  it('each takes its words’ own width — the table squares every button without the mark', () => {
    const html = render();
    const options = [...html.matchAll(/<button[^>]*data-role-option="[^"]+"[^>]*>/gu)];
    expect(options).toHaveLength(PEOPLE.length * 4);
    for (const [option] of options) {
      expect(option).toContain('data-cell-control="role"');
      expect(option).toContain('min-h-7');
    }
  });
});

// Measured in a browser at 768 to 1920 pixels in both languages: with the nickname's box beside them the four
// in one row ran past the table's edge on an upright tablet, by more in English.
describe('the role cell on a tablet', () => {
  it('two by two below 1024, «لم يُحدَّد بعد» under them below 1100, and a box that holds a nickname', () => {
    const html = render();
    const group = tagOf(html, `data-atm-crew-role="${U1}"`);
    expect(group).toContain('max-lg:grid max-lg:grid-cols-[repeat(2,max-content)]');
    const before = html.slice(0, html.indexOf(`data-atm-crew-role="${U1}"`));
    const cell = before.slice(before.lastIndexOf('<span', before.lastIndexOf('<span') - 1));
    expect(cell).toContain('max-[1099px]:flex-col max-[1099px]:items-start');
    expect(tagOf(html, `data-atm-crew-nickname="${U1}"`)).toMatch(/[" ]min-w-\[7rem\][" ]/u);
    // The English words of the search fit its box.
    expect(PAGE).toMatch(/icon=\{FILTER_ICON\.person\}[^>]*className="[^"]*sm:w-64"/u);
  });
});

describe('the search («بحث بالاسم أو الشهرة أو الكود», folded, remembered as `q`)', () => {
  it('narrows by the name, the way an Arabic typist writes it, or by the code', () => {
    expect(crewRolesShown(PEOPLE, 'اول').map((p) => p.employeeId)).toEqual([L1]);
    expect(crewRolesShown(PEOPLE, '91002').map((p) => p.employeeId)).toEqual([S1]);
    expect(crewRolesShown(PEOPLE, '  ').map((p) => p.employeeId)).toEqual([L1, S1, U1]);
  });

  it('reads the address’s `q`, keeps the counts of the whole branch, and names a search that finds nobody', () => {
    const html = render({ query: '?q=ثالث' });
    expect(rowIds(html)).toEqual([U1]);
    expect(tagOf(html, 'data-atm-crew-roles-search="true"')).toContain('value="ثالث"');
    expect(html).toContain(
      t('atm.crewRoles.counts', {
        leaders: '1',
        specialists: '1',
        reserves: '0',
        out: '0',
        unset: '1',
      }),
    );
    expect(render({ query: '?q=zz' })).toContain(t('atm.crewRoles.noMatch', { term: 'zz' }));
  });
});

describe('who may set a role (DA-23, D9)', () => {
  it('a planner of the branch presses — no view-only mark', () => {
    const html = render();
    expect(html).not.toContain('data-crew-view-only');
    expect(tagOf(html, 'data-role-option="leader"')).not.toMatch(DISABLED);
  });

  it('without `atmCrew.plan`: every option disabled, and the view-only mark in ATM’s words', () => {
    const html = render({ permissions: ['atmCrew.view'] });
    expect(html).toContain('data-crew-view-only="true"');
    expect(html).toContain(t('atm.crew.viewOnly'));
    for (const option of html.matchAll(/<button[^>]*data-role-option="[^"]+"[^>]*>/gu)) {
      expect(option[0]).toMatch(DISABLED);
    }
  });

  it('a branch the caller reads but does not plan: the same', () => {
    const html = render({ roles: { canPlan: false } });
    expect(html).toContain('data-crew-view-only="true"');
    expect(tagOf(html, 'data-role-option="specialist"')).toMatch(DISABLED);
  });
});

describe('the notices of §10.8 item 4', () => {
  it('no ATM crew department at all — with the link to the ATM settings for their holder', () => {
    const html = render({ roles: { people: [], peopleSource: 'none' } });
    expect(html).toContain('data-atm-crew-notice="rosterNone"');
    expect(html).toContain(t('atm.crew.roster.none'));
    expect(html).toContain('data-atm-crew-settings-link="true"');
    expect(
      render({ roles: { people: [], peopleSource: 'none' }, permissions: ['atmCrew.view'] }),
    ).not.toContain('data-atm-crew-settings-link');
  });

  it('departments ticked, nobody of this branch in them', () => {
    const html = render({ roles: { people: [] } });
    expect(html).toContain('data-atm-crew-notice="emptyBranch"');
    expect(html).toContain(t('atm.crew.roster.emptyBranch'));
    expect(render()).not.toContain('data-atm-crew-notice');
  });
});

// §21 (RT-5) — two sources can list the screen's people now; the screen says which one applies.
describe('§21 — which source lists the people', () => {
  /** The source line's element, whole. */
  const sourceLine = (html: string): string =>
    /<p[^>]*data-atm-crew-roles-source="[^"]*"[^>]*>[\s\S]*?<\/p>/u.exec(html)?.[0] ?? '';

  it('titles ticked: the job-title line, with the link to the ATM settings for their holder', () => {
    const html = render({ roles: { peopleSource: 'jobTitles' } });
    const line = sourceLine(html);
    expect(line).toContain('data-atm-crew-roles-source="jobTitles"');
    expect(line).toContain(t('atm.crewRoles.source.jobTitles'));
    expect(line).toContain('data-atm-crew-settings-link="true"');
    expect(
      sourceLine(render({ roles: { peopleSource: 'jobTitles' }, permissions: ['atmCrew.view'] })),
    ).not.toContain('data-atm-crew-settings-link');
  });

  it('the departments, ticked or by name: the departments’ line', () => {
    for (const peopleSource of ['configured', 'byName'] as const) {
      const line = sourceLine(render({ roles: { peopleSource } }));
      expect(line, peopleSource).toContain('data-atm-crew-roles-source="departments"');
      expect(line, peopleSource).toContain(t('atm.crewRoles.source.departments'));
    }
  });

  it('no source at all: no line — the notice already says it', () => {
    const html = render({ roles: { people: [], peopleSource: 'none' } });
    expect(html).not.toContain('data-atm-crew-roles-source');
    expect(html).toContain('data-atm-crew-notice="rosterNone"');
  });

  it('titles ticked, nobody of this branch holding one: its own notice, not the departments’', () => {
    const html = render({ roles: { people: [], peopleSource: 'jobTitles' } });
    expect(html).toContain('data-atm-crew-notice="emptyTitles"');
    expect(html).toContain(t('atm.crew.roster.emptyTitles'));
    expect(html).not.toContain('data-atm-crew-notice="emptyBranch"');
    expect(render({ roles: { peopleSource: 'jobTitles' } })).not.toContain('data-atm-crew-notice');
  });
});

// §21 (RT-13), §26 — the arrows of a radio group of four: the next and the previous option in the drawn
// order, by the reading direction, round at either end; each arrow a press, saved at once.
describe('§21 — the arrows (`roleStep`)', () => {
  it('RTL: ArrowLeft and ArrowDown the next; ArrowRight and ArrowUp the previous', () => {
    expect(roleStep('leader', 'ArrowLeft', 'rtl')).toBe('specialist');
    expect(roleStep('leader', 'ArrowDown', 'rtl')).toBe('specialist');
    expect(roleStep('specialist', 'ArrowLeft', 'rtl')).toBe('reserve');
    expect(roleStep('specialist', 'ArrowRight', 'rtl')).toBe('leader');
    expect(roleStep('reserve', 'ArrowUp', 'rtl')).toBe('specialist');
  });

  it('LTR: ArrowRight and ArrowDown the next; ArrowLeft and ArrowUp the previous', () => {
    expect(roleStep('leader', 'ArrowRight', 'ltr')).toBe('specialist');
    expect(roleStep('leader', 'ArrowDown', 'ltr')).toBe('specialist');
    expect(roleStep('reserve', 'ArrowLeft', 'ltr')).toBe('specialist');
    expect(roleStep('specialist', 'ArrowUp', 'ltr')).toBe('leader');
  });

  it('round at both ends: the next from «ليس ضمن التشغيلة» is «قائد», the previous from «قائد» «ليس ضمن التشغيلة»', () => {
    for (const dir of ['rtl', 'ltr'] as const) {
      expect(roleStep('reserve', 'ArrowDown', dir), dir).toBe('notInCrew');
      expect(roleStep('notInCrew', 'ArrowDown', dir), dir).toBe('leader');
      expect(roleStep('leader', 'ArrowUp', dir), dir).toBe('notInCrew');
    }
    expect(roleStep('notInCrew', 'ArrowLeft', 'rtl')).toBe('leader');
    expect(roleStep('leader', 'ArrowRight', 'rtl')).toBe('notInCrew');
    expect(roleStep('notInCrew', 'ArrowRight', 'ltr')).toBe('leader');
    expect(roleStep('leader', 'ArrowLeft', 'ltr')).toBe('notInCrew');
  });

  it('any other key: null', () => {
    expect(roleStep('leader', 'Enter', 'rtl')).toBeNull();
    expect(roleStep('specialist', 'Home', 'ltr')).toBeNull();
  });

  it('an arrow is one press, saved at once, and moves the focus; the direction is the store’s', () => {
    const arrow = PAGE.slice(PAGE.indexOf('const onArrow = ('), PAGE.indexOf('/** Another branch'));
    expect(arrow).toContain('roleStep(person.role, event.key, dir)');
    expect(arrow).toContain('press(person, next)');
    expect(arrow).toContain('[data-role-option="${next}"]');
    expect(arrow.match(/press\(/gu)).toHaveLength(1);
    expect(PAGE).toContain('const dir = useAppSelector((state) => state.locale.dir);');
  });
});

describe('a press saves at once — optimistic, rolled back on a refusal (DA-13, §10.6)', () => {
  afterEach(() => vi.mocked(api.setAtmCrewRole).mockReset());

  const probe = (): {
    qc: QueryClient;
    save: () => ReturnType<typeof useSetAtmCrewRole>;
  } => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(atmCrewRolesKey(BRANCH), rolesOf());
    qc.setQueryData(atmCrewBoardKey(null, BRANCH), { date: '2099-01-15' });
    let save: ReturnType<typeof useSetAtmCrewRole> | undefined;
    const Probe = (): null => {
      save = useSetAtmCrewRole();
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

  const personIn = (qc: QueryClient, employeeId: string): AtmCrewRolePersonDto | undefined =>
    qc
      .getQueryData<AtmCrewRolesDto>(atmCrewRolesKey(BRANCH))
      ?.people.find((p) => p.employeeId === employeeId);

  it('shows the new role before the answer, keeps the answer, and stales the board', async () => {
    let answer: (person: AtmCrewRolePersonDto) => void = () => undefined;
    vi.mocked(api.setAtmCrewRole).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { qc, save } = probe();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    const done = save().mutateAsync({
      employeeId: U1,
      body: { branchId: BRANCH, role: 'leader' },
    });
    await vi.waitFor(() =>
      expect(personIn(qc, U1)).toMatchObject({ role: 'leader', roleRecorded: true }),
    );
    expect(api.setAtmCrewRole).toHaveBeenCalledWith(U1, { branchId: BRANCH, role: 'leader' });
    answer(rolePerson(U1, { role: 'leader', fullNameAr: 'موظف تجريبي ثالث' }));
    await done;
    expect(personIn(qc, U1)).toMatchObject({ role: 'leader', roleRecorded: true });
    // The others are untouched.
    expect(personIn(qc, L1)).toEqual(PEOPLE[0]);
    // The board's pools read the role, and so do the standing page's (§22.9.4).
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      ['atm', 'crewBoard'],
      ['atm', 'standingCrew'],
    ]);
  });

  it('puts the person back as he was when the server refuses, and the others as they are', async () => {
    vi.mocked(api.setAtmCrewRole).mockRejectedValueOnce(
      new ApiError('ATM_CREW_PERSON_REFUSED', 'not crew', 422, [
        { field: 'params.employeeId', code: 'NOT_CREW', message: U1 },
      ]),
    );
    const { qc, save } = probe();
    await expect(
      save().mutateAsync({ employeeId: U1, body: { branchId: BRANCH, role: 'leader' } }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(personIn(qc, U1)).toEqual(PEOPLE[2]);
    expect(personIn(qc, S1)).toEqual(PEOPLE[1]);
  });

  it('the page words the outcome in one toast each: saved, or refused with the reason', () => {
    expect(PAGE).toContain('t(SAVED_KEY[role], { name: person.fullNameAr })');
    expect(PAGE).toContain("t('atm.crewRoles.failed', { name: person.fullNameAr })");
    expect(PAGE).toContain("t('atm.crew.refusal.person.NOT_CREW', { name })");
  });
});

describe('a nickname is kept from the answer, and every list searched by it is read again (§27)', () => {
  afterEach(() => vi.mocked(api.setAtmCrewNickname).mockReset());

  const probe = (): { qc: QueryClient; save: ReturnType<typeof useSetAtmCrewNickname> } => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(atmCrewRolesKey(BRANCH), rolesOf());
    let save: ReturnType<typeof useSetAtmCrewNickname> | undefined;
    const Probe = (): null => {
      save = useSetAtmCrewNickname();
      return null;
    };
    renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(Probe)));
    if (save === undefined) throw new Error('the hook did not render');
    return { qc, save };
  };
  const people = (qc: QueryClient): AtmCrewRolePersonDto[] =>
    qc.getQueryData<AtmCrewRolesDto>(atmCrewRolesKey(BRANCH))?.people ?? [];

  it('saved: the one person changes, and the board, the standing page and the leaders are stale', async () => {
    vi.mocked(api.setAtmCrewNickname).mockResolvedValueOnce(
      rolePerson(S1, { nickname: 'أبو علي', role: 'leader' }),
    );
    const { qc, save } = probe();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    const body = { branchId: BRANCH, nickname: 'أبو علي' };
    await save.mutateAsync({ employeeId: S1, body });
    expect(api.setAtmCrewNickname).toHaveBeenCalledWith(S1, body);
    // The nickname alone is taken from the answer: a role pressed meanwhile is not laid back.
    expect(people(qc)).toEqual([PEOPLE[0], { ...PEOPLE[1], nickname: 'أبو علي' }, PEOPLE[2]]);
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      atmCrewKeys.board,
      atmCrewKeys.standing,
      atmLeaderOptionsKey(),
    ]);
  });

  it('refused: the list stays as it was', async () => {
    vi.mocked(api.setAtmCrewNickname).mockRejectedValueOnce(
      new ApiError('ATM_CREW_PERSON_REFUSED', 'not crew', 422, []),
    );
    const { qc, save } = probe();
    await expect(
      save.mutateAsync({ employeeId: S1, body: { branchId: BRANCH, nickname: 'أبو علي' } }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(people(qc)).toEqual(PEOPLE);
  });
});

// Code review of §20, finding 5: the page's head no longer calls its people «the people the crew
// board offers» — since §20 the board offers only those whose role is set here (RM-5).
describe('§20 — the head says whom the board offers', () => {
  it('every ATM person of the branch here; on the board only those set here', () => {
    const head =
      PAGE.split('\nimport ')[0]
        ?.replace(/\n\/\/ ?/gu, ' ')
        .replace(/\s+/gu, ' ') ?? '';
    expect(head).not.toContain('the people the crew board offers');
    expect(head).toContain('the crew board offers only those whose role is set here');
    expect(head).toContain('a seat he already holds');
  });
});
