// The cancel of a part (OD-26 A, OD-28 A; P4 plan §7.7, §9.4; P4.W3; P6 plan §7.5; P6.W5a): of what is still
// to come of a purchase order, of what no order holds yet of a purchase request, and of what is left to
// issue of a material request. One dialog, handed each document's lines, words and refusals, after the
// decision's cut quantities (`PurchaseRequestActionDialogs.tsx`).
//
// AN ORDER'S BOXES OPEN EMPTY, since all that is still to come is for the act that ends the order: its
// cancel, or its short-close once goods came on it (P5.W5b). The dialog says which, by what the record
// lists, and never sends it. A REQUEST'S OPEN FILLED with all that is left to buy or to issue, the act asked
// for most often: whoever keeps a part lowers a box, or clears it.
//
// A MATERIAL REQUEST'S HAS TWO NAMES, by the key the server listed it under: its department cancels what it
// wants no more, and its store says what it cannot give. What it does is one, and so is what it asks. The
// name stays while the dialog does, though the record read again lists the act no more.
//
// AN UNTOUCHED BOX FOLLOWS THE RECORD when a refusal has read it again, and one typed in stays as typed,
// with what is left said under it where it asks for more.
//
// THIS ACT CAN BE DONE TWICE, unlike the others. A press no answer came to may have landed, and on the
// record read again, whose version the next press carries, it would cancel as much once more: so the
// dialog closes as that reading shows the cancel, in this reader's name and of what they sent, and its
// confirm is never offered over it. Before the reading answers the confirm waits, since the version it
// would carry can only be refused; one that comes to nothing gives it back, and the version guards it.
// Where every press was answered, none landed: a cancel in the reader's name is one they made elsewhere.
//
// WHAT KEEPS A PRESS FROM BEING SENT IS SHOWN: a box that asks for more than is left takes the focus, as
// it may stand far above the confirm; and with no box left on any line, the confirm is held and the
// dialog says why there is nothing to cancel.
//
// AN RFQ THAT HOLDS A CHOSEN LINE is named in the refusal, and links to its record for whoever may open
// it. Neither the refusal nor the record says which line it holds. A stock issue in draft is named by who
// wrote it and the day, and holds a material request only where nothing would be left of it.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  type AdministrationAvailableActionDto,
  type CancelAdministrationPurchaseOrderRemainder,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Field, Input } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { useCancelMaterialRequestRemainder } from '../api/material-requests-queries';
import { useCancelPurchaseOrderRemainder } from '../api/purchase-orders-queries';
import { useCancelPurchaseRequestRemainder } from '../api/purchase-requests-queries';
import {
  leftToIssue,
  materialRemainderGoneKey,
  remainderActKey,
  remainderDoorOf,
} from '../lib/material-request-view';
import { endingActOf, purchaseOrderReasonKey } from '../lib/purchase-order-view';
import { actOf, remainderGoneFor } from '../lib/purchase-request-view';
import {
  isStaleRefusal,
  maybeStored,
  remainderLeftWord,
  remainderRefusalSentence,
  remainderRefusalSentences,
  remainderRefusalWords,
  type RefusalSentence,
  type RemainderOf,
} from '../lib/refusals';
import {
  orderLineLeft,
  remainderBody,
  remainderCuts,
  remainderHeld,
  remainderLeavesNothing,
  remainderTooLarge,
  remainderValue,
  requestLineLeft,
  type RemainderLine,
  type SentCut,
} from '../lib/remainder-form';
import { AdministrationDialogFrame, usePress } from './AdministrationDialogFrame';
import { ReasonField } from './DecideFields';
import { type MaterialRequestActDialogProps } from './MaterialRequestActionDialogs';
import { LineFacts, OrderLineStore, orderLineFacts } from './OrderLineFacts';
import { isolatedLabel } from './PurchaseRequestAttachments';
import {
  ClosedRequestsNotice,
  IssuedNotice,
  NotArrived,
  sayPurchaseOrderOutcome,
  type PurchaseOrderActDialogProps,
} from './PurchaseOrderActionDialogs';
import {
  RefusalSentences,
  sayRequestOutcome,
  type PurchaseRequestActDialogProps,
} from './PurchaseRequestActionDialogs';
import {
  awaitsReread,
  goToBox,
  mayHaveLanded,
  rereadFailed,
  useClosedWhenActGone,
  useClosedWhenLanded,
  useRefusedPress,
} from './act-dialogs';
import { warehousePickerLabel } from './WarehousePicker';

