# ADR-042: Weapon licences leave the employee record

**Status:** Accepted · **Date:** 2026-11-30 · **Relates to:**
[ADR-003](ADR-003-layered-feature-architecture.md) (a module owns its data),
[ADR-017](ADR-017-platform-identity-and-access-control.md) (the directory seam),
[security-module-design](../12-planning/security-module-design.md) (§3.2, decision D1),
[Deployment Strategy](../08-operations/deployment-strategy.md) §3 (expand → migrate → contract)

## Context

An employee record carries two fields about a weapon: `officer.weaponLicense.type`
(`company | personal`) and `officer.weaponLicense.expiry`. They were added when the only question
anybody asked of a licence was whether the person had one and when it ran out.

The Security Administration department asks six more. Its register («رخص السلاح», the owner's
sheet) distinguishes a company-held weapon from a personal one, and the two halves carry
**different fields**: a company licence is «مؤمنة» or «مؤقتة» and has an issue date, a renewal date
and an expiry; a personal one records «إعفاء ق م» and whether it has been renewed. None of that
fits two fields on an employee, and widening the employee record to hold it would put a
department's working register inside HR's aggregate — which is the coupling ADR-003 exists to
prevent.

The owner settled the ownership question on 2026-11-30: **the Security module owns weapon-licence
data in full.**

What makes this more than a field move is what already reads the HR field:

| Reader | What it does |
|---|---|
| HR employee screens | Show and edit it on the officer card |
| `hr/contracts` variable catalogue | `employee.weaponLicenseExpiry` prints on a contract template |
| `workforce-import` CLI | Loads it from the owner's workbook during a bulk employee import |

**What is actually in there** (live, 2026-11-30): 254 licences across 2,878 employee records — 61
company-held and 192 personal, plus one row typed as `motorcycle`. 40 of the company licences
expire in December 2026 and 104 licences of both halves are already past their date. The numbers
matter to this decision twice over: they are what settled the expiry question below, and they are
what the backfill has to move without losing any of it.

## Decision

**Weapon-licence data belongs to `security_weapon_licenses`. The employee record is not its home
and will not keep a copy of it.**

Three consequences:

1. **One shape, two halves — and one field they share.** One collection with an `ownership`
   discriminator rather than two collections, because every report, every expiry sweep and the
   employee's security card ask about *this employee's weapon licence* without caring which kind it
   is. The fields that apply to only one half are nullable and documented as such.

   **`expiresAt` is not one of them.** The owner's sheet prints the expiry under «عهدة الشركة»
   alone and the first draft of this ADR followed it; counting the employee records then showed
   **123 of 192 personal licences carrying a recorded expiry**, 83 of them already past. A personal
   weapon licence is a government licence that expires and is renewed like any other — the sheet's
   silence is about who chases the renewal, not about whether the date exists. Owner confirmed
   2026-11-30. The stricter reading would have had the backfill below discard 123 real dates and
   left the expiry sweep covering a quarter of the register.
2. **Consumers read through the platform, never through either module.** Security registers a
   lookup on the directory seam (`registerWeaponLicenceLookup`), as HR registers the employee
   lookups there. HR's contract variable reads that, so a printed contract shows the authoritative
   expiry whoever owns the storage — and HR never imports Security.
3. **The employee record's field is removed, in a later step, not this one.** See below.

### Delivery: expand → migrate → contract

The Deployment Strategy mandates this pattern for any schema change, so that a rollback never
needs a database rollback. Applied here:

| Step | Slice | What happens |
|---|---|---|
| **Expand** | SEC-3 ✅ | `security_weapon_licenses` is created and becomes the authoritative store. A re-runnable backfill copies every existing `officer.weaponLicense` into it. The seam is registered and the contract variable switches to it. **HR's field is untouched and HR's screens are unchanged.** |
| **Migrate** | SEC-3b ✅ | HR's officer card stops accepting the field: it is removed from HR's update input and rendered read-only, pointing at the Security register. `workforce-import` writes the new collection instead. The backfill is run once more to pick up anything written in between. |
| **Contract** | SEC-3c | `officer.weaponLicense` is removed from the model, the DTO and the import vocabulary. |

**The drift window is real and is named here rather than hidden.** Between SEC-3 and SEC-3b, HR's
field can still be edited while Security's collection is authoritative, so the two can disagree.
**SEC-3b shipped, so the window is closed in the code**; it stays open on a deployment running
SEC-3 alone until SEC-3b reaches it. Three things bound it:

- the backfill is **idempotent and re-runnable**, and running it again is the documented remedy;
- the authoritative value is the one every *reader* gets, because the contract variable and the
  security register both read the new collection from SEC-3 onward — a stale HR field misleads
  only somebody looking at HR's own officer card;
- SEC-3b is the next slice, not an eventual one.

Closing the window inside SEC-3 was considered and rejected: it would mean changing HR's input
contract and its officer card in the same change that introduces the new collection, which is
exactly the "one PR, two concerns" the review standards reject — and it would make the expand step
un-rollbackable, which is the whole point of doing it in three.

### What the data said that the sheet did not

Two things in this ADR come from counting the live records rather than from the owner's «رخص السلاح»
sheet, and both would otherwise have shipped as defects:

