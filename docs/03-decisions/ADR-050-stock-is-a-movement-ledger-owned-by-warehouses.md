# ADR-050: Stock is a movement ledger owned by Warehouses

**Status:** Accepted · **Date:** 2026-12-25 (the owner adopted every open decision's recommended default on 2026-11-24,
OD-02 A and OD-53 A among them; design §16.12) · **Extends:** [ADR-024](ADR-024-minimal-spare-parts-ledger.md) ·
**Supersedes in part:** its section "The boundary Procurement and Warehouses inherit" · **Relates to:**
[ADR-021](ADR-021-it-asset-custody-and-history.md) (an append-only business history that is not the audit trail),
[Administrative Affairs design](../12-planning/administration-module-design.md) §0 (D-2, D-3), §2.4, §4.1, §16.5 (OD-02,
OD-65), §16.8 (OD-37), §16.9 (OD-53), §20, and its [Phase 5 plan](../12-planning/administration-module-phase-5.md)

The design's sections are in four files: §0–§3 in
[`administration-module-design.md`](../12-planning/administration-module-design.md), §4–§7 in
[`administration-module-design-flows.md`](../12-planning/administration-module-design-flows.md), §8–§14 in
[`administration-module-design-integration.md`](../12-planning/administration-module-design-integration.md) and §15–§22
in [`administration-module-decisions-and-phases.md`](../12-planning/administration-module-decisions-and-phases.md).

## Context

The company's stores hold goods that departments ask for: stationery, cleaning goods and the like. Phase 5 of the
Administrative Affairs module is the first that moves them. Goods come in against a purchase order, go back to a
supplier, are counted on the first day, and are corrected. Later phases issue them, transfer them and count them again.
Every one of those acts changes the same number, how many of an item a store holds, and somebody will ask how it came to
be what it is.

ECMS has two stock registers already, both IT's:

- **Spare parts**, one store for the whole company. ADR-024 made it an append-only ledger with a denormalized on-hand
  figure, refused a negative one, and left valuation, locations, transfers and stock-takes to "a module that does not
  exist yet". It also said what that module inherits: "Receipts become their output" and "On-hand may become theirs".
- **Consumables**, one store per branch, on the same pattern
  (`apps/api/src/modules/it/consumables/consumable.model.ts:1-18`).

That module exists now, as the Warehouses and Procurement parts of Administrative Affairs, so ADR-024's boundary has to
be settled, and its pattern has to hold for more than it was made for: stores that are not one to a branch, several
kinds of document, and goods in transit between two stores.

The owner decided the business part. Stock is kept as a ledger of transactions, not as a quantity that somebody edits,
and a transfer is not done until the goods are received (design §0, D-2 and D-3). IT's registers stay with IT, each item
in one ledger (OD-02 A). An IT item bought through Procurement moves no stock of Warehouses (OD-65 A). Stock never goes
below zero (OD-53 A). Quantities are kept, and what goods cost when they came in is recorded beside them, but stock is
not valued (OD-37 A).

## Decision

1. **Stock is what the movements say.** `administration_stock_movements` is an append-only ledger owned by the
   `warehouses/stock` feature. A movement names its own kind (for example a receipt, a supplier return, an adjustment
   in), the store, the item, the bucket it moved (on hand or in transit, decision 8) and in which direction, a quantity
   that is always positive, and the document and line that caused it. Nothing edits or deletes a movement. The kinds are
   a closed list in contracts, and the direction is computed from kind and bucket, never accepted from a caller.
2. **The balance is a projection with one writer.** `administration_stock_balances` holds one row for a store and an
   item. It can be rebuilt from the ledger, and its quantities change only in the transaction that inserts the movement.
   Two writes touch a row and move nothing: a row is made at zero before its first use, outside that transaction, and a
   count may freeze it and release it (Phase 7). Only `warehouses/stock` writes either collection. Everything else posts
   through its one posting function, and a lint rule and a spec keep it so. **The one exception is a repair.** Should
   the two ever disagree, the ledger is the truth: a report shows the difference, and an operator's command, written
   when it is needed and approved by the owner each time, sets the row to its movements. A movement found missing
   against its posted document is added by such a command too. What answers one that no document accounts for is settled
   when it is found, and no repair changes or deletes a movement.
