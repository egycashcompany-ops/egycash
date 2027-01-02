// Administrative Affairs home «الرئيسية» (design §13.3, §19.5): a tile per screen the reader's
// grants open, and the registers' counts. The route carries no guard (§13.3 note 1): this page
// decides what to show from the grants, and says so when there is nothing — every breadcrumb of the
// module links here, so a reader holding only the catalogs' key still lands on a page.
//
// No placeholder is ever drawn (the owner's rule): the shared `ModuleHome` always paints an
// activity card that is a placeholder, so the tiles are composed from `ShortcutCard` and `StatCard`
// directly. A count is a real figure — the register's own total, read with `pageSize: 1` as IT's
// help-desk counts are — asked only under the key its read takes; a failed count says so in its
// caption rather than showing 0.
//
// The tiles come from the exported `ADMINISTRATION_SHORTCUTS`, so the module's routes spec holds
// each to a served route, its guard and its sidebar row.
//
// The purchase requests (P2.W2, P2 plan §9.2) add a tile and two counts: the requests awaiting
// approval, from the register under `.view`, and those awaiting a decision within the reader's
// reach, from the awaiting-decision list under `.approve`. An approver who holds the approve key
// alone has no tile but that count, and reaches the home through a record's breadcrumb — so the
// no-access panel shows only when there is neither a tile nor a count.
//
// The requests for quotation (P3.W1, P3 plan §9.4) add a tile and no count, and so does the procurement
// policy (P3.W3), which is one record. The stock adds a tile (P5.W1a, P5 plan §9.4) and the count of its
// balances at or below the minimum (P6.W5a): a balance is of one item in one store, so an item short in two
// stores counts twice, as its register lists it.
//
// The purchase orders add a tile (P4.W1) and the count of those awaiting a decision (P4.W3, P4 plan §9.2),
// which their approver too has alone; and so do the stock adjustments (P5.W1b, P5 plan §9.4). The goods
// receipts add a tile under `.view`, and the count of what is still to come to the reader's stores under
// `.create`, which a keeper may have alone (P5.W3a, P5 plan §9.4). The supplier returns add a tile and no
// count (P5.W4a).
//
// The material requests add a tile and the count of those awaiting a decision (P6.W1a, P6 plan §9.4). The
// stock issues add a tile, and the count of the requests awaiting issue (P6.W3a): a count of the requests'
// own register, so it takes the key that reads them as well as the one that issues. The stock returns add a
// tile and no count (P6.W4a).
import { type ComponentType, type SVGProps } from 'react';
import { type AdministrationStockBalanceLevel, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { ShortcutCard } from '../../../shared/ui/ShortcutCard';
import { StatCard } from '../../../shared/ui/StatCard';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import {
  BoxIcon,
  BuildingIcon,
  CartIcon,
  ChatIcon,
  ClipboardIcon,
  CogIcon,
  CornerDownIcon,
  EditIcon,
  FileIcon,
  InboxIcon,
  LayersIcon,
  ReturnIcon,
  TagIcon,
  UploadIcon,
  WarehouseIcon,
} from '../../../shared/ui/icons';
import { formatNumber } from '../../../shared/lib/format';
import { useAdministrationItems } from '../api/catalog-queries';
import { useReceivable } from '../api/goods-receipts-queries';
import {
  useMaterialRequests,
  useMaterialRequestsAwaitingDecision,
} from '../api/material-requests-queries';
import { usePurchaseOrdersAwaitingDecision } from '../api/purchase-orders-queries';
import {
  usePurchaseRequests,
  usePurchaseRequestsAwaitingDecision,
} from '../api/purchase-requests-queries';
import { useStockAdjustmentsAwaitingDecision } from '../api/stock-adjustments-queries';
import { useStockBalances } from '../api/stock-queries';
import { useAdministrationSuppliers } from '../api/suppliers-queries';
import { useAdministrationWarehouses } from '../api/warehouses-queries';
import { AWAITING_ISSUE, awaitingIssuePath } from '../lib/material-request-view';

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

interface Shortcut {
  to: string;
  titleKey: string;
  descKey: string;
  icon: Icon;
  /** The key the screen's route guard and its sidebar row ask. */
  permission: string;
}

export const ADMINISTRATION_SHORTCUTS: Shortcut[] = [
  {
    to: '/administration/warehouses',
    titleKey: 'administration.nav.warehouses',
    descKey: 'administration.home.cards.warehouses',
    icon: WarehouseIcon,
    permission: 'administrationWarehouse.view',
  },
  {
    to: '/administration/items',
    titleKey: 'administration.nav.items',
    descKey: 'administration.home.cards.items',
    icon: BoxIcon,
    permission: 'administrationItem.view',
  },
  {
    to: '/administration/catalogs',
    titleKey: 'administration.nav.catalogs',
    descKey: 'administration.home.cards.catalogs',
    icon: TagIcon,
    permission: 'administrationCatalog.manage',
  },
  {
    to: '/administration/suppliers',
    titleKey: 'administration.nav.suppliers',
    descKey: 'administration.home.cards.suppliers',
    icon: BuildingIcon,
    permission: 'administrationSupplier.view',
  },
  {
    to: '/administration/purchase-requests',
    titleKey: 'administration.nav.purchaseRequests',
    descKey: 'administration.home.cards.purchaseRequests',
    icon: ClipboardIcon,
    permission: 'administrationPurchaseRequest.view',
  },
  {
    to: '/administration/rfqs',
    titleKey: 'administration.nav.rfqs',
    descKey: 'administration.home.cards.rfqs',
    icon: ChatIcon,
    permission: 'administrationRfq.view',
  },
  {
    to: '/administration/purchase-orders',
    titleKey: 'administration.nav.purchaseOrders',
    descKey: 'administration.home.cards.purchaseOrders',
    icon: CartIcon,
    permission: 'administrationPurchaseOrder.view',
  },
  {
    to: '/administration/stock',
    titleKey: 'administration.nav.stock',
    descKey: 'administration.home.cards.stock',
    icon: LayersIcon,
    permission: 'administrationStock.view',
  },
  {
    to: '/administration/goods-receipts',
    titleKey: 'administration.nav.goodsReceipts',
    descKey: 'administration.home.cards.goodsReceipts',
    icon: InboxIcon,
    permission: 'administrationGoodsReceipt.view',
  },
  {
    to: '/administration/supplier-returns',
    titleKey: 'administration.nav.supplierReturns',
    descKey: 'administration.home.cards.supplierReturns',
    icon: ReturnIcon,
    permission: 'administrationSupplierReturn.view',
  },
  {
    to: '/administration/stock-adjustments',
    titleKey: 'administration.nav.stockAdjustments',
    descKey: 'administration.home.cards.stockAdjustments',
    icon: EditIcon,
    permission: 'administrationStockAdjustment.view',
  },
  {
    to: '/administration/material-requests',
    titleKey: 'administration.nav.materialRequests',
    descKey: 'administration.home.cards.materialRequests',
    icon: FileIcon,
    permission: 'administrationMaterialRequest.view',
  },
  {
    to: '/administration/stock-issues',
    titleKey: 'administration.nav.stockIssues',
    descKey: 'administration.home.cards.stockIssues',
    icon: UploadIcon,
    permission: 'administrationStockIssue.view',
  },
  {
    to: '/administration/stock-returns',
    titleKey: 'administration.nav.stockReturns',
    descKey: 'administration.home.cards.stockReturns',
    icon: CornerDownIcon,
    permission: 'administrationStockReturn.view',
  },
  {
    to: '/administration/procurement-policy',
    titleKey: 'administration.nav.procurementPolicy',
    descKey: 'administration.home.cards.procurementPolicy',
    icon: CogIcon,
    permission: 'administrationProcurementPolicy.manage',
  },
];

/** The live rows of a register: only `meta.totalItems` is wanted. */
const COUNT_PARAMS = { page: 1, pageSize: 1, isActive: true } as const;

/**
 * The requests awaiting approval, from the register — not `COUNT_PARAMS`, whose `isActive` the
 * request list refuses (P2 plan §9.2).
 */
export const PENDING_REQUESTS_PARAMS = {
  page: 1,
  pageSize: 1,
  status: 'pendingApproval',
} as const;

/** What awaits a decision within the reader's reach, of any document: a page and nothing else. */
export const AWAITING_DECISION_PARAMS = { page: 1, pageSize: 1 } as const;

/** The requests a store has something to give of, as the register's own button asks them. */
export const AWAITING_ISSUE_PARAMS = { page: 1, pageSize: 1, ...AWAITING_ISSUE } as const;

/** What is still to come to the reader's stores: one for each order at each store, as its list pages them. */
export const RECEIVABLE_PARAMS = { page: 1, pageSize: 1 } as const;

/** The balances at or below their item's minimum, as the stock's register filters them. */
export const LOW_STOCK_PARAMS = {
  page: 1,
  pageSize: 1,
  level: 'low' satisfies AdministrationStockBalanceLevel,
} as const;

/**
 * Where a count opens: its register under the view it counts. A bare URL would restore the
 * reader's remembered filters (a branch, a kind, «retired»), so the list could disagree with the
 * figure that opened it — the query string says what is counted, as IT's help-desk counts do. What is
 * still to come is counted whole, so its link names the first page, and no filter is restored over it.
 */
export const COUNT_LINKS = {
  warehouses: '/administration/warehouses?active=true',
  items: '/administration/items?active=true',
  suppliers: '/administration/suppliers?active=true',
  purchaseRequests: '/administration/purchase-requests?status=pendingApproval',
  awaitingDecision: '/administration/purchase-requests/awaiting-decision',
  ordersAwaitingDecision: '/administration/purchase-orders/awaiting-decision',
  adjustmentsAwaitingDecision: '/administration/stock-adjustments/awaiting-decision',
  materialRequestsAwaitingDecision: '/administration/material-requests/awaiting-decision',
  awaitingIssue: awaitingIssuePath(),
  receivable: '/administration/goods-receipts/receivable?page=1',
  lowStock: '/administration/stock?level=low',
} as const;

/** A count tile's figure, its loading, or the caption that says it could not be read. */
const useCountTile = (query: {
  isError: boolean;
  isPending: boolean;
  data?: { meta: { totalItems: number } } | undefined;
}): { value?: string; caption?: string; loading: boolean } => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (query.isError) return { caption: t('administration.home.countUnavailable'), loading: false };
  const total = query.data?.meta.totalItems;
  return {
    ...(total === undefined ? {} : { value: formatNumber(total, locale) }),
    loading: query.isPending,
  };
};

