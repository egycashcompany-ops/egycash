# Senior management — «الإدارة العليا» (design and delivery record)

Module `executive` — **الإدارة العليا** (Senior management): the general manager's and the
secretariat's pages. Delivered with the code it describes; each section is cited from the code as
`§n`.

## 1. What was asked

The owner, 2026-12-23:

> عايز أعمل مديول جديد للسكرتارية والمدير العام يكون عبارة عن Overview و Dashboards للشركة كلها
> بالفروع والإدارات

and, once six sample pages had been shown:

> نمشي على الـ 6 صفحات واحسب الشحنة على فرع السيارة

| # | Requirement | Where |
|---|---|---|
| R1 | One module for the general manager and the secretariat | §2, §3 |
| R2 | The whole company at once, by branch and by department | §4 |
| R3 | A shipment is counted under the branch of the car that carried it | §4.2 |
| R4 | What waits for the general manager's decision, in one list | §5 |
| R5 | The general manager's appointments, and what departments were asked to do | §6 |
| R6 | One page to print every morning | §6.3 |

**Not in it: revenue and profit.** ECMS has no accounting module, so there is no figure to show.
A purchase request holds no amount either, so the list says how many items it asks for. A purchase
order holds one, and the list shows it only to whoever may open the order (§5). A stock adjustment
holds none: it corrects quantities; nor does a material request, which asks a warehouse for what it has.

## 2. The six pages

| Page | Route | What it answers |
|---|---|---|
| نظرة عامة | `/executive` | Six figures, the branches × figures table, the three most urgent matters, shipments over 14 days |
| الفروع | `/executive/branches` | One branch: four figures, how it stands against the company's average, what needs following up in it |
| الإدارات | `/executive/departments` | One of eight departments: its four figures (Administrative Affairs has seven), the first of them by branch, what needs following up |
| بانتظار القرار | `/executive/decisions` | Requests waiting on management, and the figures past their limit |
| المواعيد والمتابعات | `/executive/follow-ups` | The day's appointments and the open follow-ups — the only page where anything is typed |
| الموجز اليومي | `/executive/brief` | All of it on one printed A4 page |

The first three pages read one period at a time: today, the last 7 days or the last 30. Everything
is recomputed when it is asked for; nothing is stored, and a page left open asks again every five
minutes.

## 3. Who sees it

| Permission | Opens |
|---|---|
| `executiveOverview.view` | نظرة عامة، الفروع، الإدارات، الموجز اليومي |
| `executiveOverview.viewMoney` | The amounts held in the vault and every gold weight |
| `executiveDecision.view` | بانتظار القرار |
| `executiveDecision.note` | Sending the decision-maker a note on a request |
| `executiveDiary.view` / `.create` / `.edit` / `.delete` | المواعيد والمتابعات |

**Organization scope only.** The figures speak for the whole company, so a grant narrower than the
organization answers 403 rather than a company of one branch (`shared/company-wide.ts`).

Three managed roles are seeded, and given to nobody:

| Role | Keys |
|---|---|
| المدير العام (`executive-general-manager`) | all of them |
| السكرتارية (`executive-secretary`) | all but `viewMoney` |
| الاطلاع على مبالغ الشركة (`executive-money-reader`) | `executiveOverview.view`, `.viewMoney` |

The owner was asked whether the secretariat sees the money and had not answered when this was
built, so it does not. Opening it takes the third role beside the second: a managed role's keys
return to the code's list at every boot, so a key added to السكرتارية by hand would not last.

No role here carries another module's approval key. A general manager who is to approve purchase
requests, purchase orders, stock adjustments, material requests and leave holds
`administrationPurchaseRequest.approve`, `administrationPurchaseOrder.approve`,
`administrationStockAdjustment.approve`, `administrationMaterialRequest.approve` and the leave approval
too, at organization scope, as on those modules' own screens.

## 4. The figures

### 4.1 Where they come from

A module may not read another's collections, so the module that owns a figure computes it.
`platform/company-figures` holds the registry; each of the eight modules registers a provider in
its `company-figures.ts`, and `modules/executive/figures` asks for what a page needs. A provider
that fails takes its own figures with it — they read «تعذرت قراءته الآن» — and never the page.

The vocabulary is `packages/contracts/src/platform/company-figures.ts`: 35 figures, each with its
department, its unit (count, share, money, weight), whether it is of the period or of this moment,
whether it splits by branch, and its limit if it has one. A new figure is one entry there and one
line in the owning module's provider.

### 4.2 How they are counted

- **Shipments** — by the car's branch (R3): the car the day board prints on the row, under the
  branch it stands in today, which is the only one a car has on file. A shipment with no car yet
  is in the company's total and in no branch, shown as «بدون فرع»; so the rows add up.
- **ATM** — opened in the period, and how many of those are closed. Where ATM files one branch's
  work under another (`atm-context.ts`), the first reads «مع …» and never zero.
- **Attendance** — came, out of who was due. Leave, holidays and days off are out of both sides,
  so it is not the daily sheet's percentage of all employees.
