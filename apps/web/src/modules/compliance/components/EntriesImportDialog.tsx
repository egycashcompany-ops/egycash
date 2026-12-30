// «Bulk Upload»: the department's workbook, read whole, shown for what it would do, and only then
// written.
//
// THE PREVIEW IS NOT A COURTESY. One upload writes thousands of rows, so the workbook is read twice:
// once writing nothing and answering what it would write, and once for real after somebody has read
// that. THE SAME `File` GOES BOTH TIMES — it is held here between the two calls — so what is written
// is what was agreed to, and nothing of the workbook waits on the server in between.
//
// Whose rows it is set against: the caller's own. The responsible person's workbook is the
// department's list; anyone else's adds to and corrects the rows they entered, and says nothing of
// anybody else's. Taking out the rows a newer workbook no longer has is the responsible person's
// choice alone, unticked each time, as deleting a row is.
import { useState } from 'react';
import {
  COMPLIANCE_IMPORT_MAX_MB,
  type ComplianceImportReportDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { saveBlob } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { buildXlsxBook } from '../../../shared/lib/xlsx-writer';
import { Button } from '../../../shared/ui/Button';
import { Dialog } from '../../../shared/ui/Dialog';
import { FileUpload } from '../../../shared/ui/FileUpload';
import { Spinner } from '../../../shared/ui/Spinner';
import { Checkbox } from '../../../shared/ui/form';
import { DownloadIcon } from '../../../shared/ui/icons';
import { useImportEntries } from '../api/compliance-queries';
import { emptyWorkbook } from '../lib/negative-lists';

const XLSX = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The counts of one list, in the order they are read: what came in, then what became of it. */
const COUNTS = ['rows', 'added', 'updated', 'unchanged', 'leftOut', 'missing'] as const;

/** A list of things to look at, each on its line — scrolled past a screenful. */
const Notes = ({ title, lines }: { title: string; lines: readonly string[] }): JSX.Element => (
  <section>
    <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h3>
    <ul className="max-h-40 space-y-1 overflow-y-auto text-sm text-amber-700 dark:text-amber-300">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  </section>
);

/** What a workbook would do, or did. */
export const ImportReport = ({ report }: { report: ComplianceImportReportDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const more = report.problemCount - report.problems.length;
  return (
    <div className="space-y-4">
      {report.mode === 'applied' && (
        <p
          role="status"
          className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
        >
          {t('compliance.import.done')}
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
            <tr>
              <th className="px-3 py-2 text-start font-medium">{t('compliance.import.list')}</th>
              {COUNTS.map((count) => (
                <th key={count} className="px-3 py-2 text-start font-medium">
                  {t(
                    count === 'missing' && report.removedMissing
                      ? 'compliance.import.count.removed'
                      : `compliance.import.count.${count}`,
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.lists.map((line) => (
              <tr key={line.list} className="border-t border-slate-100 dark:border-slate-800">
                <th
                  scope="row"
                  className="px-3 py-2 text-start font-medium text-slate-800 dark:text-slate-100"
                >
                  {t(`compliance.lists.tab.${line.list}`)}
                </th>
                {COUNTS.map((count) => (
                  <td key={count} className="px-3 py-2 tabular-nums">
                    {formatNumber(line[count], locale)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.problems.length > 0 && (
        <Notes
          title={t('compliance.import.problems', { n: formatNumber(report.problemCount, locale) })}
          lines={[
            ...report.problems.map(
              ({ sheet, row, problem }) =>
                `${t('compliance.import.at', { sheet, row })} — ${t(`compliance.import.problem.${problem}`)}`,
            ),
            ...(more > 0
              ? [t('compliance.import.moreProblems', { n: formatNumber(more, locale) })]
              : []),
          ]}
        />
      )}
      {report.unknownColumns.length > 0 && (
        <Notes
          title={t('compliance.import.unknownColumns')}
          lines={report.unknownColumns.map(({ sheet, column, heading }) =>
            heading === ''
              ? t('compliance.import.columnUntitled', { sheet, column })
              : t('compliance.import.column', { sheet, column, heading }),
          )}
        />
      )}
      {report.unknownSheets.length > 0 && (
        <Notes title={t('compliance.import.unknownSheets')} lines={report.unknownSheets} />
      )}
    </div>
  );
};

export const EntriesImportDialog = ({
  folderId,
  manager,
  onClose,
}: {
  folderId: string;
  manager: boolean;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ComplianceImportReportDto | null>(null);
  const [removeMissing, setRemoveMissing] = useState(false);
  const run = useImportEntries(folderId);
  const applied = report?.mode === 'applied';
  const missing = report?.lists.reduce((sum, line) => sum + line.missing, 0) ?? 0;
  const writes =
    report?.lists.some((line) => line.added + line.updated > 0) === true ||
    (removeMissing && missing > 0);

  const send = (apply: boolean): void => {
    if (file === null) return;
    run.mutate({ file, apply, removeMissing: apply && removeMissing }, { onSuccess: setReport });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('compliance.import.title')}
      size="xl"
      // A click that missed the panel must not throw away a workbook somebody waited on.
      dismissOnOutsideClick={false}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.close')}
          </Button>
          {report === null ? (
            <Button disabled={file === null} loading={run.isPending} onClick={() => send(false)}>
              {t('compliance.import.preview')}
            </Button>
          ) : (
            !applied && (
              <Button disabled={!writes} loading={run.isPending} onClick={() => send(true)}>
                {t('compliance.import.apply')}
              </Button>
            )
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="min-w-0 flex-1 text-sm text-slate-600 dark:text-slate-300">
            {t(manager ? 'compliance.import.introManager' : 'compliance.import.intro')}
          </p>
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<DownloadIcon className="h-4 w-4" />}
            onClick={() =>
              saveBlob(buildXlsxBook(emptyWorkbook()), `${t('compliance.import.emptyName')}.xlsx`)
            }
          >
            {t('compliance.import.empty')}
          </Button>
        </div>

        {!applied && (
          <FileUpload
            accept={XLSX}
            maxSizeMb={COMPLIANCE_IMPORT_MAX_MB}
            disabled={run.isPending}
            onFiles={([picked]) => {
              setFile(picked ?? null);
              // The report on the screen is the last workbook's: nobody may agree to it now.
              setReport(null);
              setRemoveMissing(false);
              run.reset();
            }}
          />
        )}

        {run.isPending && (
          <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
            <Spinner />
            {t(report === null ? 'compliance.import.reading' : 'compliance.import.writing')}
          </p>
        )}
        {run.isError && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
          >
            {errorMessage(run.error, locale)}
          </p>
        )}

        {report !== null && <ImportReport report={report} />}
        {report !== null && !applied && !writes && missing === 0 && (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t('compliance.import.nothing')}
          </p>
        )}
        {report !== null && !applied && manager && missing > 0 && (
          <Checkbox
            label={t('compliance.import.removeMissing', { n: formatNumber(missing, locale) })}
            checked={removeMissing}
            disabled={run.isPending}
            onChange={(event) => setRemoveMissing(event.target.checked)}
          />
        )}
      </div>
    </Dialog>
  );
};
