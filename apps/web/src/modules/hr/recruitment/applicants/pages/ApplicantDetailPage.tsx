// Applicant details: identity/contact/preferences/history read-out, attachments, and the
// verify-identity + withdraw actions (permission-gated). Edits open the form route.
//
// «إرجاع إلى مرحلة سابقة» IS NOT IN THE ACTION ROW, and that is the point. It used to sit there
// beside «تعديل», one button away from an ordinary correction, and it is not an ordinary act: it
// supersedes every record made after the stage it returns to, re-opens that stage on a fresh
// attempt, withdraws a live offer on the way and takes the candidate off any check list they had
// been sent out on. So it stands on the STAGE BAR instead — where a reader is already looking at
// which stage the candidate is in — and only for a holder of `applicantReturn.execute`, a
// break-glass key granted to no role. See `ReturnToStageAction` for the placement argument and
// `hr.module.ts` for the key.
import { type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Can, useCan } from '../../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../../../shared/ui/Card';
import { Button } from '../../../../../shared/ui/Button';
import { LoadingState } from '../../../../../shared/ui/states/LoadingState';
import { ErrorState } from '../../../../../shared/ui/states/ErrorState';
import { EditIcon } from '../../../../../shared/ui/icons';
import { CopyIdButton } from '../../../../../shared/ui/CopyIdButton';
import {
  formatDate,
  formatMoney,
  governorateLabel,
  nationalityLabel,
} from '../../../../../shared/lib/format';
import { ApplicantStatusBadge } from '../components/ApplicantStatusBadge';
import { ReferenceChip } from '../components/RefPickers';
import { AttachmentsPanel } from '../components/AttachmentsPanel';
import { NationalIdCardPanel } from '../components/NationalIdCardPanel';
import { ApplicantLifecycleActions } from '../components/ApplicantLifecycleActions';
import { EditRejectionAction } from '../components/EditRejectionAction';
import { ApplicationHistoryCard } from '../../past-applications/components/ApplicationHistoryCard';
import { useApplicant } from '../api/applicant-queries';
import { CandidateTimeline } from '../../timeline/components/CandidateTimeline';
import { ApplicantStepBar } from '../../shared/ApplicantStepBar';
import { ReturnToStageAction } from '../components/ReturnToStageAction';
import { RecommendationCard } from '../../shared/RecommendationCard';
import { PurgeApplicantAction } from '../../shared/PurgeApplicantAction';

const Info = ({ label, children }: { label: string; children: ReactNode }): JSX.Element => (
  <div>
    <dt className="text-xs text-slate-400 dark:text-slate-500">{label}</dt>
    <dd className="mt-1 text-sm text-slate-700 dark:text-slate-200">{children ?? '—'}</dd>
  </div>
);