- **The expiry on a personal licence** (above) — 123 dates the halves rule would have dropped.
- **`motorcycle`** — HR's enum has a third value the sheet has no half for. It turned out to be
  **one row in 254**, on an employee with no rank, no reserve-officer flag and no profession-practice
  licence: a data-entry slip, confirmed by the owner on 2026-11-30. The backfill reports it and
  copies nothing, and the contract step below removes the value along with the field. The branch
  stays in the backfill with its report, because this runs against a live database and a value
  nobody expected is exactly what a migration should name rather than guess at.

### What SEC-3b actually had to do

Two of the three were obvious from this table. The third was not, and it is the one that would have
lost data:

`updateOfficer` **replaces the officer block whole**. With `weaponLicense` gone from the input, a
service that kept reading it from there would write `null` — so an HR officer correcting somebody's
rank would silently erase their stored licence, and the backfill above would then have nothing left
to migrate. The stored value is carried over from the record instead, and
`tests/integration/security-weapon-licence-freeze.spec.ts` is what says so.

The import's licence columns are still read. They are filed in the register by one pass at the end
of the run (`workforce-import/weapon-licences.ts`), which plans through the **same**
`planWeaponLicenceBackfill` the one-off backfill uses — so the import and the migration cannot
disagree about what «motorcycle» is, or about whether a holder who already has a licence gets a
second one.

### The second place the same fact lived: Operations' `hasWeapon` (SEC-4b)

HR's `officer.weaponLicense` was not the only copy. Operations' crew requirements carried
`hasWeapon` as a checkbox on every member — inherited from the legacy `selah` — and somebody had
to keep it true. In the live data they had not: **2 ticked rows against 254 real licences.** The
board that crews the cash runs was telling a planner that almost nobody was armed.

So from SEC-4b the fact is **read, not recorded**:

- `OperationsCrewMemberDto.hasWeapon` is answered by `getWeaponLicenceFactsBatch` — one read for
  the whole roster — and a licence past its expiry does not arm its holder, so a tick comes off by
  itself the day a licence lapses. A licence with **no expiry on file** does arm its holder: the
  register cannot say it lapsed, and 69 of the 192 personal licences are exactly that.
- The flag **leaves the input**: `SetOperationsCrewRequirements` no longer takes it, so a save
  cannot overwrite a fact the screen does not own. «كشف طاقم العمليات» keeps the column where the
  legacy screen had it and still shows green or grey — as a mark rather than a switch, with a note
  saying where it is kept. It is still one of the board's pool filters.
- It sits on the **member**, not inside the `requirements` block, because that block is `null` for
  a member nobody has ticked anything for: 14 rows against 254 licences. Inside the block the flag
  would have been invisible for almost everybody who actually carries a weapon.
- The stored column is **frozen, not dropped** — the same expand/migrate/contract discipline as
  HR's field, so a rollback to SEC-4 needs no database rollback. SEC-4c removes it. The honest
  limit of that: a requirements row **created** while SEC-4b is deployed takes the column's default
  of `false`, because the input no longer carries a value to put there. A rollback would therefore
  show those rows as unarmed until somebody ticked them — the same drift this ADR names for HR's
  field, in the same direction, and the reason the two contract steps ship together.

Operations does not import Security, and does not need to: the platform's seam answers an empty
map when no register is registered, so a deployment without the Security module shows nobody as
armed — the fail-closed direction for a flag about weapons.
`tests/integration/operations-crew-armed.spec.ts` runs both modules in one process and is the only
test that fails if that registration is ever dropped.

`hasLicense` and `hasTemporaryLicense` — «مزاولة المهنة» and «مزاولة مؤقتة» — were the same story,
and SEC-4b's second half finished it once SEC-2 gave the practising licence a register of its own.
They are read through `getPractisingLicenceFactsBatch` now, and the derivation is the one place
where this half differs from the weapon's: the seam hands over the CYCLE — its stage, which licence
was issued, the expiry — and Operations derives the two booleans, because «does he hold a practising
licence» is Operations' question and not Security's. A packet at a police station is not a licence;
an issued cycle past its expiry is not one either; and the two flags are two STAGES of one licence,
so at most one is ever true — the legacy carried them as independent flags, which is how one person
ended up ticked for both.

## Consequences

**Good.** The department's register can finally express what the department actually records.
HR's aggregate stops carrying a field no HR process uses. A consumer that needs the fact asks the
platform and is indifferent to which module stores it — the same inversion that already lets Fleet
validate a driver without importing HR.

**Costs.** Three slices instead of one, a drift window inside two of them, and a backfill that has
to be run as part of the release rather than forgotten. The consumer side adds two more
(SEC-4b and SEC-4c) and one read per roster on the crew board, which is a batch read and not a
query per member. `employee.weaponLicenseExpiry` keeps its
name as a contract-template variable — the name is in templates the company has already written,
and renaming it would break them for no gain.

**Since decided** (2026-11-30, security-module-design §9 Q6). «مؤمنة» and «مؤقتة» are **two stages
of one licence**, not two kinds of it: the temporary one is issued first and the secured one
replaces it when the full licence comes through. The owner's legacy system carried `mozawla` and
`mozawla_mo` as two separate flags on one person, which is the shape of a progression rather than of
a choice. So `kind` moves on a row — the same licence advancing — and the register is what shows
somebody who has been sitting on a temporary licence too long. It never splits a licence into two
rows, and the storage did not have to change.
