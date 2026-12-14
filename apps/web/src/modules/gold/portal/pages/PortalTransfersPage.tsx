// التحويلات — ownership moving, in or out.
//
// A transfer touches two customers, so it appears for both — each of them seeing it from their own
// side, with the other party named and nothing else about them.
import { type GoldPortalTransferDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { type Column } from '../../../../shared/ui/DataTable';
import { docStatusTone } from '../../components/gold-labels';
import { Badge, StatusBadge } from '../../../../shared/ui/Badge';
import { fmtDate, fmtDecimal2, fmtNumber } from '../../lib/gold-format';
import { useGoldPortalTransfers } from '../api/portal-queries';
import { PORTAL_PAGE_SIZE, PortalList, usePortalPage } from '../PortalList';
import { portalDocStatusLabel } from '../portal-labels';

export const PortalTransfersPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [page, setPage] = usePortalPage();
  const query = useGoldPortalTransfers({ page, pageSize: PORTAL_PAGE_SIZE });

  // The old table's «رقم التحويل» (PortalApp.jsx:214), not the staff screen's «رقم أمر التحويل»;
  // the weight as the old plain two-decimal figure; the status in the portal's own words.
  const columns: Column<GoldPortalTransferDto>[] = [
    { key: 'number', header: t('gold.portal.transfers.number'), render: (r) => r.transferNumber },
    { key: 'date', header: t('gold.common.date'), render: (r) => fmtDate(r.transferDate, locale) },
    {
      key: 'direction',
      header: t('gold.portal.transfers.direction'),
      render: (r) => (
        <Badge tone={r.direction === 'in' ? 'success' : 'warning'}>
          {t(`gold.portal.transfers.${r.direction}`)}
        </Badge>
      ),
    },
    {
      key: 'counterparty',
      header: t('gold.portal.transfers.counterparty'),
      render: (r) => r.counterpartyName ?? '—',
    },
    {
      key: 'bars',
      header: t('gold.reports.barsCount'),
      align: 'end',
      render: (r) => fmtNumber(r.barsCount),
    },
    {
      key: 'weight',
      header: t('gold.common.weight'),
      align: 'end',
      render: (r) => fmtDecimal2(r.totalWeight),
    },
    {
      key: 'status',
      header: t('gold.common.status'),
      render: (r) => (
        <StatusBadge tone={docStatusTone(r.status)} label={portalDocStatusLabel(t, r.status)} />
      ),
    },
  ];

  return (
    <PortalList
      title={t('gold.portal.tabs.transfers')}
      description={t('gold.portal.confirmedOnly')}
      query={query}
      columns={columns}
      rowKey={(r) => r.id}
      emptyText={t('gold.portal.transfers.empty')}
      onPage={setPage}
    />
  );
};
