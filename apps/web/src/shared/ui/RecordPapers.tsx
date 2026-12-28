// The papers card of a record: each paper with what it is, its file and its scan state, filed and
// removed by who may edit the record. Administrative Affairs' «مستندات المورد» (design §11.4–§11.5),
// shared since a client of Marketing's holds papers the same way. The bytes are guarded, so they are
// fetched with the session through the record's own route and shown as an object URL
// (`StoredFileViewer`). Never a `/platform/files` listing (§11.4).
//
// What a paper offers comes from its scan state, read on the record and never stored (§11.5): a clean
// or unscanned file opens; one still being scanned waits, the record reading itself again with
// backoff; a blocked file never opens; a file gone or archived says so. A writer removes one in any
// state, but one the record keeps (`kept`). Every word is the caller's, under `words`; so are the
// calls, which carry the record's version.
//
// The shared picker checks a file's size and nothing else on a drop, so the add refuses a file of
// another type itself, before it is sent: the server's own refusal names its category's key.
import { useEffect, useState } from 'react';
import { type Locale, type ScanStatus } from '@ecms/contracts';
import { useT } from '../../platform/localization/useT';
import { useAppSelector } from '../../store';
import { errorMessage } from '../lib/errors';
import { formatDate, formatNumber } from '../lib/format';
import { paperSize, paperState } from '../lib/stored-file';
import { Button } from './Button';
import { Card, CardBody, CardHeader } from './Card';
import { Dialog } from './Dialog';
import { FileUpload } from './FileUpload';
import { FormDialog } from './FormDialog';
import { Field, Input } from './form';
import { EyeIcon, FileIcon, TrashIcon, UploadIcon } from './icons';
import { useRequiredFields } from './required-fields';
import { SearchableSelect, type SearchableOption } from './SearchableSelect';
import { StoredFileChip, StoredFileViewer, isScanRefusal } from './StoredFileViewer';
import { toast } from './toast/toast-store';

/** A paper as the card reads it, whatever record it is filed on. */
export interface RecordPaper {
  id: string;
  label: string;
  fileName: string;
  mime: string;
  size: number;
  addedAt: string;
  scanStatus: ScanStatus | null;
  /** What kind of paper it is, for a record whose papers have kinds, in the reader's language. */
  kindName?: string | null;
  /** The record keeps it, so nobody is offered to remove it: a contract's signed copy. */
  kept?: boolean;
}

/** A paper to file; `kindId` is '' on a record whose papers have no kinds. */
export interface NewPaper {
  file: File;
  label: string;
  kindId: string;
}

/** The kinds to choose from, on a record whose papers have them. */
export interface PaperKinds {
  options: readonly SearchableOption[];
  loading: boolean;
  /** Why there is none to choose — none active yet, or a read that failed — said beside the box. */
  problem?: string | undefined;
  /** The dialog opened: the place to ask again for kinds that did not load. */
  onOpen?: () => void;
}

/** Is this file one the record's category takes (by its type, as the server reads it)? */
export const paperTypeAllowed = (mimes: readonly string[], file: Pick<File, 'type'>): boolean =>
  mimes.includes(file.type);

/** A paper's label, bounded as a file's display name is (the contracts' 200). */
const LABEL_MAX = 200;

interface PaperRules {
  mimes: readonly string[];
  maxMb: number;
}

