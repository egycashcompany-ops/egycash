// The module's viewer of a stored file, one for its five users (P3.W2, P4.W4): a purchase request's
// attachments, a supplier's documents, a quotation's file, the signed award sheet and the copy of a
// purchase order its supplier signed. The bytes are guarded, so they are fetched with the session
// through the document's own route and shown as an object URL — a photo inline, a PDF in a frame — never
// a `/platform/files` listing (design §11.4).
//
// EVERY WORD IS ITS CALLER'S: what the dialog is called, what a refusal says and what a chip reads
// belong to the document. What a file offers comes from its scan state, read with the document and
// never stored (design §11.5): a clean or unscanned one opens; one still being scanned, a blocked one
// and one archived or deleted say so in a chip and do not.
//
// A REFUSAL IS THE SERVER'S AND IS NEWER THAN THE PAGE: a file blocked or archived since the page was
// read is still offered there, so the caller is told and reads its document again.
import { useEffect, useState } from 'react';
import { ErrorCodes, type Locale, type ScanStatus } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Dialog } from '../../../shared/ui/Dialog';
import { paperState, type PaperChip } from '../lib/supplier-view';
import { useOpenerFocus } from './AdministrationDialogFrame';

/** The file on show. `label` is what a reader who cannot see it is told it is. */
export interface ViewedFile {
  /** What tells one file from the next: its bytes are read again when it changes. */
  id: string;
  fileName: string;
  mime: string;
  label: string;
}

/** The bytes as the viewer holds them: being read, shown at a URL, or refused. */
export interface FileBytes {
  url: string | null;
  loading: boolean;
  refused: { error: unknown } | null;
}

const NOTHING: FileBytes = { url: null, loading: false, refused: null };

/**
 * Read a file and say how it stands, until it is let go: what this returns stops it — an answer that
 * comes later is dropped — and gives back the object URL. Pure over its reader and its listeners, so a
 * spec runs it without a browser.
 */
export const readFile = (
  load: () => Promise<Blob>,
  say: (bytes: FileBytes) => void,
  onRefused: (error: unknown) => void,
): (() => void) => {
  let objectUrl: string | null = null;
  let letGo = false;
  say({ ...NOTHING, loading: true });
  void load()
    .then((blob) => {
      if (letGo) return;
      objectUrl = URL.createObjectURL(blob);
      say({ ...NOTHING, url: objectUrl });
    })
    .catch((error: unknown) => {
      if (letGo) return;
      onRefused(error);
      say({ ...NOTHING, refused: { error } });
    });
  return () => {
    letGo = true;
    if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
  };
};

/** Whether the scanner refused the bytes: not answered yet, or the file is blocked (design §11.5). */
export const isScanRefusal = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 422;

/**
 * What a refused opening says of an RFQ's files (P3.W2) and of an order's signed copy (P4.W4): the
 * scanner's two answers each in its own sentence — a blocked file is not said to be under scan — and
 * anything else, that it did not open.
 */
export const fileRefusalWords = (
  error: unknown,
  locale: Locale,
  t: (key: string) => string,
): string =>
  error instanceof ApiError &&
  (error.code === ErrorCodes.FILE_SCAN_PENDING || error.code === ErrorCodes.FILE_BLOCKED)
    ? errorMessage(error, locale)
    : t('administration.purchaseRequests.attachments.loadFailed');

const CHIP_TONE: Readonly<Record<PaperChip, 'warning' | 'danger' | 'neutral'>> = {
  pending: 'warning',
  blocked: 'danger',
  unavailable: 'neutral',
};

/** Where the three are kept, unless the document has its own. */
const SCAN_WORDS = 'administration.purchaseRequests.attachments.scan';

/** Why a file does not open, or nothing: `words` is where the document keeps its three. */
export const ScanChip = ({
  scanStatus,
  words = SCAN_WORDS,
}: {
  scanStatus: ScanStatus | null;
  words?: string;
}): JSX.Element | null => {
  const t = useT();
  const { chip } = paperState(scanStatus);
  return chip === null ? null : (
    <Badge size="sm" tone={CHIP_TONE[chip]}>
      {t(`${words}.${chip}`)}
    </Badge>
  );
};

/**
 * One file, large, with the way to a window of its own. The focus goes on its one harmless button as
 * it opens and back to the button that opened it as it closes, and the file's name stands above it.
 * The supplier's documents name the file in the description and were merged without the focus's way
 * back, so they ask for neither.
 */
export const ModuleFileViewer = ({
  file,
  load,
  title,
  description,
  newTab,
  refusal,
  onRefused,
  onClose,
  movesFocus = true,
  namesFile = true,
}: {
  /** Null while nothing is open. */
  file: ViewedFile | null;
  /** The document's own route for the bytes. */
  load: () => Promise<Blob>;
  title: string;
  description?: string;
  /** The link's words. */
  newTab: string;
  refusal: (error: unknown) => string;
  /** The server would not open what the page offers: the caller reads its document again. */
  onRefused: (error: unknown) => void;
  onClose: () => void;
  movesFocus?: boolean;
  namesFile?: boolean;
}): JSX.Element => {
  const t = useT();
  const [{ url, loading, refused }, setBytes] = useState<FileBytes>(NOTHING);
  const id = file?.id ?? null;
  useEffect(() => {
    if (id === null) {
      setBytes(NOTHING);
      return undefined;
    }
    return readFile(load, setBytes, onRefused);
  }, [id]);
  useOpenerFocus(movesFocus && file !== null);
  return (
    <Dialog
      open={file !== null}
      onClose={onClose}
      size="xl"
      title={title}
      {...(description === undefined ? {} : { description })}
      footer={
        <>
          {/* Focus moves into the dialog as it opens, on its one harmless button: the shared
              dialog does not move it itself. */}
          <Button variant="secondary" autoFocus={movesFocus} onClick={onClose}>
            {t('common.close')}
          </Button>
          {url !== null && (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {newTab}
            </a>
          )}
        </>
      }
    >
      {namesFile && file !== null && (
        <p className="mb-3 break-all text-xs text-slate-500 dark:text-slate-400">
          <span dir="ltr">{file.fileName}</span>
        </p>
      )}
      {loading && (
        <p className="text-sm text-slate-500 dark:text-slate-400">{t('common.loading')}</p>
      )}
      {refused !== null && (
        <p className="text-sm text-red-600 dark:text-red-400" role="alert">
          {refusal(refused.error)}
        </p>
      )}
      {url !== null &&
        file !== null &&
        (file.mime === 'application/pdf' ? (
          <iframe
            src={url}
            title={file.label}
            className="h-[70vh] w-full rounded-lg border border-slate-200 dark:border-slate-700"
          />
        ) : (
          <img src={url} alt={file.label} className="mx-auto max-h-[70vh] rounded-lg" />
        ))}
    </Dialog>
  );
};
