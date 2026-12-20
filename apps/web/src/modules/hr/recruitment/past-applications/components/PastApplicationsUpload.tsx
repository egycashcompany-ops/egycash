// «رفع متقدِّمين سابقين» — the old applicants' sheet: choose it, read what it holds and who in it is
// already in ECMS, then save it.
//
// Choosing the file checks it and writes nothing; only the button writes. The same sheet may be
// uploaded again: a line already here is left alone and a corrected one is updated, so the window
// says how many of each before anything is pressed.
import { useState } from 'react';
import {
  PAST_APPLICATIONS_IMPORT_MAX_MB,
  type Locale,
  type PastApplicationsImportResultDto,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Can } from '../../../../../platform/rbac/Can';
import { Button } from '../../../../../shared/ui/Button';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { FileUpload } from '../../../../../shared/ui/FileUpload';
import { Spinner } from '../../../../../shared/ui/Spinner';
import { Input } from '../../../../../shared/ui/form';
import { UploadIcon } from '../../../../../shared/ui/icons';
import { formatFileSize } from './file-size';
import { ApiError } from '../../../../../shared/lib/api-client';
import { errorMessage } from '../../../../../shared/lib/errors';
import { formatNumber } from '../../../../../shared/lib/format';
import {
  useImportPastApplications,
  usePreviewPastApplications,
} from '../api/past-application-queries';
import { Count, PastApplicationsPreview } from './PastApplicationsPreview';

const SHEET_ERRORS = [
  'UNREADABLE',
  'MISSING_SHEET',
  'MISSING_HEADER',
  'TOO_LARGE',
  'EMPTY',
  'INVALID_DATE',
];

/** Today as `YYYY-MM-DD` in the reader's own day — the latest an examination can be. */
const today = (): string => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/** The day the sheet's people were examined: one date for the whole file. */
const ExaminedOn = ({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (day: string) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
        {t('pastApplications.upload.examinedOn')}
      </span>
      <Input
        type="date"
        dir="ltr"
        className="w-auto"
        max={today()}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="block text-xs text-slate-500 dark:text-slate-400">
        {t('pastApplications.upload.examinedOnHint')}
      </span>
    </label>
  );
};

/** What is wrong with the sheet, when it is the sheet; any other failure in its usual words. */
const Failure = ({ error }: { error: unknown }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const code = error instanceof ApiError ? error.details?.[0]?.code : undefined;
  return (
    <p
      role="alert"
      className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
    >
      {code !== undefined && SHEET_ERRORS.includes(code)
        ? t(`pastApplications.upload.error.${code}`)
        : errorMessage(error, locale)}
    </p>
  );
};

/** Where the reader is: choose the file, review what it holds, save it. */
const Steps = ({ current }: { current: 1 | 2 | 3 }): JSX.Element => {
  const t = useT();
  const steps = ['choose', 'review', 'save'] as const;
  return (
    <ol className="flex items-center gap-2 text-xs">
      {steps.map((step, index) => {
        const number = index + 1;
        const state = number < current ? 'done' : number === current ? 'now' : 'next';
        return (
          <li key={step} className="flex flex-1 items-center gap-2">
            <span
              className={[
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-semibold',
                state === 'next'
                  ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  : 'bg-brand-600 text-white',
              ].join(' ')}
            >
              {state === 'done' ? '✓' : number}
            </span>
            <span
              className={
                state === 'now'
                  ? 'font-semibold text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400'
              }
            >
              {t(`pastApplications.upload.step.${step}`)}
            </span>
            {number < steps.length && (
              <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" aria-hidden />
            )}
          </li>
        );
      })}
    </ol>
  );
};

/** The chosen file, once checked: its name, and the way to choose another. */
const ChosenFile = ({
  file,
  locale,
  disabled,
  onChange,
}: {
  file: File;
  locale: Locale;
  disabled: boolean;
  onChange: () => void;
}): JSX.Element => {
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700">
      <span
        className="min-w-0 truncate text-sm font-medium text-slate-800 dark:text-slate-100"
        dir="auto"
      >
        {file.name}
        <span className="ms-2 text-xs font-normal text-slate-500">
          {formatFileSize(file.size, locale)}
        </span>
      </span>
      <Button size="sm" variant="ghost" disabled={disabled} onClick={onChange}>
        {t('pastApplications.upload.change')}
      </Button>
    </div>
  );
};

