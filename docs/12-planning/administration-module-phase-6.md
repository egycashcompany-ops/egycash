# Administrative Affairs — Phase 6: material requests, issues and returns (re-detail)

**Status:** v1.0 (2027-01-01), reviewed: its design review, which design §18 makes the gate before the phase's first
code pull request, is in this plan's §18. The owner started the phase on 2027-01-01: «ايوة كمل المرحلة السادسة كامله»
("yes, go on with the whole of Phase 6"). This is the plan of record re-checked against the code and re-detailed, as
design §18 and §21 require; design §22 records it. Its seven questions are built as working defaults, and are put to the
owner as this plan merges (§2).

The design is FROZEN v1.0, in four files: §0–§3 in [administration-module-design.md](administration-module-design.md),
§4–§7 in [administration-module-design-flows.md](administration-module-design-flows.md), §8–§14 in
[administration-module-design-integration.md](administration-module-design-integration.md) and §15–§22 in
[administration-module-decisions-and-phases.md](administration-module-decisions-and-phases.md). "Design §n" below means
those sections; a bare §n is this document's. The freeze covers D-1…D-22, the posting invariant of design §2.4.4, the
graph of design §3.6, the states and edges of design §5, the scope rules of design §7, the realtime rules of design §9
and every name design §2 fixes. Every departure from the frozen text is in §1.2 or §1.5, with its reason.

It builds on the five phases before it, and needs no new work of the platform: PC-2 (a cost center through the
directory) is asked only by OD-41 C, which was not chosen.

**Paths.** Code paths are from the repository root. Module paths are under `apps/api/src/modules/administration/` unless
they say otherwise: "the PR feature" is `procurement/purchase-requests/` there, "the receipt feature"
`warehouses/goods-receipts/`, "the supplier-return feature" `warehouses/supplier-returns/`, "the adjustment feature"
`warehouses/stock-adjustments/`. Contract paths that start with `modules/`, `events/`, `errors/` or `platform/` are
under `packages/contracts/src/`. Web paths in §9 and §13 are under `apps/web/src/modules/administration/` unless they
say otherwise. "P2's plan" to "P5's plan" are `administration-module-phase-2.md` to `-phase-5.md`. A bare `:n` cites the
file named last before it.

**Drift check** (design §18), on `main` at `e4883199`. Since P5 closed (`0aea6f529`) no file of the module changed: not
its API, its screens, its contracts, its integration specs or its documents. What changed around it, and matters here:

- each built entrypoint is loaded in a process of its own at the end of the build (`scripts/check-bundle-require.mjs`),
  so nothing here imports a file that reaches a model with `await import()`;
- every Arabic date of the web now opens with the mark U+200F (`apps/web/src/shared/lib/format.ts`), so a spec compares
  a printed date with the function's own answer;
- a page's title wraps instead of being cut (`apps/web/src/platform/layout/PageContainer.tsx`);
- HR can correct the last day of somebody who has left (`exitCorrection`), and does not say so by `hr.employee.exited`.
  Nothing here reads that day (§1.5 C4).

Each pull request re-pins the lines it touches, as design §19.1 does.

**Terms.** The terms of P5's plan, and of the plans that it takes over, hold: a **store**, a **stock document**,
**posting**, the **ledger**, a **leg**, a **balance**, **on hand**, the **ledger's door**, the **drafter**, the
**poster**, a **keeper** (whoever holds a document's `.create` key over the store's branch), the **named keeper**, a
**claim**, a **remainder cancel**, a **pair**, a **paper of record**, a **form**, the **concurrency classes** V, C, T
and A, and the register ids. P6Q-n are this document's questions (§2), and C-n the corrections of §1.5. It adds:

- A **material request**, or **MR**, «طلب صرف», asks one store for stocked items. In place of P5's use of the word,
  "request" alone means an MR here. The other kind is always called a **purchase request**, or **PR**, and "a request
  of either kind" means both.
- An **issue**, «إذن صرف», hands goods of an approved MR out of the store to one person, the **recipient**, «المستلم».
  It is a stock document: posting it takes the goods off the balance.
- A **stock return**, «مرتجع صرف», brings back goods of one posted issue. Who hands them over is the **returner**,
  «القائم بالإرجاع». An approver who sends a request back for a change **returns it for amendment**, as a PR's does; the
  two acts share nothing but the word.
- **Left to issue**, «المتبقي للصرف», is what an MR's line still asks for: `qty − cancelledQty − issuedQty`. An MR is
  **issuable** while it is approved and something is left to issue. The **remainder cancel** is the act that ends what
  is left, or a part of it.
- The **requests awaiting issue**, «بانتظار الصرف», are the keeper's list of the issuable requests.
- The **asking department** is the requester's, copied from the request. What an issue hands out is counted as its
  consumption (§1.2, OD-41 A), whoever carried the goods away.
- A **leaver** is a person whom HR's directory reads as `exited`.

## 1. Scope

**The problem.** Goods come into the stores since P5, and ECMS has no way to hand them out. A department asks on paper,
the keeper issues on paper, and a balance is right again only when somebody writes an approved adjustment with the
reason «صُرف على الورق», "issued on paper" (P5Q-9). Nobody can see which department took an item, or what a department
still waits for.

**The path.** A department's focal point writes an MR: the store, the items, the quantities. Their department's chain
approves it, and may lower a quantity. The keepers of the store's branch are told, and the request stands in their list.
A keeper writes an issue on it, for what the shelf can give and for a named recipient; posting the issue takes the goods
off the balance and raises what the request has received. The recipient signs the paper. When every line is issued or
cancelled the request closes. Whoever may cancel the department's requests may end what the store cannot supply; the
keeper may too, once part of the request was issued. Goods that come back enter on a stock return that cites its issue.

**When it starts.** The owner's rule is one phase at a time, each closed before the next (design §16.12, 2026-11-24).
They started P6 while these are still owed from the earlier phases: their acceptance of the five, the list of who holds
the ready-made roles, the papers on a real printer, the files in Microsoft Excel, and answers to P4Q-1…P4Q-9 and
P5Q-3…P5Q-8, whose defaults stand as built. None of them blocks a slice.

