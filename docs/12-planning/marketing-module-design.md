# Marketing and Contracts — «إدارة التسويق والتعاقدات» (design)

**Status:** v0.9 (2026-12-24). M1 (§12.1) and M2 (§12.2, on the owner's «ابدأ المرحلة الثانية العقود والأسعار») are
built; the later phases are proposed. The owner agreed to
D2–D7 (§13) and to the drawing of the price table, and asked for the review and the build to start. The review of
[`design-review`](../../.claude/skills/design-review/SKILL.md) and what it changed are in §16.
**Module id:** `marketing` (§3), at `apps/api/src/modules/marketing/` and `apps/web/src/modules/marketing/`.
**Evidence** is cited as `path:line` against `main` at `8ba34982`. «» marks Arabic quoted from the
owner or from the product, or a name this design proposes for a screen, which its text then says in
English. Every figure in an example is invented: no price, party or term of a real contract is written
in this repository (§4.3).

## Summary

One module holds the **client registry** (banks, companies, funds), the **contracts and their
annexes**, and the **price tables**. Every value is entered on a screen: services, areas, the size of
the accounting unit, prices, minimums, terms, exchange rates and who approves. A price changes only
through a signed document with a date, so old work keeps its old price. A shipment with no price is
listed as unpriced and never counted as zero. It is built in phases: clients, contracts and prices,
drafting, the cost of cash transport, ATM and gold, then marketing.

## ملخص تنفيذي

- موديول واحد فيه **سجل العملاء** (بنوك وشركات وصناديق)، و**العقود وملاحقها**، و**جداول الأسعار**.
- كل القيم بتدخل من الشاشات: الخدمات، المناطق، حجم الوحدة المحاسبية، السعر، الحد الأدنى، نسبة
  الزيادة، مدة العقد، سعر الصرف، ومين بيعتمد.
- كل عقد له جدول أسعار مستقل، وكل تغيير في السعر بمستند موقَّع له تاريخ سريان. القديم مايتغيرش.
- الشحنة اللي مالهاش سعر تظهر في قائمة لوحدها، وماتتحسبش صفر.
- التنفيذ على مراحل: العملاء، ثم العقود والأسعار، ثم صياغة البنود، ثم حساب تكلفة نقل الأموال، ثم
  الـATM والذهب، ثم التسويق.

## 1. What was asked

The owner, 2026-12-23:

> موديول إدارة التسويق والتعاقدات. الحقيقة لسه فكرته مش مكتمله فى دماغي بس هو المسئول عن التعاقد مع
> البنوك والشركات والصناديق سواء لنقل الأموال أو لماكينات الصراف الآلى أو للذهب والمعادن والمستندات
> الثمينة. وصياغة هذه العقود وبنودها (هذه البنود سيتم الاستعانه بها فى حساب الشحنات فيما بعد والمناطق
> والوحده المحاسبية للشحنه وتكلفتها وهكذا). مديره موجود فى المهندسين فقط.

And on 2026-12-24, after sending the data sheets of the company's cash-transport contracts:

> عايز البيانات تبقى dynamic وانا هبقى ادخلك القيم بتاعتها

| # | Requirement | Where |
|---|---|---|
| R1 | Contracts with banks, companies and funds | §5.1, §5.5 |
| R2 | For cash transport, ATMs, gold and metals, and valuable documents | §5.3, §12 |
| R3 | Drafting the contracts and their clauses | §5.8 |
| R4 | The terms later price the shipments: areas, the accounting unit, the cost | §5.7, §6 |
| R5 | Its manager sits in Mohandessin only | §8 |
| R6 | The data is dynamic; its values are entered, not coded | §4 |

Today the contracts are paper, ECMS holds no price, and the only program that works out a cost is the
old accounts one, whose faults make it charge less than the contract (§2.1).

What the contracts the owner sent show, as shapes (their values stay out of this page):

- one contract per client and service, then dated annexes that change a price or add places;
- a price per **accounting unit**, where the unit is an amount of money and part of a unit counts as
  a whole one; one price for local currency, **in pounds**, and one for foreign, **in dollars**;
- a **minimum number of units**, which differs by place and by contract at the same unit price;
- **places grouped differently in each contract**: the same town is in one contract's group and is
  not named in another's;
- a yearly increase that is written in the contract and not always applied on renewal;
- coins priced by the carton, and one special service priced by a first block, then each next part,
  plus fixed fees.

### 1.1 Not in this design

- Invoices, collection and the general ledger: Accounting's, when it exists.
- Merging the three client lists into one (ADR-048 point 5), or changing any of their screens.
- Working out penalties or tracking service levels: a contract's penalties are kept as text.
- Employees' contracts, which are HR's.
- Prices for ATM, gold and valuable documents before M5, and prospects before M6 (§12).

### 1.2 Size

Assumed, and to be checked against production when each phase is planned: clients in the tens to low
hundreds, contracts and annexes the same, a bank's branches up to a few hundred, shipments in the
thousands a month. So a bank's branches and the three lists are read whole (§5.2, §5.4), while a
month's costs are worked out in pages (§5.10).

## 2. What already exists

| Fact | Where |
|---|---|
| *Decided, not yet met:* one shared Client Registry, owned by Client Agreements; no other module creates clients | [BD-003](../01-domain/business-decisions.md#bd-003--one-shared-client-registry) |
| Money is bound to a currency; amounts in two currencies never mix silently. The enabled currencies are today a list Operations keeps | [BD-004](../01-domain/business-decisions.md#bd-004--multi-currency-ready-egp-first), `apps/api/src/modules/operations/currencies/currency.model.ts:9` |
| Operations emits billable facts and never computes money owed; **Finance owns pricing interpretation**. This design departs from the second half (§3.1) | [Bounded Contexts](../01-domain/bounded-contexts.md), line 106 |
| Clients are kept today in three lists: Operations' banks, ATM's banks, Gold's companies and funds | `apps/api/src/modules/operations/banks/bank.model.ts:1`, `apps/api/src/modules/atm/catalogs/bank.model.ts:37`, `apps/api/src/modules/gold/companies/company.model.ts:2` |
| A delivery **confirmed** with its paper receipt records the bank billed for the shipment (`deliveryConfirmation`); a delivered shipment nobody confirmed has none | `apps/api/src/modules/operations/shipments/shipment.model.ts:60` |
| The money may be collected from a branch of any bank, not only the one billed | `apps/api/src/modules/operations/shipments/shipment.service.ts:377` |
| The day the money is received from the bank is `collectionDate`. The old program's `rec_date` became it, and the secured board heads it «تاريخ الاستلام» | `docs/12-planning/operations-module-design.md:138`, `apps/web/src/modules/operations/components/ShipmentsBoard.tsx:983` |
| A shipment holds its amounts per currency, in whole minor units | `apps/api/src/modules/operations/shipments/shipment.model.ts:80` |
| Operations keeps an areas list, «المناطق»: names offered while typing a branch's area, which a van's direction is matched to. A branch stores two texts, its operations area and its accounts area | `apps/api/src/modules/operations/areas/area.model.ts:1`, `apps/api/src/modules/operations/bank-branches/bank-branch.model.ts:21` |
| Cartons are counted only when the vault receives a secured shipment, not on a daily one | `apps/api/src/modules/operations/vault/vault-custody.model.ts:47` |
| There is no exchange rate anywhere | `apps/api/src/modules/hr/payroll/report-builder/report-dimensions.ts:25` |
| Approval chains are data, edited on an existing screen, and pinned to a document at submission | [ADR-041](../03-decisions/ADR-041-money-approvals-on-the-platform-engine.md) |
| A module reads another only through a platform seam | [ADR-040](../03-decisions/ADR-040-supplier-registry-module-owned-with-a-seam.md), `apps/api/src/platform/company-figures/index.ts:1` |
| Employment contracts have templates, an allow-list HTML sanitizer and PDF output | `apps/api/src/modules/hr/contracts/shared/template-html.ts:2`, `apps/api/src/platform/pdf/index.ts:1` |

Nothing in the product records valuable documents.

### 2.1 The old accounts screens

The owner sent the source of the old accounts program on 2026-12-24: five screens for one bank at a
time (receipts, contract terms, currency rates, a branch's area, cost). It holds no data. What it
settles for this design:

| The old program | Here |
|---|---|
| Unit sizes per bank; a price and a minimum per pair of areas, local and foreign apart | the same, with groups of areas in one row and both directions (§5.7); it needed a row for each pair and each direction |
| The foreign price is in dollars, and is turned into pounds at the dollar's **buying** rate on the **day of receipt** (`rec_date`) | the same, on `collectionDate` (§5.9, D6) |
| Other currencies become dollars through their own buying rates, are summed, then counted in units | the same (§5.9) |
| Rates are typed once a day, buying and selling, for all currencies on one page | the same page, its currencies from Operations' list through a seam (§5.2) |
| An accounts clerk sets each branch's area, one bank on one page | the same page (§5.4) in place of matching text |
| Only a receipt confirmed twice is priced; a route with no price is marked red | `deliveryConfirmation` (§2), and the unpriced list |

What is not carried over, each read in the source the owner sent, which is not in this repository:

- a unit price loses its fraction when it is saved;
- a currency other than the dollar counts as zero;
- a day with no rate gives a foreign cost of zero, with no mark;
- one price list with no dates, so a new price changes every old shipment;
- a branch's area is saved by the branch's name, in every bank that has a branch of that name;
- the cost page names a period it does not filter by, and its Excel file has no cost in it.

## 3. Names

- **The id is `marketing`, not `contracts`.** `contracts` was reserved for this context
  (`docs/01-domain/bounded-contexts.md:91`), but HR holds the `contract` permission resource
  (`apps/api/src/modules/hr/hr.module.ts:1574`) and the `/contracts` pages
  (`apps/web/src/platform/app/App.tsx:425`), and `@ecms/contracts` is the shared package. A module may
  not reuse another's resource name. `marketing` is the department's own name.
- Collections carry `marketing_`, permission resources `marketing…`, routes `/api/v1/marketing/…` and
  `/marketing/…`.
- **Client** («العميل») is the word, never "customer"
  ([Ubiquitous Language](../01-domain/ubiquitous-language.md)). **Area** is the word for a pricing
  place, **annex** for a signed change to a contract, **accounting unit** for what a price counts.

### 3.1 Who owns the price

The domain model gives a client's price list to Client Agreements, and the billable fact and the
invoice to Finance (`docs/01-domain/domain-model.md:221`). Bounded Contexts then gives "pricing
interpretation" to Finance. Here Marketing keeps the price list **and** the rule that reads it (§6),
the exchange rates (§5.9) and the closed monthly statement (§5.10), because the owner asked for the
terms to price the shipments, no Accounting module exists, and one rule must serve the trial box and
the charge. Accounting, when it is built, takes closed statements as its input and makes the invoice
from them; it does not price again. The rule is built in M2, for the trial box, so M2's plan brings the
ADR that says so and changes line 106. M1 stays inside what Client Agreements already owns.

## 4. Dynamic: what is entered, and what is code

### 4.1 Entered on the screens

| Value | Kept on |
|---|---|
| Services offered, and their names | the services list (§5.3) |
| Areas, and the area each bank branch is in | the areas list (§5.3) and «تعيين المناطق» (§5.4) |
| The accounting unit: its size, its currency, whether part of a unit counts whole | the price table's units (§5.7) |
| Which areas one price covers, and whether both directions; a fixed amount per shipment | the price table's row |
| The price, its currency, the minimum units; a first block then each next unit | the row's line for one unit |
| Term, start, end, renewal, notice days, yearly increase, VAT | the contract (§5.5) |
| Kinds of papers: confidentiality, service level, power of attorney … | the paper kinds list |
| Clauses and contract templates | the clause library (§5.8) |
| Exchange rates by day, buying and selling | the rates page (§5.9) |
| Who approves, in what order | the platform's approval chains screen |
| How many days before the notice period to warn; the last signing day a contract may be registered with (§7.2) | the module's settings, on the platform's settings screen |

No list is seeded with prices, sizes or minimums. An empty price table says it is empty; it never
falls back to a default figure.

### 4.2 Code, and why

Adding to one of these needs a code change; none of them is a value the department would type:

1. **What can be counted** (the *measure*). M2 has two: an amount of money, and cartons. A measure
   exists only when some screen records it. The vault also counts boxes and bags, which no contract sent
   prices by; they join when one does. ATM and gold measures join with their phase (§12).
2. **The three ways a price is charged**: each unit; a first block then each next unit; a fixed amount
   once per shipment.
3. **The line of business of a service** (`cashTransport`, `atm`, `gold`, `valuables`): it tells the
   rule which module's facts to read.
4. **The states of a contract** (§7).
5. **Short closed lists**: a client's kind, an annex's kind, a renewal's mode, a link's source.

### 4.3 The owner's values

They enter through the screens into the database. They are never in a seed, a spec, a fixture or a
document. If there are too many to type, M2's plan adds an upload screen.

## 5. Data

The base fields (`apps/api/src/shared/base/base.model.ts`) and `version` on every row. Money is whole
minor units, hundredths whatever the currency, with a currency code. Dates are Cairo days.

### 5.1 Clients — `marketing_clients`

`code` («CL-00001», from the module's counter), `name {ar, en}`, `nameKey` (the name folded by
`packages/contracts/src/common/fold-name.ts:9`, unique among live rows), `kind` (`bank` | `company` |
`fund` | `government` | `other`), `address`, `taxNumber`, `commercialRegistry`,
`contacts[] {name, role, phone, email}`, at most 20, `papers[]`, `notes`, `isActive`. Never deleted:
retired by an edit, as a supplier is.

`links[] {source, sourceId}`, at most 20, ties a client to its rows in the three existing lists. `source`
is one of `operationsBank`, `atmBank`, `goldCompany`. A source row belongs to at most one client: a unique
multikey index on the pair, partial on `links.sourceId` being an id, since a client with no link would
otherwise be indexed as an empty pair and only one such client could exist.

`papers[] {paperId, kindId, fileId, label, fileName, mime, size, addedByUserId, addedAt}`, at most 20, is
the supplier's papers list with a kind from the paper kinds, under the supplier's limits: PDF, JPEG, PNG or
WebP, 10 MB, kept for ever. Whoever sees the client opens them. The form therefore says that a paper which
shows prices does not belong here; from M2 its place is its contract, where §11 guards it.

### 5.2 Reading the other lists

`platform/clients` is a new seam ([ADR-048](../03-decisions/ADR-048-client-registry-in-marketing-with-a-seam.md)).
Operations, ATM and Gold each register a **client source**, read only:

```ts
interface ClientSourceRow {
  id: string;
  name: LocalizedString; // Gold keeps one name: it fills both
  kind: MarketingClientKind; // a bank is `bank`; Gold's `institution` is `other`
  isActive: boolean; // Gold's `status`
}
interface ClientSourceBranch {
  id: string;
  name: string;
  code: string;
  areaText: string | null; // the accounts area, or the operations area when that is empty
  isActive: boolean;
}
interface ClientSource {
  key: 'operationsBank' | 'atmBank' | 'goldCompany';
  rows(): Promise<ClientSourceRow[]>; // every live row, retired ones too
  branchesOf?(rowId: string): Promise<ClientSourceBranch[]>; // Operations only
}
```

The seam asks a source and answers its rows, or `null` when the source failed or is not loaded, which it
logs. A caller names a `null` source as unavailable and never shows it as an empty list. The lists are
short (§1.2), so a client's page reads them whole too. No module imports another. No row of the three
lists is copied, moved or edited.

| When | The answer |
|---|---|
| a source is unavailable while the waiting rows are listed | 200: the others' rows, and the name of the one that did not answer |
| a source is unavailable on a client's page | 200: the link is shown as «غير متاح الآن» (not available now) |
| a linked row was deleted in its own list afterwards | the link is shown as «محذوف من قائمته» (deleted from its list), and can be removed |
| Operations is unavailable on «تعيين المناطق» | 503: the page has nothing to show without it |

«ربط العملاء» (linking clients) lists the rows no client holds, a retired one marked. A row whose folded
name equals a client's offers that client; any other offers a new client, its names and kind filled in from
the row for the person to correct. `POST /clients` takes the link in its body, so the client and its link
are one write. Nothing is linked without a press.

**A new client**, from M1 on, is created here when the work starts in Marketing. A new bank that
Operations or ATM must serve is still added by their own staff in their list, then appears in «ربط
العملاء» until somebody links it. BD-003 is met only when the lists are merged (ADR-048 point 5).

**Currencies** reach Marketing the same way, from M2: Operations registers its currency list (id, code,
name, active, and whether it is the pound) with the platform, read only. A price stores the currency's id, as a
shipment's line does, because the code can be edited on Operations' screen. The pound is told by the code, the
name and the old spellings together, as Operations' boards tell it, since the live codes are the old program's
numbers. While the list does not answer, a price table can neither be saved nor opened for editing: 503.

### 5.3 Lists

- **Services** — `marketing_services`: `name {ar, en}`, `nameKey`, `line` (§4.2), `isActive`, `sortOrder`.
  The line is chosen when the service is added and never changes, since it decides what a price reads.
- **Areas** «مناطق التسعير» — `marketing_areas`: `name {ar, en}`, `nameKey`, `isActive`, `sortOrder`. An area
  is the smallest place any contract names; a contract groups areas as it likes.
- **Paper kinds** — `marketing_paper_kinds`: `name {ar, en}`, `nameKey`, `isActive`, `sortOrder`.

`nameKey` is the folded Arabic name, unique among live rows of its list. An area's is folded by
`foldOperationsAreaName` (`packages/contracts/src/modules/operations.ts:4270`), which also reads «المعادي» and
«معادي» as one, so that the suggestion of §5.4 never meets two areas. Nothing is deleted: `isActive: false`
retires a row, which keeps its name and stays on what already names it, and cannot be chosen anew.

**From M2, an area may sit inside a larger one.** A later contract may name a smaller place than any
before it. The new area is then entered *inside* the old one, and the branches there move to it. A service
whose rows do not name the new area prices it as the nearest area around it that they name, so the
contracts already approved go on as they were. The larger area is chosen when the smaller one is added and
never changes, so no loop can be made and no table is repriced by moving an area. M1 has no contract to
read it: M2 adds the field, `insideAreaId`, which is null on every area entered before.

**Why not Operations' areas list?** It exists to suggest names and to match a van's direction, its desk
renames and retires rows for that purpose, and nothing refers to a row by id. A price that followed it
would change when a van's route is renamed. The two lists stay apart, and Operations' accounts area text
prices nothing.

### 5.4 Branches' areas — `marketing_branch_areas`

`branchId` (an Operations bank branch, unique), `areaId`. A person sets it on «تعيين المناطق»: choose a
bank, see its branches in one table, set many with one press, save together, with a filter for those not
set. **The page goes by bank, not by client**, because a route's other end may be a branch of a bank that
is not a client (§2).

The page suggests an area when the branch's area text (§5.2) names one, compared by the areas' own fold. It
sets nothing by itself. The text alone is not enough: Operations' import writes one area into both of a
branch's texts
(`apps/api/src/modules/operations/bank-branches/import/plan-branch-import.ts:22`), and that area serves
its vans, not the contracts.

The table is read 100 branches to a page. What the person chose stays while they move between a bank's
pages, and leaving the bank asks first. The browser's Back leaves it without asking: the choices are then
kept, counted in the header under their bank's name and saved to it, and are asked about before a choice on
another bank replaces them. A save carries only the branches changed, at most 200, and the page
asks for a save when it holds that many: for each branch, the area the person saw and the one they chose,
either of which may be none. If any of them now has another area, nothing is saved, and the page says so and
reads again. Two first choices for one branch at the same moment meet the unique index and get the same
answer.

The assignment has no dates. Correcting a wrong area is meant to correct the months still open, and a
closed statement keeps the areas it was closed with (§5.10).

### 5.5 Contracts — `marketing_contracts`

| Field | Holds |
|---|---|
| `code` | «MC-00001» |
| `clientId`, `serviceIds[]`, `title`, `clientReference` | one or more services on a contract |
| `signedOn`, `startsOn`, `termMonths`, `endsOn` | the end is worked out from the term and may be typed over |
| `annexEndsOn` | the end an active annex gives, or null; where the page says "the contract's end" it is this one, or else `endsOn` |
| `terminatedOn`, `terminationReason` | the last day covered, when ended early |
| `renewal` | `mode` (`automatic` \| `byAgreement` \| `none`), `noticeDays`, `increaseBasisPoints` or null, `note` |
| `vatBasisPoints` | or null: not stated |
| `paymentTerms`, `penalties`, `notes`, and `renewal.note` | text; may state amounts, so withheld with the prices (§8) |
| `clauses[]` | the contract's own copy, from M3 (§5.8) |
| `ourSignatory`, `clientSignatories[] {name, role}` | who signs |
| `papers[] {kindId, fileId, …}` | the signed copy, marked as such, and related agreements; at most 40 |
| `status`, the pinned chain, `approvalSteps[]`, `approvalRounds[]` | §7: the chain as it stood at submission, the decisions of this round, and the rounds that ended in a return to draft |
| `submittedByUserId`, `submittedAt` | who may not decide it (§7.1) |
| `activationNo` | the order documents became active in, from one counter; it settles two of one date (§5.7) |
| `registered` | true for a contract signed before the system (§7.2) |

Everything but the papers is fixed once the contract is submitted. A contract is saved only with its client, a
title, one service or more, its start, its end or its term, and its renewal mode, which when `automatic` needs a
term; so a submission lacks nothing but, perhaps, prices.

**The arithmetic of a term.** A term of `n` months ends the day before the same day of the month `n` months
later: from 1 January, 12 months end on 31 December. From a day that month does not have, it ends on that
month's last day. Later automatic terms are counted from the day after the contract's end, typed or not.

### 5.6 Annexes — `marketing_annexes`

`contractId`, `no` (1, 2, 3 … per contract), `kind` (`amendment` | `renewal` | `correction`), `subject`,
`notes`, `signedOn`, `effectiveFrom`, `newEndsOn` or null, `papers[]`, and the same status fields. Whether it
changes the prices is chosen when it is made, and shows by its having a table. `subject` is a title every reader
of the contract sees, so the form says to write no price in it; `notes` is withheld with the prices.

An annex changes two things the system reads: the price table, and the end of the contract. Any other
term it changes is written in its `notes` and its paper.

An annex is made for an active or a terminated contract only; the second still needs corrections. Its first day
is not before the contract's start and not after `terminatedOn`. It may be after the contract's end, as a
renewal's is, if it states a new end or the contract renews by itself. A renewal always states one, and a new
end is not before the annex's own first day.

The end an annex gives counts by the rule of §5.7 for tables: of the active annexes that state one, the
latest-dated decides, and of two of one date the one activated last. So an old renewal registered late does
not move the end back, and a correction can.

**A price changes only through a contract or
an annex**, so every price has a document behind it. `correction` is for a table entered wrongly.

### 5.7 Price tables — `marketing_price_tables`

One per contract, and one per annex that changes prices. Each is **complete**, not a difference: a new
one opens as a copy of the one in force **on its own date**, and the screen marks what changed.

- `contractId`, `annexId` or null, `basedOnTableId` or null. The table has no state or date of its own:
  it is edited while its document is a draft, and its date is the contract's `startsOn` or the annex's
  `effectiveFrom`.
- `units[]`: `name`, `measure`, `size`, `roundUp`; for an amount, `currency` and `covers`: named
  currencies, or every currency that no unit of the table names, converted to the unit's own.
- `rows[]`: what the screen shows as one row. `name`, `serviceId`, `route` (null for everywhere, or
  `fromAreaIds[]`, `toAreaIds[]`, `bothWays`), `fixedAmount` per shipment or null, and `lines[]`, at
  most one per unit: `unitId`, `charge` (`each` | `firstThenEach`), `price`, `minimumUnits`, and for
  `firstThenEach` the first block's units and price. Every price carries its own currency.

**The table in force on a day** — the one definition the rest of this page uses. The contract covers
the day: it is active or terminated, the day is on or after `startsOn`, not after `terminatedOn`, and
not after `endsOn` unless it renews automatically. The table is then the contract's **latest table on that
day**: of its tables whose document is active or terminated and whose date is on or before the day, the one
with the latest date; between two with one date, the one activated last, which is how a correction wins.

**Two routes meet** when some shipment could be read as travelling both: they share an area at one end and an
area at the other, in one of the directions each prices. Areas are compared as they are written, never by what
sits inside them: a row for Cairo and a row for a district inside it do not meet, because §6 reads each end of
a shipment as one area for the whole service.

Refused when the document is submitted, each naming the line:

- two lines of one service whose routes meet, and whose units cover one currency or count one measure.
  A row for everywhere meets every route;
- two fixed amounts of one service whose routes meet;
- a line whose unit is not in the table, or whose service is not the contract's;
- a unit no line prices, and a row with neither a line nor a fixed amount;
- a cash-transport service of the contract that no row prices. In M2 only services of that line take rows; a
  contract for others alone keeps an empty table until M5.

A copy can miss what happened since it was taken. Submitting and activating are refused unless `basedOnTableId`
is still the contract's latest table on this one's date, a table of that same date included; the draft is then
opened again from the one that is. The latest, and not the one in force: a renewal starts the day after a
contract ends, when nothing is in force. Opening it again replaces the draft's table with a copy, raised by the
increase the person states there, which the screen fills in for a renewal. If a **later-dated** table is already
active, the screen names it and says that this change is not in it and ends on its date, until a correction
writes it there.

### 5.8 Clauses and templates (phase M3)

`marketing_clauses` (title, text, service or all, `isStandard`) and `marketing_templates` (ordered
clauses with fields such as the client's name and the price table). A contract keeps its **own copy**
of its clauses, so a later edit of the library changes no contract; a clause that differs from the
standard is marked for whoever approves. The editor and the sanitizer now sit in HR. M3 moves both
to shared code and leaves HR's behaviour as it is; it does not make a second copy.

### 5.9 Exchange rates (phase M4)

`marketing_exchange_rates`: `day`, `currency`, `buying` and `selling`, in pounds, stored as whole
ten-thousandths. One page holds a day's currencies. The **buying** rate of the day of receipt does two
things: it turns a currency into the unit's own, through pounds, to count the units, and it turns a price
in a foreign currency into pounds. The selling rate is kept for the record and prices nothing.

A day without a rate takes the latest one before it, and what is charged names the day used. A currency
with no rate at all leaves the shipment unpriced, with the reason; never zero.

### 5.10 The unpriced list and the monthly statement (phase M4)

A cost is worked out when read and stored nowhere, so a delivery whose confirmation is taken back leaves
by itself. The **unpriced list** holds every confirmed delivery the rule could not price, with its
reason. A **statement** (`marketing_statements`) is one client's month. Closing it freezes the shipments'
facts, their areas, the table and the rates used, and the amounts; nothing later changes it. A document
whose date falls inside a closed month is refused. M4's plan writes its fields.

### 5.11 Alternatives rejected

| Choice | Rejected | Why |
|---|---|---|
| A complete price table per document | Storing only what changed | the price on a day would be put together from a chain of differences, and one wrong link changes every later day; a complete table is what the paper annex shows |
| | A start and an end date on each line | what one annex changed, and who approved it, could not be shown or approved as one thing |
| A price changes only through a document | Editing a price with a date | it is the old program's fault (§2.1) with a history added; nothing would show why |
| Groups of areas on a row | A row per pair of areas and direction | the old program's shape: many rows for one written price |
| An area list of the module's own | Operations' list | §5.3 |
| One area per branch, with areas inside areas | A branch-to-area map per contract | every contract would need every branch mapped again |
| | Dates on the map | a correction would need the past edited anyway; closed months are frozen |
| A cost worked out on read until a month is closed | Storing it when the delivery is confirmed | an undone confirmation, a corrected area or a late rate would each need a repair job |
| The rule in Marketing | In Operations, or waiting for Accounting | Operations never computes money (§2); Accounting does not exist (§3.1) |

The client registry's alternatives are in ADR-048.

## 6. The price rule

One pure function in `packages/contracts`, used from M4 by the server and from M2 by the «جرّب السعر» box (try
a price) on the price table, so the trial and the charge apply the same rule. The box runs it in the browser
on the table as it stands on the screen, saved or not. Until M4 it asks for the rate, since none is stored.

**Which shipment, on which day.** A shipment is priced once its delivery is confirmed
(`deliveryConfirmation`, §2). The **day of receipt** is its `collectionDate`, on a daily and on a secured
shipment. It chooses the table and the rate.

**Which table.** The billed bank's client, by its link. Then that client's contracts covering the day
with a service of the line `cashTransport`; no two active contracts of one client may cover one service
on the same day, and activating the second is refused. Then the service whose rows cover the route. The
shipment itself names no service, so when the rows of two services cover its route, it waits on the
unpriced list for a person to choose.

**Which rows.** For each service, an end's area is the branch's own if the service's rows name it, or else
the nearest area around it that they name. It is decided service by service, so that a small area named by
one service does not hide the larger one another service prices. A row for everywhere covers any route,
also one whose branch has no area.

Then, over the lines of the rows that cover the route:

1. Every currency of the shipment must be covered by the unit of one of these lines. One that is not
   leaves the **whole shipment unpriced**. A route whose rows hold fixed amounts and no lines prices the
   shipment whole, whatever it carries.
2. `quantity` = what the shipment has of the unit's measure, its currencies converted to the unit's own.
   Zero: the line is skipped. A count the shipment does not hold is not zero: the rest is priced, and
   the shipment is marked «عدد الكراتين غير مسجَّل» (carton count not recorded) until somebody settles it.
3. `units` = quantity ÷ size, rounded up when `roundUp`.
4. `billed` = the larger of `units` and `minimumUnits`.
5. `amount` = `billed` × price; or the first block's price, plus the larger of zero and (`billed` − first
   block) × price.

The row's `fixedAmount` is added once. Anything that has no answer (no client, no contract, no service,
no route, no rate) leaves the shipment unpriced with that reason.

**Rounding.** Quantities are kept exact, as whole numbers over a whole number, until the units are
counted; nothing is rounded between currencies. A line's amount is rounded once, half up, to the
hundredth of its currency, which changes something only when `roundUp` is off. An amount in a foreign
currency is then turned into pounds and rounded once, half up, to the piaster. It is shown as itself, as
the rate and as pounds; only pounds are added up.

**VAT** is outside the rule. The amounts are before it, and the statement adds the contract's rate on a
line of its own, or says that the contract states none.

*Invented example.* A unit is 100,000 EGP, 10.00 EGP a unit, minimum 20. A shipment of 2,550,000 is
25.5 units, billed 26: **260.00**. A shipment of 300,000 is 3 units, billed 20: **200.00**.

The minimum applies per shipment and per unit, so a shipment with local and foreign money meets each
one's minimum on its own (§13, D3).

**What was checked.** The shape of a table could express every price line of the contracts the owner
sent, the block-priced service included, and no two lines claimed one route. That was tried once,
outside the repository, and compared no amount with a bill. M4 is accepted when one client's past month,
worked out by the rule, is reconciled with the statement that was really sent, also outside the
repository.

## 7. Life of a contract

### 7.1 States

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> underApproval: submitted
    underApproval --> draft: rejected, or withdrawn by its submitter
    underApproval --> approved: chain complete
    approved --> draft: reopened, the approval is void
    approved --> active: signing recorded
    active --> terminated: ended early, with its last day
    terminated --> terminated: its last day corrected
```

An annex has the same states up to `active`. A draft is the only state that can be deleted, and a
contract the client will not sign is reopened and deleted, or kept as a draft.

- Approval runs on the platform engine under two request types, `marketing.contract` and
  `marketing.annex`. Submission is refused, with a message that says so, when no chain is set, when a step has
  nobody on it, or when the first has only the submitter: the engine would step over an empty one, and a
  contract would pass with one approval in place of two. Whoever submitted a document does not decide it, and
  whoever decided one step of a round does not decide another. A rejection's comment stays on the document.
- Whoever stands on a later step may decide before the earlier one, which is then written as covered: the
  engine's rule for every chain, from the owner's own words
  (`apps/api/src/platform/approvals/approval-chain.ts:141`). The general manager can do that from the contract's
  page, which says what it cancels; their own list of waiting decisions shows a contract only once the first
  step is settled.
- A chain can hold **two steps**, «اعتماد» and «اعتماد نهائي», each with its own key (§8): these records
  belong to the whole company, and the engine takes one key once at one level
  (`apps/api/src/platform/approvals/approval.service.ts:360`).
- Signing is recorded with the day and the signed scan. That makes the document active; from then on
  §5.7 says from which day its table counts.
- **Ending soon** and **past its end** are worked out from `endsOn`, not stored, and nobody closes a
  contract that ended. A daily task tells the manager `noticeDays` plus the setting's lead days before
  the end, and a contract with no notice days the lead days alone. One that renews automatically is
  announced again before each later term ends, until a renewal annex is recorded.
- **Renewing** opens a `renewal` annex with the new end and a copy of the prices raised by the yearly
  increase, each rounded half up to the hundredth. The manager changes any figure or removes the
  increase. Nothing rises by itself.
- Past its end, a contract that renews automatically keeps its last prices and is marked for review.
  Any other stops pricing, and later shipments are listed as unpriced.

### 7.2 Contracts signed before the system

«تسجيل كعقد ساري» (register as a contract in force) takes a draft, filled in on the same screens as any other,
straight to `active` without the chain, with its signed copy and the day it was signed. An annex of a
registered contract, and of no other, is registered the same way. Each is marked «مسجَّل» and audited, and is refused for
whatever a submission would be refused for, but the chain.

It must not become a way around approval. The signed scan is required. `signedOn` may not be later than the last
signing day in the module's settings, which starts empty and allows none, so once the old contracts are in, a
new one cannot come this way; the same day holds for a registered contract's annexes, and a later annex goes
through the chain. Its key is in no seeded role: an administrator gives it to whoever enters the old contracts,
and takes it back.

## 8. Access

The department works from one office, for the whole company. Records carry no branch, and every key
counts at organization scope only: each route refuses a narrower holder (§12.1, M1.0), and
`orgWideScreens` (`apps/api/src/platform/kernel/module-registry.ts:84`) keeps its menu row from them.

| Key | Opens |
|---|---|
| `marketingClient.view` / `.create` / `.edit` | clients, their papers and links |
| `marketingCatalog.view` / `.manage` | services, areas, paper kinds, and branches' areas |
| `marketingContract.view` / `.create` / `.edit` / `.delete` (drafts) / `.export` | contracts and annexes; `.edit` also submits, withdraws and reopens |
| `marketingContract.approve` / `.approveFinal` | the two steps of the chain |
| `marketingContract.sign` | recording a signing, and ending a contract early |
| `marketingContract.register` | §7.2 |
| `marketingPrice.view` / `.edit` | price tables, and all that shows a price |

**Prices have their own key.** Without `marketingPrice.view` the server sends a contract with no amounts, none
of the texts that may state one (§5.5), no comment of a decision, and no paper of the contract or its annexes;
hiding them on the screen would not be enough. One exception, since nobody can approve what they cannot see:
from its first submission on, a document's prices and papers open to whoever holds `.approve` or
`.approveFinal`, whatever became of the document, and to whoever may decide in an approver's place
(`approval.override`). The table it was copied from comes with it, since a changed price means nothing beside no
old one. Reading the contract itself still takes `marketingContract.view`. A text that is withheld cannot be
written either: a save that sends one is refused to whoever cannot read it. Giving a person that key is how the
owner names them (§13, D2). Later phases add their own keys with the operations they guard.

Seeded roles: «مدير التسويق والتعاقدات» (marketing and contracts manager: every key but `register` and
`approveFinal`) and «أخصائي التسويق والتعاقدات» (specialist: no `approve`, `approveFinal`, `sign` or
`register`). M2 adds a third, «الاعتماد النهائي للعقود» (final approval of contracts: `marketingContract.view` and
`approveFinal`), to be given to the general manager beside their own role (§13, D1): Senior Management's roles
carry no other module's approval key (`apps/api/src/modules/executive/executive-roles.ts:8`). All are managed
roles: the code owns their keys, and each deploy brings them up to date.

## 9. API of M1 and M2

All under `/api/v1/marketing`, lists paginated, Zod at every edge, writes held to `version`.

**M1.** Every key counts at organization scope only.

| Path | Methods | Key |
|---|---|---|
| `/clients` | GET | `marketingClient.view` |
| | POST; may carry one link | `marketingClient.create` |
| `/clients/:id` | GET | `marketingClient.view` |
| | PATCH | `marketingClient.edit` |
| `/clients/:id/papers` | POST | `marketingClient.edit` |
| `/clients/:id/papers/:paperId` | GET the bytes | `marketingClient.view` |
| | DELETE | `marketingClient.edit` |
| `/clients/:id/links` | POST | `marketingClient.edit` |
| `/clients/:id/links/:source/:sourceId` | DELETE | `marketingClient.edit` |
| `/client-sources/unlinked` | GET: rows no client holds, with a suggestion, and the sources that did not answer | `marketingClient.view` |
| `/services`, `/areas` | GET | `marketingCatalog.view` |
| `/paper-kinds` | GET | `marketingCatalog.view` or `marketingClient.view` |
| `/services`, `/areas`, `/paper-kinds`, and each with `/:id` | POST; PATCH | `marketingCatalog.manage` |
| `/branch-areas/banks` | GET: the banks to choose from, retired ones marked | `marketingCatalog.view` |
| `/branch-areas/banks/:bankId` | GET: its branches, their areas and a suggestion | `marketingCatalog.view` |
| | PATCH `{changes: [{branchId, seenAreaId, areaId}]}` | `marketingCatalog.manage` |

**M2.** Every key counts at organization scope only. An annex has a contract's own paths under
`/annexes/:id`, with the same keys, but termination.

| Path | Methods | Key |
|---|---|---|
| `/contracts` | GET | `marketingContract.view` |
| | POST: a draft, with an empty price table | `marketingContract.create` |
| `/contracts/export` | GET: the register as a CSV file, with no price in it | `marketingContract.export` |
| `/contracts/:id` | GET: with its annexes, its tables' dates, its trail and what the reader may do | `marketingContract.view` |
| | PATCH, a draft | `marketingContract.edit` |
| | DELETE, a draft | `marketingContract.delete` |
| `/contracts/:id/annexes` | POST: a draft, with a copy of the prices when it changes them, raised by an increase it may state | `marketingContract.create`, and `marketingPrice.edit` when it changes them |
| `/contracts/:id/papers`, `/contracts/:id/papers/:paperId` | POST; DELETE, not the signed copy | `marketingContract.edit` |
| | GET the bytes | `marketingContract.view`, and the prices' rule (§8) |
| `/contracts/:id/submission` | POST; DELETE withdraws, by whoever submitted | `marketingContract.edit` |
| `/contracts/:id/approval-decisions` | POST | `.approve`, `.approveFinal` or `approval.override`, then the engine's answer |
| `/contracts/:id/reopening` | POST | `marketingContract.edit` |
| `/contracts/:id/signing` | POST: the day and the signed copy, in one write | `marketingContract.sign` |
| `/contracts/:id/registration` | POST: the same, for §7.2 | `marketingContract.register` |
| `/contracts/:id/termination` | POST | `marketingContract.sign` |
| `/price-tables/:id` | GET, with the table it was copied from | `marketingContract.view`, and the prices' rule (§8) |
| | PUT the whole table, while its document is a draft | `marketingPrice.edit` |
| `/price-tables/:id/base` | POST: copy it again from the latest table on its date, raised by an increase it may state | `marketingPrice.edit` |
| `/currencies` | GET: Operations' currencies, through the seam | `marketingPrice.view` |

## 10. Pages

| Page | Route | Built after the pattern of |
|---|---|---|
| «العملاء» (clients), and a client with «ربط العملاء» (linking) as a tab of the list | `/marketing/clients`, `/marketing/clients/:id` | Administrative Affairs' suppliers |
| «تعيين المناطق» (branches' areas) | `/marketing/branch-areas` | the old accounts page (§2.1) |
| «البيانات المرجعية» (reference lists: services, areas, paper kinds) | `/marketing/setup` | Administrative Affairs' catalogs |
| M2: «العقود» (contracts), and a contract: data, prices, annexes, papers, history | `/marketing/contracts`, `/marketing/contracts/:id` | Administrative Affairs' purchase requests |
| M2: an annex: its data, prices, papers, trail | `/marketing/contracts/annexes/:id`, since an annex is read, and a notice of one opens, by its own id | the contract's own page |
| M2: the price table's editor, with «تجربة السعر» (a trial) | `/marketing/contracts/:id/prices/:tableId` | Administrative Affairs' request editor |
| M3: the clause library and templates | `/marketing/clauses` | HR's contract templates |
| M4: «أسعار العملات» (exchange rates) | `/marketing/rates` | the old accounts page |
| M4: «تكلفة الشحنات» (shipment costs), with the unpriced list and the statements as tabs | `/marketing/costs` | the old accounts page's columns: day of receipt, receipt number, the two branches and codes, areas, currency, value, total in dollars, units, unit price, rate, cost; with a period filter, a total, and an Excel file that holds the costs |

The price table reads as the paper does: a row per group of areas, a column per unit, each cell a
price and its minimum. Areas with no price are named under the table, and under each row the areas it
covers because they sit inside one it names. The pages go through the project's UI steps when they are
built.

## 11. Audit, realtime, files

Every write is audited: a client's papers and links on the client (`client`), a bank's branch areas as one entry
per save on that bank's assignments (`branchAreas`, its id the Operations bank's), and everything else on its
own record (`service`, `area`, `paperKind`; later phases add theirs). M1 emits no event. **The audit holds no
amounts.** The platform's audit list, export and timeline hide only fixed field names and know no permission
(`apps/api/src/platform/audit/audit.masking.ts:18`), so a price change is written as which line changed and by
which document, and the figures stay in the two tables, which the contract's page shows side by side to a holder
of `marketingPrice.view`.

Topics are registered for realtime with ids only. Papers are filed under `marketing/client`,
`marketing/contract` and `marketing/annex` behind file authorizers
([ADR-023](../03-decisions/ADR-023-entity-derived-file-authorization.md)), so the platform's own file links open
nothing the module would refuse: the authorizer asks for the key at organization scope on reading as on
writing. Reading a paper of a contract or an annex takes what reading its prices takes (§8), since the signed
scan shows them. Writing one takes `.edit`, `.sign` or `.register`: Files tells an authorizer nothing of the
route, which asks for its own one of the three first (§9).

## 12. Phases

| Phase | Delivers | Needs |
|---|---|---|
| **M1** Clients and lists | §5.1–§5.4 without areas inside areas, the seam, their pages | this review |
| **M2** Contracts and prices | §5.5–§5.7, areas inside areas (§5.3), §6 with the trial box, §7, approvals, end-of-contract notices, the currency seam, the ADR of §3.1 | M1 |
| **M3** Drafting | §5.8, a printed contract | a full contract text |
| **M4** Cost of cash transport | shipment facts through a seam, coin cartons on a daily shipment, §5.9, §5.10 | M2 |
| **M5** ATM, gold, valuable documents | their measures and facts | their contracts |
| **M6** Marketing | prospects, visits, offers that become contracts | its own design |

**Branches' areas come in M1**, though nothing reads them before M4: the owner was asked about a first
phase of «العملاء والقوائم وتعيين المناطق» and answered «وابدأ مراجعة التصميم والتنفيذ». Setting every branch of
every bank is typing that can go on while M2 is built, the contracts already sent name the areas, and an
area found later goes inside the one it splits (§5.3), so no branch outside it is touched again.

Operations supplies facts and computes no money (§2). Later phases get a plan of their own before they
are built.

### 12.1 Delivery plan of M1

Five slices, in this order, each with its tests and documents and each leaving every check green. They
reach `main` in one merge. Files are new unless marked *edit*. A path under `modules/`, `platform/` or
`shared/`, and a bare `seed-….ts`, is in `apps/api/src/`; any other is from the repository root.

**M1.0 Shared pieces.** A module may not import another
([Module Structure](../02-architecture/module-structure.md), §4), and code is not copied across modules (§6).
What Marketing needs and a module holds privately moves to shared code first. Each old file stays, so no
file that imports it changes and nothing behaves differently; it re-exports what left it, or wraps it where
the table says so.

| Moves | From | To |
|---|---|---|
| `collectionReady`, with its spec | three copies: `modules/it/mobile-lines/ensure-collection.ts`, `modules/administration/shared/collection-ready.ts`, `modules/compliance/shared/collection-ready.ts` | `shared/base/collection-ready.ts` |
| `isDuplicateWrite`, `assertCurrentVersion`, the audit verbs; `assertNotTaken(taken, refusal)` and `explainDuplicate(error, taken, refusal)`, which now take the module's own refusal | `modules/administration/shared/master-data.ts`, which wraps those two with `duplicateRefusal` | `shared/base/master-data.ts` |
| the counter's floor: `highestCodePipeline(prefix, digits)` and the number read back from its answer | `modules/administration/shared/document-number.ts`, which wraps them per series | `shared/base/code-floor.ts` |
| the multipart intake of one file | `modules/administration/shared/file-upload.ts` | `platform/files/multipart-intake.ts`, exported by `platform/files/index.ts` (*edit*) |
| `companyWide`, which now takes one key or several | `modules/executive/shared/company-wide.ts` | `platform/rbac/company-wide.ts`, exported by `platform/rbac/index.ts` (*edit*) |
| the form dialog's frame, and where the focus goes as a dialog opens and closes | `AdministrationDialogFrame.tsx` in `apps/web/src/modules/administration/components/`, which wraps it with its own marks | `apps/web/src/shared/ui/FormDialog.tsx` |
| the viewer of a stored file and the scan chip | `ModuleFileViewer.tsx`, beside it | `apps/web/src/shared/ui/StoredFileViewer.tsx` |
| what a scan state offers and how long the page waits for it; what an edit keeps when the record moved | `supplier-view.ts` and `refusals.ts` in `apps/web/src/modules/administration/lib/` | `stored-file.ts` and `form-edits.ts` in `apps/web/src/shared/lib/` |

Four things stay where they are. Compliance's intake answers a malformed body differently.
Administration's `file-store.ts` is reached by specs that mock Files and carries its link helpers, so
Marketing asks `fileCategoryService` for its one category itself. The search of a register exists in shared
code already (`shared/utils/register-search.ts:30`), and Marketing uses that one. Compliance's and
Executive's dialog frames are theirs to replace.

**M1.1 The module and its lists.**
`packages/contracts/src/modules/marketing.ts` (schemas, DTOs, `MARKETING_*` constants; exported from
`packages/contracts/src/index.ts`, *edit*). `modules/marketing/`: `marketing.module.ts`,
`marketing-roles.ts`, `marketing.seed.ts` (the indexes, the file category, the client code's counter, the
roles), `marketing-indexes.ts`, `marketing.mappers.ts`, `lists/` (one service, repository and router for the
three lists, each with its own model and literal entity ref), `shared/`. *Edits:* `modules/index.ts`,
`platform/realtime/realtime-registry.ts` with `apps/web/src/platform/realtime/invalidation-registry.ts` (the
lists' topics), `packages/contracts/src/errors/index.ts` with `apps/web/src/shared/lib/errors.ts` (each
refusal in Arabic and English) and its spec, `scripts/check-page-registry.mjs`, and
`apps/web/src/platform/localization/i18n.ts` (the module's name on the roles page).

The new refusals; a contact past the 20th is refused by the schema, as a supplier's is:

| Refusal | Status | When |
|---|---|---|
| `MARKETING_DUPLICATE` | 409, naming the field | a live row holds the name |
| `MARKETING_LINK_TAKEN` | 409, naming the client | a source row is on another client |
| `MARKETING_LIMIT_REACHED` | 422 | a 21st paper or link on one client |
| `MARKETING_RETIRED_REFERENCE` | 422 | a retired area or paper kind chosen anew |
| `MARKETING_SOURCE_ROW_UNKNOWN` | 422 | the source answers and has no such row; a branch that is not the bank's |
| `MARKETING_SOURCE_UNAVAILABLE` | 503 | a link or a branch's area is saved, or «تعيين المناطق» opened, while the source does not answer |

A branch whose area changed since the person looked is the platform's `STALE_DOCUMENT` (409), as a stale
`version` is.

**M1.2 Clients, papers and links.** `platform/clients/index.ts` (the seam of §5.2). `client-source.ts` in
`modules/operations/`, `modules/atm/` and `modules/gold/`, each registered from its module file (*edit*), as
`company-figures.ts` is, and each on a read its module has: `operationsBankBranchRepository.liveOfBank`,
`atmBankService.list`. `modules/marketing/clients/`: model, repository, service, papers, links, audit, routes,
after `modules/administration/procurement/suppliers/`. The code «CL-00001» is taken inside the create's
transaction from `marketing_counters`, built with `shared/base/counter.ts`; the counter is ensured at boot and
before each create, outside the transaction, at the highest code already used. A link is saved only after its
source has named the row. The client's topic and its web mapping come here.

**M1.3 Branches' areas.** `modules/marketing/branch-areas/`: model, repository, service, routes, and its
topic. The list merges one bank's branches, read through the seam, with their saved areas, then filters and
pages in memory: the branches of one bank are read whole, and no query crosses modules. A save checks that
every branch is the bank's, then writes in one transaction.

**M1.4 Screens and the menu.** `apps/web/src/modules/marketing/`: the pages of §10 for M1, after the
suppliers and catalogs pages of `apps/web/src/modules/administration/pages/`. *Edits:*
`apps/web/src/platform/app/App.tsx`, `apps/web/src/platform/localization/i18n.ts`,
`apps/web/src/shared/lib/remembered-filters-coverage.spec.ts`; and the menu, which comes with its pages: the
category «إدارة التسويق والتعاقدات» / "Marketing and Contracts" (`seed-navigation.ts`, order 33, after the
others) with the three rows of §10, its icon a new drawing, two hands shaking
(`apps/web/src/shared/ui/icons.tsx`, `apps/web/src/platform/navigation/app-icon.tsx`). Five specs count or
list the menu and change with it: `seed-navigation.spec.ts`, `seed-navigation-module-icons.spec.ts`,
`apps/api/tests/integration/auth-seed-login.spec.ts`, `apps/web/src/platform/navigation/module-icons.spec.ts`,
and one of the module's own.

M1 declares only the keys it uses: `marketingClient.*`, on the page «العملاء», and `marketingCatalog.*`, on
«البيانات المرجعية», which «تعيين المناطق» shares. The rest arrive with the phase whose screen asks for them,
and the two managed roles gain them at that deploy. A person whose key is narrower than the organization
is refused on every read and write (`companyWide`).

Nothing is migrated: the collections start empty, and the three lists do not depend on the module. Taking it
out again is reverting the merge; the collections it leaves are read by nothing.

### 12.2 Delivery plan of M2

Seven slices, in this order, each with its tests (§15) and documents and each leaving every check green. They
reach `main` in one merge. Paths read as in §12.1.

**M2.0 Shared pieces.** As in M1.0: the old file stays and re-exports what left it, so Administration's own specs
run unchanged.

| Moves | From | To |
|---|---|---|
| what a document keeps of its chain: the entry's and the round's schemas, the entries stored and read back, the decider's name, the engine's subject, the settled trail, the eligible approvers among a step's holders, the conditional writes of a decision and of a round's end | `approvals.ts`, `approval-trail.ts` and `approval-host.ts` in `modules/administration/shared/` | two folders beside the engine, since some of Administration's specs replace all of `platform/approvals`, and what moved must still reach what they put there: `platform/approval-hosts/`, what is stored and written, which loads nothing of the engine; and `platform/approval-subjects/`, what the engine reads |
| the loop of a daily sweep, which now takes the module's name for its log lines | `modules/administration/shared/daily-sweep.ts` | `shared/base/daily-sweep.ts` |
| a CSV file's cells, lines and columns | `modules/administration/shared/csv-cells.ts` | `shared/utils/csv-cells.ts` |
| which currency is the pound and which the dollar, with the folding it needs | `apps/web/src/modules/operations/lib/day-board.ts`, `apps/web/src/shared/lib/fold.ts` | `packages/contracts/src/common/currency-kind.ts`, `common/fold-text.ts` |

Administration's Unit, its refusals and its two-person pairs stay where they are. How a round ended is each
module's own list. In Marketing itself, the papers of `clients/client-papers.ts` become `shared/papers.ts`, one class
told whose papers it keeps and how a paper kind is checked, for clients, contracts and annexes.

`approvalService.ensureChain(requestType, steps)` is new (*edit* `platform/approvals/approval.service.ts`,
`workflow.repository.ts`): it writes a type's first company-wide chain when no row of that type was ever there,
deleted ones included, and takes the unique index's refusal, when two processes start together, for done.
Marketing's seed calls it for both types with the owner's two steps (§13, D1), each at level `organization` and
captioned «اعتماد مدير التسويق والتعاقدات» and «اعتماد المدير العام». What an administrator changes or deletes on the
chains screen afterwards stays so.

**M2.1 The shapes and the rule**, in `packages/contracts/src/modules/`, pure and with no server or screen:

- `marketing-prices.ts`: the table's schema; what is wrong with a table (§5.7), each problem naming its row and unit
  by their keys; the latest table on a day; a raise;
- `marketing-price-rule.ts`: §6, on whole numbers of any size (`bigint`), a quantity kept as a fraction until its
  units are counted;
- `marketing-contracts.ts`: the schemas and DTOs of contracts and annexes; which act each state takes; a term's
  arithmetic; the days a contract covers and whether two share one; the end of its current term, whether it ends
  soon and whether it is past its end.

A row and a unit carry a `key` the screen makes, so a line names its unit, and a refusal its row, before anything
is saved. Days are `YYYY-MM-DD` text on the wire and in the database, compared as text.

**M2.2 Areas inside areas, and the currencies.** `insideAreaId` on `marketing_areas`, taken by the create alone:
an active area, or none. Its DTO names the area around it. `platform/currencies/index.ts` is the seam of §5.2, and
Operations registers its list (*add* `modules/operations/currency-source.ts`, *edit* `operations.module.ts`).

**M2.3 Contracts, annexes and tables as drafts.** `modules/marketing/contracts/`, `annexes/` and `price-tables/`,
each with its model, repository, service, controller and routes; `shared/agreement.ts` holds the fields and the
schema a contract and an annex share, and `shared/price-access.ts` the one answer to "may this reader see these
prices", which the mappers, the papers and the authorizers all ask. The code «MC-00001» comes from the module's
counter with its floor, as a client's does. Creating a contract writes its table in the same transaction.
Deleting a draft takes the table and the draft in one transaction, then withdraws its files, so a refused
deletion leaves them; its authorizer lets a file go whose document is gone. A save that names a retired client, service, area, kind or currency is refused unless
the draft already named it. The file category is `marketing-contract-papers` (PDF, JPEG, PNG or WebP, 20 MB, kept for
ever). The export, the audit without amounts, and the realtime topics `contract` and `annex` come here.

**M2.4 The life of a document.** `shared/agreement-acts.ts` runs §7's acts once for both kinds. The two request types
register with the audit left to the module, and a document's Unit has no branch and no department, so a chain an
administrator writes for one never applies to it. Each act is one conditional write on the version the person saw
and on the state the act leaves. A rejection, a withdrawal and a reopening file the round under `approvalRounds`,
with which of the three ended it, and clear the pin.

**Activation**, by signing or registration, is one transaction. It takes `activationNo` first, from the counter
`marketing.activation`, whose floor is the highest number in both collections; writing that one row is what makes
two of them wait for each other. Then it checks the base of the table (§5.7) and the shared days: no other
contract of the client that is active or terminated covers one of the services on a day this one covers. It works
out the contract's `annexEndsOn` again for an annex (§5.6), and links the signed copy uploaded just before, which
is withdrawn if the write fails. A **termination** can also move a last day later, so it takes a number from the same
counter, unused, and asks the same question about shared days. Open annexes of a contract that ends stay as they
are; one that starts after the last day is refused when it is submitted or signed.

Also here: the settings (*add* `marketing.settings.ts`): days of warning before the notice period, 30; the last
signing day a registered document may have, empty. The notices, in the app and by email, to the approvers whose
turn it is, to whoever submitted when it is approved or rejected, and to the holders of `marketingContract.sign`
when it is approved. Management's desk (*add* `shared/agreement-desk.ts`, one desk a type), where the general manager
decides from the page they already use: a waiting contract or annex shows its code, its client, its title and who
submitted it, and no price.

**M2.5 Renewal and the end of a contract.** «تجديد» opens a renewal annex. The screen fills in the day after the
end of the term now running, one more term when the contract has one, and the contract's increase; each can be changed. The daily
task `marketing.contractsEnding` tells the holders of `marketingContract.sign` once for each end of a term, by a key
of the contract and that day.

**M2.6 Screens and the menu.** The pages of §10 for M2, the larger area on «البيانات المرجعية», and the chain's panel
the platform has (`apps/web/src/platform/approvals/ApprovalChainPanel.tsx`). One menu row, «العقود», after «العملاء»,
and the counts of the menu's specs with it.

As built: every button of a contract, an annex and a table is an act the server listed for this reader, so the
page never works out who may do what. The price table is held on the page until «حفظ المسودة»; sending it for
approval saves it first. When somebody else saved it meanwhile, what they changed is merged under what is being
typed and the page says so. «تجربة السعر» prices what is on the screen, saved or not, with the rule of M2.1 itself;
the buying rate is typed there until phase M4 keeps the rates.

**Edited along the way**, beside the files named above:

| Files | For |
|---|---|
| `marketing.module.ts`, `marketing-roles.ts`, `marketing.seed.ts`, `marketing-indexes.ts` and `marketing.module.spec.ts` in `apps/api/src/modules/marketing/` | keys, page, collections, authorizers, task, settings, the third role, indexes, counters, templates, chains |
| `index.ts`, `errors/index.ts`, `modules/marketing.ts` and `modules/executive.ts` in `packages/contracts/src/` | exports, codes, the area's new field, a third kind of waiting request |
| `platform/realtime/` in the API and in the web | the two topics |
| `errors.ts`, `App.tsx`, the menu and `i18n.ts` in `apps/web/src/`, and the settings page's list (`modules/system-admin/settings/lib/settings-catalog.ts`) | the refusals' words, routes, menu, strings, the two settings under Marketing |
| `modules/executive/lib/decision-view.ts` in the web | it reads every request that is not a purchase as a leave |

The new refusals:

| Refusal | Status | When |
|---|---|---|
| `MARKETING_INVALID_TRANSITION` | 422, naming the state | the act does not start from this state, or the annex's contract is neither active nor terminated |
| `MARKETING_DATES_INVALID` | 422, naming the field | a rule of §5.5 or §5.6 on days is broken; a signing day in the future |
| `MARKETING_PRICE_TABLE_INVALID` | 422, one detail a problem | §5.7's refusals, at submission and at registration |
| `MARKETING_PRICE_TABLE_OUTDATED` | 409 | the table was copied from one that is no longer the latest on its date |
| `MARKETING_PERIOD_TAKEN` | 409, naming the contract | another contract of the client covers one of the services on a shared day |
| `MARKETING_APPROVAL_CHAIN_MISSING` | 422, naming the step | no chain, a step nobody stands on, or a first step only the submitter stands on |
| `MARKETING_APPROVAL_REFUSED` | 422, with the reason | the reader submitted it, decided another step of this round, or stands on no step it waits for |
| `MARKETING_REGISTRATION_CLOSED` | 422 | the signing day is past the last one allowed, or none is set; or an annex's contract was not registered |

Nothing is migrated: three collections start empty, and `insideAreaId` reads as null where it is absent. The
module's older pages do not depend on M2, so taking it out is reverting the merge.

## 13. Decisions

Settled by the owner's words: every value is entered (§4), and the module is one central office (§8).
On 2026-12-24 the owner was sent D2–D5 as proposals, with D7 stated in the same message, and answered
«موافق، بس ارسملي شاشة الأسعار الأول». After the drawing they answered D6: «ايوه بسعر الشراء يوم الاستلام،
وابدأ مراجعة التصميم والتنفيذ». Asked for D1 with the recommendation of two steps, the marketing manager and
then the general manager, they answered: «ايوه نزّل المرحلة الأولى، والاعتماد خطوتين زي ما رشّحت».

| # | Question | Answer |
|---|---|---|
| D1 | Who approves a contract and an annex, in one step or two? | two steps: the marketing and contracts manager, then the general manager; put in place by M2's first deploy, and changed on the approval chains screen |
| D2 | Who outside the department sees prices? | nobody until the owner names them; naming an approver lets that person see the documents put to them (§8) |
| D3 | Is the minimum per shipment, and per local and foreign money apart? | yes to both |
| D4 | Coins on a daily shipment: may the Operations desk type the number of cartons? | yes, an optional box, in M4 |
| D5 | Who enters the exchange rate? | the department; a missing day takes the last rate before it |
| D6 | Which rate turns a dollar price into pounds? | the dollar's buying rate on the day of receipt |
| D7 | What happens to the three client lists? | they stay as they are, and each client is linked to them |

## 14. Risks

| Risk | Answer |
|---|---|
| A new branch has no area yet | it is listed as not set (§5.4); its shipments are unpriced, never guessed, unless a row for everywhere prices them |
| A coin carton's value is also in the shipment's EGP amount, and is charged twice | **open, for M4's plan:** D4 gives the count, which does not say what the coins are worth, so M4 decides how that value leaves the amount before the unit is counted |
| Old tables entered with a wrong date reprice old work | closed statements are frozen and a document dated inside a closed month is refused; an open month is put right by a `correction` annex |
| Prices leak through a contract's paper, an export or the audit | one key asked on the first two, no amount written in the third (§11), with a test for each |
| Somebody files a paper that shows prices on a client | accepted: the form says not to (§5.1), and a holder of `marketingClient.edit` can remove it |
| Registration is used to skip approval | the last signing day, the required scan, and a key in no seeded role (§7.2) |
| An annex made from an old copy undoes another | refused on submitting and activating; a later-dated table is named on the screen, and needs a person's correction (§5.7) |
| A client linked to the wrong row | a link is one press by a person, audited and undone the same way |
| Two contracts of one client price one service on one day | asked of every document that covers the day, a terminated one included, by every act that can cause it, one act at a time (M2.4) |
| The final step has nobody yet | the first submission is refused and names the step, so the role is given before it is missed (§7.1) |
| M1.0 touches four live modules | their files keep their names and signatures, and their own specs run unchanged, but for four of the web's that read a moved file's text or name and now point at its new place |

## 15. Tests

M1:

- Lists: the duplicate by folded name, two at the same moment included, and for an area with and without
  «ال»; retire and return; a retired row cannot be chosen; a service's line cannot change.
- Clients: the code under two creates at once, and after its counter is lost; a client created with its
  link; papers and links up to the limit; a paper reached through the platform's file links by someone
  without the key, and by a holder of it for one branch only; a source row on one client only, two presses
  at once included; two clients with no link.
- The seam: a source that throws, and one not registered, reported by name; a link and a save refused
  while it does not answer; a link to a row it does not have; a linked row deleted afterwards.
- Branches' areas: a bank with no client; a save against a changed area writes nothing, two first saves at
  once included; an area cleared; a branch of another bank refused; the suggestion with and without «ال».
- Access: every route refuses a signed-out caller, one without the key, and one whose key is a branch's.
- Web: every string in Arabic and English, RTL, the refusals, and a source that is unavailable.

M2, by slice:

- **M2.0** Administration's own specs unchanged. `ensureChain` writes once: not over a chain that was edited, nor
  after one was deleted, nor twice from two processes starting together.
- **M2.1** The rule, with invented figures: the edge of a unit, the minimum, both directions, below, at and above
  the first block, fixed amounts, two currencies, a currency no unit covers, a price in dollars, no rate, no
  line, an area inside another, everywhere, two services on one route, rounding with `roundUp` off, a carton
  count not recorded. A table's problems, each with a table that has it and one that does not. Terms from the
  end of a month; days covered; two contracts on a shared day, each mode of renewal and an early end included.
- **M2.2** An area inside a retired one refused; the currency list failing: 503, and the pound found by an old
  spelling.
- **M2.3** Each path refuses a caller without its key, and one whose key is a branch's. A contract read without
  the prices' key carries no amount in the body, the export, the audit, the papers or Files' own links; an
  approver sees a document that was submitted, one that was rejected, and not a draft that never was. A withheld
  text sent by someone who cannot read it. Two saves of one table at once. A deleted draft leaves no table and
  no file.
- **M2.4** Every act from every state. No chain, an empty step, only the submitter on the first. The submitter,
  and the decider of one step, refused on another, with an override too. A decision against a withdrawal. A
  copy that is out of date, against a table of the same date too. Two contracts of one client activated at
  once; a last day moved later while another is activated; a contract that starts after another's last day. An
  end given by annexes activated out of order. A signed copy withdrawn after a write that failed. Registration
  with no last day set, past it, and for an annex of a contract that was not registered.
- **M2.5** A raise with its rounding; a renewal made again from a newer table; one notice for a term's end on two
  days, and another for the next term.
- **M2.6** Every string in Arabic and English, RTL, the refusals beside what they are about, a reader without
  prices, the trial against the rule's own figures; the general manager's list with a contract in it and no
  price.

M4: one client's past month against the statement that was sent (§6).

## 16. Review

**2026-12-24, preset Full, stages A to C**, on v0.4. All five reviewers ran: scope (`egm-zoom-out`), a naive
reader (`egm-comprehension`), design (`egm-design`), structure (`egm-structural`) and wording
(`egm-style`). They returned 98 findings before merging, many of them one point seen by several, and one
Blocker (no rejected alternatives). All but the four below led to a change. The author checked against the
code every claim about it that led to one; no separate verifier was used.

Fixed, the ones that change what will be built:

- a shipment below the first block was undercharged, and a currency no unit covers was charged nothing;
- how a shipment finds its contract and service, and the field that is the day of receipt, are stated;
- "in force" had two definitions and now has one, with the end of a contract in it; a price table lost its
  own state and date;
- an annex made from an old copy could undo another; areas can sit inside areas, so a smaller place named
  later does not break older tables; the areas page goes by bank, since a route may touch a bank that is
  not a client;
- a chain could hold one step only, an approver could not see the prices, and the audit would have shown
  them to anyone who may read it;
- registration is bounded, and the states have no dead end;
- what M1 needs from other modules moves to shared code first (M1.0);
- the rejected alternatives, what is out of scope, the sizes assumed, and who owns the price are written.

Not changed:

- *Contested:* moving branches' areas out of M1 (the owner agreed to a first phase that names them, §12);
  dropping `roundUp` (the owner agreed to a list of entered values that has it), whose rounding is now
  defined; "day of receipt is ambiguous" (§2 cites the field and its label).
- *Accepted:* §12.1 names files, because the stage that follows checks a plan an engineer can build from.

**2026-12-24, stages D and E**, on v0.5. All four reviewers ran: scope again, readiness to build
(`egm-implementation-readiness`), accuracy against the code (`egm-codebase-details`) and wording. They returned
53 findings before merging, one of them a Blocker: M1.0 moved a file from under the specs that mock it, so they
could not have run unchanged. The author checked each against the code. Fixed, the ones that change what will be
built:

- the category store stays where it is, the duplicate check takes the module's refusal, the client code's
  floor moves too, and the search and the organization check that shared code already has are used;
- the seam has its types and its answers when a source fails, is unknown or has lost a row, and a client is
  created with its link in one write;
- areas inside areas wait for M2, their parent fixed when they are added and the nearest one found service by
  service, so two services of one table no longer hide each other's rows; the areas list and the suggestion
  compare names the same way;
- a copy of a price table is checked against the one in force on its own date, which catches two documents of
  one date;
- one person could have decided both approval steps, and an approver lost sight of a document once they
  decided;
- the branch-area save has its body, its refusals and its paging; every path of M1 has its key; the menu
  comes with its pages, and each slice names the specs and words it changes.

The coins' value (§14) is the one finding left open, for M4's plan. None was dropped, contested or declined.
The stage was not run again: its fixes made M1 smaller or wrote down what was left to guess.

**2026-12-24, preset Plan check**, on §12.2 at v0.8. Two reviewers ran, readiness (`egm-implementation-readiness`)
and accuracy (`egm-codebase-details`); the wording reviewer was not run. They returned 28 findings, 6 of them
seen by both, and the author checked each against the code. All are fixed but the two below. The ones that
change what is built:

- a currency's code can be edited, so a price keeps its id, and the pound is recognised as Operations' boards do;
- an annex may start after the contract's end, or no contract could be renewed; which annex decides the end is
  now a rule, and so is a term's arithmetic;
- the question of shared days is asked of every contract that covers the day, and a termination waits its turn
  with the activations;
- a step nobody stands on refuses the submission; one person does not decide two steps; an approver keeps sight
  of a document they rejected;
- the approval pieces move to a folder of their own, so Administration's specs that replace the engine still
  reach what they replace; every file that is edited is listed; the tests go by slice.

*Accepted:* the general manager may decide before the marketing manager, as on every chain (§7.1). *Declined:* a
notice when a step loses its last holder; the submitter sees where the document stands and can withdraw it.

## 17. Documents that change with the code

With M1: [Module Hierarchy](../01-business/module-hierarchy.md) (its sub-modules),
[Bounded Contexts](../01-domain/bounded-contexts.md) line 91 (the context's module id),
[Ubiquitous Language](../01-domain/ubiquitous-language.md) (area; client is there), the database design, the
permission matrix and the CHANGELOG. With M2: Ubiquitous Language (annex, accounting unit), Bounded Contexts
line 106 with [ADR-049](../03-decisions/ADR-049-marketing-prices-the-work.md) (§3.1), Executive's design (what its
desk shows), and the same three registers. Each
later phase's plan lists its own.
