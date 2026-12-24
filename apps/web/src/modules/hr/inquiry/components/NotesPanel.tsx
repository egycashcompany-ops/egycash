// The notes on one person: a new one at the top, then the ones there are, newest first. Each reader
// changes and deletes their own; the server says which those are.
import { useState } from 'react';
import { INQUIRY_NOTE_MAX, type InquiryGroup, type InquiryNoteDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { formatNumber } from '../../../../shared/lib/format';
import { Button } from '../../../../shared/ui/Button';
import { Textarea } from '../../../../shared/ui/form';
import { useAddNote, useEditNote, useRemoveNote } from '../api/inquiry-queries';
import { NoteText } from './NoteText';

/** One text box and what saves it: a new note, or a note being changed. */
const NoteForm = ({
  start = '',
  save,
  saving,
  onSave,
  onCancel,
}: {
  start?: string;
  save: string;
  saving: boolean;
  onSave: (text: string) => void;
  onCancel?: () => void;
}): JSX.Element => {
  const t = useT();
  const [text, setText] = useState(start);
  const written = text.trim();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (written !== '') onSave(written);
      }}
    >
      <Textarea
        rows={2}
        value={text}
        maxLength={INQUIRY_NOTE_MAX}
        // By what is typed; an empty box stays the page's way round, and its hint with it.
        dir={text === '' ? undefined : 'auto'}
        aria-label={t('inquiry.notes.write')}
        placeholder={t('inquiry.notes.write')}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="mt-2 flex justify-end gap-2">
        {onCancel !== undefined && (
          <Button size="sm" variant="secondary" disabled={saving} onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
        <Button size="sm" type="submit" loading={saving} disabled={written === ''}>
          {save}
        </Button>
      </div>
    </form>
  );
};

const Note = ({ note }: { note: InquiryNoteDto }): JSX.Element => {
  const t = useT();
  const [doing, setDoing] = useState<'edit' | 'delete' | null>(null);
  const edit = useEditNote();
  const remove = useRemoveNote();
  if (doing === 'edit') {
    return (
      <li className="py-3">
        <NoteForm
          start={note.text}
          save={t('common.save')}
          saving={edit.isPending}
          onCancel={() => setDoing(null)}
          onSave={(text) =>
            edit.mutate(
              { id: note.id, text, version: note.version },
              { onSuccess: () => setDoing(null) },
            )
          }
        />
      </li>
    );
  }
  return (
    <li className="py-3">
      <NoteText note={note} />
      {note.mine && doing === null && (
        <div className="-mx-3 flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => setDoing('edit')}>
            {t('common.edit')}
          </Button>
          <Button size="sm" variant="ghost-danger" onClick={() => setDoing('delete')}>
            {t('common.delete')}
          </Button>
        </div>
      )}
      {doing === 'delete' && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 px-3 py-2 dark:bg-red-950/40">
          <span className="text-sm font-medium text-red-700 dark:text-red-300">
            {t('inquiry.notes.deleteAsk')}
          </span>
          <span className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={remove.isPending}
              onClick={() => setDoing(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              variant="danger"
              loading={remove.isPending}
              onClick={() => remove.mutate(note.id)}
            >
              {t('common.delete')}
            </Button>
          </span>
        </div>
      )}
    </li>
  );
};

/** «ملاحظات», beside the phases: always open, so nobody has to press anything to read them. */
export const NotesPanel = ({
  group,
  id,
  notes,
}: {
  /** The record whose page is open: a new note is filed on it. */
  group: InquiryGroup;
  id: string;
  notes: readonly InquiryNoteDto[];
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const add = useAddNote(group, id);
  /** Counts the notes saved, so the box under the last one starts empty. */
  const [saved, setSaved] = useState(0);
  return (
    <aside className="iq-panel iq-notes" aria-labelledby="iq-notes">
      <header className="iq-head">
        <h2 id="iq-notes" className="iq-h2">
          {t('inquiry.notes')}
        </h2>
        {notes.length > 0 && <span className="iq-count">{formatNumber(notes.length, locale)}</span>}
      </header>
      <div className="px-5 pb-4 pt-3">
        <NoteForm
          key={saved}
          save={t('inquiry.notes.save')}
          saving={add.isPending}
          onSave={(text) => add.mutate(text, { onSuccess: () => setSaved((n) => n + 1) })}
        />
      </div>
      {notes.length === 0 ? (
        <p className="iq-said py-6 text-center text-sm text-slate-500 dark:text-slate-400">
          {t('inquiry.notes.none')}
        </p>
      ) : (
        <ul className="iq-said divide-y divide-slate-100 dark:divide-slate-800">
          {notes.map((note) => (
            <Note key={note.id} note={note} />
          ))}
        </ul>
      )}
    </aside>
  );
};
