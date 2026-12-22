# Fleet Module — Frozen Design

**Status:** **FROZEN v1.0** (2026-08-02) — the single reference for Fleet implementation. §13's
open questions refine *defaults and labels*; they do not reopen structure. Any structural change
requires a new revision in §15.
**Source of business logic:** legacy repo `egycashcompany-ops/fleet` @ `44654cd` — read in full
(routes `contad_app.js:2444–6144`, all 10 fleet models, and the client-side JS inside every fleet
EJS view). The legacy system is a *source of understanding*, *not* a target of re-implementation:
§10 lists every piece of logic found hiding in views/JS, §11 lists what was deliberately left
behind.
**Scope:** Fleet only. OPS (money-transport operations — `tashghela`, `mohsana`, ATM, vault) is a
separate future module; it appears here only at the §9.4 boundary.

---

## 0. Scope and non-goals

**In scope:** vehicle registry and lifecycle · driver profiles (fleet-owned extension of HR
employees) · driver availability (التمامات) · odometer log · maintenance visits + derived
maintenance alarms · daily duty roster (تعيين السيارات) · accidents · violations (vehicle + driver)
· fleet catalogs · module dashboards · the events that make all of it automatable.

**Non-goals (this module, this phase):** OPS work orders and trip execution (OPS module) · fuel
tracking (التفويل — evidence of a dropped feature in the legacy `one_car` view; §13-Q11) · GPS/
telematics · tires/batteries part-lifetime tracking · insurance policies (Contracts module owns
company contracts) · payroll deduction of driver violations (Payroll; Fleet only publishes the
event, §9.3).

## 1. What the legacy system taught us (summary of extraction)

One Express file serves Fleet + OPS + ATM + vault + IT. Fleet's domain model underneath the mess
is genuinely sound — nine entities with clear lifecycles and one clever odometer design — while
everything *around* the domain (auth, audit, org data, typed data) is what ECMS's platform already
does properly. The four load-bearing pieces of logic:

1. **Odometer continuity** — one reading simultaneously closes the previous period and opens the
   next (`POST /cars_log`: submitted reading → new row's `out_num` **and** previous row's
   `in_num`, km = difference). Periods cannot gap or overlap because the odometer is treated as
   the continuous physical sequence it is.
2. **Derived maintenance alarm** — never stored: `remaining = interval(vehicleType) −
   (currentReading − readingAtLastService)`; yellow/red when remaining crosses global thresholds;
   evaluated only on each vehicle's newest reading and only when it postdates the last service
   (`cars_log.ejs:664–687`). The rule list self-heals from the distinct types in the registry
   (`GET /cars_alarm`).
3. **Roster = availability − commitments** — defaults to **tomorrow** (planning, not diary);
   excludes vehicles with an open workshop visit covering the date; excludes absent and
   already-assigned drivers; saves as an **upsert per (vehicle, date)** so re-planning edits in
   place (`GET/POST /taeen_drivers`).
4. **Two-shape violations with annual rollup** — vehicle violations arrive as bulk yearly
   statements (count × unit value, with a تظلم/grievance figure that reduces the payable), driver
   violations are per-event (seatbelt/phone); the page aggregates both per (vehicle, year).

## 2. Entities

All collections `fleet_*` (identifier discipline, module-hierarchy §5). All rows carry the
platform base: `createdAt/updatedAt`, `version`, soft-delete (`deletedAt/deletedBy`) unless noted.
Auditing is the platform audit service — **no** per-row `added_by`/`edited_by[]` columns.

### 2.1 `fleet_vehicles` — Vehicle

| Field | Type | Notes |
|---|---|---|
| `code` | string, **unique among non-deleted** | business key (legacy `car_code`); shown everywhere |
| `typeId` | ref → `fleet_vehicle_types` | replaces free-text `car_type` |
| `plateNumber` | string, unique among non-deleted | |
| `chassisNumber` | string, unique among non-deleted | |
| `motorNumber` | string, unique among non-deleted | |
| `joinedAt` | date | joined the fleet |
| `licenseExpiresAt` | date | vehicle license (رخصة السيارة) renewal deadline |
| `licenseClassId` | ref → catalog `licenseClass` | legacy `licens`; §13-Q7 answered as DATA (rev 1.18) — an admin-owned catalog, not a free string |
| `operationId` | ref → catalog `operation`, nullable | التشغيل — the operating group the vehicle runs under |
| `insuranceCompanyId` | ref → catalog `insuranceCompany`, nullable | شركة التأمين |
| `licenseImage` | `{ fileId, fileName, mime, size, uploadedAt }`, nullable | the scanned vehicle licence; bytes live in platform Files (§9.2), the vehicle holds the link |
| `branchId` | org ref, **required** (rev 1.18) | replaces the free-text string; drives data-scope filtering. Rows created before rev 1.18 may hold null — they stay readable and editable, and an edit must name a branch |
| `departmentId` | org ref, nullable | replaces the free-text string |
| `radio` | `{ issi: string?, motorolaSn: string? }` | cash-transport radio gear — a security fact of the vehicle |
| `status` | enum §6.1 | replaces legacy `deleted`+`status` numbers |
| `statusReason` | string, nullable | required when leaving `active` |

Legacy's denormalized `driver` field on the car is **dropped** — "current driver" is a roster
fact, derived from today's assignment.

### 2.2 `fleet_vehicle_types` — Vehicle Type (catalog + maintenance rule)

| Field | Type | Notes |
|---|---|---|
| `name` | localized string, unique (normalized) | e.g. غزالة مصفحة |
| `maintenanceIntervalKm` | int ≥ 0, 0 = no rule | legacy `fm_car_maint` |
| `isActive` | bool | archive instead of delete — vehicles reference it |

The legacy self-healing behaviour (rule rows appear/disappear with registry types) is replaced by
referential integrity: a vehicle *must* reference a type, so the rules page simply lists types.
Global thresholds `FleetAlarmYellowKm` / `FleetAlarmRedKm` are **platform settings** (settings
service, organization scope) — they are scalars, not rows.

### 2.3 `fleet_driver_profiles` — Driver Profile

The fleet-owned extension of an HR employee. **Fleet does not own people** (the legacy `emp`
mirror and its add/remove pages are gone): personal data, phone, employment state live in HR;
this row holds only what Fleet is the authority on.

| Field | Type | Notes |
|---|---|---|
| `employeeId` | ref → hr employee, **unique** | the join key |
| `licenseNumber` | string | driving license |
| `licenseExpiresAt` | date | since 1.38 also set alone, by a branch user outside the full-edit branch: a calendar day from 2000-01-01 to 20 years from today (Cairo), never emptied (§7) |
| `specialization` | enum `cashTransport \| atm \| both` | legacy free-text تخصص |
| `area` | string, nullable | legacy المنطقة |
| `isActive` | bool | leaving the driver pool without touching the HR record |

**Design improvement over legacy:** driver eligibility = *has an active driver profile*, not
`employee_title` matching regex `سائق` — a title rename can no longer silently empty the roster.
(§13-Q13 confirms the enrollment path.)

### 2.4 `fleet_driver_unavailability` — Unavailability (التمامات)

| Field | Type | Notes |
|---|---|---|
| `employeeId` | ref | must hold a driver profile |
| `from` / `to` | dates, `to ≥ from` | inclusive range |
| `reason` | string (catalog-suggested, free allowed) | |
| `notes` | string, nullable | |

Availability on date *D* is a **seam**: unavailable if a row covers *D*, **or** (when setting
`FleetLeaveIntegration=true`, default per §13-Q1) HR leave covers *D*. One source of truth for
"why is he not here" once Q1 lands; the structure works either way.

### 2.4b `fleet_driver_extras` — Drivers' extra shifts (إضافي السائقين)

| Field | Type | Notes |
|---|---|---|
| `employeeId` | ref | must hold a **driving seat** (`drivingSeatEmployeeIds`, the question the roster and «التمامات» ask); no fleet profile is required. Re-checked only when an edit CHANGES it, so a driver who has since left does not stop a correction of his old record's notes or day |
| `date` | date-only — the **Cairo calendar day** | stored as UTC midnight of the Cairo day the value names. `YYYY-MM-DD` is kept as typed; an instant with a time is the day it is in Cairo (21:30 UTC on 6 October is the 7th). Text is either a real `YYYY-MM-DD` or a full ISO instant with its zone (`Z` or `±hh:mm`) on a real date, years 1000–9998: `2027-02-30`, `1`, `2027`, `12/31/2027` and an instant without a zone are refused (400) rather than rolled onto another day by `new Date()`; the browser holds its period filters to the same test (`isFleetDriverExtraYmd`). The contracts' `day` schema makes the reduction (`cairoCalendarDate`) before any rule runs, so the period's rules count the days the service stores; the service applies it again, a no-op on UTC midnight. `null`, `0` and `true` are refused (400), never booked on 1970-01-01 |
| `dutyId` | ref → `extraShiftDuty` catalog | «التمام» (ATM, عمليات, احتياطي…). An ACTIVE item of that kind on create and when an edit changes it; a record keeps a duty archived since, and an edit that does not touch it does not resend it |
| `notes` | string ≤ 500, nullable | `null`, never `''` |

**One a day.** «إضافي واحد بس في اليوم» (owner, 2026-12-08): a driver has at most ONE extra shift a
day. The rule is the database's, not a read before the write, so two clerks saving the same day at
once cannot both win: **`ux_driver_day`** — unique `{ employeeId: 1, date: 1 }`, partial on
`isDeleted: false`. A second record for the day, or an edit that moves a record onto a day the
driver already has (by its day or by its driver), is a 409 `DUPLICATE` naming the rule; a stale
version stays 409 `STALE_DOCUMENT`. Soft delete frees the day. The other two indexes:
**`ix_list_date`** `{ isDeleted: 1, date: -1, _id: -1 }` — the register opens newest day first, the
later record first within a day; **`ix_date_driver`** `{ date: 1, employeeId: 1 }` — the period
summary's day range, grouped by driver.

**The list and the summary share their filters** — the drivers (at most 100 ids: the screen
resolves a code or a name to ids from the roster, and refuses rather than send a truncated `$in`),
the duties, and `from`/`to`, both days inclusive and either alone. `GET /fleet/driver-extras/summary`
requires both ends and covers at most `FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS` = 366 days, both ends
counted, in Cairo days (a period whose end comes before its start in Cairo days is a 400 on both
reads). It answers one row per driver who had at least one in the period — the most first, with
the split by «التمام» — unpaged, and echoes the period it counted as `YYYY-MM-DD`.

Versioned edits of every field, the driver included (a record entered under the wrong driver is
fixed in place); audited (`create`/`update`/`delete`). **No event**: nothing downstream acts on an
extra shift; the screen refreshes through the audit's realtime topic `fleet.driverExtra`.

### 2.5 `fleet_odometer_logs` — Odometer Entry

| Field | Type | Notes |
|---|---|---|
| `vehicleId` | ref | |
| `date` | date | operating day |
| `outReading` | int | odometer when leaving |
| `inReading` | int, nullable | odometer when back; **null = open period** |
| `km` | int, **server-derived** | `inReading − outReading`; never client-supplied |
| `driver1EmployeeId` / `driver2EmployeeId` | refs, nullable | |
| `notes` | string, nullable | |

The continuity rule (§4.3) is enforced here; a correction is a permissioned, audited edit — not a
free rewrite.

