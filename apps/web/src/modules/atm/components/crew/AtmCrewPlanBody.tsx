// «لوحة تشغيلة الصراف الآلي»'s body (docs/12-planning/atm-crew-board.md §22.8.1, SC-26): the table, the
// pools, the bar's shared controls, the gestures, the draft with its undo and rebase, the pre-save check,
// the refusal on its row, the leave guard, the "no branch" prompt and the people notices — moved out of
// `pages/AtmCrewBoardPage.tsx` with no change of behaviour (S14.4). The board's look, and the owner's
// changes it carries (A1–A5, B1, B2, §21's «احتياطي», Q-scope), are written at the head of that page.
//
// A page around it owns its read, its save and its marks: it passes the server's rows and the key
// whose change starts a new draft (`identity`), whether the rows are a record (`frozen`, the lost
// count reported back through `onLost`), the save as a callback, and two slots for the day's own
// pieces (`bar`: the day box; `marks`: the record mark and «العودة إلى اليوم», and §22's standing
// mark), which receive the leave guard. The board's van-less rows — «إضافة صف بدون سيارة», the «بدون
// سيارة» cell's van picker, the floating van list, giving a van and taking it back — sit behind
// `vanless`. The body reads no address parameter. §22 S14.5: `projected` says the server's rows are
// the standing crew projected onto a day never saved — «حفظ» keeps such a day as shown, untouched
// (§22.9.3). §22 S14.6: «الطاقم الثابت للصراف الآلي» (`pages/AtmStandingCrewPage.tsx`) is this body
// over the standing rows — no van-less row, no day, its header above the frame (`head`).
//
// §23 — below the table's width (`ATM_CREW_TABLE_FROM`) the same draft is drawn as cards for a finger
// (`AtmCrewTouch`): this file decides, hands it the draft, its words and its acts as one model, and
// keeps the two windows both views open (the swap, the leave question).
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import {
  ATM_CREW_SHIFTS,
  ErrorCodes,
  atmCrewPlanIssues,
  type AtmCrewContextDto,
  type AtmCrewFreeVanDto,
  type AtmCrewPeopleSource,
  type AtmCrewPersonDto,
  type AtmCrewRole,
  type AtmCrewSectorDto,
  type AtmCrewShift,
  type AtmCrewLeftOffDto,
  type AtmCrewStandingDto,
  type AtmStandingOrdinal,
  type Locale,
  type OperationsCrewMemberDto,
  type OperationsShiftTypeDto,
} from '@ecms/contracts';
import { ApiError } from '../../../../shared/lib/api-client';
import { errorMessage } from '../../../../shared/lib/errors';
import { useT } from '../../../../platform/localization/useT';
import { useCan } from '../../../../platform/rbac/Can';
import { PageContainer } from '../../../../platform/layout/PageContainer';
import { cn } from '../../../../shared/lib/cn';
import { formatNumber, localized } from '../../../../shared/lib/format';
import { pluralKey } from '../../../../shared/lib/plural';
import { DataTable, type Column } from '../../../../shared/ui/DataTable';
import { Input, Select } from '../../../../shared/ui/form';
import { MoonIcon, PlusIcon, SunIcon, UserIcon } from '../../../../shared/ui/icons';
import { MultiSelect } from '../../../../shared/ui/MultiSelect';
import { Spinner } from '../../../../shared/ui/Spinner';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { useAppSelector } from '../../../../store';
import { BOARD_FRAME } from '../../../fleet/components/board-scroll';
import { pickOne } from '../../../fleet/components/dark-filter-bar';
import { DesignCancel, DesignDialog, DesignSave } from '../../../fleet/components/DesignDialog';
import { FILTER_ICON, FilterWithIcon } from '../../../fleet/components/FilterWithIcon';
import { BoardIcon, NUM, PATH } from '../../../fleet/components/FuelCardBoard';
import { CrewVehicleHoverCode } from '../../../operations/components/BoardCrewCards';
import {
  CREW_PLAN_BAR_LINE,
  CREW_PLAN_CELLS,
  CREW_PLAN_GRID,
  CREW_PLAN_POOL_HEIGHT,
  CREW_PLAN_POOLS,
  CREW_PLAN_TABLE,
  CREW_PLAN_TABLE_SIDE,
  CrewPlanHand,
  FilteredCount,
  HEAD_CHIP,
  HEAD_FIGURE,
  HEAD_STRIP,
  PlainDot,
  ReturnPickedButton,
  ViewOnlyMark,
  countChipTone,
  filteredCountAt,
  targetAt,
  unknownMember,
} from '../../../operations/components/CrewPlanFrame';
import {
  DirectionPicker,
  FloatingPanel,
  RowColourPicker,
  ShiftTypePicker,
  TimePicker,
  VanPicker,
} from '../../../operations/components/CrewPlanControls';
import { CrewPlanPool } from '../../../operations/components/CrewPlanPools';
import { CrewPlanSlot } from '../../../operations/components/CrewPlanSlot';
import { CrewSlotPicker } from '../../../operations/components/CrewSlotPicker';
import { CrewSwapDialog } from '../../../operations/components/CrewSwapDialog';
import { CrewVehiclePicker, NoCodeTag } from '../../../operations/components/CrewVehiclePicker';
import { PLAN_ICON } from '../../../operations/components/crew-plan-icons';
import {
  CrewPlanExtraRoleProvider,
  type CrewPlanExtraRole,
} from '../../../operations/components/crew-plan-tone';
import { ADD_BUTTON, BRAND_BUTTON } from '../../../operations/components/ShipmentsBoard';
import { SHIPMENT_PATH } from '../../../operations/components/shipment-icons';
import {
  ON_TINT,
  ShiftTypeDot,
  rowTint,
  shiftTypeName,
} from '../../../operations/components/shift-type-look';
import {
  CREW_SLOTS,
  EMPTY_POOL_QUERY,
  NO_SHIFT_TYPE,
  PLAN_POOLS,
  awayOf,
  matchesShiftType,
  planRowCard,
  rowPeople,
  shiftTypeStrip,
  type CrewRowColourSetting,
  type CrewSlot,
  type PlanPool,
  type PlanPoolQuery,
  type ShiftTypeFilter,
} from '../../../operations/lib/crew-plan';
import {
  CREW_DRAG_TYPE,
  acceptsDragOver,
  beginDrag,
  droppedMember,
  parseTargetKey,
  refusedAsAway,
  refusedAsNoRole,
  refusedAsNotCrew,
  refusedAsWrongSlot,
  targetKey,
  type DropDecision,
  type DropTarget,
  type RefusedDrop,
} from '../../../operations/lib/crew-drag';
import {
  EMPTY_ROW_FILTER,
  NO_DIRECTION,
  NO_VAN,
  directionFilterOptions,
  isRowFiltering,
  matchesRowFilter,
  vanFilterOptions,
  type PlanRowFilter,
} from '../../../operations/lib/crew-plan-filter';
import {
  changedRowKeys,
  isBoardUndoKey,
  mergeKeyOf,
  rebaseHistory,
  record,
  sealHistory,
  startHistory,
  undo,
  undoableStep,
  type UndoHistory,
  type UndoWhat,
} from '../../../operations/lib/crew-undo';
import { vanName, type VehicleChoice } from '../../../operations/lib/crew-vehicles';
import {
  quickPick,
  replaySwap,
  swapChanged,
  swapStepsOperation,
  type SwapRules,
  type SwapStep,
} from '../../../operations/lib/crew-swap';
import {
  NO_ROW_COLOUR,
  PALETTE,
  resolveRowColour,
  rowColourChoices,
  type PaletteColour,
} from '../../../operations/lib/type-colours';
import { saveReportWorkbook } from '../../../operations/lib/report-export';
import { sideFade, useSideScroll } from '../../../operations/lib/side-scroll';
import { useMinWidth } from '../../lib/useMinWidth';
import { useUnsavedGuard } from '../../lib/useUnsavedGuard';
import {
  ATM_SLOT_CAPACITY,
  ATM_SLOT_OF,
  addOtherShift,
  addableShift,
  atmCardHalves,
  atmChangeCount,
  atmCrewMember,
  atmIsBlank,
  atmLooseNumber,
  atmPartnerOf,
  atmPlanRefusal,
  atmPoolListing,
  atmReleaseVan,
  atmRowShortfall,
  atmSameRow,
  atmSeatsOf,
  atmSentRows,
  atmShortWords,
  atmVanChoices,
  atmWrongSlotOf,
  citRoleOf,
  discardAtmRow,
  freeAtm,
  giveAtmVan,
  isAtmContent,
  isRemovableAtmRow,
  isShiftRefusal,
  isTiedEvening,
  newAtmPairToken,
  orderAtmRows,
  patchAtmRow,
  placeAtm,
  rebaseAtmDraft,
  setShift,
  vehiclelessAtmRow,
  type AtmAddedShift,
  type AtmPlanRefusal,
  type AtmPlanRow,
  type AtmRefusalBox,
  type AtmRowPatch,
  type AtmSentRows,
} from '../../lib/atm-crew-plan';
import {
  atmSwapModel,
  directionUnder,
  heldLineId,
  keptDirection,
  lineGroups,
  pairFieldMayGo,
  withHeldSectors,
} from '../../lib/atm-crew-lines';
import { asStandingBinRow, discardStandingRow } from '../../lib/atm-standing-plan';
import {
  laidBy,
  loadStandingIntoAtm,
  withoutStanding,
  type AtmStandingLoad,
  type StandingLaidOn,
} from '../../lib/atm-standing-load';
import {
  linesAfterLoad,
  standingLeftOffLines,
  type StandingLine,
} from '../../lib/atm-standing-words';
import { atmResolveDrop, type AtmSeat } from '../../lib/atm-crew-drag';
import { atmSlotPickList, atmSlotRoles } from '../../lib/atm-crew-picker';
import { atmCrewSheet } from '../../lib/atm-crew-export';
import {
  ATM_CREW_TABLE_FROM,
  matchesTouchSearch,
  seatAtm,
  withoutSeated,
} from '../../lib/atm-crew-touch';
import { RESERVE_LOOK, SHIFT_CHIP_TONE } from './atm-crew-look';
import { AtmCrewTouch, TouchNote, type AtmCrewTouchPage } from './AtmCrewTouch';
import { type AtmCrewTouchModel } from './atm-crew-touch-model';
import { LinePicker } from './LinePicker';
import { SectorPicker, sectorName } from './SectorPicker';
import { StandingLoad } from './StandingOrdinal';

/** The settings screen whose card chooses the ATM crew's departments (R-5), and its grant. */
const ATM_SETTINGS_ROUTE = '/atm/settings';
/** «القادة والأخصائيون» — where a person's role is set (§20: the pools offer nobody else). */
const ATM_CREW_ROLES_ROUTE = '/atm/crew-roles';
const ATM_SETTINGS_PERMISSION = 'atmSettings.manage';

/**
 * The CIT board's table, fitted to a row of controls (`CREW_PLAN_TABLE`), and its row halo. The
 * cells' sides are halved against the CIT board's (2px, more specific than `CREW_PLAN_CELLS` so it
 * wins whatever the stylesheet's order): every cell holds a box or a chip that draws its own frame,
 * the columns have no lines between them, and this board has one column more — «لا اسكرول»
 * (2026-12-08), as «الشحنات» gave its icon cells' sides up (`ShipmentsBoard.tsx`).
 */
const PLAN_TABLE = cn(
  CREW_PLAN_TABLE,
  '[&_td_button[data-cell-control][data-cell-box]]:!h-8 [&_td_button[data-cell-control][data-cell-box]]:!w-full',
  CREW_PLAN_CELLS,
  '[&_tbody_tr_td]:!px-0.5 [&_thead_tr_th]:!px-0.5',
  // The van's card across its two rows (rev 5): no line between its halves in the van's column.
  '[&_tr[data-van-pair=bottom]>td:first-child]:[border-top-style:hidden]',
  '[&_tr[data-row-colour]_[data-crew-chip]:is([data-selected],[data-refused],[data-away],[data-wrong-slot])]:shadow-[0_0_0_3px_#fff]',
  'dark:[&_tr[data-row-colour]_[data-crew-chip]:is([data-selected],[data-refused],[data-away],[data-wrong-slot])]:shadow-[0_0_0_3px_#0b1226]',
  // Revision 6 — «مش عاوز الاسكرول اللى تحت دا» (2026-12-14): the slot box on this table keeps each
  // smaller width until the table fits the larger one beside the narrow menu with 15px scrollbars,
  // the page frame's own included (a laptop's height). `CrewPlanSlot`'s steps (8.75rem, 9.75rem from
  // 1440, 10.5rem from 1750, 12.25rem from 1900) stay the CIT boards'. With «النوع» and «الاتجاه» below.
  'min-[1360px]:max-[1399px]:[&_td_[data-slot-zone]]:!w-[8.25rem]',
  'min-[1440px]:max-[1459px]:[&_td_[data-slot-zone]]:!w-[8.75rem]',
  'min-[1750px]:max-[1829px]:[&_td_[data-slot-zone]]:!w-[9.75rem]',
  'min-[1900px]:max-[1909px]:[&_td_[data-slot-zone]]:!w-[10.5rem]',
);

/** The acts' sizes — the CIT board's (Round 34 E): icons only from 1280 to 1759. */
const ICON_ACT =
  'min-[1280px]:max-[1759px]:h-[34px] min-[1280px]:max-[1759px]:w-[34px] min-[1280px]:max-[1759px]:justify-center min-[1280px]:max-[1759px]:!px-0';
const ACT_WORD = 'min-[1280px]:max-[1759px]:sr-only';
/** «تحميل الطاقم الثابت» (§24.2) keeps its words from 1360: an act nobody has met yet, under an icon
 * no other screen draws. The totals beside it give the room — they scroll under their fade. Below, its
 * two crews' own words stay (§26). */
const LOAD_WORD = 'min-[1280px]:max-[1359px]:sr-only';
/** «الفرع» in the bar's colours; its text after the icon (the CIT board's). */
const BRANCH_SELECT =
  '!ps-7 !border-slate-300 dark:!border-slate-700/80 !bg-slate-50 dark:!bg-[#080C14] !text-slate-900 dark:!text-slate-100';
/** A tag on the code's second line, in the look of «إضافية». */
const VAN_TAG =
  'inline-flex h-4 shrink-0 items-center gap-0.5 rounded border px-0.5 text-[9.5px] font-black leading-none';
const NOTICE =
  'rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200';

/** The ATM board's own operations of «تراجع» (App. A.3); every other kind is the CIT board's word. */
const ATM_UNDO_KINDS = new Set([
  'addEvening',
  'addEveningLoose',
  'addMorning',
  'removeEvening',
  'removeEveningLoose',
  'shift',
  'sector',
]);

/** «+» as it is said, by the shift it adds. */
const ADD_SHIFT_WORD: Readonly<Record<AtmAddedShift, string>> = {
  morning: 'atm.crew.row.addMorning',
  evening: 'atm.crew.row.addEvening',
};

/**
 * What one press of «تراجع» puts back: the rows, and of the loads on them, what they did not carry,
 * which of the two standing crews the last one was, and what each put on the vans (§26).
 */
interface AtmCrewDraft {
  rows: readonly AtmPlanRow[];
  notLoaded: readonly StandingLine[];
  loaded: AtmStandingOrdinal | null;
  laid: StandingLaidOn;
}
/** A draft nothing was done to. */
const draftOf = (rows: readonly AtmPlanRow[]): AtmCrewDraft => ({
  rows,
  notLoaded: [],
  loaded: null,
  laid: new Map(),
});

/** The same board: the same rows in the same order, each the same to the save and the same van. */
const sameAtmDraft = (a: AtmCrewDraft, b: AtmCrewDraft): boolean =>
  a.rows === b.rows ||
  (a.rows.length === b.rows.length &&
    a.rows.every((row, at) => {
      const other = b.rows[at];
      return (
        other !== undefined &&
        other.key === row.key &&
        other.vehicleCode === row.vehicleCode &&
        other.onRoster === row.onRoster &&
        atmSameRow(row, other)
      );
    }));

