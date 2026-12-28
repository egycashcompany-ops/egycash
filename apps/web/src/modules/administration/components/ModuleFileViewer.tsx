// The module's viewer of a stored file, one for whatever opens one: a document's attachments, a quotation's
// file and the signed copy of a paper — the shared `StoredFileViewer`, which was written here and moved when
// Marketing needed it. What stays is the module's: where a chip's words are kept, and what a refused opening
// says of a quotation's file and of a signed copy.
import { ErrorCodes, type Locale, type ScanStatus } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { StoredFileChip } from '../../../shared/ui/StoredFileViewer';

export {
  StoredFileViewer as ModuleFileViewer,
  isScanRefusal,
  readFile,
  type FileBytes,
  type ViewedFile,
} from '../../../shared/ui/StoredFileViewer';

/**
 * What a refused opening says of a quotation's file (P3.W2) and of any signed copy: the scanner's two
 * answers each in its own sentence — a blocked file is not said to be under scan — and anything else, that
 * it did not open.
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

/** Where the three are kept, unless the document has its own. */
const SCAN_WORDS = 'administration.purchaseRequests.attachments.scan';

/** Why a file does not open, or nothing: `words` is where the document keeps its three. */
export const ScanChip = ({
  scanStatus,
  words = SCAN_WORDS,
}: {
  scanStatus: ScanStatus | null;
  words?: string;
}): JSX.Element | null => <StoredFileChip scanStatus={scanStatus} words={words} />;
