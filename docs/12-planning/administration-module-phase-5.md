# Administrative Affairs — Phase 5: receiving and the stock ledger (re-detail)

**Status:** v1.0 (2026-12-25). Its design review, which design §18 makes the gate before the phase's first pull request,
is done, and its fixes are folded in (§18). The owner started the phase on 2026-12-24: «أه كمل» ("yes, go on"), to the
question «أبدأ المرحلة الخامسة، الاستلام في المخازن وحركة المخزون؟» ("shall I start Phase 5, receiving into the stores
and stock movements?"). This is the plan of record re-checked against the code and re-detailed, as design §18 and §21
require; design §22 records it. Its nine questions are built as working defaults and are put to the owner as this plan
merges; three of them are answered before a store starts (§2).

The design is FROZEN v1.0, in four files: §0–§3 in [administration-module-design.md](administration-module-design.md),
§4–§7 in [administration-module-design-flows.md](administration-module-design-flows.md), §8–§14 in
[administration-module-design-integration.md](administration-module-design-integration.md) and §15–§22 in
[administration-module-decisions-and-phases.md](administration-module-decisions-and-phases.md). "Design §n" below means
those sections; a bare §n is this document's. The freeze covers D-1…D-22, the posting invariant of design §2.4.4, the
graph of design §3.6, the states and edges of design §5, the scope rules of design §7, the realtime rules of design §9
and every name design §2 fixes. Every departure from the frozen text is in §1.2 or §1.5, with its reason.

It builds on the four phases before it, and on PX-1, PX-3 and PC-5, which are done. PC-1, the repair of reliable events,
and PX-2, the shared sweep mark, are not needed (§1.5 C1, §1.3 item 10).

**Paths.** Code paths are from the repository root. Module paths are under `apps/api/src/modules/administration/` unless
they say otherwise: "the PR feature" is `procurement/purchase-requests/` there, "the order feature"
`procurement/purchase-orders/`, and the documents' features are §6.3's folders. Contract paths that start with
`modules/`, `events/`, `errors/` or `platform/` are under `packages/contracts/src/`. Web paths in §9 and §13 are under
`apps/web/src/modules/administration/` unless they say otherwise. "P2's plan", "P3's plan" and "P4's plan" are
`administration-module-phase-2.md`, `-phase-3.md` and `-phase-4.md`. A bare `:n` cites the file named last before it.

**Drift check** (design §18), on `main` at `98809ba34`; the design's own base is `9efdcbd9`, and P4's plan was written
at `27e2cc50`. Since P4 closed, Marketing's second milestone moved the module's shared approval code to the platform
(`apps/api/src/platform/approval-hosts/`, `apps/api/src/platform/approval-subjects/`), which the module's own `shared/`
files pass on. What the code changes in the plan is in §1.3 to §1.5. Two older rules bind P5 as they bound P4: the
30-second limit on a database read, with the rule that a searched text is escaped, and `streamRows`, the loop of the
exports that read a cursor (`apps/api/src/shared/utils/stream-rows.ts`). Each pull request re-pins the lines it touches,
as design §19.1 does.

**Terms.** The terms of P4's plan, and of P2's and P3's that it takes over, hold: a **PR**, or **request**, is a
purchase request; a **PO**, or **order**, a purchase order, with its **buyer**; a **claim**, a **give-back**, a **live
order**, a line's **open quantity**, a **source**, a **slice**, a **pair**, a **remainder cancel**, a **paper of
record**, a **preview**, **the company's level**, **the override**, the **concurrency classes** V, C, T and A (design
§5.1.3: a draft's versioned update, one conditional write, a transaction, an approval's append), and the register ids
(D-n, OD-n, RK-n, PC-n, PX-n, PRQ-n, P3Q-n, P4Q-n). P5Q-n are this document's questions (§2), and C-n the corrections of
§1.5. This document adds:

- A **store** is a warehouse. Every screen and paper calls the field «المخزن» / "Warehouse", and the lines of a document
  «البنود».
- A **stock document** is one of the four that move stock in P5: a **goods receipt**, «إذن استلام»; a **supplier
  return**, «مرتجع مشتريات»; an **opening balance**, or **opening**, «رصيد افتتاحي»; a **stock adjustment**, «تسوية
  مخزنية», whose lines add («تسوية بالزيادة»), take off («تسوية بالنقص») or write off («هالك»).
- **Posting**, «ترحيل», is the act that makes a stock document final: one transaction gives it its number where it has
  none, moves the stock, and changes the documents it cites. A posted document, badge «مُرحَّل», is never edited; a
  later document corrects it.
- The **ledger** is the list of **movements**, append-only. A **leg** is one movement a posting writes. A **balance** is
  the sum of the movements of one item in one store, kept as a row beside them; **on hand**, «الرصيد», is that row's
  quantity. **The ledger's door** is `warehouses/stock/index.ts`, through which alone another feature posts or asks.
- **To come**, «المتبقي توريده», is what an order's line still expects: `qty − receivedQty − cancelledQty`. The **lines
  due**, «بانتظار التوريد», are the keeper's list of the lines with something to come at their stores. The **delivery
  date** is the order's `expectedDeliveryAt`.
- A **short-close**, «إنهاء أمر الشراء», ends an issued order of which something arrived and the rest will not. To
  **give back a received quantity** is to lower a line's `receivedQty`: the goods are to come again, or, on an order
  ended short, go back to its requests. It is the order's, and not P4's **give-back**, which returns a claim to a
  request.
- An **entry error**, «خطأ في إدخال الاستلام», is a receipt that says what did not arrive, corrected by a supplier
  return with that reason (OD-84 B).
- The **drafter** is whoever wrote a document, the **poster** whoever posted it. A **keeper** is whoever holds a
  document's `.create` key over the store's branch (OD-10 A). The person named on a store as its keeper, the **named
  keeper**, «أمين المخزن», signs its papers, and gets no right by it; a stored name and a signature are always this
  person's.

## 1. Scope

**The problem.** ECMS buys and does not receive. An issued order stays `issued` whatever the supplier brings, its
request stays `approved`, and a delivery that is short, damaged or late is known only to whoever was at the gate. The
stores of Phase 1 are names with no quantity. The owner's request asks for both, «Receiving» in the cycle of purchases,
and stock «على أساس transaction ledger وليس مجرد تعديل quantity» ("on a transaction ledger, not just an edited
quantity", design §0).

**The path.** A store starts with a count: one person writes its opening balance and a second one posts it. From then on
the keeper opens the list of what is due at their stores, picks an order and writes what came, what was accepted and
what was refused. Posting the receipt puts the accepted quantity on the shelf and raises what the order has received.
When nothing more is to come the order closes, and so does each request it ends. If the rest will not come, procurement
ends the order short, and what is left can be bought again. Goods found faulty later go back on a supplier return, which
also corrects a receipt typed wrongly. Any other difference is a stock adjustment, approved before it moves anything, at
the company's level as its chain is set (§15).

**When it starts.** The owner's rule is one phase at a time, each closed before the next (design §16.12, 2026-11-24).
They started P5 on the day P4 was recorded as built, so it starts with acceptances still owed, as P3 and P4 did: the
owner's acceptance of all four, which their plans ask for on staging (Phase 1's criterion 9, P2's 15, P3's 15 and P4's
17); P2's 8, the contention run, asked for there too; of P3's 9 one exported comparison opened in Microsoft Excel, and
of P4's 13 the order register's file; an answer to P4Q-1…P4Q-9; and the list of who holds the ready-made roles that a
phase widens, which P5 needs before its second slice (§3).

**There is no staging** (corrected 2026-12-28, P5.11b: this plan asked for one, as the design and the plans of the four
phases before it do). The company has production alone: its owner was told so on 2026-12-02, and decided then that the
trial of offline use runs there (`docs/12-planning/offline-mode-design.md`, "Decided on 2026-12-02";
`docs/03-decisions/ADR-043-offline-copy-on-an-enrolled-phone.md`, decision 11). So what they and this plan ask for there
has no place yet, and each passage of this plan that named staging now says where the thing can be tried, or that it
cannot be measured until the owner names a place. Every merge reaches production, where the owner can open the pages of
all four phases; but what is submitted or posted there is real, and a part of it is for good. Whether to accept them
there, with records they agree to, or in a place made for it, is theirs to say; §16's criterion 25 proposes the first
store's first real receipts. The contention runs are never made there, and nor is the rehearsal: nothing is posted there
before a store starts (§12.4).
On 2026-12-28 the owner chose to start the stores with neither (design §16.12): the first real receipts are the first
trial, and the measurement is not made (§15).

### 1.1 What P5 builds

| # | Piece | From the design | Detailed in |
|---|---|---|---|
| 1 | The ledger and its balances, `administration_stock_movements` and `administration_stock_balances`, with one door and one posting function | §2.4 | §6, §7 |
| 2 | Opening balances, `administration_opening_balances`, numbers `OB-{YYYY}-{seq:6}` taken at posting; written by one person, posted by another | §2.6, §4.3.1, §15.3.5 c | §4, §6, §7 |
| 3 | Goods receipts, `administration_goods_receipts`, numbers `GRN-…` taken at posting, and the lines due | §2.6, §4.3.2, §7.10 | §4, §6, §7 |
| 4 | Supplier returns, `administration_supplier_returns`, numbers `SRN-…` taken at posting, the correction of a receipt typed wrongly among them | §2.6, §4.3.3, OD-84 | §4, §6, §7 |
| 5 | Stock adjustments, `administration_stock_adjustments`, numbers `ADJ-…` taken at submission; approved, then posted by the last approval | §2.6, §4.3.7, §18.1 A11 | §4, §6, §7 |
| 6 | What a receipt does to an order and its requests: received quantities, `receiptStatus`, the short-close, the close of both, the reopening | §5.4 row 9, §5.6 rows 7, 8, 12 and 13, §5.12 | §7 |
| 7 | Pairs A2 and OB1: who approved an order never posts its receipt, and who wrote an opening never posts it | §6.6 | §7 |
| 8 | The pages of stock: what each store holds, the movements, the item card, the warehouse card and the integrity report | §2.4.7, §2.4.8, §14.5, §14.6 | §4, §9 |
| 9 | The receipt's paper, counted and audited; the forms of a return and an adjustment; signed copies and attachments; the server exports | §11.4, §11.6, §11.7 | §8 |
| 10 | The notices of a receipt, a return, a short-close and an adjustment; a late delivery's; two daily tasks; adjustments on senior management's page | §8.2, §11.1, OD-61 | §10, §11 |
| 11 | What earlier phases left to it | P4's plan §1.3 | §1.4 |

### 1.2 The owner's answers P5 applies

On 2026-11-24 the owner adopted every recommended default as the working answer (design §16.12). The decisions that
shape P5 are in the two tables below; those it applies as P2 to P4 did (OD-30, OD-57, OD-82 and OD-83) are not repeated.
The first table holds those that leave P5 nothing to choose.

| Decision | Answer | What it means in P5 |
|---|---|---|
| OD-02 A, OD-65 A | IT keeps its two registers, and an IT item bought through Procurement moves no stock of Warehouses | Nothing is read from IT or written to it (§14). Such an item is of the kind that is not stocked: it is ordered and received, and its line has no leg. IT enters it in its own register by hand |
| OD-03 A | the owner lists the families of goods | Typing in the catalog; no code |
| OD-08 A | whole numbers of the base unit | 1 to 1,000,000 on a line |
| OD-19 A, OD-20 A, OD-71 A, OD-72 B | the platform's engine; a submission nobody can decide is refused; one key per type; an approver may return | Adjustments take it as orders do (§7.3) |
| OD-22 A | goods are received where the order sends them | A receipt takes the lines of one store. Moving goods on is a transfer, P7's |
| OD-26 A | a decrease cancels what is left of a line; any other change is a cancel and a new order | The two acts are P4's. P5 changes what is refused when nothing would be left (§1.5 C2) |
| OD-32 A | several deliveries, never more than ordered | A line's accepted quantity is at most what is to come of it, judged by the posting's own write |
| OD-35 A | the signed-in poster is the receiver | No committee, and no names typed for one |
| OD-37 A | quantities, not values | A receipt's movement and an opening's keep the unit cost and its currency. No cost is summed and stock is not valued; ADR-050 (Docs 2) records it |
| OD-53 A | stock never goes below zero | The guard is the filter of the write that takes the quantity |
| OD-56 A | no budget control | No amount is committed, so no event carries one and nothing listens to it (§10.3) |
| OD-58 A | yearly numbers, one series per document for the company | The four prefixes of §1.1. A supplier's delivery-note number seen before is a warning, never a refusal |
| OD-64 A | records are kept in a workforce reset | A receipt, a return and an adjustment name the store's named keeper by their employee id, so each joins the reset's list of what is kept (§6.13) |
| OD-68 B | typed by hand, no file load | Every opening is typed on its page; `administration_go_live_runs` is not built (C20) |
| OD-73 A | prices only to whoever may see the order | Two rules, both of `administrationPurchaseOrder.view`. A receipt and a return show a price where that key reaches the order's branch. What stands on stock's own pages, a movement and an opening, shows a cost to whoever holds it at organization scope (§9.3) |
| OD-77 A | everything is kept | The two new file categories carry no retention period, and the papers of the stores stay in one category with procurement's (C26) |
| OD-79 A | reports on demand, under the view keys of what they show | No report key, no e-mailed report |
| OD-80 A, OD-81 A | all branches at once; several pull requests a phase | §15, §3 |

**Readings of the adopted defaults.** Where a default leaves a detail open, P5 builds the reading below. Rows that
**depart** from the adopted words say so. The owner is told of the table at the close (§16).

| Default | The reading P5 builds | Rejected, and why | What changing it later costs |
|---|---|---|---|
| OD-09 C, starting with A, basis 1 | Each store's on hand is compared by itself with the item's one `minQty`. An item with no minimum is never below it | The company's total: it hides a store that ran out. A minimum per store now: a record and a screen nobody has asked for | An override per store, as OD-09 C foresees; nothing stored changes |
| OD-10 A, "any key holder in reach posts" | Whoever holds the `.create` key over the store's branch writes and posts. The store's named keeper signs the paper and has no right of their own | The named keeper alone: their leave would stop the store | A check at posting, and a rule for who covers a keeper |
| OD-14 C, with the owner's answers of 2026-11-29 (G1, D3) | Whether an item is stocked is read from the item when a line is posted, and the line stores what was found. Once a movement names the item its kind cannot change (G1 and D3 in design §16.12's log) | The kind kept on the order's line: an item corrected before the goods came would be received by the wrong rule | One checker; the ledger does not change |
| OD-21 B, and its further pairs | A2 holds for every person who approved the order in any round, by the account that decided: a delegate and an override holder included, the person a delegate stood for not. OB1 holds for everyone who wrote or edited the opening. The buyer may post a receipt, as the default says. **A return has no pair,** so one keeper can lower the stock alone, by a return or an entry error; a write-off cannot be done so | The person a delegate stood for: they decided nothing. A rung settled with no decision of its own: nobody approved it. A second person for every return: the default names none, and goods refused at the shelf would wait for one. The order's page shows each return and its reasons instead (§9.4) | One function (§7.12) |
| OD-25 (i), an order's receipt | Whose goods came is worked out from the order's sources, oldest first, for the notice to a requester. A request stores no received quantity and shows the state of its orders | A received quantity on the request: a second record of what the order holds, and every return would have to correct both | One pure function; nothing stored |
| OD-28 A | An order ends in three ways: a receipt that leaves nothing to come, a short-close once a receipt was posted, a cancel before one was. The cancel and the short-close are refused while a draft receipt cites the order, and name its store, who wrote it and its day, for a draft has no number | A test on the quantity received: a return can bring it back to nothing while the receipts stand. The draft deleted by the act: somebody is counting goods | One condition in two acts |
| OD-29 B, the cost of what came | The order line's unit price, without tax and without the order's charge or discount. An opening's cost is typed on the same basis, and its form says so | A share of the tax and charges: figures the supplier never offered (P4Q-4) | A sum over the orders. Movements are not rewritten |
| OD-33 A | Goods with no order, samples and gifts, enter by an approved adjustment with the reason `samples` | A receipt without an order: a second way to receive | One reason in a list |
| OD-34 A | The receipt says what was delivered and what of it was accepted; the refused rest carries a reason and moves nothing. More than was due may be delivered: the surplus is refused, with its own reason. A receipt whose goods were all refused may be posted, as a record. One reason a line: a second cause goes in its words | A delivered quantity held to what is due: the receipt would disagree with the supplier's delivery note | One rule |
| OD-36 A | A return makes its quantity due again while the order is `issued`. After the order closed it does not: replacements are a new order, with its own request and RFQ. Goods that the supplier swaps at no charge then enter by an approved adjustment, `replacement`, whose words name the return. The debit note is P8's | Reopening a closed order for a real return: what was ended would start again without anyone's decision | One condition |
| OD-52 A | Adjustments stand outside counts. A write-off needs a file before it is submitted; the other two kinds take one if there is one. One chain decides all three kinds (P5Q-7) | A chain per kind: two more approval types for one approver | A type and a key per kind |
| OD-59 A, and its (i)s; OD-58 (i) | The receipt is a paper of record: counted, each print audited. The return's and the adjustment's papers are forms under `.view`, and an opening has none. The keeper's name comes from the store, never typed (P5Q-6). **Departs** from OD-58 (i), by which a cancelled document's paper prints «ملغى»: a cancelled adjustment is not printed. It can only be cancelled before its approval, and P4 prints no order cancelled so (P4's plan §8.3) | Counting every paper: two more keys and counters, where OD-59 A makes only the order's, the receipt's and the issue's papers records. A paper marked «ملغى» of an adjustment that moved nothing: nobody needs one | A key and a counter for that paper; one more state of the adjustment's |
| OD-60 A | Server files of the balances, the movements and the two cards under `administrationStock.export`, and of the receipts' register under `administrationGoodsReceipt.export`. Returns, openings and adjustments have no server file, as design §14.7 names no key for them, and no client Excel, which design §14.5 gives on request: their quantities leave in the movements' file (§8.3) | A file of each: three more keys nobody asked for | A key and a route each |
| OD-61 A, "a low-stock digest" | **Departs.** Falling below the minimum is an event, and a filter of the stock list with what is on order beside it. Until P6 there is no digest, no daily alert and no count on the module's home page | The digest or the count now: until P6 a balance leaves out what was handed out on paper (P5Q-9), so both would miss shortages. The filter misses them too, but whoever opens it reads so on the page; a notice or a tile says nothing of it. The digest also needs PX-2 | A tile with P6; PX-2, a task and a template for the digest; no data |
| OD-63 A | A store may have several openings, each item once in a document and only as the first movement of that item there. The cost may be left empty | A cost for every item: what was bought years ago, at a price nobody knows, could not be counted in | One rule in the form |
| OD-67 B, with A as its fallback | «إذن استلام» until the company names its own paper (P5Q-6) | Waiting for the word | Words; no identifier changes |
| OD-69 A | `administrationStock.openBalance` counts only at the company's level. An adjustment is decided there too, by how its chain is set (§15 step 4); no code checks it | A branch opening its own stock: the first figure of a store would have no eye from outside it | A setting of the chain for adjustments; the check of one key for openings |
| OD-70 A for items, B for stores | A retired item takes no opening and no receipt, and what is left of it may still leave. A store with stock, or named by an open document, does not retire | The same rule for both: a retired store would keep goods that nobody could reach | One map |
| OD-74 A | A movement's time is the moment of posting. The date an opening was counted is kept on the opening. No month is closed | A date of the keeper's choice: past cards would change under those who read them | A period record, with Finance |
| OD-76 A, and its (i)s | PDF and images. Files are added while the document is a draft; the signed copy after posting, or once an adjustment is submitted | Files after posting: a record could change after it was relied on | One status set |
| OD-78 A, the opening balance's key | **Departs** from design §6.5, which gives it to the master-data administrator alone. The affairs manager's role gets it too (P5Q-8) | One role: the second person OD-63 A asks for would have to hold the same one | One line in the role's list |
| OD-73 A, an opening's cost | **Departs.** Whoever may write an opening sees its costs, for they type them; the master-data administrator holds no key of the orders | Null for a writer without the orders' key: they could neither check nor correct what was typed | One condition |
| OD-84 B | A return with the reason `entryError` always gives the quantity back to the order, and reopens an order that the wrong receipt had closed. One return is either an entry error or a real one, never both | Both on one document: its paper would tell the supplier that goods came back which never came | Nothing stored; one rule |
| OD-85 | No figures were given, so the design's stand: 30 stores, 5,000 items, 3,000 documents a month, 100 lines a document, 5 postings a minute in one series. Only the posting was to be measured, five receipts of a hundred lines at once (§12.4), and it is not: there is no staging (§1), and the owner starts the stores without it (2026-12-28, design §16.12; corrected that day: this said on staging); the other figures stay assumptions | Waiting for figures | If real postings turn out slow, the legs go in one `bulkWrite` first (C27), and a series per branch (OD-58 B) only if that is not enough |
| Design §18.1 A11, adjustments in P5 | Recommended by the design. Built as a working default (P5Q-1), and adopted by the owner's answer of 2026-12-27 (design §16.12; corrected that day) | Counting it as adopted before that answer: the design asks for the owner's word | — |

### 1.3 Decisions taken here

Engineering decisions that the frozen text leaves open. Those that change its text are in §1.5 and are not repeated.

| Item | Decision, and why | Rejected |
|---|---|---|
| 1 | **An entry error on an order that was ended short leaves it closed.** Design §5.6 never reopens such an order, and does not say what becomes of the quantity. `receivedQty` goes down, `cancelledQty` goes up by the same, and that much goes back to the requests, newest first. So the integrity check still holds, and what never came can be bought again, unless its request has closed (item 2) | Giving nothing back to the requests, whose quantity would stay ordered though it never came |
| 2 | **A give-back to a closed request does not reopen it.** The quantity moves from `orderedQty` to `cancelledQty` on its line, because nothing leaves a closed state (design §5.4). What is still needed then takes a new request, and the requester is told so (§11.1) | Lowering `orderedQty` alone, which would leave a closed request with an open quantity that nobody may order |
| 3 | **A document's store is chosen once.** It gives the document its branch, and so its readers. Another store is another draft | A store that can be changed on a stored draft, whose lines, scope and drafts beside it would all have to be judged again |
| 4 | **A create carries no key against a second press.** A create that got no answer says that it may have been stored and leads to the register, as P4's does. A receipt's draft and its post dialog name the other drafts of the same order and store, and a delivery-note number of that supplier seen before | A key and a unique index on four collections. On a receipt the order's room and that warning catch the repeat, and on an opening the rule of the first movement; a return or an adjustment written twice is caught by its writer in the register, or by the approver |
| 5 | **One new word locks an item's unit, `stockMovement`.** It joins the three of `ADMINISTRATION_ITEM_UNIT_LOCKS` (`modules/administration.ts:251-255`) and is asked of the ledger. That check is a hint (`catalog/items/item-unit-lock.ts:11-13`): what binds is the posting, which refuses a line whose unit is no longer its item's | A word for each of the four documents, whose drafts are caught at posting |
| 6 | **The first movement of an item in each store raises the item's version.** Its kind is locked from the first of them (D3), and that check reads the ledger before the item is written (`catalog/items/item.service.ts:257-266`). An edit of the kind and that movement then conflict, and one of them is judged again | The hint alone, which two transactions can pass together |
| 7 | **A posting that runs out of retries has no code of its own.** It answers 5xx, which the web already reads as "it may have been stored" (`apps/web/src/modules/administration/lib/refusals.ts:156-161`), and the dialog reads the document again before it offers a second press | A code, which would need the same words |
| 8 | **The receipts of an order are read from the receipts feature,** at `GET /goods-receipts/of-order/:id`: the order is loaded first through its own reader, then its receipts | A route under `/purchase-orders`, for which the order feature would import the receipts and close a cycle |
| 9 | **An adjustment has no field for the document it corrects.** Its reason names it | A link that no rule reads |
| 10 | **No nightly check, and no record of what was announced.** The integrity report runs when somebody opens it (design §2.4.8 brings the nightly run in P9), and a late delivery is told once by the key of its notice | PX-2 now, for no writer |
| 11 | **An adjustment's approval is resolved without a department when its store has none** (design §7.6). The shared helper reads a department of every document (`shared/approvals.ts:129-138`) | A department asked of every store, which design §2.3.5 leaves optional |

### 1.4 What earlier phases left to P5

| What was left | Where it is said, or stands in the code | Lands in |
|---|---|---|
| An order's close, its short-close and the reopening: rows 7, 8 and 13 of its table have no writer, no stamp and no route | P4's plan §1.3; `procurement/purchase-orders/purchase-order-lifecycle.ts:93-96`, `:124-125` | P5.5; the reopening's caller P5.7, the receipt's P5.8a |
| The condition on the cancel of an issued order, that no receipt was ever posted | P4's plan §1.3; `purchase-order-lifecycle.ts:116-123` | P5.5 (C4) |
| Every value of `receiptStatus` but `notReceived` | `procurement/purchase-orders/purchase-order.model.ts:15-17` | P5.5 |
| The close of a request: `closeCondition` has no caller. The request's own remainder cancel, one write in P4, may close it and becomes a transaction | `procurement/purchase-requests/purchase-request-lifecycle.ts:112-114`, `:257-264`; `purchase-request.service.ts:942-1000` | P5.5 |
| The events `administration.purchaseOrder.closed` and `administration.purchaseRequest.closed` | P4's plan §1.3 | P5.5 |
| The refusal of a cancel once a receipt was posted, on an order and on its remainder. P4's plan has it take the place of the tick «لم يصل من المورد شيء مما سيُلغى.»; the tick stays beside it (§9.4) | P4's plan §1.3; `apps/web/src/modules/administration/components/PurchaseOrderActionDialogs.tsx:423-441`, `CancelRemainderDialog.tsx:378` | API P5.5, screens P5.W5 |
| The "left" of an order's line, which counts nothing received | `apps/web/src/modules/administration/pages/PurchaseOrderDetailPage.tsx:636-640` | P5.W5 |
| The keeper's list of what is due at a store; the index it waited for | P4's plan §1.3, §1.4 item 13 | P5.6, P5.W3; the index P5.2, its first reader |
| A reminder of a late delivery | P4's plan §1.3 | P5.11 (P5Q-5) |
| Pair A2 | P4's plan §1.2, OD-21 B | P5.6, told; P5.8a, refused (§7.12) |
| A way to settle an order whose goods came before the opening count, "a receipt that moves no stock, or a receipt followed by an approved adjustment out" | P4's plan §1.3, P4Q-1 | Neither as a rule: the opening leaves out what is still to be received, and only what was used takes an adjustment (P5Q-2). P5.3b, P5.4 |
| The lock on an item's kind, and the unit's lock from the ledger | `catalog/items/item.service.ts:257-259`; `item-unit-lock.ts:1-13` | P5.2, on P5.1's version rule |
| The answer to "does this store hold stock?" when a store retires | `modules/administration-warehouses.ts:30-35` | P5.2 |
| The scope of a document read by its lines' branches | `shared/branch-scope.ts:8-10` | P5.6 |
| The reports router | P4's plan §1.4 item 14 | P5.10b, with three reports (C6, C7) |
| The realtime key `stock`, and an item page that shows the item's stock | `apps/web/src/platform/realtime/invalidation-registry.ts:733-734`; design §9.4 | P5.2, P5.W1a |
| The ledger's ADR, accepted before the first code | design §18.3.2 criterion 9, §20 | Docs 2 |
| A spec that fails on the day a receipt is written, and fixtures that plant what no act could write | `purchase-order-lifecycle.spec.ts:189-211` | P5.5 |

### 1.5 Corrections to the frozen text

P5 settles thirty-two contradictions, slips or departures in the design and in P4's plan. The design files are not
edited: design §22's entry for this re-detail lists each. Departures from an owner's adopted default are in §1.2.

| # | Where | What it says | What P5 does, and why |
|---|---|---|---|
| C1 | Design §4.3.2 step 6, §4.3.3, §5.7, §18.2 | The events of a posted receipt and a posted return are written reliably, inside the transaction | In-process, after the commit, as every event of the module. Design §8.2's catalog says so until another module listens, and design §5.1.2 lets the catalog decide where the texts differ. Nothing listens (OD-02 A), so PC-1 is not needed |
| C2 | Design §5.6 row 7 and its "cancel a remainder", §8.2 (`shortClosed`), §10.2 | A remainder cancel that leaves nothing to come closes the order | It is refused, `nothingLeft`, and names the act that ends the order: the cancel while no receipt was ever posted, the short-close after one. An order then has one act for each way of ending it, with its own words, stamp and notice. The test becomes "what is to come less the cut is nought or less"; P4's, which counts what was received as still ordered (`procurement/purchase-orders/purchase-order-rules.ts:439-441`), gives the same answer until something arrives |
| C3 | Design §5.12, the order's row and its bullet "Against qty − cancelled" | `notReceived` is tested first, "as above"; and an order ended short reads `fullyReceived` | "Nothing is to come on any line" is tested first. An order whose first delivery all went back, and which was then ended short, has received nought and expects nothing: tested the other way, it would read `notReceived` for ever |
| C4 | P4's plan §1.3 | "Nothing was ever received" is put in the cancel's own write | It is asked inside the act's transaction, of the receipts feature, for draft and posted receipts, by the registry of design §5.6. A posting writes the order, so the two conflict and one is judged again. A quantity cannot answer it (§1.2, OD-28 A) |
| C5 | Design §5.4, "a race-free close" | Every act of an order that starts or ends a claim writes each request it cites | The code skips a request to which nothing goes back (`procurement/purchase-requests/purchase-request-progress.ts:53-54`), as an order received whole gives nothing back. P5's settling writes every request the order still held something of, so two orders that end together conflict and the second closes the request |
| C6 | Design §13.4, §14.5, §18.3 (P5) | Low stock is a report with a page of its own | It is the stock list filtered to `low` or `out`, with what is on order beside it for whoever may see the orders. Design §14.5 itself makes a report whose rows a list already holds that list |
| C7 | Design §14.5, §18.3 (P5) | The file of such a list is taken from `/reports/<name>/export` | From the list's own route, `/stock-balances/export`, `/stock-movements/export` and `/goods-receipts/export`, as P4's `/purchase-orders/export`. The reports router carries what no list holds: `item-card`, `warehouse-card` and `stock-integrity`, the first two with a file |
| C8 | Design §11.2, §11.4 | A receipt's files are of two categories, delivery documents and evidence | One list with one category each: a receipt's is `administration-delivery-documents`, the delivery note and photographs of what was refused; a return's, an opening's and an adjustment's is `administration-evidence`. Two would ask the keeper to sort papers that nothing reads apart |
| C9 | Design §2.6, the opening's row | `source`, the file or sheet it came from; and an as-of date that is printed | No `source`: it named a file load that OD-68 B ruled out, and the counted sheet is the opening's attachment. The date is shown, not printed, since an opening has no paper (design §11.6.1) |
| C10 | Design §4.3.2, §7.10 | The keeper's list shows a unit price to whoever may also see the order | It shows none. It is the one list made for those who may not see prices, and whoever may see them opens the order |
| C11 | Design §2.4.2 | One constant, `MOVEMENT_LEGS`, holds fourteen kinds | `ADMINISTRATION_MOVEMENT_LEGS` holds the six that P5 writes, and grows with each phase, as every list of the module's contracts does. A kind nobody writes would have a name on the screens and no test |
| C12 | Design §2.4.1, §2.4.3, §2.4.4 item 4, §4.3.2 step 4 | A movement has a `counterpartWarehouseId`; a balance has an `inTransitQty`; a row frozen by a count refuses a leg, `ADMINISTRATION_STOCK_FROZEN` | P7 adds the first two, and the bucket `inTransit`, with its transfers, and the third's field, filter and code with its counts. A row without them reads as null, or as nothing in transit, so nothing is filled in later |
| C13 | Design §2.4.4 item 2 | The balance rows are ensured by an upsert before each posting | Those that exist are read, and only the missing are inserted. An upsert of a row that exists still writes its `updatedAt`, so it would wait behind every posting that holds the row. The counter's `ensure` is such an upsert (`apps/api/src/shared/base/counter.ts:70`, `:78-88`) and is changed the same way |
| C14 | Design §9.3, the receipt's row and the return's | A receipt signals `purchaseRequest` only for the requests that closed; a return signals `purchaseOrder` when it gives a quantity back | For every request the order cites, whenever the order's status changes. The settlement raises the version of a request that it leaves open too (§7.11), so a page still open on it would be refused at its next act; and whoever holds no key of the orders is in no order's room. A receipt that leaves the order open signals none (§10.1). A posted return signals `purchaseOrder` also where the order got nothing back, for the order's page names the returns of its receipts (the return added 2026-12-27, P5.8b) |
| C15 | Design §6.6 | The pair "opening-balance drafter ≠ poster" has no id | `OB1`, a detail code of `ADMINISTRATION_SEPARATION_OF_DUTIES` as A1 is. The drafter is whoever wrote or edited it, kept on the document |
| C16 | Design §2.5, §2.6 | The tables of fields and of indexes | The order gains who closed it and when, beside the design's `closeReason`, and the request when; the receipt its order's branch, its currency and, on a line, whether it moved stock; the return the same mark and whether it gave the quantity back; the opening who prepared it. The register's index is on `createdAt`, as an order's, where the design has `businessDate`, null on every draft; the receipt's `ix_po` is not partial, since no receipt lacks an order; a return is indexed by its receipt and its order. Each is named with its reader in §6 |
| C17 | Design §4.3.7 | The stock is checked before the engine is asked; if it moves after that, the engine's audit row stays for a decision that never landed | No such row can stay. The module's types are registered `{ audit: 'host' }` (`shared/approvals.ts:62`, `:87`), so the document writes the row after its own commit. The check stays, for its words, and comes after the engine's answer, which alone says whether the decision posts (§7.3) |
| C18 | Design §2.1 note 9, §2.6, §15.3.3 | A store's paper keeps `signatories`, a list, and `postedByName`, which HR's permanent delete rewrites by the poster's account | Each name is a field beside its id, the named keeper's among them (§6.9); an adjustment and an opening store no `postedByName`. The delete refuses a name inside a list, and looks for names only in collections that hold an employee's id (`apps/api/src/modules/hr/employee-management/employees/employee-name-copies.ts:20-24`, `:270-277`): the named keeper's id brings the receipt, the return and the adjustment into its census, and with it the name of the poster or the submitter. Design §15.3.3 has returns and adjustments among the collections with no employee path, and gives receipts one under OD-35 B alone. *Rejected:* `signatories` as on an order, whose `role` is one of three offices titled by the settings (`shared/signatory-snapshot.ts:7-12`); a list in HR's file of the collections that hold a person's account and no employee id: with the named keeper's id stored, no P5 collection that stores a name would be on it |
| C19 | Design §20; P4's plan §1.4 C | The next free ADR is 039, or 046 | 050. 046 is reserved (`operating-branch-design.md:889`), 047 and 048 are taken, and 049 is Marketing's |
| C20 | Design §18.2 (P5) | `go_live_runs`, if openings are loaded from a file | Not built: OD-68 B |
| C21 | Design §18.1 A3 | Notices ship with each approval type | Those of adjustments ship in P5.11a, ahead of the others (§3; corrected 2026-12-27: this said in P5.11, with the others). Until a chain is set on `/system/approvals`, a step of the go-live (§15), no adjustment can be submitted, so no approver waits untold |
| C22 | Design §2.4.4, §5.15 | `ADMINISTRATION_INSUFFICIENT_STOCK` carries `{ have, asked }` | A detail of the API is `field`, `code` and `message` alone (`packages/contracts/src/common/index.ts:187-191`): the line, `insufficientStock`, and what is on hand. What was asked stands on the reader's screen |
| C23 | Design §14.9 | A server file stops at 50,000 rows, and the receiving report's range is required | No cap: a register cut there says nothing of it in the file, and the module's files have none. The receipts' range is optional, as the orders' is; the ledger's stays required |
| C24 | Design §11.4 | "A status-aware authorizer is not used" | P4's order has one (`procurement/purchase-orders/purchase-order-files.ts:36-54`), because Files asks for a delete apart. The four documents follow it (§4.3) |
| C25 | Design §3.6 | The graph has no arrow from `warehouses/stock` to procurement | The stock list asks the orders what is on order (§7.14). No cycle: the orders import no stock. *Rejected:* a registry turned the other way, which only a cycle would need |
| C26 | Design §11.2, §15.3.6 | `administration-signed-papers` is split before the first store paper, if OD-77 gives the two different periods | It is not split: OD-77 A keeps both for ever |
| C27 | Design §17, RK-33 | If the measured posting is too slow, a series per branch | The legs go in one `bulkWrite` first (§7.16), which changes no number that people see |
| C28 | P4's plan §4.2, §4.4 | A request's own remainder cancel is one write, class C; `nothingLeft` names the cancel | It is a transaction, class T, since it may close the request (§7.11). `nothingLeft` names the act of C2 |
| C29 | Design §2.4.8 | The remedy of a difference found by checks 1 and 4 is an adjustment, approved on its chain | An operator's command that the owner approves, as for checks 5 and 6. An adjustment moves the balance and the ledger alike, so it can never close the difference between them (§7.15) |
| C30 | Design §4.3.2, §7.10 | An order's receipts are read under `administrationPurchaseOrder.view` on the order | Under `.view` or `.approve`, as the order's own record is read (P4's plan §4.1): the receipts are a card of that record |
| C31 | Design §4.3.2 | "An adjustment therefore never corrects a GRN" | It does where nothing else can: goods that came on an order since ended short, which takes no receipt (§7.2) |
| C32 | P4's plan §1.3 | The refusal that asks the receipts takes the place of the tick «لم يصل من المورد شيء مما سيُلغى.» | The tick stays in both dialogs. The server knows only what a store has recorded, and orders issued since P4 are received after their store starts (§15 step 8): until then the reader alone knows that goods came |

## 2. Questions for the owner

Nine business questions arose. The owner started the phase before they were written, so each is a **working default**:
P5 builds the recommendation unless they answer otherwise. They are told of all nine as this plan merges, before the
first code, and again at the close, and design §16.12 logs an answer when they give one. **No store starts until P5Q-1,
P5Q-2 with its fact, and P5Q-9 are answered** (§15). P5Q-1 and P5Q-9 were answered on 2026-12-27, each with its
recommendation (design §16.12). The fact that P5Q-2 asks for was given on 2026-12-28: nobody has worked on the system in
this department yet, so no real order was issued and no goods came on one. How such an order is received has no case
today, and its recommendation stays the working default for an order issued before its store starts. The three no longer
hold a store up; the steps of §15 do.

| # | Question, and why it arises | P5 builds: the recommendation | Rejected | Changing it later |
|---|---|---|---|---|
| P5Q-1 | Do stock adjustments ship in P5, or with the counts in P7? The design recommends P5 (§18.1 A11) and leaves the word to the owner | (a) In P5. Without them an opening typed wrongly has no correction, an item that moved before its opening can never take it, samples and gifts have no way in, and what leaves a store on paper until P6 could never be taken off (P5Q-9) | (b) In P7, with those gaps accepted in writing: an opening typed wrongly would stay on the store's card for two phases | After P5 is built, (b) switches the key off; P5Q-2's shortfall, P5Q-9's correction, `lateOpening`, samples (OD-33) and the correction of an opening or a return then lose their only way |
| P5Q-2 | How is an order received when its goods came before P5 and stand on the shelf, or were used? P4 promised a way (P4Q-1). A fact is asked with it: were real orders issued since P4, and have their goods come? | (a) An opening's line is what was counted less what was delivered on orders not yet received, and a note on the line says so; the receipt then brings the balance to the count. An item that came wholly on such an order is left out of the opening, and its receipt is its first movement. Only where less was counted than was delivered, because goods were used, does an approved adjustment take off the difference, «صُرف على الورق». **The cost:** the balance is short until the receipt is posted | (b) The opening as counted, the receipt in the usual way, and an approved adjustment that takes the goods off again: two documents for every such order, and a balance too high between them. (c) A receipt marked "already in stock", which moves nothing: any keeper could mark a delivery that way, and its goods would never be counted. (d) Closing the order by hand: rejected in P4Q-1, as a second way to receive with no stock behind it | Nothing in code: it is how the count is typed |
| P5Q-3 | Which reasons may be chosen? Three lists: why goods were refused at the gate, why they went back, why stock was adjusted | (a) Short closed lists, with «أخرى» in each, which asks for the reason in words. Refused: «تالف», «مخالف للمواصفات», «منتهي الصلاحية», «زائد عن المطلوب». Returned: the first three, and «خطأ في إدخال الاستلام». Adjusted: «عينات أو تبرعات», «رصيد افتتاحي متأخر», «بدل مرتجع», «تصحيح إدخال», «صُرف على الورق», «تلف», «انتهاء صلاحية», «فقد» | (b) Words alone: nothing could be counted by reason. (c) Lists kept on a screen: a page and a key for a dozen words | A word is one line. A reason in use is never removed, only offered no more |
| P5Q-4 | Who is told that goods came, went back, or will not come? | (a) The buyer, of every receipt and return of their order. The requester, when goods for their request come, with no word of the order or its price, and when some of them will not come after all: the order was ended short, or a receipt on an order already ended proved to be typed wrongly, or a part of a reopened order was cancelled after their request had closed. What did not come can be bought again; if the request has closed meanwhile it needs a new one, and the notice says so. The requester is **not** told when goods go back to the supplier, or when a wrong receipt is corrected on an order that then goes on. The buyer is not told when somebody else ends their order short, as they are not of a cancel | (b) The buyer alone: each requester would ask the store. (c) The storekeeper's colleagues too: they see the same list | A template and an audience each |
| P5Q-5 | What happens when a delivery is late? | (a) It is marked late on the lists of the buyer and of the keeper, and each is told once, on the morning after the delivery date | (b) Every morning until it comes: the reader stops reading. (c) The mark alone: nobody would look | A setting, or one line in the task |
| P5Q-6 | What is the receipt called, and who signs the three papers of the stores? OD-67 asks for the company's word, and none was given | (a) «إذن استلام». It carries the store's named keeper, whoever posted it by name, and a blank line for whoever delivered the goods. The supplier return carries the named keeper, whoever posted it, and a blank line for the supplier's representative; the adjustment, the named keeper and whoever submitted it. Quantities only, no price | (b) «إذن إضافة», the other word OD-67 names: used if the company's own form says so. (c) A line for procurement: they were not at the gate | A word, or a line of the paper; papers already printed stay as they are |
| P5Q-7 | Who approves an adjustment? OD-52 A sends write-offs to the company's level and is silent on the other two kinds | (a) One approval at the company's level, for all three kinds, set on the approvals page like any chain. The affairs manager's role may give it | (b) A step in the branch first, for what adds stock: the person who gains from a wrong figure is in the branch. (c) By value: stock has none (OD-37 A) | A chain is edited on its page; one chain per kind is a type and a key each |
| P5Q-8 | Who is the second person that posts an opening balance? OD-63 A asks for two, and design §6.5 gives the key to one role | (a) The master-data administrator writes and the affairs manager posts, or the other way round; whoever wrote it never posts it | (b) Two master-data administrators: the company may have one. (c) The store's keeper posts: they are the one whose count is being checked | One line in a role |
| P5Q-9 | When does a store start? P5 records what comes in, and nothing hands goods out in ECMS before P6 | (a) At P5, the order OD-63 gives: what comes in is on record from the first day, and orders close. **The limit:** until P6 a balance says what came in, not what is left on the shelf, and the stock page says so. **The cost:** before P6 starts, what was handed out on paper since the opening is taken off by approved adjustments of at most 100 lines each, «صُرف على الورق», typed from the paper slips as they come or from a second count (§14) | (b) Receive from P5, and open the stores just before P6: one count in place of two, but until then a balance leaves out all that a store held before P5, and each item received meanwhile takes its old stock by an approved adjustment, `lateOpening`, and not by an opening. (c) Wait for P6: P4's orders stay open another phase | A date of the go-live; no code |

**Told beside them, not asked:** the readings of §1.2, with the four that depart, and that one keeper alone can lower a
store's stock by a return (OD-21); the people needed at one time, two holders of the opening's key at the company's
level and a keeper who approved none of the orders they receive; the roles that widen at a deploy (§3); and that no
store starts before the whole phase is deployed, which P5.12 holds in code (§3, §15).

## 3. Delivery plan: pull requests

Two documentation pull requests, then thirty of code: eighteen API slices and twelve web slices (OD-81 A; nineteen and
six until 2026-12-25, when P5.W1 was split in three, twenty-one until 2026-12-26, when P5.6 was split in two, twenty-two
until 2026-12-27, when P5.W3, P5.W4, P5.7, P5.8 and P5.11 were, and twenty-seven until 2026-12-28, when P5.10 was and
P5.W6 was split in three, as the order below says). The two rows of P5.W5 are one pull request (added 2026-12-27,
P5.W5), and so is the one row of P5.9, built in two parts (added 2026-12-28, P5.9). Two more, which mend what the module
had before, came of the phase's reviews and are not counted here: its older editors (#1056) and its registers (#1065;
added 2026-12-28). An API slice comes before the screens that use it, and carries its contracts and tests.

| Pull request | Content | Depends on | Size (lines of code) |
|---|---|---|---|
| **Docs 1** | This document, design §16.12's row for the start, design §22's entry | — | — |
| **Docs 2** the ledger's ADR | ADR-050, "Stock is a movement ledger owned by Warehouses", which extends ADR-024; accepted before the first code (design §18.3.2 criterion 9) | Docs 1 | — |
| **P5.1** the ledger | Movements and balances, the posting function and its guards, the lint rule that keeps its door, the first movement's mark on the item, the counter's `ensure`, the shared lifecycle of a posted document. No route | Docs 2 | ~1,200 |
| **P5.2** stock reads | `administrationStock.view`, its page and roles; `/stock-balances` with its levels and what is on order, with the orders' index for it; `/stock-movements`; the topic `stock` and the one function that signals it; "holds stock" for a store that retires; the unit's word and the kind's lock | P5.1 | ~1,200 |
| **P5.3a** adjustment drafts | Contracts, model, keys, page, roles, register, record, evidence; the stores a writer may choose; the item list filtered to stocked items | P5.2 | ~1,500 |
| **P5.3b** adjustments decided | Submission, decisions, return, cancel, the posting on the last approval, the signed copy | P5.3a | ~1,300 |
| **P5.4** opening balances | The draft and its evidence, the posting by a second person, the cancel of a draft; `administrationStock.openBalance`, in no ready-made role yet | P5.3b | ~1,100 |
| **P5.5** what a receipt does to an order | The writers of a received quantity, the short-close, the condition on the cancel and the remainder, the reopening, a request's close, both `.closed` events and the stamps. No receipt exists: the tests write what it would | P5.2 | ~1,300 |
| **P5.6a** receipt drafts | Keys, page, roles, but for `administrationGoodsReceipt.create`; create, edit, cancel, register, record, attachments; the answer to "is there a receipt on this order?" | P5.2, P5.3a, P5.5 | ~2,200 |
| **P5.6b** what is due | The lines due at a store, and the signal that an order's acts send to each store its goods go to | P5.6a | ~500 |
| **P5.7a** return drafts | Keys, page, roles; create, edit, cancel, register, record, attachments, on a posted receipt; what is left to return of one, and what its record says of its returns. No posted receipt exists: the tests write theirs | P5.3b, P5.6 | ~2,200 |
| **P5.7b** a return posted | The posting, the entry error's too, the reopening it causes, the event | P5.7a | ~1,700 |
| **P5.8a** a receipt posted | The posting, pair A2, the prices of a posted receipt, the event, the races | P5.7 | ~600 |
| **P5.8b** the receipts of an order | What an order's page reads of its receipts and of what went back of them; every posted return told to its order; on a draft receipt, whether a store keeps each item | P5.8a | ~200 |
| **P5.9** papers | The data of the three papers, the receipt's counter and its audit row, the signed copies of receipts and returns | P5.3b, P5.8 | ~890 |
| **P5.10a** the files | The files of the balances, the movements and the receipts, each from its list's own route; what was received of a line, in the orders' file | P5.3b, P5.4, P5.8 | ~1,050 |
| **P5.10b** cards and the report | The reports router: the two cards, each with its file, and the integrity report | P5.10a | ~2,500 |
| **P5.11a** what an adjustment tells | Its seven templates and their audiences, its daily task, adjustments on senior management's page with their figure | P5.3b | ~600 |
| **P5.11b** what a delivery tells | The other six templates, the late deliveries' task, not armed yet, the script that measures contention (§12.4) | P5.7, P5.8 | ~750 |
| **P5.W1a** the stock | The stock list, the movements, the item's stock on its page, the refusal of a locked kind beside its box | P5.3b | ~1,400 |
| **P5.W1b** adjustments decided | Their register, their record with its evidence, the four acts, their page of waiting decisions | P5.W1a | ~3,200, ~600 of them moved |
| **P5.W1c** adjustments written | Their editor, the stores a writer may choose, the item box that offers stocked items alone | P5.W1b | ~1,550 |
| **P5.W2** openings | Register, editor, record, posting | P5.4, P5.W1c | ~1,300 |
| **P5.W3a** receipts on screen | The lines due, the register, the record, its attachments, a draft's cancel. No post button | P5.6, P5.W1c | ~2,150 |
| **P5.W3b** receipts written | Their editor, opened from the lines due and from a draft's record | P5.W3a | ~1,700 |
| **P5.W4a** returns on screen | The supplier returns' register and record, their files, their posting and their cancel; a movement's link to one; a posted receipt's prices, what went back of it and its returns | P5.8, P5.W3, P5.W5 | ~2,170 |
| **P5.W4b** posting, and returns written | The return's form, the entry error included, and the way to it from a receipt; the button that posts a receipt | P5.W4a | ~2,120 |
| **P5.W5a** what has arrived | An order's supply and lateness, its received quantities, how it closed, its receipts with their returns; the request's side; why a closed order's signed copy stays. One pull request with P5.W5b | P5.8, P5.W3 | ~520 |
| **P5.W5b** how an order ends | The short-close; the words of the two cancels once goods came; the requests that have closed already. One pull request with P5.W5a | P5.W5a | ~510 |
| **P5.W6a1** the papers | The three papers, a draft's preview and the numbered copies | P5.9, P5.W4 | ~1,080 |
| **P5.W6a2** their copies, and the files | The signed copies of a receipt, a return and an adjustment; the export of the balances, the movements and the receipts; an empty file said at its box | P5.9, P5.10a, P5.W6a1 | ~760 |
| **P5.W6b** cards and integrity | The two cards with their print and their files, the integrity report, the ways to each | P5.10b, P5.W6a2 | ~2,640 |
| **P5.12** the start | The two keys that start a store, `administrationStock.openBalance` and `administrationGoodsReceipt.create`, join the ready-made roles (§9.1); the late deliveries' task is armed (§11.2). Merged on the owner's word, once §15's list is done as far as step 5 | every other slice | ~80 |

**Order of merging:** Docs 1, Docs 2, P5.1, P5.2, P5.3a, P5.3b, P5.W1a, P5.W1b, P5.W1c, P5.4, P5.W2, P5.5, P5.6a, P5.6b,
P5.W3a, P5.W3b, P5.7a, P5.7b, P5.8a, P5.8b, P5.W5, P5.W4a, P5.W4b, P5.9, P5.10a, P5.10b, P5.W6a1, P5.W6a2, P5.W6b,
P5.11b, P5.12. P5.5 needs P5.2 alone, for `PO_RECEIVABLE` and P5.1's line counters, and may move up behind it. P5.11a
needs P5.3b alone, and merges as soon as it is ready.

- **The ways out come before the way in.** What is posted cannot be edited, so what corrects it exists first:
  adjustments before the first opening, supplier returns before the first receipt posted. P5.5 comes before any receipt,
  for one posted on an order that can still be cancelled would leave goods with no order. On the screens P5.W5 comes
  before P5.W4: until it is merged an order's page has no short-close and miscounts what is left.
- **P5.W1 is three pull requests** (split 2026-12-25; "P5.W1" alone means the three). Counted from what they hold, they
  come to about twice the 2,800 lines this plan gave the one, more than a review can hold. The stock goes first, for it
  only reads. The adjustments' acts go before their editor: with the editor first, a user could begin a draft that no
  screen submits or decides. P5.W1b and P5.W1c merge one right after the other, for between them no screen begins an
  adjustment. *Rejected:* the register, the record and the editor together, and the decisions after them.
- **P5.6 is two pull requests** (split 2026-12-26; "P5.6" alone means the two). The first slice of a new document came
  to 2.6 times its estimate (P5-R15), and P5.4 to 5,500 lines with its tests. The draft goes first, with its answer to
  the orders. What is due at a store reads nothing of a receipt but its drafts and is asked by no act, so it comes
  after, with the signal that refreshes it.
- **P5.W3 is two pull requests** (split 2026-12-27; "P5.W3" alone means the two). The screens of the openings, P5.W2,
  came to about three times their estimate, and their tests to more lines still. The lists and the record go first, and
  the editor merges right after them: between the two no screen begins a receipt or edits one, and a draft written
  through the API is read there and cancelled. The two came to about 3,850 lines of code, against the 1,400 of the one
  (added 2026-12-27, P5.W3b).
- **P5.7 is two pull requests** (split 2026-12-27; "P5.7" alone means the two), for the same reason. The draft goes
  first, with what is read of a posted receipt. Between the two nobody can begin a return that nobody can post: no
  receipt is posted before P5.8a, and P5.7b merges before it.
- **P5.8 is two pull requests** (split 2026-12-27; "P5.8" alone means the two). The posting goes first: about 600 lines
  of code, and over 4,000 of tests. The prices of a posted receipt go with it, or the first receipt posted would name
  none to whoever may see them. The receipts of an order read what it writes, and nothing reads them before P5.W5.
- **P5.W5 was built in two parts and merged as one pull request** (2026-12-27; "P5.W5" alone means the two). What has
  arrived of an order was built first: it only reads, and the rows of the short-close say «المتبقي توريده» as its lines
  do. The two merge before P5.W4, whose receipt's record draws its returns with a piece of the first. The first came to
  about 520 lines of code and words and 1,020 of specs, the second to about 510 and 980, and what their review mended to
  80 and 115, against the 1,100 of code that this plan gave the two (added 2026-12-27, P5.W5).
- **P5.W4 is two pull requests** (split 2026-12-27; "P5.W4" alone means the two). The returns are read, posted and
  cancelled first, and written after, with the button that posts a receipt last of all: the way out comes before the way
  in here too. Between the two nobody starts anything on screen, for no receipt is posted there. The first came to about
  2,170 lines of code and words and 3,270 of specs, against the 1,800 of code that this plan gave the two (added
  2026-12-27, P5.W4a). The second came to about 2,120 and 3,520 (added 2026-12-27, P5.W4b).
- **P5.9 was built in two parts and goes as one pull request** (2026-12-28). The papers were built first, then the
  signed copies of receipts and returns. The two change the same routes, lifecycles and guards and are tried over the
  same worlds, and no page reads either before P5.W6. They came to about 890 lines of code and 3,790 of specs, against
  the 650 of code that this plan gave them (added 2026-12-28, P5.9).
- **P5.10 is two pull requests** (split 2026-12-28; "P5.10" alone means the two). Built, it came to about three times
  the 1,200 lines of code that this plan gave the one. The files of the three lists go first, for they read what the
  lists read, and the orders' file gains its column with them. The first came to about 1,050 lines of code and 2,990 of
  specs (added 2026-12-28, P5.10a), the second to about 2,560 and 6,300. The second is not split again: the cards and
  the report share a router, the module's pins and the files of the same features (added 2026-12-28, P5.10b).
- **P5.W6 is three pull requests** (split 2026-12-28; "P5.W6" alone means the three, and "P5.W6a" the first two). The
  papers go first, for goods are received with a paper to sign. The signed copies merge right after them, since a paper
  that nobody can file is half the work. They bring the files of the three lists, and all of it with the papers was more
  than a review can hold. The cards and the integrity report, three pages of their own, are last. The first came to
  about 1,080 lines of code and words and 1,430 of specs, against the 1,750 of code that this plan gave the three (added
  2026-12-28, P5.W6a1). The second came to about 760 and 1,810 (added 2026-12-28, P5.W6a2). The last came to about 2,640
  and 3,770 (added 2026-12-28, P5.W6b).
- **P5.11 is two pull requests** (split 2026-12-27; "P5.11" alone means the two). What an adjustment tells needs nothing
  of a receipt, so it came ahead of its place: until then its approvers saw it on the awaiting page alone, and whoever
  wrote it was never told what became of it (§1.5 C21). What a delivery tells keeps the place P5.11 had, after the acts
  that send it, and came to about 750 lines of code and 2,630 of specs (added 2026-12-28, P5.11b).
- **A merge to `main` is deployed.** So no slice may leave an act that a user can start and nobody can finish. And the
  module's ready-made roles are written back to the code's list at each boot (`administration-roles.ts:1-4`), so every
  slice that ships a key gives it at that deploy to whoever already holds the role: first P5.2, then P5.3a, P5.3b, P5.6,
  P5.7, P5.9, P5.10 and P5.12. **The list of those holders is read before P5.2 merges.** What may not be taken back
  while a receipt is posted is §15's.
- **The code keeps the stores closed until the end.** An item that moved before its opening can never take one (§4.4),
  so an opening or a receipt posted early does harm that nothing undoes. The keys to post them are therefore declared
  with their routes, in P5.4 and P5.6, and join the ready-made roles in P5.12 alone. Until then only `super-admin`,
  which holds every key, and a role made by hand can start a store; nothing here asks for such a role, since the
  rehearsal that did is left out (§15 step 2; corrected 2026-12-28). Until §15 step 4 no other key can: a return needs a
  posted receipt, and an adjustment a chain. From there the order, opening first, is kept by the storekeeper's role,
  which nobody holds in a branch before its openings are posted (§15 steps 4 and 7). *Rejected:* a rule in words alone,
  which every merge would break by giving the keys out.
- **P5.W3's draft is the one exception** to "nobody can finish". Until P5.W4b is merged it can be edited and cancelled
  but not posted, and while it stands it refuses the buyer's cancel of that order. No ready-made role can write one
  before P5.12. Since P5.W4b a draft is posted on screen, and nothing is left of the exception (added 2026-12-27).
- **Attachments travel with the draft, not with the papers.** Files are added only while a document is a draft (design
  §11.4; OD-76 (i)), so the slice that builds the draft builds them.
- **The sizes are the code's alone,** written with P4's outcome in hand: its slices came to about two thirds more than
  their planned lines. Every slice but P5.12 is over CONTRIBUTING's 500 changed lines (`CONTRIBUTING.md:62`), P5.8b by
  its tests alone; each pull request states its size and names the files that hold it together (design §18.4).
- Every pull request states its CI minutes, its table of moved pins (§12.3) and its rollback note (§15), and adds its
  CHANGELOG bullet and its "built" entry to design §22, which names the files §13 missed or listed in vain.

**What comes together in one slice** (design §18.4): a topic with its web invalidation row; a notice with its template,
the seed's coverage and its route; a navigation row with its counts, and a new icon with the icon registry; an error
code with its words and `errors.spec.ts`; a paper with the print-window and Latin-figures censuses; a server file with
the `stream-rows` and `list-exports-branch` lists; a stored name and an employee's id with HR's census and the workforce
reset's list (§6.13); the ledger with its rule in `eslint.config.js`. P5 adds no audit verb, so no merge has to be
deployed ahead of its writer.

## 4. API endpoints

All paths are under `/api/v1/administration`. Literal segments are declared before `/:id`.

### 4.1 Routes

In the tables, `.view`, `.create` and the like are keys of the resource the table names. **Where a key is checked:** the
route asks for the key; the document is then loaded through that key's scope on the store's branch (404), and a write's
key must reach that branch (403). A row says where it differs. §9.3 has the whole table of reaches.

**Stock** (`administrationStock`)

| Method and path | Key and where it is checked | Body or query | Answer | Slice |
|---|---|---|---|---|
| `GET /stock-balances` | `.view` | `warehouseId` (comma list, 50 at most), `itemId`, `categoryId` (with its subcategories), `level` (`low` or `out`), `search` (the item's code or name), `page`, `pageSize` | one row an item and store that ever moved, by the item's code and then the store's: on hand, the item's minimum, whether it is at or under it, the last movement; with `level`, also what is on order (§7.14) | P5.2 |
| `GET /stock-movements` | `.view` | `warehouseId`, `itemId`, `kinds` (comma list), `search` (the start of a document's number), `from` and `to` (Cairo days, both included, required, 366 at most), `page`, `pageSize` | newest first; `totals` by kind when `itemId` names one item, else null: quantities of two units do not add up | P5.2 |
| `GET /reports/item-card` | `.view` | `itemId`, `warehouseId?`, `from?`, `to?`, `page`, `pageSize`; without a store the range is required, 366 days at most; with one, either end may be left out, and no length is refused (made exact 2026-12-28) | the opening, the movements each with its other side (§6.12) and the balance after it, the closing (design §14.6); §7.13 | P5.10b |
| `GET /reports/warehouse-card` | `.view` | `warehouseId`, `from`, `to` (366 days at most), `categoryId?`, `page`, `pageSize` | one row an item, by its code: opening, in and out by kind, closing | P5.10b |
| `GET /reports/stock-integrity` | `.view` held at organization scope, else 403 | `warehouseId?`; without it, every store | what was compared, when, and one row a difference (§7.15) | P5.10b |
| the files of the balances and of the movements; of the two cards (§8.3) | `.export` | the screen's filters | `text/csv` | P5.10a; P5.10b |

**Opening balances**

| Method and path | Key and where it is checked | Body or query | Answer | Slice |
|---|---|---|---|---|
| `GET /opening-balances` | `administrationStock.view` | `status` (comma list), `warehouseId`, `from`, `to` (days of posting), `search` (the start of the number), `page`, `pageSize`; newest first | register rows | P5.4 |
| `GET /opening-balances/:id` | `administrationStock.view` | — | the record | P5.4 |
| `POST /opening-balances` | `administrationStock.openBalance` **held at organization scope** (`shared/org-authority.ts:28-33`), else 403; the top bar, 400 | `{ warehouseId, asOfDate, notes?, lines: [{ itemId, unitId, qty, unitCost?, notes? }] }` | the record | P5.4 |
| `PATCH /opening-balances/:id` | the same | `{ version, … }`, the same fields but `warehouseId` | the record | P5.4 |
| `POST /opening-balances/:id/post`, `…/cancel` | the same | `{ version }` | the record | P5.4 |
| `POST /opening-balances/:id/attachments`, `DELETE`, `GET …/:attachmentId` | the same to write; `administrationStock.view` to read | multipart with `label` and `version`; `?version=`; — | the record; the record; the bytes | P5.4 |

**Goods receipts** (`administrationGoodsReceipt`)

| Method and path | Key and where it is checked | Body or query | Answer | Slice |
|---|---|---|---|---|
| `GET /goods-receipts` | `.view` | `status` (comma list), `warehouseId`, `supplierId`, `purchaseOrderId`, `itemId`, `from`, `to` (days of posting), `search` (the start of the receipt's or the order's number, or of the supplier's note number), `page`, `pageSize`; newest first | register rows | P5.6a |
| `GET /goods-receipts/receivable` | `.create`, on each line's delivery branch (design §7.10), of the branches it reaches whole, as the create asks (added 2026-12-27): a key over a department is shown none | `warehouseId`, `supplierId`, `purchaseOrderId`, `search` (the start of the order's number, or any part of an item's code or name; made exact 2026-12-27), `page`, `pageSize`; the earliest delivery date first, an order without one last, then by the order's number and the store's code | one group an issued order and store with something to come, and `totalItems` counts the groups: its lines, the drafts open for it, whether it is late, `mayPost` (false for whoever approved the order). No price | P5.6b |
| `GET /goods-receipts/returnable-lines` | `.view`, or `administrationSupplierReturn.create`, each under its own scope (design §7.1's document pickers); a receipt neither finds is a 404 | `goodsReceiptId` | what a return of that posted receipt starts from: its lines with something left to return, and how much, or an empty list when nothing is left; and what becomes of the quantity, for goods sent back and for a correction apart (§7.9): to come again, to come again on the order reopened, back to the requests, or no change to the order. No price. A receipt that is not posted is a 422, `goodsReceiptId` · `notPosted` (§4.4; both added 2026-12-27, P5.7a) | P5.7a |
| `GET /goods-receipts/of-order/:id` | `administrationPurchaseOrder.view` or `.approve`: the order is loaded through its own scoped reader (404), then its receipts whatever their branch | — | each posted or draft receipt's number, status, store, writer and day; `opens`, whether the reader's `.view` reaches it; its returns, as on its record (§6.12), each an entry error or goods sent back, with its reasons. No price. `:id` is the order's; the answer is one plain list, the first begun first, with no page, empty where nothing stands on the order, and a cancelled receipt is not in it (made exact 2026-12-27, P5.8b) | P5.8b |
| `GET /goods-receipts/:id` | `.view` | — | the record | P5.6a |
| `POST /goods-receipts` | `.create`, as §4.2 says | `{ purchaseOrderId, warehouseId, deliveryNoteNo?, notes?, lines: [{ poLineId, deliveredQty, acceptedQty, reasonCode?, reason?, notes? }] }` | the record | P5.6a |
| `PATCH /goods-receipts/:id` | `.create` | `{ version, … }`, the same fields but `purchaseOrderId` and `warehouseId` | the record | P5.6a |
| `POST /goods-receipts/:id/cancel` | `.create` | `{ version }` | the record | P5.6a |
| `POST /goods-receipts/:id/post` | `.create` | `{ version }` | the record | P5.8a |
| `POST /goods-receipts/:id/print` | `.print`, which must reach the branch for a draft's preview too (added 2026-12-28, P5.9) | `{}` | the paper | P5.9 |
| `POST`, `DELETE`, `GET /goods-receipts/:id/signed-copy` | `.create` to write; `.view` to read | multipart with `version`; `?version=`; — | the record; the record; the bytes | P5.9 |
| `POST /goods-receipts/:id/attachments`, `DELETE`, `GET …/:attachmentId` | the same | as an opening's | as an opening's | P5.6a |
| `GET /goods-receipts/export` | `.export` | the register's filters | `text/csv` (§8.3) | P5.10a |

**Supplier returns** (`administrationSupplierReturn`)

| Method and path | Key and where it is checked | Body or query | Answer | Slice |
|---|---|---|---|---|
| `GET /supplier-returns` | `.view` | `status` (comma list), `warehouseId`, `supplierId`, `goodsReceiptId`, `from`, `to` (days of posting), `search` (the start of the return's or the receipt's number), `page`, `pageSize`; newest first | register rows | P5.7a |
| `GET /supplier-returns/:id` | `.view` | — | the record | P5.7a |
| `POST /supplier-returns` | `.create`, on the receipt's branch | `{ goodsReceiptId, notes?, lines: [{ grnLineId, qty, reasonCode, reason?, notes? }] }` | the record | P5.7a |
| `PATCH /supplier-returns/:id` | `.create` | `{ version, … }`, the same fields but `goodsReceiptId` | the record | P5.7a |
| `POST /supplier-returns/:id/post`, `…/cancel` | `.create` | `{ version }` | the record | P5.7b; the cancel P5.7a |
| `…/:id/attachments` | as a receipt's | as a receipt's | as a receipt's | P5.7a |
| `POST /supplier-returns/:id/print` | `.view`, wherever it finds the return: a form writes nothing (added 2026-12-28, P5.9) | `{}` | the paper, uncounted | P5.9 |
| `…/:id/signed-copy` | as a receipt's | as a receipt's | as a receipt's | P5.9 |

**Stock adjustments** (`administrationStockAdjustment`)

| Method and path | Key and where it is checked | Body or query | Answer | Slice |
|---|---|---|---|---|
| `GET /stock-adjustments` | `.view` | `status` (comma list), `warehouseId`, `from`, `to` (days of creation), `search` (the start of the number), `page`, `pageSize`; newest first | register rows | P5.3a |
| `GET /stock-adjustments/awaiting-decision` | `.approve` | `page`, `pageSize`; the oldest submission first | what awaits a decision within that key's reach | P5.3b |
| `GET /stock-adjustments/:id` | `.view`; from P5.3b `.view` or `.approve`, each under its own scope | — | the record | P5.3a |
| `POST /stock-adjustments` | `.create`, as §4.2 says | `{ warehouseId, notes?, lines: [{ itemId, kind, qty, reasonCode, reason?, notes? }] }` | the record | P5.3a |
| `PATCH /stock-adjustments/:id` | `.create` | `{ version, … }`, the same fields but `warehouseId`; a line may carry its `lineId`, and carries `unitId`, the unit its quantity was written in, as a create's does (§4.4; added 2026-12-26) | the record | P5.3a, P5.3b |
| `POST /stock-adjustments/:id/submit` | `.create` | `{ version }` | the record | P5.3b |
| `POST /stock-adjustments/:id/decide` | `.approve` or `approval.override`: loaded under either's scope, never asked whether it writes to the branch (§4.2) | `{ version, decision, comment? }` | the record | P5.3b |
| `POST /stock-adjustments/:id/return` | the same | `{ version, reason }` | the record | P5.3b |
| `POST /stock-adjustments/:id/cancel` | `.create` | `{ version, reason? }` | the record | P5.3a a draft; P5.3b the rest |
| `…/:id/attachments` | as a receipt's; read under the record's own read | as a receipt's | as a receipt's | P5.3a |
| `…/:id/signed-copy` | the same | as a receipt's | as a receipt's | P5.3b |
| `POST /stock-adjustments/:id/print` | `.view` alone, as a return's; whoever opens the record by `.approve` prints nothing (added 2026-12-28, P5.9) | `{}` | the paper, uncounted | P5.9 |

**Changed or added beside them**

| Method and path | Key and where it is checked | Body or query | Answer | Slice |
|---|---|---|---|---|
| `GET /items` | gains `administrationStockAdjustment.create` and `administrationStock.openBalance` (`catalog/items/item.routes.ts:30`) | gains `stockTracked`; `true` is asked as `{ $ne: false }`, since an item written before P2.1 has no such field and is a stock item (`catalog/items/item.model.ts:38-44`), and a test holds it on such a row | as built | P5.3a; P5.4 |
| `GET /warehouses/writable` | the create key of the document `for` names | `for` (`stockAdjustment`; from P5.4 `openingBalance`) | the active stores whose branch that key writes to and the top bar includes, unpaged, as `/warehouses/branch-options` is (`warehouses/warehouses/warehouse.routes.ts:40-46`); 403 to whoever holds the other document's key alone, and none to whoever holds `administrationStock.openBalance` below organization scope (added 2026-12-25, P5.4) | P5.3a; P5.4 |
| `POST /purchase-orders/:id/close` | `administrationPurchaseOrder.close`, on the order's branch | `{ version, reason }` | the order | P5.5 |
| `POST /purchase-orders/:id/cancel`, `…/cancel-remainder` | as built | as built | as built; refused as §4.4 says | P5.5 |
| `GET /purchase-orders`, `…/export` | as built | gain `receiptStatus` (comma list; design §14.5) | as built | P5.5 |
| `POST /purchase-requests/:id/cancel-remainder` | as built | as built | the request, which may now be `closed` | P5.5 |

- **What the client never sends:** a branch, a unit of its own choosing (an adjustment's or an opening's line says
  which unit its quantity was shown in: §4.4; added 2026-12-26, P5.3b), an item of a receipt or a return, a supplier, a
  price, a currency, a refused quantity (delivered less accepted), or whether a line moves stock.
- An opening's `unitCost` is in pounds with at most two decimals and is stored in piasters, in the module's one currency
  (`ADMINISTRATION_QUOTATION_CURRENCY`). It is before tax (§1.2, OD-29 B), and `null` or left out when nobody knows it.
- An edit is partial, as every document's of the module: a field left out is kept, `null` clears one that may be empty,
  `lines` replaces the whole list. Two people's edits merge by the line's own key: `poLineId` on a receipt, `grnLineId`
  on a return, `itemId` on an opening. An adjustment may name an item twice, so its lines carry `lineId`, as an order's
  do. What a document starts from never changes (§1.3 item 3).
- A document may be saved with no line, and is judged complete when it is posted or submitted.
- No route deletes a document or a movement. A `DELETE` takes off a file's link.
- A store out of the reader's reach finds nothing in a list's filter; on a card it is a 404, as an item is that is not
  there, and in the integrity report a store that does not exist (added 2026-12-28, P5.10b).

### 4.2 What each write checks, in order

The order is P4's plan §4.2. What P5 adds to its nine steps:

1. The route's key, then the body's schema (400). An opening's key is asked here at organization scope (403).
2. The document, loaded through `scopeSelector(ctx, <the route's key>)`, a miss 404; the key must then reach its branch,
   else 403. **A decision and a return of an adjustment load as an order's do**
   (`procurement/purchase-orders/purchase-order.service.ts:953-968`): under `.approve`'s scope, then the override's, and
   never by `keyReachesBranch`. A create has no document yet: the first table below takes the place of steps 2 to 4.
3. The status: 422 `ADMINISTRATION_INVALID_TRANSITION`, `status` · the current one; a decision and a return 422
   `ADMINISTRATION_APPROVAL_NOT_PENDING`; a print as §4.4 says.
4. The version: 409 `STALE_DOCUMENT`.
5. The pairs (§7.12), 403; then, where the act needs one, the reason (422 `ADMINISTRATION_REASON_REQUIRED`).
6. The act's rules (§4.4), every failed one of a code at once.
7. Outside the transaction, what the write needs made ready (§7.7); the test hook; then the write. One that matches
   nothing reads again what it judged and answers in the order of steps 3, 4 and 6; but a remainder's cancel names the
   rule that now fails before the version, as built (`procurement/purchase-orders/purchase-order.service.ts:1021-1030`,
   `procurement/purchase-requests/purchase-request.service.ts:1006-1015`).
8. After the commit, in this order: the audit rows, the signals, the notices (best effort), the events (§10, §11).
9. The answer: the document as its read key reads it, or 204 when the caller holds none within reach.

**Any holder of the document's write key within reach** edits, posts, submits, cancels, or files on a draft that another
person wrote (OD-10 A), but for the pairs.

| Created | What it starts from | Then |
|---|---|---|
| receipt | the order, read by its id through the order feature's reader for receivers, whatever its status: 404 unless one of its lines goes to a branch that `.create` reaches | the store: one of the order's lines must go to it (422), `.create` must reach its branch (403), the top bar must include it (400 `OUT_OF_REACH`, as an RFQ's create asks, `procurement/rfqs/rfq.service.ts:238-244`); the order receives (422); the lines |
| return | the receipt, under `administrationSupplierReturn.create`'s scope: 404, then 403 | the receipt is `posted` (422); the lines |
| opening | the store: 404 when unknown, 400 for the top bar, 422 when retired | the lines, with every item that has already moved there named at once |
| adjustment | the store: 404 when unknown, 403 unless `.create` reaches its branch, 400 for the top bar, 422 when retired | the lines |

| Write | The document is | Class | Beyond the common order |
|---|---|---|---|
| edit | `draft` | V | the lines as sent, judged as at the create; whoever edits an opening joins `preparedByUserIds` |
| cancel of a draft; a file of the list | `draft` | V | an adjustment that carries a number needs a reason |
| post a receipt, a return, an opening | `draft` | T | the pair A2 or OB1; the rules again, on the draft as stored and on what it cites as it stands; §7.7 |
| submit an adjustment | `draft` | T | the draft is complete, a write-off with a file; the Unit, from the store as it now stands, which the submission writes on the document (§7.3); a chain whose first rung somebody other than the creator and the submitter may decide; the number, at the first submission alone. Too little on hand is told on the record and not refused here |
| decide an adjustment | `pendingApproval` | A; A + T for the decision that posts | pairs A1 and B1; the engine, asked once and before any transaction, as an order's (`purchase-order.service.ts:655-696`); a rejection needs its comment; the last approval posts (§7.3) |
| return an adjustment | `pendingApproval` | A | pair A1 and a reason. The round is archived and the pinned approval chain is cleared; the number is kept |
| cancel a submitted adjustment | `pendingApproval` | C | a reason |
| signed copy | §4.3's table | C | — |
| short-close an order; cancel one that is issued | `issued` | T | the registry of receipts, asked inside the transaction (§7.10) |
| an order's remainder cancel | `approved`, `issued` | T | as built, but for the test of §1.5 C2 |
| a request's own remainder cancel | the request is `approved` | T (C in P4) | as built up to the rules (`procurement/purchase-requests/purchase-request.service.ts:951-968`), then §7.11 |

**Two acts at once.** An act answers by its own document's version, as step 7 says. A posting holds no version of the
order, the receipt or the balance it writes: the later of two is judged again on them as they then stand, and refused in
the words of the rule that no longer holds. One that runs out of retries answers 5xx (§1.3 item 7). §12.2 has the races.

### 4.3 Files

| Entity type of files | Read | Write | List: category; changed while | Signed copy: filed and withdrawn while |
|---|---|---|---|---|
| `goodsReceipt` | `administrationGoodsReceipt.view` | `.create`, reaching the branch | `administration-delivery-documents`: the delivery note, the packing list, photographs of refused goods; `draft` | `posted` |
| `supplierReturn` | `administrationSupplierReturn.view` | `.create`, the same | `administration-evidence`; `draft` | `posted` |
| `stockAdjustment` | `administrationStockAdjustment.view` or `.approve` | `.create`, the same | `administration-evidence`; `draft` | `pendingApproval`, `posted` |
| `openingBalance` | `administrationStock.view` | `administrationStock.openBalance` at organization scope | `administration-evidence`: the counted sheet; `draft` | none: it has no paper |

- **Two new categories,** PDF and images, 10 MB, kept for ever (design §11.2; OD-76 (i), OD-77 A): made by P5.3a
  (`administration-evidence`) and P5.6. Signed copies go to `administration-signed-papers`, as an order's do.
- **A list is as a request's:** 20 files at most, one an upload with its label, linked at the document's version. Taking
  one off removes its link alone, and the file stays in Files. The flow serves one feature today
  (`procurement/purchase-requests/purchase-request-files.ts:251-458`); P5.3a moves it to `shared/`, over a host as
  `SignedPapers` has one: each document gives how it is loaded and judged for a write, who may read it, its editable
  set, the wait for its collection, its two link writes, its category, the upload and the listing with its literal
  entity pair, its audit rows and its refusals. Whoever attaches a file to an opening does not become one of its
  writers: OB1 keeps apart whoever typed the figures.
- **A signed copy is as an order's,** by the shared `SignedPapers` (`shared/signed-papers.ts:103-195`): a later one is a
  new version. One of an adjustment filed before its latest submission shows what the approvers no longer decide on, so
  the record marks it, derived when it is read, as design §11.4 does for a recount.
- **A receipt's copy and a return's** (added 2026-12-28, P5.9) are held back neither by the end of the order nor from
  whoever approved it: pair A2 is the posting's alone. A copy raises the version of its document, and a posted return
  raises its receipt's: a copy of the receipt that was on its way then answers 409 and is filed again. The file of a
  first copy is deleted, and that of a later one stays in Files as history.
- **Files' own delete is asked apart** (`understandsDelete`, §1.5 C24), and names the file it is about
  (`apps/api/src/platform/files/file-authorizers.ts:51-61`). The authorizer of each of the four answers yes to the write
  key while the document is a draft, and afterwards for a file that the document no longer links, never for one it
  links. A signed copy is the exception in a draft: an adjustment returned for amendment may still link the one filed
  before, and while it is a draft that file is refused a delete and every write. **A write,** which Files also asks for
  a replacement, an archive, a restore and a purge, is answered yes while the document is a draft, and afterwards, while
  the document takes a signed copy, for an upload and for a file that is not on its list. So a posted receipt's delivery
  note and a write-off's evidence cannot be deleted, replaced or archived behind its back, and a signed copy just
  withdrawn, unlinked first (`shared/signed-papers.ts:146-148`), leaves Files too. An upload that Files' own route puts
  on such a document is linked to nothing. And a signed copy still linked, which Files deletes for nobody, may be
  archived or purged by whoever holds Files' own key for that beside the document's `.create`: the record then names it
  with no state of its scan, it opens no more, and the next copy is a file of its own. So it is of an order's and an
  adjustment's too (added 2026-12-28, P5.9).

### 4.4 Refusals and available actions

**New error codes.** Each lands with the slice that first raises it, with its words in both languages
(`apps/web/src/shared/lib/errors.ts:228-267, :483-510`) and its row in `errors.spec.ts`.

| Code | Status | When | `field` · `code` | Slice |
|---|---|---|---|---|
| `ADMINISTRATION_INSUFFICIENT_STOCK` | 422 | a leg takes more than is on hand | `lines.<i>.qty` · `insufficientStock`, `message` what is on hand | P5.1 |
| `ADMINISTRATION_OPENING_BALANCE_NOT_FIRST` | 422 | an opening on an item that has already moved in that store | `lines.<i>.itemId` · `alreadyMoved` | P5.1 |
| `ADMINISTRATION_ITEM_INACTIVE` | 422 | a posting that a retired item refuses: a receipt, an opening | `lines.<i>.itemId` · `inactive` | P5.1 |
| `ADMINISTRATION_WAREHOUSE_INACTIVE` | 422 | a posting that moves stock in a retired store | `warehouseId` · `inactive` | P5.1 |
| `ADMINISTRATION_ITEM_UNIT_CHANGED` | 409 | at a posting, a line's unit is no longer its item's; at a save, it is neither the item's nor the one the line is stored in (added 2026-12-26, P5.3b) | `lines.<i>.itemId` · `unitChanged` | P5.1 |
| `ADMINISTRATION_STOCK_ROW_NOT_READY` | 409 | the balance row is not there; the next press makes it | — | P5.1 |
| `ADMINISTRATION_ITEM_KIND_LOCKED` | 422 | an item's edit changes whether it is stocked, once a movement names it (D3 of 2026-11-29: a sibling of the unit lock's code) | `stockTracked` · `stockMovement` | P5.2 |

**A refusal of stock names the line,** by its place in the document, and every other line that fails the same test. All
of them are told from inside the transaction, from the rows read on its own session with what the posting had moved so
far taken off (§7.6; corrected 2026-12-25, P5.1: this said that the rest came from a read after it was undone).

`ADMINISTRATION_TRANSITION_BLOCKED` carries the rest, one detail per failed rule; its doc comment gains these lists.
Where the status and code column says "the same", it is that one.

| Act | When | Status · code | `field` · `code` |
|---|---|---|---|
| receipt: create, edit, post | the order is not issued | 422 `ADMINISTRATION_TRANSITION_BLOCKED` | `purchaseOrderId` · `notReceivable` |
| receipt: create | no line of the order goes to that store | 422 the same | `warehouseId` · `otherWarehouse` |
| receipt: create, edit, post | a line the order does not have; one sent twice; one for another store | 422 the same | `lines.<i>.poLineId` · `unknownLine`, `duplicateLine`, `otherWarehouse` |
| receipt: create, edit, post | more accepted than is to come of the line | 422 the same | `lines.<i>.acceptedQty` · `qtyTooLarge`, `message` what is to come |
| receipt: create, edit | a line that accepts units of a retired item | 422 `ADMINISTRATION_REFERENCE_INACTIVE` | `lines.<i>.itemId` · `inactive` |
| receipt: post | goods refused with no reason | 422 `…_TRANSITION_BLOCKED` | `lines.<i>.reasonCode` · `missing` |
| receipt, return, adjustment: post, submit | the reason `other` without its words | 422 the same | `lines.<i>.reason` · `required` |
| all four: post, submit | no line | 422 the same | `lines` · `noLines` |
| receipt: post | the caller approved the order, in any round | 403 `ADMINISTRATION_SEPARATION_OF_DUTIES` | `actor` · `A2` |
| return: create | the receipt is not posted | 422 `…_TRANSITION_BLOCKED` | `goodsReceiptId` · `notPosted` |
| return: create, edit, post | a line the receipt does not have, or sent twice; more than is left to return | 422 the same | `lines.<i>.grnLineId` · `unknownLine`, `duplicateLine`; `lines.<i>.qty` · `qtyTooLarge`, `message` what is left |
| return: create, edit | `entryError` beside another reason | 422 the same | `lines.<i>.reasonCode` · `mixed`, on each line with `entryError` |
| opening, adjustment: create, edit; the adjustment's submit, its store alone (added 2026-12-25, P5.3b) | an unknown store or item; a retired store; on an opening, a retired item | 404; 422 `ADMINISTRATION_REFERENCE_INACTIVE` | `warehouseId`, `lines.<i>.itemId` · `inactive` |
| opening, adjustment: create, edit, the adjustment's submit (added 2026-12-25, P5.3b), and when they post | an item that is not stocked | 422 `…_TRANSITION_BLOCKED` | `lines.<i>.itemId` · `notStocked` |
| opening: create, edit | one item on two lines; a count date after today | 422 the same | `lines.<i>.itemId` · `duplicateItem`; `asOfDate` · `future` |
| opening: create, edit | an item that has already moved there | 422 `ADMINISTRATION_OPENING_BALANCE_NOT_FIRST` | as above |
| opening: post | the caller wrote or edited it | 403 `ADMINISTRATION_SEPARATION_OF_DUTIES` | `actor` · `OB1` |
| adjustment: edit | a `lineId` it does not have, or one sent twice | 422 `…_TRANSITION_BLOCKED` | `lines.<i>.lineId` · `unknownLine`, `duplicateLine` |
| adjustment: submit | a line `writeOff` and no file, or none but files found infected (OD-76 A) or that Files no longer gives (added 2026-12-25, P5.3b) | 422 the same | `attachments` · `evidenceMissing` |
| adjustment: submit | an item no longer counted in the unit of its line (added 2026-12-26, P5.3b) | 422 the same | `lines.<i>.itemId` · `unitChanged` |
| adjustment: submit, decide, return | the department left the branch: at the submission the store's own, at a decision or a return the one the document stored (§7.3) | 422 the same | `departmentId` · `copyMoved` |
| adjustment: submit | no chain, or nobody on it who may decide | 422 `ADMINISTRATION_APPROVAL_CHAIN_MISSING` | as an order's |
| adjustment: decide; return | the engine's refusals; the pairs | as an order's | `actor` · `A1`, `B1`; `A1` |
| adjustment: cancel, reject | no reason, where the act needs one | 422 `ADMINISTRATION_REASON_REQUIRED` | `reason`, `comment` · `required` |
| order: cancel | a receipt was posted; one is a draft | 422 `…_TRANSITION_BLOCKED` | `receipts` · `posted`, `message` its number; `receipts` · `draft` |
| order: short-close | no receipt was posted; one is a draft | 422 the same | `receipts` · `none`; `receipts` · `draft` |
| order: cancel a remainder (changed) | nothing would be left to come | 422 the same | `lines` · `nothingLeft`, `message` the act that ends the order: `cancel` or `close` |
| receipt, return, adjustment: print | a cancelled receipt; a return not posted; an adjustment neither awaiting a decision nor posted | 422 the same | `status` · `notAvailable` |
| any list of files | it holds 20 | 422 `ADMINISTRATION_ATTACHMENT_LIMIT` | `attachments` · `limit` |
| signed copy, attachment: read, take off | there is none; to read, it was archived or deleted in Files | 404 `NOT_FOUND` | — |
| warehouse: retire (changed) | it holds stock; a draft of the four, or an adjustment awaiting a decision, names it | 422 `ADMINISTRATION_DEACTIVATION_BLOCKED` | the holds `holdsStock`, `openDocument` |
| item: change its unit (changed) | a movement names it | 422 `ADMINISTRATION_ITEM_UNIT_LOCKED` | the lock `stockMovement` |

- **`receipts` · `draft`** is one detail a draft. Its `message` is the store's code, whoever wrote it and the day, for a
  draft has no number; any holder of `administrationGoodsReceipt.create` over that store may cancel it.
- **What the body alone can show is a 400:** more accepted than delivered; a reason on a line of which nothing was
  refused; an adjustment's reason that is not of its line's kind (§5).
- **A unit that changed** is refused at the posting, and of an adjustment at its submission too. A quantity stands in
  the unit its writer was shown, and each line sent names it, of an adjustment and of an opening alike: 40 pieces would
  else be 40 boxes, with nothing said (corrected 2026-12-26, P5.3b and P5.4). A line that a save leaves out, or sends as
  it was, keeps its unit. It takes the new one when it is sent with it, and a new line that names another unit than its
  item's is refused at the save. A receipt's comes from its order, and waits until the unit is put back.
- **`copyMoved`** is put right by whoever keeps the stores: another department is named on the store, and the draft is
  submitted again. An adjustment that already awaits its decision is cancelled and written anew, since a decision reads
  the department its submission stored (§7.3).
- **A retired item may be adjusted,** in either direction: what is left of it still has to be written off or put right.
- **An opening refused `NOT_FIRST` stays refused,** so it is said at the save already, on every such line, with the way
  out, an adjustment with the reason `lateOpening`.

**Available actions.** Judged on the server, as every document's of the module. A reader who holds none of an act's keys
does not see it, and `outOfReach` may hold back every act but a return's print: a form writes nothing, so an
adjustment's is held by it only where `.view` itself does not find the record (corrected 2026-12-28, P5.9: this said
every act). An act names one reason: of a receipt's posting the first that would refuse it, `outOfReach`, then
`separationOfDuties`, then `notReceivable`. What the draft's own lines lack does not hold it back, for the refusal names
each thing (added 2026-12-27, P5.8a).

| Document | Act, from its status, under its key; and what else holds it back |
|---|---|
| receipt | under `.create`: `edit`, `cancel`, `post` from a draft, the last held by `separationOfDuties`, else both it and the edit by `notReceivable` (corrected 2026-12-27, P5.8a: this held the posting alone, and the edit was offered of an order that has ended, only to be refused); `signedCopy` once posted. Under `.print`: `print`, a preview from a draft, the paper once posted. Neither the pair nor the order holds back `signedCopy` or `print` (added 2026-12-28, P5.9). Under `administrationSupplierReturn.create`: `return`, once posted and while something is left to return |
| return | under `.create`: `edit`, `cancel`, `post` from a draft; `signedCopy` once posted. Under `.view`: `print` once posted |
| opening | under `administrationStock.openBalance`: `edit`, `cancel`, `post` from a draft, the last held by `separationOfDuties` |
| adjustment | under `.create`: `edit`, `submit` from a draft; `cancel` from a draft or pendingApproval; `signedCopy` from pendingApproval or posted. Under `.approve` or the override: `decide`, `return` from pendingApproval, held by `separationOfDuties` or `notYourStep`. Under `.view`: `print` from pendingApproval or posted |
| order, under `administrationPurchaseOrder.close` | `cancel` (changed): as built, and from issued only while no receipt was posted; held by `draftReceipt`. `close` (new): from issued, once a receipt was posted; held by `draftReceipt`. `cancelRemainder` (changed): as built; held by `nothingLeft` when one unit is all that is to come |

Each act joins the contracts' list and the record with the slice that ships its route (§4.1), as the orders' did
(`modules/administration-procurement.ts:2231`).

**An issued order offers its cancel or its short-close, never both,** and always one of them. So an order whose only
receipt refused every unit, or was undone by an entry error, can still be ended: by the short-close, which is also the
act `nothingLeft` then names. Every other act of an order and every act of a request is as built.

## 5. Contracts

| File | Adds | Slice |
|---|---|---|
| `modules/administration-warehouses.ts`, the ledger | `ADMINISTRATION_STOCK_MOVEMENT_KINDS`, `ADMINISTRATION_STOCK_BUCKETS`, `ADMINISTRATION_STOCK_DIRECTIONS`, `ADMINISTRATION_MOVEMENT_LEGS`, `directionOf`, `ADMINISTRATION_STOCK_DOCUMENT_KINDS` with its type `AdministrationStockDocumentKind` (the four entity types of §6.3, all at once, as the movement kinds are), `ADMINISTRATION_STOCK_LEG_PROBLEMS` (`insufficientStock`, `alreadyMoved`, `inactive`, `unitChanged`, `notStocked`) | P5.1 |
| the same, its reads | `ADMINISTRATION_STOCK_BALANCE_LEVELS` (`low`, on hand at or under the item's minimum; `out`, nothing on hand), the queries and rows of `/stock-balances` and `/stock-movements`; and, added 2026-12-28, the queries of their files, each its list's less the page | P5.2; P5.10a |
| the same, adjustments | `ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES`, its guard sets, `ADMINISTRATION_STOCK_ADJUSTMENT_KINDS`, `ADMINISTRATION_STOCK_ADJUSTMENT_REASONS` and which kinds each fits, the acts, the problem list, the schemas, the DTOs; `ADMINISTRATION_WRITABLE_WAREHOUSE_DOCUMENTS` and its query; the paper, and the act `print` (added 2026-12-28); `ADJ_IS_POSTED` (added the same day) | P5.3a, P5.3b; P5.9; P5.10b |
| the same, what the documents share | `ADMINISTRATION_POSTING_STATUSES` (`draft`, `posted`, `cancelled`) and its guard sets; one list of disabled reasons for the four, `ADMINISTRATION_STOCK_DOCUMENT_ACTION_REASONS`; the version beside a file and on its removal, one schema for the four; one schema for `post` and one for `cancel` of a receipt, a return and an opening, `{ version }`; and, added 2026-12-28, one for the three prints, `PrintAdministrationStockDocumentSchema`, an empty body, with `ADMINISTRATION_STOCK_DOCUMENT_PRINT_PROBLEMS` (`notAvailable`), and what their papers share: the store, the supplier, an approval | P5.1; P5.3a; P5.4; P5.9 |
| the same, openings | acts, problems, schemas, DTOs | P5.4 |
| the same, receipts | `ADMINISTRATION_REJECTION_REASONS`, acts, problems, schemas, DTOs, and, added 2026-12-26, `POSTING_STANDS` (`draft`, `posted`), what stands on an order; the lines due; then, added 2026-12-27, the act `post` with `ADMINISTRATION_GOODS_RECEIPT_POST_PROBLEMS` (`noLines`, `missing`, `required`), the prices on a posted one's record, and `notReceivable` in the reasons that the four documents share; the receipts of an order, and `stockTracked` on a draft's line; then, added 2026-12-28, the paper, the acts `print` and `signedCopy`, and `signedCopy`, `printCount` and `lastPrintedAt` on the record; then the export's query | P5.6a; P5.6b; P5.8a; P5.8b; P5.9; P5.10a |
| the same, returns | `ADMINISTRATION_SUPPLIER_RETURN_REASONS`, acts, problems, schemas, DTOs, the returnable lines; the paper, the acts `print` and `signedCopy`, and `signedCopy` on the record (added 2026-12-28) | P5.7; P5.9 |
| the same, reports | the two cards' queries, their files' and their DTOs; of the integrity report the query, the DTOs, its four checks, the figures that a difference is of, and how many of a check it lists, 100 (made exact 2026-12-28) | P5.10b |
| `modules/administration-procurement.ts` | `PO_RECEIVABLE` (`issued`), beside the order's sets | P5.2 |
| the same | `PO_CLAIM_OPEN` (`pendingApproval`, `approved`, `issued`); `close` in the acts (`:2232-2242`), `draftReceipt` in the reasons (`:2252-2257`); `ADMINISTRATION_PURCHASE_ORDER_CANCEL_PROBLEMS` and `…_CLOSE_PROBLEMS`, and, added 2026-12-26, `…_RECEIVE_PROBLEMS`, why an order does not take a receipt, which P5.6 joins its own to; `CloseAdministrationPurchaseOrderSchema`; `receiptStatus` in the register's query (`:2559-2572`); `AdministrationPurchaseRequestOrderDto`, which is `AdministrationPurchaseOrderRefDto` (`:2600-2605`) with `receiptStatus`, for a request's `orders` (`:951`), so an RFQ's orders and an order's siblings stay as they are; `closedAt`, `closedByUserId`, `closedByName`, `closeReason` and `closedRequests` (§6.12) on the order's record, `closedAt` on the request's, each null on a document older than P5; the comments that name P5 (`:298`, `:303`, `:2076`, `:2089`), and those that send whoever cuts everything to the cancel alone (`:2246-2251`, `:2313-2318`, `:2535-2539`) | P5.5 |
| `modules/administration-catalog.ts` | `stockTracked` in `ListAdministrationItemsQuerySchema` (`:291-296`), and its comment (`:288-289`) | P5.3a |
| `modules/administration.ts` | four document kinds and prefixes (`:83`, `:87-91`); `stockMovement` in the unit locks (`:251-255`); `A2` and `OB1` in the pairs (`:292`); the two file categories with their formats and size, beside `:208-220`; nine events and their payloads; thirteen templates (§11) | with the slice that writes each |
| `errors/index.ts` | the seven codes of §4.4; the doc comments of `ADMINISTRATION_REFERENCE_INACTIVE`, `_DEACTIVATION_BLOCKED`, `_ATTACHMENT_LIMIT`, `_TRANSITION_BLOCKED`, `_SEPARATION_OF_DUTIES`, `_ITEM_UNIT_LOCKED` | with their acts |
| `events/catalog.ts` | the entities `stockAdjustment`, `item`, `goodsReceipt`, `supplierReturn`; the action `posted`; nine entries, each `stable` with its emitter | with their emitters |
| `modules/executive.ts` | the detail kind `stockAdjustment` (`:162-183`) | P5.11a |
| `platform/company-figures.ts` | the figure `stockAdjustmentsAwaiting`, a count by branch | P5.11a |
| `platform/notification-target.ts` | the two routes of §11.3 | P5.11a, the adjustment's; P5.11b |

The guard sets are §7.5's, and what each record carries is §6.12's.

| Movement kind | On a card and a list | Direction |
|---|---|---|
| `openingBalance` · `goodsReceipt` · `adjustmentIn` | «رصيد افتتاحي» · «توريد» · «تسوية بالزيادة» | in |
| `supplierReturn` · `adjustmentOut` · `writeOff` | «مرتجع مشتريات» · «تسوية بالنقص» · «هالك» | out |

**The reasons** are P5Q-3's. Each list is closed, and `other` in each needs the reason in words.

| List | Values |
|---|---|
| `ADMINISTRATION_REJECTION_REASONS` | `damaged` تالف; `offSpec` مخالف للمواصفات; `expired` منتهي الصلاحية; `surplus` زائد عن المطلوب; `other` أخرى |
| `ADMINISTRATION_SUPPLIER_RETURN_REASONS` | `damaged`, `offSpec`, `expired`, the same words; `entryError` خطأ في إدخال الاستلام; `other` أخرى |
| `ADMINISTRATION_STOCK_ADJUSTMENT_REASONS` | `adjustmentIn`: `samples` عينات أو تبرعات, `lateOpening` رصيد افتتاحي متأخر, `replacement` بدل مرتجع, `entryCorrection` تصحيح إدخال. `adjustmentOut`: `entryCorrection`, `issuedOnPaper` صُرف على الورق. `writeOff`: `damaged` تلف, `expired` انتهاء صلاحية, `lost` فقد. All three: `other` أخرى |

**Bounds.** Every schema is `.strict()` and built with the zod compatibility helpers. 100 lines a document
(`ADMINISTRATION_MAX_DOCUMENT_LINES`); a quantity is a whole number from 1 to 1,000,000, and an `acceptedQty` may also
be nought. Notes 2,000 characters, a line's 500; a reason in words 1,000; `deliveryNoteNo` 100, as the supplier's
reference of a quotation is (`modules/administration-procurement.ts:1716`); a file's label 200. `unitCost` is nought or
more, with at most two decimals.

## 6. Data model

Six collections join `administrationModels`, behind `collectionReady`: two of the ledger (P5.1) and one per stock
document. Common fields, snapshot shapes and stamps are design §2.1's; what departs from it is said where it does.

### 6.1 `administration_stock_movements`, the ledger

One row per leg. A row is inserted by a posting and never changed or deleted: the repository's `writeConditions()`
matches no row and its `assertWritable()` throws, the seam of `apps/api/src/shared/base/base.repository.ts:620-631`. Its
one write is `insertLegs(rows, session)`. `createManyUnordered` asks no condition (`:585-610`), so a guard spec forbids
it by name with the other writes.

| Field | Type | Rule |
|---|---|---|
| `warehouseId`, `itemId` | ObjectId | the balance row it moved |
| `branchId` | ObjectId | copied from the store, so the ledger is scoped without a join. A store never changes branch (`warehouses/warehouses/warehouse.service.ts:263`) |
| `kind` | enum | P5's six (§5) |
| `bucket`, `direction` | enum | `onHand` throughout P5; the direction is `directionOf(kind, bucket)`, never sent by a client |
| `qty` | integer, 1 to 1,000,000 | in the item's unit, always positive |
| `source` | `{ docType, docId, docNumber, lineId }` | the document and the line it came from; `docType` is one of `ADMINISTRATION_STOCK_DOCUMENT_KINDS`, the document's entity type (§6.3) |
| `at` | Date | the posting instant, one per transaction attempt (OD-74 A); `createdAt` says when the row was recorded |
| `moveSeq` | integer ≥ 1 | the balance row's `moveSeq` after this leg: the order in which the row was moved |
| `byUserId` | ObjectId | the poster; on an adjustment, whoever decided the last step. The row names no person: a list resolves the name at the read |
| `reasonCode`, `reason` | string or null | the line's, on a return and an adjustment. Null on a receipt, whose reason is about goods that never entered, and on an opening |
| `unitCostMinor`, `currency` | integer or null, string or null | on a receipt the order line's unit price, on an opening the typed cost; both null together, and on every other kind. No figure of P5 sums them (OD-37 A) |

### 6.2 `administration_stock_balances`, what is on hand

One row per store and item, kept in step with the ledger by the transaction that inserts the movement. It is
bookkeeping: no `baseFields`, no `isDeleted`, `versionKey: false` (design §2.4.3), so it has a data file and no
`BaseRepository`.

| Field | Type | Rule |
|---|---|---|
| `warehouseId`, `itemId` | ObjectId | the row's identity |
| `branchId` | ObjectId | the store's, for the reader's scope |
| `onHandQty` | integer ≥ 0 | what the store holds |
| `lastMovementAt` | Date or null | the greatest `at` of its movements. Null means the row never moved, which is what an opening balance asks |
| `moveSeq` | integer ≥ 0 | how many movements the row has had |

**A row is made before it is needed,** at zero, outside the transaction (§7.6), and a posting that is then refused
leaves it at zero. So a row whose `lastMovementAt` is null is left out of every list and every figure, and holds no
store.

### 6.3 What the four documents share

| Document | Collection | Feature folder | Entity type, `docType` | Number |
|---|---|---|---|---|
| Goods receipt «إذن استلام» | `administration_goods_receipts` | `warehouses/goods-receipts/` | `goodsReceipt` | `GRN-`, at the posting |
| Supplier return «مرتجع مشتريات» | `administration_supplier_returns` | `warehouses/supplier-returns/` | `supplierReturn` | `SRN-`, at the posting |
| Opening balance «رصيد افتتاحي» | `administration_opening_balances` | `warehouses/opening-balances/` | `openingBalance` | `OB-`, at the posting |
| Adjustment «تسوية مخزنية» | `administration_stock_adjustments` | `warehouses/stock-adjustments/` | `stockAdjustment` | `ADJ-`, at the first submission |

| Field | Type | Written |
|---|---|---|
| `number`, `businessDate` | string or null; Cairo day or null | together, by the act that numbers the document. A draft takes no number, so the series has no gap; an adjustment returned for amendment keeps both |
| `status` | enum | by the acts of §7.2 and §7.3 alone |
| `warehouseId`, `warehouse` | ObjectId; `{ code, name, branchName }` | at the create; the snapshot again at each save of the draft (§1.3 item 3) |
| `branchId`, `branch` | ObjectId; `{ code, name }` | with the store, whose branch it is: the one scope field |
| `lines` | array, at most 100 | while a draft; frozen after it, but for the counters and marks named below |
| `notes`, `attachments` | string or null; file entries, at most 20 | while a draft, by any holder of the create key who reaches the store |
| `signedCopy` | file link or null | as §4.3 says; not on an opening |
| `postedAt`, `postedByUserId` | Date, ObjectId, or null | at the posting. On an adjustment the poster is whoever decided the last step. `postedAt` is the movements' `at` |
| `cancelledAt`, `cancelledByUserId` | Date, ObjectId, or null | at the cancel; an adjustment adds `cancelReason` |

- **The adjustment's `businessDate` is the day of its first submission,** as an order's is (P4's plan §6.1): design §2.1
  gives the date and the number's year from one act.
- **A line's item snapshot** is `{ itemId, itemCode, itemName, unitId, unitName }`, copied from the item at each save,
  its unit as §4.4 says, and on a receipt from the order's line, on a return from the receipt's. `unitId` is what the
  posting compares with the item's unit of that moment.

### 6.4 `administration_goods_receipts`

One order, one store, one delivery.

| Field | Type | Written | Why |
|---|---|---|---|
| `purchaseOrderId`, `purchaseOrderNumber`, `supplierId`, `supplier`, `currency` | ids, string, snapshot, string | at the create, from the order | never null (OD-33 A) |
| `purchaseOrderBranchId` | ObjectId | at the create | whether a reader sees prices is asked of the order's branch, not the store's (§9.3); and the order is signalled on it (§10.1; added 2026-12-27, P5.6a) |
| `deliveryNoteNo` | string or null | while a draft | the supplier's own number |
| `keeperEmployeeId`, `keeperName`, `postedByName` | ObjectId or null, strings or null | at the posting | §6.9 |
| `printCount`, `lastPrintedAt` | integer, Date or null | at each print of record | §8.1 |

| Field of a line | Type | Written | Why |
|---|---|---|---|
| `_id` | ObjectId | at the save | movements and returns cite it |
| `poLineId`, item snapshot, `notes` | ObjectId; §6.3; string or null | while a draft | the order's line; once per receipt |
| `qty` | integer ≥ 1 | while a draft; sent as `deliveredQty` | what the supplier brought: accepted and refused together |
| `acceptedQty`, `rejectedQty` | integers ≥ 0 | while a draft; the second is the server's difference | accepted is at most what is to come. Delivered may be more, the surplus refused for the reason `surplus` |
| `reasonCode`, `reason` | enum or null, string or null | while a draft | of the refused part (OD-34 A); asked for by the posting when `rejectedQty` is above 0, and not by a save (§4.4; corrected 2026-12-26, P5.6a: this said required) |
| `returnedQty` | integer, 0 at the create | by a supplier return's posting | what went back of the accepted part |
| `unitPriceMinor` | integer | while a draft, from the order's line, which no longer changes | the price, net of tax and of the order's own adjustment (P4's plan §1.2) |
| `movedStock` | boolean or null | at the posting; null on a draft | whether the line wrote a movement: no for a line wholly refused, and for an item that is not a stock item (OD-14 C). A return and the integrity report read it, whatever the item is turned into later |

### 6.5 `administration_supplier_returns`

One posted receipt, whose store it is.

| Field | Type | Written | Why |
|---|---|---|---|
| `goodsReceiptId`, `goodsReceiptNumber`; the order's, the supplier's and the currency's fields of §6.4 | as on the receipt | at the create, from the receipt | — |
| `gaveBack` | boolean or null | at the posting; null on a draft | whether the order's received quantities went down (§7.9). One answer for the document, since its lines are all entry errors or none is |
| `keeperEmployeeId`, `keeperName`, `postedByName` | as on the receipt | at the posting | §6.9 |

| Field of a line | Type | Written | Why |
|---|---|---|---|
| `grnLineId`, `poLineId`, item snapshot, `notes` | ObjectId; §6.3 | while a draft | the receipt's line, once per return, and its order's |
| `qty` | integer ≥ 1 | while a draft | at most `acceptedQty − returnedQty` of the receipt's line |
| `reasonCode`, `reason` | enum, string or null | while a draft | `entryError` stands on every line or on none |
| `unitPriceMinor`, `movedStock` | integer, boolean | while a draft, from the receipt's line, which no longer changes | the price; whether the line takes stock out |

### 6.6 `administration_opening_balances`

| Field | Type | Written | Why |
|---|---|---|---|
| `asOfDate` | Cairo day | while a draft | the day the stock was counted, at most today; never a movement's `at` |
| `currency` | string | at the create | `EGP` |
| `preparedByUserIds` | ObjectId[] | the creator at the create; each editor in the edit's own write, whose `$set` carries the whole list and matches the version alone that it was read at (corrected 2026-12-25, P5.4: not by `$addToSet`) | pair OB1 (§7.12) |

A line is `{ _id, item snapshot, qty, unitCostMinor, notes }`. The item is a stock item and stands once. The cost is
optional and has the basis of a receipt's price, which the form says.

### 6.7 `administration_stock_adjustments`

| Field | Type | Written | Why |
|---|---|---|---|
| `departmentId` | ObjectId or null | at the create, and again at each submission, from the store as it then stands | for the approval Unit alone; it grants nothing. Null where the store names no department (`warehouses/warehouses/warehouse.model.ts:36`) |
| approval | `approvalRequestType`, `approvalWorkflowId`, `approvalChainShape`, `approvalSteps`, `approvalRounds` | as an order's (P4's plan §6.1) | — |
| `submittedAt`, `submittedBy`, `submittedByName`, `keeperEmployeeId`, `keeperName` | Date, ObjectIds, strings, or null | at each submission | the pairs; the paper's blocks (§6.9) |
| `rejected`, `returned` stamps, `returnReason` | `At`, `ByUserId`, string | at the decision or the return | as an order's |

A line is `{ _id, kind, item snapshot, qty, reasonCode, reason, notes }`. `kind` is `adjustmentIn`, `adjustmentOut` or
`writeOff`, and the reason is one that fits it (§5). An item is a stock item and may stand on several lines, since one
entry can put right several causes.

### 6.8 What an order and a request gain

| Collection | Field | Written |
|---|---|---|
| `administration_purchase_orders` | `closedAt` | when it closes, by a receipt or short; cleared when it reopens |
| | `closedByUserId`, `closeReason` | by a short-close alone. Null when a receipt closed it, which is how the two ends are told apart |
| `administration_purchase_requests` | `closedAt` | when it closes (§7.11) |

An older document reads each as null; none was closed before P5. `receivedQty` and `receiptStatus` are on every order
since P4 (`procurement/purchase-orders/purchase-order.model.ts:205-206`, `:220-225`) and get their first writer. A
request stores no received quantity. Nothing is backfilled.

### 6.9 The names on a document

Design §2.1 (D-22) keeps a single person as an id with the name beside it, at the top level, because HR's permanent
delete can rewrite a name there and refuses one inside an array
(`apps/api/src/modules/hr/employee-management/employees/employee-name-copies.ts:290-296`).

| Name | On | Beside | Taken |
|---|---|---|---|
| `keeperName` | receipt, return, adjustment | `keeperEmployeeId`, the store's `responsibleEmployeeId` | when the document leaves draft |
| `postedByName` | receipt, return | `postedByUserId` | at the posting, through `deciderNameOf` (`apps/api/src/platform/approval-hosts/document.ts:74-78`) |
| `submittedByName` | adjustment | `submittedBy` | at each submission |

- A store without a keeper stores two nulls; one whose keeper's id the directory no longer resolves stores the id and a
  null name. The paper prints a blank line for both.
- HR's permanent delete puts «موظف محذوف» in place of these names where they are the person's, so a later print of a
  document may say that where an earlier one named them. An approver's name, which an adjustment's paper prints from its
  trail, it leaves (added 2026-12-28, P5.9).
- **An adjustment stores no `postedByName`:** its poster is the last decider, whose name the approval trail holds. **An
  opening stores no name:** it has no paper, and its screen resolves the ids.

### 6.10 Indexes

| Collection | Index | Serves |
|---|---|---|
| `administration_stock_movements` | `ix_warehouse_item_seq { warehouseId, itemId, moveSeq }` | the item card in one store |
| | `ix_warehouse_item_at { warehouseId, itemId, at, _id }` | a card's opening; the warehouse card; the integrity report |
| | `ix_item_at { itemId, at }` | the item card over several stores; the unit's lock |
| | `ix_branch_at { branchId, at: -1 }` | the movements list and its export |
| | `ix_at { at: -1, _id: -1 }` | the same for a reader of the whole company, whom no branch narrows (added 2026-12-25, P5.2) |
| | `ix_source { 'source.docType', 'source.docId' }` | a document's movements; the integrity report |
| `administration_stock_balances` | `ux_warehouse_item { warehouseId, itemId }`, unique over the whole collection | the leg's write; one row per pair |
| | `ix_item { itemId }` | an item's stock in every store |
| | `ix_branch_item { branchId, itemId }` | the stock list in the reader's scope |
| each of the four documents | `ux_number`, unique, partial on `{ number: { $type: 'string' } }` | the number; the counter's floor |
| | `ix_branch_status_created { branchId, status, createdAt: -1 }` | the register; an adjustment's awaiting list. Not its sweep, which names no branch and walks the collection by `_id`, as the sweeps of the requests and of the orders do (corrected 2026-12-27, P5.11a) |
| | `ix_warehouse_posted { warehouseId, postedAt: -1 }` | the register of one store |
| `administration_goods_receipts` | `ix_po { purchaseOrderId }` | an order's receipts; the orders' question of §7.10; the integrity report |
| | `ix_supplier_posted { supplierId, postedAt: -1 }` | the register by supplier; the repeated delivery-note number |
| `administration_supplier_returns` | `ix_receipt { goodsReceiptId }`, `ix_po { purchaseOrderId }` | a receipt's returns; the integrity report |
| `administration_purchase_orders` | `ix_delivery_receipt { 'lines.deliveryBranchId', status, receiptStatus }` | what is on order (§7.14), from P5.2; the lines due, from P5.6b, for a reader of one branch or a few: one of the whole company names none, and reads every order (corrected 2026-12-27: this said P5.6) |

- **The late deliveries' sweep** (§11.2) names no branch, and no index serves it: each run walks the orders' collection
  by `_id` and keeps the issued orders that have a delivery date. Accepted while the orders are few, as for the sweeps
  before it (added 2026-12-28, P5.11b).
- **A retirement and a unit edit** scan the documents without an index, as the orders' do
  (`procurement/purchase-orders/purchase-order.repository.ts:285-306`): they are rare.
- The ledger has no unique index against a second posting: the document's status guard, in the same transaction, refuses
  it (design §2.4.1).

### 6.11 Numbering

`<prefix>-{YYYY}-{seq:6}` through `shared/document-number.ts`: `ADMINISTRATION_DOCUMENT_KINDS` and its prefixes
(`modules/administration.ts:83-91`) gain `goodsReceipt` `GRN`, `supplierReturn` `SRN`, `openingBalance` `OB` and
`stockAdjustment` `ADJ`. The counter's row is `<kind>:{YYYY}`; the seed ensures each new kind's in the slice that adds
it. The date and the series are worked out once, before the transaction, from one instant (`documentNumberAt`,
`shared/document-number.ts:111-117`), as an order's submission does. The counter's `ensure` learns to read first and to
write only when the row is missing or below the floor (§1.5 C13).

### 6.12 What the records carry

So that no screen works a rule out again. What is null, and for whom, is §9.3's.

- *A draft receipt:* on each line what is to come of it now, nothing at all once the order receives no more, `unitNow`,
  its item's unit where that is no longer the line's (corrected 2026-12-26, P5.6a: this said `unitChanged`), and
  `stockTracked`, whether a store keeps its item now, retired or not, and null where the item is no longer on file
  (added 2026-12-27, P5.8b: the posting asks the item the same, so §9.4's dialog says by it what will be added); the
  order's status and the day it is expected; `mayPost`, false for whoever approved the order; the other drafts of the
  same order and store; the other receipts of that supplier with the same note number, drafts and posted (a warning,
  OD-58). Those are looked for over the whole company, since one paper entered in two stores is the case the warning is
  for: a reader who may not open one is told its number and its status alone, and not its writer, its day or its store.
  Once the receipt is posted or cancelled all of this is null, or empty (added 2026-12-26, P5.6a).
- *A posted receipt:* on each line `movedStock`, `returnedQty` and what may still be returned; its posted returns, each
  by its number and day, with `gaveBack`, whether it is an entry error or goods sent back, its reasons, and `opens`,
  whether the reader's key of returns reaches it (§7.9). One it does not reach is named all the same, without its id.
  P5.7a fills all of it (added 2026-12-27: no slice had it); the price of its lines is P5.8a's. Who posted it stands by
  their login alone, `postedByUserId`: the names of that day, theirs and the keeper's, are stored, and no record says
  them (added the same day, P5.8a): the paper alone does. The record says how often that was printed, `printCount`, when
  last, `lastPrintedAt`, and its signed copy with the state of its scan, as a posted return's record does its own; a
  draft says 0 and null (added 2026-12-28, P5.9).
- *A receipt of an order,* as whoever reads the order is told of it (§4.1; added 2026-12-27, P5.8b): its number, its
  status, its store with that store's branch, whoever began it, and its day, that of its posting or, while it is a
  draft, of its beginning; and its posted returns, as its own record names them. One that the reader's key of receipts
  does not reach says all of this too, and only its id is null: they are owed what became of the order, whose lines name
  its stores already. The register leaves such a receipt out, and the warning of a repeated note number says its number
  and its status alone.
- *A return:* on each line `movedStock`, and on a draft's what is left to return of the receipt's line now, which no
  draft holds back (added 2026-12-27, P5.7a: the returnable lines leave out a line with nothing left, so an editor could
  not say why one is refused); for the whole, `gaveBack`, null until it is posted, and its reasons, each once, which the
  register's row says too (§9.4; added 2026-12-27, P5.7a).
- *A posted receipt and a posted return* (a draft return says none: corrected 2026-12-27, P5.7a), for whoever may see
  the price (§9.3): on each line `unitPrice` and `lineValue`, the unit price times the accepted quantity on a receipt,
  times the returned quantity on a return. Nothing adds the lines up.
- *An adjustment:* until it ends, on each outbound line what is on hand now, and on each line `unitNow`, its item's unit
  where that is no longer the line's (added 2026-12-26, P5.3b); whenever it has a signed copy,
  `signedCopyStale` (§4.3).
- *An opening:* `preparedBy`, the names of whoever wrote or edited it.
- *A movement:* its document's kind, id and number, and `opens`, whether the reader's key of that document reaches it.
  *On the item card* also its other side: of a receipt or a return the supplier, whom the card's route asks of those
  features by `docId`, since the ledger holds no name and imports no document; of an adjustment its reason, which the
  row holds. Every reader of the card is told the supplier, whether or not the document `opens` for them; an opening has
  no other side, nor has a return whose document is gone (added 2026-12-28, P5.10b).
- *A balance:* `onHandQty`, the item's `minQty`, `belowMin` (the test of `low`, §7.14: on hand at or under the minimum,
  and false for an item with none; a retired item or store may carry it, though `low` lists neither), `lastMovementAt`,
  `onOrderQty` (§7.14).
- *A group of the lines due:* the order's number, supplier and delivery date, and whether it is late (added
  2026-12-27); per line ordered, received, cancelled, to come; the drafts of that order and store; `mayPost`.
- *An order* adds `closedAt`, `closedByUserId`, `closedByName`, `closeReason`, and per line `receivedQty`; while it is
  issued, `closedRequests`, the numbers of its requests that have closed already (only an order reopened by a correction
  has any), whose part cannot be ordered again. *A request* adds `closedAt`, and beside each order it names that order's
  `receiptStatus`.

### 6.13 Censuses

- **Scope:** the four documents are `branchDocument` rows of `administration-scope-guards.spec.ts:47-119`. The
  movements' repository is a kind of its own there, for no service writes through it and it has no act
  (`stock.service.ts`, P5.2, only reads); the balances have no repository, so the spec asks of the two files that read
  the ledger for a person, `stock-reads.ts` (P5.2) and `stock-cards.ts` (P5.10b), that each read starts with the
  reader's scope; `stock-balance.data.ts` and the holds of a store and of an item read without one, and so do the sums
  of the integrity report, `stock-ledger-sums.ts`, which that report alone may ask for (added 2026-12-28, P5.10b). An
  adjustment's `departmentId` joins `REFERENCE_ONLY_DEPARTMENTS` (`:126-135`).
- **Workforce reset:** receipts, returns and adjustments have a path with `employeeId`, so each is classified `keep`, as
  design §2.1's note 8 has it for a numbered document, or the reset refuses to start
  (`apps/api/src/workforce-reset/targets.ts:23`, `:357-368`).
- **Name copies:** six rows, §6.9's two on each of three collections. The other paths that end in a name on them (file
  names, `deciderName` inside the trail, item, unit, store, branch and supplier names) are `leave`.
- **One door:** a guard spec asserts that only `warehouses/stock/**`, and `administration-indexes.ts`, which lists every
  model, name the two models, and that no source updates or deletes a movement. A lint rule keeps others from importing
  `warehouses/stock/*` but its `index.ts`; its block repeats the refusal of `platform/automation`, since a flat
  configuration replaces a rule's options (`eslint.config.js:90-107`, `:197-204`).

## 7. State machines, postings and derived reads

### 7.1 Where it is written

`shared/posting-lifecycle.ts` holds the machine of §7.2, in the shape of `shared/lifecycle.ts`; the adjustment has its
own (§7.3). `warehouses/stock/` holds the ledger's one writer and its reads. In the order feature,
`purchase-order-receiving.ts` is the one writer of `receivedQty`, `purchase-order-receipts.ts` the registry of §7.10,
and `purchase-order-lifecycle.ts` holds §7.4. In the PR feature, `purchase-request-progress.ts` holds §7.11. The raw
writes stay in each feature's repository, as the guard specs of P2 and P4 ask.

### 7.2 The machine of a receipt, a return and an opening

| Row | Act | From → to | Key | Reason | Class |
|---|---|---|---|---|---|
| 1 | create | — → draft | the document's create key | — | — |
| 2 | post | draft → posted | the same | — | T |
| 3 | cancel | draft → cancelled | the same | — | V |

In-state: a draft's edit (V), its attachments, a posted document's signed copy, a receipt's print. The key is
`administrationGoodsReceipt.create`, `administrationSupplierReturn.create` and `administrationStock.openBalance`.
**Nothing leaves `posted`.** What corrects each:
- **a receipt** keyed wrongly: a return for the reason `entryError` (OD-84 B), then the right receipt. An order ended
  short takes no receipt again: there the return takes off what was typed and did not come, and what came and was not
  typed, or was typed on another line, enters by an adjustment, `entryCorrection`, whose words name the receipt (§1.5
  C31). The order and its requests keep that quantity as not bought, so what a request still has open of it is cancelled
  there and not ordered again: by its remainder's cancel, while anything of the request is ordered. When nothing is,
  that act is refused, `lines` · `nothingOrdered`, as built: what is still needed is ordered first and the remainder's
  cancel follows, or, when nothing more is needed, the whole request is cancelled;
- **an opening:** an adjustment, `entryCorrection` (design §18.1 A11);
- **a return** posted by mistake: by what it did to its order (§7.9). Where it gave the quantity back and the order is
  `issued`, a new receipt alone, which puts back both the order and the stock; an adjustment beside it would count the
  goods twice. Otherwise an adjustment, `entryCorrection`. A line that is no stock item, on an order since closed, moved
  nothing and is left as it stands.

**A draft is a hint.** It has told nobody, and holds no quantity on the order or in the store. Everything it was judged
on is judged again at the posting.

### 7.3 The adjustment

| Row | Act | From → to | Key | Reason | Class | Slice |
|---|---|---|---|---|---|---|
| 1 | create | — → draft | `.create` | — | — | P5.3a |
| 2 | submit | draft → pendingApproval | `.create` | — | T | P5.3b |
| 3 | decide, the settling step | pendingApproval → posted | `.approve` | — | A and T | P5.3b |
| 4 | decide, reject | pendingApproval → rejected | `.approve` | yes | A | P5.3b |
| 5 | return | pendingApproval → draft | `.approve` | yes | A | P5.3b |
| 6 | cancel | draft → cancelled | `.create` | once numbered | V | P5.3a |
| 7 | cancel | pendingApproval → cancelled | `.create` | yes | C | P5.3b |

In-state: a draft's edit (V), its evidence, a decision that does not settle (A), the signed copy. **There is no
`approved` state** (design §5.11): the last approval posts.

- **The Unit** is the document's `branchId` and its stored `departmentId`, as the last submission wrote it from the
  store, or a Unit without a department (§1.3 item 11), where the steps of a branch or of the company still have
  holders. A decision and a return read that field, never the store's. `approvalUnitIfFiled` answers null for a document
  without a department (`shared/approvals.ts:129-139`), so the feature builds this Unit itself; a department that left
  its branch still answers `copyMoved` (§4.4).
- **A decision** is judged by the pairs (§7.12); then the engine is asked, once and outside the transaction. Its answer
  alone says whether the decision approves the document, and it stores nothing for a type whose host writes the audit
  (`shared/approvals.ts:270-277`). So on hand is read after it, and only when it approves: a shortage is answered with
  nothing decided. A rejection, and a decision that leaves a step to come, never look at stock.
- **The settling decision** then makes the balance rows ready (§7.6). In one transaction it is appended with `posted`,
  `postedAt` and `postedByUserId` in the same write, whose filter holds the version, the status and the round as it was
  read (`apps/api/src/platform/approval-hosts/document.ts:207-232`), and the legs follow.
- **A leg that is refused undoes the decision too.** The document stays `pendingApproval` with no entry and no audit
  row, since the row is the module's own and is written after the commit (`shared/approvals.ts:55-63`). The answer says
  which line is short, and tells the approver to return the adjustment for amendment or to reject it.

### 7.4 The rows of an order and of a request

| Row | Act | From → to | Condition | Writer | Stamps |
|---|---|---|---|---|---|
| Order 7 | *system* `receive` | issued → closed | after a receipt, nothing is to come on any line | the receipt's posting (§7.8) | `closedAt` |
| Order 8 | `shortClose` | issued → closed | a receipt was posted on it, none is in draft | `POST /purchase-orders/:id/close`, `.close`, with a reason | `closedAt`, `closedByUserId`, `closeReason` |
| Order 12 | `cancel` | issued → cancelled | no receipt was ever posted on it, and none is in draft | the cancel of P4 | as in P4 |
| Order 13 | *system* `reopen` | closed → issued | an `entryError` return on an order that a receipt closed (`closeReason` null) | the return's posting (§7.9) | clears `closedAt` |
| Request 9 | *system* | approved → closed | §7.11 | an order's end, or the request's own remainder cancel | `closedAt` |

**`receiptStatusOf`,** pure, over an order's lines: `fullyReceived` when every line has `receivedQty ≥ qty −
cancelledQty`; else `notReceived` when `Σ receivedQty = 0`; else `partiallyReceived`. The order of the tests is §1.5 C3.
Its writers are the receipt, the return that gives back, and the short-close.

### 7.5 Guard sets

In contracts, each a `Record` over every status, as design §5.14 asks, so a status added later does not compile until
each set answers for it. The stores' sets live in `modules/administration-warehouses.ts`, the order's beside its own;
the first file may import the second, and never the other way round.

| Set | Members | Asked by |
|---|---|---|
| `POSTING_CONTENT_EDITABLE` | draft | a receipt's, a return's and an opening's edit, attachments, post and cancel |
| `POSTING_IS_POSTED` | posted | the print of record, the signed copy, what a return may cite |
| `POSTING_HOLDS_WAREHOUSE` | draft | the store's hold; the registry's "is one in draft?" (§7.10) |
| `ADJ_CONTENT_EDITABLE` | draft | the edit; the submission; the evidence |
| `ADJ_APPROVAL_PENDING` | pendingApproval | decide, return, the awaiting list, the daily task, the desk |
| `ADJ_CANCELLABLE` | draft, pendingApproval | the cancel; the store's hold |
| `ADJ_TAKES_SIGNED_COPY` | pendingApproval, posted | the signed copy, filed or withdrawn; the paper |
| `ADJ_IS_POSTED` | posted | the integrity report, for what an adjustment should have moved (added 2026-12-28, P5.10b) |
| `PO_RECEIVABLE` | issued | a receipt's create, edit and posting; what is due; what is on order; the short-close |
| `PO_CLAIM_OPEN` | pendingApproval, approved, issued | whether an order may still claim of a request (§7.11) |

`PO_TAKES_SIGNED_COPY`, `PO_COUNTS_AS_ORDERED` and `PO_LOCKS_ITEM_UNIT` hold `closed` since P4
(`modules/administration-procurement.ts:2151`, `:2199`, `:2221`) and do not change.

**A store's retirement** is refused `openDocument` while a document of the four is a draft or awaits approval in it, and
`holdsStock` while a row of it is above zero. The two are asked one after the other, documents first, so each checker is
registered with the word it answers: today all of them run at once (`warehouses/warehouses/warehouse-holds.ts:27-32`),
and a posting that turned a draft into stock between two of them would be missed. An open order holds every store its
lines name, as built (`procurement/purchase-orders/purchase-order.repository.ts:301-307`), also one whose lines have all
come: a return may make them due again.

### 7.6 The ledger's functions

`warehouses/stock/index.ts` exports these for the four documents; the reads of §7.13 to §7.15 have their own.

```ts
stockReady(): Promise<void>; // both collections and their indexes exist
ensureStockRows(pairs: readonly { warehouseId: string; itemId: string }[]): Promise<void>; // outside the transaction

interface StockLeg {
  index: number; // the line's place in its document, for a refusal's lines.<i>
  lineId: Types.ObjectId;
  warehouseId: Types.ObjectId; itemId: Types.ObjectId; itemCode: string; unitId: Types.ObjectId;
  kind: AdministrationStockMovementKind; qty: number;
  reasonCode: string | null; reason: string | null;
  unitCostMinor: number | null; currency: string | null;
}

/** The one writer, inside the caller's transaction. */
postStockLegs(
  legs: readonly StockLeg[],
  source: { docType: AdministrationStockDocumentKind; docId: Types.ObjectId; docNumber: string },
  act: { at: Date; byUserId: Types.ObjectId },
  session: ClientSession,
): Promise<{
  branches: string[]; // each branch whose stock moved, once
  crossed: { warehouseId: string; itemId: string; itemCode: string; onHandQty: number; minQty: number }[];
  posted: ReadonlySet<string>; // the lines that wrote a movement
}>;
```

**What `postStockLegs` does, in this order:**

1. **The facts, read in the session** through their owners: `itemPostingFactsOf` (unit, `stockTracked ?? true`, active,
   `minQty`) and `warehousePostingFactsOf` (branch, active). Every line is judged on its item's facts, one that will
   write no movement too; the store's are judged only when some line has a leg.
2. **Which lines have a leg.** A receipt hands in every line that accepted something, and one whose item is not a stock
   item has none. On an opening or an adjustment it is refused, since the item was a stock item when the line was
   written. A return hands in only the lines whose `movedStock` is true, and their items' kind is not asked again. A
   document none of whose lines has a leg asks nothing of the store, so a receipt of non-stock items alone is posted in
   a retired one.
3. **The legs, sorted** by store, then item, then line, one after another: two postings that share rows meet them in one
   order. Each is one `findOneAndUpdate`. Its filter holds the store and the item; going out, `onHandQty ≥ qty`; for an
   opening, `lastMovementAt: null`. It moves `onHandQty` by ± `qty` and `moveSeq` by 1, sets `lastMovementAt` to the
   later of itself and `at`, and answers the row after it.
4. **The movements,** in one insert, each with the `moveSeq` its leg returned. A first movement (`moveSeq` 1) raises its
   item's `__v`, all items in one write through the items' own function (§1.3 item 6).

**What refuses a leg** is the codes that P5.1 brings to §4.4's first table, and a line of an item that is not stocked. A
retired **item** refuses a receipt and an opening (OD-70 A); a retired **store** refuses all six kinds (OD-70 B).

- **Which lines are short is one function,** `shortLines`, asked before an adjustment is posted (§7.3) and when a leg is
  refused, from the stock as it stood before the document (§4.4; corrected 2026-12-25, P5.1: not after the leg was
  undone), so on the same stock both give one answer. Per store and item it takes the document's lines in the order of
  step 3, starting from what is on hand. A line that would go below nought is named, with what is there at its turn, and
  left out; the lines after it go on from there.
- **The filter is the guard.** A leg that matched nothing reads its row again in the session, to say why, and throws; a
  null returned inside `unitOfWork` would commit what came before it.
- **`ensureStockRows` writes nothing once the rows exist** (§1.5 C13), so it never waits on a running posting. Two first
  uses of one row meet on `ux_warehouse_item`; the loser's duplicate is swallowed, since the row it wanted is there.
- **`crossed`** holds the rows that went from above the item's minimum to it or below, compared before the row's first
  leg of the posting and after its last, so a document that takes out and brings in again reports nothing.

### 7.7 A posting, step by step

**Outside the transaction,** in this order: the document under the key's scope (404), its reach (403), its status (422),
its version (409); the pair of §7.12; the document's own rules on what is read now (§4.4); `ready()` of every collection
it writes; the store's named keeper and their name, through the module's people (`administrationPeopleService.keepers`),
as an adjustment reads them at its submission; `documentNumberAt`; the year's counter ensured; `stockReady()`, and
`ensureStockRows` for the lines that may move stock; the test hook `<document>.post.beforeWrite`. Of an opening's own
rules, its having a line is asked here and no other: what its items and its store refuse is the ledger's, asked inside
(§7.6), and no keeper is read, for it stores none (§6.9; corrected 2026-12-25, P5.4). **Where the rules read what
another posting may just have moved,** as a return's read its receipt, a refusal is thrown only of a document that is
still the draft it was: it is read again first, and its own status or version answers before them. Else the second of
two postings of one return could be told `qtyTooLarge` for the quantity that its own twin had just taken (added
2026-12-27, P5.7b). A receipt's posting does the same, and so does the edit of a draft receipt, for both are judged by
the order that another posting may just have filled (added the same day, P5.8a). **The rows made ready for a receipt**
are those of every line that accepted something, of an item that no store keeps too: its kind is asked inside, where it
may have changed. Such a row stays at nought and never moved, so no list shows it and no store is held by it (added
2026-12-27, P5.8a).

**Inside one `unitOfWork`.** `at` is read at the start of each attempt, and `postedAt` is that same instant.

| # | Write | Filter | A miss |
|---|---|---|---|
| 1 | the number: `$inc` on the series' counter | the counter's key | 409; the counter is ensured again at the next try |
| 2 | the head: `posted`, `number`, `businessDate`, the poster, the keeper, `__v` + 1 | `_id`, the key's scope, `__v`, status draft | the document is read again: 404, 422, or 409 `STALE_DOCUMENT` |
| 3 | what the document claims: a receipt of its order (§7.8); a return of its receipt, then of its order (§7.9); an opening nothing | there | there |
| 4 | the requests, when the order closed or a quantity went back to them (§7.9, §7.11) | there | there |
| 5 | the legs, the movements, the first movements' items (§7.6) | §7.6 | §7.6 |
| 6 | what only the posting knows: a receipt's `movedStock` per line, a return's `gaveBack`; `__v` stays, for nobody has seen step 2's | `_id` | none; it is the row of step 2, held by this transaction |

- **The number comes first,** so two postings of one series meet on their first write and the loser repeats the least.
  **The head comes second** and is the guard against a second posting: the same draft posted twice has one winner.
- **An adjustment's posting** has no step 1: its number is older. Its step 2 is the appended decision (§7.3).

**After the commit, in this order:** the audit rows, one for the act and one for each other document whose status it
changed; the signals; the notices; the events, `item.belowMin` last (§10, §11). A failure of any of them does not undo
the posting.

### 7.8 What a receipt does to its order

`receivePurchaseOrderLines({ purchaseOrderId, warehouseId, lines: { index, poLineId, acceptedQty }[] }, by, session)`,
called at step 3. `by` is the poster and the instant.

1. **One write of the order.** Its filter holds `_id`, `PO_RECEIVABLE`, and for every line of the receipt that the
   order's line exists, that its `deliveryWarehouseId` is the receipt's store, and that `receivedQty + acceptedQty ≤ qty
   − cancelledQty` (`everyLineHasRoom`, `shared/line-moves.ts:30-61`, whose counters and bounds are widened). It raises
   each line's `receivedQty` by its id, and `__v` once. A receipt that accepted nothing is written too, with zeros: the
   order's version moves, so a cancel judged before it is refused.
2. **On the order that write returned:** `receiptStatusOf` (§7.4); then a second write stores `receiptStatus` and, when
   nothing is to come on any line, `closed` and `closedAt`, with `closedByUserId` and `closeReason` left null.
3. **An order that closed** settles its requests (§7.11). A receipt gives nothing back, whatever it refused: the refused
   goods are still to come.

A miss is told from the order read again in the session, in §4.4's words, with what is left now. It answers the order as
it now stands, whether it closed, and the requests that were written.

### 7.9 What a return does

At step 3, the receipt first: one write whose filter holds `_id`, `posted`, and per line `returnedQty + qty ≤
acceptedQty`; it raises `returnedQty` and `__v`. A miss reads the receipt again on the session and answers in §4.4's
words, the return's own status having been settled at step 2 (added 2026-12-27, P5.7b). Every line counts here and on
the order, those that moved no stock too. Then `giveBackReceivedLines({ purchaseOrderId, lines, entryError }, by,
session)` reads the order in the session and does one of these, holding in its filter the status it read:

| The order is | A real return (OD-36 A) | An entry error (OD-84 B) |
|---|---|---|
| issued | `receivedQty − q`: the goods are to come again; `receiptStatus` worked out again. `gaveBack` yes | the same |
| closed by a receipt (`closeReason` null) | nothing is written. `gaveBack` no | row 13: `issued` again, `closedAt` cleared, `receivedQty − q`, `receiptStatus` worked out again. `gaveBack` yes |
| closed short (`closeReason` set) | nothing is written. `gaveBack` no | it stays closed and full: `receivedQty − q`, `cancelledQty + q`, and `q` goes back to the requests, the newest first (`releasedSourcesOf`; §1.3 item 1). `gaveBack` yes |
| cancelled | cannot be: a posted receipt refuses the cancel | cannot be |

- **The filter also asks `receivedQty ≥ q`.** A miss there breaks the invariant of §7.15, so it is an internal error, as
  a request's give-back is (`procurement/purchase-requests/purchase-request-progress.ts:126-130`).
- **A reopened order's requests stay closed.** Their part ended at the ordering (design §5.4).
- **A reopened order may name a store or an item retired since.** It then takes no receipt of that item, nor one that
  moves stock into that store, until the row is active again, and can be closed short.
- **Stock goes out** by the legs of `movedStock` lines, and a store that no longer holds the goods refuses the return. A
  retired item is returned all the same (OD-70 A).
- **A receipt learns of its returns through a registry,** `registerGoodsReceiptReturnReader`, since the returns import
  the receipts and never the other way round. The returns register its answer, the posted returns of the receipts asked
  for.

### 7.10 Ending an order

The orders own a registry, as `procurement/purchase-requests/purchase-request-orders.ts:34-50` is one for the requests:
`registerPurchaseOrderReceiptReader`, whose one question is, for an order and a session, "was a receipt ever posted on
it, and is one in draft?", the draft with its store and its writer. The receipts register the answer, for drafts and
posted ones, in P5.6a; until then the registry answers "never, and none", which is true. Of those posted the last by
`postedAt` is named; a draft is named by its store's code, whoever began it and its Cairo day (added 2026-12-26, P5.6a).

| Act | Asks the registry | Then, in one transaction |
|---|---|---|
| cancel, from `issued` (row 12) | posted → refused, naming the short-close; a draft → refused | as in P4: `cancelled`, all that is held goes back |
| short-close (row 8) | none posted → refused, naming the cancel; a draft → refused | one write, on `__v` and `PO_RECEIVABLE`: what is to come of each line joins its `cancelledQty`, `closed`, the three stamps, `receiptStatus` full. That quantity goes back to the requests, the newest first, in the one pass that settles them (§7.11) |
| a remainder's cancel | only when nothing would be left to come, to name in `nothingLeft` the act that ends the order (§1.5 C2). A draft receipt does not stop it: the order stays where it is. And it is offered only while more than one unit is to come, whatever came: P4's `hasRemainder` counted what stays ordered (added 2026-12-26, P5.5) | as in P4. `receiptStatus` cannot have changed, and is not written |

**The cancel and the short-close ask inside their transaction** (§1.5 C4), after their own write: an order that ended or
moved meanwhile is told that, in the order of §4.2's step 7, and nobody is sent to clear a receipt on an order that has
closed (added 2026-12-26, P5.5). A draft made after the question is not seen, and need not be: its posting is refused,
since the order no longer receives. The answer is never read from `receivedQty`: a receipt wholly refused, or undone by
an entry error, leaves 0 behind it, and such an order ends by a short-close alone.

**Two ask it without a session,** since nothing is written on the answer: the order's record, for its available actions
(§4.4), and the remainder's cancel. `remainderRefusal` (`procurement/purchase-orders/purchase-order-rules.ts:457-481`)
stays pure and takes the answer as an argument.

### 7.11 Closing a request

**The condition** (design §5.4 row 9, `closeCondition`,
`procurement/purchase-requests/purchase-request-lifecycle.ts:261-264`): every line's `orderedQty + cancelledQty ≥ qty`,
and no order holds an open claim. **An open claim** is an order in `PO_CLAIM_OPEN` that still holds more than zero of
the request (`heldSourcesOf`, `procurement/purchase-orders/purchase-order-progress.ts:73-82`).

**`settlePurchaseRequests({ held, givenBack }, { stillClaimed, at }, session)`** takes every request the order still
held something of when it ended, and what the act gives back, if anything, and goes over the requests of both once, in
ascending id; `at` is the act's instant, which `closedAt` stores (corrected 2026-12-26, P5.5: it was `(requests,
stillClaimed, session)`, which named no instant). An `approved` one takes its give-back and a raised `__v` in one write,
and is judged after it; one that is closed already takes its give-back in the same way, `__v` raised too, and is passed
over when it has none, for its order had been reopened. `stillClaimed(ids, session)`, handed in by the orders, says
which are still claimed. One that is not, and meets the condition on the lines just returned, is written `closed` with
`closedAt`. `orderStatus`, worked out again, and `closed` follow in the same transaction and do not raise `__v` a second
time.

- **Writing each request, with nothing to give back too, is what makes the close free of a race** (§1.5 C5): two last
  receipts of two orders of one request each read the other order as open; they meet on the request, one is retried,
  and it closes the request.
- **Who closes a request:** the receipt that completes an order, a short-close, and the request's own remainder cancel.
  An order that is rejected, returned or cancelled gives back all it held, and a remainder's cancel a part, which leaves
  a line open: they close nothing and settle nothing.
- **The request's own remainder cancel** becomes a transaction (it is one write in P4,
  `procurement/purchase-requests/purchase-request.service.ts:942-1000`). It asks the orders for an open claim through
  its registry, with the session, and its one write, still on `__v`, also sets `closed` and `closedAt` when the lines it
  leaves meet the condition. An order's act that ends a claim writes the request too, so the two conflict.
- **A give-back to a closed request** (§1.3 item 2) comes after a reopened order is cut or closed short, or from an
  entry error on an order closed short. `giveBackPurchaseRequestLines`, which stays for the acts that settle nothing,
  asks for an approved request first, then for a closed one. No act calls both functions, so two orders that share
  requests always meet on the first. If nothing of it is left ordered, `orderStatusOf` answers `notOrdered`, beside the
  status `closed`.

### 7.12 Separation of duties

| Pair | Bars | From | Read from |
|---|---|---|---|
| A2 | whoever approved the order | posting its receipt | outcome `approved` alone, in `approvalSteps` and in every round of `approvalRounds` |
| OB1 | whoever wrote or edited the opening | posting it | `preparedByUserIds`; an edit that lands first raises `__v`, and the posting judged before it misses |
| A1, B1 | the creator, the submitter; who decided another step of the round | deciding an adjustment | as an order's (P4's plan §7.6), so whoever only edited the draft may decide it |

- **Refused** 403 `ADMINISTRATION_SEPARATION_OF_DUTIES`, `actor` · the pair. Logins are compared (§1.2, OD-21 B).
- **A2 bars the posting alone.** An approver may write the draft, which tells them that another keeper posts it; `post`
  is then offered disabled, `separationOfDuties`. It is judged once, before the transaction: an order's approvals do not
  change after its issue.
- **A supplier return has no pair** (§1.2, OD-21 B; design §6.6 names none).
- **In the code,** a function beside the chain's, `postingPairRefusal(pair, barred, userId)`. The chain's tables are
  records over every pair (`shared/separation-of-duties.ts:34-42`, `:64-68`), so they are typed over A1, B1 and B3 alone
  when the list grows. Who approved an order is the orders' own answer, in `purchase-order-readers.ts`: P5.6 ships it,
  for `mayPost` (§6.12), and P5.8a the refusal and the pair's name.

### 7.13 The two cards

Both take every quantity from the ledger alone, `onHand`, with the reader's scope in the filter. The range is of Cairo
days, from `cairoDayStart(from)` up to and without `cairoDayStart(to + 1 day)`. With `s(m)` = `+qty` going in and `−qty`
going out; on a card **the opening** is the balance before the range, «رصيد أول المدة», never the document of that name,
whose movements count in `in` like any other:

| Card | Formula |
|---|---|
| Item «كارت صنف»: opening | `Σ s(m)` over the item's movements with `at < from`, in one `$group`; 0 without `from` |
| rows; closing | the movements of the range, each with `after = opening + Σ s` up to and with it, folded in memory and then cut into pages; the last `after`, or the opening |
| Store «كارت مخزن», per item: opening | `Σ s(m)` with `at < from` |
| in, out; closing | `Σ qty` of the range's movements by direction, and per kind; `opening + in − out` |

- **Order.** In one store an item's rows go by `moveSeq`, the order in which they happened to the balance. Over several
  stores they go by `at`, `createdAt`, `_id`. The range is cut by `at` all the same, and two servers' clocks may
  disagree: around a midnight an `out` may then stand before the `in` it rests on, and a card of some days open, or
  pass, below 0. Its closing is right, and nothing corrects it (added 2026-12-28, P5.10b).
- **The range** is required, at most 366 days, except on an item in one store, whose whole history may be read, or all
  of it from a day or up to one (made exact 2026-12-28, P5.10b).
- **Paging.** The rows are cut into pages after the fold; the opening and the closing are the whole range's on every
  page. The store card's rows go by the item's code. So every page of an item's card reads the whole range, and what a
  card reads of the ledger ends after the minute that a file has (§8.3; added 2026-12-28, P5.10b).
- **The store card** is one aggregation up to `to`, a `$cond` splitting opening from range. An item with no movement
  before the end of the range is left out; one that moved before the range alone is there, with nothing in and nothing
  out. A category takes its subcategories, and an unknown one finds nothing (added 2026-12-28, P5.10b).
- **A test holds** that the last `after` of a whole history is the row's `onHandQty`. A card does not compare itself
  with the balance while it is read: a posting between the two reads would look like a fault.

### 7.14 Low stock and what is on order

`GET /stock-balances?level=` over rows that have moved (§6.2): `low` «بلغ الحد الأدنى» when the item's `minQty` is set
and `onHandQty ≤ minQty`; `out` when `onHandQty = 0`, with a minimum or without. The minimum is the item's, compared
with each store's row by itself (OD-09). An item that a store never held is not listed: nothing says the store should
have it. With a level, neither is a retired item or a retired store, since neither takes any more (added 2026-12-25,
P5.2); without one, both are. **The list is one aggregation** over the balances, in `stock-reads.ts`: first the reader's
scope, the rows that have moved, the stores and the item asked for; then the item and the store, joined by `_id` (the
`$lookup` of design §2.4.3); then the category, the search and the level; then the order, item code and store code, with
the page and its total. The file runs the same stages without a page, and hands their cursor to `streamRows`.

**On order** «قيد التوريد», with a level alone, per item and store of the page: `Σ (qty − receivedQty − cancelledQty)`
over the lines delivered to that store, on orders in `PO_RECEIVABLE` and in the branches the reader's
`administrationPurchaseOrder.view` reaches. It is null for a reader without that key, or whose key reaches no branch
(added 2026-12-25, P5.2). The figure is read through the orders' own function, one aggregation per page (§1.5 C25). The
file has no page: before its first row it reads once what is on order for the whole filter, and the names of the
categories, units and branches, as the orders' file reads its buyers
(`procurement/purchase-orders/purchase-order-export.ts:217-220`). It asks for each store and each item of the filter
once, in place of each pair; and a row that was posted after it asked has an empty cell there, since 0 would say that
nothing is coming (added 2026-12-28, P5.10a).

### 7.15 The integrity report

`GET /reports/stock-integrity`, for `administrationStock.view` at the company's level, for one store or all. It reports
and changes nothing. Of design §2.4.8's six checks P5 has four; 2 and 3 are of goods in transit and of counts (P7).

| Check | Must be equal | Remedy, after somebody looked into it |
|---|---|---|
| 1 | per row: `onHandQty = Σ s(m)`, and `moveSeq` = the number of its movements | an operator's command that the owner approves: the ledger is the truth, so the row is set to its movements |
| 4 | per line of a posted document, what it should have moved and its movements by `ix_source`: a receipt `acceptedQty` where `movedStock`, a return `qty` where `movedStock`, an opening `qty`, an adjustment `qty` by its kind; and no movement without such a line | an operator's command that the owner approves |
| 5 | order line: `receivedQty = Σ acceptedQty` of its posted receipts `− Σ qty` of its posted returns whose `gaveBack` is true | the same |
| | request line: `orderedQty = Σ` of what the orders in `PO_COUNTS_AS_ORDERED` hold of it | the same |
| | receipt line: `returnedQty = Σ qty` of the posted returns that cite it | the same |
| 6 | no `approved` request meets the condition of §7.11 | the same |

- **Each check answers how many it found and the first 100,** each with its store, item or document, what was expected
  and what is there. Checks 5 and 6 are not of one store: a store's report leaves them out and says so. Each also says
  how many it compared: the balances, the lines, the counters, the approved requests. Differences go by the document's
  number, or by the store's code and the item's where there is no document (added 2026-12-28, P5.10b).
- **An adjustment closes no difference** (§1.5 C29): it moves the balance and the ledger alike. It follows only where a
  count of the shelf disagrees with the corrected figure.
- **A difference is read a second time, in one transaction, before it is reported.** The first pass is several reads,
  and a posting between two of them would look like drift. The second is of a hundred at a time, each hundred in a
  transaction of its own; and of check 6 what an open order still holds is asked there alone. A row that no posting can
  write, for it lacks an id that every one has, is told as the first pass found it (made exact 2026-12-28, P5.10b).
- **What counts as a difference of check 4** (added 2026-12-28, P5.10b). A line and its movements are compared by the
  store, the item, the kind and the direction, so a line that moved in another store is two differences, and each
  store's report has its own. A posted line that does not say whether it moved stock is held to have moved it. A
  movement that cites none of the four kinds of document, or cites one by something that is no id, is a difference with
  no document: nothing was expected, and its quantity is there. A store or an item that is no longer on file is told by
  its id, or by what stands in the id's place, with no code and no name.
- **What it costs, and whom it tells** (added 2026-12-28, P5.10b). The documents are read 500 at a time, and each read
  of a figure ends after a minute and may use the disk (§8.3). It writes nothing: no row of the trail, no notice, no
  event. Nothing limits how many people ask for it at once.

### 7.16 What waits for what

Every write of a posting is held until its commit, and a second transaction that needs one of them is refused by the
server and retried by the driver. So two postings run one after the other when they share: the series' yearly counter; a
balance row (up to 100); the order; the receipt, between two returns of it; a request, between two acts that end claims
on it; an item, between two first movements of it in two stores, at the go-live.

**The risk is RK-33:** the length of a posting of 100 lines, about 110 round trips, is not measured. The driver stops
retrying after 120 seconds, and the server ends a transaction after 60 by its default; production's setting was not
read. The measure is §12.4's, and is not made: the owner starts the stores without it (2026-12-28, design §16.12). If
real postings turn out slow, the legs first go in one `bulkWrite`, their rows read once after it (§1.5 C27); then comes
the design's answer, a series per branch (OD-58 B), which changes the numbers people see.

## 8. Papers and exports

### 8.1 The three papers

| Paper | Route and key | Prints from, and its mark | On it | Signed by, in order |
|---|---|---|---|---|
| The receipt «إذن استلام», a paper of record (OD-59 A): counted, each print audited | `POST /goods-receipts/:id/print`, `administrationGoodsReceipt.print` | a draft, as a preview with no number, no name and no time, «مسودة», neither counted nor audited; posted, the first print «أصل», then «نسخة رقم n» | the number, the business date, the order's number, the supplier's delivery-note number; the supplier's name and code; the store's name, code and branch; per line a serial, the item's code and name, the unit, delivered, accepted, refused, and the reason of what was refused, with its words (added 2026-12-28, P5.9); the notes | the store's keeper, by name; whoever posted it, by name; whoever delivered, a blank line |
| The return «مرتجع مشتريات», a form: not counted | `POST /supplier-returns/:id/print`, `.view` | posted | the number, the business date, the receipt's number and the order's; the supplier; the store; per line the item's code and name, the unit, the quantity, the reason and its words; the notes | the store's keeper; whoever posted it; the supplier's representative who takes the goods, a blank line |
| The adjustment «تسوية مخزنية», a form: not counted | `POST /stock-adjustments/:id/print`, `.view` | pendingApproval, «غير معتمد», so that it can be signed and filed before the decision (design §11.4); posted | the number, the business date; the store; per line the item's code and name, the unit, the kind, the quantity, the reason and its words; the notes; the approvals | the store's keeper; whoever submitted it |

In any other status: 422 `status` · `notAvailable`. An opening has no paper (design §11.6.1): its counted sheet is its
attachment. The two forms' routes are a `POST` that writes nothing, as the RFQ's paper is
(`procurement/rfqs/rfq.routes.ts:113-117`).

- **What holds for the three:** A4 upright, composed in the browser by a composer of its own
  (`lib/goods-receipt-print.ts`, `supplier-return-print.ts`, `stock-adjustment-print.ts`), through the one print door,
  on the module's letterhead (`lib/administration-letterhead.ts:98-137`) with the office «المخازن». The words are formal
  Arabic, the figures Latin, no form code, no QR. **No paper carries a price or an amount.** Nothing is read at the
  print but the document. The routes answer with all that a paper says, as data; no page printed one before P5.W6a1
  (added 2026-12-28, P5.9). (Added 2026-12-28, P5.W6a1: the three are one paper with lines of their own,
  `warehousePaper`, and print through one function of the letterhead, as the order's and the RFQ's now do. The foot of
  each page names the document and counts its pages, for a receipt of a hundred lines runs to several, and the last line
  of the goods goes with the signatures, so that no signed sheet is without one.)
- **Who prints** (added 2026-12-28, P5.9). The receipt's key must reach the store's branch, for a draft's preview too,
  as an order's must: held over a department it is refused, 403, and the record says `outOfReach`. The two forms go to
  whoever `.view` finds the document for, a department's reader among them.
- **The receipt's counter** is one `$inc` of `printCount` with `lastPrintedAt`, whose filter holds `POSTING_IS_POSTED`
  and the scope that found the receipt; the number printed is the one that write returned, as is all that the paper
  says, and the version stays (`recordPrint`, `procurement/purchase-orders/purchase-order.repository.ts:225-242`, is the
  shape). A print whose audit row then fails, or whose answer is lost, has used its number up, as an order's has (added
  2026-12-28, P5.9). From the second print on, a dialog says first how many times it was printed, and when last.
- **The adjustment's approvals are a printed line per decided step:** its name, who decided it, the date, for the
  outcome `approved` alone, as on an order's paper: one function serves the two, `approvalsOnPaper` in
  `shared/approval-trail.ts` (moved there 2026-12-28, P5.9). Of one that waits they are the steps approved so far. So no
  approver has a line to sign.
- **The names are those of §6.9,** stored when the document left draft: a keeper named on the store later does not
  change a paper already issued. A store without a keeper prints a blank line (P3Q-3). The blocks' titles are the
  composers' words, not settings: they name a part played, not an office.

### 8.2 The cards

They print every row of the range on the screen, whatever page is open, as the custody ledger does, on the company's
report form, `openFleetReport` (`apps/web/src/modules/fleet/lib/fleet-report-print.ts:252`; corrected 2026-12-28,
P5.W6b: this said `printFleetReport`), whose department line is «المخازن» and whose subtitle names the store, the item
and the range. Nobody signs them, and nothing records the print (design §14.7). The composer is
`lib/stock-card-print.ts`; the store card is printed landscape. (Added 2026-12-28, P5.W6b.) The tab opens inside the
click and waits, since a browser blocks one opened after an answer; the card's pages are then read one after another,
and a card that changed meanwhile, or could not be read whole, closes the tab and is not printed. The subtitle says also
what the page said around the card. An item's: its unit; and, over several stores, that it is of every store or of those
within the reach of the account that printed it, with the branch chosen in the top bar, where that narrows what the
account reads. A store's: its branch, and the category. Neither says that what was issued on paper is not taken off
(§9.4), nor when it was read. The item card of every store is printed landscape too, for it has a column more.

### 8.3 Exports

| Route | Key | A row is | Columns, in order |
|---|---|---|---|
| `GET /stock-balances/export` | `administrationStock.export` | a store and an item | store code, store, branch, item code, item, category, unit, on hand, minimum, below the minimum or out, last movement's day; with `level`, on order, for a reader of orders |
| `GET /stock-movements/export` | the same | a movement | date, time, document number, kind, store code, store, branch, item code, item, unit, quantity with its sign, reason, its words, who; then unit cost and currency, for a reader of prices |
| `GET /reports/item-card/export` | the same | a movement, between an opening and a closing row | date, document number, kind, the other side, store code (added 2026-12-28, P5.10b), store, in, out, balance |
| `GET /reports/warehouse-card/export` | the same | an item | item code, item, category, unit, opening, one column per kind, in, out, closing |
| `GET /goods-receipts/export` | `administrationGoodsReceipt.export` | a receipt's line | number, status, business date, branch, store code, store, order number, supplier code, supplier, delivery-note number, line number, item code, item, unit, delivered, accepted, refused, reason, its words, returned, who posted; then unit price, the accepted quantity's amount and currency, for a reader of prices |

- **The filters and the scope.** Each takes its screen's filters, with no paging, and the top bar's branch, under its
  own key's scope, whatever the reader's `.view` reaches. The movements and the cards need the same range as on the
  screen (§7.13); the receipts' is optional, as the orders' is.
- **Prices** (§9.3). In the receipts' file the price columns stand for a holder of `administrationPurchaseOrder.view`,
  and a cell is empty where that key does not reach the order's branch, or where the receipt is not posted, whose record
  says no price to anybody (added 2026-12-28, P5.10a). In the movements' file the cost columns stand only for a holder
  of that key at organization scope. The branch chosen in the top bar narrows the first rule and not the second, as on
  the screens: whoever sees the whole company's orders and chooses a branch then finds no price of an order that another
  branch bought, and still every movement's cost (added 2026-12-28, P5.10a).
- **The mechanics are an order's** (`procurement/purchase-orders/purchase-order-export.ts:211-256`): the reader's
  language, `streamRows` with no cap on rows (§1.5 C23), `typedCell` on every typed text
  (`apps/api/src/shared/utils/csv-cells.ts:6-56`), a `HEAD` request that writes nothing, one `export` audit row per
  download, `downloadExport` in the web. A file is named for its route and day, as `goods-receipts-<day>.csv`.
  (Added 2026-12-28, P5.10a: a typed text that a spreadsheet reads as a day by its English month, as a store's code
  `OCT-01`, stays text too, and so does `+0012`; every file that types its columns so has it, the orders' and
  Marketing's among them.)
  (Corrected 2026-12-28, P5.10b: a card's file is named by whose card it is too, `item-card-<item code>-<day>.csv` and
  `warehouse-card-<warehouse code>-<day>.csv`, for two cards taken on one day had one name. Added the same day, P5.W6b:
  the page names it so too, by the code that the card brought, and by the day alone until a card has come.)
- **How long a file may take** (added 2026-12-28, P5.10a). The read that gives its rows ends after 60 seconds of
  MongoDB's work and may sort on its disk, as Gold's report does (`shared/whole-read.ts`;
  `apps/api/src/modules/gold/gold-integrity.ts:68-69`): a list stops at its page, and a file sorts all that it finds.
  The time counted is the server's work, not a slow download. The orders' file has no such limit yet. What a file of the
  stock reads before its rows, the names and what is on order, has the api's own 30 seconds, and past them the answer is
  503 `QUERY_TIMEOUT` and no file.
- **What is read first, and what the trail says** (added 2026-12-28, P5.10a). The names of a file of the stock are read
  once, before its first header, so a read that fails there is answered as an error and leaves no row. A row whose name
  was not among them is kept, with an empty cell. The receipts' file has the names that each receipt holds. A download
  that breaks, or that its reader leaves, has its row of the trail too, with the rows handed over and that it did not
  end. A row of the trail that cannot be written is alarmed and refuses nothing: the file has gone by then.
- **What a row holds** (added 2026-12-28, P5.10a). «المستوى» of a balance says «نفد الرصيد» at 0, with a minimum or
  without, and else «بلغ الحد الأدنى» where that is so. What left a store is below zero in the movements' file, so that
  the column adds up to what the stores gained. The receipts' file has every status, as the register: a draft with no
  line is one row; a range, which is of days of posting, leaves out what is not posted; and a filter by item finds
  receipts, and gives them with all their lines.
- **The cards' files** (added 2026-12-28, P5.10b). The item card's has the store's code beside its name, since two
  stores of two branches may share a name and stand side by side on a card of every store; it was added after the
  screens of P5.W6 were reviewed. A card is folded whole, so its file is built before its first header and has no cursor
  (`reports/card-export.ts`), as the comparison's of P3 is; its row of the trail is the lists' own, and counts neither
  the opening row nor the closing one. The other side is the supplier, or an adjustment's reason with its words. On a
  store's card a kind that moved nothing is 0.
- **The orders' file** gains the received quantity, between the one ordered and the one cancelled
  (`purchase-order-export.ts:110-115`): what its receipts accepted of the line, less what returns gave back to it (made
  exact 2026-12-28, P5.10a).
- The integrity report, the returns, the openings and the adjustments have no file (§1.2, OD-60 A): their quantities
  leave in the movements'.

## 9. Pages, permission keys, navigation, role bundles

### 9.1 Permission keys, pages and role bundles

Four resources, twelve keys (29 → 41), on four pages (8 → 12) between the purchase orders (65) and the policy, which
stays last (70). They are design §6.2's names, with the export keys added by OD-60 A.

| Page · sort | Key | English label · Arabic label | Slice |
|---|---|---|---|
| `administration.stock` · 66 | `administrationStock.view` | View stock balances and movements · «عرض أرصدة المخزون وحركته» | P5.2 |
| | `administrationStock.openBalance` | Record and post opening balances · «تسجيل الأرصدة الافتتاحية وترحيلها» | P5.4 |
| | `administrationStock.export` | Export stock balances, movements and cards · «تصدير أرصدة المخزون وحركته وكروته» | P5.10a |
| `administration.goods-receipts` · 67 | `administrationGoodsReceipt.view` | View goods receipts · «عرض أذون الاستلام» | P5.6 |
| | `administrationGoodsReceipt.create` | Record and post goods receipts · «تسجيل أذون الاستلام وترحيلها» | P5.6 |
| | `administrationGoodsReceipt.print` | Print goods receipts · «طباعة أذون الاستلام» | P5.9 |
| | `administrationGoodsReceipt.export` | Export goods receipts · «تصدير أذون الاستلام» | P5.10a |
| `administration.supplier-returns` · 68 | `administrationSupplierReturn.view` | View supplier returns · «عرض مرتجعات المشتريات» | P5.7a |
| | `administrationSupplierReturn.create` | Record and post supplier returns · «تسجيل مرتجعات المشتريات وترحيلها» | P5.7a |
| `administration.stock-adjustments` · 69 | `administrationStockAdjustment.view` | View stock adjustments · «عرض التسويات المخزنية» | P5.3a |
| | `administrationStockAdjustment.create` | Create, submit and cancel stock adjustments · «إنشاء التسويات المخزنية وتقديمها وإلغاؤها» | P5.3a |
| | `administrationStockAdjustment.approve` | Approve stock adjustments · «اعتماد التسويات المخزنية» | P5.3b, with the approval type that names it |

- **Every label is worded**, as the orders' are (`administration.module.ts:178-212`), and holds no parentheses
  (`administration.module.spec.ts:405`). A key that posts says so: whoever is given `administrationGoodsReceipt.create`
  is given the posting too.
- The short-close adds no key. `administrationPurchaseOrder.close` has named it since P4 (P4's plan §9.1).

**Role bundles.** Six of the seven ready-made roles exist since Phase 1, and the department requester's since P2.2. P5
adds keys to six:

| Bundle | Keys today → after | Gains | Slice |
|---|---|---|---|
| Storekeeper «أمين المخزن» | 3 → 11 | `administrationStock.view`; `administrationStockAdjustment.view .create`; `administrationGoodsReceipt.view`; `administrationSupplierReturn.view .create`; `administrationGoodsReceipt.print`; `administrationGoodsReceipt.create` | P5.2; P5.3a; P5.6; P5.7; P5.9; P5.12 |
| Procurement officer «موظف المشتريات» | 12 → 13 | `administrationGoodsReceipt.view` | P5.6 |
| Procurement manager «مدير المشتريات» | 15 → 16 | the officer's | P5.6 |
| Administrative affairs manager «مدير الشئون الإدارية» | 8 → 15 | the four `.view` keys; `administrationStockAdjustment.approve`; `administrationStock.export`; `administrationStock.openBalance` (P5Q-8) | P5.2, P5.3a, P5.6, P5.7; P5.3b; P5.10a; P5.12 |
| Master-data administrator «مسؤول البيانات الأساسية» | 11 → 13 | `administrationStock.view`; `administrationStock.openBalance` | P5.2; P5.12 |
| Internal auditor «المراجع الداخلي» | 8 → 14 | the four `.view` keys; both `.export` keys | P5.2, P5.3a, P5.6, P5.7; P5.10a |
| Department requester «منسق طلبات الإدارة» | 3 → 3 | none | — |

- **The grants no bundle may miss,** each held by a spec: every key of the module in at least one bundle, the two that
  start a store since P5.12 (§3); a page's `.view` beside every other key of the page, since a record is read under it;
  `administrationStock.openBalance` in two (P5Q-8); `administrationStockAdjustment.approve` in the affairs manager's,
  who holds every approve key (`administration.module.spec.ts:963-971`), and not in the storekeeper's.
- **The storekeeper** keeps `administrationWarehouse.view`, `administrationItem.view` and `administrationSupplier.view`,
  which the pickers and the register's supplier filter ask for, and gets **no order key**: that is what keeps prices
  from them (§9.3), and why receiving reads its own list.
- **The officer and the manager get no stock key** (design §6.5). They see what arrived on their orders, not what the
  stores hold; the affairs manager, who holds both view keys, sees both.
- **Two bundles export.** The spec that says the auditor alone does (`administration.module.spec.ts:645-648`) gains one
  named exception, the affairs manager's `administrationStock.export` (design §6.5).

### 9.2 Web routes and navigation

| Route | Page | Guard | Slice |
|---|---|---|---|
| `stock` | `StockPage` | `administrationStock.view` | P5.W1a |
| `stock/movements` | `StockMovementsPage` | `administrationStock.view` | P5.W1a |
| `stock-adjustments` | `StockAdjustmentsPage` | `administrationStockAdjustment.view` | P5.W1b |
| `stock-adjustments/awaiting-decision` | `AwaitingDecisionPage`, told which document | `.approve` | P5.W1b |
| `stock-adjustments/new` · `stock-adjustments/:id/edit` | `StockAdjustmentEditorPage` | `.view`, then `.create` | P5.W1c |
| `stock-adjustments/:id` | `StockAdjustmentDetailPage` | `.view` or `.approve` | P5.W1b |
| `stock/opening-balances` · `stock/opening-balances/:id` | `OpeningBalancesPage` · `OpeningBalanceDetailPage` | `administrationStock.view` | P5.W2 |
| `stock/opening-balances/new` · `stock/opening-balances/:id/edit` | `OpeningBalanceEditorPage` | `administrationStock.view`, then `.openBalance` | P5.W2 |
| `goods-receipts` · `goods-receipts/:id` | `GoodsReceiptsPage` · `GoodsReceiptDetailPage` | `administrationGoodsReceipt.view` | P5.W3a |
| `goods-receipts/receivable` | `ReceivableLinesPage` | `administrationGoodsReceipt.create` | P5.W3a |
| `goods-receipts/new?purchaseOrderId=…&warehouseId=…` · `goods-receipts/:id/edit` | `GoodsReceiptEditorPage` | `.view`, then `.create` | P5.W3b |
| `supplier-returns` · `supplier-returns/:id` | `SupplierReturnsPage` · `SupplierReturnDetailPage` | `administrationSupplierReturn.view` | P5.W4a |
| `supplier-returns/new?goodsReceiptId=…` · `supplier-returns/:id/edit` | `SupplierReturnEditorPage` | `.view`, then `.create` | P5.W4b |
| `stock/item-card?item=…&warehouse=…` | `ItemCardPage` | `administrationStock.view` | P5.W6b |
| `stock/warehouse-card?warehouse=…` | `WarehouseCardPage` | `administrationStock.view` | P5.W6b |
| `reports/stock-integrity` | `StockIntegrityPage` | `administrationStock.view`; its read asks for organization scope (§9.3) | P5.W6b |

- Literal segments come before `:id`. **Posting, cancelling, deciding and short-closing are dialogs on the record,**
  never routes, as the orders' acts are.
- **An address that names nothing to start from says where to start.** `goods-receipts/new` without an order and a store
  links to the lines due; `supplier-returns/new` without a receipt links to the receipts' register.
- **The navigation rows** come after the purchase orders and before the policy. A row stands for a register alone; every
  other page is opened from one, and `seed-navigation-administration.spec.ts:223-232` holds the link.

| Row | Route | Icon | Key | Slice |
|---|---|---|---|---|
| Stock · «المخزون» | `/administration/stock` | `layers` (`app-icon.tsx:61`) | `administrationStock.view` | P5.W1a |
| Goods receipts · «أذون الاستلام» | `/administration/goods-receipts` | `inbox` (`:71`) | `administrationGoodsReceipt.view` | P5.W3a |
| Supplier returns · «مرتجعات المشتريات» | `/administration/supplier-returns` | `undo`, new | `administrationSupplierReturn.view` | P5.W4a |
| Stock adjustments · «التسويات المخزنية» | `/administration/stock-adjustments` | `edit`, new | `administrationStockAdjustment.view` | P5.W1b |

- `undo` and `edit` are two names in `apps/web/src/platform/navigation/app-icon.tsx`; the glyphs exist
  (`apps/web/src/shared/ui/icons.tsx:483, :282`). `UndoIcon` points along the reading direction and is flipped under
  right to left, as its comment asks (`:478-481`). (Corrected 2026-12-27, P5.W4a: `undo` is `ReturnIcon`, the same glyph
  turned once for the row and the tile, which one spec asks to be the same; `UndoIcon` stays as its other users draw
  it.)
- **The opening balances have no row.** They are a go-live act, opened from the stock page. *Rejected:* a row under
  `/administration/stock/…`, which would turn the Stock row to an exact match
  (`apps/web/src/platform/navigation/nav-model.ts:95-96`) and stop it lighting on its own pages.
- **What each slice counts,** for the pins of §12.3:

| After | Paths of the module | Rows of the module · of the seed | Screens with no row | Home: tiles · counts |
|---|---|---|---|---|
| P4 | 23 | 9 · 187 | 15 | 8 · 6 |
| P5.W1a | 25 | 10 · 188 | 16 | 9 · 6 |
| P5.W1b | 28 | 11 · 189 | 18 | 10 · 7 |
| P5.W1c | 30 | 11 · 189 | 20 | 10 · 7 |
| P5.W2 | 34 | 11 · 189 | 24 | 10 · 7 |
| P5.W3a | 37 | 12 · 190 | 26 | 11 · 8 |
| P5.W3b | 39 | 12 · 190 | 28 | 11 · 8 |
| P5.W4a | 41 | 13 · 191 | 29 | 12 · 8 |
| P5.W4b | 43 | 13 · 191 | 31 | 12 · 8 |
| P5.W6a | 43 | 13 · 191 | 31 | 12 · 8 |
| P5.W6b | 46 | 13 · 191 | 34 | 12 · 8 |

### 9.3 Organization scope, reach, prices and costs

| What | Key | Where it must reach |
|---|---|---|
| Balances, movements, both cards; an opening's record and register | `administrationStock.view` | the store's branch |
| The integrity report | `administrationStock.view` | organization scope alone; 403 otherwise |
| Every write of an opening: create, edit, post, cancel, its evidence | `administrationStock.openBalance` | **organization scope alone** (OD-69 A) |
| A receipt's, a return's and an adjustment's register and record; its writes | the document's `.view`; its `.create` | the store's branch |
| A receipt's print; a return's and an adjustment's form (added 2026-12-28, P5.9) | `administrationGoodsReceipt.print`; the document's `.view` | the store's branch, for a draft's preview too; wherever that `.view` reads |
| The files of the stock, its cards' from P5.10b; the receipts' (added 2026-12-28, P5.10a) | `administrationStock.export`; `administrationGoodsReceipt.export` | the store's branch, under that key's own scope: it opens no list, and a list's key opens no file |
| The lines due | `administrationGoodsReceipt.create` | each line's delivery branch (design §7.10) |
| The receipts of one order | `administrationPurchaseOrder.view` or `.approve` | the order's branch; its receipts are then read whatever their branch (design §7.10; C30) |
| An adjustment's decision | `administrationStockAdjustment.approve` | the live rung's level (§7.3): organization scope under P5Q-7's default |

- **`administrationStock.openBalance` joins `ADMINISTRATION_ORG_KEYS`** (`shared/org-authority.ts:17-24`) with a reason
  of its own. The helper gives every key one sentence today, "one register and one policy serve the whole company"
  (`:32`): P5.4 gives each key its reason, and this one's is "a store's opening balance is set once for the company, by
  its central desk". No delegate can hold it, since a delegated grant is never organization-wide (`:4-6`).
- **The storekeeper's role is assigned at branch scope,** once for each branch whose stores they keep. At department
  scope the holder reads the whole branch of the copy and can write nothing there (design §6.7).
- **The branch chosen in the top bar** narrows every list, card and export, and refuses a write outside it (ADR-028). It
  does not narrow the integrity report, which is of the whole company or of the store it names (added 2026-12-28,
  P5.10b).

**Prices and costs** (OD-73 A). The API sends null to whoever may not see a figure, and the page then draws no column or
field for it: a dash would read as "no price".

| Figure | Where it stands | Who sees it |
|---|---|---|
| `unitPrice`, `lineValue`, `currency` | a posted receipt's record, from P5.8a, and a posted return's, whose rule is P5.7a's (§6.12; corrected 2026-12-26, P5.6a, and 2026-12-27, P5.7a: a draft of either says no price to anybody); the receipts' file | whose `administrationPurchaseOrder.view` reaches **the order's** branch, stored on both as `purchaseOrderBranchId`: one rule of the orders for the two, `seesOrderPrices` (added 2026-12-27, P5.7b) |
| `unitCost`, `currency` of a movement, null also where it carries none | the movements and their file | whoever holds `administrationPurchaseOrder.view` at organization scope |
| `unitCost` typed on an opening; `showsCosts` tells a cost nobody typed from one held back | its record and its editor | `administrationStock.openBalance` at organization scope, for they type it; or `administrationPurchaseOrder.view` at organization scope; and, in the trail's rows, whoever holds `auditLog.view` (OD-73, audit (i); §10.2; added 2026-12-28) |
| none | the balances, the lines due, the returnable lines, `of-order`, both cards, every register's row, paper, notice and event | nobody |

No page sums a cost (OD-37 A). **Why stock's own pages ask for the whole company:** an order of one branch may deliver
to another. Judged by the store's branch, the movement would show a price to somebody whom the order itself, and its
receipt, hide it from; judged by the order's, every movement would carry a branch that is not its own, for a role nobody
has. *Who that leaves:* the storekeeper's bundle sees quantities alone, on every page; the affairs manager and the
auditor see prices, since both hold the orders' view key at organization scope.

### 9.4 Page notes

Every page follows the pages P2 to P4 built, through the ui-consistency checklist of its slice. **What all of them
share:**

- *Registers and lists* stand in the board frame (`apps/web/src/shared/ui/board-scroll.ts:6-9`), the table scrolling
  sideways inside its card. The number and the status come first, and no code, number or quantity breaks across lines.
  Filters live in the address and are remembered, but for the movements' days and their item (added 2026-12-25, P5.W1a);
  what a link alone asks shows as a chip that can be taken off, the `LinkChip` of `pages/PurchaseOrdersPage.tsx:79`,
  moved to `components/` in P5.W1a. The branch column shows only when the reader sees more than one
  (`lib/purchase-order-view.ts:70-83`).
- *Editors* follow `pages/PurchaseOrderEditorPage.tsx`: Save stays enabled and names what is missing, a refusal is said
  above the form and beside the line it names, a stale save merges on the record as it now is, and an unanswered create
  says that the draft may exist and links to the register, in a new tab, on its drafts alone, or the filters it
  remembers could hide the one looked for (added 2026-12-26, P5.W1c). Lines are cards one under another, as P2's editor
  draws them, so they fit a phone.
- *Records* are one column on a phone. An act held back stands disabled with its reason in words beside it. (Added
  2026-12-28, P5.W6a2: a signed copy's too, on an order and an RFQ as on these.) **A posting's dialog** says what will
  move and that a posted document is never edited; when no answer comes, it closes on the record read again and offers
  no second press before that (`lib/refusals.ts:160`, `maybeStored`).
- *Words.* A draft without a number says «مسودة» in its place, and one cancelled before it had a number says «بلا رقم»;
  an adjustment returned for amendment keeps its number and shows it beside its badge. The badges of a receipt, a return
  and an opening are «مسودة», «مُرحَّل», «ملغى»; an adjustment's are «مسودة», «بانتظار الاعتماد», «مُرحَّلة», «مرفوضة»,
  «ملغاة». The store is «المخزن» everywhere, and a fact on a stored draft (§1.3 item 3).

**The lists.** Prices and costs are as §9.3 gives them; an export button stands for the export's key (P5.W6a2; the
cards' files P5.W6b).

| Page | Columns | Filters | When empty |
|---|---|---|---|
| Stock balances «المخزون», P5.W1a | item code «كود الصنف», item «الصنف», store, unit «الوحدة», on hand «الرصيد», minimum «الحد الأدنى», last movement «آخر حركة»; under a level, on order «قيد التوريد» for whoever sees orders | the item's code or name, store, category; one item as a chip, from the address (corrected 2026-12-25); level «المستوى»: all «كل الأرصدة», at or below the minimum «بلغ الحد الأدنى» (corrected 2026-12-25: this said «تحت الحد الأدنى», which an item at its minimum is not), out of stock «نفد الرصيد» | «لا توجد أرصدة بعد — يدخل الصنف المخزن بإذن استلام أو رصيد افتتاحي أو تسوية مخزنية.»; filtered, «لا توجد أرصدة مطابقة لعوامل التصفية.»; under "low", «لا يوجد صنف بلغ حده الأدنى. لا يظهر هنا صنف بلا حد أدنى، ولا صنف لم يدخل المخزن بعد، ولا صنف موقوف أو في مخزن موقوف.» |
| Movements «حركة المخزون», P5.W1a | date «التاريخ», document «المستند», kind «الحركة», item code, item, store, in «وارد», out «صادر», by «بواسطة», reason «السبب», unit cost «تكلفة الوحدة قبل الضريبة»; newest first | store, item, kind, the document's number, from and to (required; opens on the last 30 days) | «لا توجد حركات في هذه الفترة.»; filtered, «لا توجد حركات مطابقة لعوامل التصفية في هذه الفترة.» |
| Item card «كارت صنف», P5.W6b | date, document, kind, the other side «الطرف الآخر» (the supplier, or an adjustment's reason), on the card of every store the store (added 2026-12-28), in, out, balance «الرصيد»; the first row is the opening «رصيد أول المدة», the last the closing «رصيد آخر المدة»; on a card of several pages, a line after the first and one before the last with how many movements stand on the other pages; over the table of one store's card, the store by its name, its code and its branch (both added 2026-12-28) | the item, asked first; one store or «كل المخازن ضمن نطاقك»; the range, whose start may be left empty for one store: `from=start` in the address, never sent (added 2026-12-28) | between the opening and the closing: «لم يتحرك هذا الصنف في المخزن خلال هذه الفترة.»; of a whole history read to today, «لم يتحرك هذا الصنف في المخزن.»; over every store, a sentence that names the reader's reach and the branch chosen (added 2026-12-28) |
| Warehouse card «كارت مخزن», P5.W6b | one row an item: code, item, unit, opening «أول المدة», in, out, closing «آخر المدة»; over the table the store, by its name, its code and its branch (added 2026-12-28) | the store, asked first; category; the range | «لم يتحرك أي صنف في هذا المخزن حتى نهاية هذه الفترة.»; with a category, the same of it (added 2026-12-28) |
| Adjustments «التسويات المخزنية», P5.W1b | number, status, store, branch, lines «البنود», written by «كتبها», created | status, store, days of creation, search | — |
| Awaiting «بانتظار القرار», P5.W1b | number, store, branch, written by, lines, waiting since | — | «لا توجد تسوية مخزنية ضمن نطاقك بانتظار قرار.» |
| Opening balances «الأرصدة الافتتاحية», P5.W2 | number, status, store, branch, count date «تاريخ الجرد», lines, posted | status, store, days of posting, search | — |
| Lines due «بانتظار التوريد», P5.W3 | grouped by order and store: the order's number, the supplier, the store, the delivery date, «متأخر» once its day has passed; then item code, item, unit, ordered «المطلوب», with what was cancelled of it under it (added 2026-12-27, P5.W3a: the figures would not add up without it), received «المستلم», to come «المتبقي توريده». No price for anybody | store, supplier, search; `purchaseOrderId` as a chip | «لا يوجد ما ينتظر توريده إلى مخازنك في حدود الفرع المختار في الشريط العلوي.»; for one order, «لم يبقَ في أمر الشراء هذا ما ينتظر توريده إلى مخازنك في حدود الفرع المختار في الشريط العلوي.» (corrected 2026-12-28, P5.11b: neither named the branch) |
| Receipts «أذون الاستلام», P5.W3 | number, status, order «أمر الشراء», supplier, store, branch, supplier's note number «رقم إذن تسليم المورد», lines, posted «تاريخ الترحيل»; «به مرفوض» where goods were refused | status, store, supplier, item, days of posting, search; `purchaseOrderId` as a chip | — |
| Supplier returns «مرتجعات المشتريات», P5.W4a | number, status, receipt «إذن الاستلام», supplier, store, branch, reasons «الأسباب», lines, posted | status, store, supplier, days of posting, search; `goodsReceiptId` as a chip | — |

**Stock,** after IT's store (`apps/web/src/modules/it/pages/ConsumablesPage.tsx`).

- *Low* is said in colour and in words, as IT's is (`ConsumablesPage.tsx:289-300`). *Above the filters, until P6 ships*
  (corrected 2026-12-25, P5.W1a: this said under the title, and not that an adjustment may record it): «لا يُخصم من
  الرصيد ما صُرف من المخزن بأذون ورقية حتى يُسجَّل بتسوية مخزنية.» ("What was issued on paper is not taken off the
  balance until a stock adjustment records it", P5Q-9).
- *A row opens* the item's movements in that store, on days that hold the last of them (added 2026-12-25, P5.W1a), and
  from P5.W6b a button on it opens its card, on the same days (corrected 2026-12-28: this said that the row opens both).
  *The header opens* «حركة المخزون», «الأرصدة الافتتاحية» (P5.W2), and from P5.W6b «كارت مخزن» and, for whoever holds
  the key at organization scope, «مطابقة الأرصدة».
- *The movements* show no running balance: the ledger stores none (design §2.4.7), and the item card is the page that
  works one out. While one item is asked for, the header opens its card, on the same store and days (added 2026-12-28,
  P5.W6b). The totals of one item (§4.1) stand above its rows (added 2026-12-25, P5.W1a). A document's number opens its
  record for whoever holds that document's key; for others it is text, and for everybody until that record has its page.
- *The item card* keeps the rule of the fleet's custody ledger
  (`apps/web/src/modules/fleet/pages/CustodyLedgerPage.tsx`): the range picks lines and never changes the balance after
  them. The choice of store does, since the balance is that store's, or the sum of all those in reach. It opens from the
  button on a balance's row, from the item's record and, while one item is asked for, from the movements (made exact
  2026-12-28, P5.W6b). *The warehouse card* opens from the stock page and from the warehouses register
  (`pages/WarehousesPage.tsx:227-245`); its rows open the item's card on the same store and days.
- *The integrity report* «مطابقة الأرصدة» (P5.W6b), of one store or all, runs on a press, for it reads the whole ledger.
  It shows when it was read, how much it compared, and one row a difference (§7.15), and says that it corrects nothing.
  *Clean:* «كل الأرصدة مطابقة لحركاتها.» A holder at a narrower scope is told: «يتطلب هذا التقرير صلاحية عرض المخزون على
  مستوى الشركة كلها.» ("This report needs the stock view permission for the whole company"). The stock page offers them
  no button to it. The branch of the top bar does not narrow it, and the page says so while one is chosen (added
  2026-12-28, P5.W6b).

**Adjustments.**

- *Editor:* the store, from the writable stores; then, per line, the kind first, the item, the quantity, and the
  reason, whose list is that kind's (§5). Beside an outbound line stands what is on hand now, a hint: the draft's own
  figure, else the stock's under `administrationStock.view`, and nothing where neither is known. Where the stock answers
  no row the line says that none shows, not 0; the draft's own figure says 0 of an item the store never held. A line
  that takes out more is marked, and saved all the same. A quantity written in a unit that is not the item's, changed
  since or picked anew, is asked for again, and the line says what it was (§4.4); an item picked by a slip gives the
  quantity back when the first is picked again (added 2026-12-26, P5.W1c).
- *Record:* lines, the trail with its earlier rounds, evidence «المستندات المؤيدة», and from P5.W6a1 the paper, and from
  P5.W6a2 its signed copy, which says so where it was filed before the last submission. The evidence card says before
  the press that a write-off needs a file (OD-76 A).
- *Decide, return, cancel* are the orders' dialogs. **An approval that finds too little on hand** is refused by line,
  with what is there, and tells the approver to return it for amendment or to reject it. The awaiting page is a third
  document in `REGISTERS` (`pages/AwaitingDecisionPage.tsx:52`).

**Openings,** opened from the stock page.

- *Editor:* the store, the count date, then lines of item, quantity and unit cost, which may be left empty and says its
  basis, «تكلفة الوحدة قبل الضريبة». An item that has already moved there is named at Save, with the way out: a stock
  adjustment with the reason «رصيد افتتاحي متأخر». At the hundredth line it says that a second opening takes the rest.
  Above the lines: «لا تُدرج ما ورد على أمر شراء لم يُرحَّل إذن استلامه بعد، فترحيله يضيفه إلى الرصيد.» ("Leave out what
  came on a purchase order whose goods receipt is not posted yet: posting it adds it to the balance", P5Q-2). The count
  date is filled in by nobody, and no day after today is taken. A second line of an item is marked before any save, and
  holds it. Where an item is counted in another unit since, its quantity and its cost are both asked for again, each
  beside what it was; Save waits for the quantity alone (added 2026-12-26, P5.W2). The year of the count date is asked
  for in four digits. A Save on a stored draft that changes nothing sends nothing and goes back to the record, so it
  bars nobody from the posting (added 2026-12-27, P5.W2).
- *The second person.* The editor says above the form: «من يكتب الرصيد الافتتاحي أو يعدّله لا يرحّله — يرحّله شخص آخر.»
  ("Whoever writes or edits an opening balance does not post it: another person does") The record lists whoever wrote or
  edited it, «أعدّه», and shows them «ترحيل» disabled with that reason. A posting refused for what only an edit can
  answer tells its reader to ask whoever wrote it for the edit, or to cancel it: an edit of theirs would leave them
  unable to post it (added 2026-12-26, P5.W2).

**Receipts.**

- *Lines due,* after `pages/AwaitingSourcingPage.tsx`. **One button a group, «تسجيل الاستلام»,** opens the editor on
  that order and store; there are no ticks. It came with the editor, P5.W3b, and is drawn for whoever holds both keys
  that the editor's route asks (added 2026-12-27). A draft that exists for the pair is named under the heading, with who
  wrote it, and opens for whoever may read the receipts.
- *Editor:* the supplier, the order, the store and the delivery date are facts at the head; the supplier's note number
  is typed. Each line shows what is still to come, and two boxes: delivered «المُسلَّم من المورد» and accepted
  «المقبول». **Both open empty,** since what came is counted, not confirmed; the accepted box follows the delivered one,
  up to what is to come, until it is typed in. The refused quantity «المرفوض» is worked out; one above zero asks for its
  reason. A line left empty did not come and is not saved. *Added 2026-12-27, P5.W3b:* the reason holds no save, for a
  draft may lack it (§6.4): it is said to be needed before the posting. More delivered than is to come is marked, with
  the reason that fits it, and more accepted holds the save. What is to come is said only where it is known: an order
  that ended, one delivered whole and one of a branch that the top bar leaves out are read alike, as nothing at all. A
  receipt with no line is saved. Once its order takes no more goods a draft cannot be saved, and the form says why.
  *From P5.8a* the server says so of the draft's edit (§4.4), so «تعديل إذن الاستلام» stands disabled with that reason,
  and the form opened by its address says that the receipt cannot be edited, and why. A form that was open already keeps
  what was typed in it, and is not saved (added 2026-12-27).
- *It warns, and does not refuse,* when another draft names the same order and store, and when another receipt of the
  same supplier bears the same note number (OD-58), each with its writer and a link. The post dialog says both again.
  (Corrected 2026-12-27, P5.W3b: only the server compares the note's number, so the editor says the second of a stored
  draft alone, while its box holds the number that was read; a new receipt's record says it right after the first save.
  The editor's links open in a new tab.)
- *Whoever approved the order* is told on the draft: «اعتمدت أمر الشراء هذا، فلا يجوز لك ترحيل إذن استلامه.» ("You
  approved this purchase order, so you may not post its goods receipt") Their «ترحيل» is disabled with that reason.
  (Corrected 2026-12-27, P5.W3a: it said too that they may write the receipt, which an approver without
  `administrationGoodsReceipt.create` may not, nor anybody on an order that has ended.) (Added 2026-12-27, P5.W4b: they
  are told once, under the button that this reason holds, or in the note where another one holds it.)
- *Record:* who wrote it, who posted it and when; lines with delivered, accepted, refused and its reason, and returned
  «المرتجع» once something was; the supplier's papers «مستندات التوريد». (Added 2026-12-27, P5.W4a: and, of a posted
  one, the price of one unit and the value of what was accepted, before tax, where the server names a currency, §9.3.) A
  draft marks the lines that changed since it was saved, and can be cancelled. Once its order takes no more goods it
  says above them that the draft is to be cancelled (added 2026-12-27, P5.W3a; until P5.W4b it said too that nothing
  posted it yet, and that its order could not be cancelled while it stood). *From P5.W4b* «ترحيل», whose dialog names
  the store and what will be added, or says that no balance moves (each line of the draft says whether a store keeps its
  item, `stockTracked`, §6.12; added 2026-12-27, P5.8b); and «مرتجع إلى المورد», for whoever holds both keys that the
  return's form asks. *From P5.W4a* the receipt's returns. The server listed both acts before they had a button,
  `return` from P5.7a and `post` from P5.8a, and until then the page drew none for either, held or not (added
  2026-12-27). *From P5.W6a1* the paper, and how many times it was printed and when last; from P5.W6a2 the signed copy.
- *«ترحيل»* (added 2026-12-27, P5.W4b). It says first what is done: the accepted quantities are added to the balance and
  taken off what is to come, and what corrects one accepted by mistake; or that nothing was accepted; or that no store
  keeps what was; or that the receipt has no line. Then the two warnings of the draft, the store and the order, how much
  by unit, and the lines that are added, each with what the posting will ask of it. Beside them an item that no store
  keeps is not listed, and that is said. A posting is refused by line. The confirm is held once the record lists no
  posting that may be made, with the reason it now gives, or with that the receipt moved on. Once somebody else posted
  it under the open dialog, the lines listed are the ones it moved, `movedStock` (added 2026-12-28).

**Supplier returns,** from a posted receipt.

- *Editor.* It asks first which of the two it is: goods going back, «إرجاع بضاعة إلى المورد», or a receipt typed wrong,
  «تصحيح خطأ في إدخال الاستلام». The second puts that reason on every line, so the two are never mixed, and says that
  nothing goes back to the supplier and that the balance goes down by it. Then the receipt's lines, each with what may
  still be returned «المتاح للإرجاع»; the boxes open empty. *It says what becomes of the quantity,* from the API's own
  answer (§7.9): it is to come again on the order, reopened if the wrong receipt had closed it; or, on an order ended
  short, it goes back to the requests; or, for goods sent back after the order closed, the order does not change. *Added
  2026-12-27, P5.W4b:* no answer is chosen for the writer, and no line is drawn before one is given. A draft with no
  line asks again, for the server stores no answer. Goods that go back are given a reason before the save, and «أخرى»
  its words before the posting. A line left empty does not go back and is not saved. More than is left to return holds
  the save, where that is known. Two saves of one draft never leave both kinds on it.
- *Record* (added 2026-12-27, P5.W4a). Its receipt, its order, its supplier and its store; which of the two it is; what
  becomes of the quantity on the order, once posted what the posting did, and of a draft what posting it would do now;
  who wrote it, and who ended it and when; «المستندات المؤيدة»; and its lines, each with its quantity and its reason. Of
  a draft they say what is left to return now, and mark a line that asks for more, or whose «أخرى» has no words. Of a
  posted one they say the prices, as a receipt's do. *«ترحيل»* says first what leaves the balance and why, then what
  becomes of the order, then lists what leaves; a line that never entered the balance is not listed, and that is said.
  Of a draft with no line it says that it has none. A posting is refused by line, with what is left to return or what is
  on hand. *From P5.W6a1* the paper of a posted one, and from P5.W6a2 its signed copy.

**The purchase order and the request** (P5.W5).

- *The order's record.* A fact, supply «التوريد»: «لم يصل منه شيء», «وصل جزء منه», «لم يبقَ منه ما يُورَّد». The last is
  true of an order received in full and of one ended short. Lines gain, under the quantity, «المستلم: {{qty}}» beside
  «الملغى: {{qty}}»; «المتبقي: {{qty}}» (`pages/PurchaseOrderDetailPage.tsx:638`) becomes «المتبقي توريده: {{qty}}» and
  takes the received quantity off. (Added 2026-12-27, P5.W5a: the supply is said of an order that is issued or closed,
  for the server keeps `notReceived` on one that was never sent. «المتبقي توريده» stands under a line of which something
  came or was cancelled, until the order closes.) The register gains the filter and the column of supply. An issued
  order whose delivery date has passed is marked «متأخر» in both places (P5Q-5), from what they show already. (Added
  2026-12-27, P5.W5a: by the calendar in Cairo, and the day itself is not late. The filter answers as the server keeps
  the word, so «لم يصل منه شيء» finds drafts and cancelled orders too, whose cell is a dash.) *Two labels change their
  words and not their figures* (added 2026-12-27, P5.W5a), for they turn untrue once goods came: `totals.remaining` is
  «قيمة الأمر بعد الإلغاء قبل الضريبة» ("Order value after the cancellation, before tax"), on the supplier's paper too,
  and `lines.held` «نصيبه من الأمر الآن: {{qty}}» ("Its part of the order now: {{qty}}"). A third does on the paper
  alone (added 2026-12-27, P5.W5b): `lines.left` is «بعد الإلغاء: {{qty}}» ("After the cancellation: {{qty}}"), what was
  ordered less what was cancelled, whatever has come of it.
- *The card* «أذون الاستلام» lists the order's posted and draft receipts, with the store, the status and the day, and
  under each its returns: the day, whether it is goods sent back or a correction, with its reasons, and whether the
  order took the quantity back. It is where the buyer sees what a keeper took off the stock (§1.2, OD-21 B). A row links
  only where the reader's key of that document reaches it. (Added 2026-12-27, P5.W5a: one out of reach is listed all the
  same. A return's number was text until P5.W4a gave it a page.) *The steps* gain closed «تاريخ الإغلاق»: by whom and
  why for a short-close «سبب الإنهاء», and «أُغلق باكتمال توريده» for a receipt's. (Added 2026-12-27, P5.W5a: whoever
  ended it stands under «أنهاه», as the server names them. A receipt's closing names nobody.)
- *Short-close* «إنهاء أمر الشراء», a ninth button beside the record's eight (`lib/purchase-order-view.ts:95-104`). The
  dialog lists what is still to come by line, and asks for the reason: «لن يصل المتبقي توريده. يُلغى ويعود إلى طلبات
  الشراء، ويُغلق أمر الشراء ولا يمكن إعادة فتحه.» ("What is still to come will not arrive. It is cancelled and goes back
  to the purchase requests, and the order closes for good"). It names the requests that have closed already
  (`closedRequests`, §6.12), whose part cannot be ordered again. The dialog of an order's remainder names them too.
  (Added 2026-12-27, P5.W5b: both name only those with something of theirs still to come, `closedRequestsToLose` in
  `lib/remainder-form.ts`; one that no line names is kept. The short-close asks no tick, for its body says it. It says
  that the supplier is owed the paper, in words of its own: «صدر أمر الشراء هذا للمورد — اطبعه بعد إنهائه وأرسل إليه تلك
  النسخة، ففيها ما أُلغي.»)
- *Cancel and the remainder's cancel keep their tick* «لم يصل من المورد شيء مما سيُلغى.»
  (`components/PurchaseOrderActionDialogs.tsx:427-444, :546`; `components/CancelRemainderDialog.tsx:378`), for the
  server knows only what was recorded: goods that came and have no receipt yet are known to the reader alone (§1.5 C32).
  What the server does know it refuses: an order with a posted receipt cannot be cancelled, «رُحِّل على أمر الشراء هذا
  إذن استلام — استخدم «إنهاء أمر الشراء».» ("A goods receipt was posted on this order: end the order instead"); one with
  a draft receipt is held, and the refusal names its store and its writer. (Added 2026-12-27, P5.W5b: a cancel overtaken
  by a posting that its page had not read is refused for its version alone. The dialog says the first sentence all the
  same, wherever the record then lists the short-close.) The remainder dialog's own count
  (`lib/remainder-form.ts:64-74`) follows the server's (§1.5 C2). (Added 2026-12-27, P5.W5b: `remainderLeavesNothing`,
  over what is still to come of each line. While its own press is out the remainder's dialog, an order's and a
  request's, judges no box and says nothing of what is left. From P4.W3 until now it did both, and the live signal may
  have the record read again before the answer comes.)
- *Three sentences of the remainder's cancel* tell the reader to cancel the order itself: why the act is held back, its
  dialog's body and its refusal (`apps/web/src/platform/localization/i18n.ts:43180`, `:43226`, `:43261`; in English
  `:21450`, `:21498`, `:21535`). Each gets a second wording in both languages for an order that ends by a short-close,
  with «استخدم «إنهاء أمر الشراء»» in place of «ألغِ أمر الشراء نفسه». The first two follow the act the record offers
  (§4.4), the refusal the act its `message` names. (Corrected 2026-12-27, P5.W5b: the reason and the refusal change
  their first half too, for something is left of an order that goods came on: «لم يبقَ في أمر الشراء ما يُورَّد إلا وحدة
  واحدة» and «لن يبقى في أمر الشراء ما يُورَّد».) *Held acts* (added 2026-12-27, P5.W5b): every act of the record's
  header says why in words under the buttons, each reason once; no phone shows a title.
- *A signed copy filed wrong* can no longer be taken off once the order closes (`PO_SIGNED_COPY_WITHDRAWABLE`,
  `modules/administration-procurement.ts:2162`), by a receipt too. It can still be replaced, and the card says so.
  (Added 2026-12-27, P5.W5a: to whoever may replace it now, and to nobody else.)
- *The request's* orders' card shows beside each order's status its supply. It holds only the orders the reader may open
  (`procurement/purchase-requests/purchase-request.service.ts:481-486`; `components/OrderCitations.tsx:132-135`): **a
  requester with no order key sees no order and no receipt,** is told by notice (§11.1), and sees the request close,
  «مغلق», with its day. (Added 2026-12-27, P5.W5a: the day alone, for nobody closes a request.) The dialog that cancels
  what is left says the condition, not a forecast: the request closes with it if nothing is then left to buy and no
  order that holds any of it is still open. It does not work this out, for it may not see every order; the answer to the
  press shows the status.

**Around them.**

- *Items and stores* (P5.W1a). The item's record gains the card «الرصيد في المخازن» under `administrationStock.view`: a
  row for each store in reach that it entered, from the stock list's own read, under the same sentence on what was
  issued on paper (added 2026-12-25, P5-R8). The item's form leaves the stock box open, as it does the unit: once the
  item has moved, the refusal `ADMINISTRATION_ITEM_KIND_LOCKED` is worded beside the box after Save (`lib/refusals.ts`,
  whose fields gain `stockTracked`). A store that holds stock is refused its retirement with words that exist, «ما زال
  في المخزن رصيد، فلا يمكن إيقافه.»
- *Pickers.* `components/ItemPicker.tsx:29-32` offers the items' search to two keys more (P5.3a, P5.4), and asks for
  stocked items alone: from P5.W1c for an adjustment, retired ones too, each marked (§4.4; added 2026-12-26), and from
  P5.W2 for an opening, the active alone (corrected 2026-12-26: this put both in P5.W1c). What is asked joins the
  search's query key, `stockTracked` too, so two boxes never share an answer. `components/WarehousePicker.tsx` can read
  the writable stores in place of the register (P5.W1c). The filters of the stock's lists search retired stores and
  items too, for what moved in one stays (added 2026-12-25, P5.W1a).
- *The home page.* Four tiles before the policy's, each with its row (§9.2). Two counts, each under its read's own key
  and opening the list it counts: «تسويات بانتظار قرار ضمن نطاقك» (`.approve`), P5.W1b; «توريدات منتظرة إلى
  مخازنك» / "Deliveries due at your warehouses" (corrected 2026-12-27: it said "stores", and the module's English
  screens say "warehouses"), one for each order and store (`administrationGoodsReceipt.create`), P5.W3.
  Both are document counts for the grid's rule (`pages/AdministrationHomePage.tsx:203-209`). Items below their minimum
  are not counted there before P6 (§1.2, OD-61 A).
- *Words that turn wider* (`apps/web/src/shared/lib/errors.ts:245-268, :493-511`; `lib/refusals.ts`):
  `ADMINISTRATION_ITEM_UNIT_LOCKED` names a stock movement too, and `ADMINISTRATION_SEPARATION_OF_DUTIES`, which speaks
  of a decision alone, also of A2 and OB1. `ADMINISTRATION_APPROVAL_CHAIN_MISSING`, which named a department and a value
  band, names the branch too: the chain of a store that names no department is its branch's, or the company's where the
  branch has none (added 2026-12-25, P5.W1b).

## 10. Realtime, signals, audit and events

| Topic | Permission | Invalidates | Slice |
|---|---|---|---|
| `administration.stock`, a signal alone | `administrationStock.view` | `stock` | P5.2 |
| `administration.stockAdjustment` | `administrationStockAdjustment.view` | `stockAdjustments`, and from P5.11a `['executive', 'decisions']` | P5.3a, P5.11a |
| `administration.openingBalance` | `administrationStock.view` | `openingBalances` | P5.4 |
| `administration.goodsReceipt` | `administrationGoodsReceipt.view` | `goodsReceipts`, `purchaseOrders`, and from P5.7a, which makes the subtree, `supplierReturns` (corrected 2026-12-26, P5.6a) | P5.6a; P5.7a |
| `administration.supplierReturn` | `administrationSupplierReturn.view` | the same three | P5.7a |
| `administration.item`, `administration.catalogItem`, `administration.warehouse` (exist) | as built | gain `stock`, whose rows name all three (the unit's added 2026-12-25, P5.2); `administration.item` gains `goodsReceipts` too, for a draft says which of its lines a store keeps (added 2026-12-28, P5.W4b) | P5.2; P5.W4b |
| `administration.purchaseOrder` (exists) | as built | gains `stock`, for what is on order (added 2026-12-25); `goodsReceipts` | P5.2; P5.6 |

Ten topics become fifteen. A topic and its row in the web's registry land together
(`apps/web/src/platform/realtime/realtime.spec.ts:180-214`), so an API slice edits
`apps/web/src/platform/realtime/invalidation-registry.ts:732-786` too.

- **Who joins which room.** A holder at branch scope joins that branch's room, one at organization scope the
  organization's. Whoever holds `.approve` alone joins none, and an adjustment they may decide is read again when they
  return to the tab, as an order is. So are the goods receipts of an order, on its own page (added 2026-12-27, P5.W5a).
  So are a return's record and what is left to return of a receipt, since whoever holds the returns' keys may hold none
  of the receipts' or of the orders' (added 2026-12-27, P5.W4a).
- **No document's row lists `stock` but an order's,** which posts nothing and is what the figure on order is made of
  (corrected 2026-12-25, P5.2): a posting's effect on stock arrives on `administration.stock`, which also reaches a
  reader with no key on the document. The cards sit under `stock`, the lines due under `goodsReceipts`. So does what is
  left to return of a receipt, for it says what a return would do to the order, whose topic reaches no return (added
  2026-12-27, P5.W4a).
- **The integrity report's key sits outside `administrationKeys`** and in no row: it is not live, and shows when it was
  read. `administrationKeys` goes from 8 subtrees to 13.
- **What a write of the web reads again,** whatever signal follows: an adjustment, `stockAdjustments`, `stock`,
  `['executive', 'decisions']`; an opening balance, `openingBalances`, `stock`; a receipt and a return, `goodsReceipts`,
  `supplierReturns`, `stock`, `purchaseOrders`, `purchaseRequests`; an order's act, its four of today
  (`api/purchase-orders-queries.ts`, `PURCHASE_ORDER_SUBTREES`), from P5.2 `stock` and from P5.6 `goodsReceipts`; an
  item's, a unit's and a store's write, their own of today and, from P5.2, `stock` (the order's and the unit's added
  2026-12-25, P5.2); and an item's, from P5.W4b, `goodsReceipts` too (added 2026-12-28).

### 10.1 Signals

The audit's own broadcast carries no branch, and `receive`, `return`, `complete` and `cancel` are not among the verbs it
sends (`platform/realtime.ts:19-31`), so every act signals for itself, after the commit, in the shape of
`signalPurchaseOrder` (`procurement/purchase-orders/purchase-order-audit.ts:67-74`).

| Act | Signals → branch |
|---|---|
| Any act on a stock document, a file linked or taken off and a receipt's print of record among them; a preview and a form tell nobody (added 2026-12-28, P5.9) | its topic → the store's |
| A draft receipt begun, or cancelled | and `purchaseOrder` → the order's (added 2026-12-27, P5.6a: a draft that stands on an order holds back its cancel and its close, §7.10, and whoever may do either can be of another branch than the store's, or read no receipt) |
| A posting that moved stock | and `stock` → the store's, once a posting |
| A receipt posted | and `purchaseOrder` → the order's |
| … that closes its order | and `goodsReceipt` → each delivery branch of the order; `purchaseRequest` → each cited request's |
| A supplier return posted | and `goodsReceipt` → the store's; `purchaseOrder` → the order's, also where the order got nothing back (corrected 2026-12-27, P5.8b: this said when it gave a quantity back; the order's page names the returns of its receipts, and a buyer with no key of receipts or of returns may be in no other room that hears of one) |
| … that reopens its order, or corrects one ended short | and `goodsReceipt` → each delivery branch; `purchaseRequest` → each cited request's |
| An order issued, cancelled, cut or ended short | as today, and `goodsReceipt` → each delivery branch, from P5.6b, with the list it refreshes (corrected 2026-12-26: this said P5.6, when the topic exists). Nothing for one cut or cancelled before it was sent, whose goods were never due (added 2026-12-27) |

- **Each delivery branch** is read from the order's lines **as they were before the act:** `deliveredTo` skips a line
  cancelled whole (`procurement/purchase-orders/purchase-order-progress.ts:149-158`, moved there from the events' file
  2026-12-27), so read after a cut it would leave out the very store whose list just lost a line. A keeper joins no
  order's room: this signal alone refreshes their lines due. The order's own audit file writes the pair, for the order
  feature imports no receipt: `signalDeliveries`, which does not ask the order's status (added 2026-12-27). For a return
  one function of that file does all of it after the commit, the reopened order's row included:
  `auditReceivedLinesGivenBack`, from the order as `giveBackReceivedLines` says it stood before (added 2026-12-27,
  P5.7b). For a receipt too: `auditPurchaseOrderReceived`, with the closed order's row and its requests'. These two tell
  every branch that the order's lines name, that of a line cut whole before among them: nothing is due there, but a
  draft begun before the cut may stand, and whether it is edited or posted follows the order's status (corrected
  2026-12-27, P5.8a: a return's was `signalDeliveries`). Of a return that gave nothing back the order's signal goes
  alone: no row, no branch that its lines name and no request (added 2026-12-27, P5.8b). The store of a receipt that
  closes its order is so told twice, of the receipt and as a branch that the goods went to; whoever hears it reads the
  same again (added 2026-12-27, P5.8a).
- **Every cited request is signaled when its order's status changes,** also one that neither closes nor gets a quantity
  back (§1.5 C14). What the act wrote does not name them all, so their branches are read after the commit, by one
  function that the request feature exports over its `findByIds` (P5.5), for the close, the short-close, the reopening
  and the correction alike.
- **A receipt that does not close its order signals no request.** Nothing is written on one, and whoever sees an order
  on a request by its `.view` is in the order's own room, whose signal reads the requests again too
  (`apps/web/src/platform/realtime/invalidation-registry.ts:781-786`).
- **The stock signal is one function,** `signalStock` in `warehouses/stock/stock-signals.ts`, exported by the ledger's
  index and called by each posting after its commit. It ships with the topic in P5.2, though the first posting calls it
  in P5.3b: the registry's spec refuses a topic that no source names
  (`apps/api/src/platform/realtime/realtime-registry.spec.ts:113-117`).
- Every signal of P5 names its entity as a literal, so the count of dynamic sites stays 19
  (`apps/api/src/platform/realtime/realtime-registry.spec.ts:71`), the hosts of `shared/attachments.ts` passing their
  pair as literals too.
- **`administration.deliveryDue`** is the reference a late delivery's notice carries (§11.3), and no topic. It joins
  `REALTIME_EXCLUDED_ENTITIES` (`apps/api/src/platform/realtime/realtime-registry.ts:446`) with its reason, as
  `hr.attendanceStatusDecisions` (`:494`) did (the two lines read again 2026-12-28, P5.11b).

### 10.2 Audit

The entities are `administration/goodsReceipt/<id>`, `supplierReturn`, `openingBalance` and `stockAdjustment`. **No verb
is new,** so no order of deploys is needed. Amounts appear in clear (OD-73, audit (i)). A movement has no audit row: it
is the record itself, and nothing changes it.

| Act | Verb | What the row says |
|---|---|---|
| create, edit | `create`, `update` | the changed fields, before and after; no row for an edit that changed nothing |
| cancel a draft receipt, return or opening balance | `cancel` | the status before; no reason is asked, and the row names who |
| post a receipt | `receive` | the number, the store, the order's number and its receipt status after; per line the item, delivered, accepted, refused and the reason. No price, on this row or on a draft's: more people read the trail than may see one (§9.3; added 2026-12-27, P5.8a) |
| post an opening balance | `receive` | the number, the store, the count date; per line the item, the quantity and the cost |
| post a supplier return | `return` | the number, the store, the receipt's number, and whether the order got it back, once for the return, since `gaveBack` is one answer (corrected 2026-12-27, P5.7b: this said per line); per line the item, the quantity and the reason; on an order ended short, per line the requests it went back to |
| submit an adjustment | `statusChange` | the number; per line the item, its unit, the kind, the quantity and the reason |
| decide an adjustment | `approvalDecision` | the rung and the decision, written by the host as an order's is; the last approval adds the posted lines |
| return, cancel an adjustment | `statusChange`; `cancel` | the reason; the round, or the status before |
| print a receipt | `administrationPrint` | the paper, `goodsReceipt`, and its `printNumber`; a preview writes none, nor does a return's or an adjustment's form |
| a file linked, replaced or taken off | `update` | the field, `signedCopy` or `attachment` |
| the order that a receipt closes, on the order | `complete` | the status, and the receipt's id and number |
| the order that a correction reopens, on the order | `statusChange` | the status, and the return's id and number |
| short-close, on the order | `cancel`, `scope: 'remainder'`, `shortClosed: true` | the status, the reason; per line the quantity and the requests it went back to |
| a request that closes with an order | `complete`, on the request | the status, and the id and number of the order, whatever ended it (corrected 2026-12-27, P5.8a: this said the document that closed it, which a requester may be unable to open; the order's own row names the receipt) |
| a request's own cancel of what is left | as built | and the status, when it closes the request |
| export | `export` | on `administration/stock/export`, with `report`, which of the stock's four files it was, or on `administration/goodsReceipt/export`: its filters, the rows handed over and whether it ended (as `procurement/purchase-orders/purchase-order-export.ts:246-254`). None for a `HEAD`, or for a file that was refused or whose names could not be read (made exact 2026-12-28, P5.10a), nor for a card on the screen or for the integrity report (added the same day, P5.10b) |

- **A line says which line it is of** (added 2026-12-27, P5.7a): a receipt's its `poLineId`, a return's its `grnLineId`,
  in the rows of their posting too. An order may buy one item twice for one store, so the item's code does not tell two
  lines apart, and an edit from one to the other would leave no row and tell nobody.
- **An order that a receipt leaves open gets no row of its own:** its record lists the receipt, whose row names the
  order, as P4 has it for a request and the order that claims it.
- `recordAct`'s list of verbs (`procurement/purchase-orders/purchase-order-audit.ts:149-152`) gains `complete`.

### 10.3 Events

Nine, emitted in the process after the commit, with no consumer in P5 (OD-56 A); twelve become twenty-one. Each carries
`<document>Id`, `number`, `branchId` and `lineCount`, but for the item's. None carries a name, a reason's words or an
amount.

| Event | Also carries | Emitted by | Slice |
|---|---|---|---|
| `administration.stockAdjustment.submitted` | `warehouseId` | the submission | P5.3b |
| `administration.stockAdjustment.posted` · `.rejected` | the same | the last approval · a rejection | P5.3b |
| `administration.stockAdjustment.cancelled` | the same | a cancel from `pendingApproval` (§7.3 row 7) | P5.3b |
| `administration.item.belowMin` | instead: `warehouseId`, `warehouseCode`, `branchId`, `docType`, `docId`, `number`, `items` of `itemId`, `itemCode`, `onHandQty`, `minQty` | an outbound posting that takes an item from above its minimum to it or below: an adjustment, then a return | P5.3b, P5.7 |
| `administration.purchaseOrder.closed` | `supplierId`, `deliveryBranchIds`, `receiptStatus`, `shortClosed` | the short-close; the receipt that completes the order | P5.5, P5.8a |
| `administration.purchaseRequest.closed` | the submission's facts, `status`, `orderStatus` | whichever act closes it: an order's end, or its own cancel of what is left | P5.5, P5.8a |
| `administration.supplierReturn.posted` | `warehouseId`, `supplierId`, `goodsReceiptId`, `purchaseOrderId`, `reasonCodes`, `at` | the posting | P5.7b |
| `administration.goodsReceipt.posted` | `warehouseId`, `supplierId`, `purchaseOrderId`, `purchaseOrderReceiptStatus`, `at` | the posting | P5.8a |

- **Order in one act:** `goodsReceipt.posted`, then `purchaseOrder.closed`, then one `purchaseRequest.closed` a request.
- `item.belowMin` is one event a posting, however many items cross. `purchaseOrder.closed` takes its branches from the
  lines as they were before, as the signals do. `shortClosed` is written `false` on `.cancelled` today
  (`procurement/purchase-orders/purchase-order-events.ts:82`) and stays so.
- **None is emitted for** an opening balance, a draft, one returned for amendment and then cancelled included, a return
  for amendment, a remainder's cancel, or an order that a correction reopens: `supplierReturn.posted` with `entryError`
  among its reasons is that fact.
- **Each name lands with its emitter,** its schema and its words, `stable`: `event-publishers.spec.ts:180-185` refuses a
  name that nothing references. New words in `events/catalog.ts`: entities «إذن استلام», «مرتجع مشتريات», «صنف», «تسوية
  مخزنية»; the action `posted` «ترحيل». `closed` and `belowMin` exist (`:950, :1050`).

## 11. Notices, the daily tasks and senior management's page

All in P5.11: what an adjustment tells, its daily task and senior management's page in P5.11a, the rest in P5.11b (§3).
Until P5.11a is merged an approver finds an adjustment on the awaiting page (§1.5 C21); no keeper has the lines due
before P5.12.

### 11.1 The notices

Thirteen, after P4's rules (P4's plan §11.1): read after the commit, nobody left out for being the actor, in-app and
e-mail, both languages. **The one variable is the number.** The names below drop the prefix `administration.` The first
three are of the category `approval`, the others `workflow`. Each opens the document it is named after, and
`deliveryDue.late` the lines due on that order. Each is sent once by its act, but for four: the reminder and `stuck`
once a day by `stopKey` (template, adjustment, rung, day), and the two late ones once by template, order and delivery
date. A store is «المخزن» / "Warehouse" in everything a user reads, so the English of two bodies,
`stockAdjustment.approved` and `.rejected`, says "the warehouse's balances" (corrected 2026-12-27, P5.11a: they said
"the store's"), and that of `deliveryDue.late` and `purchaseRequest.goodsReceived` says "warehouse" too (corrected
2026-12-28, P5.11b: they said "store").

| Template | When | To | Subject en / ar | Body en / ar |
|---|---|---|---|---|
| `stockAdjustment.awaitingDecision` | submitted, or the next rung is reached | the live rung's eligible approvers, without the barred | Stock adjustment awaiting your decision / «تسوية مخزنية بانتظار قرارك» | Stock adjustment {{number}} is awaiting your decision. / «التسوية المخزنية {{number}} بانتظار قرارك.» |
| `stockAdjustment.reminder` | daily, once the wait has crossed a Cairo day | the same | Stock adjustment still awaiting your decision / «تسوية مخزنية ما زالت بانتظار قرارك» | Stock adjustment {{number}} is still awaiting your decision. / «التسوية المخزنية {{number}} ما زالت بانتظار قرارك.» |
| `stockAdjustment.stuck` | nobody can decide it where it stands | the override's holders who can open it, without A1 | Stock adjustment with nobody to decide it / «تسوية مخزنية لا يوجد من يبت فيها» | Stock adjustment {{number}} is waiting, and nobody on its approval chain can decide it now. / «التسوية المخزنية {{number}} متوقفة، ولا يوجد الآن في مسار الموافقة عليها من يستطيع البت فيها.» |
| `stockAdjustment.approved` | the last approval posted it | whoever wrote it | Stock adjustment approved / «تم اعتماد تسوية مخزنية» | Stock adjustment {{number}} was approved, and the warehouse's balances were updated. / «تم اعتماد التسوية المخزنية {{number}} وتحديث أرصدة المخزن.» |
| `stockAdjustment.rejected` | rejected | whoever wrote it | Stock adjustment rejected / «تم رفض تسوية مخزنية» | Stock adjustment {{number}} was rejected. The warehouse's balances did not change. / «تم رفض التسوية المخزنية {{number}}، ولم تتغير أرصدة المخزن.» |
| `stockAdjustment.returned` | returned for amendment | whoever wrote it | Stock adjustment returned for amendment / «أُعيدت تسوية مخزنية للتعديل» | Stock adjustment {{number}} was returned to you for amendment. / «أُعيدت إليك التسوية المخزنية {{number}} لتعديلها.» |
| `stockAdjustment.cancelled` | cancelled while it awaited a decision | the approvers it was waiting on | Stock adjustment cancelled / «تم إلغاء تسوية مخزنية» | Stock adjustment {{number}}, which was awaiting your decision, was cancelled. / «تم إلغاء التسوية المخزنية {{number}} التي كانت بانتظار قرارك.» |
| `purchaseOrder.goodsReceived` | a receipt is posted | the buyer | Goods receipt on a purchase order / «إذن استلام على أمر شراء» | A goods receipt was posted on purchase order {{number}}. Its record shows what arrived and what is still to come. / «رُحِّل إذن استلام على أمر الشراء {{number}}، وتعرض صفحته ما وصل وما بقي توريده.» |
| `purchaseOrder.goodsReturned` | a supplier return is posted, a correction included | the buyer | Supplier return on a purchase order / «مرتجع مشتريات على أمر شراء» | A supplier return was posted on purchase order {{number}}. / «رُحِّل مرتجع مشتريات على أمر الشراء {{number}}.» |
| `purchaseOrder.deliveryLate` | the morning after the delivery date, with something still to come | the buyer | Purchase order past its delivery date / «أمر شراء تأخر توريده» | The delivery date of purchase order {{number}} has passed, and not all of it is recorded as received. / «انقضى موعد تسليم أمر الشراء {{number}} ولم يُسجَّل استلام كل ما فيه بعد.» |
| `deliveryDue.late` | the same | the keepers of each store something is still to come to | A delivery to your warehouse is late / «توريد تأخر وصوله إلى مخزنك» | The delivery date of purchase order {{number}} has passed, and items on it are not recorded as received at the warehouse. / «انقضى موعد تسليم أمر الشراء {{number}}، وما زالت فيه بنود لم يُسجَّل استلامها في المخزن.» |
| `purchaseRequest.goodsReceived` | a receipt accepted goods for it | the requester of each request whose share grew, one notice per request and receipt | Items of your request have arrived / «وصلت بنود من طلبك» | The warehouse received items of your request {{number}}. / «استلم المخزن بنودًا من طلب الشراء {{number}}.» |
| `purchaseRequest.deliveryEnded` | a quantity of it was given back by a short-close, or by a correction on an order that was closed short; or, on a request that has closed already, by a remainder's cancel of its reopened order | the requester of each such request, closed ones too | Items of your request will not arrive / «بنود من طلبك لن تصل» | Items of your request {{number}} will not arrive. If the request is closed they need a new one; otherwise they can be ordered again. / «لن تصل بنود من طلب الشراء {{number}}. إن كان الطلب مغلقًا لزمها طلب جديد، وإلا أمكن شراؤها من جديد.» |

- **The keepers** are told through the platform's own recipient, `{ permission: 'administrationGoodsReceipt.create',
  scope: 'branch', branchId }` (`apps/api/src/platform/notifications/notification.service.ts:37-41`), once for each
  branch of a store that something is still to come to: whoever holds the key for that branch or for the whole company,
  a delegate included. The key of the notice names the order and its date, so a keeper of two stores is told once.
- **Whose request grew** follows the order of an order line's sources, the oldest request first (OD-25 A), over the
  quantity accepted: a receipt whose goods were all refused tells the buyer and no requester.
- **A requester is told by login and never told the order's number,** as in P4: the notice names their own request.
- **Not told, on purpose:** whoever wrote a receipt, a return or an opening, whose record shows it; the buyer, of a
  short-close by somebody else, and a requester, of goods sent back to the supplier or of a correction on an order that
  goes on (P5Q-4); anybody, of an item below its minimum (§1.2, OD-61 A).
- **A posting's notices, and a short-close's,** go after the commit, the audit rows and the signals, and before the
  events; a posting tells the buyer first (added 2026-12-28, P5.11b).
- **A request is read as it stands when it is told of** (added 2026-12-28, P5.11b). So a remainder's cancel tells the
  requesters whose requests have closed by then, and nobody of one still open: what was cancelled can be ordered on it
  again.
- **One person may hear twice** (added 2026-12-28, P5.11b). A requester hears that goods arrived once more when the
  right ones come after a return, on a request that has closed too: they were not told that the first went back. Whoever
  is the buyer, a requester and a keeper of one order hears as each, for each notice opens another page.
- **An order cancelled whole** says what it said before the receipts, `purchaseRequest.orderCancelled` (P4's plan
  §11.1), and nothing of its deliveries (added 2026-12-28, P5.11b).
- An act's notice is best-effort: one that cannot be sent undoes nothing, holds back none of the others, and is not sent
  again (made exact 2026-12-28, P5.11b). The daily ones throw, so that a failed run is retried.

### 11.2 The two daily tasks

Both are manifest entries of their own that the worker arms, `0 6 * * *`, through `runDailySweep`
(`shared/daily-sweep.ts`): three tasks become five, the fourth in P5.11a and the fifth, whose code P5.11b ships, in
P5.12 (corrected 2026-12-27: this did not say when). *Rejected:* one task for both, where a failure in one would hold
back the other.

- **`administration.stockAdjustmentApprovals`** sweeps the adjustments awaiting approval as the orders' does. What it
  does with one document (its department left the branch, nobody can decide it, it is not due, its approvers are
  reminded) stands twice already (`procurement/purchase-requests/purchase-request-sweeps.ts:63-94`,
  `procurement/purchase-orders/purchase-order-sweeps.ts:40-61`). With a third user it moves to
  `shared/approval-sweep.ts`, to which each document hands its approvers and its two sends; the requests and the orders
  move onto it with their specs unchanged. The senders and the desk stay in the document's folder: the seed's spec reads
  each template where it is sent (`administration.seed.spec.ts:63-83`), and each desk's row is its own.
- **`administration.lateDeliveries`** pages the issued orders that have a delivery date and something still to come. An
  order is late from the Cairo day after its date, as an RFQ's response day is judged
  (`procurement/rfqs/rfq-sweeps.ts:26-29`), and is read once more just before it is told of (`:49-55`). It sends the
  buyer theirs, and the keepers of every store with something still to come theirs, each person once. The key names the
  order and its date, and no day of the run: an order is told of **once** (P5Q-5), a morning no run took place is made
  good by the next, and the first run tells of every order already late (§15). **Its code ships in P5.11b and its
  manifest entry in P5.12,** with the key that records a receipt: armed earlier it would call every order past its date
  late, whatever came, and use up its one notice.
  - *What the second read asks* (added 2026-12-28, P5.11b): that the order is still issued and late, and what is still
    to come to each store. One whose goods came since its page was read tells nobody, and a store that got the last of
    its own is left out.
  - *Both notices of an order are tried before the failure of either fails the run* (added 2026-12-28, P5.11b), so that
    a template switched off keeps back its own notice alone. The branches are told one after another: two at once would
    each write the one notice of a keeper of both, and one would fail.
  - *Told once* means once for a person, an order and its delivery date (added 2026-12-28, P5.11b). An order whose date
    moved is told of again once the new day has passed, though no act of today moves an issued order's date; one that a
    correction opens again is told of if it was not before, for that date; and whoever is given the key later hears, on
    the next run, of each order that is late at their stores.
  - *Two runs at one moment* leave one notice each (added 2026-12-28, P5.11b). A run that finds a notice written under
    its hand fails and says so, and the next one finds nothing left to say. Each run's log line counts the orders it
    swept, and of them the late, told now or before, those not due, those that moved on and those that failed.

### 11.3 What a deep link opens

`ENTITY_ROUTES` (`platform/notification-target.ts:39-99`) gains two rows:

- `administration/stockAdjustment` → `/administration/stock-adjustments/<id>`, which an approver with `.approve` alone
  opens too (§9.2);
- `administration/deliveryDue` → `/administration/goods-receipts/receivable?purchaseOrderId=<id>`. The id is the
  order's, but the link cannot be the order's: a keeper may not open one. The pair names no record (§10.1), as
  `hr/attendanceStatusDecisions` (`:47`) does not. The lines due are of the branch chosen in the top bar, so a keeper
  who receives at two branches, and has the other one chosen, opens the link on an empty list. The page said then that
  nothing on this order was still to come to their warehouses, which was not so. Its two sentences for a list that no
  filter narrows now speak «في حدود الفرع المختار في الشريط العلوي», as the item's own stock and its card do (added
  2026-12-28, P5.11b).

### 11.4 Senior management's page «بانتظار القرار»

- **One desk,** `warehouses/stock-adjustments/stock-adjustment-desk.ts`, after
  `procurement/purchase-orders/purchase-order-desk.ts`, under the name `administration.stockAdjustment`. It lists the
  adjustments that wait on management (`apps/api/src/platform/approvals/decision-desk.ts:49-51`): under P5Q-7's default
  every one of them, the oldest first, at most the page's own 100.
- **A row** says who wrote it, the number of lines and the store; an adjustment has no amount. `ExecutiveDecisionDetail`
  (`modules/executive.ts:162-183`) gains the kind `stockAdjustment`, with `lineCount` and `warehouseName`. A decision
  there is the adjustment's own act, refused in the same words.
- **The figure** `stockAdjustmentsAwaiting`, "Stock adjustments to approve" / «تسويات مخزنية بانتظار الاعتماد», a count
  by branch, beside the orders' (`platform/company-figures.ts:155-160`; `company-figures.ts:19`), with its icon in the
  web's tile (`apps/web/src/modules/executive/components/FigureTile.tsx:63`).

## 12. Tests

Design §5.16's sixteen obligations apply to the new documents' machines, to the four rows of the order's machine that
wait since P4 and to the request's close; spec 16, transfers, has no subject before P7. Each slice ships its own tests,
takes each of its rules out and sees a test fail, and leaves the coverage thresholds as they are.

### 12.1 Unit specs

| Spec | Is | Slice | Checks |
|---|---|---|---|
| `warehouses/stock/stock-posting.spec.ts` | new | P5.1 | The filter of a leg, field by field, for each of the six kinds: the floor at 0 going out, `lastMovementAt: null` for an opening; the legs' order; a refusal that names the line's place in its document, and every line that fails the same test; `shortLines` over an item that several lines take out and bring in; what each kind refuses of a retired item and of a retired store; the first movement of a row raising its item's `__v`; the rows that crossed their level, downwards alone |
| `warehouses/stock/stock-balance.data.spec.ts` | new | P5.1 | `ensureStockRows` reads first, inserts only what is missing, writes nothing when nothing is, swallows a twin's duplicate key and no other error; it waits for `ux_warehouse_item` |
| `warehouses/stock/stock-guards.spec.ts` | new | P5.1 | Spec 14: every mutator of `BaseRepository` refused on movements, and `createManyUnordered`, which asks no condition, never called; one function changes a balance; the models named in the folder and in `administration-indexes.ts` alone; `postStockLegs` takes a session and opens none; no upsert in it; the files that name `postStockLegs` are listed, one per document, and the list grows with its slice |
| `warehouses/stock/stock-door.spec.ts` | new | P5.1 | The lint rule itself: an import of the ledger's model, repository or data file from another folder of the module is refused, one of `warehouses/stock` is not; the block still refuses `platform/automation`, which a flat block that forgot to repeat it would let through (`eslint.config.js:197-204`) |
| `apps/api/src/shared/base/counter.spec.ts` | changed | P5.1 | `ensure` reads, and writes only when the counter is missing or below its floor. Three modules share the factory, so its other cases stay as they are |
| `shared/counter.model.spec.ts:32-55` | changed | P5.1 | The read is mocked beside the write, and the write is expected only below the floor |
| `shared/line-moves.spec.ts`, `shared/posting-lifecycle.spec.ts` | new | P5.1 | `line-moves.ts` has no spec today: each counter against each bound it is used with, a line that is missing, a line named twice. Specs 1 to 6 of the posting machine: draft, posted, cancelled, and only a draft cancels |
| `modules/administration-warehouses.spec.ts` (contracts) | changed | P5.1 to P5.7 | Each kind has its legs, each leg its direction and bucket; each document's guard sets over every status; each list of reasons, with the kinds an adjustment's reason fits |
| `warehouses/stock/stock.service.spec.ts`, `stock-holds.spec.ts`; `procurement/purchase-orders/purchase-order-to-come.spec.ts` (corrected 2026-12-25, P5.2: the reads themselves run in `administration-stock.spec.ts`) | new | P5.2 | The list's filter by `level`; a row that never moved left out of every level and of what holds a store; what is on order shown only where the order's key reaches; a movement's cost only to a reader of orders for the whole company |
| `catalog/items/item-unit-lock.spec.ts` | changed | P5.2 | The fourth word, `stockMovement`; the kind refused once anything of the item moved (corrected 2026-12-25: `item-rules.spec.ts` was named here too, and needs nothing) |
| `shared/attachments.spec.ts` | new | P5.3a | The flow over a host made for the spec: the draft alone, the author's own upload, the cap, the version, a link that is refused after the upload. The purchase request's own spec stays beside it and passes unchanged; each new document's `-files.spec.ts` holds its category, and a file on its list refused every write once it has left draft (§4.3) |
| `warehouses/stock-adjustments/`: `stock-adjustment-lifecycle`, `-rules`, `-guards`, `-files`, `-audit`, `-events`, and, added 2026-12-25, `-approval` `.spec.ts`; `warehouses/stock/stock-events.spec.ts`, added the same day | new | P5.3a, P5.3b | Specs 1 to 6 and 8 to 13, in the shape of `purchase-order-guards.spec.ts`; every refusal of §4.4; a reason that does not fit its kind; the evidence asked at the submission, where a file still being scanned passes and an infected one alone does not; the Unit of a store with no department; A1 and B1 on a decision, A1 alone on a return; stock asked after the engine and only when it approves, never on a rejection or on a step before the last; the last approval posting in the transaction that decides |
| `warehouses/opening-balances/`: `opening-balance-lifecycle`, `-rules`, `-guards`, `-files`, `-audit` `.spec.ts` | new | P5.4 | OB1 over whoever wrote and whoever edited; every line that already moved named at once, not the first alone; no event |
| `procurement/purchase-orders/purchase-order-receiving.spec.ts`; `purchase-order-receipts.spec.ts`, the registry with no reader, one, two and one that fails (added 2026-12-26) | new | P5.5, the first changed in P5.7 (corrected 2026-12-27: this named P5.8 too, whose posting calls what was there) | Spec 7: `receiptStatusOf`, "full" tested before "nothing received", with a line cut, a short-close and a return that gave back (in `purchase-order-rules.spec.ts`, beside the function; corrected 2026-12-26); the filter of a receipt and of a give-back, field by field; the split of a quantity among a line's requests |
| `purchase-order-lifecycle.spec.ts`, `-rules`, `-guards`, `-audit`, `-events` `.spec.ts` | changed | P5.5, P5.7 | Rows 7, 8, 12 and 13 with their conditions and stamps; for each state of an order crossed with no receipt, a draft one and a posted one, which of the cancel, the short-close and the remainder's cancel answers, and what the others name; an issued order offers its cancel or its short-close, never both and never neither; §12.3's cases |
| `purchase-request-progress.spec.ts`, `-lifecycle`, `-guards`, `-events` `.spec.ts` | changed | P5.5 | `settlePurchaseRequests` writes every approved request it is given, once, in ascending id, with nothing to give back too, and a closed one only when it gets something back; `closeCondition` called; a give-back to a closed request moves the quantity from `orderedQty` to `cancelledQty` |
| `warehouses/goods-receipts/`: `goods-receipt-lifecycle`, `-rules`, `-guards`, `-files`, and, added 2026-12-26, `-audit`, and, added 2026-12-27, `-receivable` `.spec.ts` | new | P5.6a, P5.6b | Delivered, accepted and refused; a surplus; a line of another store, one named twice, a line with no reason; the lines due without a price for anybody; the registry's answer for a draft and for a posted receipt |
| `shared/branch-scope.spec.ts`; `procurement/purchase-orders/`: `purchase-order-audit`, `-guards`, `-progress`, `-to-come` `.spec.ts` (added 2026-12-27) | new; changed | P5.6b | The shared scope rule asked of another field, for each reach and for one that covers nothing; the branches an act signals, by the lines as they were before it, and none for an order never sent; the lines due asked of where each line goes, and handed on with who approved the order |
| `procurement/purchase-orders/purchase-order-readers.spec.ts` | changed | P5.6, P5.7b | Who approved an order: over every round, archived ones too, for an outcome `approved` alone; a delegate and an override by login; and, added 2026-12-27, who sees its prices, by its own branch, and what a posting waits for |
| `warehouses/goods-receipts/goods-receipt-returning.spec.ts`; `goods-receipt-guards.spec.ts`; `procurement/purchase-orders/`: `purchase-order-audit`, `-receiving` `.spec.ts` (added 2026-12-27) | new; changed | P5.7b | What a posted return takes back of its receipt, all its lines or none, and that nothing else writes `returnedQty`; what is told of the order after it, by what the return did to it; the order as it stood, and the order's line of each share given back |
| `warehouses/supplier-returns/`: `supplier-return-lifecycle`, `-rules`, `-guards`, `-files`, `-audit`, `-events` `.spec.ts` | new | P5.7 | `entryError` alone on its return; what it does to an open, a closed and a short-closed order; a return that follows the receipt line's stored `movedStock`, whatever the item's kind is today |
| `shared/separation-of-duties.spec.ts` | changed | P5.4, P5.8a | OB1; A2, whom the orders name as its approvers refused and nobody else |
| `goods-receipt-guards`, `-audit`, `-events` `.spec.ts`; and, added 2026-12-27, `goods-receipt.service`, `-rules`, `-lifecycle`, `-receivable` `.spec.ts`, and `purchase-order-rules`, `-audit`, `-events` `.spec.ts` | changed, new | P5.8a | The posting's order of checks and of writes; the second row on the order it closes and on each request; one stock signal per store's branch and none when no line moved stock. Everything a posting is refused for, in one answer; what a draft's record offers, and why not; a posted one's prices, to whoever sees the orders of the branch that bought; what a draft taken meanwhile by another act is told |
| `goods-receipt-of-order.spec.ts`; `procurement/purchase-orders/purchase-order.service.spec.ts`; with them the specs of the files they stand on (added 2026-12-27) | new, changed | P5.8b | An order's receipts, drafts and posted, whatever their branch, with what went back of each; no price; the order found where its own record finds it, and nowhere else; the order told of every posted return; whether a store keeps each item of a draft |
| `goods-receipt-paper`, `supplier-return-paper`, `stock-adjustment-paper`, `goods-receipt-print`, `stock-adjustment-print`, `goods-receipt.repository`, `supplier-return.repository` `.spec.ts`; the `-files.spec.ts` of the receipts and of the returns, and with them the specs of the files they stand on (corrected 2026-12-28: this named one spec of a paper, and the adjustments' `-files` too, whose copy is P5.3b's) | new; changed | P5.9 | §8.1's papers, status by status: what stands on each, what never does, and no price; the count before the row, and the paper of the receipt that the count answered; the key and the reach of each print, and what the record offers; the signed copies on each document's own guard sets |
| `warehouses/stock/`: `stock-export`, `stock-reads`, and `stock.service`, `stock-guards`; `warehouses/goods-receipts/`: `goods-receipt-export`, and `goods-receipt.service`, `goods-receipt-guards` `.spec.ts`; `purchase-order-export.spec.ts` (corrected 2026-12-28, P5.10a: the exports stood in the row below) | new; changed | P5.10a | Each file as `purchase-order-export.spec.ts` has the orders': its columns in their order and in both languages, each status, level, kind and reason in its words; a column that this reader has not, and a cell that they may not see; a row whose name was not read, kept; the scope of the export's own key; one read with no page, and its limits; a file left, broken, refused or asked for by its headers alone, and what the trail has of each |
| `warehouses/stock/`: `stock-cards`, `stock-ledger-sums`; `reports/`: `item-card`, `card-export`, `report.controller`, `report-guards`, `stock-integrity`, `stock-integrity-rules`; `shared/report-read`; `administration-report-reads`; `procurement/`: `purchase-order-reports`, `purchase-request-reports`; `warehouses/`: `goods-receipt-reports`, `supplier-return-reports`, `opening-balance-reports`, `stock-adjustment-reports` `.spec.ts` (made exact 2026-12-28: this named the first and the fifth of `reports/`) | new | P5.10b | Opening, in, out and closing of a range cut on Cairo days, a month's end in summer time among them; one warehouse in `moveSeq` order, several by their hour; the page cut after the fold; the other side, each document asked once; the cards' columns in their order and in both languages, their names, and what the trail has of them. Each check of design §2.4.8 that P5 can meet, clean and with one planted drift; what differs read again in a transaction, and told only if it still differs; how each feature reads its own for the report, and that nobody else asks |
| the notices', sweeps', desk's and figures' specs of the adjustment; `goods-receipt-notices.spec.ts`, `supplier-return-notices.spec.ts`; `purchase-order-notices.spec.ts`, `-sweeps`, `purchase-request-notices.spec.ts`, `shared/approval-sweep.spec.ts`; and, added 2026-12-28, `purchase-order-progress.spec.ts` and `administration-contention-script.spec.ts` | new; changed | P5.11a, the adjustment's and `approval-sweep`; P5.11b | Each template's audience and record, the barred left out; a requester's notice without the order, sent to a closed request's too, and on a remainder's cancel to a closed request's alone; a late delivery told to the holders of the store's branch, once to a keeper of two, and to nobody of another branch; a late order told once over two runs, once more after its date moves, and not when it came between the read and the send. Whose share of a line a receipt raised. The script of §12.4, run in a process of its own against a server that its spec plays: nothing written without `--write`, nor before all of it was checked, and its verdict |
| web `lib/`: `stock-view`, `stock-adjustment-view`, `stock-adjustment-form`, `opening-balance-form`, `opening-balance-view` (added 2026-12-26, P5.W2), `goods-receipt-view`, `goods-receipt-form`, `supplier-return-form`, `supplier-return-view` (added 2026-12-27, P5.W4a), `goods-receipt-print`, `supplier-return-print`, `stock-adjustment-print`, `stock-card-view`, `stock-card-print`, `stock-integrity-view` (these three added 2026-12-28, P5.W6b) `.spec.ts` | new | the web slice of each | Words, tones and acts; the drafts, their totals, the merge of a stale save, what a refusal points at; each paper in each of its states, Latin digits, no script |
| web `components/paper-print.spec.ts` (added 2026-12-28) | new | P5.W6a1 | What a print says of itself: nothing over one that printed, a tab that the browser blocked, why no paper came, and that one of record may have been counted; the forms one at a time |
| web `components/stock-document-signed-copies.spec.tsx` (added 2026-12-28) | new | P5.W6a2 | For each of the three: when its card stands, and until when; its own words, calls and refusals; why it is held, in words and once; what it sends, with the version; the record read again when the copy would not open; a copy that another took off first; an adjustment's filed before its last submission, and one returned while its first copy is being filed |
| web `components/supplier-documents.spec.tsx` (added 2026-12-28) | new | P5.W6a2 | A supplier's paper that the server could not read: said at the file's box and in the alert, gone once another file is picked, and told from any other refusal; the shared card without the sentence says what it said |
| web `api/reports-queries.spec.ts` (added 2026-12-28) | new | P5.W6b | What answer a card keeps, from page to page and never from card to card; a card read whole for its paper, page after page, or not at all; what names its file; the integrity report by its press alone, read once at each, with a connection and without one |
| a screen spec per page and dialog of §9.4 (web) | new | P5.W1 to P5.W6 | Each by key, status and answer, with a moved version, a lost answer and a failed re-read, as P4's. An amount the reader may not see leaves no column, and no dash; the post button stands disabled for the order's approver, with its reason in words |

### 12.2 Integration

The orders' file is the slowest of the repository (127 cases, 137.5 s on `3a740c621`), and a whole file runs in one
shard. So P5 adds twenty-eight files by act (corrected 2026-12-25, P5.4, 2026-12-26, P5.5 and P5.6a, 2026-12-27, P5.7a,
P5.7b, P5.8a, P5.8b and P5.11a, and 2026-12-28, P5.9, P5.10a, P5.10b and P5.11b: seven, before the openings took two,
the orders and the adjustments three each, the returns four, the receipts eight, the papers and the signed copies one
each, the files, the cards and the integrity report one each, and what the deliveries tell two), over the world of
`helpers/administration-fixtures.ts`, and adds no receipt to `administration-purchase-orders.spec.ts`. What a delivery
tells is in files of P5.11b's own too (corrected 2026-12-27: it was to be in the receipts' and the returns'):

| File in `apps/api/tests/integration/` | Slices |
|---|---|
| `administration-stock.spec.ts`: the ledger, the reads | P5.1, P5.2 |
| `administration-opening-balances.spec.ts`; `administration-opening-balance-postings.spec.ts`, their posting (corrected 2026-12-25, P5.4: they were to be in the file above, whose 1,012 lines they would have made some 2,600; one world, `helpers/opening-balance-world.ts`) | P5.4 |
| `administration-stock-adjustments.spec.ts`, its form too (added 2026-12-28, P5.9); `administration-stock-adjustment-decisions.spec.ts`, from the submission on (added 2026-12-25, P5.3b: one world, `helpers/stock-adjustment-world.ts`); `administration-stock-adjustment-notices.spec.ts`, whom it tells, its daily task and senior management's page (added 2026-12-27, P5.11a: the file of the decisions takes over a minute already) | P5.3a, P5.9; P5.3b; P5.11a |
| `administration-order-closing.spec.ts`: short-close, cancel, remainder and the requests' close; `administration-order-receiving.spec.ts`, what a receipt and a return move of an order (added 2026-12-26, P5.5: one world, `helpers/order-closing-world.ts`); `administration-order-receiving-races.spec.ts`, several receipts at once, and one beside an act that ends the order or a request (added 2026-12-27, P5.8a: these stood in the file before it, which took over a minute) | P5.5, P5.7, P5.8 |
| `administration-goods-receipts.spec.ts`; `administration-goods-receipt-holds.spec.ts`, the register and what a draft holds open of its order and its store; `administration-goods-receipts-due.spec.ts`, what is due at a store (added 2026-12-26, P5.6a: one world, `helpers/goods-receipt-world.ts`); `administration-goods-receipt-postings.spec.ts`, their posting; `administration-goods-receipt-corrections.spec.ts`, a draft whose order has ended, how what was typed wrongly is put right, goods that came or were used before the system heard of them, and who is told a price; `administration-goods-receipt-posting-races.spec.ts`, what meets the draft, its store or its balance; `administration-goods-receipt-order-races.spec.ts`, what meets its order or a request (added 2026-12-27, P5.8a: over the returns' world, and the two of the races share `helpers/goods-receipt-races-world.ts`; in one file the races alone took over a minute); `administration-goods-receipts-of-order.spec.ts`, what whoever reads an order is told of its receipts, and that the order's own rooms hear of what changes them (added 2026-12-27, P5.8b: over the returns' world, for nobody in the receipts' own writes a return; it was to be in the file of what is due, whose run takes a minute already) | P5.6a, P5.8b, P5.9; P5.6b; P5.8a; P5.8b |
| `administration-supplier-returns.spec.ts`; `administration-supplier-return-reads.spec.ts`, the register, what a receipt says of its returns, the prices and what a draft holds of its store; `administration-supplier-return-postings.spec.ts`, their posting; `administration-supplier-return-races.spec.ts`, what meets it (corrected 2026-12-27: one file; one world, `helpers/supplier-return-world.ts`, over the receipts') | P5.7a, P5.9; P5.7b |
| `administration-stock-papers.spec.ts`, the receipt's paper and the return's; `administration-stock-signed-copies.spec.ts`, the signed copy of each, by one table for the two (added 2026-12-28, P5.9: over the returns' world. They were to be in the receipts' and the returns' own files, which hold of them what every route asks first; the receipts' has little room left) | P5.9 |
| `administration-stock-exports.spec.ts`, the three files of the lists, read as Excel reads them, and the received quantity in the orders' (added 2026-12-28, P5.10a: over the returns' world, `helpers/stock-export-world.ts`. One file was to hold the files, the cards and the integrity report, and those of P5 take half a minute to a minute each) | P5.10a |
| `administration-stock-reports.spec.ts`, the two cards and their files; `administration-stock-integrity.spec.ts`, the integrity report: what it compares, each fault that a hand on the database can leave, and what it says beside a posting (corrected 2026-12-28, P5.10b: over the world of the file above, by `helpers/stock-card-world.ts` and `helpers/stock-integrity-world.ts`) | P5.10b |
| `administration-delivery-notices.spec.ts`, whom a posted receipt, a posted return and goods that will not come tell, over the returns' world; `administration-late-deliveries.spec.ts`, the late deliveries' daily run, which the file calls by itself, over the receipts', and which from P5.12 its last case has the scheduler run (added 2026-12-28, P5.11b). The first also holds, after every case, that each notice of a delivery opens what its template is named after and says a number and nothing else | P5.11b; P5.12 |
| `administration-store-start.spec.ts` (added 2026-12-28, P5.12), a store started by the ready-made roles alone, over the returns' world: the acts of §15's steps 4, 7, 8 and 9 in their order, by a keeper who holds the role from the start, since no rehearsal goes before them; and a keeper who receives before their store is opened, which spoils the opening of what came for good | P5.12 |

The fixtures gain an issued order with its store and its keeper, a chain for adjustments, a posted opening, and, from
P5.8a, a posted receipt. Until then a case that needs one writes it, as P4's planted a closed order; P5.8a runs those of
the receipts and of the returns through the route (corrected 2026-12-27, P5.8a: this said that it drops the plant too).
`arrives` begins a receipt and posts it by the routes. `receive` stays beside it, and writes all that a posting writes,
under a number of the year 2000: it gives what no route does, an instant that the case names, a line of no order or a
later step that fails; and it serves `administration-order-receiving.spec.ts` and the file of its races, which ask what
the orders' own functions do. The file of what ends an order posts by the routes (corrected 2026-12-27, P5.8b: this said
that `receive` serves all three). In P5.5 there is nothing to plant, for the acts ask the registry (§7.10): its tests
register a reader that answers for them. The registry holds one reader, the last registered; P5.6 registers the real
one, and those tests then plant receipts.

**The invariant after every case.** Beside P4's `orderedClaims` (`administration-fixtures.ts:459`), an `afterEach` of
all of these files compares over the whole database what §7.15's checks 1 and 5 compare, and the adjustments' two and
the openings' two what check 4 compares of theirs (added 2026-12-25, P5.3b and P5.4). The returns' files compare it of
every receipt and return from P5.7b, and the receipts' from P5.8a: each movement against the line of the posted document
that asks for it, and none without one. Beside it both hold what each line says went back of it, the number, the day and
the names that only a posted one has, and that no year's series has a gap (`receiptsHeldAfterEach`, which the returns'
`returnsHeldAfterEach` asks first; added 2026-12-27); and, from P5.9, that none but a posted one has a signed copy, that
a receipt's prints are on the trail by their numbers, from the first and with no gap, as many as it counts, and that no
return's is (added 2026-12-28). So a case about something else still fails on lost stock. From P5.10b the same hook asks
the integrity report itself, over the whole database (`stockIntegrityHeld`): its four checks find what the file's world
wrote past the routes, each of which the world tells by its document, its store, its item and its two figures, and
nothing else. It adds 30 to 60 ms to a case (made exact 2026-12-28, P5.10b).

What each file must hold beside its criterion of §16:

- **The path.** An order for two stores, issued; at one store a receipt in two parts, a refused quantity, its print and
  its signed copy; the last receipt of the other store closes the order and the request. Each step asserts the
  documents, the ledger, the audit rows, the signals and the events.
- **All of it or nothing.** A receipt whose last of several legs is refused leaves no number, no movement, no balance
  changed, and the order and the requests as they were.
- **Corrections,** each cell of §7.9's table, and a return posted by mistake on an order still issued, put right by a
  new receipt alone. A wrong line on an order ended short: the return, then the adjustment, and the remainder's cancel
  of a request of which another line is still ordered; on a request with nothing ordered that cancel is 422 `lines` ·
  `nothingOrdered`, and lands once the rest is ordered again (§7.2). P5Q-2's two cases: an opening less what is still to
  be received, and an adjustment `issuedOnPaper` where goods were used.
- **What tells nobody of stock.** A receipt of non-stock items alone sends no `stock` signal. One whose goods were all
  refused is posted, moves nothing, closes nothing, and tells the buyer and no requester. A remainder's cancel that
  empties a store's only line still signals that store.
- **The names.** HR's permanent delete rewrites the keeper's or the poster's name, by the id beside it, and no other
  name (§6.9); and a paper whose print it overtakes says the name as it then stands (added 2026-12-28, P5.9).

**Races.** Hooks: `openingBalance.post`, `stockAdjustment.submit`, `.decide`, `.return`, `.cancel` and `.signedCopy`,
`goodsReceipt.post`, `.print` and `.signedCopy`, `supplierReturn.post` and `.signedCopy`, and `purchaseOrder.close`,
each `.beforeWrite`; and, added 2026-12-28, P5.10b, `stockIntegrity.balances.betweenReads`, the one that holds a read;
beside the eighteen of today (`shared/test-hooks.ts:14-32`). A hook runs outside any transaction, so the act it holds
has no lock. **A free race asserts the set of the answers allowed, never one of them** (Fleet's
`fleet-custody-hold-races.spec.ts:148` once turned `main` red). In the table, "hook on" an act holds that act before its
write and lets the other finish; "together" is `Promise.all`.

| Race | Forced by | Must hold |
|---|---|---|
| One draft receipt posted twice | together | one is posted; the other 422 `ADMINISTRATION_INVALID_TRANSITION`, `status` · `posted`, since a write that misses reads the status first (`purchase-order.service.ts:1006-1015` is the shape); one number, one set of movements |
| Two receipts on one order line, together over what is to come | hook on the first's posting | one is posted; the other 422 `ADMINISTRATION_TRANSITION_BLOCKED`, `lines.<i>.acceptedQty` · `qtyTooLarge`, with what is left now, or `purchaseOrderId` · `notReceivable` where the first took all of it (added 2026-12-27, P5.8a); its draft stays |
| Two receipts of one order that both fit | together | both posted, two numbers in a row, `receivedQty` their sum |
| A receipt of a part posted while the order's cancel, short-close or remainder's cancel is on its way | hook on the act | the cancel 409 or 422 `receipts` · `posted`; the short-close 409; the remainder's cancel 409, or 422 `qtyTooLarge` or `nothingLeft` when its cut no longer fits; asked again on the fresh record, the cancel 422, and the other two on the new amount to come |
| The order's cancel, or its short-close, while a draft receipt is being posted | hook on the receipt's posting | the act 422 `receipts` · `draft`; the receipt is posted |
| The same two acts against the saving of a first draft receipt, which no write of the order's meets | together | the act 422 `receipts` · `draft`; or it lands, and the draft stays: its posting answers 422 `purchaseOrderId` · `notReceivable`, nothing moves, and it may be cancelled; or the draft comes second, and is refused so itself (added 2026-12-27, P5.8a) |
| The last receipts of two orders of one request | together | both posted; the request closes once, with one event |
| A short-close that gives back to the later of two requests alone, against the last receipt of another order of the same two | together | both land, the `__v` of each request raised once by each act; no act runs out of retries |
| A request's remainder cancel against the order act that ends its last claim | hook on the remainder's cancel | the cancel 409; asked again on the fresh record, it closes the request, once |
| Two openings of one item in one store | together | one is posted; the other 422 `ADMINISTRATION_OPENING_BALANCE_NOT_FIRST`, whole document refused, no number |
| An opening after a receipt of the same item and store | hook on the opening's posting | the same refusal, naming each line that moved |
| Two returns on one receipt line, together over what it holds | together | one 200, one 422 · `qtyTooLarge` |
| A return and an approved `adjustmentOut` on one row, together over what is there | together | the statuses are one 200 and one 422 `ADMINISTRATION_INSUFFICIENT_STOCK` (the shape of `it-consumables.spec.ts:600-615`); the balance is never below 0 (corrected 2026-12-27, P5.7b: over HTTP, two returns of two receipts; the adjustment is the ledger's own call, together with a return's in `administration-stock`, and on the hook of the return's posting) |
| The first use of one balance row by two postings | together | both 200, one row, `moveSeq` 1 and 2 |
| An item's unit or kind edited while an opening or a receipt of it posts | hook on the posting; then on the edit. No route changes the unit of an item that an order names, so for a receipt the test writes it (added 2026-12-27, P5.8a) | the edit first: a unit's, 409 `ADMINISTRATION_ITEM_UNIT_CHANGED`; a kind's, 422 `lines.<i>.itemId` · `notStocked` on an opening, and on a receipt a line that moves nothing. The posting first: the edit is 409, or 422 `ADMINISTRATION_ITEM_UNIT_LOCKED` or `_KIND_LOCKED`. Never a movement in a unit the item no longer has |
| A warehouse retired while a receipt posts | hook on the posting, the store written retired by the test, since the act itself refuses while a draft stands | 422 `ADMINISTRATION_WAREHOUSE_INACTIVE`, nothing posted. The act asked beside a posting that closes its order is 422 · `openDocument` before its commit and `holdsStock` after, never neither (P5-R19); an order still open would answer `openDocument` by itself (§7.5) |
| The last approval of an adjustment against another posting out of the same row | hook on the decision | 422 `ADMINISTRATION_INSUFFICIENT_STOCK`; nothing decided, nothing posted; the approver may decide again |
| An adjustment's decision against its cancel or its return | hook on the decision | one status; stock moves only with `posted` |
| Two prints of one receipt; and four (added 2026-12-28, P5.9) | together | two copy numbers, two audit rows; four and four, from the first on |
| Two signed copies filed on one document, the first of it or a later one; one filed against a withdrawal; two withdrawals (added 2026-12-28, P5.9) | together, and hook on the copy | one 200, one 409. The loser's upload is deleted where the document had no copy, and stays in Files as history where it had. The next copy is a version after it, or a file of its own once the copy was withdrawn |
| A supplier return posted while its receipt's signed copy is being filed, and the other way round (added 2026-12-28, P5.9) | hook on the copy; then on the posting | the copy 409, its file deleted where the receipt had no copy and kept in Files as history where it had, and it is filed again; the other way, both land |
| Twenty postings of one series at once | together | twenty numbers, no gap, no duplicate, Σ movements = Σ balances (openings; of receipts ten, of ten orders into one balance: added 2026-12-27, P5.8a) |
| A receipt posted while the integrity report is read (added 2026-12-28, P5.10b) | hook between the report's movements and its balances; then five receipts posted one after another, and the report asked again and again until the last is | nothing is found, each time |
| Two runs of the late deliveries (added 2026-12-28, P5.11b) | each held once it has read the order again, until the other has too | each of its people has one notice; either run may fail, and says that it could not sweep the order; the next finds nothing left to say |
| The last receipt, the short-close, the cancel, or a date moved by hand, while a run of the late deliveries has the order's page (added 2026-12-28, P5.11b) | the acts, between the run's two reads | nobody is told of the order; of one of whose two stores the goods came, the other store's keepers and the buyer are |

### 12.3 Existing tests and counts that change (RK-17)

"Module" is `apps/api/src/modules/administration/`, "Web module" `apps/web/src/modules/administration/`. Every number is
`98809ba34`'s, read in the spec itself; a slice reads each again, with a search, before it moves it.

| Pin | Today | After P5 | Slice |
|---|---|---|---|
| Module `administration.module.spec.ts`: keys (`:73-103`), pages and their order (`:107-117`) | 29; 8, sorted 10 to 70 | 41; 12, with 66 to 69 before the policy's 70 | P5.2, P5.3a, P5.3b, P5.4, P5.6, P5.7, P5.9, P5.10a |
| the same: route prefixes (`:118-129`), collections (`:130-142`) | 10; 11 | 17; 17 | P5.1 to P5.7; P5.10b for `reports` |
| the same: scheduled tasks (`:146-150`, one case each `:175-222`), file entities (`:154-173`), of which the order alone answers a delete apart | 3; 4 | 5; 8, the four new ones as the order (§4.3) | P5.11a, P5.12; P5.3a, P5.4, P5.6, P5.7 |
| the same: bundles, key by key (`:448-520`) | storekeeper 3, officer 12, manager 15, master-data 11 | 11, 13, 16, 13 (§9.1) | the slice of each key; P5.12 for the two that start a store |
| the same: the auditor's keys that are no `.view` (`:639-649`), and "no other bundle exports" (`:645-648`) | 2; none | 4; the affairs manager's `administrationStock.export`, by name | P5.10a |
| the same: topics (`:740-757`) | 10 | 15 | P5.2 to P5.7 |
| the same: `ITEM_READ_KEYS` (`:786-803`) | 2 | 4 | P5.3a, P5.4 |
| the same: approval types outside the order's bands (`:880-896`) | the request's | and `administration.stockAdjustment` | P5.3b |
| the same: route census of the order (`:1046-1078`; at `:1194-1258` when P5.5 turned it, with the reader of open claims among what its index registers: noted 2026-12-26) and of the warehouse (`:1112-1127`) | 17; 5 | 18, with `POST /:id/close`; 6, with `/writable` before `/:id` | P5.5; P5.3a |
| the same: the order's hold on a warehouse (`:1097-1099`); `warehouses/warehouses/warehouse-rules.spec.ts:97-111`; API integration `administration-warehouses.spec.ts:507` | a checker is registered alone, and all are asked at once | registered with its word, and open documents asked before stock (§7.5) | P5.2 |
| Module `administration-indexes.spec.ts`: uniques over a whole collection (`:154-159`), numbers (`:165-169`), the order's indexes (`:307-322`) | 4; 3; 5 | 5, with `ux_warehouse_item`; 7; 6, with `ix_delivery_receipt`, which `administration-purchase-orders.spec.ts:4353` holds on the database too (added 2026-12-25) | P5.1; P5.3a to P5.7; P5.2 |
| the same: the models, equal to the manifest's collections (`:185-198`); the seed's steps in order (`:413-468`) | 11 | 17; four counters' steps and two categories' | the slice of each |
| the same: every repository has a service beside it (`:484-487, :507`), and holds `collectionReady` (`:473-481`) | true of all ten | **no service writes through the movements' repository**: the scan learns the ledger, whose wait `stock-posting.ts` holds, and the balance's data file, which it does not see | P5.1 |
| the same: the services that only read (`:489-497`) | `people/people.service.ts` | and `warehouses/stock/stock.service.ts`, which names no write of the ledger: no `postStockLegs`, `ensureStockRows`, `insertLegs`, `.create(`, `updateById` or `findOneAndUpdate` | P5.2 |
| the same: the order of a file's write (`:502-523`), and module `purchase-request-guards.spec.ts:300-311` | read in the request's file | read in `shared/attachments.ts`, and each host's `ready` as a signed copy's is (`:556-582`); the host's two link writes stay in the request's file (`:216-231`) | P5.3a |
| the same: write names it knows (`:501-512`), the request's progress and the order's four acts (`:525-554`), hosts of a signed copy (`:568-578`) | 2 hosts | and each new write, `settlePurchaseRequests`, `close`; 5 hosts | P5.1 to P5.7; P5.5; P5.3b, P5.9 |
| Module `administration-scope-guards.spec.ts`: repositories by kind (`:47-119`), reference-only departments (`:126-135`), acts per branch document (`:332-376`) | 10; 2; "there are two" | 15, the ledger a kind of its own, since no service writes through it and it has no act, and a check that `stock-reads.ts` (P5.2) and `stock-cards.ts` (P5.10b) read under the reader's scope; 3; six | P5.1 to P5.7; P5.5 for the order's `close` |
| the same: the one shape of a branch document's service (`:390-424`, `:480-484`) | every create asks the key's reach over the branch and the top bar, and writes `branchId` from the body once | each row names how its create is authorized: a key's reach over the branch; the company's level, through `assertAdministrationOrgAuthority`, for an opening; the scope its receipt was loaded under, and that receipt's branch, for a return. What is asked of the load, the version and the scope of a write stays for all six | P5.4, P5.7 |
| Module `administration-isolation.spec.ts` (`:125-212`) | the pairs that never import one another | and no order imports `goods-receipts` or `supplier-returns`, and no receipt the returns; `stock` imports no stock document, and of the orders what is on order alone; `reports` reaches the ledger through its index alone | P5.1, P5.6, P5.7, P5.10b |
| Module `purchase-order-lifecycle.spec.ts:191-211`, "what waits for P5's receipts" | rows 7, 8 and 13 have no act; it reads two files, so a third that writes `receivedQty` leaves it green | **widened first to the whole feature**, then turned: one writer of `receivedQty`; two of `closed`, the receiving file for row 7 and the service for row 8 (corrected 2026-12-26: this said one); row 12's condition | P5.5, row 13 too, whose writer is in the receiving file; its caller P5.7 (corrected 2026-12-26) |
| the same: the acts and their keys (`:213-269`) | 9 | 10, with `close` | P5.5 |
| Module `purchase-order-rules.spec.ts:464-501` | "What arrived stays ordered, so all that is still to come may go" (`:484-490`) | **it turns over**: that cut is refused `nothingLeft` and names the short-close (§1.5); and `:499` with it, where one unit to come beside two received is no longer a part to cancel (added 2026-12-26) | P5.5 |
| the same: the acts of an approved and an issued order (`:562-578`); `purchase-order-events.spec.ts:135`, "never closed short" | the cancel and the remainder's | and the short-close; the short-close says `shortClosed: true` | P5.5 |
| Module `purchase-order-guards.spec.ts` (`:68-101, :114-139, :205-248, :411-459, :518-548`) | one writer; three raw writes; seven status writes; six conditional writes; two transactions | the receiving file as a second writer; its writes; `closed`; the order of the cancel's and the close's checks | P5.5, P5.7 |
| Module `purchase-request-guards.spec.ts:88-95, :135-214, :418-435` | four raw writes and one; no status by an order's act; a remainder's cancel of one write | and the settlement's, the one that closes a request; the remainder's cancel in a transaction | P5.5 |
| Module `purchase-order-citations.spec.ts:77-88`, `purchase-request-orders.spec.ts:61-73`; API integration `administration-purchase-orders.spec.ts:3810-3826`; web module `components/purchase-request-action-dialogs.spec.tsx:406` | an order on a request is its number and its status | and its `receiptStatus`; on an RFQ it stays as it is (`purchase-order-citations.spec.ts:119-129`) | P5.5 |
| Module `administration.seed.spec.ts:63-70, :79-130` | the files that send, by name; 20 templates | and the new; 27, then 33 | P5.11a, P5.11b |
| Module `shared/separation-of-duties.spec.ts:30-183`, `shared/document-number.spec.ts:133-260`, `shared/org-authority.spec.ts:37-46, :102-114` | A1, B1, B3; three kinds; six keys at the company's level, with one reason for all | and A2, OB1, with the act `post`; seven; seven, the opening's with a reason of its own | P5.4, P5.8a; P5.3b to P5.8a; P5.4 |
| Module `warehouses/stock/stock-guards.spec.ts`, who posts through the ledger; module `administration-indexes.spec.ts`, whose list of files waits for its collection; module `administration.module.spec.ts` and contracts `modules/administration-warehouses.spec.ts`, who asks for `/writable`, and for which document (added 2026-12-25, P5.4) | the adjustment; the purchase request and the adjustment; the adjustment's key, for the adjustment | each document's service, by name; each document's files; the opening's too | P5.4, P5.6, P5.7, the receipt's posting P5.8a (corrected 2026-12-26); P5.4 for `/writable` |
| Module `warehouses/supplier-returns/`: `supplier-return-guards`, `-lifecycle`, `-rules` `.spec.ts`, `supplier-return.service.spec.ts`; module `administration-scope-guards.spec.ts`, `administration-isolation.spec.ts`, `administration.module.spec.ts` (added 2026-12-27) | a return posts nothing: two acts, two statuses written, one raw write, eight routes; the folder reaches neither the ledger nor the people | three acts, `post` between the edit and the cancel; three statuses; a second raw write, `gaveBack`'s; nine routes; both features reached, by its posting alone, whose order the guard holds | P5.7b |
| Module `warehouses/goods-receipts/`: `goods-receipt-guards`, `-lifecycle`, `-rules` `.spec.ts`; module `administration-scope-guards.spec.ts`, `administration-isolation.spec.ts`, `administration.module.spec.ts`; `warehouses/stock/stock-guards.spec.ts` (added 2026-12-27) | a receipt posts nothing: its record offers three acts, its service loads one to write it twice, ten routes; the folder reaches neither the ledger nor the people; three documents post through the ledger | four acts, `post` between the edit and the cancel; three times; eleven routes; both features reached, by its posting alone, whose order the guard holds; four, and no other in P5 | P5.8a |
| Contracts `modules/administration-warehouses.spec.ts`; web module `administration-i18n.spec.ts`, `lib/goods-receipt-view.spec.ts`, `pages/goods-receipt-detail-screen.spec.tsx`, `pages/goods-receipt-editor-screen.spec.tsx` (added 2026-12-27) | three reasons that hold back an act of the four documents; an ended order's draft is offered its edit; no word for a posting that the server lists | four, with `notReceivable`, which only a receipt says; its edit held, with that reason; the posting drawn nowhere, held or not | P5.8a |
| Module `administration.module.spec.ts`, `procurement/purchase-orders/purchase-order-audit.spec.ts`, `warehouses/goods-receipts/goods-receipt.service.spec.ts`; API integration `administration-goods-receipts.spec.ts`, `administration-goods-receipt-postings.spec.ts`, `administration-supplier-return-postings.spec.ts`, `administration-order-closing.spec.ts` (added 2026-12-27) | eleven routes of the receipts; a return that gave nothing back leaves its order no row and no signal; a receipt's line says nothing of its item's kind; an order's end is tried over receipts and drafts that the test writes | twelve; no row, and the order's signal alone; `stockTracked` on each line, null once the receipt has ended; over those that the routes begin, post and cancel | P5.8b |
| Module `administration.module.spec.ts`, `administration-indexes.spec.ts`, `administration-scope-guards.spec.ts`; module `warehouses/goods-receipts/` and `warehouses/supplier-returns/`: `-guards`, `-lifecycle`, `-rules`, `-files` `.spec.ts`, and the two `.service.spec.ts`; module `warehouses/stock-adjustments/`: `stock-adjustment-guards`, `-lifecycle`, `-rules` `.spec.ts`; contracts `modules/administration-warehouses.spec.ts`; web module `lib/goods-receipt-view.spec.ts` (added 2026-12-28) | 38 keys, two of them the receipts', and 9 the storekeeper's; twelve routes of the receipts, nine of the returns, fifteen of the adjustments; three hosts of a signed copy; a posted receipt offers a return alone, and a posted return nothing; once either is posted, Files takes no write on it; the repository of the receipts has three writes of its own | 39, three, and 10; sixteen, thirteen, sixteen; five; `print` and `signedCopy` too, and an adjustment `print`, while it waits and once it is posted; a write of any file that is not on its list; four, with `recordPrint`. No page draws a button for either act before P5.W6 | P5.9 |
| API integration `administration-catalog.spec.ts`; `administration-goods-receipts`, `-goods-receipt-postings`, `-goods-receipt-corrections`, `administration-supplier-returns`, `-supplier-return-postings`, `-supplier-return-reads`, `administration-stock-adjustments`, `-stock-adjustment-decisions` `.spec.ts` (added 2026-12-28) | the storekeeper's ready-made role with no key that prints; exact records with no signed copy, and a receipt's with no count; what each reader is offered; nothing is written on a posted receipt or return | with the receipt's; `signedCopy`, `printCount` and `lastPrintedAt` among them; the prints and the signed copies too; nothing but its signed copy | P5.9 |
| Module `administration.module.spec.ts`, `administration-scope-guards.spec.ts`, `administration-indexes.spec.ts`; module `warehouses/stock/`: `stock-guards`, `stock.service` `.spec.ts`; module `warehouses/goods-receipts/`: `goods-receipt-guards`, `goods-receipt.service` `.spec.ts`; contracts `modules/administration-warehouses.spec.ts`; web module `administration-api-contract.spec.ts` (added 2026-12-28) | 39 keys; two routes of the stock, both under its `.view`, and sixteen of the receipts; the stock's service asks by that key alone, and one read of the balances starts with the reader's scope; the receipts' service alone asks who sees a price | 41; four, two of them under `.export`, and seventeen; by either key, a list by the one and its file by the other, and three; their file too. The web's spec counts the routes of the stock's file, so it turns here and not with the buttons, in P5.W6 | P5.10a |
| API integration `administration-catalog.spec.ts`; `administration-purchase-orders.spec.ts`, `administration-quotations.spec.ts` (added 2026-12-28) | the affairs manager's role holds 13 keys, none of them an export, and the auditor's 12, two of them exports; each of the two suites reads a CSV file by a function of its own | 14, one of them, and 14, four of them; one reader for the three suites, `helpers/csv-sheet.ts` | P5.10a |
| Module `administration.module.spec.ts`, `administration-isolation.spec.ts`, `administration-scope-guards.spec.ts`, `administration-indexes.spec.ts`; module `warehouses/stock/`: `stock-guards`, `stock.service` `.spec.ts`; contracts `modules/administration-warehouses.spec.ts` (added 2026-12-28) | sixteen routers; the returns alone import the receipts, and only the module's root the returns; three files of the stock only read; its service asks each of its two keys twice | seventeen, the last with five routes; the reports too, which import the ledger, the four documents, the orders and the requests, and which nothing but the root imports; five, with `stock-cards.ts` and `stock-ledger-sums.ts`; and, for the two cards, twice the key that their route hands it. The report's key is asked for the whole company, and its sums by nobody else | P5.10b |
| API integration `administration-stock.spec.ts`; helpers `administration-fixtures.ts`, `order-closing-world.ts`, `stock-adjustment-world.ts` (added 2026-12-28) | after a case each file asks its own sums of the balances and the counters | and the integrity report, with what its world planted told by name (§12.2) | P5.10b |
| Module `warehouses/goods-receipts/` and `warehouses/supplier-returns/`: `goods-receipt-guards`, `supplier-return-guards` `.spec.ts`, and the two `.service.spec.ts`; module `procurement/purchase-orders/`: `purchase-order-guards`, `purchase-order-sweeps` `.spec.ts`; module `administration.seed.spec.ts` (added 2026-12-28) | no act of a receipt or of a return is a notice; a short-close and a remainder's cancel tell nobody; the orders have one sweep, whose two sends alone throw | the posting is, sent by one file of each folder, after the commit and before the events, and never inside the transaction; the short-close tells the requesters of what it gives back, and the remainder's cancel those of closed requests; two, the second with a page of its own, and four sends that throw | P5.11b |
| Web module `administration-i18n.spec.ts` (added 2026-12-28) | the two sentences of an empty «بانتظار التوريد» speak of all the reader's warehouses | they name the branch chosen in the top bar | P5.11b |
| Contracts `modules/administration.spec.ts:127-132, :204-224, :314-322, :337-357, :387-415, :430-433` | 3 kinds; `GRN-2026-000001` as the number of an unknown prefix; 3 locks; 12 events; 20 templates; 3 pairs | 7; `XX-2026-000001`, which no phase plans (P5.6); 4; 21; 33; 5 | as the rows above; events with their emitters, P5.3b to P5.8 |
| Contracts `events/catalog.spec.ts:201-227, :328-335` | 12; the lexicon | 21; the new subjects | P5.3b to P5.8 |
| Contracts `modules/administration-procurement.spec.ts:1836-1846, :1848-1853, :1882-1921` | 9 acts of an order; 4 reasons an act is not offered; 11 guard sets | 10; 5, with `draftReceipt`; 12, with `PO_RECEIVABLE`, then 13, with `PO_CLAIM_OPEN` | P5.5; the twelfth set P5.2 |
| Module `purchase-order-export.spec.ts:79-110, :116` | 24 columns | 25: the quantity received, before the one cancelled | P5.10a |
| Contracts `platform/notification-target.spec.ts:32-58` | 3 of the module's routes | 4, then 5 | P5.11a, P5.11b |
| `apps/api/src/seed-navigation.spec.ts:120`; `apps/api/tests/integration/auth-seed-login.spec.ts:72, :358-366, :387-403, :430` | 187 | 188, 189, 190, 191; the sum also counts Marketing's four, which it lacked (added 2026-12-25) | P5.W1a, P5.W1b, P5.W3a, P5.W4a |
| `apps/api/src/seed-navigation-administration.spec.ts:48-126, :164-176, :207-217`; API integration `administration-warehouses.spec.ts:837-851` | 15 screens with no row; 9 rows; 9 icons, none twice | 34; 13; 13, with `layers`, `inbox`, `undo` and `edit` | P5.W1 to P5.W6 |
| API integration `administration-catalog.spec.ts:157-247` | the seven ready-made roles, key by key | §9.1 | the slice of each key |
| API integration `administration-purchase-requests.spec.ts:3914-3927` | a give-back to a closed request leaves it closed, with nothing ordered | and the quantity is in its `cancelledQty` | P5.5 |
| API integration `administration-purchase-requests.spec.ts`, under "the cancel of what is left": "takes every line's open quantity", "takes the lines named and no more", "two at once"; `administration-rfqs.spec.ts:2380` (added 2026-12-26) | a request with an ordered quantity and no order behind it, whose cancel of what is left leaves it approved | the same, with a reader of open claims registered that says an order holds it: with none, that cancel closes the request (§7.11) | P5.5 |
| API integration `administration-purchase-orders.spec.ts:17, :2497-2515, :2913-2924` | "A close is P5's"; a planted `receivedQty`; a planted closed order | the words; the plants stay, since the cases are about something else | P5.5 |
| `apps/api/src/shared/utils/stream-rows.spec.ts:110-114` | 3 files | 5: `stock-export.ts`, for the balances and the movements, and `goods-receipt-export.ts`; a card's file reads no cursor | P5.10a |
| `apps/api/src/modules/executive/figures/figures.service.spec.ts:14-28`; web `modules/executive/lib/decision-view.spec.ts:16-70`, `executive-i18n.spec.ts` | five desks; a word for each figure | six; one figure more, with its words | P5.11a |
| Web module `administration-routes.spec.ts:74-145, :254-359` | 23 paths; `new` three times, `edit` four; 9 rows; 15 screens without a tile | 46; seven and eight; 13; 34, slice by slice in §9.2 | P5.W1 to P5.W6 |
| Web module `administration-api-contract.spec.ts:50-67, :398-458` | 10 routers; the order's 17 routes | 17; 18 | P5.W1 to P5.W6; P5.W5 |
| Web module `administration-api-contract.spec.ts:107-116` | the warehouse router's five routes, exactly | six, with `/writable` before `/:id` as `/branch-options` is | P5.3a |
| Web module `administration-realtime.spec.ts:264-391`; `apps/web/src/platform/realtime/realtime.spec.ts:186-199` | the order's row reaches orders, requests, RFQs and the decisions (`:329-337`), and two topics reach the orders (`:339-344`); the order's acts by callback, 4 (`:292`) | and receipts; four topics, with the receipt's and the return's; 5, with the short-close (corrected 2026-12-27, P5.W5b: 3, for the cancel leaves them; it and the short-close read the order again on what a draft receipt refuses, as the cancel of a part does); the new topics' rows and write hooks | P5.2 to P5.7; the web slice of each hook |
| Web module `api/administration-keys.spec.ts:232-258` | 8 subtrees | 13; stock among the item's and the warehouse's | P5.2 to P5.7 |
| Web module `administration-i18n.spec.ts:50-255`, `api/act-rereads.spec.ts:31-53`, `lib/purchase-order-view.spec.ts:154-158`, `pages/purchase-order-detail-screen.spec.tsx:350-400, :731-757` | the vocabularies; 11 acts re-read; 8 acts drawn on an order | and the new; 9 on an order, with its receipts' card (corrected 2026-12-27, P5.W5a: P5.W5 moves nothing in `act-rereads.spec.ts`, which leaves an order's acts to `api/administration-keys.spec.ts`; the card is P5.W5a's, the ninth act P5.W5b's) | P5.W1 to P5.W5 |
| Web module `components/item-picker.spec.tsx:95-100`, `administration-api-contract.spec.ts:498-507`; `components/item-picker.spec.tsx:111-117`; `pages/awaiting-decision-screen.spec.tsx:64, :166` | 2 keys open the item box, the list the API's; the search's key and its call; two documents await a decision | 3, then 4; and `stockTracked`; three | P5.3a, P5.4; P5.W1c; P5.W1b |
| Web module `pages/purchase-request-detail-screen.spec.tsx:117-134, :1225-1462`; `components/purchase-request-file-dialogs.spec.tsx:52-68, :126-149`; `components/act-dialogs-late.spec.tsx:195-203` | they mount the request's card of attachments, read its source, and start its state by the component's name | the cases over the source and the state's names follow the code into `DocumentAttachments.tsx` | P5.W1b |
| Web module `components/act-dialogs-late.spec.tsx`, `components/document-attachments.spec.tsx`, `components/item-picker.spec.tsx`, `lib/stock-view.spec.ts`, `pages/stock-movements-screen.spec.tsx` (added 2026-12-26) | 22 dialogs say a refusal that came after they were left; the files' card serves two documents; the item box has two offers; an opening's number is text among the movements | 24; three; three; it opens the opening | P5.W2 |
| Web module `components/act-dialogs-late.spec.tsx`, `components/document-attachments.spec.tsx`, `lib/stock-view.spec.ts`, `pages/stock-movements-screen.spec.tsx`; `pages/purchase-orders-screen.spec.tsx` (added 2026-12-27) | 24 dialogs say a refusal that came after they were left; the files' card serves three documents; a receipt's number is text among the movements; two lines on the supplier's filter are read in the page's source | 25; four; it opens the receipt; they are read in `components/SupplierFilter.tsx` | P5.W3a |
| Web module `lib/remainder-form.spec.ts:104-107` | taking all that is left "is not one of an order that something of has arrived" | **it turns over**, with the API's rule | P5.W5b |
| Web module `components/cancel-remainder-dialog.spec.tsx:336-355`, `components/purchase-order-action-dialogs.spec.tsx:287-304` | both dialogs ask the tick «لم يصل من المورد شيء مما سيُلغى.» | the tick stays; the server's refusal is worded beside it | P5.W5b |
| Web module `pages/receivable-lines-screen.spec.tsx`, `pages/goods-receipts-screen.spec.tsx`, `pages/goods-receipt-detail-screen.spec.tsx`, `lib/goods-receipt-view.spec.ts` (added 2026-12-27) | what is due offers no way to record a receipt; an empty register says only that there is none; the record draws one act of a draft | «تسجيل الاستلام» for whoever holds both keys; whoever may write one is sent to what is due; two acts, the edit and the cancel | P5.W3b |
| Web module `pages/purchase-orders-screen.spec.tsx`; `pages/purchase-order-detail-screen.spec.tsx`; `administration-i18n.spec.ts`; `administration-api-contract.spec.ts`, `administration-realtime.spec.ts`, `api/administration-keys.spec.ts`; `lib/purchase-order-print.spec.ts` (added 2026-12-27) | the register has 8 columns, 9 with the branch, 7 filters and 11 changes of address; an order says nothing of what came of it; 19 names of its steps; 9 of the receipts' routes, 3 of their reads and 3 of their keys, and 2 hooks that read again on the return to the tab; the paper's sum after a cancel is what is left | 9 and 10, 8 and 13; its supply, its lateness, its closing and its card; 22; 10, 4 and 4, and 3; it is what the order comes to. The two pages' specs fix the day, for the fixtures' delivery day passes on 2027-01-11 | P5.W5a |
| Web module `administration-api-contract.spec.ts`, `administration-realtime.spec.ts`, `api/administration-keys.spec.ts`; `administration-i18n.spec.ts`, `lib/refusals.spec.ts`, `lib/purchase-order-view.spec.ts`; `pages/purchase-order-detail-screen.spec.tsx`, `components/act-dialogs-late.spec.tsx`; `lib/purchase-order-print.spec.ts`; `pages/purchase-request-detail-screen.spec.tsx`, for the frame (added 2026-12-27) | 17 routes of the orders and 7 acts by address; 4 hooks on the acts' callbacks; 8 acts drawn on an order, 5 of them quiet; 7 dialogs told that it was not read, 6 opened from the page; a held act's reason in its title; the paper says what is left; a dialog opens on its first box, or on its heading where it has none | 18 and 8; 3, and 2 on the callbacks that end an order; 9 and 6; 8 and 7; in words too, once; it says what the line comes to after the cancel; or on its heading where it asks for that | P5.W5b |
| Web module `administration-routes.spec.ts`; `administration-api-contract.spec.ts`, `administration-realtime.spec.ts`, `api/administration-keys.spec.ts`, `api/act-rereads.spec.ts`; `components/act-dialogs-late.spec.tsx`, `components/document-attachments.spec.tsx`; `lib/stock-view.spec.ts`, `pages/stock-movements-screen.spec.tsx`; `pages/goods-receipt-detail-screen.spec.tsx`, `components/goods-receipt-returns.spec.tsx`, `components/order-receipts.spec.tsx` (added 2026-12-27) | 39 paths, 12 rows, 28 screens with no tile; 15 routers; 10 of the receipts' routes, 4 of their reads and 4 of their keys, and 3 hooks that read again on the return to the tab; a receipt's write reads 4 subtrees again; 27 acts re-read; 26 dialogs that answer late; the files' card serves four documents; 3 kinds of document with a page, and a movement's reason in the adjustment's words alone; a receipt names no price to anybody, and a return's number is text | 41, 13, 29; 16; 11, 5 and 5, and 4; 5; 31; 28; five; 4, and a return's five reasons in its own words; two columns once the server names a currency, «المرتجع» once something went back, and the returns' card; a link where its reader may open it | P5.W4a |
| Web module `administration-routes.spec.ts`; `apps/api/src/seed-navigation-administration.spec.ts`; `administration-api-contract.spec.ts`; `administration-realtime.spec.ts`, `api/administration-keys.spec.ts` (these two added 2026-12-28); `api/act-rereads.spec.ts`; `components/act-dialogs-late.spec.tsx`; `administration-i18n.spec.ts`, `lib/goods-receipt-view.spec.ts`, `lib/supplier-return-view.spec.ts`, `lib/refusals.spec.ts`; `pages/goods-receipt-detail-screen.spec.tsx`, `pages/goods-receipt-editor-screen.spec.tsx`, `pages/supplier-return-detail-screen.spec.tsx`, `pages/supplier-returns-screen.spec.tsx` (added 2026-12-27) | 41 paths, `new` six times and `edit` seven, 5 editors that ask two keys, 29 screens with no tile; 11 of the receipts' routes, and no posting among them; 3 topics that reach the receipts, and an item's write reads 2 subtrees again; 31 acts re-read; 28 dialogs that answer late; the receipt's record draws two acts, the return's two; a draft receipt and its form say that nothing posts it yet; an empty register of returns says only that there is none | 43, seven and eight, 6, 31; 12, with the posting; 4, and 3; 33; 29; four, and three; neither says it, and each draws no note while there is nothing to warn of; whoever may write one is sent to a posted receipt | P5.W4b |
| Web module `administration-api-contract.spec.ts`, `administration-realtime.spec.ts`, `api/act-rereads.spec.ts`; `administration-i18n.spec.ts`, `lib/refusals.spec.ts`; `lib/goods-receipt-view.spec.ts`, `supplier-return-view.spec.ts`, `stock-adjustment-view.spec.ts`; `components/act-dialog-hooks.spec.ts`, `print-order-dialog.spec.tsx`; `pages/goods-receipt-detail-screen.spec.tsx`, `supplier-return-detail-screen.spec.tsx`, `stock-adjustment-detail-screen.spec.tsx`, `purchase-order-detail-screen.spec.tsx` (added 2026-12-28) | 12 of the receipts' routes, 9 of the returns' and 12 of the adjustments', and no print among them; nor among the acts re-read; a print's refusal has no words of its own; the records draw 4, 3 and 5 acts; the question before a reprint knows the order's words and its status | 13, 10 and 13; the receipt's, in a case of its own; one sentence for each document that has no paper now; 5, 4 and 6, the print of an adjustment in its header; the words, and whether prints are counted, are handed in | P5.W6a1 |
| Web module `administration-api-contract.spec.ts`, `api/act-rereads.spec.ts`; `components/purchase-order-signed-copy.spec.tsx`, `rfq-signed-copy.spec.tsx`; `pages/goods-receipt-detail-screen.spec.tsx`, `supplier-return-detail-screen.spec.tsx`, `stock-adjustment-detail-screen.spec.tsx`, `stock-movements-screen.spec.tsx` (added 2026-12-28) | 13 of the receipts' routes, 10 of the returns' and 13 of the adjustments', and no signed copy among them; 2 addresses of the stock; one DELETE in each of the three clients; 33 acts re-read; a held copy of an order or an RFQ says why in its buttons' title alone; 3, 3 and 5 dialogs and cards of the records are told that a read failed; the adjustment's record draws nothing of the signed copy that the server lists; the movements have no act in their header | 17, 13 and 16; 4; two; 39; in words too, once; 4, 4 and 6; its card, last in the column of its chain; one, the export, for whoever holds its key | P5.W6a2 |
| Web module `pages/supplier-detail-screen.spec.tsx` (added 2026-12-28) | the source of the shared card says a wrong type at the file's box, and nothing else | and what its page hands it of a refused file | P5.W6a2 |
| Web module `administration-routes.spec.ts`, `administration-api-contract.spec.ts`; `api/administration-keys.spec.ts`; `administration-i18n.spec.ts`; `lib/stock-view.spec.ts`, `purchase-order-view.spec.ts`, `refusals.spec.ts`; `pages/stock-screen.spec.tsx`, `stock-movements-screen.spec.tsx`, `item-detail-screen.spec.tsx`, `warehouses-screen.spec.tsx` (added 2026-12-28) | 8 pages that share a key are each drawn at their own address; no route of the reports; the stock's two lists never share an answer; no words of the report's checks, nor of a card's file that was not written; a balance opens its movements on days of its own; whether a key is held for the whole company, which branch narrows a reader and what was not found are asked inside other functions; the stock's list has 7 headings, 8 under a level, and its header two ways out beside the file; the movements' header has the file alone; an item's page and a warehouse's row have the edit alone | 11; five, read and nothing else; its two lists and two cards, and the report is under none of the 13 subtrees; three for each of the four checks, and a title for each card; and its item's card, on the same days; each in a case of its own; 8 and 9, the last for the row's own button, and four, the report's for whoever holds the key for the whole company; and the item's card, once an item is chosen; and the item's card, for a stock item under the stock's key; and the warehouse's card, beside the edit and without it | P5.W6b |
| Web module `pages/home-screen.spec.tsx:199-337` | 8 tiles, 6 links from a count | 12; 8; the policy's tile stays last | P5.W1a, P5.W1b, P5.W3a, P5.W4a |
| Web module `pages/item-detail-screen.spec.tsx:121-123`; `pages/items-screen.spec.tsx:276-300`, `lib/refusals.spec.ts`; `pages/purchase-orders-screen.spec.tsx:431-484` (added 2026-12-25) | an item's page asks for the item alone; the unit is the one box a movement locks; a chip is marked as the orders' | it asks for the item's stock too, under the stock's key; the kind's box is refused beside it; the chip is marked as a link's | P5.W1a |
| `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts:46-55, :375-401` | 7 pages covered, 13 with nothing to remember | each new page in one of the two; and no page remembers what it names as left out (added 2026-12-27, P5.W3a). The integrity report is in neither, but among those that must not remember, since its store narrows one press (added 2026-12-28, P5.W6b) | each web slice |
| `apps/web/src/shared/lib/print-window.spec.ts:138-158`, `browser-files-latin.spec.ts:39-163` | 12 composers go through the one door; each writer's figures | 15 composers: the receipt, the return, the adjustment. In the first, ten import the door by themselves, and the letterhead for the module's five, each of which is asked that it prints through it (corrected 2026-12-28, P5.W6a1: two of the twelve moved there); the cards print through Fleet's form, which is listed, and join the second list alone | P5.W6a1; P5.W6b, the cards |
| `apps/web/src/shared/lib/list-exports-branch.spec.ts:19-26` | 6 | 9, then 11: the five of §8.3, each under the command bar's branch | P5.W6a2, the three lists'; P5.W6b, the cards' |
| `apps/web/src/shared/lib/errors.spec.ts:301-409` | every code of the module has its words; the pairs' sentence speaks of an approver | seven codes more; it covers whoever posts, for OB1 and A2; the sentence on a missing chain names the branch too (added 2026-12-25) | P5.1, P5.2; P5.4, P5.8a; P5.W1b |
| `apps/api/src/modules/hr/employee-management/employees/employee-name-copies.spec.ts:41-62` | 17 names a permanent delete rewrites | 19, 21, 23: the keeper's, and the poster's or the submitter's (§6.9) | P5.3a, P5.6, P5.7 |
| API integration `workforce-reset.spec.ts:225-268, :387`; `apps/api/src/workforce-reset/targets.spec.ts:76-95` | 21 collections untouched; 16 kept by name | 22, 23, 24; 19 | the same three |
| `scripts/check-event-reachability.mjs`'s report | 247 of 249 events are reachable | 257 of 259 (corrected 2026-12-27, P5.8a: this said 256 of 258; the nine of P5, and one of HR's) | P5.3b to P5.8a |
| `scripts/check-page-registry.mjs`'s report | read by P5.2 before it adds | 4 pages and 12 keys more | P5.2 to P5.10 |

**Unchanged, and checked to be:** the settings' two counts
(`apps/api/src/platform/settings/settings-inventory.spec.ts:136`, 75;
`apps/web/src/modules/system-admin/settings/pages/SettingsPage.spec.tsx:335-336`, 86); the navigation's thirteen
categories; the sites that name an audited entity by a variable (§10.1); the module's empty subscriptions and job
handlers (`administration.module.spec.ts:143, :151`); the policy's three signatory roles
(`shared/signatories.spec.ts:26-33`); the paths that name a department
(`apps/api/src/org-catalog-migration/references.spec.ts:192-203`), since the walk finds the adjustment's by its name.

### 12.4 What is measured or read by hand

| What | Slice | Where, and by whom | Passes when |
|---|---|---|---|
| **RK-33: five receipts of a hundred lines posted at once,** in one series, by keepers who approved none of their orders | P5.11b ships it, in `scripts/measure-purchase-request-contention.mjs` | nowhere yet: there is no staging (§1), so it cannot be measured until the owner names a place, and then whoever operates that place does it (corrected 2026-12-28, P5.11b: this said staging, before P5 closes). The script checks and stops unless it is given `--write`; with it, it writes for good, and it is never pointed at production. What a developer's machine took is in design §22, and settles nothing. **Not made:** the owner starts the stores without it (2026-12-28, design §16.12) | all five commit, none runs out of the driver's 120 s, the slowest within 5 s. Otherwise the remedies of §7.16, in their order. They were to come before the first store starts; now they come if real postings turn out slow |
| P2's criterion 8, ten submissions of a hundred lines, still owed | — | a place that is not production, if the owner names one; the same script | its own five seconds |
| Three papers, on a real printer: the receipt with one line, with a hundred, a draft and a reprint; the return; the adjustment | P5.W6a1 | the lead, on a developer's machine, with invented data; then the owner, on the first papers of a store that works, since production is to hold none of the three posted before a store starts, and there is no rehearsal (corrected 2026-12-28: this said on staging, §1) | nothing cut, nothing on a page of its own; the owner accepts the words |
| The two cards, on a real printer: an item's of every store and a warehouse's, each of more than a sheet (added 2026-12-28) | P5.W6b | the lead, on a developer's machine, with invented data; then the owner, as the papers above | both on a sheet turned wide, with nothing cut; the owner accepts the words |
| Every export opened in Excel, with the order's, which P4 owes | P5.W6a2; P5.W6b, the cards' | the owner or a buyer, in production, for a file only reads, and leaves its row on the trail (corrected 2026-12-28, P5.11b: this said on staging, §1): the order's from the first real orders, for there is none yet (corrected 2026-12-28: this said today; design §16.12), the others once the stores hold something | the Arabic reads, a number is a number, a code keeps its zeros |
| The time of a whole file, of the card of an item that moved for years, and of the integrity report (added 2026-12-28, P5.10a) | P5.10a, P5.10b | nowhere yet. The company has no staging (§1), and no store starts before P5.12; what a developer's machine took is in design §22 | read once the stores have worked for a while: each ends within the minute that §8.3 allows |
| The minutes of CI, per pull request | each | the pull request's text, as an estimate; the measured ones in design §22, in the entry that says what is built (corrected 2026-12-28) | each job within its limit; the slowest shard is named |
| The rehearsal of §15 | after P5.11 | none: the owner starts the stores without it (2026-12-28, design §16.12). The first store's first receipts take its place, with its keeper (§15 step 9) | the integrity report is clean after them |

## 13. The file list

The write allowlist per slice (design §18.4): a pull request that needs a file outside its rows says so and why, as
every slice of P4 after P4.0 did. Each spec sits beside its file and is not listed; §12 names those that change
elsewhere.

### 13.1 API and contracts

| File | Is | Slice | Purpose |
|---|---|---|---|
| `warehouses/stock/`: `stock-movement.model.ts`, `stock-movement.repository.ts`, `stock-balance.model.ts`, `stock-balance.data.ts`, `stock-posting.ts`, `index.ts` | new | P5.1 | the ledger and its only door (§6, §7) |
| `eslint.config.js` | changed | P5.1 | the block that keeps the door shut, over `apps/api/src/modules/administration/**`, less the ledger's own folder and `administration-indexes.ts`, which lists the models. It repeats the refusal of `platform/automation`, since a flat block replaces the options of the one before (`:197-204`) |
| `apps/api/src/shared/base/counter.ts` | changed | P5.1 | `ensure` writes nothing when there is nothing to raise (`:78-88`) |
| `shared/line-moves.ts`; `shared/posting-lifecycle.ts` | changed; new | P5.1 | three more counters and bounds, a move of two counters of the same lines in one write, and the condition that a counter holds at least so much (as `everyLineHolds`, `procurement/purchase-requests/purchase-request-progress.ts:69-76`); the machine of a document that posts once |
| `catalog/items/item-posting-facts.ts`, `warehouses/warehouses/warehouse-posting-facts.ts`; the repository and the `index.ts` beside each | new; changed | P5.1 | what a posting asks of an item and of a store; the first movement's touch |
| `warehouses/stock/`: `stock-reads.ts`, `stock.service.ts`, `stock.controller.ts`, `stock.routes.ts`, `stock-holds.ts`, `stock-item-lock.ts`, `stock-signals.ts`, and its `index.ts`; `procurement/purchase-orders/`: `purchase-order.model.ts`, `.repository.ts`, `index.ts` | new; changed | P5.2 | the balances and the movements as lists; the holder of a store and of a unit; what is on order, with `ix_delivery_receipt` (§6.10, §7.14) |
| `catalog/items/item-unit-lock.ts`, `item-rules.ts`, `item.service.ts`; `warehouses/warehouses/warehouse-holds.ts`; `procurement/purchase-orders/purchase-order-warehouse-hold.ts` | changed | P5.2 | the kind's lock; open documents asked before stock, the order's checker registered with its word, `openDocument` (§7.5) |
| `shared/attachments.ts`; `procurement/purchase-requests/purchase-request-files.ts` | new; changed | P5.3a | the list of attachments of a draft, its flow lifted from the request (`:251-458`) over a host: four documents need it (§4.3) |
| `shared/evidence.ts`; `shared/file-link.ts`, `procurement/purchase-requests/purchase-request.model.ts`, `.repository.ts` (added 2026-12-25, P5.3a) | new; changed | P5.3a | the category `administration-evidence`, for the three documents that file under it; the shape of a listed file, moved from the request's model to serve them all |
| `warehouses/stock-adjustments/`: `stock-adjustment.model.ts`, `.repository.ts`, `.service.ts`, `.controller.ts`, `.routes.ts`, `stock-adjustment-lifecycle.ts`, `-rules.ts`, `-files.ts`, `-audit.ts`, `-warehouse-hold.ts` (added 2026-12-25), `index.ts` | new | P5.3a | the draft, its record and its evidence; the store it holds from retiring |
| `apps/api/src/workforce-reset/targets.ts`; `apps/api/src/modules/hr/employee-management/employees/employee-name-copies.ts` | changed | P5.3a, P5.6, P5.7 | a row for each document that names a keeper, and one for each of its names: `keep`, rewritten or left (§6.13). HR's owner reviews them |
| `warehouses/warehouses/`: `warehouse.controller.ts`, `.routes.ts`, `.service.ts`, and, added 2026-12-25, `.repository.ts` and `warehouse-snapshots.ts`; `catalog/items/`: `item.routes.ts`, `item.service.ts` (its controller needs nothing); `warehouses/stock/stock-balance.data.ts` (added the same day) | changed | P5.3a, P5.4 | `/writable`, and the store that a document is filed on; the picker's `stockTracked` and its two keys; what is on hand of a record's items (§6.12) |
| `warehouses/stock-adjustments/`: `stock-adjustment-approval.ts`, `-events.ts`, and the draft's files above; `shared/approvals.ts`; and, added 2026-12-25, `warehouses/stock/stock-events.ts`, `stock-posting.ts`, `stock-balance.data.ts`, `index.ts` and `warehouses/warehouses/warehouse-snapshots.ts` | new; changed | P5.3b | the chain and its type; the Unit of a store with no department; the events; the posting inside the last decision |
| `warehouses/opening-balances/`: model, repository, service, controller, routes, lifecycle, rules, files, audit, `opening-balance-warehouse-hold.ts` (added 2026-12-25), `index.ts` | new | P5.4 | §4; the store it holds from retiring |
| `warehouses/stock/stock-posting.ts`, `index.ts` (added 2026-12-25) | changed | P5.4 | which of an opening's items have moved in its store already, asked as its draft is saved, in the posting's own words (§4.4) |
| `shared/separation-of-duties.ts`; `shared/org-authority.ts` | changed | P5.4, P5.8a; P5.4 | OB1, then A2; the seventh key and its reason |
| `procurement/purchase-orders/purchase-order-receiving.ts`, `purchase-order-receipts.ts` | new; the first changed | P5.5; P5.7 | the only writer of `receivedQty`; the registry the receipts answer |
| `procurement/purchase-orders/purchase-order-citations.ts` | changed | P5.5 | what the orders tell a request: the `receiptStatus` of each, and whether one still holds a claim (§7.11) |
| `procurement/purchase-orders/`: model, repository, rules, lifecycle, service, controller, routes, audit, events, progress, `purchase-order-desk.ts` (added 2026-12-26), `index.ts`; `shared/lifecycle.ts` (added 2026-12-26) | changed | P5.5, P5.7 | rows 7, 8, 12 and 13; the short-close; the close's stamps |
| `procurement/purchase-requests/`: model, repository, lifecycle, service, progress, `purchase-request-orders.ts`, audit, events, `index.ts` | changed | P5.5 | the settlement, the question of an open claim, row 9, `closedAt`; an order's `receiptStatus` beside its status; the remainder's cancel in a transaction |
| `shared/link-write.ts`, `snapshot-schemas.ts`, and the models and repositories of the openings, the adjustments and the orders that they were lifted from (added 2026-12-26) | new; changed | P5.6a | the one write of a listed file, and the schemas of a copied store and of a name, which a third document needs |
| `warehouses/goods-receipts/`: model, repository, service, controller, routes, lifecycle, rules, `goods-receipt-files.ts`, audit, `goods-receipt-order-answer.ts`, `index.ts`, and, added 2026-12-26, `goods-receipt-delivery-documents.ts` and `goods-receipt-warehouse-hold.ts` | new | P5.6a | the draft with its attachments and their category; the registry's answer, for drafts and posted receipts alike; the store it holds from retiring |
| `procurement/purchase-orders/`: `purchase-order.repository.ts`, `purchase-order-readers.ts`, `index.ts`, and, added 2026-12-26, `purchase-order-receiving.ts` and `purchase-order-rules.ts` | changed | P5.6a | the order as a receipt's draft reads it; who approved an order (§7.12); what is to come of a line |
| `warehouses/goods-receipts/goods-receipt-receivable.ts`; `procurement/purchase-orders/`: `purchase-order.repository.ts`, `purchase-order.service.ts`, `purchase-order-audit.ts`, `index.ts`, and, added 2026-12-26, `purchase-order-to-come.ts`; and, added 2026-12-27, `purchase-order-progress.ts` and `purchase-order-events.ts` (in place of `purchase-order-rules.ts`), and the receipts' controller and routes | new; changed | P5.6b | what is due at a store, without a price; the signal to each delivery branch when an order is issued, cut or ended (§10.1) |
| `shared/branch-scope.ts` | changed | P5.6b | `branchScopeMatchOn`, the scope of an order by its lines' delivery branches (design §7.4) |
| `warehouses/supplier-returns/`: model, repository, service, controller, routes, lifecycle, rules, files, audit, `index.ts`, and, added 2026-12-27, `supplier-return-warehouse-hold.ts` and `supplier-return-receipt-answer.ts`; `supplier-return-events.ts` | new | P5.7a; the events, and the posting in the others, P5.7b | the return, with its evidence; the store it holds from retiring; the registry's answer, what was posted of a receipt |
| `warehouses/goods-receipts/`: service, controller, routes, lifecycle, rules, audit, `index.ts`; the repository; `goods-receipt-returns.ts`, and, added 2026-12-27, `goods-receipt-returning.ts` and `goods-receipt-returnable.ts` | changed; new | P5.7a; the repository P5.7b | the act `return` and what a posted receipt's record says of its returns; the registry they answer (§7.9); the receipt as a return reads it, and in P5.7b the write of `returnedQty`; the returnable lines |
| `procurement/purchase-orders/purchase-order-rules.ts`, `index.ts` (added 2026-12-27) | changed | P5.7a | what becomes of a returned quantity on its order, before anybody returns it |
| `procurement/purchase-orders/`: `purchase-order-receiving.ts`, `purchase-order-readers.ts`, `purchase-order-audit.ts`, `index.ts` (added 2026-12-27) | changed | P5.7b | the order as it stood before a return, and its line of each share given back; what a posting waits for, and who sees a price on what came of an order; what is told of the order after the commit |
| `warehouses/goods-receipts/`: repository, service, controller, routes, lifecycle, rules, audit, `goods-receipt-events.ts` | changed; new | P5.8a | the posting, and what a posted receipt's record says of its prices |
| `procurement/purchase-orders/`: `purchase-order-rules.ts`, `purchase-order-audit.ts`, `purchase-order-events.ts`, `index.ts` (added 2026-12-27) | changed | P5.8a | why an order does not take a receipt, as a list that the draft's own reasons join; what is told of the order and of its requests after the commit, by row, signal and event |
| `warehouses/goods-receipts/goods-receipt-of-order.ts`, and the repository, service, controller, routes, lifecycle and rules; `procurement/purchase-orders/`: `purchase-order.service.ts`, `purchase-order-audit.ts`, `index.ts` (added 2026-12-27) | new; changed | P5.8b | the receipts of an order, read under the order's own keys; the order told of every posted return; whether a store keeps each item of a draft |
| `goods-receipt-paper.ts`, `supplier-return-paper.ts`, `stock-adjustment-paper.ts`; the `-files.ts` and the repository of receipts and returns; the service, the controller, the routes and the lifecycle of the three, and the audit of receipts and returns; and, added 2026-12-28, the three `-rules.ts`, `shared/approval-trail.ts`, `shared/file-http.ts` and `procurement/purchase-orders/purchase-order-paper.ts` | new; changed | P5.9 | the data of the three papers, the receipt's count; the signed copies; an empty file refused |
| `warehouses/stock/stock-export.ts`; `warehouses/goods-receipts/goods-receipt-export.ts`; `shared/whole-read.ts` (added 2026-12-28) | new | P5.10a | the files of §8.3 that lists have; how long a read of everything may take, and that it may use the disk |
| `reports/`: `stock-integrity.ts`, `item-card.ts`, `report.controller.ts`, `report.routes.ts`, `index.ts`, and, added 2026-12-28, `stock-integrity-rules.ts` and `card-export.ts`; `warehouses/stock/stock-cards.ts`, and, added the same day, `stock-ledger-sums.ts` | new | P5.10b | design §3.3's folder, first used. The integrity report stands there, since it reads the ledger, the documents and the orders, and each document imports the ledger; so does the item card's other side (§6.12). The report's sums of the ledger stand in the ledger's folder, whose models nobody else imports |
| `shared/report-read.ts`; `procurement/`: `purchase-order-reports.ts`, `purchase-request-reports.ts`; `warehouses/`: `goods-receipt-reports.ts`, `supplier-return-reports.ts`, `opening-balance-reports.ts`, `stock-adjustment-reports.ts` (added 2026-12-28) | new | P5.10b | how the report walks a collection, and what each feature answers it of its own documents; the supplier of a receipt and of a return, for the item card |
| `warehouses/stock/`: `stock-reads.ts`, `stock.service.ts`, `stock-movement.repository.ts`, `stock.controller.ts`, `stock.routes.ts`; `warehouses/goods-receipts/`: service, controller, routes, and, added 2026-12-28, repository and lifecycle; `procurement/purchase-orders/purchase-order-export.ts`; a comment of `apps/api/src/shared/utils/stream-rows.ts`, and `csv-cells.ts` beside it (added the same day) | changed | P5.10a | the three files taken from a list's own route (§8.3); the quantity received in the orders' file; a code that reads as a day stays text |
| the repository and the `index.ts` of the orders, of the requests and of the four documents; and, added 2026-12-28, of `warehouses/stock/` the service, the repository, `stock-export.ts` and the `index.ts`; `shared/test-hooks.ts`, and a comment of `shared/whole-read.ts`; `administration.mappers.ts`, `administration.module.ts` | changed | P5.10b | the sums the integrity report compares; the supplier, for the item card; the ledger as the cards read it; the two cards' and the report's answers, and their router |
| the adjustment's `-notices.ts`, `-sweeps.ts`, `-desk.ts`, `-figures.ts`; `goods-receipt-notices.ts`; `supplier-return-notices.ts`; and, added 2026-12-28, a comment of `goods-receipt-audit.ts` and of `supplier-return-audit.ts` | new; the two comments changed | P5.11a, the adjustment's; P5.11b | §11 |
| `shared/approval-sweep.ts`; `purchase-order-notices.ts`, `purchase-order-sweeps.ts`, `purchase-request-notices.ts`, `purchase-request-sweeps.ts`; the orders' repository, and, added 2026-12-28, `purchase-order-progress.ts`; the `index.ts` of the orders and of the requests | new; changed | P5.11a, the shared sweep and the two `-sweeps.ts` on it; P5.11b; P5.12, a comment of `purchase-order-sweeps.ts` and of the orders' `index.ts` | one document's sweep, for the three that wait on a chain; the late deliveries' own task, and the orders it pages; the requester's two, and whose share of an order a receipt raised |
| the service of the orders, of the adjustments, of the receipts and of the returns; the `index.ts` of the adjustments, and not their repository, which reads what waits since P5.3b (corrected 2026-12-27, P5.11a) | changed | P5.11a, the adjustments'; P5.11b | the acts that send §11.1's notices; what the daily task, the desk and the figure read |
| `administration.module.ts`, `administration.seed.ts`, `administration-indexes.ts`, `administration.mappers.ts`, `administration-roles.ts`, `shared/test-hooks.ts` | changed | each; in P5.12 `administration-roles.ts` and `administration.module.ts` alone | registration, seeds, mapping, bundles, hooks |
| `company-figures.ts`; contracts `platform/company-figures.ts`, `modules/executive.ts` | changed | P5.11a | one figure; the desk's sixth kind |
| `apps/api/src/platform/realtime/realtime-registry.ts` | changed | P5.2 to P5.7; P5.11b | five topics; `administration.deliveryDue` among the entities that have none (§10.1) |
| `apps/api/src/seed-navigation.ts` | changed | P5.W1a, P5.W1b, P5.W3a, P5.W4a | four rows |
| the contract files of §5 | changed | §5 | contracts |
| `scripts/measure-purchase-request-contention.mjs` | changed | P5.11b | five receipts beside the ten submissions (§12.4); and nothing written without `--write` (added 2026-12-28, P5.11b) |
| comments that turn false: `item.model.ts:3`, `item-unit-lock.ts:12`, `item-rules.ts:118-119`, `item.service.ts:257-258`, `shared/branch-scope.ts:10`, `warehouses/warehouses/index.ts:10`, `warehouse-holds.ts:4, :8`, `warehouse.model.ts:3`, `warehouse-rules.ts:42`, `purchase-order.model.ts:15-17, :58`, `purchase-order.service.ts:885`, `purchase-order-lifecycle.ts:12, :93, :124`, `purchase-order-events.ts:94`, `purchase-request.model.ts:66`, `purchase-request-item-lock.ts:4`, `purchase-request-lifecycle.ts:9, :112, :259`; contracts `modules/administration-procurement.ts:298, :303, :2076, :2089`, `modules/administration-catalog.ts:230`, `modules/administration-warehouses.ts:5, :33`, `modules/administration.ts:226`, `errors/index.ts:989, :1096` | changed | with their facts | each names P5, stock or a receipt as to come |

### 13.2 Web

| File | Is | Slice | Purpose |
|---|---|---|---|
| `api/stock-api.ts`, `stock-queries.ts`; `api/stock-adjustments-api.ts`, `stock-adjustments-queries.ts` | new | P5.W1a; P5.W1b | calls, queries, write hooks |
| `api/administration-keys.ts`; `apps/web/src/platform/realtime/invalidation-registry.ts` | changed | P5.2 to P5.7; the registry also P5.11a | five subtrees; the topics' rows, with their topics; the row of today says that stock joins in P5 (`:734`) |
| `api/catalog-queries.ts`, `warehouses-queries.ts` (their `_SUBTREES`); `components/ItemPicker.tsx` (`:28-32`); `api/purchase-orders-queries.ts` (`PURCHASE_ORDER_SUBTREES`) | changed | P5.2; P5.3a, P5.4; P5.6 | what a write reads again, with the topics' rows; the keys the item box admits, one a slice, with the API's list. Specs of the web compare each with the API's source |
| `pages/StockPage.tsx`, `StockMovementsPage.tsx`; `lib/stock-view.ts` | new | P5.W1a | §9.4 |
| `pages/StockAdjustmentsPage.tsx`, `StockAdjustmentDetailPage.tsx`, `StockAdjustmentEditorPage.tsx`; `components/StockAdjustmentStatusBadge.tsx`, `StockAdjustmentLineFields.tsx`, `StockAdjustmentActionDialogs.tsx`; `lib/stock-adjustment-view.ts`, `stock-adjustment-form.ts` | new | P5.W1b; the editor, its line fields and its form P5.W1c | the adjustment and its decisions; its awaiting page is `AwaitingDecisionPage.tsx`, mounted once more |
| `components/DocumentAttachments.tsx`, from `PurchaseRequestAttachments.tsx`, which stays; `pages/AwaitingDecisionPage.tsx`; `components/ItemPicker.tsx`, `WarehousePicker.tsx`; `api/catalog-api.ts`, `catalog-queries.ts`, `warehouses-api.ts`, `warehouses-queries.ts` | new; changed | P5.W1b; the pickers and their reads P5.W1c, the searches of the lists' filters P5.W1a | the card of a draft's attachments, by document: the request's file keeps its own thin card and what twelve files import from it (`isolatedLabel`, `:194`); stock items alone; the stores a key may write in |
| `components/LinkChip.tsx`, from `pages/PurchaseOrdersPage.tsx:79`; `lib/purchase-order-view.ts` (`:70-83`); `pages/ItemDetailPage.tsx`; `components/ItemFormDialog.tsx` | new; changed | P5.W1a; the branch column P5.W1b | the filter a link brought; the branch column under any key; the item's stock in each store; the refusal of a locked kind, beside its box |
| `api/opening-balances-api.ts`, `-queries.ts`; `pages/OpeningBalancesPage.tsx`, `OpeningBalanceDetailPage.tsx`, `OpeningBalanceEditorPage.tsx`; `components/OpeningBalanceLineFields.tsx`, `OpeningBalanceActionDialogs.tsx`; `lib/opening-balance-form.ts`, `opening-balance-view.ts` (added 2026-12-26) | new | P5.W2 | the opening, and its second person |
| `components/PostingStatusBadge.tsx`; from the adjustment's own files, `components/StockLineBoxes.tsx`, `StockDraftParts.tsx`, `StockMoves.tsx` and `lib/stock-line-form.ts` (added 2026-12-26) | new | P5.W2 | one badge for a receipt, a return and an opening; what the forms and the dialogs of two stock documents share |
| `api/goods-receipts-api.ts`, `-queries.ts`; `pages/ReceivableLinesPage.tsx`, `GoodsReceiptsPage.tsx`, `GoodsReceiptDetailPage.tsx`, `GoodsReceiptEditorPage.tsx`; `components/GoodsReceiptLineFields.tsx`, `GoodsReceiptActionDialogs.tsx` (corrected 2026-12-26: no badge of its own, for P5.W2's serves it); `lib/goods-receipt-view.ts`, `goods-receipt-form.ts` | new | P5.W3a; the editor, its line fields and its form P5.W3b | what is due, the draft with its delivery papers and its cancel, the record; no button that posts |
| `components/GoodsReceiptNotes.tsx`, `OrderChip.tsx`; `components/SupplierFilter.tsx`, from `pages/PurchaseOrdersPage.tsx`; `components/DocumentAttachments.tsx`, `StockMoves.tsx`; `lib/stock-view.ts`; `api/catalog-queries.ts` (added 2026-12-27) | new; changed | P5.W3a | what is said above a draft; the chip of the order a link asked about; one filter by supplier for three lists; a receipt's files, the mark of a changed unit, and its link among the movements; the search of a list's filter by item |
| `components/GoodsReceiptNotes.tsx`, `StockLineBoxes.tsx`; `lib/refusals.ts`, `goods-receipt-view.ts`, `quotation-form.ts`; the three pages of P5.W3a (added 2026-12-27) | changed | P5.W3b | the notes' links in a new tab, over a form; a line's card with no bin; what the server refuses of a receipt, by its line; the edit among the record's acts; the reading of a whole number, shared; the ways to the editor |
| `api/supplier-returns-api.ts`, `-queries.ts`; `pages/SupplierReturnsPage.tsx`, `SupplierReturnDetailPage.tsx`, `SupplierReturnEditorPage.tsx`; `components/SupplierReturnLineFields.tsx`; `lib/supplier-return-form.ts` | new | P5.W4a; the editor, its line fields and its form P5.W4b | the return with its evidence |
| `lib/goods-receipt-view.ts` (added 2026-12-27) | changed | P5.7a, P5.W4b; its comment P5.8a | the acts that a receipt's record draws, `GOODS_RECEIPT_RECORD_ACTS`: the server lists `return`, and then `post`, before they have a screen; the four from P5.W4b |
| `pages/GoodsReceiptDetailPage.tsx`; `components/GoodsReceiptActionDialogs.tsx`; `api/goods-receipts-api.ts`, `-queries.ts` | changed | P5.W4a, what went back, the prices and the read of what is left to return; P5.W4b | the button that posts, the act «مرتجع إلى المورد», the receipt's returns |
| `components/SupplierReturnActionDialogs.tsx`, `ReceiptChip.tsx`; `lib/supplier-return-view.ts`; `components/GoodsReceiptReturns.tsx`, `StockMoves.tsx`, `DocumentAttachments.tsx`; `lib/stock-view.ts`, `refusals.ts`; `api/administration-keys.ts`; `pages/StockMovementsPage.tsx`, `StockAdjustmentDetailPage.tsx`; `apps/web/src/shared/ui/icons.tsx` (added 2026-12-27) | new; changed | P5.W4a | the posting and the cancel; the chip of the receipt a link asked about; how a return is read; its number a link; its lines in a posting's list, and its files; where a movement's return opens, its reasons in its own words, and what the server refuses of its posting; the keys of the returns and of what is left to return; `ReturnIcon` |
| `components/StockLineBoxes.tsx`, `GoodsReceiptLineFields.tsx`; `lib/refusals.ts`, `supplier-return-view.ts`; `pages/SupplierReturnsPage.tsx`, `SupplierReturnDetailPage.tsx`, `GoodsReceiptEditorPage.tsx` (added 2026-12-27); `api/catalog-queries.ts`; `apps/web/src/platform/realtime/invalidation-registry.ts` (these two added 2026-12-28) | changed | P5.W4b | the item of a line that is another document's, as text, for a receipt's form and a return's; what the server refuses of a receipt's posting and of a return's save; where a return starts, and the edit of one; no word above a receipt's form that nothing posts it; what an item's write and its signal read again |
| `pages/PurchaseOrderDetailPage.tsx`, `PurchaseOrdersPage.tsx`, `PurchaseRequestDetailPage.tsx`; `components/PurchaseOrderActionDialogs.tsx`, `CancelRemainderDialog.tsx`, `OrderCitations.tsx`; `lib/purchase-order-view.ts`, `remainder-form.ts`; `api/purchase-orders-api.ts`, `purchase-orders-queries.ts`, `goods-receipts-api.ts`, `goods-receipts-queries.ts` | changed | P5.W5a; `PurchaseOrderActionDialogs.tsx`, `CancelRemainderDialog.tsx`, `remainder-form.ts` and the two files of the orders' calls P5.W5b, which changes `PurchaseOrderDetailPage.tsx` and `purchase-order-view.ts` too | the order's receipts and quantities, the short-close, the request's close |
| `components/OrderReceipts.tsx`, `GoodsReceiptReturns.tsx`; `components/SignedCopyCard.tsx`; `api/administration-keys.ts` (added 2026-12-27) | new; changed | P5.W5a | the card of an order's receipts; the returns of one, which its own record draws from P5.W4a; why a closed order's copy stays; the key of an order's receipts |
| `components/ClosePurchaseOrderDialog.tsx`, `OrderLineFacts.tsx`; `lib/refusals.ts`; `apps/web/src/shared/ui/FormDialog.tsx` (added 2026-12-27) | new; changed | P5.W5b | the short-close; one line's figures and its warehouse, for it and for the remainder; the refusals that name the act which ends an order; the option to open on the heading, which the short-close alone takes |
| `lib/goods-receipt-print.ts`, `supplier-return-print.ts`, `stock-adjustment-print.ts`; `lib/administration-letterhead.ts`; `components/SignedCopyCard.tsx`; `PrintOrderDialog.tsx`, by document | new; changed | P5.W6a1; `SignedCopyCard.tsx` P5.W6a2 | the three papers under the office «المخازن»; the signed copies |
| `pages/GoodsReceiptDetailPage.tsx`, `SupplierReturnDetailPage.tsx`, `StockAdjustmentDetailPage.tsx`; `StockPage.tsx`, `StockMovementsPage.tsx`, `GoodsReceiptsPage.tsx`; the `-api.ts` and `-queries.ts` of stock, receipts, returns and adjustments | changed | P5.W6a1, the paper on each record, with the print in three `-api.ts` and in the receipts' `-queries.ts`; P5.W6a2, the signed copy on each and the file from each list; P5.W6b, the cards from the balances and from the movements, and the report from the balances (made exact 2026-12-28) | the paper and the signed copy on each record; the file and the cards from each list |
| `components/paper-print.ts`; `lib/rfq-print.ts`, `purchase-order-print.ts`; `pages/PurchaseOrderDetailPage.tsx`, `RfqDetailPage.tsx`; `lib/refusals.ts`, `goods-receipt-view.ts`, `supplier-return-view.ts`, `stock-adjustment-view.ts`; `paper-fixtures.ts` (added 2026-12-28) | new; changed | P5.W6a1 | what becomes of a print, for every paper of the module; what the order's and the RFQ's papers shared, moved into the letterhead, and their pages' prints; what the server refuses of a print; the acts each record draws; what the specs ask of every paper |
| `components/StockDocumentSignedCopies.tsx`; `api/rfqs-queries.ts`; `lib/stock-adjustment-view.ts`; and, by their comments alone, `lib/refusals.ts`, `components/ModuleFileViewer.tsx` (added 2026-12-28) | new; changed | P5.W6a2 | the three cards of a signed copy; the clock of a copy being scanned, which serves the three records too; when an adjustment has the card |
| `components/DocumentAttachments.tsx`, `SupplierDocuments.tsx`; `apps/web/src/shared/ui/RecordPapers.tsx` (added 2026-12-28) | changed | P5.W6a2 | an empty file said at the file's box; in the shared card through one optional prop, which Marketing's do not hand in |
| `pages/ItemCardPage.tsx`, `WarehouseCardPage.tsx`, `StockIntegrityPage.tsx`; `api/reports-api.ts`, `reports-queries.ts`; `lib/stock-card-print.ts`; `pages/ItemDetailPage.tsx`, `WarehousesPage.tsx` | new; changed | P5.W6b | cards and integrity; the cards' print; each card's file in its header (corrected 2026-12-28: this said each list's, which is P5.W6a2's); the links to a card |
| `lib/stock-card-view.ts`, `stock-integrity-view.ts`; `components/StockMovementCells.tsx`, `ItemPicker.tsx`, `RecordErrorState.tsx`; `lib/stock-view.ts`, `purchase-order-view.ts`, `refusals.ts`; `api/administration-keys.ts`; `last-page-fixtures.ts`; and, by their comments alone, `api/stock-queries.ts`, `components/paper-print.ts`, `DayBox.tsx`, `CatalogSelect.tsx`, `lib/administration-letterhead.ts` (added 2026-12-28) | new; changed | P5.W6b | the days and the lines of an item's card; the words and the links of a difference; the cells and the item's filter that the movements had for themselves, and the store of a card; words of its own for a card that was not found; the days of a balance, whether a key is held for the whole company, the branch that narrows a reader and what was not found, each once; the three keys; a page past the last of a card, for the specs |
| `routes.tsx`; `pages/AdministrationHomePage.tsx`; `apps/web/src/platform/navigation/app-icon.tsx` | changed | P5.W1 to P5.W6 | routes; tiles and counts; the two icons not registered yet, `edit` (P5.W1b) and `undo` (P5.W4a) |
| `lib/refusals.ts`, `apps/web/src/shared/lib/errors.ts`, `apps/web/src/platform/localization/i18n.ts` | changed | each | words, `en` and `ar`. An API slice words the refusals an existing screen can meet |
| `stock-fixtures.ts`, `goods-receipt-fixtures.ts`; `purchase-order-fixtures.ts`, `screen-fixtures.tsx` | new; changed | P5.W1 on | the documents the specs draw, on invented data |
| `apps/web/src/modules/executive/lib/decision-view.ts`, `lib/brief-document.ts`, `components/FigureTile.tsx` | changed | P5.11a | the desk's row by kind; the figure's icon |
| comments that turn false: `components/PurchaseOrderActionDialogs.tsx:22, :424-425`, `WarehouseFormDialog.tsx:4`; `pages/ItemDetailPage.tsx:8`, `ItemsPage.tsx:7` | changed | with their facts | each names P5's receipts or stock as to come; the two on the tick say instead that the record knows only what a store has recorded |

The `ui-consistency` checklist of a web slice may merge or split the components of that slice's rows; the pull request
says so.

### 13.3 Docs

| File | Is | Slice |
|---|---|---|
| this file; `docs/12-planning/administration-module-decisions-and-phases.md`: the row of design §16.12 for the start of P5, and a design §22 entry | new; changed | Docs 1 |
| `docs/03-decisions/ADR-050-stock-is-a-movement-ledger-owned-by-warehouses.md`; `docs/03-decisions/README.md` | new; changed | Docs 2 |
| `docs/05-database/database-design.md:866`, §4D, which holds the order alone: the ledger and the four documents, the order's and the request's new fields | changed | P5.1, then the slice of each |
| `docs/01-domain/bounded-contexts.md:94`; `docs/01-business/module-hierarchy.md:75`. Both still say that Phase 4 is being built | changed | P5.1; P5.11; the close; P5.12 |
| `docs/12-planning/executive-module-design.md` | changed | P5.11a |

Every slice adds its bullet to `CHANGELOG.md`, its "built" entry to design §22, any answer of the owner to design
§16.12, and to this file the corrections found while building, dated.

## 14. What P5 does not touch

| Left to | What | What P5 leaves for it |
|---|---|---|
| P6 | material requests, issues to a department, returns of an issue; the home page's count of items below their minimum | the list of movement kinds, which grows. Until then a balance does not know what was handed out on paper, so **before P6's first issue each store is put right:** approved adjustments with the reason `issuedOnPaper`, from the paper slips or from a second count (P5Q-9) |
| P7 | transfers, counts, the freeze of a count | no `inTransitQty`, no `frozenByCountId`, no `counterpartWarehouseId`, no `ADMINISTRATION_STOCK_FROZEN` (C12) |
| P8 | supplier invoices, matching, the handover to Finance, debit notes, pair B4 | a receipt's lines keep price and `returnedQty`; no `invoicedQty` |
| P9 | the nightly integrity task, digests, the dashboard, reports across documents, a notice of an item below its minimum | the report on demand; the event `administration.item.belowMin`. No code of the module listens to it; an administrator can already build a notification rule on it (`apps/api/src/modules/hr/notification-rules/rule-subscriptions.ts:14-24`), and until P6 it fires on adjustments and returns alone |

- **IT, and its two registers of stock** (OD-02 A, OD-65 A; ADR-050). No row of theirs moves, and none is read.
- **The approvals engine and its screen.** One type is registered; `/system/approvals` lists it as it lists any other.
- **The platform.** Under `apps/api/src/platform/` only the realtime registry changes, and under
  `packages/contracts/src/platform/` the notification's routes and the figures' list. No reliable event, no sweep mark
  (PX-2), no server PDF, no new audit verb. Under `apps/api/src/shared/` only the counter's `ensure` changes.
- **HR.** Its permanent delete and the workforce reset gain rows, and no rule (§6.13).
- **What an order says:** its content, its bands, its paper and its approval are P4's.

## 15. Migration posture

- **No migration.** Six collections, their indexes, four counter rows, the templates, two file categories and the
  bundles are created if missing, by the seed and by the first write (design §15.3.2). No old document needs a value
  (§6.8). P5 needs no destructive operation (design D-17), and has no path that deletes a movement, a balance or a
  posted document.
- **Two indexes to know of.** `ix_delivery_receipt` is the only one built on a collection that holds data, by P5.2's
  start, through the seed's first step (`administration.seed.ts:348`); it is not unique, so no row can stop it. Without
  `ux_warehouse_item` two rows of one item in one store could both be counted, so `ensureStockRows` refuses until it
  stands (RK-03).
- **Deploy.** The API and the worker go together, P5.12 too, since the two daily tasks run in the worker: one is armed
  by P5.11a, the other by P5.12; a web slice goes with or after the API slices it depends on. **The first run after
  P5.12 tells of every order already late,** once each (§11.2): the buyer of each issued order whose delivery date has
  passed and that is not recorded as received in full, whatever came of it on paper, and whoever holds
  `administrationGoodsReceipt.create` then, of what is due at each store of theirs. The storekeeper's role has no holder
  at that moment (step 5), so those are the holders of `super-admin`, and of a role made by hand if there is one; a
  keeper is told on the first run after step 7. **Before P5.12 no late delivery is told of to anybody** (added
  2026-12-28, P5.11b).

**Before the first store starts.** First the owner has answered P5Q-1, P5Q-2 (were real orders issued since P4, and have
their goods come?) and P5Q-9, logged in design §16.12. P5Q-1 and P5Q-9 were answered on 2026-12-27, and the fact of
P5Q-2 on 2026-12-28: none was, for nobody has worked on the system in this department yet. An order issued from then on
is met by steps 7 and 8. They are told of this list with the nine questions, and again at the close. Each step is theirs
or an operator's, and P5.12 is merged at the end of step 5. On 2026-12-28 they said that steps 3 to 5 are done (design
§16.12):

1. The API and the worker are deployed from one commit of `main` that holds all of P5 but P5.12.
2. **Left out, by the owner's word of 2026-12-28** (design §16.12): the five postings of §12.4 are not timed, and no
   rehearsal is run, for there is no staging (§1) and they chose to start without a place made for it. So the first real
   receipt is the first trial. What the rehearsal was to go through is watched for in the first store instead: an
   opening that leaves out goods which came on an order not received yet, if there is one, that order's receipt, a
   receipt in two parts, a wrong receipt corrected, a real return, an adjustment approved, and the integrity report
   clean (step 9). None of these is made up on production: a posting there is for good.
3. Each item's kind and unit are read once more. Both lock with the item's first movement. Nobody has worked on the
   system in this department yet (design §16.12), so what P4's plan lists before the first real order (its §15, steps 3
   to 7) comes first where it is not done: the units, categories, items, warehouses and suppliers, the policy, the
   chains and the roles.
4. The storekeeper's role is first taken off whoever holds it, on the users' page: with a chain set, an approved
   adjustment could be an item's first movement. Then, on `/system/approvals`: a chain for stock adjustments, its last
   rung at the company's level (P5Q-7). Without a chain a submission is refused (OD-19 A), and an adjustment is the only
   way to correct a count.
5. The roles of an opening. `administrationStock.openBalance` works at "Whole company" / «الشركة كلها» alone (OD-69 A)
   and **needs two holders** (P5Q-8). Who keeps each branch's stores is settled now, and gets the storekeeper's role in
   step 7 alone: from P5.12 that role can post a receipt. A branch where the approver of its orders also keeps the store
   needs the role for a second person too (pair A2); entering that person on the store as its keeper does not do it.
   Then, on the owner's word, P5.12 is merged: the opening's key reaches whoever holds its two roles, and the receipt's
   joins the storekeeper's role, which nobody holds yet.
6. Each store has its named keeper entered on its record, before its first receipt is posted: the paper takes the name
   of that day.
7. **Each store is counted and its opening posted before anything else is posted there** (OD-63 A). Before the count,
   procurement lists its issued orders that are not received in full (the orders' register, by `receiptStatus`), and the
   keeper marks on the list what was delivered of each. Whoever writes the opening takes that off the count and attaches
   the list beside the counted sheet, for they may be unable to open an order; the other of the two checks it before
   posting (P5Q-2, P5Q-8). An item that moved first refuses its opening for good, and its stock then needs an approved
   adjustment with the reason `lateOpening`. A store of more than a hundred items takes several openings, each with its
   second person. **Once every store of a branch has its openings posted, and not before, the storekeeper's role is
   given at that branch** to its keepers.
8. Then the receipts of the orders already issued. What was delivered on them, kept apart or mixed with older stock, was
   left out of the opening, and is received as usual (P5Q-2); where goods were used, an approved adjustment
   `issuedOnPaper` takes off the difference. An order cancelled although its goods had come cannot be received: they
   enter by the count.
9. The integrity report is read after the first store's first receipts, and again after its first return and its first
   adjustment, since no rehearsal went before (2026-12-28).

Every branch may start at once (OD-80 A). With no rehearsal the lead advises one small branch first, best one with a
single store, since step 7 gives the keeper's role over a branch whose stores are all opened; and the rest once its
report is clean. That is the owner's to take or leave. Everybody who reads a balance is told what it does not show until
P6 (P5Q-9).

**Rollback** (RK-30). Each pull request rolls back as a whole, by a revert, and not while one that depends on it stands
(§3's table). The boot sync removes the rows of keys no longer declared, and the seed resets the bundles; a role made by
hand has its keys again at the next deploy. The collections, the documents and the templates stay, and a navigation row
opens nothing until the change is back.

- **What is never reverted while a receipt is posted:** P5.1 and P5.2, the ledger and what keeps a store with stock from
  retiring; **P5.5**, since P4's cancel comes back with its revert and gives back to the requests what has arrived;
  P5.6, since the orders would hear from the registry that nothing was received; P5.W5, whose page alone has the
  short-close and counts what is left; P5.W4a, for a return may then be written through the API and has to be read,
  posted or cancelled (added 2026-12-27). P5.W4b may be reverted by itself: a mistake in a posted receipt is then
  corrected through the API alone (added 2026-12-27). P5.7 is not reverted before P5.8, nor while a return is posted.
- **To stop receiving** without any of these. At once, with no deploy: the storekeeper's role is taken from its holders,
  on the users' page. To last: `administrationGoodsReceipt.create` is taken off the role in code, or P5.12 is reverted,
  which takes the opening's key off its roles too and stops the notice of late deliveries. *Rejected:* the revert of
  P5.8, which P5.W5, P5.W4, P5.9, P5.10 and P5.11b stand on.
- **A revert of P5.3b strands the adjustments that wait for a decision.** They hold no stock, and are decided when the
  change is back.
- A posting is never undone by hand on the database: §7.2 says what corrects each.

## 16. Exit criteria

Design §18.3.2's nine, worded so that one test or one reading decides each, and what the owner's answers and P4's owed
work add. A test file is one of §12.2's; "the lead" reads it in the pull request or at the close. The files of 6, 7, 9,
10, 14, 15 and 18 are corrected 2026-12-27, as P5.8a wrote them: what one file of the receipts was to hold is in four
more; and, on 2026-12-28, those of 16 and 17 as P5.9 wrote them, of 15 and 20 as P5.10a did, of 19 as P5.10b did, and of
22 as P5.11b did. The same day, as the phase was read against them at its close, the files of 3, 6, 7, 8, 19 and 20 are
corrected, and the words of 4, 6, 8, 11, 15, 23 and 25, each to what the code does and the sections above say.

| # | Holds when | Checked by |
|---|---|---|
| 1 | **The decision first.** ADR-050 is accepted and merged before P5.1 | the lead, in the order of merging |
| 2 | **The ledger is the balance.** After concurrent postings Σ movements = Σ balances, per store, item and bucket. The rows are made outside the transaction and change only inside it; the first use of one row by two postings leaves one row | `administration-stock`, and the invariant after every case of the files of §12.2 |
| 3 | **Never below zero.** Two postings out of one row, together over what is there, end as one 200 and one 422, and no balance is negative at any time | `administration-stock-adjustment-decisions`, `administration-supplier-return-races`; the ledger's own part `administration-stock` |
| 4 | **One door, one way.** Movements have no update and no delete path; no source file outside `warehouses/stock` imports the ledger's models, but for `administration-indexes.ts`, which lists every model; the tests read them | `stock-guards.spec.ts`, `stock-door.spec.ts` |
| 5 | **An opening is first.** A second opening, or one on a row that has moved, is refused whole, concurrent ones included. Its movements carry the instant of posting; the day of the count is shown and never dates a movement. Whoever wrote or edited it cannot post it | `administration-stock` for the ledger's own part, `administration-opening-balance-postings` for the rest |
| 6 | **A receipt is one act.** It moves the order, the requests and the ledger in one transaction, or nothing. An order it closes has one audit row more; each branch whose stock moved is signaled once; its movements, and an opening's, carry `unitCostMinor` and `currency`, both empty together on an opening's line whose cost nobody typed | `administration-goods-receipt-postings`, and the invariant after every case of the receipts' files; an opening's cost, `administration-opening-balance-postings` and the invariant of the openings' files |
| 7 | **Never more than ordered.** Receipts at once never pass a line's quantity to come; a receipt against its order's end either commits whole or is refused | `administration-goods-receipt-posting-races`, `administration-goods-receipt-order-races`, `administration-order-receiving-races` |
| 8 | **An order can always end.** In every state, with no receipt, a draft one or a posted one, the cancel, the short-close and the remainder's cancel agree. An order with something to come has an act that ends it, once no draft receipt is in the way; a cancel never ends an order on which a receipt was posted; each refusal over its receipts, or because nothing would be left to come, names the act to use, or the draft; one asked of an order in another state names that state | `administration-order-closing`; `purchase-order-rules.spec.ts`; the page's words `administration-i18n.spec.ts` |
| 9 | **A request closes, once:** by the last receipt, by a short-close, by its own remainder's cancel, and by the last of two such acts at once, with one event | `administration-order-closing`, `administration-goods-receipt-order-races` |
| 10 | **Corrections.** A real return gives the quantity back to an open order alone; `entryError` always does, reopens an order that a receipt closed, and leaves a short-closed one closed | `administration-supplier-return-postings`, `administration-goods-receipt-corrections` |
| 11 | **The pairs.** A2, OB1, and A1 and B1 on an adjustment, are refused by the service; A2, A1 and B1 through the override and a delegated key too, neither of which an opening has: its key counts at organization scope alone, which no delegate holds (§9.3) | the file of each document |
| 12 | **Races.** Each row of §12.2's table ends as it says | the files of §12.2 |
| 13 | **The hundred lines.** §12.4's first row passes | nobody: **not met, and not waited for.** The owner starts the stores without the measurement (2026-12-28, design §16.12; §1). What a developer's machine took is in design §22, and does not meet it; RK-33 stays open, with the remedies of §7.16 behind it |
| 14 | **The keeper alone.** A login with the storekeeper's role and no key of the order does the whole of receiving, and no answer it gets holds a price | `administration-goods-receipt-corrections`, and from P5.12 with the role alone; `administration-store-start`; then a keeper, at the first store's first receipt |
| 15 | **Who reads a price.** Each figure of §9.3 reaches whoever that table names, and nobody else, in an answer, a notice, an event or a file (the audit trail says an opening's cost in clear, §10.2); the case of an order of one branch delivered to another among them | the file of each document; a receipt's prices `administration-goods-receipt-corrections`, a file's `administration-stock-exports` |
| 16 | **The papers.** A receipt's print is counted and audited once, two at once never carry one copy number, a draft's preview is neither; the return's and the adjustment's are not counted. Formal Arabic, Latin digits, the one print door | `administration-stock-papers`, the adjustment's `administration-stock-adjustments`, the web's print specs; then §12.4's third row |
| 17 | **The files.** An adjustment that writes goods off is not submitted without its evidence; a draft receipt takes its delivery papers and a posted one no more; the signed copies follow each document's own guard sets | the file of each document; the copies of a receipt and of a return `administration-stock-signed-copies`, an adjustment's `administration-stock-adjustment-decisions` |
| 18 | **Goods that came first.** An order whose goods came before their receipt ends closed, with the balance equal to the count (P5Q-2) | `administration-goods-receipt-corrections`; then the first such order, if there is one |
| 19 | **The cards and the report.** Opening plus in less out is closing; the card of an item's whole history in one store never shows a balance below zero (§7.13 says when one of some days may); `stock-integrity` finds nothing over all that the files of §12.2 wrote but what their worlds planted, and finds one planted drift of each of its checks | `administration-stock-reports`, `administration-stock-integrity` and the invariant; then §12.4's fourth row, for the cards on paper |
| 20 | **The exports.** One audit row per download, within the key's own scope; each opens in Excel with its Arabic, the order's among them, which P4 owes | `administration-stock-exports`, the two cards' `administration-stock-reports`, the orders' `administration-purchase-orders`; the owner or a buyer, for Excel |
| 21 | **Nothing out of reach.** Each of the twelve keys is in a ready-made role: the two that start a store since P5.12, and in none before it; each page has a row, or a page that links to it | `administration.module.spec.ts`, `seed-navigation-administration.spec.ts` |
| 22 | **The notices.** Each act tells the audience §11.1 names, and nobody else; a late order is told once | `administration-stock-adjustment-notices`, `administration-delivery-notices`, `administration-late-deliveries` |
| 23 | **The gates.** Every pin of §12.3 is moved in its slice; the CI jobs are green, each within its limit; about how many CI minutes in each pull request, and the measured ones in design §22, in the entry that says what is built (RK-01) | the lead, in each pull request |
| 24 | **The records.** A "built" entry per slice in design §22 with its rollback note; CHANGELOG bullets; the owner's answers in design §16.12 | the lead, at the close |
| 25 | **The owner's acceptance.** They are told of §1.2's readings and departures, §2's working defaults, those that design §22's entries of P5 name, and §15's list, and accept after the first store's first real receipts (§15 step 9; corrected 2026-12-28: this said in the rehearsal, which there is none of); a "P5 closed" entry records it, with what §1 lists as owed by earlier phases, met or still owed | the owner |

## 17. Risks

Likelihood (L) and impact (I) are H, M or L, judged before mitigation, as design §17 rates them.

| # | Risk | L | I | Mitigation |
|---|---|---|---|---|
| P5-R1 | **An order whose goods came is cancelled,** and what it held is bought again (P4-R8, until each store has received the orders issued before it started) | M | H | the tick stays in both dialogs (§9.4); the server's condition ships in P5.5, before a receipt can be posted; it asks the receipts, not `receivedQty`, inside the act's transaction; §15 says what may not be reverted |
| P5-R2 | **An order that nothing can end:** a receipt all of whose goods were refused, or one undone, bars the cancel, and a cut of everything is refused | M | M | the short-close takes any order with a posted receipt, and every refusal names it (criterion 8) |
| P5-R3 | **A request never closes,** when two last receipts each see the other's order open | M | M | every request the order still held something of is written, with nothing to give back too (§7.11); the race; check 6 of the integrity report |
| P5-R4 | **An opening is refused for good** because the item moved first in that store | M | M | §15 steps 4 and 7, and P5.12; the draft names every such line early; `lateOpening`, approved |
| P5-R5 | **Goods are counted twice:** in the opening and by the receipt of an order issued before P5 | H | M | P5Q-2 and §15 step 8; the opening's form says what to leave out, the list of §15 step 7 says what that is, and the line's note what was left; a balance too high is taken off by an approved adjustment |
| P5-R6 | **A forgotten draft receipt blocks the buyer,** who can neither close nor cancel the order, nor cancel the draft | M | M | the refusal names the store, who wrote the draft and its day; anybody with the receipts' key in that store cancels it |
| P5-R7 | **Two people are needed at one time,** in a branch that has one: the opening, the adjustment, and a receipt whose order the keeper approved | H | M | P5Q-7, P5Q-8 and §15 step 5 say it before the roles are given; the draft says it before the press |
| P5-R8 | **A balance is read as what is on the shelf** while goods leave on paper until P6 | H | M | P5Q-9; the words of the stock page; no notice and no tile is built on such a balance (OD-61 A); each store is put right before P6's first issue (§14) |
| P5-R9 | **Postings wait on one another.** One counter, one order and up to a hundred balance rows and requests in one transaction (RK-33) | M | H | the counter and the rows are not written when they need not be (P5.1); legs in one order; §12.4's measure is not made, by the owner's word of 2026-12-28 (design §16.12), so the first real postings are its only one; the remedies of §7.16 stand behind it |
| P5-R10 | **A posting that got no answer is pressed again** | M | H | the head's status and version: the second is refused, and nothing posts twice; the dialog reads the record again before it offers the button |
| P5-R11 | **A name outlives its person** on a document that nothing deletes | L | M | each name stands at the top level beside its id, and the keeper's employee id brings the document into HR's census, which refuses a name nobody classified (§6.9, §6.13); an opening stores none |
| P5-R12 | **P5.5 changes P4's machine under live orders** | M | H | a slice of its own, before any receipt exists; the old specs, changed only as §12.3 says; an order nothing was received of behaves as P4 left it |
| P5-R13 | **A cost is read as a valuation.** It is net of tax and of the order's own charge, and an opening's is typed | M | L | the form says the basis; no page sums a cost (§9.3) |
| P5-R14 | **The attachments' lift changes the purchase request's** | L | M | the request's own API cases stay where they are and pass unchanged (P5.3a); on the web the request's screens pass, and only the cases over the component's source and names follow it (P5.W1b, §12.3) |
| P5-R15 | **Pull requests above 500 lines,** twenty-seven of thirty by §3's estimate; P4's came to 1.65 times theirs, and the first slice of a new document to 2.6 times | H | L | a feature's coupled files travel together (design §18.4); each states its size; P5.W1 is split in three (2026-12-25, §3), P5.6, the next one that would pass what a review can hold, in two (2026-12-26, §3), P5.W3, P5.W4, P5.7, P5.8 and P5.11 in two each (2026-12-27, §3), and P5.10 in two and P5.W6 in three (2026-12-28, §3) |
| P5-R16 | **CI time.** The heaviest suites of the module arrive | M | M | the files by act of §12.2; the slowest shard named in each pull request (RK-01) |
| P5-R17 | **The owner answers one of the nine defaults otherwise** after it is built | M | M | §2 says what each costs to change; none needs a migration |
| P5-R18 | **P1's to P4's acceptances stay owed** while P5 builds on them, and a role's holders are not known when it widens | H | M | §1 lists them, and criterion 25 asks for them; the first store's first receipts are the place to look at all five; the holders were to be read before P5.2 (§3) and were not: the storekeeper's and the opening's are read at §15 steps 4 and 5, and the list of the rest is still owed by the owner (design §22, "P5 built") |
| P5-R19 | **A store retires as goods enter it.** The retirement asks what holds the store and then writes, and a posting reads the store and writes no field of it: an opening both written and posted between the two leaves stock in a retired store | L | M | documents are asked before stock (§7.5), so a draft that stood when it asked is always seen, and an open order holds the store of its receipts; the store can be opened again, and its stock is on the list |
| P5-R20 | **A requester was told that goods came which did not,** and the wrong receipt had closed their request: what never came can no longer be ordered on it | L | M | the notice `deliveryEnded` goes to closed requests too and says that a new one is needed; the short-close and the remainder's cancel name those requests before the press (§9.4) |
| P5-R21 | **Goods missing from a store are booked as a return or as a typing error,** by one keeper alone, since a return has no pair | L | H | the buyer is told of every return of their orders, and the order's page says which of the two it is and why; the auditor and the affairs manager see every return; the owner is told (§2) |

**The design's risks that bind P5,** each held by what is named: RK-01 (criterion 23); RK-02 (the lint rule and its
spec); RK-03 (§15); RK-04 (a number's unique index holds only rows that have one, §6.10); RK-06 (§10.1); RK-08 (a
quantity is positive, its direction the kind's); RK-11 (§14, IT); RK-13 (Cairo's day, of a posting and of a card's
range); RK-14 (the print-window census); RK-17 (§12.3); RK-21 (a name enters the catalog with its emitter); RK-22 (the
seed's coverage); RK-23 (§9.4's words); RK-24 (the row-stream census); RK-26 (an adjustment's last rung, at the
company's level, P5Q-7); RK-28 (ensures that bear a twin); RK-30 (§15); RK-31 (the adjustment's department is a
`departmentId`); RK-33 (§7.16, §12.4); RK-34 (P5-R11). RK-29 does not arise: every verb P5 writes is deployed. RK-05,
RK-20 and RK-27 are not reached: no reliable event, no cost center, no count. **P5 closes** P4-R2, real orders that
cannot be received, and, once each store has received its older orders (§15 step 8), P4-R8, an issued order cancelled
after its goods came.

## 18. Review

Design review of this re-detail, **Full** preset, 2026-12-24 and 2026-12-25, as the design-review skill runs it
(`.claude/skills/design-review/SKILL.md`), modeled on P4's record (`administration-module-phase-4.md`, §18). The feature
range is the front matter to §2; the detailed range starts at §3, the delivery plan. The review is the gate before P5.1,
P5's first code pull request (design §18).

- **Reviewers run.** A `egm-zoom-out`; B `egm-comprehension`; C `egm-design`, `egm-structural` and `egm-style`; the
  fixes; D `egm-zoom-out`, with A's findings; E `egm-implementation-readiness`, `egm-codebase-details` and `egm-style`;
  the fixes; E's first two again. Each round's findings were tried by agents that wrote neither them nor this document.
  Not run: none.
- **Dropped under (c).** One, in round 1: that design §16.12 and §22 say nothing of P5 yet, which §3's Docs 1 row
  already lists as its work. None under (a), (b) or (d).
- **Round 1 (A–C): 58 findings, 30 Major and 28 Nit, no Blocker. One dropped, 11 told twice, 10 valid in part; all that
  was valid is fixed.**
  - *What the owner hears.* What it costs to start a store before P6 is told whole, with its limit and what puts it
    right (P5Q-9). Goods that came before P5 are left out of the opening, in place of a second document for each order
    (P5Q-2). That one keeper alone can lower a store's stock by a return is said, not left to be found (§1.2, P5-R21).
  - *The start is held in code.* The two keys that start a store join the ready-made roles in a slice of their own,
    P5.12, merged on the owner's word (§3, §15).
  - *Low stock.* No digest, no notice and no tile is built on a balance that leaves out what was issued on paper; the
    stock list's filter says so on the page (§1.2, OD-61 A).
  - *Prices.* A movement's cost and an opening's are shown by one rule of their own, so that no page of the stock shows
    a price that the order hides (§9.3).
  - *Corrections.* What corrects each posted document is said for every state of its order, and a requester whose goods
    never came is told that a closed request needs a new one (§7.2, §7.9, §11.1).
  - *Less code.* The daily sweeps of three documents share one body, and pair A2 is judged once (§7.12, §11.2).
- **Round 2 (D–E): 51 findings, 22 Major and 29 Nit, no Blocker. 46 valid, 4 in part, one told twice, none dropped; all
  that was valid is fixed.**
  - *The ticks stay.* Orders issued since P4 are received after their store starts, so until then the reader alone knows
    that goods came: both cancels go on asking (C32, §9.4).
  - *A way that was missing.* Goods that came on an order ended short and were not typed enter by an approved adjustment
    (C31, §7.2).
  - *The order of the start.* The storekeeper's role is off its holders until the openings of their branch are posted,
    and a list of the orders not received in full goes with the count (§15).
  - *Late deliveries.* The task is armed with the key that records a receipt; earlier it would call every order late
    (§11.2).
  - *One pass over an order's requests* gives back, settles and closes, so that two orders which share requests never
    wait for one another in a circle (§7.11).
  - *What the code already refuses.* The guards of the attachments' lift, of services that only read, of the items'
    picker and of a warehouse's routes are named one by one (§12.3), and each slice lists every file it writes (§13).
- **Stage E run again**, with `egm-implementation-readiness` and `egm-codebase-details`: 13 findings, 3 Major and 10
  Nit, no Blocker. 11 valid, one in part, one told twice; all that was valid is fixed. The list of §15 no longer waits
  for itself: P5.12 is merged once the opening's two holders are named, and a keeper gets the role after the openings; a
  request with nothing ordered is told which act ends its line (§7.2); the guard of a branch document's service learns
  how an opening and a return are authorized (§12.3); a signed copy that a returned adjustment still links is not
  deleted or rewritten through Files (§4.3).
- **Contested, accepted, declined, open, escalated.** None. The nine questions of §2 were there before the review; each
  is built as its working default.
