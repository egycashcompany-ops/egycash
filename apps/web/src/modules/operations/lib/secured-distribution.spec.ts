// «توزيع المحصنات» / «تسليم المحصنات» (Round 12) — the screens' rules, pure. The owner: «وهشد المحصنة
// احطها على العربيه او المحصنة اللى نفس الاتجاه بتاع العربيه تتحط تلقائى ولما يحفظ … بس لما يدوس تسليم
// المحصنات هتتسلم ساعتها وخلاص مش هتبقى ف الخزنة».
import { describe, expect, it, vi } from 'vitest';
import { withLatinFigures } from '../../../shared/lib/format';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import {
  operationsDirectionAreas,
  operationsDirectionMatchesArea,
  operationsDirectionVanIds,
  type OperationsDayBoardPersonDto,
  type OperationsSecuredDistributionRowDto,
} from '@ecms/contracts';
import {
  EMPTY_DRAFT,
  UNPLACED,
  captainOn,
  distributionChanges,
  distributionColumns,
  distributionDayChange,
  distributionSaveBody,
  distributionUndoKey,
  handoverBlock,
  handoverRequest,
  handoverShipments,
  handoverWhen,
  isProposed,
  isRecordDay,
  isRecordScreen,
  isStartedLeg,
  landingCaptain,
  mayUndo,
  loadFigures,
  loadPackages,
  packagingRead,
  vanPackages,
  moveToVan,
  nextCaptain,
  notYetInVault,
  openingDistributionHistory,
  personName,
  placeShipment,
  placementOf,
  proposeByDirection,
  readDistributionDay,
  recordHandoverState,
  recordHandovers,
  recordPackaging,
  refusedShipmentId,
  reschedulesOnSave,
  sameDistributionDraft,
  samePlacement,
  savedPlacement,
  shownCaptain,
  takesShipments,
  unsavedOnRecord,
  vanHandoverRecord,
  withoutShipment,
  type DistributionDraft,
  type DistributionRowFacts,
  type UndoKeyPress,
} from './secured-distribution';
import { lastStep, record, undo } from './crew-undo';

const TODAY = '2026-11-12';

const person = (
  employeeId: string,
  fullNameAr: string | null = employeeId,
): OperationsDayBoardPersonDto => ({
  employeeId,
  code: null,
  fullNameAr,
});

/** A van of the day — the crew row's facts the rules read. */
const van = (id: string, captains: string[], direction: string | null = null) => ({
  crewAssignmentId: id,
  vehicleCode: id.replace('van-', ''),
  captains: captains.map((captain) => person(captain)),
  direction,
});

const V1 = van('van-101', ['c1'], 'المعادي - حلوان');
const V2 = van('van-104', ['c2', 'c3'], 'مدينة نصر');
const V3 = van('van-112', ['c4'], 'الجيزة');
const V4 = van('van-125', ['c6'], '6 أكتوبر – الجيزة');
const EMPTY_VAN = van('van-130', [], 'المعادي');
const VANS = [V1, V2, V3, V4, EMPTY_VAN];

/** A distribution row — only the facts the rules read; `over` sets the rest. */
const row = (id: string, over: Partial<DistributionRowFacts> = {}): DistributionRowFacts => ({
  id,
  status: 'inVault',
  overdue: false,
  delivery: null,
  deliveryLegVersion: null,
  placedCrewAssignmentId: null,
  directionCrewAssignmentIds: [],
  ...over,
});

/** A row on a van of the day — its leg on that van, with that captain, at that version. */
const placed = (
  id: string,
  vanId: string,
  captain: string,
  version: number,
  over: Partial<DistributionRowFacts> = {},
): DistributionRowFacts =>
  row(id, {
    placedCrewAssignmentId: vanId,
    delivery: {
      crewAssignmentId: vanId,
      captainEmployeeId: captain,
      vehicleId: 'v',
      executionStatus: 'pending',
    },
    deliveryLegVersion: version,
    ...over,
  });

// REWRITTEN in Round 33 — «انا عاوزك تفتحلى الايام اللى فاتت فى تسليم المحصنات ك روية فقط زى ما
// عملنا فى شاشة توزيع المحصنات». The vault's screen had its own reader, `readDistributionDate(raw,
// today)`, which turned a day before today into today; it is gone, and the vault's screen reads its
// day as «توزيع المحصنات» does (`readDistributionDay`). Its three cases, rewritten to the new rule:
//   · «reads a real day from today on, else today (the server’s default)» → «reads ANY real day —
//     from today on as before — else today (the server’s default)»;
//   · «never a past day on the vault’s screen — a past day’s vans have left» (Round 30's rewrite of
//     «never a past day — the server refuses one») → «a past day on the vault’s screen too — as its
//     record, view only (Round 33)»;
//   · «never a malformed one — an empty or broken `date=` is a 400» — the same rule, on the shared
//     reader.
describe('the day «تسليم المحصنات» opens on', () => {
  it('reads ANY real day — from today on as before — else today (the server’s default)', () => {
    expect(readDistributionDay(null)).toBeNull();
    expect(readDistributionDay('')).toBeNull();
    expect(readDistributionDay('2026-11-12')).toBe('2026-11-12');
    expect(readDistributionDay('2026-11-20')).toBe('2026-11-20');
  });

  it('a past day on the vault’s screen too — as its record, view only (Round 33)', () => {
    expect(readDistributionDay('2026-11-11')).toBe('2026-11-11');
    expect(readDistributionDay('2025-12-31')).toBe('2025-12-31');
    // …which the screen draws as its record — the distribution's own rule.
    expect(isRecordScreen('2026-11-11', TODAY, null)).toBe(true);
    expect(isRecordScreen(TODAY, TODAY, null)).toBe(false);
  });

  it('never a malformed one — an empty or broken `date=` is a 400', () => {
    expect(readDistributionDay('2026-13-01')).toBeNull();
    expect(readDistributionDay('2026-02-30')).toBeNull();
    expect(readDistributionDay('tomorrow')).toBeNull();
  });
});

