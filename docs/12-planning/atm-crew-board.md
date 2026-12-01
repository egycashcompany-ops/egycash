# Crew boards per branch: the cash-only CIT board, the ATM crew board, Sectors, and Leaders and Specialists — implementation spec

**Status:** design for implementation, revision 2 (2026-12-01). Revision 1 joined two sections written
side by side, one for the cash-in-transit board (CIT, decisions D1–D4) and one for the ATM board
(D5–D12). Revision 2 applies the review of stages A–C; the **Review log** at the end records what
changed and why. Nothing here is built or tested.
**Sources:** this document is the record of the owner's words and answers (§3.1) and of the decisions
D1–D12 (§3.2), both quoted in full. Every other claim cites code.
**Targets:** module `operations` (the CIT board, the new «القطاعات» list), module `atm` (the new board,
its roles screen, one settings card; this manifest grows and no second one is added,
`apps/api/src/modules/atm/atm.module.ts:1-10`), one Fleet read file, two pure contract files and one
shared predicate.
**Code anchors:** every claim about existing code cites `file:line` or a symbol on branch
`claude/atm-operations-ecms-442l5r` at `20418203` (= main; the next commit adds only this document).
No value from real data appears here. Names, codes and ids in tests and fixtures are invented
(`ATM-T01`, `CIT-T01` …).

Implementers follow §15: one pull request, eight slices (S0–S7) as commits in order, each with its own
tests.

> **Governing rules (every slice).**
> - «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية». The server decides which branches a
>   caller may read and plan (`apps/api/src/shared/base/branch-scope.ts:1-21`). A branch the browser
>   sends only selects inside that reach. One outside it is refused (400 `OUT_OF_REACH`), never
>   silently widened, and never answered with an empty board. **One named exception:** the CIT reads
>   `GET /operations/crew-board` and `GET /operations/crew-board/directory` sent **without**
>   `branchId` keep today's company-wide answer, because the two dialogs and four screens that read
>   them are downstream readers D2 leaves unchanged (DC-1, G-4, K-12).
> - **The CIT board changes only where the owner asked:** C1 (cash vans and cash people only) and the
>   split per branch. Every reader of `operations_crew_assignments` after the board keeps reading every
>   row of the day as today (secured distribution, secured handover, the day board, leg assignment,
>   the captain's app; §7.9). Q11 (one person, one row per day) stays company-wide.
> - **The ATM changes stay on ATM.** Every shared web piece the ATM page **changes** gains an opt-in
>   prop whose default is today's behaviour (§10.4); the other shared pieces it reuses are not edited.
> - No behaviour nobody asked for, no legacy feature removed, no invented data. Where the code has no
>   answer, the gap is written down (§14.2), not guessed.
> - **Concurrency.** A guard that an index or a version can hold is checked by the write that depends
>   on it, inside the same transaction (the settlements rule,
>   `docs/12-planning/atm-settlements-phase1.md:36-39`): `ux_day_vehicle` and Q11's end-state read on
>   CIT; `ux_date_vehicle_slot` and the per-(branch, date) version on ATM. The facts Fleet and HR own
>   are read **before** the transaction, as today's CIT save reads them (T2–T4, §7.6): a van's branch,
>   kind, activity and workshop; a person's existence, HR branch, department and absence. Those checks
>   are hints for the refusal's wording, not guards. ATM's check that another branch has not seated the
>   same person in the same shift (DA-18) is best-effort (G-20).
> - UI strings are ar + en, in formal Arabic (`scripts/check-formal-arabic.mjs:50-70`). `PageHeader`
>   has no subtitle. The owner's word «شفت» is written «وردية» on screen, the word ATM already uses for
>   its two windows («الوردية», `packages/contracts/src/modules/atm.ts:1008-1021`).
> - `/home/user/ATM` and `/home/user/Automation` are read-only and are not touched.

---

## Contents

1. Scope and non-goals
2. Architecture
3. Binding sources — the owner's words and D1–D12
4. Decisions of this spec — corrections (X), resolutions (R), CIT (DC) and ATM (DA) designer decisions
5. Classification — vans by Fleet «التشغيل», people by HR departments
6. «القطاعات» — the Sectors list
7. The CIT board per branch, cash only
8. The ATM board — data model and API
9. «القادة والأخصائيون» and the crew-departments card
10. Web
11. Permissions, navigation, realtime, audit, indexes
12. Tests
13. Rollout, CHANGELOG and documentation
14. Risks, gaps and owner questions
15. Implementation slices, in order
- Appendix A. i18n keys (ar + en)
- Appendix B. Code bodies
- Appendix C. Existing specs each slice edits
- Review log

## ID legend

| ID | Family | Defined in |
|---|---|---|
| A1–A5, B1–B3, C1 | the owner's numbered requests | §3.1 |
| Q-scope, Q-sector, Q-shifts, Q-when, Q-class | the owner's answers (2026-12-01) | §3.1 |
| D1–D12 | the binding decisions | §3.2 |
| X-1…X-13 | where the code disagrees with a decision, and the smallest correction | §4.1 |
| R-1…R-13 | resolutions between the two joined sections | §4.2 |
| DC-1…DC-17 | CIT designer decisions | §4.3 |
| DA-1…DA-24 | ATM designer decisions | §4.4 |
| T1–T20 | today's steps of the CIT save, `plan()` | §7.6 |
| P1–P6 | opt-in props on the shared web pieces | §10.4 |
| S0–S7 | implementation slices (commits of one pull request) | §15 |
| K-1…K-12 | risks | §14.1 |
| G-1…G-20 | gaps: questions the code and the owner have not answered | §14.2 |
| F-1…F-5 | follow-ups, not in this work | §14.4 |
| D-M1…D-M8, DM-n | decisions of the ATM map spec | `docs/12-planning/atm-map-zones.md` §2 |
| PC-12 | the decision that wrote the branch-scope rule once in `shared/base` | `docs/12-planning/administration-module-decisions-and-phases.md:97` |
| ADR-n | an architecture decision record | `docs/03-decisions/ADR-n-*.md` |
| Q11 | CIT rule: one person, one row per operating day | `packages/contracts/src/modules/operations.ts:2706-2725` |
| Round N | a numbered batch of owner requests on the CIT board, as the code comments cite it («ROUND 24», `crew.service.ts:510`) | code comments |

## Glossary

Arabic terms appear in «» everywhere in this document. A route is given where the term is a screen.

| Arabic | English (this document) | Route or code |
|---|---|---|
| «لوحة التشغيلة» | the CIT board (cash-in-transit crew board) | `/operations/crew-board`, `CrewBoardPage.tsx` |
| «لوحة تشغيلة الصراف الآلي» | the ATM board (ATM crew board) | `/atm/crew-board` (new) |
| «القادة والأخصائيون» | the roles screen | `/atm/crew-roles` (new) |
| «موظفو الصراف الآلي — طاقم لوحة التشغيلة» | the crew-departments card | `/atm/settings` (new card) |
| «البيانات المرجعية» | reference data | `/operations/catalogs` |
| «المناطق» | areas; the CIT direction list | `operations_areas` |
| «القطاعات» / «القطاع» | sectors / sector (the new list; not the ATM map's zones, R-13) | `operations_sectors` (new) |
| «أنواع التشغيل» / «النوع» | shift types / a row's type | `operations_shift_types` |
| «الاتجاه» · «التوقيت» · «اللون» | a row's direction (free text or an area) · planned time (free text) · hand-picked row colour | crew row fields |
| «الحركة» | Fleet | module `fleet` |
| «التشغيل» | a Fleet vehicle's operation (cash, ATM, other) | `vehicle.operationId` → Fleet `operation` catalog |
| «تعيين السيارات» | the Fleet roster: Fleet's duty rows of the day | `fleet_duty_assignments` |
| «الفرع» | branch; the in-page branch selector | `?branch=` |
| «بدون سيارة» | (1) a **van-less row** («بدون سيارة (n)»: `vehicleId: null`); (2) the **free-car list** a van-less row picks from | `vehiclelessRows`; `freeVehicles` / `freeVans` |
| «صيانة» | in Fleet's workshop that day | `fleetVehiclesInWorkshop` |
| «متطلبات الطاقم» | crew requirement flags (captain, specialist, weapon, licences …) | `operations_crew_requirements` |
| «كشف الأطقم» | the crew roster screen, where the flags are set | `/operations/requirements` |
| «إدارات العمليات» | the CIT crew-departments screen | `/operations/crew-departments`; setting `operations.crewDepartmentIds` |
| «الطاقم الثابت» | standing crew: a van's usual crew, loaded onto a day | `/operations/standing-crew` |
| «محصنة» / «محصنات» | a secured shipment / secured shipments, carried by a crew row as legs | `/operations/secured` |
| «توزيع المحصنات» | secured distribution: the day's secured shipments onto the day's vans | `/operations/secured/distribution` |
| «تسليم المحصنات» | secured handover: each van's load handed over | `/operations/vault/handover` |
| «تعيين طاقم التسليم» | the assign-delivery-crew dialog | `AssignDeliveryCrewDialog.tsx` |
| «ألوان الأنواع» | the types' colours dialog on the CIT board | `CrewBoardPage.tsx:2362-2372` |
| «وردية» · «صباحي» · «مسائي» · «صباحي ومسائي» | shift · morning · evening · both (one row, the same crew both shifts) | `AtmCrewShift` |
| «قائد» · «أخصائي» | leader · specialist (ATM board); on the CIT board «قائد» is the captain | §5.6 |

| Term | Meaning |
|---|---|
| van, car, vehicle | One Fleet vehicle. "Van" is one a crew row holds or may hold; "car" is any vehicle on the free-car list; the code says `vehicle`. |
| Fleet roster | Fleet's duty rows of the day («تعيين السيارات»). A **roster van** has one; an **off-roster van** was given to a row from the free-car list (Round 24). |
| crew list | The people a board's pools offer. CIT: the CIT crew departments, or (none ticked) whoever holds a requirements row (`rosterIsDerived`, `crew-requirements.service.ts:246-256`). ATM: §5.5. |
| CIT row and slots | One row per van per day (or a van-less row): three slots, «القائد» (captain) and «أخصائي 1»/«أخصائي 2», each up to `CREW_SLOT_CAPACITY` = 2 people (`operations.ts:2094`); a person's role is captain, specialist or dual (`crewRoleOf`, `operations.ts:2115-2122`). Fields: direction, planned time, type, row colour, notes. |
| blank row | A saved CIT row with nobody in any slot and no direction, time, notes, type or colour (`isBlankRow`, `crew.service.ts:212-218`). |
| leg | One shipment assignment carried by a crew row (`operationsShipmentAssignmentRepository.countLiveByCrew`); a row that carries a live leg is not removed (T8). |
| row R takes van V | A saved row given a van it did not hold: the row keeps its id and its legs take the van (`crew.service.ts:958-981`, «ROUND 24 — X TAKES V»). |
| released holder | A roster van's blank row with no leg, soft-deleted in the same save so another row can take its van (T11). |
| newly placed | A van or person a row did not hold before this save (`takesVan`, `seatedOf`; T10, T12). Only newly placed vans and people are asked the new branch, kind and department rules. |
| desk | The people planning one branch's board together; "another desk" = another browser tab or person saving the same board. |
| organization-wide holder | A caller whose granted scope for the key is `organization`, read from `ctx.permissions` before the top bar narrows it. |
| top bar | The command bar's branch switcher; it can only narrow an organization-wide grant (`shared/types/index.ts:219-231`, `BranchSwitcher.tsx:20-41`). |
| branch copy, widening | ADR-031: one company department is one record per branch. Two units are copies of one department when they share a catalog entry or, never linked, the same folded name (`orgUnitGroupKeys`; `crew-departments.ts:9-11`). **Widening** a saved list of unit ids adds every active copy of the same departments (`expandOrgUnitSelection`, `packages/contracts/src/platform/org-unit-groups.ts:110`). **Raw** ids are the units as saved, one branch each. |
| ATM branch link | An ATM-only setting (`atm.branchLinks`): a linked **source** branch works as its **target** — on `/atm` routes a caller placed in the source is read as placed in the target, and rows filed under either are the target's (`atm/branch-links/link-context.ts:1-22`; `branchesFiledAs`, `linkedBranchOf`, `atm/shared/atm-context.ts:125-138`). The owner asked for it so two branches that work as one see each other's work. CIT has no links. |
| work branch | The one branch an ATM page works in when the request names none (`resolveWorkBranch`, `shared/base/branch-scope.ts:107-125`); blocked → 422 `ATM_WORK_BRANCH_REQUIRED` (`CHOOSE_BRANCH` / `NO_BRANCH`). |
| uncoded / unidentified car | Uncoded: its Fleet code names nothing («0», «00»), so it is named by plate and type (`uncodedOf`). Unidentified: code and plate both name nothing; left off the free-car list and counted (`isUnidentified`; Round 32). |
| free-car groups | The free-car list's groups, in order: `roster`, `cashTransfer` (the cash setting's operations), `standing`, `other`, `uncoded` (`OPERATIONS_CREW_FREE_VEHICLE_GROUPS`, `operations.ts:2342-2361`). |
| Layer 3 | `shared/`, the layer below platform and modules (`docs/02-architecture/module-structure.md:13, 122`). |

---

## 1. Scope and non-goals

### 1.1 The problem and what v1 is for

- **CIT.** The CIT board shows one company-wide day, offers every car and every crew department's
  staff, ATM staff included (§1.3). The owner asked for cash vans and cash people only (C1) and one
  branch per board (Q-scope, Q-when).
- **ATM.** ATM has no crew planning screen. v1's output is the plan itself: the board on screen, and
  its Excel file, for the desks to read and hand on. Nothing downstream reads the ATM plan yet (G-14).

### 1.2 What this builds

1. **The CIT board per branch, cash only** (`/operations/crew-board`, D1–D4): one branch at a time,
   chosen in a «الفرع» selector; only cash vans (Fleet «التشغيل», X-1) on its rows, on its free-car
   list and in the save; only the branch's cash staff in its pools and in the save, ATM crew left out.
2. **«القطاعات»** (D5): a new tab of «البيانات المرجعية» (`/operations/catalogs`) beside «المناطق»,
   built as «أنواع التشغيل»: name, English name, dragged order, archive/restore, no delete, no seed.
3. **«لوحة تشغيلة الصراف الآلي»** (`/atm/crew-board`, D6–D12): one branch, one day. Each ATM van of
   the branch opens as a morning row; «+» beside its bin adds the evening row under it, in a night
   tone; a row may instead be «صباحي ومسائي». Columns «السيارة · القائد · أخصائي 1 · أخصائي 2 ·
   القطاع · الاتجاه · التوقيت · النوع · اللون/الحذف/+». One person per slot; a specialist may lead, a
   leader never takes a specialist's slot. Pools with their search only. No notes.
4. **«القادة والأخصائيون»** (`/atm/crew-roles`, D9): every ATM person of the branch with «قائد» /
   «أخصائي», a search, the branch selector.
5. **«موظفو الصراف الآلي — طاقم لوحة التشغيلة»** (D8): a card on `/atm/settings` naming the HR
   departments the ATM crew comes from (`atm.crewDepartmentIds`).

### 1.3 The CIT board today (what changes against)

| Part | What the code does | Evidence |
|---|---|---|
| Row and slots | One row per van per day, or a van-less row. Three slots: captain, specialist 1, specialist 2, each up to 2 people. Roles captain / specialist / dual; captain slot ← captain or dual, specialist slots ← specialist or dual. Direction (free text or an area), planned time (free text), type («النوع»), row colour, notes. | `crew/crew-assignment.model.ts:40-84`; `CREW_SLOT_CAPACITY`, `crewRoleOf`, `fitsCrewSlot` (`packages/contracts/src/modules/operations.ts:2094, 2115-2133`) |
| Grants | `authorize(key)` checks only that the key is held; the grant's scope is never read on the crew routes. | `apps/api/src/platform/rbac/rbac.middleware.ts:25-44`; `hasPermission` = `Object.hasOwn` (`apps/api/src/shared/types/index.ts:103-104`); `operations/crew/crew.routes.ts:30-53` |
| Repository | Organization-wide: no scope fields. | `crew/crew-assignment.repository.ts:12-14` |
| Board read | `board(date)` takes no caller. Rows: every Fleet roster row of the day, whatever its operation; the off-roster vans a crew row holds; the van-less rows. | `crew/crew.controller.ts:19-22`; `crew/crew.service.ts:276-417` |
| Free-car list | Every active car with no crew that day. The cash setting only groups the list; it removes no car. | `crew.service.ts:293-307, 327-332, 436-472`; contract `operations.ts:2342-2361` |
| Pool | `directory(date)` takes no caller: the HR employees of `operations.crewDepartmentIds`, widened to every branch copy; none ticked → whoever holds a requirements row. Nothing leaves ATM staff out. | `crew/crew-requirements.service.ts:213-336` (`:246-256`); `crew/crew-departments.ts:22-29` |
| Save | `plan(input, by)`, steps T1–T20 (§7.6): no branch or department is checked ("no department or other flag is checked", `crew.service.ts:532-534`); an off-roster van must be active and not in the workshop. | `crew.service.ts:496-1035` |
| Realtime | Crew audits carry no branch and the chokepoint forwards none, so only organization-wide holders of `operationsCrew.view` get a live signal. | `crew.service.ts:1007-1014`; `platform/audit/audit.service.ts:180-186`; `platform/realtime/realtime-publisher.ts:27-37, 62-66`; `realtime-rooms.ts:29-34` |

C1 in the code: a roster row is listed whatever its van's operation (`crew.service.ts:382-398`); the
free-car list offers every active car (`fleetActiveVehicles`, `operations/fleet-boundary.ts:35-59`);
the save takes any active off-roster van (T2, T11); the pool takes every employee of a ticked
department, ATM staff included (`crew-requirements.service.ts:246-256`).

### 1.4 Non-goals (v1) — the one list

- **Not carried onto the ATM board** (D11, DA-11), and told to the owner (§14.5): «الطاقم الثابت»
  (ATM has none yet, G-13); «ألوان الأنواع» (it writes `operationsCatalog.manage`); the direction
  box's «إضافة إلى القائمة» (it writes `/operations/areas`); the «محصنات» counts (ATM carries no
  secured shipments). Every other mention of this list points here.
- **«الطاقم الثابت» and «كشف الأطقم» on CIT are not split by branch** (D2; F-1). The board only loads
  the branch's standing crews (DC-12). The standing crew screen, its save and its «إضافة سيارة» list
  are unchanged (F-2). `PUT /operations/crew-board/requirements/:employeeId` («كشف الأطقم»'s flag
  write) stays company-wide (D2).
- **Downstream CIT readers are not narrowed** (D2): secured distribution, secured handover, the day
  board, leg assignment, the captain's app, and the two dialogs and four screens that read the
  unbranched board and pool (G-4, K-12).
- **CIT realtime for branch-scoped desks** (R-7, F-5), **the attendance page per branch** (F-3).
- **ATM extras not asked:** a sector → areas link (G-11); a sector filter or a required sector (G-17);
  any reader of the ATM plan downstream (G-14).
- **Cross-board double booking** (R-12, G-18).
- `/home/user/ATM` and `/home/user/Automation` are not touched.

---

## 2. Architecture

### 2.1 Components, collections and module crossings

```mermaid
flowchart TB
  subgraph WEB["apps/web"]
    CITW["CIT board page<br/>/operations/crew-board"]
    ATMW["ATM board page<br/>/atm/crew-board"]
    ROLW["Roles screen<br/>/atm/crew-roles"]
    CATW["«القطاعات» tab<br/>/operations/catalogs"]
    CARDW["Crew-departments card<br/>/atm/settings"]
    PIECES["CIT board pieces<br/>opt-in props P1–P6"]
    CITW --> PIECES
    ATMW -.->|"documented web exception, §10.3"| PIECES
  end
  subgraph CON["@ecms/contracts — pure"]
    ATMDEP["atm-departments.ts<br/>isAtmDepartmentName · atmCrewDepartmentSource"]
    AVAIL["crewAvailabilityFrom · attendanceBucket"]
    ATMRULES["atm-crew.ts<br/>slot, shift and plan rules"]
  end
  subgraph OPS["module operations"]
    CITAPI["crew/ — board, pool, save<br/>operations_crew_assignments (+ branchId)"]
    SEC["sectors/<br/>operations_sectors (new)"]
    OCAT["areas · shift types"]
    OFB["fleet-boundary.ts"]
  end
  subgraph ATMM["module atm"]
    ATMAPI["crew/ — board, save<br/>atm_crew_assignments · atm_crew_days"]
    ROLAPI["crew-roles/<br/>atm_crew_roles"]
    LEAD["leaders/ — the card's endpoints"]
    AFB["fleet-boundary.ts"]
    AOB["operations-boundary.ts<br/>catalogs, read-only"]
  end
  subgraph FLT["module fleet"]
    VK["vehicles/vehicle-kinds.ts<br/>the one walker · facts · kinds"]
  end
  subgraph PLAT["platform and shared"]
    SET["platform/settings"]
    DIR["platform/directory — HR"]
    RT["platform/audit + realtime"]
    BS["shared/base/branch-scope.ts<br/>crewActsInBranch · branchChoices"]
  end
  CITW --> CITAPI
  CATW --> SEC
  ATMW --> ATMAPI
  ROLW --> ROLAPI
  CARDW --> LEAD
  CITAPI --> OFB --> VK
  ATMAPI --> AFB --> VK
  ATMAPI --> AOB
  AOB --> SEC
  AOB --> OCAT
  CITAPI -->|"AtmSettingKeys.CrewDepartmentIds (contract key)"| SET
  ATMAPI --> SET
  LEAD --> SET
  CITAPI --> ATMDEP
  ATMAPI --> ATMDEP
  ROLAPI --> ATMDEP
  CITAPI --> AVAIL
  ATMAPI --> AVAIL
  ATMAPI --> ATMRULES
  CITAPI --> DIR
  ATMAPI --> DIR
  CITAPI --> BS
  ATMAPI --> BS
  ROLAPI --> BS
  CITAPI --> RT
  ATMAPI --> RT
  ROLAPI --> RT
```

- **Module crossings (§2.3):** Operations → Fleet and ATM → Fleet go through one Fleet file,
  `vehicle-kinds.ts`, each by its own boundary file. ATM → Operations is one read-only boundary over
  the catalogs (areas, sectors, shift types). **Operations imports nothing of ATM:** it reads ATM's
  crew-department setting by its contract key through `platform/settings`, and the ATM-department
  rule is a pure function in contracts (R-4).
- **New collections:** `operations_sectors`; `atm_crew_assignments`, `atm_crew_days` (the plan's
  version head), `atm_crew_roles`. `operations_crew_assignments` gains `branchId`, back-filled at boot
  (DC-6).

### 2.2 The save and realtime paths

```mermaid
sequenceDiagram
  participant W as Board page (CIT or ATM)
  participant S as POST save
  participant H as Fleet · HR · settings
  participant D as Collections
  participant R as Audit + realtime
  W->>S: branchId, date, rows (ATM also sends version)
  S->>S: branch rule: 400 OUT_OF_REACH, then 403 (crewActsInBranch)
  S->>H: van facts and kinds, people (HR branch, department, absence), ATM crew set — read before the transaction, hints
  S->>D: one transaction. CIT: T6–T19 over this branch's rows, ux_day_vehicle. ATM: day-head CAS on version (409 stale), other branches' rows (best-effort), deletes → updates → creates, ux_date_vehicle_slot
  S->>R: after commit — audit per row (CIT operations.crewAssignment, ATM atm.crewAssignment), and ATM signals atm.crewBoard with branchId
  S-->>W: the branch's board and changedCount
  R-->>W: CIT: organization-wide desks refetch. ATM: every desk of the branch refetches ['atm','crewBoard']
```

### 2.3 The module crossings and their lint block

| Edge | File | Takes | Fence |
|---|---|---|---|
| Operations → Fleet | `operations/fleet-boundary.ts` (exists) | re-exports Fleet's `vehicle-kinds.ts` (§5.1); its two vehicle reads become wrappers over it | unchanged |
| ATM → Fleet | `atm/fleet-boundary.ts` (new) | §5.3, read functions only | ATM block |
| ATM → Operations | `atm/operations-boundary.ts` (new) | areas (names and the direction store rule), sectors, shift types (§8.3) | ATM block |
| Operations → ATM | none | the setting `atm.crewDepartmentIds` by its contract key (`platform/settings`) and the pure resolver in contracts | — |

