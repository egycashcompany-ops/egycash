// «القادة والأخصائيون» — who leads and who is a specialist on the ATM crews, one branch at a time
// (docs/12-planning/atm-crew-board.md §9, §10.1, §10.13; B3, D9, DA-13, DA-22, DA-23).
//
// THE OWNER: «شاشة ATM عاوز اعدل بس ان القادة واحد بس و أخصائي 1 يبقى 1 بس و أخصائي 2 يبقى 1 بس / وممكن
// احط اخصائى مكان القائد لكن العكس لا --- التعديلات دى فى ATM بس / وعاوز شاشى اقدر احدد برضو هو اخصائى
// ولا قائد». So this screen lists every ATM person of the branch — the holders of the job titles
// ticked on «طاقم الصراف الآلي — الوظائف», or none ticked the departments of «موظفو الصراف الآلي —
// قائمة القائد», each in their branch (R-5, §21 RT-4; the line under the toolbar says which) — and
// sets each one «قائد», «أخصائي» or, since 2026-12-08 («وانا احدد قائد ولا اخصائى ولا احتياطى»),
// «احتياطي», who takes the leader's slot only; or, since 2026-12-24 («عاوز يبقى فيه اوبشن رابع انه ليس
// ضمن التشغيله», §26), «ليس ضمن التشغيلة»: listed here still, and of the crew nowhere else. Since §20
// (2026-12-06: «هيعلم على الناس بس اللى عنده ان يكون قائد او اخصائى») the crew board offers only those whose role is set here (RM-5). The board
// reads it: the leader's slot takes any of them, a specialist's slot never a leader nor a reserve
// (B2, the line under the search). A person
// with no role recorded reads as a specialist there (D7) only on a seat he already holds, so he
// reads «أخصائي» here, marked «لم يُحدَّد بعد» until one is pressed; the board offers him in
// neither pool until then, and its save refuses him newly placed (`NO_ROLE`) — which the line
// under the counts says.
//
// A press saves at once, one person at a time, as «متطلبات الطاقم» does on the CIT board (DA-13): the
// role shows before the answer, and a refusal puts it back and says why. A role never edits a crew
// row already saved — a leader seated in a specialist's slot keeps his seat, and the board marks it.
//
// «اسم الشهرة», after the name (§27, 2026-12-30: «عاوز اضيف بعد الاسم nice name اقدر اعمل سيرش به فى
// التشغيلة او الصيانات او التغذية يعتبر فى الatm كله»): what the desk calls a person, typed in his row and
// saved on leaving the box. This search and every search of a person on the ATM screens find him by it;
// what is recorded and printed stays HR's name.
//
// «الفرع» is the toolbar's first control, as on the board (§10.1): the branches the server lets this
// caller read come first, the address only picks among them, and every read and press names the
// branch shown — which the server checks against the caller's grants (a branch sent from here is no
// security fact). Setting a role is `atmCrew.plan` in that branch; a reader sees every role, and the
// view-only mark says why none of them presses.
//
// `?branch=` and `?q=` are what the URL holds, both remembered. A role is no day's, so there is no
// day here.
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ATM_CREW_NICKNAME_MAX,
  ATM_CREW_ROLE_CHOICES,
  type AtmCrewRoleChoice,
  type AtmCrewRolePersonDto,
  tidyAtmCrewNickname,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { ApiError } from '../../../shared/lib/api-client';
import { cn } from '../../../shared/lib/cn';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { Input, Select } from '../../../shared/ui/form';
import { Spinner } from '../../../shared/ui/Spinner';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAppSelector } from '../../../store';
import { BOARD_FRAME } from '../../fleet/components/board-scroll';
import { FILTER_ICON, FilterWithIcon } from '../../fleet/components/FilterWithIcon';
import { BoardIcon, NUM } from '../../fleet/components/FuelCardBoard';
import {
  CREW_PLAN_BAR,
  CREW_PLAN_TABLE,
  ViewOnlyMark,
} from '../../operations/components/CrewPlanFrame';
import { PLAN_ICON } from '../../operations/components/crew-plan-icons';
import { CrewPlanScopeProvider } from '../../operations/components/crew-plan-scope';
import { pickBoardBranch } from '../../operations/lib/crew-branch';
import { crewSearchFinds } from '../../operations/lib/crew-plan';
import {
  useAtmCrewContext,
  useAtmCrewRoles,
  useSetAtmCrewNickname,
  useSetAtmCrewRole,
} from '../api/crew-queries';
import { withNickname } from '../lib/leader-nicknames';
import { RESERVE_LOOK } from '../components/crew/atm-crew-look';

