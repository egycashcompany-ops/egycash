// The files of a generated package, as the buttons of the batch page. Pure, so it can be tested.
//
// The list (the names) is one PDF, and a security check's ID cards one more. There is no ZIP any
// more (owner, 2026-12-17: «remove the zip file i dont need it»): a ZIP left on an older batch is
// not offered either.
import { type BatchPackageDto } from '@ecms/contracts';

export interface PackageFile {
  id: string;
  label: 'batches.package.list' | 'batches.package.cards';
  filename: string;
  part: number;
  total: number;
}

export const packageFiles = (batch: { code: string; package: BatchPackageDto }): PackageFile[] => {
  const { listPdfFileId, cardsPdfFileId } = batch.package;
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
  ];
};