- **Vehicles, licences, accidents, violations** — the Fleet dashboard's own rules.
- **Vault** — each currency on its own. They are never added up: the tile carries the largest and
  names the rest.
- **Gold** — one vault, so no split by branch.

### 4.3 The limits

| Figure | يحتاج إلى متابعة | يحتاج إلى تدخل | Not judged today before |
|---|---|---|---|
| Shipments delivered | under 70% | under 60% | 16:00 |
| ATMs replenished | under 85% | under 70% | 16:00 |
| Attendance | under 85% | under 70% | 11:00 |
| Vehicles available | under 85% | under 70% | — |
| Vehicle licences due | from 3 | — | — |
| Open security incidents | from 3 | — | — |
| Open IT tickets | from 6 | — | — |

These are starting values, chosen here and not by the owner. The hours are Cairo's: at nine in the
morning no branch has delivered 70% of its shipments, and saying so would colour the whole table.
A limit is one branch's: a count added up over the company is shown and not judged.

«لا يوجد ما تجاوز الحد المسموح» is said only when every figure with a limit was read and has
reached its hour (`lib/judged.ts`); until then the pages and the paper say it of the figures judged
so far.

The comparison with yesterday is written as a figure and never as an arrow, for the same reason.

## 5. Decisions

The list does not decide anything itself. A module that owns a request type registers a desk
(`platform/approvals/decision-desk.ts`) that says what waits, who it waits on, and how it is
decided; purchase requests, purchase orders, stock adjustments, material requests, leave, and
Marketing's contracts and annexes have one. A waiting contract or annex shows its code, its client, its title and who submitted
it, and never a price.
Approving here runs the owning module's own `decide`, with its rules, its audit and its notices, for
whoever that module lets decide.

- **What is listed**: requests whose current step is the organization's, and any the reader may
  decide. A leave still with its line manager is not management's yet.
- **What an order costs** is said to whoever may open the order: its row names the buyer and the number
  of lines to every reader, and its supplier and total only where the reader's own key reaches it.
- **What a stock adjustment says**: who wrote it, how many lines it has and the warehouse whose
  balances it would change, to every reader alike, for it holds no amount. Its last approval moves the
  stock at once; a line that would take out more than is there refuses the approval, in words.
- **What a material request says**: who asked, for which department, how many lines it has and the
  warehouse it asks, to every reader alike, for it holds no amount. Its approval moves no stock: the
  warehouse gives it out after.
- **The secretariat** cannot decide. It writes a note, which reaches whoever the request waits on
  as a notification and stays beside the request. A purchase request's, an order's, a stock
  adjustment's or a material request's opens the record itself, since its approvers need not hold this page's key.
- **Alerts** are the figures of §4.3 past their limit. They are not stored and not dismissed: one
  goes when its figure does. Adding a follow-up from an alert marks it «قيد المتابعة».

## 6. Appointments, follow-ups and the brief

### 6.1 Appointments — `executive_appointments`

A Cairo day, a time, what it is, details, and whether it is over. One diary: the general manager's.

### 6.2 Follow-ups — `executive_follow_ups`

What was asked, of which department (from the organization-wide catalogue, ADR-031), who answers
for it, by when, and where it stands. Late is computed from the day, never stored.

### 6.3 The brief

One HTML document (`lib/brief-document.ts`) for both the preview and the printer, Arabic, with no
script. It prints what the reader may see: a hidden figure is not on the paper at all, and one that
could not be read is there saying so. It stays one page by printing the first 6 alerts, 5 requests
and 6 appointments and how many more there are, and by cutting a long appointment, an order's long
supplier name and the long warehouse name of an adjustment or of a material request; it was measured full, with 8 branches.

## 7. HTTP surface

All under `/api/v1/executive`.

| Method and path | Permission |
|---|---|
| `GET /figures?period&department` | `executiveOverview.view` |
| `GET /figures/shipment-trend` | `executiveOverview.view` |
| `GET /decisions` | `executiveDecision.view` |
| `POST /decisions/:requestType/:id/decide` | `executiveDecision.view` and the owning module's own approval |
| `POST /decisions/:requestType/:id/notes` | `executiveDecision.note` |
| `GET·POST /appointments`, `PATCH·DELETE /appointments/:id` | `executiveDiary.*` |
| `GET·POST /follow-ups`, `PATCH·DELETE /follow-ups/:id`, `GET /follow-ups/departments` | `executiveDiary.*` |
| `GET /diary-summary` | `executiveDiary.view` |

`/figures` answers every branch in one reply, so changing the branch on a page asks nothing.

## 8. Tests

- `packages/contracts`: `company-figures.spec.ts` (vocabulary, limits, hours), `executive.spec.ts`
  (alerts and their order).
- `apps/api`: `platform/company-figures/company-figures.spec.ts`, `figures/figures.service.spec.ts`
  (a failed provider, hidden money), and `tests/integration/executive.spec.ts` on a real database —
  a shipment under its car's branch, organization scope only, the secretariat without money,
  deciding, notes, the diary.
- `apps/web`: `executive-i18n.spec.ts`, and the specs beside `figure-view`, `decision-view`,
  `brief-document`, `judged` and the chart.
