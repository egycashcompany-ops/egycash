// What `AtmCrewPlanBody` hands the phone and tablet view (docs/12-planning/atm-crew-board.md §23): its
// draft as drawn, its words, and its acts. The view keeps no plan of its own — which sheet is open and
// what is typed in it are the only things it holds — so turning a tablet past the table's width keeps
// the draft and its undo steps.
import { type ReactNode } from 'react';
import {
  type AtmCrewRole,
  type AtmStandingOrdinal,
  type AtmCrewSectorDto,
  type AtmCrewShift,
  type Locale,
  type OperationsCrewMemberDto,
  type OperationsShiftTypeDto,
} from '@ecms/contracts';
import { type PickOption } from '../../../operations/lib/crew-picker';
import {
  type CrewRowColourSetting,
  type CrewSlot,
  type PlanPool,
  type ShiftTypeFilter,
  type shiftTypeStrip,
} from '../../../operations/lib/crew-plan';
import { type QuickPick } from '../../../operations/lib/crew-swap';
import { type VehicleChoice } from '../../../operations/lib/crew-vehicles';
import { type PaletteColour } from '../../../operations/lib/type-colours';
import {
  type AtmAddedShift,
  type AtmPlanRow,
  type AtmPoolListing,
  type AtmRefusalBox,
  type AtmRowPatch,
} from '../../lib/atm-crew-plan';

/** Who sits in a slot, as the card says it. */
export interface TouchSeat {
  employeeId: string;
  name: string;
  role: AtmCrewRole;
  /** What the table says by a ring and a badge, in words: away that day, a role that does not fit, no longer of the crew. */
  marks: readonly string[];
  /** The last save named him on this row. */
  refused: boolean;
}

export interface AtmCrewTouchModel {
  locale: Locale;
  canPlan: boolean;
  /** The branch shown — the other page opens on it too. */
  branchId: string | null;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  /** The people have been answered: until then nobody is counted, or said to be missing. */
  ready: boolean;
  /** The words when the board has no row at all. */
  noRows: string;

  // ── The rows ──────────────────────────────────────────────────────────────────────────────────
  /** Every row, in the drawn order; `shown` — those the search and the type leave. */
  rows: readonly AtmPlanRow[];
  shown: readonly AtmPlanRow[];
  /** «249», «249 — مسائي», «بدون سيارة (1)». */
  labelOf: (row: AtmPlanRow) => string;
  /** The row's van: its code or plate, or «بدون سيارة (1)». */
  vanOf: (row: AtmPlanRow) => string;
  /** The van's own marks are on its main row's card, not again on its evening row's under it. */
  underItsVan: (row: AtmPlanRow) => boolean;
  /** The van is in the workshop today — said on the standing page (SC-20); the board counts them above. */
  inWorkshop: (row: AtmPlanRow) => boolean;
  colourOf: (row: AtmPlanRow) => PaletteColour | null;
  seatOf: (row: AtmPlanRow, slot: CrewSlot) => TouchSeat | null;
  /** The row's direction is none its sector offers, and why (`keptDirection`); never on a record. */
  keptOf: (row: AtmPlanRow) => 'stopped' | 'notALine' | null;
  /** Its direction is a line to choose — its sector has lines, or it has no sector yet. */
  takesLine: (row: AtmPlanRow) => boolean;
  /** What the last save said of this row, and the box it is about. */
  refusalOf: (row: AtmPlanRow) => { text: string; box: AtmRefusalBox | null } | null;
  /** The van the last save refused may be taken off the row again. */
  mayRelease: (row: AtmPlanRow) => boolean;

