// «لوحة تشغيلة الصراف الآلي» — the ATM vans' crews for one branch's day (docs/12-planning/atm-crew-
// board.md §10.3, §10.5–§10.12; D6–D12).
//
// THE OWNER: «operations/crew-board — الشاشة دى عاوز زيها بس للATM بس مع بعض التغيرات». So this page is
// the CIT board's look, drawn with the CIT board's own pieces (D12 option (b): its frame, toolbar, bar,
// chips, slots, pools, slot list, van list, row boxes, swap window and undo history — `modules/
// operations`, the documented exception of §10.3), told by `CrewPlanScopeProvider value="atm"` which
// screen it is on, over its OWN row model (`lib/atm-crew-plan.ts`). The changes, each the owner's:
//   · A1 «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه برضو» — «القطاع» before «الاتجاه»,
//     from «القطاعات» of «البيانات المرجعية» (`SectorPicker`);
//   · A2 «الملاحظات هنشيلها» — no notes, anywhere: the table, Excel, the swap's fields, «تراجع»;
//   · A3 «العربية اللى هتظهر الافتراضى انها شفت صباحى ولما ادوس على + اللى جمب اللى بيمسح العربيه يبقى
//     يعتبر فيها صفين الاول الصباحى والتانى المسائى بلون مختلف» — every van opens as its morning row;
//     «+» right after the bin adds its evening row under it, its ☾ chip on it, in the colour picked
//     on it or none (2026-12-08); Q-shifts — a row may instead work «صباحي ومسائي», and a person may
//     sit on a morning row and an evening row;
//   · A4 «العربيات اللى تظهر اللى هى متعينه ATM فقط والقادة والاخصائيين اللى متعينين من الhr انهم ATM» —
//     the server answers the branch's ATM vans and its ATM crew only;
//   · A5 «الجزء بتاع الفلاتر اللى فوق الاخصائيين والقادة اللى تحت السيرش شيله بس سيب السيرش» — the pools
//     keep their search, without the requirement icons under it (`flagFilters={false}`);
//   · B1 «القادة واحد بس و أخصائي 1 يبقى 1 بس و أخصائي 2 يبقى 1 بس» — one person a slot
//     (`capacity={1}`); B2 «وممكن احط اخصائى مكان القائد لكن العكس لا» — the leader's slot takes a
//     specialist too, a specialist's slot never a leader (`atmResolveDrop`, the slot list's `offer`,
//     `ATM_SWAP_MODEL`);
//   · §21 «احتياطي» — «الاحتياطى يظهر مكان القائد بس فى الاخر خالص لون مختلف عن القادة», «خانة القائد
//     بس»: the reserves at the very end of «القادة» under «الاحتياطي · N» (`atmPoolListing`, P8), in
//     their own tone with their own word (P9, `RESERVE_LOOK`), last in «القائد»'s list, refused by
//     every gesture in a specialist's slot in words that name them reserves (`RESERVE_SLOT`);
//   · Q-scope «نقل الاموال و ATM كل فرع لوحده» — one branch: «الفرع» is the bar's first control, the
//     context answers which branches the caller may read and plan, and every read and the save name it
//     (the server checks each against the caller's grants — a branch sent from here is no security
//     fact).
//
// NOT CARRIED (§1.4, told to the owner): «الطاقم الثابت», «ألوان الأنواع», the direction box's «إضافة
// إلى القائمة», the «محصنات» counts. Nothing is written until «حفظ»: the whole day of the branch, with
// the version and the `filedAs` the board answered (§8.7).
//
// `?date=` and `?branch=` are what the URL holds: an empty date means TOMORROW on the Cairo calendar,
// resolved by the server (DA-1); the branch is remembered, the day never.
//
// §22 S14.4 (SC-26): the board's body — the table, the pools, the bar's shared controls, the gestures,
// the draft and «حفظ»'s checks — is `AtmCrewPlanBody` (`components/crew/AtmCrewPlanBody.tsx`). This page
// keeps the day: the address, the reads, the save's body (`toAtmPlan`), the record (`isCrewRecord`,
// the lost count's toast and mark), the day box and «العودة إلى اليوم».
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { cn } from '../../../shared/lib/cn';
import { formatNumber } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAppSelector } from '../../../store';
import { BoardIcon } from '../../fleet/components/FuelCardBoard';
import { RecordMark } from '../../operations/components/CrewPlanFrame';
import { CrewPlanScopeProvider } from '../../operations/components/crew-plan-scope';
import { DayBox, dayText } from '../../operations/components/SecuredDistributionParts';
import { BRAND_BUTTON } from '../../operations/components/ShipmentsBoard';
import { SHIPMENT_PATH } from '../../operations/components/shipment-icons';
import { pickBoardBranch } from '../../operations/lib/crew-branch';
import { isCrewRecord } from '../../operations/lib/crew-record';
import { useCairoToday } from '../../operations/lib/use-cairo-today';
import { useAtmCrewBoard, useAtmCrewContext, useSaveAtmCrewPlan } from '../api/crew-queries';
import { toAtmPlan, toAtmRows, type AtmPlanRow } from '../lib/atm-crew-plan';
import {
  AtmCrewPlanBody,
  NARROW_WORD_ACT,
  NARROW_WORD_ICON,
  WORD_ACT,
  type AtmCrewPlanBodyApi,
} from '../components/crew/AtmCrewPlanBody';

