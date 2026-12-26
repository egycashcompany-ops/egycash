// حسابات بوابة العملاء — the staff screen that gives a customer a login.
//
// It creates a PLATFORM account and hands back a one-time setup link; the customer chooses their
// own password from it. There is deliberately no password field on this screen, and no way to read
// one: everything about being an account — resets, unlock, TOTP, sessions, the audit timeline —
// stays where every other account's does, one link away in System Administration.
//
// The list itself is gold's «مستخدمو بوابة العملاء» (PortalUsers.jsx): الاسم → اسم المستخدم →
// الجهة → الهاتف → الحالة, a Power / pencil / bin trio on every row, «مستخدم جديد» in the table's
// toolbar beside the search, the whole list on one page, and «لا يوجد مستخدمون» under the Inbox.
import { useMemo, useState, type SVGProps } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Link } from 'react-router-dom';
import {
  MAX_PAGE_SIZE,
  type GoldPortalAccountDto,
  type PageMeta,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Pagination } from '../../../shared/ui/Pagination';
import { Button } from '../../../shared/ui/Button';
import { StatusBadge, type Tone } from '../../../shared/ui/Badge';
import { EditIcon, PlusIcon, TrashIcon } from '../../../shared/ui/icons';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { fmtDate } from '../lib/gold-format';
import {
  useChangeGoldPortalAccountStatus,
  useDeleteGoldPortalAccount,
  useGoldPortalAccounts,
  useResendGoldPortalSetupLink,
} from '../api/gold-queries';
import { GoldFigure } from '../components/GoldFigure';
import { PortalAccountDialog } from '../components/PortalAccountDialog';
import { OwnerName } from '../components/OwnerMark';
import { useGoldConfirm, type GoldConfirmOptions } from '../components/GoldConfirm';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';

/** Remembered across visits: this screen's filters. `page` is derived, never kept. */
const REMEMBERED_FILTERS = ['q'] as const;

/**
 * Gold listed every portal user in one scroll: its query returned a plain array and the table was
 * never given a pager (PortalUsers.jsx:64, DataTable.jsx:73). The server pages everything, so this
 * asks for the largest page it serves — in practice the whole list — and the pager below only
 * appears past that, rather than silently dropping the hundred-and-first login.
 */
const PAGE_SIZE = MAX_PAGE_SIZE;

export const portalAccountsHasPager = (meta: PageMeta | undefined): boolean =>
  meta !== undefined && meta.totalPages > 1;

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** Gold's delete question (PortalUsers.jsx:39): red, with «حذف» on the button. */
export const portalAccountDeleteQuestion = (t: Translate, name: string): GoldConfirmOptions => ({
  message: t('gold.portalAccounts.deletePrompt', { name }),
  confirmLabel: t('gold.common.delete'),
  danger: true,
});

/**
 * Gold's one badge: «نشط» or «غير نشط» (StatusBadge, format.js:40). A suspended login is gold's
 * inactive one; the platform's other two states (invited, archived) had no gold counterpart and
 * keep the platform's word.
 */
export const portalAccountStatusBadge = (
  t: Translate,
  status: string,
): { tone: Tone; label: string } => {
  if (status === 'active') return { tone: 'success', label: t('gold.activeStatus.active') };
  if (status === 'suspended') return { tone: 'neutral', label: t('gold.activeStatus.inactive') };
  return { tone: 'neutral', label: t(`systemAdmin.users.status.${status}`) };
};

/** Gold's Power button (lucide `Power`), which the shared icon set does not carry. */
const PowerIcon = (props: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    <path d="M12 2v10" />
    <path d="M18.4 6.6a9 9 0 1 1-12.77.04" />
  </svg>
);

