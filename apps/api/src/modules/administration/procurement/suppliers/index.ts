export { buildAdministrationSuppliersRouter } from './supplier.routes';
export { administrationSupplierService, ensureSupplierCodeCounter } from './supplier.service';
// The seed ensures the papers' category; the manifest registers their authorizer (ADR-023).
export { ensureSupplierDocumentsCategory, supplierFileAuthorizer } from './supplier-files';
// What an RFQ reads of the suppliers it invites (P3.2): whether a retired one may be named — no —
// and the snapshot the RFQ copies; and the fuller one a quotation copies (P3.4).
export { activeFor as supplierActiveFor } from './supplier-rules';
export {
  supplierPartySnapOf,
  supplierSnapsOf,
  type AdministrationSupplierPartySnap,
} from './supplier-snapshots';
