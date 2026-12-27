// The short-close of a purchase order (P5 plan §9.4, P5.W5b): the act that ends one goods came on, whose
// cancel is gone since a receipt was posted. All that is still to come is cancelled and goes back to its
// requests, and the order closes. After the cancel's dialog (`PurchaseOrderActionDialogs.tsx`), which
// shares its notices and its words, on the row of the cancel of a part (`OrderLineFacts.tsx`).
//
// IT ASKS WHY, AND NO TICK: its first sentence says that the rest will not arrive, which is what the
// cancels' tick has the reader say.
//
// IT LISTS WHAT IS STILL TO COME, by the order as it now stands. The last receipt may be posted while it
// is open, which closes the order: nothing is left to list, and it says that the order moved on rather
// than offer a confirm that can only be refused.
//
// IT OPENS ON ITS HEADING: its one box, the reason, stands under the lines, and the focus there would
// scroll what the act does out of sight (`opensOnHeading`).
//
// AN ORDER A RECEIPT CLOSED IS NOT THIS PRESS LANDED, whoever posted it: only a short-close has a reason.
import { useEffect, useState } from 'react';
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { localized } from '../../../shared/lib/format';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { useClosePurchaseOrder } from '../api/purchase-orders-queries';
import { isStaleRefusal, maybeStored, orderRefusalAlert } from '../lib/refusals';
import { orderLineLeft } from '../lib/remainder-form';
import { AdministrationDialogFrame, usePress } from './AdministrationDialogFrame';
import { ReasonField } from './DecideFields';
import { LineFacts, OrderLineStore, orderLineFacts } from './OrderLineFacts';
import {
  ClosedRequestsNotice,
  IssuedNotice,
  actAlert,
  heldByReceipt,
  sayPurchaseOrderOutcome,
  type PurchaseOrderActDialogProps,
  type RefusedPress,
} from './PurchaseOrderActionDialogs';
import {
  awaitsReread,
  useClosedWhenActGone,
  useClosedWhenLanded,
  useRefusedPress,
} from './act-dialogs';

const P = 'administration.purchaseOrders';

export const ClosePurchaseOrderDialog = ({
  open,
  onClose,
  order,
  unread,
  rereading,
}: PurchaseOrderActDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const close = useClosePurchaseOrder();
  const [sending, press] = usePress();
  const [reason, setReason] = useState('');
  const title = t(`${P}.dialogs.close.title`);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: order.number },
    ({ error }) => orderRefusalAlert(error, locale, t),
    () => setReason(reason),
  );
  useEffect(() => {
    if (open) return;
    // A moved version sends the reader to the page and back here: what they typed waits for them.
    if (!isStaleRefusal(failure?.error)) setReason('');
  }, [open]);
  const required = useRequiredFields(
    [{ key: 'reason', label: t(`${P}.fields.closeReason`), ok: reason.trim() !== '' }],
    open,
  );
  /** A press the server never confirmed, on an order that stands ended short: it landed, or another's did. */
  const mine = order.closedByUserId === readerId;
  const landed =
    failure !== null &&
    order.status === 'closed' &&
    order.closeReason !== null &&
    (mine || maybeStored(failure.error));
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    order,
    'close',
    heldByReceipt(failure, order, locale, t) ?? t(`${P}.refusals.moved`),
    onClose,
  );
  useClosedWhenLanded(
    open,
    landed,
    t(`${P}.outcomes.closed`),
    t(`${P}.dialogs.close.${mine ? 'landed' : 'overtaken'}`),
    onClose,
  );
  const waits = landed || awaitsReread(failure?.error, failure?.order, order, rereading);
  const toCome = order.lines.filter((line) => orderLineLeft(line) > 0);
  // Not while a press is out, nor once it landed: that press is then what closed the order.
  const nothing = toCome.length === 0 && !sending && !landed;

  const save = (): Promise<void> =>
    press(async () => {
      setFailure(null);
      try {
        const answered = await close.mutateAsync({
          id: order.id,
          body: { version: order.version, reason: reason.trim() },
        });
        sayPurchaseOrderOutcome(t, t(`${P}.outcomes.closed`), answered);
        onClose();
      } catch (error) {
        setFailure({ error, order });
      }
    });

  // The dismiss says «إغلاق», as every act's that ends or cuts an order.
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      size="lg"
      opensOnHeading
      title={title}
      required={required}
      onSave={save}
      busy={sending || waits}
      error={waits ? null : actAlert(failure, unread, order, locale, t)}
      saveLabel={t(`${P}.acts.close`)}
      saveVariant="danger"
      saveDisabled={nothing}
      dismissLabel={t('common.close')}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.close.body`)}</p>
      {order.status === 'issued' && <IssuedNotice words={t(`${P}.dialogs.close.issued`)} />}
      <ClosedRequestsNotice order={order} />
      {nothing ? (
        <p
          role="status"
          data-close-nothing=""
          className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          {t(`${P}.refusals.moved`)}
        </p>
      ) : (
        <ol className="space-y-3">
          {toCome.map((line) => (
            <li
              key={line.lineId}
              data-close-line={line.lineId}
              className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
            >
              <LineFacts
                itemName={localized(line.itemName, locale)}
                itemCode={line.itemCode}
                facts={orderLineFacts(line, locale, t)}
                store={<OrderLineStore line={line} />}
              />
            </li>
          ))}
        </ol>
      )}
      <ReasonField
        label={t(`${P}.fields.closeReason`)}
        value={reason}
        onChange={setReason}
        required
        missing={required.isMissing('reason')}
      />
    </AdministrationDialogFrame>
  );
};
