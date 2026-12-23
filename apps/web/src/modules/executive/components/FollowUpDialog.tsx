// «متابعة جديدة» — opened blank from the follow-ups page, or from an alert, which gives it its
// title and stays marked as being followed until the follow-up is done.
//
// «المسؤول» is typed, not picked: a follow-up tells nobody anything by itself, and the person may
// have no account. The department is picked, because the list is filtered by it.
import { useEffect, useState } from 'react';
import {
  addDaysYmd,
  cairoYmd,
  type ExecutiveAlertSource,
  type ExecutiveFollowUpDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Field, Input, Textarea } from '../../../shared/ui/form';
import { SearchableSelect } from '../../../shared/ui/SearchableSelect';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { errorMessage } from '../../../shared/lib/errors';
import { localized } from '../../../shared/lib/format';
import { useFollowUpDepartments, useSaveFollowUp } from '../api/executive-queries';
import { refusalText } from '../lib/refusal';
import { ExecutiveDialogFrame } from './ExecutiveDialogFrame';

/** What the dialog opens on: a follow-up to change, or a new one — from an alert or from nothing. */
export type FollowUpDraft =
  | { followUp: ExecutiveFollowUpDto }
  | { followUp: null; title: string; source: ExecutiveAlertSource | null };

const A_WEEK = 7;

export const FollowUpDialog = ({
  draft,
  onClose,
}: {
  /** Null while closed. */
  draft: FollowUpDraft | null;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const departments = useFollowUpDepartments(draft !== null);
  const save = useSaveFollowUp();
  const [title, setTitle] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [responsible, setResponsible] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    if (draft === null) return;
    const existing = draft.followUp;
    setTitle(existing === null ? draft.title : existing.title);
    setDepartmentId(existing?.departmentId ?? '');
    setResponsible(existing?.responsible ?? '');
    setDueOn(existing?.dueOn ?? addDaysYmd(cairoYmd(new Date()), A_WEEK));
    setRefusal(null);
  }, [draft]);

  const required = useRequiredFields(
    [
      { key: 'title', label: t('executive.followUp.title'), ok: title.trim() !== '' },
      { key: 'department', label: t('executive.followUp.department'), ok: departmentId !== '' },
      { key: 'dueOn', label: t('executive.followUp.dueOn'), ok: dueOn !== '' },
    ],
    draft,
  );

  const submit = async (): Promise<void> => {
    if (draft === null) return;
    const said = {
      title: title.trim(),
      departmentId,
      responsible: responsible.trim() === '' ? null : responsible.trim(),
      dueOn,
    };
    try {
      await save.mutateAsync(
        draft.followUp === null
          ? { create: { ...said, source: draft.source } }
          : { id: draft.followUp.id, update: { ...said, version: draft.followUp.version } },
      );
      toast.success(t('executive.followUp.saved'));
      onClose();
    } catch (error) {
      setRefusal(refusalText(t, locale, error, 'executive.followUp.departmentGone'));
    }
  };

  // A department since retired stays readable on a follow-up that names it.
  const own = draft?.followUp ?? null;
  const options = (departments.data ?? []).map((d) => ({
    value: d.id,
    label: localized(d.name, locale),
  }));
  if (
    own !== null &&
    own.departmentName !== null &&
    !options.some((o) => o.value === own.departmentId)
  ) {
    options.push({ value: own.departmentId, label: localized(own.departmentName, locale) });
  }

  return (
    <ExecutiveDialogFrame
      open={draft !== null}
      onClose={onClose}
      title={t(own === null ? 'executive.followUp.new' : 'executive.followUp.edit')}
      required={required}
      onSave={submit}
      busy={save.isPending}
      error={refusal ?? (departments.isError ? errorMessage(departments.error, locale) : null)}
    >
      <Field
        label={t('executive.followUp.title')}
        htmlFor="follow-up-title"
        required
        missing={required.isMissing('title')}
      >
        <Textarea
          id="follow-up-title"
          rows={2}
          maxLength={300}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      <Field
        label={t('executive.followUp.department')}
        htmlFor="follow-up-department"
        required
        missing={required.isMissing('department')}
      >
        <SearchableSelect
          id="follow-up-department"
          value={departmentId}
          onChange={setDepartmentId}
          options={options}
          loading={departments.isPending}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('executive.followUp.responsible')} htmlFor="follow-up-responsible">
          <Input
            id="follow-up-responsible"
            maxLength={120}
            value={responsible}
            onChange={(e) => setResponsible(e.target.value)}
          />
        </Field>
        <Field
          label={t('executive.followUp.dueOn')}
          htmlFor="follow-up-due"
          required
          missing={required.isMissing('dueOn')}
        >
          <Input
            id="follow-up-due"
            type="date"
            dir="ltr"
            value={dueOn}
            onChange={(e) => setDueOn(e.target.value)}
          />
        </Field>
      </div>
    </ExecutiveDialogFrame>
  );
};
