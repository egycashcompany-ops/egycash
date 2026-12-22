// An RFQ draft's editor state and the bodies it sends (P3 plan §4.2, §9.2, §9.4), mirroring the
// contracts: pure, so a spec proves each rule without a browser. The server decides; these only
// shape what is sent and say what is missing before a round trip.
//
//   • A LINE EXISTS THROUGH ITS SOURCES (P3 plan §2): its item, unit and quantity are the server's,
//     read from the purchase-request lines it names, so nothing here picks an item and a line sends
//     its sources and its notes alone. No line id is ever sent: an edit replaces the list whole, and
//     the server gives the lines new ids.
//   • WHAT IS PICKED FROM THE QUEUE JOINS A LINE of the same item and the same notes, else opens
//     one (P3 plan §9.4) — one function, for the queue's create and for the editor's dialog.
//   • AN EDIT SENDS WHAT CHANGED (design §13.6 E): a field the reader did not touch is not sent,
//     and `lines` and `supplierIds` go whole once anything in them differs.
//   • THE RESPONSE TIME IS CAIRO'S, whatever clock the browser keeps: the box shows the Cairo wall
//     clock and what is typed is read on it. A box is compared as its text, so a time stored with
//     seconds, or in the hour that autumn's change repeats, is not sent until someone changes it.
import {
  ADMINISTRATION_RFQ_MAX_SOURCES,
  ADMINISTRATION_RFQ_MAX_SUPPLIERS,
  CAIRO_TIME_ZONE,
  cairoWallClockInstant,
  cairoYmd,
  isYmd,
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationPurchaseRequestSourceableLineDto,
  type AdministrationRfqDetailDto,
  type AdministrationRfqLine,
  type CreateAdministrationRfq,
  type LocalizedString,
  type UpdateAdministrationRfq,
} from '@ecms/contracts';
import { qtyOk } from './purchase-request-form';
import { carryEdits, type RfqRefusalPlace } from './refusals';

/** The contracts' bounds, as the boxes write them. A line's notes take what the RFQ's do. */
export const RFQ_SUBJECT_MAX = 200;
export const RFQ_NOTES_MAX = 2000;
export const MAX_SOURCES = ADMINISTRATION_RFQ_MAX_SOURCES;
export const MAX_SUPPLIERS = ADMINISTRATION_RFQ_MAX_SUPPLIERS;

/** One source as the editor holds it: a purchase-request line, and how much of it is asked for. */
export interface RfqSourceForm {
  purchaseRequestId: string;
  purchaseRequestNumber: string | null;
  prLineId: string;
  qty: string;
  /** What the queue said is still to buy when it was picked; null for a source already stored. */
  stillToBuy: number | null;
}

/** One line as the editor holds it, named by its item's snapshot or by the queue's row. */
export interface RfqLineForm {
  /** React's key: the line's id when it is stored, a local one when it was picked here. */
  key: string;
  itemId: string;
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  /** The item's kind as the line copied it; null on a line picked here, whose row does not say. */
  stockTracked: boolean | null;
  notes: string;
  sources: RfqSourceForm[];
}

export interface RfqSupplierForm {
  supplierId: string;
  code: string;
  name: LocalizedString;
}

export interface RfqForm {
  subject: string;
  notes: string;
  /** 'YYYY-MM-DDTHH:mm' on Cairo's clock, or ''. */
  responseDueAt: string;
  lines: RfqLineForm[];
  suppliers: RfqSupplierForm[];
}

// ── The response time, on Cairo's clock ─────────────────────────────────────

