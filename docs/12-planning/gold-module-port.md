# Gold & Precious-Metals Vault — module port

**Status:** delivered · **Source:** the standalone `egycashcompany-ops/gold` system (MERN, Arabic
RTL) · **Target:** ECMS module `gold`

> **On the module id.** [Module Hierarchy](../01-business/module-hierarchy.md) reserved `gold-vault`
> as a placeholder. The delivered id is **`gold`**, because the platform's page-registry contract
> (`PAGE_ID_PATTERN`) requires a page id to read `<moduleId>.<slug>` with no hyphen in the module
> part — a hyphenated module could not declare pages at all. Changing that pattern is a platform
> contract change and not something a module port should make on its way past. The hierarchy
> document has been updated to the delivered id.

This document records what was carried across, what was dropped, and — the part worth reading —
the three places where the module was deliberately changed. It is a PORT record, not a design: the
gold system's business rules are the specification, and where this document and the code disagree
with the original system, the original system is the bug report.

---

## 1. The rule the port was executed under

> Take the Gold module as it is and put it inside ECMS with as little change as possible. Do not
> redesign it and do not rewrite it. Integrate exactly three things: the crew leader and vehicle on
> a receiving receipt, the vault custodians, and the branches. Keep the UI; the theme may change.

So: **behaviour is preserved, scaffolding is replaced.** Numbering formats, the draft → confirm →
revert lifecycle, drawer counters, the closing-balance arithmetic and every Arabic error message
are the gold system's. Auth, RBAC, navigation, audit, data scoping, validation and the HTTP shape
are now the platform's, because that is what "part of ECMS" means.

---

## 2. The three integrations

| # | Was (gold) | Is (ECMS) | Where |
| --- | --- | --- | --- |
| 1 | `teamLeader`, `vehicleNumber` — free text typed on the receipt | `teamLeaderEmployeeId` → an ECMS employee; `vehicleId` → an ECMS **Fleet** vehicle | `receiving-receipt.model.ts`, `shared/ecms-refs.ts`, `fleet-boundary.ts` |
| 2 | `supervisor1` / `supervisor2` — names picked from a gold-owned `supervisors` collection | `supervisor1EmployeeId` / `supervisor2EmployeeId` → ECMS employees, on receiving, delivery **and** transfers | `shared/ecms-refs.ts` |
| 3 | a gold-owned `branches` collection with its own admin screen | `branchId` → an ECMS organization branch; visibility is the platform's branch data scope | `shared/ecms-refs.ts`, every repository's `branchField` |

Two properties hold for all three:

- **id + snapshot, written together.** Every reference stores the id AND the display value at write
  time (`teamLeaderName`, `supervisor1Name`, `vehicleNumber`). This is not a cache. A receipt is a
  printed document; the copy in the filing cabinet must keep saying what it said after somebody is
  renamed or a car is sold. The id is the link, the snapshot is the record.
- **A reference is proved, not trusted.** A non-null employee id that HR cannot answer for, or one
  belonging to somebody who has left, is refused (`400`), as is a vehicle id Fleet does not know.
  Clearing a field with `null` is always allowed — a draft is saved from whatever the operator has
  so far, and that stays true.

**How each module is reached, without a cross-module import:**

- Employees → `platform/directory`, the sanctioned seam (the same one Fleet and Operations use).
- Vehicles → `modules/gold/fleet-boundary.ts`, a single read-only re-export file, exactly the
  precedent `modules/operations/fleet-boundary.ts` set. Gold never writes a Fleet collection.
- Branches → `platform/organization`.
- On the client, all three are ordinary calls to published endpoints (`/hr/employees`,
  `/fleet/vehicles`, `/platform/organization/branches`) from the module's own `api/` layer.

### Branch-on-create

`resolveCreateBranchId` is the gold rule (`utils/branchScope.js`) reading ECMS branches instead of
its own collection, and it is kept because it is a business rule, not plumbing:

- the creating user's branch, when they have one;
- otherwise: no branches at all → `null` (single-branch install); exactly one → that one;
- more than one and no placement → refuse and say so.

---

## 3. What was NOT carried across, and why