// Round 33 — what a past day's record on «تسليم المحصنات» says of each van and each محصنة.
describe('«تسليم المحصنات» on a past day — what was handed over, when and by whom (Round 33)', () => {
  const DAY = '2026-11-11';
  const HANDOVERS = recordHandovers([
    { shipmentId: 'out-1', handedOverAt: '2026-11-11T08:15:00.000Z', handedOverByName: 'سامح' },
    { shipmentId: 'out-2', handedOverAt: '2026-11-11T09:40:00.000Z', handedOverByName: 'هالة' },
    { shipmentId: 'out-3', handedOverAt: '2026-11-11T07:05:00.000Z', handedOverByName: 'سامح' },
    { shipmentId: 'done', handedOverAt: '2026-11-11T07:30:00.000Z', handedOverByName: null },
  ]);

  it('reads the record’s handovers from the read — none carried on today, a later day, or without the vault’s grant', () => {
    expect(recordHandovers(null)).toBeNull();
    expect(recordHandovers(undefined)).toBeNull();
    expect(recordHandovers([])?.size).toBe(0);
    expect(HANDOVERS?.get('out-1')).toEqual({ at: '2026-11-11T08:15:00.000Z', byName: 'سامح' });
    expect(HANDOVERS?.get('done')).toEqual({ at: '2026-11-11T07:30:00.000Z', byName: null });
    expect(HANDOVERS?.has('kept')).toBe(false);
  });

  it('says what became of each محصنة by its status now — left the vault, stayed in it, never received', () => {
    expect(recordHandoverState({ status: 'dispatched' })).toBe('handedOver');
    expect(recordHandoverState({ status: 'completed' })).toBe('handedOver');
    expect(recordHandoverState({ status: 'inVault' })).toBe('keptInVault');
    expect(recordHandoverState({ status: 'draft' })).toBe('notReceived');
  });

  it('reads a van back: how many left and how many not, the last release, who pressed «تسليم» — each once, in order', () => {
    const load = [
      row('out-1', { status: 'dispatched' }),
      row('out-2', { status: 'dispatched' }),
      row('out-3', { status: 'dispatched' }),
      row('done', { status: 'completed' }),
      row('kept', { status: 'inVault' }),
      row('draft', { status: 'draft' }),
    ];
    expect(vanHandoverRecord(load, HANDOVERS)).toEqual({
      handedOver: 4,
      notHandedOver: 2,
      at: '2026-11-11T09:40:00.000Z',
      // 07:05 سامح, 07:30 (unnamed), 08:15 سامح, 09:40 هالة.
      names: ['سامح', 'هالة'],
    });
    // A van nothing left: no time, nobody.
    expect(vanHandoverRecord([row('kept', { status: 'inVault' })], HANDOVERS)).toEqual({
      handedOver: 0,
      notHandedOver: 1,
      at: null,
      names: [],
    });
    // A read that names no handover (a reader without the vault's grant): counted by status alone.
    expect(vanHandoverRecord(load, null)).toEqual({
      handedOver: 4,
      notHandedOver: 2,
      at: null,
      names: [],
    });
    expect(vanHandoverRecord([], HANDOVERS)).toEqual({
      handedOver: 0,
      notHandedOver: 0,
      at: null,
      names: [],
    });
  });

  it('says when on the Cairo clock — the time alone on the record’s own day, the day too on another', () => {
    // 08:15 UTC is 10:15 in Cairo (UTC+2 in November).
    expect(handoverWhen('2026-11-11T08:15:00.000Z', DAY)).toBe('\u206610:15\u2069');
    // 23:30 UTC on the 10th is 01:30 on the 11th in Cairo — the record's day.
    expect(handoverWhen('2026-11-10T23:30:00.000Z', DAY)).toBe('\u206601:30\u2069');
    // Another Cairo day says its day.
    expect(handoverWhen('2026-11-12T08:15:00.000Z', DAY)).toBe('\u20662026-11-12 10:15\u2069');
    // «الأرقام»: in the reader's digits — and Latin on the van's paper, built inside the wrap.
    expect(withReaderDigits('arab', () => handoverWhen('2026-11-12T08:15:00.000Z', DAY))).toBe(
      '\u2066٢٠٢٦-١١-١٢ ١٠:١٥\u2069',
    );
    expect(
      withReaderDigits('arab', () =>
        withLatinFigures(() => handoverWhen('2026-11-12T08:15:00.000Z', DAY)),
      ),
    ).toBe('\u20662026-11-12 10:15\u2069');
  });
});

