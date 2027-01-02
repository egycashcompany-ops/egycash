// Upload the ministry's sheets, see what they would do, then agree to it.
//
// ONE DIALOG FOR BOTH REGISTERS. «بيان كشف السلاح» and «بيان كشف المزاولة» are read the same way
// and only the register differs, so this takes it as a prop. Two components would be two places to
// fix the same bug.
//
// THE PREVIEW IS NOT A COURTESY. One upload writes across every branch in a register at once, with
// no undo, so the sheets are read twice: once with `apply: false`, which writes nothing and reports
// exactly what it would write, and once for real only after somebody has looked at that and said
// yes. THE SAME `File` OBJECTS GO BOTH TIMES — they are held here between the two calls and posted
// again, so the run cannot differ from the preview that was agreed to and nothing of the sheet sits
// on the server in between.
//
// THE ROWS WAITING ON A PERSON ARE THE POINT OF THIS SCREEN. The matcher resolves a row by the name
// and stops — exactly one employee, or nothing is written — and on the set these registers were
// filled from that left 190 of 1 025 rows unresolved, nearly all of them one man under two
// spellings. Beside each the server puts the nearest employee it found, with the code and the
// branch, and a tick here is recorded as a DECISION: the rule that keeps a legal document off the
// wrong man is not loosened by the screen, it is answered by a person.
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  type LicenceImportDecisionDto,
  type LicenceImportRegister,
  type LicenceImportReportDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { FileUpload } from '../../../shared/ui/FileUpload';
import { Spinner } from '../../../shared/ui/Spinner';
import { Badge } from '../../../shared/ui/Badge';
import { securityDate } from '../lib/security-date';

const DOCX = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MAX_MB = 20;

/** One number and what it counts. Nothing here is pressable: the counts are a report, not a form. */
const Count = ({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}): JSX.Element => (
  <div className={`rounded-lg border px-3 py-2 ${tone}`}>
    <div className="text-xl font-semibold tabular-nums">{value}</div>
    <div className="text-xs">{label}</div>
  </div>
);

