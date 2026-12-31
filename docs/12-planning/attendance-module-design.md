# Attendance Module — Design (v1.3, IMPLEMENTED — D12 model settled, transport open)

> **Status (v1.2, 2026-08-16): AT-1 → AT-7 are implemented and merged on `main`.**
>
> §0's decisions D1–D11, and the two P-HR-01 boundary decisions **D-PR-01** (conventions: ADR
> numbering, two-segment permission keys, `hr.attendance.*` setting keys) and **D-PR-07 Option A**
> (the Payroll Run owns the freeze trigger), were approved by the owner on 2026-08-12 and have
> since been **built**. §16 reconciles this document against `main` line by line.
>
> The v1.1 sentence *"no implementation exists or may begin until the owner approves this revision
> and the document is marked frozen"* is **superseded**: implementation proceeded, and code cites
> this document as "frozen design v1.1". v1.2 counted six such files; at v1.3 the count is **26**,
> across the API, the web and the seed — the citation spread while the document stayed unmergeable.
> This revision closes that gap by landing it.
>
> **What v1.3 changes.** This revision lands the document on `main` for the first time, and
> closes **the half of D12 that the owner has now ruled on**. It changes no section numbering:
> production code cites this document by section, and a renumber would break every citation it
> was written to make openable.
>
> **Nothing is left open.** D12-T — the transport — was answered on 2026-08-31 from the physical
> unit, a real 12,732-row export and the owner's statement about the network. §17.4 records each
> fact with what established it, including the measurement showing the vendor's file export is
> unusable and why that makes the device's own push the ingestion path.
>
> HR order: Attendance → Payroll → Training → Performance → Medical → Termination.

> **Working times are off (v1.7, owner ruling of 2026-12-23).** For now a day is a check-in and a
> check-out: shifts, department hours and the default pattern are kept and measure nobody. §19 says
> what that changes. Read every «expected», «late» and «shift» below as describing the module with
> `hr.attendance.workingTimesEnabled` switched **on**.

Attendance answers one question per employee per day: **were they where they were meant to be, for
as long as they were meant to be?** Everything else here — devices, shifts, grace periods, overtime,
corrections — exists to make that answer defensible enough to pay someone from.

---

## 0. Decisions — SETTLED (owner rulings, 2026-08-12)

These are product decisions, not implementation details: each one changes the collections, the
events or the permissions. **All eleven were ruled on by the owner in P-HR-01.** Three carry
refinements beyond the original proposal (D6, D7, D10 — marked below); the rest were approved as
proposed. The rulings in this table are binding on the implementation.

| # | Question | Owner ruling | Why, and what it costs to change later |
|---|---|---|---|
| **D1** | Where do punches come from? | **APPROVED — device import + manual entry** in v1; a web self-punch exists behind `hr.attendance.selfPunchEnabled`, default OFF. Every punch carries its `source`. | The record's provenance is stored per punch, so adding a source later is additive. Deciding *late* is cheap; deciding *wrong* is not — a self-punch without geofencing is an honesty system. |
| **D2** | How is "meant to be" defined? | **APPROVED — shift templates** (start, end, break, grace) assigned to an employee over dated intervals (`fromDate → toDate\|null`), with a per-date override | Alternative — a fixed daily schedule on the employee — cannot express rotating security/driver shifts, and this company runs both. Templates subsume the simple case. |
| **D3** | Does a day belong to the calendar date of the **first punch** or of the **shift start**? | **APPROVED — shift start.** A shift starting 31 July 22:00 and ending 1 August 06:00 is one working day owned entirely by 31 July — and therefore by July's payroll period. | A night shift crossing midnight is one working day, not two halves. This choice is baked into the day-record key and is expensive to reverse. |
| **D4** | Lateness | **APPROVED — grace minutes per shift, then raw late minutes only.** No tiers and no monetary deduction logic inside Attendance, ever. | Tiers (5/15/30) are a payroll deduction policy, and Payroll is the module that should own money. Attendance records the minutes; Payroll decides what they cost. |
| **D5** | Overtime | **APPROVED — derived automatically from punches, paid only after approval.** Attendance owns the quantity and its approval; Payroll owns the price and the multipliers. | Recording without approving loses nothing and gives Payroll a truthful number. Auto-approving spends money without a decision. |
| **D6** | Missing checkout | **APPROVED, with a refinement:** the day closes as **`incomplete`**, never guessed — and an `incomplete` day inside a period being calculated **blocks that employee's payroll calculation** until a proper regularization resolves it (see §4). **v1.3: the second half was reopened as D6-R and RULED as option C — the day is named on the payslip rather than blocking it. §4 records the ruling and why A was not taken.** | An assumed 8-hour day is an invented fact that reaches a payslip. `incomplete` is visible and correctable — and it must never be silently priced. |
| **D7** | Who fixes a wrong record? | **APPROVED, with a refinement: two approval steps, not one.** A regularization goes request → **manager approval → HR approval**, mirroring the Leave chain (`pendingManager → pendingHr`) exactly — not manager-only. HR may still edit directly with a mandatory reason. Post-freeze corrections are `postFreeze` adjustments only — never a restatement (see §7). | Mirrors the Leave request model exactly, so approvals and notifications reuse existing machinery. |
| **D8** | Punching at another branch | **APPROVED — allowed and recorded** (`branchIdAtPunch`), flagged when it differs from the employee's branch. Payroll and any GL split use the **employee's** branch per ADR-015, never the punch's. | Cash-transport and fleet staff genuinely move. Blocking it would make the honest case impossible; flagging it makes the dishonest case visible. |
| **D9** | Raw device events | **APPROVED — immutable, kept forever.** No edit, no delete; a wrong punch is superseded via `supersededBy` with the original retained as evidence. Derived day records are recomputable from them. | The raw event is the evidence. Retention policy can be added later; deleting evidence cannot be undone. |
| **D10** | What does Payroll read? | **APPROVED, with the contract made explicit:** frozen daily rows are the **only** interface — Payroll never re-derives attendance from punches. The formal per-row contract is §15.1. | Same shape as Leave's `paidBreakdown` — one uniform dated feed, no config re-derivation downstream. |
| **D11** | Ramadan / seasonal hours | **APPROVED — deferred.** When built, seasonal hours arrive as **dated shift-template variants** — never as Payroll pricing rules — so the derived quantities change at the source and the money side stays untouched. | Recognised, deliberately postponed. Flagged so it is not "discovered" mid-Payroll. |

Two boundary decisions taken alongside §0 in P-HR-01 are folded into this revision:

- **D-PR-01 (conventions).** ADR numbers move to the next free sequence (§11); permission keys
  follow the platform's two-segment `resource.action` generator (§6); setting keys follow
  `hr.attendance.*` (§9).
- **D-PR-07 Option A (freeze ownership).** The **Payroll Run owns the freeze trigger**: its
  transition to `calculating` invokes the attendance freeze internally. No standalone admin
  freeze endpoint in v1, and **no unfreeze at all** (§4).

---

## 1. Boundary & integration

Placement: `apps/api/src/modules/hr/attendance/` (features behind ADR-003 barrels: `shifts`,
`punches`, `day-records`, `regularizations`, `overtime`). Web:
`apps/web/src/modules/hr/attendance/`.

Dependency direction: `attendance → employee-management → recruitment → platform` (acyclic).
`work-calendar` is consumed as the **sibling shared feature it was deliberately built to be** —
Leave's design §1 placed it outside leave-management for exactly this reason. Not one line of it
changes.

Integration points — **exhaustive list**:

1. **Reads** employee facts: `employment.branchId`, `departmentId`, `status`, hiring
   date, employment periods. No writes to any employee field, ever. Who manages them, for a punch
   correction's first step, comes from `hr/reporting-lines`.
2. **Reads** `work-calendar`: `weekendDays()` and `listHolidays(from,to)` — a weekend or a holiday
   is not an absence, and a weekend somebody scanned on is a day at work (§4). Used as-is; no new methods required.
   **Subscribes** to `hr.holiday.changed` (a holiday added, moved, switched on or off, or removed):
   the days already written for its dates are derived again. No day is written for a date that has
   none, and a frozen day stays as it was paid.
3. **Reads** the Cairo date rule from `hr/shared/business-date` (`cairoToday`, `toDateOnly`,
   `dateOnlyIso`, `isoWeekday`, `addDays`). Attendance introduces **no second notion of "today"**.
4. **Subscribes** to `hr.leave.started` / `hr.leave.ended`: a day covered by approved leave is
   classified `onLeave`, never `absent`. This is the contract Leave's §15 already published.
5. **Subscribes** to `hr.employee.exited`: stop expecting attendance from the exit date; close any
   open shift.
6. **Timeline**: the employee profile timeline gains attendance rows via the same dynamic `import()`
   escape hatch the employee-file and leave sources use (BD-007 graceful degradation when absent).
7. Consumes Files (device import artefacts), Notifications, Audit, Settings, Scheduler.

**Explicit non-overlap with Fleet.** Fleet's `availability` feature (التمامات) records *operational*
driver unavailability for duty rostering. Attendance records *presence at work*. They answer
different questions for different readers and must not be merged; Attendance does not read or write
fleet collections, and Fleet keeps its own screens. Where a driver is absent, both facts exist
independently and legitimately — the HR record for pay, the fleet record for dispatch. **This is
called out because it is the single most likely place for someone to later build a duplicate.**

---

## 2. Domain model

Five concepts, in dependency order:

- **Shift** — a named pattern: `startTime`, `endTime`, `crossesMidnight`, `breakMinutes`,
  `graceInMinutes`, `graceOutMinutes`, `minMinutesForFullDay`, `minMinutesForHalfDay`. A catalog,
  admin-managed and seeded, exactly like leave types.
- **Shift assignment** — which shift an employee works, from a date, optionally to a date. The open
  interval is the current assignment. Per-date overrides live here too (one-day swaps).
- **Punch** — one raw event: `employeeId`, `at` (instant), `direction` (`in` | `out` | `unknown`),
  `source` (`device` | `manual` | `web`), `deviceId`, `branchIdAtPunch`, `importBatchId`,
  `recordedBy`. **Immutable.** A wrong punch is superseded, never edited.
- **Day record** — the derived answer for one employee on one *work date* (D3: keyed by shift
  start). Holds the resolved shift, first in, last out, worked minutes, late minutes, early-leave
  minutes, overtime minutes, and a `status`. **Recomputable at any time from punches + calendar +
  leave**; never the primary evidence.
- **Regularization** — a request to change a day record, with the same lifecycle as a leave request.

### Day record status

`present` · `late` · `earlyLeave` · `lateAndEarly` · `absent` · `onLeave` · `weekend` · `holiday` ·
`incomplete` (D6) · `dayOff` (rostered off) · `substituteDay` · `mission` · `other`.

The last three came with the status officers' outcomes
([P-ATT-SO](attendance-status-officers-design.md) §4.4), and so did a new source of `dayOff`, which
nothing derived any more. Each comes from a decision that settles the day outright, after leave, the
holiday and the weekend:

- `dayOff` from `markRest` («راحة»), with the `overriddenByManager` flag, which tells it from a
  weekend under the same words «يوم راحة».
- `substituteDay` («بدل») from `markSubstitute`, which names the day it replaces (`substituteFor`). A
  day off that is not deducted: in no payroll group and not a day expected of the employee.
