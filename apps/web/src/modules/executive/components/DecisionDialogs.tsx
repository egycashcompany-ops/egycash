// The two things done to a request from «بانتظار القرار»: deciding it, and writing its decider a
// note. Deciding goes through the request's own module, by that module's rules; it cannot be taken
// back from here, which is why it is asked about first, and why the dialog says again all that the row
// says of the request.
//
// The dialog can be closed, and opened on another request, while a press is out. The answer to the first is
// then told by a toast that names it, and leaves the other request's dialog as it is.
import { useEffect, useRef, useState } from 'react';
import { type ExecutiveDecisionDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Field, Textarea } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { useAddDecisionNote, useDecide } from '../api/executive-queries';
import { decisionInFull, decisionName } from '../lib/decision-view';
import { refusalText } from '../lib/refusal';
import { ExecutiveDialogFrame } from './ExecutiveDialogFrame';

export interface PendingDecision {
  request: ExecutiveDecisionDto;
  decision: 'approved' | 'rejected';
}

/** Whether the dialog is still open on what was pressed, once its answer comes. */
const useStillAsked = <T extends object>(asked: T | null): ((pressed: T) => boolean) => {
  const now = useRef<T | null>(asked);
  useEffect(() => {
    now.current = asked;
    return () => {
      now.current = null;
    };
  }, [asked]);
  return (pressed) => now.current === pressed;
};

export const DecideDialog = ({
  pending,
  onClose,
}: {
  /** Null while closed. */
  pending: PendingDecision | null;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const decide = useDecide();
  const [comment, setComment] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  const stillAsked = useStillAsked(pending);
  useEffect(() => {
    setComment('');
    setRefusal(null);
  }, [pending]);

  const rejecting = pending?.decision === 'rejected';
  const label = t(rejecting ? 'executive.decide.reason' : 'executive.decide.comment');
  const required = useRequiredFields(
    [{ key: 'comment', label, ok: !rejecting || comment.trim() !== '' }],
    pending,
  );

  const submit = async (): Promise<void> => {
    if (pending === null) return;
    const { request, decision } = pending;
    try {
      await decide.mutateAsync({
        ref: request,
        body: {
          decision,
          comment: comment.trim() === '' ? null : comment.trim(),
          version: request.version,
        },
      });
      const done = t(`executive.decide.done.${decision}`);
      if (stillAsked(pending)) {
        toast.success(done);
        onClose();
      } else toast.success(done, decisionName(t, locale, request));
    } catch (error) {
      const refused = refusalText(t, locale, error, 'executive.decide.moved');
      if (stillAsked(pending)) setRefusal(refused);
      else toast.error(decisionName(t, locale, request), refused);
    }
  };

  return (
    <ExecutiveDialogFrame
      open={pending !== null}
      onClose={onClose}
      title={t(rejecting ? 'common.reject' : 'common.approve')}
      {...(pending === null ? {} : { description: decisionInFull(t, locale, pending.request) })}
      required={required}
      onSave={submit}
      busy={decide.isPending}
      error={refusal}
      saveLabel={t(rejecting ? 'common.reject' : 'common.approve')}
      danger={rejecting}
    >
      <Field
        label={label}
        htmlFor="decision-comment"
        required={rejecting}
        missing={required.isMissing('comment')}
      >
        <Textarea
          id="decision-comment"
          rows={3}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </Field>
    </ExecutiveDialogFrame>
  );
};

export const DecisionNoteDialog = ({
  request,
  onClose,
}: {
  /** Null while closed. */
  request: ExecutiveDecisionDto | null;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const addNote = useAddDecisionNote();
  const [note, setNote] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  const stillAsked = useStillAsked(request);
  useEffect(() => {
    setNote('');
    setRefusal(null);
  }, [request]);
  const required = useRequiredFields(
    [{ key: 'note', label: t('executive.note.text'), ok: note.trim() !== '' }],
    request,
  );

  const submit = async (): Promise<void> => {
    if (request === null) return;
    try {
      await addNote.mutateAsync({ ref: request, note: note.trim() });
      if (stillAsked(request)) {
        toast.success(t('executive.note.sent'));
        onClose();
      } else toast.success(t('executive.note.sent'), decisionName(t, locale, request));
    } catch (error) {
      const refused = refusalText(t, locale, error, 'executive.decide.moved');
      if (stillAsked(request)) setRefusal(refused);
      else toast.error(decisionName(t, locale, request), refused);
    }
  };

  return (
    <ExecutiveDialogFrame
      open={request !== null}
      onClose={onClose}
      title={t('executive.note.title')}
      {...(request === null ? {} : { description: decisionInFull(t, locale, request) })}
      required={required}
      onSave={submit}
      busy={addNote.isPending}
      error={refusal}
      saveLabel={t('executive.note.send')}
    >
      <Field
        label={t('executive.note.text')}
        htmlFor="decision-note"
        required
        missing={required.isMissing('note')}
        hint={t('executive.note.hint')}
      >
        <Textarea
          id="decision-note"
          rows={3}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
    </ExecutiveDialogFrame>
  );
};
