// Screening details: applicant link, status, the notes timeline (with an add-note form while
// pending), the decision read-out, and the Accept/Reject actions — all permission-gated and
// version-checked.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { type ScreeningOutcome } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { ActorById, useDirectoryPage } from '../../../../../platform/directory';
import { useAppSelector } from '../../../../../store';
import { Can, useCan } from '../../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../../../shared/ui/Card';
import { Button } from '../../../../../shared/ui/Button';
import { Field, Textarea, FormActions } from '../../../../../shared/ui/form';
import { Timeline, type TimelineEntry } from '../../../../../shared/ui/Timeline';
import { LoadingState } from '../../../../../shared/ui/states/LoadingState';
import { ErrorState } from '../../../../../shared/ui/states/ErrorState';
import { EmptyState } from '../../../../../shared/ui/states/EmptyState';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { formatDateTime } from '../../../../../shared/lib/format';
import { ScreeningStatusBadge } from '../components/ScreeningStatusBadge';
import { DecideDialog } from '../components/DecideDialog';
import { ApplicantLifecycleActions } from '../../applicants/components/ApplicantLifecycleActions';
import { useInterviewStages, useStartInterview } from '../../interviews/api/interview-queries';
import { PlayIcon } from '../../../../../shared/ui/icons';
import { CandidateTimeline } from '../../timeline/components/CandidateTimeline';
import { ApplicationHistoryCard } from '../../past-applications/components/ApplicationHistoryCard';
import { useApplicant } from '../../applicants/api/applicant-queries';
import { RecommendationCard } from '../../shared/RecommendationCard';
import { useAddScreeningNote, useScreening } from '../api/screening-queries';
import { ApplicantStepBar } from '../../shared/ApplicantStepBar';
import { ApplicantFolderDialog } from '../../applicant-documents/components/ApplicantFolderDialog';
import { useApplicantFolder } from '../../applicant-documents/api/applicant-document-queries';
import { FolderIcon } from '../../../../../shared/ui/icons';
import { PurgeApplicantAction } from '../../shared/PurgeApplicantAction';
import { useStageAuthority } from '../../shared/useStageAuthority';
import { LiftRejectionDialog, type LiftedRejection } from '../../shared/LiftRejectionDialog';

