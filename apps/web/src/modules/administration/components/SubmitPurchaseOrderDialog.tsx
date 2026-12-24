// A draft purchase order's submission (P4 plan §4.4, §9.4; P4.W2), a dialog on its record after the
// RFQ's issue (`RfqActionDialogs.tsx`), with what the order's dialogs share
// (`PurchaseOrderActionDialogs.tsx`).
//
// NOTHING IS CHECKED BEFORE THE PRESS. The server judges the whole draft again — its lines against what
// other orders took since, its warehouses, its date, its quotation's last day, and that somebody can
// decide it — and says all that is missing in one answer. The alert names each line by its item, and a
// request by its number too, since the record numbers no line.
//
// THE CHAIN IS NOT SAID HERE. The value picks it, and which one that is belongs to whoever sets the
// policy; a refusal for a chain nobody set names it for them.
//
// A PRESS THE SERVER DID NOT ANSWER may have submitted the order. The record read again says so: the
// dialog closes, and says whether the submission is in this reader's name or another's.
import { useEffect, useMemo, useState } from 'react';
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatMoney, localized } from '../../../shared/lib/format';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useSubmitPurchaseOrder } from '../api/purchase-orders-queries';
import { purchaseOrderActs, stillOrdered } from '../lib/purchase-order-view';
import { maybeStored, orderRefusalAlert } from '../lib/refusals';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { alertOf, awaitsReread, rereadFailed, useClosedWhenActGone } from './act-dialogs';
import { Fact } from './DocumentFacts';
import { isolatedLabel } from './PurchaseRequestAttachments';
import {
  sayPurchaseOrderOutcome,
  type PurchaseOrderActDialogProps,
  type RefusedPress,
} from './PurchaseOrderActionDialogs';

const P = 'administration.purchaseOrders';

type Translate = ReturnType<typeof useT>;

/**
 * The alert's words for a refused submission, or nothing before one. `unread` says that the page still
 * shows what was refused, its re-read having failed (`rereadFailed`).
 */
export const submissionAlert = (
  failure: RefusedPress | null,
  unread: boolean,
  locale: Locale,
  t: Translate,
): string | null => {
  if (failure === null) return null;
  const { error: refused, order } = failure;
  return alertOf(refused, t(`${P}.refusals.${unread ? 'staleUnread' : 'stale'}`), (error) =>
    orderRefusalAlert(error, locale, t, {
      itemName: (index) => {
        const line = order.lines[index];
        return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
      },
      requestNumber: (index, source) => {
        const number = order.lines[index]?.sources[source]?.purchaseRequestNumber ?? null;
        return number === null ? undefined : isolatedLabel(number);
      },
    }),
  );
};

export const SubmitPurchaseOrderDialog = ({
  open,
  onClose,
  order,
  unread,
  rereading,
}: PurchaseOrderActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const submit = useSubmitPurchaseOrder();
  const [failure, setFailure] = useState<RefusedPress | null>(null);
  useEffect(() => {
    if (open) setFailure(null);
  }, [open]);
  const required = useRequiredFields([], open);
  const listed = useMemo(() => ({ availableActions: purchaseOrderActs(order) }), [order]);
  /** A press the server never confirmed, on an order that stands submitted: it landed, or another's did. */
  const mine = order.submittedBy === readerId;
  const landed = failure !== null && stillOrdered(order) && (mine || maybeStored(failure.error));
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    listed,
    'submit',
    t(`${P}.refusals.moved`),
    onClose,
  );
  useEffect(() => {
    if (!open || !landed) return;
    toast.info(
      t(`${P}.outcomes.submitted`),
      t(`${P}.dialogs.submit.${mine ? 'landed' : 'overtaken'}`),
    );
    onClose();
  }, [open, landed]);
  const waits = awaitsReread(failure?.error, failure?.order, order, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await submit.mutateAsync({
        id: order.id,
        body: { version: order.version },
      });
      sayPurchaseOrderOutcome(t, t(`${P}.outcomes.submitted`), answered);
      onClose();
    } catch (error) {
      setFailure({ error, order });
    }
  };
  const money = (amount: number): string => formatMoney(amount, order.currency, locale);

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={t(`${P}.dialogs.submit.title`)}
      required={required}
      onSave={save}
      busy={submit.isPending || waits}
      error={
        waits
          ? null
          : submissionAlert(failure, rereadFailed(unread, failure?.order, order), locale, t)
      }
      saveLabel={t(`${P}.dialogs.submit.confirm`)}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.submit.body`)}</p>
      <dl className="grid gap-x-6 sm:grid-cols-2" data-order-submit-sum="">
        <Fact label={t(`${P}.totals.net`)} value={money(order.netTotal)} />
        <Fact label={t(`${P}.totals.final`)} value={money(order.finalTotal)} />
      </dl>
    </AdministrationDialogFrame>
  );
};