/**
 * Remembered across visits: «الفرع» and the search (docs/12-planning/atm-crew-board.md §10.1 step 3).
 */
const REMEMBERED_FILTERS = ['branch', 'q'] as const;

/** The settings screen whose card chooses the ATM crew's departments (R-5), and its grant. */
const ATM_SETTINGS_ROUTE = '/atm/settings';
const ATM_SETTINGS_PERMISSION = 'atmSettings.manage';

/** The toast a saved press says, by the role pressed (App. A.4). */
const SAVED_KEY: Record<AtmCrewRoleChoice, string> = {
  leader: 'atm.crewRoles.saved.leader',
  specialist: 'atm.crewRoles.saved.specialist',
  reserve: 'atm.crewRoles.saved.reserve',
  notInCrew: 'atm.crewRoles.saved.notInCrew',
};

/**
 * Each choice's checked tone: the amber leader, the sky specialist, (§21) the purple reserve, and (§26)
 * the slate of whoever is not of the crew — no role, no colour.
 */
const ROLE_TOGGLE: Record<AtmCrewRoleChoice, string> = {
  leader: 'bg-amber-500 text-white shadow-sm dark:bg-amber-500/90',
  specialist: 'bg-sky-600 text-white shadow-sm dark:bg-sky-500/90',
  reserve: RESERVE_LOOK.toggle,
  notInCrew: 'bg-slate-600 text-white shadow-sm dark:bg-slate-500/90',
};

const BRANCH_SELECT =
  '!ps-7 !border-slate-300 dark:!border-slate-700/80 !bg-slate-50 dark:!bg-[#080C14] !text-slate-900 dark:!text-slate-100';
const NOTICE =
  'rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200';
/** The board's dark table, its cells read from the start edge but the role's, which is centred. */
const ROLES_TABLE = cn(CREW_PLAN_TABLE, '[&_th:last-child]:!text-center');
/** «لم يُحدَّد بعد» — a tag in the look of the board's «إضافية». */
const UNSET_TAG =
  'inline-flex h-5 shrink-0 items-center rounded border border-dashed border-amber-400 bg-amber-50 px-1.5 text-[10.5px] font-black leading-none text-amber-800 dark:border-amber-500/60 dark:bg-amber-500/10 dark:text-amber-200';

/**
 * The five counts of the toolbar, over every person of the branch (K-8: who is not set yet; §21: the
 * reserves; §26: who is not of the crew) — disjoint, adding up to the list.
 */
export const crewRoleCounts = (
  people: readonly AtmCrewRolePersonDto[],
): { leaders: number; specialists: number; reserves: number; out: number; unset: number } => ({
  leaders: people.filter((person) => person.roleRecorded && person.role === 'leader').length,
  specialists: people.filter((person) => person.roleRecorded && person.role === 'specialist')
    .length,
  reserves: people.filter((person) => person.roleRecorded && person.role === 'reserve').length,
  out: people.filter((person) => person.roleRecorded && person.role === 'notInCrew').length,
  unset: people.filter((person) => !person.roleRecorded).length,
});

/**
 * §21 (RT-13) — an arrow of the radio group: the next or the previous option in the drawn order
 * (`ATM_CREW_ROLE_CHOICES`), round at either end, as the WAI-ARIA radio group goes. ArrowDown and the
 * reading direction's forward key (ArrowLeft in Arabic, ArrowRight in English) are the next; ArrowUp
 * and the other the previous. Any other key: null.
 */
export const roleStep = (
  current: AtmCrewRoleChoice,
  key: string,
  dir: 'rtl' | 'ltr',
): AtmCrewRoleChoice | null => {
  const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
  const backward = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
  const step =
    key === 'ArrowDown' || key === forward ? 1 : key === 'ArrowUp' || key === backward ? -1 : 0;
  if (step === 0) return null;
  const at = ATM_CREW_ROLE_CHOICES.indexOf(current);
  const count = ATM_CREW_ROLE_CHOICES.length;
  return ATM_CREW_ROLE_CHOICES[(at + step + count) % count] ?? null;
};

