# ATM sectors, lines and types, and October's own crew board — implementation spec

**Status:** design for implementation (2026-12-22). It extends the ATM crew board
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
| CL-3 | **The existing sectors and types are copied once, keeping their `_id`.** | Saved rows and standing rows point at them by id and need no rewrite. |
| CL-4 | **A sector has a branch, or none.** A copied sector has none, and is offered on every branch, as today, until someone gives it one. A sector made on the page must have a branch. | The day of the release changes nothing for anybody; which branch an old sector belongs to is not ours to guess. |
| CL-5 | **A row's line is stored by id with its name beside it** (`lineId`, `direction`). A read shows the line's current name. On the wire the row still carries only `direction`, and the server finds the line from the row's sector and that text. | A renamed line is renamed on every row, as a sector is. No row shape changes on the web, so filters, swap, undo and export keep working. |
| CL-6 | **While a sector has no line at all, its rows' «الاتجاه» works as today** (an area, or typed). The first line makes it a list. Stopped lines count: a sector whose every line is stopped offers none. | The owner fills the branches one after the other; a branch he has not reached must still be able to plan. |
| CL-7 | **Stopped is never deleted.** A stopped sector, line or type is offered to no row; a saved row that holds it keeps it. | L-1, and the catalogs' rule everywhere. |
| CL-8 | **A new grant, `atmCrewLists` (`view`, `manage`), read per branch.** `manage` over a branch covers that branch's sectors and lines. Types, and sectors with no branch, belong to the whole company and need it at organization scope. | L-3: he may hand a branch's lists to its own manager. |
| CL-9 | **«القطاعات» leaves «البيانات المرجعية»** with its routes and contracts. The `operations_sectors` collection stays in the database, unread after the copy. | After CL-2 the tab would edit a list nothing reads. |

Not done, because not asked: a sector filter on the board, a required sector, an importer for the
workbooks, English names for lines.

## 4. Data

All three carry `baseFields` (`version`, audit stamps, `isDeleted`). There is no delete route.

**`atm_crew_sectors`** — `branchId: ObjectId | null` (CL-4), `name` (≤ 60), `nameEn` (≤ 60 | null),
`sortOrder: number | null`, `isActive`.
Index `ux_branch_name` `{ branchId: 1, name: 1 }`, unique, partial on `isDeleted: false`. It is on the
exact name, as `operations_sectors` is, so the copy can never collide.

