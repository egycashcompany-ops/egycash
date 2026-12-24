// «الطاقم الثابت للصراف الآلي» — each ATM van's usual crew, for one branch, with no date
// (docs/12-planning/atm-crew-board.md §22, §22.8; SC-1, SC-4, SC-20, SC-26–SC-28).
//
// THE OWNER, 2026-12-08 and 2026-12-09:
//   · «/atm/crew-board عاوز اعمل منها الطاقم الثابت برضو» and «لا عاوزها زى الحركه كدا» — a page of its
//     own, like Fleet's «الطقم الثابت», drawn with «لوحة تشغيلة الصراف الآلي»'s pieces: this page is
//     the board's body (`AtmCrewPlanBody`) over the standing rows (`lib/atm-standing-plan.ts`);
//   · «صباحي ومسائي» — each van's «صباحي» (or «صباحي ومسائي») row and, after «+», its «مسائي» row,
//     drawn as one card;
//   · «كل حاجة في الصف» and «يحفظ اللون كمان» — the crew, «القطاع», «الاتجاه», «التوقيت», «النوع»,
//     the shift and the row's colour;
//   · «يظهر لوحده زي الحركة» — what is saved here shows by itself on every day of the branch's board
//     not yet saved, and changes no saved day (the rule line under the title says so).
//
// TWO CREWS (§26) — the owner, 2026-12-24: «يبقى فى اتنين طقم ثابت مش واحد». «الطاقم الأول» and «الطاقم
// الثاني» are two tabs of this page (`?crew=second`), each its own rows, version and «حفظ»; going from
// one to the other is leaving a draft, as another branch is. The first is the one that shows by itself;
// the second reaches a day by the board's button. The crew is not remembered: the page opens on the first.
//
// ONE BRANCH, NO DATE. «الفرع» is the bar's first control and is remembered (`?branch=`); the page
// reads no other parameter but the crew, is never a record, and asks no day: nobody fades as away, the workshop
// is said on a van's card and never enforced (SC-20, SC-27). Every active ATM van of the branch is a
// row (SC-4); there is no van-less row (`vanless={null}`, SC-2). The server decides which branches
// this caller reads and plans; a branch sent from here only selects inside that reach.
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type AtmStandingOrdinal } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { PageHeader } from '../../../platform/layout/PageContainer';
import { useCan } from '../../../platform/rbac/Can';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { CrewPlanScopeProvider } from '../../operations/components/crew-plan-scope';
import { pickBoardBranch } from '../../operations/lib/crew-branch';
import { cairoToday } from '../../operations/lib/shipment-history';
import { useAtmCrewContext, useAtmStandingCrew, useSaveAtmStandingCrew } from '../api/crew-queries';
import { type AtmPlanRow } from '../lib/atm-crew-plan';
import { toAtmStandingPlan, toAtmStandingRows } from '../lib/atm-standing-plan';
import { AtmCrewPlanBody, type AtmCrewPlanBodyApi } from '../components/crew/AtmCrewPlanBody';
import { StandingTabs } from '../components/crew/StandingOrdinal';

/** Remembered across visits: «الفرع» — and nothing else; the standing crew is no day's. */
const REMEMBERED_FILTERS = ['branch'] as const;

/** No answer yet: nothing listed — one empty list, the same on every render. */
const NONE: readonly never[] = [];

export const AtmStandingCrewPage = (): JSX.Element => (
  <CrewPlanScopeProvider value="atm">
    <AtmStandingCrew />
  </CrewPlanScopeProvider>
);