- `mission` («مأمورية») from `markMission`: an attended day (`attendedDays` 1, worked minutes 0),
  by the owner's ruling (E-1, 2026-12-14).
- `other` («أخرى») from `markOther`, whose written reason says what the day was: neither attended nor
  absent, in no payroll group and not a day expected of the employee (E-10, 2026-12-29).

The list does not name `checkedIn`, `checkedOut`, `pending`, `noSchedule` and `noRecord`, which
later work added. `ATTENDANCE_DAY_STATUSES` in `packages/contracts/src/modules/hr-attendance.ts` is
the full list.

One enum, one value per day — the same discipline as the recruitment stage status (I10). There is no
parallel set of booleans.

---

## 3. Data model

Five new collections. **Zero changes to any existing collection.**

| Collection | Key fields | Indexes |
|---|---|---|
| `hr_shifts` | `code` (unique), `name{ar,en}`, times, grace, thresholds, `active` | `code` unique; `active` |
| `hr_shift_assignments` | `employeeId`, `shiftId`, `fromDate`, `toDate\|null`, `branchId` | `{employeeId, fromDate}`; partial unique on open interval |
| `hr_attendance_punches` | `employeeId`, `at`, `direction`, `source`, `deviceId`, `branchIdAtPunch`, `importBatchId`, `supersededBy\|null` | `{employeeId, at}`; `{importBatchId}`; unique `{deviceId, at, employeeId}` for import idempotency |
| `hr_attendance_days` | `employeeId`, `workDate`, `shiftId`, `status`, minutes fields (`worked`, `late`, `earlyLeave`, `overtime`, `approvedOvertime`), `leaveId\|null`, `flags`, `branchId`, `computedAt`, `frozenAt\|null` | **unique `{employeeId, workDate}`**; `{workDate, branchId}`; `{status}` |
| `hr_attendance_regularizations` | `employeeId`, `workDate`, requested values, `reason`, `status`, approver fields; `clientRequestId\|null` (offline mode S4, §7) | `{employeeId, workDate}`; `{status}`; `ux_clientRequestId` unique, partial on strings (§7) |

`branchId` is the ADR-015 data-scope field on every collection that carries one, denormalized from
the employee at write time — the same discipline every HR collection already follows. Per **D8**,
this is the **employee's** branch: `branchIdAtPunch` lives on the punch as evidence, and Payroll
and any GL split read the day record's `branchId`, never the punch's.