// Round 30 — «عاوز هنا يقدر يجيب اليوم اللى قبله ك رؤيى بس ميقدرش يعدل عليه او يعمل حاجه ك سجل يعنى».
describe('the day «توزيع المحصنات» opens on — a past one as its record (Round 30)', () => {
  it('reads ANY real day — a past one too — else today (the server’s default)', () => {
    expect(readDistributionDay(null)).toBeNull();
    expect(readDistributionDay('')).toBeNull();
    expect(readDistributionDay('2026-11-12')).toBe('2026-11-12');
    expect(readDistributionDay('2026-11-20')).toBe('2026-11-20');
    expect(readDistributionDay('2026-11-11')).toBe('2026-11-11');
    expect(readDistributionDay('2025-12-31')).toBe('2025-12-31');
  });

  it('never a malformed one — an empty or broken `date=` is a 400', () => {
    expect(readDistributionDay('2026-13-01')).toBeNull();
    expect(readDistributionDay('2026-02-30')).toBeNull();
    expect(readDistributionDay('yesterday')).toBeNull();
  });

  it('is a record exactly when the day is before today — today and every day after it are not', () => {
    expect(isRecordDay('2026-11-11', TODAY)).toBe(true);
    expect(isRecordDay('2025-12-31', TODAY)).toBe(true);
    expect(isRecordDay(TODAY, TODAY)).toBe(false);
    expect(isRecordDay('2026-11-13', TODAY)).toBe(false);
  });

  it('judges by EVERY today given — the read’s and the live one: midnight turns yesterday’s read into a record', () => {
    // Read on the 11th as today; the live Cairo day is the 12th now.
    expect(isRecordDay('2026-11-11', '2026-11-12', '2026-11-11')).toBe(true);
    // A clock behind the server's: the server's today still makes it one.
    expect(isRecordDay('2026-11-11', '2026-11-11', '2026-11-12')).toBe(true);
    expect(isRecordDay('2026-11-12', '2026-11-12', '2026-11-12')).toBe(false);
    // No day to judge by judges nothing.
    expect(isRecordDay('2026-11-11')).toBe(false);
    expect(isRecordDay('2026-11-11', '')).toBe(false);
  });

  // R30 critic — the client's clock overrode the server's `past: false`: a PC a day (or a few
  // minutes before midnight) ahead drew today's screen as a record and the desk could not
  // distribute. Once the read is in, the server decides; the screen adds only midnight passing.
  describe('R30 critic — the SERVER says whether the screen is a record (`isRecordScreen`)', () => {
    const read = (today: string, readOn: string, past = false) => ({ today, past, readOn });

    it('takes the server’s `past: false` over a PC clock that runs ahead — today stays today', () => {
      // The server's today is the 12th; this PC already says the 13th, at the read and now (a day
      // ahead, or a few minutes ahead just before midnight — the same two days on its clock).
      expect(isRecordScreen('2026-11-12', '2026-11-13', read('2026-11-12', '2026-11-13'))).toBe(
        false,
      );
      // The old rule (every today given) called it a record — the defect.
      expect(isRecordDay('2026-11-12', '2026-11-13', '2026-11-12')).toBe(true);
    });

    it('takes the server’s `past: true` over a PC clock that runs behind', () => {
      expect(
        isRecordScreen('2026-11-11', '2026-11-10', read('2026-11-12', '2026-11-10', true)),
      ).toBe(true);
    });

    it('turns the read of today into its record when midnight passes on the open screen — not a day to come', () => {
      // Read on the 12th (server and PC agree); the PC's day is the 13th now.
      expect(isRecordScreen('2026-11-12', '2026-11-13', read('2026-11-12', '2026-11-12'))).toBe(
        true,
      );
      // A read of the 13th made on the 12th is the new today — still distributable.
      expect(isRecordScreen('2026-11-13', '2026-11-13', read('2026-11-12', '2026-11-12'))).toBe(
        false,
      );
      expect(isRecordScreen('2026-11-14', '2026-11-13', read('2026-11-12', '2026-11-12'))).toBe(
        false,
      );
      // A PC a day ahead still sees ONE midnight pass: the server's 12th has turned too.
      expect(isRecordScreen('2026-11-12', '2026-11-14', read('2026-11-12', '2026-11-13'))).toBe(
        true,
      );
      // Two midnights: the 13th, read on the 12th, has passed as well.
      expect(isRecordScreen('2026-11-13', '2026-11-14', read('2026-11-12', '2026-11-12'))).toBe(
        true,
      );
    });

    it('before the read is in: the URL’s day against the live Cairo day', () => {
      expect(isRecordScreen('2026-11-11', '2026-11-12', null)).toBe(true);
      expect(isRecordScreen('2026-11-12', '2026-11-12', null)).toBe(false);
      expect(isRecordScreen('2026-11-20', '2026-11-12', null)).toBe(false);
    });

    it('judges nothing it cannot read — a malformed day is no midnight passed', () => {
      expect(isRecordScreen('2026-11-12', '2026-11-13', read('2026-11-12', ''))).toBe(false);
      expect(isRecordScreen('2026-11-12', '', read('2026-11-12', '2026-11-12'))).toBe(false);
    });
  });

  // R30 critic — the screen opened with no `?date=` and left past midnight is yesterday's record
  // under the URL of "today": picking today in «يوم التسليم» changed neither the URL nor the read's
  // key, so nothing was read and the record stayed.
  it('R30 critic — asks the read again when the day picked leaves the URL as it is', () => {
    expect(distributionDayChange(null, TODAY, TODAY)).toEqual({ date: null, reread: true });
    expect(distributionDayChange(null, '', TODAY)).toEqual({ date: null, reread: true });
    // A day by name, or back to today from one: the URL moves, the key with it.
    expect(distributionDayChange(null, '2026-11-11', TODAY)).toEqual({
      date: '2026-11-11',
      reread: false,
    });
    expect(distributionDayChange('2026-11-11', TODAY, TODAY)).toEqual({
      date: null,
      reread: false,
    });
    expect(distributionDayChange('2026-11-11', '', TODAY)).toEqual({ date: null, reread: false });
    expect(distributionDayChange('2026-11-11', '2026-11-20', TODAY)).toEqual({
      date: '2026-11-20',
      reread: false,
    });
  });

  // R30 critic — moves left unsaved when midnight passed vanished without a word.
  it('R30 critic — counts the work a record no longer draws — none on a day that can be distributed', () => {
    const rows = [row('s-1'), placed('s-2', V1.crewAssignmentId, 'c1', 0), row('s-3')];
    const draft = moveToVan(
      moveToVan(EMPTY_DRAFT, rows[0] as DistributionRowFacts, V1),
      rows[1] as DistributionRowFacts,
      V2,
    );
    expect(distributionChanges(rows, draft)).toHaveLength(2);
    expect(unsavedOnRecord(true, rows, draft)).toBe(2);
    expect(unsavedOnRecord(false, rows, draft)).toBe(0);
    expect(unsavedOnRecord(true, rows, EMPTY_DRAFT)).toBe(0);
  });

  // R30 critic — the record's keyboard rule was pinned only by matching the page's source text.
  // The handler the page registers is this one; driven here with key presses.
  describe('R30 critic — Ctrl+Z (⌘Z) on a record changes nothing (`distributionUndoKey`)', () => {
    const press = (over: Partial<UndoKeyPress> = {}) => {
      const preventDefault = vi.fn();
      const event = {
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        code: 'KeyZ',
        key: 'z',
        target: null,
        ...over,
        preventDefault,
      } as UndoKeyPress;
      return { event, preventDefault };
    };
    const handler = (allowed: boolean, inTextBox = false) => {
      const undo = vi.fn();
      return {
        undo,
        onKey: distributionUndoKey({ allowed: () => allowed, undo, inTextBox: () => inTextBox }),
      };
    };

    it('on a record: the key is the screen’s and is swallowed — no step taken back', () => {
      // `mayUndo` is false on a record whatever the history holds.
      expect(mayUndo(false, { what: { kind: 'move' } })).toBe(false);
      const { undo, onKey } = handler(mayUndo(false, { what: { kind: 'move' } }));
      for (const over of [{}, { ctrlKey: false, metaKey: true }, { key: 'Z' }, { key: 'ئ' }]) {
        const { event, preventDefault } = press(over);
        onKey(event);
        expect(preventDefault).toHaveBeenCalledTimes(1);
      }
      expect(undo).not.toHaveBeenCalled();
    });

    it('on a day that can be distributed, with a step: takes it back, once a press', () => {
      expect(mayUndo(true, { what: { kind: 'move' } })).toBe(true);
      const { undo, onKey } = handler(true);
      onKey(press().event);
      onKey(press({ ctrlKey: false, metaKey: true }).event);
      expect(undo).toHaveBeenCalledTimes(2);
      // Nothing to take back: swallowed, nothing done.
      expect(mayUndo(true, null)).toBe(false);
      const none = handler(mayUndo(true, null));
      none.onKey(press().event);
      expect(none.undo).not.toHaveBeenCalled();
    });

    it('leaves the browser its own keys — a text box’s undo, Shift or Alt, any other key', () => {
      const { undo, onKey } = handler(true, true);
      const inBox = press();
      onKey(inBox.event);
      expect(inBox.preventDefault).not.toHaveBeenCalled();
      const open = handler(true);
      for (const over of [
        { shiftKey: true },
        { altKey: true },
        { ctrlKey: false },
        { code: 'KeyY', key: 'y' },
      ]) {
        const { event, preventDefault } = press(over);
        open.onKey(event);
        expect(preventDefault, JSON.stringify(over)).not.toHaveBeenCalled();
      }
      expect(undo).not.toHaveBeenCalled();
      expect(open.undo).not.toHaveBeenCalled();
    });
  });

  it('reads a record’s packages from the read itself — none carried, the vault’s holdings as before', () => {
    expect(recordPackaging(null)).toBeNull();
    expect(recordPackaging(undefined)).toBeNull();
    const counted = recordPackaging([
      { shipmentId: 'a', bags: 2, cartons: 0, boxes: 1 },
      { shipmentId: 'b', bags: 0, cartons: 3, boxes: 0 },
    ]);
    expect(counted?.get('a')).toEqual({ bags: 2, cartons: 0, boxes: 1 });
    expect(counted?.get('c')).toBeUndefined();
    expect(loadPackages([row('a'), row('b'), row('c')], (id) => counted?.get(id))).toEqual({
      bags: 2,
      cartons: 3,
      boxes: 1,
    });
    expect(recordPackaging([])?.size).toBe(0);
  });

  it('opens no proposal for a reader who may not save — the record’s case (`canEdit` off)', () => {
    const rows = [row('a', { directionCrewAssignmentIds: [V1.crewAssignmentId] })];
    expect(openingDistributionHistory(rows, [V1], true).now.size).toBe(1);
    const none = openingDistributionHistory(rows, [V1], false);
    expect(none.now.size).toBe(0);
    expect(none.past).toEqual([]);
  });
});