const AtmStandingCrew = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  // «الفرع» (SC-4): the branches the server lets this caller read come first; the address only picks
  // among them (`pickBoardBranch`), as on the board — the board's own context answers both pages.
  const context = useAtmCrewContext();
  const branch = pickBoardBranch(sp.get('branch'), context.data);
  const branches = context.data?.branches ?? NONE;
  // The address says the branch shown, written back in place once the remembered view has had its
  // turn — the board's `arrived`.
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
  // The board's grants (SC-5): `atmCrew.plan` on the branch shown. No day, so no record.
  const canPlan = can('atmCrew.plan') && branchCanPlan;

  const ordinal: AtmStandingOrdinal = sp.get('crew') === 'second' ? 'second' : 'first';
  const standing = useAtmStandingCrew(branch, ordinal);
  const saveStanding = useSaveAtmStandingCrew();
  const data = standing.data;
  const serverRows = useMemo(() => toAtmStandingRows(data), [data]);
  /** The draft's key: another branch or crew answered starts a new draft, the same one rebases. */
  const identity = data === undefined ? null : `${data.branch.id}|${data.ordinal}`;

  /**
   * «حفظ» (§22.7.3): the whole page of the branch, as the draft holds it, with the version, the
   * `filedAs` and the vans the page answered. The answered page is the draft again; a refusal is
   * thrown as received.
   */
  const save = async (
    draft: readonly AtmPlanRow[],
  ): Promise<{ rows: readonly AtmPlanRow[]; changedCount: number }> => {
    // Never: the body saves only once a branch is shown and the page has answered (`identity`).
    if (branch === null || data === undefined) throw new Error('No standing crew to save');
    const sent = toAtmStandingPlan(branch, data, draft);
    const answer = await saveStanding.mutateAsync(sent.body);
    return { rows: toAtmStandingRows(answer), changedCount: answer.changedCount };
  };

  /** The other crew is another draft: through the body's leave dialog, as another branch. */
  const tabs = (api: AtmCrewPlanBodyApi): JSX.Element => (
    <StandingTabs
      ordinal={ordinal}
      touch={api.touch}
      onChange={(next) =>
        api.confirmLeave(() => {
          const address = new URLSearchParams(sp);
          if (next === 'first') address.delete('crew');
          else address.set('crew', next);
          setSp(address);
        })
      }
    />
  );
  /** What this crew does on the days: the first shows by itself, the second when it is loaded. */
  const rule = t(`atm.standingCrew.rule.${ordinal}`);
  /** Above the frame: the title (no subtitle), the two crews and the one line that says what it does. */
  const head = (api: AtmCrewPlanBodyApi): JSX.Element => (
    <>
      <PageHeader title={t('atm.standingCrew.title')} toolbar={tabs(api)} />
      <p
        data-atm-standing-rule={ordinal}
        className="mb-3 text-xs font-semibold text-slate-500 dark:text-slate-400"
      >
        {rule}
      </p>
    </>
  );

  return (
    <AtmCrewPlanBody
      identity={identity}
      serverRows={serverRows}
      frozen={false}
      projected={false}
      unsaved={false}
      canPlan={canPlan}
      loading={standing.isPending}
      error={standing.error}
      onRetry={() => void standing.refetch()}
      // A branch with no active ATM van says so; one whose only vans have no code and no plate does
      // not — the notice above the table counts them (SC-28; code review of §22).
      noRows={
        (data?.unidentifiedVehicles ?? 0) > 0
          ? t('atm.standingCrew.noListedVans')
          : t('atm.standingCrew.noVans')
      }
      noVans={null}
      branch={{
        id: branch,
        options: branches,
        // Another branch is another draft: the body runs it through the leave dialog.
        onChange: (value) => {
          const next = new URLSearchParams(sp);
          next.set('branch', value);
          setSp(next);
        },
        pending: context.isPending,
        error: context.isError ? context.error : null,
        onRetry: () => void context.refetch(),
        none: t('atm.standingCrew.branchNone'),
      }}
      people={data?.people ?? NONE}
      peopleSource={data?.peopleSource ?? null}
      notInCrew={data?.notInCrew ?? 0}
      sectors={data?.sectors ?? NONE}
      directions={data?.directions ?? NONE}
      shiftTypes={data?.shiftTypes ?? NONE}
      workshopVehicleIds={data?.workshopVehicleIds ?? NONE}
      unidentifiedVehicles={data?.unidentifiedVehicles ?? 0}
      vanless={null}
      workshopChip={false}
      head={head}
      touchPage={{
        tab: 'standing',
        title: t('atm.standingCrew.title'),
        note: rule,
      }}
      // On the cards the two crews stand where the board has its day; the table has them in its head.
      slots={{ bar: (api) => (api.touch ? tabs(api) : null) }}
      save={save}
      savedKey="atm.standingCrew.saved"
      // The day it was exported, as cash transfer's standing page names its file.
      excel={{
        stem: `${t('atm.standingCrew.fileStem')}-${ordinal === 'first' ? '1' : '2'}`,
        day: cairoToday(),
        name: t('atm.standingCrew.sheet', { which: t(`atm.standingCrew.ordinal.${ordinal}`) }),
      }}
    />
  );
};
