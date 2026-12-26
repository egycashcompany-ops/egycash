// One contract (marketing-module-design §5.5, §7, §10): what it says, its price tables, its annexes, its
// papers and its approval. After Administrative Affairs' purchase request: the facts in two columns, the
// approval panel in the third.
//
// The buttons are the acts the server listed (`AgreementActs`). A reader without prices sees everything
// but the papers, the prices and the texts that may state an amount, and is told what is held back (§8).
// The record is mounted afresh for each `:id`, so a dialog left open across Back never acts on another.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  type Locale,
  type MarketingContractDetailDto,
  type MarketingSignatory,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { pluralKey } from '../../../shared/lib/plural';
import { useAgreement } from '../api/agreements-queries';
import { AgreementActs } from '../components/AgreementActs';
import { AgreementApproval, RejectedNotice } from '../components/AgreementApproval';
import { ContractAnnexes, ContractPriceTables } from '../components/AgreementLists';
import { AgreementPapers } from '../components/AgreementPapers';
import { AgreementStatus } from '../components/AgreementStatus';
import { AnnexFormDialog } from '../components/AnnexFormDialog';
import { ContractFormDialog } from '../components/ContractFormDialog';
import { Fact } from '../components/Fact';
import { RecordNotShown } from '../components/RecordNotShown';
import { formatBasisPoints, formatDay, mainColumn } from '../lib/agreement-view';
import { joined } from '../lib/price-table';

const P = 'marketing.contracts';

const signatoryText = ({ name, role }: MarketingSignatory): string =>
  role === null ? name : `${name} — ${role}`;

