// A note as it is read, on the person's page and on the card: what was written, who wrote it and when.
import { type InquiryNoteDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { cn } from '../../../../shared/lib/cn';
import { formatDate, localized } from '../../../../shared/lib/format';
import { Dotted } from './Dotted';

export const NoteText = ({
  note,
  brief = false,
}: {
  note: InquiryNoteDto;
  /** On a card: the first lines of a long one. */
  brief?: boolean;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  return (
    <>
      <p
        dir="auto"
        className={cn(
          'whitespace-pre-line text-[15px] leading-relaxed text-slate-900 [overflow-wrap:anywhere] dark:text-slate-100',
          brief && 'line-clamp-4',
        )}
      >
        {note.text}
      </p>
      <p className="mt-0.5 text-[13px] text-slate-500 dark:text-slate-400">
        <Dotted
          parts={[
            note.by === null ? null : localized(note.by, locale),
            formatDate(note.at, locale),
            note.editedAt === null ? null : t('inquiry.notes.edited'),
          ]}
        />
      </p>
    </>
  );
};
