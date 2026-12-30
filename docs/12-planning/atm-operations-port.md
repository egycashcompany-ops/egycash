# ATM Operations — module port

**Status:** approved by the owner (design 2026-08-23) · **Source:** the standalone
`egycashcompany-ops/ATM` system (Express 4 + EJS + Mongoose 6, one deployment per branch) and its
per-branch mail reader `egycashcompany-ops/Automation` · **Target:** ECMS module `atm`

This is a PORT record, not a redesign: the legacy Operations behaviour is the specification, and
where this document and the code disagree with the original system, the original system is the
bug report. File:line references point into the two source repositories.

> **Scope.** The legacy ATM system has eight sections (efficiency/investigations, back office,
> open-cash vault, ATM vault, supplies, review, preparation, operations). This port delivers
> **Operations only**: `/atm_replenishment` (+`_done`), `/atm_maintenance` (+`_done`),
> `/mail_maintenance` (+`_log`), `/all_atm` — plus `/data_edit_atm`, added to scope by the owner
> after design approval (it is the machine-master dependency the operations pages validate
> against). The other sections arrive as later slices of this same manifest.

---

## 1. The rule the port was executed under

> انقل الـOperations إلى ECMS مع الحفاظ على السلوك الحالي للـlegacy system كما هو قدر الإمكان،
> ثم اربطه فقط بالبنية المشتركة الموجودة في ECMS.

So: **behaviour preserved, scaffolding replaced** (the gold-port rule). Multi-row opens, the
open→close lifecycle with timing from the moment of opening, the two-group grid, the timer's
1h/2h/3h colour ladder, the leader shift-cascade, the mail accept/reject flow and its
categorization, the `-D` delete rename — all the legacy's. Auth, RBAC, branch scoping, audit,
validation, concurrency and the HTTP shape are the platform's, because that is what "part of
ECMS" means.

## 2. Legacy → ECMS map

| Legacy | ECMS | Notes |
| --- | --- | --- |
| `atm` collection (models/atm.js) | `atm_machines` | + `branchId` (D-branch below); unique `(branchId, machineCode)` over live rows |
| `atm_rep_log` (models/atm_rep_log.js) | `atm_replenishments` | `end:0/1` → `closedAt: null/Date`; vestigial `status` (always 0) not carried (G3); `service_type` (always `''` on rep) not carried |
| `atm_maint_log` (models/atm_maint_log.js) | `atm_maintenances` | + `source: manual|mail` + `mailTicketId` (provenance the legacy discarded at acceptance) |
| `atm_mails` (models/atm_mailss.js) | `atm_mail_tickets` | status 0/1/2 → `pending/accepted/rejected`; + `actionAt` (G1) + `providerMessageId` (idempotency) |
| `atm_data_lists.bank[]/area[]` | `atm_ref_labels` (kind `bank`/`area`) | The five dead arrays (`zone`, `leaders`, `ops_emp`, `rep`, `maint`) not carried (G4) |
| `filters` per-user collection | URL parameters (client persistence) | Same visible behaviour, no server preference store; the area list without a bank, the bank-change cascade and the whole-board read are D8 |
| `users` / `user_status` | platform auth/RBAC | Single-session enforcement is a platform policy, not module behaviour (T4) |
| `employees` (dept "الصراف الالى") | `platform/directory` + `atm.maintenanceLeaderDepartmentIds` setting (`atm/leaders`) | The hardcoded department NAME became configuration, ticked on `/atm/settings`; while none is ticked, every active department named for ATM — the legacy rule (2026-11-01) |
| Legacy pages | `/atm/replenishments(±/done)`, `/atm/maintenance(±/done)`, `/atm/mail-tickets(±/log)`, `/atm/machines`, `/atm/data-edit` | `apps/web/src/modules/atm/routes.tsx` |
| Privileges (`atm-user`, `atm-user-review`, `atm-admin`, `Efficiency-admin`) | `atmReplenishment.*`, `atmMaintenance.*`, `atmMailTicket.view/decide/viewLog`, `atmMachine.view/manage/moveArea`, `atmRefLabel.create/edit`; Efficiency: `atmRegister.view/create/edit/delete/export/handover/viewSecrets/import`, `atmRegisterReport.view`; the bank catalog: `atmBank.create/edit` (organization scope only) | Roles carry the legacy bundles; the review role = view+complete on done surfaces (contad_app.js:1056 vs :2096); the mail log is admin-narrow (:2901). Since the Efficiency register, `/atm/data-edit` is split: Operations hold `atmRefLabel.*` + `atmMachine.moveArea`, the administrator keeps `manage` (§9) |

## 3. Decisions taken under the owner's delegation

- **D1 — ATM-owned bank/area lists**, not the operations bank catalog. `data_edit_atm` ADDS and
  REMOVES bank names (contad_app.js:2477-2524) — a write no module may perform on another
  module's collection — and the legacy itself kept `atm_data_lists` beside `data_lists` as a
  separate list with a separate administrator. Machines store the label string, as legacy did.
  **Amended 2026-10-28:** the register's banks became the company-wide catalog `atm_banks`
  (register spec DEC-35), and it is ATM-owned for the same reason: the operations bank catalog is
  another module's list, with another administrator. The per-branch lists stay. A `bank` label is
  now an Operations SPELLING of a catalog bank and names it (`bankCode`); an `area` label gains
  Arabic and English display names. Machines still store one label string.
- **D2 — `/data_edit_atm` in scope** (owner's follow-up message): delivered whole — bulk add with
  skip-and-name, delete with the `-D` rename, area reassignment, both label lists. Since the
  Efficiency register its authority is split between Operations and the administrator (§9);
  nothing was removed. **Amended 2026-10-28:** a machine added here is also recorded in the
  register, an archived code is brought back instead of refused, and a code living in another
  branch is refused (§9). **Amended 2026-11-01:** the bulk add and the bulk delete take any number
  of lines — consecutive requests of `ATM_MACHINES_BULK_MAX` (500, unchanged), each code once, the
  acting branch pinned — the top-bar switch waits while a run goes, and a branch changed under it
  anyway stops the run before its next request. A run that stops puts
  every line not confirmed back into its boxes; sending them again is safe (an added machine comes
  back «مسجلة من قبل», a deleted one as an unknown code), so the failed request's lines go back too,
  named as possibly done.
- **D3 — `/reports_atm` DELIVERED** (revised): originally deferred as outside the owner's page
  list, then built under the owner's standing delegation. It rides the existing view grants and
  declares no permission and no page (the operations B5-report precedent).
- **D7 — the report's day is a parameter.** The legacy screen could only ever show today
  (contad_app.js:2244-2249), which made "what did yesterday look like" unanswerable. A date on a
  read-only aggregate changes no behaviour and stores nothing; the default is still today.
  **Widened 2026-11-02 to a period** — «فى تقرير اليوم بقي عايز كمان تسمح بإنى أختار فترة من إلى ..
  بس الـ Default يكون اليوم»: `GET /atm/reports/daily?from=&to=` counts every operation opened
  from the first Cairo day's midnight to the midnight after the last (`reportPeriod`: one bound
  serves as both, none is today, a reversed pair is put in order; a bound wins over the older
  single `date`, which a link from before the period still carries). The answer names the period
  it counted (`from`, `to`; `date` is the first day, for a screen older than the period). The
  page takes the done pages' «من / إلى» fields and ladder (`doneRange`, `DoneRangeBar`); an empty
  period of more than one day says «لا توجد عمليات في هذه الفترة», a single day still «لا توجد
  عمليات في هذا اليوم». No cap on the period: the answer is one row per bank per kind whatever its
  length, and the counts are one aggregation per kind over the operations in the caller's scope —
  one branch, or every branch on «كل الشركة».
- **D4 — no `openedAt >= today` floor on the open lists** (until 2026-12-09: the floor is back, at
  the 06:00 work day — the last amendment below). The legacy floor (contad_app.js:263)
  made an open row with a past open date invisible on every screen forever — un-closable. Open is
  open; the client still renders non-today rows as the grey carried-over group with no timer,
  which is the visible legacy behaviour (atm_replenishment.ejs:1086). **Amended 2026-10-13 with
  OD-1:** the legacy grey group also had no close control and no checkbox. Harmless while a
  machine could simply be opened again; under OD-1 an open row of ANY day blocks its machine (a
  new open, a reopen, a mail accept), so the grey rows now carry the close button and the checkbox
  on both boards (bulk close, edit and delete span both groups; each table's "select all" stays in
  its own group). Without it the only ways out were deleting the record or moving its open time
  to today — losing or falsifying it. The server's close always accepted any open row.
  **Amended again 2026-10-27:** the boards no longer draw two groups at once — they show ONE day
  view (§10), today's by default; the earlier days left open are the «أيام سابقة لم تُغلق» view,
  and its rows keep the close control and the checkbox. With OD-1 narrowed to the day such a row no
  longer blocks today's open, and since OD-1b and OD-1c (2026-11-01, 2026-11-02) no open row blocks
  anything, but it is still open and still needs a place to be closed.
  **Amended 2026-12-09 (OD-2, §4a): the floor is back — at the start of the WORK day, not at
  midnight.** The owner withdrew the «أيام سابقة لم تُغلق» view: «مش عايز "أيام سابقة لم تُغلق"
  الماكينات اللى يعدى عليها اليوم ومتتقفلش .. متظهرش خلاص». The board read, the paged open list and the
  dropdowns (`GET /atm/{replenishments|maintenances}/board`, `GET /`, `GET /facets` — all three
  through `openBoardPredicate`, `shared/operation-log.repository.ts`) answer only the open rows
  opened since the current work day began: 06:00 Cairo, the end of the night shift
  (`atmCurrentWorkDayStart`, `packages/contracts/src/modules/atm-work-day.ts`), so a row opened at
  20:00 and still open at 02:00 is shown until 06:00. A row scheduled ahead is shown as before. What
  made the legacy floor wrong — an open row nobody could ever close — is answered this time by the
  rest of OD-2: the row is HIDDEN, not lost («إخفاء فقط»: it stays open in the log, and the daily
  report still counts it open on its day), and no path writes a row below the floor any more (an
  open, an edit of the open time and a reopen onto a passed work day are refused; a mail accepted on
  a later work day opens at the accept — D6). The board's cap (`ATM_OPEN_BOARD_MAX_ROWS`) and its
  `totalItems`, and the paged list's count, count only what is shown. The read is served by
  day-keyed partial indexes, `ix_open_board_day` { openedAt } and `ix_branch_open_board_day`
  { branchId, openedAt }, which replace the board-order `ix_open_board` / `ix_branch_open_board`
  (dropped at boot by `atm-indexes.ts`; why in `shared/open-board-index.ts`), so the hidden rows
  piling up are never fetched. Unchanged by decision: the daily report, the mail `duplication`
  warning and the leader cascade still count a hidden open row; the branch move's twin check no
  longer does (§6b).
- **D5 — mail `duplication` computed at read, not written back during GET.** The legacy GET
  recomputed AND wrote it per render (contad_app.js:2674-2698); the screen shows the same live
  answer either way. The ingest-time value stays on the row for parity. (What it MEANS changed
  with OD-1, §4a: an open maintenance on the ticket's day, in any branch. Under OD-1 it was the
  condition accept refused; since OD-1c, 2026-11-02, it is the legacy's warning again — a flagged
  mail is accepted and opens another maintenance.)
- **D6 — accepted mail opens maintenance at the ticket's stored `receivedAt`.** The legacy took
  it from the rendered cell text re-parsed client-side (mail_maintenance.ejs:903) — the same
  intent, minus a timezone round-trip through `document.write`. **Amended 2026-12-09 (OD-2):** on
  the work day the ticket was received (06:00 → 06:00 Cairo) only. A ticket accepted on a later work
  day opens its maintenance at the accept's own instant (`mailAcceptOpenTime`,
  `shared/past-work-day.ts`): opened at a passed work day's time it would be born hidden, below the
  board's floor (D4). The ticket keeps its `receivedAt`; the `duplication` warning still asks about
  the ticket's own day (unchanged by decision).