**Indexes** (`odometer.model.ts`, built by the Fleet boot step by name). `ux_open_period` — at most
one live open period per car (§4.3). The register: `ix_list_date` `{ isDeleted, date: -1, _id: -1 }`
(the page newest day first and its total from the index), `ix_date` (the dashboard's period reads),
`ix_code_date` (the old book's car codes). Per car: `ix_vehicle_reading`, `ix_vehicle_date`,
`ix_vehicle_chain` `{ vehicleId, outReading: -1, _id: -1 }` (the FR-2 bracket).

**Each car's one row, from the key (2026-12-13).** «فهرس جديد على {vehicleId, date}، فيبقى العدّ
والبحث بالعربية مباشر من غير ما يفتح السجلات» and «القراءة السابقة تتجاب بطلب صغير لكل عربية (آخر قراءة
بس، limit 1)». The alarm projection (§4.4) asks four things of every active car on every refresh of
the odometer page; each was one `$group` over the whole fleet's history (Atlas: ~84k documents and
~2 s per page view). Each is now a top-1 or a count per car, over three indexes partial on
`isDeleted: false`, each holding one question's order whole — the car, the order, the tie-break and
`outReading`, so «on the chain» is answered by the key:

| Index | Keys | Asked by |
|---|---|---|
| `ix_live_vehicle_reading` | `{ vehicleId, outReading: -1, date: -1, _id: -1 }` | the car's latest reading (`latestReadings`, a distinct scan: one key per car); its days without a reading (`daysWithoutReadingSince`, the `[null]` stretch of the key, counted without opening a row) |
| `ix_live_vehicle_chain` | `{ vehicleId, outReading: -1, _id: -1, date: 1 }` | the lower bound before a day (`lowerBoundsAt`, `$limit: 1` per car; the rows on or after the day are passed over in the key, the bound read off it — no document opened) |
| `ix_live_vehicle_date` | `{ vehicleId, date: -1, _id: -1, outReading: 1 }` | the car's newest row (`latestReadings.newest`, a distinct scan); the dashboard's R-07 steps — step 1 (`vehiclesReadSince`) through its `$sort { vehicleId, date: -1 }` before the group (a bare group took `ix_live_vehicle_reading` and walked each unread car's history), step 2 (`latestChainDates`) through its `$limit: 1` per car |

The questions that cut each car at its own day travel as one command (`$unionWith`, at most 500
cars per command); the answers are identical to the pipelines they replaced
(`tests/integration/fleet-odometer-per-car.spec.ts`). `latestReadings`' two scans are read at
`snapshot`, so `reading` and `newest` describe one state of the register, as the single `$group`'s
did. One read is slower than before: the count per car opens no row but costs a `$unionWith` branch
per car (~35 ms against ~8 ms for one `$or` on mongod 8.0.4, 110 cars) — kept for the owner's «من غير
ما يفتح السجلات»; switching back is the owner's call. New names, so the boot builder builds them;
the three per-car indexes they widen stay as built.

**The driver filter (2026-12-13, «أيوه ضيف فهارس السائقين»).** «Which days did this person drive?» is
one `$or` over both shift slots (`logFilter`), asked by the register's page, its total, «إجمالي
الكيلومترات» and the driver's profile (his whole history, 100 rows a page). An `$or` is indexed only
when every branch is, so each slot has its own index, partial on `isDeleted: false`:

| Index | Keys | Why this order |
|---|---|---|
| `ix_live_driver1_date` | `{ driver1EmployeeId, date: -1, _id: -1, isDeleted }` | the slot, then the page's order (`date:desc` and the `_id` tie-break), so the two branches merge in order (`SORT_MERGE`) and a page sorts nothing in memory; `isDeleted` closes the key so the clause asked beside the `$or` is answered in each branch and the total is counted from the keys — at the end, so the index is never a candidate for a question without a driver |
| `ix_live_driver2_date` | `{ driver2EmployeeId, date: -1, _id: -1, isDeleted }` | the same, for the second slot |

Measured on 100 cars × 250 days (25,000 rows, 80 drivers; identical on mongod 7.0.24 and 8.0.4,
`tests/integration/fleet-odometer-driver-indexes.spec.ts`): a page of one driver 1,307 rows opened →
25; its total 24,307 → none (512 keys); his month's total 2,927 → none; his «إجمالي الكيلومترات» 24,307
→ his own 510 rows; his profile's walk 245,333 → 510. The price: two more keys per row written — the
two indexes are ~0.9 MiB of the register's ~9.8 MiB of indexes, and a bulk insert costs ~10–20% more
per row; a single reading's insert is within the noise. New names, so the boot builder and the
deploy's sync build them as missing. The permanent delete of an employee (`employee-purge.ts`) asks a
slot without the soft delete, so it cannot use them and stays a scan — once per purge.

### 2.6 `fleet_maintenance_visits` — Workshop Visit

| Field | Type | Notes |
|---|---|---|
| `vehicleId` | ref | |
| `inDate` | date | check-in |
| `outDate` | date, nullable, `≥ inDate` | **null = in workshop** (the open state) |
| `workshopId` | ref → catalog `workshop` | legacy `destination` |
| `workTypeId` | ref → catalog `workType` | legacy `works`; the type flagged `countsForAlarm` (seeded: صيانة) resets the alarm baseline |
| `sparePartIds` | array of refs → catalog `sparePart` | what new visits write |
| `spareParts` | array of strings | DEPRECATED free text kept for backward compatibility: still accepted, stored verbatim, shown on the row. Never converted to catalog ids — see §4.2 |
| `odometerAtService` | int | legacy `counter`; the counter on the way IN |
| `exitOdometer` | int, nullable, `≥ odometerAtService` | the counter on the way OUT, required at check-out. The alarm baseline of a closed visit (§4.4). `null` while the visit is open, and on visits closed before this was collected |
| `driverInEmployeeId` | ref, nullable | the DRIVER who brought the vehicle in, chosen explicitly and REQUIRED at check-in. Stored, not read from the roster — a plan is not a record of who arrived. `null` only on visits predating the field |
| `driverOutEmployeeId` | ref, nullable | the DRIVER who took it away, REQUIRED at check-out. Correctable afterwards by the visit's edit (`PATCH /fleet/maintenance/:id`) on a CLOSED visit only — a correction, never a clear (§4.2). `null` while open, cleared by reopen, and `null` on visits predating the field |
| `takenInByEmployeeId` / `takenOutByEmployeeId` | refs, nullable | CUSTODY — who PERFORMED the check-in/check-out (legacy driver/driver2), resolved from the authenticated user. A different fact from the two drivers above; see §4.2 |
| `notes` | string, nullable | |

### 2.7 `fleet_duty_assignments` — Daily Duty Assignment (تعيين)

| Field | Type | Notes |
|---|---|---|
| `vehicleId` + `date` | **unique pair** | upsert target; re-planning edits in place |
| `missionTypeId` | ref → catalog `missionType`, nullable | default seeded نقل أموال (يومي); `maintenance` is **derived**, never stored (§10-H5 fixes a legacy bug here) |
| `driver1EmployeeId` / `driver2EmployeeId` | refs, nullable | driver2 role per §13-Q10 |
| `notes` | string, nullable | |

This row is the **OPS boundary**: OPS (future) attaches work orders to `assignmentId` and owns
what the mission actually did; Fleet owns who/which/what-kind per day. No soft-delete — clearing
a day's assignment empties the row's drivers/mission, preserving the planning audit trail.

### 2.7b `fleet_fixed_crews` — Fixed Crew (الطقم الثابت)

| Field | Type | Notes |
|---|---|---|
| `vehicleId` | **unique** | the vehicle alone is identity — there is no date |
| `driver1EmployeeId` / `driver2EmployeeId` | refs, nullable | the same two slots §2.7 uses |
| `missionTypeId` | ref → `missionType` catalog, nullable | «نوع المهمة» — the SAME catalog §2.7's own mission column reads (أنواع المهمات). Validated live-and-of-kind on save. |
| `notes` | string ≤ 500, nullable | a standing remark about the crew; `null`, never `''` |

`missionTypeId` and `notes` were added after the collection shipped, so both default to `null` —
a row written before them reads as "no mission type, no note" rather than needing a backfill.

**On the catalog.** `missionTypeId` points at `missionType` (أنواع المهمات) and deliberately not at
`workType` (أنواع الأعمال). The two are different vocabularies: `workType` is the WORKSHOP's — it
carries `countsForAlarm` and names maintenance jobs (§2.6, §4.4) — while `missionType` names what a
vehicle is sent out to do, which is the question a standing crew answers. The field pointed at
`workType` for one release; see the design log for the correction and the one-shot retirement of
the values written under the old name.

A **different question** from §2.7, which is why it is a different row. The duty assignment says
who was planned on a vehicle **on a day**: its identity is the pair (vehicle, date), the driver's
eligibility is `driverAvailabilityOn(D)`, and an open workshop visit covering D makes the vehicle
unassignable — all facts about a day. This says who the vehicle's **standing** crew is, and stays
true until somebody changes it. Storing it in §2.7 would need a sentinel date that both
`findForDate` (the roster board) and `findForVehicleOnDate` (the workshop check-in) would then
read as a real day.

No soft-delete, for §2.7's reason: clearing a crew empties the row in place.

**Exclusivity is shared, because it was never about days** — the same person may not hold both
slots of one vehicle, and one driver belongs to one crew. Enforced exactly as FR-7 is: in the
schema within a payload, and in the service against the END STATE of the whole board, so a save
that claims a driver another row still holds is refused with the row to release named.

**Availability is not.** The seam's two dateless checks survive — the employee must have a fleet
driver profile and it must be active — because that is what "is a driver" means and it is what
fills the pool. Its three date-dependent verdicts (fleet unavailability, HR leave, employment on
the day) have no question to answer here, so this board has no unavailable half at all.

### 2.8 `fleet_accidents` — Accident

| Field | Type | Notes |
|---|---|---|
| `vehicleId` | ref | |
| `occurredAt` | date | |
| `culprit` | string | driver name / third party / تحقيق pending — free text (legacy semantics; §13-Q9 may type it) |
| `statement` | string | البيان |
| `companyCost` | money (typed decimal) | legacy `company_account`; entered as typed, ADDS to «المتبقي» (§13-Q9) |
| `amountCollected` | money | entered as typed, ADDS to «المتبقي» |
| `paidAmount` | money | legacy client-computed `paid`; entered as typed, SUBTRACTS from «المتبقي». Not derived: the remaining is the derived figure (§13-Q9) |
| `transfersIn` | array of embedded transfers, default `[]` | every amount this file TOOK from another car's remaining (§4.6), live and voided: `fromVehicleId`, `fromVehicleCode` as it was then, `amount`, `lines` (what came off which of that car's files), `at`, `by`/`byName`, `voidedAt`/`voidedBy`/`voidReason` (`removed` \| `fileDeleted`). Never deleted |
| `transferredIn` | money, default 0 | Σ of the LIVE `transfersIn` amounts, written in the same write as them (for sort and sums) |
| `transferredOut` | money, default 0 | Σ of the live transfer lines drawn FROM this file, written in the same transaction as them |
| `status` | enum `open \| closed` | replaces the stored **color** |
| `notes` | string, nullable | |
| attachments | via platform Files | police report, photos — additive over legacy |

**«إجمالي المتبقي» is derived, never stored** (§13-Q9):
`remaining = amountCollected + companyCost − paidAmount + transferredIn − transferredOut`, rounded
to the piastre, with a zero always positive (`fleetAccidentRemaining` in the contract — the row, the
totals strip and the server's sums all read it). A file no transfer has touched carries 0 in both
transfer figures, so its remaining is the three facts alone. There is no column for it and no
migration behind it. A CAR's «إجمالي المتبقي» is the same formula over the sums of all its live
files, open and closed — NET, so a file paid beyond what it owed lowers the car's figure.

### 2.9 `fleet_violations` — Violation (one collection, two shapes, discriminated)

Common: `vehicleId`, `amount` (money), soft-delete.

**`kind: 'vehicle'`** — bulk yearly statement rows: `year` (int, stored explicitly — legacy
synthesized a fake date from it, §10-H8), `violationTypeId` (catalog; seeds from the hardcoded
datalist §10-H7), `count` (int ≥ 1), `unitValue` (money), `amount = count × unitValue`
(**server-computed**).

**`kind: 'driver'`** — per-event: `date`, `driverEmployeeId`, `violationTypeId` (seeds: حزام،
تليفون), `amount`. Since 1.37 also `driverNamedBy` (a user id) and `driverNamedAt`: who named the
driver of an «مجهول» fine through «حدد السائق», and when. Both are `null` by default and were not
backfilled. Only the naming sets them; a full edit that changes the driver clears them (§7,
«المخالفات» for a branch user).

**`fleet_violation_grievances`** — one row per (vehicle, year): `totalBeforeGrievance` (money).
Legacy stamped this redundantly onto every violation row via `updateMany` (§10-H9); ECMS stores
it once. Annual rollup per (vehicle, year) = vehicle rows + driver rows + grievance figure, all
derived at query time.

### 2.10 `fleet_catalog_items` — Catalogs

`{ kind: 'workshop' | 'workType' | 'sparePart' | 'missionType' | 'violationType' |
'unavailabilityReason' | 'licenseClass' | 'operation' | 'insuranceCompany' | … |
'extraShiftDuty', name (localized, unique-per-kind normalized), isActive, meta }`.
`licenseClass`, `operation` and `insuranceCompany` arrived with rev 1.18 and are the vocabularies
the vehicle registry points at; they are **not seeded** — the admin names them, and the only
`licenseClass` rows the system creates itself come from the rev-1.18 migration of real legacy
values. `extraShiftDuty` («تمام الإضافي», rev 1.28) is what a driver's extra shift was on (§2.4b);
it is **seeded** with the three the owner named — ATM, «عمليات», «احتياطي» — as built-in items
(renamable and archivable, never deleted) and extended from `/fleet/catalogs`. The seed plants
them **once**, on the boot that finds the kind empty (archived and deleted items counted), so a
rename is never undone by the next deploy (a per-boot ensure, which looks an item up by its live
Arabic name, would put the old name back beside the new one). It is read under
`fleetDriverExtra.view` as well as the catalogs' own grants.
`workType.meta.countsForAlarm: bool`. Append + rename + archive (legacy was append-only with no
rename — an admin typo lived forever).

## 3. Relationships

```
hr employee 1──0..1 fleet_driver_profiles ──< fleet_driver_unavailability
     │                        │
     │                        ├──< fleet_duty_assignments (driver1/driver2)
     │                        ├──< fleet_odometer_logs (driver1/driver2)
     │                        └──< fleet_violations (kind=driver)
     └──(driving seat)──< fleet_driver_extras >── catalogs (extraShiftDuty)   ≤ 1 live row per (employee, Cairo day)
fleet_vehicle_types 1──< fleet_vehicles 1──< fleet_odometer_logs
     (interval km)            ├──< fleet_maintenance_visits >── catalogs (workshop/workType/parts)
                              ├──< fleet_duty_assignments >── catalogs (missionType)   ← OPS attaches here (future)
                              ├──< fleet_accidents
                              └──< fleet_violations ──ᵍʳᵒᵘᵖᵉᵈ ᵇʸ ʸᵉᵃʳ── fleet_violation_grievances
org branch/department ── fleet_vehicles (scoping)     settings: FleetAlarmYellowKm/RedKm, FleetLeaveIntegration
```

## 4. Workflows and lifecycles

### 4.1 Vehicle lifecycle

`active` ⇄ `outOfService` → `disposed` → `active` (§13-Q6 may add labels like sold/scrapped as
*reasons* on `disposed`, not new states). Disposal was terminal until 2026-09-13, when the owner
asked for it to be reversible: a car keyed as disposed by mistake had no way back short of a
database edit, and nothing external required the rule — there is no retention, audit or legal
constraint anywhere in these docs that turns on it. Disposal DELETES NOTHING: it writes the status
and the reason, and every reading, fine, accident and licence scan stays exactly where it was.
While a car is disposed its record is still frozen (`isVehicleWritable`), so it cannot drift while
it is out of the fleet — the way to edit one is to return it. The return goes to `active` only:
a car that comes back is a car in service, and standing it down again is one more ordinary step. "In workshop" is **derived** (an open maintenance visit
exists), never a stored state — deriving it is what makes it impossible to forget to flip back.
Every transition audited + published (§8).

### 4.2 Maintenance visit

`open` (checked in, `outDate` null) → `closed` (checked out: outDate + exit reading + custody).
`closed` → `open` (reopen — legacy `deleted_dock=5` — permissioned, audited; it clears the exit
reading and the check-out custody, because a car back in the workshop has not left). **New rule
the legacy lacked: at most one open visit per vehicle** (legacy allowed duplicates by accident;
nothing in the domain wants a car in two workshops).

**These two states ARE the visit's status.** There is no separate maintenance-status field, and
the derived alarm level (§4.4) is not one — that is a property of the VEHICLE, not of a visit: a
closed visit can sit on an overdue car and an open one on a car with thousands of km to go.

**Check-out requires the exit reading.** `exitOdometer` is mandatory and must be `≥` the visit's
`odometerAtService`; the same check guards a later edit of either number. It is what the next
service is measured from (§4.4), which is why it cannot be skipped — a check-out without it would
leave the next service counted from the arrival reading and falling due early. **Contract note:
this is a breaking change to `POST /fleet/maintenance/:id/check-out`; a caller that omits
`exitOdometer` is rejected, and external callers must send it.**

**Spare parts are catalog references.** New visits write `sparePartIds` against the `sparePart`
catalog (§2.10), validated as live items on the way in. The free-text `spareParts` of older
visits is retained and displayed, and is still accepted from callers written before the catalog
existed — stored verbatim, never matched to a catalog item by name, because guessing which part a
spelling meant is the silent data loss the catalog exists to end. Nothing is migrated or deleted.

**A driver is required at both ends.** Check-in refuses without `driverInEmployeeId` and
check-out refuses without `driverOutEmployeeId`; both are chosen explicitly from the HR directory
and STORED on the visit. They are deliberately not read from the duty roster: the roster says who
was *planned* to drive that day and can be re-planned afterwards, which is a different claim from
who actually brought the car in or drove it away. Reopening a visit clears the exit driver along
with the rest of the exit. Visits written before these fields existed carry `null` for both and
are never back-filled by guessing — the roster is not evidence of what happened.

**Both drivers are correctable by the edit.** `PATCH /fleet/maintenance/:id` (`fleetMaintenance.edit`,
version-aware, audited as an `update`) takes `driverInEmployeeId` and — «عاوز اقدر اعدل السواق
التانى اللى هو سائق الخروج» — `driverOutEmployeeId`, so a wrong exit driver is fixed without
reopening the visit (which would also clear the exit date, the exit reading and the custody). The
exit driver is taken on a CLOSED visit only: an open visit has no exit yet, check-out sets it, and
the edit refuses it with a 400 on `body.driverOutEmployeeId` (a copy read before someone reopened
the visit gets the usual 409 instead, to reload). Each is a correction, never a clear
(`null` is refused). The exit driver is checked against the HR directory only when the edit
changes it, so resending the stored driver after they left the directory is not refused. On an old
visit that has only the old book's spelling (`driverOutName`), choosing an employee records it and
the employee is shown from then on; the spelling itself is left as it was.

**Driver is not custody.** `takenInByEmployeeId` / `takenOutByEmployeeId` answer "who PERFORMED
the check-in / check-out", and are resolved from the authenticated user through the platform
directory seam (`getSelfDirectoryEmployee`) rather than typed in; a login with no employee behind
it records nothing rather than inventing somebody. They are audit facts and are not shown as
drivers anywhere.

### 4.3 Odometer recording (the continuity workflow)

Recording reading *R* for vehicle *V* on date *D*:
1. Find *V*'s latest entry. If it is open (`inReading` null): set its `inReading = R`, derive its
   `km` — **the same reading closes the previous period**.
2. Create the new entry with `outReading = R`, `inReading = null` — **and opens the next**.
3. Monotonic guard: `R ≥` latest known reading for *V* (hard 422; corrections only via
   `fleet.odometer.correct`, §13-Q8 decides if a correction needs approval).
4. Recompute the alarm projection (§4.4) and publish `fleet.odometer.recorded`.

The legacy client conveniences become server behaviour: prefill "expected reading" from the
latest entry (API exposes it), Arabic-Indic digit normalization at the API boundary (§10-H3).

### 4.4 Maintenance alarm (derived + notified)

For each vehicle with `type.maintenanceIntervalKm > 0`:
`sinceService = latestReading − baseline(latest closed alarm-counting visit)`,
`remaining = interval − sinceService`; `remaining ≤ FleetAlarmRedKm` → red, `≤ FleetAlarmYellowKm`
→ yellow. Guards preserved from legacy: newest entry only, entry date after last service date.
Never stored — computed on read. Each projected row carries the car's `branchId` today, read with
the car (rev 1.31). **Additive over legacy:** a daily scheduler sweep publishes
`fleet.maintenanceAlarm.raised` on first crossing into yellow/red (idempotent per vehicle+level+
service-baseline), so the alarm reaches people instead of waiting to be looked at.

The **baseline** is that visit's `exitOdometer` — the reading the vehicle LEFT the workshop on —
falling back to `odometerAtService` for visits closed before that reading was collected. Whatever
the workshop itself drove is not distance since the service, and counting it would bring the next
one forward. An OPEN visit is never a baseline: the car has not been serviced yet.

### 4.5 Daily roster planning

Page defaults to **tomorrow**. Board = vehicles in the user's data scope (no hardcoded branch —
§13-Q4 confirms the legacy `المهندسين` filter was circumstance, and scope replaces it either way)
minus open-maintenance vehicles (shown, flagged, unassignable). Driver pool = active driver
profiles minus unavailable-on-D minus already-assigned-on-D. Save = upsert per (vehicle, date);
**a driver may hold one assignment per date** (enforced server-side with a unique check, not just
UI filtering — legacy enforced it only by hiding cards). Publishing: one `fleet.roster.planned`
per save + `fleet.assignment.changed` per changed row.

### 4.5b Fixed crew planning (الطقم الثابت)

`/fleet/fixed-roster`, behind the SAME §7 grants as the daily board — `fleetRoster.view` to read,
`fleetRoster.plan` to save. No new permission: §7 gives one view grant and one planning grant for
the whole assignment surface, and a standing crew is that surface.

Since rev 1.25 the screen is **the daily board of §4.5 without a day** («واعمل ديزاين شاشة الطاقم
الثابت زى التعيين اليومى», sample approved with the answers «1 ب / 2 ج»). It reads the one board
(`GET /fleet/fixed-roster`: the vehicles in the user's data scope that can carry a crew, and every
driver of the driving-seat registry with the vehicle he is fixed to) and writes through
`POST /fleet/fixed-roster` — the same two functions, the same rules, the same data.

- **No day, anywhere.** No date, no day stepper, no «يوم سابق», no availability word, no absence
  or leave list, no licence block. **No page header at any width** — no breadcrumbs, no visible
  title, no divider (owner, 2026-11-22: «الجزء اللى فوق دا شيله بتاع العنوان واللى فوقه», which
  reverses answer 2 ج); the board's own first row is the top of the page, and a visually hidden h1
  («الطقم الثابت») stays for screen readers. The board's own Excel control is the screen's only one.
- **On a computer (≥ 1280 px):** a toolbar row (the cars the filters leave, in Arabic's five
  plural forms, and the boards' «تصدير Excel» pill: the rows on show, eight columns), the dark
  filter bar («كود السيارة», the counters «إجمالي · صيانة · بطقم · بلا طقم · one per active
  mission», the reset — no «كل المهمات» dropdown), the boards' dark table (code, «الحالة», «نوع
  المهمة», the two seats as the daily seat, «ملاحظات» clamped to three lines, the pinned
  «إجراءات») and the drivers panel beside it: «السائقون (n)», n the drivers with no standing crew,
  then «معيّنون على سيارات أخرى» for a driver held on a vehicle that is not on the board (another
  branch's, or one out of service) with the blue «سيارة أخرى» — listed, never dragged, never
  counted, and never offered by a seat's list or the pen dialog (no edit here can release him, so
  such a save could only be refused — the daily rule). The pen opens the four facts together
  (mission, seat 1, seat 2, note ≤ 500). Under 1366 px a seat's name may take a second line, so
  the whole table fits a 1280 screen with nothing under «إجراءات».
- **Below 1280 px:** the daily touch board's cards and sheets, always in code order: a seat tap
  opens the driver picker (free drivers, then drivers seated on other cars with their code — a
  pick moves him; the held-off drivers are in «السائقون» only), or the driver is chosen first from «السائقون» and
  a seat is tapped; ⋮ holds the note and «إفراغ الطقم»; the mission is the button by the code; the
  mission filter lives in «عوامل التصفية». A landscape tablet splits cars 60 % / drivers 40 %.
- **A car the workshop holds** is tinted rose and keeps an editable standing crew — the workshop
  lock is a fact about a DAY (§4.5), and this board has none; on the cards it stays in its place.
- **Every edit is a draft** under one storage key (`FIXED_ROSTER_DRAFT_KEY`, no date in it): a
  reload restores it. The save bar shows only with unsaved work: the edited codes (a tap brings the
  car back, lifting only the filter that hides it), «تراجع» (the last edit, at most 50 steps, in
  memory — a reload starts them again), «إلغاء» (asks first when more than one car is edited) and
  «حفظ». A drop always releases the driver from wherever he was, so the UI never proposes a board
  the API would refuse; a driver taken from another car's SAVED seat shows «سيُنقل من السيارة …
  عند الحفظ» until the save. The swap trades seat 1 and seat 2 of one car (both filled).
  «إفراغ الطقم» empties both seats at once and keeps the mission and the note, with no confirm.
  Save = upsert per vehicle of the CHANGED rows only, so a move sends both sides and the server
  checks exclusivity against the end state.
- **No availability verdict and no standing-member flag** (answer 1 ب): a seat, a list row or
  the pen dialog never says a profile is switched off, a licence expired or a role is not a
  driver's — those are the daily board's (§4.5). The server's rules still hold at «حفظ».
- **A refused save keeps the draft** and is said in Arabic, never in the server's English and
  never with an id: a toast titled «تعذّر حفظ الطقم الثابت» with the reason under it (the title is
  one line, the reason wraps whole). The refusal carries `details` for the screen (read-side; same
  status, same error code, the same message save that an out-of-scope holder is «a vehicle outside
  your scope» there instead of its id; no rule change): `FIXED_CREW_DRIVER_HELD` (the driver's employee id),
  with `FIXED_CREW_HOLDER` (the holding vehicle's CODE) only when the caller's scope reads that
  vehicle; `FIXED_CREW_VEHICLE_NOT_ACTIVE` (the vehicle's code); `FIXED_CREW_PROFILE_INACTIVE` and
  `FIXED_CREW_NOT_A_DRIVER` (the employee id, after the existing detail);
  `FIXED_CREW_MISSION_INACTIVE` (the mission type id). No names in the body: the screen names the
  driver from the people list it already holds, and a holder out of scope reads «سيارة أخرى ليست
  في هذه الشاشة».

### 4.6 Accident

`open` → `closed` (and back — legacy toggles freely; kept, both audited). Create requires the §7
fields; amounts are typed money; attachments via Files.

#### Transfers between cars (أخذ مبلغ من متبقي سيارة أخرى)

«اختار عربيه و جمبها مبلغ ... ينقص من متبقى العربيه و يمنعنى اخد اكتر من المبلغ اللى موجود على
العربيه». A file, on create or on edit, may take an amount out of OTHER cars' remaining
(`transfer: { fromVehicleIds, amount }` on the body). On an edit it ADDS one more transfer; the
ones already on the file stay.

**How a transfer is kept.** A transfer names a car, but a car's remaining exists only as the sum
over its files, so the amount comes off particular files: the car's live files, oldest first (the
day of the accident, then when it was recorded, then its id; an old-book file with no date comes
first). Those lines are kept on the transfer, so the row, a filtered total and the car's figure
agree. There is one transfer per giving car, stored on the RECEIVING file (§2.8 `transfersIn`), so
the file and what it took are one document and one version; the giving files' `transferredOut`
move in the same transaction. Removing a transfer from the car's log («السجل») voids it
(`removed`), which puts the amount back where it came from; deleting a file on either side voids
its transfers (`fileDeleted`). Nothing is hard-deleted.

**The cars offered.** `GET /fleet/accidents/car-balances` lists every LIVE registry car whose net
«إجمالي المتبقي» (§2.8) is above zero — «يجب كود السيارة المأخوذ منها السيارات اللى المبلغ
المتبقى بالموجب بس». Soft-deleted cars are dropped before codes are matched, and a file kept from
the old book under a code counts for the live car carrying that code now, never a deleted one that
once carried it, matched by the save's own rule (spaces read as one, Latin case ignored, as
`sameVehicleCode`): the registry's «فورتشنر 2 » is the book's «فورتشنر 2». So every car offered can
be saved, and its figure is the one a take from it is capped by when nothing else moved it since.

**The screen's plan** — owner-approved 2026-11-09: «انا عاوز يجيب العربيات اللى ممكن يخليها ب0
فى الاول ويكتب جنب العربية انه هو الاختارها او الاختيار كان تلقائى … ممكن اختار فى الاول عربيتين
وبعد كدا اكتب المبلغ ميبقاش جايب ف يكمل هو. ولو اختار كل العربيات اللى فيها فلوس ولسه العربيه عليها
فلوس عادى اسمح انه يكمل ويخصم اللى اختاره … هتسمح انه يدخل المبلغ او انت تلقائى اعرف المبلغ اللى
بالسالب كام وشيله». This **partly reverses the owner's 2026-10-01 rule «مش انا اللى هكتب المبلغ
الماخوذ»**, under which the amount was never typed and the picked cars covered the accident's whole
negative. One pure function, `planTransfer` (`apps/web/src/modules/fleet/lib/accident-transfer-plan.ts`,
which replaced `coverDeficit` and keeps `planTakes`), draws every figure the form shows:

1. **Target.** The typed amount, if typed. With the box EMPTY and at least one car ticked, the
   accident's whole negative. Nothing ticked and nothing typed: no transfer — the section is
   optional. A typed 0 is refused («اكتب مبلغاً أكبر من صفر، أو اتركه فارغاً»): empty means the
   whole negative, 0 means nothing.
2. **Never above the negative.** A typed amount above the accident's negative is refused under the
   field («لا يمكن أخذ أكثر من سالب هذا الحادث (x ج.م.)»). An accident that is not negative has
   nothing to cover («لا يوجد سالب على هذا الحادث لتغطيته من سيارة أخرى»).
3. **His picks first**, in his pick order, each down to 0 before the next — «لازم يوصل ل 0 فى
   العربيه اللى بينقص منها عشان يبدا ينقاص من العربيه التانيه». A pick that is not needed stays
   listed at 0.00, greyed, «لم يُحتج إليها».
4. **The system completes** from the other cars with a positive balance — never his picks, never a
   car he unticked, never the accident's own car — SMALLEST balance first (a tie goes to the lower
   code, compared as numbers), each taken whole to 0; the last gives only the rest.
5. **All the cars short is allowed.** Everything available is taken and an amber note says what
   stays on the accident: «يُؤخذ كل المتاح في السيارات (x)، ويبقى على هذا الحادث −y», or «…في
   السيارات المحددة…» when the shortfall is because he unticked cars that still hold money. With
   no car left that has anything to give, the plan is refused, so a save never sends an empty
   transfer.
6. **Who chose each car.** Rows are tagged «اختيار يدوي» (pointer icon) or «اختيار تلقائي»
   (lightning), in the plan table AND on the ticked options of the open list. A car he unticked
   stays out: the system never adds it back. «مسح الكل» / ✕ is a full reset, the amount included.
7. **«تغطية السالب كله تلقائياً · x ج.م.»** («لا سيب الزرار») is shown only while the accident is
   negative and nothing is ticked or typed; it fills the amount with the whole negative.
8. **Twenty cars.** At most 20 cars give in one save — the contract's `fromVehicleIds.max(20)`
   («تمام»). If stopping there leaves a shortfall, the amber note says so; saving stays allowed.

The body carries only the rows that take more than zero, in row order, with `amount` = Σ of their
takes; the schema also refuses a car listed twice and the accident's own car.

**The server checks it again** inside the transaction that writes it, in whole piastres. On any
refusal nothing is written (422). In this order:

- a file with no registry car cannot receive, and a car cannot take from itself
  (`BUSINESS_RULE_VIOLATION`, unchanged);
- **the receiving cap** (owner-approved 2026-11-09): the amount may not exceed the receiving file's
  negative, `max(0, −remaining)` before the take. On create it is read from the figures sent (no
  transfers yet); on an edit, from the edit's figures over the stored ones plus the stored
  `transferredIn` / `transferredOut`. A take brings the file up to zero and never past it, so two
  clerks adding to one file at once cannot push it above zero together.
  `FLEET_ACCIDENT_TRANSFER_OVER_DEFICIT`, details `{deficit, amount}`; `deficit` is `0.00` on a file
  at zero or above;
- **what the cars hold**: the giving cars are locked and read inside the transaction and drawn in
  the order sent, each to zero before the next. Together short of the amount — another clerk took
  from them a moment ago — is `FLEET_ACCIDENT_TRANSFER_SHORT`, details `{available, amount}`.

Each detail's message is a plain two-place decimal (`'1200.50'`). A refused create or edit makes the
screen read the accidents again, car balances included, so the form plans afresh from the server's
figures; it words both refusals with their figures, and both codes have Arabic and English entries in
the app's error table.

### 4.7 Violations

Vehicle statement entry: pick (vehicle, year, type, count, unitValue) → server computes amount →
rows accumulate under the year. Grievance: set/update the single per-(vehicle, year) figure.
Driver events: single rows. All edits audited; deletes soft. Since 1.37 a driver fine that is
«مجهول» can be named once, by a holder of `fleetViolation.nameDriver`: «مجهول» → a driver of its
car's branch, never back, and no other field changes (§7).

## 5. Business rules (normative)

| # | Rule | Origin |
|---|---|---|
| FR-1 | Vehicle `code`, `plateNumber`, `chassisNumber`, `motorNumber` unique among non-deleted | legacy intent, now enforced |
| FR-2 | Odometer readings per vehicle are monotonically non-decreasing; one reading closes the previous period and opens the next; `km` is server-derived | legacy §4.3 |
| FR-3 | Maintenance alarm is derived, never stored; interval per vehicle **type**; thresholds global settings; only alarm-counting work types reset the baseline, and the baseline is the closed visit's `exitOdometer` (fallback `odometerAtService`) | legacy §4.4 |
| FR-4 | At most one open maintenance visit per vehicle; `outDate ≥ inDate`; check-in requires a driver, check-out requires a driver and `exitOdometer ≥ odometerAtService`; custody is recorded from the login, separately from the drivers | legacy + tightened |
| FR-5 | A vehicle with an open visit covering date D is unassignable on D | legacy |
| FR-6 | A driver unavailable on D (fleet record, and HR leave when integration on) is unassignable on D | legacy + Q1 |
| FR-7 | One assignment per driver per date; one assignment row per (vehicle, date), upserted | legacy, now server-enforced |
| FR-8 | Roster defaults to tomorrow (planning tool) | legacy |
| FR-9 | Vehicle violations: `amount = count × unitValue`, server-computed; grievance stored once per (vehicle, year); annual rollup merges vehicle + driver shapes | legacy §2.9 |
| FR-10 | Accident status is open/closed; both directions allowed, audited | legacy |
| FR-11 | Fleet never edits HR-owned personal data; fleet-owned driver facts live in the driver profile | corrected boundary |
| FR-12 | Vehicle "current driver" and "in workshop" are derived facts, never stored fields | corrected |
| FR-13 | Every mutation is audited (platform audit) and scoped (data scopes); every lifecycle change publishes its §8 event | ECMS platform |
| FR-14 | License expiry (vehicle + driver) is tracked and swept daily; expiring-soon windows configurable via settings | legacy columns + additive sweep |

## 6. States catalog

| Entity | States | Notes |
|---|---|---|
| Vehicle | `active`, `outOfService`, `disposed` (+ soft-deleted) | inWorkshop derived; §13-Q6 refines disposal *reasons*; `disposed → active` returns a car to service (2026-09-13) |
| Maintenance visit | `open`, `closed` (+ soft-deleted) | reopen allowed; these two are the whole status — no separate status field, and the derived alarm level is not one (§4.2) |
| Odometer entry | `open` (no inReading), `closed` | closed by the next reading |
| Duty assignment | present/empty per (vehicle, date) | vehicle-side flag `maintenance` derived |
| Accident | `open`, `closed` (+ soft-deleted) | |
| Violation | live, soft-deleted | no further lifecycle |
| Driver profile | `active`, `inactive` | independent of HR employment status, which gates it (inactive employee ⇒ ineligible regardless) |

## 7. Permissions (resource.action — RBAC + data scopes)

| Screen | View needs | Operations on it |
|---|---|---|
| `/fleet` (home) | `fleetDashboard.view` (since 2026-12-13; below) | — each part inside keeps its own key; every figure counts the narrowest branch reach of the reader's dashboard keys (1.36, below) |
| `/fleet/vehicles` | `fleetVehicle.view` | `fleetVehicle.create`, `.edit`, `.changeStatus`, `.delete`; a car filed or moved outside the key's branches is 400 `OUT_OF_REACH` (1.36). Every write, the licence picture included, is a full writer's only: the key organization-wide, or a grant that reaches the full-edit branch («المهندسين», `fleet.edit.fullEditBranchName`); any other holder gets 403 and sees the screen read-only (1.38, below) |
| `/fleet/vehicles/:id` | `fleetVehicle.view` | tabs reuse their own view permissions; «تعديل», «تغيير الحالة» and the licence picture follow the `/fleet/vehicles` rule (1.38); the other tabs' writes keep their own keys |
| `/fleet/drivers` | `fleetDriver.view` — the drivers whose HR branch the key reaches (1.36) | `fleetDriver.manage` (profile create/edit/deactivate, the licence picture's upload and delete), inside the same branches, and a full writer's only, as on `/fleet/vehicles` (1.38). `fleetDriver.editLicenseExpiry` (the licence date alone) and `fleetDriver.uploadLicenseImage` (the licence picture: upload or replace, never delete), each also open to `manage`, restricted or not, inside the same branches (1.38, below) |
| `/fleet/availability` | `fleetAvailability.view` | `fleetAvailability.record`, `.edit` (covers delete) |
| `/fleet/driver-extras` | `fleetDriverExtra.view` (+ `fleetDriver.view` for the drivers, below) | `fleetDriverExtra.create`, `.edit`, `.delete`; the period summary export rides `.view` |
| `/fleet/odometer` | `fleetOdometer.view` | `fleetOdometer.record`, `.correct` (monotonic override + past edits) |
| `/fleet/maintenance` | `fleetMaintenance.view` | `fleetMaintenance.checkIn`, `.checkOut` (incl. reopen), `.edit`, `.delete` |
| `/fleet/maintenance-rules` | `fleetMaintenance.view` | `fleetMaintenanceRule.manage` (intervals + thresholds) |
| `/fleet/roster` | `fleetRoster.view` | `fleetRoster.plan` |
| `/fleet/fixed-roster` | `fleetRoster.view` | `fleetRoster.plan` |
| `/fleet/accidents` | `fleetAccident.view` | `fleetAccident.create`, `.edit`, `.close` (both directions), `.delete` |
| `/fleet/violations` | `fleetViolation.view` or `fleetViolation.nameDriver` (1.37). Organization-wide `.view`: both halves. `.view` at a branch or department, or `.nameDriver` alone: the narrow screen, the drivers' «مجهول» fines on his cars and the ones he named | `fleetViolation.record`, `.edit`, `.collect`, `.grievance`, `.delete`, organization-wide only (1.37); `fleetViolation.nameDriver` («حدد السائق», inside its branches) |
| `/fleet/catalogs` | `fleetCatalog.manage` | catalog CRUD (archive, rename) |
| `/fleet/settings` | `fleetMaintenanceRule.manage` | the vehicle-type table, and the Fleet settings values (`PATCH /fleet/settings/values`, since 1.34 — not the platform's `setting.edit`), the full-edit branch's name among them, which only an organization-wide holder of the key changes (1.38) |

**«إضافي السائقين» and the drivers' roster.** The page (`fleet.driver-extras`) has its own four
keys rather than «التمامات»'s, so the two screens can be given to different people. Its driver
picker and the drivers' names in its rows and sheets come from `/fleet/people`, which answers under
`fleetDriver.view` and no other grant: a role for the page also needs that key. Without it the rows
show an id's tail, the driver filter is not drawn, and «تسجيل إضافي» is off, naming the missing
grant. `/fleet/people` was **deliberately not widened** to `fleetDriverExtra.view`: it carries each
driver's phone, address and hire date, which the drivers registry's own grant guards — since 1.36
only for the drivers inside that grant's branches (every driver keeps his name, A5).

Data scopes apply on every Fleet read and write, through one helper (`fleet-reach.ts`), not the
base repository's `scopeSelector`: a branch-scoped user (and, for Fleet, a department grant's whole
branch) sees and changes his branches' cars and everything hanging off them, his branches' drivers
and the cards on his branches' cars; the top-bar branch narrows each screen; the company-wide tools
open to organization-wide holders only. Until revision 1.36 only «السيارات», «التراخيص», the roster
boards and the dashboard did; every route's class is in «Every Fleet screen by the reader's branch»
below. All fleet permissions are declared in `packages/contracts` and land in the generated
permission matrix.

### `/fleet` «الرئيسية» opens by its own key (2026-12-13)

**The owner's words.** «انا عاوز كلمة الشاشة الرئيسيه دى اللى هى فى الحركة اللى هى الداش بورد اقدر
افتحها لناس معينه وناس لا زى اى شاشة». His answers: what a holder sees — «اللي يخص شاشاته بس»; at
deploy — «محدش لحد ما أديها»; when — «دلوقتي في PR لوحده».

**Before.** The route opened for ANY key of any dashboard section (`RequirePermission
anyOf={FLEET_DASHBOARD_PAGE_KEYS}`), the navigation row «الرئيسية» showed to `fleetVehicle.view`,
and the two reads admitted any key of their own section unions — there was no key an administrator
could withhold to keep somebody off the screen while leaving him his other screens.

**Decisions.**

- **The key: `fleetDashboard.view`** — the module's `fleet<Resource>.<action>` naming
  (`apps/api/src/modules/fleet/fleet.module.ts:55-62`), exported once as `FLEET_DASHBOARD_KEY`
  (`packages/contracts/src/modules/fleet-dashboard.ts:605`). Its page is `fleet.dashboard`, named
  «الرئيسية» / "Home" — the navigation row's own label — at `/fleet`, first among Fleet's pages
  (`sortOrder` 5, `fleet.module.ts:408-414`). The roles editor draws module → page → key, so it reads
  «الحركة» › «الرئيسية» › «عرض الرئيسية» ("View fleet home").
- **The route asks the key ALONE** (`apps/web/src/modules/fleet/routes.tsx:124`), not "the key AND
  a part key". A holder of the key with no part key passes the guard and meets the page's existing
  empty state — «لا يوجد ما يُعرض في اللوحة» / «لا تشمل صلاحياتك أي قسم من أقسام هذه اللوحة.»
  (`apps/web/src/modules/fleet/pages/FleetDashboardPage.tsx:280-292`; i18n
  `fleet.dash.shell.nothingTitle` / `nothingNote`) — and the page asks no read for him
  (`dashboardReads`, `FleetDashboardPage.tsx:146-158`). The "AND" form was set aside because it would
  show that holder the forbidden page, which reads as "no access" to someone who was just granted
  access. A reader holding part keys but not this key meets the forbidden page at `/fleet`.
- **Inside, nothing changes** («اللي يخص شاشاته بس»). The key gates no section and is in none of
  `FLEET_DASHBOARD_NOW_KEYS`, `_PERIOD_KEYS`, `_PAGE_KEYS`, `_SCOPE_KEYS` (pinned in
  `packages/contracts/src/modules/fleet-dashboard.spec.ts`): every tab and figure still shows only
  with its own screen's keys, exactly as before. `FLEET_DASHBOARD_PAGE_KEYS` is no longer a route
  guard, and no runtime code reads it any more — only the specs and their shared fixtures
  (`apps/web/src/modules/fleet/fleet-dashboard-fixtures.ts:994`). One of its keys is needed for the
  page to draw a tab, not enough: a section shows only with every key of its gate (`sectionPermitted`,
  `apps/web/src/modules/fleet/lib/fleet-dashboard-tabs.ts:37-40`), and `fleetFuelCharge.view` is in
  no gate without `fleetFuelCard.view` (`packages/contracts/src/modules/fleet-dashboard.ts:483-500`),
  so the screen's key with it alone meets the empty state, as that key alone did before (the page
  still asks «الآن» for him, whose union holds it: `FleetDashboardPage.tsx:149`). Pinned in
  `apps/web/src/modules/fleet/fleet-dashboard-gates.spec.ts:139-171`.
- **The navigation row** «الرئيسية» (`/fleet`) is keyed to `fleetDashboard.view`, with
  `previousPermission: 'fleetVehicle.view'` (`apps/api/src/seed-navigation.ts:443-444`): a live row
  still on the vehicles' key is corrected at the next boot; a key an administrator chose by hand is
  left alone (`correctApplicationPermission`, `seed-navigation.ts:1884`).
- **The reads ask it too.** `GET /fleet/dashboard/now` and `/period` run `authorize(FLEET_DASHBOARD_KEY)`
  BEFORE — never instead of — their section unions' `authorizeAny`
  (`apps/api/src/modules/fleet/dashboard/dashboard.routes.ts:35-48`), so the screen's data cannot be
  read without the screen's key; the refusal is a 403 whose audit row names `fleetDashboard.view`.
  The key alone opens no read (no part key, nothing to read).
- **At deploy: nobody but the system administrator.** The Super Admin role tracks the whole catalog
  at every boot (`apps/api/src/platform/rbac/rbac.service.ts:653`), so it holds the key the moment it
  ships; no other role gains it — no grant migration, no seed grant. Until the owner grants it in the
  roles screen, every other Fleet user loses «الرئيسية» (the row and the page) and keeps every other
  Fleet screen. Rollout step: «أعطِ الصلاحية الجديدة لمن يحتاج الرئيسية — لا أحد يراها بعد النشر غير
  مدير النظام».

**Not changed (recorded, not a gap the owner asked about):** the breadcrumbs of four Fleet pages
link to `/fleet` for every reader (`CatalogsPage.tsx:290`, `DriverProfilePage.tsx:384`,
`FleetSettingsPage.tsx:327`, `VehicleDetailPage.tsx:530`); a reader without the key who clicks one
meets the forbidden page, as a reader holding no section key did before.
**GAP — the generated permission matrix.** `scripts/gen-permission-matrix.mjs` lists the
platform's keys only (`platformPermissions`), so regenerating it changes nothing: no Fleet key is
in `docs/06-security/permission-matrix.generated.md`, despite the sentence above this subsection.
The new key is in the manifest, the registry the boot syncs, and the roles editor.
**GAP — the dashboard's own plan.** The dashboard code cites "plan §5", "R-28" and "§11 A2", a
design that is not in this repository (searched `docs/` for `FleetDashboardPage`,
`FLEET_DASHBOARD_PAGE_KEYS`, «الرئيسية», `R-28`). This section is therefore recorded here, the
module's frozen design, rather than in that plan.

### Every Fleet screen by the reader's branch (2026-12-20)

**The owner's words.** 2026-12-14: «انا عاوز شاشات الحركة تظهر الداتا على حسب الفرع بتاعه بس …
شاشات السيارات شغاله كويس باقى الشاشات لا». 2026-12-20, with the top bar set to one branch,
«السائقون» still listed every branch's drivers and «المخالفات» every branch's fines, while
«السيارات» showed that branch's cars only: «فى مشكلة فى بعض الشاشات ان ببقى عامل اسيوط مثلا بيجيب
باقى الفروع … لاحظ برضو ان اللى فوق دى مش بتظهر غير اللى مفتوحله اكتر من فرع يعنى المفروض الداتا
فى كل شاشات الحركة تظهر على حسب فرعه اتوماتيك».

**Before.** Only «السيارات» (`/fleet/vehicles`), «التراخيص», «التمام اليومي», «الطقم الثابت» and
the dashboard read a data scope. Every other Fleet read answered the whole company to any holder
of its key, and no driver write checked a branch at all (the profile repository has no scope map;
`update` and `setLicenseImage` checked nothing). The top-bar branch (`X-Active-Branch`) narrowed a
read only through `scopeSelector`, so it narrowed «السيارات» and nothing else.

**Decisions (binding), as built in revision 1.36.**

- **A1 — the key a route uses decides, the way «السيارات» does it.** Each record kind has one
  branch:
  - **CAR** — odometer readings, workshop visits, alarms, accidents, fines, licensing, notices,
    receipts, dealership invoices, fuel charges: the CAR's branch today (`fleet_vehicles.branchId`;
    a deleted car keeps its branch). A driver fine is placed by `homeVehicleId ?? vehicleId`, so a
    fine carried onto another car's statement stays with the car it came from.
  - **DRV** — driver profiles, availability, extra shifts, the people picker: the driver's HR
    branch (`hr_employees.branchId`, read through the directory seam in one batch call).
  - **CARD** — fuel cards and their movements: the branch of the card's current car.
  - **ORG data** — catalogs, vehicle types, settings, rules, supply contracts: unchanged.