| Dropped | Reason |
| --- | --- |
| `users`, `roles` | The platform owns identity and RBAC. The gold role catalog is expressed as the permissions in `gold.module.ts`. |
| `audit_logs` | Every mutation writes to the platform audit trail, which has its own screens. Two verbs were added to the platform's vocabulary — `deliver` and `revert` — because `receive` and `transfer` already said the rest. |
| `notifications` | Platform notifications. Nothing in the gold system ever created a notification row. |
| `branches`, `supervisors` | Integrations 2 and 3. |
| `ReceivingReceipt.supervisors[]` | Declared in the schema and never written by any code path. Carrying it forward would document a capability the business never had — and a second free-text custodian list is exactly what integration 2 removes. |
| The customer **PORTAL** (`portal_users`, `/portal/login`, the portal app) | See §6. |

---

## 4. Shape of the port

```
apps/api/src/modules/gold/
├── gold.module.ts          the manifest — permissions, pages, routes, collections
├── gold.mappers.ts         doc → DTO, with a per-page label bag (no N+1 name lookups)
├── fleet-boundary.ts       the ONE read-only door to Fleet (integration 1)
├── shared/
│   ├── drawer-numbering.ts the numbering engine, ported verbatim (+ its original tests)
│   ├── drawer-counters.ts  recount-from-bars, never increment
│   ├── document-number.ts  R/D/T <YYYYMMDD><nn>, with a retry the original lacked
│   ├── ecms-refs.ts        the three integrations
│   ├── labels.ts           page-at-a-time display-name resolution
│   └── scope-clause.ts     the caller's data scope, for the aggregation-only reads
├── companies/ representatives/ floors/ vaults/ bars/
└── receiving/ delivery/ transfers/ keys/ dashboard/ reports/ signed-papers/
```

Collections, all `gold_`-prefixed: `companies`, `representatives`, `floors`, `vaults`, `drawers`,
`bars`, `receiving_receipts`, `delivery_receipts`, `transfers`, `key_handovers`, `signed_papers` (§10).

### Permissions

The gold `PERMISSION_CATALOG`, resource by resource, in ECMS's vocabulary. Its `branches`, `users`,
`roles` and `audit` groups are absent because ECMS owns those surfaces.

