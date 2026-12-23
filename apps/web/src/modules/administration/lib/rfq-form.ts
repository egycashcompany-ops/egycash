// An RFQ draft's editor state and the bodies it sends (P3 plan §4.2, §9.2, §9.4), mirroring the
// contracts: pure, so a spec proves each rule without a browser. The server decides; these only
// shape what is sent and say what is missing before a round trip.
//
//   • A LINE EXISTS THROUGH ITS SOURCES (P3 plan §1.2, §6.1): its item, unit and quantity are the
//     server's, read from the purchase-request lines it names, so nothing here picks an item and a
//     line sends its sources and its notes alone. No line id is ever sent: an edit replaces the list
//     whole, and the server gives the lines new ids.
//   • WHAT IS PICKED FROM THE QUEUE JOINS A LINE of the same item and the same notes, else opens
//     one (P3 plan §9.4) — one function, for the queue's create and for the editor's dialog.
//   • AN EDIT SENDS WHAT CHANGED (design §13.6 E): a field the reader did not touch is not sent,
//     and `lines` and `supplierIds` go whole once anything in them differs.
//   • TWO OFFICERS MAY HOLD ONE DRAFT, which is its branch's and not one person's. Since those lists
//     go whole, a stale save merges each by what it holds — a supplier, a request line — and never
//     as one value: what the other officer added stays, and what they took off stays off.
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
  /**
   * React's key, never sent: the line's id when it is stored, a local one when it was picked here. A
   * stale save's merge keeps it, whatever id the other save gave the line.
   */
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

/**
 * Whether the box itself is half typed. It then reads '' as an empty one does, and only its own
 * validity tells the two apart.
 */
export const dueHalfTyped = (box: { value: string; validity: { badInput: boolean } }): boolean =>
  box.validity.badInput || !responseDueOk(box.value);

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

/**
 * How many sources and how many suppliers the form holds past the most an RFQ takes; 0 for a list
 * within it. No press goes past either, but a stale save's merge can, holding what each side added.
 * The contract refuses such a save whole, with no word to say why, so the editor sends none.
 */
export const overMost = (form: RfqForm): { sources: number; suppliers: number } => ({
  sources: Math.max(0, sourceCount(form.lines) - MAX_SOURCES),
  suppliers: Math.max(0, form.suppliers.length - MAX_SUPPLIERS),
});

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

// ── A stale save ────────────────────────────────────────────────────────────

/** A request line's name on every version of the form: a line's own id is new after each save. */
const sourceIdOf = ({ purchaseRequestId, prLineId }: RfqSourceForm): string =>
  `${purchaseRequestId}.${prLineId}`;

/** Each source of the lines, with the line it is on. */
const bySource = (
  lines: readonly RfqLineForm[],
): Map<string, { line: RfqLineForm; source: RfqSourceForm }> =>
  new Map(
    lines.flatMap((line) =>
      line.sources.map((source) => [sourceIdOf(source), { line, source }] as const),
    ),
  );

/**
 * The lines after a stale save. Where the other save left them alone, the reader's stand as they
 * are; else they are merged source by source:
 *
 *   • the other save's lines stand, less the sources the reader took off;
 *   • a quantity the reader changed stays as they typed it, and so does a note: the sources it was
 *     changed for go on the reader's line, under that note;
 *   • what the reader added comes last, joined as a pick from the queue is: to a line of the same
 *     item and note, else on a line of its own;
 *   • a source the other save took off stays off, whatever the reader had typed on it.
 */
const mergedLines = (
  opened: readonly RfqLineForm[],
  typed: readonly RfqLineForm[],
  fresh: readonly RfqLineForm[],
): RfqLineForm[] => {
  if (sameLines(fresh, opened)) return [...typed];
  const was = bySource(opened);
  const mine = bySource(typed);
  const now = bySource(fresh);
  const merged: RfqLineForm[] = [];
  const put = (
    line: RfqLineForm,
    source: RfqSourceForm,
    on: (one: RfqLineForm) => boolean,
  ): void => {
    const at = merged.findIndex(on);
    const held = merged[at];
    if (held === undefined) merged.push({ ...line, sources: [source] });
    else merged[at] = { ...held, sources: [...held.sources, source] };
  };
  for (const [id, theirs] of now) {
    const before = was.get(id);
    const reader = mine.get(id);
    if (reader === undefined && before !== undefined) continue;
    // A source both sides added has no value before: where they differ, the reader's is on the form.
    const { line, source } = before ?? theirs;
    const qtyMine =
      reader !== undefined && reader.source.qty.trim() !== source.qty.trim() ? reader : theirs;
    const noteMine =
      reader !== undefined && reader.line.notes.trim() !== line.notes.trim() ? reader : theirs;
    put(noteMine.line, qtyMine.source, (one) => one.key === noteMine.line.key);
  }
  for (const [id, { line, source }] of mine) {
    if (was.has(id) || now.has(id)) continue;
    put(
      line,
      source,
      (one) => one.itemId === line.itemId && one.notes.trim() === line.notes.trim(),
    );
  }
  // The other save gave each line a new id. A line the reader's form still holds keeps its key there,
  // or its card is drawn anew, and the box being typed in goes with what is still typed.
  const taken = new Set(merged.map((line) => line.key));
  return merged.map((line) => {
    const key = line.sources
      .map((source) => mine.get(sourceIdOf(source))?.line.key)
      .find((held) => held !== undefined);
    if (key === undefined || taken.has(key)) return line;
    taken.add(key);
    return { ...line, key };
  });
};

