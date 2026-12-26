# Administrative Affairs — Phase 4: purchase orders (re-detail)

**Status:** BUILT, v1.0 (2026-12-24). Its fourteen slices are merged, and design §22's "P4 built" entry says how each
exit criterion (§16) was checked. The owner's acceptance on staging is what is left, with the list of §15 before the
first real order. The fixes of its design review (§18) are folded in; its nine questions are built as working defaults
and are put to the owner at the close (§2). This is the P4 re-detail that design §18 and §21 require before a phase's
first pull request: the plan of record re-checked against the code (a drift check) and re-detailed in a sibling file,
whose design review "is the gate before that phase's first pull request" (design §18). Design §22 records it.

The design is FROZEN v1.0, in four files: §0–§3 in [administration-module-design.md](administration-module-design.md),
§4–§7 in [administration-module-design-flows.md](administration-module-design-flows.md), §8–§14 in
[administration-module-design-integration.md](administration-module-design-integration.md) and §15–§22 in
[administration-module-decisions-and-phases.md](administration-module-decisions-and-phases.md). "Design §n" below means
those sections; a bare §n is this document's. The freeze covers D-1…D-22, the design §3.6 dependency graph, the states
and edges of design §5 (for P4: the thirteen rows of design §5.6, and rows 8 and 9 of the purchase request's §5.4), the
scope rules of design §7, the realtime rules of design §9 and every name design §2 fixes. Routes, bodies, DTOs, fields
beyond their names and exit criteria are the plan of record, which this document re-details. P4 touches no stock rule.

**Paths.** Code paths are from the repository root, with these shorthands. Module paths are under
`apps/api/src/modules/administration/` unless they say otherwise. "The PR feature" is `procurement/purchase-requests/`
there, "the RFQ feature" `procurement/rfqs/`, "the quotations feature" `procurement/quotations/`, "the policy feature"
`procurement/procurement-policy/`, and "the order feature" the new `procurement/purchase-orders/`. Contract paths that
start with `modules/`, `events/`, `errors/` or `platform/` are under `packages/contracts/src/`. Web paths in §9 and §13
are under `apps/web/src/modules/administration/` unless they say otherwise. Documents in `docs/12-planning/` are cited
by file name; "P2's plan" and "P3's plan" are `administration-module-phase-2.md` and `-phase-3.md`. A bare `:n` cites
the file named last before it.

**Drift check** (design §18), on `main` at `27e2cc50`; the design's own base is `9efdcbd9`, and P3's plan was written at
`4f5b16a1`. §1.4 lists what the code changes in the plan. Two changes made outside the module since P3's plan matter
here: the senior-management module with its page of waiting decisions (`27e2cc50`; §1.4 item 8), and BullMQ 6, which
arms a recurring task from the manifest alone (`3c708c6d`, `9fb175be`; §11.2). Two older rules bind P4 as they bound P3:
the 30-second limit on a database read, with the rule that a searched text is escaped (`58de8f95`; §6.5), and
`streamRows`, the loop of the exports that read a cursor (`apps/api/src/shared/utils/stream-rows.ts`; §8.5). Each pull
request re-pins the lines it touches, as design §19.1 does.

**Terms.** The terms of P2's and P3's plans hold ([administration-module-phase-2.md](administration-module-phase-2.md),
[administration-module-phase-3.md](administration-module-phase-3.md)): a **PR** is a purchase request, «طلب شراء»; an
**RFQ** a request for quotation, «طلب عروض أسعار»; a **quotation**, «عرض سعر», a supplier's answer to it; the **award**,
«ترسية», the choice of a quotation line for an RFQ line; a **source** one PR line cited with a quantity; a **slice** one
of the phase's code pull requests; a **pair** two acts design §6.6 gives to different people. This document adds:

- A **PO**, or **order**, is a purchase order, «أمر شراء». Its **buyer** is whoever created it, and its **awarder**
  whoever awarded the RFQ it comes from.
- A **claim** is the quantity an order holds on a PR line. An order claims at its submission, not as a draft. A
  **give-back** returns a claim, whole or in part. A line's `orderedQty` is the sum of what the live orders hold on it.
- A **live order** is one that counts as ordered (`PO_COUNTS_AS_ORDERED`, §7.4): `pendingApproval`, `approved`, `issued`
  and, from P5, `closed`, whose goods were bought. A draft is not one, and is named as a draft. Design §5.14's
  `PO_CLAIM_OPEN`, the same without `closed`, is what a PR's close asks, and comes with it in P5.
- A PR line's **open quantity** is what may still be ordered: asked for, less what was cut or cancelled, less what is
  ordered. P3's plan calls it the sourceable quantity, and the code `sourceableQty`. The code's `openQty` is another
  figure, which does not take off what is ordered
  (`procurement/purchase-requests/purchase-request-lifecycle.ts:235-242`); no rule here uses it.
- A **band** is one row of the procurement policy: amounts up to a limit, with their minimum of quotations and, from P4,
  their **approval number**, which names the approval type of that band's orders (§6.4).
- A line's **store** is the warehouse it is delivered to (`deliveryWarehouseId`). The screens, the paper and the export
  call it what the module's screens already do, «المخزن» / "Warehouse".
- The **net total** is the sum of an order's line totals, before tax and before any amount for the whole paper. It is
  `totalMinor`, and it picks the band. The **final total** adds the order's adjustment and tax, and is what the supplier
  will ask for.
- A **remainder cancel** cancels what is left of a line, or a part of it, while the document stays open.
- A **paper of record** is a printed paper whose prints are counted and audited (OD-59 A). A **preview** is the same
  paper before it is final, and is neither.
- **The company's level** is organization scope, «الشركة كلها» / "Whole company" on the roles page. A role given over
  every branch is not that, and hears nothing of central buying.
- **The override** is `approval.override`, a key of the platform that no bundle of the module holds. Whoever is given it
  may decide in an approver's place (P2's plan §8.6).
- **Concurrency classes** are design §5.1.3's: **V**, the versioned update of a draft; **C**, one conditional write on
  `{ _id, status, __v }`; **T**, a transaction (`unitOfWork`); **A**, an approval append, which is C with
  `approvalSteps.<n>` not yet there.
- **Register ids** are the design's: D-n, OD-n, RK-n, PC-n and PX-n, PRQ-n (P2's questions), P3Q-n and P3-Rn (P3's
  questions and risks). P4Q-n are this document's (§2), and C-n the corrections of §1.5.

## 1. Scope

**The problem.** An award leads nowhere in ECMS. The supplier is chosen and the sheet is signed, but no order is
written, so an approved request has only one exit, a cancel, and nothing shows what was bought, at what price or on
whose approval. The owner asked for that step by name, «Supplier Selection → Purchase Order» (design §0). It is also the
step the first production use waits for: the requests' roles and the buyers' roles go to production when P4 ships
(PRQ-3, P3Q-5).

**The path.** The buyer opens an awarded RFQ and writes the order of one of its suppliers: the lines, prices and terms
come from the award, and the buyer sets the store each line goes to, the delivery date, and the tax and charges the
supplier will bill. Submitting it takes a number, claims the quantities from the requests, and puts it on the approval
chain of its value band. Once approved it is printed, signed, handed to the supplier and issued, and the supplier's
signed copy is filed on it. An order that is rejected, returned or cancelled gives the quantities back, and they can be
ordered again.

**Why now.** It is the next phase in design §18.2's order, after P3, and receiving (P5) reads its lines.

**When it starts.** The owner's rule is one phase at a time, each closed before the next («وامشى Phase واحده وبعد ما
نقفل كل واحده ندخل على اللى بعدها», design §16.12). P3's closing report went to them on 2026-12-23, and they answered it
the same day: «اعمل مقترحاتك وكمل». P4 therefore starts with the acceptance of the earlier phases still owed, as P3 did.
These stay open and are recorded in design §22 when they are given: Phase 1's criterion 9, P2's criteria 8 (the
contention run on staging) and 15, and P3's criterion 15.

### 1.1 What P4 builds

