// What is done to a contract or an annex (marketing-module-design §7): sent for approval, taken back,
// decided, opened for editing again, signed, registered, deleted; and a contract ended. A dialog each, with
// its own word on the confirm. The page draws one only for an act the server listed (`acts`).
//
// Each sends the version it is given, which whoever draws it holds as it was when the dialog opened: a
// document that moved behind an open dialog is refused, never acted on unseen. A refusal is said in the
// dialog in the words its details allow (`agreementRefusal`), and one that means the document moved reads
// it again behind the dialog, for a new one to be opened on it.
import { useEffect, useState } from 'react';
import {
  cairoYmd,
  marketingTerminationProblem,
  MARKETING_CONTRACT_PAPER_MAX_MB,
  MARKETING_CLIENT_PAPER_MIMES,
  type ApprovalDecision,
  type Locale,
  type MarketingAgreementAct,
  type MarketingContractDetailDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { FileUpload } from '../../../shared/ui/FileUpload';
import { FormDialog } from '../../../shared/ui/FormDialog';
import { paperTypeAllowed } from '../../../shared/ui/RecordPapers';
import { Field, Input, Textarea } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { type AgreementRef } from '../api/agreements-api';
import {
  useAgreementAct,
  useDeleteAgreement,
  useTerminateContract,
} from '../api/agreements-queries';
import { dayProblemOf } from '../lib/agreement-form';
import { actWordKey } from '../lib/agreement-view';
import { agreementRefusal, dayRefusal } from '../lib/refusals';

const P = 'marketing.agreements';

/** The contracts' bound on a comment and on the reason of an end. */
const REASON_MAX = 1000;

/** The document an act is on: which one, and what its dialog calls it. */
export interface ActedOn {
  of: AgreementRef;
  /** «عقد نقل أموال — MC-00001». */
  about: string;
}

interface ActDialogProps extends ActedOn {
  open: boolean;
  onClose: () => void;
}

/** A refusal in the reader's words, or null when there is none. */
const useRefusalText = (onPriceTable = false): ((failure: unknown) => string | null) => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (failure) => {
    if (failure === null) return null;
    const plainer = agreementRefusal(failure, onPriceTable);
    return plainer === null ? errorMessage(failure, locale) : t(plainer.key, plainer.params);
  };
};

const NOTHING_REQUIRED: [] = [];

export type ConfirmedAct = Extract<
  MarketingAgreementAct,
  'submit' | 'withdraw' | 'reopen' | 'delete'
>;

/** An act that asks nothing but whether it is meant. */
export const ConfirmActDialog = ({
  act,
  open,
  onClose,
  of,
  about,
  onDeleted,
  changesPrices = true,
  onPriceTable = false,
}: ActDialogProps & {
  act: ConfirmedAct;
  onDeleted?: () => void;
  /** An annex that changes no prices has none to speak of. */
  changesPrices?: boolean;
  /** Asked on the price table's own page, which lists what the table still needs. */
  onPriceTable?: boolean;
}): JSX.Element => {
  const t = useT();
  const refusal = useRefusalText(onPriceTable);
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (open) setFailure(null);
  }, [open]);
  const plain =
    of.kind === 'annex' && !changesPrices && (act === 'submit' || act === 'delete') ? 'Plain' : '';
  const run = useAgreementAct(of.kind);
  const remove = useDeleteAgreement();
  const required = useRequiredFields(NOTHING_REQUIRED, open);
  const confirm = async (): Promise<void> => {
    setFailure(null);
    try {
      if (act === 'delete') await remove.mutateAsync(of);
      else await run.mutateAsync({ of, act });
      toast.success(t(`${P}.done.${act}`));
      onClose();
      if (act === 'delete') onDeleted?.();
    } catch (error) {
      setFailure(error);
    }
  };
  return (
    <FormDialog
      mark="marketing"
      open={open}
      onClose={onClose}
      title={t(`${P}.acts.${act}`)}
      description={about}
      required={required}
      onSave={confirm}
      busy={run.isPending || remove.isPending}
      error={refusal(failure)}
      saveLabel={t(`${P}.acts.${act}`)}
      saveVariant={act === 'delete' ? 'danger' : 'primary'}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t(`${P}.confirm.${act}.${of.kind}${plain}`)}
      </p>
    </FormDialog>
  );
};

