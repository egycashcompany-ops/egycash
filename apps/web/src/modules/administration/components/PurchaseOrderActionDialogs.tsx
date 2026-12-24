// A purchase order's acts, each a dialog on its record (P4 plan §9.4): the cancel of a draft (P4.W1),
// what every one of them shares, and beside it the submission (`SubmitPurchaseOrderDialog.tsx`, P4.W2);
// the others join them with their slices. Written after the RFQ's
// (`RfqActionDialogs.tsx`): opened by a button the record drew from the server's `availableActions`, so
// nothing here asks who may act; handed the LIVE record, so a press after a re-read carries the version
// the order now has; a refusal stays in the dialog, in the reader's words; and a dialog whose act is
// gone closes, saying so (`act-dialogs.ts`).
//
// A DRAFT HOLDS NOTHING, so its cancel gives nothing back, and a draft that never took a number is
// cancelled with no reason. One returned kept its number: it asks why (`purchaseOrderCancelNeedsReason`).
//
// A DRAFT SUBMITTED WHILE THIS IS OPEN IS NOT CANCELLED FROM HERE. The server still lists the cancel,
// but of an order that holds quantities, and would take a press that carries its new version. So the
// dialog closes as soon as the record shows it is no longer a draft, before any press, saying why.
//
// A WRITE MAY ANSWER 204 with no body, to a caller who may cancel orders and not read them: the outcome
// is said and, under it, that the order is out of reach.
import { useEffect, useMemo, useState } from 'react';
import {
  PO_CONTENT_EDITABLE,
  type AdministrationPurchaseOrderDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { Field, Textarea } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useCancelPurchaseOrder } from '../api/purchase-orders-queries';
import { REASON_MAX } from '../lib/purchase-request-form';
import { purchaseOrderActs, purchaseOrderCancelNeedsReason } from '../lib/purchase-order-view';
import { isStaleRefusal } from '../lib/refusals';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { alertOf, awaitsReread, rereadFailed, useClosedWhenActGone } from './act-dialogs';

const P = 'administration.purchaseOrders';

type Translate = ReturnType<typeof useT>;

export interface PurchaseOrderActDialogProps {
  open: boolean;
  onClose: () => void;
  /** The record as it is now — re-read after a stale press, so the next one carries its version. */
  order: AdministrationPurchaseOrderDetailDto;
  /** The record's last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** The record is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

/** A refused press: what refused it, and the record it was made on, whose lines the refusal names. */
export interface RefusedPress {
  error: unknown;
  order: Pick<AdministrationPurchaseOrderDetailDto, 'lines' | 'version'>;
}

/** Says an act's outcome — and, on a 204 (`answered` undefined), that the order is out of reach now. */
export const sayPurchaseOrderOutcome = (t: Translate, outcome: string, answered: unknown): void => {
  if (answered === undefined) toast.success(outcome, t(`${P}.outcomes.gone`));
  else toast.success(outcome);
};

export const CancelPurchaseOrderDialog = ({
  open,
  onClose,
  order,
  unread,
  rereading,
}: PurchaseOrderActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const cancel = useCancelPurchaseOrder();
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<RefusedPress | null>(null);
  useEffect(() => {
    if (!open) return;
    // A moved version sends the reader to the page and back here: what they typed waits for them.
    if (!isStaleRefusal(failure?.error)) setReason('');
    setFailure(null);
  }, [open]);
  // By the live record: a draft submitted and returned while this is open has taken a number, and asks
  // a reason from the re-read on.
  const needsReason = purchaseOrderCancelNeedsReason(order);
  const required = useRequiredFields(
    needsReason
      ? [{ key: 'reason', label: t(`${P}.fields.cancelReason`), ok: reason.trim() !== '' }]
      : [],
    open,
  );
  const listed = useMemo(() => ({ availableActions: purchaseOrderActs(order) }), [order]);
  // Its own cancel ends the draft too, and may be signalled before it is answered.
  const overtaken = (cancel.isIdle || cancel.isError) && !PO_CONTENT_EDITABLE[order.status];
  useClosedWhenActGone(
    open,
    failure ?? (overtaken ? order : null),
    listed,
    'cancel',
    t(`${P}.refusals.moved`),
    onClose,
  );
  const waits = awaitsReread(failure?.error, failure?.order, order, rereading);
  const stale = rereadFailed(unread, failure?.order, order) ? 'staleUnread' : 'stale';

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await cancel.mutateAsync({
        id: order.id,
        body: { version: order.version, ...(needsReason ? { reason: reason.trim() } : {}) },
      });
      sayPurchaseOrderOutcome(t, t(`${P}.outcomes.cancelled`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, order });
    }
  };

  // The dismiss says «إغلاق», so «إلغاء» never stands beside «إلغاء أمر الشراء».
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={t(`${P}.dialogs.cancel.title`)}
      required={required}
      onSave={save}
      busy={cancel.isPending || waits}
      error={
        failure === null || waits
          ? null
          : alertOf(failure.error, t(`${P}.refusals.${stale}`), (error) =>
              errorMessage(error, locale),
            )
      }
      saveLabel={t(`${P}.acts.cancel`)}
      saveVariant="danger"
      dismissLabel={t('common.close')}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.cancel.body`)}</p>
      {needsReason && (
        <Field
          label={t(`${P}.fields.cancelReason`)}
          required
          missing={required.isMissing('reason')}
        >
          <Textarea
            dir="auto"
            rows={3}
            maxLength={REASON_MAX}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      )}
    </AdministrationDialogFrame>
  );
};