const P = 'administration.purchaseOrders';
const REQUEST = 'administration.purchaseRequests';
const MATERIAL = 'administration.materialRequests';

/** A line of the dialog: what is left of it, and what it says. */
interface RemainderRow extends RemainderLine {
  itemName: string;
  itemCode: string;
  /** What was cancelled of it already. */
  cancelled: number;
  /** The figures and facts under its name, each worded. */
  facts: string[];
  /** Where it is delivered, after them. */
  store?: ReactNode;
  /** What names its box beside the shared label: the item and, on an order, its warehouse. */
  boxOf: string;
}

/** What the dialog reads of each record. */
interface RemainderRecord {
  number: string | null;
  version: number;
  availableActions: AdministrationAvailableActionDto[];
  remainderCancelledAt: string | null;
  remainderCancelledByUserId: string | null;
}

/** A refused press: what refused it, the record it was made on, and what it sent of which lines. */
interface RefusedRemainder {
  error: unknown;
  record: Pick<RemainderRecord, 'remainderCancelledAt' | 'version'>;
  sent: (SentCut & { itemName: string })[];
}

const RemainderDialog = ({
  open,
  onClose,
  of,
  record,
  rows,
  all,
  leavesNothing,
  issued,
  notice,
  words,
  send,
  onDone,
  unread,
  rereading,
}: {
  open: boolean;
  onClose: () => void;
  of: RemainderOf;
  record: RemainderRecord;
  rows: RemainderRow[];
  /** The boxes open filled with all that is left. */
  all: boolean;
  /** Whether these cuts would leave nothing: the words that say so, with which nothing is sent. */
  leavesNothing: (cuts: readonly { lineId: string; qty: number }[]) => string | null;
  /** The supplier holds the order: said here, and that nothing of the part has arrived is asked. */
  issued: boolean;
  /** What else is to be known before the lines. */
  notice?: ReactNode;
  words: {
    title: string;
    /** What a refusal told over another page names, where the title says a state and no act. */
    act?: string;
    body: string;
    reason: string;
    stale: string;
    staleUnread: string;
    /** Why the record no longer lists the act, after a refusal. */
    gone: string;
    outcome: string;
    landed: string;
  };
  send: (body: CancelAdministrationPurchaseOrderRemainder) => Promise<unknown>;
  onDone: (answered: unknown) => void;
  unread: boolean;
  rereading: boolean;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [ticked, setTicked] = useState(false);
  const [failure, setFailure, stillThere] = useRefusedPress<RefusedRemainder>(
    open,
    { act: words.act ?? words.title, of: record.number },
    (refused) =>
      sentencesOf(refused, () => false)
        .map(({ text }) => text)
        .join(' '),
    () => setReason(reason),
  );
  const [sending, press] = usePress();
  /** Each reason of a refusal: `shown` says whether the box a reason is of is on the page beside it. */
  const sentencesOf = (
    { error, sent }: RefusedRemainder,
    shown: (lineId: string | undefined) => boolean,
  ): RefusalSentence[] =>
    remainderRefusalSentences(error, of, locale, t, {
      shown: (at) => shown(sent[at]?.lineId),
      itemName: (at) => {
        const line = sent[at];
        return line === undefined ? undefined : isolatedLabel(line.itemName);
      },
    });
  /** What they sent, cancelled in this reader's name since they pressed. */
  const landed =
    failure !== null &&
    mayHaveLanded(failure) &&
    readerId !== undefined &&
    record.remainderCancelledByUserId === readerId &&
    record.remainderCancelledAt !== failure.record.remainderCancelledAt &&
    remainderHeld(failure.sent, rows);
  // Moved by another act, and this press did not land: the page is what to read, whichever way it failed.
  const moved =
    failure !== null &&
    !landed &&
    (isStaleRefusal(failure.error) ||
      (maybeStored(failure.error) && failure.record.version !== record.version));
  useEffect(() => {
    if (open) return;
    // A moved version sends the reader to the page and back here: the reason waits for them. The
    // quantities are chosen anew, on the lines as they then stand.
    if (!moved) setReason('');
    setTyped({});
    setTicked(false);
  }, [open]);

  const hasBox = (row: RemainderRow): boolean => row.left > 0 || (typed[row.lineId] ?? '') !== '';
  const cuts = remainderCuts(rows, typed, all);
  // The record may show what this press cut before its answer comes, while the boxes still hold it: until
  // then no box is judged, nor is what is left said.
  const judged = !sending && !landed;
  const nothing = !judged ? null : rows.some(hasBox) ? leavesNothing(cuts) : words.gone;
  const label = t(`${P}.dialogs.cancelRemainder.qty`);
  const required = useRequiredFields(
    [
      { key: 'qty', label, ok: cuts.length > 0 },
      { key: 'reason', label: words.reason, ok: reason.trim() !== '' },
    ],
    open,
  );
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    record,
    'cancelRemainder',
    words.gone,
    onClose,
  );
  useClosedWhenLanded(open, landed, words.outcome, words.landed, onClose);
  const waits =
    landed ||
    awaitsReread(
      failure?.error,
      failure?.record,
      record,
      rereading,
      (error) => isStaleRefusal(error) || maybeStored(error),
    );

  /** What the server refused of a line, while its box holds what was sent. */
  const refusedAt = (lineId: string, value: string): string | undefined => {
    const at = failure?.sent.findIndex((line) => line.lineId === lineId) ?? -1;
    if (at === -1 || Number(value) !== failure?.sent[at]?.qty) return undefined;
    const word = remainderRefusalWords(failure.error, of).find(
      ({ place }) => place?.part === 'qty' && place.line === at,
    );
    return word === undefined ? undefined : remainderRefusalSentence(word, locale, t);
  };
  const refusal = ((): RefusalSentence[] | null => {
    if (failure === null || waits) return null;
    if (moved) {
      return [
        { text: rereadFailed(unread, failure.record, record) ? words.staleUnread : words.stale },
      ];
    }
    return sentencesOf(failure, (id) => rows.some((row) => row.lineId === id && hasBox(row)));
  })();

  const save = async (): Promise<void> => {
    // Null while a box asks for more than is left, which it says beside itself: the reader is taken there.
    const body = remainderBody(record.version, reason, rows, typed, all);
    if (body === null) {
      const over = rows.find((line) => remainderTooLarge(line, remainderValue(line, typed, all)));
      goToBox(`[data-remainder-line="${over?.lineId ?? ''}"]`);
      return;
    }
    setFailure(null);
    try {
      const answered = await send(body);
      onDone(answered);
      // Opened again meanwhile, the dialog is for another part.
      if (stillThere()) onClose();
    } catch (error) {
      setFailure({
        error,
        record,
        sent: body.lines.map((line) => {
          const of = rows.find(({ lineId }) => lineId === line.lineId);
          return { ...line, before: of?.cancelled ?? 0, itemName: of?.itemName ?? '' };
        }),
      });
    }
  };

  const row = (line: RemainderRow): JSX.Element => {
    const value = remainderValue(line, typed, all);
    return (
      <li
        key={line.lineId}
        data-remainder-line={line.lineId}
        className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800 sm:flex-row sm:items-start"
      >
        <LineFacts
          itemName={line.itemName}
          itemCode={line.itemCode}
          facts={line.facts}
          store={line.store}
        />
        {hasBox(line) && (
          <Field
            label={label}
            className="sm:w-32"
            hint={t(`${REQUEST}.dialogs.decide.leaves`, {
              qty: formatNumber(Math.max(0, line.left - Number(value)), locale),
            })}
            error={
              !judged
                ? undefined
                : remainderTooLarge(line, value)
                  ? remainderRefusalSentence(remainderLeftWord(of, line.left), locale, t)
                  : refusedAt(line.lineId, value)
            }
          >
            <Input
              rule="integer"
              dir="ltr"
              // Every line's box shares its label: the item names which one.
              aria-label={`${label} — ${line.boxOf}`}
              value={value}
              placeholder="0"
              onChange={(e) => setTyped((prev) => ({ ...prev, [line.lineId]: e.target.value }))}
            />
          </Field>
        )}
      </li>
    );
  };

  // The dismiss says «إغلاق», so «إلغاء» never stands beside the act's own «إلغاء…».
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      size="lg"
      title={words.title}
      required={required}
      onSave={() => press(save)}
      busy={sending || waits}
      error={refusal === null ? null : refusal.map((sentence) => sentence.text).join(' ')}
      errorContent={refusal === null ? undefined : <RefusalSentences sentences={refusal} />}
      saveLabel={words.title}
      saveVariant="danger"
      saveDisabled={nothing !== null || (issued && !ticked)}
      dismissLabel={t('common.close')}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{words.body}</p>
      {issued && <IssuedNotice words={t(`${P}.dialogs.cancel.issued`)} />}
      {notice}
      <ol className="space-y-3">{rows.map(row)}</ol>
      {nothing !== null && (
        <p
          role="status"
          data-remainder-nothing=""
          className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          {nothing}
        </p>
      )}
      <ReasonField
        label={words.reason}
        value={reason}
        onChange={setReason}
        required
        missing={required.isMissing('reason')}
      />
      {issued && <NotArrived ticked={ticked} onTick={setTicked} />}
    </AdministrationDialogFrame>
  );
};