/** Approve or reject, a rejection saying why. */
export const DecideDialog = ({ open, onClose, of, about }: ActDialogProps): JSX.Element => {
  const t = useT();
  const refusal = useRefusalText();
  const [decision, setDecision] = useState<ApprovalDecision | null>(null);
  const [comment, setComment] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (!open) return;
    setDecision(null);
    setComment('');
    setFailure(null);
  }, [open]);
  const run = useAgreementAct(of.kind);
  const rejecting = decision === 'rejected';
  const words = t(rejecting ? `${P}.decide.reason` : `${P}.decide.comment`);
  const required = useRequiredFields(
    [
      { key: 'decision', label: t(`${P}.decide.decision`), ok: decision !== null },
      { key: 'comment', label: words, ok: !rejecting || comment.trim() !== '' },
    ],
    open,
  );
  const save = async (): Promise<void> => {
    if (decision === null) return;
    setFailure(null);
    try {
      await run.mutateAsync({
        of,
        act: 'decide',
        decision,
        comment: comment.trim() === '' ? null : comment.trim(),
      });
      toast.success(t(`${P}.done.${decision}`));
      onClose();
    } catch (error) {
      setFailure(error);
    }
  };
  return (
    <FormDialog
      mark="marketing"
      open={open}
      onClose={onClose}
      title={t(`${P}.acts.decide`)}
      description={about}
      required={required}
      onSave={save}
      busy={run.isPending}
      error={refusal(failure)}
      saveLabel={t(
        decision === null ? `${P}.acts.decide` : rejecting ? 'common.reject' : 'common.approve',
      )}
      saveVariant={rejecting ? 'danger' : 'primary'}
    >
      <Field label={t(`${P}.decide.decision`)} required missing={required.isMissing('decision')}>
        {/* A choice of one of two, as Administrative Affairs' decision writes it. */}
        <div
          role="radiogroup"
          aria-label={t(`${P}.decide.decision`)}
          className="inline-flex overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
        >
          {(['approved', 'rejected'] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              role="radio"
              aria-checked={decision === choice}
              data-decision={choice}
              onClick={() => setDecision(choice)}
              className={`px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40 ${
                decision === choice
                  ? 'bg-brand-600 text-white dark:bg-brand-500'
                  : 'bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {t(choice === 'approved' ? 'common.approve' : 'common.reject')}
            </button>
          ))}
        </div>
      </Field>
      <Field label={words} required={rejecting} missing={required.isMissing('comment')}>
        <Textarea
          dir="auto"
          rows={3}
          maxLength={REASON_MAX}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
};

/** The signed copy and its day: after the approval, or — registering — in place of it (§7.2). */
export const ActivateDialog = ({
  how,
  open,
  onClose,
  of,
  about,
}: ActDialogProps & { how: 'sign' | 'register' }): JSX.Element => {
  const t = useT();
  const refusal = useRefusalText();
  const [signedOn, setSignedOn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [wrongType, setWrongType] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  // The picker keeps its own list: a fresh one per opening, and after a refused file.
  const [picker, setPicker] = useState(0);
  useEffect(() => {
    if (!open) return;
    setSignedOn('');
    setFile(null);
    setWrongType(false);
    setFailure(null);
    setPicker((n) => n + 1);
  }, [open]);
  const run = useAgreementAct(of.kind);
  const today = cairoYmd(new Date());
  const required = useRequiredFields(
    [
      { key: 'signedOn', label: t(`${P}.fields.signedOn`), ok: signedOn !== '' },
      { key: 'file', label: t(`${P}.sign.file`), ok: file !== null },
    ],
    open,
  );
  const pick = (files: File[]): void => {
    const picked = files[0] ?? null;
    const wrong = picked !== null && !paperTypeAllowed(MARKETING_CLIENT_PAPER_MIMES, picked);
    setWrongType(wrong);
    setFile(wrong ? null : picked);
    if (wrong) setPicker((n) => n + 1);
  };
  const day =
    signedOn > today
      ? dayProblemOf('signedOn', { field: 'signedOn', problem: 'inFuture' })
      : dayProblemOf('signedOn', dayRefusal(failure));
  const save = async (): Promise<void> => {
    if (file === null || signedOn > today) return;
    setFailure(null);
    try {
      await run.mutateAsync({
        of,
        act: 'activate',
        how: how === 'sign' ? 'signing' : 'registration',
        signedOn,
        file,
      });
      toast.success(t(`${P}.done.${how}`));
      onClose();
    } catch (error) {
      setFailure(error);
    }
  };
  return (
    <FormDialog
      mark="marketing"
      open={open}
      onClose={onClose}
      title={t(actWordKey(how, of.kind))}
      description={about}
      required={required}
      onSave={save}
      busy={run.isPending}
      error={refusal(failure)}
      saveLabel={t(actWordKey(how, of.kind))}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t(`${P}.confirm.${how}.${of.kind}`)}
      </p>
      <Field
        label={t(`${P}.fields.signedOn`)}
        required
        missing={required.isMissing('signedOn')}
        error={day === undefined ? undefined : t(day)}
      >
        <Input
          type="date"
          dir="ltr"
          className="sm:max-w-xs"
          max={today}
          value={signedOn}
          onChange={(e) => setSignedOn(e.target.value)}
        />
      </Field>
      <Field
        label={t(`${P}.sign.file`)}
        hint={t(`${P}.papers.fileHint`)}
        required
        missing={required.isMissing('file')}
        error={wrongType ? t(`${P}.papers.wrongType`) : undefined}
      >
        <FileUpload
          key={picker}
          accept={MARKETING_CLIENT_PAPER_MIMES.join(',')}
          maxSizeMb={MARKETING_CONTRACT_PAPER_MAX_MB}
          onFiles={pick}
          disabled={run.isPending}
        />
      </Field>
    </FormDialog>
  );
};

/** The last day a contract covers, and why; again on an ended one, to correct them. */
export const TerminateDialog = ({
  open,
  onClose,
  contract,
}: {
  open: boolean;
  onClose: () => void;
  contract: MarketingContractDetailDto;
}): JSX.Element => {
  const t = useT();
  const refusal = useRefusalText();
  const [lastDay, setLastDay] = useState('');
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (!open) return;
    setLastDay(contract.terminatedOn ?? '');
    setReason(contract.terminationReason ?? '');
    setFailure(null);
  }, [open]);
  const terminate = useTerminateContract();
  const required = useRequiredFields(
    [
      { key: 'lastDay', label: t(`${P}.terminate.lastDay`), ok: lastDay !== '' },
      { key: 'reason', label: t(`${P}.terminate.reason`), ok: reason.trim() !== '' },
    ],
    open,
  );
  const problem = lastDay === '' ? null : marketingTerminationProblem(lastDay, contract);
  const day =
    dayProblemOf('terminatedOn', problem) ?? dayProblemOf('terminatedOn', dayRefusal(failure));
  const save = async (): Promise<void> => {
    if (problem !== null) return;
    setFailure(null);
    try {
      await terminate.mutateAsync({
        id: contract.id,
        body: { terminatedOn: lastDay, reason: reason.trim(), version: contract.version },
      });
      toast.success(t(`${P}.done.terminate`));
      onClose();
    } catch (error) {
      setFailure(error);
    }
  };
  const again = contract.status === 'terminated';
  return (
    <FormDialog
      mark="marketing"
      open={open}
      onClose={onClose}
      title={t(again ? `${P}.terminate.correct` : `${P}.acts.terminate`)}
      description={`${contract.title} — ${contract.code}`}
      required={required}
      onSave={save}
      busy={terminate.isPending}
      error={refusal(failure)}
      saveLabel={t(again ? 'common.save' : `${P}.acts.terminate`)}
      saveVariant={again ? 'primary' : 'danger'}
    >
      <Field
        label={t(`${P}.terminate.lastDay`)}
        hint={t(`${P}.terminate.lastDayHint`)}
        required
        missing={required.isMissing('lastDay')}
        error={day === undefined ? undefined : t(day)}
      >
        <Input
          type="date"
          dir="ltr"
          className="sm:max-w-xs"
          value={lastDay}
          onChange={(e) => setLastDay(e.target.value)}
        />
      </Field>
      <Field label={t(`${P}.terminate.reason`)} required missing={required.isMissing('reason')}>
        <Textarea
          dir="auto"
          rows={3}
          maxLength={REASON_MAX}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
};
