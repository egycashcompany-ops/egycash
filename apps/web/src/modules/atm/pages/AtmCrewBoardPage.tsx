// «لوحة تشغيلة الصراف الآلي» — the ATM vans' crews for one branch's day (docs/12-planning/atm-crew-
// board.md §10.3, §10.5–§10.12; D6–D12).
//
// THE OWNER: «operations/crew-board — الشاشة دى عاوز زيها بس للATM بس مع بعض التغيرات». So this page is
// the CIT board's look, drawn with the CIT board's own pieces (D12 option (b): its frame, toolbar, bar,
// chips, slots, pools, slot list, van list, row boxes, swap window and undo history — `modules/
// operations`, the documented exception of §10.3), told by `CrewPlanScopeProvider value="atm"` which
// screen it is on, over its OWN row model (`lib/atm-crew-plan.ts`). The changes, each the owner's:
//   · A1 «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه برضو» — «القطاع» before «الاتجاه»,
//     from the branch's own «القطاعات والخطوط» (`SectorPicker`), «الاتجاه» from its lines (`LinePicker`);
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
//     `atmSwapModel`);
//   · §21 «احتياطي» — «الاحتياطى يظهر مكان القائد بس فى الاخر خالص لون مختلف عن القادة», «خانة القائد
//     بس»: the reserves at the very end of «القادة» under «الاحتياطي · N» (`atmPoolListing`, P8), in
//     their own tone with their own word (P9, `RESERVE_LOOK`), last in «القائد»'s list, refused by
//     every gesture in a specialist's slot in words that name them reserves (`RESERVE_SLOT`);
//   · Q-scope «نقل الاموال و ATM كل فرع لوحده» — one branch: «الفرع» is the bar's first control, the
//     context answers which branches the caller may read and plan, and every read and the save name it
//     (the server checks each against the caller's grants — a branch sent from here is no security
//     fact).
//
// NOT CARRIED (§1.4, told to the owner): «ألوان الأنواع», the direction box's «إضافة إلى القائمة», the
// «محصنات» counts. («الطاقم الثابت» left this list with §22: a page of its own, /atm/standing-crew,
// that this board shows by itself on a day never saved — below.) Nothing is written until «حفظ»: the
// whole day of the branch, with the version and the `filedAs` the board answered (§8.7).
//
// `?date=` and `?branch=` are what the URL holds: an empty date means TOMORROW on the Cairo calendar,
// resolved by the server (DA-1); the branch is remembered, the day never.
//
// §22 S14.4 (SC-26): the board's body — the table, the pools, the bar's shared controls, the gestures,
// the draft and «حفظ»'s checks — is `AtmCrewPlanBody` (`components/crew/AtmCrewPlanBody.tsx`). This page
// keeps the day: the address, the reads, the save's body (`toAtmPlan`), the record (`isCrewRecord`,
// the lost count's toast and mark), the day box and «العودة إلى اليوم».
//
// §22 S14.5 (§22.9) — «يظهر لوحده زي الحركة»: on a day no branch filed as this one ever saved, the
// read answers the standing crew «الطاقم الثابت» projected onto it (`projection`); the draft starts
// from it (`toAtmRows`), the body keeps it with «حفظ» untouched (`projected`), and this page marks it —
// «الطاقم الثابت», what was not carried, and on a past day the words «الطاقم الثابت بعلامة» asked for
// in place of the record mark (SC-10, SC-13) — and says it under the Excel sheet's table (SC-19).
//
// §24.2 — «عاوز زرار ادوس عليه يحمل الطاقم الثابت تلققائى فى اليومى» (2026-12-23): a day once saved no
// longer shows the standing crew by itself, so «تحميل الطاقم الثابت» asks it for that day (`standing`)
// and the body lays it over the draft's empty vans. What it did not carry is on the same mark.
//
// §26 — «فى شاشة اليومى يبقى فيه تحميل طقم ثابت واحد او اتنين» (2026-12-24): the button is a press for
// each of the branch's two. The first is still the one a day never saved shows by itself; the second,
// loaded over it, takes its place, and the mark then speaks of the second.
//
// §25 — «يبقى فيه زرار فوق بحدد الوقت اللى المفروض التشغيلة تروح فيه للقادة والاخصائيين»
// (2026-12-23): `CrewReleaseControl`, before every other mark. The branch's one time, whatever the day.
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type AtmCrewStandingDto, type AtmStandingOrdinal, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAppSelector } from '../../../store';
import { BoardIcon } from '../../fleet/components/FuelCardBoard';
import { RecordMark, ViewOnlyMark } from '../../operations/components/CrewPlanFrame';
import { CrewPlanScopeProvider } from '../../operations/components/crew-plan-scope';
import { DayBox, dayText } from '../../operations/components/SecuredDistributionParts';
import { BRAND_BUTTON } from '../../operations/components/ShipmentsBoard';
import { SHIPMENT_PATH } from '../../operations/components/shipment-icons';
import { PLAN_ICON } from '../../operations/components/crew-plan-icons';
import { pickBoardBranch } from '../../operations/lib/crew-branch';
import { isCrewRecord } from '../../operations/lib/crew-record';
import { useCairoToday } from '../../operations/lib/use-cairo-today';
import { vanName } from '../../operations/lib/crew-vehicles';
import { getAtmCrewStandingFor } from '../api/crew-api';
import { useAtmCrewBoard, useAtmCrewContext, useSaveAtmCrewPlan } from '../api/crew-queries';
import { toAtmPlan, toAtmRows, type AtmPlanRow } from '../lib/atm-crew-plan';
import { standingLeftOffLines, standingMarkOf } from '../lib/atm-standing-words';
import { AtmCrewPlanBody, type AtmCrewPlanBodyApi } from '../components/crew/AtmCrewPlanBody';
import { TouchNote } from '../components/crew/AtmCrewTouch';
import { CrewReleaseControl } from '../components/crew/CrewReleaseControl';
import { TouchDay, TouchRecordNote, TouchStandingNote } from '../components/crew/AtmCrewTouchDay';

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

