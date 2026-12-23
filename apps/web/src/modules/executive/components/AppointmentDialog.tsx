// «موعد جديد» — the general manager's appointment, written by the secretariat.
import { useEffect, useState } from 'react';
import { type ExecutiveAppointmentDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Field, Input, Textarea } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { errorMessage } from '../../../shared/lib/errors';
import { useSaveAppointment } from '../api/executive-queries';
import { ExecutiveDialogFrame } from './ExecutiveDialogFrame';

/** An appointment to change, or a new one on a day. */
export type AppointmentDraft =
  { appointment: ExecutiveAppointmentDto } | { appointment: null; day: string };

export const AppointmentDialog = ({
  draft,
  onClose,
  onSaved,
}: {
  /** Null while closed. */
  draft: AppointmentDraft | null;
  onClose: () => void;
  /** The day it was saved on — the page may be showing another. */
  onSaved: (day: string) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const save = useSaveAppointment();
  const [title, setTitle] = useState('');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const [detail, setDetail] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    if (draft === null) return;
    const existing = draft.appointment;
    setTitle(existing?.title ?? '');
    setDay(existing === null ? draft.day : existing.day);
    setTime(existing?.time ?? '');
    setDetail(existing?.detail ?? '');
    setRefusal(null);
  }, [draft]);

  const required = useRequiredFields(
    [
      { key: 'title', label: t('executive.appointment.title'), ok: title.trim() !== '' },
      { key: 'day', label: t('executive.appointment.day'), ok: day !== '' },
      { key: 'time', label: t('executive.appointment.time'), ok: time !== '' },
    ],
    draft,
  );

  const submit = async (): Promise<void> => {
    if (draft === null) return;
    const said = {
      title: title.trim(),
      day,
      time,
      detail: detail.trim() === '' ? null : detail.trim(),
    };
    try {
      await save.mutateAsync(
        draft.appointment === null
          ? { create: said }
          : { id: draft.appointment.id, update: { ...said, version: draft.appointment.version } },
      );
      toast.success(t('executive.appointment.saved'));
      onSaved(day);
      onClose();
    } catch (error) {
      setRefusal(errorMessage(error, locale));
    }
  };

  return (
    <ExecutiveDialogFrame
      open={draft !== null}
      onClose={onClose}
      title={t(
        draft === null || draft.appointment === null
          ? 'executive.appointment.new'
          : 'executive.appointment.edit',
      )}
      required={required}
      onSave={submit}
      busy={save.isPending}
      error={refusal}
    >
      <Field
        label={t('executive.appointment.title')}
        htmlFor="appointment-title"
        required
        missing={required.isMissing('title')}
      >
        <Input
          id="appointment-title"
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('executive.appointment.day')}
          htmlFor="appointment-day"
          required
          missing={required.isMissing('day')}
        >
          <Input
            id="appointment-day"
            type="date"
            dir="ltr"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </Field>
        <Field
          label={t('executive.appointment.time')}
          htmlFor="appointment-time"
          required
          missing={required.isMissing('time')}
        >
          <Input
            id="appointment-time"
            type="time"
            dir="ltr"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </Field>
      </div>
      <Field label={t('executive.appointment.detail')} htmlFor="appointment-detail">
        <Textarea
          id="appointment-detail"
          rows={2}
          maxLength={500}
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
        />
      </Field>
    </ExecutiveDialogFrame>
  );
};