/** «بحث بالاسم أو الشهرة أو الكود» — any of the three, folded the way an Arabic typist writes it. */
export const crewRolesShown = (
  people: readonly AtmCrewRolePersonDto[],
  search: string,
): AtmCrewRolePersonDto[] =>
  search.trim() === '' ? [...people] : people.filter((person) => crewSearchFinds(person, search));

/** The table's nickname boxes, in the order they are drawn (`NicknameBox`'s Enter). */
const NICKNAME_BOX = 'input[data-atm-crew-nickname]';

/** «اسم الشهرة» as typed, on its way to the server or refused by it. */
interface HeldNickname {
  text: string;
  state: 'saving' | 'refused';
}

/**
 * «اسم الشهرة» of one person (§27): a box that saves itself when it is left with something new in it.
 * Enter goes to the next person's box — a branch is named by typing down the column — and Escape puts
 * back what is recorded. While a save is on its way the box is read-only; a refusal keeps what was typed,
 * in red, so it is not typed again. Both are the page's (`held`): a search takes the row away and brings
 * it back, before the answer or after it.
 */
export const NicknameBox = ({
  person,
  held,
  onSave,
  onRest,
}: {
  person: AtmCrewRolePersonDto;
  /** What the page holds of this person's, or undefined when nothing is on its way or refused. */
  held: HeldNickname | undefined;
  /** Saves and says so; the page holds the text until the server has taken it. */
  onSave: (person: AtmCrewRolePersonDto, nickname: string | null) => void;
  /** The page holds nothing of this person's any more. */
  onRest: (employeeId: string) => void;
}): JSX.Element => {
  const t = useT();
  const id = person.employeeId;
  const [draft, setDraft] = useState<string | null>(null);
  // What is being typed, else what the page holds, or null while the box shows what is recorded.
  const text = draft ?? held?.text ?? null;
  const saving = held?.state === 'saving';
  // `?? null`: an answer from before the field.
  const recorded = person.nickname ?? null;

  /** The box shows what is recorded again: put back, or typed as it was. */
  const rest = (): void => {
    setDraft(null);
    onRest(id);
  };

  const leave = (): void => {
    if (text === null || saving) return;
    const typed = tidyAtmCrewNickname(text);
    if (typed === recorded) {
      rest();
      return;
    }
    setDraft(null);
    onSave(person, typed);
  };

  const onKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    // The Enter and the Escape of a keyboard still composing a word are the keyboard's.
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && text !== null && !saving) {
      event.preventDefault();
      rest();
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const boxes = [
        ...(event.currentTarget
          .closest('table')
          ?.querySelectorAll<HTMLInputElement>(NICKNAME_BOX) ?? []),
      ];
      const next = boxes[boxes.indexOf(event.currentTarget) + 1];
      // Leaving is what saves, so Enter only leaves.
      if (next === undefined) event.currentTarget.blur();
      else next.focus();
    }
  };

  return (
    <Input
      type="text"
      density="tight"
      dir="auto"
      autoComplete="off"
      enterKeyHint="next"
      data-atm-crew-nickname={id}
      aria-label={`${t('atm.crewRoles.columns.nickname')} — ${person.fullNameAr}`}
      maxLength={ATM_CREW_NICKNAME_MAX}
      value={text ?? recorded ?? ''}
      readOnly={saving}
      aria-busy={saving || undefined}
      error={held?.state === 'refused'}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={leave}
      onKeyDown={onKey}
      className={cn('min-w-[7rem]', saving && 'opacity-60')}
    />
  );
};

export const AtmCrewRolesPage = (): JSX.Element => (
  // The view-only mark speaks ATM's words (`atm.crew.viewOnly`), not CIT's permission (§10.4 P4).
  <CrewPlanScopeProvider value="atm">
    <AtmCrewRoles />
  </CrewPlanScopeProvider>
);

