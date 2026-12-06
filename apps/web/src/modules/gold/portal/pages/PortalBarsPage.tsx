// السبائك — every bar of this customer's metal, wherever it is now.
import { useSearchParams } from 'react-router-dom';
import { type GoldPortalBarDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { type Column } from '../../../../shared/ui/DataTable';
import { SearchInput } from '../../../../shared/ui/SearchInput';
import { StatusBadge } from '../../../../shared/ui/Badge';
import { barStatusTone, metalLabel } from '../../components/gold-labels';
import { fmtDecimal2 } from '../../lib/gold-format';
import { portalBarStatusLabel } from '../portal-labels';
import { useGoldPortalBars } from '../api/portal-queries';
import { PORTAL_PAGE_SIZE, PortalList, usePortalPage } from '../PortalList';
import { useRememberedFilters } from '../../../../shared/lib/useRememberedFilters';

/** Remembered across visits: this screen's filter. `page` is derived, never kept. */
const REMEMBERED_FILTERS = ['q'] as const;

export const PortalBarsPage = (): JSX.Element => {
  const t = useT();
  const [page, setPage] = usePortalPage();
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const search = sp.get('q') ?? '';
  // Replaces rather than pushes: a filter is a view of this screen, not a place to go Back to.
  const setSearch = (value: string): void => {
    const next = new URLSearchParams(sp);
    if (value === '') next.delete('q');
    else next.set('q', value);
    next.delete('page');
    setSp(next, { replace: true });
  };
  const query = useGoldPortalBars({
    page,
    pageSize: PORTAL_PAGE_SIZE,
    ...(search === '' ? {} : { search }),
  });

  // The old tab's columns and words (PortalApp.jsx:190-191): «المعدن», not the staff screens'
  // «نوع السبائك»; the weight as the old plain two-decimal figure; the status in the portal's own
  // words. «العيار» is the port's addition and stays, beside the metal it qualifies.
  const columns: Column<GoldPortalBarDto>[] = [
    { key: 'serial', header: t('gold.common.serial'), render: (r) => r.serialNumber },
    { key: 'metal', header: t('gold.bars.metal'), render: (r) => metalLabel(t, r.metalType) },
    { key: 'purity', header: t('gold.common.purity'), render: (r) => r.purity ?? '—' },
    {
      key: 'weight',
      header: t('gold.common.weight'),
      align: 'end',
      render: (r) => fmtDecimal2(r.weight),
    },
    { key: 'vault', header: t('gold.common.vault'), render: (r) => r.vaultName ?? '—' },
    { key: 'drawer', header: t('gold.common.drawer'), render: (r) => r.drawerLabel ?? '—' },
    {
      key: 'status',
      header: t('gold.common.status'),
      render: (r) => (
        <StatusBadge tone={barStatusTone(r.status)} label={portalBarStatusLabel(t, r.status)} />
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <SearchInput
        value={search}
        onChange={(value) => {
          setSearch(value);
          setPage(1);
        }}
        placeholder={t('gold.portal.bars.searchPlaceholder')}
      />
      <PortalList
        title={t('gold.portal.tabs.bars')}
        query={query}
        columns={columns}
        rowKey={(r) => r.id}
        emptyText={t('gold.portal.bars.empty')}
        onPage={setPage}
      />
    </div>
  );
};