// ── Of a purchase order ─────────────────────────────────────────────────────

export const CancelPurchaseOrderRemainderDialog = ({
  open,
  onClose,
  order,
  unread,
  rereading,
}: PurchaseOrderActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const cancel = useCancelPurchaseOrderRemainder();
  // One item may have a line for each warehouse, so the warehouse tells them apart; and where two lines
  // are of one item to one warehouse, the line's number does.
  const boxName = ({ itemName, deliveryWarehouse }: (typeof order.lines)[number]): string =>
    [
      localized(itemName, locale),
      ...(deliveryWarehouse === null ? [] : [warehousePickerLabel(deliveryWarehouse, locale)]),
    ].join(' — ');
  const names = order.lines.map(boxName);
  const rows = order.lines.map((line, at): RemainderRow => {
    const itemName = localized(line.itemName, locale);
    const name = names[at] ?? itemName;
    return {
      lineId: line.lineId,
      left: orderLineLeft(line),
      cancelled: line.cancelledQty,
      itemName,
      itemCode: line.itemCode,
      facts: orderLineFacts(line, locale, t),
      store: <OrderLineStore line={line} />,
      boxOf:
        names.filter((other) => other === name).length === 1
          ? name
          : `${name} — ${t(`${REQUEST}.editor.line`, { n: formatNumber(at + 1, locale) })}`,
    };
  });
  const oneLeft = actOf(order, 'cancelRemainder')?.reason === 'nothingLeft';
  const endsShort = endingActOf(order) === 'close';
  return (
    <RemainderDialog
      open={open}
      onClose={onClose}
      of="order"
      record={order}
      rows={rows}
      all={false}
      leavesNothing={(cuts) =>
        remainderLeavesNothing(order.lines, cuts)
          ? t(`${P}.refusals.${endsShort ? 'nothingLeftClose' : 'nothingLeft'}`)
          : null
      }
      issued={order.status === 'issued'}
      notice={<ClosedRequestsNotice order={order} />}
      words={{
        title: t(`${P}.acts.cancelRemainder`),
        body: t(`${P}.dialogs.cancelRemainder.${endsShort ? 'bodyClose' : 'body'}`),
        reason: t(`${P}.fields.remainderCancelReason`),
        stale: t(`${P}.refusals.stale`),
        staleUnread: t(`${P}.refusals.staleUnread`),
        gone: t(oneLeft ? purchaseOrderReasonKey(order, 'nothingLeft') : `${P}.refusals.moved`),
        outcome: t(`${P}.outcomes.remainderCancelled`),
        landed: t(`${P}.dialogs.cancel.landed`),
      }}
      send={(body) => cancel.mutateAsync({ id: order.id, body })}
      onDone={(answered) =>
        sayPurchaseOrderOutcome(t, t(`${P}.outcomes.remainderCancelled`), answered)
      }
      unread={unread}
      rereading={rereading}
    />
  );
};

