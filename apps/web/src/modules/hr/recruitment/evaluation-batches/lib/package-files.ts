// The files of a generated package, as the buttons of the batch page. Pure, so it can be tested.
//
// The list (the names) is always one PDF, a security check's ID cards one more, and the export
// package almost always one ZIP. A ZIP too big for one file is saved in numbered parts, and every
// part is its own button and its own file name.
import { type BatchPackageDto } from '@ecms/contracts';

export interface PackageFile {
  id: string;
  label: 'batches.package.list' | 'batches.package.cards' | 'batches.package.archive';
  filename: string;
  part: number;
  total: number;
}

export const packageFiles = (batch: { code: string; package: BatchPackageDto }): PackageFile[] => {
  const { listPdfFileId, cardsPdfFileId, archiveFileIds } = batch.package;
  const total = archiveFileIds.length;
  return [
    ...(listPdfFileId === null
      ? []
      : [
          {
            id: listPdfFileId,
            label: 'batches.package.list' as const,
            filename: `${batch.code}-list.pdf`,
            part: 1,
            total: 1,
          },
        ]),
    // Null on a package built before the cards had a PDF of their own, and on any other phase.
    ...(cardsPdfFileId === null
      ? []
      : [
          {
            id: cardsPdfFileId,
            label: 'batches.package.cards' as const,
            filename: `${batch.code}-cards.pdf`,
            part: 1,
            total: 1,
          },
        ]),
    ...archiveFileIds.map((id, index) => ({
      id,
      label: 'batches.package.archive' as const,
      filename: total === 1 ? `${batch.code}.zip` : `${batch.code}-part-${index + 1}.zip`,
      part: index + 1,
      total,
    })),
  ];
};
