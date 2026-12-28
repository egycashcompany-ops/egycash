// Evaluation detail: the applicant's record for one phase — attached files (upload / remove) and
// the approve/reject decision with reason (editable — re-deciding is audited). Application Number
// only (no names). All mutations permission-gated + version-checked. A rejection removes the
// applicant from the pipeline; correcting it reactivates them.
//
// I5 — the decision history is NOT kept on the evaluation. Every decision and re-decision is on
// the canonical recruitment timeline, which this page renders below.
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { type EvaluationDecision, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Can } from '../../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../../../shared/ui/Card';
import { Button } from '../../../../../shared/ui/Button';
import { Field, Select, Textarea } from '../../../../../shared/ui/form';
import { LoadingState } from '../../../../../shared/ui/states/LoadingState';
import { ErrorState } from '../../../../../shared/ui/states/ErrorState';
import { TrashIcon } from '../../../../../shared/ui/icons';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { formatDateTime, localized, toReaderNumeral } from '../../../../../shared/lib/format';
import { EvaluationStatusBadge } from '../components/EvaluationStatusBadge';
import { useApplicant } from '../../applicants/api/applicant-queries';
import { RecommendationCard } from '../../shared/RecommendationCard';
import { MoveToOfferButton } from '../../applicants/components/MoveToOfferButton';
import { CandidateTimeline } from '../../timeline/components/CandidateTimeline';
import { ApplicantStepBar } from '../../shared/ApplicantStepBar';
import { PurgeApplicantAction } from '../../shared/PurgeApplicantAction';
import { useLiftNote } from '../../shared/LiftRejectionDialog';
import { useStageAuthority } from '../../shared/useStageAuthority';
import { refreshAfterLift } from '../../shared/workflow-cache';
import {
  useDecideEvaluation,
  useEvaluation,
  useRemoveEvaluationFile,
  useUploadEvaluationFile,
} from '../api/evaluation-queries';