| # | Piece | From the design | Detailed in |
|---|---|---|---|
| 1 | Purchase orders, `administration_purchase_orders`, numbers `PO-{YYYY}-{seq:6}` taken at submission | §2.5, §2.8, §5.6 | §4, §6, §7 |
| 2 | The first claims: `orderedQty` and `orderStatus` of a PR move in the order's own transaction | §2.1, §5.1.3, §5.12 | §7.5 |
| 3 | Approval by value band, one approval type per band | §6.4, OD-18 | §6.4, §7.6 |
| 4 | Pair B3: whoever awarded the RFQ never approves its order | §6.6 | §7.6 |
| 5 | The order's paper, the module's first paper of record, with the verb `administrationPrint` | §11.6 | §8.3, §8.4 |
| 6 | Issue to the supplier, and the supplier's signed copy | §5.6 row 6, §11.4 | §7.2, §8.2 |
| 7 | Cancel, and the cancel of a remainder, on an order and on a PR | §5.6, §5.4 | §7.2, §7.7 |
| 8 | The module's first register export, an audited CSV | §11.7, OD-60 | §8.5 |
| 9 | What P3 left to it (P3's plan §1.3, and P3-R8 for the last): what an order says of the quotation's adjustment and tax, an award's lines not yet ordered, and an offer that expired since its award | §4.2.3 | §2, §4.4, §6.2, §7.7, §7.8 |
| 10 | Orders on senior management's page «بانتظار القرار» | none, the page is newer | §1.4 item 8, §11.4 |
| 11 | The notices of an order's acts, and the daily reminder of one that waits | §11.1, OD-61 | §11 |

### 1.2 The owner's answers P4 applies

On 2026-11-24 the owner adopted every recommended default as the working answer («بص اعمل انت الـ Recommendations من
عندك دلوقتى وبعدين نبقى نعدل», design §16.12). P4 applies these:

| Decision | Answer | What it means in P4 |
|---|---|---|
| OD-14 C | a non-stock item is a kind of item | Every order line names an item (§1.4 item 2). |
| OD-18 A | one approval type per value band; the basis is the order's total at submission; thresholds organization-wide | §6.4, §7.6. The tolerance needs nothing: OD-32 A allows no excess. |
| OD-19 A | a submission is refused when no chain covers it, or nobody can decide it | §4.4. A band whose chain is not configured refuses every order in it, so the policy page says which has none. |
| OD-20 A | the platform's engine, repaired by PX-1; the chain is pinned at submission | A chain edited while an order waits does not move it. |
| OD-21 B | the pairs of design §6.6 | A1, B1 and B3 (§7.6). The deciders of every round are kept for P5's pair A2. |
| OD-22 A, P3Q-2 (a) | one purchasing department, for all branches | The order is filed on the buyer's department copy, whose chain approves it (§6.1). Each line names its store. |
| OD-24 A | the order's approval covers the award | The order's record shows the award beside it (§6.7), and an approver holds the RFQ's key too (§1.4 item 6). |
| OD-25 A | receipts fill the oldest approved source first, a remainder goes back to the newest first | §7.5's split and give-back. |
| OD-26 A | a decrease cancels what is left of a line; any other change is a cancel and a new order | The remainder's cancel (§7.2). No amendment act. |
| OD-27 A | buying starts from approved PR lines | Every order line has at least one source. |
| OD-28 A | a short-close only after a receipt; a line a live RFQ cites refuses its cancel | No order can be short-closed before P5 (§1.4 item 1). OD-28.3 binds the PR's remainder cancel too (§7.7). |
| OD-29 B, OD-30 A | net lines, tax and total typed as printed; EGP only; two decimals | §6.2; the order's own tax and adjustment are P4Q-4's. |
| OD-31 A | printed and sent by hand; the channel recorded; the signed acknowledgment filed | §8.2, §8.3. The channel is a reading below. |
| OD-56 A | no commitments | Every event stays in-process, and none carries an amount (§10.3). |
| OD-58 A | `PO-2026-000001`, taken on leaving draft; cancelled numbers stay listed | §6.6. |
| OD-59 A, and its (i)s | the order's paper is counted and audited; approvals print as electronic lines; the signed copy is not withdrawn once the order is closed | §8.2–§8.4; who signs is P4Q-6. |
| OD-60 A | a server CSV of the order register, under `.export` | §8.5. |
| OD-61 A | `approval` and `workflow` categories; daily reminders | §11. |
| OD-66 A, and its (i)s | Fleet's purchases, fees and vehicle contracts stay in Fleet | §14. |
| OD-69 A | the top bands sit on `organization` rungs, which no delegate stands on | A setting of the chains, not code; a go-live step (§15). |
| OD-71 A | one key per approval type; two desks at one level are not told apart | P4Q-3 says what this costs. |
| OD-72 B | an approver may return an order for amendment | §7.2 row 5. The number is kept. |
| OD-73 A | prices only to whoever may see the order | §6.7; no amount in a notice or an event. |
| OD-76 A, OD-77 A | PDF and images; everything kept | §8.1. |
| OD-78 A, OD-80 A, OD-81 A | ready-made roles; all branches at once; several pull requests per phase | §9.3, §15, §3. |

**Readings of the adopted defaults.** Where a default leaves a detail open, P4 builds the reading below. Two rows
**depart** from the adopted words, and say so. The owner is told of the table at the close (criterion 17).

| Default | The reading P4 builds | Rejected, and why | What changing it later costs |
|---|---|---|---|
| OD-18, "the PO total" | The net total, before tax and before the order's adjustment (`administration-module-design-integration.md:1656-1658`). It is the kind of sum on which P3 judges the minimum of quotations, and not the same number: P3 takes it over the whole award, P4 over each order, so an award ordered in two may ask for a lower desk than its quotations were counted for (P4Q-9) | The final total: the tax would move an order to a higher desk. The award's total: an order would be judged on lines it does not carry, and on another supplier's | One line in `purchase-order-rules.ts`; orders already submitted keep their type |
| OD-18, "plus a derived split-purchase report" | With the reports, in P9 (P4Q-9). Until then the approver sees the other orders of the same award, with their totals (§6.7), and the policy page says, at a second band, that split purchases are not looked for | A check across awards on the approver's screen now: with one band nothing can be split under a limit | One read over `ix_supplier_status` and a line on the record |
| OD-25 (i), an offer smaller than its line | The draft fills the oldest approved source first, and the buyer may change the split before submitting. The decision names receipts and give-backs alone | A fixed split: a branch in a hurry could not be served first. In proportion: fractions of whole units | One pure function |
| OD-29 B, on an order | The buyer types the tax and any charge or discount for the whole paper; the draft takes them from the quotation when it orders the whole of it (P4Q-4). Neither weighs in the band | Sharing them out by value: a figure the supplier never offered. Leaving them out: the paper would not say what will be billed | A rule for the split, and one sum |
| OD-31 A, "channel recorded" | **Departs**, as P3 did for the RFQ. The issue stores its time and its person, and no channel. The supplier's signed copy, filed on the order, is the proof that it arrived | A list of channels: design §11.6.7, which OD-31 cites, names none, and every order goes by hand | One field and one choice in the issue dialog; orders issued before it have none |
| OD-59 (i), wet signatures "only for hand-over acts: receipt, issue, dispatch and the count result" | **Departs.** Two company signatures and a block for the supplier, with the approvals as printed lines (P4Q-6). By the adopted words an order would print its approvals alone | Those words as they stand: the supplier is asked to sign and stamp a paper that the company did not | A row in the paper's data, no migration |
| OD-61 A, audiences | Each act tells whoever acts next or whose need it is (P4Q-7) | The approvers and the buyer alone: an approved order would wait until somebody opened the register | A template and an audience each |
| Design §5.6, "complete" at the submission | The delivery date is asked for, and may not be past; the store of every line too. Terms and notes are not | Neither: nobody could say later that a delivery is late. Every field: a term the supplier never named would be made up | One rule in `purchase-order-rules.ts` |
| OD-73 A, on senior management's page | An order is listed there for every reader of the page, and its supplier and amount only to those who may open the order | The amount to every reader: it goes round OD-73. No order at all: the general manager would not see what waits for them | One condition |

### 1.3 What P4 leaves to later phases

- **P5:** goods receipts, and with them everything only a receipt makes possible: an order's close and its short-close
  (`/:id/close`), a PR's close, the events `administration.purchaseOrder.closed` and
  `administration.purchaseRequest.closed`, the registry of receipts against an order, every value of `receiptStatus` but
  `notReceived`, the refusal that takes the place of the boxes to tick of §9.4, the keeper's list of what is due at a
  store, a reminder of a late delivery, and pair A2. Until then an issued order stays `issued`, and a PR ordered whole
  stays `approved` (§1.4 item 1). The cancel of an issued order also waits for the condition of design §5.6 row 12, that
  nothing of it was ever received: P5 puts it in the cancel's own write, with the first writer of a received quantity,
  and a spec fails on the day that writer comes (`purchase-order-lifecycle.spec.ts`). **P5 also owes a way to settle an
  order whose goods came before the opening count,** without adding the stock twice and without giving its claim back: a
  receipt that moves no stock, or a receipt followed by an approved adjustment out (design §18.1, A11). P5's re-detail
  chooses (P4Q-1).
- **P8 and P9:** invoices against orders, the split-purchase report, supplier purchases and the module's dashboard.
- **When the owner asks:** an order with no RFQ behind it (P4Q-2), a second approval key for a higher desk (P4Q-3).

### 1.4 Drift check: what the code changes in the plan of record

Each item says what the design planned, what the code shows, what P4 does, and what it rejects and why. Lines are those
of `27e2cc50`; a citation of a design file that this change also edits names the row, not the line.

**A. Forced by the code, or by what P4 does not have**

1. **Nothing closes in P4.** The plan's P4 rows (design §18.2 and §18.3) ship `/:id/close` and the order's `.closed`
   event; P2's row and P3's plan (`administration-module-phase-3.md:149-150`) give the PR's. An order closes when it is
   fully received, or short after a receipt (design §5.6 rows 7 and 8), and a PR closes once no order holds an open
   claim on it (design §5.4 row 9): each needs a receipt, which is P5's. In P4 an order's claim ends only by giving the
   quantity back, so no PR can meet its condition either: what is ordered stays claimed by a live order. P4 keeps rows
   7, 8 and 13 and the PR's row 9 in the lifecycle tables and stores `notReceived`. The PR's `closeCondition` and
   `orderStatusOf` exist since P2 (`purchase-request-lifecycle.ts:248-266`): P4 calls the second and leaves the first to
   P5. `receiptStatusOf`, the route, the two events, their writers and the registry of receipts come with P5, whose list
   they join. *Rejected:* a close by hand, "received outside the system" (P4Q-1); a route no order can use.
2. **Every order line names an item.** Design §2.5 leaves `itemId` null on a non-stock line
   (`administration-module-design.md:1332`). OD-14 C was adopted, a non-stock need is a kind of item, and a PR's line
   already requires one (P2's plan). *Rejected:* a nullable field that no writer leaves null.
3. **A band needs a number of its own.** Design §6.4 names a type per band, `administration.purchaseOrder.band<N>`
   (`administration-module-design-flows.md:1712`). The platform's types are registered in code at module load, and a
   policy row has only a limit and a minimum (`procurement/procurement-policy/procurement-policy.model.ts:15-20`), so N
   would be the row's place, and a band inserted in the middle would hand each later band's chain to the next one. P4
   stores the number on the row (§6.4) and registers ten types, as many as the policy may have bands
   (`modules/administration-procurement.ts:943`). *Rejected:* the row's place, for that reason; one type for every band,
   which cannot send a large order to a higher desk.
4. **The chain kept on the order is a list of steps.** Design §2.1.2 types `approvalChainShape` as `string[]`; the
   engine's pin is `ApprovalStep[]`, and the PR stores that (`procurement/purchase-requests/purchase-request.model.ts`).
   P4 stores what the PR stores. *Rejected:* the design's strings, a second shape beside the PR's that every decision
   would have to turn back into steps.
5. **The order reads the award through the RFQ feature.** No feature but `rfqs` may import `quotations`, and a guard
   spec holds it (`administration-scope-guards.spec.ts:430-441`), while neither feature's `index.ts` exports an award.
   `rfqs` exports two functions to the order feature (§7.8): one reads an award with its quotations' lines, prices,
   terms and validity, and one is the touch-write of item 9. It also exports what registers an answer to "which orders
   cite this RFQ?", which its record asks and `purchase-orders` answers, as the PR feature does for the RFQs
   (`purchase-request-citations.ts`). *Rejected:* opening `quotations` to a second importer.
6. **An approver reads the RFQ under the RFQ's own key.** Design §11.3 lets an order's `.approve` open its RFQ's files
   through the order (`administration-module-design-integration.md:756-759`), because the approval covers the award
   (OD-24 A) and an approver on a `unit` rung holds no RFQ key. P4 has no such reader: `.approve` goes to one bundle,
   the affairs manager's, which holds `administrationRfq.view` (`administration-roles.ts:92-101`), and the chain at the
   start has one rung, the company's (P4Q-3). Since P3Q-6 (a), offers are not confidential inside the company. So
   whoever is given an order's `.approve` is given `administrationRfq.view` with it (§15 step 6), and the order's record
   shows the award's facts to every approver whatever they hold (§6.7). The clause waits for the first rung below the
   company's level whose approver should not read RFQs. *Rejected:* the clause now, a registry between two features,
   five changed reads and a wider file authorizer, for a reader nobody has named.
7. **What the PR's chain does moves to shared code first.** The pairs (`purchase-request-rules.ts:127-184`), the
   rejection's reason (`:193-202`), the stuck audience (`:288-312`), the append to the trail and the round's archive
   (`purchase-request.repository.ts:43-72`, `:246-327`), the day a wait is reminded on
   (`purchase-request-sweeps.ts:50-64`) and the trail's DTO (`administration.mappers.ts:332-343, :402-408`) are written
   in the PR feature or for it alone, and so is the signed copy in the RFQ's (`rfq-files.ts:418-560`). The order needs
   each. P4.1 lifts them to the module's `shared/`, with no change of behavior and before any order exists. *Rejected:*
   a second copy; a move inside the slice that also uses it, whose review could not tell the two apart.
8. **Senior management has a page of its own for waiting decisions,** built after the design (`27e2cc50`). A type
   registers a desk (`apps/api/src/platform/approvals/decision-desk.ts:14-43`), the page lists what waits on the
   company's own rung or on the reader, and a decision taken there is the document's own act. Orders join it (§11.4):
   one desk for all ten bands, since the page asks for a desk by its document's name, and one new kind of row, whose
   amount is sent only to a reader who may open the order (OD-73 A). The page's two-way tests, purchase request or else
   leave (`decision-view.ts:17`, `:36`, `:47`), become a choice by kind. *Rejected:* ten desks with ten names; leaving
   orders off the one page the general manager reads.
9. **One award may feed several orders,** so the quantity offered on a quotation's line is a bound over all of them
   (P4Q-8). Two submissions that each read the other as a draft would both pass. Each submission therefore touches its
   RFQ's version (`rfq.repository.ts:121-135` is the precedent) before it sums what the live orders hold of each
   quotation line (§7.5), in the same transaction: the second to commit conflicts, is retried and sees the first.
   *Rejected:* a counter on the quotation, which is frozen at the award; a check outside the transaction.
10. **One write per PR, not per source.** Design §5.1.3 claims a source at a time. Two lines of one order may cite the
    same PR line, for two stores (item 12's split), and MongoDB refuses two array filters that meet on one element,
    while each part tested alone would pass a sum that is over. Quantities are summed per PR line, and each PR is
    claimed in one write, in the order of its id, with the whole test in the filter; a second write stores its
    `orderStatus` (§7.5). *Rejected:* a write per source, more conflicts for no gain.

**B. Changes to the plan of record**

11. **A PR's remainder cancel is one conditional write (C), not a transaction.** Design §5.4 makes it a possible close,
    which P5 brings. In P4 it writes one document. *Rejected:* the transaction now, which would guard a single write; P5
    changes the act anyway, to add the close.
12. **A line is split by its store.** Design §2.5's line names one `deliveryWarehouseId`; an RFQ line may gather the
    need of several branches (OD-22 A). An order may therefore have several lines for one quotation line, each with its
    own store and sources. The bound of item 9 counts them together. *Rejected:* an order per store: several numbers,
    papers and approvals for one supplier, each judged on a smaller total. One store per line and a transfer afterwards:
    transfers are P7's.
13. **One of the design's indexes waits for its reader, and two rare checks scan.** `ix_delivery_receipt` serves the
    keeper's list, P5's. The checks before a warehouse retires and before an item's unit changes scan, as the PR's does
    (`purchase-request.repository.ts`, `namesItem`): each has one rare caller. *Rejected:* an index every order's write
    pays for and nothing reads, as P3's plan refused one (its §1.4 item 16).
14. **The register's export has its own route,** `GET /purchase-orders/export`, not the module's reports router
    (`administration-module-design-integration.md:2496`), which is P5's. It streams, since a register has no bound
    (§8.5). *Rejected:* that router brought forward for one export, as P3's plan refused it (its §1.4 item 10).
15. **The order's topic refreshes the RFQs too,** and the page of senior management. Design §9.4's row names orders and
    requests (`administration-module-design-integration.md:373`), and was written before the RFQ had a screen that shows
    its orders. *Rejected:* a card of orders on the RFQ's record that stays stale until the page is opened again.
16. **A PR gets no audit row from an order's claim.** Design §10.7 says so for counters, and §10.1 keeps a second row
    for a change of status. The order's own row names each PR, its number and its quantity, so that the trail of either
    can be followed (§10.2). *Rejected:* a row per PR, up to a hundred per submission, for a counter.
17. **The order's file authorizer reads its status,** as the PR's and the RFQ's do, with the gaps P3's plan accepts (its
    §1.4 item 15). *Rejected:* keys alone, for the reason given there.

**C. Pins that moved, with no effect on the plan.** §12.3 gives today's counts: 181 navigation rows, seven module
events, nine templates, nine topics, three file authorizers, two scheduled tasks. A recurring task is armed from the
manifest by the worker (BullMQ 6), so a sweep needs its manifest entry alone. The next free ADR is 046, and P4 needs
none: ADR-041 already speaks of a type per band (its item 13).

### 1.5 Corrections to the frozen text

P4 settles twenty-one contradictions or slips in the design and in P3's plan, C1 to C21. Two of them change what the
owner may do, and §2 says so where it asks: C8 (no channel is stored) and C11 (an award may be ordered again). The
design files are not edited: design §22's entry for this re-detail lists each with P4's reading of it.

## 2. Questions for the owner

Nine business questions arose. The owner's instruction of 2026-12-23 («اعمل مقترحاتك وكمل») was given on P3's report,
before they were written, so each below is a **working default**: P4 builds the recommendation, the owner is told of all
nine, and design §16.12 logs an answer only when they give one. The first is put to them at the close, before the roles
are given in production.

| # | Question, and why it arises | P4 builds: the recommendation | Rejected |
|---|---|---|---|
| P4Q-1 | Do real orders start when P4 ships? PRQ-3 and P3Q-5 say that the roles go to production with P4. No question told the owner that an order cannot be **received** in ECMS before P5: it stays `issued`, and its request `approved` | (a) Yes. The orders stay open, and P5 receives them. Goods that arrive before P5 are recorded as receipts there, and are left out of the opening count. **The limit:** they can be left out only while they are kept apart and unused. For goods already mixed with older stock, or used, P5 brings a way to settle the order without adding them twice (§1.3). Until then, what has arrived is not cancelled (§15 step 9) | (b) Wait for P5: the chain asked for stays on paper another phase. (c) Close by hand as "received outside the system": a second way to receive, with no stock behind it |
| P4Q-2 | May an order be written straight from an approved request, without an RFQ? OD-27 speaks of the PR, not of the RFQ | (a) No. A single supplier means an RFQ with one invitation, and the award's written reason for fewer quotations than the policy asks (P3Q-1) | (b) Yes, with typed prices and a reason: it goes round the three quotations, and leaves pair B3 nobody to check. (c) Yes, under an amount: a limit nobody has named. `rfqId` may be null in the model, so either can come later |
| P4Q-3 | How many value bands at the start, and who approves each? OD-18 A was adopted without amounts | (a) One band for any amount, as the policy has today, with one approval at the company's level. Bands are added on the policy page, with no code; the orders of a new band are refused until its chain is set on `/system/approvals` (§6.4) | (b) Two or three now: nobody has named the amounts. **The limit of (a) and (b) alike:** every band uses one key, and the ready-made role at "Whole company" may approve every band. To keep a band for the general manager, either a second key is added (OD-71 B), or the affairs manager is given roles made by hand in place of the ready-made one: its other keys over the whole company, and the order's `.approve` alone at the department's level |
| P4Q-4 | An award may take part of a quotation. What does the order say of that paper's tax and of its discount or delivery charge? | (a) The buyer types them for this order. They come filled in when the order takes the whole quotation. A charge or a discount needs a note. The paper prints the net total, the charge, the tax and the final total; the band is judged on the net total. The approver sees the quotation's own figures, what the other orders of the same quotation already carry, and a mark when together they carry more than it said (§6.2) | (b) Shared out by value: figures the supplier never offered. (c) The net alone: the paper would not say what will be billed. (d) Refuse a sum above the quotation's: a delivery charge truly billed twice could not be written |
| P4Q-5 | A supplier's offer may expire between the award and the order (P3-R8) | (a) Allowed with a written note that the supplier still holds the price. The approvers see the note and the last valid day. It is judged at the submission alone | (b) Refused, and a new RFQ: weeks lost for a price that a phone call confirms. (c) Allowed in silence: nobody would know |
| P4Q-6 | Whose signatures does the printed order carry? OD-59 (i) keeps wet signatures to receipt, issue, dispatch and the count result, so by the adopted words an order prints its approvals alone | (a) «مسؤول المشتريات» and «مدير المشتريات», as on the request for quotation; a block for the supplier's name, signature, stamp and date; and each approval as a printed line with its name and date | (b) The affairs manager's too, as on the award sheet: their approval is already printed. (c) The printed lines alone, as adopted: the supplier is asked to sign a paper the company did not |
| P4Q-7 | Who is told, beside the approvers and the buyer? | (a) Whoever may write orders, when an RFQ is awarded; whoever may issue them, when one is approved; and the request's owner, when what they asked for is in an issued order, when that order is cancelled, or when the rest of their request is | (b) The approvers and the buyer alone: each of those would have to look for it |
| P4Q-8 | May one award be ordered in more than one order, and again after an order is cancelled, or after one is rejected? Design §5.5 sends a cancelled or rejected order to a new RFQ or a direct order; P4 changes that (C11) | (a) Yes to each, up to the quantity offered on each line, whatever the number of orders. The approver of the next order sees the earlier ones of that award, and the reason one was rejected | (b) One order per award: a cancelled order would cost a new round of quotations for a price already chosen. (c) Again after a cancel, and not after a rejection: an order rejected for its delivery date would cost the same round |
| P4Q-9 | OD-18 asks for a check of split purchases, and no phase has it. An award ordered in two is one way to split: P3 counts its quotations on the whole award, and P4 picks a band for each order | (a) A report with the reports phase. Until then the approver sees the other orders of the same award with their totals, and from the second band on the policy page says that split purchases are not looked for: that is the moment to bring the check forward | (b) A check across awards on the approver's screen now: with one band, nothing can be split under a limit |

## 3. Delivery plan: pull requests

Fourteen code pull requests follow the docs pull request that carries this re-detail: two that prepare the ground (P4.0,
P4.1), eight API slices, four web slices (OD-81 A). An API slice comes before the screens that use it, and carries its
contracts and tests.

| Pull request | Content | Depends on | Size (lines of code) |
|---|---|---|---|
| **P4.0** the audit verb | `administrationPrint` and its two labels. Nothing writes it. Merged and deployed before its first writer (RK-29) | — | ~60 |
| **P4.1** shared code | The lifts of §1.4 item 7 and §13: approval rules, trail writes and DTO; the signed copy; the series counter; the CSV cells. No change of behavior | — | ~1,300, mostly moved |
| **P4.2** the bands | The approval number on a policy row, the ten types, `bandFor`; the key `administrationPurchaseOrder.approve` and its page, without which no chain of these types can be saved, given to the affairs manager at once, as design §6.5 asks of every approve key; the policy page shows each band's chains. API and web together, since each refuses the other's old form | — | ~350 |
| **P4.3** a request's progress | In the PR feature: the claim, the give-back and `orderStatus`; the PR's remainder cancel with its route; the words of `ordered` and of a cancelled quantity | — | ~600 |
| **P4.4** order drafts | Contracts, model, indexes, the whole transition table; the award's reader; create, edit, cancel a draft, list, detail; keys, page, bundles, topic; the item lock, the warehouse hold; the orders on an RFQ's and a PR's record | P4.1, P4.2 | ~1,400 |
| **P4.5a** decisions and ways out | Decide, return, the cancel after submission, each with its give-back; the trail; the awaiting list; pair B3; the events `.approved`, `.rejected`, `.cancelled`. No order can reach them yet: the tests write theirs | P4.3, P4.4 | ~850 |
| **P4.5b** submission | Submit, with its number, the RFQ's touch, the claims and the chain; the event `.submitted` | P4.2, P4.5a | ~650 |
| **P4.6** paper, issue, signed copy | The paper's DTO, the counter and its audit row; issue with its event; the file authorizer and the signed copy | P4.0, P4.5b | ~800 |
| **P4.7** remainder and export | An order's remainder cancel; the register's CSV | P4.5b | ~500 |
| **P4.W1** register and record | The register, the record with its trail, the RFQ's and the PR's cards of orders, the PR's "ordered" column and `orderStatus` filter, the queue's hint, the award dialog's note, a draft's cancel, the navigation row and the tile | P4.5b | ~1,300 |
| **P4.W2** the editor | The draft from an award, the warehouse picker, the split, the tax and charges; the submission and what refuses it | P4.W1 | ~1,400 |
| **P4.W3** decisions and cancels | Decide, return, the awaiting page; the cancel after submission; the remainder cancel of an order and of a PR | P4.7, P4.W1 | ~1,200 |
| **P4.W4** paper and issue | The paper, its previews and copies; the issue dialog; the signed copy; the export button | P4.6, P4.7, P4.W1 | ~1,000 |
| **P4.8** notices and desk | The templates and their audiences, the reminder task, the route a notice opens; senior management's desk, its row and its figure | P4.6, P4.W1 | ~700 |

- **The ways out come before the way in.** A submission claims quantities, and only a rejection, a return or a cancel
  gives them back. Merged first, it would leave an order that could never end, and requests that could be neither
  ordered nor cancelled. P4.5a therefore merges before P4.5b: until the submission is there no order leaves its draft,
  so what P4.5a adds is reached by its tests alone, on orders their fixture writes; P4.5b then runs the same cases
  through the route. The screens need no such order: no real order is written before all of P4 is deployed (§15), and
  until a band has a chain its orders are refused, so an order submitted on staging between P4.W2 and P4.W3 is ended
  through the API.
- **The sizes are the code's alone.** P3's slices came to three to five times their planned lines once tests and
  documents were counted (design §22's P3 closing entry). Every slice but P4.0 and P4.2 will pass CONTRIBUTING's 500
  changed lines (`CONTRIBUTING.md:62`); each pull request states its size and names the files that hold it together
  (design §18.4).
- Every pull request states its CI minutes, its table of moved pins (§12.3) and its rollback note (§15), and adds its
  CHANGELOG bullet and its "built" entry to design §22.
- **What the file lists miss.** Every slice of P3 touched files its plan had not named. §13 is this plan's best reading,
  and each slice's "built" entry names the files it adds or leaves out.

**Which slices come together.** Design §18.4's couplings that P4 meets: a topic with its web invalidation row; a notice
with its template, the seed's coverage and its route; a navigation row with its counts; an error word with
`errors.spec.ts`; a paper with the print-window and Latin-figures censuses; an audit verb with its labels, one merge
before its writer.

## 4. API endpoints

All paths are under `/api/v1/administration`. Literal segments are declared before `/:id`.

### 4.1 Routes

| Method and path | Gate | Body or query | Slice |
|---|---|---|---|
| `GET /purchase-orders` | `administrationPurchaseOrder.view` | `status` (comma list), `supplierId`, `rfqId`, `purchaseRequestId`, `from`, `to` (Cairo days of the order's creation, both included), `search` (the start of the number, or any part of the supplier's name), `page`, `pageSize` (default 25); newest first | P4.4 |
| `GET /purchase-orders/award` | `.create` or `.edit` | `rfqId`, `purchaseOrderId?` (the draft being edited); what may be ordered of an award now (§7.8) | P4.4 |
| `GET /purchase-orders/awaiting-decision` | `.approve` | `page`, `pageSize` | P4.5a |
| `GET /purchase-orders/export` | `.export` | the register's filters; `text/csv` | P4.7 |
| `GET /purchase-orders/:id` | `.view` or `.approve` | — | P4.4 |
| `POST /purchase-orders` | `.create` | `{ rfqId, quotationId, expectedDeliveryAt?, deliveryTerms?, paymentTerms?, notes?, adjustment?, adjustmentNote?, tax, expiredOfferNote?, lines: [{ quotationLineId, deliveryWarehouseId?, notes?, sources: [{ purchaseRequestId, prLineId, qty }] }] }` | P4.4 |
| `PATCH /purchase-orders/:id` | `.edit` | `{ version, … }`, the same fields but `rfqId` and `quotationId`, each optional; a line may carry its `lineId` | P4.4 |
| `POST /purchase-orders/:id/submit` | `.create` | `{ version }` | P4.5b |
| `POST /purchase-orders/:id/decide` | `.approve` or `approval.override` | `{ version, decision, comment? }` | P4.5a |
| `POST /purchase-orders/:id/return` | the same | `{ version, reason }` | P4.5a |
| `POST /purchase-orders/:id/cancel` | `.close` | `{ version, reason? }` | P4.4 a draft; P4.5a the rest |
| `POST /purchase-orders/:id/cancel-remainder` | `.close` | `{ version, reason, lines: [{ lineId, qty }] }` | P4.7 |
| `POST /purchase-orders/:id/issue` | `.issue` | `{ version }` | P4.6 |
| `POST /purchase-orders/:id/print` | `.print` | `{}` | P4.6 |
| `POST`, `DELETE`, `GET /purchase-orders/:id/signed-copy` | `.issue` to write; `.view` or `.approve` to read | multipart with `version`; `?version=`; the bytes | P4.6 |
| `GET /purchase-requests`, `GET /purchase-requests/summary` (changed) | as built | gain the filter `orderStatus` (comma list) | P4.3 |
| `POST /purchase-requests/:id/cancel-remainder` | `administrationPurchaseRequest.cancel` | `{ version, reason, lines?: [{ lineId, qty }] }` | P4.3 |
| `GET`, `PATCH /procurement-policy` (changed) | as built, `administrationProcurementPolicy.manage` | a band carries `approvalBand`, and is answered with its `chains` (§6.4) | P4.2 |

- **What the client never sends:** a price, a supplier, an item, a unit, a line's quantity, a total, a currency, an
  approval type or a branch. A line's quantity is the sum of its sources; its price is the award's; the rest is the
  server's to read.
- Money on the wire is in pounds with at most two decimals, and is stored in piasters (§6.2).
- An edit is partial, as the PR's and the RFQ's are: a field left out is kept, `null` clears one that may be empty,
  `lines` replaces the whole list. A line sent with its `lineId` keeps it, so that a screen can merge two people's edits
  by line; an unknown one is refused.
- An order's RFQ and quotation never change. For another supplier the buyer writes another order.
- No route deletes an order. The one `DELETE` removes the signed copy's link.

### 4.2 What each write checks, in order

The order is P3's plan §4.2:

1. The route's key, then the body's schema (400).
2. The order, loaded through `scopeSelector(ctx, <the route's key>)`; a miss is 404. The key must then reach the order's
   branch (`keyReachesBranch`), else 403. **A decision and a return load as the PR's do**
   (`purchase-request.service.ts:964-980`): under `.approve`'s scope, then the override's, and never by
   `keyReachesBranch`. An approver on a `unit` or `department` rung holds the key below the branch, and would otherwise
   be refused on the order they are asked to decide.
3. The order's status: 422 `ADMINISTRATION_INVALID_TRANSITION`, `status` · the current one. A decision and a return
   answer it as the PR's do, 422 `ADMINISTRATION_APPROVAL_NOT_PENDING` with the same detail; a print is refused as §4.4
   says.
4. The version: 409 `STALE_DOCUMENT`.
5. On a decision and a return, the pairs (§7.6): 403 `ADMINISTRATION_SEPARATION_OF_DUTIES`. Then, on a rejection and a
   cancel, the reason where the act needs one: 422 `ADMINISTRATION_REASON_REQUIRED`.
6. The act's rules (§4.4), every failed one of a code reported at once.
7. `ensureCollection()` of the order's collection, and, before a transaction that also writes an RFQ or a PR, the
   `ready()` that `rfqs` and `purchase-requests` each export for theirs (as `quotations.ready`,
   `procurement/quotations/quotation.service.ts:46`); then the test hook, then the write. A write that matches nothing
   reads again what it judged and answers in the order of steps 3, 4 and 6.
8. After the commit, in this order: the audit rows, the signals, the notices (best effort), the event.
9. The answer: the order as `.view` or `.approve` reads it, or 204 when the caller holds neither within reach.

| Write | The order is | `version` is | Answers |
|---|---|---|---|
| edit, submit | `draft` | the order's | the order |
| decide, return | `pendingApproval` | the order's | the order |
| cancel | `draft`, `pendingApproval`, `approved`, `issued` | the order's | the order |
| cancel a remainder | `approved`, `issued` | the order's | the order |
| issue | `approved` | the order's | the order |
| print | §8.3's table; any other status is refused as §4.4 says, `status` · `notAvailable` | none | the paper |
| signed copy: file, withdraw | `issued`, `closed`; to withdraw, `issued` alone | the order's | the order |
| a PR's remainder cancel | the PR is `approved` | the PR's | the PR |

| Write | Class | Beyond the common order |
|---|---|---|
| **Create** (row 1) | — | The buyer's placement first, with the PR create's refusals (P2's plan §4.2, §4.4); the branch is that copy's: 403 unless `.create` reaches it, 400 `OUT_OF_REACH` when the top bar leaves it out (`rfq.service.ts:256-285`). The RFQ must be one the caller reads (`administrationRfq.view`), else 404; that is the only test of the two branches, for one department buys for all (P3Q-2). Then the lines (§4.4). `awardedByUserId`, the supplier's and the items' snapshots, the prices, the terms and the offer's last day come from the award (§7.8). Audit `create`. |
| **Edit** | V | `writeConditions` is the draft. The lines are judged as sent; snapshots are read again. Audit `update` with the changed fields, none if nothing changed. |
| **Submit** (row 2) | T | *Outside:* the draft is complete (§4.4); the policy, its band for the net total, that band's type; the order's Unit (§7.6); the chain, whose first rung somebody may decide, leaving out the creator, the submitter and the awarder; the year's counter (`seriesCounterOf`, §6.6). *Inside, in this order:* the number, at the first submission only; the order, filtered on `{ _id, status: 'draft', __v }`; the RFQ's touch, then the sum of the live orders on each quotation line (§7.8); each PR's claim, then its `orderStatus` (§7.5). Audit `statusChange` with the number, the band's type and the sources. Event `.submitted`. |
| **Decide** (rows 3, 4) | A; A + T to reject | Pairs A1, B1 and B3. The engine is asked once, before the transaction; `unitOfWork` may run its callback twice, so the entry, the stamps and the names are worked out before it. A settling approval stamps `approved`. A rejection needs its comment, and gives every claim back. Audit `approvalDecision`, with what was given back. Events `.approved`, `.rejected`. |
| **Return** (row 5) | A + T | Pair A1. The round is archived, the claims are given back, the pin and `approvalRequestType` are cleared; the number is kept. No event. |
| **Cancel** (rows 9 to 12) | V for a draft; T | A reason, but for a draft that never took a number. From a live status the claims are given back in the same transaction. Audit `cancel`. Event `.cancelled`, but none for a draft. |
| **Cancel a remainder** | T | Per line, `cancelledQty + q ≤ qty − receivedQty`, in the filter; §7.5's give-back. The total stays the one approved. Audit `cancel` with `scope: 'remainder'`. No event. |
| **Issue** (row 6) | C | Nothing is judged again but the status: a supplier or an item retired since does not stop it (design §5.6), nor does an offer that has expired. Stamps `issued`. Event `.issued`. |
| **Print** | — | One `$inc` of `printCount` with `lastPrintedAt`, its filter the statuses of §8.3; the version stays. Audit `administrationPrint`, then the signal. A preview writes nothing. |
| **The signed copy** | C | The RFQ's flow, lifted in P4.1 (`rfq-files.ts:418-560`). Audit `update`, field `signedCopy`. |
| **A PR's remainder cancel** | C | Loaded under `administrationPurchaseRequest.cancel`'s scope (404); then that key must cover the PR's Unit, its branch and its department copy (`keyCoversUnit`, as the PR's cancel asks), else 403. One document: the lines and `orderStatus` in one write under `__v` (§7.7). Audit `cancel` with `scope: 'remainder'`. |

### 4.3 Files

- **One purpose.** The signed copy is filed under `administration/purchaseOrder/<id>`, in P3's category
  `administration-signed-papers` (§8.1). An order has no other file: the supplier's offer is on the RFQ.
- **The authorizer** `purchaseOrder` (design §11.4): read, whoever the order's own read answers (`.view` or `.approve`);
  write, `.issue` reaching the order while it takes a signed copy.
- **The RFQ's authorizer** does not change (§1.4 item 6).

### 4.4 Refusals and available actions

No new error code is needed. `ADMINISTRATION_TRANSITION_BLOCKED` carries one detail per failed rule; its doc comment
gains these lists.

| Act | When | Status · code | `field` · `code` |
|---|---|---|---|
| create | the buyer's placement; the top bar | as the PR's and the RFQ's creates | `requester` · `noEmployee`, `unplaced`, `placementMismatch`, `exited`; `branchId` · `OUT_OF_REACH` |
| create | the RFQ is not awarded, or this quotation won no line of it | 422 `ADMINISTRATION_TRANSITION_BLOCKED` | `rfqId` · `notAwarded`; `quotationId` · `notSelected` |
| create, edit, submit | a line of another quotation, or one the award did not choose | 422 the same | `lines.<i>.quotationLineId` · `notSelected` |
| edit | a `lineId` the order does not have, or one sent twice | 422 the same | `lines.<i>.lineId` · `unknownLine`, `duplicateLine` |
| create, edit, submit | a source the RFQ's line does not have; one named twice on a line | 422 the same | `lines.<i>.sources.<j>` · `notSource`, `duplicateSource` |
| create, edit, submit | the PR can no longer be ordered from | 422 the same | `lines.<i>.sources.<j>` · `notSourceable` |
| create, edit, submit | more than the PR line's open quantity, summed over the order | 422 the same | `lines.<i>.sources.<j>.qty` · `qtyTooLarge`, `message` what is left |
| create, edit, submit | more than was offered, over this order and the live ones (§7.5) | 422 the same | `lines.<i>.qty` · `overOffered`, `message` what is left |
| create, edit, submit | an unknown warehouse; a retired warehouse, item or supplier | 404; 422 `ADMINISTRATION_REFERENCE_INACTIVE` | `lines.<i>.deliveryWarehouseId`, `lines.<i>.itemId`, `supplierId` · `inactive` |
| create, edit, submit | a charge or a discount without its note; a final total below zero, or an amount past `MONEY_MAX_AMOUNT` | 422 `…_TRANSITION_BLOCKED` | `adjustmentNote` · `required`; `finalTotal` · `negative`, `tooLarge` |
| submit | no line; a line without a warehouse; no delivery date, or one already past | 422 the same | `lines` · `noLines`; `lines.<i>.deliveryWarehouseId` · `missing`; `expectedDeliveryAt` · `missing`, `past` |
| submit | the offer's last day has passed, and nothing says that the price still holds | 422 the same | `expiredOfferNote` · `required` |
| submit, decide, return | the order's department copy left its branch | 422 the same | `departmentId` · `copyMoved` |
| submit | no chain for the band; a chain with nobody on it; a first rung only the barred could decide | 422 `ADMINISTRATION_APPROVAL_CHAIN_MISSING` | `approval` · `noChain`, `unstaffed`, `noEligibleApprover`, `message` the band's number |
| decide, return | the engine's refusals | as the PR's | — |
| decide | a pair | 403 `ADMINISTRATION_SEPARATION_OF_DUTIES` | `actor` · `A1`, `B1`, `B3` |
| return | the pair A1 | 403 the same | `actor` · `A1` |
| cancel, reject | no reason, where the act needs one | 422 `ADMINISTRATION_REASON_REQUIRED` | `reason` · `required`; a rejection's is `comment`. A return and both remainder cancels always need theirs, so their schema refuses a missing one (400) |
| cancel a remainder | a line the order does not have, or one sent twice; more than is left | 422 `…_TRANSITION_BLOCKED` | `lines.<i>.lineId` · `unknownLine`, `duplicateLine`; `lines.<i>.qty` · `qtyTooLarge` |
| cancel a remainder | it would leave the order with nothing | 422 the same | `lines` · `nothingLeft`: the act is the cancel |
| a PR's remainder cancel | nothing is ordered | 422 the same | `lines` · `nothingOrdered`: the act is the cancel |
| a PR's remainder cancel | the line is not the PR's, or is sent twice; more than its open quantity; nothing is open | 422 the same | as an order's, and `lines` · `nothingOpen` |
| a PR's remainder cancel | an RFQ in `RFQ_HOLDS_PR` cites a chosen line | 422 the same | `rfqs.<rfqId>` · `cited`, `message` its number |
| a PR's cancel (changed) | a line is ordered | 422 the same | `lines.<i>.orderedQty` · `ordered`, `message` the live orders' numbers |
| print | a paper the order does not have (§8.3) | 422 the same | `status` · `notAvailable` |
| signed copy: read, withdraw | there is none; to read, it was archived or deleted in Files since | 404 `NOT_FOUND` | — |
| warehouse: retire (changed) | an order that has not ended names it | 422 `ADMINISTRATION_DEACTIVATION_BLOCKED` | the hold `openDocument` |
| item: change its unit (changed) | an order that is not cancelled has a line that names it | 422 `ADMINISTRATION_ITEM_UNIT_LOCKED` | the lock `purchaseOrderLine` |

**A limit shared by several places** of one order, two lines split by store for instance, names every source or line
that shares it, and `message` is what is left to this order as a whole.

**Available actions.** Judged on the server, as the PR's and the RFQ's are. A reader who holds none of an act's keys
does not see it.

| Act | From | Key | Disabled reason |
|---|---|---|---|
| `edit` · `submit` | draft | `.edit` · `.create` | `outOfReach` |
| `decide` | pendingApproval | `.approve`, or the override | `outOfReach`, `separationOfDuties`, `notYourStep` |
| `return` | pendingApproval | the same | the same |
| `print` | §8.3's table | `.print` | `outOfReach` |
| `issue` | approved | `.issue` | `outOfReach` |
| `signedCopy` | issued, closed | `.issue` | `outOfReach` |
| `cancelRemainder` | approved, issued | `.close` | `outOfReach`, `nothingLeft` when one unit is all that is left |
| `cancel` | draft, pendingApproval, approved, issued | `.close` | `outOfReach` |
| PR `cancel` | as built, and only while nothing is ordered | as built | as built |
| PR `cancelRemainder` | approved, something ordered and something open | `administrationPurchaseRequest.cancel` | `outOfReach` |

A PR's record offers one cancel or the other, never both, and neither once all of it is ordered (design §5.4). **The
procurement officer cannot cancel the orders they write:** every act that ends an order is under `.close` (OD-28 A),
which their bundle lacks. It is not a pair, and a manager may cancel an order of their own. The officer edits their
draft or leaves it, and its screen says whom to ask.

## 5. Contracts

| File | Adds | Slice |
|---|---|---|
| `modules/administration-procurement.ts` | `ADMINISTRATION_PURCHASE_ORDER_STATUSES`, `…_RECEIPT_STATUSES`, the guard sets of §7.4; the acts and reasons; the problem lists of §4.4; the schemas of §4.1 and the DTOs of §6.7; `approvalBand` on a policy's band, `ADMINISTRATION_PURCHASE_ORDER_BAND_TYPES`, the ten types; `cancelRemainder` in `ADMINISTRATION_PURCHASE_REQUEST_ACTIONS`, its problems and its schema; `orderStatus` in the query of the purchase requests' register, and so in its summary's; `orderTotals`, the one sum the server judges by and the form shows, over `quotationTotals` (`:1576`) | P4.2 to P4.7 |
| `modules/administration.ts` | `'purchaseOrder'` in the document kinds and `purchaseOrder: 'PO'` in the prefixes (`:83-90`); `'purchaseOrderLine'` in the item locks (`:250`); `'B3'` in the pairs (`:276`); five events and their payloads; eleven templates (§11) | P4.3 to P4.8 |
| `events/catalog.ts` | the entity `purchaseOrder` («أمر شراء»); five entries, each `stable` with its emitter; every action word exists | P4.5a to P4.6 |
| `platform/audit.ts` | `administrationPrint`, last in the list | P4.0 |
| `modules/executive.ts` | the detail kind `purchaseOrder`, whose `finalTotal` and supplier's name are both null for a reader who may not open the order | P4.8 |
| `platform/company-figures.ts` | the figure `purchaseOrdersAwaiting`, a count by branch | P4.8 |
| `platform/notification-target.ts` | `administration/purchaseOrder` → `/administration/purchase-orders/<id>` | P4.8 |
| `errors/index.ts` | doc comments only | with their acts |

- Every schema is `.strict()` and built with the zod compatibility helpers.
- Bounds: 100 lines and 100 cited sources per order; notes 2,000 characters, a line's 500; terms 500; a reason, a
  comment, `adjustmentNote` and `expiredOfferNote` 1,000; a source's quantity 1 to 1,000,000.
- `ADMINISTRATION_PURCHASE_ORDER_BAND_TYPES` is as long as `ADMINISTRATION_POLICY_MAX_BANDS`, and a spec holds the two
  together. The list only grows: an order keeps its type for ever.

## 6. Data model

One collection joins `administrationModels`, behind `collectionReady`. Common fields, snapshot shapes and stamps are
design §2.1's.

### 6.1 `administration_purchase_orders`

| Field | Shape and rule |
|---|---|
| `number`, `businessDate` | null until the first submission; the number, and the Cairo date it was taken on. A return keeps both |
| `status`, `receiptStatus` | design §5.6's seven; `notReceived` throughout P4 |
| `branchId`, `branch` | the purchasing branch and its snapshot; the one scope field |
| `departmentId`, `departmentName` | the copy the order was written in, for its approval Unit alone. It grants nothing (design §7.6) |
| `rfqId`, `rfqNumber`, `quotationId`, `supplierQuoteRef`, `offerValidUntil` | the award it comes from. The two ids may be null in the model, never in P4 (P4Q-2) |
| `awardedByUserId` | the RFQ's awarder, copied for pair B3 |
| `supplierId`, `supplier` | the snapshot of the RFQ's paper: code, name, tax number, commercial register, address |
| `expectedDeliveryAt` | one Cairo date for the order |
| `deliveryTerms`, `paymentTerms`, `notes` | filled in from the quotation, then the buyer's |
| `currency`, `totalMinor` | `EGP`; the net total, the server's sum of the lines, frozen at the submission |
| `adjustmentMinor`, `adjustmentNote`, `taxMinor`, `finalTotalMinor` | the order's own, typed (P4Q-4); the last is the server's sum |
| `expiredOfferNote` | the buyer's word that the supplier still holds the price (P4Q-5) |
| `lines` | §6.3 |
| approval | `approvalRequestType`, `approvalWorkflowId`, `approvalChainShape` (`ApprovalStep[]`), `approvalSteps`, `approvalRounds`, in the PR's shapes, lifted in P4.1 |
| `signatories` | `{ role, title, name }[]`, taken at each submission (§8.4) |
| `signedCopy`, `printCount`, `lastPrintedAt` | the filed acknowledgment; the prints of record |
| stamps | `submittedAt` and `submittedBy`, as on a PR; `approved`, `rejected`, `returned`, `issued`, `cancelled` and `remainderCancelled`, each `At` and `ByUserId`; `returnReason`, `cancelReason`, `remainderCancelReason`. A rejection's reason is its entry's `comment`, as on a PR |

It stores no channel (§1.2), no requester, whose request the source names, and no figure of the band's limit: OD-32 A
allows no excess, so nothing would read it. The buyer is `createdBy`.

### 6.2 The money of an order

- `lineTotalMinor = scaleMinorUnits(unitPriceMinor, qty)`, `totalMinor` their sum, `finalTotalMinor = totalMinor +
  adjustmentMinor + taxMinor`. The first of the three that would pass `MONEY_MAX_AMOUNT` answers a refusal, never an
  exception, as `quotationTotals` does.
- **`totalMinor` is not a quotation's.** On a quotation it includes tax; on an order it does not (design §2.5). The API
  names them `total` on a quotation, and `netTotal` and `finalTotal` on an order, so that no screen shows one as the
  other.
- **The whole of a quotation** is taken by an order, or by several together, when their lines, cancelled parts taken
  off, come at its prices to its lines total, which is its total less its adjustment and its tax. The mark, the award's
  reading (§7.8) and the form's prefill (§9.4) use this one test, in `purchase-order-rules.ts`.
- **After a remainder cancel** the line totals, the net total and the final total stay as approved. The record says
  beside them what was cancelled, and what is still ordered comes to.
- **The charge and the tax stand outside the band,** so an order may carry an amount no limit judged. The approver sees
  the order's final total, and beside it the quotation's own adjustment and tax. **The mark** is the server's, worked
  out over every live order of the quotation, this one included, whether the reader may open each or not; it names no
  order and no figure. It is set on the tax when the sum is above the quotation's. It is set on the adjustment when the
  sum is above the quotation's and above zero, or when the live orders take the whole of a quotation that gives a
  discount and carry less of that discount than was offered. So two orders that each carry the whole delivery charge are
  marked, and a first part of a discount is not (P4-R3).

### 6.3 A line

`{ _id, quotationLineId, rfqLineId, sources: { purchaseRequestId, purchaseRequestNumber, prLineId, qty }[], itemId,
itemCode, itemName, unitId, unitName, stockTracked, qty, unitPriceMinor, lineTotalMinor, deliveryWarehouseId,
deliveryBranchId, deliveryWarehouse: { code, name }, receivedQty, cancelledQty, notes }`

- `sources` are kept in the order of OD-25: by the PR's `approvedAt`, then its id, then the line's. Every give-back
  reads that order backwards (§7.5).
- `deliveryWarehouseId` is null only on a draft. A line of a non-stock item names one too: it is where the goods or the
  service are delivered. Any active warehouse may be named, whatever its branch.
- `receivedQty` is 0 throughout P4.

### 6.4 A band's approval number

A row of the policy becomes `{ upToMinor, minimumQuotations, approvalBand }`.

- `approvalBand` is 1 to 10, once in the policy, and names the type `administration.purchaseOrder.band<N>`. It says
  nothing of the row's place: the page orders rows by their limit.
- A row saved before P4 has none and reads as its place, first row 1. The next save of the bands stores it. No
  migration.
- The `PATCH` carries each row's number, and `null` on a new row. The field is required, so the body of a page loaded
  before this slice, which has none, is a plain 400 and moves no band off its chain. A new row takes the lowest number
  that no row holds and that has no chain, active or not, so that a new band refuses its orders until somebody sets who
  decides them (OD-19 A). When every free number has a chain, it takes the lowest free one, and comes with that chain.
  Two rows with one number are a plain 400. A number that no stored row holds is read as `null`: a band that somebody
  removed meanwhile comes back as a new one, and never with its old chain.
- **On the page the numbers are the server's.** The form's comparison leaves them out, so a number alone is never a
  change to save, and a save whose answer was lost is still recognized. Once a save is known to be stored, from its
  answer or from a later read, each row takes the number its band is stored with, whatever has been typed in it since. A
  row taken out and typed again at the same limit before a save is that band, and sends its number.
- **So a band is saved first, and its chain is set right after,** on the number the page then shows. A chain set
  beforehand on a free number is passed over. Between one band and two, the orders refused meanwhile are the small ones,
  since the open band keeps its number and its chain.
- `bandFor(bands, totalMinor)`, lifted from `rfq-rules.ts:162`, answers the row for a net total, its limit included; the
  award reads its minimum, the order its type.
- **The policy's read answers each band's `chains`:** the active chains of its type, each with its department and
  branch, or none, and its rungs by level and label, from the platform's list of workflows. The page shows them beside
  the band. A submission takes the one that fits the order's Unit (§7.6), as it does for any type, so a band may have a
  chain and still refuse an order written in another department; the refusal says which band. A band whose only chain is
  switched off shows as having none, and one whose chains each serve a department or a branch says that the others'
  orders are refused. No approver is named. The platform keeps its own list of chains behind `approval.configure`, since
  a chain says who may decide what (`apps/api/src/platform/approvals/approval.routes.ts:19-21`); this read departs from
  that on purpose: its reader sets the amounts that choose the chain, and it answers the order's ten types alone, with
  no approver and no permission key. *Rejected:* a yes or no, which would hide that a chain is set for another
  department, and could not show an administrator that a band has the wrong one.
- **A chain set meanwhile** reaches the page by the platform's signal only for a holder of `approval.configure`; for any
  other reader it does when they come back to the tab, which reads the policy again.
- An order already submitted keeps the type and the chain it was submitted under, whatever becomes of the band.
- **From the second band on,** the page says that purchases split to stay under a limit are not looked for yet (P4Q-9).
- The API and the page ship in one pull request, since each refuses the other's old form. The band the policy answers is
  a type of its own, with `chains`; the RFQ's comparison goes on answering the limit and the minimum alone.

### 6.5 Indexes

| Collection | Index | Serves |
|---|---|---|
| `administration_purchase_orders` | `ux_number`, unique, partial on `{ number: { $type: 'string' } }` | the number; the counter's floor |
| | `ix_branch_status_created { branchId, status, createdAt: -1 }` | the register, the awaiting list, the sweep |
| | `ix_supplier_status { supplierId, status }` | the register by supplier |
| | `ix_pr { 'lines.sources.purchaseRequestId' }` | a PR's orders |
| | `ix_rfq { rfqId }`, partial on `$type: 'objectId'` | an RFQ's orders; the sums per quotation and per quotation line |

Every read ends within the platform's 30 seconds, and a searched text is escaped before it becomes a pattern, which a
repository-wide spec asks (`regex-literal-guard.spec.ts`). `ux_number` joins `NUMBER_UNIQUES` in
`administration-indexes.spec.ts`.

### 6.6 Numbering

`PO-{YYYY}-{seq:6}` from the counter row `purchaseOrder:{YYYY}`, through `shared/document-number.ts` as P4.1 leaves it,
with the one `seriesCounterOf`, taken as the submission's first write. A submission that fails gives its number back
with everything else, so the series has no gap; a returned order keeps its number and takes no second one.
`ensurePurchaseOrderNumberCounter` joins the seed. Twenty submissions at once wait for one another on the counter's row
while each writes up to a hundred PRs twice (P4-R4).

### 6.7 DTOs

- **Register row:** number, status, `receiptStatus`, supplier, RFQ number, `finalTotal`, expected delivery, branch,
  buyer, dates of creation and issue.
- **Record:** the row, the lines with their sources and PR numbers, the order's money (`netTotal`, `adjustment` with
  `adjustmentNote`, `tax`, `finalTotal`), the terms and notes, the award's facts (the quotation's lines total,
  adjustment, tax and total, its last day, the reasons the award recorded), the mark of §6.2 (`aboveQuotation: {
  adjustment, tax }`), the other orders of the same award, the trail with its rounds, the stamps, the signed copy with
  its scan state, the print stamp, `availableActions`. One DTO serves `.view` and `.approve`: whoever decides an order
  sees all of it. **The other orders** are those of the RFQ, whichever supplier each is for. They come with their
  number, supplier, status, net total, charge, tax and final total, and the reason of one that was rejected; a draft is
  left out, and so is an order the reader may not open.
- **Awaiting row:** number, supplier, final total, buyer, lines, how long it has waited.
- **What may be ordered** (§7.8), the **paper** (§8.3).
- **On other documents.** An RFQ's record and a PR's list the orders that cite them: number and status alone, never a
  price (OD-73 A), and only to whoever may open the order. An RFQ's comparison gains `sourceableQty` on each line: what
  is still to buy of its sources together, read without scope through `sourcesNow`, and null once the RFQ has ended. The
  award dialog reads it (P4.4).

### 6.8 Censuses

- **Scope guards** (`administration-scope-guards.spec.ts`): the order is a `branchDocument`. Its `departmentId` joins
  `REFERENCE_ONLY_DEPARTMENTS` (`:118-123`), and the kind's rule that a branch document stores no department
  (`:316-387`) is stated per document: the RFQ stores none, the order stores one that no selector reads. A test gives a
  `department`-scoped `.view` and shows what it reads: every order of the branch, since the order has no department for
  scope. Both procurement bundles are given at the company's level, and an approver on a lower rung opens orders by that
  rule.
- **The block over each branch document** (`administration-scope-guards.spec.ts:335-387`) holds the RFQ's own lists: its
  loads, the keys of its acts, three moves, three touches, and the link in its `-files.ts`. P4.4 turns them into a row
  per document; the order's row grows with each slice's acts, and names its files from P4.6. The order's `departmentId`
  is declared `{ type: Schema.Types.ObjectId, default: null }`, as that spec asks of a reference-only department
  (`:478-483`), and its create always sets it. `rfq-award-reader.ts` joins the files that import `quotations`
  (`:429-448`), and hands them `String(rfq._id)`.
- **Org-catalog merge:** the merge walks every schema's `departmentId` and moves the order's with the copy's, as it does
  the PR's.
- **Workforce reset and the name census:** no row. No P4 field stores an employee.

## 7. State machines, claims and derived reads

### 7.1 Where it is written

`purchase-order-lifecycle.ts` holds design §5.6's thirteen rows in the shape of `shared/lifecycle.ts`,
`purchase-order-rules.ts` the pure rules, `purchase-order-progress.ts` the arithmetic of claims.
`purchase-request-progress.ts`, new in the PR feature, is the only file that moves `orderedQty` once a request is
approved, and it builds the claim's and the give-back's filters and updates (§7.5); the raw writes stay in
`purchase-request.repository.ts`, as the PR's guard spec asks. A draft's own writes start both fields, and the
remainder's cancel stores `orderStatus` (§7.7). It asks `orderStatusOf`, which is in `purchase-request-lifecycle.ts`
since P2.

### 7.2 The order

| Row | Act | From → to | Key | Reason | Slice |
|---|---|---|---|---|---|
| 1 | create | — → draft | `.create` | — | P4.4 |
| 2 | submit | draft → pendingApproval | `.create` | — | P4.5b |
| 3 | decide, the settling rung | pendingApproval → approved | `.approve` | — | P4.5a |
| 4 | decide, reject | pendingApproval → rejected | `.approve` | yes | P4.5a |
| 5 | return | pendingApproval → draft | `.approve` | yes | P4.5a |
| 6 | issue | approved → issued | `.issue` | — | P4.6 |
| 7 | *system*, fully received | issued → closed | — | — | P5 |
| 8 | short-close | issued → closed | `.close` | yes | P5 |
| 9 | cancel | draft → cancelled | `.close` | once numbered | P4.4 |
| 10, 11 | cancel | pendingApproval, approved → cancelled | `.close` | yes | P4.5a |
| 12 | cancel, nothing ever received | issued → cancelled | `.close` | yes | P4.5a, reachable from P4.6 |
| 13 | *system*, a receipt keyed in error | closed → issued | — | — | P5 |

In-state: a draft's edit (`.edit`); a decision that does not settle; a remainder's cancel (`.close`). The table ships
whole in P4.4. Rows 7, 8 and 13 have no route, and `closed` no writer, before P5; a spec says so by name, so that P5
finds it failing.

### 7.3 What an order is judged on, and when

- **At the draft:** the lines a create or an edit sends are refused by §4.4's codes, on what is read at that moment. An
  edit that leaves `lines` out does not judge the stored lines again, and the record shows what has changed since. A
  draft holds no quantity, so passing here promises nothing.
- **At the submission, for good:** the open quantities, the offered quantity, the references still in use, the offer's
  last day, the band and its chain, the money. Each is stored, or is in the audit row, as it was judged.
- **At a decision:** the pairs and the rung. A price, a supplier or an offer that changed since does not move the order;
  the record shows it.
- **At the issue:** the status alone.
- **At a cancel, or a remainder's, of an issued order:** the system cannot tell before P5 whether the goods came, since
  only a receipt says so. The dialog asks the reader to confirm that nothing of what they cancel has arrived (§9.4), and
  the reason is required.

An order returned for amendment holds nothing. By its next submission another order may have taken the lines, and then
it is refused, with what is left, until it is edited or cancelled.

### 7.4 Guard sets

In contracts, each a `Record` over every status:

| Set | Members | Used by |
|---|---|---|
| `PO_CONTENT_EDITABLE` | draft | the edit; `writeConditions` |
| `PO_APPROVAL_PENDING` | pendingApproval | decide, return, the awaiting list, the sweep, the desk |
| `PO_CANCELLABLE` | draft, pendingApproval, approved, issued | the cancel |
| `PO_COUNTS_AS_ORDERED` | pendingApproval, approved, issued, closed | the live orders: the sums per quotation and per quotation line; a PR's `ordered` refusal; the queue's hint; the check of §12.2 |
| `PO_REMAINDER_CANCELLABLE` | approved, issued | the remainder's cancel |
| `PO_PRINTS_RECORD` | approved, issued, closed, cancelled | the counted print; a cancelled order only if it had been approved |
| `PO_TAKES_SIGNED_COPY` | issued, closed | the signed copy and its authorizer |
| `PO_SIGNED_COPY_WITHDRAWABLE` | issued | the withdrawal (OD-59 (iii)) |
| `PO_HOLDS_WAREHOUSE` | draft, pendingApproval, approved, issued | a warehouse's retirement |
| `PO_LOCKS_ITEM_UNIT` | every status but cancelled | an item's unit, whose quantities the order keeps (as the RFQ's lock) |

`RFQ_CITES_LINES` (draft, issued, evaluating, awarded) and `RFQ_HOLDS_PR` (the same without awarded, P3Q-4) do not
change, nor does `PR_SOURCEABLE` (approved). So what is left of a line under an awarded RFQ may still be cancelled, and
the order written from that award is then refused for it. `PO_CLAIM_OPEN`, `PO_RECEIVABLE` and `PO_INVOICEABLE` come
with their first readers.

### 7.5 Claims and give-backs

**The invariant.** For each PR line, `orderedQty` is the sum, over the orders in `PO_COUNTS_AS_ORDERED`, of what each of
their sources still holds, its cancelled part taken off. The integration tests assert it after every case (§12.2). It
stays true in P5 if a short-close gives back what was not received.

**What is ordered of a quotation line** is the sum of `qty − cancelledQty` over the lines that name it on the orders in
`PO_COUNTS_AS_ORDERED`, so a cancelled remainder may be ordered again from the same award (P4Q-8). What may still be
ordered of it is the smaller of two figures: the offered quantity less that sum, and its sources' open quantities
together. The submission reads the sum after it has written its own order, so the sum already holds this order, and the
test is that it is not above the offer.

- **A claim** is one update per PR, the PRs in ascending id. Its filter holds the PR's `_id`, `PR_SOURCEABLE`, and for
  each claimed line, in one top-level `$expr` that finds the line by id, `orderedQty + q ≤ qty − cancelledQty`;
  `$elemMatch` cannot compare two fields of one element. It raises each line's `orderedQty` through an array filter by
  line id, and `__v` once. The transaction's second write of the PR stores `orderStatus`, worked out by `orderStatusOf`
  from the lines the first one returned (design §5.12).
- **A miss throws.** A repository that answered null inside `unitOfWork` would commit the number, the order and the
  claims before it. The act throws, everything is undone, and a read outside the transaction says which source failed
  and what is left of it.
- **A give-back** asks only that the PR exists and that each line's `orderedQty` is at least what is given back,
  whatever the PR's status: it returns what this order holds, and a miss means the invariant is broken, so it throws.
- **What a source holds.** With the sources in their stored order, `alloc_i(C) = min(qty_i, max(0, C − Σ_{j>i} qty_j))`
  is the part of a line's `cancelledQty` that falls on source *i*, the newest source first (OD-25). A source holds
  `qty_i − alloc_i(C)`, which a cancel, a return or a rejection gives back. A remainder cancel of *c* gives back
  `alloc_i(C + c) − alloc_i(C)`.
- **The default split of a draft** fills the sources oldest first, until what is left of the offer is reached. Each
  source is filled up to the smaller of two figures: its open quantity, and what the RFQ cites of it less what the live
  orders of that award already hold of it, never below zero. The form's quantity of a line is the sum of this split;
  what may still be ordered is shown beside it, as the ceiling. The buyer may change the split (§1.2), and may take a
  source above what the RFQ cited, up to its open quantity.

Two orders that end the last two claims on one PR write the same PR, so one conflicts and is retried. That is what P5's
close will stand on (design §5.4).

### 7.6 The approval

- **The type** is the band's of the net total, picked at each submission and stored. A policy changed while an order
  waits moves nothing; a returned order takes the band of its new total and of that day's policy, and until then no
  screen names a band for it.
- **The Unit** is the order's: its branch, the copy it was written in, and the company department that copy is linked to
  today (`approvalUnitOf`, whose `copyMoved` refusal loses its PR typing in P4.5a).
- **Who may not decide.** The creator, the submitter (A1) and the awarder (B3); on a decision, also whoever decided
  another rung of the round (B1). B3 does not bind a return: the pair is about approving one's own choice, and a return
  approves nothing (design §6.6 checks it when a rung is decided). One function, told the act, gives the barred: A1, B1
  and B3 for a decision, A1 for a return, A1 and B3 for the stuck notice. The submission's check of the first rung, the
  reminder's audience, the stuck notice, the desk and the available actions all read it; otherwise an order could wait
  on a rung only its awarder stands on.
- **Whoever only edited a draft** may approve it: A1, as adopted, names the creator and the submitter.
- **The smallest office that can buy** is two people: one who awards, writes and submits, and an approver who did none
  of these. Each further rung needs another person.

### 7.7 What a purchase request learns

- **The remainder's cancel** (design §5.4, in-state): on an approved PR with something ordered, each chosen line's open
  quantity, all of it by default, moves to `cancelledQty`. OD-28.3 binds it: a chosen line that an RFQ in `RFQ_HOLDS_PR`
  cites refuses it. `orderStatus` is worked out again in the same write, and the PR stays `approved` (§1.4 item 1).
- **`cancelledQty` has two sources from now on,** an approver's cut and this act. The label and the comments that say
  "cut" say "cut or cancelled"; `remainderCancelledAt`, `remainderCancelledByUserId` and `remainderCancelReason`, new on
  the PR and answered by its detail, tell the last remainder cancel, and the audit row each one.
- **The cancel, once something is ordered,** is refused as before, and now names the orders. A cancel that loses to a
  claim misses on its version; its second read must answer `ordered`, not "someone changed it".
- **After every order of a PR ends without buying,** `orderedQty` is 0 again, `orderStatus` is `notOrdered`, and the
  plain cancel applies.
- **The queue** (P3's plan §7.7) subtracts what is ordered already. Its hint says, beside an awarded RFQ, the number of
  the live order that holds the line, or that a draft order already names it (design §4.2.3), or that the award is not
  ordered yet. A reader who may not open that order is told that an order holds the line, without its number: each RFQ
  on the line carries `order: { state, number }`, null while its award chose no offer for the line. Its `state` is
  `ordered`, `drafted` or `notOrdered`, the first of them that is true, and its `number`, which may be null, is that of
  the newest live order of that award that holds the line.

### 7.8 What the order reads of an award

`rfqs` exports to the order feature the two functions below, `signalRfq` (§10.1), the `ready()` of §4.2 step 7, and the
function that registers its answer to "which orders cite this RFQ?". The order feature uses nothing else of it:

- **`awardOf(rfqId, reader)`** answers an awarded RFQ: its number, branch, awarder, `shortfallReason`, and lines with
  their sources and their snapshot of the item and unit; per winning quotation the supplier, the reference, terms,
  notes, last valid day, adjustment, tax and total; per won line the quotation line, the offered quantity, the unit
  price and the award's `justification`. A null reader reads without scope what an order already cites.
- **`touchAwarded(rfqId, session)`** raises the RFQ's version while it is `awarded`, and throws on a miss. It makes two
  submissions of one award meet on one row (§1.4 item 9). It asks no scope, since the order already cites the RFQ: it
  calls the repository's `touch`, whose scope may from now on be `undefined`, the system's own.

`purchase-requests` exports to it: `sourceableLines`, which from P4.4 also answers a PR's `approvedAt`, branch and
requester; the claim, the give-back, `ready()` and `signalPurchaseRequest` (P4.3); and the function that registers its
answer to "which orders cite this PR?" (P4.4). The order feature always passes `sourceableLines` a null reader: the
award already cites the sources, so a PR outside the buyer's reach is read, not refused.

`GET /purchase-orders/award` joins the first with the PRs' open quantities and the live orders': per supplier, each won
line with what was offered, what is ordered, what may still be ordered, and its sources with their open quantities and
the default split. With `purchaseOrderId` the draft is loaded under `.edit`, its RFQ must be `rfqId`, else 404, and the
award is read with a null reader, since the order already cites it. Without it the caller needs `.create`, and the RFQ
must be one they read, as at the create (§4.2). An RFQ line whose need was ordered elsewhere since shows as nothing
left. It also says whether the offer has expired and whether taking all of it would take the whole quotation, in which
case the tax and the adjustment come filled in (P4Q-4).

**An award of a line that is already ordered.** The award judges the PR's status and not its quantity
(`rfq-rules.ts:213`), and from P4 another order may have taken the whole of it. The award's screen says beside such a
line that nothing of it is left to buy; the award stays allowed, and the submission binds.

## 8. Files, papers, signatories and the export

### 8.1 The category

The supplier's signed copy goes into the category P3 created, `administration-signed-papers` (PDF, JPEG, PNG and WebP,
10 MB, no retention; `procurement/rfqs/rfq-files.ts:97-123`). `ensureSignedPapersCategory` moves to
`shared/signed-papers.ts` in P4.1, and both features ensure it before their first upload. *Rejected:* a category per
document, since the types, the size and the rule of keeping everything are the same (OD-76 A, OD-77 A).

### 8.2 The supplier's signed copy

- **What it is.** The paper that came back from the supplier, signed and stamped: the acknowledgment of OD-31 A. One
  slot, `signedCopy`; a second upload replaces it, and Files keeps the earlier one (design §1.6).
- **Who and when.** `.issue`, on an issued order (`PO_TAKES_SIGNED_COPY`). It is optional: nothing waits for it, and an
  order with none says so on its record.
- **Withdrawal** is for a wrong file, on an issued order alone; it is refused once the order is closed (OD-59 (iii)),
  which P5 makes reachable.
- **The flow is the award sheet's** (`rfq-files.ts:418-560`), lifted in P4.1 to `shared/signed-papers.ts`: the upload
  judged before it is stored, one conditional write that links it, the old link released after the commit. What stays in
  each feature is its entity reference, its guard sets and its literal `moduleId`/`entityType` pair, which the realtime
  spec's scan reads from the source.
- **On a cancelled order** the copy stays readable, and can be neither replaced nor withdrawn.

### 8.3 The paper «أمر شراء»

One paper, A4 upright, composed in the browser from `POST /purchase-orders/:id/print` and printed through the one print
door. It is the module's first paper of record.

| The order is | What prints | Counted | Mark |
|---|---|---|---|
| draft, with a number after a return or without one | a preview | no | «مسودة» |
| pendingApproval | a preview | no | «غير معتمد» |
| approved, issued, closed | the paper | yes | the first print «أصل», then «نسخة رقم n» |
| cancelled after it was approved | the paper, as the notice to the supplier | yes | «ملغى», with its copy's words |
| rejected; cancelled before it was approved | nothing: 422 · `notAvailable` | — | — |

| | On the paper |
|---|---|
| Head | EGYCASH's letterhead (`lib/administration-letterhead.ts`), «أمر شراء», the number, the business date, the RFQ's number and the supplier's own reference |
| Supplier | its name, commercial register, tax number and address, as the order kept them |
| Lines | serial, item code and name, unit, quantity, unit price, line total, and the store: its name, its code, its branch |
| Money | the net total; the charge or the discount with its note, when there is one; the tax; the final total, in figures. All in EGP |
| Terms | the delivery date, the delivery terms, the payment terms, the notes |
| Approvals | a printed line per decided rung: its name, who decided it, the date (OD-59 (i)) |
| Signatures | §8.4's two, and the supplier's block: name, signature, stamp, date |
| Foot | the order's number, the copy's words, and the page number out of the number of pages |

- **After a remainder cancel** the paper prints what was approved, and under each cut line what was cancelled and what
  stays ordered. The totals stay as approved, with the value of what is cancelled beside them, so the supplier reads
  what is still wanted of them. The reader is asked to send that copy. An order cancelled whole after that prints
  nothing of the part.
- **The copy's number is the counter's answer:** `printCount` goes up by one `$inc` whose filter holds
  `PO_PRINTS_RECORD` (for a cancelled order, `approvedAt` set as well), and the number printed is the one that write
  returned, so two prints at once are never both «أصل». The version does not move, since a print changes nothing that
  another act judges (design §2.1, §11.6.6). **The whole paper, its mark included, is composed from the order that write
  returned:** nothing read before it is printed, so a cancel that landed first prints «ملغى», and one that lands after
  finds a paper already counted. Gold's `recordPrint` is the precedent for the `$inc` and its answer
  (`apps/api/src/modules/gold/delivery/delivery-receipt.repository.ts:9-22`), and ATM's counter for the status in the
  filter. *Rejected:* a versioned write, which would refuse the act of whoever has the record open; design §11.6.6's
  409, since a cancelled order has a paper of its own to print (C12).
- **The tab opens inside the click,** before the request is sent, as the ATM receipt's does
  (`apps/web/src/modules/atm/components/settlements/PrintReceiptDialog.tsx`); a browser that blocks it is said so, and
  nothing is counted. A request that fails closes the tab. From the second print on, a dialog says first how many times
  it was printed and when last; the paper says nothing of it.
- **Nothing is read at the print** but the order: the paper is its stored snapshot plus its decisions. A draft's preview
  shows the signatories in force, a returned one's too: its next submission stores them again (§8.4).
- **The words are formal Arabic,** the figures Latin. The composer `lib/purchase-order-print.ts` takes the shared parts
  of `lib/rfq-print.ts` (table, terms, signature blocks), which move beside the letterhead in P4.W4, and imports the
  print door itself, so it joins `print-window.spec.ts` and both lists of `browser-files-latin.spec.ts`.
- **No form code** (OD-68: the owner gave none), no QR, no server PDF (design §11.6.7).

### 8.4 Who signs

- `procurementOfficer` («مسؤول المشتريات») and `procurementManager` («مدير المشتريات»), then the supplier (P4Q-6). They
  come from the policy page's signatories through `signatoriesInForce` (`shared/signatories.ts`), so no setting is
  added.
- **Stored at each submission,** as the RFQ stores its own at the issue: a name typed on the policy page later does not
  change an order already submitted. An order submitted again after a return stores them again.
- A blank name prints a blank line to sign over (P3Q-3).
- The words on the policy page that say what each role signs name the order too, and so does the comment of
  `ADMINISTRATION_SIGNATORY_ROLES` (`modules/administration.ts:282-286`).

### 8.5 The export

- `GET /purchase-orders/export`, under `.export` and **its own scope**: whoever may export one branch gets that branch,
  whatever their `.view` reaches. It takes the register's filters and the top bar's branch.
- **One row per order line,** in the reader's language, as the RFQ's export is (P3's plan §8.4): number, status,
  business date, branch, buyer, supplier's code and name, RFQ number, supplier's reference, line number, item code and
  name, unit, quantity, cancelled quantity, unit price, line total, store, delivery date, PR numbers. Then the order's
  own amounts: net total, adjustment, tax, final total.
- **The order's own amounts are written on its first row alone,** and their headings say «على أول سطر من الأمر» / "on
  the order's first row", so that a column summed in Excel counts each order once. *Rejected:* repeating them on every
  row, which a sum would multiply; two files.
- It streams through `streamRows` (`apps/api/src/shared/utils/stream-rows.ts`) with no cap on rows. A `HEAD` request
  writes nothing and records nothing.
- **A cell** passes `guardCsvFormula` then `csvEscape`, through the helpers of `rfq-export.ts` (`:138`, `:149`), which
  move to `shared/csv-cells.ts` in P4.1.
- One audit row, `export`, once per download, with the filters and the number of rows, whole or broken off.
- The web calls `downloadExport`, so the file follows the branch switcher and a refusal is worded.

## 9. Pages, permission keys, navigation, role bundles

### 9.1 Permission keys and pages

One resource, `administrationPurchaseOrder`, «أوامر الشراء» / "Purchase orders", on one page,
`administration.purchase-orders`, sort 65, between the RFQs (60) and the policy (70).

| Key | English label · Arabic label | Slice |
|---|---|---|
| `.view` | View purchase orders · «عرض أوامر الشراء» | P4.4 |
| `.create` | Create and submit purchase orders · «إنشاء أوامر الشراء وتقديمها» | P4.4 |
| `.edit` | Edit draft purchase orders · «تعديل مسودات أوامر الشراء» | P4.4 |
| `.close` | Close, short-close and cancel purchase orders · «إغلاق أوامر الشراء كليًا أو جزئيًا وإلغاؤها» | P4.4 |
| `.approve` | Approve purchase orders · «اعتماد أوامر الشراء» | P4.2, with the page, so that a chain can name it; opens an order from P4.4; decides from P4.5a |
| `.print` | Print purchase orders · «طباعة أوامر الشراء» | P4.6 |
| `.issue` | Issue purchase orders to suppliers · «إصدار أوامر الشراء للموردين» | P4.6 |
| `.export` | Export purchase orders · «تصدير أوامر الشراء» | P4.7 |

- These are design §6.2's names, with `.export` added by OD-60 A. The labels say "short-close" because the key covers
  it, though no order can be short-closed before P5.
- The PR's remainder cancel is under `administrationPurchaseRequest.cancel`, whose label becomes "Cancel purchase
  requests, or what is left of them" / «إلغاء طلبات الشراء أو المتبقي منها» (P4.3).
- `administrationProcurementPolicy.manage` covers a band's approval number.

### 9.2 Web routes and navigation

| Route | Page | Guard | Slice |
|---|---|---|---|
| `purchase-orders` | `PurchaseOrdersPage` | `.view` | P4.W1 |
| `purchase-orders/awaiting-decision` | `AwaitingDecisionPage`, told which document | `.approve` | P4.W3 |
| `purchase-orders/new?rfqId=…&quotationId=…` | `PurchaseOrderEditorPage` | `.view`, then `.create` | P4.W2 |
| `purchase-orders/:id` | `PurchaseOrderDetailPage` | `.view` or `.approve` | P4.W1 |
| `purchase-orders/:id/edit` | `PurchaseOrderEditorPage` | `.view`, then `.edit` | P4.W2 |

- Literal segments come before `:id`. `new` with an `rfqId` alone shows the award's winning suppliers, a button each;
  with neither, it says that an order starts from an awarded RFQ, and links to the RFQs filtered on "awarded".
- **The navigation row** `administration.purchase-orders` comes after the RFQs' and before the policy's, which stays
  last. Its icon `cart` is new: `CartIcon` in `apps/web/src/shared/ui/icons.tsx` and its entry in
  `platform/navigation/app-icon.tsx`.
- **The home page** gains the register's tile, and beside the PR's two counts the orders awaiting the reader's decision
  (P4.W3).

### 9.3 Role bundles

The seven ready-made roles exist since Phase 1. P4 adds keys to four:

| Bundle | Gains | Slice |
|---|---|---|
| Procurement officer | `.view .create .edit`; `.print .issue` | P4.4; P4.6 |
| Procurement manager | `.view .create .edit .close`; `.print .issue` | P4.4; P4.6 |
| Administrative affairs manager | `.approve`; `.view` | P4.2; P4.4 |
| Auditor | `.view`; `.export` | P4.4; P4.7 |
| Storekeeper, department requester, master-data administrator | none | — |

- **The procurement manager never holds `.approve`.** It is design §6.5's split: whoever buys does not approve what was
  bought. The affairs manager holds the approve key of every document of the module.
- They are given at "Whole company" scope (P3Q-2, §15).
- **A present holder gains the keys at the deploy** (`ensureManagedRole`), as with every phase. Who holds them in
  production is still to be answered by the owner (P3's closing entry); §15 lists the check before the first release
  whose keys open something, P4.4's. P4.2 gives `.approve` to the affairs manager's role, which holds every approve key
  as it ships (design §6.5), and nothing asks for it before P4.4.

### 9.4 Page notes

Every page follows the pages P2 and P3 built, through the ui-consistency checklist of its slice.

**Register** (P4.W1), after `RfqsPage`.

- Columns: number («مسودة» for a draft, as the RFQs' register says), status, supplier, RFQ, final total, delivery date,
  buyer, created. Filters: status, supplier, dates of creation, search; `rfqId` and `purchaseRequestId` arrive in the
  link and show as a chip that can be taken off.
- The branch shows only when the reader sees more than one. The export button comes with P4.W4.

**Record** (P4.W1, then each act's slice), after `RfqDetailPage`, with the PR's `ApprovalChainPanel` and
`EarlierRounds`.

- *Head:* number, status, the acts the API allows, in the order of §4.4's table.
- *Facts:* the supplier, the RFQ, the buyer, the awarder, the delivery date, the terms. The totals in the order they add
  up: net, charge or discount, tax, final.
- *Lines:* item, quantity, price, total, store, and the sources with their PR numbers; an opened line shows what each
  source holds. A cancelled part says how much and what is left.
- *The award beside it:* what the quotation said of tax, adjustment and total, the mark of §6.2, the offer's last day
  with the buyer's note when it had passed, and the reasons the award recorded. Then the other orders of the same award,
  each with its supplier, its totals and the reason if it was rejected. A link opens the RFQ for whoever holds its key.
- *The trail*, its earlier rounds, the stamps, the signed copy, the prints.
- An order returned for amendment says what was asked, who asked, and that its quantities went back.
- **A draft whose lines were taken since** shows it on the line, from the award's reading; the submission is what judges
  it.

**Editor** (P4.W2), after the quotation's editor, which keeps an unanswered save and merges by line. The RFQ's editor
does neither, and is not the one to copy.

- It opens for one supplier of an award, from "Write the order" on the RFQ's record or on `new` (§9.2); a supplier whose
  lines are all ordered has no button. The form comes filled in: the default split over the sources (§7.5), with what
  may still be ordered beside each line, and the terms. When that split takes the whole quotation, the tax and the
  adjustment too.
- **The store** is chosen once above the lines and applied to all, and can be changed on a line. A line whose need
  belongs to several branches can be split in two or more, each with its store and its sources. The picker
  `components/WarehousePicker.tsx` is new: it searches active warehouses by code and name, and shows each one's branch.
  It reads `GET /warehouses`, which asks for `administrationWarehouse.view`; both procurement bundles hold it (Phase 1),
  and a role made by hand without it is told so in the picker's place.
- **The adjustment** is typed as a direction and an amount, with its note, as on a quotation.
- **The offer's last day,** when it has passed, is said in the order's card, right over the note it asks for (P4Q-5).
- **Submit** opens a dialog with the net and the final total. It names no band and no chain, since a buyer cannot read
  the policy (§9.1). A submission that finds no chain, or nobody to decide it, is refused with the chain's number
  (§4.4), and the screen says who sets one. It is an act on the draft's record, so a refused line is named in the dialog
  by its item, with what is left; in the editor, a line that asks for too much says so on its row.
- **A draft cannot be deleted.** Whoever lacks `.close` is told who may cancel it.

**Decide, return, cancel, remainder** (P4.W3). The dialogs are the PR's, their parts lifted into shared ones by
document: the decision's choice, the reason, the chain's sentences. The remainder's dialog lists each line with what is
left. A request's opens with all of it chosen (§7.7); an order's opens with nothing chosen, and says that cancelling
everything is the cancel (§4.4). **On an issued order** the cancel and the remainder's cancel each have a box to tick,
that nothing of what is cancelled has arrived, and stay disabled without it: until P5 the system cannot know (§7.3). The
awaiting page is the PR's with its columns by document: supplier, final total, buyer, how long it has waited.

**Paper and issue** (P4.W4). «طباعة» as §8.3; «إصدار للمورد» asks for one confirmation, and says that the printed paper
is to be handed over and that the supplier's signed copy is filed here after it. It warns, and does not refuse, when the
order was never printed.

**On other pages** (P4.W1, but where an item names its slice).

- *The RFQ's record* gains the card "Purchase orders": each order's number and status, and for a supplier with lines not
  yet ordered, "Write the order" for a `.create` holder (P4.W2, with the editor it opens). An award dialog says beside a
  line that nothing of it is left to buy (§7.8).
- *The PR's record* gains the same card, the column "ordered" on its lines, the words of `orderStatus`, and "cancel what
  is left" in place of the cancel once something is ordered (§4.4; P4.W3). Its register gains the filter `orderStatus`.
- *The queue* says beside each awarded RFQ which order holds the line, that a draft order names it, or that the award is
  not ordered yet (§7.7).
- *The policy page* shows each band's number and its chains by their rungs, with the department or branch one is set
  for, or that it has none and where it is set; that the other departments and branches have none, when each chain
  serves one place; for a band not yet saved, that its orders are refused until it has a chain; and, from the second
  band on, that split purchases are not looked for (P4.2).

**Words that turn wider** (`apps/web/src/shared/lib/errors.ts`, `lib/refusals.ts`). `ADMINISTRATION_ITEM_UNIT_LOCKED`
names the order too; `ADMINISTRATION_REFERENCE_INACTIVE` a warehouse; `ADMINISTRATION_SEPARATION_OF_DUTIES` says for B3
that whoever chose the offer does not approve its order; `ADMINISTRATION_APPROVAL_CHAIN_MISSING` names the band.

## 10. Realtime, signals, audit and events

| Topic | Permission | Invalidates | Slice |
|---|---|---|---|
| `administration.purchaseOrder` | `administrationPurchaseOrder.view` | `purchaseOrders`, `purchaseRequests`, `rfqs`, and from P4.8 `['executive', 'decisions']` | P4.4, P4.8 |
| `administration.supplier` (exists) | as built | gains `purchaseOrders` | P4.4 |

### 10.1 Signals

- `signalPurchaseOrder` sends the order's branch after every act, in the shape of
  `procurement/purchase-requests/purchase-request-audit.ts:53-60`.
- **An act that claims or gives back also signals each cited PR,** on that PR's own branch. A requester holds the PR's
  `.view` and no order key, so nothing else would refresh what they see. `signalPurchaseRequest` is exported for it.
- **A submission also signals its RFQ,** through `signalRfq` on the RFQ's own branch, after the commit. It raises the
  RFQ's version (§7.8), which whoever has that record open must hold to file the award's signed copy.
- **A PR's own cancel does not read an open draft order again,** though it may leave less to order than the draft asks
  for. The draft's mark (§9.2) shows it at its next read, and a submission is refused by the server either way.
- **Whoever holds `.approve` alone joins no room** and reads anew on returning to the tab or opening the page, as a PR's
  approver does until PC-7.

### 10.2 Audit

The entity is `administration/purchaseOrder/<id>`. Amounts appear in clear (OD-73, audit (i)).

| Act | Verb | What the row says |
|---|---|---|
| create, edit | `create`, `update` | the changed fields, before and after; no row for an edit that changed nothing |
| submit | `statusChange` | the number, the band's type, the net and final totals, the note on an expired offer, and per PR its number, line and quantity |
| decide | `approvalDecision` | the rung and the decision; a rejection adds what was given back. Written by the host, as the types are registered `{ audit: 'host' }` |
| return | `statusChange` | the reason, the round, what was given back |
| cancel | `cancel` | the status before, the reason, what was given back |
| cancel a remainder | `cancel`, `scope: 'remainder'` | per line, the quantity and the PRs it went back to; the reason |
| issue | `statusChange` | the time |
| print | `administrationPrint` | the paper, `purchaseOrder`, and its `printNumber`; a preview writes none |
| signed copy | `update` | the field `signedCopy`; a file's own row is never the record of the act |
| export | `export` | §8.5 |
| a PR's remainder cancel, on the PR | `cancel`, `scope: 'remainder'` | per line, the quantity; the reason |
| the policy's bands | `update` | as built, with each band's approval number |

- **A PR gets no row from an order's claim** (§1.4 item 16): its record links the order, whose row names it.
- `administrationPrint` is the one new verb. Its label is "Printed a paper of record" / «طباعة مستند رسمي» (design
  §10.3). A worker that does not know a verb refuses to write its row, so the verb is merged and deployed before its
  first writer (RK-29, P4.0).

### 10.3 Events

Five, emitted in the process after the commit, with no consumer in P4 (OD-56 A). Each carries `purchaseOrderId`,
`number`, `branchId` and `lineCount`, and no amount.

| Event | Also carries | Emitted by | Slice |
|---|---|---|---|
| `administration.purchaseOrder.submitted` | `supplierId`, `status` | row 2 | P4.5b |
| `.approved` | the same | the settling approval, row 3 | P4.5a |
| `.rejected` | the same | row 4 | P4.5a |
| `.cancelled` | `supplierId`, `deliveryBranchIds`, `receiptStatus`, `shortClosed` (false in P4) | rows 10 to 12 | P4.5a |
| `.issued` | `supplierId`, `deliveryWarehouseIds`, `deliveryBranchIds` | row 6 | P4.6 |

None is emitted for a return, a remainder's cancel, a cancel of a draft, or a rung that does not settle. The words of
the reasons stay on the record.

## 11. Notices, the reminder and senior management's page

All in P4.8. Until it is merged, an order's acts tell nobody, and its approvers find it on the awaiting page; no real
order is written before then (§15).

### 11.1 The notices

Each goes to the audience its act names, read after the commit, and nobody is left out for being the actor (design
§16.12, N2). In-app and e-mail, both languages. The one variable is the number: no supplier, item or amount.

| Template | Category | When | To |
|---|---|---|---|
| `administration.purchaseOrder.awaitingDecision` | `approval` | submitted, or the next rung is reached | the live rung's eligible approvers, without the barred (§7.6) |
| `administration.purchaseOrder.reminder` | `approval` | daily, once the wait has crossed a Cairo day | the same |
| `administration.purchaseOrder.stuck` | `approval` | nobody can decide it where it stands | the override's holders who can open it, as the PR's notice finds them, without A1 and B3 |
| `administration.purchaseOrder.approved` | `workflow` | the chain settled | the buyer, and the holders of `.issue` at organization scope who may open it |
| `administration.purchaseOrder.rejected` | `workflow` | rejected | the buyer |
| `administration.purchaseOrder.returned` | `workflow` | returned for amendment | the buyer |
| `administration.purchaseOrder.cancelled` | `workflow` | cancelled while it awaited a decision | the approvers it was waiting on |
| `administration.rfq.awaitingOrder` | `workflow` | an RFQ is awarded | the holders of `administrationPurchaseOrder.create` at organization scope who may open the RFQ |
| `administration.purchaseRequest.ordered` | `workflow` | an order that names it is issued | the requester of each PR the order names, one notice per PR and order |
| `administration.purchaseRequest.orderCancelled` | `workflow` | an issued order that named it is cancelled | the requester of each PR the order names, one notice per PR and order |
| `administration.purchaseRequest.remainderCancelled` | `workflow` | what was left of it is cancelled | the requester |

| Template | Subject en / ar | Body en / ar |
|---|---|---|
| `purchaseOrder.awaitingDecision` | Purchase order awaiting your decision / «أمر شراء بانتظار قرارك» | Purchase order {{number}} is awaiting your decision. / «أمر الشراء {{number}} بانتظار قرارك.» |
| `purchaseOrder.reminder` | Purchase order still awaiting your decision / «أمر شراء ما زال بانتظار قرارك» | Purchase order {{number}} is still awaiting your decision. / «أمر الشراء {{number}} ما زال بانتظار قرارك.» |
| `purchaseOrder.stuck` | Purchase order with nobody to decide it / «أمر شراء لا يوجد من يبت فيه» | Purchase order {{number}} is waiting, and nobody on its approval chain can decide it now. / «أمر الشراء {{number}} متوقف، ولا يوجد الآن في مسار الموافقة عليه من يستطيع البت فيه.» |
| `purchaseOrder.approved` | Purchase order approved / «تم اعتماد أمر شراء» | Purchase order {{number}} was approved. It can now be issued to the supplier. / «تم اعتماد أمر الشراء {{number}}، ويمكن الآن إصداره للمورد.» |
| `purchaseOrder.rejected` | Purchase order rejected / «تم رفض أمر شراء» | Purchase order {{number}} was rejected. / «تم رفض أمر الشراء {{number}}.» |
| `purchaseOrder.returned` | Purchase order returned for amendment / «أُعيد أمر شراء للتعديل» | Purchase order {{number}} was returned to you for amendment. / «أُعيد إليك أمر الشراء {{number}} لتعديله.» |
| `purchaseOrder.cancelled` | Purchase order cancelled / «تم إلغاء أمر شراء» | Purchase order {{number}}, which was awaiting your decision, was cancelled. / «تم إلغاء أمر الشراء {{number}} الذي كان بانتظار قرارك.» |
| `rfq.awaitingOrder` | Request for quotation awaiting its purchase order / «طلب عروض أسعار بانتظار أمر الشراء» | {{number}} was awarded. A purchase order can now be written for each supplier it was awarded to. / «تمت ترسية طلب عروض الأسعار {{number}}، ويمكن الآن كتابة أمر شراء لكل مورد تمت الترسية عليه.» |
| `purchaseRequest.ordered` | A purchase order was issued for your request / «صدر أمر شراء لطلبك» | A purchase order was issued to a supplier for items of your request {{number}}. / «صدر أمر شراء لمورد ببنود من طلب الشراء {{number}}.» |
| `purchaseRequest.orderCancelled` | An order for your request was cancelled / «أُلغي أمر شراء لطلبك» | A purchase order that held items of your request {{number}} was cancelled. The items are available to order again. / «أُلغي أمر شراء كان يضم بنودًا من طلب الشراء {{number}}، ويمكن شراء هذه البنود من جديد.» |
| `purchaseRequest.remainderCancelled` | Quantities of your request were cancelled / «أُلغيت كميات من طلبك» | Quantities of your request {{number}} that had not been ordered yet were cancelled. / «أُلغيت من طلب الشراء {{number}} كميات لم تُدرج في أمر شراء بعد.» |

- **The words of five of them were corrected** as P4.8 was built and reviewed (2026-12-24; the design's §22, "P4.8
  built").
- **A notice opens its own record:** the order, the RFQ or the PR. `ENTITY_ROUTES` gains the order's.
- **The audiences of central buying** come from `centralHolders` (`shared/notices.ts`), which keeps those who may open
  the record: for an order, its `.view` or `.approve`. A role over one branch, or one given over every site, hears
  nothing, as in P3 (P3's plan §11).
- **A requester is told by login,** whatever has become of them since, and never told the order's number: they may not
  open it, so the notice names their own request.
- **Not told, on purpose:** the approvers of an order cancelled after it was approved, whose part is done; the buyer,
  when somebody else cancels their order, which its record shows; a requester, of a remainder that an order gives back.

### 11.2 The reminder

`administration.purchaseOrderApprovals`, `0 6 * * *`, a manifest entry of its own that the worker arms. It pages the
orders in `PO_APPROVAL_PENDING` through `runDailySweep` (`shared/daily-sweep.ts`), compares Cairo days with the PR's
rule (`purchase-request-sweeps.ts:50-64`, lifted in P4.1), reminds the live rung, and reports an order nobody can
decide. Its keys hold the template, the order, the first unsettled rung and the day, so a second run that day repeats
nothing. An order returned, submitted again and stopped at the same rung on one day is told of again the next morning. *Rejected:* the PR's own task, where a failure in one would hold back the other.

### 11.3 What a deep link opens

`administration/purchaseOrder` → `/administration/purchase-orders/<id>` in `ENTITY_ROUTES`. An approver with `.approve`
alone opens it too (§9.2). A record of another branch, with one branch chosen in the top bar, says so in the sentence P3
wrote (`components/RecordErrorState.tsx`).

### 11.4 Senior management's page «بانتظار القرار»

- **One desk,** `purchase-order-desk.ts`, modeled on `purchase-request-desk.ts`, under the name
  `administration.purchaseOrder`: the page uses the name to find the desk and to keep its notes, and asks nothing of the
  approval types (`apps/api/src/modules/executive/decisions/decision.service.ts:37-105`). The ten types stay inside it.
- **What it lists:** the orders in `PO_APPROVAL_PENDING` whose live rung is the company's, or which the reader may
  decide, oldest first, at most the page's own 100.
- **A row** says the buyer, the number of lines, the supplier's name and the final total. The amount is null unless the
  reader's `.view` or `.approve` reaches the order (OD-73 A); the page then shows none. The supplier's name goes with
  the amount.
- **A decision there is the order's own act,** with its key, its pairs and its audit row. The buttons show only where
  the order's own `decide` is enabled.
- **The figure** `purchaseOrdersAwaiting`, a count by branch, beside the PRs'. No figure of money is added:
  `isGuardedFigure` would hide it from most readers, and nobody has asked for one.
- The sentence that says the module holds no amounts (`company-figures.ts:1-2`), the comment that calls a desk's name
  the engine's request type (`modules/executive.ts:180`) and `executive-module-design.md` are corrected with it.

## 12. Tests

Design §5.16's sixteen obligations apply to the order's machine and to what a PR's gains. Specs 14 and 16 have no
subject in P4 (no movement, no transfer). Spec 7 is `orderStatusOf`'s, which exists since P2
(`purchase-request-lifecycle.spec.ts`); the order's own, `receiptStatusOf`'s, comes with P5's receipts. Spec 15 is
§12.2. Each slice ships its own tests, takes each of its rules out and sees a test fail, and leaves the coverage
thresholds as they are.

### 12.1 Unit specs

| Spec | Is | Slice | Checks |
|---|---|---|---|
| `shared/separation-of-duties.spec.ts`, `shared/approval-trail.spec.ts`, `shared/refusals.spec.ts`, `shared/csv-cells.spec.ts` | new | P4.1 | The cases of the PR's and the RFQ's specs, moved with their functions. The features' own specs keep every other case. They change only in their imports, in the paths their source scans read, and in the guard cases §12.3 names for P4.1, which is what shows that the lift changed nothing. The signed copy's cases stay in `rfq-files.spec.ts`, which runs the shared flow through the RFQ |
| `procurement-policy.spec.ts`, `policy-bands.spec.ts` (new), `rfq-rules.spec.ts`; `modules/administration-procurement.spec.ts` (contracts) | changed | P4.2 | `approvalBand`: a row stored without one reads as its place; a body without the field refused; a new row takes the lowest free number that has no chain, and the lowest free one when each has; two alike refused; a row taken out and put back, which is a new one after a save; a number no stored row holds, read as new; the chains of each band, a switched-off one left out; the list of types as long as the most bands. `bandFor` at, below and above each limit |
| `purchase-request-progress.spec.ts` | new | P4.3 | the claim's filter, field by field; the give-back's; the second write that stores what `orderStatusOf` answers |
| `purchase-request-lifecycle.spec.ts`, `purchase-request-rules.spec.ts`, `purchase-request-guards.spec.ts` | changed | P4.3 | the remainder's cancel: its state, its problems, one cancel or the other or neither among the acts; the one file that moves `orderedQty` after the approval |
| `purchase-order-lifecycle.spec.ts` | new | P4.4, changed to P4.7 | Specs 1 to 6: design §5.6's thirteen rows and no other; `from` equals the guard set; rows 7, 8 and 13 without a route and `closed` without a writer, by name; the acts per status and slice |
| `purchase-order-rules.spec.ts` | new | P4.4 to P4.5b | Every refusal of §4.4, one case per code, each failed rule reported at once; a limit shared by two stores; the totals, with an adjustment of each sign, one without its note, a sum out of range answered and never thrown; the mark over two orders that each carry the whole charge, a discount taken in part, and one left out of the last order; the offer's last day, the day after, and across Cairo's midnight; the barred of the first rung |
| `purchase-order-progress.spec.ts` | new | P4.4, P4.5a, P4.7 | The default split, oldest first, with a source cited for less than is open, one whose need was ordered through another RFQ, and one already ordered above what was cited; `alloc` over one source, several, a cancel in two steps and one in one step alike; what a cancel after a remainder cancel gives back; no give-back below zero |
| `purchase-order-guards.spec.ts` | new | P4.4 to P4.7 | Specs 8 to 13, in the shape of `rfq-guards.spec.ts`: one writer of `status`; no write without a version or a status, but the print's; the three pairs on every decide path, and A1 alone on the return; the order of §4.2 in the submission's transaction; PRs written in ascending id; no production file sets a test hook |
| `purchase-order-audit.spec.ts`, `purchase-order-events.spec.ts`, `purchase-order-paper.spec.ts` | new | P4.4 to P4.6 | Each act's row and signals, the RFQ's and each PR's among them; each payload, with no amount; §8.3's table, status by status |
| `purchase-order-files.spec.ts` | new | P4.6 | The authorizer by key and status; the signed copy filed, filed again and withdrawn, on the order's own guard sets |
| `purchase-order-export.spec.ts` | new | P4.7 | As `rfq-export.spec.ts`, and the order's own amounts on its first row alone |
| `purchase-order-notices.spec.ts`, `purchase-order-sweeps.spec.ts`, `purchase-order-desk.spec.ts`, `purchase-order-figures.spec.ts` | new | P4.8 | Each template's audience and record, the barred left out; the reminder's day and its keys; the desk's rows with the amount and without; the figure per branch |
| `lib/purchase-order-view.spec.ts`, `lib/purchase-order-form.spec.ts`, `lib/purchase-order-print.spec.ts` (web) | new | P4.W1; P4.W2; P4.W4 | words, tones, acts; the draft from an award, the split, the merge of a stale save, what a refusal points at; the paper in each of §8.3's states, Latin digits, no script |
| a screen spec per page and dialog of §9.4 (web) | new | P4.W1 to P4.W4 | each by key, status and answer, with a moved version, a lost answer and a failed re-read, as P3's |
| `administration-keys.spec.ts`, `refusals.spec.ts`, `administration-i18n.spec.ts` and the specs of §12.3 (web) | changed | each | the new keys, places and words |

### 12.2 Integration

A new file, `apps/api/tests/integration/administration-purchase-orders.spec.ts`, over the world of
`helpers/administration-fixtures.ts`, which gains `awardedRfq()`, a chain for a band and, for P4.5a, an order written as
submitted, or as issued, with its claims; P4.5b runs those cases through the route, and keeps the fixture for the issued
order alone, which P4.6 drops once its route makes one. The PR's remainder cancel extends
`administration-purchase-requests.spec.ts`; the policy's cases extend the RFQs' file. If the new file passes the shard's
time, it is split by act.

**The invariant after every case.** A helper sums, over every order in `PO_COUNTS_AS_ORDERED`, what each source still
holds, and compares it with each PR line's `orderedQty` and `orderStatus` (§7.5). An `afterEach` runs it, so that a case
about something else still fails on a lost claim.

- **The path.** A PR approved, sourced, awarded to two suppliers; an order for each; submitted, approved, printed,
  issued, its signed copy filed; the register exported. Each step asserts the documents, the audit rows and the events.
- **The bands.** The order takes the type of its net total, whatever its tax; a policy changed while it waits moves
  nothing; returned and cheaper, it takes the lower band's type. A band with no chain refuses, and names itself.
- **The pairs.** The creator, the submitter and the awarder are each refused, through the override and a delegate's key
  too, and the awarder is let return. A band whose first rung has only the awarder on it is refused at the submission.
- **Giving back.** Reject, return and cancel each give back in the act's own transaction; a remainder's cancel gives
  back from the newest source; a second one, and then a cancel of the order, give back the rest and no more; what a
  remainder's cancel freed is ordered again from the same award.
- **The other orders of an award.** A second order after a rejected one shows its approver the first, with its reason;
  the charge of the two together is marked; a reader who may not open the first is not shown that order, and still sees
  the mark. Two orders of one award to two suppliers are each on the other's record.
- **Prices.** Neither the RFQ's nor the PR's record, nor a notice, nor an event names one.

**Races.** Hooks: `purchaseOrder.submit`, `.decide`, `.return`, `.issue`, `.print`, `.cancel`, `.cancelRemainder` and
`.signedCopy`, and `purchaseRequest.cancelRemainder`, each `.beforeWrite` and outside the transaction.

| Race | Exactly |
|---|---|
| Two orders submit for the last quantity of one PR line | one is submitted; the other is refused with what is left, and keeps its draft and takes no number |
| Two orders submit one quotation line, for different PRs, together over the offer | one is submitted, the other `overOffered` |
| A submission against the PR's cancel, each first | the claim lands and the cancel answers `ordered`; or the cancel lands and the order is `notSourceable` |
| A submission against the PR's remainder cancel | together never more than the line |
| Reject, or decide, against cancel | one commits; the quantities come back once |
| Issue against cancel | one status |
| Print against cancel | the print that lands after the cancel is marked «ملغى»; the one that lands before is not, and each has a copy number of its own |
| Two remainder cancels on one line | never more than was left |
| Two orders give back the last claims of one PR | `orderStatus` is `notOrdered` once both are done |
| Twenty submissions at once | twenty numbers, no gap, no duplicate |
| A submission whose third PR misses | no number, no order, the first two PRs as they were |

### 12.3 Existing tests and counts that change (RK-17)

"Module" is `apps/api/src/modules/administration/`. Every number is `27e2cc50`'s; a slice reads each again, with a
search, before it moves it.

| Pin | Today | After P4 | Slice |
|---|---|---|---|
| Module `administration.module.spec.ts`: keys, pages, prefixes, collections (`:62-120`) | 21 keys; pages 10 to 70; 9 prefixes; 10 collections | 29; page 65; 10; 11 | P4.2 to P4.7 |
| the same: scheduled tasks (`:123`), file entities (`:130-145`) | 2; 3 | 3; 4 | P4.8; P4.6 |
| the same: bundles (`:342-557`), with the auditor's one key that is no `.view` (`:514`) | — | §9.3; two such keys | P4.2, P4.4, P4.6, P4.7 |
| the same: topics (`:604-620`) | 9 | 10 | P4.4 |
| the same: route census (`:676-866`), approval types (`:747-751`), the item locks | the PR's one type; 2 locks | the order's router and the PR's new route; eleven types; 3 locks | P4.2 to P4.7 |
| the same, or beside it: the warehouse's holds | no registrant | the first | P4.4 |
| Module `administration-indexes.spec.ts` | 10 models; two numbers in `NUMBER_UNIQUES` (`:165`); the seed's steps in order | 11; three; the counter's step after the RFQ's | P4.4, P4.5b |
| Module `administration-scope-guards.spec.ts:46-131, :316-387, :429-448` | two kinds of branch document; reference-only departments | §6.8 | P4.4 |
| Module `administration-isolation.spec.ts:141-178` | the pairs that never import one another | and `purchase-requests`, `quotations` and `rfqs` never import `purchase-orders`, nor `purchase-orders` `quotations` | P4.4 |
| Module `purchase-request-guards.spec.ts:84-119, :205-227, :341-364`; `rfq-guards.spec.ts:55-59, :94-96, :286, :343-369`; `administration-scope-guards.spec.ts:375-377` | three raw writes and the chain's write in the PR's repository; the pairs' text in the PR's rules; the RFQ's own `ensureSeriesCounter`; the signed copy's link and steps in `rfq-files.ts` | the same rules, read from `shared/approval-host.ts`, `shared/separation-of-duties.ts` and `shared/signed-papers.ts`; `seriesCounterOf` | P4.1 |
| Module `purchase-request-guards.spec.ts:341-364` | each call says whether B1 binds | each call names its act; B3 binds a decision alone | P4.5a |
| Module `administration-indexes.spec.ts:477-499` | the writes its scan knows, by name | also the claim, the give-back, the PR's remainder cancel, the print's count and the shared signed copy's link | P4.1 for the link; P4.3 to P4.6 |
| Module `procurement/rfqs/rfq-guards.spec.ts:89-92` | two files touch an RFQ | three, with `rfq-award-reader.ts` | P4.4 |
| Module `administration.module.spec.ts:209-238`, the names of the PR's keys | "Cancel purchase requests" / «إلغاء طلبات الشراء» | §9.1's label | P4.3 |
| Module `administration.seed.spec.ts:64-97` | 9 templates; the files that send, by name | 20; and the order's | P4.8 |
| Module `shared/document-number.spec.ts` | two real kinds | three | P4.5b |
| API integration `administration-catalog.spec.ts:158-230` | the seven ready-made roles, key by key | §9.3 | P4.2, P4.4, P4.6, P4.7 |
| API integration `administration-warehouses.spec.ts:837`; `apps/api/src/seed-navigation-administration.spec.ts:48-105, :143-154, :185-194` | 8 rows; the rowless routes; the icons, none twice | 9; the new ones; `cart` | P4.W1 to P4.W3 |
| `apps/api/src/seed-navigation.spec.ts:116`; `apps/api/tests/integration/auth-seed-login.spec.ts:68, :349-379` | 181, of them 8 the module's | 182; 9 | P4.W1 |
| `apps/api/src/shared/utils/stream-rows.spec.ts:110` | 2 files | 3 | P4.7 |
| `apps/web/src/shared/lib/list-exports-branch.spec.ts:18-24` | 5 | 6 | P4.W4 |
| `apps/api/src/platform/realtime/realtime-registry.spec.ts:69` | 18 dynamic sites | 18, checked: every site of P4 names its entity as a literal | each |
| `apps/api/src/modules/executive/figures/figures.service.spec.ts:18-22`; `apps/api/tests/integration/executive.spec.ts`; web `modules/executive/lib/decision-view.spec.ts` | two desks, no order | three; a figure more | P4.8 |
| contracts `modules/administration.spec.ts` | 2 kinds and prefixes; 2 item locks; 7 events; 9 templates; pairs A1, B1 | 3; 3; 12; 20; and B3 | P4.4 to P4.8 |
| contracts `events/catalog.spec.ts:201-220` | 7 | 12; `purchaseOrder` in the lexicon | P4.5a to P4.6 |
| `apps/api/src/platform/kernel/event-publishers.spec.ts:88-105` | — | the order's emitters | P4.5a to P4.6 |
| contracts `platform/notification-target.spec.ts:32-47`; web `modules/system-admin/system-admin-i18n.spec.ts:221-233`, which asks a label for every verb | two of the module's routes; — | three; the new verb in both languages | P4.8; P4.0 |
| Web module `administration-routes.spec.ts:75-145, :228-326` | 18 paths; 8 rows and tiles; 11 screens with neither | 23; 9; 15 | P4.W1 to P4.W3 |
| Web module `administration-api-contract.spec.ts:48-64` | 9 routers | 10, with the order's client; one more PR act | P4.W1 to P4.W4 |
| Web module `administration-realtime.spec.ts:42-150`; `apps/web/src/platform/realtime/realtime.spec.ts:180-214` | the supplier's row; every topic mapped | and `purchaseOrders`; the order's | P4.4 |
| Web module `administration-realtime.spec.ts:263-288` | the PR's eight write hooks, by name | nine, with the remainder's cancel | P4.W3 |
| Web module `api/administration-keys.spec.ts:182-208` | 7 subtrees | 8 | P4.4 |
| API integration `administration-quotations.spec.ts:447-461` (`setBands`); web module `api/administration-keys.spec.ts:547-551, :579-583`, `pages/procurement-policy-screen.spec.tsx:32-37`, `components/signatories-card.spec.tsx:117` | a policy's bands with two fields | with their number, and in an answer their chains | P4.2 |
| Web module `pages/home-screen.spec.tsx`, `lib/procurement-policy-form.spec.ts`, `components/quotation-bands-card.spec.tsx`, `components/signatories-card.spec.tsx` | the tiles; a band's two fields; what each role signs | a tile and a count; three fields, and a new band saved and then corrected from the same page, its limit too, keeps its number, after a lost answer as well; the order | P4.W1, P4.W3, P4.2, P4.W4 |
| Web module `pages/purchase-request-detail-screen.spec.tsx`, `rfq-detail-screen.spec.tsx`, `purchase-requests-screen.spec.tsx`, `awaiting-sourcing-screen.spec.tsx` | — | the cards, the column, the filter, the hint | P4.W1, P4.W3 |
| `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts:48-53, :365-384`; `print-window.spec.ts:138-161`; `browser-files-latin.spec.ts:39-86, :101-105`; `errors.spec.ts:282-345` | — | the new pages; the order's composer in all three lists; the wider words | P4.W1 to P4.W4 |
| `scripts/check-page-registry.mjs`'s report | 153 pages; 506 of 536 keys | 154; 514 of 544 | P4.2 to P4.7 |

**Unchanged, and checked to be:** the settings' two counts (74 and 85), since P4 adds none; the workforce reset's 21
untouched collections; `docs/06-security/permission-matrix.generated.md`; the verbatim papers of
`formal-arabic.spec.ts:103-111`; the department references of `apps/api/src/org-catalog-migration/references.spec.ts`,
whose schema walk finds the order's by its name.

## 13. The file list

The write allowlist per slice (design §18.4): a pull request that needs a file outside its rows says so and why. Each
spec sits beside its file and is not listed; §12 names those that change elsewhere.

### 13.1 API and contracts

| File | Is | Slice | Purpose |
|---|---|---|---|
| `packages/contracts/src/platform/audit.ts`; `apps/web/src/platform/localization/i18n.ts` | changed | P4.0 | the verb; its label in both languages, `systemAdmin.users.audit.administrationPrint` |
| `shared/separation-of-duties.ts` | new | P4.1 | the pairs, their facts and their one refusal, from `purchase-request-rules.ts:127-184`; B3 joins in P4.5a |
| `shared/approval-trail.ts`, `shared/approval-host.ts` | new | P4.1 | the sub-schemas, the entries and the DTO of a trail, the stuck audience, the wait and its Cairo day; the repository base with the append and the archive of a round, each with an optional session. From the PR feature's model, repository, rules, service and sweeps, and the mappers |
| `shared/signed-papers.ts`, `shared/file-store.ts`, `shared/file-link.ts` | new | P4.1 | §8.1's category and §8.2's flow; a category's cache, the version a new file follows and a linked file's bytes; the link's shape and schema. From `rfq-files.ts` and `rfq.model.ts` |
| `shared/csv-cells.ts` | new | P4.1 | a CSV line and a typed-back cell, from `rfq-export.ts` |
| `shared/document-number.ts`, `shared/refusals.ts`, `people/placement.ts` | changed, or new | P4.1 | the one `seriesCounterOf`; `refuseIf` and `rejectionReasonRefusal`; the refusal of a buyer's placement |
| `procurement/purchase-requests/`, `procurement/rfqs/`: the files those come from | changed | P4.1 | they import what they held |
| `procurement/procurement-policy/`: model, service, controller, `index.ts`, and `policy-bands.ts`, new; `procurement/rfqs/rfq-rules.ts` | changed | P4.2 | §6.4; `bandFor` exported, from which the award reads its minimum; each band's chains |
| `shared/approvals.ts`, `administration.module.ts` | changed | P4.2, P4.5a | the ten types, registered at load; `approvalUnitOf`'s problem, typed for both documents, since an order's decision and return answer it first |
| `procurement/purchase-requests/purchase-request-progress.ts` | new | P4.3 | the claim, the give-back, `orderStatus` |
| `procurement/purchase-requests/`: model, repository, rules, lifecycle, service, controller, routes, audit, `index.ts` | changed | P4.3, P4.4 | the remainder's cancel; the register's filter `orderStatus`; the orders' numbers in the cancel's refusal, through a registry the order feature answers; the queue's hint |
| `procurement/purchase-orders/`: `purchase-order.model.ts`, `.repository.ts`, `.service.ts`, `.controller.ts`, `.routes.ts`, `purchase-order-lifecycle.ts`, `purchase-order-rules.ts`, `purchase-order-progress.ts`, `purchase-order-audit.ts`, `index.ts` | new | P4.4, then changed | the document and its acts |
| `procurement/purchase-orders/purchase-order-item-lock.ts`, `purchase-order-warehouse-hold.ts`, `purchase-order-citations.ts` | new | P4.4 | the registrants: an item's unit, a warehouse's retirement, the orders of a PR and of an RFQ |
| `procurement/purchase-orders/purchase-order-approval.ts`, `purchase-order-events.ts` | new | P4.5a, P4.5b | the band, the chain and the barred; the events |
| `procurement/purchase-orders/purchase-order-paper.ts`, `purchase-order-files.ts` | new | P4.6 | the paper's data; the authorizer and the signed copy |
| `procurement/purchase-orders/purchase-order-export.ts` | new | P4.7 | §8.5 |
| `procurement/purchase-orders/purchase-order-notices.ts`, `purchase-order-sweeps.ts`, `purchase-order-desk.ts`, `purchase-order-figures.ts` | new | P4.8 | §11 |
| `procurement/rfqs/rfq-award-reader.ts`, `rfq-orders.ts`; `rfq.service.ts`, `rfq.repository.ts`, `rfq.controller.ts`, `index.ts` | new; changed | P4.4 | `awardOf`, `touchAwarded`; the registry the orders of an RFQ are answered through, and the record that asks it; what is still to buy of a compared line |
| `procurement/rfqs/rfq-notices.ts`; `procurement/purchase-requests/purchase-request-notices.ts` | changed | P4.8 | the award's notice; the requester's three |
| `warehouses/warehouses/warehouse-holds.ts` | changed | P4.4 | its words: the first registrant is an order |
| `administration.module.ts`, `administration.seed.ts`, `administration-indexes.ts`, `administration.mappers.ts`, `administration-roles.ts`, `shared/test-hooks.ts` | changed | each | registration, seeds, mapping, bundles, hooks |
| `company-figures.ts` | changed | P4.8 | the figure |
| `apps/api/src/platform/realtime/realtime-registry.ts` | changed | P4.4 | the topic |
| `apps/api/src/seed-navigation.ts` | changed | P4.W1 | the row |
| the eight contract files of §5 | changed | §5 | contracts |
| `scripts/measure-purchase-request-contention.mjs` | changed | P4.5b | a claim in the measured submission (P4-R4) |
| comments that turn false: `purchase-request.model.ts:52-54`, `purchase-request-lifecycle.ts:8, :112, :219-220, :246`, `warehouse-holds.ts:8, :23`, `administration-roles.ts:79-81`; contracts `modules/administration-procurement.ts:295, :300, :314, :758`, `modules/administration-warehouses.ts:32-33`, `modules/administration.ts:282-286`, `modules/executive.ts:180` | changed | with their facts | each names P4 as to come, or an order as absent |

### 13.2 Web

| File | Is | Slice | Purpose |
|---|---|---|---|
| `components/QuotationBandsCard.tsx`, `lib/procurement-policy-form.ts`, `api/procurement-policy-queries.ts` | changed | P4.2 | the band's number and its chains, read again on the return to the tab |
| `api/purchase-orders-api.ts`, `api/purchase-orders-queries.ts` | new | P4.W1, then changed | calls and queries |
| `api/purchase-requests-api.ts`, `api/purchase-requests-queries.ts` | changed | P4.W3 | the call and the write hook of a request's remainder cancel |
| `api/administration-keys.ts`; `apps/web/src/platform/realtime/invalidation-registry.ts` | changed | P4.W1; P4.4 | the subtree; the topics' rows |
| `pages/PurchaseOrdersPage.tsx`, `PurchaseOrderDetailPage.tsx`; `components/PurchaseOrderStatusBadge.tsx`, `DocumentFacts.tsx`, `EarlierRounds.tsx`, `OrderCitations.tsx`; `lib/purchase-order-view.ts` | new | P4.W1 | §9.4. `DocumentFacts` and `EarlierRounds` are lifted from the pages that hold them today |
| `pages/PurchaseOrderEditorPage.tsx`; `components/PurchaseOrderLineFields.tsx`, `WarehousePicker.tsx`, `SubmitPurchaseOrderDialog.tsx`; `lib/purchase-order-form.ts` | new | P4.W2 | the editor |
| `components/PurchaseOrderActionDialogs.tsx` | new, then changed | P4.W1, then P4.W3 and P4.W4 | a draft's cancel; the decisions and the other cancels; the issue |
| `components/CancelRemainderDialog.tsx`, `DecideFields.tsx`; `pages/AwaitingDecisionPage.tsx`; `components/PurchaseRequestActionDialogs.tsx` | new; changed | P4.W3 | the dialogs; what the two documents share |
| `lib/purchase-order-print.ts`; `components/SignedCopyCard.tsx`, which was `RfqSignedCopy.tsx`, `PrintOrderDialog.tsx`; `lib/rfq-print.ts`, `lib/administration-letterhead.ts`; `components/SignatoriesCard.tsx` | new; changed | P4.W4 | the paper; the signed copy's card, by document |
| `pages/RfqDetailPage.tsx`, `PurchaseRequestDetailPage.tsx`, `PurchaseRequestsPage.tsx`, `AwaitingSourcingPage.tsx`, `AdministrationHomePage.tsx`; `components/AwardDialog.tsx`; `lib/purchase-request-view.ts` | changed | P4.W1 to P4.W3 | §9.4, "on other pages" |
| `routes.tsx`; `apps/web/src/shared/ui/icons.tsx`, `apps/web/src/platform/navigation/app-icon.tsx` | changed | P4.W1 to P4.W3; P4.W1 | routes; `cart` |
| `lib/refusals.ts`, `apps/web/src/shared/lib/errors.ts`, `apps/web/src/platform/localization/i18n.ts` | changed | each | words, `en` and `ar`. An API slice words the refusals an existing screen can meet |
| `purchase-order-fixtures.ts`, `screen-fixtures.tsx` | new; changed | P4.W1 on | the orders the specs draw, on invented data |
| `apps/web/src/modules/executive/lib/decision-view.ts`, `components/FigureTile.tsx` | changed | P4.8 | the row by kind; the figure's icon |

The `ui-consistency` checklist of a web slice may merge or split the components of that slice's rows; the pull request
says so.

### 13.3 Docs

Every slice adds its bullet to `CHANGELOG.md`, its "built" entry to design §22, any answer of the owner to design
§16.12, and to this file the corrections found while building, dated. P4.8 corrects `executive-module-design.md`; the
slices that make them true correct `docs/01-business/module-hierarchy.md`, `docs/01-domain/bounded-contexts.md` and
`docs/05-database/database-design.md`.

## 14. What P4 does not touch

**Left to later phases:** §1.3.

**Left alone.**

- **The approvals engine and its screen.** Ten types are registered; `/system/approvals` lists them as it lists any
  other. Its rule that a chain names a key once per level stays (P4Q-3).
- **The platform.** Under `apps/api/src/platform/` only the realtime registry changes, with the pins of §12.3. Nothing
  changes under `packages/contracts/src/permissions/`. No server PDF.
- **Quotations, the award and the RFQ's machine.** An RFQ stays `awarded`, whatever becomes of its orders. Its version
  alone moves (§7.8).
- **PC-7, PC-11.** An approver without `.view` refreshes on returning to the page; nothing is exported in the browser.
- **Fleet and IT** (OD-66 A, OD-02 A). A vehicle's part bought through a custody has no order, and an item IT keeps in
  its own ledger is not in this catalog, so no order names it.
- **Stock.** No movement, no balance, no figure of what is on order.

**Considered, and left out,** because nothing in §16, an adopted default or a cited design section needs it:

- An order's change after approval, and versions of its paper (OD-26 A).
- One date per line: the order has one, and P5's receipts are per store.
- A list of the orders due at a store; a reminder of a late delivery: P5's, with its receipts.
- A currency other than the pound; an advance payment; a retention: OD-30 A and P8.
- Telling the supplier by e-mail or WhatsApp (OD-31 A).
- Numbers on the register's head, and a total of what it lists: the dashboard's, in P9.
- Cancelling a draft under `.edit`, as an RFQ's is. OD-28 A gives every end of an order to `.close`; the officer's
  screen says whom to ask.
- An approver's reading of an RFQ without its key (§1.4 item 6).

## 15. Migration posture

- **No migration.** The collection, its indexes, the counter row, the templates and the bundles are created if missing,
  by the seed and by the first write (design §15.3.2). A policy row's approval number is read as its place until the
  next save stores it (§6.4). The new fields on a PR are absent on an old document and read as null.
- **The owner's rule.** No destructive operation and no production migration without the owner's explicit approval
  (design D-17). P4 needs neither.
- **Deploy.** P4.0 is merged and deployed before P4.6 (RK-29). The API and the worker deploy together, since the
  reminder runs in the worker. A web slice deploys with or after the API slices it depends on.

**Before the first real order** (P4Q-1). The owner is told of this list at the close. Each step is theirs or an
operator's, and none is done for them:

1. The API and the worker are deployed from one commit of `main` that holds all of P4. The order's five indexes are
   named in the seed's log once, by the start that built them («index sync: built»); every later start ends «index
   sync: done» with nothing missing, blocked, in conflict, drifted or failed.
2. The holders of the ready-made procurement roles are listed, since each gained P4's keys at the deploy (§9.3): the
   procurement officer's, the procurement manager's, the affairs manager's and the auditor's. It has been owed since P3,
   was needed before P4.4, the first slice whose keys open something, and is due now.
3. Units, categories, items, warehouses and suppliers are typed (OD-68 B).
4. On the policy page: the bands, their minimum of quotations, the signatories' titles and names.
5. On `/system/approvals`: a chain for purchase requests, and one for **each** band the policy has. The bands are saved
   first, since a chain set beforehand on a free number is passed over (§6.4). A band without a chain refuses its orders
   (OD-19 A), and the policy page shows each band's. A band kept for the company's top has its rung at the company's
   level (OD-69 A).
6. The roles, at "Whole company" / «الشركة كلها». A role given over a branch, even over every branch, hears nothing of
   central buying: a request approved, an RFQ to award, an award to order, an order to issue. An approver whose step is
   of a branch or a department is told all the same. The general manager's own role carries no key of the module: to
   decide orders they are given `.approve`, by a module role or one made by hand. **Whatever role carries an order's
   `.approve` carries `administrationRfq.view` too,** so that its holder can open the offers behind the order (§1.4 item
   6).
7. At least two people: whoever awards, writes and submits, and an approver who did none of these (§7.6). A chain of two
   rungs needs a third.
8. One full rehearsal on staging, from the request to the signed copy. It also discharges what earlier phases still owe
   there (criterion 17), but for P2's criterion 8: ten submissions of a hundred lines at once are timed by
   `scripts/measure-purchase-request-contention.mjs`, not by hand.
9. The buyers and the storekeepers are told three things (P4Q-1). An order stays open until P5 ships its receipts. Goods
   that arrive before then are kept apart, and left out of the opening count, wherever that is possible. **What has
   arrived is never cancelled:** an order with any of its goods delivered is not cancelled whole, and only the quantity
   that has not come may be cancelled, by the remainder's cancel. Before P5 the system cannot tell, and what is
   cancelled can be bought a second time.

**Rollback** (RK-30). Each pull request rolls back as a whole, by a revert.

- The boot sync removes the rows of keys no longer declared, and the seed resets the bundles. A role made by hand keeps
  the keys in its document, and has them again at the next deploy.
- The collection, its documents, the counter row and the templates stay. A navigation row stays in the menu, and opens
  nothing, until the change is back.
- **A revert of P4.5b leaves orders in flight with their ways out;** a revert of P4.5a, which takes P4.5b with it,
  strands what live orders hold. The PRs keep their `orderedQty`, so what is ordered can be neither ordered again nor
  cancelled, though it is right again once the change is back. If a rollback is meant to last, freeing the quantities is
  a write on production data, done by hand from the orders themselves and only with the owner's approval (D-17).
- **A slice is not reverted while one that depends on it stands** (§3's table): P4.2 and P4.3 not before P4.5b and
  P4.5a, which read the band's number and write through the claim, P4.4 not before any of them, and those not before
  P4.6, P4.7, P4.8 and the screens. P4.0 is never reverted while a row holds its verb: the reading of old rows does not
  check it, but a job still waiting would be refused.

## 16. Exit criteria

Design §18.3's row for P4, widened with thresholds:

1. **P4.0 and P4.1.** The verb is deployed before its first writer. The lifts change no behavior: the specs of the PR
   and the RFQ pass, changed only in their imports, in the cases that moved with their functions, in the paths their
   source scans read, and in the guard cases §12.3 names for P4.1.
2. **The machine.** Rows 1 to 6 and 9 to 12 behave as §7.2 tables them, and no other edge exists; rows 7, 8 and 13 have
   no route and `closed` no writer; design §5.16's specs pass.
3. **The band.** An order is decided on the chain of the type stamped at its submission, the band of its net total. No
   change to the policy or to a chain moves an order that waits. A band with no chain, or with nobody to decide it,
   refuses the submission and names itself. A new band never comes with an old chain while a number without one is free.
4. **Claims.** `orderStatus` moves in the order's own transaction. No two orders ever claim more than a PR line's open
   quantity, or order more than a quotation offered. §7.5's invariant holds after every case of the integration file.
5. **Giving back.** A rejection, a return, a cancel and a remainder's cancel each give the quantities back in their own
   transaction, once, and never more than was held.
6. **The pairs.** The service refuses A1, B1 and B3, through the override and a delegated key too; a submission whose
   first rung only the barred could decide is refused.
7. **Numbers.** Twenty submissions at once in one year give twenty numbers with no gap and no duplicate; a refused
   submission takes none; a returned order keeps its own.
8. **Races.** Each row of §12.2's table ends as it says.
9. **Money.** Piasters in storage. Lines, adjustment and tax add up to the final total; no adjustment without its note;
   nothing above `MONEY_MAX_AMOUNT`; EGP alone. The price is the award's, and no body carries one.
10. **The paper.** Numbered and printable again: each print of record is counted and audited, two at once never carry
    one copy number, a preview is neither counted nor taken for the paper, and a cancelled order prints «ملغى». Formal
    Arabic, Latin digits, the one print door.
11. **The signed copy.** Filed and withdrawn only as §8.2 says, but for Files' own archive and audited purge (§1.4 item
    17), and read under the order's own rule on every path.
12. **Who reads what.** An amount of an order reaches only whoever may open it, whoever holds its `.print` or `.export`,
    whose paper and file are made of amounts, and the audit log's readers (§10.1): not a requester, a notice, an event,
    the RFQ's or the PR's record, or another reader of senior management's page. An order's approver sees the award
    beside it, and the other orders of that award they may open.
13. **The export.** One audit row per download, within `.export`'s own scope; the order's own amounts are on its first
    row alone; the file opens in Excel with its Arabic.
14. **The notices.** Each act tells the audience §11.1 names, and nobody else. An order that still waits is reminded
    once a Cairo day, and one that nobody can decide is reported.
15. **The gates.** Every pin of §12.3 is moved in its slice; the CI jobs are green, each within its limit; CI minutes in
    each pull request (RK-01).
16. **The records.** A "built" entry per slice in design §22 with its rollback note; CHANGELOG bullets; any answer of
    the owner logged in design §16.12.
17. **The owner's acceptance.** They are told of §1.2's readings, with the two that depart, §2's nine working defaults
    and §15's list, and accept on staging; a "P4 closed" entry records it. Phase 1's criterion 9, P2's criteria 8 and 15
    and P3's criterion 15 are listed there as owed or as met.

## 17. Risks

Likelihood (L) and impact (I) are H, M or L, judged before mitigation, as design §17 rates them.

| # | Risk | L | I | Mitigation |
|---|---|---|---|---|
| P4-R1 | **Two orders pass a test that only the sum of both would fail** (write skew): on a PR line, on a quotation's line, or in ending a PR's last claims | M | H | Every act that starts or ends a claim writes each PR it names, and every submission writes its RFQ before it sums that RFQ's live orders (§7.5, §7.8); the races of §12.2; the invariant after every case |
| P4-R2 | **Real orders cannot be received before P5.** They stay open, goods that arrive are on paper alone, and those mixed with older stock cannot be left out of the opening count | H | M | P4Q-1, told to the owner before the roles are given; §15 step 9; the settlement P5 owes (§1.3) |
| P4-R3 | **A charge or a tax the band never judged**, since both stand outside it, or one billed on each of two orders | M | M | the approver sees the final total, the quotation's own figures and what its other orders carry, with the mark of §6.2; both are in the audit row |
| P4-R4 | **Submissions wait on one another.** The year's counter is the first write of a transaction that then writes the RFQ and up to a hundred PRs (RK-33) | L | M | one write per PR and one more for its status; twenty at once in the tests; the staging measurement P2 still owes is run with claims in it, for which `scripts/measure-purchase-request-contention.mjs` learns a claim in P4.5b |
| P4-R5 | **A forgotten draft keeps a warehouse from retiring**, and its writer cannot cancel it | M | L | the refusal's words tell the reader to look in the orders of that warehouse; the register's filter on drafts; a `.close` holder cancels it |
| P4-R6 | **One key approves every band,** so a chain cannot keep a large order from whoever may approve at the company's level | M | M | P4Q-3 says it to the owner, with the two ways round it |
| P4-R7 | **A band comes with an old chain,** which happens only when every free number has one | L | M | a new band takes a number without a chain first; the policy page shows each band's chains by their rungs (§6.4) |
| P4-R8 | **An issued order is cancelled after its goods came,** and what it held is bought again. Before P5 nothing stored can refuse it | M | H | the box to tick in both dialogs, with the reason (§9.4); §15 step 9; the audit row; P5's receipts end it |
| P4-R9 | **A lift changes what P2 and P3 built** | M | M | P4.1 is a pull request of its own, before any order, held to the old specs, changed only as criterion 1 says |
| P4-R10 | **Pull requests above 500 lines:** twelve of the fourteen (§3) | H | L | a feature's coupled files travel together (design §18.4); each states its size |
| P4-R11 | **A first print spent on a tab that never opened** | M | L | the tab opens before the request (§8.3); the counter tells copies apart, and a lost original is a copy like any other |
| P4-R12 | **The owner answers one of the nine defaults otherwise** after it is built | M | M | §1.2 and §2 say what each costs to change; none needs a migration |
| P4-R13 | **P1's, P2's and P3's acceptances stay owed** while P4 builds on them | M | M | §1 keeps them open by name; criterion 17 lists them; one rehearsal answers all (§15 step 8) |

**The design's risks that bind P4,** each held by what is named: RK-01 (criterion 15); RK-04, RK-13 and RK-28 (§6.6, the
seed's tolerant steps); RK-06 (§10.1); RK-08 (the adjustment typed as a direction and an amount); RK-14 (the
print-window census); RK-15 (§6.8); RK-17 (§12.3); RK-21 (a name enters the catalog with its emitter); RK-22 (the seed's
coverage); RK-23 (§9.4's words); RK-26 (rungs at the company's level, §15 step 5); RK-29 and RK-30 (§15); RK-34 (names
kept in snapshots). RK-32 did not arise: the policy is a record of the module. **P4 closes** P2-R16, approved requests
with no way out but a cancel, and P3-R8, an offer that expires before its order (P4Q-5).

## 18. Review

Design review of this re-detail, **Full** preset, 2026-12-23, as the design-review skill runs it
(`.claude/skills/design-review/SKILL.md`), modeled on P3's record (`administration-module-phase-3.md`, §18). The feature
range is the front matter to §2; the detailed range starts at §3, the delivery plan. The review is the gate before P4.0,
P4's first code pull request (design §18).

- **Reviewers run.** A `egm-zoom-out`; B `egm-comprehension`; C `egm-design`, `egm-structural` and `egm-style`; the
  fixes; D `egm-zoom-out`, with A's findings; E `egm-implementation-readiness`, `egm-codebase-details` and `egm-style`;
  the fixes; E's first two again. Not run: none.
- **Dropped under (a).** One, in round 1: that a holder of `.edit` alone should cancel their own draft, which OD-28
  gives to `.cancel`. None under (b) to (d).
- **Round 1 (A–C): 48 findings, 23 Major and 25 Nit, no Blocker. One dropped, 8 told twice, 6 valid in part; all that
  was valid is fixed.**
  - *What the owner hears.* What it costs to start real orders before P5 can receive them is told whole: they stay open,
    and their goods may be counted twice (P4Q-1). One key for every band is a limit of both of P4Q-3's answers.
  - *Money.* The tax and the charge of one award ordered in parts are compared over all its live orders, and the
    approver sees the mark on the record (§6.2, §6.7).
  - *Slices.* The largest slice became two, P4.5a and P4.5b; the ways out of a submitted order come before the way in.
  - *Reading.* An approver reads the RFQ under its own key, in place of a reading through the order that needed a
    registry, a changed gate and a clause in the files' authorizer (§9.2).
  - *Records.* A print is an audit row with its own verb and one number on the order; departures from the design's print
    rules are listed with their reasons.
- **Round 2 (D–E): 52 findings, 25 Major and 27 Nit, no Blocker. 44 valid, 3 in part, 5 told twice, none dropped; all
  that was valid is fixed.**
  - *Bands.* A row carries its approval number and `null` for a new one, so a page opened before P4.2 is refused and
    moves no band off its chain; a band is saved first, its chain set after; the order's approve key ships with the
    types (§6.4).
  - *Submission.* The dialog names no band and no chain, which a buyer may not read; the RFQ's version is written before
    what was offered is summed (§1.4 item 9).
  - *Quantities.* An order's cancelled part no longer counts against what was offered; the default split stops at what
    the RFQ cited (§7.5).
  - *What the code already refuses.* The scope, index and source-scan guards that the lifts of P4.1 and the second
    numbered document move are named one by one (§12.3).
  - *Wording.* One name each for the lists of orders that share an award and a quotation, for a store, and for the days
    the register's filter bounds.
- **Stage E run again**, with `egm-implementation-readiness` and `egm-codebase-details`: 18 findings, 5 Major and 13
  Nit, no Blocker. 13 valid, 2 in part, 3 told twice; all that was valid is fixed. A band saved and then corrected from
  the same page keeps its number, and a number that nobody stores is a new band's (§6.4); the affairs manager holds the
  approve key from P4.2, as a guard of the code asks; the form's quantities and its tax are defined against the default
  split (§7.5, §9.4); the queue's hint sits on each RFQ (§7.7); what the order reads of a PR is listed (§7.8).
- **Contested, accepted, declined, open, escalated.** None. The nine questions of §2 were there before the review; each
  is built as its working default.