**There is no staging** (P5's plan §1). Every merge reaches production, where the pages can be opened; what is submitted
or posted there is real. §15 says what the first real request needs. What P6 leaves to later phases is in §14, and its
risks in §17.

### 1.1 What P6 builds

| # | Piece | From the design | Detailed in |
|---|---|---|---|
| 1 | Material requests, `administration_material_requests`, numbers `MR-{YYYY}-{seq:6}` taken at submission; approved as a PR is; attachments | §2.6, §4.3.4, §5.8 | §4, §6, §7 |
| 2 | Stock issues, `administration_stock_issues`, numbers `ISS-…` taken at posting; the movement kind `issue` | §2.6, §4.3.4, §5.7 | §4, §6, §7 |
| 3 | Stock returns, `administration_stock_returns`, numbers `RTN-…` taken at posting; the movement kind `issueReturn` | §2.6, §4.3.4, §5.7 | §4, §6, §7 |
| 4 | What an issue does to a request: issued quantities, `issueStatus`, its close; the remainder cancel, by the department or by the keeper | §5.8 rows 8 and 9, §5.12, OD-28 | §7 |
| 5 | The issue's paper, counted and audited; the return's form; signed copies of both; a return's evidence | §11.4, §11.6, OD-59 | §8 |
| 6 | The keeper's list of the requests awaiting issue, and the issues of one request | §7.10, §13.4 | §4, §9 |
| 7 | The notices of a request and of an issue, a daily reminder, requests on senior management's page | §5.8, §18.1 A3, OD-61 | §11 |
| 8 | Leavers: an audit row on each store whose named keeper has left (nobody is notified), and a daily cancel of the drafts of requesters who have left, purchase requests among them | §8.6, OD-44 | §7, §10 |
| 9 | What P5 left to it: the count of items at or under their minimum on the module's home page; the sentence about goods issued on paper is brought up to date | P5's plan §14, P5Q-9 | §1.4, §9.4 |

### 1.2 The owner's answers P6 applies

On 2026-11-24 the owner adopted every recommended default as the working answer (design §16.12). Those that earlier
phases applied in the same way (the engine, the yearly numbers, files kept for ever, no value of stock) are not
repeated.

| Decision | Answer | The reading P6 builds | Rejected, and why | What changing it later costs |
|---|---|---|---|---|
| OD-15 A | every issue is consumption | No item is lent, so an issue is never flagged when its recipient leaves | A returnable flag on items (B), or registered assets (C): each needs a list of what is out, and IT keeps its own devices already | A kind of item and that list |
| OD-38 A | department focal points ask | Whoever holds `administrationMaterialRequest.create` in their own department, with the role «منسق طلبات الإدارة» of P2. A request is for the requester's own branch and department | Any employee from the self-service page (B): many small requests that nobody in the department has gathered | A page and a scope |
| OD-39 A | the department's chain decides; quantities go down, never up | Type `administration.materialRequest`. The owner sets one chain for the company on `/system/approvals`, and a rung at the department's level is answered by each department's own approver. A cut at the decision is the line's `cancelledQty`, as on a PR | A second chain for the store: the keeper already decides what the shelf can give, by what they issue | One more type |
| OD-40 A | no issue without a request | `materialRequestId` is required on every issue | A direct issue for categories that the owner names (C), which design §16 finds as good: no such category has been named, and goods would leave with no approval | A null and a rule |
| OD-41 A | the requesting department is charged, «الإدارة الطالبة», and the recipient is recorded | **Consumption is counted by the asking department.** An issue copies it from its request, and it is what the item's card, the movements' file, the registers' filter and the events carry. The recipient's own department is on the issue and on its paper, and is counted nowhere (§1.5 C6). No cost center on any of the three documents | A cost center, picked (B) or the employee's (C): PC-2 first, and nobody asked for one | A field and PC-2 |
| OD-42 A | an approval reserves nothing | The later of two issues is refused, 422, when the shelf holds less than it asks. A draft issue reserves nothing either, and shows what is on hand now | A reserved quantity (B, and C for some items): a shelf could be full and give nothing, until somebody releases what a request holds | A second bucket of the balance |
| OD-43 A | a return cites its issue line, and every return posts | Each line says in what condition the goods came back, `good` or `damaged`, and both go back on the balance. A damaged line then leaves by an approved write-off. `issuedQty` never falls (OD-43 (i)): an issue on the wrong request is corrected by a return and a new issue on the right one, and the wrong request still counts as issued | Damaged goods that never enter stock (B): they would leave the books with nobody's approval. A return with no issue: an inflow that nothing limits | One condition |
| OD-44 A, and per act (i) | a leaver's drafts are cancelled; documents keep their filing snapshot; a recipient is refused only when HR says they have left | §7.9, §7.10. A returner may be a leaver | Cancelling all their requests (B): the department still needs the goods. Nothing (C): drafts that nobody can send | — |
| OD-28 A, 28.1 (ii), 28.2 (i), 28.4 (i) | with nothing issued a `.cancel` holder cancels the whole; once something was issued the keeper too may end the rest; a requester withdraws before the first decision | §7.2, §7.5. P6Q-4 says what that leaves a keeper who can give nothing | The `.cancel` key in the storekeeper's role (28.1 (i)): it would also cancel requests that nobody has decided yet | One line in a role |
| OD-59 A | the issue's paper is a record and its recipient signs it | Counted, each print audited, under `.print`. The return's is a form under `.view`. **An MR has no paper:** OD-59 A names none, and its record shows the chain | A printed MR, which the design gives only if OD-59 asks | A composer |
| OD-61 A | notices, in-app and e-mail | The list of §11.1. **The low-stock digest is not built:** P5 departed from it (P5's plan §1.2) and gave P6 a count on the home page, which needs no record of what was announced | The digest now: it waits for PX-2, the record of what was announced | PX-2, a task and a template; no data |
| OD-67, its fallback | «طلب صرف», «إذن صرف», «مرتجع صرف» until the company names its own papers | The titles of §8 | Waiting for the words | Words |
| OD-70 A for items, B for stores | a retired item may still leave and may come back; a store named by an open document does not retire | An issue and a return may carry a retired item; an MR's line may not name one. A store does not retire while a draft, submitted or approved MR names it, or a draft issue or return. Goods that a department holds do not keep it open: §7.11 says how they come back to a store that has retired since | The same rule for both, as P5 rejected it | One map |
| OD-75 A | a request is served by a store of its requester's branch | `warehouse.branchId === MR.branchId`, asked at each save and at submission (P6Q-1) | Any store, a central one included (B), or a list on each store of whom it serves (C): a request and its issues would belong to two branches. Several stores on one request (D): several keepers would share one document | §2's row P6Q-1 |
| OD-76 A | PDF and images | A request's attachments share the PR's category; a return's evidence and the signed copies use P5's | Any format: what the record cannot show is refused before it is stored | — |
| OD-84, D-2 | a posted document is never edited | An issue typed wrongly is returned. A new issue follows only as far as its request still has something left to issue; beyond that the department writes a new request (§2) | Editing it, or taking it back: its paper was signed | — |

### 1.3 Decisions taken here

Engineering decisions that the frozen text leaves open. Those that change its text are in §1.5.

| Item | Decision, and why | Rejected |
|---|---|---|
| 1 | **What an MR shares with a PR moves to one place first.** The cuts of a decision, their fold when an approver returns the request for amendment, the remainder cancel, who may withdraw, and a request's attachments are the same rules, applied to `issuedQty` instead of `orderedQty`. Two steps of every approval go with them, for three features hold a copy of each already: loading the document that somebody decides, and telling whoever decides next. P6.0 moves all of it with no MR in it (§3.1) | A second copy of about 200 lines of rules, and a fourth of the two steps, each to be mended everywhere. MRs importing the PR feature: a store would depend on procurement. One service for every approval document: their writes differ, and it would have to know them all |
| 2 | **An MR lives in `warehouses/material-requests/`,** as design §2.9 places it, and imports nothing of `procurement/`. Issues import it, returns import issues, and none is imported back (`administration-isolation.spec.ts`). What a request must know of its issues it asks through a registry that they fill when the process starts, `material-request-issues.ts`, as an order asks about its receipts (P5.5) | Requests reading the issues' collection themselves: each feature would depend on the other |
| 3 | **A draft issue on a request refuses what would end the request:** its cancel, as design §5.8 row 8 says, and a remainder cancel that leaves nothing to issue (C1). The refusal names who wrote the draft and its day, as a draft receipt's does on an order (P5's plan §1.2, OD-28 A), for somebody may be at the shelf; that keeper posts or cancels it. A remainder cancel that leaves something to issue goes through. The binding guard is still the write's own filter | Refusing every remainder cancel while a draft stands: a keeper who can give a part could not say so about the rest, and a forgotten draft would stop the department from cutting one line. P5 does not ask it of an order either |
| 4 | **An MR has no reason and no needed-by date,** because design §2.6 lists neither. It has `notes`, with the length limit of a PR's | The PR's two fields: the chain decides on the items, and nobody has asked for a date |
| 5 | **The store of a draft may be changed.** It changes neither who reads the request nor who decides it, for both stores are of its branch. The branch rule is checked again at submission | A store fixed for good, as on a stock document, where it gives the branch |
| 6 | **The requester's form gets its stores from a route of the requests,** `GET /material-requests/warehouses`: the active stores of the branch of the requester's own placement, or of a draft being edited, each as `{ warehouseId, code, name }`. A department's key reaches no whole branch, so the list of stores that a keeper may write on (`/warehouses/writable`) is empty for a requester | Opening that list to them: its rule is the whole branch |
| 7 | **An MR's line names a stocked, active item** and carries its unit. A unit that changed since the line was written is refused, as on an adjustment (409 `ADMINISTRATION_ITEM_UNIT_CHANGED`), and a request's line locks an item's unit like a PR's | A non-stocked item: nothing could be issued of it |
| 8 | **A requester is shown no quantity on hand.** It is `administrationStock.view`'s, which the role does not hold. The issue's form shows it to the keeper | Telling every department what every store holds |
| 9 | **The recipient is checked when the draft is saved and when it is posted.** Whether the keeper's key reaches them is asked at the save alone. The posting asks again whether they have left, and reads their name and placement again; when the directory does not answer, what the draft stored stands | Once, at the draft: a person may leave between the two |
| 10 | **The keeper's list is the requests' own register,** filtered by store to those awaiting issue, under `administrationMaterialRequest.view`, which the storekeeper's role gains. What is left to issue of one request, with what is on hand, is read by the issue's form under `administrationStockIssue.create` | A second work list, as receipts have: theirs crosses branches, and an MR never does |
| 11 | **The issues of a request are read from the issue feature,** `GET /stock-issues/of-request/:id`, by whoever reads the request, as an order's receipts are. An issue that the reader may not open has its number and no link | The requests importing the issues |
| 12 | **The person box is opened by the key of the document being written.** `GET /people` takes `for=`, which names that document, and answers within the scope of its key. The warehouse form keeps its two keys (C9) | One list of keys whose scopes add up, as design §7.8 has it: a keeper of one branch would be offered the people of another act. The save of a store checks its named keeper against the same list, so that choice would widen too |
| 13 | **On an item's card the other side of an issue is the asking department,** not the person. The card answers who consumed what, and the person is on the issue | A person's name beside each item, for everybody who reads stock |
| 14 | **A system cancel is one new path, shared by both kinds,** with no person behind it: `cancelledByUserId` null, which the record shows as «النظام» / "System", a fixed reason, and the row's `source` naming the task. Today's cancel always names a person (`procurement/purchase-requests/purchase-request.service.ts`) | The task acting as some account |
| 15 | **No export of the three registers.** Design §14.7 names no key for them. What was consumed leaves in the movements' file of P5, whose rows gain the asking department | Three more keys nobody asked for. A file made in the browser from the register's pages, which design §14.7 gives on request: nobody has asked, and it would hold less than the movements' file |
| 16 | **No separation pair between the request and the issue.** Design §6.6 names none for P6 beyond A1 and B1 on the request (P6Q-3) | A rule nobody gave |

### 1.4 What earlier phases left to P6

| What was left | Where it is said | Lands in |
|---|---|---|
| The sentence on the stock pages, that a balance leaves out what went out on paper | P5Q-9; the component `IssuedOnPaperNote` | P6.8 changes it to what is then true, and it comes off once the stores are put right (§9.4). The reason `issuedOnPaper` of an adjustment stays: each store needs it once more (§15) |
| A count of the items at or under their minimum on the module's home page | P5's plan §1.2 OD-61 A, §14 | P6.W5a, from `/stock-balances?level=low` and its total |
| `administration.item.belowMin` is sent by adjustments and supplier returns alone | P5's plan §10.3 | P6.5: an issue is what takes an item below its minimum |
| IT's read of recipients in every branch: whether this module needs its like | design §7.8 | Not built; P6Q-2 |
| Where the category of a request's files is made, once two features share it | design §22, P2.6's entry | P6.0: `shared/request-attachments.ts` |
| A moved requester loses sight of their submitted requests (L2) | design §16.12, 2026-11-29 | Built as OD-44 A says: documents keep their filing snapshot. Their drafts stay where they were filed too: whoever holds `.cancel` there ends them. Told beside §2's questions |
| The index `ix_responsible` on a store | design §2.3.5 | P6.7 |
| `administrationModels`, the workforce reset's list, and HR's list of name copies take every new collection | P5's plan §6.13 | the slice that makes each collection |

### 1.5 Corrections to the frozen text

| # | The frozen text | What P6 does, and why |
|---|---|---|
| C1 | Design §5.8: a draft issue refuses the cancel of an approved request (row 8). Of the remainder cancel it says nothing | It also refuses a remainder cancel that would close the request (§1.3 item 3) |
| C2 | Design §2.6: an MR has four indexes | A fifth, `ix_status_issue {status, issueStatus}`, for the daily reminder and senior management's page, which read across branches. A PR has its like, `ix_sourcing {status, orderStatus}` |
| C3 | Design §2.6: `ix_branch_status` ends in `businessDate` | In `createdAt`, as P5 corrected for its four (P5's plan §1.5 C16): a draft has no business date, and the register is by creation |
| C4 | Design §15.4, HR's row: a leaver is read as `exited` "with an effective date on or before the Cairo date" | `status === 'exited'` is the whole test. HR writes `exited` only when it applies an exit, and schedules one dated ahead (`apps/api/src/modules/hr/employee-management/employee-actions/employee-action.service.ts:301`, `:1074`); the import of a roster refuses a date ahead (`apps/api/src/workforce-import/run.ts:598-600`) |
| C5 | Design §14.5: P6 has a report of issues, grouped by department, item and month | P9's, with the other reports. Until then the register of issues filters by asking department, item and days, and the movements' file names the department on every row, for whoever may export stock (§14) |
| C6 | Design §2.6, §8.2: an issue keeps the recipient's department, and its event and its index carry it | They carry the asking department too, and the index is on it, `ix_department`: OD-41 A charges the department that asked, and a recipient may be of another (P6Q-2) |
| C7 | Design §5.8 rows 7 and 8: the cancel of a submitted request tells the approvers, and of an approved one nobody | The requester is told of both when somebody else did it, and of a remainder cancel: they wait for goods that will not come (§11.1) |
| C8 | Design §18.3: P6's routes do not name the store list, a request's issues, or a return's files | §4.1 adds them |
| C9 | Design §7.8: each document that names a person adds its key to the one gate of `GET /people`, and the scopes add up | Each document's box answers within its own key (§1.3 item 12) |
| C10 | Design §9.3: an issue signals the request when it is posted, and a return never | A draft issue signals it as well, for it holds back the request's cancel, and so does a posted return, for the request's page shows what came back (§10.1) |

## 2. Questions for the owner

Seven business questions arose. The owner asked for the whole phase, so each is a **working default**: P6 builds the
recommendation unless they answer otherwise. They are told of all seven as this plan merges, before the first code, and
again at the close; design §16.12 logs an answer when they give one. None of them holds a slice up.

| # | Question, and why it arises | P6 builds: the recommendation | Rejected | Changing it later |
|---|---|---|---|---|
| P6Q-1 | Which store serves a branch that has none? OD-75 A lets a department ask only a store of its own branch. If goods for every branch stand in one central store, the other branches cannot ask. **A fact is asked with it:** does one store supply more than one branch today? | (a) The adopted rule: a store of the requester's branch. A branch that asks needs a store of its own, whose goods arrive on an order or, from P7, by a transfer from another store. Until then a branch without one goes on asking on paper | (b) Any store may be asked, a central one among them: the request then belongs to two branches, and the keeper's reach, the screens that refresh and the register's scope all follow the store too. Built if the company works so | The rule at the save and the store list; the keeper's read by the store's branch; a second signal; one field on the request, its store's branch, which in the requests stored before is their own |
| P6Q-2 | May the recipient be from another branch than the store's? | (a) Only where the keeper's own key covers that branch too. A keeper of one branch names people of that branch. The box starts with whoever asked. Goods count for the department that asked, whoever collects them (OD-41 A) | (b) Everybody in the company, as IT's hand-over box does: a keeper could then look up any employee of any branch | One read and its gate |
| P6Q-3 | May one person approve a request and then issue it, or issue goods to themselves? | (a) Yes, with no rule: the design names no such pair, and a small branch may have one person for both. The record shows who approved, who posted and who received, and the recipient signs | (b) Whoever approved never posts, or (c) the poster is never the recipient: a branch with one such person could not issue at all. Either would be refused at the posting, as pair A2 refuses a receipt's | One function and its words (§7.8) |
| P6Q-4 | A keeper finds that they can give nothing of an approved request. Who ends it? | (a) Whoever may cancel the department's requests, as OD-28.2 (i) says: the Administrative Affairs manager, and the department's approver if their role is given that key (§15 step 1). The keeper's page says so, and the keeper tells them; until somebody ends it, the request stays in the keeper's list. The requester is told when it is ended. Once something was issued the keeper may end the rest themselves, with a reason | (b) The keeper too: a department's approved request would end without the department | One key in one rule |
| P6Q-5 | What does a return say of the goods? The design asks for a condition and a reason and gives no words | (a) Condition: «سليم» (good), «تالف» (damaged). Reasons: «زائد عن الحاجة» (surplus), «صُرف خطأً» (issued in error), «عيب في الصنف» (defective), «أخرى» (other), the last with words. **Both conditions go back on the balance** (OD-43 A), so a damaged item can be issued again until its write-off is approved; the page of a posted return with a damaged line says so and leads to a new write-off | (b) Damaged goods written off by the return itself: stock would leave with nobody's approval | A word is one line |
| P6Q-6 | Whose drafts are cancelled when somebody leaves? | (a) Every draft of a request of either kind whose requester HR has marked as having left, each morning, with the reason «انتهاء خدمة مقدم الطلب» (the requester has left) on its record. Nobody is told. **The first run also ends the old drafts of people who left before this phase;** there should be few, for nobody had worked in this department's pages by 2026-12-28 (design §16.12). Requests that await a decision or are approved go on, for the department still needs the goods. One returned for amendment is a draft again and is cancelled: the approver lowers a quantity at the decision instead | (b) A notice to their manager instead: the draft then waits for somebody who never saw it | One task |
| P6Q-7 | What are the two papers called, and who signs them? | (a) «إذن صرف»: the named keeper, and the recipient, who signs for the goods. «مرتجع صرف»: whoever returned the goods, and the named keeper. Each says who posted it. Quantities alone | (b) A third line for the manager of the department that asked: their approval is already on the request, whose number the paper carries | A word, or a line of the paper |

**Told beside them, not asked:**

- a request carries items, quantities and notes, and no date or reason (§1.3 item 4);
- a requester sees no quantity on hand (§1.3 item 8), and an approval reserves nothing (OD-42 A): a request may be
  approved and find the shelf empty;
- consumption is counted for the department that asked, not for that of the person who collected the goods (OD-41 A);
- somebody who moves to another department no longer sees the requests they filed from the old one, drafts among them.
  Whoever holds the keys there does, and a draft that nobody ends keeps its store from being retired (L2 of 2026-11-29;
  OD-44 A);
- the notices of an approved request go to every keeper of the branch, whichever store they work in, for keys are held
  by branch;
- **what an issue typed wrongly costs.** A return puts the goods back on the balance and never lowers what the request
  has received (OD-43 (i)). An issue on the wrong request, for the wrong person or of too much is therefore returned,
  and if its request has nothing left to issue, the department writes a new request;
- goods issued from a store that has retired since can come back to it only once it is opened again; otherwise an
  approved adjustment enters them in another store (§7.11);
- the report of what each department consumed in a month comes with the reports of P9; until then the register of issues
  answers for one department at a time, and the movements' file names the department on every row (C5);
- what the owner sets before the first request: §15.

## 3. Delivery plan: pull requests

One documentation pull request, then nineteen of code: ten API slices and nine web slices (OD-81 A). An API slice comes
before the screens that use it, and carries its contracts and its tests. Sizes are counted from the features that each
is written after, specs left out.

| Pull request | Content | Depends on | Size (lines of code) |
|---|---|---|---|
| **Docs** | This document, design §16.12's row for the start, design §22's entry | — | — |
| **P6.0** shared rules | What a PR and an MR share moves out of the PR feature, and so do the two steps of every decision that the PR, the order and the adjustment each hold a copy of: §3.1 lists the pieces. No behaviour changes | Docs | ~800, most of them moved |
| **P6.1** request drafts | MR contracts, model, number, keys, page; create, edit, a draft's cancel, register, record, attachments; the stores a requester may choose; an item's unit lock; the store's hold | P6.0 | ~2,300 |
| **P6.2** requests decided | Submission, decision with its cuts, return, the cancel of a submitted or an approved request and the withdrawal, the awaiting list, four events, eight notices, the daily reminder, senior management's page and its figure | P6.1 | ~1,850 |
| **P6.W1a** requests on screen | The register with its filters, the record with its chain, rounds and attachments; the home tile, the navigation row, the awaiting page | P6.2 | ~1,800 |
| **P6.W1b** requests acted on | The dialogs: submit, decide, return, cancel, withdraw | P6.W1a | ~1,000 |
| **P6.W2** requests written | The editor | P6.W1b | ~1,100 |
| **P6.3** issue drafts | Issue contracts, model, keys, page; create, edit, cancel, register, record; what is left to issue with what is on hand; the recipient's box; the issues of a request; the refusal of a request's cancel while a draft cites it; the keepers' notice, which waits for the key | P6.2 | ~2,250 |
| **P6.4a** return drafts | Return contracts, model, keys, page; create, edit, cancel, register, record, evidence; what may still come back of an issue, and what its record says of its returns. No posted issue exists: the tests write theirs | P6.3 | ~1,800 |
| **P6.4b** a return posted | The movement kind `issueReturn` with its words on the stock pages, the posting, its event | P6.4a | ~650 |
| **P6.5** an issue posted | The movement kind `issue` with its words; the claim of issued quantities, `issueStatus`, the request's close and its event; the posting; the remainder cancel under its two keys; the minimum's event, the requester's notice, the asking department on an item's card and in the movements' file, the integrity report's new checks, the races. Before this slice the tests of returns write the posted issue that they need | P6.4b | ~1,650 |
| **P6.6** papers | The data of the two papers, the issue's counter and its audit row, the signed copies of both | P6.5 | ~500 |
| **P6.7** leavers | The subscription to `hr.employee.exited`, the index on a store's keeper, the daily cancel of leavers' drafts | P6.2, P6.W1a | ~450 |
| **P6.W3a** issues on screen | The register, the record, a draft's cancel; the issues of a request on its record; the requests awaiting issue; the home tile and its count | P6.3, P6.W2 | ~1,700 |
| **P6.W3b** issues written | The editor, opened from a request | P6.W3a | ~1,100 |
| **P6.W4a** returns on screen | The register, the record, its evidence, its posting and its cancel; an issue's returns; the links of both kinds among the movements; the home tile | P6.4b, P6.5, P6.W3b | ~1,700 |
| **P6.W4b** returns written | The editor, opened from a posted issue | P6.W4a | ~900 |
| **P6.W5a** the posting on screen | The button that posts an issue, the remainder cancel under its two titles, the items at their minimum on the home page | P6.W4b | ~850 |
| **P6.W5b** papers on screen | The two papers, a draft's preview and the numbered copies, the signed copies | P6.6, P6.W5a | ~900 |
| **P6.8** the start | The ten keys join the ready-made roles (§9.1); the sentence about paper issues says what is still true (§9.4) | every other slice | ~100 |

**Order of merging:** Docs, P6.0, P6.1, P6.2, P6.W1a, P6.W1b, P6.W2, P6.3, P6.4a, P6.4b, P6.5, P6.6, P6.7, P6.W3a,
P6.W3b, P6.W4a, P6.W4b, P6.W5a, P6.W5b, P6.8. P6.7 needs P6.2, and P6.W1a for the words of a cancel by nobody, and may
move up to after them. A slice whose pull request would pass about 2,500 lines of code is split, as P5's were.

- **The ways out come before the way in.** What is posted cannot be edited, so what corrects it exists first: returns
  can be posted before issues can (P6.4b before P6.5), and on the screens the button that posts an issue comes after the
  page that returns one (P6.W5a after P6.W4b).
- **Nobody has the keys until the last slice.** Each key is declared with its routes and joins no ready-made role before
  P6.8, as P5 did with the two keys that start a store. Until then only whoever holds every key, or a role made by hand,
  reaches the new pages. Three checks of `administration.module.spec.ts` want the keys in roles now: every key in one
  (`:781-784`), every `.view` with the manager and the auditor (`:933-940`), every `.approve` with the manager
  (`:962-970`). One list names the keys that wait; each slice adds its own, and P6.8 empties it.
- **P6.8 needs no word of its own.** The owner asked for the whole phase, and a role that widens starts nothing by
  itself: without a chain for material requests a submission is refused (`noChain`), and nothing can be issued from a
  store that has no stock on record. §15 has the steps that do start it.
- **Every merge deploys,** the API and the worker together. A slice that adds a task arms it in the same deploy.
- **Each pull request carries** its contracts, its tests, the counts of §12.3 that it moves, its lines of `CHANGELOG.md`
  and its entry in design §22.

**What comes together in one slice** (design §18.4):

- a collection, with its rows in `administrationModels`, in the workforce reset's list and in HR's census of names, and
  with the three scope and index guards;
- a topic, with its row in the web's registry; a notice, with its template and the seed's coverage; a navigation row,
  with its counts and its icon;
- **a movement kind, with everything that is spelled out by kind and does not compile without it:** its rule
  (`STOCK_KIND_RULES`), its words in the API's files and in both languages of the web, its tone
  (`STOCK_MOVEMENT_TONE`, `lib/stock-view.ts:33`). `issueReturn` in P6.4b, `issue` in P6.5;
- **a stock document, with what is spelled out by document:** the key that reads it among the movements
  (`STOCK_DOCUMENT_READ_KEYS`, `warehouses/stock/stock.service.ts:67-74`), its state in the integrity report (`POSTED`,
  `reports/stock-integrity.ts:119-127`), and its name, keys and path in the web's view of that report
  (`lib/stock-integrity-view.ts:30-63`), the path undefined until its pages exist. Each comes with its kind, and
  `materialRequest` among that view's documents in P6.5;
- **a figure of the integrity report,** with its word in the same view (`:13-21`): `issuedQty`, in P6.5. `returnedQty`
  says «المرتجع من إذن الاستلام» today; from P6.5 it is an issue's too, and says «المرتجع» / "Returned", for the row
  names the document;
- a figure and a decision kind of senior management's page, with the two places of the web that spell them out
  (`modules/executive/components/FigureTile.tsx:31`; `modules/executive/lib/decision-view.ts:18-43`, `:55-84`), and a
  third that compiles without it: the printed brief shortens a store's name by kind
  (`modules/executive/lib/brief-document.ts:225`): P6.2;
- a paper, with the censuses of print windows and of Latin digits.

### 3.1 P6.0, piece by piece

`shared/` imports no feature, so what needs the directory of people goes to `people/`. What a document has of its own is
handed in.

| Piece | From | To | Handed in by each document |
|---|---|---|---|
| the cuts and their fold; what is left; the remainder's rules; how far a request has come | `purchase-request-rules.ts`, `-lifecycle.ts` | `shared/line-cuts.ts` | the counter that says what was served (`orderedQty`, `issuedQty`); the code of "nothing was served"; what else may hold a line, a PR's RFQs |
| who may cancel, who may withdraw, and the order of the refusals | `purchase-request-rules.ts` | `shared/withdrawal.ts` | its table of states, the state a cancel ends in, the states that await a decision, its refusal of an act its state does not allow |
| a request's attachments: their category, who may read and write them | `purchase-request-files.ts` | `shared/request-attachments.ts` | its loader under each key, its entity type |
| loading what somebody decides; telling whoever decides next | the services of the PR, the order and the adjustment | `shared/decision-steps.ts` | its keys and its loader; its notices, as functions |
| the requester on a document, when it is filed and read again | `purchase-request.service.ts`, `-snapshots.ts` | `people/requester.ts`; the refusal of a requester who is not placed, `people/placement.ts` | the document's name in the words |
| the schemas of a requester and of a branch as they were; the copy of a branch | the models of the PR, the RFQ and the order; `purchase-request-snapshots.ts` | `shared/snapshot-schemas.ts`; `shared/branch-snap.ts` | — |
| the refusals of an unknown line, of a retired item, of a retired store; who the requester is | the rules of the PR, the adjustment and the opening | `shared/refusals.ts` | the document's name in the words |
| the shapes of a line, a cut and a remainder | contracts `modules/administration-procurement.ts` | contracts `modules/administration-requests.ts` | the PR's names stay, as other names of the same |

- **`loadOnChain(door, id, { version }, ctx)`** answers the document and the scope it was found in. The three copies
  were not one text: the order's and the adjustment's refused a state and a version that had moved before anything else
  was read, and the PR's left both to its service, which asked the same two next. All three now ask them inside, the
  state before the version, as each did.
- **`tellNextRung(doc, { approversOf, awaiting, stuck })`** swallows a directory that does not answer, for the decision
  is made. The morning's sweep (`shared/approval-sweep.ts`) chooses whom to tell in the same way and stays apart: it
  must fail when it cannot read them. `shared/chain-acts.ts` is another thing, what a record offers of a decision.
- **The proof.** The integration specs of the three features do not change. Of the unit specs, those that scan a
  feature's text follow it to its new place and ask there what they asked before: `purchase-request-guards.spec.ts`,
  `purchase-order-guards.spec.ts`, `stock-adjustment-guards.spec.ts`, `opening-balance-guards.spec.ts` and
  `administration-scope-guards.spec.ts`. `line-cuts`, `withdrawal` and `decision-steps` get specs of their own, over a
  document that is none of the three.

## 4. API endpoints

Paths are under `/api/v1/administration`. Each route asks for its key; the document is then loaded through that key's
scope (404), and a write's key must reach it (403). A row says where it differs.

### 4.1 Routes

**Material requests** (`administrationMaterialRequest`). A key reaches a request by its branch and its department, as it
reaches a PR (P2's plan §4).

| Method and path | Key and where it is checked | Body or query | Answer | Slice |
|---|---|---|---|---|
| `GET /material-requests` | `.view` | `status`, `issueStatus`, `departmentIds` (comma lists; an issue state finds only an approved or a closed request, and a department is every branch's copy of it, as in the PR's register: P6.W1a), `warehouseId`, `mine`, `from`, `to` (days of creation), `search` (the start of the number), `page`, `pageSize`; newest first | register rows | P6.1 |
| `GET /material-requests/awaiting-decision` | `.approve` | `page`, `pageSize`; the oldest submission first | what awaits a decision within that key's reach | P6.2 |
| `GET /material-requests/warehouses` | `.create` or `.edit` | `materialRequestId?` | the active stores of one branch, `{ warehouseId, code, name }`: of the caller's own placement under `.create`; with an id, of that draft's branch, loaded under `.edit` (404) | P6.1 |
| `GET /material-requests/:id` | `.view`; from P6.2 also `.approve`, each under its own scope | — | the record | P6.1 |
| `POST /material-requests` | `.create`, as §4.2 says | `{ warehouseId, notes?, lines: [{ itemId, unitId, qty, notes? }] }` | the record | P6.1 |
| `PATCH /material-requests/:id` | `.edit`, the requester alone | `{ version, … }`, the same fields; a line may carry its `lineId` | the record | P6.1 |
| `POST /material-requests/:id/submit` | `.create`, the requester alone | `{ version }` | the record | P6.2 |
| `POST /material-requests/:id/decide` | `.approve` or `approval.override` | `{ version, decision, comment?, cuts?: [{ lineId, qty }] }` | the record, or 204 | P6.2 |
| `POST /material-requests/:id/return` | the same | `{ version, reason }` | the same | P6.2 |
| `POST /material-requests/:id/cancel` | `.view`; then `.cancel` over its department, or the requester's own withdrawal | `{ version, reason? }` | the record | P6.1 a draft's; P6.2 the others |
| `POST /material-requests/:id/cancel-remainder` | `.cancel` over its department, **or** `administrationStockIssue.create` reaching its store's branch: the first that reaches it, 404 when neither does (§7.5) | `{ version, reason, lines?: [{ lineId, qty }] }` | the record, or 204 | P6.5 |
| `…/:id/attachments` | as a PR's: `.create` or `.edit`, the requester alone, to write; the record's read to read | as a PR's | as a PR's | P6.1 |

What each answer carries is in §6.6.

**Stock issues** (`administrationStockIssue`). A key reaches an issue by its store's branch.

| Method and path | Key and where it is checked | Body or query | Answer | Slice |
|---|---|---|---|---|
| `GET /stock-issues` | `.view` | `status` (comma list), `warehouseId`, `materialRequestId`, `departmentIds` (the asking department, by its copy in each branch: a comma list, as the requests' register takes them), `recipientEmployeeId`, `itemId`, `from`, `to` (days of posting), `search` (the start of the issue's or the request's number), `page`, `pageSize`; newest first | register rows | P6.3 |
| `GET /stock-issues/issuable-lines` | `.create`, reaching the store's branch; else 404 | `materialRequestId` | what an issue of that request starts from | P6.3 |
| `GET /stock-issues/returnable-lines` | `.view`, or `administrationStockReturn.create`, each under its own scope | `stockIssueId` | what a return of that posted issue starts from; 422 as a return's save when it is not posted | P6.4a |
| `GET /stock-issues/of-request/:id` | the keys that read the request, which is loaded through its own reader (404); then its issues | — | its draft and posted issues, oldest first | P6.3 |
| `GET /stock-issues/:id` | `.view` | — | the record | P6.3 |
| `POST /stock-issues` | `.create`, as §4.2 says | `{ materialRequestId, recipientEmployeeId, notes?, lines: [{ mrLineId, qty, notes? }] }` | the record | P6.3 |
| `PATCH /stock-issues/:id` | `.create` | `{ version, … }`, the same fields but `materialRequestId` | the record | P6.3 |
| `POST /stock-issues/:id/cancel` | `.create` | `{ version }` | the record | P6.3 |
| `POST /stock-issues/:id/post` | `.create` | `{ version }` | the record | P6.5 |
| `POST /stock-issues/:id/print` | `.print`, which must reach the branch for a draft's preview too | `{}` | the paper | P6.6 |
| `…/:id/signed-copy` | `.create` to write; `.view` to read | as a receipt's | as a receipt's | P6.6 |

**Stock returns** (`administrationStockReturn`). A key reaches a return by its store's branch.

| Method and path | Key and where it is checked | Body or query | Answer | Slice |
|---|---|---|---|---|
| `GET /stock-returns` | `.view` | `status` (comma list), `warehouseId`, `stockIssueId`, `departmentIds` (the asking department, a comma list as the issues' register takes it), `from`, `to` (days of posting), `search` (the start of the return's or the issue's number), `page`, `pageSize`; newest first | register rows | P6.4a |
| `GET /stock-returns/:id` | `.view` | — | the record | P6.4a |
| `POST /stock-returns` | `.create`, on the issue's branch | `{ stockIssueId, returnedByEmployeeId, notes?, lines: [{ issueLineId, qty, condition, reasonCode, reason?, notes? }] }` | the record | P6.4a |
| `PATCH /stock-returns/:id` | `.create` | `{ version, … }`, the same fields but `stockIssueId` | the record | P6.4a |
| `POST /stock-returns/:id/cancel`, `…/post` | `.create` | `{ version }` | the record | P6.4a; the post P6.4b |
| `…/:id/attachments` | `.create` to write; `.view` to read | as a supplier return's | as a supplier return's | P6.4a |
| `POST /stock-returns/:id/print` | `.view` | `{}` | the paper, uncounted | P6.6 |
| `…/:id/signed-copy` | as an issue's | as an issue's | as an issue's | P6.6 |

**Changed beside them**

| Method and path | What changes | Slice |
|---|---|---|
| `GET /items`, `GET /items/:id` | open to `administrationMaterialRequest.create` too (`catalog/items/item.routes.ts:31`), with the web's list in the same change | P6.1 |
| `GET /people`, `GET /people/:employeeId` | `for` (`warehouse`, the default; `stockIssue`; `stockReturn`) names the document the box serves. The gate opens to both create keys, and the answer is within the scope of that document's keys alone: 403 to whoever holds no key of the document that `for` names, whatever other key of the gate they hold | P6.3; P6.4a |

- **What the client never sends:** a requester, a branch, a department, the store of an issue or of a return, an item or
  a unit of theirs, or any counter.
- **An edit is partial,** as every document's of the module: a field left out is kept, `null` clears one that may be
  empty, `lines` replaces the whole list. When two keepers edit one draft, the editor puts their lines together by
  `mrLineId` on an issue and by `issueLineId` on a return, as a receipt's does; a request has one writer.
- An issue names each line of its request once at most, and so does a return each line of its issue. A request may name
  an item twice, as a PR may.
- **Limits,** the PR's and P5's: 100 lines; a quantity of 1 to 1,000,000, whole; notes of 2,000 characters, a line's of
  500, a reason in words of 1,000; 20 attachments. Every body and every query is strict: a field that is not named here
  is refused, 400.
- No route deletes a document.

### 4.2 What each write checks, in order

The order of P5's plan §4.2 holds, its nine steps with one added, the third:

1. the key and the body (403, 400);
2. the document through the key's scope (404), then its reach (403);
3. who may do it, where one person alone may (403);
4. the status (422), then the version (409);
5. the pairs (403), then a reason that is asked and was not given (422);
6. the act's rules, every failed one of a code at once (422);
7. what the write needs made ready, and the test hook;
8. the write;
9. after the commit, the audit rows, the signals, the notices and the events;
10. the answer.

| Created | What it starts from | Then |
|---|---|---|
| request | the caller's placement (422 as a PR's: no employee, left, not placed); `.create` over that branch and department (403); the branch and department chosen in the top bar are theirs (400), as on a PR | the store: 404 when unknown, 422 `otherBranch` unless it is of that branch, 422 when retired (§4.4); the lines |
| issue | the request, read by its id whatever its department: 404 unless `.create` reaches its store's branch; the branch chosen in the top bar is the store's (400) | the request is issuable (422); the recipient, within the reach of `.create` (404) and not a leaver (422); the lines |
| return | the issue, under `administrationStockReturn.create`'s scope: 404, then 403 | the issue is `posted` (422); the returner, within that reach or already the issue's recipient (404); the lines |

| Write | The document is | Class | Beyond the common order |
|---|---|---|---|
| edit; cancel of a draft; a file of the list | `draft` | V | the create's rules, on what is sent; an issue's own recipient and a return's own returner, named again, are not asked for the reach a second time, for another keeper may have chosen them; a request that carries a number needs a reason to be cancelled |
| submit a request | `draft` | T | complete; its store still active and of its branch; every item active and stocked, its unit unchanged; the chain, as a PR's; the number, at the first submission alone |
| decide a request | `pendingApproval` | A | pairs A1 and B1; a rejection needs its comment; cuts on an approval alone, never the whole of every line |
| return a request | `pendingApproval` | A | pair A1 and a reason. The round is archived and its cuts are folded into the quantities, as a PR's: the request is the requester's draft again |
| cancel a request | `pendingApproval`, `approved` | C | a reason; a requester's own withdrawal only before the first decision; nothing issued, and no draft issue on it |
| remainder cancel | `approved` | C | a reason; something was issued; each cut within what is left to issue; no draft issue on it, when nothing would be left |
| post an issue | `draft` | T | the draft's rules again, on it as stored and on its request as it stands; what is on hand; §7.6 |
| post a return | `draft` | T | the same, on its issue; §7.7 |
| signed copy | `posted` | C | — |

**Two acts at once.** An act answers by its own document's version. A posting holds no version of the document it cites
or of the balance it writes: the later of two is judged again on them as they then stand, and refused in the words of
the rule that no longer holds. §12.2 has the races.

### 4.3 Files

| Entity type of files | Read | Write | List: category; changed while | Signed copy: filed and withdrawn while |
|---|---|---|---|---|
| `materialRequest` | `.view`; from P6.2 also `.approve` | `.create` or `.edit`, the requester alone | `administration-request-attachments`, the PR's; `draft` | none: it has no paper |
| `stockIssue` | `administrationStockIssue.view` | its `.create`, reaching the branch | none: what an issue shows is its signed paper | `posted` |
| `stockReturn` | `administrationStockReturn.view` | its `.create`, the same | `administration-evidence`, photographs of what came back; `draft` | `posted` |

They are `DraftAttachments` and `SignedPapers` of `shared/`, each over a host object. The category of a request's files
is made once, by `shared/request-attachments.ts` (P6.0). The authorizers of an issue and of a return say
`understandsDelete`, as P5's do: a file that a posted document links cannot be deleted behind its back. A request's
leaves it unsaid, as a PR's does (`administration.module.spec.ts:226-237`).

### 4.4 Refusals and available actions

**No new error code.** Each refusal below is a code that P1 to P5 made; its doc comment gains the new documents. Details
carry `field` · `code`. Below, **BLOCKED** is `ADMINISTRATION_TRANSITION_BLOCKED` and every code is 422 unless the row
says otherwise.

| Act | When | Code | `field` · `code` |
|---|---|---|---|
| create or edit a request | the store is of another branch | BLOCKED | `warehouseId` · `otherBranch` |
| | the store is retired | `ADMINISTRATION_REFERENCE_INACTIVE`, as an adjustment's | `warehouseId` · `inactive` |
| | an item no store keeps; a line it does not have, or sent twice | BLOCKED | `lines.<i>.itemId` · `notStocked`; `lines.<i>.lineId` · `unknownLine`, `duplicateLine` |
| | a retired item on a new line | `ADMINISTRATION_REFERENCE_INACTIVE` | `lines.<i>.itemId` · `inactive` |
| | the unit is not the item's now | `ADMINISTRATION_ITEM_UNIT_CHANGED`, 409 | `lines.<i>.itemId` · `unitChanged` |
| submit | no line; an item of any line retired since, gone, or kept by no store now | BLOCKED | `lines` · `noLines`; `lines.<i>.itemId` · `itemInactive`, `itemMissing`, as a PR's, and `notStocked`, as an adjustment's |
| | the store or a unit, as at a save | as at a save | as at a save |
| | no chain, nobody on it, or nobody left after the pairs | as a PR's | as a PR's |
| decide | a cut of a line it does not have, over what is left of it, or of everything | BLOCKED | `cuts.<i>.lineId` · `unknownLine`; `cuts.<i>.qty` · `cutTooLarge`; `cuts` · `nothingLeft` |
| cancel | the requester's withdrawal after a decision | BLOCKED | `approvalSteps` · `decided` |
| | something was issued | BLOCKED | `lines.<i>.issuedQty` · `issued` |
| | a draft issue cites it | BLOCKED | `issues` · `draft`, `message` who wrote it and when |
| remainder cancel | nothing was issued; nothing is left | BLOCKED | `lines` · `nothingIssued`, `nothingOpen` |
| | a line it does not have, twice, or over what is left | BLOCKED | `lines.<i>.lineId` · `unknownLine`, `duplicateLine`; `lines.<i>.qty` · `qtyTooLarge` |
| | nothing would be left, and a draft issue cites it | BLOCKED | `issues` · `draft`, `message` who wrote it and when |
| save or post an issue | its request may not be issued now | BLOCKED | `materialRequestId` · `notIssuable` |
| | a line the request does not have, twice, or over what is to issue | BLOCKED | `lines.<i>.mrLineId` · `unknownLine`, `duplicateLine`; `lines.<i>.qty` · `qtyTooLarge`, `message` what is left |
| | at the save: the recipient is unknown, or outside the reach of `.create` | 404 | — |
| | the recipient has left | `ADMINISTRATION_EMPLOYEE_EXITED` | `recipientEmployeeId` · `exited` |
| post an issue | no line | BLOCKED | `lines` · `noLines` |
| | the shelf has less | `ADMINISTRATION_INSUFFICIENT_STOCK` | `lines.<i>.qty` · `insufficientStock`, `message` what is on hand |
| save or post a return | its issue is not posted | BLOCKED | `stockIssueId` · `notPosted` |
| | a line the issue does not have, twice, or over what may still come back | BLOCKED | `lines.<i>.issueLineId` · `unknownLine`, `duplicateLine`; `lines.<i>.qty` · `qtyTooLarge`, `message` what may still come back |
| | at the save: the returner is unknown, or outside the reach of `.create` and not the issue's recipient | 404 | — |
| post a return | no line; the reason `other` without words | BLOCKED | `lines` · `noLines`; `lines.<i>.reason` · `required` |
| post either | the store is retired; an item's unit changed; of an issue, an item that no store keeps now: the ledger's own refusals | `ADMINISTRATION_WAREHOUSE_INACTIVE`; `ADMINISTRATION_ITEM_UNIT_CHANGED`, 409; BLOCKED | `warehouseId` · `inactive`; `lines.<i>.itemId` · `unitChanged`, `notStocked` |
| a rejection, a return, a cancel, a remainder cancel | the reason it needs was not given | `ADMINISTRATION_REASON_REQUIRED` | `comment` or `reason` · `required`, as a PR's |
| print | the document has no paper now | BLOCKED | `status` · `notAvailable` |

An issue's store cannot have retired before its posting, for the request and the draft both hold it (§7.3); the ledger
asks all the same. A return's may have, since goods that are out hold no store: its draft is saved, as a supplier
return's is, and it is posted once the store is opened again (§7.11).

**Available actions.** The server answers them on each record, as on every document of the module; the screens test no
status and no key.

| Document | Actions | Reasons of one that is shown and off |
|---|---|---|
| request | `edit`, `submit`, `decide`, `return`, `cancel`, `withdraw`, `cancelRemainder`, `issue` | the PR's: `outOfReach`, `notRequester`, `separationOfDuties`, `notYourStep`, `decided`. `draftIssue`, on `cancel` alone: a draft issue holds it back. `nothingIssued`, on `cancelRemainder` |
| issue | `edit`, `post`, `cancel`, `print`, `signedCopy`, `return` | `outOfReach`, `notIssuable`: its request takes no more |
| return | `edit`, `post`, `cancel`, `print`, `signedCopy` | `outOfReach` |

- **`cancelRemainder`** is listed on an approved request once something was issued. Each action carries the key it runs
  under (`permission`), and that key gives the dialog its title (§9.4). To a reader whom the keeper's key alone serves
  it is listed before anything was issued too, off, with `nothingIssued`: their page then says who ends such a request
  (P6Q-4). Whoever may cancel it has `cancel` there, as on a PR. A draft issue does not put it off: whether a cut leaves
  nothing is known when the quantities are sent.
- **`issue`** on a request is shown to whoever holds `administrationStockIssue.create` while it is issuable, and opens
  the editor of an issue. **`return`** on an issue is shown while something of it may still come back.

## 5. Contracts

| File | Adds | Slice |
|---|---|---|
| `modules/administration-requests.ts`, new | the line, the cut and the remainder under neutral names; the PR's names stay in `administration-procurement.ts` as other names of them, so no caller changes | P6.0 |
| `modules/administration.ts` | the document kinds `materialRequest: 'MR'`, `stockIssue: 'ISS'`, `stockReturn: 'RTN'` | P6.1; P6.3; P6.4a |
| | the unit lock `materialRequestLine` | P6.1 |
| | the payloads of seven events (§10.3); the ten templates (§11.1) | with each event; with each notice |
| | `for` in the query of `GET /people`, which is strict (`:206-214`), and a query for `GET /people/:employeeId`, which has none today | P6.3; P6.4a |
| | `stockReturn` and `stockIssue` among the documents that `administration.item.belowMin` may name: a list spelled by hand, which `administration.spec.ts` holds equal to the stock documents. Only an issue sends it | P6.4b; P6.5 |
| `modules/administration-warehouses.ts` | an MR's states, its `issueStatus`, its guard sets (§7.3), its acts and the codes of §4.4; its schemas and answers (§6.6) | P6.1; what a decision needs P6.2; the remainder P6.5 |
| | an issue's schemas, answers, acts and codes | P6.3; its paper P6.6 |
| | a return's, with its conditions `good` and `damaged` and its reasons `surplus`, `issuedInError`, `defective`, `other` | P6.4a; its paper P6.6 |
| | the movement kind `issueReturn` (on hand, in) with the stock document `stockReturn`; the kind `issue` (on hand, out) with `stockIssue` | P6.4b; P6.5 |
| | `department` on a row of an item's card, beside `supplier`: the asking department of an issue and of a return, null on every other row | P6.5 |
| | `issuedQty` and `returnedQty` of an issue among the integrity report's figures, `materialRequest` among its documents | P6.5 |
| `modules/administration-procurement.ts`, `errors/index.ts` | nothing new: the doc comments of the codes of §4.4 name the new documents | with each document |
| `events/catalog.ts` | the words of the three documents (design §8.2), and the seven events | with each event |
| `platform/notification-target.ts` | `administration/materialRequest` → `/administration/material-requests/<id>`. The other two have no notice that opens them | P6.2 |
| `platform/company-figures.ts`; `modules/executive.ts` | `materialRequestsAwaiting`; the decision detail `materialRequest`, `{ warehouseName, lineCount }`: who asked and their department are in every decision already (`executive.ts:200-201`) | P6.2 |

## 6. Data model

Every collection has the base fields of the module. Names are snapshots taken when the document is written; ids are what
is read.

### 6.1 `administration_material_requests`

| Field | What it holds |
|---|---|
| `number` | null on a draft that was never submitted; kept when the request is returned for amendment |
| `status` | `draft`, `pendingApproval`, `approved`, `rejected`, `cancelled`, `closed` |
| `issueStatus` | `notIssued` while nothing was issued; `fullyIssued` once something was and nothing is left to issue, what was cancelled included; `partiallyIssued` between them. Stored, derived from the lines in the write that moves them |
| `branchId`, `departmentId`, `branch` | the requester's placement when they filed it, the department as its branch's copy |
| `requesterUserId`, `requesterEmployeeId`, `requesterName`, `requester` | the requester, with their code, job title and department as they were |
| `warehouseId`, `warehouse` | the store that serves it, `{code, name}` |
| `notes`, `businessDate` | words; the Cairo day of the first submission, written with the number |
| `lines` | `{_id, itemId, itemCode, itemName, unitId, unitName, qty, issuedQty, cancelledQty, notes}` |
| `attachments` | as a PR's, 20 at most |
| the approval's fields | as a PR's: the type, the pinned chain, its steps and its rounds, and who submitted, approved, rejected, returned and cancelled it, and when |
| `cancelledAt`, `cancelledByUserId`, `cancelReason`; `remainderCancelledAt`, `remainderCancelledByUserId`, `remainderCancelReason` and `remainderCancelledAs`, `department` or `keeper`; `closedAt` | how it ended. `cancelledByUserId` is null when the daily task ended it (§7.10). A later remainder cancel replaces the four fields of an earlier one, as a PR's does, and the audit keeps each |

It holds no reason, no needed-by date (§1.3 item 4) and no cost center. Lines: 1 to 100 when submitted.

### 6.2 `administration_stock_issues`

The fields of a stock document (P5's plan §6.3): `number`, `businessDate`, `status`, `warehouseId`, `warehouse`,
`branchId`, `branch`, the named keeper's id and name, `postedAt`, `postedByUserId`, `postedByName`, `notes`,
`printCount`, `lastPrintedAt`, `signedCopy`. And:

| Field | What it holds |
|---|---|
| `materialRequestId`, `materialRequestNumber` | the request; required |
| `department` | `{ departmentId, departmentName }`, the asking department, copied from the request: the register's filter, the event, the item's card and the movements' file read it (C6). Its `departmentId`, at this depth, is what the merge of two departments looks for (design §7.7) |
| `recipientEmployeeId`, `recipientName`, `recipient` | who takes the goods, with their code, job title and department: the keeper's choice at the draft, read again at the posting |
| `lines` | `{_id, mrLineId, itemId, itemCode, itemName, unitId, unitName, qty, returnedQty, notes}` |

### 6.3 `administration_stock_returns`

The fields of a stock document, without the two of its prints, and `attachments`. And:

| Field | What it holds |
|---|---|
| `stockIssueId`, `stockIssueNumber` | the issue; required |
| `department` | the asking department, copied from the issue, for the same readers |
| `returnedByEmployeeId`, `returnedByName`, `returnedBy` | who brought the goods back |
| `lines` | `{_id, issueLineId, itemId, itemCode, itemName, unitId, unitName, qty, condition, reasonCode, reason, notes}` |

### 6.4 Indexes

| Collection | Index | For |
|---|---|---|
| requests | `ux_number`, partial on a string | the number |
| | `ix_branch_status_created {branchId, status, createdAt: -1}` | the register (C3) |
| | `ix_department_status {departmentId, status}` | a department's reader |
| | `ix_requester_created {requesterUserId, createdAt: -1}` | "mine" |
| | `ix_warehouse_issue {warehouseId, status, issueStatus}` | the keeper's list; a store's hold |
| | `ix_status_issue {status, issueStatus}` | the daily reminder, senior management's page, the integrity report (C2) |
| issues | `ux_number`, `ix_branch_status_created`, `ix_warehouse_posted {warehouseId, postedAt: -1}` | as every stock document |
| | `ix_mr {materialRequestId}` | the issues of a request |
| | `ix_recipient {recipientEmployeeId, postedAt: -1}`, `ix_department {department.departmentId, postedAt: -1}` (C6) | the register's two filters |
| returns | `ux_number`, `ix_branch_status_created`, `ix_warehouse_posted` | as every stock document |
| | `ix_issue {stockIssueId}` | the returns of an issue |
| warehouses | `ix_responsible {responsibleEmployeeId}`, partial on an object id, which the query names too | the leaver's stores (P6.7) |

All are built at boot by the seed's index step, on empty collections; the one on warehouses is on a small one.

### 6.5 Numbers, records and censuses

- **Numbers** come from the yearly counters of P2 (`documentNumberSeries`): a request's at its first submission, an
  issue's and a return's as the first write of their posting.
- **What is on no record.** A request's issues are a read of their own, and on a request's page what came back is said
  beside what was issued and never taken from it (OD-43 (i)). A request's record says by whom its remainder was ended,
  «المخزن» or the department.
- **Where a person is kept.** The workforce reset keeps the three collections
  (`apps/api/src/workforce-reset/targets.ts`), and HR's census of name copies
  (`apps/api/src/modules/hr/employee-management/employees/employee-name-copies.ts`) gains, in the same classes as their
  likes: a request's `requesterName`, and its deciders' names, which are left as a PR's are (RK-34); the recipient's,
  the returner's, the keeper's and the poster's of the other two; and the two paths of a file's name,
  `attachments.fileName` and `signedCopy.fileName`. Each comes in the slice that makes its collection: the reset and
  HR's permanent delete both stop at a path they do not know.
- **A department's merge** rewrites every `departmentId` of the three by itself (design §7.7). A request declares its
  own as its scope; the asking department on the other two, and those of the persons, are references, listed as such in
  the module's scope spec.
- **No national ID** is read or stored on any of the three.

### 6.6 What the answers carry

An item is `itemId`, `itemCode`, `itemName`, `unitId`, `unitName` everywhere, and a store `{ warehouseId, code, name,
branchName }`, as P5's documents have them; neither is repeated below. A person's copy is `{ employeeCode, jobTitle,
departmentId, departmentName }`, each null where HR gave none.

**A request**

| Answer | Field | Null, empty or absent when | Slice |
|---|---|---|---|
| a row | `id`, `number`, `status`, `issueStatus`, `warehouse`, `branchId`, `branchName`, `departmentId`, `departmentName`, `requesterUserId`, `requesterName`, `lineCount`, `submittedAt`, `createdAt`, `version` | `number` and `submittedAt` on a draft that was never submitted | P6.1 |
| the record adds | `notes`, `businessDate`, `requester` (a person's copy), `attachments`, `availableActions` | `businessDate` until the first submission | P6.1 |
| its lines | `lineId`, the item, `qty`, `issuedQty`, `cancelledQty`, `notes`, `unitNow`, `itemInactive` | what is left is their difference, which the page works out. `unitNow`, the item's unit where it is no longer the line's, and `itemInactive` are of a draft alone | P6.1 |
| how it was decided and ended | `approvalTrail`, `approvalRounds`, and who submitted, approved, rejected, returned and cancelled it, and when, with the reasons, as a PR's | as a PR's; `cancelledByUserId` also when the daily task ended it | P6.1 the cancel; P6.2 |
| | `remainderCancelledAt`, `…ByUserId`, `…Reason`, `remainderCancelledAs`; `closedAt` | until each happens | P6.5 |
| `GET /material-requests/warehouses` | `warehouseId`, `code`, `name` | empty: the branch has no store in use. A caller whom a create would refuse for their placement gets that 422, not an empty list | P6.1 |

**An issue**

| Answer | Field | Null, empty or absent when | Slice |
|---|---|---|---|
| `issuable-lines` | `materialRequestId`, `materialRequestNumber`, `departmentName`, `warehouse`, `branchId`; `requester`, `{ employeeId, name }`, whom the box starts with | `requester` when they have left or are outside the reach of `.create`; the number of a request that was never submitted, which has no line here | P6.3 |
| | `lines`: `mrLineId`, the item, `qty`, `issuedQty`, `cancelledQty`, `leftQty`, `onHandQty`, `notes`, those with something left alone | empty when nothing is left, or when the request is not issuable | P6.3 |
| | `drafts`: `id`, `writtenBy`, `day` | empty; `writtenBy` once the account is gone | P6.3 |
| a row | `id`, `number`, `status`, `warehouse`, `branchId`, `branchName`, `materialRequestId`, `materialRequestNumber`, `departmentId`, `departmentName`, `recipientEmployeeId`, `recipientName`, `lineCount`, `postedAt`, `createdByUserId`, `createdAt`, `version` | `number` and `postedAt` until it is posted | P6.3 |
| the record adds | `businessDate`, `notes`, `recipient` (a person's copy), `postedByUserId`, `cancelledAt`, `cancelledByUserId`, `availableActions` | until each happens | P6.3 |
| | `issuable`, whether its request takes it now; `otherDrafts`, as `drafts` above | `issuable` null, `otherDrafts` empty once it is posted or cancelled | P6.3 |
| | `signedCopy`; `printCount`, `lastPrintedAt` | until one is filed; until one is printed | P6.6 |
| its lines | `lineId`, `mrLineId`, the item, `qty`, `notes` | — | P6.3 |
| | `leftQty`, `onHandQty`, `unitNow` | null once it is posted or cancelled. `onHandQty` also for a reader who may not edit it, `unitNow` also while the unit is the line's | P6.3 |
| | `returnedQty`, `returnableQty` | null until it is posted | P6.4a |
| its `returns` | `opens`, `id`, `number`, `day`, `hasDamaged` | posted ones alone, oldest first. `id` when `opens` is false: the reader's key of returns does not reach it | P6.4a |
| `of-request/:id`, one each | `opens`, `id`, `number`, `status`, `writtenBy`, `day`, `recipientName`; `lines`: `mrLineId`, `qty` | `id` when `opens` is false; `number` of a draft; `writtenBy` once the account is gone. `day` is the posting's, or the day a draft was begun | P6.3 |
| | `lines[].returnedQty` | 0 while nothing came back | P6.4a |

**A return**

| Answer | Field | Null, empty or absent when | Slice |
|---|---|---|---|
| `returnable-lines` | `stockIssueId`, `stockIssueNumber`, `departmentName`, `warehouse`; `recipient`, `{ employeeId, name }`; `lines`: `issueLineId`, the item, `issuedQty`, `returnedQty`, `returnableQty` | `lines` empty once everything came back | P6.4a |
| a row | as an issue's, with `stockIssueId` and `stockIssueNumber` for the request's two and `returnedByEmployeeId` and `returnedByName` for the recipient's; and `hasDamaged` | as an issue's | P6.4a |
| the record adds | `businessDate`, `notes`, `returnedBy` (a person's copy), `attachments`, `postedByUserId`, `cancelledAt`, `cancelledByUserId`, `availableActions`; `signedCopy` in P6.6 | until each happens | P6.4a |
| its lines | `lineId`, `issueLineId`, the item, `qty`, `condition`, `reasonCode`, `reason`, `notes`; `returnableQty`, `unitNow` | `reason` unless words were given; the last two once it is posted or cancelled, as an issue's | P6.4a |

**The two papers** (P6.6) carry what §8 says each prints, and no id. `number`, `businessDate` and `postedByName` are
null on a draft's preview, `printNumber` there too; `keeperName` is null when the store names no keeper, and its line is
then blank.

## 7. State machines, postings and derived reads

### 7.1 Where it is written

What a PR and an MR count, who may cancel either, and the two steps of every decision are in `shared/` (§3.1). Each
request's table of states stays its own file, and so do its writes. Issues and returns run on the shared machine of
posted documents (`shared/posting-lifecycle.ts`), which does not change.

### 7.2 The machine of a request

| Row | Act | From → to | Key | Reason | Class |
|---|---|---|---|---|---|
| 1 | create | — → draft | `.create` | — | — |
| 2 | submit | draft → pendingApproval | `.create`, the requester | — | T |
| 3 | decide: the last approval | pendingApproval → approved | `.approve`, or the override | — | A |
| 4 | decide: a rejection | pendingApproval → rejected | the same | required | A |
| 5 | return | pendingApproval → draft | the same | required | A |
| 6 | cancel a draft | draft → cancelled | `.cancel`, or the requester | when it has a number | V |
| 7 | cancel | pendingApproval → cancelled | `.cancel`, or the requester before the first decision | required | C |
| 8 | cancel | approved → cancelled | `.cancel` | required | C |
| 9 | close | approved → closed | the system's, inside the issue or the remainder cancel that completes it | — | the act's |

A request closes when every line has `issuedQty + cancelledQty = qty` and something was issued. Nothing leaves
`rejected`, `cancelled` or `closed`: a return of goods never opens a request again.

**An issue and a return** have the three states of P5's plan §7.2: `draft`, `posted`, `cancelled`, under their own
`.create` key.

### 7.3 Guard sets

| Set | States | Asked by |
|---|---|---|
| `MR_APPROVAL_PENDING` | `pendingApproval` | decide, return, the reminder |
| `MR_CONTENT_EDITABLE` | `draft` | edit, files, submit |
| `MR_CANCELLABLE` | `draft`, `pendingApproval`, `approved` | cancel |
| `MR_ISSUABLE` | `approved` | the remainder cancel, an issue's save and posting |
| `MR_SAYS_ISSUE` | `approved`, `closed` | the register's filter by issue state and its cell; the record (P6.W1a) |
| `MR_HOLDS_WAREHOUSE` | `draft`, `pendingApproval`, `approved` | the retirement of a store |
| `POSTING_CONTENT_EDITABLE`, `POSTING_IS_POSTED`, `POSTING_HOLDS_WAREHOUSE`, `POSTING_STANDS` | as P5 made them | issues and returns |

An approved request is always issuable: with nothing left it would have closed.

### 7.4 What an issue does to its request

`issueMaterialRequestLines({ materialRequestId, warehouseId, lines }, by, session)` is the one writer of `issuedQty`,
after `procurement/purchase-orders/purchase-order-receiving.ts:84-132`. One conditional write: the request is in
`MR_ISSUABLE`, its store is the issue's, and every line has room, `issuedQty + q ≤ qty − cancelledQty`
(`everyLineHasRoom`, `shared/line-moves.ts:59`, whose counters gain `issuedQty`). It then sets `issueStatus` from the
lines it returned and, when nothing is left, `closed` and `closedAt`, in the same transaction. A miss reads the request
again on the same session and says which rule failed. **Nothing lowers `issuedQty`.**

### 7.5 Ending what is left

The act is the PR's remainder cancel over `issuedQty`. Two keys open it, each judged by its own rule, and never the
wider of the two. The request is read by its id, and the first key that reaches it is the act's:

1. `administrationMaterialRequest.cancel`, over the request's branch and department;
2. otherwise `administrationStockIssue.create`, which must reach the whole branch of the request's store. A grant over a
   department alone does not pass: it reaches no store.

When neither does the answer is 404, as for a request that is not there. Whoever reaches it by the second key alone, and
asks while nothing was issued, is refused by the act's own rule (`nothingIssued`).

The write's filter asks for the version, `MR_ISSUABLE` and room for each cut, `cancelledQty + cut ≤ qty − issuedQty`. It
sets `issueStatus` again (§6.1), and closes the request when nothing is left; that one is refused while a draft issue
cites the request, and any other goes through (§1.3 item 3). `remainderCancelledAs` and the audit row say under which of
the two keys it was done, so that a keeper's «تعذّر صرف المتبقي» is told apart from a department's cut. A keeper who
cannot read requests is answered 204.

### 7.6 Posting an issue

Before the transaction: the draft under `.create`, its status and version; the store is active; the recipient, read
again; each item still keeps its unit; the request's rules; what is on hand of each line (`stockShortageRefusal`). Any
of these is a hint, and is refused only after the draft was read once more, so that a second press is told "posted
already". Then what the write needs is made ready: the ledger, the balance rows, the yearly counter, the requests'
collection.

In the transaction, in this order: the number; the issue, `draft` to `posted`, by its version; the claim on the request
(§7.4); the movements, one `issue` leg a line, each taken by a filter that holds enough on hand. Everything is undone
together.

After the commit: the issue's audit row (`assign`); the signals; when the request closed, its own row (`complete`)
naming the issue, and its event; the notices; the issue's event; and last, the items that the issue took to their
minimum.

### 7.7 Posting a return

The same order, smaller. The claim is on the issue's lines, `returnedQty + q ≤ qty`, the issue being posted
(`takeBackIssued`, after `warehouses/goods-receipts/goods-receipt-returning.ts:35`). The movements are `issueReturn`,
in. Both conditions post (OD-43 A). The returner's name and placement are read again, as a recipient's are, and one who
has left is taken, for their goods come back all the same. The request is not read or written. A return raises the
issue's version, as a supplier return raises its receipt's.

### 7.8 Separation of duties

A request has A1 (who asked, wrote or submitted it never decides it) and B1 (one decider a round), by the shared
functions of P2. An issue and a return have no pair (P6Q-3). If the owner asks for one it is a fourth user of
`shared/separation-of-duties.ts`, judged inside the posting as A2 is.

### 7.9 A leaver among the stores' keepers

The module subscribes to `hr.employee.exited`. HR sends it before it saves the exit, on a tier that may lose it, so the
handler only records: one audit row (`alertRaised`) on each store whose named keeper the leaver is, with no person as
its actor and `source: 'hr.employee.exited'`: whoever asks later why a store had no keeper finds the day in its history.
It is built because design §8.6 asks for it, and it is about forty lines. Nothing depends on it, nobody is told, and
nothing of the store changes. HR emits it from the service of C4, and its payload is in `modules/hr-employee.ts:1417`.
Issues are not flagged, for none is expected back (OD-15 A).

### 7.10 A leaver's drafts

The daily task reads the requesters of the drafts of both kinds of request, asks the directory about them in pages, and
cancels the drafts of those it reads as `exited`. A person whom the directory does not know, or any answer while HR is
absent, cancels nothing. A request returned for amendment is a draft again, so it is read too (P6Q-6). Each cancel is one
path, written once for both kinds, for no person: the document's own write at the version it was read at,
`cancelledByUserId` null, `cancelReason` the words of P6Q-6, `source` naming the task in the audit row, the same signal
as any cancel and no event, as a draft's cancel sends none. A draft that moved in between is left to the next day. One
kind's failure does not hold back the other's, and fails the run at its end. `shared/leaver-drafts.ts` holds the walk and the cancel, and is
handed the two features' collections and audit rows, and the directory's question, by the module's file, since `shared/`
imports none of them. The records of both kinds then say «ألغاه: النظام» / "Cancelled by: System" (P6.W1a, for both).

### 7.11 The ledger's readers

- **Kinds.** `STOCK_KIND_RULES` (`warehouses/stock/stock-posting.ts:101-134`) gains two rows. A retired store refuses
  both. Goods issued from a store that has retired since come back after the store is opened again, or into another
  store by an approved adjustment.

  | Kind | An item no store keeps | A retired item | Only as the item's first | What its movement keeps |
  |---|---|---|---|---|
  | `issue` | refused | taken: what is left of it still goes out | no | `reason`, which an issue leaves empty |
  | `issueReturn` | not asked: it left the store as stock | taken back | no | `reason`, the line's reason and its words. The condition is the return's own, and is not on the ledger |

- **The item's card** names the asking department as the other side of an issue and of a return, in a field of its own
  beside the supplier's (`reports/item-card.ts:20-34`), on the page and in its file, under «الطرف الآخر»
  (`reports/card-export.ts:66-78`). The warehouse's card and the movements' list gain the two kinds.
- **The movements' file** gains a column, «الإدارة الطالبة» / "Asking department", after the reason's words and before
  «بواسطة»; it is empty for every other kind. A movement keeps no department, and the ledger imports no document
  (`administration-isolation.spec.ts:197-212`). So the issues and the returns each register a reader in
  `warehouses/stock/movement-departments.ts`, from the ids of their documents to the names of the departments, and the
  file asks them once, before its first line, as it asks for the names of stores, items and people
  (`warehouses/stock/stock.service.ts:221-239`): the movements' repository hands it the ids of the two kinds' documents
  beside the others, and a read that fails is still answered as an error. P6.5 makes it, for a return's movements cannot
  exist before an issue's.
- **The integrity report** gains three checks: a request's `issuedQty` is the sum of its posted issues' lines; an issue
  line's `returnedQty` is the sum of its posted returns'; an approved request with nothing left to issue, which should
  have closed. It reads an issue and a return that are posted, through `POSTED` (`reports/stock-integrity.ts:119-127`).
- **What a store held on paper.** Until each store is put right (§15), its balance is too high by what left on paper.

## 8. Papers and exports

| Paper | Of what, and when | Key | Counted | Says |
|---|---|---|---|---|
| «إذن صرف» | an issue: a preview of a draft, marked as one and with no number; the paper of record once posted | `administrationStockIssue.print` | yes: `printCount`, an audit row each, «نسخة رقم n» from the second | its number and day; the store and its branch; the request's number and its department; the recipient with their code, job title and department; per line the item, its unit, the quantity and notes; the notes (added 2027-01-02, P6.6); who posted it. Signed by the named keeper and by the recipient (P6Q-7) |
| «مرتجع صرف» | a posted return | `administrationStockReturn.view` | no, a form | its number and day; the store; the issue's number and the asking department; who returned the goods; per line the item, its unit, the quantity, the condition and the reason; the notes (added 2027-01-02, P6.6); who posted it. Signed by whoever returned the goods and by the named keeper |

- Each is composed by the web from the server's data on the module's letterhead (`lib/administration-letterhead.ts`), as
  the receipt's and the supplier return's are. A cancelled draft has no paper. No paper says a price.
- **The signed copy** is filed on the posted document, in the category of the stores' papers, and a later one is a new
  version of it (§4.3).
- **A request has no paper** (§1.2, OD-59 A), and no register of the three has an export (§1.3 item 15). What was
  consumed by department leaves in the movements' file (§7.11).

## 9. Pages, permission keys, navigation, role bundles

### 9.1 Permission keys, pages and role bundles

Three resources, ten keys (41 → 51), on three pages (12 → 15). They are design §6.2's names. The policy's page stays
last: it moves from 70 to 80, and the three take the places before it.

| Page · sort | Key | English label · Arabic label | Slice |
|---|---|---|---|
| `administration.material-requests` · 70 | `administrationMaterialRequest.view` | View material requests · «عرض طلبات الصرف» | P6.1 |
| | `administrationMaterialRequest.create` | Create and submit material requests · «إنشاء طلبات الصرف وتقديمها» | P6.1 |
| | `administrationMaterialRequest.edit` | Edit draft material requests · «تعديل مسودات طلبات الصرف» | P6.1 |
| | `administrationMaterialRequest.approve` | Approve material requests · «اعتماد طلبات الصرف» | P6.2, with the approval type that names it |
| | `administrationMaterialRequest.cancel` | Cancel material requests and what is left of them · «إلغاء طلبات الصرف والمتبقي منها» | P6.1 |
| `administration.stock-issues` · 71 | `administrationStockIssue.view` | View stock issues · «عرض أذون الصرف» | P6.3 |
| | `administrationStockIssue.create` | Record and post stock issues · «تسجيل أذون الصرف وترحيلها» | P6.3 |
| | `administrationStockIssue.print` | Print stock issues · «طباعة أذون الصرف» | P6.6 |
| `administration.stock-returns` · 72 | `administrationStockReturn.view` | View stock returns · «عرض مرتجعات الصرف» | P6.4a |
| | `administrationStockReturn.create` | Record and post stock returns · «تسجيل مرتجعات الصرف وترحيلها» | P6.4a |

**Role bundles,** all in P6.8 (§3). No role is new.

| Bundle | Keys today → after | Gains |
|---|---|---|
| Storekeeper «أمين المخزن» | 11 → 17 | `administrationMaterialRequest.view`; `administrationStockIssue.view .create .print`; `administrationStockReturn.view .create` |
| Department requester «منسق طلبات الإدارة» | 3 → 6 | `administrationMaterialRequest.view .create .edit` |
| Administrative Affairs manager «مدير الشئون الإدارية» | 15 → 20 | the three `.view` keys; `administrationMaterialRequest.approve .cancel` |
| Internal auditor «المراجع الداخلي» | 14 → 17 | the three `.view` keys |
| Procurement officer and manager, master-data administrator | unchanged | — |

- **A department's manager** who approves its requests holds `administrationMaterialRequest.approve` at department
  scope, and `.view` and `.cancel` beside it, so that the department itself can end what the store cannot supply
  (P6Q-4). No ready-made role gives either at that scope, as none gives `.approve` for purchase requests: the owner
  makes a role by hand (§15 step 1).
- **The storekeeper** still gets no order key. A request and an issue show no price, for neither stores one.

### 9.2 Web routes and navigation

| Route | Page | Guard | Slice |
|---|---|---|---|
| `material-requests` | `MaterialRequestsPage` | `administrationMaterialRequest.view` | P6.W1a |
| `material-requests/awaiting-decision` | `AwaitingDecisionPage`, told which document | `.approve` | P6.W1a |
| `material-requests/:id` | `MaterialRequestDetailPage` | `.view` or `.approve` | P6.W1a |
| `material-requests/new` · `material-requests/:id/edit` | `MaterialRequestEditorPage` | `.view`, then `.create` or `.edit` | P6.W2 |
| `stock-issues` · `stock-issues/:id` | `StockIssuesPage` · `StockIssueDetailPage` | `administrationStockIssue.view` | P6.W3a |
| `stock-issues/new?materialRequestId=…` · `stock-issues/:id/edit` | `StockIssueEditorPage` | `.view`, then `.create` | P6.W3b |
| `stock-returns` · `stock-returns/:id` | `StockReturnsPage` · `StockReturnDetailPage` | `administrationStockReturn.view` | P6.W4a |
| `stock-returns/new?stockIssueId=…` · `stock-returns/:id/edit` | `StockReturnEditorPage` | `.view`, then `.create` | P6.W4b |

Posting, cancelling and deciding are dialogs on the record, never routes. `stock-issues/new` without a request leads to
the requests awaiting issue, and `stock-returns/new` without an issue to the issues' register.

| Row | Route | Icon | Key | Slice |
|---|---|---|---|---|
| Material requests · «طلبات الصرف» | `/administration/material-requests` | `file` | `administrationMaterialRequest.view` | P6.W1a |
| Stock issues · «أذون الصرف» | `/administration/stock-issues` | `upload`, new | `administrationStockIssue.view` | P6.W3a |
| Stock returns · «مرتجعات الصرف» | `/administration/stock-returns` | `corner`, new | `administrationStockReturn.view` | P6.W4a |

The rows stand after the stock adjustments and before the policy. `upload` and `corner` are two names in
`apps/web/src/platform/navigation/app-icon.tsx`, for which the glyphs `UploadIcon` and `CornerDownIcon` exist.

| After | Paths of the module | Rows of the module · of the seed | Home: tiles · counts |
|---|---|---|---|
| P5 | 46 | 13 · 192 | 12 · 8 |
| P6.W1a | 49 | 14 · 193 | 13 · 9 |
| P6.W2 | 51 | 14 · 193 | 13 · 9 |
| P6.W3a | 53 | 15 · 194 | 14 · 10 |
| P6.W3b | 55 | 15 · 194 | 14 · 10 |
| P6.W4a | 57 | 16 · 195 | 15 · 10 |
| P6.W4b | 59 | 16 · 195 | 15 · 10 |
| P6.W5a | 59 | 16 · 195 | 15 · 11 |

### 9.3 Scope and reach

| Who | What they reach |
|---|---|
| a department's focal point | the requests of their department's copy, in their branch; with an own scope, their own alone. They edit, submit and withdraw only what they asked for themselves |
| an approver with `.approve` alone | the requests of their reach, opened from a notice or the awaiting page; no room, so the page reads again on focus |
| a keeper at branch scope | every request of the branch, whatever its department, and the issues and returns of its stores |
| `administrationStockIssue.create` over a department | nothing: it reaches no whole branch |
| a reader of an issue | its request's number and department; a link only with `administrationMaterialRequest.view` over it |
| a requester | their request's issues: number, day, recipient, quantities and what came back; a link only with `administrationStockIssue.view` |

### 9.4 Page notes

The UI follows the phases of ui-consistency, one page a task, each checked by an agent that did not write it. Every
string is in `apps/web/src/platform/localization/i18n.ts`, in both languages, with a store always «المخزن» /
"Warehouse".

- **Requests' register,** after `PurchaseRequestsPage`: the number, the day, the requester, the department, the store,
  the number of lines, both states. Filters: both states, the store, the department, "mine", the days, the number. A
  button «بانتظار الصرف» sets both states and keeps the store; it is a link with its parameters, so that a keeper's
  remembered filters do not answer in its place.
- **A request's record,** after `PurchaseRequestDetailPage`: the facts, the lines with asked, cancelled, issued and left
  to issue, the chain with its rounds, the attachments, and its issues, each with what came back of it. The button «صرف»
  opens an issue's editor.
- **A request's editor,** after `StockAdjustmentEditorPage`, which has a store, free lines and the state of a draft that
  moved: the store, the lines (item, unit, quantity, notes), the notes. No figure of stock (§1.3 item 8). With one store
  in the branch it is chosen already; with none the page says that the branch has no warehouse to ask (P6Q-1).
- **The awaiting page** takes a fourth document. An approver lowers a quantity, or cancels a line, in the decision's
  dialog, as on a PR.
- **Ending what is left.** One dialog, two titles, which the action's key chooses (§4.4): «إلغاء المتبقي للصرف» under
  the department's, «تعذّر صرف المتبقي» under the keeper's. Both ask for a reason and may cut line by line. While
  nothing was issued the keeper's button is off, and the page says that whoever may cancel the department's requests can
  end this one (P6Q-4).
- **Issues' register,** after `GoodsReceiptsPage`. It has no "new" button: its header leads to the requests awaiting
  issue.
- **An issue's editor,** after `GoodsReceiptEditorPage`: the request's facts; the recipient, starting with who asked, or
  empty when they have left or are outside the keeper's reach; per line what is left to issue, what is on hand, and the
  quantity, which starts at the smaller of the two. A line with more than is on hand is marked at its box, which holds
  no save; more than is left to issue holds it. Other drafts of the request are named.
- **An issue's record,** after `GoodsReceiptDetailPage`: the post dialog says the store, the recipient and the lines,
  and that it cannot be undone. It carries the paper, the signed copy, and its returns with a button that begins one.
- **Returns,** after the supplier returns' three pages: per line what may still come back, the quantity, the condition
  and the reason. The returner's box offers the people who work here today, and starts with the issue's recipient, who
  may have left. **A posted return with a damaged line** says that the goods are on the balance until a write-off takes
  them off, and leads whoever may write one to a new adjustment.
- **The stock pages:** the two new kinds with their words, «صرف» and «مرتجع صرف», and their tone with the kinds
  themselves (P6.4b, P6.5). P6.W4a adds what compiles without them: their links (`lib/stock-view.ts:188`), a return's
  reasons in words (`LINE_REASONS`, `:61-82`), and the department as the other side on an item's card.
- **The home page** gains three tiles and three counts: the requests awaiting my decision, the requests awaiting issue,
  and the balances at or under their item's minimum (§1.4), one for each store. Each is a list's own total, asked with
  `pageSize: 1`, and is shown to whoever holds that list's key. The issues posted today are a tile of P9's board (design
  §14.3).
- **The sentence about paper issues,** on the four stock pages, is not taken off at the start but changed (P6.8): what
  was handed out on paper before issues were recorded here is still on the balance until an approved adjustment takes it
  off. A small change takes it off when the owner says that the stores were put right (§15 step 2).
- **Shared code of the screens.** The late-answer rules of a posting are written three times, in the dialogs that post a
  receipt, a supplier return and an opening balance. They become one hook before a return's is written, its own commit
  in P6.W4a, with the specs of the three unchanged as the proof; an adjustment posts inside its decision, whose dialog
  stays as it is. The hook has a file of its own, `components/use-posting.ts`: the spec of what is told after a dialog
  was closed watches two hooks of `act-dialogs.ts`, and would not see them called from inside that same file. The
  dialogs of a PR (submit, decide, return, cancel, remainder cancel) take the request's kind, and serve an MR (P6.W1b,
  P6.W5a). The refusals' words of the three documents get files of their own beside `lib/refusals.ts`. Registers and
  records are not merged into one component.

## 10. Realtime, signals, audit and events

| Topic | Permission | Invalidates | Slice |
|---|---|---|---|
| `administration.materialRequest` | `administrationMaterialRequest.view` | `materialRequests`, `['executive', 'decisions']` | P6.1 |
| `administration.stockIssue` | `administrationStockIssue.view` | `stockIssues`, `materialRequests` | P6.3 |
| `administration.stockReturn` | `administrationStockReturn.view` | `stockReturns`, `stockIssues`, `materialRequests` | P6.4a |

Fifteen topics become eighteen. A topic and its row in the web's registry land together. A page that may be open to
`.approve` alone reads again when its tab is returned to, as an order's.

### 10.1 Signals

| Act | Signals → branch |
|---|---|
| Any act on a request, a file of it among them | `materialRequest` → the request's |
| Any act on an issue, a file and a print of record among them | `stockIssue` → the store's |
| A draft issue begun, edited or cancelled | and `materialRequest` → the request's: it holds back the request's cancel, and the request's page shows it |
| An issue posted | and `stock` → the store's; `materialRequest` → the request's |
| A return, any act | `stockReturn` → the store's |
| A return posted | and `stock`, `stockIssue` → the store's; `materialRequest` → the request's, whose page shows what came back |

Each signal names its entity as a literal, so the count of dynamic sites stays 19
(`apps/api/src/platform/realtime/realtime-registry.spec.ts:71`).

### 10.2 Audit

No verb is new. The entities are `administration/materialRequest/<id>`, `stockIssue` and `stockReturn`.

| Act | Verb | What the row says |
|---|---|---|
| a request's create, edit, submit, decide, return, cancel | as a PR's | as a PR's, with the store |
| a remainder cancel | `cancel`, `scope: 'remainder'` | the reason, the key it was done under, per line the quantity, and the status when it closes the request |
| create, edit, cancel a draft issue or return | `create`, `update`, `cancel` | the changed fields; per line its `mrLineId` or `issueLineId` |
| post an issue | `assign` | the number, the store, the request's number and its issue status after, the recipient's id, code and department; per line the item and the quantity |
| the request that an issue closes | `complete`, on the request | the status, and the issue's id and number |
| post a return | `return` | the number, the store, the issue's number, who returned; per line the item, the quantity, the condition and the reason |
| print an issue | `administrationPrint` | the paper, `stockIssue`, and its `printNumber` |
| a file linked, replaced or taken off | `update` | the field |
| a store whose named keeper has left | `alertRaised`, on the store, with no actor | `exitedEmployeeId`, `source: 'hr.employee.exited'` |
| a leaver's draft cancelled | `cancel`, with no actor | as a draft's cancel, and `source`, the task's name |

### 10.3 Events

Seven, emitted in the process after the commit, with no consumer in P6; twenty-one become twenty-eight. Each carries
`<document>Id`, `number`, `branchId` and `lineCount`, and no name, no words of a reason and no amount.

| Event | Also carries | Emitted by | Slice |
|---|---|---|---|
| `administration.materialRequest.submitted` · `.approved` · `.rejected` · `.cancelled` | `departmentId`, `requesterUserId`, `requesterEmployeeId`, `warehouseId`, `status`, `issueStatus` | as a PR's; a draft's cancel sends none | P6.2 |
| `administration.materialRequest.closed` | the same | the issue, or the remainder cancel, that completes it | P6.5 |
| `administration.stockIssue.posted` | `warehouseId`, `materialRequestId`, `departmentId` (the asking department's), `recipientEmployeeId`, `recipientDepartmentId` (null where HR gave none), `at` | the posting | P6.5 |
| `administration.stockReturn.posted` | `warehouseId`, `stockIssueId`, `departmentId` (the asking department's), `recipientDepartmentId` (its issue's), `at` | the posting | P6.4b |

`administration.item.belowMin` is emitted by an issue too, which is what it was made for. A return brings goods in and
sends none.

## 11. Notices, the daily tasks and senior management's page

### 11.1 The notices

Ten (33 → 43): eight in P6.2, `readyToIssue` in P6.3, which makes the key it asks for, and `issued` in P6.5. They follow
P5's rules: after the commit, in-app and e-mail, both languages, the number as the one variable, and nobody left out for
being the actor. `unissuedCancelled` is the one exception, for its rule is that somebody else acted. The first three are
of the category `approval`, the others `workflow`. Each opens the request.

| Template `materialRequest.…` | When | To | Subject en / ar | Body en / ar |
|---|---|---|---|---|
| `awaitingDecision` | submitted, or the next rung is reached | the live rung's approvers, without the barred | Material request awaiting your decision / «طلب صرف بانتظار قرارك» | Material request {{number}} is awaiting your decision. / «طلب الصرف {{number}} بانتظار قرارك.» |
| `reminder` | daily, once the wait has crossed a Cairo day | the same | Material request still awaiting your decision / «طلب صرف ما زال بانتظار قرارك» | Material request {{number}} is still awaiting your decision. / «طلب الصرف {{number}} ما زال بانتظار قرارك.» |
| `stuck` | nobody can decide it where it stands | as a PR's | Material request with nobody to decide it / «طلب صرف لا يوجد من يبت فيه» | Material request {{number}} is waiting, and nobody on its approval chain can decide it now. / «طلب الصرف {{number}} متوقف، ولا يوجد الآن في سلسلة اعتماده من يستطيع البت فيه.» |
| `approved` | the last approval | the requester | Material request approved / «تم اعتماد طلب صرف» | Material request {{number}} was approved. / «تم اعتماد طلب الصرف {{number}}.» |
| `readyToIssue` | the last approval | the keepers: whoever holds `administrationStockIssue.create` for the store's branch | Material request to issue / «طلب صرف بانتظار الصرف» | Material request {{number}} was approved and is waiting to be issued from the warehouse. / «اعتُمد طلب الصرف {{number}}، وهو بانتظار الصرف من المخزن.» |
| `rejected` | rejected | the requester | Material request rejected / «تم رفض طلب صرف» | Material request {{number}} was rejected. / «تم رفض طلب الصرف {{number}}.» |
| `returned` | returned for amendment | the requester | Material request returned for amendment / «أُعيد طلب صرف للتعديل» | Material request {{number}} was returned to you for amendment. / «أُعيد إليك طلب الصرف {{number}} لتعديله.» |
| `cancelled` | cancelled while it awaited a decision | the approvers it waited on | Material request cancelled / «تم إلغاء طلب صرف» | Material request {{number}}, which was awaiting your decision, was cancelled. / «تم إلغاء طلب الصرف {{number}} الذي كان بانتظار قرارك.» |
| `issued` | an issue of it is posted | the requester | Items of your request were issued / «صُرفت بنود من طلبك» | The warehouse issued items of material request {{number}}. Its record shows what was issued and what is left. / «صرف المخزن بنودًا من طلب الصرف {{number}}، وتعرض صفحته ما صُرف وما بقي.» |
| `unissuedCancelled` | somebody other than the requester cancelled the submitted or approved request, or what was left of it | the requester | What was not issued of your request was cancelled / «أُلغي ما لم يُصرف من طلبك» | Quantities of material request {{number}} that had not been issued were cancelled. Its record shows the reason. / «أُلغيت من طلب الصرف {{number}} كميات لم تُصرف، وتعرض صفحته السبب.» |

- **The keepers** are told as P5 tells them of a late delivery, `{ permission, scope: 'branch', branchId }`: every
  keeper of the branch, for a key is held by branch and not by store.
- **The requester** is told when somebody else ends their request, wholly or in part (C7). A PR's requester is not, as
  P2 built it, for they wait on an order and not at a store's window.
- **Not told, on purpose:** the keepers, when a request they were told of is cancelled, for it leaves their list; the
  recipient, who is there; anybody, of a return, of an item at its minimum, or of a leaver's draft cancelled.

### 11.2 The two daily tasks

Both `0 6 * * *`, through `runDailySweep`, five tasks becoming seven. They are added after the fifth.

- **`administration.materialRequestApprovals`** (P6.2) sweeps the requests awaiting a decision through
  `shared/approval-sweep.ts`, as the other three do. It is armed at once: there is nothing for it to read before the
  start.
- **`administration.leaverDrafts`** (P6.7): §7.10. **Its first run cancels the old drafts of purchase requests whose
  requesters have left** (P6Q-6). Each kind of request has a log line of its own, which counts the drafts read, and of
  them those cancelled, those that moved, those kept and those that failed.

### 11.3 Senior management's page

One desk, `administration.materialRequest`, after `warehouses/stock-adjustments/stock-adjustment-desk.ts`: the requests
that wait on management, the oldest first. A row says who asked and the department, as every decision's does, and the
store and the number of lines. The figure `materialRequestsAwaiting`, "Material requests to approve" / «طلبات صرف
بانتظار الاعتماد», counts by branch. Six desks become seven. A chain that ends in the department puts none there; the
desk is built all the same, for a chain may name management on any day, and every other approval document of the module
has one.

## 12. Tests

Each slice carries its own. A test of a guard is shown to have teeth: a fault is planted, the test fails, the fault is
taken out.

### 12.1 Unit specs

- **P6.0:** the moved rules keep their specs; the scans of the features' text follow it to its new place, and none is
  loosened (§3.1).
- **Requests:** the table of states and its guard sets; each refusal of §4.4; the actions under every mix of key, reach
  and state; the store list for a department's key, and for a draft whose requester moved; the audit's rows and the
  events' payloads; the two keys of the remainder's cancel, a department grant of the keeper's key refused among them.
- **Issues and returns:** the lines built from what they cite; the legs; the refusals; the actions; what is to issue and
  what may come back; the paper's data.
- **The ledger:** both kinds' legs and rules; the integrity report's three checks; the item card's other side; the
  movements' file with a department on an issue's and a return's rows and none on the others.
- **Leavers:** the handler writes one row a store, with a null actor, and nothing else; the task cancels on a positive
  `exited` alone.
- **Web:** each page's states, its actions and its late answers; the words of every refusal in both languages; the two
  papers' Latin digits; the registries of §12.3.

### 12.2 Integration

On a replica set, as P5's. Worlds: one for requests, one for issues over it, one for returns over that.

| What | Cases |
|---|---|
| A request's life | each row of §7.2, its refusals in order, and who reads it: own, department, branch, another branch |
| Who asks for what | a store of another branch, a retired one, an item not stocked, a unit that changed |
| The chain | A1, B1; a cut recorded and folded; an approver over a department |
| An issue's life | draft, edit, cancel; posting moves the balance, the movements, the request's counters and its state together; a fault at the hook leaves nothing |
| The remainder cancel | an approved request with nothing issued, cancelled whole by whoever holds the role of §15 step 1; the department's cancel and the keeper's; refused with nothing issued; while a draft issue stands, a cut that leaves something goes through and one that leaves nothing is refused |
| A return's life | the same as an issue's; a damaged line goes on the balance; a request that closed stays closed, its `issuedQty` untouched |
| **Races** | two issues of one request's last quantity: one posts, the other is told what is left; two issues of the last of an item from two requests: one posts, the other is told what is on hand; one draft posted twice: the second is told it was posted; an issue against a remainder cancel, and against a cancel: one wins; two returns of one issue line; an issue and a return of one item in one store |
| Files and papers | a signed copy filed, replaced and withdrawn; the count of prints; what Files' own delete is answered |
| Leavers | one is refused as a recipient, and taken as a returner; a draft of each kind cancelled, a submitted request untouched, a run with HR absent cancels nothing |
| One person for each role | the whole path of §1 by people who hold the ready-made roles, and a department's approver with the role of §15 step 1 (P6.8): asked, approved, issued in two parts, one returned damaged and written off, closed; then the integrity report finds nothing |

### 12.3 Existing counts that change (RK-17)

| Count | Where | From → to |
|---|---|---|
| keys; pages; route prefixes; collections | `administration.module.spec.ts` | 41 → 51; 12 → 15; 17 → 20; 17 → 20 |
| subscriptions; tasks; file authorizers; topics | the same; the tasks in `rfq-sweeps.spec.ts` and by name in `administration-late-deliveries.spec.ts` too | 0 → 1; 5 → 7; 8 → 11; 15 → 18 |
| the roles' key lists, in two specs | the same; `administration-catalog.spec.ts` | §9.1 |
| the three checks that want the new keys in roles | `administration.module.spec.ts:781-784`, `:933-940`, `:962-970` | less the keys that wait, until P6.8 (§3) |
| the last task | `administration.module.spec.ts:305-313` reads the late deliveries' as the last one | by its key, from P6.2 |
| who may pick an item; the people's gate | the same; the web's contract spec | 4 → 5; 2 → 4 |
| models, number indexes, signed-copy hosts, attachment hosts | `administration-indexes.spec.ts` | 17 → 20; 7 → 10; 5 → 7; 5 → 7 |
| repositories; documents of a department; documents of a store's branch | `administration-scope-guards.spec.ts` | 15 → 18; 1 → 2; 6 → 8 |
| importers of each feature | `administration-isolation.spec.ts` | + the three |
| who posts | `stock-guards.spec.ts` | 4 → 6 |
| templates; the events of the module | `administration.seed.spec.ts`; `administration.spec.ts`, `catalog.spec.ts` | 33 → 43; 21 → 28 |
| document kinds; movement kinds; stock documents; unit locks | the contracts' specs | 7 → 10; 6 → 8; 4 → 6; 4 → 5. Two specs take `issue` for a kind that is refused, and name another: `administration-warehouses.spec.ts:405` of the contracts, `stock-guards.spec.ts:147` of the API |
| seeded rows; the module's rows | `seed-navigation.spec.ts`, `auth-seed-login.spec.ts`; `seed-navigation-administration.spec.ts` | 192 → 195; 13 → 16 |
| page registry | the output of `scripts/check-page-registry.mjs`, pinned nowhere | 164 → 167 pages; 548 of 578 → 558 of 588 keys |
| collections the workforce reset keeps; HR's name copies | `targets.spec.ts`, `workforce-reset.spec.ts`; `employee-name-copies.spec.ts` | 25 → 28; + the names of §6.5 |
| senior management's desks; figures | `figures.service.spec.ts`; `company-figures` | 6 → 7; + 1 |
| routers, query subtrees, acts that read again, dialogs told late, files' cards | the web's specs | 17 → 20; 13 → 16; + one each |
| who uses the person box | `administration-employee-picker.spec.ts:121` | the warehouse form alone → with the editors of issues and returns |
| remembered filters, print doors, files with Latin digits | the web's shared specs | each page in one list; 5 → 7; 6 → 8 |

Where a slice finds another number, it corrects this table and says so.

### 12.4 What is read by hand

The two papers, printed and read on paper, and each new page on a phone's width in both languages. The first is the
owner's with the earlier papers (§16).

## 13. The file list

The write allowlist per slice (design §18.4): a pull request that needs a file outside its rows says so and why. Each
spec sits beside its file and is not listed; §12 names those that change elsewhere. A file that is new follows the one
of the same name in the feature it is written after.

### 13.1 API and contracts

| File | Is | Slice | Purpose |
|---|---|---|---|
| the files of §3.1's column "To"; contracts `modules/administration-requests.ts` | new; `people/placement.ts`, `people/index.ts`, `shared/refusals.ts`, `shared/snapshot-schemas.ts` changed | P6.0 | §3.1 |
| the services, rules and models of the PR, the order, the adjustment, the opening and the RFQ; the PR's `-files.ts`, `-audit.ts`, `-lifecycle.ts`, `index.ts`; `administration.seed.ts`; contracts `modules/administration-procurement.ts`, `index.ts` | changed; `purchase-request-snapshots.ts` deleted | P6.0 | they read the pieces from their new place |
| `warehouses/material-requests/`: `material-request.model.ts`, `.repository.ts`, `.service.ts`, `.controller.ts`, `.routes.ts`, `-lifecycle.ts`, `-rules.ts`, `-files.ts`, `-audit.ts`, `-item-lock.ts`, `-warehouse-hold.ts`, `-warehouses.ts` (the stores a requester may choose), `index.ts` | new | P6.1 | the draft, its record and its attachments |
| `warehouses/warehouses/warehouse-snapshots.ts`, `index.ts` | changed | P6.1 | the active stores of one branch, for a feature that has settled the reach itself (`activeIn`, `warehouse.repository.ts:56`) |
| the same folder: `-approval.ts`, `-events.ts`, `-notices.ts`, `-sweeps.ts`, `-desk.ts`, `-figures.ts`; and the repository, service, controller, routes, rules, lifecycle, files, audit, `index.ts` | new; changed | P6.2 | the chain and all that it tells |
| `shared/approvals.ts` (`:92-105`); `company-figures.ts`; contracts `platform/company-figures.ts`, `modules/executive.ts`, `platform/notification-target.ts` | changed | P6.2 | the type `administration.materialRequest`; the desk and its figure; where a notice leads |
| `catalog/items/item.routes.ts`, `item-unit-lock.ts` | changed | P6.1 | the item box's fifth key; the line that locks a unit |
| `warehouses/stock-issues/`: `stock-issue.model.ts`, `.repository.ts`, `.service.ts`, `.controller.ts`, `.routes.ts`, `-lifecycle.ts`, `-rules.ts`, `-audit.ts`, `-issuable.ts`, `-of-request.ts`, `-request-answer.ts`, `-warehouse-hold.ts`, `index.ts` | new | P6.3 | the draft; what it starts from; what it answers its request |
| `warehouses/material-requests/`: `material-request-issues.ts`; the repository, service, rules, lifecycle, notices, `index.ts` | new; changed | P6.3 | the registry of a request's issues; the refusal of a cancel; the request as an issue reads it; `readyToIssue` |
| `people/people.controller.ts`, `people.routes.ts`, `people.service.ts` | changed | P6.3; P6.4a | `for`, and each document's own scope. `peopleScopesOf` takes the document, and is asked for the warehouse's where a store's save calls it (`warehouse.service.ts:372`) |
| `warehouses/stock-returns/`: `stock-return.model.ts`, `.repository.ts`, `.service.ts`, `.controller.ts`, `.routes.ts`, `-lifecycle.ts`, `-rules.ts`, `-files.ts`, `-audit.ts`, `-issue-answer.ts`, `-warehouse-hold.ts`, `index.ts` | new | P6.4a | the draft with its evidence; what it answers its issue |
| `warehouses/stock-issues/`: `stock-issue-returns.ts`, `stock-issue-returnable.ts`, `stock-issue-returning.ts`; the repository, service, controller, routes, rules, lifecycle, `-of-request.ts`, `index.ts` | new; changed | P6.4a; `-returning.ts` and the repository's write P6.4b | the registry of an issue's returns; what may still come back; the write of `returnedQty` |
| `warehouses/stock-returns/stock-return-events.ts`, `-reports.ts`; the service, repository, controller, routes, rules, lifecycle, audit, `index.ts` | new; changed | P6.4b | the posting, and what the integrity report asks of it |
| `warehouses/stock/`: `stock-posting.ts`, `stock.service.ts`, `stock-export.ts`, `stock-cards.ts`, `index.ts`; `reports/stock-integrity.ts`; `administration.mappers.ts` | changed | P6.4b; P6.5 | a kind's rule, its words and its document (§3) |
| `warehouses/stock-issues/stock-issue-events.ts`, `-notices.ts`, `-reports.ts`; the service, repository, controller, routes, rules, lifecycle, audit, `index.ts` | new; changed | P6.5 | the posting; the departments of issues |
| `warehouses/stock-returns/stock-return-reports.ts`, `.repository.ts`, `index.ts` | changed | P6.5 | the departments of returns |
| `warehouses/material-requests/`: `material-request-issuing.ts`, `-progress.ts`, `-reports.ts`; the model, repository, service, controller, routes, rules, lifecycle, audit, events, notices, `index.ts` | new; changed | P6.5 | the one writer of `issuedQty`; the close; the remainder cancel |
| `warehouses/stock/movement-departments.ts`, `stock-movement.repository.ts`, `stock-export.ts`, `stock.service.ts`, `index.ts`; `reports/stock-integrity.ts`, `stock-integrity-rules.ts`, `item-card.ts`, `card-export.ts`, `report.controller.ts` | new; changed | P6.5 | the asking department in the file and on the card; the three checks (§7.11) |
| `shared/line-moves.ts` | changed | P6.5 | `issuedQty` among the counters that move, and among those that a write's room is taken from (§7.4, §7.5); `returnedQty` is there |
| `warehouses/stock-issues/stock-issue-paper.ts`, `-files.ts`; `warehouses/stock-returns/stock-return-paper.ts`; the service, repository, controller, routes, rules, lifecycle, audit, `index.ts` of both, and `stock-return-files.ts` | new; changed | P6.6 | the two papers, the count, the signed copies |
| `warehouses/warehouses/warehouse-keeper-exit.ts`, `warehouse.model.ts`, `warehouse.repository.ts`, `warehouse-audit.ts`, `index.ts`; `shared/leaver-drafts.ts`, `shared/nobody.ts`, `shared/approval-host.ts`; `people/people.service.ts`; the PR's and the MR's `-leavers.ts`, repository, audit and `index.ts` | new; changed | P6.7 | §7.9, §7.10 |
| `administration.module.ts`, `administration.seed.ts`, `administration-indexes.ts`, `administration.mappers.ts`, `shared/test-hooks.ts` | changed | each | registration, seeds, indexes, the DTOs of records, hooks |
| `administration-roles.ts` | changed | P6.8 | §9.1 |
| `apps/api/src/platform/realtime/realtime-registry.ts`; `apps/api/src/workforce-reset/targets.ts`; `apps/api/src/modules/hr/employee-management/employees/employee-name-copies.ts` | changed | P6.1; P6.3; P6.4a | a topic, a row, a name for each document |
| `apps/api/src/seed-navigation.ts` | changed | P6.W1a; P6.W3a; P6.W4a | three rows |
| the contract files of §5 | changed | §5 | contracts |

### 13.2 Web

Under `apps/web/src/modules/administration/` unless the path says otherwise.

| File | Is | Slice | Purpose |
|---|---|---|---|
| `api/administration-keys.ts`; `apps/web/src/platform/realtime/invalidation-registry.ts`; `components/ItemPicker.tsx`, `EmployeePicker.tsx`; `lib/stock-view.ts` | changed | P6.1, P6.3, P6.4a; the keys of a request's lists P6.W1a; the kinds' tone P6.4b, P6.5 | what an API slice must bring with it (§3) |
| `lib/stock-integrity-view.ts` | changed | P6.4b; P6.5 | a document's name, keys and path, and a figure's word (§3); the two paths in P6.W3a and P6.W4a |
| `api/people-api.ts`, `people-queries.ts` | changed | P6.3; P6.4a | `for` in the call, and in the key its answer is kept under |
| `apps/web/src/modules/executive/components/FigureTile.tsx`, `lib/decision-view.ts`, `lib/brief-document.ts` | changed | P6.2 | the figure and the decision, on the page and in the printed brief |
| `apps/web/src/platform/localization/i18n.ts` | changed | each | every string, in both languages |
| `api/material-requests-api.ts`, `-queries.ts`; `pages/MaterialRequestsPage.tsx`, `MaterialRequestDetailPage.tsx`; `components/DepartmentFilter.tsx`; `lib/material-request-view.ts` | new | P6.W1a | the register and the record; the department's box, out of the PR's register |
| `pages/AwaitingDecisionPage.tsx`, `AdministrationHomePage.tsx`, `PurchaseRequestsPage.tsx`, `PurchaseRequestDetailPage.tsx`; `components/DocumentAttachments.tsx`, `StockMoves.tsx`, `PurchaseRequestStatusBadge.tsx`; `api/rfqs-queries.ts`; `routes.tsx` | changed | P6.W1a | a fourth document that waits; a tile; the box of departments; "System" as who cancelled; its files, whose record has no signed copy; the mark of a unit that changed; one pill for both kinds of request |
| `components/MaterialRequestActionDialogs.tsx`; `lib/material-request-refusals.ts` | new | P6.W1b | the five acts, by the PR's dialogs; what the server refuses of a request, worded |
| `components/PurchaseRequestActionDialogs.tsx`; `lib/refusals.ts`, `purchase-request-view.ts`, `purchase-request-form.ts`, `material-request-view.ts`; `api/material-requests-api.ts`, `-queries.ts`; the record's page | changed | P6.W1b | the dialogs, by the request's kind; the buttons a record draws, by its acts |
| `pages/MaterialRequestEditorPage.tsx`; `components/MaterialRequestLineFields.tsx`; `lib/material-request-form.ts`, `stock-line-merge.ts` | new | P6.W2 | the editor; the lines of a draft laid over a newer one, out of the adjustment's form |
| `lib/material-request-refusals.ts`, `material-request-view.ts`, `stock-adjustment-form.ts`; `components/StockLineBoxes.tsx`; `api/material-requests-api.ts`, `-queries.ts`, `administration-keys.ts`; `routes.tsx`; the register and the record | changed | P6.W2 | a draft's refusals beside their boxes; a word of advice under an item; the stores a request may ask; the buttons that open the editor |
| `api/stock-issues-api.ts`, `-queries.ts`; `pages/StockIssuesPage.tsx`, `StockIssueDetailPage.tsx`; `components/StockIssueActionDialogs.tsx`, `StockIssueNotes.tsx`, `RequestIssues.tsx`, `RequestChip.tsx`; `lib/stock-issue-view.ts` | new | P6.W3a | the register, the record, a request's issues |
| `pages/MaterialRequestsPage.tsx`, `MaterialRequestDetailPage.tsx`, `AdministrationHomePage.tsx`; `components/StockMoves.tsx`; `lib/material-request-view.ts`, `stock-view.ts`, `stock-adjustment-view.ts`; `api/administration-keys.ts`; `routes.tsx`; `apps/web/src/platform/navigation/app-icon.tsx` | changed | P6.W3a | the keeper's list; a tile and its count; the links and the marks of a line; where a request's issues are kept; the icon |
| `pages/StockIssueEditorPage.tsx`; `components/StockIssueLineFields.tsx`; `lib/stock-issue-form.ts`, `stock-issue-refusals.ts` | new | P6.W3b | the editor |
| `routes.tsx`; `pages/MaterialRequestDetailPage.tsx`, `StockIssueDetailPage.tsx`; `components/EmployeePicker.tsx`, `StockLineBoxes.tsx`, `StockDraftParts.tsx`, `StockIssueNotes.tsx`, `editor-save.ts`; `lib/stock-issue-view.ts`, `material-request-view.ts`, `refusals.ts`; `api/stock-issues-api.ts`, `-queries.ts`, `administration-keys.ts` | changed | P6.W3b | the buttons that open it; the person box's words for a document; what is on hand, on a line's card; the calls |
| `api/stock-returns-api.ts`, `-queries.ts`; `pages/StockReturnsPage.tsx`, `StockReturnDetailPage.tsx`; `components/StockReturnActionDialogs.tsx`, `IssueReturns.tsx`, `IssueChip.tsx`, `DamagedMark.tsx`; `lib/stock-return-view.ts`, `stock-return-refusals.ts` | new | P6.W4a | the register, the record, an issue's returns; what the posting refuses, worded |
| `components/use-posting.ts`, new, and the action dialogs of receipts, supplier returns and openings; `components/DocumentAttachments.tsx`, `StockMoves.tsx`; `lib/stock-view.ts`, `stock-card-view.ts`, `stock-card-print.ts`, `stock-integrity-view.ts`; `api/administration-keys.ts`; `pages/StockIssueDetailPage.tsx`, `AdministrationHomePage.tsx`, `ItemCardPage.tsx`; `routes.tsx`; `app-icon.tsx` | changed | P6.W4a | the posting's hook; the return's evidence; the links and the words among the movements; the other side on an item's card; a tile and its icon |
| `pages/StockReturnEditorPage.tsx`; `components/StockReturnLineFields.tsx`; `lib/stock-return-form.ts` | new | P6.W4b | the editor |
| `routes.tsx`; `pages/StockIssueDetailPage.tsx`, `StockReturnDetailPage.tsx`; `lib/stock-return-refusals.ts`, `stock-return-view.ts`, `stock-issue-view.ts`; `api/stock-returns-api.ts`, `-queries.ts`, `stock-issues-api.ts`, `-queries.ts`, `administration-keys.ts`; `lib/supplier-return-form.ts`; the headers of `components/StockLineBoxes.tsx`, `StockDraftParts.tsx`, `EmployeePicker.tsx`, `editor-save.ts` | changed | P6.W4b | the buttons that open it; where each refusal stands beside its box; the calls, and what may still come back of an issue; a stale save over an emptied card |
| `components/StockIssueActionDialogs.tsx`, `CancelRemainderDialog.tsx`, `StockMoves.tsx`; `lib/remainder-form.ts`, `refusals.ts`, `stock-issue-refusals.ts`, `stock-issue-view.ts`, `material-request-view.ts`; `api/stock-issues-api.ts`, `-queries.ts`, `material-requests-api.ts`, `-queries.ts`; the two records; `AdministrationHomePage.tsx` | changed | P6.W5a | the posting, and where each refusal of it stands; the remainder cancel under its two names; the balances at their minimum |
| `lib/stock-issue-print.ts`, `stock-return-print.ts`; `components/StockDocumentSignedCopies.tsx`; the two records and their `api/` | new; changed | P6.W5b | the two papers and their signed copies |
| `components/IssuedOnPaperNote.tsx`; `i18n.ts` | changed | P6.8 | §9.4 |

### 13.3 Documents

All changed: this file; design §16.12 and §22; `CHANGELOG.md`; `docs/05-database/database-design.md` §4D, three
collections and two kinds; `docs/01-domain/bounded-contexts.md`; `docs/01-business/module-hierarchy.md`;
`docs/12-planning/executive-module-design.md`, one key. Each in the slice that makes it true.

## 14. What P6 does not touch

| Left to | What | What it leaves |
|---|---|---|
| P7 | Transfers between stores; counts | If P6Q-1's (b) is chosen before transfers exist, goods of one branch are handed out in another by an issue |
| P8 | Invoices and the hand-over to Finance | Issues carry no value |
| P9 | The board's issuing tiles, the report of issues by department, item and month (C5), the nightly integrity check, the low-stock digest | §1.2 OD-61 A. Until then the register of issues and the movements' file answer what a department consumed |
| The owner | Self-service requests (OD-38 B), direct issues (OD-40), cost centers (OD-41), reservations (OD-42), a central store (P6Q-1) | §1.2, §2 |
| HR, IT, Fleet | Their own registers of devices, parts and consumables | IT's stores stay IT's (OD-02 A) |

## 15. Migration posture

**No migration.** Three collections are new and empty, one small index is added to the stores, and no stored document is
rewritten. The seed adds ten keys' labels, ten templates, three counters and three rows of navigation at boot; the
ready-made roles are rewritten at every boot and widen in P6.8 alone.

**What a deploy changes by itself:** from P6.7, the daily task cancels the drafts of purchase requests whose requesters
have left (P6Q-6). Nothing else moves before somebody acts.

**Before the first request,** in this order, by the owner:

1. Whoever approves in a department is given `administrationMaterialRequest.view`, `.approve` and `.cancel` over it, by
   a role made by hand. Without `.view` they could decide a request and never cancel one, as on a PR (§4.1).
2. **Each store is put right before its first issue:** what left it on paper since its opening is taken off by an
   approved adjustment with the reason «صُرف على الورق», from the paper slips or from a second count. Then the owner
   says so, and the sentence on the stock pages comes off (§9.4). Nobody reads production's data to check it.
3. Each department that asks has a holder of «منسق طلبات الإدارة» at its own scope, and its branch has a store (P6Q-1).
   In a branch whose store has not been put right (step 2), this step waits until it has.
4. The chain for «طلبات الصرف» is set on `/system/approvals`, last: it is one for the whole company, and until it is set
   every submission is refused, and says so.

What a store issued on paper is never entered again as an issue: the adjustment of step 2 took it off.

**To stop it:** the keeper's role is taken off in a branch, or the chain is emptied, which refuses new submissions; both
need no deploy. **A revert** of P6.8 takes the keys off the roles at the next boot and leaves what was posted. Once an
issue is posted, a fault is mended forward: a revert of P6.5 or earlier would leave movements of a kind that the code no
longer knows.

## 16. Exit criteria

| # | Holds when | Checked by |
|---|---|---|
| 1 | An issue moves its movements, the balance, its request's counters and its state together, or nothing | §12.2, the hook's fault |
| 2 | Concurrent issues never issue more than a line's open quantity, nor more than is on hand | §12.2, the races |
| 3 | Concurrent returns never return more than an issue's line, and never change the request | the same |
| 4 | A requester with an own scope reads only their own requests; a keeper of one branch reads no other's | §12.2 |
| 5 | The service refuses the pairs A1 and B1 on a request | §12.1, §12.2 |
| 6 | A submission with no chain, or with nobody on it, is refused | §12.2 |
| 7 | A cut at the decision lowers and never raises, and is folded into the quantities when the request is returned for amendment | §12.1 |
| 8 | Before anything was issued only whoever may cancel the department's requests, or a requester who withdraws in time, ends a request. After that whoever may cancel them, or the store's keeper, ends what is left, and nobody else | §12.2 |
| 9 | A draft issue holds back what would end its request, and the refusal says whose it is | §12.2 |
| 10 | The integrity report finds nothing after every case of §12.2, and finds each planted fault | §12.1, §12.2 |
| 11 | The issue's paper is counted and audited; neither paper says a price | §12.1 |
| 12 | A leaver is refused as a recipient, and their drafts are cancelled only when HR says they left | §12.2 |
| 13 | No page or answer of the three shows a national ID, or a quantity on hand to whoever holds neither the stock's view nor the issue's create | the contracts' specs |
| 14 | People who hold the ready-made roles, and an approver with the role of §15 step 1, walk the whole path | §12.2, P6.8 |
| 15 | Every count of §12.3 is as built, every check of CI is green on `main`, and production runs it | each pull request |
| 16 | The owner has been told of §2's questions and of §15's steps, in Arabic | the closing report |
| 17 | The owner accepts the phase, and reads the two papers on paper | the owner, with the earlier phases' (§1) |

## 17. Risks

| Risk | What P6 does |
|---|---|
| A store's balance is too high when its first issue is posted, because paper issues were not taken off | §15 step 2; the sentence on the stock pages until the owner says so; a shelf that holds less than the balance is found by the keeper, and corrected by an adjustment |
| Issues are the most frequent posting, and all of a year take one counter | As P5's: a posting retries; one that runs out answers 5xx and the dialog reads the document again. If real postings turn out slow, P5's remedies come first (P5's plan §1.2, OD-85) |
| P6.0 changes a rule while moving it, in features that are in use | The integration specs of the three features pass unchanged (§3.1) |
| The keeper's key on a request's route opens more than it should | It is judged on the store's branch alone, after the department's key failed; a case for each grant (§12.1) |
| A leaver is read wrongly and a draft is lost | Only a positive `exited`; only drafts; the record keeps every line, and a new request can be written from it |
| The exit event is lost | Nothing depends on it: the daily task reads the directory |
| A name of a person is kept where HR's delete does not know it | The spec of the name copies fails on any new path (§6.5) |
| Slices grow past a review | Each is split before it is opened (§3) |
| A branch with no store cannot ask | P6Q-1, told to the owner first |

## 18. Review

Design review of this re-detail, **Full** preset, 2027-01-01, as the design-review skill runs it
(`.claude/skills/design-review/SKILL.md`), in the form of P5's record (`administration-module-phase-5.md`, §18). The
feature range is the front matter to §2; the detailed range starts at §3, the delivery plan. The review is the gate
before P6.0, P6's first code pull request (design §18).

- **Reviewers run.** A `egm-zoom-out`; B `egm-comprehension`; C `egm-design`, `egm-structural` and `egm-style`; the
  fixes; D `egm-zoom-out`, with A's findings, and E `egm-implementation-readiness`, `egm-codebase-details` and
  `egm-style`, started together, for D changed nothing of what E reads; the fixes. The fixes changed
  E's range materially, so `egm-implementation-readiness` and `egm-codebase-details` read it once more; the fixes. Not
  run: none.
- **Dropped under (a) to (d).** None.
- **Round 1 (A–C): 79 findings, 31 Major and 48 Nit, no Blocker.** All that was valid is fixed, less the three below.
  - *What the owner hears.* Whether one store supplies more than one branch today is asked as a fact beside P6Q-1; what
    an issue typed wrongly costs is told whole (§2).
  - *Who ends what the store cannot give* is said for both keys and both moments (§7.5, P6Q-4).
  - *One count.* Consumption is counted by the asking department everywhere, and the recipient's is on the issue alone
    (§1.2 OD-41 A, C6).
  - *The order of the slices.* The ways out come before the way in (§3).
- **Round 2 (D–E): 45 findings, one Blocker, 18 Major and 26 Nit.** All that was valid is fixed.
  - *The blocker.* The movements' file was to name a department that no movement keeps, and no slice built it. §7.11
    says where the name comes from, which column it is, and that P6.5 makes it.
  - *What does not compile apart* is named, kind by kind and document by document, with the slice that brings it (§3).
  - *P6.0* has its pieces, what each is handed, and what proves that nothing changed, in §3.1.
  - *Every answer's fields,* with what is null and when, are in §6.6, and every file with its slice in §13.
  - *Codes.* A retired store is refused at a save with one code and at a posting with another, as P5's are; "the same"
    no longer stands for a code (§4.4).
  - *A button that was missing.* The keeper of a request with nothing issued is shown the act, off, with the reason
    (§4.4).
- **E again: 28 findings, no Blocker, 12 Major and 16 Nit,** some of them found by both. All are fixed.
  - *Files without a slice:* what the web spells out by kind beyond the stock pages, the buttons and routes of the two
    editors, and each feature's `index.ts` (§3, §13).
  - *The movements' file* asks for the departments before its first line, as it asks for every other name (§7.11).
  - *A department's approver* could decide and not cancel: the role made by hand holds `.view` too (§15 step 1).
  - *Who is refused at a posting.* A recipient's reach is asked at the save, and only whether they have left at the
    posting (§1.3 item 9).
- **Accepted.** Senior management's desk is built though a chain may end in the department (§11.3).
- **Declined, Nit.** A warning in the return's dialog when the requester has left: the returned draft is ended the next
  morning, and P6Q-6 says so. A notice from the keeper to the department that nothing can be given: P6Q-4 puts the
  question to the owner.
- **Contested, open, escalated.** None. The seven questions of §2 were there before the review; each is built as its
  working default.
