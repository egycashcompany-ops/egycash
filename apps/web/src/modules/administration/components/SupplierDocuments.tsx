// The supplier's documents card «مستندات المورد» (design §11.4–§11.5, OD-11 A): the papers the
// company files to know who it buys from — the commercial registry, the tax card — each with what
// it is, its file and its scan state. The card is the shared `RecordPapers`, which was written here
// and moved when Marketing's clients held papers the same way; what stays is the supplier's: its
// calls, its words and its key, and the module's own sentence for a file that the server could not read.
//
// A holder of `administrationSupplier.edit` files a paper and removes one, any state; both are edits
// of the supplier, so each carries the version the record was read at, and a moved version re-reads
// it. No paper is required (OD-76 A), and the list takes at most 20.
import {
  ADMINISTRATION_MAX_LIST_ATTACHMENTS,
  ADMINISTRATION_SUPPLIER_DOCUMENT_MAX_MB,
  ADMINISTRATION_SUPPLIER_DOCUMENT_MIMES,
  type AdministrationSupplierDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useAppSelector } from '../../../store';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { localized } from '../../../shared/lib/format';
import { RecordPapers } from '../../../shared/ui/RecordPapers';
import { fetchSupplierPaper } from '../api/suppliers-api';
import { useAddSupplierPaper, useRemoveSupplierPaper } from '../api/suppliers-queries';
import { fileMissingKey } from '../lib/refusals';

/** What a paper may be: a phone photo of the paper, or the office scanner's PDF (OD-76 (i)). */
export const SUPPLIER_PAPER_RULES = {
  mimes: ADMINISTRATION_SUPPLIER_DOCUMENT_MIMES,
  maxMb: ADMINISTRATION_SUPPLIER_DOCUMENT_MAX_MB,
} as const;

export const SupplierDocuments = ({
  supplier,
  onScanPending,
  className,
}: {
  supplier: AdministrationSupplierDetailDto;
  /** A paper's viewer met a scan not yet answered: read the record again. */
  onScanPending: () => void;
  className?: string;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const add = useAddSupplierPaper();
  const remove = useRemoveSupplierPaper();
  return (
    <RecordPapers
      recordId={supplier.id}
      about={`${localized(supplier.name, locale)} — ${supplier.code}`}
      papers={supplier.attachments.map((paper) => ({ ...paper, id: paper.attachmentId }))}
      max={ADMINISTRATION_MAX_LIST_ATTACHMENTS}
      rules={SUPPLIER_PAPER_RULES}
      words="administration.suppliers.papers"
      mark="supplier"
      dialogMark="administration"
      mayEdit={can('administrationSupplier.edit')}
      adding={add.isPending}
      removing={remove.isPending}
      onAdd={({ file, label }) =>
        add.mutateAsync({ id: supplier.id, file, label, version: supplier.version })
      }
      fileProblem={(failure) => {
        const missing = fileMissingKey(failure);
        return missing === undefined ? undefined : t(missing);
      }}
      onRemove={(attachmentId) =>
        remove.mutateAsync({ id: supplier.id, attachmentId, version: supplier.version })
      }
      load={(attachmentId) => fetchSupplierPaper(supplier.id, attachmentId)}
      onScanPending={onScanPending}
      {...(className === undefined ? {} : { className })}
    />
  );
};
