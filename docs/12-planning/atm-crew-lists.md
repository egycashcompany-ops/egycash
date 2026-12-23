# ATM sectors, lines and types, and October's own crew board — implementation spec

**Status:** built 2026-12-22, as written here; what the build adds is in [§12](#12-as-built).
Revision 2 followed the review in [§11](#11-review). It extends the ATM crew board
([atm-crew-board.md](atm-crew-board.md), "the board doc" below) and changes three of its rules, listed
in [§9](#9-what-this-changes-in-the-board-doc). Only ATM's crew screens change; the cash-transfer (CIT)
boards do not.

## 1. The owner's words

He sent seven workbooks, one per branch, each naming that branch's sectors and the lines inside them.

| ID | Words (verbatim) | What it means here |
| --- | --- | --- |
| L-1 | «عاوز بيدج اقدر اعدل او اضيف او الغى تفعيل قطاع او اتجاه او النوع» | One page to add, edit and stop a sector, a line and a type. |
| L-2 | «وعاوز اقدر اعمل قطاع واضيف جوا القطاع كذا خط» | A sector holds lines. |
| L-3 | «عشان لما افتح ل ناس الفروع كل واحد وفرعه واللى يقدر يستخدمه اقدر اظبطها» | A sector belongs to a branch. A branch's people see and use only their own. |
| L-4 | «كل شيت من دول فى الاتجاه اللى هوا الخط و اسم القطاع اللى يعتبر الفرع» | «الاتجاه» on the board is a line («خط») of the row's sector. |
| L-5 | «دا كله خاص بتشغيلة الatm» | Nothing here may change cash transfer. |
| L-6 | «أكتوبر لوحده» | Asked whether October's sector shows on Mohandessin's board or on one of its own: its own. |

L-6 answered the first of five questions. The other four were put to him with a proposal each, he
answered none of them, and he was told the work goes on with the proposals:

- **L-7** ATM gets its own list of types, starting as a copy of today's, so that stopping a type for ATM
  does not stop it for cash transfer.
- **L-8** «الاتجاه» is picked from the sector's lines, no longer typed by hand.
- **L-9** What sits under the grey band of the Mohandessin sheet (Forex, maintenance, the card centre)
  are ordinary lines of their sector.
- **L-10** Spelling is his to correct on the page.

The workbooks are the owner's data. No line name of theirs is committed, seeded or used in a test; he
enters them on the page ([§6.1](#61-the-page-القطاعات-والخطوط)).

## 2. Today

- **«القطاع»** is `operations_sectors`, a flat company-wide list on «البيانات المرجعية»
  (`/operations/catalogs?kind=sectors`) behind `operationsCatalog.manage`. Only the ATM board reads it
  (`atm/operations-boundary.ts`). Every branch is offered every sector.
- **«الاتجاه»** is text: an area of «المناطق» (`operations_areas`, shared with CIT) or anything typed,
  up to 80 characters, by the CIT rule `directionResolver` (`operations/crew/crew-direction.ts`).
- **«النوع»** is `operations_shift_types`, shared with the CIT board.
- **October.** The setting `atm.branchLinks` makes October act as Mohandessin on every `/atm` route: the
  refiner `refineAtmAuthContext` (`atm/branch-links/link-context.ts`) rewrites the caller's placement,
  top-bar branch and reach, and the crew code reads the links again (`crew-branch.ts`,
  `crew-people.ts`, `crew.service.ts`, `standing-crew.service.ts`). So October has no crew board: its
  vans and people are on Mohandessin's.

## 3. Decisions

| ID | Decision | Why |
| --- | --- | --- |
| CL-1 | **The crew screens do not read the branch links.** On `/atm/crew-board`, `/atm/standing-crew`, `/atm/crew-roles` and `/atm/crew-lists` a caller is where HR and his grants put him, and a branch's board holds its own vans, people and rows. Every other `/atm` route keeps the links. | L-6. No exception list naming October: the board is one branch's day («كل فرع لوحده», the board doc's Q-scope), and the links are about machines and their work. |
| CL-2 | **ATM owns three catalogs**: `atm_crew_sectors`, `atm_crew_lines`, `atm_crew_types`. | L-5, L-7. ATM is the only reader of sectors; a shared type cannot be stopped for one side. |
| CL-3 | **The existing sectors and types are copied, keeping their `_id`.** | Saved rows and standing rows point at them by id and need no rewrite. |
| CL-4 | **A sector has a branch, or none.** A copied sector has none, and is offered on every branch, as today, until someone gives it one. A sector made on the page must have a branch, and **a sector with no branch can hold no lines**. | The day of the release changes nothing for anybody, and which branch an old sector belongs to is not ours to guess. A line on a sector every branch uses would change every branch at once. |
| CL-5 | **A row stores its line as text, the line's name, in `direction`, as today.** No line id, on the row or on the wire. Renaming a line rewrites that text on the branch's standing rows and on its day rows from today on; the line also remembers its former names, so a page opened before the rename still saves. | A past day keeps the name it was planned under. No row shape changes, so filters, undo, export and an older release keep reading rows as they do. |
| CL-6 | **While a sector has no line at all, its rows' «الاتجاه» works as today** (an area, or typed), and so does a row with no sector. The sector's first line makes it a list. Stopped lines count: a sector whose every line is stopped offers none. | The owner fills the sectors one after the other; a sector he has not reached must still be plannable. The sector stays optional. |
| CL-7 | **Stopped is never deleted.** A stopped sector, line or type is offered to no row; a saved row that holds it keeps it. | L-1, and the catalogs' rule everywhere. |
| CL-8 | **A new grant, `atmCrewLists` (`view`, `manage`), read per branch.** `manage` over a branch covers that branch's sectors and lines. Types, and sectors with no branch, belong to the whole company and need it at organization scope. | L-3: he may hand a branch's lists to its own manager. |
| CL-9 | **«القطاعات» leaves «البيانات المرجعية»** with its routes and contracts. The `operations_sectors` collection stays in the database. | After CL-2 the tab would edit a list nothing reads. |
| CL-10 | **The day rows of a linked branch's vans move to that branch's board once, at the release** ([§5.1](#51-october-cl-1)). | Without it October's desk would lose sight of every day already planned for its vans. |

Not done, because not asked: a sector filter on the board, a required sector, an importer for the
workbooks, English names for lines.

## 4. Data

All three carry `baseFields`; the version a client sends back is Mongoose's `__v`, as in every catalog.
There is no delete route. `sortOrder` is a required number in all three: the copy writes each document's
index in the source's order, and a new one takes the highest plus one.

**`atm_crew_sectors`** — `branchId: ObjectId | null` (CL-4), `name` (≤ 60), `nameEn` (≤ 60 | null),
`sortOrder`, `isActive`.
Index `ux_branch_name` `{ branchId: 1, name: 1 }`, unique, partial on `isDeleted: false`. It is on the
exact name, as `operations_sectors` is, so the copy can never collide.

**`atm_crew_lines`** — `sectorId`, `name` (≤ 80, the direction's own ceiling), `nameKey`,
`formerKeys: string[]`, `sortOrder`, `isActive`.
`name` is stored through `normalizeOperationsDirection`, so the text a row sends back is the text
stored. `nameKey = atmLineKey(name)`: `foldOperationsAreaName(name)` with a leading «خط» dropped when
something follows it, so «خط زايد» and «زايد» are one line. When the fold leaves nothing, the name is
refused (a line names a letter or a digit, as a direction does).
Index `ux_sector_name` `{ sectorId: 1, nameKey: 1 }`, unique, partial on `isDeleted: false`.

**`atm_crew_types`** — `name`, `nameEn`, `colour` (the CIT palette), `sortOrder`, `isActive`: the fields
of `operations_shift_types` without `seedKey`. Index `ux_name`, as there.

`atm_crew_assignments` and `atm_standing_crews` do not change.

### 4.1 At boot

`migrateAtmCrewLists()` runs in `seedAtm` after `migrateAtmIndexes()`, on every boot, in this order.
Operations is seeded before ATM (`modules/index.ts:26,28`), so a fresh database has its types by then.

1. **While `atm_crew_types` is empty** (the release's first boot): move the linked branches' day rows
   (CL-10), give each linked branch a day head for every day from today on that the shared board saved
   (a van left without a crew there was left so on purpose, so the day must not open as unsaved), then copy every live type, stopped ones included, in one transaction. The copy comes last and
   is all or nothing, so a crash anywhere before it runs both again; both are repeatable. Two processes
   booting together: the second meets the same `_id`s and takes the duplicate key as "done".
2. **Sectors:** insert each live document of `operations_sectors` whose `_id` ATM's list lacks, with
   `branchId: null`. After CL-9 only a rolled-back release writes that collection, so what it adds
   arrives here on the next boot. Read through the driver, because its model goes with CL-9.
3. **Types a row uses:** insert each CIT type that a day row or a standing row names and ATM's list
   lacks (an older release still saving during the deploy, or after a rollback). No other: a type added
   to the cash-transfer list later is not ATM's (L-7).

Every insert goes through the new models, which set `__v: 0`, and keeps `_id` and `createdAt`. A name
already taken is skipped and logged. `operations-boundary.ts` keeps `shiftTypesInOrder` for this alone
and loses its sector functions and `shiftTypesByIds`.

### 4.2 The owner's sheets

The owner, 2026-12-22: «انا مديك الشيتات اصلا عشان انت تضيفها». `importAtmCrewLists()` runs after 4.1 and
adds the sheets' sectors and lines, in the sheets' order and spelling.

- **The names are not in the repository.** They are JSON in the api's private variable
  `ATM_CREW_LISTS_IMPORT`: `[{ "branch", "sector", "lines": [] }]`, the branch by its Arabic name. The
  variable is set for one release and removed after it. Empty, the step does nothing.
- **All or none**, in one transaction, by the rules of the page's own form (`CreateAtmCrewSectorSchema`),
  audited under the seeded administrator.
- **Never twice, and nobody's work undone.** If any sector of the list is in its branch already, nothing is
  written: it was loaded, or someone typed it. So a later boot does not bring back a renamed sector.
- A text that is not such a list, or a branch that is not exactly one active branch, writes nothing and
  logs an error. The logs hold counts, places in the list, and the branches' names.

## 5. API

### 5.1 October (CL-1)

`registerAuthContextRefiner(prefix, refine, { except })` gains `except: readonly string[]`: route
prefixes under the refined one that it leaves alone, matched by the same `under(routedPath(...))` rule,
so `/ATM/crew-board` and `//atm/crew-board` are excepted too. ATM registers
`except: ATM_CREW_ROUTES`, one constant naming the four prefixes, from which the manifest also takes
their `prefix`es: a crew route cannot be mounted without being excepted.

In the crew code the links go away: `AtmCrewBranch.links`, the `links` parameters of
`atmCrewReadableBranches`, `atmCrewPeople` and their callers, and every `branchesFiledAs` there. The
wire keeps `filedAs` as `[branchId]`.

What this means for what is already saved:

- **Standing rows** hold no branch; they follow the van's branch in Fleet (SC-4). October's vans' rows
  appear on October's page by themselves.
- **Day rows from today on** (CL-10): at the release's first boot, for each stored link, a live row filed
  under the target, dated today or later, whose van is the source branch's in Fleet, is re-filed under
  the source. October's board then shows those days as saved, and its first save starts their head.
  Mohandessin's open pages send both branches and are answered stale. Rows without a van, and past days,
  stay where they are.
- **Mixed crews.** While the two were one board, an October van could seat a Mohandessin person and the
  reverse. A saved day row keeps him (DA-14). A standing row leaves his seat off on every unsaved day,
  and the strip above the board names him (`NOT_CREW`): both standing pages need one pass after the
  release.
- **Roles** are one per person, company-wide. Nothing to move.
- **Open pages.** A caller who still reads Mohandessin gets the stale answer above. A branch-scoped
  October caller's old page names Mohandessin, which is no longer his: 400 `OUT_OF_REACH`, and he
  reloads.

### 5.2 `/atm/crew-lists`

Every route is `authenticate` then `authorize`; every branch is checked on the server with
`keyReachesBranch(ctx, 'atmCrewLists.manage', branchId)`, and "company" below means the key held at
organization scope (`ctx.permissions[key] === 'organization'`). Writes are audited (`atm` /
`crewSector`, `crewLine`, `crewType`) and versioned (a stale `version` is 409 `STALE_DOCUMENT`,
as in every catalog).

| Route | Grant | Does |
| --- | --- | --- |
| `GET /` | `view` | The page in one payload: `branches` (readable ones, `canManage` each), `sectors` of those branches and those with no branch, each with its `lines`, `types`, `canManageCompany`. Everything in order, stopped ones included. |
| `POST /sectors` | `manage` on `branchId` | `{ branchId, name, nameEn, lines?: string[] }` → 201. |
| `PATCH /sectors/:id` | `manage` on its branch **and** on a new one (company for a sector with none) | `{ branchId?, name?, nameEn?, isActive?, version }`. `branchId` is never set back to null. |
| `PUT /sectors/order` | `manage` on every branch named | `{ ids }`: the sectors named share out the places they already hold, in the order given. No other sector is written. |
| `POST /sectors/:id/lines` | `manage` on its branch | `{ names }`, 1–200 → `{ added, skipped }`: a name whose key the sector already holds, or repeated in the list, is skipped and said, never an error. A key added is taken off any other line's `formerKeys`. A sector with no branch → 422 `ATM_CREW_SECTOR_NEEDS_BRANCH`. |
| `PATCH /lines/:id` | `manage` on its sector's branch | `{ name?, isActive?, version }`. A taken name → 409 `DUPLICATE`. A rename, in one transaction: the old key joins `formerKeys`, and every live standing row, and day row from today on, of that sector **in its branch** whose `direction` has that key, or one the line had before, takes the new name. Another branch's rows on the sector (planned while every branch was offered it, or before it moved) stay as that branch planned them. Their `updatedAt`, `__v` and day heads do not move, so no open page goes stale: it sends the old name, which the save still knows. |
| `PUT /sectors/:id/lines/order` | `manage` on its branch | `{ ids }`: as the sectors' order: the lines named share out the places they hold, so one added since the page was read stays where it is. A line that is not the sector's → 409. |
| `POST /types`, `PATCH /types/:id`, `PUT /types/order` | company | As `/operations/shift-types`, over ATM's list. |

A branch outside the reach answers 400 `OUT_OF_REACH` on `body.branchId` when the body names it, and 403
when the target sector's own branch is outside; a sector the caller may not even read answers 404.

**Realtime.** Each write is an audited change on its own topic (`atm.crewSector`, `atm.crewLine`,
`atm.crewType`), gated on `atmCrewLists.view`; an audit carries no branch, so branch-scoped desks do not
hear it. So each branch a write touches also gets two signals with the branch: `signalCrewBoard(branchId,
null)` for the boards, and `atm.crewLists` for the page. A type, or a sector with no branch, signals every
active branch. Both registries name the four topics (`realtime-registry.ts`,
`invalidation-registry.ts`); `operations.sector` leaves both, and `operations.shiftType` no longer
refreshes the ATM boards.

### 5.3 The board's and the standing page's payload

`sectors: AtmCrewSectorDto[]` — `{ id, name, nameEn, isActive, lines: { id, name, isActive, formerKeys }[] }`: the
sectors offered on this branch (its own and those with none), then any other a row of the answer holds.
`isActive` here means "offered on this board": false for a stopped sector and for one that is now
another branch's. `shiftTypes: AtmCrewTypeDto[]` is ATM's list. `directions` (the areas) stays, for
CL-6.

### 5.4 The save (both boards)

Step 6 (the sector and the type newly chosen are active) asks ATM's lists, and a sector newly chosen
must also be offered on the board's branch: `NOT_ACTIVE` under `sectorId`, as today.

Step 7 asks one pure function, `judgeDirection` in `atm/crew-lists/crew-line.ts`, which both saves and the
projection share. It answers the text to store, or a code, and never throws:

1. No direction → none.
2. **Kept:** the row has a saved row with the same sector and the same text (tidied) → as stored, a
   stopped line's too. The two texts naming one line by different names → the line's name: a line picked
   over a text that names it is a change, and a row left on a name its line no longer has takes the new
   one.
3. The row's sector has a line → the text is compared by `atmLineKey` with the sector's lines, first
   their names, then their former names. An active match → that line's name. A stopped one →
   `NOT_ACTIVE`. None → `NOT_A_LINE`.
4. Otherwise (no sector, or a sector with no line: CL-6) → today's rule, `directionResolver`.

The saves answer 422 `ATM_CREW_DIRECTION_NOT_A_LINE` with one detail per refused row on
`body.rows.i.direction`, code `NOT_ACTIVE` or `NOT_A_LINE`; `directionResolver`'s own refusals stay 400.

### 5.5 The standing crew on an unsaved day

`projectionOf` judges in the save's order, for each standing row:

1. **The sector the day keeps:** the row's, while it is offered on the branch; else none, said as today
   (`sectorId`, `NOT_ACTIVE`).
2. **The direction, against that sector,** by `judgeDirection` as a new row. When the sector was left off
   and it has lines, its line goes with it (`direction`, `NOT_ACTIVE`); when it has none, the text is
   judged as a row with no sector, so it stays.

`directionRefused`, `AtmStandingLeftOffCode` and `LEFT_OFF_CODES` gain `NOT_A_LINE` and take `NOT_ACTIVE`
for a direction, each with its own words («الخط موقوف…», «ليس من خطوط القطاع»). A refused direction never
fails the board's read.

## 6. Web

### 6.1 The page «القطاعات والخطوط»

`/atm/crew-lists`, page id `atm.crew-lists`, `sortOrder: 88`, after the crew board. In the sidebar and
on the ATM overview it stands after «القادة والأخصائيون». Two tabs in the address (`?tab=types`):

- **«القطاعات والخطوط»** — «الفرع» (a select: every branch the caller reads, «كل الفروع» first) and
  «إضافة قطاع». Under it one card per sector, grouped by branch in the top bar's order; the sectors with
  no branch come first under «بدون فرع — تظهر لكل الفروع» with a button to set it. A card has the
  sector's name, how many lines it holds, its state, the pen, stop / start, the arrows; its lines are a
  list below, each with the pen, stop / start and the arrows and a grip to drag; and «إضافة خطوط», a box
  that takes **one line per row**, so a column copied from a workbook is pasted once.
- **«الأنواع»** — the CIT types' table, over ATM's list.

Without `manage` over a branch its cards have no pen, stop, arrows or add. Without the company grant the
types have none either. The page's pieces are the reference page's (`CatalogsPage`, `CatalogDialogs`:
the drag order, the action group, the state badge, the dialogs) and the platform's (`PageHeader`,
`Card`, `EmptyState`, `Field`), not new ones.

### 6.2 The two boards

- **«القطاع»** offers what `sectors` marks active. Changing it, to another sector or to «بدون قطاع»,
  keeps the row's direction when the new sector has an active line of that name, or when neither the old
  nor the new one has lines; otherwise the direction is cleared with it.
- **«الاتجاه»** is `LinePicker` when the row's sector has lines: a list with a search box. A row with no
  sector, on a branch where some sector has lines, gets the same list grouped by sector, and picking a
  line sets the sector too. Otherwise the box is today's `DirectionPicker`.
- **«تبديل بين سيارتين».** When either row's sector has lines, «القطاع» and «الاتجاه» cross as one:
  ticking either moves both, in an exchange and one way. `SwapModel` gains an optional `bound(a, b)`
  naming the fields that cross together, read by `planSwap`, so the window's cards show exactly what
  «تطبيق» does; CIT gives none and is unchanged. The pair stays where it is, and says so, when its sector
  is not offered or its line is stopped, unless the receiving row's saved row holds that same pair.
- The direction filter is given the lines' names beside the areas', so a line whose name holds «-» is one
  choice.
- A 422 on the direction marks its box, as a refused sector is marked.

The CIT pages, `DirectionPicker`, `CrewSwapDialog` and `ShiftTypePicker` do not change.

## 7. Permissions and rollout

- `atmCrewLists.view`, `atmCrewLists.manage`; the matrix and the page registry regenerated. `super-admin`
  gets both at boot (`addSystemRoleGrants`); every other role is the owner's to widen.
- Whoever changed sectors through `operationsCatalog.manage` needs the new grant. The release note says
  so.
- Order of use: open the page, give each old sector its branch, add the branch's sectors and paste their
  lines, then pass once over each branch's standing page. Until a sector has lines its rows work as today
  (CL-6). The desks save open boards before the release and reload after it.
- Rolling back: rows read as before, since their shape did not change. A sector or type added on the new
  page is unknown to the old lists and shows «—». What the old lists gain meanwhile arrives at the next
  release's boot (§4.1); a rename or a stop made there does not, and is repeated on the page.

## 8. Tests

Contracts: `atmLineKey` (spaces, «خط», tatweel, «ة/ه», nothing left); the schemas.
API unit: the refiner's `except` (case, doubled slash, a sibling prefix that must still be refined);
every crew prefix is in `ATM_CREW_ROUTES`; `judgeDirection`'s rules, a former name and a name taken over
by a new line among them; the projection: a sector left off with and without lines, a stopped line, a
typed text that names a line and one that does not, no sector.
API integration: October's caller reads and saves October's board while `/atm/machines` still reads
Mohandessin's; a stale `filedAs` pair is 409; the boot step (ids kept, a copied
sector and type can be edited, run twice, a CIT type added later stays out unless a row uses it, a
linked branch's day rows moved once); a branch-scoped manager on his branch, on another and on a type; a
sector moved between branches; a renamed line on a standing row, on today's row and not on
yesterday's, and from a page opened before the rename; the order of a list never arranged; no line on a
sector with no branch; stopping an ATM type leaves the CIT one.
Web: the page's two tabs with and without the grants; paste of several lines with blanks and repeats;
`LinePicker` with and without a sector; the sector's change; the swap's pair (preview = applied, a
stopped line stays); the CIT specs unchanged.

## 9. What this changes in the board doc

- **X-9, K-13 and the "ATM branch links" paragraph (§5.5), §8.5, §8.6 step 2, §8.7 step 1, §22.7**: a
  board holds its own branch only (CL-1). `filedAs` stays on the wire as that one branch.
- **D5, §6, §8.3**: «القطاعات» and «أنواع التشغيل» are ATM's own (CL-2); only the areas, the cash types
  and the direction rule are still read from Operations.
- **G-11** (does the sector narrow the direction list?) is answered: yes.

## 10. The work, in steps that each build and pass

1. October's own board: the refiner's `except`, the links out of the crew code (done before the review
   ended; it did not depend on it).
2. The three catalogs: contracts, models (in `atm-indexes.ts` and the manifest), `migrateAtmCrewLists`,
   the boards reading them, `judgeDirection` in both saves and the projection.
3. `/atm/crew-lists`: routes, grants, realtime topics, signals.
4. Web: the page, `LinePicker`, the sector's change, the swap's pair, the words.
5. «القطاعات» out of Operations (contracts, API, seed, web tab, specs), the board doc corrected and
   re-anchored (`standing-doc-anchors.spec.ts`), the generated documents, the CHANGELOG.

## 11. Review

2026-12-22, by three fresh reviewers (design, code accuracy, readiness), run on revision 1. 29 findings,
19 after merging. All were checked against the code; none was dropped.

- **Fixed by dropping `lineId`** (CL-5): a pick undone by an older stored name, rows from before a
  sector's lines never following a rename, an open draft refused after a rename, and an id left behind
  by a rollback. Revision 1 stored the line's id beside its name and guessed it from the text on the wire.
- **Fixed in the rules:** a line on a sector with no branch changed every branch (CL-4); rows with no
  sector lost their direction when one sector was filled (CL-6); the projection's order and its missing
  codes (§5.5); the swap cleared a value its window had shown as kept (§6.2); an order that did nothing on
  a list never arranged (§4); the copy that ran only once (§4.1); the version field and the error code
  (§4, §5.2); the realtime registries (§5.2); the direction filter (§6.2).
- **Fixed in the release:** October's planned days (CL-10); mixed crews and open pages named (§5.1, §7).
- **Accepted, no change:** a full file list. §10 gives the steps; the build is by the author.

**Code review**, 2026-12-22, by four fresh reviewers (the lists, the boards, the page, the board on the
web), each part's findings checked by another. 23 findings: 21 confirmed, 19 after merging, and all fixed,
each with a test where one can hold it:

- **The built API would not have started:** a named import that Node cannot take from Mongoose. Type
  check, tests and the build itself were green. `scripts/check-bundle-require.mjs`, which CI's build runs,
  now links the bundle's imports.
- **The save:** a line picked over a text that named it was put back (§5.4 rule 2); a hand-made request
  with `#` after a crew path was read through the branch link (CL-1).
- **A rename** changed other branches' rows; it now stops at its branch, and catches a row an earlier
  rename missed. A save running at the very moment of a rename can still store the old name: the page
  reads it as its line, and that board's next save, or the next rename, puts the new name on it.
- **The first start:** a day saved with none of the linked branch's vans crewed opened as unsaved (§4.1).
- **The page:** an Excel cell with a line break made two lines, and two columns were joined into one
  name; an order sent by a page that had not seen every line was refused in English; a refusal was lost
  when the card had left the screen; a late answer closed another form; a long list of skipped names
  covered a phone; a narrow card squeezed the names; a line could be dropped on another sector's card.
- **The board:** a sector stopped elsewhere while an unsaved row held it lost its name and its lines, and
  the swap split the pair; a renamed line was marked as no line, on past days too; the search covered the
  line in focus; a refused line did not re-read the lists; and a re-read that came during a save which was
  then refused dropped the draft (older than this work, and easier to meet with it).
- **Refuted:** a form keeps the version it was opened with, as every catalog's form does.

**The fixes read again**, 2026-12-22, by two fresh readers: five small findings, all fixed, and the board
and the forms then driven in a browser with slow answers:

- the rules that go by a request's path (the branch link, an external account's surface, the first-login
  gate) take the path Express routed, not the address as written (`routedPathOf`);
- the bundle check covers default imports too;
- a save answered after the desk moved to another day or branch dropped what had been done there since. It
  is now only said, and a refusal of it marks nothing;
- the rows from before a save could be drawn for a moment after its answer;
- a late «name taken» marked another form, and a late answer closed the types' form (`useOwnForm`).

## 12. As built

What the text above left open, and how the code fills it. No rule changed.

- **The page.** The branch's sectors are in a grid, two or three cards to a line. The new-sector form
  takes the lines too, so a sheet is entered in one go; a pasted column is counted as it is typed, and
  the toast names what the sector held already. A taken name is said on its box. A click outside a form
  does not close it: a pasted column would go with it. A form of the types writes ATM's list through
  the reference data's own dialog (`ShiftTypeDialog`, its new `save`).
- **Shared by the two screens that draw a dragged list** (`operations/components/catalog-list.tsx`,
  `ShiftTypesTable.tsx`): moved out of `CatalogsPage`, unchanged.
- **A kept direction.** A row that holds a line stopped since shows «… (موقوف)»; a text written before
  its sector had lines shows as it is, marked, with why in its title. Neither is offered again.
- **The swap.** `fieldMayGo` is asked with the row that sends the value, as a line is judged by its
  sector. Two new reasons: `stoppedLine`, and `boundPair` for a value that stays because the one it
  crosses with does.
- **Words elsewhere.** The branch-links card says the crew screens are not included; the two stale-save
  messages no longer name the links.