/** What the contract says, and no more than its reader may read. */
const ContractFacts = ({
  contract,
  className,
}: {
  contract: MarketingContractDetailDto;
  className: string;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const counted = (key: string, count: number | null): string | null =>
    count === null
      ? null
      : t(pluralKey(`${P}.${key}`, locale, count), { count: formatNumber(count, locale) });
  const { renewal, client } = contract;
  return (
    <Card className={className}>
      <CardHeader title={t(`${P}.sections.facts`)} />
      <CardBody>
        <dl className="grid gap-x-6 sm:grid-cols-2">
          <Fact label={t(`${P}.fields.code`)} value={contract.code} mono />
          <div className="py-2">
            <dt className="text-xs text-slate-500 dark:text-slate-400">
              {t(`${P}.fields.client`)}
            </dt>
            <dd className="mt-0.5 text-sm text-slate-800 dark:text-slate-100">
              {can('marketingClient.view') ? (
                <Link
                  to={`/marketing/clients/${client.id}`}
                  className="text-brand-700 hover:underline dark:text-brand-300"
                >
                  {localized(client.name, locale)}
                </Link>
              ) : (
                localized(client.name, locale)
              )}
            </dd>
          </div>
          <Fact
            label={t(`${P}.fields.services`)}
            value={joined(
              contract.services.map((service) => localized(service.name, locale)),
              locale,
            )}
          />
          <Fact label={t(`${P}.fields.clientReference`)} value={contract.clientReference} auto />
          <Fact label={t(`${P}.fields.startsOn`)} value={formatDay(contract.startsOn, locale)} />
          <Fact label={t(`${P}.fields.termShown`)} value={counted('months', contract.termMonths)} />
          <Fact label={t(`${P}.fields.endsOn`)} value={formatDay(contract.endsOn, locale)} />
          {contract.annexEndsOn !== null && (
            <Fact
              label={t(`${P}.fields.annexEndsOn`)}
              value={formatDay(contract.annexEndsOn, locale)}
            />
          )}
          <Fact
            label={t(`${P}.fields.termEndsOn`)}
            value={formatDay(contract.termEndsOn, locale)}
          />
          <Fact
            label={t(`${P}.fields.renewalMode`)}
            value={t(`marketing.agreements.renewal.${renewal.mode}`)}
          />
          <Fact label={t(`${P}.fields.noticeShown`)} value={counted('days', renewal.noticeDays)} />
          <Fact
            label={t(`${P}.fields.increaseShown`)}
            value={formatBasisPoints(renewal.increaseBasisPoints, locale)}
          />
          <Fact
            label={t(`${P}.fields.vatShown`)}
            value={formatBasisPoints(contract.vatBasisPoints, locale)}
          />
          <Fact
            label={t(`${P}.signatories.ours`)}
            value={contract.ourSignatory === null ? null : signatoryText(contract.ourSignatory)}
            auto
          />
          <Fact
            label={t(`${P}.signatories.client`)}
            value={contract.clientSignatories.map(signatoryText).join('\n')}
            auto
          />
          {contract.submittedAt !== null && (
            <>
              <Fact
                label={t('marketing.agreements.fields.submittedAt')}
                value={formatDate(contract.submittedAt, locale)}
              />
              <Fact
                label={t('marketing.agreements.fields.submittedBy')}
                value={contract.submittedByName}
                auto
              />
            </>
          )}
          {contract.signedOn !== null && (
            <Fact
              label={t('marketing.agreements.fields.signedOn')}
              value={
                contract.registered
                  ? t('marketing.agreements.registeredOn', {
                      date: formatDay(contract.signedOn, locale),
                    })
                  : formatDay(contract.signedOn, locale)
              }
            />
          )}
          {contract.terminatedOn !== null && (
            <>
              <Fact
                label={t('marketing.agreements.terminate.lastDay')}
                value={formatDay(contract.terminatedOn, locale)}
              />
              <Fact
                label={t('marketing.agreements.terminate.reason')}
                value={contract.terminationReason}
                auto
                wide
              />
            </>
          )}
          {contract.pricesShown ? (
            <>
              <Fact label={t(`${P}.fields.renewalNote`)} value={renewal.note} auto wide />
              <Fact label={t(`${P}.fields.paymentTerms`)} value={contract.paymentTerms} auto wide />
              <Fact label={t(`${P}.fields.penalties`)} value={contract.penalties} auto wide />
              <Fact label={t(`${P}.fields.notes`)} value={contract.notes} auto wide />
            </>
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

/** One contract, mounted for one id: its dialogs never outlive it. */
const ContractRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const { data: contract, isPending, error, refetch } = useAgreement('contract', id);
  // The contract as it was when its form opened: a re-read underneath must not reset what is being typed.
  const [editing, setEditing] = useState<MarketingContractDetailDto | null>(null);
  const [annexOf, setAnnexOf] = useState<MarketingContractDetailDto | null>(null);

  if (contract === undefined) {
    return <RecordNotShown isPending={isPending} error={error} onRetry={() => void refetch()} />;
  }
  const about = `${contract.title} — ${contract.code}`;
  const main = mainColumn(contract);
  return (
    <PageContainer>
      <PageHeader
        title={contract.title}
        breadcrumbs={[
          { label: t('marketing.module.title') },
          { label: t('marketing.nav.contracts'), to: '/marketing/contracts' },
          { label: contract.code },
        ]}
        aside={<AgreementStatus status={contract.status} standing={contract.standing} />}
        actions={
          <AgreementActs
            kind="contract"
            document={contract}
            about={about}
            onEdit={() => setEditing(contract)}
            onAddAnnex={() => setAnnexOf(contract)}
            onDeleted={() => navigate('/marketing/contracts', { replace: true })}
          />
        }
      />
      <RejectedNotice document={contract} />

      {/* One column of zero minimum below `lg`, as on a client's page. The approval stands beside every
          card; a contract never submitted has none, and its cards take the row. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <ContractFacts className={main} contract={contract} />
        <AgreementApproval
          className="lg:row-span-4"
          kind="contract"
          document={contract}
          about={about}
        />
        <ContractPriceTables className={main} contract={contract} />
        <ContractAnnexes className={main} contract={contract} />
        <AgreementPapers
          className={main}
          kind="contract"
          document={contract}
          about={about}
          onScanPending={() => void refetch()}
        />
      </div>

      <ContractFormDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        contract={editing}
      />
      {annexOf !== null && (
        <AnnexFormDialog
          open
          onClose={() => setAnnexOf(null)}
          write={{ of: annexOf, annex: null }}
          onCreated={(annex) => navigate(`/marketing/contracts/annexes/${annex.id}`)}
        />
      )}
    </PageContainer>
  );
};

export const ContractDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <ContractRecord key={id} id={id} />;
};