const Counts = ({
  warehouses,
  items,
  suppliers,
  pendingRequests,
  awaitingDecision,
  ordersAwaiting,
  adjustmentsAwaiting,
  materialsAwaiting,
  awaitingIssue,
  receivable,
  lowStock,
}: {
  warehouses: boolean;
  items: boolean;
  suppliers: boolean;
  pendingRequests: boolean;
  awaitingDecision: boolean;
  ordersAwaiting: boolean;
  adjustmentsAwaiting: boolean;
  materialsAwaiting: boolean;
  awaitingIssue: boolean;
  receivable: boolean;
  lowStock: boolean;
}): JSX.Element => {
  const t = useT();
  const warehouseCount = useCountTile(useAdministrationWarehouses(COUNT_PARAMS, warehouses));
  const itemCount = useCountTile(useAdministrationItems(COUNT_PARAMS, items));
  const supplierCount = useCountTile(useAdministrationSuppliers(COUNT_PARAMS, suppliers));
  const pendingCount = useCountTile(usePurchaseRequests(PENDING_REQUESTS_PARAMS, pendingRequests));
  const awaitingCount = useCountTile(
    usePurchaseRequestsAwaitingDecision(AWAITING_DECISION_PARAMS, awaitingDecision),
  );
  const ordersAwaitingCount = useCountTile(
    usePurchaseOrdersAwaitingDecision(AWAITING_DECISION_PARAMS, ordersAwaiting),
  );
  const adjustmentsAwaitingCount = useCountTile(
    useStockAdjustmentsAwaitingDecision(AWAITING_DECISION_PARAMS, adjustmentsAwaiting),
  );
  const materialsAwaitingCount = useCountTile(
    useMaterialRequestsAwaitingDecision(AWAITING_DECISION_PARAMS, materialsAwaiting),
  );
  const awaitingIssueCount = useCountTile(
    useMaterialRequests(AWAITING_ISSUE_PARAMS, awaitingIssue),
  );
  const receivableCount = useCountTile(useReceivable(RECEIVABLE_PARAMS, receivable));
  const lowStockCount = useCountTile(useStockBalances(LOW_STOCK_PARAMS, lowStock));
  // The shared tile draws a name on one line only, and a document count's name is the longest — so
  // wherever one is drawn, however few counts stand beside it, they sit two a row and three from
  // `xl` (measured: two fit every name at 1024 px, three at 1280, 1440 and 1920, in both
  // languages). IT's home widens its five figures by breakpoint too (`ItHomePage.tsx:361`), but
  // three a row from `lg` and five from `xl`: its names are shorter. The registers' counts alone,
  // three at most, sit three a row from `lg`: a fourth column would stand empty and cut «Active
  // warehouses» at 1024 px. Two whole literals, so Tailwind finds both.
  const documentCount =
    pendingRequests ||
    awaitingDecision ||
    ordersAwaiting ||
    adjustmentsAwaiting ||
    materialsAwaiting ||
    awaitingIssue ||
    receivable ||
    lowStock;
  return (
    <div
      className={
        documentCount
          ? 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3'
          : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3'
      }
      data-administration-counts=""
    >
      {warehouses && (
        <StatCard
          label={t('administration.home.activeWarehouses')}
          icon={WarehouseIcon}
          to={COUNT_LINKS.warehouses}
          {...warehouseCount}
        />
      )}
      {items && (
        <StatCard
          label={t('administration.home.activeItems')}
          icon={BoxIcon}
          to={COUNT_LINKS.items}
          {...itemCount}
        />
      )}
      {suppliers && (
        <StatCard
          label={t('administration.home.activeSuppliers')}
          icon={BuildingIcon}
          to={COUNT_LINKS.suppliers}
          {...supplierCount}
        />
      )}
      {pendingRequests && (
        <StatCard
          label={t('administration.home.pendingPurchaseRequests')}
          icon={ClipboardIcon}
          to={COUNT_LINKS.purchaseRequests}
          {...pendingCount}
        />
      )}
      {awaitingDecision && (
        <StatCard
          label={t('administration.home.awaitingDecision')}
          icon={InboxIcon}
          to={COUNT_LINKS.awaitingDecision}
          {...awaitingCount}
        />
      )}
      {ordersAwaiting && (
        <StatCard
          label={t('administration.home.ordersAwaitingDecision')}
          icon={CartIcon}
          to={COUNT_LINKS.ordersAwaitingDecision}
          {...ordersAwaitingCount}
        />
      )}
      {adjustmentsAwaiting && (
        <StatCard
          label={t('administration.home.adjustmentsAwaitingDecision')}
          icon={EditIcon}
          to={COUNT_LINKS.adjustmentsAwaitingDecision}
          {...adjustmentsAwaitingCount}
        />
      )}
      {materialsAwaiting && (
        <StatCard
          label={t('administration.home.materialRequestsAwaitingDecision')}
          icon={FileIcon}
          to={COUNT_LINKS.materialRequestsAwaitingDecision}
          {...materialsAwaitingCount}
        />
      )}
      {awaitingIssue && (
        <StatCard
          label={t('administration.home.materialRequestsAwaitingIssue')}
          icon={UploadIcon}
          to={COUNT_LINKS.awaitingIssue}
          {...awaitingIssueCount}
        />
      )}
      {receivable && (
        <StatCard
          label={t('administration.home.dueDeliveries')}
          icon={InboxIcon}
          to={COUNT_LINKS.receivable}
          {...receivableCount}
        />
      )}
      {lowStock && (
        <StatCard
          label={t('administration.home.lowStock')}
          icon={LayersIcon}
          to={COUNT_LINKS.lowStock}
          {...lowStockCount}
        />
      )}
    </div>
  );
};

