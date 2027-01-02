export { buildAdministrationWarehousesRouter } from './warehouse.routes';
export { administrationWarehouseService } from './warehouse.service';
// What a document reads of the warehouse a line is delivered to (P4.4): the snapshot it copies, the
// branch the warehouse is in, and whether it may still be named; and, for a document that is a store's
// own (P5.3), its branch and department too; and the stores in use of one branch, which a requester picks
// from (P6.1).
export {
  activeWarehousesOf,
  warehouseSnapsOf,
  warehouseToFileOn,
  type AdministrationWarehouseSnap,
  type FiledWarehouse,
  type NamedWarehouse,
} from './warehouse-snapshots';
// What the stock ledger asks of a warehouse inside a posting (P5 plan §7.6).
export { warehousePostingFactsOf, type WarehousePostingFacts } from './warehouse-posting-facts';
// What a feature that can hold a warehouse (the stock ledger, P5; each document that names one)
// registers at module load, so a retirement asks it (OD-70 B, §3.6).
export { registerWarehouseHoldChecker, type WarehouseHoldChecker } from './warehouse-holds';
// What the manifest subscribes to HR's exit (P6 plan §7.9, P6.7).
export { recordKeeperExit } from './warehouse-keeper-exit';