`eslint.config.js`, after the IT block (`:184-214`), one block: `files:
['apps/api/src/modules/atm/**/*.ts']`, ignoring the two ATM boundary files, patterns `**/fleet`,
`**/fleet/**`, `**/operations`, `**/operations/**`, and the platform-automation barrel pattern
(`**/platform/automation/*`, ADR-018) restated, because flat config replaces a rule's options (the IT
block's own warning, `:194-197`). No file under `modules/atm`
imports Fleet or Operations today (grep). The comment at `atm/atm-indexes.ts:1-3` ("ATM imports no
other module") is updated to name the two boundaries. The cross-module audit's edge table
(`docs/12-planning/cross-module-dependency-audit.md` §1.1) gains the rows above (S0, S4).

### 2.4 Alternatives considered

| Question | Options | Chosen, and why |
|---|---|---|
| How Operations learns the ATM crew departments (D4 needs D8's set) | (a) an `operations/atm-boundary.ts` re-exporting an ATM function — a two-way module edge (ATM → Operations and back), a lint block, a cycle pin; deleting ATM breaks Operations' compile (`docs/02-architecture/module-structure.md:15`). (b) A query contract ATM registers with the platform (`module-structure.md:84-89`) — a new platform seam for one list of ids. (c) The setting read by its contract key through `platform/settings`, and the rule as a pure function in `@ecms/contracts`. | **(c).** The settings registry already is the platform seam; the only shared logic is pure. Without ATM loaded the key is not declared and reads as `[]` (§5.4), so Operations still compiles and runs. |
| How ATM reads «المناطق», «القطاعات», «أنواع التشغيل» (D5) | (a) A read-only boundary file, lint-fenced — the repo's accepted form (`cross-module-dependency-audit.md:35-51`). (b) A platform query contract per catalog. (c) Copying the lists into ATM — two copies of the owner's data. | **(a).** Three small reads; (b) adds a platform seam the docs sanction but no module uses for a catalog yet; (c) invents data. The boundary takes catalogs only: absence/leave and the uncoded-car helpers come from `platform/directory` and contracts (§8.3). |
| How ATM reads Fleet (D8) | A boundary file over Fleet's `vehicle-kinds.ts` (the IT shape, `apps/api/src/modules/it/fleet-boundary.ts:1-17`), or a platform seam. | The boundary file, as IT, Operations and Gold do (`cross-module-dependency-audit.md` §1.1). |
| Legacy CIT rows without a branch (D2) | (a) Attribute every read (van's branch, else first member's). (b) An idempotent boot back-fill with the same rule. | **(b)** (DC-6). D2's "attributed at read time" is a designer decision, not the owner's (§3.2); the boot back-fill is the module's own pattern (`migrateCrewSlotsToArrays`, `operations.migration.ts:64-152`) and leaves one rule on every read. |
| The ATM web page (D12) | (a) One engine with a board adapter. (b) An ATM page assembled from the CIT pieces. | **(b)** (§10.3). |

---

## 3. Binding sources — the owner's words and D1–D12

### 3.1 The owner's words (verbatim, binding)

**Requests, 2026-12-01.** The English column says what each decides.

| # | Words | What it decides |
|---|---|---|
| — | «operations/crew-board — الشاشة دى عاوز زيها بس للATM بس مع بعض التغيرات» | An ATM board built like the CIT board, with the changes below. |
| A1 | «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه برضو» | A «القطاع» column before «الاتجاه», read from reference data. |
| A2 | «الملاحظات هنشيلها» | No notes on the ATM board. |
| A3 | «العربية اللى هتظهر الافتراضى انها شفت صباحى ولما ادوس على + اللى جمب اللى بيمسح العربيه يبقى يعتبر فيها صفين الاول الصباحى والتانى المسائى بلون مختلف» | A van opens as its morning row. «+» beside the bin adds its evening row under it, in another colour. |
| A4 | «العربيات اللى تظهر اللى هى متعينه ATM فقط والقادة والاخصائيين اللى متعينين من الhr انهم ATM» | ATM vans only; leaders and specialists HR places in ATM only. |
| A5 | «الجزء بتاع الفلاتر اللى فوق الاخصائيين والقادة اللى تحت السيرش شيله بس سيب السيرش» | The pools keep their search; the filter row under it is not shown (ATM only). |
| C1 | «وراجع كدا برضو شاشة نقل الاموال تاكد من حاجتين ان العربيات اللى ظاهره هناك نقل اموال بس والقادة والاخصائيين نقل اموال بس» | The CIT board shows cash vans only, and cash leaders and specialists only. |
| B1 | «شاشة ATM عاوز اعدل بس ان القادة واحد بس و أخصائي 1 يبقى 1 بس و أخصائي 2 يبقى 1 بس» | ATM only: one person in each of the three slots. |
| B2 | «وممكن احط اخصائى مكان القائد لكن العكس لا --- التعديلات دى فى ATM بس» | ATM only: a specialist may sit in the leader's slot; a leader may not sit in a specialist's slot. |
| B3 | «وعاوز شاشة اقدر احدد برضو هو اخصائى ولا قائد» | A screen to set whether a person is a leader or a specialist. |

**Answers to the session's questions, 2026-12-01.**

| # | Words | What it decides |
|---|---|---|
| Q-scope | «نقل الاموال و ATM كل فرع لوحده» | Both boards show one branch. |
| Q-sector | «قايمة في البيانات المرجعية» | «القطاعات» is a new list on «البيانات المرجعية» (`/operations/catalogs`), beside «المناطق», and not the ATM map's zones. |
| Q-shifts | «ممكن نعمل اوبشن لو هو هو الطاقم اللى هيكون صباحى ومسائى نعمل حاجه يبقى ان دا صباحى ومسائى لاكن لو هو عاوز يعمل صفين ل صباحى ومسائى وممكن حد يتكرر الصبح وبليل عادى خليه يتكرر ف صفيين» | Morning row by default; «+» adds the evening row in another colour; the same person may be on both; a row may instead be «صباحي ومسائي». |
| Q-when | «الاتنين مع بعض دلوقتي» | The CIT split ships now, in this same work. |
| Q-class | «مش الحركة فى داتا بتاعت العربيات كلها واقدر افلتر نقل اموال ولا ATM هى دى الداتا اللى انت تعرف منها» | A van is cash or ATM by Fleet's «التشغيل» field, read with Fleet's own classification (`operationKind`, `apps/api/src/modules/fleet/dashboard/dashboard-kinds.ts:22-34`). |

**Approvals, 2026-12-01.** «انطلق» (after the first requests: go). «كمّل، ولما الـ CI يخضر أدمجه»
(continue, and merge once CI is green): the approval to build this scope and merge the pull request
when its checks pass.

**Standing rules recorded with the requests** (English in the record): "CIT board behaviour unchanged
except C1 fixes (if leaks found). No changes in ATM legacy repo or Automation. No invented data; GAP
when unclear. Formal Arabic UI."

### 3.2 The decisions D1–D12 (verbatim)

D1–D12 were decided by the implementing session from the owner's words above, inside the scope the
owner approved. They are not the owner's words. Where this spec departs from one, §4.1 says why;
DC-6 replaces D2's read-time attribution with a boot back-fill (§2.4; Review log).

```text
D1 Per-branch boards (owner). Both /operations/crew-board (CIT) and the new ATM board show ONE branch.
   A user whose grant is branch-scoped sees only branches in reach; an organization-scoped user picks the
   branch (selector in the header, remembered). The branch is resolved and checked SERVER-SIDE (never trust
   a client branchId): ATM via its branch-scope helpers (atm/shared/branch-scope.ts, keyReachesBranch);
   CIT must gain the same server-side reach check for operationsCrew.view/plan (operations has no
   scopeSelector today — design how, reusing the platform's scope tools, without changing other operations
   screens).
D2 CIT rows get `branchId`. Legacy rows (no branchId) are attributed at READ time: the vehicle's branch,
   else the branch of its first crew member; nothing is migrated in bulk. A save writes branchId. Downstream
   readers of operations_crew_assignments (secured distribution, dispatch, day board, assignments, captain
   mobile app) keep reading every row of the day exactly as today — no behaviour change there. One person,
   one row per day (Q11) stays company-wide. Standing crew and «كشف الأطقم» are not split in this work
   (record as follow-up) except that the board only loads/offers the selected branch's vans and people.
D3 CIT vehicles = cash vans only (owner C1). A van is cash when Fleet says so: its «التشغيل» operation is
   in `operations.cashTransferOperationIds` when that setting is non-empty, else Fleet's own name rule
   (dashboard-kinds.ts operationKind → 'cash'). Expose this through Fleet's boundary (Fleet owns the rule;
   do not copy it). Applies to: roster rows offered on the board, the «بدون سيارة» list, and the save
   (a NEWLY placed non-cash van is refused). A row ALREADY SAVED on a non-cash van still shows (nothing
   silently disappears) with a notice so the desk can clear it. If the branch has zero cash vans, the board
   says so and points to the Fleet «التشغيل» field.
D4 CIT people = cash staff only (owner C1): the crew departments setting (operations.crewDepartmentIds),
   restricted to the selected branch, EXCLUDING anyone in the ATM crew departments (D8). Unconfigured
   fallback unchanged.
D5 «القطاعات» reference list (owner): a new catalog kind on /operations/catalogs «البيانات المرجعية» beside
   «المناطق», modelled exactly on «أنواع التشغيل» (shiftTypes): name/nameEn, order (drag), active/archive,
   no delete, no seed, writes operationsCatalog.manage. Used ONLY by the ATM board (the CIT board is
   unchanged apart from D1–D4). The ATM board receives sectors + directions (operations areas) + «النوع»
   (operations shift types) inside its own GET payload through an ATM→Operations read boundary, so ATM
   readers need only the ATM key.
D6 ATM crew board — data: its own collection `atm_crew_assignments` in the ATM module (never the operations
   collection: downstream would leak). Row: branchId, day, vehicleId|null, shift 'morning'|'evening'|'both',
   sectorId|null, direction (string, same rules as CIT), plannedTime, shiftTypeId|null («النوع»), rowColour,
   leaderEmployeeId|null, specialist1EmployeeId|null, specialist2EmployeeId|null (ONE each — owner B1).
   NO notes (owner A2). Uniqueness for live rows with a van: per (day, vehicle) either one 'both' row, or at
   most one 'morning' and one 'evening'. A person may not be in two rows of the SAME shift ('both' counts
   for both); morning and evening may repeat the same person (owner).
D7 ATM slots (owner B1/B2): leader slot accepts a leader OR a specialist; specialist slots accept
   specialists only (a leader may not be placed there). Role comes from D9. A person with no role recorded
   counts as a specialist (the CIT convention).
D8 ATM people: HR employees of the ATM crew departments of the selected branch — a new setting
   `atm.crewDepartmentIds` with a picker card on /atm/settings (pattern: LeaderDepartmentsCard), falling back
   to the departments named «الصراف الآلي»/ATM exactly as atm/leaders/leader-list.ts does. ATM vehicles:
   Fleet operationKind 'atm' (same boundary as D3), active vans of the selected branch. Board rows = Fleet
   duty rows of the day for ATM vans of the branch + saved rows; «بدون سيارة» = the branch's other active
   ATM vans.
D9 ATM roles screen (owner B3): «القادة والأخصائيون» — every ATM person of the branch (D8) with a choice
   قائد / أخصائي, search, branch selector; stored in `atm_crew_roles` (employeeId, role, branchId);
   audited; edit needs atmCrew.plan (CIT precedent: «كشف الأطقم» edits need operationsCrew.plan).
D10 ATM shifts (owner, confirmed): every van shows a MORNING row by default. A «+» button beside the row's
   delete button adds the EVENING row of the same van directly under it, starting empty, drawn in a
   distinct evening tint with an «مسائي» chip. A row's shift can be switched to «صباحي ومسائي» (one row,
   same crew both shifts) when the van has no evening row. Deleting the evening row removes it; the morning
   row stays. Evening tint wins over type/hand-picked colour on evening rows; morning and 'both' rows keep
   the existing colour rules. Legacy ATM shift windows 06:00–16:00 / 16:00–06:00 (contracts atm.ts) are the
   shift meaning.
D11 ATM board — columns: السيارة · القائد · أخصائي 1 · أخصائي 2 · القطاع · الاتجاه · التوقيت · النوع ·
   اللون/الحذف/+ . Pools: leaders/specialists with the SEARCH ONLY — the requirement-flag filter row under
   the search is not shown (owner A5); CIT pools unchanged. Carried over from CIT: day picker + past day
   read-only, counts, add row without a van, Excel export, undo, save with version/rebase, realtime,
   absent/leave warnings, swap. NOT carried in v1 (say so to the owner): standing crew «الطاقم الثابت»
   (ATM has none yet). Permissions: atmCrew.view, atmCrew.plan (new ATM keys, ATM page `atm.crew-board`,
   route /atm/crew-board, roles page /atm/crew-roles, nav under ATM after /atm/control), seeded to
   super-admin only, branch/org scope.
D12 Web strategy: no copy of the 2,400-line CIT page. Either (a) one board engine with a board adapter
   used by both pages, or (b) an ATM page assembled from the CIT pieces with its own row model — the design
   doc must pick one with reasons and a test plan that keeps every CIT spec green. Cross-module web imports
   are a documented exception, stated once in the design.
```

**How this spec applies them** (rule + pointer):

| D | Applied as | Where |
|---|---|---|
| D1 | An in-page «الفرع» selector on both boards and the roles screen, options from the server, narrowed by the top bar (R-1). Operations gains a server-side reach check from shared tools. | §7.1, §8.5, §10.1 |
| D2 | `branchId` on CIT rows, back-filled at boot (DC-6); opt-in `branchId` on the reads (X-2). | §7.4–§7.9, §7.12 |
| D3 | As written (X-1 for the contract comment). | §5.1–§5.2, §7.10 |
| D4 | As written, with X-4, X-5 and R-5 (the ATM set is widened before it is excluded). | §5.4, §7.11 |
| D5 | `operations_sectors`, `/operations/sectors`. | §6, §8.3 |
| D6 | Plus a day head `atm_crew_days` (X-6) and a derived `vanSlot` (X-7). | §8.1–§8.2 |
| D7 | `atmCrewSlotFits`. | §8.1 |
| D8 | Plus ATM branch links (X-9); the crew departments widened (R-5). | §5.3, §5.5, §8.6 |
| D9 | One row per person (X-10). | §9 |
| D10 | As written; what the tint overrides: DA-10. | §10.9 |
| D11 | As written. Not carried: the one list of §1.4. | §10.8, §11 |
| D12 | **(b)**, with six opt-in props. | §10.3–§10.4 |

---

## 4. Decisions of this spec

Each row is the rule and where it is built; the evidence is in the section it points to.

### 4.1 Where the code disagrees with a decision (X-n) — the smallest correction

| # | Decision | What the code says | Correction | Where |
|---|---|---|---|---|
| X-1 | D3 "else Fleet's own name rule" | The contract calls a name match on this setting "legacy bug H5" and empty "NO FILTER" (`packages/contracts/src/modules/operations.ts:2738-2749`). | D3 stands **for the board only**: Q-class chose Fleet's rule. The contract comment is rewritten; the standing crew's «إضافة سيارة» keeps "empty = no filter" (F-2). | §5.2 |
| X-2 | D2 "downstream readers keep reading every row of the day" | Two downstream dialogs read the board endpoint and six screens read the pool endpoint. | `branchId` is opt-in on both reads; without it the answer is today's. | §7.2, G-4, K-12 |
| X-3 | D1 names only branch- and organization-scoped grants | Scopes are also `own`, `section`, `department` (`packages/contracts/src/common/index.ts:111`); today every holder plans the whole company (`rbac.middleware.ts:25-44`). | Plan with `crewActsInBranch`; CIT reads `own` → home. | §7.1, R-2 |
| X-4 | D4 "unconfigured fallback unchanged" | The fallback is company-wide (`crew-requirements.service.ts:249-256`). | The fallback's source is unchanged; the branch filter and the ATM exclusion apply to it too. | §7.11 |
| X-5 | D4 "restricted to the selected branch" | The save reads a person through the directory seam, which answers `branchId` and `departmentId` (`apps/api/src/platform/directory/index.ts:24-31`). | Pool and save both filter on the employee's HR branch. | §5.4 |
| X-6 | D6/D11 "save with version" over `atm_crew_assignments` alone | D6's person rule spans rows, so no unique index holds it (write skew). | A day head `atm_crew_days` whose `version` every save moves by compare-and-set. | §8.2 |
| X-7 | D6 "either one 'both' row, or at most one 'morning' and one 'evening'" | A unique index on (date, vehicle, shift) lets `morning` and `both` coexist. | A derived `vanSlot` (`main` / `evening`) under a unique partial index. | §8.2 |
| X-8 | D5/D8/D12 "ATM reads Fleet and Operations" | "ATM imports no other module" (`apps/api/src/modules/atm/atm-indexes.ts:1-3`), true today. | Two boundary files of read functions and one lint block. | §2.3 |
| X-9 | D8 "people of the selected branch" | ATM branch links make a source work as its target (`atm/branch-links/link-context.ts:1-22`). | "Of the branch" = filed as the branch (`branchesFiledAs`). | §5.5 |
| X-10 | D9 `atm_crew_roles (employeeId, role, branchId)` | A role is a fact about the person, and HR may move the person. | One row per employee; `branchId` records where it was set. | §8.2 |
| X-11 | D11 "swap" carried | `crew-swap.ts` hard-codes CIT's capacity, slot rule and fields (`apps/web/src/modules/operations/lib/crew-swap.ts:45, 60-66, 265, 303`). | A `SwapModel` parameter (P6); ATM swaps only within one shift. | §10.4, §10.12 |
| X-12 | D5 "ATM readers need only the ATM key" + realtime | Catalog topics are joined only by `operationsCatalog.manage` holders (`platform/realtime/realtime-registry.ts:72-78`). | Accepted: catalog edits reach an ATM board live only for holders of both keys. | §11.3 |
| X-13 | D11 "realtime" on a branch-scoped board | Audit signals carry no branch (`platform/audit/audit.service.ts:35-41, 180-186`). | A branch signal topic `atm.crewBoard`. | §11.3 |

### 4.2 Resolutions (R-n)

| # | Point | Resolution | Where |
|---|---|---|---|
| R-1 | Where the branch is chosen (D1, D9) | One rule for the three screens: the in-page «الفرع» selector, `?branch=`, remembered, its options from the server and narrowed by the top bar. The ATM map keeps `branch` among its remembered filters (`apps/web/src/modules/atm/pages/MachineMapPage.tsx:164-165, 224-236, 270-281`). The map's zone save is filed under the top-bar branch (DM-12) to stop a tab saving one branch's draft over another; here the branch is in the address and the body, and the ATM version is per (branch, date), so a draft lands only on the branch and version it read. | §7.3, §8.5, §10.1 |
| R-2 | Who may plan a branch | **Plan:** both boards and the ATM role PUT use `crewActsInBranch` (`shared/base/branch-scope.ts`, new): the key reaches the whole branch; **or** one of its delegated department copies sits in that branch (a delegate keeps planning the branches the copies sit in); **or** a finer grant with no reach list (department, section, own) acts at home. It is documented there as the crew boards' exception to that file's rule that finer grants "read, and never write" (`branch-scope.ts:6-8`; ATM's header, `atm/shared/branch-scope.ts:7-9`). **Read:** different on purpose for `own` only — CIT reads `own` → home (X-3), because today's `own` holders plan the whole company; ATM reads `own` → nothing (as the map's DM-10), because `atmCrew.*` are new keys with no holder. The context's shape and default are one pure shared function, `branchChoices`. | §7.1, §8.5 |
| R-3 | The Fleet export | One Fleet file, `apps/api/src/modules/fleet/vehicles/vehicle-kinds.ts`: the operation ids of a kind, the **one** active-vehicle walker (optional operation and branch filters) and the **one** facts reader. Operations' `fleetActiveVehicles` and `fleetActiveVehiclesByIds` become wrappers over them. The cash setting's interplay with Fleet's rule stays in Operations (`crew/cash-vans.ts`). | §5.1–§5.3 |
| R-4 | How Operations reads the ATM crew departments (D4 needs D8's set) | **No module import.** Operations reads `AtmSettingKeys.CrewDepartmentIds` through `platform/settings` as a contract key, and the department rule is a pure function in `@ecms/contracts` (`atm-departments.ts`, beside `expandOrgUnitSelection`). ATM's only Operations crossing is the catalogs boundary. | §2.3, §2.4, §5.4 |
| R-5 | Raw or widened ATM crew departments | **Widened, one reading everywhere:** the ATM board, the roles screen, the card and the CIT exclusion read `atm.crewDepartmentIds` widened to every branch copy by one pure function (`atmCrewDepartmentSource`). The maintenance leader list (`atm.maintenanceLeaderDepartmentIds`) keeps its raw reading, unchanged. | §5.4, §5.5, §8.4 |
| R-6 | Which existing specs change | Per slice, listed in Appendix C. The ATM slices (S4, S6, S7) edit none of the CIT web specs; the catalog-tab case of `operations-i18n.spec.ts` belongs to S1. | App. C |
| R-7 | Live updates for branch-scoped desks | CIT is unchanged (a branch-scoped CIT holder gets no live signal today either, G-5); ATM's board is new and carries a branch signal. The same pattern on CIT is F-5, for the owner. | §7.8, §11.3 |
| R-8 | Operations manifest version, navigation counts | One bump, `0.15.0 → 0.16.0`, by S1; S2 adds a route inside an existing prefix. Only ATM adds navigation rows (161 → 163). | §6.2, §11.1 |
| R-9 | D2 lists the standing crew as "not split" | Consistent with D2's own exception: the board loads only the branch's standing crews (DC-12); the standing crew screen is unchanged (F-1). | §7.12 |
| R-10 | «بدون سيارة (n)» numbering | CIT: day-wide (DC-11). ATM: within its own (branch, date) board (DA-24). | §7.5, §10.7 |
| R-11 | The Excel file name | One gap for both boards (G-6). | §14.2 |
| R-12 | The same person on a CIT row and an ATM row the same day | New seats are disjoint: CIT refuses ATM-department people (DC-9, widened by R-5) and ATM offers only them. A CIT seat held from before can double-book (G-18). | §14.2 |
| R-13 | The word «القطاع» | The ATM map names its zones «قطاع / القطاعات» (D-M1, `docs/12-planning/atm-map-zones.md:83`); the owner chose a separate list (Q-sector). English keeps them apart ("Zones" on the map, "Sectors" here), and the catalog's order hint names the ATM board as its reader. | App. A.4 |

### 4.3 CIT designer decisions (DC-n) — the narrowest choice that keeps D1–D4 true

| # | Decision | Owner source | Why |
|---|---|---|---|
| DC-1 | `branchId` is an optional query parameter on `GET /operations/crew-board` and `GET /operations/crew-board/directory`; absent means today's answer — the governing rule's named exception (K-12). The board page always sends it on the POST; a POST without it (a tab opened before the deploy) is filed under the caller's one plannable branch, else 400 `OPERATIONS_CREW_BRANCH_REQUIRED`. A new `GET /operations/crew-board/context` lists the branches. The board's save is branch-checked; `PUT /requirements/:employeeId` («كشف الأطقم») stays company-wide (D2). | Q-scope, Rule | X-2; §7.2. |
| DC-2 | «الفرع» is the first control of the board's filter bar, kept as `?branch=` and remembered with `useRememberedFilters`; its options come from the server's context, which follows the top bar's narrowing. | Q-scope, D1 | The ATM map and register do the same (R-1). |
| DC-3 | Read reach is `crewReadableBranches(ctx)`: `organization` → every active branch, or the top bar's only; `branch` / `department` → the key's reach lists, else home; `section` → home; `own` → home (X-3). | D1 | Built from `scopeSelector` + `branchScopeBranches` (§7.1). |
| DC-4 | Plan reach is `crewActsInBranch(ctx, 'operationsCrew.plan', X)` (R-2). A save needs read and plan reach. | D1 | §7.1. |
| DC-5 | A branch outside read reach (query or body) → 400 `{ field: 'query.branchId' \| 'body.branchId', code: 'OUT_OF_REACH' }`. Readable but not plannable → 403. | D1 | The shared `narrowToBranch` answer (`shared/base/branch-scope.ts:65-80`; the map's DM-11). |
| DC-6 | A row's branch is its stored `branchId`. An idempotent boot back-fill sets it where the field is absent: the van's Fleet branch (deleted and inactive vans included), else the HR branch of the first crew member in `crewMembers` order (`crew/crew-slots.ts:32-41`), else `null` — **unattributed**. An unattributed row is shown only to an organization-wide holder of `operationsCrew.view`, on whichever branch board they open, tagged «بلا فرع»; their save files it under that branch. | D2 | Nothing silently disappears: an unattributed row can still carry «محصنات», which downstream shows (G-2). One rule on every read (§2.4); history is attributed at back-fill time (K-11). |
| DC-7 | One van, one live row a day stays company-wide (`ux_day_vehicle`, `crew/crew-assignment.model.ts:142-149`). A van held by another branch's row is never offered and never released by this branch's save, even when that row is blank: 409 `OPERATIONS_CREW_VEHICLE_TAKEN`. | D2 | A branch never writes another branch's row. |
| DC-8 | A newly placed van (`takesVan`, T10), on the Fleet roster or not, must have Fleet branch = X (422 `OPERATIONS_CREW_VEHICLE_OTHER_BRANCH`) and be cash (422 `OPERATIONS_CREW_VEHICLE_NOT_CASH`). A van a row already holds is not asked again. | C1, D1, D3 | Round 24's "a van already held stays" shape. |
| DC-9 | A newly placed person must have HR branch = X and not be in an ATM crew department (DC-17): 422 `OPERATIONS_CREW_MEMBER_NOT_OFFERED`, detail `code` `OTHER_BRANCH` or `ATM_CREW`. Someone already on that row stays (`seatedOf`, T12). There is still no check that a person sits in the CIT crew departments; the comment at `crew.service.ts:532-534` is amended, not reversed. | C1, D4 | It enforces the two facts this work adds. A general department gate was never asked and would refuse every specialist without a requirements row on an unconfigured install (`packages/contracts/src/modules/operations-crew-plan.spec.ts:207-211`). |
| DC-10 | The branch pool = (configured crew list, or the fallback) ∩ HR branch X − ATM crew departments. Leave out anyone holding a row of another branch's board that day (Q11 would refuse them). A new `seated` list names the people on X's rows who are not in the pool, so their chips have names; they are never offered. | C1, D4 | Without `seated` their chips would read «شخص غير معروف» (`apps/web/src/modules/operations/pages/CrewBoardPage.tsx:502-503`). |
| DC-11 | «بدون سيارة (n)» uses the day-wide number (all branches, in creation order), the number secured distribution and the day board print (`looseNumbersOf`, `operations/shipments/shipment.service.ts:838-853`). The answer carries `looseNumbers` and `looseTotal`. | Rule | Today the number is the row's place among the day's rows (`apps/web/src/modules/operations/lib/crew-plan.ts:1161-1164`), which equals downstream only while the board shows the whole day (G-3). |
| DC-12 | On the board, «الطاقم الثابت» loads only standing crews whose van's Fleet branch is X (`standingVehicleIds`). Standing members not in X's pool are left off, counted and shown in a toast. The standing crew screen is unchanged. | D2 | Otherwise every other branch's standing crew would count as «ظلّ في القائمة» (`apps/web/src/platform/localization/i18n.ts:30978-30979`). |
| DC-13 | A row already saved on a non-cash van is listed with `notCash: true`, an amber tag under the van code, and one notice. Such a row that is blank and carries no leg is not listed: there is nothing to clear. | C1, D3 | "Nothing silently disappears." |
| DC-14 | When X has no active cash van, the board shows a notice pointing at the «التشغيل» field (a link to `/fleet/vehicles` for a holder of `fleetVehicle.view`). | D3 | Covers an unset setting and a Fleet catalog in which Fleet's rule finds no cash item. |
| DC-15 | The audit of a created row includes `branchId`; an update that files an unattributed row records `branchId: null → X`. Realtime is unchanged (R-7). | — | An audited field change is audited. |
| DC-16 | Changing the branch with unsaved work goes through the leave dialog, as changing the day does (`CrewBoardPage.tsx:1324-1330`). A draft starts again on a new (day, branch) and is never rebased across branches. | D1 | A draft of A must never land on B's rows. |
| DC-17 | The ATM set the pool and the save exclude is `resolveAtmCrewDepartmentIds()` (`operations/crew/crew-departments.ts`, §5.4): ATM's setting read by its contract key, widened by the contracts resolver — the same set the ATM board reads. | C1, D4 | R-4, R-5. |

### 4.4 ATM designer decisions (DA-n) — the owner and D5–D12 did not fix these

| # | Decision | Owner source | Why |
|---|---|---|---|
| DA-1 | The day is a Cairo calendar string `date: 'YYYY-MM-DD'`; default tomorrow on the Cairo calendar; past = `date < today(Cairo)`. | — | ATM keys days as strings (`atm/settlements/plans/plan.model.ts:27, 51`); the CIT board defaults to tomorrow (`operations/crew/crew.service.ts:179-182`) and locks a past day (T1). |
| DA-2 | The save body and the role PUT carry `branchId`, which is the branch written: resolved through the links, then 400 `OUT_OF_REACH` outside `atmCrew.view` reach, then 403 unless `crewActsInBranch(ctx, 'atmCrew.plan', b)` for a branch `b` filed as it. | Q-scope | CIT's DC-5, so both boards answer alike. `BRANCH_MISMATCH` (`atm/settlements/shared/settlement-context.ts:99-106`) is not used: no second source of the branch exists to mismatch. |
| DA-3 | Row keys `van:<id>` (the van's main row), `van:<id>:evening`, `loose:<id>`, `new:<n>`. Every van of the board draws a main row: its saved main row, else a blank «صباحي» row — also an off-roster van whose only saved row is its evening row. The evening row is always drawn directly under its van's main row. | A3 | CIT's key scheme (`lib/crew-plan.ts:99-104`) plus one form; "directly under". |
| DA-4 | A chip dragged from a seat moves (it leaves that seat). A chip taken from a pool or a slot's list is placed, and leaves only a seat that would clash with the target's shift. | Q-shifts | The only reading under which «ممكن حد يتكرر الصبح وبليل» is reachable by hand and a move is still a move. |
| DA-5 | A drop on a filled slot is refused («الخانة ممتلئة»), never displaces. | B1 | CIT's rule (`crew-plan.ts:220-236`); with one per slot it is the common case. |
| DA-6 | A drop on the row: a leader → the leader's slot; a specialist → «أخصائي 1», then «أخصائي 2». The leader's slot takes a specialist only when aimed at. | B2 | B2 allows it; a drop on the row does not put a specialist in charge unasked. |
| DA-7 | Shift switch: a van's main row toggles «صباحي» ⇄ «صباحي ومسائي» («صباحي ومسائي» refused while the van has an evening row); a van-less row takes any of the three; an evening row has none. A switch that would seat a person twice in one shift is refused, naming the person. | Q-shifts | D6's two rules, shown on screen before the save refuses them. |
| DA-8 | The bin: a roster van's main row is emptied (its evening row stays); an off-roster van's main row is deleted with its evening row (one step); an evening row and a van-less row are deleted. | A3 | CIT's bin (`crew-plan.ts:322-345`); an evening row never stands without its main row on screen (DA-3). |
| DA-9 | «+» shows on a main row with a van, shift «صباحي», no evening row, while planning. | A3 | A «صباحي ومسائي» row has no second row to add. |
| DA-10 | Evening rows wear a hatched night tone with an «مسائي» chip (moon icon). On evening rows only, the tone replaces both the type's colour and a hand-picked colour: the colour picker is hidden and `rowColour` is null (the contract refuses another). Morning and «صباحي ومسائي» rows keep CIT's colour rules. | A3, D10 | Hatching tells it from all twenty palette tints (`operations/components/shift-type-look.tsx:48, 58, 78, 98`) without relying on colour. |
| DA-11 | Not carried in v1: the list of §1.4. | D11 | Each writes or reads an Operations surface ATM readers do not hold; the owner is told (§14.5). |
| DA-12 | «تبديل بين سيارتين» only between two rows of the same shift. | — | X-11. |
| DA-13 | Roles: a toggle saves at once (one `PUT` per person, audited), as «متطلبات الطاقم» does (`operations/crew/crew.routes.ts:66-86`). A person with no role recorded shows «أخصائي» with «لم يُحدَّد بعد». | B3 | The rollout must see who is not set yet. |
| DA-14 | A person seated on the day who is no longer of the branch's crew, and a van saved on the day that is no longer an active ATM van of the branch, are still shown on their row, marked, and kept by the save; neither is offered for a new seat. | A4 | D3's "nothing silently disappears", on ATM. |
| DA-15 | Excel adds «الوردية» after «السيارة». | A3 | On paper the two rows of one van are otherwise indistinguishable (the tone does not export). |
| DA-16 | A row holding anybody but missing its leader or a specialist shows ⚠; the save never refuses a short crew. | B1 | CIT's mark (`crew-plan.ts:146-149, 436-444`) with one-per-slot counts. |
| DA-17 | Absent / on leave: the pool fades the person, a drop refuses them, the save refuses them only where newly placed; a seat held before the absence stays. | — | CIT's rule (T14; `crew-requirements.service.ts:81-125`), through the same pure decision (`crewAvailabilityFrom`, §8.3). |
| DA-18 | The person-per-shift rule and the van-per-slot rule hold company-wide for the date across ATM boards. The van half is guarded by `ux_date_vehicle_slot`; the person half is a read inside the save's transaction that another branch's concurrent save does not serialize with, so it is best-effort (G-20). | D6 | One person, one van, whatever ATM board planned them. A new seat is of the board's branch and HR places a person in one branch, so a cross-branch clash needs a branch link or a seat kept from before. Across the two boards: R-12. |
| DA-19 | `atm.crewDepartmentIds` holds department ids read as company departments, widened to every branch copy (R-5); the card lists each department with its branch. It stays a separate setting from the maintenance leader list (§8.4). | D8 | One reading on both boards; the owner's fix on CIT (`crew-departments.ts:3-13`). |
| DA-20 | Audit topics `atm.crewAssignment`, `atm.crewRole`; branch signal `atm.crewBoard`. | — | X-13. |
| DA-21 | No new realtime topic for catalogs; three web rows add `['atm','crewBoard']`. | — | X-12. |
| DA-22 | «الفرع» is the first control of the ATM board's filter bar and of the roles screen's toolbar, `?branch=`, remembered, options from `GET /atm/crew-board/context` (R-1). | Q-scope, D1, D9 | One rule on the two boards. |
| DA-23 | `canPlan` on the board, the context and the roles screen = `!past` (board only) `&& crewActsInBranch(ctx, 'atmCrew.plan', branch)` (R-2). | D1 | The same plan rule as CIT. |
| DA-24 | The ATM board numbers its van-less rows «بدون سيارة (n)» within its own (branch, date) board, in creation order, then the rows added on screen. | — | Nothing downstream reads the ATM plan (R-10, G-14). |

---

## 5. Classification — vans by Fleet «التشغيل», people by HR departments

### 5.1 Vans: one Fleet export — `apps/api/src/modules/fleet/vehicles/vehicle-kinds.ts` (new, Fleet-owned, R-3)

Fleet owns the classification: «التشغيل» is `vehicle.operationId` (`fleet/vehicles/vehicle.model.ts:34,
71`, nullable; index `ix_operation`, `:107`), and its name rule is `operationKind`
(`fleet/dashboard/dashboard-kinds.ts:22-34`; `idsOfKind`, `:63-67`). A van's branch is
`vehicle.branchId` (`vehicle.model.ts:41, 75`: required on create, but rows predating the rule may
still hold `null`). This file is the **only** Fleet vehicle walker and the **only** facts reader both
boards use; neither copies the rule.

```ts
export type { FleetKind } from '../dashboard/dashboard-kinds';            // 'cash' | 'atm'
export interface FleetKindVehicle {
  vehicleId: string; code: string; plateNumber: string; typeId: string;
  branchId: string | null; operationId: string | null; active: boolean;  // active = status 'active' && !isDeleted
}
/** The «التشغيل» items Fleet counts as `kind`: `operationKind` over every live item of kind
 *  'operation' (`fleetCatalogItemRepository.listKind`), archived items included. */
export const fleetOperationIdsOfKind: (kind: FleetKind) => Promise<string[]>;
/** THE walker: every active, non-deleted car, in code order, a full page at a time
 *  (`fleetVehicleRepository.listVehicles`); `operationIds` / `branchIds` narrow it in the query
 *  (`ix_operation`); an empty `operationIds` answers []. */
export const fleetKindActiveVehicles: (filter?: {
  operationIds?: readonly string[]; branchIds?: readonly string[];
}) => Promise<FleetKindVehicle[]>;
/** These cars' facts in one read (`findByIdsSystem`), deleted and inactive ones included
 *  (`active: false`). A missing id is absent from the map. */
export const fleetVehicleFactsByIds: (ids: readonly string[]) => Promise<Map<string, FleetKindVehicle>>;
```

`operations/fleet-boundary.ts` (read-only by contract, `:6-8`) re-exports the three, and its own two
vehicle reads become wrappers over them, with their answers unchanged:
- `fleetActiveVehicles()` (`:35-59`) = `fleetKindActiveVehicles()` mapped to `FleetVehicleOption`
  (`:21-26`), which gains `branchId` and `operationId`;
- `fleetActiveVehiclesByIds(ids)` (`:76-85`) = `fleetVehicleFactsByIds(ids)` kept where `active`,
  mapped to id → code.

IT's own walk of the same list (`apps/api/src/modules/it/fleet-boundary.ts`) is not changed by this
work.

Spec `vehicle-kinds.spec.ts`: «نقل أموال», «نقل اموال» and "Cash transit" → cash; «ATM» → atm;
«ملاكى» → neither; **over-inclusion, pinned as Fleet's substring rule** (`dashboard-kinds.ts:29-31`):
«نقل موظفين» → cash, «نقل ATM» → cash (G-10), English "Treatment" → atm; archived items included;
inactive and deleted cars absent from the walk and present (`active: false`) in the facts; a branch
filter; `[]` operation ids → `[]`. The over-inclusion cases are why §13.1 item 1 is a deploy gate.

`docs/12-planning/fleet-module-design.md` §9.4 (the OPS boundary) gains one line naming this file as
Fleet's export for both boards.

### 5.2 The cash rule with the Operations setting — `apps/api/src/modules/operations/crew/cash-vans.ts` (new)

- `cashOperationIds(): Promise<ReadonlySet<string>>` — D3: the setting
  `OperationsSettingKeys.CashTransferOperationIds` when it names anything, else
  `fleetOperationIdsOfKind('cash')` (body: Appendix B.3). `isCashVan(ids, operationId)` — a van with no
  «التشغيل» (`operationId: null`) is never cash (G-1).
- Read **once per request**: the board, the pool and the save each call it once and pass the set down.
- The setting is Operations' own (`operations/operations.settings.ts:7-18`), so its interplay with
  Fleet's rule lives here, not in Fleet (R-3).
- **X-1.** The contract comment calls a name match "legacy bug H5" and empty "NO FILTER — every vehicle
  is offered" (`packages/contracts/src/modules/operations.ts:2738-2749`; the same stance at
  `apps/api/src/modules/operations/standing-crew/standing-crew.service.ts:193-209`). H5 was an exact
  match on a misspelled word that "never matches real data" (`docs/12-planning/fleet-module-design.md:646`).
  Fleet's rule is a substring test (`dashboard-kinds.ts:29-31`), and Fleet's dashboard already counts
  cash vans with it (`fleet/dashboard/now.service.ts:756-775`). The comment is rewritten (§7.13); the
  setting's description in the settings UI stays true for the standing crew
  (`operations.settings.ts:10-11`).
- The unbranched board keeps its own `designated` grouping exactly as today (`crew.service.ts:303-307`).

### 5.3 ATM vans — `apps/api/src/modules/atm/fleet-boundary.ts` (new, read functions only)

```ts
// The ONE place ATM touches Fleet (this spec §5.3). READ functions only — no repository is exported,
// so ATM holds no Fleet write method (the IT shape, it/fleet-boundary.ts:1-17).
export const atmOperationIds: () => Promise<string[]>;                       // fleetOperationIdsOfKind('atm') — D8
export const atmVans: (branchIds: readonly string[], operationIds: readonly string[]) =>
  Promise<FleetKindVehicle[]>;                                                // fleetKindActiveVehicles({ operationIds, branchIds })
export const vanFacts: (ids: readonly string[]) => Promise<Map<string, FleetKindVehicle>>; // fleetVehicleFactsByIds
/** Fleet's roster («تعيين السيارات») for one day — plain values, never the documents. */
export const dutyRowsOn: (day: Date) => Promise<{ vehicleId: string; dutyAssignmentId: string;
  driverEmployeeIds: string[] }[]>;   // fleetDutyAssignmentRepository.findForDate (roster/duty-assignment.repository.ts:41-47)
export const vansInWorkshop: (ids: readonly string[], day: Date) => Promise<ReadonlySet<string>>;
  // fleetVehicleService.openVisitVehicleIds — Fleet's own seam (operations/fleet-boundary.ts:86-99)
export const vehicleTypeNames: () => Promise<Map<string, LocalizedString>>;  // vehicle-types listAll
```

`day` for Fleet is the Cairo date at UTC midnight (``new Date(`${date}T00:00:00.000Z`)``), the stamp
the roster writes (`fleet/roster/duty-assignment.model.ts:10-11`). G-10: Fleet's rule tests «نقل»
before «ATM» (`dashboard-kinds.ts:30-31`), so an item named «نقل ATM» counts as cash and lands on the
CIT board, never on ATM's.

### 5.4 CIT people — the branch's cash staff

```
pool(X) = (configured crew list | fallback)            crew-requirements.service.ts:246-256 (X-4)
        ∩ { HR branchId === X }                       X-5
        − { departmentId ∈ resolveAtmCrewDepartmentIds() }   DC-17 (R-5)
        − { holds a live row another branch owns today }     DC-10
```

- **X-5.** Pool and save filter on the employee's HR branch (`DirectoryEmployee.branchId`). HR keeps
  branch and department in one placement
  (`apps/api/src/modules/hr/employee-management/employees/employee.model.ts:255-258`), so this equals
  "the branch's copies of the crew departments" whenever the placement is consistent, and the pool and
  the save agree even when it is not.
- **Branch copies and widening.** ADR-031
  (`docs/03-decisions/ADR-031-org-units-defined-once-declared-per-branch.md`): one company department
  is one record per branch, its **branch copies**. Two units are copies of one department when they
  share a catalog entry or, never linked, the same folded name (`orgUnitGroupKeys`;
  `crew-departments.ts:9-11`). **Widening** a saved list adds every active copy of its departments —
  today's branches and a branch that adds the department later (`expandOrgUnitSelection`); **raw** ids
  are the units as saved. Operations widens its own setting this way since the owner's report quoted at
  `crew-departments.ts:3-13`, and the ATM crew set is read the same way (R-5).
- **The ATM set** — `resolveAtmCrewDepartmentIds()`, new in `operations/crew/crew-departments.ts`
  beside `resolveCrewDepartmentIds` (R-4, no ATM import):
  1. `settingsService.resolve(AtmSettingKeys.CrewDepartmentIds, ORG_SUBJECT)` — the key is a contract
     constant. ATM declares it (§8.4); when ATM is not loaded the key is undeclared and `resolve` throws
     `SETTING_UNKNOWN_KEY` (`platform/settings/settings.service.ts:117-121`), which this read alone
     catches and answers as `[]`, i.e. the name rule.
  2. The two department reads `resolveCrewDepartmentIds` already makes (active, and with inactive).
  3. `atmCrewDepartmentSource(configured, population, active).effectiveIds` (contracts, §5.5).
  Read once per request, only when the pool is branched or the save names a new seat.
- The save asks the same two facts of a new seat (DC-9). Nothing else about people changes: absence
  and leave (T14), the role-slot rule (`crew/crew-roles.ts:63-94`), the requirement flags, the CIT
  pools' flag filters (`components/CrewPlanPools.tsx:188-205`; A5 is ATM only), «إدارات العمليات» and
  its card.

### 5.5 ATM people — `atm.crewDepartmentIds` or the name rule, widened, per branch

- **The rule, pure — `packages/contracts/src/modules/atm-departments.ts` (new)**, exported from
  `packages/contracts/src/index.ts` beside the other ATM files (`:79-84`):
  - `isAtmDepartmentName(name)`, moved from `atm/leaders/leader-list.ts:31-35` with its folding
    (`foldArabic`, `ARABIC_ATM`, `ENGLISH_ATM`); `leader-list.ts` re-exports it, so its callers and
    spec do not change.
  - `atmDepartmentSource(configured, active) → { source: 'configured' | 'byName' | 'none';
    effectiveIds }`: the configured ids as given; none configured → every active department named for
    ATM; none named → `none`. This is the leader list's rule today (`AtmLeadersService.source()`,
    `atm/leaders/leaders.service.ts:40-56`), which now calls it with
    `atm.maintenanceLeaderDepartmentIds` and answers exactly as before.
  - `atmCrewDepartmentSource(configured, population, active)`: the same, with the configured ids
    widened by `expandOrgUnitSelection` (R-5). The name fallback already covers every branch.
- **ATM's read — `atm/crew/crew-departments.ts` (new)** `atmCrewDepartments()`: the setting at the
  organization subject, the two department reads, `atmCrewDepartmentSource`. The board, the roles
  screen and the card call it; once per request.
- **ATM branch links.** The setting `atm.branchLinks` pairs a source branch with a target: the owner
  asked that «فرع أكتوبر» work with «المهندسين» as one (`atm/branch-links/link-context.ts:3-5`). On `/atm`
  routes a caller placed in the source is read as placed in the target, and rows filed under either are
  the target's until moved (`link-context.ts:10-21`), so the target's ATM board offers the source's
  people and vans too. CIT has no links.
- **People of the branch** (X-9): `filedAs = branchesFiledAs(await loadAtmBranchLinks(), branch)`; the
  HR employees of the effective departments whose `branchId ∈ filedAs` and who have not exited
  (`listDirectoryEmployeesByDepartment`, `platform/directory/index.ts:473-478`). The derivation lives
  once in `atm/crew/crew-people.ts`; the board and the roles screen both call it (§8.6 step 8).

### 5.6 Leader or specialist — the two boards decide differently

| | CIT (unchanged) | ATM (new, B3/D9) |
|---|---|---|
| Fact | Operations' requirement flags `isCaptain` / `isSpecialist` on «متطلبات الطاقم» (`crew.routes.ts:66-86`; `crew-requirements.service.ts:155-195`) | `atm_crew_roles.role`, set on «القادة والأخصائيون» (§9) |
| Roles | captain, specialist, dual (`crewRoleOf`, `operations.ts:2115-2122`) | leader, specialist |
| No row | specialist | specialist (D7) |
| Slot rule | `fitsCrewSlot`: captain slot ← captain or dual; specialist slots ← specialist or dual (`operations.ts:2132-2133`) | `atmCrewSlotFits`: leader slot ← either; specialist slots ← specialist only (B2) |

**Four things called "leader".** (1) The ATM board's «قائد»: role `leader` in `atm_crew_roles`, the
person in the leader slot. (2) The **maintenance leader list**: the names the leader pickers offer when
maintenance is closed and when a replenishment or maintenance is edited (`AtmLeadersService`,
`GET /atm/leaders/options`; drawn from `atm.maintenanceLeaderDepartmentIds`, `atm/atm.settings.ts:31-44`).
(3) ATM Control's route leader: a free-text name on a control route (`AtmControlRouteDto.leaderName`,
`packages/contracts/src/modules/atm-settlements.ts:1453-1464`). (4) CIT's captain, «قائد» on the CIT
board (`isCaptain`). Populations: (1) and (2) are both drawn from ATM-named departments by default, so
they hold the same people until the owner ticks the two cards differently; (3) is free text; (4) is
Operations' crew list. This work links none of them (G-14).

---

## 6. «القطاعات» — the Sectors list (D5, A1, Q-sector)

Built as «أنواع التشغيل» is, file for file (`apps/api/src/modules/operations/shift-types/`), without the
colour, the seed and the «محصنة» lookup.

### 6.1 Contracts — `packages/contracts/src/modules/operations.ts`, after the shift types (`:472-587`)

```ts
// ── Sectors «القطاعات» (2026-12-01 — the ATM crew board's «القطاع») ──
// «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه برضو» — a catalog on the reference screen,
// beside «المناطق», built as «أنواع التشغيل»: dragged order, archived never deleted, audited, no
// events, no seed (the values are the owner's). Read by the ATM crew board inside its own payload.
export interface OperationsSectorDto {
  id: string; name: string; nameEn: string | null; sortOrder: number | null;
  isActive: boolean; version: number; createdAt: string; updatedAt: string;
}
const sectorCore = {
  name: z.string().trim().min(1).max(60),
  nameEn: z.string().trim().min(1).max(60).nullable().default(null),
  sortOrder: z.number().int().min(0).nullable().optional(),
};
export const CreateOperationsSectorSchema = z.object(sectorCore).strict();               // POST → 201; taken name → 409
export const UpdateOperationsSectorSchema = z.object(sectorCore).partial()
  .extend({ isActive: z.boolean().optional(), version: z.number().int().min(0) }).strict(); // PATCH; no DELETE
export const OrderOperationsSectorsSchema = z.object({ ids: z.array(objectId()).min(1).max(1000)
  .refine((ids) => new Set(ids).size === ids.length, { message: 'A sector is listed twice' }) }).strict(); // PUT /order → 204
```

The list query is the shared `ListOperationsReferenceQuerySchema` (`operations.ts:422-426`).

### 6.2 API — `apps/api/src/modules/operations/sectors/` (new)

| File | Copied from | Differences |
|---|---|---|
| `sector.model.ts` | `shift-type.model.ts:1-65` | `name`, `nameEn`, `sortOrder`, `isActive` + `baseFields`; `ux_name` unique partial `{ isDeleted: false }`; no `colour`, no `seedKey`; collection `operations_sectors`, model `OperationsSector` |
| `sector.repository.ts` | `shift-type.repository.ts:1-74` | `listAll`, `findLiveByIds`, `writeOrder`, `maxOrder`; no `findSecuredType` |
| `sector.service.ts` | `shift-type.service.ts:63-232` | `create`, `list`, `order`, `update`; `bySectorOrder` (sortOrder, then Arabic name); audit `{ moduleId: 'operations', entityType: 'sector', entityId }`, snapshot `name, nameEn, sortOrder, isActive`; no seed |
| `sector.controller.ts` | `shift-type.controller.ts:1-38` | `toSectorDto` in `operations.mappers.ts` beside `toShiftTypeDto` (`:85`) |
| `sector.routes.ts` | `shift-type.routes.ts:26-59` | every route `authenticate`, then: `GET /` → `authorize('operationsCatalog.manage')` only (the CIT board reads no sectors; the ATM board reads them in its payload, D5); `POST /`, `PUT /order` (before `/:id`), `PATCH /:id` → `operationsCatalog.manage` |
| `sector-order.spec.ts` | `shift-type-order.spec.ts` | the same order cases |

A duplicate name answers 409 through the repository's duplicate-key mapping, as the shift types do.

**Manifest** (`operations/operations.module.ts`): `routes` + `{ prefix: '/operations/sectors', router:
buildOperationsSectorsRouter() }` after `/operations/shift-types` (`:247`); `collections` +
`'operations_sectors'` after `'operations_shift_types'` (`:262`); a comment paragraph after Round 20's
(`:231-236`): "adds no permission or page, one prefix and one collection"; `version` `'0.15.0'` →
`'0.16.0'` (`:237`, R-8). The permission label «إدارة البنوك والفروع والعملات»
(`operations.module.ts:59-62`) is already stale and is left as it is (G-16).

**Indexes:** `db:sync-indexes` reaches the model through the manifest's routes
(`apps/api/src/sync-indexes.models.ts:1-17`). Operations' boot repairs only the crew assignments'
indexes (`operations.migration.ts:164-174, 211-215`); the shift types build theirs in their seed
(`shift-type.service.ts:87`, called at `operations.seed.ts:58`). Sectors have no seed, so `seedOperations`
gains one line beside that call, `await OperationsSectorModel.createIndexes()`, so `ux_name` refuses a
duplicate from the first boot (production `autoIndex` is off).

**Realtime:** `'operations.sector': { permission: 'operationsCatalog.manage' }` after
`'operations.shiftType'` (`realtime-registry.ts:78`).

### 6.3 Web — the tab «القطاعات»

| File | Change |
|---|---|
| `operations/pages/CatalogsPage.tsx:129-135` | `OPERATIONS_CATALOG_KINDS` = `banks, branches, currencies, areas, sectors, shiftTypes` («القطاعات» right after «المناطق») |
| `operations/pages/CatalogsPage.tsx` | `sectorColumns` cloned from `shiftTypeColumns` (`:675-790`) without the colour column; `useDragOrder` over `useOperationsSectors(SECTOR_LIST)` with `useOrderOperationsSectors()`; the table block beside `kind === 'shiftTypes'` (`:1042-1056`); `SectorDialog` beside `ShiftTypeDialog` (`:1117`); the count from the whole list (`:813`); the add label (`:870`); the order hint (`:887`) |
| `operations/components/CatalogDialogs.tsx` | `SectorDialog` (name, nameEn; 409 → `operations.catalogs.sector.nameTaken`) |
| `operations/components/CatalogKindCards.tsx:20-41` | `KIND_LOOK.sectors` (the `layers` icon path; the tab's words) |
| `operations/lib/catalog-filters.ts:30` | `CatalogKind` + `'sectors'`; not in `CATALOG_SEARCHABLE` (`:33`): a dragged list takes no search |
| `operations/api/operations-api.ts`, `operations-queries.ts` | `listOperationsSectors`, `createOperationsSector`, `updateOperationsSector`, `orderOperationsSectors`; `operationsKeys.sectors = featureKey(MODULE, 'sectors')` beside `shiftTypes` (`:106`); hooks beside `useOperationsShiftTypes` (`:1234-1290`) invalidating `['operations','sectors']` (and `['atm','crewBoard']` once S6 lands); `SECTOR_LIST = { page: 1, pageSize: MAX_PAGE_SIZE }` |
| `platform/realtime/invalidation-registry.ts` | `'operations.sector': [['operations','sectors']]` (S1); S6 adds `['atm','crewBoard']` to it and to `'operations.shiftType'` (`:308`) and `'operations.area'` (`:292`) (DA-21) |

---

## 7. The CIT board per branch, cash only (D1–D4)

### 7.1 Branch reach on the server

**How grants carry scope today.** A role assignment carries `scope: DataScope` and, for a multi-branch
grant, the units it adds (`platform/rbac/role-assignment.model.ts:10, 16-22`).
`AuthContext.permissions[key]` holds the widest scope granted for the key
(`shared/types/index.ts:51-52`); `keyReach[key]` the units it reaches beyond home (`:62-70`): whole
branches, and department copies each with its branch (a `department` grant adds copies, never whole
branches: `platform/rbac/rbac.service.ts:207-222`). The top bar's branch arrives as header
`x-active-branch` (`platform/auth/active-branch.ts:18`), is resolved into `ctx.activeBranchId`
(`auth.middleware.ts:41-49`) and can only narrow (`shared/types/index.ts:89-100`); the web stores the
choice per browser (`apps/web/src/platform/layout/BranchSwitcher.tsx:20-41`). The tools:
`scopeSelector(ctx, key)` (`shared/types/index.ts:219-254`), `branchScopeBranches(selector)`
(`shared/base/branch-scope.ts:54-59`), `keyReachesBranch(ctx, key, b)` (`shared/types/index.ts:205-209`,
true only for a whole branch: `keyCoversUnit`, `:157-181`), `narrowToBranch` (`branch-scope.ts:65-80`),
`resolveWorkBranch` (`:107-125`), and ATM's `manageActsInBranch` (`atm/shared/atm-context.ts:157-169`).
Operations calls none of them, and reads every setting at the organization subject
(`crew.service.ts:127`).

**S0 additions to `apps/api/src/shared/base/branch-scope.ts`** (each with its CHANGELOG line). Pure
functions of the request's grants, like `keyReachesBranch` — the standard PC-12 set for `shared/base`.

- `crewActsInBranch(ctx, key, branchId): boolean` — **the crew boards' plan rule** (R-2), used by the
  CIT save, the ATM save and the ATM role PUT, and by nothing else. True when the key is held and:
  1. it reaches the whole branch (`keyReachesBranch`); or
  2. one of its department copies (`reachOfKey(ctx, key).departments`) sits in `branchId` — a delegate
     holding copies in A and B plans A and B; or
  3. it is held at `department`, `section` or `own` with no reach list, and `branchId` is the branch the
     caller is placed in (ATM's "act at home" clause, `manageActsInBranch`).

  Its doc comment names it as the crew boards' exception to the file header's "those scopes read, and
  never write" (`branch-scope.ts:6-8`), and ATM's header (`atm/shared/branch-scope.ts:7-9`) gains the
  same one-line note. `manageActsInBranch` is not changed. Body: Appendix B.1.
- `branchChoices(ctx, readable, planKey) → { branches: { id; canPlan }[]; defaultBranchId }` — what a
  one-branch page offers: `canPlan = crewActsInBranch(ctx, planKey, id)`; the default is the top bar's
  branch when offered, else the home branch when offered, else the only one, else null. `readable`
  comes from the module (it decides `own`, R-2). Body: Appendix B.2.

**The crew branch rule — `apps/api/src/modules/operations/crew/crew-branch.ts` (new).** Built only
from `shared/` and `platform/`. Its one data read, the active branches, follows the Administration
precedent (`administration/shared/branch-scope.ts:19-20`, `branchService.options()`).

| Function | Does |
|---|---|
| `crewActiveBranches()` | the company's active branches, by code — the top bar's own list |
| `crewReadableBranches(ctx)` | DC-3: the branches the board may be read for, in code order; `[]` = none (Appendix B.4) |
| `requireCrewReadable(ctx, branchId, field)` | DC-5: 400 `OUT_OF_REACH` under `query.branchId` or `body.branchId` |
| `requireCrewPlannable(ctx, branchId)` | read reach (400), then `crewActsInBranch(ctx, 'operationsCrew.plan', b)` (403) |
| `resolvePlanBranch(ctx, sent)` | DC-1: `sent`, or — absent — the caller's one plannable branch, else 400 `OPERATIONS_CREW_BRANCH_REQUIRED` (§7.2) |
| `seesUnattributed(ctx)` | DC-6: `ctx.permissions['operationsCrew.view'] === 'organization'` |

The repositories stay organization-wide (`crew/crew-assignment.repository.ts:12-14`). The branch is
applied in the crew services, so every other Operations screen and every downstream reader is
untouched.

### 7.2 Endpoints

| Endpoint | Grant (unchanged) | Branch input | Server check | Answer |
|---|---|---|---|---|
| `GET /operations/crew-board/context` (new) | `operationsCrew.view` | — | — | `OperationsCrewContextDto` (§7.3) |
| `GET /operations/crew-board?date=&branchId=` | `operationsCrew.view` | optional | Absent: today's `board(date)`, unchanged (the governing rule's exception). Present: `requireCrewReadable(ctx, b, 'query.branchId')`. | Absent: `OperationsCrewBoardDto`. Present: `OperationsCrewBranchBoardDto` (§7.13) |
| `GET /operations/crew-board/directory?date=&branchId=` | `operationsCrew.view` | optional | as above | Absent: today's `OperationsCrewDirectoryDto`. Present: `OperationsCrewBranchDirectoryDto` |
| `POST /operations/crew-board` | `operationsCrew.plan` | `body.branchId` (the page always sends it) | `resolvePlanBranch`, then `requireCrewPlannable`, in the controller, before `plan()` | `{ ...OperationsCrewBranchBoardDto, changedCount }` |
| `/attendance`, `/requirements`, `PUT /requirements/:id`, `/operations/standing-crew*` | unchanged | — | — | unchanged (D2) |

**A POST without `branchId`** comes from a tab opened before the deploy. It is filed under the caller's
one plannable branch (`branchChoices(…).branches` with `canPlan`); with none or several, 400
`OPERATIONS_CREW_BRANCH_REQUIRED` `{ field: 'body.branchId' }`, whose message follows `ctx.locale`
(ar «حدّث الصفحة واختر الفرع، ثم احفظ مرة أخرى.», en "Refresh the page, choose the branch, then save
again."). The old page has no words for the new code and shows the server's message for an unknown
code (`apps/web/src/shared/lib/errors.ts:441`, from `CrewBoardPage.tsx:1272`). The branched answer
extends the unbranched shape (§7.13), so an old tab reads it.

Controller: `crew/crew.controller.ts:19-35`; `getCrewBoard` and `getCrewDirectory` branch on
`query.branchId === undefined`; `planCrew` passes `authContext(req)` to the service. `getCrewContext`
is routed in `crew.routes.ts` before `/directory`, with the same `authenticate,
authorize('operationsCrew.view')`. No permission, page, prefix, collection or navigation row is added.

### 7.3 `OperationsCrewContextDto`

```ts
export interface OperationsCrewContextDto {
  /** The branches the board may be read for (DC-3), by code — named as the top bar names them. */
  branches: { id: string; name: LocalizedString; canPlan: boolean }[];
  /** Where the page opens when the address names no offered branch (`branchChoices`, §7.1). */
  defaultBranchId: string | null;
}
```

`getCrewContext = branchChoices(ctx, await crewReadableBranches(ctx), 'operationsCrew.plan')` plus the
names from `crewActiveBranches()`. An organization-wide holder whose top bar names a branch is offered
only that branch: the platform's narrowing (`shared/types/index.ts:228-230`), as the map does
(`atm/map/map.service.ts:157-184`).

### 7.4 `branchId` on `operations_crew_assignments`, and the boot back-fill (D2, DC-6)

- `crew/crew-assignment.model.ts`: the interface gains `branchId?: Types.ObjectId | null` after
  `operationsDayId` (`:41`); optional, because a `.lean()` read of a row the back-fill has not reached
  returns `undefined`. Every reader uses `== null`, as `shiftTypeId` does (`:55`). The schema gains
  `branchId: { type: Schema.Types.ObjectId, default: null }`.
- **The back-fill** — `migrateCrewRowBranches()` in `operations/operations.migration.ts`, run by
  `runOperationsMigrations` right after `migrateCrewSlotsToArrays` (`:211-215`; it reads the slot
  lists), under that file's three rules (`:1-18`): nothing deleted, nothing invented, a re-run changes
  nothing.
  1. Pending = `{ branchId: { $exists: false } }`, every row, soft-deleted ones included (the slot
     migration's reason, `:90-92`). Batches of 500 by an `_id` cursor.
  2. Per batch: one `fleetVehicleFactsByIds` read for the rows' vans (deleted and inactive vans
     included: a saved row's van may have been retired since); one `getDirectoryEmployees` read
     (`platform/directory/index.ts:460`) for the first member (`crewMembers` order) of rows the van did
     not answer; a van with Fleet `branchId: null`, or unknown to Fleet, falls through to the member.
  3. `updateOne` per row, filter repeating `branchId: { $exists: false }` (a save that stamped the row
     meanwhile wins), `$set: { branchId: X | null }`, `timestamps: false`. `null` is **unattributed**
     (G-2) and is never read again by the back-fill.
  4. HR's directory seam is registered when HR's module loads (`apps/api/src/modules/hr/hr.module.ts:180`),
     before any module seed runs (`platform/kernel/bootstrap.ts:65, 141-144`), so the back-fill reads
     real HR branches. A row an old instance writes during a rolling deploy has no field; it reads as
     unattributed until the next boot back-fills it.
- **No new index.** The board, the save and the pool read the whole day (`findForDay`,
  `crew-assignment.repository.ts:20-30`), because Q11, `crewed` and the day-wide numbers need every
  branch. The day's size is bounded in K-9. `ux_day_vehicle` stays as it is (DC-7), so
  `migrateCrewAssignmentIndexes` (`operations.migration.ts:164-174`) finds no drift.
- `snapshot()` (`crew.service.ts:139-151`) does not gain `branchId`: the no-op test compares it, and
  an unchanged row must stay unwritten. `toCrewDto` (`:157-168`) does not carry it: the branched
  board's own `branchId` says it.

### 7.5 The branched board — `boardForBranch(date, X, ctx)` (`crew/crew.service.ts`)

`board(date)` stays for the unbranched read. Its body becomes a core taking a scope
`{ kind: 'company' } | { kind: 'branch', branchId, unattributed: boolean }`; the `company` path runs
today's lines unchanged. The `branch` path:

1. `dutyRows`, `crewRows` (whole day), `vanRows`, `crewByVehicle` read as today (`:281-291`).
2. `mine(row) = String(row.branchId) === X || (row.branchId == null && scope.unattributed)`.
3. `fleet = fleetActiveVehicles()` (now with `branchId`, `operationId`); `cash = await
   cashOperationIds()`; `isCash(v) = isCashVan(cash, v.operationId)`.
4. **Fleet roster rows.** A roster row with van `v` is listed when either holds:
   - a live row `h` holds `v`, `mine(h)`, and (`isCash(v)`, or `h` is not blank, or `h` carries a
     leg); `notCash = !isCash(v)` (DC-13);
   - no row holds `v`, its Fleet branch is X, and `isCash(v)`.
   A roster van held by another branch's row is not listed: it is theirs today.
5. **Off-roster van rows** (`:288-291, 399-410`): only `mine(row)`, each with `notCash`.
6. **Van-less rows** (`:414-417`): only `mine(row)`; unattributed ones go into `unattributedRowIds`.
7. **`crewed`** (`:318-326`): over the whole day, as today; another branch's van is never free here.
8. **The free-car list** = `uncrewed` (`:327`) restricted to `car.branchId === X && isCash(car)`; then
   the unidentified split as today (`:328-332`).
9. **`designated`** (the `cashTransfer` group, `:303-307`) = X's cash vans by the rule. On this path
   every free car is cash, so the list shows `roster`, `cashTransfer` and `uncoded`; `standing` and
   `other` stay in the contract, empty.
10. **Workshop figure** (`:371-380`): X's listed roster vans, X's off-roster vans, standing vans whose
    Fleet branch is X, and `designated`.
11. **Extra fields** (§7.13): `branchId`, `cash`, `standingVehicleIds`, `looseNumbers`, `looseTotal`,
    `unattributedRowIds`. `looseNumbers` numbers every live van-less row of the day by `byCreation`
    (`:184-186`), the order of `looseNumbersOf` (`shipments/shipment.service.ts:838-853`), reported for
    the rows listed here (DC-11).

### 7.6 The save — `plan(input, ctx, now)` (`crew.service.ts:496-1035`)

**Today's steps**, which the additions below name:

| T | Lines | Step |
|---|---|---|
| T1 | `:504` | a past day → 422 |
| T2 | `:515-530` | the Fleet roster of the day; off-roster vans asked active and not in the workshop (Fleet, before the transaction) |
| T3 | `:535-546` | each person exists and has not exited (directory, before the transaction) |
| T4 | `:552-555` | absence / leave and roles, one read each (before the transaction) |
| T5 | `:557` | the operations day ensured |
| T6 | `:559-564` | the transaction opens; the day's live rows (`findForDay`) |
| T7 | `:567-597` | row addressing: `liveRow`, `vehiclelessRow`, `removable` |
| T8 | `:605-624` | a removed row carrying legs → 409 |
| T9 | `:634-649` | `currentOf`: the saved row each payload row lands on |
| T10 | `:652-654` | `takesVan`: the rows newly given a van |
| T11 | `:667-729` | the van checks: blank roster holders released; off-roster `NOT_ACTIVE` / `IN_WORKSHOP` (422); another holder → 409 `TAKEN` |
| T12 | `:733` | `seatedOf`: the seats a row already holds |
| T13 | `:739-756` | Q11 over the day's end state |
| T14 | `:765-787` | absent / on leave, new seats only (422) |
| T15 | `:797-800` | role fits slot, new seats only (422) |
| T16 | `:806-841` | a newly chosen type is active (422) |
| T17 | `:849` | the direction resolver |
| T18 | `:870-901` | removals and releases soft-deleted |
| T19 | `:903-1003` | rows written: create, row R takes van V, update (a no-op update skipped, `:984`) |
| T20 | `:1008-1033` | after commit: audits, leg-van audits, events |

**Additions**, in the order they run (`by` becomes `ctx.userId`):

| Where | Addition |
|---|---|
| controller | `resolvePlanBranch`, then `requireCrewPlannable(ctx, X)`: 400 or 403 (DC-1, DC-5). |
| after T2 | `vanFacts = fleetVehicleFactsByIds(every payload van)`, `cash = cashOperationIds()` — Fleet's facts, before the transaction, hints for 7e. |
| in T3 | Keep each employee's `branchId` and `departmentId`. Read `atmDepartments = resolveAtmCrewDepartmentIds()` once, only when the save names anyone (DC-17). Amend the comment at `:532-534`: "a new seat is also asked its HR branch and whether HR has it in an ATM crew department (DC-9); no CIT department is checked". |
| T7 | `liveRow`: a row that is not `mine` → `NotFoundError('crew row … is not a live row of this branch's board')`. Covers id-addressed edits, row R takes van V and removals (`removable` goes through `liveRow`). |
| T9 | A roster van named with no id: its holder counts only when `mine(holder)`; otherwise `undefined`, so `takesVan` is true. |
| T11 (`blankHolders`) | Only `mine` holders are released. Another branch's holder, blank or not → 409 `OPERATIONS_CREW_VEHICLE_TAKEN` (DC-7). |
| T11 (7e), for every `takesVan` row, before the active and workshop checks | Fleet branch ≠ X → 422 `OPERATIONS_CREW_VEHICLE_OTHER_BRANCH` `{ field: 'vehicleId', code: 'OTHER_BRANCH', message: id }` + `ROW_INDEX`. Not cash → 422 `OPERATIONS_CREW_VEHICLE_NOT_CASH` `{ field: 'vehicleId', code: 'NOT_CASH' }` + `ROW_INDEX`. |
| T13 | Unchanged: it runs over every branch's rows (D2). |
| after T14, the same `seatedOf` rule | A new seat whose HR branch ≠ X → 422 `OPERATIONS_CREW_MEMBER_NOT_OFFERED` `{ field: 'employeeId', code: 'OTHER_BRANCH', message: id }` + `ROW_INDEX`; a new seat whose `departmentId ∈ atmDepartments` → the same code, `code: 'ATM_CREW'`. |
| T19 | `set.branchId = X` on create, and on any write to an unattributed row (a real edit, or row R takes van V). A no-op edit (`:984`) stays unwritten. |
| T20 | Create: `diffChanges({}, { branchId: X, ...snapshot(doc) })`. An update that filed an unattributed row: `branchId` `null → X` in its diff (DC-15). Events (`:1018-1033`) unchanged; nobody subscribes (`operations.module.ts:276`). |
| controller | Answers `{ ...(await boardForBranch(input.date, X, ctx)), changedCount }` (today's shape, `crew.controller.ts:24-29`). |

### 7.7 Conflict rules (summary)

| Rule | Scope | Enforced by |
|---|---|---|
| One van, one live row a day | company-wide | `ux_day_vehicle` (unchanged) + 409 `TAKEN` for another branch's holder (DC-7) |
| A van newly placed on X is X's in Fleet and cash | per branch | T11 (7e), a hint read before the transaction |
| One person, one row a day (Q11) | company-wide | contract refinement (`operations.ts:2706-2725`), T13, `takenCrew` (unchanged) |
| A person newly placed on X is X's in HR and not ATM crew | per branch | after T14, a hint read before the transaction |
| X's save touches only X's rows (+ unattributed rows, for an organization-wide holder) | per branch | T7, T9, T11 |

### 7.8 Version, rebase, realtime

- **Version.** The board exposes none. The save is a whole-row read-modify-write in one transaction
  with `__v` on every update (`crew.service.ts:966-990`), unchanged. Two branches' saves touch disjoint
  rows (§7.7); they share only the day document (T5) and Q11's whole-day read. A cross-branch Q11 race
  can only involve rows saved before this work (new seats are of the branch) and still answers 409.
- **Rebase.** The draft rebases only onto the same (day, branch): the reset test (`seen`,
  `CrewBoardPage.tsx:432-451`) also compares `seen.branch === board.data?.branchId` (DC-16). The server
  filters rows by branch, so `rebaseDraft` (`lib/crew-plan.ts:941-964`) never sees another branch's
  row. `looseNumbers` lives outside `PlanRow`; when only numbering changes the rebase is a no-op.
- **Realtime.** Unchanged (R-7). Topic `operations.crewAssignment` → `operationsCrew.view`
  (`realtime-registry.ts:65-70`); the web invalidates `['operations','crewBoard']` and
  `['operations','crewDirectory']` by prefix (`apps/web/src/platform/realtime/invalidation-registry.ts:252-270`),
  which covers the new keys with `branchId`. An organization-wide desk on A refetches when B saves
  (cost: K-9); structural sharing keeps `board.data` identical when nothing on A changed.
  Branch-scoped desks get no signal (G-5).

### 7.9 Downstream readers — why each is unaffected

Every reader of `operationsCrewAssignmentRepository` / `OperationsCrewAssignmentModel` outside the
board and its save (grep over `apps/api/src`, specs excluded):

| Reader | File:line | Reads | Why unaffected |
|---|---|---|---|
| secured distribution (screen) | `operations/secured/distribution.service.ts:367` | `findForDay`, by type | `findForDay` still returns every branch's rows; nobody reads `branchId` here. |
| secured distribution (save) | `distribution.service.ts:571` | `findById` | Any live row of the day, any branch. |
| secured assign / dispatch (secured handover) | `secured/secured.service.ts:862, 978` | `findById` | Unchanged. |
| Leg assignment | `assignments/assignment.service.ts:75` (`findVanById`), `:344` (`findById`) | by id | Unchanged. |
| Day board van cards | `shipments/shipment.service.ts:758` (`findByIdsSystem`), `:846` (`findWithoutVanForDays`, `looseNumbersOf`) | by id / the day's van-less rows | Unchanged; its numbering is what the board now shows (DC-11). |
| Captain's app | `mobile/mobile.service.ts:111` (`findForCaptainDay`), `:222`; `mobile/execution.service.ts:102` | by captain and day | Captaincy is read from any branch's row. |
| Pool and attendance | `crew/crew-requirements.service.ts:222-227` (`takenCrew`), `:395` (`crewedOn`) | the whole day | The unbranched pool and the attendance page are unchanged. |
| Boot migrations | `operations.migration.ts:93, 135, 167-173, 198` | slot back-fill, index repair, colour rename | Do not read `branchId`; the new back-fill only writes it (§7.4). |
| Helpers only | `assignments/leg-retire.ts:23`, `assignments/leg-van.ts:18`, `operations.mappers.ts:19`, `secured/secured.controller.ts:39`, `crew/crew-slots.ts:13` | — | No data read. |
| Workforce reset | `apps/api/src/workforce-reset/targets.ts:182` | purge | Purges every row. |
| Web «تعيين طاقم التسليم» | `components/AssignDeliveryCrewDialog.tsx:97-98` | `GET /operations/crew-board?date=` (no branch) | DC-1: today's answer; its `looseNumber = index + 1` (`lib/dispatch-crew.ts:56-65`) still counts the whole day. |
| Web shipment form crew | `components/ShipmentFormDialog.tsx:150-151` | same | Same. |
| Web, the pool's other callers | `SecuredDistributionParts.tsx:1015`, `StandingCrewPage.tsx:279`, `CrewDepartmentsPage.tsx:30`, `RequirementsPage.tsx:164` | `GET /directory` (no branch) | DC-1: unchanged. |

The integration cases of §12.3 group D will verify this.

### 7.10 Cash-only vans (D3) — where the rule applies, and what the board shows

| Place | Code | Rule |
|---|---|---|
| Fleet roster rows | `crew.service.ts:382-398` (§7.5 step 4) | Listed only when cash, or when a non-blank row of X already holds the van (`notCash: true`). |
| Free-car list | `:327-332, 446-472` (step 8) | Only X's cash cars. |
| Save | T11 (7e) | A newly placed non-cash van → 422 `OPERATIONS_CREW_VEHICLE_NOT_CASH`. |

Notices (page, between the bar and the grid, beside `CrewRosterNotice`, `CrewBoardPage.tsx:2197`), each
rendered only when the branched answer calls for it (so `crew-board-head.spec.tsx:712-726`, "nothing
between the bar and the grid", stays true for its record day):

- **Zero cash vans** (`cash.vehicles === 0`): `operations.crewPlan.cash.none`. A holder of
  `fleetVehicle.view` gets a link «فتح السيارات» → `/fleet/vehicles` (`apps/web/src/modules/fleet/routes.tsx:111-113`);
  everyone else reads «يعدّله قسم الحركة.»
- **Rows already saved on a non-cash van** (`n` rows with `notCash`): `cash.saved`. Each such van cell
  carries the tag «ليست نقل أموال», under the code, beside the «إضافية» off-roster tag
  (`CrewBoardPage.tsx:1632-1645`).
- **Unattributed rows** (organization-wide holders only): `unattributed`; each such row carries «بلا فرع».

### 7.11 Cash-only people — `directory(date, { branchId: X })` (`crew-requirements.service.ts:213-336`)

1. The crew list is today's: configured (`:249-251`) or the fallback (`:252-256`).
2. **Branch:** keep `employee.branchId === X` (X-5).
3. **ATM:** drop `employee.departmentId ∈ resolveAtmCrewDepartmentIds()` (DC-17).
4. **Held elsewhere:** drop anyone holding a row of the day that is not `mine` (§7.5 step 2; DC-10).
5. Everything after is as today: exited, availability, weapon and licences, `assignedVehicleId`,
   order (`:279-333`); `rosterIsDerived` unchanged (`:335`).
6. **`seated`:** the people on X's rows not in `members`, built by the same mapping (one
   `getDirectoryEmployees` read). Named on chips, never listed in a pool.

The unbranched `directory(date)` and `attendance()` (`:350-392`) keep today's lines.

### 7.12 «الطاقم الثابت» on the board (DC-12)

- The toggle (`CrewBoardPage.tsx:1040-1098`) loads only `standingSources` whose `vehicleId` is in
  `board.data.standingVehicleIds` (standing vans whose Fleet branch is X).
- A standing van that is not a row today keeps today's count and words (`load.unavailable`,
  `i18n.ts:30978-30979`). A non-cash standing van is never a row, so it falls here.
- Standing members not in X's pool are left off: `standingForDay(sources, poolMemberOf, { notInPool:
  'leave' })` adds `notInPool: string[]` and the page shows `standingNotInPool` in a toast (App. A.1).
  Opt-in: without the option `standingForDay` behaves as today, which keeps
  `lib/crew-plan.spec.ts:841-900` green.

### 7.13 Contracts (`packages/contracts/src/modules/operations.ts`, `errors/index.ts`)

| Change | Where |
|---|---|
| `OperationsCrewBoardQuerySchema` += `branchId: objectId().optional()` | `:2732-2735` |
| `OperationsCrewDirectoryQuerySchema` += `branchId: objectId().optional()` | `:1968-1971` |
| `PlanOperationsCrewSchema` += `branchId: objectId().optional()` (the page always sends it; absent → DC-1) | `:2648-2652` |
| New `OperationsCrewContextDto` (§7.3) | beside `:2732` |
| New `OperationsCrewBranchBoardRowDto extends OperationsCrewBoardRowDto { notCash: boolean }` | beside `:2309` |
| New `OperationsCrewBranchBoardDto extends Omit<OperationsCrewBoardDto, 'rows'> { branchId: string; rows: OperationsCrewBranchBoardRowDto[]; cash: { vehicles: number }; standingVehicleIds: string[]; looseNumbers: Record<string, number>; looseTotal: number; unattributedRowIds: string[] }`; `OperationsCrewBoardDto` itself unchanged | beside `:2390` |
| New `OperationsCrewBranchDirectoryDto extends OperationsCrewDirectoryDto { branchId: string; seated: OperationsCrewMemberDto[] }` | beside `:1955` |
| `CashTransferOperationIds` comment rewritten (X-1): "read by the crew board as the cash vans when non-empty; when empty the board falls back to Fleet's own classification (`fleet/vehicles/vehicle-kinds.ts`) and shows a notice when it finds none; the standing crew's «إضافة سيارة» still reads empty as no filter" | `:2738-2751` |
| Errors (422) `OPERATIONS_CREW_VEHICLE_NOT_CASH`, `OPERATIONS_CREW_VEHICLE_OTHER_BRANCH`, `OPERATIONS_CREW_MEMBER_NOT_OFFERED` (details `OTHER_BRANCH` \| `ATM_CREW`); (400) `OPERATIONS_CREW_BRANCH_REQUIRED` — each documented in the house form | `errors/index.ts`, after `:234` |

The contract spec's plan helper gains `branchId` (`operations-crew-plan.spec.ts:35-36`); the rest of
that spec is unchanged.

---

## 8. The ATM board — data model and API (D6–D8, D10, D11)

### 8.1 Domain rules — `packages/contracts/src/modules/atm-crew.ts` (new, pure)

Exported from `packages/contracts/src/index.ts` beside the other ATM files (`:79-84`). It imports from
`operations.ts` the palette/colour schema, the direction tidier and two DTO types
(`OperationsCrewRowColourSchema` `:2211`, `normalizeOperationsDirection` `:2485`,
`OPERATIONS_DIRECTION_MAX_LENGTH` `:2477`, `OperationsShiftTypeDto` `:521`, `OperationsSectorDto` §6.1)
and `OperationsUncodedVehicleDto` (`operations-vehicle-codes.ts:81`). It is the first ATM contracts
file to import an Operations one: the contract-level face of the web exception in §10.3.

```ts
export const ATM_CREW_SHIFTS = ['morning', 'evening', 'both'] as const;   // «صباحي» «مسائي» «صباحي ومسائي»
export const ATM_CREW_ROLES = ['leader', 'specialist'] as const;          // «قائد» «أخصائي»
export const ATM_CREW_SLOTS = ['leader', 'specialist1', 'specialist2'] as const;
export const ATM_CREW_VAN_SLOTS = ['main', 'evening'] as const;
/** D10 — what the two words mean, Cairo wall clock (atm.ts:1008-1011; atm/shared/cairo-time.ts:107-120). */
export const ATM_CREW_SHIFT_WINDOWS = { morning: ['06:00', '16:00'], evening: ['16:00', '06:00'] } as const;
/** A day that exists ('2026-02-30' refused): the pattern, then a Date.UTC round-trip of the parts. */
export const CrewDate: z.ZodType<string>;

export const atmCrewRoleOf: (recorded: AtmCrewRole | null | undefined) => AtmCrewRole;  // no row → 'specialist'
export const atmCrewSlotFits: (role: AtmCrewRole, slot: AtmCrewSlot) => boolean;     // B2
export const atmShiftCovers: (shift: AtmCrewShift) => readonly ('morning' | 'evening')[]; // 'both' works both
export const atmShiftsClash: (a: AtmCrewShift, b: AtmCrewShift) => boolean;          // share a covered shift
export const atmVanSlotOf: (shift: AtmCrewShift) => AtmCrewVanSlot;                  // morning, both → 'main'
export const atmCrewPlanIssues: (rows: readonly SaveAtmCrewRow[]) =>
  { index: number; field: string; code: AtmCrewPlanIssueCode; message?: string }[];
```

Bodies: Appendix B.5.

- One person per slot (B1): each slot is `objectId | null` on the wire, never an array.
- **Van rule (D6):** two rows of one van on one date may not clash: at most one main row (morning or
  both) and at most one evening row, never `both` + `evening`.
- **Person rule (D6):** a person may not sit in two rows that clash, nor in two slots of one row.
  Morning and evening rows may hold the same person (Q-shifts).

`atmCrewPlanIssues` — the plan schema's `superRefine` and the web's pre-save check run this one
function, every issue reported, in this order. Field paths are written as the API reports them
(`body.` + the zod path, `apps/api/src/infrastructure/http/validate.ts:18`):

| code | field | when |
|---|---|---|
| `DUPLICATE_ROW_ID` | `body.rows.i.id` | two rows name the same saved row |
| `SAME_PERSON_IN_ROW` | `body.rows.i.<slot>` | one person in two slots of a row |
| `VAN_SHIFT_TAKEN` | `body.rows.i.shift` | the van rule, between rows of the payload |
| `PERSON_SHIFT_TAKEN` | `body.rows.i.<slot>` (message: employeeId) | the person rule, between rows of the payload (the later row is named) |
| `EVENING_ROW_COLOUR` | `body.rows.i.rowColour` | an evening row with a `rowColour` other than null (DA-10) |

### 8.2 Data model — three collections

All three use `baseFields` + `baseSchemaOptions` (`apps/api/src/shared/base/base.model.ts:17-29`), are
registered in `atmIndexedModels()` (`apps/api/src/modules/atm/atm-indexes.ts:109-130`) in the first
group (ids, dates and keys only), so boot builds them before the first insert, and are listed in the
manifest's `collections` (§11.1).

**`atm_crew_assignments`** — `atm/crew/crew-assignment.model.ts` (new):

| Field | Type | Meaning |
|---|---|---|
| `branchId` | ObjectId, required, immutable | the branch the plan is filed under (after links) |
| `date` | String `^\d{4}-\d{2}-\d{2}$`, required | the Cairo day (DA-1) |
| `vehicleId` | ObjectId \| null | null — a van-less row |
| `shift` | `'morning' \| 'evening' \| 'both'`, default `'morning'` | A3 |
| `vanSlot` | `'main' \| 'evening' \| null` | derived in the service, never sent: `atmVanSlotOf(shift)` when a van is held, else null (X-7) |
| `sectorId` | ObjectId \| null | «القطاع» → `operations_sectors` |
| `direction` | String \| null | «الاتجاه», the CIT store rule (§8.3) |
| `plannedTime` | String \| null | «التوقيت», free text as CIT |
| `shiftTypeId` | ObjectId \| null | «النوع» → `operations_shift_types` |
| `rowColour` | palette name \| `'none'` \| null | as CIT; always null on an evening row |
| `leaderEmployeeId`, `specialist1EmployeeId`, `specialist2EmployeeId` | ObjectId \| null | the three slots (B1) |

No `notes` (A2). `__v` is the row's version for audit diffs; the save is guarded by the day head.

```ts
// D6's van half (X-7): one main and one evening row per van and date, company-wide (DA-18).
{ date: 1, vehicleId: 1, vanSlot: 1 }  unique, name 'ux_date_vehicle_slot',
  partialFilterExpression: { isDeleted: false, vehicleId: { $type: 'objectId' } }
{ branchId: 1, date: 1 }               name 'ix_branch_date'   // the board's read and the save's
{ date: 1 }                            name 'ix_date'          // the company-wide person and van checks
```

**`atm_crew_days`** — `atm/crew/crew-day.model.ts` (new, X-6): `branchId`, `date`, `version` (≥ 0) +
base fields; `{ branchId: 1, date: 1 }` unique `ux_branch_date`. An absent document is version 0; the
first save of a day creates it with version 1 (a duplicate key → 409 stale); every later save
`findOneAndUpdate({ branchId, date, version: expected, isDeleted: false }, { $inc: { version: 1, __v: 1 } })`
inside the save's transaction — `null` → 409 `ATM_CREW_PLAN_STALE`. The zone-set shape exactly
(`apps/api/src/modules/atm/map/zone-set.model.ts:1-35`, CAS `zone.service.ts:225-247`). Not audited (it
holds no fact).

**`atm_crew_roles`** — `atm/crew-roles/crew-role.model.ts` (new, D9, X-10): `employeeId` (required),
`role` (`'leader' | 'specialist'`), `branchId` (the branch it was set under: audit and the branch
signal) + base fields; `{ employeeId: 1 }` unique partial `{ isDeleted: false }` `ux_employee`. Reads go
by employee, so the role follows the person. No row = specialist.

### 8.3 `apps/api/src/modules/atm/operations-boundary.ts` (new) — the catalogs, read only

Operations owns «المناطق», «القطاعات», «أنواع التشغيل» and the direction store rule over the areas;
ATM reads them here and copies none (R-4):

```ts
export const activeAreaNames: () => Promise<string[]>;                     // operationsAreaRepository.activeNames (areas/area.repository.ts:14)
export const sectorsInOrder: () => Promise<OperationsSectorDto[]>;         // every live sector, archived included, bySectorOrder
export const sectorsByIds: (ids: readonly string[]) => Promise<{ id: string; isActive: boolean }[]>;
export const shiftTypesInOrder: () => Promise<OperationsShiftTypeDto[]>;   // listAll + byShiftTypeOrder (shift-type.service.ts:40-42)
export const shiftTypesByIds: (ids: readonly string[]) => Promise<{ id: string; isActive: boolean }[]>;
export { directionResolver } from '../operations/crew/crew-direction';    // the CIT rule exactly; imports contracts, shared/errors and the area repository only
```

A source spec pins the file's imports to the areas, sectors and shift-types folders and
`crew/crew-direction.ts`. Two things ATM needs that are **not** catalogs do not cross:

- **Absence and leave** — `atm/crew/crew-availability.ts` (new) `atmCrewAvailabilityOn(ids, day)`:
  one `getDirectoryAttendanceDay` and one `approvedLeaveEmployeeIds` read (`platform/directory`), then
  the pure decision `crewAvailabilityFrom`. That function and `attendanceBucket` move from
  `operations/crew/crew-requirements.service.ts:53-100` to `packages/contracts/src/modules/operations.ts`
  beside `OperationsCrewAvailability` (`:1865`); the service re-exports both, so `crewAvailabilityOn`
  and `attendance-bucket.spec.ts` are unchanged and the two boards decide alike (DA-17).
- **Uncoded cars** — `uncodedOf`, `isUnidentified` and `NamedVehicle` move from
  `operations/crew/uncoded-vehicles.ts` to `packages/contracts/src/modules/operations-vehicle-codes.ts`
  beside `vehicleCodeNamesNothing` (`:36`), whose only import they need; `uncoded-vehicles.ts`
  re-exports them, so its callers do not change.

### 8.4 Settings — `atm.crewDepartmentIds` (D8)

`packages/contracts/src/modules/atm.ts` `AtmSettingKeys` (`:1357+`) gains
`CrewDepartmentIds: 'atm.crewDepartmentIds'` (doc comment: "HR department ids whose working employees
are the ATM crew board's leaders and specialists. A department ticked in one branch counts in every
branch that has it. Empty means the name rule — every active department named for ATM."). `atm.settings.ts`
declares it beside `MaintenanceLeaderDepartmentIds` (`:31-44`): `z.array(objectId()).max(50)`, default
`[]`, `allowedScopes: ['organization']`. The web settings catalog links it to `/atm/settings`
(`MANAGED_ELSEWHERE`, `apps/web/src/modules/system-admin/settings/lib/settings-catalog.ts:131-153`).
The source is `atmCrewDepartments()` (§5.5).

**Why a second setting.** `atm.maintenanceLeaderDepartmentIds` feeds the maintenance leader pickers
(the maintenance close and the replenishment and maintenance edit dialogs,
`atm/leaders/leaders.service.ts:1-8`); `atm.crewDepartmentIds` is the crew list of the replenishment
crews. Different purposes, so the owner may narrow one without the other. Both share one name fallback
(`atmDepartmentSource`, §5.5). The leader list keeps its raw reading; the crew list is widened (R-5).

### 8.5 The branch (D1, R-1, R-2) — `apps/api/src/modules/atm/crew/crew-branch.ts` (new)

| Function | Does |
|---|---|
| `atmCrewReadableBranches(ctx)` | the branches the board may be read for, as ATM files them (X-9), in the top bar's order; `own` → `[]` (R-2). Body: Appendix B.6 |
| `requireAtmCrewReadable(ctx, branchId, field)` | the branch resolved through the links (`resolveLinkedBranchId`, `atm-context.ts:141-142`), then 400 `OUT_OF_REACH` outside the list |
| `requireAtmCrewPlannable(ctx, branchId)` | …then 403 unless `crewActsInBranch(ctx, 'atmCrew.plan', b)` for some `b` in `branchesFiledAs(links, branchId)` (DA-2, DA-23) |

- **`GET /atm/crew-board/context`** (`atmCrew.view`) answers `AtmCrewContextDto { branches: { id; name;
  canPlan }[]; defaultBranchId }` = `branchChoices(ctx, await atmCrewReadableBranches(ctx), 'atmCrew.plan')`
  + names (§7.1). The board and the roles screen both read it. The module's refiner has already moved a
  caller placed in a linked source to its target on `/atm` (`atm.module.ts:347-350`), so `ctx.branchId`
  and the default are the target.
- **Reads** (`GET /atm/crew-board`, `GET /atm/crew-roles`): `branchId` present →
  `requireAtmCrewReadable(…, 'query.branchId')`; absent → the work branch
  (`readBranch`, `atm/settlements/shared/settlement-context.ts:85-97`), 422 `ATM_WORK_BRANCH_REQUIRED`
  (`CHOOSE_BRANCH` / `NO_BRANCH`) when blocked. The page always sends one.
- **Writes** (`POST /atm/crew-board`, `PUT /atm/crew-roles/:employeeId`): `body.branchId` required;
  `requireAtmCrewPlannable(ctx, body.branchId)` → 400 `OUT_OF_REACH` (`body.branchId`), then 403 (DA-2).
- `filedAs = branchesFiledAs(links, branchId)` (X-9) for people and vans.

### 8.6 `GET /atm/crew-board?date=&branchId=` — `atmCrew.view`

`AtmCrewBoardQuerySchema = z.object({ date: CrewDate.optional(), branchId: objectId().optional() }).strict()`.

`crew/crew.service.ts` `board(query, ctx, now)`:

1. The branch (§8.5); `date = query.date ?? addDays(cairoDateString(now), 1)` (`addDays`,
   `settlement-context.ts:118`); `today = cairoDateString(now)` (`atm/shared/cairo-time.ts:36`);
   `past = date < today`.
2. In parallel: the day head's `version` (0 if none); the live rows of `(branchId, date)`;
   `atmOperationIds()`; the links; sectors, shift types, area names (§8.3); `vehicleTypeNames()`;
   `atmCrewDepartments()` (§5.5).
3. `vans = atmVans(filedAs, operationIds)`: the branch's active ATM vans (D8). `duty = dutyRowsOn(day)`
   kept for vans in `vans` only → the Fleet roster vans.
4. **`vans`** of the payload, in Fleet code order: every roster van with its saved `main` and `evening`
   rows (or null); then every van a saved row holds that is not a roster van (off-roster, or no longer
   an ATM van of the branch), in the order its first row was created, with `isAtmVan = vans.has(id)`
   (DA-14) and its facts from `vanFacts`.
5. **`vehiclelessRows`**: saved rows with `vehicleId: null`, in creation order.
6. **`freeVans`**: `vans` minus the roster vans minus every van a saved row holds, each with
   `inWorkshop`. The web works out per shift what the draft still frees (§10.11).
7. **`workshopVehicleIds`**: `vansInWorkshop(every van of steps 4 and 6, day)`.
8. **`people`** (`crew/crew-people.ts`, §5.5): the effective crew departments' employees, not exited,
   `branchId ∈ filedAs` → `inCrew: true`; plus every person seated on a row of steps 4–5 who is not
   among them → `inCrew: false` (DA-14), read with `getDirectoryEmployees`. For all: the role
   (`atm_crew_roles` by employeeId; `atmCrewRoleOf`), `roleRecorded`, the job title
   (`jobTitleRepository.findByIdsSystem`, the CIT read `crew-requirements.service.ts:261-277`),
   `availability = atmCrewAvailabilityOn(ids, day)` (DA-17). Sorted: leaders first, then Arabic name,
   then code.
9. `canPlan = !past && crewActsInBranch(ctx, 'atmCrew.plan', b)` for a `b` filed as the branch (DA-23).

```ts
export interface AtmCrewRowDto {
  id: string; vehicleId: string | null; shift: AtmCrewShift; sectorId: string | null;
  direction: string | null; plannedTime: string | null; shiftTypeId: string | null;
  rowColour: OperationsCrewRowColourSetting | null;
  leaderEmployeeId: string | null; specialist1EmployeeId: string | null; specialist2EmployeeId: string | null;
  createdAt: string;
}
export interface AtmCrewVanDto {
  vehicleId: string; vehicleCode: string; uncoded: OperationsUncodedVehicleDto | null;
  onRoster: boolean;                                   // Fleet has a duty row for it that day
  drivers: { employeeId: string; fullNameAr: string | null }[];  // Fleet's, by name only (as CIT)
  isAtmVan: boolean;                                   // false → «لم تعد سيارة صراف آلي في هذا الفرع»
  main: AtmCrewRowDto | null;                          // its saved morning or «صباحي ومسائي» row
  evening: AtmCrewRowDto | null;
}
export interface AtmCrewFreeVanDto {
  vehicleId: string; vehicleCode: string; uncoded: OperationsUncodedVehicleDto | null; inWorkshop: boolean;
}
export interface AtmCrewPersonDto {
  employeeId: string; code: string; fullNameAr: string; status: string;
  jobTitle: { id: string; name: LocalizedString } | null; phone: string | null; branchId: string | null;
  role: AtmCrewRole; roleRecorded: boolean; inCrew: boolean;
  availability: 'absent' | 'onLeave' | null;
}
export interface AtmCrewBoardDto {
  date: string; today: string /* ISO midnight UTC of Cairo today — isCrewRecord's shape */; past: boolean;
  branch: { id: string; name: LocalizedString }; canPlan: boolean; version: number;
  vans: AtmCrewVanDto[]; vehiclelessRows: AtmCrewRowDto[]; freeVans: AtmCrewFreeVanDto[];
  workshopVehicleIds: string[]; unidentifiedVehicles: number;
  people: AtmCrewPersonDto[]; peopleSource: AtmLeaderDepartmentsSource;  // 'configured' | 'byName' | 'none'
  sectors: OperationsSectorDto[]; directions: string[]; shiftTypes: OperationsShiftTypeDto[];
}
```

`date` is `'YYYY-MM-DD'` and `today` an ISO instant: the pair `isCrewRecord` takes, which slices
`today` to 10 characters (`apps/web/src/modules/operations/lib/crew-record.ts:22-38`), as on CIT.
`unidentifiedVehicles` counts free ATM vans whose code and plate both name nothing (`isUnidentified`),
left out of `freeVans`: CIT's Round 32 rule. An empty `vans` is shown on the page (§10.8).

### 8.7 `POST /atm/crew-board` — `atmCrew.plan` — the whole day of one branch

```ts
const slot = () => objectId().nullable();
export const SaveAtmCrewRowSchema = z.object({
  id: objectId().optional(),                   // a saved row of this branch and date; absent → new
  vehicleId: objectId().nullable(),
  shift: z.enum(ATM_CREW_SHIFTS),
  sectorId: objectId().nullable(),
  direction: z.string().min(1).transform(normalizeOperationsDirection).nullable(),
  plannedTime: z.string().min(1).max(40).nullable(),
  shiftTypeId: objectId().nullable(),
  rowColour: OperationsCrewRowColourSchema.nullable(),
  leaderEmployeeId: slot(), specialist1EmployeeId: slot(), specialist2EmployeeId: slot(),
}).strict();
export const SaveAtmCrewPlanSchema = z.object({
  branchId: objectId(), date: CrewDate, version: z.number().int().min(0),
  rows: z.array(SaveAtmCrewRowSchema).max(500),
}).strict().superRefine(atmCrewPlanIssuesToZod);     // §8.1
```

**Whole-day semantics:** the rows are the branch's plan for the date. A saved live row of
`(branchId, date)` not named by any `id` is deleted (soft). A row with no van, no person and no field
is skipped. The web never sends a blank «صباحي» main row of a roster van, nor of a van whose evening
row holds it (§10.7). `rows ≤ 500` is the CIT cap (`operations.ts:2651`); an ATM day holds at most two
rows per ATM van plus its van-less rows (K-9).

`plan(input, ctx, now)` — every refusal writes nothing:

| Step | Check | Answer |
|---|---|---|
| 1 | §8.5 write rule on `body.branchId` | 400 `OUT_OF_REACH` / 403 |
| 2 | `date < today(Cairo)` | 422 `ATM_CREW_DAY_IN_PAST` `{ field: 'body.date', code: 'MIN_DATE', message: today }` |
| 3 | every `id` names a live row of `(branchId, date)` | 400 `{ field: 'body.rows.i.id', code: 'UNKNOWN_ROW' }` |
| 4 | newly placed vans (a new row with a van, or a van other than the saved row's): `vanFacts` + the ATM ids + `filedAs` + workshop on the day | 422 `ATM_CREW_VEHICLE_REFUSED`, one detail per row `{ field: 'body.rows.i.vehicleId', code: 'NOT_ACTIVE' \| 'NOT_ATM' \| 'OTHER_BRANCH' \| 'IN_WORKSHOP', message: vehicleCode }`; `IN_WORKSHOP` only for a van not on the day's Fleet roster (CIT's rule, T11) |
| 5 | newly placed people (a person in a slot the saved row did not hold them in, or any person of a new row): in `people` with `inCrew`, not exited, not away, role fits the slot | 422 `ATM_CREW_PERSON_REFUSED` `{ field: 'body.rows.i.<slot>', code: 'NOT_CREW' \| 'EXITED' \| 'ABSENT' \| 'ON_LEAVE' \| 'WRONG_SLOT', message: employeeId }` |
| 6 | newly chosen `sectorId` / `shiftTypeId` live and active (a kept archived one stays) | 422 `ATM_CREW_UNKNOWN_SECTOR` / `ATM_CREW_UNKNOWN_SHIFT_TYPE` `{ field: 'body.rows.i.sectorId' \| 'body.rows.i.shiftTypeId' }` |
| 7 | direction: `directionResolver()` with the saved row's text as `kept` | 400 `TOO_SMALL` / `TOO_BIG` (the CIT rule) |
| 8 | transaction (`unitOfWork`, `platform/kernel/unit-of-work.ts:5`): the day-head CAS (§8.2) | 409 `ATM_CREW_PLAN_STALE` |
| 9 | inside it: other branches' live ATM rows of the date — a van slot or a person shift taken. Best-effort for the person half (DA-18, G-20) | 409 `ATM_CREW_VEHICLE_TAKEN` `{ field: 'body.rows.i.vehicleId', message: vehicleCode }` / 409 `ATM_CREW_PERSON_TAKEN` `{ field: 'body.rows.i.<slot>', message: employeeId }` |
| 10 | writes: soft-delete the unnamed rows first, then updates (only when the snapshot differs), then creates — so a van moving between two rows of this branch never meets its old row in `ux_date_vehicle_slot`; an E11000 left after that is a concurrent other-branch save | 409 `ATM_CREW_VEHICLE_TAKEN` |

Steps 4–7 read Fleet and HR facts before the transaction: hints for the refusal's wording (the
governing rule). After commit: `auditService.recordMany` — one row per created, updated or deleted
crew row (§11.3) — then `signalCrewBoard(branchId, date)`. Answer: `{ ...board, changedCount }` with
`board: AtmCrewBoardDto` (CIT's shape, `crew.controller.ts:24-29`).

`signalCrewBoard(branchId: string, date: string | null): Promise<void>` (`atm/crew/crew-signals.ts`):
a plan save sends its date; a role save sends `null` (every date of the branch).

### 8.8 Error codes — `packages/contracts/src/errors/index.ts`, a new block after the settlements one (`:495+`)

| Code | HTTP | Detail codes |
|---|---|---|
| `ATM_CREW_PLAN_STALE` | 409 | — (another desk saved this branch's day since the draft was read) |
| `ATM_CREW_DAY_IN_PAST` | 422 | `MIN_DATE` |
| `ATM_CREW_VEHICLE_REFUSED` | 422 | `NOT_ACTIVE`, `NOT_ATM`, `OTHER_BRANCH`, `IN_WORKSHOP` |
| `ATM_CREW_VEHICLE_TAKEN` | 409 | — (another branch's row holds the van in that slot; the field names the row) |
| `ATM_CREW_PERSON_REFUSED` | 422 | `NOT_CREW`, `EXITED`, `ABSENT`, `ON_LEAVE`, `WRONG_SLOT` |
| `ATM_CREW_PERSON_TAKEN` | 409 | — (another branch's row seats the person in that shift) |
| `ATM_CREW_UNKNOWN_SECTOR` | 422 | — |
| `ATM_CREW_UNKNOWN_SHIFT_TYPE` | 422 | — |

Reused: `ATM_WORK_BRANCH_REQUIRED` (422, reads without a branch), `VALIDATION` (400: `OUT_OF_REACH`,
`UNKNOWN_ROW`, the five codes of §8.1, `TOO_SMALL`, `TOO_BIG`, zod's own), 403.

### 8.9 Routes and folder — `apps/api/src/modules/atm/crew/`, mounted at `/atm/crew-board`

| Method & path | Guard | Validation | Handler |
|---|---|---|---|
| `GET /context` | `authenticate`, `authorize('atmCrew.view')` | — | `context` |
| `GET /` | `authenticate`, `authorize('atmCrew.view')` | query `AtmCrewBoardQuerySchema` | `board` |
| `POST /` | `authenticate`, `authorize('atmCrew.plan')`, `rateLimit` 30/min per user (the zone save's limit, `atm/map/map.routes.ts:46-68`) | body `SaveAtmCrewPlanSchema` | `plan` |

Files: `crew-assignment.model.ts`, `crew-day.model.ts`, `crew-assignment.repository.ts`
(`liveForBranchDay`, `liveForDate`, the writes; `BaseRepository` with `{}` scope — the service applies
the branch), `crew-branch.ts` (§8.5), `crew-departments.ts` and `crew-people.ts` (§5.5),
`crew-availability.ts` (§8.3), `crew.service.ts`, `crew.controller.ts` (thin, ADR-003),
`crew.routes.ts`, `crew-snapshot.ts` (the audited snapshot), `crew-plan-checks.ts` (pure steps 3–6 and
9, unit-tested), `crew-signals.ts`.

---

## 9. «القادة والأخصائيون» and the crew-departments card (B3, D9, D8)

### 9.1 API — `apps/api/src/modules/atm/crew-roles/` (new), mounted at `/atm/crew-roles`

| Method & path | Guard | Body / query | Answer |
|---|---|---|---|
| `GET /` | `authenticate`, `authorize('atmCrew.view')` | query `{ branchId? }` (§8.5 read rule) | `AtmCrewRolesDto { branch, canPlan, peopleSource, people: AtmCrewRolePersonDto[] }` — every `inCrew` person of §8.6 step 8 (no availability): `employeeId, code, fullNameAr, jobTitle, role, roleRecorded`. `canPlan` as DA-23, without the past-day term. |
| `PUT /:employeeId` | `authenticate`, `authorize('atmCrew.plan')` | `SetAtmCrewRoleSchema = z.object({ branchId: objectId(), role: z.enum(ATM_CREW_ROLES) }).strict()` | the person's `AtmCrewRolePersonDto` |

`PUT`: the §8.5 write rule on `body.branchId` (400 `OUT_OF_REACH`, 403); the employee must be an
`inCrew` person of that branch → else 422 `ATM_CREW_PERSON_REFUSED` `NOT_CREW`; upsert by `employeeId`
(`$set: { role, branchId }`) — last write wins, as `PUT /operations/crew-board/requirements/:employeeId`
does (DA-13). Audited `{ moduleId: 'atm', entityType: 'crewRole', entityId: <row id> }`, create/update,
changes `role` (+ `employeeId` on create); then `signalCrewBoard(branchId, null)`. A role change never
edits a saved crew row: a leader already in a specialist slot keeps the seat and is marked (§10.10).

Files: `crew-role.model.ts`, `crew-role.repository.ts` (`findByEmployees`, `upsert`),
`crew-roles.service.ts`, `crew-roles.controller.ts`, `crew-roles.routes.ts`. People come from
`crew/crew-people.ts` (§5.5).

### 9.2 The card's endpoints — on the existing leaders router (`atm/leaders/leaders.routes.ts:36-48`)

`GET /atm/leaders/crew-departments` and `PUT /atm/leaders/crew-departments`, the `/departments` pair's
twins, under `assertAtmSettingsManager` (organization scope, `atm/shared/settings-authority.ts`),
answering `AtmLeaderDepartmentsDto` (`packages/contracts/src/modules/atm-settings.ts:789-796`) and taking
`SaveAtmLeaderDepartments`, saved through `settingsService.set` (audited `platform.setting`); a
department not active is a 400 at its index unless already stored (`leaders.service.ts:113-144`).
`AtmLeadersService` gains `crewDepartments(ctx)` / `saveCrewDepartments(input, ctx)` over
`atmCrewDepartments()` (§5.5): a row is `selected` when it is in the widened set, so ticking one
branch's copy shows every copy of that department ticked, and leaving a department out means unticking
it in every branch (App. A.4, `widened`). No new prefix.

---

## 10. Web

### 10.1 «الفرع» — one selector rule on the three screens (D1, D9, R-1)

`apps/web/src/modules/operations/lib/crew-branch.ts` (new, pure): `pickBoardBranch(param, context)` —
the address's branch when offered, else `context.defaultBranchId`, else `null` — and
`BOARD_REMEMBERED = ['branch'] as const`. The ATM pages import it (§10.3 lists it).

1. The page asks for its context first (`useOperationsCrewContext()` / `useAtmCrewContext()`); until it
   answers, nothing else is asked (the ATM map's rule, `docs/12-planning/atm-map-zones.md` §8.3).
2. `branch = pickBoardBranch(sp.get('branch'), context.data)`. When it differs from the address, the
   address is rewritten with `replace`, as the map does (`MachineMapPage.tsx:270-281`); the remembered
   filter then stores the branch actually shown.
3. `useRememberedFilters([sp, setSp], BOARD_REMEMBERED)`. The date is never remembered (the day is the
   board). A URL that already carries a query wins (`apps/web/src/shared/lib/useRememberedFilters.ts:21-27`).
4. **One branch offered:** the selector shows its name, disabled, so the desk always sees which branch
   it plans. **Several:** a select listing them by code. **None** (`branches: []`): one line
   (`branchNone`) and nothing more is asked. **`branch === null`** with several offered: the selector
   reads «اختر الفرع», and the table, pools and acts are not drawn.
5. Every read sends `branchId`; the board, the pool and the save use the same `branch`.
6. `mayPlan = can(planKey) && branches.find((b) => b.id === branch)?.canPlan === true`.
7. Changing the branch with unsaved work goes through the leave dialog. Both pages hold
   `useUnsavedGuard` (`apps/web/src/modules/atm/lib/useUnsavedGuard.ts:97-104`; on CIT as `guard`,
   `CrewBoardPage.tsx:483`), and `setBranch` asks `guard.confirmLeave` as `setDay` does
   (`CrewBoardPage.tsx:1324-1330`). A new (day, branch) starts a fresh history; a draft is never
   rebased across branches (DC-16).
8. Control: `FilterWithIcon` + `shared/ui/form` `Select` (the register's control,
   `RegisterFilters.tsx:214-231`), `sm:w-36`, the first control of the board's filter bar (CIT and ATM)
   and of the roles screen's toolbar.

### 10.2 CIT web changes

**API and queries** (`apps/web/src/modules/operations/api/`):
- `operations-api.ts:311-331`: add `getCrewContext()`, `getCrewBranchBoard(date, branchId)`,
  `getCrewBranchDirectory(date, branchId)`; `planCrew` (`:322-325`) answers
  `OperationsCrewBranchBoardDto & { changedCount }`; `getCrewBoard`/`getCrewDirectory` unchanged (the
  dialogs).
- `operations-queries.ts:654-666`: `useOperationsCrewContext()` (key `listKey(MODULE, 'crewContext', {})`,
  `staleTime` 5 minutes); `useOperationsCrewBranchBoard(date, branchId, enabled)` (key
  `listKey(MODULE, 'crewBoard', { date: date ?? 'tomorrow', branchId })`);
  `useOperationsCrewBranchDirectory(date, branchId, enabled)` (key `listKey(MODULE, 'crewDirectory',
  { date: date ?? 'tomorrow', branchId })`). The two existing hooks and keys are unchanged, so every
  spec that seeds them stays valid. `usePlanOperationsCrew` (`:695-707`) is unchanged: it invalidates by
  prefix.

**Libraries** (`apps/web/src/modules/operations/lib/`):
- `crew-branch.ts` (new, §10.1).
- `crew-plan.ts`: `toPlan` (`:997-1017`) returns `Omit<PlanOperationsCrew, 'branchId'>` (body
  unchanged; the page adds the branch); `looseRowNumber` (`:1161-1164`) takes an optional third
  argument `numbers?: { saved: Readonly<Record<string, number>>; total: number }` — a saved row →
  `saved[crewId]`, a row added on screen → `total + its place among the added rows`, no argument → as
  today; `standingForDay` (`:710-748`) takes an optional `{ notInPool: 'leave' }`; `planRefusal`
  (`:1061-1153`): `VEHICLE_CODE` gains `OPERATIONS_CREW_VEHICLE_NOT_CASH: 'notCash'` and
  `OPERATIONS_CREW_VEHICLE_OTHER_BRANCH: 'otherBranch'`, the field test maps
  `OPERATIONS_CREW_MEMBER_NOT_OFFERED` → `'crew'`, `PERSON_CODE.crew` gains `OTHER_BRANCH:
  'otherBranch'` and `ATM_CREW: 'atmCrew'`; `VehicleRefusal` / `PersonRefusal` widen to match.
- Unchanged: `crew-vehicles.ts`, `dispatch-crew.ts`, `crew-swap*.ts`, `crew-undo.ts`, `crew-drag.ts`,
  `crew-plan-filter.ts`, `standing-load.ts`, `type-colours.ts`.

**`pages/CrewBoardPage.tsx`** (anchors on today's file):

| Where | Change |
|---|---|
| `:381-383` | After `useSearchParams`: `useRememberedFilters([sp, setSp], BOARD_REMEMBERED)`; read the context; `const branch = pickBoardBranch(sp.get('branch'), context.data)`; write a differing branch back with `replace`; `mayPlan` also asks the branch's `canPlan`. |
| `:387` | `useOperationsCrewBranchBoard(date, branch, branch !== null)` |
| `:388` | `const day = date ?? (board.data?.date ?? '').slice(0, 10);` — kept verbatim (pinned by `crew-slot-picker.spec.tsx:618`). |
| `:403` | `useOperationsCrewBranchDirectory(day === '' ? null : day, branch, day !== '' && branch !== null)` |
| `:432-451` | `seen` gains `branch`; the rebase runs only when `seen.day === answeredDay && seen.branch === board.data?.branchId` (DC-16). |
| `:498-503` | `byId` over `members` + `directory.data?.seated`; `poolMemberOf` over `members` only, for `standingForDay`; `listPool` (`:2211`) keeps `members`. |
| `:559-562` | `rowName` passes `{ saved: board.data.looseNumbers, total: board.data.looseTotal }` to `looseRowNumber`. |
| `:1011-1021`, `:1052` | Filter `standingSources` by `board.data.standingVehicleIds`; `standingForDay(…, poolMemberOf, { notInPool: 'leave' })` plus the new toast. |
| `:1236` | `plan.mutateAsync({ ...toPlan(day, changes), branchId: branch })` |
| `:1280-1300` | Refusal words `refused.vehicle.notCash`, `refused.vehicle.otherBranch`, `refused.otherBranch`, `refused.atmCrew`, each with name or code. |
| `:1324-1330` | `setBranch`, the `guard.confirmLeave` shape of `setDay`. |
| `:2103-2105` | Insert «الفرع» as the bar's first control. The `<DayBox …/>` line stays verbatim (pinned by `crew-round32.spec.tsx:365`). |
| `:1632-1645` | The «ليست نقل أموال» tag for `notCash` vans and «بلا فرع» for `unattributedRowIds`. |
| `:2197` | After `CrewRosterNotice`: `<CrewCashNotice …/>` (new `components/CrewCashNotice.tsx`, the three notices of §7.10). |
| no branch | When `branch === null`: the toolbar, the bar with the selector, and a one-line prompt; no grid. |

Excel (`:1224-1229`) keeps its stem; its rows are the branch's, since they are the board's `shown`
(G-6). Words: App. A.1; messages for the four new codes in `apps/web/src/shared/lib/errors.ts` (the en
block near `:140`, the ar block near `:297`).

### 10.3 D12 — option (b): an ATM page assembled from the CIT pieces

**Picked: (b).** `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx` writes its own orchestration over
its own pure row model (`atm/lib/atm-crew-plan.ts`) and draws with the CIT board's pieces. Why not (a),
one engine with a board adapter:

1. **The rules that differ are the ones the CIT engine is built on.** CIT's row model assumes one row
   per van (`lib/crew-plan.ts:99-104, 181`), one row per person per day — a drop moves a person off every
   other row (`placeMember`, `:255-267`; `seatOf`, `:208-218`) — two people per slot
   (`CREW_SLOT_CAPACITY`, `:146-151`) and CIT's role rule (`fitsCrewSlot`, `operations.ts:2132-2133`, the
   opposite asymmetry to B2). An adapter would have to parameterise exactly those functions, under
   58 + 33 + 48 test cases (`crew-plan.spec.ts`, `crew-drag.spec.ts`, `crew-swap.spec.ts`).
2. **The CIT-only acts the ATM page does not carry** include the standing crew load
   (`CrewBoardPage.tsx:1022-1098`), «ألوان الأنواع» (`:2362-2372`), the add-to-areas offer (`:909-926`),
   the Operations crew-list notice (`CrewRosterNotice`, `:2197`) and the «محصنات» counts; each would be a flag an engine
   carries for one board.
3. **The precedent is a second page on the same pieces.** «الطاقم الثابت» is "the board minus the day":
   its own orchestration (1,488 lines) over every board piece, told by a scope provider which screen it
   is on (`apps/web/src/modules/operations/pages/StandingCrewPage.tsx:8-13`;
   `components/crew-plan-scope.tsx:1-45`). The ATM page is a third.
4. **CIT stays as it is.** No line of `CrewBoardPage.tsx` or `lib/crew-plan.ts` changes for ATM (the
   CIT slice S3 changes them for D1–D4 only); six pieces gain an opt-in prop whose default is today
   (§10.4).

The cost: the page-level flow (toolbar, save, undo wiring, record) exists twice, as it already does for
the standing crew (whose page ported the board's head, `StandingCrewPage.tsx:49-58`). A source spec
keeps the ATM page on the shared pieces (§12.7).

**The documented exception (stated once).** `modules/atm` imports from `modules/operations` on the web:
`components/CrewPlanFrame`, `CrewPlanChip`, `CrewPlanPools`, `CrewPlanSlot`, `CrewSlotPicker`,
`CrewVehiclePicker`, `CrewPlanControls` (`DirectionPicker`, `TimePicker`, `ShiftTypePicker`,
`RowColourPicker`, `VanPicker`), `CrewSwapDialog`, `BoardCrewCards` (`CrewVehicleHoverCode`),
`shift-type-look`, `crew-plan-icons`, `crew-plan-scope`; `lib/crew-drag` (the generic half),
`lib/crew-undo` (the generic history), `lib/crew-plan-filter`, `lib/crew-record`, `lib/type-colours`,
`lib/crew-vehicles` (`VehicleChoice`, `searchVehicleChoices`, `vanName`, `byVehicleCode`), `lib/crew-plan`
(types and rule-neutral reads: `PlanRow`, `CrewSlot`, `CREW_SLOTS`, `shiftTypeStrip`, `shiftTypeChoices`,
`planRowCard`, `awayOf`, `looseRowNumber`), `lib/crew-branch` (§10.1), `lib/report-export`
(`saveReportWorkbook`), `lib/use-cairo-today`. The docs say modules never import each other
(`docs/01-business/module-hierarchy.md:24-34`; `docs/02-architecture/module-structure.md:126`); the web
has no rule enforcing it and already imports across modules (operations → atm in five pages;
operations → fleet: `CrewSlotPicker.tsx` imports `fleet/components/roster/RosterBottomSheet`, pinned by
`crew-slot-picker.spec.tsx:472-473`). No operations component or library imports ATM: the five
operations pages import only `atm/lib/useMinWidth` and `atm/lib/useUnsavedGuard`, neither of which
imports Operations, so this adds no file-level cycle. Promoting the pieces to `shared/` is refused by
the same docs (business logic may not enter Layer 3, `module-structure.md:122`). The ATM lazy chunk
carries these pieces.

### 10.4 The opt-in props on shared pieces — every default is today's behaviour

| # | Piece | Prop / change | Default | ATM passes |
|---|---|---|---|---|
| P1 | `components/CrewPlanPools.tsx` `CrewPlanPool` (`:89-125`) | `flagFilters?: boolean` — when false the icon row (`:188-205`) is not rendered and `narrowed` (`:128`) reads the search only | `true` | `false` (A5) |
| P2 | `components/CrewPlanSlot.tsx` | `capacity?: number` replacing `CREW_SLOT_CAPACITY` at `:99`; the slot word asked through `scopedKey` (`:97`) | `CREW_SLOT_CAPACITY` | `1` (B1) |
| P3 | `components/CrewSlotPicker.tsx` `SlotPickerProps` (`:128-148`) / `useSlotPickerParts` | `offer?: { list: (search: string) => { options: PickOption[]; free: number }; roles: readonly CrewRole[] }` replacing the `slotPickList(...)` call (`:189`) and `slotRoles(...)` (`:241`) | CIT's two | `atmSlotPickList`, `atmSlotRoles` (§10.10) |
| P4 | `components/crew-plan-scope.tsx` | `CrewPlanScope = 'board' \| 'standing' \| 'atm'`; `ATM_WORDS` (App. A.3) in `scopedKey`; `showsDayFacts('atm') = true` (the day's facts — attendance, the van's drivers — today `scope === 'board'` only, `crew-plan-scope.tsx:23-24`); `showsRequirementFlags(scope) = scope !== 'atm'`; `crewReadKey(scope)` = `'atmCrew.view'` on atm, else `'operationsCrew.view'`; `ATM_WORD_KEYS`, read by `apps/web/src/modules/atm/atm-i18n.spec.ts` | `'board'` | `CrewPlanScopeProvider value="atm"` |
| P5 | `components/CrewPlanMemberCard.tsx` | `can(crewReadKey(scope))` at `:210`; `<CardHeld>` (`:135`) only when `showsRequirementFlags(scope)` | as today | — (via P4) |
| P6 | `lib/crew-swap.ts` + `components/CrewSwapDialog.tsx` | `SwapModel { capacity; fits(role, slot); fields: readonly SwapField[] }`, threaded through `swapRows` / `replaySwap`; `CIT_SWAP_MODEL = { CREW_SLOT_CAPACITY, fitsCrewSlot, SWAP_FIELDS }` replaces, in `crew-swap.ts`, the slot rule and capacity at `:265, 303` and `SWAP_FIELDS` at `:100, 337, 579, 620`; `SwapField` widened to the keys of the row type it is given (`R extends PlanRow`); the dialog takes `model?` and draws `model.fields` (`CrewSwapDialog.tsx:575`) | `CIT_SWAP_MODEL` | `ATM_SWAP_MODEL` (§10.7) |

The existing source pins on these files read text the props do not touch
(`crew-slot-picker.spec.tsx:472-476`, `crew-plan-hover.spec.tsx:388`, `crew-drag.spec.ts:358`,
`standing-crew-page.spec.tsx:670-672`); the `slotPickList`/`slotRoles` cases test `lib/crew-picker`,
which P3 does not change. `lib/crew-plan.ts`, `lib/crew-drag.ts`, `lib/crew-undo.ts`,
`CrewBoardPage.tsx` and `StandingCrewPage.tsx` are not edited for ATM.

### 10.5 ATM routes, navigation, overview

`apps/web/src/modules/atm/routes.tsx` header lines (`:1-43`, the `//   /atm/<path>   <key>` format the
navigation specs regex-check):

```
// The crew board (docs/12-planning/atm-crew-board.md):
//   /atm/crew-board            atmCrew.view            (one branch's day: vans, crews, morning/evening)
//   /atm/crew-roles            atmCrew.view            (leaders and specialists — edits need atmCrew.plan)
```

Two `<Route>`s inside `<AtmDisplayScope>` (`:84`), each `<RequirePermission permission="atmCrew.view">`
around `AtmCrewBoardPage` / `AtmCrewRolesPage`, after `control`. `ATM_SHORTCUTS`
(`atm/pages/AtmOverviewPage.tsx:40-181`) gains, after `/atm/control`,
`{ to: '/atm/crew-board', titleKey: 'atm.nav.crewBoard', descKey: 'atm.cards.crewBoard', icon: UsersIcon, permission: 'atmCrew.view' }`
and `{ to: '/atm/crew-roles', titleKey: 'atm.nav.crewRoles', descKey: 'atm.cards.crewRoles', icon: BadgeIcon, permission: 'atmCrew.view' }`.
Navigation rows: §11.1. Census (`shared/lib/remembered-filters-coverage.spec.ts`): `AtmCrewBoardPage` and
`AtmCrewRolesPage` in COVERED — the board with `['branch']` (`date` excluded: "resolves server-side to
tomorrow — the day the board IS", CrewBoardPage's reason, `:281-284`), the roles screen with
`['branch', 'q']` (R-1).

### 10.6 ATM API client — `apps/web/src/modules/atm/api/crew-api.ts`, `crew-queries.ts` (new)

Keys by the platform factory (`['atm', feature, kind, params]`, `api/settlements-queries.ts:1-5`):
`atmCrewKeys.context`, `atmCrewKeys.board = featureKey('atm','crewBoard')`,
`atmCrewBoardKey(date, branchId)`, `atmCrewKeys.roles`, `atmCrewRolesKey(branchId)`; the card's
`['atm','leaders',{kind:'crew'}]`. Hooks: `useAtmCrewContext()` (5 minutes stale);
`useAtmCrewBoard(date | null, branchId | null)` (enabled when `branchId !== null`);
`useSaveAtmCrewPlan()` (on success `setQueryData` with the answered board; `onError` declared so the
page alone words refusals; `ATM_CREW_PLAN_STALE` refetches the board); `useAtmCrewRoles(branchId)`;
`useSetAtmCrewRole()` (optimistic, rolled back on error); `useAtmCrewDepartments()` /
`useSaveAtmCrewDepartments()` (stale `['atm','crewBoard']`, `['atm','crewRoles']`).

### 10.7 The row model — `apps/web/src/modules/atm/lib/atm-crew-plan.ts` (new, pure, spec'd)

```ts
export interface AtmPlanRow extends PlanRow {   // PlanRow: crew-plan.ts:98-143
  shift: AtmCrewShift;
  sectorId: string | null;
  isAtmVan: boolean;                            // DA-14 mark
}
// PlanRow fields, ATM meanings: slots.captain = «القائد» (≤ 1), slots.specialist1/2 (≤ 1 each);
// notes always null; shipments always 0; onRoster = Fleet duty row that day; crewId = saved row id.
```

| Function | Does |
|---|---|
| `toAtmRows(board)` | each van → its main row `van:<id>`: the saved `main`, else a blank «صباحي» row — for a roster van, and for an off-roster van whose only saved row is its evening row (DA-3); then, when saved, `van:<id>:evening`; then `loose:<id>` rows. `leaderEmployeeId → slots.captain[0]` etc. |
| `orderAtmRows(rows)` | the drawn order: each main row followed by its van's evening row (DA-3) |
| `atmSeatsOf(rows, id)` | every seat of a person: `{ key, slot, shift }[]` (up to two: morning + evening) |
| `placeAtm(rows, key, slot, id, from)` | DA-4: refuses a full slot (same array back, DA-5); takes the person off `from` when it is a seat; off any seat on another row whose shift clashes with the target's; off another slot of the target row |
| `freeAtm(rows, id, key?)` | the chip's ✕ (that seat only); a seat dropped on a pool (that seat only) |
| `canAddEvening(rows, row)` / `addEvening(rows, mainKey, n)` | DA-9: a blank evening row of the same van (`new:<n>`, `vehicleId`, `onRoster`, `drivers` copied, `shift: 'evening'`) |
| `setShift(rows, key, shift)` → `rows \| { refused: 'eveningExists' \| 'personClash'; employeeId? }` | DA-7 |
| `discardAtmRow(rows, key)` | DA-8 |
| `atmVanChoices(rows, original, free, forKey, workshop)` → `VehicleChoice[]` | §10.11 |
| `giveAtmVan(rows, key, choice)` | a van-less row takes the van: merges into the van's blank main row (main shifts), becomes the van's evening row (evening), or becomes the van's row where it stands (an off-roster van) — CIT's `attachVan` / `takeVehicle` (`crew-plan.ts:362-430`) with the shift's van slot |
| `atmSameRow(a, b)` | CIT `sameRow` (`:882-890`) + `shift` + `sectorId` |
| `atmChangeCount(rows, original)` | «حفظ (n)»: rows differing + saved rows gone |
| `rebaseAtmDraft(draft, base, next)` | CIT `rebaseDraft` (`:941-964`) with `atmSameRow`; untouched → `next` |
| `toAtmPlan(day, branchId, version, rows)` → `{ body: SaveAtmCrewPlan; keys: string[] }` | every row that is content, in drawn order (`keys[i]` = the row of `rows[i]`, for refusals): a person, any field, an evening row, `shift !== 'morning'`, or an off-roster van with no evening row (the van is its content). Not sent: a blank «صباحي» main row of a roster van, or of a van whose evening row holds it; a blank van-less row |
| `atmPlanRefusal(error, keys, people, vans)` | a server detail `body.rows.i.<field>` → `{ key, box, message }` (App. A.3) |
| `atmCrewMember(person)` → `OperationsCrewMemberDto` | the one adapter: requirements `{ isCaptain: role === 'leader', isSpecialist: role === 'specialist', every other flag false }`, `hasWeapon/hasLicense/hasTemporaryLicense: false`, `assignedVehicleId: null`, `availability` — so every chip, pool and card reads green leader / red specialist (`CrewPlanChip.tsx:3-5`) |
| `atmRowShortfall(row)` | DA-16 |
| `atmLooseNumber(rows, key)` | DA-24 |
| `ATM_SWAP_MODEL` | `{ capacity: 1, fits: atmFitsForSwap, fields: ['sectorId','direction','plannedTime','shiftTypeId','rowColour'] }` |

### 10.8 The ATM page — `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx` (new)

Wrapped in `CrewPlanScopeProvider value="atm"`. The board's layout (`CrewBoardPage.tsx:1841-2396`), from
its pieces:

1. **Frame**: `PageContainer fullHeight` → `BOARD_FRAME` with the whole-board drop target (`crew-drag.ts`
   generic half: `beginDrag`, `droppedMember`, `targetAt`, `acceptsDragOver`).
2. **Toolbar**: `CrewPlanHand` + the counts strip (`shiftTypeStrip` over the rows: «الإجمالي», one chip
   per active type, «بدون نوع», «صيانة N» from `workshopVehicleIds`; `HEAD_STRIP`, `HEAD_CHIP`,
   `countChipTone`); acts: `ViewOnlyMark` / `RecordMark` + «العودة إلى اليوم» on a past day, «إضافة صف
   بدون سيارة», «Excel», «تراجع», «حفظ (n)». The CIT-only acts are absent (§1.4).
3. **Filter bar**: «الفرع» first (§10.1, DA-22), then `DayBox` «يوم التشغيلة», van code, person,
   «الاتجاه», «النوع», «المعروض N من M» — `crew-plan-filter.ts` over `AtmPlanRow` (no change). No other
   new filter (G-17).
4. **Notices**:
   - no ATM vans in the branch → `atm.crew.noVans`, naming Fleet's «التشغيل» (A4, D8);
   - `peopleSource === 'none'` → the crew-list notice with a link to `/atm/settings` for
     `atmSettings.manage` holders (the `CrewRosterNotice` pattern, `CrewRosterNotice.tsx:38-50`);
   - `peopleSource === 'configured'` and no `inCrew` person in the branch → `atm.crew.roster.emptyBranch`,
     with the same link (R-5, K-10);
   - no branch chosen / none in reach → `atm.crew.branchChoose` / `branchNone`.
5. **Grid** `CREW_PLAN_GRID`: the two pools (P1 `flagFilters={false}`), then the table (`DataTable`,
   `stickyHead`), rows in `orderAtmRows` order.

**Columns (D11, A1, A2):**

| # | key | header | cell |
|---|---|---|---|
| 1 | `vehicle` | «السيارة» | van code with `CrewVehicleHoverCode` + `planRowCard` (drivers by name); second line: the shift chip (§10.9), «إضافية» for an off-roster van, `atm.crew.vehicles.notAtm` when `!isAtmVan`, ⚠ shortfall, ⇄; a van-less row: `VanPicker` «بدون سيارة (n)» (DA-24) |
| 2–4 | `leader`, `specialist1`, `specialist2` | «القائد», «أخصائي 1», «أخصائي 2» | `CrewPlanSlot` with `capacity={1}` (P2) |
| 5 | `sector` | «القطاع» | a thin `SectorPicker` (`atm/components/crew/`, built from `CrewPlanControls`' `FloatingPanel`, `CrewPlanControls.tsx:153`) over the active sectors in catalog order, «بدون قطاع»; an archived one kept on its row and named «(موقوف)» |
| 6 | `direction` | «الاتجاه» | `DirectionPicker` over `board.directions`, free text allowed, no add offer (§1.4) |
| 7 | `time` | «التوقيت» | `TimePicker` |
| 8 | `type` | «النوع» | `ShiftTypePicker` over `board.shiftTypes` |
| 9 | `actions` | «اللون» | `RowColourPicker` (not on an evening row, DA-10) · the bin · «+» (§10.9) |

No «ملاحظات» anywhere: table, Excel, swap fields, undo words (A2).

### 10.9 Morning, evening, «صباحي ومسائي» (A3, Q-shifts, D10)

- **The main row.** A van with no saved main row opens as a blank «صباحي» main row; a saved main row
  shows its own shift («صباحي» or «صباحي ومسائي»). An off-roster van whose only saved row is its
  evening row draws that blank morning row above it (DA-3).
- **«+»** sits in the actions line right after the bin (`data-row-add-evening`), shown per DA-9, label
  «إضافة صف مسائي — <van>»; press → `addEvening` (one undo step «إضافة صف مسائي للسيارة …»). The new row
  is drawn directly under, blank, «مسائي».
- **Evening row**: the hatched night tone `EVENING_ROW` (`atm/components/crew/atm-crew-look.ts`; the
  classes in Appendix B.7), with CIT's row bar (`ROW_BAR`, `shift-type-look.tsx:141-142`) in indigo,
  `data-row-shift="evening"`, a «مسائي» chip with `MoonIcon`; no colour picker; its bin deletes it (the
  main row stays). On evening rows only, the tone replaces the type's colour and any hand-picked
  colour (DA-10); the type still shows in its «النوع» cell.
- **Main rows** keep the CIT colour rules (`resolveRowColour`, `lib/type-colours.ts:123-133`; `rowTint`);
  `data-row-shift="morning" | "both"`.
- **The shift chip** on the main row is a button («صباحي» `SunIcon` / «صباحي ومسائي» sun+moon) opening a
  two-choice menu; «صباحي ومسائي» is disabled while the van has an evening row, tip «احذف الصف المسائي
  أولًا»; on a van-less row the menu has three choices; the tip names the window (`ATM_CREW_SHIFT_WINDOWS`).
  A refused switch is named in a toast with the person's name (DA-7). One undo step «تغيير وردية الصف …».
- The counts strip counts rows (an evening row is a row).

### 10.10 Slots, pools, the slot's list (B1, B2, A5)

- **Drop rule** — `atm/lib/atm-crew-drag.ts` `atmResolveDrop(rows, target, id, role, away, from)` → CIT's
  `DropDecision` (`crew-drag.ts:191-195`), so `CrewPlanSlot` draws it unchanged: pool → `free` (a seat) /
  `stay`; away → `refuse` (absent / on leave) unless moving within their own row; slot → `stay` when the
  person is there, `refuse 'notSpecialist'` for a leader aimed at a specialist slot, `refuse 'full'`
  when taken, else `place`; row → DA-6.
- **Marks** — a leader already in a specialist slot (seated before their role changed) keeps the seat
  with CIT's «ليس أخصائيًا» ring (`wrongSlotOf`'s `notSpecialist`); a specialist in the leader's slot is
  not marked (B2); a person `inCrew: false` keeps the seat with `atm.crew.people.notCrew` (DA-14).
- **Pools** — `CrewPlanPool` ×2 with `flagFilters={false}` (A5): «القادة» lists `role === 'leader'`,
  «الأخصائيون» `role === 'specialist'` (CIT's `listPool` order: free, placed, away last), search only
  (`PlanPoolQuery` with `flags: []`), `inCrew` people only. `placedAt` names both seats when a person
  has two (`atm.crew.placedTwice`). «متاح N» = in no row.
- **The slot's list** — `CrewSlotPicker` with P3: `atmSlotRoles('captain') = ['captain','specialist']`
  (leaders, then specialists), specialist slots `['specialist']`; `atmSlotPickList` sections: `free` (no
  seat clashing with the row's shift; a seat in the other shift is named beside the name), `seated` (a
  clashing seat — picking moves the person), `away`.
- **Hover card** — the CIT card through P4/P5: phone shown to `atmCrew.view`, no requirement flags,
  attendance line on.

### 10.11 The free-car list on ATM — the vans a van-less row may take

`atmVanChoices` builds CIT's `VehicleChoice[]` (`lib/crew-vehicles.ts:46-66`) for a row of shift S: (1)
Fleet roster vans whose slot for S is free in the draft — group `roster`, `vanKey` = the van's blank
main row for morning/both (merge), null for evening (the row becomes the van's evening row); (2) free
vans of the payload not held in the draft for S's van slot — group `other`, unpickable when
`inWorkshop`; uncoded vans last (`uncoded`). `CrewVehiclePicker` draws them with ATM `words` («سيارات
الصراف الآلي» …) and `unidentified={board.unidentifiedVehicles}`. The group words
`operations.crewPlan.vehicles.group.roster` / `.other` read correctly on ATM (no `cashTransfer` or
`standing` group is produced).

### 10.12 Undo, swap, save, realtime, record, Excel

- **Undo** — `UndoHistory<AtmCrewDraft>` with `AtmCrewDraft = { rows: readonly AtmPlanRow[] }` over CIT's
  generic `startHistory / record / undo / sealHistory / rebaseHistory` (`lib/crew-undo.ts:61-152`);
  `sameAtmDraft`; Ctrl/⌘Z by `isBoardUndoKey` (`:222+`); limit 200. Kinds: CIT's words where the act is
  the same (place, free, direction, time, type, colour, addRow, removeRow, clearRow, giveVan, dropVan,
  swap, move) plus `addEvening`, `removeEvening`, `shift`, `sector` (App. A.3).
- **Swap** — `CrewSwapDialog` with `model={ATM_SWAP_MODEL}` (P6) and `rows` = the rows of the same shift
  as the first row (DA-12); one undo step.
- **Save** — «حفظ (n)» sends `toAtmPlan(day, branch, board.version, rows)`; on success the answered board
  replaces the draft and history (CIT: the `seen` block, `CrewBoardPage.tsx:432-451`); a refusal is put
  on its row and box (`atmPlanRefusal`) and named in one toast; `ATM_CREW_PLAN_STALE` refetches, the
  draft is rebased under the new answer, and the toast shows `atm.crew.error.ATM_CREW_PLAN_STALE`;
  pressing «حفظ» again sends the rebased draft with the new version. `useUnsavedGuard` guards leaving and
  a branch change (§10.1).
- **Realtime rebase** — a new server answer of the same (day, branch) while not saving → `rebaseHistory`
  with `rebaseAtmDraft` (CIT's `seen` pattern, `CrewBoardPage.tsx:432-451`); the next save carries the
  new `version`. Signals: `atm.crewAssignment` (organization rooms) and `atm.crewBoard` (branch rooms,
  X-13).
- **Past day** — `isCrewRecord(day, useCairoToday(), { board, arrivedAt })` (`lib/crew-record.ts:22-38`;
  the DTO carries `today` and `past`): read only, the server's rows drawn, `RecordMark`.
- **Excel** — `saveReportWorkbook('atm-crew-board', [atmCrewSheet(...)], day)` over the filtered rows in
  drawn order (`atm/lib/atm-crew-export.ts`): «م», «السيارة», «الوردية» (DA-15), «القائد», «أخصائي 1»,
  «أخصائي 2», «القطاع», «الاتجاه», «التوقيت», «النوع». A person the list no longer names reads «—»; an
  archived sector or type by its name; uncoded vans as CIT (`sheetVanName`). The file name does not name
  the branch (G-6).

### 10.13 «القادة والأخصائيون» — `apps/web/src/modules/atm/pages/AtmCrewRolesPage.tsx` (new)

- `PageHeader` «القادة والأخصائيون»; the toolbar starts with «الفرع» (§10.1, DA-22).
- Toolbar: the search («بحث بالاسم أو الكود», folded, remembered as `q`), the counts «القادة N ·
  الأخصائيون N · لم يُحدَّد N», one line of rule `atm.crewRoles.rule` (B2).
- Table (`DataTable`, the board's dark look): «م», «الكود», «الاسم», «الوظيفة», «الدور» — a two-option
  segmented control «قائد» / «أخصائي» (`role="radiogroup"`, each option `aria-checked`); an unrecorded
  person on «أخصائي» with the badge «لم يُحدَّد بعد». A press saves at once (`useSetAtmCrewRole`,
  optimistic, rolled back with a toast on refusal), a toast «تم: … قائدًا / أخصائيًا».
- `canPlan === false` → the control is disabled and `ViewOnlyMark` states why.
- `peopleSource === 'none'`, or configured with nobody in the branch → the notices of §10.8 item 4.

### 10.14 The settings card — `LeaderDepartmentsCard` gains `variant?: 'leaders' | 'crew'`

`apps/web/src/modules/atm/components/settings/LeaderDepartmentsCard.tsx` (`:1-40`): `variant` (default
`'leaders'`, today's card) picks the hooks (§10.6) and the words: the crew variant reads its own
`atm.settings.crewDepartments.*` keys where the leaders card's words name the leader list, and shares
the rest (App. A.4). `AtmSettingsPage.tsx:28` mounts `<LeaderDepartmentsCard variant="crew" />` right
after the leaders card.

### 10.15 `AtmDisplayScope` — the layout risk

Every ATM page sits under `AtmDisplayScope` (`routes.tsx:84`), which scales text up to 140 %
(`ATM_TEXT_SIZES`, `packages/contracts/src/modules/atm-settings.ts:805`), can bold everything and
recolours table lines (`apps/web/src/styles.css:142-201`). The board's pieces are sized for 100 %: slots
have fixed widths per breakpoint (`CrewPlanSlot.tsx:121-131`, `w-[8.75rem]` … `min-[1900px]:w-[12.25rem]`),
the actions line is `h-8`, the pool height is a constant (`CREW_PLAN_POOL_HEIGHT`,
`components/CrewPlanFrame.tsx:128`), and `useMinWidth` breakpoints read the viewport, not the text. At
125–140 % names are expected to truncate earlier, slots to grow taller, the 9-column table to need
horizontal scroll at 1280 px, and bold to widen chips. What holds: the row bar is a box-shadow and the
tints are cell backgrounds, so «خطوط الجداول» does not touch them; the frame scrolls (`BOARD_FRAME`).
**Decision:** the board stays under the scope (the owner's setting covers every ATM page) and is checked
by hand at 90 / 100 / 125 / 140 % and bold, light and dark, at 1280 / 1440 / 1920 px before release
(§13.2); the copy-as-table handler copies the board's text as for any ATM table. G-15 if a size breaks
the layout.

---

## 11. Permissions, navigation, realtime, audit, indexes

### 11.1 ATM — permissions, manifest, page, navigation, seed

`apps/api/src/modules/atm/atm.module.ts`:

```ts
// The ATM crew board (2026-12-01) — «operations/crew-board … زيها بس للATM»: one branch, one day.
const crewPermissions = declarePermissions('atm', 'atmCrew',
  { en: 'ATM crew board', ar: 'لوحة تشغيلة الصراف الآلي' }, ['view'],
  [{ action: 'plan', name: { en: 'Plan the ATM crews and set leaders and specialists',
                              ar: 'تخطيط أطقم الصراف الآلي وتحديد القادة والأخصائيين' } }],
  'atm.crew-board');
```

- `atmPermissions` + `...crewPermissions` (`:353-370`); no parenthesis in either name
  (`atm.module.spec.ts:172-176`).
- `atmPages` + `{ id: 'atm.crew-board', moduleId: 'atm', name: { en: 'ATM crew board', ar: 'لوحة تشغيلة
  الصراف الآلي' }, route: '/atm/crew-board', sortOrder: 87 }` after `atm.control` (85). `/atm/crew-roles` is
  a route of this page, not a page of its own: a page every permission skips fails
  `atm.module.spec.ts:178-183`, and `/operations/requirements` rides its board's page the same way
  (`operations.module.ts:150-183` lists no such page).
- `routes` + `{ prefix: '/atm/crew-board', router: buildAtmCrewRouter() }`,
  `{ prefix: '/atm/crew-roles', router: buildAtmCrewRolesRouter() }`.
- `collections` + `'atm_crew_assignments'`, `'atm_crew_days'`, `'atm_crew_roles'`.
- Head comment (`:1-21`): one line naming this spec.
- **Pins** — `atm.module.spec.ts:1-9` header and lists: 47 permissions, 13 pages, 20 routes, 27
  collections (today 45 / 12 / 18 / 24; the header's "15 routes, 23 collections" is already stale and is
  corrected in the same edit); one new case: "puts the crew keys on the crew-board page".
- **Seed:** `seedAtm` grants every `atmPermissions` key to `super-admin` (`atm.seed.ts:30-41`) — no code
  change; no other role is widened (D11). ATM keys produce no permission-matrix diff
  (`scripts/gen-permission-matrix.mjs:10-12`). `npm run check:page-registry` must pass.
- **Navigation** — `apps/api/src/seed-navigation.ts`, after the `/atm/control` row (`:1318-1323`) and
  before `/atm/settings` (`:1324-1332`):

```ts
{ en: 'ATM Crew Board', ar: 'لوحة تشغيلة الصراف الآلي', route: '/atm/crew-board', icon: 'users', permission: 'atmCrew.view' },
{ en: 'Leaders and Specialists', ar: 'القادة والأخصائيون', route: '/atm/crew-roles', icon: 'badge', permission: 'atmCrew.view' },
```

  Row-count pins 161 → 163 (App. C). CIT adds no row (R-8). The settlement-row pin
  (`seed-navigation.spec.ts:246-260`) is untouched: the new rows come after the four it reads.

### 11.2 Operations — what changes

| Surface | CIT slices (S2–S3) | «القطاعات» slice (S1) |
|---|---|---|
| Permissions, pages | none | none |
| Route prefixes | none (`/context` sits inside `/operations/crew-board`) | `/operations/sectors` (14 prefixes) |
| Collections | none (`branchId` is a new field, no index) | `operations_sectors` (14 collections) |
| Boot migrations | `migrateCrewRowBranches` (§7.4) | none |
| Manifest version | none | `0.15.0 → 0.16.0` (`operations.module.ts:237`, R-8) |
| Realtime topics | none | `operations.sector` → `operationsCatalog.manage` |
| Navigation rows | none | none |

### 11.3 Audit and realtime

| Entity / topic | Written by | Permission (`realtime-registry.ts`) |
|---|---|---|
| `operations.crewAssignment` (existing; the create diff gains `branchId`, DC-15) | CIT save | `operationsCrew.view` (`:68`) — unchanged |
| `operations.sector` (audit: create / update) | §6.2 | `operationsCatalog.manage` (after `:78`) |
| `atm.crewAssignment` (audit: create / update / delete per row; snapshot: branchId, date, vehicleId, shift, sectorId, direction, plannedTime, shiftTypeId, rowColour, the three slots) | ATM plan save | `atmCrew.view` (ATM block `:18-50`) |
| `atm.crewRole` (audit: create / update) | role PUT | `atmCrew.view` |
| `atm.crewBoard` (signal only, with `branchId`; `entityId` = the day head's id, or the branch id for a role save; no audit row) | `signalCrewBoard(branchId, date \| null)` after every ATM plan save and role save — `atm/crew/crew-signals.ts` with its literal `{ moduleId: 'atm', entityType: 'crewBoard' }` pair (the settlements precedent, `apps/api/src/modules/atm/settlements/shared/day-signals.ts:1-31`) | `atmCrew.view` |

Web (`apps/web/src/platform/realtime/invalidation-registry.ts`, ATM block `:138-221`):
`'atm.crewAssignment': [['atm','crewBoard']]`, `'atm.crewRole': [['atm','crewRoles'], ['atm','crewBoard']]`,
`'atm.crewBoard': [['atm','crewBoard'], ['atm','crewRoles']]`; `'operations.sector': [['operations','sectors'],
['atm','crewBoard']]`, and `['atm','crewBoard']` added to `'operations.shiftType'` (`:308`) and
`'operations.area'` (`:292`) (DA-21). The registry spec fails until each topic is classified
(`realtime-registry.ts:5-9`). Catalog edits reach an ATM board live only for holders of both keys (X-12).

### 11.4 Indexes

| Collection | Index | Built by |
|---|---|---|
| `operations_crew_assignments` | none new; `ux_day_vehicle` unchanged | — (`migrateCrewAssignmentIndexes` finds no drift) |
| `operations_sectors` | `ux_name` unique partial | `seedOperations` line (§6.2) + `db:sync-indexes` |
| `atm_crew_assignments` | `ux_date_vehicle_slot`, `ix_branch_date`, `ix_date` | `atmIndexedModels()` first group (`atm-indexes.ts:109-130`) at boot (`atm.seed.ts:42`) + `db:sync-indexes` |
| `atm_crew_days` | `ux_branch_date` | same |
| `atm_crew_roles` | `ux_employee` | same |

`db:sync-indexes` (`apps/api/package.json:16`) reaches every model through the manifests
(`sync-indexes.models.ts:9-11`).

---

## 12. Tests

New test cases only; the existing specs each slice edits, or must leave green, are listed in
Appendix C.

### 12.1 Contracts

- `packages/contracts/src/modules/atm-crew.spec.ts` (new): `atmCrewSlotFits` (leader→leader ✓,
  specialist→leader ✓, specialist→specialist1/2 ✓, leader→specialist1/2 ✗); `atmCrewRoleOf(undefined) =
  'specialist'`; `atmShiftCovers`, `atmShiftsClash` (the 3×3 table), `atmVanSlotOf`; `CrewDate`
  (`2026-02-30` refused); `atmCrewPlanIssues`: each of the five codes alone, all together (all reported,
  the later row named), morning + evening same person ✓, both + morning same person ✗, both + evening
  same van ✗, morning + evening same van ✓, two van-less rows same person different shifts ✓;
  `SaveAtmCrewPlanSchema`: strict (a `notes` key is refused), single-id slots, `rows ≤ 500`, calendar
  date, the evening colour rule.
- `packages/contracts/src/modules/atm-departments.spec.ts` (new): `atmDepartmentSource` configured
  (raw) / byName / none; `atmCrewDepartmentSource`: a configured copy widened to the same department in
  another branch and in a branch added later, an inactive configured unit kept, byName unchanged.
  `isAtmDepartmentName`'s cases stay in the leader-list spec (re-export).
- `crewAvailabilityFrom`, `attendanceBucket`, `uncodedOf`, `isUnidentified`: their existing specs stay
  green through the re-exports (App. C).
- Sector schemas (operations contract spec): trim, max 60, unique ids in order, strict.

### 12.2 API unit (pure, no database)

| Spec | Covers |
|---|---|
| `apps/api/src/shared/base/crew-acts-in-branch.spec.ts` | whole branch ✓; a delegate with copies in A and B → A ✓, B ✓, C ✗; department / section / own with no reach list, placed in A → A ✓, B ✗; a `branch` grant reaching A, placed in B → A ✓, B ✗; key not held → ✗, also on a synthetic context whose union reach names A |
| `apps/api/src/shared/base/branch-choices.spec.ts` | default: top bar when offered → home when offered → the only one → null; `canPlan` per branch; `[]` |
| `apps/api/src/modules/fleet/vehicles/vehicle-kinds.spec.ts` | §5.1, the over-inclusion cases included |
| `apps/api/src/modules/operations/crew/crew-departments.spec.ts` (new) | `resolveAtmCrewDepartmentIds`: configured → widened; empty → byName; key undeclared (`SETTING_UNKNOWN_KEY`) → byName |
| `apps/api/src/modules/operations/crew/crew-branch.spec.ts` | `crewReadableBranches`: organization → all active, with `activeBranchId` that one; branch → home, with a reach list the list; department home-only → home; department copies by delegation → their branches; section → home; own → home, own unplaced → `[]`. `resolvePlanBranch`: sent → sent; absent with one plannable branch → it; none or several → 400 `OPERATIONS_CREW_BRANCH_REQUIRED`, message in `ctx.locale` |
| `apps/api/src/modules/operations/crew/cash-vans.spec.ts` | setting wins when non-empty; else Fleet ids; `operationId: null` never cash |
| `apps/api/src/modules/atm/crew/crew-branch.spec.ts` | `own` → `[]`; a linked source offered as its target only; a sent source id resolves to the target before the reach check; plan passes when a branch filed as the board's is plannable |
| `apps/api/src/modules/atm/crew/crew-plan-checks.spec.ts` | "newly placed" for vans and people (moved between rows, kept, new row); each detail code of steps 4–6; a kept archived sector/type; a kept leader in a specialist slot; a kept away person |
| `apps/api/src/modules/atm/crew/crew-people.spec.ts` | configured ids widened, name fallback, `branchesFiledAs` with a link, exited dropped, seated outsiders `inCrew: false`, sort |
| `apps/api/src/modules/atm/crew/crew-availability.spec.ts` | one attendance and one leave read for the list; the pure decision |
| `apps/api/src/modules/atm/operations-boundary.spec.ts` | source pin: imports only the areas, sectors, shift-types folders and `crew/crew-direction.ts` |
| `apps/api/src/modules/atm/crew/crew-board.spec.ts` | roster vans first, off-roster after in creation order, `isAtmVan`, `freeVans` excludes roster and held vans, `unidentifiedVehicles`, `today` / `past` |
| `apps/api/src/modules/operations/sectors/sector-order.spec.ts` | §6.2 |

### 12.3 API integration — CIT: `apps/api/tests/integration/operations-crew-branches.spec.ts` (new, 24 cases)

**Fixture.** Two branches A and B. In each: a cash operation item, a cash van with a Fleet roster row,
a cash van off the roster, an ATM van, a van with no operation; crew-department employees; one employee
in an «الصراف الآلي» department in A, and one in B's copy of it while only A's is configured on ATM
(R-5). Personas through `rbacService.ensureAssignment(userId, roleId, scope)` (the
`operations-crew-plan.spec.ts:165` precedent): an organization-wide planner; a branch-A planner; a
planner reaching A and B by delegated department copies; a department-scoped planner placed in A (no
reach list); a branch-A viewer without plan; an own-scoped viewer in A.

**A. Reach and validation**
1. `GET /context`: organization-wide → A and B, `canPlan` true; with `x-active-branch: A` → A only;
   branch-A planner → A, `defaultBranchId` A; the A+B delegate → both, `canPlan` true on both; viewer →
   A, `canPlan` false; own viewer in A → A, `canPlan` false.
2. `GET ?branchId=B` as branch-A planner → 400 `OUT_OF_REACH` (`query.branchId`); the same for
   `/directory`; a malformed id → 400.
3. `POST` with no `branchId`: branch-A planner → filed under A, 200; organization-wide planner → 400
   `OPERATIONS_CREW_BRANCH_REQUIRED`, its message in the caller's locale. Branch-A planner with B → 400
   `OUT_OF_REACH` (`body.branchId`). Viewer with A → 403. Department-scoped planner with A → 200; with B
   → 400.
4. The A+B delegate: `POST` with A → 200 and with B → 200 (R-2).
5. Unbranched `GET` and `GET /directory` as the branch-A planner → today's company-wide answer,
   deep-equal to the same request before the change (snapshot with the existing helpers).

**B. Board content**
6. `?branchId=A`: rows hold only A's cash roster van (the ATM van and the no-operation van absent);
   the free-car list only A's cash cars, in groups `cashTransfer` / `roster`; `cash.vehicles` = A's
   cash count; B's vans never appear.
7. A setting naming only the fixture's cash operation → the same answer; an empty setting → the same
   vans by Fleet's rule.
8. A branch with only ATM vans → `cash.vehicles: 0`, no roster rows, no free cars.
9. After the back-fill: a row on A's van → listed on A, absent from B; a van-less row whose first
   captain is in B → on B only; a van-less row with nobody (`branchId: null`) → listed (in
   `unattributedRowIds`) for the organization-wide planner on A and on B, absent for the branch-A planner.
10. A non-blank saved row on A's ATM van → listed, `notCash: true`; the same row emptied → not listed.
11. `looseNumbers` on A equals the numbers secured distribution shows for those rows, with B's van-less
    rows added earlier.

**C. Save rules**
12. A places A's cash van and A's people → 200; the rows carry `branchId: A` in the collection; the
    audit holds `branchId`.
13. A newly places B's van → 422 `OPERATIONS_CREW_VEHICLE_OTHER_BRANCH` with `ROW_INDEX`; A's ATM van →
    422 `…_NOT_CASH`; the no-operation van → `…_NOT_CASH`; an already-saved non-cash row edited
    (direction) → 200, still `notCash`.
14. A van held by a B row (seeded) named by A → 409 `…_VEHICLE_TAKEN`, also when that B row is blank,
    and the B row is untouched. A names a B row's id → 404. A removes a B row → 404, the row still live.
15. A newly places a B employee → 422 `…_MEMBER_NOT_OFFERED` / `OTHER_BRANCH`. A places A's ATM employee
    → `ATM_CREW`. B places B's ATM-department employee (B's copy, not configured on ATM) → `ATM_CREW`
    (R-5). Both already on the row and the row saved with another change → 200.
16. Q11: a person on a B row placed by A → 409 (unchanged rule). Absent, on-leave and wrong-slot
    refusals answer as before on a branched save.
17. An unattributed row edited by the organization-wide planner on A → `branchId` A, audit
    `branchId: null → A`. A row saved with no change → not written (`updatedAt` unchanged).
18. The pool `?branchId=A` → A's crew-department people only; the ATM employee absent; a person holding
    a B row today absent; a B person seated on an A row in `seated`, not in `members`.

**D. Downstream unchanged** (after the saves above)
19. Secured distribution `GET` lists A's and B's «محصنة» rows, and places on both.
20. The day board's van cards for legs on A and B rows show both crews.
21. The captain's app route for a captain on a B row answers as before.
22. Leg assignment (`findVanById`) on an A row and a B row → both accepted, and the unbranched board
    (the dialogs' read) lists A's and B's crews; `dispatchCrewOptions` numbering equals the board's
    `looseNumbers`.

**E. The back-fill** (`migrateCrewRowBranches`, rows inserted without the field)
23. A van row → the van's Fleet branch (an inactive and a deleted van too); a van with Fleet
    `branchId: null` → the first member's HR branch; a van-less row → captain 1, then captain 2, then
    specialist 1; nobody → `null`; a soft-deleted row is filled too.
24. A second run writes nothing; `updatedAt` unchanged; a row a save stamped between the read and the
    write keeps the save's branch.

### 12.4 API integration — ATM and Sectors: `atm-crew-board.spec.ts`, `atm-crew-roles.spec.ts`, `operations-sectors.spec.ts` (new, 23 cases)

**Fixtures:** branches A, B; a link L→A; Fleet operation items «ATM» and «نقل أموال»; vans
`ATM-T01..T04` (A), `ATM-T05` (B), `CIT-T01` (A, cash), one inactive, one in the workshop; HR
departments «الصراف الآلي» in A and B (copies of one department); invented employees; a Fleet duty row
for two A vans on day D.

**AuthZ per branch (R-1, R-2)**
1. Unauthenticated → 401 on GET, POST, roles and context; no key → 403; `atmCrew.view` only → GET 200,
   POST 403, PUT role 403.
2. Branch-scoped A user: `GET /context` → A only; GET `?branchId=B` → 400 `OUT_OF_REACH`; POST body
   `branchId: B` → 400 `OUT_OF_REACH` (`body.branchId`); never sees B's vans or people.
3. Organization user, several branches: `GET /context` → both, `defaultBranchId: null`; with the
   top-bar header → that branch only; GET with no `branchId` and no header → 422
   `ATM_WORK_BRANCH_REQUIRED` `CHOOSE_BRANCH`; with `?branchId=A` → A.
4. A user placed in L: the context offers A (not L); they read and write A; L's employees are A's
   people.
5. View at organization, plan at branch B only → context A `canPlan: false`; GET A `canPlan: false`;
   POST A → 403.
6. A department-scoped planner placed in A → POST A 200; a delegate with department copies in A and B
   → POST A 200 and POST B 200; an own-scoped viewer → context `branches: []`.

**Board contents (A4, D8)**
7. Only ATM vans of A on the rows and in `freeVans` (never `CIT-T01`, never B's); the inactive van
   absent; the workshop van `inWorkshop`.
8. People only of A's ATM departments; a configured `atm.crewDepartmentIds` replaces the name rule;
   configuring only B's copy still offers A's people (widened, R-5); `peopleSource` per case.
9. Roles and `roleRecorded` read; an absent person `availability: 'absent'`.
10. A past day `past: true, canPlan: false`; the default date = Cairo tomorrow.

**D6 rules (POST)**
11. Morning + evening rows on one van ✓; a second main row on a van → 400 `VAN_SHIFT_TAKEN`; both +
    evening → 400; the same person morning + evening ✓; morning + both → 400 `PERSON_SHIFT_TAKEN`; two
    slots one row → 400 `SAME_PERSON_IN_ROW`; evening with `rowColour` → 400.
12. Another branch's row holds the van for the same slot / the person for the same shift → 409
    `ATM_CREW_VEHICLE_TAKEN` / `ATM_CREW_PERSON_TAKEN`; nothing written.
13. Whole day: an unnamed saved row is deleted; a blank van-less row is skipped; an unknown `id` → 400
    `UNKNOWN_ROW`; `changedCount` right; audit rows per create/update/delete; the day head moves by 1.
14. Stale: two saves from version N — the second → 409 `ATM_CREW_PLAN_STALE`, nothing written; the
    first save of a day from 0 twice → the second 409.

**D7 / D10 / refusals**
15. Leader newly in a specialist slot → 422 `ATM_CREW_PERSON_REFUSED` `WRONG_SLOT`; specialist in the
    leader slot ✓; unrecorded person in a specialist slot ✓; a leader kept in a specialist slot from
    before a role change ✓ (not newly placed).
16. `NOT_CREW` (B's person, a non-ATM employee), `EXITED`, `ABSENT`, `ON_LEAVE` (newly placed only).
17. Vans: `NOT_ATM` (`CIT-T01`), `OTHER_BRANCH` (`ATM-T05`), `NOT_ACTIVE`, `IN_WORKSHOP` off-roster only;
    a saved van no longer ATM stays on its row on a save that does not move it.
18. Archived sector / type newly chosen → 422; kept → ✓. Direction: an area name respelled; 81 typed
    characters → 400 `TOO_BIG`; blank symbols → 400 `TOO_SMALL`.
19. Past day → 422 `ATM_CREW_DAY_IN_PAST`.

**Roles and the card**
20. GET lists A's crew with roles; PUT leader/specialist upserts, audits, returns the person; PUT for a
    B person with `branchId: A` → 422 `NOT_CREW`; PUT with `branchId: B` from an A user → 400
    `OUT_OF_REACH`; view-only → 403; a role change leaves saved rows untouched.
21. Crew-departments card: `GET/PUT /atm/leaders/crew-departments` needs `atmSettings.manage` at
    organization (403 otherwise); a ticked copy marks every copy `selected`; a retired department 400 at
    its index; `[]` returns to the name rule; the leaders card's `/departments` pair answers as before.

**Sectors** (`operations-sectors.spec.ts`)
22. Create, patch, order, archive under `operationsCatalog.manage`; duplicate name 409; audit
    `operations.sector`.
23. GET without the key → 403 (also for an `operationsCrew.view` holder); no DELETE route (404).

### 12.5 Web — CIT (S3)

- New `operations/lib/crew-branch.spec.ts` (`pickBoardBranch`: offered param; stale param → default;
  none → null).
- `operations/lib/crew-plan.spec.ts`, cases added: `planRefusal` for the three new codes;
  `looseRowNumber` with numbers; `standingForDay` with `notInPool: 'leave'`.
- `operations/components/crew-board-head.spec.tsx`, cases added: the selector is first in `BAR`, before
  `<DayBox`; the notices render only when their fields call for them; the bar's widths at 1280 px with one
  more control.

### 12.6 Web — catalog (S1)

New `pages/catalogs-sectors.spec.tsx` (cloned from `catalogs-shift-types.spec.tsx`): whole list, drag
order, archive/restore, no colour column, no search box.

### 12.7 Web — ATM (S6, S7; node environment, the module's style)

- `atm/lib/atm-crew-plan.spec.ts`: every function of §10.7 — keys and drawn order (an off-roster van with
  only an evening row draws a blank main row above it); DA-4 (seat → move; pool → place; a morning
  person also on evening ✓; a morning person onto another morning row moves them); full slot refused;
  `setShift` refusals; DA-8 bin cases; DA-9; `atmVanChoices` per shift; `giveAtmVan` three cases;
  `toAtmPlan` content rule and `keys`; `rebaseAtmDraft` (untouched → next; touched kept; another desk's
  evening row added); `atmPlanRefusal` for every detail code; `atmCrewMember` role colours;
  `atmLooseNumber`.
- `atm/lib/atm-crew-drag.spec.ts`: the B2 table through `atmResolveDrop`; away; DA-6 row routing.
- `atm/lib/atm-crew-picker.spec.ts`: sections; the leader list offers leaders then specialists; the
  specialist list never a leader.
- `atm/lib/atm-crew-export.spec.ts`: the ten columns; no notes; «الوردية» values; «—».
- `atm/pages/atm-crew-board-page.spec.tsx` (source + render where the suite renders): imports the shared
  pieces of §10.3 and defines none of them; passes `flagFilters={false}`, `capacity={1}`, `offer=`,
  `model={ATM_SWAP_MODEL}`, `CrewPlanScopeProvider value="atm"`; «الفرع» first in the bar; no `notes`
  anywhere; D11's column order; «+» after the bin; `data-row-shift`; the four notices of §10.8 item 4;
  none of the acts of §1.4.
- `atm/pages/atm-crew-roles-page.spec.tsx`: the branch selector, the toggle, the unset badge, view-only
  disabled, search.
- `atm/components/settings/leader-departments-card.spec.tsx`: the `crew` variant's hooks and words.
- `atm/atm-crew-navigation.spec.ts` (the `settlements-navigation.spec.ts` join): both routes behind
  `atmCrew.view` alone, header lines, `ATM_SHORTCUTS` cards, navigation rows asking the same key.
- `atm/atm-i18n.spec.ts`, cases added: every key of App. A.2–A.4 in both locales; every `ATM_CREW_*`
  error code has `atm.crew.error.<code>`; every detail code its `atm.crew.refusal.*`; every
  `ATM_WORD_KEYS` target exists.

### 12.8 Web — shared pieces (S5): one case per opt-in prop

P1 `flagFilters={false}` renders no `data-pool-flag` and the search narrows alone; P2 `capacity={1}`
offers no «+» beside a seated chip; P3 an injected `offer` is the list drawn; P4 `scopedKey('atm', …)`
maps the four keys, `showsDayFacts('atm')`, `crewReadKey`; P5 no `CardHeld` on atm; P6 `CIT_SWAP_MODEL`
gives today's results on the existing fixtures, a capacity-1 model refuses a second person, a `sectorId`
field crosses.

### 12.9 Gates (the pull request, and each slice's commit)

`npm run lint` (the ATM boundary block), `typecheck`, `test` (all workspaces), `check:page-registry`,
`check:formal-arabic`, the integration suite with mongod.

---

## 13. Rollout, CHANGELOG and documentation

### 13.1 Data checks before deploy (read-only; no data was read for this document)

1. **The cash classification (K-1) — a deploy gate.** List every live item of the Fleet `operation`
   catalog (`/fleet/catalogs`, «التشغيل», archived items included) with the kind Fleet's rule gives it
   (`operationKind`, `dashboard-kinds.ts:22-34`: cash when the Arabic name contains «نقل» or the English
   contains "cash"; else ATM when either contains "ATM"; else none). **Gate:** if any item that is not a
   cash-transfer operation reads as cash (a name containing «نقل», such as «نقل موظفين»), set
   `operations.cashTransferOperationIds` (system «الإعدادات», Operations) to the true cash items before
   deploy. An item that reads as ATM but is not one has no override (G-10): it is renamed in Fleet or
   brought to the owner. The Fleet dashboard's cash / ATM / other counts preview both boards
   (`fleet/dashboard/now.service.ts:756-775`).
2. **Unclassified cars (G-1).** How many active cars have `operationId = null`, or Fleet `branchId =
   null`? They appear on no board.
3. **Departments (R-12, F-4, G-19, K-10).** Which departments are ticked on `/operations/crew-departments`
   and on `/atm/settings` («موظفو الصراف الآلي»)? Do they overlap? Is every branch's ATM department a
   copy of one company department (ADR-031), so that widening reaches it? Does the cash department hold
   drivers or other sections?
4. **Grant scopes (G-7).** Which scopes production grants for `operationsCrew.view` / `.plan`
   (department, section and own holders move from "the whole company" to "home branch", X-3, K-3).
5. **Fleet's roster for ATM vans.** Does «تعيين السيارات» save rows for ATM vans? Those vans open as ATM
   rows (D8); without them the ATM board starts with its free-car list only.
6. **Day size (K-9).** Over the last 90 days: the largest number of live CIT crew rows on one day, of
   van-less rows on one day, and of active cars.

### 13.2 Deploy, in order

1. **One pull request.** S0–S7 are commits of one pull request, merged once: a merge to `develop`
   deploys staging (`docs/09-guides/development-workflow.md:58`), and the release pull request takes it
   to production. A CIT tab opened before the deploy keeps saving (§7.2).
2. **Boot:** `migrateCrewRowBranches` fills `branchId` on the existing CIT rows (§7.4) and logs how many
   it filed and how many it left unattributed.
3. **Indexes:** `node apps/api/dist/sync-indexes.cli.js` (report), then `--apply` (or
   `INDEX_SYNC_MODE=apply`, `sync-indexes.cli.ts:1-8`): `operations_sectors.ux_name`,
   `ux_date_vehicle_slot`, `ix_branch_date`, `ix_date`, `ux_branch_date`, `ux_employee`. The boot steps
   build them too (§11.4). New collections: no duplicates possible.
4. **Grants:** super-admin gets `atmCrew.view` / `atmCrew.plan` at boot (`atm.seed.ts:30-41`). An
   administrator grants them to the ATM desks' roles — `view` to whoever reads the board, `plan` to
   whoever plans it and sets roles — at branch scope for a branch desk, organization for HQ; never `own`
   (it reads nothing, R-2). `operationsCatalog.manage` (existing) maintains «القطاعات». CIT grants are
   unchanged; their scopes now matter (§13.1 item 4).
5. **Settings:** on `/atm/settings`, card «موظفو الصراف الآلي — طاقم لوحة التشغيلة»: tick the ATM crew
   department (in any branch: it counts in every branch that has it), or leave the name rule if the
   department is named «الصراف الآلي». The card shows how many people the board will offer.
6. **Data prerequisites:** Fleet: every ATM van's «التشغيل» names an item read as ATM, its branch is
   right, and it is `active`; every cash van's item is read as cash (or the setting names it).
   «القطاعات»: entered on «البيانات المرجعية» (no seed). Roles: set on «القادة والأخصائيون»; until then
   everybody is a specialist (D7) and the leaders' pool is empty — the screen's «لم يُحدَّد» count shows
   how many are left.
7. **Checks on staging:** the ATM board at the four text sizes, bold, both themes, three widths
   (§10.15); the CIT bar at 1280 px with the selector (K-6); the branched CIT board's response time
   against the unbranched one (K-9).
8. **Rollback:** revert the merge and redeploy. The old code ignores what the new code wrote:
   `branchId` on CIT rows is not in its schema, and the three ATM collections, `operations_sectors` and
   the `atm.crewDepartmentIds` value have no reader. The old permission sync deletes the `atmCrew.*`
   keys (`platform/rbac/rbac.service.ts:627`), so the two ATM navigation rows the new seed added reach
   nobody; a lasting rollback retires them (`retireApplications`, `apps/api/src/seed-navigation.ts:1733`).

### 13.3 CHANGELOG and documents

`CHANGELOG.md` `[Unreleased]` (`CHANGELOG.md:10-12`), one entry per slice:

> **Changed** — `crewActsInBranch` (shared): the crew boards' plan rule — the whole branch, a delegated
> department copy in it, or a finer grant at home; `branchChoices` (shared): what a one-branch page
> offers. Fleet's `vehicle-kinds.ts`: the one active-vehicle walker and facts reader. The ATM-department
> rule, the attendance decision and the uncoded-car helpers move to `@ecms/contracts`. (S0)
>
> **Added** — «القطاعات», a new list on «البيانات المرجعية» beside «المناطق» (`/operations/sectors`,
> `operations_sectors`), read by the ATM crew board. Run `db:sync-indexes`. (S1)
>
> **Changed** — «لوحة التشغيلة» shows one branch at a time, chosen in «الفرع»; a branch desk sees only
> its branches. Every crew row is filed under a branch (back-filled at boot from its van, else its first
> crew member). The two dialogs that read the board, and every screen after it, still read the whole
> day. (S2–S3)
>
> **Fixed** — «لوحة التشغيلة» offered every car and every crew department's staff: it now offers only
> cash vans (Fleet's «التشغيل»: the setting when set, else Fleet's own classification) and only the
> branch's cash staff, never ATM crew; a row already saved on another car stays, marked. (S2–S3)
>
> **Added** — «لوحة تشغيلة الصراف الآلي» (`/atm/crew-board`): one branch and one day; only ATM vans and
> only ATM staff; «القطاع» before «الاتجاه»; no notes; each van opens as its morning row and «+» adds its
> evening row under it, or a row works «صباحي ومسائي»; one person per slot — a specialist may lead, a
> leader may not take a specialist's slot; the pools keep their search only. «القادة والأخصائيون»
> (`/atm/crew-roles`). New keys `atmCrew.view` / `atmCrew.plan` (super-admin only); collections
> `atm_crew_assignments`, `atm_crew_days`, `atm_crew_roles`; run `db:sync-indexes`. (S4–S7)

Documents (in the slice that makes the change true):
- `docs/12-planning/atm-operations-port.md`: a section «6h. The crew board, its roles, and the crew
  departments (2026-12-01)» after §6g (`:865-897`), in the §6e style (`:789-829`): the owner's words,
  where people and vans come from, who reads and writes what, the board's rules, the roles screen, the
  card, and what was not carried (§1.4). (S7)
- `docs/12-planning/fleet-module-design.md` §9.4: one line naming `vehicles/vehicle-kinds.ts`. (S0)
- `docs/12-planning/cross-module-dependency-audit.md` §1.1: the rows of §2.3 (S0 for Operations →
  Fleet's new file; S4 for ATM → Fleet and ATM → Operations).

---

## 14. Risks, gaps and owner questions

### 14.1 Risks

| # | Risk | Mitigation |
|---|---|---|
| K-1 | **The production classification is unknown, and Fleet's rule is a substring test.** If the setting is empty and no «التشغيل» item contains «نقل» / cash, every CIT board shows no van; if none contains «ATM», every ATM board does. An item such as «نقل موظفين» reads as cash and its vans reach the CIT board. | The zero-van notices (DC-14, §10.8); the deploy gate of §13.1 item 1; the over-inclusion cases of §5.1; the Fleet dashboard's counts use the same rule and preview the result. |
| K-2 | Vans with `operationId: null`, or Fleet `branchId: null`, leave both boards' free-car lists. | Intended by C1, A4 and D1. Count them before deploy (G-1). |
| K-3 | CIT grants at `department`, `section` or `own` change from "the whole company" to the home branch — and, for a delegate, the branches their department copies sit in (`crewActsInBranch`). | Check production scopes before deploy (§13.1 item 4, G-7). |
| K-4 | A large spec update: 35 POST sites across 4 API specs need a branch and cash fixtures, plus the web head spec's render helper (App. C). | Shared helpers in each spec; the unbranched reads keep their assertions. |
| K-5 | Legacy cross-branch crews at deploy: today's and tomorrow's rows staffed across branches. | `seated` names them; moving them is refused with `OTHER_BRANCH`; Q11 answers 409 for a cross-branch race. |
| K-6 | The CIT bar grows by one control; it fits one line from 1280 px today (`crew-board-head.spec.tsx:199-212`). | The selector is `sm:w-36`; with one branch it is a disabled label; the head spec rechecks the widths. |
| K-7 | The ATM board under `AtmDisplayScope` at 125–140 % text (§10.15). | The staging check (§13.2 item 7, G-15). |
| K-8 | The ATM leaders' pool is empty until roles are set (no row = specialist, D7). | The roles screen's «لم يُحدَّد» count; the release note says so (§14.5). |
| K-9 | **Performance.** Sizes: CIT live van rows per day ≤ active cars (`ux_day_vehicle`: one live row per van and day), plus van-less rows, which no index bounds (the 500-row cap is per save); "a fleet is a few hundred cars" (`operations/fleet-boundary.ts:33`), walked a page of `MAX_PAGE_SIZE` at a time. ATM: at most two rows per ATM van per day (`ux_date_vehicle_slot`) plus van-less rows. A branched CIT read adds one cash-ids read and one ATM-department read, each once per request; the back-fill removes attribution reads. An organization-wide desk refetches board and pool on any branch's save, as today. | Memoize the cash ids and the department sets per request (§5.2, §5.4, §5.5); the day-size count (§13.1 item 6); target: the branched board within the unbranched board's time plus those two reads, measured on staging (§13.2 item 7). |
| K-10 | **ATM crew configured, nobody in a branch:** a branch with no copy of the ticked department gets an empty ATM board and roles screen. | Widening covers every copy (R-5); the notice `atm.crew.roster.emptyBranch` links `/atm/settings` (§10.8); §13.1 item 3. |
| K-11 | **History is attributed at back-fill time:** a past CIT row is filed under its van's Fleet branch (else its first member's HR branch) as of the deploy, not as of its day, so a van moved between branches files its old rows under its new branch. | Past days are read-only records and nothing downstream reads `branchId`; the back-fill logs its counts (§13.2 item 2). Accepted. |
| K-12 | **Security — the unbranched reads.** Any `operationsCrew.view` holder, branch-scoped included, reads every branch's crews by leaving out `branchId`: the board, and the pool with each member's phone and branch (`crew-requirements.service.ts:311-312`; `crew.routes.ts:30-53`). Today's exposure, kept because D2 leaves the two dialogs and four screens that read them unchanged. | Named in the governing rule; owner question 1 (G-4). |

### 14.2 Gaps

| # | Gap | What this design does until answered | Who decides |
|---|---|---|---|
| G-1 | How many active cars have no «التشغيل», or no Fleet branch? They are on no board. | Left out; the zero-van notices cover a branch with none. | Data check, then owner |
| G-2 | A CIT row with no van and nobody on it has no branch the back-fill can find. | Shown only to organization-wide holders, tagged «بلا فرع»; a save files it (DC-6). | Owner |
| G-3 | «بدون سيارة (n)» on CIT numbers the whole day, so branch A's first such row may read «(3)». | Day-wide, so the board, secured distribution and the day board agree (DC-11). | Owner |
| G-4 | The unbranched reads: the two downstream dialogs (shipment form, «تعيين طاقم التسليم») read every branch's crews through `GET /operations/crew-board`, and `GET /operations/crew-board/directory` answers every branch's people with phone and branch to its four screens (K-12). | Unchanged (D2, X-2). Narrowing them is a separate decision. | Owner |
| G-5 | Branch-scoped CIT desks get no live update: the audit chokepoint forwards no branch (`audit.service.ts:180-186`). | Unchanged; they refetch. A platform change forwarding `branchId` would fix every module at once; F-5 is the CIT-only fix. | Platform follow-up |
| G-6 | Neither board's Excel file name names the branch: two branches' exports of one day share a name (R-11). | Unchanged (not asked). | Owner |
| G-7 | Which scopes production grants for `operationsCrew.view` / `.plan`. | The X-3 rule. | Data check |
| G-8 | A van whose Fleet branch changes after a CIT row was saved stays on its old branch's board that day; the new branch sees it as taken. | Unchanged per row (DC-7). | Owner |
| G-9 | A person held on another branch's CIT row is left out of this branch's pool. For people away, the owner asked for "listed last, faded" («يظهر تحت الكل … باللون الباهت», `crew-requirements.service.ts:81-82`). | Left out (DC-10). Listing them faded with «في فرع آخر» is a follow-up. | Owner |
| G-10 | Fleet's name rule tests «نقل» before «ATM» (`dashboard-kinds.ts:30-31`): an item named «نقل ATM» counts as cash. No ATM setting overrides it (D8 asked for none). | The name rule; §13.1 item 1 lists the items. | Owner |
| G-11 | Does the sector narrow the direction list (sector → areas)? Not asked. | No link. | Owner |
| G-12 | «النوع» on ATM uses Operations' «أنواع التشغيل», whose list includes CIT-only types («محصنة», «مسائي») — the latter now overlaps the evening row. | The whole list, as D5 says. | Owner |
| G-13 | «الطاقم الثابت» for ATM (D11: not in v1). | Not built. | Owner (told, §14.5) |
| G-14 | Does anything downstream read the ATM plan (Control's free-text route leader, `atm-settlements.ts:1453-1464`; the maintenance leader pickers)? | Nothing reads it. | Owner |
| G-15 | A text size or width at which the ATM board's layout breaks (§10.15). | Found by the staging check. | Manual check |
| G-16 | The `operationsCatalog.manage` label still says «إدارة البنوك والفروع والعملات» (`operations.module.ts:59-62`). | Unchanged. | Housekeeping |
| G-17 | Should «القطاع» be required on a crewed row, or a sector filter be added to the bar? Not asked. | Optional; no filter. | Owner |
| G-18 | The same person on a CIT row and an ATM row of the same day: neither board checks the other (R-12). | New seats are disjoint by construction; a CIT seat held from before (before this work, or before HR moved the person into an ATM department) can double-book. Not built. | Owner |
| G-19 | The widened set (R-5) takes every copy of whatever department is ticked for ATM out of every CIT board. If a department that is not ATM's (a shared «فنيون», say) is ticked on the ATM card, its staff leave every CIT board. | The rule as stated (D4: "excluding anyone in the ATM crew departments"). The card lists each department with its branch, and §13.1 item 3 checks the overlap. | Data check, then owner |
| G-20 | ATM's cross-branch person check (DA-18) is a read inside the save's transaction; two branches' concurrent saves each pass it. | Best-effort: new seats are of the board's branch and HR places a person in one branch, so a clash needs a branch link or a seat kept from before. A per-date claims collection unique on (date, employee, shift) would guard it; not built. | Owner |

### 14.3 Questions for the owner (one batch)

1. **G-4** — Should «تعيين طاقم التسليم» and the shipment form offer only the branch's crews, and the
   crew pool only the branch's people, or keep the whole day as today?
2. **G-3** — On the CIT board, should «بدون سيارة (n)» keep the day-wide number (as secured distribution
   and the day board print it), or restart at 1 in each branch?
3. **G-2** — An old CIT row with no van and nobody on it: is it right that only HQ sees it, until a
   save files it under a branch?
4. **G-9** — A person already on another branch's CIT row: hide them from this branch's pool (as now),
   or show them faded with «في فرع آخر»?
5. **G-8** — A van moved to another branch in Fleet after its CIT row was saved: keep it on the old
   branch for that day (as now)?
6. **G-6** — Should the Excel file of each board carry the branch's name?
7. **G-10** — Is any Fleet «التشغيل» item named with both «نقل» and «ATM»? If so, which board should
   its vans go to?
8. **G-12** — Should the ATM board's «النوع» list leave out the CIT-only types («محصنة», «مسائي»)?
9. **G-11 / G-17** — Should a sector narrow the directions offered, be required on a crewed row, or be
   a filter on the bar?
10. **G-14** — Should ATM Control's crew lines or the maintenance leader pickers read the ATM crew
    board's leaders?
11. **G-18 / G-20** — Must the system stop the same person being on a CIT row and an ATM row on the same
    day, or on two branches' ATM boards in the same shift?
12. **F-5** — Should CIT branch desks get live updates as the ATM desks will?

Data checks before the owner sees counts: G-1, G-7, G-19 (§13.1).

### 14.4 Follow-ups (recorded, not in this work)

- **F-1.** Split «الطاقم الثابت» and «كشف الأطقم» per branch (D2).
- **F-2.** Apply D3's cash rule to the standing crew's «إضافة سيارة» list (`standing-crew.service.ts:207-216`).
- **F-3.** Narrow the CIT attendance page per branch.
- **F-4.** Warn on «إدارات العمليات» when a ticked department is also an ATM crew department.
- **F-5.** A CIT branch signal (`operations.crewBoard`, the `atm.crewBoard` pattern) so branch desks
  get live updates (R-7).

### 14.5 To say to the owner with the release

Not carried in v1 on the ATM board: the list of §1.4 (colours stay editable on «البيانات المرجعية» →
«أنواع التشغيل»). The Excel has a «الوردية» column. The leaders' pool starts empty until roles are set on
«القادة والأخصائيون». On the CIT board, a desk planning more than one branch now picks the branch in
«الفرع»; rows saved before on a non-cash van stay, marked, until cleared.

---

## 15. Implementation slices, in order

This document is reviewed first (`.claude/skills/design-review`; Review log). The work ships as **one
pull request**: the slices are its commits, in this order, so the history bisects. Each commit adds its
own CHANGELOG entry, passes the gates of §12.9, and leaves every existing spec green except those it
lists in Appendix C. Nothing deploys between commits (§13.2 item 1).

### S0 — Shared prerequisites (no behaviour change)

- **Does:** adds `crewActsInBranch` and `branchChoices`; adds Fleet's `vehicle-kinds.ts` and makes
  Operations' two vehicle reads wrappers over it; moves the ATM-department rule, the attendance decision
  and the uncoded-car helpers to contracts, re-exported where they were; declares `atm.crewDepartmentIds`.
- **Files:** `apps/api/src/shared/base/branch-scope.ts` + `crew-acts-in-branch.spec.ts` +
  `branch-choices.spec.ts`; `apps/api/src/modules/atm/shared/branch-scope.ts` (the header's one-line
  note); `apps/api/src/modules/fleet/vehicles/vehicle-kinds.ts` + spec;
  `apps/api/src/modules/operations/fleet-boundary.ts` (re-exports, wrappers);
  `packages/contracts/src/modules/atm-departments.ts` + spec + `src/index.ts` export;
  `apps/api/src/modules/atm/leaders/leader-list.ts` (re-export) and `leaders.service.ts` (`source()` over
  `atmDepartmentSource`); `packages/contracts/src/modules/operations.ts` (`attendanceBucket`,
  `crewAvailabilityFrom`) and `operations/crew/crew-requirements.service.ts` (re-export);
  `packages/contracts/src/modules/operations-vehicle-codes.ts` (`uncodedOf`, `isUnidentified`) and
  `operations/crew/uncoded-vehicles.ts` (re-export); `packages/contracts/src/modules/atm.ts`
  (`AtmSettingKeys.CrewDepartmentIds`); `apps/api/src/modules/atm/atm.settings.ts`;
  `apps/web/src/platform/localization/i18n.ts` (the two `systemAdmin.settings.*.atm.crewDepartmentIds`
  keys); `docs/12-planning/fleet-module-design.md` §9.4; `cross-module-dependency-audit.md` §1.1;
  `CHANGELOG.md`.
- **Tested by:** the new unit specs; the leader-list, attendance-bucket, standing-crew and crew-board
  specs unchanged and green.

### S1 — «القطاعات» (D5)

- **Files:** `packages/contracts/src/modules/operations.ts` (§6.1) + spec;
  `apps/api/src/modules/operations/sectors/*` (§6.2); `operations.mappers.ts`; `operations.module.ts`
  (prefix, collection, comment, `0.16.0`) + `operations.module.spec.ts`; `operations.seed.ts`
  (`createIndexes` line); `platform/realtime/realtime-registry.ts` + spec;
  `apps/api/tests/integration/operations-sectors.spec.ts` (new); web `pages/CatalogsPage.tsx`,
  `components/CatalogDialogs.tsx`, `components/CatalogKindCards.tsx`, `lib/catalog-filters.ts`,
  `api/operations-api.ts`, `api/operations-queries.ts`, `platform/realtime/invalidation-registry.ts`,
  `i18n.ts` (App. A.4, catalog part); the web specs of §12.6 and App. C; `CHANGELOG.md`.
- **Tested by:** `operations-sectors.spec.ts`, `sector-order.spec.ts`, the catalog web specs.

### S2 — The CIT board per branch, cash only: contracts and API (D1–D4)

- **Files:** `packages/contracts/src/modules/operations.ts` (§7.13) + `operations-crew-plan.spec.ts:35-36`;
  `packages/contracts/src/errors/index.ts`; `crew/crew-branch.ts` (new) + spec; `crew/cash-vans.ts`
  (new) + spec; `crew/crew-departments.ts` (`resolveAtmCrewDepartmentIds`) + spec;
  `crew/crew-assignment.model.ts`; `operations/operations.migration.ts` (`migrateCrewRowBranches`);
  `crew/crew.service.ts`; `crew/crew-requirements.service.ts`; `crew/crew.controller.ts`;
  `crew/crew.routes.ts`; `tests/integration/operations-crew-branches.spec.ts` (new) and the specs of
  App. C; `CHANGELOG.md` (Changed + Fixed).
- **Tested by:** §12.3 A–E, the updated integration specs, the unit specs.

### S3 — The CIT board per branch: web

- **Files:** `apps/web/src/modules/operations/api/operations-api.ts`, `api/operations-queries.ts`;
  `lib/crew-branch.ts` (new) + spec; `lib/crew-plan.ts`; `components/CrewCashNotice.tsx` (new);
  `pages/CrewBoardPage.tsx`; `platform/localization/i18n.ts` (App. A.1); `shared/lib/errors.ts`; the
  specs of §12.5 and App. C.
- **Tested by:** §12.5, with App. C's untouched list green.

### S4 — The ATM board and roles: contracts and API (D6–D9, D11)

- **Files:** `packages/contracts/src/modules/atm-crew.ts` (new) + spec + `src/index.ts` export;
  `packages/contracts/src/errors/index.ts` (the ATM block); `apps/api/src/modules/atm/fleet-boundary.ts`,
  `atm/operations-boundary.ts` (new) + spec; `eslint.config.js` (the ATM block); `atm/atm-indexes.ts`
  (comment + three models); `atm/crew/*` (§8.9); `atm/crew-roles/*` (§9.1); `atm/leaders/leaders.service.ts`
  + `leaders.routes.ts` (§9.2); `atm/atm.module.ts` + `atm.module.spec.ts`;
  `platform/realtime/realtime-registry.ts` + spec; `apps/api/src/seed-navigation.ts` +
  `seed-navigation.spec.ts` + `tests/integration/auth-seed-login.spec.ts`;
  `tests/integration/atm-crew-board.spec.ts`, `atm-crew-roles.spec.ts` (new);
  `cross-module-dependency-audit.md` §1.1 (ATM → Fleet, ATM → Operations).
- **Depends on:** S0 (rules, Fleet export, department rule, setting), S1 (sector repository and DTO).
- **Tested by:** §12.4, the unit specs of §12.2.

### S5 — Opt-in props on the shared crew pieces (no behaviour change)

- **Files:** `apps/web/src/modules/operations/components/CrewPlanPools.tsx`, `CrewPlanSlot.tsx`,
  `CrewSlotPicker.tsx`, `crew-plan-scope.tsx`, `CrewPlanMemberCard.tsx`, `CrewSwapDialog.tsx`;
  `lib/crew-swap.ts`; the four `atm.crew.*` keys `ATM_WORDS` names (`i18n.ts`) and their case in
  `apps/web/src/modules/atm/atm-i18n.spec.ts`; the new prop cases (§12.8).
- **Tested by:** every CIT spec unedited and green, plus one case per prop.

### S6 — The ATM board: web

- **Files:** `apps/web/src/modules/atm/lib/atm-crew-plan.ts`, `atm-crew-drag.ts`, `atm-crew-picker.ts`,
  `atm-crew-export.ts` + specs; `atm/components/crew/*` (`SectorPicker`, `atm-crew-look.ts`);
  `atm/pages/AtmCrewBoardPage.tsx` + spec; `atm/routes.tsx` (route + header line);
  `atm/pages/AtmOverviewPage.tsx` (card); `atm/api/crew-api.ts`, `crew-queries.ts`;
  `platform/realtime/invalidation-registry.ts` (the ATM rows and the three `['atm','crewBoard']`
  additions) + spec; `operations/api/operations-queries.ts` (the sector, type and area hooks also
  invalidate `['atm','crewBoard']`); `i18n.ts` (App. A.2 board part, A.3);
  `shared/lib/remembered-filters-coverage.spec.ts` (board entry).
- **Depends on:** S4 contracts, S5 props, S3's `lib/crew-branch.ts`.

### S7 — «القادة والأخصائيون» and the crew-departments card: web

- **Files:** `apps/web/src/modules/atm/pages/AtmCrewRolesPage.tsx` + spec; `atm/routes.tsx` (route +
  header line); `atm/pages/AtmOverviewPage.tsx` (card);
  `atm/components/settings/LeaderDepartmentsCard.tsx` (variant) + spec; `atm/pages/AtmSettingsPage.tsx`;
  `apps/web/src/modules/system-admin/settings/lib/settings-catalog.ts` (`MANAGED_ELSEWHERE` row);
  `i18n.ts` (App. A.2 roles part, A.4 ATM part); `atm/atm-crew-navigation.spec.ts`;
  `shared/lib/remembered-filters-coverage.spec.ts` (roles entry); `docs/12-planning/atm-operations-port.md`
  §6h; `CHANGELOG.md` (the ATM entry, for S4–S7).
- **Depends on:** S4, S6 (the context hook and the selector wiring).

### Who owns which shared file

| File | Edited by | Others |
|---|---|---|
| `fleet/vehicles/vehicle-kinds.ts` | S0 | S2 and S4 import it unchanged |
| `shared/base/branch-scope.ts` | S0 | S2 and S4 call it |
| `packages/contracts/src/modules/atm-departments.ts` | S0 | S2 (Operations), S4 and S7 (ATM) call it |
| `operations/operations.migration.ts` | S2 | — |
| `eslint.config.js` | S4 (the ATM block) | — |
| `operations/operations.module.ts` (version) | S1 | S2 makes no manifest change |
| `CrewPlanPools`, `CrewPlanSlot`, `CrewSlotPicker`, `crew-plan-scope`, `CrewPlanMemberCard`, `crew-swap`, `CrewSwapDialog` | S5 only | S3 does not touch them |
| `CrewBoardPage.tsx`, `lib/crew-plan.ts` | S3 only | ATM never edits them |
| `invalidation-registry.ts` | S1 (`operations.sector`), S6 (ATM rows) | — |
| `seed-navigation.ts` | S4 | — |

---

## Appendix A. i18n keys (`apps/web/src/platform/localization/i18n.ts`, ar + en)

Each English string carries the whole meaning of the Arabic. The formal-Arabic guard runs on all of
them; none uses بـ/هـ/اتـ prefixes or ما…ش.

### A.1 CIT — `operations.crewPlan.*` and the error messages

| Key | ar | en |
|---|---|---|
| `branch` | الفرع | Branch |
| `branchChoose` | اختر فرعًا لعرض تشغيلته. | Choose a branch to see its crew board. |
| `branchNone` | لا يصل حسابك إلى أي فرع في لوحة التشغيلة. | Your account reaches no branch on the crew board. |
| `cash.none` | لا توجد في هذا الفرع سيارة تشغيلها «نقل الأموال». يُحدَّد تشغيل كل سيارة في حقل «التشغيل» على شاشة السيارات في «الحركة». | This branch has no vehicle whose operation is cash transfer. Each vehicle's operation is set in its "Operation" field on the Fleet vehicles screen. |
| `cash.noneLink` / `cash.noneElsewhere` | فتح السيارات / يعدّله قسم الحركة. | Open vehicles / Fleet sets it. |
| `cash.saved` | {{count}} صف محفوظ على سيارة تشغيلها ليس «نقل الأموال». يُرجى تفريغه أو حذفه. | {{count}} saved row(s) on a vehicle that is not cash transfer. Clear or delete them. |
| `cash.tag` | ليست نقل أموال | Not cash transfer |
| `unattributed` | {{count}} صف بلا فرع في هذا اليوم يظهر هنا لأن صلاحيتك على مستوى الشركة؛ يُسجَّل في هذا الفرع عند حفظه. | {{count}} row(s) with no branch this day are shown because your access is company-wide; saving files them under this branch. |
| `unattributedTag` | بلا فرع | No branch |
| `standingNotInPool` | {{count}} من الطاقم الثابت ليسوا ضمن طاقم هذا الفرع، فلم يُحمَّلوا. | {{count}} standing-crew member(s) are not in this branch's crew and were not loaded. |
| `refused.vehicle.notCash` | السيارة {{code}} ليست من سيارات نقل الأموال. | Vehicle {{code}} is not a cash-transfer vehicle. |
| `refused.vehicle.otherBranch` | السيارة {{code}} تتبع فرعًا آخر. | Vehicle {{code}} belongs to another branch. |
| `refused.otherBranch` | {{name}} يتبع فرعًا آخر، ولا يُعيَّن على تشغيلة هذا الفرع. | {{name}} belongs to another branch and cannot be assigned on this branch's crew board. |
| `refused.atmCrew` | {{name}} من طاقم الصراف الآلي، ولا يُعيَّن على تشغيلة نقل الأموال. | {{name}} is ATM crew and cannot be assigned on the cash-transfer crew board. |

`apps/web/src/shared/lib/errors.ts` (en near `:140`, ar near `:297`):

| Code | ar | en |
|---|---|---|
| `OPERATIONS_CREW_VEHICLE_NOT_CASH` | السيارة ليست من سيارات نقل الأموال. | The vehicle is not a cash-transfer vehicle. |
| `OPERATIONS_CREW_VEHICLE_OTHER_BRANCH` | السيارة تتبع فرعًا آخر. | The vehicle belongs to another branch. |
| `OPERATIONS_CREW_MEMBER_NOT_OFFERED` | أحد الأشخاص لا يُعيَّن على تشغيلة هذا الفرع. | One of the people cannot be assigned on this branch's crew board. |
| `OPERATIONS_CREW_BRANCH_REQUIRED` | حدّث الصفحة واختر الفرع، ثم احفظ مرة أخرى. | Refresh the page, choose the branch, then save again. |

### A.2 ATM — navigation, overview, settings catalog

| Key | ar | en |
|---|---|---|
| `atm.nav.crewBoard` | لوحة تشغيلة الصراف الآلي | ATM crew board |
| `atm.cards.crewBoard` | أطقم سيارات الصراف الآلي لكل يوم: القائد والأخصائيان والقطاع والاتجاه، صباحًا ومساءً. | Each day's ATM van crews: leader, specialists, sector and direction, morning and evening. |
| `atm.nav.crewRoles` | القادة والأخصائيون | Leaders and specialists |
| `atm.cards.crewRoles` | تحديد من يعمل قائدًا ومن يعمل أخصائيًا في أطقم الصراف الآلي. | Set who leads and who is a specialist on the ATM crews. |
| `systemAdmin.settings.keys.atm.crewDepartmentIds` | إدارات طاقم لوحة تشغيلة الصراف الآلي | ATM crew board departments |
| `systemAdmin.settings.descriptions.atm.crewDepartmentIds` | الإدارات التي يُعرض موظفوها قادةً وأخصائيين في لوحة تشغيلة الصراف الآلي، كلٌّ في فرعه. تُحدَّد من «إعدادات الصراف الآلي». | The departments whose staff the ATM crew board offers as leaders and specialists, each in their branch. Set on ATM settings. |

### A.3 ATM board — `atm.crew.*`

| Key | ar | en |
|---|---|---|
| `atm.crew.title` | لوحة تشغيلة الصراف الآلي | ATM crew board |
| `atm.crew.branch` / `branchChoose` / `branchNone` | الفرع / اختر فرعًا لعرض تشغيلته. / لا يصل حسابك إلى أي فرع في لوحة تشغيلة الصراف الآلي. | Branch / Choose a branch to see its crew board. / Your account reaches no branch on the ATM crew board. |
| `atm.crew.columns.vehicle` / `leader` / `specialist1` / `specialist2` / `sector` / `direction` / `time` / `type` / `actions` / `shift` | السيارة / القائد / أخصائي 1 / أخصائي 2 / القطاع / الاتجاه / التوقيت / النوع / اللون / الوردية | Vehicle / Leader / Specialist 1 / Specialist 2 / Sector / Direction / Time / Type / Colour / Shift |
| `atm.crew.shift.morning` / `evening` / `both` | صباحي / مسائي / صباحي ومسائي | Morning / Evening / Morning and evening |
| `atm.crew.shift.window.morning` / `evening` | من 06:00 إلى 16:00 / من 16:00 إلى 06:00 من اليوم التالي | From 06:00 to 16:00 / From 16:00 to 06:00 the next day |
| `atm.crew.shift.change` | تغيير الوردية | Change the shift |
| `atm.crew.shift.eveningExists` | احذف الصف المسائي أولًا لجعل الصف صباحيًا ومسائيًا | Delete the evening row first to make this row morning and evening |
| `atm.crew.shift.personClash` | {{name}} معيَّن على صف آخر في الوردية نفسها — أخرجه منه أولًا | {{name}} is on another row in the same shift — take them off it first |
| `atm.crew.row.addEvening` / `removeEvening` / `removeBoth` | إضافة صف مسائي / حذف الصف المسائي / حذف الصف وصفه المسائي | Add an evening row / Delete the evening row / Delete the row and its evening row |
| `atm.crew.sector.choose` / `none` / `archived` | اختر القطاع / بدون قطاع / {{name}} (موقوف) | Choose the sector / No sector / {{name}} (archived) |
| `atm.crew.sector.empty` | لا توجد قطاعات بعد — تُضاف من «البيانات المرجعية» ← «القطاعات» | No sectors yet — add them on Reference data → Sectors |
| `atm.crew.vehicles.title` / `subtitle` / `none` / `search` | سيارات الصراف الآلي / سيارات الفرع التي لا طاقم عليها في هذه الوردية / لا توجد سيارة صراف آلي أخرى متاحة في هذا الفرع / بحث بكود السيارة أو لوحتها | ATM vehicles / The branch's vehicles with no crew in this shift / No other ATM vehicle is free in this branch / Search by vehicle code or plate |
| `atm.crew.vehicles.notAtm` | لم تعد سيارة صراف آلي في هذا الفرع | No longer an ATM vehicle of this branch |
| `atm.crew.noVans` | لا توجد سيارات صراف آلي في هذا الفرع. يُحدَّد ذلك في «الحركة» من حقل «التشغيل» لكل سيارة. | This branch has no ATM vehicles. This is set in Fleet, in each vehicle's "Operation" field. |
| `atm.crew.people.notCrew` | ليس من طاقم الصراف الآلي في هذا الفرع | Not ATM crew in this branch |
| `atm.crew.roster.none` / `roster.link` | لا توجد إدارة لطاقم الصراف الآلي: لم تُحدَّد إدارة في «إعدادات الصراف الآلي»، ولا توجد إدارة باسم «الصراف الآلي». / إعدادات الصراف الآلي | There is no ATM crew department: none is ticked on ATM settings, and no department is named for ATM. / ATM settings |
| `atm.crew.roster.emptyBranch` | لا يوجد في هذا الفرع موظفون في إدارات طاقم الصراف الآلي المحددة في «إعدادات الصراف الآلي». | This branch has no employees in the ATM crew departments ticked on ATM settings. |
| `atm.crew.pools.emptyLeaders` / `emptySpecialists` | لا يوجد قادة — يُحدَّدون في «القادة والأخصائيون» / لا يوجد أخصائيون في طاقم الفرع | No leaders — they are set on Leaders and specialists / No specialists in the branch's crew |
| `atm.crew.viewOnly` | لا تملك صلاحية تخطيط هذه اللوحة في هذا الفرع — العرض فقط | You cannot plan this board in this branch — view only |
| `atm.crew.placedTwice` | {{morning}} صباحي · {{evening}} مسائي | {{morning}} morning · {{evening}} evening |
| `atm.crew.short` | ينقص الصف: {{what}} | The row is missing: {{what}} |
| `atm.crew.undo.kind.addEvening` / `removeEvening` / `shift` / `sector` | إضافة صف مسائي للسيارة {{row}} / حذف الصف المسائي للسيارة {{row}} / تغيير وردية الصف {{row}} / تغيير قطاع الصف {{row}} | Add an evening row for vehicle {{row}} / Delete the evening row of vehicle {{row}} / Change the shift of row {{row}} / Change the sector of row {{row}} |
| `atm.crew.saved` | تم حفظ لوحة الفرع ({{count}} تغيير) | The branch's board was saved ({{count}} changes) |
| `atm.crew.error.ATM_CREW_PLAN_STALE` | حُفظت اللوحة من مكتب آخر في أثناء عملك، فعُرضت تغييراته مع تغييراتك. راجعها ثم احفظ مرة أخرى. | Another desk saved the board while you worked; its changes are now shown with yours. Review them, then save again. |
| `atm.crew.error.ATM_CREW_DAY_IN_PAST` | هذا يوم مضى — لوحته للعرض فقط | This day has passed — its board is view only |
| `atm.crew.error.ATM_CREW_VEHICLE_TAKEN` | السيارة {{code}} معيَّنة في الوردية نفسها في فرع آخر | Vehicle {{code}} is assigned in the same shift in another branch |
| `atm.crew.error.ATM_CREW_PERSON_TAKEN` | {{name}} معيَّن في الوردية نفسها في فرع آخر | {{name}} is assigned in the same shift in another branch |
| `atm.crew.error.ATM_CREW_UNKNOWN_SECTOR` / `atm.crew.error.ATM_CREW_UNKNOWN_SHIFT_TYPE` | القطاع المختار موقوف — اختر قطاعًا آخر / النوع المختار موقوف — اختر نوعًا آخر | The chosen sector is archived — choose another / The chosen type is archived — choose another |
| `atm.crew.error.ATM_CREW_VEHICLE_REFUSED` / `atm.crew.error.ATM_CREW_PERSON_REFUSED` | تعذَّر الحفظ: راجع الصف المحدَّد / تعذَّر الحفظ: راجع الصف المحدَّد | Could not save: check the marked row / Could not save: check the marked row |
| `atm.crew.refusal.vehicle.NOT_ACTIVE` / `NOT_ATM` / `OTHER_BRANCH` / `IN_WORKSHOP` | السيارة {{code}} ليست نشطة في «الحركة» / السيارة {{code}} ليست سيارة صراف آلي في «الحركة» / السيارة {{code}} تابعة لفرع آخر / السيارة {{code}} في الصيانة في هذا اليوم | Vehicle {{code}} is not active in Fleet / Vehicle {{code}} is not an ATM vehicle in Fleet / Vehicle {{code}} belongs to another branch / Vehicle {{code}} is in the workshop on this day |
| `atm.crew.refusal.person.NOT_CREW` / `EXITED` / `ABSENT` / `ON_LEAVE` / `WRONG_SLOT` | {{name}} ليس من طاقم الصراف الآلي في هذا الفرع / {{name}} لم يعد يعمل في الشركة / {{name}} غائب في هذا اليوم / {{name}} في إجازة في هذا اليوم / {{name}} قائد، فلا يوضع في خانة الأخصائي | {{name}} is not ATM crew in this branch / {{name}} no longer works for the company / {{name}} is absent on this day / {{name}} is on leave on this day / {{name}} is a leader and cannot take a specialist's slot |
| `atm.crew.refusal.plan.VAN_SHIFT_TAKEN` / `PERSON_SHIFT_TAKEN` / `EVENING_ROW_COLOUR` | للسيارة صف آخر في الوردية نفسها / {{name}} على صفين في الوردية نفسها / الصف المسائي لا يُلوَّن | The vehicle has another row in the same shift / {{name}} is on two rows in the same shift / An evening row takes no colour |
| `atm.crew.refusal.plan.DUPLICATE_ROW_ID` | الصف نفسه مذكور مرتين — حدّث الصفحة ثم احفظ | The same row is listed twice — refresh the page, then save |
| `atm.crew.refusal.plan.SAME_PERSON_IN_ROW` | {{name}} في خانتين من الصف نفسه | {{name}} is in two slots of the same row |
| `atm.crew.refusal.plan.UNKNOWN_ROW` | الصف لم يعد في لوحة هذا الفرع — حدّث الصفحة | The row is no longer on this branch's board — refresh the page |
| `atm.crew.refusal.plan.TOO_SMALL` | يجب أن يحتوي الاتجاه على حرف أو رقم واحد على الأقل | A direction must contain at least one letter or digit |
| `atm.crew.refusal.plan.TOO_BIG` | الاتجاه المكتوب يدويًا 80 حرفًا على الأكثر | A direction typed by hand is at most 80 characters |
| `atm.crew.fileStem` | atm-crew-board | atm-crew-board |

`ATM_WORDS` (P4) — the shared pieces' keys in ATM's words: `operations.crewPlan.columns.captain` →
`atm.crew.columns.leader`; `operations.crewPlan.pools.empty.captains` → `atm.crew.pools.emptyLeaders`;
`operations.crewPlan.pools.empty.specialists` → `atm.crew.pools.emptySpecialists`;
`operations.crewPlan.viewOnly` → `atm.crew.viewOnly`. Every other shared key («في التشغيلة», «ضع هنا»,
«متاح», «قائد» / «أخصائي», the away words) reads correctly on ATM as it is.

### A.4 Roles screen, settings card, catalog

| Key | ar | en |
|---|---|---|
| `atm.crewRoles.title` | القادة والأخصائيون | Leaders and specialists |
| `atm.crewRoles.columns.code` / `name` / `jobTitle` / `role` | الكود / الاسم / الوظيفة / الدور | Code / Name / Job title / Role |
| `atm.crewRoles.role.leader` / `specialist` | قائد / أخصائي | Leader / Specialist |
| `atm.crewRoles.unset` | لم يُحدَّد بعد | Not set yet |
| `atm.crewRoles.search` | بحث بالاسم أو الكود | Search by name or code |
| `atm.crewRoles.counts` | القادة {{leaders}} · الأخصائيون {{specialists}} · لم يُحدَّد {{unset}} | Leaders {{leaders}} · Specialists {{specialists}} · Not set {{unset}} |
| `atm.crewRoles.rule` | القائد يوضع في خانة القائد فقط، والأخصائي في أي خانة | A leader takes the leader's slot only; a specialist takes any slot |
| `atm.crewRoles.saved.leader` / `saved.specialist` | تم: {{name}} قائدًا / تم: {{name}} أخصائيًا | Done: {{name}} is a leader / Done: {{name}} is a specialist |
| `atm.crewRoles.failed` | تعذَّر حفظ دور {{name}} | Could not save the role of {{name}} |
| `atm.crewRoles.empty` / `noMatch` | لا يوجد موظفون في طاقم الصراف الآلي لهذا الفرع / لا توجد نتائج لـ «{{term}}» | No employees in this branch's ATM crew / No results for "{{term}}" |
| `atm.settings.crewDepartments.title` | موظفو الصراف الآلي — طاقم لوحة التشغيلة | ATM employees — the crew board |
| `atm.settings.crewDepartments.hint` | يظهر موظفو الإدارات المحددة هنا قادةً وأخصائيين في لوحة تشغيلة الصراف الآلي وفي «القادة والأخصائيون»، كلٌّ في فرعه. | The employees of the departments ticked here are offered as leaders and specialists on the ATM crew board and on Leaders and specialists, each in their branch. |
| `atm.settings.crewDepartments.byName` | لم تُحدَّد أي إدارة، لذلك تُستخدم كل إدارة باسم الصراف الآلي في كل فرع. | No department is ticked, so every department named for ATM is used, in every branch. |
| `atm.settings.crewDepartments.noneFound` | لم تُحدَّد أي إدارة ولا توجد إدارة باسم الصراف الآلي، لذلك لا طاقم في لوحة تشغيلة الصراف الآلي. حدّد إدارة طاقم الصراف الآلي. | No department is ticked and none is named for ATM, so the ATM crew board has no crew. Tick the department of the ATM crew. |
| `atm.settings.crewDepartments.count` | عدد الموظفين في طاقم لوحة التشغيلة الآن: {{count}} | Employees on the crew board now: {{count}} |
| `atm.settings.crewDepartments.saved` | تم حفظ إدارات طاقم لوحة التشغيلة. | The departments of the crew board were saved. |
| `atm.settings.crewDepartments.widened` | الإدارة المحددة في فرع تُحسب في كل فرع توجد فيه؛ ولاستبعادها ألغِ تحديدها في كل الفروع. | A department ticked in one branch counts in every branch that has it; to leave it out, untick it in every branch. |
| `operations.catalogs.tab.sectors` | القطاعات | Sectors |
| `operations.catalogs.sector.add` / `edit` / `empty` / `name` / `nameEn` / `nameTaken` | إضافة قطاع / تعديل قطاع / لا توجد قطاعات بعد / الاسم (عربي) / الاسم (إنجليزي) / يوجد قطاع آخر بهذا الاسم. | Add a sector / Edit the sector / No sectors yet / Name (Arabic) / Name (English) / Another sector has this name. |
| `operations.catalogs.sector.dragToOrder` / `moveUp` / `moveDown` / `orderSaved` | اسحب الصف لتغيير ترتيبه / نقل لأعلى / نقل لأسفل / تم حفظ الترتيب | Drag the row to change its order / Move up / Move down / The order was saved |
| `operations.catalogs.sector.orderHint` | اسحب الصفوف بالترتيب الذي تعرض به لوحة تشغيلة الصراف الآلي القطاعات. | Drag the rows into the order in which the ATM crew board lists the sectors. |
| `operations.catalogs.sector.archive` / `restore` | إيقاف / تفعيل | Archive / Restore |
| `operations.catalogs.sector.archived` | تم إيقاف القطاع — تحتفظ به الصفوف التي تحمله، ولا يُختار لصف جديد. | The sector was archived — the rows that hold it keep it, and it is not offered for a new row. |
| `operations.catalogs.sector.restored` | تم تفعيل القطاع — يُعرض في لوحة تشغيلة الصراف الآلي من جديد. | The sector was restored — the ATM crew board offers it again. |

The crew variant of the card shares the leaders card's other keys, whose words name no list:
`atm.settings.leaders.employees`, `.matchesName`, `.stale`, `.unknown`, `.none`, `.reset`,
`.emptyWarning` (`i18n.ts:16478-16509` en, `:34163-34193` ar). English for the catalog uses "Sector /
Sectors", never "Zone", which the ATM map uses for its polygons (D-M1; R-13).

---

## Appendix B. Code bodies

### B.1 `crewActsInBranch` — `apps/api/src/shared/base/branch-scope.ts`

```ts
/**
 * The crew boards' plan rule (docs/12-planning/atm-crew-board.md R-2) — an exception to this file's
 * write rule, used by the CIT and ATM crew saves and the ATM role PUT only. A finer grant plans the
 * branches its delegated department copies sit in, and a home-only finer grant plans its home branch.
 */
export const crewActsInBranch = (ctx: AuthContext, key: string, branchId: string): boolean => {
  const scope = ctx.permissions[key];
  if (scope === undefined) return false;
  if (keyReachesBranch(ctx, key, branchId)) return true;
  const reach = reachOfKey(ctx, key);
  if (reach.departments.some((copy) => copy.branchId === branchId)) return true;
  return (
    (scope === 'department' || scope === 'section' || scope === 'own') &&
    reach.branchIds.length === 0 &&
    reach.departments.length === 0 &&
    ctx.branchId !== null &&
    branchId === ctx.branchId
  );
};
```

### B.2 `branchChoices` — `apps/api/src/shared/base/branch-scope.ts`

```ts
export const branchChoices = (ctx: AuthContext, readable: readonly string[], planKey: string):
  { branches: { id: string; canPlan: boolean }[]; defaultBranchId: string | null } => ({
  branches: readable.map((id) => ({ id, canPlan: crewActsInBranch(ctx, planKey, id) })),
  defaultBranchId:
    ctx.activeBranchId != null && readable.includes(ctx.activeBranchId) ? ctx.activeBranchId
    : ctx.branchId !== null && readable.includes(ctx.branchId) ? ctx.branchId
    : readable.length === 1 ? readable[0]! : null,
});
```

### B.3 `cashOperationIds` — `apps/api/src/modules/operations/crew/cash-vans.ts`

```ts
/** D3 — the setting when it names anything; else Fleet's own classification. */
export const cashOperationIds = async (): Promise<ReadonlySet<string>> => {
  const configured = await settingsService.resolve<string[]>(
    OperationsSettingKeys.CashTransferOperationIds, ORG_SUBJECT);
  return new Set(configured.length > 0 ? configured : await fleetOperationIdsOfKind('cash'));
};
export const isCashVan = (ids: ReadonlySet<string>, operationId: string | null): boolean =>
  operationId !== null && ids.has(operationId);
```

### B.4 `crewReadableBranches` — `apps/api/src/modules/operations/crew/crew-branch.ts`

```ts
export const crewReadableBranches = async (ctx: AuthContext): Promise<string[]> => {
  const s = scopeSelector(ctx, 'operationsCrew.view');      // organization + top bar → that branch
  if (s.scope === 'own') return ctx.branchId === null ? [] : [ctx.branchId];  // X-3
  const covered = branchScopeBranches(s);                   // branch/department/section → reach or home
  const all = (await crewActiveBranches()).map((b) => b.id);
  return covered === 'all' ? all : all.filter((id) => covered.includes(id));
};
```

### B.5 The pure ATM rules — `packages/contracts/src/modules/atm-crew.ts`

```ts
export const CrewDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDay);
export const atmCrewRoleOf = (recorded: AtmCrewRole | null | undefined): AtmCrewRole => recorded ?? 'specialist';
export const atmCrewSlotFits = (role: AtmCrewRole, slot: AtmCrewSlot): boolean =>
  slot === 'leader' || role === 'specialist';
export const atmShiftCovers = (shift: AtmCrewShift): readonly ('morning' | 'evening')[] =>
  shift === 'both' ? ['morning', 'evening'] : [shift];
export const atmShiftsClash = (a: AtmCrewShift, b: AtmCrewShift): boolean =>
  atmShiftCovers(a).some((s) => atmShiftCovers(b).includes(s));
export const atmVanSlotOf = (shift: AtmCrewShift): AtmCrewVanSlot => (shift === 'evening' ? 'evening' : 'main');
```

### B.6 `atmCrewReadableBranches` — `apps/api/src/modules/atm/crew/crew-branch.ts`

```ts
export const atmCrewReadableBranches = async (ctx: AuthContext): Promise<string[]> => {
  const covered = branchScopeBranches(scopeSelector(ctx, 'atmCrew.view'));   // `own` → [] (R-2)
  const [all, links] = await Promise.all([branchService.options(), loadAtmBranchLinks()]);
  const ids = covered === 'all' ? all.map((b) => b.id) : covered;
  const filed = new Set(ids.map((id) => linkedBranchOf(links, id)));   // a linked source is its target
  return all.map((b) => b.id).filter((id) => filed.has(id));
};
```

### B.7 `EVENING_ROW` — `apps/web/src/modules/atm/components/crew/atm-crew-look.ts`

```ts
// The night tone of an evening row (DA-10): hatched, so it is told from every palette tint without
// relying on colour; the row bar is CIT's ROW_BAR (shift-type-look.tsx:141-142) in indigo.
export const EVENING_ROW =
  '[&>td]:!bg-[repeating-linear-gradient(135deg,rgb(30_27_75/0.10)_0_6px,rgb(30_27_75/0.04)_6px_12px)] ' +
  'dark:[&>td]:!bg-[repeating-linear-gradient(135deg,rgb(165_180_252/0.10)_0_6px,rgb(165_180_252/0.04)_6px_12px)] ' +
  '[--row-bar:theme(colors.indigo.950)] dark:[--row-bar:theme(colors.indigo.300)]';
```

---

## Appendix C. Existing specs each slice edits

### C.1 API

| Slice | Edits | Untouched by that slice, and green |
|---|---|---|
| S0 | none: `leader-list.spec.ts`, `attendance-bucket.spec.ts`, the standing-crew and crew-board specs stay green through the re-exports and wrappers; `manageActsInBranch` is not changed | everything else |
| S1 | `operations.module.spec.ts` (`:1-7, 48-79`: 14 route prefixes, 14 collections, the header line); `realtime-registry.spec.ts` (`operations.sector`) | every crew spec |
| S2 | `tests/integration/operations-crew-plan.spec.ts`: `save()` (`:259-263`) sends the fixture branch; vans get a cash operation (one helper: a Fleet `operation` item «نقل أموال», passed as `operationId` by `mkVehicle`); assertions on the POST answer read the branched board; the unbranched `board()` assertions, including the groups test at `:2198-2215`, stay as written. `tests/integration/operations.spec.ts` (29 posts), `operations-distribution.spec.ts` (4), `operations-crew-round32.spec.ts` (1): a `branchId` in the body and cash vans. 35 POST sites in all (29 + 4 + 1 + the one helper), counted at `20418203`. | `operations-crew-departments.spec.ts`, `operations-crew-armed.spec.ts` (unbranched pool), `operations-screens.spec.ts`, `operations-navigation.spec.ts`, `fleet.spec.ts`, `auth-seed-login.spec.ts`, `operations.module.spec.ts`, `seed-navigation-operations.spec.ts`, the realtime registry spec |
| S4 | `atm.module.spec.ts` (§11.1); `seed-navigation.spec.ts:99` and `tests/integration/auth-seed-login.spec.ts:53` (161 → 163, with a line in the spec's history, `seed-navigation.spec.ts:68-98`); `realtime-registry.spec.ts` (three ATM topics); `sync-indexes.models.spec.ts` unchanged and green | every Operations spec |

### C.2 Web — CIT (S3)

**Need an update:**
- `operations/components/crew-board-head.spec.tsx:646-699`: `renderBoard` seeds the context and the
  branched keys; `boardOn` gains the branched fields (`cash.vehicles > 0`, so no notice renders).
- `operations/components/crew-slot-picker.spec.tsx:619-624`: it pins the directory call string;
  rewritten to the branched call, with the same "never `date`, the board's own day" meaning.
- `shared/lib/remembered-filters-coverage.spec.ts:281-284`: `CrewBoardPage` moves from EXCLUDED to
  COVERED, `['date']` named as the excluded param with the same reason.
- `operations/lib/crew-plan.spec.ts`: additions only (§12.5); the existing cases stay as written.
- `operations/operations-i18n.spec.ts`: the new keys in both locales, and the formal-Arabic script.

**Must stay untouched and green:** `pages/secured-dispatch.spec.tsx:673`,
`pages/secured-distribution.spec.tsx:1828`, `pages/requirements-page.spec.tsx:510-511`,
`pages/crew-departments-page.spec.tsx`, `pages/standing-crew-page.spec.tsx`,
`components/crew-departments-ui.spec.tsx`, `components/crew-round32.spec.tsx`,
`components/crew-plan-hover.spec.tsx` (flag filters on the CIT pool), `components/crew-pools.spec.tsx`,
`components/crew-swap-dialog.spec.tsx`, `components/crew-plan-controls.spec.tsx`,
`components/type-colours.spec.tsx`, `lib/crew-vehicles.spec.ts`, `lib/crew-swap*.spec.ts`,
`lib/crew-undo.spec.ts`, `lib/crew-drag.spec.ts`, `lib/crew-plan-filter.spec.ts`,
`lib/standing-load.spec.ts`, `lib/secured-distribution.spec.ts`, `lib/van-load-sheet.spec.ts`,
`pages/day-board-filters.spec.ts`, `operations-navigation.spec.ts`.

### C.3 Web — catalog (S1)

`pages/catalogs-page.spec.ts:33-38`, `lib/catalog-filters.spec.ts:29`, `pages/catalogs-layout.spec.tsx:264-271`
updated to the six kinds; `operations-i18n.spec.ts` (`:1038-1044` covers the tab label of every kind).

### C.4 Web — shared pieces (S5)

Unedited and green: `crew-plan-hover.spec.tsx` (flags rendered by default, `:236-266`),
`crew-slot-picker.spec.tsx`, `crew-swap.spec.ts`, `crew-swap-window.spec.ts`, `crew-swap-dialog.spec.tsx`,
`crew-plan.spec.ts`, `crew-drag.spec.ts`, `crew-undo.spec.ts`, `crew-board-head.spec.tsx`,
`standing-crew-page.spec.tsx`, `type-colours.spec*`, `operations-i18n.spec.ts` — unedited by S5; S3
edits some of them for D1–D4 (C.2, R-6). `atm/atm-i18n.spec.ts` gains the `ATM_WORD_KEYS` case.

### C.5 Web — ATM (S6, S7)

`atm/atm-i18n.spec.ts` (cases of §12.7); `shared/lib/remembered-filters-coverage.spec.ts` (the two ATM
entries, COVERED, §10.5); the `platform/realtime` registry spec (the new web rows).

---

## Review log

### Review 1 — 2026-12-01

- **Preset:** Full (`design-review` skill). **Stages run:** A–C — egm-zoom-out, egm-comprehension,
  egm-design, egm-structural, egm-style.
- **Outcome:** 75 reviewer items merged into 50. 46 kept and fixed in revision 2. Drops 48–50 kept:
  - 48 — `PUT /requirements/:employeeId` stays company-wide: D2 keeps «كشف الأطقم» unsplit. DC-1's
    "every write is branch-checked" was overstated and now names the board's save only.
  - 49 — the setting's description in the settings UI (`operations.settings.ts:10-11`) stays true:
    the standing crew still reads empty as no filter (X-1).
  - 50 — `AtmCrewBoardDto` pairs a `'YYYY-MM-DD'` date with an ISO `today` on purpose: the shape
    `isCrewRecord` takes (`lib/crew-record.ts:22-38`), as on CIT (§8.6).
- **Reversed:** 47 — the reviewer asked for a boot back-fill instead of read-time attribution; the
  verifier dropped it as an owner decision, but D2 was the author's own decision, not the owner's.
  Adopted: `migrateCrewRowBranches` (DC-6, §7.4, K-11).

### Moved here from revision 1's body

- **Withdrawn or closed:** C-5 (the ATM section read the top bar as D1's selector; withdrawn by R-1).
  Old G-5 ("ATM's set must return every branch copy"; closed by R-5). GAP-A1 ("a branch selector on the
  ATM page too?"; closed by R-1). GAP-A10 («القطاع» names the map's zones and the new list; known and
  chosen, R-13 covers it).
- **The two drafts' positions (D.3's columns):** R-1 — CIT: an in-page selector; ATM: the top bar.
  R-2 — CIT: `keyActsInBranch` (ATM's act-at-home rule promoted); ATM: `keyReachesBranch`. R-3 — CIT:
  `fleet/catalogs/operation-kinds.ts`; ATM: `vehicle-kinds.ts` with an `override`. R-4 — CIT: an
  `operations/atm-boundary.ts`; ATM: "Operations cannot import ATM". R-5 — CIT: ATM must return every
  branch copy; ATM: raw ids. R-6 — the two drafts listed spec edits as a whole; now per slice. R-7 —
  CIT: no signal; ATM: a branch signal. R-8 — CIT: no manifest change; ATM: one bump. R-9 — D2's
  "standing crew not split" against DC-12. R-10 — CIT: day-wide numbering; ATM: not stated. R-11 —
  both: the Excel name. R-12 — neither checked the other board. R-13 — neither raised the word.
- **Renumbering:** revision 1's D-C1…D-C16 kept the CIT draft's DC-1…DC-16 and D-A1…D-A21 the ATM
  draft's DA-1…DA-21; revision 2 writes them DC-n and DA-n again (see below).
- **Superseded in revision 2:** the promoted `keyActsInBranch` (now `crewActsInBranch`, R-2);
  `operations/atm-boundary.ts`, its lint block, `atm/leaders/leader-source.ts` and its cycle pin, and
  old risk K-5 (the two-way module edge) (now R-4); raw ATM crew ids (old D-A19 and R-5; now widened);
  `attributeDayRows` and the read-time attribution (now the back-fill, DC-6); `cash.rule` in the board
  answer (no reader); the deploy groups S0 / S1 / S2+S3 / S5 / S4+S6+S7 (now one pull request, §13.2);
  ATM's `crewAvailabilityOn` and uncoded-car imports from Operations (now contracts and
  `platform/directory`, §8.3).

### ID and section renames (revision 1 → revision 2)

- Corrections: C-1→X-6, C-2→X-7, C-3→X-8, C-4→X-9, C-6→X-10, C-7→X-11, C-8→X-12, C-9→X-13 (C-5
  withdrawn). X-1…X-5 kept.
- Designer decisions: D-C1…D-C17 → DC-1…DC-17; D-A1…D-A24 → DA-1…DA-24.
- Gaps (one prefix): G-1…G-4 kept; G-6→G-5, G-7→G-6, G-8→G-7, G-9→G-8, G-10→G-9;
  GAP-A2…GAP-A9 → G-10…G-17; GAP-X1→G-18; GAP-X2→G-19; G-20 new.
- Risks: K-1…K-4 kept; K-5 removed; K-6→K-5, K-7→K-6, K-8→K-7, K-9→K-8; K-9…K-12 new.
- Sections: §1 kept and extended; §2 Architecture new; Decisions D.1–D.2 → §3.2, §4.1, D.3–D.5 →
  §4.2–§4.4; old §2→§5 (its §2.6 → §2.3), §3→§6, §4→§7, §5→§8, §6→§9, §7→§10, §8→§11, §9→Appendix A,
  §10→§12 (its per-spec lists → Appendix C), §11→§13, §12→§14, §13→§15.