On the day record: `leaveId` links the covering leave request when `status = onLeave` (the paid
classification itself stays in Leave's `paidBreakdown` — it is not copied here); `overtimeMinutes`
is what the engine derived, `approvedOvertimeMinutes` is what the D5 approval released (always
≤ derived), and only the approved number ever reaches the feed; `flags` is a closed vocabulary
(initially `crossBranchPunch`, `manualPunch`) extended only by contract change.

The unique `{employeeId, workDate}` index is what makes recomputation safe: the engine upserts,
so running it twice cannot produce two answers for one day.

---

## 4. The derivation engine

The heart of the module, and the only place that decides anything.

```
inputs:  punches(employee, window) + shift assignment + work calendar + approved leave + employee status
output:  exactly one hr_attendance_days row per employee per work date
```

Order of resolution (first match wins — the sequence is the specification):

1. Employee not employed on that date → **no row**.
2. Approved leave covers the date → `onLeave` (half-day leave keeps the worked half).
3. Public holiday → `holiday`.
4. Weekend per `work-calendar`, and nobody scanned on it → `weekend`. **A scan makes it a day at work**
   (owner, 2026-12-28: «فى موظفين بيبصموا جمعة وسبت بيقولهم انهم اجازة !»): steps 5–8 read it like any
   other day, a manager's decision included, with no shift. Nobody was due on it, so it is never late,
   short or over, and it counts once as an attended day, in payroll too.
5. No shift assignment → `dayOff`.
6. No punches → `absent`.
7. Punch in but no punch out → `incomplete` (D6).
8. Otherwise compute minutes and classify `present` / `late` / `earlyLeave` / `lateAndEarly`.
   A late arrival whose required hours were completed is stored `present`, with no late minutes, and
   payroll reads it so. Attendance shows and counts it as late (owner, 2026-12-24): each resolved day
   carries `arrivedLateMinutes`, and `statusByArrival` in the contracts names the day from it.

Properties the implementation must hold, each of which becomes a test:

- **Idempotent** — recomputing a day yields byte-identical output.
- **Order-independent** — punches arriving out of order produce the same result.
- **Frozen days are never recomputed.** Once a period is frozen (`frozenAt`), the engine refuses
  to overwrite; a correction after freeze is a regularization that Payroll sees as an adjustment.
  This is the single most important guard in the module — without it, a late punch import
  silently changes a paid month.
- **Leave wins over absence.** A day cannot be both.

### Freeze ownership (D-PR-07, Option A — owner-approved)

**The Payroll Run owns the freeze trigger.** When a run transitions to `calculating`, it invokes
`freezePeriod(period)` on the attendance service **internally** — both are features of the `hr`
module, so this is an in-process service call, not an HTTP hop. Consequences, each deliberate:

- **No standalone admin freeze endpoint in v1.** A frozen period with no run, or a run over a
  fluid period, are both states that cannot be reached — the freeze and the calculation are one
  decision, guarded by one permission (the run's `calculate` grant).
- **No unfreeze, at all.** Unfreezing is a restatement wearing a different name. Corrections
  after a freeze go through the `postFreeze` regularization path (§7) and surface in Payroll as
  forward adjustments — never by re-opening the frozen rows.
- `hr.attendance.periodFrozen` is published on every freeze (§8), so downstream readers learn the
  boundary moved without polling.

### The `incomplete` rule at calculation time (D6 refinement — owner-approved)

An `incomplete` day is visible and correctable — and it is also **non-priceable**. If a period
being calculated still contains an `incomplete` day for an employee, Payroll **blocks that
employee's calculation** and reports the day in the run's errors, rather than guessing a worked
day or assuming an absence. The unblock path is a proper regularization (§7); nothing else
converts `incomplete` into money.

#### D6-R — SETTLED (owner ruling, 2026-08-31): the day is named, not blocked.

**The rule above was implemented only in its first half.** On `main`:

* `payroll/compensation/attendance-quantities.ts` names the statuses that mean "came to work" and
  states `incomplete` is *"deliberately absent"* — so the day contributes **0** to every quantity
  source. It is counted neither as attendance nor as absence, which is faithful to "never guessed".
* But **nothing blocks**. No run error, no refusal, and no warning: the compensation warning
  vocabulary is exactly `legacyAllowancesIgnored` · `netBelowZero` · `leaveDaysAlsoPriced`, and
  there is no `incompleteDay` among them.

So the outcome today is that an unfinished day **passes through the calculation silently** — it is
not priced, and nobody is told. The design wanted it loud; the code made it quiet.

**This was a divergence between a ruling and the code, not a bug in either.** Three ways to close
it were put to the owner, and the cost column was measured against `main` before the choice:

| option | what it means | measured cost |
|---|---|---|
| **A — block** | Payroll refuses to calculate that employee's line and reports the day in the run's errors, as v1.1 ruled | **larger than v1.2 stated.** `payroll-run.model.ts` carries counters and lifecycle stamps and **no error surface at all** — no error list, nothing per-employee. A is not a refusal bolted onto an existing report; it is a new structure on the run, plus a decision about what "a run cannot close" means for the lifecycle |
| **B — keep the current behaviour** | the day contributes nothing and the run proceeds | nothing changes; the silence is accepted as intended |
| **C — warn** | the day contributes nothing, and the payslip carries a new warning naming it | **one value in a closed vocabulary.** The surface already runs end to end: `payslip.model.ts` persists `warnings[]`, the DTO returns them, and `CompensationCard.tsx` renders them |

**RULED: C.** The unfinished day keeps contributing nothing — guessing what it was worth is a
labour rule nobody has granted this system, and that half of D6 was never in question — but the
payslip now carries `incompleteDay` naming it. The silence is what the ruling was aimed at, and
the silence is what C ends.

**Why not A, given v1.1 said so.** Two measured reasons, neither of them a preference. First, the
cost above: the run has nowhere to report a blocked employee, so A is a phase, not a patch.
Second, the timing: AT-D3 is not built, so no device writes punches yet and every attendance day
still arrives by hand — blocking payroll on unfinished days *today* would stop payslips at
exactly the moment the system is least able to prevent them. A stays available and is now cheaper
to decide, because C makes the days visible first: a block is a decision worth taking against a
count somebody has seen, not against one nobody can.

**What C deliberately does not do.** It does not repair the day, and it does not price it. The
unblock path is unchanged and is still a proper regularization (§7).

**The warning is raised only when attendance actually reaches that payslip's money** — at least one
line carrying a `quantitySource` — and only for days inside the employee's own employment. That
restraint is the same one `leaveDaysAlsoPriced` already uses. Without it the warning would appear
on every salaried payslip in any month somebody forgot to punch out, and a warning nobody reads is
a second silence wearing the first one's clothes.

---

## 5. API contracts

Mounted under `/api/v1/hr`. No new platform endpoints.

**v1.2 — this table now states what `main` actually mounts.** The rows the v1.1 draft listed all
shipped unchanged; four regularization rows were **added** by AT-5/AT-6 and were missing here.
Routers are mounted per feature at `/hr/attendance/{shifts,assignments,punches,days,
regularizations,overtime,export}`.

| Method | Path | Grant | since |
|---|---|---|---|
| GET/POST/PATCH/DELETE | `/attendance/shifts` | `attendance.manageShifts` | v1.1 |
| GET/POST/DELETE | `/attendance/assignments` | `attendance.assign` | v1.1 |
| GET | `/attendance/punches` | `attendance.view` | v1.1 |
| POST | `/attendance/punches` | `attendance.recordPunch` | v1.1 |
| POST | `/attendance/punches/import` | `attendance.importPunches` | v1.1 |
| GET | `/attendance/days` (range, filters) | `attendance.view` | v1.1 |
| GET | `/attendance/days/me` | own scope, ESS — no key | v1.1 |
| POST | `/attendance/days/recompute` | `attendance.recompute` | v1.1 |
| POST | `/attendance/regularizations` | own scope (`attendance.requestRegularization`) | v1.1 |
| POST | `/attendance/regularizations/:id/decide` | manager by relationship (step 1) / `attendance.decideRegularization` (step 2, HR) | v1.1 |
| **GET** | **`/attendance/regularizations/me`** | **own scope, ESS — no key** | **added, AT-6** |
| **GET** | **`/attendance/regularizations/pending-decisions`** | **by relationship — no key** | **added, AT-6** |
| **GET** | **`/attendance/regularizations`** (the queue) | **`attendance.decideRegularization`** | **added, AT-6** |
| **POST** | **`/attendance/regularizations/:id/cancel`** | **own scope** | **added, AT-5** |
| POST | `/attendance/overtime/:id/approve` | `attendance.approveOvertime` | v1.1 |
| GET | `/attendance/export` | `attendance.export` | v1.1 |
| GET | `/attendance/export/sheet` | `attendance.export` | one date of the daily sheet as rows, for its PDF report; audited like the CSV |
| GET | `/attendance/export/employee` | `attendance.export` | one employee's days and their sums, for their PDF; audited |
| GET | `/attendance/export/period` | `attendance.export` | a week or a month of branches, departments and sections, a line per person, for its PDF; 92 days at most, audited |

There is deliberately **no freeze endpoint** in this table: the freeze is invoked internally by
the Payroll Run (§4, D-PR-07 Option A), so it carries the run's own grant rather than one of its
own. **Verified on `main`:** `freezePeriod()` has exactly one production caller, the port at
`payroll/runs/attendance-freeze.port.ts`, and the string `unfreeze` appears nowhere in the
repository except in comments that say it does not exist.

Every mutation returns the updated aggregate; list endpoints follow the standard `Paginated`
envelope. Zod at every boundary, types inferred not duplicated.

---

## 6. Permissions

Keys follow the platform's two-segment `resource.action` generator (D-PR-01) — the same
`declarePermissions('hr', 'attendance', …)` recipe every HR resource already uses:

`attendance.view` · `attendance.manageShifts` · `attendance.assign` · `attendance.recordPunch` ·
`attendance.importPunches` · `attendance.recompute` · `attendance.requestRegularization` (ESS) ·
`attendance.decideRegularization` (the HR step; the manager step authorizes by relationship, as
Leave's does) · `attendance.approveOvertime` · `attendance.export`

The v1.0 draft also listed a separate `attendance.viewAll`; it is **dropped**: "who can see whose
rows" is what ADR-004 scope already expresses (`own`/`branch`/`organization` on the grant), and no
existing HR resource duplicates its scope as a second key.

Scoping follows ADR-004/ADR-015 unchanged: `own` → the employee's own rows via the `ownerUserField`
seam Leave already established; `branch` → `branchId`; `organization` → everything. The ESS role
gains `attendance.view` (own) and `attendance.requestRegularization`.

D13 (§18) adds three resources of their own, one per phone check-in screen: `attendanceArea.view` ·
`attendanceArea.manage` · `attendanceMobileDevice.view` · `attendanceMobileDevice.revoke` ·
`attendanceAttempt.view`. None goes to ESS: the employee's own phone endpoints need no key.
«الحسابات والبصمة» (§18) adds `attendanceAccount.view`, which does not go to ESS either.

---

## 7. Workflow — regularization

`draft` → **`pendingManager`** → **`pendingHr`** → `approved` | `rejected` | `cancelled`

**Two approval steps, not one (D7 as ruled).** The chain mirrors the Leave request lifecycle
exactly — `pendingManager → pendingHr` is the same pair Leave's `LEAVE_REQUEST_STATUSES` already
runs — so the manager-relationship authorization, the approval machinery and the notification
templates are reused rather than rebuilt. The manager step authorizes by **relationship** (the
subject's current manager), the HR step by `attendance.decideRegularization` — the same split
Leave's R9 established. HR direct edits (with a mandatory reason) remain available and are
audited as such. Each step tells whoever decides it: the manager when the request is filed, HR when
there is no manager or once the manager has approved. A direct edit asks nobody, so it tells only
the employee, of the result.

Final approval applies the change and triggers a recompute of the day; rejection at either
step leaves the record untouched with the reason stored. A regularization on a **frozen** day is
accepted but marked `postFreeze` so Payroll treats it as an adjustment to the next period — never
a restatement of a paid one, because frozen rows are never rewritten (§4).

**What an approval replaces (2026-12-23, «صلّح طلبات التصحيح»).** The day's own scans, and no other
day's. It replaced every scan from twelve hours before the proposed check-in to twelve hours after the
proposed check-out, and for somebody on 20:00–08:00 those are the check-out of the night before and
the check-in of the night after: correcting one night cut both its neighbours in half.

- What the day counted until then, as the day engine reads it (`scanReaderFor`), is superseded
  (`correction-scans.ts`). A scan a neighbouring day reads too is left, and so is a check-in more
  than two hours after the leaving typed, which opens another duty.
- The two punches a correction writes carry its `workDate`, and the day is derived from them alone
  (`evidenceOf`). A scan the branch sends later, or one that was left, is kept in the log and does not
  move the day. Corrections approved before 23 December 2026 carry no `workDate` and are read as scans.
- An approved check-out says for certain when the day was left. So what was pressed the next morning
  up to two hours after it is read with that day: a check-in on the wrong button, a reader that sends
  no direction. A check-in whose next press that date is a check-out after those two hours is an
  arrival and stays. A 24-hour guard's check-in beside it stays: the next duty starts then.
- Two limits, both from what a scan cannot say. Last night approved while the person is already at
  work on the next date: that date shows no arrival until they check out at the reader, and the phone
  card offers them a check-in and no check-out. And an evening never checked out of, before a
  corrected day: a check-out the branch sends after the approval can be read as that evening's.
- A neighbouring day whose reading changes this way is derived again, unless payroll froze it.
- **The day is worked out from the two times typed** (`dateOfCorrection`), because the form has no
  box for it and a request opened on one day and typed for another named the wrong one. In order:
  - a duty already corrected is corrected again where it stands (the two share more than half of the
    longer);
  - with hours expected, the date whose hours the check-in opens, up to two hours early, or whose
    hours hold more than half of the time typed;
  - the check-in's own date, or the night of it when the check-in is before 03:00 and that is the
    `workDate` sent. In the two hours before midnight and before 03:00 the scans decide between two
    dates. The one that shows an arrival within two hours of the check-in typed has the duty. With
    none, if that date already shows another whole duty more than two hours away, it is the date
    beside it; and if that one shows anything more than two hours from the times typed, no date can
    take the correction without losing a duty, and it is refused with 422. Somebody who starts around
    midnight meets this when the night before and the night after are both recorded: a date holds one
    arrival and one departure.

  Times one day cannot hold (a check-out two dates later) are refused too. All of it is settled when
  a request is filed, and again at the last approval, because the scans that came since can change
  the answer. A second request for a duty is refused while the first is pending, on either date.
- With working times in force a correction counts however far it is from the shift expected.

Scans that earlier approvals superseded stay superseded.

**The client request id (offline mode, slice S4).** A self-service filing may carry a
`clientRequestId`, a UUID the form makes when it opens and keeps across retries, so that a send
repeated with it — a reply lost on a weak network, or the phone's send queue sending a request
filed without a network — is answered with the request it already filed and never makes a second
one ([offline-mode design](./offline-mode-design.md) §3.7, §3.11). The rules, in the order
`regularizationService.create` applies them:

1. A given id is looked up **first**, after the route's `authenticate` and `validate` and before the
   permission checks and the pending-day guard. The same filer (`createdBy`) gets **200** with the
   existing request, whatever has been decided on it since; anyone else gets **409**
   `ATTENDANCE_REGULARIZATION_REQUEST_REUSED`, and nothing is written. The look-up reads through
   `ux_clientRequestId` (its filter names the index's `$type: 'string'` condition,
   `byClientRequestId`), never by scanning the collection.
2. A pending request for the day that the pending-day guard finds carrying the same id is that
   repeat (a resend that overlapped its first send): 200, never the guard's 422. A different filing
   for that day, with another id or none, is still refused with 422.
3. Two sends that pass both look-ups race on the partial unique index `ux_clientRequestId`; the
   loser's E11000 resolves to the request the winner filed, answered as in rule 1.

A new request answers **201**, a repeat **200** (`create` returns `{ doc, replayed }`); a repeat is
not audited, announced or notified again. Without an id, filing is unchanged. HR's direct edit (D7)
is a decision, approved in the same call, so it is never queued or replayed: the contract refuses
`clientRequestId` together with `employeeId` (400). `ux_clientRequestId` is partial on strings, so
the rows with no id (a direct edit, and every row filed before the field existed) are outside it.
`autoIndex` is off in production, so `regularizationIndexesReady()` builds that one index by name
(`buildDeclaredIndex`, `apps/api/src/shared/base/index-plan.ts`) before the first filing that
carries an id; the index sync keeps reporting the collection's other indexes. During a rolling
deploy, an instance still on the old build refuses the id (its schema is strict) with a 400; the
window is short and accepted (offline-mode design §3.12).

---

## 8. Events

Published: `hr.attendance.punchRecorded` · `.punchesImported` · `.dayComputed` · `.dayAbsent` ·
`.regularizationRequested` · `.regularizationDecided` · `.overtimeApproved` · `.periodFrozen`

Subscribed: `hr.leave.started` · `hr.leave.ended` · `hr.holiday.changed` · `hr.employee.exited`

Names follow the existing convention and are auto-catalogued.

---

## 9. Notifications · audit · settings · scheduler

- **Notifications** (5): absence recorded · missing checkout · regularization submitted /
  decided · overtime approved.
- **Audit**: every mutation. Punch import records the batch, the file and the row counts.
- **Settings** (4, keyed `hr.attendance.*` per the platform convention — D-PR-01):
  `hr.attendance.autoComputeHour` · `hr.attendance.absenceNotify` ·
  `hr.attendance.selfPunchEnabled` (D1, default `false`) ·
  `hr.attendance.overtimeRequiresApproval` (D5, default `true`). Later work added more; the one
  over them all is `hr.attendance.workingTimesEnabled` (D14, default `false`, §19).
- **Scheduler** (3, all idempotent via the unique day key, keyed like the existing HR tasks):
  `hr.attendance.computeDaily` (nightly compute for the previous day) ·
  `hr.attendance.missingCheckoutSweep` · `hr.attendance.absenceNotifySweep`.

---

## 10. UI

**v1.2 — restated as what `main` routes.** The v1.1 list said "five screens" and folded the shifts
catalog and the assignment screen into one row; they shipped as two, each with its own registry
page, so the count was never going to hold. Six routed screens plus one profile tab:

| # | screen | route | gate | page registry |
|---|---|---|---|---|
| 1 | **My attendance** (ESS) | index + `me` | none — own scope by construction | — |
| 2 | **Daily sheet** | `daily` | `attendance.view` | `hr.attendance-daily` |
| 3 | **Employee month** | `employees/:id` | `attendance.view` | — (same page as the daily sheet) |
| 4 | **Regularization queue** | `regularizations` | its first tab none — what waits for the reader, by relationship; the others `attendance.decideRegularization` and `attendance.decideApprove` | `hr.attendance-regularizations` |
| 5 | **Shifts catalog** | `shifts` | `attendance.manageShifts` | `hr.attendance-shifts` |
| 6 | **Shift assignments** | `assignments` | `attendance.assign` | `hr.attendance-assignments` |
| — | **Attendance tab on the employee profile** | (tab, not a route) | the profile's own gate | — |

Four registry pages, four navigation rows. All reuse the existing kit — `DataTable`, `FilterBar`,
`MultiSelect`, the shared picker pattern, `PageHeader`.

---

## 11. ADRs to record with the implementation

> ### ⚠️ v1.2 — UNPAID DOCUMENTATION DEBT
>
> **Neither ADR was written.** `docs/03-decisions/` on `main` runs `ADR-001 … ADR-026` with the
> ADR-022 gap still unused, exactly as this section predicted — but ADR-027 and ADR-028 are simply
> absent, while the rules they were meant to record shipped and are enforced in code.
>
> This is a documentation debt, **not an open decision**: both rules were ruled on, built, and are
> guarded by tests. What is missing is the architectural record. Writing them changes no code.

Numbered from the next free slot in the sequence (D-PR-01): the v1.0 draft said ADR-020/021, but
both numbers were taken by later merges (`ADR-020-shared-file-storage`,
`ADR-021-it-asset-custody-and-history`), and the gap at ADR-022 stays unused so the sequence
keeps its chronological meaning.

- **ADR-027 — Attendance day records are derived, punches are the record of truth.** Consequence:
  any bug is fixed by correcting inputs and recomputing, never by editing a derived row.
  *(Built: the punch model is immutable with `supersededBy`; day records upsert under a unique
  `{employeeId, workDate}`. Not written down.)*
- **ADR-028 — A frozen period is immutable to recomputation.** Consequence: Payroll can trust a
  paid month; corrections flow forward as adjustments — and there is no unfreeze (D-PR-07).
  *(Built: one caller of `freezePeriod()`, no unfreeze path anywhere, `postFreeze` regularizations
  carry corrections forward. Not written down.)*

---

## 12. Migration & rollout

Purely additive, boot-time, idempotent: create the five collections and their indexes, seed a
default `GENERAL` shift (09:00–17:00, 30-minute grace), register permissions, settings, scheduler
tasks and the nav entry. No backfill of historical attendance — the module starts from its
go-live date, and that date is recorded so reports never imply data that was never captured.

---

## 13. Risks (accepted, to be mitigated in implementation)

| Risk | Mitigation |
|---|---|
| Device clock drift produces impossible punches | Import validates against a configurable window; out-of-range rows are quarantined in the batch, not silently dropped |
| A late import rewrites a paid month | The freeze guard (§4) refuses; the correction becomes a `postFreeze` adjustment |
| Duplicate punches from a double swipe | Unique `{deviceId, at, employeeId}` + a de-duplication window |
| Someone rebuilds this in Fleet | §1's non-overlap statement, and the shared-source guard pattern already used for the branch filter and the applicant picker |

---

## 14. Deliberate deferrals

Ramadan/seasonal variants (D11) · geofenced mobile punching · biometric enrolment management ·
shift-swap marketplace between employees · attendance-based automatic disciplinary actions.

Each is recognised, none is half-built.

---

## 15. Future-module compatibility

**Payroll** (next in the HR order) reads frozen daily rows through one dated feed — the formal
contract in §15.1 — matching the discipline Leave already publishes (`paidBreakdown`, frozen at
consumption), so Payroll integrates one reader for both. **Performance** reads read-only
aggregates. **ESS/Mobile**: the own-scope endpoints are the contract. **Workflow Engine
(ADR-011)**: the regularization approval chain lifts onto definitions as data, exactly as
Leave's does.

### 15.1 The Attendance → Payroll feed contract (D10 — owner-approved, binding)

Frozen daily rows are the **only** interface Payroll reads. Payroll never re-derives attendance
from punches, shifts or the calendar — quantities are decided here, money is decided there, and
neither module restates the other's answer. One row per employee per work date in the frozen
period:

| Field | Meaning |
|---|---|
| `employeeId` | The subject. |
| `workDate` | The day, keyed by shift start (D3) — an overnight shift lands whole in its start date's payroll period. |
| `status` | One value from the §2 enum. |
| `shiftId` | The shift resolved for the day (`null` on `dayOff`/`weekend`/`holiday` rows without one). |
| `workedMinutes` | Presence actually measured. |
| `lateMinutes` | Raw minutes past grace (D4) — priced by Payroll's tiers, never here. |
| `earlyLeaveMinutes` | Raw minutes left early — same division of labour. |
| `approvedOvertimeMinutes` | Only what the D5 approval released; the derived-but-unapproved remainder never reaches this feed. |
| `leaveId` | The covering leave request when `status = onLeave`; the paid split stays in Leave's `paidBreakdown` and is not copied. |
| `branchId` | The **employee's** branch (D8/ADR-015) — the payroll/GL axis, never the punch's branch. |
| `flags` | Closed vocabulary (`crossBranchPunch`, `manualPunch`, …) — signals for review, never inputs to arithmetic. |
| `frozenAt` | When the row became immutable — set by the freeze the Payroll Run triggered (§4). |

Rules that ride the contract:

- A row with `status = incomplete` contributes NOTHING to any quantity — the feed never launders
  an unfinished day into a paid one (D6). **D6-R as ruled (option C):** it does not block the
  line; the payslip carries `incompleteDay` naming the day instead, raised only where attendance
  actually prices that payslip. §4 records the ruling.
- `absent` prices as a deduction only where no leave and no calendar fact covers the day — the
  engine already guarantees that ordering (§4).
- Post-freeze corrections arrive as `postFreeze` regularizations and surface in Payroll as
  forward adjustments (§7); the frozen rows themselves never change.

---

## 16. Reconciliation against `main` (v1.2, 2026-08-16)

The module was built across seven phases (AT-1 → AT-7). This section states what agrees with the
design, what is missing, and what diverges — so that no reader has to infer the module's status
from the fact that a document exists.

### 16.1 Built and matching the design

| design | on `main` |
|---|---|
| §1 features behind barrels | `shifts` · `assignments` · `punches` · `day-records` · `regularizations` · `overtime` |
| §1.2/§1.3 reads work-calendar and the Cairo date rule, adds no second notion of "today" | as designed |
| §1.4/§1.5 subscribes to `hr.leave.started` / `.ended` / `hr.employee.exited` | all three subscribed; the exit handler recomputes the affected span. A corrected leaving date (`exitCorrection`) recomputes the days between the two dates |
| §3 five collections, zero changes to existing ones | as designed, including `branchIdAtPunch`, `importBatchId`, `supersededBy`, and the partial unique `{deviceId, at, employeeId}` |
| §3 unique `{employeeId, workDate}` | as designed — recomputation is idempotent |
| **D1** sources | `device` · `manual` · `regularization` (AT-D2) · `web`; `hr.attendance.selfPunchEnabled` defaults **off** |
| **D3** the day is keyed by shift start | as designed |
| **D5** overtime derived, paid only after approval | `hr.attendance.overtimeRequiresApproval` defaults **on**; `approvedOvertimeMinutes` is separate from the derived figure |
| **D7** two approval steps | `pendingManager → pendingHr`, the Leave pair |
| **D8** cross-branch punches recorded and flagged | `crossBranchPunch` · `manualPunch` · `regularizedPunch` (AT-D2), closed vocabulary |
| **D9** punches immutable, superseded not edited | as designed |
| **D10 / §15.1** the feed | **exactly the twelve fields**, held by name in a contract test, and an unfrozen row cannot be mapped |
| **D-PR-07** freeze owned by the run | one production caller; no freeze endpoint; **no unfreeze anywhere** |
| **D-PR-01** conventions | two-segment keys · `hr.attendance.*` settings · `attendance.viewAll` **dropped, zero occurrences** |
| §8 events | all eight published, all three subscribed |
| §9 settings + scheduler | the four settings and the three tasks, by the names given here |
| §12 rollout | `GENERAL` shift seeded; no backfill |

### 16.2 Designed, not built

* **§1.6 — attendance rows on the employee-profile timeline.** The timeline resolves two sources
  through its dynamic-import escape hatch (employee file, leave); attendance is not among them.
  Deferred, not refused — nothing depends on it.
* **§11 — ADR-027 and ADR-028.** See the box in §11.

### 16.3 Diverging

* **Nothing.** D6-R was the last entry here — the `incomplete` day was designed to block payroll
  and built to pass through it silently. Closed by the owner's option-C ruling: the day still
  contributes nothing, and the payslip now says so. §4 records the ruling and the measured cost
  that argued against option A.

### 16.4 Added after the design was written

* The AT-6 regularization read endpoints and the cancel path (§5, marked in the table).
* The two nightly sweeps were designed in §9 and shipped in AT-7 — the design covered them.

---

## 17. D12 — how device punches reach ECMS. **MODEL SETTLED (v1.3); TRANSPORT OPEN.**

D1 settled *that* devices are a punch source. It never settled *how the rows arrive*, nor what a
**device** is to this system — today it is a free-text string on a punch.

v1.3 closes the second half. The owner ruled on the **model**: what a device is, how a device punch
differs from a hand-entry, and what must exist before the device may become the only source. The
**transport** — protocol, push or pull, wire format — remains open, deliberately, and §17.4 says
why guessing it is worse than waiting.

### 17.1 What exists today, verified in code

Ingestion is a **single authenticated endpoint that something else calls**:

| | today |
|---|---|
| who initiates | a client — a person, a script, an integration — calls ECMS |
| endpoint | `POST /hr/attendance/punches/import` |
| authorization | `authenticate` + `attendance.importPunches` |
| payload | JSON rows validated by Zod, at most 5000 per call |
| employee resolution | by employee number |
| idempotency | the partial unique index `{deviceId, at, employeeId}` — a re-import is a duplicate, not a second punch |
| quarantine | rows outside the sanity window (older than 90 days, more than an hour ahead) are reported in the response, never silently dropped |
| device identity | `deviceId`, a free-text string on the punch. **There is no device entity, no registry, no serial number, no last-seen state.** |
| callers | **none.** No screen calls either write endpoint; nothing in the product reaches them. |

### 17.2 D12 — SETTLED (owner ruling, 2026-08-29)

| | ruling | why it is not merely tidy-up |
|---|---|---|
| **D12.1** | **The device is the natural source of attendance punches.** | Sets which source the others are measured against. |
| **D12.2** | **The approved-correction path must keep working and may not be broken.** | Regularization writes punches today. A naive "device only" that refused non-device rows would destroy the *only* way to fix a day the device missed — and would do it silently, since nothing else writes punches. |
| **D12.3** | **`regularization` becomes its own punch source, separate from `manual`.** | Today an approved two-step correction and an HR hand-entry are **indistinguishable in the data**: both `manual`, both raising the same `manualPunch` flag. Under D12.1 the only legitimate non-device punch is an approved correction, so the two must stop sharing a name. |
| **D12.4** | **A direct `manual` punch is not equivalent to a device punch.** | Provenance is a property of evidence. The flag on the derived day must be able to say which kind it was. |
| **D12.5** | **A device is a real entity**: `deviceId` → branch, activation state, and last contact / last successful read. | A free-text string cannot be deactivated, cannot be located, and cannot be observed to have gone quiet. |
| **D12.6** | **One connector/adapter per protocol, behind a port.** The attendance service never names a vendor or model. | The brand must be a leaf. `platform/automation/providers` and the OCR and secrets providers already establish the self-registering provider pattern — this reuses it rather than inventing a second one. |
| **D12.7** | **`branchIdAtPunch` records the DEVICE's branch, not the employee's.** | The field's own comment calls it *"where the punch physically happened — evidence"*, and import sets it from the employee. So `crossBranchPunch` — the flag that exists to catch exactly this — **can never fire on a device punch.** It has been dead for the one source it was written for. |
| **D12.8** | **Device-only exclusivity may not be enabled before device health / last-seen visibility exists.** | If the device is the only source and it goes quiet for a day, everybody is absent and nothing says so. This is a precondition, not advice: the setting is to *refuse* the exclusive mode while no active device has been seen. |

### 17.3 What the settled model does NOT decide

Nothing in D12.1–D12.8 chooses a transport, and none of it may be read as choosing one. The three
shapes stay named neutrally, exactly as v1.2 left them:

| option | what would have to exist |
|---|---|
| **client / agent → ECMS** | something outside ECMS reads the device and calls the existing endpoint. Needs a credential for that caller and a place for it to run. No change to ECMS. |
| **device → ECMS (push)** | the device initiates HTTP to the server on its own. Needs an **ingress that ECMS does not have**: a route outside the permission model, a non-JSON body, and a way to authenticate a device rather than a user. |
| **file import** | punch files are uploaded and processed. Needs an upload path and a parser; the Files module already exists. |

### 17.4 D12-T — the transport. **SETTLED (owner-supplied evidence, 2026-08-31).**

Six of the seven facts §17.4 demanded were answered from the physical unit and a real export; the
seventh was answered by the owner. Every one is recorded with what answered it, because a fact
whose source is not stated is a guess with better manners.

| # | fact | answer | how it was established |
|---|---|---|---|
| 1 | make and model | **ZKTeco K40 Pro**. SN `GED7241700280`, MAC `00:17:61:10:35:1e`, platform `ZLM60_TFT`, firmware `8.0.4.3-20230515` | photographed from the unit's own Device Info and Firmware Info screens |
| 2 | protocol | **ADMS** (`Server Mode: ADMS`), with **Push Service `2.0.33S-20220613`** present on the unit | the unit's Cloud Server Setting and Firmware Info screens |
| 3 | push or pull | **PUSH** — the device initiates. And **ECMS cannot reach the device's network**, so a **local relay inside that network** receives the push and forwards it | the ADMS mode above; the network fact stated by the owner |
| 4 | connection | `Server Address` is `0.0.0.0` — **unconfigured**. `Enable Domain Name: ON`, `HTTPS: ON`, `Enable Proxy Server: OFF` | the unit's Cloud Server Setting screen |
| 5 | wire format | the vendor's **file export is unusable** — see the box below | measured over a 12,732-row export from this device |
| 6 | device-side identity | **`Ac-No`, the device's own enrolment id — NOT the ECMS employee number** | measured: 257 distinct ids over `1` … `702255`, prefixes 100/101/102/200/300/301/702, against a zero-padded global sequence starting `000001` |
| 7 | IN/OUT | **timestamp only.** The export has no direction column at all | measured: the six columns are `Ac-No`, `Name`, `sTime`, `Verify Mode`, `Machine`, `Exception` |

**The v1.2 hardware sentence turned out to be right, and it is worth saying why that changes
nothing about how it was treated.** «ZKTeco K40 Pro» sat in a document nobody could open, unverified,
and was recorded in v1.3 as provenance rather than as a design input. It has now been confirmed —
by a photograph of the unit, not by the sentence. Had it been wrong, nothing built between those
two revisions would have had to change, which is the property that made it safe to carry.

#### The export file is EVIDENCE THAT THE FILE PATH IS THE WRONG PATH

A 12,732-row export from this device, taken through the vendor's own export dialog, carries three
independent corruptions. Each alone would disqualify it; together they are the §17.4 failure mode
happening in a file somebody would otherwise have imported.

| corruption | measured | what it would have produced |
|---|---|---|
| **63% of rows have no timestamp at all** | 8,021 of 12,732 rows have an empty `sTime`, in five contiguous blocks that align exactly with the five months in the file | two thirds of a month's attendance silently absent — every one of those days derived as `absent` |
| **the AM/PM marker is destroyed** | every surviving timestamp ends in `U+FFFD`, the replacement character; hours run **1–12**, so the clock is 12-hour and the marker is the only thing separating 03:00 from 15:00 | every punch ambiguous by twelve hours — a morning arrival priced as an afternoon one |
| **day and month cannot be told apart** | the surviving rows are five clean month-blocks (4,5,6,7,8) whose second component **never exceeds 12**, and 37.0% of rows survive against the 39.3% expected if only days 1–12 do | a locale-dependent date coercion happened. Which component is the day is not recoverable from the file, and reading it wrongly moves a punch by months |

The third is the one worth staring at: the file *looks* complete and sorted, every surviving row
*looks* well-formed, and nothing in it announces that a spreadsheet reinterpreted two thirds of its
dates on the way out. That is exactly what §17.4 predicted — *"a connector built on an assumed
format does not fail loudly; it produces plausible punches"* — and it is the reason the ingestion
path is the device's own push, never a file somebody exports.

#### The shape that follows

```
K40 Pro  ──ADMS push (HTTP, device-initiated)──►  local relay, inside the office network
                                                        │
                                                        └──HTTPS──►  ECMS
                                                                     POST /hr/attendance/punches/import
```

The relay exists because of fact 3 and nothing else: ECMS cannot reach the device, and the device
can reach the relay. It is a forwarder — it translates one payload into the import contract and
holds rows until ECMS acknowledges them. It decides nothing: not who an enrolment is, not which
branch a punch belongs to, not whether a row is late enough to quarantine. Every one of those
answers already lives in ECMS, and a relay that duplicated any of them would be a second place
where attendance could be wrong.

**AT-D3 builds the half that is transport-independent** — the enrolment map (fact 6), because no
transport can attribute a punch to a person without it, and the measurement above proves ECMS
currently cannot. **AT-D4 builds the relay and the device health surface**, and the exclusivity
switch stays behind that health work exactly as D12.8 requires: device-only attendance must not be
switched on before somebody can see that a device has gone quiet.

### 17.5 What proceeds without D12-T, and what does not

| phase | needs the transport? |
|---|---|
| **AT-D1** — device entity, registry, branch scope, `branchIdAtPunch` from the device (D12.5, D12.7) | **no** — and it fixes a dead flag today |
| **AT-D2** — `regularization` split from `manual` (D12.3, D12.4) | **no** — and it ends a live conflation today |
| **AT-D3** — the enrolment map: which device id is which employee (D12-T·6) | **no** — the mapping is transport-independent, and no transport can attribute a punch without it |
| **AT-D4** — the relay, the ADMS receiver and device health (D12.6, D12.8) | **yes, entirely** |
| **AT-D5** — exclusivity, gated on AT-D4 (D12.1, D12.8) | no |

**Nothing in the shipped module depends on D12-T being answered.** Manual and web punches work, the
import endpoint works, and the derivation, freeze and feed are all indifferent to how a punch
arrived — `source` and `deviceId` are already on the record.

---

## 18. D13 — the phone check-in. **SETTLED (owner rulings, 2026-11-29 / 2026-11-30).**

«عايز فوق عيد ميلادك اللى فى الـ Landing Page يبقى فى إمكانية الحضور بالبصمة» — a check-in from the
employee's own phone, beside the fingerprint device. The contracts are
`packages/contracts/src/modules/hr-attendance-mobile.ts`; the punch source is `mobile`.

| # | Ruling | What it means in the code |
|---|---|---|
| **D13.1** | **From the phone only, for every employee, inside any active area HR draws** (an outline or a circle). Outside every area the punch is refused, and **every refused attempt is kept** for HR to review. **The card says before the press** whether the person is inside, and outside names the nearest area and how far it is (owner, 2026-12-27, v1.11). | The server answers the card (`…/place`) with the punch's own test (`placeAgainstAreas` over `areaForPunch`), so the two cannot disagree, no outline reaches a phone, and the position asked about is neither stored nor logged, nor sent with an error report. It never holds the button: a press from outside is how HR learns an area is drawn too tight. A phone whose browser asks for the desktop site is a phone (v1.9). `hr_attendance_areas` (organization-wide); `hr_attendance_punch_attempts`, append-only, kept `PUNCH_ATTEMPT_RETENTION_DAYS` — and never in `hr_attendance_punches`, which the engine reads as evidence of presence. |
| **D13.2** | **The location must be on**; no fix, a refused permission or a fix too rough is a refusal (kept). | `positionRefusal`; an edge tolerance of `MOBILE_PUNCH_EDGE_TOLERANCE_M`, capped by the fix's own accuracy. A browser allowed an approximate location only gives about ±2,000 m however long it waits, so under «موقعك غير دقيق بما يكفي» the card opens the steps to turn precise location on, for an iPhone or an Android phone («كيف أفعّل الموقع الدقيق؟», `LocationHelp`). The limit itself does not move. A browser that was once answered «no» does not let the page ask again, and the phone may keep the location from the browser altogether, so under «استخدام الموقع محظور لهذه الصفحة» the same place opens the steps to allow it («كيف أسمح باستخدام الموقع؟»). |
| **D13.3** | **«Record the phone so we know it is the person's phone»** — with **no HR approval**: «موضوع اعتماد الموبايل دا مش فعال قوي ! الغيه .. هو يسجل بالموبايل واحنا نسجل موبايله وخلاص». | A browser reads neither the SIM nor the MAC, so the phone is bound by a non-extractable P-256 key made on it and a WebAuthn credential made on it with user verification (the fingerprint). The first phone registered is `active` at once; one active phone a person is a unique index; HR's one action is to remove it, then the employee registers the new phone. A punch from any other phone is refused (`deviceMismatch`) and kept. **One phone serves one employee at a time**: the key is the phone's, one for the browser whoever signs in on it, and an active registration holds it (`ux_active_keyId`) — a colleague signed in on somebody's registered phone, in the browser it was registered in, cannot register it as theirs too (`MOBILE_DEVICE_TAKEN`) until HR removes that registration. This is what the approval step used to guarantee. **The key is one browser's, the credential is the phone's**: the registered phone in a browser without its key — another browser, a private tab, an iPhone's home-screen app beside Safari, or the same one after its storage was cleared — confirms itself with the registration's fingerprint credential («هذا موبايلي المسجّل»), and that browser's key takes the old one's place. HR is needed for another phone only (v1.8). **A browser that cannot ask for a fingerprint** (some phone makers' own, a page inside another app) is offered neither: the card names the browser to open, Chrome or on an iPhone Safari, and names it too after a fingerprint that failed in any other browser (v1.10). On an Android before 7 no browser can: the card says so, and names the fingerprint device or a newer phone (v1.12). |
| **D13.4** | **One check-in and one check-out a day from the phone.** | A unique partial index on the punch, `{employeeId, workDate, direction}` where `source: 'mobile'`; a double tap answers `alreadyRecorded` with the day as it already is. The slot is held whether the punch counts or not, so **a punch the engine could never count is not written at all** (`punchHeldBack`, answered `held`): one less than the re-tap gap after the last scan the engine keeps, while the day still lacks what the punch is for. The gap is the organization setting the engine collapses re-taps by, `hr.attendance.minPunchGapMinutes` (10 minutes by default; 0 holds nothing back), carried on the card as `minPunchGapMinutes`. Inside it the engine folds the punch into that scan whatever its direction or source — the counted check-in, a reader's check-out pressed by mistake on arrival, a reader scan with no direction at the exit — so it could never count, and, written, it would take the day's one phone punch of that kind from the real one. The test is strictly less than the gap: exactly the gap apart is two visits, as the collapse measures it. The card holds the button until `retapOpensAt` (that scan + the gap) and says from when. A punch the day does not lack — a check-in after the reader's, a check-out after one — is written: recorded, not counted («بس هنسجلها عادى»). The card is told which of the date's phone punches are spent (`phoneRecorded`) and offers no punch of a spent kind: a phone check-out that a reader scan synced afterwards swallowed still holds its slot, and a press could only answer «already recorded»; nor does yesterday keep the card for a punch whose phone slot is spent. **The answer says what became of the punch** (`outcome`: `recorded` · `held` · `stale` · `alreadyRecorded`), and the card says «recorded» for `recorded` alone. |
| **D13.5** | **Beside the device, not instead of it**: punched on the device is punched; punched on both, **the first counts**: «الاولى لان لو حسبت التانية هيتحسب متأخر ! بس هنسجلها عادى», and «لو بصم على الموبايل وبصم على البصمة احسب الاولى». | **A phone punch is one more scan, read by the engine's own counting** — `countedPunches` in `derive-day.ts`, the owner's rule of 19 November: the arrival is the first check-in, the departure the first check-out after it, and re-taps are collapsed first by `hr.attendance.minPunchGapMinutes`. The phone has no counting window of its own (the fifteen-minute `DUPLICATE_PUNCH_WINDOW_MINUTES` of v1.4 is gone, see the review trail), and `deriveDay` and the welcome card — through `countedPair`, the same collapse and the same pair, handed back as the card's own rows — read the same two scans, so the two cannot disagree. **Two additions are the phone's, both turning on `source: 'mobile'`.** (1) **A phone punch names its day**: it counts on the work date it was written for and on no other (`attributePunches`), whatever the overlapping windows of a night or a 24-hour shift say — which is why the card chooses that date inside the engine's own window (`punchWindowFor`): a date whose window does not hold the punch would count it on no day and spend its one phone punch of that kind, so the card never names one, and when no date's window holds the punch yet it writes nothing and says from when (`dayOpensAt`). (2) **A phone check-in never outranks an earlier scan at a reader**: when the arrival would be a phone check-in, an earlier scan that is not a check-out is the arrival instead — a presence-only reader's scan at 08:40 and the phone's check-in at 09:10 make an arrival at 08:40, not a late one at 09:10. The later check-in is «بس هنسجلها عادى»: recorded, flagged `repeatedPunches`, and never the departure either — the engine's «last scan» fallback skips a phone check-in, or 08:40 then 09:00 would read as a day that ended at nine. Whichever came second: after a phone check-in, a reader check-in within two hours (`PHONE_CHECK_IN_REPEAT_MS`) is the repeat, so the phone at 09:00 and the reader's «حضور» at 09:20 are an arrival and its repeat, not a twenty-minute day; a reader check-in later than that is read by `main`'s rule, so a reader left on «حضور» at the exit at 17:00 still ends the day (two reader check-ins keep `main`'s rule). The check-out takes no addition: the first check-out after the arrival is the departure, whichever recorded it (a phone check-out at 17:00 beats the reader's at 17:30, and the other way round). A reader scan with no direction is not a check-out — a lunch break reaches ECMS as one — so it does not close the day ahead of a phone check-out after it. The engine still reports such a last scan as the departure until somebody checks out, so the card carries each punch's `direction` and treats the day as checked out only on an `out`: over a last scan it keeps offering the check-out, and on a screen that shows both times it marks that scan «آخر بصمة حتى الآن». A check-in alone reads `checkedIn`. |

**Nothing changes for device-only days.** Both additions turn on a punch whose source is
`mobile`; a day the readers alone recorded is counted exactly as the engine counts it without the
phone, re-taps collapsed by the setting and by nothing else.

**The employee's own endpoints** (`/hr/attendance/mobile/me`, `…/device/options`, `…/device`,
`…/device/confirm/options`, `…/device/confirm`, `…/punch/options`, `…/place`, `…/punch`, `…/attempts`) authenticate and nothing more: the employee is the
signed-in account's, never an id from the request. A punch is checked in one order — this
session's challenge for this kind (409 when spent, nothing kept); a phone, a registered phone, that
phone's key and credential; the fingerprint; the phone key's signature over the challenge, the kind
and the position; a fresh, fine fix; inside an active area — and every refusal after the challenge
is kept. The punch is written at the server's time for the D3 work date, and the day row is
recomputed at once. **The request names the work date the card offered it for** (`workDate`):
when a punch made now belongs to another — the card was read before a cut-over and pressed after
it, last night's check-out at 16:01 once tonight's window opened at 16:00 — nothing is written and
the answer is `stale`, with the new day; so is a check-out for a day with no check-in, which the
card never offers (a page loaded before the field sends none). The card re-reads its day every
minute while a punch can be made. **One challenge at a time**: the server holds the newest for this
session and kind, so from the tap to the punch's answer the card asks for no other
(`shouldAskAhead`), and a tap that finds one on its way waits for it instead of asking beside it.
**The phone's clock is not the server's**: a fix's time and a
challenge's expiry are read on the server's clock, the card moving the fix's time by the two
clocks' difference (from the server's last answer) before it signs it — a phone set by hand a
minute fast had every punch refused as «location unavailable».

**The registered phone confirms itself** (`confirmDevice`) where the browser does not hold its key.
The challenge has a purpose of its own (a punch's cannot answer it, nor it a punch), names the
registration's one credential, and is answered with user verification. The registration then holds
this browser's `keyId`, `publicKey` and `label`; its id and its date stand. What it refuses:

- a phone without that credential, and a person with no registered phone;
- an answer the browser itself reports as another device's (`authenticatorAttachment:
  cross-platform`, the QR code), as `deviceMismatch`;
- a key that is another employee's active registration (`MOBILE_DEVICE_TAKEN`).

One key a registration, so opening the page in two browsers in turn costs one fingerprint each time.
A punch from the browser whose key was replaced, on a card it has not re-read yet, is refused and kept
as `deviceMismatch` with no phone named: that row may be the person's own phone. A browser that cannot
keep a key at all is told to open the system in the phone's main browser.
Every replaced key is an `update` in the audit log. A punch still needs both the credential and the
key. **What this gives up:** an iPhone's credential is a passkey, and iCloud Keychain syncs passkeys
to the person's other Apple devices, so one of those can take the registration over. It is the
person's own device, and only one holds the registration at a time. On the phone, a read of the key
storage that fails is tried three times before it counts as «no key»: until v1.8 one failed read was
enough to tell the person this was not their phone.

**The card's punches are the day row's**, read with the engine's own pieces as `computeDay` reads
them: the same expectation (the shift assignment, else `defaultPatternFor` — the department's
working hours or the branch's default pattern, which has no shift document, so the card names no
shift), the same window (`punchWindowFor`), the same attribution (`attributePunches`) and the same
counting (`countedPair`, by the same setting). So the check-in the card shows is the punch the day
row pairs as the arrival. **The day's verdict is not the card's**: what `deriveDay` resolves before
it counts — approved leave, a public holiday, a manager's live decision — is
the day row's alone. The card shows the person's own punches and offers the next one, and never
says late, absent or present: on a public holiday it shows the 09:00 check-in while the day row reads
`holiday` with no times, and under a manager's «edit times» the day row's arrival is the
vouched-for 08:30 while the card still names the phone's 09:10 punch. Punching stays open on all
of those days — somebody working a holiday records it, and the day row decides what it is worth. On a
Friday or a Saturday the punch makes the day a day at work (§4).

**The work date is always a date whose window holds the punch** (`workDateFor`), because the day
row draws a date's punches from that window and a phone punch counts on its own work date only:
written for a date whose window does not hold it, a punch counts on no day and spends that date's
one phone punch of its kind, so the real one later is «already recorded». In order:

1. **Yesterday**, while it is still open — while the punch lies inside yesterday's own window (a
   night shift's end + 12 h, a day shift's tail into the small hours) and today's window has not
   yet opened (today's start − 6 h; a today with no expectation never cuts it short), or while
   yesterday's check-out may still come (`yesterdayCheckOutUntil`): until today's shift starts,
   and six hours after yesterday's end at most — the six hours whole when today's shift starts no
   later than yesterday's ends (a 24-hour guard, 08:00 to 08:00 every day, has to leave before
   arriving); a yesterday with no expectation is never open — and either **today's window has
   not opened yet** (yesterday's is then the only
   window that holds a punch: a night that has its check-out is shown done, one with a check-in
   takes its check-out, and a check-in forgotten last night and pressed at 06:05 is last night's,
   as a reader's 06:05 is — though only within half a day of its start, the engine's rule for a
   check-in: a day worker in at 01:30 after missing yesterday is nobody's yet, and waits as in 3),
   or yesterday has a counted check-in and **no check-out** (a departure whose scan was not an
   `out` is a last scan, not a check-out: the punch is that day's check-out — a guard's at the
   08:10 handover, a night's at 06:05 before a 09:00 day, as a reader's check-out then is the
   ending shift's; from today's start a press is the arrival, the check-out forgotten), or nothing is
   counted on it and its shift is under way, within half a day of its start (a late check-in after
   midnight is that night's).
2. **Tomorrow**, once today's window is over — only an early-morning shift's closes before
   midnight (00:00–08:00 hands everything from 18:00 to the next day), and a check-in at 23:50 is
   the next day's shift starting.
3. **Today** otherwise. Its window holds the punch — or, between two expectations that leave a gap
   (the first night of a 22:00 shift for somebody with no hours before it, opened at noon), has not
   opened yet: no date can count a punch then, so the server writes none (`punchCountsOn`) and the
   card holds its button until the window opens (`dayOpensAt`, «يمكنك تسجيل الحضور لهذا اليوم
   بدءًا من الساعة 16:00»).

The fingerprint ceremonies live in `platform/auth/attendance-credential.ts`: the passkeys' relying
party, but their own user handle and challenge keys, and no session, cookie or sign-in audit. A
removed phone's credential is **not** excluded when the person registers again: the phone may still
hold it, and the platform would then refuse to register that very phone anew.

**The scan log says where a phone punch was made** (owner, 2026-12-23: «لو الموظف بصم من الموبايل ..
اظهرلى بردو لوكيشن البصمة»). Every scan of `AttendanceEmployeeDayDto.punches` carries a `place`:
the area the punch was accepted in, by name (a removed area's included), and the point with its
accuracy; null for every other source. The daily board's pop-up, the employee's attendance page, the
attendance tab of their file and «حضوري» print the area beside «الموبايل», and «عرض على الخريطة»
opens the point on the refused-attempt dialog's map. Reach is the scan log's own: `attendance.view`
in its scope, and the employee's own days. The areas are drawn around the point only for a holder of
`attendanceArea.view`, as they stand today: one moved since the punch is drawn where it is now. The
area's name needs no key.

**HR's three screens**, each a page of its own with its own keys (two-segment, D-PR-01), a row in
the HR sidebar under «الحضور والإجازات», and a server route that checks the same key its web route
guard and its navigation row do:

| Screen | Route (web · api) | Keys | Reach |
|---|---|---|---|
| «مناطق الحضور» | `/attendance/areas` · `GET/POST /hr/attendance/areas`, `PATCH/DELETE …/:id` | `attendanceArea.view` reads; `attendanceArea.manage` draws, edits, pauses, removes | Organization-wide: an area is nobody's branch |
| «موبايلات الحضور» | `/attendance/mobile-devices` · `GET /hr/attendance/mobile-devices`, `POST …/:id/revoke` | `attendanceMobileDevice.view` reads (`status`, `employeeId`, `q` by code or name); `attendanceMobileDevice.revoke` removes, with a required reason | The employee's branch, as on a punch |
| «محاولات الحضور المرفوضة» | `/attendance/punch-attempts` · `GET /hr/attendance/punch-attempts`, `GET …/by-area` | `attendanceAttempt.view` (`from`, `to`, `reason`, `employeeId`, `areaId`; newest first). The summary by nearest area takes `from` and `to` | The employee's branch |

**No approve key** on the phones — D13.3 withdrew the approval step, so HR's one power over a phone
is to remove it. The five keys are held by super-admin (it tracks the whole registry) and granted
to no other role by default; Employee Self-Service gains none of them, because the employee's own
endpoints above need no key at all. An area is held to the ATM zones' `zoneGeometryIssues` (no
side crossing another, no doubled point, at least 100 m²), and its shape is chosen once — an edit
naming the other shape's fields is refused. Area writes are audited as `hr.attendanceArea`, a
removal of a phone as `hr.attendanceMobileDevice` (`statusChange`), and both are realtime topics
on their screen's read key; a refused attempt is not audited — it is itself the record.

**«الحسابات والبصمة»** (owner, 2026-12-24: «عايز شاشة للـ HR تظهر فيها مين عمل حساب ولسه مفعلش ومين عمل
وفعل وكام واحد بصم وكام واحد مبصمش / وبيانات الحسابات دي بدون أى Action عليهم»). `/attendance/accounts` ·
`GET /hr/attendance/accounts`, one key, `attendanceAccount.view`, on the employee's branch.

- **It only reads.** There is no write route behind it and no action on a row. Resending a link,
  resetting a password and suspending an account stay on «المستخدمون», behind `user.*`.
- **Who is on it:** everybody employed now, with a login or without one. It listed only those with one
  until the owner asked for the rest (2026-12-28: «عايزك تزود الناس اللى معملتش ومفعلتش .. أنت ظاهرلى فقط
  اللى عمل»).
- **«بدون حساب»** is an employee no login is found for: the roster upload, for one, makes none, and a
  deleted login counts as none even while its id is still on the employee. They come after everybody
  else in the order the page opens on, the newest account first, so the figure is the way to them.
- **«مُفعّل»** is a login whose owner chose a password. A login is made at the hire, waiting for that
  password, so «لم يُفعَّل بعد» includes people who never opened the link. A login HR reset waits again
  and counts there too; a suspended one keeps the state it had and says it cannot sign in.
- **«بصم»** is a punch the person made on the day shown (today unless another is picked): on the phone,
  at the reader or on the web. A time HR typed in and an approved correction do not count, and neither
  do they undo a scan: whoever scanned and had the day corrected did punch. The day a punch belongs to
  is the daily sheet's (`loadDayInputs`), so a night shift's check-out counts on the evening it closes;
  a replaced scan belongs to the day that shows its replacement.
- The people are today's, whatever the day: somebody hired after the day shown is under «لم يبصموا».
- The six figures cover everybody the branch and the search match; the other filters narrow the rows
  only. «إجمالي الحسابات» is the activated and the waiting together; with «بدون حساب» it is everybody, and
  so are «بصموا» and «لم يبصموا» together.
- The employees list prints the same two answers in «حساب» and «التفعيل», from the same rule
  (`employees/employee-account.ts`).

---

## 19. D14 — working times are off. **SETTLED (owner ruling, 2026-12-23).**

> «مهم جداً دلوقتى مش عايز مواعيد حضور وانصراف تبقي فعاله .. المهم ان الشخص يبصم حضور وانصراف فقط ..
> مش عايزها مرتبطه بالدوريات والشيفتات», and «هنشيل جمله مواعيد العمل من 9 لـ 5 دى».

**One switch, `hr.attendance.workingTimesEnabled`: boolean, organization scope, default `false`.** It
stands over all three sources of an expectation (a shift assignment, the department's hours, the
default pattern): off, `expectationsForDate` answers null for everybody. What is stored stays, so
switching it on brings all three back as they were left. A screen reads it at
`GET /hr/attendance/working-times`, open to any signed-in person.

| While it is off | |
|---|---|
| **A day with scans** | Its check-in, its check-out and the time between them. No lateness, early leave, shortfall or new overtime. |
| **A working day with no scan** | `pending` («لم يحضر بعد») until Cairo midnight, then `noRecord` («لا يوجد تسجيل»), or `absent` where `hr.attendance.countAbsence` is on. Never `noSchedule`: nobody has a schedule, so naming it says nothing. That is what is stored; the daily sheet and a person's record show it «غائب» (below). |
| **A night** | With no hours to say which date a scan belongs to, the scans say it (`scan-pairing.ts`): a check-out closes the open check-in of the day before, up to 18 hours after it. Where the department's stored hours are longer than that (a 24-hour guard), up to those hours and two more. That limit is the only thing the stored hours are read for. It needs the reader to send a direction: a scan with none stays on the date it was made. A check-out made on the phone and again at the reader is one leaving, and stays on the evening whichever came first and whichever side of midnight. Presses are read after the re-tap gap (`hr.attendance.minPunchGapMinutes`), as the day reads them: a check-out pressed by mistake on arrival closes nothing. A check-in pressed beside the leaving is read by what follows it that date: a check-out makes it an arrival, a check-in makes it the leaving, and with nothing after it, it is the leaving only if it came before the check-out of a night of 14 hours or less. Before 03:00 a check-in is nobody's arrival: when the last button before it was the evening's check-in, up to 14 hours earlier, it is the evening's too. |
| **The phone card** | No hours line. It offers last night's check-out until 14 hours after the check-in or 03:00, whichever is later (a guard's department hours and two more, where longer), so somebody who forgot yesterday afternoon's check-out is offered this morning's check-in. A check-in at a reader this morning does not take the check-out off the card inside those 14 hours, since a reader left on «حضور» at the exit writes one too; past them, a guard in for the new duty has half an hour to check out of the old one. A night just checked out of stays on the card for 30 minutes, except for a 24-hour guard, whose next duty starts then. |
| **The status officers' list** | The same no-scan days, a day later than before: a day is over at midnight and no longer when the shift ends ([P-ATT-SO](attendance-status-officers-design.md) §4.3). |
| **Payroll** | Late, early-leave and new overtime minutes are 0. Overtime already approved is kept, still shows on the daily sheet, and can be lowered but not raised. The freeze computes the whole unfrozen month, so days worked earlier in it lose their lateness too. A frozen day never moves. |

**Nobody scanned, so they are absent** (owner, 2026-12-24), whichever way the switch stands. The daily sheet,
a person's record and their files show and count a working day with no scan as «غائب», from the hour work was
due to start or, with no hours in force, from the start of the day (`absentWithoutScan`). A scan, a leave or
a manager's decision changes it. What is stored does not change, so whether such a day is deducted is still
`hr.attendance.countAbsence`, and a day payroll closed keeps its own word.

**Rows derived while it was on, and not frozen, are read without their hours at once**
(`day-record.service.ts`): the sheet, the employee's month and what Operations asks through the
directory («حضور الطاقم», the crew boards) do not wait for a recompute. A frozen row is shown as it
was paid.

**Switching it back on** measures every day payroll has not closed, the days worked while it was off
included: the freeze computes the whole unfrozen month with the hours then in force. The setting says
so. **One case is on the pairing whatever the switch says:** somebody with no hours at all (no shift,
no department hours, a branch whose default pattern is off) has their scans paired as above.

**Accepted limits.** A check-out that closes an evening payroll has already closed is counted on
neither date: the closed row does not move, and the scan is still in its log. A night left with
Check-in in the morning, and no check-out, reads as a check-in on each date, since nothing tells it
from a forgotten check-out and an arrival. And a 24-hour guard who presses the wrong button on the
way out cannot be told from one starting the next duty. Those days are left to a correction, which
settles the evening and clears that check-in from the morning after it (§7); the guard's stays.

**The screens** (and the PDF reports) draw what measures a day against hours (the late and «لا يوجد جدول» counters, the
overtime column, the late and shortfall orders, punctuality, the limit lines, the expected span) only
while the switch is on, or where a day still carries such a figure. The exported file follows the same
rule: its required, late, shortfall, early-leave and calculated-overtime columns are written only when
the switch is on or a day in its range is closed. The correction and decision dialogs open with no
times, where they proposed 09:00–17:00, and a correction is filed for the day its times are for (§7). «الورديات», «إسناد الورديات» and «ساعات
العمل» stay editable and say that what is set there is not in force.

---

## Review trail

v1.0 — initial draft for owner review. §0 carried eleven open decisions.

v1.1 (2026-08-12) — **§0 D1–D11 ruled on by the owner in P-HR-01** and folded in, together with
the two boundary decisions taken beside them:

- **D6 refinement:** an `incomplete` day blocks that employee's payroll calculation until
  regularized (§4, §15.1).
- **D7 refinement:** regularization approval is **two steps** (`pendingManager → pendingHr`),
  mirroring Leave exactly — not manager-only (§7).
- **D10 made concrete:** the Attendance → Payroll feed contract is now formal and binding
  (§15.1), with the owner's field list (`employeeId`, `workDate`, `status`, `shiftId`, minutes,
  `approvedOvertimeMinutes`, `leaveId`, `branchId`, `flags`, `frozenAt`).
- **D-PR-07 Option A:** the Payroll Run owns the freeze trigger; no admin freeze endpoint, no
  unfreeze (§4, §5).
- **D-PR-01:** ADR numbers renumbered to the free sequence (ADR-027/028, §11); permission keys
  reshaped to the platform's two-segment `resource.action` generator (§5, §6); setting and
  scheduler keys prefixed `hr.attendance.*` (§9).
- One key **dropped, and the drop confirmed by the owner explicitly:** `attendance.viewAll` —
  ADR-004 scope on the grant (`own`/`branch`/`organization`) already expresses reach, and no
  existing HR resource carries a second "all" key beside its `view` (§6).

The document is **not frozen**: implementation starts only after the owner approves this
revision.

v1.2 (2026-08-16) — **reconciled against `main`.** Implementation went ahead across AT-1 → AT-7
and this document was never merged, so `main` came to cite a "frozen design v1.1" that no reader
could open. This revision changes **no ruling** and **no production code**; it records status,
states two open questions, and corrects what had aged:

- **Status corrected.** The v1.1 line forbidding implementation is superseded — §16 reconciles the
  design against the code phase by phase. D1–D11, D-PR-01 and D-PR-07 were all built as ruled.
- **D6-R opened (§4, §16.3).** The ruling's second half — that an `incomplete` day *blocks* the
  employee's payroll calculation — was not built. On `main` the day is excluded from every
  quantity and nothing announces it. Three ways to close it are set out; **none is chosen here.**
- **D12 opened (§17).** How device punches physically reach ECMS was never decided: D1 settled the
  source, not the transport. The options are named neutrally and **no protocol, endpoint, agent or
  polling design is assumed or recommended.**
- **§5 and §10 restated as built** — four regularization endpoints added by AT-5/AT-6 were missing
  from the API table, and the "five screens" count never matched the six routed screens plus the
  profile tab.
- **§11 marked as unpaid debt** — ADR-027 and ADR-028 were never written, though both rules are
  built and guarded.
- **§16.2 records the one designed-but-unbuilt integration**: attendance rows on the employee
  timeline (§1.6).

**Awaiting owner review.** Two decisions (D6-R, D12) are open by design; this revision exists to
put them in front of the owner, not to resolve them.

v1.3 (2026-08-29) — **landed on `main`, and D12's model ruled on.** v1.2 put two questions in front
of the owner; one has come back answered. This revision records that answer and finally merges the
document, so the "frozen design" that **26** files across the API and the web cite is a file a reader can open.

- **The document reaches `main` for the first time.** Section numbering is untouched, deliberately:
  production code cites this design by section, and renumbering would break the very citations
  merging it was meant to make openable.
- **D12 — model SETTLED (§17.2).** Eight rulings: the device is the natural source; the approved
  correction path may not be broken; `regularization` becomes its own punch source; a direct
  `manual` punch is not equivalent to a device punch; a device is a real entity with a branch, an
  activation state and a last-seen; one adapter per protocol behind a port, with no vendor named in
  the attendance service; `branchIdAtPunch` records the **device's** branch; and device-only
  exclusivity may not be switched on before health visibility exists.
- **Two live defects named by those rulings, both pre-dating this revision.** `crossBranchPunch`
  can never fire on a device punch, because import stamps the employee's own branch into a field
  documented as *where the punch physically happened* (D12.7). And an approved two-step
  regularization is **indistinguishable in the data** from an HR hand-entry — both `manual` (D12.3).
- **D12-T — transport ANSWERED (§17.4, 2026-08-31).** From the unit itself, a real export and the
  owner's statement about the network. The v1.2 hardware sentence turned out to be correct, and it
  was still right to carry it as **provenance rather than as a design input**: nothing built between
  the two revisions would have had to change had it been wrong, which is the property that made it
  safe to carry. The export measurement is the other half of the answer — it disqualifies the file
  path and leaves the device's own push as the ingestion route.
- **D6-R — ANSWERED (option C, 2026-08-31).** An unfinished day is named on the payslip rather than
  blocking it; §4 records the ruling and the measured cost that argued against blocking.

**Not frozen against further change; frozen against guessing.** Every decision in this document now
rests on a ruling or a measurement, and §17.4 names which.

v1.4 (2026-11-30) — **D13, the phone check-in, ruled on (§18).** Five rulings: the phone only,
inside any active area, every refusal kept; the location must be on; the phone is the person's by
a binding made on it, **with no HR approval** (the owner withdrew the approval step on 2026-11-30);
one phone check-in and one check-out a day; and beside the device the first punch counts, for the
check-out too. The last is an engine change, and §18 states what it changes for device-only days.
HR's three screens — the areas, the registered phones, the refused attempts — each take a page,
their own keys (§6, §18) and a row in the HR sidebar; there is no approve key.

v1.5 (2026-11-30) — **D13 re-based on `main`'s engine (§18).** While D13 was being built, `main`
rewrote the derivation engine: the owner's rule of 19 November (the first check-in, the first
check-out after it), re-taps collapsed by the organization setting
`hr.attendance.minPunchGapMinutes`, directional attribution, `checkedIn` / `checkedOut` / `pending`,
and the default working pattern for anybody with no shift. The merge kept `main`'s engine, and D13
now stands on it rather than beside it. **No ruling changes**; what v1.4 said about counting is
superseded before it ever reached `main`:

- **The fifteen-minute window is gone.** `DUPLICATE_PUNCH_WINDOW_MINUTES` and v1.4's rule that of
  two punches within fifteen minutes the first counts are withdrawn: re-taps are the setting's (10
  minutes by default), for the phone as for the readers. That window was v1.4's one change to
  device-only days; `main` already folds re-taps by its own setting (09:00 / 09:05 is one visit
  there too), so D13 now changes **nothing for device-only days**.
- **«For the check-out too» is `main`'s rule, not D13's.** The departure is the first check-out
  after the arrival, from either source. A reader scan with no direction is not a check-out, so it
  does not close the day ahead of a phone check-out after it.
- **Two additions to the engine, both turning on `source: 'mobile'`.** A phone punch counts on the
  work date it was written for and no other (`attributePunches`). And a phone check-in never
  outranks an earlier scan at a reader that is not a check-out — «لو بصم على الموبايل وبصم على
  البصمة احسب الاولى» — nor stands as the departure: the later check-in is «بس هنسجلها عادى»,
  recorded and not counted, whichever of the two came second (a reader check-in within two hours
  of the phone's is the repeat as well; later, it is `main`'s last-scan departure). Both halves live in `countedPunches` and turn on a phone
  check-in; the rest of `main`'s pairing — two reader check-ins, a reader-only day — is untouched.
- **The phone's check-out held back** within the setting's gap of the counted check-in (D13.4),
  strictly less, as the collapse measures it; the card carries the gap (`minPunchGapMinutes`).
- **The card's punches are the day row's** — the same expectation (the shift assignment, else the
  department's hours or the branch's default pattern, which has no shift name, so the card's
  `shift.name` may be null and the card says «مواعيد العمل» in its place), the same window,
  attribution and counting. The day's verdict — leave, the calendar, a manager's decision — stays
  the day row's; the card shows punches. The work date is always one whose window holds the punch
  (yesterday before today's window opens, tomorrow after an early-morning shift's closes, a held
  button in a gap), and a last scan is not a check-out (`MyPunchDto.direction`). One counted
  punch reads `checkedIn`, not v1.4's `incomplete`.

v1.6 (2026-11-30) — **D13's write rules, after review (§18).** No ruling changes; four places where
the phone wrote a punch the engine could not count, or could not write one it should:

- **A shift's check-out a little after it ended is still that shift's**, until the next day's shift
  starts and for six hours at most (the whole six when the next shift starts as this one ends — the
  24-hour guard). The card cut yesterday at its end once today's window was open, so the guard's
  08:10 check-out and a night's 06:05 one before a 09:00 day went to the new day, or not at all.
- **The re-tap hold is measured from the last scan the engine keeps**, not only from the counted
  check-in (D13.4): a reader's check-out pressed on arrival swallowed the phone's check-in, and a
  reader scan with no direction at the exit swallowed its check-out — each written, never counted,
  and holding the date's one phone punch of its kind. The card is told which phone punches are
  spent (`phoneRecorded`), and the answer says what became of a punch (`outcome`).
- **A card out of date writes nothing** (`stale`): the request names the work date the card offered,
  and a check-out for a day with no check-in is never written.
- **The phone's clock is moved onto the server's** for the fix it signs and the challenge it holds.
- **No new challenge while the fingerprint prompt is open** (2026-12-23). The card asked for one at
  its next five-second reading, the server dropped the one being answered, and any finger slower
  than that was refused as `fingerprintFailed`: 923 refusals against 213 punches in the first day
  of wide use.

Open with the owner, not changed: whether a presence-only reader's exit scan closes the day for the
phone. Today the card keeps offering «تسجيل الانصراف» over any scan that is not a check-out (a
lunch break reaches ECMS as one), so a phone check-out pressed after a reader's exit — the car
park at 17:20 after the reader's 17:00 — is the first check-out and becomes the departure, where
«لو بصم على الموبايل وبصم على البصمة احسب الاولى» would keep the 17:00.

v1.7 (2026-12-23) — **D14: working times are off (§19).** The owner's ruling, one switch over the
shifts, the departments' hours and the default pattern, off by default. Nothing stored is removed.

v1.8 (2026-12-24) — **The registered phone confirms itself (§18, D13.3).** The owner: «معظم الناس
بيجيلها ان موبايلها غير مسجل مع انه متسجل وداخل من نفس البراوزر». D13.3 read a browser without the
key as another phone, so only HR could help. On the morning of 24 December that was about 38 of the
275 phones that opened the card, 14% (29% of the iPhones, 10% of the Androids). The ruling stands:
one phone a person, and HR for another phone.

v1.9 (2026-12-24) — **A phone asking for the desktop site is a phone (§18, D13.1).** The owner, over an
iPhone the card had told to open the page from a phone: «التلقائي إنه فاتح كأنه Desktops ولازم أحوله
Mobile». Safari's «Request Desktop Website», which can be on for every site, and Chrome's «Desktop
site» make the browser name a computer («Macintosh», «X11; Linux»), and no page can turn that off. On
24 December, 06:00 to 12:00, the card was opened under those names from 21 addresses; of 11 looked at
over the day, 7 also opened it as a phone in the same browser version. The page now reads the touch
screen and its shorter side (under 600 px; an iPad's is 744 or more) and says so on each write
(`PHONE_DESKTOP_SITE_HEADER`), and the server believes that beside those two names only. Like the user
agent it is a declaration: the fingerprint and the phone's key are still the proof. The ruling
stands: an iPad, a tablet and a computer are refused as before.

v1.10 (2026-12-24) — **A browser that cannot do it says so, and which one can (§18, D13.3).** Approved by
the owner the same day. On 24 December the browsers of Xiaomi, OPPO/realme and vivo asked to register
from 21 addresses and not one registration came of it, and a page opened inside another app asked 27
times: the card said «لم يتم التحقق من البصمة. حاول مرة أخرى» or an error, and the person tapped until the
server's limit stopped them. A browser without WebAuthn (`canAskFingerprint`) now gets «لا يمكن تسجيل
الحضور من هذا المتصفح» and the browser to open, with no button. A browser may also say it can and then
fail (OPPO's appears to), so after a fingerprint that failed in any browser but Chrome or Safari
(`inMainBrowser`) the card says to try again and, if it goes on, to open that one. No browser is
blocked by its name: one that works, like Samsung Internet 30, goes on working.

v1.11 (2026-12-27) — **The card says inside or outside before the press, and the refusals are gathered by
area (§18, D13.1).** Approved by the owner the same day («أيوه عدّل كارت الحضور وصفحة المحاولات المرفوضة»). On
27 December, 06:30 to 07:50, about 234 people pressed and about 52 of them were refused `outsideAreas`,
195 times between them; about 40 were accepted later that day. The people are estimated from the request
log, which names nobody. A retry succeeded more often the longer it waited, as with somebody arriving and
not as with a GPS settling, and the card had shown them all a green «تم تحديد موقعك».
- **The card** asks the server about the position it would punch with (`shouldAskPlace`: when the
  position has moved, at most once in four seconds, and not while the punch waits for its time) and
  says «أنت داخل منطقة الحضور» or how far the nearest area is. Green now means inside. A person whose phone's
  own error reaches the area is told to wait for a finer position, any other to walk. With no answer the
  card says only that the location was found, in grey. A refusal stays on the card until the next press,
  even once the person is inside: the press carried the position of the tap, and a green card alone
  would send somebody who walked in under the fingerprint prompt away believing they had checked in.
- **`GET /hr/attendance/punch-attempts/by-area`** counts people, not presses: each once for an area, at
  the middle of their days' first attempts (`attemptsByArea`). Areas are ordered by the people refused
  within `REFUSED_NEAR_METERS` (100 m) of the edge. The page marks «راجع حدودها» when they are three or
  more, at least half of those refused there, and farther than their own phones' error. The mark asks
  about the outline as it stands, so it reads only the attempts made since the area last changed, and
  never marks a paused or removed one; the figures beside it are the whole period's, and a change made
  inside the period is dated on the row. It is a prompt to open the map: people pressing at the gate
  look the same.
- **Unchanged:** what is accepted and what is refused. The 100 m accuracy limit and the 25 m edge
  tolerance stand.

v1.12 (2026-12-28) — **A phone no browser can help is told so (§18, D13.3).** The owner, over an OPPO F3
(Android 6) whose card said to open Chrome: it was in Chrome. The last Chrome for Android 6 is 106, and it
has no WebAuthn there, so v1.10's words sent the person round in a circle. They had tried Opera too. Where
the browser cannot ask for a fingerprint and the phone's Android is before 7 (`isTooOld`), the card now
says the phone cannot do it, and to use the fingerprint device or a newer phone. Asking for the desktop
site, such a phone names no Android, and is known by a Chrome no later than 106. From 24 to 28 December
one model on such an Android asked for the card, and one request had the desktop form.