const CAIRO_HOUR_MINUTE = new Intl.DateTimeFormat('en-GB', {
  timeZone: CAIRO_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** A stored instant as the box writes it: Cairo's day and time to the minute; '' for none. */
export const cairoBoxText = (iso: string | null): string => {
  if (iso === null) return '';
  const instant = new Date(iso);
  return `${cairoYmd(instant)}T${CAIRO_HOUR_MINUTE.format(instant)}`;
};

const BOX_TEXT = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/u;

/**
 * The instant the box names on Cairo's clock, or null for a text that names none. An hour the
 * spring change skips reads an hour later, as the clock then does; one the autumn change repeats
 * reads as one of its two instants, always the same.
 */
export const cairoBoxInstant = (boxText: string): string | null => {
  const [, day, hour, minute] = BOX_TEXT.exec(boxText) ?? [];
  if (day === undefined || hour === undefined || minute === undefined || !isYmd(day)) return null;
  const onTheHour = cairoWallClockInstant(day, Number(hour)).getTime();
  return new Date(onTheHour + Number(minute) * 60_000).toISOString();
};

/** Whether the box can be saved: empty, or a whole date and time. */
export const responseDueOk = (boxText: string): boolean =>
  boxText === '' || cairoBoxInstant(boxText) !== null;

/** Whether the time in the box has passed: advice under it, since only the issue refuses one. */
export const isPast = (boxText: string, now: number): boolean => {
  const instant = cairoBoxInstant(boxText);
  return instant !== null && Date.parse(instant) <= now;
};

// ── The form ────────────────────────────────────────────────────────────────

/** The form for a stored draft. */
export const rfqFormFrom = (rfq: AdministrationRfqDetailDto): RfqForm => ({
  subject: rfq.subject ?? '',
  notes: rfq.notes ?? '',
  responseDueAt: cairoBoxText(rfq.responseDueAt),
  lines: rfq.lines.map((line) => ({
    key: line.lineId,
    itemId: line.itemId,
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitName: line.unitName,
    stockTracked: line.stockTracked,
    notes: line.notes ?? '',
    sources: line.sources.map((source) => ({
      purchaseRequestId: source.purchaseRequestId,
      purchaseRequestNumber: source.purchaseRequestNumber,
      prLineId: source.prLineId,
      qty: String(source.qty),
      stillToBuy: null,
    })),
  })),
  suppliers: rfq.invitedSuppliers.map(({ supplierId, code, name }) => ({ supplierId, code, name })),
});

/** How many purchase-request lines the lines cite between them. */
export const sourceCount = (lines: readonly RfqLineForm[]): number =>
  lines.reduce((sum, line) => sum + line.sources.length, 0);

/** A line's quantity, the sum of its sources'; null while one of them is not a whole number. */
export const lineTotal = (line: RfqLineForm): number | null =>
  line.sources.every((source) => qtyOk(source.qty))
    ? line.sources.reduce((sum, source) => sum + Number(source.qty.trim()), 0)
    : null;

/** Whether a source picked here asks for more than the queue said is still to buy. */
export const overStillToBuy = (source: RfqSourceForm): boolean =>
  source.stillToBuy !== null && qtyOk(source.qty) && Number(source.qty.trim()) > source.stillToBuy;

// ── Lines picked from the queue ─────────────────────────────────────────────

/** One line picked in the queue, with the request it is of. */
export interface QueuePick {
  request: Pick<AdministrationPurchaseRequestAwaitingSourcingDto, 'id' | 'number'>;
  line: AdministrationPurchaseRequestSourceableLineDto;
}

/** Whether the lines already cite this purchase-request line. */
export const citesLine = (
  lines: readonly RfqLineForm[],
  purchaseRequestId: string,
  prLineId: string,
): boolean =>
  lines.some((line) =>
    line.sources.some(
      (source) => source.purchaseRequestId === purchaseRequestId && source.prLineId === prLineId,
    ),
  );

/**
 * The lines with what was picked in the queue added (P3 plan §9.4), each pick at all that is still
 * to buy. A pick joins the first line of the same item and the same notes as one more source — the
 * notes as the form holds them now — and otherwise opens a line of its own that starts with its
 * notes; a request line already cited is skipped, since an RFQ cites it once. Nothing else is
 * joined, split or re-ordered. `newKey` names each line opened.
 */
export const addQueueLines = (
  lines: readonly RfqLineForm[],
  picks: readonly QueuePick[],
  newKey: () => string,
): RfqLineForm[] =>
  picks.reduce<RfqLineForm[]>(
    (held, { request, line }) => {
      if (citesLine(held, request.id, line.lineId)) return held;
      const notes = (line.notes ?? '').trim();
      const source: RfqSourceForm = {
        purchaseRequestId: request.id,
        purchaseRequestNumber: request.number,
        prLineId: line.lineId,
        qty: String(line.sourceableQty),
        stillToBuy: line.sourceableQty,
      };
      const joined = held.findIndex(
        (one) => one.itemId === line.itemId && one.notes.trim() === notes,
      );
      if (joined !== -1) {
        return held.map((one, index) =>
          index === joined ? { ...one, sources: [...one.sources, source] } : one,
        );
      }
      return [
        ...held,
        {
          key: newKey(),
          itemId: line.itemId,
          itemCode: line.itemCode,
          itemName: line.itemName,
          unitName: line.unitName,
          stockTracked: null,
          notes,
          sources: [source],
        },
      ];
    },
    [...lines],
  );

// ── What is sent ────────────────────────────────────────────────────────────

const sentLines = (lines: readonly RfqLineForm[]): AdministrationRfqLine[] =>
  lines.map((line) => {
    const notes = line.notes.trim();
    return {
      sources: line.sources.map(({ purchaseRequestId, prLineId, qty }) => ({
        purchaseRequestId,
        prLineId,
        qty: Number(qty.trim()),
      })),
      ...(notes === '' ? {} : { notes }),
    };
  });

/** What a create sends: the lines alone. The branch is the server's, and the edit gives the rest. */
export const rfqCreateBody = (lines: readonly RfqLineForm[]): CreateAdministrationRfq => ({
  lines: sentLines(lines),
});

const sameLines = (a: readonly RfqLineForm[], b: readonly RfqLineForm[]): boolean =>
  JSON.stringify(sentLines(a)) === JSON.stringify(sentLines(b));

const supplierIdsOf = (suppliers: readonly RfqSupplierForm[]): string[] =>
  suppliers.map((supplier) => supplier.supplierId);

const sameSuppliers = (a: readonly RfqSupplierForm[], b: readonly RfqSupplierForm[]): boolean =>
  JSON.stringify(supplierIdsOf(a)) === JSON.stringify(supplierIdsOf(b));

/**
 * What an edit sends besides the version: each field that changed since `base` (an emptied one as
 * `null`, which clears it), and the lines or the suppliers whole when any of them changed.
 */
export const rfqChanges = (
  form: RfqForm,
  base: AdministrationRfqDetailDto,
): Omit<UpdateAdministrationRfq, 'version'> => {
  const opened = rfqFormFrom(base);
  const text = (typed: string, was: string): string | null | undefined => {
    const now = typed.trim();
    if (now === was.trim()) return undefined;
    return now === '' ? null : now;
  };
  const changes: Omit<UpdateAdministrationRfq, 'version'> = {};
  const subject = text(form.subject, opened.subject);
  if (subject !== undefined) changes.subject = subject;
  const notes = text(form.notes, opened.notes);
  if (notes !== undefined) changes.notes = notes;
  if (form.responseDueAt !== opened.responseDueAt) {
    changes.responseDueAt = cairoBoxInstant(form.responseDueAt);
  }
  if (!sameSuppliers(form.suppliers, opened.suppliers)) {
    changes.supplierIds = supplierIdsOf(form.suppliers);
  }
  if (!sameLines(form.lines, opened.lines)) changes.lines = sentLines(form.lines);
  return changes;
};

/**
 * What a stale save leaves the editor holding: the RFQ as it now is for the next Save to be judged
 * against, and the form with the reader's own changes since `base` laid over it — a field the
 * reader did not change takes the other save's value, so the next Save never undoes it. The lists
 * are judged by what they would send, so a line removed and picked again is no change.
 */
export const rebaseRfqAfterStale = (
  base: AdministrationRfqDetailDto,
  form: RfqForm,
  fresh: AdministrationRfqDetailDto,
): { base: AdministrationRfqDetailDto; form: RfqForm } => {
  const opened = rfqFormFrom(base);
  return {
    base: fresh,
    form: carryEdits(
      opened,
      {
        ...form,
        lines: sameLines(form.lines, opened.lines) ? opened.lines : form.lines,
        suppliers: sameSuppliers(form.suppliers, opened.suppliers)
          ? opened.suppliers
          : form.suppliers,
      },
      rfqFormFrom(fresh),
    ),
  };
};

// ── Where a refused save's words belong ─────────────────────────────────────

/** What a save sent, by identity: a refusal names a line, its source or a supplier by its index. */
export interface SentRfq {
  lines: readonly { key: string; sources: readonly string[] }[];
  suppliers: readonly RfqSupplierForm[];
}

/** What the form would send now, for the refusal that may come back. */
export const sentRfq = (form: RfqForm): SentRfq => ({
  lines: form.lines.map((line) => ({
    key: line.key,
    sources: line.sources.map((source) => source.prLineId),
  })),
  suppliers: form.suppliers,
});

/**
 * Whether the form still draws a refusal's place, so its words stand beside it: a line, a source or a
 * supplier removed since the save has no box left, and the alert says it instead.
 */
export const rfqPlaceOnForm =
  (sent: SentRfq, form: RfqForm) =>
  (place: RfqRefusalPlace): boolean => {
    if (place.supplier !== undefined) {
      const refused = sent.suppliers[place.supplier]?.supplierId;
      return form.suppliers.some((supplier) => supplier.supplierId === refused);
    }
    const line = place.line === undefined ? undefined : sent.lines[place.line];
    const held = line && form.lines.find((one) => one.key === line.key);
    if (line === undefined || held === undefined) return false;
    if (place.source === undefined) return true;
    const refused = line.sources[place.source];
    return held.sources.some((source) => source.prLineId === refused);
  };

/** The lines without one source; the line goes with its last, since it exists through them. */
export const withoutSource = (
  lines: readonly RfqLineForm[],
  key: string,
  prLineId: string,
): RfqLineForm[] =>
  lines
    .map((line) =>
      line.key === key
        ? { ...line, sources: line.sources.filter((source) => source.prLineId !== prLineId) }
        : line,
    )
    .filter((line) => line.sources.length > 0);
