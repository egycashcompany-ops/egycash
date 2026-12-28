export { buildAdministrationItemsRouter } from './item.routes';
export {
  administrationItemService,
  ensureItemCodeCounter,
  itemSnapsOf,
  type AdministrationItemSnap,
} from './item.service';
// What a document reads of an item (P2.2): whether a retired one may be named — a new line no, a
// kept line yes (OD-70 A) — and the snapshot its line copies.
export { activeFor as itemActiveFor } from './item-rules';
// What a stock document's line copies of its item, and the unit its quantity stands in (P5 plan §4.4).
export { itemCopyOf, unitChangedRefusal, unitsNowOf, type ItemLineCopy } from './item-line-copy';
// What the stock ledger asks of an item inside a posting, and the mark it leaves on one that moved for
// the first time (P5 plan §7.6).
export {
  itemPostingFactsOf,
  markItemsFirstMoved,
  type ItemPostingFacts,
} from './item-posting-facts';
// What a feature whose lines name an item registers at module load, so a unit change asks it
// (design §2.3.4, §3.6).
export {
  itemUnitLocks,
  registerItemReferenceChecker,
  type ItemReferenceChecker,
} from './item-unit-lock';