describe('where a shipment stands', () => {
  it('is on the van of THIS day the read names, with its leg’s captain', () => {
    expect(savedPlacement(placed('s', 'van-101', 'c1', 0))).toEqual({
      crewAssignmentId: 'van-101',
      captainEmployeeId: 'c1',
    });
  });

  it('is unplaced when its leg rides another day’s van (an overdue one), or it has none', () => {
    const overdue = row('s', {
      overdue: true,
      delivery: {
        crewAssignmentId: 'van-yesterday',
        captainEmployeeId: 'c1',
        vehicleId: 'v',
        executionStatus: 'pending',
      },
      deliveryLegVersion: 3,
    });
    expect(savedPlacement(overdue)).toEqual(UNPLACED);
    expect(savedPlacement(row('s'))).toEqual(UNPLACED);
  });

  it('compares places by van and — on a van — by captain', () => {
    expect(samePlacement(UNPLACED, { crewAssignmentId: null, captainEmployeeId: 'x' })).toBe(true);
    expect(
      samePlacement(
        { crewAssignmentId: 'a', captainEmployeeId: 'c1' },
        { crewAssignmentId: 'a', captainEmployeeId: 'c1' },
      ),
    ).toBe(true);
    expect(
      samePlacement(
        { crewAssignmentId: 'a', captainEmployeeId: 'c1' },
        { crewAssignmentId: 'a', captainEmployeeId: 'c2' },
      ),
    ).toBe(false);
    expect(samePlacement({ crewAssignmentId: 'a', captainEmployeeId: 'c1' }, UNPLACED)).toBe(false);
  });

  it('holds a leg the captain has started — anything past `pending`', () => {
    const started = placed('s', 'van-101', 'c1', 2);
    expect(isStartedLeg(started)).toBe(false);
    for (const executionStatus of [
      'active',
      'pickedUp',
      'delivered',
      'completed',
      'cancelled',
    ] as const) {
      expect(isStartedLeg({ delivery: { ...started.delivery!, executionStatus } })).toBe(true);
    }
    expect(isStartedLeg(row('s'))).toBe(false);
  });

  it('a van takes shipments only with a captain', () => {
    expect(takesShipments(V1)).toBe(true);
    expect(takesShipments(EMPTY_VAN)).toBe(false);
  });
});