const ImportDone = ({ result }: { result: PastApplicationsImportResultDto }): JSX.Element => {
  const t = useT();
  return (
    <div className="space-y-4">
      <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
        {t('pastApplications.upload.done')}
      </p>
      <dl className="grid grid-cols-3 gap-2">
        <Count label={t('pastApplications.upload.added')} value={result.added} />
        <Count label={t('pastApplications.upload.updated')} value={result.updated} />
        <Count label={t('pastApplications.upload.unchanged')} value={result.unchanged} />
      </dl>
    </div>
  );
};

const UploadDialog = ({ onClose }: { onClose: () => void }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const [file, setFile] = useState<File | null>(null);
  const [examinedOn, setExaminedOn] = useState('');
  const check = usePreviewPastApplications();
  const save = useImportPastApplications();
  const preview = check.data;
  const error = save.error ?? check.error;
  const toWrite = preview === undefined ? 0 : preview.added + preview.updated;
  const done = save.data;

  const choose = (files: File[]): void => {
    const chosen = files[0] ?? null;
    setFile(chosen);
    save.reset();
    check.reset();
    if (chosen !== null) check.mutate({ file: chosen, examinedOn });
  };

  // A different day changes what would be saved, so the file is checked again with it.
  const changeDay = (day: string): void => {
    setExaminedOn(day);
    save.reset();
    if (file !== null) check.mutate({ file, examinedOn: day });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      dismissOnOutsideClick={false}
      title={t('pastApplications.upload.title')}
      footer={
        <>
          <Button variant="secondary" disabled={save.isPending} onClick={onClose}>
            {t(done === undefined ? 'common.cancel' : 'common.close')}
          </Button>
          {done === undefined && (
            <Button
              loading={save.isPending}
              disabled={file === null || toWrite === 0}
              onClick={() => file !== null && save.mutate({ file, examinedOn })}
            >
              {toWrite === 0
                ? t('pastApplications.upload.confirm')
                : t('pastApplications.upload.confirmCount', {
                    count: formatNumber(toWrite, locale),
                  })}
            </Button>
          )}
        </>
      }
    >
      {done !== undefined ? (
        <div className="space-y-4">
          <Steps current={3} />
          <ImportDone result={done} />
        </div>
      ) : (
        <div className="space-y-4">
          <Steps current={preview === undefined ? 1 : 2} />
          <ExaminedOn
            value={examinedOn}
            disabled={check.isPending || save.isPending}
            onChange={changeDay}
          />
          {file === null || preview === undefined ? (
            <>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {t('pastApplications.upload.intro')}
              </p>
              <FileUpload
                accept=".xlsx"
                maxSizeMb={PAST_APPLICATIONS_IMPORT_MAX_MB}
                onFiles={choose}
                disabled={check.isPending || save.isPending}
              />
            </>
          ) : (
            <ChosenFile
              file={file}
              locale={locale}
              disabled={save.isPending}
              onChange={() => choose([])}
            />
          )}
          {check.isPending && (
            <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              <Spinner /> {t('pastApplications.upload.checking')}
            </p>
          )}
          {error !== null && <Failure error={error} />}
          {preview !== undefined && toWrite === 0 && (
            <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
              {t('pastApplications.upload.nothingNew')}
            </p>
          )}
          {preview !== undefined && <PastApplicationsPreview preview={preview} />}
        </div>
      )}
    </Dialog>
  );
};

/** The button, for whoever holds the key. */
export const PastApplicationsUploadButton = (): JSX.Element => {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <Can permission="applicant.importPast">
      <Button
        variant="secondary"
        size="sm"
        leftIcon={<UploadIcon className="h-4 w-4" />}
        onClick={() => setOpen(true)}
      >
        {t('pastApplications.upload.open')}
      </Button>
      {open && <UploadDialog onClose={() => setOpen(false)} />}
    </Can>
  );
};