| Resource | Grants |
| --- | --- |
| `goldReport` | `view` (the dashboard **and** the printed statements — one grant, as gold's `view_reports` was) + `fileSigned` (§10) |
| `goldVault` | `view` `create` `edit` `delete` (floors ride these) |
| `goldBar` | `view` `edit` — no create/delete: a bar is born from a receipt and leaves through a delivery |
| `goldReceiving` | `view` `create` `edit` `print` + `confirm` `revert` `import` |
| `goldDelivery` | `view` `create` `edit` `print` + `confirm` `revert` |
| `goldTransfer` | `view` `create` `edit` `print` + `confirm` `revert` |
| `goldKey` | `view` `create` `delete` `print` + `return` |
| `goldCompany` | `view` `create` `edit` `delete` |
| `goldRepresentative` | `view` `create` `edit` `delete` |

`goldReceiving.import` gates the spreadsheet control and has no endpoint of its own — the parsing
happens in the browser and the rows arrive as ordinary lines, exactly as in the gold system.

---

## 5. Behaviour-preserving changes worth naming

These are the only places where the ported code does something the original did not, and each is
the original rule being *made to hold* rather than being changed:

1. **Document numbers retry on collision.** The gold system derived `nn` from a count and inserted,
   so two operators saving in the same second produced the same number. The unique index now
   catches it and the caller retries with the next number. Same format, same rule — it just holds.
2. **References are validated** (§2). Free text validated nothing because there was nothing to
   validate against.
3. **Writes carry a version** (`__v`), the platform's optimistic-concurrency convention, so two
   people cannot approve the same draft twice.
4. **`print` is a grant.** The gold catalog declared print actions for these screens; the routes now
   enforce them, and the print endpoint still logs the count and the timestamp.
5. **The company logo** moves from Cloudinary to the platform Files service (`logoFileId`). Storing
   the URL of a file service ECMS does not use would have carried a second file stack into the
   platform.

Everything else — every message, every threshold, every refusal — is the gold code's.

---

## 6. The customer portal — deferred once, then built on platform identities

The gold system ships a second application for **customers**: `portal_users` with their own password
hash, their own JWT, their own login screen and a read-only view of their company's bars and
receipts.

It was left out of the first pass, and that was a decision rather than an omission: bringing it
across as-is would have stood up a second authentication system beside the platform's — precisely
what "make the Gold module part of ECMS from an auth/RBAC point of view" rules out. The owner then
settled the two questions that were blocking it: portal users are **external identities, not
employees**, and the portal is **read-only**.

It is now built, and the shape is recorded in
[ADR-027](../03-decisions/ADR-027-external-identities.md). In one paragraph: a customer is an
ordinary ECMS account with `employeeId: null` and an `externalSubject` naming the gold company they
belong to — same login, same argon2id, same lockout, same sessions, same audit. The platform
confines external accounts, before authorization and by default-deny, to their own `/auth`
self-service plus one GET-only surface their module registers. Which customer's data they see is the
module's own question, answered by a branded `PortalCompany` that only one middleware can mint.

### What the customer receives, and what gold used to send

gold's portal read the same `.lean()` documents the staff screens did, so it handed customers rather
more than they ever looked at. The ported DTOs are allow-lists in their own contracts file, and a
spec asserts the following stay out of it:

| Field gold sent | Why it is not on this surface |
| --- | --- |
| `supervisor1`, `supervisor2` | EGYCASH's own vault custodians, by name |
| `teamLeader`, `vehicleId` / plate | our transport crew and our vehicles |
| `notes` | the vault's internal remarks on the customer's document |
| `createdBy`, `printCount`, `branchId` | bookkeeping about how *we* handled the paper |
| `history[]` on every bar | the staff who moved it, and when |
| counterparty delegates on a transfer | another customer's people |

Nothing a customer actually looked at is lost. The delegate register still carries the national ids
gold showed, because those are the customer's own people, registered with us by them.

### Two deliberate differences from gold, both signed off

- **Confirmed documents only.** gold's portal listed drafts and counted them in the overview tiles.
  A draft is work the vault has not committed to, and a customer counting it as theirs is counting
  metal that has not moved.
- **The two monthly reports still cover funds only.** That restriction lives in ported report logic
  this work is not allowed to edit, so a customer registered as a company or an institution is told
  why rather than shown an empty table.

**Nothing else from the gold system was left out.**

---

## 7. Front end

`apps/web/src/modules/gold/` — the eleven screens the gold sidebar had, minus the four ECMS already
owns (users, roles, branches, audit log). Same layouts, same flows, same Arabic wording; restyled
to the ECMS theme (slate + brand, light/dark, RTL logical utilities) and rebuilt on the shared UI
kit.

Two things are deliberately **not** re-themed:

- **The printed documents.** Receipts, the drawer-inventory minutes (محضر جرد درج) and the monthly
  statements keep the EGYCASH letterhead, the company indigo and the signature blocks exactly as
  they were. These are company records, not application chrome.
- **The vault board's fill colours.** Grey → green → yellow → orange → red is a state signal: a
  drawer over its limit has to look wrong in either theme.

### New client dependencies

| Package | Why |
| --- | --- |
| `recharts` | The dashboard IS its charts, and ECMS had no charting library. |

That is the whole list — one package.

### The bulk import is CSV, not XLSX

The gold system read `.xlsx` through SheetJS. The npm mirror of that library is frozen at 0.18.5
and carries two unfixed advisories (prototype pollution, ReDoS), so carrying it across would have
added a known-vulnerable dependency to the platform for one screen's convenience. **Decision: the
import reads CSV**, through a parser written in the module
(`components/receiving-import.ts`, ~150 lines, no dependency).

Nothing about the feature is lost. The intake was always ONE sheet of flat rows — which is exactly
what CSV is — and the parser keeps every behaviour the original had: the same fuzzy bilingual column
matching, the same "a row counts when it has a serial or a weight" rule, and the same
report-what-could-not-be-matched discipline for vault and drawer. It also handles what real files
from customers' accountants actually contain and SheetJS was papering over:

- the separator Excel chose — comma, semicolon (most Arab and European locales) or tab, detected
  from the header rather than assumed;
- RFC 4180 quoting: fields carrying the delimiter, a line break, or a doubled `""`;
- CRLF endings and the UTF-8 byte-order mark a spreadsheet export writes before the first header,
  which otherwise becomes part of that column's name and stops it matching.

Operators save the sheet as CSV; the file picker accepts `.csv` and the empty-file message says so.
Covered by `receiving-import.spec.ts` (14 cases).

---

## 8. Verification

- `apps/api/src/modules/gold/shared/drawer-numbering.spec.ts` — the gold system's own numbering
  tests, carried across.
- `apps/web/src/modules/gold/components/receiving-import.spec.ts` — the CSV intake: separators,
  quoting, the BOM, Arabic and English headers, and the row-keeping rule.
- `apps/api/tests/integration/gold.spec.ts` — the lifecycle end to end: draft → confirm → revert for
  all three documents, drawer re-counts, serial uniqueness, the reshape/regenerate guards, one key
  per drawer, the three integrations (including refusing a reference that is not a real ECMS
  record), branch scoping, and RBAC.

### Fidelity audit

The port was written in one pass and its integration suite cannot run outside CI, so the finished
module was audited against the gold sources file by file: seven slices (receiving, delivery and
transfers, vaults, bars/people/keys, reports and dashboard, endpoint-and-field wiring, and the
front end screen by screen), each one asked to find behaviour the port had changed, and each
finding then given to a second reader whose job was to refute it. Only a finding that survived
refutation — with a quoted gold line and a quoted port line — counted.

Thirty-nine differences were raised and twenty-eight were refuted as unreachable, dead in gold, or
already on the approved list above. The eleven that survived are fixed in this branch:

| What differed | Fix |
| --- | --- |
| The delegate dropdowns in all three editors asked for `pageSize: 200`; gold's backend clamped that to 100, ECMS's pagination schema rejects it — so the delegate could never be selected and no printed document carried a signatory. | Ask for 100, the platform maximum, which is what gold received after its own clamp. |
| Delivery and transfer `confirm`/`revert` moved the bars before the version-guarded header write, so a stale version could leave bars moved under an unchanged header with the drawers never re-counted. Gold's `save()` could not fail, so its loop was never half-applied. | Claim the header first; the bar writes and the re-count stay on one success path. (Receiving keeps gold's order deliberately — there the second write is `insertMany`, which really can fail on a serial race, and the stale-version path is unreachable.) |
| `GET /gold/drawers/:id` returned at most 100 bars, silently truncating the drawer dialog's count, its owner chips and the printed جرد الدرج sheet. Nothing bounds how many bars a drawer holds. | An unpaginated `findInDrawer` read, as gold's `getDrawer` did. |
| An emptied phone, e-mail, note, national id, job title or vault description was sent as `undefined` on update, which omits the key — so the field could no longer be cleared. | Blanks travel as `null` on the update path, `undefined` only on create. |
| The vault list tie-break became `_id` ascending instead of gold's `createdAt: -1`, and ties are ordinary because `order` defaults to the vault count. | `listInGoldOrder` — `{ order: 1, createdAt: -1, _id: 1 }` — for the default listing. |
| The key register resolved the drawer and the delegate one row at a time, 2N queries where gold used one populate pass. | Batched `drawerCells` / `representativeContacts` beside the existing helpers. |
| The dashboard's four charts lost click-a-legend-entry-to-hide, the two doughnuts lost their in-slice percentages, and the company picker no longer remembered the selection between visits. | All three restored, the selection under the `ecms.` localStorage prefix the platform already uses. |
| Drawer cells on the board printed bare numbers — no «جم», no «سبيكة», and no «بدون حد» line on a drawer without a weight limit. | Units and the no-limit line restored from the existing catalogue keys. |
| The drawer-audit minutes printed «ادارة الخزينة — خزينة المعادن الثمينة» on one line; gold gave the department its own line. | `letterhead` takes a list of subtitle lines. |

