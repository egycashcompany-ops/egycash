// A file's size the way the reader counts: KB under a megabyte, MB above.
import { type Locale } from '@ecms/contracts';
import { formatNumber } from '../../../../../shared/lib/format';

export const formatFileSize = (bytes: number, locale: Locale): string =>
  bytes < 1024 * 1024
    ? `${formatNumber(Math.max(1, Math.round(bytes / 1024)), locale)} KB`
    : `${formatNumber(bytes / (1024 * 1024), locale, { maximumFractionDigits: 1 })} MB`;