describe('moving a shipment (the drag, «نقل إلى…», «إزالة»)', () => {
  it('puts it on a van with the van’s FIRST captain, at the leg version the person sees', () => {
    const s = row('s', { deliveryLegVersion: null });
    const draft = moveToVan(EMPTY_DRAFT, s, V2);
    expect(draft.get('s')).toEqual({
      crewAssignmentId: 'van-104',
      captainEmployeeId: 'c2',
      version: null,
      proposed: false,
    });
    expect(placementOf(s, draft)).toEqual({ crewAssignmentId: 'van-104', captainEmployeeId: 'c2' });
  });

  it('keeps the captain it already has when dropped again on its own van', () => {
    const s = placed('s', 'van-104', 'c3', 4);
    expect(landingCaptain(V2, savedPlacement(s))).toBe('c3');
    expect(moveToVan(EMPTY_DRAFT, s, V2).size).toBe(0);
  });

  it('dragged away and back to its two-captain van, it keeps the SECOND captain it was saved with', () => {
    // Saved on van-104 with its second captain: away to another van, then back — no change.
    const s = placed('s', 'van-104', 'c3', 4);
    const away = moveToVan(EMPTY_DRAFT, s, V3);
    expect(placementOf(s, away).crewAssignmentId).toBe('van-112');
    const back = moveToVan(away, s, V2);
    expect(back.size).toBe(0);
    expect(placementOf(s, back)).toEqual({ crewAssignmentId: 'van-104', captainEmployeeId: 'c3' });
    expect(distributionChanges([s], back)).toEqual([]);
    // Taken off, then put back by the menu: the same.
    const off = placeShipment(EMPTY_DRAFT, s, UNPLACED);
    expect(moveToVan(off, s, V2).size).toBe(0);
  });

  it('takes the first captain of a NEW van even when its own captain is not on it', () => {
    const s = placed('s', 'van-101', 'c1', 1);
    expect(landingCaptain(V2, savedPlacement(s))).toBe('c2');
  });

  it('refuses a van with no captain — nothing changes', () => {
    const s = row('s');
    expect(landingCaptain(EMPTY_VAN, UNPLACED)).toBeNull();
    expect(moveToVan(EMPTY_DRAFT, s, EMPTY_VAN)).toBe(EMPTY_DRAFT);
  });

  it('dragged back where the read has it, it leaves the draft — nothing to save', () => {
    const s = placed('s', 'van-101', 'c1', 1);
    const away = moveToVan(EMPTY_DRAFT, s, V3);
    expect(away.size).toBe(1);
    expect(moveToVan(away, s, V1).size).toBe(0);
    const off = placeShipment(EMPTY_DRAFT, s, UNPLACED);
    expect(off.get('s')).toEqual({ ...UNPLACED, version: 1, proposed: false });
    expect(
      placeShipment(off, s, { crewAssignmentId: 'van-101', captainEmployeeId: 'c1' }).size,
    ).toBe(0);
  });

  it('a van without its captain (or a captain without a van) is no place: taken as «off»', () => {
    const s = placed('s', 'van-101', 'c1', 1);
    expect(
      placeShipment(EMPTY_DRAFT, s, { crewAssignmentId: 'van-104', captainEmployeeId: null }).get(
        's',
      ),
    ).toEqual({ ...UNPLACED, version: 1, proposed: false });
  });

  it('never moves a started leg', () => {
    const s = placed('s', 'van-101', 'c1', 1, {
      delivery: {
        crewAssignmentId: 'van-101',
        captainEmployeeId: 'c1',
        vehicleId: 'v',
        executionStatus: 'active',
      },
    });
    expect(moveToVan(EMPTY_DRAFT, s, V3)).toBe(EMPTY_DRAFT);
    expect(placeShipment(EMPTY_DRAFT, s, UNPLACED)).toBe(EMPTY_DRAFT);
  });

  it('a move by hand is not a proposal any more', () => {
    const s = row('s', { directionCrewAssignmentIds: ['van-112'] });
    const proposed = proposeByDirection([s], VANS, EMPTY_DRAFT);
    expect(isProposed(s, proposed)).toBe(true);
    expect(isProposed(s, moveToVan(proposed, s, V1))).toBe(false);
  });

  it('switches the captain of a two-captain van in turn — and a one-captain van has none to switch to', () => {
    expect(nextCaptain(V2, 'c2')?.employeeId).toBe('c3');
    expect(nextCaptain(V2, 'c3')?.employeeId).toBe('c2');
    expect(nextCaptain(V2, null)?.employeeId).toBe('c2');
    expect(nextCaptain(V1, 'c1')).toBeNull();
    expect(nextCaptain(EMPTY_VAN, null)).toBeNull();
  });

  it('names the captain a placement goes with, among the van’s', () => {
    expect(captainOn(V2, 'c3')?.employeeId).toBe('c3');
    expect(captainOn(V2, 'c9')).toBeNull();
    expect(personName(person('x', null))).toBe('…');
  });
});