export const AdministrationHomePage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const shortcuts = ADMINISTRATION_SHORTCUTS.filter((card) => can(card.permission));
  const countWarehouses = can('administrationWarehouse.view');
  const countItems = can('administrationItem.view');
  const countSuppliers = can('administrationSupplier.view');
  const countPendingRequests = can('administrationPurchaseRequest.view');
  const countAwaitingDecision = can('administrationPurchaseRequest.approve');
  const countOrdersAwaiting = can('administrationPurchaseOrder.approve');
  const countAdjustmentsAwaiting = can('administrationStockAdjustment.approve');
  const countMaterialsAwaiting = can('administrationMaterialRequest.approve');
  const countAwaitingIssue =
    can('administrationStockIssue.create') && can('administrationMaterialRequest.view');
  // Under the key its list takes: `.view` opens the receipts, and not what is still to come.
  const countReceivable = can('administrationGoodsReceipt.create');
  const countLowStock = can('administrationStock.view');
  const anyCount =
    countWarehouses ||
    countItems ||
    countSuppliers ||
    countPendingRequests ||
    countAwaitingDecision ||
    countOrdersAwaiting ||
    countAdjustmentsAwaiting ||
    countMaterialsAwaiting ||
    countAwaitingIssue ||
    countReceivable ||
    countLowStock;

  return (
    <PageContainer>
      <PageHeader title={t('administration.home.title')} />
      {shortcuts.length === 0 && !anyCount ? (
        <EmptyState
          title={t('administration.home.noAccessTitle')}
          description={t('administration.home.noAccessBody')}
        />
      ) : (
        <div className="space-y-6">
          {anyCount && (
            <Counts
              warehouses={countWarehouses}
              items={countItems}
              suppliers={countSuppliers}
              pendingRequests={countPendingRequests}
              awaitingDecision={countAwaitingDecision}
              ordersAwaiting={countOrdersAwaiting}
              adjustmentsAwaiting={countAdjustmentsAwaiting}
              materialsAwaiting={countMaterialsAwaiting}
              awaitingIssue={countAwaitingIssue}
              receivable={countReceivable}
              lowStock={countLowStock}
            />
          )}
          {shortcuts.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              {shortcuts.map((card) => (
                <ShortcutCard
                  key={card.to}
                  to={card.to}
                  title={t(card.titleKey)}
                  description={t(card.descKey)}
                  icon={card.icon}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </PageContainer>
  );
};