- **A2 — rows with no branch** (a reading kept from the old book on a car the registry never had,
  a card on no car, a fine on no car): organization-wide readers only. **Company-wide tools and
  multi-car papers** (the custody fund and its memos, licence-expense memos, the fuel-sheet
  reconcile, the card-number repair, the go-live log): organization-wide holders of their key only;
  anyone else gets 403, and the menu lists their rows to organization-wide holders only (below,
  «Web», the menu).
- **A3 — refusals look like absence.** An id outside the reach answers 404 with the body a missing
  id answers. A «الفرع» filter outside the reach answers an empty page, never another branch's
  rows. A write checks the target's branch (and, for a create, the car / driver / card it names)
  and answers 404 outside the reach. A vehicle created or moved to a branch outside the reach is
  400 `OUT_OF_REACH`. A driver write (profile create, absence create, extra shift create / move)
  asks the driver's reach BEFORE it looks the employee up, so to a branch writer an employee of
  another branch and an id nobody has both answer 404 (before, 404 against 400 told one from the
  other); an organization-wide writer still hears «employee not found» for an unknown id.
- **A4 — the top bar narrows every Fleet board.** It is folded in exactly as `scopeSelector` folds
  it for «السيارات»: an organization-wide grant narrows to the chosen branch; a multi-branch reach
  narrows to the chosen one among its own; a choice outside the reach is ignored. It narrows the
  writes the same way (an organization-wide editor narrowed to «طنطا» edits «طنطا»'s records, as
  on «السيارات»). No web code was needed: `api-client.ts` already sends the picker's branch as
  `X-Active-Branch` on every request, and no Fleet read goes around it.
- **A5 — drivers of other branches on his rows show by name**; the driver pickers offer his
  branch's drivers only. The roster pool stays as it is.
- **A6 — a department grant counts as its whole branch** for Fleet, for reads and writes, never
  wider (production holds one department-copy delegation, 35 Fleet keys). A section or `own` grant
  reaches no branch. Two shapes the integration matrix found are kept: a copy's branch counts even
  when the same key is ALSO held branch-wide (the merged scope reads `branch` and the copy must
  not fall out with it), and a branch role at home keeps its HOME branch beside a copy elsewhere
  (the snapshot lists the branches a grant names and the copies a delegation names, never the
  home). A department grant at home with no copy listed is the home department's branch.
- **A7 — web.** `readerBranchesFor(me, key)`; the Fleet «الفرع» filter offers only the reader's
  branches and is hidden when he has one; the driver pickers are limited (below, «Web»).
- **A8 — specs.** An integration matrix (organization / branch / department-copy actors over
  fixtures in two branches) over every route that was not confined, reads and writes; a route
  census that lists every Fleet route in exactly one of CONFINED / ORG_ONLY / NO_BRANCH with a
  reason, so a new route fails CI until it is classified; unit specs for the helper; web specs.

**The helper — `apps/api/src/modules/fleet/fleet-reach.ts`.** Every Fleet controller, file
authorizer and dashboard read asks it, and no Fleet controller calls `scopeSelector(` any more
(that answers `own` for a key not held, and `own` must never write; the census spec checks it). The
go-live importers (boot steps and command-line tools, which no route reaches) keep their own
`scopeSelector` call.

- `fleetReadBranches(ctx, key)` / `fleetWriteBranches(ctx, key)` — `'all'` or the branch ids: an
  organization grant is `'all'` (or the top-bar branch); a branch or department grant is the
  branches it reaches (a department copy → its branch, A6), narrowed by the top bar inside them;
  `own`, `section` or no grant → `[]`.
- `fleetReadBranchesAny(ctx, keys)` / `fleetWriteBranchesAny` — the union over the keys the reader
  HOLDS only, for a route several keys open (`authorizeAny`); a key not held adds nothing.
- `fleetScope(ctx, key, 'read' | 'write')` — the same answer as a repository selector (for the
  registry's own repository and the boards built on it; `[]` matches nothing).
- `departmentGrantBranches` (A6), `branchInReach` / `rowsInReach`, `fleetWritesBranch`
  (synchronous), `confineBranchFilter` / `confineQuery` (a «الفرع» filter ∩ the reach; `[]` when
  nothing is left), `carIdsInReach` / `carBranches`, `driverBranches(employeeIds)` (one directory
  call) / `driversInReach`, `cardBranches` / `cardsInReach`.
- The record checks, each 404 (or `false`) outside the reach: `canReadCar` / `canWriteCar` /
  `assertCarReach` / `assertCarsWritable` (every car a write names), `canReadDriver` /
  `canWriteDriver` / `assertDriverReadable` / `assertDriverWritable`, `canReadCard` /
  `canWriteCard` / `assertCardReach`.
- `fleetOrgWideOnly(...keys)` / `fleetOrgWideOnlyAny(...keys)` — the route guard of an ORG_ONLY
  route, after `authorize`, never instead of it: 403 + a `permissionDenied` audit row naming the
  keys (`<key>@organization`), as `authorize` writes one.

**Where it applies.** A list, summary, total, export or print narrows its own «الفرع» filter by the
reach (`confineBranchFilter`), so every figure under a board is counted from the rows the board
shows. A projection (the alarms, the latest readings, the cars' balances) drops the rows outside the
reach. A single record answers 404 outside it. A write reads the record's car / driver / card and
asks the WRITE key's reach. The Fleet file authorizers (vehicle, driver, dealership, receipt, fuel
card and its thumbnail, notice) ask the same question once, inside the Files service's 200 ms
budget. Since 1.38 the vehicle and driver authorizers also refuse a write to a restricted writer
(rule H, «السيارات» and «السائقين» for a branch user, below). The dashboard counts every card
over ONE reach, the narrowest: the branches that every dashboard key the reader holds reaches
(`dashboardBranches`), so no card is ever wider than its own screen. The custody fund's and the
licence expenses' sections open to organization-wide holders only (A2), and an `own` or `section`
grant reaches no branch, so its cards are empty, as its boards are. A notice's «من السجل» licence
is the registry's only when the reader may open that car's / driver's licence (`fleetVehicle.view`
/ `fleetDriver.view` over its branch).

Three reads differ from the plain list rule:

- **«المخالفات» (`GET /fleet/violations`).** The reach is the PLACEMENT clause: a fine counts for
  the car it was committed on (`homeVehicleId ?? vehicleId`), so a fine carried onto another
  branch's statement stays with its own branch. The board's «الفرع» is the statement car's, so it is
  narrowed into the reach only when it is asked; folding the reach into it as well would hide a
  carried fine from the very branch it belongs to. A «الفرع» outside the reach is still an empty
  page. The page's two sums (1.35's `meta.totalAmount`, the drivers' footer «إجمالي السائقين», and
  `meta.outstandingAmount`, D03) are taken over that same confined filter, the one the page reads,
  so a head-office reader narrowed by the top bar adds that branch's fines only. The drivers' Excel
  and print (1.35) page through the same `GET /fleet/violations`. **Since 1.37** only an
  organization-wide holder of `fleetViolation.view` reads the whole ledger this way. Any other
  reader gets the narrow list (the «مجهول» drivers' fines on his cars and the ones he named), with
  no sums, Excel or print on his screen; the statement board (`/fleet/violations/rollup`) and every
  write on the ledger are organization-wide only (rule V and rule O below; «المخالفات» for a branch
  user, after this section).
- **`/fleet/people` (rule P, A5).** Every driver keeps his name, code, status and HR branch, so
  another branch's driver on the reader's rows is still named. His phone, address, governorate and
  hire date are sent only for the drivers inside the `fleetDriver.view` reach, since the drivers
  registry shows those to his own branch only.
- **The dashboard (rule D).** One reach for every card, the narrowest (above). A reader whose
  dashboard keys are all `own` sees empty cards (0 / 0), as his boards are empty; before, he saw the
  company's figures.

**Every route.** Class: CAR / DRV / CARD (confined by that record's branch), ORG (organization-wide
holders only), NO_BRANCH (data that has no branch; unchanged). Rule: R1 list / summary / export
narrowed (a «الفرع» outside the reach → empty); R2 one record (by id or a `vehicleId` query) → 404
outside the reach; R3 write → 404 unless the target is in the write key's reach (creates: the car /
driver / card named); R4 a projection or picker filtered to the reach; D the dashboard (every card
over the narrowest reach of the reader's dashboard keys); P `/fleet/people` (A5: every driver by
name and HR branch, the phone, address, governorate and hire date only inside the reach); O 403
unless organization-wide; N unchanged; V the violations list (1.37): every row to an
organization-wide holder of `fleetViolation.view` (narrowed as R1), and to any other reader only
the «مجهول» drivers' fines on his cars and the ones he named, inside the view key's reach (or
`fleetViolation.nameDriver`'s, when he holds no view); H (1.38) a full write on «السيارات» or
«السائقين»: R3, and 403 unless the key is held organization-wide or its grant reaches the
full-edit branch; L (1.38) a narrow licence write: R3 over `fleetDriver.manage`'s reach and the
narrow key's reach cut to the `fleetDriver.view` reach (each key keeps to its own), and a driver in
a driving seat with no file gets one that carries this one fact. The census spec
(`fleet-scope-census.spec.ts`) holds the same list.

| Route | Guard | Class | Rule | Census |
|---|---|---|---|---|
| `GET /fleet/accidents` | `fleetAccident.view` | CAR | R1 | CONFINED |
| `GET /fleet/accidents/summary` | `fleetAccident.view` | CAR | R1 | CONFINED |
| `GET /fleet/accidents/transfers` | `fleetAccident.view` | CAR | R2 | CONFINED |
| `GET /fleet/accidents/car-balances` | `fleetAccident.view` | CAR | R4 | CONFINED |
| `POST /fleet/accidents` | `fleetAccident.create` | CAR | R3 | CONFINED |
| `PATCH /fleet/accidents/:id` | `fleetAccident.edit` | CAR | R3 | CONFINED |
| `POST /fleet/accidents/:id/status` | `fleetAccident.close` | CAR | R3 | CONFINED |
| `DELETE /fleet/accidents/:id/transfers/:transferId` | `fleetAccident.edit` | CAR | R3 | CONFINED |
| `DELETE /fleet/accidents/:id` | `fleetAccident.delete` | CAR | R3 | CONFINED |
| `GET /fleet/availability` | `fleetAvailability.view` | DRV | R1 | CONFINED |
| `POST /fleet/availability` | `fleetAvailability.record` | DRV | R3 | CONFINED |
| `PATCH /fleet/availability/:id` | `fleetAvailability.edit` | DRV | R3 | CONFINED |
| `DELETE /fleet/availability/:id` | `fleetAvailability.edit` | DRV | R3 | CONFINED |
| `GET /fleet/catalog-items` | any(`fleetVehicle.view`, `fleetMaintenance.view`, `fleetRoster.view`, `fleetViolation.view`, `fleetViolation.nameDriver`, `fleetDriverExtra.view`, `fleetCatalog.manage`,  | NO_BRANCH | N | NO_BRANCH |
| `POST /fleet/catalog-items` | `fleetCatalog.manage` | NO_BRANCH | N | NO_BRANCH |
| `PUT /fleet/catalog-items/order` | `fleetCatalog.manage` | NO_BRANCH | N | NO_BRANCH |
| `PATCH /fleet/catalog-items/:id` | `fleetCatalog.manage` | NO_BRANCH | N | NO_BRANCH |
| `DELETE /fleet/catalog-items/:id` | `fleetCatalog.manage` | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/custody/fund/summary` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/fund/ledger/summary` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/fund/ledger` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/fund/replenish/candidates` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/fund/settle/candidates` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/fund/operations/:id` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `POST /fleet/custody/fund/charge` | `fleetCustody.view` `fleetReceipt.create` | ORG | O | ORG_ONLY |
| `POST /fleet/custody/fund/replenish` | `fleetCustody.view` `fleetReceipt.create` | ORG | O | ORG_ONLY |
| `POST /fleet/custody/fund/settle` | `fleetCustody.view` `fleetReceipt.create` | ORG | O | ORG_ONLY |
| `POST /fleet/custody/fund/operations/:id/transfer` | `fleetCustody.view` `fleetReceipt.create` | ORG | O | ORG_ONLY |
| `POST /fleet/custody/fund/operations/:id/cancel` | `fleetCustody.view` `fleetReceipt.create` | ORG | O | ORG_ONLY |
| `DELETE /fleet/custody/fund/operations/:id` | `fleetCustody.view` `fleetReceipt.delete` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/fund/deleted` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/fund/deleted/:id` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/memos/summary` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/memos/outside` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/memos/candidates` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/memos` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/memos/:id` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `POST /fleet/custody/memos` | `fleetCustody.view` `fleetReceipt.create` | ORG | O | ORG_ONLY |
| `PATCH /fleet/custody/memos/:id` | `fleetCustody.view` `fleetReceipt.edit` | ORG | O | ORG_ONLY |
| `DELETE /fleet/custody/memos/:id` | `fleetCustody.view` `fleetReceipt.delete` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/paper-settings` | `fleetCustody.view` | NO_BRANCH | N | NO_BRANCH |
| `PUT /fleet/custody/paper-settings` | `fleetCustody.view` `fleetReceipt.edit` | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/custody/summary` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/dashboard` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/custody/movements` | `fleetCustody.view` | ORG | O | ORG_ONLY |
| `GET /fleet/dashboard/now` | FLEET_DASHBOARD_KEY any(...anyOf(FLEET_DASHBOARD_NOW_KEYS | CAR+DRV+CARD | D | CONFINED |
| `GET /fleet/dashboard/period` | FLEET_DASHBOARD_KEY any(...anyOf(FLEET_DASHBOARD_PERIOD_KEYS | CAR+DRV+CARD | D | CONFINED |
| `GET /fleet/dealership` | `fleetDealership.view` | CAR | R1 | CONFINED |
| `GET /fleet/dealership/summary` | `fleetDealership.view` | CAR | R1 | CONFINED |
| `GET /fleet/dealership/:id` | `fleetDealership.view` | CAR | R2 | CONFINED |
| `PATCH /fleet/dealership/:id` | `fleetDealership.edit` | CAR | R3 | CONFINED |
| `DELETE /fleet/dealership/:id` | `fleetDealership.delete` | CAR | R3 | CONFINED |
| `GET /fleet/dealership/:id/image` | `fleetDealership.view` | CAR | R2 | CONFINED |
| `POST /fleet/dealership/:id/image` | `fleetDealership.edit` | CAR | R3 | CONFINED |
| `DELETE /fleet/dealership/:id/image` | `fleetDealership.edit` | CAR | R3 | CONFINED |
| `GET /fleet/driver-extras/summary` | `fleetDriverExtra.view` | DRV | R1 | CONFINED |
| `GET /fleet/driver-extras` | `fleetDriverExtra.view` | DRV | R1 | CONFINED |
| `POST /fleet/driver-extras` | `fleetDriverExtra.create` | DRV | R3 | CONFINED |
| `PATCH /fleet/driver-extras/:id` | `fleetDriverExtra.edit` | DRV | R3 | CONFINED |
| `DELETE /fleet/driver-extras/:id` | `fleetDriverExtra.delete` | DRV | R3 | CONFINED |
| `GET /fleet/drivers` | `fleetDriver.view` | DRV | R1 | CONFINED |
| `GET /fleet/drivers/:id` | `fleetDriver.view` | DRV | R2 | CONFINED |
| `POST /fleet/drivers` | `fleetDriver.manage` | DRV | R3·H | CONFINED |
| `PATCH /fleet/drivers/:id` | `fleetDriver.manage` | DRV | R3·H | CONFINED |
| `GET /fleet/drivers/:id/license-image` | `fleetDriver.view` | DRV | R2 | CONFINED |
| `POST /fleet/drivers/:id/license-image` | `fleetDriver.manage` | DRV | R3·H | CONFINED |
| `DELETE /fleet/drivers/:id/license-image` | `fleetDriver.manage` | DRV | R3·H | CONFINED |
| `PATCH /fleet/drivers/employee/:employeeId/license-expiry` | any(`fleetDriver.editLicenseExpiry`, `fleetDriver.manage`) | DRV | L | CONFINED |
| `POST /fleet/drivers/employee/:employeeId/license-image` | any(`fleetDriver.uploadLicenseImage`, `fleetDriver.manage`) | DRV | L | CONFINED |
| `GET /fleet/edit-rights` | any(`fleetVehicle.create`, `.edit`, `.changeStatus`, `.delete`, `fleetDriver.manage`) | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/fixed-roster` | `fleetRoster.view` | CAR | R1 | CONFINED |
| `POST /fleet/fixed-roster` | `fleetRoster.plan` | CAR | R3 | CONFINED |
| `GET /fleet/fuel-cards` | `fleetFuelCard.view` | CARD | R1 | CONFINED |
| `GET /fleet/fuel-cards/summary` | `fleetFuelCard.view` | CARD | R1 | CONFINED |
| `GET /fleet/fuel-cards/movements` | `fleetFuelCard.view` | CARD | R1 | CONFINED |
| `PATCH /fleet/fuel-cards/movements/:id` | any(`fleetFuelCharge.approve`, `fleetFuelCharge.transfer` | CARD | R3 | CONFINED |
| `DELETE /fleet/fuel-cards/movements/:id` | any(`fleetFuelCharge.approve`, `fleetFuelCharge.transfer` | CARD | R3 | CONFINED |
| `POST /fleet/fuel-cards/transfer` | `fleetFuelCharge.transfer` | CARD | R3 | CONFINED |
| `POST /fleet/fuel-cards/transfers` | `fleetFuelCharge.transfer` | CARD | R3 | CONFINED |
| `POST /fleet/fuel-cards/reconcile` | `fleetFuelCharge.view` | ORG | O | ORG_ONLY |
| `POST /fleet/fuel-cards/reconcile/:id/decisions` | `fleetFuelCharge.approve` | ORG | O | ORG_ONLY |
| `POST /fleet/fuel-cards/reconcile/:id/links` | `fleetFuelCard.edit` | ORG | O | ORG_ONLY |
| `POST /fleet/fuel-cards/reconcile/:id/cards` | `fleetFuelCard.create` `fleetFuelCharge.approve` | ORG | O | ORG_ONLY |
| `GET /fleet/fuel-cards/:id` | `fleetFuelCard.view` | CARD | R2 | CONFINED |
| `GET /fleet/fuel-cards/:id/password` | `fleetFuelCard.reveal` | CARD | R2 | CONFINED |
| `POST /fleet/fuel-cards` | `fleetFuelCard.create` | CARD | R3 | CONFINED |
| `PATCH /fleet/fuel-cards/:id` | `fleetFuelCard.edit` | CARD | R3 | CONFINED |
| `DELETE /fleet/fuel-cards/:id` | `fleetFuelCard.delete` | CARD | R3 | CONFINED |
| `GET /fleet/fuel-cards/:id/image` | `fleetFuelCard.reveal` | CARD | R2 | CONFINED |
| `GET /fleet/fuel-cards/:id/image/thumb` | `fleetFuelCard.view` | CARD | R2 | CONFINED |
| `POST /fleet/fuel-cards/:id/image` | `fleetFuelCard.edit` | CARD | R3 | CONFINED |
| `POST /fleet/fuel-cards/:id/image/thumb` | `fleetFuelCard.edit` `fleetFuelCard.reveal` | CARD | R3 | CONFINED |
| `DELETE /fleet/fuel-cards/:id/image` | `fleetFuelCard.edit` | CARD | R3 | CONFINED |
| `PATCH /fleet/fuel-cards/:id/request` | `fleetFuelCharge.request` | CARD | R3 | CONFINED |
| `POST /fleet/fuel-cards/:id/approve` | `fleetFuelCharge.approve` | CARD | R3 | CONFINED |
| `GET /fleet/fuel-cards/number-repair` | `fleetFuelCard.view` | ORG | O | ORG_ONLY |
| `POST /fleet/fuel-cards/number-repair/execute` | `fleetFuelCard.edit` `fleetFuelCharge.approve` | ORG | O | ORG_ONLY |
| `GET /fleet/go-live` | any(`fleetVehicle.create`, `fleetDriver.manage` | ORG | O | ORG_ONLY |
| `GET /fleet/license-expenses/settings` | `fleetLicenseExpense.view` | NO_BRANCH | N | NO_BRANCH |
| `PUT /fleet/license-expenses/settings` | `fleetLicenseExpense.edit` | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/license-expenses/summary` | `fleetLicenseExpense.view` | ORG | O | ORG_ONLY |
| `GET /fleet/license-expenses` | `fleetLicenseExpense.view` | ORG | O | ORG_ONLY |
| `GET /fleet/license-expenses/:id` | `fleetLicenseExpense.view` | ORG | O | ORG_ONLY |
| `POST /fleet/license-expenses` | `fleetLicenseExpense.create` | ORG | O | ORG_ONLY |
| `PATCH /fleet/license-expenses/:id` | `fleetLicenseExpense.edit` | ORG | O | ORG_ONLY |
| `DELETE /fleet/license-expenses/:id` | `fleetLicenseExpense.delete` | ORG | O | ORG_ONLY |
| `GET /fleet/licensing` | `fleetLicensing.view` | CAR | R1 | CONFINED |
| `POST /fleet/licensing/mark` | `fleetLicensing.mark` | CAR | R3 | CONFINED |
| `GET /fleet/maintenance` | `fleetMaintenance.view` | CAR | R1 | CONFINED |
| `GET /fleet/maintenance/alarms` | `fleetMaintenance.view` | CAR | R4 | CONFINED |
| `GET /fleet/maintenance/odometer-bracket` | `fleetMaintenance.view` | CAR | R2 | CONFINED |
| `POST /fleet/maintenance` | `fleetMaintenance.checkIn` | CAR | R3 | CONFINED |
| `POST /fleet/maintenance/:id/check-out` | `fleetMaintenance.checkOut` | CAR | R3 | CONFINED |
| `POST /fleet/maintenance/:id/reopen` | `fleetMaintenance.checkOut` | CAR | R3 | CONFINED |
| `PATCH /fleet/maintenance/:id` | `fleetMaintenance.edit` | CAR | R3 | CONFINED |
| `DELETE /fleet/maintenance/:id` | `fleetMaintenance.delete` | CAR | R3 | CONFINED |
| `GET /fleet/notices/settings/:template` | `fleetNotice.view` | NO_BRANCH | N | NO_BRANCH |
| `PUT /fleet/notices/settings/:template` | `fleetNotice.edit` | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/notices` | `fleetNotice.view` | CAR | R1 | CONFINED |
| `GET /fleet/notices/summary` | `fleetNotice.view` | CAR | R1 | CONFINED |
| `GET /fleet/notices/:id` | `fleetNotice.view` | CAR | R2 | CONFINED |
| `POST /fleet/notices` | `fleetNotice.create` | CAR | R3 | CONFINED |
| `PATCH /fleet/notices/:id` | `fleetNotice.edit` | CAR | R3 | CONFINED |
| `DELETE /fleet/notices/:id` | `fleetNotice.delete` | CAR | R3 | CONFINED |
| `POST /fleet/notices/:id/done` | `fleetNotice.edit` | CAR | R3 | CONFINED |
| `GET /fleet/notices/:id/images/:kind` | `fleetNotice.view` | CAR | R2 | CONFINED |
| `POST /fleet/notices/:id/images/:kind` | `fleetNotice.edit` | CAR | R3 | CONFINED |
| `DELETE /fleet/notices/:id/images/:kind` | `fleetNotice.edit` | CAR | R3 | CONFINED |
| `GET /fleet/odometer` | `fleetOdometer.view` | CAR | R1 | CONFINED |
| `GET /fleet/odometer/summary` | `fleetOdometer.view` | CAR | R1 | CONFINED |
| `GET /fleet/odometer/expected` | `fleetOdometer.view` | CAR | R2 | CONFINED |
| `GET /fleet/odometer/bracket` | `fleetOdometer.view` | CAR | R2 | CONFINED |
| `GET /fleet/odometer/alarms` | `fleetOdometer.view` | CAR | R4 | CONFINED |
| `GET /fleet/odometer/latest-readings` | any(`fleetOdometer.view`, `fleetMaintenance.view` | CAR | R4 | CONFINED |
| `POST /fleet/odometer` | `fleetOdometer.record` | CAR | R3 | CONFINED |
| `PATCH /fleet/odometer/:id` | `fleetOdometer.correct` | CAR | R3 | CONFINED |
| `DELETE /fleet/odometer/:id` | `fleetOdometer.delete` | CAR | R3 | CONFINED |
| `GET /fleet/people` | `fleetDriver.view` | DRV | P | CONFINED |
| `GET /fleet/receipts` | `fleetReceipt.view` | CAR | R1 | CONFINED |
| `GET /fleet/receipts/summary` | `fleetReceipt.view` | CAR | R1 | CONFINED |
| `GET /fleet/receipts/:id` | `fleetReceipt.view` | CAR | R2 | CONFINED |
| `POST /fleet/receipts` | `fleetReceipt.create` | CAR | R3 | CONFINED |
| `PATCH /fleet/receipts/:id` | `fleetReceipt.edit` | CAR | R3 | CONFINED |
| `DELETE /fleet/receipts/:id` | `fleetReceipt.delete` | CAR | R3 | CONFINED |
| `GET /fleet/receipts/:id/image` | `fleetReceipt.view` | CAR | R2 | CONFINED |
| `POST /fleet/receipts/:id/image` | `fleetReceipt.edit` | CAR | R3 | CONFINED |
| `DELETE /fleet/receipts/:id/image` | `fleetReceipt.edit` | CAR | R3 | CONFINED |
| `GET /fleet/roster` | `fleetRoster.view` | CAR | R1 | CONFINED |
| `POST /fleet/roster` | `fleetRoster.plan` | CAR | R3 | CONFINED |
| `PATCH /fleet/settings/values` | `fleetMaintenanceRule.manage` | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/vehicle-contracts/summary` | VIEW | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/vehicle-contracts/suppliers` | VIEW | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/vehicle-contracts` | VIEW | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/vehicle-contracts/:id` | VIEW | NO_BRANCH | N | NO_BRANCH |
| `POST /fleet/vehicle-contracts` | `fleetVehicleContract.create` | NO_BRANCH | N | NO_BRANCH |
| `PATCH /fleet/vehicle-contracts/:id` | `fleetVehicleContract.edit` | NO_BRANCH | N | NO_BRANCH |
| `DELETE /fleet/vehicle-contracts/:id` | `fleetVehicleContract.delete` | NO_BRANCH | N | NO_BRANCH |
| `POST /fleet/vehicle-contracts/:id/deliveries` | `fleetVehicleContract.receive` | NO_BRANCH | N | NO_BRANCH |
| `PATCH /fleet/vehicle-contracts/:id/deliveries/:deliveryId` | `fleetVehicleContract.receive` | NO_BRANCH | N | NO_BRANCH |
| `DELETE /fleet/vehicle-contracts/:id/deliveries/:deliveryId` | `fleetVehicleContract.receive` | NO_BRANCH | N | NO_BRANCH |
| `PUT /fleet/vehicle-contracts/:id/files/order` | `fleetVehicleContract.edit` | NO_BRANCH | N | NO_BRANCH |
| `POST /fleet/vehicle-contracts/:id/files` | any(`fleetVehicleContract.create`, `fleetVehicleContract.edit` | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/vehicle-contracts/:id/files/:fileId` | VIEW | NO_BRANCH | N | NO_BRANCH |
| `DELETE /fleet/vehicle-contracts/:id/files/:fileId` | `fleetVehicleContract.edit` | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/vehicle-types` | any(`fleetVehicle.view`, `fleetCatalog.manage`, `fleetMaintenanceRule.manage`, `fleetVehicleContract.view`,  | NO_BRANCH | N | NO_BRANCH |
| `PUT /fleet/vehicle-types/order` | `fleetMaintenanceRule.manage` | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/vehicle-types/:id` | `fleetVehicle.view` | NO_BRANCH | N | NO_BRANCH |
| `POST /fleet/vehicle-types` | `fleetMaintenanceRule.manage` | NO_BRANCH | N | NO_BRANCH |
| `PATCH /fleet/vehicle-types/:id` | `fleetMaintenanceRule.manage` | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/vehicles` | `fleetVehicle.view` | CAR | R1 | CONFINED |
| `GET /fleet/vehicles/default-branch` | `fleetVehicle.view` | NO_BRANCH | N | NO_BRANCH |
| `GET /fleet/vehicles/:id` | `fleetVehicle.view` | CAR | R2 | CONFINED |
| `POST /fleet/vehicles` | `fleetVehicle.create` | CAR | R3·H | CONFINED |
| `PATCH /fleet/vehicles/:id` | `fleetVehicle.edit` | CAR | R3·H | CONFINED |
| `POST /fleet/vehicles/:id/status` | `fleetVehicle.changeStatus` | CAR | R3·H | CONFINED |
| `DELETE /fleet/vehicles/:id` | `fleetVehicle.delete` | CAR | R3·H | CONFINED |
| `GET /fleet/vehicles/:id/license-image` | `fleetVehicle.view` | CAR | R2 | CONFINED |
| `POST /fleet/vehicles/:id/license-image` | `fleetVehicle.edit` | CAR | R3·H | CONFINED |
| `POST /fleet/vehicles/:id/license-image/fix` | `fleetVehicle.edit` | CAR | R3·H | CONFINED |
| `DELETE /fleet/vehicles/:id/license-image` | `fleetVehicle.edit` | CAR | R3·H | CONFINED |
| `GET /fleet/violations` | any(`fleetViolation.view`, `fleetViolation.nameDriver`) | CAR | V | CONFINED |
| `GET /fleet/violations/rollup` | `fleetViolation.view` | ORG | O | ORG_ONLY |
| `POST /fleet/violations/vehicle` | `fleetViolation.record` | ORG | O | ORG_ONLY |
| `POST /fleet/violations/driver` | `fleetViolation.record` | ORG | O | ORG_ONLY |
| `POST /fleet/violations/driver/batch` | `fleetViolation.record` | ORG | O | ORG_ONLY |
| `PATCH /fleet/violations/move` | `fleetViolation.edit` | ORG | O | ORG_ONLY |
| `PATCH /fleet/violations/collected` | `fleetViolation.collect` | ORG | O | ORG_ONLY |
| `PATCH /fleet/violations/:id/collected` | `fleetViolation.collect` | ORG | O | ORG_ONLY |
| `GET /fleet/violations/:id/driver-choices` | `fleetViolation.nameDriver` | CAR | R2 | CONFINED |
| `PATCH /fleet/violations/:id/driver` | `fleetViolation.nameDriver` | CAR | R3 | CONFINED |
| `PUT /fleet/violations/grievance` | `fleetViolation.grievance` | ORG | O | ORG_ONLY |
| `PATCH /fleet/violations/:id` | `fleetViolation.edit` | ORG | O | ORG_ONLY |
| `DELETE /fleet/violations/:id` | `fleetViolation.delete` | ORG | O | ORG_ONLY |

Counts: 193 routes — 112 CONFINED (72 CAR, 19 CARD, 19 DRV, 2 dashboard), 48 ORG_ONLY, 33 NO_BRANCH.
Revision 1.36 counted 187 — 117 / 38 / 32. In 1.37 the statement board and nine writes of
«المخالفات» moved to ORG_ONLY, and the two «حدد السائق» routes were added as CONFINED (189 — 109 /
48 / 32). The car licence wand, `POST /fleet/vehicles/:id/license-image/fix`, came next as CONFINED
(190 — 110 / 48 / 32). In 1.38 the two narrow licence routes were added as CONFINED and `GET /fleet/edit-rights`
as NO_BRANCH (the caller's own rights, from his grants and one company setting; no record). The eleven
full writes of «السيارات» and «السائقين» stay CONFINED and carry rule H on top (the census's
`FULL_EDIT` overlay).
`PATCH /fleet/settings/values` (1.34) is NO_BRANCH: «إعدادات الحركة»'s values are the company's, and
a holder of the screen's key edits them at any scope («صلاحية الصفحة نفسها تكفي»).
The vehicles, licensing, roster and fixed-roster routes were already confined; they moved from
`scopeSelector` to `fleetScope` and kept their answers (the department-copy reader now reads his
whole branch, A6).

**The census (`apps/api/src/modules/fleet/fleet-scope-census.spec.ts`).** It reads the REAL
routers (`fleetModule.routes`, nested routers included), with `authorize` / `authorizeAny` replaced
by stand-ins that carry their keys, and holds every route in exactly one of `CONFINED`, `ORG_ONLY`
and `NO_BRANCH`, each with its reason (the table above is the same list). A CONFINED handler must
hand the caller on (`authContext(req)`) to a `fleet-reach.ts` helper for one of its own route's
keys; an ORG_ONLY route carries exactly one `fleetOrgWideOnly` guard, after its `authorize`, asking
every key the route asks; no other route carries one; no Fleet controller, router or dashboard file
calls `scopeSelector(`; every Fleet file authorizer but the supply contracts' asks the branch
helpers. Each check is a named function, and a block of counter-examples proves each one refuses
what it must: a route dropped from its list, the notices list stripped of its reach calls, a
handler that asks no helper or another screen's key, an org-wide guard taken away, doubled,
narrowed, loosened or put before `authorize`, a stray guard, a `scopeSelector(` call, a file
authorizer with no branch helper. Breaking the real code by hand (the notices list without its
reach call, the reconcile route without its guard, one route removed from the lists) failed the
census each time. Since 1.38 one overlay sits over CONFINED: `FULL_EDIT`, the eleven full writes of
«السيارات» and «السائقين» (rule H). Each is also CONFINED. Each carries exactly one
`fleetFullEditOnly` guard, on the route's one key, after its `authorize`. No other route carries
one. The list is derived as well as written: it must equal the mounted routes gated by a single key
of `FLEET_FULL_EDIT_KEYS` (plain `authorize`), so a new car or driver write fails until it is
listed. The two narrow routes are pinned to their `authorizeAny` pair, and the car and driver file
authorizers must ask `fleetEditsFullyNow(` for a write.

**The specs that pin it.**

- `apps/api/src/modules/fleet/fleet-reach.spec.ts` — the helper: every grant shape, A6 (a copy
  beside a branch grant of the same key, the home branch beside a copy elsewhere), the top bar
  inside the reach, the union over held keys, the narrowed «الفرع», the CAR / DRV / CARD checks
  (404 outside, a write asking the write key) and the company-wide guard.
- `apps/api/tests/integration/helpers/fleet-confinement-world.ts` — fixtures of every Fleet
  record kind in two branches, read and written by five readers: organization-wide, one branch, a
  department copy (a delegation, production's shape), a department role, and a branch role at home
  beside a copy elsewhere; the organization-wide reader also reads with the top bar set. Beside
  them, what only an organization-wide reader may see: a card on no car, and a fine committed on
  one branch's car and carried onto the other's statement.
- `apps/api/tests/integration/fleet-branch-confinement-reads.spec.ts` — every newly confined read:
  outside the reach a record answers 404 with a missing id's body; a «الفرع» outside the reach is an
  empty page. The owner's report is pinned: on «السائقون» a one-branch reader sees his branch only,
  and a head-office reader with the top bar set sees the same rows. On «المخالفات» (since 1.37) a
  reader who is not organization-wide sees only his branch's «مجهول» drivers' fine (the world has
  one per branch), and the head office with the top bar set sees that branch's whole ledger. The
  sums over the world's invented fines: 545 for the head office, 250 with the top bar on one
  branch, 20 for the one-branch and the department-copy readers (their «مجهول» fine), and 0 for a
  «الفرع» outside the reach. The menu: the organization-wide reader (top bar set or not) gets the
  four company-wide rows; the branch, department-copy, department-role and mixed readers, holding
  the same keys, get exactly the company's Fleet rows less those four.
- `apps/api/tests/integration/fleet-branch-confinement-writes.spec.ts` — the 51 newly confined
  writes (404 and nothing written, to any Fleet collection or the files, at another branch's record;
  success at one's own), the registry / licensing / roster writes, 400 `OUT_OF_REACH`, writes that
  name a second car, card or driver of another branch, the top bar narrowing a head-office writer,
  and the 48 ORG_ONLY routes (403 unless organization-wide). 1.36 counted 59 and 38: since 1.37
  nine violations writes are ORG_ONLY, and «حدد السائق» is the one confined violations write. Since
  1.38 the world's full-edit branch is A (`fullEditBranch(side)` in the helper), and the
  department-copy writer's rows on «السيارات» and «السائقين» run with B as the full-edit branch, so
  they still pin the branch rule; `fleet-home-branch-edit.spec.ts` pins rule H.
- `apps/api/tests/integration/fleet-dashboard.spec.ts` — an `own` reader's empty cards; a
  branch-level holder of the custody and licence-expense keys gets no custody-fund or licence-spend
  section.
- The menu's rule: `apps/api/src/platform/me/effective-applications.spec.ts` (a declared row for an
  organization-wide holder only, at every lower scope hidden, the same key's other rows kept, a
  shared row's keys asked at organization scope too); `module-registry.spec.ts` (a declared row
  outside `/<id>` fails the boot); the census (the manifest declares `FLEET_ORG_WIDE_SCREENS`; each
  is a Fleet menu row whose key an ORG_ONLY route guards company-wide).
- Web: `apps/web/src/modules/fleet/lib/reader-branches.spec.ts` (the browser's reach) and
  `apps/web/src/modules/fleet/fleet-branch-reach.spec.tsx` (the boards' filter for five readers and
  a census of the boards, the driver pickers, the vehicle form's branches, `RequireOrgWide` and a
  census of its 15 routes, each under one of `FLEET_ORG_WIDE_SCREENS` and every one of those behind
  it, the company-wide links, the drivers' report press reading the board's own params). The
  boards are mounted with `MultiSelect` standing in as the values it is handed, so each of the 12
  boards' «الفرع» is read for what it offers — every active branch to the company, exactly his two
  to a two-branch reader or a department copy in two — and «إنذارات الصيانة» for the two keys'
  union; the dashboard is mounted for a holder of `fleetFuelCharge.view` below organization scope
  (no reconcile link), and the fund's write buttons for a branch-level `fleetReceipt.create` (none).

**Web.** `apps/web/src/modules/fleet/lib/reader-branches.ts` decides what the screens OFFER; the
server still decides every row.

- **The browser's reach.** `readerBranchesFor(me, key, active)` is `null` for an organization grant
  (every branch), else the branches the grant reaches (home + `MeDto.branchIds`; a department grant
  the branches listed, or home), `[]` for `own`, `section` or a key not held, with the top bar's
  branch folded in as the server folds it. Beside it: `readerBranchesForAny` (the union over held
  keys), `dashboardBranchesFor` (the narrowest, as `dashboardBranches`), `holdsOrgWide`,
  `dashboardPermits`, and the hooks in `lib/use-reader-branches.ts` (`useReaderBranches`,
  `useFleetBranchFilter`, `useDashboardBranches`, `useCanOrgWide`, `useDashboardCan`).
- **«الفرع» on the 12 boards** — «السيارات», «السائقون», «حوادث السيارات», «التوكيل»,
  «بطاقات الوقود», «شحن الكروت», «صيانة السيارات», «إنذارات الصيانة», «الإخطارات»,
  «عدادات السيارات», «خصم الإيصالات» and «مخالفات السيارات»: `useFleetBranchFilter` offers only the reader's branches (`BranchFilterSelect`'s
  `offered`) and hides the filter when he has one; a remembered or linked pick outside the reach is
  dropped, since with the filter hidden nothing would be left to clear it. «إنذارات الصيانة» takes
  the union of the workshop's and the odometer's keys, as the server answers the alarms over
  `ODOMETER_OR_WORKSHOP_KEYS` whichever door they are read through.
- **The driver pickers** (`usePickableDrivers` in `components/EmployeeName.tsx`, used by
  `DriverPickerFilter`, `DriverPerson`'s picker and name box, and `EmployeeSearchPicker`) offer the
  drivers whose HR branch is in the `fleetDriver.view` reach. The name map and the roster pool are
  unchanged (A5).
- **The vehicle form** (`VehicleFormDialog`) offers the active branches inside the
  `fleetVehicle.create` / `.edit` reach, plus the edited car's own branch, and preselects the branch
  when only one is allowed.
- **Company-wide tools** (A2): `components/RequireOrgWide.tsx` shows the forbidden page at once on
  15 routes (the licence expenses and their editor, the fuel-sheet reconcile and its card-number
  repair, every custody page and «مصروفات العهدة») unless every key it names is held
  organization-wide, rather than a screen whose every read the server refuses. The links and
  actions into them (`ReceiptMemoChip`, `GoLiveNotice`, `CustodyDashboardFund`,
  `CustodyOperationDrawer`, the licence-expense pages) ask `useCanOrgWide`, and so do the
  dashboard's: «مطابقة أرصدة الكروت» in «روابط سريعة» and at the foot of the fuel-sheet card (a
  branch holder of `fleetFuelCharge.view` keeps the figures, never the link), and the custody
  period's spend, which opens the custody receipts instead of «مصروفات العهدة» for a reader who
  does not hold `fleetCustody.view` organization-wide. Inside the tools, a write whose ORG_ONLY route
  asks a second key asks that key organization-wide too: the fund's charge, replenish, settle, hold
  and delete, the memos' create, edit and delete and their «إنشاء مذكرة» links, the reconcile's
  decisions, links and added cards, the licence expenses' create, edit and delete. The licence
  expenses' «إعداد النماذج», whose settings route carries no branch (NO_BRANCH), keeps the key at
  any scope.
- **The menu** (A2, 2026-12-21). The sidebar, the launchpad and the command palette all draw
  `GET /platform/me/applications`, so the server decides it. Four Fleet rows open a company-wide
  tool: «العهدة» (`/fleet/custody`), «مصروفات العهدة» (`/fleet/custody-expenses`), «مصروفات التراخيص»
  (`/fleet/license-expenses`) and «مطابقة أرصدة الكروت» (`/fleet/fuel-cards/reconcile`) — every
  read behind them is an ORG_ONLY route; the go-live log, the one other ORG_ONLY screen, has no row.
  They are `FLEET_ORG_WIDE_SCREENS` (contracts), which the Fleet manifest declares as
  `orgWideScreens`. The platform's resolver (`apps/api/src/platform/me/effective-applications.ts`)
  lists a declared row only to a reader holding one of the keys that open it (the row's own, or a
  hub's or shared row's) at `organization` scope — the reading `fleetOrgWideOnly` gives its routes;
  every other row still ignores scope. So a branch, department-copy, department-role or `own`
  holder of `fleetCustody.view` no longer sees «العهدة» and «مصروفات العهدة», and keeps every other
  row his keys open; the top bar changes nothing (the grant's scope does). No platform code names
  Fleet: a module declares its own rows, each under `/<id>` (the manifest check), and the web
  filters nothing of its own.
- **Header figures.** `FleetDashboardPage` draws a section by `useDashboardCan`, and the
  «السائقون» header counts over `useDashboardBranches` (the narrowest rule).

**Known limits.**

- The browser knows one reach for every key (`MeDto.branchIds`), so a reader whose keys reach
  different branches is offered the account's branches in «الفرع»; the server still answers each
  key's own reach, so an extra branch offered reads an empty page, never another branch's rows.
- A record with no car is invisible to a branch reader by design (A2).
- A sub-page of a company-wide screen reached by an old link or a bookmark (`/fleet/custody/log`,
  `/fleet/license-expenses/new`, …) still shows the forbidden page to a branch holder; only the menu
  rows are hidden.
- The custody papers' set-up page is behind `RequireOrgWide` with the rest of the custody pages,
  while its server routes (`/fleet/custody/paper-settings`) carry no branch (NO_BRANCH).
- `GoLiveRunsPanel` is mounted nowhere today, so `GoLiveNotice`'s org-wide check has no visible
  effect yet.

### «المخالفات» for a branch user: the «مجهول» fines and «حدد السائق» (2026-12-21)

**The owner's words.** 2026-12-14, decisions B1–B6, made for this screen: «مخالفات السائقين المجهول
بس او اللى كان مجهول وهو عدله وميقدرش يعمل اى اكشن غير انه يغير اسمه السواق من مجهول لاى اسم»; the
drivers he may pick are his branch's drivers only; and «أيوه اديها» (give the new key to the
branch users the owner named). 2026-12-21, on a picture of the violations screen as a one-branch user: «اولا انا مش
عاوز المبلغ يكون تحت الفلاتر يكونوا كلهم صف واحد. ثانيا انا مخالفات السيارات متظهرش لو ليه فرع او
فرعين لازم اللى تظهر عند يكون الشركة كلها + مخالفات السواقيين اللى هتظهر على حسب المخالفة على
عربيه معها فى الفرع ولا لا ولما يظهر السواقيين يظهر اللى مجهول بس وهو يعين عليه سواق». Later the
same day, on pictures of his own screen: «متغيرش شكل نوع المخالفات دى ف الجدول سيبها زى ما هى» and
«وخلى شكل الفلاتر زى ما هى».

**Before.** Revision 1.36 confined «المخالفات» like any board: a branch reader saw both halves for
his branch, with the totals, the Excel, the print and every write his keys allowed.

**Decisions (binding), as built in revision 1.37.**

- **B1 — the key `fleetViolation.nameDriver`** («تحديد سائق المخالفة المجهولة», "Name the driver of
  an unknown violation"), declared with the violation keys in
  `apps/api/src/modules/fleet/fleet.module.ts`. An organization-wide reader of the ledger who also
  holds it gets the same «حدد السائق» button on the «مجهول» rows.
- **R2 — two modes.** FULL, today's screen with both halves, is for an organization-wide holder of
  `fleetViolation.view` only. Anyone else who opens the page is NARROW: his `fleetViolation.view`
  reaches a branch (a department grant counts as its branch, A6), or he holds no view but holds
  `fleetViolation.nameDriver`. This is Part A's test of organization-wide: on the server
  `ctx.permissions['fleetViolation.view'] === 'organization'`, the reading `fleetOrgWideOnly`
  gives; on the web `useCanOrgWide()('fleetViolation.view')`. The narrow list's reach is the view
  key's, or the nameDriver key's when his view reaches no branch: he holds none, or holds it at
  `own` or `section` scope, which Fleet reads as no branch (`fleet-reach.ts`). Such a reader is a
  nameDriver-only reader, so he sees the fines his key lets him name.
- **R3, B1 — the narrow rows.** Drivers' fines only (`kind: 'driver'`), on a car in the reach by
  placement (`homeVehicleId ?? vehicleId`, A1), that are «مجهول» or that HE named
  (`driverNamedBy` = him). «مجهول» is `isUnknownFleetDriver`: no employee, and the word «مجهول» or
  no name at all. «اسم غير مربوط» (a name the old book wrote that HR has no employee for) is not
  unknown. One repository clause, `unknownDriverClause()`, serves the register's «مجهول» filter,
  the narrow list and the naming write, so the three cannot disagree. A fine he names leaves the
  «مجهول» state and stays on his list, tagged «حددته أنت»; a fine anyone else named leaves it.
- **R4 — the server enforces it.** `GET /fleet/violations` opens on
  `authorizeAny(fleetViolation.view, fleetViolation.nameDriver)`. For a narrow reader the service
  ANDs the narrow clause onto whatever the query asks (`narrowFor`), so a client filter can only
  narrow it further. Every other violations route is company-wide: `fleetOrgWideOnly` after its
  `authorize`, on the same key — the statement board (`/rollup`), the three records (vehicle,
  driver, driver batch), the move, both «collected» writes, the grievance, the full edit
  (`PATCH /:id`) and the delete. A branch holder gets 403, as on any ORG_ONLY route.
- **B2 — two stored fields** on the fine: `driverNamedBy` and `driverNamedAt` (§2.9). Default
  `null`, no backfill. Only the naming sets them. A full edit that changes the driver, or sets
  «مجهول», clears them; an edit that leaves the driver keeps them.
- **B3 — the naming.** `PATCH /fleet/violations/:id/driver` with `{ driverEmployeeId, version }`,
  under `fleetViolation.nameDriver` at any scope, inside its reach:
  - «مجهول» → named, once. Never back to «مجهول», and no other field: `driverName` stays as the
    book wrote it, and the money, the car, the dates and `collected` are not touched.
  - The driver must be one of the drivers of the CAR's branch: the car is
    `homeVehicleId ?? vehicleId`, the driver's branch is his HR branch, and current or departed
    drivers count.
  - 404, with a missing id's body, when the fine is missing, a company (statement) row, on no car,
    or its car is outside the key's reach. 409 `STALE_DOCUMENT` when the version sent is not the
    one read, or when it is no longer «مجهول» at this version: the update's own filter asks
    "still unknown, this version", so the database decides at write time. The first check ties the
    write to the version whose car and branch were just checked: a newer version could be the same
    fine after an edit moved it to another branch's car. 400 `VALIDATION_FAILED` with the detail `DRIVER_OUTSIDE_BRANCH` for a
    driver outside the car's branch.
  - Audited as a `fleet.violation` update; the snapshot carries the two new fields. No domain event.
  - Realtime: two signals with the car's branch (`violations/violation-signals.ts`):
    `fleet.violationNaming` (permission `fleetViolation.nameDriver`, new in the registry) and the
    list's own `fleet.violation`, so the branch's other boards refresh. The audit row also signals
    the organization room.
  - `GET /fleet/violations/:id/driver-choices` lists the drivers of the car's branch (id, code,
    Arabic name, `exited`), with the same 404s. It does not ask whether the fine is still
    «مجهول»: a fine named a moment ago still opens, and the naming answers 409.
- **B4 — old-book (go-live) fines and collected fines can be named.** A fine on no car cannot: no
  branch owns it (A2), so there is no button and the routes answer 404.
- **B5, R3 — the narrow screen** (`pages/ViolationsPage.tsx`,
  `components/DriverViolationsPanel.tsx`):
  - The company half «مخالفات تتحملها الشركة» is not rendered, nor its detail layer and the edit,
    grievance and delete dialogs. The drivers' half takes the full width
    (`data-violations-mode="narrow"`).
  - Read-only rows with a «الحالة» column («محصَّلة» or «قائمة», the filter's own words). No totals
    footer, no print, no Excel, no counting bar, no tick, no drag, no actions column.
  - The filters stay, the same set on one row. The code filter's «الشركة (n)» button, which takes
    the company half's chosen cars, is not shown. The code filter offers the registry only to a
    holder of `fleetVehicle.view`; without it, the codes on the board.
  - «حدد السائق» for holders of `fleetViolation.nameDriver`, in both modes, on the rows the list
    marks `canNameDriver` (`FleetViolationDto`). The server sets it with the naming route's own
    test (`nameableOf`, one read of the page's cars' branches): a «مجهول» driver fine whose car has
    a branch inside his nameDriver reach. So a full reader whose key reaches one branch gets the
    button on that branch's fines only, and no button leads to a 404. It opens a small dialog headed «تحديد السائق»: choose a driver («التالي»), then
    confirm («رجوع» / «تأكيد»). A 409 says the fine was named already and shuts «تأكيد»; a 400
    `DRIVER_OUTSIDE_BRANCH` says so and goes back to the list. Every new element reuses a look the
    screen already has; the violation-type pills and the filter bar are unchanged.
  - «حددته أنت» on the rows he named, with the driver's name and code from the row itself
    (`namedDriver`, filled on `namedByMe` rows only, since he may not hold `fleetDriver.view`).
- **Who opens the page.** `FLEET_VIOLATION_READ_KEYS` (contracts, `view` | `nameDriver`) is the
  one list for the endpoint's `authorizeAny`, the page guard's `anyOf` and the sidebar row, which
  is a shared navigation row (`SHARED_NAVIGATION_ROWS`). `GET /fleet/catalog-items` opens to
  `fleetViolation.nameDriver` too (the violation types), and the web's `OPERATION_READERS`
  (`lib/vehicle-set-params.ts`) mirrors it.
- **R1 — one filter row, the look unchanged.** The owner's later words («وخلى شكل الفلاتر زى ما
  هى») keep the bar as it is: the same `FilterBar`, fields, floors (`CELL`, `YEAR_CELL`) and
  type pills. Measured at 1920×1080 in Arabic (Playwright, mocked API, invented data): side by
  side with no period chip, the inner bar is 832 px and one row; the drivers' half alone (the real
  narrow screen) is 1740 px and one row, with or without the period chip; nothing overflows.
  Side by side with a period chip chosen, the bar still wraps to a second line, as before 1.37.
  The comment on the bar in `DriverViolationsPanel.tsx` gains one sentence on the narrow width.
- **R5 — every web caller of a violations route, for a branch reader.** A caller that would now
  meet a 403 is hidden for him (`useCanOrgWide`), never left broken:

  | Route | Caller | A branch reader now |
  |---|---|---|
  | `GET /fleet/violations` | drivers' half (`useViolationsPages`) | the narrow rows (server) |
  | `GET /fleet/violations` | drivers' print and Excel | hidden; never called |
  | `GET /fleet/violations` | company detail layer | not mounted |
  | `GET /fleet/violations` | driver profile notes (`DriverProfilePage`) | asked only organization-wide; no request |
  | `GET /fleet/violations/rollup` | company half | not mounted |
  | `GET /fleet/violations/rollup` | vehicle record count (`VehicleDetailPage`) | asked only organization-wide; the «المخالفات» link stays |
  | the nine writes | both halves, the layer, the dialogs, the counting bar | not mounted, hidden or off |
  | `PATCH /:id/driver`, `GET /:id/driver-choices` | the naming dialog | «حدد السائق», nameDriver holders |
  | `GET /fleet/catalog-items` | the type filter and names | open to nameDriver |
  | `GET /fleet/vehicles` | the code filter | asked only with `fleetVehicle.view` |
  | the dashboard's own routes | the Fleet dashboard | unchanged (not part of this request) |

  In full mode every write asks its key organization-wide (`orgWide(k)` in the page, the company
  half and its layer), so an organization-wide reader with a branch-scope write grant meets no 403
  either.
- **B6 — the one-off grant.** `apps/api/src/modules/fleet/go-live/violation-name-driver-grants.ts`,
  started by the api only (`apps/api/src/server.ts`, after HR's status-officer grants), on Fleet's
  run lease with the mark `go-live:violation-name-driver-grants:v1`. It looks for the roles that
  grant `fleetOdometer.view`, take grants alongside (never `super-admin`, `platform-admin` or an
  HR-only derivative), and have at least one ACTIVE assignment at BRANCH scope over named branches
  and none at organization scope or over every branch. Production could not be inspected, and the
  owner expects exactly one such role, so it is conservative:
  - more than one match: HOLD. Nothing changes; the run row records
    `{ held: true, matchedRoles, rolesChanged: 0 }`;
  - no match: nothing changes; `{ matchedRoles: 0, rolesChanged: 0 }`;
  - exactly one: that role gains `fleetViolation.nameDriver` and nothing else (no organization-wide
    role, no delegation); `{ matchedRoles: 1, rolesChanged, holders }`. The role change is audited
    under the seeding admin.
  - No seeded admin: a `no-admin` refusal, not claimed, and the next boot tries again. An error:
    `reason: 'error'`, and the next boot retries after the lease.
  - The row holds counts only, never a name. A held run is finished: retrying is a new mark, or the
    key is given by hand on the roles screen. The RBAC service gained what it needed, all additive:
    `grantAlongside`'s `onlyRoleIds` and `delegatedGrants: false`, an `actor` on
    `afterGrantsAlongside`, `rolesHoldingWithAssignmentsInForce` and `holderCountForRole`. The
    expected first boot and the checks are in `docs/09-guides/railway-deployment.md` §4b.

**The specs that pin it.**

- `apps/api/src/modules/fleet/fleet-scope-census.spec.ts` — 189 routes: 109 CONFINED, 48 ORG_ONLY,
  32 NO_BRANCH; the two naming routes CONFINED, the board and nine writes ORG_ONLY.
- `apps/api/src/modules/fleet/violations/violation-naming.spec.ts` and
  `apps/api/src/modules/fleet/go-live/violation-name-driver-grants.spec.ts` — the pure rules (the
  choices, the names, the role selection); `apps/api/src/platform/rbac/grant-alongside.spec.ts` —
  `onlyRoleIds`.
- `apps/api/tests/integration/fleet-violation-naming.spec.ts` — the organization-wide reader
  unchanged; the narrow list for the branch, department-copy, nameDriver-only and `own`-scope view
  readers; `canNameDriver` for an organization-wide namer, a full reader whose key is one
  branch's, and narrow readers; the ten
  routes 403 below organization scope; the choices; every answer of the naming (404, 400, 409,
  once, audited, a fine another user named, a department grant, a carried fine, old-book and
  collected fines); a full edit forgetting who named it.
- `apps/api/tests/integration/fleet-go-live-violation-name-driver-grants.spec.ts` — no admin, two
  roles (HOLD), one role, organization-wide roles and delegations untouched, the audit actor, once.
- `fleet-branch-confinement-reads.spec.ts` and `-writes.spec.ts` (Part A's, updated above).
- Web: `apps/web/src/modules/fleet/fleet-violations-split.spec.tsx` (narrow and full modes, the
  bar's look), `fleet-violation-naming.spec.tsx` (the dialog),
  `fleet-vehicle-history-links.spec.tsx` and `fleet-branch-reach.spec.tsx` (the vehicle count and
  the driver notes for a branch reader).

**Open questions and known limits** (each took the option that changes least):

- A narrow reader's `meta.totalAmount` and `meta.outstandingAmount` are still computed, over his
  narrow rows, and not shown.
- «الفرع» for a nameDriver-only reader of several branches is not drawn, because the page keeps the
  view key for that filter; the server still confines him.
- A naming sends `fleet.violation` twice: once from the audit row (organization room) and once with
  the car's branch.
- HOLD is final for mark v1. The role grant commits before the run row is finished: after a crash
  between the two, the retry finds the role holding the key, records `rolesChanged: 0`, and the
  first attempt's audit row is not written.
- The dashboard's links into «المخالفات» land a branch reader on the narrow list, whose rows will
  not match the dashboard's figure. The dashboard is unchanged (R5).
- The driver profile's notes leave out the fines for a narrow reader rather than show a part of
  them. The vehicle record keeps its «المخالفات» link without the count.
- In full mode, an organization-wide reader of the ledger without an organization-wide record key
  still sees the counting bar with «حفظ» shut, as before.

### «السيارات» and «السائقين» for a branch user: no edits, only the licence date and picture (2026-12-22)

**The owner's words.** 2026-12-22, on a picture of «السائقين» as a branch user (the columns
«تاريخ انتهاء الرخصة», «صورة رخصة السائق» and «الإجراءات», which showed only the eye): «عاوز
ميعرفش يعدل على اى حاجه فى شاشة السيارات و يقدر يرفع صورة رخصه بس لسواق او يعدل تاريخ انتهاء
الرخصه», then «الكلام دا على اى حد مفتوحله فرع او اتنين بس مش مهندسين او الشركة كلها فهمت ؟». His
answers: a user whose branches include «المهندسين» and another branch → «كل فروعه» (he edits in full
on all of them); which screens → «السيارات والسائقين»; who gives the two new keys → «التحديث يديهم»
(a one-off boot step). The licence rules he set on 2026-12-14 still hold: the picture is uploaded or
replaced, with a confirm step before a replace, and never deleted by such a user; a driver of his
branch with no Fleet file yet may get one that carries only the date or only the picture; the date
is never emptied. The car licence picture key planned then (`fleetVehicle.uploadLicenseImage`) is
dropped: nothing on «السيارات» is editable for such a user. Licence pictures inside «الإخطارات» are
not part of this.

**Before.** Since 1.36 every write on «السيارات» and «السائقين» was open to any holder of its key,
inside the branches the key reaches. A branch user who held `fleetVehicle.edit` edited his
branch's cars in full. The driver's licence date and picture rode `fleetDriver.manage`, the whole
driver file: there was no key for one of them alone.

**Decisions (binding), as built in revision 1.38.**

- **C1 — the full-edit branch, by name.** A new organization setting,
  `fleet.edit.fullEditBranchName` (`FleetSettingKeys.FullEditBranchName`, default «المهندسين»,
  1 to 120 characters), names it. It is read on every request through the settings cache and
  matched against live branch data, Arabic or English name, active branches only, as
  `VehicleService.defaultBranch()` reads `fleet.vehicle.defaultBranchName`. It is a setting of its
  own: the default branch only preselects the new-car form. A name that matches no active branch
  exempts nobody, and then only organization-wide holders edit. Nothing is logged about it. It is
  saved on «إعدادات الحركة» like the other values, but only by an organization-wide holder of
  `fleetMaintenanceRule.manage`: a branch holder of that key could otherwise rename it to his own
  branch and lift his own restriction. `PATCH /fleet/settings/values` answers anyone else 403 for
  this one key, with a `fleetMaintenanceRule.manage@organization` denial row, and saves nothing;
  every other value keeps the key at any scope (`FLEET_ORG_WIDE_SETTINGS` in
  `settings/fleet-settings.service.ts`). The guard lives in `apps/api/src/modules/fleet/fleet-full-edit.ts` (`fleetHomeBranchId`,
  `fleetEditsFully`, `fleetEditsFullyNow`, `fleetFullEditOnly`), not in `fleet-reach.ts`, because
  it confines nothing.
- **C2 — the restricted writer.** For each full-write key (`FLEET_FULL_EDIT_KEYS`:
  `fleetVehicle.create`, `.edit`, `.changeStatus`, `.delete`, `fleetDriver.manage`), the holder is
  a FULL writer when he holds the key organization-wide, or when his grant reaches the full-edit
  branch (`fleetGrantReaches` in `fleet-reach.ts`). The grant is read before the top bar narrows
  it, so a user whose branches include the full-edit branch edits in full on all of them, whatever
  the top bar shows («كل فروعه»). A department grant counts as its branch (A6). An `own` or
  `section` grant reaches no branch in Fleet, so its holder is restricted. Anyone else who holds
  the key is RESTRICTED. A full writer keeps today's answers, still inside his reach (Part A).
- **C3 — «السيارات» (rule H).** `POST /fleet/vehicles`, `PATCH /fleet/vehicles/:id`,
  `POST /fleet/vehicles/:id/status`, `DELETE /fleet/vehicles/:id`, and the car licence picture's
  `POST` and `DELETE /fleet/vehicles/:id/license-image` and its wand
  (`POST /fleet/vehicles/:id/license-image/fix`) answer 403 to a restricted writer.
  `fleetFullEditOnly(key)` runs after `authorize(key)` and before multer, so a refused upload is
  never read, and writes the same `permissionDenied` audit row `authorize` writes, naming
  `<key>@fullEdit`. The vehicle file authorizer refuses him a write too. Reads are unchanged. The
  vehicle profile's other tabs (odometer, workshop, accidents, violations, roster) belong to other
  screens and keep their own keys.
- **C4 — «السائقين» (rule H).** `POST /fleet/drivers`, `PATCH /fleet/drivers/:id`, and the full
  licence picture's `POST` and `DELETE /fleet/drivers/:id/license-image` answer 403 to a
  restricted `fleetDriver.manage` holder, with the same audit row. The driver file authorizer
  refuses him a write too. The availability record, extra shifts and every other screen are
  unchanged.
- **C5 — two keys** in the drivers' group of `apps/api/src/modules/fleet/fleet.module.ts`, page
  `fleet.drivers`: `fleetDriver.editLicenseExpiry` («تعديل تاريخ انتهاء رخصة السائق», "Edit a
  driver's licence expiry date") and `fleetDriver.uploadLicenseImage` («رفع صورة رخصة السائق أو
  تغييرها», "Upload or replace a driver's licence picture"). Each opens its own narrow route, and
  so does `fleetDriver.manage`, restricted or not (`authorizeAny`; `FLEET_LICENCE_EXPIRY_KEYS`,
  `FLEET_LICENCE_IMAGE_KEYS` in `packages/contracts/src/modules/fleet-driver-licence.ts`).
- **C6 — the two narrow routes (rule L)**, by the EMPLOYEE, so a row of «السائقين» with no file is
  reached the same way as one with:
  - `PATCH /fleet/drivers/employee/:employeeId/license-expiry`, body
    `{ licenseExpiresAt, version }` (strict). The date is one calendar day from 2000-01-01 to 20
    years from today (Cairo), both included, read when the body is parsed. `null`, `''`, `0`,
    `true` and text that is not a day are 400: the day schema never hands them to
    `z.coerce.date()`, which would turn `null` into 1970-01-01. `version` is the file the client
    read, and `null` means «no file yet». A stale version is 409, and so is `null` when a file
    exists, or a number when none does. Audited as the full edit's `update` row. No domain event,
    as no profile edit emits one.
  - `POST /fleet/drivers/employee/:employeeId/license-image` (multipart `file`, and the text field
    `version`: the file the client read, empty for «no file yet»). It uploads, or replaces: a new
    version of the same file, the old one kept in the file's history. There is no narrow delete. A
    stale `version` is 409, as on the date route, so a picture someone put there since the screen
    was read is never replaced without the screen's confirm step; a missing or malformed field is
    400. A wrong type or a picture over the limit is 422 (`FILE_TYPE_NOT_ALLOWED`,
    `FILE_TOO_LARGE`), the full route's own answers, checked before any file is opened
    (`fileService.assertAcceptable`). It reuses `setLicenseImage`, with its audit row, its
    `fleet.driverLicenseImage.uploaded` event and its compensation.
  - Both answer inside the reach of the key used: the driver's HR branch inside `manage`'s reach,
    or inside the narrow key's reach AND the `fleetDriver.view` reach. Each key keeps to its own:
    `manage` held at one branch does not lift the narrow key's cut at another. Outside it, or
    without the view, the answer is 404, as for a missing driver.
- **C7 — the bare file.** A driver in a driving seat with no Fleet file gets one on the first date
  or picture: `employeeId` and that one fact, every other field empty, active, audited as a
  `create`. A person in no driving seat is not on «السائقين», so he is 404 and no file is opened. A
  file opened for a picture that the Files service then refuses is withdrawn (soft-deleted and
  audited), so the driver is left as he was.
- **C8 — the platform's file routes stay closed (D6).** The narrow picture route hands the Files
  service a one-file copy of the caller's context (`licenceWriteContext` in
  `driver-profiles/driver-files.ts`), which only that service makes. The driver file authorizer
  accepts a write from that copy for that one file. A request's own context never carries it, so
  `POST /platform/files`, `PATCH /platform/files/:id` (visibility included), replace, archive,
  restore, `DELETE` and the purge stay 403 to a narrow-key holder and to a restricted writer,
  whatever `file.*` keys he holds. A full writer keeps his access there.
- **C9 — one server answer for the web.** `GET /fleet/edit-rights`
  (`apps/api/src/modules/fleet/edit-rights/edit-rights.routes.ts`), open to a holder of any
  full-write key, answers `{ full: { <key>: boolean } }` for the five keys. The browser never
  resolves the full-edit branch itself.
- **C10 — web.** `apps/web/src/modules/fleet/lib/fleet-full-edit.ts` and
  `lib/use-fleet-full-edit.ts`. A holder below organization scope asks `GET /fleet/edit-rights`
  once (kept 60 s, dropped when «إعدادات الحركة» is saved); an organization-wide holder, or a holder
  of the narrow keys alone, never asks. Until the answer arrives, or if it fails, no write action
  is drawn and no error shows.
  - «السيارات», restricted: no «إضافة سيارة», pen, «تغيير الحالة» or bin in the list; no upload,
    replace or delete of the licence picture in the list or its preview; no «تعديل» or «تغيير
    الحالة» on the profile. The eye, the printers and the picture's eye stay.
  - «السائقين», restricted: no full pen, no enrol label, no bin, no full replace. On the drivers of
    his own branches (the server's reach) he gets a pen in «الإجراءات» that opens a small dialog
    with the date alone (`components/DriverLicenseExpiryDialog.tsx`, the same window, Latin
    digits), and in «صورة رخصة السائق» an upload when no picture is on file, or a replace behind a
    confirm step («استبدال صورة الرخصة؟»). There is never a delete. A row with no file gets the
    same two actions. A row outside his branches shows neither. The driver profile page hides its
    full «تعديل» from him and offers no narrow action.
  - A full writer sees today's screens unchanged.
  - «إعدادات الحركة» shows «الفرع الذي يعدّل السيارات والسائقين بالكامل» with its own hint. The
    default-branch hint now shows under its own field only (it showed under every text box).
    Neither branch-name box carries the Arabic-only rule. The new box is greyed unless
    `fleetMaintenanceRule.manage` is held organization-wide, as the server asks (C1).
- **C11 — the one-off grant («التحديث يديهم»).**
  `apps/api/src/modules/fleet/go-live/driver-licence-narrow-grants.ts`, started by the api only
  (`apps/api/src/server.ts`, right after Part B's step), mark
  `go-live:driver-licence-narrow-grants:v1` on Fleet's run lease. It picks roles with Part B's
  own rule (`selectNameDriverRoles`: the role grants `fleetOdometer.view`, has an assignment in
  force at BRANCH scope, and none at organization scope or over every branch):
  - more than one match: HOLD, nothing changes, `{ held: true, matchedRoles, rolesChanged: 0 }`;
  - no match: nothing changes, `{ matchedRoles: 0, rolesChanged: 0 }`;
  - exactly one: that role gains both keys and nothing else (no organization-wide role, no
    delegation), audited under the seeding admin,
    `{ matchedRoles: 1, rolesChanged, holders, roleHoldsDriverView }`.
  `roleHoldsDriverView` says whether the role grants `fleetDriver.view`, without which the keys
  reach no driver. No seeded admin: a `no-admin` refusal, not claimed. Counts and that one boolean
  only on the run row. Once per database. The expected first boot and the checks are in
  `docs/09-guides/railway-deployment.md` §4b and §4c.
- **C12 — the census.** 193 routes — 112 CONFINED, 48 ORG_ONLY, 33 NO_BRANCH — and the `FULL_EDIT`
  overlay of the eleven full writes (above, «Every route»).

**The specs that pin it.**

- `packages/contracts/src/modules/fleet-driver-licence.spec.ts` — the date: `null`, `''`, `true`,
  `false`, `0`, `1`, text, a day that does not exist and a missing date refused; the day before the
  window and the day after it refused, both ends accepted; the window read when the body is parsed;
  29 February; an instant read as its Cairo day; `version`; the strict body; the key lists.
- `apps/api/src/modules/fleet/fleet-full-edit.spec.ts` — the full writer for every grant shape
  (organization, the full-edit branch, it beside another with the top bar on the other, a
  department, `own`, `section`, no full-edit branch), the name in Arabic and English, an inactive
  or unknown branch, the guard's 403 and audit row, one look-up per request.
- `apps/api/src/modules/fleet/driver-profiles/driver-files.spec.ts` — the one-file context, a
  narrow holder's own context refused, a restricted and a full writer, the vehicle authorizer.
- `apps/api/src/modules/fleet/go-live/driver-licence-narrow-grants.spec.ts` and
  `apps/api/tests/integration/fleet-go-live-driver-licence-narrow-grants.spec.ts` — the api starts
  it and the worker does not, Part B's rule, no admin, two roles held, one role granted under the
  admin with nothing else touched, none recorded, once.
- `apps/api/tests/integration/fleet-home-branch-edit.spec.ts` — actors who hold ONLY the keys under
  test: every car write 403 for a restricted writer; organization-wide, full-edit branch, and
  full-edit branch beside another unchanged; the restricted `manage` holder; the date (set, 409,
  400 for an empty or out-of-window date, 404 outside, the bare file, no driving seat, no view);
  the picture (upload, replace, no delete, the bare file, 422 with no file opened, 404 outside);
  the platform file routes 403 (D6) and not over-closed for a full writer; the setting by Arabic
  and English name, unmatched, and changed on «إعدادات الحركة»; `GET /fleet/edit-rights`.
- The census (`fleet-scope-census.spec.ts`), `page-registry.spec.ts` (two keys more, both on the
  drivers page) and `settings-inventory.spec.ts` (67 settings).
- Web: `apps/web/src/modules/fleet/fleet-full-edit.spec.tsx` (both screens for the restricted, the
  full and the narrow-only reader, the date dialog, upload and replace with its confirm, the wait
  for the answer, «إعدادات الحركة»'s hints) and the system settings page spec (77 settings).

**Open questions and known limits** (each took the option that changes least):

- An `own` or `section` holder of a full-write key is restricted. No such Fleet holder is known.
- The boot step grants even when the role lacks `fleetDriver.view`; the keys then reach nobody.
  The run row says so (`roleHoldsDriverView`), and nothing else is added.
- The full `PATCH /fleet/drivers/:id` (a full writer's) still reads its date with
  `z.coerce.date()`, so a `null` sent there would be stored as 1970-01-01. The web never sends
  one. Only the narrow route refuses it.
- A narrow write's audit row is the full route's `update` or `create`; it does not name the key
  used. A 404 outside the reach is not audited, as on every Fleet write.
- The two keys show under «أخرى» in the roles editor, as `fleetViolation.nameDriver` does.
- On `/system/settings` the new setting is under Fleet's «المزيد»; «إعدادات الحركة» is where it is
  edited.
- The driver profile page offers no narrow action; the list is where both live.
- While `GET /fleet/edit-rights` is on its way, a full driver writer briefly sees the reader's
  licence cell, then today's cell.

## 8. Events (the Automation Engine surface)

All envelope-carried per ADR-008, v1 payloads, catalogued so they appear in the automation
trigger picker. Naming `fleet.<entity>.<pastTenseEvent>`.

| Event | Payload v1 (beyond ids) | Fired when |
|---|---|---|
| `fleet.vehicle.created` / `.updated` | vehicleId, code, typeId | registry writes |
| `fleet.vehicle.statusChanged` | vehicleId, code, from, to, reason | lifecycle |
| `fleet.odometer.recorded` | vehicleId, code, logId, outReading, closedKm? | §4.3 step 4 |
| `fleet.odometer.corrected` | vehicleId, logId, field, old, new | permissioned correction |
| `fleet.maintenance.checkedIn` / `.checkedOut` / `.reopened` | visitId, vehicleId, workshopId, workTypeId, odometerAtService | §4.2 |
| `fleet.maintenanceAlarm.raised` | vehicleId, code, level (`yellow`\|`red`), remainingKm | sweep, first crossing |
| `fleet.vehicleLicense.expiring` / `.expired` | vehicleId, code, licenseExpiresAt | daily sweep, configurable window |
| `fleet.driverLicense.expiring` / `.expired` | employeeId, licenseExpiresAt | daily sweep |
| `fleet.roster.planned` | date, changedCount | per save |
| `fleet.assignment.changed` | vehicleId, date, missionTypeId, driver1, driver2 | per changed row |
| `fleet.driverUnavailability.recorded` / `.ended` | employeeId, from, to, reason | التمامات |
| `fleet.accident.recorded` / `.closed` / `.reopened` | accidentId, vehicleId, amounts | §4.6 |
| `fleet.violation.recorded` | violationId, kind, vehicleId, driverEmployeeId?, year?, amount | §4.7 |
| `fleet.violation.grievanceApplied` | vehicleId, year, totalBeforeGrievance | grievance set |

First automation candidates once A-6b ships: red alarm → escalate; license expiring → WhatsApp
the responsible; roster planned → publish the day sheet.

## 9. Integration points

**9.1 HR (live):** driver = employee + fleet profile (FR-11); employee exit/suspension events
(`hr.employee.statusChanged/.exited`) auto-deactivate roster eligibility; leave feeds availability
behind the `FleetLeaveIntegration` setting (Q1).
**9.2 Platform (live):** auth/RBAC/data scopes on everything; audit on every mutation; Files for
vehicle/accident/violation attachments (additive); notifications templates (`fleet.maintenanceDue`,
`fleet.licenseExpiring`, …) seeded by the module; settings for thresholds/windows/toggles;
scheduler for the two daily sweeps and the nightly re-wrap of the fuel cards' sealed PINs (rev 1.39);
sequences not used in v1 (§13-Q12).
**9.3 Accounting (future):** no coupling — accident and violation money is published in events and
queryable; Accounting subscribes when it exists.
**9.4 OPS (future):** OPS reads `fleet_duty_assignments` by date and attaches work orders to
`assignmentId`; mission-type catalog is Fleet-owned, OPS-readable. Fleet never knows what the
mission did.
Which cars run as cash and which as ATM, by «التشغيل», is Fleet's own answer, exported for both
crew boards (Operations' CIT board, ATM's crew board) by `vehicles/vehicle-kinds.ts` — the one
walker of the active cars and the one reader of named cars' facts, read only
(`docs/12-planning/atm-crew-board.md` §5.1).
**9.5 Automation (live):** §8 is the contract; nothing else needed.

## 10. Hidden logic found in views/controllers/JS (and its ECMS fate)

| # | Found | Where | ECMS fate |
|---|---|---|---|
| H1 | Full alarm math in the view | `cars_log.ejs:664–687` | server-side, §4.4 |
| H2 | Client-only monotonic check (خروج ≥ دخول) + auto-prefill of the new reading from the previous day's max | `cars_log.ejs:455–560` | server rule FR-2 + API-provided expected reading |
| H3 | Arabic-Indic digit normalization before math | `cars_log.ejs toNumberHuman` | API-boundary normalization |
| H4 | Roster save un-hides filtered rows then submits **all** rows | `taeen_drivers.ejs:1049` | save sends only changed rows |
| H5 | Forced status `صيانة` only when `department === "نقل اموال"` — misspelled (missing hamza), so the branch never matches real data | `taeen_drivers.ejs:1023` | derived maintenance flag for **all** vehicles (§2.7); latent bug not carried |
| H6 | Drag-and-drop driver cards between vehicles; card roles (`leader-card`) | `taeen_drivers.ejs` | roster UX kept (drag or pick); role flags are OPS concerns, not Fleet |
| H7 | Vehicle violation types hardcoded in a datalist (الانتظار في الممنوع، تعمد تعطيل المرور، عدم اتباع تعليمات المرور، رسوم قضائية، رسوم خدمة) | `car_violations.ejs` | seeded `violationType` catalog |
| H8 | Bulk violation date synthesized as (year, *current* month, day+1) — only the year is real | `POST /car_violations/cars` | explicit `year` field |
| H9 | Grievance figure `updateMany`-stamped onto every row of the (car, year) | `POST /car_violations/edit/totalBeforeGrievance` | one grievance row per (vehicle, year) |
| H10 | Accident `paid` computed client-side, saved "exactly as sent"; commas stripped pre-submit | `fleet_accident.ejs` + edit route comment | typed money, entered as a fact; what is derived is the file's «المتبقي» (§2.8, §13-Q9 answered) |
| H11 | Accident list sorted open-first, then vehicle, then date desc | `GET /fleet_accident` | default sort kept |
| H12 | Per-user roster department filter persisted in its own collection (`fleet_filter`); other pages use `localStorage` | routes + views | client-side URL/local state; no collection |
| H13 | Commented-out fuel (التفويل) table | `one_car.ejs:703` | out of scope; §13-Q11 |
| H14 | Edit forms default the date picker to **yesterday** | `cars_log.ejs` flatpickr | not carried; default today, explicit pick |
| H15 | Unicode direction-mark scrubbing at read time (Excel paste residue) | `/fleet`, `/fleet_accident` | normalize at write time |

## 11. Deliberately left behind

Single-user `pola` session check → auth/RBAC. The `emp` HR mirror and its `add_emp`/`remove_emp`/
`hr_data_edit` pages → HR module. Free-text branch/department + hardcoded `المهندسين`/`الحركة` →
org refs + data scopes. `added_by`/`edited_by[]` columns → audit service. Status-as-color
(`finsh_status_color`) and magic `deleted_dock` codes 0–5 → enums + named endpoints. Numbers and
money as strings → typed schema. Title-regex driver detection → driver profiles. Append-only
catalogs → archive/rename. Duplicate `contad_app copy.js` — ignored (stale backup).

## 12. Pages (12) and delivery slices

Pages as approved in the extraction: home · vehicles · vehicle profile (tabs: details, odometer,
maintenance, accidents, violations, assignments — three more histories than legacy `one_car`
showed) · drivers · availability · odometer · maintenance · maintenance-rules · roster ·
accidents · violations · settings.

| Slice | Delivers | Depends on |
|---|---|---|
| **FL-1** ✅ | Contracts: DTOs/schemas/permissions/events/settings for everything above | — |
| **FL-2** ✅ | API: vehicle types + catalogs + vehicle registry/lifecycle | FL-1 |
| **FL-3** ✅ | API: driver profiles + unavailability (+ HR event subscriptions, leave seam) | FL-1 |
| **FL-4** ✅ | API: odometer + maintenance + alarm engine + the two sweeps | FL-2 |
| **FL-5** ✅ | API: roster | FL-3, FL-4 |
| **FL-6** ✅ | API: accidents + violations + grievances + rollups | FL-2 |
| **FL-7** | Web: vehicles, vehicle profile, drivers, settings | FL-2, FL-3 |
| **FL-8** | Web: odometer, maintenance, rules, roster | FL-4, FL-5 |
| **FL-9** | Web: accidents, violations, availability, module home | FL-6 |
| **FL-10** | Legacy data migration (one-off script: cars, logs, visits, accidents, violations, absence → typed collections; §13-Q14 cutover) | all |

Each slice carries its own tests, docs, and permission-matrix updates per ECMS norm; one PR per
slice, approval-gated, exactly as HR/Contracts/Automation were built.

**Backend status: COMPLETE.** FL-1…FL-6 delivered — every §2 entity, §5 rule, §7 permission and
§8 event is live; all 22 `fleet.*` events are `stable`.
**«إضافي السائقين»** (`/fleet/driver-extras`, page `fleet.driver-extras`, rev 1.28) joined the
twelve afterwards, in the sidebar under «التمامات»: the record form (driver, day — Cairo's today
on a new one — «التمام», notes), the table filtered by driver (code or name), the period and
«التمام» (archived duties offered too, marked «مؤرشف»), edit, delete, and two Excel files — the
list as filtered, and «ملخص الفترة», each driver's count in the period by «التمام».

**Web status: COMPLETE.** FW-1…FW-10 delivered — the frozen IA's twelve applications are all
live, every route behind its §7 permission, nothing unshipped visible anywhere. What remains is
the one-off legacy migration (FL-10), starting only on the owner's go.

**Web tier plan (owner, 2026-08-02 — supersedes the FL-7…FL-9 grouping):** the frontend ships as
ten approval-gated slices under the same one-slice-one-review rhythm. FW-1 skeleton + navigation
+ routing (IA: `/fleet`, `/fleet/vehicles(/:id)`, `/fleet/drivers`, `/fleet/attendance`,
`/fleet/odometer`, `/fleet/maintenance`, `/fleet/maintenance-alarms`, `/fleet/roster`,
`/fleet/accidents`, `/fleet/violations`, `/fleet/catalogs`, `/fleet/settings`) · FW-2 dashboard ·
FW-3 vehicles list · FW-4 vehicle details · FW-5 drivers + profiles + attendance · FW-6 odometer
+ maintenance + alarms · FW-7 daily roster · FW-8 accidents · FW-9 violations + grievances ·
FW-10 catalogs + settings + final integration. No mock data anywhere: every page reads the
FL-2…FL-6 APIs only.

**Navigation rule (owner, FW-1 review; confirmed after FW-4 as the ECMS-wide standard):** no
placeholder surface is ever reachable by an end user, and nothing unshipped is ever VISIBLE —
links/menus/actions to unfinished screens are fully hidden (never rendered disabled) and appear
automatically the moment their slice ships. A screen joins the sidebar catalog AND the route
table in the same slice that ships it; until then its URL falls through to the standard 404.
Each FW slice appends its rows to the nav seed (the boot sync is additive).

| Slice | Delivers | Status |
|---|---|---|
| **FW-1** | Skeleton: module chunk + nav category + i18n + api/query layer | ✅ (revised per review: shipped-only navigation) |
| **FW-2** | Dashboard at `/fleet`: live KPIs (active vehicles, in-workshop, alarms, open accidents) + alarm board + expiring licenses | ✅ |
| **FW-3** | Vehicles list: URL-synced search/filters/sort/pagination + create/edit + §4.1 status dialog + delete, fully permission-gated | ✅ |
| **FW-4** | Vehicle profile: identity/type/license/placement/audit cards + 4 live indicators (workshop, last reading, alarm, last service) + reused edit/status dialogs; explicit View action in the list (owner decision: no row-click) | ✅ |
| **FW-5** | Drivers list + driver profile (fleet facts + HR link + per-driver التمامات) + attendance screen with record/edit/cancel | ✅ |
| **FW-6** | Odometer log (record + correction) + maintenance visits (check-in/out/reopen/edit/delete) + derived alarms board; odometer & maintenance links lit in the vehicle profile | ✅ |
| **FW-7** | Daily roster planning board: day board + driver pools (availability verdicts with reasons) + assign/edit/clear + one-save vehicle-to-vehicle transfer; roster link lit in the vehicle profile | ✅ |
| **FW-8** | Accidents registry: URL-synced list (vehicle/status/date-range, sortable, paginated) + record/edit (whole-registry vehicle select) + close/reopen/delete, all version-aware; accidents link lit in the vehicle profile | ✅ |
| **FW-9** | Violations in both backend shapes + the derived annual rollup view + the per-(vehicle, year) grievance dialog — zero client-side money math; violations link lit in the vehicle profile | ✅ |
| **FW-10** | Catalogs (six kinds, archive-not-delete) + settings (vehicle-type rules + the five fleet platform settings via the platform resolver) + final integration review — **the Fleet web tier is COMPLETE** | ✅ |

### Figures: Latin digits in both languages (2026-11-23)

**The rule (owner, 2026-11-23):** «اى ارقام خليها بالانجلش حتى لو عربى», for his own papers «اى
ارقام بالانجلش», and «انا عاوزك تعدل حاجات الحركة فقط». Every figure a Fleet reader sees — counts,
dates and times, readings and kilometres, percentages, money, and the papers Fleet prints (the
print sheets, the text cells of the Excel and PDF sheets, the custody Word letters) — is written
in the digits 0-9, in Arabic as in English. English output is unchanged. It is Fleet's rule only:
every other module keeps the shared helpers' digits.

- **One source: `apps/web/src/modules/fleet/lib/fleet-figures.ts`.** `latinNumber(n)` groups as
  `en-US` («1,234»); `latinDate(v, locale)` and `latinDateTime(v, locale)` use `ar-EG-u-nu-latn` /
  `en-GB` with `dateStyle: 'medium'`, so an Arabic date keeps the shared order and its RLM marks
  («07‏/11‏/2026») and only the digits change; a missing or unreadable value is «—». They are the
  twins of `shared/lib/format`'s `formatNumber` / `formatDate` / `formatDateTime`, whose English
  they equal byte for byte, and they carry distinct names so a file that also takes the shared
  money helpers reads unambiguously. The shared helpers are not changed. Money keeps
  `formatMoney*` (already Latin); `translate()` writes a number handed to a `fleet.*` text in
  Latin whatever the reader chose (since «الأرقام», a number param of any other text follows the
  reader).
- **Fleet's pages are a Latin scope (since «الأرقام», 8 December 2026):** `routes.tsx` wraps every
  page route in `<LatinFigures>` (`shared/lib/figure-scope.tsx`), as a pathless layout route inside
  `AppShell` — so a shared component Fleet renders (a picker's count badge, a table's sort order,
  `bulk.selected`) writes Latin on Fleet's pages while the shell around them (the bell, the
  navigation counts) follows the reader. `FleetPager` always passes `latinFigures` to the shared
  `NumberedPager`, so Fleet's page numbers are Latin even outside the scope; Operations' two
  boards that wore `FleetPager` use `NumberedPager` itself now.
- **The guard:** `modules/fleet/fleet-latin-figures.spec.ts` reads every non-spec Fleet source,
  comments stripped, the Arabic catalogue and `shared/`, and refuses (a) a shared digit helper,
  (b) any Arabic tag without `-u-nu-latn` (`ar-EG`, `ar-SA`, `ar-u-nu-arab`) or a numbering system
  other than `latn`, (c) a digit-writing formatter (`Intl.NumberFormat`, `DateTimeFormat`,
  `RelativeTimeFormat`, `DurationFormat`, `toLocale…String`) whose tag is not a quoted tag, a
  choice between quoted tags or a constant the file binds to one — so never the reader's locale,
  none, or plain `'ar'`, (d) a digit built from its code point, (e) an Arabic-Indic digit, «٫»,
  «٬» or «٪» in an Arabic `fleet.*` word or in any other word a Fleet source names, (f) an image
  viewer without `latinFigures`, (h) an Arabic-Indic digit or mark written into the code (a
  literal, a `\u0660` escape, a `0x0660` code point, an HTML entity) outside the lines that read
  typed input, and (i) a shared component that writes the reader's digits (`Pagination`,
  `ListView`, `FileUploadList` and the barrel that re-exports them — found by reading `shared/`
  with rules (a) and (b)); (g) proves each rule bites and that the shared helpers still write
  Arabic-Indic digits for the other modules — since «الأرقام» (8 December 2026) for a reader who
  chose them: Fleet's specs run as that reader (`shared/lib/reader-digits-fleet-setup.ts`), the
  default being Latin. The scans share one reader,
  `modules/fleet/fleet-source-scan.ts`, with the image viewers' spec.
- **The exceptions, each named in the guard:**
  - `ZoomableImage`'s default readout — the shared `formatNumber` as a percentage, in
    `fleet.licenseImage.zoomLevel` «{{value}}» — is Operations' shipment receipt viewer and keeps
    the reader's digits and the reader's percent sign: «100%» by default, «١٠٠٪» for a reader who
    chose Arabic-Indic (the catalogue text no longer writes the «٪» itself, so rule (e) holds every
    Fleet word to no «٪»). Every Fleet viewer passes `latinFigures` and reads
    `fleet.licenseImage.zoomPercent` «{{value}}%».
  - The five `ar-EG` formatters that write only a month's or a weekday's name (`monthName` in the
    dashboard blocks, the two dashboard charts, the roster's weekday, the custody memo's
    `monthOfDay`): a name has no digit, and the year beside it is Latin.
  - Identifiers (car codes, plates, employee codes, phones, card numbers) were Latin already, and
    typed text shows as typed; only the custody letter's typed reason is folded (`asciiDigits`,
    and «٫» / «٬» between two digits, so «١٢٫٥» prints «12.5»).
  - The six code lines that READ a typed Arabic-Indic figure — the notice setup's fold, the plate's
    own digits in the notice render, the letter's two typed marks — named word for word in rule (h).
  - The fuel reconcile's file picker (`shared/ui/FileUpload`): its list of picked files writes
    sizes in the reader's digits (`ar-EG` before «الأرقام»), but the card unmounts the picker the
    moment a file is picked and writes the chosen file's size itself, in Latin.
  - The numeric cells of every Excel file stay numbers; its date columns are text cells and follow
    the screens.
  - The browser's own date boxes (`<input type="date">`) show the digits of the browser's language.
  - The insurer form's pre-printed «٢٠٢» year box (`lib/notice-templates.ts`) is the insurer's
    image.
- **The custody Word letters** (`lib/custody-paper-format.ts`, `lib/custody-paper-letters.ts`) no
  longer build Word's Arabic-Indic numerals from code points: amounts are `grouped()` («81,908»,
  «124,139.46»), serials `String(i + 1)`, dates their plain parts, and the period dates are still
  joined by the tatweel («01ـ09ـ2026»). They never read the UI language, so an English-UI print is
  the same Arabic paper, and a reprint re-formats the stored figure.
- **Input stays forgiving:** the folds that read a pasted or typed Arabic-Indic digit as its Latin
  twin (the vehicle-code match, the notice setup, the input rules) are unchanged. §10-H3 is about
  input, not display, and stands as written.
- **The car record's counts.** «المخالفات» is the sum of `totalCount` over
  `GET /fleet/violations/rollup?vehicleCodes=<code>` — the two halves its link opens (`codes` +
  `dcodes`), by code with the old-book rows, a statement counted by its count and a driver's fine
  as one — as «العدادات», «الصيانة» and «الحوادث» already count by code. The four counts take
  Arabic's five forms through `pluralKey` (`fleet.vehicle.count.<key>.<one|two|few|many|other>`,
  zero read as `few`): «حادث واحد · حادثان · 3 حوادث · 11 حادثًا · 100 حادث». The odometer
  screen's count beside its filters uses the same words, so the record and the screen agree.

### "الفرع" on «العدادات» and «إنذارات الصيانة» (2026-12-08)

**The requests (owner, 2026-12-08):** «إضافة بيان الفرع فى شاشة العدادات + الفلتر»; for
«إنذارات الصيانة» «مشكلة فى فلتر الأصفر والأحمر» → «أيوه صلّحهم كلهم» and «عاوز الفرع اللى العربيه
متعينه عليه».

- **The rule: the CAR's branch today** (`vehicle.branchId`), exactly as on «الصيانة» (rev 1.23). A
  reading or an alarm stores no branch; it is joined on read. A car that moved shows its old
  readings under its new branch, and the filters match that same branch — the one the dashboard's
  km and alarm counts read. A soft-deleted car keeps its branch; an old-book reading has none.
- **«العدادات»:** `FleetOdometerLogDto.branchId`, joined for the page in one lookup at most. A list
  that computed the alarm projection anyway (ordered or filtered by the alarm, rev 1.30) takes each
  active car's branch from it, and `branchIdsByIds` names the other cars; a plain page, and the one
  car of a record or a correction answer, ask `branchIdsByIds`. The column «الفرع» sits right after
  «السيارة»; the Excel column right after the car code. The branch filter (`branch` → `branchIds`,
  filtered by the server as before) is always on the bar, several branches at once, right after
  the car filter. Below a computer's width it holds a fixed width and the note box takes the
  leftover; on a computer the bar is one row and every filter takes an even share, as before.
  «النوع» and «التشغيل» still show only while a link narrows by them.
- **«إنذارات الصيانة»:** `FleetMaintenanceAlarmDto.branchId`, read with the car in the
  projection's one read (§4.4). The column «الفرع» sits right after the car; the Excel column
  right after the car. The branch filter runs in the browser like the level (the projection takes
  no query). The board remembers `level`, `branch` and `sort` — never `vehicleCodes`
  (D4, «أيوه صلّحهم كلهم»): a car looked at once is not a view to come back to. The shared hook
  still records the declared part of every address the board is opened on, so a one-car visit
  replaces the remembered view and the next sidebar visit opens on every car; keeping the earlier
  view instead is an open question for the owner.
- **No sort arrow on either «الفرع» column**, as on «الصيانة». Names come from the branch list that
  keeps closed branches (`useBranchNames`); a car with none is a dash on screen and an empty cell
  in the Excel file.
- **The dashboard's links to the alarms board** take four shapes: `?level=red` (the company),
  `?level=red&branch=<id>` or `branch=a,b` (a branch, or «كل فروعي»), `?vehicleCodes=<code>` alone
  for a row's «فتح» (the car at the level it has now), and none at all for a reader whose reach
  holds no branch (D21). The level's cars no longer travel as codes, so the rule «filters travel as
  filters» has no exception left; `FleetDashboardNowAlarmDto.codes` stays for the overview's red
  car chips. Old bookmarks with `vehicleCodes` still read as they say.
- **The level filter names its picks** («أحمر, أصفر» / «أصفر») as on «العدادات»; nothing picked reads
  «كل الإنذارات». The picks are always listed in triage order, «أحمر, أصفر», whatever order they
  were ticked in (owner 2026-12-13, «أيوه افتحه وادمجه»); the board orders them itself and the
  shared list control keeps naming picks in the order they were chosen elsewhere. «الفرع» keeps its
  count, as on «الصيانة». **«أيام بدون قراءة» sorts by the days.**
- **What stays:** the alarms board opens on every car; «لا يوجد» is not split; branch-scoped readers
  still see every branch on both boards — §7's confinement is not done by this change.

### «فارق عداد الصيانة» in the alarms board's colours (2026-12-14)

**The request (owner, 2026-12-14):** «الاحمر والاصفر دول يكونوا فى شاشة العدادات درجتهم زى شاشة
الانذارات». It reads two ways, so both were drawn for him over invented data: every reading of a red
or yellow car in the board's row tint, or the figure's chip in the board's badge paint. Over the
picture of the chip: «عاوز التصميم دا». The whole-row reading was not wanted and is not built.

- **The chip.** On a red or yellow car's newest reading on the page, the patch around «فارق عداد
  الصيانة» is the level badge's own paint — `SOLID_TONE` in `components/AlarmBadge.tsx`, what the
  board paints «أحمر» / «أصفر» with: `bg-red-600` with white type and `bg-amber-400` with
  `amber-950` type, the same in both themes (contrast about 4.8:1 on the red, 9.0:1 on the amber).
  `alarmCellTint(level)` is exactly that paint plus the patch's shape (`rounded-md px-2 py-1`) and
  has no colour of its own. The dim wash it replaces (`red-100/80` / `red-950/50`, `amber-100/80` /
  `amber-950/50`) is gone, and `ALARM_TINT` now holds the row tint only (`alarmRowTint`, unchanged).
- **Inside the chip** the figure's three accents follow the chip's type colour: the ⓘ
  (`text-current`), the dotted underline (`decoration-current`) and the keyboard focus ring
  (`focus-visible:ring-current`), in place of sky and slate (`NewestGapCell` passes `onChip` to the
  trigger whenever it has a chip). The trigger stays focusable with its 2px ring, and hovering or
  focusing it still opens «كيف حُسب الفارق», which says the level in words.
- **What stays:** no row on «العدادات» is tinted or held — the page uses neither `alarmRowTint`
  nor `ALARM_ROW_HOLD`, which still tint the rows of «إنذارات الصيانة» and «عقود توريد السيارات»,
  unchanged. Only the car's newest reading carries the chip; every older reading shows its own gap,
  uncoloured. A car with no alarm keeps its plain figure, sky ⓘ and slate dots. The board's rows
  and pills are unchanged, and so is its «منذ الخدمة» figure: it is drawn by the same trigger, never
  on a chip, and keeps its sky ⓘ, slate dots and sky ring.

### «المخالفات»: the drivers' report and footer follow the filter (2026-12-20)

**The report (owner, 2026-12-20):** on the drivers' half of «المخالفات» («مخالفات يتحملها
السائقين»), with «السنة» = 2026, the board counted more fines than the downloaded Excel had rows,
and the Excel's «الإجمالي» — and the summary sheet's — was only what was still owed, while the rows
listed the collected fines too and each driver's line on the summary summed all of his. The
document did not add up. Three causes in the code: the report left out the fines with no named
driver («مجهول», `reportableFines`); its total was `outstandingTotal`, the owed part only; and the
Excel and the print were built from the pages LOADED so far («تحميل المزيد»), so a reader who had
not loaded every page got a file silently short of the rest.

**The owner's decisions:** «لا خلى المجهول ميظهرش» then «في الإكسيل والطباعة بس» — the «مجهول» fines
stay off the drivers' Excel and print exactly as before, the screen keeps listing them, and nothing
on the document says they were left out. And «ما انا عاوز كل حاجه تظهر على حسب الفلاتر اللى انا
عاملها» — everything follows the filters he set.

- **Every row of the filter.** The drivers' Excel and print hold every fine the current filter
  finds, all pages (minus «مجهول»). A press on a board that has not loaded every page first fetches
  the rest from `GET /fleet/violations` with the board's own params, page by page
  (`lib/violations-paging.ts` `everyFilteredRow`), keeping the pages in hand; if the server's
  `totalItems` moved since the first page (a fine filed, deleted or collected meanwhile) the whole
  filter is walked afresh rather than stitching two moments. It pages the API directly rather than
  the board's `fetchNextPage`, so the board does not grow under the reader and the walk can only
  be of the question the press asked. A board that already holds every page sends no request and
  builds inside the click, as before. A press before the board's first page has arrived (the
  reader changed «السنة» and pressed at once) or after it failed holds nothing yet, and fetches
  the whole filter from page 1 — never an empty document with a «الإجمالي» of 0.00. While a press
  prepares, both buttons are disabled and `aria-busy`, and a second press does nothing; if the
  filter — or the board's order, which the document follows — changes before the rows are in,
  nothing is built and a toast says so: «تغيّرت الفلاتر أو ترتيب الجدول أثناء تجهيز التقرير، فلم
  يُصدَر. يُرجى إعادة المحاولة.» (`lib/driver-report-press.ts`).
- **The print tab opens inside the click.** A tab opened after an await is one a popup blocker
  eats, so when pages must be fetched the tab opens at once with «جارٍ تجهيز التقرير…» and the
  report is written into it when the rows are in (`openFleetReport`, the two-step form of
  `printFleetReport`, which keeps its one-step callers). A failed fetch closes the tab and toasts
  the error; a blocked tab toasts «popupBlocked» as before.
- **The totals are the listed fines.** The detail sheet's «الإجمالي», the summary sheet's total and
  the printed «إجمالي السائقين» row are the sum of the amounts of the fines the document lists
  (`listedTotal`, added in piastres): «الحالة» = الكل is collected + owed, «غير محصّل» what is
  owed, «محصّل» what was collected, and the summary lines add up to it. `outstandingTotal` is gone.
  The two documents are composed in `lib/driver-violations-sheet.ts` (`driverReportBook`,
  `driverReportPages`), and the driver names come from Fleet's whole roster, so a fetched fine is
  named as one on screen is.
- **The footer «إجمالي السائقين».** The figure under the drivers' board (`data-driver-total`,
  formerly `data-driver-outstanding`) is `meta.totalAmount`: the amount of every fine the WHOLE
  filter finds, all pages, collected or not. `GET /fleet/violations` computes it beside
  `meta.outstandingAmount` (D03, kept, additive) in ONE aggregate over the list's own `$match` —
  the same year clause (a fine carried onto a year by `filedYear` counts in it), cars, set and
  «الحالة» — the owed sum only dropping the collected rows from it. The dashboard's owed links
  («قائمة على السائقين», «مجهول», the open-violations figures) send `dset=false`, so there the
  footer still equals the dashboard's figure.
- **What stays.** The company half is untouched: its owed-only totals are the earlier owner rule
  «الاجماليات بتاعت الجدول العربيه اللى خلصت تتطرح من الجدول». The screen lists the «مجهول» fines
  and the footer counts them, so under a filter that holds some the footer exceeds the document's
  total by exactly those — the owner's «في الإكسيل والطباعة بس».
- **Full mode only (1.37).** The Excel, the print and the footer belong to the full screen of an
  organization-wide reader. The narrow screen of a branch user shows none of them (§7, «المخالفات»
  for a branch user).

## 13. Open Questions

Answers refine defaults/labels; none reopen structure.

| # | Question | Frozen interim |
|---|---|---|
| Q1 | ~~التمامات~~ **ANSWERED (owner, 2026-08-02):** HR Leave is the base; fleet adds only the daily operational overlay | `fleet.availability.useHrLeave` default **true**; overlay = `fleet_driver_unavailability` |
| Q2 | ~~Driver profile split~~ **ANSWERED:** profile is an extension of the HR employee, no personal-data duplication | as designed (FR-11) |
| Q3 | Confirm OPS boundary: Fleet owns (vehicle, drivers, mission type)/day; OPS owns execution | designed as stated (§9.4) |
| Q4 | ~~`المهندسين` hardcode~~ **ANSWERED:** data scopes only | as designed (§4.5). Since 1.38 «المهندسين» names, as a SETTING resolved by name (`fleet.edit.fullEditBranchName`), the branch whose users edit «السيارات» and «السائقين» in full; it confines no read (§7, «السيارات» and «السائقين» for a branch user) |
| Q5 | Driver violation → payroll deduction, or record only? | record + event only; Payroll subscribes later |
| Q6 | Disposal reasons (sold/scrapped/…)? Branch transfer: does the code change? | `disposed` + free reason; code immutable pending answer |
| Q7 | ~~`licens` example values~~ **ANSWERED (owner, rev 1.18): as DATA.** The vocabulary is a `licenseClass` catalog the admin owns, so no code change is needed when the authority renames a class | `licenseClassId` → catalog ref; legacy strings migrated, none deleted |
| Q8 | Odometer corrections: who, and with approval? | `fleetOdometer.correct` permission, audited, no approval chain yet |
| Q9 | ~~Exact semantics of accident `companyCost`/`amountCollected`/`paid` formula~~ **ANSWERED (rev 1.23):** the three amounts stay entered facts, and the file's «إجمالي المتبقي» is derived from them and from the transfers: `remaining = amountCollected + companyCost − paidAmount + transferredIn − transferredOut` (§2.8, §4.6) | derived on read and stored nowhere (`fleetAccidentRemaining`, rounded to the piastre); a car's figure is the same formula over all its live files |
| Q10 | driver2 = codriver/guard or mid-day handover? | second slot, no handover semantics |
| Q11 | ~~Fuel (التفويل)~~ **ANSWERED:** deferred to a later phase | out of scope v1 |
| Q12 | Reference numbers for accidents/violations (sequences)? | none in v1 |
| Q13 | Driver enrollment: who creates profiles, and bulk-import from current data? | `fleetDriver.manage`; import in FL-10. Since 1.38 a full writer's only (organization-wide, or a grant reaching the full-edit branch); a branch user outside it opens a file only by setting a driver's licence date or picture (§7) |
| Q14 | Migration cutover: parallel run or hard switch? which collections' history matters most? | FL-10 plans after answer |

## 14. Answers to the extraction's §6 (superseded)

The ten questions from revision 0.1 are carried into §13 (renumbered) — none were answered yet.

## 15. Review trail

| Date | Revision |
|---|---|
| 2026-08-02 | 0.1 — legacy extraction, entity sketch, page plan, 10 owner questions (draft) |
| 2026-08-02 | **1.0 — FROZEN.** Full design per the owner's instruction: field-level entities on platform conventions, relationships, lifecycles, 14 business rules, states, per-screen permissions, validations embedded in §2/§4/§5, 16-event automation surface, integration boundaries (HR/OPS/Accounting/platform), 15 pieces of hidden view/JS logic with their fates (incl. the misspelled-department roster bug H5 and the fake-date violation bug H8, neither carried), 10 slices FL-1…FL-10. Open questions narrowed to defaults/labels (§13); structure closed. |
| 2026-08-02 | 1.1 — owner approval + Q1/Q2/Q4/Q11 answered (leave-based availability with operational overlay; profile as HR-employee extension; data scopes only; fuel deferred). Owner's seven implementation principles recorded — all already embodied by the frozen structure: no legacy workarounds, derived-not-stored, backend-only rules, settings/catalogs over hardcodes, domain events everywhere, event/service integration without coupling, full platform conventions. FL-1 (contracts) started on this basis. |
| 2026-08-02 | 1.2 — FL-2 delivered (no design change): fleet module manifest registered ungated like HR; vehicle types + catalogs + vehicle registry live with the §7 permissions, branch/department data scopes, version-aware audited writes, and the three `fleet.vehicle.*` events promoted planned → stable. Derived `inWorkshop` is a service seam returning false until FL-4 owns visits. Fleet settings declared with defaults (yellow 1000 km, red 300 km, leave integration ON, both license warn windows 30 days). Boot seed: work type «صيانة» (counts for alarm), mission type «نقل أموال (يومي)», the seven legacy violation types. |
| 2026-08-02 | 1.3 — FL-3 delivered (no structural change): driver profiles + التمامات live. One new platform surface, `platform/directory` — the employee-directory seam (employee lookup + approved/active-leave lookup), registered by HR at module load exactly as `auth/identity-seams` established, consumed by Fleet; neither module imports the other. Profiles carry an internal `kind` discriminator (unique index employeeId+kind, not in the DTO) so a future second profile kind is additive, per the owner's FL-3 instruction 3. Availability is one seam function layering profile switch → HR employment gate → fleet overlay → HR leave (setting-gated). `hr.employee.exited` subscription deactivates the profile. `fleet.driverUnavailability.recorded/.ended` promoted to stable; updates deliberately publish no event (a date correction adjusts a fact, it is not a new one). |
| 2026-08-02 | 1.4 — FL-4 delivered (no structural change): odometer + maintenance + the derived alarm engine + both sweeps live. §4.3 continuity implemented literally — one reading closes the open period and opens the next inside one transaction (`ux_open_period` partial unique index enforces at most one open period per vehicle), and the correction flow rewrites the SHARED reading on both neighbouring rows atomically, refusing any correction that would break chain order (owner FL-4 point 1). The alarm is computed on read only — pure `computeAlarm` (legacy `cars_log.ejs` arithmetic with both guards) over settings thresholds + vehicle-TYPE interval + latest closed counting visit as baseline; nothing derived is stored (points 2/3/5). Sweep idempotency is one new collection, `fleet_sweep_marks` (unique deterministic key, insert-if-new): license renewal or a new service baseline naturally re-arms the announcement, and re-running a sweep emits nothing (point 4). Scheduled tasks `fleet.licenseExpirySweep` (04:15) and `fleet.maintenanceAlarmSweep` (04:30) registered in the manifest. FL-2's `inWorkshop` seam body replaced with the real open-visit query — no call-site changed. Ten events promoted planned → stable, all post-commit (point 6): `fleet.odometer.recorded/.corrected`, `fleet.maintenance.checkedIn/.checkedOut/.reopened`, `fleet.maintenanceAlarm.raised`, `fleet.vehicleLicense.expiring/.expired`, `fleet.driverLicense.expiring/.expired`. Additive contract deltas only: `FleetExpectedReadingDto`, `FleetVehicleIdQuerySchema`, `ReopenFleetMaintenanceSchema`, audit actions `correct`/`checkOut`/`reopen`. |
| 2026-08-02 | 1.5 — FL-5 delivered (no structural change): the daily duty roster is live. `fleet_duty_assignments` per §2.7 — one row per (vehicle, date) under a unique index, upserted in place, NO soft-delete: clearing a day's plan empties the row's facts so the planning trail keeps the row its audit history hangs on (owner FL-5 point 5). The roster owns no availability logic (points 1/2): a driver's assignability is exactly `driverAvailabilityOn`'s verdict (FR-6) and a vehicle's is exactly the `openVisitVehicleIds` seam's — extended with a covering-date parameter for FR-5 with no call-site change. FR-7 is enforced against the END STATE of the whole day inside the transaction: a row outside the payload still holding a payload driver is a 409 telling the client to send the releasing row — which is exactly what a drag produces, so the API is drag-and-drop-ready with no future backend change (point 7). Every save runs in one `unitOfWork`, each write version-checked against the row it read (point 4); unchanged rows are pure no-ops (no write, no audit, no event). `fleet.roster.planned` (one per save, with changedCount) + `fleet.assignment.changed` (per changed row) promoted planned → stable, both post-commit (point 6). New permission pair `fleetRoster.view`/`fleetRoster.plan`; the plan response returns the refreshed board in the same round-trip. Zero contract changes — the FL-1 roster surface was implemented exactly as frozen. |
| 2026-08-02 | 1.6 — FL-6 delivered; **the Fleet backend is complete** (no structural change). Accidents per §2.8/§4.6: `open` at creation, both flip directions legal and published (FR-10) with no-op flips refused, amounts stored as entered facts — no derived money until §13-Q9 defines the formula; recording is allowed against a disposed vehicle, because an accident is historical paperwork, not a new operational fact (deliberate contrast with the odometer's refusal). Violations per §2.9/§4.7: one collection, two discriminated shapes; a vehicle statement row NEVER accepts an amount — the server derives count × unitValue on create and on every factor edit (FR-9) — while driver rows record the amount as entered and require a driver profile to exist (active or not: history counts). Cross-shape edits are refused in the service, the one place both shapes meet. Grievance = ONE row per (vehicle, year) under a unique index, upserted in place, each set published (H9's fate); the annual rollup (`GET /fleet/violations/rollup`) is fully derived at query time — vehicle rows by stored year, driver rows by the year of their date (H8's fate: no synthesized dates), merged with grievances and codes by a pure, unit-tested assembler. Five events promoted planned → stable post-commit: `fleet.accident.recorded/.closed/.reopened`, `fleet.violation.recorded/.grievanceApplied` — **all 22 fleet events are now stable; the automation surface is complete**. §7 permissions live: `fleetAccident.view/create/edit/delete/close` (close covers both directions), `fleetViolation.view/record/edit/grievance/delete`. Additive contract deltas only: `FleetGrievanceDto`, `FleetViolationRollupQuerySchema`. |
| 2026-08-02 | 1.7 — FW-1 delivered (frontend phase opened; no backend/contract change). The owner's ten-slice web plan (FW-1…FW-10) recorded in §12, superseding the FL-7…FL-9 grouping. The Fleet web module now exists exactly in the HR modules' architecture: a lazy route chunk under `/fleet/*` with `AppShell`, every §7 permission guarding its route, a permission-aware module home, breadcrumbs, ar/en i18n and RTL via the platform frame. Navigation is data-driven as everywhere else: the boot catalog sync gained a Fleet category (12 applications mapped to the real routes) — strictly additive, admin customizations untouched. The whole FL-2…FL-6 API surface is typed in `modules/fleet/api/` (client functions + TanStack Query hooks on the platform key factory) so FW-2…FW-10 consume data, never re-derive it. Screens whose slice has not landed render an honest planned-state page (no mock data) behind the final route + permission; each slice replaces its element in place. Five glyphs added to the shared icon set (truck/gauge/wrench/calendar/cog) and the sidebar icon registry extended — including `calendar`, which the Leave app had referenced without a registry entry. |
| 2026-08-02 | 1.8 — FW-1 revised per owner review + FW-2 delivered. Review rule recorded in §12: NO placeholder is ever user-reachable — the nav seed now carries only shipped pages (Fleet Home after this revision) and each slice appends its rows; the planned-state page was deleted outright, unshipped URLs fall to the standard 404, and the IA + §7 permission map lives as a comment in the route module. FW-2: `/fleet` is a live dashboard — four KPIs (active vehicles, in-workshop via open visits, derived alarms with red count, open accidents) and two boards (maintenance alarms in triage order red-first/most-overdue-first; licenses expiring within 60 days, expired flagged) — every number a server fact through the FL-2…FL-6 APIs, each card gated by its own §7 permission so queries never fire for cards the user cannot see. |
| 2026-08-02 | 1.9 — FW-3 delivered: the vehicles registry screen, in the HR list-page idiom exactly. URL-synchronized state (search over the four FR-1 identifiers server-side, status/type/branch filters, sortable code/license columns, pagination) — deep-linkable and back/forward-aware; the branch filter reuses the platform's `BranchFilterSelect` (renders only with `branch.view`). The DERIVED `inWorkshop` pill renders beside the §4.1 status badge, expired licenses show red in place. Create/edit share one dialog (cleared optional fields submit as null — an erased fact, not an untouched one); the status dialog offers only the transitions §4.1 allows, requires the reason whenever the vehicle leaves active, and spells out that disposal is terminal (edit/status actions are hidden for disposed rows); delete confirms with the audit-trail note. Every action behind its own §7 permission; rows do not navigate yet — the profile ships in FW-4 and adds the link then (navigation rule). Vehicles row added to the nav seed. |
| 2026-08-02 | 1.10 — FW-4 delivered + owner UI decision recorded: NO whole-row navigation anywhere in the module — an explicit View action in the actions column instead (avoids accidental navigation, matches the other modules, leaves row selection free). The vehicle profile at `/fleet/vehicles/:id` (legacy `one_car`): identity + radio card, type/license/placement/audit card (the type's §2.2 interval shown from the catalog, expired license flagged in place, branch name resolved only under `branch.view`), the §4.1 status strip with its reason, and four live indicators each gating its own §7 permission — in-workshop (derived), the server's expected next reading (H2), the FR-3 alarm with remaining/overdue km, and the last CLOSED visit with its counter. Edit/status reuse the FW-3 dialogs against the freshly loaded document (version-aware); both hidden for a disposed vehicle. The five history links (odometer, maintenance, accidents, violations, roster) are wired to pre-filtered URLs behind a per-slice shipped flag — hidden until each target ships, per the navigation rule. |
| 2026-08-02 | 1.11 — FW-5 delivered; hide-don't-disable confirmed by the owner as the ECMS-wide navigation standard. Drivers list (legacy `/drivers`): URL-synced license search + specialization/active filters, names resolved through the SHARED HR employees detail cache (one `EmployeeName` component; without `employee.view` it degrades honestly to the raw id), sortable expiry with expired-in-red, View/Edit actions per §7. Driver profile: the fleet-owned facts (FR-11) + a link INTO the shipped HR employee profile under `employee.view` + the driver's own التمامات timeline with record/edit/cancel in place — recording from the profile skips the employee picker because the driver is known. Attendance (legacy `/fleet_attendance`): the operational overlay as a URL-synced list (covers-date filter, sortable from/to), record through the directory picker (`EmployeeSearchPicker`, the ContractCreatePage idiom; degrades with a clear hint without `employee.view`), edit/cancel version-aware behind `fleetAvailability.edit` with the cancel confirm noting the audit trail. Drivers + Attendance rows joined the nav seed. Zero backend changes. |
| 2026-08-02 | 1.12 — FW-6 delivered: the three FL-4 screens, every number a server fact. Odometer log (legacy `cars_log`): URL-synced vehicle/date-range filters + sortable date/outReading; an open period renders as an honest "open" badge with km blank because the SERVER hasn't derived it yet; recording shows the expected-reading hint (H2) fetched per vehicle, never enforced client-side — the chain rules live in FL-4 only; the correction dialog sends only changed fields + version and NEVER sends `inReading: null` (the API reads that as reopening the period and refuses — the UI doesn't offer what the backend forbids). Maintenance (legacy `car_maintenance`): open/closed state filter, workshop/work-type names from the catalogs, check-in pre-trims in-workshop vehicles in the picker (server stays the FR-4 authority), check-out/reopen/edit/delete all version-aware behind their §7 permissions with reopen/delete confirms. Alarms board (legacy `cars_alarm`): the FR-3 projection rendered verbatim — client-side level filter + code search over the one live response, triage order red-first/most-overdue-first, "no baseline yet" stated plainly when no counting service exists. Shared pieces extracted: `VehicleSelect` (active registry, optional in-workshop exclusion), `CatalogSelect` (kind-scoped, keeps an inactive current value visible), `OptionalEmployeeField` (picked → resolved name + clear). Maintenance mutations invalidate maintenance + odometer + vehicles together because inWorkshop and alarm baselines are derived across them. Odometer + Maintenance links lit in the vehicle profile (shipped flags), three nav rows appended. Zero backend changes. |
| 2026-08-02 | 1.13 — FW-7 delivered: the daily roster planning screen over FL-5, the frontend a pure viewer/executor. The board arrives whole from `GET /fleet/roster` — scoped vehicles with the day's facts, the DERIVED in-maintenance flag, and the driver pool split by the availability seam with each refusal's named reason (the five seam verdicts translated, unknown reasons shown as sent) — nothing recomputed client-side. URL-synced date (prev/next day + date input) with client-side code/plate search over the one live response. Assign/edit opens one dialog per vehicle editing the COMPLETE desired state of (vehicle, date); driver slots offer ONLY the board's available pool (never a directory search), with each candidate's current assignment shown. Picking a driver held by another vehicle composes the releasing row into the SAME save — both sides of the move in one transaction, exactly the drag semantics FL-5 point 7 froze — with an explicit "will be moved off {code}" notice before saving; the server stays the FR-5/6/7 authority and a failed save invalidates the day (a 409 usually means the board went stale). The plan response IS the refreshed board, so the day cache is replaced in the same round-trip — no second fetch between save and repaint. Clearing is its own confirmed action (mission+drivers+notes → null; the audit trail keeps the history); an in-workshop vehicle offers clear but never assign (FR-5's exact asymmetry). Roster link lit in the vehicle profile (pre-filtered by the vehicle's code) and the nav row appended. Zero backend changes. |
| 2026-08-02 | 1.14 — FW-8 delivered: the accidents registry over FL-6, states and money exactly as the backend keeps them. URL-synced vehicle/status/date-range filters + sortable occurredAt + pagination in the module's list idiom. The form dialog (create/edit shared) asks for the entered facts only — the three amounts are stored typed and NOTHING is derived from them until §13-Q9 defines the formula, so the page sums nothing and the money renders via the platform's EGP formatter. The vehicle select offers the WHOLE registry (`VehicleSelect` gained an `anyStatus` prop): an accident is historical paperwork about the day it happened, so a disposed vehicle is a legal reference — §4.6's deliberate contrast with the odometer's refusal — and the code map uses the unfiltered registry so retired vehicles' files still resolve. Open/closed is purely the backend's state: the row offers exactly ONE direction (close on open files, reopen on closed — FR-10's single grant covers both), each flip a confirmed, version-aware call whose no-op form the server refuses; edits diff against the loaded document and send only changed fields + version; delete confirms with the audit-trail note. Every action behind its own §7 permission. Accidents link lit in the vehicle profile (pre-filtered `?vehicle=id`), nav row appended (shield). Zero backend changes. |
| 2026-08-02 | 1.15 — FW-9 delivered: violations + grievances over FL-6 with ZERO client-side money math. One screen, two URL-synced views. LIST: the rows in their two backend shapes side by side — a `vehicle` row shows year/count/unit value and the SERVER-computed amount (FR-9), a `driver` row shows date/driver (shared HR name cache) and the amount as entered — with kind/vehicle/year filters, sortable year/date, pagination. Recording is two dialogs matching the two POST endpoints: the vehicle statement sends count × unit value and NEVER an amount (the hint says the server computes it); the driver form records the entered amount and picks the person through the directory (the server enforces FR-11's profile requirement). Edit opens the dialog matching the row's own shape (cross-shape edits are refused server-side; the vehicle is identity and not editable), sending only changed fields + version. ROLLUP: `GET /violations/rollup` rendered verbatim — every per-(vehicle, year) figure including the grievance is server-assembled at query time; the year axis defaults to the current year and shares the URL param with the list's filter. The grievance dialog PUTs the ONE per-(vehicle, year) figure (H9's fate), prefilled from the rollup row, and the board repaints from the invalidated subtree — list and rollup invalidate together since both derive from the same rows. Violations link lit in the vehicle profile, nav row appended (tag). Zero backend changes. |
| 2026-08-02 | 1.16 — FW-10 delivered; **the Fleet module is COMPLETE (backend + web)**. Catalogs (`/fleet/catalogs`, `fleetCatalog.manage`): the six §2.10 kinds as URL-synced tabs over the live paginated list (kind/isActive filters, sortable name), create/edit dialogs with ARCHIVE-not-delete (history references items) and `countsForAlarm` offered only on workType, mirroring the schema's refinement. Settings (`/fleet/settings`, `fleetMaintenanceRule.manage`): section 1 is the vehicle-type table because the §2.2 interval ON the type IS the maintenance rule (create/edit version-aware, 0 shown as "no rule"); section 2 edits the five `FleetSettingKeys` through the PLATFORM's own settings surface — a new thin `platform/settings` web api (definitions / me-resolution / set) whose first consumer this screen is — values always the server's resolution (user → branch → organization → default), writes behind `setting.edit` at organization scope, NOTHING hardcoded client-side. Fleet-aware invalidation: type/workType writes touch the alarm projection (interval + baseline inputs) so they invalidate the odometer subtree; setting writes also invalidate roster (the HR-leave switch changes availability verdicts). Catalogs + Settings nav rows appended — the sidebar carries all twelve applications. Final integration review passed: 13 routes + 404 exactly matching the frozen IA, every §7 permission on its route, all five profile history links lit, zero placeholder/TODO surfaces, every page routed, every component consumed, one lazy fleet chunk, breadcrumbs on every subpage. Zero backend changes. |
| 2026-08-02 | 1.17 — Fleet Final Review (stabilization; no features). Seventeen-point pass over backend + web: dead-code sweep (removed the one unused web api function `getVehicleType`; made `fleetKeys` and `FleetSweepMarkModel` module-private — `fleetPermissions` stays exported for the permission-matrix test), i18n coverage proven complete both ways (every used key exists in en+ar including all dynamic families; no orphan keys), 25/25 icon actions carry aria-label+title, every DataTable has error+retry, every mutation flow shows its success toast over the global error toast, every editing dialog sends `version` (the roster's per-row server-side check stands per FL-5 point 4), URL-sync idiom on all ten list screens, one lazy chunk, the four vehicle-code registry maps share one cache entry (identical params), no dangerouslySetInnerHTML/storage-token/raw-URL patterns. Gates green (web+api tsc, lint, build, 57 web tests, 496 api unit tests; the 490 integration tests compile and run in CI — the sandbox still blocks the mongod download, documented since FL-2). The module is production-ready pending CI's integration run; remaining debt: none inside Fleet — FL-10 (legacy migration) is a separate future task gated on §13-Q13/Q14. |
| 2026-08-17 | 1.18 — **Catalogs & vehicles enhancement** (owner request; no structural change to any other entity). Three catalog kinds added to §2.10 — `licenseClass`, `operation`, `insuranceCompany` — reusing the existing generic catalog collection, service, routes and screen unchanged: the three tabs, the three selects and the three filters are all the SAME code the first six kinds already used, which is why the slice adds no catalog endpoint. §2.1 changed accordingly: `licenseClass` (free text) → `licenseClassId` (catalog ref, §13-Q7 answered as data), plus `operationId`, `insuranceCompanyId`, and `licenseImage` — the scanned licence, whose bytes live in platform Files under the `fleet-vehicle-documents` category (images only, 10 MB) and whose link lives on the vehicle. `branchId` is now REQUIRED: refused as `null` by the schema, proved live-and-active by the service, and `required` on the model so `create` itself cannot insert a branchless vehicle; the form preselects a branch resolved BY NAME from live branch data through the new `fleet.vehicle.defaultBranchName` setting (default «المهندسين») — never a baked-in id, which would differ per environment. Legacy data is migrated, not broken: `fleet.migration.ts` copies each distinct legacy `licenseClass` string into a catalog item and points the vehicle at it, keeps the old column untouched as the migration's own evidence, and REPORTS (never invents) vehicles predating the branch rule. The registry list now renders the frozen fourteen-column order with the licence-image cell (upload when absent, view + delete when present) and nine server-side filters — the four identifiers ANDed individually, the three catalog references, branch and type; a per-vehicle print view carries the record and, only when one exists, the licence image inlined. Authorization is unchanged and unextended: the image rides `fleetVehicle.view`/`.edit`, and a fleet ADR-023 file authorizer makes the platform's own file endpoints ask the same question. Two events added, both stable on arrival and published post-commit: `fleet.vehicleLicenseImage.uploaded/.deleted` — 24 fleet events in total. |
| 2026-08-22 | 1.19 — **Maintenance workshop entry/exit enhancement** (owner request, PR #282; no new entity, no new status, no new permission). The visit gains two fields (§2.6): `exitOdometer`, the counter the vehicle leaves on — **required at check-out**, `≥` the entry reading, and a **breaking change** to `POST /fleet/maintenance/:id/check-out` for external callers — and `sparePartIds`, catalog references replacing free text. The alarm baseline moves with it (§4.4/FR-3): a closed visit is measured from its exit reading, falling back to `odometerAtService` for visits closed before that reading existed, and an open visit is still never a baseline — one derived source, so the vehicle profile, the odometer register's since-service column, the alarms board and both sweeps all agree. Legacy free-text `spareParts` stays accepted and displayed, stored verbatim with no string→id conversion and no data migration. The screen gains server-side filtering across ten questions (check-in and check-out ranges, vehicle code by registry search, driver, workshop, work type, spare parts, notes, counter range, and the open/closed status), and shows the roster DRIVER for the check-in day beside the two CUSTODY employees — which the design had not previously distinguished (§4.2) — with custody resolved from the authenticated user rather than typed in. Visit lifecycle is unchanged: `open` ↔ `closed` remain the whole status, and the derived alarm level is documented as a vehicle property, not a visit status. |
| 2026-08-23 | 1.20 — **Workshop drivers recorded on the visit** (owner request; no new entity, no new permission). §2.6 gains `driverInEmployeeId` and `driverOutEmployeeId`: the driver is now chosen explicitly and **required** at check-in and again at check-out, and STORED — the duty roster is a plan that can be re-planned, which is a different claim from who actually brought the car in or drove it away, so the maintenance list stopped joining the roster for it. Both are breaking additions to `POST /fleet/maintenance` and `POST /fleet/maintenance/:id/check-out`. Reopen clears the exit driver with the rest of the exit; the driver filter matches EITHER end; visits predating the fields read `null` and are never back-filled by guessing. The custody pair stays exactly what it was — who PERFORMED the check-in and check-out, resolved from the login — and is documented as distinct from the drivers (§4.2), which is the confusion this slice removes. The maintenance grid is the eleven columns of §12 and nothing else: «اسم السائق» carries the two drivers stacked, entry above exit, and neither custody nor the exit reading appears in it. The exit reading keeps its role unchanged as the closed-visit alarm baseline (§4.4). Filters: one input per date and no counter filter. |
| 2026-08-24 | 1.21 — **Fixed crew (الطقم الثابت)** (owner request; new screen + new collection, **no new permission and no change to the daily roster**). §2.7b adds `fleet_fixed_crews`, one row per vehicle under a unique index, holding the same two driver slots §2.7 uses and nothing else — no date, no mission, no notes. It is a separate row rather than a dateless §2.7 row because that collection's identity IS the pair (vehicle, date): a sentinel date would be read as a real day by both `findForDate` (the roster board) and `findForVehicleOnDate` (the workshop check-in). §4.5b adds `/fleet/fixed-roster` behind the existing `fleetRoster.view`/`.plan` grants, following the `/fleet/maintenance-alarms` precedent of a routed sibling screen with no PageDef of its own. The board is vehicle cards with two labelled drop zones and one undivided pool of every active driver profile; assignment is native HTML5 drag-and-drop (no library added), and a drop always releases the driver from wherever they were, so the same person can never hold both slots of a car nor two crews. Saving is explicit — a drag edits a draft, the screen shows «لديك تغييرات غير محفوظة», and only «حفظ» writes the CHANGED rows, so a move sends both sides and the service checks exclusivity against the end state exactly as FR-7 does, refusing with the row to release named. Availability is deliberately NOT consulted: the seam's two dateless checks (a fleet driver profile, active) are kept because they are what fills the pool, and its three date-dependent verdicts have no question to answer on a board with no date — which is why this screen has no unavailable section. FR-5 likewise does not apply (its rule is an open visit *covering this date*); the workshop badge is shown as context only. The daily roster keeps its date picker, its availability split and every rule it had. |
| 2026-08-26 | 1.22 — **Fixed crew gains «نوع المهمة» and «ملاحظات», and the mission catalog is corrected** (owner request; no new entity, no new permission, no change to the daily roster or to maintenance). §2.7b's table now records the two fields §1.21 said the row would not carry: `notes`, and `missionTypeId` — a reference to the **`missionType`** catalog (أنواع المهمات), the same vocabulary §2.7's own mission column reads, validated on save by `findActiveOfKind(id, 'missionType')` exactly as the daily plan validates its own. Both are nullable and neither is part of identity. **The correction:** the field shipped pointing at `workType` (أنواع الأعمال) — the workshop's vocabulary, which carries `countsForAlarm` and names maintenance jobs — so a column labelled «نوع المهمة» offered «صيانة» as a car's standing mission. The two catalogs are different nouns, not two spellings of one, and no authoritative correspondence between them exists anywhere in the system. So the values written under the old name are **retired, not remapped**: `npm run fleet:fix-crew-mission` reads by default (reporting every distinct legacy id, what the catalog says it actually is, and the mission vocabulary a reader will choose from), and `$unset`s the field only under an explicit `--commit`. Nothing is translated into a mission type, because inventing a mapping would assert onto a vehicle a standing mission no human chose; a cleared field reads as "no mission type", which is what is true. The audit trail is deliberately untouched — entries recorded under the old key are what was true at the time, and rewriting them to match a later decision is the one thing an audit log must not do. `fleet_maintenance_visits.workTypeId` is a different field on a different collection and is correct; the retirement is filtered by collection, and an integration test proves every maintenance work type survives it. |
| 2026-11-09 | 1.23 — **Accidents v2, the car card, and «الفرع» on the workshop register** (owner request, approved «موافق طبق PR ولما CI يخضر أدمج»; no new entity, no new permission, no migration, no data changed). **Accidents.** §2.8 now records the transfer fields the collection already carried (`transfersIn`, `transferredIn`, `transferredOut`) and the derived «إجمالي المتبقي»; §13-Q9 is marked answered with `remaining = amountCollected + companyCost − paidAmount + transferredIn − transferredOut`, derived on read and stored nowhere (H10's fate follows). §4.6 gains «Transfers between cars»: the owner-approved plan (`planTransfer`, replacing `coverDeficit`) — the amount typed, or left empty for the whole negative; his picks first in his order, then the system's from the smallest balance, each to zero, every row tagged «اختيار يدوي» / «اختيار تلقائي»; «تغطية السالب كله تلقائياً» kept («لا سيب الزرار»); all the cars short allowed with an amber note; a stop at 20 giving cars. It **partly reverses the 2026-10-01 rule «مش انا اللى هكتب المبلغ الماخوذ»**, under which the amount was never typed. The server now caps a take at the receiving file's negative (`FLEET_ACCIDENT_TRANSFER_OVER_DEFICIT`), and the short refusal moved from an English `BUSINESS_RULE_VIOLATION` to `FLEET_ACCIDENT_TRANSFER_SHORT`, both 422 with their figures in `details`; `GET /fleet/accidents/car-balances` drops soft-deleted cars before matching codes and matches an old-book code by the save's rule (spaces as one, Latin case ignored), so the list never offers a car, or a figure, the save refuses. The board and the form take the approved samples' look («شكل تعديل الشاشه بتاعت الحوادث تمام»), and the board reads the whole car list only under `fleetVehicle.view`. **The car card.** «عاوز لما اماوس يقف على كود عربيه يجيب بيانات زى اما اقف على اسم السواق نفس الموضوع كدا»: on every Fleet register table and board chip that shows a car code, never inside a picker, a filter or a form dialog. It shows the code, the type, the status (or «في الورشة»), «اللوحة», the car's «الفرع», «نوع التشغيل», «السائقون اليوم», «انتهاء الترخيص» and «آخر قراءة عداد» («تمام وزود اخر عداد»). Only readers with `fleetVehicle.view` get it; the drivers' line also needs `fleetRoster.view` and `fleetDriver.view`, the reading's line `fleetMaintenance.view` or `fleetOdometer.view`, and a line its reader cannot see is left out. Nothing is fetched until a card first opens, and then only lists the pages already share, plus one small new read for the reading: `GET /fleet/odometer/latest-readings` (`fleetOdometer.view` or `fleetMaintenance.view`) gives every registry car's last reading whatever its status, the alarms' own figure, because the alarms list covers active cars only and a car out of service would have read «—». A row with no registry car gets no card. One card is open at a time across driver and car cards: the driver card's hover layer became a shared piece that places the card by the page's direction. The platform's org-unit `/options` takes `?includeInactive=true` so a closed branch can still be named; the pickers keep the active list. **«الفرع» on the workshop register.** «عاوز الفرع اللى العربيه متعينه عليه مش الفرع اللى فيه الصيانه»: the CAR's branch (`vehicle.branchId`), joined on read like the car's operation and never stored on the visit, so §2.6 is unchanged. `FleetMaintenanceVisitDto` gains a required `branchId: string | null` (null for an old-book visit with no registry car or a car with no branch; a soft-deleted car keeps its branch), on the list rows and on the check-in, check-out, reopen and update answers. The column sits right after «نوع التشغيل», named from a list that includes inactive branches, and the Excel export carries it in the same place. |
| 2026-11-10 | 1.24 — **«سائق الخروج» correctable in the visit's edit** (owner request «دلوقتى عاوز ف الصيانة عاوز اقدر اعدل السواق التانى اللى هو سائق الخروج»; no new entity, no new endpoint, no new permission, no new event, no migration, no data changed). `PATCH /fleet/maintenance/:id` gains an optional `driverOutEmployeeId`: on a CLOSED visit only (an open visit answers 400 on `body.driverOutEmployeeId`, code `INVALID`; check-out sets it; a copy read before the visit was reopened answers 409 `STALE_DOCUMENT` instead), a correction and never a clear (`null` refused), checked against the HR directory only when it differs from the stored driver, behind the same `fleetMaintenance.edit`, version check and `update` audit as the rest of the edit (§2.6, §4.2). Before, a wrong exit driver could only be fixed by reopening the visit, which also clears the exit date, the exit reading and the custody, and checking it out again. The edit dialog shows «سائق الخروج» right after «سائق الدخول» on a closed visit, prefilled with the stored driver, and sends it only when the edit changed it. On an old visit with only the book's spelling, the chosen employee is recorded and shown; `driverOutName` is left as it was. Reopen still clears the exit driver, check-out still requires it, and `outDate` stays non-editable. |
| 2026-11-18 | 1.25 — **«الطقم الثابت» in the look of «تعيين السيارات»** (owner request «واعمل ديزاين شاشة الطاقم الثابت زى التعيين اليومى», sample approved with «1 ب / 2 ج», then «انت لسه معملتش بيدج الطاقم الثابت»; no new entity, no new endpoint, no new permission, no new event, no new contract field, no migration, no data changed). §4.5b rewritten as built: the daily board without a day — on a computer the table with the drivers panel beside it, below 1280 px the cards and sheets in code order; a draft that survives a reload, «تراجع» (50 steps, in memory), the save bar with the edited codes, the swap of the two seats, the move promised under the seat; the page header on top at every width with no actions, the board's one Excel control (answer 2 ج); no availability flag for a standing member (answer 1 ب); the workshop car still editable. The fixed save's refusals gain `details` (`FIXED_CREW_DRIVER_HELD` + `FIXED_CREW_HOLDER` in scope, `FIXED_CREW_VEHICLE_NOT_ACTIVE`, `FIXED_CREW_PROFILE_INACTIVE`, `FIXED_CREW_NOT_A_DRIVER`, `FIXED_CREW_MISSION_INACTIVE`) — same status, code and message (an out-of-scope holder is no longer named by its id in it), no names — and the screen says each in Arabic, naming the driver and the holding car. A driver held on a car off the board is listed, never offered to a seat (the daily rule). The daily screen is unchanged: its shared pieces gained optional props whose defaults draw it as before. |
| 2026-11-22 | 1.26 — **«الطقم الثابت» without a page header** (owner request, over a picture of the header: «الجزء اللى فوق دا شيله بتاع العنوان واللى فوقه»; no new entity, endpoint, permission, event, contract field or migration). §4.5b: the breadcrumbs, the title and the divider are gone at every width, reversing answer 2 ج; the board's first row (the car count and the Excel pill on a computer, the car search and the Excel button on a phone or a tablet) is the top of the page, and only a visually hidden h1 stays. The daily «تعيين السيارات» is unchanged. |
| 2026-11-23 | 1.27 — **Figures: Latin digits in both languages, and the car record's «المخالفات» count** (owner request: «اى ارقام خليها بالانجلش حتى لو عربى», «اى ارقام بالانجلش», «انا عاوزك تعدل حاجات الحركة فقط»; on the car record «أيوه صلحها» and «اه»; no new entity, endpoint, permission, event, contract field or migration, no data changed). §12 gains «Figures: Latin digits in both languages (2026-11-23)»: every figure of the Fleet screens, their print and Excel sheets and the custody Word letters in 0-9 through the module's own `lib/fleet-figures` (the shared helpers untouched, every other module unchanged), the module-wide guard `fleet-latin-figures.spec.ts`, and its named exceptions (Operations' zoom readout, five name-only `ar-EG` formatters, identifiers, typed text, numeric Excel cells, native date inputs, the insurer's printed year box). The car record's «المخالفات» is the rollup of the two halves its link opens, by code, old-book rows included; its four counts take Arabic's five forms. §10-H3 (input normalization) is unchanged. |
| 2026-12-08 | 1.28 — **«إضافي السائقين» — drivers' extra shifts** (owner request: the day a driver worked an extra shift and its «التمام», a filtered table, edit and delete, «إضافي واحد بس في اليوم», and for a period each driver's name with how many he had; new screen, new collection, new catalog kind, four new permissions; no event, no migration, no data changed). §2.4b adds `fleet_driver_extras` — one row per driver per Cairo calendar day (UTC midnight; the contracts' `day` reduces an instant to its Cairo day before the period's rules run, so the summary's 366-day cap and the end-before-start check count Cairo days), «التمام» a reference to the new `extraShiftDuty` kind (§2.10, seeded with ATM, «عمليات», «احتياطي»), the one-a-day rule held by the partial unique `ux_driver_day` (409 `DUPLICATE`, on create and on an edit that lands on a taken day; a delete frees it), and `ix_list_date` / `ix_date_driver` for the register and the summary. §3 gains its line, §7 the page `fleet.driver-extras` with `fleetDriverExtra.view/create/edit/delete` — the period summary on `view`, «التمام» readable under `view`, and the drivers' roster still `fleetDriver.view`'s: `/fleet/people` was deliberately not widened, so a role for the page needs that key too. §12 records the screen. |
| 2026-12-13 | 1.29 — **«الرئيسية» opens by its own key** (owner request «انا عاوز كلمة الشاشة الرئيسيه دى اللى هى فى الحركة اللى هى الداش بورد اقدر افتحها لناس معينه وناس لا زى اى شاشة»; answers «اللي يخص شاشاته بس», «محدش لحد ما أديها», «دلوقتي في PR لوحده»; one new permission and one new page, no entity, no event, no setting, no migration, no data changed). `fleetDashboard.view` on the page `fleet.dashboard` («الرئيسية», first under «الحركة» in the roles editor) now guards the `/fleet` route alone, the navigation row «الرئيسية» (corrected from `fleetVehicle.view` only where still stored), and both dashboard reads before their section unions. Nothing inside the page changes: every part keeps its own key; a holder of the key with no part key meets the existing empty state. Nobody holds it after the deploy but the Super Admin role (which tracks the catalog); the owner grants it in the roles screen. §7's table and its new subsection record the decisions. |
| 2026-12-13 | 1.30 — **The odometer page reads each car's one row, and asks the alarm projection once** (owner, 2026-12-13: «فهرس جديد على {vehicleId, date}», «القراءة السابقة تتجاب بطلب صغير لكل عربية (آخر قراءة بس، limit 1)», «منع تكرار الطلب في الصفحة»; no new entity, no permission, no migration, no data changed). §2.5 records the odometer log's indexes and adds three partial on live rows — `ix_live_vehicle_reading`, `ix_live_vehicle_chain`, `ix_live_vehicle_date` — over which the alarm projection's per-car reads (latest and newest reading, the lower bound before a day, the days without a reading) are each a top-1 or a count per car, answering exactly what the fleet-wide `$group`s answered. `GET /fleet/odometer` hands back, in its `meta`, what a request that computed the alarm projection to order or filter by it computed anyway — the projection's rows for the cars on the page, and under an alarm filter, when asked (`withSummary`), the total — and the screen then asks neither `/alarms` nor `/summary`; it asks for the total only while it holds none for the filters, and the Excel walk never does; on a bare arrival it asks nothing until the remembered view is back. |
| 2026-12-08 | 1.31 — **«الفرع» on «العدادات» and «إنذارات الصيانة», and the alarm filter fixes** (owner requests «إضافة بيان الفرع فى شاشة العدادات + الفلتر» and «مشكلة فى فلتر الأصفر والأحمر في إنذارات الصيانة» → «أيوه صلّحهم كلهم»; no new entity, endpoint, permission, event or migration, no data changed). `FleetOdometerLogDto` and `FleetMaintenanceAlarmDto` gain a required `branchId: string \| null` — the CAR's branch today, joined on read. Both boards draw «الفرع» right after the car (no arrow) and in their Excel files; the odometer's branch filter is always on the bar, the alarms board filters the branch in the browser and remembers it, never a one-car view. The dashboard's alarm links carry `level` + `branch`, «فتح» on a row the car alone; the level filter names its picks, always «أحمر, أصفر» (owner 2026-12-13); «أيام بدون قراءة» sorts by the days. §4.4 and §12 ("الفرع" on «العدادات» and «إنذارات الصيانة») record it. |
| 2026-12-14 | 1.32 — **«فارق عداد الصيانة» in the alarms board's colours** (owner request «الاحمر والاصفر دول يكونوا فى شاشة العدادات درجتهم زى شاشة الانذارات», decided over the picture of the chip: «عاوز التصميم دا»; web only — no entity, endpoint, permission, event, setting or migration, no data changed). On «العدادات», the chip around a red or yellow car's figure on its newest reading wears the level badge's paint (`SOLID_TONE`: red-600 with white type, amber-400 with amber-950 type, in both themes) instead of the dim wash, and its ⓘ, dotted underline and focus ring follow the chip's type colour. The rows stay untinted: the whole-row reading shown beside it was not taken. §12 ("«فارق عداد الصيانة» in the alarms board's colours") records it. |
| 2026-12-08 | 1.33 — **«الأرقام» around Fleet** (the owner's decisions of 8 December 2026: each person chooses Latin, the default, or Arabic-Indic for the other modules; Fleet stays Latin; no Fleet behaviour changed, no new entity, endpoint, permission or contract field). Round 1 corrected four notes of §12's figures: the shared helpers write the reader's digits now (Latin by default) rather than `ar-EG`'s, Fleet's specs run as a reader who chose Arabic-Indic, the fuel reconcile's file picker writes sizes in the reader's digits, and Operations' zoom readout read «100٪» by default. Round 2 records how Fleet stays Latin as the other modules' counts start to follow the reader: `routes.tsx` puts every page inside `LatinFigures`, a number handed to a `fleet.*` text is Latin in `translate`, `FleetPager` always passes `latinFigures`, Operations' two boards use the shared `NumberedPager`, and the zoom readout's text `fleet.licenseImage.zoomLevel` no longer writes «٪» (the shared percent format writes the sign: «100%» / «١٠٠٪»), so rule (e) has no «٪» exception. |
| 2026-12-20 | 1.34 — **«إعدادات الحركة» saves with its own key, and «السنة» on the drivers' violations** (owner requests of 20 December 2026). (1) «انا عملت دور بالشاشات دى واديته ل اشخاص معينه الشاشات بتتفتح ومش بيعرفوا يعدلوا»: the settings values were saved through the platform's `PATCH /platform/settings/values`, behind `setting.edit` — the key that opens every setting in the system. The owner chose that the screen's own key opens them («صلاحية الصفحة نفسها تكفي»): `PATCH /fleet/settings/values` under `fleetMaintenanceRule.manage`, at whatever scope it is held (as the vehicle-type table on the same screen), accepts only a `FleetSettingKeys` key and only at organization scope, and writes through the platform settings service with `setting.edit` added for that one write (the ATM settings precedent, `atm/shared/settings-authority.ts`) — the value is still checked against the setting's declared schema and audited `platform.setting` with the caller as the actor. The platform route stays closed to these holders. The key's label now says so: «إدارة قواعد الصيانة وأنواع السيارات وإعدادات الحركة». «قوائم الحركة» needed nothing: its writes already ride `fleetCatalog.manage` alone. (2) «عاوز فلتر السنه عند السواقيين كمان»: the drivers' half of «المخالفات» gets the company half's «السنة» picker, first in its bar, several years ORed. `GET /fleet/violations`'s `year` becomes a list (a single year still parses, so saved and dashboard links keep working) over the existing per-year clause, so a fine counts in the year of its day or the year whose statement it was carried onto, and two years that are not adjacent never widen to the one between. The page's `dyear` key holds the list; a dashboard figure's year lands in the picker instead of the old chip. With six filters the drivers' bar is no longer `singleRow`: where the two halves sit side by side and the floors do not fit (about 1536–1900px) it wraps to a second line instead of running off the panel, and «السنة» has a 10rem floor so two chosen years read in full. |
| 2026-12-20 | 1.35 — **«المخالفات»: the drivers' Excel, print and footer follow the filter** (owner report of 20 December 2026: the drivers' Excel had fewer rows than the board counted, and its «الإجمالي» was only the owed part of the rows it listed; no new entity, endpoint, permission, event or migration, no data changed). The owner's decisions: «لا خلى المجهول ميظهرش» then «في الإكسيل والطباعة بس» — «مجهول» stays off the drivers' Excel and print as before, on the screen as before, with no note line — and «ما انا عاوز كل حاجه تظهر على حسب الفلاتر اللى انا عاملها». §12 gains ("«المخالفات»: the drivers' report and footer follow the filter"): the Excel and the print hold every fine of the filter, all pages (the press fetches the pages the board has not loaded with the board's own params, or the whole filter from page 1 when the board's first page has not arrived or failed; a board already whole sends nothing); the print tab opens inside the click with «جارٍ تجهيز التقرير…» and is filled when the rows are in, closed on a failure; both buttons are busy while a press prepares and a filter or sort order changed meanwhile builds nothing; «الإجمالي», the summary sheet's total and the printed total row are the sum of the fines listed (collected + owed under «الكل», owed under «غير محصّل», collected under «محصّل»). `FleetViolationsListMeta` gains `totalAmount` beside `outstandingAmount` (additive), computed over the list's own filter, and the footer «إجمالي السائقين» prints it; under the dashboard's owed links (`dset=false`) it is still the dashboard's figure. The company half is unchanged («الاجماليات بتاعت الجدول العربيه اللى خلصت تتطرح من الجدول»). |
| 2026-12-21 | 1.36 — **Every Fleet screen by the reader's branch** (owner, 2026-12-14: «انا عاوز شاشات الحركة تظهر الداتا على حسب الفرع بتاعه بس … شاشات السيارات شغاله كويس باقى الشاشات لا»; 2026-12-20, with production screenshots of «السائقون» listing every branch's drivers and «المخالفات» every branch's fines under the top bar's «اسيوط» / «طنطا» while «السيارات» showed that branch's cars only: «فى مشكلة فى بعض الشاشات ان ببقى عامل اسيوط مثلا بيجيب باقى الفروع … لاحظ برضو ان اللى فوق دى مش بتظهر غير اللى مفتوحله اكتر من فرع يعنى المفروض الداتا فى كل شاشات الحركة تظهر على حسب فرعه اتوماتيك»; no new entity, endpoint, permission, event, setting or migration, no data changed). §7 gains «Every Fleet screen by the reader's branch», the decisions A1–A8 as built: every Fleet route reads and writes inside the branches its own key reaches — a CAR record by its car's branch today (a driver fine by `homeVehicleId ?? vehicleId`), a DRV record by the driver's HR branch, a CARD record by its current car's branch — through one helper, `apps/api/src/modules/fleet/fleet-reach.ts`, and no Fleet controller calls `scopeSelector(` any more. The top-bar branch narrows every board and write as it narrowed «السيارات» (A4). An id outside the reach answers 404 with a missing id's body, a «الفرع» outside it an empty page, a car filed outside it 400 `OUT_OF_REACH`, and a driver write asks the driver's reach before it looks him up, so another branch's employee and an unknown id answer alike (A3). Rows with no branch and the company-wide tools (the custody fund and memos, licence expenses, the fuel-sheet reconcile, the card-number repair, the go-live log) answer organization-wide holders only, 403 otherwise (A2). A department grant counts as its whole branch, and a branch role keeps its home branch beside a department copy (A6). `/fleet/people` names every driver and sends the phone, address, governorate and hire date inside the reach only (A5). The dashboard counts every card over the narrowest reach of the reader's dashboard keys; an `own` reader's cards are empty, and a branch-level holder gets no custody-fund or licence-spend section. A route census spec lists all 187 Fleet routes — 117 CONFINED, 38 ORG_ONLY, 32 NO_BRANCH, each with its reason — and proves each of its checks against counter-examples; two integration matrices (reads, writes) run five readers, and the top bar, over fixtures in two branches. Web (A7): the «الفرع» filter on the 12 boards offers only the reader's branches and hides for one; the driver pickers offer his branches' drivers; the vehicle form offers the branches the create / edit key reaches; `RequireOrgWide` closes the 15 company-wide routes to anyone not organization-wide. §7's rows for «الرئيسية», «السيارات» and «السائقون», the `/fleet/people` note and the data-scope paragraph now say so. Built on 1.34 and 1.35: `PATCH /fleet/settings/values` is NO_BRANCH (the screen's own key at any scope), and «المخالفات»' two sums, `meta.totalAmount` and `meta.outstandingAmount`, are taken over the page's confined filter, so a branch holder's «إجمالي السائقين» adds his branch's fines only. The menu (2026-12-21): «العهدة», «مصروفات العهدة», «مصروفات التراخيص» and «مطابقة أرصدة الكروت» are listed only to an organization-wide holder of their key — `FLEET_ORG_WIDE_SCREENS`, declared as the Fleet manifest's new `orgWideScreens` and honoured by the platform's navigation resolver, no Fleet name in platform code. Known limits recorded: the browser knows one reach per account; a sub-page of a company-wide screen opened by an old link still shows the forbidden page. After review (2026-12-21): the dashboard's «مطابقة أرصدة الكروت» links (quick links, fuel-sheet card) and the custody period's «مصروفات العهدة» link ask the organization-wide grant, the writes inside the company-wide tools ask their second key organization-wide as their routes do, and «إنذارات الصيانة»' «الفرع» offers the union of its two keys' reach. |
| 2026-12-21 | 1.37 — **«المخالفات» for a branch user: only the «مجهول» drivers' fines, and «حدد السائق»** (owner, 2026-12-14, decisions B1–B6: «مخالفات السائقين المجهول بس او اللى كان مجهول وهو عدله وميقدرش يعمل اى اكشن غير انه يغير اسمه السواق من مجهول لاى اسم», the drivers to pick his branch's only, and «أيوه اديها» for the branch users he named; owner, 2026-12-21, on a picture of the screen as a one-branch user: «اولا انا مش عاوز المبلغ يكون تحت الفلاتر يكونوا كلهم صف واحد. ثانيا انا مخالفات السيارات متظهرش لو ليه فرع او فرعين لازم اللى تظهر عند يكون الشركة كلها + مخالفات السواقيين اللى هتظهر على حسب المخالفة على عربيه معها فى الفرع ولا لا ولما يظهر السواقيين يظهر اللى مجهول بس وهو يعين عليه سواق», then «متغيرش شكل نوع المخالفات دى ف الجدول سيبها زى ما هى» and «وخلى شكل الفلاتر زى ما هى»). §7 gains «المخالفات» for a branch user. New key `fleetViolation.nameDriver` («تحديد سائق المخالفة المجهولة»). FULL mode (both halves, as before) is for an organization-wide holder of `fleetViolation.view` only; anyone else who opens the page — the view at a branch or department, or `nameDriver` alone — gets the NARROW screen: the drivers' half alone at full width, read-only, with a «الحالة» column and no totals, print, Excel, counting bar or other action, listing only the drivers' fines on his cars (`homeVehicleId ?? vehicleId`) that are «مجهول» (`isUnknownFleetDriver`; «اسم غير مربوط» is not) or that he named («حددته أنت»). The server forces those rows whatever the query asks (`GET /fleet/violations` on `authorizeAny(view, nameDriver)`), and every other violations route — the statement board and nine writes — is organization-wide only (`fleetOrgWideOnly`). New `PATCH /fleet/violations/:id/driver` names an «مجهول» fine's driver once, from the drivers of its car's branch (current or departed): 404 outside the reach or on a company row, 409 once named (decided at write time), 400 `DRIVER_OUTSIDE_BRANCH`; old-book and collected fines can be named; audited; signalled to the car's branch (`fleet.violationNaming` and `fleet.violation`). New `GET /fleet/violations/:id/driver-choices`. Two stored fields, `driverNamedBy` and `driverNamedAt` (§2.9; no backfill; a full edit that changes the driver clears them). The census: 189 routes — 109 CONFINED, 48 ORG_ONLY, 32 NO_BRANCH. Web callers that would now meet a 403 are hidden for a branch reader (the vehicle record's count, the driver profile's notes); the Fleet dashboard is unchanged. The drivers' filter bar keeps its look: one row at 1920×1080 side by side and when the half is alone (measured), still two lines side by side with a period chip. A one-off boot step, `go-live:violation-name-driver-grants:v1`, gives the key to the one branch role that reads the odometer; it holds and changes nothing when more than one role matches, does nothing when none does, records counts only and is audited under the seeding admin (`docs/09-guides/railway-deployment.md` §4b). |
| 2026-12-22 | 1.38 — **«السيارات» and «السائقين» for a branch user: no edits, only the licence date and picture** (owner, 2026-12-22, on a picture of «السائقين» as a branch user: «عاوز ميعرفش يعدل على اى حاجه فى شاشة السيارات و يقدر يرفع صورة رخصه بس لسواق او يعدل تاريخ انتهاء الرخصه» and «الكلام دا على اى حد مفتوحله فرع او اتنين بس مش مهندسين او الشركة كلها فهمت ؟»; his answers «كل فروعه», «السيارات والسائقين» and «التحديث يديهم»; the licence rules of 2026-12-14 still bind, and the car licence picture key planned then is dropped). §7 gains «السيارات» and «السائقين» for a branch user, decisions C1–C12 as built. New organization setting `fleet.edit.fullEditBranchName` (default «المهندسين»), resolved by name (Arabic or English) against live active branches on every request, as the default branch is; a name that matches no active branch exempts nobody. A writer of `fleetVehicle.create`, `.edit`, `.changeStatus`, `.delete` or `fleetDriver.manage` below organization scope whose grant does not reach that branch is RESTRICTED: the seven car writes (create, edit, status, delete, the licence picture's upload, wand and delete) and the four full driver writes (create, edit, the licence picture's upload and delete) answer him 403 with a `<key>@fullEdit` denial row (`fleetFullEditOnly`, `apps/api/src/modules/fleet/fleet-full-edit.ts`), and the car and driver file authorizers refuse him a write. A grant that reaches the branch counts on all the holder's branches, whatever the top bar shows («كل فروعه»); a department grant counts as its branch. Every other Fleet screen is unchanged. New keys `fleetDriver.editLicenseExpiry` («تعديل تاريخ انتهاء رخصة السائق») and `fleetDriver.uploadLicenseImage` («رفع صورة رخصة السائق أو تغييرها»). New `PATCH /fleet/drivers/employee/:employeeId/license-expiry` (`{ licenseExpiresAt, version }`: a calendar day from 2000-01-01 to 20 years from today, never `null` or empty — 400 — and 409 on a stale version) and `POST /fleet/drivers/employee/:employeeId/license-image` (upload or replace, never delete; 422 for a wrong type or size, before any file is opened; a multipart `version`, 409 when stale), each under its key or `manage`, restricted or not, inside the reach (404 outside it: `manage`'s reach, or the narrow key's cut to the `fleetDriver.view` reach). A driver in a driving seat with no file gets one carrying that one fact. The platform's file routes stay closed to these holders whatever `file.*` keys they hold (a one-file context only the Fleet service makes). New `GET /fleet/edit-rights` answers the caller's five full-write rights, and the web draws the buttons by it: «السيارات» read-only for a restricted writer; on «السائقين» a date pen and an upload or replace (with a confirm step) on his branches' drivers, files or not; «إعدادات الحركة» shows the new setting with its own hint, and the default-branch hint only under its own field; only an organization-wide holder of `fleetMaintenanceRule.manage` changes it (403 for anyone else, the box greyed). A one-off boot step, `go-live:driver-licence-narrow-grants:v1`, gives both keys to the one role Part B's rule picks; it holds and changes nothing when more than one role matches, does nothing when none does, records counts and one boolean (`roleHoldsDriverView`) only and is audited under the seeding admin (`docs/09-guides/railway-deployment.md` §4b). The census: 193 routes — 112 CONFINED, 48 ORG_ONLY, 33 NO_BRANCH — with the `FULL_EDIT` overlay of the eleven full writes (rule H). |
| 2026-12-22 | 1.39 — **The fuel card's PIN is sealed at rest** (DB-6; no new entity, endpoint, permission or contract field, and nothing changes on a Fleet screen). `fleet_fuel_cards.password` is legacy: every write seals the PIN into `passwordRef` under a context that names the card, and the api's boot seals and clears the PINs already stored. A PIN that another replaces — on this release, or on an earlier one after a rollback — is kept, sealed, in `passwordKeptRefs`. «تصحيح أرقام الكروت» opens a PIN in memory and seals it again for the card that receives the number (it used to copy the stored value). A changed PIN gets an audit line with neither value. New scheduled task `fleet.rotateFuelCardPinKeys` (02:40), new index `ix_sealed_pin_key` ([database design §4B](../05-database/database-design.md)). |