export const GoldPortalAccountsPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const search = sp.get('q') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const paramsKey = sp.toString();

  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    if (!('page' in updates)) next.delete('page');
    setSp(next);
  };

  const params = useMemo(
    () => ({ page, pageSize: PAGE_SIZE, ...(search === '' ? {} : { search }) }),
    [paramsKey],
  );
  const { data, isLoading, isError, error, refetch } = useGoldPortalAccounts(params);
  const changeStatus = useChangeGoldPortalAccountStatus();
  const remove = useDeleteGoldPortalAccount();
  const resend = useResendGoldPortalSetupLink();
  const { confirm, confirmElement } = useGoldConfirm();

  const [dialog, setDialog] = useState<{ open: boolean; row: GoldPortalAccountDto | null }>({
    open: false,
    row: null,
  });

  const fail = (err: unknown): void => {
    toast.error(err instanceof Error ? err.message : t('common.error'));
  };

  const toggle = async (row: GoldPortalAccountDto): Promise<void> => {
    try {
      await changeStatus.mutateAsync({
        id: row.id,
        body: { status: row.status === 'suspended' ? 'active' : 'suspended', version: row.version },
      });
      toast.success(t('gold.common.saved'));
    } catch (err) {
      fail(err);
    }
  };

  const onDelete = async (row: GoldPortalAccountDto): Promise<void> => {
    if (!(await confirm(portalAccountDeleteQuestion(t, row.fullName)))) return;
    try {
      await remove.mutateAsync(row.id);
      toast.success(t('gold.common.deleted'));
    } catch (err) {
      fail(err);
    }
  };

  const onResend = async (row: GoldPortalAccountDto): Promise<void> => {
    try {
      await resend.mutateAsync(row.id);
      toast.success(t('gold.portalAccounts.linkSent'));
    } catch (err) {
      fail(err);
    }
  };

  const columns: Column<GoldPortalAccountDto>[] = [
    {
      key: 'name',
      header: t('gold.portalAccounts.name'),
      render: (r) => (
        <span className="font-medium text-slate-900 dark:text-slate-50">{r.fullName}</span>
      ),
    },
    {
      key: 'username',
      header: t('gold.portalAccounts.username'),
      render: (r) => r.username ?? '—',
    },
    {
      key: 'company',
      header: t('gold.portalAccounts.company'),
      // The company's logo leads its name, as everywhere else an owner is shown.
      render: (r) => <OwnerName companyId={r.companyId} name={r.companyName} />,
    },
    { key: 'phone', header: t('gold.portalAccounts.phone'), render: (r) => r.phone ?? '—' },
    {
      key: 'state',
      header: t('gold.common.status'),
      // Two different facts, side by side on purpose: `status` is what WE did to the account,
      // `accountStatus` is how far the customer got with it. "Suspended" and "never activated" are
      // different problems with different answers.
      render: (r) => {
        const badge = portalAccountStatusBadge(t, r.status);
        return (
          <span className="flex items-center gap-1.5">
            <StatusBadge tone={badge.tone} label={badge.label} />
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {t(`systemAdmin.users.accountStatus.${r.accountStatus}`)}
            </span>
          </span>
        );
      },
    },
    {
      key: 'lastLogin',
      header: t('gold.portalAccounts.lastLogin'),
      render: (r) => (r.lastLoginAt === null ? '—' : fmtDate(r.lastLoginAt, locale)),
    },
    {
      key: 'actions',
      header: '',
      align: 'end',
      render: (r) => {
        const toggleLabel =
          r.status === 'suspended'
            ? t('gold.portalAccounts.reactivate')
            : t('gold.portalAccounts.suspend');
        return (
          <div className="flex justify-end gap-1">
            <Can permission="goldPortalAccount.edit">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  void onResend(r);
                }}
              >
                {t('gold.portalAccounts.resend')}
              </Button>
            </Can>
            <Can permission="user.view">
              <Link
                to={`/system/users/${r.id}`}
                className="rounded-lg px-2 py-1 text-sm text-brand-700 hover:bg-slate-100 dark:text-brand-300 dark:hover:bg-slate-800"
              >
                {t('gold.portalAccounts.manageAccount')}
              </Link>
            </Can>
            {/* Gold's three, in gold's order (PortalUsers.jsx:54-56): Power, pencil, bin. The
                Power icon alone does not say which way it goes, so its tooltip does. */}
            <Can permission="goldPortalAccount.edit">
              <Button
                variant="ghost"
                size="sm"
                title={toggleLabel}
                aria-label={`${toggleLabel} — ${r.fullName}`}
                onClick={() => {
                  void toggle(r);
                }}
              >
                <PowerIcon className="h-4 w-4" />
              </Button>
            </Can>
            <Can permission="goldPortalAccount.edit">
              <Button
                variant="ghost"
                size="sm"
                title={t('gold.common.edit')}
                aria-label={`${t('gold.common.edit')} — ${r.fullName}`}
                onClick={() => {
                  setDialog({ open: true, row: r });
                }}
              >
                <EditIcon className="h-4 w-4" />
              </Button>
            </Can>
            <Can permission="goldPortalAccount.delete">
              <Button
                variant="ghost-danger"
                size="sm"
                title={t('gold.common.delete')}
                aria-label={`${t('gold.common.delete')} — ${r.fullName}`}
                onClick={() => {
                  void onDelete(r);
                }}
              >
                <TrashIcon className="h-4 w-4" />
              </Button>
            </Can>
          </div>
        );
      },
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('gold.portalAccounts.title')}
        figures={
          data === undefined ? undefined : (
            <GoldFigure value={data.meta.totalItems} label={t('gold.figure.accounts')} />
          )
        }
      />

      <div className="space-y-4">
        <FilterBar
          // Gold's toolbar row was the search, then «مستخدم جديد» (PortalUsers.jsx:66-67) — the
          // button sat beside the search, not up by the title.
          trailing={
            <Can permission="goldPortalAccount.create">
              <Button
                size="sm"
                leftIcon={<PlusIcon className="h-4 w-4" />}
                onClick={() => {
                  setDialog({ open: true, row: null });
                }}
              >
                {t('gold.portalAccounts.new')}
              </Button>
            </Can>
          }
        >
          <SearchInput
            value={search}
            onChange={(value) => {
              patch({ q: value });
            }}
            placeholder={t('gold.portalAccounts.searchPlaceholder')}
            className="min-w-[200px] flex-1"
          />
        </FilterBar>

        <DataTable
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(r) => r.id}
          loading={isLoading}
          error={isError ? error : undefined}
          onRetry={() => {
            void refetch();
          }}
          empty={<EmptyState title={t('gold.portalAccounts.empty')} />}
        />
        {data !== undefined && portalAccountsHasPager(data.meta) && (
          <Pagination
            meta={data.meta}
            onPageChange={(next) => {
              patch({ page: String(next) });
            }}
          />
        )}
      </div>

      {dialog.open && (
        <PortalAccountDialog
          account={dialog.row}
          onClose={() => {
            setDialog({ open: false, row: null });
          }}
        />
      )}
      {confirmElement}
    </PageContainer>
  );
};