The refutations are as much a part of the record as the fixes: dropped payload fields nothing
rendered, dead endpoints no screen called, gold query parameters no caller could send, and the
soft-delete/validation idioms that are the platform's by design, all stay as they are.

---

## 9. The custody indexes (2026-12-13)

Three unique indexes carry the two custody rules into the database: a drawer's cell and its
printed number are each unique **within its vault**, and a drawer's key is out to **one** delegate at
a time. Gold has no index step of its own, so they reach production only through the pre-deploy
`db:sync-indexes` (`shared/base/index-sync.ts`), which builds a missing index by name, reports a
same-named one that differs, and never drops.

**What production showed.** Every deploy's sync refused all three as first declared — `ux_cell`
`{vaultId,row,col}`, `ux_number` `{vaultId,number}`, `ux_active_key_per_drawer` `{drawerId}` partial
on `{isDeleted:false,status:'active'}` — so none of them has ever existed there, and the rules were
held by the code alone (the vault's version gate around regenerate/reshape; the key service's
check-then-insert). The rows it named have ids minted on 2026-06-24 07:48:43 and 2026-07-07
07:40:36 / 07:42:15, before this module (2026-08-19) or this repository (2026-07-08) existed: no
ECMS code wrote them. The groups' shape — a cell shared by five rows, three of one second; a number
by exactly two; one group of live keys, all of the drawers' second — is reproduced exactly by rows
that carry no `vaultId` / `drawerId` at all (three vault grids loaded in one second with numbering
continued across them, two laid out again on 07-07): a unique index takes a missing field for null
and reads every such row as part of one vault, or one drawer, called null. With real `vaultId`s a
cell would hold two rows, and three rows of one load in one cell is a layout the numbering engine
cannot produce. It is an inference from ids in a log; nobody has looked at the rows. The log fits a
second reading as well: rows that share **one string value** as their `vaultId` (the vault's id
written as 24 hex digits, as an export or a copy between systems can leave it) — and keys one
string `drawerId` — collide on the old definitions in exactly the same way. Those would be real
duplicates inside one vault that no ECMS read can see (every read asks for an ObjectId). The log
cannot tell the two apart (it never prints key values); only the rows, and the boot report below,
can.

