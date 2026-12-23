// «ملاحظات», the last thing on a person's page: how many there are, and the window to read and write them.
import { useState } from 'react';
import { type InquiryGroup, type InquiryNoteDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { formatNumber } from '../../../../shared/lib/format';
import { Button } from '../../../../shared/ui/Button';
import { ChatIcon } from '../../../../shared/ui/icons';
import { NotesDialog } from './NotesDialog';

export const NotesButton = (props: {
  group: InquiryGroup;
  id: string;
  name: string;
  notes: readonly InquiryNoteDto[];
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const [open, setOpen] = useState(false);
  const count = props.notes.length;
  return (
    <div className="flex justify-center">
      <Button leftIcon={<ChatIcon className="h-[18px] w-[18px]" />} onClick={() => setOpen(true)}>
        {t('inquiry.notes')}
        {count > 0 && (
          <span className="rounded-md bg-white/20 px-2 py-0.5 text-[13px] tabular-nums">
            {formatNumber(count, locale)}
          </span>
        )}
      </Button>
      <NotesDialog {...props} open={open} onClose={() => setOpen(false)} />
    </div>
  );
};