3. **The guard is the update's own filter.** A quantity that leaves is subtracted by a write that matches only while the
   row holds that much. So two postings at once cannot take the last unit twice, and no earlier read is trusted. There
   is no negative stock and no setting that allows it.
4. **A posting is whole or not at all.** The document's number where it has none yet, its change of status or of
   progress, what it does to the documents it came from (a receipt to its purchase order, and through it to the
   requests), every balance and every movement commit in one transaction. The document's own write is filtered on the
   status and the version it was read at, which is what stops the same act from posting twice.
5. **A mistake is corrected by a later document**, never by an edit. Which one depends on what the mistake moved. A
   receipt keyed wrongly is undone by a supplier return that gives its reason as an entry error, and is then entered
   again. A return posted by mistake, which gave its quantity back to an order still open, is corrected by a new receipt
   alone. An opening, and what no other document can put right, takes an approved stock adjustment. Later phases add
   theirs.
6. **The opening balance goes through the ledger too.** It is a document like the others. Each of its lines writes a
   movement, accepted only as the first movement of that item in that store. No document and no screen sets a balance to
   N.
7. **The order of record is a sequence on the balance row**, `moveSeq`, raised by every write that moves the row and
   stored on the movement. Clocks of two processes can disagree; the sequence cannot. A movement's time is the moment it
   was posted, never a date somebody chose (OD-74 A), so no later posting changes a past day. The running balance on an
   item's card is folded from the movements when it is read, and is never stored: in one store in the order of the
   sequence, and over several stores, which share none, by the time of posting. The balance on a past day goes by that
   time too.
8. **A transfer is two steps with a bucket of its own.** Goods that left one store and have not reached the other are
   `inTransit` of the destination: on nobody's shelf, and not lost from sight. Until the transfers of Phase 7 every
   movement is of the `onHand` bucket; the `inTransit` bucket comes with them, and the rows written by then stay as they
   are.
9. **Cost is recorded and not used.** A receipt's movement carries the order line's unit price, without tax and without
   the order's own charge or discount. An opening's carries a cost on the same basis where one is known. Each stands
   with its currency, and no other movement carries a cost. A method of valuation chosen later starts from these, and
   has to settle what has none. No total is computed from them.

### What happens to ADR-024's boundary

- **IT keeps writing its own receipts.** A received purchase order does not create IT movements. If an IT item is bought
  through Procurement, its receipt is recorded and moves no stock of Warehouses, and IT enters what it received in its
  own register, as it does today.
- **IT's on-hand stays IT's.** `onHandQty` on a spare part, and the counters of a consumable, are read and written by IT
  alone. Warehouses keeps no stock of IT's goods. The owner's list of families says what the stores hold (OD-03 A), and
  an IT item bought through Procurement is entered in the catalog as not stocked, so no item has two numbers. That is a
  rule for whoever keeps the catalog, and no code checks it: an IT item entered as stocked would be counted in both
  places, and its kind is fixed from its first movement.
- **The door stays open, one way.** Later, by an ADR of its own, a posted receipt may write the receipt in IT's register
  through a reliable event (OD-02 C, and OD-65 B for a device); IT never writes to Warehouses. That takes a change in
  IT, a receipt that writes its event inside the posting, and the platform's fix to reliable events first (design
  §15.2.2, PC-1).

These three points take the place of what ADR-024's boundary section says of receipts and of on-hand. The rest of
ADR-024 stands for IT's spare parts. This decision takes its pattern (append-only movements, a denormalized figure that
moves with them, a refusal below zero) to the stores that Warehouses owns, and adds what several stores need.

