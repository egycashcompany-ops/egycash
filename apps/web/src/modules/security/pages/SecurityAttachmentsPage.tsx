// «مستندات الموظف» — the papers on a guard's security file (SEC-4, security-module-design §2.2).
//
// THE PAPERS ARE HR'S AND THERE IS NO COPY HERE. The owner was asked on 2026-11-30 whether the
// security department should collect its own «مستندات التعيين» and said no (D2): these are the
// same papers HR gathers on hiring, and a department holding a second copy ends up holding the
// stale one. So this screen reads HR's set through a platform seam and files a missing paper back
// into it — a document uploaded here is the document HR's own screen shows.
//
// WHAT THE SCREEN IS FOR IS «ما الناقص». A list of papers already filed is no use to a clerk
// chasing a packet, so there is a row for every type this person's job collects, whether or not
// anything is on it, and the missing required ones are the ones that stand out. The count in the
// header is the same question in one number.
//
// FILING IS NARROW ON PURPOSE. A clerk may put a paper into an EMPTY slot and nothing else: there
// is no replace and no delete here, because the papers are HR's and no decision authorises a
// second department overwriting them. The server refuses it too — this screen simply does not
// offer what it would refuse.
//
// ONE PERSON AT A TIME, and the person lives in the URL (`?employeeId=`). A row on «بيانات
// الموظفين» can therefore link straight here, and a refresh keeps the file open.
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type Locale, type SecurityEmployeeDocumentDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { get } from '../../../shared/lib/api-client';
import { localized } from '../../../shared/lib/format';
import { evenGaps } from '../lib/register-columns';
import { securityDate } from '../lib/security-date';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  useEmployeeDocuments,
  useSecurityEmployees,
  useUploadEmployeeDocument,
} from '../api/security-queries';

/** An absent fact prints as an em dash, never as an empty cell that reads like a bug. */
const DASH = '—';

/**
 * The same outer cap the route applies.
 *
 * Checked HERE as well so a clerk who picked the wrong scan is told so before waiting for a 25 MB
 * upload to be refused — the server's cap is the authoritative one and stays where it is.
 */
const MAX_MB = 25;