/** What the standing mark says: which crew, the day's words, and what was not carried, a line each. */
interface MarkWords {
  title: string;
  hint: string;
  leftOff: readonly string[];
}

/**
 * §22.9.2 (SC-13) — «الطاقم الثابت»: the day shows the standing crew, not a saved plan. The workshop
 * chip's pattern — focusable, its words in `title` and in a description a screen reader reads: the
 * day's words (`hint`, a day to come or a past one), then what was not carried, one line each, and
 * «· لم يُنقل N» on the chip when anything was.
 */
const StandingMark = ({ title, hint, leftOff }: MarkWords): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const wordsId = useId();
  const words = [
    hint,
    ...(leftOff.length === 0 ? [] : [t('atm.crew.standing.leftOffTitle'), ...leftOff]),
  ];
  return (
    <>
      <span
        data-standing-mark="true"
        data-standing-left-off={String(leftOff.length)}
        tabIndex={0}
        aria-describedby={wordsId}
        title={words.join('\n')}
        className="inline-flex shrink-0 cursor-help items-center gap-1 whitespace-nowrap rounded-lg border border-violet-200 bg-violet-50 px-2 py-1.5 text-[11px] font-black text-violet-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/60 sm:gap-1.5 sm:px-3 sm:py-2 sm:text-xs dark:border-violet-400/30 dark:bg-violet-400/10 dark:text-violet-200"
      >
        <BoardIcon d={PLAN_ICON.pin} className="h-3.5 w-3.5" />
        {title}
        {leftOff.length > 0 && (
          <span>
            {' · '}
            {t('atm.crew.standing.leftOff', { count: formatNumber(leftOff.length, locale) })}
          </span>
        )}
      </span>
      <span id={wordsId} className="sr-only">
        {words.join(' ')}
      </span>
    </>
  );
};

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
  // §22.9 — the standing crew projected onto a day never saved, or null (a saved day, or none).
  const projection = board.data?.projection ?? null;
  const whichOf = (ordinal: AtmStandingOrdinal): string => t(`atm.standingCrew.ordinal.${ordinal}`);
  /**
   * The day's words while it is not saved (§22.9.2): a day to come, or a past day (the record test,
   * SC-10) — of the first crew, which shows by itself, or of the one loaded over it (§26).
   */
  const standingHint = (loaded: AtmStandingOrdinal | null): string | null =>
    projection === null
      ? null
      : t(isRecord ? 'atm.crew.standing.markHintPast' : 'atm.crew.standing.markHint', {
          which: whichOf(isRecord ? 'first' : (loaded ?? 'first')),
        });
  /** What was not carried, one line each (`standingLeftOffLines`), with its van: a person, a van by its name. */
  const leftOffLines = useMemo(() => {
    if (projection === null || board.data === undefined) return NONE;
    const people = new Map(board.data.people.map((one) => [one.employeeId, one.fullNameAr]));
    const vans = new Map(
      [...board.data.vans, ...board.data.freeVans].map((van) => [van.vehicleId, vanName(van)]),
    );
    const lines = standingLeftOffLines(
      projection.leftOff,
      (employeeId) => people.get(employeeId) ?? t('operations.crewPlan.unknownPerson'),
      (vehicleId) => vans.get(vehicleId) ?? null,
      t,
    );
    return projection.leftOff.map(({ vehicleId }, at) => ({ vehicleId, line: lines[at] ?? '' }));
  }, [projection, board.data, t]);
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

  /** «تحميل الطاقم الثابت» (§24.2): asked for the day the board answered, never the address's. */
  const askStanding = (ordinal: AtmStandingOrdinal): Promise<AtmCrewStandingDto> => {
    // Never: the body asks only with a board on the screen (`identity`).
    if (board.data === undefined) throw new Error('No board to load onto');
    return getAtmCrewStandingFor(board.data.date, board.data.branch.id, ordinal);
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
    if (api.touch) return <TouchDay day={day} locale={locale} onChange={setDay} />;
    return (
      <DayBox label={t('operations.crewPlan.day')} value={day} min="" onChange={setDay} hideLabel />
    );
  };
  /**
   * The mark's words (`standingMarkOf`): the unsaved day's own; or, once «تحميل الطاقم الثابت» left
   * something off (§24.2), the load's. A line of the crew the mark does not name says its crew (§26).
   * Null: no mark; a record has its own, and nothing of a draft it no longer draws.
   */
  const markOf = (api: AtmCrewPlanBodyApi): MarkWords | null => {
    const loaded = isRecord ? null : api.loaded;
    const mark = standingMarkOf({
      projected: projection !== null,
      loaded,
      day: leftOffLines.map(({ line }) => line),
      loads: isRecord ? NONE : api.notLoaded,
    });
    if (mark === null) return null;
    const nameOf = (ordinal: AtmStandingOrdinal): string =>
      t('atm.crew.standing.mark', { which: whichOf(ordinal) });
    const otherName = nameOf(mark.crew === 'first' ? 'second' : 'first');
    return {
      title: nameOf(mark.crew),
      hint:
        standingHint(loaded) ?? t('atm.crew.standing.load.markHint', { which: whichOf(mark.crew) }),
      leftOff: [...mark.own, ...mark.other.map((line) => `${otherName}: ${line}`)],
    };
  };
  /** The same on the cards (§23), in words: a finger opens no tip. */
  const touchNotes = (api: AtmCrewPlanBodyApi, mark: ReturnType<typeof markOf>): ReactNode => (
    <>
      {mark !== null ? (
        <>
          <TouchStandingNote hint={mark.hint} leftOff={mark.leftOff} locale={locale} />
          {isRecord && <TouchNote>{t('operations.crewPlan.viewOnlyMark')}</TouchNote>}
        </>
      ) : (
        isRecord && <TouchRecordNote day={day} lost={lostOnRecord} locale={locale} />
      )}
      {isRecord && (
        <button
          type="button"
          data-crew-record-today="true"
          onClick={() => daySetter(api)(liveToday)}
          className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-brand-300 bg-white text-[15px] font-bold text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-brand-500/50 dark:bg-slate-900 dark:text-brand-200"
        >
          <BoardIcon d={[...SHIPMENT_PATH.calendar]} className="h-5 w-5" />
          {t('operations.crewPlan.record.today')}
        </button>
      )}
    </>
  );
  /**
   * «وقت نزول التشغيلة» (§25), first on the page. A past day keeps the words of one that went out, and
   * offers no time to set: it is a record.
   */
  const release = (touch: boolean): ReactNode =>
    board.data === undefined || (isRecord && board.data.release.releasedAt === null) ? null : (
      <CrewReleaseControl
        key={`${board.data.branch.id}|${day}`}
        board={{
          branchId: board.data.branch.id,
          branchName: localized(board.data.branch.name, locale),
          day,
          saved: board.data.version > 0,
          release: board.data.release,
        }}
        canSet={canPlan}
        touch={touch}
        locale={locale}
      />
    );
  /**
   * The acts' slot, after it: a past day's record mark and «العودة إلى اليوم»; the standing mark on a
   * day that shows the standing crew (§22.9.2). A past one is no record — its words say so — so the
   * standing mark stands where the record mark would, with «للعرض فقط» beside it (SC-10).
   */
  const dayMarks = (api: AtmCrewPlanBodyApi): ReactNode => (
    <>
      {release(api.touch)}
      {marksAfter(api)}
    </>
  );
  const marksAfter = (api: AtmCrewPlanBodyApi): ReactNode => {
    const mark = markOf(api);
    if (api.touch) return touchNotes(api, mark);
    const standing = mark === null ? null : <StandingMark {...mark} />;
    if (!isRecord) return standing;
    const setDay = daySetter(api);
    return (
      <>
        {standing === null ? (
          <RecordMark day={day} dayLabel={dayText(`${day}T00:00:00.000Z`)} lost={lostOnRecord} />
        ) : (
          <>
            {standing}
            <ViewOnlyMark />
          </>
        )}
        <button
          type="button"
          data-crew-record-today="true"
          onClick={() => setDay(liveToday)}
          title={t('operations.crewPlan.record.todayHint', {
            day: dayText(`${liveToday}T00:00:00.000Z`),
          })}
          className={BRAND_BUTTON}
        >
          <BoardIcon d={[...SHIPMENT_PATH.calendar]} className="h-3.5 w-3.5" />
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
      projected={board.data?.projection != null}
      unsaved={board.data?.version === 0 && serverRows.every((row) => row.crewId === null)}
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
      notInCrew={board.data?.notInCrew ?? 0}
      sectors={board.data?.sectors ?? NONE}
      directions={board.data?.directions ?? NONE}
      shiftTypes={board.data?.shiftTypes ?? NONE}
      workshopVehicleIds={board.data?.workshopVehicleIds ?? NONE}
      unidentifiedVehicles={board.data?.unidentifiedVehicles ?? 0}
      vanless={{ freeVans: board.data?.freeVans ?? NONE }}
      standing={askStanding}
      standingLeftOff={leftOffLines}
      workshopChip
      touchPage={{ tab: 'board', title: t('atm.crew.title') }}
      save={save}
      savedKey="atm.crew.saved"
      excel={{ stem: t('atm.crew.fileStem'), day: day || 'board', trailer: standingHint }}
      slots={{ bar: dayBar, marks: dayMarks }}
    />
  );
};