/** File a paper: what it is, and its file — both required; Save stays pressable. */
const AddPaperDialog = ({
  open,
  onClose,
  words,
  mark,
  about,
  rules,
  kinds,
  busy,
  onAdd,
  fileProblem,
}: {
  open: boolean;
  onClose: () => void;
  words: string;
  mark: string;
  about: string;
  rules: PaperRules;
  kinds: PaperKinds | undefined;
  busy: boolean;
  onAdd: (paper: NewPaper) => Promise<unknown>;
  fileProblem: ((failure: unknown) => string | undefined) | undefined;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [kindId, setKindId] = useState('');
  const [label, setLabel] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [wrongType, setWrongType] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  // The picker keeps its own list: a fresh one per opening, so a closed dialog forgets its file —
  // and a fresh one after a refused file, so the picker never lists what will not be filed.
  const [opening, setOpening] = useState(0);
  useEffect(() => {
    if (!open) return;
    setKindId('');
    setLabel('');
    setFile(null);
    setWrongType(false);
    setFailure(null);
    setOpening((n) => n + 1);
    kinds?.onOpen?.();
  }, [open]);
  const refusedFile = failure === null ? undefined : fileProblem?.(failure);
  const pick = (files: File[]): void => {
    // What was refused of the file goes with it.
    if (refusedFile !== undefined) setFailure(null);
    const picked = files[0] ?? null;
    if (picked !== null && !paperTypeAllowed(rules.mimes, picked)) {
      setFile(null);
      setWrongType(true);
      setOpening((n) => n + 1);
      return;
    }
    setWrongType(false);
    setFile(picked);
  };
  const required = useRequiredFields(
    [
      ...(kinds === undefined
        ? []
        : [{ key: 'kind', label: t(`${words}.kind`), ok: kindId !== '' }]),
      { key: 'label', label: t(`${words}.label`), ok: label.trim() !== '' },
      { key: 'file', label: t(`${words}.file`), ok: file !== null },
    ],
    open,
  );
  const save = async (): Promise<void> => {
    if (file === null) return;
    setFailure(null);
    try {
      await onAdd({ file, label: label.trim(), kindId });
      toast.success(t(`${words}.added`));
      onClose();
    } catch (error) {
      setFailure(error);
    }
  };
  return (
    <FormDialog
      mark={mark}
      open={open}
      onClose={onClose}
      tall={kinds !== undefined}
      title={t(`${words}.add`)}
      description={about}
      required={required}
      onSave={save}
      busy={busy}
      error={failure === null ? null : errorMessage(failure, locale)}
    >
      {kinds !== undefined && (
        <Field
          label={t(`${words}.kind`)}
          error={kinds.problem}
          required
          missing={required.isMissing('kind')}
        >
          <SearchableSelect
            value={kindId}
            onChange={setKindId}
            options={kinds.options}
            loading={kinds.loading}
            ariaLabel={t(`${words}.kind`)}
          />
        </Field>
      )}
      <Field
        label={t(`${words}.label`)}
        hint={t(`${words}.labelHint`)}
        required
        missing={required.isMissing('label')}
      >
        <Input value={label} maxLength={LABEL_MAX} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <Field
        label={t(`${words}.file`)}
        hint={t(`${words}.fileHint`)}
        required
        missing={required.isMissing('file')}
        error={wrongType ? t(`${words}.wrongType`) : refusedFile}
      >
        <FileUpload
          key={opening}
          accept={rules.mimes.join(',')}
          maxSizeMb={rules.maxMb}
          onFiles={pick}
          disabled={busy}
        />
      </Field>
    </FormDialog>
  );
};

/** Remove a paper's link — said first, since the record no longer lists it afterwards. */
const RemovePaperDialog = ({
  paper,
  onClose,
  words,
  busy,
  onRemove,
}: {
  paper: RecordPaper | null;
  onClose: () => void;
  words: string;
  busy: boolean;
  onRemove: (paperId: string) => Promise<unknown>;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (paper !== null) setFailure(null);
  }, [paper]);
  const confirm = async (): Promise<void> => {
    if (paper === null) return;
    setFailure(null);
    try {
      await onRemove(paper.id);
      toast.success(t(`${words}.removed`));
      onClose();
    } catch (error) {
      setFailure(error);
    }
  };
  return (
    <Dialog
      open={paper !== null}
      onClose={onClose}
      title={t(`${words}.remove`)}
      {...(paper === null ? {} : { description: paper.label })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void confirm()}>
            {t('common.remove')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {failure !== null && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
          >
            {errorMessage(failure, locale)}
          </p>
        )}
        <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${words}.removeBody`)}</p>
      </div>
    </Dialog>
  );
};

export const RecordPapers = ({
  recordId,
  about,
  papers,
  max,
  rules,
  kinds,
  words,
  mark,
  dialogMark,
  mayEdit,
  adding: addBusy,
  removing: removeBusy,
  onAdd,
  fileProblem,
  onRemove,
  load,
  onScanPending,
  className,
}: {
  recordId: string;
  /** The record in the add dialog's own line: its name and its code. */
  about: string;
  papers: readonly RecordPaper[];
  /** The most the record holds: past it, none is offered to be added. */
  max: number;
  rules: PaperRules;
  kinds?: PaperKinds;
  /** Where the card's words are kept in the catalog: `<words>.title`, `<words>.add` … */
  words: string;
  /** `data-<mark>-paper` on each row and `data-<mark>-papers-full` on the full sentence. */
  mark: string;
  /** The module's mark on its form dialogs (`FormDialog`). */
  dialogMark: string;
  mayEdit: boolean;
  /** An add, and a removal, on their way. */
  adding: boolean;
  removing: boolean;
  onAdd: (paper: NewPaper) => Promise<unknown>;
  /** What a refused add says of the file itself, said at its box too; without it, the alert says all. */
  fileProblem?: (failure: unknown) => string | undefined;
  onRemove: (paperId: string) => Promise<unknown>;
  /** The record's own route for a paper's bytes. */
  load: (paperId: string) => Promise<Blob>;
  /** A paper's viewer met a scan not yet answered: read the record again. */
  onScanPending: () => void;
  className?: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const full = papers.length >= max;
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<RecordPaper | null>(null);
  const [removing, setRemoving] = useState<RecordPaper | null>(null);

  const size = (bytes: number): string => {
    const { unit, size: figure } = paperSize(bytes, locale);
    return t(`${words}.size.${unit}`, { size: figure });
  };

  return (
    <Card {...(className === undefined ? {} : { className })}>
      <CardHeader
        title={t(`${words}.title`)}
        description={t(`${words}.caption`, { size: formatNumber(rules.maxMb, locale) })}
        {...(mayEdit && !full
          ? {
              actions: (
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<UploadIcon className="h-4 w-4" />}
                  onClick={() => setAdding(true)}
                >
                  {t(`${words}.add`)}
                </Button>
              ),
            }
          : {})}
      />
      <CardBody>
        {mayEdit && full && (
          <p
            className="mb-3 text-xs text-slate-500 dark:text-slate-400"
            {...{ [`data-${mark}-papers-full`]: '' }}
          >
            {t(`${words}.full`)}
          </p>
        )}
        {papers.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${words}.empty`)}</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {papers.map((paper) => {
              const state = paperState(paper.scanStatus);
              return (
                <li
                  key={paper.id}
                  className="flex items-center gap-3 py-2"
                  {...{ [`data-${mark}-paper`]: paper.id }}
                >
                  <FileIcon className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
                  <div className="min-w-0 flex-1">
                    {/* In its own direction, on a line that keeps the page's side. */}
                    <p className="flex text-sm font-medium text-slate-800 dark:text-slate-100">
                      <span dir="auto" className="min-w-0 truncate">
                        {paper.label}
                      </span>
                    </p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {paper.kindName !== undefined && paper.kindName !== null && (
                        <>
                          {paper.kindName}
                          {' · '}
                        </>
                      )}
                      <span dir="ltr">{paper.fileName}</span>
                      {' · '}
                      {size(paper.size)}
                      {' · '}
                      {formatDate(paper.addedAt, locale)}
                    </p>
                  </div>
                  <StoredFileChip scanStatus={paper.scanStatus} words={`${words}.scan`} />
                  <div className="flex shrink-0 items-center gap-1">
                    {state.opens && (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`${t(`${words}.open`)} — ${paper.label}`}
                        title={t(`${words}.open`)}
                        onClick={() => setViewing(paper)}
                      >
                        <EyeIcon className="h-4 w-4" />
                      </Button>
                    )}
                    {mayEdit && paper.kept !== true && (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`${t(`${words}.remove`)} — ${paper.label}`}
                        title={t(`${words}.remove`)}
                        onClick={() => setRemoving(paper)}
                      >
                        <TrashIcon className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>

      {mayEdit && (
        <AddPaperDialog
          open={adding}
          onClose={() => setAdding(false)}
          words={words}
          mark={dialogMark}
          about={about}
          rules={rules}
          kinds={kinds}
          busy={addBusy}
          onAdd={onAdd}
          fileProblem={fileProblem}
        />
      )}
      {mayEdit && (
        <RemovePaperDialog
          paper={removing}
          onClose={() => setRemoving(null)}
          words={words}
          busy={removeBusy}
          onRemove={onRemove}
        />
      )}
      {/* A 422 is the scanner's: not answered yet, or the file is blocked (§11.5). The record is read
          again so its chip says which. */}
      <StoredFileViewer
        file={viewing === null ? null : { ...viewing, id: `${recordId}.${viewing.id}` }}
        load={() => load(viewing?.id ?? '')}
        title={viewing?.label ?? ''}
        {...(viewing === null ? {} : { description: viewing.fileName })}
        newTab={t(`${words}.openNewTab`)}
        refusal={(error) =>
          t(isScanRefusal(error) ? `${words}.stillScanning` : `${words}.loadFailed`)
        }
        onRefused={(error) => {
          if (isScanRefusal(error)) onScanPending();
        }}
        onClose={() => setViewing(null)}
        movesFocus={false}
        namesFile={false}
      />
    </Card>
  );
};