export const SecurityAttachmentsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  const employeeId = sp.get('employeeId') ?? '';
  const [search, setSearch] = useState('');
  /** The slot the file dialog was opened for — one hidden input serves every row. */
  const pendingType = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const canUpload = can('employeeDocument.upload');

  // The picker searches the security register itself, as the letters dialog does. Everybody,
  // not only current staff: a leaver's file still has papers on it, and «صورة الرقم القومى» of
  // somebody who left last year is exactly the kind of thing a clerk comes here to find.
  const employees = useSecurityEmployees(
    {
      page: 1,
      pageSize: 25,
      sortBy: 'name',
      sortDir: 'asc',
      status: 'all',
      ...(search.trim() === '' ? {} : { search: search.trim() }),
    },
    employeeId === '',
  );

  const set = useEmployeeDocuments(employeeId);
  const upload = useUploadEmployeeDocument(employeeId);

  const pick = (id: string): void => {
    const next = new URLSearchParams(sp);
    next.set('employeeId', id);
    setSp(next, { replace: false });
  };

  const clear = (): void => {
    const next = new URLSearchParams(sp);
    next.delete('employeeId');
    setSp(next, { replace: false });
  };

  const open = async (fileId: string): Promise<void> => {
    try {
      // A stored file is not addressable by URL — the download endpoint wants the session's
      // header, which `window.open` cannot send — so the capability ticket is fetched first.
      const ticket = await get<{ url: string }>(`/platform/files/${fileId}/download?mode=ticket`);
      window.open(ticket.url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('common.error'));
    }
  };

  const askForFile = (typeKey: string): void => {
    pendingType.current = typeKey;
    inputRef.current?.click();
  };

  const send = async (file: File): Promise<void> => {
    const typeKey = pendingType.current;
    if (typeKey === null) return;
    if (file.size > MAX_MB * 1024 * 1024) {
      toast.error(t('security.attachments.tooLarge', { mb: MAX_MB }));
      pendingType.current = null;
      if (inputRef.current !== null) inputRef.current.value = '';
      return;
    }
    const form = new FormData();
    form.append('file', file);
    form.append('typeKey', typeKey);
    try {
      await upload.mutateAsync(form);
      toast.success(t('security.attachments.filed'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('common.error'));
    } finally {
      pendingType.current = null;
      if (inputRef.current !== null) inputRef.current.value = '';
    }
  };

  const rows = set.data?.documents ?? [];
  const missing = rows.filter((row) => row.required && row.file === null).length;

  const columns: Column<SecurityEmployeeDocumentDto>[] = [
    {
      key: 'typeName',
      header: t('security.attachments.paper'),
      render: (row) => (
        <span className="flex items-center gap-2">
          <span>{localized(row.typeName, locale)}</span>
          {row.required && (
            <span className="rounded bg-slate-100 px-1 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {t('security.attachments.required')}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'state',
      header: t('security.attachments.state'),
      render: (row) =>
        row.file === null ? (
          <span
            className={
              row.required
                ? 'font-medium text-amber-700 dark:text-amber-400'
                : 'text-slate-500 dark:text-slate-400'
            }
          >
            {t('security.attachments.notFiled')}
          </span>
        ) : (
          <span className="text-emerald-700 dark:text-emerald-400">
            {t('security.attachments.filedState')}
          </span>
        ),
    },
    {
      key: 'uploadedAt',
      header: t('security.attachments.uploadedAt'),
      render: (row) => (
        <span className="tabular-nums">
          {row.file === null ? DASH : securityDate(row.file.uploadedAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      // No `align: 'end'` — see `lib/register-columns.ts`: this column takes the table's leftover
      // width, and its content stays beside the row rather than at the far edge of the board.
      render: (row) => (
        <span className="flex items-center gap-2">
          {row.file !== null && (
            <button
              type="button"
              data-open-document={row.typeKey}
              className="rounded px-2 py-1 text-xs text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-950/40"
              onClick={() => void open(row.file?.fileId ?? '')}
            >
              {t('security.attachments.open')}
            </button>
          )}
          {/* Only an EMPTY slot, and only while HR has not closed the set. A filled slot is HR's
              to replace, and the server says so — so the button is not here to be pressed. */}
          {row.file === null && canUpload && set.data?.completed !== true && (
            <button
              type="button"
              data-file-document={row.typeKey}
              disabled={upload.isPending}
              className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800"
              onClick={() => askForFile(row.typeKey)}
            >
              {t('security.attachments.file')}
            </button>
          )}
        </span>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader title={t('security.attachments.title')} />
      <p className="text-sm text-slate-500 dark:text-slate-400">
        {t('security.attachments.subtitle')}
      </p>

      <input
        ref={inputRef}
        type="file"
        accept="application/pdf"
        className="sr-only"
        data-document-input
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file !== undefined) void send(file);
        }}
      />

      {employeeId === '' ? (
        <section className="space-y-3" data-employee-picker>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t('security.attachments.pickSomebody')}
          </p>
          <SearchInput value={search} onChange={setSearch} />
          <div className="max-h-96 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
            {employees.data?.items.length === 0 ? (
              <p className="p-3 text-sm text-slate-500 dark:text-slate-400">
                {t('security.attachments.nobody')}
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-700">
                {(employees.data?.items ?? []).map((row) => (
                  <li key={row.employeeId}>
                    <button
                      type="button"
                      data-pick-employee={row.employeeId}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                      onClick={() => pick(row.employeeId)}
                    >
                      <span className="truncate">{row.fullNameAr}</span>
                      <span className="shrink-0 text-xs tabular-nums text-slate-400">
                        {row.code}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-medium">{set.data?.employeeName ?? DASH}</p>
              <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {set.data?.employeeCode ?? DASH}
              </p>
            </div>
            <button
              type="button"
              data-change-employee
              className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
              onClick={clear}
            >
              {t('security.attachments.changeEmployee')}
            </button>
          </div>

          {/* «we cannot ask» is not «he owes nothing» — the server answers 503 when no module owns
              hiring documents, and saying so is the only honest thing to draw. */}
          {set.isError && (
            <p
              className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
              data-documents-error
            >
              {set.error instanceof Error ? set.error.message : t('common.error')}
            </p>
          )}

          {set.data !== undefined && (
            <>
              {missing > 0 && (
                <p className="text-sm text-amber-700 dark:text-amber-400" data-missing-count>
                  {t('security.attachments.missing', { count: missing })}
                </p>
              )}
              {/* Most of the workforce was registered directly rather than through recruitment, so
                  no set exists until the first paper is filed. HR opens it then; this says so
                  rather than showing an empty table as though the papers had gone missing. */}
              {set.data.setId === null && (
                <p className="text-sm text-slate-500 dark:text-slate-400" data-no-set>
                  {t('security.attachments.noSet')}
                </p>
              )}
              {set.data.completed && (
                <p className="text-sm text-slate-500 dark:text-slate-400" data-set-completed>
                  {t('security.attachments.completed')}
                </p>
              )}
              <DataTable
                rows={rows}
                /* The last column takes the width the others did not need, so the gap between
                   every pair of columns is the same one — «اظبط المسافات», 2026-12-28. */
                columns={evenGaps(columns)}
                rowKey={(row) => row.typeKey}
                loading={set.isLoading}
                empty={t('security.attachments.noTypes')}
                /* Every cell on one line, as in every other security register — «كل حاجه تاخد
                   مساحتها», 2026-12-13. Every column here holds a word or a date. */
                nowrap
              />
            </>
          )}
        </section>
      )}
    </PageContainer>
  );
};
