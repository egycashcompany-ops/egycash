# Administrative Affairs — Phase 3: requests for quotation, quotations and award (re-detail)

**Status:** BUILT, v1.0 (2026-12-23). Its twelve slices are merged, and §16 says how each exit criterion stands. The
owner's acceptance on staging, and one exported file opened in Microsoft Excel itself, are what is left. The owner's
answers to its seven questions (§2) and the fixes of its design review (§18) are folded in, and the three working
defaults put to them at the close are kept (criterion 15). This is the P3 re-detail that design §18 and §21 require
before a phase's first pull request: the plan of record re-checked against the code (a drift check) and re-detailed in a
sibling file, whose design review "is the gate before that phase's first pull request" (design §18). Design §22 records
it.

The design is FROZEN v1.0, in four files: §0–§3 in [administration-module-design.md](administration-module-design.md),
§4–§7 in [administration-module-design-flows.md](administration-module-design-flows.md), §8–§14 in
[administration-module-design-integration.md](administration-module-design-integration.md) and §15–§22 in
[administration-module-decisions-and-phases.md](administration-module-decisions-and-phases.md). "Design §n" below means
those sections; a bare §n is this document's. The freeze covers D-1…D-22, the design §3.6 dependency graph, the states
and edges of design §5 (for P3: RF1–RF7 and Q1–Q4 of design §5.5), the scope rules of design §7, the realtime rules of
design §9 and every name design §2 fixes. Routes, bodies, DTOs, fields beyond their names and exit criteria are the plan
of record, which this document re-details. P3 touches no stock rule.

**Paths.** Code paths are from the repository root, with these shorthands. Module paths are under
`apps/api/src/modules/administration/` unless they say otherwise. "The PR feature" is `procurement/purchase-requests/`
there, "the RFQ feature" `procurement/rfqs/`, "the quotations feature" `procurement/quotations/` and "the policy
feature" `procurement/procurement-policy/`. Contract paths that start with `modules/`, `events/`, `errors/` or
`platform/` are under `packages/contracts/src/`. Web paths in §9 and §13 are under
`apps/web/src/modules/administration/` unless they say otherwise. Documents in `docs/12-planning/` are cited by file
name. A bare `:n` cites the file named last before it.

**Drift check** (design §18), on `main` at `4f5b16a1`; the design's own base is `9efdcbd9`. §1.4 lists what the code
changes in the plan. Five changes made outside the module between the two commits matter here: zod 4 through the
compatibility helpers (`ddc3a380`; §5); each reader's own digits on screen (`8b0c4314`; §1.4 item 6); real names removed
from the code (`9b3e7a00`; C17); Fleet's report settings saved under Fleet's own key (`b34c9a58`; P3Q-3); and
mongoose 9 (`e105f99e`), whose one rule for new code, that a transaction's first operations run one after the other
(`apps/api/tests/integration/transaction-first-reads.spec.ts:1-10`), every P3 transaction meets by opening with a single
write (§4.2). Each pull request re-pins the lines it touches, as design §19.1 does.

**Terms.** Purchase-request terms are the P2 re-detail's
([administration-module-phase-2.md](administration-module-phase-2.md)). This document adds:

- A **PR** is a purchase request, «طلب شراء», never a pull request. A **slice** is one of P3's code pull requests (§3).
- An **RFQ** is a request for quotation, «طلب عروض أسعار»; a **quotation**, «عرض سعر», is one supplier's answer to it
  (design §0.4). The **award**, «ترسية», is the choice of a quotation line for an RFQ line (design §8.3's lexicon). All
  three words are candidates under OD-67.
- A **source** is one PR line cited by an RFQ line, with the quantity taken from it. Citing claims nothing: a purchase
  order claims, in P4. **`PR_SOURCEABLE`** is the set of PR statuses that may be cited: `approved` alone
  (`modules/administration-procurement.ts:333-340`). A PR's **`orderStatus`** says how much of it purchase orders have
  claimed (`notOrdered`, `partiallyOrdered`, `fullyOrdered`), so it stays `notOrdered` until P4. A PR line's
  **sourceable quantity** is what is still to buy: asked for, less what the approvers cut and what is ordered (§7.7).
- A **live RFQ**, in OD-28.3's words, is one in `RFQ_HOLDS_PR`: draft, issued or evaluating (§7.4). A **live
  quotation** is one in `QUOTATION_LIVE`: any but a withdrawn one.
- A quotation is **valid**, and each of its offers with it, when it is live, it has not expired on the day it is judged,
  its file is active in Files (neither archived nor deleted) and not `blocked`, and its supplier is still active. Only a
  valid offer may be awarded, and only valid quotations count toward the minimum. The award stores which they were, and
  why each other one was not, and nothing later changes that (§7.6).
- An RFQ line's **lowest** offer is the one with the smallest unit price among its live, unexpired offers, valid or not.
  So archiving a file or retiring a supplier may stop an offer from being chosen, but never removes the price to beat.
  Two equal prices are both the lowest.
- A **department copy** is one branch's row for a company department (the P2 re-detail's term). A **slot** is a
  document's place for one file: a quotation's `quotationFile`, the RFQ's `awardSignedCopy`.
- The **item unit lock** refuses to change an item's base unit while a document line names the item in it (design
  §2.3.4). The lines of every RFQ but a cancelled one hold it.
- A **bundle** is a ready-made role (design §6.5). A **pair** is two acts that design §6.6 gives to different people.
- The **policy** is the procurement policy, «سياسة المشتريات»: the quotation minimums by value (OD-23 A).
- The **touch-write** is design §5.5's first write of every quotation act: raising the RFQ's `__v`, filtered by status.
- **Concurrency classes** are design §5.1.3's: **V**, the versioned update of a draft through `updateById`; **C**, one
  conditional write on `{ _id, status, __v }`; **T**, a transaction (`unitOfWork`).
- **Register ids** are the design's: D-n, OD-n, RK-n, PC-n and PX-n (platform changes and prerequisites), PRQ-n (P2's
  questions). P3Q-n are this document's (§2), and C-n the corrections of §1.5.

## 1. Scope