const AtmCrewRoles = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const dir = useAppSelector((state) => state.locale.dir);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const search = sp.get('q') ?? '';

  // «الفرع» (§10.1): the branches the server lets this caller read come first; the address only
  // picks among them (`pickBoardBranch`) — a branch it does not offer is never asked of the server.
  const context = useAtmCrewContext();
  const branch = pickBoardBranch(sp.get('branch'), context.data);
  const branches = context.data?.branches ?? [];
  // The address says the branch shown, written back in place once the remembered view has had its
  // turn — on a bare arrival it restores itself in the same pass (the board's `arrived`).
  const [arrived, setArrived] = useState(false);
  useEffect(() => setArrived(true), []);
  useEffect(() => {
    if (!arrived || context.data === undefined || branch === sp.get('branch')) return;
    const next = new URLSearchParams(sp);
    if (branch === null) next.delete('branch');
    else next.set('branch', branch);
    setSp(next, { replace: true });
  }, [arrived, context.data, branch, sp, setSp]);
  const branchCanPlan = context.data?.branches.find((b) => b.id === branch)?.canPlan === true;
  const mayPlan = can('atmCrew.plan');

  const roles = useAtmCrewRoles(branch);
  const setRole = useSetAtmCrewRole();
  const setNickname = useSetAtmCrewNickname();
  // DA-23 without the past-day term — a role is no day's: the grant, and the branch's own answer.
  const canPlan = mayPlan && branchCanPlan && roles.data?.canPlan === true;
  const people = useMemo(() => roles.data?.people ?? [], [roles.data]);
  const shown = useMemo(() => crewRolesShown(people, search), [people, search]);
  const counts = crewRoleCounts(people);
  const filtering = search.trim() !== '';

  // The people whose press is on its way: their two options wait for the answer, so two presses of
  // one person never race each other to the server.
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const settle = (employeeId: string): void =>
    setSaving((current) => {
      const next = new Set(current);
      next.delete(employeeId);
      return next;
    });

  // «اسم الشهرة» on its way or refused, by person, for as long as the page is open (`NicknameBox`).
  const [heldNicknames, setHeldNicknames] = useState<ReadonlyMap<string, HeldNickname>>(new Map());
  const holdNickname = (employeeId: string, held: HeldNickname | null): void =>
    setHeldNicknames((current) => {
      const next = new Map(current);
      if (held === null) next.delete(employeeId);
      else next.set(employeeId, held);
      return next;
    });

  /** A refusal's reason, in the board's words where the server names one (§8.10). */
  const refusalWords = (failure: unknown, name: string): string => {
    const codes =
      failure instanceof ApiError ? (failure.details ?? []).map((detail) => detail.code) : [];
    if (codes.includes('NOT_CREW')) return t('atm.crew.refusal.person.NOT_CREW', { name });
    if (codes.includes('OUT_OF_REACH')) return t('atm.crew.refusal.OUT_OF_REACH');
    return errorMessage(failure, locale);
  };

  /** One press: saved at once, said in one toast — the role, or why it could not be saved. */
  const press = (person: AtmCrewRolePersonDto, role: AtmCrewRoleChoice): void => {
    if (!canPlan || branch === null || saving.has(person.employeeId)) return;
    if (person.roleRecorded && person.role === role) return;
    setSaving((current) => new Set(current).add(person.employeeId));
    void setRole
      .mutateAsync({ employeeId: person.employeeId, body: { branchId: branch, role } })
      .then(
        () => toast.success(t(SAVED_KEY[role], { name: person.fullNameAr })),
        (failure: unknown) =>
          toast.error(
            t('atm.crewRoles.failed', { name: person.fullNameAr }),
            refusalWords(failure, person.fullNameAr),
          ),
      )
      .finally(() => settle(person.employeeId));
  };

  /** «اسم الشهرة» as typed (§27), or null to take it back: said in one toast, as a role is. */
  const saveNickname = async (
    person: AtmCrewRolePersonDto,
    nickname: string | null,
  ): Promise<void> => {
    if (!canPlan || branch === null) return;
    const name = person.fullNameAr;
    const text = nickname ?? '';
    holdNickname(person.employeeId, { text, state: 'saving' });
    try {
      await setNickname.mutateAsync({
        employeeId: person.employeeId,
        body: { branchId: branch, nickname },
      });
    } catch (failure) {
      holdNickname(person.employeeId, { text, state: 'refused' });
      toast.error(t('atm.crewRoles.nickname.failed', { name }), refusalWords(failure, name));
      return;
    }
    holdNickname(person.employeeId, null);
    // Whose, and what, on the second line: it wraps, and the first cuts a name of four parts.
    if (nickname === null) toast.success(t('atm.crewRoles.nickname.cleared'), name);
    else toast.success(t('atm.crewRoles.nickname.saved'), withNickname(name, nickname));
  };

  /**
   * A radio group's arrows move the choice — to the next or the previous of the options, round at
   * either end, by the reading direction (`roleStep`, §21) — and the focus; each arrow is a press,
   * saved at once.
   */
  const onArrow = (event: KeyboardEvent<HTMLButtonElement>, person: AtmCrewRolePersonDto): void => {
    const next = roleStep(person.role, event.key, dir);
    if (next === null) return;
    event.preventDefault();
    if (saving.has(person.employeeId)) return;
    press(person, next);
    event.currentTarget.parentElement
      ?.querySelector<HTMLButtonElement>(`[data-role-option="${next}"]`)
      ?.focus();
  };

  /** Another branch — nothing waits to be saved here, so it is one step. */
  const setBranch = (value: string): void => {
    const next = new URLSearchParams(sp);
    next.set('branch', value);
    setSp(next);
  };
  /** The search is a view of the list, not a place to go Back to. */
  const setSearch = (value: string): void => {
    const next = new URLSearchParams(sp);
    if (value === '') next.delete('q');
    else next.set('q', value);
    setSp(next, { replace: true });
  };

  /** The source line's words (§21, RT-5): the job titles, the departments, or none for 'none'. */
  const sourceKey =
    roles.data === undefined || roles.data.peopleSource === 'none'
      ? null
      : roles.data.peopleSource === 'jobTitles'
        ? 'atm.crewRoles.source.jobTitles'
        : 'atm.crewRoles.source.departments';

  const settingsLink = can(ATM_SETTINGS_PERMISSION) ? (
    <Link
      to={ATM_SETTINGS_ROUTE}
      className="font-medium underline"
      data-atm-crew-settings-link="true"
    >
      {t('atm.crew.roster.link')}
    </Link>
  ) : null;

  const roleToggle = (person: AtmCrewRolePersonDto): JSX.Element => {
    const busy = saving.has(person.employeeId);
    return (
      // The table has to hold the four and the nickname's box in both languages, and English's words are
      // the longer: below 1100 pixels «لم يُحدَّد بعد» stands under the options, and below 1024 the four
      // stand two by two. In one row they ran past the table's edge.
      <span className="inline-flex items-center gap-1.5 max-[1099px]:flex-col max-[1099px]:items-start">
        <span
          role="radiogroup"
          aria-label={`${t('atm.crewRoles.columns.role')} — ${person.fullNameAr}`}
          aria-busy={busy || undefined}
          data-atm-crew-role={person.employeeId}
          className="inline-flex shrink-0 rounded-lg border border-slate-300 bg-slate-50 p-0.5 max-lg:grid max-lg:grid-cols-[repeat(2,max-content)] dark:border-slate-700 dark:bg-[#080C14]"
        >
          {ATM_CREW_ROLE_CHOICES.map((role) => {
            const checked = person.role === role;
            return (
              <button
                key={role}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                data-role-option={role}
                data-cell-control="role"
                disabled={!canPlan}
                // While his press is on its way the options wait (`press` ignores them), but keep
                // the focus a keyboard put there.
                aria-disabled={busy || undefined}
                onClick={() => press(person, role)}
                onKeyDown={(event) => onArrow(event, person)}
                className={cn(
                  // The table squares its buttons; `data-cell-control` gives each option its words' own
                  // width (`CREW_PLAN_TABLE`) — «ليس ضمن التشغيلة» spilled out of the frame without it —
                  // and the minimums keep the short ones one size and the row one height.
                  'min-h-7 min-w-[4.5rem] whitespace-nowrap rounded-md px-2.5 text-xs font-black transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                  'disabled:cursor-not-allowed aria-disabled:cursor-wait',
                  checked
                    ? ROLE_TOGGLE[role]
                    : 'text-slate-600 hover:bg-white disabled:hover:bg-transparent dark:text-slate-300 dark:hover:bg-slate-800',
                  !canPlan && !checked && 'opacity-60',
                )}
              >
                {t(`atm.crewRoles.role.${role}`)}
              </button>
            );
          })}
        </span>
        {busy && <Spinner className="h-3.5 w-3.5" />}
        {!person.roleRecorded && (
          <span className={UNSET_TAG} data-atm-crew-role-unset={person.employeeId}>
            {t('atm.crewRoles.unset')}
          </span>
        )}
      </span>
    );
  };

  const columns: Column<AtmCrewRolePersonDto>[] = [
    {
      key: 'serial',
      header: t('atm.crewRoles.columns.serial'),
      render: (_row, index) => (
        <span className={cn(NUM, 'text-slate-500 dark:text-slate-400')}>
          {formatNumber(index + 1, locale)}
        </span>
      ),
    },
    {
      key: 'code',
      header: t('atm.crewRoles.columns.code'),
      render: (row) => (
        <span dir="ltr" className={cn(NUM, 'whitespace-nowrap')}>
          {row.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: t('atm.crewRoles.columns.name'),
      // A computer has the room: the nickname's box beside it would else squeeze a four-part name into
      // three lines.
      render: (row) => (
        <span className="block whitespace-normal leading-snug min-[1280px]:min-w-[10rem]">
          {row.fullNameAr}
        </span>
      ),
    },
    {
      key: 'nickname',
      header: t('atm.crewRoles.columns.nickname'),
      render: (row) =>
        canPlan ? (
          <NicknameBox
            person={row}
            held={heldNicknames.get(row.employeeId)}
            onSave={(person, nickname) => void saveNickname(person, nickname)}
            onRest={(employeeId) => holdNickname(employeeId, null)}
          />
        ) : row.nickname == null ? (
          <span className="text-slate-400">—</span>
        ) : (
          <span className="whitespace-normal leading-snug">{row.nickname}</span>
        ),
    },
    {
      key: 'jobTitle',
      header: t('atm.crewRoles.columns.jobTitle'),
      render: (row) =>
        row.jobTitle === null ? (
          <span className="text-slate-400">—</span>
        ) : (
          <span className="whitespace-normal leading-snug text-slate-600 dark:text-slate-300">
            {localized(row.jobTitle.name, locale)}
          </span>
        ),
    },
    {
      key: 'role',
      header: t('atm.crewRoles.columns.role'),
      align: 'center',
      render: (row) => roleToggle(row),
    },
  ];

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME} data-atm-crew-roles="true">
        <PageHeader
          title={t('atm.crewRoles.title')}
          actions={roles.data !== undefined && !canPlan ? <ViewOnlyMark /> : undefined}
        />

        {/* «الفرع» first (DA-22), then the search, the counts and the rule (B2). */}
        <div className={CREW_PLAN_BAR} data-atm-crew-roles-bar="true">
          <FilterWithIcon
            icon={FILTER_ICON.branch}
            tone="text-violet-600 dark:text-violet-300"
            className="w-full shrink-0 sm:w-36"
          >
            <Select
              density="tight"
              data-crew-branch="true"
              aria-label={t('atm.crew.branch')}
              title={t('atm.crew.branch')}
              value={branch ?? ''}
              disabled={branches.length < 2}
              onChange={(event) => setBranch(event.target.value)}
              className={BRANCH_SELECT}
            >
              {branch === null && <option value="">{t('atm.crew.branchSelect')}</option>}
              {branches.map((offered) => (
                <option key={offered.id} value={offered.id}>
                  {localized(offered.name, locale)}
                </option>
              ))}
            </Select>
          </FilterWithIcon>
          <FilterWithIcon
            icon={FILTER_ICON.person}
            tone="text-sky-600 dark:text-sky-400"
            className="w-full shrink-0 sm:w-64"
          >
            <Input
              type="search"
              density="tight"
              data-atm-crew-roles-search="true"
              aria-label={t('atm.crewRoles.search')}
              placeholder={t('atm.crewRoles.search')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </FilterWithIcon>
          {roles.data !== undefined && (
            <span
              role="status"
              className="min-w-0 text-xs font-black text-slate-700 dark:text-slate-200"
              data-atm-crew-roles-counts="true"
            >
              {t('atm.crewRoles.counts', {
                leaders: formatNumber(counts.leaders, locale),
                specialists: formatNumber(counts.specialists, locale),
                reserves: formatNumber(counts.reserves, locale),
                out: formatNumber(counts.out, locale),
                unset: formatNumber(counts.unset, locale),
              })}
            </span>
          )}
          <span
            className="flex min-w-0 items-center gap-1 text-[11px] font-semibold leading-4 text-slate-500 dark:text-slate-400"
            data-atm-crew-roles-rule="true"
          >
            <BoardIcon d={[...PLAN_ICON.rank]} className="h-3.5 w-3.5 shrink-0" />
            {t('atm.crewRoles.rule')}
          </span>
        </div>

        {/* §21 (RT-5): which source lists the people — the ticked job titles, or the leader list's
            departments; none for 'none', whose notice already says it. */}
        {branch !== null && sourceKey !== null && (
          <p
            className="text-[11px] font-semibold leading-4 text-slate-500 dark:text-slate-400"
            data-atm-crew-roles-source={
              roles.data?.peopleSource === 'jobTitles' ? 'jobTitles' : 'departments'
            }
          >
            {t(sourceKey)} {settingsLink}
          </p>
        )}

        {/* No branch shown (§10.1 step 4, §19): the context still answering, its refusal, or no branch
            offered — one line, and nothing more is asked or drawn. A branch offered is always shown. */}
        {branch === null ? (
          <p
            className="rounded-md bg-slate-50 px-2 py-1.5 text-xs text-slate-700 dark:bg-slate-900 dark:text-slate-200"
            data-crew-branch-prompt="true"
          >
            {context.isPending ? (
              <Spinner className="h-3.5 w-3.5" />
            ) : context.isError ? (
              <>
                {errorMessage(context.error, locale)}{' '}
                <button
                  type="button"
                  onClick={() => void context.refetch()}
                  className="font-medium underline"
                >
                  {t('common.retry')}
                </button>
              </>
            ) : (
              t('atm.crew.branchNone')
            )}
          </p>
        ) : (
          <>
            {/* The board's notices of §10.8 item 4 on who the crew is — each only when called for. */}
            {roles.data?.peopleSource === 'none' && (
              <p className={NOTICE} data-atm-crew-notice="rosterNone">
                {t('atm.crew.roster.none')} {settingsLink}
              </p>
            )}
            {roles.data?.peopleSource === 'configured' && people.length === 0 && (
              <p className={NOTICE} data-atm-crew-notice="emptyBranch">
                {t('atm.crew.roster.emptyBranch')} {settingsLink}
              </p>
            )}
            {/* §21 (RT-5): titles ticked, nobody of the branch holding one. */}
            {roles.data?.peopleSource === 'jobTitles' && people.length === 0 && (
              <p className={NOTICE} data-atm-crew-notice="emptyTitles">
                {t('atm.crew.roster.emptyTitles')} {settingsLink}
              </p>
            )}
            {/* §20 — «هيعلم على الناس بس اللى عنده ان يكون قائد او اخصائى»: whoever is not set yet
                is not offered on the board, said while anybody is not set. */}
            {counts.unset > 0 && (
              <p className={NOTICE} data-atm-crew-roles-unset="true">
                {t('atm.crewRoles.unsetNotice')}
              </p>
            )}

            <div className={ROLES_TABLE} data-atm-crew-roles-table="true">
              <DataTable
                columns={columns}
                rows={shown}
                rowKey={(row) => row.employeeId}
                loading={roles.isPending}
                // A re-read that failed takes no row away, nor what is being typed in one: the list in
                // hand stays, and the failure is said in a toast.
                error={roles.data === undefined ? roles.error : null}
                onRetry={() => void roles.refetch()}
                empty={
                  people.length > 0 && filtering
                    ? t('atm.crewRoles.noMatch', { term: search.trim() })
                    : t('atm.crewRoles.empty')
                }
                stickyHead
                minColumnWidth={4}
                // Every ATM table keeps its columns' widths while it is filtered (2026-11-03:
                // «عرض الأعمدة فى الجدول بيتغير لما بعمل فلتر !! عايزك تثبته … فى كل الجداول»).
                steadyColumns
                filtered={filtering}
              />
            </div>
          </>
        )}
      </div>
    </PageContainer>
  );
};
