// The procurement policy «سياسة المشتريات» (P3 plan §9.4): how many quotations an award of each value
// needs, and who signs the papers. A thin shell: one read serves both cards, each saves by itself, and
// neither save touches what is typed in the other.
//
// One key opens the page, reads and writes, so there is no read-only form. The route and the sidebar
// ask for it at any scope and the API for the whole company: a branch's holder gets the API's refusal
// here, under the title.
import { useT } from '../../../platform/localization/useT';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { useProcurementPolicy } from '../api/procurement-policy-queries';
import { QuotationBandsCard } from '../components/QuotationBandsCard';
import { SignatoriesCard } from '../components/SignatoriesCard';

export const ProcurementPolicyPage = (): JSX.Element => {
  const t = useT();
  const { data: policy, dataUpdatedAt, isPending, error, refetch } = useProcurementPolicy();
  return (
    <PageContainer>
      <PageHeader
        title={t('administration.nav.procurementPolicy')}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.procurementPolicy') },
        ]}
      />
      {isPending ? (
        <LoadingState />
      ) : policy === undefined ? (
        // Only while no policy is held: a re-read that fails underneath keeps both cards, and what
        // is typed in them.
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <div className="space-y-4">
          <QuotationBandsCard policy={policy} readAt={dataUpdatedAt} />
          <SignatoriesCard signatories={policy.signatories} readAt={dataUpdatedAt} />
        </div>
      )}
    </PageContainer>
  );
};
