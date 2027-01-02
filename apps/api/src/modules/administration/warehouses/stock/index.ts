// The ledger's one door (P5 plan §7.6; ADR-050 decision 2). A document that moves stock waits for the
// ledger and makes its rows before its transaction, posts its lines inside it, and after it signals the
// branches it moved and announces what it took down to its minimum; until then its record shows what the
// store holds of each item now, its last approval, or an issue's posting, asks first whether that is enough,
// and an opening's draft whether anything of it has moved. The rest is the two lists (P5.2): their routers, which the
// manifest mounts, and their rows, which the mappers name; and the two cards (P5.10b), which the reports ask
// for, name the other side of, and send.
// Nothing else of this folder is imported from outside it: the lint block over the module says so, and
// `stock-door.spec.ts` that it does.
// Imported for what they register: a store with stock in it is held, and an item that has moved keeps
// its unit and its kind.
import './stock-holds';
import './stock-item-lock';

// Which department asked for the goods of an issue or a return: each of the two features registers its own, and
// the item's card asks.
export {
  departmentsOfMovements,
  registerMovementDepartmentReader,
  type DocumentDepartment,
  type MovementDepartments,
} from './movement-departments';
export { ensureStockRows, onHandOf, pairKey, type StockPair } from './stock-balance.data';
export { type ItemCardRow, type WarehouseCardRow } from './stock-cards';
export { announceItemsBelowMin } from './stock-events';
// The ledger's side of the integrity report, with no reader's scope: for `reports/` alone.
export {
  booksOfBalances,
  booksOfMovements,
  documentsThatMoved,
  isPairKey,
  legsOfDocuments,
  movedByNoDocument,
  type MovedLeg,
  type StockBooks,
} from './stock-ledger-sums';
// What a card's file calls a movement and its reason, which are the movements' own words.
export { KIND_WORDS, reasonWord } from './stock-export';
export {
  alreadyMovedRefusal,
  postStockLegs,
  stockReady,
  stockShortageRefusal,
  type CrossedMinimum,
  type StockLeg,
  type StockPosted,
  type StockSource,
} from './stock-posting';
export { signalStock } from './stock-signals';
export {
  buildAdministrationStockBalancesRouter,
  buildAdministrationStockMovementsRouter,
} from './stock.routes';
export { type StockBalanceRow } from './stock-reads';
export {
  administrationStockService,
  type StockBalanceLabels,
  type StockItemCard,
  type StockMovementLabels,
  type StockWarehouseCard,
} from './stock.service';
export { type AdministrationStockMovementDoc } from './stock-movement.model';
