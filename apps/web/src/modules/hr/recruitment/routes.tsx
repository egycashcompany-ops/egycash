// Recruitment route subtree (lazy-loaded as one chunk — route-based code splitting per
// Software Architecture §6). The layout route provides the shell; every stage route is
// permission-gated and renders its real screen — all seven recruitment stages are now built
// (Applicants → … → Hiring Documents). Employees + Employee Files moved to the
// employee-management module (frozen Employee design). Default export so React.lazy can import it.
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { RequirePermission } from '../../../platform/router/RequirePermission';
import { NotFoundPage } from '../../../platform/app/pages/NotFoundPage';
import { RecruitmentLayout } from './RecruitmentLayout';
import { ApplicantsListPage } from './applicants/pages/ApplicantsListPage';
import { ApplicantDetailPage } from './applicants/pages/ApplicantDetailPage';
import { ApplicantFormPage } from './applicants/pages/ApplicantFormPage';
import { PastApplicationsPage } from './past-applications/pages/PastApplicationsPage';
import { InquiryPage } from '../inquiry/pages/InquiryPage';
import { InquiryPersonPage } from '../inquiry/pages/InquiryPersonPage';
import { ScreeningQueuePage } from './screening/pages/ScreeningQueuePage';
import { ScreeningDetailPage } from './screening/pages/ScreeningDetailPage';
import { InterviewQueuePage } from './interviews/pages/InterviewQueuePage';
import { InterviewDetailPage } from './interviews/pages/InterviewDetailPage';
import { InterviewStageQueuePage } from './interviews/pages/InterviewStageQueuePage';
import { EvaluationQueuePage } from './evaluations/pages/EvaluationQueuePage';
import { EvaluationDetailPage } from './evaluations/pages/EvaluationDetailPage';
import { EvaluationPhaseQueuePage } from './evaluations/pages/EvaluationPhaseQueuePage';
import { EvaluationBatchesPage } from './evaluation-batches/pages/EvaluationBatchesPage';
import { EvaluationBatchDetailPage } from './evaluation-batches/pages/EvaluationBatchDetailPage';
import { JobOffersListPage } from './job-offers/pages/JobOffersListPage';
import { JobOfferDetailPage } from './job-offers/pages/JobOfferDetailPage';
import { JobOfferFormPage } from './job-offers/pages/JobOfferFormPage';
import { JobRequisitionsListPage } from './job-requisitions/pages/JobRequisitionsListPage';
import { JobRequisitionDetailPage } from './job-requisitions/pages/JobRequisitionDetailPage';
import { ApplicantDocumentsQueuePage } from './applicant-documents/pages/ApplicantDocumentsQueuePage';
import { HiringDocsListPage } from './hiring-documents/pages/HiringDocsListPage';
import { HiringDocsDetailPage } from './hiring-documents/pages/HiringDocsDetailPage';