describe('AUTO BY DIRECTION — «المحصنة اللى نفس الاتجاه بتاع العربيه تتحط تلقائى»', () => {
  it('proposes an unplaced shipment onto the ONE van its area points at, with its first captain', () => {
    const s = row('s', { directionCrewAssignmentIds: ['van-104'], deliveryLegVersion: null });
    const draft = proposeByDirection([s], VANS, EMPTY_DRAFT);
    expect(draft.get('s')).toEqual({
      crewAssignmentId: 'van-104',
      captainEmployeeId: 'c2',
      version: null,
      proposed: true,
    });
  });

  it('leaves it for the person when two vans match, or none', () => {
    const two = row('two', { directionCrewAssignmentIds: ['van-112', 'van-125'] });
    const none = row('none', { directionCrewAssignmentIds: [] });
    expect(proposeByDirection([two, none], VANS, EMPTY_DRAFT).size).toBe(0);
  });

  it('counts only the vans listed that take shipments (a van with no captain, or gone, is no match)', () => {
    const toEmpty = row('a', { directionCrewAssignmentIds: ['van-130', 'van-101'] });
    const gone = row('b', { directionCrewAssignmentIds: ['van-999'] });
    const draft = proposeByDirection([toEmpty, gone], VANS, EMPTY_DRAFT);
    expect(draft.get('a')?.crewAssignmentId).toBe('van-101');
    expect(draft.has('b')).toBe(false);
  });

  it('a repeated id is still one van', () => {
    const s = row('s', { directionCrewAssignmentIds: ['van-101', 'van-101'] });
    expect(proposeByDirection([s], VANS, EMPTY_DRAFT).get('s')?.crewAssignmentId).toBe('van-101');
  });

  it('never moves a shipment already on a van — by the read or by the person', () => {
    const onVan = placed('on', 'van-112', 'c4', 0, { directionCrewAssignmentIds: ['van-101'] });
    const moved = row('moved', { directionCrewAssignmentIds: ['van-101'] });
    const byHand = moveToVan(EMPTY_DRAFT, moved, V3);
    const draft = proposeByDirection([onVan, moved], VANS, byHand);
    expect(draft.has('on')).toBe(false);
    expect(draft.get('moved')).toEqual(byHand.get('moved'));
  });

  it('never a started leg', () => {
    const s = row('s', {
      directionCrewAssignmentIds: ['van-101'],
      delivery: {
        crewAssignmentId: 'van-x',
        captainEmployeeId: 'c1',
        vehicleId: 'v',
        executionStatus: 'pickedUp',
      },
      deliveryLegVersion: 2,
    });
    expect(proposeByDirection([s], VANS, EMPTY_DRAFT).size).toBe(0);
  });

  it('proposes an OVERDUE one too, carrying its old leg’s version (the save re-dates it)', () => {
    const late = row('late', {
      overdue: true,
      directionCrewAssignmentIds: ['van-104'],
      delivery: {
        crewAssignmentId: 'van-yesterday',
        captainEmployeeId: 'c1',
        vehicleId: 'v',
        executionStatus: 'pending',
      },
      deliveryLegVersion: 3,
    });
    const draft = proposeByDirection([late], VANS, EMPTY_DRAFT);
    expect(draft.get('late')).toMatchObject({
      crewAssignmentId: 'van-104',
      version: 3,
      proposed: true,
    });
    expect(reschedulesOnSave(late, draft)).toBe(true);
    expect(reschedulesOnSave(late, EMPTY_DRAFT)).toBe(false);
  });

  it('«توزيع تلقائي» again proposes one the person took off its van', () => {
    const s = placed('s', 'van-101', 'c1', 1, { directionCrewAssignmentIds: ['van-112'] });
    const off = placeShipment(EMPTY_DRAFT, s, UNPLACED);
    expect(proposeByDirection([s], VANS, off).get('s')).toMatchObject({
      crewAssignmentId: 'van-112',
      proposed: true,
    });
  });

  it('rests on the contracts’ ONE direction rule — the server computes the ids with it', () => {
    // Split at «-» «–» «/» «،» and a standalone «و»; «وسط البلد» stays whole.
    expect(operationsDirectionAreas('المعادي - حلوان')).toEqual(['معادي', 'حلوان']);
    expect(operationsDirectionAreas('6 أكتوبر – الجيزة')).toEqual(['6 اكتوبر', 'جيزه']);
    expect(operationsDirectionAreas('المعادي و حلوان')).toEqual(['معادي', 'حلوان']);
    expect(operationsDirectionAreas('وسط البلد')).toEqual(['وسط بلد']);
    // Arabic letter variants fold; equality, never "contains".
    expect(operationsDirectionMatchesArea('المعادي - حلوان', 'معادى')).toBe(true);
    expect(operationsDirectionMatchesArea('مصر الجديدة', 'مصر')).toBe(false);
    expect(operationsDirectionMatchesArea('٦ أكتوبر', '6 اكتوبر')).toBe(true);
    expect(operationsDirectionMatchesArea(null, 'الجيزة')).toBe(false);
    // A van with no captain is never a match.
    expect(
      operationsDirectionVanIds('الجيزة', [V3, V4, { ...EMPTY_VAN, direction: 'الجيزة' }]),
    ).toEqual(['van-112', 'van-125']);
  });
});

describe('«حفظ» — every change in ONE request', () => {
  const a = row('a', { directionCrewAssignmentIds: ['van-101'] });
  const b = placed('b', 'van-104', 'c2', 5);
  const c = placed('c', 'van-112', 'c4', 0);
  const late = row('late', {
    overdue: true,
    delivery: {
      crewAssignmentId: 'van-yesterday',
      captainEmployeeId: 'c1',
      vehicleId: 'v',
      executionStatus: 'pending',
    },
    deliveryLegVersion: 3,
  });
  const rows = [late, a, b, c];

  it('sends exactly the shipments whose place differs from the read, in the read’s order', () => {
    let draft: DistributionDraft = proposeByDirection(rows, VANS, EMPTY_DRAFT); // a → 101
    draft = placeShipment(draft, b, { crewAssignmentId: 'van-104', captainEmployeeId: 'c3' }); // captain switch
    draft = placeShipment(draft, c, UNPLACED); // off its van
    draft = moveToVan(draft, late, V3);
    expect(distributionChanges(rows, draft)).toEqual([
      { shipmentId: 'late', crewAssignmentId: 'van-112', captainEmployeeId: 'c4', version: 3 },
      { shipmentId: 'a', crewAssignmentId: 'van-101', captainEmployeeId: 'c1', version: null },
      { shipmentId: 'b', crewAssignmentId: 'van-104', captainEmployeeId: 'c3', version: 5 },
      { shipmentId: 'c', crewAssignmentId: null, captainEmployeeId: null, version: 0 },
    ]);
  });

  it('the body: the day, and the changes — or nothing to send at all', () => {
    expect(distributionSaveBody(TODAY, rows, EMPTY_DRAFT)).toBeNull();
    const draft = moveToVan(EMPTY_DRAFT, a, V1);
    expect(distributionSaveBody(TODAY, rows, draft)).toEqual({
      date: TODAY,
      changes: [
        { shipmentId: 'a', crewAssignmentId: 'van-101', captainEmployeeId: 'c1', version: null },
      ],
    });
  });

  it('keeps the version the person moved it at — a colleague’s move since makes the save stale', () => {
    const draft = moveToVan(EMPTY_DRAFT, b, V3); // read at version 5
    const reread = { ...b, deliveryLegVersion: 6 }; // a colleague moved it meanwhile
    expect(distributionChanges([reread], draft)).toEqual([
      { shipmentId: 'b', crewAssignmentId: 'van-112', captainEmployeeId: 'c4', version: 5 },
    ]);
  });

  it('leaves out a shipment no longer on the screen, one whose leg has started, and one that is where it was', () => {
    let draft = moveToVan(EMPTY_DRAFT, a, V1);
    draft = moveToVan(draft, b, V3);
    const startedB = {
      ...b,
      delivery: { ...b.delivery!, executionStatus: 'active' as const },
    };
    // `a` dispatched since (no longer read), `b` started since.
    expect(distributionChanges([startedB, c], draft)).toEqual([]);
    // Re-read with `a` already on 101 (a colleague did the same): no change.
    const aOn101 = placed('a', 'van-101', 'c1', 0);
    expect(distributionChanges([aOn101], draft)).toEqual([]);
  });

  it('an unplaced shipment left unplaced is no change, even when its leg rides another day’s van', () => {
    const draft = placeShipment(EMPTY_DRAFT, late, UNPLACED);
    expect(draft.size).toBe(0);
    expect(
      distributionChanges(rows, new Map([['late', { ...UNPLACED, version: 3, proposed: false }]])),
    ).toEqual([]);
  });

  it('a refusal names its shipment; that move leaves the draft, the others stay', () => {
    const error = {
      code: 'STALE_DOCUMENT',
      details: [{ field: 'shipmentId', code: 'SHIPMENT', message: 'b' }],
    };
    expect(refusedShipmentId(error)).toBe('b');
    expect(
      refusedShipmentId({
        code: 'OPERATIONS_DISTRIBUTION_DAY_IN_PAST',
        details: [{ field: 'date', code: 'MIN_DATE', message: TODAY }],
      }),
    ).toBeNull();
    expect(refusedShipmentId(new Error('network'))).toBeNull();
    expect(refusedShipmentId(null)).toBeNull();
    const draft = moveToVan(moveToVan(EMPTY_DRAFT, a, V1), b, V3);
    const after = withoutShipment(draft, 'b');
    expect([...after.keys()]).toEqual(['a']);
    expect(withoutShipment(after, 'b')).toBe(after);
  });
});

