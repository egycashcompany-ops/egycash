# Security Administration — delivery plan

**Date:** 2026-11-30 · **Owner of the answers:** EGYCASH · **Design:**
[security-module-design](security-module-design.md) ·
**Decision:** [ADR-042](../03-decisions/ADR-042-weapon-licences-leave-the-employee-record.md)

This is the *order of work* and the *decision queue*. What each slice contains is
[§11 of the design](security-module-design.md#11-delivery-slices); what the entities look like is
§3. Neither is restated here.

It exists because the design's slice table once said "SEC-2 onwards each wait on a question in §9".
That is no longer true in two ways: the questions are **all answered** (§4), and even before they
were, a substantial part of the licence packet was not blocked on any of them (§3).

---

## 1. Where this stands

| Slice | State |
|---|---|
| SEC-1 | ✅ The module, its manifest, and «بيانات الموظف الرئيسية» read through the directory seam |
| SEC-1b | ✅ That screen, its route, its navigation row and its bilingual strings |
| SEC-3w | ✅ The «رخص السلاح» screen: the register sorted by the renewal queue, the dialog that shows only the half that applies, and the navigation row — a page reaches the menu when its screen ships |
| SEC-3b | ✅ ADR-042 *migrate*: HR's officer input no longer accepts the field, the officer card shows the frozen copy read-only, and `workforce-import` files licences in the register through the backfill's own planner |
| SEC-3 | ✅ «رخص السلاح»: the collection, the register's API, ADR-042, the platform seam, HR's contract variable switched to it, and the backfill CLI. Amended after the owner's answers: the expiry is both halves', and `motorcycle` is recorded as a slip |

Everything else is ahead. Nothing is deployed: SEC-3 sits on `claude/ecms-security-qh12d7` with no
pull request, which is why §2 is the first section and not the last.

### 1.1 What the data said, which is not a software problem

Counting the live employee records to settle a design question turned up something the company
should act on regardless of any slice below:

| | عهدة الشركة | شخصى |
|---|---|---|
| **Valid** | 40 | 40 |
| **Expired** | 21 | 83 |
| **No date on file** | 0 | 69 |
| **Total** | **61** | **192** |

- **All 40 valid company-held licences expire between 13 and 31 December 2026** — inside a month of
  this document's date. They were presumably issued together and so they lapse together.
- **104 licences are already past their date**, the oldest in 2014.
- **69 personal licences carry no date at all**, so nothing can tell whether they are live.

This is in the plan because the module being built is what will *surface* it — SEC-3's register and
SEC-6's expiry sweep — and because nobody should wait for a screen to act on a December wall. The
numbers are as of 2026-11-30 and are reproducible from `hr_employees.officer.weaponLicense`.

---

## 2. The one time-sensitive thing: releasing ADR-042

ADR-042 splits the field move into **expand → migrate → contract** so a rollback never needs a
database rollback. Between the first two steps there is a window where HR's `officer.weaponLicense`
can still be edited while Security's collection is authoritative, and the two can disagree. The
window is **not open yet**, because nothing is deployed. It opens the moment SEC-3 does.

Closing it is a sequence, not a slice:

| # | Step | Who |
|---|---|---|
| 1 | Merge and deploy SEC-3. `db:sync-indexes` runs in Railway's pre-deploy, so the four indexes are built before the api starts | — |
| 2 | On the service shell: `node apps/api/dist/weapon-licence-backfill.cli.js` — **dry run**. Read the plan it prints: holders found, rows it would file, rows it would skip, rows it cannot map | me, then you read it |
| 3 | Same command with `--write`. Rows are attributed to the seeded administrator unless `--actor <userId>` names somebody | me |
| 4 | SEC-3b — freeze HR's field. Then run the backfill once more, to catch anything typed into HR between steps 3 and 4 | me |
| 5 | SEC-3c — remove the field from the model, the DTO and the import vocabulary, **including the `motorcycle` value** | me |

Steps 2–3 take minutes. **Step 4 is what shuts the window**, so it should follow the SEC-3 deploy by
days, not weeks — which is why it sits above the new screens in §5's order even though a screen is
the thing you would see.

**What the backfill will actually move** (counted live, 2026-11-30): 254 licences — 61 company-held,
192 personal, and one `motorcycle` row it reports and skips. 123 of the personal ones carry an
expiry date, which is the finding that changed the design (Q9 below).

The backfill is re-runnable on purpose: it is keyed on (employee, ownership), so a second run writes
nothing it already wrote and never overwrites a correction a clerk made in the new register. Running
it again is the documented remedy, not a risk.

---

## 3. What is NOT blocked — the finding

The design marks SEC-2 as waiting on Q3 and Q6. Splitting it shows that only part of it is:

**Documents 1–4 of the packet print exactly four facts per person** (§4): الاسم، الرقم القومى،
العنوان، الوظيفة. SEC-1 already answers all four — the name and the address from
`DirectoryEmployee`, the national ID from `DirectoryIdentityFacts`, the job from the organization
catalogue. **Nothing new is collected to produce them, and no licence state is printed on them.**

So the four letters can be written now, as a print-only slice, against the register that already
exists. They need:

- the owner's four layouts reproduced verbatim, the way `hiring-papers.ts` holds his fourteen
  hiring papers (824 lines for fourteen — these four are the same shape of work);
- `platform/pdf`, as `contract-pdf.ts` uses it;
- one Files category, `security-licence-documents`, following `ensureEmployeePhotoCategory`;
- the batch/single pair treated as **one template with a different row set** (§4 consequence 2),
  because document 1 *is* document 2 with more rows.

What stays blocked is the licence **entity and its lifecycle** — the `extractionStatus` column whose
vocabulary is Q3, and the `kind` whose two words are Q6. A letter does not print either.

This is a re-slice, not new scope. §11 of the design is updated to match: **SEC-2a** is the four
letters, **SEC-2** keeps the entity and the lifecycle, **SEC-2b** keeps the relatives form.

---

## 4. The decision queue — closed

**All of it was answered on 2026-11-30**, in one sitting. The answers are recorded where each one
becomes a rule — [§9 of the design](security-module-design.md) keeps the questions beside them, and
§3/§5 of that document keep the rules themselves. Summarised here only so this plan reads straight:

| # | Answer | Lands in |
|---|---|---|
| Q2 | «المواقف الأمنية» is a **security incident log** — a new entity | SEC-5b |
| Q3 | **Five stored licence states and `rejected`**; «منتهية» and «مُجدَّدة» derived, never stored | done (SEC-2) |
| Q4 | «رفع البطاقة» is **a tick; no scan is ever stored** | SEC-5 |
| Q5 | «تحت الإصلاح» is **an exit reason the report counts**, not a third movement or a flag | SEC-5 |
| Q6 | «مؤقتة» then «مؤمنة» are **two stages of one licence** — `kind` moves on a row | done (SEC-3), SEC-2 |
| Q7 | Gate log **one year**; the relatives form dies with the licence it was filed for, and within **six months** of the employee leaving | SEC-5, SEC-2b |
| Q8 | `motorcycle` is **a data-entry slip** — one row in 254, not copied, value removed with the field | done (SEC-3), SEC-3c |
| Q9 | A **personal** licence carries an expiry too — both halves do | done (SEC-3) |
| Q10 | Operations' three crew flags **read this module** instead of storing the same facts | done (SEC-4b, both halves) |

**Q9 and Q10 were not asked by the owner and were not in the design.** Both came out of reading the
live data and the existing code while building SEC-3, and both would have shipped as defects — Q9 as
123 expiry dates discarded by the backfill, Q10 as the same fact maintained in two places. They are
the reason this section is worth keeping rather than deleting now that it is closed: the next slice
should expect to find one or two more of them.

---

## 5. The order I propose

Nothing waits on an answer any more, so this is the whole remaining module.

| # | Slice | Why here | Size |
|---|---|---|---|
| 1 | **Release SEC-3** — merge, deploy, backfill dry run, `--write` | §2. The drift window opens when it deploys, so everything after it is measured from here | — |
| 2 | ~~**SEC-3b**~~ ✅ — HR's field is frozen; re-run the backfill as part of the release | Shuts the drift window | done |
| 3 | ~~**SEC-3w**~~ ✅ — the «رخص السلاح» screen | The first thing you actually see from SEC-3 | done |
| 4 | ~~**SEC-4b (weapon half)**~~ ✅ — Operations' `hasWeapon` becomes a seam read | Deliverable the day SEC-3 deploys, because that seam already exists. It removed a flag that was lying on the board that crews the runs: **2 ticked rows against 254 licences** | done |
| 5 | ~~**SEC-2a**~~ ✅ — the four letters, and the «أوراق الترخيص» screen | §3. The biggest piece of value that was never blocked | done |
| 6 | ~~**SEC-2**~~ ✅ — the licence entity, its five states, the Files wiring, and the «رخص مزاولة المهنة» screen | Unblocked by Q3 and Q6. The register the whole packet hangs off | done |
| 7 | ~~**SEC-4b (licence half)**~~ ✅ — `hasLicense` and `hasTemporaryLicense` become seam reads | Needed SEC-2's collection to read from, and came in at about its estimate once the weapon half's accessor and read-only column existed | done |
| 8 | ~~**SEC-4**~~ ✅ — the attachments screen and the `employee-documents` seam | Needed a new platform seam, which is why it was not earlier — and it turned out to be the platform's FIRST write-through seam, which is the part of the estimate that was wrong rather than the line count | done |
| 9 | ~~**SEC-2b**~~ ✅ — the relatives form | Unblocked by Q7. Its own collection, its own grant, masking by default, and the retention sweep that deletes it with its licence — plus his layout rendered verbatim, which is where most of the lines went | done |
| 10 | ~~**SEC-5**~~ ✅ — the gate logs | Unblocked by Q4 and Q5. Visitors and equipment, the tick, the exit reason, and the one-year sweep. Both of the owner's «less than you were about to build» answers held: the tick needed no file store and «تحت الإصلاح» needed no state, so two partial indexes did the work a third direction would have | done |
| 11 | ~~**SEC-5b**~~ ✅ — `security_incidents` | Unblocked by Q2. The seventh report's source — and the slice that let §0's «no incident entity is designed» be struck out | done |
| 12 | **SEC-3c** — remove `officer.weaponLicense` and its `motorcycle` value | Last of the ADR-042 three. **BLOCKED on the backfill, not on review** — see below | ~100 lines |
| 12b | **SEC-4c** — drop Operations' frozen `hasWeapon` column | The consumer side's contract step, released with #12, so it is blocked by the same thing | ~40 lines |
| 13 | ~~**SEC-6**~~ ✅ — the dashboard and the seven reports | Needed every collection above, and had them. Came in near its estimate; the two things that were not in it are named below | done |

Sizes are the diff I expect, for the <500-line review guideline — a template-heavy slice like SEC-2a
runs over it the way `hiring-papers.ts` does, and that is reviewed as data, not logic.

**SEC-4b came in at roughly three times its ~120-line estimate**, and the overrun is worth naming
because it is the kind that repeats: the server half was indeed ~120 lines, and the web half was
not. «سلاح» was read from `member.requirements` in five separate places — two pool filters, the
chips, the card and the roster's own columns — and each of them had fixtures written around the old
shape. Moving ONE fact out of a block that eleven others still live in costs what the readers of
that block cost, not what the fact costs. The remaining `hasLicense`/`hasTemporaryLicense` half
(#7) had the accessor and the read-only column it needed, and held to its estimate — the second
move of a fact out of that block cost a fraction of the first, which is the whole return on having
built `memberHolds` and `READ_ONLY_FLAGS` rather than five more `member.requirements?.` reads.

**SEC-2a came in at about its ~600-line estimate**, and the screen came with it rather than as a
separate SEC-2aw: the register is a log with one filter and one action, so splitting it the way
SEC-3/SEC-3w were split would have been two reviews of one small screen. The letters themselves
were the predicted shape — four layouts, one table, two signature blocks — and the only thing the
estimate did not carry is the collection: a letter has to be findable again, so
`security_licence_letters` keeps each one as the snapshot it printed from.

**SEC-6 came in at about its ~600-line estimate**, and two things in it were not line count. The
first is a defect it found rather than wrote: the reports query accepted a `branchId` and no figure
was filtered by it, so the dashboard's branch dropdown would have shipped doing nothing — found by
the integration test that asks whether a branch filter can widen what a reader sees, which is the
test that had to exist anyway. The second is a rule that was about to be written twice: the sweep
counted its window in Cairo days and the dashboard counted the same window in instants, which
disagree by up to a day at the edge. Both now read one `warnWindowEnd`. A figure on a screen and a
notification about the same licence are two readers of one rule, and the cheapest time to notice
that is before either has shipped.

**Fourteen slices, and the shape of them matters more than the count.** Items 1–4 are the ADR-042
release and the one screen it already earned: small, sequential, and they close an open window. Items
5–11 are the department's actual paperwork, each one a register somebody uses. Items 12–13 are the
tidy-up and the view over everything.

Two of them I would not reorder: **#2 before anything with a screen**, because a drift window left
open is the kind of thing that is discovered by a wrong date on a signed contract; and **#4 before
#5**, because it is 120 lines that stop a crew board from showing a licence somebody no longer
holds, and it is available the day SEC-3 ships.

### What #12 and #12b are actually waiting for

**The ADR-042 backfill has never been run on production.** Counted against the live database on
2026-12-01, with the module's own collections:

| | Live count |
|---|---|
| `hr_employees` (not deleted) | 2,878 |
| …of those, carrying `officer.weaponLicense` | **254** |
| `security_weapon_licenses` | **0** |
| `security_professional_licenses` | 0 |
| `operations_crew_requirements` with any frozen flag set | 3 |

So item #1's last step — «backfill dry run, `--write`» — is the step that did not happen, and
everything about the contract slices follows from that:

- **SEC-3c removes the field the backfill READS** (`employee.repository.ts`). Shipping it strands
  all 254 licences in a column nothing can reach any more, and removes the recovery path in the
  same commit. This is not a migration risk to be managed; it is data loss with no undo.
- **SEC-4b is already live and reads the register.** The register is empty, so «سلاح» on the crew
  board reads false for all 2,878 people today — which is honest about what the Security module
  holds and wrong about the world, and is fixed by running the backfill rather than by code.
- **SEC-6's weapon figures count the same empty register.** The dashboard is correct and reads
  zero.

`npm run backfill:weapon-licences` is re-runnable and was built to be (SEC-3): a dry run first, then
`--write`. It needs somebody with production access to run it and to read the dry run's report —
which is a decision for the owner, not a slice to be scheduled. **Nothing else in the module is
blocked.**

**Asked and answered: «سيبه دلوقتي» (owner, 2026-12-01.)** The three options put to him were to run
it himself and send the dry run's report, to have it done through the Atlas connection with the
counts reported before anything was written, or to leave production alone for now. He chose the
third, so this is a deliberate hold and not an oversight:

- nothing is lost — the 254 licences are still in `hr_employees`, which is exactly why SEC-3c must
  not ship before the backfill runs;
- «سلاح» on the crew board reads false for everybody meanwhile, and that is understood rather than
  undiscovered;
- whoever picks this up next should re-ask rather than assume, because the answer was «for now».

The next reader needs no new investigation: the counts above are the whole picture, and the dry run
is the next step whenever the answer changes.

---

## 6. Side item: the four presentation decks

Not module work, listed so it is not forgotten. The four `.pptx` decks (security EN/AR, lifecycle
EN/AR) carry **wrong statistics**: the repository was still being checked out when the first counts
were taken, so roughly half the codebase was not counted. Every wrong figure was an
**understatement** — 95,000 lines against 295,472 actual, 7 modules against 10, 148 collections
against 223, and nine more.

**No wrong figure reached the repository** — not the docs, not the code, not a commit message. The
error is in the four files and in what was said in chat.

The generator scripts were in the session scratchpad and are gone, so rebuilding a deck means
rewriting its generator: roughly half a session per deck, less if all four share one rewritten
generator. **Waiting on your answer:** all four, or only the one you are presenting next?