export const ApplicantDetailPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const navigate = useNavigate();
  const can = useCan();
  const { id = '' } = useParams();
  const { data: a, isLoading, isError, error, refetch } = useApplicant(id);

  if (isLoading) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  if (isError || a === undefined) {
    return (
      <PageContainer>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </PageContainer>
    );
  }

  const gridCls = 'grid grid-cols-2 gap-4 sm:grid-cols-3';

  return (
    <PageContainer>
      <PageHeader
        title={a.fullNameAr}
        aside={
          <div className="flex flex-wrap items-center gap-3">
            <ApplicantStepBar applicantId={a.id} viewing="applicants" />
            <ReturnToStageAction applicant={a} />
          </div>
        }
        breadcrumbs={[
          { label: t('recruitment.title'), to: '/' },
          { label: t('recruitment.nav.applicants'), to: '/applicants' },
          { label: a.fullNameAr },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <PurgeApplicantAction applicantId={a.id} applicantCode={a.code} applicantName={a.fullNameAr} />
            <ApplicantLifecycleActions applicantId={a.id} applicant={a} />
            <EditRejectionAction applicant={a} />
            {a.status === 'new' && (
              <Can permission="applicant.edit">
                <Button size="sm" leftIcon={<EditIcon className="h-4 w-4" />} onClick={() => navigate('edit')}>
                  {t('common.edit')}
                </Button>
              </Can>
            )}
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        {/* The code is searchable and quotable, but it is not this person's name — it lives in the
            tooltip and on the clipboard, never on the page. */}
        <CopyIdButton code={a.code} label={t('applicants.detail.code')} />
        <ApplicantStatusBadge status={a.status} />
        {/* RW4a — the board always shows where the candidate stands TODAY. */}
        {(a.placementLabel.position !== null || a.placementLabel.branch !== null) && (
          <span className="text-sm text-slate-600 dark:text-slate-300">
            {[a.placementLabel.position, a.placementLabel.branch].filter((v) => v !== null).join(' · ')}
          </span>
        )}
      </div>

      <ApplicationHistoryCard applicantId={a.id} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {/* The record where a move is `manual` — no stage made the call. Same card as every
              stage, so the history reads identically wherever you happen to be standing. */}
          <RecommendationCard applicant={a} currentLabel={a.placementLabel} source="manual" />
          <Card>
            <CardHeader title={t('applicants.form.identity')} />
            <CardBody>
              <dl className={gridCls}>
                <Info label={t('applicants.form.fullNameEn')}>{a.fullNameEn}</Info>
                <Info label={t('applicants.form.nationalId')}>
                  <span dir="ltr">{a.nationalIdMasked}</span>
                </Info>
                <Info label={t('applicants.form.nationality')}>{nationalityLabel(a.nationality, locale)}</Info>
                <Info label={t('applicants.detail.birthDate')}>{formatDate(a.birthDate, locale)}</Info>
                <Info label={t('applicants.detail.gender')}>{a.gender === null ? '—' : t(`applicants.gender.${a.gender}`)}</Info>
                <Info label={t('applicants.form.maritalStatus')}>{a.maritalStatus === null ? '—' : t(`applicants.marital.${a.maritalStatus}`)}</Info>
                {a.placeOfBirth !== null && (
                  <Info label={t('applicants.detail.governorate')}>
                    {governorateLabel(a.placeOfBirth, locale)}
                  </Info>
                )}
                {a.religion !== null && <Info label={t('applicants.form.religion')}>{a.religion}</Info>}
                {a.nationalIdExpiry !== null && <Info label={t('applicants.form.nationalIdExpiry')}>{formatDate(a.nationalIdExpiry, locale)}</Info>}
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t('applicants.form.contact')} />
            <CardBody>
              <dl className={gridCls}>
                <Info label={t('applicants.form.primaryPhone')}><span dir="ltr">{a.contact.primaryPhone}</span></Info>
                <Info label={t('applicants.form.secondaryPhone')}><span dir="ltr">{a.contact.secondaryPhone ?? '—'}</span></Info>
                <Info label={t('applicants.form.email')}><span dir="ltr">{a.contact.email ?? '—'}</span></Info>
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t('applicants.form.preferences')} />
            <CardBody>
              <dl className={gridCls}>
                <Info label={t('applicants.form.expectedSalary')}>
                  {a.expectedSalary === null ? '—' : formatMoney(a.expectedSalary.amount, a.expectedSalary.currency, locale)}
                </Info>
                <Info label={t('applicants.form.earliestStart')}>{formatDate(a.earliestStartDate, locale)}</Info>
                <Info label={t('applicants.detail.willing')}>
                  {[a.willingToRelocate && t('applicants.form.willingRelocate'), a.willingToTravel && t('applicants.form.willingTravel'), a.willingToShiftWork && t('applicants.form.willingShift')]
                    .filter((x): x is string => typeof x === 'string')
                    .join('، ') || '—'}
                </Info>
              </dl>
            </CardBody>
          </Card>

          {a.experience.length > 0 && (
            <Card>
              <CardHeader title={t('applicants.form.experience')} />
              <CardBody className="space-y-2">
                {a.experience.map((e, i) => (
                  <div key={i} className="text-sm text-slate-700 dark:text-slate-200">
                    <span className="font-medium">{e.employer}</span>
                    {e.position !== undefined && <span className="text-slate-400"> — {e.position}</span>}
                  </div>
                ))}
              </CardBody>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title={t('applicants.detail.application')} />
            <CardBody>
              <dl className="space-y-3">
                <Info label={t('applicants.ref.requisition')}><ReferenceChip kind="requisition" value={a.jobRequisitionId} /></Info>
                {a.branchId !== null && <Info label={t('applicants.ref.branch')}><ReferenceChip kind="branch" value={a.branchId} /></Info>}
                <Info label={t('applicants.form.channel')}>{t(`applicants.channel.${a.intakeChannel}`)}</Info>
                <Info label={t('applicants.detail.registered')}>{formatDate(a.createdAt, locale)}</Info>
                {a.duplicateFlag && <Info label={t('applicants.detail.duplicate')}><span className="text-amber-600">{t('applicants.detail.duplicateFlagged')}</span></Info>}
                {a.withdrawnReason !== null && <Info label={t('applicants.withdraw.reason')}>{a.withdrawnReason}</Info>}
              </dl>
            </CardBody>
          </Card>

          <NationalIdCardPanel applicant={a} />
          <AttachmentsPanel applicantId={a.id} canEdit={a.status === 'new' && can('applicant.edit')} />
        </div>
      </div>

      {/* THE recruitment history (I5) — every stage writes here, every screen reads here. */}
      <div className="mt-6">
        <CandidateTimeline applicantId={a.id} />
      </div>

    </PageContainer>
  );
};
