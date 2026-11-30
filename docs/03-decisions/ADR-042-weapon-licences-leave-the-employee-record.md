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

## Decision

**Weapon-licence data belongs to `security_weapon_licenses`. The employee record is not its home
and will not keep a copy of it.**

Three consequences:

1. **One shape, two halves.** One collection with an `ownership` discriminator rather than two
   collections, because every report, every expiry sweep and the employee's security card ask
   about *this employee's weapon licence* without caring which kind it is. The fields that apply
   to only one half are nullable and documented as such.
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
| **Expand** | SEC-3 (this one) | `security_weapon_licenses` is created and becomes the authoritative store. A re-runnable backfill copies every existing `officer.weaponLicense` into it. The seam is registered and the contract variable switches to it. **HR's field is untouched and HR's screens are unchanged.** |
| **Migrate** | SEC-3b | HR's officer card stops accepting the field: it is removed from HR's update input and rendered read-only, pointing at the Security register. `workforce-import` writes the new collection instead. The backfill is run once more to pick up anything written in between. |
| **Contract** | SEC-3c | `officer.weaponLicense` is removed from the model, the DTO and the import vocabulary. |

**The drift window is real and is named here rather than hidden.** Between SEC-3 and SEC-3b, HR's
field can still be edited while Security's collection is authoritative, so the two can disagree.
Three things bound it:

- the backfill is **idempotent and re-runnable**, and running it again is the documented remedy;
- the authoritative value is the one every *reader* gets, because the contract variable and the
  security register both read the new collection from SEC-3 onward — a stale HR field misleads
  only somebody looking at HR's own officer card;
- SEC-3b is the next slice, not an eventual one.

Closing the window inside SEC-3 was considered and rejected: it would mean changing HR's input
contract and its officer card in the same change that introduces the new collection, which is
exactly the "one PR, two concerns" the review standards reject — and it would make the expand step
un-rollbackable, which is the whole point of doing it in three.

## Consequences

**Good.** The department's register can finally express what the department actually records.
HR's aggregate stops carrying a field no HR process uses. A consumer that needs the fact asks the
platform and is indifferent to which module stores it — the same inversion that already lets Fleet
validate a driver without importing HR.

**Costs.** Three slices instead of one, a drift window inside two of them, and a backfill that has
to be run as part of the release rather than forgotten. `employee.weaponLicenseExpiry` keeps its
name as a contract-template variable — the name is in templates the company has already written,
and renaming it would break them for no gain.

**Not decided here.** What «مؤمنة» and «مؤقتة» distinguish is still open
(security-module-design §9 Q6). It does not block this ADR: both are the owner's own words, they
are stored as a two-valued enum either way, and only the help text changes when he answers.
