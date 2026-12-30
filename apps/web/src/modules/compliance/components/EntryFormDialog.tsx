// One row of a negative list, entered or changed — the «Form input» of the table. The boxes are the
// list's own columns, in the order its sheet writes them; only the name is required.
//
// WHAT IS SENT IS WHAT CHANGED. An edit names the cells whose text differs, under the version the
// form opened on, so two people correcting two cells of one row do not undo each other. When the
// row moved meanwhile the save is refused, the row is read again, and the form goes on from it as it
// now is with everything typed still in it: the next save is measured against that.
import { useEffect, useId, useState } from 'react';
import {
  COMPLIANCE_LIST_FIELDS,
  ErrorCodes,
  complianceEntryProblems,
  complianceFieldMax,
  complianceNames,
  type ComplianceEntryDto,
  type ComplianceEntryField,
  type ComplianceEntryValues,
  type ComplianceList,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { Field, Input, Textarea } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { getEntry } from '../api/compliance-api';
import { useCreateEntry, useUpdateEntry } from '../api/compliance-queries';
import {
  changedCells,
  fieldLabelKey,
  isProse,
  readsLeftToRight,
  takesLines,
} from '../lib/negative-lists';
import { ComplianceDialogFrame } from './ComplianceDialogFrame';

/** The boxes that say how they are filled. */
const HINTED: ReadonlySet<ComplianceEntryField> = new Set(['nationalId', 'publishedOn']);

export const EntryFormDialog = ({
  open,
  onClose,
  folderId,
  list,
  entry,
}: {
  open: boolean;
  onClose: () => void;
  folderId: string;
  list: ComplianceList;
  /** null → a new row. */
  entry: ComplianceEntryDto | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const id = useId();
  const create = useCreateEntry(folderId);
  const update = useUpdateEntry(folderId);
  /** Only the boxes typed in; every other one shows the row underneath. */
  const [typed, setTyped] = useState<ComplianceEntryValues>({});
  const [base, setBase] = useState<ComplianceEntryDto | null>(entry);
  const [failure, setFailure] = useState<unknown>(null);
  const [dayAsked, setDayAsked] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTyped({});
    setBase(entry);
    setFailure(null);
    setDayAsked(false);
  }, [open, entry]);

  const before = base?.values ?? {};
  const shown = (field: ComplianceEntryField): string => typed[field] ?? before[field] ?? '';
  const required = useRequiredFields(
    [{ key: 'name', label: t(fieldLabelKey(list, 'name')), ok: complianceNames(shown('name')) }],
    open,
  );
  const noDay = complianceEntryProblems(list, { name: 'x', publishedOn: typed.publishedOn }).some(
    ({ problem }) => problem === 'noDay',
  );
  const duplicate =
    failure instanceof ApiError && failure.code === ErrorCodes.COMPLIANCE_ENTRY_DUPLICATE;

  const save = async (): Promise<void> => {
    setFailure(null);
    setDayAsked(true);
    if (noDay) return;
    const cells = changedCells(list, before, typed);
    try {
      if (base === null) await create.mutateAsync({ list, values: cells ?? {} });
      else if (cells !== null) {
        await update.mutateAsync({ id: base.id, body: { values: cells, version: base.version } });
      }
      toast.success(t(base === null ? 'compliance.lists.added' : 'compliance.lists.saved'));
      onClose();
    } catch (error) {
      setFailure(error);
      const moved = error instanceof ApiError && error.code === ErrorCodes.STALE_DOCUMENT;
      if (moved && base !== null) await goOnFrom(base.id);
    }
  };

  /**
   * The row as somebody else left it — asked for by itself, since their change may have moved it off
   * the page or out of the filters behind the form. One deleted meanwhile says so instead.
   */
  const goOnFrom = async (rowId: string): Promise<void> => {
    try {
      const now = await getEntry(folderId, rowId);
      setBase((at) => (at?.id === rowId ? now : at));
    } catch (error) {
      setFailure(error);
    }
  };

  const errorOf = (field: ComplianceEntryField): string | undefined => {
    if (field === 'name' && duplicate) return t('compliance.lists.duplicate');
    if (field === 'publishedOn' && dayAsked && noDay) return t('compliance.lists.noDay');
    return undefined;
  };

  return (
    <ComplianceDialogFrame
      open={open}
      onClose={onClose}
      size="lg"
      title={t(base === null ? 'compliance.lists.addTitle' : 'compliance.lists.editTitle')}
      description={t(`compliance.lists.tab.${list}`)}
      required={required}
      onSave={save}
      busy={create.isPending || update.isPending}
      error={failure === null ? null : errorMessage(failure, locale)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {COMPLIANCE_LIST_FIELDS[list].map((field) => {
          const props = {
            id: `${id}-${field}`,
            value: shown(field),
            maxLength: complianceFieldMax(field),
            onChange: (event: { target: { value: string } }) =>
              setTyped((now) => ({ ...now, [field]: event.target.value })),
            ...(readsLeftToRight(field, shown(field))
              ? { dir: 'ltr' as const }
              : { dir: 'auto' as const }),
          };
          return (
            <Field
              key={field}
              label={t(fieldLabelKey(list, field))}
              htmlFor={props.id}
              required={field === 'name'}
              missing={field === 'name' && required.isMissing('name')}
              hint={HINTED.has(field) ? t(`compliance.lists.hint.${field}`) : undefined}
              error={errorOf(field)}
              {...(field === 'name' || isProse(field) ? { className: 'sm:col-span-2' } : {})}
            >
              {takesLines(field, before[field]) ? (
                <Textarea {...props} rows={isProse(field) ? 4 : 3} />
              ) : (
                <Input {...props} />
              )}
            </Field>
          );
        })}
      </div>
    </ComplianceDialogFrame>
  );
};
