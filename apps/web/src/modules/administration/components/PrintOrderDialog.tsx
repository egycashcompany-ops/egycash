// The print of a document whose paper is one of record, printed before, a dialog on its record: a purchase
// order (P4 plan §8.3, §9.4) or a goods receipt (P5 plan §8.1). It says how many papers there are and when the
// last one was, before one more is counted. The first print and a preview ask nothing. The paper itself says
// nothing of this, but for its copy's number. The words of the count are the order's for both; the title and
// what is said of a paper printed before are each document's own.
//
// A PRINT COUNTS BEFORE THE RECORD SAYS SO (`usePrintsSoFar`). Its answer carries its number, which stands
// until the record is read again; one no answer came to may have been counted, so the next asks first and
// says so.
//
// THE CONFIRM IS THE CLICK THE TAB OPENS IN, so the dialog closes and prints at once, with nothing awaited
// between. What becomes of the print is said by the page, which has the tab.
import { useRef, useState } from 'react';
import { type AdministrationPurchaseOrderDetailDto, type Locale } from '@ecms/contracts';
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

/** What a record says of its papers, an order's and a receipt's alike. */
type Printed = Pick<AdministrationPurchaseOrderDetailDto, 'lastPrintedAt' | 'printCount'>;

/**
 * The papers of record so far, and `counting`, which a print is sent through. `record` is the one held,
 * `counted` whether a print of it is counted as it stands, and `readAt` the moment it was read: a print that
 * may have been counted is in doubt until the next reading.
 */
export const usePrintsSoFar = <TPaper extends { printNumber: number | null }>(
  record: Printed | undefined,
  counted: boolean,
  readAt: number,
): PrintsSoFar & {
  counting(send: () => Promise<TPaper>): Promise<TPaper>;
} => {
  const [answered, setAnswered] = useState(0);
  const [doubtedAt, setDoubtedAt] = useState<number | null>(null);
  const lastRead = useRef(readAt);
  lastRead.current = readAt;
  const onRecord = record?.printCount ?? 0;
  const unsure = doubtedAt === readAt;
  return {
    count: Math.max(onRecord, answered),
    lastAt: unsure || answered > onRecord ? null : (record?.lastPrintedAt ?? null),
    unsure,
    counting: async (send) => {
      try {
        const paper = await send();
        const { printNumber } = paper;
        if (printNumber !== null) {
          setAnswered((before) => Math.max(before, printNumber));
          // Its number counts whatever was in doubt before it.
          setDoubtedAt(null);
        }
        return paper;
      } catch (error) {
        if (counted && maybeStored(error)) setDoubtedAt(lastRead.current);
        throw error;
      }
    },
  };
};

export const PrintOrderDialog = ({
  open,
  onClose,
  title,
  body,
  prints: { count, lastAt, unsure },
  onPrint,
}: {
  open: boolean;
  onClose: () => void;
  /** The act's own words. */
  title: string;
  /** What is said of a document that was printed before. */
  body: string;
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
      title={title}
      required={required}
      onSave={() => {
        onClose();
        onPrint();
      }}
      busy={false}
      error={null}
      saveLabel={t('common.print')}
    >
      {count > 0 && <p className="text-sm text-slate-600 dark:text-slate-300">{body}</p>}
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