// ── Of a purchase request ───────────────────────────────────────────────────

export const CancelPurchaseRequestRemainderDialog = ({
  open,
  onClose,
  request,
  unread,
  rereading,
}: PurchaseRequestActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const cancel = useCancelPurchaseRequestRemainder();
  const quantity = (qty: number): string => formatNumber(qty, locale);
  const rows = request.lines.map((line): RemainderRow => {
    const itemName = localized(line.itemName, locale);
    const left = requestLineLeft(line);
    return {
      lineId: line.lineId,
      left,
      cancelled: line.cancelledQty,
      itemName,
      itemCode: line.itemCode,
      facts: [
        `${t(`${REQUEST}.lines.qty`)}: ${quantity(line.qty)}`,
        ...(line.unitName === null
          ? []
          : [`${t(`${REQUEST}.lines.unit`)}: ${localized(line.unitName, locale)}`]),
        ...(line.cancelledQty === 0
          ? []
          : [`${t(`${REQUEST}.lines.cut`)}: ${quantity(line.cancelledQty)}`]),
        `${t(`${REQUEST}.lines.ordered`)}: ${quantity(line.orderedQty)}`,
        // Not what the record calls remaining, which counts what the orders hold.
        `${t(`${REQUEST}.sourcing.stillToBuy`)}: ${quantity(left)}`,
      ],
      boxOf: itemName,
    };
  });
  return (
    <RemainderDialog
      open={open}
      onClose={onClose}
      of="request"
      record={request}
      rows={rows}
      all
      leavesNothing={() => null}
      issued={false}
      words={{
        title: t(`${REQUEST}.acts.cancelRemainder`),
        body: t(`${REQUEST}.dialogs.cancelRemainder.body`),
        reason: t(`${REQUEST}.fields.remainderCancelReason`),
        stale: t(`${REQUEST}.refusals.stale`),
        staleUnread: t(`${REQUEST}.refusals.staleUnread`),
        gone: t(`${REQUEST}.refusals.${remainderGoneFor(request)}`),
        outcome: t(`${REQUEST}.outcomes.remainderCancelled`),
        landed: t(`${REQUEST}.dialogs.cancelRemainder.landed`),
      }}
      send={(body) => cancel.mutateAsync({ id: request.id, body })}
      onDone={(answered) =>
        sayRequestOutcome(t, t(`${REQUEST}.outcomes.remainderCancelled`), answered)
      }
      unread={unread}
      rereading={rereading}
    />
  );
};