**What changed.**

| Before | Now | Why |
| --- | --- | --- |
| `ux_cell`, `ux_number` over every row | `ux_vault_cell`, `ux_vault_number`, partial on `{ vaultId: { $gte: <smallest ObjectId> } }` | The rule is "within its vault"; this covers exactly the rows a vault read can return (`findForVault` asks for one vault by id) and nothing else is filtered out — not `isDeleted`, which no drawer read looks at. |
| `ux_active_key_per_drawer` | `ux_drawer_active_key`, the same plus `drawerId: { $gte: <smallest ObjectId> }` | Exactly the set the service's check reads (`findActiveForDrawer`). |
| A second handover racing the first got the platform's bare 409 | It gets gold's own «هذا المفتاح مُسلّم بالفعل إلى …», naming the holder | The index refuses the race; the service answers it as its check would have. |

- **`$gte` of the smallest ObjectId** matches every ObjectId and nothing else (type bracketing). It is
  used instead of `$type: 'objectId'` because the server proves a plain `{ vaultId: <id> }` implies
  it, so the board, the count and the key check read the indexes unchanged — on 8.0.4 even a
  restated `$type` query sorted the board in memory (`shared/reference-filter.ts`).
- **New names, not new definitions under the old ones**, because the sync builds by name and never
  rewrites: wherever the old ones were built (a development database, any copy with clean data), a
  changed definition under the old name would be reported as drift forever and never built. The
  new ones build beside the old (stricter, harmless, droppable by hand). Production has neither old
  name, so nothing is left behind there.
- **No data was changed.** If the rows carry no reference, or name it by a string, the next deploy
  builds all three over them — the new filters cover an ObjectId only, so the deploy step's warning
  goes quiet in both readings. If some are real duplicates holding the vault as an ObjectId, the new
  ones are refused too and named.