export const ScreeningDetailPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const can = useCan();
  const { id = '' } = useParams();
  const { data: s, isLoading, isError, error, refetch } = useScreening(id);
  // The candidate carries the placement and its history; the screening record carries neither.
  // Above the guards, like every other hook on this page.
  const { data: candidate } = useApplicant(s?.applicantId ?? '');

  // May this screen still move the candidate? One question, answered by the server (I10) — above
  // the guards below, like every other hook on this page.
  const authority = useStageAuthority(s?.applicantId ?? '');

  const addNote = useAddScreeningNote(id);
  // The candidate's folder — the same one the Applicant documents page opens, where HR can swap a
  // blurred card photo or paper for a clearer one.
  const [folderOpen, setFolderOpen] = useState(false);
  const { data: folder } = useApplicantFolder(folderOpen ? (s?.applicantId ?? '') : '');
  const [note, setNote] = useState('');
  const [decide, setDecide] = useState<ScreeningOutcome | null>(null);
  const [editDecide, setEditDecide] = useState<ScreeningOutcome | null>(null);
  const [lift, setLift] = useState<LiftedRejection | null>(null);
  // Interviews are not scheduled — they are started. Starting opens the first round now and lands
  // on it, with the candidate's file and the evaluation on the page.
  const navigate = useNavigate();
  const { data: stages } = useInterviewStages();
  const startInterview = useStartInterview();
  const firstStage = [...(stages ?? [])].filter((st) => st.active).sort((a, b) => a.order - b.order)[0];
  // One request for everyone this page mentions. Above the guards below, because a hook runs on
  // every render or on none — and the first render of this page has no data yet.
  useDirectoryPage([...(s?.notes ?? []).map((n) => n.by), s?.decision?.decidedBy ?? null]);

  if (isLoading) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  if (isError || s === undefined) {
    return (
      <PageContainer>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </PageContainer>
    );
  }

  const isPending = s.status === 'waiting';
  // The candidate has moved on: the screening keeps its decision, its notes and its files, and
  // offers nothing that would move them back. `بدء المقابلة` goes with the rest — the round it
  // would open is the interview's own business, and the interview page carries that button.
  const readOnly = authority.isPassed(s.id);
  // …but a decision stays correctable while nothing has been built on it (D7): the round the
  // acceptance opened is still untouched. The server applies the same rule, so this button and
  // that refusal cannot drift.
  const correctable = !isPending && authority.isCorrectable(s.id);
  // Changing the rejection that keeps the candidate out brings them back, so it says so.
  const editDecision = (): void => {
    const rejection = authority.state?.rejections.find((r) => r.recordId === s.id);
    if (rejection !== undefined) setLift(rejection);
    else setEditDecide(s.status === 'accepted' ? 'rejected' : 'accepted');
  };

  const submitNote = async (): Promise<void> => {
    if (note.trim() === '') return;
    try {
      await addNote.mutateAsync({ note: note.trim(), version: s.version });
      toast.success(t('screening.notes.added'));
      setNote('');
    } catch {
      // surfaced globally
    }
  };

  const timeline: TimelineEntry[] = s.notes.map((n, i) => ({
    id: `note-${i}`,
    title: n.text,
    meta: formatDateTime(n.at, locale),
    tone: 'neutral',
    actor: <ActorById userId={n.by} />,
  }));
  if (s.decision !== null) {
    const reason = s.decision.reason;
    timeline.push({
      id: 'decision',
      title: s.decision.outcome === 'accepted' ? t('screening.decide.acceptedDone') : t('screening.decide.rejectedDone'),
      meta: formatDateTime(s.decision.decidedAt, locale),
      tone: s.decision.outcome === 'accepted' ? 'success' : 'danger',
      ...(reason === null ? {} : { description: reason }),
    });
  }

  return (
    <PageContainer>
      <PageHeader
        title={t('screening.detail.title', { name: s.applicantName })}
        aside={<ApplicantStepBar applicantId={s.applicantId} viewing="screening" />}
        breadcrumbs={[
          { label: t('recruitment.title'), to: '/' },
          { label: t('recruitment.nav.screening'), to: '/screening' },
          { label: s.applicantName },
        ]}
        actions={
          // The permanent delete sits beside the stage's own actions in BOTH states: a candidate
          // is as erasable before a screening decision as after one, and the branch below is about
          // the screening, not about them.
          <div className="flex flex-wrap items-center gap-1.5">
            <PurgeApplicantAction
              applicantId={s.applicantId}
              applicantCode={s.applicantCode}
              applicantName={s.applicantName}
            />
          {readOnly ? (
            <>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {t('recruitment.stage.readOnly')}
              </span>
              {correctable && (
                <Can permission="screening.decide">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={editDecision}
                  >
                    {t('screening.actions.editDecision')}
                  </Button>
                </Can>
              )}
            </>
          ) : isPending ? (
            <Can permission="screening.decide">
              <Button size="sm" variant="secondary" onClick={() => setDecide('accepted')}>{t('screening.actions.accept')}</Button>
              <Button size="sm" variant="danger" onClick={() => setDecide('rejected')}>{t('screening.actions.reject')}</Button>
            </Can>
          ) : (
            <>
              {s.status === 'accepted' && firstStage !== undefined && (
                <Can permission="interview.create">
                  <Button
                    size="sm"
                    leftIcon={<PlayIcon className="h-4 w-4" />}
                    loading={startInterview.isPending}
                    onClick={() =>
                      void startInterview
                        .mutateAsync({ applicantId: s.applicantId, stageId: firstStage.id, interviewerIds: [] })
                        .then((iv) => navigate(`/interviews/${iv.id}`))
                        .catch(() => undefined)
                    }
                  >
                    {t('interviews.actions.startInterview')}
                  </Button>
                </Can>
              )}
              <Can permission="screening.decide">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={editDecision}
                >
                  {t('screening.actions.editDecision')}
                </Button>
              </Can>
            </>
          )}
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link to={`/applicants/${s.applicantId}`} className="text-sm font-medium text-brand-600 hover:underline">
          {s.applicantName}
        </Link>
        <ScreeningStatusBadge status={s.status} />
        <Can permission="applicantDocument.view">
          <Button size="sm" leftIcon={<FolderIcon className="h-4 w-4" />} onClick={() => setFolderOpen(true)}>
            {t('applicantFile.openFolder')}
          </Button>
        </Can>
        <span className="ms-auto">
          <ApplicantLifecycleActions applicantId={s.applicantId} showWithdrawnHint />
        </span>
      </div>

      <ApplicationHistoryCard applicantId={s.applicantId} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {/* Screening keeps no recommendation of its own, so the card is the suggest action and
              the history — which is exactly the feature here. */}
          <RecommendationCard
            applicant={candidate ?? null}
            currentLabel={candidate?.placementLabel ?? s.placementLabel}
            source="screening"
            sourceRef={{ entityType: 'screening', entityId: s.id }}
          />
          <Card>
            <CardHeader title={t('screening.notes.title')} />
            <CardBody>
              {timeline.length === 0 ? (
                <EmptyState title={t('screening.notes.empty')} />
              ) : (
                <Timeline entries={timeline} />
              )}
            </CardBody>
          </Card>

          {isPending && can('screening.edit') && (
            <Card>
              <CardHeader title={t('screening.notes.add')} />
              <CardBody>
                <Field label={t('screening.notes.note')} required>
                  <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
                </Field>
                <FormActions>
                  <Button loading={addNote.isPending} disabled={note.trim() === ''} onClick={() => void submitNote()}>
                    {t('screening.notes.submit')}
                  </Button>
                </FormActions>
              </CardBody>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title={t('screening.detail.summary')} />
            <CardBody>
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-xs text-slate-400">{t('screening.columns.status')}</dt>
                  <dd className="mt-1"><ScreeningStatusBadge status={s.status} /></dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">{t('screening.detail.applicant')}</dt>
                  <dd className="mt-1">
                    <Link to={`/applicants/${s.applicantId}`} className="text-sm text-brand-600 hover:underline">
                      {s.applicantName}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">{t('screening.columns.created')}</dt>
                  <dd className="mt-1 text-slate-700 dark:text-slate-200">{formatDateTime(s.createdAt, locale)}</dd>
                </div>
                {s.decision !== null && (
                  <div>
                    <dt className="text-xs text-slate-400">{t('screening.columns.decided')}</dt>
                    <dd className="mt-1 text-slate-700 dark:text-slate-200">{formatDateTime(s.decision.decidedAt, locale)}</dd>
                  </div>
                )}
              </dl>
            </CardBody>
          </Card>
        </div>
      </div>

      {/* THE recruitment history (I5) — every stage writes here, every screen reads here. */}
      <div className="mt-6">
        <CandidateTimeline applicantId={s.applicantId} />
      </div>

      {folderOpen && (
        <ApplicantFolderDialog folder={folder ?? null} onClose={() => setFolderOpen(false)} />
      )}
      {decide !== null && (
        <DecideDialog open onClose={() => setDecide(null)} outcome={decide} screeningId={s.id} version={s.version} />
      )}
      {editDecide !== null && (
        <DecideDialog open edit onClose={() => setEditDecide(null)} outcome={editDecide} screeningId={s.id} version={s.version} />
      )}
      {lift !== null && (
        <LiftRejectionDialog
          applicantId={s.applicantId}
          rejection={lift}
          onClose={() => setLift(null)}
        />
      )}
    </PageContainer>
  );
};