/**
 * The shifts a row's chip offers (DA-7): all three, a van's row as one without a van (2026-12-23 —
 * «عاوز اجيب ال3 توقيتات عادى»). On a row whose evening row is there — its van's, or (rev 5) its
 * pair's — every shift but its own «صباحي» is held: the evening row goes first.
 */
const shiftChoices = (
  rows: readonly AtmPlanRow[],
  row: AtmPlanRow,
): readonly { shift: AtmCrewShift; held: boolean }[] => {
  const withEvening = row.shift !== 'evening' && atmPartnerOf(rows, row) !== null;
  return ATM_CREW_SHIFTS.map((shift) => ({ shift, held: withEvening && shift !== 'morning' }));
};

const SHIFT_ICON = (shift: AtmCrewShift): JSX.Element =>
  shift === 'evening' ? (
    <MoonIcon className="h-3 w-3 shrink-0" />
  ) : shift === 'both' ? (
    <span className="inline-flex shrink-0 items-center">
      <SunIcon className="h-3 w-3" />
      <MoonIcon className="h-3 w-3" />
    </span>
  ) : (
    <SunIcon className="h-3 w-3 shrink-0" />
  );

/** The arrows walk a list's buttons, wrapping at either end (`SectorPicker`'s, the CIT lists'). */
const walk = (event: ReactKeyboardEvent<HTMLElement>): void => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const list = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])'),
  );
  const at = list.indexOf(document.activeElement as HTMLButtonElement);
  const next = event.key === 'ArrowDown' ? at + 1 : at - 1;
  list[(next + list.length) % list.length]?.focus();
};

/**
 * The row's shift on its second line (§10.9): a button opening the three shifts — «مسائي» and «صباحي
 * ومسائي» held while the row's van has an evening row — each with its window
 * (`ATM_CREW_SHIFT_WINDOWS`) as its tip; on an evening row tied to its main row (`fixed` — a van's,
 * or a pair's, rev 5), and on a record, the chip alone. Its
 * icons only (☀ · ☾ · ☀☾ in the shift's tone), the word in its label and tip: «صباحي ومسائي»
 * spelled out made the van's column twice the CIT board's and the board scroll sideways
 * (2026-12-08) — the board's acts' pattern (`ACT_WORD`). The list keeps the words. As the
 * row's other lists: the focus moves into the list when it opens, the arrows walk it, Escape closes
 * it (`FloatingPanel`), and a pick gives the focus back to the chip.
 */