  // ── The lists ─────────────────────────────────────────────────────────────────────────────────
  sectors: readonly AtmCrewSectorDto[];
  directions: readonly string[];
  shiftTypes: readonly OperationsShiftTypeDto[];
  /** The person picks for a slot, whoever sits there left out (`atmSlotPickList`). */
  picksFor: (key: string, slot: CrewSlot, search: string) => readonly PickOption[];
  poolOf: (pool: PlanPool, search: string) => AtmPoolListing;
  roleOf: (employeeId: string) => AtmCrewRole;
  memberOf: (employeeId: string) => OperationsCrewMemberDto;
  /** Where somebody sits: the van, or — `long` — the van and the slot. */
  placedAt: (employeeId: string) => { short: string; long: string } | null;
  /** Nobody of the branch has a role yet: said in the lists, with the way to set it. */
  rolesHint: ReactNode;

  // ── The search and the types ──────────────────────────────────────────────────────────────────
  search: string;
  onSearch: (text: string) => void;
  strip: ReturnType<typeof shiftTypeStrip>;
  typeFilter: ShiftTypeFilter;
  onTypeFilter: (filter: ShiftTypeFilter) => void;
  filtering: boolean;
  clearFilters: () => void;

  // ── The hand ──────────────────────────────────────────────────────────────────────────────────
  /** Somebody chosen in the pools, waiting for his place. */
  picked: { employeeId: string; name: string } | null;
  onPick: (employeeId: string) => void;
  onCancelPick: () => void;
  /** Would he take this slot — empty, or in place of whoever sits there? */
  fits: (row: AtmPlanRow, slot: CrewSlot) => boolean;

  // ── The acts ──────────────────────────────────────────────────────────────────────────────────
  /** Into the slot, in place of whoever sits there: one operation. */
  seat: (key: string, slot: CrewSlot, employeeId: string) => void;
  unseat: (key: string, employeeId: string) => void;
  patch: (key: string, fields: AtmRowPatch) => void;
  /** A time is settled: the next change of it is another step of «تراجع». */
  settleTime: () => void;
  recolour: (key: string, colour: CrewRowColourSetting | null) => void;
  /** The shifts the row may take; none — it is not switched. */
  shiftsOf: (row: AtmPlanRow) => readonly { shift: AtmCrewShift; held: boolean }[];
  changeShift: (row: AtmPlanRow, shift: AtmCrewShift) => void;
  /** The shift «+» adds to the row; null — none. */
  addable: (row: AtmPlanRow) => AtmAddedShift | null;
  addOther: (row: AtmPlanRow) => void;
  binOf: (row: AtmPlanRow) => { label: string; disabled: boolean };
  discard: (row: AtmPlanRow) => void;
  release: (row: AtmPlanRow) => void;
  vansFor: (key: string) => readonly VehicleChoice[];
  /** Vans nothing names, left out of that list. */
  unidentifiedVehicles: number;
  giveVan: (row: AtmPlanRow, choice: VehicleChoice) => void;
  /** Everything, or the crew alone, of two rows exchanged at once. */
  swap: (aKey: string, bKey: string, what: Exclude<QuickPick, 'none'>) => void;
  /** The window that swaps or moves chosen parts. */
  openSwapWindow: (key: string) => void;
  /** «إضافة صف بدون سيارة» — null on a page without van-less rows. */
  addRow: (() => void) | null;
  /** «تحميل الطاقم الثابت» (§24.2), the first or the second (§26); null where there is none. */
  loadStanding: ((ordinal: AtmStandingOrdinal) => void) | null;
  loadingStanding: boolean;
  exportExcel: () => void;

  // ── The bar ───────────────────────────────────────────────────────────────────────────────────
  /** What «تراجع» takes back, or null. */
  undoWords: string | null;
  undo: () => void;
  canSave: boolean;
  saving: boolean;
  /** How many changes «حفظ» writes; 0 on a day kept as shown. */
  pending: number;
  save: () => void;
}

/** The sheet open over the cards. */
export type TouchSheet =
  | { kind: 'seat'; key: string; slot: CrewSlot }
  | { kind: 'line' | 'time' | 'type' | 'menu' | 'shift' | 'colour' | 'swap' | 'van'; key: string }
  | { kind: 'people' };
