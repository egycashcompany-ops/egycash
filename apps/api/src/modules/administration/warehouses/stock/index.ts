// The ledger's one door (P5 plan §7.6; ADR-050 decision 2). A document that moves stock waits for the
// ledger and makes its rows before its transaction, and posts its lines inside it. Nothing else of this
// folder is imported from outside it: the lint block over the module says so, and `stock-door.spec.ts`
// that it does.
export { ensureStockRows, type StockPair } from './stock-balance.data';
export {
  postStockLegs,
  stockReady,
  type CrossedMinimum,
  type StockLeg,
  type StockPosted,
  type StockSource,
} from './stock-posting';
