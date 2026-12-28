// What is said in amber above a draft goods receipt, each only while it is true (P5 plan §6.12, §9.4): that
// its order takes no more goods, in the words of the page that shows it; that whoever approved the order does
// not post its receipt, and not that they may write one, which their key and the order's status decide;
// another draft of the same order and store; and another receipt of the supplier with the same note number,
// since the same paper may have been entered twice (OD-58). The last two stand in the posting's dialog again
// (P5.W4b).
//
// THEY WARN, AND REFUSE NOTHING, so none holds a button. All of them are of a draft: the server holds each
// back once the receipt has ended, and the page draws them for a draft alone.
//
// A RECEIPT OUT OF THE READER'S REACH IS SAID AND NOT OPENED: its number where it has one, and both causes,
// their permission and the branch chosen in the top bar, for the server does not say which of the two it was;
// with no writer, no day and no link.
//
// ON A FORM A LINK OPENS IN A TAB OF ITS OWN (`apart`), so that nothing typed there is left, and so in the
// posting's dialog; on the record it stays in the same one.
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationGoodsReceiptDraftRefDto,
  type AdministrationGoodsReceiptNoteDto,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatYmd, nameOf } from '../lib/purchase-request-view';
import { isolatedLabel } from './DocumentAttachments';

const P = 'administration.goodsReceipts';

const NOTE =
  'rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200';

/** One sentence, by the mark its page finds it under. */
const Note = ({ of, children }: { of: string; children: ReactNode }): JSX.Element => (
  <p role="note" data-receipt-note={of} className={NOTE}>
    {children}
  </p>
);

/** Who wrote a receipt, for a sentence that names them; null once the account is gone. */
export const writerOf = (writtenBy: LocalizedString | null): string | null => {
  const name = nameOf(writtenBy === null ? null : { displayName: writtenBy });
  return name === null ? null : isolatedLabel(name);
};

/** The way to the receipt a sentence names, in the sentence, so it wraps with it on a phone. */
const OpenReceipt = ({ id, apart }: { id: string; apart: boolean }): JSX.Element => {
  const t = useT();
  return (
    <Link
      to={`/administration/goods-receipts/${id}`}
      {...(apart ? { target: '_blank', rel: 'noreferrer' } : {})}
      className="font-medium underline"
    >
      {t(`${P}.notes.open`)}
    </Link>
  );
};

export const GoodsReceiptNotes = ({
  what,
  mayPost,
  otherDrafts,
  sameNoteReceipts,
  apart = false,
  className = '',
}: Pick<AdministrationGoodsReceiptDetailDto, 'mayPost' | 'otherDrafts' | 'sameNoteReceipts'> & {
  /** That its order takes no more goods, first of all, in the page's own words; null while it does. */
  what: { of: string; words: string } | null;
  /** Whether its links open in a tab of their own: over a form that holds what was typed, or in a dialog. */
  apart?: boolean;
  className?: string;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const draftWords = ({ writtenBy, day }: AdministrationGoodsReceiptDraftRefDto): string => {
    const name = writerOf(writtenBy);
    const on = { day: formatYmd(day, locale) };
    return name === null
      ? t(`${P}.notes.otherDraftOf`, on)
      : t(`${P}.notes.otherDraft`, { name, ...on });
  };
  /** A draft has no number to name it by. */
  const sameNoteWords = ({
    opens,
    number,
    writtenBy,
    day,
  }: AdministrationGoodsReceiptNoteDto): string => {
    const numbered = number === null ? null : { number: isolatedLabel(number) };
    if (!opens || day === null) {
      return numbered === null
        ? t(`${P}.notes.sameNoteDraftClosed`)
        : t(`${P}.notes.sameNoteClosed`, numbered);
    }
    const name = writerOf(writtenBy);
    const on = { day: formatYmd(day, locale) };
    if (name === null) {
      return numbered === null
        ? t(`${P}.notes.sameNoteDraftOf`, on)
        : t(`${P}.notes.sameNoteOf`, { ...numbered, ...on });
    }
    return numbered === null
      ? t(`${P}.notes.sameNoteDraft`, { name, ...on })
      : t(`${P}.notes.sameNote`, { ...numbered, name, ...on });
  };

  /** Null is not known, and says nothing: only whoever approved the order is told they did. */
  const approved = mayPost === false;
  if (what === null && !approved && otherDrafts.length === 0 && sameNoteReceipts.length === 0) {
    return null;
  }
  return (
    <div className={`space-y-2 ${className}`}>
      {what !== null && <Note of={what.of}>{what.words}</Note>}
      {approved && <Note of="approver">{t(`${P}.notes.approver`)}</Note>}
      {otherDrafts.map((draft) => (
        <Note key={draft.id} of="otherDraft">
          {draftWords(draft)} <OpenReceipt id={draft.id} apart={apart} />
        </Note>
      ))}
      {sameNoteReceipts.map((other, i) => (
        // One out of reach has no id, and a draft no number either; the server keeps their order.
        <Note key={other.id ?? other.number ?? i} of="sameNote">
          {sameNoteWords(other)}
          {other.opens && other.id !== null && (
            <>
              {' '}
              <OpenReceipt id={other.id} apart={apart} />
            </>
          )}
        </Note>
      ))}
    </div>
  );
};