**The problem.** An approved PR leads nowhere in ECMS: its only exit is a cancel. Which suppliers were asked, what each
offered and why one was chosen is recorded nowhere in the system. The owner asked for that step by name,
«RFQ/Quotation → Supplier Selection» (design §0). How the company does it today is not known (design §0, "What the
request does not say yet"), so P3 follows the owner's answers and the adopted defaults (§1.2, §2). Until P4 it runs on
staging alone (P3Q-5): it gives the owner a step to try on real papers before purchase orders are built on it.

**The path.** Approved PR lines wait in a queue; the officer drafts an RFQ from them, invites suppliers and issues it,
with a number and a printed request; the suppliers' quotations are recorded, each with its file; bidding is closed; the
offers are compared; and the award is recorded per line, with its reasons, its printed sheet and its signed copy.

**Why now.** It is the next phase in design §18.2's order, after P2, and P4's purchase orders are drafted from its
awards (design §4.2.2 step 8).

**When it starts.** The owner's rule is one phase at a time, each closed before the next («وامشى Phase واحده وبعد ما
نقفل كل واحده ندخل على اللى بعدها», design §16.12), and on 2026-11-25 they stopped the work after P2's merge («كمل وخلص
P2 وأدمجها وأقف عندها»). On 2026-12-22 they wrote «yes continue phase Three» (design §16.12). P3 therefore starts with
three acceptance items still owed, which stay open and are recorded in design §22 when they are given: P2's criterion 8
(the contention run on staging) and criterion 15 (the owner's acceptance), and Phase 1's criterion 9 (the owner's
acceptance). P2's closing entry in design §22, which its criterion 14 asks for, was still to be written too. At P3's
close (2026-12-23) that entry is written, and the three are still owed.

### 1.1 What P3 builds

| # | Piece | From the design | Detailed in |
|---|---|---|---|
| 1 | The awaiting-sourcing queue: a derived read of approved PR lines still to buy | §4.2.3 | §7.7 |
| 2 | RFQs, `administration_rfqs`, RF1–RF7, numbers `RFQ-{YYYY}-{seq:6}` taken at issue | §2.5, §2.8, §5.5 | §4, §6, §7 |
| 3 | Quotations, `administration_quotations`, Q1–Q4, one live per supplier per RFQ | §2.5, §5.5 | §4, §6, §7 |
| 4 | The derived comparison, and the award per line | §4.2.3, OD-24 | §7.5, §7.6 |
| 5 | The procurement policy, moved here from P4 by OD-23 A (design §22, "Conditional revisions") | §6.2, §13.4 | §4, §6.3, §9 |
| 6 | The module's first two printed papers, its letterhead and its first settings, the signatories | §11.6 | §8 |
| 7 | The module's first server export, the comparison as CSV | §11.7, §14.5 | §8.4 |
| 8 | P2's two carry-overs: a PR cited by a live RFQ refuses its cancel (OD-28.3), and procurement's audience for the approved notice (PRQ-2 (a)) | §5.4, P2 re-detail §2 | §7.8, §11 |

### 1.2 The owner's answers P3 applies

On 2026-11-24 the owner adopted every recommended default as the working answer («بص اعمل انت الـ Recommendations من
عندك دلوقتى وبعدين نبقى نعدل», design §16.12). P3 applies these:

| Decision | Answer | What it means in P3 |
|---|---|---|
| OD-18 | A; thresholds organization-wide; the settings bypass closed, (i) | The bands are a module-owned record, not platform settings (§1.4 item 4). P3 stores amounts and quotation minimums only; approval types per band, the band's basis and the tolerance are P4's. |
| OD-21 B | the pairs of design §6.6 | None binds in P3. `awardedByUserId` is stored for P4's pair B3. The recorder may award (a candidate pair, not enforced), and the policy setter is kept apart from the awarder by bundles alone (§9.3). |
| OD-22 A | central, organization-scope buyers, "unless branches buy locally today" | The buyers' roles are assigned at organization scope; an RFQ's `branchId` is its creator's department copy's branch (design §7.5). No branch buys for itself (P3Q-2). |
| OD-23 A | a minimum per value band, judged at award on the awarded total, a written reason when fewer; one live offer (i); late and expired (i) | §7.5's award rules; `ux_rfq_supplier` on the live statuses; quotations only while `issued` and only from invited suppliers. The number is P3Q-1's: three, for any amount. It counts the quotations on the whole RFQ (P3Q-7). |
| OD-24 A | lowest compliant price, else justified; award per line; no separate approval | One selection per RFQ line, with a justification unless it is the lowest offer (a reading below). No approval type in P3. |
| OD-25 A | one RFQ may combine PR lines of several departments and branches within the buyer's reach | An RFQ line has one or more sources (§6.1). The order sources are filled in is P4's and P5's. |
| OD-26 A | no change after approval, no re-award | `awarded` is final. |
| OD-27 A | buying starts from approved PR lines | Every RFQ line has at least one source, and every source is in `PR_SOURCEABLE` when it is cited, at the issue and, for a selected line, at the award. |
| OD-28.3 (i) | a PR cited by a live RFQ refuses its cancel, naming the RFQ | §7.8. An awarded RFQ no longer counts as live for it (P3Q-4). |
| OD-29 B, OD-30 A | net lines, tax and total typed as printed and checked; EGP only; two decimals | Money fields in minor units; the server checks Σ line totals + adjustment + tax = total (§6.2). |
| OD-31 A | "printed and sent by hand; channel recorded; signed acknowledgment filed" | The browser prints one request per invited supplier. ECMS sends nothing and records no channel (a reading below). The acknowledgment is the purchase order's, in P4 (design §11.4). |
| OD-58 A | `RFQ-2026-000001`, taken on leaving draft; cancelled numbers stay listed | The number is taken by the issue. A cancelled draft takes none. |
| OD-59 A | other papers than the PO, GRN and issue ride `.view`; formal Arabic; signatories from settings | No `.print` key and no print counter in P3. Who signs, and who keeps the names, is P3Q-3's answer. |
| OD-60 A | server CSV for registers with money, the RFQ's in P3 | `administrationRfq.export`, for the comparison alone (a reading below; C6). |
| OD-61 A | `approval` and `workflow` categories; daily reminders; a notice about a line or a quotation carries its parent's reference | Two notices, both about the RFQ, one of them a reminder sent once (a reading below; §11). |
| OD-73 A, audit (i), notices (i), action log (i) | prices only to RFQ viewers, with a read log (C) "if bids are confidential"; prices in clear in audit; no amounts in notices or events; no action log | DTOs carry prices under `administrationRfq.view`; events carry ids, counts and status. Bids are not confidential, so C is not built (P3Q-6). |
| OD-74 A | no back-dating | `receivedAt` and every act's stamp are the server's. |
| OD-76 A, OD-77 A | a file per quotation, PDF and images; everything kept | A quotation cannot be recorded without its file (§4.3). |
| OD-78 A, OD-80 A, OD-81 A | ready-made roles; all branches at once; several pull requests per phase | §9.3; nothing to build, and no role is given in production before P4 (P3Q-5); §3. |

**Readings of the adopted defaults.** Where a default leaves a detail open, P3 builds the reading below. Three rows
**depart** from the adopted words, and say so. The owner was told of the three with the design review's result, on
2026-12-22 and before P3.0, and is told of the whole table at the close (criterion 15).

| Default | The reading P3 builds | Rejected, and why | What changing it later costs |
|---|---|---|---|
| OD-24 A, "lowest compliant price, else justified" | **Departs.** ECMS does not judge compliance. It tests the lowest unexpired price, a partial offer's included, and asks for a written justification for any other choice, even when the cheaper offer fails the specification, covers a small part of the line, or can no longer be chosen because its file or its supplier is gone | A compliance mark on each offer: a second judgement to record where the justification already states it. Leaving out a partial offer, or one whose file or supplier is gone: a lower price would go unseen, with no reason written | A flag on the quotation line and one rule |
| OD-25 A, PR lines of one item | PR lines that name the same item with the same notes are asked for as one RFQ line, whose quantity is their sum; different notes make different lines (§9.4). The notes are what tells one item's lines apart, by the owner's answer L1 (design §16.12) | One RFQ line per PR line: a supplier prices one thing several times and never sees its whole quantity. Joining by item alone: two specifications under one price | One function in the web, since the server takes both shapes |
| OD-29 B, what is compared | The net unit price as typed. A printed discount is folded into the unit price. What that leaves in piasters, and a delivery or other charge the paper adds, is typed as the quotation's `adjustment`, with a note (§6.2); both are shown beside the offer, and the amount weighs in neither the lowest price nor the band. The supplier's VAT status stays hidden | Comparing gross: the tax would decide between two equal prices. Weighing the adjustment: it belongs to the whole paper while the award is per line, and nobody has said how to split it. A discount field on each line: a second price beside the one that is compared | Gross: one line in the comparison. The adjustment: a rule for the split, then one sum. A discount field: a field, a rounding step (design §12.7) and the form |
| OD-31 A, "channel recorded" | **Departs.** The issue stores its time and its person, and no channel | A channel per invited supplier (by hand, e-mail, fax): design §11.6.7, which OD-31 cites, names no channel, and every request goes by hand | A field on `invitedSuppliers` and a step in the issue dialog. RFQs issued before it have none |
| OD-60 A, the RFQ's export | The comparison is exported. The RFQ register, which shows no price, is not; a client Excel of it may come on request (design §14.5) | A server CSV of the register: an audited export with no amount in it | S |
| OD-61 A, "daily reminders" | **Departs.** The holders of `.award` are told when bidding closes with an offer left to award (§11). The issuer is reminded once, the morning after the response day, if bidding is still open | A reminder every morning: an RFQ may be left open past its time on purpose, for a late offer. A reminder before a quotation expires: the comparison shows each validity date | A new idempotency key per day, or a template and one more pass in the sweep |
| OD-23 A, periods | The officer types the response time on the draft and the validity date from the supplier's paper, both required. The response time cannot be extended after the issue: bidding stays open until someone closes it | A default of N days for either: nobody has named a number. An act that extends the time: leaving bidding open does the same without reprinting the requests | One policy field and a prefilled input; or one act on an issued RFQ |
| OD-76 A, OD-77 A, categories | PDF, JPEG, PNG and WebP; 20 MB per quotation; one signed-papers category for every phase, kept without limit | Office files: a macro risk (OD-76). Two signed-papers categories, one per retention period: OD-77 A keeps everything, so no period tells them apart | Types, size or retention: low, an operator's edit of the stored category (`apps/api/src/platform/files/file-category.service.ts:50-68`), since `ensure` never changes a stored row (`:83-87`). A split after P3.6: high, it migrates every stored file's category (design §11.2) |

### 1.3 What P3 leaves to later phases

- **P4:** purchase orders and their claims on `orderedQty`; the PR's close, its remainder cancel and the `.closed`
  event; the check that awarded lines are ordered; what a quotation's `adjustment` becomes when its lines are awarded to
  different suppliers; pair B3; the verb `administrationPrint` and print counters; approval types per band; the queue's
  "awarded without a purchase order yet" refinement.
- **P5 and later:** goods receipts and stock; the reports router and report access (OD-79); supplier evaluation (OD-13).

### 1.4 The drift check: what the re-detail changes

Each item says what the design planned, what the code shows, what P3 does, and what it rejects and why.

**A. Forced by the code**

1. **The counter's names.** Design §2.3.1 and §3.5 plan `takeNumbers` and `peekNumber`; the code has `ensureCounter` and
   `nextNumber` (`shared/counter.model.ts:32-43`). P3 calls those, as P2 does. *Rejected:* wrappers under the design's
   names, which nothing else would call.
2. **The RFQ line's item is required, and the line has no description.** Design §2.5 gives `itemId | null` and
   `description`. OD-14 C made a non-stock item a kind of item, so a PR line always names one
   (`procurement/purchase-requests/purchase-request.model.ts:44-65`), and every RFQ line comes from a PR line (OD-27 A).
   *Rejected:* the nullable shape, which nothing could fill.
3. **`availableActions` works from an act list, not from the transition table.** Design §5.1.4 says the table;
   `shared/lifecycle.ts:85-109` takes `ActDef[]` and a judge. P3 writes `RFQ_ACTS` and `QUOTATION_ACTS`, as
   `procurement/purchase-requests/purchase-request-lifecycle.ts:134-154` does. *Rejected:* rewriting P2's
   helper to read the table, which has no row for an in-state act such as an edit and names no disabled reason.
4. **The policy is a module record, not settings.** Design §1.5 and §15.1 put the bands in platform settings
   written through a copy of ATM's `asSettingsEditor`. OD-18's adopted answer closes the bypass that path leaves open
   (any `setting.edit` holder could rewrite the bands), with a module record or an owning key on the declaration; a
   declaration has no such field (`apps/api/src/platform/settings/settings.registry.ts:7-21`). So P3 adds the collection
   `administration_procurement_policies`, one document (§6.3), and RK-32 does not arise. *Rejected:* settings with the
   bypass accepted, which is OD-18's other answer; an owning key, a platform change (L) for one caller.
5. **Two settings per signatory, and a blank name prints a line.** Design §11.6.5 declares one string per paper role and
   drops a blank role from the paper. P3 declares a title and a name per role, as Fleet does, so that an office prints
   before anyone has typed its holder. A name may stay blank, where Fleet refuses to save an empty one
   (`apps/api/src/modules/fleet/fleet.settings.ts:84-122`), and prints an empty line for the pen, which is
   `SignatorySnap`'s own note (`administration-module-design.md:734`). *Rejected:* dropping the role, which would leave
   a required signature off the paper; a signatories field on the policy record (item 4), which is simpler but not what
   was adopted: OD-59 A takes the signatories of every paper from settings, and most later papers are not purchasing's.
6. **Papers must print Latin digits.** Since `8b0c4314` a paper built in the browser must be composed inside
   `withLatinFigures` (`apps/web/src/shared/lib/format.ts:68`) and be listed in the `WRAPPED` census
   (`apps/web/src/shared/lib/browser-files-latin.spec.ts:39`). Design §11.6.2's list of a composer's duties predates it.
   *Rejected:* converting digits field by field, which misses the next field added.
7. **PC-5 is not done.** `fetchBlob` still sends no `X-Active-Branch` and reads no error envelope
   (`apps/web/src/shared/lib/api-client.ts:741-759`), and `getText` has the same gap (`:639-657`). It is P3.0.
   `postBinary` is the precedent for the header alone (`:783`): it reads the envelope but keeps only its message, under
   the code `DOCUMENT_FAILED` (`:790-807`), while the friendly `FILE_SCAN_PENDING` and `FILE_BLOCKED` words are matched
   on the code (design §11.5). P3.0 throws the envelope's own code and message from `fetchBlob` and `getText`; an answer
   that is no envelope keeps today's `EXPORT_FAILED` and `FETCH_FAILED`. `postBinary` is not changed: its one caller,
   IT's label sheet, shows the message. **What other screens notice:** a download now follows the branch switcher, as
   the list beside it already does. For a caller whose key covers more than the branch they have chosen, four exports
   narrow to that branch: HR's attendance days, attendance decisions and applicants, and ATM's register
   (`downloadBlob`'s callers; each builds its scope with `scopeSelector`, `apps/api/src/shared/types/index.ts:219-230`).
   P3.0's CHANGELOG bullet tells their users. *Rejected:* sending the header for this module alone, which leaves four
   files that disagree with the screen they come from. **Built in P3.0** (2026-12-22), with one change: the header
   goes with a list written to a file, never with one named file or document. A new `downloadExport` (`:785-795`)
   sends it, for the five list exports; `fetchBlob` (`:768-771`), `downloadBlob` (`:774-775`) and `getText`
   (`:681-684`) do not. All of them share one private GET, `getRaw` (`:650-678`), which reads the envelope;
   `postBinary`'s two pins are now `:814` and `:821-838`. Sent with every file, the header refused photos and scans
   that a screen had just shown, since a list may ignore the switcher or be read under a key of another reach (design
   §22's P3.0 entry). Two of the module's comments said that `fetchBlob` reads no error body; §13.2 lists their
   correction. The daily attendance file is named for the branch chosen when the export's answer says that it was
   narrowed to it (§13.1 and §13.2 list the files).
8. **The CSV helpers move to shared code first.** Design §11.7 has the module copy `guardCsvFormula` and import
   `csvEscape` past the audit barrel, unless a prerequisite writes them once. The guard has one definition, in ATM
   (`apps/api/src/modules/atm/register/register-export.ts:50-55`), and HR already imports it from there
   (`apps/api/src/modules/hr/attendance/day-records/attendance-report.ts:35`). P3.0 moves both functions to
   `apps/api/src/shared/utils/csv.ts`; ATM's file and `apps/api/src/platform/audit/audit.export.ts` re-export them, so
   no other import changes. *Rejected:* a module copy, a second place to fix a security rule. **Built in P3.0**
   (2026-12-22): the guard is `csv.ts:16-19` and the escaping `:22-25`, both widened in P3.7 (§8.4). Nothing else moved:
   HR's applicants export keeps its private escaping
   (`apps/api/src/modules/hr/recruitment/applicants/applicant.service.ts:84`), and two of HR's exports pass no guard,
   which design §22's P3.0 entry reports.
9. **A registry for OD-28.3.** Design §3.6's registry table has no row for "does a live RFQ cite this PR?", although
   OD-28.3 asks it and `purchase-requests` may not import `rfqs`. P3 adds the row: `purchase-requests` owns the
   registry, `rfqs` registers (§7.8), in the shape of the item lock (`catalog/items/item-unit-lock.ts:22`). The graph
   stays a DAG. *Rejected:* an RFQ writing the PR it cites, against design §2.5's "without claiming them".

**B. Changes to the plan of record**

10. **The export is built in memory, at `GET /rfqs/:id/comparison/export`.** Design §11.7 streams a cursor with
    `streamRows` (`apps/api/src/shared/utils/stream-rows.ts:28-45`) and design §14.5 puts the report under `/reports`.
    The comparison is derived and bounded, 100 lines by 20 quotations, so there is no cursor to stream, and the reports
    router is P5's (OD-79). *Rejected:* a cursor over quotations with a join per row; a router for one report.
11. **A second live offer answers 409 `ADMINISTRATION_DUPLICATE`.** Design §2.1 keeps that code for master rows and
    design §5.15 names no answer for `ux_rfq_supplier`. The code's meaning, "a live row already holds this", fits, and
    its doc comment (`errors/index.ts:921-931`) gains a sentence. *Rejected:* a new code for one index.
12. **A quotation has an `adjustment`.** Design §2.5 gives it no field for anything between its lines and its tax, and
    OD-29 leaves the rounding step open. Without one, a paper that charges a net 100.00 for three pieces, or adds a
    delivery charge, could be recorded only with a false figure. P3 adds one signed amount per quotation (§6.2). It
    could cover a typing mistake too, so it never goes without a note. *Rejected:* a tolerance on the total, which hides
    such a mistake in silence and has no place for a charge.
13. **Test hooks sit before the transaction.** New points join `AdministrationHookPoint` (`shared/test-hooks.ts:12-21`)
    and run after the reads and before `unitOfWork`, the file's own rule. *Rejected:* a hook inside the transaction,
    which holds its locks while the rival waits. P3.6's three are the award's, the withdrawal's of a quotation and the
    signed copy's, which is one conditional write and opens none (2026-12-22).
14. **Two sets say when an RFQ "cites" a PR.** Design §4.2.3 counts `awarded` as live "without a PO yet". With no PO in
    P3 and `awarded` final, a PR whose need had gone could then not be cancelled until P4. The queue's hint and the item
    lock use `RFQ_CITES_LINES`, which includes `awarded`; the PR's cancel uses `RFQ_HOLDS_PR`, which does not (§7.4;
    P3Q-4). *Rejected:* one set for both, which would either block that cancel or drop awarded RFQs from the hint.
15. **The RFQ's file authorizer reads the RFQ's status.** Design §11.4 ("Generic file paths") rules that out: an
    authorizer cannot see the slot, and it would refuse the replace of a `blocked` file after a freeze. P2's reads the
    status all the same (`procurement/purchase-requests/purchase-request-files.ts:157-180`), and P3's does too: once an
    RFQ has ended, `.edit` with the platform's file keys no longer changes its files through `/platform/files`. The slot
    stays the endpoint's check. An authorizer is given the RFQ's id and not the file
    (`apps/api/src/platform/files/file-authorizers.ts:51-55`), so **three exposures remain, and are accepted**. The
    first two: while the RFQ is `evaluating`, `.edit` with those keys can change a healthy quotation file, and while it
    is `awarded`, `.award` with them can change a quotation file as well as the signed copy. No module bundle holds a
    platform file key and Files audits each such act. Before the award it can stop an offer from being chosen and lower
    the count, but it spares nobody a written reason, since the price to beat stays (Terms); after it, the award does
    not move (§7.6). The third (found at P3's close, 2026-12-23) is of the type and the size: Files' own edit moves a
    file to another category without asking that category's rules
    (`apps/api/src/platform/files/file.service.ts:567-570`). So while the RFQ is `issued`, `.edit` with `file.create`
    and `file.edit` can file one the quotations' category refuses, move it in, and see it back a quotation, since the
    check before linking asks for the category and not for its rules again. And a file moved out takes its next version,
    on the module's own route too, by the rules of the category it went to, as the signed copy would. The fix belongs to
    Files.
    *Rejected:* keys alone, which leave an ended RFQ's files open to every `.edit` holder with those keys; an entity
    type of its own for quotation files, the only full closure, which is a design revision (design §11.4).
16. **`ix_supplier_received` is not created.** Design §2.5 lists it for a supplier's history, which only supplier
    evaluation reads (OD-13, P8). *Rejected:* creating it now, an index every quotation write pays for and nothing
    reads; creating it later costs one index build and no migration.
17. **The policy has a topic and `update` audit rows of its own.** Design §9.2 and §10.2 give it neither, because a
    setting is saved as `settingChanged` on `platform.setting`. As a record (item 4) it is an audited entity, and the
    registry's completeness spec wants a topic or a written exclusion for each one
    (`apps/api/src/platform/realtime/realtime-registry.spec.ts:104-108`). *Rejected:* an exclusion, which would leave a
    second open policy page stale.
18. **A file's state is read by id, in the system's name.** Design §11.5 reads it with `list`, then `getById`, as P2
    does to display it (`procurement/purchase-requests/purchase-request-files.ts:363-406`). Both ask the authorizer in
    the caller's name; an authorizer slower than 200 ms denies (`apps/api/src/platform/files/file-authorizers.ts:66`),
    and P2 answers any error as "not available". In P3 that state decides an award, which stores it for good. P3.0 adds
    `fileService.statesOf(ids)`, a sibling of `uploadedAtOf` (`apps/api/src/platform/files/file.service.ts:418-425`):
    per file its entity, category, `isLatest`, `status` and `scanStatus`, and the four facts a link stores beside the
    id, `originalName`, `mime`, `size` and `uploadedAt`, but nothing that opens its content; an id with no live row is
    missing from the answer, so its file is unavailable. The module calls it wherever P3 judges, links or shows a file
    of an RFQ, after authorizing the caller on the RFQ. A lookup that fails fails the request; it never drops an offer.
    *Rejected:* P2's shape, which would turn a slow moment into a wrong award. **Built in P3.0** (2026-12-22,
    `file.service.ts:437-439`): an archived file and a replaced version are in the answer, as their `status` and
    `isLatest` say, and only a deleted or unknown id is missing. An id that is not an ObjectId throws, as in
    `uploadedAtOf`.

**C. Pins that moved, with no effect on the plan.** The design's counts of navigation rows, declared settings, dynamic
audit sites and notice routes have grown; §12.3 gives today's. The partial-unique precedent of design §2.5 is now at
`apps/api/src/modules/gold/keys/key-handover.model.ts:55-62`, whose filter also types the id. P2 shipped four events
without `.closed` (`modules/administration.ts:323-331`), which comes with P4. CI is five jobs, the last passing only
when the others all pass (`.github/workflows/ci.yml:214-216`, PX-3).

### 1.5 Corrections to the frozen text

P3 settles twenty contradictions or slips in the design, C1 to C20. The design files are not edited, as P2's re-detail
did not edit them: design §22's entry for this re-detail lists each one with P3's reading of it.

## 2. Questions for the owner

Seven business questions arose. The owner answered the first five on 2026-12-22, each with its recommendation: «yes work
with your recommendations» (design §16.12). The design review raised P3Q-6 and P3Q-7. They were put to the owner with
the review's result and answered the same day, each with its recommendation too: «Do your recommendation».

| # | Question, and why it was asked | Answered: the recommendation | Rejected |
|---|---|---|---|
| P3Q-1 | How many quotations must be in hand before a supplier is chosen, and does the number depend on the amount? OD-23 A was adopted "numbers from the owner", and none had been given | (a) One rule for any amount: at least three valid quotations, or a written reason. The policy page changes the number and adds bands later, without code; P3.5 seeds it (§6.3) | (b) Bands by value from the start: nobody has named the amounts that separate them. (c) Always three, no exception: a purchase with one possible supplier could not be awarded |
| P3Q-2 | Does one purchasing department buy for every branch, or do some branches buy for themselves today? OD-22 A was adopted "unless branches buy locally today", and nobody had said | (a) One department buys for all: the officer's and manager's roles are given at organization scope (§9.3), and one RFQ may combine lines from several branches. In the code, only the audiences of two notices depend on it (§11) | (b) Each branch for itself, the same roles given per branch: no RFQ could combine two branches' needs. (c) Central, with local buying under an amount: a second path to build and to audit (M) |
| P3Q-3 | (a) Whose signatures appear on the two papers? (b) What is the award sheet called? (c) Who maintains the signatories' names? For (c), OD-59's (i) had been adopted: `setting.edit` holders, on the generic settings screen | (a) The request: «مسؤول المشتريات» and «مدير المشتريات»; the award sheet: those two and «مدير الشئون الإدارية». (b) «محضر ترسية عروض الأسعار». (c) (ii), the holders of `administrationProcurementPolicy.manage`, on the policy page, in place of (i) (§8.3) | (c) (i): a key that opens every setting in the system. Fleet has left it for its own page's key (`apps/api/src/modules/fleet/settings/fleet-settings.service.ts:1-8`) |
| P3Q-4 | OD-28.3 refuses to cancel a PR while a live RFQ cites it. Is an awarded RFQ still live for this rule? An award is final (OD-26 A), and P3 has no purchase order | (a) No: only a draft, issued or evaluating RFQ blocks the cancel (`RFQ_HOLDS_PR`, §7.4). After the award the procurement manager may cancel the PR, and P4, which claims only lines in `PR_SOURCEABLE`, refuses to order its lines | (b) Yes, until a purchase order exists: a need that disappears after the award would stay approved with no way out until P4 |
| P3Q-5 | Are the RFQ and policy roles given to people in production before P4 ships purchase orders? PRQ-3's answer gives no PR role in production before then, and an RFQ starts from an approved PR | (a) No, as for PRQ-3: staging only until P4. The bundles exist (§9.3), and nobody is given them in production | (b) Yes, with the PR roles too, purchase orders staying on paper: P4 would then have to take over awards made before it |

### P3Q-6: are suppliers' offers confidential inside the company (answered)

- **Question.** May everyone who can open an RFQ see the suppliers' prices and quotation files as soon as they are
  recorded, with no record of who opened a file?
- **Evidence.** OD-73 was adopted as "A; C if bids are confidential", and nobody has said whether they are. C writes one
  audited row per file opened; it hides no price. Hiding prices until bidding closes is none of OD-73's options and
  would be a design revision.
- **Answered: the recommendation**, built in P3.4: (a), they are not confidential. Every holder of
  `administrationRfq.view` sees prices and opens files from the moment they are recorded, and a file read is not logged.
- **Rejected.** (b) C: one hook on one route (design §11.5). Added later, it leaves the earlier reads unlogged.

### P3Q-7: does the minimum count quotations on the whole RFQ or on each line (answered)

- **Question.** For P3Q-1's three quotations, is it enough that three suppliers answered the RFQ, or must each awarded
  line have three offers?
- **Evidence.** P3Q-1 did not say. Counted on the RFQ, three suppliers who each quote one different line of a three-line
  RFQ meet the minimum: no reason is asked for a shortfall, nor for a price, each line's only offer being its lowest.
- **Answered: the recommendation**, built in P3.6: (a), on the whole RFQ, since OD-23 A judges one
  awarded total against one band. The award dialog marks a line that has a single valid offer.
- **Rejected.** (b) On each awarded line, the stricter control: one supplier who leaves a line out then costs the
  award a written reason. It is one rule in `judgeAward` and the dialog's count; earlier awards keep theirs (§6.1).

## 3. Delivery plan: pull requests

Twelve code pull requests follow the docs pull request that carries this re-detail: one prerequisite in shared code,
eight API slices, three web slices (OD-81 A). Each API slice carries its contracts and tests, and its web follows. P3.0,
a cross-cutting prerequisite, is "never mixed with module code" (design §18.4), and since it changes `platform/files` it
needs a second reviewer (`CONTRIBUTING.md:58-60`). Design §18.4 cuts a phase by feature; the RFQ feature is too large
for one pull request, so it is cut by act, over P3.2, P3.3, P3.6, P3.7 and P3.8.

| Pull request | Content | Depends on | Size (lines) |
|---|---|---|---|
| **P3.0** shared code P3 needs | PC-5: a list's export sends `X-Active-Branch`, and every download throws a refusal's own code and message (§1.4 item 7); the CSV helpers in `shared/utils/csv.ts` (item 8); Files' read of files' states and link facts by id (item 18) | — | ~300 |
| **P3.1** the queue | `GET /purchase-requests/awaiting-sourcing`, the sourceable-lines read the RFQ feature calls | — | ~350 |
| **P3.2** RFQ drafts | Contracts, model, indexes, the whole transition table; create, edit, cancel a draft, list, detail; three keys and their page; the `administration.rfq` topic; the citation registry with its registrant, the queue's hint and the PR cancel's `cited` refusal; the item lock; bundles | P3.1 | ~1,400 |
| **P3.3** issue and the request paper | RF2 with the counter, RF3; the cancel after the issue, RF6 and RF7; the signatory settings; `POST /rfqs/:id/print` for the request; the events `administration.rfq.issued` and `.cancelled` | P3.2 | ~1,000 |
| **P3.4** quotations | The model and its unique indexes; the `administration-quotations` category and the `rfq` file authorizer; upload, record, edit, replace the file, withdraw, list, bytes; the settlement of quotations by a cancel; the `administration.quotation` topic; the race hooks | P3.0, P3.3 | ~1,300 |
| **P3.5** the policy | The record with its seeded band; its key and page; `GET` and `PATCH /procurement-policy`; the signatories' route, over P3.3's settings; the topic; the bundle | P3.3 | ~600 |
| **P3.6** comparison and award | The comparison; RF4; `.award`; the award sheet, its signed copy and the authorizer's `.award` clause; the event `.awarded` | P3.4, P3.5 | ~1,250 |
| **P3.7** the export | `administrationRfq.export` and the comparison's CSV | P3.6 | ~300 |
| **P3.8** notices | PRQ-2 (a)'s audience; two templates; the overdue reminder; the RFQ's entry in `ENTITY_ROUTES` | P3.6, P3.W1 | ~400 |
| **P3.W1** RFQ screens | The queue page, the register, the record, the draft editor, the issue, close and cancel dialogs, `SupplierPicker`, the letterhead and the request paper, the navigation row and tile | P3.3 | ~1,400 |
| **P3.W2** quotations and award | The quotation editor and file, the comparison, the award dialog, the award sheet, the signed copy, the export button; the minimum and the counts in the issue and close dialogs | P3.6, P3.7, P3.W1 | ~1,300 |
| **P3.W3** the policy page | The bands editor, the signatories' card, the page's navigation row and tile | P3.5, P3.W1 | ~500 |

- P3.8 waits for P3.W1 because every route in `ENTITY_ROUTES` is one the client declares
  (`platform/notification-target.ts:39-72`; design §13.4 rule 4).
- All twelve slices pass CONTRIBUTING's 500 changed lines (`CONTRIBUTING.md:53`), though P3.0, P3.1, P3.7, P3.8 and
  P3.W3 were planned at 500 or fewer: their tests take them over (seven here until 2026-12-23, then ten). A feature's
  coupled files travel together (design §18.4), and each pull request was to say which files hold it together. Only #964
  names them; from #963 on each states its size, and all but #965 say what made it so large or keeps it one.
- Every pull request states its rollback note (RK-30), and adds its CHANGELOG bullet and its "built" entry to design
  §22, which names the pins it moved (§12.3). A table of those pins and the CI minutes were asked for in each one's text
  too; those before #964 leave both out, and design §22's closing entry records every one's minutes.
- **As merged** (2026-12-23): P3.0 #952, P3.1 #951, P3.2 #956, P3.3 #958, P3.4 #963, P3.5 #961, P3.6 #965, P3.7 #967,
  P3.8 #970, P3.W1 #964, P3.W2 #982, P3.W3 #973, which came before P3.W2. Outside the twelve, #966 carried to the
  purchase request's screens what P3.W1's review had found in its own.

**Which slices come together.** Design §18.4's couplings that P3 meets: a topic with its web invalidation row; a
notice with its template, the seed's coverage and, where it opens a record, its route; a setting with the inventory
pin, the settings page's pins and its department; a navigation row with its three counts; an error word with
`errors.spec.ts`; a paper with the print-window and Latin-figures censuses.

## 4. API endpoints

All paths are under `/api/v1/administration`. Literal segments are declared before `/:id`, as the purchase-request
router declares its own.

### 4.1 Routes

| Method and path | Gate | Body or query | Slice |
|---|---|---|---|
| `GET /purchase-requests/awaiting-sourcing` | `administrationPurchaseRequest.view` | `page`, `pageSize` (default 50) | P3.1; its hints P3.2 |
| `GET /rfqs` | `administrationRfq.view` | `status` (comma list), `search` (the start of the number, or any part of the subject), `page`, `pageSize` (default 25); newest first | P3.2 |
| `GET /rfqs/:id` | `.view` | — | P3.2 |
| `POST /rfqs` | `.create` | `{ subject?, notes?, lines: [{ sources: [{ purchaseRequestId, prLineId, qty }], notes? }] }` | P3.2 |
| `PATCH /rfqs/:id` | `.edit` | `{ version, subject?, notes?, responseDueAt?, supplierIds?, lines? }` | P3.2 |
| `POST /rfqs/:id/cancel` | `.edit` | `{ version, reason? }` | P3.2 a draft; P3.3 after issue |
| `POST /rfqs/:id/issue` | `.create` (design §5.5) | `{ version }` | P3.3 |
| `POST /rfqs/:id/close-bidding` | `.edit` | `{ version }` | P3.3 |
| `POST /rfqs/:id/print` | `.view` | `{ kind: 'request', supplierId }` or `{ kind: 'awardSheet' }` | P3.3, P3.6 |
| `GET /rfqs/:id/quotations` | `.view` | — (not paged: at most 20 live and the withdrawn ones) | P3.4 |
| `POST /rfqs/:id/quotations/file` | `.edit` | multipart, one `file` | P3.4 |
| `POST /rfqs/:id/quotations` | `.edit` | `{ supplierId, supplierQuoteRef?, validUntil, currency, deliveryTerms?, paymentTerms?, adjustment?, tax, total, notes?, fileId, lines: [{ rfqLineId, offeredQty, unitPrice, leadTimeDays?, notes? }] }` | P3.4 |
| `PATCH /rfqs/:id/quotations/:quotationId` | `.edit` | `{ version, … }`, the same fields but `supplierId` and `fileId`, each optional | P3.4 |
| `POST /rfqs/:id/quotations/:quotationId/file` | `.edit` | multipart, one `file` and `version` | P3.4 |
| `GET /rfqs/:id/quotations/:quotationId/file` | `.view` | the bytes, `inline`, `private, no-store` | P3.4 |
| `POST /rfqs/:id/quotations/:quotationId/withdraw` | `.edit` | `{ version, reason? }` | P3.4 |
| `GET /rfqs/:id/comparison` | `.view` | — | P3.6 |
| `POST /rfqs/:id/award` | `.award` | `{ version, selections: [{ lineId, quotationId, justification? }], shortfallReason? }` | P3.6 |
| `POST`, `DELETE`, `GET /rfqs/:id/award-signed-copy` | `.award` to write, `.view` to read | multipart with `version`; `?version=`; the bytes | P3.6 |
| `GET /rfqs/:id/comparison/export` | `.export` | — ; `text/csv` | P3.7 |
| `GET`, `PATCH /procurement-policy` | `administrationProcurementPolicy.manage` at organization scope, both | `{ version, quotationBands: [{ upTo, minimumQuotations }] }`; both answer the bands, the version and the signatories in force (what the `PATCH` answers was not stated until 2026-12-22) | P3.5 |
| `PATCH /procurement-policy/signatories` | the same | `{ signatories: [{ role, title?, name? }] }`: only what the user changed, each role at most once and with one of the two at least; answers 204 | P3.5 |

- Money on the wire is in pounds with at most two decimals; it is stored in piasters (§6.2).
- **An RFQ's edit judges the lists it sends**, whole, each entry kept from before included. A list left out is kept and
  not judged; only its snapshots are rewritten, so an item, a supplier or a PR that ended since the draft does not stop
  the officer from saving the subject, and the issue reads both lists again. *Stated in P3.2 (2026-12-22).*
- **Both document edits are partial**, as the PR's is (`modules/administration-procurement.ts:513-544`): a field left
  out is kept, `null` clears one that may be empty, and `lines` or `supplierIds` replaces the whole list. Line ids are
  given anew, since nothing names an RFQ's before its issue or a quotation's before the award. A quotation's rules
  (§4.4) judge it as the edit leaves it, so a stored `adjustment` cannot lose its note.
- A quotation has two version numbers around it: `version` in a quotation's body is the quotation's own `__v`; the
  touch-write does not check the RFQ's, so two officers may record two suppliers' offers at once.
- No route deletes an RFQ or a quotation. The one `DELETE` removes the signed copy's link.

### 4.2 What each write checks, in order

The order is the purchase requests' (`procurement/purchase-requests/purchase-request.service.ts:1-38`):

1. The route's key, then the body's schema (400).
2. The RFQ, loaded through `scopeSelector(ctx, <the route's key>)`; a miss is 404. The key must then reach the RFQ's
   branch (`keyReachesBranch`), else 403: a department or section grant reads its branch's RFQs and writes none, as on a
   warehouse (`warehouses/warehouses/warehouse.service.ts:239-242`).
3. For an act on a quotation, the quotation, looked up under that RFQ; a miss is 404.
4. The RFQ's status, then the quotation's (the table below): 422 `ADMINISTRATION_INVALID_TRANSITION`, whose detail is
   `status` · the current status of the document that refused. The two machines share no status word, so the code also
   names the document.
5. The version, where the body has one: 409 `STALE_DOCUMENT`.
6. The reason, where the act needs one: 422 `ADMINISTRATION_REASON_REQUIRED`.
7. The act's rules (§4.4), every failed one reported at once. An answer carries one code, so an RFQ's source problems
   come first, all of them, and then the retired items and suppliers, all of them (P3.2, 2026-12-22). A recording's
   rules come first too, all of them, and then the one 409 of a second live quotation (P3.4, 2026-12-22).
8. `ensureCollection()` (§7.3), then the test hook, then the write. A write that matches nothing re-reads what steps 2
   and 3 read and answers in the order of steps 4 and 5, as `cancelMiss` does.
9. After the commit, in this order: the audit rows, the branch signal, the notices (best effort), the event.
10. The answer, as `.view` reads it, or 204 when the caller cannot read it
    (`procurement/purchase-requests/purchase-request.controller.ts:143-153`).

| Write | The RFQ is | The quotation is | `version` is | Answers |
|---|---|---|---|---|
| edit, issue | `draft` | — | the RFQ's | the RFQ's detail |
| close bidding | `issued` | — | the RFQ's | the same |
| award | `evaluating` | judged by §7.5 | the RFQ's | the same |
| cancel | `draft`, `issued`, `evaluating` | — | the RFQ's | the same |
| signed copy: upload, withdraw | `awarded` | — | the RFQ's | the same |
| upload a quotation's file | `issued` | — | none | `{ fileId, fileName, mime, size }` |
| record a quotation | `issued` | — | none | the quotation |
| edit a quotation | `issued` | `received` | the quotation's | the same |
| replace its file | `issued`; or `evaluating`, when the current file is `blocked` | `received` | the quotation's | the same |
| withdraw it | `issued`, `evaluating` | `received` | the quotation's | the same |

| Write | Class | Beyond the common order |
|---|---|---|
| **Create** (RF1) | — | The creator's placement first: the login names a current employee placed in an open department copy of an open branch, else the same refusals as a PR's create. The branch is that copy's: 403 unless `.create` reaches it, then 400 `OUT_OF_REACH` when the top bar's choice leaves it out, through `narrowToBranch`, as the purchase request's and the warehouse's creates answer (`procurement/purchase-requests/purchase-request.service.ts:496-503`; `warehouses/warehouses/warehouse.service.ts:187-194`). *Rejected:* filing it with no refusal, a draft its creator's own register would then hide. Then the sources and items (§4.4). Snapshots from `itemSnapsOf` and the PR's number. Audit `create`. |
| **Edit** | V | `writeConditions` = draft. At most 20 suppliers, none twice, each active. Audit `update` with the changed fields, none if nothing changed. |
| **Issue** (RF2) | T | The draft is complete (§4.4) and its sources and suppliers are read again. `ensureCounter` runs before the transaction and lifts the counter row to its floor; `nextNumber` is the transaction's first write; then the RFQ, filtered on `{ _id, status: 'draft', __v }`, gets its number, `businessDate`, `issuedAt`, `issuedByUserId`, fresh snapshots and the signatories. Audit `statusChange` with `number`. Event `.issued`. |
| **Close bidding** (RF3) | C | Refused before `responseDueAt`. Stamps `biddingClosedAt` and its person. Audit `statusChange`. Notice (§11). |
| **Upload a quotation's file** | — | Judged before a byte is stored. Filed under the RFQ in the quotations category. No module audit row: Files writes its own `create` (`apps/api/src/platform/files/file.service.ts:241-255`), and the recording audits the link. If bidding closes meanwhile, the file stays unrecorded (§4.3). When Files refuses, the RFQ is judged again first: a cancel that landed since the judgement makes the authorizer refuse, and is answered as the RFQ's status, 422, not as the authorizer's 403 (stated in P3.4, 2026-12-22). |
| **Record a quotation** (Q1) | T | The rules of §4.4, the file's check (§4.3), then the touch-write on `status: 'issued'`, then the insert. A unique index's refusal becomes 409 outside the transaction, as ATM's plan does. Audit `create` on the quotation. |
| **Edit a quotation** | T | The touch-write on `issued`, then the quotation filtered on `{ status: 'received', __v }`. Audit `update`, none if no fact changed; its signal goes all the same, since the RFQ's version is raised (stated in P3.4, 2026-12-22). |
| **Replace a quotation's file** | T | The new version is stored first. Then the touch-write, filtered on the exact status the check read, so a close that lands between them makes a healthy file's replace miss, answered `frozen`; then the link, filtered on `{ status: 'received', __v }`, which keeps the file the check judged. If either misses, the version stays as history and the next replace starts from the group's latest (design §11.4). A blocked file's replace that a close overtook is answered 409, since the act is still allowed. The group's latest is read through Files' version list, under the authorizer's read rule, so in that one case a caller without `.view` is refused (stated in P3.4, 2026-12-22). A file archived or deleted in Files, or whose group's latest is, takes no new version: `fileUnavailable`, before anything reaches Files (corrected in P3.4, 2026-12-22: Files' own refusals, a 422 without a field and a 404, answered it). When Files refuses, the act is judged again first, as an upload's RFQ is. Files' authorizer has written its own `permissionDenied` row by then, which this accepts: it is the platform's, on a race of moments. Audit `update`, field `quotationFile`. |
| **Withdraw** (Q2) | T | The touch-write on `issued` or `evaluating`, then the quotation. Audit `statusChange` with `reason`. |
| **Award** (RF4) | T | §7.5's rules, computed from a fresh read; then the RFQ on `{ status: 'evaluating', __v }`, then every `received` quotation to `selected` or `notSelected`, whose matched counts must equal the ids read inside the transaction. Any quotation act since the read has raised `__v`, so the award answers 409 instead of awarding on stale offers. Audit `statusChange` on the RFQ (`quotationIds`, the justifications, `shortfallReason`) and on each quotation. Event `.awarded`. |
| **Cancel** (RF5; RF6, RF7) | T; C in P3.3 | A draft needs no reason and tells nobody. After the issue: a reason, the RFQ first, then every `received` quotation to `notSelected`. Audit `cancel` with `reason`, one `statusChange` per quotation. Event `.cancelled`. P3.3 ships it as one write (C), since no quotation can exist yet; P3.4 adds the settlement. A draft's cancel is that same write from P3.3 on, so the one an issue overtakes is answered 409, and asked again it needs its reason (stated in P3.3, 2026-12-22). From P3.4 every cancel is the one transaction, a draft's too, whose settlement finds no quotation (corrected in P3.4, 2026-12-22: a draft's stood here as C). |
| **The signed copy** | C | A first upload links or is soft-deleted; a later one is a new version from the group's latest; a withdrawal unlinks, then soft-deletes. The link write raises `__v` (C20), as the purchase requests' does (`procurement/purchase-requests/purchase-request.repository.ts:393`), and the answer carries the new version. Audit `update`, field `signedCopy`. A copy archived or deleted in Files since takes no version, so the next upload is a file of its own; and when Files refuses, the act is judged again first, as a quotation's upload is (both stated in P3.6, 2026-12-22). When the copy filed is not its group's latest, the latest is found with `.view` added to the caller's permissions for that one read: Files lists versions to whoever may read the RFQ, and `.award` need not (corrected in P3.6's review, 2026-12-23: that upload answered 404 to an awarder without `.view`). |
| **The policy** | V | `assertAdministrationOrgAuthority`, so the key must be held at organization scope and a delegate is refused (`shared/org-authority.ts:28`); then the version. Audit `update` with the bands before and after. A save that changes none writes nothing, so the version stays and no other holder's open page goes stale (in P3.5's review, 2026-12-22; as built it raised the version and told nobody). |
| **The signatories** | — | The policy's authority check, then the settings' writes and the policy's signal (§8.3). |
| **A PR's cancel** (changed) | as built | One more rule after `cancelProblem` (`procurement/purchase-requests/purchase-request.service.ts:865`): §7.8. Its filter does not change. |

### 4.3 Files

- **Two purposes, one entity.** Quotation files and the award's signed copy are filed under `administration/rfq/<id>`
  (design §11.4), in the categories `administration-quotations` and `administration-signed-papers` (§8.1). `quotation`
  registers no authorizer (design §11.3).
- **The authorizer** `rfq`, in the shape of `procurement/purchase-requests/purchase-request-files.ts:107-180`. Read:
  whoever the record's own read answers. Write: `.edit` reaching the RFQ while it is `issued` or `evaluating`; from P3.6
  also `.award` reaching it while it is `awarded`. It is the second line, with the gaps §1.4 item 15 accepts. The
  endpoint checks the slot first: it takes a file while `evaluating` only to replace a `blocked` one, and no quotation
  file at all once the RFQ has ended (OD-26 A).
- **The check before linking a quotation's file** (design §11.4), on the state §1.4 item 18 reads: the file belongs to
  this RFQ, is in the quotations category, is the latest version, is active and is not `blocked`. A pending scan passes
  (OD-76 A). Then `quotationFile` takes its name, type, size and upload time from that same answer, never from the body.
- **A file that goes bad later**, found `blocked`, or archived or deleted through Files, makes its quotation not valid,
  unless the RFQ is already awarded (Terms, §7.6). A blocked file is replaced (§4.2). Files refuses to replace an
  archived one (`apps/api/src/platform/files/file.service.ts:278-280`) and finds no deleted one, so `replaceFile` is
  then disabled and refused with `fileUnavailable` (§4.4): the file is restored there, or the quotation is withdrawn
  and, while the RFQ is `issued`, recorded again. The web has no screen that restores a file, only the API's route
  (`apps/api/src/platform/files/file.routes.ts:144`), so the record's card names the second way alone (P3.W2,
  2026-12-23).
- **Bytes** go out through `readEntityOwnedBuffer`, which keeps the scan gate and needs no platform file key, as the
  purchase requests' do (`procurement/purchase-requests/purchase-request.controller.ts:224-237`).
- **An upload never recorded** stays under the RFQ, readable by its readers (design §11.4). Nothing sweeps it.

### 4.4 Refusals and available actions

No new error code is needed. `ADMINISTRATION_TRANSITION_BLOCKED` carries one detail per failed rule, `field` and `code`
naming it, and its doc comment (`errors/index.ts:991-1017`) gains these lists.

| Act | When | Status · code | `field` · `code` |
|---|---|---|---|
| create | the login names no employee; no open placement; branch and department disagree | 422 `ADMINISTRATION_TRANSITION_BLOCKED` | `requester` · `noEmployee`, `unplaced`, `placementMismatch`, the PR create's words |
| create | an employee who has left | 422 `ADMINISTRATION_EMPLOYEE_EXITED` | `requester` · `exited` |
| create | the top bar's choice leaves the creator's branch out | 400 `VALIDATION_FAILED` | `branchId` · `OUT_OF_REACH` |
| create, edit, issue | a source named anew outside the caller's reach (§7.7); a PR not in `PR_SOURCEABLE`, or without that line | 422 `…_TRANSITION_BLOCKED` | `lines.<i>.sources.<j>` · `notSourceable` |
| create, edit, issue | more than the line's sourceable quantity | 422 the same | `lines.<i>.sources.<j>.qty` · `qtyTooLarge` |
| create, edit | one PR line cited twice in the RFQ | 422 the same | `lines.<i>.sources.<j>` · `duplicateSource` |
| create, edit | a line's sources name different items | 422 the same | `lines.<i>.sources` · `mixedItems` |
| create, edit, issue | a retired item or supplier named, or retired since the draft | 422 `ADMINISTRATION_REFERENCE_INACTIVE` | `supplierIds.<i>` or `lines.<i>.itemId` · `inactive` |
| edit | more than 20 suppliers, one twice, or a response time that names no instant; an unknown supplier | 400, the body's schema; 404 `NOT_FOUND`, as a PR's unknown item | — |
| issue | no line, no supplier, no subject, no response time, or one already past | 422 `…_TRANSITION_BLOCKED` | `lines` · `noLines`; `supplierIds` · `noSuppliers`; `subject` · `missing`; `responseDueAt` · `missing` or `notFuture` |
| close bidding | before the response time | 422 `…_TRANSITION_BLOCKED` | `responseDueAt` · `notReached` |
| record | a supplier not invited | 422 the same | `supplierId` · `notInvited` |
| record, edit | an unknown RFQ line, one offered twice, or more than was asked | 422 the same | `lines.<i>.rfqLineId` · `unknownLine`, `duplicateLine`; `lines.<i>.offeredQty` · `qtyTooLarge` |
| record, edit | the lines, the adjustment and the tax do not make the total; a line's total, or the sum, is above `MONEY_MAX_AMOUNT`; an adjustment has no note | 422 the same | `total` · `mismatch`; `lines.<i>.unitPrice` or `total` · `tooLarge`; `notes` · `required` |
| record | the file is another record's, another category's, or not the latest; it is archived or deleted; it is blocked | 422 the same | `fileId` · `wrongFile`, `fileUnavailable`, `fileBlocked` |
| replace | the RFQ is `evaluating` and the current file is not blocked | 422 the same | `quotationFile` · `frozen` |
| replace | the current file, or the latest of its group, is archived or deleted (added in P3.4, 2026-12-22) | 422 the same | `quotationFile` · `fileUnavailable` |
| upload, replace | the body is not one file under `file`: another part name, two files, or no readable multipart (added in P3.4, 2026-12-22); or the file is empty (added 2026-12-28, P5.9) | 400 `VALIDATION_FAILED` | `file` · `REQUIRED`, `INVALID` |
| record | the supplier already has a live quotation; the file already backs one | 409 `ADMINISTRATION_DUPLICATE` | `supplierId`, `fileId` |
| award | no selection; an unknown or repeated line | 422 `…_TRANSITION_BLOCKED` | `selections` · `empty`; `selections.<i>.lineId` · `unknownLine`, `duplicateLine` |
| award | the quotation is not this RFQ's or not `received`; has no offer for the line; is not valid (Terms) | 422 the same | `selections.<i>.quotationId` · `notReceived`, `noOffer`; `expired`, `fileUnavailable`, `fileBlocked`, `supplierInactive` |
| award | a source of the line can no longer be bought | 422 the same | `selections.<i>.lineId` · `notSourceable` |
| award | not the lowest offer, and no justification | 422 the same | `selections.<i>.justification` · `required` |
| award | fewer valid quotations than the policy asks, and no reason | 422 the same | `shortfallReason` · `required` |
| signed copy: withdraw, read | the RFQ has none; to read, it was archived or deleted since (added in P3.6, 2026-12-22) | 404 `NOT_FOUND` | — |
| cancel after issue; withdraw | no reason | 422 `ADMINISTRATION_REASON_REQUIRED` | `reason` · `required` |
| print | a paper this RFQ does not have now (§8.2); a supplier not invited | 422 `…_TRANSITION_BLOCKED` | `kind` · `notAvailable`; `supplierId` · `notInvited` |
| a PR's cancel | an RFQ in `RFQ_HOLDS_PR` cites it | 422 the same | `rfqs.<rfqId>` · `cited`, one per RFQ, `message` its number, or `draft` when it has none |

`message` carries the RFQ's number because the detail names a document, not a field of the form; the supplier's refusal
already carries an id that way (`procurement/suppliers/supplier-rules.ts:60-66`).

*Stated in P3.W2 (2026-12-23):* `lines.<i>` counts the lines the caller sent; an edit of a quotation sent without
`lines` is judged on the stored ones, which `<i>` then counts, so the editor places a refusal by whichever it was.
`selections.<i>` counts the choices in the order they were sent. Every code already had its sentence; what lacked one
was each detail, and `ADMINISTRATION_DUPLICATE`, whose shared sentence speaks of a name, a code or a barcode and does
not fit a quotation, is worded by its field.

**Available actions.** Each document's DTO carries `availableActions` (`modules/administration.ts:236-243`), judged on
the server. A reader who holds none of an act's keys does not see it; one whose key does not reach the RFQ sees it
disabled, `outOfReach`. An act joins the list in the slice that ships its route: `recordQuotation` in P3.4, `award` and
`signedCopy` in P3.6.

| Act | From | Key | Disabled reason beyond `outOfReach` |
|---|---|---|---|
| RFQ `edit` · `issue` | draft | `.edit` · `.create` | — |
| RFQ `recordQuotation` | issued | `.edit` | — |
| RFQ `closeBidding` | issued | `.edit` | `beforeDue` |
| RFQ `award` | evaluating | `.award` | — |
| RFQ `cancel` | draft, issued, evaluating | `.edit` | — |
| RFQ `signedCopy` | awarded | `.award` | — |
| Quotation `edit` | received, RFQ issued | `.edit` | — |
| Quotation `replaceFile` | received, RFQ issued, or evaluating with its file blocked | `.edit` | `fileUnavailable`, the linked file archived or deleted; that of its group's latest is read by the act alone (P3.4) |
| Quotation `withdraw` | received, RFQ issued or evaluating | `.edit` | — |

`recordQuotation` is an act of the RFQ and the other three are the quotation's own, so `replaceFile` may be offered
where `edit` is not: a blocked file while evaluating. The export of the comparison is in no list: its button asks for
its key (stated in P3.W2, 2026-12-23).

## 5. Contracts

| File | Adds | Slice |
|---|---|---|
| `modules/administration-procurement.ts` | `ADMINISTRATION_RFQ_STATUSES`, `ADMINISTRATION_QUOTATION_STATUSES`; the guard sets of §7.4; the act keys and reasons; the problem lists of §4.4 (`…_RFQ_SOURCE_PROBLEMS`, `…_RFQ_ISSUE_PROBLEMS`, `…_RFQ_CLOSE_PROBLEMS`, `…_RFQ_PRINT_PROBLEMS`, `…_QUOTATION_PROBLEMS`, `…_RFQ_AWARD_PROBLEMS`), and the two paper kinds of §8.2; `'cited'` in `ADMINISTRATION_PURCHASE_REQUEST_CANCEL_PROBLEMS` (`:460`) and its doc; the schemas of §4.1 and their DTOs (§6.6); the queue's row; the comparison; the schemas of the policy and of its signatories; `DEFAULT_QUOTATION_BANDS`; each file category's key, types and limit (§8.1), as the supplier papers' (`:111-126`); `ADMINISTRATION_QUOTATION_DUPLICATE_FIELDS`, the two fields of a recording's 409 (P3.4); `quotationTotals`, the one pure sum the server judges by and the form shows | P3.1 to P3.6 |
| `modules/administration.ts` | `'rfq'` in `ADMINISTRATION_DOCUMENT_KINDS` and `rfq: 'RFQ'` in the prefixes (`:84-91`); `'rfqLine'` in `ADMINISTRATION_ITEM_UNIT_LOCKS` (`:250`); three names in `AdministrationEvents` (`:323-331`) and their payload schemas; two in `AdministrationTemplates` (`:446-459`); `AdministrationSettingKeys`, the six signatory keys (§8.3) | P3.2, P3.3, P3.6, P3.8 |
| `events/catalog.ts` | the entity `rfq` and the action `awarded` («ترسية»), which the lexicon lacks; `issued` and `cancelled` exist (`:892-1046`); three catalog entries, `stable` with their emitters | P3.3, P3.6 |
| `errors/index.ts` | doc comments only: `ADMINISTRATION_DUPLICATE`, `ADMINISTRATION_REFERENCE_INACTIVE`, `ADMINISTRATION_TRANSITION_BLOCKED`, `ADMINISTRATION_ITEM_UNIT_LOCKED`; and `ADMINISTRATION_INVALID_TRANSITION`, whose status may be the RFQ's or the quotation's, and `ADMINISTRATION_REASON_REQUIRED` (P3.4, 2026-12-22) | with their acts |
| `platform/notification-target.ts` | `administration/rfq` → `/administration/rfqs/<id>` | P3.8 |

- Every schema is `.strict()` and built with the zod compatibility helpers (`zod3Number`, `integer`, `utf16Max`,
  `partialKeepAbsent`), which a spec requires of every contract since zod 4.
- Amounts use `MoneyAmountSchema` (`modules/hr-payroll-money.ts:135-141`), which refuses a third decimal and allows a
  negative, so each but `adjustment` adds `≥ 0`, as Operations does (`modules/operations.ts:665-667`). `currency` is
  `MoneyCurrencySchema` refined to `'EGP'` (OD-29 B).
- Bounds: 100 lines (`ADMINISTRATION_MAX_DOCUMENT_LINES`, `modules/administration.ts:228`) and 100 cited PR lines per
  RFQ; 20 suppliers; `subject` 200 characters, `supplierQuoteRef` 100, terms 500, notes 2,000, a reason or a
  justification 1,000; `leadTimeDays` 0 to 365; a quantity 1 to 1,000,000. An `offeredQty` goes to 100,000,000: one
  RFQ line may join 100 sources of 1,000,000 each, and what it asks for is the real limit, `qtyTooLarge` (corrected in
  P3.4, 2026-12-22: the bound of one request's line refused a whole offer of a merged one).

## 6. Data model

Three collections join `administrationModels` (`administration-indexes.ts:26-39`), each behind `collectionReady` (design
§15.3.2). Common fields, snapshot shapes and stamps are design §2.1's.

### 6.1 `administration_rfqs`

| Field | Shape and rule |
|---|---|
| `number`, `businessDate` | null until the issue; the number, and the Cairo date it was taken on |
| `status` | `draft`, `issued`, `evaluating`, `awarded`, `cancelled` |
| `branchId`, `branch` | the purchasing branch and its snapshot; the one scope field |
| `subject`, `notes`, `responseDueAt` | the officer's; the subject and the response time are required at the issue |
| `invitedSuppliers` | `{ supplierId, code, name }[]`, at most 20 |
| `lines` | `{ _id, sources: { purchaseRequestId, purchaseRequestNumber, prLineId, qty }[], itemId, itemCode, itemName, unitId, unitName, stockTracked, qty, notes }`; `qty` is the server's sum of the sources |
| `awards` | `{ rfqLineId, quotationId, quotationLineId, supplierId, justification }[]`, empty until the award |
| `awardedTotalMinor`, `currency`, `requiredQuotations`, `validQuotationIds`, `shortfallReason` | what the award was judged on, stored because a later change of the policy, a file or a supplier must not alter the record (design §12.7, frozen facts) |
| `invalidQuotations` | `{ quotationId, reasons }[]`, stored with them (added in P3.7, 2026-12-23): each live quotation that was not valid, with every reason that held, of `expired`, `fileUnavailable`, `fileBlocked` and `supplierInactive`; an infected file that was archived is the second and the third. Needed because nothing else says why an offer did not count: a file and a supplier change afterwards, and an exported or reprinted comparison would then say `not valid` beside an offer with no defect, or show a defect beside one that counted (§7.6) |
| `signatories`, `awardSignedCopy` | `{ role, title, name }[]`, the snapshot taken at the issue (§8.3); the signed sheet's link |
| stamps | `issued`, `biddingClosed`, `awarded`, `cancelled`, each `At` and `ByUserId`; `cancelReason` |

It stores no department (design §7.5), no approval field and no print counter. The creator is `createdBy`.

### 6.2 `administration_quotations`

| Field | Shape and rule |
|---|---|
| `rfqId`, `rfqNumber`, `branchId` | the RFQ's |
| `supplierId`, `supplier` | the snapshot: code, name, tax number, commercial register, address; from a builder the suppliers feature exports |
| `supplierQuoteRef`, `validUntil`, `deliveryTerms`, `paymentTerms`, `notes` | typed from the supplier's paper; `validUntil` is a Cairo date, required; a past one is accepted, since the record says what the paper says, and the offer is then expired from the start |
| `receivedAt`, `receivedByUserId` | the server's |
| `currency`, `taxMinor`, `totalMinor` | `EGP`; as printed on the paper |
| `adjustmentMinor` | signed, 0 by default: what the paper adds or takes off between its lines and its tax; not 0 only with `notes` that say what it is |
| `lines` | `{ _id, rfqLineId, offeredQty, unitPriceMinor, lineTotalMinor, leadTimeDays, notes }[]`, at least one |
| `quotationFile` | the `FileLink` of design §11.4, required |
| `status` | `received`, `selected`, `notSelected`, `withdrawn`; `withdrawnAt`, `withdrawnByUserId`, `withdrawReason`, `settledAt` |

- **The arithmetic.** `lineTotalMinor = scaleMinorUnits(unitPriceMinor, offeredQty)`, and the server refuses the
  quotation unless `sumMinorUnits(line totals) + adjustmentMinor + taxMinor = totalMinor`. Those helpers throw past a
  safe integer (`modules/hr-payroll-money.ts:101-109, 119-126`), which the bounds of §5 allow, so `quotationTotals`
  never lets one throw: it answers which line's total, or that the sum, is above `MONEY_MAX_AMOUNT`, and the server
  refuses it (§4.4). The client's line totals are never read.
- **What the officer types when the lines do not divide evenly.** Three pieces at a net 100.00 are typed at 33.33 each
  with an adjustment of 0.01. A discount printed for the whole paper is folded into the unit prices, and the piasters
  that leaves go in the adjustment. A delivery charge of 50.00 is an adjustment of 50.00. The form shows the difference
  that remains and never fills the adjustment in with it.
- **A partial offer** is a line with `offeredQty` below the RFQ line's quantity, or a missing line.

### 6.3 `administration_procurement_policies`

One document: `{ key: 'organization', quotationBands: { upToMinor, minimumQuotations }[], currency: 'EGP' }` and the
base fields. Bands ascend; the last has `upToMinor: null` and catches everything above; there are 1 to 10 of them, and a
minimum is 1 to 20. The seed inserts it if missing with `DEFAULT_QUOTATION_BANDS`, one open band with minimum 3 (P3Q-1),
and never touches it again. The award and the page read it through one function that ensures it first, so a failed seed
leaves no award without a rule. The default is nobody's act, so it names no user and leaves no audit row. P4 adds the
approval type per band beside `minimumQuotations`.

### 6.4 Indexes

| Collection | Index | Serves |
|---|---|---|
| `administration_rfqs` | `ux_number`, unique, partial on `{ number: { $type: 'string' } }` | the number; the counter's floor |
| | `ix_branch_status_created { branchId, status, createdAt: -1 }` | the register |
| | `ix_pr { 'lines.sources.purchaseRequestId' }` | the queue's hint, the PR cancel |
| `administration_quotations` | `ux_rfq_supplier { rfqId, supplierId }`, unique, partial on `{ status: { $in: <QUOTATION_LIVE> } }` | one live quotation per supplier per RFQ |
| | `ux_quotation_file { 'quotationFile.fileId' }`, unique, partial on the live statuses and `$type: 'objectId'` | one file, one live quotation |
| | `ix_rfq_status { rfqId, status }` | an RFQ's quotations |
| `administration_procurement_policies` | `ux_key { key }`, unique | the one row |

`$in` inside a partial filter has a precedent
(`apps/api/src/modules/hr/leave-management/leave-balances/leave-ledger.model.ts:56-63`), and both filters are built from
the guard set, not retyped (design §5.16, spec 8). The index spec wants every unique index partial on `isDeleted: false`
or in a named exemption set (`administration-indexes.spec.ts:149-254`). No route deletes a P3 row, so the design's
filters stand and the spec gives way: `ux_number` joins `NUMBER_UNIQUES`, `ux_key` joins `WHOLE_COLLECTION_UNIQUES`, and
a third set, of indexes live by status, names `ux_rfq_supplier` and `ux_quotation_file`, each with its reason.

### 6.5 Numbering

`RFQ-{YYYY}-{seq:6}` from the counter row `rfq:{YYYY}`, through `shared/document-number.ts` as it stands: the business
date and the series come from one instant (`:116-122`), and the floor from the highest number in `ux_number`
(`:142-162`). `ensureRfqNumberCounter` joins the seed after the purchase requests'. The year turns at Cairo midnight.

### 6.6 DTOs

- **Register row:** number, status, subject, branch, `responseDueAt`, the counts of lines and of invited suppliers,
  created and issued dates.
- **Detail:** each slice adds what its acts write: P3.2's has the row, the lines, the suppliers, the creator, the cancel
  and `availableActions`; P3.3's adds who issued it, when bidding was closed and by whom, and `papers` (2026-12-22). In
  the end: the row, plus lines with their sources, the invited suppliers, the awards with their figures, the stamps, the
  signed copy with its scan state, `papers` (which kinds print now, §8.2) and `availableActions`.
  *Corrected in P3.W1 (2026-12-22):* a stamp carries the account's id alone, where this said its person's name too. The
  record reads each name from the platform's directory, as the purchase request's reads who cancelled it, and an account
  the directory no longer holds is a dash. A stored source carries its quantity and not what is still to buy, so the
  editor shows that figure beside a line picked in the session only, and the server's refusal says the rest.
- **Quotation:** every field, amounts in pounds, `expired` derived, the file's scan state, `availableActions`.
- **Queue row** (§7.7), **comparison** (§7.6), **policy** (bands in pounds, `version`, the signatories in force).
- **Papers** (§8.2). Both: `kind`, `number`, `businessDate`, `status`, `branch`, `subject`, `responseDueAt`,
  `cancelledAt`, `signatories`. The number and the date are null on a draft, and the subject and the response time may
  be. The `request` adds `supplier`, `notes` and `lines` (item, unit, quantity, notes). The `awardSheet` adds
  `comparison`, `awards` with their justifications, and `awardedAt`, null until the award: the offers' expiry was judged
  on its Cairo day, and nothing else on the sheet says which day that was (added in P3.6's review, 2026-12-23). The
  stored total, minimum, count and shortfall reason, null until the award, are the comparison's `awardFigures`, once,
  and the detail's (corrected in P3.6, 2026-12-22: they stood here as the paper's own as well).

### 6.7 Censuses

- **Scope guards** (`administration-scope-guards.spec.ts`). The policy is a `master` row, options `{}`. The RFQ's and
  the quotation's repositories declare `{ branchField: 'branchId' }` and override `scopeFilter` with the shared
  `branchScopeMatch`, fail-closed as the warehouses' (design §7.2). They are not `branch` rows: that kind's assertions
  describe the warehouse's service (`:212-260`) and stay as they are. P3 adds two kinds. `branchDocument`, the RFQ:
  every load under the act's own key, `keyReachesBranch` on every write, the create's narrowing, the branch written
  once. `child`, the quotation: no selector, every read by `rfqId`, called by the RFQ feature alone.
- **Workforce reset and the name census:** no row. No P3 collection stores an employee; `createdBy` and the stamps are
  user ids.

## 7. State machines, guard sets and derived reads

### 7.1 RFQ

`procurement/rfqs/rfq-lifecycle.ts`, design §5.5's rows in the shape of `shared/lifecycle.ts:18-41`:

| Row | Act | From → to | Key | Reason | Slice |
|---|---|---|---|---|---|
| RF1 | create | — → draft | `.create` | — | P3.2 |
| RF2 | issue | draft → issued | `.create` | — | P3.3 |
| RF3 | close bidding | issued → evaluating | `.edit` | — | P3.3 |
| RF4 | award | evaluating → awarded | `.award` | per line and for a shortfall, by rule | P3.6 |
| RF5 | cancel | draft → cancelled | `.edit` | no | P3.2 |
| RF6 | cancel | issued → cancelled | `.edit` | yes | P3.3 |
| RF7 | cancel, "no award" | evaluating → cancelled | `.edit` | yes | P3.3 |

The whole table ships in P3.2; an act ships in the slice its row names. RF6 and RF7 come with the issue, so that no
issued RFQ is ever without a way out. Spec 5 (design §5.16) keeps a list of keys not yet declared, `.award` alone, which
P3.6 empties.

### 7.2 Quotation

`procurement/quotations/quotation-lifecycle.ts`:

| Row | Act | From → to | Key | Reason |
|---|---|---|---|---|
| Q1 | record | — → received | `.edit` | — |
| Q2 | withdraw | received → withdrawn | `.edit` | yes |
| Q3 | select | received → selected | the award's (system row) | — |
| Q4 | not select | received → notSelected | the award's or the cancel's (system row) | — |

`isExpired(validUntil, cairoDay)` lives here (design §5.16) over `shared/cairo-day.ts:12-18`: expired from the day after
`validUntil`.

### 7.3 Who writes what

The RFQ feature mounts every nested route, opens every transaction and makes the touch-write; it then calls the
quotations' functions with the RFQ it loaded and its session. `quotations` never imports `rfqs`, and
`purchase-requests` never imports either (design §3.4, §3.6). The quotations' functions are: insert, edit, link a file,
withdraw, settle for an award, settle for a cancel, and the read of one RFQ's quotations.

Before a transaction that writes both collections, the RFQ feature readies both, the quotations' through a function
their index exports (design §2.1 item 10). Each method that writes still awaits its own `ensureCollection()`, a no-op by
then, because the index spec asks it of every service and `*-files.ts` (`administration-indexes.spec.ts:461-499`). That
scan's list of writing methods gains P3's conditional writes, the file replace's touch-write in `rfq-files.ts` included.

For the creator's placement the RFQ feature reads `people`, as the PR feature already does. Design §3.6's picture draws
that arrow for stock documents only; `people` imports no feature, so the graph stays a DAG.

### 7.4 Guard sets

In contracts, each a `Record` over every status, so a new status does not compile until each set decides about it
(design §5.14):

| Set | Members | Used by |
|---|---|---|
| `RFQ_CONTENT_EDITABLE` | draft | the edit; `writeConditions` |
| `RFQ_TAKES_QUOTATIONS` | issued | the close of bidding; the file's upload; the touch-write of a recording and an edit |
| `RFQ_QUOTATION_WITHDRAWABLE` | issued, evaluating | the touch-write of a withdrawal; the file's replacement, whose `frozen` rule narrows it, and the authorizer's write (P3.4) |
| `RFQ_AWARDABLE` | evaluating | the award (P3.6) |
| `RFQ_CANCELLABLE` | draft, issued, evaluating | the cancel |
| `RFQ_TAKES_SIGNED_COPY` | awarded | the signed copy's upload and withdrawal, and the authorizer's `.award` clause (P3.6) |
| `RFQ_CITES_LINES` | draft, issued, evaluating, awarded | the queue's hint; the item's unit lock |
| `RFQ_HOLDS_PR` | draft, issued, evaluating | the PR cancel's refusal (P3Q-4) |
| `QUOTATION_EDITABLE` | received | the edit, the file replace, the withdrawal, the award, the cancel's settlement |
| `QUOTATION_LIVE` | received, selected, notSelected | both partial unique indexes |

*Stated in P3.2 (2026-12-22):* a set ships with the first slice that reads it. P3.2 ships `RFQ_CONTENT_EDITABLE`,
`RFQ_CITES_LINES` and `RFQ_HOLDS_PR`; P3.3 ships `RFQ_CANCELLABLE` with the cancel after the issue, and
`RFQ_TAKES_QUOTATIONS`, whose first reader is the close: bidding can be closed exactly while the RFQ takes quotations.
The other three come with the quotations (P3.4). *Corrected in P3.3 (2026-12-22):* `RFQ_TAKES_QUOTATIONS` stood among
P3.4's. *Added in P3.6 (2026-12-22):* the award's set and the signed copy's, which this table had left out.

### 7.5 The award rules

`judgeAward` is pure: the comparison (§7.6), worked out from the RFQ, its quotations with their files' states (§1.4
item 18), their suppliers' `isActive` and the instant of the award; the sources as re-read; and the policy's bands go
in. Every refusal comes out, or what the award stores. (`awardProblem` here, with the comparison's facts for its input,
until P3.6, 2026-12-22: two judges of validity and of the lowest offer could part.)

1. At least one line is selected. A line is selected at most once, and an unselected line gets no award.
   Selected or not, its PR lines stay in the queue until P4's orders claim them (§7.7).
2. The chosen quotation is this RFQ's, `received`, valid, and offers that line.
3. Every source of a selected line is still in `PR_SOURCEABLE`.
4. **The lowest offer** (Terms), partial or not, needs no reason; any other needs a `justification`. ECMS does not judge
   compliance with the specification: the justification says that the lowest does not comply or can no longer be chosen.
5. A partial offer may be chosen; the rest of the line is bought through another RFQ or, from P4, another order.
6. **The minimum.** The awarded total is the sum of the chosen offers' `lineTotalMinor`, before adjustments and tax. The
   band is the first whose `upToMinor` is at least that total, else the open one. When fewer valid quotations than its
   minimum are on the RFQ, `shortfallReason` is required (P3Q-7).
7. The total, the minimum, the valid quotations and the reason are stored with the award (§6.1).

The dialog shows rules 4 and 6 as the user chooses, from the comparison's figures; the server alone decides.

*Stated in P3.6 (2026-12-22):* rule 6 is asked only once every selection names an offer, since the total is not known
before. An expired offer is refused as such and asked for no justification, being in no ranking. A line selected twice
is refused at its second place. A justification or a shortfall reason given where none is needed is kept as given.

### 7.6 The comparison

`procurement/rfqs/rfq-comparison.ts`, pure and never stored (design §4.2.3). The read and its export answer in every
status; while nothing is recorded there are no offers, only the bands.

- **Per RFQ line:** each live offer with its supplier, quantity, unit price, line total, lead time, and the flags
  `expired`, `fileBlocked`, `fileUnavailable`, `supplierInactive`, `partial`, `lowest` and `awarded`. A file found
  infected and then archived bears both of its flags, and the award refuses it for both: P3.6 showed the second alone,
  which an award would have stored as `not blocked` (corrected in P3.7's review, 2026-12-23).
  *Stated in P3.W2 (2026-12-23):* these flags say why a quotation is not valid, and `valid` itself is the quotation's.
  `lowest` never means that an offer can be chosen. The supplier's own note on a line is in neither the comparison nor
  its file, so the screen reads it from the quotations' list.
- **Per quotation:** the sum of its lines, adjustment, tax, total, terms, notes, validity date, status, and whether it
  is valid: judged now, read from the award once awarded, and null once cancelled (added in P3.6, 2026-12-22).
- **For the award:** the number of valid quotations and the policy's bands; once awarded, the figures the award stored;
  once cancelled, neither. And the RFQ's `version`, which the award sends back: the RFQ is read before its offers, so an
  award of what was compared is refused if any of them has changed since (added in P3.6, 2026-12-22).

**An ended RFQ reads as it ended**, in the comparison, the export and a reprinted award sheet, which all answer from
the one function. The lowest offers do not move: no quotation changes any more, and `expired` is judged on the award's
Cairo date, or the cancel's, instead of today's. The quotations' list reads the same day, from each one's own
`settledAt`; a withdrawn one has none, and is judged on today (stated in P3.4, 2026-12-22).

- **After an award** the valid quotations are those it stored (`validQuotationIds`), and the four flags `expired`,
  `fileUnavailable`, `fileBlocked` and `supplierInactive` are the reasons it stored for each of the others
  (`invalidQuotations`). A file or a supplier that changes later changes none of them, so `valid` and the flags always
  agree: an offer that counted bears no flag, and one that did not bears at least one. *Changed in P3.7 (2026-12-23):*
  the award stored no reason, and the file and supplier flags showed today's state, so they need not have said why an
  offer did not count.
- **Two lists, and not one.** `valid` does not follow from the reasons alone. The RFQ's own record counts the valid
  quotations without reading any quotation (`awardFigures`, §6.6), and an award made before P3.7 stored the first list
  only. Between them the two name every live quotation once, so one that is in neither is known, without a mark or a
  version, to have been left out by such an award.
- **An award made before P3.7**, on staging or a developer's machine, since production has none (P3Q-5), needs no
  migration. Its valid offers read with no flag. Any other is `expired` or not on the award's day, which its own date
  still tells, and bears no flag of its file or supplier: nobody kept what they were, and what they are today would be
  read as the award's reason. So there alone may an offer be `not valid` with no flag beside it (P3.7 first showed
  today's; corrected in its review, 2026-12-23).
- **After a cancel** nothing was judged and nothing is stored: `valid` is null, and the file and supplier flags show
  today's state, as information.

Withdrawn quotations are in the quotations' list only. The read is not audited (design §10.7).

### 7.7 The awaiting-sourcing queue

In the PR feature, in the shape of `awaitingDecision` (`procurement/purchase-requests/purchase-request.service.ts:431`):

- **Filter:** status in `PR_SOURCEABLE` and `orderStatus` `notOrdered` or `partiallyOrdered`, under
  `scopeSelector(ctx, 'administrationPurchaseRequest.view')`. Oldest first (`approvedAt`, `_id`), paged by request.
- **A row** is a request with its lines still to buy: number, branch, department, requester, `neededBy`, and per line
  the item, unit, notes and sourceable quantity. That is a new function, `sourceableQty`: `openQty` less `orderedQty`.
  `openQty` alone ignores what is ordered (`procurement/purchase-requests/purchase-request-lifecycle.ts:235-236`), which
  no P3 case would show, since nothing is ordered before P4.
- **The hint:** the RFQs in `RFQ_CITES_LINES` that cite the line, from the registry of §7.8 (P3.2): number, status and,
  once awarded, whether this line was awarded. It never blocks: a line may be cited twice, as citing claims nothing.
- **An awarded line stays listed**, at its full quantity, until a P4 order claims it, so only the hint tells it from a
  line nobody chose. The hint gives no awarded quantity, since an award names none per source (C11).
- **What the RFQ feature calls:** one read, `sourceableLines`, exported from the feature's index, that takes source
  references and their reader and answers each reference, in its place, with the PR's number, the line's item, unit and
  sourceable quantity, and whether the PR is in `PR_SOURCEABLE`; or with null, when it finds no such PR or line. A
  source the create or an edit names anew is judged under the queue's own scope, so whoever drafts an RFQ needs the PR's
  view key too; both procurement bundles hold it. Sources the RFQ already cites are read again with no reader, and so
  without a scope, at an edit, the issue and the award.
  *Corrected in P3.1 (2026-12-22):* the read takes the reader, where this section said a scope. `scopeSelector` answers
  `own` for a key its caller does not hold (`apps/api/src/shared/types/index.ts:220`), so a scope built for someone
  without `.view` would have found the PRs they raised themselves.

### 7.8 A cited PR refuses its cancel (OD-28.3)

- `procurement/purchase-requests/purchase-request-citations.ts` owns the registry; `procurement/rfqs/rfq-citations.ts`
  registers one read over `ix_pr` at module load. It takes PR ids and answers `{ purchaseRequestId, prLineId, rfqId,
  number, status, awarded }`. Both the queue and the cancel use it, each with its own guard set.
- **It stops one path only:** the `.cancel` holder's cancel of an approved PR. A requester's withdrawal happens before
  the approval, when no RFQ can cite the PR.
- **When one department's need goes** while an RFQ that combines several departments holds it, the RFQ is not cancelled,
  and its lines do not change after the issue. At the award, a line that department alone asked for is left unselected,
  and a line it shares (§9.4) is awarded as usual. Its PR can then be cancelled, and P4 orders nothing for it (P3Q-4).
- **It is a check before the write, not part of it.** An RFQ drafted in the instant between the check and the cancel
  cites a cancelled PR; its issue then refuses the source, and P4's claim is the binding guard (design §5.1.2; §17,
  P3-R6).

## 8. Files, papers and the export

### 8.1 File categories

Ensured in the seed, each with its first endpoint (design §11.1; the plan's own table is design §11.2):

| Key | Types | Limit | Retention | Slice |
|---|---|---|---|---|
| `administration-quotations` | PDF, JPEG, PNG, WebP | 20 MB (the intake refuses above 25, `shared/file-upload.ts:19-48`) | none | P3.4 |
| `administration-signed-papers` | the same | 10 MB | none | P3.6 |

### 8.2 The two papers

| | Request for quotation (`request`) | Award sheet (`awardSheet`) |
|---|---|---|
| Title | «طلب عروض أسعار» | «محضر ترسية عروض الأسعار» (P3Q-3) |
| One paper per | invited supplier | RFQ |
| Prints from | the draft, as an unnumbered «مسودة»; then numbered | the close of bidding |
| Shows | the supplier, the lines with quantity and unit, the response time, the notes; no price | the comparison with the lowest offers marked, and before an award or after a cancel the expired ones, which are never the lowest (left out here until P3.W2's review, 2026-12-23); once awarded, the award's date (`awardedAt`), the awards, their justifications and the shortfall reason, and the offers that did not count marked from `valid`, with why from their flags (§7.6) (the date and this mark added in P3.6's recheck, 2026-12-23; the flags since P3.7, which stores them, the same day) |
| Signature blocks | the officer, the manager | those two and the Administrative Affairs manager |
| Signed copy | none | `awardSignedCopy`, from `awarded` |
| A cancelled RFQ | «ملغى» with the cancel's date, no reason: the notice a supplier is handed (C7) | «ملغى» with the cancel's date, on which its offers' expiry was judged (§7.6), if bidding had closed (the date added in P3.6's recheck, 2026-12-23) |
| An RFQ cancelled as a draft | none | none |

- **The data** comes from `POST /rfqs/:id/print` (design §11.6.6), built from what the RFQ stored; a draft's paper takes
  the current signatories. A print writes nothing: no counter, no audit row (OD-59 A, papers under `.view`).
- **The composer** is `lib/rfq-print.ts` over a new `lib/administration-letterhead.ts`, in the shape of IT's memo
  (`apps/web/src/modules/it/lib/consumable-memo-print.ts:187-190, 234-249`), whose letterhead is IT's own and is not
  imported. It uses `PAPER_FONT_CSS`, the logo from `@ecms/contracts/egycash-logo`, `withLatinFigures` (§1.4 item 6) and
  the one print door, `apps/web/src/shared/lib/print-window.ts`. The letterhead's file also holds the A4 sheet, the tab
  around it and the page numbers, for the award sheet to stand on (P3.W2; stated in P3.W1, 2026-12-22).
- **The award sheet's layout** (P3.W2, 2026-12-23). One table of offers under each line, the line's item repeated at the
  head of each page it runs over; the quotations' totals; the award or its absence; the justifications and the shortfall
  reason; the signatures. The headings of the unit price, a line's total, their sum and the adjustment say that they are
  before tax; a quotation's own total stands after its tax. A discount is said in words, since a minus can change sides
  in an Arabic line. An expired offer says «منتهي الصلاحية» on every sheet, for the lowest beside it was marked without
  it: unsaid, the paper three people sign would mark «أقل سعر» on a dearer offer and not say why. What is wrong with a
  file or a supplier is said once awarded alone, as it moves no lowest and is of the moment until then (corrected in
  review, 2026-12-23: nothing was said before an award). The signature blocks stay with the figures above them, so no
  page holds signatures alone, and the foot never makes a page of its own. Both papers go through one flow,
  `printRfqPaper`: the tab opens within the click, and a refusal closes it.
- **The wording** is formal Arabic, checked by `scripts/check-formal-arabic.mjs`; no file joins its exemptions.

### 8.3 The signatories

`administration.settings.ts` declares the module's first settings, registered at module import as Fleet's are: for each
of three roles, a title and a name, at organization scope.

| Role | Title's default | Name's default | On |
|---|---|---|---|
| `procurementOfficer` | مسؤول المشتريات | blank | both papers |
| `procurementManager` | مدير المشتريات | blank | both papers |
| `affairsManager` | مدير الشئون الإدارية | blank | the award sheet |

- The keys are `administration.signatory.<role>Title` and `administration.signatory.<role>Name`, in the shape of Fleet's
  (`modules/fleet.ts:3214-3220`). A title is required and a name may be blank (§1.4 item 5); each is at most 160
  characters.
- One function, `signatoriesInForce` in `shared/signatories.ts`, reads the six keys through the settings service and
  answers `{ role, title, name }[]` in that order; the issue, a draft's paper and the policy's `GET` use it. The issue
  snapshots its answer, so a paper printed later carries the titles and names of that day (design §11.6.5).
- **Who keeps them** (P3Q-3): the holders of `administrationProcurementPolicy.manage`, on a card of the policy page. The
  generic settings screen lists them too, under a new «الشئون الإدارية» department, as it lists every declared setting.
  It was the only way to edit them until P3.W3 brought the card, and its `setting.edit` holders can still do so there,
  as they can Fleet's: a name on a paper decides nothing, so the bypass closed for the bands (§1.4 item 4) is accepted
  here.
- **The route**, `PATCH /procurement-policy/signatories`, is the policy feature's. It checks the policy key at
  organization scope and writes through the settings service with `setting.edit` added to the caller's context, as ATM
  does (`apps/api/src/modules/atm/shared/settings-authority.ts:12-31`). The body carries only what the user changed, so
  a card opened before someone else's save does not write the old values back. Each value sent that is not already both
  stored and in force is one write and one `settingChanged` row on `platform.setting`, whose actor is the caller
  (`apps/api/src/platform/settings/settings.service.ts:247-309`). There is no version; the last save of a value wins, as
  on the generic screen. Both are compared because what is in force, `signatoriesInForce`'s answer, is cached for up to
  a minute, and the setting's write is what clears it. By the cache alone, a value put back in that minute would be
  taken for no change; by the stored value alone, so would one whose old value is still in force (this said "the one in
  force", then "the one stored", until P3.5's review, 2026-12-22).
- **A save cut short.** The writes are not one transaction, and the settings service stores a value, then clears its
  cache, then records it. Saving again completes the save: it writes the values not yet stored, and any stored one whose
  cache was not cleared. Until then, or until the minute is over, that one's old value stays in force, and an RFQ issued
  meanwhile keeps it. The same minute can follow a save that succeeded, when a reader that had read the old value caches
  it after the clear; whoever sees the old value and saves again puts that right too.
- **What saving again does not repair** is the audit row lost with the first save. If the old value was still in force,
  the second save leaves a row, with the new value on both its sides; if not, it writes nothing. A row can be lost like
  this wherever a setting is saved (this and the bullet above stated in P3.5's review, 2026-12-22).
- **The card** reads the signatories from `GET /procurement-policy`. A save that changes something sends the policy's
  own signal too (§10), once, after its last write or after the one that failed, so a second open policy page reads them
  again; `platform.setting` reaches only the holders of `setting.view`
  (`apps/api/src/platform/realtime/realtime-registry.ts:383`). One that changes nothing sends none (both stated in P3.5,
  2026-12-22). After any failed save the card reads the policy again itself, since the refusal does not say what was
  stored; what was is then no change, and the next Save sends the rest (P3.W3, 2026-12-23). The card shows what each
  read after a save answers, also the old value for the rest of that minute, so its saver sees what is in force and can
  save again (P3.W3's review, 2026-12-23).

### 8.4 The comparison export

`GET /rfqs/:id/comparison/export`, in the shape of ATM's register export
(`apps/api/src/modules/atm/register/register-export.ts:27, 79, 108-147`) without its cursor (§1.4 item 10). The columns'
order, their language, the lines without offers and the file's name were settled as it was built (P3.7, 2026-12-23):

- **Read whole, then sent.** The RFQ is loaded under `scopeSelector(ctx, 'administrationRfq.export')`, its comparison
  worked out by §7.6's function and the rows built before the first header, so a refusal or a read that fails is
  answered as an ordinary error and audited as no export. `.export` alone opens the file, in every status of the RFQ. A
  `HEAD` request goes the same way, answers the headers and writes nothing.
- **One row per offer**, in the comparison's order. A line nobody offered for has no row, since a row is an offer and
  `rowCount` counts them. Each row carries its line's number, as the request's paper prints it, so a missing number is
  that line. An RFQ with no offers is the headers alone.
- **The columns:** the line's number, item code, item, unit and notes; the supplier's code and name; the quantity
  asked for and the quantity offered; the unit price, the line total and the whole quotation's adjustment, each in
  pounds and before tax, as its header says, since the file has neither the quotation's tax nor its total and so does
  not add up to the paper's (the headers' words added in review, 2026-12-23); the quotation's notes; the lead time in
  days and the last day the offer holds; then `valid`, `expired`, `fileUnavailable`, `fileBlocked`, `supplierInactive`,
  `partial`, `lowest` and `awarded`. The adjustment and the notes are the quotation's, and repeat on each of its rows.
  The two notes stand there because neither figure beside them reads without its own: one item asked for twice differs
  by its line's notes alone, and an adjustment is explained only in its quotation's (§6.2).
- **In the reader's language** (`ctx.locale`, their account's): the headers, the item's, unit's and supplier's names,
  and the flags, `yes` and `no` or «نعم» and «لا». The columns are declared as data with both headers, as HR's
  attendance report declares its own (`apps/api/src/modules/hr/attendance/day-records/attendance-report.ts`).
  *Rejected:* English headers for everybody, ATM's choice, which keeps the texts of the workbook its file replaces, and
  the audit export's, which names fields: this file replaces no sheet, and a buyer reads it.
- **What a spreadsheet reads.** Amounts are strings with two decimals and no separator, quantities plain digits, dates
  `YYYY-MM-DD`: numbers and dates in either language. What nobody said is empty: no lead time, no notes, and `valid`
  after a cancel. A byte-order mark opens the file, so Excel reads the Arabic.
- **Every cell** passes the shared `guardCsvFormula`, then `csvEscape` (§1.4 item 8). A negative adjustment is a plain
  number, which the guard lets through although it begins with a minus: `-50.00` is added up, where `'-50.00` would be
  text. A text that only begins so is guarded. The guard named the tab and the carriage return but not the line feed;
  from P3.7 it stops all three, here and in the two files that share it, ATM's register and HR's attendance.
- **Whatever the spreadsheet splits on** (added in review, 2026-12-23). LibreOffice's dialog splits on the comma, the
  semicolon and the tab together, and Excel on Windows' list separator, a semicolon in many locales. So `csvEscape`
  also quotes a cell that holds a semicolon or a tab, or the text after it would move every column of its row. Where
  the semicolon alone splits, the quotes are not seen, and the text is cut at each semicolon and line break. So the
  guard also puts its apostrophe before `= + - @` after a semicolon, a tab or a line break inside a text: a note
  `x;=1+1;y` had left a cell that ran. A line of a note that begins with a dash gets one too. Both helpers are shared,
  so ATM's register and HR's attendance gain the guard, and the register, HR's decisions and the audit trail the quotes.
- **What was typed stays text** (added in review, 2026-12-23). In the item, the unit, both notes and the supplier, a
  value of digits and their marks alone, `1/2`, `10:30`, `50%` or `0105`, takes the guard's apostrophe, for a
  spreadsheet opens it as a date or another number, and a size may be all that tells two lines apart. So does a number
  in brackets, `(1)`, which it takes for -1, and `1E5`. Arabic digits count as Latin ones do (added in the review's
  recheck, the same day), since a spreadsheet in Arabic reads «١/٢» as a date too; the text is written as it was typed.
  A plain number stays as it is, in either digits, up to the fifteen digits a spreadsheet keeps.
- **The file** is `rfq-comparison-<number>.csv`, or `rfq-comparison-draft.csv` for an RFQ that has no number. It is
  `private, no-store`.
- One audit row on `administration/rfq/export` (design §9.2; ATM's, `:137-145`): verb `export`, with `rowCount`,
  `completed` and the RFQ's id and number in `filter`. It is written once the file has gone, and also when the client
  left part-way or the response broke, with the rows handed over until then. It counts toward the security signal for
  repeated exports, as every export does (`apps/api/src/platform/audit/audit.signals.ts:129-142`).
- `stream-rows.spec.ts` does not list it, since it uses no cursor.

## 9. Pages, keys, navigation and bundles

### 9.1 Keys

Literal `declarePermissions` calls in `administration.module.ts`, beside the purchase requests' (`:115-123`):

| Key | English / Arabic label | Page | Slice |
|---|---|---|---|
| `administrationRfq.view`, `.create`, `.edit` | the platform's standard action labels | `administration.rfqs`, «طلبات عروض الأسعار», order 60 | P3.2 |
| `administrationRfq.award` | Award requests for quotation / «ترسية طلبات عروض الأسعار» | the same | P3.6 |
| `administrationRfq.export` | the standard label | the same | P3.7 |
| `administrationProcurementPolicy.manage` | Manage the procurement policy and its value bands / «إدارة سياسة المشتريات وشرائح القيمة» | `administration.procurement-policy`, «سياسة المشتريات», order 70 | P3.5 |

The policy key's label differs from design §6.2's, which has parentheses, refused by
`administration.module.spec.ts:317`, and names tolerances P3 does not have. `ADMINISTRATION_ORG_KEYS`
(`shared/org-authority.ts:17-24`) gains the policy key.

### 9.2 Web routes and navigation

| Route | Page | Guard | Slice |
|---|---|---|---|
| `purchase-requests/awaiting-sourcing` | `AwaitingSourcingPage` | `administrationPurchaseRequest.view`; page `administration.purchase-requests` | P3.W1 |
| `rfqs` · `rfqs/:id` | `RfqsPage` · `RfqDetailPage` | `administrationRfq.view` | P3.W1 |
| `rfqs/:id/edit` | `RfqEditorPage` | `.view` over `.edit` | P3.W1 |
| `rfqs/:id/quotations/new` · `rfqs/:id/quotations/:quotationId/edit` | `QuotationEditorPage` | `.view` over `.edit` | P3.W2 |
| `procurement-policy` | `ProcurementPolicyPage` | `administrationProcurementPolicy.manage` | P3.W3 |

- **There is no `rfqs/new`.** An RFQ starts from chosen lines: the queue page creates the draft from its selection and
  opens the editor. The editor adds lines from the same queue.
- **A quotation is typed on a page**, because it can hold a hundred lines; that is the choice P2 made for every document
  with lines (design §13.4 rule 2). *Rejected:* a dialog.
- **Issue, close bidding, award, cancel and withdraw are dialogs** on the record, never routes (design §13.4 rule 1).
- **Two navigation rows** in the administration block: the RFQs (icon `chat`) after the purchase requests, in P3.W1, and
  the policy (icon `settings`) last, in P3.W3. The queue has none: the purchase-request register and the RFQ register
  link to it.
- **Two home tiles**, one per row, as `administration-routes.spec.ts:306-327` requires of every register. No new count.

### 9.3 Bundles

`administration-roles.ts`, by design §6.5:

| Bundle | Gains | Slice |
|---|---|---|
| Procurement officer | `administrationRfq.view`, `.create`, `.edit` | P3.2 |
| Procurement manager | the officer's, and `.award` | P3.2, P3.6 |
| Administrative Affairs manager | `administrationRfq.view` | P3.2 |
| Master-data administrator | `administrationProcurementPolicy.manage`, never `.award` (OD-21) | P3.5 |
| Internal auditor | `administrationRfq.view`, `.export` | P3.2, P3.7 |

They are given at organization scope (P3Q-2), and to nobody in production before P4 (P3Q-5). On the grant's form that is
the scope "Whole company" / «الشركة كلها», and not "Branch" with the reach "Every site" / «كل الفروع»: whoever holds the
second acts in every branch and is told neither of an approval nor of a closed bidding (§11; stated in P3.8's review,
2026-12-23). All five roles exist already, though, and `ensureManagedRole` brings a role's keys to this list at every
boot (`apps/api/src/platform/rbac/rbac.service.ts:1765-1783`), so anyone who holds one in production gains the new keys
on deploy. So the operator lists the production holders of all five once, before P3.0, and the owner gets the list with
§1.2's readings, to keep or remove each assignment (asked of the owner on 2026-12-22, before P3.0; no list is recorded,
so it is asked again at the close). No slice waits for that answer: nobody raises PRs in production before P4 (PRQ-3),
so until then the RFQ pages stay empty and no award reads the policy.

### 9.4 What each page shows

Each web slice runs the `ui-consistency` skills first (`finding-patterns`, then `implementing` and `verifying`), which
settle the arrangement against design §13.5's reference pages; this list fixes content only.

- **Awaiting sourcing.** The queue's rows with their hints, oldest approval first; a selection of lines across requests;
  "Create a request for quotation", shown to holders of `.create`. While the top bar is on a branch other than the
  buyer's own it is disabled and says why (§4.2): other branches' lines are bought with the whole company chosen.
  *Stated in P3.W1 (2026-12-22):* a selection crosses the requests of one page of the queue and counts only the lines
  that page shows, as the shared table's does; the editor's dialog keeps its ticks from page to page. A row carries no
  approval date and the page shows none, since the order alone says it. The web knows the account's home branch, and the
  server files the draft on the branch of the buyer's department: where the two differ, the button may hold back a
  create the server would take, or offer one it refuses in words. Nobody gains access either way.
- **From the queue to RFQ lines**, on the queue page and in the editor alike, by one function in `lib/rfq-form.ts`. A PR
  line joins the RFQ line that has its item and its notes, blank matching blank, as one more source; with no such line
  it opens one, which starts with its notes. Each source starts at its whole sourceable quantity. Nothing else joins or
  splits lines, so a need to be priced apart goes on another RFQ. Every line has a source, so the bound of a hundred
  sources is always met before that of a hundred lines, and the screens name the sources' alone (P3.W1, 2026-12-22).
  A create whose answer was lost may have saved its draft: the page never calls it "not created", says the outcome is
  unknown, and reads the queue again, which shows the draft beside its lines (added in review, 2026-12-22). The server's
  own error reads the queue again too (P3.W2's recheck, 2026-12-23).
- **RFQ register.** §6.6's row; filters for status and search, remembered as the module's registers remember theirs.
- **RFQ record.** The header with its acts; the lines and where each came from; the invited suppliers and a print per
  supplier; from P3.W2 the quotations, the comparison, the award and the signed copy. It draws the acts it has a dialog
  or a page for, so one the server lists first, as P3.4's `recordQuotation`, has no button until its slice. Nothing is
  written when the response time comes, so an open record whose close waits for it alone reads itself again then, or
  when the reader comes back to a tab that was hidden (P3.W1, 2026-12-22). A re-read that failed leaves the record, and
  the dialog open on it, as they were, and a line above the record says so with a retry; an act refused for a moved
  version then never says that the page is up to date. Until the re-read has answered, that act says nothing and cannot
  be pressed again, and a cancel's reason is still there when the dialog is opened again after it. A re-read the server
  refuses, 403 or 404, takes them away (added in review, 2026-12-22 and 2026-12-23). A record not found while the top
  bar holds one branch says that it may be of another, and what to choose there; so does the purchase request's, and the
  quotation's editor (§11, "An RFQ's notice opens under the top bar's choice"; built in P3.W2, 2026-12-23).
  *From P3.W2* (2026-12-23) the quotations and the comparison are read from the issue on, each into a card of its own,
  and one that failed over what it held is told by the one line above the record, which does not say which, and whose
  retry reads again only what failed; one never read says so in its own card. A draft has neither card, and nothing its
  issue dialog could not read is said there. A quotation's row says its total, headed as including tax since no tax
  stands beside it, its last valid day, its file with the state of its scan, and its acts; a withdrawn one stays with
  its reason. The comparison has the policy's minimums beside the number of valid quotations, the offers under each line
  in the order they were recorded, the lines with no standing offer by name, and each quotation's totals; its header
  prints the award sheet, and exports. Once awarded, a sentence says that its marks are those of the award. The award's
  card says what it came to against the policy, and who won each line and why, with no price but the total; the signed
  copy's stands beside it. No signal says that a file's scan has answered, so the record asks again while one is
  pending. The suppliers' terms and notes, 2,000 characters at most, keep a readable width in the comparison, which
  scrolls sideways for them. A withdrawal or a replacement that takes its own button away leaves the focus on the
  supplier's name (added in review, 2026-12-23).
- **Money on these screens** is written in Latin digits for every reader, by the owner's recorded decision
  (`apps/web/src/shared/lib/format.ts:147-161`, applied by its three money functions); quantities, counts and dates
  follow the digits the reader chose (stated in P3.W2, 2026-12-23).
- **The purchase request's cancel dialog.** P3.2 words its `cited` refusal. P3.W1 keeps the RFQ's number whole in the
  alert, left to right, for on a phone it breaks at its hyphen and the piece on the next line finds nothing in the
  register's search; and the number opens the RFQ for whoever may open it (added in review, 2026-12-22).
- **RFQ editor.** The subject, the response date and time, the lines with their notes and each source's quantity, and
  the suppliers through `SupplierPicker`, built on `ReferencePicker` over the suppliers' list with its category filter,
  active suppliers only. The time is typed to the minute on Cairo's clock, through `cairoWallClockInstant`, which takes
  whole hours; `lib/rfq-form.ts` adds the minutes (P3.W1, 2026-12-22).
  *A stale save* (added in review, 2026-12-22): a draft is its branch's, and an edit replaces both lists whole, so the
  editor merges them before the next save, and neither buyer's work is undone unseen. The other save's suppliers and
  sources stand, less those this reader took off, with those this reader added; a quantity or a note this reader changed
  stays as typed. What the other save took off stays off, even where this reader had typed on it. The words ask for a
  check before saving again. What is typed while that save, or the re-read after it, is out is merged too. Two buyers
  who each stay within twenty suppliers, or a hundred purchase-request lines, may pass it together: the list then says
  how many to take off, and nothing is sent until they are (added in review, 2026-12-23).
  *A refused save* (added in review, 2026-12-23) says each refusal beside the line, the quantity or the supplier it
  names, until the reader takes that off or types another quantity. It is then said nowhere, for the lines are numbered
  anew and its number would blame another; once none is left the alert goes too.
- **Issue dialog.** The number of suppliers invited. A refusal names a line by its item, and a refused source by its
  purchase request's number too, since the record numbers no line (added in review, 2026-12-22); it names them as the
  record stood at the press, whatever a re-read has changed since (added in review, 2026-12-23). **Close-bidding
  dialog.** That no quotation can be added after it. From P3.W2 both show the smallest minimum in the policy's bands,
  and the second sets the number of valid quotations beside it, with the number recorded when that differs, all read
  with the comparison. It is information: neither act is refused for it (C18). Where the bands ask different numbers the
  sentence says so. The policy's bands move without the RFQ's version, and their signal reaches only the holders of the
  policy's key, so these dialogs and the award's read the comparison again at each opening (P3.W2, 2026-12-23).
- **Quotation editor.** The file first; the paper's reference, validity, terms; one row per RFQ line; the sum, the
  adjustment, the tax and the total, with the difference shown until they agree. Amounts use `MoneyInput`, which drops a
  minus sign, so the adjustment has its direction as a field of its own, "adds" or "takes off" (design RK-08), and
  `lib/quotation-form.ts` turns the two into the signed amount.
  *Stated in P3.W2* (2026-12-23). No route reads one quotation, so an edit finds its own in the RFQ's list. A new
  quotation's file is uploaded by the save, once, before the recording; the upload answers no scan state, so the record
  says it. A stored quotation's file is replaced in a dialog of its own, and its supplier never changes. A save over
  figures that do not agree is stopped before anything is sent. The body's `currency`, `tax` and `total` are required:
  the first is always the pound and is not a field of the form, and no tax is written as 0. The RFQ line's quantity
  bounds the offered one, far below the contract's own bound. A stale save merges field by field: what the reader
  changed stays and the rest is the other save's. A recording whose answer was lost, or was the server's own error, may
  have been stored, and the words say so, with the way to the RFQ's quotations. When the act goes while the form is
  open, bidding closed or the quotation withdrawn, what is typed stays and the save says why it cannot be made, in the
  open beside the button: the alert is at the head of a long form, and a disabled button's tooltip shows on no phone
  (added in review, 2026-12-23).
- **Award dialog.** Per line, every unexpired offer with the lowest marked, and beside each its quotation's adjustment
  and notes. An offer that is not valid is listed with its reason and cannot be chosen. The lowest is chosen by default
  when exactly one can be; when two tie, none is, and the user picks. The justification field opens for any choice but a
  lowest one; a line with a single valid offer is marked (P3Q-7); the minimum, the count and, when needed, the shortfall
  reason close it.
  *Stated in P3.W2* (2026-12-23). Every live offer is listed, the expired ones too, each with its reasons, and only
  those of a valid quotation can be chosen (this item said "every unexpired offer" as well). Each line is answered, with
  an offer or with no award: a tie, or a lowest that cannot be chosen, stays open for the user, since a line sent out
  unanswered goes without an award for good; a line with no valid offer opens on no award. The dialog stands on the
  comparison it read at its opening and sends that one's version. A comparison read again under it keeps the choices and
  the words, says on the line that an offer moved, and lets go only a choice that can no longer be awarded. An award
  whose answer was lost, or was the server's own error, reads the RFQ again (the second: P3.W2's recheck, 2026-12-23). A
  refusal of the award or of a file's replacement can come without the RFQ's version having moved, a policy saved or a
  file blocked meanwhile, so both read the record again after one.
  *Added in review* (2026-12-23). A line whose one valid offer is gone goes without an award and says so, for nothing is
  left there to choose. The reason for a shortfall is asked by a refusal only over the choices and the figures it was
  made on; after that the figures alone ask, so none is typed that is not true. A refusal answered by what was read
  again still says that nothing was recorded. When the record then shows an award in the reader's own name, or anybody's
  after a press the server never confirmed, the dialog closes and says whose it is, in the colour of information, never
  as an act refused.
- **The signed copy** (P3.W2, 2026-12-23) is one card on an awarded record: filed, filed again whatever its scan says,
  or taken off, which asks no reason and deletes the file, where a purchase request keeps its own.
- **One viewer of a stored file** for the module, `components/ModuleFileViewer.tsx`: the purchase request's files and
  the supplier's papers had each its own, and the quotation's file and the signed copy would have made four. Each caller
  keeps its words (the UI plan's question, answered yes; P3.W2, 2026-12-23).
- **Policy.** The bands as rows, amount and minimum, the last row "any higher amount". Below them the signatories' card,
  a title and a name for each role of §8.3, saved on its own.
  *Stated in P3.W3 (2026-12-23):* a wrong band is a plain 400, which names no box, so the page says each before anything
  is sent, beside its row: an empty box, a limit past the contract's ceiling or not above the one before it, a minimum
  that is not 1 to 20. The page says that a band includes its limit. Only the open band is left with one band, and it
  then reads "any amount".
  *Two holders of the key.* The open page follows a newer policy while nothing is typed in the bands. A save refused for
  a moved version says nothing, and Save waits, until the policy has been read again; the reader's bands then stay whole
  over the newer policy, since the rows carry no id and two people's cannot be told apart. The words say that saving
  again replaces what was saved elsewhere, and offer to show that instead. A re-read that failed is said too, with a
  retry. What is typed while a save or that read is out is kept, on both cards.
  *Nothing moves under typing.* A newer policy read while a box of the bands is typed in waits until the box is left,
  since the old number is also the start of a new one: a 20 typed over a 2 is a 2 first. Then it is taken if nothing was
  changed after all (P3.W3's review, 2026-12-23, with the next paragraph).
  *A save that failed may be stored,* its answer lost. So after any failure but a moved version, either card says it at
  once and reads the policy again behind it. Until a read answers, the value from before typed back is still something
  to save, and the alert stays. That read is the save's own or any later one, the same policy read again too, but not
  one that came while a save was out. What is found stored is said to be saved only when it is what the last press
  sent. An earlier lost save found stored becomes what the bands are judged against, with nobody else to tell of, and
  what the last press met stays on the page. Bands refused because that earlier save had moved the version are sent
  again over it in the same press, unless they are the same bands. Where the policy could not be read for that, the
  page says once it is read that the earlier save was stored and the last one was not, and the next Save sends it (the
  rules on the last press and on any later read: P3.W3's recheck, 2026-12-23). A failed save's read that answers after
  Save was pressed again tells nothing: the later press has its own.
  *Accepted:* a save that is stored only after its own failure was answered and the policy read again, as when a
  gateway gives up on it first, is taken for someone else's at the next Save. Nothing is lost and the reader's bands
  stay; only the words are wrong (P3.W3's last read, 2026-12-23).
  *The signatories* have no version: what someone else saved shows in every box the reader has not typed in, and is
  never sent back. What a read answers is shown as it is, also to whoever saved something else; one that came while a
  save was out is passed over, since it may be from before it, and the read after the save's answer tells. The box being
  typed in keeps its text, as the bands do: a name typed on passes through the one stored. It takes what someone else
  saved once it is left, if nothing was typed in it after all (P3.W3's last read, 2026-12-23). The card says that a
  blank name prints a line for the pen, and that an RFQ already issued keeps its titles and names, on its award sheet
  too.
  *The key held at one branch* opens the page, whose guard asks for the key alone; the API refuses the read, and the
  page says so under its title.

`SupplierPicker` needs `administrationSupplier.view`, which both procurement bundles hold; no supplier route is widened.

**Every write on an RFQ may answer 204**, the create too, for whoever holds its key without `.view` (P3.3's review).
Each screen then says the outcome, and that the reader cannot open the RFQ, and reads no body (stated in P3.W1,
2026-12-22). The editor goes to the department's home, not to a record that would be refused (added in review,
2026-12-22).

## 10. Realtime, audit and events

- **Topics** (design §9.2), each with its web invalidation row in the same slice
  (`apps/web/src/platform/realtime/invalidation-registry.ts:724-769`):

  | Topic | Permission | Invalidates | Slice |
  |---|---|---|---|
  | `administration.rfq` | `administrationRfq.view` | `rfqs`, `purchaseRequests` (the queue's hints) | P3.2 |
  | `administration.quotation` | the same | the same | P3.4 |
  | `administration.procurementPolicy` | `administrationProcurementPolicy.manage` | `procurementPolicy`; from P3.W2 `rfqs` too | P3.5, P3.W2 |

  The policy's topic reads the RFQs again because the comparison shows its bands (P3.W2, 2026-12-23). It reaches only an
  account that holds the policy's key and `administrationRfq.view` together, and no ready-made role holds both; for the
  others an open comparison keeps the bands it was read with until its next read, the dialogs read anew, and the server
  judges by the bands of the moment. The policy's own save (P3.W3) reads the same two again.
  `administration.supplier` also invalidates `rfqs` from P3.2 (design §9.4). The policy's topic is §1.4 item 17's.
  A save of the signatories sends it too (§8.3).
- **Signals.** `signalRfq` and `signalQuotation` send the RFQ's branch after every act (design §9.1), in the shape of
  `procurement/purchase-requests/purchase-request-audit.ts:53-60`. An award and a cancel after the issue send both. A
  save of the same facts on a quotation leaves no row and sends its signal: it raised the RFQ's version, which whoever
  has the RFQ open must hold to close or cancel it (P3.4).
- **Audit.** The verbs are §4.2's, all existing ones (design §10.2): `create`, `update`, `statusChange`, `cancel`,
  `export`. Prices appear in clear (OD-73, audit (i)). No verb is added, so RK-29's deploy order does not apply. The
  entity is `administration/rfq/<id>`, `administration/quotation/<id>` or `administration/procurementPolicy/<id>`, the
  export's is §8.4's, and the signatories' is §8.3's; a file row is never the record of an act.
- **Events** (design §8.2): `.issued` with `supplierIds`; `.awarded` with `quotationIds`, `supplierIds` and `status`;
  `.cancelled`, only after an issue, with `status`. Each also carries `rfqId`, `number`, `branchId` and `lineCount`, and
  no amount. They are emitted in the process after the commit and have no consumer in P3.

## 11. Notices and the reminder

All in P3.8, built 2026-12-23. Each goes to the audience its act names, read after the commit, and nobody is left out
for being the actor (the owner's rule of 2026-11-29, design §16.12 N2).

| Template | Category | When | To |
|---|---|---|---|
| `administration.purchaseRequest.approved` (exists) | `workflow` | as today | the requester, and now the holders of `administrationRfq.create` at organization scope instead of `.cancel`'s, if they may open the request (PRQ-2 (a); `procurement/purchase-requests/purchase-request-notices.ts:80-98`) |
| `administration.rfq.awaitingAward` | `approval` | bidding is closed, with an offer left to award | the holders of `administrationRfq.award` at organization scope, if they may open the RFQ |
| `administration.rfq.biddingDue` | `workflow` | once, at the first run in which the RFQ is due (below) | the person who issued it |

| Template | Subject en / ar | Body en / ar |
|---|---|---|
| `awaitingAward` | Request for quotation awaiting award / «طلب عروض أسعار بانتظار الترسية» | Bidding on {{number}} is closed. It is awaiting your award. / «أُغلق باب تقديم العروض على الطلب {{number}}، وهو بانتظار الترسية.» |
| `biddingDue` | Bidding time has passed / «انتهى موعد استلام العروض» | The response time of {{number}} has passed and bidding is still open. / «انتهى موعد استلام العروض على الطلب {{number}} ولم يُغلق بعد.» |

- The one variable is the number. The entity reference is the RFQ's, so the notice opens the record.
- **The reminder** is a second `scheduledTasks` entry, `administration.rfqBiddingDue`, at the purchase requests' hour,
  06:00 UTC (`0 6 * * *`, `administration.module.ts:278-299`). An RFQ is due when it is `issued` and the Cairo day of
  its `responseDueAt` is before today's, whatever the hour, as that sweep compares days
  (`procurement/purchase-requests/purchase-request-sweeps.ts:61-64`). It pages issued RFQs by `_id`, in the loop that
  sweep pages in, which both take from `shared/daily-sweep.ts` since P3.8, and sends with the idempotency key
  `administration.rfq.biddingDue:<rfqId>`, so it is sent once whatever is retried
  (`apps/api/src/platform/notifications/notification.service.ts:226-231`). *Rejected:* the same task as the purchase
  requests', where a failure in one would hold back the other.
- Until P3.8 the approved notice went to the `.cancel` holders. Both ready-made procurement roles hold `.create`, so
  the officer now hears of an approval as the manager did, and whoever was given `.cancel` alone no longer does.

*Stated while building (2026-12-23):*

- **Organization scope is a role's.** Neither a holder over one branch nor a delegate, whose grant is always one
  branch's, is told of an approval or of a closed bidding, and a person who holds the key twice is told once.
- **An RFQ is read again just before its reminder.** The notice says that bidding is still open and is sent only once,
  so one closed, cancelled or awarded after its page was read tells nobody. The purchase requests' sweep reads nothing
  again.
- **A response time cannot move after the issue** (§4.2), so the key needs no date in it. A morning with no run is made
  good by the next one. Of two runs at once, one writes the notice; the other is refused by the notifications' unique
  index, fails, and finds it written when it is retried.
- **The issuer is told by login,** as a request's requester is: one who has left, whose account is disabled, or who has
  moved to other work and no longer holds an RFQ key is still the one named, though the last can no longer open the RFQ.
  The notice is sent once, so nobody else is ever told that bidding is still open. Whether someone should be, and who,
  is a question for the owner.

*Stated in P3.8's review (2026-12-23):*

- **Bidding closed with no offer left to award tells nobody.** When none was recorded, or each was withdrawn, has
  expired or had its file deleted, "It is awaiting your award" would be false and stay false: nothing is recorded or
  edited after the close, Files restores no deleted file, only an infected one takes a new version then (§4.2), and the
  RFQ can only be cancelled. An offer whose file is archived or blocked, or whose supplier is retired, still counts,
  since each may be put right. *Rejected:* a second wording for such a close, which nobody has asked for.
- **Each holder told can open the record.** Both audiences keep only those who also hold, over the record's branch, a
  key it opens under: the RFQ's `.view`, or the purchase request's `.view` or `.approve`, as the stuck notice does. The
  ready-made procurement roles hold them; a role made by hand may not. The requester and the issuer are told whatever
  they hold.
- **"Every site" is not organization scope.** A role given at branch scope with that reach is a branch's grant to the
  platform's audience read (`apps/api/src/platform/rbac/rbac.repository.ts:311-313`), so its holder is not told, though
  they may act in every branch (§9.3). *Rejected:* counting them, which the platform's read cannot ask for without a
  change to its other callers.
- **An RFQ's notice opens under the top bar's choice.** Whoever holds a key at organization scope, or over several
  branches, may have one branch chosen there, and an RFQ of another branch is then a 404: the page said that it could
  not be found and nothing of the top bar. A purchase request's notice had the same gap since P2.W1. No access changes:
  when the record is a 404 and a branch is chosen, both records say that it may belong to another branch, and to choose
  «الشركة كلها» (or «كل فروعي») / "The whole company" (or "All my sites"). The sentence names both, as the module's
  `branchOutOfReach` sentences do: the top bar offers the first to an organization-wide account alone, and the second to
  an account of several branches, as a requester's or an issuer's may be. P3.W2 built it (2026-12-23) as one key,
  `administration.refusals.otherBranch`, drawn by `components/RecordErrorState.tsx`, which its quotation editor uses
  too. The key is in the list in `administration-i18n.spec.ts` that holds those sentences to both names: the list is
  written by hand, so a sentence left out of it is held to nothing. The two editors of drafts, the purchase request's
  and the RFQ's, keep the plain panel: no notice opens either. Choosing in the top bar loads the page anew, so the
  record opens with no second press.

## 12. Tests

The design's spec obligations (design §5.16, specs 1 to 16) apply to both machines where they have a subject. Each slice
ships its own tests; coverage thresholds stay as they are. Specs 7, 11, 14 and 16 have none in P3 (no physical status,
no adopted pair, no movement, no transfer), spec 12 is already module-wide
(`procurement/purchase-requests/purchase-request-guards.spec.ts:366-369`), and spec 15 is §12.2.

### 12.1 Unit specs

| Spec | Is | Slice | Checks |
|---|---|---|---|
| `rfq-lifecycle.spec.ts` | new | P3.2, changed in P3.4, P3.6 and P3.7 | Specs 1 to 6: every row and no other; `from` equals the guard set; terminal states; every key declared, `.award` listed until P3.6; `availableActions` per status and slice |
| `rfq-rules.spec.ts` | new | P3.2, P3.3, P3.6; its lists of acts in P3.4; the reasons an award stores in P3.7 | The source, issue, close, cancel and award problems of §4.4, one case per code; every failed rule reported at once; the band chosen at, below and above each limit; ties for the lowest |
| `quotation-lifecycle.spec.ts`, `quotation-rules.spec.ts` | new | P3.4 | Q1 to Q4; `isExpired` on the day, the day after and across Cairo midnight; the quotation problems; the totals, with an adjustment of each sign, one without a note, and a line and a sum out of range, each answered `tooLarge` and never thrown; an edit that clears the note under a stored adjustment refused |
| `rfq-guards.spec.ts`, `quotation-guards.spec.ts` | new | P3.2, changed in P3.3, P3.4 and P3.6 to P3.8; P3.4, changed in P3.6 | Specs 8, 9, 10 and 13 over each feature's sources, in the shape of `purchase-request-guards.spec.ts`: filters built from the guard sets, one writer of `status`, no write without a version or a status, the number first in the issue's transaction, the touch-write first in each quotation act's, and no production file that sets a test hook (the last two added while building, 2026-12-22) |
| `rfq-files.spec.ts` | new | P3.4, changed in P3.6 and P3.7 | The authorizer: read as the record's own read; write by key and status, item 15's first two exposures pinned as accepted; another branch and a missing RFQ refused. A file-state lookup that fails fails the request; an id it does not answer is unavailable. A refusal by Files answered from the act judged again. From P3.7, an archived file's scan reaches the comparison |
| `shared/file-upload.spec.ts` | changed | P3.4 | A body that is not one file under `file` is 400, never 500 (added in review, 2026-12-22) |
| `quotation-audit.spec.ts` | new | P3.4 | Each act's audit row and signal, amounts in pounds; no row for an edit that changed nothing, and its signal all the same (added while building, 2026-12-22) |
| `rfq-comparison.spec.ts` | new | P3.6, changed in P3.7 | §7.6's flags: ties, partial, withdrawn left out; an expired offer neither lowest nor counted; one whose file is blocked, archived or deleted, or whose supplier is retired, not counted and still the lowest; after the award, none of them moves the lowest or the count, and after a cancel no count is shown. From P3.7, an awarded RFQ's flags are the reasons it stored, each code in turn, and an award without them reads as §7.6 says; an infected file that was archived is both; and a cancelled RFQ still shows today's file and supplier flags |
| `purchase-request-citations.spec.ts`, `rfq-citations.spec.ts` | new | P3.2 | The registry with no registrant, one and an error, and the statuses each question keeps, beside the registry; what one RFQ answers and the reader it registers, beside the registrant (one spec here until 2026-12-22, which the isolation spec refuses: it would reach past the PR feature's index) |
| `rfq-papers.spec.ts`, `rfq-events.spec.ts`, `shared/signatories.spec.ts` | new | P3.3, the first two changed in P3.6 | Which paper prints at each status, and the request's data for a draft, an issued and a cancelled RFQ; each event's name and payload; the six settings read into three signatories, in the order they sign (added while building, 2026-12-22) |
| `people/placement.spec.ts`, `rfq-audit.spec.ts` | new | P3.2, the second changed in P3.6 | The placement's cases, moved with their rule out of `purchase-request-rules.spec.ts`; each act's audit row and signal |
| `procurement-policy.spec.ts` | new | P3.5 | The default, as stored; ensure before read; the edit and its audit row, and neither for the same bands; the signatories' save, which writes only the values sent that are not already both stored and in force, and sends the policy's signal, cut short or not; the key asked first. The bands' schema (order, one open band, last) is in the contracts' spec below, with the other schemas (here until 2026-12-22) |
| `rfq-export.spec.ts` | new | P3.7 | The columns in both languages, a row per offer and none for a line without one, the mark, the escaping, the formula guard, both again where a semicolon or a tab splits, a typed size left as text, in Latin and in Arabic digits, two-decimal amounts with a negative one still a number and the largest whole, a `HEAD` request, one audit row, whole, left part-way or broken |
| `rfq-notices.spec.ts`, `rfq-sweeps.spec.ts` | new | P3.8 | Each notice's template, audience, one variable and record; the close's sent only with an offer left to award, on the Cairo day and with its file not deleted, to who may open the RFQ, and swallowed when anything of it fails; the sweep's not swallowed. The day an RFQ is due, to the millisecond, in winter and in summer; one key whatever day a run is; an RFQ that moved on before its send; the pages by `_id`; one failure passed over and the run failed; nothing written (added while building, 2026-12-23) |
| `administration-procurement.spec.ts` (contracts) | changed | each | The guard sets, each `Record` whole; the schemas' bounds; `quotationTotals` |
| `rfq-print.spec.ts` (web) | new | P3.W1, P3.W2 | Both papers: «مسودة», «ملغى», blank names, Latin digits, no script, no price on the request; an expired offer said before an award and after a cancel |
| `rfq-view.spec.ts`; `components/act-dialogs.spec.ts` (web) | new | P3.W1 | Words, tones and acts; the branch that holds a create back; when an open record reads itself again. A refused act that is gone closes its dialog, for the PR's dialogs and the RFQ's (added while building, 2026-12-22) |
| `rfqs-screen.spec.tsx`, `rfq-detail-screen.spec.tsx`, `rfq-editor-screen.spec.tsx`, `awaiting-sourcing-screen.spec.tsx`; `rfq-action-dialogs.spec.tsx`, `rfq-citations.spec.tsx`, `sourcing-lines-dialog.spec.tsx`, `supplier-picker.spec.tsx` (web) | new | P3.W1 | Each page and component, by key, status and answer (added while building, 2026-12-22) |
| `refusals.spec.ts`, `home-screen.spec.tsx`, `purchase-requests-screen.spec.tsx`, `purchase-request-detail-screen.spec.tsx`, `purchase-request-view.spec.ts` (web) | changed | P3.W1 | Each detail of an RFQ's refusals and its place; the tile; the register's link to the queue; the cancel's RFQ numbers whole, and links for whoever may open one (added while building, 2026-12-22). `home-screen.spec.tsx` again in P3.W3: the policy's tile, after the RFQs' |
| `quotations-card.spec.tsx`, `module-file-viewer.spec.tsx`, `rfq-comparison.spec.tsx`, `award-dialog.spec.tsx`, `rfq-signed-copy.spec.tsx`; `quotation-editor-screen.spec.tsx`; `api/rfqs-queries.spec.ts` (web) | new | P3.W2 | Each card, dialog and page of the slice, drawn, pressed and drawn again: by key, status and answer, with a moved version, a lost answer, a failed re-read and what is typed meanwhile; and how long a read waits before it asks again about a file's scan (this list named none of them; added while building, 2026-12-23) |
| `rfq-view.spec.ts`, `rfq-detail-screen.spec.tsx`, `rfq-action-dialogs.spec.tsx`, `refusals.spec.ts`, `administration-keys.spec.ts`, `administration-realtime.spec.ts`, `administration-i18n.spec.ts`; `purchase-request-detail-screen.spec.tsx`, `supplier-detail-screen.spec.tsx` (web) | changed | P3.W2 | The three acts drawn, the comparison's rules and the award's body; the record's new cards, its alert over three reads and its retry; what the policy asks, in the issue and close dialogs; each detail of the quotation's, the award's and the files' refusals and its place; the keys and what re-reads them; the words. The last two read the shared viewer's source where they read each file's own (added while building, 2026-12-23). A record not found, with a branch chosen in the top bar and with none (added in review, 2026-12-23) |
| `rfq-form.spec.ts`, `quotation-form.spec.ts` (web) | new | P3.W1; P3.W2 | Queue lines to RFQ lines (§9.4): one item with the same notes joined, onto a draft's own line too, and with different notes kept apart. The response time on Cairo's clock; what a save sends; what each press changes; a stale save's merge, whichever side added, changed or took off, and by how many it passes the most an RFQ takes; a refusal's place. The signed adjustment from each direction; the difference shown and never filled in |
| `procurement-policy-form.spec.ts`; `quotation-bands-card.spec.tsx`, `signatories-card.spec.tsx`; `procurement-policy-screen.spec.tsx` (web) | new | P3.W3 | Each wrong limit and minimum where the contract finds it; a newer policy taken or not over what is typed; only what changed of the signatories sent. Each card pressed as it is drawn: the marks, ten bands, a stale save before and after its re-read, a save cut short, one whose answer was lost, what is typed while either is out. One read for both cards, refused, failed, or failed under an open page (added while building, 2026-12-23) |
| `purchase-request-lifecycle.spec.ts` | changed | P3.1 | `sourceableQty` on a line partly cut and partly ordered |
| `shared/utils/csv.spec.ts`; `platform/files/file.states.spec.ts` | new | P3.0, the first changed in P3.7 | The formula guard and the escaping in their new home, the exports' own specs unchanged, and from P3.7 a cell that begins with a line feed, and a semicolon, a tab or a line break inside one; `statesOf`'s fields, the four link facts among them, and a missing or deleted id left out |
| `files.spec.ts` | changed | P3.0 | `statesOf` on a real database, after a real upload, archive, replace and delete (added while building, 2026-12-22) |
| `apps/api/src/modules/atm/register/register-export.spec.ts` | new | P3.0 | A register row still passes the guard and the escaping, which no test held (added in review, 2026-12-22) |
| `hr-attendance.spec.ts` | changed | P3.0 | The attendance export names the branch it was narrowed to, and names none when the choice is outside its key's own reach, with the people in each file (added in review, 2026-12-22) |
| `export-name.spec.ts` (web) · `daily-sheet-export.spec.tsx` (web) | changed · new | P3.0 | The branches the daily attendance file holds · the page's export named after them (added in review, 2026-12-22) |
| `modules/hr/attendance/api/attendance-export-branch.spec.ts` (web) | new | P3.0 | The day's attendance file goes under the chosen branch; one employee's days do not (added in review, 2026-12-22) |
| `api-client.spec.ts` (web) | changed | P3.0 | `downloadExport` sends the branch header, and `fetchBlob`, `downloadBlob` and `getText` do not; all surface the envelope's code; the bytes are unchanged; an export named from the branch the answer names |

### 12.2 Integration

Two new files, `administration-rfqs.spec.ts` (P3.2 on) and `administration-quotations.spec.ts` (P3.4 on), over the
world of `apps/api/tests/integration/helpers/administration-fixtures.ts`, which gains `approvedRequest()`. The queue and
the PR's cancel extend `administration-purchase-requests.spec.ts`, and the policy's cases sit in the RFQ file.

- **The path.** PR approved; in the queue; RFQ drafted, issued and printed; three quotations with their files; bidding
  closed; comparison; award per line to two suppliers; signed copy; export. Each step asserts the document, its audit
  row and, where it has one, its event.
- **Authorization.** Per route: no key is 403; a key at another branch is 404; a department-scoped write key is 403;
  `.view` alone cannot write; `.edit` cannot award; the policy key at branch scope and a delegated one are 403, on `GET`
  as on both `PATCH` routes, and `setting.edit` without the policy key is 403 on all three. A holder of `file.edit`
  without `.award` changes no file of an awarded RFQ through `/platform/files`.
- **The export** (listed here in P3.7, 2026-12-23). The file read back by a spreadsheet library and compared with the
  read cell by cell, the reader's Arabic seen on one row, for every status; `.view` without `.export`, and every buyer's
  key, 403; another branch 404, held or under the top bar; a department's grant and a delegate's on their own branch;
  the auditor's bundle; formulas, quotes and line breaks in a name and a note, the largest amounts and a negative one;
  `HEAD`; a refusal and a failed read before any header; a client that left; and the audit row of each.
- **The queue.** Oldest approval first, within the reader's scope; an awarded line stays, and its hint says so. An RFQ
  is drafted from nothing outside that scope, and a create under another branch's top bar is 400 and leaves no draft.
- **Refusals.** Every row of §4.4 that a unit case cannot reach: a source outside the caller's scope, a foreign,
  archived or blocked file, a selection whose supplier has been retired, a type or a size the category refuses, a second
  live quotation, one file used twice, a stale version, an act from a wrong status of either document.
- **Accepted, and pinned as such.** A quotation whose scan is still pending; one already past its validity, shown
  `expired` and not counted. A draft cancelled takes no number. A retired supplier's
  quotation, recorded and not counted. The award's stored figures, its lowest offers and why each other offer did not
  count stay as they were after the policy changes, a file is blocked or made good, or a supplier is retired or taken
  back, in the comparison and on the sheet; an award without the reasons, as P3.6 stored it, is still read, and lays
  none on a file or a supplier (P3.7). Item 15's three exposures: `.edit` with `file.edit` while `evaluating`, and
  `.award` with it while `awarded`, change a quotation file; a file of another type, filed in another category and moved
  into the quotations', backs one, and a quotation's file moved out takes its next version by the other category's
  rules; and Files audits each; archiving the cheapest offer's file while `evaluating` still leaves any other choice
  asking for its justification.
- **Races**, driven by the hooks of §1.4 item 13: an award against a withdrawal; bidding closed against a recording and
  against a file replace; two recordings for one supplier; a cancel against a recording; twenty issues at once, whose
  numbers have no gap.
- **OD-28.3.** The cancel is refused naming the RFQ, for each status in `RFQ_HOLDS_PR`; it passes once the RFQ is
  cancelled or awarded.
- **The signatories.** A holder of the policy key without `setting.edit` saves them, with one `settingChanged` row per
  changed value; a value not sent stays as it is; a blank title is 400 and a blank name is taken. `GET
  /procurement-policy` answers the new names. A draft's paper and the next issue carry them, and an RFQ already issued
  keeps its own.
- **Reminder.** Silent on the response day itself, even when its hour has passed; sent the next day, not repeated on a
  second run, silent once bidding is closed. Two runs at once send one; one that closes while the run is under way gets
  none; a failed send fails the run, and the next one sends it (added while building, 2026-12-23).
- **The notices of an approval and of a close** (added while building, 2026-12-23). Every holder of the key at
  organization scope who may open the record, once each, the actor among them; no branch's holder, one reaching every
  branch included, no delegate, no holder of another key and nobody who cannot open it. A close with no offer, or with
  its only one withdrawn, expired or without its file, which was deleted, tells nobody; one whose file is archived does.
  A notice that cannot be sent leaves the approval or the close as it was recorded, and the approval announced. An
  issuer whose account is disabled, or whose role was revoked, is still reminded.
- **The policy** (added while building, 2026-12-22). A stale version is 409 and writes nothing; of two saves at once the
  first to land stands; the same bands sent again leave the version as it is; a first read after a failed seed writes
  the default, once however many read at the same moment. A signatory's value put back is written while the settings'
  cache still holds it.
- **Seed.** Run twice: one policy row, unchanged after an edit; two categories; one counter row for the year.
- **Added at the close** (2026-12-23), for clauses of §16 that held in the code with a test weaker than their words, or
  none. A withdrawal, landed first, of the very offer the award chose. An offer whose file was deleted, refused at the
  award as an archived one's is. The comparison read just before an award, against what the award stores. A partial
  offer chosen, and a pending file at the award. The policy's bands in no record, no row of the register and no exported
  file. A holder of the platform's file keys without `.award`, who changes no file of an awarded RFQ, nor either holder
  any of a cancelled one, on each of Files' six routes that change a stored file. The signed copy changed by `.award`
  with a file key. Two signatories changed in one save. A sheet printed after the names changed. In the web,
  `apps/web/src/shared/lib/list-exports-branch.spec.ts`: five lists' exports under the chosen branch, and under none
  when none is chosen.

### 12.3 Existing tests and counts that change (RK-17)

"Module" is `apps/api/src/modules/administration/`.

| Pin | Today | After P3 | Slice |
|---|---|---|---|
| Module `administration.module.spec.ts:59-128`: keys, pages, prefixes, collections | pages 10 to 50; 7 prefixes; 7 collections | six keys, pages 60 and 70, two prefixes, three collections more | P3.2, P3.4 to P3.7 |
| the same `:122-126, :147-178`, scheduled tasks | 1 | 2 | P3.8 |
| the same `:130-145`, file entities | 2 | 3 | P3.4 |
| the same `:334-557`, bundles | — | §9.3 | P3.2, P3.5 to P3.7 |
| the same `:604-620`, topics | 6 | 9 | P3.2, P3.4, P3.5 |
| the same `:668-736, :789-856`, route census | the PR's | the queue, the RFQ and the policy routers; the RFQ router's seven for quotations, two of them behind the upload intake (P3.4) | each |
| the same `:755-762, :858-866`, unit-lock registrants | 1 | 2 | P3.2 |
| API integration `administration-catalog.spec.ts:165-227`, the seeded bundles (left out of this table until 2026-12-22) | — | §9.3 | P3.2, P3.5 to P3.7 |
| Module `administration-indexes.spec.ts:149-254, :395-446, :461-499` | 7 models; two exemption sets; the seed's steps in order, each catching its own failure (`:395-446`, not described here until 2026-12-22); the writing methods | 10; three (§6.4); each slice's new step in its place, P3.3's the RFQ counter's; and P3's (§7.3) | P3.2 to P3.6, P3.8 |
| Module `shared/org-authority.spec.ts:37`, and beside it (left out of this table until 2026-12-22) | the master-data keys, and a message naming their one register | the policy's key, and a message that fits it too | P3.5 |
| Module `administration-scope-guards.spec.ts:46-111`, and beside `:212-260`, `:313-449` | three kinds | three repositories and two kinds more (§6.7); from P3.3, `branchDocument`'s acts each under their own key; from P3.6, the award's act and its status move, the signed copy's link, and `rfq-comparison.ts` among the callers of the quotations' index (P3.6 left out here until its review, 2026-12-23); from P3.7, the file's load under the export key; from P3.8, `rfq-notices.ts` among the callers of the quotations' index too | P3.2 to P3.8 |
| Module `procurement/rfqs/rfq-lifecycle.spec.ts:94-99`, the RFQ's declared keys (left out of this table until P3.7, 2026-12-23) | — | the `.award` key, then `.export`, which no row of the table names | P3.6, P3.7 |
| Module `procurement/rfqs/rfq-comparison.spec.ts:213-262` and `administration-quotations.spec.ts`'s case of an awarded RFQ read later (added in P3.7, 2026-12-23) | the file and supplier flags of an awarded RFQ are today's | the ones it stored (§7.6) | P3.7 |
| `apps/api/src/shared/utils/csv.spec.ts`, a formula behind a leading tab or line break (added in P3.7's review, 2026-12-23) | an apostrophe before the tab | and one before the formula, which may begin a cell of its own (§8.4) | P3.7 |
| Module `procurement/purchase-requests/purchase-request-guards.spec.ts`, the order in which a cancel asks its checks (left out of this table until 2026-12-23) | the status, then the lines a later document claimed | and the RFQs that cite it (§7.8) | P3.2 |
| `apps/web/src/shared/lib/errors.spec.ts`, the words of a retired master-data reference (left out of this table until 2026-12-23) | the ones a request can name | a supplier too | P3.2 |
| Module `administration-isolation.spec.ts:178`, and its pairs `:141-168` | features reached through their index only | and three pairs: `quotations` and `purchase-requests` never import `rfqs`, nor `purchase-requests` `quotations` (§7.3; the third left out of this table until 2026-12-22) | P3.2, P3.4 |
| Module `administration.seed.spec.ts:76-97, :190-199`; contracts `modules/administration.spec.ts:355-371`, and the approved notice's audience in `apps/api/tests/integration/administration-purchase-requests.spec.ts:2547-2559` (both left out of this table until 2026-12-23) | 7 templates; the approved notice reads the `.cancel` holders | 9; the holders of `administrationRfq.create` | P3.8 |
| Module `shared/document-number.spec.ts:271-276` | casts `'rfq'` as another kind | an RFQ's number under the PR's series, no cast: two real kinds exist | P3.2 |
| contracts `modules/administration.spec.ts:119, :173, :296` | 1 kind, 1 prefix, 1 item lock | 2 of each | P3.2 |
| contracts `modules/administration-procurement.spec.ts:656-660` | `decided`, `ordered` | and `cited` | P3.2 |
| contracts `events/catalog.spec.ts:201-236` | 4 administration events | 7; `rfq` and `awarded` in the lexicon | P3.3, P3.6 |
| contracts `platform/notification-target.spec.ts` | 7 routes | 8 | P3.8 |
| `apps/api/src/platform/settings/settings-inventory.spec.ts:44-54, :121-132` | 66, then 67 with a setting of Fleet's | 73, and `registerAdministrationSettings` | P3.3 |
| `apps/web/src/modules/system-admin/settings/pages/SettingsPage.spec.tsx:324-325, :544, :766, :773, :778, :781` | 76, then 77 with the same | 83 | P3.3 |
| `apps/web/src/modules/system-admin/settings/lib/settings-view.spec.ts:240-252`, the departments in their order (left out of this table until 2026-12-22) | 7 | 8 | P3.3 |
| `apps/api/src/seed-navigation.spec.ts:115`; `apps/api/tests/integration/auth-seed-login.spec.ts:67`, and its comment's sum `:370-379` | 172, then 173 with a row of HR's; 6 of them the module's | 174 then 175; 7 then 8 | P3.W1, P3.W3 |
| the same `auth-seed-login.spec.ts:349-356` | names four of the module's routes | and the two new ones | P3.W1, P3.W3 |
| `apps/api/src/seed-navigation-administration.spec.ts:48-105, :143-154, :185-194` | 6 rows | 8 rows, two icons, the rowless routes | P3.W1 to P3.W3 |
| `apps/api/tests/integration/administration-warehouses.spec.ts:837` | six rows | 7 then 8 | P3.W1, P3.W3 |
| `apps/web/src/platform/realtime/realtime.spec.ts:180-214` | — | three topics mapped | P3.2, P3.4, P3.5 |
| Web module `administration-realtime.spec.ts`, the policy's row and the title on what reaches the RFQs; there and in `api/administration-keys.spec.ts`, what the policy's saves re-read, which P3.W3 pinned (left out of this table until 2026-12-23) | the policy's own page alone | `rfqs` too | P3.W2 |
| the same, the hooks that write (left out of this table until 2026-12-23) | 5, each with `RFQ_SUBTREES`; the record waits for the response time | 13, three with callbacks of their own; it waits for a scan first | P3.W2 |
| Web module `lib/rfq-view.spec.ts` and `pages/rfq-detail-screen.spec.tsx`, the acts drawn, the panel of a first read that failed, the retry of a failed read and the drawings of the record (left out of this table until 2026-12-23) | `recordQuotation`, `award` and `signedCopy` draw nothing; the panel is the shared `ErrorState`; the retry reads the record | `signedCopy` alone draws none in the header; the panel is the module's `RecordErrorState` (§11); the retry reads what failed, of three | P3.W2 |
| Web module `lib/refusals.spec.ts`, `api/administration-keys.spec.ts` and `administration-i18n.spec.ts`, their closed lists (left out of this table until 2026-12-23) | the RFQ's family; two keys under an RFQ; 8 toast titles | and the quotation's, the award's and the files'; four; 16 | P3.W2 |
| Web module `pages/purchase-request-detail-screen.spec.tsx` and `pages/supplier-detail-screen.spec.tsx`, the viewer's source (left out of this table until 2026-12-23) | each file's own | `ModuleFileViewer.tsx` and what each hands it | P3.W2 |
| Web module `administration-routes.spec.ts:74-131, :228-239, :306-327` | 11 paths; editors for the PR alone | 15, then 16 with P3.W3, which came before P3.W2, then 18 ("15, 17, then 18" until 2026-12-23); editors for the RFQ and the quotation; 8 rows and their tiles | P3.W1 to P3.W3 |
| the same spec's `:137`, one guard more per editor route (left out of this table until 2026-12-22) | 2 | 3, then 5 | P3.W1, P3.W2 |
| Web module `administration-api-contract.spec.ts:48` | 7 routers | 8 then 9 | P3.W1, P3.W3 |
| the same spec's case of the RFQ's routes, and its list of clients without a `del` (left out of this table until 2026-12-23) | 8 routes, 5 answers with the RFQ or nothing, no `del` | and 13 routes, 8 such answers and 4 with the quotation or nothing, one `del`, the signed copy's | P3.W2 |
| Web module `administration-realtime.spec.ts`, `administration-i18n.spec.ts`, `api/administration-keys.spec.ts` | — | the new keys and words | P3.2 on |
| `apps/web/src/shared/lib/print-window.spec.ts:138-156`; `browser-files-latin.spec.ts:39-86`, and its second list `:101` for a writer whose own spec builds the file (left out of this table until 2026-12-22) | — | `rfq-print.ts` | P3.W1 |
| `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts:48-53, :354-373` | — | the new pages | P3.W1 to P3.W3 |
| Web module `pages/home-screen.spec.tsx`, the case of the RFQs' tile (left out of this table until 2026-12-23) | calls it the last | no longer the last: the policy's is | P3.W3 |
| `scripts/check-page-registry.mjs`'s report | 145 pages; 484 of 514, then 485 of 515 with a key of Fleet's; after P3.2, a page of HR's, one of ATM's and two keys of Fleet's, 148; 493 of 523; after P3.5 and one more page of HR's with its key, 150; 495 of 525; after P3.6, 150; 496 of 526 | 150; 497 of 527; 498 of 528 as P3 closes, with a key of HR's | P3.2, P3.5 to P3.7 |

The lines given into `administration.module.spec.ts` are the file's as P3.8 leaves it, merged after P3.7 (2026-12-23).

**Unchanged, and checked to be:** `EXPECTED_DYNAMIC_SITES` (18: every P3 audit site is literal); the error codes of
`errors.spec.ts` (no new one); `stream-rows.spec.ts` (§8.4); the verbatim list of
`apps/web/src/platform/localization/formal-arabic.spec.ts:103-111`; the department references, since a source stores no
department (`apps/api/src/org-catalog-migration/references.spec.ts:192-204`); the workforce reset's 21 untouched
collections (`apps/api/tests/integration/workforce-reset.spec.ts:387`);
`docs/06-security/permission-matrix.generated.md`, which lists the platform's own catalog and no module key.

## 13. The file list

The write allowlist per slice (design §18.4): a pull request that needs a file outside its rows says so and why. Each
spec sits beside its file and is not listed; §12 names those that change elsewhere.

### 13.1 API and contracts

| File | Is | Slice | Purpose |
|---|---|---|---|
| `procurement/purchase-requests/purchase-request.routes.ts`, `.controller.ts`, `.service.ts`, `.repository.ts`, `purchase-request-lifecycle.ts` | changed | P3.1, P3.2 | the queue; `sourceableQty` and the sourceable-lines read; the cancel's `cited` check |
| `procurement/purchase-requests/purchase-request-citations.ts` | new | P3.2 | the registry of §7.8 |
| `procurement/purchase-requests/purchase-request-rules.ts` | changed | P3.2 | the requester's refusal by the placement's problem; `citedRefusal`. Left out of this list until 2026-12-22 |
| `procurement/purchase-requests/index.ts` | changed | P3.1, P3.2 | exports the read, the registry and `branchSnap` |
| `procurement/purchase-requests/purchase-request-notices.ts` | changed | P3.8 | PRQ-2 (a)'s audience |
| `shared/daily-sweep.ts`, `shared/notices.ts`; `procurement/purchase-requests/purchase-request-sweeps.ts` | new; changed | P3.8 | the loop of a daily sweep and what every notice says, moved out of the purchase requests' two files so that the RFQs' share them; and who of central buying a notice tells (P3.8's review). Left out of this list until 2026-12-23 |
| `people/placement.ts`, `people/index.ts`; `purchase-request.service.ts` | new, changed | P3.2 | the creator's placement read, moved out of the PR's create so that both creates share it; each words its own refusal |
| `procurement/rfqs/`: `rfq.model.ts`, `rfq.repository.ts`, `rfq.service.ts`, `rfq.controller.ts`, `rfq.routes.ts`, `rfq-lifecycle.ts`, `rfq-rules.ts`, `rfq-audit.ts`, `index.ts` | new | P3.2, then changed | the document and its acts |
| `procurement/rfqs/rfq-citations.ts`, `rfq-item-lock.ts` | new | P3.2 | the two registrants |
| `procurement/rfqs/rfq-papers.ts`, `rfq-events.ts` | new | P3.3, changed in P3.6 | the paper DTOs; the events |
| `procurement/rfqs/rfq-files.ts` | new | P3.4, changed in P3.6 and P3.7 | the two categories' `ensure`; the `rfq` authorizer; upload, replace, check, states and bytes, of both slots |
| `procurement/rfqs/rfq-comparison.ts` · `rfq-export.ts` | new | P3.6 · P3.7 | §7.6 · §8.4 |
| `procurement/rfqs/rfq-notices.ts`, `rfq-sweeps.ts` | new | P3.8 | §11 |
| `procurement/quotations/`: `quotation.model.ts`, `quotation.repository.ts`, `quotation.service.ts`, `quotation-lifecycle.ts`, `quotation-rules.ts`, `quotation-audit.ts`, `index.ts` | new | P3.4, changed in P3.6 | the document, without routes of its own |
| `procurement/procurement-policy/`: `procurement-policy.model.ts`, `.repository.ts`, `.service.ts`, `.controller.ts`, `.routes.ts`, `index.ts` | new | P3.5 | the policy, and the signatories' route |
| `procurement/suppliers/index.ts`, `supplier-snapshots.ts` | changed, new | P3.2, P3.4 | exports `activeFor`; the supplier's snapshot |
| `administration.settings.ts`, `shared/signatories.ts` | new | P3.3; the second changed in P3.5 | the six signatory settings; the one read of them, whose map of each role's two settings the policy's save writes by |
| `administration.module.ts`, `administration.seed.ts`, `administration-indexes.ts`, `administration.mappers.ts`, `administration-roles.ts` | changed | each | registration, seeds, mapping, bundles |
| `shared/master-data.ts` | changed | P3.4 | the 409 of a duplicate, and its re-read after a unique index refused, take the quotation's two fields beside the master rows' three. Left out of this list until 2026-12-22 |
| `shared/file-upload.ts` | changed | P3.4 | a body that is not one file under `file` is 400 and not 500, on this slice's two upload routes, and so on the supplier's and the request's, which share the intake. Left out of this list until 2026-12-22 |
| `shared/org-authority.ts` · `shared/test-hooks.ts` | changed | P3.5 · P3.4, P3.6 | the policy key, and a message that also fits it · the hook points |
| `apps/api/src/platform/realtime/realtime-registry.ts` | changed | P3.2, P3.4, P3.5 | the topics |
| `apps/api/src/seed-navigation.ts` | changed | P3.W1, P3.W3 | the two rows. P3.W2 changes its spec alone, which lists the module's routes without a row (§12.3) |
| `packages/contracts/src/`: the five files of §5 | changed | §5 | contracts |
| `apps/api/src/shared/utils/csv.ts`; `apps/api/src/platform/audit/audit.export.ts`, `apps/api/src/modules/atm/register/register-export.ts` | new; changed | P3.0 | the CSV helpers, and the two re-exports (§1.4 item 8) |
| `apps/api/src/shared/utils/csv.ts` | changed | P3.7 | the guard stops a cell that begins with a line feed (§8.4; added while building, 2026-12-23), and both helpers a separator other than the comma (added in review, the same day) |
| `apps/api/src/platform/files/file.service.ts`, `file.repository.ts`, `index.ts` | changed | P3.0 | `statesOf`, and its answer's type `FileState` exported (§1.4 item 18) |
| `apps/api/src/modules/hr/attendance/day-records/attendance-export.ts`, `apps/api/src/app.ts` | changed | P3.0 | the export answers with the branch it was narrowed to, and that header is exposed to a web client on another origin (§1.4 item 7; added in review, 2026-12-22) |

### 13.2 Web

| File | Is | Slice | Purpose |
|---|---|---|---|
| `apps/web/src/shared/lib/api-client.ts` | changed | P3.0 | PC-5 |
| `modules/atm/api/register-api.ts`, `modules/hr/recruitment/applicants/api/applicant-api.ts`, `modules/system-admin/audit/api/audit-api.ts` under `apps/web/src/` | changed | P3.0 | their list exports call `downloadExport` (§1.4 item 7; added in review, 2026-12-22) |
| `components/SupplierDocuments.tsx`, `components/PurchaseRequestAttachments.tsx` | changed | P3.0 | one comment each, which said that `fetchBlob` reads no error body (added while building, 2026-12-22) |
| `apps/web/src/modules/hr/attendance/export-name.ts`, `api/attendance-api.ts` and `pages/DailySheetPage.tsx` beside it | changed | P3.0 | the daily file named for the branch it was narrowed to (§1.4 item 7; added in review, 2026-12-22) |
| `pages/EmployeeMonthPage.tsx`, `components/EmployeeAttendanceTab.tsx` beside them | changed | P3.0 | one employee's days are asked for without the branch (§1.4 item 7; added in review, 2026-12-22) |
| `apps/web/src/shared/lib/errors.ts`, `lib/refusals.ts` | changed | with each act; those of P3.2's and P3.3's acts with P3.W1, and P3.4's and P3.6's with P3.W2 | the refusals' words, `en` and `ar`. P3.2 words the one refusal an existing screen can meet, the PR cancel's `cited`, and names a retired supplier in the shared sentence of `errors.ts`, which P3.W1's screens are the first to meet; the refusals of an RFQ's create, edit, issue, close, cancel and print are first met on P3.W1's screens, which bring their words (corrected in P3.3's review, 2026-12-22: this row said "with each act" alone). The refusals of a quotation's acts are first met on P3.W2's editor, which brings theirs (stated in P3.4, 2026-12-22). The refusals of the award, of its sheet and of the signed copy are first met on P3.W2's award dialog and signed-copy card, which bring theirs (stated in P3.6's review, 2026-12-23). `errors.ts` did not change in P3.W2: every code had its sentence there, and only the details lacked one (2026-12-23) |
| `apps/web/src/platform/realtime/invalidation-registry.ts` | changed | P3.2, P3.4, P3.5, P3.W2 | the topics' keys; from P3.W2 the policy's topic reads the RFQs too (§10; added while building, 2026-12-23) |
| `api/administration-keys.ts` | changed | P3.2, P3.W1, P3.5, P3.W2, P3.W3 | `rfqs`, `procurementPolicy`; the keys of the queue, the register and the record; the policy's (P3.W3), an RFQ's quotations and its comparison (P3.W2), both left out of this row until 2026-12-23 |
| `apps/web/src/modules/system-admin/settings/lib/settings-catalog.ts` | changed | P3.3 | the department, its section and one placement for the namespace the six keys share, as Fleet's report keys have (six placements here until 2026-12-22) |
| `apps/web/src/platform/localization/i18n.ts` | changed | each | the words |
| `api/rfqs-api.ts`, `api/rfqs-queries.ts` | new | P3.W1, changed in P3.W2 | calls and queries |
| `pages/AwaitingSourcingPage.tsx`, `RfqsPage.tsx`, `RfqDetailPage.tsx`, `RfqEditorPage.tsx` | new | P3.W1 | §9.4 |
| `components/SupplierPicker.tsx`, `RfqActionDialogs.tsx`, `RfqStatusBadge.tsx` | new | P3.W1, dialogs changed in P3.W2 | the picker, the dialogs, the badge |
| `lib/rfq-view.ts`, `lib/rfq-form.ts`, `lib/administration-letterhead.ts`, `lib/rfq-print.ts` | new | P3.W1, print and view changed in P3.W2 | view rules, the form, the papers |
| `rfq-fixtures.ts` | changed | P3.W2 | the quotations, comparisons, awards and sheets the specs draw (added while building, 2026-12-23) |
| `components/SourcingLinesDialog.tsx`, `RfqCitations.tsx` | new | P3.W1 | the editor's lines from the queue; the RFQs that cite a line, drawn in the queue and in that dialog (split from the rows above, 2026-12-22) |
| `components/act-dialogs.ts`; `PurchaseRequestActionDialogs.tsx`, `lib/purchase-request-view.ts` | new; changed | P3.W1 | what the two documents' act dialogs share, moved out of the PR's; the PR cancel's RFQ numbers (§9.4; added while building, 2026-12-22). The wait for a re-read, and what it came to, are shared since 2026-12-23 (design §22, the entry after P3.W1's) |
| `components/AdministrationDialogFrame.tsx` | changed | P3.W1 | an alert that draws a link beside its words (added while building, 2026-12-22) |
| `api/purchase-requests-api.ts`, `api/purchase-requests-queries.ts`; `api/suppliers-api.ts`, `api/suppliers-queries.ts` | changed | P3.W1 | the queue's read; the supplier picker's search (added while building, 2026-12-22) |
| `components/CatalogSelect.tsx`, `pages/SuppliersPage.tsx` | changed | P3.W1 | the keys that read the categories, moved from the page, for the picker's filter (added while building, 2026-12-22) |
| `rfq-fixtures.ts` · `screen-fixtures.tsx` | new · changed | P3.W1 | the RFQs the specs draw, on invented data · an account with a home branch (added while building, 2026-12-22), and a read that failed over the data it held (added in review, 2026-12-22) |
| `pages/QuotationEditorPage.tsx`; `components/QuotationsCard.tsx`, `RfqComparison.tsx`, `AwardDialog.tsx`, `RfqSignedCopy.tsx`; `lib/quotation-form.ts` | new | P3.W2 | quotations and award |
| `components/QuotationLineFields.tsx`, `ReplaceQuotationFileDialog.tsx` | new | P3.W2 | a line of the editor, and the replacement of a stored file, which the record and the editor both open (split from the row above, 2026-12-23) |
| `components/ModuleFileViewer.tsx`; `PurchaseRequestAttachments.tsx`, `SupplierDocuments.tsx` | new; changed | P3.W2 | the module's one viewer of a stored file (§9.4), and the two that had their own (added while building, 2026-12-23) |
| `lib/purchase-request-view.ts`, `pages/PurchaseRequestDetailPage.tsx` | changed | P3.W2 | a person's name as the directory reads it, moved so that the RFQ's record and its quotations' card share it (added while building, 2026-12-23) |
| `pages/RfqDetailPage.tsx`, `PurchaseRequestDetailPage.tsx` | changed | P3.W2 | the RFQ's cards and dialogs (§9.4); on both, the line that a record not found under one branch's top bar needs (§11; added in P3.8's review, 2026-12-23) |
| `components/RecordErrorState.tsx`; `screen-fixtures.tsx` | new; changed | P3.W2 | that line, for both records and the quotation's editor · a branch chosen in the top bar (added in review, 2026-12-23) |
| `pages/ProcurementPolicyPage.tsx`, `components/SignatoriesCard.tsx`, `api/procurement-policy-api.ts` | new | P3.W3 | the policy, and the signatories' card |
| `components/QuotationBandsCard.tsx`, `lib/procurement-policy-form.ts`, `api/procurement-policy-queries.ts` | new | P3.W3; the RFQs' key in the last, P3.W2 | the bands' card, split from the page; the two forms' rules; the read and the two saves (added while building, 2026-12-23) |
| `routes.tsx`, `pages/AdministrationHomePage.tsx`, `pages/PurchaseRequestsPage.tsx` | changed | P3.W1 to P3.W3 | routes, tiles, the link to the queue |

The `ui-consistency` checklist of a web slice may merge or split the components of that slice's rows; the pull request
says so.

### 13.3 Docs

Every slice adds its bullet to `CHANGELOG.md`, its "built" entry to design §22, any later answer of the owner to design
§16.12, and to this file the corrections found while building, dated.

## 14. What P3 does not touch

**Left to later phases:** §1.3.

**Left alone.**

- **The approvals engine.** No approval type: an award is one person's act under `.award` (OD-24 A).
- **The platform.** Under `apps/api/src/platform/` only these change: Files' `statesOf` and the audit export's one
  re-export (P3.0), the realtime registry (P3.2, P3.4, P3.5) and the settings inventory's spec (P3.3). Nothing changes
  under `packages/contracts/src/permissions/`. No new audit verb, no server PDF (design §11.6.7).
- **PC-7 and PC-11.** An RFQ has no `own`-scope reader (design §7.1), and nothing is exported in the browser.
- **The PR's claim fields.** `orderedQty` and `orderStatus` are read, never written.
- **Other modules.** P3.0 makes four of their exports follow the branch switcher,
  names one export for the branch it was narrowed to, and makes ATM's formula guard a re-export (§1.4 items 7 and 8);
  P3.7 widens that guard and the escaping, in ATM's, HR's and the audit trail's files too (§8.4);
  P3.3 adds this module's settings to system-admin's catalogue and re-pins its page's spec.
- **Warehouses and stock**, not at all. Items gain a unit-lock registrant and nothing else.

**Considered, and left out** because nothing in §16, an adopted default or a cited design section needs it, beside what
§1.2's readings and §1.4 item 16 leave out:

- An index in the queue's order: `ix_sourcing` already narrows the read to approved PRs not fully ordered
  (`procurement/purchase-requests/purchase-request.model.ts:311-313`), and the page is sorted in memory.
- `ix_status_due` on RFQs: the reminder reads the issued RFQs once a day.
- The citing RFQs on the PR's detail: the queue shows them, and the cancel's refusal names them.
- Numbers on the two home tiles; date filters and a quotation count on the RFQ register; a supplier filter preset from
  the lines' item categories, which `SupplierPicker` offers as a plain filter.
- Routes for a signed copy's earlier versions: no P3 screen shows them, and Files keeps them (design §1.6).

## 15. Migration posture

- **No migration.** Collections, indexes, counter rows, categories, templates, the policy row and bundles are created if
  missing, by the seed and by the first write (design §15.3.2). Order in the seed: indexes, counters, categories,
  templates, the policy row, roles. No go-live load.
- **The owner's rule.** No destructive operation and no production migration without the owner's explicit approval
  (design D-17). P3 needs neither.
- **Deploy.** The API and the worker deploy together: P3.8's task runs in the worker. A web slice deploys with or after
  the API slices it depends on. No new verb, so RK-29 does not arise.
- **Setup before the owner's acceptance**, on staging: the bundles of §9.3 given to test users at organization scope,
  the policy page read and the signatories' names typed on it, and an approved PR with several lines. Still owed
  (2026-12-23).
- **Rollback** (RK-30). Each pull request rolls back as a whole, by a revert.
  - The boot sync deletes the registry rows of keys no longer declared, and the seed resets the bundles, which get them
    back on redeploy. A role made by hand keeps the keys in its document: it cannot be granted while they are
    undeclared, and they take effect again on redeploy (`apps/api/src/platform/rbac/rbac.service.ts:484-499, 640-645`).
    If the rollback is meant to last, the operator takes them out of such roles.
  - Collections, their documents, counter rows, categories, templates and the policy row stay.
  - A PR that a stranded RFQ cites can be cancelled again only if the rollback includes P3.2, since the registrant is
    then gone with the code. A revert that leaves P3.2 in place keeps the registrant, and P3.2 alone can neither close
    nor cancel an RFQ past draft: a PR cited by an issued or evaluating one refuses its cancel until P3.3 is back.
    *Corrected in P3.3's review (2026-12-22):* this said that any rollback frees it.
  - Any cleanup of data is an operator act the owner approves.

## 16. Exit criteria

Design §18.3's row for P3, widened with thresholds:

1. **P3.0.** Merged before P3.4. The list exports follow the branch switcher and are unchanged when no branch is chosen;
   previews, prints and single files behave as before.
2. **The machines.** RF1–RF7 and Q1–Q4 behave as §7 tables them, and no other edge exists; design §5.16's specs pass;
   `expired` is derived, and no quotation stores it (an award keeps the word among the reasons an offer did not count,
   §6.1; this said "never stored" until 2026-12-23).
3. **Numbers.** Twenty concurrent issues in one year give twenty numbers with no gap and no duplicate; a cancelled draft
   takes none.
4. **Races.** Award against withdrawal: exactly one commits, and no awarded RFQ names a withdrawn quotation. Close
   against recording: no quotation lands on an RFQ no longer issued. Two recordings for one supplier: one 201, one 409.
5. **OD-28.3.** Cancelling a PR held by an RFQ answers 422 naming every such RFQ, and succeeds once none holds it.
6. **The award.** Each rule of §7.5 refuses as §4.4 words it; the stored total, minimum and valid quotations, and why
   each other one was not valid, equal the comparison's at that moment, and do not change with the policy, a file or a
   supplier. The lowest offers change with none of the three, before the award or after it.
7. **Money.** Integers in storage; lines, adjustment and tax equal the total; no adjustment without a note; no price,
   line or total of a quotation above `MONEY_MAX_AMOUNT` (an award's total adds up several suppliers' lines and may pass
   it: this said "nothing" until 2026-12-23); EGP alone.
8. **The queue.** Only approved lines still to buy, oldest approval first, within the reader's scope, with their
   hints, which name the awarded lines.
9. **The export.** One audit row per download, only within `.export`'s scope; the file opens in Excel with its Arabic.
10. **The papers.** Both print through the one door, with the letterhead, Latin digits, formal Arabic and the «مسودة»
    and «ملغى» marks; the request shows no price.
11. **Files.** Quotation files are uploaded first (design §11.4) and read under the RFQ's own rule on every path (design
    §11.3). After bidding closes, and outside §4.2's acts, a file of the RFQ can be changed in two cases only: a
    quotation file by `.edit` with a platform file key while `evaluating`, and a quotation file or the signed copy by
    `.award` with one while `awarded`. No key changes a file of a cancelled RFQ. No quotation without its file; a
    blocked, archived or deleted file is refused at the recording and at the award; a pending one is accepted; one file
    backs one live quotation; type and size limits hold on every upload into the category; Files' own edit, which moves
    a file into it or out of it, asks neither, and a file moved out takes its next version by the other category's
    limits (§1.4 item 15; this said "type and size limits hold" until 2026-12-23).
12. **The policy.** Only the policy key at organization scope reads the policy or changes its bands, and no settings
    route can; the key held at one branch opens the page and is shown the API's refusal (§9.4; this said that only the
    first opens it, until 2026-12-23). Until the RFQ ends, its readers see the policy's bands in the comparison, which
    the award sheet's answer carries too, and nowhere else (§7.6; this named the comparison alone until 2026-12-23).
    Each change has an audit row with the bands before and after. The same key alone, without `setting.edit`, saves the
    signatories, each changed value audited, and an issued RFQ's papers keep the ones it was issued with.
13. **The gates.** Every pin of §12.3 re-pinned in its slice; all five CI jobs green, each within its own limit; CI
    minutes in each pull request (RK-01).
14. **The records.** A "built" entry per slice in design §22 with its rollback note; CHANGELOG bullets; any later answer
    of the owner logged in design §16.12.
15. **The owner's acceptance.** They are told, with §1.2's readings again, and accept on staging; a "P3 closed" entry
    records it, with the answers to P3Q-6 and P3Q-7. They are asked there about three things more, each built as a
    working default with no answer logged: that an award stores why each offer that did not count did not, which P3.6's
    review had left to them (§6.1; added in P3.7's review, 2026-12-23); that nobody is reminded in the place of an
    issuer who has left or moved to other work; and that a close with no offer left to award tells nobody (both §11;
    added in P3.8, 2026-12-23). They kept all three as built on 2026-12-23 («اعمل مقترحاتك وكمل», design §16.12). P2's
    criteria 8 and 15, its closing entry and Phase 1's criterion 9 are listed there as owed or as met.

**As they stand** (2026-12-23, on the tree P3.W2 leaves). 1 to 8, 10 to 12 and 14 are met, by the specs §12 names; 7, 11
and 12, and a clause of 2, were reworded to what is built, each where it says so. 9 is met but for one clause:
LibreOffice has opened an exported file with its Arabic, and Microsoft Excel itself has not. 13 is met but for the CI
minutes in each pull request: those before #964 leave them out, and design §22's closing entry records every one's. 15
is owed, with the set-up of §15 before it.

## 17. Risks

Likelihood (L) and impact (I) are H, M or L, judged before mitigation, as design §17 rates them.

| # | Risk | L | I | Mitigation |
|---|---|---|---|---|
| P3-R1 | **The policy record does not fit P4's bands** (approval types, the band's basis, the tolerance) | M | L | the record is the module's own and P4 adds fields to a band (§6.3) |
| P3-R2 | **Contention on one RFQ**: every quotation act writes it first | L | L | `unitOfWork` retries; at most 20 suppliers |
| P3-R3 | **PC-5 breaks or narrows another module's download**, since every module uses `fetchBlob` | M | M | no code of this module in P3.0; a spec per behavior (§12.1); the four narrowed exports named in it and in the CHANGELOG, and the header kept off single files (§1.4 item 7) |
| P3-R4 | **A category's rules are wrong once ensured** | L | M | types and sizes are an operator's edit; the owner hears of the one signed-papers category at the close, with the rest of §1.2's table |
| P3-R5 | **Pull requests above 500 lines**: all twelve (§3) | H | L | a feature's coupled files travel together (design §18.4) |
| P3-R6 | **A PR is cancelled in the instant an RFQ cites it** | L | L | the issue and the award read their sources again; P4's claim is the binding guard (§7.8) |
| P3-R7 | **No production use before P4** (P3Q-5), so faults show late | M | M | criterion 15's staging acceptance, on real suppliers' papers |
| P3-R8 | **An offer expires while bidding is being evaluated, or before its order** | M | L | before the award: choose another valid offer, or cancel (RF7) and ask again, since a quotation is not edited after bidding closes; after it: P4's order prices from the award and decides what a late order needs |
| P3-R9 | **Signatory names go stale**, since nothing tells their keeper that a post has changed hands | M | L | the policy page's holders keep them (P3Q-3); names default to blank, so a wrong name is typed, never shipped |
| P3-R10 | **P2's staging criteria stay owed** while P3 builds on P2 (its closing entry too, until P3's close, 2026-12-23) | M | M | §1 keeps them open by name; criterion 15 lists them |
| P3-R11 | **One person can draft, record, close and award**, since the procurement manager's bundle holds all three keys (OD-21 enforces no such pair), and prices are seen while bidding is open (P3Q-6) | M | M | from P4, pair B3 keeps the awarder off the purchase order's approval; until then nobody holds the roles in production (P3Q-5). Neither holds if production use is brought forward |

## 18. Review

Design review of this re-detail, **Full** preset, 2026-12-22, as the design-review skill runs it
(`.claude/skills/design-review/SKILL.md`), modeled on P2's record (`administration-module-phase-2.md`, §18). The feature
range is the front matter to §2; the detailed range starts at §3, the delivery plan. The review is the gate before P3.0,
P3's first code pull request (design §18).

- **Reviewers run.** A `egm-zoom-out`; B `egm-comprehension`; C `egm-design`, `egm-structural` and `egm-style`; the
  fixes; D `egm-zoom-out`, with A's findings; E `egm-implementation-readiness`, `egm-codebase-details` and
  `egm-style`. Not run: none.
- **Dropped under (a)–(d).** None in either round.
- **Round 1 (A–C): 40 findings, merged into 30 groups: 14 Major and 16 Nit, no Blocker. 29 fixed; one fixed in part and
  contested in part (below).**
  - *The award.* Only valid quotations count and only their offers may be chosen (Terms); the award stores which they
    were; a quotation gains the signed `adjustment`.
  - *Slices.* P3.0 also moves the CSV helpers and names the four exports that will follow the branch switcher; seven
    slices are named above 500 lines.
  - *Reads, policy and files.* The queue has one gate key, uses `ix_sourcing` and names awarded lines; the policy's
    `GET` answers the signatories and a save of them signals the policy page; item 15 accepts two exposures by name.
  - *What the owner hears.* Every reading has its reason, three are marked as departures (§1.2), and the owner is told
    of them before P3.0 and at the close; §1 states the problem; P3-R11 is added.
- **Round 2 (D–E): 32 findings, merged into 27 groups: 11 Major and 16 Nit, no Blocker. All fixed.**
  - *The award.* The lowest offer is judged over every live, unexpired offer, whatever became of its file or supplier,
    in place of round 1's valid ones, so neither can take the price to beat away; an ended RFQ reads as it ended (§7.6).
    An `adjustment` needs a note, is typed as a direction and an amount, and shows in the award dialog; a sum out of
    range is refused. Files' states come from a system read by id, in P3.0 (§1.4 item 18).
  - *Acts.* An RFQ's create is refused when the top bar leaves out its creator's branch (§4.2); the signatories' save
    sends only what changed; the comparison answers in every status; the reminder compares Cairo days (§11).
  - *The module's guards.* The scope, index and `ensureCollection` specs each say what gives way (§6.4, §6.7, §7.3), and
    §12.3 lists the pins that were missing.
  - *Rollout.* The rollback note says what a hand-made role keeps (§15); the check of role holders is one, before P3.0,
    and the owner decides on it (§9.3).
  - *Wording and length.* §3, §14 and criterion 11 say exactly what is touched; `sourceableQty` is told from `openQty`;
    the file tables say new or changed. §2's answered questions became a table, and design §22 alone lists C1 to C20.
- **Stage E run again**, with `egm-implementation-readiness` and `egm-codebase-details`: 6 findings, merged into 5
  groups, 2 Major and 3 Nit, no Blocker. All fixed, none contested; still open are P3Q-6 and P3Q-7 alone. `statesOf`
  also answers what a file's link stores (§1.4 item 18, §4.3); PR lines become RFQ lines by one rule (§1.2, §9.4), which
  §7.8's way out now fits; the RFQ's and the quotation's edits are partial (§4.1); a tie for the lowest preselects
  nothing (§9.4); the sources' read answers the PR's number (§7.7).
- **Contested, in part.** Round 1's "three readings reach the owner after the slice that fixes them", for the file
  categories: that part needs no question. OD-76's adopted answer already limits files to PDF and images, and OD-77 A
  keeps everything, so no retention period tells two signed-papers categories apart; types, size and retention stay an
  operator's edit (`apps/api/src/platform/files/file-category.service.ts:50-68`; `ensure` never changes a stored row,
  `:83-87`). Only a split after P3.6 is costly, and §1.2 says so. The finding's other parts are fixed or escalated.
- **Accepted, declined, open.** None.
- **Escalated.** P3Q-6 and P3Q-7 (§2), both from round 1. The owner answered both on 2026-12-22, each with its
  recommendation, while P3.4 was being built and before P3.6.
