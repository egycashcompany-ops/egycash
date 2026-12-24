# ADR-048: The client registry lives in Marketing, tied to the existing lists through a seam

**Status:** Proposed · **Date:** 2026-12-24 · **Relates to:**
[BD-003](../01-domain/business-decisions.md#bd-003--one-shared-client-registry) (one shared Client Registry),
[ADR-040](ADR-040-supplier-registry-module-owned-with-a-seam.md) (the same choice for suppliers),
[Marketing and Contracts design](../12-planning/marketing-module-design.md) §3, §5.1, §5.2

## Context

BD-003 says ECMS has one Client Registry, owned by the Client Agreements context, and that no other module creates
clients. That context had no module, so three modules came with lists of their own:

- Operations' banks, where "the customer IS the bank" (`apps/api/src/modules/operations/banks/bank.model.ts:1`);
- ATM's banks, a separate list with another administrator (`apps/api/src/modules/atm/catalogs/bank.model.ts`);
- Gold's companies, funds and institutions (`apps/api/src/modules/gold/companies/company.model.ts`).

A bank served by two departments is two unrelated rows. Shipments, machines, bars, receipts, reports and past events
hold ids or names from these lists. The owner now asks for the department that signs contracts with all of them, so the
context gets its module. A contract needs one client, and its price must later meet the shipments that name a row of
Operations' list.

A module may not import another or read its collections (CONTRIBUTING §5).

## Decision

1. **Marketing owns the registry**, `marketing_clients`. The module id is `marketing`: HR holds the `contract`
   permission resource and the `/contracts` pages, so the reserved id `contracts` cannot be used.
2. **The three lists stay as they are.** Nothing in them is copied, moved, renamed or edited, and their screens and
   stored ids do not change.
3. **A client holds links** to its rows in them. A row belongs to at most one client, by a unique index. A person makes
   each link; the system suggests and never links by itself.
4. **`platform/clients` is the seam**, the way `platform/directory` and `platform/company-figures` are: each of the
   three modules registers a read-only source (its rows, names for a set of ids, and a row's branches where it has
   them), and Marketing asks. A source that fails or is missing is reported as unavailable, never as an empty list. The
   other direction, which client a row belongs to, joins the seam when a module outside Marketing first asks for it.
5. **Merging the lists is a later stage**, on the owner's GO, in an ADR that supersedes this one in part. Until then a
   new bank is still added in Operations or ATM by their own staff, and then linked.

## Alternatives considered

- **Move the three lists into one now.** It is where BD-003 points, but it rewrites the references of three live modules
  before the registry has been used once.
- **A platform registry.** It would settle the shape of a client before the department that owns it has worked with it;
  ADR-040 rejected the same for suppliers.
- **Contracts name a row of each list, with no client.** Cheapest, but a bank served by two departments would have no
  single file, statement or contact list.

## Consequences

- BD-003's rule that others "never create their own customer records" is not met yet: the three lists remain until the
  merge. What this gives now is one client above them. The owner was told on 2026-12-24 that the lists stay as they are
  and each client is linked to them, and answered «موافق» to the message that said so (design §13, D7).
- A row nobody linked has no contract and no price. It is listed for linking, not guessed by name.
- Operations, ATM and Gold each gain one small registration file and no new rule.