describe('the two columns', () => {
  it('puts each shipment under its van (vans in the read’s order) or on the left', () => {
    const rows = [
      row('x'),
      placed('y', 'van-104', 'c2', 0),
      row('z'),
      placed('w', 'van-gone', 'c1', 0),
    ];
    const draft = moveToVan(EMPTY_DRAFT, rows[2]!, V1);
    const { vans, unplaced } = distributionColumns(rows, [V1, V2, EMPTY_VAN], draft);
    expect(vans.map((load) => [load.van.crewAssignmentId, load.rows.map((r) => r.id)])).toEqual([
      ['van-101', ['z']],
      ['van-104', ['y']],
      ['van-130', []],
    ]);
    // A van the read no longer lists: the shipment is shown on the left, never lost.
    expect(unplaced.map((r) => r.id)).toEqual(['x', 'w']);
  });
});

describe('«تسليم» — only what the vault holds, of that van', () => {
  const rows = [
    placed('in-1', 'van-101', 'c1', 0),
    placed('draft-1', 'van-101', 'c1', 0, { status: 'draft' }),
    placed('in-2', 'van-104', 'c2', 0),
    row('loose'),
    placed('in-3', 'van-101', 'c1', 1),
  ];

  it('sends the van’s crew row and ITS in-vault shipments, in order', () => {
    expect(handoverRequest(rows, 'van-101')).toEqual({
      crewAssignmentId: 'van-101',
      shipmentIds: ['in-1', 'in-3'],
    });
    expect(handoverShipments(rows, 'van-104').map((r) => r.id)).toEqual(['in-2']);
  });

  it('lists the van’s shipments the vault has not received — never sent', () => {
    expect(notYetInVault(rows, 'van-101').map((r) => r.id)).toEqual(['draft-1']);
    expect(handoverRequest(rows, 'van-101')!.shipmentIds).not.toContain('draft-1');
  });

  it('nothing to hand over → no request', () => {
    expect(handoverRequest(rows, 'van-112')).toBeNull();
    expect(
      handoverRequest([placed('d', 'van-112', 'c4', 0, { status: 'draft' })], 'van-112'),
    ).toBeNull();
  });
});

describe('«تسليم» — only on the day the van goes out', () => {
  const TODAY = '2026-11-12';

  it('is on today, with something in the vault to hand over', () => {
    expect(handoverBlock(TODAY, TODAY, 3)).toBeNull();
  });

  it('is off on a future day — the plan, to read and print — whatever the van carries', () => {
    expect(handoverBlock('2026-11-13', TODAY, 3)).toBe('notToday');
    expect(handoverBlock('2026-12-01', TODAY, 0)).toBe('notToday');
  });

  it('is off on yesterday’s read left open past midnight — those vans have left', () => {
    expect(handoverBlock('2026-11-11', TODAY, 2)).toBe('notToday');
  });

  it('on today, is off with nothing in the vault on the van', () => {
    expect(handoverBlock(TODAY, TODAY, 0)).toBe('nothing');
  });
});

describe('a van’s figures', () => {
  const currencies = new Map([
    ['egp', { code: 'EGP', name: 'مصري', sortOrder: 0 }],
    ['usd', { code: 'USD', name: 'دولار', sortOrder: 1 }],
    ['eur', { code: 'EUR', name: 'يورو', sortOrder: 2 }],
  ]);
  const shipment = (id: string, lines: [string, number][]) =>
    ({
      id,
      lines: lines.map(([currencyId, amount]) => ({ currencyId, amount })),
    }) as unknown as OperationsSecuredDistributionRowDto;

  it('counts, sums the pound and the dollar, and «عملات أخرى» by the boards’ rule', () => {
    const load = [
      shipment('a', [
        ['egp', 1_000_000],
        ['usd', 5_000],
      ]),
      shipment('b', [
        ['egp', 250_000],
        ['eur', 3_000],
      ]),
    ];
    expect(loadFigures(load, (id) => currencies.get(id))).toEqual({
      count: 2,
      egp: 1_250_000,
      usd: 5_000,
      othersSum: 3_000,
      packages: null,
    });
  });

  it('adds the packages the vault counted — null when it counted none', () => {
    const load = [
      shipment('a', [['egp', 1]]),
      shipment('b', [['egp', 1]]),
      shipment('c', [['egp', 1]]),
    ];
    const counted = new Map([
      ['a', { bags: 3, cartons: 1, boxes: 0 }],
      ['c', { bags: 2, cartons: 0, boxes: 1 }],
    ]);
    expect(
      loadFigures(
        load,
        (id) => currencies.get(id),
        (id) => counted.get(id),
      ).packages,
    ).toEqual({
      bags: 5,
      cartons: 1,
      boxes: 1,
    });
    expect(loadFigures([], (id) => currencies.get(id)).count).toBe(0);
  });
});