/**
 * Remembered across visits: «الفرع» (docs/12-planning/atm-crew-board.md §10.1 step 3). Never the day
 * — the day is the board, and an empty one means tomorrow.
 */
const REMEMBERED_FILTERS = ['branch'] as const;

/** `?date=` empty means TOMORROW, resolved by the server (DA-1). */
const resolveDay = (raw: string | null): string | null =>
  raw !== null && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;

/** No answer yet: nothing listed — one empty list, the same on every render. */
const NONE: readonly never[] = [];

export const AtmCrewBoardPage = (): JSX.Element => (
  <CrewPlanScopeProvider value="atm">
    <AtmCrewBoard />
  </CrewPlanScopeProvider>
);

const AtmCrewBoard = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const date = resolveDay(sp.get('date'));
  // «الفرع» (§10.1): the branches the server lets this caller read come first; the address only
  // picks among them (`pickBoardBranch`) — a branch it does not offer is never asked of the server.
  const context = useAtmCrewContext();
  const branch = pickBoardBranch(sp.get('branch'), context.data);
  const branches = context.data?.branches ?? NONE;
  // The address says the branch shown, written back in place once the remembered view has had its
  // turn — on a bare arrival it restores itself in the same pass (the CIT board's `arrived`, §10.2.1).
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

  const board = useAtmCrewBoard(date, branch);
  const day = date ?? board.data?.date ?? '';
  // A past day is its RECORD: read only, for everyone (the server's `past` once the read is in, and
  // midnight passing on this screen — the CIT board's `isCrewRecord`).
  const liveToday = useCairoToday();
  const isRecord = isCrewRecord(
    day,
    liveToday,
    board.data === undefined ? null : { board: board.data, arrivedAt: board.dataUpdatedAt },
  );
  // DA-23 — the branch's own plan rule, as the save applies it.
  const canPlan = mayPlan && branchCanPlan && !isRecord;
  const saveCrew = useSaveAtmCrewPlan();

  const serverRows = useMemo(() => toAtmRows(board.data), [board.data]);
  /** The draft's key (DC-16): another (day, branch) answered starts a new draft, the same one rebases. */
  const identity = board.data === undefined ? null : `${board.data.date}|${board.data.branch.id}`;

  // The board left open past midnight with work not saved: the record no longer draws it, so it is
  // SAID — once as it happens, and on the record's mark while it stands. The body counts it.
  const [lostOnRecord, setLostOnRecord] = useState(0);
  useEffect(() => {
    if (lostOnRecord === 0) return;
    toast.warning(
      t('operations.crewPlan.record.unsavedTitle'),
      t('operations.crewPlan.record.unsaved', { count: formatNumber(lostOnRecord, locale) }),
    );
    // Once per count the record drops — not on every render.
  }, [lostOnRecord]);

  /**
   * «حفظ» (§8.7): the whole day of the branch, as the draft holds it, with the version and the
   * `filedAs` the board answered. The answered board is the draft again; a refusal is thrown as received.
   */
  const save = async (
    draft: readonly AtmPlanRow[],
  ): Promise<{ rows: readonly AtmPlanRow[]; changedCount: number }> => {
    // Never: the body saves only once a branch is shown and the board has answered (`identity`).
    if (branch === null || board.data === undefined) throw new Error('No board to save');
    const sent = toAtmPlan(day, branch, board.data.version, board.data.filedAs, draft);
    const answer = await saveCrew.mutateAsync({ body: sent.body, asked: date });
    return { rows: toAtmRows(answer), changedCount: answer.changedCount };
  };

  // The branch's ATM vans (§10.8 item 4): its roster and held ATM vans, the free ones, and those the
  // server left out of the free list because nothing names them.
  const atmVanCount =
    board.data === undefined
      ? null
      : board.data.vans.filter((van) => van.isAtmVan).length +
        board.data.freeVans.length +
        board.data.unidentifiedVehicles;

  /** Another day — through the body's leave dialog with work unsaved, as another branch (DC-16). */
  const daySetter =
    (api: AtmCrewPlanBodyApi) =>
    (value: string): void =>
      api.confirmLeave(() => {
        const next = new URLSearchParams(sp);
        if (value === '') next.delete('date');
        else next.set('date', value);
        setSp(next);
      });
  /** The bar's slot, after «الفرع»: the day. */
  const dayBar = (api: AtmCrewPlanBodyApi): ReactNode => {
    const setDay = daySetter(api);
    return (
      <DayBox label={t('operations.crewPlan.day')} value={day} min="" onChange={setDay} hideLabel />
    );
  };
  /** The acts' slot, first: a past day's record mark and «العودة إلى اليوم». */
  const recordMarks = (api: AtmCrewPlanBodyApi): ReactNode => {
    if (!isRecord) return null;
    const setDay = daySetter(api);
    return (
      <>
        <RecordMark
          day={day}
          dayLabel={dayText(`${day}T00:00:00.000Z`)}
          lost={lostOnRecord}
          className={cn(WORD_ACT, NARROW_WORD_ACT)}
          iconClassName={NARROW_WORD_ICON}
        />
        <button
          type="button"
          data-crew-record-today="true"
          onClick={() => setDay(liveToday)}
          title={t('operations.crewPlan.record.todayHint', {
            day: dayText(`${liveToday}T00:00:00.000Z`),
          })}
          className={cn(BRAND_BUTTON, WORD_ACT, NARROW_WORD_ACT)}
        >
          <BoardIcon
            d={[...SHIPMENT_PATH.calendar]}
            className={cn('h-3.5 w-3.5', NARROW_WORD_ICON)}
          />
          {t('operations.crewPlan.record.today')}
        </button>
      </>
    );
  };

  return (
    <AtmCrewPlanBody
      identity={identity}
      serverRows={serverRows}
      frozen={isRecord}
      onLost={setLostOnRecord}
      canPlan={canPlan}
      loading={board.isPending}
      error={board.error}
      onRetry={() => void board.refetch()}
      noRows={t('operations.crew.noVehicles')}
      noVans={atmVanCount === 0 ? t('atm.crew.noVans') : null}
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
        none: t('atm.crew.branchNone'),
      }}
      people={board.data?.people ?? NONE}
      peopleSource={board.data?.peopleSource ?? null}
      sectors={board.data?.sectors ?? NONE}
      directions={board.data?.directions ?? NONE}
      shiftTypes={board.data?.shiftTypes ?? NONE}
      workshopVehicleIds={board.data?.workshopVehicleIds ?? NONE}
      unidentifiedVehicles={board.data?.unidentifiedVehicles ?? 0}
      vanless={{ freeVans: board.data?.freeVans ?? NONE }}
      workshopChip
      save={save}
      savedKey="atm.crew.saved"
      excel={{ stem: t('atm.crew.fileStem'), day: day || 'board' }}
      slots={{ bar: dayBar, marks: recordMarks }}
    />
  );
};
