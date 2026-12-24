// What hangs on a contract: its annexes, and its price tables with the day each starts to count (§5.6,
// §5.7). A row opens its own page; a table's opens for a reader who sees prices.
import { useNavigate } from 'react-router-dom';
import {
  type Locale,
  type MarketingAnnexDto,
  type MarketingContractDetailDto,
  type MarketingPriceTableRefDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber } from '../../../shared/lib/format';
import { Badge } from '../../../shared/ui/Badge';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { formatDay } from '../lib/agreement-view';
import { AgreementStatus } from './AgreementStatus';

const A = 'marketing.annexes';
const T = 'marketing.prices.tables';

export const ContractAnnexes = ({
  contract,
  className,
}: {
  contract: MarketingContractDetailDto;
  className?: string;
}): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const columns: Column<MarketingAnnexDto>[] = [
    { key: 'no', header: t(`${A}.fields.no`), render: (annex) => formatNumber(annex.no, locale) },
    {
      key: 'kind',
      header: t(`${A}.fields.kind`),
      render: (annex) => t(`${A}.kinds.${annex.kind}`),
    },
    {
      key: 'subject',
      header: t(`${A}.fields.subject`),
      render: (annex) => <span dir="auto">{annex.subject}</span>,
    },
    {
      key: 'effectiveFrom',
      header: t(`${A}.fields.effectiveFrom`),
      render: (annex) => formatDay(annex.effectiveFrom, locale),
    },
    {
      key: 'newEndsOn',
      header: t(`${A}.fields.newEndsOn`),
      render: (annex) => formatDay(annex.newEndsOn, locale),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (annex) => <AgreementStatus status={annex.status} />,
    },
  ];
  return (
    <Card {...(className === undefined ? {} : { className })}>
      <CardHeader title={t(`${A}.title`)} />
      <CardBody padded={false}>
        <DataTable
          embedded
          columns={columns}
          rows={contract.annexes}
          rowKey={(annex) => annex.id}
          onRowClick={(annex) => navigate(`/marketing/contracts/annexes/${annex.id}`)}
          empty={<EmptyState title={t(`${A}.empty`)} />}
        />
      </CardBody>
    </Card>
  );
};

export const ContractPriceTables = ({
  contract,
  className,
}: {
  contract: MarketingContractDetailDto;
  className?: string;
}): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const columns: Column<MarketingPriceTableRefDto>[] = [
    {
      key: 'of',
      header: t(`${T}.of`),
      render: (table) =>
        table.annexNo === null
          ? t(`${T}.ofContract`)
          : t(`${T}.ofAnnex`, { no: formatNumber(table.annexNo, locale) }),
    },
    {
      key: 'effectiveFrom',
      header: t('marketing.prices.fields.effectiveFrom'),
      render: (table) => formatDay(table.effectiveFrom, locale),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (table) => (
        <span className="inline-flex flex-wrap items-center gap-1">
          <AgreementStatus status={table.status} />
          {table.inForceToday && (
            <Badge size="sm" tone="success">
              {t(`${T}.inForceToday`)}
            </Badge>
          )}
        </span>
      ),
    },
  ];
  return (
    <Card {...(className === undefined ? {} : { className })}>
      <CardHeader title={t(`${T}.title`)} />
      <CardBody padded={false}>
        <DataTable
          embedded
          columns={columns}
          rows={contract.tables}
          rowKey={(table) => table.id}
          {...(contract.pricesShown
            ? {
                onRowClick: (table: MarketingPriceTableRefDto) =>
                  navigate(`/marketing/contracts/${contract.id}/prices/${table.id}`),
              }
            : {})}
          empty={<EmptyState title={t(`${T}.empty`)} />}
        />
      </CardBody>
      {!contract.pricesShown && (
        <p className="px-4 py-3 text-sm text-slate-500 dark:text-slate-400">{t(`${T}.withheld`)}</p>
      )}
    </Card>
  );
};