export const LicenceImportDialog = ({
  register,
  open,
  onClose,
  onApplied,
}: {
  register: LicenceImportRegister;
  open: boolean;
  onClose: () => void;
  /** The register reloads itself once something was actually written. */
  onApplied: () => void;
}): JSX.Element => {
  const t = useT();
  const [files, setFiles] = useState<File[]>([]);
  const [branch, setBranch] = useState('');
  const [report, setReport] = useState<LicenceImportReportDto | null>(null);
  /** Which holding rows the operator has said yes to: row position → employee code. */
  const [ticked, setTicked] = useState<Map<number, string>>(new Map());

  const reset = (): void => {
    setFiles([]);
    setBranch('');
    setReport(null);
    setTicked(new Map());
  };

  const run = useMutation({
    mutationFn: async (apply: boolean): Promise<LicenceImportReportDto> => {
      const { importLicenceSheets } = await import('../api/security-api');
      const decisions: LicenceImportDecisionDto[] = [...ticked].map(([at, code]) => ({ at, code }));
      return await importLicenceSheets(register, files, { apply, branch, decisions });
    },
    onSuccess: (next) => {
      setReport(next);
      // A preview's ticks still stand: the operator read them on this very report. An applied run
      // has written them, so they go — pressing apply twice must not write a second time.
      if (next.mode === 'applied') {
        setTicked(new Map());
        onApplied();
      }
    },
  });

  const applied = report?.mode === 'applied';
  const counts = report?.counts;

  const closeAndReset = (): void => {
    reset();
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={closeAndReset}
      title={t(`security.licenceImport.title.${register}`)}
      size="xl"
      // A click that missed the panel must not throw away an upload somebody waited on.
      dismissOnOutsideClick={false}
      footer={
        <div className="flex items-center justify-end gap-3">
          <Button variant="secondary" onClick={closeAndReset}>
            {t('common.close')}
          </Button>
          {report === null ? (
            <Button
              disabled={files.length === 0 || run.isPending}
              onClick={() => run.mutate(false)}
            >
              {t('security.licenceImport.preview')}
            </Button>
          ) : (
            <Button
              disabled={applied || run.isPending || (counts?.matched ?? 0) === 0}
              onClick={() => run.mutate(true)}
            >
              {t('security.licenceImport.apply')}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {t(`security.licenceImport.takes.${register}`)}
        </p>

        <FileUpload
          accept={DOCX}
          multiple
          maxSizeMb={MAX_MB}
          initialFiles={files}
          disabled={run.isPending || applied}
          onFiles={(next) => {
            setFiles(next);
            // A new set of sheets makes the report on the screen stale, and a stale report is the
            // one thing nobody must ever press apply on.
            setReport(null);
            setTicked(new Map());
          }}
        />

        <label className="block text-sm">
          <span className="mb-1 block text-slate-600 dark:text-slate-400">
            {t('security.licenceImport.fallbackBranch')}
          </span>
          <input
            type="text"
            value={branch}
            disabled={run.isPending || applied}
            onChange={(e) => {
              setBranch(e.target.value);
              setReport(null);
            }}
            placeholder={t('security.licenceImport.fallbackBranchHint')}
            className="w-full rounded-md border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
          />
        </label>

        {run.isPending ? (
          <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
            <Spinner />
            <span>{files.map((file) => file.name).join('، ')}</span>
          </div>
        ) : null}

        {run.isError ? (
          <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950 dark:text-rose-300">
            {run.error instanceof Error ? run.error.message : String(run.error)}
          </p>
        ) : null}

        {report !== null && counts !== undefined ? (
          <div className="space-y-4">
            {applied ? (
              <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                {t('security.licenceImport.done')}
              </p>
            ) : null}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Count
                label={t('security.licenceImport.counts.rowsRead')}
                value={counts.rowsRead}
                tone="border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200"
              />
              <Count
                label={t('security.licenceImport.counts.matched')}
                value={counts.matched}
                tone="border-emerald-200 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300"
              />
              <Count
                label={t(`security.licenceImport.counts.${applied ? 'written' : 'toWrite'}`)}
                value={counts.filled + counts.created}
                tone="border-brand-200 text-brand-700 dark:border-brand-800 dark:text-brand-300"
              />
              <Count
                label={t('security.licenceImport.counts.alreadyRight')}
                value={counts.alreadyRight}
                tone="border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400"
              />
              <Count
                label={t('security.licenceImport.counts.repeated')}
                value={counts.repeated}
                tone="border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400"
              />
              <Count
                label={t('security.licenceImport.counts.merged')}
                value={counts.merged}
                tone="border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400"
              />
              <Count
                label={t('security.licenceImport.counts.holding')}
                value={counts.unmatched + counts.ambiguous}
                tone="border-amber-200 text-amber-700 dark:border-amber-800 dark:text-amber-300"
              />
              <Count
                label={t('security.licenceImport.counts.conflicts')}
                value={counts.conflicts}
                tone="border-amber-200 text-amber-700 dark:border-amber-800 dark:text-amber-300"
              />
              <Count
                label={t('security.licenceImport.counts.noName')}
                value={counts.noName}
                tone="border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400"
              />
            </div>

            {report.unreadableSheets.length > 0 ? (
              <section>
                <h3 className="mb-1 text-sm font-semibold">
                  {t('security.licenceImport.unreadableSheets')}
                </h3>
                <ul className="space-y-1 text-sm text-rose-700 dark:text-rose-300">
                  {report.unreadableSheets.map((sheet) => (
                    <li key={sheet.name}>
                      {sheet.name} — {t(`security.licenceImport.sheetReason.${sheet.reason}`)}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {report.holding.length > 0 ? (
              <section>
                <h3 className="mb-1 text-sm font-semibold">
                  {t('security.licenceImport.holding.title')}
                </h3>
                <p className="mb-2 text-xs text-slate-600 dark:text-slate-400">
                  {t('security.licenceImport.holding.hint')}
                </p>
                <ul className="max-h-80 space-y-2 overflow-y-auto">
                  {report.holding.map((row) => (
                    <li
                      key={row.at}
                      className="rounded-md border border-slate-200 p-2 text-sm dark:border-slate-700"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={row.hold === 'ambiguous' ? 'warning' : 'neutral'} size="sm">
                          {t(`security.licenceImport.hold.${row.hold}`)}
                        </Badge>
                        <span className="font-medium">{row.sheetName}</span>
                        {row.sheetBranchAr !== null ? (
                          <span className="text-slate-500">{row.sheetBranchAr}</span>
                        ) : null}
                        <span className="text-slate-500" dir="ltr">
                          {row.licenceNumber ?? '—'} · {securityDate(row.issuedAt)}
                        </span>
                      </div>
                      {row.candidates.length === 0 ? (
                        // NOBODY TO TICK, SO THE ROW TAKES A CODE. The suggester answers almost
                        // every held row — on the department's own 1,025 it left one — but «almost»
                        // is not a design, and a row that cannot be answered at all is a licence
                        // that cannot be filed. The code goes into the same map a tick does, so the
                        // server checks it exactly as it checks a tick and refuses one no employee
                        // holds. The operator has the register open next door.
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <p className="text-xs text-slate-500">
                            {t('security.licenceImport.holding.noCandidate')}
                          </p>
                          <input
                            type="text"
                            inputMode="numeric"
                            dir="ltr"
                            disabled={applied || run.isPending}
                            value={ticked.get(row.at) ?? ''}
                            onChange={(e) => {
                              const code = e.target.value.trim();
                              const next = new Map(ticked);
                              if (code === '') next.delete(row.at);
                              else next.set(row.at, code);
                              setTicked(next);
                            }}
                            placeholder={t('security.licenceImport.holding.typeCode')}
                            aria-label={t('security.licenceImport.holding.typeCode')}
                            className="w-36 rounded-md border border-slate-300 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>
                      ) : (
                        <ul className="mt-1 space-y-1">
                          {row.candidates.map((one) => (
                            <li key={one.code}>
                              <label className="flex cursor-pointer items-center gap-2">
                                <input
                                  type="checkbox"
                                  disabled={applied || run.isPending}
                                  checked={ticked.get(row.at) === one.code}
                                  onChange={(e) => {
                                    const next = new Map(ticked);
                                    // One holder per row: ticking another replaces the first.
                                    if (e.target.checked) next.set(row.at, one.code);
                                    else next.delete(row.at);
                                    setTicked(next);
                                  }}
                                />
                                <span>{one.nameAr}</span>
                                <span className="text-slate-500" dir="ltr">
                                  {one.code}
                                </span>
                                {one.branchAr !== null ? (
                                  <span className="text-slate-500">{one.branchAr}</span>
                                ) : null}
                              </label>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {report.conflicts.length > 0 ? (
              <section>
                <h3 className="mb-1 text-sm font-semibold">
                  {t('security.licenceImport.conflicts.title')}
                </h3>
                <p className="mb-2 text-xs text-slate-600 dark:text-slate-400">
                  {t('security.licenceImport.conflicts.hint')}
                </p>
                <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
                  {report.conflicts.map((one) => (
                    <li key={`${one.at}-${one.field}`} className="flex flex-wrap gap-2">
                      <span className="tabular-nums text-slate-500">{one.at}</span>
                      <span className="font-medium">{one.field}</span>
                      <span dir="ltr">{one.stored}</span>
                      <span className="text-slate-400">←</span>
                      <span dir="ltr">{one.sheet}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {report.refusedDecisions.length > 0 ? (
              <section>
                <h3 className="mb-1 text-sm font-semibold text-rose-700 dark:text-rose-300">
                  {t('security.licenceImport.refused.title')}
                </h3>
                <ul className="space-y-1 text-sm text-rose-700 dark:text-rose-300">
                  {report.refusedDecisions.map((one) => (
                    <li key={`${one.at}-${one.code}`}>
                      <span className="tabular-nums">{one.at}</span> · {one.code} —{' '}
                      {t(`security.licenceImport.refused.${one.reason}`)}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
};
