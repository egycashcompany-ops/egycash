// «أوراق الترخيص» — the register of the packet's letters, and where a new one is produced
// (SEC-2a, security-module-design §4).
//
// A letter here is a thing that HAPPENED: it was generated, printed, and carried to قسم شرطة
// العجوزة. So this page reads a log rather than a list of records to edit — there is no row edit
// and no delete, and a mistake is corrected by generating the letter again (the manifest's
// permission comment says why).
//
// WHAT A ROW SHOWS, and what it deliberately does not: the letter's kind, the people it names by
// CODE and NAME, when it was produced and by whom. Not the national ID — the register is a page a
// clerk may open with `securityLicenceLetter.view` alone, and the digits are gated by
// `securityEmployee.viewSensitive`, which is also what generating demands. The digits are on the
// PAPER, which is what that grant buys.
//
// «طباعة» fetches the stored render and writes it into a tab. The stored render, not a fresh one:
// a letter filed last week prints as it was filed (`letter.model.ts` — the snapshot rule).
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  SECURITY_LICENCE_LETTER_KINDS,
  type SecurityLicenceLetterDto,
  type SecurityLicenceLetterKind,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Pagination } from '../../../shared/ui/Pagination';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Select } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { toReaderNumeral } from '../../../shared/lib/format';
import { evenGaps } from '../lib/register-columns';
import { securityDateTime } from '../lib/security-date';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { getLicenceLetterHtml } from '../api/security-api';
import { useLicenceLetters } from '../api/security-queries';
import { LicenceLetterDialog } from '../components/LicenceLetterDialog';

const REMEMBERED_FILTERS = ['kind', 'size'] as const;
const DEFAULT_PAGE_SIZE = 25;

export const SecurityLicenceLettersPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state) => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const [dialogOpen, setDialogOpen] = useState(false);

  const page = Number(sp.get('page') ?? '1');
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE));
  const kindParam = sp.get('kind');
  const kind = (SECURITY_LICENCE_LETTER_KINDS as readonly string[]).includes(kindParam ?? '')
    ? (kindParam as SecurityLicenceLetterKind)
    : undefined;

  const letters = useLicenceLetters({
    page,
    pageSize,
    ...(kind === undefined ? {} : { kind }),
  });

  /** `replace`: narrowing a log is a view of it, not a place to go Back to. */
  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [name, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(name);
      else next.set(name, value);
    }
    // Back to the first page when a FILTER changes — but NOT when the caller is changing the page
    // itself. Deleting it unconditionally set «التالي»'s page number and threw it away in the same
    // call, so the button did nothing at all (owner, 2026-12-30).
    if (!('page' in updates)) next.delete('page');
    setSp(next, { replace: true });
  };

  /**
   * The tab is opened BEFORE the fetch, with a word in it: a popup opened after an await is one
   * the browser did not see the click for, and it blocks it.
   */
  const print = async (letter: SecurityLicenceLetterDto): Promise<void> => {
    const win = openPrintWindow(t('common.loading'));
    if (win === null) {
      toast.error(t('security.licenceLetters.popupBlocked'));
      return;
    }
    try {
      writePrintWindow(win, await getLicenceLetterHtml(letter.id));
    } catch {
      win.close();
      toast.error(t('security.licenceLetters.printFailed'));
    }
  };

  const columns: Column<SecurityLicenceLetterDto>[] = [
    {
      key: 'kind',
      header: t('security.licenceLetters.columns.kind'),
      render: (row) => t(`security.licenceLetters.kind.${row.kind}`),
    },
    {
      key: 'people',
      header: t('security.licenceLetters.columns.people'),
      render: (row) => (
        <span className="block max-w-[28rem] truncate">
          {row.rows.map((person) => person.fullNameAr).join(' · ')}
        </span>
      ),
    },
    {
      key: 'count',
      header: t('security.licenceLetters.columns.count'),
      align: 'center',
      render: (row) => (
        <span className="tabular-nums">{toReaderNumeral(row.rows.length, locale)}</span>
      ),
    },
    {
      key: 'incomplete',
      header: t('security.licenceLetters.columns.incomplete'),
      align: 'center',
      render: (row) =>
        row.incomplete.length === 0 ? (
          <span className="text-slate-300 dark:text-slate-600">—</span>
        ) : (
          // What HR had nothing on file for when the letter printed. It is a dotted line on the
          // paper, so the clerk is told here rather than finding it at the station.
          <Badge tone="warning" size="sm">
            {t('security.licenceLetters.gaps', { count: row.incomplete.length })}
          </Badge>
        ),
    },
    {
      key: 'generatedAt',
      header: t('security.licenceLetters.columns.generatedAt'),
      render: (row) => securityDateTime(row.generatedAt),
    },
    {
      key: 'actions',
      header: '',
      // At the far edge of the row, as in every security register — «دول لا فالشمال خالص زي
      // مكانو» (the owner, 2026-12-28).
      align: 'end',
      render: (row) => (
        <Button variant="secondary" size="sm" onClick={() => void print(row)}>
          {t('common.print')}
        </Button>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('security.licenceLetters.title')}
        toolbar={
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t('security.licenceLetters.subtitle')}
          </p>
        }
        actions={
          // Both grants, because both are what the server demands: the letter prints the digits.
          can('securityLicenceLetter.generate') && can('securityEmployee.viewSensitive') ? (
            <Button onClick={() => setDialogOpen(true)}>
              {t('security.licenceLetters.generate')}
            </Button>
          ) : undefined
        }
      />

      <div className={BOARD_FRAME} data-licence-letters-page="true">
        <FilterBar>
          <Select
            value={kind ?? ''}
            aria-label={t('security.licenceLetters.columns.kind')}
            onChange={(e) => patch({ kind: e.target.value })}
          >
            <option value="">{t('security.licenceLetters.allKinds')}</option>
            {SECURITY_LICENCE_LETTER_KINDS.map((one) => (
              <option key={one} value={one}>
                {t(`security.licenceLetters.kind.${one}`)}
              </option>
            ))}
          </Select>
        </FilterBar>

        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            /* The last column takes the width the others did not need, so the gap between every
               pair of columns is the same one — «اظبط المسافات», 2026-12-28. */
            columns={evenGaps(columns)}
            rows={letters.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={letters.isLoading}
            error={letters.error}
            empty={t('security.licenceLetters.empty')}
            /* Every cell on one line, as in every other security register — «كل حاجه تاخد
               مساحتها», 2026-12-13. The list of names is capped and clipped by its own cell. */
            nowrap
          />
        </div>

        {letters.data !== undefined && (
          <Pagination
            meta={letters.data.meta}
            onPageChange={(next) => patch({ page: String(next) })}
            onPageSizeChange={(next) => patch({ size: String(next) })}
          />
        )}
      </div>

      <LicenceLetterDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onGenerated={(letter) => void print(letter)}
      />
    </PageContainer>
  );
};