**`atm_crew_lines`** — `sectorId`, `name` (≤ 80, the direction's own ceiling), `nameKey`,
`sortOrder: number`, `isActive`.
`name` is stored through `normalizeOperationsDirection`, so the text a row sends back is the text
stored. `nameKey = atmLineKey(name)`: `foldOperationsAreaName(name)` with a leading «خط» dropped when
something follows it, so «خط زايد» and «زايد» are one line. When the fold leaves nothing, the key is
the name itself.
Index `ux_sector_name` `{ sectorId: 1, nameKey: 1 }`, unique, partial on `isDeleted: false`.

**`atm_crew_types`** — `name`, `nameEn`, `colour` (the CIT palette), `sortOrder`, `isActive`: the fields
of `operations_shift_types` without `seedKey`. Index `ux_name`, as there.

**`atm_crew_assignments`, `atm_standing_crews`** gain `lineId: ObjectId | null`. A row saved before has
no field and reads as null.

### 4.1 The copy

`copyAtmCrewLists()` runs in `seedAtm` after `migrateAtmIndexes()`. Operations is seeded before ATM
(`modules/index.ts:26,28`), so a fresh database has its types by then. For each of the two source
collections: if the ATM collection holds no document, insert every document of the source with
`isDeleted: false`, stopped ones included, in one `insertMany` inside a transaction, keeping `_id`,
`createdAt` and the order. `version` starts at 0. A sector gets `branchId: null`.

- All or nothing: a crash leaves the collection empty and the next boot copies.
- Two processes booting together: the second meets the same `_id`s, and its duplicate-key error is
  taken as "already copied".
- Never again after that: a type added later to the cash-transfer list is not ATM's (L-7).

`operations_sectors` is read through the driver (`connection.collection`), because its model goes with
CL-9. `operations_shift_types` is read through `operations-boundary.ts`, which keeps
`shiftTypesInOrder` for this alone and loses its sector functions and `shiftTypesByIds`.

## 5. API

### 5.1 October (CL-1)

`registerAuthContextRefiner(prefix, refine, { except })` gains `except: readonly string[]`: route
prefixes under the refined one that it leaves alone, matched by the same `under(routedPath(...))` rule,
so `/ATM/crew-board` and `//atm/crew-board` are excepted too. ATM registers
`except: ATM_CREW_ROUTES`, one constant naming the four prefixes, from which the manifest also takes
their `prefix`es: a crew route cannot be mounted without being excepted.

In the crew code the links go away: `AtmCrewBranch.links`, the `links` parameters of
`atmCrewReadableBranches`, `atmCrewPeople` and their callers, and every `branchesFiledAs` there. The
wire keeps `filedAs` as `[branchId]`. A page opened before the release sends the old pair back and gets
the 409 "stale" it already knows, so an October van can never be saved on Mohandessin's board from it.

What this means for rows already saved:

- **Standing rows** hold no branch; they follow the van's branch in Fleet (SC-4). October's vans' rows
  appear on October's page by themselves.
- **Day rows** saved on Mohandessin's board stay there, past and future. For a future day,
  Mohandessin's board still shows its row of an October van (a held van, DA-14), and October's board
  leaves that van's standing row off, saying it is taken (`TAKEN`), until Mohandessin removes it. The
  one day already planned at release is the only one affected.
- **Roles** are one per person, company-wide. Nothing to move.

### 5.2 `/atm/crew-lists`

Every route is `authenticate` then `authorize`; every branch is checked on the server with
`keyReachesBranch(ctx, 'atmCrewLists.manage', branchId)`, and "company" below means the key held at
organization scope (`ctx.permissions[key] === 'organization'`). Writes are audited (`atm` /
`crewSector`, `crewLine`, `crewType`) and versioned (a stale `version` is 409 `CONFLICT`, as every
catalog).

| Route | Grant | Does |
| --- | --- | --- |
| `GET /` | `view` | The page in one payload: `branches` (readable ones, `canManage` each), `sectors` of those branches and those with no branch, each with its `lines`, `types`, `canManageCompany`. Everything in order, stopped ones included. |
| `POST /sectors` | `manage` on `branchId` | `{ branchId, name, nameEn, lines?: string[] }` → 201. |
| `PATCH /sectors/:id` | `manage` on its branch **and** on a new one (company for a sector with none) | `{ branchId?, name?, nameEn?, isActive?, version }`. `branchId` is never set back to null. |
| `PUT /sectors/order` | `manage` on every branch named | `{ ids }`: the sectors named take the places they already hold, in the order given. |
| `POST /sectors/:id/lines` | `manage` on its branch | `{ names }`, 1–200 → `{ added, skipped }`: a name whose key the sector already holds, or repeated in the list, is skipped and said, never an error. |
| `PATCH /lines/:id` | `manage` on its sector's branch | `{ name?, isActive?, version }`. A taken name → 409 `DUPLICATE`. |
| `PUT /sectors/:id/lines/order` | `manage` on its branch | `{ ids }`: every line of the sector once, else 409. |
| `POST /types`, `PATCH /types/:id`, `PUT /types/order` | company | As `/operations/shift-types`, over ATM's list. |

A branch outside the reach answers 400 `OUT_OF_REACH` on `body.branchId` when the body names it, and 403
when the target sector's own branch is outside; a sector the caller may not even read answers 404.

After a write each branch it touches gets the board's own signal, `signalCrewBoard(branchId, null)`; a
type, or a sector with no branch, signals every active branch. That is what reaches a branch-scoped desk
(the board doc §11.3).

### 5.3 The board's and the standing page's payload

`sectors: AtmCrewSectorDto[]` — `{ id, name, nameEn, isActive, lines: { id, name, isActive }[] }`: the
sectors offered on this branch (its own and those with none), then any other a row of the answer holds.
`isActive` here means "offered on this board": false for a stopped sector and for one that is now
another branch's. `shiftTypes: AtmCrewTypeDto[]` is ATM's list. `directions` (the areas) stays, for
CL-6. A row's `direction` is its line's current name when it has a `lineId`, else its stored text.

### 5.4 The save (both boards)

Step 6 (the sector and the type newly chosen are active) asks ATM's lists, and a sector newly chosen
must also be offered on the board's branch: `NOT_ACTIVE` under `sectorId`, as today.

Step 7 becomes `lineResolver(branchId)`, one rule in `atm/crew/crew-line.ts` for both saves:

1. No direction → no line.
2. **Kept:** the row has a saved row with the same sector, and the text sent is that row's shown or
   stored text (both tidied) → its `direction` and `lineId` exactly as stored, a stopped line's too.
3. The row's sector has lines → the text must be an **active** line of it, compared by `atmLineKey` →
   that line's id and name. Else 422 `ATM_CREW_DIRECTION_NOT_A_LINE` on `body.rows.i.direction`, code
   `NOT_A_LINE`.
4. The row has no sector, and some sector offered on the branch has lines → the same refusal: a line is
   picked with its sector.
5. Otherwise (CL-6) → `directionResolver`, today's rule, `lineId: null`.

### 5.5 The standing crew on an unsaved day

`projectStandingCrew` asks the save's checks as a new row, so it asks these too, sector first:

- A sector stopped or no longer the branch's is left off (`sectorId`, `NOT_ACTIVE`), and its line with it
  (`direction`, `NOT_ACTIVE`).
- A line stopped is left off (`direction`, `NOT_ACTIVE`).
- A standing row typed by hand before its sector had lines: the text that names one of them
  (`atmLineKey`) takes it; any other is left off with the new code `NOT_A_LINE`, and the strip above the
  board names the van, as it does for every field left off (SC-13).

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

- **«القطاع»** offers what `sectors` marks active. Choosing one keeps the row's direction when it is a
  line of the new sector, or when the new sector has no lines; otherwise the direction is cleared.
- **«الاتجاه»** is `LinePicker` when the row's sector has lines, or when it has no sector and some sector
  does: a list with a search box, the lines of the row's sector, or of every sector grouped under its
  name. Picking a line from a group sets the row's sector too. Otherwise the box is today's
  `DirectionPicker`.
- **«تبديل بين سيارتين»** may move «القطاع» or «الاتجاه» alone. One pure function,
  `settleLine(before, after, sectors)`, runs on both rows after every such gesture: a direction that
  moved to a row whose sector does not hold it brings its sector; a sector that moved under a direction it
  does not hold clears the direction.
- A 422 `NOT_A_LINE` marks the direction's box, as a refused sector is marked.

The CIT pages, `DirectionPicker`, `CrewSwapDialog` and `ShiftTypePicker` do not change.

## 7. Permissions and rollout

- `atmCrewLists.view`, `atmCrewLists.manage`; the matrix and the page registry regenerated. `super-admin`
  gets both at boot (`addSystemRoleGrants`); every other role is the owner's to widen.
- Whoever changed sectors through `operationsCatalog.manage` needs the new grant. The release note says
  so.
- Order of use: open the page, give each old sector its branch, add the branch's sectors and paste their
  lines. Until a sector has lines its rows work as today (CL-6).
- Rolling back: rows keep `sectorId` and `direction` as the old code reads them; `lineId` is ignored.
  The ids are the old lists' ids, except of what was added since.

## 8. Tests

Contracts: `atmLineKey` (spaces, «خط», tatweel, «ة/ه», nothing left); the schemas.
API unit: the refiner's `except` (case, doubled slash, a sibling prefix that must still be refined);
every crew prefix is in `ATM_CREW_ROUTES`; `lineResolver` rules 1–5; the projection's four cases.
API integration: October's caller reads and saves October's board while `/atm/machines` still reads
Mohandessin's; a stale `filedAs` pair is 409; the copy (ids kept, stopped ones too, run twice, run after
a type is added to the CIT list); a branch-scoped manager on his branch, on another and on a type; a
sector moved between branches; a renamed line on an old row; stopping an ATM type leaves the CIT one.
Web: the page's two tabs with and without the grants; paste of several lines with blanks and repeats;
`LinePicker` with and without a sector; `settleLine`; the CIT specs unchanged.

## 9. What this changes in the board doc

- **X-9, K-13 and the "ATM branch links" paragraph (§5.5), §8.5, §8.6 step 2, §8.7 step 1, §22.7**: a
  board holds its own branch only (CL-1). `filedAs` stays on the wire as that one branch.
- **D5, §6, §8.3**: «القطاعات» and «أنواع التشغيل» are ATM's own (CL-2); only the areas and the direction
  rule are still read from Operations.
- **G-11** (does the sector narrow the direction list?) is answered: yes.