- **The boot report** (`gold-integrity.ts`, started from `server.ts`, read-only, every boot) is what
  tells the readings apart. Per rule it logs:
  - the rows the rule does not cover — drawers with no ObjectId `vaultId`, live keys with no
    ObjectId `drawerId` — split by the reference's BSON type (`missing`, `null`, `string`, other);
    for strings, how many distinct values, how many are shaped like an id and how many are the id of
    a stored vault (a stored drawer, for keys), with up to five of those ids; their creation seconds;
    the field names they carry that ECMS does not declare; and what still points at them;
  - every group that breaks a rule, grouped as a unique index would group it except that an ObjectId
    and its own hex string are one reference — split into the groups the index is refused over (two
    or more rows hold the ObjectId) and the groups it does not see and builds over (the rest name
    the reference by a string), each with its rows' ids, creation times, bars inside, bar
    placements, live keys and receiving lines;
  - drawers of a vault no screen shows; live keys on a drawer that is gone; which of the three
    indexes exist.

  Ids, counts, BSON type names and field names only — never a number, a cell, a label, or a string
  reference that is not shaped like an id. A clean database logs one line, `gold integrity: done`.
- **What «points at it» proves.** References are counted through ECMS's own field names only (a
  bar's `currentDrawerId` and `history.toDrawerId`, a receiving line's `drawerId`, a key's
  `drawerId`), holding the drawer's id as an ObjectId or as its hex string. A zero is evidence
  about those names and those two forms, and about nothing else: a reference under a field name ECMS
  does not declare is not counted (`undeclaredFields` names such fields on the drawers and keys).

**How to read the next deploy's boot log.**

| The boot report says | What the rows are |
| --- | --- |
| `drawers with no ObjectId vault reference`, `referenceTypes: { missing: … }`, and the same for keys; nothing else | The first reading: rows no ECMS read reaches. |
| also `drawers naming a stored vault by its id as a string`, `drawers sharing a cell … the vault named by a string id` (and number, and keys) | The second reading: real duplicates inside a vault, which the new indexes built over. Each group needs a decision from its ids and references. |
| `drawers sharing a cell of one vault — ux_vault_cell cannot be built …` (or number, or keys) | Real duplicates holding the vault as an ObjectId; the index stays missing until they are resolved. |

**What the boot log said (2026-12-13 to 2026-12-23, unchanged).** The first reading: 250 of 340
drawers have no `vaultId` and all 92 live keys have no `drawerId` (`missing`, none a string), nothing
names them under an ECMS field, and all three indexes are built. They carry the old standalone gold
system's own field names instead — `vault` and `branch` on the drawers; `vault`, `drawer`, `branch`,
`company`, `representative`, `handedOverBy` and `returnedBy` on the keys — from loads on 2026-06-24
(170 drawers, 91 keys), 2026-07-07 (40 and 40 drawers) and 2026-07-09 (one key).

**The comparison with today's vaults (2026-12-23).** The owner chooses between linking those rows and
archiving them; `gold-legacy-rows.ts` (started from `server.ts` beside the integrity report, read
only, every boot while any such row is left) logs what the choice turns on, as `gold legacy:` lines:

