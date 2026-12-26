// The print of a purchase order that was printed before (P4 plan §8.3, §9.4), a dialog on its record: how
// many papers of record there are and when the last one was, said before one more is counted. The first
// print and a preview ask nothing. The paper itself says nothing of this, but for its copy's number.
//
// A PRINT COUNTS BEFORE THE RECORD SAYS SO (`usePrintsSoFar`). Its answer carries its number, which stands
// until the record is read again; one no answer came to may have been counted, so the next asks first and
// says so.
//
// THE CONFIRM IS THE CLICK THE TAB OPENS IN, so the dialog closes and prints at once, with nothing awaited
// between. What becomes of the print is said by the page, which has the tab.
import { useRef, useState } from 'react';
import {
  PO_PRINTS_RECORD,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderPaperDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatBusinessDateTime, formatNumber } from '../../../shared/lib/format';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { maybeStored } from '../lib/refusals';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { Fact } from './DocumentFacts';

const P = 'administration.purchaseOrders';

/** The papers of record so far, as the page knows them. */
export interface PrintsSoFar {
  count: number;
  /** When the last was printed: null where a print since is not on the record yet, or may not be. */
  lastAt: string | null;
  /** One more may have been counted: no answer came to it, and the record was not read since. */
  unsure: boolean;
}

type PrintedOrder = Pick<
  AdministrationPurchaseOrderDetailDto,
  'lastPrintedAt' | 'printCount' | 'status'
>;

/**
 * The papers of record so far, and `counting`, which a print is sent through. `order` is the record held, and
 * `readAt` the moment it was read: a print that may have been counted is in doubt until the next reading.
 */
export const usePrintsSoFar = (
  order: PrintedOrder | undefined,
  readAt: number,
): PrintsSoFar & {
  counting: (
    send: () => Promise<AdministrationPurchaseOrderPaperDto>,
  ) => Promise<AdministrationPurchaseOrderPaperDto>;
} => {
  const [answered, setAnswered] = useState(0);
  const [doubtedAt, setDoubtedAt] = useState<number | null>(null);
  const lastRead = useRef(readAt);
  lastRead.current = readAt;
  const onRecord = order?.printCount ?? 0;
  const unsure = doubtedAt === readAt;
  return {
    count: Math.max(onRecord, answered),
    lastAt: unsure || answered > onRecord ? null : (order?.lastPrintedAt ?? null),
    unsure,
    counting: async (send) => {
      try {
        const paper = await send();
        if (paper.printNumber !== null) {
          setAnswered((before) => Math.max(before, paper.printNumber ?? 0));
          // Its number counts whatever was in doubt before it.
          setDoubtedAt(null);
        }
        return paper;
      } catch (error) {
        if (order !== undefined && PO_PRINTS_RECORD[order.status] && maybeStored(error))
          setDoubtedAt(lastRead.current);
        throw error;
      }
    },
  };
};

export const PrintOrderDialog = ({
  open,
  onClose,
  prints: { count, lastAt, unsure },
  onPrint,
}: {
  open: boolean;
  onClose: () => void;
  prints: PrintsSoFar;
  /** Opens the tab, so it has to run within the click. */
  onPrint: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const required = useRequiredFields([], open);
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={t(`${P}.acts.print`)}
      required={required}
      onSave={() => {
        onClose();
        onPrint();
      }}
      busy={false}
      error={null}
      saveLabel={t('common.print')}
    >
      {count > 0 && (
        <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.dialogs.print.body`)}</p>
      )}
      {unsure && (
        <p
          role="status"
          data-order-print-unsure=""
          className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          {t(`${P}.dialogs.print.unsure`)}
        </p>
      )}
      <dl className="grid gap-x-6 sm:grid-cols-2" data-order-prints="">
        <Fact label={t(`${P}.fields.printCount`)} value={formatNumber(count, locale)} />
        {lastAt !== null && (
          <Fact
            label={t(`${P}.fields.lastPrintedAt`)}
            value={formatBusinessDateTime(lastAt, locale)}
          />
        )}
      </dl>
    </AdministrationDialogFrame>
  );
};