/** The invited after a stale save: the other save's, less those the reader took off, then theirs. */
const mergedSuppliers = (
  opened: readonly RfqSupplierForm[],
  typed: readonly RfqSupplierForm[],
  fresh: readonly RfqSupplierForm[],
): RfqSupplierForm[] => {
  const was = new Set(supplierIdsOf(opened));
  const mine = new Set(supplierIdsOf(typed));
  const now = new Set(supplierIdsOf(fresh));
  return [
    ...fresh.filter(({ supplierId }) => mine.has(supplierId) || !was.has(supplierId)),
    ...typed.filter(({ supplierId }) => !was.has(supplierId) && !now.has(supplierId)),
  ];
};

/**
 * What a stale save leaves the editor holding: the RFQ as it now is for the next Save to be judged
 * against, and the form with the reader's own changes since `base` laid over it — a field the
 * reader did not change takes the other save's value, and the two lists are merged by what they
 * hold — so the next Save never undoes the other one.
 */
export const rebaseRfqAfterStale = (
  base: AdministrationRfqDetailDto,
  form: RfqForm,
  fresh: AdministrationRfqDetailDto,
): { base: AdministrationRfqDetailDto; form: RfqForm } => {
  const opened = rfqFormFrom(base);
  const now = rfqFormFrom(fresh);
  return {
    base: fresh,
    form: {
      ...carryEdits(opened, form, now),
      lines: mergedLines(opened.lines, form.lines, now.lines),
      suppliers: mergedSuppliers(opened.suppliers, form.suppliers, now.suppliers),
    },
  };
};

// ── Where a refused save's words belong ─────────────────────────────────────

/** What a save sent, by identity: a refusal names a line, its source or a supplier by its index. */
export interface SentRfq {
  lines: readonly { key: string; sources: readonly Pick<RfqSourceForm, 'prLineId' | 'qty'>[] }[];
  suppliers: readonly RfqSupplierForm[];
}

/** What the form would send now, for the refusal that may come back. */
export const sentRfq = (form: RfqForm): SentRfq => ({
  lines: form.lines.map((line) => ({
    key: line.key,
    sources: line.sources.map(({ prLineId, qty }) => ({ prLineId, qty })),
  })),
  suppliers: form.suppliers,
});

/**
 * Whether the form still holds what a refusal's detail is about: its line, source or supplier is
 * still there, and a refused quantity is still the one in its box. Taken off or typed anew, it is
 * answered and said nowhere: the lines number themselves again, so its number would name another.
 */
export const refusalStands =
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
    const source = held.sources.find((one) => one.prLineId === refused?.prLineId);
    return (
      source !== undefined && (place.qty === undefined || source.qty.trim() === refused?.qty.trim())
    );
  };

// ── What a press changes ────────────────────────────────────────────────────

/** The lines with a new quantity typed on one source. */
export const withQty = (
  lines: readonly RfqLineForm[],
  key: string,
  prLineId: string,
  qty: string,
): RfqLineForm[] =>
  lines.map((line) =>
    line.key === key
      ? {
          ...line,
          sources: line.sources.map((source) =>
            source.prLineId === prLineId ? { ...source, qty } : source,
          ),
        }
      : line,
  );

/** The lines with new notes typed on one. */
export const withNotes = (
  lines: readonly RfqLineForm[],
  key: string,
  notes: string,
): RfqLineForm[] => lines.map((line) => (line.key === key ? { ...line, notes } : line));

/** The lines without one, its sources with it. */
export const withoutLine = (lines: readonly RfqLineForm[], key: string): RfqLineForm[] =>
  lines.filter((line) => line.key !== key);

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

/**
 * The invited with one more. A supplier already invited, or one past the most an RFQ takes, changes
 * nothing: the save would be refused whole, with no word to say why.
 */
export const withSupplier = (
  suppliers: readonly RfqSupplierForm[],
  supplier: RfqSupplierForm,
): RfqSupplierForm[] =>
  suppliers.length >= MAX_SUPPLIERS ||
  suppliers.some((one) => one.supplierId === supplier.supplierId)
    ? [...suppliers]
    : [...suppliers, supplier];

/** The invited without one. */
export const withoutSupplier = (
  suppliers: readonly RfqSupplierForm[],
  supplierId: string,
): RfqSupplierForm[] => suppliers.filter((supplier) => supplier.supplierId !== supplierId);