| Line | What it says |
| --- | --- |
| `old drawers, by the vault they name` | Per vault id: whether it is a stored, live vault; its rows by the old system's own `isDeleted`, and those lacking a field ECMS requires; the loads they came in and how many a later load holds again. `ifLinked` puts them in the vault newest first, as `ux_vault_cell` / `ux_vault_number` would: how many are taken, how many refused, and the live keys on the refused. `itsDrawersToday`, `otherVaultsToday` and `otherOldVaults` count the drawers that are already there, in another vault of today, or in another old one. |
| `a vault of today` | Per ECMS vault: its layout's cells, its own drawers and keys out, and the old ones naming it. |
| `old keys` | What the live ones name in `drawer` (an old drawer, one of today's, nothing stored); drawers with several live old keys; how many have the same drawer today, and whether its key is already out; whether their vault, company, delegate and branch are still in ECMS. |
| `fields holding an old drawer’s or key’s id` | Every field of every `gold_` collection, **under any name** and whether or not ECMS has a model for it, that holds one of those ids, as an ObjectId or a hex string; rows still in use apart from the rest. This is what the integrity report's zero could not say. |
| `gold collections` | Rows per collection, those minted before this module existed, and the undeclared fields they carry. |

- **The same drawer** is the same vault and the same **number**: a reshape moves a drawer to another
  cell and keeps its number, so matching by cell would lose every drawer of a reshaped vault. Cells
  are counted beside the numbers because the index holds them too, from 0 as ECMS counts them;
  `rowsCountFrom` / `colsCountFrom` say where the old rows count from.
- **Ids, counts, times, type names, field names and collection names only**, as above. Field names
  are logged as values and nothing is called `keys`: the logger blanks fields by name
  (`PII_REDACTION_PATHS`), and would have blanked those counts.
- Each collection is read up to 20,000 rows (`readOver` says when it stopped short). When no such row
  is left it logs nothing, and the file can go. Tested by `tests/integration/gold-legacy-rows.spec.ts`
  on mongod 7.0.24 and 8.0.4.

**Left for the owner** — decisions this change does not take:

- what to do with drawers in no vault and keys on no drawer once the report has shown them. No
  vault board shows them, but the dashboard's and the Keys page's drawer totals count them, and the
  Keys page lists the keys as out — for any reader whose scope reaches their branch — where they
  can be returned or removed;
- if any name their vault or drawer by a string: whether they are that vault's drawers and that
  drawer's keys. None of the vault board, the key check or the new indexes sees them, so such a
  drawer's key can be handed over a second time today;
- any real duplicate the report names;
- whether regenerating or deleting a vault should be refused while one of its drawers' keys is out.
  Today it deletes the drawers and leaves the keys out on drawers that no longer exist, so the same
  physical drawer can have its key handed over a second time.

Proven on mongod 7.0.24 and 8.0.4 by `tests/integration/gold-drawer-key-indexes.spec.ts`, and pinned
without a database by `src/modules/gold/gold-indexes.spec.ts`.

---

## 10. Signed papers (the owner, 2026-12-13)

A printed gold paper is signed by hand, and its signed copy is filed beside the record it belongs to:
a photo (JPEG, PNG, WebP) or a PDF, up to 10 MB. The upload button turns into the stamp «موقّع», which
opens the copy.

`gold_signed_papers` holds one row per paper — `kind`, `ref`, the file's id and name, who filed it and
when, and the paper's own branch. Files owns the bytes and keeps every replaced version. The index is
`ix_kind_ref {kind,ref}`.

| Kind | `ref` | Read | File | Withdraw |
| --- | --- | --- | --- | --- |
| `receiving` | the receipt's id | `goldReceiving.view` | `goldReceiving.print` | `goldReceiving.edit` |
| `delivery` | the receipt's id | `goldDelivery.view` | `goldDelivery.print` | `goldDelivery.edit` |
| `transfer` | the transfer's id | `goldTransfer.view` | `goldTransfer.print` | `goldTransfer.edit` |
| `controlReport` | `<metal>-<year>-<month>` | `goldReport.view` | `goldReport.fileSigned` | `goldReport.fileSigned` |

`goldReport.fileSigned` is new, and no existing role is given it by the update. The key slip and a drawer's audit
minutes are signed too; they wait for the redesign of their own screens.

---

## 11. The two looks, and the banks' marks (2026-12-26)

The dashboard, bars, receiving, delivery, transfers, owners, representatives, reports and portal
accounts wear the new «paper» look: `gold-paper-theme.css`, laid over `gold-theme.css` where
`GoldThemeScope` stamps `data-gold-look="paper"`. The vaults, their settings, the keys and the
customer portal keep the navy look unchanged until the redesign of the first three is approved; their
paths are `NAVY_SCREENS` in `GoldThemeScope.tsx`.

An owner with no logo of its own uploaded, whose name is a bank's, shows that bank's mark
(`lib/bank-logos.ts`, `public/bank-logos/`). There are 36, taken from the
banks' own sites, their apps' store pages and Wikimedia. MIDBank's is missing: its site could not be
read over a verified connection. They are the banks' trademarks, used only to tell owners apart.
