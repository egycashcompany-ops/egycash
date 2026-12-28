# ADR-049: Marketing prices the work; Accounting will bill what Marketing closes

**Status:** Accepted · **Date:** 2026-12-24 · **Relates to:**
[Bounded Contexts](../01-domain/bounded-contexts.md) §3 (Finance owns pricing interpretation),
[Domain Model](../01-domain/domain-model.md) §4.7, §4.8,
[ADR-048](ADR-048-client-registry-in-marketing-with-a-seam.md) (the client registry),
[Marketing and Contracts design](../12-planning/marketing-module-design.md) §3.1, §5.7, §6

## Context

The domain documents split a price in two. Client Agreements holds the price list; Finance reads it, works out
what a shipment costs, and makes the invoice. Neither had a module. Marketing is now the module of Client
Agreements (ADR-048), and the owner asked that the terms of its contracts price the shipments: the areas, the
accounting unit and the cost. No Accounting module exists or is planned yet.

The rule that reads a price list is not small. It finds the client, the contract and the table of a day, the areas
of both ends, the units, the minimum and the rounding. The person who types a table must be able to try it, and
the charge must come out as the trial did.

## Decision

1. **Marketing owns the price list and the rule that reads it.** The rule is one pure function in
   `packages/contracts`, so the trial on the screen and the charge on the server cannot differ.
2. **Marketing will also own the exchange rates and the closed monthly statement** of a client, when shipments are
   priced (phase M4).
3. **Accounting, when it is built, takes closed statements as its input** and makes invoices, collection and ledger
   entries from them. It does not price again.
4. **Operations is unchanged**: it supplies facts and never computes money owed.

## Alternatives considered

- **Wait for Accounting.** The price tables would be typed with no way to try them, and the first charge would be
  worked out months later against tables nobody had checked.
- **The rule in Operations**, beside the shipments. It breaks point 4, and Operations would have to read contracts.
- **The rule in both Marketing and Accounting.** Two readings of one contract differ sooner or later, and the client
  sees one of them.

## Consequences

- Bounded Contexts' line on Finance changes: Finance bills what Client Agreements has priced and closed.
- A price is one person's table, two people's approval and a signed document. Accounting cannot change it; it asks
  Marketing for a correction annex.
- If Accounting later needs to price other work, that work's price list joins Marketing first, or a new ADR moves the
  rule.
