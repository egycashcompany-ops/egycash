// A folder's dialogs — its files, its form and its deletion — as one piece, for the two screens that
// open them: the shelf («الملفات»), and the table a folder may open on, whose «ملفات المجلد» button
// shows the very same folder. Which dialog is open lives here, so neither screen repeats how the
// three follow one another: a folder saved while its files are open shows its new name, and one
// deleted closes them first.
import { useState } from 'react';
import { type ComplianceFolderDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useDeleteFolder } from '../api/compliance-queries';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';
import { FolderDialog } from './FolderDialog';
import { FolderFormDialog } from './FolderFormDialog';

export const useFolderDialogs = () => {
  const [open, setOpen] = useState<ComplianceFolderDto | null>(null);
  /** `null` closed; `{ folder: null }` a new folder; `{ folder }` an edit. */
  const [form, setForm] = useState<{ folder: ComplianceFolderDto | null } | null>(null);
  const [removing, setRemoving] = useState<ComplianceFolderDto | null>(null);
  return {
    open,
    form,
    removing,
    show: setOpen,
    create: () => setForm({ folder: null }),
    edit: (folder: ComplianceFolderDto) => setForm({ folder }),
    remove: setRemoving,
    closeForm: () => setForm(null),
  };
};

export const FolderDialogs = ({
  dialogs,
  manager,
  onDeleted,
}: {
  dialogs: ReturnType<typeof useFolderDialogs>;
  manager: boolean;
  /** The folder is gone: a screen that was inside it has nowhere to stay. */
  onDeleted?: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const remove = useDeleteFolder();
  const { open, form, removing } = dialogs;

  const confirmRemove = async (): Promise<void> => {
    if (removing === null) return;
    try {
      await remove.mutateAsync({ id: removing.id, version: removing.version });
      // Closed as the folder goes, before anything reads it again.
      if (open?.id === removing.id) dialogs.show(null);
      toast.success(t('compliance.folder.deleted'));
      onDeleted?.();
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
    dialogs.remove(null);
  };

  const files = removing?.documentCount ?? 0;
  const rows = removing?.tableRows ?? 0;
  return (
    <>
      <FolderDialog
        folder={open}
        onClose={() => dialogs.show(null)}
        onEdit={manager ? dialogs.edit : undefined}
        onDelete={manager ? dialogs.remove : undefined}
      />
      {manager && (
        <FolderFormDialog
          open={form !== null}
          folder={form?.folder ?? null}
          onClose={dialogs.closeForm}
          onSaved={(saved) => {
            if (open?.id === saved.id) dialogs.show(saved);
          }}
        />
      )}
      <ConfirmDeleteDialog
        open={removing !== null}
        title={t('compliance.folder.deleteTitle', { name: removing?.name ?? '' })}
        body={
          rows > 0
            ? t('compliance.folder.deleteBodyRows', { n: files, rows: formatNumber(rows, locale) })
            : t('compliance.folder.deleteBody', { n: files })
        }
        busy={remove.isPending}
        onClose={() => dialogs.remove(null)}
        onConfirm={() => void confirmRemove()}
      />
    </>
  );
};