// ── Of a material request ───────────────────────────────────────────────────

export const CancelMaterialRequestRemainderDialog = ({
  open,
  onClose,
  request,
  unread,
  rereading,
}: MaterialRequestActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const cancel = useCancelMaterialRequestRemainder();
  const quantity = (qty: number): string => formatNumber(qty, locale);
  const listed = actOf(request, 'cancelRemainder')?.permission;
  /** Under which of the two keys it was last listed. */
  const last = useRef(listed);
  if (listed !== undefined) last.current = listed;
  const door = remainderDoorOf(last.current ?? '');
  const rows = request.lines.map((line): RemainderRow => {
    const itemName = localized(line.itemName, locale);
    const left = leftToIssue(line);
    return {
      lineId: line.lineId,
      left,
      cancelled: line.cancelledQty,
      itemName,
      itemCode: line.itemCode,
      facts: [
        `${t(`${REQUEST}.lines.qty`)}: ${quantity(line.qty)}`,
        ...(line.unitName === null
          ? []
          : [`${t(`${REQUEST}.lines.unit`)}: ${localized(line.unitName, locale)}`]),
        ...(line.cancelledQty === 0
          ? []
          : [`${t(`${REQUEST}.lines.cut`)}: ${quantity(line.cancelledQty)}`]),
        `${t(`${MATERIAL}.lines.issued`)}: ${quantity(line.issuedQty)}`,
        `${t(`${MATERIAL}.lines.left`)}: ${quantity(left)}`,
      ],
      boxOf: itemName,
    };
  });
  return (
    <RemainderDialog
      open={open}
      onClose={onClose}
      of="material"
      record={request}
      rows={rows}
      all
      leavesNothing={() => null}
      issued={false}
      words={{
        title: t(remainderActKey(door)),
        ...(door === 'keeper' ? { act: t(`${MATERIAL}.dialogs.cancelRemainder.keeperAct`) } : {}),
        body: t(`${MATERIAL}.dialogs.cancelRemainder.body`),
        reason: t(`${MATERIAL}.fields.remainder.${door}.reason`),
        stale: t(`${REQUEST}.refusals.stale`),
        staleUnread: t(`${REQUEST}.refusals.staleUnread`),
        gone: t(materialRemainderGoneKey(request)),
        outcome: t(`${REQUEST}.outcomes.remainderCancelled`),
        landed: t(`${REQUEST}.dialogs.cancelRemainder.landed`),
      }}
      send={(body) => cancel.mutateAsync({ id: request.id, body })}
      onDone={(answered) =>
        sayRequestOutcome(t, t(`${REQUEST}.outcomes.remainderCancelled`), answered)
      }
      unread={unread}
      rereading={rereading}
    />
  );
};
