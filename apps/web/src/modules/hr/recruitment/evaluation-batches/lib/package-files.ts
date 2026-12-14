// The files of a generated package, as the buttons of the batch page. Pure, so it can be tested.
//
// A list or a ZIP too big for one file is saved in numbered parts, and every part is its own button
// and its own file name. A package in one file keeps the two names it always had.
import { type BatchPackageDto } from '@ecms/contracts';

export interface PackageFile {
  id: string;
  label: 'batches.package.list' | 'batches.package.archive';
  filename: string;
  part: number;
  total: number;
}

const parts = (
  ids: readonly string[],
  label: PackageFile['label'],
  base: string,
  extension: string,
): PackageFile[] =>
  ids.map((id, index) => ({
    id,
    label,
    filename: ids.length === 1 ? `${base}${extension}` : `${base}-part-${index + 1}${extension}`,
    part: index + 1,
    total: ids.length,
  }));

export const packageFiles = (batch: { code: string; package: BatchPackageDto }): PackageFile[] => [
  ...parts(batch.package.listPdfFileIds, 'batches.package.list', `${batch.code}-list`, '.pdf'),
  ...parts(batch.package.archiveFileIds, 'batches.package.archive', batch.code, '.zip'),
];