export const EvaluationDetailPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { id = '' } = useParams();
  const { data: ev, isLoading, isError, error, refetch } = useEvaluation(id);
  // RW5 — suggesting a placement is an ordinary reassignment, so it needs the
  // candidate's own record (its version and current placement).
  const { data: candidate } = useApplicant(ev?.applicantId ?? '');
  // May this check still move the candidate? Phases are parallel by design — the security check
  // and the medical check are open together — so this asks the server about THIS record rather
  // than about «the current stage», which would have to pick one of them arbitrarily.
  const authority = useStageAuthority(ev?.applicantId ?? '');
  const qc = useQueryClient();
  const liftNote = useLiftNote();
  const decide = useDecideEvaluation(id);
  const uploadFile = useUploadEvaluationFile(id);
  const removeFile = useRemoveEvaluationFile(id);
  const fileInput = useRef<HTMLInputElement>(null);

  const [decision, setDecision] = useState<EvaluationDecision>('approved');
  const [reason, setReason] = useState('');

  if (isLoading) return <LoadingState />;
  if (isError || ev === undefined) return <ErrorState error={error} onRetry={() => void refetch()} />;

  // Past this check: the result, the reason and the attached papers stay, and the decision closes.
  // One endpoint serves the first decision and every correction of it, so hiding the card is the
  // whole of it — and the route refuses the same case for a stale tab.
  const readOnly = authority.isPassed(ev.id);
  // The card serves the first decision AND every correction of it, so it is drawn while either is
  // still allowed: the candidate is at the phase, or nothing has been built on its decision (D7).
  const canDecide = ev.status === 'waiting' ? !readOnly : authority.isCorrectable(ev.id);
  // The server asks why for a rejection and for every change of a decision already taken.
  const needsReason = decision === 'rejected' || ev.status !== 'waiting';
  const standing = authority.state?.rejections ?? [];
  const lifts = decision === 'approved' && standing.some((r) => r.recordId === ev.id);
  const alsoRejectedAt = standing.find((r) => r.recordId !== ev.id);

  const onPickFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return;
    try {
      await uploadFile.mutateAsync({ file, version: ev.version });
      toast.success(t('evaluations.file.uploaded'));
    } catch {
      // surfaced globally
    } finally {
      if (fileInput.current !== null) fileInput.current.value = '';
    }
  };

  const onRemoveFile = async (fileId: string): Promise<void> => {
    try {
      await removeFile.mutateAsync({ fileId, version: ev.version });
      toast.success(t('evaluations.file.removed'));
    } catch {
      // surfaced globally
    }
  };

  const submitDecision = async (): Promise<void> => {
    if (needsReason && reason.trim() === '') {
      toast.error(
        t(
          decision === 'rejected'
            ? 'evaluations.decide.reasonRequired'
            : 'evaluations.decide.editReasonRequired',
        ),
      );
      return;
    }
    try {
      await decide.mutateAsync({
        decision,
        version: ev.version,
        ...(reason.trim() === '' ? {} : { reason: reason.trim() }),
      });
      const back = lifts && refreshAfterLift(qc, ev.applicantId);
      toast.success(t(back ? 'recruitment.rejection.done' : 'evaluations.decide.done'));
      setReason('');
    } catch {
      // surfaced globally
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title={localized(ev.phaseName, locale)}
        aside={<ApplicantStepBar applicantId={ev.applicantId} viewing="evaluation" />}
        breadcrumbs={[
          { label: t('recruitment.title'), to: '/' },
          { label: t('recruitment.nav.evaluations'), to: '/evaluations' },
          { label: ev.applicantName },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <PurgeApplicantAction applicantId={ev.applicantId} applicantCode={ev.applicantCode} applicantName={ev.applicantName} />
            {/* Starting the offer is still HR's call wherever the candidate stands — but not from a
                stage they have left, which is where it used to offer to skip them forward. */}
            {readOnly ? null : <MoveToOfferButton applicantId={ev.applicantId} />}
            {readOnly ? (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {t('recruitment.stage.readOnly')}
              </span>
            ) : null}
            <EvaluationStatusBadge status={ev.status} />
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <RecommendationCard
            applicant={candidate ?? null}
            currentLabel={candidate?.placementLabel ?? ev.placementLabel}
            source="evaluation"
            sourceRef={{ entityType: 'evaluation', entityId: ev.id }}
          />
          {/* Files */}
          <Card>
            <CardHeader
              title={t('evaluations.files.title')}
              actions={
                <Can permission="evaluation.manage">
                  <>
                    <input
                      ref={fileInput}
                      type="file"
                      className="hidden"
                      onChange={(e) => void onPickFile(e.target.files?.[0])}
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={uploadFile.isPending}
                      onClick={() => fileInput.current?.click()}
                    >
                      {t('evaluations.files.upload')}
                    </Button>
                  </>
                </Can>
              }
            />
            <CardBody>
              {ev.files.length === 0 ? (
                <p className="text-sm text-slate-400">{t('evaluations.files.empty')}</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {ev.files.map((f) => (
                    <li key={f.fileId} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-slate-700 dark:text-slate-200" dir="ltr">{f.fileName}</p>
                        <p className="text-xs text-slate-400">{formatDateTime(f.uploadedAt, locale)}</p>
                      </div>
                      <Can permission="evaluation.manage">
                        <button
                          type="button"
                          onClick={() => void onRemoveFile(f.fileId)}
                          className="text-slate-400 hover:text-red-600"
                          aria-label={t('common.remove')}
                        >
                          <TrashIcon className="h-4 w-4" />
                        </button>
                      </Can>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          {/* Decision (editable — re-deciding is audited — while the candidate is still here) */}
          {canDecide ? (
          <Can permission="evaluation.manage">
            <Card>
              <CardHeader title={ev.status === 'waiting' ? t('evaluations.decide.title') : t('evaluations.decide.editTitle')} />
              <CardBody>
                <div className="space-y-4">
                  {lifts && (
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      {liftNote({ kind: 'evaluation', name: ev.phaseName }, alsoRejectedAt)}
                    </p>
                  )}
                  <Field label={t('evaluations.decide.decision')} required>
                    <Select value={decision} onChange={(e) => setDecision(e.target.value as EvaluationDecision)}>
                      <option value="approved">{t('evaluations.status.approved')}</option>
                      <option value="rejected">{t('evaluations.status.rejected')}</option>
                    </Select>
                  </Field>
                  <Field
                    label={t('evaluations.decide.reason')}
                    required={needsReason}
                    hint={needsReason ? undefined : t('offers.form.optional')}
                  >
                    <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} />
                  </Field>
                  <div className="flex justify-end">
                    <Button loading={decide.isPending} onClick={() => void submitDecision()}>
                      {ev.status === 'waiting' ? t('evaluations.decide.submit') : t('evaluations.decide.update')}
                    </Button>
                  </div>
                </div>
              </CardBody>
            </Card>
          </Can>
          ) : null}
        </div>

        {/* Sidebar: summary + decision history */}
        <div className="space-y-6">
          <Card>
            <CardHeader title={t('evaluations.summary.title')} />
            <CardBody>
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-slate-400">{t('evaluations.columns.applicant')}</dt>
                  <dd>
                    <Link to={`/applicants/${ev.applicantId}`} className="text-brand-600 hover:underline">{ev.applicantName}</Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">{t('evaluations.columns.phase')}</dt>
                  <dd>{toReaderNumeral(ev.phaseOrder, locale)}. {localized(ev.phaseName, locale)}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">{t('evaluations.columns.status')}</dt>
                  <dd><EvaluationStatusBadge status={ev.status} /></dd>
                </div>
                {ev.reason !== null && (
                  <div>
                    <dt className="text-slate-400">{t('evaluations.decide.reason')}</dt>
                    <dd className="text-slate-700 dark:text-slate-200">{ev.reason}</dd>
                  </div>
                )}
              </dl>
            </CardBody>
          </Card>

        </div>
      </div>

      {/* THE recruitment history (I5) — every stage writes here, every screen reads here. */}
      <div className="mt-6">
        <CandidateTimeline applicantId={ev.applicantId} />
      </div>
    </PageContainer>
  );
};