// Round 24 — «تراجع» one step at a time. The old «التراجع عن التغييرات» took the day's proposals
// back with everything else; the proposals are therefore the history's FIRST operation, never a
// floor the presses cannot get under.
describe('«تراجع» on the distribution — the day’s proposals are its first operation', () => {
  const s = row('s', { directionCrewAssignmentIds: ['van-104'] });
  const t = row('t');

  it('opens on the proposals, which the LAST press takes back — nothing left placed but the read', () => {
    const opening = openingDistributionHistory([s, t], VANS, true);
    expect(opening.now.get('s')?.crewAssignmentId).toBe('van-104');
    expect(lastStep(opening)?.what.kind).toBe('auto');
    // A move by hand on top: one press takes back the move only, the next the proposals.
    const moved = record(
      opening,
      moveToVan(opening.now, t, V3),
      { kind: 'move' },
      {
        same: sameDistributionDraft,
      },
    );
    expect(moved.past).toHaveLength(2);
    const once = undo(moved);
    expect(once.now.has('t')).toBe(false);
    expect(once.now.get('s')?.proposed).toBe(true);
    const twice = undo(once);
    expect(twice.now.size).toBe(0);
    expect(lastStep(twice)).toBeNull();
  });

  it('nothing proposed, or nobody who may save — nothing to take back', () => {
    expect(lastStep(openingDistributionHistory([t], VANS, true))).toBeNull();
    const reader = openingDistributionHistory([s], VANS, false);
    expect(reader.now.size).toBe(0);
    expect(lastStep(reader)).toBeNull();
  });
});

// Round 25 — «انا عاوز اللى يظهر اللى نوعها محصنة بس», «العربيه لو عليها اتنين قادة انا عاوز اللى يظهر
// اللى انا ضيفته ف الاول», «اللى يظهر عدد الكراتين و الحقائب و الصناديق حتى لو ب 0 يتكتب».
describe('Round 25 — the «محصنة» rows, the first captain, the packages', () => {
  const KEPT = { ...van('van-106', ['c7'], 'المعادي'), securedType: false };

  it('a row of another type kept for what it carries takes nothing new; a «محصنة» row does', () => {
    expect(takesShipments(KEPT)).toBe(false);
    expect(takesShipments({ ...V1, securedType: true })).toBe(true);
    // The vault's screen sends no type: a van takes shipments as before.
    expect(takesShipments(V1)).toBe(true);
    expect(takesShipments({ ...EMPTY_VAN, securedType: true })).toBe(false);
  });

  // Critic — moved off its kept row in the draft, a محصنة saved there could not be put back.
  it('a kept row takes back the shipment SAVED on it (the save’s keep rule) — no other', () => {
    expect(takesShipments(KEPT, KEPT.crewAssignmentId)).toBe(true);
    expect(takesShipments(KEPT, 'van-1')).toBe(false);
    expect(takesShipments(KEPT, null)).toBe(false);
    expect(takesShipments({ ...KEPT, captains: [] }, KEPT.crewAssignmentId)).toBe(false);
  });

  it('a proposal never lands on a kept row, even when the direction names only it', () => {
    const one = row('s-zone', { directionCrewAssignmentIds: ['van-106'] });
    expect(proposeByDirection([one], [KEPT, V1], EMPTY_DRAFT).size).toBe(0);
    // Named beside a «محصنة» row, the «محصنة» row is the one match.
    const two = row('s-two', { directionCrewAssignmentIds: ['van-106', 'van-101'] });
    expect(proposeByDirection([two], [KEPT, V1], EMPTY_DRAFT).get('s-two')).toMatchObject({
      crewAssignmentId: 'van-101',
      proposed: true,
    });
  });

  it('the van card shows the FIRST captain put on the row — the stored order', () => {
    expect(shownCaptain(V2)?.employeeId).toBe('c2');
    expect(shownCaptain(V1)?.employeeId).toBe('c1');
    expect(shownCaptain(EMPTY_VAN)).toBeNull();
  });

  it('sums the vault’s counts over the load, every kind, 0 included — never null', () => {
    const counted = new Map([
      ['a', { bags: 2, cartons: 1, boxes: 0 }],
      ['b', { bags: 1, cartons: 0, boxes: 3 }],
    ]);
    expect(loadPackages([row('a'), row('b'), row('c')], (id) => counted.get(id))).toEqual({
      bags: 3,
      cartons: 1,
      boxes: 3,
    });
    expect(loadPackages([], () => undefined)).toEqual({ bags: 0, cartons: 0, boxes: 0 });
    expect(loadPackages([row('c')], () => undefined)).toEqual({ bags: 0, cartons: 0, boxes: 0 });
  });

  // Critic — the vault's read still out, or failed, made every van «0/0/0».
  it('knows where the vault’s read stands — a 0 only once its counts are in', () => {
    const counts = new Map([['a', { bags: 2, cartons: 1, boxes: 0 }]]);
    expect(packagingRead(false, { data: counts, isError: false })).toBe('forbidden');
    expect(packagingRead(true, { data: undefined, isError: false })).toBe('pending');
    expect(packagingRead(true, { data: undefined, isError: true })).toBe('failed');
    expect(packagingRead(true, { data: counts, isError: false })).toBe('ready');
    // A refetch that failed after a good read keeps the good read.
    expect(packagingRead(true, { data: counts, isError: true })).toBe('ready');

    const of = (id: string) => counts.get(id);
    expect(vanPackages('ready', [row('a'), row('c')], of)).toEqual({
      bags: 2,
      cartons: 1,
      boxes: 0,
    });
    expect(vanPackages('ready', [], of)).toEqual({ bags: 0, cartons: 0, boxes: 0 });
    expect(vanPackages('pending', [row('a')], of)).toBe('pending');
    expect(vanPackages('failed', [row('a')], of)).toBe('failed');
    expect(vanPackages('forbidden', [row('a')], of)).toBeNull();
  });
});