const ShiftChip = ({
  row,
  canChange,
  fixed,
  choices,
  onChange,
}: {
  row: AtmPlanRow;
  canChange: boolean;
  /** An evening row tied to its main row: its shift is not switched (DA-7). */
  fixed: boolean;
  /** `shiftChoices`. */
  choices: readonly { shift: AtmCrewShift; held: boolean }[];
  onChange: (shift: AtmCrewShift) => void;
}): JSX.Element => {
  const t = useT();
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const frame = requestAnimationFrame(() => {
      const panel = document.querySelector<HTMLElement>(`[data-shift-list="${row.key}"]`);
      (
        panel?.querySelector<HTMLButtonElement>('[aria-selected=true]:not([disabled])') ??
        panel?.querySelector<HTMLButtonElement>('button:not([disabled])')
      )?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, row.key]);
  const word = t(`atm.crew.shift.${row.shift}`);
  const windowOf = (shift: AtmCrewShift): string =>
    shift === 'both'
      ? `${t('atm.crew.shift.window.morning')} · ${t('atm.crew.shift.window.evening')}`
      : t(`atm.crew.shift.window.${shift}`);
  const chip = cn(VAN_TAG, SHIFT_CHIP_TONE[row.shift]);
  if (!canChange || fixed) {
    return (
      <span
        role="img"
        data-row-shift-chip={row.shift}
        aria-label={word}
        title={`${word} — ${windowOf(row.shift)}`}
        className={chip}
      >
        {SHIFT_ICON(row.shift)}
      </span>
    );
  }
  return (
    <span ref={anchor} className="inline-flex">
      <button
        type="button"
        data-cell-control="shift"
        data-row-shift-chip={row.shift}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${t('atm.crew.shift.change')}: ${word}`}
        title={`${word} — ${windowOf(row.shift)}`}
        onClick={() => setOpen((now) => !now)}
        className={cn(
          chip,
          'transition hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50',
        )}
      >
        {SHIFT_ICON(row.shift)}
        <span className="sr-only">{word}</span>
      </button>
      <FloatingPanel
        anchor={anchor}
        open={open}
        onClose={() => setOpen(false)}
        width={248}
        role="listbox"
        aria-label={t('atm.crew.shift.change')}
        data-shift-list={row.key}
        onKeyDown={walk}
      >
        {choices.map(({ shift, held }) => {
          return (
            <button
              key={shift}
              type="button"
              role="option"
              data-shift-option={shift}
              aria-selected={shift === row.shift}
              disabled={held}
              title={held ? t('atm.crew.shift.eveningExists') : windowOf(shift)}
              onClick={() => {
                setOpen(false);
                anchor.current?.querySelector('button')?.focus({ preventScroll: true });
                if (shift !== row.shift) onChange(shift);
              }}
              className={cn(
                'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[13px] font-bold text-slate-800 transition hover:bg-brand-500/10 focus:outline-none focus-visible:bg-brand-500/15 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-100',
                shift === row.shift && 'bg-slate-100 dark:bg-slate-800/80',
              )}
            >
              {SHIFT_ICON(shift)}
              <span className="min-w-0 flex-1">
                <span className="block">{t(`atm.crew.shift.${shift}`)}</span>
                <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {held ? t('atm.crew.shift.eveningExists') : windowOf(shift)}
                </span>
              </span>
            </button>
          );
        })}
      </FloatingPanel>
    </span>
  );
};

/**
 * The table's totals, on one line that scrolls sideways under a fade. Its own component, so that the
 * scroll's listeners come and go with the strip: the cards (§23) draw none, and a screen turned past
 * the table's width mounts it anew.
 */
const TotalsStrip = ({ children }: { children: ReactNode }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const ref = useRef<HTMLDivElement>(null);
  const fade = sideFade(useSideScroll(ref), locale === 'ar');
  return (
    <div
      ref={ref}
      role="group"
      aria-label={t('operations.crewPlan.counts')}
      title={t('operations.crewPlan.countsHint')}
      className={HEAD_STRIP}
      style={{ maskImage: fade, WebkitMaskImage: fade }}
      data-type-counts="true"
    >
      {children}
    </div>
  );
};

/** No answer yet, or a page without van-less rows: nothing listed. */
const NONE: readonly never[] = [];

/**
 * A layout effect in a browser, an ordinary one on the server (where a layout effect does nothing):
 * `onLost` reaches the page before the frame is painted, so the record's mark draws the lost count in
 * the same frame as the record (the page drew both in one render before S14.4).
 */
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** What a page's slot gets from the body. */
export interface AtmCrewPlanBodyApi {
  canPlan: boolean;
  /** Drawn as cards for a finger (§23): the slot's pieces are the phone's and the tablet's. */
  touch: boolean;
  /** The leave guard: `go` at once while clean, through the leave dialog while dirty. */
  confirmLeave: (go: () => void) => void;
  /**
   * §24.2 — what «تحميل الطاقم الثابت» did not carry onto the draft, one line each with the crew it is
   * of (§26); none otherwise.
   */
  notLoaded: readonly StandingLine[];
  /** §26 — the standing crew last loaded onto the draft, or null: none was. */
  loaded: AtmStandingOrdinal | null;
}

/** §22.8.1's props (SC-26). */
export interface AtmCrewPlanBodyProps {
  /**
   * A change of it starts a new draft; the same value rebases under a new answer (DC-16). The board:
   * its answer's `${date}|${branch.id}`; null before one — and while null, «حفظ» sends nothing and
   * the pools are not ready (the board's `board.data === undefined`).
   */
  identity: string | null;
  /** The server's rows (`toAtmRows(board)`). */
  serverRows: readonly AtmPlanRow[];
  /**
   * A record (the board's `isCrewRecord`): the server's rows are drawn, the draft is kept, and its
   * count of changes is reported through `onLost` (the board's `lostOnRecord`, its toast and mark).
   */
  frozen: boolean;
  onLost?: (count: number) => void;
  /**
   * §22 S14.5 (§22.9.3, SC-15) — the server's rows are the standing crew projected onto a day never
   * saved: «حفظ» is live on them untouched while one is content (it keeps the day as shown), without
   * a count and with its own hint; the untouched draft is not dirty (no leave dialog).
   */
  projected: boolean;
  /**
   * §26 — nobody saved this day yet, whether a standing crew shows on it or none does: what the server
   * answers there is the first standing crew's, not a desk's.
   */
  unsaved: boolean;
  /** The page's rule: the plan key, the branch, not frozen. */
  canPlan: boolean;
  /** The table's read. `onRetry` also re-reads after a refused van and is the colour picker's retry. */
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  /** The table's empty words when there is no row at all. */
  noRows: string;
  /** The «no ATM van» notice's words, or null: no notice. */
  noVans: string | null;
  /**
   * «الفرع» and the context's state. `onChange` runs through the leave guard (another branch is
   * another draft). While `id` is null the body draws only the bar and one line: a spinner while
   * `pending`, the error with «إعادة المحاولة» (`onRetry`) on `error` (null: none), else `none`.
   */
  branch: {
    id: string | null;
    options: readonly AtmCrewContextDto['branches'][number][];
    onChange: (id: string) => void;
    pending: boolean;
    error: unknown;
    onRetry: () => void;
    none: string;
  };
  people: readonly AtmCrewPersonDto[];
  /** Null before an answer: no people notice. */
  peopleSource: AtmCrewPeopleSource | null;
  /** How many of the branch's people are «ليس ضمن التشغيلة» (§26): with nobody else, why. */
  notInCrew: number;
  sectors: readonly AtmCrewSectorDto[];
  /** «الاتجاه»'s list, sorted here. */
  directions: readonly string[];
  shiftTypes: readonly OperationsShiftTypeDto[];
  workshopVehicleIds: readonly string[];
  unidentifiedVehicles: number;
  /**
   * The board's van-less rows, over its free vans; null on a page without them: no add-row act, no
   * van picker, every row has a van, and `unidentifiedVehicles` is said in a notice instead (SC-28).
   * There every van is one the answer lists, so a row on a van it no longer lists is binned as an
   * off-roster van's — it leaves the page (`discardStandingRow`; second code review of §22).
   */
  vanless: { freeVans: readonly AtmCrewFreeVanDto[] } | null;
  /**
   * §24.2 — «تحميل الطاقم الثابت»: asks the server one of the two standing crews (§26) as the day on
   * screen allows it; the body lays it over the draft (`loadStandingIntoAtm`), one operation. Absent:
   * no such act (the standing page is the standing crew).
   */
  standing?: (ordinal: AtmStandingOrdinal) => Promise<AtmCrewStandingDto>;
  /** §26 — what the day took off the crew it shows by itself (`projected`), a line of each van. */
  standingLeftOff?: readonly { vehicleId: string; line: string }[];
  /**
   * Where the day's workshop is said (SC-20): true — its count in the strip (the board); false —
   * «في الصيانة اليوم» on each such van's card, as context only (the standing page, which asks no
   * day: «+» and every gesture ignore it).
   */
  workshopChip: boolean;
  /** §22 S14.6 — above the frame: the standing page's header (its two crews, §26) and its rule line. */
  head?: (api: AtmCrewPlanBodyApi) => ReactNode;
  /** §23 — the page as its phone and tablet view names it, in place of `head`. */
  touchPage: AtmCrewTouchPage;
  /**
   * «حفظ»: the body builds `sent = atmSentRows(rows)` and runs the pre-save check over `sent.rows`; a
   * clash is worded on its row as a refusal. Else it calls `save(rows)`: the page sends its own body,
   * built from the same draft (`toAtmPlan(…, draft)`, whose rows and keys are `atmSentRows(draft)`'s),
   * and answers the saved rows and `changedCount`, or throws the `ApiError` as received. The body then
   * starts the draft from the saved rows, or words the refusal with `atmPlanRefusal(failure, sent, …)`
   * on its row and box.
   */
  save: (
    draft: readonly AtmPlanRow[],
  ) => Promise<{ rows: readonly AtmPlanRow[]; changedCount: number }>;
  /** The success toast's words; its count is the rows the save wrote (`changedCount`). */
  savedKey: 'atm.crew.saved' | 'atm.standingCrew.saved';
  /**
   * `saveReportWorkbook`'s file stem and day; the sheet's `name` (§22 S14.6 — the board's title
   * when none) and `trailer` (§22 S14.5, SC-19): one line under the sheet's table — a projected
   * day's mark words — or none.
   */
  excel: {
    stem: string;
    day: string;
    name?: string;
    trailer?: (loaded: AtmStandingOrdinal | null) => string | null;
  };
  slots?: {
    /** After «الفرع»: the board's day box. */
    bar?: (api: AtmCrewPlanBodyApi) => ReactNode;
    /**
     * The acts, first (before the body's «للعرض فقط»): the board's record mark and «العودة إلى
     * اليوم», and (§22 S14.5) its standing mark.
     */
    marks?: (api: AtmCrewPlanBodyApi) => ReactNode;
  };
}

export const AtmCrewPlanBody = ({
  identity,
  serverRows,
  frozen,
  onLost,
  projected,
  unsaved,
  canPlan,
  loading,
  error,
  onRetry,
  noRows,
  noVans,
  branch,
  people,
  peopleSource,
  notInCrew,
  sectors: answeredSectors,
  directions: directionList,
  shiftTypes,
  workshopVehicleIds,
  unidentifiedVehicles,
  vanless,
  standing,
  standingLeftOff,
  workshopChip,
  head,
  touchPage,
  save: saveDraft,
  savedKey,
  excel,
  slots,
}: AtmCrewPlanBodyProps): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const branches = branch.options;
  /** §23 — cards for a finger below the table's width; the table without a window (the specs). */
  const touch = !useMinWidth(ATM_CREW_TABLE_FROM);
  /** The body's own: true while `save` runs (the rebase waits, «تراجع» and «حفظ» are held). */
  const [saving, setSaving] = useState(false);
  /** §24.2 — the board the standing crew was asked for, until it answers: «حفظ» waits there. */
  const [loadingFor, setLoadingFor] = useState<string | null>(null);
  const loadingStanding = loadingFor !== null && loadingFor === identity;

  // ── The draft ────────────────────────────────────────────────────────────────────────────────
  // The CIT board's: the server's answer is the truth, the draft starts from it and keeps its
  // history; another desk's save under unsaved work is REBASED (`rebaseAtmDraft`), a new (day,
  // branch) starts afresh — a draft is never rebased across branches (DC-16).
  const [history, setHistory] = useState<UndoHistory<AtmCrewDraft>>(() =>
    startHistory(draftOf([])),
  );
  const rows = frozen ? serverRows : history.now.rows;
  const [seen, setSeen] = useState<{
    rows: readonly AtmPlanRow[];
    identity: string | null;
    unsaved: boolean;
  } | null>(null);
  /** The last save's refusal, on the row and the box it names — until that box is changed. */
  const [refusal, setRefusal] = useState<(AtmPlanRefusal & { text: string }) | null>(null);
  // Not while a save is on its way: refused, it would leave no draft to put right; the answer that came
  // meanwhile is taken once it settles.
  if (seen === null || (seen.rows !== serverRows && !(saving && seen.identity === identity))) {
    setSeen({ rows: serverRows, identity, unsaved });
    const sameBoard = seen?.identity === identity;
    if (seen !== null && seen.identity !== null && sameBoard) {
      const base = seen.rows;
      // §26 — the draft holds the second standing crew and the day is still not saved: what the server
      // shows there is the first's, or none yet, and a change of it (its page saved meanwhile) is not
      // this draft's.
      const stillUnsaved = seen.unsaved && unsaved;
      setHistory((current) =>
        rebaseHistory(
          current,
          (state) => ({
            ...state,
            rows:
              stillUnsaved && state.loaded === 'second'
                ? rebaseAtmDraft(state.rows, withoutStanding(base), withoutStanding(serverRows))
                : rebaseAtmDraft(state.rows, base, serverRows),
          }),
          sameAtmDraft,
        ),
      );
    } else {
      setHistory(startHistory(draftOf(serverRows)));
      setRefusal(null);
    }
  }
  /** The board on screen, its newest answer and the draft — for an answer that settles later. */
  const shownNow = {
    identity,
    rows: serverRows,
    projected,
    unsaved,
    draft: rows,
    laid: history.now.laid,
    loaded: history.now.loaded,
    canPlan,
  };
  const onScreen = useRef(shownNow);
  useBrowserLayoutEffect(() => {
    onScreen.current = shownNow;
  });
  const sequence = useRef(0);

  /** ONE operation on the draft: the change, and what «تراجع» will say it takes back. */
  const applyRows = (
    what: UndoWhat,
    change: (current: readonly AtmPlanRow[]) => readonly AtmPlanRow[],
    merge?: string,
  ): void => {
    if (!canPlan) return;
    setHistory((current) =>
      record(
        current,
        { ...current.now, rows: change(current.now.rows) },
        what,
        merge === undefined ? { same: sameAtmDraft } : { same: sameAtmDraft, merge },
      ),
    );
  };

  const pending = atmChangeCount(rows, serverRows);
  const dirty = pending > 0;
  const guard = useUnsavedGuard({ dirty });
  // §22.9.3 (SC-15) — «حفظ» is live while the draft differs from the server's rows, and on an
  // untouched projection while it holds a row that is content: saving keeps the day as shown.
  const canSave =
    canPlan &&
    !loadingStanding &&
    (dirty || (projected && rows.some((row) => isAtmContent(rows, row))));
  // The board left open past midnight with work not saved: the record no longer draws it — counted
  // here, and reported to the page, which says it (once as it happens, and on the record's mark).
  const lost = frozen ? atmChangeCount(history.now.rows, serverRows) : 0;
  useBrowserLayoutEffect(() => {
    onLost?.(lost);
    // Once per count — not on every render.
  }, [lost]);
  const api: AtmCrewPlanBodyApi = {
    canPlan,
    touch,
    confirmLeave: guard.confirmLeave,
    notLoaded: history.now.notLoaded,
    loaded: history.now.loaded,
  };

  // ── The people ───────────────────────────────────────────────────────────────────────────────
  // The board answers the branch's ATM crew (`inCrew`) and everybody seated on its rows who is not
  // (DA-14): named on their chips, never offered. Each as the CIT pieces read a person
  // (`atmCrewMember` — a leader green, a specialist red, no requirement flag).
  const personById = useMemo(
    () => new Map<string, AtmCrewPersonDto>(people.map((one) => [one.employeeId, one])),
    [people],
  );
  const byId = useMemo(
    () => new Map(people.map((one) => [one.employeeId, atmCrewMember(one)])),
    [people],
  );
  /** The branch's ATM crew — the only people the pools and the slot lists offer. */
  const crew = useMemo(
    () =>
      people
        .filter((one) => one.inCrew)
        .map((one) => byId.get(one.employeeId))
        .filter((member): member is OperationsCrewMemberDto => member !== undefined),
    [people, byId],
  );
  const memberOf = (employeeId: string): OperationsCrewMemberDto | undefined =>
    byId.get(employeeId);
  const shownMember = (employeeId: string): OperationsCrewMemberDto =>
    byId.get(employeeId) ?? unknownMember(employeeId, t('operations.crewPlan.unknownPerson'));
  const roleOf = (employeeId: string): AtmCrewRole =>
    personById.get(employeeId)?.role ?? 'specialist';
  /**
   * §21 — «احتياطي» (the owner, 2026-12-08: «الاحتياطى يظهر مكان القائد بس فى الاخر خالص لون مختلف عن
   * القادة»): the shared pieces read him as the «قائد» he is adapted as (`atmCrewMember`); his tone,
   * his word and his held ring's words come through P9, and his place at the end of «القادة» through
   * `atmPoolListing`. The page's own reading of his role — never the adapter's.
   */
  const isReserve = (employeeId: string): boolean => roleOf(employeeId) === 'reserve';
  const extraRole: CrewPlanExtraRole = {
    has: isReserve,
    look: RESERVE_LOOK,
    wordKey: 'atm.crewRoles.role.reserve',
    heldKey: 'atm.crew.wrongSlot.held.reserve',
  };
  /**
   * §20 — is his role recorded on «القادة والأخصائيون»? Without it the save refuses him in any slot
   * he does not hold (`NO_ROLE`): D7's specialist (`roleOf`) is only for a seat already held, so
   * every way of seating him anew — the drop, a pick, «ضع هنا», «تبديل» — refuses him. Somebody the
   * board does not name is not judged here (the save is).
   */
  const recordedOf = (employeeId: string): boolean =>
    personById.get(employeeId)?.roleRecorded !== false;
  /** Of the branch's crew still (`inCrew`)? Seated and not, no gesture seats him anew (`NOT_CREW`). */
  const ofCrew = (employeeId: string): boolean => personById.get(employeeId)?.inCrew !== false;
  /** The read has answered (`identity`): until then the pools and the slot lists are not ready. */
  const rosterReady = identity !== null;

  // ── The lists, in the page's own answer (D5: ATM readers need only the ATM key) ─────────────
  /** Every sector an answer has named here — a draft row can hold one the next answer drops. */
  const seenSectors = useRef(new Map<string, AtmCrewSectorDto>());
  const sectors = useMemo(() => {
    for (const sector of answeredSectors) seenSectors.current.set(sector.id, sector);
    return withHeldSectors(answeredSectors, rows, seenSectors.current);
  }, [answeredSectors, rows]);
  const directions = useMemo(
    () => [...directionList].sort((a, b) => a.localeCompare(b, 'ar')),
    [directionList],
  );
  /** The names a direction is matched by whole in the filter: an area's, or a line's. */
  const directionNames = useMemo(
    () => [...directions, ...sectors.flatMap((sector) => sector.lines.map((line) => line.name))],
    [directions, sectors],
  );
  const swapModel = useMemo(() => atmSwapModel(sectors), [sectors]);
  const typeName = (shiftTypeId: string): string => {
    const type = shiftTypes.find((candidate) => candidate.id === shiftTypeId);
    return type === undefined ? '—' : shiftTypeName(type, locale);
  };
  const sectorPlainName = (sectorId: string): string => {
    const sector = sectors.find((candidate) => candidate.id === sectorId);
    return sector === undefined ? '—' : sectorName(sector, locale);
  };
  /** A sector by its name — an archived one with «(موقوف)» (§10.8). */
  const sectorWords = (sectorId: string): string => {
    const sector = sectors.find((candidate) => candidate.id === sectorId);
    if (sector === undefined) return '—';
    return sector.isActive
      ? sectorName(sector, locale)
      : t('atm.crew.sector.archived', { name: sectorName(sector, locale) });
  };
  const colourName = (colour: PaletteColour): string =>
    t(`operations.catalogs.shiftType.colours.${colour}`);
  /**
   * A row's colour is the one picked on it, or none — never its type's (the owner, 2026-12-08:
   * «عاوز انا اللى احدد اللون بتاع مسائى او الصباحى او المسائى والصباحى … او محطش الوان خالص»).
   * A stored «بدون لون» reads as none.
   */
  const colourOfRow = (row: AtmPlanRow) => resolveRowColour(row.rowColour, null);

  // ── The view ─────────────────────────────────────────────────────────────────────────────────
  const [typeFilter, setTypeFilter] = useState<ShiftTypeFilter>('');
  const [queries, setQueries] = useState<Record<PlanPool, PlanPoolQuery>>({
    captains: EMPTY_POOL_QUERY,
    specialists: EMPTY_POOL_QUERY,
  });
  const [rowFilter, setRowFilter] = useState<PlanRowFilter>(EMPTY_ROW_FILTER);
  /** The cards' one search box: a view narrows by the boxes it shows, never by the other's. */
  const [touchSearch, setTouchSearch] = useState('');
  const filtering =
    typeFilter !== '' || (touch ? touchSearch.trim() !== '' : isRowFiltering(rowFilter));
  const isShown = (row: AtmPlanRow): boolean =>
    matchesShiftType(row, typeFilter) &&
    (touch
      ? matchesTouchSearch(
          [
            rowName(row),
            row.sectorId === null ? null : sectorPlainName(row.sectorId),
            row.direction,
            ...rowPeople(row).flatMap((id) => [shownMember(id).fullNameAr, shownMember(id).code]),
          ],
          touchSearch,
        )
      : matchesRowFilter(row, rowFilter, { memberOf, areaNames: directionNames }));
  /** `isShown` as it stands when an answer that settles later comes. */
  const isShownNow = useRef(isShown);
  useBrowserLayoutEffect(() => {
    isShownNow.current = isShown;
  });
  /** A row's name: its van's code (its plate when the code names nothing), or «بدون سيارة (n)». */
  const rowName = (row: AtmPlanRow, among: readonly AtmPlanRow[] = rows): string =>
    vanName(row) ??
    t('operations.crewPlan.looseRow', {
      n: formatNumber(atmLooseNumber(among, row.key) ?? 0, locale),
    });
  // The drawn order (DA-3): each van's evening row directly under its main row — a pair's too.
  const drawn = orderAtmRows(rows);
  const shown = drawn.filter(isShown);
  // Rev 5 — «كارد على بعضه»: the two rows of a van (or a pair) drawn one above the other are one card.
  const halves = atmCardHalves(rows, shown);
  const clearFilters = (): void => {
    setTypeFilter('');
    setRowFilter(EMPTY_ROW_FILTER);
    setTouchSearch('');
  };
  const strip = shiftTypeStrip(shiftTypes, rows);
  /** A row as its slots and lists are said: a tied evening row with its shift — its van has two rows. */
  const rowLabel = (row: AtmPlanRow): string =>
    isTiedEvening(rows, row) ? `${rowName(row)} — ${t('atm.crew.shift.evening')}` : rowName(row);
  /** A row by its key, as «تراجع» and the toasts say it — an evening row with its shift. */
  const nameOfRow = (key: string): string => {
    const row = rows.find((candidate) => candidate.key === key);
    return row === undefined ? '—' : rowLabel(row);
  };
  const slotWord = (slot: CrewSlot): string => t(`atm.crew.columns.${ATM_SLOT_OF[slot]}`);

  // ── Picking up, dragging, dropping (the CIT board's hands, §10.10) ─────────────────────────────
  // DA-4: a chip dragged — or picked up — from a SEAT moves off that seat; from a pool or a slot's
  // list it is placed, and leaves only a seat that would clash with the target's shift. So the seat a
  // hand came from travels with it (`from`).
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedFrom, setSelectedFrom] = useState<AtmSeat | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [draggingFrom, setDraggingFrom] = useState<AtmSeat | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const dragRef = useRef<string | null>(null);
  const dragFromRef = useRef<AtmSeat | null>(null);
  const overRef = useRef<string | null>(null);
  const drawnRef = useRef(false);
  const dragTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (selected === null) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setSelected(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selected]);
  if (selected !== null && !byId.has(selected) && atmSeatsOf(rows, selected).length === 0)
    setSelected(null);

  /**
   * Where somebody sits: the row on the pool's chip, the row and the slot in its card — both seats
   * when he has two (a morning one and an evening one, `atm.crew.placedTwice`).
   */
  const placedAt = (employeeId: string): { short: string; long: string } | null => {
    const seats = atmSeatsOf(rows, employeeId)
      .map((seat) => ({ seat, row: rows.find((candidate) => candidate.key === seat.key) }))
      .filter(
        (one): one is { seat: (typeof one)['seat']; row: AtmPlanRow } => one.row !== undefined,
      );
    const [first, second] = seats;
    if (first === undefined) return null;
    if (second === undefined) {
      const short = rowName(first.row);
      return { short, long: `${short} · ${slotWord(first.seat.slot)}` };
    }
    const [morning, evening] = first.seat.shift === 'evening' ? [second, first] : [first, second];
    return {
      short: t('atm.crew.placedTwice', {
        morning: rowName(morning.row),
        evening: rowName(evening.row),
      }),
      long: t('atm.crew.placedTwice', {
        morning: `${rowName(morning.row)} · ${slotWord(morning.seat.slot)}`,
        evening: `${rowName(evening.row)} · ${slotWord(evening.seat.slot)}`,
      }),
    };
  };

  /** Somebody a drop may carry: the board names him, or he is seated. */
  const onBoard = (employeeId: string): boolean =>
    byId.has(employeeId) || atmSeatsOf(rows, employeeId).length > 0;
  /** The seat a moving hand came from: the drag's, or the pick-up's. */
  const fromOf = (employeeId: string): AtmSeat | null =>
    employeeId === dragging ? draggingFrom : employeeId === selected ? selectedFrom : null;
  /** What a drop — or a pick from a slot's list — does here: the one rule every gesture shares. */
  const decide = (
    target: DropTarget | null,
    employeeId: string,
    from: AtmSeat | null,
    among: readonly AtmPlanRow[] = rows,
  ): DropDecision | null =>
    target === null
      ? null
      : atmResolveDrop(
          among,
          target,
          employeeId,
          roleOf(employeeId),
          awayOf(memberOf(employeeId)),
          from,
          recordedOf(employeeId),
          ofCrew(employeeId),
        );
  /** A refused drop, SAID — the CIT board's words, the ATM board's slot names. */
  const sayRefusal = (decision: RefusedDrop, employeeId: string): void => {
    const row = rows.find((candidate) => candidate.key === decision.key);
    const vars = {
      slot: slotWord(decision.slots[0] ?? 'captain'),
      row: row === undefined ? '—' : rowLabel(row),
      name: shownMember(employeeId).fullNameAr,
    };
    // Seated here and no longer of the crew (§26's «ليس ضمن التشغيلة» too): the save's own words.
    if (refusedAsNotCrew(decision.reason)) {
      toast.error(t('atm.crew.refusal.person.NOT_CREW', vars));
      return;
    }
    // §20 — no role recorded: the save's own words for it (`NO_ROLE`), which say where it is set.
    if (refusedAsNoRole(decision.reason)) {
      toast.error(t('atm.crew.refusal.person.NO_ROLE', vars));
      return;
    }
    // §21 (RT-9) — a reserve aimed at a specialist's slot: words that name him a reserve
    // (`RESERVE_SLOT`, the save's), not a leader's.
    if (refusedAsWrongSlot(decision.reason) && roleOf(employeeId) === 'reserve') {
      toast.error(
        t('atm.crew.drop.reserveSlot', vars),
        t('atm.crew.refusal.person.RESERVE_SLOT', vars),
      );
      return;
    }
    toast.error(
      t(`operations.crewPlan.drop.${decision.reason}`, vars),
      t(
        refusedAsAway(decision.reason)
          ? 'operations.crewPlan.drop.awayWhy'
          : refusedAsWrongSlot(decision.reason)
            ? // B2 has no «قائد وأخصائي» (CIT's dual role): a leader never takes a specialist's slot.
              'atm.crew.refusal.person.WRONG_SLOT'
            : 'operations.crewPlan.drop.takeOff',
        vars,
      ),
    );
  };

  // ── A slot's list (P3) ─────────────────────────────────────────────────────────────────────────
  // K-6 (§10.2.1, as the CIT board): «الفرع» took the bar's room for «المعروض N من M» below 1536 —
  // there it stands at the end of the totals' line, which never wraps.
  const countAt = filteredCountAt({ oneLineHead: useMinWidth(1536) });
  const workshopWordsId = useId();
  const [picker, setPicker] = useState<{ key: string; slot: CrewSlot } | null>(null);
  const pickerAnchor = useRef<HTMLElement | null>(null);
  const pickerTrigger = useRef<HTMLElement | null>(null);
  const [vanPicker, setVanPicker] = useState<string | null>(null);
  const vanAnchor = useRef<HTMLElement | null>(null);
  const vanTrigger = useRef<HTMLElement | null>(null);
  const openPicker = (key: string, slot: CrewSlot, from: HTMLElement): void => {
    if (picker?.key === key && picker.slot === slot) {
      setPicker(null);
      return;
    }
    pickerAnchor.current = from.closest<HTMLElement>('[data-slot-zone]') ?? from;
    pickerTrigger.current = from;
    setSelected(null);
    setVanPicker(null);
    setPicker({ key, slot });
  };
  const closePicker = (back: boolean): void => {
    setPicker(null);
    if (!back) return;
    requestAnimationFrame(() => {
      const from = pickerTrigger.current;
      if (from?.isConnected === true) from.focus({ preventScroll: true });
    });
  };
  const openVanPicker = (key: string, from: HTMLElement): void => {
    if (vanPicker === key) {
      setVanPicker(null);
      return;
    }
    vanAnchor.current = from.closest<HTMLElement>('[data-van-picker]') ?? from;
    vanTrigger.current = from;
    setSelected(null);
    setPicker(null);
    setVanPicker(key);
  };
  const closeVanPicker = (back: boolean): void => {
    setVanPicker(null);
    if (!back) return;
    requestAnimationFrame(() => {
      const from = vanTrigger.current;
      if (from?.isConnected === true) from.focus({ preventScroll: true });
    });
  };
  if (vanPicker !== null && !rows.some((row) => row.key === vanPicker && row.vehicleId === null)) {
    setVanPicker(null);
  }
  if (!canPlan && (picker !== null || vanPicker !== null || selected !== null)) {
    setPicker(null);
    setVanPicker(null);
    setSelected(null);
  }
  const workshopIds = useMemo(() => new Set(workshopVehicleIds), [workshopVehicleIds]);
  /** One person a slot (B1): only an empty slot offers its list. */
  const hasRoom = (key: string, slot: CrewSlot): boolean => {
    const row = rows.find((candidate) => candidate.key === key);
    return row !== undefined && row.slots[slot].length < ATM_SLOT_CAPACITY;
  };
  if (picker !== null && !hasRoom(picker.key, picker.slot)) setPicker(null);

  const settleRefusedPerson = (employeeId: string): void =>
    setRefusal((current) => (current?.employeeId === employeeId ? null : current));
  /** What «تراجع» calls somebody put in a slot. */
  const placed = (key: string, slot: CrewSlot, employeeId: string): UndoWhat => ({
    kind: 'place',
    vars: {
      name: shownMember(employeeId).fullNameAr,
      where: `${nameOfRow(key)} · ${slotWord(slot)}`,
    },
  });
  const place = (key: string, slot: CrewSlot, employeeId: string, from: AtmSeat | null): void => {
    applyRows(placed(key, slot, employeeId), (current) =>
      placeAtm(current, key, slot, employeeId, from),
    );
    setSelected(null);
    settleRefusedPerson(employeeId);
  };
  /** The chip's ✕ — that seat only; or a seat dropped on a pool. */
  const free = (employeeId: string, key?: string): void => {
    applyRows({ kind: 'free', vars: { name: shownMember(employeeId).fullNameAr } }, (current) =>
      freeAtm(current, employeeId, key),
    );
    setSelected(null);
    settleRefusedPerson(employeeId);
  };
  const pickInto = (employeeId: string): void => {
    if (picker === null) return;
    const { key, slot } = picker;
    const decision = decide({ kind: 'slot', key, slot }, employeeId, null);
    setPicker(null);
    if (decision?.kind === 'refuse') {
      sayRefusal(decision, employeeId);
      return;
    }
    if (decision?.kind !== 'place') return;
    place(key, slot, employeeId, null);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          `[data-slot-zone="${key}|${slot}"] [data-crew-chip="${employeeId}"] button`,
        )
        ?.focus({ preventScroll: true }),
    );
  };

  /**
   * §23 — a finger's pick: into the slot, in place of whoever sits there (the approved cards: a tap on
   * a full seat offers who may take it). Judged as a drop on the slot with that seat empty, and one
   * operation — one press of «تراجع» brings back both. Somebody picked up from a seat on the table,
   * before the screen was turned, leaves it as «ضع هنا» would have him (`fromOf`).
   */
  const seat = (key: string, slot: CrewSlot, employeeId: string): void => {
    const seated = rows.find((row) => row.key === key)?.slots[slot][0];
    if (seated === employeeId) {
      setSelected(null);
      return;
    }
    const from = fromOf(employeeId);
    const decision = decide(
      { kind: 'slot', key, slot },
      employeeId,
      from,
      withoutSeated(rows, key, slot),
    );
    if (decision?.kind === 'refuse') sayRefusal(decision, employeeId);
    if (decision?.kind !== 'place') return;
    applyRows(placed(key, slot, employeeId), (current) =>
      seatAtm(current, key, slot, employeeId, from),
    );
    setSelected(null);
    settleRefusedPerson(employeeId);
    if (seated !== undefined) settleRefusedPerson(seated);
  };

  const settleDrag = (): void => {
    window.clearTimeout(dragTimer.current);
    dragRef.current = null;
    dragFromRef.current = null;
    overRef.current = null;
    setDragging(null);
    setDraggingFrom(null);
    setOver(null);
  };
  const startDrag = (
    employeeId: string,
    event: DragEvent<HTMLElement>,
    from: AtmSeat | null,
  ): void => {
    beginDrag(event.dataTransfer, employeeId);
    window.clearTimeout(dragTimer.current);
    dragRef.current = employeeId;
    dragFromRef.current = from;
    drawnRef.current = false;
  };
  /** Draw the drag one task AFTER the first dragover was answered (the CIT board's Round 22 rule). */
  const drawDrag = (employeeId: string): void => {
    if (drawnRef.current) return;
    drawnRef.current = true;
    dragTimer.current = window.setTimeout(() => {
      if (dragRef.current !== employeeId) return;
      setDragging(employeeId);
      setDraggingFrom(dragFromRef.current);
      setSelected(null);
      setPicker(null);
    }, 0);
  };
  const endDrag = (): void => {
    if (dragRef.current !== null) settleDrag();
  };
  const endDragRef = useRef(endDrag);
  useEffect(() => {
    endDragRef.current = endDrag;
  });
  useEffect(() => {
    const moved = (event: PointerEvent): void => {
      if (event.buttons === 0 && dragRef.current !== null) endDragRef.current();
    };
    window.addEventListener('pointermove', moved, { passive: true });
    return () => window.removeEventListener('pointermove', moved);
  }, []);
  const overDrag = (event: DragEvent<HTMLElement>): void => {
    const employeeId = dragRef.current;
    if (!acceptsDragOver(employeeId)) return;
    event.preventDefault();
    drawDrag(employeeId);
    const target = targetAt(event.target);
    const key = target === null ? null : targetKey(target);
    if (overRef.current !== key) {
      overRef.current = key;
      setOver(key);
    }
  };
  // THE BOARD IS ONE DROP TARGET — the CIT board's frame rule (`lib/crew-drag.ts`).
  const boardDrop: Pick<
    HTMLAttributes<HTMLElement>,
    'onDragOver' | 'onDragEnter' | 'onDragLeave' | 'onDrop'
  > = canPlan
    ? {
        onDragEnter: overDrag,
        onDragOver: overDrag,
        onDragLeave: (event) => {
          if (dragRef.current === null) return;
          const to = event.relatedTarget;
          if (to instanceof Node && event.currentTarget.contains(to)) return;
          overRef.current = null;
          setOver(null);
        },
        onDrop: (event) => {
          const own = dragRef.current;
          const from = dragFromRef.current;
          const custom = event.dataTransfer.getData(CREW_DRAG_TYPE);
          if (own === null && custom === '') return;
          event.preventDefault();
          const text = event.dataTransfer.getData('text/plain');
          const employeeId = droppedMember({ own, custom, text }, onBoard);
          const decision =
            employeeId === null ? null : decide(targetAt(event.target), employeeId, from);
          settleDrag();
          if (employeeId === null || decision === null) return;
          if (decision.kind === 'place') place(decision.key, decision.slot, employeeId, from);
          else if (decision.kind === 'free') free(employeeId, from?.key);
          else if (decision.kind === 'refuse') sayRefusal(decision, employeeId);
        },
      }
    : {};
  const overTarget = over === null ? null : parseTargetKey(over);
  const overDecision = dragging === null ? null : decide(overTarget, dragging, draggingFrom);

  /** The row's own fields — one operation each, said with the CIT board's words or the ATM's. */
  const patchKind = (fields: AtmRowPatch): string =>
    'sectorId' in fields
      ? 'sector'
      : 'direction' in fields
        ? 'direction'
        : 'plannedTime' in fields
          ? 'time'
          : 'shiftTypeId' in fields
            ? 'type'
            : 'colour';
  const patch = (key: string, fields: AtmRowPatch): void => {
    const kind = patchKind(fields);
    applyRows(
      { kind, vars: { row: nameOfRow(key) } },
      (current) => patchAtmRow(current, key, fields),
      mergeKeyOf(kind, key),
    );
    setRefusal((current) => (current?.key === key ? null : current));
  };
  // By hand only: taking the colour off is «بدون لون», whatever it is stored as.
  const recolour = (key: string, rowColour: CrewRowColourSetting | null): void =>
    applyRows(
      rowColour === null || rowColour === NO_ROW_COLOUR
        ? { kind: 'colourNone', vars: { row: nameOfRow(key) } }
        : { kind: 'colour', vars: { row: nameOfRow(key), colour: colourName(rowColour) } },
      (current) => patchAtmRow(current, key, { rowColour }),
    );
  const selectChip = (employeeId: string, from: AtmSeat | null): void => {
    setPicker(null);
    setSelectedFrom(from);
    setSelected((current) => (current === employeeId ? null : employeeId));
  };

  // ── «تراجع» — one operation a press ─────────────────────────────────────────────────────────────
  const undoWordsOf = (what: UndoWhat): string =>
    t(
      ATM_UNDO_KINDS.has(what.kind)
        ? `atm.crew.undo.kind.${what.kind}`
        : `operations.crewPlan.undo.kind.${what.kind}`,
      { ...what.vars },
    );
  const lastOperation = undoableStep(history, saving);
  const undoWords = lastOperation === null ? null : undoWordsOf(lastOperation.what);
  const undoLast = (): void => {
    if (!canPlan || lastOperation === null || undoWords === null) return;
    const touched = changedRowKeys(rows, lastOperation.before.rows);
    setHistory(undo);
    setSelected(null);
    setPicker(null);
    setVanPicker(null);
    setRefusal((current) =>
      current !== null && current.key !== null && touched.includes(current.key) ? null : current,
    );
    toast.info(t('operations.crewPlan.undo.done', { what: undoWords }));
    const first = touched.find((key) => lastOperation.before.rows.some((row) => row.key === key));
    if (first !== undefined) {
      requestAnimationFrame(() =>
        document
          .querySelector(`[data-plan-row="${first}"]`)
          ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
      );
    }
  };
  const undoRef = useRef(undoLast);
  const leaveOpenRef = useRef(false);
  useEffect(() => {
    undoRef.current = undoLast;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const overBoard =
        leaveOpenRef.current || document.querySelector('[data-dialog-root], [data-sheet]') !== null;
      if (!isBoardUndoKey(event, overBoard)) return;
      event.preventDefault();
      undoRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // ── The acts ─────────────────────────────────────────────────────────────────────────────────
  const bringIntoView = (key: string): void => {
    requestAnimationFrame(() =>
      document
        .querySelector(`[data-plan-row="${key}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    );
  };
  const addRow = (): void => {
    sequence.current += 1;
    const row = vehiclelessAtmRow(sequence.current);
    applyRows({ kind: 'addRow' }, (current) => [...current, row]);
    clearFilters();
    bringIntoView(row.key);
  };
  /**
   * §24.2 — «تحميل الطاقم الثابت» (the owner, 2026-12-23: «عاوز زرار ادوس عليه يحمل الطاقم الثابت
   * تلققائى فى اليومى», and 2026-12-24: «تحميل طقم ثابت واحد او اتنين»): the standing crew pressed, as
   * this day allows it, asked now and laid over the draft as it stands when the answer comes — onto the
   * vans with nothing on them and those the other standing crew holds, never over a hand's work. One
   * operation; nothing is written until «حفظ». What it did is said once, what it did not carry stays
   * on the page's mark (`notLoaded`).
   */
  const loadStanding = async (ordinal: AtmStandingOrdinal): Promise<void> => {
    if (standing === undefined || !canPlan || identity === null || saving || loadingStanding) {
      return;
    }
    setLoadingFor(identity);
    try {
      const answer = await standing(ordinal);
      const now = onScreen.current;
      // Another day or branch opened since, or midnight made this one a record: not its answer.
      if (now.identity !== identity || !now.canPlan) return;
      const which = t(`atm.standingCrew.ordinal.${ordinal}`);
      const from = sequence.current;
      /** Laid over one state of the draft: on a day never saved the server's rows are the first's. */
      const onto = (state: Pick<AtmCrewDraft, 'rows' | 'laid'>): AtmStandingLoad =>
        loadStandingIntoAtm(
          state.rows,
          now.rows,
          answer,
          from,
          now.projected ? new Map([...laidBy('first', now.rows), ...state.laid]) : state.laid,
        );
      const load = onto({ rows: now.draft, laid: now.laid });
      sequence.current += load.minted;
      const names = new Map(answer.people.map((one) => [one.employeeId, one.fullNameAr]));
      const nameOf = (employeeId: string): string =>
        names.get(employeeId) ?? shownMember(employeeId).fullNameAr;
      const vans = new Map(
        [
          ...(vanless?.freeVans ?? NONE),
          ...now.draft.flatMap(({ vehicleId, vehicleCode, uncoded }) =>
            vehicleId === null ? [] : [{ vehicleId, vehicleCode, uncoded: uncoded ?? null }],
          ),
          ...answer.vans,
        ].map((van) => [van.vehicleId, vanName(van)]),
      );
      const vanOf = (vehicleId: string): string | null => vans.get(vehicleId) ?? null;
      const linesOf = (leftOff: readonly AtmCrewLeftOffDto[]): StandingLine[] => {
        const lines = standingLeftOffLines(leftOff, nameOf, vanOf, t);
        return leftOff.map(({ vehicleId }, at) => ({ vehicleId, ordinal, line: lines[at] ?? '' }));
      };
      const left: StandingLine[] = [
        ...linesOf(load.leftOff),
        ...load.seatedElsewhere.map(({ vehicleId, shift, employeeId }) => ({
          vehicleId,
          ordinal,
          line: t('atm.crew.standing.leftOffLine', {
            van: vanOf(vehicleId) ?? '—',
            shift: t(`atm.crew.shift.${shift}`),
            why: t('atm.crew.standing.load.seated', { name: nameOf(employeeId) }),
          }),
        })),
      ];
      const changed = load.rows !== now.draft;
      // What is still true of the vans this load left as they were. Of those that hold this crew, what
      // the day took off it: they came by it here, not from a save. And while the day still showed the
      // first by itself, what it took off the first: the page stops saying it once another is loaded,
      // and a van a hand kept is still short of those people.
      const still: StandingLine[] = !changed
        ? []
        : [
            ...linesOf(load.leftOffSame).filter(
              ({ vehicleId }) => now.projected || now.laid.has(vehicleId),
            ),
            ...(now.projected && now.loaded !== 'second'
              ? (standingLeftOff ?? NONE)
              : NONE
            ).flatMap(({ vehicleId, line }) =>
              load.keptVans.has(vehicleId) ? [{ vehicleId, ordinal: 'first' as const, line }] : [],
            ),
          ];
      const withLeft = (state: AtmCrewDraft): AtmCrewDraft => ({
        ...state,
        notLoaded: linesAfterLoad(state.notLoaded, {
          ordinal,
          changed,
          settled: load.settled,
          kept: load.keptVans,
          still,
          left,
        }),
      });
      const count = (key: 'filled' | 'cleared' | 'kept' | 'left', of: number): string[] =>
        of === 0 ? [] : [t(`atm.crew.standing.load.${key}`, { count: formatNumber(of, locale) })];
      const said = [
        ...count('filled', load.filled),
        ...count('cleared', load.cleared),
        ...count('kept', load.kept),
        ...count('left', left.length),
        ...(changed ? [t('atm.crew.standing.load.review')] : []),
      ].join(' ');
      if (!changed) {
        // No step of «تراجع» — the list is every step's.
        setHistory((current) => rebaseHistory(current, withLeft, sameAtmDraft));
        if (answer.projection === null) {
          toast.info(
            t('atm.crew.standing.load.none', { which }),
            t('atm.crew.standing.load.noneHint'),
          );
        } else if (said !== '') {
          toast.warning(t('atm.crew.standing.load.nothing', { which }), said);
        } else toast.info(t('atm.crew.standing.load.same', { which }));
        return;
      }
      setHistory((current) => {
        const { rows: loadedRows, laid } = onto(current.now);
        return record(
          current,
          withLeft({ ...current.now, rows: loadedRows, laid, loaded: ordinal }),
          { kind: 'standingLoad' },
          { same: sameAtmDraft },
        );
      });
      setRefusal(null);
      // What it filled is what the planner reviews next: no filter may hide it.
      if (load.rows.some((row) => load.keys.includes(row.key) && !isShownNow.current(row))) {
        clearFilters();
      }
      const first = load.keys[0];
      if (first !== undefined) bringIntoView(first);
      if (left.length === 0) toast.success(t('atm.crew.standing.load.done', { which }), said);
      else toast.warning(t('atm.crew.standing.load.done', { which }), said);
    } catch (failure) {
      if (onScreen.current.identity === identity) toast.error(errorMessage(failure, locale));
    } finally {
      setLoadingFor((current) => (current === identity ? null : current));
    }
  };
  /**
   * «+» (A3, DA-9): the row's other shift, blank — «مسائي» directly under it, or «صباحي» directly
   * above a van's lone «مسائي» row — one operation. A row without a van (rev 5) and its evening row
   * are tied by a fresh pair token.
   */
  const addOther = (row: AtmPlanRow): void => {
    const shift = addableShift(rows, row, workshopIds);
    if (shift === null) return;
    sequence.current += 1;
    const n = sequence.current;
    const key = `new:${n}`;
    const token = newAtmPairToken();
    applyRows(
      {
        kind:
          shift === 'morning'
            ? 'addMorning'
            : row.vehicleId === null
              ? 'addEveningLoose'
              : 'addEvening',
        vars: { row: rowName(row) },
      },
      (current) => addOtherShift(current, row.key, n, token),
    );
    // What it added is what the planner fills next: no filter may hide it.
    const added = addOtherShift(rows, row.key, n, token).find((candidate) => candidate.key === key);
    if (added !== undefined && !isShown(added)) clearFilters();
    bringIntoView(key);
  };
  /** The shift chip (DA-7): a refused switch named in a toast, with the person's name. */
  const changeShift = (row: AtmPlanRow, shift: AtmCrewShift): void => {
    const result = setShift(rows, row.key, shift);
    if (isShiftRefusal(result)) {
      toast.error(
        result.refused === 'personClash'
          ? t('atm.crew.shift.personClash', { name: shownMember(result.employeeId).fullNameAr })
          : result.refused === 'eveningExists'
            ? t('atm.crew.shift.eveningExists')
            : t('atm.crew.refusal.plan.VAN_SHIFT_TAKEN'),
      );
      return;
    }
    applyRows({ kind: 'shift', vars: { row: rowName(row) } }, (current) => {
      const next = setShift(current, row.key, shift);
      return isShiftRefusal(next) ? current : next;
    });
    setRefusal((current) => (current?.key === row.key ? null : current));
  };
  /**
   * The row as the bin reads it. Without van-less rows (the standing page) every row is a listed
   * van's, so a row on a van the answer no longer lists reads as off the roster, and the bin takes it
   * off the page (`discardStandingRow`; second code review of §22).
   */
  const binned = (row: AtmPlanRow): AtmPlanRow =>
    vanless === null ? asStandingBinRow(row, serverRows) : row;
  /** The bin's words on a row, and whether it has anything to take. */
  const binOf = (row: AtmPlanRow): { label: string; disabled: boolean } => {
    const evening = isTiedEvening(rows, row);
    const removable = isRemovableAtmRow(rows, binned(row));
    // The bin takes the evening row with it: an off-roster van's main row, a pair's (rev 5).
    const withEvening =
      row.shift !== 'evening' && !binned(row).onRoster && atmPartnerOf(rows, row) !== null;
    return {
      label: t(
        evening
          ? 'atm.crew.row.removeEvening'
          : withEvening
            ? 'atm.crew.row.removeBoth'
            : removable
              ? 'operations.crewPlan.row.remove'
              : 'operations.crewPlan.row.clear',
      ),
      disabled: !removable && atmIsBlank(row),
    };
  };
  /** The bin (DA-8): one operation, said as what it does to the row. */
  const discard = (row: AtmPlanRow): void => {
    const kind = isTiedEvening(rows, row)
      ? row.vehicleId === null
        ? 'removeEveningLoose'
        : 'removeEvening'
      : isRemovableAtmRow(rows, binned(row))
        ? 'removeRow'
        : 'clearRow';
    applyRows({ kind, vars: { row: rowName(row) } }, (current) =>
      vanless === null
        ? discardStandingRow(current, serverRows, row.key)
        : discardAtmRow(current, row.key),
    );
    setRefusal((current) => (current?.key === row.key ? null : current));
  };
  /**
   * A row without a van is given one — not while somebody on it is away that day, nor while somebody
   * on it holds a seat his role does not fit (the CIT board's two checks, B2 as the ATM board reads
   * it): the van would make each a new seat, which the save refuses. A pair's row (rev 5) gives the
   * van to both its rows, so the checks read both.
   */
  const giveVan = (row: AtmPlanRow, choice: VehicleChoice): void => {
    const partner = atmPartnerOf(rows, row);
    const given = partner === null ? [row] : [row, partner];
    const away = [...new Set(given.flatMap(rowPeople))].filter(
      (employeeId) => awayOf(memberOf(employeeId)) !== null,
    );
    if (away.length > 0) {
      toast.error(
        t('operations.crewPlan.vanAway'),
        t('operations.crewPlan.vanAwayWho', {
          names: away.map((employeeId) => shownMember(employeeId).fullNameAr).join('، '),
        }),
      );
      return;
    }
    const misfits = [
      ...new Set(
        given.flatMap((one) =>
          CREW_SLOTS.flatMap((slot) =>
            one.slots[slot].filter(
              (employeeId) =>
                byId.has(employeeId) && atmWrongSlotOf(roleOf(employeeId), slot) !== null,
            ),
          ),
        ),
      ),
    ];
    if (misfits.length > 0) {
      toast.error(
        t('operations.crewPlan.vanWrongSlot'),
        t('operations.crewPlan.vanWrongSlotWho', {
          names: misfits.map((employeeId) => shownMember(employeeId).fullNameAr).join('، '),
        }),
      );
      return;
    }
    applyRows(
      { kind: 'giveVan', vars: { code: vanName(choice) ?? choice.vehicleCode, row: rowName(row) } },
      (current) => giveAtmVan(current, row.key, choice),
    );
    setRefusal((current) => (current?.key === row.key ? null : current));
    bringIntoView(choice.vanKey ?? row.key);
  };
  /**
   * The van a save refused, taken off the row it was given to here (CIT's «إزالة السيارة») — and off
   * its other shift's row given it here too, the two a pair again (rev 5).
   */
  const dropVan = (row: AtmPlanRow): void => {
    applyRows(
      { kind: 'dropVan', vars: { code: vanName(row) ?? '', row: rowName(row) } },
      (current) => atmReleaseVan(current, serverRows, row.key),
    );
    setRefusal((current) => (current?.key === row.key ? null : current));
    bringIntoView(row.key);
  };

  // ── «تبديل بين سيارتين» (P6) — two rows of one shift only (DA-12) ──────────────────────────────
  const [swapFrom, setSwapFrom] = useState<string | null>(null);
  if (swapFrom !== null && (!canPlan || !rows.some((row) => row.key === swapFrom))) {
    setSwapFrom(null);
  }
  const swapRules: SwapRules = {
    roleOf: (employeeId) => (byId.has(employeeId) ? citRoleOf(roleOf(employeeId)) : null),
    awayOf: (employeeId) => awayOf(memberOf(employeeId)),
    // §20 — the other row is a new seat: nobody with no role recorded takes one (`NO_ROLE`).
    marked: recordedOf,
    ofCrew,
    typeMayGo: (shiftTypeId, toKey) => {
      const type = shiftTypes.find((candidate) => candidate.id === shiftTypeId);
      return (
        type === undefined ||
        type.isActive ||
        serverRows.some((row) => row.key === toKey && row.shiftTypeId === shiftTypeId)
      );
    },
    // «القطاع» and «الاتجاه» as the type: a stopped sector or line stays on its row — the save refuses
    // one newly given (docs/12-planning/atm-crew-lists.md §5.4), unless the receiving row's saved row
    // holds it.
    fieldMayGo: (field, _value, toKey, from) =>
      (field !== 'sectorId' && field !== 'direction') ||
      pairFieldMayGo(
        sectors,
        field,
        from as AtmPlanRow,
        serverRows.find((row) => row.key === toKey),
      ),
  };
  const openSwap = (key: string): void => {
    setSelected(null);
    setPicker(null);
    setVanPicker(null);
    setSwapFrom(key);
  };
  /** «تطبيق»: the window's presses replayed on the draft as it is NOW — ONE operation. */
  const swapRows = (aKey: string, bKey: string, steps: readonly SwapStep[]): void => {
    if (!canPlan) return;
    const what = swapStepsOperation(steps, { a: nameOfRow(aKey), b: nameOfRow(bKey) });
    applyRows(what, (current) => {
      const a = current.find((row) => row.key === aKey);
      const b = current.find((row) => row.key === bKey);
      if (a === undefined || b === undefined || aKey === bKey || steps.length === 0) return current;
      const after = replaySwap(a, b, steps, swapRules, swapModel);
      if (!swapChanged({ a, b }, after, swapModel)) return current;
      return current.map((row) => (row.key === aKey ? after.a : row.key === bKey ? after.b : row));
    });
    setSwapFrom(null);
    setRefusal((current) => (current?.key === aKey || current?.key === bKey ? null : current));
    toast.success(
      t(what.kind === 'swap' ? 'operations.crewPlan.swap.done' : 'operations.crewPlan.swap.moved', {
        ...what.vars,
      }),
      t('operations.crewPlan.swap.doneHint'),
    );
  };
  const swapA = swapFrom === null ? undefined : rows.find((row) => row.key === swapFrom);
  /**
   * §23 — the cards' swap: everything of two rows, or their crews alone, in one press. What a rule
   * keeps on its row is said with why, as the window shows it before «تطبيق».
   */
  const swapWhole = (aKey: string, bKey: string, what: 'all' | 'crew'): void => {
    const a = rows.find((row) => row.key === aKey);
    const b = rows.find((row) => row.key === bKey);
    if (a === undefined || b === undefined) return;
    const step: SwapStep = {
      picks: { a: quickPick(a, what, swapModel), b: quickPick(b, what, swapModel) },
      mode: 'swap',
    };
    const after = replaySwap(a, b, [step], swapRules, swapModel);
    const kept = after.results.flatMap(({ refused }) =>
      refused.map(({ from, item, reason }) => {
        const [kind, id = ''] = item.split(':');
        const named =
          kind === 'person'
            ? shownMember(id).fullNameAr
            : t(
                id === 'rowColour'
                  ? 'operations.crewPlan.swap.colour'
                  : `atm.crew.columns.${id === 'sectorId' ? 'sector' : id === 'shiftTypeId' ? 'type' : 'direction'}`,
              );
        const row = from === 'a' ? b : a;
        return t('operations.crewPlan.swap.keptLine', {
          item: named,
          reason: t(`operations.crewPlan.swap.reason.${reason}`, { row: rowLabel(row) }),
        });
      }),
    );
    if (swapChanged({ a, b }, after, swapModel)) swapRows(aKey, bKey, [step]);
    else if (kept.length === 0) toast.info(t('operations.crewPlan.swap.nothingChanged'));
    if (kept.length > 0) toast.warning(t('operations.crewPlan.swap.kept'), kept.join(' · '));
  };

  const exportExcel = (): void =>
    saveReportWorkbook(
      excel.stem,
      // A sector by its name, an archived one too (§10.12); a projected day's sheet says so under
      // its table (`excel.trailer`, SC-19).
      [
        atmCrewSheet(t, shown, memberOf, typeName, sectorPlainName, {
          ...(excel.name === undefined ? {} : { name: excel.name }),
          trailer: excel.trailer?.(history.now.loaded) ?? null,
        }),
      ],
      excel.day,
    );

  /** A van by its code, wherever the board holds it — for a refusal Fleet names by the id. */
  const vanCodeOf = (vehicleId: string): string | null => {
    const onRow = rows.find((row) => row.vehicleId === vehicleId);
    const freeVan = (vanless?.freeVans ?? NONE).find((van) => van.vehicleId === vehicleId);
    return (
      (onRow === undefined ? null : vanName(onRow)) ??
      (freeVan === undefined ? null : vanName(freeVan))
    );
  };

  /**
   * A refused save, said: on its row and box (`atmPlanRefusal`) and in one toast — the whole save
   * (another desk, a link changed, a past day, the branch's reach) in words only. A stale draft
   * re-reads the board (`useSaveAtmCrewPlan`), and the draft is rebased under it. `here` — the board it
   * was sent from is still on screen; on another one it is said in words only.
   */
  const sayRefused = (failure: unknown, sent: AtmSentRows, here = true): void => {
    const named =
      failure instanceof ApiError
        ? atmPlanRefusal(failure, sent, (id) => shownMember(id).fullNameAr, vanCodeOf)
        : null;
    if (named === null) {
      toast.error(errorMessage(failure, locale));
      return;
    }
    const text = t(named.message.key, named.message.vars);
    if (named.key === null || !here) {
      toast.error(text);
      return;
    }
    setRefusal({ ...named, text });
    const code = failure instanceof ApiError ? failure.code : '';
    const title = named.message.key.startsWith('atm.crew.error.')
      ? text
      : code === ErrorCodes.ATM_CREW_VEHICLE_REFUSED || code === ErrorCodes.ATM_CREW_PERSON_REFUSED
        ? t(`atm.crew.error.${code}`)
        : errorMessage(failure, locale);
    toast.error(title, title === text ? undefined : text);
    // A van refused: read the board again, so the vans its «بدون سيارة» offers are the free ones. So
    // with a sector or a line, changed on «القطاعات والخطوط» since: the lists its box offers.
    if (['vehicle', 'sector', 'direction'].includes(named.box ?? '')) onRetry();
    const key = named.key;
    if (!shown.some((row) => row.key === key)) clearFilters();
    bringIntoView(key);
  };

  const save = async (): Promise<void> => {
    if (!canSave || saving || branch.id === null || identity === null) return;
    const sent = atmSentRows(rows);
    setRefusal(null);
    // The web's pre-save check (§8.1): the plan schema's own rules, run by the one function the
    // server runs — a clash (a draft rebased under another desk's rows) is named on its row at once.
    const issues = atmCrewPlanIssues(sent.rows);
    if (issues.length > 0) {
      sayRefused(
        new ApiError(
          ErrorCodes.VALIDATION_FAILED,
          '',
          400,
          issues.map((issue) => ({
            field: `body.${issue.path.join('.')}`,
            code: 'CUSTOM',
            message: issue.code,
          })),
        ),
        sent,
      );
      return;
    }
    setSaving(true);
    // Another day or branch chosen since: the answer is said, and the draft now on screen is not its.
    const stillHere = (): boolean => onScreen.current.identity === identity;
    try {
      const answer = await saveDraft(rows);
      if (stillHere()) {
        // Saved: the answered rows are the draft, and nothing is left to take back. The page's own rows
        // count as taken as they are: the ones from before the save would be drawn over its answer.
        setHistory(startHistory(draftOf(answer.rows)));
        setSeen({ rows: onScreen.current.rows, identity, unsaved: onScreen.current.unsaved });
      }
      // The rows the save wrote — on a projected day's first save, every row (SC-15).
      toast.success(t(savedKey, { count: formatNumber(answer.changedCount, locale) }));
    } catch (failure) {
      sayRefused(failure, sent, stillHere());
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    leaveOpenRef.current = guard.leaveOpen;
  });
  /** Another branch — through the leave dialog with work unsaved, as another day (DC-16). */
  const setBranch = (value: string): void => guard.confirmLeave(() => branch.onChange(value));

  // ── The table ────────────────────────────────────────────────────────────────────────────────
  const refusedOn = (row: AtmPlanRow, box: AtmRefusalBox): string | null =>
    refusal !== null && refusal.key === row.key && refusal.box === box ? refusal.text : null;

  /** The van the last save refused can be taken off again: only where that would change anything. */
  const mayRelease = (row: AtmPlanRow): boolean =>
    vanless !== null &&
    refusedOn(row, 'vehicle') !== null &&
    canPlan &&
    atmReleaseVan(rows, serverRows, row.key) !== rows;

  const slotCell = (row: AtmPlanRow, slot: CrewSlot): JSX.Element => (
    <CrewPlanSlot
      rowKey={row.key}
      rowName={rowLabel(row)}
      slot={slot}
      seats={row.slots[slot].map((employeeId) => {
        const member = shownMember(employeeId);
        return {
          member,
          // B2: only a leader in a specialist's slot is marked (seated before his role changed).
          wrong: byId.has(employeeId) ? atmWrongSlotOf(roleOf(employeeId), slot) : null,
          refused: refusal?.key === row.key && refusal.employeeId === employeeId,
          seatedAt: placedAt(employeeId)?.long ?? null,
        };
      })}
      canPlan={canPlan}
      selected={selected}
      dragging={dragging}
      overDecision={overDecision}
      decide={(target, employeeId) => decide(target, employeeId, fromOf(employeeId))}
      listOpen={picker?.key === row.key && picker.slot === slot}
      tinted={colourOfRow(row).colour !== null}
      capacity={1}
      onSelect={(employeeId) => selectChip(employeeId, { key: row.key, slot })}
      onRemove={(employeeId) => free(employeeId, row.key)}
      onOpenList={(from) => openPicker(row.key, slot, from)}
      onPlace={(employeeId) => place(row.key, slot, employeeId, fromOf(employeeId))}
      onDragStart={(employeeId, event) => startDrag(employeeId, event, { key: row.key, slot })}
      onDragEnd={endDrag}
    />
  );

  /** «⇄» on the code's second line — the CIT board's, not on a record. */
  const swapPill = (row: AtmPlanRow): JSX.Element | null =>
    canPlan ? (
      <button
        type="button"
        data-cell-control="swap"
        data-row-swap={row.key}
        aria-haspopup="dialog"
        aria-expanded={swapFrom === row.key}
        aria-label={t('operations.crewPlan.swap.openRow', { row: rowLabel(row) })}
        title={t('operations.crewPlan.swap.open')}
        onClick={() => openSwap(row.key)}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded border px-1.5 py-px transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50',
          swapFrom === row.key
            ? 'border-brand-500 bg-brand-500 text-white'
            : 'border-brand-300 bg-white text-brand-700 hover:bg-brand-50 dark:border-brand-500/50 dark:bg-[#0a1233] dark:text-brand-200 dark:hover:bg-brand-500/15',
        )}
      >
        <BoardIcon d={PLAN_ICON.swap} className="h-3 w-3" width={2.25} />
      </button>
    ) : null;

  /**
   * DA-14 — the people on the row who are no longer of the branch's ATM crew: kept, never offered,
   * and said — who, and why — on the row's second line (the shared chip has no mark of its own).
   */
  const notCrewTag = (row: AtmPlanRow): JSX.Element | null => {
    const gone = rowPeople(row).filter(
      (employeeId) => personById.get(employeeId)?.inCrew === false,
    );
    if (gone.length === 0) return null;
    const words = `${gone.map((employeeId) => shownMember(employeeId).fullNameAr).join('، ')} — ${t('atm.crew.people.notCrew')}`;
    return (
      <span
        role="img"
        data-row-not-crew={String(gone.length)}
        aria-label={words}
        title={words}
        className={cn(
          VAN_TAG,
          'border-dashed border-amber-500 text-amber-800 dark:border-amber-400/70 dark:text-amber-200',
        )}
      >
        <UserIcon className="h-2.5 w-2.5" />
        {formatNumber(gone.length, locale)}
      </span>
    );
  };

  const shiftChip = (row: AtmPlanRow): JSX.Element => (
    <ShiftChip
      row={row}
      canChange={canPlan}
      fixed={isTiedEvening(rows, row)}
      choices={shiftChoices(rows, row)}
      onChange={(shift) => changeShift(row, shift)}
    />
  );

  const columns: Column<AtmPlanRow>[] = [
    {
      key: 'vehicle',
      header: t('atm.crew.columns.vehicle'),
      // The card's frame (rev 5) is laid over the cell, against its edges.
      className: 'relative',
      render: (row) => {
        const short = atmShortWords(atmRowShortfall(row), t);
        const tinted = colourOfRow(row).colour !== null;
        // DA-16's ⚠ (revision 6). Beside the code stack it added 20px to the van's column whenever a
        // row held part of its crew. On a van's card it sits beside the code (`besideCode`, below),
        // on a line that wraps: a three-digit code and the ⚠ need 43px, and the column gives 46 or
        // more, so it costs neither width nor height. On the card's second line, where it sat first,
        // it made the row a line taller wherever the column held the shift chip and «⇄» but not the
        // ⚠ too. It stays there where nothing short stands first: an evening half (two lines fit its
        // box), an uncoded van (its plate fills the first line), a van-less row («بدون سيارة» does).
        const warn =
          short === null ? null : (
            <span
              role="img"
              data-crew-short="true"
              aria-label={short}
              title={short}
              className={cn('inline-flex', tinted ? ON_TINT.short.tinted : ON_TINT.short.plain)}
            >
              <BoardIcon d={PATH.warn} className="h-4 w-4" />
            </span>
          );
        const vanRefused = refusedOn(row, 'vehicle');
        const releasable = mayRelease(row);
        // Rev 5 — «كارد على بعضه»: a van's (or a pair's) two rows drawn as one card. The top half
        // holds the van and its marks, the bottom half the evening row's own; its frame is laid
        // over the two cells, the line between them hidden (`PLAN_TABLE`).
        const half = halves.get(row.key);
        const top = half !== 'bottom';
        /** The ⚠ beside the code: a van's card with a code, its top half. */
        const besideCode = top && row.vehicleId !== null && row.uncoded == null;
        const frame =
          half === undefined ? null : (
            <span
              aria-hidden
              data-van-card={half}
              className={cn(
                'pointer-events-none absolute inset-x-0 border border-slate-300 dark:border-slate-700/80',
                half === 'top'
                  ? 'bottom-0 top-1 rounded-t-lg border-b-0'
                  : 'bottom-1 top-0 rounded-b-lg border-t-0',
              )}
            />
          );
        return row.vehicleId !== null ? (
          <div
            className={cn(
              'flex min-h-[2.25rem] items-center gap-1 px-0.5',
              vanRefused !== null &&
                'rounded-md ring-2 ring-rose-600 ring-offset-1 ring-offset-white dark:ring-rose-400 dark:ring-offset-[#0b1226]',
            )}
            title={vanRefused ?? undefined}
            data-van-refused={vanRefused === null ? undefined : 'true'}
          >
            {frame}
            <span className="flex flex-col items-start gap-0.5" data-van-code-stack="true">
              {top ? (
                <span className="flex flex-wrap items-center gap-0.5" data-van-first-line="true">
                  <CrewVehicleHoverCode
                    className={cn(
                      NUM,
                      'cursor-default font-black',
                      row.uncoded == null
                        ? 'text-[14px] leading-[18px]'
                        : 'whitespace-normal text-[12.5px] leading-[16px]',
                    )}
                    code={vanName(row) ?? '…'}
                    vehicleCrew={planRowCard(row, memberOf)}
                  />
                  {besideCode && warn}
                </span>
              ) : (
                // The card's top half says the van; its row still says it to a screen reader.
                <span className="sr-only">{vanName(row) ?? '…'}</span>
              )}
              <span className="flex flex-wrap items-center gap-0.5" data-van-second-line="true">
                {shiftChip(row)}
                {top && !row.isAtmVan && (
                  <span
                    role="img"
                    data-van-not-atm="true"
                    aria-label={t('atm.crew.vehicles.notAtm')}
                    title={t('atm.crew.vehicles.notAtm')}
                    className={cn(
                      VAN_TAG,
                      'border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-400/70 dark:bg-amber-400/10 dark:text-amber-200',
                    )}
                  >
                    <BoardIcon d={PATH.warn} className="h-2.5 w-2.5" />
                  </span>
                )}
                {/* SC-20 — the standing page asks no day: the workshop is said, never enforced.
                    Revision 6 (2026-12-14, «مش عاوز الاسكرول اللى تحت دا»): the wrench alone, the
                    words in its label, its tip and for a screen reader — spelled out (96px, never
                    shrinking) they made the van's column 56px wider and the table scroll sideways;
                    the shift chip's pattern since revision 4. */}
                {top && !workshopChip && workshopIds.has(row.vehicleId) && (
                  <span
                    role="img"
                    data-van-workshop="true"
                    aria-label={t('atm.standingCrew.workshopToday')}
                    title={t('atm.standingCrew.workshopToday')}
                    className={cn(
                      VAN_TAG,
                      'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200',
                    )}
                  >
                    <BoardIcon d={PLAN_ICON.wrench} className="h-2.5 w-2.5" />
                    <span className="sr-only">{t('atm.standingCrew.workshopToday')}</span>
                  </span>
                )}
                {notCrewTag(row)}
                {!besideCode && warn}
                {releasable ? (
                  <button
                    type="button"
                    data-van-release={row.key}
                    title={t('operations.crewPlan.releaseVan', { code: vanName(row) ?? '' })}
                    aria-label={t('operations.crewPlan.releaseVan', { code: vanName(row) ?? '' })}
                    onClick={() => dropVan(row)}
                    className="inline-flex h-4 shrink-0 items-center gap-0.5 rounded border border-rose-400 bg-rose-500/10 px-0.5 text-[9.5px] font-black leading-none text-rose-700 transition hover:bg-rose-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40 dark:border-rose-500/70 dark:text-rose-300"
                  >
                    <BoardIcon d={PLAN_ICON.noVan} className="h-2.5 w-2.5 shrink-0" />
                    {t('operations.crewPlan.releaseVanName')}
                  </button>
                ) : (
                  !row.onRoster &&
                  !isTiedEvening(rows, row) && (
                    <span
                      role="img"
                      data-off-roster="true"
                      aria-label={t('operations.crewPlan.offRoster')}
                      title={t('operations.crewPlan.offRosterHint')}
                      className="inline-flex h-4 shrink-0 items-center rounded border border-dashed border-sky-400 px-0.5 text-[9.5px] font-black leading-none text-sky-700 dark:border-sky-500/70 dark:text-sky-300"
                    >
                      {t('operations.crewPlan.offRosterTag')}
                    </span>
                  )
                )}
                {top && row.uncoded != null && <NoCodeTag className="!px-0.5 !text-[9.5px]" />}
                {swapPill(row)}
              </span>
            </span>
          </div>
        ) : (
          <div className="flex min-h-[2.25rem] items-center gap-1 px-0.5" data-vehicleless="true">
            {frame}
            <span className="flex flex-col items-start gap-0.5" data-van-code-stack="true">
              {top && vanless !== null ? (
                // A pair's (rev 5): the van picked here goes to both its rows.
                <VanPicker
                  rowKey={row.key}
                  open={vanPicker === row.key}
                  disabled={!canPlan}
                  refused={vanRefused}
                  onOpen={(from) => openVanPicker(row.key, from)}
                />
              ) : (
                <span className="sr-only">{rowName(row)}</span>
              )}
              <span className="flex flex-wrap items-center gap-0.5" data-van-second-line="true">
                {shiftChip(row)}
                {notCrewTag(row)}
                {warn}
                {swapPill(row)}
              </span>
            </span>
          </div>
        );
      },
    },
    ...CREW_SLOTS.map((slot): Column<AtmPlanRow> => ({
      key: ATM_SLOT_OF[slot],
      header: slotWord(slot),
      render: (row) => slotCell(row, slot),
    })),
    // Revision 6: «القطاع», «الاتجاه» and «النوع» take each larger width only from where the table
    // fits it beside the narrow menu (1830, not 1750; «الاتجاه» 8rem from 1460, not 1440; «النوع»
    // 7rem at 1360–1399), as the slot box does through `PLAN_TABLE`.
    {
      key: 'sector',
      header: t('atm.crew.columns.sector'),
      render: (row) => (
        <div className="w-[7rem] min-[1830px]:w-[8.5rem]">
          <SectorPicker
            rowKey={row.key}
            value={row.sectorId}
            sectors={sectors}
            locale={locale}
            disabled={!canPlan}
            refused={refusedOn(row, 'sector')}
            onChange={(sectorId) =>
              patch(row.key, { sectorId, direction: directionUnder(sectors, row, sectorId) })
            }
          />
        </div>
      ),
    },
    {
      key: 'direction',
      header: t('atm.crew.columns.direction'),
      render: (row) => {
        const lines = lineGroups(sectors, row.sectorId);
        return (
          <div className="w-[7rem] min-[1460px]:w-[8rem] min-[1830px]:w-[10rem]">
            {lines === null ? (
              // No «إضافة إلى القائمة» (§1.4): it writes «المناطق», an Operations surface.
              <DirectionPicker
                rowKey={row.key}
                value={row.direction}
                options={directions}
                disabled={!canPlan}
                onChange={(direction) => patch(row.key, { direction })}
              />
            ) : (
              <LinePicker
                rowKey={row.key}
                value={row.direction}
                groups={lines}
                sectorId={row.sectorId}
                held={heldLineId(sectors, row)}
                // A past day says what it was planned under, whatever became of the line.
                kept={frozen ? null : keptDirection(sectors, row)}
                locale={locale}
                disabled={!canPlan}
                refused={refusedOn(row, 'direction')}
                onChange={({ direction, sectorId }) =>
                  patch(
                    row.key,
                    sectorId === row.sectorId ? { direction } : { direction, sectorId },
                  )
                }
              />
            )}
          </div>
        );
      },
    },
    {
      key: 'time',
      header: t('atm.crew.columns.time'),
      render: (row) => (
        <TimePicker
          rowKey={row.key}
          value={row.plannedTime}
          disabled={!canPlan}
          onChange={(plannedTime) => patch(row.key, { plannedTime })}
          onSettle={() => setHistory(sealHistory)}
        />
      ),
    },
    {
      key: 'type',
      header: t('atm.crew.columns.type'),
      render: (row) => (
        <div className="w-[7.75rem] min-[1360px]:max-[1399px]:w-[7rem] min-[1830px]:w-[8.5rem]">
          <ShiftTypePicker
            rowKey={row.key}
            value={row.shiftTypeId}
            types={shiftTypes}
            locale={locale}
            disabled={!canPlan}
            refused={refusedOn(row, 'type')}
            onChange={(shiftTypeId) => patch(row.key, { shiftTypeId })}
          />
        </div>
      ),
    },
    {
      key: 'actions',
      header: t('atm.crew.columns.actions'),
      render: (row) => {
        const bin = binOf(row);
        const addable = canPlan ? addableShift(rows, row, workshopIds) : null;
        return (
          <span className="flex h-8 items-center gap-0.5" data-row-actions-line="true">
            {/* Every row's colour is picked by hand — an evening row's too — or none (2026-12-08). */}
            <RowColourPicker
              rowKey={row.key}
              value={row.rowColour}
              typeColour={null}
              hasType={false}
              choices={rowColourChoices(PALETTE, row.rowColour)}
              wornBy={() => []}
              catalog="ready"
              onRetry={onRetry}
              disabled={!canPlan}
              byHand
              onChange={(rowColour) => recolour(row.key, rowColour)}
            />
            {canPlan && (
              <button
                type="button"
                data-row-discard={row.key}
                aria-label={`${bin.label} — ${rowLabel(row)}`}
                title={bin.label}
                disabled={bin.disabled}
                onClick={() => discard(row)}
                className="flex items-center justify-center rounded-lg border border-slate-200 bg-white text-rose-600 transition hover:border-rose-400 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-35 dark:border-slate-700 dark:bg-[#0a1233] dark:text-rose-400 dark:hover:bg-rose-500/10"
              >
                <BoardIcon d={PATH.trash} className="h-4 w-4" />
              </button>
            )}
            {/* A3 «+ اللى جمب اللى بيمسح العربيه» — right after the bin (DA-9). */}
            {addable !== null && (
              <button
                type="button"
                {...{ [`data-row-add-${addable}`]: row.key }}
                aria-label={t(ADD_SHIFT_WORD[addable], { van: rowName(row) })}
                title={t(ADD_SHIFT_WORD[addable], { van: rowName(row) })}
                onClick={() => addOther(row)}
                className="flex items-center justify-center rounded-lg border border-indigo-300 bg-white text-indigo-700 transition hover:border-indigo-500 hover:bg-indigo-50 dark:border-indigo-500/50 dark:bg-[#0a1233] dark:text-indigo-200 dark:hover:bg-indigo-500/15"
              >
                <PlusIcon className="h-4 w-4" />
              </button>
            )}
          </span>
        );
      },
    },
  ];

  // ── The page ─────────────────────────────────────────────────────────────────────────────────
  const workshopCodes = workshopVehicleIds.map((vehicleId) => vanCodeOf(vehicleId) ?? '—');
  /** The standing page draws a wrench on a van's card: the strip then says what it means. */
  const workshopKey =
    !workshopChip && rows.some((row) => row.vehicleId !== null && workshopIds.has(row.vehicleId));
  const workshopWords =
    workshopCodes.length === 0
      ? t('operations.crewPlan.workshopNone')
      : t('operations.crewPlan.workshopHint', { codes: workshopCodes.join('، ') });
  const typeValue = typeFilter === '' ? [] : [typeFilter];
  const pickedName = selected === null ? null : shownMember(selected).fullNameAr;
  const settingsLink = can(ATM_SETTINGS_PERMISSION) ? (
    <Link
      to={ATM_SETTINGS_ROUTE}
      className="font-medium underline"
      data-atm-crew-settings-link="true"
    >
      {t('atm.crew.roster.link')}
    </Link>
  ) : null;
  // §20 — the owner, 2026-12-06: «هيعلم على الناس بس اللى عنده ان يكون قائد او اخصائى». The pools
  // hold only those whose role is recorded (`atmCrewMember`); with the branch's crew but nobody of it
  // recorded, each pool says so, with the way to «القادة والأخصائيون» for this branch.
  const nobodyRecorded = crew.length > 0 && people.every((one) => !one.inCrew || !one.roleRecorded);
  const rolesLink = (
    <Link
      to={`${ATM_CREW_ROLES_ROUTE}?branch=${encodeURIComponent(branch.id ?? '')}`}
      className="font-medium underline"
    >
      {t('atm.crew.pools.rolesLink')}
    </Link>
  );
  const rolesHint = nobodyRecorded ? (
    <p className={NOTICE} data-atm-crew-pool-hint="true">
      {t('atm.crew.pools.noRoles')} {rolesLink}
    </p>
  ) : undefined;
  /** §26 — the branch has ATM people and every one is «ليس ضمن التشغيلة»: not a setting's fault. */
  const allLeftOut = crew.length === 0 && notInCrew > 0;

  const countChip = (
    filter: ShiftTypeFilter,
    label: string,
    count: number,
    dot: JSX.Element,
    archived = false,
  ): JSX.Element => {
    const on = typeFilter === filter;
    return (
      <button
        key={filter || 'all'}
        type="button"
        data-type-count={filter || 'all'}
        data-type-archived={archived ? 'true' : undefined}
        aria-pressed={on}
        title={archived ? `${label} — ${t('operations.crewPlan.type.archivedHint')}` : undefined}
        onClick={() => setTypeFilter(on && filter !== '' ? '' : filter)}
        className={cn(
          HEAD_CHIP,
          countChipTone(on, count),
          archived && !on && 'border-dashed border-amber-400 dark:border-amber-500/60',
        )}
      >
        {dot}
        {label}
        <span className={cn(NUM, HEAD_FIGURE, 'text-slate-900 dark:text-white')}>
          {formatNumber(count, locale)}
        </span>
      </button>
    );
  };

  // No branch shown (§10.1 step 4, §19): the context still answering, its refusal, or no branch offered
  // — one line, and nothing more is asked or drawn. A branch offered is always shown.
  const prompt = (
    <p
      className="rounded-md bg-slate-50 px-2 py-1.5 text-xs text-slate-700 dark:bg-slate-900 dark:text-slate-200"
      data-crew-branch-prompt="true"
    >
      {branch.pending ? (
        <Spinner className="h-3.5 w-3.5" />
      ) : branch.error !== null && branch.error !== undefined ? (
        <>
          {errorMessage(branch.error, locale)}{' '}
          <button
            type="button"
            onClick={() => branch.onRetry()}
            className={cn('font-medium underline', touch && 'min-h-11 px-3 text-[15px]')}
          >
            {t('common.retry')}
          </button>
        </>
      ) : (
        branch.none
      )}
    </p>
  );
  const notices = (
    <>
      {/* The notices of §10.8 item 4 — each only when the branch's answer calls for it. */}
      {noVans !== null && (
        <p className={NOTICE} data-atm-crew-notice="noVans">
          {noVans}
        </p>
      )}
      {/* SC-28 — a page without van-less rows has no van picker to say them in. */}
      {vanless === null && unidentifiedVehicles > 0 && (
        <p className={NOTICE} data-atm-crew-notice="unidentified">
          {t('operations.crewPlan.vehicles.unidentified', {
            count: formatNumber(unidentifiedVehicles, locale),
          })}
        </p>
      )}
      {peopleSource === 'none' && (
        <p className={NOTICE} data-atm-crew-notice="rosterNone">
          {t('atm.crew.roster.none')} {settingsLink}
        </p>
      )}
      {allLeftOut && (
        <p className={NOTICE} data-atm-crew-notice="allLeftOut">
          {t('atm.crew.roster.allLeftOut')} {rolesLink}
        </p>
      )}
      {peopleSource === 'configured' && crew.length === 0 && !allLeftOut && (
        <p className={NOTICE} data-atm-crew-notice="emptyBranch">
          {t('atm.crew.roster.emptyBranch')} {settingsLink}
        </p>
      )}
      {/* §21 (RT-5): titles ticked, nobody of the branch holding one. */}
      {peopleSource === 'jobTitles' && crew.length === 0 && !allLeftOut && (
        <p className={NOTICE} data-atm-crew-notice="emptyTitles">
          {t('atm.crew.roster.emptyTitles')} {settingsLink}
        </p>
      )}
    </>
  );
  /** The windows either view opens. */
  const windows = (
    <>
      {/* «تبديل بين سيارتين» — between two rows of the same shift (DA-12), the ATM model (P6). */}
      {swapFrom !== null && canPlan && swapA !== undefined && (
        <CrewSwapDialog<AtmPlanRow>
          key={swapFrom}
          aKey={swapFrom}
          rows={drawn.filter((row) => row.shift === swapA.shift)}
          rowName={(row) => rowName(row)}
          member={shownMember}
          rules={swapRules}
          shiftTypes={shiftTypes}
          colourName={colourName}
          locale={locale}
          onApply={(bKey, steps) => swapRows(swapFrom, bKey, steps)}
          onClose={() => setSwapFrom(null)}
          model={swapModel}
          touch={touch}
          fieldWords={{
            sectorId: { label: t('atm.crew.columns.sector'), text: sectorWords },
          }}
        />
      )}

      {/* «تغييرات غير محفوظة» — another day, another branch, a link in the menu, a reload. */}
      <DesignDialog
        open={guard.leaveOpen}
        onClose={guard.cancel}
        title={t('operations.crewPlan.leaveTitle')}
        icon={PATH.warn}
        width="lg"
        panelProps={{ 'data-crew-plan-leave': 'true' }}
        footer={
          <>
            <DesignSave onClick={guard.confirm} label={t('operations.crewPlan.leaveConfirm')} />
            <DesignCancel onClick={guard.cancel} label={t('operations.crewPlan.leaveStay')} />
          </>
        }
      >
        <p className="text-[15px] font-semibold leading-7 text-slate-700 dark:text-slate-200">
          {t(pluralKey('operations.crewPlan.leaveBody', locale, pending), {
            count: formatNumber(pending, locale),
          })}
        </p>
      </DesignDialog>
    </>
  );

  // §23 — the draft as the cards read it. Built for them alone: the table reads the same values.
  const touchModel = (): AtmCrewTouchModel => ({
    locale,
    canPlan,
    branchId: branch.id,
    loading,
    error,
    onRetry,
    ready: rosterReady,
    noRows,
    rows: drawn,
    shown,
    labelOf: rowLabel,
    vanOf: (row) => rowName(row),
    underItsVan: (row) => halves.get(row.key) === 'bottom',
    inWorkshop: (row) => !workshopChip && row.vehicleId !== null && workshopIds.has(row.vehicleId),
    colourOf: (row) => colourOfRow(row).colour,
    seatOf: (row, slot) => {
      const employeeId = row.slots[slot][0];
      if (employeeId === undefined) return null;
      const member = shownMember(employeeId);
      const away = awayOf(member);
      const wrong = byId.has(employeeId) ? atmWrongSlotOf(roleOf(employeeId), slot) : null;
      return {
        employeeId,
        name: member.fullNameAr,
        role: roleOf(employeeId),
        marks: [
          away === null ? null : t(`operations.crewPlan.away.day.${away}`),
          wrong === null ? null : t(`operations.crewPlan.wrongSlot.badge.${wrong}`),
          personById.get(employeeId)?.inCrew === false ? t('atm.crew.people.notCrew') : null,
        ].filter((mark) => mark !== null),
        refused: refusal?.key === row.key && refusal.employeeId === employeeId,
      };
    },
    // A past day says what it was planned under, whatever became of the line.
    keptOf: (row) => (frozen ? null : keptDirection(sectors, row)),
    takesLine: (row) => !frozen && lineGroups(sectors, row.sectorId) !== null,
    refusalOf: (row) => (refusal?.key === row.key ? refusal : null),
    mayRelease,
    sectors,
    directions,
    shiftTypes,
    picksFor: (key, slot, search) => {
      const seated = rows.find((row) => row.key === key)?.slots[slot][0];
      return atmSlotPickList(
        crew,
        withoutSeated(rows, key, slot),
        { key, slot },
        search,
        roleOf,
      ).options.filter(({ member }) => member.employeeId !== seated);
    },
    poolOf: (pool, search) => atmPoolListing(crew, pool, rows, { search, flags: [] }, isReserve),
    roleOf,
    memberOf: shownMember,
    placedAt,
    rolesHint,
    search: touchSearch,
    onSearch: setTouchSearch,
    strip,
    typeFilter,
    onTypeFilter: setTypeFilter,
    filtering,
    clearFilters,
    picked: selected === null ? null : { employeeId: selected, name: pickedName ?? '' },
    onPick: (employeeId) => selectChip(employeeId, null),
    onCancelPick: () => setSelected(null),
    fits: (row, slot) =>
      selected !== null &&
      !row.slots[slot].includes(selected) &&
      decide(
        { kind: 'slot', key: row.key, slot },
        selected,
        fromOf(selected),
        withoutSeated(rows, row.key, slot),
      )?.kind === 'place',
    seat,
    unseat: (key, employeeId) => free(employeeId, key),
    patch,
    settleTime: () => setHistory(sealHistory),
    recolour,
    shiftsOf: (row) => (isTiedEvening(rows, row) ? [] : shiftChoices(rows, row)),
    changeShift,
    addable: (row) => addableShift(rows, row, workshopIds),
    addOther,
    binOf,
    discard,
    release: dropVan,
    vansFor: (key) => atmVanChoices(rows, serverRows, vanless?.freeVans ?? NONE, key, workshopIds),
    unidentifiedVehicles,
    giveVan,
    swap: swapWhole,
    openSwapWindow: openSwap,
    addRow: vanless === null ? null : addRow,
    loadStanding:
      standing === undefined || !canPlan || identity === null
        ? null
        : (ordinal) => void loadStanding(ordinal),
    loadingStanding,
    exportExcel,
    undoWords,
    undo: undoLast,
    canSave,
    saving,
    pending,
    save: () => void save(),
  });
  const branchOptions = (
    <>
      {branch.id === null && <option value="">{t('atm.crew.branchSelect')}</option>}
      {branches.map((offered) => (
        <option key={offered.id} value={offered.id}>
          {localized(offered.name, locale)}
        </option>
      ))}
    </>
  );

  // §21 (P9): the reserve's tone and words reach every shared piece the board draws.
  const view = touch ? (
    <PageContainer fullHeight>
      <AtmCrewTouch
        m={touchModel()}
        page={touchPage}
        branch={
          <Select
            textScale="comfortable"
            data-crew-branch="true"
            aria-label={t('atm.crew.branch')}
            value={branch.id ?? ''}
            disabled={branches.length < 2}
            onChange={(event) => setBranch(event.target.value)}
            className="h-[3.25rem] text-ellipsis !rounded-xl font-bold"
          >
            {branchOptions}
          </Select>
        }
        day={slots?.bar?.(api)}
        notes={
          <>
            {slots?.marks?.(api)}
            {!canPlan && !frozen && branch.id !== null && (
              <TouchNote>{t('atm.crew.viewOnly')}</TouchNote>
            )}
            {workshopChip && workshopCodes.length > 0 && <TouchNote>{workshopWords}</TouchNote>}
            {branch.id !== null && notices}
          </>
        }
        prompt={branch.id === null ? prompt : null}
      />
    </PageContainer>
  ) : (
    <PageContainer fullHeight>
      {head?.(api)}
      {/* `data-nav-strip-fit` (revision 6's review): the menu strip fits its icons beside its own
          scrollbar on this page, where they ran 6px past it with a sideways bar at the strip's foot
          (`Sidebar.tsx`'s opt-in; every other page keeps the strip as it was). */}
      <div
        className={BOARD_FRAME}
        data-crew-plan="true"
        data-atm-crew-board="true"
        data-nav-strip-fit="true"
        {...boardDrop}
      >
        {/* The toolbar: the totals at its start, the acts at its end (the CIT board's head). */}
        <div
          className="flex flex-wrap items-center gap-2 min-[1280px]:flex-nowrap"
          data-crew-plan-toolbar="true"
        >
          <CrewPlanHand
            pickedName={pickedName}
            onCancel={() => setSelected(null)}
            className="basis-full min-[1280px]:basis-0 min-[1280px]:flex-1"
          >
            <TotalsStrip>
              {countChip(
                '',
                t('operations.crewPlan.total'),
                strip.total,
                <PlainDot tone="bg-brand-500" />,
              )}
              {strip.chips.map(({ type, count }) =>
                countChip(
                  type.id,
                  shiftTypeName(type, locale),
                  count,
                  <ShiftTypeDot colour={type.colour} size="sm" />,
                  !type.isActive,
                ),
              )}
              {strip.none > 0 &&
                countChip(
                  NO_SHIFT_TYPE,
                  t('operations.crewPlan.type.untyped'),
                  strip.none,
                  <PlainDot tone="bg-slate-400" />,
                )}
              {workshopChip && (
                <span
                  data-workshop-count={String(workshopCodes.length)}
                  tabIndex={0}
                  aria-describedby={workshopWordsId}
                  title={workshopWords}
                  className={cn(
                    HEAD_CHIP,
                    'cursor-help border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200',
                  )}
                >
                  <BoardIcon d={PLAN_ICON.wrench} className="h-3 w-3" />
                  {t('operations.crewPlan.workshop')}
                  <span className={cn(NUM, HEAD_FIGURE)}>
                    {formatNumber(workshopCodes.length, locale)}
                  </span>
                </span>
              )}
              {/* SC-20 on the standing page (revision 6's review): a van's card shows the wrench
                  alone, its words in its label and its tip, which a mouse alone reaches; the strip
                  says them beside the wrench while a van of the page is in the workshop. A key to
                  the wrench, not the board's count. */}
              {workshopKey && (
                <span
                  data-workshop-legend="true"
                  tabIndex={0}
                  title={t('atm.standingCrew.workshopToday')}
                  className={cn(
                    HEAD_CHIP,
                    'cursor-default border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200',
                  )}
                >
                  <BoardIcon d={PLAN_ICON.wrench} className="h-3 w-3" />
                  {t('atm.standingCrew.workshopToday')}
                </span>
              )}
            </TotalsStrip>
            {workshopChip && (
              <span id={workshopWordsId} className="sr-only">
                {workshopWords}
              </span>
            )}
            {filtering && countAt === 'head' && (
              <FilteredCount shown={shown.length} total={rows.length} onClear={clearFilters} />
            )}
          </CrewPlanHand>
          <span
            className="ms-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1 min-[1280px]:flex-nowrap"
            data-crew-plan-acts="true"
          >
            {slots?.marks?.(api)}
            {!canPlan && !frozen && <ViewOnlyMark />}
            {canPlan && standing !== undefined && (
              <StandingLoad
                touch={false}
                disabled={identity === null || saving || loadingStanding}
                busy={loadingStanding}
                wordClass={LOAD_WORD}
                onLoad={(ordinal) => void loadStanding(ordinal)}
              />
            )}
            {canPlan && vanless !== null && (
              <button
                type="button"
                data-add-loose-row="true"
                title={t('operations.crewPlan.addRow')}
                onClick={addRow}
                className={cn(BRAND_BUTTON, ICON_ACT)}
              >
                <BoardIcon d={PLAN_ICON.addRow} className="h-3.5 w-3.5 rtl:-scale-x-100" />
                <span className={ACT_WORD}>{t('operations.crewPlan.addRow')}</span>
              </button>
            )}
            <button
              type="button"
              data-crew-plan-excel="true"
              disabled={rows.length === 0}
              title="Excel"
              onClick={exportExcel}
              className={cn(
                BRAND_BUTTON,
                ICON_ACT,
                'disabled:cursor-not-allowed disabled:opacity-50',
              )}
            >
              <BoardIcon
                d={PATH.excel}
                className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
              />
              <span className={ACT_WORD}>Excel</span>
            </button>
            {canPlan && (
              <button
                type="button"
                data-crew-plan-discard="true"
                data-crew-plan-undo={String(history.past.length)}
                disabled={lastOperation === null}
                title={
                  undoWords === null
                    ? t('operations.crewPlan.undo.none')
                    : t('operations.crewPlan.undo.title', { what: undoWords })
                }
                aria-label={
                  undoWords === null
                    ? t('operations.crewPlan.undo.none')
                    : t('operations.crewPlan.undo.title', { what: undoWords })
                }
                aria-keyshortcuts="Control+Z Meta+Z"
                onClick={undoLast}
                className={cn(
                  BRAND_BUTTON,
                  ICON_ACT,
                  'disabled:cursor-not-allowed disabled:opacity-50',
                )}
              >
                <BoardIcon d={SHIPMENT_PATH.undo} className="h-3.5 w-3.5" />
                <span className={ACT_WORD}>{t('operations.crewPlan.discard')}</span>
              </button>
            )}
            {canPlan && (
              <button
                type="button"
                data-crew-plan-save={String(pending)}
                disabled={!canSave || saving}
                aria-busy={saving}
                title={!dirty && canSave ? t('atm.crew.standing.keepHint') : undefined}
                onClick={() => void save()}
                className={cn(
                  dirty ? ADD_BUTTON : BRAND_BUTTON,
                  'disabled:cursor-not-allowed disabled:opacity-50',
                )}
              >
                {saving ? (
                  <Spinner className="h-3.5 w-3.5" />
                ) : (
                  <BoardIcon d={SHIPMENT_PATH.check} className="h-3.5 w-3.5" width={2.5} />
                )}
                {dirty
                  ? t('operations.crewPlan.saveCount', { count: formatNumber(pending, locale) })
                  : t('common.save')}
              </button>
            )}
          </span>
        </div>

        {/* «الفرع» first (DA-22), then the day, the van, the person, the direction and the type — ONE
          line from 1280; «المعروض N من M» at its end from 1536 (K-6). No other filter (G-17). */}
        <div className={CREW_PLAN_BAR_LINE} data-crew-plan-bar="true">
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
              value={branch.id ?? ''}
              disabled={branches.length < 2}
              onChange={(event) => setBranch(event.target.value)}
              className={BRANCH_SELECT}
            >
              {branchOptions}
            </Select>
          </FilterWithIcon>
          {slots?.bar?.(api)}
          <FilterWithIcon
            icon={FILTER_ICON.car}
            tone="text-emerald-600 dark:text-emerald-400"
            className="w-full shrink-0 sm:w-36"
          >
            <MultiSelect
              clearable
              fullWidth
              density="tight"
              showSelectedValues
              label={t('operations.crewPlan.filter.van')}
              options={[
                { value: NO_VAN, label: t('operations.crewPlan.noVehicle') },
                ...vanFilterOptions(rows),
              ]}
              value={[...rowFilter.vans]}
              onChange={(next) => setRowFilter((current) => ({ ...current, vans: next }))}
            />
          </FilterWithIcon>
          <FilterWithIcon
            icon={FILTER_ICON.person}
            tone="text-sky-600 dark:text-sky-400"
            className="w-full shrink-0 sm:w-56 min-[1280px]:max-[1365px]:w-48"
          >
            <Input
              type="search"
              density="tight"
              data-filter-person="true"
              aria-label={t('operations.crewPlan.filter.person')}
              placeholder={t('operations.crewPlan.filter.personHint')}
              value={rowFilter.person}
              onChange={(event) =>
                setRowFilter((current) => ({ ...current, person: event.target.value }))
              }
            />
          </FilterWithIcon>
          <FilterWithIcon
            icon={SHIPMENT_PATH.route}
            tone="text-indigo-600 dark:text-indigo-300"
            className="w-full shrink-0 sm:w-40"
          >
            <MultiSelect
              clearable
              fullWidth
              density="tight"
              showSelectedValues
              label={t('operations.crewPlan.filter.direction')}
              options={[
                ...directionFilterOptions(rows, directionNames),
                { value: NO_DIRECTION, label: t('operations.crewPlan.filter.noDirection') },
              ]}
              value={[...rowFilter.directions]}
              onChange={(next) => setRowFilter((current) => ({ ...current, directions: next }))}
            />
          </FilterWithIcon>
          <FilterWithIcon
            icon={PLAN_ICON.tag}
            tone="text-slate-600 dark:text-slate-300"
            className="w-full shrink-0 sm:w-40"
          >
            <MultiSelect
              clearable
              fullWidth
              density="tight"
              showSelectedValues
              label={t('operations.crewPlan.typeAll')}
              options={[
                ...strip.chips.map(({ type }) => ({
                  value: type.id,
                  label: shiftTypeName(type, locale),
                })),
                { value: NO_SHIFT_TYPE, label: t('operations.crewPlan.type.untyped') },
              ]}
              value={typeValue}
              onChange={(next) =>
                setTypeFilter((pickOne(typeValue, next) ?? '') as ShiftTypeFilter)
              }
            />
          </FilterWithIcon>
          {filtering && countAt === 'bar' && (
            <span className="flex shrink-0 min-[1280px]:ms-auto">
              <FilteredCount shown={shown.length} total={rows.length} onClear={clearFilters} />
            </span>
          )}
        </div>

        {branch.id === null ? (
          prompt
        ) : (
          <>
            {notices}

            <div className={CREW_PLAN_GRID} data-crew-plan-grid="true">
              <div className={CREW_PLAN_POOLS}>
                {PLAN_POOLS.map((pool) => {
                  // §21 (RT-10): «القادة» = the leaders, then the reserves at the very end.
                  const listing = atmPoolListing(crew, pool, rows, queries[pool], isReserve);
                  return (
                    <CrewPlanPool
                      key={pool}
                      pool={pool}
                      className={CREW_PLAN_POOL_HEIGHT}
                      listed={listing.listed}
                      total={listing.total}
                      free={listing.free}
                      ready={rosterReady}
                      query={queries[pool]}
                      onQueryChange={(next) =>
                        setQueries((current) => ({ ...current, [pool]: next }))
                      }
                      chips={{
                        selected,
                        dragging,
                        canPlan,
                        placedAt,
                        onSelect: (employeeId) => selectChip(employeeId, null),
                        onDragStart: (employeeId, event) => startDrag(employeeId, event, null),
                        onDragEnd: endDrag,
                      }}
                      drop={{
                        armed: canPlan && dragging !== null && draggingFrom !== null,
                        over:
                          overDecision?.kind === 'free' &&
                          overTarget?.kind === 'pool' &&
                          overTarget.pool === pool,
                      }}
                      returnSelected={
                        canPlan && selected !== null && selectedFrom !== null ? (
                          <ReturnPickedButton
                            pool={pool}
                            name={pickedName ?? ''}
                            onReturn={() => free(selected, selectedFrom.key)}
                          />
                        ) : null
                      }
                      // «الاحتياطي · N» — N every reserve of the pool, before the search; drawn
                      // only while the tail lists somebody (P8).
                      tail={
                        listing.reserves.listed.length > 0
                          ? {
                              heading: t('atm.crew.pools.reserves', {
                                count: formatNumber(listing.reserves.total, locale),
                              }),
                              listed: listing.reserves.listed,
                            }
                          : undefined
                      }
                      flagFilters={false}
                      emptyHint={rolesHint}
                    />
                  );
                })}
              </div>

              <div className={CREW_PLAN_TABLE_SIDE}>
                <div className={PLAN_TABLE} data-crew-plan-table="true">
                  <DataTable
                    columns={columns}
                    rows={shown}
                    rowKey={(row) => row.key}
                    loading={loading}
                    error={error}
                    onRetry={onRetry}
                    empty={rows.length === 0 ? noRows : t('operations.crewPlan.noneOfType')}
                    // Every row, whatever its shift, in the colour picked on it — or plain (2026-12-08):
                    // an evening row is told by its ☾ chip and its place under its van, not a tone.
                    rowClassName={(row) => {
                      const { colour } = colourOfRow(row);
                      return colour === null ? undefined : rowTint(colour);
                    }}
                    rowProps={(row) => {
                      const marks: Record<string, string> = {
                        'data-plan-row': row.key,
                        'data-row-shift': row.shift,
                      };
                      const { colour, source } = colourOfRow(row);
                      if (colour !== null) {
                        marks['data-row-colour'] = colour;
                        marks['data-row-colour-source'] = source ?? 'row';
                      } else if (source === 'none') {
                        marks['data-row-colour-source'] = 'none';
                      }
                      if (refusal?.key === row.key)
                        marks['data-row-refused'] = refusal.box ?? 'row';
                      const half = halves.get(row.key);
                      if (half !== undefined) marks['data-van-pair'] = half;
                      return marks as HTMLAttributes<HTMLTableRowElement>;
                    }}
                    stickyHead
                    minColumnWidth={4}
                    // Every ATM table keeps its columns' widths while it is filtered (2026-11-03:
                    // «عرض الأعمدة فى الجدول بيتغير لما بعمل فلتر !! عايزك تثبته … فى كل الجداول»).
                    steadyColumns
                    filtered={filtering}
                  />
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* The slot's list — the ATM board's offer (P3): who fits the slot, by part (§10.10). */}
      {picker !== null && (
        <CrewSlotPicker
          key={`${picker.key}|${picker.slot}`}
          target={picker}
          slotName={slotWord(picker.slot)}
          rowName={(() => {
            const row = rows.find((candidate) => candidate.key === picker.key);
            return row === undefined ? '—' : rowLabel(row);
          })()}
          anchor={pickerAnchor}
          trigger={pickerTrigger}
          sheet={false}
          members={crew}
          rows={rows}
          ready={rosterReady}
          seatLabel={(employeeId) => placedAt(employeeId)?.long ?? null}
          onPick={pickInto}
          onClose={closePicker}
          offer={{
            list: (search) => atmSlotPickList(crew, rows, picker, search, roleOf),
            roles: atmSlotRoles(picker.slot),
            // §21 (RT-12): «ثم الاحتياطي» — never said of nobody.
            extraLast:
              picker.slot === 'captain' && crew.some((member) => isReserve(member.employeeId)),
          }}
        />
      )}

      {/* A row's «بدون سيارة» list — the branch's ATM vans whose slot for the row's shift is free. */}
      {vanless !== null && vanPicker !== null && (
        <CrewVehiclePicker
          key={vanPicker}
          rowKey={vanPicker}
          rowName={nameOfRow(vanPicker)}
          anchor={vanAnchor}
          trigger={vanTrigger}
          sheet={false}
          choices={atmVanChoices(rows, serverRows, vanless.freeVans, vanPicker, workshopIds)}
          words={{
            title: t('atm.crew.vehicles.title'),
            subtitle: t('atm.crew.vehicles.subtitle'),
            none: t('atm.crew.vehicles.none'),
            search: t('atm.crew.vehicles.search'),
          }}
          unidentified={unidentifiedVehicles}
          onPick={(choice) => {
            const row = rows.find((candidate) => candidate.key === vanPicker);
            closeVanPicker(false);
            if (row !== undefined) giveVan(row, choice);
          }}
          onClose={closeVanPicker}
        />
      )}
    </PageContainer>
  );
  // The windows stand outside both views: a screen turned past the table's width keeps what is
  // chosen in them.
  return (
    <CrewPlanExtraRoleProvider value={extraRole}>
      {view}
      {windows}
    </CrewPlanExtraRoleProvider>
  );
};