## Alternatives considered

- **One balance per item and store, edited in place, with the audit log as its history.** The least code, and what the
  owner ruled out (D-2). It cannot answer what a store held on a day or why. The audit trail cannot stand in for that:
  it records who did what, and its row is written after the commit and can be missing.
- **Merge IT's registers into Warehouses now** (OD-02 B). One stock system for the company, at the price of a migration
  of two live registers that follow rules of their own (in IT, a replacement «بدل تالف» also counts the damaged unit as
  scrap), before Warehouses has been used once.
- **A receipt writes IT's movement from the first day** (OD-02 C). Work in IT for purchases nobody has asked Procurement
  to make yet.
- **Compute every balance from the ledger, with no projection.** One thing less to keep in step, and no row for a guard
  to stand on: two issues at once would both read enough and both take it.
- **Store the running balance on each movement.** The card of one store becomes a plain list. But the figure is a second
  copy of what the movements already say, and it serves no card over several stores. If back-dating were ever allowed
  (OD-74 B or C), every later row would have to be rewritten, which an append-only ledger cannot do.
- **Allow a negative balance and reconcile later** (OD-53 B). Paper that is late never stops a keeper. But the number
  stops meaning what is on the shelf, two keepers can both hand out the last unit, and somebody has to reconcile it
  afterwards.
- **Transfer in one step, as IT's consumables do.** Less to build. The owner's brief rules it out for these stores:
  goods have not moved until the other store receives them, in part or with a difference (D-3).
- **Keep goods in transit on the source's row** (OD-46 B). The store that waits for them would not see on its own stock
  what is coming.
- **Value stock now** (OD-37 B or C). It needs a method and an owner of cost, and the company has chosen neither.

## Consequences

- Every phase that moves goods adds a document and a few kinds, not another way to move stock. Issues (Phase 6),
  transfers and counts (Phase 7) post through the same function.
- An item card, a store's card, a balance on a past day and a check that the books agree all read one ledger.
- Postings that touch the same balance row, or take a document number from the same series, run one after the other: the
  database refuses the later one and it is run again, and it can fail if that goes on too long. That is the price of a
  balance that always agrees with its movements. It is measured before stores go live; if it is too slow, the balances
  of one document are written in one batch, and if that is not enough, a series is split by branch. A posting stays one
  transaction (decision 4).
- A keeper cannot edit a wrong posting. They write the document that corrects it. An adjustment waits for an approver; a
  supplier return needs no approval and takes effect when it is posted. So one keeper can lower a store's stock alone,
  by a return. That is accepted: the buyer is told of every return of their order, and the order shows it with its
  reason.
- A store's openings are to be posted before anything else there. The code checks this item by item, by the rule of the
  first movement; for the store as a whole it is a step of its start. An item that moved first can never take an opening
  in that store; its old stock enters by an approved adjustment.
- Goods used before anybody entered them cannot be issued in ECMS until they are received or adjusted in. The system
  shows a gap in the paperwork instead of a number below zero.
- Until issues ship in Phase 6, goods leave a store on paper, so a balance says what came in and not what is left on the
  shelf. Each store is put right by approved adjustments before its first issue.
- An IT item bought through Procurement is entered twice, by the storekeeper on the receipt and by IT in its own
  register, until OD-02 C, or OD-65 B for a device, is built.
- Whoever later wants the value of stock finds in the ledger the prices of what was received, gaps where goods came in
  with no cost, and no method. That is a decision for the owner, and an ADR that extends this one.
- **Later changes.** Another answer from the owner to OD-02, OD-37, OD-46, OD-52, OD-53, OD-63, OD-65, OD-74 or OD-84
  that changes a decision above is a new ADR. Two answers are still owed to the plan: whether adjustments ship in Phase
  5 (P5Q-1), and whether stores start before issues do (P5Q-9). This record assumes the plan's working defaults, yes to
  both. Another answer changes when adjustments arrive or when stores start, and no decision above.
