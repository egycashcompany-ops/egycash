// One annex (marketing-module-design §5.6, §10): what it changes in its contract and from which day, its
// price table when it has one, its papers and its approval. After the contract's own page.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { type Locale, type MarketingAnnexDetailDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { useAgreement } from '../api/agreements-queries';
import { AgreementActs } from '../components/AgreementActs';
import { AgreementApproval, RejectedNotice } from '../components/AgreementApproval';
import { AgreementPapers } from '../components/AgreementPapers';
import { AgreementStatus } from '../components/AgreementStatus';
import { AnnexFormDialog } from '../components/AnnexFormDialog';
import { Fact } from '../components/Fact';
import { RecordNotShown } from '../components/RecordNotShown';
import { formatDay, mainColumn } from '../lib/agreement-view';

const P = 'marketing.annexes';

const LINK = 'text-brand-700 hover:underline dark:text-brand-300';

const AnnexFacts = ({
  annex,
  className,
}: {
  annex: MarketingAnnexDetailDto;
  className: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { contract } = annex;
  return (
    <Card className={className}>
      <CardHeader title={t(`${P}.sections.facts`)} />
      <CardBody>
        <dl className="grid gap-x-6 sm:grid-cols-2">
          <div className="py-2">
            <dt className="text-xs text-slate-500 dark:text-slate-400">
              {t(`${P}.fields.contract`)}
            </dt>
            <dd className="mt-0.5 text-sm text-slate-800 dark:text-slate-100">
              <Link to={`/marketing/contracts/${contract.id}`} className={LINK}>
                <span dir="auto">{`${contract.title} — ${contract.code}`}</span>
              </Link>
            </dd>
          </div>
          <Fact
            label={t('marketing.contracts.fields.client')}
            value={localized(contract.client.name, locale)}
          />
          <Fact label={t(`${P}.fields.no`)} value={formatNumber(annex.no, locale)} />
          <Fact label={t(`${P}.fields.kind`)} value={t(`${P}.kinds.${annex.kind}`)} />
          <Fact
            label={t(`${P}.fields.effectiveFrom`)}
            value={formatDay(annex.effectiveFrom, locale)}
          />
          <Fact label={t(`${P}.fields.newEndsOn`)} value={formatDay(annex.newEndsOn, locale)} />
          <div className="py-2">
            <dt className="text-xs text-slate-500 dark:text-slate-400">
              {t(`${P}.fields.prices`)}
            </dt>
            <dd className="mt-0.5 text-sm text-slate-800 dark:text-slate-100">
              {annex.priceTableId === null ? (
                t(`${P}.pricesUnchanged`)
              ) : annex.pricesShown ? (
                <Link
                  to={`/marketing/contracts/${contract.id}/prices/${annex.priceTableId}`}
                  className={LINK}
                >
                  {t(`${P}.openPrices`)}
                </Link>
              ) : (
                t(`${P}.pricesChanged`)
              )}
            </dd>
          </div>
          {annex.submittedAt !== null && (
            <>
              <Fact
                label={t('marketing.agreements.fields.submittedAt')}
                value={formatDate(annex.submittedAt, locale)}
              />
              <Fact
                label={t('marketing.agreements.fields.submittedBy')}
                value={annex.submittedByName}
                auto
              />
            </>
          )}
          {annex.signedOn !== null && (
            <Fact
              label={t('marketing.agreements.fields.signedOn')}
              value={
                annex.registered
                  ? t('marketing.agreements.registeredOn', {
                      date: formatDay(annex.signedOn, locale),
                    })
                  : formatDay(annex.signedOn, locale)
              }
            />
          )}
          {annex.pricesShown ? (
            <Fact label={t('marketing.contracts.fields.notes')} value={annex.notes} auto wide />
          ) : (
            <p className="py-2 text-sm text-slate-500 dark:text-slate-400 sm:col-span-2">
              {t('marketing.agreements.textsWithheld')}
            </p>
          )}
        </dl>
      </CardBody>
    </Card>
  );
};

/** One annex, mounted for one id: its dialogs never outlive it. */
const AnnexRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data: annex, isPending, error, refetch } = useAgreement('annex', id);
  // The annex as it was when its form opened: a re-read underneath must not reset what is being typed.
  const [editing, setEditing] = useState<MarketingAnnexDetailDto | null>(null);

  if (annex === undefined) {
    return <RecordNotShown isPending={isPending} error={error} onRetry={() => void refetch()} />;
  }
  const { contract } = annex;
  const name = t(`${P}.numbered`, { no: formatNumber(annex.no, locale) });
  const about = `${name} — ${contract.title} — ${contract.code}`;
  const main = mainColumn(annex);
  return (
    <PageContainer>
      <PageHeader
        title={annex.subject}
        breadcrumbs={[
          { label: t('marketing.module.title') },
          { label: t('marketing.nav.contracts'), to: '/marketing/contracts' },
          { label: contract.code, to: `/marketing/contracts/${contract.id}` },
          { label: name },
        ]}
        aside={<AgreementStatus status={annex.status} />}
        actions={
          <AgreementActs
            kind="annex"
            document={annex}
            about={about}
            onEdit={() => setEditing(annex)}
            onDeleted={() => navigate(`/marketing/contracts/${contract.id}`, { replace: true })}
          />
        }
      />
      <RejectedNotice document={annex} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <AnnexFacts className={main} annex={annex} />
        <AgreementApproval className="lg:row-span-2" kind="annex" document={annex} about={about} />
        <AgreementPapers
          className={main}
          kind="annex"
          document={annex}
          about={about}
          onScanPending={() => void refetch()}
        />
      </div>

      {editing !== null && (
        <AnnexFormDialog
          open
          onClose={() => setEditing(null)}
          write={{ of: null, annex: editing }}
        />
      )}
    </PageContainer>
  );
};

export const AnnexDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <AnnexRecord key={id} id={id} />;
};