- **D8 — the bank and area filters work on their own and over the whole board** (2026-10-13,
  «الفلتر بتاع البنك والمنطقة اتأكد إنه شغال فيهم»). Both open boards, one rule set
  (`operation-log.repository.ts` `facets`/`listOpen`, `apps/web/src/modules/atm/lib/board-filters.ts`,
  `lib/whole-board.ts`):
  - **An area can be chosen with no bank — restoring the legacy header filter.** The legacy page
    had TWO filters. The saved one (contad_app.js:255-266) offered areas only for the chosen banks
    and, with none chosen, `$in: []` — nothing; the port copied that faithfully. But the same page
    carried a table-header filter row whose Area select listed every area on the board, whatever
    the bank (atm_replenishment.ejs:997-1005, :1158-1181; atm_maintenance.ejs:1285, :1499-1522).
    The port has no header row, so filtering by area alone had become impossible. The facets now
    answer: no bank chosen → the areas of every open row in scope; banks chosen → those banks'
    areas (the saved filter's cascade, unchanged).
  - **A bank change drops the areas it orphaned.** Pick NBE and one of its areas, switch to CIB,
    and the stale area stayed in the URL — the board asked «CIB in that area» and came up empty
    with nothing on screen saying why. The screen now prunes the chosen areas against the NEW
    banks' area list, once that list has loaded (never against a list still loading, being
    re-read, or failed). Pressing Back before that list arrives leaves the change: nothing is
    pruned and the board reads the restored selection at once (it used to wait on its loading
    rows for good). While a bank tick's answer loads, the bank list stays on offer — it is the same
    whatever the banks chosen — and the area list says it is loading rather than offering the
    previous banks' areas or «no results». Nothing else prunes: a remembered or linked bank/area that no open row
    carries right now stays chosen — it is still the desk's question, and the next row opened
    there belongs on its board — and stays visible: its dropdown lists it, ticked, to untick, and
    an empty board says «لا توجد عمليات مفتوحة تطابق البنك أو المنطقة المختارة» instead of the
    unfiltered empty message (the `MultiSelect`/vehicle-code precedent for a value its list has
    moved past).
  - **The board is read whole.** It asked for one page of `MAX_PAGE_SIZE` (100) and had no pager,
    so past the hundredth open operation (by area) rows were invisible — not closable — and every
    filter searched only those hundred. The screen now walks every page into one cache entry (the
    fleet `whole-catalog` precedent), each row kept once if it slid across a page boundary between
    reads. A write landing between two page reads can also slide a row back onto a page already
    read — missed, while the closed row stays — and on a first load its realtime signal is absorbed
    by the read in flight, so the walk checks itself: every page must report the first page's
    total and the rows read must add up to it, else it is read again (at most three walks, the last
    one shown); selection, bulk actions, close, the today/carried-over split and the realtime refresh
    all run over the whole set. `MAX_PAGE_SIZE` is unchanged. Since «select all» can now check
    more rows than one bulk request carries (`ATM_BULK_MAX_IDS`, 200 — unchanged), close, edit and
    delete send a larger selection in consecutive requests of that size, joined as one answer; a
    refused batch fails the action and nothing after it is sent. **The open forms likewise
    (2026-11-01):** a paste longer than one open request carries (`ATM_OPEN_MAX_ROWS`, 200 —
    unchanged; the owner pasted 700) goes in consecutive requests of that size, in order, with the
    form's one date or open time on each, joined as one answer (`openInBatches`); the boxes are
    held while it runs. A request the API refuses (a 4xx, decided before any row is written) wrote
    nothing: the first one fails the open as before, a later one stops the run and its lines go
    back into the boxes with the rest. A request with no answer (a dropped connection, a 5xx — the
    server writes row by row) may have opened some of its lines, and a replenishment or a
    maintenance opens again on every send (OD-1b, OD-1c), so its lines are NOT put back: the form
    names them apart (`OpenStopNotice`),
    to be checked in the table, keeps them through later presses (a later stop adds to them), and
    puts them back or hides them only when asked. What earlier requests opened stands either way.
    Each request resolves the acting branch from the top bar, and a top-bar switch reloads the page,
    so while a run goes the switch waits and says so, and closing or reloading asks first
    (`useRunUnloadGuard`, `holdBranchSwitch`). A branch changed under the run anyway (a stored branch
    retired meanwhile) is caught by the run's pin (`branchPin`): it stops before its next request,
    its lines back as unsent, without «اضغط … مرة أخرى» (2026-11-01).
  - **A name is matched as the board shows it.** Bank and area are free text, so the filter
    lists travel escaped: one comma-separated value as before, `\,` a comma inside a name, `\\` a
    backslash (`joinAtmNameList`/`splitAtmNameList`, `atmNameListQuery`) — «Raml, Station» used to
    be cut in two and match nothing, while every link and remembered filter written before reads
    exactly as it did. And a name stands for every stored spelling that differs only by
    surrounding spaces («NBE» and «NBE »): the dropdown offered both as «NBE», and picking the
    spaced one matched the OTHER spelling's rows because the query parser trims. Case is not
    folded — two spellings that differ by case remain two options, each matching its own rows.
  - **Verified unchanged:** the dropdowns and the list read the same open, live rows under the same
    `*.view` scope selector, the command bar's branch narrowing included; Arabic names travel
    percent-encoded and match; a write's invalidation and its realtime signal refresh the board
    and its dropdowns together (both under the kind's feature key). Suite:
    `tests/integration/atm-board-filters.spec.ts`.
- **D9 — the machine directory (`/atm/machines`) filters every column, server-side, and counts
  it** (2026-10-14, «عايز فلتر كامل بكل حاجة فى الجدول زى فلتر الحركة كدا فى السيارات … وكمان عدد
  الماكينات والبنوك والمناطق يظهر فوق بجانب جملة كل الماكينات (ويتغير بناء على الفلتر)»).
  `machines/machine-filter.ts`, `GET /atm/machines/summary`,
  `apps/web/src/modules/atm/pages/MachinesPage.tsx`, `lib/machine-directory.ts`:
  - **One filter per column, the vehicles registry's bar.** Bank and Area: names, several at once
    (ORed), escaped like the boards' (`atmNameListQuery`), each standing for every stored spelling
    that differs only by surrounding spaces (`storedSpellingsOf`, resolved over the machines in
    scope). ID: `codes` — exact, normalized by `normalizeAtmMachineCode`, up to 200, pasted with any
    separator — and `code`, a substring, which is what the picker searches (50 at a time, among the
    machines the other filters leave; the directory is too large to load whole into a dropdown the
    way the vehicle-code filter loads two hundred cars). ATM Name: `name`, a substring. Every
    substring is case-insensitive and taken literally (regex-escaped). Columns are ANDed. The
    existing `isActive`, `search`, `bankName`, `area` parameters read exactly as before; the page
    sends `isActive=true` as /all_atm did. The page's free-text search box is gone — the four
    column filters ask what it asked, column by column.
  - **The summary counts the whole filtered set, never the page.** Machines, distinct banks and
    distinct areas (names trimmed, blanks not counted) under the same `atmMachine.view` scope as
    the list, the command bar's branch narrowing included; no branch parameter exists for a screen
    to send. Its dropdown sources are FACETED: each list offers the names of the machines matching
    every OTHER filter, its own choice left out — so a second bank can always be ticked, while an
    area narrows the banks to those it has. A chosen name nothing matches is not offered by the
    server; the screen still lists it, ticked, to untick (the boards' rule).
  - **Paged on the server, exported whole.** The page read one page of `MAX_PAGE_SIZE` with no pager,
    so past the hundredth machine (by code) nothing was listed, searched or exported. It now pages
    (the shared `Pagination`, 10/25/50/100, 25 by default) and sorts by any column; the CSV export
    walks every page of the filter (`fetchWholeBoard`) and keeps its four columns. No index was
    added: the scope's `branchId` prefix is already indexed and the directory is a few thousand rows.
  - Suite: `tests/integration/atm-machines-filter.spec.ts`.
- **T7 — open forms validate codes against ACTIVE machines.** Legacy replenishment validated
  against every machine ever stored, deleted included (`Event6.find({})`, contad_app.js:657),
  while its own mail reader validated against active ones (Automation/src/index.js:149-153). The
  active set wins the disagreement.

## 4. Deliberate deviations (each one a conflict the design surfaced)

| # | Legacy | Port | Why |
| --- | --- | --- | --- |
| T-auth | Every POST unauthenticated (contad_app.js:632, 1024, 1887, 2189, 2404, 2742) | Every mutation behind a permission | RBAC is non-negotiable platform architecture |
| T2 | Acting user read from a hidden form input (`user_name`, atm_replenishment.ejs:559) | `createdBy`/snapshots from the authenticated identity | Same visible columns, minus the spoofability |
| T1 | Replenishment `open_time` stored as Cairo-local labelled UTC (:644-650) while `close_time` is true UTC (:782) — bridged by a +3h display kludge (atm_replenishment_done.ejs:471-478) | Honest UTC instants; durations are the plain difference | The kludge dies; **migration must normalize** (§7) |
| T5 | Unknown codes accumulated in a module-global shared across users, cleared every 500ms (contad_app.js:202, 618-623) | Returned in the open response per request | The global raced between users by construction |
| T6 | Maintenance multi-edit "wrote" `schedule_time` — a field its schema never declared, silently dropped (:2042-2044 vs models/atm_maint_log.js) | Not carried | A write that never landed is not behaviour |
| UI | Reopen was the done icon's double-click (atm_replenishment_done.ejs:462) | A visible action with a confirm | Same capability, same data effect (`closedAt` cleared, closer kept) |
| UI | /all_atm exported via a CDN-loaded xlsx build (all_atm.ejs:986) | CSV with UTF-8 BOM, same four columns | No CDN dependency; Excel opens it identically |

**Preserved quirks worth naming** (because a reviewer will ask): ~~a code pasted twice opens two
operations (no duplicate guard on open — the paste is the operator's statement)~~ — **withdrawn
2026-10-13 by the owner's decision OD-1 below, restored for replenishments 2026-11-01 (OD-1b)
and for maintenance 2026-11-02 (OD-1c)**: a code pasted twice opens two operations again, of
either kind; the
replenishment leader cascade fires only when open-time is NOT moved in the same submit
(contad_app.js:854-859) while maintenance's cascades unconditionally (:2019-2032); the cascade's
night window is anchored to the open time's own calendar day even before 06:00 (:815-817) —
so a row opened between 00:00 and 06:00 falls OUTSIDE its own window and the leader cascade
correctly touches nothing, not even that row (`contad_app.js:858-861` takes the shift_two
window whenever the hour is < 6); a
reopen clears `closedAt` and keeps the closer's name, exactly as `end=0` did (:1032); rejection
does not stop future mails for the same machine; force-date ≠ today opens at 06:00 Cairo (:726).

## 4a. Owner decisions overriding the legacy

| # | Date | The owner's words | Legacy | Port |
| --- | --- | --- | --- | --- |
| OD-1 | 2026-10-13 | «في ملحوظه مهمه جداً .. إن مينفعش أضيف ماكينة مرتين سواء فى عملية التغذية أو الصيانة» | No duplicate guard anywhere: the replenishment open (contad_app.js:637-768) and the maintenance open (:1896-1957) inserted one row per submitted line, so a pasted-twice code, a second paste later in the day, or a mail accepted for a machine already in maintenance each opened a second live row | **A machine has at most ONE open replenishment and at most ONE open maintenance** (open = `closedAt: null`, not deleted). The two kinds are independent; after a close the machine may open again. Enforced on every path that creates or re-opens an open row, with a partial unique index per collection behind it |
| OD-1a | 2026-10-27 | «خلى الرفض دا "لم تُفتح لأن للماكينة تغذية مفتوحة بالفعل أو لأن الكود مُدخل مرتين" يحصل فقط إذا كانت الماكينات مفتوحه في نفس اليوم ولم تُغلق ! مش يرفضها لو مفتوحه أمبارح ومتقفلتش» | — (OD-1 itself overrode the legacy) | **OD-1 is per Cairo day.** A machine has at most one open replenishment and at most one open maintenance ON ONE DAY — the Cairo calendar day of the open time, the day the boards show it on. One left open on an earlier day does not block a new open, a reopen or a mail accept; a second one on the same day still does. Moving an open operation's time onto a day its machine is already open on is refused too (new: the edits) |
| OD-1b | 2026-11-01 | «عايزك تسمح فى التغذيات بإنى افتح تغذيه أكتر من واحده لنفس الماكينة عادى .. لأنه بيمنع دلوقتى» | One row per submitted line, no guard (contad_app.js:637-768) | **OD-1 no longer holds replenishments — the legacy again.** A machine may have several open replenishments on any day: every line of a known code opens (a repeat in the batch, or a machine already open, in any branch, included), a reopen is never refused for it, and an edit moves the open time onto any day. `alreadyOpenCodes` stays in the open's answer, always empty. Maintenance keeps OD-1 and OD-1a as they are, and an open replenishment never blocks a maintenance. The replenishment log's unique index is dropped at boot |
| OD-1c | 2026-11-02 | «في الصيانة عايزك تسمح إنه يضيف أكتر من صيانة عادي» | One row per submitted line, no guard (contad_app.js:1896-1957); a mail accepted for a machine already in maintenance opened a second live row (:2806-2823) | **OD-1 no longer holds maintenance either — the legacy again; nothing of the rule is enforced.** A machine may have several open maintenances on any day: every line of a known code opens (a repeat in the batch, or a machine already in maintenance, in any branch, included), a reopen is never refused for it, an edit moves the open time onto any day, and the mail accept opens another maintenance for a ticket painted «مكررة» — `duplication` stays, a warning only (D5). `alreadyOpenCodes` and `meta.refused` stay in the answers, always empty; no path answers `ATM_OPERATION_ALREADY_OPEN`. The maintenance log's per-day unique index is dropped at boot; a new one, `ux_maintenance_per_mail_ticket` (one live maintenance per mail ticket), keeps two concurrent accepts of the same mail from opening two |
| OD-2 | 2026-12-09 | «فى التغذيات والصيانة بتوع ATM /atm/replenishments /atm/maintenance مش عايز "أيام سابقة لم تُغلق" الماكينات اللى يعدى عليها اليوم ومتتقفلش .. متظهرش خلاص». Asked three questions, he answered: (1) what happens to such a row — «إخفاء فقط»; (2) when a board's day ends — at 06:00 Cairo, the end of the night shift (16:00 → 06:00), not at midnight; (3) work done today onto a past day — «تظهر النهارده» | The floor `open_time >= today 00:00` (contad_app.js:263): a row of an earlier calendar day vanished from every board, never to be closed — and a back-dated open, a reopen or a mail accepted the next day could still write one there | **An open operation whose work day has passed is hidden, not closed.** The work day runs 06:00 → 06:00 Cairo (`atm-work-day.ts` in the contracts). The boards, the paged lists and the dropdowns show the current work day and later (D4 as amended); the row stays open in the log, the daily report counts it open on its day, and the mail `duplication` warning and the leader cascade still see it; the branch move's twin check ignores it (§6b). Nothing is written below the floor: an open whose open time falls on a passed work day (a replenishment's force date — the current work day opens now, any other date at 06:00 of its date, so from 00:00 to 06:00 yesterday's date opens now and today's at 06:00 this morning (`resolveReplenishmentOpenTime`) — a maintenance's datetime, every line of a batch), an edit moving an OPEN row's open time onto one (single or bulk), and a reopen of a row of one are refused 422 `BUSINESS_RULE_VIOLATION` with `ATM_PAST_WORK_DAY_MESSAGES` (contracts) — `open`, `move`, `reopen`: «لا يمكن إرجاع عملية من يوم سابق.». An edit that leaves the open time as it was is no move — to the minute, what the edit dialog's box holds (`refusePastWorkDayMove`) — so a row hidden since 06:00 still takes its other edits; the single-row edit dialogs send the open time only when the reader changed it (`changedOpenTime`), so an untouched box is never read as a move (it kept a replenishment's new leader under «الوردية» from being written). A mail accepted on a later work day than it was received opens at the accept (D6 as amended). The screens check the same before they send (`apps/web/src/modules/atm/lib/open-time-input.ts`: the boxes' `min`, the field's error in the server's sentence; the done pages draw the reopen off). The legacy importer is exempt |

**OD-1 in detail — HISTORICAL since OD-1c (2026-11-02).** Nothing below is enforced any more:
replenishments left the rule with OD-1b (2026-11-01), maintenance with OD-1c, and the boot drops
both per-day indexes (`ux_open_replenishment_per_code_day`, `ux_open_maintenance_per_code_day`,
`RETIRED_OPEN_OPERATION_INDEX_NAMES` in `apps/api/src/modules/atm/shared/open-operation.ts`). It is
kept as the record of what the rule did, and of why `openDay`, `alreadyOpenCodes`, `meta.refused`
and `ATM_OPERATION_ALREADY_OPEN` exist; what outlived it follows the list. While it held, since
OD-1a every "open" below meant "open on that day": the day is `openDayOf(openedAt)` (Cairo); the
service checks asked by the open time's own day range, so a row stored before the day was
(`openDay: null`) blocked its day all the same.

- **Identity is the machine code, company-wide.** The normalized `machineCode` — the identity the
  mail matcher already uses (§6) — so an operation open in ANOTHER branch blocks too, including a
  code whose master moved branch. Every refusal names only the code the caller typed: never the
  other branch, never the blocking row.
- **The batch opens** (`POST /atm/maintenances/open`; `POST /atm/replenishments/open` until OD-1b)
  keep their partial semantics: a code that already has an open operation of that kind, or that repeats
  earlier in the same batch, is not opened and is returned in the NEW response field
  `alreadyOpenCodes` (one entry per refused line, beside `unknownCodes`); the other lines open.
- **The reopens** (`POST /atm/maintenances/:id/reopen`; the replenishment reopen until OD-1b) answer
  **409 `ATM_OPERATION_ALREADY_OPEN`** when the machine already has ANOTHER open operation of that
  kind on the reopened row's own day; a reopen writes the row's `openDay`.
- **The edits that move the open time** (OD-1a — `PATCH /atm/maintenances/:id`; the replenishment
  edits until OD-1b) answer the same 409 when an OPEN row would land on a day its machine is already
  open on. The replenishment bulk edit's check for two checked rows of one machine
  (`codesBlockedByMove`) went with OD-1b; the maintenance bulk edit never moves the open time.
- **The mail accept** (`POST /atm/mail-tickets/accept` → `maintenance.service.openFromMail`) does not
  accept a ticket whose machine already has an open maintenance — including one accepted earlier in
  the same selection. The ticket stays pending; `data` is still the array of accepted tickets
  (unchanged for existing clients), and the refused ones ride in
  `meta.refused: [{ ticketId, machineCode, reason: 'maintenanceAlreadyOpen' }]`. A ticket that a
  CONCURRENT accept of the same ticket just accepted is skipped like any decided ticket, never
  reported as refused (the maintenance blocking it is its own). The accept confirm already counts
  the selected mails painted «Duplicate» and says they will stay pending.
- **The mail `duplication` flag changed meaning** (D5 is otherwise unchanged): it was "an open
  maintenance opened TODAY in this branch" (contad_app.js:2674); it is now "this machine has an
  open maintenance ON THE TICKET'S DAY" — the day it was received, which is the day accept opens it
  on (D6) — in any branch, on the pending screen AND as the ingest-time value the log stores. What
  the screen paints is exactly what accept refuses.
- **Concurrency.** `ux_open_maintenance_per_code_day` (since OD-1a; its replenishment twin
  `ux_open_replenishment_per_code_day` was dropped at boot with OD-1b): unique on `{ machineCode, openDay }` where `closedAt: null`, `isDeleted: false`, the code
  is a non-empty string and `openDay` is a stored day — every write that sets the open time writes
  it. The first form's `ux_open_*_per_code` (unique on the code alone) is DROPPED at boot by name
  (`RETIRED_OPEN_OPERATION_INDEX_NAMES`, `atm-indexes.ts`): kept, it would refuse a machine left open
  yesterday. A row stored before `openDay` existed is outside the index and held by the service
  check alone, which reads its open time; nothing is backfilled. Under the first form, the index ran
  where `closedAt: null`, `isDeleted: false` and the code is a non-empty string
  (an empty code — only a raw legacy import could write one — identifies no machine, and the
  service check ignores it exactly as the index does). A race past the service check lands on the index and is mapped to the same refusal — a reported
  line, a refused ticket or a 409 — never a 500 and never a half-written line. Both are built at
  boot by `atm-indexes.ts` (the two operation models joined its list, so their older non-unique
  indexes are now built in production too). Production may already hold two open rows for one
  code: the index is then reported — collection, index and counts only, no row data — and skipped,
  and the service check keeps refusing every new duplicate. Close or delete the stale row, then
  redeploy. The maintenance index also serves the `duplication` question, so the legacy-shaped
  `ix_branch_machine_open` (branch + code + "today") is no longer declared.
- **A carried-over row is closable where it is shown** (D4, amended): the grey group of rows
  opened on an earlier day — an overnight operation, a mail received yesterday and accepted today
  (D6), a back-dated open, a reopened older row, an imported stale row — blocks its machine like
  any open row, so both boards give it the close button and the checkbox. (Since OD-2, 2026-12-09,
  there is no such group: a row of a passed work day is hidden, still open. Of these paths, an
  overnight operation stays on the board until 06:00, a mail accepted on a later work day opens at
  the accept, a back-dated open and a reopen of an older row are refused, and an imported stale row
  is hidden.)
- **Paths that cannot open a row and need no guard:** close, the leader cascade, soft delete — the
  mail restore's removal of the maintenance a ticket opened included (§6d); the edits when they
  leave the open time's day alone (since OD-1a an edit that moves it is guarded, above); no path
  brings a deleted operation back — a restored ticket accepted again opens a new one, through the
  guarded accept.
- **The legacy importer is exempt** (§7): it writes history as it was. A second open maintenance it
  carries is refused by the index and REPORTED (`openDuplicate`, `openDuplicateIds`), never a crashed
  run; where the index is absent the report says so (`openIndexMissing`) and the duplicate lands
  (§7). Since OD-1b every replenishment row lands, and its line reports no open duplicate.

**What outlived the rule (OD-1c).**

- **Every open stores its Cairo day** (`openDay`), as it did for the index; nothing reads it
  today.
- **The mail `duplication` flag** asks the rule's old question — an open maintenance of the
  ticket's machine on the ticket's day, in any branch (`openMachineCodes`, on `ix_open_code_opened`)
  — on the pending screen and at ingest. It is a warning only: the yellow row, the «مكررة» badge
  and the accept confirm's second sentence say that accepting such a mail opens another
  maintenance, and accept does.
- **One live maintenance per mail ticket.** The per-day index used to be what kept two concurrent
  accepts of the SAME ticket (a double click, two people on one screen) from opening two
  maintenances. `ux_maintenance_per_mail_ticket` holds it now: unique on `mailTicketId` over rows
  opened from a ticket (`mailTicketId` an ObjectId) that are not deleted, closed ones included. A
  closed maintenance keeps its ticket accepted (the restore refuses it, §6d); a soft-deleted one
  does not, so a restored ticket is accepted again. Manual and imported rows carry no ticket and
  are outside it. Built at boot by `atm-indexes.ts`, reported (collection, index, counts) and
  skipped over stored duplicates like every unique index there. The accept and the restore read a
  ticket's maintenances — deleted ones too, which this index leaves out — on a second one,
  `ix_maintenance_from_ticket` (`{ mailTicketId, branchId }` over every row opened from a ticket,
  not unique); the read restates its `$type` predicate, which the planner does not infer from an
  equality (2026-11-25: without it the read walked the branch's whole log, ~39,000 keys a ticket).
- **Accept writes a ticket's two halves in one transaction.** The maintenance and the ticket's flip
  to accepted commit together (`unitOfWork`, as the restore does). A concurrent decision of the
  same ticket — the loser of a double click, or an accept racing a reject — rolls back whole: its
  insert collides with the winner's maintenance (the index), or its flip is stale, and accept
  skips the ticket like any decided one — never a refusal, never a 409, never a maintenance left
  behind on the board. Before this, an accept whose flip failed kept its maintenance, and the
  index then refused every later accept of the ticket; such a leftover is now ADOPTED: a pending
  ticket that a live maintenance already carries is accepted onto it, no second one opened
  (audited `adopted: true`).
- **A carried-over row is still closable where it is shown** (D4). Since OD-2 (2026-12-09) a row of
  a passed work day is not shown at all — hidden, still open (§4a).
- **The legacy importer writes every row** (§7).

## 5. GAPs (no clear legacy implementation — recorded, not guessed)

- **G1**: no timestamp for accept/reject — the log showed WHO but never WHEN. `actionAt` added;
  the owner's log requirement ("متى حدث ذلك") demands it.
- **G2**: `atm_mails.found` written at ingest, read by nothing. Carried as `foundInMaster`,
  still rendered nowhere.
- **G3**: `status` on both logs written 0 and never changed by any code path — the field
  never carried a state. Not carried: open IS `closedAt: null`, the fleet maintenance-visit
  precedent.
- **G4**: the five unused `atm_data_lists` arrays — dropped.
- **G5**: mails matching no machine were dropped on the floor (Automation/src/index.js:199-201).
  The ingestion contract returns `unmatched` and the transport must LEAVE THE MESSAGE UNREAD —
  the owner's explicit rule.

## 6. The central mail reader (ATM-6 — delivered)

The legacy ran ONE reader PER BRANCH — a separate Node service per deployment, each polling its own
mailbox against its own database (`Automation/src/index.js`). The target is ONE central reader, and
the port inverts branch resolution to get there: **the machine decides the branch.** A mail names a
machine code; the code resolves to exactly one active machine across all branches; the ticket is
filed under that machine's `branchId`. That is the whole of "يصنف الرسائل حسب Branch", expressed as
data the master already holds — there is no per-branch mailbox, rule or routing table to keep.

**Shape.** Three files, one direction:

| Piece | What it is |
| --- | --- |
| `mail-tickets/mail-source.ts` | The mailbox seam — `listUnread` / `markHandled`, a NULL default, opt-in registration. The National-ID OCR seam's exact shape. |
| `mail-tickets/graph-mail.source.ts` | Microsoft Graph, the legacy transport ported. Opt-in on four `ATM_MAIL_GRAPH_*` settings; the client secret takes plaintext OR a platform `SecretRef`. |
| `mail-tickets/mail-poll.service.ts` | The loop, run by the `atm.mailPoll` scheduled task every minute — the legacy's own 60s cadence. |

**Why the module owns the reader rather than n8n calling in.** Everything that makes ingestion a
business decision — parsing the two bank formats, matching the machine, deriving the branch, the
found/duplication flags — is ATM domain logic and already lives in `mail-ingestion.service.ts`.
What was missing was a transport. Putting the transport behind an interface in the module uses only
sanctioned platform seams (scheduler, secret store, settings) and needs nothing that does not exist;
routing it through n8n instead would need the automation module's inbound callback surface (A-6b,
not delivered) and would put either the parsing or a token surface somewhere it does not belong.
**The choice is reversible**: when A-6b lands, an HTTP route can call the SAME
`atmMailIngestionService.ingest(...)` seam and `mail-source.ts` simply stops being registered —
nothing above the seam moves. (ADR-018 positions `automationService` as ECMS → runtime dispatch;
this is the other direction, which that seam does not model.)

**The outcome decides what happens to the message** — the owner's rule, "الرسائل التي لا يتم
قراءتها يجب أن تظل Unread حتى يمكن رؤيتها عند فتح الـmail":

| Outcome | The message |
| --- | --- |
| `created` | marked read, tagged with **that branch's** colour category |
| `duplicateMessage` | marked read, not re-tagged (a retry after a half-failure) |
| `unmatched` | **left unread**, reason logged — a human opening the mailbox still sees it |
| ingestion threw | left unread — nothing took responsibility for it, so the next poll retries |

A machine code active in two branches is `unmatched` too: the legacy could not be ambiguous (one
master per branch), so there is no legacy answer to copy, and refusing to guess is the only move
that cannot misfile a ticket.

**Branch colours** are the `atm.mail.branchCategories` setting (branchId → category name) — the
legacy's single hard-coded "Green Category" (`index.js:224`) made per branch, because one reader now
serves them all. Unset means nothing is tagged; the message is still marked read, since the ticket
is the record and the tag a convenience.

**Two legacy holes closed, both recorded rather than assumed:**

- **The watermark is gone.** The legacy filtered on `isRead eq false AND receivedDateTime ge
  lastCheckedTime`, with `lastCheckedTime` held in memory and reset to "now" at every process start
  (`index.js:29, 209`). Every unread mail older than the last restart became invisible forever —
  including the ones it had just decided to leave unread. Unread IS the backlog now, and the
  `providerMessageId` idempotency key makes re-reading a message harmless.
- **`receivedAt` is the true receipt time.** The legacy captured `receivedDateTime` and then
  overwrote it with "now" (`index.js:134` vs `:137`), which is why its log page timestamps were
  ingest times. This is the one legacy bug the transport deliberately does not reproduce.

### 6a. The mailbox on a screen, branch by branch (2026-10-28)

The owner: «عايز نبدأ فى موضوع الـ Automation بتاع الميلات اللى بيجي من بنك مصر لماكينات الصيانة —
هنبدأ بفرع المهندسين حالياً وبعدين هنبقى نزود فرع فرع». His answers in the same conversation: ONE
shared mailbox for every branch (the machine still decides the branch); branches switched on one at
a time, mail for a branch not on yet staying UNREAD in the mailbox; and the mailbox credentials
typed on a screen, the secret stored encrypted — never in code.

**`/atm/settings` «إعدادات الصراف الآلي»**, behind one new key, `atmSettings.manage`, which both
services require at ORGANIZATION scope (the `atmBank.*` rule): one mailbox serves every branch, and
which branch works as which (below) is one fact about the company. The boot seed gives it to
super-admin; any other holder is an administrator's grant.

**The mailbox document** (`atm_mailbox_config`, one row, `mail-tickets/mailbox-config.model.ts`):
tenant, client id, the client secret as a SEALED platform `SecretRef` bound to the row
(`atm_mailbox_config:<id>:clientSecret`), the mailbox address, «تفعيل القراءة», the switched-on
branches with their Outlook category, and the last run. `GET/PUT /atm/mailbox` read and save it —
the secret only ever travels toward the server: an omitted one keeps the stored ref, the answer says
`hasSecret`, the audit (`atm.mailboxConfig`) says that it changed and never what it is. Switching
reading on with no secret anywhere is a 400. `POST /atm/mailbox/test` acquires a token and lists one
unread message with the stored settings; `POST /atm/mailbox/poll` («قراءة الآن») runs the reader
once and answers its report — refused while reading is off.

**Which mailbox a run reads** (`mail-tickets/mailbox-source.ts`, asked per run, so a save takes
effect on the next minute):

| State | The reader |
| --- | --- |
| no document | the `ATM_MAIL_GRAPH_*` environment exactly as before: every branch, `atm.mail.branchCategories` |
| a disabled document | reads nothing — the environment included |
| an enabled document | the mailbox it names, newest first (below); a mail is filed only when its machine's branch is switched on, otherwise it is `unmatched` · "branch not enabled for mail" and LEFT UNREAD, and is filed once its branch is switched on |

The machine still decides the branch; the document only says whether that branch takes mail yet.
A filed mail is tagged with its row's category, else the old setting's, else nothing. The source is
built once per document version, so Graph's token outlives a run. Every run on the document is
written to its `lastPoll` (start time, counts, the run's error, the first five unmatched reasons) —
best effort, and outside the versioned write, so a poll a minute never makes the screen's next save
stale; a run never creates the document. A run that fails as a whole is its `error`, and still a
failed `atm.mailPoll` run. The nightly `atm.rotateRegisterCombinationKeys` also re-wraps the mailbox
secret onto the active key, so a key rotation does not strand it
([platform-crypto](../02-architecture/platform-crypto.md)).

**The document is read NEWEST first, with a sweep below** (`mail-poll.service.ts`
`readNewestFirst`, Graph's `listUnreadPage`). The shared mailbox fills with mail left unread on
purpose — every branch not switched on yet — and the environment's batch, the 50 OLDEST unread,
would stop reaching anything new once fifty of those sat ahead of it. So each run takes the newest
page of 50 first: a new mail is filed on the next run however large the pile grows. When that page
is full, the run also takes ONE older page, the next step of a sweep that walks the rest of the
unread mail a page per run and starts over at its end (and after every save) — so a backlog deeper
than a page, a branch switched on after weeks or a machine added to the master later, is still
filed, and no run lists more than two pages. Graph is asked in the shape it accepts for a sorted
filter (`receivedDateTime ge 1900-01-01 and isRead eq false`, `$orderby=receivedDateTime desc`),
and «اختبار الاتصال» lists with that same query. The environment mode keeps its own listing and
batch, unchanged.

**One reading at a time, a short one, found by date (2026-11-13).** «الـ Automation بتاع الميل
واقف بقاله شوية كتير». The worker's logs showed every minute's reading timing out after 20 seconds
(«This operation was aborted») from 2026-11-13 02:00 UTC, about five failures a minute. Microsoft
Graph serves at most four concurrent requests per mailbox for one application and queues the rest.
The scheduled task inherited the job queue's defaults: five attempts with backoff, run by a worker
that takes five jobs at once. So a reading that timed out was retried four more times, 2 to 16
seconds apart between 20-second timeouts — some two minutes of retries — while the next minutes'
readings started, the readers queued behind each other in the mailbox, and every timeout bred more
retries. The pile of mail left unread on purpose had grown to over a hundred
newest messages a run, each listing carrying the bodies, and the sweep's `$skip` grew with it, so
each request was heavier than on the first days. Four changes:

- **A lease** (`MAIL_POLL_LEASE_KEY`, Redis `SET NX EX`, released by compare-and-delete) around
  every reading, the worker's minute and the server's «قراءة الآن» alike. A reading that finds it
  taken returns null: the scheduled task does nothing that minute, and «قراءة الآن» answers 409
  `ATM_MAIL_POLL_BUSY` («تجري الآن قراءة للبريد — ستظهر نتيجتها في «آخر قراءة» بعد لحظات.»).
  Nothing is recorded for a reading that stepped aside.
- **No retry inside the minute**: a scheduled task may declare `retry: false`, and the mailbox poll
  does. Its failure is recorded (`lastResult: failed`) and logged, not rethrown, so the job queue
  does not retry it: the next minute is the retry.
- **A time budget** (`RUN_BUDGET_MS`, 40 s): a reading stops taking on new mail when it is spent,
  and the sweep stays where it stood. It bounds when a reading stops starting work, not when it
  ends: a request already started runs to its timeout (a token fetched first, to its own), so a
  slow reading can last about 80 s, past the next tick. The lease keeps them apart: that tick steps
  aside. The lease's TTL (2 min) stays above that worst case.
- **The sweep pages by date**: `listUnreadPage(limit, before)` asks for the unread mail received
  before the last page's oldest (`receivedDateTime lt …`, `AtmMailPage.oldest`) instead of a `$skip`
  that made the mailbox count its way down the pile. The bound is checked to be a receipt time
  before it is written into the query. A page's edge is a receipt time to the second: the rest of a
  same-second group cut by an edge is passed over by that sweep, and reached by a later one once
  the unread list moves the edges (new mail, a mail filed or read). Past fifty unread mails in one
  second the rest are never swept, an accepted limit for a mailbox that has never received that
  many at once.
- **Days, not every date** (after #699 was deployed). With one reading a minute again, the network
  flow showed the request sent and NOTHING back for 20 s: the mailbox was evaluating «unread,
  newest first, every date» (`receivedDateTime ge 1900-01-01`) over all it ever received. Every
  page is now a range of receipt times (`AtmMailWindow { since, before }`): the newest page is the
  last two days (`NEWEST_WINDOW_MS`); the sweep lists three days (`SWEEP_WINDOW_MS`) below where it
  stands — below a full page's oldest, else below the window it just listed — back to thirty days
  (`SWEEP_HORIZON_MS`), then starts over. «اختبار الاتصال» lists the newest two days. Unread mail
  older than thirty days is not filed by the reader. (Two days and three proved too much as well:
  15 minutes and two hours since, «Minutes, not days» below.)
- **A slow mailbox is waited for** (after #699 was deployed). With one reading a minute again, the
  newest listing still took over 20 s and every reading was cut off. `ATM_MAIL_GRAPH_TIMEOUT_MS`
  now defaults to 45 s; the budget counts from the moment the newest page is listed
  (`startTheClock`), so a slow listing does not eat the filing time; and the lease's TTL follows
  the timeout: 4 × timeout + budget + 30 s (250 s at the default).
- **«آخر قراءة» keeps up**: the mailbox card reads its document again every 20 s while open
  (`useAtmMailboxConfig` `refetchInterval`), so the line follows the worker's readings — and the
  409's «ستظهر نتيجتها في «آخر قراءة» بعد لحظات» holds. A refetch never resets a draft: the form
  follows the server only when an editable field changes.
- **A failing mailbox is given time** (after #700 was deployed: one reading a minute, and Graph
  answered every listing with 502 after some twenty seconds). Readings in a row whose FIRST
  listing the mailbox did not answer (the token, or the listing itself: `Tally.answered`, set by
  `startTheClock`) are counted in `MAIL_POLL_BACKOFF_KEY` (Redis, company-wide like the lease,
  expiring a day after the last failure): after two the SCHEDULED reading waits 2 minutes from the
  last one's start, then 4, 8, and `BACKOFF_MAX_MS` (10) from then on (`backoffAfter`); a reading
  that waits returns null and records nothing, so «آخر قراءة» keeps the last error. A reading whose
  first listing came back clears the count even when a later step failed (the older page, a
  mark-read): new mail is still looked for every minute. «قراءة الآن» (`pollAtmMailbox()` without
  `scheduled`) never waits. A cache that fails costs the back-off, never the reading.
- **Minutes, not days** (after #701 named the error). Every newest listing of two days came back
  `502 UnknownError` with an empty message after 21 s (request `6e6c4cde-…`, 09:57 UTC): Graph's
  front end giving up on the mailbox. The mailbox weighs every mail in the range, and the shared
  mailbox is mostly mail left unread on purpose, so two days is nearly two days of everything. The
  legacy asked for `isRead eq false and receivedDateTime ge {its last look}`, about a minute, on the
  same `/users/{id}/messages`, and was answered for years. `NEWEST_WINDOW_MS` is now 15 minutes
  (above `BACKOFF_MAX_MS`, so a new mail is still in the newest page after any ONE wait) and
  `SWEEP_WINDOW_MS` two hours; the horizon stays thirty days. «اختبار الاتصال» lists the 15
  minutes. A cycle of the sweep through an empty pile is now 360 steps, one a minute (six hours);
  a full page steps below its oldest as before.
- **An outage's mail is filed first** (review of #701/#702). Waits add up: after four unanswered
  readings in a row (0 + 2 + 4 + 8 minutes) the gap since the last answered reading is longer than
  the newest page reaches back, and the sweep, which kept its place through the failures, reached
  the gap only after wrapping at the horizon — up to six hours (reproduced: a mail of 07:39:30
  filed at 12:14). Every SCHEDULED reading the mailbox answers now records its start in
  `MAIL_POLL_ANSWERED_KEY` (Redis, 31 days); a scheduled reading that starts more than
  `NEWEST_WINDOW_MS − 2 min` after it (`gapFloorOf`) sends the sweep, as soon as its newest page is
  answered, to just below that page — so the gap is walked first, two hours a reading — and
  remembers where it stood (`SweepState.resume`, with the step and the failures it had there):
  once a step ends below the gap's floor (the last answered reading's start − `NEWEST_WINDOW_MS`)
  — or at the horizon, for a gap older than thirty days — the sweep goes back there, step and
  failures included, instead of walking again what it had swept; so recurring gaps neither keep
  the deep backlog out of reach nor restart the count that passes over a window the mailbox cannot
  answer. A gap that comes while another is walked is walked from the top in turn, and the walk
  then goes on from where that gap found it, not from the top of the older gap: the places to go
  back to are a chain (`SweepResume.then`, at most `SWEEP_RESUME_DEPTH_MAX` = 8 kept, the oldest
  let go past that), released one by one as the walk passes each floor (third and fourth reviews).
  Only the scheduled reading records the answered time and takes the gap: a «قراءة الآن» pressed
  during the worker's back-off is answered first more often than not, and recording its time would
  hide the gap from the worker's next reading, which then walks it (second review). A gap the
  newest page does cover leaves the sweep where it stood.
- **The sweep keeps its place through a restart** (fourth review). Its state (`SweepState`) was
  in the worker's memory only, so every deploy — four in an hour on 2026-11-13 — started it over
  just below the newest page, and a backlog deeper than the time between two deploys was never
  reached. It is now stored in Redis as well (`MAIL_POLL_SWEEP_KEY`, 31 days), read when a reading's
  newest page is answered and written at every move. One state company-wide: the worker and
  «قراءة الآن» walk the same sweep, one reading at a time under the lease. A save still starts it
  over (the key carries the document's version). A reading whose read of it failed goes on with
  the memory's state and writes nothing back — after a deploy, or in the api, that state is none or
  an old one, and must not replace one it could not see; and a gap whose walk could not be stored
  leaves the answered time where it was, so the next scheduled reading finds the gap again (fifth
  review).
- **A window the mailbox cannot answer does not hold the sweep** (review of #701/#702). A failed
  older page used to leave the sweep where it was, and — the newest page having answered, so no
  back-off — the same window was asked for every minute for good. The sweep now carries its step
  and its failures (`SweepState`): a failure halves the next step down to `SWEEP_MIN_WINDOW_MS`
  (15 minutes), a success doubles it back to `SWEEP_WINDOW_MS`, and on the `SWEEP_SKIP_AFTER`-th
  (5th) failure in a row — two hours, one, thirty minutes, fifteen, fifteen — the sweep passes over
  that last, smallest window (logged; its mail stays unread, the next cycle asks again). A window
  the mailbox answers ends the streak at once, even when the run is then cut short by its budget.
  The run still fails with the error, so «آخر قراءة» shows it.
- **The error says what Graph said.** Every Graph request sends a `client-request-id`. A failure is
  a `GraphRequestError`: «microsoft graph {status} on {path} ({Graph's error code})», «microsoft
  graph did not answer within {n} s on {path}» in place of «This operation was aborted», «microsoft
  graph request refused on {path}: {reason}» when the outbound door refused it before a socket
  opened (under the default policy that is also how a host that does not resolve arrives; the reason
  names only the host and the address), or — a connection that failed before Graph answered, which
  undici reports only as «fetch failed» — «microsoft graph request failed on {path} ({the system
  code, e.g. ECONNRESET})». The underlying error is the `GraphRequestError`'s `cause`, so the log
  keeps its stack and cause chain. Of Graph's answer only a code shaped like a name reaches the
  message the screen shows; an outbound refusal also shows the door's reason (the host, the
  resolver's error, or the private address it resolved to). Graph's text (cut to 300 characters),
  `request-id`, `client-request-id`, `Retry-After` and the elapsed time are fields of the error, and
  so of the worker's log line.

### 6b. Branches that work together — ATM only (2026-10-28)

The owner: «فرع أكتوبر شغال هو والمهندسين مع بعض بكل بياناتهم والبيانات دي متسجله إنها المهندسين —
يعني أكتوبر هيشوف شغل المهندسين ويشتغل معاهم عادى والمهندسين شايف أكتوبر إنه شغال معاه بردو».

The setting `atm.branchLinks` (`[{ branchId, actsAsBranchId }]`, organization scope,
`GET/PUT /atm/branch-links`, written through the platform settings service so it is audited and its
cache dropped) says «October acts as Mohandessin». On every ATM request a caller placed in October is read as placed in Mohandessin —
the placement, the top bar's branch and every branch the grants reach, per key and through
department copies — so they read Mohandessin's ATM rows, what they write is filed under
Mohandessin, and Mohandessin's people see it because it is theirs. The rewrite runs in the platform
auth middleware through a generic seam, `registerAuthContextRefiner(prefix, refine)`
(`platform/auth/context-refiners.ts`), which ATM registers for `/atm` only
(`branch-links/link-context.ts`): on every other route the same employee is still in October. A
link to itself, a source on two rows, a chain (the target is itself a source) and a branch that does
not exist or is not active are each a 400.

**What the link does not move (2026-10-28).** The owner's report: machine 99990026 shows on
`/atm/machines` only under «كل الشركة» and vanishes under «المهندسين»; its replenishment and
maintenance fail in Mohandessin; its mail shows only under «كل الشركة»; and `/atm/register` calls it
Mohandessin's while its branch filter brings the machines under October — «أنا عايز كل ماكينه تظهر
فى الفرع بتاعها طبقاً للفرع المتسجله فيه», «غالباً عشان أسم الفروع متسمي كدا EGYCASH-1 — أنا عايزك
تعتمد التسمية اللى بالعربي والإنجليزي», «الفروع فوق خالص فى البار بتاع السيستم غير اللى فى
الفلاتر». The refiner moves the CALLER, never a row: what was filed under October before the link —
the workbook rows of the code mapped to October, the machines their import coupled there, and the
mail of those machines — stayed October's, readable only under «كل الشركة». Three things close it:

1. **An id the caller does not carry is read through the links too** — one lookup, a source is its
   target (`linkedBranchOf`, `shared/atm-context.ts`): a branch a request names (a register receipt,
   the register list's filter and `branch-options`, a label's `branchId`); the register's code
   mapping, so a code mapped to October files, shows and counts its rows under Mohandessin, and the
   import compares column A as BRANCHES, never as codes, so a remap or a move does not turn every
   imported row into `changedSinceImport`; a mail's machine — the switch-on is judged and the ticket
   filed on the target, and the mailbox save keeps a source's row as the target's, or drops it beside
   the target's own row; and the legacy importer, which refuses a linked source as `--branch` and
   names the target to import into. The stored `atm.register.branchCodes` stays RAW: the card saves
   what it reads, and a link-aware schema would read today's value as `[]`. The register names a
   branch by its ECMS name, as the top bar does — the codes stay on its settings card and the import
   preview — and its branch filter offers only what the top bar's choice lets the reader see
   (register doc DEC-42).
2. **An organization-wide writer files where the top bar points** (GM-20 for ATM,
   `shared/atm-context.ts`). `currentBranchId` puts the home placement first and an organization
   grant adds nothing to the reach list, so such a user placed in Alexandria filed every machine
   add, delete and area move, every label, replenishment and maintenance under Alexandria whatever
   the top bar said — and silently under «كل الشركة». When the write's own key is held company-wide
   (the label writes: `manage`, else the label key held) and the caller's grants name no branch
   (an organization grant adds none to the reach list), the top bar's branch, already refined by
   the link, is the branch; on «كل الشركة» it is the company's only active branch, or the write is
   refused «اختر فرعًا محددًا من القائمة العلوية أولًا.». The data-edit dialogs say «الفرع: …»
   before the add, and wait for a branch when there is none. Every other caller keeps the old rule —
   one whose grants list branches included: the platform drops a top-bar branch outside that reach,
   so the top bar inside it decides, else the home branch (deciding on the key alone would ask such
   a caller for a branch while the top bar shows one).
3. **«نقل البيانات»: what is already filed under the source moves, once**
   (`GET`/`POST /atm/branch-links/:sourceBranchId/move`, `atmSettings.manage` at organization
   scope; the pair is always the STORED link's, and a branch that is no stored source is 404). The
   links card offers «نقل البيانات إلى …» on each link, opens it by itself when a link just saved has
   rows under its source, and names every source still holding rows in a banner. The dialog
   previews the rows per collection, what merges and what refuses the move; the move re-files 17
   collections in transactions of at most 200 rows. A label of a name both branches hold merges into
   the target's row (filling only what it left empty); a machine twin that would meet the survivor
   in the target is retired the legacy way (`<code>-D`, deleted, with its own `delete` audit row),
   its cassette layout (every version) and map point going to the survivor where it has none;
   a zone or dispatch-line name the target uses gets the source's name as a suffix; the target's
   default standard load stays the default; a Full list run stalled for 30 minutes is closed first;
   and `atm.mail.branchCategories`, `atm.register.branchCodes` and the mailbox list are re-pointed
   where the target has none of its own. Refused 409 `ATM_BRANCH_MOVE_BLOCKED`, with each named,
   while a machine is active in both branches and the register does not say which stays, a twin to
   retire still holds open work (an open register entry, replenishment or maintenance, or a draft
   or issued plan line — since 2026-12-09 an open replenishment or maintenance counts only while it
   is on the board: one of a passed work day is hidden and could never be closed to clear the way,
   so it stays with the retired twin, open, as its history does — OD-2), Note serials or a plan of
   one bank and day collide, the target
   would pass the map's caps, a Full list import is running, a register import is running (anywhere:
   its rows file wherever a code resolves), or another move runs; a blocker that
   appears part-way stops the run at that step (409 `ATM_BRANCH_MOVE_STOPPED`) and what moved stays
   moved. Every step reads what is STILL under the source, so running it again carries on, and a run
   cut off by a restart is taken over after 30 minutes and audited then. ONE `atmBranchMove` audit
   row per run (not broadcast). The link stays: October's people keep working as Mohandessin.
   The POST names the target the reader confirmed (`expectedTargetBranchId`, from the preview) —
   a precondition only: a link re-pointed since is refused 409 `ATM_BRANCH_MOVE_TARGET_CHANGED`
   and nothing moves. While a run holds the lock, the writes the move plans from wait for it, 423
   `ATM_BRANCH_MOVE_RUNNING` (Locked, never 409, which the data-edit dialogs read as "already
   exists"; `branch-links/move-fence.ts`): machine adds, edits, area moves and
   deletes; register create, edit, receive, link, handover and delete; the register import; label
   saves; replenishment and maintenance opens and reopens, and mail accepts (open work the twin
   plan reads). A bulk add or delete checks again per row, so one begun before the move stops at
   its next row; the register import checks again once its own run row exists, so an import and a
   move starting together always see each other. A move cut off by a restart (no heartbeat) holds
   these writes until its run is 30 minutes old — the lock's own takeover age — when pressing
   «نقل» again takes it over and carries on.
   Otherwise a coupling between the machines step and the register step would write a new
   master under the source, and a key the target gained after a plan would meet the batch. Each
   twin is read again inside its retire's transaction — reactivated or given open work since the
   plan, the run stops on it (`machineTwinOpen`, STOPPED when an earlier batch already retired some,
   each of those counted on the run). An area name deleted or renamed away in one linked
   branch is never written back as a live label by the other, neither after a write nor by the boot
   repair (`catalogs/area-labels.ts`): the move takes the source's memory rows first. The move's own
   label step is unchanged — a source's LIVE label of a name the target deleted still comes across
   live (the planner's rule, `branch-move.planner.spec.ts`).

### 6c. Go-live: Mohandessin first

1. Grant `atmSettings.manage` at organization scope to whoever runs the screen (super-admin holds
   it already).
2. On `/atm/settings`, «بريد الصيانة — بنك مصر»: enter the Tenant ID, the Client ID, the Client
   Secret and the mailbox address, leave «تفعيل القراءة» off, and save.
3. «اختبار الاتصال» — it must answer ok; a refusal names the provider's answer.
4. Add Mohandessin to the switched-on branches, with its Outlook category.
5. «فروع تعمل معاً»: link October → acts as Mohandessin.
5a. «موظفو الصراف الآلي — قائمة القائد»: check the count. The ATM department is found by its name;
   if the count is 0, or the people are in another department, tick it and save — the maintenance
   close needs a name from this list.
6. «نقل البيانات إلى المهندسين» on that link (it opens by itself when October holds rows): read the
   preview, resolve what it lists in red, then «نقل». October's earlier machines, register rows and
   mail then show under «المهندسين» (§6b).
7. Switch «تفعيل القراءة» on and save; «قراءة الآن», then check the last-run line and
   `/atm/mail-tickets`.
8. Once the document is saved the `ATM_MAIL_GRAPH_*` environment is no longer read: remove it from
   the deployment, so the secret lives in one place, sealed.

Every later branch is step 4 alone: its row is added, and its unread backlog is filed — its newest
page on the next run, anything older as the sweep reaches it, a page a minute.

### 6d. The two mail pages: filters, row buttons — and «إسترجاع» (2026-10-28)

The owner: «هنا /atm/mail-tickets/log وهنا /atm/mail-tickets عايز فلتر وعايز Action Buttons — في
/atm/mail-tickets يكون 2 قبول ورفض — في /atm/mail-tickets/log إسترجاع ويقدر يرجعه مفتوح لو قبل أو
رفض غلط». A decision was final in the legacy (and here until now); this is the way back.

**`POST /atm/mail-tickets/restore`** (`{ ids }`, 1–200 — `RestoreAtmMailTicketsSchema`) puts decided
tickets back to PENDING, to be decided again on the pending screen: `status: 'pending'`, the
decider and `actionAt` cleared by a versioned write. It rides `atmMailTicket.decide` — undoing a
decision is deciding; the log page itself stays behind `viewLog` — and reads the tickets in that
grant's scope (`mail-ticket.service.ts` `restore`, the rule pure in `planMailRestore`):

| The ticket | The restore |
| --- | --- |
| rejected | back to pending — a rejection opened nothing |
| accepted, the maintenance it opened still open | that maintenance is soft-deleted — gone from `/atm/maintenance` — and the ticket returns, in ONE transaction (`maintenance.service.removeFromMail`, the undo of `openFromMail`), so neither half lands alone |
| accepted, that maintenance already deleted on the board | back to pending |
| accepted, that maintenance CLOSED | **refused**, nothing written — a closed maintenance is work done, on the done page and in the daily report, and erasing it to reopen a mail would erase that record |
| accepted, and NO maintenance — live or deleted — carries it | **refused**, nothing written (`noLinkedMaintenance`) — every accept here links the maintenance it opens (`mailTicketId`), so this is a legacy accept: the importer links none (`legacy-transform.ts`). Returning it would leave its maintenance on the board while the confirm says it goes, and a second accept could open another one for the same mail |
| already pending, or outside the caller's scope | skipped silently, as accept and reject skip a decided ticket; so is one a concurrent restore returned first (a double click) — never a 409 |

The answer mirrors accept's: `data` is the tickets restored, and the refused ones ride in
`meta.refused: [{ ticketId, machineCode, reason }]`, `reason` being `maintenanceClosed` or
`noLinkedMaintenance` — the log shows one red message per reason, naming the machines. The maintenance is read
INSIDE the transaction, so a close that lands while a restore runs makes its delete a write
conflict, and the retry reads the row closed and refuses: a closed maintenance is never deleted.
Accepting a restored ticket again opens a FRESH maintenance on the ticket's day (D6) — the removed
one is deleted, and `ux_maintenance_per_mail_ticket` (one live maintenance per ticket) counts live
rows only. The trail: the ticket gets a `restore` row — the
status and, when the restore took a maintenance back, the `maintenanceId` it removed (accept's
change reversed; the accept or reject row already there keeps who decided and when) — and that
maintenance gets the board's own `delete` row, by the caller, both after commit. A maintenance
already deleted on the board is not named again: the `delete` row its deleter wrote is its record.
The maintenance `delete` refreshes open boards as any delete does; `restore`, like `accept` and
`reject`, is not a broadcast action, so the page that restores refreshes the mail lists and the
board itself — on failure too, as a decision does. A ticket the legacy import wrote raw (no `__v`,
`createdAt` or `updatedAt` — no backfill covers the mail collection) is read as the master rows are
(DEC-23): version 0, made at the instant inside its own id, so the whole-list reads of both pages
never fail on one.

**The pages.**

- `/atm/mail-tickets`: «قبول» and «رفض» on every row, always shown and pinned to the row's end, for
  `atmMailTicket.decide`. On a checked row they act on every checked row, on an unchecked row on
  that row alone — the boards' rule (#613) — and the accept and reject bar is gone. The confirms,
  the duplicate warning in the accept confirm and the yellow duplicate rows stay. The refusal
  notice went with OD-1c (2026-11-02): a flagged mail is accepted, and the warning says that
  accepting it opens another maintenance (§4a).
- `/atm/mail-tickets/log`: «استرجاع» on accepted and rejected rows, always shown and pinned, for
  `atmMailTicket.decide`, behind a confirm that says what happens — accepted: the mail returns to
  pending and the maintenance opened from it leaves `/atm/maintenance` if it is still open;
  rejected: the mail returns to pending. A refusal names the machine code and says why: the
  maintenance is already closed, or the mail was accepted in the old system and no maintenance is
  linked to it.
- Both: a filter row — bank, area, a search by machine code or name, and the red reset — kept in
  the address and remembered. The log adds a status choice (الكل / معلقة / مقبولة / مرفوضة, the row
  badges' own words) beside its date range, and that range reads as the done pages' does: a cleared
  date takes the other, a reversed range is put in order. The dropdowns' options come from the rows
  read; the area list follows the banks chosen, and a bank change drops the areas the new banks do
  not hold, as on the boards. The rows are read WHOLE, page by page (the pending list was one page
  of a hundred), and filtered in the browser; a log range too long to read whole says so, as the
  done pages do. Accept and reject go in batches of 200, as the boards' checked rows do. Only the
  table scrolls.

### 6e. The leader list — the ATM employees' names (2026-11-01)

«تظهر أسماء الموظفين اللى فى ATM في Drop Down القائد في الصيانة والتغذية .. وخصوصاً عند تقفيل
ماكينات الصيانة». The legacy close modal listed every working employee of the department NAMED
«الصراف الالى» (contad_app.js:1110-1112). The port made the name a setting,
`atm.maintenanceLeaderDepartmentIds`, which shipped empty with no screen to set it — so the close
offered nobody, and the edit dialogs' leader stayed free text.

- **Where the names come from** (`apps/api/src/modules/atm/leaders/`). The departments ticked on
  `/atm/settings`; while none is ticked, every active department whose name is the ATM
  department's, in either language — «الصراف الآلي», «الصراف الالى», «الصرافات الآلية», «ATM»
  (`isAtmDepartmentName`, the legacy rule read the way an Arabic typist writes it). Working
  employees only, each once, in Arabic order.
- **Who reads what.** `GET /atm/leaders/options` — whoever views either board
  (`atmReplenishment.view` or `atmMaintenance.view`); `/atm/maintenances/leader-options` answers the
  same list. `GET/PUT /atm/leaders/departments` — `atmSettings.manage` at organization scope; the
  save goes through the platform settings service (audited), and a department that is not active is
  a 400 at its index unless it is already stored.
- **The card** «موظفو الصراف الآلي — قائمة القائد»: every active department with its branch and
  its people counted, the ATM one marked «باسم الصراف الآلي», a stored one retired since marked «لم
  تعد نشطة»; the count of names the pickers offer; «استخدام إدارة الصراف الآلي باسمها» saves `[]`.
- **The pickers.** The close: a searchable box, each person «name (code)» — the search reads that
  label, never the employee id — and the close writes their HR name as the leader of the rows that
  name none. Since 2026-11-25 («عايز اسم الموظف دا يجي تلقائي من قائد الطاقم فى الجدول لو مُعين ..
  لو لأ خليه يدخله هو») a row that already names its crew leader closes under that name, and the
  box is shown, and required, only while a selected row names none — its hint counts those rows,
  and each row in the dialog shows «قائد الطاقم: …» or «بدون قائد طاقم». A name is any character
  but ASCII spacing (`atmLeaderNamed`, one pattern for the dialog and the database filter).
  `leaderEmployeeId` is optional on `POST /atm/maintenances/close`; without it, a set that holds an
  open row with no leader is a 422 before anything closes, and a row whose leader is cleared
  between that check and the write stays open rather than closing without one. `leaderEmployeeId`
  is the close's alone: every edit that writes a leader by name — the single edit, the checked
  rows, either shift cascade — sets it to null, so a row reopened after a close and given another
  leader never keeps the first person's id (whose purge would blank the new name, and the close
  that keeps the leader would make that permanent). Both kinds' edit dialogs: the leader is picked from the same names (each name once); a
  name already on the row stays pickable, and the «الوردية» rule is unchanged (§4a). On a checked
  set of maintenances the box opens on the leader the rows share; «حفظ» waits for a change, and a
  clear is the ×, never a blank (the legacy's «empty clears» survives only as that explicit act). A
  name typed in full is committed when the box is left (the shared `Combobox`), and since 2026-12-30 so is
  «اسم الشهرة» when it finds one person alone (`atm-crew-board.md` §27); an empty list says
  where it is set, and a failed one says so.

### 6f. How the pages read, and how a table copies (2026-11-03)

- **«شكل الصفحات» — `atm.display`.** «خلى حجم الكلام فى الصفحات وإذا كان Bold أو لأ + درجة لون خطوط
  الجداول .. أقدر أتحكم فيها من /atm/settings». One value for the whole company (organization scope,
  like the rest of /atm/settings): `{ textSize: 90 | 100 | 110 | 125 | 140, bold, tableLines: soft |
  normal | strong | stronger }`, default the pages as they were (`ATM_DEFAULT_DISPLAY`).
  `GET /atm/display` is read by every signed-in user (it says how to draw a page, nothing about
  the data); `PUT /atm/display` is `atmSettings.manage` held company-wide. A layout route inside
  the module's shell (`AtmDisplayScope`, `display: contents`) carries the value around every ATM
  page as attributes, and only what differs from the pages' own look (`atmDisplayScopeProps`), so
  at the defaults no rule applies. `styles.css` reads them: the type scale times the size (spacing
  untouched), every text a step heavier, every line of a table and its frame in the chosen shade,
  in both themes. The card's sample sets all three, so it shows the choice before it is saved.
  Dialogs and floating lists sit outside the page and keep the app's own look.
- **A copy of table rows is a table a chat can read.** «لما أخد Copy من الجدول تطلعهولى بشكل جدول …
  عايز حافظ على شكلة كجدول لما أبعته واتساب». The scope listens for a copy: a selection that spans
  cells of a table on an ATM page is written as text — a line per row, « | » between cells, a blank
  line between rows («يسيب مسافة بين كل صف والتاني», `COPY_ROW_SEPARATOR`), what WhatsApp pastes —
  and as an HTML table, what a sheet or a document pastes
  (`shared/lib/table-copy.ts`). Only cells the reader could select are taken (a board's
  `select-none` timers and buttons stay out), a control's text is left out, a column empty in
  every row is dropped, and a selection inside one cell is the browser's own copy.
- **The area's column filter starts over** («لما أضغط على فلتر (المنطقة فقط) يعمله Reset وأقدر
  أختار من الأول»): opening the area list under a table's head clears its picks (`FRESH_ON_OPEN`,
  `ColumnFilterSelect freshOnOpen`, `MultiSelect onOpen`). The area only; every other column keeps
  its picks when its list opens.
- **A list at the page's edge opens in place** («فلتر المنطقة (اللى فوق خالص) … المنيو بيطلع شمال برا
  الشاشة وبيغير الـ UI»): `MultiSelect` no longer `autoFocus`es its search box. It focuses it once
  the list is open and pinned inside the screen, with `preventScroll`, so a list at the left edge
  no longer scrolls the board sideways on opening.
- **The copy's text, as WhatsApp lays it out.** Each line starts with a right-to-left mark and
  each cell is isolated (FSI … PDI), so a row that opens with a Latin bank name keeps its cells in
  order in a right-to-left chat. A head row is copied too where the reader can select it; a board
  keeps its head out, as its `select-none` frame always did.

### 6g. Columns that keep their widths, and a time on one line (2026-11-03)

- **Steady columns.** «عرض الأعمدة فى الجدول بيتغير لما بعمل فلتر !! عايزك تثبته». A table's
  automatic layout re-measures every column on the rows it shows, so a filter that drops the
  longest names moved the grid. `useSteadyColumns` (`shared/ui`) takes the head's cell widths the
  first time a table is drawn with rows and keeps them as percentages in a `<colgroup>`
  (`SteadyColGroup`). The layout stays automatic, so the shares follow the window. The decision is
  a pure function, `nextColumns`:
  - **Provisional under a filter.** Widths taken while the page's own filters (`DataTable
    filtered`: the boards' remembered bank and area, the mail pages', the machines', a search) or
    a column's list narrow the rows are provisional. At the first draw with no filter on they are
    released, and the browser's own layout of every row is taken. Otherwise a board opened on a
    remembered area would hand the whole board that area's widths.
  - **Re-taken on growth.** The shares add up to the whole table, so a cell that outgrows its share
    (a time that cannot break arriving later, a narrower window, larger text) widens its column and
    the browser takes the room from the others, giving it back whenever a filter hides that cell.
    So a column more than a pixel past its share (`outgrown`) re-takes the widths from the table as
    it then stands, once; only growth does, so they never swing. A `ResizeObserver` on the table
    runs the same check between renders.
  - **One set per signature.** The boards' «اليوم» view (the current work day since 2026-12-09,
    OD-2) adds the timer and another language renames the heads: each set of columns keeps its own
    widths for the table's life, so a round trip between views finds each as it was left, whatever
    is filtered on the way back.

  `DataTable steadyColumns` turns it on; every ATM `DataTable` passes it. The three filtered
  tables built by hand call the hook too: control's data (`useControlLineWidths`) and the plan's
  lines (`usePlanLineWidths`) from their PAGES, beside the column filters, because the tables are
  drawn again after the routes tab or a plan's loading; preparation from its page. Other modules'
  tables are unchanged until they ask for it.
- **A time on one line** («وحافظ على الوقت يظهر بالعرض كامل مش تحت بعض … فى كل الجداول»):
  `TIME_CELL_CLASS` (`whitespace-nowrap`) on the sheet columns flagged `time` (the schedule, open,
  close and taken times), the live timer, a run's time (`RunChip`, on control, the plan and
  preparation), the mail pages' received and action times and a layout's change time.

### 6h. The crew board and its roles (2026-12-01)

«operations/crew-board — الشاشة دى عاوز زيها بس للATM بس مع بعض التغيرات». The legacy had no ATM crew
screen, so nothing is ported: `/atm/crew-board` is the CIT board «لوحة التشغيلة» drawn again for ATM
from the same pieces, and `/atm/crew-roles` is new. The design, its decisions and every build note
are in `docs/12-planning/atm-crew-board.md` (D5–D12, §8–§10); what follows is the short account.

- **The owner's words, each answered.** «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه
  برضو» — «القطاع» stands before «الاتجاه», from the new list «القطاعات» on «البيانات المرجعية»
  (Operations' catalogs); since 2026-12-22 each branch has its own sectors and the lines inside them on
  «القطاعات والخطوط» (`/atm/crew-lists`, `atm-crew-lists.md`), and «الاتجاه» is one of those lines. «الملاحظات هنشيلها» — no notes anywhere: the table, Excel, the swap,
  «تراجع». «العربية اللى هتظهر الافتراضى انها شفت صباحى ولما ادوس على + اللى جمب اللى بيمسح العربيه
  يبقى يعتبر فيها صفين الاول الصباحى والتانى المسائى بلون مختلف» — each van opens as its «صباحي» row;
  «+» right after the bin adds its «مسائي» row under it, in its own hand-picked colour or none (the night tone that took no colour was lifted on 2026-12-08, `atm-crew-board.md` revision 4); a row
  may instead work «صباحي ومسائي» (the shift windows are ATM's own, 06:00–16:00 and 16:00–06:00).
  Since 2026-12-23 any row takes any of the three, so a van may be planned for the evening alone
  (`atm-crew-board.md` §24.1).
  «العربيات اللى تظهر اللى هى متعينه ATM فقط والقادة والاخصائيين اللى متعينين من الhr انهم ATM» —
  only ATM vans and ATM staff. «الجزء بتاع الفلاتر اللى فوق الاخصائيين والقادة اللى تحت السيرش شيله
  بس سيب السيرش» — the pools keep their search, without the requirement icons. «شاشة ATM عاوز اعدل بس
  ان القادة واحد بس و أخصائي 1 يبقى 1 بس و أخصائي 2 يبقى 1 بس / وممكن احط اخصائى مكان القائد لكن
  العكس لا --- التعديلات دى فى ATM بس / وعاوز شاشى اقدر احدد برضو هو اخصائى ولا قائد» — one person a
  slot; the leader's slot takes a specialist too, a specialist's slot never a leader; the CIT board's
  rules are unchanged; and «القادة والأخصائيون» sets who is which.
- **Where the vans and the people come from.** The vans: the branch's active vehicles whose Fleet
  «التشغيل» is ATM (`atm/fleet-boundary.ts`, read functions only), the day's Fleet roster first. The
  people: the departments ticked on «موظفو الصراف الآلي — قائمة القائد» (§6e) — while none is
  ticked, every active department named for ATM — each person in their HR branch
  (`atm/crew/crew-people.ts` over `AtmLeadersService.source()`). So the board offers the people the
  leader pickers already offer, and no setting or card was added; the card's hint says so, and its
  save refreshes the two crew screens. A branch whose ATM department is not ticked there has no
  crew, and both screens say so with a link to /atm/settings for whoever may open it.
- **One branch at a time.** «الفرع» is the first box of the bar on both screens, kept in the
  address and remembered; it offers the branches the account reaches (a linked source works as its
  target, §6b). Every read and save names the branch, and the server checks it against the
  account's grants — a branch outside them is refused, never widened.
- **Who reads and writes what.** Two new keys on one new page («لوحة تشغيلة الصراف الآلي»,
  `atm.crew-board`), granted to super-admin only: `atmCrew.view` reads the board and the roles;
  `atmCrew.plan` saves the board and sets a role, in a branch the grant reaches at branch or
  organization scope. Three collections: `atm_crew_assignments` (a row per van and shift, or a row
  without a van), `atm_crew_days` (the per-branch, per-day version a save checks) and
  `atm_crew_roles` (one role per employee). Every row and role change is audited; a save or a role
  tells every desk of the branch (`atm.crewBoard`).
- **The board's rules.** A past day is its record, read only. The whole day of the branch is saved
  at once, with the version the board was read at: a desk that saved meanwhile makes the save stale,
  and its rows are shown with the unsaved ones to review. A person may work a morning row and an
  evening row, never two rows of one shift («صباحي ومسائي» counts for both); a van has one row a
  shift. A van no longer ATM, or a person no longer of the crew, keeps the seat already saved and is
  marked. Carried from the CIT board: the counts, a row without a van, Excel (with «الوردية»),
  «تراجع», «تبديل», the absence warnings.
- **«القادة والأخصائيون».** Every ATM person of the branch, with «م», «الكود», «الاسم», «الوظيفة» and
  «الدور» — «قائد» / «أخصائي», saved at the press, one person at a time; a refusal puts the role back
  and says why. A person with no role yet reads «أخصائي» on the board and here, marked «لم يُحدَّد
  بعد»; the toolbar counts the leaders, the specialists and those not set, so the leaders' pool
  reads empty until roles are set. **Since 2026-12-06** (`atm-crew-board.md` §20; the owner: «هيعلم
  على الناس بس اللى عنده ان يكون قائد او اخصائى») the board's pools hold only those whose role is set
  here — a person not set yet is in neither pool, the save refuses him newly placed, and this screen
  says so; no job title decides anything. A role never edits a saved crew row: a leader already seated in
  a specialist's slot keeps the seat, and the board marks it.
- **The crew by job title, and «احتياطي» (2026-12-08,** `atm-crew-board.md` §21**).** The owner:
  «atm/crew-roles عاوز اى حد الوظيفة بتاعته فى الوظايف دى ما عدا مدير القطاع يظهر فى شاشة / وانا احدد
  قائد ولا اخصائى ولا احتياطى». A new card on «إعدادات الصراف الآلي», «طاقم الصراف الآلي — الوظائف»
  (`atm.crewJobTitleIds`), ticks HR job titles; while any is ticked, «القادة والأخصائيون» and the board
  list every employed holder of one of them in the branch, whatever the department (no title's name is
  in code: «أعلّم عليها في الإعدادات»); none ticked, the leader list's departments as before. The
  leader pickers keep the departments. A third role, «احتياطي», takes the leader's slot only («خانة
  القائد بس»): on the board the reserves are listed at the very end of «القادة» under «الاحتياطي · N»,
  in purple with their own word, last in «القائد»'s list, and refused in a specialist's slot by every
  gesture and by the save (`RESERVE_SLOT`); somebody already seated stays. Cash transfer is not
  changed («نقل الاموال ليه قادة واخصائيين تانيين ملكش دعوة به دلوقتى هبقى ابعتهملك»): S8 stays by
  department, so a titled ATM person in a cash-transfer department is offered on both crews until the
  owner sends cash transfer's titles (`atm-crew-board.md` §21, G-35).
- **«الطاقم الثابت للصراف الآلي» (2026-12-08 and 2026-12-09,** `atm-crew-board.md` §22**).** The
  owner: «/atm/crew-board عاوز اعمل منها الطاقم الثابت برضو», and, asked, «لا عاوزها زى الحركه كدا» —
  like Fleet's «الطقم الثابت», not cash transfer's load button. The legacy had none, so nothing is
  ported. `/atm/standing-crew` keeps, per branch, each active ATM van's usual «صباحي» (or «صباحي
  ومسائي») crew and, with «+», its «مسائي» crew (the owner: «صباحي ومسائي»), with everything in the
  row — the crew, «القطاع», «الاتجاه», «التوقيت», «النوع», the shift and the row's colour («كل حاجة في
  الصف», «يحفظ اللون كمان») — set with the board's own body and rules, and saved whole under a version.
  On every day no branch filed as the board's ever saved, the board opens with it by itself («يظهر
  لوحده زي الحركة»): computed on each read, never written, cut by that day's facts with the save's own
  checks, and marked «الطاقم الثابت» with what was not carried counted and named. A van Fleet did not
  roster is brought on with its crew unless the workshop holds it that day («تظهر بطاقمها»), and a van
  Fleet rosters while it is in the workshop keeps its row without its crew; a past day nobody saved
  shows it as it is now, marked as no record («الطاقم الثابت بعلامة»); a saved day stays as saved, and
  from then the standing crew no longer reaches it by itself — since 2026-12-23 «تحميل الطاقم الثابت»
  puts it onto that day's empty vans (`atm-crew-board.md` §24.2). The board's grants (`atmCrew.view`,
  `atmCrew.plan`); two collections, `atm_standing_crews` (a row per van and van slot, with no branch:
  it follows the van's branch in Fleet) and `atm_standing_crew_heads` (the per-branch version). Cash
  transfer's «الطاقم الثابت» is unchanged.
  **Two of them since 2026-12-24** (`atm-crew-board.md` §26) — «يبقى فى اتنين طقم ثابت مش واحد»: «الطاقم
  الأول» and «الطاقم الثاني», a tab each. The first is the one that shows by itself; the board's button
  loads either, and a van that holds the other one untouched gives it up.
- **«ليس ضمن التشغيلة»** (2026-12-24, `atm-crew-board.md` §26.3) — «عاوز يبقى فيه اوبشن رابع انه ليس ضمن
  التشغيله»: a fourth option on «القادة والأخصائيون», for somebody who holds an ATM job and is not of the
  crew. They are offered on no board and stay on that page, to be brought back.
- **«اسم الشهرة»** (2026-12-30, `atm-crew-board.md` §27) — «عاوز اضيف بعد الاسم nice name اقدر اعمل سيرش به فى
  التشغيلة او الصيانات او التغذية يعتبر فى الatm كله»: a column after the name on «القادة والأخصائيون», typed
  there by whoever sets the roles. Every search of a person on the ATM screens finds them by it: the crew
  board, the standing crew, and the leader of a maintenance or a feeding, in the pickers and in the
  column's filter. What a row records, a statement and Excel stay HR's name. One collection,
  `atm_crew_nicknames`; cash transfer has none. The legacy had none.
- **Not carried in v1** (told to the owner): «ألوان الأنواع» (the type colours stay editable on
  «البيانات المرجعية» → «أنواع التشغيل»), the direction box's «إضافة إلى القائمة», and the «محصنات»
  counts. («الطاقم الثابت» was on this list until the owner asked for it on 2026-12-08; it is the
  bullet above.) Control's crew lines and the leader pickers do not read the ATM plan; its own crew
  does, below.
- **«وقت نزول التشغيلة»** (2026-12-23, `atm-crew-board.md` §25) — «يبقى فيه زرار فوق بحدد الوقت اللى المفروض
  التشغيلة تروح فيه للقادة والاخصائيين عشان هتظهر عندهم فى الموبايل». Each branch chooses one time on its
  board; from then a saved day goes out at it, once: every leader and specialist on it reads their own
  row on «تشغيلتي», a card of the home page, and is told by a notice. The scheduled task
  `atm.crewRelease` looks every minute. The legacy had nothing of it.

## 7. Migration (ATM-7 — delivered)

    npm run atm:import -w apps/api -- --legacy-uri=mongodb://host:27017/egycash \
      --branch=<objectId> [--rep-time=cairo|utc] [--maint-time=cairo|utc] [--dry-run]

**One legacy deployment → one ECMS branch, per run** — a branch WAS a deployment, so the branch is
a flag rather than something the data could carry. Order: `atm` → `atm_machines`;
`atm_data_lists.bank[]/area[]` → `atm_ref_labels`; `atm_rep_log`/`atm_maint_log` → the two
operation collections; `atm_mails` → tickets.

Properties worth knowing before running it:

- **Idempotent.** Legacy `_id`s are preserved and rows upsert by id, so a re-run replaces rather
  than duplicates, and a row spot-checked in the legacy database is findable here by the same id.
  Labels had no id (they were array entries) and are keyed by (branch, kind, name) instead.
- **T1 normalization is a FLAG, not a detection.** `--rep-time` defaults to `cairo` (repairing the
  legacy's local-parts-stamped-`+00:00` open times) and `--maint-time` to `utc` (that path moved to
  moment-tz). Close times are never repaired — both paths always wrote true instants. The two modes
  are indistinguishable in the data, so **sample known rows with `--dry-run` first**: getting it
  wrong shifts a deployment's history by two or three hours.
- **Unresolvable rows are reported, never invented.** An operation whose `mach_id` matches no
  machine is skipped and counted (a deleted machine still claims its history through its base code,
  the `-D` suffix stripped); a row with no `open_time` is skipped and counted. A MAIL ticket with no
  resolvable machine is still imported with a null machine — the log is a record of decisions
  people made, and dropping it would erase one.
- **Two fields stay null by design**: `actionAt` (the legacy never recorded when a mail was decided
  — GAP G1; stamping the import time would be a false fact) and `providerMessageId` (these rows
  predate the key; NULL is exempt from its partial unique index).
- **Open duplicates are imported like every other row** (OD-1, lifted). Replenishments since
  OD-1b and maintenances since OD-1c (2026-11-02): neither log has a one-open-per-day index any
  more, so a legacy machine open twice on one day lands twice, as it was. Until then the importer
  was exempt from the rule's service check but not from its index, and reported the rows the index
  refused. The report keeps `openDuplicate`, `openDuplicateIds` and `openIndexMissing`, always `0`,
  `[]` and `false`. The maintenance log's one unique index, `ux_maintenance_per_mail_ticket`,
  covers rows opened from a mail ticket only, and the import links none (`mailTicketId: null`).
- **Maintenance provenance imports as `manual` without exception.** The legacy accept path kept no
  link back to the ticket (contad_app.js:2806-2823), so `source: 'mail'` genuinely cannot be
  recovered — only rows created in ECMS carry it.

`ops_emp`/`ops_emp2`/`leader` stay name snapshots; matching them to employee ids is best-effort
enrichment for a later pass, never a requirement of the import.

**The history of branches that already have their registers** (2026-11-25) does not go through this
command: the legacy deployments' `replenishment` and `maintenance` rows are copied from
`/atm/settings` («استيراد السجل القديم»), insert-only, under each branch's own register, with the
time mode read from when each row was written and a cut at the moment the branch began working in
ECMS — [atm-legacy-history-import.md](atm-legacy-history-import.md). This command refuses a branch
that holds machines other than the deployment's own: it would write the legacy machines beside
them.

## 8. Delivery record

**What the integration suite caught on its first real run.** Worth recording, because it is the
argument for the suite existing at all:

- **No ATM document could be inserted.** All three operation models declared
  `zone: { type: String, required: true, default: '' }`. Mongoose's String required-validator is
  `typeof v === 'string' && v.length`, so an EMPTY string fails `required` — and every write path
  stores exactly `''` (the legacy wrote `''` everywhere, contad_app.js:2443, which is the only
  reason the field exists). The first insert threw `ValidationError`, which is not an `AppError`
  and surfaced as a 500. 1528 unit tests passed straight through it, because a unit test never
  constructs a Mongoose document. `required` was never meaningful here and is gone.
- **`senderEmail` had the same flaw**, on the mail path: the Graph transport yields `''` when a
  message carries no sender, and the poll calls `ingest()` with the raw transport object, so that
  message would 500 and be retried every minute forever.
- **The seeded catalog crossed `MAX_PAGE_SIZE`.** The ten ATM rows took it to 101, so
  `auth-seed-login.spec.ts`'s `pageSize=100` reads silently dropped the OLDEST row — `/applicants`,
  the row its reorder test moves.


| Slice | Content | State |
| --- | --- | --- |
| ATM-0 | Contracts vocabulary, manifest, permissions, pages, settings, this document | delivered |
| ATM-1 | Machines + ref labels + `/atm/machines` + `/atm/data-edit` | delivered |
| ATM-2/3 | Replenishments open/close/edit/cascade/delete/reopen + done page | delivered |
| ATM-4 | Maintenance (+ close-with-assignee via directory) + done page | delivered |
| ATM-5 | Mail tickets: pending + accept/reject + log + unread badge + ingestion seam | delivered |
| ATM-6 | Central mail reader: source seam, Graph transport, poll task, branch colours, §6 | delivered |
| — | `/atm/settings`: the mailbox on a screen, branches switched on one at a time, branches that work together (§6a–§6c); suites `tests/integration/atm-mailbox.spec.ts`, `atm-branch-links.spec.ts` | delivered |
| — | The two mail pages' filters and row buttons, and the log's «إسترجاع» (`POST /atm/mail-tickets/restore`, §6d); suite `tests/integration/atm-mail-restore.spec.ts` | delivered |
| ATM-7 | Legacy importer (`npm run atm:import`) with the T1 repair, §7 | delivered |
| — | Daily report `/atm/reports/daily` (legacy `/reports_atm`, D3/D7; a period since 2026-11-02) | delivered |
| — | Integration suite `tests/integration/atm.spec.ts` (endpoints, authZ, validation) | delivered |
| — | OD-1: one open replenishment and one open maintenance per machine, company-wide (§4a); suite `tests/integration/atm-no-double-open.spec.ts` | delivered |
| — | OD-1a: the rule per Cairo day, the edits guarded, the any-day index dropped (§4a); the boards one day at a time, sort, reset, copy columns, F8, the «الوردية» box, Excel/PDF on the four tables (§10) | delivered |
| — | OD-1b: the rule lifted for replenishments — several open per machine, the replenishment index dropped at boot, every legacy replenishment imported (§4a); suite `tests/integration/atm-no-double-open.spec.ts` | delivered |
| — | OD-1c: the rule lifted for maintenance — several open per machine, a flagged mail accepted, the per-day index dropped at boot, one live maintenance per mail ticket (`ux_maintenance_per_mail_ticket`), every legacy maintenance imported (§4a); suite `tests/integration/atm-no-double-open.spec.ts` | delivered |
| — | D8: bank/area filters — area without a bank, bank-change cascade, whole-board read, comma and spacing in names (§3); suite `tests/integration/atm-board-filters.spec.ts` | delivered |
| — | OD-2: the boards' work day, 06:00 → 06:00 Cairo — a row of a passed work day hidden, not closed; nothing opened, moved or reopened onto one; a mail accepted on a later work day opens at the accept; the board read on day-keyed partial indexes, the board-order ones dropped at boot (§4a, D4, D6, §10); suites `tests/integration/atm-board-work-day.spec.ts`, `atm-board-filters.spec.ts`, `atm-branch-move.spec.ts`, `atm-no-double-open.spec.ts` | in progress (the server side done; ships with the screens as one release) |
| — | Efficiency register, Data Report and the data-edit split — [atm-efficiency-register.md](atm-efficiency-register.md), §9 below | in progress (ships as one release) |
| — | The bank catalog, bilingual areas and data-edit adds recorded in the register — register spec §1.3 (DEC-35–DEC-41), §9 below; suites `tests/integration/atm-banks.spec.ts`, `atm-area-labels.spec.ts`, `atm-data-edit-register.spec.ts` | in progress (ships as one release) |
| — | Machine map and owner-drawn zones: `/atm/map`, `/atm/map/unlocated`, the location sync and the short-link resolver — [atm-map-zones.md](atm-map-zones.md) (no legacy counterpart: GAP, §1) | in progress (ships as one release) |
| — | Settlements & Review → Preparation → Control & Supplies, phase 1 (Al Baraka only): `/atm/settlements/plans`, `/atm/settlements/layouts` (+ `/import`), `/atm/preparation`, `/atm/control`; the machine's cassette layout, the day's plan and its papers, the bag and seal capture, the crew lines — [atm-settlements-phase1.md](atm-settlements-phase1.md); suite `tests/integration/atm-settlements.spec.ts` | in progress (ships as one release) |

## 9. The Efficiency register and the data-edit split

The owner's Efficiency & Investigations workbook became the machine register
([atm-efficiency-register.md](atm-efficiency-register.md)): one custody period per row, from the
bank's handover to ECMS until ECMS hands the machine back. From then on the register — not
`/atm/data-edit` — decides which Operations machines exist (owner decision D2): a receipt creates,
reactivates or links the `atm_machines` row, a handover archives it.

`/atm/data-edit` therefore stays the OPERATIONS page with the machine-existence actions taken out of
Operations' hands — gated, never deleted:

| Action | Route | Key after the split |
|---|---|---|
| Add / bulk add a machine, delete by codes, reassign by code, edit or archive a machine | `POST /atm/machines`, `/bulk`, `/bulk-delete`, `/reassign-area`, `PATCH /:id` | `atmMachine.manage` (unchanged). Since 2026-10-28 an add, and a delete by codes, need it to reach the acting branch (DEC-39); the delete also removes the add's untouched register stub (DEC-36) |
| Move ONE machine to another area (legacy «نقل ماكينة لمنطقة», contad_app.js:2529-2541) | `PATCH /atm/machines/:id/area` (new, DEC-3) | `atmMachine.moveArea` or `manage` |
| Add a bank spelling or an area label | `POST /atm/ref-labels/:kind` | `atmRefLabel.create` or `manage`. Since 2026-10-28, for an AREA also `atmRegister.create` or `atmRegister.edit` — the register form's «+ منطقة» (DEC-39) |
| Rename or archive-toggle a label; set an area's Arabic and English names; link a spelling to a bank | `PATCH /atm/ref-labels/:kind/:id` | `atmRefLabel.edit` or `manage` |
| Delete a label | `DELETE /atm/ref-labels/:kind/:id` | `atmMachine.manage` (unchanged) |
| Read what the dialogs offer in one branch (new, 2026-10-28) | `GET /atm/ref-labels/options?branchId=` | any of `atmMachine.view`, `manage`, `moveArea`, `atmRefLabel.create`, `atmRefLabel.edit` reaching the branch |
| Add, edit or archive a bank of the company-wide catalog (new, 2026-10-28) | `POST /atm/banks`, `PATCH /atm/banks/:code`; read `GET /atm/banks` | `atmBank.create` / `atmBank.edit` at organization scope only (Efficiency and the administrators); any ATM key reads |

- **Every AREA write moves the machine's open register entries with it** — `moveArea`, `PATCH /:id`
  and `reassign-area`, in the same transaction (DEC-4). A name or bank edit by an administrator does
  not flow back into the register.
- **The key must reach the branch it touches** (DEC-29): `moveArea` and label edit need the key over
  the machine's or label's whole branch (or the label/machine inside today's `manage` scope); a label
  create needs `atmRefLabel.create` or `manage` over the branch it is filed in, so a top-bar choice
  that only an unrelated key reaches is refused (review finding F-4) — a `manage` holder whose scope
  reaches no whole branch (department, section, own) still adds labels in the branch they are placed
  in, as before.
- **Navigation:** the Machine Data row's key moves from `atmMachine.manage` to `atmRefLabel.create`
  through `previousPermission` (`seed-navigation.ts`, the `previousIcon` mechanism) — corrected only
  while the stored row still holds the old key. The web route guard accepts any of
  `atmRefLabel.create`, `atmRefLabel.edit`, `atmMachine.moveArea`, `atmMachine.manage`.
- **No role or delegated grant is widened at boot** (lead override O-1). Granting the Operations
  keys to existing roles, and removing `manage` from them, is an administrator's step (register spec
  §12.2); until then a manage-only holder still opens the page by URL through the route guard, but
  the sidebar row now needs `atmRefLabel.create`.

**Since 2026-10-28** (register spec revision 4, DEC-35–DEC-41). The owner: «وبالنسبة لإضافة الماكينات
/atm/data-edit البنوك والمناطق مش مسمعه !! من /atm/register · مع العلم عايز لما يتضاف حاجة هنا
/atm/data-edit تتضاف هنا /atm/register بحيث شغل العمليات ميعطلش ويبقى بتاع الكفاءة والتحقيقات يكمل
بياناتها براحته وبرضو يقدروا يضيفوا مناطق وبنوك (عربي وأنجليزي)».

- **Four tabs, each one table.**
  - «الماكينات».
  - «البنوك»: the company-wide catalog. Any ATM key reads it; only `atmBank.*` at organization
    scope adds or edits.
  - «أسماء البنوك في التشغيل»: the branch's spellings of catalog banks (`NBE FOREX` → NBE). A callout
    lists the bank texts on the branch's machines that map to no bank, each with «ربط ببنك».
  - «المناطق»: each area with its Arabic and English names, the name stored on machines, and where
    it came from. A new area's stored name is the English one — the owner: «الإنجليزي تمام».
  - Every area on an active machine, or on an open or pending register entry, is listed
    automatically: written after each save, plus a boot backfill. A name Operations deleted,
    archived or renamed is never brought back.
- **An add lands in the register.**
  - A machine added here, single or bulk, is recorded as an OPEN register entry dated the add day,
    linked to the machine and flagged «بيانات ناقصة» for Efficiency to complete.
  - A pending entry of that code is received instead, and an open one in this branch is linked.
  - Nothing is recorded, but the machine still works, when the branch has no `EGYCASH-n` code, the
    code is a placeholder, or the bank text maps to no bank.
  - The add is refused (409, nothing written) when the code is active, or has an open register
    period, in another branch. An archived catalog bank is refused too (400).
  - An archived code in this branch is brought back with the form's data.
  - The dialog says each outcome in words.
- **The dialogs read one endpoint,** `GET /atm/ref-labels/options?branchId=`. It returns:
  - the active catalog banks and the branch's mapped spellings, grouped by bank;
  - the branch's areas, whole (the two old 100-row lists cut long lists short and mixed branches);
  - whether the branch is mapped, and the unmapped bank texts.

  Any key of the page that reaches the branch can read it.

### 9a. «مقارنة بملف» — a machines file, compared, then applied (2026-11-01)

«ضرورى جداً اتأكد إن الماكينات دى متضافه على السيستم لفرع المهندسين» — «البنك والكود والأسم
والمنطقة». The owner's list is the old system's machine export («ATM (4).xlsx»: sheet «ATM»,
header «Bank | ID | ATM Name | Area», ~1,840 rows). `/atm/data-edit` → «مقارنة بملف»
(`POST /atm/machines/sync`, `atmMachine.manage` reaching the branch the top bar names):

- **The file** is read by the register import's reader (memory only, capped, one deadline): the
  sheet «ATM», else the first; the header is the first of the opening rows naming the four columns
  (English or Arabic, any order).
- **The comparison** (`plan-machine-sync.ts`), per row against the branch: `add`, `reactivate`
  (archived here), `update` (bank, name or area differ), `same`, `elsewhere` (not working here and
  ACTIVE in another branch — DEC-9 — or holding an OPEN register period there — D6: the bulk add's
  two refusals, so never offered), `invalid` (no code / name / area / bank, a bank the catalog
  does not know, or an archived bank on a new machine) and `duplicate` (the first listing counts);
  plus `extra`, the branch's active machines the file does not list — shown, never deleted.
  Names and areas are compared and written with their spaces folded (a stray space is neither a
  change nor a new area); a bank is compared by the catalog bank it names and written as the
  catalog's label.
- **The apply writes only the comparison the reader saw.** It posts the same file with the
  comparison's `fileSha256` (409 `ATM_MACHINE_SYNC_FILE_CHANGED` otherwise) and `planDigest` — the
  comparison itself, the branch included. The server compares again and writes nothing (409
  `ATM_MACHINE_SYNC_PLAN_CHANGED`) unless it is the same comparison: a machine an operator moved
  after the compare is never put back silently. Then it walks the rows one by one: adds and
  reactivations through the data-edit add (`recordOperationsIntake`, register included, refusals
  reported), edits through the machine edit (`writeMaster`: audited, the area following onto open
  register entries). A row somebody changes WHILE the apply runs is left as they made it
  (`skipped`). The answer is the comparison made again, and the dialog names every code an apply
  could not write and why. The branch move's fence applies, per row.
- **Before using it on Mohandessin:** run «نقل البيانات إلى المهندسين» first — a machine still
  filed under October is `elsewhere` until it moves.

## 10. The boards, one day at a time — and the four tables as files (2026-10-27)

The owner's requests of 2026-10-27 for `/atm/replenishments` and `/atm/maintenance` (and, for the
files, their done pages), each with what was asked and what settled the open points (the owner's
answers in the same conversation):

- **One day at a time.** «هنا يظهر فقط الماكينات اللى المفروض يتغذى أو يتعمله صيانه في اليوم دا مش
  عموماً · وتعمل زرار Toggle يظهر اللى … اليوم اللى بعده أو متجدول في المستقبل عموماً». The boards
  open on TODAY's rows (the Cairo day of the open time — a force date opens at 06:00 of its day, a
  maintenance at its datetime) with the live timer. A switch above the table shows «غدًا»,
  «كل المجدول» (every day after today, tomorrow included) and «أيام سابقة لم تُغلق» (the owner's
  answer for rows left open on an earlier day), each with its count. `?day=` carries the view;
  it is not remembered across visits — the board opens on today, as asked. The board is still
  read whole (D8); the view only picks the rows (`apps/web/src/modules/atm/lib/board-day.ts`).
  **Amended 2026-12-09 (OD-2):** the «أيام سابقة لم تُغلق» view is gone — «مش عايز "أيام سابقة لم
  تُغلق" … متظهرش خلاص» — and the server no longer sends a row of a passed work day (D4). The views
  count by the WORK day, 06:00 → 06:00 Cairo (`atmWorkDayOf`): «اليوم» is the current work day, so a
  row opened at 20:00 is in it until 06:00 the next morning; «غدًا» and «كل المجدول» are the work days
  after it. A link still carrying `?day=earlier` opens on today.
- **Copy columns.** «مش عايز كل الأعمدة تبقي Selectable عايز بس البنك والكود واسم الماكينة وتوقيت
  التغذية». The table is `select-none`; bank, code, name and the schedule time are `select-text`. On
  maintenance the fourth is the service type, not a time: «فى الـ Selection بتاع بيانات الجدول فى
  الأعطال مش عايز التوقيت .. لكن عايز نوع الخدمة يبقى Selectable معاهم» (2026-11-02; it was the
  open time before, the owner's first answer). Chromium then copies a drag across
  rows as exactly those cells, a tab between columns and a line per row; Ctrl+A outside a field
  selects the table's rows the same way (`lib/board-copy.ts`).
- **«Select all» on F8.** «شيل الـ Select all من فوق الجدول … خليها تظهر فقط عند الضغط على F8 …
  بس تختفى لو مدوستش عليها ودوست على اى حاجة تانية». The head's box is drawn only after F8 and goes
  again at the next key or press anywhere but on it — F8 also gives it the focus, and Space or Enter
  on it is using it, so it works without a mouse; the row boxes stay (the owner's answer: «F8 يظهر
  تحديد الكل بس»), and a row's button on a checked row acts on every checked row (the bulk bar went
  in #613). The shared `DataTable` gained `selectAll` (default on) for it
  (`lib/select-all-reveal.ts`). The pending mail page has it too since 2026-11-02 — «في رسائل
  الصيانة /atm/mail-tickets عايزك تزود موضوع الـ Select All من خلال F8» (on 2026-10-28 its box had
  been removed outright); it checks the rows on screen only, never one a filter hides.
- **Sort and reset.** Every text column sorts in the browser — the board is whole — through the
  shared `table-sort` (`?sort=`, remembered) and `sort-rows` (moved from Fleet to `shared/lib`, as
  `table-sort` was); the server's order breaks ties. On the two open boards the area decides first
  (the next item), and a column orders the rows inside each area. One red reset, the ATM machine
  list's, clears the bank and area filters; the day view is not a filter and stays, the Fleet day
  boards' rule. Excel and PDF are offered once the rows on screen are the answer — never while the
  board loads, fails or settles a bank change.
- **Grouped by area.** «عايز كمان إن التغذيات والأعطال يبقي معمولها Group by المناطق + Sorting
  بالمناطق بردو · يعني كل منطقة تظهر اعطالها وتغذياتها تحت بعض + بترتيب ابجدى للمناطق» (2026-11-02).
  On `/atm/replenishments` and `/atm/maintenance` each area's rows sit together under a line that
  names the area and counts its rows; the name sticks to the start edge, so it stays in view when
  a board wider than the screen scrolls sideways. The areas run in alphabetical order
  (`localeCompare` 'ar', so «أ» and «إ» read as «ا»): Arabic names first, then Latin ones A → Z, a
  capital beside its small letter. A row with no area goes last under «بدون منطقة». An area is its
  name with the spaces folded — trimmed, as the filters treat it, and inner runs of spaces as one,
  as the machine-file compare treats it — so « الدقي » and «الدقي», or «EL  MAHALA» and «EL MAHALA»,
  are one group. Nothing else is folded: «Mohndessen» and «MOHNDESSEN» stay two groups (EG-6), side
  by side. The area's
  arrow is always lit and first: a click turns the areas round (ي → أ) and the next turns them
  back; it never lets go. A click on any other column orders the rows inside each area, by the
  usual rule, and the head numbers the two arrows 1 and 2. `?sort=` holds only the reader's
  choice: the areas appear in it only while they run backwards. The lines take no part in a copy,
  a selection or the export, and the Excel and PDF carry the rows in the same order. The done pages
  are not grouped. The shared `DataTable` gained `group` for it
  (`apps/web/src/modules/atm/lib/area-groups.ts`).
- **The page's row beside the title.** «عايز تطلع الصف بتاع الـ Form يبقي بجانب العنوان عشان نستفيد
  بالمساحة (واعمل الحركة دي في كل الصفحات بتاعت ATM)» (2026-11-02). `PageHeader` gained a
  `toolbar` slot: from `lg` the page's row sits on the title's line, between the title (and its
  figures) and the actions — in that DOM order, so the Tab key follows the screen — takes the width
  left and wraps inside itself; it never narrows below 24rem — a header with wide figures and
  actions (the settlement plan) wraps instead: the actions take a line of their own, and the row
  too if 24rem still does not fit beside the title. Below `lg` it stacks under the title as
  before. Moved: the boards' form
  and filters, the mail pages' filter rows, the done pages' range and files, the daily report's
  date, control's day and tabs, the plan's bank, day and manage buttons, preparation's day, bank
  and find field, the layouts' filters, data-edit's tabs. Left where they were: the machine list's
  and the register's filter bars (they are the table's own filters, over server-paged data), the
  map's bar, and the import pages' upload cards.
- **A filter list under every column.** «في كل الصفحات بردو عايزك تعمل فلتر لكل الجدول فوق الجدول …
  بس الفلتر اللى فوق الجدول يتفلتر مع الفلتر اللى فوق», asked which kind: «فلتر لكل عمود», and then
  «لأ عايز الفلتر الكبير اللى فوق الجداول يكون Drop Down بـ Multi select» (2026-11-02). A row under
  the table's head (`DataTable` `columnFilters`, or `ColumnFilterSelect` in a table built by hand),
  one multi-pick drop-down per text column, the way the bank and area filters above are
  (`shared/lib/column-filter.ts`):
  - a column's list holds the values its cells SHOW, each once — trimmed, inner spaces one — sorted
    as the reader reads (`columnSortKey`: Arabic collation, a number with its digit groups closed
    up, a date year first, a time on the 24-hour clock; a column may put something first —
    `ColumnOrderOf`: the run column sorts by the run's number, «التغذية الأولى / الثانية /
    الثالثة», which the alphabet reads first, third, second), an empty cell — blank or «—» — as one
    «(فارغ)» entry, last;
  - the list is made from the rows the OTHER columns' picks keep, as a sheet's own filter is, so it
    never offers a value that would empty the table; a value still picked that no row holds any
    more (a filter above moved on) is listed first, to be seen and dropped. It is a snapshot taken
    at the opening and at each pick: a refetch while it is open (preparation and control poll every
    minute) reaches it on the next pick or the next opening;
  - a column's picks keep the rows whose cell is any of them; the columns add up with each other
    and with the filters above;
  - the list's search finds values as the box typed into did (`columnSearchMatches`: Arabic or
    Latin digits, any hamza form, several words in any order, a date's «/» and a time's «:» kept —
    «2/11» never finds 21/10; a search of punctuation only searches nothing), and «كل النتائج» — or
    Enter — ticks every value found, and unticks them when all are ticked: «704» then Enter ticks
    every code holding 704 that the column shows at that moment (a row arriving later with another
    such code is not among the picks); a screen reader hears how many were ticked or unticked;
  - Tab is led by hand through a floating list — the panel sits at the page's end: from the trigger
    into the panel, through its own controls (the search, «كل النتائج», the clear button; the options
    are the arrows'), and out at either end, the list closing and the focus going on from the
    trigger. A trigger half scrolled past its table's edge is brought into sight when its list
    opens; a list whose trigger scrolls out of sight closes;
  - the list is made only when it is opened (`MultiSelect` `loadOptions`): a board re-renders every
    second for its timers. It opens over the page (`floating`: a portal fixed to the trigger, below
    it or above it, following it on a scroll), so the table's scrolling box never cuts it off, and
    the control fills its column without sizing it.

  The PAGE filters, before it counts, groups, selects, sorts or exports: on the boards the day
  buttons' counts and the area lines follow the picks, a selection never covers a row they hide,
  and a statement names them on its filter line («الكود: «70493، 70492»»). The page's reset clears
  them; an empty table says «لا توجد سطور تطابق فلاتر الأعمدة». They live in the page's state — not
  the address, not remembered — so a narrowing made for a moment never hides rows on tomorrow's
  visit. On: both boards, both done pages, both mail pages, the plan's lines, preparation,
  control's data tab, the layouts, the daily report (its totals follow the picks) and data-edit's
  bank tab. Not on the server-paged tables (the machine list, the register, data-edit's machines
  and labels tabs): a browser list there would know one page only — those keep their server
  filters.
- **The «الوردية» box.** «يكون في Check Box بجانب عنوان المجال اسمة مثلاً شيفت. الطبيعي بتاعه انه
  يبقي متعلم ودا اللى هينفذ الحالي … بس لو شيلت من عليه الـ Check يغير القائد للى معمول عليهم Select
  فقط». Beside the leader label in both edit dialogs, ticked on open. `cascadeLeader` on the edit
  requests: the single edit defaults to true (the legacy cascade, unchanged — on replenishment still
  not when the open time moves in the same submit), the bulk edit to false (the legacy asymmetry).
  Ticked on a checked set it now ALSO carries the leader over each checked row's area and shift (the
  owner's answer), one cascade per distinct group; unticked, the leader is written on the rows in
  the dialog only.
- **Excel and PDF on the four tables.** «عايز إنه يقدر يخرج الجدول في شكل Excel و PDF مكتوب فوقه عنوان
  بيان "تغذية/صيانة" ماكينات الصراف الآلي "عن يوم/عن الفترة من إلي"». The table as it stands — the
  day view, the filters and the reader's order applied — under «بيان تغذية/صيانة ماكينات الصراف الآلي
  عن يوم …» or «… عن الفترة من … إلى …» (the board's day or the days its rows span; on a done page
  the closed range). The workbook is the app's own writer (`fleet-xlsx`, which gained an optional
  title row), the PDF the company's report form under «إدارة الصراف الآلي» with the filters in force
  printed under the title; the buttons are the IT registers'. The done pages now read their range
  WHOLE, as the boards do: they asked for one page of a hundred and had no pager.