export default function RecruitmentRoutes(): JSX.Element {
  return (
    <Routes>
      <Route element={<RecruitmentLayout />}>
        {/* «الإعدادات» — the form and the sources are tabs of the HR settings page now; their old
            addresses still work for a bookmark. */}
        <Route path="recruitment-form" element={<Navigate to="/hr-settings/recruitment-form" replace />} />
        <Route path="applicant-sources" element={<Navigate to="/hr-settings/applicant-sources" replace />} />
        {/* «استعلام عن أشخاص» — applicants, employees and past applicants in one search. */}
        <Route
          path="inquiry"
          element={
            <RequirePermission permission="inquiry.view">
              <Outlet />
            </RequirePermission>
          }
        >
          <Route index element={<InquiryPage />} />
          <Route path=":group/:id" element={<InquiryPersonPage />} />
        </Route>
        <Route
          path="applicants"
          element={
            <RequirePermission permission="applicant.view">
              <Outlet />
            </RequirePermission>
          }
        >
          <Route index element={<ApplicantsListPage />} />
          <Route
            path="new"
            element={
              <RequirePermission permission="applicant.create">
                <ApplicantFormPage mode="create" />
              </RequirePermission>
            }
          />
          {/* The people who applied before ECMS, off the company's own sheet. */}
          <Route path="past" element={<PastApplicationsPage />} />
          <Route path=":id" element={<ApplicantDetailPage />} />
          <Route
            path=":id/edit"
            element={
              <RequirePermission permission="applicant.edit">
                <ApplicantFormPage mode="edit" />
              </RequirePermission>
            }
          />
        </Route>
        <Route
          path="screening"
          element={
            <RequirePermission permission="screening.view">
              <Outlet />
            </RequirePermission>
          }
        >
          <Route index element={<ScreeningQueuePage />} />
          <Route path=":id" element={<ScreeningDetailPage />} />
        </Route>
        <Route
          path="interviews"
          element={
            <RequirePermission permission="interview.view">
              <Outlet />
            </RequirePermission>
          }
        >
          <Route index element={<InterviewQueuePage />} />
          {/* A tab of «الإعدادات» now. */}
          <Route path="stages" element={<Navigate to="/hr-settings/interview-stages" replace />} />
          {/* One page per interview stage (RW11) — the flat stage menu opens these. */}
          <Route path="stage/:stageId" element={<InterviewStageQueuePage />} />
          <Route path=":id" element={<InterviewDetailPage />} />
        </Route>
        <Route
          path="evaluations"
          element={
            <RequirePermission permission="evaluation.view">
              <Outlet />
            </RequirePermission>
          }
        >
          <Route index element={<EvaluationQueuePage />} />
          {/* A tab of «الإعدادات» now. */}
          <Route path="phases" element={<Navigate to="/hr-settings/evaluation-phases" replace />} />
          {/* One page per evaluation phase (RW6a) — independent phases, independent pages. */}
          <Route path="phase/:phaseId" element={<EvaluationPhaseQueuePage />} />
          <Route path=":id" element={<EvaluationDetailPage />} />
        </Route>
        {/* Security / Driving batches (RW8) — the group form of the external checks. Sight is
            per phase (RW7), so the pages authorize themselves rather than gating the subtree on
            one permission.

            THE LIST IS ADDRESSED BY PHASE KEY, not phase id, and that is deliberate: the
            navigation catalog is seeded statically and cannot know an ObjectId. The key is stable
            (`securityCheck`, `drivingTest`), so a seeded row survives a reseeded database. The
            evaluations subtree next door addresses phases by id because its links are built at
            runtime from the catalog it just read. */}
        <Route path="evaluation-batches">
          {/* No unscoped list: «شيل دا /evaluation-batches». Every batch belongs to one phase and
              is reached from that phase's page; an old bookmark lands on the evaluations. */}
          <Route index element={<Navigate to="/evaluations" replace />} />
          <Route path="phase/:phaseKey" element={<EvaluationBatchesPage />} />
          <Route path=":id" element={<EvaluationBatchDetailPage />} />
        </Route>
        <Route
          path="job-offers"
          element={
            <RequirePermission permission="jobOffer.view">
              <Outlet />
            </RequirePermission>
          }
        >
          <Route index element={<JobOffersListPage />} />
          <Route
            path="new"
            element={
              <RequirePermission permission="jobOffer.create">
                <JobOfferFormPage mode="create" />
              </RequirePermission>
            }
          />
          <Route path=":id" element={<JobOfferDetailPage />} />
          <Route
            path=":id/edit"
            element={
              <RequirePermission permission="jobOffer.edit">
                <JobOfferFormPage mode="revise" />
              </RequirePermission>
            }
          />
        </Route>
        <Route
          path="job-requisitions"
          element={
            <RequirePermission permission="jobRequisition.view">
              <Outlet />
            </RequirePermission>
          }
        >
          <Route index element={<JobRequisitionsListPage />} />
          <Route path=":id" element={<JobRequisitionDetailPage />} />
        </Route>
        {/* P-HR-APP §5 — the reviewer's worklist. One screen, no detail route: a reviewer's unit of
            work is one PERSON's documents, and each candidate expands in place. */}
        <Route
          path="applicant-documents"
          element={
            <RequirePermission permission="applicantDocument.view">
              <ApplicantDocumentsQueuePage />
            </RequirePermission>
          }
        />
        <Route
          path="hiring-documents"
          element={
            <RequirePermission permission="hiringDocuments.view">
              <Outlet />
            </RequirePermission>
          }
        >
          <Route index element={<HiringDocsListPage />} />
          <Route path=":id" element={<HiringDocsDetailPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
