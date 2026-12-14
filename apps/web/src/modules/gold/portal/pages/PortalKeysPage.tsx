// المفاتيح — which of this customer's delegates holds a drawer key, and which have come back.
import { type GoldPortalKeyDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { type Column } from '../../../../shared/ui/DataTable';
import { StatusBadge } from '../../../../shared/ui/Badge';
import { fmtDate } from '../../lib/gold-format';
import { useGoldPortalKeys } from '../api/portal-queries';
import { PORTAL_PAGE_SIZE, PortalList, usePortalPage } from '../PortalList';
import { portalKeyStatusLabel } from '../portal-labels';

export const PortalKeysPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [page, setPage] = usePortalPage();
  const query = useGoldPortalKeys({ page, pageSize: PORTAL_PAGE_SIZE });

  // The old table's words (PortalApp.jsx:220): «المندوب», a status of نشط / مُرتجع, and the
  // record's date under plain «التاريخ» — a key's record is made the day it is handed over, so the
  // handover date is that date. «تاريخ الاسترجاع» is the port's addition and stays.
  const columns: Column<GoldPortalKeyDto>[] = [
    { key: 'vault', header: t('gold.common.vault'), render: (r) => r.vaultName ?? '—' },
    { key: 'drawer', header: t('gold.common.drawer'), render: (r) => r.drawerLabel ?? '—' },
    {
      key: 'holder',
      header: t('gold.portal.representative'),
      render: (r) => r.representativeName ?? '—',
    },
    {
      key: 'status',
      header: t('gold.common.status'),
      render: (r) => (
        <StatusBadge
          tone={r.status === 'active' ? 'success' : 'neutral'}
          label={portalKeyStatusLabel(t, r.status)}
        />
      ),
    },
    {
      key: 'handover',
      header: t('gold.common.date'),
      render: (r) => fmtDate(r.handoverDate, locale),
    },
    {
      key: 'returned',
      header: t('gold.keys.returnDate'),
      render: (r) => (r.returnDate === null ? '—' : fmtDate(r.returnDate, locale)),
    },
  ];

  return (
    <PortalList
      title={t('gold.portal.tabs.keys')}
      query={query}
      columns={columns}
      rowKey={(r) => r.id}
      emptyText={t('gold.portal.keys.empty')}
      onPage={setPage}
    />
  );
};
