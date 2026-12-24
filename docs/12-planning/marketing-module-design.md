# Marketing and Contracts — «إدارة التسويق والتعاقدات» (design)

**Status:** PROPOSED v0.4 (2026-12-24). The owner agreed to D2–D6 (§13) and to the drawing of the
price table, and asked for the review and the build to start. The design review
([Development Workflow](../09-guides/development-workflow.md)) is recorded in §16.
**Module id:** `marketing` (§3). No code uses it yet.
**Evidence** is cited as `path:line` against `main` at `8ba34982`. «» marks Arabic quoted from the
owner or from the product. Every figure in an example is invented: no price, party or term of a real
contract is written in this repository (§4.3).

## ملخص تنفيذي

- موديول واحد فيه **سجل العملاء** (بنوك وشركات وصناديق)، و**العقود وملاحقها**، و**جداول الأسعار**.
- كل القيم بتدخل من الشاشات: الخدمات، المناطق، حجم الوحدة المحاسبية، السعر، الحد الأدنى، نسبة
  الزيادة، مدة العقد، سعر الصرف، ومين بيعتمد.
- كل عقد له جدول أسعار مستقل، وكل تغيير في السعر نسخة جديدة بتاريخ سريان. القديم مايتغيرش.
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
| R1 | Contracts with banks, companies and funds | §5.1, §5.4 |
| R2 | For cash transport, ATMs, gold and metals, and valuable documents | §5.3, §12 |
| R3 | Drafting the contracts and their clauses | §5.7 |
| R4 | The terms later price the shipments: zones, the accounting unit, the cost | §5.6, §6 |
| R5 | Its manager sits in Mohandessin only | §8 |
| R6 | The data is dynamic; its values are entered, not coded | §4 |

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

## 2. What already exists

| Fact | Where |
|---|---|
| One shared Client Registry, owned by Client Agreements; no other module creates clients | BD-003, `docs/01-domain/business-decisions.md:60` |
| Money is bound to a currency; currencies are configuration; amounts in two currencies never mix silently | BD-004, `docs/01-domain/business-decisions.md:79` |
| Operations emits billable facts and never computes money owed | `docs/01-domain/bounded-contexts.md:106` |
| Clients are kept today in three lists: Operations' banks, ATM's banks, Gold's companies and funds | `apps/api/src/modules/operations/banks/bank.model.ts:1`, `apps/api/src/modules/atm/catalogs/bank.model.ts:37`, `apps/api/src/modules/gold/companies/company.model.ts:2` |
| A delivered shipment records the bank billed for moving it | `apps/api/src/modules/operations/shipments/shipment.model.ts:60` |
| A shipment holds its amounts per currency, in whole minor units | `apps/api/src/modules/operations/shipments/shipment.model.ts:80` |
| A bank's branch holds an accounts area, as free text | `apps/api/src/modules/operations/bank-branches/bank-branch.model.ts:24` |
| Cartons are counted only when the vault receives a secured shipment, not on a daily one | `apps/api/src/modules/operations/vault/vault-custody.model.ts:47` |
| There is no exchange rate anywhere | `apps/api/src/modules/hr/payroll/report-builder/report-dimensions.ts:25` |
| Approval chains are data, edited on an existing screen, and pinned to a document at submission | [ADR-041](../03-decisions/ADR-041-money-approvals-on-the-platform-engine.md) |
| A module reads another only through a platform seam | [ADR-040](../03-decisions/ADR-040-supplier-registry-module-owned-with-a-seam.md), `apps/api/src/platform/company-figures/index.ts:1` |
| Employment contracts have templates, a safe HTML filter and PDF output | `apps/api/src/modules/hr/contracts/shared/template-html.ts:2`, `apps/api/src/platform/pdf/index.ts` |

Nothing in the product records valuable documents.

### 2.1 The old accounts screens

The owner sent the source of the old accounts program on 2026-12-24: five screens for one bank at a
time (receipts, contract terms, currency rates, a branch's area, cost). It holds no data. What it
settles for this design:

| The old program | Here |
|---|---|
| Unit sizes per bank; a price and a minimum per pair of areas, local and foreign apart | the same, with groups of areas in one row and both directions (§5.6); it needed a row for each pair and each direction |
| The foreign price is in dollars, and is turned into pounds at the dollar's **buying** rate on the **day of receipt** | the same (§5.8, D6) |
| Other currencies become dollars through their own buying rates, are summed, then counted in units | the same (§5.8) |
| Rates are typed once a day, buying and selling, for all currencies on one page | the same page, its currencies read from Operations' list |
| An accounts clerk sets each branch's area, one bank on one page | the same page (§5.3) in place of matching text |
| Only a receipt confirmed twice is priced; a route with no price is marked red | the confirmed delivery (§2), and the unpriced list |

What is not carried over, each checked in its code:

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
- **Client** («العميل») is the word, never "customer" (`docs/01-domain/ubiquitous-language.md`).

## 4. Dynamic: what is entered, and what is code

### 4.1 Entered on the screens

| Value | Kept on |
|---|---|
| Services offered, and their names | the services list (§5.3) |
| Places, and the area each bank branch is in | the areas list and «تعيين المناطق» (§5.3) |
| The accounting unit: its size, its currency, whether part of a unit counts whole | the price table's units (§5.6) |
| Which places one price covers, and whether both directions | the price line |
| The price, its currency, the minimum units | the price line |
| A first block then each next unit; a fixed amount per shipment | the price row |
| Term, start, end, renewal, notice days, yearly increase, VAT | the contract (§5.4) |
| Kinds of papers: confidentiality, service level, power of attorney … | the paper kinds list |
| Clauses and contract templates | the clause library (§5.7) |
| Exchange rates by day, buying and selling | the rates page (§5.8) |
| Who approves, in what order | the platform's approval chains screen |
| Days before a contract's end to warn | the module's settings |

No list is seeded with prices, sizes or minimums. An empty price table says it is empty; it never
falls back to a default figure.

### 4.2 Code, and why

Four things stay in code. Adding to one of them is a small change by a developer, not a value:

1. **What can be counted** (the *measure*): an amount of money, cartons, boxes, bags, or the shipment
   itself. A measure exists only when some screen records it, so a new one needs that record first.
   ATM and gold measures join with their phase (§12).
2. **The three ways a price is charged**: each unit; a first block then each next unit; a fixed amount
   once per shipment.
3. **The line of business of a service** (`cashTransport`, `atm`, `gold`, `valuables`): it tells the
   calculator which module's facts to read.
4. **The states of a contract** (§7).

### 4.3 The owner's values

They enter through the screens or an upload screen, into the database. They are never in a seed, a
spec, a fixture or a document.

## 5. Data

Standard base fields and `version` on every row. Money is whole minor units with a currency code
(`packages/contracts/src/modules/hr-payroll-money.ts:62`). Dates are Cairo days.

### 5.1 Clients — `marketing_clients`

`code` («CL-00001», from the module's counter), `name {ar, en}`, `nameKey` (`foldName`, unique among
live rows), `kind` (`bank` | `company` | `fund` | `government` | `other`), `address`, `taxNumber`,
`commercialRegistry`, `contacts[] {name, role, phone, email}`, `papers[]`, `notes`, `isActive`. Never
deleted: retired by an edit, as a supplier is.

`links[] {source, sourceId}` ties a client to its rows in the three existing lists. `source` is one of
`operationsBank`, `atmBank`, `goldCompany`. A source row belongs to at most one client: a unique
multikey index on the pair, partial on `links.sourceId` being an id, since a client with no link would
otherwise be indexed as an empty pair and only one such client could exist.

`papers[] {paperId, kindId, fileId, label, fileName, mime, size, addedByUserId, addedAt}`, at most 20, is
the supplier's papers list with a kind from the paper kinds.

### 5.2 Reading the other lists

`platform/clients` is a new seam ([ADR-048](../03-decisions/ADR-048-client-registry-in-marketing-with-a-seam.md)).
Operations, ATM and Gold each register a **client source**, read only:

| It answers | For |
|---|---|
| all its rows: id, name, active | the rows waiting to be linked |
| the names of a set of ids | a client's page |
| one row's branches: id, name, code, area text, active | «تعيين المناطق»; Operations only |

A source that fails or is not loaded is reported by name as unavailable, never as an empty list. No
module imports another. No row of the three lists is copied, moved or edited.

«ربط العملاء» lists the rows no client holds. A row whose folded name equals a client's offers that
client; any other offers a new client with the row's name filled in and the link made with it. Nothing
is linked without a press.

### 5.3 Lists

- **Services** — `marketing_services`: `name {ar, en}`, `nameKey`, `line` (§4.2), `isActive`, `sortOrder`.
- **Areas** «مناطق التسعير» — `marketing_areas`: `name {ar, en}`, `nameKey`, `isActive`, `sortOrder`. An
  area is the smallest place any contract names; a contract groups areas as it likes.
- **Paper kinds** — `marketing_paper_kinds`: the same fields as an area.
- **A branch's area** — `marketing_branch_areas`: `source`, `branchId` (unique together), `areaId`. A
  person sets it on «تعيين المناطق»: one client's branches in one table, saved together, with a filter
  for those not set and one press to set many. The page suggests an area when the branch's own text
  names one, and sets nothing by itself. The text alone is not enough: Operations' import writes one
  area into both of a branch's area fields
  (`apps/api/src/modules/operations/bank-branches/import/plan-branch-import.ts:22`), and that area
  serves its vans, not the contracts.

`nameKey` is the folded Arabic name, unique among live rows of its list. Nothing is deleted:
`isActive: false` retires a row, which keeps its name and stays on what already names it, and cannot be
chosen anew.

A save on «تعيين المناطق» carries, for each branch, the area the person saw and the one they chose, at
most 200 branches. If any branch now has another area, nothing is saved and the page says so and reads
again.

### 5.4 Contracts — `marketing_contracts`

| Field | |
|---|---|
| `code` | «MC-00001» |
| `clientId`, `serviceIds[]`, `title`, `clientReference` | one or more services on a contract |
| `signedOn`, `startsOn`, `termMonths`, `endsOn` | the end is worked out from the term and may be typed over |
| `renewal` | `mode` (`automatic` \| `byAgreement` \| `none`), `noticeDays`, `increaseBasisPoints` or null, `note` |
| `vatBasisPoints` | or null: not stated |
| `paymentTerms`, `penalties`, `notes` | text |
| `ourSignatory`, `clientSignatories[] {name, role}` | |
| `papers[] {kindId, fileId, …}` | the signed scan and related agreements |
| `status`, `trail`, `approvalPin` | §7 |
| `registered` | true for a contract signed before the system (§7.2) |

### 5.5 Annexes — `marketing_annexes`

`contractId`, `no` (1, 2, 3 … per contract), `kind` (`amendment` | `renewal` | `correction`),
`subject`, `signedOn`, `effectiveFrom`, `newEndsOn` or null, `papers[]`, and the same status fields.
**A price changes only through a contract or an annex**, so every price has a document behind it.

### 5.6 Price tables — `marketing_price_versions`

One per contract, and one per annex that changes prices. Each is **complete**, not a difference: a new
one opens as a copy of the one in force, and the screen marks what changed.

- `contractId`, `annexId` or null, `effectiveFrom`, `state` (`draft` | `approved`), `approvedAt`.
- `units[]`: `name`, `measure`, `size`, `roundUp`; for an amount, `currency` and `covers` (named
  currencies, or every other currency, converted to the unit's own).
- `rows[]`: what the screen shows as one row. `name`, `serviceId`, `route` (null for everywhere, or
  `fromAreaIds[]`, `toAreaIds[]`, `bothWays`), `fixedAmount` per shipment or null, and `lines[]`, at
  most one per unit: `unitId`, `charge` (`each` | `firstThenEach`), `price`, `minimumUnits`, and for
  `firstThenEach` the first block's units and price. Every price carries its own currency. A unit
  with no line in a row has no price on that route.

An approved table is never edited. The one in force on a day is the approved one with the latest
`effectiveFrom` on or before it; among equals, the last approved. That is how a correction wins.

Refused when saved for approval, each naming the line:

- two lines that could both price the same unit on the same route;
- a line whose unit, service or area is gone or not in the contract;
- a unit no line prices; two units of one service covering the same currency.

### 5.7 Clauses and templates (phase M3)

`marketing_clauses` (title, text, service or all, `isStandard`) and `marketing_templates` (ordered
clauses with fields such as the client's name and the price table). A contract keeps its **own copy**
of its clauses, so a later edit of the library changes no contract; a clause that differs from the
standard is marked for whoever approves. The editor and the HTML filter now sit in HR. M3 moves both
to shared code and leaves HR's behaviour as it is; it does not make a second copy.

### 5.8 Exchange rates (phase M4)

`marketing_exchange_rates`: `day`, `currency`, `buying` and `selling`, in EGP. One page holds a day's
currencies, read from Operations' list. The buying rate of the day of receipt does two things: it
turns a currency into the unit's own, through EGP, to count the units, and it turns a dollar amount
into pounds. A day without a rate takes the latest one before it, and the statement names the day
used. A currency with no rate at all leaves the shipment unpriced, with the reason; never zero.

## 6. The price rule

One pure function in `packages/contracts`, used by the server and by the «جرّب السعر» box on the price
table, so what the manager tries is what is later charged.

For a shipment, on the day it was received, for each unit of the table in force:

1. `quantity` = what the shipment has of the unit's measure. Zero: the unit is skipped.
2. `units` = quantity ÷ size, rounded up when `roundUp`.
3. the one line for this service, unit and route. None: the shipment is **unpriced**, with the reason.
4. `billed` = the larger of `units` and `minimumUnits`.
5. `amount` = `billed` × price; or the first block's price, plus (`billed` − first block) × price.

Then the `fixedAmount` of each row that covers the route is added once. An amount in
dollars is shown as dollars, as the rate, and as pounds; only pounds are added up. All of it is
integer arithmetic.

*Invented example.* A unit is 100,000 EGP, 10.00 EGP a unit, minimum 20. A shipment of 2,550,000 is
25.5 units, billed 26: **260.00**. A shipment of 300,000 is 3 units, billed 20: **200.00**.

The minimum applies per shipment and per unit, so a shipment with local and foreign money meets each
one's minimum on its own (§13, D3).

The rule was run in a scratch script against every price line of the contracts the owner sent that
state prices, the block-priced service included: each line could be written, and no two lines
claimed the same route. The script and its values are not in the repository.

## 7. Life of a contract

### 7.1 States

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> underApproval: submit
    underApproval --> draft: returned
    underApproval --> approved: chain complete
    approved --> active: signing recorded
    active --> terminated: ended early
    active --> ended: closed at its end
```

An annex has the same states up to `active`. Its price table takes effect on `effectiveFrom`, once
the annex is active.

- Approval runs on the platform engine under two request types, `marketing.contract` and
  `marketing.annex`. With no chain set, or nobody on it, submission is refused with a message that says
  so. Whoever submitted a document does not decide it.
- **Ending soon** and **past its end** are worked out from `endsOn`, not stored. A daily task tells the
  manager `noticeDays` before the end.
- **Renewing** opens a `renewal` annex with the new end and a copy of the prices raised by the yearly
  increase. The manager changes any figure or removes the increase. Nothing rises by itself.
- Past its end, a contract that renews automatically keeps its last prices and is marked for review.
  Any other stops pricing, and its shipments are listed as unpriced.

### 7.2 Contracts signed before the system

«تسجيل عقد ساري» enters a signed contract, its annexes and their price tables with their own dates,
straight to `active`, without the chain. It has its own key, is audited, and the contract is marked
«مسجَّل». This is how the contracts already in force are entered.

## 8. Access

The department works from one office, for the whole company. Records carry no branch, and every key
counts at organization scope only (`orgWideScreens`,
`apps/api/src/platform/kernel/module-registry.ts:84`).

| Key | Opens |
|---|---|
| `marketingClient.view` / `.create` / `.edit` | clients, their papers, links and branches' areas |
| `marketingContract.view` / `.create` / `.edit` / `.delete` (drafts) / `.approve` / `.export` | contracts and annexes |
| `marketingContract.register` | §7.2 |
| `marketingPrice.view` / `.edit` | price tables |
| `marketingCatalog.view` / `.manage` | services, areas, paper kinds |

**Prices have their own key.** Without `marketingPrice.view` the server sends a contract with no
amounts and no price papers; hiding them on the screen would not be enough. Later phases add their own
keys with the operations they guard.

Seeded roles: «مدير التسويق والتعاقدات» (all), «أخصائي التسويق والتعاقدات» (no `approve`, no
`register`), «مطّلع على العقود» (view, without prices).

## 9. API of M1 and M2

All under `/api/v1/marketing`, paginated, Zod at every edge, writes held to `version`.

| Path | Methods |
|---|---|
| `/clients`, `/clients/:id` | GET, POST, PATCH |
| `/clients/:id/papers`, `/clients/:id/papers/:paperId` | POST; GET the bytes, DELETE |
| `/clients/:id/links`, `/clients/:id/links/:source/:sourceId` | POST; DELETE |
| `/client-sources/unlinked` | GET: rows no client holds, with a suggestion, and the sources that did not answer |
| `/services`, `/areas`, `/paper-kinds` | GET, POST, PATCH |
| `/clients/:id/branch-areas` | GET: the client's branches, with a suggestion; PUT: many at once |
| `/contracts`, `/contracts/:id`, `/contracts/:id/papers` | GET, POST, PATCH, DELETE (a draft) |
| `/contracts/:id/submission`, `/approval-decisions`, `/signing`, `/termination` | POST |
| `/contracts/registration` | POST |
| `/contracts/:id/annexes`, `/annexes/:id` and the same acts | GET, POST, PATCH |
| `/contracts/:id/prices`, `/price-versions/:id` | GET, PUT (a draft) |
| `/contracts/:id/price-trial` | POST: the rule of §6 on typed figures; stores nothing |

## 10. Pages

| Page | Route | Follows |
|---|---|---|
| «العملاء» and a client | `/marketing/clients`, `/:id` | Administrative Affairs' suppliers |
| «العقود» and a contract: data, prices, annexes, papers, history | `/marketing/contracts`, `/:id` | its purchase requests |
| The price table's editor, with «جرّب السعر» | `/marketing/contracts/:id/prices/:versionId` | its request editor |
| «تعيين المناطق» | `/marketing/branch-areas` | the old accounts page (§2.1) |
| «البيانات المرجعية» | `/marketing/setup` | its catalogs |
| M4: «أسعار العملات» | `/marketing/rates` | the old accounts page |
| M4: «تكلفة الشحنات» | `/marketing/costs` | the old accounts page's columns: day of receipt, receipt number, the two branches and codes, areas, currency, value, total in dollars, units, unit price, rate, cost; with a real period, a total, and an Excel file that holds the costs |

The price table reads as the paper does: a row per group of places, a column per unit, each cell a
price and its minimum. Places with no price are named under the table. The pages go through the
project's UI steps when they are built.

## 11. Audit, realtime, files

Every write is audited on its own record; a price change lists each figure before and after, and the
audit reader shows amounts only to a holder of `marketingPrice.view`. Topics are registered for
realtime with ids only. Papers are filed under `marketing/client`, `marketing/contract` and
`marketing/annex` behind file authorizers (ADR-023), and a contract's papers ask for
`marketingPrice.view` too, since the signed scan shows the prices.

## 12. Phases

| Phase | Delivers | Needs |
|---|---|---|
| **M1** Clients and lists | §5.1–§5.3, the seam, their pages | the owner's yes |
| **M2** Contracts and prices | §5.4–§5.6, §6 with the trial box, §7, approvals, end-of-contract notices | M1; the names on the approval chain |
| **M3** Drafting | §5.7, a printed contract | a full contract text |
| **M4** Cost of cash transport | shipment facts through a seam, coin cartons on a daily shipment, rates, the unpriced list, a monthly statement per client | M2; D4 |
| **M5** ATM, gold, valuable documents | their measures and facts | their contracts |
| **M6** Marketing | prospects, visits, offers that become contracts | its own design |

M4 stores nothing until a statement is closed: a cost is worked out when read, so a delivery whose
confirmation is taken back leaves by itself. Closing freezes the facts, the price table and the rates
used. Operations supplies facts and computes no money (§2). Accounting does not exist yet; when it
does, it takes the closed statements.

### 12.1 Delivery plan of M1

Four slices, each with its tests and documents. Files are
new unless marked *edit*.

**M1.1 The module and its lists.**
`packages/contracts/src/modules/marketing.ts` (schemas, DTOs, `MARKETING_*` constants; exported from
`packages/contracts/src/index.ts`, *edit*). `apps/api/src/modules/marketing/`: `marketing.module.ts`,
`marketing-roles.ts`, `marketing.seed.ts`, `marketing-indexes.ts`, `marketing.mappers.ts`, `lists/`
(one service, repository and router for the three lists, each with its own model and entity ref),
`shared/`. *Edits:* `apps/api/src/modules/index.ts`, `apps/api/src/seed-navigation.ts`,
`apps/api/src/platform/realtime/realtime-registry.ts`, `scripts/check-page-registry.mjs`,
`packages/contracts/src/errors/index.ts` for `MARKETING_DUPLICATE`, `MARKETING_LIMIT_REACHED`,
`MARKETING_LINK_TAKEN` and `MARKETING_RETIRED_REFERENCE`.

**M1.2 Clients, papers and links.** `apps/api/src/platform/clients/index.ts` (the seam). `client-source.ts`
in `operations/`, `atm/` and `gold/`, each registered from its module file (*edit*), as
`company-figures.ts` is. `marketing/clients/`: model, repository, service, papers, links, audit, routes,
after `apps/api/src/modules/administration/procurement/suppliers/`. The code «CL-00001» is taken inside
the create's transaction from `marketing_counters`, built with `apps/api/src/shared/base/counter.ts`.

**M1.3 Branches' areas.** `marketing/branch-areas/`: model, repository, service, routes. The list merges
one client's branches, read through the seam, with their saved areas, then filters and pages: the
branches of one bank are read whole, and no query crosses modules. A save is one transaction.

**M1.4 Screens.** `apps/web/src/modules/marketing/`: «العملاء» and a client, «ربط العملاء» as its tab,
«تعيين المناطق», «البيانات المرجعية», after the suppliers and catalogs pages of
`apps/web/src/modules/administration/pages/`. *Edits:* `apps/web/src/platform/app/App.tsx`,
`apps/web/src/platform/localization/i18n.ts`,
`apps/web/src/platform/realtime/invalidation-registry.ts`,
`apps/web/src/shared/lib/remembered-filters-coverage.spec.ts`.

M1 declares only the keys it uses: `marketingClient.*` and `marketingCatalog.*`. The rest arrive with
the phase whose screen asks for them, and a managed role gains them at that deploy.

Every read and write refuses a holder below organization scope. A client's writes are audited on the
client, a branch's area included, so its history holds them all; each list row is audited on itself.

Nothing is migrated: the collections start empty, and turning the module off is removing its line from
`apps/api/src/modules/index.ts`; the three lists do not depend on it.

Later phases get a plan of their own before they are built.

## 13. Decisions

Settled by the owner's words: every value is entered (§4), and the module is one central office (§8).
On 2026-12-24 the owner answered «موافق» to D2–D5 as proposed, then answered D6 and wrote «وابدأ
مراجعة التصميم والتنفيذ» after seeing the price table drawn. D1 is still open.

| # | Question | Answer |
|---|---|---|
| D1 | Who approves a contract and an annex? | set on the approval chains screen; needed before M2 is used, not before it is built |
| D2 | Who outside the department sees prices? | nobody until the owner names them |
| D3 | Is the minimum per shipment, and per local and foreign money apart? | yes to both |
| D4 | Coins on a daily shipment: may the Operations desk type the number of cartons? | yes, an optional box, in M4 |
| D5 | Who enters the exchange rate? | the department; a missing day takes the last rate before it |
| D6 | Which rate turns a dollar price into pounds? | the dollar's buying rate on the day of receipt: «ايوه بسعر الشراء يوم الاستلام» |

## 14. Risks

| Risk | Answer |
|---|---|
| A new branch has no area yet | it is listed as not set (§5.3), and its shipments as unpriced, never guessed |
| A coin carton's value is also in the shipment's EGP amount, and is charged twice | settled with D4: M4 separates coins from the amount before the unit is counted |
| Old tables entered with a wrong date reprice old work | closed statements are frozen; a table dated inside a closed month is refused |
| Prices leak through a paper, an export, the audit or search | one key asked on each of the four, with a test for each |
| A client linked to the wrong row | a link is one press by a person, audited and undone the same way |

## 15. Tests

- The price rule: rounding at the edge of a unit, the minimum, both directions, first block, fixed
  fees, two currencies, a price in dollars, a currency with no rate, no line, overlap refused.
  Invented figures only.
- Integration: the states and their refusals; no chain refuses; the submitter cannot decide; an
  approved table cannot change; the table in force by day, corrections included; registration.
- Access: a contract read without `marketingPrice.view` carries no amount in the body, the export,
  the audit or the papers.
- The seam: a source row on one client only; Marketing absent answers null.
- Web: every string in Arabic and English, RTL, and the refusals.

## 16. Review

Not run yet. The Full preset of the [`design-review`](../../.claude/skills/design-review/SKILL.md)
skill runs before M1's code; its record goes here.

## 17. Documents that change with the code

[Module Hierarchy](../01-business/module-hierarchy.md) (with this design),
[Bounded Contexts](../01-domain/bounded-contexts.md) (the context's module id), the database design,
the permission matrix, the event catalog, and the CHANGELOG.
