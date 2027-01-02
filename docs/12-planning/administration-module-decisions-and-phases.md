# Administrative Affairs (الشئون الإدارية) — Warehouses & Procurement — Part 4 of 4

**Status:** DRAFT v0.1 (2026-11-17) — part of the design whose status, executive summary and contents are in [administration-module-design.md](administration-module-design.md). Section numbers run across the four files; decisions are `OD-xx` in [§16](administration-module-decisions-and-phases.md#16-open-business-decisions).

> Part 1: [administration-module-design.md](administration-module-design.md) (§0–§3) · Part 2: [administration-module-design-flows.md](administration-module-design-flows.md) (§4–§7) · Part 3: [administration-module-design-integration.md](administration-module-design-integration.md) (§8–§14) · Part 4: [administration-module-decisions-and-phases.md](administration-module-decisions-and-phases.md) (§15–§22)

---

## 15. Dependencies, migration and data

What the module takes from the platform as it is (§15.1), what it asks the platform to change (§15.2), what happens to
data (§15.3), what other modules feel (§15.4) and which decisions and prerequisites gate which phase (§15.5). Risks are
in §17; the decisions themselves in §16, the single source for them.

### 15.1 Platform services used as they are

| Capability | Where it lives | Used for | From |
|---|---|---|---|
| Manifest, boot, seed | `apps/api/src/platform/kernel/module-registry.ts:43-78`, `bootstrap.ts:35-148` | one manifest grown phase by phase. The seed runs on every boot of the api, the worker and each CLI that boots the platform: all of them except `db:sync-indexes` and `report:org-duplication`, which deliberately do not (`apps/api/src/sync-indexes.cli.ts:10-13`; `apps/api/src/org-duplication-report.cli.ts:16`) | P1 |
| Transactions | `platform/kernel/unit-of-work.ts:5-17` | a document and its number commit together: the counter row is ensured outside the transaction with a `$max` floor and moved by `$inc` inside it (the Fleet/ATM idiom, through PC-13's shared counter factory, §15.2.2; in P1 only if OD-05 picks generated codes, recommended default: A, generated item and supplier codes; otherwise from P2). From P5 the movements and their guarded `$inc` on balance rows join the same transaction; the balance rows themselves are ensured, with zero quantities, outside it (`ensureStockRows`) and never upserted inside it (§2.4.4) | P1 |
| Keys, pages, scopes | `packages/contracts/src/permissions/def.ts:100-143`; `platform/rbac/rbac.middleware.ts`; `shared/types/index.ts` (`scopeSelector`, `keyReachesBranch`, `keyCoversUnit`, `currentBranchId`); `shared/base/base.repository.ts`, `org-scope-match.ts` | `administration<Entity>` keys, each declared with its operation; the 18 page ids of §6.3, each arriving with its first key; declared scope fields; fail-closed branch records through the shared branch-scope rule (PC-12) | P1 |
| Organization | `platform/organization/index.ts` (unit repositories, `costCenterRepository` :62, `effectiveManagerId`) | warehouse branch, requester placement; cost-center names only under OD-41 B or C (recommended default: A, none) | P1 |
| Employees | `platform/directory/index.ts` (`searchDirectoryEmployees`, `getDirectoryEmployees`, `getSelfDirectoryEmployee`) | module-gated people search in `people/` (IT `/it/people` precedent); in P1 only while warehouses carry a keeper from P1a (OD-10's timing sub-question; recommended, as the owner's brief lists the keeper in warehouse master data) | P1 |
| Approvals | `platform/approvals/index.ts`; web `platform/approvals/ApprovalChainPanel.tsx` | request types registered at module load; the host stores its trail (`approvalSteps: ApprovalEntry[]`, leave's `DecidedEntry` plus the rung's label and the decider's name) and the other approval host fields of §2.1 | P2 |
| Audit | `platform/audit/index.ts`, `shared/utils/diff.ts` | after commit, one row per document act, plus one row on any other document whose lifecycle status the act changes (a GRN that closes its PO); verbs per §10.2, never `accept`/`reject` (ATM's labels) or `deliver`/`checkOut`; the approval-decision verb is OD-82; a print of record writes the module's own `administrationPrint` (§11.6.6) | P1 |
| Realtime | `platform/realtime/realtime-publisher.ts:40-74`, `realtime-registry.ts`; web `platform/realtime/invalidation-registry.ts` | one topic per audited entity type (§9.2's list, by phase in §18.2). Every audited act on a branch-scoped entity, whatever its verb, also sends an `update` signal carrying `branchId`, because `record()` passes none (`platform/audit/audit.service.ts:181-185`); transfers signal both branches; every posting also signals the signal-only topic `administration.stock` (gated by `administrationStock.view`) once per touched branch | P1 |
| Events, outbox | `platform/kernel/event-bus.ts:61-97`, `outbox.model.ts` | cataloged events; a fact a consumer must not lose is emitted, once that consumer exists (§12.11), with `{ reliable: true, session }` inside the transaction and nudged with `nudgeOutboxRelay()` after commit (`platform/users/user.service.ts:182-186`; §8.5) | P2 |
| Notifications | `platform/notifications/index.ts` | templates ensured in `administration.seed.ts`; `notify()` after commit; recipients and categories per OD-61 | P2 |
| Scheduler | manifest `scheduledTasks` (`platform/scheduler/scheduler.service.ts:15-30`) | `administration.*` reminders and sweeps (OD-61); cron runs in UTC while business days are Cairo dates (RK-13) | P2+ |
| Settings | `platform/settings/settings.registry.ts:7-23`; `settings.service.ts:180-200` | the paper signatories, one organization-scope string per paper role (§11.6.5), then the procurement-policy settings (value bands, tolerances: OD-18, OD-32), declared at module import, organization scope only. The settings service authorizes every write by the platform key `setting.edit` and its scope, so declaring a setting does not let a module key govern it. `/procurement-policy` therefore checks `administrationProcurementPolicy.manage` at organization scope (the module's `assertAdministrationOrgAuthority` over PC-12's shared check), then makes its one write with `setting.edit` added at organization scope, a module copy of ATM's `asSettingsEditor` (`apps/api/src/modules/atm/shared/settings-authority.ts:29-32`). The reverse path stays open: any `setting.edit` holder at organization scope can change these settings through the generic settings `PATCH` without the module key (RK-32; a sub-question of OD-18) | P3, or P2 if OD-59 prints PRs (§11.6.5); the policy P4 (P3 under OD-23 A) |
| Files | `platform/files` (`fileCategoryService.ensure`, `file-authorizers.ts:32-56`) | the eight `administration-*` categories of §11.2, each ensured with its first endpoint, and §11.4's link fields (`signedCopy`, `attachments[]`, …). Supplier papers come first if OD-11 files them (recommended default: A, it does), then request attachments (P2) and quotations (P3) | P1b (else P2) |
| Papers, exports | web `shared/lib/print-window.ts`, `shared/lib/xlsx-writer.ts`; api `shared/utils/stream-rows.ts`, `draining-writer.ts` | papers through one door (§11.6). The first paper is P2's purchase-request copy if OD-59 has PRs printed, otherwise P3's RFQ paper; `.print` keys exist only on the PO, the GRN and the stock issue. No exports in Phase 1 (OD-60.1, recommended default: (i), none; (ii) is a client Excel of master data on the owner's request). Server CSV under `<resource>.export` only where OD-60 picks server exports (recommended default: A; the first is P3's quotation comparison); client Excel under `.view` from P2's PR register | P2 or P3 |
| Money | `packages/contracts/src/modules/hr-payroll-money.ts`; web `shared/ui/MoneyInput.tsx` | prices and values as minor units | P3 |
| Sealed secrets | `platform/secrets` + ADR-034 | only if OD-11 stores bank data (recommended default: A, no bank data) | — |

**Rollout** carries no gate (D-19): a pilot runs by role assignment, and OD-80 asks whether it starts in a pilot
branch or in all branches; its answer is needed before the module's roles are assigned in production, not before code.
Its inputs: a page ships with its navigation row and keys ("only SHIPPED pages appear in
navigation", `apps/api/src/seed-navigation.ts:900-903`), and the boot sync gives super-admin every new key but
platform-admin only the platform's own (`apps/api/src/platform/rbac/rbac.service.ts:599-605`). A phase is therefore
visible to super-admin holders the day it deploys, and to other roles once their keys are granted, by hand or through
the managed role bundles (D-20; OD-78 asks which ready-made roles exist). An environment gate or a feature flag, D-19's
rejected alternatives, is one more switch to build and later remove, and a flag would be the first in ECMS: the flag
catalog is empty (`packages/contracts/src/flags/index.ts:19-23`).

### 15.2 Platform changes the module needs or recommends

#### 15.2.1 Approval-engine hardening: platform slice PX-1 (OD-20), before P2

The engine's authority model fits procurement, but it has five defects in `apps/api/src/platform/approvals/` that money
approvals must not carry. Platform slice PX-1 fixes them, and R8 and R9 of the second table, with a new platform
ADR (§20, "Money approvals on the platform engine"), under OD-20 (recommended default: A, the slice before P2). Under A
the module builds none of the stopgaps marked "OD-20 B only" below: PX-1 fixes R1, R3 and R4 in the engine, and the
module does not repeat those checks. Under OD-20 B those three stopgaps ship in P2 instead (§18.1 A4): R1's pin
compare, refused with `ADMINISTRATION_APPROVAL_CHAIN_CHANGED`, R3's exact-level check and R4's override reach. The last
column below outlines them and §6.4 item 4 names them; they are written out in detail only if PX-1 is deferred. Under C
the owner accepts R1–R5 in writing.

| Defect | Evidence | Effect on a PR or PO | Proposed platform fix | Module stopgap if the fix is late |
|---|---|---|---|---|
| **R1** chain not pinned | `chainFor` re-resolves on every call, and entries are keyed by `stepIndex` only (`platform/approvals/approval.service.ts:73-98`; `approval-trail.ts:26-36`). `setWorkflow` edits a place's chain **in place**: `updateById` on the existing `_id`, so only the row's `__v` and `updatedAt` move (`approval.service.ts:273-297`; `shared/base/base.repository.ts:574-592`) | an edited chain maps recorded decisions onto other rungs, or drops a rung the document still needed; a deleted or deactivated chain reads "approved" while the document stays `pendingApproval` | pin the chain's shape per request at submission (workflow id + ordered steps; staffing stays live); edits apply to new submissions — the pinning ADR-011 promised. The pin lives on the host, in `approvalWorkflowId` and `approvalChainShape` (host field #7, §2.1), and the engine stays stateless: the host hands it the pinned chain (the proposed PX-1 shape, settled in its ADR, §20) | the host stores the same two fields at submission, `approvalWorkflowId` **and** `approvalChainShape: string[]`, the ordered `permissionKey@level` of each rung, as `chainFor` returns them (`approval.service.ts:92-97`). OD-20 B only: a decision is refused with `ADMINISTRATION_APPROVAL_CHAIN_CHANGED` when either the id or the shape differs from the live chain (a check no ECMS host makes today); the way out is a cancel and a new submission, or, under OD-72 B, a return by a holder on the new chain, which keeps the number (§5.2). The id alone catches only a deleted, deactivated or newly more specific chain, never an edit |
| **R2** unstaffed chain: approved by the engine, stuck under the leave host | the engine reads a chain whose every rung is unstaffed as approved: `liveStep` finds nothing and `statusOf` answers `approved` ("approved by default … the caller's policy", `approval-chain.ts:74-92`; `approval-trail.ts:59-65`). Leave writes `pendingApproval` whenever `steps.length > 0` and never asks `statusFor` (`leave-request.service.ts:294-300`), so `decide` refuses (`approvals.alreadyDecided`, `approval.service.ts:164-165`) and `currentApprovers` is empty (`:226-233`) | a host that took its status from `statusFor` or `trailFor` would silently approve the PO: a second auto-approval path beside "no chain ⇒ approved". A host that stamps `pendingApproval`, as leave does, waits forever | the engine reports "no staffed rung" as its own answer, at submission and at every decision, never as "approved"; a stuck-request report | refuse submission without an active chain or a staffed rung (OD-19, recommended default: A); never take a status from `statusFor` alone (§5.2); after each decision, re-check the new live rung's eligible approvers and flag a document left without one for OD-61's stuck-approval notice and sweep (§6.4 item 5; §5.2) |
| **R3** expired grants decide | `ownStepsOf` reads `findActiveForUser`, unfiltered by `validFrom`/`validTo` (`approver-lookup.ts:107`; `platform/rbac/rbac.repository.ts:171-176`); staffing uses the filtered `findActiveForRoles` (`:245-259`) | an acting approver keeps approving after the window closes, on any rung their expired grant reached | apply the validity window inside `ownStepsOf` by reading `roleAssignmentRepository.findInForceForUsers([new Types.ObjectId(userId)])` (`platform/rbac/rbac.repository.ts:178-197`, already used at `rbac.service.ts:1512`) in place of `findActiveForUser`; keep `findActiveForUser` unfiltered: SA-4, the effective-permissions screen (`docs/03-decisions/ADR-026-role-administration-guards.md:233`), relies on it (`rbac.service.ts:1230-1237`) | OD-20 B only: §6.4 item 4's exact-level check: the decide route requires an active grant at exactly the picked rung's level over the Unit, read from `ctx`, which holds active grants only (`rbac.service.ts:123-127`): `ctx.userId` among `currentApprovers` on the live rung; on a higher rung, `scopeOf`, `reachOfKey`, `keyReachesBranch` or `keyCoversUnit` by its level; a key held at two scopes is refused, fail-closed. An active grant of the key at another level (a permanent branch grant, say) is not enough while the expired one still puts the actor on a higher rung |
| **R4** override is scope-blind | `actor.permissions['approval.override'] !== undefined` accepts any scope, even `own` (`approval.service.ts:179`) | an override holder in one branch decides another branch's PO | require organization scope or the override's reach over the request's Unit | OD-20 B only: an off-chain decision needs `approval.override`'s own reach over the live rung, by the rung's level: organization scope, `keyCoversDepartmentEverywhere`, `keyReachesBranch` or `keyCoversUnit` (§6.4 item 4). Whether override decides these approvals at all is OD-69's override sub-question (recommended default: (i), within its own reach, recorded as `overriddenWith` and bound by §6.6) |
| **R5** audit before commit, naming no document | `decide` records `platform/approval` `${requestType}:${stepIndex}` itself (`approval.service.ts:202-221`); the row carries the HTTP request id (`platform/audit/audit.service.ts:167`) but no document id | a refused host write leaves a row for a decision that never happened, linked to no document | `decide` returns the audit facts; the host records them after commit, with its document id (opt-in per host, so leave keeps its behavior, §20) | the module's own after-commit audit on its document is the trail of record (D-12); pre-checks before `decide` keep orphan engine rows rare (§5.2) |

The other engine defects are routed:

| Defect | Evidence | Where it goes | Module check meanwhile |
|---|---|---|---|
| **R6** the requester is a rung's only holder | staffing does not exclude the requester (`approver-lookup.ts:23-75`); the host forbids them, so the rung blocks | OD-19 and §6.6: the live rung is checked at submission (`currentApprovers` minus the requester); later rungs are re-checked after each decision, and a stuck document is flagged (§5.2, §6.4 item 5) | §6.4 item 5: eligible approvers exclude the requester and, under OD-21 A or B (recommended default: B), the creator and the submitter |
| **R7** one person decides consecutive rungs | `decisionFor` lets the holder of two rungs take each in turn (`approval-chain.ts:154-164`) | OD-21 (recommended default: B, with §6.6's pairs) | the §6.6 pair the owner adopts |
| **R8** accounts that are not `active` count as approvers | `approversFor` reads no account status (`approver-lookup.ts:23-75`), so a rung staffed only by a suspended account passes the staffing test, then waits: an R2 variant, not a separation-of-duties rule | PX-1: count only `active` accounts | §6.4 item 5: only `active` accounts count as eligible on the live rung |
| **R9** a chain may name any registered key | `setWorkflow` checks that a key is registered, not that it is among the type's `permissionKeys`, which feed only the configuration screen (`approval.service.ts:253-271`; `request-type.registry.ts:9-12`); a chain save carries no client version | PX-1: enforce the type's `permissionKeys`, and a client version on saves | §6.4 item 1: submission refuses a chain that names another key (`ADMINISTRATION_APPROVAL_CHAIN_MISSING`) |
| **R12** no tests | `approval.service.ts` and `approver-lookup.ts` have no specs, and no integration suite writes a chain | PX-1 brings unit and integration coverage (§18.3) | — |

PX-1 covers R1–R5 plus R8 (inactive approvers) and R9 (a chain may name any registered key; no client version), so
its exit criteria in §18.3 hold one test per defect for all seven, and its ADR's scope in §20 names all seven (OD-20).
The no-chain default "approved" (`approval.service.ts:99-112`) is OD-19. R10 (no "waiting for me" list) is a
screen concern (§13); R11, engine refusals as untranslated keys, joins RK-23.

#### 15.2.2 Other platform changes

| # | Change | Where | Kind | Needed by | Why |
|---|---|---|---|---|---|
| PC-1 | Mark an outbox delivery handled only after its handler succeeds, and set the `failed` status the model declares but nothing sets | `platform/kernel/event-bus.ts:100-109, 115-137`; `outbox.model.ts:28, 41` | recommended | the first reliable event with a cross-module consumer: P5 if OD-02 C or OD-65 B gives IT a consumer of `administration.goodsReceipt.posted`; the Finance handoff event only with its first consumer (§12.11) | the dedup row is written before the handler, so a handler that throws is skipped on every retry; `relayOutbox` marks a row `dispatched` once it is enqueued, before any handler runs |
| PC-2 | An employee's cost center on a date, through the directory | `platform/directory/index.ts` + `modules/hr/directory-seams.ts` | only if OD-41 C | P6 | `DirectoryEmployee` has no cost center (`apps/api/src/platform/directory/index.ts:16`) |
| PC-3 | Supplier lookup seam for IT and Fleet | new platform seam in the directory pattern (`apps/api/src/platform/directory/index.ts:147-462`) | only under OD-01 B, or C's second stage | when IT and Fleet switch to the registry; under C it may come before any merge (§15.3.5 a) | IT and Fleet may not import Administration |
| PC-4 (= PX-2) | Extract the sweep-mark idiom into a platform helper; `administration_sweep_marks` uses it | platform, from `it/shared/sweep-mark.model.ts` and `fleet/sweeps/sweep-mark.model.ts` | conditional: only if an announcement needs marks | the first such announcement (§18.1 A10; likely P9's digests or the integrity announcement, OD-61) | ADR-025 (`:47-50`) forbids a third copy; a fact stamped on its document, or a notification idempotency key, needs no mark |
| PC-5 | Send `X-Active-Branch` on binary downloads, and parse the JSON error envelope of a refused one | `apps/web/src/shared/lib/api-client.ts:514-537` | recommended | the first server export: P3's quotation comparison under OD-60 A | `fetchBlob` omits the header ADR-028 expects on every request (§11.7) |
| PC-6 | Align the web's friendly error keys with emitted codes | `apps/web/src/shared/lib/errors.ts:8-266` | recommended | any time | `BUSINESS_RULE`/`CONFLICT` never match `BUSINESS_RULE_VIOLATION`/`DUPLICATE` (`packages/contracts/src/errors/index.ts:47-49`) |
| PC-7 | Requester liveness: on `notification:new`, derive the topic from the notification's `entityRef` and invalidate it; a generic platform-web rule, with an administration-only allow-list as the fallback (§9.5) | web realtime client | ADR only if made a platform convention (§20) | P2, soft: P2 ships with `staleTime` and navigation refresh for requesters, and PC-7 lands when platform review accepts it | own scope joins no room (`platform/realtime/realtime-rooms.ts:29-35`) |
| PC-8 | A notification category | `packages/contracts/src/platform/notifications.ts:8-19` + labels | only under OD-61 B (an `administration` category); `approval`, `workflow` and the unused `finance` already exist | P2 | closed enum |
| PC-9 (= PX-3) | Split the CI job (its ceiling already went from 30 to 45 minutes) | `.github/workflows/ci.yml:16` (a CODEOWNERS path) | D-18: split in PX-3 | before P5 | RK-01 |
| PC-10 | None left: `EGYCASH_LOGO` already moved, to contracts, with gold re-exporting it (§11.6.3) | `packages/contracts/src/assets/egycash-logo.ts:7`, exported as `@ecms/contracts/egycash-logo` (`packages/contracts/package.json:14-16`); `apps/web/src/modules/gold/lib/egycash-logo.ts:1-5` (six web importers across four modules) | done upstream | — | the module imports the subpath, as HR's server letterhead does (`apps/api/src/modules/hr/contracts/contracts/letterhead.ts:4`) |
| PC-11 | Move the export walk and buttons and the company report form to `apps/web/src/shared/`, behind re-exports (§11.7) | `apps/web/src/modules/fleet/lib/whole-catalog.ts`, `fleet/lib/fleet-sheet.ts`, `fleet/lib/fleet-report-print.ts`, `it/components/RegisterExportButtons.tsx` | recommended; the fallback is importing them from Fleet and IT, as ATM does | the first client export: P2's PR register, or P1 if the owner asks for one (OD-60.1 (ii)) | the module would be their next cross-module importer |
| PC-12 | Write ATM's fail-closed branch-scope rule and its organization-scope check once, in `apps/api/src/shared/base/`: `branch-scope.ts`, beside `org-scope-match.ts` (`branchScopeMatch`, `branchScopeBranches`, `narrowToBranch`, and `writableBranches` and `resolveWorkBranch` taking the candidate branch ids as an argument), and `org-authority.ts` (`assertOrganizationScope(ctx, key, reason)`: 403, `ForbiddenError`, unless `scopeOf(ctx, key) === 'organization'`). ATM keeps its exported names as thin wrappers, and its active-branch loader; `assertAtmSettingsManager` and the bank service's check call the shared check; the module's `shared/org-authority.ts` wraps it as `assertAdministrationOrgAuthority`. The precedent: `selectorBranches` was written beside `scopeSelector` (a copy of ATM's `registerScopeBranches`, which ATM keeps; `apps/api/src/shared/types/index.ts:284-308`) | `apps/api/src/modules/atm/shared/branch-scope.ts:36-126`; `apps/api/src/modules/atm/shared/settings-authority.ts:12-20`; `apps/api/src/modules/atm/catalogs/bank.service.ts:131-138` | recommended | one pull request before P1a.1 (its org-authority check; the branch-scope rule's first caller is P1a.3) | a second copy of a scope rule whose defect shipped twice (RK-15). Layer 3, not Platform Core (`docs/02-architecture/module-structure.md:120-122`): these are pure, business-agnostic functions of the request's grants, like `scopeSelector`, `selectorBranches` and `orgScopeMatch`, which already live in `apps/api/src/shared/`. `shared` may import only `shared` (`eslint.config.js:70`), so the one data read, the active branch ids over `platform/organization`'s `branchRepository`, stays with each caller: ATM's `activeBranchIds`, and the module's own one-line loader. The module's `shared/branch-scope.ts` holds that loader (P1a.3) and its own two-branch helpers (`twoBranchScopeMatch`, `branchScopeMatchOn`) |
| PC-13 | (a) A counter factory, `apps/api/src/shared/base/counter.ts`, written from Fleet's custody counter: the ensure outside the transaction with a `$max` floor, create-if-missing; the next number inside the caller's transaction; a peek. It takes the model name and the `<module>_counters` collection as arguments, and the module is its first caller (`administration_counters`). (b) IT's `foldName` moves to `packages/contracts/src/common/`, and IT imports it from there, so the module's name fold (`nameKey`, §2.1) is that one function, not a copy | `apps/api/src/modules/fleet/custody/custody-counter.model.ts:36-90`; `apps/api/src/modules/it/go-live/inventory-import.ts:115-123`, imported by `apps/api/src/modules/it/assets/asset-import-plan.ts:47`, `apps/api/src/modules/it/go-live/consumable-type-defaults.ts:12` and `apps/api/src/modules/it/go-live/consumables-opening-import.ts:16`, and tested in `apps/api/src/modules/it/go-live/inventory.spec.ts:120-124` | recommended | one pull request before P1a.1 | Fleet and ATM (`apps/api/src/modules/atm/settlements/plans/note-counter.model.ts`) already hold one copy of the counter each; a module copy would be the third, against "Never copy-paste across modules" (`docs/02-architecture/module-structure.md:122`). The factory is S, where platform-core's sequence service is L (D-6). Fleet's and ATM's counters keep their copies and may move onto the factory later, which the cross-module findings list (`docs/10-reviews/2026-11-administration-design-cross-module-findings.md`, §21), not this design's work |

Cost-center names (OD-41 B or C; recommended default: A, none) need **no** platform change: `costCenterRepository` is
exported (`platform/organization/index.ts:69`) and `people/` serves options under a module key. No
`/platform/cost-centers/options` exists (`cost-center.routes.ts:26-58`; a web call to one fails
`platform-routes-exist.spec.ts`). B or C reverses the recorded D-CC-3 («employees only»), whose guard checks five named
files (`cost-center-guards.spec.ts:76-88`) and would not fail, so its wording is amended in the same pull request.
Serving the names under a module key also widens who reads the organization's cost-center list, today only holders of
`costCenter.view` (`cost-center.routes.ts:26-38`); who may read them belongs to OD-41 (recommended default, under B or
C: codes and names only, to holders of the MR create key). Options in `people/` page through `BaseRepository.list`'s silent
cap of 100 rows (`shared/base/base.repository.ts:363`; `MAX_PAGE_SIZE`, `packages/contracts/src/common/index.ts:139`) the
way `platform/organization/shared/all-options.ts` (`collectOptions`) does — a module copy, since the organization barrel
does not export it — or use server search.

The module's `shared/cairo-day.ts` re-exports the shared Cairo calendar in `@ecms/contracts`
(`packages/contracts/src/common/cairo-date.ts`), as HR's `business-date.ts` now does, instead of copying
IT's day window and HR's calendar-date and year helpers, an idiom IT, ATM (`atm/shared/cairo-time.ts`) and Fleet
(`fleet/fleet-cairo-day.ts`) still copy.

#### 15.2.3 Central files every phase registers in

None changes behavior; each is a census. Miss one and a spec fails, or CI silently passes. §18.4 restates the same
files as per-pull-request coupling rules.

| File | Change | When | If missed |
|---|---|---|---|
| `apps/api/src/modules/index.ts` | import + `moduleManifests` entry | P1 | nothing mounts; registry specs cannot see the keys |
| `scripts/check-page-registry.mjs:65` | add `'administration'` to `MODULES`. The script reads source, and only `<id>.module.ts` (`:21-63`): pages in the parsed shape (`export const administrationPages: PageDef[] = [`, with literal module and page ids), and `declarePermissions(...)` calls by bracket matching, so every call sits in `administration.module.ts` (calls in other files are invisible to it) and no permission name contains a parenthesis, which breaks its count (copy ATM's guard, `atm.module.spec.ts:172-176`). `page-registry.spec.ts:16` (hr, fleet, it only) is optional; a module-local manifest spec (`atm.module.spec.ts`) is preferred | P1 | the CI step does not see the module. Boot still validates the assembled registry and throws (`platform/kernel/bootstrap.ts:94-100`; `rbac.service.ts:648-654`), and 148 of the 167 integration files boot every manifest (RK-01), so a broken registry still fails CI, through the suites rather than this script |
| `apps/api/src/seed-navigation.ts` (+ `seed-application-sections.ts`) | a category whose English name is not `'Administration'` (`seed-navigation.ts:1302`), placed after ATM: both OD-62 (recommended default: A, "Administrative Affairs" / «الشئون الإدارية», after ATM). Categories match on `name.en` (`:1414-1416`), so the English name is permanent once seeded (RK-16) | P1 | rows merge into System Administration |
| `seed-navigation.spec.ts:81`; `tests/integration/auth-seed-login.spec.ts:37, :142-151, :291-298, :315` | 140 + n rows; the category order; the per-category breakdown; 8 → 9 groups | each phase adding rows | pinned counts |
| `apps/web/src/platform/navigation/app-icon.tsx:44-104`; `shared/ui/icons.tsx` | the new glyphs and keys `box` (the category) and `warehouse` in P1a.W, later `cart` (§13.1, §13.3); none exists today. The tile glyph is OD-62.1 (recommended default: A, a box); the `warehouse` row glyph is the design's. OD-62 also covers the names and labels and when nav sections arrive | P1 | an unknown row icon falls back silently (`resolveNavIcon`, `app-icon.tsx:106-109`); a module tile's is pinned by `apps/web/src/platform/navigation/module-icons.spec.ts:44-81`, which fails |
| `platform/realtime/realtime-registry.ts`; web `platform/realtime/invalidation-registry.ts` | one topic per audited entity type, with its view key, plus the signal-only `administration.stock` (`administrationStock.view`); on the web, each mapped to its key prefixes. The spec finds entities only as literal `{ moduleId, entityType }` pairs, so each `<entity>-audit.ts` writes its pair as a literal, as IT's `signalConsumable` does (`modules/it/consumables/consumable-history.ts:104-111`). A shared helper that takes the entity type as a variable (`posting-lifecycle.ts`, say) is a dynamic site: pinned by value in `DYNAMIC_ENTITY_KEYS` and counted in `EXPECTED_DYNAMIC_SITES`, 16 today and 10 at `b03522f` (`realtime-registry.spec.ts:18-65`) | every phase | `realtime-registry.spec.ts:100-129`; `realtime.spec.ts:166-215` |
| `packages/contracts/src/platform/audit.ts` + `systemAdmin.users.audit.<verb>` (en, ar) | none in P1: master data uses `create`, `update`, `activate` and `deactivate`, which exist (`audit.ts:111-112`); the last two are not broadcast (`packages/contracts/src/platform/realtime.ts:19-31`), so (de)activation also sends an explicit `update` signal. Later only verbs §10.2 justifies (`submit`, `approve`, `post`, `adjust` and `count` do not exist today). The module's print verb `administrationPrint` (en "Printed a paper of record", ar طباعة مستند رسمي) is appended after ATM's `atmSettlementPrint` (`audit.ts:193-198`) with the first paper of record (OD-59), shipped like OD-82's verb (RK-29). `accept`/`reject` (ATM's «قبول/رفض رسالة صيانة», `audit.ts:168-169`), `deliver` and `checkOut` are never reused (§10.3). The approval-decision verb is OD-82 (recommended default: A, a new `approvalDecision`), shipped a release ahead of its first writer or with api and worker deployed together (RK-29) | P2 (OD-82), then per phase | `system-admin-i18n.spec.ts:113-127`, `audit-screens.spec.tsx:361-368` |
| `packages/contracts/src/errors/index.ts` | module-prefixed codes (precedents `OPERATIONS_CUSTODY_NOT_HELD` `:230`, `ATM_PLAN_LINE_STATE` `:493`), each shipped with the first rule or transition that raises it and its en and ar text in the shared web `FRIENDLY` table (`apps/web/src/shared/lib/errors.ts`, IT's and Organization's precedent), with a case in `errors.spec.ts`: from P1, the six master-data refusals of §5.15 (`ADMINISTRATION_CATEGORY_PARENT_INVALID`, `…_STOCK_LEVELS_ORDER`, `…_REFERENCE_INACTIVE`, `…_DEACTIVATION_BLOCKED` and `…_EMPLOYEE_EXITED`, 422, and `…_DUPLICATE`, 409; a code with details is thrown as `new AppError(code, status, message, { details })`, `apps/api/src/shared/errors/index.ts:5-24`); from P2, the eight general codes (`ADMINISTRATION_INVALID_TRANSITION`, `…_TRANSITION_BLOCKED`, `…_REASON_REQUIRED`; the approval codes `…_APPROVAL_CHAIN_MISSING`, `…_APPROVAL_CHAIN_CHANGED` (OD-20 B only, §15.2.1), `…_APPROVAL_NOT_PENDING`, `…_APPROVAL_NOT_YOUR_STEP` and `…_SEPARATION_OF_DUTIES`); and from P5 §2.4.4's stock codes (`…_INSUFFICIENT_STOCK`, `…_OPENING_BALANCE_NOT_FIRST`, `…_ITEM_INACTIVE`, `…_ITEM_UNIT_CHANGED`, `…_WAREHOUSE_INACTIVE`, `…_STOCK_ROW_NOT_READY`; `…_STOCK_FROZEN` with counts, P7) | P1, then with each rule or transition | Arabic users read English refusals (RK-23) |
| `packages/contracts/src/events/catalog.ts`; `catalog.spec.ts:181-195`; `platform/kernel/event-publishers.spec.ts` | event source, `EVENT_MODULE_NAMES.administration`, lexicon words; constants in the "invents nothing" hand list (`catalog.spec.ts:181-195`); every emitted name cataloged (`event-publishers.spec.ts:165-170`) and a reliable event's payload keys within its catalog fields, `EVENT_MULTI_PUBLISHER` being the hand-written exception list (`:198-216`) | first emitting phase (P2) | compile error; spec |
| `apps/api/src/workforce-reset/targets.ts:133`; `targets.spec.ts:50-52`; `tests/integration/workforce-reset.spec.ts:223-243, :361` | classify each collection holding an employee path (§15.3.3) | P1a if warehouses keep a keeper (OD-10), then the phase adding each path | the unit spec fails CI on an unclassified path; the reset refuses to start; the exact `keep` list and its count fail |
| `apps/api/src/modules/hr/employee-management/employees/employee-name-copies.ts` (`CLASSIFICATION`); `employee-name-copies.spec.ts:43-60` | classify each path ending in `name` on a `keep` collection, subdocument arrays included: `scrub` with its `by`, or `leave`; a `scrub` also joins the spec's pinned list. Edited in the module's own pull request that adds the path, the exception §15.3.3 states | P2 (`requesterName`), then the phase adding each path; none in P1 | the spec fails CI on an unclassified path (`employee-name-copies.spec.ts:30-33`; `employee-name-copies.ts:268-275`) |
| `apps/web/src/platform/localization/i18n.ts` | `systemAdmin.roles.module.administration` (en, ar) | P1 | the role matrix shows the raw key |
| `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts` | classify every `*Page.tsx`, Phase 1's `ItemDetailPage` and `SupplierDetailPage` included | each page | partition spec (`:502-506`) |
| `apps/web/src/shared/lib/print-window.spec.ts:138-155` | each paper composer | the first paper (P2 if OD-59 has PRs printed, else P3) | one-door list; a convention: only the global no-script rule fails CI (`:128-136`) |
| `apps/api/src/shared/utils/stream-rows.spec.ts:110-123` | each server export | the first server export (OD-60) | a convention, as for papers |
| `packages/contracts/src/platform/notification-target.ts:39-45` | `ENTITY_ROUTES` per entity type with a detail route; a notification about a quotation or a line carries its parent's `entityRef` (§8.6) | P2 | links open the inbox instead |
| `settings-inventory.spec.ts:89-103` (64), `SettingsPage.spec.tsx:285-290` (73), `settings-catalog.ts` `SETTING_DEPARTMENTS`, `SETTING_SECTIONS` and `PLACEMENTS` (`apps/web/src/modules/system-admin/settings/lib/settings-catalog.ts:12-32, 43-110`) | module settings; the screen groups keys by department and section, and a key whose first segment names no department it knows is filed under "Other" (`:99-111`) | the first signatory paper (P3; P2 if OD-59 prints PRs, §11.6.5), and again with the policy settings (P4, or P3 under OD-23 A) | counts; rows filed under "Other" |
| `apps/web/src/platform/app/App.tsx` | lazy `/administration/*` mounted above the `/*` catch-all | P1 | routes swallowed by the catch-all |
| `apps/api/src/sync-indexes.models.ts:10-13`; `server.ts`, `worker.ts`; `tsup.config.ts` entries and `package.json` scripts; `operator-cli-safety.spec.ts` (`BOOTING_CLIS`, `:16-22`), `operator-cli-build.spec.ts`, `runtime-import-safety.spec.ts` | `server.ts` and `worker.ts` start a go-live step (IT's precedent, §15.3.7); the module's run model is in `administrationModels`, which `./modules` loads, so `sync-indexes.models.ts` gains no line, unlike IT's (`:12-13`). The other files only for operator CLIs. `BOOTING_CLIS` is a hand list whose completeness test only checks that its five entries are wired to npm scripts (`operator-cli-safety.spec.ts:39-47`): four platform-booting CLIs are already missing from it, and `migrate:org-catalog` is guarded but unlisted. A new CLI is added by hand, as a pull-request checklist item (or the list is derived from `*.cli.ts`, a small platform change) | under OD-68 A, P1a.2 (units, categories, items) and P1b.1 (suppliers), the pull requests that load OD-68's files (§19.8); else P5 under OD-63 B; any migration CLI | `sync-indexes.models.spec.ts:61-74`; nothing fails if a CLI is left off the lists |
| `apps/api/src/org-catalog-migration/references.spec.ts:188-200` | see §15.3.4 | P5 (`inspection.members`, under OD-35 B only), P7 (`team`, OD-50) | the exact `documentArray` list |

`gen-permission-matrix --check` reads platform keys only; module keys need no regeneration.

### 15.3 Migration and data considerations

#### 15.3.1 Phase 1 changes no existing data

Phase 1 creates only new collections and their indexes: `administration_` + `counters` (if OD-05 picks generated
codes), `catalog_items`, `item_categories`, `items`, `warehouses`, `suppliers`, and `go_live_runs` only if OD-68 loads
master data from files (with the first load: P1a.2 for units, categories and items, P1b.1 for suppliers, §19.8). It writes
no row of another module, rewrites nothing and deletes nothing: `it_vendors`, Fleet's workshop rows and IT's stores
stay untouched (OD-01 and OD-02 at their recommended defaults, C and A). Boot writes are class 1 (§15.3.7): the
module seed's create-if-missing rows (counter documents with a `$max` floor, outside any transaction, the Fleet/ATM
idiom; later, file categories and templates), beside the platform's own additive sync — permission-registry upserts and the super-admin key set (`platform/rbac/rbac.service.ts:569-605`), navigation rows and
sections (`apps/api/src/server.ts:60-64`). Two boot writes are not create-if-missing: the permission sync deletes keys no
longer declared (`rbac.service.ts:591`; RK-30), and the module's managed role bundles (D-20) are re-asserted on
every boot, so a key an administrator added to one by hand is removed (`rbac.service.ts:1625-1656`). Master data enters
through the screens, or through an OD-68 load (§15.3.5 d). **Phase 1 needs no data migration.**

#### 15.3.2 The module builds its own indexes

`autoIndex` is off in production (`apps/api/src/infrastructure/database/mongo.ts:143`). The deploy's
pre-step, `db:sync-indexes` (`infra/railway/services.json`, `deploy.preDeployCommand`), loads every model, the module's included through
`import './modules'` (`apps/api/src/sync-indexes.models.ts:10-11`), and builds what is missing — but only once an operator
sets `INDEX_SYNC_MODE=apply`: it defaults to `report` and builds nothing (`infrastructure/config/env.ts:194`;
`docs/09-guides/railway-deployment.md:164-167`). Whether production has been switched is for Ops to confirm; platform
code says it has not ("the pre-deploy index sync (sync-indexes.cli.ts) runs in REPORT mode there",
`apps/api/src/platform/audit/audit-indexes.ts:4-9`) and builds the audit log's two new indexes at boot for that
reason. Even in apply mode the step cannot be relied on: it exits 0 on every failure and the deploy goes on
(`apps/api/src/sync-indexes.cli.ts:15-22`).

Why the module guards its own writes: a unique index is the only race guard against two rows taking one number or one
name. ECMS code refuses writes until such an index exists (IT's `collectionReady`; the passkey credential index,
`apps/api/src/platform/auth/passkey.model.ts:49-66`) and declines to gate only for non-unique indexes
(`apps/api/src/platform/audit/audit-indexes.ts:18-26`). Therefore (D-16):

- `administration-indexes.ts` lists the module's models and, as the **first** step of `administration.seed.ts`, calls the
  shared `syncDeclaredIndexes('apply', administrationModels)` (`apps/api/src/shared/base/index-sync.ts:338-341`). That
  helper generalizes Fleet's builder (`:12-17`): definitions read from the schemas (`shared/base/index-plan.ts`), one
  index at a time, duplicates reported and never resolved, nothing dropped, and a failure on one index recorded while the
  sync moves on. The module copies no builder: ATM's copy (`atm-indexes.ts:1-3`) has drifted already, its forwarded
  options lacking `expireAfterSeconds` (`atm-indexes.ts:147` against `index-plan.ts:10-16`), and Fleet's logs the
  duplicated key values (`modules/fleet/fleet-indexes.ts:120-140, 185-186`). No module seed calls the shared sync today
  (only `sync-indexes.cli.ts` imports it); modules may import `shared/` (`eslint.config.js:73`). The seed logs the
  returned report through `reportLines` and `reportSummary` (`apps/api/src/shared/base/index-sync.ts:467-529`) and
  holds no state: it refuses nothing. Where the deploy step runs in apply mode, whichever of the two runs second finds
  the indexes present and builds nothing.
- **Fail closed, per collection.** `syncDeclaredIndexes` never throws: a failed build is a line in its report and the
  sync moves on (`apps/api/src/shared/base/index-sync.ts:333-337, 448-450`). So every module repository whose
  collection carries a `ux_*` index declares `readonly ensureCollection = collectionReady(Model)` (the bookkeeping
  models, which have no repository, hold one in their own functions, §2.1 note 10), from
  `shared/collection-ready.ts` (P1a.1), a copy of IT's (`apps/api/src/modules/it/mobile-lines/ensure-collection.ts:18-30`),
  and awaits it before its first write and before any transaction that writes the collection, as IT's store does
  (`apps/api/src/modules/it/consumables/consumable-history.ts:265-278`). The build runs once per process. A failed build
  throws, which refuses that write, and is forgotten, so the next write tries again; reads keep working and boot does
  not fail. The rule covers, each from the pull request that brings it (§19.8): units and categories (P1a.1), items
  and the counter (P1a.2), warehouses (P1a.3), suppliers (P1b.1), and the ledger and balances (P5). The ledger carries
  no `ux_*` index but is held the same way, because it is first written inside the posting transaction, where an
  insert must not be what creates the collection (§2.1 note 10). A module spec covers it (RK-03).
- **First** is a design choice with a reason, not a copied order: a counter's `$max`-floor upsert and the first
  transaction need their unique indexes and collections to exist. Fleet builds last among its migrations, before only
  its memo counter (`fleet.seed.ts:150-155`; `fleet.migration.ts:426-443`); ATM grants super-admin first
  (`atm.seed.ts:35-46`).
- A duplicate that blocks a unique index is reported by collection, index, counts and document ids, never by value (the
  shared sync's rule, `index-sync.ts:32-35`), and boot never fails over it (Fleet `migrateFixedCrewIndex`). It stays
  until an operator removes it (class 3, §15.3.7); until then every write to that collection fails at its
  `ensureCollection` and tries the build again.
- Unique options are settled before the first build, because Mongoose never rewrites an existing index
  (`hr/recruitment/job-offers/code-index-migration.ts:1-12`): never-reused system numbers unique and **not** partial; a
  number given when a document leaves draft (OD-58) partial on `{ number: { $type: 'string' } }`, or the second draft
  fails on `null`; a typed master code partial on `{ isDeleted: false }`.
- A module spec (`administration-indexes.spec.ts`, §19) checks that `administrationModels` equals the collections the
  module's `*.model.ts` files declare; that every declared option reaches `createIndex` is already checked
  platform-wide (`sync-indexes.models.spec.ts:77-91`). An after-boot check in the tests would always pass: they
  run with `autoIndex` on (`mongo.ts:143`).

#### 15.3.3 Workforce-reset classification (OD-64)

`reset:workforce` walks every schema for a path matching `/employeeid/i` (`apps/api/src/workforce-reset/targets.ts:23`)
and refuses to start while one is unclassified (`:133`); the unit spec fails CI on such a path first
(`targets.spec.ts:50-52`). The file's rubric: a record in its own right that happens to name an employee is `keep`, and
`keep` writes nothing, not even to clear the reference (`targets.ts:30-38`). OD-64's recommended default is A, `keep`
for all seven collections below (§2.1). Names omit the `administration_` prefix; the paths are §2's.

| Collection (phase) | Employee path | Recommended (OD-64 A) | Why |
|---|---|---|---|
| `warehouses` (P1a) | `responsibleEmployeeId` (OD-10) | keep | a warehouse is a record in its own right and outlives its keeper (`targets.ts:30-38`). After a reset the keeper id resolves to nobody; the screen flags it until a keeper is named again (OD-64, recommended default: keeper (i); §2.1) |
| `purchase_requests` (P2), `material_requests` (P6) | `requesterEmployeeId` | keep | a need and a spending decision that POs and issues refer to |
| `goods_receipts` (P5) | `inspection.members.employeeId`, under OD-35 B only | keep | a financial record (the gold receipts precedent) |
| `stock_issues` (P6) | `recipientEmployeeId` | keep | movements name the issue in `source.docId`; IT keeps its ledger for that reason (`targets.ts:236-243`). Purging, IT's memo choice (`:193-198`), would orphan ledger sources and add a delete path for posted documents (§15.3.6), so OD-64 B is not the recommendation |
| `stock_returns` (P6) | `returnedByEmployeeId` | keep | as for issues |
| `stock_counts` (P7) | `team.employeeId` (OD-50) | keep | a record about stock |

Every other collection holds no employee path: `items`, `item_categories`, `catalog_items`, `suppliers`, `counters`,
`rfqs`, `quotations`, `purchase_orders`, `opening_balances`, `supplier_returns`, `stock_movements` and
`stock_balances` (`byUserId` is a user id), `stock_transfers` (the carrier is text, OD-46), `stock_count_lines` and
`stock_adjustments` (user ids only), `supplier_invoices`, `finance_handoffs`, `sweep_marks` and `go_live_runs`. Each
`keep` extends the exact untouched list (`tests/integration/workforce-reset.spec.ts:223-243`; `toHaveLength(12)` at
`:361`) in the same PR.

HR's permanent delete («مسح نهائي», `DELETE /hr/employees/:id/purge` under `employee.purge`) reads the same
classification: it deletes the `purge` rows and, on `keep` rows, rewrites copies of the person's name to «موظف محذوف»
(`apps/api/src/modules/hr/employee-management/employees/employee-purge.ts:1-31`). Every path ending in `name` on a `keep`
collection must be classified in `employee-name-copies.ts`, or its spec fails CI (`:235-275`; spec `:30-33`, and
spec `:43-60` pins the whole scrub list); a `scrub` inside a subdocument or array is refused (`:250-261`). So a single
person on a `keep` document carries their name top-level beside their id (D-22), classified `scrub`; names inside
arrays (an approval trail's `deciderName`, a count team) stay nested and are classified `leave`, a recorded gap
(RK-34).

That HR file is the one exception to the rule that modules do not edit each other (§18.1's HR slice for ESS keys).
Like `targets.ts`, `employee-name-copies.ts` is a census of every `keep` collection's name paths, and its spec fails CI
on any path left unclassified (`employee-name-copies.ts:268-275`; `employee-name-copies.spec.ts:30-33`). The
classification therefore travels in the module's own pull request that adds the path, reviewed by HR's owner, rather
than in an HR slice (§18.4). Phase 1 adds no such path: warehouses store no `*name` path (the keeper is resolved at
read time), and their `name` is an inline `{ ar, en }`, whose paths `name.ar` and `name.en` do not end in `name`
(§19.9). Whether a name may stay at all is OD-64's question.

#### 15.3.4 Department references must survive an org-catalog merge

`migrate:org-catalog --merge` repoints only paths whose last segment is exactly `departmentId` (an ObjectId, at any
depth) or ends in `DepartmentIds` (`apps/api/src/org-catalog-migration/references.ts:51-54`). `Schema.Types.Mixed` is
invisible to its schema walk: it reads and refuses only two named carriers, `hr_announcements` and
`hr_notification_rules` (`:10-16, 178-201`), so an org id inside `Mixed` anywhere else silently keeps pointing at a
retired department (RK-31). So every department reference is named `departmentId` (the branch copy, ADR-031) — never
`requestingDepartmentId`, `toDepartmentId` or `departmentIds` — and no org id goes into `Mixed` (§2.1, §7.7). Scalar
sub-document paths such as `recipient.departmentId` are swept like any other. A `departmentId` inside an **array** of
sub-documents becomes a new `documentArray` path and changes the exact list `references.spec.ts:188-200` pins (four
today): `goods_receipts.inspection.members.departmentId` (P5, under OD-35 B only) and
`stock_counts.team.departmentId` (P7, OD-50), both from `PersonSnap.departmentId` (§2.1), and PR lines per department if OD-25 ever allows them. The
alternative, a `PersonSnap` held in an array without `departmentId`, is §2's choice to make.

#### 15.3.5 Future migrations and loads — each one separately approved

Migrations follow ADR-031's discipline (`docs/03-decisions/ADR-031-org-units-defined-once-declared-per-branch.md:62-73`;
`apps/api/src/migrate-org-catalog.cli.ts:1-50`): an operator-run CLI; a **dry run by default** printing the whole plan;
`--write` applies exactly that plan; rows merge only where a human names them (`--merge LOSER=WINNER`); refusal rather
than half-application; **never at boot** (class 3, §15.3.7). The CLI calls `assertLoginProvisioningDisabled()` before
`bootPlatform` and is added by hand to the operator-CLI lists (§15.2.3), where nothing fails if it is forgotten.
Go-live loads (c, d) are class 2, not migrations. A boot-time repair is class 1 only if it keeps Fleet's rules: nothing
deleted, nothing invented, re-running changes nothing (`modules/fleet/fleet.migration.ts:1-12`).

**a. Supplier registry merge (OD-01 B, or the second stage of C).** IT's design records the debt as "merge rows into a
platform registry, re-point `workshopId`/`vendorId`, alias module endpoints through a deprecation window"
(`docs/12-planning/it-module-design.md:1510`, §16 P4: "the only one needing a data migration", two to three slices).
This design departs from it in two flagged places: the target follows OD-01 (B: a platform registry; C's second stage:
`administration_suppliers` behind the PC-3 seam), and a distinct row keeps its ObjectId instead of being re-pointed
(OD-01's recommendation). It is two operations:

- **Move, with no rewrite.** A row with no duplicate keeps its `_id`, so `it_assets.purchase.vendorId`,
  `it_assets.warranty.vendorId`, `it_licenses.purchase.vendorId`, `it_maintenance_orders.vendorId` and
  `fleet_maintenance_visits.workshopId` (required; about 1,800 legacy visits, `fleet/go-live/maintenance.ts:1`) resolve
  unchanged. Audit rows and event payloads naming old ids are never edited.
- **Merge, with re-pointing.** Near-duplicates collapse only by `--merge LOSER=WINNER`, as ADR-031's catalog merge does.
  The loser's id is retired, so every IT and Fleet row naming it is re-pointed by the operator CLI itself, the way
  `migrate:org-catalog` re-points every module's departments, and the loser stays soft-deleted as a tombstone that names
  its winner, so audit rows and payloads that keep the old id still resolve (the tombstone's field is named when that
  merge is designed).
- Shapes differ: IT has a string `name`, contacts and `ux_name` (`it/vendors/vendor.model.ts:37, :50-53`); workshops have
  `{ar,en}` names, no contacts and Fleet's raw-name `ux_kind_name_ar` (`fleet/catalogs/catalog-item.model.ts:64-67`),
  where this module's suppliers fold the name under `ux_name_key` (§2.3.6).
- A fourth list exists: Fleet's vehicle supply contracts name their supplier as free text, with no id, and
  list the distinct names (`apps/api/src/modules/fleet/vehicle-contracts/vehicle-contract.model.ts:65, 118`;
  `vehicle-contract.repository.ts:173-176`). It cannot move by id: joining it takes a human-named name → supplier map in
  the operator CLI and a Fleet slice that stores the id instead. Whether it joins is OD-01's.
- One writer per collection: IT and Fleet switch validators and pickers to the seam (PC-3) in their own slices, with a
  deprecation window for `/it/vendors`; no module writes another's collections, and only the operator CLI re-points,
  under §15.3.7. The source rows are retired only after IT and Fleet have switched to the seam (§20).
- Whether insurers, fuel-card companies and the traffic authority join is part of OD-01 (recommended default: (i), they
  stay where Fleet keeps them).

**b. IT stores into Warehouses — only if OD-02 B.** It needs a design revision and an ADR first. ADR-024 already names
the boundary for spare parts: receipts become Procurement's output, "the movement shape does not change, only who writes
it", and on-hand may become Warehouses' number while IT keeps its ledger
(`docs/03-decisions/ADR-024-minimal-spare-parts-ledger.md:40-52`). Consumables (IT's requirement FR-20,
`docs/12-planning/it-module-design.md:1142`) are a separate ledger with no such clause (`it/consumables/consumable.model.ts:1-12`). A move must carry: per-branch `CON-` rows
(`it/consumables/consumable.model.ts:4-9`) becoming one item master through a human-named merge; «بدل تالف» moving
three counters in one row, so `scrappedQty` ≠ Σ scrap rows (`consumable-stock.ts:45-62`); memo lines'
`consumableId`/`movementId` still resolving; also each transfer pair's `transferId`, `counterpartBranchId`
and `counterpartConsumableId`, and the same-name `CON-` rows a transfer creates in the receiving store
(`apps/api/src/modules/it/consumables/consumable-movement.model.ts:91-100`; `apps/api/src/modules/it/consumables/consumable-transfer.service.ts:161-196`); a warehouse for spare parts; IT's FR-5 asset-delete guard
(`docs/12-planning/it-module-design.md:1059`; `it/assets/asset.service.ts:387-393`, which now also refuses an asset that a corrected issue once named, through the movement's `installedOnBefore`) and the `it.sparePart.belowMin` trigger intact. The recommended OD-02 (A now; C
when Procurement buys for IT, OD-65) needs no migration: under C a GRN reaches IT as a reliable event (§15.4).

**c. Opening balances at go-live (OD-63).** A load through the ledger, not a migration (class 2, §15.3.7). Recommended
default (OD-63 A): the in-app `OpeningBalance` document (`OB-`, movement kind `openingBalance`), one per warehouse,
posted by a second person (§4.3.1; a §6.6 candidate pair). Its legs are stamped at posting like every other leg (`at`
is the posting instant); its `asOfDate` is the counted date, a Cairo date no later than today, stored and printed,
never the movement's `at` (§2.6). Its movements carry `unitCostMinor` and `currency` (OD-37, recommended default: A,
quantities with the cost captured on receipts and openings). OD-63 B adds a deploy-time go-live file in the IT shape
(`it/go-live/consumables-opening.ts`: versioned run key `:77-78`, rows validated with the screens' own schemas, refusal
when a warehouse is missing, the run row in `administration_go_live_runs` written last, audit after commit; wiring in
§15.2.3). As in IT, the file loads in one transaction: each warehouse's opening is its own document, within the line
cap §2.1 sets for an opening balance, and the documents, their movements and counters and the run row commit together,
so a refused file loads nothing (§4.3.1 (a), §15.3.7). Balances are never written directly: Fleet's fuel-card import
set `balance` with no movement (`fleet/go-live/fuel-cards-import.ts:161-178`). An opening is the first movement of its
(warehouse, item) row (`lastMovementAt: null`, §2.4.4; §4.3.1), refused otherwise with
`ADMINISTRATION_OPENING_BALANCE_NOT_FIRST`, and a posted OB cancels only as a draft (§5.7), so a wrong opening is
corrected by a stock adjustment: §18.1 A11 recommends shipping adjustments in P5; if they stay in P7, the owner accepts
the P5–P6 gap in writing.

**Go-live order.** A procedure, not a guard: at go-live, post each warehouse's opening balance before its first other
posting (a GRN, an issue return, an inbound transfer leg). An opening-balance line on a row that has already moved is
refused (`ADMINISTRATION_OPENING_BALANCE_NOT_FIRST`); that row takes its opening stock through an approved
`adjustmentIn` instead (§18.1 A11: P5 under the recommended answer); if adjustments stay in P7, A11 lists this case among the gaps the owner
accepts in writing.

**d. Legacy master data (OD-68).** If lists exist (recommended default: A, the owner sends files and a one-time
versioned load follows, with `go_live_runs` in the first pull request that loads: P1a.2 for units, categories and
items, P1b.1 for suppliers), the precedents are the screens, a reviewed go-live file (class 2), an operator CLI in the
workforce-import shape, or an in-app preview/apply import in the ATM register shape (file SHA-256, per-row outcome,
unique import-row index; OD-68 C, which adds a collection of import runs and their rows, §4.3.1). Recommended: supplier
contacts' phones, e-mails and tax numbers never go into a committed file, because git history keeps it forever,
although Fleet's and IT's earlier go-live files do commit people's data (`apps/api/assets/fleet-go-live/`,
`drivers.json`; `apps/api/assets/it-go-live/mobile-lines-2026-10.json`). IT's newest one keeps people out by design:
"NOBODY IS IN THE FILE" (`apps/api/src/modules/it/go-live/branch-custody-import.ts:22-23`;
`apps/api/assets/it-go-live/branch-custody-2026-11.json`). Under OD-68 A those fields are typed in-app after the load;
a file the operator supplies at run time and never commits fits only the operator-CLI shape.

**e. A change to the name fold.** Master-data rows store `nameKey`, the contracts fold of `name.ar` (PC-13), under
unique indexes such as `ux_name_key` (§2.1, §2.3). A later change to the fold recomputes every stored `nameKey` by a
separately approved operator migration (class 3, §15.3.7), never at boot; its dry run lists the rows whose key changes
and any two live rows that would then share one key, which a person merges or renames before `--write`.

#### 15.3.6 Retention

What exists: the audit trail is never purged (`platform/audit/audit.retention.ts:1-3`); activity logs are purged after
`audit.retention.activityDays` (at least 365, default 730, `platform/audit/audit.settings.ts:9-16`); a dispatched
outbox row is deleted 30 days after its event (`ttl_dispatched_occurredAt`), a pending one never, and
`processed_events` expire after 30 days (`platform/kernel/outbox.model.ts:67`); file categories carry
a `retentionDays` that no job reads (`platform/files/file-category.model.ts:22`). This design adds no delete path for
movements or documents (D-2): nothing is deleted over HTTP, and a draft ends as `cancelled` (§2.1). How long documents
and attachments (quotations, invoices, signed copies) must be kept is a legal and Finance policy: **OD-77** (recommended
default: A, keep everything, `retentionDays: null`; then B once Finance names the periods). If procurement papers and
store papers get different periods, `administration-signed-papers` splits before its first store paper (P5), and
preferably before P3 (§11.2).

#### 15.3.7 Three kinds of data write, and who approves each

| Kind | What | When it runs | Approved by | Rules |
|---|---|---|---|---|
| 1. Boot-safe | index builds (§15.3.2); create-if-missing seeds (counters with a `$max` floor, file categories, templates); the platform's own syncs; managed roles (D-20); repairs that only add | every boot (§15.1) | the pull request's review | Fleet's three rules: nothing deleted, nothing invented, re-running changes nothing (`modules/fleet/fleet.migration.ts:1-12`); duplicate-key tolerant, because seeds run concurrently (RK-28) |
| 2. Go-live loads | OD-63 B's counted opening file; OD-68's master-data load when it comes as a file | once per versioned run key, started by the deploy (IT's precedent: `server.ts:149` and `worker.ts:115` start `startItConsumablesOpeningGoLive`) | the owner, on the file itself, reviewed jointly in its pull request ("reviewed with the owner", `it/go-live/consumables-opening.ts:4`) | rows validated with the screens' schemas; refusal rather than a partial load; the run row written last; audit after commit. Recommended for OD-63 B's counted opening file, where a wrong quantity is the costly mistake (OD-68's master-data load follows IT's steps, which have no such mode): the first deploy only reports what it would load, behind an environment switch, as `INDEX_SYNC_MODE` does for indexes (`infrastructure/config/env.ts:194`), standing in for class 3's dry run |
| 3. Migrations and merges | the supplier merge (§15.3.5 a), IT stores (b), a change to the name fold (e), any backfill or destructive operation | operator CLI only; never at boot, never as a side effect of a feature slice (D-17) | the owner, on the production dry run's output | ADR-031's discipline (§15.3.5) |

No class-3 operation runs against production without the owner's explicit approval of its dry-run output (D-17). The
dry run can only run on the deployed image (`migrate-org-catalog.cli.ts:9-15`), after the pull request that ships the
CLI has merged, so the approval is dated and recorded with the owner's words in the decision log (§16.12), with the
output attached, before `--write`, and the pull request links to it. Recommended operator practice: a database snapshot immediately before
`--write`.

### 15.4 Other modules affected

| Module | What changes | Trigger | Done by |
|---|---|---|---|
| IT | Nothing in P1–P4 beyond PC-13's move of `foldName` (below) (OD-02, recommended default: A now). ADR-024's boundary is the precedent for OD-02 C: a received purchase order writes the receipt movement, whose shape does not change, and on-hand may become Warehouses' number while IT keeps its ledger (`docs/03-decisions/ADR-024-minimal-spare-parts-ledger.md:40-52`); the clause covers spare parts only, not consumables (FR-20). Under OD-02 C or OD-65 B a GRN reaches IT through the reliable `administration.goodsReceipt.posted` event (§8.2), which IT turns into its own receipt movement or asset; PC-1 lands first. IT movements carry internal references (consumables `memoId`, `assetId`; spare parts `orderId`) but no external GRN or PO source (`it/consumables/consumable-movement.model.ts:59-100`, `it/spare-parts/movement.model.ts:9-16`), and IT's receive services rely on route guards, so IT adds both. Vendor validators (`asset.service.ts:116-134`, `license.service.ts:100-104`, `maintenance/order.service.ts:92-103`) switch only with the §15.3.5 a merge. Whether a received device becomes an IT asset is OD-65 (recommended default: A in P5, IT registers devices by hand; B, the event, as a later IT slice). | OD-01, OD-02, OD-65 | IT slices |
| Fleet | Workshop references re-point only with the merge (`fleet/maintenance/maintenance.service.ts:138, 271, 431`, `fleet/maintenance/maintenance.repository.ts:535-558`, go-live imports, `FleetMaintenancePayloadV1.workshopId`). The custody fund, and the parts it buys outside any stock record, stay as they are until OD-66 (recommended default: A for v1, B, planned buys through PR and PO, as the target; never a second petty-cash system). | OD-01, OD-66 | Fleet slices |
| HR | No HR code in P1 (directory reads only). From P2 the module's own pull requests classify each `*name` path they add on a `keep` collection in HR's `employee-name-copies.ts`, reviewed by HR's owner (§15.3.3). P6, under OD-44 (recommended default: A, cancel the leaver's drafts and flag holdings only under OD-15 B; per act (i)): an `hr.employee.exited` subscription that only flags, the IT precedent (`it/it.module.ts:582-608`). The event is in-process and emitted before the employee is saved, carrying `effectiveDate` (`hr/employee-management/employee-actions/employee-action.service.ts:771-780`), so a draft cancellation runs from a daily sweep that reads the directory (status `exited`, effective date on or before the Cairo date), never from the event (RK-05). The cost-center seam (PC-2) if OD-41 C; self-service keys if OD-16 or OD-38 chooses ESS (recommended defaults: A, department focal points, no ESS), in an HR slice that keeps the four ESS declarations in agreement (`modules/hr/ess-grants.spec.ts`). HR notification rules see every cataloged `administration.*` event automatically. | OD-16, OD-38, OD-41, OD-44 | HR + platform |
| Gold, Fleet, IT (web) | Shared web pieces move to `apps/web/src/shared/` in their own pull requests, outside the module, before their first use (§18.1): PC-10 is done (`EGYCASH_LOGO` lives in `@ecms/contracts/egycash-logo`, §11.6.3); PC-11, the export walk and buttons and the company report form (`fleet-report-print.ts`, `fleet-sheet.ts`, `whole-catalog.ts`, `RegisterExportButtons.tsx`), of which the module is the next consumer, before the first client export (§11.7). The `xlsx-writer.ts` and `paper-fonts.ts` moves are the precedent. | the first paper (P2 or P3); the first client export (P2, or P1 on request) | web refactor pull requests |
| Operations, ATM, Automation | Operations and Automation: none. ATM: PC-12 writes its branch-scope rule and its organization-scope check once in `apps/api/src/shared/base/` (§15.2.2); ATM keeps its exported names as thin wrappers over them, and its active-branch loader, so ATM's callers do not change. The Finance seam is not a module-local port in the shape of `operations/treasury-boundary.ts`, whose weaknesses §12.6 lists, but a platform seam, `apps/api/src/platform/finance-handoff/` (directory-seam pattern, conformance spec), built with its first consumer (OD-55; §12.11). ATM seal stock waits for ATM's S-8 (c), seal-stock issuing on its Control & Supplies page, not requested (`docs/12-planning/atm-settlements-phase1.md:146`) (OD-03). Cataloged events become automation triggers once `AUTOMATION_ENABLED` is on. | PC-12, one pull request before P1a.1 | a platform pull request (PC-12) |
| IT, Fleet, ATM (PC-13) | IT's `foldName` moves to `packages/contracts/src/common/`, and IT's three importers and its spec read it from there (§15.2.2); its behavior does not change. Fleet's and ATM's counters keep their copies; moving them onto PC-13's factory is listed with the cross-module findings (`docs/10-reviews/2026-11-administration-design-cross-module-findings.md`, §21), not this design's work. | PC-13, one pull request before P1a.1 | a platform pull request (PC-13) |

### 15.5 Decisions and prerequisites per phase

§16 is the single source for which decision gates which phase (§16.2 for Phase 1, §16.3 for the later phases), and
§18.1's cross-cutting prerequisites table for what else each phase waits for outside the module.

---

## 16. Open business decisions

This register holds every business decision the design waits on, with the questions the other sections raise. **A
recommended default is a proposal, not a rule**. On 2026-11-24 the owner took every recommended default as the working
answer and answered OD-68 B (§16.12); a later answer replaces a default by revision (§22).

### 16.1 How to read the register

- **Phase** (in each heading): the earliest phase whose code needs the answer, or the owner's adoption of the default.
  The phases are §18's: P1a (master data) and P1b (suppliers) make Phase 1; PX-1 (approvals hardening, before P2), PX-2
  (sweep marks, conditional) and PX-3 (CI capacity, before P5) are platform slices; then P2…P9. A heading also names a
  later phase that applies part of the answer.
- **Impact**: what an option changes (data model, keys, lifecycle edges, the sections it touches, risk) and its
  effort: S inside the phase, M an extra slice, L a platform change or data migration.
- **Ids**: OD-01…OD-85. The entries are grouped by subject (§16.5–§16.11), so their numbers do not run in order;
  OD-66 and OD-67 are the ids §0 uses. An entry may hold sub-questions, each with its own options and recommended
  default. Where an entry's sub-questions would reuse option letters, each has an id of its own: OD-28.1…OD-28.4,
  OD-47.1…OD-47.4, OD-60.1, OD-60.2 and OD-62.1.
- **Answers**: by id (for example: موافق على OD-05 كما هو, or another option), a sub-question by its id where it has
  one ("OD-47.2 A"); an answer that names no sub-question adopts the entry's recommended defaults for all of them. Each
  answer is dated and recorded with the owner's words in the decision log (§16.12). An answer that changes a name this
  design fixes (a key, a field, an entity type) is a new revision (§22).

### 16.2 Blocks P1

§0's start gate means this table: Phase 1 code starts once the owner has answered each decision below or adopted its
default. Two more decisions gate the start without shaping code: OD-81 settles, before P1a.1, whether Phase 1 ships
as several pull requests (§19.1), and OD-03 names the item families entered on staging, which the owner's acceptance
needs (§19.10), not the code. OD-80 (a pilot branch or all branches) is needed only before the module's roles are
assigned in production (D-19), not before code. OD-83's default is applied unless the owner objects. Phase 1 has no
export unless the owner asks for one (OD-60.1). A non-recommended answer to a row below re-opens Phase 1 for the parts
it names (§19.2).

| OD | Decision | Recommended default | Phase 1 code it shapes | Phase 1 part |
|---|---|---|---|---|
| OD-01 | supplier registry | C: module-owned; a platform seam later | `administration_suppliers` | P1b |
| OD-04 | who maintains master data | A: central, organization scope | write authority (`assertAdministrationOrgAuthority`) | P1a, P1b |
| OD-05 | master-data codes, barcodes | A: generated `ITM-`/`SUP-`, typed short codes elsewhere; one item per barcode | counters, allocators, indexes | P1a, P1b |
| OD-06 | category depth | A: two levels; new items name the subcategory | categories, item rules | P1a |
| OD-07 | units | A: one base unit per item | unit list, items | P1a |
| OD-08 | decimal quantities | A: integers | quantity types | P1a |
| OD-09 | stock levels | C, starting with A: on the item, compared per warehouse | item schema (the comparison runs from P5) | P1a |
| OD-10 | warehouses | A: several per branch; keeper accountable, from P1a; department reference-only | warehouse schema (who may post: P5) | P1a |
| OD-11 | supplier fields | A: no bank data; papers filed; a repeated tax number warns | supplier schema, papers | P1b |
| OD-12 | supplier status | A: `active`/`inactive` | supplier lifecycle | P1b |
| OD-62 | names and menu | A: «الشئون الإدارية» / Administrative Affairs; tile picture OD-62.1 A, a box | navigation seed, pins, the launcher tile's glyph | P1a |
| OD-64 | workforce reset | A: `keep`; a keeper who no longer resolves is flagged | reset classification (a CI gate, §2.1) | P1a |
| OD-67 | vocabulary | B: the owner's words | labels; the titles of the roles OD-78 seeds, written once, when each role is created (§6.5) | P1a, P1b |
| OD-68 | legacy sources | answered B, typed by hand for now (§16.12; the recommendation was A, port the owner's files) | field set, data load | P1a, P1b |
| OD-76 | file formats, if OD-11 keeps supplier papers | A, formats (i): PDF and images | the supplier-papers category | P1b |
| OD-77 | retention, likewise | A: keep everything (`retentionDays: null`) | the same category | P1b |
| OD-78 | ready-made roles | A: §6.5's bundles as ready-made roles | module seed | P1a, P1b |
| OD-83 | page frame | B: board frame on registers, applied unless the owner objects (the owner's frame in Fleet, ATM, IT, System Administration) | the P1a.W and P1b.W pages | P1a, P1b |

A file category's rules are fixed when `ensure()` first creates it, so a later answer to OD-76 or OD-77 reaches the
supplier-papers category only through an operator `PATCH` (§11.1).

### 16.3 Blocking later phases

This is the gate list from PX-1 onward; §15.5 links to it rather than copying it, and §18.3's exit criteria name only the decisions they depend on. "Answer first"
holds each entry once, at its heading's phase. "Also applied" names entries answered earlier, or needed here only under
one option, that the phase applies in a new place. The §6.6 pairs OD-21 adopts are enforced phase by phase (§18.3).

| Phase | Answer first | Also applied |
|---|---|---|
| PX-1 approvals hardening (before P2) | OD-19, OD-20 | — |
| P2 purchase requests | OD-14, OD-16, OD-17, OD-21, OD-26, OD-28, OD-57, OD-58, OD-60, OD-61, OD-69, OD-71, OD-72, OD-82 | OD-19, OD-20 (P2 ships OD-20 B's stopgaps only if PX-1 is deferred); OD-64 (names on kept records, from P2); OD-76, OD-77 (the request-attachments category, unless OD-11 A filed supplier papers in P1b) |
| P3 RFQs and quotations | OD-22, OD-23, OD-24, OD-25, OD-29, OD-30, OD-31, OD-59, OD-73 | OD-18's thresholds under OD-23 A; OD-60 (the first server export); OD-76, OD-77 (the quotation and signed-paper categories) |
| P4 purchase orders | OD-18, OD-27, OD-56, OD-66 | OD-23 (per-band minimum), OD-26 (PO revisions, under B), OD-29 and OD-30 (document discount, rounding), OD-31, OD-59 (the PO paper), OD-60 |
| PX-3 CI capacity (before P5) | — | — (the CI split is D-18, not an owner decision) |
| P5 receiving and ledger | OD-02, OD-32, OD-33, OD-34, OD-35, OD-36, OD-37, OD-53, OD-63, OD-65, OD-70, OD-74, OD-79, OD-84, OD-85 | OD-09 (the comparison basis), OD-10 (who may post), OD-52 if §18.1 A11 brings adjustments into P5, OD-60 |
| P6 requests and issues | OD-15, OD-38, OD-39, OD-40, OD-41, OD-42, OD-43, OD-44, OD-75 | OD-28.1, OD-28.2 (MR cancellation) |
| P7 transfers, counts, adjustments | OD-45, OD-46, OD-47, OD-48, OD-49, OD-50, OD-51, OD-52 | OD-78 (the count team's found line) |
| P8 invoices and Finance | OD-13, OD-54, OD-55 | OD-60 |
| P9 dashboard and reports | — | OD-13 (supplier KPIs), OD-61 (digests; PX-2 if marks are needed) |

### 16.4 Settled by design or outside this module

D-1…D-22 (§0.3), §13.6 (digits), §14.1 (out-of-reach branches) and §14.8 (Cairo calendar) settle the technical
questions. The two below also follow a precedent; the owner may overturn either:

| Question | Settled as | Precedent |
|---|---|---|
| What `own` means on requests | the requester sees their own PRs and MRs (§7.3) | IT tickets: "a requester always sees their own tickets" (`apps/api/src/modules/it/tickets/ticket.repository.ts:13-15`) |
| Filing a stock document with «الشركة كلها» selected | the user picks the warehouse; the warehouse's branch files the document (§7.5) | Gold: "The key follows the DRAWER's branch, not the operator's" (`apps/api/src/modules/gold/keys/key-handover.service.ts:94-95`). IT: a movement copies its item's store branch (`apps/api/src/modules/it/consumables/consumable-history.ts:231-246`), and a memo is filed in its items' store, with items from two stores refused (`apps/api/src/modules/it/consumables/consumable-issue.service.ts:205-211, 412`). Gold's switcher-based `resolveCreateBranchId` (`apps/api/src/modules/gold/shared/ecms-refs.ts:82-95`) is not used |

Fleet's own cash fund raises further questions. This design keeps that fund unchanged until OD-66 (§0.2), so these
questions belong to their owners and are recorded here so that none is lost. Two others map to entries:
whether insurers, fuel companies and the traffic authority are suppliers is OD-01, and whether licensing fees move to
Administrative Affairs is OD-66.

| Question | Owner | Where it touches this design |
|---|---|---|
| Are dealership invoices supplier invoices to be handed to Finance? | Fleet, with Finance | OD-54, only if OD-66 B routes dealership buys through POs |
| Is a fuel-card top-up a payment to the fuel company or an internal allocation, and must its requester differ from its approver? | Fleet, with Finance | — |
| Which cost center does a vehicle's spend belong to? | Fleet, with Finance | D-CC-3 lets only employees carry a center (OD-41) |
| Does Finance approve the fund's replenishment and settlement, and is «تسوية» a write-off? | Finance | — |
| Who may correct a fund operation, and by what reversal? | Fleet, answered in 2026-11: no reversal entry; «حذف العملية» soft-deletes the operation with a reason under `fleetReceipt.delete`, frees what it claimed, logs the fund before and after and has no restore; a held replenishment is confirmed or cancelled instead (`apps/api/src/modules/fleet/custody/custody-fund-delete.ts:1-29`; `custody-fund-hold.ts:1-9`; `custody-fund.routes.ts:132-138`) | — |

### 16.5 A — Ownership and boundaries

#### OD-01: Supplier registry ownership (P1b)
- **Q** Who owns the supplier list, do IT vendors and Fleet workshops move into it now, and do other external parties
  belong in it? Arabic: من يملك سجل الموردين؟ وهل يُضم إليه موردو التقنية وورش الحركة الآن؟ وهل تدخل فيه شركات التأمين
  وشركات الوقود؟
- **Evidence** IT's plan: "Procurement owns the concept; extracting earlier buys nothing"
  (`docs/12-planning/it-module-design.md:1510`). Fleet workshops are name-only catalog rows
  (`apps/api/src/modules/fleet/catalogs/catalog-item.model.ts:1-3, 18-39`; `packages/contracts/src/modules/fleet.ts:55-56`),
  which maintenance visits cite by `workshopId` (`apps/api/src/modules/fleet/maintenance/maintenance.model.ts:15, 50`).
  Fleet also keeps insurers as a catalog kind (`fleet.ts:68`) and its two fuel companies as a code constant
  (`fleet.ts:3637`); whether they, and the traffic authority, are suppliers is asked below. Fleet's vehicle supply
  contracts «عقود توريد السيارات» name their car suppliers as free text, filtered by distinct name
  (`apps/api/src/modules/fleet/vehicle-contracts/vehicle-contract.model.ts:65, 118`; `vehicle-contract.routes.ts:51-52`).
- **Options** **A** module-owned; IT and Fleet untouched (S; a third copy persists). **B** a platform registry now, with a
  staged migration (L; ADR; delays P1b). **C** module-owned now, a platform lookup seam later, migration only on an
  owner GO (S, then M; §15.3.5).
  - *Other external parties:* **(i)** insurers, fuel companies and the traffic authority stay where Fleet keeps them; a
    later merge stage may bring them in (S). **(ii)** they join the supplier list now (M; they supply no goods to the
    stores, and Fleet's references would re-point, an operator migration under D-17).
  - *Fleet's vehicle suppliers* (free text): **(i)** they stay text in Fleet until a merge stage (S; a
    fourth list, RK-18). **(ii)** the merge maps each distinct name to a registered supplier through a human-named list,
    and Fleet stores the id (M; a Fleet slice and an operator step, §15.3.5 a).
- **Recommendation** C, on the directory-seam pattern (`apps/api/src/platform/directory/index.ts:1-11`); a merge keeps
  ObjectIds (§2.3.6). Other parties: (i). Fleet's vehicle suppliers: (i).

#### OD-02: IT stores and Warehouses (P5)
- **Q** Do IT's two registers stay with IT, merge into Warehouses, or receive Procurement's GRNs? Arabic: هل يبقى
  مخزنا التقنية لديها أم ينتقلان إلى المخازن؟
- **Evidence** IT keeps two registers: spare parts, one organization-wide store with no branch field
  (`apps/api/src/modules/it/spare-parts/part.model.ts:9-16`; `part.repository.ts:9`), and consumables, one store per
  branch: "The branch IS the store" (`apps/api/src/modules/it/consumables/consumable.model.ts:4-9`). ADR-024 hands the
  spare-parts ledger's receipts, and perhaps its on-hand, to Procurement and Warehouses
  (`docs/03-decisions/ADR-024-minimal-spare-parts-ledger.md:15-19, 40-52`); consumables borrowed only its counter rule
  (`consumable.model.ts:14-17`).
- **Options** **A** coexist, each item in one ledger (S). **B** merge; IT reads on-hand through a port (L; a migration
  that keeps «بدل تالف», `apps/api/src/modules/it/consumables/consumable-stock.ts:33-62`). **C** a GRN writes IT's
  `received` movement by reliable event (M; IT-side change).
- **Recommendation** A now, C when Procurement buys for IT (OD-65). By analogy with BD-005's "shared pattern, separate
  entities" (`docs/01-domain/business-decisions.md:100-107`), which was written for cash and gold custody.

#### OD-03: Item families in scope (P1a data entry; no code)
- **Q** Which kinds of goods will the warehouses hold? Arabic: ما أنواع الأصناف التي تديرها المخازن (مكتبية، نظافة،
  ضيافة، أثاث، زي، مطبوعات)؟
- **Evidence** No non-IT stock exists. Fleet keeps a name-only spare-parts catalog (`sparePart`,
  `packages/contracts/src/modules/fleet.ts:58`), recorded on maintenance visits (`sparePartIds`,
  `apps/api/src/modules/fleet/maintenance/maintenance.model.ts:27, 53`), outside any stock. ATM: "Seal stock (c) is not
  requested" (`docs/12-planning/atm-settlements-phase1.md:146`).
- **Options** **A** the owner lists families; categories follow (no code). **B** an open list (S; sprawl). **C** office
  and cleaning only (S; later families need categories).
- **Recommendation** A. ATM seals and vehicle parts wait for ATM's S-8 (c), seal stock, which ATM's plan records as not
  requested (`docs/12-planning/atm-settlements-phase1.md:146`), and OD-66; IT's families stay in IT's ledgers
  (OD-02 A).

#### OD-04: Who maintains master data (P1a, P1b)
- **Q** Who maintains items, categories, units and suppliers: a central team or each branch's keeper? Arabic: من
  يعرّف الأصناف والموردين: جهة مركزية أم أمين مخزن كل فرع؟
- **Evidence** No delegate passes an organization-scope check such as `assertAtmSettingsManager`
  (`apps/api/src/modules/atm/shared/settings-authority.ts:12-20`), because a delegated grant is department or branch
  scope, never organization (`apps/api/src/platform/rbac/rbac.service.ts:304-313`). Per-branch master rows are the
  ADR-031 lesson (RK-12).
- **Options** **A** central: item, catalog and supplier write keys at organization scope, checked by
  `assertAdministrationOrgAuthority` (S; one taxonomy). **B** branch keepers (S–M; duplicates; a new owning-branch field
  on every master collection, §2.3, checked with `keyReachesBranch`; a merge tool later). **C** central, branches
  request new items (M; a request queue). Under every option, `own`, `section` and `department` grants never write
  master data (§6.7).
- **Recommendation** A (§6.7), the ATM settings-authority precedent.

#### OD-65: IT goods bought through Procurement (P5)
- **Q** Which IT purchases become stock, and does a received device become an IT asset? Arabic: ما الذي يدخل المخازن
  من مشتريات التقنية؟ وهل يُسجَّل الجهاز أصلًا عند استلامه؟
- **Evidence** RAM and disks are IT consumable types (`apps/api/src/modules/it/go-live/consumable-type-defaults.ts:36-48`);
  a device is one `it_assets` row with custody intervals (`apps/api/src/modules/it/assets/assignment.model.ts:87-95`).
- **Options** **A** IT's GRN lines post no stock; IT registers devices by hand (S; double entry). **B** a reliable GRN
  event IT turns into assets or receipts (M; IT-side, idempotent by GRN line). **C** devices stocked until issued
  (rejected: a second count of registered devices).
- **Recommendation** A in P5, B as a later IT slice: IT owns devices and their custody (ADR-021), so no second custody
  chain exists (§4.4).

#### OD-66: Fleet spend and Procurement (P4)
- **Q** Which Fleet purchases go through Procurement, are vehicle parts stock, who owns Fleet's cash fund, and do
  licensing fees move to Administrative Affairs? Arabic: ما مشتريات الحركة التي تمر بالمشتريات؟ وهل قطع الغيار أصناف
  مخزنية؟ ومن يملك عهدتها النقدية؟ وهل تنتقل رسوم الترخيص إلى الشئون الإدارية؟
- **Evidence** Fleet runs one imprest fund (`apps/api/src/modules/fleet/custody/custody-fund.service.ts:93`); tires and
  «صيانة» are receipts from it (`apps/api/src/modules/fleet/custody/custody-dashboard.spec.ts:3-5`), outside any stock or
  purchase record. Fleet's parts are a name-only catalog (`packages/contracts/src/modules/fleet.ts:58`) recorded on visits
  (`apps/api/src/modules/fleet/maintenance/maintenance.model.ts:27`). Fleet also records the cars it buys as vehicle
  supply contracts «عقود توريد السيارات», outside any request, approval or PO: a free-text supplier, makes and
  counts with unit prices, a deadline and deliveries
  (`apps/api/src/modules/fleet/vehicle-contracts/vehicle-contract.model.ts:1-11`).
- **Options** **A** Fleet unchanged; parts not stock (S; consumption invisible). **B** planned buys above an owner
  threshold go PR → PO; emergencies stay on the fund (S; policy). **C** parts become stock issued to vehicles (L; a new
  issue target, and Fleet's parts catalog reconciled into items with its ObjectIds kept).
  - *Licensing fees:* **(i)** they stay with Fleet (S; fees paid to an authority are not purchases). **(ii)** they move
    to Administrative Affairs (M; outside this design's scope, §0.1).
  - *Vehicle supply contracts:* **(i)** they stay Fleet's register (S; cars never enter stock, and the supplier stays
    free text, RK-18). **(ii)** vehicle purchases go PR → PO, as non-stock lines (OD-14), to a registered supplier (L;
    Fleet's contracts and deliveries re-pointed by an operator migration under D-17).
- **Recommendation** A for v1, B as the target; never a second petty-cash system. Licensing fees: (i). Vehicle supply
  contracts: (i).

#### OD-69: Organization-wide acts, delegation and override (P2)
- **Q** Which acts are held only organization-wide, may any approve key never be delegated, and may `approval.override`
  decide administration approvals, and on which bands? Arabic: ما الصلاحيات المقصورة على مستوى الشركة؟ وهل من اعتماد
  لا يجوز تفويضه؟ وهل يجوز الاعتماد بصلاحية التجاوز، وفي أي الشرائح؟
- **Evidence** Every key held at department scope or wider is delegable within its reach, and no key, break-glass
  included, is marked non-delegable (`apps/api/src/platform/rbac/delegation.service.ts:71-72, 219-240`); keys held at
  `own` or `section` scope cover no Unit (`apps/api/src/shared/types/index.ts:163-164`). An `organization` rung is never
  a delegate's (`apps/api/src/platform/approvals/approver-level.ts:104-105`). This entry answers RK-26.
- **Options** **A** §6.7's organization-scope list; top PO bands and write-offs on `organization` rungs (S). **B** also
  refuse delegates on named approve keys (M; a check per key). **C** split keys (M; the key list changes;
  `rbacService.grantAlongside` can give the old key's holders the new keys once, roles and delegated grants alike, in a
  run-keyed go-live step, IT's precedent `apps/api/src/modules/it/go-live/screen-grants.ts:1-40`; a key split off to
  keep it from delegates is left out of that copy).
  - *Override* (may `approval.override` decide administration approvals, and on which bands?): **(i)** yes, on any band
    within its own reach, recorded as `overriddenWith` and bound by §6.6 (S; §6.4). **(ii)** override never decides an
    administration type (S). **(iii)** override only below a named band (M; a check per band).
- **Recommendation** A; override (i): yes, within its own reach, recorded as `overriddenWith`, bound by §6.6.

### 16.6 B — Master data

#### OD-05: Master-data codes and barcodes (P1a, P1b)
- **Q** Are codes for items, suppliers, warehouses, categories and units generated or typed, and may two items share a
  barcode? Arabic: هل يولّد النظام الأكواد أم يكتبها المستخدم؟ وهل يجوز أن يشترك صنفان في باركود واحد؟
- **Evidence** IT's `CON-{seq:5}` codes are global, permanent and never reused
  (`apps/api/src/modules/it/consumables/consumable-number.ts:1-19`); org units take typed codes
  (`packages/contracts/src/platform/organization.ts:52-55`).
- **Options** **A** generated `ITM-{seq:5}` and `SUP-{seq:5}`; typed short codes for the rest; an optional barcode (S).
  **B** all generated (S; a counter per kind). **C** all typed (S; only with OD-68's coded lists; no counter until P2).
  - *Barcodes:* **(i)** unique among live items, so a scan resolves to one row (S; `ux_barcode`, §2.3.4). **(ii)** two
    items may share one (S; a scan offers a choice).
- **Recommendation** A; legacy codes kept beside; barcodes by keyboard wedge
  (`apps/web/src/modules/it/pages/AssetScanPage.tsx:1-10`). Barcodes: (i).

#### OD-06: Category depth (P1a)
- **Q** Two classification levels or an open tree, and which level does an item name? Arabic: هل التصنيف مستويان
  (رئيسي وفرعي) أم شجرة مفتوحة؟ وبأي مستوى يرتبط الصنف؟
- **Evidence** The owner's request lists «Category / Subcategory» among an item's fields. No open tree exists in ECMS:
  org units are a fixed three-level hierarchy (`apps/api/src/platform/organization/shared/org-unit.ts:1-3`); IT asset
  categories are flat by owner decision (`docs/12-planning/it-module-design.md:1438`); cost centers forbid a parent (D-CC-4,
  `apps/api/src/platform/organization/cost-centers/cost-center-guards.spec.ts:69-74`); Fleet catalogs are flat kind and
  name rows (`apps/api/src/modules/fleet/catalogs/catalog-item.model.ts:18-39`).
- **Options** **A** two levels (S). **B** n levels with a path (M; subtree filters; the org-unit `path` shape,
  `org-unit.ts:29-36`). **C** flat (S; no grouping).
  - *The item's level:* **(i)** the subcategory whenever its category has one, for new items and edits; an item whose
    category later gains its first subcategory keeps its category until it is next edited, so adding a level
    invalidates no item (S; §2.3.3). **(ii)** any level (S; reports group unevenly).
- **Recommendation** A; the item's level (i).

#### OD-07: Units of measure (P1a)
- **Q** One unit per item, or purchase and issue units with a factor (a box of 12)? Arabic: هل للصنف وحدة واحدة، أم
  وحدة شراء ووحدة صرف بمعامل تحويل؟
- **Evidence** IT units are free text (`apps/api/src/modules/it/consumables/consumable.model.ts:28-29`); no conversion
  exists anywhere.
- **Options** **A** one base unit from a managed list (S). **B** A plus a purchase unit and factor on PO and GRN lines (M,
  additive). **C** a conversion table (L).
- **Recommendation** A; B can follow without migration.

#### OD-08: Decimal quantities (P1a)
- **Q** Whole numbers of the base unit, or fractions for kg, m and L? Arabic: هل الكميات أعداد صحيحة فقط، أم يُسمح
  بالكسور للكيلو والمتر واللتر؟
- **Evidence** Every counted stock quantity in ECMS is an integer
  (`packages/contracts/src/modules/it.ts:2100, 2179, 2926`). The one decimal measure, Gold's gram weights, is an
  unconstrained float
  (`apps/api/src/modules/gold/bars/bar.model.ts:74`; `packages/contracts/src/modules/gold.ts:409`), printed to two
  decimals (`apps/web/src/modules/gold/lib/gold-print.ts:253-254`). Mongo `$round` rounds half to even
  (`apps/api/src/modules/fleet/custody/custody-memo-totals.ts:19-26`).
- **Options** **A** integers; small base units where needed (S). **B** decimals per unit as scaled integers (M; every
  rule and report scales). **C** floats (rejected: drift, as Gold's weights show).
- **Recommendation** A.

#### OD-09: Minimum, reorder and maximum levels (P1a; the comparison basis at P5)
- **Q** Are stock levels set per item, or per item in each warehouse, and which quantity is an item-level threshold
  compared with? Arabic: هل تُحدَّد حدود الطلب على الصنف عمومًا أم لكل مخزن؟ وبأي رصيد تُقارَن: رصيد كل مخزن أم
  رصيد الشركة كلها؟
- **Evidence** IT's `minQty` is "a reorder hint, never a block"
  (`apps/api/src/modules/it/consumables/consumable-stock.ts:94-99`), and it sits on a per-branch row, so IT compares it
  per store (`apps/api/src/modules/it/consumables/consumable.model.ts:4-9`). Settings are organization
  scope only (§15.1) and hold no per-item values.
- **Options** **A** on the item, min ≤ reorder ≤ max (S). **B** per item × warehouse (M; a threshold record from P5, a
  new collection, §2.2; never the balance projection). **C** A now, a per-warehouse override later (S, additive).
  - *Comparison basis* (under A or C's item-level values): **1** each warehouse's on hand (S; one level suits stores of
    one size, so a minimum of 100 flags every small store until C's override exists). **2** the organization-wide
    total (S; hides a stock-out in one store). **3** the per-warehouse value, by construction, under B or C's override
    (M). How often an alert repeats and who receives it are OD-61.
- **Recommendation** C, starting with A; basis 1, IT's per-store reading (§2.3.4).

#### OD-10: Warehouses (P1a; who may post at P5)
- **Q** How many warehouses per branch, of which types, under which department, may only the named keeper post, and is
  the department a write axis? Arabic: كم مخزنًا في الفرع وما أنواعها وتبعيتها؟ وهل يقتصر التسجيل على أمين المخزن؟
- **Evidence** No warehouse scope exists (`packages/contracts/src/common/index.ts:105-125`). A department delegate whose
  grant reaches several units reads a whole branch of a branch-only collection
  (`apps/api/src/shared/base/org-scope-match.ts:93-97`). A home department or section grant reads organization-wide on a
  branch-only collection unless the repository fails closed (`apps/api/src/shared/base/base.repository.ts:248-252`;
  `org-scope-match.ts:79-86, 107-111`): §7.2, D-10.
- **Options** **A** several per branch, typed `main`, `branch`, `sub` (+ `quarantine` under OD-34 B); an optional
  department, reference-only (§7.2); the keeper for accountability; any key holder in reach posts; a moved store is a new
  warehouse, because the ledger never re-files rows (§2.4.1) (S). **B** keeper-only posting (M; every posting checks the
  user against the named keeper, and a cover rule is needed for the keeper's leave). **C** one per branch (S; no
  sub-stores).
  - *The department as a write axis:* **(i)** reference-only; writes check `keyReachesBranch` (S). **(ii)** a write
    axis: writes use `keyCoversUnit`, so a home-only department holder writes the warehouses of their own department
    (S–M; §19.2).
  - *When the keeper is recorded:* **(i)** from P1a, as the owner's request lists
    «Warehouse manager / responsible person» in warehouse master data (S–M; Phase 1 then also carries OD-64's reset
    classification and the employee search, §19.2). **(ii)** from P5, when receiving starts (S; until then a
    warehouse names no person).
- **Recommendation** A; department (i); keeper (i), as the request asks.

#### OD-11: Supplier fields (P1b)
- **Q** What does a supplier record hold, are its papers filed, is bank data stored, and is a repeated tax registration
  number refused? Arabic: ما بيانات المورد المطلوبة؟ وهل نحفظ صور مستنداته وحسابه البنكي؟ وهل يُرفض تكرار رقم التسجيل
  الضريبي؟
- **Evidence** No counterparty model holds tax or bank data: an IT vendor keeps name, code, phone, email, address,
  services and contacts (`apps/api/src/modules/it/vendors/vendor.model.ts:15-22`), and a Fleet workshop a name
  (`apps/api/src/modules/fleet/catalogs/catalog-item.model.ts:18-39`). Only the Organization singleton stores the
  company's own `taxNumber` and `commercialRegistry` (`apps/api/src/platform/organization/organization.model.ts:11-12`);
  §2.3.6 gives the supplier the same names, `taxNumber` and `commercialRegistry`. Payroll contracts reject `iban`
  (`packages/contracts/src/modules/hr-payroll.spec.ts:440-445`); a revealed secret follows ADR-034.
- **Options** **A** identity, contacts, `taxNumber`, `commercialRegistry`, `vatStatus` (its values arrive
  with OD-29), `paymentTerms` (free text until OD-29); papers in `administration-supplier-documents`; no bank data (S).
  **B** A plus a sealed account, an audited reveal and its key (M; ADR-034; one more permission key, the reveal).
  **C** plain bank data (rejected).
  - *A repeated tax registration number:* **(i)** a warning, never a block (S; a supplier's branches can be separate
    records). **(ii)** refused by a unique index (S; one record per legal entity).
- **Recommendation** A; B only if OD-54 needs payee data. Repeats: (i), as OD-58 treats a repeated delivery-note number.

#### OD-12: Supplier status (P1b)
- **Q** Is a supplier usable once recorded or after approval, and is there a blocked list? Arabic: هل يُستخدم المورد
  فور تسجيله أم بعد اعتماده؟ وهل توجد قائمة محظورين؟
- **Evidence** IT vendors are active or inactive, never deleted (`apps/api/src/modules/it/vendors/vendor.routes.ts:23-58`).
- **Options** **A** `active`/`inactive` (S). **B** approval before first use (M; a request type and key). **C** A plus
  `blocked` with a reason, which RFQs and POs refuse (S; a status whose absence reads as active, §2.3.6).
- **Recommendation** A, the IT vendor precedent; C if a blacklist exists.

#### OD-13: Supplier evaluation (P8)
- **Q** How are suppliers rated? Arabic: كيف يُقيَّم أداء المورد؟
- **Evidence** No rating exists. Reports derive and store nothing: "Nothing here is stored"
  (`apps/api/src/modules/fleet/custody/custody-ledger.ts:3`); history reads through `ix_supplier_received`
  (§2.5).
- **Options** **A** derived on-time and rejection shares (S). **B** manual ratings (M; a form and a collection). **C**
  both (M).
- **Recommendation** A, the derived-report precedent.

#### OD-14: Non-stock lines on purchase requests (P2)
- **Q** May a PR ask for services or uncataloged items? Arabic: هل يجوز طلب خدمة أو صنف غير مُعرَّف في دليل الأصناف؟
- **Evidence** Every movement names an `itemId` (§2.4.1). A non-stock flag is absence-safe (§2.3.4), as Fleet's optional
  `licenseExpenseKind` reads an absent value as "both"
  (`apps/api/src/modules/fleet/catalogs/catalog-item.model.ts:25-29`).
- **Options** **A** cataloged items only (S; new items wait). **B** free-text lines (S; spend per item lost). **C** a
  non-stock kind on items (S, additive).
- **Recommendation** C.

#### OD-15: Durable items issued to a person (P6)
- **Q** Must an employee return a durable item (furniture, a tool, a uniform) issued to them? Arabic: هل يلتزم الموظف
  بردّ الأصناف المعمّرة المصروفة له (أثاث، عُدد، زي)؟
- **Evidence** IT keeps durables as custody (ADR-021); consumables are "used up, not handed back"
  (`apps/api/src/modules/it/consumables/consumable-memo.model.ts:4-8`); «عهدة» already has three meanings (§0.4).
- **Options** **A** every issue is consumption (S). **B** a returnable flag; holdings flagged on exit (M–L; a holdings
  ledger). **C** registered assets, a later module (L).
- **Recommendation** A, IT's consumables rule; under B the term comes from OD-67.

#### OD-67: Business vocabulary (P1a, P1b)
- **Q** Which words does the company use for the supplier, the papers and the roles? Arabic: ما المسميات المعتمدة:
  المورد، إذن الاستلام أو الإضافة، إذن الصرف، محضر الجرد، أمين المخزن؟
- **Evidence** IT's consumables words exist (`apps/web/src/platform/localization/i18n.ts:26515-26603`), and so does
  «جرد»: Gold's «جرد الدرج» and «محضر جرد درج» (`i18n.ts:29615`; `apps/web/src/modules/gold/lib/gold-print.ts:236, 306`)
  and ATM's «محضر جرد ماكينة الصراف الآلى» (`apps/web/src/modules/atm/lib/papers/settlement-paper-wording.ts:11, 47`).
  «جرد» is reused (§0.4); only the count document's name is open. "Vendor" is the word of IT's code and
  English UI ("IT Vendors", `apps/api/src/seed-navigation.ts:1008`; "Add vendor", `i18n.ts:9596`); "supplier" appears
  in Fleet's fuel label (`i18n.ts:5712`) and an IT page subtitle (`:9594`); Arabic uses «مورد» for both
  (`i18n.ts:21750, 25213`). The business validates terms (`docs/01-domain/ubiquitous-language.md:11-22`).
- **Options** **A** §0.4's candidates (S). **B** the company's words, from its forms (S; OD-68). **C** IT's words where
  they overlap (S; «توريد» for a receipt).
- **Recommendation** B, A as fallback; identifiers unchanged.

#### OD-68: Legacy sources (P1a, P1b: field set and data load)
- **Q** Is there a legacy system, Excel item or supplier lists, or paper forms to follow? Arabic: هل توجد نظم أو قوائم
  Excel أو نماذج ورقية قديمة نلتزم بها؟
- **Evidence** IT's opening stock came from the owner's count by a versioned go-live step
  (`apps/api/src/modules/it/go-live/consumables-opening.ts:1-2, 77-78`); Fleet came from a legacy repository
  (`docs/12-planning/fleet-module-design.md:3-11`).
- **Options** **A** the owner sends files; fields follow; a one-time versioned load (S–M; `administration_go_live_runs`
  comes with the first Phase 1 pull request that loads a file: P1a.2 for units, categories and items, P1b.1 for
  suppliers, §19.8). **B** typed by hand (S; slow go-live). **C** an in-app import
  with preview (M; ATM's register import keeps a run collection, one more collection here; IT's asset upload and ATM's
  machine sync keep none: a hash-checked apply of the previewed file, §4.3.1).
- **Recommendation** A.
- **Answer** B for now (2026-11-24, §16.12): master data is typed in on the screens; a load from files later is its own
  change (A or C).

#### OD-70: Retiring an item or warehouse that holds stock (P5)
- **Q** What does retiring an item or warehouse mean while stock remains, and which acts does a retired row refuse?
  Arabic: ماذا يعني إيقاف صنف أو مخزن ما زال به رصيد؟
- **Evidence** IT's retired item refuses receipts and issues (`REFUSED_WHEN_INACTIVE`,
  `apps/api/src/modules/it/consumables/consumable.repository.ts:21-25`) but may still be scrapped, and returns are taken
  back into it (`apps/api/src/modules/it/consumables/consumable.service.ts:333-357`).
- **Options** **A** a per-kind refusal map (`REFUSED_WHEN_INACTIVE`, §2.4.4): a retired item takes no new purchase or
  receipt lines and refuses only `goodsReceipt` and `openingBalance` legs; outflows, returns, write-offs, count postings
  and the legs of a transfer already dispatched pass, so its stock leaves until zero (S). **B** retirement refused while
  stock, transit or an open document remains (S; the checkers of §3.6). **C** write the rest off (rejected).
- **Recommendation** A for items, after IT's map but wider, so no document is stranded; B for warehouses (§2.3.5).

### 16.7 C — Procurement policy

#### OD-16: Who raises a purchase request (P2)
- **Q** Who may raise a PR (any employee, department focal points, or procurement), and for another department?
  Arabic: من يحق له إنشاء طلب شراء؟ وهل يجوز الطلب نيابة عن إدارة أخرى؟
- **Evidence** ESS keys are "Asking, never deciding" (`apps/api/src/modules/hr/employee-loans/ess-grants.ts:19-35`); the
  ESS set is pinned (`apps/api/src/modules/hr/ess-grants.spec.ts:42-48`). Leave refuses an account with no employee
  record (`apps/api/src/modules/hr/leave-management/leave-requests/leave-request.service.ts:85-90`).
- **Options** **A** focal points with department-scope `administrationPurchaseRequest.create` (S; section focal points
  need a new `sectionId` field on the PR, §2.5, §7.3). **B** every employee via ESS (S; the pinned set and volume
  grow; an HR slice). **C** procurement only (S; needs arrive outside ECMS).
- **Recommendation** A; requesters are placed employees; no filing for another department.

#### OD-17: Purchase-request approval (P2)
- **Q** Who approves a PR, whose Unit picks the chain, and may an approver lower a quantity? Arabic: من يعتمد طلب
  الشراء: مدير الإدارة الطالبة أم سلسلة الاعتمادات؟ وهل يجوز للمعتمِد تخفيض الكمية؟
- **Evidence** Chains are picked by type × (department catalog, branch)
  (`apps/api/src/platform/approvals/approval-chain.ts:41-56`); requisitions decide by relationship
  (`apps/api/src/modules/hr/recruitment/job-requisitions/job-requisition.service.ts:236-262`). For an edit, a requisition
  goes back for approval when the quantity rises, never when it falls
  (`apps/api/src/modules/hr/recruitment/job-requisitions/job-requisition-rules.ts:95-107`).
- **Options** **A** `administration.purchaseRequest` at the requester's Unit; admins set rungs (S). **B** the manager by
  relationship, then procurement (M; custom steps). **C** by value (M; needs prices and OD-18).
  - *Lowering a quantity:* **(i)** no; the approver rejects or returns the PR (S). **(ii)** lower, never raise, the cut
    recorded as the line's `cancelledQty`, no new field (S; the MR rule, §5.8, §2.5).
- **Recommendation** A, as leave does: the PR approves the need, the PO the spend. Lowering: (ii), as OD-39 A for MRs.

#### OD-18: Purchase-order value bands (P4; P3 under OD-23 A)
- **Q** Does PO approval depend on value, with which thresholds and approvers, keyed on what, organization-wide or per
  branch, edited by whom, and how does an over-receipt tolerance meet the band? Arabic: هل يختلف اعتماد أمر الشراء حسب
  قيمته؟ وما الحدود ومن يعتمد كل شريحة؟ وعلى أي قيمة تُحسب الشريحة؟
- **Evidence** The engine has no amount field (`apps/api/src/platform/approvals/workflow.model.ts:12-29`); automation
  may never own entity state (`docs/03-decisions/ADR-018-automation-engine.md:38`). A chain row is scoped by branch and
  department catalog (`apps/api/src/platform/approvals/workflow.model.ts:21-26`), while module settings are organization
  scope only (§15.1).
- **Options** **A** `administration.purchaseOrder.band<N>`, thresholds in a setting under
  `administrationProcurementPolicy.manage` (S). Any organization-scope `setting.edit` holder can also rewrite the
  thresholds through `PATCH /api/v1/platform/settings/values`, with only a `platform/setting` audit row
  (`apps/api/src/platform/settings/settings.routes.ts:19-25`; §6.7); whether to close that bypass is a sub-question
  below. **B** an amount condition in the engine (L; ADR). **C** one chain for all POs (S).
  - *Basis:* **1** the PO total at submission, plus a derived split-purchase report: POs to one supplier in a period,
    or from one PR, whose sum crosses a higher band (S). **2** the total of the PR lines the PO claims (M; PRs would
    carry price estimates). **3** a cumulative total per supplier and period (M; a per-supplier-period counter written
    in the same transaction, or two POs submitted at once both stay under the band: write skew).
  - *Tolerance* (only if OD-32 allows one): **(i)** capped so the received value stays inside the PO's approved band
    (S; it bounds the GRN claim, §4.3.2). **(ii)** receipts beyond the band need the next band's approval (M; an
    override act and one more key).
  - *Scope of the thresholds:* **(i)** organization-wide (S; organization-scope settings, so
    `administrationProcurementPolicy.manage` is checked at organization scope, §6.7; the chains behind each band can
    still differ per branch). **(ii)** per branch (M; a module-owned policy record, a new collection).
  - *The settings bypass* (holders of the platform `setting.edit` key rewriting the thresholds through the generic
    settings `PATCH`): **(i)** closed: the thresholds live in a module-owned policy record, or the platform's setting
    declarations gain an owning key that the generic `PATCH` also requires (M for the record, a new collection; L for
    the owning key, a platform change; §6.7).
    **(ii)** accepted: the declaration's Zod schema carries every domain check, the generic settings screen shows the keys
    with no field and a link to the policy page (`MANAGED_ELSEWHERE`, a System Administration web list,
    `apps/web/src/modules/system-admin/settings/lib/settings-catalog.ts:132-164`), and the audit shows only
    `platform/setting` (S; §6.7's mitigations; the `PATCH` stays open). The risk is RK-32 (§17).
- **Recommendation** A; basis 1; tolerance (i); thresholds organization-wide; the bypass (i), a module-owned
  policy record or an owning key. The band is stamped at submission, so a threshold edit never re-routes an in-flight
  PO (§6.4).

#### OD-19: No chain configured (PX-1, before P2)
- **Q** With no chain, or no staffed rung, may a document still pass? Arabic: إذا لم تُضبط سلسلة اعتماد، هل يُعتمد
  المستند تلقائيًا أم يُمنع إرساله؟
- **Evidence** No chain → approved: "A chain with NO steps … leaves the request approved. That is a policy"
  (`apps/api/src/platform/approvals/approval.service.ts:100-108`). A chain whose rungs are all unstaffed also reads
  approved in the engine, which steps over unstaffed rungs (`apps/api/src/platform/approvals/approval-chain.ts:74-81`;
  `apps/api/src/platform/approvals/approval-trail.ts:59-65`). A host that enters the engine on `steps.length > 0`, as
  leave does (`apps/api/src/modules/hr/leave-management/leave-requests/leave-request.service.ts:293-300`), is then left
  in `pendingApproval` where nobody can decide (`approval.service.ts:164-165`; §15.2.1 R2).
- **Options** **A** refuse submission when no active chain applies or no rung is staffed
  (`chain.steps.some((s) => s.staffed)`); the live rung is also checked at submission for an approver other than the
  requester (its current approvers minus the requester), and later rungs are re-checked after each decision, a
  document left with nobody to decide being flagged as stuck (S; §4.1, §5.2, §6.4 item 5). **B** auto-approve (S;
  spend risk; already the engine's reading of both cases, but it needs edges §5 does not draw: `draft → approved` with
  the claims taken at submission, and a submission that posts for counts and adjustments). **C** a fixed fallback rule
  (S).
- **Recommendation** A.

#### OD-20: Approval-engine hardening (PX-1, before P2)
- **Q** Is the engine fixed before money approvals rely on it, and are temporary deputies needed? Arabic: هل نُصلح
  محرك الاعتماد قبل اعتماد المال؟ وهل نحتاج معتمِدًا بديلًا؟
- **Evidence** §15.2.1: chains are not pinned (R1); a chain with no staffed rung reads approved (R2, OD-19); expired
  assignments decide (`apps/api/src/platform/approvals/approver-lookup.ts:107`, R3); override ignores scope
  (`apps/api/src/platform/approvals/approval.service.ts:179`, R4); the engine audits before the host commits
  (`apps/api/src/platform/approvals/approval.service.ts:202-221`, R5); accounts that are not `active` count as
  approvers (`apps/api/src/platform/approvals/approver-lookup.ts:23-75`, R8); a chain may name any registered key, and
  a chain save carries no client version (`apps/api/src/platform/approvals/approval.service.ts:253-271`, R9).
- **Options** **A** a platform slice first: PX-1 covers R1–R5 plus R8 (inactive approvers) and R9 (any registered key;
  no client version) (L; a new platform ADR, "Money approvals on the platform engine", §20; R8 and R9 widen §18.3.1's
  exit criteria, one test per defect). The per-request pin lives in the host's `approvalWorkflowId` and
  `approvalChainShape`, and the engine, which stays stateless, is handed the pinned chain by the host (the proposed
  PX-1 shape, settled in its ADR, §20); the module adds no checks of its own for R1, R3 or R4. **B** module workarounds
  before P2 (M; duplicated logic: three stopgaps ship in P2, and only under B: R1's pin compare, refused with
  `ADMINISTRATION_APPROVAL_CHAIN_CHANGED`, R3's exact-level check and R4's override reach; §15.2.1's stopgap column,
  §6.4 item 4). **C** as is (S; risk on money, accepted in writing).
- **Recommendation** A; deputies as time-bound assignments after the R3 fix; chain edits never move in-flight
  documents.

#### OD-21: Separation of duties (P2)
- **Q** Which acts must different people do? Arabic: ما المهام التي يجب أن يقوم بها أشخاص مختلفون؟
- **Evidence** "One key held by one person is not a two-person rule" (`apps/api/src/modules/hr/hr.module.ts:955-956`);
  the engine has no requester or two-rung rule (`apps/api/src/platform/approvals/approval.service.ts:150-224`). A run's
  freezer may not approve it (`apps/api/src/modules/hr/payroll/runs/payroll-run.service.ts:207-209`).
- **Options** **A** §6.6's A pairs: A1, the requester, creator and submitter never decide any rung of any
  administration type (the widening of the requester rule to creators and submitters follows the loans precedent); A2,
  a PO's approver never posts its GRN; A3, a counter never approves the variance (S). **B** A plus §6.6's B pairs: B1,
  one decider per round; B2, dispatcher ≠ receiver; B3, awarder ≠ PO approver; B4, GRN poster ≠ invoice hand-over (S
  each; a small branch may need a higher rung or an override for B1). **C** requester ≠ approver only (S; the floor
  §5.2 keeps under every option).
  - *Further pairs, each decided alone:* receiver ≠ resolver of a transfer shortage (recommended default: enforce,
    OD-47.2 A); opening-balance drafter ≠ poster (recommended default: enforce, OD-63 A); invoice recorder ≠ hand-over
    actor (candidate; recommended default: enforce, or one person types and releases the payable, OD-54, §12.4); buyer
    (the PO's creator or issuer) ≠ GRN poster (candidate; recommended default: not enforced, since A2 already keeps the
    PO's approvers off the GRN); quotation recorder ≠ awarder (candidate; recommended default: not enforced, since B3
    keeps the awarder off the PO); supplier maintainer or policy setter ≠ awarder or PO approver (recommended default:
    separate bundles only, §6.5); PR requester ≠ the PO's approver (recommended default: not enforced, because the PR
    chain already separated the need from its requester).
- **Recommendation** B, with the further pairs as listed (§6.6).

#### OD-22: Central or branch buying (P3)
- **Q** Does one central unit buy for every branch, or each branch for itself; whose chain approves the spend; and may
  goods be received into a store other than the one the PO line names? Arabic: هل الشراء مركزي لكل الفروع أم يشتري كل
  فرع لنفسه؟ وهل يجوز الاستلام في مخزن غير المحدد في أمر الشراء؟
- **Evidence** No ECMS module runs a purchase cycle (request, quotation, approval, order). Fleet records the cars it
  buys as vehicle supply contracts, organization-wide (no branch on the contract): a free-text supplier, lines of make ×
  count × unit price, a deadline and deliveries per line, entered after the fact with no request or approval
  (`apps/api/src/modules/fleet/vehicle-contracts/vehicle-contract.model.ts:1-11, 57-69`). Fleet's one fund, which pays
  for every vehicle (`apps/api/src/modules/fleet/custody/custody-fund.service.ts:93`), is the nearest analogy for
  central buying. §7.1
  assumes RFQs and POs are scoped by the purchasing branch.
- **Options** **A** central, organization-scope buyers; PO lines name delivery warehouses (S). **B** per branch (S; no
  consolidation). **C** central plus local buying under a threshold (M; two paths).
  - *Whose chain approves the spend:* **(i)** the purchasing unit's, because one PO may consolidate several
    departments' lines (S; §7.5, OD-25). **(ii)** the requesting department's (S; one department per PO).
  - *Delivery redirection:* **(i)** refused: goods are received where ordered, then transferred (S; the claim checks
    the line's `deliveryWarehouseId`, §2.6). **(ii)** allowed with a reason (M; the claim filter and the keeper's queue
    change).
- **Recommendation** A, unless branches buy locally today; spend chain (i); redirection (i).

#### OD-23: Quotation rules (P3)
- **Q** How many quotations, when is one source acceptable, how long is a quotation valid, and may a supplier withdraw
  and quote again? Arabic: كم عرض سعر مطلوب، ومتى يُقبل مورد وحيد، وما مدة صلاحية العرض؟ وهل يجوز للمورد سحب عرضه
  وتقديم غيره؟
- **Evidence** No ECMS rule counts quotations. `expired` derives from `validUntil` (§5.5). PR and RFQ lines
  carry no price (§2.5), so a value exists only once quotations are in. `ux_rfq_supplier` keeps one live quotation per
  supplier per RFQ, and a withdrawn one frees its slot (§2.5).
- **Options** **A** a minimum per value band, judged at award on the awarded total, and a written reason when fewer
  valid quotations came back (M; `administrationProcurementPolicy.manage`, its page and OD-18's thresholds move from P4
  to P3, so OD-18's thresholds are answered before P3, §18.2). **B** always three (S; slows small buys). **C** no rule
  (S; audit risk). **D** a flat minimum at issue until P4's bands exist, then per band at award (S; nothing moves from
  P4).
  - *One live offer per supplier:* **(i)** revised by editing while `received` and the RFQ is `issued`; a withdrawn
    quotation frees its slot, so a supplier may withdraw and quote again before bidding closes (S; `ux_rfq_supplier`
    is partial on the live statuses, §2.5). **(ii)** a withdrawal ends the supplier's part in that RFQ (S; the index
    also counts withdrawn rows).
  - *Late and expired quotations:* **(i)** a quotation is recorded only while bidding is open (`issued`), from an
    invited supplier; the officer closes bidding at or after `responseDueAt`; an expired quotation is never awarded
    (S; §5.5). **(ii)** also refuse one received after `responseDueAt` while bidding is still open (S). Validity
    reminders ride a notification idempotency key, or PX-2's marks (§18.1 A10).
- **Recommendation** A, numbers from the owner; D if the policy key must wait for P4. One live offer (i); late and
  expired (i).

#### OD-24: Selection and award (P3)
- **Q** Must the lowest price win, may lines be split, and is the award approved apart from the PO? Arabic: هل يُرسى على
  أقل سعر؟ وهل تُقسَّم البنود؟ وهل تُعتمد الترسية منفصلة؟
- **Evidence** RFQs end `awarded` under `administrationRfq.award`; quotations end `selected` or `notSelected` (§5.5);
  awards are stored per line (`awards[]`, §2.5). No ECMS precedent exists.
- **Options** **A** lowest compliant price, else justified; per-line award; the PO approval covers it (S; one approval
  per spend, OD-17). **B** a separate award approval (M; one more approval type and its chains; slower). **C** one
  supplier per RFQ (S; loses savings). Re-awarding inside an RFQ (`notSelected → selected`) would come only with
  OD-26 B.
- **Recommendation** A.

#### OD-25: Consolidation (P3)
- **Q** May one RFQ or PO combine PR lines from several departments or branches, and in which order are its sources
  filled and given back? Arabic: هل يجوز جمع طلبات إدارات أو فروع مختلفة في أمر شراء واحد؟
- **Evidence** A PR's `orderStatus` derives from the PO lines claiming it (§2.5), and a consolidated PO line stores a
  quantity per source (`sources[].qty`, §2.5). The claim and its give-back follow leave's reservation
  (`apps/api/src/modules/hr/leave-management/leave-balances/leave-balance.service.ts:116-145, 171-183`).
- **Options** **A** yes, within the buyer's reach (M; line claims). **B** one PR, one PO (S). **C** one department (S).
  - *Order of sources:* **(i)** a partial receipt fills the oldest approved source first, and a short-closed remainder
    goes back to the newest source first (S; an order rule of the module's own, applied by every partial receipt and
    every short-close or remainder cancel; §4.5 Q13). **(ii)** pro rata (M; integer quantities need a rounding rule).
- **Recommendation** A, following OD-22; order (i).

#### OD-26: Changes after approval (P2; PO revisions at P4)
- **Q** Which changes are allowed after a PR or PO is approved, and which need approval again? Arabic: ما التعديلات
  المسموح بها بعد الاعتماد، ومتى يعود المستند للاعتماد؟
- **Evidence** Requisitions are amended in place; increases and placement or job changes go back to the manager step,
  decreases do not (`apps/api/src/modules/hr/recruitment/job-requisitions/job-requisition-rules.ts:95-142`). Job offers
  keep `revisions[]` (`apps/api/src/modules/hr/recruitment/job-offers/job-offer.service.ts:202-248`); an HR contract
  amendment is a new version under the same code (`apps/api/src/modules/hr/contracts/contracts/contract.service.ts:396-462`).
- **Options** **A** decreases cancel lines; increases, price rises and supplier changes cancel and re-raise (S; §5's
  lifecycles unchanged). **B** amendments in place: a PR goes back `approved → pendingApproval`; a PO revision waits
  through an approval round of its own while the PO keeps receiving under its approved terms, then replaces them, the
  old terms kept; a supplier change may re-award within the RFQ (M). Its impact, not designed here (§5.6): an `/amend`
  act, `administrationPurchaseOrder.edit` covering the revision (§6.2); a PR amendment row
  `approved → pendingApproval`, not drawn (§5.4); on the PO, `pendingRevision`, `revisions[]` and a moving
  `revisionNumber`, one pending revision at a time, short-close and cancels refused while it waits; a `revision` value
  of `endedBy` and the pending revision in `APPROVAL_PENDING` (§5.2, §5.14), each resubmission after a revision round
  re-picking the band (§6.4 item 2); a `notSelected → selected` re-award row on quotations, not drawn (§5.5). Under B a
  PO revision also adds: the event `administration.purchaseOrder.amended` (`supplierId`, `revisionNumber`) when a
  revision takes effect, its round emitting nothing (§8.2); a revision approved or applied signals as both a
  PR-quantity act and a receivability act (§9.3); an applied revision audits `update` with the terms' diff and
  `revisionNumber`, and its round decides under the OD-82 verb (§10.2); the PO paper prints `revisionNumber` beside the
  number, a print after an applied revision shows the new terms, and the acknowledgment already filed covers the
  earlier terms (re-issuing a revised PO is OD-31's; §11.6.4). **C** every change re-approves (M; slow; the same PR
  amendment row and `/amend` act as B). Rejection and return for amendment are OD-72.
- **Recommendation** A.

#### OD-27: PO lines beyond approved PRs; urgent buying (P4)
- **Q** May a PO order without, or beyond, an approved PR line, and is there an urgent path? Arabic: هل يتجاوز أمر
  الشراء الطلب المعتمد؟ وما مسار الشراء العاجل؟
- **Evidence** PO lines claim PR quantities (§4.1, Claim), and the claim refuses more than the open quantity, as leave's
  reservation refuses more than the balance
  (`apps/api/src/modules/hr/leave-management/leave-balances/leave-balance.service.ts:116-145`). §4 assumes OD-33's
  default: goods are received only against an issued PO.
- **Options** **A** claims only, never more; urgent PRs take the normal path, notified at once (S). **B** excess up to a
  pack multiple or a tolerance, with a reason (M; the claim rule; a setting under `administrationProcurementPolicy.manage`;
  the queue and reports show the excess). **C** PO lines without a PR, justified (S; weaker control).
- **Recommendation** A; no cash fund here (OD-66).

#### OD-28: Cancellation and short-close (P2; MR part at P6)
- **Q** Who may cancel a PR, PO or MR at each stage, how is an unfilled remainder closed, and who closes it when the
  store cannot supply? Arabic: من يلغي طلب الشراء أو أمر الشراء أو طلب الصرف في كل مرحلة؟ وكيف يُغلق الجزء غير
  المنفَّذ؟ ومن يغلقه إذا تعذّر الصرف من المخزن؟
- **Evidence** Precedents cancel only before anything moves
  (`apps/api/src/modules/hr/employee-loans/employee-loan.service.ts:407-430`), then correct forward. IT lets a requester
  cancel their own ticket under the view key, ownership checked in the service
  (`apps/api/src/modules/it/tickets/ticket.routes.ts:121-128`).
- **Options** **A** cancel with a reason until something is ordered (PR), received (PO) or issued (MR), then only the
  remainder (`cancel-remainder`); a PO closes when fully received, an MR when every line is issued or cancelled, a
  transfer when emptied (S). Auto-close means a later return or correction cannot reopen the PO (§4.2.3); an explicit
  `.close` offered once `receiptStatus = fullyReceived` keeps OD-36 A's and OD-84's reopen reachable. **B** cancel any
  time (M; breaks the append-only ledger). **C** the approver alone cancels (S).
  - *OD-28.1, an MR rest the store cannot supply:* **(i)** the storekeeper bundle gains
    `administrationMaterialRequest.cancel` (S; OD-78; the key also cancels requests before approval). **(ii)** a keeper's
    "cannot supply" act, the MR's `POST /material-requests/:id/cancel-remainder` under `administrationStockIssue.create`
    on the MR's warehouse (§5.8), closes the remainder with a reason, as OD-47.1 A closes an undispatched rest (S; an act
    on another document's key, as a GRN moves its PO).
  - *OD-28.2, an approved MR the store cannot supply at all (nothing issued):* **(i)** only a `.cancel` holder cancels
    it (§5.8 row 8) (S). **(ii)** the keeper's "cannot supply" act also ends it `cancelled`, under
    `administrationStockIssue.create` on the MR's warehouse (S; row 8 gains a second key, gated `authorizeAny` as the MR's
    `/cancel-remainder` is, §5.1.4).
  - *OD-28.3, a PR cited by a live RFQ:* **(i)** cancel refused, naming the RFQ (S). **(ii)** cancel, and the RFQ's
    officer is notified (S); either way the PO's claim filter (`PR_SOURCEABLE`) binds.
  - *OD-28.4, withdrawing one's own request before a decision:* **(i)** under `.view` plus an ownership check, as IT
    lets a requester cancel their own ticket (IT's FR-14, cited above) (S). **(ii)** only `.cancel` holders cancel (S;
    the requester asks the procurement manager).
- **Recommendation** A, under `administrationPurchaseRequest.cancel`, `administrationPurchaseOrder.close` and
  `administrationMaterialRequest.cancel`; OD-28.1 (ii); OD-28.2 (i); OD-28.3 (i) (§4.5 Q6); OD-28.4 (i).

#### OD-29: VAT, discounts, withholding, currency (P3; PO parts at P4)
- **Q** Are prices recorded net of VAT, with discounts and withholding, and may purchases be in foreign currency?
  Arabic: هل تُسجَّل الأسعار قبل الضريبة مع الخصومات والخصم تحت حساب الضريبة؟ وهل نشتري بعملة أجنبية؟
- **Evidence** No tax or discount exists in ECMS (`apps/api/src/modules/hr/payroll/pay-items/pay-item.model.ts:4`;
  `apps/api/src/modules/hr/payroll/payslips/payslip.model.ts:10`; `packages/contracts/src/modules/hr-payroll-money.ts:20`);
  money defaults to `'EGP'` (`hr-payroll-money.ts:148`); currencies never mix silently (BD-004, the approved business
  decision "Multi-currency ready, EGP first", `docs/01-domain/business-decisions.md:79-98`); no exchange rate exists
  (§12.7). Quotations, the first priced documents, arrive in P3 (§2.5). Outside this module, Fleet's vehicle supply
  contracts store unit prices excluding VAT with no tax field and print «غير شامل ضريبة القيمة المضافة 14%» as
  fixed text (`apps/api/src/modules/fleet/vehicle-contracts/vehicle-contract.model.ts:20`;
  `apps/web/src/modules/fleet/components/vehicle-contract-record-parts.tsx:179-183`): net only, none of A–D.
- **Options** (§12.8) **A** gross only: amounts as printed, no tax field (S; quotes cannot be compared net). **B** tax
  typed, record only: net lines, tax and total as printed; ECMS checks only net + tax = total; EGP only (S–M; no tax rule
  in ECMS; Finance gets the figures). **C** rate-based: a VAT rate per item, tax computed (M; rates and exemptions become
  ECMS knowledge). **D** full tax: VAT, withholding, e-invoice (L; the Finance module's job). Foreign currency needs
  exchange rates under any option (L).
  - *Also decided here:* net or gross amounts for value bands (OD-18) and the comparison (OD-24); discounts as amounts
    or percentages; where a rounding step sits (`scaleMinorUnits`, §12.7). The PO's document discount and line
    rounding apply again at P4.
- **Recommendation** B (§12.8), EGP only.

#### OD-30: Unit-price precision (P3)
- **Q** Are two decimals enough for a unit price? Arabic: هل يكفي رقمان عشريان لسعر الوحدة؟
- **Evidence** `MoneyAmountSchema` refuses a third decimal (`packages/contracts/src/modules/hr-payroll-money.ts:128-141`);
  quotation lines carry `unitPriceMinor` from P3 (§2.5).
- **Options** **A** two (S). **B** a four-decimal scaled price (M; ADR if shared). **C** pack prices (M; OD-07 B).
- **Recommendation** A, the shared money discipline (D-7).

#### OD-31: Sending RFQs and POs to suppliers (P3)
- **Q** Are RFQs and POs sent on paper, e-mailed by ECMS, or stored as verifiable PDFs? Arabic: كيف يصل طلب العروض
  وأمر الشراء إلى المورد: ورقيًا، أم بالبريد، أم ملفًا موثقًا؟
- **Evidence** Notifications reach users only (`apps/api/src/platform/notifications/notification.service.ts:37-41`).
  Server PDFs go through `platform/pdf` (Chromium, off in dev and CI without `CHROMIUM_PATH`,
  `apps/api/src/modules/hr/contracts/contracts/contract-pdf.ts:1-5`). Stored PDFs exist for HR contracts, with a SHA-256
  line and a verification QR (`contract-pdf.ts:57-66`, stored at `:78-95`), and for HR evaluation-batch packages,
  without a hash (`apps/api/src/modules/hr/recruitment/evaluation-batches/evaluation-batch-package.ts:402, 437-442`);
  IT label sheets are rendered and not stored (`apps/api/src/modules/it/assets/asset.service.ts:408-427`).
- **Options** **A** printed and sent by hand; channel recorded; signed acknowledgment filed (S). **B** ECMS e-mails
  suppliers (L; a path to non-users; outside this design: it reopens §0.2's non-goal). **C** a stored PDF with hash and
  QR, printed or handed over, never sent (M; the `platform/pdf` seam and the contract precedent exist; Chromium on the
  worker; the conditional `administration-generated-pdfs` category, §11.6.7).
- **Recommendation** A (§11.6.7).

#### OD-71: Two approvers at the same level (P2)
- **Q** Does any chain need two desks (rungs) at one level (e.g. the director, then the general manager)? Arabic: هل
  تحتاج سلسلة اعتماد إلى معتمِدَين في المستوى نفسه، كمدير الشئون الإدارية ثم المدير العام؟
- **Evidence** A chain may not repeat a key at a level (`apps/api/src/platform/approvals/approval.service.ts:269`).
- **Options** **A** one desk per level (S). **B** a second approve key for the upper desk (M; one more approve key per
  such type, §6.2, §6.4). **C** a host step outside the engine (M; two mechanisms).
- **Recommendation** A; B if the owner names such a chain.

#### OD-72: Rejection and return for amendment (P2)
- **Q** When an approver says no, is the document finished, or sent back to be amended? Arabic: عند الرفض: هل ينتهي
  المستند أم يعود للطالب لتعديله وإعادة إرساله؟
- **Evidence** Engine rejection is final: "the requester files again"
  (`apps/api/src/platform/approvals/approval-trail.ts:54-57`); loans return to `draft`
  (`apps/api/src/modules/hr/employee-loans/employee-loan.service.ts:294`).
- **Options** **A** final; the requester copies it into a new draft (S). **B** A plus a host `return` act (the approve
  key): `pendingApproval → draft`, number kept, claims given back, round archived in `approvalRounds[]` (M). **C**
  rejection returns to `draft` (M; a `rejected → draft` edge on PRs, POs, MRs, transfers and adjustments, so
  `rejected` is no longer terminal; §5 does not draw it).
- **Recommendation** B (§5.2): the loans shape as a separate act; `rejected` stays final.

#### OD-73: Who sees prices, quotations and stock values (P3)
- **Q** Who may see quotations, prices and stock values, are those reads recorded, do audit rows carry prices, and may
  amounts travel in notifications or events? Arabic: من يطّلع على عروض الأسعار والأسعار وقيم المخزون؟ وهل يُسجَّل كل
  اطلاع؟
- **Evidence** `auditLog.view` reads every audit value; masking covers `nationalId` only
  (`apps/api/src/platform/audit/audit.masking.ts:17-30`); only download tickets audit file reads
  (`apps/api/src/platform/files/file.service.ts:777`). HR keeps pay behind its own key, `employee.viewCompensation`
  (`apps/api/src/modules/hr/hr.module.ts:575`); payroll's run events carry no amount
  (`packages/contracts/src/modules/hr-payroll.ts:1386-1389`).
- **Options** **A** quantities only on stock surfaces, prices only to PO, RFQ and invoice viewers: stock screens carry
  quantities only; the RFQ, quotation, PO and invoice DTOs carry prices; GRN DTOs, the receivable-lines read and
  movement rows show a price only to a caller who also holds the PO view key (S; as §4.3.2, §6.8 and §7.10 build).
  **B** A plus a values key, once OD-37 values stock, for readers who hold no procurement key (M; one more key).
  **C** A plus one audited `download` row per quotation or invoice file read (M; §11.5 builds the hook; `download` is
  not broadcast). **D** every holder of a document's or the stock's view key sees its prices and values
  (S; keepers see cost). **E** A plus quotation files read by fewer people than the holders of
  `administrationRfq.view` (M; the files leave the `rfq` entity type for one of their own, keyed by the RFQ id, with
  its own authorizer and realtime classification: a new entity type, §11.4).
  - *Audit rows:* **(i)** prices in clear, because a price trail without prices settles nothing (S; §6.8). **(ii)**
    document totals only, the price fields masked or redacted at write time (M; ATM's `redactedDiff`, at the cost of
    the evidence).
  - *A document's action log* (`auditService.trailOf` reads several entities' rows of one module in one read,
    `apps/api/src/platform/audit/audit.service.ts:346-375`; Operations serves its shipment log with it under the
    module's own read grant, `apps/api/src/modules/operations/shipments/shipment.routes.ts:160-168`): **(i)** none: a
    document's history is its approval trail, its stamped acts and, for stock, the ledger (S; §10.5). **(ii)** a module
    read of the document's own rows and its linked documents' under the document's read key (S–M; the rows' `changes`,
    prices included under audit rows (i), reach every viewer of the document, not only `auditLog.view` holders).
  - *Notifications and events:* **(i)** no amounts (S; §8.1). **(ii)** amounts on spend-decision events (S; additive
    on the V1 payload; every cataloged event reaches notification-rule and automation authors).
- **Recommendation** A; C if bids are confidential; B once OD-37 values stock. Audit (i); notifications and events (i);
  action log (i).

### 16.8 D — Receiving

#### OD-32: Partial receipts and over-receipt (P5)
- **Q** May a PO arrive in several deliveries, and may a delivery exceed the order, by how much? Arabic: هل يُستلم أمر
  الشراء على دفعات؟ وهل تُقبل زيادة عن المطلوب، وبأي نسبة؟
- **Evidence** `receiptStatus` tracks partial receipt; no tolerance exists anywhere. Fleet's vehicle supply contracts
  take several deliveries per line and refuse one that brings more than is still owed («أكثر من المتبقي»,
  `apps/api/src/modules/fleet/vehicle-contracts/vehicle-contract.figures.ts:124-154`), which is option A's rule. The
  receipt claim bounds a PO line's `receivedQty`, as leave's reservation bounds a balance
  (`apps/api/src/modules/hr/leave-management/leave-balances/leave-balance.service.ts:116-145`).
- **Options** **A** partial yes, excess no (S). **B** a tolerance, an override beyond it (S–M; the tolerance is a setting
  under `administrationProcurementPolicy.manage`, the override one more key; a tolerance may push the
  received value past the PO's band, which OD-18 caps). **C** free excess (S; value overrun).
- **Recommendation** A.

#### OD-33: Receipt without a PO (P5)
- **Q** May goods enter stock without a PO (samples, donations)? Arabic: هل يجوز إدخال أصناف بدون أمر شراء (عينات،
  تبرعات)؟
- **Evidence** Of the on-hand in-legs (§2.4.2), `goodsReceipt` (against a PO) and `openingBalance` bring goods from
  outside; `adjustmentIn` and `countGain` are governed by OD-52 and the count; `issueReturn`, `transferReceipt` and
  `transferReturn` move goods already counted. ADR-024: once Procurement exists, "a received purchase order is what
  creates" a receipt (`docs/03-decisions/ADR-024-minimal-spare-parts-ledger.md:44-46`); IT receives with no order today
  (`apps/api/src/modules/it/consumables/consumable.service.ts:318-332`).
- **Options** **A** never; an approved `adjustmentIn` instead (S; needs adjustments outside counts, OD-52 A, from P5
  under §18.1 A11). **B** an approved GRN without PO (M; a second path; `purchaseOrderId` null). **C** free for keepers
  (S; unapproved stock).
- **Recommendation** A, ADR-024's boundary.

#### OD-34: Goods rejected at receipt (P5)
- **Q** What happens to goods refused at delivery? Arabic: ما مصير الأصناف المرفوضة عند الاستلام؟
- **Evidence** No precedent exists. The ledger records the goods the company holds, so a refusal moves nothing
  (§2.6: `rejectedQty` with a `reasonCode`).
- **Options** **A** recorded on the GRN line, never stocked; the PO line stays open for a replacement or a short-close
  (S). **B** a quarantine warehouse until returned (M; it fits neither a one-warehouse GRN nor the rule that only
  accepted quantity enters stock: two warehouses per GRN or a second document, and a return for goods never accepted,
  which the SRN claim on `acceptedQty` cannot cover; a §2 change, §4.3.2). **C** accept, then return (S; extra
  documents, and a debit-note claim under OD-36).
- **Recommendation** A.

#### OD-35: Receiving committee and "two people" (P5)
- **Q** Does the keeper post a GRN alone or with a receiving committee (لجنة الفحص والاستلام), and what are "two
  people"? Arabic: هل يعتمد أمين المخزن إذن الاستلام وحده أم مع لجنة فحص واستلام؟
- **Evidence** Operations refused two equal treasurer ids, checking neither logins nor the actor, until Round 18, when
  the owner dropped the names («انا مش عاوز اى اسماء»): a vault receipt now records one receiver, the signed-in user
  (`apps/api/src/modules/operations/vault/vault-custody.service.ts:99-103`;
  `packages/contracts/src/modules/operations.ts:2957-2970`).
  The question to the owner says so: A is the shape the owner chose for the vault's cash receipt. The owner's request lists one
  «Receiving user» among a goods receipt's fields.
- **Options** **A** the keeper alone (S). **B** named, distinct, current employees, the poster among them (S–M; a
  directory check; `inspection.members`, §2.6, under B only). **C** two sign-ins (M; a status and a rule).
- **Recommendation** A: the signed-in poster is the receiver, the shape the owner chose for the vault receipt
  («انا مش عاوز اى اسماء»), with pair A2 keeping the PO's approvers off the GRN (OD-21); B only if the owner asks for a
  receiving committee.

#### OD-36: Supplier returns after acceptance (P5)
- **Q** When accepted goods go back, does the PO quantity reopen, and what does Finance receive? Arabic: هل يعيد ردّ
  الأصناف للمورد فتح الكمية في أمر الشراء؟ وماذا يُبلَّغ للمالية؟
- **Evidence** Returns post `supplierReturn` (§2.4.2); no debit note exists. A give-back is the opposite `$inc`, as leave
  releases a reservation (`apps/api/src/modules/hr/leave-management/leave-balances/leave-balance.service.ts:171-183`).
- **Options** **A** reopens the PO line until the PO closes; each return joins the handoff (S). Under OD-28 A a fully
  received PO is already `closed`, so a return against it ends with a debit note and a replacement is a new PO; an
  explicit close keeps the reopen reachable (§4.3.3). **B** never reopens (S). **C** returns only before the invoice
  (S). An approval type for returns would be one more approval type under any option (§4.3.3). A correction of a mis-keyed
  receipt is OD-84, not a return: it creates no debit note or handoff line only while nothing of that GRN line has
  been handed over, and otherwise cuts the post-hand-over notice.
  - *After the hand-over:* a return of goods already handed over, or an `entryError` correction of a quantity already
    handed over, reaches Finance through OD-54's post-hand-over notice (recommended default: a return notice, §12.5);
    before the hand-over, a return lowers what can be billed.
- **Recommendation** A; after the hand-over, OD-54's return notice.

#### OD-37: Valuation (P5, schema)
- **Q** Is stock valued in money, by which method, and who owns cost? Arabic: هل يُقيَّم المخزون ماليًا؟ وبأي طريقة؟
  ومن يملك التكلفة؟
- **Evidence** No ECMS ledger carries cost: "no valuation" (`apps/api/src/modules/it/spare-parts/part.model.ts:5`);
  ADR-024 leaves valuation to Warehouses (`docs/03-decisions/ADR-024-minimal-spare-parts-ledger.md:15-19`).
- **Options** (§12.9) **A** quantities; receipt and opening-balance movements keep `unitCostMinor` and `currency` (S).
  **B** weighted average per item and warehouse (M; every movement valued; a new balance field, §2.4.3; past
  outflows valued through a valuation record or a D-17 backfill, because movements have no update path; a rounding
  rule for the average, which the module must define). **C** FIFO layers (L; a collection of cost layers). **D** a
  reference value: the last PO price at read time (S; not an accounting value, but easily taken for one). Who sees
  values is OD-73.
- **Recommendation** A, capturing `unitCostMinor` and `currency`, so that B or C can later be computed from the ledger
  without re-keying history; B still needs a valuation record or a D-17 backfill (§12.9).

#### OD-84: Correcting a posted goods receipt entered in error (P5)
- **Q** How is a posted GRN corrected when it was keyed wrongly (100 typed, 10 delivered), so that stock, the PO and the
  invoice match agree? Arabic: كيف يُصحَّح إذن استلام مُرحَّل أُدخِل بالخطأ (سُجِّل 100 والمستلم 10)؟
- **Evidence** Nothing posted is edited; an opposing document corrects it (D-2): ADR-024's movements are "positive on
  receipt, negative on consumption" (`docs/03-decisions/ADR-024-minimal-spare-parts-ledger.md:26-28`), and attendance
  corrections "flow forward as adjustments, never as restatements"
  (`apps/api/src/modules/hr/attendance/day-records/day-record.repository.ts:23-29`). A posted GRN is final (§5.7). An
  `adjustmentOut` of 90 fixes the stock but leaves PO `receivedQty` at 100 and the PO auto-closed, so the §12.4 match
  passes a 100-unit invoice and the §2.4.8 check stays green; a plain SRN records a return that never happened and,
  under OD-36, a debit-note claim (§4.3.2).
- **Options** **A** a correcting document with opposing receipt legs: it gives back PO `receivedQty` and reopens a PO
  the GRN closed (M–L; a new movement kind in the closed list, §2.4.2, its legs and its document, and the PO
  `closed → issued` edge). **B** a supplier return with `reasonCode: 'entryError'`: it always gives back PO
  `receivedQty`, whatever OD-36 says of real returns; it creates no debit note or handoff line only while nothing of
  that GRN line has been handed over, and otherwise cuts the post-hand-over notice (OD-54, §12.5); and it is reported
  apart from real returns (S–M; one reason code in the closed list, §2.4.1, and the same `closed → issued` edge, unless
  OD-28 keeps closing explicit, §4.2.3). **C** block the Finance hand-over of an invoice while its GRN is disputed (S;
  the ledger is untouched, so the stock stays wrong until a correction posts). A and B both need the
  `closed → issued` edge under OD-28 A's auto-close; they differ in that A adds a movement kind and B a reason code.
  Under every option the §2.4.8 check counts PO `receivedQty` as Σ accepted − Σ returned quantities that gave
  `receivedQty` back, while the §12.4 match nets every posted return (kept = Σ `acceptedQty − returnedQty`). Without
  an answer only an adjustment fixes the stock, and the PO and the match stay wrong.
- **Recommendation** B: the same opposing-document correction as A (D-2, ADR-024), correcting forward (§5.13), with one
  reason code instead of a new movement kind. It ships with P5's supplier returns (§18.1 A11); see OD-28 and OD-36.

### 16.9 E — Issues, transfers, counts, adjustments

#### OD-38: Who requests materials (P6)
- **Q** Do employees request materials through self-service, or department focal points? Arabic: من يطلب الصرف: كل
  موظف عبر الخدمة الذاتية أم منسّق كل إدارة؟
- **Evidence** As OD-16; own-scope users join no realtime room (`apps/api/src/platform/realtime/realtime-rooms.ts:29-32`).
- **Options** **A** focal points (S). **B** ESS (S–M; the ESS spec; volume; an HR slice). **C** both (S–M).
- **Recommendation** A.

#### OD-39: Material-request approval (P6)
- **Q** Who approves an MR, and may quantities be reduced? Arabic: من يعتمد طلب الصرف؟ وهل يجوز تخفيض الكمية؟
- **Evidence** §6.4 and §7.6 assume `administration.materialRequest` runs at the requester's Unit, built as leave builds
  its Unit (`apps/api/src/modules/hr/leave-management/leave-requests/leave-request.service.ts:101-111`). A requisition's
  lower quantity never costs a fresh approval, a higher one does
  (`apps/api/src/modules/hr/recruitment/job-requisitions/job-requisition-rules.ts:95-107`).
- **Options** **A** the department chain; lower, never raise, the cut recorded as `cancelledQty` (S; §5.8). **B** none
  (S; weaker control). **C** above a rule only (M).
- **Recommendation** A.

#### OD-40: Issue without a request (P6)
- **Q** May a keeper issue without an approved MR? Arabic: هل يجوز الصرف بدون طلب صرف معتمد؟
- **Evidence** IT issues directly on a signed memo, with no request
  (`apps/api/src/modules/it/consumables/consumable-issue.service.ts:178-442`); here the approved MR is the control on
  consumption (OD-39).
- **Options** **A** never (S; every issue claims an approved MR line in `MR_ISSUABLE`). **B** with a reason, reviewed
  later (S; `materialRequestId: null` issues, an unclaimed outflow, and a review report). **C** for categories the owner
  names (S–M; a per-category flag, a §2 addition).
- **Recommendation** A, or C.

#### OD-41: What an issue is charged to (P6)
- **Q** Is consumption charged to the requesting department only, or to a cost center too? Arabic: يُحمَّل الصرف على
  الإدارة الطالبة فقط أم على مركز تكلفة أيضًا؟
- **Evidence** D-CC-3: "employees only. Nothing else may carry a centre yet"
  (`apps/api/src/platform/organization/cost-centers/cost-center-guards.spec.ts:76-88`); the guard pins five master
  models only. A document already snapshots a center: the payslip's nullable `costCenterId` under D-CC-5
  (`cost-center-guards.spec.ts:90-95`; `apps/api/src/modules/hr/payroll/payslips/payslip.model.ts:60, 93`). The rule for
  a center on a date lives in HR
  (`apps/api/src/modules/hr/employee-management/cost-center-assignments/cost-center-resolution.ts:1-30`), and no
  platform seam exposes it.
- **Options** **A** department plus recipient snapshot (S; keeps D-CC-3). **B** a picked center (M; reopens D-CC-3;
  a module-gated options read). **C** the requester's HR center on the date (M; a new directory seam, PC-2; the payslip
  shape).
  - *Who may read cost-center names (under B or C):* **(i)** codes and names only, to holders of the MR create key,
    `administrationMaterialRequest.create`, through the module-gated read (S; it widens who reads the organization's list,
    today only `costCenter.view` holders, `apps/api/src/platform/organization/cost-centers/cost-center.routes.ts:26-39`,
    and an ESS-raised MR would open it to every employee, §7.9, §15.2.2). **(ii)** only holders of the platform's
    `costCenter.view`, as today (S; whoever picks a center needs that key too).
- **Recommendation** A (§12.10); under B or C, names (i).

#### OD-42: Reservations (P6)
- **Q** Does an approved MR reserve stock, or is availability checked at issue? Arabic: هل يحجز اعتماد طلب الصرف
  الكمية؟
- **Evidence** Leave reserves at submission and releases on failure
  (`apps/api/src/modules/hr/leave-management/leave-requests/leave-request.service.ts:323-334`;
  `packages/contracts/src/modules/hr-leave.ts:369-377`).
- **Options** **A** check at issue (S). **B** reserve on approval (M; a third bucket, `reservedQty`, and release rules,
  §2.4.3). **C** priority items only (M).
- **Recommendation** A.

#### OD-43: Returns from departments (P6)
- **Q** Do returned items go back to stock, or are damaged ones written off, and how is an issue posted against the
  wrong MR corrected? Arabic: هل يعود المرتجع إلى الرصيد أم يُعدم التالف؟ وكيف يُصحَّح صرفٌ سُجِّل على طلب صرف غير
  صحيح؟
- **Evidence** IT returns carry no issue link (`apps/api/src/modules/it/consumables/consumable.service.ts:358-378`); here
  a return claims its issue line (§2.6).
- **Options** **A** every return posts `issueReturn`; damaged lines are then written off (S; an adjustment per damaged
  return, so adjustments outside counts, OD-52 A). **B** damaged lines never enter stock (S; the line's `condition`
  decides whether a leg posts). **C** unopened items only (S; a rule at return).
  - *An issue posted against the wrong MR:* **(i)** a stock return plus a new issue against the right MR; the wrong
    MR's `issuedQty` is never given back, IT's rule that the counter is "everything EVER issued"
    (`apps/api/src/modules/it/consumables/consumable-stock.ts:37-38`) (S; §5.7; the wrong MR keeps that quantity as
    issued, so it may read as served although its requester received nothing). **(ii)** the return gives `issuedQty`
    back, as OD-84 B gives a GRN's `receivedQty` back (M; IT's rule set aside, and an MR that issue closed would need
    to reopen).
- **Recommendation** A, each line citing its issue line; the wrong MR (i).

#### OD-44: Leavers and movers (P6)
- **Q** When an employee leaves or moves, what happens to their open requests and issued items, and which acts refuse a
  leaver? Arabic: ما مصير طلبات الموظف وما صُرف له عند انتهاء خدمته أو نقله؟
- **Evidence** IT flags, never auto-returns (`apps/api/src/modules/it/it.module.ts:582-608`). IT's `refuseLeaver` refuses
  only a positive `exited` answer (`apps/api/src/modules/it/assets/custody.service.ts:95-114`); Gold's resolver also
  refuses an id HR cannot read (`apps/api/src/modules/gold/shared/ecms-refs.ts:46-55`).
- **Options** **A** cancel their drafts; flag holdings under OD-15 B (S). **B** cancel all (S). **C** nothing (S;
  orphans).
  - *Per act:* **(i)** IT's rule: a leaver is refused as a requester or a recipient, and may still be a stock return's
    `returnedBy` (S; §2.6, §3.5). **(ii)** Gold's stricter rule (S; a deployment without HR refuses every person).
- **Recommendation** A; per act (i); documents keep their filing snapshot.

#### OD-74: Back-dating and period locks (P5)
- **Q** May a movement carry a date before its posting, and are closed months locked? Arabic: هل يجوز تسجيل حركة
  بتاريخ سابق؟ وهل يُقفل الشهر بعد إقفاله؟
- **Evidence** IT accepts any client date: `at` is an optional date with no bound on receive, scrap and return
  (`packages/contracts/src/modules/it.ts:2972, 2983, 2993`), defaulting to now
  (`apps/api/src/modules/it/consumables/consumable.service.ts:327, 346, 370`). HR freezes correct forward
  (`docs/12-planning/retro-post-freeze-corrections.md:8-47`).
- **Options** **A** `at` is the posting instant for every movement, opening balances included; an opening balance
  also stores its `asOfDate`, the counted date, a Cairo date no later than today, printed and never used as the
  movement's `at` (S; §2.6). **B** a window with a reason (S; past cards change, and a card
  may show a negative intermediate balance the guard never saw, §2.4.7). **C** B plus a monthly close (M; a new
  period-close record).
- **Recommendation** A; C with Finance.

#### OD-75: Fulfilling warehouse (P6)
- **Q** Who picks the warehouse serving an MR, may it sit in another branch, and may one request draw on several?
  Arabic: من يحدد المخزن الذي يصرف الطلب؟ وهل يُصرف من مخزن في فرع آخر أو من أكثر من مخزن؟
- **Evidence** §2.6 assumes A's schema: an MR names one `warehouseId`, which feeds that keeper's queue. IT's store is the
  branch, and a memo lists one store's items (`apps/api/src/modules/it/consumables/consumable-issue.service.ts:205-211`).
- **Options** **A** the requester picks one warehouse in their branch; supply from another branch first moves the stock
  by a transfer (S). **B** any warehouse, a central store included: the MR and its issues become two-branch documents,
  the keeper reads through a second-anchor read (§7.4), and the MR stores the warehouse's branch (M; a §2 addition).
  **C** a service list on each warehouse, naming the branches or departments it serves (M; master data; the warehouse
  may sit in another branch, as under B). **D** several warehouses of the requester's branch on one MR (M; several
  keepers' queues per MR).
- **Recommendation** A.

#### OD-45: Transfer approval and initiation (P7)
- **Q** Do transfers need approval, and does the sender (push) or the receiver (pull) start them? Arabic: هل يحتاج
  التحويل إلى اعتماد؟ ومن يبدؤه: المخزن المُرسِل أم المستلم؟
- **Evidence** A document filed in two branches has no ECMS precedent (§7.4). A stock paper is filed where its stock
  is: IT's memo, in its items' store (`apps/api/src/modules/it/consumables/consumable-issue.service.ts:205-211`). IT's
  own transfers between branches need no approval and start at the sending side: one act under `itConsumable.assign`,
  which must reach the destination, moves the stock at once
  (`apps/api/src/modules/it/consumables/consumable-transfer.service.ts:57, 107-118`).
- **Options** **A** approval for inter-branch only; the source creates (S; an intra-branch transfer takes the
  conditional `draft → approved` edge, with an empty trail and an audit row saying no approval was required; its number
  is still taken at submission, §2.8). **B** pull (M; create scoped on `toBranchId`; the Unit on the destination).
  **C** always approve (S; slower). Whatever the answer, a transfer's creation checks no chain; its submission checks
  one only where OD-45 asks for approval (OD-19). Under OD-47.4 (ii)'s loss round a transit loss needs an
  `administration.stockTransfer` chain with a staffed rung over the transfer's Unit: the `writtenOff` resolve is
  refused until one applies, which an administrator configures, and OD-61's notice flags a loss round left with
  nobody to decide (§4.3.5, §5.9, §6.4 item 5).
- **Recommendation** A.

#### OD-46: Goods in transit (P7)
- **Q** Who answers for goods in transit, is the carrier recorded, and how long may it last? Arabic: من المسؤول عن
  الأصناف أثناء النقل؟ وما مهلة الاستلام؟
- **Evidence** No stock ledger has an in-transit balance (ADR-024 leaves inter-store transfers out,
  `docs/03-decisions/ADR-024-minimal-spare-parts-ledger.md:36-38`; Gold transfers move ownership only,
  `apps/api/src/modules/gold/transfers/transfer.service.ts:1-5`). The nearest precedent is Operations' secured
  shipment: `dispatched` between vault release and delivery, with the carrier recorded as crew legs
  (`packages/contracts/src/modules/operations.ts:46-56, 88-96`) and vault custody held, then released (`:2895`;
  `apps/api/src/modules/operations/vault/vault-custody.service.ts:104-140, 161-183`).
- **Options** **A** the destination's in-transit balance; the carrier as text; overdue after N days (S; the overdue
  reminder rides a notification idempotency key, or PX-2's marks, §18.1 A10). **B** the source's (M; a ledger change).
  One step is not offered: the owner's request asks for Dispatch, Receipt, Partial receipt and Difference handling, and
  says «ولا تعتبر الكمية انتقلت نهائيًا بمجرد الضغط على "Transfer"» (D-3). IT's one-step transfer, «فوراً», was the owner's
  choice for IT consumables (`apps/api/src/modules/it/consumables/consumable-transfer.service.ts:5-11`), not for these
  warehouses.
- **Recommendation** A.

#### OD-47: Transfer differences (P7)
- **Q** May less be dispatched than listed; who resolves an arrival shortage; who posts a return to the source; and who
  approves a transit loss? Arabic: هل يجوز إرسال أقل من المطلوب؟ ومن يسوّي الفرق عند الاستلام؟ ومن يسجّل الارتجاع
  للمخزن المُرسِل؟ ومن يعتمد الفاقد؟
- **Evidence** `discrepancy` resolves by `transferReceipt`, `transferReturn` or `transitLoss` (§2.4.2, §2.4.5).
  Operations' dual-control receipt is gone: a vault receipt records one receiver, the signed-in user (OD-35). An
  in-state approval round runs while the document keeps its status; a transfer's loss round, OD-47.4 (ii), is the
  design's only one (§5.2, §5.14).
- **Options**
  - *OD-47.1, short dispatch:* **A** the undispatched rest is cancelled with a reason, in the one dispatch act (S).
    **B** refuse a short dispatch; cancel and re-raise (S). **C** keep the remainder open for later dispatches (M; a
    dispatch-progress axis on transfer lines and repeated dispatch batches, §2.6, §5.9).
  - *OD-47.2, who resolves:* **A** a person other than the receiver; `shortDeclaredByUserId` shows who declared (S; an
    OD-21 pair). **B** the receiver may resolve (S; one person declares and writes off).
  - *OD-47.3, return to the source:* **A** the destination's resolve posts `transferReturn` at once (S; it raises source
    stock before the goods are back, under a key that may not reach `fromBranchId`, and nothing records goods that
    never arrive). **B** the destination declares the quantity "returning to source" (`returningQty`, the outcome
    `returningToSource`, under `.receive` at the destination); it stays in the destination's `inTransit`, and the
    SOURCE keeper posts `transferReturn` on arrival, under `administrationStockTransfer.receive` reaching
    `fromBranchId`, never under `.resolve`; a return that never arrives is resolved `returnNotArrived`, either
    re-declared a loss (OD-47.4) or put back in the plain in-transit share (S–M; a new §7.4 act row, §4.3.5). **C** a
    source-side in-transit leg tracks the return trip (L; a source-side in-transit bucket, a ledger change, §2.4.5).
    **D** the destination receives what arrived, and goods going back travel on a new transfer to the source (S; no
    `returningQty`, `returningToSource`, `returnNotArrived` or source-side `/receipts`; costs: refused goods pass
    through the destination's on hand, a count freeze delays the receipt, and an inter-branch return needs OD-45's
    approval).
  - *OD-47.4, transit loss:* **(i)** the resolver posts `transitLoss` alone (S; a one-person write-off path, a control
    gap). **(ii)** a loss round: the declared `lossPendingQty` opens an in-state approval round on the `dispatched`
    transfer (`administration.stockTransfer`; an earlier round moves into `approvalRounds[]`, `endedBy: 'loss'`), which
    `APPROVAL_PENDING` covers, and `transitLoss` posts in the final approval's transaction; a rejected round returns the
    quantity to the open in-transit share (M). **(iii)** an adjustment line of kind `transitLoss` on the in-transit
    bucket, approved on the write-off chain (M–L; changes `MOVEMENT_LEGS` and the adjustment kinds, §2.4.2).
- **Recommendation** OD-47.1 A; OD-47.2 A; OD-47.3 B: the destination declares `returningQty`, and the SOURCE keeper
  posts the return on arrival under `administrationStockTransfer.receive` reaching `fromBranchId`, so refused goods
  never enter the destination's on hand, and a count at the destination does not hold them up; D is the simpler path
  if the owner prefers it. OD-47.4 (ii), the loss round. Until this is answered, a one-person loss is a known control
  gap (§4.3.5).

#### OD-48: Count freeze (P7)
- **Q** Do movements of counted items stop during a count, or is a snapshot compared; what does a "full" count cover;
  and what happens to goods that arrive during a count? Arabic: أثناء الجرد: هل تتوقف الحركة على الأصناف محل الجرد؟
  وما مصير الأصناف التي تصل أثناء الجرد؟
- **Evidence** From P7, balance rows carry `frozenByCountId` (§2.4.3); the freeze guards on-hand legs only, so a
  dispatch to the warehouse waits in its `inTransit` and its receipt is refused with 422 `ADMINISTRATION_STOCK_FROZEN`
  until the count posts (§2.4.6). The stamp in the write's filter is the attendance freeze's idea
  (`apps/api/src/modules/hr/attendance/day-records/day-record.repository.ts:14-29`), released here, which is new
  (§5.13); every "is it locked?" check must widen with new states (§5.14).
- **Options** **A** freeze the counted items until posting (S). **B** a snapshot (M; the variance nets out the movements
  made during the count). **C** the whole warehouse (S; stops the store).
  - *A "full" count:* every row the warehouse holds at start, plus found lines (S; §2.4.6).
  - *Arrivals during a count:* **(i)** they stay in transit, set aside and left out of the count until it posts (S;
    the bucket-aware freeze). **(ii)** the count owner cancels the count, which releases the freeze, receives them and
    counts again (S; operational; the counted work is lost).
- **Recommendation** A; reminders, no automatic release; "full" as above; arrivals (i).

#### OD-49: Blind count (P7)
- **Q** Do counters see the book quantity? Arabic: هل يرى فريق الجرد الرصيد الدفتري؟
- **Evidence** No count capture exists in ECMS (`apps/web/src/modules/gold/lib/gold-print.ts:236-330` prints minutes,
  not a capture). The counter bundle holds no `administrationStock.view` (§6.5).
- **Options** **A** blind (S). **B** visible (S; anchoring risk). **C** per count (S; a flag, `blind`, §2.6).
- **Recommendation** A.

#### OD-50: Count team (P7)
- **Q** Does the keeper count alone, or a team? Arabic: هل يجرد أمين المخزن وحده أم لجنة؟
- **Evidence** Gold's drawer count minutes carry two signatures, the owner's delegate and the treasury supervisor
  (`apps/web/src/modules/gold/lib/gold-print.ts:321-322`). The count team is decided here, whatever OD-35 answers for
  goods receipts.
- **Options** **A** named counters, one not the keeper (S; `team: MemberSnap[]`, `countedByUserId` per line, and pair
  A3, §6.6). **B** the keeper (S; the variance approver is the only second person). **C** two sign-ins (M; a status and
  a rule, beyond Operations' typed ids).
- **Recommendation** A.

#### OD-51: Variance approval and recounts (P7)
- **Q** Who approves count variances, above which thresholds, when is a recount required, how often, and do counts with
  no variance need approval? Arabic: من يعتمد فروق الجرد؟ ومتى تُعاد العدّة؟ وما دورية الجرد؟
- **Evidence** Under the recommended default a rejection returns the count to `inProgress`, and no `rejected` status
  exists (§2.4.6). A counter never approves the variance, as a payroll run's freezer never approves
  it (`apps/api/src/modules/hr/payroll/runs/payroll-run.service.ts:207-209`).
- **Options** **A** the branch chain for every variance; a rejection means a recount, the round archived (S). **B** small
  variances post unapproved (M; needs OD-37 or a quantity rule). **C** one key, rejection final (S; adds a final
  `rejected` status that releases the freeze, which §5.10 does not draw).
  - *Counts without variance:* **(i)** they go through approval too, which releases the freeze (S; §4.3.6). **(ii)**
    they post at submission (S; an edge §5 does not draw).
  - *A recount before approval:* **(i)** the count owner reopens chosen lines with a reason (`/recount`,
    `submitted → inProgress`, §5.10 row 4), the freeze held (S). **(ii)** none before approval: a recount comes only
    from a rejection under A (S).
  - *Abandoning a count after counting* (cancel from `submitted` or `pendingApproval`, §5.10 rows 11–12): **(i)**
    allowed under `.create` with a reason; the current approvers are notified, and the counted lines and their variance
    stay on the cancelled document (S). **(ii)** refused once counted: a counted count ends only by its decision (S).
- **Recommendation** A; zero-variance (i); recount before approval (i); abandoning after counting (i); frequency from
  the owner.

#### OD-52: Adjustments and write-offs (P7; P5 under §18.1 A11)
- **Q** Are adjustments allowed outside counts, with what evidence, approved by whom? Arabic: هل تجوز التسوية المخزنية
  خارج الجرد؟ وما مستندات الإعدام؟ ومن يعتمدها؟
- **Evidence** IT scraps unapproved (`apps/api/src/modules/it/consumables/consumable.service.ts:338-351`), deferring
  disposal approval (`docs/12-planning/it-module-design.md:1444`). §18.1 A11 recommends shipping adjustments in P5, the
  only correction for an opening balance keyed wrongly, and the only way to give opening stock to a (warehouse, item)
  row that moved before its opening balance (an approved `adjustmentIn`, §15.3.5 c).
- **Options** **A** reason code, evidence, chain; write-offs on `organization` rungs (S–M). **B** counts only (S; no
  correction outside counts, and OD-33 A loses its path). **C** keepers alone (S; risk).
- **Recommendation** A.

#### OD-53: Negative stock (P5)
- **Q** May stock go below zero? Arabic: هل يجوز أن يصبح الرصيد سالبًا؟
- **Evidence** The guard sits in the update filter (`apps/api/src/modules/it/consumables/consumable.repository.ts:115-157`);
  ADR-024: "Consumption that would drive `onHandQty` below zero is a `BusinessRuleError`"
  (`docs/03-decisions/ADR-024-minimal-spare-parts-ledger.md:31-32`).
- **Options** **A** never (S). **B** allowed (M; breaks the guard; reconciliation).
- **Recommendation** A: no, stock never goes below zero.

### 16.10 F — Finance

#### OD-54: Where Procurement ends (P8)
- **Q** Does Procurement end at the GRN, at a matched supplier invoice, or at payment, and how strict is the match?
  Arabic: أين تنتهي مسؤولية المشتريات: عند الاستلام، أم بمطابقة فاتورة المورد، أم بالسداد؟
- **Evidence** No Finance code exists; `accounting` is reserved (`docs/01-business/module-hierarchy.md:76`); "ECMS is not
  the ledger" (`docs/01-domain/domain-model.md:228-232`).
- **Options** (§12.3) **A** the GRN (S; the PO and the receipt are handed to Finance on OD-55's record and memo; it
  saves `administration_supplier_invoices`, the `invoicedQty` claims on GRN lines and the withdrawal of an `FH-`
  handoff back to a draft invoice, §12.4–§12.5; it departs from the owner's example chain
  «Procurement → PO → Receiving → Invoice → Finance»). **B** invoice registration and three-way match (M;
  `administration_supplier_invoices`; the match computes what the supplier is owed, a departure from the domain rule
  "Operations never compute money owed", `docs/01-domain/bounded-contexts.md:105`, §12.2). **C** B plus record-only
  payment facts (M; the same departure).
  - *Match rule:* **(i)** an exact match: billed quantity ≤ received and not yet billed, net of returns, and price = PO
    price (S). **(ii)** tolerance bands under the policy key, with the variance path beyond them (M).
  - *A difference* (a price, a quantity beyond what is billable, a charge with no PO line, a document discount, a
    rounding piastre): **(i)** handed over as a variance: the hand-over actor, who did not record the invoice (OD-21),
    gives a reason, and the variance is frozen in the snapshot and printed on the memo for Finance to decide (S).
    **(ii)** the hand-over is blocked until the paper changes (S; a dead end when the supplier will not re-issue,
    §12.4).
  - *Which GRNs:* **(i)** cumulative per PO line, over the GRNs the invoice cites, claimed oldest posting first (S).
    **(ii)** per delivery: each invoice line cites one GRN line (S).
  - *Billing past the order:* **(i)** never: billing stops at the ordered quantity, even where OD-32 B accepted more,
    and the excess is a variance (S). **(ii)** bill what was kept (S).
  - *Non-stock lines (OD-14 C):* **(i)** received on the GRN as an accepted line that posts no movement, so the match
    treats every line alike (S; a §2.6 change). **(ii)** the requester confirms the service, or the line is billed
    against the ordered quantity alone (S).
  - *POs per registration:* **(i)** one registration bills one PO, and a PO may be billed by several (S; §2.5's single
    `purchaseOrderId`). **(ii)** one registration cites the lines of several POs of one supplier and one purchasing
    branch (M; a §2.5 change: the PO moves from the header to each line).
  - *Duplicates:* a second live invoice with the same supplier and number is refused, and a cancelled registration frees
    its number (S; §2.5).
  - *The post-hand-over notice* (shared with OD-36): a supplier return of goods already handed over, or an
    `entryError` correction of a quantity already handed over (OD-84), leaves a filed handoff billing more than was
    kept. **(i)** a return notice: the SRN posting cuts a second kind of handoff for the handed-over share it returned,
    with its own `FH-` number, record and memo, and its event only once a consumer exists (OD-55) (M; a `kind` and a
    `supplierReturnId` on `finance_handoffs` and a second partial unique index, a §2.5 change). **(ii)** the
    supplier's credit note, registered as an invoice of a credit kind and handed over (M; nothing reaches Finance until
    the supplier sends the paper; §12.5). **(iii)** nothing in ECMS (S; the live handoff overstates the payable until
    a person notices).
- **Recommendation** B (§12.3): the owner's own example chain puts the invoice in Procurement, before Finance
  («Procurement → PO → Receiving → Invoice → Finance»), and the owner's request lists «Invoices» among procurement's
  documents; so whoever ordered and received checks the bill. Choose A if the rule that Operations never compute money
  owed is to hold. Under B: match (i); a difference (i); GRNs (i); billing (i); non-stock lines (i); one PO per
  registration (i); duplicates refused; the post-hand-over notice (i) (§12.4, §12.5).

#### OD-55: Handoff to Finance (P8)
- **Q** Until Finance has a module, how does it receive the handoff, and does it need the files? Arabic: كيف تتسلم
  المالية ما تحيله المشتريات؟ وهل تحتاج صور المستندات؟
- **Evidence** Today's handoff is paper: Fleet's custody letters carry a Finance signature block (`LETTER_SIGN_ROLES`,
  `packages/contracts/src/modules/fleet.ts:5545-5550`). P-HR-14, HR's payroll-to-GL design: "a read plus an event"
  (`docs/12-planning/payroll-to-gl-discovery.md:36-57`). No software can receive a handoff yet (§12.1).
- **Options** (§12.5) **A** paper (S; nothing to read later). **B** event only (S; no consumer). **C** export file (S;
  no idempotency). **D** a record and a signed memo, which Finance staff read and sign today (M); the reliable event,
  and PC-1 beneath it, are recorded with the platform seam as integration requirements (§12.11) and built only with
  their first consumer.
  - *Per invoice or batched:* per invoice, one key per payable; a dated «كشف» is a report (§12.5).
  - *Acknowledgment:* the filed signed copy, not an in-app Finance act (§12.5).
  - *Withdrawal window:* until the signed copy is filed; later, a supplier return or credit note plus a new handoff
    (§12.5).
- **Recommendation** D, per invoice, with no event until a consumer exists; the sub-questions as listed; files on
  request.

#### OD-56: Budget control (P4 if wanted)
- **Q** Must PRs and POs be checked against department budgets? Arabic: هل تُراجَع أوامر الشراء على موازنة الإدارة؟
- **Evidence** No budget concept exists (`docs/12-planning/training-module-design.md:51`); budgets are a non-goal of this
  design (§0.2).
- **Options** **A** none (S). **B** advisory committed spend (M; budget data; outside this design: it reopens §0.2).
  **C** blocking at PO approval (L; likewise).
- **Recommendation** A.

#### OD-57: Fiscal year (P2)
- **Q** Do yearly numbers and reports follow the calendar year (Cairo) or a fiscal year? Arabic: هل الترقيم والتقارير
  بالسنة الميلادية أم بالسنة المالية؟
- **Evidence** `fiscalYearStartMonth` is shown and edited on the company page
  (`apps/web/src/modules/organization/company/CompanyPage.tsx:63, 77, 129`;
  `apps/api/src/platform/organization/organization.service.ts:21, 48-49, 76`) and consumed by no rule
  (`apps/api/src/platform/organization/organization.model.ts:30`). HR's yearly series use the UTC year
  (`apps/api/src/modules/hr/recruitment/applicants/applicant-sequence.ts:31`;
  `apps/api/src/modules/hr/recruitment/job-offers/offer-sequence.ts:29`;
  `apps/api/src/modules/hr/recruitment/job-requisitions/job-requisition-sequence.ts:33`;
  `apps/api/src/modules/hr/training/sessions/session-sequence.ts:33`).
- **Options** **A** calendar, Cairo date (S). **B** fiscal (S–M; its first consumer). **C** no reset (S).
- **Recommendation** A.

### 16.11 G — Numbering, documents, exports, notifications, rollout

#### OD-58: Document numbers (P2)
- **Q** What format, given when, one series or per branch, gap-free, and how do cancelled numbers show? Arabic: ما شكل
  أرقام المستندات ومتى تُعطى؟ وهل المسلسل واحد للشركة؟ وكيف تظهر الأرقام الملغاة؟
- **Evidence** No sequence service exists: one was planned (`docs/02-architecture/platform-core.md:212-214`) and never
  built (no sequence directory under `apps/api/src/platform/`). Gap-free only inside the transaction
  (`apps/api/src/modules/fleet/custody/custody-counter.model.ts:4-9`); per-branch series collide on moves
  (`apps/api/src/modules/atm/branch-links/branch-move.service.ts:466-490`).
- **Options** **A** `<PFX>-{YYYY}-{seq:6}`, organization-wide, given on leaving draft (S; the transaction that numbers a
  document writes its series' counter first and holds it until commit, so same-series submissions and postings wait on
  each other, RK-33). **B** per branch (S; numbers collide when a branch moves, but documents of different branches no
  longer contend for one counter). **C** at draft (S; gaps).
  - *Cancelled numbers:* **(i)** they stay listed, and a cancelled document's paper prints «ملغى» (S; §2.8, §11.6.6).
    **(ii)** hidden from default lists (S; a gap readers cannot explain).
  - Prefixes are decided here; paper form codes are OD-59.
- **Recommendation** A; B only if RK-33's P5 measurement misses §18.3.2's threshold (a miss of §18.3.3's P7
  threshold splits counts by category scope instead, OD-48). Cancelled numbers (i). A supplier's delivery-note number
  warns on repeat, never blocks, by analogy with ATM's S-7, "Duplicate seals/QRs WARN, never block"
  (`docs/12-planning/atm-settlements-phase1.md:145`).

#### OD-59: Printed papers and signatories (P3; P2 if PRs are printed)
- **Q** Which documents are printed and signed, by whom, in whose wording, with which form codes, how is a reprint
  marked, and who maintains the signatories' names? Arabic: ما المستندات المطبوعة ومن يوقّعها؟ وهل نلتزم بنص النماذج
  الحالية؟ ومن يحدّث أسماء الموقّعين؟
- **Evidence** Snapshot, print, signed copy (`apps/api/src/modules/it/consumables/consumable-memo.service.ts:33-134`);
  signatures snapshotted per paper (`apps/api/src/modules/fleet/custody/custody-papers.service.ts:104-114`). Fleet keeps
  its report signatories as organization-scope settings, edited on the generic screen
  (`apps/api/src/modules/fleet/fleet.settings.ts:57-103`); ATM writes its settings through a module key at organization
  scope (`apps/api/src/modules/atm/shared/settings-authority.ts:21-32`). Verbatim owner wording needs a fifth exempt
  file: `VERBATIM_PAPERS` lists four, HR's hiring papers the latest (`scripts/check-formal-arabic.mjs:153-158`; OD-68).
- **Options** **A** PO, GRN and issue papers are records (`print` keys; counted; each print audited under the module's
  own verb `administrationPrint` with `paper` and `printNumber`, which the `exportSpike` signal does not count, since it
  counts only `export`, `apps/api/src/platform/audit/audit.signals.ts:129-142`; §10.2, §11.6.6); other papers, the
  RFQ's first, ride `.view`; formal Arabic; signatories from settings (S). **B** owner wording verbatim (S; a spec
  change). **C** none (S).
  - *Who maintains signatory names:* **(i)** `setting.edit` holders on the generic settings screen, as Fleet did until
    2026-12-20 (S; the same bypass OD-18 notes). Fleet now saves them with its settings screen's own key
    (`fleet-module-design.md` rev 1.34). **(ii)** a module key at organization scope through the module's own card, as in ATM
    (S–M; this design's only settings key, `administrationProcurementPolicy.manage`, arrives at P4, or P3 under
    OD-23 A). **(iii)** a module screen whose row and route ride the platform's `setting.edit` itself, as Operations'
    «إدارات العمليات» does (`apps/api/src/seed-navigation.ts:705-719`;
    `apps/web/src/modules/operations/routes.tsx:123-131`) (S; no module key and nothing to bypass, but every `setting.edit`
    holder maintains the names, and the route gates on a platform key, which §13.4 rule 3's module-keys-only check would
    have to allow).
  - *Approval lines:* **(i)** decided rungs print as electronic lines (rung, decider, date); wet signatures only for
    hand-over acts: receipt, issue, dispatch and the count result (S; each decision stores its rung's label and the
    decider's name, which no engine host stores today, §11.6.4). **(ii)** every approver also signs
    (S; papers wait for signatures).
  - *Who signs a stock issue:* its recipient, as on IT's memo, "the paper an employee signs for what they are issued"
    (`apps/api/src/modules/it/consumables/consumable-memo.model.ts:1-2`) (S; §11.4).
  - *Transfer receipt notes:* **(i)** one signed note per delivery (M; one more numbered document and series, with a
    collection, a counter and a paper, for what a receipt act on the transfer already records with its own audit row;
    §11.4). **(ii)** one cumulative note, filed again after each receipt (S; earlier signatures become history no
    screen lists).
  - *Withdrawing a signed copy:* **(i)** a replace keeps history; withdraw is refused once the PO is `closed`, once a
    live handoff cites the document, and on a filed handoff memo; a replace after hand-over needs an audited reason (S;
    §11.4). **(ii)** a filed copy is final (S; a wrong scan stays).
  - *Print marks:* only decided rungs print; a draft prints only as an unnumbered «مسودة» preview; a paper of record
    prints «أصل», then «نسخة رقم n», and a cancelled document «ملغى» (§11.6.6).
  - *Form codes:* a code and title tell apart the two papers that share one number (RFQ, transfer, count; §11.6.1); the
    codes come from the owner's forms (OD-68), else none.
- **Recommendation** A (§11.6); signatory names (i), with defaults that name offices only and a keeper block taken from
  the warehouse's keeper (OD-10); approval lines (i); the stock issue signed by its recipient; receipt notes (ii), the
  cumulative note (§11.4); withdrawal (i); the print marks as listed.

#### OD-60: Exports (P2; Phase 1 only on the owner's request)
- **Q** Must exports of stock, prices and values be audited server exports, and does Phase 1 export anything? Arabic:
  هل تُصدَّر الأرصدة والأسعار من الخادم مع تسجيلها في التدقيق؟ وهل تحتاج المرحلة الأولى إلى تصدير؟
- **Evidence** Screen exports are unaudited (`apps/web/src/modules/fleet/lib/fleet-sheet.ts:28-50`); "a server-side export
  is the only kind that is audited" (`apps/api/src/modules/atm/register/register-export.ts:1-3`). The first register
  with an export is P2's purchase requests (§14.5); Phase 1 has none unless the owner asks (OD-60.1). Two client
  exports already carry money: Fleet's vehicle supply contracts
  (`apps/web/src/modules/fleet/components/VehicleContractsExport.tsx:53, 97, 112-118`) and Operations' captain and bank
  reports, which export exactly the table on screen
  (`apps/web/src/modules/operations/lib/report-export.ts:1-16`).
- **Options** **A** server CSV under `.export` keys for registers with money or stock (RFQ P3, PO P4, stock and GRN P5,
  invoices P8); client Excel under `.view` otherwise, from P2's PR register (M). **B** client only (S; unaudited egress).
  **C** server only (M; a register's export waits for its `.export` key, and this design names five).
  - *OD-60.1, Phase 1:* **(i)** no export (S). **(ii)** a client Excel of items, warehouses and suppliers under
    `.view` (S; the shared export walk moves first, §18.1).
  - *OD-60.2, a register with no export key that outgrows the client walk* (purchase requests, MRs, issues, transfers,
    counts; the walk stops at 20,000 rows without saying so, §11.7, §14.9): **(i)** the client export stays, filtered
    under the cap, and a register the owner names gets a server export with a key of its own in its phase (S each; one
    more key per register, §14.7). **(ii)** each such register gets a server export from its phase (M; five more
    keys).
- **Recommendation** A (§11.7); OD-60.1 (i); OD-60.2 (i).

#### OD-61: Notifications, reminders, automation (P2; digests need PX-2)
- **Q** Who is told what, which reminders run, which category applies, and is automation in scope? Arabic: من يُبلَّغ
  بكل خطوة؟ وما التذكيرات؟ وهل نستخدم الأتمتة؟
- **Evidence** Recipients are users or key holders (`apps/api/src/platform/notifications/notification.service.ts:37-41`);
  categories are a closed opt-out list (`packages/contracts/src/platform/notifications.ts:8-19`). Automation is off by
  default (`apps/api/src/infrastructure/config/env.ts:95-103`) and may never own entity state
  (`docs/03-decisions/ADR-018-automation-engine.md:38-41`). A reminder rides a notification idempotency key, once per
  recipient and key (`notification.service.ts:226-231`); an announcement made once per date whatever its recipients needs
  PX-2's marks (§2.7).
- **Options** **A** approvers, requester, keeper, procurement; `approval` and `workflow` categories; daily reminders and a
  low-stock digest; no automation (M). **B** A with an `administration` category (S; contracts change; separate
  opt-outs). **C** later (S).
  - *Level alerts:* the at-or-below-minimum crossing event is immediate (§8); a daily reorder alert per (warehouse,
    item) and the digests need PX-2's marks.
  - *Deep links:* a notification about a record without a page of its own (a quotation, a line) carries its parent
    document's `entityRef`, the RFQ's for a quotation, and `ENTITY_ROUTES` gains entries only for entity types with a
    detail route (§8.6, §13.4 rule 4).
- **Recommendation** A; B for separate opt-outs.

#### OD-62: Names and menu (P1a)
- **Q** What are the module's names and menu labels, which spelling, how is the menu grouped, when do its sections
  arrive, and which picture does its launcher tile wear? Arabic: ما اسم القسم ومسميات صفحاته في القائمة؟ وأي إملاء
  نعتمد: «الشئون» أم «الشؤون»؟ ومتى تُقسَّم صفحاته إلى مجموعات؟ وما الصورة التي تظهر على مربع القسم؟
- **Evidence** An `Administration` / «الإدارة» category holds System Administration, matched by English name
  (`apps/api/src/seed-navigation.ts:1301-1308, 1414-1431`). The product writes «الشؤون الطبية»
  (`apps/web/src/platform/localization/i18n.ts:18859`). «الشئون الإدارية» is the owner's own spelling; the repository
  holds the department only in test fixtures, once so (`apps/api/tests/integration/org-catalog.spec.ts:276`) and once
  without the hamza, «الشئون الادارية» (`apps/api/src/org-catalog-migration/plan.spec.ts:236`). The platform size
  snapshot lists the module as still to come, «الشؤون الإدارية» — «المشتريات والمخازن والخدمات»
  (`docs/12-planning/platform-size-snapshot-2026-09.html:681`).
- **Options** **A** one category "Administrative Affairs" / «الشئون الإدارية» after ATM; sections later (S). **B** two
  categories (S). **C** A plus renaming the system category «إدارة النظام» (S; a separate change).
  - *When sections arrive:* **(i)** later: Phase 1 renders every row flat under the category, and §13.2's two sections
    arrive at a phase the owner names; a natural trigger is the phase in which a section would hold more than one row
    (P2 for Procurement) (S; §13.2). **(ii)** now: Warehouses with P1a.W, Procurement with P1b.W's supplier row (S; the
    section entry goes before `HR: [`, §13.2).
  - *Labels:* the row labels belong here, with their terms from OD-67 (§13.3). The launcher tile's glyph is OD-62.1;
    the row glyphs (`box` for Items, `warehouse` for Warehouses) are the design's (§13.3).
  - *OD-62.1, the launcher tile's picture:* the owner personally chose the tiles of Operations, Organization, Gold Vault and ATM
    and asked that each say its department, «عايز كل أيقونة تكون بتعبر عن اسم الإدارة»
    (`apps/web/src/platform/navigation/module-icons.spec.ts:3-4, 68-72`); a box shows the stores, while the department
    later takes on facilities and office services (§13.1). **A** a box, for the stores (S; a new `BoxIcon`, §13.1).
    **B** another picture the owner names (S; one new glyph, worn by no other tile).
  - *One row over several screens* (a sidebar row may open on any of several keys, listed in
    `packages/contracts/src/platform/navigation-hubs.ts`: a hub is one row over a page of tabs, each tab on its own key, as
    HR's «الإعدادات»; a shared row is one screen two grants open, as Operations' «تقرير البنوك»): **(i)** one row per
    screen, the home row on `administrationItem.view` alone, as IT's home stays on `itAsset.view` after its own key split,
    and reports reached from their registers and the home page (S; §13.3). **(ii)** a «الإعدادات» hub over the
    configuration screens, units and categories and, from P3 or P4, the procurement policy, each tab on its own key (M; a
    platform contracts entry, a hub layout and its routes after `apps/web/src/modules/hr/settings/`; decided before those
    rows ship, or their rows are `retired` and their addresses redirected, §13.3). **(iii)** a «التقارير» hub over the
    report pages, each tab on its §14.5 key (M; the same pieces). **(iv)** the home row as a shared row, shown to a holder
    of any of the module's register keys (S; one contracts entry, grown each phase).
- **Recommendation** A; sections (i); one row per screen (i), a hub only on the owner's request, as HR's was;
  the tile picture OD-62.1 A, a box.

#### OD-63: Opening balances (P5)
- **Q** From which counted source and date, with or without cost, approved by whom, loaded how? Arabic: ما مصدر
  الأرصدة الافتتاحية وتاريخها؟ ومن يعتمدها؟
- **Evidence** IT loaded once, one movement per item (`apps/api/src/modules/it/go-live/consumables-opening.ts:7`), under
  a versioned run key (`:77-78`); ATM previews and applies with an audited override
  (`apps/api/src/modules/atm/register/import/register-import.service.ts:106`).
- **Options** **A** an in-app document per warehouse, posted by a second person (M). **B** a go-live file (S). **C**
  adjustments (rejected). Under every option an opening balance is the first movement of its (warehouse, item) row,
  refused once the row has moved (`lastMovementAt: null` in the leg's filter, else
  `ADMINISTRATION_OPENING_BALANCE_NOT_FIRST`, §2.4.4), and its legs are stamped at posting like any other (OD-74 A).
  At go-live each warehouse's opening balance is posted before its first other posting (§15.3.5 c); a row that moved
  first takes its opening stock through an approved `adjustmentIn` (OD-52; P5 under §18.1 A11).
- **Recommendation** A; B for one counted file.

#### OD-64: Workforce-reset classification (P1a; names at P2)
- **Q** On a workforce reset, are records naming employees kept or purged, and when an employee is permanently deleted,
  may their name stay on the module's records? Arabic: عند إعادة تهيئة بيانات العاملين: نحتفظ بالسجلات التي تذكرهم أم
  نحذفها؟ وعند المسح النهائي لموظف: هل يبقى اسمه على طلبات الشراء وأذون الصرف ومحاضر الجرد وسجل الاعتمادات؟
- **Evidence** Unclassified employee paths stop the reset (`apps/api/src/workforce-reset/targets.ts:15-25`), and `keep`
  writes nothing, not even to clear a reference (`targets.ts:28-38`); IT purges its memos (`targets.ts:195`).
- **Options** **A** `keep` all seven (§2.1) (S). **B** purge person papers (S; orphans ledger sources). **C** purge all
  (S; it would delete the warehouse rows the ledger cites).
  - *The warehouse keeper after `keep`:* **(i)** the screen flags a keeper id that resolves to nobody until one is named
    again (S; §2.1). **(ii)** warehouses store no keeper at all (S; the coherent alternative to `keep`, §19.2).
  - *Names on kept records under HR's permanent delete* («مسح نهائي», `employee.purge`), which rewrites a purged
    person's name copies on `keep` collections and fails CI on any unclassified `*name` path there
    (`apps/api/src/modules/hr/employee-management/employees/employee-name-copies.ts:235-275`): **(i)** the names stay
    (S; the name stays on requests, issues, returns, counts and approval trails, though HR's delete removes it
    elsewhere). **(ii)** they are removed where HR's delete reaches them: from P2, each single-person name is stored
    where HR's scrub rewrites it (the storage shape is D-22), and names inside lists, a count team and the approval
    trail, stay, a recorded gap (S–M; RK-34). **(iii)** they are removed everywhere, lists included (M; HR's scrub
    learns positional updates, an HR-module change). Moving from (i) to (ii) after P2 would rewrite posted documents, a
    class-3 backfill (§15.3.7).
- **Recommendation** A; keeper (i); names (ii) from P2, the names inside lists a recorded gap (RK-34).

#### OD-76: Required attachments and accepted formats (P1b if OD-11 keeps supplier papers, else P2)
- **Q** Which files must exist before which step, which formats are accepted, and may files be added after submission?
  Arabic: ما المرفقات الإلزامية قبل كل خطوة؟ وما صيغ الملفات المقبولة؟ وهل تُضاف مرفقات بعد الإرسال؟
- **Evidence** Categories enforce MIME and size on every upload (`apps/api/src/platform/files/file.service.ts:194-200`),
  the generic `POST /platform/files` included (`apps/api/src/platform/files/file.routes.ts:99-105`), but no category can
  require a file: a required attachment is a module check (§11.4). A pending scan blocks reads
  (`file.service.ts:48-58`). A category's rules are fixed when it is first ensured, and the supplier-papers category is
  ensured in P1b (§11.1, §11.2).
- **Options** **A** a file per quotation; evidence for write-offs (S). **B** none (S; a weaker trail). **C** files at
  every step (S; blocks work).
  - *Formats:* **(i)** PDF and images only, previewable in the browser (S). **(ii)** Office files also accepted for
    quotations (S; download-only, a macro risk).
  - *After submission:* **(i)** files are added only while the document is a draft; an approver who needs one returns
    the document (OD-72 B) (S). **(ii)** files may be added while pending, as HR leave does
    (`apps/api/src/modules/hr/leave-management/leave-requests/leave-request.service.ts:1032-1041`) (S; the approver may
    decide on a changing file set).
- **Recommendation** A; a pending scan satisfies, a blocked file never. Formats (i); after submission (i) (§11.4).

#### OD-77: Retention (P1b if OD-11 keeps supplier papers, else P2)
- **Q** How long are documents and files kept, and may any be purged? Arabic: ما مدة الاحتفاظ بالمستندات ومرفقاتها؟
- **Evidence** `retentionDays` is stored and never enforced (`apps/api/src/platform/files/file-category.model.ts:22`);
  audit "has NO delete path" (`apps/api/src/platform/audit/audit.retention.ts:1-3`); a category's value is fixed when it
  is first ensured (§11.1).
- **Options** **A** keep everything (`retentionDays: null`) (S). **B** periods set with Finance, recorded on the
  categories (S; an operator `PATCH` per category; no job enforces them). **C** a purge job (L; a platform capability and
  an ADR; posted documents and the ledger never purge, D-2).
  - *Splitting a category:* if procurement papers and store papers get different periods,
    `administration-signed-papers` splits before its first store paper (P5), and preferably before P3 (§11.2).
- **Recommendation** A, then B once Finance names the periods.

#### OD-78: Ready-made roles (P1a, P1b; the found line P7)
- **Q** Which ready-made roles should the module offer (a storekeeper, a procurement officer, a count team, …), or are
  all roles left to administrators? Arabic: هل نُنشئ أدوارًا جاهزة كأمين المخزن وموظف المشتريات، وما هي؟
- **Evidence** New keys reach only super-admin (`apps/api/src/platform/rbac/rbac.service.ts:599`), so without
  ready-made roles an administrator grants every key by hand. How ready-made roles are kept (re-asserted at every boot,
  as managed roles are, `apps/api/src/platform/rbac/rbac.service.ts:1625-1656`, or seeded once) is D-20.
- **Options** **A** §6.5's bundles as ready-made roles (S). **B** none (S; slower rollout).
  - *The count team's found line* (§4.3.6: a found item is picked through the `ItemPicker`, which admits
    `administrationItem.view` or a document's create key, §13.6 D; the count-team bundle holds neither): **(i)** the
    bundle also holds `administrationItem.view`, which shows the catalog and no quantity (S). **(ii)** the picker also
    admits `administrationStockCount.count` (S; one more key in the picker gate, §7.1).
- **Recommendation** A; the found line (i).

#### OD-79: First reports and report access (P5)
- **Q** Which reports come first, is a report-only reader key wanted (§6.2), and are scheduled e-mailed reports
  needed? Arabic: ما التقارير المطلوبة أولًا؟ وهل نحتاج صلاحية لقراءة التقارير وحدها؟ وهل تُرسل دوريًا بالبريد؟
- **Evidence** Reports are derived reads. A Reports Engine was planned (`docs/02-architecture/platform-core.md:202-210`)
  and never built: no reports service exists under `apps/api/src/platform/`. The item card is P5 and the module
  dashboard P9 (§18.2). The dashboard is §14.2–§14.3's board of the tiles the owner's request lists, and a role sees
  the figures its grants leave non-null, so it asks nothing here. Reports ride the view keys of what they show; Gold,
  ATM and HR give their reports a key of their own (§6.2).
- **Options** **A** §14.5 by phase, on demand, under the view keys (S each). **B** a report key per family (S; one
  report key per family in §6.2's table, a `…Report` resource with `view`, as Gold, ATM and HR do). **C** scheduled
  e-mail (M; a job and templates).
- **Recommendation** A.

#### OD-80: Rollout (before the module's roles are assigned in production; no code)
- **Q** Does the module start in all branches at once, or in a pilot branch first? Arabic: هل يبدأ التشغيل في كل
  الفروع أم في فرع تجريبي؟
- **Evidence** ATM's Settlements phase 1 started with one bank, Al Baraka (S-10,
  `docs/12-planning/atm-settlements-phase1.md:1, 148`): a pilot by bank, an analogy for a pilot by branch. A pilot needs
  no code: the module's pages show only to holders of their keys, so roles given in one branch make that branch the
  pilot. How unfinished work is hidden (no gate, an environment gate or a feature flag) is D-19: "only SHIPPED pages
  appear in navigation" (`apps/api/src/seed-navigation.ts:900-903`), and the flag machinery exists
  (`apps/api/src/platform/settings/settings.registry.ts:34`; `apps/api/src/platform/settings/settings.service.ts:284-292`;
  `scripts/check-flag-expiry.mjs:3-18`), but the catalog is empty (`packages/contracts/src/flags/index.ts:19-23`), so
  no feature evaluates a flag.
- **Options** **A** all branches at once (S). **B** a pilot branch first, the others on the owner's word (S; the
  module's roles are given in the pilot branch only).
- **Recommendation** A, or B if the owner wants a pilot; neither changes the code, so the answer is needed only before
  the module's roles are assigned in production (D-19), not before P1a.1.

#### OD-81: Pull requests per phase (before P1a.1)
- **Q** May a phase be delivered as several smaller pull requests, each on its own branch and each reviewed in full and
  green before the next (six for Phase 1, §19.1), instead of the one pull request per phase the owner's request sets?
  Arabic: هل يجوز تسليم المرحلة الواحدة في عدة طلبات دمج (pull requests) أصغر، يُراجَع كل منها كاملًا وينجح فحصه قبل
  التالي، بدل طلب دمج واحد لكل مرحلة؟
- **Evidence** The owner's request sets, «لكل Phase», one branch, a full-diff review, one pull request and green CI
  before the next phase. BD-006 asks one capability per sprint (`docs/01-domain/business-decisions.md:121-133`);
  "> ~500 changed lines should be split" (`docs/09-guides/development-workflow.md:67`; `CONTRIBUTING.md:53`); the
  sizes of earlier module pull requests are in §18.4. How the review is done is the owner's own rule and is not asked
  again; the CI split is D-18 (PX-3).
- **Options** **A** several pull requests per phase, IT-style slices (S; each one small enough to review in full).
  **B** one pull request per phase, the owner's current rule (S; a Phase 1 pull request of every slice at once is hard
  to review). **C** pull requests of at most about 500 changed lines (S; coupled files break, §18.4).
- **Recommendation** A.

#### OD-82: Audit verb for approval decisions (P2)
- **Q** Is an approval decision audited under its own verb, or as a generic status change? Arabic: هل يُسجَّل قرار
  الاعتماد بفعل خاص في سجل التدقيق؟
- **Evidence** Leave has its own `leaveDecision` verb (`packages/contracts/src/platform/audit.ts:38`), and HR attendance
  has three decision verbs, `attendanceDecision`, `attendanceDecisionApproval` and `attendanceDecisionRevoke`, a
  manager's decision being "a different act from an employee requesting a correction and [one that] must be filterable
  on its own" (`:148-154`); "a dispute … is settled by filtering the trail on the act"
  (`packages/contracts/src/platform/audit.ts:80-83`). `accept`, `reject`, `deliver` and `checkOut` carry other
  modules' labels and are never reused (§10.3).
- **Options** **A** a new `approvalDecision` verb with en/ar labels (S; §10.2; a contracts append that ships ahead of
  its first writer, §18.1). **B** `statusChange` on the settling rung, `update` on the others (S; the payroll
  precedent; harder to filter). **C** `update` everywhere (S; least filterable).
- **Recommendation** A.

#### OD-83: Page frame (P1a)
- **Q** Do list pages fix filters and scroll only the table, as Fleet, ATM, IT and System Administration do? Arabic:
  هل نثبّت الفلاتر ويتحرك الجدول وحده، كشاشات الحركة والصراف وتقنية المعلومات وإدارة النظام؟
- **Evidence** The owner asked for this frame in Fleet, then ATM, then on 2026-11-17 on IT's boards and on every page of
  the System Administration menu (`apps/web/src/shared/ui/board-scroll.ts:1-15, 46-55`): `PageContainer fullHeight` is
  in 73 module pages and `BOARD_FRAME` in 59, in six modules (35 and 28, in Fleet and ATM only, at `b03522f`), and 37
  of 71 list pages are plain (54 of 69 at `b03522f`, §13.6); IT's registers, this module's references (§13.5), now
  wear it. Whether `Fact`, `Tabs` and `ReferencePicker` move to `shared/ui` or are rebuilt in the module from IT's
  pattern is D-21, not this entry: `Fact` is declared separately in 13 module files (for example
  `apps/web/src/modules/it/pages/AssetDetailPage.tsx:74`), and Phase 1's `ItemDetailPage` and `SupplierDetailPage`
  (§19.5) are this module's first consumers of `Fact`, and `CatalogsPage` of the tablist.
- **Options** **A** plain `PageContainer` (S; as 37 of 71 list pages are). **B** the board frame on registers (S;
  `BOARD_FRAME`, `stickyHead`).
- **Recommendation** B, applied as the default unless the owner objects: the owner has asked for this frame module by module,
  in Fleet, ATM, IT and System Administration, and the IT pages this module follows wear it (§13.5, §13.6); A only if
  the owner wants this module's registers to scroll as one page.

#### OD-85: Volumes and success measures (P5)
- **Q** How many warehouses, items and stock documents a month are expected, how many keepers post at the same time,
  and how will the owner judge the module a success? Arabic: كم مخزنًا وصنفًا نتوقع، وكم مستندًا مخزنيًا في الشهر؟
  وكم أمين مخزن يسجّل في الوقت نفسه؟ وبأي مقياس نحكم على نجاح الموديول؟
- **Evidence** The owner's request names the cycles and the phases, but no volumes and no measure of success (§0).
  The design's capacity assumptions stand in for the figures (§2.4): at most 30 warehouses, 5,000 items, 3,000 stock
  documents a month, 100 lines a document and 5 postings a minute in one series. RK-33 measures a 100-line posting in
  P5 and a count's start and posting in P7, against the thresholds of §18.3.2 (P5) and §18.3.3 (P7), which the phase's
  re-detail re-sets if this entry's figures differ. Phase 1's exit criteria are CI, scope and the owner's acceptance on
  staging (§19.10).
- **Options** **A** the owner gives the figures and the measures of success now (S; the assumptions are checked
  against them before P5). **B** the design's stated assumptions stand until P5 measures them (S; success is judged
  only at each phase's acceptance).
- **Recommendation** A, with B's assumptions as the defaults until the owner answers.

### 16.12 Decision log

Each answer is recorded here when it is given: the entry or sub-question, the option chosen, the date and the owner's
words in «». An answer that changes this design is applied as a revision (§22).

| OD | Answer | Date | Owner's words |
|---|---|---|---|
| OD-01…OD-85, every entry and sub-question | its recommended default, as each entry states it (conditional defaults as stated), as the working answer | 2026-11-24 | «بص اعمل انت الـ Recommendations من عندك دلوقتى وبعدين نبقى نعدل» |
| OD-68 | B: typed by hand through the screens; no go-live file load in Phase 1 | 2026-11-24 | «لأ خلينا من غير شيتات او بيانات دلوقتى» |
| Delivery (Status, §18) | one phase at a time; each phase is closed, its exit criteria met and the owner told, before the next starts | 2026-11-24 | «وامشى Phase واحده وبعد ما نقفل كل واحده ندخل على اللى بعدها» |
| RK-09, the zod waiver | renewed for 30 days, to 2026-12-26; the zod 4 migration stays its own change | 2026-11-24 | «موافق على Zod» |
| Phase 1's readings (the close report of 2026-11-25; §22, "P1a.2 built" to "Phase 1 closed") | kept as built: a retire or bring-back re-files no item; stock levels whole numbers 0 to 1,000,000 in order; the item unit editable until P2 or P5; no new warehouse in a closed branch; a warehouse names an active department of its own branch; a keeper from another branch allowed; top-bar filing (ADR-028); tax numbers compared as typed and a repeat only warned; VAT status hidden until OD-29; a retired supplier's papers list open; role titles §6.5's candidates (OD-67) | 2026-11-25 | «موافق على كل التوصيات، كمّل» |
| PXQ-1 (PX-1 re-detail §2), a leave request nobody can approve | (1): it goes to HR, down leave's manager and HR path at submission and to HR for the remaining steps after earlier approvals; applied in an HR slice of its own after PX-1.6, option 3 holding until then | 2026-11-25 | «موافق على كل التوصيات، كمّل» |
| PRQ-1 to PRQ-4 (P2 re-detail §2) | each its recommendation: PRQ-1 (1), a returned PR keeps the lowered quantities and a line cut to nothing is removed; PRQ-2 (a) 1 and (b) 1, the procurement manager hears of approvals and the override holders who reach every rung left and can open the PR hear of a stuck one; PRQ-3 (1), no PR roles in production before P4; PRQ-4 (1), a different person settles each empty level | 2026-11-25 | «موافق على كل التوصيات، كمّل» |
| Delivery (Status, §18), after Phase 1 | PX-1 and P2 carried through to their merge with Phase 1's criterion 9 (the owner's acceptance on staging) still owed; the work stops after P2 merges | 2026-11-25 | «كمل وخلص P2 وأدمجها وأقف عندها» |
| P2's open questions at its close, N1 (§22, "P2's open questions answered"): the stuck notice and the pairs | pair A1, the requester, left out and pair B1 kept, since a decider of the round may still return the request: one predicate in `sendStuck`, which a decision and the daily sweep share | 2026-11-29 | «شوف الأصح واعمله» |
| N2: the cancel's notice and its actor | kept as built, under one rule for every purchase-request notice: each goes to the audience its act names, read after the commit; nobody is left out for being the actor; the pairs remove people only where the notice asks its audience to act on the chain (the awaiting-decision notice and the reminder, A1 and B1; the stuck notice, A1); the cancel's notice tells the approvers the request was awaiting, that audience on the round the request keeps, so A1 and B1 are out of it too | 2026-11-29 | «شوف الأصح واعمله» |
| C1: a purchase request on a closed department copy | the create is refused when the requester's copy, or the branch it lies in, is not active, 422 `requester` · `unplaced` (§4.4's order kept); a request filed before the closure is still edited, submitted and decided | 2026-11-29 | «شوف الأصح واعمله» |
| L1: one item on two lines of a request | allowed, as built; the notes tell the lines apart | 2026-11-29 | «شوف الأصح واعمله» |
| L2: a request after HR moves its requester | kept on the copy it was filed on, as built; that a moved department-scope requester loses sight of their submitted and approved requests is recorded as an input to OD-44 (movers) at P6 | 2026-11-29 | «شوف الأصح واعمله» |
| F1: an archived supplier paper | its bytes route answers 404, as the purchase request's files do | 2026-11-29 | «شوف الأصح واعمله» |
| F2: a request's attachment write keys of different reach | each held key with its own scope; the first that finds the request and covers its Unit is the act's key; 403 only when one found it and none covers it, 404 when none found it | 2026-11-29 | «شوف الأصح واعمله» |
| G1 (P2.W1, P2.W2): the non-stock mark on the record's lines | each line copies its item's kind (no default for a line saved before), and the record and the editor mark a non-stock line; P5's posting reads the item's live kind | 2026-11-29 | «شوف الأصح واعمله» |
| G2 (P2.W1, P2.W2): who returned or cancelled a request | named on the record, «أعاده» and «ألغاه», from the stamps' ids through the platform's directory, the Arabic name first | 2026-11-29 | «شوف الأصح واعمله» |
| D3, for P5's re-detail: the item's kind once stock moves | editable until the first stock movement names the item; then a change is refused 422, a sibling of the unit lock's code, through the same checker registry; P5's posting reads the live kind | 2026-11-29 | «شوف الأصح واعمله» |
| D4: P2's other defaults | kept as built: the sweep's task marked failed each morning while a send keeps failing; «بلا رقم» / "No number"; the lost-race toast «لم يعد هذا الإجراء متاحًا»; the home count «طلبات بانتظار قرار ضمن نطاقك» (its English at 640 and 360 px looked at in the owner's staging run), which reads «طلبات شراء بانتظار قرار ضمن نطاقك» since P6.W1a (2027-01-02), a second document having such a count; the P2 UI checklist's questions a to d and proposals P-1 and P-2 as their defaults | 2026-11-29 | «شوف الأصح واعمله» |
| RK-09, the zod 4 migration | started as its own pull request; it removes the `GHSA-mrhx-c7xc-m3w5` waiver | 2026-12-14 | «تمام ابدأ zod 4 في PR لوحده» |
| Delivery (Status, §18), the start of Phase 3 | P3 starts, its re-detail first, with P2's criteria 8 (the contention run on staging) and 15 (the owner's acceptance) and Phase 1's criterion 9 (the owner's acceptance) still owed | 2026-12-22 | «yes continue phase Three» |
| P3Q-1 to P3Q-5 (P3 re-detail §2) | each its recommendation: P3Q-1 (a), three valid quotations for any amount and a written reason when fewer, editable on the policy page; P3Q-2 (a), one purchasing department for all branches; P3Q-3, the request signed by «مسؤول المشتريات» and «مدير المشتريات», the award sheet «محضر ترسية عروض الأسعار» signed by those two and «مدير الشئون الإدارية», and the names kept by whoever holds the procurement-policy page, in place of OD-59's (i); P3Q-4 (a), a PR may be cancelled after the award; P3Q-5 (a), no production use before P4 | 2026-12-22 | «yes work with your recommendations» |
| P3Q-6 and P3Q-7 (P3 re-detail §2) | each its recommendation: P3Q-6 (a), suppliers' offers are not confidential inside the company, so OD-73's option C is left out: every holder of `administrationRfq.view` sees prices and opens quotation files once they are recorded, and a file read is not logged; P3Q-7 (a), the minimum counts the valid quotations on the whole RFQ, and the award dialog marks a line with a single valid offer | 2026-12-22 | «Do your recommendation» |
| P3's three working defaults (P3 re-detail §16, criterion 15) | kept as built: an award stores why each offer that did not count did not; nobody is reminded in the place of an RFQ's issuer who has left or moved to other work; a close with no offer left to award tells nobody | 2026-12-23 | «اعمل مقترحاتك وكمل» |
| Delivery (Status, §18), the start of Phase 4 | P4 starts, its re-detail first, with Phase 1's criterion 9, P2's criteria 8 (the contention run on staging) and 15, and P3's criterion 15 (the owner's acceptance on staging) still owed | 2026-12-23 | «اعمل مقترحاتك وكمل» |
| The secrets gate's allowlist (P4.1) | one entry: a made-up card number that a spec needs to show how a file's cells are written | 2026-12-24 | «سجّل الرقم وادمج P4.1» |
| Delivery (Status, §18), the start of Phase 5 | P5 starts, its re-detail first, with Phase 1's criterion 9, P2's criteria 8 (the contention run on staging) and 15, P3's criterion 15 and P4's criterion 17 (the owner's acceptance on staging) still owed | 2026-12-24 | «أه كمل» |
| P5Q-1 (P5 re-detail §2) | its recommendation (a): stock adjustments ship in P5, so that a balance recorded wrongly can be corrected. This adopts design §18.1 A11 | 2026-12-27 | «موافق على اقتراحاتك، كمّل المرحلة الخامسة واستنى بعدها» |
| P5Q-9 (P5 re-detail §2) | its recommendation (a): stores start at P5, and a balance does not take off what leaves on paper until an adjustment records it. The fact that P5Q-2 asks for (were real orders issued since P4, and have their goods come?) was asked again with it, and answered on 2026-12-28, below | 2026-12-27 | «موافق على اقتراحاتك، كمّل المرحلة الخامسة واستنى بعدها» |
| Delivery (Status, §18), the rest of Phase 5 | every slice of P5 is built and merged one after another, and the work then stops until the owner's next word: P6 is not started. P5.12, the start of the stores, waits for §15's list as far as step 5 | 2026-12-27 | «موافق على اقتراحاتك، كمّل المرحلة الخامسة واستنى بعدها» |
| P5Q-2's fact (P5 re-detail §2) | nobody has worked on the system in Administrative Affairs yet: no real order was issued from ECMS, so no goods came on one. How goods that came before their receipt are received has no case today; its recommendation (a) stays the working default for an order issued before its store starts. P5.12 still waits for the rest of the re-detail's §15 | 2026-12-28 | «لامحدش اشتعل السيستم فى الإدارة دى», to the question «هل طلع أي أمر شراء حقيقي من السيستم؟ ولو آه، بضاعته وصلت ولا لسه؟» |
| Delivery (Status, §18), the start of the stores | they start with no rehearsal and with the postings not timed, so the first real receipt is the first trial: step 2 of the P5 re-detail's §15 is left out, and its criterion 13 is not met and not waited for, nor is this design's §18.3.2, criterion 8, with RK-33's gate for P5 (§17), which 13 carries: the remedies come if real postings turn out slow. P5.12 is built now, and merged when the owner says that steps 3 to 5 there are done: each item's kind and unit read, the storekeeper's role taken off its holders and the adjustments' chain set, and the opening's two holders and each store's keeper settled | 2026-12-28 | «نبدا من غير تجربه», to the question «نجرّب على نسخة منفصلة، ولا نبدأ من غير تجربة؟», told that the first real receipt would then be the first trial |
| Delivery (Status, §18), the stores may start | steps 3 to 5 of the P5 re-detail's §15 are done, by the owner's word: each item's kind and unit read, the storekeeper's role taken off its holders and the adjustments' chain set, and the opening's two holders and each branch's keepers settled. Nobody read production's data to check it. P5.12 is merged on it; each store then starts by steps 6 to 9 there, and P6 is not started | 2026-12-28 | «خلصت فعّل بدء المخازن», to the question «لما الخطوات التلاتة تخلص، تحب أدمج تفعيل بدء المخازن وأنزّله على النظام؟», put with the three steps and with what an item that moves before its opening loses |
| There is no staging: production alone (`docs/12-planning/offline-mode-design.md`, OM10; ADR-043, decision 11) | every measurement and rehearsal that this design and the re-details of P2 to P5 put on staging has no place until the owner names one, and the start of the stores waits for none (above). The acceptances are proposed at the first store's first real receipts (P5 re-detail §16, criterion 25), unless the owner names another place | 2026-12-02, recorded here 2026-12-28 | none quoted there: both tell the decision in their own words |
| Delivery (Status, §18), the whole of Phase 6 | P6 starts, its re-detail first, and every slice of it is built and merged one after another; the work then stops, and P7 is not started. Still owed as it starts: Phase 1's criterion 9, P2's criteria 8 and 15, P3's 15, P4's 17 and P5's acceptance; the list of who holds the ready-made roles; and answers to P4Q-1 to P4Q-9 and to P5Q-3 to P5Q-8, whose working defaults stand as built | 2027-01-01 | «ايوة كمل المرحلة السادسة كامله» |

---

## 17. Risks

Likelihood (L) and impact (I) are H / M / L, judged before mitigation. Owners: **Module** — this module's delivery
slices; **Platform** — a platform slice; **Owner** — a §16 decision; **Repo** — CI and repository governance;
**Ops** — deployment.

**Act first:** RK-09 (§18.1).

| # | Risk (evidence) | L | I | Mitigation | Owner |
|---|---|---|---|---|---|
| RK-01 | **CI time budget.** One job, 45-minute ceiling (`.github/workflows/ci.yml:16`), raised from 30 after a green run took 29m41s on 2026-11-07 and the next was cancelled at 30m13s with every test passing (the workflow's own note, `:11-15`); earlier green runs took about twenty minutes (16–24; API tests about 17). 154 of the 167 integration files start a replica set and 148 of them boot every manifest (118 and 112 of 118 at `b03522f`), so from P1 the module's seed, its index step included, runs in each. A timeout fails every pull request in the repository, as RK-09 does. | H by P5 | H | Rules as pure functions with unit specs; few integration files, each covering many cases; concurrency tests only where they test an invariant; a light, create-if-missing seed; each phase's pull request reports its CI minutes; PX-3 before P5 (PC-9; D-18, split the job), built on 2026-11-29 once Phase 2's runs reached 43m52s of the 45 (§22, "PX-3 built"). | Module, Repo |
| RK-02 | **Lint does not enforce module isolation.** `modules → modules` is allowed (`eslint.config.js:73`), and the element-types rule does not stop the imports it disallows: 120 files under `apps/api/src/modules` import `infrastructure/` (116 without specs; 107 and 105 at `b03522f`), although the rule lists no such edge. | M | H | A module-local spec refusing `../hr/`, `../it/`, `../fleet/` imports (Fleet `drivers-are-derived.spec.ts:108-116` precedent; §19.7); boundary files only by ADR; the pull-request checklist. | Module |
| RK-03 | **Indexes absent in production** (§15.3.2): `autoIndex` is off and the deploy step only reports until `INDEX_SYNC_MODE=apply`, so document numbers can repeat and a warehouse × item can get two balance rows. | H if unbuilt | H | The seed's index step first (D-16), through the shared `syncDeclaredIndexes`, its report logged; every module repository whose collection carries a `ux_*` index awaits `collectionReady` before its first write and before any transaction that writes it, so a failed build refuses that write and the next write retries (§15.3.2); module specs that the model list is complete and that a repository's first write awaits its collection; the deploy step switched to apply. | Module, Ops |
| RK-04 | **Index options wrong for late-numbered documents.** A non-partial unique number breaks the second draft, and Mongoose never repairs it — the job-offers production incident (`code-index-migration.ts:1-12`). | M | H | Partial `{$type}` filters for numbers given after draft (OD-58); options reviewed once before P2. | Module |
| RK-05 | **Reliable delivery is at most once per failing handler.** The dedup row precedes the handler (`event-bus.ts:100-109`); a `failed` status is declared but never set (`outbox.model.ts:28, 41`), and `relayOutbox` marks a row `dispatched` once it is enqueued (`event-bus.ts:115-137`). HR's exit event is in-process and emitted before the employee is saved, carrying `effectiveDate` (`employee-action.service.ts:771-780`). | M | H | The Finance handoff is a persisted module record with a signed memo (OD-55, recommended default: D); its reliable event, only a nudge, is built with its first consumer (§12.11); idempotent, non-throwing handlers; PC-1 before the first reliable event with a cross-module consumer (P5 under OD-02 C or OD-65 B; otherwise the handoff event's first consumer); exit flags (OD-44) re-derivable by a report; a destructive effect of an exit, such as OD-44 A's draft cancellation, runs from a daily sweep that reads the directory, never from the event, which fires before the save. | Platform, Module |
| RK-06 | **Live updates miss branch keepers and requesters.** `record()` never passes `branchId` (`audit.service.ts:181-185`); named verbs, `activate` and `deactivate` included, do not broadcast (`packages/contracts/src/platform/realtime.ts:19-31`); own scope joins no room. | H | M | An `update` signal with `branchId` after commit on every audited act of a branch-scoped entity, whatever its verb (IT `signalConsumable`); transfers signal both branches; postings also signal `administration.stock` once per touched branch; a spec pinning pairs and signals (`consumable-history.spec.ts`); requester refresh on `staleTime` and navigation, then from notifications once PC-7 lands (D-11). | Module |
| RK-07 | **Formal-Arabic false positives.** The repository's own `offendersIn` (`scripts/check-formal-arabic.mjs:183`) flags «مفارش», «مفرش», «بيضاء», «هيدروليك», «بيبسي», «مشمش» as dialect morphology, «اتلاف» by the passive اتـ rule (`:55-58`), and «ارصدة», «ادارة», «إجمالى» as misspellings (`:106-114`); `VERBATIM_PAPERS` is pinned to four files (`formal-arabic.spec.ts:101-109`). | H | L | Spelling only, where these words are used: «إتلاف», «أرصدة», «إدارة», «إجمالي» pass (the stock-adjustment term itself is §0.4's candidate, OD-67); item names are data (the database, `*.seed.ts` and `assets/` are not scanned, though seeded templates still get review); add a genuinely formal word to `FORMAL` one at a time; verbatim papers via OD-59 and a spec change. | Module |
| RK-08 | **Signed money cannot be typed.** `MoneyInput` never accepts a minus (`shared/lib/money-input.ts:25`) and `money-input.spec.ts` bans `type="number"` amount inputs, while `MoneyAmountSchema` accepts signed values (`hr-payroll-money.ts:134-141`). | H | M | Direction is always its own field (gain/loss, in/out, credit/debit) over a non-negative amount; values computed server-side (quantity × unit cost, OD-37) and shown with `formatMoney`; quantities likewise positive with a derived direction. | Module |
| RK-09 | **The zod waiver expires 2026-11-26.** `scripts/dependency-audit.waivers.json` (`GHSA-mrhx-c7xc-m3w5`, "Owner-approved (2026-10-27) temporary waiver") is valid through that date; CI compares it with the UTC date (`scripts/dependency-audit.mjs:31, 102`), so from 2026-11-27 the dependency audit (`.github/workflows/ci.yml:78-79`) fails every pull request, documentation ones and this design's own included. The remedy is the monorepo zod 4 migration (the fix starts at zod 4.6.6). | H | H | Act now, separately from this module: the owner renews the waiver under review, or schedules the zod 4 migration to land before the date; §18.1 makes it the first prerequisite of any pull request after 2026-11-26. Module contracts use only the contracts' existing idioms, so they add nothing to the migration. | Repo, Owner |
| RK-10 | **Approval-engine defects** R1–R5 (§15.2.1), R8 and R9, and the engine's two defaults, "no chain ⇒ approved" and "no staffed rung ⇒ approved". | M | H | PX-1 and its ADR before P2 (OD-20, recommended default: A), the host keeping the per-request pin (`approvalWorkflowId`, `approvalChainShape`); under OD-20 B only, §15.2.1's stopgaps: the R1 refusal comparing the pin with the live chain, and §6.4 item 4's level and override checks (R3, R4); OD-19 (recommended default: A, refuse submission); §6.4's staffing and key checks (R8, R9); OD-21's pairs host-side. | Platform, Owner |
| RK-11 | **Two stock numbers for IT items.** IT runs two ledgers; RAM, SSDs, cables and mice could be stocked twice — the failure ADR-024 names (`ADR-024-minimal-spare-parts-ledger.md:15-19`). | M | H | OD-02 (recommended default: A now): an item lives in exactly one ledger, so Warehouses does not stock IT's families; OD-03 lists the families; the ledger ADR (§20) extends ADR-024, whose boundary clause (`:40-52`) is OD-02 C's precedent for spare parts. | Owner, Module |
| RK-12 | **Duplicate items (the ADR-031 lesson).** Per-branch rows recreate «العمليات» seven times; collapsing them later rewrites references (`ADR-031-org-units-defined-once-declared-per-branch.md:9-31`). Suppliers share the risk. | M | M | One organization-wide master, maintained centrally (OD-04, recommended default: A); stock per warehouse only in balances; generated item codes (OD-05, recommended default: A) and one folded Arabic name per live item: the service stores `nameKey`, the contracts fold of `name.ar` (PC-13), and `ux_name_key`, partial on live rows, is the race guard (§2.1, §2.3.4); server-search pickers so people find before they create (ADR-019); any later merge by operator `--merge` (§15.3.5). | Module, Owner |
| RK-13 | **Cairo versus UTC boundaries.** HR yearly series take the UTC year (`applicant-sequence.ts:31`); cron runs without `tz` (`infrastructure/queue/jobs.ts:207-218`); Operations' days and Fleet's roster cut days in UTC; IT, ATM, HR, Fleet's dashboard and Operations' reports in Cairo. The UTC date lags for the first two hours of each Cairo day (three in summer time), so a 1 January document can take last year's number. | H | M | The module's `shared/cairo-day.ts` over `@ecms/contracts`' shared Cairo calendar (`cairo-date.ts`); the year from the Cairo business date (D-6); movements carry `at` and `createdAt`; reports and sweeps compute days in Cairo; boundary tests around 22:00 UTC on 31 December. | Module |
| RK-14 | **Print tabs inherit the app's CSP.** `script-src 'self'` and `script-src-attr 'none'`: no script or inline handler runs in a paper (`shared/lib/print-window.ts:1-14`); server PDFs need Chromium, installed on the worker only (`docs/09-guides/railway-deployment.md:90-100`). | M | M | Every paper goes through `print-window.ts` with `data-print`/`data-close`, inline CSS, fonts and logo, and joins its spec list; browser print by default; a stored supplier-facing PDF only if OD-31/OD-59 asks, on the worker (HR contracts pipeline). | Module |
| RK-15 | **Scope widens when fields are undeclared** (ADR-026's open item G-2). An undeclared `departmentField` reads organization-wide (`docs/03-decisions/ADR-026-role-administration-guards.md:160-178`; `org-scope-match.ts:79-86`); a delegated department copy reads the whole branch on branch-only collections (ADR-032); `scopeSelector` on an unheld key yields `own`. The defect shipped twice before (`docs/12-planning/cross-module-dependency-audit.md:156-161`). | M | H | D-10 explicit fields on every repository; the shared fail-closed `branchScopeMatch` (PC-12); scoped reads behind `authorize` of the same key; a scope-field guard spec (payroll `department-scope-guards.spec.ts`); integration cases for department-scoped and delegated users. | Module |
| RK-16 | **Navigation name collision.** `'Administration'`/«الإدارة» is System Administration (`seed-navigation.ts:1302`). Categories match on `name.en` (`:1414-1431`), so renaming the module's category after P1 would create a second one: OD-62's English name is effectively permanent. | L | M | OD-62 (recommended default: A, "Administrative Affairs" / «الشئون الإدارية», after ATM) answered before P1a.W; the category outside the spans other specs parse; a nav ↔ route ↔ key spec (Operations precedent). | Module, Owner |
| RK-17 | **Central census specs break on additions** (§15.2.3). | H | L | Each phase's pull request carries an "existing tests and counts that change" table (`docs/12-planning/atm-efficiency-register.md` §10.1 precedent); `check-page-registry.mjs` updated in P1; §18.4's coupling rules. | Module |
| RK-18 | **A fourth supplier list.** `it_vendors`, Fleet's `workshop` and `insuranceCompany` catalog rows, the hard-coded `FLEET_FUEL_CARD_COMPANIES` (`packages/contracts/src/modules/fleet.ts:67, :3601`) and the free-text `supplier` of Fleet's vehicle supply contracts (`apps/api/src/modules/fleet/vehicle-contracts/vehicle-contract.model.ts:65`) already exist. | H | M | OD-01 (recommended default: C): one module registry now, a seam later (PC-3), a merge only through §15.3.5 a; the supplier-registry ADR. | Owner |
| RK-19 | **Fleet spend bypasses stock.** Fleet's custody fund (`modules/fleet/custody/custody-fund.ts:1-12`) pays for parts and tires by receipt, outside any stock record; a second petty-cash book would split cash further. | M | M | OD-66 before P4 (recommended default: A for v1, B as the target); no petty-cash feature in this design. | Owner |
| RK-20 | **Cost centers on issues reverse D-CC-3.** | M | M | OD-41 (recommended default: A, which keeps D-CC-3); B or C amends the record, and who may read cost-center names comes with it (§15.2.2); the read path stays module-gated. | Owner |
| RK-21 | **Event names are permanent; the lexicon is global.** `issued` already means «إصدار», `custody` vault custody (`packages/contracts/src/events/catalog.ts:826, :778`); every cataloged event feeds HR rules and automation. | M | M | §8.2's catalog (`administration.stockIssue.posted`); events declared only with their emitter (`cross-module-dependency-audit.md:99-118`); no per-line or high-frequency events; no sensitive payload fields. | Module |
| RK-22 | **Notifications silently not sent.** `notify()` throws on an unseeded or deactivated template (`platform/notifications/notification.service.ts:112-116`) and callers swallow it (`leave-request.service.ts:710`); the category choice is stored on every notification. | M | M | Every template ensured in the seed; a copy of HR's "every sent template is seeded" spec (`modules/hr/hr.seed.spec.ts`); OD-61. | Module |
| RK-23 | **English refusals in the Arabic UI** (PC-6; services answer in English; the engine's own refusals are untranslated keys, R11). The shared error panel already shows the general Arabic line in place of a message with no Arabic letter (`apps/web/src/shared/ui/states/ErrorState.tsx:35-38`); toasts and form messages still show the English text. | H | L | Module error codes worded in the shared web `FRIENDLY` table, en and ar (IT's and Organization's precedent, `apps/web/src/shared/lib/errors.ts:148-153`, `:10-18`), which the shared error panel and the toasts both read; PC-6. | Module |
| RK-24 | **Exports not branch-narrowed or not audited.** `fetchBlob` omits `X-Active-Branch`; client-side Excel leaves no trail. | M | M | OD-60 (recommended default: A, server CSV under `<resource>.export` for registers with money or stock, with an explicit branch filter); PC-5 before the first server export. | Module, Platform |
| RK-25 | **The audit trail exposes commercial data.** `auditLog.view` reads every module's `changes` with no row scope; masking covers `nationalId` only (`platform/audit/audit.masking.ts:17-18`). | M | M | No bank data (OD-11, recommended default: A). Prices in audit rows are OD-73's audit sub-question (recommended default: (i), prices in clear, because a price trail without prices settles nothing): under it the exposure is accepted, and the holders of `auditLog.view` are the control; (ii) masks them at write time, at the cost of the evidence. | Owner, Module |
| RK-26 | **Approval keys can be delegated per site.** Every key a manager holds is delegable within its reach, and no key is marked non-delegable (`platform/rbac/delegation.service.ts:71-72, 219-240`). | M | H | Acts that must stay organization-wide check organization scope in the service, through PC-12's shared check (written from `atm/shared/settings-authority.ts:12-20`), which a delegated grant never passes; which acts is OD-69 (recommended default: A, §6.7's organization-scope list, top PO bands and write-offs on `organization` rungs; override (i)); key splits only under OD-69 C. | Owner, Module |
| RK-27 | **Lock predicates not widened when states are added.** Payroll added states after `frozen`, but `frozenPeriods()` still matches `frozen` only (`hr/payroll/runs/payroll-run.service.ts:431-432`); counts (P7) and any period lock OD-74 adopts (recommended default: A, no back-dating and no lock; C, a monthly close, with Finance) have the same shape. | M | H | One pure "is locked" predicate per lock, used by every write path, with a spec over all statuses; the count freeze sits in the `$inc` filter of onHand legs (`frozenByCountId: null`), and inTransit legs are not frozen (§2.4.6). | Module |
| RK-28 | **Seeds run concurrently** in the api, the worker, every CLI that boots the platform and all integration suites (`bootstrap.ts:143-145`). | M | M | Create-if-missing only; indexes before counters; duplicate-key-tolerant ensures; no long work in the seed (go-live pattern). | Module |
| RK-29 | **Rolling deploy with a new audit verb.** The audit enum is enforced by the writer (`platform/audit/audit.model.ts:46`), so a worker not yet upgraded rejects jobs carrying a new verb; they wait in the failed set (`infrastructure/queue/jobs.ts:111`). | L | L | Ship a verb in contracts a release ahead of its first writer (OD-82 A's `approvalDecision` first; the print verb `administrationPrint` before the first print of record), or deploy api and worker together. | Ops |
| RK-30 | **Rolling a phase back leaves rows behind.** Redeploying an earlier release re-runs the boot sync, which deletes permissions no longer declared (`platform/rbac/rbac.service.ts:591`) and rewrites super-admin's keys (`:599`), while navigation rows are additive and never removed (`seed-navigation.ts:902`): rows whose keys have vanished stay, and so do the phase's collections, counters, indexes, file categories and templates. | L | M | Each phase's pull request carries a short rollback note: what stays, and what an operator may clean and how; roll forward by preference; any cleanup of data is class 3 (§15.3.7), never a side effect of the rollback. | Ops, Module |
| RK-31 | **A department reference the org-catalog merge cannot see.** `migrate:org-catalog --merge` repoints only paths named exactly `departmentId` or ending in `DepartmentIds` (`apps/api/src/org-catalog-migration/references.ts:51-54`), and reads `Mixed` only in two named carriers (`:10-16, 178-201`); a reference named otherwise, or held in `Mixed`, silently keeps pointing at a retired department. | M | M | §15.3.4's naming rule (§2.1, §7.7), checked in review; `references.spec.ts:188-200`'s exact list catches a new array path, but nothing catches a misnamed scalar, so the rule is a pull-request checklist item. | Module |
| RK-32 | **Procurement policy changed outside the module key (the settings bypass).** The value bands and tolerances are organization-scope platform settings (§15.1), and the settings service authorizes every write by the platform key `setting.edit` and its scope (`apps/api/src/platform/settings/settings.service.ts:179-200`). Any `setting.edit` holder at organization scope can therefore change them through the generic `PATCH /api/v1/platform/settings/values` (`apps/api/src/platform/settings/settings.routes.ts:19-25`) without `administrationProcurementPolicy.manage`, and the audit records only `platform/setting` (`settings.service.ts:249-259`); `platform-admin` holds every platform key (`platform/rbac/rbac.service.ts:602-604`). | M | H | The declaration's Zod schema carries every domain check; an object value is read-only on the generic screen (`apps/web/src/modules/system-admin/settings/lib/settings-view.ts:69-81`), and the screen can show a key with no field and a link to its owning screen instead (`MANAGED_ELSEWHERE`, `apps/web/src/modules/system-admin/settings/lib/settings-catalog.ts:132-164`), which leaves the `PATCH` open; a band is stamped at submission, so an edit never re-routes an in-flight PO (§6.4 item 2). Closing the bypass is a sub-question of OD-18 (recommended default: a module-owned policy record or an owning key; §6.7). | Owner, Module, Platform |
| RK-33 | **Series contention and long posting transactions.** A posting's first write is its series counter's `$inc` (§2.4.4), held until commit, so every other posting of that series meets a write conflict and retries for as long as the holder's transaction runs. `unitOfWork` is a plain `session.withTransaction` (`apps/api/src/platform/kernel/unit-of-work.ts:5-17`), whose driver retry stops after 120 s (MongoDB driver 7.9.1, `package-lock.json:429-431`; `MAX_TIMEOUT = 120_000` in the driver's `src/sessions.ts:693`). No length is measured for a 100-line posting or for a count start that claims every row of a warehouse, and in-transit legs write the same balance rows as a count's posting (§2.4.6). | M | M | §2.4's capacity assumptions until OD-85 is answered (≤ 30 warehouses, ≤ 5,000 items, ≤ 3,000 stock documents a month, ≤ 100 lines a document, ≤ 5 postings a minute per series). Gates, each on staging before its phase ships, against the thresholds of §18.3.2 (P5: the slowest of 5 concurrent 100-line postings in one series commits within 5 s) and §18.3.3 (P7: a count's start and its posting on the largest warehouse each commit within 10 s alongside a concurrent posting). If the P5 measurement misses its threshold, per-branch series (OD-58 B) are adopted before P5 ships; if the P7 measurement misses its threshold, counts are split by category scope (OD-48). | Module, Owner |
| RK-34 | **A permanently deleted employee's name on kept records.** HR's permanent delete rewrites a purged person's name copies on `keep` collections, so that the person is removed everywhere, but refuses any path inside a subdocument or array (`apps/api/src/modules/hr/employee-management/employees/employee-name-copies.ts:9-12, 250-261`). Names inside arrays (approval trails, count teams) therefore stay on posted documents. | M | M | D-22 from P2: a single person on a document carries a top-level name the purge scrubs; names inside arrays are classified `leave`, a recorded gap (§15.3.3). OD-64 asks whether a name may stay at all. Changing the shape after P2 is a class-3 backfill of posted documents (§15.3.7). | Owner, Module |

**RK-09, 2026-12-14.** The zod 4 migration, its own pull request (the owner: «تمام ابدأ zod 4 في PR لوحده»), moves `packages/contracts` and `apps/api` to zod 4.6.7 and removes the `GHSA-mrhx-c7xc-m3w5` waiver from `scripts/dependency-audit.waivers.json`; `node scripts/dependency-audit.mjs` then reports no zod advisory. The row above stays as it was written.

---

## 18. Implementation phases

Delivery follows the HR / Fleet / IT method: one manifest, extended slice by slice ("extending THIS manifest, never
adding a second one", `apps/api/src/modules/it/it.module.ts:1-15`). A slice is one pull request (under OD-81 B, one
step of the phase's one pull request, §18.4); the owner's brief asks for one pull request per phase, and OD-81 asks
whether a phase may ship as several. The business order is the owner's. ECMS changes it where its own code forces a change; §18.1
lists those, and separately the moves this design only recommends, which wait for the owner's approval. The owner's
recommended defaults are the working answers (§16.12), and delivery goes one phase at a time: a phase starts once the
previous one is closed (its exit criteria met and the owner told) and its own re-detail has passed its design review.

Since the owner's approval (2026-11-24), the freeze covers, inside §2–§14: D-1…D-22; the §2.4.4 posting invariant and the §2.4.5–§2.4.6
arithmetic; the §3.6 dependency graph; the states and edges of §5; the scope rules of §7; the realtime rules of §9; and
every name §2 fixes (§16.1). Everything else this design gives for P2–P9 (fields beyond names, routes, DTOs, tiles, exit
criteria) is the plan of record (Status). Before a phase's first pull request its plan of record is re-checked against
the code (a drift check) and re-detailed as a §19-shaped section — scope and pull requests, the owner's answers
applied, endpoints with gates and bodies, contracts, pages and keys, realtime and audit, tests and pins, file list, exit
criteria with thresholds — written to a sibling file `docs/12-planning/administration-module-phase-<n>.md`. Its design
review is the gate before that phase's first pull request, and §22 records it. A re-detail adds no owner approval of its own («لا تتوقف
بعد كل مرحلة لطلب موافقتي»), unless a business decision or an architectural change outside the plan arises; closing a
phase before the next is the owner's rule of 2026-11-24 (§16.12). Since that approval, Phase 1 (§19) is frozen in
full (Status).

### 18.1 Where ECMS changes the order, and what is only recommended

The Kind column separates the moves ECMS's code forces (Forced) from those this design recommends (Recommended), one an
open decision gates (Gated by a decision) and one that applies only if its condition arises (Conditional). A cell
ending "(note A1)" and so on is explained in the numbered notes at the end of §18.1.

| # | Kind | Concern | Where the owner's order (or a naive plan) puts it | Where it ships | The ECMS fact behind it |
|---|---|---|---|---|---|
| A1 | Forced | Approvals | after the documents | **with the document it decides**: PR (P2), PO (P4), MR (P6), transfer, count, adjustment (P7) | A key ships with its operation, and the engine reads a request no active chain matches, or a chain with no staffed rung, as approved, so each document's approvals ship with it (note A1). |
| A2 | Forced | Audit and realtime | a closing phase | **every slice, every audited entity** | CI fails on an unclassified literal `{ moduleId: 'administration', entityType }` pair and on a topic whose key no manifest declares (`apps/api/src/platform/realtime/realtime-registry.spec.ts:100-129`), and on a server topic with no web row (`apps/web/src/platform/realtime/realtime.spec.ts:166-215`). Review rejects unaudited mutations (`CONTRIBUTING.md` §5; `.github/pull_request_template.md:10-19`). |
| A3 | Forced | Notifications to approvers and requesters | the same closing phase | **with each approval type** (P2, P4, P6, P7) | The engine notifies nobody: the host asks `approvalService.currentApprovers` (`approval.service.ts:226-233`; the leave host, `leave-request.service.ts:679-711`). Own-scope requesters join no realtime room (`apps/api/src/platform/realtime/realtime-rooms.ts:29-35`), so a notification is their only live signal (D-11; PC-7). A missing template makes `notify()` throw (`apps/api/src/platform/notifications/notification.service.ts:112-117`), and callers swallow the error. Template, seed and the module's own seed-coverage spec (the `apps/api/src/modules/hr/hr.seed.spec.ts` shape, from HR's slice P-HR-07: "Every notification this module SENDS has a template behind it", `:1`) therefore ship together: no global spec checks a module's templates. Who else is told: OD-61. |
| A4 | Recommended | Approvals-engine hardening | outside the plan | **platform slice PX-1, before P2** (OD-20, recommended default: A) | The engine has defects money approvals must not carry (R1–R5, R8, R9, §15.2.1), and PRs are its first consumer whose approval leads to spending (note A4). |
| A5 | Forced | Opening balances | master data (P1) | **P5, with the ledger** | Opening stock is a movement; there is no "set on hand to N" (ADR-024; `apps/api/src/modules/it/go-live/consumables-opening.ts` header). |
| A6 | Forced | Item card, running balance | reports (P8) | **P5** | They are the ledger's read view, computed at read time (§2.4.7, §14.6); §14.5 lists the item and warehouse cards among the P5 reports. |
| A7 | Gated by a decision | Suppliers | P1 with the rest | **P1b, gated separately** | OD-01 decides the registry's shape, and its ADR is written with it (§20). IT §16 P4 names this design as its trigger (`docs/12-planning/it-module-design.md:1510`). |
| A8 | Forced | Navigation rows | the API slice (IT-1, the IT module's first slice, `docs/12-planning/it-module-design.md:1481`, seeded an empty category) | **each phase's web slice** | A screen is routed and joins navigation in the same slice (`apps/web/src/modules/it/routes.tsx:4-6`; `apps/api/src/seed-navigation.ts:900-903`). `syncNavigationCatalog` creates a category only with its first row (`seed-navigation.ts:1705-1729`), and an empty category is not returned (`apps/api/tests/integration/auth-seed-login.spec.ts:135`). |
| A9 | Recommended | CI time | — | **PX-3, before P5** (D-18) | One job, 45-minute limit (`.github/workflows/ci.yml:16`), raised from 30 after a green run took 29m41s on 2026-11-07 and the next was cancelled at 30m13s (`:11-15`). API tests take about 17 minutes of a run, and 167 of the 186 integration files boot every manifest (RK-01). P5–P7 will bring the heaviest suites (an estimate: the ledger, two-branch and count races). Built ahead of P3 on 2026-11-29 (§22, "PX-3 built"). |
| A10 | Conditional | Date-keyed announcements | — | **PX-2, before the first phase that needs one** | ADR-025 asks for the sweep-mark seam with the next module that needs marks, and only an announcement made once per date needs them (note A10). |
| A11 | Recommended | Corrections of postings | after the postings: counts and adjustments (P7) | **a correcting document from the first posting phase**: recommended, stock adjustments (OD-52) ship in P5 | The ledger has no update path, so a posted document is corrected only by an opposing one (D-2; §4.1, Correct) (note A11). |

**What ECMS does not force.** Beyond the rows above, the order of the business phases stays the owner's to choose. The
warehouse half (P5 without GRNs and supplier returns, P6, P7) needs P1, PX-1 (its approval types run on the engine,
A4), PX-3 (A9) and the ledger, so the owner may bring it forward without another technical change. Stock would then
enter only through opening balances, or through an approved `adjustmentIn` (OD-33 A, the recommended default); a
receipt without a PO is OD-33 B.

**Cross-cutting prerequisites.** This table is the single source for what each phase waits for outside the module
(§15.5 and §18.3 point here; §18.2 draws the platform slices and PC-1, PC-12 and PC-13 among them). Each lands before the first phase that needs it, as its own
pull request outside the module, never mixed with module code.

| Prerequisite | Before | Why |
|---|---|---|
| The zod waiver renewed under review, or the zod 4 migration landed (RK-09) | any pull request after **2026-11-26**, P1 included | the waiver in `scripts/dependency-audit.waivers.json` ends that day, and every pull request then fails the dependency audit |
| PC-12, shared scope rules: ATM's fail-closed branch-scope rule in `apps/api/src/shared/base/branch-scope.ts`, and `assertOrganizationScope(ctx, key, reason)` in `apps/api/src/shared/base/org-authority.ts` (note PC-12) | P1a.1, whose master-data writes are the org-authority check's first caller; the branch-scope rule's first caller is P1a.3 | the module imports the shared rules instead of a second copy of a scope rule (D-10, RK-15) |
| PC-13, shared counter and name fold: a counter factory in `apps/api/src/shared/base/counter.ts`, and IT's `foldName` moved to `packages/contracts/src/common/` (note PC-13) | P1a.1, whose unit and category names are the fold's first callers; the counter's first caller is P1a.2 under OD-05 A | one counter rule and one fold, where the module would otherwise make a third counter copy and a second fold ("Never copy-paste across modules", `docs/02-architecture/module-structure.md:122`) |
| PX-1, approvals hardening (OD-20 A) | P2 (under OD-20 B, A4's stopgaps ship in P2 instead); P6 and P7 if the warehouse half comes before P2; P5 if A11 brings adjustments into P5 | A4 |
| PC-7, requester liveness: on `notification:new`, invalidate the topic of the notification's `entityRef` (§9.5) | P2, soft: it lands when platform review accepts it, and P2 ships without it if platform review has not accepted it when P2 is ready | until it lands, a requester's reads refresh on navigation and after `staleTime` (30 s, `apps/web/src/shared/lib/query-client.ts:18`), and P2's exit criterion says so (§18.3). It is platform web code, with an ADR only if it becomes a convention (§20) |
| The `ApprovalChainPanel` fixes: it shows `label.ar` in both locales and a raw `permissionKey · level` (§13.5). The same platform fix covers the chain screen, which shows request types and places by `name.ar` in both locales (`apps/web/src/modules/system-admin/approvals/pages/ApprovalWorkflowsPage.tsx:91-92`, `:97-101`; §13.4 rule 6) | P2 | the panel is the trail every approval page shows, and the chain screen is where the module's six types are configured: unfixed, they read Arabic on the English screen |
| Under OD-82 A, the `approvalDecision` verb in contracts a release ahead of its first writer, or api and worker deployed together (RK-29) | P2 | an old worker refuses an audit job with an unknown verb (`apps/api/src/platform/audit/audit.model.ts:46`) |
| The module's print verb `administrationPrint` (§11.6.6) in contracts a release ahead of its first writer, or api and worker deployed together (RK-29) | the first paper of record: P4's PO under OD-59 A, earlier if OD-59 makes an earlier paper a record | the same unknown-verb refusal; prints are audited under their own verb, as ATM's `atmSettlementPrint` (`packages/contracts/src/platform/audit.ts:193-198`), so they never count toward `exportSpike`, which counts only `export` (`apps/api/src/platform/audit/audit.signals.ts:129-142`) |
| PC-8, a notification category | P2, only under OD-61 B | `NOTIFICATION_CATEGORIES` is a closed enum (`packages/contracts/src/platform/notifications.ts:8-19`) |
| `EGYCASH_LOGO` shared: done, in `@ecms/contracts/egycash-logo` (§11.6.3) | — | nothing to move; the first paper imports the subpath |
| PC-11: the export walk and buttons, and the company report form, moved to `apps/web/src/shared/` behind re-exports (§11.7, §15.4) | the first client export: P2's PR register (§14.5), or P1 under OD-60.1 (ii); none under OD-60 C | the module would otherwise be their next cross-module importer |
| PC-5: `fetchBlob` sends `X-Active-Branch` and parses the JSON error envelope (§11.5, §11.7) | the first server export: P3 under OD-60 A (the RFQ comparison; P5's exports if the warehouse half comes first), P2 under C, none under B | server exports and byte reads otherwise ignore the branch switcher (`apps/web/src/shared/lib/api-client.ts:514-537`) |
| PX-3, CI capacity (D-18) | P5 | A9 |
| PC-2, an employee's cost center through the directory | P6, only under OD-41 C | §7.9 |
| An HR slice for ESS keys, keeping the four declarations `apps/api/src/modules/hr/ess-grants.spec.ts` compares in agreement | P2 under OD-16 B; P6 under OD-38 B | the ESS role is HR's, and modules do not edit each other (§6.5) |
| PC-1: an outbox delivery is marked handled only after its handler succeeds | the first reliable event with a cross-module consumer (§15.2.2): P5's GRN event only if OD-02 C or OD-65 B gives IT one; P8's handoff event only once Finance has a consumer (§12.11); neither at first under the recommended defaults | the dedup row is written before the handler runs, so a handler that throws is never retried (`apps/api/src/platform/kernel/event-bus.ts:100-109`; RK-05) |
| PX-2, the sweep-mark seam (PC-4) | the first announcement that needs marks (A10) | ADR-025 |

**Notes to §18.1.**

1. **Note A1.** A key ships with its operation (`apps/api/src/modules/it/it.module.ts:69-71`), so
   `administrationPurchaseRequest.approve` and `administration.purchaseRequest` exist only where PRs are decided. The
   engine picks, among the type's chains, the one that matches the request's **Unit** (the branch copy of a department,
   §7.6; a chain with no department and no branch matches every Unit): a request whose Unit no active chain of its type
   matches gets no steps (`apps/api/src/platform/approvals/approval.service.ts:73-83`; `approval-chain.ts:41-56`), and
   no steps, like a chain whose every rung is unstaffed, reads as approved (`approval-trail.ts:59-65`;
   `approval-chain.ts:74-82`; "That is a policy", `approval.service.ts:100-112`). PRs shipped "before approvals" would
   all be approved, and so would a PR from a Unit no chain covers. The P2 host therefore asks
   `approvalService.chainFor(type, unit)` at every submission and applies OD-19 to that Unit's chain (§6.4), as the
   leave host reads it (`apps/api/src/modules/hr/leave-management/leave-requests/leave-request.service.ts:293-295`).
   The other way out is an interim status machine in the host; leave's (`pendingManager` → `pendingHr`) still runs
   beside the engine for every employee whose place has no chain (`leave-request.service.ts:286-300`). RFQs (P3) start
   from approved PR lines.
2. **Note A4.** R1–R5 (§15.2.1): chains are not pinned, an all-unstaffed chain sticks, expired grants decide
   (`apps/api/src/platform/approvals/approver-lookup.ts:107`), override is scope-blind (`approval.service.ts:179`), and
   the engine audits before the host commits, on a row keyed `<requestType>:<step>` that names no document
   (`approval.service.ts:202-221`; the row does carry the HTTP request id,
   `apps/api/src/platform/audit/audit.service.ts:167`). PX-1 also takes R8, accounts that are not `active` counting as
   approvers, and R9, a chain that may name any registered key and is saved with no client version (§15.2.1). PRs are
   the engine's first consumer whose approval leads to spending (the PO, P4).
   - Under every option of OD-20, the host stores `approvalWorkflowId` and `approvalChainShape` at submission (host
     field #7, §2.1; proposed: `string[]` of `permissionKey@level`, its rungs in order; PX-1's ADR, §20, fixes its name
     and type before P2; under OD-20 B the module keeps this shape for its R1 check), refuses an unstaffed
     submission under OD-19 (recommended default: A; R2), and keeps its after-commit audit as the trail of record
     (R5, D-12).
   - Under OD-20 A, the host hands the pinned chain to the engine, which stays stateless; the module does not repeat
     the checks PX-1 makes.
   - Under OD-20 B only, P2 ships three of §15.2.1's stopgaps instead: (a) a decision refused with
     `ADMINISTRATION_APPROVAL_CHAIN_CHANGED` when the id or the shape differs from the live chain (R1); (b) §6.4 item
     4's exact-level check, an active grant at exactly the rung's level (R3); (c) the override's own reach over the
     live rung (R4).
   - Under OD-20 C the owner accepts R1–R5 in writing.
3. **Note A10.** "The seam extraction — not a third copy — is the correct response to the next module that needs it"
   (`docs/03-decisions/ADR-025-sweep-announcement-marks.md:47-50`). A stamp on the document
   (`apps/api/src/modules/it/tickets/ticket-sweeps.ts:34-69`) needs no marks, and neither does a notification
   idempotency key, which holds once per recipient and key (`notification.service.ts:226-231`). P2's reminders
   (OD-61), quotation validity (P3, OD-23), overdue transit (P7, OD-46) and count reminders (P7, OD-48) can ride such
   keys. Marks serve an announcement made once per date whatever its recipients, such as a sweep that emits an event,
   which carries no idempotency key; the likely first is P9's digests or the integrity announcement (§2.4.8, OD-61).
4. **Note A11.** Opening balances and GRNs cancel only as drafts (§5.7), and an opening balance must be its row's first
   movement (§4.3.1). So the go-live order is a procedure: each warehouse's opening balance is posted before its first
   other posting (§15.3.5 c), and a (warehouse, item) row that moved first takes its opening stock through an approved
   `adjustmentIn` (OD-52). With adjustments in P7, three gaps last through P5–P6: an opening-balance keying error has no
   correction; a row that moved before its opening balance cannot take its opening stock; and the samples and
   donations of OD-33 (recommended default: A, an approved `adjustmentIn`) have no way in. A GRN keyed in error is
   OD-84 (recommended default: B, a supplier return with the reason code `entryError` that gives back PO
   `receivedQty`, which P5 already ships; §4.3.2). Adjustments need only the ledger and PX-1; P7 keeps transfers and
   counts. The owner decides when approving the plan: if adjustments stay in P7, the owner accepts those gaps in writing.
   Under OD-52 B (counts only) there are no standalone adjustments, and the gaps last until P7's counts.
5. **Note PC-12.** `apps/api/src/shared/base/branch-scope.ts`, beside `org-scope-match.ts`, holds ATM's fail-closed
   branch-scope rule (`apps/api/src/modules/atm/shared/branch-scope.ts:36-126`): `branchScopeMatch`,
   `branchScopeBranches` (over the shared `selectorBranches` in place of ATM's `registerScopeBranches`) and
   `narrowToBranch`, and `writableBranches` and `resolveWorkBranch` taking the candidate branch ids as an argument.
   `apps/api/src/shared/base/org-authority.ts` holds `assertOrganizationScope(ctx, key, reason)`, a 403
   (`ForbiddenError`) unless `scopeOf(ctx, key) === 'organization'`; ATM's `assertAtmSettingsManager`
   (`apps/api/src/modules/atm/shared/settings-authority.ts:12-20`) and its bank rule
   (`apps/api/src/modules/atm/catalogs/bank.service.ts:131-138`) call it, and the module's `shared/org-authority.ts`
   wraps it as `assertAdministrationOrgAuthority`. Neither file imports `platform/`: `apps/api/src/shared` may import
   only shared (`eslint.config.js:70`). The one data read, the active branch ids (ATM's `activeBranchIds` over
   `platform/organization`'s `branchRepository`, `apps/api/src/modules/atm/shared/branch-scope.ts:79-82`), stays with
   each caller: ATM keeps its loader and its exported names as thin wrappers, and the module has its own one-line
   loader over `platform/organization`, in its own `shared/branch-scope.ts` (§3.5, §19.8).
   These go to Layer 3 rather than to Platform Core (`docs/02-architecture/module-structure.md:120-122`) because they
   are pure, business-agnostic functions of the request's grants, like `scopeSelector`, `selectorBranches` and
   `orgScopeMatch`, which already live in `apps/api/src/shared/`. They are written there as `selectorBranches` was
   written beside `scopeSelector` (a copy of ATM's `registerScopeBranches`, which ATM keeps;
   `apps/api/src/shared/types/index.ts:284-308`).
6. **Note PC-13.** (a) `apps/api/src/shared/base/counter.ts` is a counter factory written from Fleet's
   `apps/api/src/modules/fleet/custody/custody-counter.model.ts`: ensure outside the transaction with a `$max` floor,
   create-if-missing; take the next number inside the caller's transaction; peek. It takes the model name and the
   `<module>_counters` collection as arguments, and the module is its first caller (`administration_counters`).
   Fleet's and ATM's counters (`apps/api/src/modules/atm/settlements/plans/note-counter.model.ts`) keep their copies
   and may move onto it later; that is listed with the cross-module findings
   (`docs/10-reviews/2026-11-administration-design-cross-module-findings.md`, §22), not this design's work. (b) IT's
   `foldName` (`apps/api/src/modules/it/go-live/inventory-import.ts:115-123`) moves to
   `packages/contracts/src/common/`, with IT importing it, so the module's fold (§2.1) is that one function, not a copy.
   D-6, §1.7 and §3.5 weigh the three counter options (a module copy; this shared factory, S; a platform sequence
   service, L) and adopt the factory.

**HR's name-copy census travels with the module.** HR's `employee-name-copies.ts` is a census of every `keep`
collection's name paths, like `targets.ts`: its spec fails CI on any unclassified path
(`apps/api/src/modules/hr/employee-management/employees/employee-name-copies.ts:268-275`;
`employee-name-copies.spec.ts:30-33`). So the classification of a module path travels in the module's own pull request
that adds the path, reviewed by HR's owner, rather than in an HR slice (§18.4; §15.3.3). Phase 1 adds no such path
(§19.9).

### 18.2 Phase table

The prefixes are dropped: `administration` from keys, `administration_` from collections, `administration.` from pages.
Event names are §8.2's. Print keys exist only for the PO, the GRN and the stock issue; `.export` keys exist only if
OD-60 picks server exports (§6.2).

| Phase | Scope | Collections | Pages | Keys | Approval types · events |
|---|---|---|---|---|---|
| **P1a** | scaffold, units, item categories, items, warehouses (§19) | counters (only if OD-05 picks generated codes, else from P2), catalog_items, item_categories, items, warehouses (+ go_live_runs under OD-68 A, in the first Phase 1 pull request whose data it loads from files: P1a.2, or P1b.1 if only suppliers load; §19.8) | catalogs, items, warehouses | Catalog.manage · Item.view/create/edit · Warehouse.view/create/edit | — · none |
| **P1b** | suppliers (§19) | suppliers | suppliers | Supplier.view/create/edit | — · none |
| **PX-1** | platform approvals hardening + the new platform ADR "Money approvals on the platform engine" (§20; OD-20) | (platform) | — | — | — |
| **P2** | purchase requests, approval, return for amendment (OD-72), approver and requester notifications, reminders (OD-61) | purchase_requests | purchase-requests | PurchaseRequest.view/create/edit/approve/cancel | `administration.purchaseRequest` · `administration.purchaseRequest.{submitted, approved, rejected, cancelled, closed}` |
| **P3** | RFQs, quotations and files, derived comparison, award, derived awaiting-sourcing queue; the procurement policy if OD-23 A | rfqs, quotations | rfqs (+ procurement-policy if OD-23 A) | Rfq.view/create/edit/award (+ .export if OD-60 A) · ProcurementPolicy.manage if OD-23 A | — · `administration.rfq.{issued, awarded, cancelled}` |
| **P4** | purchase orders, value bands, procurement policy, PO paper, issue, close / short-close / cancel, changes after approval as cancel and re-raise (OD-26) | purchase_orders | purchase-orders, procurement-policy (unless P3 shipped it) | PurchaseOrder.view/create/edit/approve/print/issue/close (+ .export if OD-60 A) · ProcurementPolicy.manage (unless P3) | `administration.purchaseOrder`, or `.band<N>` under OD-18 A · `administration.purchaseOrder.{submitted, approved, rejected, issued, cancelled, closed}` |
| **PX-3** | CI capacity (D-18) | — | — | — | — |
| **P5** | ledger + balances, opening balances, GRN, supplier returns (OD-84's correction included), stock views, the stock reports of §14.5 (item and warehouse cards, the on-demand integrity report), below-minimum signal, IT coexistence (OD-02); stock adjustments too if the owner adopts A11 | stock_movements, stock_balances, opening_balances, goods_receipts, supplier_returns (+ go_live_runs under OD-63 B, unless a Phase 1 pull request brought it) | stock, goods-receipts, supplier-returns | Stock.view/openBalance (+ .export if OD-60 A) · GoodsReceipt.view/create/print (+ .export if OD-60 A) · SupplierReturn.view/create | — · `administration.goodsReceipt.posted`, `administration.supplierReturn.posted` (both reliable), `administration.item.belowMin` |
| **P6** | material requests + approval, stock issues and paper, stock returns, the flag-only HR-exit handler (OD-44) and, beside it under OD-44 A (the recommended default), the scheduled sweep that reads the directory and cancels a leaver's drafts (the module's first scheduled task; §8.6) | material_requests, stock_issues, stock_returns | material-requests, stock-issues, stock-returns | MaterialRequest.view/create/edit/approve/cancel · StockIssue.view/create/print · StockReturn.view/create | `administration.materialRequest` · `administration.materialRequest.{submitted, approved, rejected, cancelled, closed}`, `administration.stockIssue.posted`, `administration.stockReturn.posted` |
| **P7** | two-step transfers (two branches), counts with freeze (OD-48), adjustments and write-offs (unless A11 brings them into P5) | stock_transfers, stock_counts, stock_count_lines, stock_adjustments | stock-transfers, stock-counts, stock-adjustments | StockTransfer.view/create/approve/dispatch/receive/resolve · StockCount.view/create/approve/count · StockAdjustment.view/create/approve | `administration.stockTransfer` (OD-45), `.stockCount`, `.stockAdjustment` · `administration.stockTransfer.{dispatched, received, closed, cancelled}` (+ `.{submitted, approved, rejected}` on a chain, OD-45), `administration.stockCount.{started, approvalRequested, posted, cancelled}`, `administration.stockAdjustment.{submitted, posted, rejected, cancelled}` |
| **P8** | supplier invoices and matching (OD-54), Finance handoff (OD-55), registers, the received-not-invoiced report (§14.5) | supplier_invoices (OD), finance_handoffs (OD) | supplier-invoices | SupplierInvoice.view/create/handOver (+ .export if OD-60 A) | — · none until a consumer exists: `administration.financeHandoff.{created, withdrawn}`, reliable through the outbox, is a recorded integration requirement (§12.11) |
| **P9** | module dashboard, cross-document reports, the nightly integrity check and its announcement (§2.4.8), supplier KPIs (OD-13), digests (OD-61) | sweep_marks, only through PX-2 | none: reports ride view keys (§6.2) | none new | — · none planned |

**Entity types** (audit `entityRef` = realtime topic = file authorizer, §9.2) arrive with their phase: P1a
`catalogItem`, `itemCategory`, `item`, `warehouse`; P1b `supplier`; P2 `purchaseRequest`; P3 `rfq`, `quotation`; P4
`purchaseOrder`; P5 `goodsReceipt`, `supplierReturn`, `openingBalance`, plus the signal-only topic `administration.stock`
(`administrationStock.view`), signaled once per touched branch by every posting; P6 `materialRequest`, `stockIssue`,
`stockReturn`; P7 `stockTransfer`, `stockCount`, `stockAdjustment`; P8 `supplierInvoice`, `financeHandoff` (OD-54,
OD-55).

What each phase needs before it can ship (an arrow reads "is needed by"; the owner orders the branches that do not
depend on each other, §18.1). Dashed arrows are conditional and carry their condition:

```mermaid
flowchart LR
  P1a["P1a master data"] --> P1b["P1b suppliers"]
  PC12["PC-12 shared scope rules"] --> P1a
  PC13["PC-13 shared counter and fold"] --> P1a
  P1a --> P2["P2 purchase requests"]
  PX1["PX-1 approvals hardening"] --> P2
  P2 --> P3["P3 RFQs and quotations"]
  P1b --> P3
  P3 --> P4["P4 purchase orders"]
  P1a --> P5L["P5 ledger and opening balances"]
  PX3["PX-3 CI capacity"] --> P5L
  P5L --> P5R["P5 goods receipts and supplier returns"]
  P4 --> P5R
  P5L --> P6["P6 material requests and issues"]
  P5L --> P7["P7 transfers, counts, adjustments"]
  PX1 --> P6
  PX1 --> P7
  PX1 -.->|"only if A11 brings adjustments into P5"| P5L
  P5R --> P8["P8 invoices and Finance handoff"]
  PC1["PC-1 outbox retry"] -.->|"only once the handoff event has a consumer"| P8
  PC1 -.->|"only under OD-02 C or OD-65 B"| P5R
  P6 --> P9["P9 dashboard and reports"]
  P7 --> P9
  P8 --> P9
  PX2["PX-2 sweep marks"] -.->|"only if marks are needed"| P9
```

### 18.3 Endpoints and exit criteria

Paths are under `/api/v1/administration`; a transition is `POST /<plural>/:id/<action>` with the body §5.1.4 gives
(`{ version, reason?, comment? }` plus its payload; decide takes `DecideApprovalSchema` plus `version`). Action paths
are verbs, as IT's named actions are, a departure from the naming standard that §1.11 records. The detail `GET` of the
six approvable documents (PR, PO, MR, transfer, count, adjustment) is
`authorizeAny('<resource>.view', '<resource>.approve')`, and each approval type ships with an awaiting-decision list
read, `GET /<plural>/awaiting-decision` under `<resource>.approve` (the `APPROVAL_PENDING` set within the `.approve`
key's reach, §13.4): P2, P4, P6, P7. The decisions each phase waits for are §16.3's ("Answer first" and "Also
applied"; Phase 1's are §16.2 and §19.2), and this table does not copy them: a phase cannot start without its "Answer
first" answers. What a phase waits for outside the module is §18.1's cross-cutting table, and what it waits for inside
the module is §18.2's diagram. An exit criterion that depends on an open decision names it, with its recommended
default.

| Phase | Endpoints (rough) | Exit criteria |
|---|---|---|
| P1a, P1b | §19.3 | §19.10 |
| PX-1 | platform approvals only | see §18.3.1 |
| P2 | `/purchase-requests`: list, get (`.view` or `.approve`), `/awaiting-decision` (`.approve`), create, `PATCH` draft, `/:id/submit`, `/:id/decide`, `/:id/return` (OD-72 B), `/:id/cancel`, `/:id/cancel-remainder` (OD-28); attachments (§11.5); the information-copy paper if OD-59 has PRs printed (on `.view`) | A PR is decided on a chain written at `/system/approvals`. Submission follows OD-19's answer for the PR's own Unit (recommended default: A, refused when no chain of the type matches that Unit or no rung is staffed; §18.1, A1). The service refuses the §6.6 pairs OD-21 adopts (recommended default: B; for PRs, pair A1: the requester, creator and submitter never decide, and pair B1: one decider per round). Of two concurrent decisions on one rung, one appends and the other is refused (the conditional append, §5.1.3). Approvers are notified. The requester's screen refreshes on the decision once PC-7 has landed; until then the requester's reads refresh on navigation and after `staleTime` (30 s, `apps/web/src/shared/lib/query-client.ts:18`; §9.5). Numbers stay gap-free under concurrent submits. |
| P3 | `/purchase-requests/awaiting-sourcing` (derived); `/rfqs` (list, get, create from PR lines, patch, `/:id/issue`, `/:id/close-bidding`, `/:id/award`, `/:id/cancel`, papers on `.view`); quotations, every route nested under `/rfqs/:id/quotations` (record with their file, patch, withdraw; §3.3); their files at `POST /rfqs/:id/quotations/file` (upload first) and `POST /rfqs/:id/quotations/:quotationId/file` (replace) (§11.4); the comparison (derived); `/procurement-policy` if OD-23 A; the RFQ export if OD-60 A | An RFQ runs `draft → issued → evaluating → awarded` (§5.5). Quotation files are guarded (§11.3) and uploaded first (§11.4). `expired` is derived, never stored. Concurrent recordings keep one live quotation per supplier per RFQ, if OD-23 keeps that rule (recommended default: yes, `ux_rfq_supplier`, §2.5). |
| P4 | `/purchase-orders` (list, get (`.view` or `.approve`), `/awaiting-decision` (`.approve`), create, patch draft, `/:id/submit`, `/:id/decide`, `/:id/return` (OD-72), `/:id/print`, `/:id/issue`, `/:id/close` (short-close), `/:id/cancel`, `/:id/cancel-remainder`, signed copy); `/procurement-policy` (the ATM `asSettingsEditor` precedent, `apps/api/src/modules/atm/shared/settings-authority.ts:29-32`); the PO export if OD-60 A | A PO is decided on the chain of the request type stamped at submission (OD-18; recommended default: A, the band's `administration.purchaseOrder.band<N>`). PR `orderStatus` moves in the PO's transaction. Two concurrent POs never claim more than a PR line's open quantity, and a PO's rejection, return or short-close gives its claims back in the same transaction. The service refuses the §6.6 pairs OD-21 adopts (recommended default: B; here pair B3, the awarder never approves the PO, besides pairs A1 and B1). The paper is numbered and re-printable (OD-59). Money is in minor units (`packages/contracts/src/modules/hr-payroll-money.ts`). |
| PX-3 | none: the CI job only (`.github/workflows/ci.yml:16`; PC-9) | `ci.yml`'s one job is split into parallel jobs (static gates; contracts and web tests; API unit; API integration, sharded), each with its own `timeout-minutes`; every step still runs as a required check, and the longest job of a green run on `main` finishes in under 30 minutes. It lands before P5 brings the heaviest suites (D-18; A9; RK-01). |
| P5 | `/stock-balances` and `/stock-movements` (reads, §3.3); `/reports/{stock-balance, stock-movements, item-card, warehouse-card, low-stock, stock-integrity}` (§14.5); `/opening-balances` (create, patch, `/:id/post`, `/:id/cancel`); `/goods-receipts` (create, patch, `/:id/post`, `/:id/cancel`, `/:id/print`, signed copy, attachments) and the receivable PO lines (§7.10); `/supplier-returns` (create, patch, `/:id/post`, `/:id/cancel`); exports if OD-60 A | see §18.3.2 |
| P6 | `/material-requests` (as PRs, with get (`.view` or `.approve`) and `/awaiting-decision` (`.approve`)); `/stock-issues` (create, patch, `/:id/post`, `/:id/cancel`, `/:id/print`, signed copy); `/stock-returns` (create, patch, `/:id/post`, `/:id/cancel`) | An issue posts its movements and the MR `issueStatus` together. Concurrent issues never issue more than an MR line's open quantity, and concurrent returns never return more than an issue line's quantity. An own-scope requester reads only their own MRs (§7.3); who requests is OD-38 (recommended default: A, department focal points). The service refuses the §6.6 pairs OD-21 adopts (recommended default: B; for MRs, as for PRs, pair A1 and pair B1). |
| P7 | `/stock-transfers` (get (`.view` or `.approve`), `/awaiting-decision` (`.approve`) where OD-45 or OD-47.4's loss round asks for a decision, create, patch, `/:id/submit`, `/:id/decide`, `/:id/return`, `/:id/dispatch`, `/:id/receipts`, `/:id/resolve`, `/:id/cancel`); `/stock-counts` (get (`.view` or `.approve`), `/awaiting-decision` (`.approve`), create, `/:id/start`, `PATCH /:id/lines`, `/:id/submit`, `/:id/recount` (OD-51), `/:id/request-approval`, `/:id/decide`, `/:id/cancel`); `/stock-adjustments` (get (`.view` or `.approve`), `/awaiting-decision` (`.approve`), create, patch, `/:id/submit`, `/:id/decide`, `/:id/return`, `/:id/cancel`), unless A11 brought them into P5; papers on `.view` (§11.6) | see §18.3.3 |
| P8 | `/supplier-invoices` (create, match, hand over); `/finance-handoffs` (list, get, signed copy); registers; `/reports/received-not-invoiced` (§14.5) | The handoff record and its signed memo are the source: a future consumer can rebuild its state from `finance_handoffs` (§12.5). No handoff event is emitted until a consumer exists (§12.11). When one does, the event commits with its row through the outbox, after PC-1 (§18.1). `ux_supplier_invoice` refuses a second hand-over of one invoice. The service refuses the §6.6 pairs OD-21 adopts (pair B4: a GRN's poster never hands over its invoice; the further pair invoice recorder ≠ hand-over actor, recommended default: enforce, §12.4). |
| P9 | `/dashboard` (`authorizeAny` over the section keys; a section whose key the caller lacks is `null`, §14.2), `/reports/*` (cross-document), the nightly integrity check | `/administration` stays unguarded on the web, as IT's, ATM's and Operations' indexes are (§13.3, §19.5); the API gates the dashboard's tiles per section, and each tile reads through its view key's scope. The integrity check reports zero drift on staging. |

#### 18.3.1 PX-1 exit criteria

1. One test per defect fails before the fix and passes after (§15.2.1):
   - R1, a pinned request keeps its chain's shape when the chain is edited or deleted;
   - R2, an all-unstaffed chain is reported at submission and at decision;
   - R3, an expired assignment cannot decide;
   - R4, an override outside its reach is refused;
   - R5, the host records the decision after its own commit, with its document id;
   - R8, only `active` accounts count as approvers, so a rung staffed only by accounts that are not `active` reads as
     unstaffed;
   - R9, a chain save that names a key outside its type's `permissionKeys`, or carries a stale client version, is
     refused.
2. `approval.service.ts` and `approver-lookup.ts` gain specs (none today, §15.2.1 R12).
3. An integration spec writes a chain through `PUT /api/v1/platform/approvals`
   (`apps/api/src/platform/approvals/approval.routes.ts:28-34`, mounted at `apps/api/src/app.ts:226`) and drives a
   leave request through `pendingApproval` to a decision. That is the engine path's first integration coverage:
   `apps/api/tests/integration/hr-leave.spec.ts` never writes a chain, so every request there runs leave's pre-engine
   statuses (`pendingManager`, `pendingHr`).
4. Requests submitted before the deploy keep reading their chain live; a backfill would be a D-17 operator migration.
5. R5's after-commit audit is opt-in per host (a PX-1 proposal, §20), so leave, today the engine's only host
   (`leave-request.service.ts:66`), keeps its behavior, and its unchanged suite staying green is a second check that
   nothing else moved. Moving leave onto it is a separate HR slice.
6. The new platform ADR "Money approvals on the platform engine" (§20) is accepted, in a documentation pull request
   before PX-1's first code pull request.

#### 18.3.2 P5 exit criteria

1. Σ movements = Σ balances after concurrent posts (Invariant I, §2.4.4). Balance rows are ensured outside the posting
   transaction and change only inside it, by guarded `$inc`; a first-use race on one (warehouse, item) leaves one row.
2. Negative stock follows OD-53 (recommended default: A, never, so an overdraw race answers `[201, 422]`,
   `apps/api/tests/integration/it-consumables.spec.ts:600-615`).
3. Concurrent GRNs never receive more on a PO line than OD-32 allows (recommended default: A, its open quantity), and a
   GRN post racing its PO's close either commits whole or is refused.
4. An opening balance must be its row's first movement: a second one for one (warehouse, item), or one on a row that
   has already moved, is refused with `ADMINISTRATION_OPENING_BALANCE_NOT_FIRST`, concurrent ones included
   (`lastMovementAt: null`). Its legs are stamped at posting like every other leg: `at` is the posting instant, and
   `asOfDate`, the counted date, is printed, never the movement's `at` (§2.4). Posting each warehouse's opening balance
   before its first other posting is a go-live procedure (§15.3.5 c); a row that moved first takes its opening stock
   through an approved `adjustmentIn` (A11).
5. A GRN post moves the PO and the ledger in one transaction; a GRN that closes its PO adds one audit row on the PO,
   and each posting signals `administration.stock` once per touched branch. GRN and opening-balance movements carry
   `unitCostMinor` and `currency`.
6. The service refuses the §6.6 pairs OD-21 adopts (pair A2: a PO's approver never posts its GRN; under OD-63 A, the
   further pair opening-balance drafter ≠ poster, recommended default: enforce).
7. Movements have no update or delete path (guard spec).
8. RK-33's P5 measurement passes on staging when, with 5 concurrent 100-line postings in one series, every posting
   commits, none exhausts the driver's 120 s retry, and the slowest commits within 5 s; otherwise per-branch series
   (OD-58 B) are adopted before P5 ships.
9. The ledger ADR (§20) is accepted before the phase's first code pull request.

#### 18.3.3 P7 exit criteria

1. The §2.4.5 arithmetic holds. Both branches read and are signaled (§7.4).
2. Under OD-48 (recommended default: A, freeze) the freeze is bucket-aware (§2.4.6): a frozen row refuses its onHand
   legs, receipts and outflows alike, with 422 `ADMINISTRATION_STOCK_FROZEN`, while a dispatch into a warehouse under
   count passes and waits in its `inTransit` bucket, and a loss passes.
3. A count's cancel and its posting release the freeze in the same transaction; under OD-51 A (the recommended
   default) a rejection is a recount and keeps the freeze.
4. A transfer closes only when every line's in-transit remainder is zero, and a pure liveness spec shows that from
   every reachable line state, a `returnNotArrived` resolution included, received + returned + lost = dispatched can
   still be reached (§5.9).
5. No chain is required at a transfer's creation. A `writtenOff` resolve, which opens a loss round, is refused under
   OD-19 A while no `administration.stockTransfer` chain with a staffed rung covers the transfer's Unit, until one is
   configured, and OD-61's stuck notice names the transfer (§5.9). Under OD-45 A, an intra-branch transfer goes
   `draft → approved` with an empty trail and an audit row that says no approval was required.
6. The service refuses the §6.6 pairs OD-21 adopts (recommended default: B; pairs A1 and B1 on every transfer, count
   and adjustment round; pair A3: a counter, a line's `countedByUserId` or its recount's `recountedByUserId`, never
   approves the variance; pair B2: the dispatcher never receives, with B1's small-branch escape, another holder of the
   key or a higher rung; the further pair receiver ≠ resolver of a shortage, OD-47.2 A, recommended default: enforce).
7. RK-33's P7 measurement passes on staging when a count start and a count posting on the largest warehouse (§2.4's
   assumed size) each commit within 10 s alongside a concurrent posting; otherwise counts are split by category scope
   (OD-48).
8. The two-branch ADR (§20) is accepted before the phase's first code pull request.

The 5 s and 10 s limits are this design's thresholds, set against §2.4's assumed volumes; the phase's re-detail
re-sets them if OD-85's volumes differ.

### 18.4 The slicing rule per pull request

- **The unit.** "Each slice = contracts + api + tests, PR-reviewed; web follows"
  (`docs/12-planning/it-module-design.md:1477`). IT-1 was contracts, scaffold and manifest, nav category, catalogs,
  vendors and the asset register (`:1481`). ITW-1 shipped its screens: home, assets, scan, asset detail, catalogs and
  vendors (`apps/web/src/modules/it/routes.tsx:6-14`; `CHANGELOG.md:6323`), although the plan's ITW-1 was scaffold
  and navigation (`it-module-design.md:1487`). Phase 1 here is the same pair, cut finer (§19.1).
- **Inside a phase.** If OD-81 lets a phase ship as several pull requests (recommended default: A), one pull request
  per feature (a feature folder, §3; e.g. P1a.1–P1a.3, §19.1), the API pull request before its web pull request;
  otherwise these are the steps of the phase's one pull request. A platform slice (PX-*) or a cross-cutting
  prerequisite (§18.1) is never mixed with module code.
- **Size.** CONTRIBUTING says "> ~500 changed lines should be split" (`CONTRIBUTING.md:53`), and BD-006 says one
  capability per sprint (`docs/01-domain/business-decisions.md:121-133`). Practice has drifted to pull requests of
  17,501, 34,022 and 28,614 added lines (`c97667f`, `74264cb`, `264ee87`). A feature with its tests and the coupled
  files below exceeds 500 lines even when cut six ways (an estimate). Recommended under OD-81: the IT model, with each
  pull request stating its size and why its coupled files travel together.
- **Coupled files.** A pull request carrying the left column without the right is red or silently wrong. Two pairs
  cross workspaces: an API slice carries web invalidation rows, and a web slice carries the API navigation seed and its
  pins. "Convention" means a hand-written list: nothing fails if the file is left out of it.

| If the pull request adds… | it must also change… | What catches an omission |
|---|---|---|
| a manifest or pages | `MODULES` in `scripts/check-page-registry.mjs:65` | a silent CI skip; boot validation in every suite |
| an audited entity | `REALTIME_TOPICS` **and** the web `INVALIDATION_REGISTRY` | `realtime-registry.spec.ts:100-129`; `realtime.spec.ts:166-215` |
| a path matching `/employeeid/i` | `apps/api/src/workforce-reset/targets.ts:133`; if `keep`, the integration `untouched` list and the `includeRecruitment` count, and by precedent the keep list in `targets.spec.ts:76-91` (`c97667f`) | `targets.spec.ts:50-52`; `apps/api/tests/integration/workforce-reset.spec.ts:223-243, :361` |
| a path ending in `name` (case-insensitive, subdocument arrays included) on a `keep` collection | `CLASSIFICATION` in `apps/api/src/modules/hr/employee-management/employees/employee-name-copies.ts` (`scrub` with `by`, or `leave`), and for a scrub the pinned list in `employee-name-copies.spec.ts:43-60`, in the module's own pull request, reviewed by HR's owner (§18.1) | `employee-name-copies.spec.ts:30-33`: `nameCopiesToScrub` throws on an unclassified path (`employee-name-copies.ts:268-275`) |
| an `emit(...)` | the `packages/contracts/src/events/catalog.ts` source and lexicon, the `catalog.spec.ts` declared list | `event-publishers.spec.ts:165-170`; `catalog.spec.ts:181-195` |
| an audit verb (OD-82's `approvalDecision`; `administrationPrint`, §11.6.6) | `AUDIT_ACTIONS` + `systemAdmin.users.audit.<verb>` in en and ar; RK-29's deploy order | `system-admin-i18n.spec.ts:113-127`; `audit-screens.spec.tsx:361-368` |
| a `notify()` call | the seeded template and the module's seed-coverage spec (the `hr.seed.spec.ts` shape); an `ENTITY_ROUTES` link (`packages/contracts/src/platform/notification-target.ts:39-45`) | the module's spec only. A missing template makes `notify()` throw (`notification.service.ts:112-117`); a caller that swallows the error, as leave does (`leave-request.service.ts:710`), sends nothing and reports nothing (A3). A missing route opens the inbox instead (`notification-target.ts:54-70`) |
| a notification category (OD-61 B) | `NOTIFICATION_CATEGORIES` (`packages/contracts/src/platform/notifications.ts:8-19`) + `systemAdmin.templates.category.<c>` in en and ar | `system-admin-i18n.spec.ts:56-60, :116-127` |
| a nav row | its route, `seed-navigation.spec.ts:81`, `auth-seed-login.spec.ts:37` (+ `:142-151`, `:291-298`, `:315` for a category; and `apps/web/src/platform/navigation/module-icons.spec.ts:49-58`, `:65-74` for its module tile) | two specs pin 140 rows (136 at `b03522f`) |
| a nav icon key | the registry in `apps/web/src/platform/navigation/app-icon.tsx` and, for a new glyph, `apps/web/src/shared/ui/icons.tsx` | the module nav spec (Operations precedent); otherwise an unknown key falls back silently (`app-icon.tsx:106-109`) |
| a `*Page.tsx` | its class in `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts` | the partition, `:502-506` |
| a module error code | `packages/contracts/src/errors/index.ts`, module-prefixed (`ATM_WORK_BRANCH_REQUIRED`, `:475`), and its en and ar text in the shared `FRIENDLY` table (`apps/web/src/shared/lib/errors.ts`) | the module's case in `apps/web/src/shared/lib/errors.spec.ts` (Operations' precedent, `:87-127`) |
| a printed paper | the list in `apps/web/src/shared/lib/print-window.spec.ts:138-155` | convention (`c97667f` added its paper); only the global no-script rule (`:128-136`) fails CI |
| a server export | the list in `apps/api/src/shared/utils/stream-rows.spec.ts:110-123` | convention, as for papers |
| a module setting | `registerAdministrationSettings()` at module import; `settings-inventory.spec.ts` (its registrations, `:41-50`, and the count of 64, `:89-103`), `SettingsPage.spec.tsx` (its `DECLARED_KEYS` and the count of 73, `:285-293`; a title and a description in both languages for every declared key, `:296-300`), an `administration` department, its sections and placement rules (`apps/web/src/modules/system-admin/settings/lib/settings-catalog.ts:12-32, 43-110`) and labels | the two count pins; without the department, rows fall under "Other" |
| the stock ledger (P5) | the `no-restricted-imports` rule that keeps `warehouses/stock/*.model` and `*.repository` behind `stock/index.ts` (`eslint.config.js`, payroll's two-ports precedent `:109-140`; §3.7) | lint |
| ESS keys (OD-16 B, OD-38 B) | the four ESS declarations in `modules/hr`, in an HR slice | `apps/api/src/modules/hr/ess-grants.spec.ts` |
| a go-live model, an operator CLI, or `departmentId` inside a sub-document array | `sync-indexes.models.ts` for a model reached only from `server.ts` and `worker.ts` (not one in `administrationModels`, which loads through `./modules`, `sync-indexes.models.ts:4-11`); `tsup.config.ts` and the CLI lists; the exact list in `references.spec.ts:188-200` | `sync-indexes.models.spec.ts:61-74`; the CLI lists are convention (`operator-cli-safety.spec.ts:16-22` checks only the CLIs it names); `references.spec.ts`; §7.7 |

### 18.5 Gates every slice passes

All steps ran in one CI job, where the first failure skipped the rest, until PX-3 split it (§18.3; §22, "PX-3 built"):
the static gates and the build, the contracts' and the web's tests, the API's unit specs and its integration specs in
four shards now run as parallel jobs, and the `ci` check passes only when every one of them passed
(`.github/workflows/ci.yml`). Within a job the first failure still skips the rest of that job.

| Gate | Command | First phase it checks | What a slice does |
|---|---|---|---|
| Secrets | `node scripts/check-secrets.mjs` | P1 | no JWT-shaped fixtures, no supplier credentials |
| Contracts build | `npm run build -w packages/contracts` | P1 | exports from `index.ts` with the `.js` suffix |
| Lint | `npm run lint` | P1 | no `console`, floating promises or `any`. The boundary rule allows `modules → modules` (`eslint.config.js:73`) and its element typing does not stop the imports it disallows: 120 module files import `infrastructure/` (RK-02). So the module isolation spec (§19.7) and review keep out imports of `modules/it`, `fleet`, `hr` and `atm`. From P5, the ledger-door rule (§18.4). |
| Typecheck | `npm run typecheck --workspaces --if-present` | P1 | strict, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`; integration specs included |
| Permission matrix | `node scripts/gen-permission-matrix.mjs --check` | PX-1, only if a platform key changes | module keys never appear. A hand-written Administrative Affairs section in `docs/06-security/permission-matrix.md` would revive governance rule 2 (`:105`), which no module since Recruitment has followed (§6.1): new practice, settled at approval (§19.2) |
| Flag expiry | `node scripts/check-flag-expiry.mjs` | only if a feature flag ships (none: D-19) | owner + `expiresAt`; `settings-inventory.spec.ts:160-166` changes |
| Page registry | `node scripts/check-page-registry.mjs` | P1 | literal module and page ids in every `declarePermissions` call; the parsed `administrationPages` shape |
| Automation templates | `node scripts/automation-templates.mjs` | only if a template ships | none planned (engine off) |
| Formal Arabic | `node scripts/check-formal-arabic.mjs` + web spec | P1 | labels, i18n, server messages and papers formal: «إدارة», never «ادارة». A verbatim owner paper also changes the four-file pin (`formal-arabic.spec.ts:101-109`, OD-59). |
| Tests | `npm run test -w …` (contracts, api, web) | P1 | rules in pure specs; integration only for transactions, scope, concurrency and authorization |
| Build and bundle | `npm run build` | only if a slice adds a CommonJS runtime library (none planned) | externalize it (`apps/api/tsup.config.ts:68`; the reason, `:51-67`) |
| Dependency audit | `node scripts/dependency-audit.mjs` | every pull request | keep the waiver valid (§18.1, RK-09) |
| Event reachability | `node scripts/check-event-reachability.mjs` (not in CI) | P2 | CI already fails on a `stable` event nothing references (`apps/api/src/platform/kernel/event-publishers.spec.ts:180-185`). Run the script locally for an event that is referenced but never emitted (the dependency audit's finding F1, D-13) |

The architecture guards start checking in this order:

- **P1:** route-param validation, outbound-only fetch, both realtime registries, page header without subtitle,
  ungated reference options, remembered filters, platform routes exist, workforce reset (the keeper), single-brace i18n
  placeholders (`apps/web/src/platform/localization/placeholders.spec.ts`), and runtime import safety
  (`apps/api/src/runtime-import-safety.spec.ts`: the module joins the `./src/modules/index.ts` graph, which must load
  outside vitest).
- **P2:** the event catalog and publishers; the audit-verb and category label specs if OD-82 adds a verb or OD-61 a
  category. Templates are checked only by the module's own seed-coverage spec: the platform's spec covers its three
  built-ins (`apps/api/src/platform/notifications/notification.builtin-templates.spec.ts:36-37`).
- **P3–P4:** money format and money input; print window (the global no-script rule; its list is convention); the
  settings inventory (with the first signatory paper: P3, or P2 if OD-59 prints PRs, §11.6.5; again with the policy
  settings: P4, or P3 under OD-23 A); the audit-verb label specs with `administrationPrint`, which ships with the first
  paper of record (P4 under OD-59 A, §18.1).
- **P5:** the ledger-door lint rule; stream rows (convention) for server exports under OD-60 A. A go-live step under
  OD-63 B changes `server.ts` and `worker.ts` only: its run model is in `administrationModels`, so
  `sync-indexes.models.ts` and its spec gain nothing (§18.4).
- **P6:** nothing new in CI. D-CC-3 (OD-41) is a recorded decision whose spec reads five named models only
  (`apps/api/src/platform/organization/cost-centers/cost-center-guards.spec.ts:76-88`), so review, not CI, enforces it.
- **P7:** module specs rather than global ones: the two-branch scope guard (§7.4), and one "is locked" predicate per
  lock, specified over every status (RK-27); print window for the transfer and count papers.
- **P8:** the money guards on invoice screens; stream rows for invoice exports under OD-60 A. The publishers spec's
  payload-key check (`event-publishers.spec.ts:198-216`) applies only once the handoff event ships with a consumer.
- **P9:** nothing new (§18.3).

---

## 19. Recommended Phase 1

### 19.1 Scope and pull requests

Phase 1 ships master data and nothing that moves stock or money. It is the IT-1 + ITW-1 equivalent, in six pull
requests if OD-81 lets a phase ship as several (else six steps of one). The design was drift-checked against `main` at
`9efdcbd9` before its first pull request (§22). Each Phase 1 pull request still uses the pins, counts and line numbers
the code holds when it is written, since other modules keep merging; a moved pin is re-pinned in that pull request,
and only a change of behavior is a design question.

| Pull request | Content | Depends on |
|---|---|---|
| **P1a.1** | Catalog contracts. Scaffold: manifest (with `name` and `pages`), seed, the model list the seed passes to the shared `syncDeclaredIndexes` (no copied builder; the seed logs its report and holds no state, §15.3.2), `shared/collection-ready.ts`, which every repository with a `ux_*` index awaits before its first write (RK-03), `shared/org-authority.ts` over the shared check (PC-12), the module isolation spec. Units (`administration_catalog_items`, kind `unit`) and item categories, each name stored with its `nameKey`, folded by the shared `foldName` (PC-13). Registries: module index, page-registry list, two realtime topics with their web rows (under `administrationCatalog.manage` until P1a.2), role-matrix module label. | PC-12, PC-13; OD-04, 06, 07, 62, 67 (role titles), 78, 81 |
| **P1a.2** | Items, with `shared/counter.model.ts` (built with PC-13's shared counter factory), `shared/document-number.ts` and the contracts code formatter for the `ITM-` code (OD-05 A; with typed codes, no counter until P2); one topic; the two catalog topics move to `administrationItem.view` (§9.2); the catalog read gate widened to `authorizeAny('administrationItem.view', 'administrationCatalog.manage')`. Under OD-68 A, the go-live load of units, categories and items (§19.8). | P1a.1; OD-05, 08, 09, 68 (field set and, under A, the owner's files) |
| **P1a.3** | Warehouses, on the shared fail-closed branch-scope rule (PC-12; the module's own `shared/branch-scope.ts` holds only its `activeBranchIds` loader until its two-branch helpers arrive, P5 and P7), the branch-options read (§19.3), the `people/` keeper picker, one topic with a branch signal, the workforce-reset classification. | P1a.1, PC-12; OD-10, 64 |
| **P1a.W** | Web: the `/administration/*` mount, home, catalogs, items and item detail, warehouses screens, i18n (`administration.module.*`, `administration.nav.*` and the feature keys), the nav category with four rows and its pins, two new icon glyphs (`box`, `warehouse`), remembered filters, module guards, nav spec. | P1a.1–3; OD-62 (names), OD-62.1 (tile glyph), 67, 83 (default B applied unless the owner objects) |
| **P1b.1** | Suppliers: contracts, API, topic, tests, the `SUP-` code and its counter (OD-05 A), the categories read gate widened for supplier editors (if OD-11 keeps `categoryIds`), supplier papers (if OD-11 keeps them: category, authorizer, three endpoints). Under OD-68 A, the go-live load of suppliers (§19.8). | P1a.1, and P1a.2 for the counter under OD-05 A; the supplier-registry ADR, accepted (§20); OD-01, 11, 12, 68 (field set and, under A, the owner's files), and 76, 77 if OD-11 keeps supplier papers (§16.2) |
| **P1b.W** | Suppliers screen and supplier detail (with a documents card under OD-11), nav row, pins. | P1b.1, P1a.W; OD-67 |

### 19.2 What Phase 1 needs from the owner

| Piece | As designed when… | Otherwise |
|---|---|---|
| Item and supplier codes, `administration_counters` | OD-05 (recommended default: A): generated `ITM-{seq:5}` and `SUP-{seq:5}` (counters `item:global`, `supplier:global`, §2.8); typed short codes for warehouses, categories and units | B: a counter per master kind, warehouse and category codes included. C: typed codes everywhere, each a unique index partial on live rows, and no counter until P2 |
| Two category levels | OD-06 (recommended default: two levels) | n levels: parent-chain and cycle rules grow (a materialized `path`, §2.3.3) |
| One base unit | OD-07 (recommended default: a base unit only) | conversions: one sub-document, one pure spec |
| Integer quantities and levels | OD-08 (recommended default: integers) | B: decimals per unit as scaled integers; every rule and report scales (OD-08) |
| Item-level min / reorder / max | OD-09 A, or C starting with A (recommended default: C, starting with A) | B: a per item × warehouse threshold record from P5, a new collection with its own writes (OD-09 B; §2.3.4). Never the balance projection, whose only writer is the posting transaction. None in P1 |
| Organization-scope check on master-data writes | OD-04 (recommended default: A, central) | not called; any key holder maintains (`it_vendors` precedent) |
| Non-stock items | not in P1: `stockTracked` joins with OD-14's answer (recommended default: C, a non-stock kind), absence-safe (§2.3.4) | — |
| Keeper (`responsibleEmployeeId`), `people/`, reset classification | OD-10 keeps a keeper (recommended default: A) from P1a, as the owner's brief lists «Warehouse manager / responsible person» in warehouse master data (OD-10's timing sub-question, recommended default), and OD-64 A, `keep` (recommended default: the warehouse is a record that names its keeper) | a keeper from P5 (OD-10's cheaper timing) or none: none of the three in Phase 1. With a keeper, `purge` for this collection (OD-64 C, purge all) would delete the warehouse rows the ledger and every document cite (`apps/api/src/workforce-reset/targets.ts:28-39`: a purged row "goes"), so here the coherent alternative to `keep` is storing no keeper |
| Warehouse `departmentId` | OD-10 A (recommended default): an optional owning department, reference-only (§2.3.5); writes stay `keyReachesBranch` (§7.2) | if OD-10 makes the department a write axis (OD-10's department sub-question, (ii)), writes use `keyCoversUnit` (`apps/api/src/shared/types/index.ts:157-181`), and a home-only department holder writes the warehouses of their own department (§19.7) |
| Suppliers (P1b) | OD-01 (recommended default: C); OD-11, OD-12 answered | A or B: the registry slice of §20; B adds an operator-run migration, approved separately (D-17) |
| Supplier papers | OD-11 keeps them (recommended default: A) | no category, no authorizer, no paper endpoints (§11.2) |
| Seeded role bundles | OD-78 (recommended default: A, §6.5's ready-made roles), seeded as managed roles (D-20) through `rbacService.ensureManagedRole` (`apps/api/src/modules/gold/gold.seed.ts:40-44`); a bundle is created, with its OD-67 title, in the first pull request that gives it a key (§19.8) | keys reach super-admin only (`apps/api/src/platform/rbac/rbac.service.ts:599`) |
| Nav name, order, sections | OD-62 (recommended default: A, «الشئون الإدارية» / Administrative Affairs, sort order 29, sections later); the launcher tile wears a box (OD-62.1, recommended default: A) | sections now (§13.2): `APPLICATION_SECTION_DEFAULTS` gains the entry before `HR: [`, or the span the spec reads is bounded (pin #3, §19.7); another tile picture the owner names (OD-62.1 B); the Procurement section ships with P1b.W's supplier row |
| Screen terms | OD-67, the role titles before P1a.1 seeds the roles | i18n edits only; a role title changed after seeding is renamed by hand or by a run-keyed step (§19.8) |
| Page frame, shared pieces | OD-83: default B (the board frame on registers) applied unless the owner objects; `Fact` and the catalogs tablist rebuilt page-local after IT's pattern (D-21; §19.8), `ReferencePicker` with `ItemPicker` in P2 | A: plain `PageContainer` |
| Rollout | OD-80 answered before the module's roles are assigned in production: a pilot branch or all branches. It gates no code: the build carries no gate either way, and a pilot runs by role assignment (D-19) | — |
| Data load | OD-03; OD-68 answered B (§16.12): master data is typed in on the screens, so no go-live step ships in Phase 1 and the §19.8 rows marked "if OD-68 A" do not apply | a later load from files (OD-68 A, a versioned go-live step, IT `go-live/`) or an in-app import with preview (OD-68 C), each its own change |
| Permission-matrix section | adopted at approval by the owner or reviewers: an Administrative Affairs section in `docs/06-security/permission-matrix.md` under governance rule 2 (`:105`), per phase | not adopted: §6.2 is the module's matrix, as the owner's brief item 5 asks |

A non-recommended answer to any row above re-opens Phase 1 for the parts it names: the §19.1 rows, §19.3
routes, §19.4 contracts, §19.7 specs, §19.8 files and §19.10 criteria those parts touch are re-detailed, design-reviewed
and recorded in §22 before the first pull request that carries them. The freeze then covers the revised §19.

### 19.3 API endpoints

Under `/api/v1/administration`; each route is `authenticate → authorize → validate → asyncHandler`
(`apps/api/src/modules/it/vendors/vendor.routes.ts`).

| Method and path | Gate | Notes |
|---|---|---|
| `GET /catalog-items?kind=unit`, `GET /item-categories` | `authorizeAny('administrationItem.view', 'administrationCatalog.manage')` | manage alone until P1a.2. The IT precedent: "Managing a catalog you cannot read is not a permission boundary, it is a broken one" (`apps/api/src/modules/it/catalog-items/catalog-item.routes.ts:26-45`). P1b.1 adds `administrationSupplier.create` and `.edit` to the categories read if OD-11 keeps `categoryIds` (§7.1: picker gates grow with the keys that need them) |
| `POST`, `PATCH /:id` on `/catalog-items`, `/item-categories` | `administrationCatalog.manage` + org authority (OD-04) | deactivate = `isActive: false` with `version` |
| `GET /items`, `GET /items/:id` | `administrationItem.view` | server-side `search` over code, name and barcode (ADR-019 rule 5; §19.4); resolve-by-id not filtered on active |
| `POST /items`, `PATCH /items/:id` | `administrationItem.create` / `.edit` + org authority | under OD-05 A the `ITM-` code is taken inside the create transaction |
| `GET /warehouses`, `GET /warehouses/:id` | `administrationWarehouse.view` | fail-closed (§7.2); a `branchId` filter only narrows, else 400 `OUT_OF_REACH` (`apps/api/src/modules/atm/shared/branch-scope.ts:60-76`); 404 outside reach |
| `POST /warehouses` | `administrationWarehouse.create` | `keyReachesBranch` on the body's branch (OD-10 A, §19.2) |
| `PATCH /warehouses/:id` | `administrationWarehouse.edit` | scoped load, then reach. `branchId` is not editable: the P5 ledger copies it onto every row, as in IT ("an item never changes branch", `apps/api/src/modules/it/consumables/consumable-history.ts:233`). Re-homing is OD-10's question. |
| `GET /warehouses/branch-options` | `administrationWarehouse.view` | declared before `/:id`. Every active branch, named and ordered as the branch switcher names and orders them (§13.4), each with `canView` (the reach of `administrationWarehouse.view` under the top bar's choice) and `canCreate` (`keyReachesBranch` on `administrationWarehouse.create`); a branch outside both reaches carries both false, as in the ATM register meta (`apps/api/src/modules/atm/register/register.service.ts:1297-1323`). The register's branch filter offers `canView` and the create dialog's branch `Select` `canCreate`; a filter outside reach still answers 400 `OUT_OF_REACH` |
| `GET /people`, `GET /people/:employeeId` | `authorizeAny('administrationWarehouse.create', 'administrationWarehouse.edit')` | the keeper picker (§7.8), only with a keeper |
| `GET /suppliers`, `GET /suppliers/:id` | `administrationSupplier.view` | P1b; as for items |
| `POST /suppliers`, `PATCH /suppliers/:id` | `administrationSupplier.create` / `.edit` + org authority | P1b; under OD-05 A the `SUP-` code is taken inside the create transaction |
| `POST /suppliers/:id/attachments`, `DELETE /suppliers/:id/attachments/:attachmentId` | `administrationSupplier.edit` + org authority (OD-04) | P1b, only if OD-11 keeps supplier papers: list B (§11.4), category `administration-supplier-documents`. Suppliers carry no scope field, so the authorizer finds any supplier under any scope of the key (§11.3); the organization-scope check is what keeps branch holders out |
| `GET /suppliers/:id/attachments/:attachmentId` | `administrationSupplier.view` | the bytes through `readEntityOwnedBuffer`, sent `private, no-store` (§11.5) |

There are 21 endpoints with a keeper (OD-10 A), 19 without; supplier papers (OD-11) add 3. None deletes a record
(§6.1); the one `DELETE` removes a paper's link (§11.4).

- Every `:param` route validates (`apps/api/src/infrastructure/http/route-param-validation.spec.ts:50-63`).
- Every update carries `version` and answers 409 `STALE_DOCUMENT` on a mismatch.
- Lists page at most 100 rows (`apps/api/src/shared/base/base.repository.ts:362-491`).
- Audit happens after commit (D-12).
- The warehouse DTO carries `canEdit`, because web gates are scope-blind and cannot compute per-key reach (§1.2; the
  `viewerMayDecide` precedent). For the same reason the branch-options read answers `canView` and `canCreate` per
  branch.

### 19.4 Contracts

| File | Holds |
|---|---|
| `packages/contracts/src/modules/administration-catalog.ts` | `ADMINISTRATION_CATALOG_KINDS = ['unit']`. `.strict()` create, update (with `version`) and list schemas and DTOs for catalog items, categories and items, named like `CreateItVendorSchema`. No on-hand field (ADR-024). No client `code` when codes are generated, and never a client `nameKey`: the service folds it from `name.ar` (§2.1). |
| `packages/contracts/src/modules/administration-warehouses.ts` | `ADMINISTRATION_WAREHOUSE_TYPES` (OD-10); schemas, where update has no `branchId`; a DTO with the keeper summary and `canEdit`; the branch-option DTO (`canView`, `canCreate`, §19.3) |
| `packages/contracts/src/modules/administration.ts` | no fold of its own: names are folded by the shared `foldName` PC-13 moves to `packages/contracts/src/common/` (§2.1). The master-code formatter and parser under OD-05 A (`ITM-`, `SUP-`; formatters live in contracts, §2.8 and §3.7; IT's `formatConsumableCode` shape, `apps/api/src/modules/it/consumables/consumable-number.ts:1-19`); the module-wide people query, id parameter and person DTO (§7.8 fields only). From P2 it gains the enums, events and document-number formatters (§3.7, §8.3) |
| `packages/contracts/src/modules/administration-procurement.ts` | P1b supplier schemas and DTO (OD-11, OD-12); PR, RFQ and PO shapes join later |

No events, settings keys, template keys or audit verbs. The only file-category key is
`administration-supplier-documents`, if OD-11 keeps supplier papers.

**List queries and DTO labels.** Every list takes `page`, `pageSize`, `sortBy` and `sortDir` from the shared
`PaginationQuerySchema`: `pageSize` defaults to 25, at most 100, and `sortDir` to `desc`
(`packages/contracts/src/common/index.ts:141-146`). A `sortBy` outside the list's sortable fields falls back to
`createdAt` (`apps/api/src/shared/base/base.repository.ts:367-370`); each service declares its fields, as IT's do
(`apps/api/src/modules/it/vendors/vendor.service.ts:90`). Labels resolve through `findByIdsSystem`, and the keeper
through `getDirectoryEmployees` (§19.8, the mappers).

| List | Query fields | Sortable fields | Labels on the DTO |
|---|---|---|---|
| `GET /catalog-items` | `kind` (required), `search` (code, name), `isActive` | `sortOrder`, `name.ar`, `createdAt` (IT's set less `kind`, which this list requires, `apps/api/src/modules/it/catalog-items/catalog-item.service.ts:68`) | — |
| `GET /item-categories` | `parentId`, `search` (code, name), `isActive` | `sortOrder`, `name.ar`, `createdAt` | the parent's name |
| `GET /items` | `search` (code, name, barcode), `categoryId`, `unitId`, `isActive` | `code`, `name.ar`, `createdAt` | the category's name and its parent's, the unit's name |
| `GET /warehouses` | `search` (code, name), `branchId` (narrows only, §19.3), `type`, `isActive` | `code`, `name.ar`, `createdAt` | the branch name, the keeper summary, `canEdit` |
| `GET /suppliers` | `search` (code, name), `categoryId` (if OD-11 keeps `categoryIds`), `isActive` | `code`, `name.ar`, `createdAt` | the category names (if OD-11 keeps `categoryIds`) |

### 19.5 Pages, keys and navigation

The 10 keys on 4 pages are those of §6.2–§6.3. P1a declares 7 keys on 3 pages; P1b adds `administrationSupplier.*` and
`administration.suppliers`. Pages ship in the API slice with their keys. This module's keys all name a page, so a key
whose page is missing fails boot (`unknown-page`, `packages/contracts/src/permissions/def.ts:193-199`), and a page
without a key fails boot too (`empty-page`, `:211-215`). Screens, routes and rows ship in the web slice.

| Route | Screen | Guard | Nav row (en / candidate ar) |
|---|---|---|---|
| `/administration` | `AdministrationHomePage`: tiles per grant, counts via `pageSize: 1` (IT's help-desk counts, `apps/web/src/modules/it/pages/ItHomePage.tsx:933-942`) | none (the page decides) | Administrative Affairs Home / الرئيسية → `administrationItem.view` |
| `/administration/items` | `ItemsPage` + `ItemFormDialog` | `administrationItem.view` | Items / الأصناف |
| `/administration/items/:id` | `ItemDetailPage` (§13.6 B) | `administrationItem.view` | — (opened from the list) |
| `/administration/warehouses` | `WarehousesPage` + `WarehouseFormDialog` | `administrationWarehouse.view` | Warehouses / المخازن |
| `/administration/catalogs` | `CatalogsPage` (units, categories) | `administrationCatalog.manage` | Units and categories / وحدات القياس والتصنيفات |
| `/administration/suppliers` (P1b.W) | `SuppliersPage` + `SupplierFormDialog` | `administrationSupplier.view` | Suppliers / الموردون |
| `/administration/suppliers/:id` (P1b.W) | `SupplierDetailPage` (§13.6 B; a documents card under OD-11) | `administrationSupplier.view` | — (opened from the list) |

- **Dialogs, not routes.** Create and edit are dialogs (`apps/web/src/modules/it/it-routes.spec.ts`); the detail pages
  edit through the list's dialog (§13.6 B).
- **The category.** Its English name must not be `'Administration'`, because `ensureCategory` matches `name.en`
  (`apps/api/src/seed-navigation.ts:1414-1431`). It sits after the ATM block, outside the parsed spans
  (`seed-application-sections.spec.ts:20-28`; `seed-navigation-operations.spec.ts:39-47`).
- **Sections.** None under OD-62's recommended default (A: sections later). §13.2's two sections ship only if the owner
  asks for them now (§19.2).
- **Icons.** Only registered icon keys; an unknown one falls back silently
  (`apps/web/src/platform/navigation/app-icon.tsx:106-109`). P1a.W registers two new glyphs and keys with the rows that
  name them: `box` (the category and Items) and `warehouse` (§13.1, §13.3). Units and categories use `tag`, Suppliers
  `company` and Administrative Affairs Home `home`, which exist. The launcher tile's picture is OD-62.1
  (recommended default: A, a box); the `warehouse` row glyph is the design's.

### 19.6 Realtime and audit

| Topic | Permission | Web key prefixes `['administration', …]` | Signal after commit |
|---|---|---|---|
| `administration.catalogItem` | `administrationCatalog.manage` in P1a.1, `administrationItem.view` from P1a.2 (§9.2) | `catalogs`, `items` | the audit's `create` / `update`; an explicit `update` after a (de)activation |
| `administration.itemCategory` | the same | `catalogs`, `items` | the same |
| `administration.item` | `administrationItem.view` | `items` (+ `stock` from P5) | the same |
| `administration.warehouse` | `administrationWarehouse.view` | `warehouses` (+ `stock` from P5) | the audit, plus `publishAuditedChange({ action: 'update', branchId })` after every act (`apps/api/src/modules/it/consumables/consumable-history.ts:104-111`) |
| `administration.supplier` (P1b) | `administrationSupplier.view` | `suppliers` (+ `rfqs` from P3, `purchaseOrders` from P4) | as for items; a paper link writes one `update` row (§11.4) |

- **The topic key.** A topic's key must be one a manifest declares (`realtime-registry.spec.ts:117-129`). In P1a.1 only
  `administrationCatalog.manage` exists, so P1a.2 moves the two catalog topics to `administrationItem.view`, the wider of
  their two read keys (§9.2).
- **Verbs.** Create and edit audit `create` and `update`, one row per act, through `diffChanges`. Deactivation and
  reactivation audit `deactivate` and `activate` with the `isActive` change (§5.3, §10.2), as IT's maintenance plans do
  (`apps/api/src/modules/it/maintenance/plan.service.ts:139-143`); a `PATCH` that flips `isActive` is that one row. IT
  vendors audit the same flip as `update` with an `isActive` diff
  (`apps/api/src/modules/it/vendors/vendor.service.ts:108-114`), which §10.2 does not follow. All four verbs exist,
  so `AUDIT_ACTIONS` is untouched.
- **Signals.** `activate` and `deactivate` are not among the eight broadcast actions
  (`packages/contracts/src/platform/realtime.ts:19-31`), so a (de)activation also sends
  `publishAuditedChange({ action: 'update' })` after commit, which reaches the organization room
  (`apps/api/src/platform/realtime/realtime-publisher.ts:40-74`). A warehouse sends it with its `branchId` after every
  audited act, whatever the verb (§9.1).
- **Literal refs.** One literal entity-ref helper per entity, in its `<entity>-audit.ts` (§10.1), keeps
  `EXPECTED_DYNAMIC_SITES` where it stands, 16 today (`apps/api/src/platform/realtime/realtime-registry.spec.ts:65`;
  10 at `b03522f`). A supplier paper's file uses the same literal `administration` / `supplier` pair, so it needs no
  new classification (§11.1).
- **Limitation.** Branch-scoped readers of organization-wide master data refetch on navigation, accepted ADR-029
  behavior (`docs/03-decisions/ADR-029-realtime-invalidation-over-the-audit-chokepoint.md:77-79`). From P1a.2, a
  holder of `administrationCatalog.manage` without `administrationItem.view` gets no live signal on /catalogs and
  refreshes on navigation and `staleTime` (§9.2; no seeded bundle is in that position).

### 19.7 Tests

**Pure specs first.** No database and no clock, in the shape of
`apps/api/src/modules/it/consumables/consumable-stock.spec.ts`.

| Spec | Checks |
|---|---|
| contracts `administration.spec.ts` | under OD-05 A, `ITM-00001` and `SUP-00001` format and parse; 0, negatives, fractions and overflow are refused (the `apps/api/src/modules/it/consumables/consumable-number.spec.ts` shape) |
| `shared/document-number.spec.ts` | the series keys (`item:global`, `supplier:global`) and the prefix the floor reads |
| `shared/collection-ready.spec.ts` | the first call builds once per process and later calls wait on it; a failed build throws, which refuses the write, and the next call builds again |
| the shared branch-scope spec (PC-12) | the §7.2 table, row by row: ATM's `apps/api/src/modules/atm/shared/branch-scope.spec.ts`, carried to `apps/api/src/shared/base/branch-scope.ts` with the rule; the module's `shared/branch-scope.spec.ts` covers only its two-branch helpers, from P5 and P7 |
| `shared/org-authority.spec.ts` | organization passes; every other scope and an unheld key get 403, through `assertOrganizationScope` (PC-12) |
| `catalog-item-rules.spec.ts` | a unit's `deactivationProblem`, which answers none (a unit has no deactivation rule, §5.3), and `activeFor` (§5.3, §5.16) |
| `item-category-rules.spec.ts` | depth (OD-06); no self-parent, no cycle; the parent is active; a category with children never moves; each refusal carries its `ADMINISTRATION_CATEGORY_PARENT_INVALID` detail code |
| `item-rules.spec.ts` | `minQty` ≤ `reorderPointQty` ≤ `maxQty` (OD-09); integers ≥ 0 (OD-08); inactive unit or category refused |
| `warehouse-rules.spec.ts`, `supplier-rules.spec.ts` | the type list (OD-10) and fixed branch; a warehouse's `deactivationProblem` under OD-70 (§5.3), which answers none in Phase 1, because nothing holds stock and no document names a warehouse; the OD-11 shape |
| `*-audit.spec.ts` | literal refs; `create`, `update`, `activate`, `deactivate`; the explicit `update` signal after a (de)activation, and the warehouse signal's `branchId` after every act (`consumable-history.spec.ts:152-264` precedent) |
| `people.service.spec.ts` | §7.8 fields only; new references search `employed` |
| `go-live/<list>-import.spec.ts` (OD-68 A) | the file's shape; every row passes the screen's Create schema; a row whose folded name matches a live row is that row, never a second one |
| contracts `administration-*.spec.ts` | strict schemas; unknown keys and any on-hand field refused (`packages/contracts/src/modules/it.spec.ts:390-412`); a supplier with 21 contacts is refused |
| `administration.module.spec.ts`, `administration-scope-guards.spec.ts`, `administration-indexes.spec.ts`, `administration-isolation.spec.ts` | the manifest validates and its surface is pinned (`apps/api/src/modules/atm/atm.module.spec.ts:26-80`); no permission name contains a parenthesis, which `scripts/check-page-registry.mjs` counts (ATM's guard, `atm.module.spec.ts:172-176`; §15.2.3); every repository declares its scope with a reason (the `apps/api/src/modules/hr/payroll/department-scope-guards.spec.ts` shape; `docs/12-planning/cross-module-dependency-audit.md:163-167`); the model list the seed passes to `syncDeclaredIndexes` covers every collection the module's `*.model.ts` files declare (the `apps/api/src/modules/fleet/fleet-indexes.spec.ts` shape; §15.3.2); a repository's first write awaits `ensureCollection`, so a failed build refuses the write and the next write retries (RK-03; the mock shape of `apps/api/src/modules/it/consumables/consumable-issue.spec.ts:51-67`); no file imports another module's folder (Fleet's `apps/api/src/modules/fleet/driver-profiles/drivers-are-derived.spec.ts:108-116`, widened; §3.7, RK-02) |
| web `lib/*-form.spec.ts`, `administration-{routes,i18n,api-contract}.spec.ts`, `administration-employee-picker.spec.ts` | the IT web guard trio, and IT's fourth guard: the keeper picker offers current staff only (`apps/web/src/modules/it/it-employee-picker.spec.ts`) |
| web `shared/lib/errors.spec.ts` (the module's case), `pages/{items,warehouses,suppliers}-screen.spec.tsx` | every Phase 1 code (§5.15) has en and ar text in `FRIENDLY`; the screens render (`renderToStaticMarkup`, IT's `apps/web/src/modules/it/pages/assets-screen.spec.tsx`) |

**Integration, three files (one more per loaded list under OD-68 A).** They follow the
`apps/api/tests/integration/it-consumables.spec.ts:59-270` harness, with shared module fixtures. Each refusal asserts
its code (§5.15) as well as its status; codes with details are thrown as
`new AppError(code, status, message, { details })` (`apps/api/src/shared/errors/index.ts:5-24`).

- **`administration-catalog.spec.ts`.**
  - CRUD for units, categories and items.
  - Refusals: 400 `VALIDATION_FAILED` for a schema error (`apps/api/src/shared/errors/index.ts:27-29`); 422 for a
    rule: `ADMINISTRATION_STOCK_LEVELS_ORDER` (levels out of the order `minQty` ≤ `reorderPointQty` ≤ `maxQty`, one
    detail per field out of order), `ADMINISTRATION_REFERENCE_INACTIVE` (an inactive unit or category) and
    `ADMINISTRATION_CATEGORY_PARENT_INVALID` (self, cycle, depth, an inactive parent, a category with children
    moved); 409 `ADMINISTRATION_DUPLICATE` with its field; 409 `STALE_DOCUMENT`; 403 without the key; 403 below
    organization scope (OD-04). A unit or category deactivates freely (§5.3).
  - An item viewer reads units and categories.
  - Two simultaneous creates of «قطعه» and «قطعة» → one 201, one 409 `ADMINISTRATION_DUPLICATE` (field `name`), for
    units, categories and items: the folded `nameKey` index is the race guard (`ux_kind_name_key`,
    `ux_parent_name_key`, items' `ux_name_key`; §2.1).
  - Under OD-05 A, two simultaneous item creates both answer 201, with consecutive codes. A create carrying a live
    item's barcode fails on `ux_barcode` inside its transaction with 409 `ADMINISTRATION_DUPLICATE` (field `barcode`;
    barcodes have no service pre-check, so the index is the check), and the next create takes the same `ITM-` number,
    so the series has no gap. An item is found by its barcode through `search`.
  - A category move racing a child create under it can leave three levels; it needs two organization-scope catalog
    managers on one category at once (OD-04 A) and is accepted for Phase 1; an edit repairs it.
- **`administration-warehouses.spec.ts`.**
  - An organization holder reads everything, and `X-Active-Branch` narrows it. A branch-A holder gets 404 on B's
    warehouse, on GET and on PATCH. `own` reads nothing.
  - Department grants. A home-only department holder reads their branch and cannot write while the department is
    reference-only (OD-10 A); if OD-10 makes it a write axis, they write their own department's warehouse and nothing
    else. Department copies, by role reach or ADR-032 delegation, read the copies' branches and never write (§7.2;
    RK-15).
  - A create in B with an A key answers 403, and an out-of-reach `branchId` filter answers 400.
  - The branch-options read lists every active branch, each with `canView` and `canCreate` by its own key's reach, a
    branch outside both carrying both false.
  - A duplicate code or name answers 409 `ADMINISTRATION_DUPLICATE` with its field, and a stale `version` 409
    `STALE_DOCUMENT`. Two simultaneous creates in one branch of «مخزن الأدوات» and «مخزن الادوات» → one 201, one 409
    `ADMINISTRATION_DUPLICATE` (field `name`): `ux_branch_name_key` is the race guard (§2.1, §2.3.5).
  - A warehouse deactivates freely: nothing holds stock in Phase 1 (§5.3).
  - The keeper picker answers 403 without create or edit, and an exited employee is refused as keeper with 422
    `ADMINISTRATION_EMPLOYEE_EXITED`.
  - From P1a.W, a role holding only `administrationWarehouse.view` gets exactly the Warehouses row from
    `GET /platform/me/applications` (the `apps/api/tests/integration/operations-navigation.spec.ts` precedent).
- **`administration-suppliers.spec.ts`** (P1b).
  - CRUD, search, organization scope, and resolve-by-id of an inactive supplier; a duplicate name answers 409
    `ADMINISTRATION_DUPLICATE` and a stale `version` 409 `STALE_DOCUMENT`.
  - Two simultaneous creates of «قطعه» and «قطعة» → one 201, one 409 `ADMINISTRATION_DUPLICATE` (field `name`;
    suppliers' `ux_name_key`, §2.1).
  - Under OD-05 A, concurrent creates get consecutive `SUP-` codes, and a rolled-back create leaves no gap.
  - A supplier editor reads the categories, if OD-11 keeps `categoryIds`.
  - Under OD-11 A, a paper is filed and read under the supplier's keys; a branch-scoped `administrationSupplier.edit`
    holder is refused (OD-04 A); a link to a file of another category or entity is refused (§11.4).
- **`administration-go-live-<list>.spec.ts`** (OD-68 A; the
  `apps/api/tests/integration/it-go-live-consumables-opening.spec.ts` precedent).
  - The step loads its file in one transaction and writes its run row; a second boot finds the run row and writes
    nothing; a row whose folded name matches a live row is that row.

**Existing pins** (numbered #1–#26; each one either changes or stays).

- **These change:**
  - #1 `seed-navigation.spec.ts:81`: 140 → 144 (P1a.W) → 145 (P1b.W) (136 at `b03522f`).
  - #2 `auth-seed-login.spec.ts`: `:37` (the same numbers; the breakdown comment still adds up to 139, with Operations at 18, one row behind the constant), the order list `:142-151`, the breakdown comment and its
    sum before the length assertion (`:291-298`; the comment still reads 18 Operations rows and 139, one behind the seed's
    19 and 140, so it is re-counted from `seed-navigation.ts`), the category comments `:133-141` and `:313-314`, and
    `:315` (8 → 9).
  - #2b `apps/web/src/platform/navigation/module-icons.spec.ts`: the tile list (`:49-58`) and the glyph map
    (`:65-74`) gain `'Administrative Affairs'` and `BoxIcon` (§13.1, §13.3).
  - #7 `check-page-registry.mjs:65`.
  - #8 remembered filters: seven pages. Items, Warehouses and Suppliers are COVERED; Catalogs is COVERED as
    `ItCatalogsPage` is, with `['kind']` (`apps/web/src/shared/lib/remembered-filters-coverage.spec.ts:153`); Home,
    ItemDetail and SupplierDetail are NOT_FILTER_CAPABLE (the `AtmOverviewPage` and `AssetDetailPage` precedent,
    `:285`, `:401`; `ItHomePage` became COVERED with the IT dashboard's filters, `:156`).
  - #15 `targets.ts`.
  - #16: if `keep`, `administration_warehouses` sorts first in `untouched`, which grows 13 → 14
    (`apps/api/tests/integration/workforce-reset.spec.ts:223-243`), and the `includeRecruitment` count goes 12 → 13
    (`:361`).
  - #26: new module pins: `administration.module.spec.ts`, `seed-navigation-administration.spec.ts` and the module's
    other specs of this section.
  - #3, only if OD-62 ships sections now: `seed-application-sections.spec.ts` reads from `HR: [` to the object's end
    (`:43-45`) and counts six HR sections (`:72`), so the entry goes before `HR: [`, or the span it reads is bounded.
- **These stay**, because:
  - #3 (`apps/api/src/seed-application-sections.spec.ts:20-28`) and #4
    (`apps/api/src/seed-navigation-operations.spec.ts:39-47`): the category is placed after ATM, outside both parsed
    spans (and, for #3, no sections ship under OD-62 A).
  - #5: `apps/api/src/platform/kernel/page-registry.spec.ts:16` pins hr, fleet and it only.
  - #6: `packages/contracts/src/permissions/pages.spec.ts:144-148` pins 18 platform pages and 69 platform permissions;
    no platform pages or keys change.
  - #9 (`apps/api/src/platform/realtime/realtime-registry.spec.ts:100-129`) and #10
    (`apps/web/src/platform/realtime/realtime.spec.ts:166-215`): the registries they read (`realtime-registry.ts`,
    `invalidation-registry.ts`) gain five topics; the specs themselves do not change.
  - #11 (`apps/api/src/platform/settings/settings-inventory.spec.ts:89-103`) and #12
    (`apps/web/src/modules/system-admin/settings/pages/SettingsPage.spec.tsx:285-293`): no settings. #13
    (`packages/contracts/src/events/catalog.spec.ts:181-195`) and #14
    (`apps/api/src/platform/kernel/event-publishers.spec.ts:165-170`): no events.
  - #17 (`apps/api/src/org-catalog-migration/references.spec.ts:188-200`): no `departmentId` in arrays.
  - #18: models load through `./modules` (`apps/api/src/sync-indexes.models.ts:10-11`), the go-live run model
    included, because it is in `administrationModels` (§19.8).
  - #19–#24: no printed papers, operator CLIs, server exports, audit verbs, notification categories or notification
    templates (OD-11 A's supplier file category is not a notification category): #19
    `apps/web/src/shared/lib/print-window.spec.ts:138-155`, #20 `apps/api/src/operator-cli-safety.spec.ts:16-22`, #21
    `apps/api/src/shared/utils/stream-rows.spec.ts:110-123`, #22
    `apps/web/src/modules/system-admin/system-admin-i18n.spec.ts:113-127`, #23 `system-admin-i18n.spec.ts:56-60`, #24
    `apps/api/src/platform/notifications/notification.builtin-templates.spec.ts:36-37`.
  - #25 (`apps/api/src/platform/platform-routes-exist.spec.ts:150-170`): only existing `/platform/*/options` calls.

### 19.8 The file list

C = create, M = modify; "C, M" = created in the first pull request listed and modified in the later ones; "C if …" or
"M if …" = only under that decision. Module paths are relative to `apps/api/src/modules/administration/`. Each
`x.{model,repository,service,controller,routes}.ts` group follows the IT feature shape (`it/vendors/`).

**Contracts**

| File | C/M | Pull request | Purpose |
|---|---|---|---|
| `packages/contracts/src/modules/administration-catalog.ts` + `.spec.ts` | C | P1a.1–2 | units, categories, items |
| `packages/contracts/src/modules/administration-warehouses.ts` + `.spec.ts` | C | P1a.3 | warehouses, and the branch-option DTO (§19.3) |
| `packages/contracts/src/modules/administration.ts` + `.spec.ts` | C, M | P1a.2; P1a.3 | the master-code formatter and parser (OD-05 A, P1a.2) and the people shapes (P1a.3); no fold of its own: names fold through the shared `foldName` (PC-13), so the file is created in P1a.3 if OD-05 picks typed codes |
| `packages/contracts/src/modules/administration-procurement.ts` + `.spec.ts` | C | P1b.1 | suppliers |
| `packages/contracts/src/index.ts` | M | each | `export * from './modules/administration….js'` (`:65-81`) |
| `packages/contracts/src/errors/index.ts` | M | P1a.1–3 | the Phase 1 refusal codes of §5.15, module-prefixed like `ATM_WORK_BRANCH_REQUIRED` (`:475`): `ADMINISTRATION_CATEGORY_PARENT_INVALID` and `ADMINISTRATION_DUPLICATE` (P1a.1); `ADMINISTRATION_STOCK_LEVELS_ORDER` and `ADMINISTRATION_REFERENCE_INACTIVE` (P1a.2); `ADMINISTRATION_EMPLOYEE_EXITED` and `ADMINISTRATION_DEACTIVATION_BLOCKED`, with the warehouse rule that raises it, first met once stock or documents exist (P1a.3). The transition codes of §5.15 arrive from P2 |

**API module**

| File | C/M | Pull request | Purpose |
|---|---|---|---|
| `administration.module.ts` | C, M | P1a.1; P1a.2, P1a.3, P1b.1 | manifest: `id: 'administration'`, `name` (en "Administrative Affairs", ar per OD-62), `version: '0.1.0'`, `requiresPlatform: '^2.2'`, permissions, `pages: administrationPages`, routes, collections, `eventSubscriptions: []`, seed; in P1b.1, `fileEntityAuthorizers: [supplierFileAuthorizer]` if OD-11 keeps papers (`apps/api/src/platform/kernel/module-registry.ts:43-78`) |
| `administration.module.spec.ts` | C, M | P1a.1; every later pull request | manifest validates; surface pinned |
| `administration.seed.ts` | C, M | P1a.1; P1a.2, P1b.1 | indexes first, through the shared `syncDeclaredIndexes('apply', administrationModels)` (`apps/api/src/shared/base/index-sync.ts:338-341`; §15.3.2), its report logged through `reportLines` and `reportSummary` (`:467-529`); the seed holds no state, and `collectionReady` guards each write (RK-03). Then counters (`item:global` P1a.2, `supplier:global` P1b.1, under OD-05 A); the supplier-papers category (P1b.1, OD-11); the ready-made roles OD-78 A keeps, as managed roles (D-20; `rbacService.ensureManagedRole`, `apps/api/src/modules/gold/gold.seed.ts:40-44`). A bundle is created in the first pull request that gives it a key (the master-data administrator in P1a.1; the storekeeper, procurement officer, procurement manager, Administrative Affairs manager and auditor in P1a.2, §6.5), with its OD-67 title; a title changed after seeding is renamed by hand or by a run-keyed step, because `ensureManagedRole` never rewrites a name (`apps/api/src/platform/rbac/rbac.service.ts:1646-1656`) |
| `administration-indexes.ts` + `.spec.ts` | C | P1a.1 | `administrationModels`, the model list the seed passes to the shared `syncDeclaredIndexes`; no copied builder (§15.3.2) |
| `administration.mappers.ts` | C, M | P1a.1; P1a.2, P1a.3, P1b.1 | doc → DTO; the labels of §19.4's list table via `findByIdsSystem`, the keeper via `getDirectoryEmployees` |
| `administration-scope-guards.spec.ts` | C, M | P1a.1; P1a.3, P1b.1 | scope options declared everywhere (the payroll `department-scope-guards.spec.ts` shape) |
| `administration-isolation.spec.ts` | C | P1a.1 | no import from another module's folder (§3.7) |
| `shared/collection-ready.ts` + `.spec.ts` | C | P1a.1 | `collectionReady(model)`, a copy of `apps/api/src/modules/it/mobile-lines/ensure-collection.ts:18-30`: built once per process, a failure forgotten so the next write retries. Every module repository declares `readonly ensureCollection = collectionReady(Model)`, and the bookkeeping models (counter, balances, go-live runs) hold one in their own functions (§2.1 note 10); each awaits it before its first write, and before any transaction that writes it (`apps/api/src/modules/it/consumables/consumable-history.ts:265-278`): units and categories (P1a.1), items and the counter (P1a.2), warehouses (P1a.3), suppliers (P1b.1), the balances and the ledger (P5; the ledger has no `ux_*` index but is first written inside the posting transaction) |
| `shared/org-authority.ts` + `.spec.ts` | C | P1a.1 | `assertAdministrationOrgAuthority` (§6.7), naming the module's keys over `assertOrganizationScope` (`apps/api/src/shared/base/org-authority.ts`, PC-12), which ATM's `assertAtmSettingsManager` (`apps/api/src/modules/atm/shared/settings-authority.ts:12-20`) and its bank rule ("a bank is company-wide", `apps/api/src/modules/atm/catalogs/bank.service.ts:131-138`) call |
| `shared/counter.model.ts` | C | P1a.2 under OD-05 A (P1a.1 under B, P2 under C) | `administration_counters`, the module's counter model built with the shared counter factory (`apps/api/src/shared/base/counter.ts`, PC-13): ensured outside the transaction, moved inside it |
| `shared/document-number.ts` + `.spec.ts` | C | with the counter | series keys and floors: the master codes now, document series from P2; the formatters live in contracts (§2.8) |
| `shared/branch-scope.ts` + `.spec.ts` | C, M | P1a.3 (the loader); P5, P7 (the helpers and their spec) | `activeBranchIds()`, one line over `platform/organization`'s `branchRepository` (P1a.3): the candidate list PC-12's shared `writableBranches` and `resolveWorkBranch` take, and the branch-options read's branch list (ATM's loader, `apps/api/src/modules/atm/shared/branch-scope.ts:79-82`). Then the module's own two-branch helpers, `branchScopeMatchOn` (P5) and `twoBranchScopeMatch` (P7), and the `isNeverMatch` they use (§3.5, §7.4). The fail-closed rule itself is imported from `apps/api/src/shared/base/branch-scope.ts` once PC-12 has written it there (its `branchScopeBranches` reading the shared `selectorBranches`, `apps/api/src/shared/types/index.ts:284-308`, in place of ATM's `registerScopeBranches` import, `atm/shared/branch-scope.ts:33`), so no ATM file is imported or copied |
| `catalog/catalog-items/catalog-item.{…}.ts`, `catalog-item-rules.ts` + spec, `catalog-item-audit.ts` + spec, `index.ts` | C | P1a.1 | units |
| `catalog/item-categories/item-category.{…}.ts`, `item-category-rules.ts` + spec, `item-category-audit.ts` + spec, `index.ts` | C | P1a.1 | categories |
| `catalog/items/item.{…}.ts`, `item-rules.ts` + spec, `item-audit.ts` + spec, `index.ts` | C | P1a.2 | items |
| `warehouses/warehouses/warehouse.{…}.ts`, `warehouse-rules.ts` + spec, `warehouse-audit.ts` + spec, `index.ts` | C | P1a.3 | warehouses, and the branch-options read (§19.3) |
| `people/people.{service,controller,routes}.ts`, `people.service.spec.ts`, `index.ts` | C if keeper | P1a.3 | keeper picker through `platform/directory` (`it/people/`) |
| `procurement/suppliers/supplier.{…}.ts`, `supplier-rules.ts` + spec, `supplier-audit.ts` + spec, `index.ts` | C | P1b.1 | suppliers |
| `procurement/suppliers/supplier-files.ts` | C if OD-11 | P1b.1 | category `administration-supplier-documents`; authorizer `administration/supplier` (read `.view`, write `.edit`, §11.3); the three paper endpoints, with the organization-scope check |
| `go-live/<list>-import.ts` + spec | C if OD-68 A | P1a.2 (units, categories, items); P1b.1 (suppliers) | pure: the file's shape and rows, validated with the screens' Create schemas, and the folded-name match that makes a row naming a live record that record (IT's `apps/api/src/modules/it/go-live/consumables-opening-import.ts` shape) |
| `go-live/<list>.ts` | C if OD-68 A | the same | the boot step: it creates each row through the owning feature's exported create function with its session (§3.4), so `catalog/*` and `procurement/suppliers` stay the sole writers of their collections (§3.3); every collection the transaction writes awaits its `ensureCollection` before it (`apps/api/src/modules/it/go-live/consumables-opening.ts:161-163`); a versioned run key in IT's shape (`go-live:administration-<list>-<yyyy-mm>:v1`, as `apps/api/src/modules/it/go-live/consumables-opening.ts:77-78`); the run row written last, in the same transaction; an audit `create` per row after commit |
| `shared/go-live-run.model.ts` | C if OD-68 A | the first of those pull requests | the run marker (`it/go-live/go-live-run.model.ts`), in `administrationModels`, so `sync-indexes.models.ts` does not change; otherwise it arrives in P5 under OD-63 B |
| `apps/api/assets/administration-go-live/<list>-<yyyy-mm>.json` | C if OD-68 A | the same as its step | the owner's file, reviewed with the owner before it is committed, as IT's are (`apps/api/assets/it-go-live/`; `tsup.config.ts:47` copies `assets/` into the build); no supplier contact data: contacts are typed in the app after the load (§15.3.5 d) |

**Platform registries and global specs**

| File | C/M | Pull request | Purpose |
|---|---|---|---|
| `apps/api/src/modules/index.ts` | M | P1a.1 | import and `moduleManifests` entry, with no env gate (D-19) |
| `scripts/check-page-registry.mjs` | M | P1a.1 | `'administration'` in `MODULES` (`:65`) |
| `apps/api/src/platform/realtime/realtime-registry.ts` | M | P1a.1–3, P1b.1 | the §19.6 topics; P1a.2 changes the two catalog rows' key |
| `apps/web/src/platform/realtime/invalidation-registry.ts` | M | same | their rows |
| `apps/web/src/platform/localization/i18n.ts` | M | P1a.1 | `systemAdmin.roles.module.administration` in en (`:11257-11265`) and ar (`:27194-27202`) |
| `apps/api/src/workforce-reset/targets.ts` | M | P1a.3 | classify `administration_warehouses` (OD-64) |
| `apps/api/src/workforce-reset/targets.spec.ts` | M if `keep` (optional) | P1a.3 | the keep spot list (`:76-91`), by the `c97667f` precedent |
| `apps/api/tests/integration/workforce-reset.spec.ts` | M if `keep` | P1a.3 | the `untouched` list (`:223-243`, 13 → 14) and the `includeRecruitment` count (`:361`, 12 → 13) |
| `apps/api/src/server.ts`, `apps/api/src/worker.ts` | M if OD-68 A | P1a.2; P1b.1 | each go-live step's start call, beside IT's (`server.ts:149`, `worker.ts:115`) |

**Seeds and navigation**

| File | C/M | Pull request | Purpose |
|---|---|---|---|
| `apps/api/src/seed-navigation.ts` | M | P1a.W, P1b.W | `CategoryDef` after ATM; four rows, then suppliers |
| `apps/api/src/seed-navigation.spec.ts` | M | P1a.W, P1b.W | 140 → 144 → 145 (`:81`) |
| `apps/api/tests/integration/auth-seed-login.spec.ts` | M | P1a.W, P1b.W | `:37`, `:142-151`, `:291-298`, `:315`, and the category comments `:133-141`, `:313-314` |
| `apps/api/src/seed-navigation-administration.spec.ts` | C, M | P1a.W, P1b.W | rows ⇄ routes ⇄ guard keys ⇄ icons; block placement (Operations precedent) |
| `apps/api/src/seed-application-sections.ts` | M if OD-62 wants sections now | P1a.W, P1b.W | `APPLICATION_SECTION_DEFAULTS['Administrative Affairs']`, placed before `HR: [` (`seed-application-sections.spec.ts:43-45`, `:72`); the Procurement section only with the supplier row, because a section route must be a seeded row (`seed-navigation.spec.ts:48-57`) |

**Integration tests**

| File | C/M | Pull request | Purpose |
|---|---|---|---|
| `apps/api/tests/integration/helpers/administration-fixtures.ts` | C | P1a.1 | users, scoped roles, branches, planted employees, written once (module helpers already live in `helpers/`) |
| `apps/api/tests/integration/administration-catalog.spec.ts` | C | P1a.1, P1a.2 | §19.7 |
| `apps/api/tests/integration/administration-warehouses.spec.ts` | C, M | P1a.3; P1a.W | §19.7; P1a.W adds the `GET /platform/me/applications` case (§19.10.2) |
| `apps/api/tests/integration/administration-suppliers.spec.ts` | C | P1b.1 | §19.7 |
| `apps/api/tests/integration/administration-go-live-<list>.spec.ts` | C if OD-68 A | P1a.2; P1b.1 | §19.7, one per loaded list |

**Web** (under `apps/web/src/`; module files under `modules/administration/`)

| File | C/M | Pull request | Purpose |
|---|---|---|---|
| `platform/app/App.tsx` | M | P1a.W | lazy `AdministrationRoutes`; `/administration/*` above the `/*` catch-all (`:433-447`, `:538`) |
| `routes.tsx` | C, M | P1a.W, P1b.W | `AppShell`, `RequirePermission` per route, `NotFoundPage`, route → key table |
| `api/administration-keys.ts` | C | P1a.W | the module's key subtrees (`catalogs`, `items`, `warehouses`, `people`, later `suppliers`), built with `featureKey`, `listKey` and `detailKey` (`shared/lib/query-keys.ts`, ADR-013). One file because several `*-queries.ts` share them (ATM re-declares the register's keys in `apps/web/src/modules/atm/api/atm-queries.ts:53-56` to match `register-queries.ts`); the invalidation rows repeat them as literal prefixes (`apps/web/src/platform/realtime/invalidation-registry.ts` imports nothing). A departure from ATM and IT, which keep their keys inside `*-queries.ts` (`atm/api/atm-queries.ts:46-60`, `it/api/it-queries.ts:76`) |
| `api/{catalog,warehouses,people}-{api,queries}.ts` | C | P1a.W | calls and hooks; module-own branch options, and department options if OD-10 gives warehouses a department, over `/platform/branches/options` and `/platform/departments/options` (IT `it/api/it-api.ts:142-158`; §13.6 A); the warehouses branch filter and the create dialog's branch `Select` over `/administration/warehouses/branch-options` (§19.3); people only with a keeper |
| `api/suppliers-{api,queries}.ts` | C | P1b.W | suppliers |
| `pages/{AdministrationHomePage,ItemsPage,ItemDetailPage,WarehousesPage,CatalogsPage}.tsx` | C | P1a.W | §19.5 |
| `pages/{SuppliersPage,SupplierDetailPage}.tsx` | C | P1b.W | the supplier register and record |
| `components/{ItemFormDialog,WarehouseFormDialog,UnitDialog,ItemCategoryDialog,CatalogSelect,EmployeePicker}.tsx` | C | P1a.W | dialogs and selects (IT `CatalogItemDialog`, `ItCatalogSelect`, `EmployeePicker`) |
| `components/AdministrationDialogFrame.tsx` | C | P1a.W | the Cancel / Save frame with `dismissOnOutsideClick={false}` that the four P1a.W dialogs and, in P1b.W, the supplier dialog share (§13.6 E; IT's file-local `Shell`, `apps/web/src/modules/it/components/ConsumableDialogs.tsx:137`) |
| `components/SupplierFormDialog.tsx` | C | P1b.W | |
| `components/SupplierDocuments.tsx` | C if OD-11 | P1b.W | the documents card over the module's paper routes (rebuilt from IT's `CustodyReceipt.tsx` pattern; §11.5) |
| `lib/{item-form,warehouse-form}.ts` + specs | C | P1a.W | form state mirroring the contracts |
| `lib/supplier-form.ts` + spec | C | P1b.W | |
| `shared/lib/errors.ts` + `errors.spec.ts` (shared web) | M | P1a.W; P1b.W | the module's codes in `FRIENDLY`, en and ar, and its case in the spec (IT's and Organization's precedent, `:148-153`, `:10-18`); the shared error panel words them too (`shared/ui/states/ErrorState.tsx:35-38`) |
| `administration-{routes,i18n,api-contract}.spec.ts` | C, M | P1a.W, P1b.W | the IT guard trio |
| `administration-employee-picker.spec.ts` | C if keeper | P1a.W | current staff only (`it-employee-picker.spec.ts`) |
| `pages/{items,warehouses}-screen.spec.tsx` | C | P1a.W | `renderToStaticMarkup` checks (IT `assets-screen.spec.tsx`) |
| `pages/suppliers-screen.spec.tsx` | C | P1b.W | the same for suppliers |
| `platform/localization/i18n.ts` | M | P1a.W, P1b.W | `administration.module.*`, `administration.nav.*` and `administration.<feature>.<area>.<key>` in en and ar |
| `platform/navigation/app-icon.tsx`, `shared/ui/icons.tsx`, `platform/navigation/module-icons.spec.ts` | M | P1a.W | the glyphs and keys `box` and `warehouse` (§13.1, §13.3); the launcher spec's tile list and glyph map gain `'Administrative Affairs'` → `BoxIcon` |
| `shared/lib/remembered-filters-coverage.spec.ts` | M | P1a.W, P1b.W | Items, Warehouses, Suppliers COVERED; Catalogs as `ItCatalogsPage` (`:153`); Home, ItemDetail and SupplierDetail NOT_FILTER_CAPABLE; `TAB_SCOPED` stays 7 |

`Fact` and the catalogs tablist are page-local, as in IT (`apps/web/src/modules/it/pages/AssetDetailPage.tsx:74`,
`apps/web/src/modules/it/pages/ItCatalogsPage.tsx:201`), inside `ItemDetailPage.tsx`, `SupplierDetailPage.tsx` and
`CatalogsPage.tsx`; `ReferencePicker` ships with `ItemPicker` in P2 (§13.6 D).

**Docs**

| File | C/M | Pull request | Purpose |
|---|---|---|---|
| the four design files (`docs/12-planning/administration-module-design.md`, `-design-flows.md`, `-design-integration.md`, `-decisions-and-phases.md`) | M | each | a §22 revision per deviation; §22 is in `administration-module-decisions-and-phases.md` |
| `CHANGELOG.md` | M | each | `[Unreleased]` entry: owner quote, keys, design link |
| `docs/06-security/permission-matrix.md` | M if adopted (§19.2) | P1a.1, P1b.1 | an Administrative Affairs section under governance rule 2 (`:105`). New practice: no module since Recruitment has added one (§6.1) |
| `docs/03-decisions/ADR-0NN-…supplier-registry.md`, and its row in `README.md` | C (the ADR), M (`README.md`) | a docs pull request before P1b.1 | numbered when taken (next free ADR-040; ADR-039, the inactivity-window setting, was taken after `4c0fa1b0`, `docs/03-decisions/README.md:50`); accepted before P1b.1's first code (§20) |
| `docs/12-planning/it-module-design.md` §16 P4, §17 | M | P1b.1 | the registry trigger has fired (OD-01) |
| `docs/01-business/module-hierarchy.md` | M | at freeze (§21); P1a.1 checks it | the reserved `administration` row (`:75`): display name (OD-62), sub-modules, a link to this design |

### 19.9 What Phase 1 does not touch

- **Stock and documents.** No movements, balances, opening balances, PRs, RFQs or POs. Items carry no on-hand field.
  `cairo-day.ts` waits for the P2 yearly series.
- **Approvals, events, notifications, scheduler.** No request type and no `platform/approvals` change (PX-1 is its own
  slice). The event catalog, templates, `NOTIFICATION_CATEGORIES`, `ENTITY_ROUTES`, scheduled tasks, job handlers and
  sweep marks are untouched.
- **Settings and flags.** No `administration.settings.ts`. `settings-inventory.spec.ts`, `SettingsPage.spec.tsx`, the
  settings screen's catalog (`settings-catalog.ts`) and `featureFlags` are untouched.
- **Audit vocabulary.** `AUDIT_ACTIONS` is untouched: `create`, `update`, `activate` and `deactivate` exist.
- **Papers, exports, files.** No print path, `.print` or `.export` key, or server export. A client Excel of a register
  rides `.view` and comes only if the owner asks; the shared export walk then moves first (§18.1). No file category
  unless OD-11 keeps supplier papers.
- **Other modules (IT, Fleet, HR, ATM).** `it_vendors`, `it_consumables`, `it_spare_parts` and Fleet workshops are
  unchanged. Nothing imports another module, and no data migrates (D-17, OD-01, OD-02). ATM changes only through PC-12,
  its own pull request ahead of Phase 1, which writes its branch-scope rule and organization-scope check in
  `apps/api/src/shared/base/` and keeps ATM's exported names as thin wrappers, without changing their behavior; IT
  changes only through PC-13, which moves `foldName` to contracts with IT importing it (§18.1). HR's
  `employee-name-copies.ts` gains no path: warehouses store no `*name` path (the keeper is resolved at read time), and
  `name` is an inline {ar, en} whose paths, `name.ar` and `name.en`, do not match its `/name$/i`
  (`apps/api/src/modules/hr/employee-management/employees/employee-name-copies.ts:32`).
- **Platform code.** No platform behavior changes. Under `apps/api/src/platform/`, only the realtime registry gains
  rows (`platform/realtime/realtime-registry.ts`); on the web, the platform files §19.8 lists gain the module's entries
  (`platform/app/App.tsx`, `platform/realtime/invalidation-registry.ts`, `platform/localization/i18n.ts`,
  `platform/navigation/app-icon.tsx`), and the shared `shared/lib/errors.ts` gains the module's codes (§19.8). Nothing under `platform/auth`, `platform/rbac` or
  `packages/contracts/src/permissions/` changes, so the generated matrix, `pages.spec.ts` and the CODEOWNERS
  second-reviewer paths (`.github/CODEOWNERS:9-13`) are not touched.
- **Org, entrypoints, environment.** No `departmentId` in arrays and no cost center (D-CC-3).
  `sync-indexes.models.ts`, `tsup.config.ts`, `env.ts` and `.env.example` are untouched; `server.ts` and `worker.ts`
  change only under OD-68 A, for each go-live step's start call (§19.8).

### 19.10 Exit criteria

1. **CI and boot.** Every Phase 1 pull request is green. `check-page-registry` passes with its total up by 4 pages and
   10 keys (it prints totals only, `scripts/check-page-registry.mjs:85-89`), and `administration.module.spec.ts` pins
   the 4 page ids. Every integration suite boots with the manifest. Every repository whose collection carries a `ux_*`
   index awaits `ensureCollection` before its first write, so a failed index build refuses that write and the next
   write retries, and a spec pins it (§19.7).
2. **Navigation.** A role holding only P1 keys sees exactly the rows of its keys:
   `seed-navigation-administration.spec.ts` checks rows against keys, and the `administration-warehouses.spec.ts` case
   reads `GET /platform/me/applications` (§19.7). Super-admin sees five rows. The item and supplier detail routes open
   from their lists.
3. **Warehouse scope.** The §7.2 matrix is covered by specs: 404 outside reach, writes refused outside reach,
   active-branch narrowing, department copies that read and never write. The branch-options read lists every active
   branch with `canView` and `canCreate`, so the register's branch filter offers no branch outside reach (§19.3).
4. **Master-data writes.** They are refused below organization scope if OD-04 is central (recommended default: A),
   supplier papers included (OD-11).
5. **Concurrency.** Under OD-05 A, concurrent item creates, and in P1b supplier creates, get consecutive, distinct
   codes, and a rolled-back create leaves no gap. A stale `version` answers 409. Two spellings of one name never make
   two rows (the folded `nameKey` index, §2.1).
6. **Realtime.** Five topics are classified and mapped; the two catalog topics carry `administrationItem.view` from
   P1a.2 (§9.2). A (de)activation sends its explicit `update` signal, and the warehouse signal, with its `branchId`,
   follows every warehouse act; both are pinned (§19.6).
7. **Language.** The formal-Arabic, placeholder and module i18n specs are green, and no raw key shows in the role
   matrix.
8. **Docs.** CHANGELOG entries, the permission-matrix section if adopted (§19.2), the supplier-registry ADR (accepted
   before P1b.1), and §22 entries for any deviation are written.
9. **Owner acceptance.** The owner accepts the result on staging with real item families (OD-03), entered by hand
   (OD-68 B, §16.12).

---

## 20. Required ADRs

ADR numbers follow the order in which decisions are **taken**, never the order of this table; the next free number is
**ADR-039** (`docs/03-decisions/README.md`; ADR-035 to ADR-038 were taken after discovery). Numbers are therefore
**not** reserved here — the IT design reserved three and had to renumber twice (`docs/12-planning/it-module-design.md`
§14). Each ADR below is written in a documentation pull request, after its decision is taken and before the first code
pull request that depends on it (`CONTRIBUTING.md:27-28`; the owner's brief lists ADRs among what is reviewed before
implementation).

| ADR (title) | Records | Accepted before | Depends on |
|---|---|---|---|
| **Stock is a movement ledger owned by Warehouses** | D-2/D-3: append-only movements, the projection and its single writer, guarded `$inc`, no negative stock, two-step transfers and the in-transit bucket, read-time running balance; **extends ADR-024** and states what happens to its "boundary Procurement and Warehouses inherit" — who writes IT receipts, whether IT's `onHandQty` stays IT's | P5's first code pull request (the first movement) | OD-02, OD-53 |
| **The supplier registry** | where the one registry of external parties lives, its seam for IT/Fleet, and the staged path that retires `it_vendors` and Fleet workshop rows, and whether Fleet's free-text vehicle-contract suppliers join through a human-named map (OD-01) (IT design §16 P4 — its trigger is this design) | P1b.1 (suppliers), in a docs pull request before it | OD-01 |
| **Money approvals on the platform engine** | the no-chain policy, chain pinning per request (proposed: the host stores the pin in `approvalWorkflowId` and `approvalChainShape`, §2.1, and hands it to the engine, which stays stateless; this ADR settles it), and the engine fixes R1–R5 plus R8 (inactive approvers) and R9 (a chain may name any registered key; no client version) (§15) — a new **platform** ADR that records the approvals contract (platform-core §11; ADR-011 names the engine, `docs/03-decisions/ADR-011-workflow-engine.md:24-26`, but no ADR records it); value bands (per-band request types or an engine condition) are added to it when OD-18 is answered (P4, or P3 under OD-23 A; §16.3). It also records two PX-1 proposals the engine does not make today: the after-commit audit row (R5) is opt-in per host, so HR leave keeps its behavior unchanged; and requests already in flight keep reading their chain live, with no backfill | PX-1's first code pull request, before Phase 2 (§18.3.1) | OD-19, OD-20 (OD-18 for the value-band addition) |
| **The Finance handoff before Finance exists** | what fact ends Procurement's responsibility and the persisted handoff record with its signed memo; the reliable event and the platform seam through which Administrative Affairs registers its handoff reader and a future accounting module consumes it (a `PLATFORM_VERSION` minor bump, `requiresPlatform`), recorded as integration requirements and built with their first consumer (§12.11); the "ECMS is not the ledger" boundary (`docs/01-domain/domain-model.md`) and the new Procurement → Finance context edge (`docs/01-domain/entity-relationships.md:151` makes any new cross-context edge ADR-level) | P8's first code pull request | OD-54, OD-55 |
| **Visibility of a document that belongs to two branches** | the transfer scoping rule (source **or** destination reach) and its realtime fan-out, which `orgScopeMatch`, taking one branch field, cannot express (§7.4's `twoBranchScopeMatch`) | P7's first code pull request | OD-45, OD-46 |
| **Requester liveness from notifications** *(only if adopted as a platform convention)* | invalidating an own-scope reader's queries when a notification for the entity arrives, because own scope joins no realtime room (ADR-029) | PC-7, once platform review accepts it (Phase 2 or later, §18.1) | — |

ADR-022 (help-desk lifecycle placement) stays a recorded IT debt; this design neither writes nor depends on it.

---

## 21. Documentation that changes with this design

This design's pull request touches documentation only. Code-carrying phases update the rest in the same pull request as
the code ("docs travel with code", `CONTRIBUTING.md` §4).

| Document | Change | When |
|---|---|---|
| the four design files: `docs/12-planning/administration-module-design.md`, `-design-flows.md`, `-design-integration.md` and `-decisions-and-phases.md` | this design, frozen at approval as Status and §18 define. Revisions go in §22, in `administration-module-decisions-and-phases.md` | now; frozen at approval |
| `docs/12-planning/administration-module-phase-<n>.md` | a later phase's re-detail, a §19-shaped section (§18); its design review is the gate before the phase's first pull request, and §22 records it | before that phase's first pull request |
| `docs/01-business/module-hierarchy.md` §3 | `administration` row: sub-modules `catalog`, `warehouses`, `procurement` | at freeze |
| `docs/01-domain/ubiquitous-language.md` | the validated terms of §0.4 (OD-67) | at freeze |
| `docs/01-domain/domain-model.md`, `bounded-contexts.md`, `entity-relationships.md` | replace the indicative "Administrative Request" entry with this module's aggregates; the Procurement → Finance edge (ADR) | at freeze / Phase 8 |
| `docs/06-security/permission-matrix.md` | an Administrative Affairs section per phase, only if §19.2 adopts it at approval — governance rule 2 asks for it (`docs/06-security/permission-matrix.md:105`), but no module since Recruitment keeps one, so adopting it revives the rule | each phase, if adopted (§19.2) |
| `docs/12-planning/it-module-design.md` §16 P4, §17 | the external-party-registry trigger has fired; who owns `it_vendors` | when OD-01 is answered |
| `docs/03-decisions/README.md` | one row per new ADR | with each ADR |
| `CHANGELOG.md` `[Unreleased]` | one entry per phase | each phase |
| `docs/10-reviews/2026-11-administration-design-cross-module-findings.md` | what this design's review found in other modules and repository-wide documents | now |

Repository-wide findings outside this module are listed for the owner in
`docs/10-reviews/2026-11-administration-design-cross-module-findings.md`, not handled here.

---

## 22. Review trail

- **v0.1 DRAFT** (2026-11-17) — discovery across 16 ECMS subsystems (kernel, RBAC, organization, approvals, audit/events/
  realtime, notifications/scheduler/settings, files/printing, numbering/money/data, IT stores, Fleet, Operations/ATM/Gold,
  HR finance-adjacent, web, domain docs, dashboards, tests/CI), each section drafted from what it found, then
  checked by two independent reviewers (code-truth against the repository; invented-policy and logic) and revised.
  Awaiting the owner's answers to §16 and approval. No implementation exists or begins before approval.
- **Re-based to `4c0fa1b0`** (2026-11-17). `main` moved from `b03522f`, where discovery ran, to `4c0fa1b0` while the
  draft was reviewed. Every `path:line` citation was mapped through the diff and resolved on `4c0fa1b0` at re-base
  (2,391 checked then); the 257 whose cited lines had changed, and 376 statements that something exists or does not,
  were re-read against the new code by six reviewers, and their 238 proposed corrections, 59 of them overlapping, were
  merged by hand. Bare `:line` citations that a paragraph's later file name had captured were found and pinned to their file.
  What changed in the design:
  - *Evidence only.* Fleet's rebuilt dashboard (§14.1, §14.2); Operations' vault receipt, now without its two-person
    check (OD-35 states it, and OD-21 and OD-47 cite it; OD-35's question now cites the owner's
    «انا مش عاوز اى اسماء»); IT's one-step branch transfers (D-3, OD-45, OD-46); Fleet's vehicle supply contracts
    (OD-01, OD-29, OD-32, OD-66, RK-18); the navigation and settings pins and the settings screen's catalog (§13.3,
    §19.7); CI's 45-minute limit (RK-01, D-18); and the next free ADR, ADR-039 (§20).
  - *Reuse instead of a copy.* `shared/cairo-day.ts` re-exports the Cairo calendar that now lives in `@ecms/contracts`
    instead of copying IT's and HR's helpers, as the first draft did (§1, §3.5, §14.8);
    `shared/branch-scope.ts` imports the platform's `selectorBranches` instead of inlining ATM's
    `registerScopeBranches` (§7.2); an act's audit rows go through one `recordMany` (§10.1); P9's board isolates a
    failing figure as Fleet's does (§14.2).
  - *Done upstream.* PC-10: the logo lives in `@ecms/contracts/egycash-logo`, so no move precedes the first paper
    (§11.6.3, §15.2.2).
  - *Changed choice.* §7.8's people search ORs one selector per held key (`anyOfScopes`), as IT's does, instead of
    `widestScopeSelector`; OD-83's recommended default moves from A to B, the board frame on registers, because the
    owner asked for it in Fleet, ATM, IT and System Administration and the IT pages this module copies wear it (§13.6).
  - *New sub-questions*, each with a recommended default: OD-01, Fleet's free-text vehicle suppliers; OD-59 (iii), a
    settings screen on `setting.edit`; OD-62, one row over several screens; OD-64, names on kept records under HR's
    permanent delete; OD-66, vehicle supply contracts; OD-73, a document's action log.
- **Design review, stages A–C** (2026-11-17). The repository's `design-review` skill, Full preset, with the `egm-*`
  reviewer subagents: A zoom-out and B comprehension over the whole document, C design, structure and style over the
  feature range (§0–§17). All five completed. Their 85 findings merged into 59 (3 Blocker, 25 Major, 31 Nit). Four fresh
  read-only verifiers tried to refute each against the owner's brief, the merged ADRs, the review registers and the
  code: three were dropped — one-step transfers (they contradict the owner's brief, which this review quoted into §0),
  a naming-standard divergence (the contracts allow per-resource special actions) and the adjustment rows of P5
  (already a conditional revision below); 32 were kept and 24 kept in part. The citations this round added were written
  against `4c0fa1b0`; they are not in the re-base's count and were not yet re-counted. What changed:
  - *The document stands alone.* The owner's request of 2026-10-29 is quoted in §0, with what it leaves unknown (OD-85);
    an English executive summary sits beside the Arabic one; every reference to the author's working files (the name
    list fixed before drafting, the discovery reports, the open-decisions draft) is gone, each rule cited to the section
    that states it and each rejected option to its concrete cost; the freeze covers the architecture and Phase 1, and
    each later phase's detail is re-checked before it starts (Status).
  - *Design changes.* Prints of record take the module's own audit verb, `administrationPrint`, so they never trip the
    platform's `exportSpike` alert (§10.3, §11.6.6); ATM's branch-scope rule and its organization check move to
    `apps/api/src/shared/` (PC-12) instead of being copied; this replaces the re-base's `selectorBranches` import in a
    module copy; the approval stopgaps ship only under OD-20 B; a warehouse is opened (`openedAt`) before anything
    else posts into it, and an opening balance carries a bounded `asOfDate`; a
    per-row `moveSeq` orders the item card; a posting refuses a line whose unit changed; the seed keeps the module's
    writes refused while one of its unique indexes is missing; a transfer line can always close (`returnNotArrived`, a
    chain required at creation, B2's small-branch escape, a liveness spec); a single person on a document is stored with
    the name beside the id (D-22, RK-34); non-recommended options are described by their impact, not designed; the P7
    count freeze leaves the P5 schema; the reliable handoff event waits for a consumer.
  - *Contested with the owner's words* (kept as designed, with the owner's words as the reason; the nearest change is
    the freeze above, which leaves P2–P9's detail as the plan of record): a business discovery before P2–P9, and
    approving only the architecture — the brief asks for the whole cycle now and for delivery without stopping between
    phases; the keeper stays in Phase 1, as the brief lists «Warehouse manager / responsible person» in warehouse
    master data (OD-10 offers P5); `administrationItem` keeps its name (§6.1).
  - *Declined (Nits, recorded):* rewriting every bare `:line` citation (the convention is stated in the reading note);
    linking every cross-file reference; removing every dated aside.
  - *For the owner*, beyond §16.2: volumes and success measures (OD-85); one approval for all phases (Status); two-step
    transfers although IT moves in one step (D-3); where Procurement ends (OD-54); when the keeper is recorded (OD-10);
    whether a deleted employee's name may stay (OD-64); pull requests per phase (OD-81); when a requester sees a
    decision without refreshing (PC-7).
- **Design review, stages D–E** (2026-11-17). The same skill and reviewers: D zoom-out over the whole document, with
  stage A's findings in hand; E implementation readiness, codebase details and style over §18–§22. All four completed.
  Their 70 findings (32 Major, 38 Nit) merged into 52. Eight fresh read-only verifiers tried to refute each against the
  owner's brief, the merged ADRs, this trail and the code: none was dropped; 28 were kept and 24 kept in part. What
  changed:
  - *Stage A–C choices revised.* The module-wide write refusal while a unique index is missing
    (`ADMINISTRATION_INDEXES_NOT_READY`) gives way to IT's per-collection `collectionReady`: every module repository
    whose collection carries a `ux_*` index builds it once per process before its first write, a failed build refuses
    that write and the next one retries (§15.3.2). A warehouse is no longer "opened" (`openedAt`, the opens-empty act
    and `ADMINISTRATION_WAREHOUSE_NOT_OPENED` are gone): the per-row first-movement rule stays, the go-live order is a
    procedure, and a row that moved first takes its opening stock through an approved `adjustmentIn` (§15.3.5 c, A11).
    An opening balance's legs are stamped when posted, like every other leg; its `asOfDate` is stored and printed only
    (OD-74 A). A transfer is no longer checked for a chain when created; the loss round's `writtenOff` resolve is the
    only check (§4.3.5).
  - *Phase 1 made implementation-ready.* PC-12 names its files and exports and imports nothing from `platform/`; PC-13
    adds a shared counter factory and moves IT's `foldName` into the contracts, so the module copies neither (D-6).
    Phase 1's six refusal codes (§5.15); a stored folded name, `nameKey`, under a unique index, so two spellings of one
    name never make two rows; the list queries and DTO labels (§19.4); the go-live load's files, pull requests and
    wiring (§19.8); the module's dialog frame; every census pin with its spec; thresholds for RK-33's measurements and
    PX-3's split (§18.3, §18.3.2, §18.3.3); a category-move race accepted and stated instead of guarded (§19.7).
  - *Plan rules.* The freeze names what it covers inside §2–§14 (Status, §18); each later phase is re-detailed in
    `docs/12-planning/administration-module-phase-<n>.md` and design-reviewed before its first pull request, with no
    added owner approval; a Phase 1 decision answered other than as recommended re-opens the parts it names (§19.2).
    Each ADR is accepted in a documentation pull request before the first code that depends on it; PX-1's is a new
    platform ADR (§20). §18.1 is the one list of prerequisites, with a column saying which moves the code forces and
    which are only recommended.
  - *Simpler.* OD-26 B, OD-72 C and OD-51 C are impact lines, no longer drawn into §2 and §5; §6.4's stopgaps are named,
    detailed only if PX-1 is deferred.
  - *Recommendations.* OD-35 now recommends A, the signed-in receiver, as the owner chose for the vault receipt. OD-47.3
    gains option D (send goods back on a new transfer); B stays recommended. OD-54 stays B, now with the owner's own
    chain as its reason. OD-80 no longer gates code; OD-83's default applies unless the owner objects; OD-79 asks about
    reports, not boards.
  - *Base.* `main` moved past `4c0fa1b0` while this stage ran; the citations stay pinned to `4c0fa1b0`, and Phase 1's
    first pull request opens with a drift check that re-pins what moved (§19.1).
  - *Moved out.* The findings about other modules are now in
    `docs/10-reviews/2026-11-administration-design-cross-module-findings.md` (eleven items).
  - *For the owner*, new from this stage: the launcher tile's picture (OD-62.1); a receiving committee or the signed-in
    receiver (OD-35); goods sent back on a new transfer (OD-47.3 D); whether Procurement checks supplier bills (OD-54).
- **FROZEN v1.0** (2026-11-24). The owner approved the design. The owner took every recommended default in §16 as the working
  answer, to be changed later by revision, answered OD-68 B (no data files for now: master data is typed in on the
  screens) and asked for one phase at a time, each closed before the next; the owner also renewed the zod waiver to 2026-12-26
  (§16.12). OD-68 B removes the go-live rows from Phase 1: the §19.8 rows marked "if OD-68 A" do not apply, and nothing
  else changes.
- **Drift check against `9efdcbd9`** (2026-11-24, the repository's `drift-check` skill). `main` had moved 59 commits
  past this design's merge. Of 2,561 citations, 1,927 were untouched, 429 had only shifted and were re-pinned
  mechanically, 115 sat in changed files on unchanged lines, and 90 sat on changed lines; four read-only reviewers
  re-read those 90, a fifth compared the shared and platform code that changed, and a sixth re-counted Phase 1's pins.
  Their 190 edits (139 re-pins, 25 counts, 21 changed facts, 5 new capabilities) were applied after 37 overlaps were
  merged by hand. What changed:
  - *A design change.* The module's error codes go into the shared web `FRIENDLY` table, in en and ar, as IT and
    Organization now do, instead of a module-local map: the shared error panel reads only that table and replaces a
    message with no Arabic letter by the general Arabic line (§5.15, §13.6, §19.8, RK-23).
  - *Facts.* Phase 1's pins moved (140 navigation rows, the settings pins at 64 and 73, the realtime and audit lines);
    IT's movement ledger now corrects one fact of an issued row in place; IT's catalog keeps one boolean field on one
    kind. PC-5 is still open upstream; RK-23 is partly mitigated by the shared error panel.
  - *Noted for their phases' re-details:* IT's unscoped recipients read for hand-over boxes (P6's issue recipient; Phase
    1's keeper picker stays scoped, §7.8); Fleet's dashboard asks a read only for a fully permitted section (P9); HR's
    working-hours page as a second precedent for a module-owned setting (P4's policy); attendance sizes an export window
    by its shape (P5's reports); organization unit groups for department filters (P2, P6); the shared streaming sheet
    readers for any in-app import (OD-68 C); `MultiSelect` filters (P1a.W's pattern pass).
- **P1a.1 built** (2026-11-24). Phase 1's first pull request ships as §19.1 says, under the owner's answers (§16.12).
  OD-67's recommendation, B (the company's own words), had no words to apply, so the master-data administrator is seeded
  with §6.5's candidate title, A, the fallback; once seeded, a title changes only by hand or by a run-keyed step (§6.5).
  Three fresh reviewers (design conformance, correctness and tests, ECMS conventions) raised 15 findings, all fixed
  before the pull request; the largest, a category stored as its own parent through an upper-case id, is closed by
  canonical ids in the rule. Where the code had to choose what the design leaves open:
  - *One shared file more.* `shared/master-data.ts` holds what all five master registers do alike: the
    `ADMINISTRATION_DUPLICATE` answer, §10.2's verb table for master data (`create`, `update`, `activate`,
    `deactivate`) and the server-side search. Each feature's `<entity>-audit.ts` keeps its literal ref, snapshot and
    signal. The role titles sit in `administration-roles.ts`, the non-seed file §6.1 asks for.
  - *Refusal details.* `ADMINISTRATION_DUPLICATE`'s detail carries `code: 'duplicate'` beside its `field`, since a
    detail must have a code; both detail vocabularies are contract constants
    (`ADMINISTRATION_DUPLICATE_FIELDS`, `ADMINISTRATION_CATEGORY_PARENT_PROBLEMS`) for P1a.W to word. A `parentId` that
    names no category answers 404 `NOT_FOUND` (the attendance-enrollment precedent): §5.15 names no answer for it.
  - *Which index refused.* `BaseRepository.create` keeps only the field names of a duplicate key, so after a write a
    unique index refused, the service re-runs its own check against the row that won and names that field.
  - *Search.* Besides code and name, `search` matches the folded `nameKey`, so «قطعه» finds «قطعة».
  - *One more query field.* `GET /item-categories` takes `topLevel` beside §19.4's `parentId`, one of the two:
    `topLevel=true` is the level a parent is picked from, which the categories tab's parent `Select` (§13.6 C) and
    P1a.2's item form (category, then subcategory, OD-06) both read; `false` is every subcategory.
  - *An Arabic name must survive its fold.* A name of tatweel or harakat alone folds to an empty `nameKey`, so the
    contract refuses it (400 `VALIDATION_FAILED`) rather than letting the database refuse it as a 500 on a create and
    store it on an edit.
  - *A second accepted race.* Beside §19.7's move racing a child create (three levels), two crossing moves of two
    childless top-level categories, A under B and B under A, both pass their checks and leave each the other's parent,
    with no root. It needs the same two organization-scope managers at one moment, and is accepted for Phase 1 on the
    same terms; moving either category to the top level, which no rule refuses, repairs it.
  - *Deferred to P1a.2,* with the item keys: the read gate `authorizeAny('administrationItem.view', …)`, the topics'
    move to that key, and the §19.7 case "an item viewer reads units and categories".
- **P1a.2 built** (2026-11-24). Phase 1's second pull request ships as §19.1 says, under the owner's answers
  (§16.12): items, the `ITM-` code on `administration_counters`, the widened catalog read gate and the topics' move,
  and the five bundles §6.5 opens with `administrationItem.view`, titled with §6.5's candidates (OD-67's fallback, as
  in P1a.1). OD-68 B: no go-live step, no run model, no entrypoint change. Three fresh reviewers (design conformance,
  correctness, ECMS conventions) raised 10 findings, all fixed before the pull request; the largest, an edit that kept
  a category its first subcategory had left above the level, now re-files the item as §2.3.3 says. Where the code had
  to choose what the design leaves open:
  - *The item's level (OD-06 (i)) has a code of its own.* §5.15 lists none for it, so an item a write leaves in a
    category with active subcategories answers 422 `ADMINISTRATION_SUBCATEGORY_REQUIRED`
    (`[{ field: 'categoryId', code: 'subcategoryRequired' }]`), on a create and on every edit. "Has any" reads "has an
    active one": a category whose subcategories all retired takes items again, or nothing under it could be filed. An
    item filed before its category gained its first subcategory keeps it until it is next edited (§2.3.3), and that
    edit, whatever it changes, must move it to a subcategory. A PATCH that only retires the item or brings it back
    (`isActive` and `version`, nothing else) is not that edit (`isStatusChangeOnly`, `item-rules.ts`): §2.3.4's
    "retiring is an edit" says a retirement is a versioned PATCH and not a delete, and holding it to the level would
    make a new level the thing that stops an item from being retired, against "adding a level invalidates no item".
    Adopted as the recommended reading under the owner's 2026-11-24 instruction, and listed for the owner at Phase 1's
    close. A subcategory is judged on its own `isActive`, not its parent's.
  - *A stale edit is answered first.* Every register's edit compares its `version` with the row it read before any
    rule judges the body merged with that row (`assertCurrentVersion`, `shared/master-data.ts`), so a body written
    against an older row is 409 `STALE_DOCUMENT` (§19.3, §19.10.5), never a 422 over a field its sender did not see;
    P1a.1's units and categories take it too. `updateById`'s version filter still catches a write that lands after
    the read.
  - *References.* An item asks the unit's and the category's own `activeFor` (§5.3), exported from their feature
    indexes; one it already names is not read. A `unitId` or `categoryId` that names nothing is 404 `NOT_FOUND`, as a
    category's missing parent is (P1a.1).
  - *Levels.* "One detail per field out of order" names both ends of every comparison that fails, each field once,
    detail code `outOfOrder`; they are judged on the row every write leaves. Whole numbers from 0 are the contract's
    (400), bounded at a line quantity's 1,000,000 (§2.1; `ADMINISTRATION_STOCK_LEVEL_MAX`).
  - *Barcode.* Trimmed, 1–64 characters, no space inside (what a keyboard wedge types), case kept, `null` clears it.
    `ADMINISTRATION_DUPLICATE_FIELDS` gains `barcode`; after an index refusal the name is asked first, then the
    barcode.
  - *The code's contract.* `formatAdministrationMasterCode(kind, seq)` and `parseAdministrationMasterCode(code)` in
    `administration.ts`, over `ADMINISTRATION_MASTER_KINDS` and a prefix table keyed by it (`ITM` now, `SUP` in
    P1b.1); the formatter throws on a number no counter hands out, and the parser reads only the formatter's own
    spelling, so «ITM-000001» is not «ITM-00001».
  - *The floor* is read through `ux_code` by an anchored prefix, over the formatter's spelling only (five digits, or
    more with no leading zero, so a hand-typed «ITM-000042» hides no real code), grouped by length, greatest of the
    longest: the plain newest-first read breaks past five digits («ITM-99999» sorts after «ITM-100000»). `shared/`
    imports no feature, so `document-number.ts` holds the key, the pipeline and the parse, and the items repository
    runs it. The floor and the ensure run at every boot and before every create, outside its transaction (Fleet's
    posture); the seed logs a failed ensure rather than failing the boot. The shared factory hands out one number per
    call (`next`), so `counter.model.ts` exports `ensureCounter` and `nextNumber`; `peekNumber` waits for a caller.
  - *Indexes.* `ux_code` and `ux_counter_key` are the module's only unique indexes not partial on live rows (the
    indexes spec names them); `ix_unit_active` sits beside `ix_category_active` for the register's unit filter.
  - *The register.* `search` adds the barcode, as typed, to P1a.1's code, names and `nameKey`; `?categoryId=` of a
    top-level category reads its subcategories' items too. The DTO's labels are `categoryName`,
    `categoryParentId`, `categoryParentName` and `unitName`.
  - *The unit stays editable.* §2.3.4's immutability needs a line or a movement that names the item, which nothing
    can before P2 and P5, so the checker registry of §3.6 ships with its first registrant.
- **Supplier-registry ADR accepted** (2026-11-24). §20's "The supplier registry" is written as
  [ADR-040](../03-decisions/ADR-040-supplier-registry-module-owned-with-a-seam.md), Accepted under the owner's
  adoption of OD-01's recommended default (§16.12): C, with (i) for insurers, fuel companies and the traffic authority,
  and (i) for Fleet's free-text vehicle-contract suppliers. It is the documentation pull request §20 and §19.8 ask for
  before P1b.1's first code. §20's "the next free number is **ADR-039**" was overtaken meanwhile: ADR-039 was taken by
  the inactivity window (`docs/03-decisions/ADR-039-inactivity-window-is-a-setting.md`), so this ADR is ADR-040, as
  §19.8 already says. The IT design's §16 P4 and §17 carry the dated note §21 asks for. Its review found two facts
  §15.3.5 a leaves out, and the ADR records them for the next stage's ADR to settle: Fleet's boot seed re-creates any
  house-vocabulary workshop with no live row, so a retired or merged workshop row comes back with a new id
  (`apps/api/src/modules/fleet/fleet.seed.ts:127-148`; `apps/api/src/modules/fleet/go-live/vocabulary.ts:52-62`); and
  137 imported visits name the import's «غير محدد» placeholder row, not a workshop
  (`apps/api/src/modules/fleet/go-live/maintenance-import.ts:25-27, 228-229`). Nothing else in this design changes.
- **P1a.3 built** (2026-11-24). Phase 1's third pull request ships as §19.1 says, under the owner's answers
  (§16.12): warehouses on the shared fail-closed branch rule, the branch-options read, the `people/` keeper picker,
  the `administration.warehouse` topic with its branch signal, `keep` for `administration_warehouses` (OD-64 A), and
  the warehouse keys in the six bundles §6.5 gives them. OD-68 B: nothing loaded, no entrypoint change. Four fresh
  reviewers (design conformance, correctness and tests, ECMS conventions, scope and data) raised 13 findings, 10
  distinct, all fixed or recorded before the pull request; the largest, a keeper any writer could name from outside
  their reach, which the DTO then printed, is closed by holding the write to the picker's own reach. Where the code
  had to choose what the design leaves open:
  - *The branch list.* `shared/branch-scope.ts`'s `activeBranchIds` reads `platform/organization`'s
    `branchService.options()`, the top bar's own `/platform/branches/options` read, paged to exhaustion, in place of
    the `branchRepository` list §19.8 names: ATM's loader reads one page of 200, which the base repository clamps to
    100. It is the branch-options list and the create's candidates; names come from `findByIdsSystem`, as the DTO's
    `branchName` does.
  - *What a write may name.* A create's branch must be one of those active branches, and a department named anew an
    active copy in the warehouse's own branch, which §7.6's Unit pairs with it; anything else is 404 `NOT_FOUND`, the
    P1a.1 precedent, since §5.15 names no answer. A department or keeper the row already names is kept by an edit
    that leaves it, retired or gone. The answers come in the order 404 (the scoped load), 403 (the key's reach),
    409 `STALE_DOCUMENT`, then the rules. A keeper named anew must be somebody the picker would offer the writer:
    the people reads' own reach (`peopleScopesOf`, `people.service.ts`: one `scopeSelector` per held
    `administrationWarehouse.create` or `.edit`, OR-ed, so the top bar narrows it as it narrows each register), checked
    through the picker's by-id read, so a person outside it is 404 `NOT_FOUND` as `GET /people/:employeeId` answers.
    It is asked before the leaver rule, so nobody's status is told outside the reach; an id the directory cannot read
    still passes (OD-44). §7.8 keeps the picker scoped ("a warehouse's keeper works in its branch"), and a write that
    could name anybody would print, on the DTO, a person that read hides. Adopted as the recommended reading under
    the owner's 2026-11-24 instruction, and listed for the owner at Phase 1's close, with one question the design
    leaves open: no rule refuses a keeper placed in another branch than the warehouse's, so a writer whose keys reach
    both branches (organization-wide, or over several branches) may name one.
  - *The keeper on the DTO.* `keeper` is `{ employeeId, code, fullNameAr, status }`, read through
    `getDirectoryEmployees` at every read; it is null both with no keeper and with an id that resolves to nobody,
    which the screen tells apart by `responsibleEmployeeId` (OD-64 keeper (i)). No name is stored, so HR's
    `employee-name-copies.ts` gains no path. The DTO carries no department name: §19.4 lists none, and the web's
    department options name it (§19.8).
  - *Refusal details.* `ADMINISTRATION_EMPLOYEE_EXITED`'s detail carries `code: 'exited'` beside its `field`
    `responsibleEmployeeId`, since a detail must have a code (the P1a.1 precedent for `duplicate`);
    `ADMINISTRATION_DEACTIVATION_BLOCKED`'s details use the contract's `ADMINISTRATION_DEACTIVATION_PROBLEMS`. Both
    codes get their en and ar FRIENDLY text in P1a.W.
  - *`canEdit` is what the edit would do:* `.edit` reaches the warehouse's branch (`keyReachesBranch`) and its
    selector, which the top bar narrows, loads the row (`branchScopeBranches`), so the screen never offers an edit
    the server answers 404.
  - *The top bar files a new store (ADR-028).* §19.3 gives `canCreate` as `keyReachesBranch`, after the ATM register
    meta, which the top bar does not narrow, while §7.8 builds the picker's reach, and so the keeper check, from
    `scopeSelector(ctx, key)`, which it does, and `canEdit` follows the edit's narrowed load. Read literally, an
    organization-wide editor narrowed to A would be offered B in the create dialog, find none of B's people, get 404
    on a B keeper, and see the new store answer `canEdit: false`. ADR-028 settles it: "the same value decides where a
    new document is filed". So `canCreate` is `.create`'s reach AND the top bar's choice (`canCreateIn`), and the
    create agrees: a branch outside the choice is 400 `OUT_OF_REACH` on `body.branchId`, as a register filter outside
    it is. To open a store in B, the editor chooses B, or the whole company, in the top bar, where the picker, the
    keeper check and `canEdit` then agree. An engineering reading of the platform rule, not a business rule.
  - *The picker.* `GET /people` searches the employed only and takes no status, with `branchId` narrowing inside the
    keys' reach and `sortBy` name or code; `GET /people/:employeeId` reads every status through the same scoped
    search, so a stored keeper who left still shows, as one.
  - *The retirement registry.* `warehouse-holds.ts` holds it, exported through the feature's index as
    `registerWarehouseHoldChecker`; a checker answers `holdsStock`, `openDocument` or null, the contract's
    `ADMINISTRATION_DEACTIVATION_PROBLEMS`, and the refusal names each hold once, in that order. It is asked on a
    retirement only, never on a reactivation. The warehouse's `activeFor` (§5.16) waits for its first caller, the
    first document that names a warehouse (P5).
  - *Fields.* `location` is free text up to 200 characters, `notes` up to 2,000 as an item's; the code is required,
    trimmed, in the org units' pattern. `GET /warehouses/branch-options` takes no query: a stray one is a 400.
- **P1b.1 built** (2026-11-24). The supplier register ships as §19.1 says, under the owner's answers (§16.12) and
  ADR-040 (OD-01 C: module-owned now, a platform seam later, IT vendors and Fleet workshops untouched): suppliers,
  the `SUP-` code on `supplier:global`, the categories read widened for supplier editors, and supplier papers (OD-11
  A) with their category, authorizer and three endpoints; every bundle §6.5 gives a supplier key gains it, titled as
  before. OD-68 B: no go-live step, no run model, no entrypoint change. Built beside P1a.3 and rebased onto it, so
  the shared lists (manifest, roles, errors, realtime registries, this section) hold both. Where the code had to
  choose what the design leaves open:
  - *The tax-number warning (OD-11 (i))* rides the record, after ATM's seal duplicates (`duplicates` on its DTO):
    every single-supplier answer (`GET /:id`, the create, the edit and both paper writes) is the detail DTO, whose
    `taxNumberMatches` names up to five other suppliers holding the same number, newest first, retired ones marked
    `isActive: false`; the register's rows carry none. The number is compared as typed, trimmed; whether
    «123-456-789» and «123456789» are one number is for the owner, so no normalisation is applied.
  - *The VAT status* has no values until OD-29 gives them, so it ships holding null alone
    (`ADMINISTRATION_SUPPLIER_VAT_STATUSES = []`), any value refused (400): the stored shape is final and the values
    join without a migration. Listed for the owner with OD-29.
  - *Categories.* Each must exist (404, as P1a's references) and one named anew must be active, by the category's
    own `activeFor` ("stays out of every new choice"): 422 `ADMINISTRATION_REFERENCE_INACTIVE`, one detail per
    retired category, field `categoryIds`, its `message` the id (IT's value-in-message precedent); a supplier keeps a
    category that retired after it was named. Either level may be named; how an RFQ matches a top-level category to
    its subcategories' items is P3's. Ids are canonical and named once, in the order first given, at most 100 (a
    stored list's bound, not a business rule). `?categoryId=` reads a category with its subcategories, as the item
    register does. Only `.create` and `.edit` join the categories read (§19.3), so `.view` alone fills no category
    filter; every seeded bundle with the supplier view key also holds `administrationItem.view`.
  - *A paper's link is versioned.* §11.4's "link writes are version-guarded" is read literally: the link takes the
    multipart fields `label` (1–200, a file's display name) and `version` (the HR hiring-documents shape), the
    removal `?version=` (ATM's `AtmVersionQuerySchema`), and both move the supplier's `__v`, so an edit decided before
    a paper was linked is stale. The bound of 20 rides in the link write's filter and, since §5.15 names no code for
    it, answers a new module-wide one, 422 `ADMINISTRATION_ATTACHMENT_LIMIT` (`ADMINISTRATION_MAX_LIST_ATTACHMENTS`);
    a full list is refused before a byte is stored. The collection is made ready before the upload, so a failed
    index build stores nothing, and a link write that misses or throws withdraws its upload (§11.4's "failed link
    write", as IT's signed copy does on any throw). The endpoint takes an upload only, never a JSON link of an existing
    file, so §19.7's "a link to a file of another category or entity" cannot be made: the strict schema refuses a
    `fileId`, and a paper is never reached through another supplier (404).
  - *OD-76 on a record with no draft.* No supplier paper is required (OD-76 A names none), so no gate reads the scan
    states, which the detail shows per paper (`scanStatus`, null for a file gone or archived, «الملف غير متاح»; the
    file id stays on the server). A writer holding `.edit` without `.view` (a custom role: every §6.5 bundle with a
    write key holds `.view`) gets each write's detail with every `scanStatus` null and Files not asked, since the
    authorizer would refuse each lookup and audit it as `permissionDenied` in their name. "After submission (i)" has
    nothing to apply to, so the list is open at every status, retired included; whether a retired supplier's papers
    freeze is for the owner.
  - *The authorizer's write branch* takes `.edit` at organization scope, the paper endpoints' own OD-04 A rule, so a
    branch holder of `.edit` with a `file.*` key cannot write the papers through `/platform/files` (§11.3's table
    names only the key). The category resolver ensures the category once more when the cached one is no longer found.
  - *The intake* is the module's `shared/file-upload.ts`: one helper, its cap `min(category + 5, MAX_UPLOAD_MB)`, with
    the latin1 file-name decode Fleet's and ATM's uploads apply, written here because the module imports no other
    (§3.7). A paper's display name in Files is its label.
  - *Words and logs.* The keys' Arabic resource name is the genitive «الموردين», so the labels read «عرض الموردين»
    as Fleet's read «عرض السائقين»; the page keeps «الموردون». §6.8's nested contact phones join the logger's
    redaction list at three depths (`CONTACT_PHONE_PATHS`), the slice's one change outside the module's registries;
    masking phones in the register is P1b.W's (§13.6 B). Registration numbers are trimmed, 1–50 characters, the
    Organization's own bounds, with no format imposed.
  - *Roles.* §6.5's "+ create/edit if OD-04 gives suppliers to procurement" is not met under OD-04 A, so only the
    master-data administrator writes suppliers.
  - *For P1b.W:* the supplier rows show category names, so the category topics' web rows gain `suppliers` with the
    screen that shows them; the new refusal code needs its en and ar `FRIENDLY` text then.
- **P1a.W built** (2026-11-25). Phase 1's fourth pull request ships as §19.1 says, under the owner's answers
  (§16.12): the `/administration/*` mount, the home, the item register and record, the warehouse register, units and
  categories, the category «الشئون الإدارية» with its four rows (140 → 144) and the `box` and `warehouse` glyphs, every
  `ADMINISTRATION_*` refusal in the shared `FRIENDLY` table, and §19.7's sidebar case. Built from the UI checklist
  re-run on 2026-11-24 (§13.6 asks for it), which settles what §13.6 left to the pattern pass: single-valued filters
  (the list contracts take one value each), `SearchableSelect` for the category and unit, `BOARD_TABLE_FILL` (the
  family's majority, not IT's `_LOW`), a row click that opens the item, and the detail's edit as a dialog. Where the
  code had to choose what the design leaves open:
  - *Files beyond §19.8.* `lib/catalog-form.ts` (the units' and categories' form state) and `lib/refusals.ts` (each
    refusal detail worded beside its field), with specs; a screen spec for every page, not only items and warehouses;
    `screen-fixtures.tsx`, the specs' shared reader and records.
  - *The selects read whole.* One cached read of every unit and every category, both statuses and every page (the
    server caps a page at 100), filtered in the browser, serves the item form, the register's filters and the parent
    select — in place of separate `isActive=true` and `topLevel=true` reads — so a retired current value keeps its
    name (IT's `ItCatalogSelect` rule) and a catalog write re-reads one list. A subcategory is offered on its own
    `isActive`, under a retired parent too, as the server judges it.
  - *Names from the reads that carry them.* The branch filter and the create dialog name branches from
    `GET /warehouses/branch-options`, which carries them, so no `/platform/branches/options` hook is written. The
    department is picked from `/platform/departments/options`, narrowed to the store's branch by `parentId`; the one
    a store already names stays — when it has been retired since, the active list no longer holds it, so it is named
    from the same read with `?includeInactive=true` (the platform's rule: for naming, never for choosing) and marked
    «موقوف», and one no read names still holds the box as «—» rather than «بلا إدارة». The register shows no
    department, since the DTO names none (§19.4).
  - *The keeper picker searches the reach, not the dialog's branch:* no `branchId` is sent, so the box offers whom
    the server would accept; whether a keeper must work in the store's branch is the question P1a.3 left open.
  - *Defaults.* The registers open on the live rows with the server's own order, the catalogs on every status sorted
    by sort order (each its reference's). A store's kind is chosen, never assumed; its code box upper-cases what is
    typed, the only case the contract takes. Status words are «نشط» / «موقوف»: §0.4 lists none, so they are the
    reference register's (IT's consumables, «الأصناف النشطة» / «الأصناف الموقوفة»), «نشط» also the product's
    commonest.
  - *Before the round trip.* The item's levels are checked as the server checks them — whole numbers to 1,000,000
    as typed, the order on Save — and so is a barcode with a space inside, whose contract refusal is a plain 400
    naming no box; the order, the barcode and a warehouse code in the wrong pattern are marked on the same press of
    Save that names a missing value. The server still decides. A stale edit (409 `STALE_DOCUMENT`) re-reads the
    register and the record, and the open dialog rebases on the record as it now is (the item and the warehouse by
    id, a unit or category from its catalog read whole): the refusal stays in the alert box, the boxes show what was
    saved meanwhile, and the next Save carries the new version. Keeping the reader's typing on the old version
    would only meet the same refusal again — or, sent with the new version, silently undo the other person's save.
    A re-read underneath with no refusal (a realtime signal) still leaves the typing alone.
  - *A stray branch is never asked for.* While the branch options are on their way, a remembered branch is not
    sent: one the reader no longer reaches would answer 400 before the page could drop it. If the options cannot
    be read at all, the branch is sent as the URL says, so the page shows the server's answer — rows, or the error
    panel with its retry — rather than loading for ever.
  - *The home* counts the live warehouses and items, each under its read's key; the catalogs' key reads no
    register, so it gets a tile and no count. Each count opens its register on the view it counts
    (`?active=true`, as IT's help-desk counts carry theirs): a bare link would restore the reader's remembered
    filters, and the list could disagree with the figure.
  - *«Add warehouse»* shows only while some branch takes a new store (`canCreate` of the branch options): `can()` is
    blind to scope, and with the top bar on a branch the create key does not reach — or the options unread — the
    form's branch box would offer nothing.
  - *Empty registers* pass the module's sentence as a plain string, as the reference does (the checklist's
    default, item 6): a centred `EmptyState` panel in the table's cell spans the table's scroll width and leaves
    the sentence off screen on a phone (the live check measured it). The catalogs' sentence claims no filter,
    since they open on every status.
  - *A stale save* (409 `STALE_DOCUMENT`) re-reads the record and lays the reader's own changes over it: a box
    they did not touch takes the other person's value, one they changed keeps their typing, so the next Save
    sends only their changes against the new version and never undoes the other save. Codes and names in the other script are isolated
    in a `<span dir>` inside their cell or `<dd>`, never on the `<dd>` itself, so in Arabic they sit under their
    label; the item's Arabic name keeps its order in the English screen.
  - *Words.* The English says «warehouse» throughout (the glossary's term; «store» was a second name for it). A
    keeper who has left is «منتهي الخدمة», HR's and IT's word. The duplicate refusal no longer says the holder is
    active: a retired record holds its name, code and barcode too, and the registers open on active rows.
  - *§19.7's case* runs the boot's `syncNavigationCatalog` in the warehouses suite: an `administrationWarehouse.view`
    holder's whole sidebar is the Warehouses row, and the super-admin sees the four rows (five from P1b.W).
- **P1b.W built** (2026-11-25). Phase 1's last pull request ships as §19.1 says, under the owner's answers
  (§16.12), built on P1a.W and from the same UI checklist (its register, detail, documents-card and dialog lines):
  the supplier register and record with the documents card (OD-11 A), the supplier form, the fifth row «الموردون»
  on `administrationSupplier.view` with the existing `company` glyph (144 → 145), the home's supplier tile, the
  `FRIENDLY` words for `ADMINISTRATION_ATTACHMENT_LIMIT`, `ADMINISTRATION_REFERENCE_INACTIVE` worded for any record
  that names a unit or category, and §19.10.2's supplier sidebar case. With it every §19.10 criterion a pull request
  can meet is met; §19.10.9, the owner's acceptance on staging, remains. Where the code had to choose what the design
  leaves open:
  - *Files beyond §19.8.* `lib/supplier-view.ts` (the phone mask, the papers' scan-state rules, the re-read backoff)
    with its spec, `supplier-fixtures.ts`, and a screen spec for the record besides `suppliers-screen.spec.tsx`.
  - *The phone mask* is the list shape `docs/06-security/security-architecture.md` writes (`298*******4567`): the
    first three digits and the last four, every other digit a star, spaces, dashes and `+` kept; a number of seven
    digits or fewer keeps only its last half, so no list shows a phone whole. A digit is a digit in any script: a
    phone is stored as typed, so «٠١٠…» from an Arabic keyboard is masked as «010…» is, and shown in a `<bdo dir="ltr">`
    so its two ends stay where they were typed (Arabic-Indic digits would otherwise swap round the stars). The record
    shows it whole, and
    the contact people's phones appear on the record only. The register's columns are the code, the name, the masked
    phone, the e-mail, the categories and the status, after IT's vendor register less its contact count; the code
    and the masked phone never break across lines, the table scrolling sideways on a phone instead.
  - *The category filter* shows only to a reader the categories' read admits (`authorizeAny` over the item, catalog
    and supplier write keys, §19.3); for a `.view`-only reader, a remembered `category` is not sent either, so the
    rows never narrow by a filter the screen does not show. The form picks the categories with the shared
    `MultiSelect` (the contract takes a list) over both levels, the live ones and any already picked, a retired one
    kept as `ItCatalogSelect` keeps it; the register's filter stays single-valued.
  - *The tax-number warning* appears three ways and blocks none: a status panel on the record, each holder a link,
    a retired one marked; the `Field` warning beside the box in the edit opened from the record while it holds the
    record's number (a register row carries no matches); and a warning toast after any save whose answer names
    other holders, the create included.
  - *No VAT status anywhere.* Its list is empty until OD-29, so a field or fact would always read «—» or offer
    nothing: under the no-placeholder rule (§13) it joins the screens with its values.
  - *The papers.* Filing is the module's dialog frame with two required values, the paper's label (1–200) and its
    file through the shared `FileUpload` (the category's PDF and images, 10 MB); at 20 papers the card stops offering
    the add and says why, and a raced 21st meets `ADMINISTRATION_ATTACHMENT_LIMIT`. The shared picker checks only a
    dropped file's size, so the dialog refuses a file of another type itself, before it is sent; the server's
    `FILE_TYPE_NOT_ALLOWED`, whose sentence names the category's internal key, gains its en and ar `FRIENDLY` words.
    Removal is confirmed first and says the file stays in the system's records (the link alone goes). While a paper is
    `pending` the record reads itself again after 5 s, then after about as long as the paper has waited (5, 5, 10, 20,
    40 s, then each minute), measured in time from the read that first shows that paper pending, so a write's
    realtime echo a moment later skips no step (a paper filed meanwhile starts the wait over), and stops when none
    is; a 422 on the bytes
    is read as the scan not yet answered (§11.5, until PC-5) and re-reads the record. Each act carries the version
    the record was read at, and the record is mounted afresh for each `:id`, so a dialog left open across Back or
    Forward never acts on another supplier.
  - *The home* gives the supplier register its tile and a live count, P1a.W's rule: a key that reads a register gets
    its count.
  - *Realtime.* Only `administration.itemCategory` gains `['administration', 'suppliers']`: no supplier names a unit,
    so the unit topic does not refetch the supplier screens. The category writes' own re-reads reach `suppliers` too
    (`CATEGORY_SUBTREES` in P1a.W's `catalog-queries.ts`, the one change P1b.W makes there), so the row and the writes
    say the same thing (§9.4) and a category's new name reaches the supplier screens with realtime down.
  - *A stale save* (`STALE_DOCUMENT`) is handled as P1a.W's dialogs handle it: the supplier is read afresh and the
    reader's own changes are laid over it (`carryEdits`, comparing a list by what it holds), so a box they did not
    touch shows the other save and the next Save, carrying the new version, never undoes it; the dialog says so.
    The paper acts read the live record, so their retry carries it.
  - *Refusals beside the field.* A supplier's retired category (`categoryIds`) is worded beside the categories box,
    in general words; the detail's id is not turned into a name, since the select offers only live categories and
    only a race reaches it. An e-mail that is no address is marked on Save before a round trip (a loose check; the
    server decides), and every contact person listed needs a name, as the missing-fields banner says.
  - *§19.10.2's case* for suppliers runs in the suppliers suite: an `administrationSupplier.view` holder's whole
    sidebar is the Suppliers row; the warehouses suite's super-admin case now reads five rows.
- **PX-1 re-detailed** (2026-11-25). The platform slice is re-detailed in
  [administration-module-phase-px1.md](administration-module-phase-px1.md), as §18 and §21 ask, under the owner's
  adoption of OD-19 A, OD-20 A and OD-69 (i) (§16.12). §20's "Money approvals on the platform engine" is written as
  [ADR-041](../03-decisions/ADR-041-money-approvals-on-the-platform-engine.md), Accepted in its documentation
  pull request (PX-1.0). §20's "the next free number is **ADR-039**" was overtaken again: ADR-039 and ADR-040 are taken
  (`docs/03-decisions/README.md`), so this ADR is ADR-041. The ADR settles the shape §15.2.1 proposed, with three
  departures from the plan of record. The host keeps `approvalWorkflowId` and `approvalChainShape`, and the engine
  stays stateless, but the shape holds the rungs as subdocuments in the chain row's own schema rather than
  `string[]` of `permissionKey@level` (§2.1 left the type to the ADR): the strings served OD-20 B's compare, and under
  OD-20 A they would need a parser and a second read for captions. R5's after-commit audit is opt-in per request
  type rather than per host (§15.2.1, §18.3.1 item 5, §20), so one host may register types of both kinds. And
  value bands are not added to the ADR later, as §20 planned: OD-18 A needs no engine change, an engine condition
  (OD-18 B) would be a new ADR, and ADRs are immutable (`docs/README.md` rule 2). The ADR also drops the engine's closing of empty rungs above an approval, as
  §15.2.1 R2's fix ("at every decision, never as 'approved'") asks. The re-detail plans seven pull requests, PX-1.0
  (these documents, with platform core §11's rewrite) to PX-1.6, and records one question for the owner about HR
  leave, PXQ-1, which PX-1 does not wait for. Their design review (Full preset, 2026-11-25) is recorded in the
  re-detail's §13; it is the gate before PX-1.1, which also waits for Phase 1 to close.
- **Phase 1 closed** (2026-11-25). Its seven pull requests are merged: P1a.1 (#780), P1a.2 (#781), the supplier-registry
  ADR-040 (#782, accepted before P1b.1), P1a.3 (#783), P1b.1 (#785), P1a.W (#786) and P1b.W (#787), each green in CI.
  §19.10's criteria 1 to 8 were checked on merged main (`4c6457d4`) by running the specs they name: the page registry
  rose by 4 pages and 10 keys (117 → 121 pages, 431 → 441 keys), the super-admin sees the module's five rows, and the
  scope, concurrency, realtime, language and docs criteria hold. Criterion 9, the owner's acceptance on staging with real
  item families typed in by hand, is the one left; its date and the owner's words are recorded here when it is given.
  - *The permission-matrix section* (§19.2) is not adopted: §6.2 is the module's matrix, as the owner's brief item 5
    asks, and no module since Recruitment keeps a section in `docs/06-security/permission-matrix.md`.
  - *Gaps the check found, none against a criterion:* a role holding only `administrationItem.view` or only
    `administrationCatalog.manage` is checked by the seed spec's row-to-key mapping, not over
    `GET /platform/me/applications`; the §7.2 rows for several listed branches and for section scope are covered by the
    shared rule's unit specs, not by a warehouse integration case; and no spec pins the module's label in the role
    matrix (§6.1 says nothing catches the omission; the label is present today).
- **P2 re-detailed** (2026-11-25). Phase 2, purchase requests, is re-detailed in
  [administration-module-phase-2.md](administration-module-phase-2.md), as §18 and §21 ask, under the owner's
  adoption of every recommended default (§16.12). Its drift check, on `main` at `de38fd71`, found no change since
  `9efdcbd9` in the platform code P2 relies on. P2 is written against the engine as ADR-041 leaves it, which PX-1's code
  pull requests have yet to build, so P2's code waits for PX-1 to close (§18.2), and a second drift check reads the
  merged engine, in a docs pull request of its own, before P2.0. ADR-041 supersedes five points of the P2 text, and the
  code Phase 1 left differs from it in eight places; the re-detail's §1.2 details each, with the plan-of-record changes
  it makes. It plans eleven code pull requests, P2.0 to P2.W2, and records four questions for the owner, PRQ-1 to
  PRQ-4, which P2 does not wait for. Its design review, Full preset, ran on 2026-11-25 and is recorded in its §18: 148
  findings over two rounds, 146 fixed, one escalated (PRQ-3) and one dropped, and a few parts dropped under (a) and
  (d), one of which went to the owner as PRQ-4. It is the gate before P2.0.
- **PX-1 closed** (2026-11-25, when PX-1.6 merges). The platform slice's seven pull requests
  ([administration-module-phase-px1.md](administration-module-phase-px1.md) §3): PX-1.0, the re-detail, ADR-041 and
  their docs (#788), PX-1.1 (#789), PX-1.2 (#790), PX-1.3 (#791), PX-1.4 (#793) and PX-1.5 (#795) are merged, and this
  entry is PX-1.6's. The seven engine defects of §15.2.1 that PX-1 takes
  (R1–R5, R8, R9) are fixed, with R12's tests as their baseline. The re-detail's §11 criteria, checked against merged
  main with PX-1.6 on it:
  1. *One test per defect, failing before its fix.* Each fix pull request's description shows its new cases failing on
     its base commit's source and passing on its head, guards excepted: PX-1.2 for R2 and R4 (on `099b23f1`, PX-1.1's
     merged head; its engine, leave and contract sources are identical to `c95674c4`, the pre-rebase base PX-1.2's
     description names), PX-1.3 for R3 and R8 (on `46e1b345`, no guard), PX-1.4 for R1 (on `46e1b345`; the unset-pin
     case is its guard), PX-1.5 for R5 (on `b07e2f00`; the leave audit case is its guard) and PX-1.6 for R9 (on
     `4816dd97`, no guard).
  2. *The two unit specs exist.* `approval.service.spec.ts` (PX-1.1) and `approver-lookup.spec.ts` (PX-1.3) are under
     `apps/api/src`, which `npm run test -w apps/api` runs.
  3. *Integration coverage.* `apps/api/tests/integration/approvals.spec.ts` (PX-1.1) writes a chain through
     `PUT /api/v1/platform/approvals` and drives a leave request through `pendingApproval` to approved and to rejected.
  4. *Requests in flight read live.* PX-1.4's unset-pin case passes. PX-1's diff, from `4c6457d4` to PX-1.6's head,
     adds no `*.cli.ts` file and does not change `apps/api/src/platform/kernel/bootstrap.ts`.
  5. *Leave keeps its audit.* That diff does not change `apps/api/tests/integration/hr-leave.spec.ts`, which is green on
     PX-1.6's head. Leave registers without the audit option (PX-1.5), and PX-1.1's case of the engine's row beside
     leave's own is green.
  6. *The ADR was accepted first.* PX-1.0 made ADR-041 Accepted (`c49f0cfe`), with its README row and ADR-011's row
     naming the superseded bullet, and merged (#788) ahead of PX-1.1 (#789). Its last commit is the Phase 1 close above
     (`050fa94f`), a docs commit after the acceptance that does not touch the ADR.
  7. *Gates.* PX-1.0 to PX-1.5 merged green in CI; PX-1.6 passes §18.5's gates locally, and CI runs them on its pull
     request. No permission key changed, so the permission matrix has nothing to regenerate.
  8. *Docs.* Each code pull request carries its CHANGELOG entry. Platform core §11 matches ADR-041 from PX-1.0 on; its
     "from PX-1" marks stay true once PX-1 has shipped, and the re-detail asks for no change to them. This entry records
     the close; the owner is told when PX-1.6 merges.
  - *Still open after PX-1:* PXQ-1 (re-detail §2) was answered on 2026-11-25, option 1 (§16.12): a leave request nobody
    can approve goes to HR. It is an HR slice of its own, planned in `leave-management-design.md` §16, after PX-1.6;
    until it ships such a request waits for an override within reach. The read-only counts of re-detail §10 (C1 and C2
    before PX-1.2 deployed, C3 before PX-1.6 merges) were not run: they need production access, which this work does
    not have (the organization's MongoDB Atlas access for AI clients is off). PX-1.2 and PX-1.6 shipped on the safe side
    the plan states (a request nobody can decide waits; an off-type rung is unstaffed), and the counts stay the owner's
    or an operator's to run.
- **P2 engine drift check** (2026-11-25). The second drift check the P2 re-detail asks for before P2.0 (its §3) read
  the engine PX-1 built, PX-1.1 to PX-1.6, on `a4434d00`, PX-1.6's head, and its hosts as they now stand: HR leave's
  service and model, and the chain screen at `/system/approvals` with its source scan. It compared them with the
  re-detail's §1.2 A items 1–5 and 17, its Terms, §4.4, §8, §10.2 and §12's engine-facing cases. The engine is as
  ADR-041 leaves it, and nothing asks for an engine change. The re-detail, now v0.4, records nine differences as its
  §1.2 E, items 23 to 31, each folded into the sections it names:
  - *Rules.* Off `pendingApproval` the detail's trail also clears `currentStep`, as leave's does, so a cancelled PR
    marks no rung as waiting. The subject maps each stored entry to the engine's `DecidedEntry`, the decider's id as a
    string, and the append turns it back into an ObjectId, as leave's do. The submission's conditional write sets both
    pin fields from one `pinOf` result, since the pin's own check runs only at create and save. The record's earlier
    rounds name a rung by its caption, else "Step n", since the chain screen writes no caption and an entry stores no
    level; settled as an engineering choice, its alternatives recorded in the re-detail's item 27.
  - *Wording.* The `approvalDecision` row carries the engine's own fields, `permissionKey` and `covers` among them, with
    `overriddenWith` and `covers` only where the engine writes them. The trail's `currentStep` gives the live rung to a
    host that holds an `AuthContext`; the stuck audience is still chosen by the rungs left, after a decision and in the
    sweep alike. The audit option is checked through a mock of the platform barrel, and the chain screen's source scan
    joins the specs that stay.
  - *Pins.* The engine, leave and chain-screen lines PX-1 moved are re-pinned, and so are the re-detail's citations of
    this file past §16.12's log, which moved three lines when the owner's answers of 2026-11-25 were logged.
  - *Next.* Nothing in the engine holds P2 back: P2.0 may open once PX-1.6 and this docs pull request have merged.
    Phase 1's criterion 9 (the owner's acceptance on staging) is still owed; it does not hold P2, under the owner's
    instruction of 2026-11-25 to finish P2 and stop there (§16.12).
- **P2.0 built** (2026-11-25). P2's first code pull request ships as the §3 row of
  [administration-module-phase-2.md](administration-module-phase-2.md) says, on PX-1 as it closed, with no module code
  (§18.1, §18.4): the audit verb `approvalDecision` (OD-82 A) with its en and ar labels, the approval panel's captions
  in the reader's language with no rung key, and the chain screen's names in the reader's language. Where the code had
  to choose what the re-detail leaves open:
  - *The English label* is "Approval decided": the catalog's `approvalDecided` words
    (`packages/contracts/src/events/catalog.ts:872`), capitalized as every English label on the audit screen is, and as
    §10.3's cost note writes it (`administration-module-design-integration.md:566`). The Arabic is the catalog's
    «البت في اعتماد» as it stands.
  - *A caption with no words in the reader's language* shows the level's name, never the other language's caption, so
    the panel never mixes its languages. An empty caption is the empty string, as the panel read it before; no trimming
    is added.
  - *The census pin.* The census specs read `AUDIT_ACTIONS` and check only that each verb in it has a label, so nothing
    failed if the verb were dropped. `system-admin-i18n.spec.ts`, which the re-detail's §12.3 had kept unchanged, gains
    one case that pins the verb, and its two labels to the catalog's words. The re-detail's §12.3 and §13 now list it, as
    its §13 asks of a pull request that deviates.
  - *The chain editor is pinned at its source.* Its dialog opens only on a click, which the web suite's static renders
    cannot make (`apps/web/vitest.config.ts`), so `ApprovalWorkflowsPage.spec.tsx` renders the list in both locales and
    reads the editor's three selects, and the page as a whole, from the source, as `roster-dialog-dismissal.spec.tsx`
    reads its dialog.
  - *The caption's contract comment is corrected.* It said an uncaptioned rung reads «من عنده <key> على <level>»
    (`packages/contracts/src/platform/approvals.ts:44-47`), which the panel no longer shows from P2.0 on; it now says
    the approval panel names the rung's level, never its key. Only the comment changes, so no behavior does. The file
    was not on the re-detail's §13 list, and its §14 does not bar it (§14 bars the engine's folder, rbac and the
    permission contracts); §13 now lists it.
- **P2.1 built** (2026-11-25). Phase 2's first module pull request ships as the P2 re-detail's §3 row says
  ([administration-module-phase-2.md](administration-module-phase-2.md)), under the owner's answers (§16.12): the yearly
  formatter and parser in the contracts, the yearly series and its floor in `shared/document-number.ts`,
  `shared/cairo-day.ts`, and `stockTracked` on items (OD-14 C). No key, route or page; nothing takes a number before
  P2.3. Where the code had to choose what the re-detail leaves open:
  - *The year in a number is four digits.* `formatAdministrationNumber(kind, year, seq)` throws on a year outside 1000
    to 9999, as it throws on a sequence no counter hands out, since `{YYYY}` prints four digits and the server's year is
    a Cairo calendar year; `parseAdministrationNumber` answers `{ kind, year, seq }` and reads only that spelling. A
    master code and a document number never parse as each other.
  - *A document series' prefix carries its year.* `DocumentNumberSeries.prefix` is «PR-2026», where a master series'
    is its kind's «ITM», because each year restarts; `documentNumberSeries(kind, year)` builds the series, keyed
    `<kind>:<YYYY>`.
  - *One instant, one helper.* `documentNumberAt(kind, at)` answers both the business date (`cairoCalendarDate(at)`)
    and the series, whose year is read from that business date, so the stored date and the counter key cannot fall on
    two sides of Cairo's midnight; P2.3's submission calls it once.
  - *`shared/cairo-day.ts` re-exports four names*, the four §1.7 lists for it: `cairoCalendarDate`, `cairoYmd`,
    `cairoDayStart` and `addDaysYmd`, which cover §3.5's day bounds and an instant's Cairo date and year. Others join
    when a caller needs them.
  - *`stockTracked` on the row is optional with a default, not required.* A create always writes it (the contract's
    default, `true`, which the model's default repeats); a row from before P2.1 lacks it, and an edit of that row
    writes the field only when the edit sets it, so no row is rewritten. The row's type therefore says
    `stockTracked?`, and every reader, the DTO mapper and the audit snapshot, says `stockTracked ?? true`, so telling
    an older row that it is a stock item records no change (its version still moves). The update takes the field
    optional and never null.
  - *A change of kind is an ordinary edit.* It has no rule of its own and no key of its own; a PATCH that sets it is
    held to the category's level like any edit but a status change (P1a.2's `isStatusChangeOnly`).
  - *For P5's re-detail, answered by the owner on 2026-11-29 (§16.12):* may an item's kind change once a movement
    names it or it holds a balance? Until P5 nothing reads the kind, so P2 lets the desk change it on any edit, as the
    base unit could be changed before its lock (§2.3.4). From P5 the kind stays editable until the first stock
    movement names the item; after that a change is refused 422, a sibling of the unit lock's code, asked through the
    same checker registry; and P5's posting reads the item's live kind, never a line's copy ("P2's open questions
    answered" below).
  - *The floor's pattern ends at the string's true end.* Re-detail §6.3 wrote the pattern with a closing `$`. MongoDB
    reads `$regex` with PCRE, whose `$` also matches before a final newline, so a hand-typed «PR-2026-000042\n»
    would pass it, outgrow every real number by one character and floor a missing counter at 0. The pattern ends in
    `(?![\s\S])` instead, which PCRE and JavaScript read alike, checked on mongod 7.0; the prefix stays anchored, so
    `ux_number` still bounds the read, and re-detail §6.3 now prints that pattern. Phase 1's `codePattern`, the item
    and supplier codes' floor in the same file, ends in the same `$`; it is master-code code outside P2.1 and is left
    as it is, an item for the owner to schedule.
  - *The client's create type, and five files outside P2.1's rows.* With the default, the parsed create body always
    carries the field, so the contracts add `CreateAdministrationItemInput` (`z.input`), ATM's `CreateAtmBankInput`
    precedent, for what a client sends. Five files that re-detail §13 gives to other slices or to none change for it,
    each type-only, and §13 now names P2.1 on each: `api/catalog-api.ts` (`createItem` takes the input type),
    `api/catalog-queries.ts` (`useCreateItem` takes it) and `lib/item-form.ts` (`itemCreateBody` returns it) in the
    web, because `CreateAdministrationItem` now requires `stockTracked`; the web's `screen-fixtures.tsx`, whose item
    fixture gains `stockTracked: true`, because `AdministrationItemDto` gained a required field; and the API's
    `administration-indexes.spec.ts`, whose service input carries `stockTracked: true`, because that input is typed as
    the parsed body. The form gains no kind field before P2.W2.
  - *A pin off by one.* Re-detail §4.1 cited `cairoDayStart` at `cairo-date.ts:147-151`; it is `:148-152`, now
    corrected there. No other file P2.1 cites had changed since `de38fd71`.
- **P2.2 built** (2026-11-25). Drafts ship as the P2 re-detail's §3 row says
  ([administration-module-phase-2.md](administration-module-phase-2.md)): the four keys and the page, the model with
  every field of its §6.1 and its indexes, `shared/lifecycle.ts` and the whole table of its §7, the register, the
  record, the create and a draft's edit by its requester alone, the item reads opened to `.create`, the unit lock and
  its first registrant, the topic, the census rows and the bundles of its §9.3. Where the code had to choose what the
  re-detail leaves open:
  - *The record carries what P2.2 can fill.* The model holds every field; the detail DTO leaves out `approvalTrail`,
    which P2.4's row brings ("the trail on the detail"), and `attachments`, which P2.6 brings with their scan states,
    so no reader is handed a field that is always empty. Every other field of the re-detail's §6.5 is there, and
    nothing beyond it: the detail's `requester` is design §2.1's `PersonSnap` alone, with no HR employee id (review
    fix).
  - *`availableActions` reads the pairs from P2.2.* The re-detail computes it "from the whole table, the pairs and the
    trail's flags" (§4.4), so the two pure predicates it reads, pair A1's set and pair B1's current round, ship with it;
    P2.4 adds their refusals. With no trail before P2.4, a decide or return is listed `notYourStep` to an approve
    holder.
    The reasons are asked in the order the act's own route refuses: a key that does not cover the Unit (`outOfReach`)
    before ownership (`notRequester`), so the draft's edit and submission also say `outOfReach`, which §4.4's
    `enabled` column leaves out; the pairs before the rung. A decide is named under `.approve` unless the reader stands
    on no rung and holds the override. `outOfReach` also answers a key that covers the Unit but whose selector the top
    bar narrows away from the request's branch (ADR-028), since `keyCoversUnit` ignores the top bar and the act's
    route, which loads the request through that selector, would answer 404 (review fix). The cancel keeps the cover
    alone: the re-detail's §7.4 loads it under `.view`.
  - *Who raises one.* The refusals run in §4.4's order: no employee, no branch or department, left, placement
    mismatch. A department id the organization no longer holds counts as no department, and so does HR's directory
    spelling of a missing id, the text `'null'`. *Answered by the owner on 2026-11-29 (§16.12):* so does a closed
    copy, or a copy in a closed branch (`requester` · `unplaced`); a request filed on it before it closed carries on.
  - *A line id sent twice is refused by the contract* (400), so two lines never share an id that P4's claims cite.
    *Answered by the owner on 2026-11-29 (§16.12):* two lines may name one item, told apart by their notes, since every
    later phase reads a line by its id and OD-14 C leaves the notes the only description a line has; the suite pins
    it.
  - *Every draft save rewrites every snapshot*, a kept line's too, its unit read again from the item (OD-07); a kept
    line whose item no longer resolves keeps its copy and still takes the edit's quantity and notes. The requester's
    snapshot is read again from the directory by the stored employee id, and kept as stored when the directory cannot
    say. An item's snapshot names its unit `null` when the unit is no longer on file, as the item's own DTO does.
  - *The requester's snapshot names the filing copy* (review fix). The re-detail's §6.5 row pairs the request's
    `departmentId` with the snapshot's `departmentName`, and its §4.2 keeps a request filed on its copy for good, so
    the create and every draft save copy the person's name, code and job title beside the copy the request is filed
    on, not the department HR names today. They differ only after HR moves the requester while a branch- or
    organization-scope `.edit` still reaches the old copy (the re-detail's §4.2 assumes a department grant). Before
    the fix such a save named the new department beside the old copy, and one after HR dropped the department crashed
    on the directory's `'null'` spelling; `resolvePerson` now reads that spelling as no department for every caller.
  - *The trail compares ids, never names*: the requester as user and employee ids, each line as `{ itemCode, qty,
    notes }` (design §10.1, "lines summarized"). A save that changed none of those writes no row and sends no signal,
    the warehouse's rule.
  - *The unit lock's checker* counts every request but a cancelled one that never took a number, and registers as the
    feature's index loads, with the manifest.
  - *The vocabularies are in the contracts* (house style): the acts and their reasons, and the create's and edit's
    detail codes, `ADMINISTRATION_PURCHASE_REQUEST_DRAFT_PROBLEMS`. `TransitionDef` gains `substitute` (the override
    beside `.approve`) and `ownWithdrawal` (rows 6 and 7), and the creation row is `from: null`; `decisionTransition`
    picks row 3 or 4, `reasonRequired` holds a numbered draft's reason, and `cancelProblem`'s detail is
    `lines.<i>.orderedQty` · `ordered`, which P2 never reaches.
  - *Five files outside the re-detail's P2.2 rows (its §13).* The web's `FRIENDLY` table words the three new codes
    now, not in P2.W1, because `errors.spec.ts` requires every `ADMINISTRATION_` code worded in both languages as it
    ships; `ADMINISTRATION_EMPLOYEE_EXITED`'s words still name a warehouse's keeper, for P2.W1 to say of a requester
    too. `catalog/items/item-rules.ts` holds the unit lock's refusal, `unitLockRefusal`, beside the item's other
    refusals; `people/people.service.spec.ts` covers `self` and `resolvePerson`; `shared/master-data.ts` exports its
    `escapeRegExp`, so the register's number search and the master registers escape one way. And the module's
    indexes spec imports the manifest before the model list: the model spreads the engine's pin fields, and the
    approvals barrel as a process's first platform import meets a load-order cycle in the organization layer
    (`organization/shared/org-unit.ts` ↔ `audit.service.ts` ↔ `directory-profile.service.ts`), a platform finding
    not changed here and listed for the platform's owners in
    `docs/10-reviews/2026-11-administration-design-cross-module-findings.md`. Its read-only check of the people service
    now allows the organization's repositories read by id.
  - *The files outside the module carry only their census rows and counts.* The workforce reset's classification and
    its two specs, and HR's name-copy census and its spec, do not pass today's Prettier at `cad4c409`; P2.2 leaves
    their other lines as they were, so HR's owner reviews the rows alone (re-detail §6.4), and the lines it adds are
    Prettier's.
  - *Pins that moved since `de38fd71`*, none changing a rule, read after P2.2: the page registry stood at 122 pages
    and 443 keys on `cad4c409` and reaches 123 and 447; the item edit's unit lock check is `item.service.ts:237`, its
    unit write `:251-252` and its `labels` `:142-149`; `ALL_REALTIME_KEY_PREFIXES` is `invalidation-registry.ts:750`;
    the warehouses' census row `targets.ts:248-255`. The re-detail's §1.2 D and §12.3 carry the same re-pins.
- **P2.W0 built** (2026-11-25). Phase 2's first web pull request ships as the P2 re-detail's §3 row says
  ([administration-module-phase-2.md](administration-module-phase-2.md) §9.4, §12.3, §13), from the P2 UI checklist's
  P2.W0 part: `components/ReferencePicker.tsx`, the module's one reference picker, rebuilt in the module after IT's
  `VendorPicker` (D-21), and Phase 1's keeper box, `EmployeePicker`, drawn by it with its props, its two exports and
  its header comment kept. No key, route, page, word or API changes, so the warehouse form is reviewed alone. Where the
  code had to choose what the re-detail leaves open:
  - *Who owns "only on a non-empty search".* The picker calls the caller's hook as `useSearch(search, allowed &&
    typed)`, `typed` being `search.trim() !== ''`, and shows the results box only while `typed`, so the rule is
    written once for every user. `usePeopleSearch` keeps its own guard, unchanged; the request that leaves the browser
    is the same.
  - *The hook's answer* is read as `useQuery` answers a page, `{ isPending, data?: { items } }`, a type local to the
    file (no caller needs to name it, as HR's `ApplicantPicker` keeps its own). The page's size stays the hook's: the
    keeper search asks for 8 (`PEOPLE_PICKER_ROWS`), and P2.W1's item search is to ask for the same. The re-detail's
    §9.4, which listed "8 rows" among the picker's own properties, now says so.
  - *The four texts are i18n keys* the picker says through `t`, in the reader's language; it names no key of its own,
    so `i18n.ts` and the module's i18n spec do not change, and the module's key scan finds the keeper's four keys in
    `EmployeePicker.tsx`. The re-detail's §13 had `i18n.ts` change in P2.W0 for "`ReferencePicker`'s texts"; it now
    lists the file for P2.0, P2.W1 and P2.W2, the picker's texts being `ItemPicker`'s keys.
  - *A result row's contents* are the caller's (`renderRow`), inside the picker's button, which keeps the pressed state,
    the classes and `text-start`. The keeper's row is the name, the «منتهي الخدمة» badge for one who has left, and the
    code left to right, as before.
  - *`data-keeper-chip` is dropped.* The chip's attribute named the keeper in a picker that is no longer only the
    keeper's, and no spec or style read it (the checklist's search over `apps/web/src`). It is the one difference in
    the markup.
  - *No change of behaviour, shown three ways.* The keeper box's markup was rendered in 13 states (no access with
    neither key and with `.edit` alone; empty; a pick; a refused pick; spaces typed; searching; nothing found; rows with
    and without a pick; the create, edit and left-keeper warehouse dialogs) in Arabic and English, on `1210ebcc` and on
    the head: all 26 are byte-identical but for that attribute. `pages/warehouses-screen.spec.tsx` passes unchanged. And
    the review's live check drove the warehouse create and edit dialogs' keeper box in a browser, against a seeded API,
    on `1210ebcc` and on `60d10a9c`, in Arabic and English at 1280 and 390 px: a name and a code typed (the spinner, the
    rows), nothing found, spaces alone, a leaver not offered, a pick (the search emptied, the row pressed), the clear
    button, a pick by keyboard, a stored keeper, a keeper who has left, a long keeper name, and a save refused because
    the picked keeper left meanwhile (the chip red), then cleared and saved. The picker's HTML in all 84 states per
    build matched but for that attribute and, in the 4 refused saves, the leaver each run used; side by side, the
    screenshots differ only by what each run typed or seeded (its own warehouse code and leaver, and so the register's
    rows) and by the spinner's frame. The merge of main and the review's fixes change nothing the warehouse form draws.
  - *Found and left alone.* At 390 px a long name in a result row splits the code at its hyphen («EXT-» / «011»): the
    code's span has no `shrink-0 whitespace-nowrap`. It is so on `1210ebcc` too, and mending it is a change a user sees,
    which P2.W0 is not to make; it is for a fix of its own, or for P2.W1, whose `ItemPicker` row can carry those classes
    from the start, as IT's `AssetPicker.tsx:528-529` writes a code beside a long label.
  - *Specs.* `administration-employee-picker.spec.ts`'s no-access case reads `ReferencePicker.tsx` for `if (!allowed)`
    and holds `EmployeePicker.tsx` to passing `allowed`, `usePeopleSearch` and `administration.people.noAccess`
    (§12.3); its other cases stay. Beyond §13's list, `components/reference-picker.spec.tsx` renders the picker in each
    state (no access and no search; nothing typed; a spinner; nothing found; the rows, the picked one pressed; the chip,
    red when refused; both languages) and the keeper box on it (its rows, its words, its chip red while the form refuses
    the keeper, a pick handed to the form's `onChange` with `pickerLabel`'s label), and holds the module to one results
    box; the re-detail's §13 now lists it. The node suite has no DOM, so what was typed is seeded by replacing React's
    `useState` in that spec, as `useDocumentTitle.spec.ts` replaces `useEffect`; a pick and a clear are read as
    source.
- **P2.3 built** (2026-11-25). The submission ships as the P2 re-detail's §3 row says
  ([administration-module-phase-2.md](administration-module-phase-2.md)): the adapter `shared/approvals.ts` — the
  type registered with `{ audit: 'host' }`, the Unit, OD-19 A, the eligible-approver check and the remap —
  `POST /:id/submit` with the yearly number (`documentNumberAt`, read once) and the pin (both fields from one
  `pinOf`, in the conditional write), the approvers' notice, its template and the seed-coverage spec, the event
  `.submitted`, and criterion 8's script. Nothing decides, returns or cancels a request yet. Where the code had to
  choose what the re-detail leaves open:
  - *The remap ships its two codes.* The §3 row puts the remap in this slice and §5 ships each code with the slice
    that first raises it, so `ADMINISTRATION_APPROVAL_NOT_PENDING` and `…_NOT_YOUR_STEP` ship with
    `…_CHAIN_MISSING`; nothing calls the remap before P2.4's decide. The web `FRIENDLY` table words all three now, as
    P2.2 did its three, because `errors.spec.ts` requires every `ADMINISTRATION_` code worded as it ships; each
    detail's remedy stays P2.W1's `lib/refusals.ts`.
  - *A copy no longer on file reads as moved.* The Unit's guard refuses `departmentId` · `copyMoved` when the copy
    lies in another branch, and also when the organization no longer holds it: either way no Unit of the request's
    branch can be read. A copy written before the catalog existed, with no `catalogId` field, reads as unlinked.
  - *The approvers told are the ones the check found.* The notice goes to the eligible approvers the submission read
    before its transaction, the same read that passed OD-19 A, rather than a second engine read after the commit.
  - *The conditional write is the repository's, and a lost race is answered from the request as it stands.* The
    submission writes through `updateById` on the transaction's session, as the draft's edit does: `{ _id, __v }`
    with the repository's draft condition (`writeConditions()`) and `.create`'s scope, so the service builds no
    query (coding standards §2; guard spec 10). Its miss is answered inside the transaction, from a re-read under
    that scope — 404 when the scope no longer finds the request, 422 `ADMINISTRATION_INVALID_TRANSITION` when its
    status moved, else 409 — so the transaction aborts and its number goes back. The suite's ten-at-once case
    submits one draft twice; the loser is refused 422 either at its status check or, when both pass the checks, by
    the write's miss, whose number goes back. The miss's 409 branch (the draft still a draft at a moved version) has
    no deterministic case, since the plan's race hook (§12.2) names P2.4's decide and return only.
  - *Pair A1's set is the request's rule.* `pairA1Of` joins `purchase-request-rules.ts` (P2.2's `inPairA1` now
    reads it), and the adapter, which imports no feature, takes the set as given, with the caller as submitter.
  - *The registration is the manifest's import.* The adapter registers as it loads, and the manifest imports it
    beside its permissions (design §6.4), so the type exists whatever feature loads first.
  - *Vocabularies in the contracts*, P2.2's house style: `ADMINISTRATION_PURCHASE_REQUEST_SUBMIT_PROBLEMS` (the
    submission's four line rules and `copyMoved`, which P2.4's decision and return also meet) and
    `ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS` (`noChain`, `unstaffed`, `noEligibleApprover`). The event catalogue
    gains the module's name and the entity word «طلب شراء» with its first event, and its spec now checks the
    module's samples.
  - *P2.2's hand-planted numbers moved a year.* The integration file's P2.2 cases planted 2026 numbers for the
    register's search, an edit's order of checks and the unit lock; this year's series would then floor above them
    and the first submission could not take «PR-<year>-000001». They plant 2025's now, a year no case submits in;
    what they test is unchanged. Since the boot seed already ensures this year's counter, one case of the
    submission's own drops that counter and plants a number above it, so the floor each first submission sets for
    its series (plan §6.3, §8.2 step 6) is held by a test.
  - *The contention script* reads the staging URL and ten focal points' tokens from the environment, and prints
    neither; it names the first focal point's active items cycled to 100 lines, makes the ten drafts one after
    another and submits them at once, printing each status, number and time; it exits 1 on a miss. It cancels
    nothing, since a cancel is P2.5's act.
  - *Pins.* The engine and notification lines the slice relies on hold as the re-detail cites them
    (`request-type.registry.ts:37-43`; `approval.service.ts:119-127, 152, 310-317, 540`; `workflow.model.ts:44, 74`;
    `approval-trail.ts:26`; `notification.service.ts:115-116`). Three sets moved, each re-pinned where the re-detail
    cites it (its §1.2 items 13, 25, 26, 28 and 31, §1.2 D, §3, §5, §6.3, §8.1–§8.3, §8.6 and §12.3):
    - PXQ-1 (`375abac5`), on main below `90401f23`, moved HR leave's service: the registration `:67-73` → `:68-74`,
      `ownEmployee` `:87-92` → `:88-93`, the Unit `:103-113` → `:104-114`, `subjectOf` `:124-138` → `:125-139`, the
      create's pin `:334-341` → `:335-342`, the conditional append `:619-641` → `:626-648` (its `isDeleted` `:624` →
      `:631`, its ids turned back `:630-634` → `:637-641`) and the trail off `pendingApproval` `:701-711` →
      `:719-729`; and `HrLeaveTemplates`, `hr-leave.ts:554-564` → `:558-568`.
    - This slice moved the event catalogue's `EVENT_MODULE_NAMES` `catalog.ts:657-664` → `:662-670`, its
      `buildEventCatalog(` call `:1486-1492` → `:1508-1515` and the `approvalDecided` words `:872` → `:881`;
      `catalog.spec.ts:147, :181` → `:152, :197`; the web `FRIENDLY` table `errors.ts:8-332` → `:8-345`; in the
      contracts' `administration.ts`, by one line, the master codes' width (`:24-28` on `de38fd71`, now `:27-31`),
      their pair (`:38-68`, now `:41-71`) and the attachment bound (`:112-120`, now `:189-197`), which P2.1 and
      P2.2 had moved first; and the seed's code counters (`administration.seed.ts:35-44`, now `:66-75`, P2.2 and
      P2.6 first).
    - Design §18.3.2's threshold is `administration-module-decisions-and-phases.md:2286-2288`, not `:2285-2286`
      (re-detail §16, criterion 8, corrected there).
    - One citation runs the other way: HR's frozen leave design cites the re-detail's `ui-consistency` pass at
      `administration-module-phase-2.md:1099` (`leave-management-design.md:834`), which P2.1 to P2.3's edits of the
      re-detail moved to `:1255`; that design is HR's to re-pin, and it is left as it stands.

    No page, key, navigation row, topic or census row changes: the page registry stays at 123 pages and 447 keys,
    and the event catalogue reaches 224 events, every administration one reachable.
- **P2.6 built** (2026-11-25). Request attachments ship as the P2 re-detail's §3 row says
  ([administration-module-phase-2.md](administration-module-phase-2.md)), in the supplier papers' shape (P1b.1):
  the category `administration-request-attachments`, the `purchaseRequest` authorizer, the three routes and the scan
  states on the record. Built beside P2.3, on P2.2; a submitted request is planted in its integration cases. Where the
  code had to choose what the re-detail leaves open:
  - *The act's key, of two.* The write routes take `.create` or `.edit`; each held key is tried with its own scope,
    and the first whose scope finds the request AND covers its Unit (`keyCoversUnit`) is the act's key, its scope also
    the link write's filter. *Answered by the owner on 2026-11-29 (§16.12), amending the re-detail's §4.2 and §4.3:* a
    finder that covers no Unit (an `own` `.create` finds what its holder raised and covers none) passes to the next
    key, as the first build did before P2.6's review took it out as a rule the re-detail did not state; 403 when some
    key found the request but none covers it, 404 when none found it. Then the requester (403), the draft (422), the
    version (409) and the act's rule: the bound of 20 on a link (422), a file the request does not list on a removal
    (404).
  - *The authorizer's write branch is the route's whole rule*: the act's key covering the request's Unit, the
    requester, a draft, as P1b.1 held the supplier's write branch to the paper routes' own rule. So `/platform/files`
    (upload, replace, update, archive, restore and delete) is no wider than the module's routes: a colleague of the
    same department with a `file.*` key changes nothing of another's draft. The read branch, the bytes route and the
    scan states ask the record's own read, `service.get` (design §11.3's `.view` then `.approve`, each with its own
    scope, at every status), so the files and the record cannot come to disagree on who reads a request (review fix:
    the first build kept a second copy of that loop).
  - *What the record offers* (review fix). The re-detail's §4.4 has the record offer attachment writes "while the PR
    is a draft and the caller is its requester"; the route also asks the act's key, which a requester HR has moved
    no longer holds over the old copy (§4.2). The rule P2.W2's attachments card reads is therefore the DTO's: where
    the write keys a reader holds share one scope and reach, as the department requester's bundle grants them, the
    writes are offered exactly when `availableActions` holds `edit` or `submit` enabled, never on the status and
    `requesterUserId` alone. Since the owner's answer of 2026-11-29 the route agrees with that for every role: a
    custom role that gives the two keys different reach no longer meets the route's 403 where `edit` is enabled, and
    a grant added never takes a write away. No field is added.
  - *The category* is titled «مرفقات الطلبات» / "Request attachments" (design §11.2 names its key and purpose only).
    Its formats and limit are constants of its own in the contracts, equal to the supplier papers' today, because one
    key per purpose keeps a later answer to OD-76 or OD-77 for one list from moving the other. The purchase-request
    feature ensures it, as its first user; where the ensure lives once material requests share it is P6's.
  - *Scan states on every answer of the record*: the read and the two writes answer the detail, each file's state read
    once. A reader the authorizer would not let open the files (a custom role whose read keys do not reach the request)
    gets every state null and Files is not asked in their name, P1b.1's rule; the question is the record's own read,
    so a request's scope is honoured where a supplier has none.
  - *An archived file is unavailable on both sides* (review fix): the record names its state null (design §11.4,
    «الملف غير متاح») and its bytes route answers 404, although Files still reads an archived file by id
    (`readEntityOwnedBuffer` skips deleted rows only). The supplier papers' bytes route sent an archived paper all
    the same, P1b.1's code; *answered by the owner on 2026-11-29 (§16.12)*, it now answers 404 too, by the same check.
  - *A removal unlinks only*: the file stays in Files as history, as a supplier paper's does (design §11.4, list B,
    "entries are added and removed"). No replace route ships: §11.4's replace of a `blocked` entry serves a
    required-file gate, and OD-76 A requires no file of a request.
  - *The guards admit one more writer.* Design §5.16 spec 9's scan read the service as the request's only writer; the
    link write is the repository's, as the supplier's is, so the spec now holds it to the list alone (a `$push` or
    `$pull` of `attachments`, the writer and the version) and to the file feature as its only caller, and spec 10 reads
    its filter for the version and the draft set. Integration cases reach the same filter against the database, a load
    since overtaken refused by the write itself, and the seed-order case holds the category's step to its place and
    its own catch (review fix).
  - *Three files outside the re-detail's P2.6 rows (its §13), which now names P2.6 on each*: `administration.mappers.ts`
    maps the detail's files; `purchase-request-guards.spec.ts` carries the scans above; and
    `packages/contracts/src/errors/index.ts`, whose `ADMINISTRATION_ATTACHMENT_LIMIT` comment now names the request's
    files beside the supplier's papers (comment only).
  - *Pins that moved since `de38fd71`*, none changing a rule, read on `90401f23`: the supplier papers' cached category
    is `supplier-files.ts:65-76` (re-detail §4.3 `:67-76`) and their upload `:277-308` (`:277-300`); the list's bound
    is `packages/contracts/src/modules/administration.ts:189-196` (§1.2 item 12 `:120`, §4.3 `:112-120`); its refusal
    `packages/contracts/src/errors/index.ts:734-740` (`:732-737`); the supplier's link schemas
    `administration-procurement.ts:106-127` (§5 `:100-117`). The authorizer's `supplier-files.ts:83-98`,
    `shared/file-upload.ts:19-28` and ADR-023's `:63-73, 160-169` hold.
- **P2.4 built** (2026-11-29). Decisions and returns ship as the P2 re-detail's §3 row says
  ([administration-module-phase-2.md](administration-module-phase-2.md)), under the owner's answers of 2026-11-25
  (§16.12) as the re-detail records them: PRQ-1 option 1 (a return folds the cuts and drops a line cut to nothing),
  PRQ-2 (a) 1 and (b) 1 (procurement is the `.cancel` holders at organization scope; the stuck audience is chosen by
  the rungs left), PRQ-4 option 1 (pair B1 binds an override's second empty rung). `POST /:id/decide` with OD-17's
  cuts, pairs A1 and B1, the conditional append and the after-commit `approvalDecision` row; `POST /:id/return`;
  `GET /awaiting-decision`; the trail on the record; the notices of the re-detail's §11.1; the race hook; the events
  `.approved` and `.rejected`; the automation design's row. No cancel, withdrawal, sweep, summary or screen. Where the
  code had to choose what the re-detail leaves open:
  - *The engine is still reached through the adapter alone.* `shared/approvals.ts` gains the decision asked once and
    remapped (`decideOnChain`), the trail (`trailOnChain`, and `settledTrail` for a request off `pendingApproval`),
    the live rung's eligible approvers after a decision (`eligibleApproversOf`) and the round's first unsettled rung
    (`firstUnsettledRung`); the service imports no engine file, and a guard spec holds it so.
  - *The key that found the request scopes its write.* A decision and a return load under `.approve`'s scope, then
    `approval.override`'s, and the scope that found the request is the conditional write's own filter, as P2.6's link
    write is. A miss is answered from a re-read under that scope: 404, then 422 `ADMINISTRATION_APPROVAL_NOT_PENDING`
    once the status left the pending set, else 409.
  - *The chain's writes are the repository's* (coding standards §2): `appendDecision` and `archiveRound` over one
    `chainWrite` whose filter holds the version, the pending set and no entry at the index the next one takes. The
    service hands it the status and the stamp, so the repository names no status; guard spec 9 now admits the
    repository's two writes, the chain's and the file links'. Each awaits the collection before it writes, as every
    other write does (RK-03), and the module's RK-03 scan now reads both.
  - *A race's answer follows from that order.* A return and a decision that interleave on rung 0 answer 409 only when
    the decision lands first, since the request is still waiting; when the return lands first the decision's miss
    finds a draft and answers 422 `ADMINISTRATION_APPROVAL_NOT_PENDING` (the re-detail's §8.3 step 6). The suite tests
    both orders. The hook's points run after the engine's answer (a decision) and after the trail's check (a return),
    just before each write.
  - *A blank comment is no reason.* A rejection whose comment is empty after trimming is refused 422
    `ADMINISTRATION_REASON_REQUIRED`; the comment is stored as sent. An approval's comment stays optional.
  - *The cuts' refusals.* Each cut on a line the request does not have, or above the line's open quantity, gets its
    own detail; `nothingLeft` is asked only once every cut names a line it may lower. Line ids compare without regard
    to case, as the edit's do. Cuts on a rejection, two on one line and a 101st are the contract's refusals (400).
  - *The settling stamp and the decider's name.* `approvedAt` or `rejectedAt` is the decided entry's own
    `decidedAt`, the engine's instant. `deciderName` is the caller's display name, Arabic first and the English when
    the Arabic is empty (the engine's own order), on the decided entry only; a rung the decision passed names nobody.
  - *A record whose copy left its branch still opens.* Its trail is null, since no Unit of its branch can be read; a
    decision or a return on it is refused `copyMoved`.
  - *The record's decide and return ask reach first.* The engine's two flags ignore the top bar, while the routes
    load under `.approve`'s scope and then the override's, which the top bar narrows (ADR-028). So the record offers
    both acts `outOfReach` when neither key the reader holds still reads the request, before the pairs, as P2.2 did
    for the edit and the submission.
  - *An override holder who may not open the request gets no record back.* A decision or a return by a caller whom
    neither `.view`'s nor `.approve`'s scope lets read the request answers 204 with no body: `approval.override`
    decides through the API but reads nothing (design §13.4 note ³), so its act's answer must not be the read that
    gate refuses. That is an override holder with no read key, and the re-detail §8.3 step 1 caller whose `.approve`
    lies in another branch, whose read of the request is a 404. A caller who can read it gets the record, as every
    other write answers; the re-detail's §4.1 and §8.6 say so for P2.W1's dialogs.
  - *The audit rows' fields.* The decision's row carries the status's move only when the decision settled the chain,
    then the engine's changes as it returned them, `requestType`, `comment` (null when none) and `cuts` only with a
    cut. The return's row carries the status, `reason`, `round` as a number and `folded` only when a line had a cut.
  - *Who is told, and how.* After a decision that keeps the request waiting, the live rung's eligible approvers are
    read again from the engine after the commit, so they reflect the entries just written; a failed read tells nobody
    and the decision stands. Procurement's approved notice and the requester's are one list of users, the `.cancel`
    holders read through the platform's permission service, so a requester who holds the key is told once; until P2.5
    declares `.cancel` only the requester is told, which the suite pins. The stuck notice's readers are the
    `approval.override` holders of the audience who also hold `.view` or `.approve` there, read the same way, less
    pair A1 since the owner's answer below, and it carries the sweep's idempotency key,
    `<template>:<id>:<first unsettled rung>:<Cairo date>` (the re-detail's §11.2), from this slice on. The
    requester's three notices are `workflow`, the stuck notice `approval`.
  - *Answered by the owner on 2026-11-29 (§16.12):* is the stuck notice kept off the people the pairs bar from deciding
    the request, its requester (pair A1) and the round's deciders (pair B1)? Pair A1 is left out and pair B1 kept: A1
    bars its person from both chain acts, every decision and every return, so the notice asks nothing of them, while
    B1 binds a decision only, so an override holder who settled one empty rung is still told of the next, where they
    may return the request (and are refused 403, pair B1, only on a decision). Leaving B1 out too would tell nobody
    where the one override holder who reaches the rungs settled the previous empty one. It is one predicate,
    `!inPairA1(doc, id)`, in `sendStuck`, which the decision and P2.7's sweep share.
  - *The awaiting-decision list* takes `page` and `pageSize` only and lists the oldest submission first, the order
    its requests have waited in; any other parameter is refused (400).
  - *Each decision event names its own outcome.* `.approved` and `.rejected` carry the submission's facts and a
    `status` that is a literal of their own outcome.
  - *The suite's staging.* An empty `organization` rung cannot be staged, since the suite's super-admin holds every
    key company-wide, so the re-detail's §12.2 case of an empty company rung is staged on a `department` rung, which
    chooses the same organization audience; that row now says so. Branch-scope grants in the suite are written with
    `rbacService.assignRole`, because a grant written with `ensureAssignment` stores a null branch, which the
    notification service's branch audience cannot match. Each case files on a company department and copy of its own,
    with a chain of its own; the P2.3 cases' chain helpers moved to the file's top so both share them.
  - *Three files outside the re-detail's P2.4 rows (its §13), which now names P2.4 on each*:
    `administration.mappers.ts` (the record's trail), `shared/approvals.ts` (modified, as above) and the web's
    `errors.ts`, whose `FRIENDLY` table words the two new codes now, `ADMINISTRATION_REASON_REQUIRED` and
    `ADMINISTRATION_SEPARATION_OF_DUTIES`, as P2.2 and P2.3 worded theirs, because `errors.spec.ts` requires every
    `ADMINISTRATION_` code worded as it ships.
  - *Pins.* The engine, HR leave and notification lines P2.4 relies on hold as the re-detail cites them
    (`approval.service.ts:181, 231-265, 283-294, 310-317`; `approval-trail.ts:26-36, 55-56, 89-96, 113-145`;
    `approval-chain.ts:154-164`; `leave-request.service.ts:626-648, 719-729`; `notification.service.ts:226-231`;
    `rbac.service.ts:1438-1458`; `automation-module-design.md:257`). This slice moved `FRIENDLY`
    (`errors.ts:8-345` → `:8-352`), the event catalogue's `EVENT_MODULE_NAMES` (`catalog.ts:662-670` → `:664-672`),
    its `buildEventCatalog(` call (`:1508-1515` → `:1513-1520`) and the `approvalDecided` words (`:881` → `:883`),
    `catalog.spec.ts:152, :197` → `:153, :205`, and the seed's code counters (`administration.seed.ts:66-75` →
    `:120-129`); the re-detail's §1.2 D, §5, §6.3 and §12.3 carry the same re-pins. No page, key, navigation row,
    topic or census row changes: the page registry stays at 123 pages and 447 keys, and the event catalogue reaches
    226 events, every administration one reachable.
- **P2.5 built** (2026-11-29). The cancel and the withdrawal ship as the P2 re-detail's §3 row says
  ([administration-module-phase-2.md](administration-module-phase-2.md)): the key
  `administrationPurchaseRequest.cancel`, «إلغاء طلبات الشراء» / "Cancel purchase requests", in the
  procurement manager's bundle; `POST /:id/cancel` for rows 6 to 8 of its §7.4; the notice to the
  approvers a cancelled request was waiting on, and its template; the event `.cancelled` on rows 7
  and 8. With the key declared, P2.4's approved notice now reaches its holders at organization scope
  (PRQ-2 (a)). No sweep, summary or screen, and no OD-28.3 check (P3). Where the code had to choose
  what the re-detail leaves open:
  - *The key's holder before the requester.* The right to end a request is asked of the caller: a
    holder of `.cancel` whose key covers the Unit cancels, else the requester withdraws, else 403. A
    requester who also holds the key cancels as its holder, so the narrower right never refuses what
    the wider one allows (a requester holding it may cancel after the first decision, or once
    approved).
  - *The order of the checks.* The load under `.view`'s scope (404); the right (403), before the
    status, as the re-detail's §4.2 puts reach first; a status with no cancel row — rejected,
    cancelled, closed — 422 `ADMINISTRATION_INVALID_TRANSITION`; the requester on an approved
    request 403, after the status, since the row is what decides it; the version (409); then the
    rules: `approvalSteps` · `decided` before the reason, since a reason would not help, then the
    reason, then `cancelProblem`'s `ordered` (P4).
  - *Each row's write class, and what a lost race answers.* A draft's cancel is the draft's own
    versioned update (V, `updateById` under the draft condition); a cancel past draft (C) is a new
    repository write, `cancelWrite`, whose filter holds the version, the cancellable set and nothing
    ordered on any line (OD-28 A). Both answer a lost race alike, read again from the request as it
    stands: 404, then 422 `ADMINISTRATION_INVALID_TRANSITION` once the status defines no cancel,
    then 422 `ordered` once a line is ordered, else 409 `STALE_DOCUMENT`. So a submission that lands
    before a draft's cancel is 409, as the frozen design's V legend and the re-detail's §4.4 say: the
    request is still cancellable. `updateById`'s own answer to that miss, the draft edit's 422
    `status` · `pendingApproval`, is caught and not passed on, since it would tell the caller the
    request can no longer be ended (review of P2.5, which shipped the 422 first). The re-detail's
    race hooks name the decision and the return only, so no cancel hook point is added; the suite
    reaches both filters with a load since overtaken, as P2.6's link cases do.
  - *A reason sent where none is needed is kept.* On a draft that never took a number the reason is
    optional; one the caller sends anyway is stored and audited, never dropped. The web asks none
    there (the re-detail's §9.5).
  - *Who is told, and when.* Row 7's notice goes to the live rung's eligible approvers read after the
    commit, from the pin and the round the cancelled request keeps, through the decision's own
    `eligibleApproversOf`; a copy no longer in its branch, or a failed read, tells nobody and the
    cancel stands. The canceller is not taken off that list. The notice is `workflow`: what an
    approver hears of a request that ended is its course, not a decision to make.
  - *Answered by the owner on 2026-11-29 (§16.12):* is a person who cancels a request they were
    themselves awaiting to decide told of their own cancel? Yes, kept as built, under one rule for
    every purchase-request notice: each goes to the audience its act names, read after the commit;
    nobody is left out for being the actor, the repository's convention (no sender in it removes the
    actor); the pairs remove people only where the notice asks its audience to act on the chain (the
    awaiting-decision notice and the reminder, A1 and B1; the stuck notice, A1). The cancel's notice
    tells the approvers the request was awaiting, the awaiting-decision audience on the round the
    request keeps, so A1 and B1 are already out of it and nobody more is removed for the cancel. The
    re-detail's §11.1 states it.
  - *What the record offers agrees with the route.* The cancel and the withdrawal also ask whether
    `.view`'s scope, as the top bar narrows it (ADR-028), finds the request: the route's gate and
    its load. It is a read, `viewReads`, the route's own `findById` under `.view`'s selector, made
    beside the trail for each record answered while a cancel or a withdrawal could be offered; the
    branches a selector names (`loads`, which the other acts ask beside a key's cover) are not
    enough, since a department copy, `own` and a `section` grant filter finer, and the record also
    opens through `.approve`. A reader who opened it through `.approve` alone, or whose `.view` does
    not find it, is offered both `outOfReach`. This replaces P2.2's "the cancel keeps the cover
    alone", which a reader without `.view` would have found enabled and then refused 403, and the
    branch-only check P2.5 shipped first, which offered the cancel to a `.view` over another copy of
    the branch, or over its holder's own requests, and then answered 404 (review of P2.5).
  - *The cancel always answers the record.* It loads the request under `.view`, the record's own first
    read, so P2.4's 204 for a caller who may act but may not read never applies to it.
  - *The event's order status is spelled out* in `AdministrationPurchaseRequestCancelledPayloadV1`
    rather than imported: the procurement contracts import the module's, and a cycle would leave one
    side's constants unset while the other loads. The contracts' spec holds the two lists equal.
  - *Vocabularies in the contracts* (house style): `ADMINISTRATION_PURCHASE_REQUEST_CANCEL_PROBLEMS`,
    `decided` and `ordered`, which `cancelProblem` (P2.2) is now typed by too;
    `CancelAdministrationPurchaseRequestSchema` takes the version and an optional reason of 1 to
    1,000 characters, the return's bounds.
  - *Three files outside the re-detail's P2.5 rows (its §13), which now names P2.5 on each*:
    `purchase-request-guards.spec.ts` (the cancel's write and its order of checks),
    `administration-indexes.spec.ts` (the RK-03 scan reads `cancelWrite`) and the integration
    `administration-catalog.spec.ts` (the manager's seeded bundle). Spec 5's list of keys not yet
    declared is emptied and removed, as the re-detail's §7 asks.
  - *Pins.* The engine and notification lines P2.5 relies on hold as P2.4 read them. This slice moved
    the event catalogue's `EVENT_MODULE_NAMES` (`catalog.ts:664-672` → `:665-673`), its
    `buildEventCatalog(` call (`:1513-1520` → `:1515-1522`) and the `approvalDecided` words (`:883`
    → `:884`), `catalog.spec.ts`'s "invents nothing" case (`:205` → `:207`), and the seed's code
    counters (`administration.seed.ts:120-129` → `:134-143`); the re-detail's §1.2 D carries them,
    and its §5 and §6.3 are re-pinned to them. The page registry reaches 123 pages and 448 keys,
    and the event catalogue 227 events, every administration one reachable. No page, navigation
    row, topic or census row changes.
- **P2.7 built** (2026-11-29). The daily sweep and the register's summary ship as the P2 re-detail's §3 row
  says ([administration-module-phase-2.md](administration-module-phase-2.md)), under PRQ-2 (b) as the owner
  answered it on 2026-11-25 (§16.12): the manifest's first scheduled task, `administration.purchaseRequestApprovals`,
  declared as the re-detail's §11.2 writes it and run by `purchaseRequestSweeps.run()` in
  `purchase-request-sweeps.ts`, with the reminder's template; and `GET /purchase-requests/summary`. No screen;
  the cancel is P2.5's, built beside this slice on P2.4's head and merged before it. Where the code had to choose
  what the re-detail leaves open:
  - *The sweep reads as a decision does.* Each request's live-rung eligible approvers are P2.4's
    `eligibleApproversOf` with `pairA1Of`, its stop P2.4's `firstUnsettledRung`, its stuck notice P2.4's own,
    audience and key unchanged, sent through `sendStuck`, the send that P2.4's `notifyStuck` now wraps in its
    swallow; the reminder is a new `sendReminder` beside the awaiting-decision notice, to the same users and
    under the stuck notice's key shape, which the re-detail's §11.2 gives every notice of the sweep. The stuck
    notice has no earlier-day condition: the re-detail sends it daily while the request is stuck, and its key
    keeps it to once a day per rung.
  - *One instant per run.* The Cairo date is read once, as the run starts, so every notice of a run carries
    the same day whenever its last page is read.
  - *When a wait began* is the latest `decidedAt` of the current round's entries, else `submittedAt`; a
    reminder goes only when that instant's Cairo date is strictly earlier than the run's, so a request
    submitted, or moved on, today is not reminded until tomorrow. A request with neither stamp, which no act
    leaves, is never reminded.
  - *A request the sweep cannot read or notify* — its copy or its approvers unread, its stuck audience
    unread, or a send refused — is logged by id and passed over, and the run goes on; once the last page is
    done the run fails, so the scheduler records it and retries (the re-detail keeps `retry` at its default),
    and the keys skip what the failed run sent. So the sweep sends through `sendReminder` and `sendStuck`,
    which throw, never an act's best-effort notices, which swallow: a send the run swallowed would leave it
    `ok` and its retry would never come (review fix). A run ends with one `info` line counting the
    requests swept, reminded, reported stuck, not due yet, passed over for a moved copy, and failed, as
    attendance's and IT's sweeps end theirs, since the scheduler keeps only `ok` or `failed`. *Rejected:*
    failing at the first such request, which would leave every request after it in `_id` order unswept every
    day. *Kept as built, the owner's answer of 2026-11-29 (§16.12):* while a send keeps failing, the task is
    marked failed each morning, and the keys keep every retry from telling anyone twice.
  - *A request whose copy left its branch* is passed over with a log line, ids only, and nobody is told:
    there is no Unit to read its approvers at, and every act on it is refused `copyMoved` until an
    operator's fix (design §7.6).
  - *The page.* `PENDING_APPROVAL_PAGE` is 100 and a shorter page ends the run. The read goes through the
    base filter with no scope, so a soft-deleted row (none in P2) is left out.
  - *The pair question, answered by the owner on 2026-11-29* (the P2.4 entry above, §16.12): the sweep sends the
    stuck notice through `sendStuck`, which the decision shares, so its one filter, pair A1 left out and pair B1
    kept, holds for both.
  - *The summary.* Its query, `AdministrationPurchaseRequestSummaryQuerySchema`, is the register's with its
    page and order left out, strict, so a page or a sort is a 400. The register and the summary read one
    filter builder (`registerFilter`) under the register's `.view` selector, as the top bar narrows it, so
    the summary's `total` is the register's `totalItems`; one aggregate counts the set, its months grouped
    by the contracts' `CAIRO_TIME_ZONE`, which `shared/cairo-day.ts` now re-exports. Only the groups the set
    holds are listed: statuses in the statuses' order, copies most first (then by id), months oldest first.
    A copy is named by its own row, read by id with `departmentRepository.findByIdsSystem`, soft-deleted
    ones included; `name` is null for a copy no longer on file.
  - *Where the tests are.* The integration cases are in the phase's one file, as the re-detail's §12.2 and
    RK-01 ask, not a file of their own: the summary's beside the register's filters, the sweep's inside
    P2.4's block for its chain helpers. The sweep is run through the platform's run-now route, so the task
    the scheduler holds is the one exercised. The `_id` cursor under a decision mid-run is the unit spec's,
    over a fake page read; the re-detail names no hook point for the sweep, so none is added. The
    declaration is pinned twice: by source in the sweep's spec, and at run time in the module spec. The
    subject the sweep hands the engine — the request's Unit, its round and its pinned chain — is the unit
    spec's; pair B1 is pinned in the suite too, by a rung-0 decider who also holds the next rung; and the
    summary's cases rename a copy, so its name is the copy's own, and read it under a `section` grant, an
    `own` grant and a delegated `.view`, each the register's total (review fix).
  - *Two files outside the re-detail's P2.7 rows (its §13), which now names P2.7 on each*:
    `packages/contracts/src/modules/administration-procurement.ts` and its spec (the summary's query and
    DTO, which the re-detail's §5 places there), and `shared/cairo-day.ts`; the re-detail's §12.1 row for
    that spec names P2.7 too, and its §12.3 gains one P2.7 row for the pins this slice moves.
  - *Pins.* What the sweep relies on holds as the re-detail cites it (`module-registry.ts:66, 150`;
    `scheduler.service.ts:15-30, 23-29`; `notification.service.ts:226-231`; `approval.service.ts:310-317`;
    `custody.routes.ts:14-16`; `cairo-date.ts:141-152`), but for leave's reminder, now
    `hr.module.ts:2283-2285` (`:2276-2278`), moved by HR's own changes and re-pinned in the re-detail's §11.2.
    This slice moves the seed's code counters, `administration.seed.ts:120-129` → `:137-146` on its own; P2.5's
    template moves them too, and merged after P2.5 they read `:151-160` (`:134-143` after P2.5), which the
    re-detail's §1.2 D and §6.3 now carry. No page, key, navigation row, topic, census row or event changes: the
    page registry stays at P2.5's 123 pages and 448 keys, and the event catalogue at its 227 events.
  - *Merged with P2.5.* The summary counts P2.5's cancelled requests as the register lists them, under
    `cancelled` in the statuses' order, which the summary's status list already held; the sweep reads
    `APPROVAL_PENDING` alone, so a cancelled request is neither reminded nor reported stuck. A request
    cancelled after its page was read can still be reminded in that run, as one a decision moved on after the
    read can: the sweep reads nothing again before it sends. Both slices add one route each, so the router
    serves thirteen, and one template each, so the module seeds seven; the key, the event and the repository
    write of the two are P2.5's alone. The suite pins both: the summary's first case withdraws one of its
    drafts through P2.5's route and counts it under `cancelled`, the register's total unchanged, and the
    cursor case plants a cancelled request the read never returns.
- **P2.W1 built** (2026-11-29). The purchase requests' first web slice ships as the P2 re-detail's §3 row says
  ([administration-module-phase-2.md](administration-module-phase-2.md) §9), from the P2 UI checklist's P2.W1 parts:
  the register, the record with the platform's approval panel and the earlier rounds, the editor with `ItemPicker`
  on `ReferencePicker`, the submit, decide, return and cancel dialogs, the sixth navigation row «طلبات الشراء» on
  `administrationPurchaseRequest.view` with the `clipboard` glyph (146 → 147), the request's route in `ENTITY_ROUTES`,
  and the error words. No API, key, page or topic changes. Where the code had to choose what the re-detail and the
  checklist leave open:
  - *Every act from the record.* Each button is an act `availableActions` lists, in the contracts' order, enabled or
    disabled and titled with its reason's words. The decision and the return stand in the approval panel while a
    trail flag holds, else in the header, so each listed act is drawn once; a withdrawal is not drawn beside an
    enabled cancel, since the one route then cancels as the key's holder (P2.5 built).
  - *A 204 is said, never read.* A decision or a return answered with no body closes its dialog with the outcome and
    «ولم يعد بإمكانك فتح هذا الطلب.»; the subtree is re-read, and the record then shows the shared error panel.
  - *A stale press keeps the typing.* The editor rebases on the request as it now is (`carryEdits`) and says so in its
    own sentence, as the supplier form does, rather than `STALE_DOCUMENT`'s "refresh"; a dialog keeps what was typed,
    its next press against the version the re-read record now carries. An act refused because the request's status
    moved on re-reads the record too: 422 `ADMINISTRATION_APPROVAL_NOT_PENDING` (a race lost to the settling decision)
    and 422 `ADMINISTRATION_INVALID_TRANSITION` on the submit, decide, return and cancel hooks, through an optional
    list of codes `useAdministrationWrite` now takes, since their words say to reload and a reader outside the branch
    room (`.approve` without `.view`) gets no signal that would. A refusal, in the editor or a dialog, is scrolled
    into view when it lands, as the missing-fields banner is; a background re-read that fails keeps the editor's form.
    A stale save whose own re-read fails rebases nothing and says so, «وتعذّرت قراءته من جديد», with the shared error
    panel's retry (`common.retry`) beside it, under it on a phone as the panel stacks its own, which reads the request
    again and rebases then, and the page's reload named as the other way out; the stale sentence is said only once the
    re-read has answered (second review). A re-read of the subtree that lands meanwhile (the branch signal, when
    another request in the branch changes) cancels the fetch the editor's re-read had joined; the re-read then waits
    for that one rather than call the request unread (`rereadPurchaseRequest`, final review).
  - *A dialog whose act is gone closes (second review).* When a refused press's re-read shows the act no longer listed
    enabled — a race lost to a cancel or to the settling decision — the dialog closes and says, as a `toast.error`
    titled «لم يعد هذا الإجراء متاحًا», «تغيّر هذا الطلب بعد فتحه ولم يعد يسمح بهذا الإجراء — تعرض الصفحة الآن حالته.»
    as its description, which wraps where the toast cuts a title to one line (final review), over the record that now
    shows where the request stands: as a 204 closes its dialog with the outcome said, and as Operations' assign dialog
    closes on a stale row. *Rejected:* the dialog kept open with its confirm disabled, since the frame's one disabled
    confirm is the decision's `nothingLeft` (the checklist's frame rule) and a confirm that can only be refused again
    is no act. The sentence is the module's, not `FRIENDLY`'s «أعد تحميله», since the record behind is already
    re-read; a refusal after which the act is still listed keeps the dialog open as before. `actGoneAfterRefusal` in
    `lib/purchase-request-view.ts` decides it from the record's list alone. *Kept as built, the owner's answer of
    2026-11-29 (§16.12):* the toast «لم يعد هذا الإجراء متاحًا» with `refusals.moved` as its description.
  - *Where a refusal's detail is said.* `lib/refusals.ts` words each detail with its place: beside a line's item in the
    editor, beside a cut's box in the decide dialog (by the index the press sent), and in the alert for the rest — a
    line's with its line's number where the form shows no line. A status, a pair or a blank reason keeps the code's
    own sentence. `copyMoved` says "this request's department", since an approver meets it too; an exited requester
    gets a sentence of its own. `FRIENDLY`'s `ADMINISTRATION_EMPLOYEE_EXITED` now names whoever the record names, and
    `ADMINISTRATION_REFERENCE_INACTIVE` "a unit, category or item", as a request's line meets it. The item form words
    the unit lock (`ADMINISTRATION_ITEM_UNIT_LOCKED`, `unitId` · `purchaseRequestLine`) beside the unit. The
    vocabularies are typed against the contracts' own (`satisfies`), so a renamed code fails to compile. A disabled
    act's `outOfReach` says every cause the API gives it — the key's department or branch, or the top bar's branch.
  - *The checklist's two gaps, built as its defaults, answered by the owner on 2026-11-29 (§16.12):* G1, no non-stock
    mark on the record's lines, since the line carried no kind (the picker's rows and a line picked in the session
    carried it): each line now copies its item's kind and the record marks a non-stock line as the editor does, a kept
    line keeping its mark in the editor too; and G2, "by" on the stamps was the requester's name for the submission
    (only the requester submits) and the trail's decider for an approval or a rejection, while a return and a cancel
    showed their date and reason only: the record now names who returned and who cancelled it, «أعاده» and «ألغاه»,
    from the stamps' ids through the platform's directory ("P2's open questions answered" below).
  - *Small choices of the screens.* The editor's lines are cards in IT's line-entry shape, not a table, so the item
    search fits a phone. Enter in the item search sends nothing, since the box sits inside the editor's form. An edit's
    crumbs end in the record's number (or «مسودة»), unlinked, as the project's editor pages end theirs (7 of 7); its
    Cancel goes back to the record. The decide dialog's confirm reads «تسجيل القرار» until approve or reject is chosen,
    and cuts that leave nothing hold it only once every cut is within its line, as the server asks `nothingLeft`. The
    register's "Awaiting decision" action waits for its page in P2.W2, since no surface may link to a route not yet
    served. The dialog frame gains four optional props (`saveLabel`, `saveVariant`, `saveDisabled`, `dismissLabel`),
    the last so the cancel dialog's dismiss reads «إغلاق». The earlier rounds name a decider as the panel does,
    «بواسطة {{name}}», isolated (`dir="auto"`) from the date after it, so an English screen never pulls the day's
    digits across an Arabic name, and every entry shows its date. An archived rung with no caption reads the
    platform's `approvals.step`, «خطوة {{n}}» (the re-detail's «الخطوة n», the existing string first). The register's
    empty state is a sentence in the table, naming the header's «طلب شراء جديد» for a `.create` holder, as the module's
    registers pass it (P1a.W built), not a create action. The register's day boxes sit in labels that name them on
    screen from `sm`, as HR's registers write theirs, and the editor's caps its width (`sm:max-w-xs`): `cn` joins
    without merging, so a `w-auto` lost to the box's own `w-full`. A remembered department no choice carries is held
    in its select as «إدارة لم تعد مدرجة», never «كل الإدارات». Department names that could not be read at all are
    said as the module's catalog selects say theirs (`CatalogSelect`): the select red, its face «تعذّر التحميل», and a
    held department not asked for, since it cannot be turned into its copies — the table shows the shared error
    panel, whose retry reads the names again — rather than called unlisted above an empty table (second review).
    "Mine" is named by its column, «مقدم الطلب». Each line's
    boxes, and each cut box, carry an accessible name with their line or item; `SearchInput` gains an optional one,
    which `ReferencePicker` passes. The lines' table sits in its card `embedded`, as IT's in-card tables do, and a
    draft never submitted gives the request card the whole row, since the third column would hold nothing.
  - *A question for the plan's owner, answered on 2026-11-29 (§16.12), kept as built:* a request that ended without
    taking a number (a withdrawn or cancelled fresh draft) is titled «بلا رقم» / "No number" on its record and in the
    register, since «مسودة» would stand beside «ملغى»; the re-detail's §9.5 names it.
  - *Files beyond the re-detail's §13 web list:* `components/PurchaseRequestStatusBadge.tsx`,
    `lib/purchase-request-view.ts` and its spec, `purchase-request-fixtures.ts`, `components/item-picker.spec.tsx`,
    `components/AdministrationDialogFrame.tsx` and `components/ReferencePicker.tsx`, whose pick also hands the row;
    `api/catalog-api.ts` (the item picker's page size, `ITEM_PICKER_ROWS`), `api/administration-keys.spec.ts` (the
    request keys, the picker's search key and the acts' re-reads), `components/purchase-request-decide-dialog.spec.tsx`
    (the decision's held confirm), `shared/ui/SearchInput.tsx` (an optional accessible name), and the API's
    integration `administration-warehouses.spec.ts:837` (the super-admin's module rows five → six, criterion 11). Each
    has its row in the re-detail's §13, and the last two specs in its §12.3.
  - *The focus, in the module's frame; Tab's trap left to the platform (second review).* The shared `Dialog` does not
    move focus into a dialog that opens, nor keep Tab inside it (its own note calls its focus management basic). The
    module's frame now does the first half for every dialog it draws, as Operations' trap does for its modals, ATM's
    settlement dialogs handing it back on close only, the platform `Dialog` unchanged: on open the focus goes to the
    body's first control the reader can see, or, where the body holds none (a submission, a draft's withdrawal), to
    the dialog's heading, never to the footer, whose confirm may be the danger «إلغاء الطلب»; on close it goes back to
    whatever held it when the dialog opened, if that is still on the page. The suite has no DOM, so the effect is
    pinned in source and its choice, `openingFocus`, run on stand-ins. Keeping Tab inside, for every dialog in the
    product, stays the platform's
    ([cross-module findings](../10-reviews/2026-11-administration-design-cross-module-findings.md), row 13), not a
    third trap in one module.
  - *Specs that read source more widely.* The module's i18n scan also reads a file's `${P}.…` keys; the routes spec and
    `seed-navigation-administration.spec.ts` read a guard whose props wrap, and an `anyOf`, so the record's route joins
    `ROWLESS` beside `/new` and `/:id/edit`; the routes spec's untiled list holds the register until P2.W2's tile.
  - *Pins that moved,* none changing a rule, read on `94b68357`: the panel's actions `ApprovalChainPanel.tsx:133` (the
    re-detail's §8.6 `:130-132`), its "waiting here" `:63, 90` (`:61, 84-88`) and its override line `:109` (`:106-110`);
    `FRIENDLY` `errors.ts:8-353` (`:8-352`) and `errorMessage` `:398`; `ENTITY_ROUTES` gains its row at
    `notification-target.ts:48`; the navigation pins `seed-navigation.spec.ts:86` and `auth-seed-login.spec.ts:42`,
    whose groups stay 10 since Compliance and Risks joined (the re-detail's §12.3 says 9).
- **P2.W2 built** (2026-11-29). The purchase requests' last web slice, and P2's last code pull request, ships as the P2
  re-detail's §3 row says ([administration-module-phase-2.md](administration-module-phase-2.md) §9), from the P2 UI
  checklist's P2.W2 parts: `AwaitingDecisionPage` on `GET /awaiting-decision` at
  `/administration/purchase-requests/awaiting-decision` under `.approve`, with the register's «بانتظار القرار» action
  that P2.W1 left for it; the attachments card on the record over P2.6's three routes; the home's tile and its two
  counts; the register's grouped counts from P2.7's `GET /summary`; and the item form's kind. No API, key, page,
  navigation row or topic changes: the page registry stays at 123 pages and 448 keys, the seeded rows at 147. Where
  the code had to choose what the re-detail and the checklist leave open:
  - *The awaiting list is a work list of its register's shape.* The board frame and the register's cells; its page and
    page size in the address bar and nothing remembered, so the persistence census classes it not filter-capable, "a
    `page`-only list"; its register crumb a link only for a `.view` holder, as the record's is. `ROWLESS` names the
    register as the page that links to it, and the routes spec's untiled list trades the register, which now has its
    tile, for this route (the checklist's Difference 1).
  - *Who reaches the home.* The no-access panel shows only when the reader has neither a tile nor a count, so an
    approver who holds `.approve` alone finds «طلبات بانتظار قرار ضمن نطاقك» there, the way the re-detail's §2 setup
    sends them; the tiles' grid is not drawn when there is no tile. The two counts read the re-detail's params and links
    (§9.2), each only under its key. Wherever a request count is drawn, however few counts stand beside it, the counts
    sit two a row and three from `xl` (`sm:grid-cols-2 xl:grid-cols-3`); the registers' counts alone, three at most, sit
    three a row from `lg` (`sm:grid-cols-2 lg:grid-cols-3`), since four a row left a column always empty and cut the
    English «Active warehouses» at 1024 px for the master-data reader (the final review round, measured live). The grid
    follows whether a request count is drawn, not how many counts are: the shared `StatCard` draws a name on one line,
    with no title, and a request count's name is the longest, so four a row cut both request counts' English names and
    the Arabic «طلبات بانتظار قرار ضمن نطاقك» at 1280 px for every reader who sees one (the auditor, procurement, the
    requester, the approve-only reader), and three a row still cut both English names at 1024 px. Measured live in both
    languages: two a row fit every name at 1024 px, three a row at 1280, 1440 and 1920 px. IT's home also widens its
    figures by breakpoint (`ItHomePage.tsx:361`, `sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5`), but its names are
    shorter; the UI checklist's "the grid" line, four a row, holds for no reader. *Kept as built, the owner's answer of
    2026-11-29 (§16.12):* «طلبات بانتظار قرار ضمن نطاقك», since a shorter name such as «بانتظار قرارك» would be false
    (the list holds every pending request within the reader's `.approve` reach). P6.W1a (2027-01-02) put the document's
    name in it, «طلبات شراء بانتظار قرار ضمن نطاقك», for the material requests have such a count too. The English name
    at 640 to about 760 px and on a 360 px phone is not measured; the owner's staging run looks at both, and a cut name
    there is a title for the shared `StatCard`, a platform item, not a rename.
  - *The register's band and figures.* The shared `StatStrip` stands in the board frame between the header and the
    filters, where System Administration's active users put theirs: the total, a plain readout, then one cell per status
    the set holds, each a view that narrows the register to that status and lets it go when pressed again, and pressed
    while it is the only status chosen. A figure being read holds its place, one that could not be read is a dash, never
    0. Six cells, the total and the five statuses P2 reaches, sit in one row from `lg` and three a row on a tablet: the
    shared `StatStrip` gains a sixth width for it, `sm:grid-cols-3 lg:grid-cols-6`, an option no other caller takes (the
    final review round). Two rows of three, 119 px, made the whole board frame scroll at 1280 by 720 and 1024 by 768
    with the figures closed, the title and the filters scrolling with the rows (measured live, as the six cells forced
    onto one row were); in one row the band is 59 px with no label cut, and the frame holds still at 1024 by 768 in both
    languages and at 1280 by 720 in Arabic. In English at 1280 by 720 it still scrolled 30 px, and those were the
    band's, not P2.W1's: the band stands over a filter bar that takes two lines there («Created to» wraps), and P2.W1's
    register alone holds still at that size (measured live, the recheck of the final review round). So the register's
    table takes the shared `BOARD_TABLE_FILL_LOW`, the 8rem floor, where the module's other registers keep
    `BOARD_TABLE_FILL`'s 14rem: on a laptop's short screen under a tall bar the rows shrink before the frame moves, the
    shared piece's own answer to that case (`board-scroll.ts:46-53`), as IT's boards and System Administration's audit
    log take it. The owner's rule, that only the table scrolls, outranks the module's floor. Measured live with the
    figures closed for the company reader, the requester, procurement, the auditor and the officer, in both languages,
    at 1280 by 720, 1024 by 768, 1366 by 768 and 1440 by 900: the frame never scrolls and the pager is always in view;
    in English at 1280 by 720 the rows keep 194 px. Hiding the two date labels below `xl` would not have helped there,
    since `xl` begins at 1280 px. One or two cells (a status pressed, a failed read) still leave the rest of a
    three-cell row empty, since the shared `StatStrip` has no narrower row, which is listed for the platform rather than
    changed in one module. The figures behind «الأرقام» open from the header, closed on the way in and never remembered;
    once open they always answer, with a loading line while they are read and, when the read failed, a line about as
    tall, «تعذّر التحميل» (`common.error.title`, `role="alert"`) and why, in the error panel's own words
    (`panelMessage`, now exported from `ErrorState.tsx`, so an Arabic reader never meets an English sentence), beside a
    small secondary «إعادة المحاولة» that reads them again, never an open toggle over nothing. Not the shared
    `ErrorState`, which the table keeps (the re-detail's §9.5): page-sized, about three times the figures' own height,
    it pushed the filters and every row below the fold at 1280 by 720, and the band's height is what the board frame
    gives back to the rows (the checklist); the module and the shared pieces hold no compact in-card failure, so the
    line is written in the card, after IT's mobile lines summary (`MobileLinesPage.tsx:662-676`) and its asset picker
    (`AssetPicker.tsx:212-224`); the copies of a company department are one line, named as the filter names it, a copy
    no option carries keeps the summary's name (or «إدارة لم تعد مدرجة» when it has none), most first; the departments'
    list waits for the department names it folds by, with a loading line while they are read and the failure line, its
    why and the names' own retry when they could not be, so it never lists two copies of one department as two lines;
    the months stay in the summary's order, oldest first, each said in the reader's words; each list scrolls on its own
    from `lg`, so the rows keep their floor. The band waits while the rows wait for a remembered department, so the two
    never disagree, and is not asked while the rows are not: when a held department's names could not be read (P2.W1's
    second review round), the band is a dash and the opened figures say so on that line with the table's retry, the
    table's own panel below giving the why, never the count of nobody. It is a component of its own,
    `components/PurchaseRequestSummary.tsx`, so the register's edit stays small beside the second P2.W1 review round on
    the same page.
  - *The request's files, after the supplier's documents* (the checklist's question c, its default): the card imports
    the scan rules of `lib/supplier-view.ts` and offers attach and remove exactly when the record lists `edit` or
    `submit` enabled (P2.6 built), never on the status and the requester alone. The record re-reads itself with the
    supplier papers' backoff while a file is pending (`usePurchaseRequest`). A file write refused because the draft was
    sent meanwhile (422 `ADMINISTRATION_INVALID_TRANSITION`) re-reads the record, as the acts do. The add and remove
    dialogs stay mounted whatever the record now says, as the record's act dialogs are, and only the buttons that open
    them are gated: unlike the supplier card, whose `can('…Supplier.edit')` never moves mid-visit, a re-read alone (the
    branch signal of a submission elsewhere) does not take an open dialog away, nor reopen it when the request comes
    back as a draft. A refused press is worded as the record's acts word it, a moved version with `refusals.stale` (the
    record has already re-read, so the next press succeeds) and a request that moved on with `refusals.moved`, never the
    shared sentence that sends the requester to reload the page; and once the re-read record no longer offers the write,
    no `edit` or `submit` enabled, or, for an add, a list now full (the twentieth file attached in another tab: every
    further Save would be refused as full, the recheck), or, for a removal, the file no longer listed, the dialog closes
    with the acts' moved toast (`fileWriteGoneAfterRefusal`, after `actGoneAfterRefusal`, the re-detail's §9.5), so
    nothing is sent again (the final review round). Once the files can no longer change for the reader, the card drops
    the formats and the bound and says «لم تُرفق بهذا الطلب أي ملفات.» rather than «لا توجد مرفقات بعد.», which told
    approvers and auditors to wait for files that cannot come. A file's label takes its own direction on a
    `<span dir="auto" className="min-w-0 truncate">` that is the flex child of its line, the project's way
    (`CvUploadRow.tsx:93`, `MultiSelect.tsx:1063`, `CrewSwapDialog.tsx:326`): the line keeps the page's side above the
    file's name, and a long label in the other script is cut at its own end, keeping its beginning. A span inside a cut
    line lost the label's beginning (measured live at 390 px with 84-character labels: the line clips in the page's
    direction, the span lays out in its own), and `dir="auto"` on the line itself sends it to the label's side (the
    checklist's RTL rule; `SupplierDocuments.tsx:411-416` puts it on the block, which is pre-existing and left as it
    is, until 2026-12-23: the entry after P3.W1's). The file's name, on the line below, is its own `dir="ltr"` flex
    child that cuts itself, with the size and the date after it, `shrink-0`, so a long name keeps its beginning and the
    size and date always show (`SupplierDocuments.tsx:417-423` keeps the older cut line, pre-existing). The viewer is
    titled by its act, «فتح المرفق», as the removal is, with the label as the description, which wraps, and the file's
    name above the file.
    In both, the description takes the label between First Strong Isolate and Pop Directional Isolate (`isolatedLabel`,
    the recheck), after Fleet's `VehicleContractLinesEditor.tsx:498`: the shared `Dialog`'s description is a string on a
    line with no direction of its own, so «Quote (v2).» read «.Quote (v2)» on an Arabic page, and an Arabic label ending
    in a full stop was misordered on an English one; now each keeps its own order on the page's side (measured live in
    both languages). The title stays the act: the shared `Dialog`'s heading is one cut line with no direction of its
    own, and a long label in the other script lost its beginning there. The removal and the viewer, on the shared
    `Dialog`, move focus to their harmless button as they open (`autoFocus` on Cancel and Close, as
    `shared/national-id/CardCamera.tsx:214` does) and, as the shared `Dialog` does not, hand it back as they close,
    through the frame's own mechanism, now exported as `useOpenerFocus`: back to the button that opened them, or, once a
    confirmed removal has taken its row away, to «إرفاق ملف». A removal closes before the record is re-read, so on a
    full list «إرفاق ملف» is not drawn yet: the focus then waits on the card's title, made focusable for it as a
    dialog's heading is (`removalFocus`), and goes on to «إرفاق ملف» once the re-read draws it, unless the reader has
    moved it meanwhile, never on the page's body (the recheck; measured live with the re-read held back). The opener is
    read in the render that opens the dialog, since a footer's `autoFocus` takes the focus before any effect runs. The
    add dialog, on `AdministrationDialogFrame`, takes the frame's focus (P2.W1's second review round): as it opens, its
    body's first control the reader can see, the «المرفق» box (the picker's own file input is hidden); as it closes,
    «إرفاق ملف» again, while that button is still on the card, which the twentieth file takes away. The card stands
    under the request card, the chain's column spanning both rows, and takes the whole row with the request on a draft
    never submitted. Its removal dialog copies the supplier's red alert box (question b's default).
  - *The item's kind* is a box before «نشط», on the create and the edit; a create sends `stockTracked` either way, an
    edit only when it moved, and a stale save carries it through `carryEdits`. No kind column or record fact is added.
  - *Files beyond the re-detail's §13 web rows for P2.W2*, each now named there:
    `components/PurchaseRequestSummary.tsx`; `components/AdministrationDialogFrame.tsx` (`useOpenerFocus` and
    `closingFocus` exported, which the files card's viewer and removal call); `shared/ui/StatStrip.tsx` (the sixth
    width) and `shared/ui/states/ErrorState.tsx` (`panelMessage` exported), both additive; `PurchaseRequestsPage.tsx`
    (the action, the band and the lower table floor) and `PurchaseRequestDetailPage.tsx` (the card's place);
    `lib/purchase-request-view.ts` and its spec (the figures' folding, a month's words, the band's columns);
    `api/administration-keys.ts` and its spec (`awaitingDecisionKey`, `purchaseRequestSummaryKey`, both under the
    request topic's prefix); `purchase-request-fixtures.ts` (a file); `pages/items-screen.spec.tsx` (the kind's box).
  - *The UI check.* No separate checker agent could be started from the workflow step that built these parts, as for
    P2.W1. After the second review round, five fresh verifiers checked the slice's head, one of them against the
    checklist and one live in both languages: the checklist's verifier passed the awaiting-decision page, the files
    card, the home and the item's kind, and found two lines of the register's figures unmet (a failure without its why,
    departments unfolded until their names load), fixed in the final review round with the live verifier's findings,
    which are recorded in place above. A recheck of the final review round's head, live and against the code, found
    four defects, each fixed in the recheck and recorded in place above: the band's 30 px in English at 1280 by 720,
    the removal's focus on a full list, the dialogs' label direction and an add to a list filled meanwhile; and the
    files these entries name, now in the re-detail's §13. The checklist's questions a to d and proposals P-1 and P-2,
    each built as its default, stay as built, and gaps G1 and G2 are built, the owner's answers of 2026-11-29
    (§16.12; "P2's open questions answered" below).
  - *Pins that moved,* none changing a rule, read at this slice's head (both its review rounds and the merge of P2.W1's
    final head included): the routes spec's tile case is `administration-routes.spec.ts:251-258` and its untiled case
    `:260-275` (the re-detail's §9.2 cites `:207-213` and its §12.3 `:207-223`); on the home, `ADMINISTRATION_SHORTCUTS`
    is `AdministrationHomePage.tsx:57-93`, `COUNT_PARAMS` `:96`, the `COUNT_LINKS` comment `:111` and its object
    `:116-122`, and `Counts` `:140-220` (§9.2 cites `:40-69`, `:72`, `:74-83` and `:101-142`); the persistence census's
    "`page`-only lists" kind is `remembered-filters-coverage.spec.ts:289` (§9.4 cites `:287`, the checklist `:288`);
    `itemListKey` is `api/administration-keys.ts:37-38` (§9.4 cites `:31-32`), and Phase 1's records in the census's
    NOT_FILTER_CAPABLE list are `remembered-filters-coverage.spec.ts:297` and `:300` (§9.4 cites `:290-292`).
    `invalidation-registry.ts:657, 675` and `SupplierDetailPage.tsx:237` hold.
  - *P2's exit criteria* (the re-detail's §16), as the code now stands: 1 to 7 and 10 to 12 are met by the integration
    suite and the specs of P2.1 to P2.7 and P2.W1 (7's year-boundary cases are P2.1's `shared/document-number.spec.ts`).
    6's web half is met by P2.W1's register and record and by this slice's counts and awaiting list, all under the
    request topic's prefix (`administration-realtime.spec.ts`, `api/administration-keys.spec.ts`). 13 is met in the code
    (every code worded in en and ar, the formal-Arabic and i18n specs green, the panel's and chain screen's specs), and
    its words are read by the owner in 15's run. 9 is met locally (the page registry's 123 pages and 448 keys, the
    manifest spec), and every merged P2 pull request ended green within the 45-minute job. None stated its minutes as §3
    asks, so they are recorded here from the `ci` check run on each merged head: P2.0 (#804) 39m06s, P2.1 (#805) 40m25s,
    P2.2 (#807) 42m34s, P2.W0 (#809) 43m07s, P2.6 (#810) 33m09s, P2.3 (#811) 42m34s, P2.4 (#814) 43m52s, P2.5 (#817)
    39m03s, P2.7 (#819) 43m49s, P2.W1 (#821, merged on main as `11c1e157`) 42m59s. Three are within about two minutes of
    the ceiling (RK-01, PX-3). P2.W2's pull request states its own. 14 is met but for its last item: P2's closing entry
    here, written by the closing docs pull request after P2.W2 merges. Two need someone other than the code: 8, the
    contention run on staging (`scripts/measure-purchase-request-contention.mjs`, with ten focal points' tokens), by an
    operator, its figures recorded here and a miss put to the owner with OD-58 B; and 15, the owner's acceptance on
    staging, after §2's setup (`.approve` granted at each rung's scope, the chains written at `/system/approvals`).
    Phase 1's criterion 9 is still owed too.
- **PX-3 built** (2026-11-29), ahead of P3 rather than just before P5 (§18.2). Phase 2's runs of the one CI job
  reached 43m52s of its 45 (P2.4, #814; P2.7, #819, 43m49s; the table above), the API's tests alone about thirty
  minutes of a run (#821's log: 29m40s), so the next phase's first integration file could time out every pull request
  in the repository (RK-01). Asked at P2's close whether to raise the limit or split the job, the owner answered
  «شوف الأصح واعمله» (2026-11-29). D-18 had already chosen the split and turned down a higher limit, so PX-3 ships as
  §18.3's row says. `.github/workflows/ci.yml` now runs five jobs in parallel, every step of the one job kept, each job
  with a limit of its own well above its green time, so a hung runner still fails the run:
  - *static gates and build* (25 min): the secret scan before the install, then the contracts' build, lint,
    typecheck, the permission matrix, the flags' expiry, the page registry, the automation templates, the formal
    Arabic check, the build and the dependency audit;
  - *test — contracts and web* (25 min);
  - *test — api unit* (30 min), `test:unit`, the specs under `apps/api/src`;
  - *test — api integration*, four shards of `test:integration` (30 min each), `fail-fast` off so one run names every
    failing file. Vitest's `--shard` splits the files between them: at this entry's base, 49, 49, 49 and 47 of the 194
    files under `apps/api/tests`, each in exactly one shard (read through Vitest's own sequencer). With `src/`, that is
    every file `apps/api/vitest.config.ts` includes, as `npm run test -w apps/api` ran them;
  - *ci* (5 min), which needs the four and passes only when every one of them passed (`if: always()`, so a failed or
    cancelled job fails it rather than leaving it skipped). It keeps the name of the one check the repository has
    always had, so a branch rule that requires `ci` still covers every step.

  The jobs that start an in-memory MongoDB keep its binary between runs (`~/.cache/mongodb-binaries`, keyed on the
  lockfile), so five installs do not mean five downloads: mongodb-memory-server's postinstall downloads it into
  `node_modules/.cache`, which `npm ci` empties, so `MONGOMS_DOWNLOAD_DIR` points it at the cached folder before the
  install runs (the first run's cache step found nothing to keep at that folder, which is how this was found). No
  test, script, package or application file changes. The pull request's first run (46311075746) took 8m43s, against
  29m05s to 43m52s for the one job over Phase 2: static gates and build 8m38s, contracts and web 5m00s, api unit
  6m28s, the four shards 7m30s, 7m07s, 5m59s and 7m41s (49, 49, 49 and 47 files; shard 1 ran 1040 tests), `ci` 3s.
  §18.3's own check, the longest job of a green run on `main` under 30 minutes, is met: the first run on `main` after
  the split, 46312994834 on `02f6e8fc`, was green in 8m51s, its longest job the API integration's second shard at
  8m42s; the last run of the one job on `main`, 46307848126 on `9f09419f` (P2.W2's merge), was cancelled at its
  45-minute limit.
- **P2's open questions answered** (2026-11-29). At P2's close the owner was asked the questions its slices left open,
  each with a recommendation, and answered «شوف الأصح واعمله» (§16.12). Each question was read again against the code,
  and each answer is that reading's recommendation, built in one change on `02f6e8fc`, then its review's fixes. The
  re-detail ([administration-module-phase-2.md](administration-module-phase-2.md)) says the same in its §1.2 item 24,
  §4.2, §4.3, §4.4, §6.1, §8.6, §9.5, §11.1, §12.2 and P2-R17, and its §12.3 and §13 rows marked "answers" name the
  files and pins; design §2.1's `ItemSnap` gains the kind, design-flows §7.5's purchase-request row the closed unit, and
  design-integration §11.3's scope rule the purchase request's write. No page, key, navigation row, topic, template,
  event, census row or migration changes; the web gains two strings.
  - *N1, the stuck notice.* Pair A1, the requester, is left out and pair B1 kept (the P2.4 and P2.7 entries above):
    `sendStuck` now tells `overrides.filter((id) => readers.has(id) && !inPairA1(doc, id))`, the module's own pair
    check, so a decision's notice and the sweep's agree. Pins: the seed spec's source pin of that filter, which also
    holds that no `inPairB1` joins it; a sweep case where the requester holds the override and `.view` and is not told
    while the round's override decider is; spec 15's requester now holds the override and `.view` organization-wide,
    so its `not.toContain` tests the filter; and the two-empty-rungs case pins the override holder who settled the
    first empty rung told of the second stop.
  - *N2, the cancel's notice.* Kept as built, under the one rule the P2.5 entry states and the re-detail's §11.1 now
    holds; no code changes.
  - *C1, a closed copy or branch.* The create reads the copy's branch too (`branchRepository.findById`) and hands
    `requesterRefusal` an `open` fact: a copy whose status is not `active`, or whose branch is not, is `requester` ·
    `unplaced`, ranked where §4.4 puts it, before `exited` and `placementMismatch`. Edit, submission, decision, return
    and cancel read no unit's status, so a request filed before the closure carries on. The API's message and the
    web's sentence for `unplaced` name both causes and point to HR; the contracts' comments say so. Pins: the rules
    spec's four facts gain `open: true` and a closed-unit case; an integration case on a copy of its own and, for a
    closed branch, a branch of its own (code `88`) refuses the create and carries an earlier draft through an edit, a
    submission and an approval. HR's placement writes check only that a copy exists and lies in its branch, although
    the create's and the transfer's comments say "active"; that is listed for HR's owners in the cross-module
    findings, not changed here.
  - *L1, one item on two lines.* Kept; the P2.2 entry above records it as the decision, and an integration case pins
    that two lines of one item with different notes answer 201 with two line ids.
  - *L2, a request after an HR move.* Kept on its filing copy; the re-detail's §4.2 and P2-R17 now also say that a
    moved department-scope requester loses sight of their submitted and approved requests, and that a decision's
    notice then opens a 404 for them, an input to OD-44 at P6. Docs only.
  - *F1, an archived supplier paper.* `AdministrationSupplierPapers.read` answers 404 `NOT_FOUND` once the file is
    not `active`, after `readEntityOwnedBuffer`, the check the request's files make (the P2.6 entry above). Pins: the
    supplier files spec's first `read()` cases (the Files mock gains `readEntityOwnedBuffer`), and the integration
    case of an archived paper now reads its bytes 200, then 404 once archived, then 200 once restored.
  - *F2, write keys of different reach.* `writeTarget` passes over a key whose scope finds the request but does not
    cover its Unit, and answers `outOfReach` only when some key found it and none covers it (the P2.6 entry above);
    each key keeps its own scope selector and the link write the winner's scope, so nothing widens, and the two
    lookups of design §11.3 hold. Pins: the two unit pins flip (an `own` `.create` beside a `department` `.edit` now
    writes, both scopes asked) and a case pins 403, not 404, when the `.edit` misses what the `own` `.create` found.
    The attachments card's comment and the detail DTO's say the rule; the card's logic is unchanged.
  - *G1 (D1), the non-stock mark.* `itemSnapsOf` copies `stockTracked` (`?? true`, the item's own reading) into
    every line's snapshot, so a draft save and a submission copy it as they copy the name; the line schema declares
    it with no default, so a line saved before reads `null`, never a stock line; the line DTO carries `boolean | null`.
    The record's item cell draws the editor's `Badge`, `administration.items.picker.nonStock`, on a `false` line, as
    the module's and IT's table cells write a name and its mark (`flex flex-wrap items-center gap-1.5`, 2 of 3), and
    the editor's `lineFormOf` keeps the line's copy, so a reopened draft keeps its marks. The model's comment says that
    P5's posting reads the item's live kind, never the line's copy. Pins: the form spec's kept-line pin (`null` → the
    line's own); a detail-screen case (a `false` line marked, `true` and `null` not); an integration case (a save
    copies the kind again, a submission freezes it, a line saved before reads `null`); and the kept line whose item no
    longer resolves keeps `null`, which a schema default would have stamped `true`.
  - *G2 (D2), who returned and who cancelled.* The record reads `returnedByUserId` and `cancelledByUserId` through the
    platform's `useDirectoryProfile`, as an id-only stream names its actor, and shows «أعاده» / "Returned by" and
    «ألغاه» / "Cancelled by" between each date and its reason, the order of the record's other outcomes, the Arabic name
    first, then the English, else a dash; each reason spans both columns of the facts' grid, as the rejection's does, so
    each outcome's date and who share a row and a request returned and later cancelled never mixes the two on one. Web
    only: no API, contract or model change. Pins: a detail-screen case for a return named in Arabic, a cancel named only
    in English, an account gone, and a request returned and later cancelled whose two reasons span both columns while
    the dates and names do not.
  - *D3, for P5's re-detail.* Recorded in the P2.1 entry above; no code now.
  - *D4, kept as built.* The sweep's failed task (the P2.7 entry), «بلا رقم» and the lost-race toast (P2.W1), the
    home count's name and the unmeasured English widths (P2.W2), and the UI checklist's questions a to d and
    proposals P-1 and P-2 (P2.W2).
  - *The screens* followed the UI process for a small change to one page, one region's checklist from the record's own
    `Fact` rows and the editor's `Badge`, no new component. The review below checked it, its UI lens against the page,
    and found the return's and the cancel's reasons half-width, which the review's fixes set as the rejection's (the G2
    bullet above). A separate `ui-consistency:verifying` checker then read the region at `97ae9a0c` against its
    checklist and the project's other pages and found no difference. It recounted the name-and-mark cells as 2 of 3
    (system-admin's users list adds `min-w-0` and `gap-2`), and noted that a submitted request's «أرسله» / "Submitted
    by" fact sits alone on its row from `sm`, as P2.W1 built it; this change leaves that as it was.
  - *Teeth.* Each new or changed case that pins a change was run with that change reverted on its own and seen to fail,
    then the change restored. The pins of behaviour kept as built have no change to revert: pair B1 told of the stuck
    notice (the sweep case and the two-empty-rungs case) was seen to fail against a `!inPairB1` filter, and two lines of
    one item (L1) pins today's acceptance. The review's width pin failed with the reasons' `wide` removed.
  - *The review.* Five fresh verifiers checked `95b09d18`; each finding was read against the code and fixed in one
    follow-up change. The notice rule now says how the cancel's audience fits it (the approvers the request was
    awaiting, so pairs A1 and B1 are already out of it), in the re-detail's §11.1, §16.12's N2 row and the P2.5 entry;
    design-integration §11.3 states the purchase request's write rule; the return's and the cancel's reasons span both
    columns (the G2 bullet above); the re-detail's pins are corrected (below); its §12.2 row says which case runs on
    which copy and branch, and its §12.3 row pins the form spec's `:73-84`; the model's comment and re-detail §6.1 say
    the line's kind serves the mark on the record and in the editor; the item edit's comment records D3's answer; this
    entry's Teeth bullet says what each pin was run against; and three code comments and two paragraphs are re-wrapped.
    Nothing else that a user sees or the API answers changes.
  - *Pins that moved.* This change's eleven rows in §16.12 move this file's later lines by eleven, so the re-detail's
    pins into it are re-pinned, each to the line it quotes. Most of them named a line or more before the one they meant
    already on `02f6e8fc`, as `:1948` did (a blank line), and the review corrected them; the whole mapping is `:1948` →
    `:1960`, `:2003-2006` → `:2015-2018`, `:2006-2010` → `:2018-2022`, `:2164` → `:2176`, `:2169` → `:2181`,
    `:2189-2190` → `:2202`, `:2230` → `:2242`, `:2286-2288` → `:2297-2299`, `:3130-3131` → `:3144-3145`, `:3397-3402` →
    `:3411-3416` and `:3400` → `:3414`. The sentence design-integration §11.3 gains moves that file's later lines by
    three, so the re-detail's `:2502` → `:2505` and `:2213-2214` → `:2216-2217`. The earlier entries' records of the
    pins they read are left as they read them. Design §2.1's `ItemSnap` stays one line, so no pin into the design moves.
    The page registry stays at 123 pages and 448 keys.
  - *Rollback* (RK-30): revert the change. Nothing is migrated and nothing needs cleaning: lines saved meanwhile
    carry a `stockTracked` the earlier code ignores, and after the revert a closed copy or branch takes new requests
    again.
- **P3 re-detailed** (2026-12-22). Phase 3, requests for quotation, quotations and the award, is re-detailed in
  [administration-module-phase-3.md](administration-module-phase-3.md), as §18 and §21 ask, under the owner's adoption
  of every recommended default and their start of the phase on 2026-12-22 (both §16.12). Its drift check read `main` at
  `4f5b16a1`. It plans twelve code pull requests, P3.0 to P3.8 and P3.W1 to P3.W3. Its first five questions, P3Q-1 to
  P3Q-5, were answered by the owner on 2026-12-22, each with its recommendation (§16.12, the re-detail's §2); P3Q-3
  replaces OD-59's default (i), so the signatories' names are kept on the procurement-policy page, under its key. Its
  design review raised two more, answered later the same day, each with its recommendation too (§16.12): P3Q-6,
  suppliers' offers are not confidential inside the company (OD-73's option C left out), and P3Q-7, the minimum counts
  quotations on the whole RFQ, not on each awarded line. The details the
  adopted defaults leave open are settled in its §1.2, each with the rejected reading, its reason and the cost of
  changing it later. Three of them depart from the adopted words: ECMS tests the lowest unexpired price and does not
  judge compliance (OD-24 A); it records no channel for a sent request (OD-31 A); and the overdue reminder is sent once,
  not daily (OD-61 A). The owner is told of them all with the review's result, before P3.0, and again at the close.
  - *The design review*, Full preset, ran on 2026-12-22 and is recorded in the re-detail's §18: 72 findings over two
    rounds, merged into 57 groups, 25 Major and 32 Nit, no Blocker. 56 are fixed, one is fixed in part and contested in
    part, and none was dropped. Its last stage, run again, found six more, merged into five groups, 2 Major and 3 Nit,
    all fixed. What it changed: which quotations count and which offer is the lowest, so that no later change to a file
    or a supplier moves either once the award is made, nor the lowest before it; the `adjustment`, with its note; a
    system read of files' states and link facts in P3.0; one rule for turning purchase-request lines into RFQ lines; one
    gate key for the queue; the refusal of an RFQ whose creator's branch the top bar leaves out; and one check, before
    P3.0, of who holds the five roles P3 widens. It is the gate before P3.0.
  - *The conditional revision under OD-23 A* (below) is triggered: `administrationProcurementPolicy.manage`, its page
    and the value bands move from P4 to P3. P3's bands hold an amount and a minimum number of quotations; the approval
    type per band, the band's basis and the tolerance stay in P4.
  - *Departures from the plan of record*, each with its rejected alternative in the re-detail's §1.4: the counter keeps
    P2's `ensureCounter` and `nextNumber`; an RFQ line always names an item and has no description; `availableActions`
    works from an act list; the procurement policy is a module record, `administration_procurement_policies`, not
    platform settings, so RK-32 does not arise; each signatory has a title and a name setting, and a blank name prints a
    line for the pen instead of dropping the role; papers are composed with Latin figures; PC-5 becomes P3.0, which also
    moves the CSV formula guard and escaping to shared code in place of §11.7's module copy, and after which four
    exports of HR and ATM follow the branch switcher as their lists do; a quotation file's state and link facts are read
    by id through a new read in Files, also P3.0's, in place of §11.5's `list` and `getById`; §3.6's registry table
    gains the question OD-28.3 asks, owned by `purchase-requests` and answered by `rfqs`; the comparison's export is
    built in memory on the RFQ's own route; a second live quotation answers 409 `ADMINISTRATION_DUPLICATE`; a quotation
    has an `adjustment`, for what the paper adds or takes off between its lines and its tax, never without a note; test
    hooks sit before the transaction; two status sets say when an RFQ cites a purchase request, one for the queue and
    one for the cancel; the RFQ's file authorizer reads the RFQ's status, as P2's reads the request's, with two
    exposures accepted by name; `ix_supplier_received` is left for the phase that reads it; and the policy has a topic
    and `update` audit rows of its own.
  - *Corrections to the frozen text.* P3 reads these as shown, and the re-detail cites them as C1 to C20; the design
    files are not edited:
    - C1: §2.5's `quotationFile` is pattern C of §11.4, not "pattern D".
    - C2: §2.5's RFQ line has a required `itemId` and no `description` (OD-14 C, OD-27 A).
    - C3: §4.2.3's live set, which includes `awarded`, serves the queue's hint and not OD-28.3's refusal.
    - C4: §1.5 and §15.1 keep the policy in settings, against OD-18's adopted answer; §18.2's P3 collections gain
      `procurement_policies`.
    - C5: §2.1's `SignatorySnap` gains `title`, so that a title edited later does not change a paper already issued.
    - C6: P3's export is the quotation comparison (§11.7, §14.5); §18.3's "RFQ export" is that one.
    - C7: RF6's "supplier notice" (§5.5) is the request paper of a cancelled RFQ, printed «ملغى».
    - C8: "purchasing unit" means the buyer's, as §7.5 uses it, not §0.4's.
    - C9: OD-59's two RFQ papers are told apart by title alone, since OD-68 B has no form codes.
    - C10: §2.5's quotation gains `taxMinor`, `totalMinor` and `adjustmentMinor`, which OD-29 B needs.
    - C11: an award names no quantity per source; P4 splits it (§4.2.2 step 8, OD-25 (i)).
    - C12: §5.5's `responseDueAt` is an instant, `validUntil` a Cairo date and `receivedAt` the server's instant.
    - C13: §3.6's registry table lacks OD-28.3's question, which P3 adds.
    - C14: OD-31 A records a channel and cites §11.6.7, which names none; P3 records none.
    - C15: §2.1 keeps `ADMINISTRATION_DUPLICATE` for master rows; it also answers `ux_rfq_supplier`.
    - C16: §11.6.1's award sheet, printed from `evaluating`, shows the comparison until there is an award.
    - C17: §11.6.5's "Fleet ships real names as defaults" is out of date: every Fleet name now defaults to blank.
    - C18: §5.5 RF2 leaves the number of invited suppliers to OD-23, whose answer judges quotations at the award; an
      issue needs one supplier.
    - C19: §11.6.4's `AdministrationPaperDto` does not fit the two RFQ papers, which get DTOs of their own.
    - C20: §5.1.3 moves file links without a version bump; every link write raises `__v`, as P2's do.
  - *Pins that moved.* §16.12's two new rows move every later line of this file by two, and this entry moves what
    follows it. The pins that other documents hold into those lines are left as they are, for the next change of each
    file.
- **P3.0 built** (2026-12-22). P3's first code pull request ships as the §3 row of
  [administration-module-phase-3.md](administration-module-phase-3.md) says, with no code of this module but two
  comments: PC-5 (its §1.4 item 7), the CSV helpers in shared code (item 8) and Files' read of files' states by id
  (item 18). One small change in HR goes with PC-5: the file name below, for which the attendance export also says
  which branch it was narrowed to. Where the code had to choose what the re-detail leaves open, or to leave its words:
  - *One request for both.* `fetchBlob` and `getText` were the same request written twice, so both now go through one
    private GET, `getRaw` (`apps/web/src/shared/lib/api-client.ts:650-678`). It throws the envelope's code, message,
    details and request id, as `api` does; it keeps the one silent refresh on any 401. An answer that is no envelope
    keeps `EXPORT_FAILED` or `FETCH_FAILED`. For the offline notice, a refusal in the envelope counts as the server
    answering, and a gateway's page does not, as for every other request.
  - *Every caller was read.* None matches on the two old codes. The previews and thumbnails branch on the HTTP status
    alone (404, 403, 422), which does not change, or show their own words whatever the error. The ATM register and the
    audit log word a refusal by its code, so they now say it in the reader's language. Four attendance screens and
    Security's print of the licence relatives' paper show the error's message as it comes: they said "export failed" or
    "text fetch failed", and now show the server's sentence, in English still.
  - *What narrows* (a departure, recorded in the re-detail's §1.4 item 7). The re-detail had every file request carry
    the switcher's branch. Only a list written to a file does, through the new `downloadExport`
    (`apps/web/src/shared/lib/api-client.ts:785-795`): the four exports the re-detail names, and the audit log's,
    which has no branch in its scope. One photo, scan or document is asked for as before, without it. The screen has
    already chosen that file, from a list that may ignore the switcher or be read under a key of another reach, and
    the file's own route still asks the reader's grant. One employee's attendance days, a person the screen has
    already chosen, go the same way. The switcher is a preference and not a permission (ADR-028), so nothing opens
    that should not. ADR-028 speaks of the header on every call; file requests never carried it, and this keeps them
    so on purpose, with the reason at `getRaw`. *Rejected:* the header on every file, with the switcher set aside in
    each route where it refused what a screen showed. Three reviews found five such places one after another (an
    applicant's files, an evaluation batch's preview, an employee's photo, a fuel card's photo and a notice's
    licence, the last since closed by `9981b919`), all in other modules, and nothing would have told of the next.
  - *The daily attendance file is named for the branch it holds.* The owner's rule names the file after its one branch.
    The name read the page's filter alone, so a file that the switcher had narrowed was called what the whole company's
    is. The screen cannot tell a narrowed file by itself: it knows the reach of all the reader's keys together
    (`MeDto.branchIds`), while the server narrows by the reach of `attendance.export` alone (ADR-032) and ignores a
    choice outside it. So the export answers with `X-Active-Branch` when the branch chosen is the one branch its scope
    covers (`apps/api/src/modules/hr/attendance/day-records/attendance-export.ts:198-205`), and `exportedBranches`
    (`apps/web/src/modules/hr/attendance/export-name.ts:41-48`) names the file from that and from the page's filter.
    With no such header the filter alone names it. `apps/api/src/app.ts` exposes the header to a web client on another
    origin, which is local development; deployments are same-origin. *Rejected:* comparing the choice with
    `me.branchIds` on the screen, which named a file after a branch whose people were not in it; sending each key's
    reach in `me`, a second copy of the server's rule in the web. The other three exports never named a branch.
  - *`statesOf` tells, and does not judge.* An archived file and a replaced version are in the answer, as `status` and
    `isLatest` say; a deleted or unknown id is missing; a failed lookup throws. It asks no authorizer, and its doc
    comment says that the caller must have authorized on its own record. Its fields are read by name, so neither the
    checksum nor the stored name leaves with them. Its answer's type, `FileState`, is exported from the feature's index,
    for P3.4's use. `files.spec.ts`, not on the re-detail's §12 list, gains one case that reads it on a real database;
    §12.1 now lists it.
  - *Two comments of this module corrected.* `SupplierDocuments.tsx` and `PurchaseRequestAttachments.tsx` said that
    `fetchBlob` reads no error body, which this change makes false. Only the comments change: both screens go by the
    422 and read the record again, which tells a pending scan from a blocked file. The re-detail's §13.2 now lists them.
  - *Found, and left to its owners.* Two of HR's exports write what people type without the formula guard, so a name or
    a reason that starts with `=` runs as a formula where the file is opened: the applicants
    (`apps/api/src/modules/hr/recruitment/applicants/applicant.service.ts:84, 1363`) and the attendance decisions
    (`apps/api/src/modules/hr/attendance/decisions/decision-export.ts:77`). P3.0 moves the guard and changes no file, so
    they are as they were; the shared guard is one call away for each.
  - *Corrected in review* (2026-12-22): what narrows, the file's name and the exported type above, and a spec for the
    ATM register's row, since no test failed when it skipped the moved guard. A second review found that the first fix
    of the file's name guessed the narrowing on the screen, from the wrong reach; the server now says it.
  - *Teeth.* Each new case that pins a change was run with that change reverted on its own and seen to fail, then the
    change restored. The cases that pin what stays (the bytes and the text unchanged, a 204 as an empty file, no
    authorizer asked) have no change to revert.
  - *Pins that moved.* The re-detail's pins into `api-client.ts`, `file.service.ts` and `register-export.ts` are re-read
    on this slice. Those that other documents hold into these files, into `audit.export.ts` and into `app.ts` are left
    as they are, for the next change of each, as is this entry's shift of the lines below it.
  - *Rollback* (RK-30): revert the change. The four exports ignore the switcher again; nothing is stored or migrated.
- **P3.1 built** (2026-12-22). The awaiting-sourcing queue ships as the P3 re-detail's §3 row and §7.7 say
  ([administration-module-phase-3.md](administration-module-phase-3.md)): `GET /purchase-requests/awaiting-sourcing`
  under `administrationPurchaseRequest.view`, the function `sourceableQty`, and `sourceableLines`, the read the RFQ
  feature will call. Contracts and API only: no key, page, collection, index or write. The hints, the citation registry
  and the cancel's cited refusal are P3.2's, and the screen P3.W1's. Where the code had to choose, or to leave the
  re-detail's words:
  - *The read takes its reader, not a scope* (a departure, recorded in the re-detail's §7.7). `scopeSelector` answers
    `own` for a key its caller does not hold, so a scope built for a drafter without the purchase request's `.view`
    would have found the requests they raised themselves. `sourceableLines` takes the `AuthContext` and answers null for
    each source when `.view` is not held; a null reader reads without a scope the sources an RFQ already cites.
    *Rejected:* the scope as a parameter, with the key's check left to each of its callers.
  - *What the read answers.* One entry per source, in the sources' order, so that the caller can name the refused source
    by its place; null for a request out of reach or unknown and for a line the request does not have, told apart
    nowhere. `sourceable` is the request's status alone, by `PR_SOURCEABLE`: a line with nothing left answers `true` and
    a `sourceableQty` of 0, because the re-detail's §4.4 has a refusal for each. Ids compare without regard to case, as
    the module's other reads do.
  - *A row* carries the fields §7.7 names and no other, so not the approval's instant that orders the queue; P3.W1 may
    ask for it. A page counts requests, not lines. The quantity is computed in the mapper from the stored counters, and
    nothing is stored. No row can be without lines: an approval that cuts every line to nothing is refused, and
    `orderStatus` is `fullyOrdered` once every line is ordered or cut.
  - *The page size* is the shared pagination's, with a default of 50 and its ceiling of 100. The query is strict, so a
    filter or a sort is a 400.
  - *Tests.* The lifecycle spec's `sourceableQty` cases; the query's contract case; the route census, whose title names
    P3.1; and the integration cases in the purchase requests' one file, inside P2.4's block for its chain helpers: one
    request approved and cut through its chain, the rest planted as Phase 4's orders will leave them, since nothing
    orders yet. `sourceableLines` has no route, so it is called through the feature's index. The slice only reads, so it
    has no race to drive.
  - *Teeth.* The integration cases were run with each rule taken out and seen to fail: the status filter, the
    `orderStatus` filter, the scope, the approval order, the mapper's lines still to buy, and the read's `.view` check.
  - *Pins that moved.* The re-detail's pins into this slice's files are re-pinned to the lines they quote: the service's
    `:431` → `:434`, `:476-483` → `:503-510` and `:845` → `:872`, the controller's `:130-140` → `:142-152` and
    `:211-224` → `:223-236`, the repository's `:382` → `:393`, the module spec's `:495-558` → `:495-563` and
    `:577-584` → `:582-589`, and the contracts spec's `:585` → `:586`. `sourceableQty` stands after `openQty`, and the
    contracts' additions after the last line the re-detail cites, so the pins into those two files hold.
  - *Rollback* (RK-30): revert the change. It writes nothing, so nothing is migrated or cleaned.
- **P3.2 built** (2026-12-22). Requests for quotation ship as drafts, as the P3 re-detail's §3 row says
  ([administration-module-phase-3.md](administration-module-phase-3.md)): `procurement/rfqs/` with its model, indexes
  and whole transition table; the create, a draft's edit and cancel, the register and the record; the three
  `administrationRfq` keys, their page and their bundles; the `administration.rfq` topic; the item's lock; and, on the
  purchase request, the citation registry, the queue's hint and the cancel's `cited` refusal. Contracts, API and the
  words of that one refusal; the issue is P3.3's and the screens P3.W1's. Where the code had to choose, or to leave the
  re-detail's words:
  - *The model is whole, the rest is this slice's.* Every field of the re-detail's §6.1 is in the schema at once, as
    P2.2 did for the purchase request, with the numbers, the signatories and the award empty until their slices. The
    record's DTO, the acts it offers and the guard sets are P3.2's alone: three sets ship, `RFQ_CONTENT_EDITABLE`,
    `RFQ_CITES_LINES` and `RFQ_HOLDS_PR`, and the others come with the first slice that reads them (stated in §7.4).
    Until P3.3 a draft alone can be cancelled; its reason is optional, and kept when given.
  - *An edit judges what it sends.* A list in the body is judged whole, kept entries included, so an officer who sends
    the suppliers again drops the retired one. A list left out is kept and not judged, its snapshots alone rewritten:
    otherwise a request cancelled or an item retired since would stop them from saving the subject. The issue judges
    both lists again (stated in §4.1). *Rejected:* judging the whole draft at every save.
  - *Two codes cannot share an answer.* The source problems come first, all of them, then the retired items and
    suppliers, all of them (stated in §4.2).
  - *Whose word a line is.* A line's unit is the item's own, as the purchase request's line takes it, not a copy of the
    source's. A source keeps its request's number as it was cited. Two lines may ask for one item. A draft may have no
    line; the issue requires one. A response time already past is taken at an edit, because the issue is what refuses
    it.
  - *A write its caller may not read answers 204*, the create too, as the purchase request's decision does. A role made
    of the ready-made bundles never meets it.
  - *The placement* (`people/placement.ts`) answers the caller's employee, copy and branch, or the one problem that
    leaves them without a place. Its cases moved with it out of the purchase request's rules spec, unchanged; each
    create keeps its own refusal. The rules files take the problem's type alone, since a value import of the people's
    index would load its routes under every pure spec.
  - *A type can load a module.* `verbatimModuleSyntax` keeps `import { type X } from` as an import of the file. The
    mappers name the RFQ's document, so the model's type from the purchase requests' index would have loaded that whole
    feature under everything that maps a document. It is written `import type`.
  - *The citations.* The registry, its reader and the read are the purchase request's file's; the RFQ registers one
    read over `ix_pr`, of every status, unscoped, and the queue and the cancel each keep their own set's statuses. The
    cancel asks for an approved request only, last of its checks, and a read that fails fails the cancel. The hint shows
    an RFQ's number and status to whoever reads the queue, as §7.7 designs it, whether or not they may open that RFQ.
  - *The refusal's words* (web). The cancel dialog's alert names each RFQ by its number, and says in one sentence how
    many drafts hold the request; this is the one code of the slice an existing screen can meet.
    `ADMINISTRATION_REFERENCE_INACTIVE`'s sentence gains the supplier. The item lock's sentence is left: an RFQ line
    only cites a request that holds a number, whose own line keeps locking the unit, so what it says stays true.
  - *Files outside §13's list:* `purchase-request-rules.ts`, which holds the two refusals, now in the list, and
    `purchase-request-snapshots.ts`, whose comment alone changed.
  - *Tests.* The lifecycle, rules, guards, citations and audit specs beside their files, the registry's own beside the
    registry, and the placement's; `administration-rfqs.spec.ts`, 31 cases over the seeded officer bundle and
    `approvedRequest()`, which the shared world gains. An edit and a cancel meet on one draft in both orders. The later
    statuses are planted, since nothing issues or awards yet.
  - *Teeth.* The specs were run with each of these rules taken out and seen to fail: a new source's scope, and the
    unscoped read of one already cited; the key's reach over the branch, at the create and at a draft's acts; the top
    bar's narrowing, of the create and of the acts offered; the status before the version and the version before the
    rules; the draft condition inside the write, and the reason it gives; the fail-closed branch scope; a retired item
    and a retired supplier; the refresh of a kept list; the item lock's, the queue's and the cancel's statuses; and the
    cancel's citation check. The narrowing of the offered acts had no case at first and gained one. The draft condition
    alone is held by the guard spec only: the version in the same write already stops the race the integration case
    drives.
  - *The review.* Two lenses, behaviour and plan, read `fa6881c08`; their six findings were checked against the code,
    and all six are fixed in one follow-up change. One changes an answer: a response time whose offset no clock has, as
    `+24:00`, passed the schema and ended as a 500 at the write. The contract now refuses it, 400, on that field alone,
    because the shared `zod3Datetime` keeps zod 3's wider pattern on purpose (§4.4's edit row names it). Four rules had
    no test and gained one: the retired item an edit brings in, named beside a retired supplier; one line cited in two
    spellings of its ids; a supplier invited by its id in capitals; and the branch's name, read again at a save. Taking
    each of the slice's rules out again found a fifth: the cap of 100 lines, hidden by the cap of 100 sources, since
    every line has one. The comments cite the decisions they apply: the award per line is OD-24 A, the creator's branch
    OD-22 A, and lines of several departments and branches in one RFQ OD-25 A. In §12.3 the seeded bundles' row no
    longer stands between `administration.module.spec.ts` and its "the same" rows, and the page registry's row has
    today's figures.
  - *A last look* (2026-12-22), at the head merged with P3.0: the dialog on screen, in both languages and on a phone,
    and access, races and the merge. Nothing was found in access or in what a race stores. Two drafts holding one
    request read as a single one, so whoever cancelled that one met the same words again; the sentence now counts
    them. An RFQ's number breaks at its hyphen on a phone; no RFQ has a number before P3.3, so P3.W1 keeps it whole
    (the re-detail's §9.4).
  - *Pins that moved* (RK-17): §12.3's P3.2 rows, each with its slice named in the spec: the module's keys, pages,
    routers, collections, bundles, topics and lock registrants; the number uniques; the scope kinds, with
    `branchDocument`; the isolation pair; and the contracts' kinds, prefixes, locks and cancel problems. The seeded
    bundles in `administration-catalog.spec.ts` move too: §12.3 had left them out and now names them. The other kind's
    number in `document-number.spec.ts` is now a real RFQ's, with no cast. The re-detail's own pins into this slice's
    files are set to the lines they quote.
  - *Rollback* (RK-30): revert the change. The drafts made meanwhile stay in `administration_rfqs`, which nothing reads
    after the revert and no other document names; the next start takes the three keys off the ready-made roles.
- **P3.3 built** (2026-12-22). An RFQ is issued, its bidding closed, the RFQ cancelled after its issue, and its request
  printed, as the P3 re-detail's §3 row says ([administration-module-phase-3.md](administration-module-phase-3.md)): RF2
  with the number's counter, joined to the seed; RF3; RF6 and RF7; the six signatory settings with `signatoriesInForce`;
  `POST /rfqs/:id/print` for the request; the events `administration.rfq.issued` and `.cancelled` with the lexicon's
  `rfq`; and the settings page's new department. Contracts, API and that one page's catalogue; the RFQ's screens and the
  paper's composer are P3.W1's. Where the code had to choose, or to leave the re-detail's words:
  - *One write moves a status.* `moveStatus` is the close's and every cancel's one conditional write, on the id, the
    version, the act's guard set and the branch scope. A draft's cancel is that write too, no longer the draft's
    versioned one (stated in §4.2). What matched nothing is read again and answered in the checks' order: 404, 422, then
    409. So a draft's cancel that an issue overtakes is a stale 409, and asked again it needs its reason. *Rejected:* a
    second path for the draft, with the same checks.
  - *`RFQ_TAKES_QUOTATIONS` ships here,* not with the quotations: bidding can be closed exactly while the RFQ takes
    offers, so the close is the first to read the set (§7.4 is corrected). *Rejected:* a second set with the same one
    member, or the status written out in the service.
  - *One instant* judges the response time, stamps the issue and gives the business date and the number's year, so an
    issue at the turn of the year cannot be dated in one year and numbered in the other.
  - *The issue answers all it can at once.* What the draft lacks and what is wrong with its sources share one code, so
    they share one answer; the retired items and suppliers have their own code and come after. The sources are read with
    no reader, as §7.7 says: whoever may issue needs no view of the purchase requests.
  - *All three signatories are kept at the issue,* though the request carries two, because the award sheet will print
    the third from the same snapshot (§8.3). A blank name is answered null, by the one function that reads the settings.
  - *Whether a cancel needs its reason is read from the transition table,* the `requiresReason` its rows already
    carried, and not from a second list. The event goes out unless the RFQ was a draft.
  - *`papers` says what prints now,* and the print asks the same function, so the record cannot offer a paper its route
    refuses. The award sheet is not listed and its print answers `kind` · `notAvailable` until P3.6. A department's
    reader, who writes nothing, prints: a paper is under `.view` (OD-59 A).
  - *The record leaves the signatories and the business date out:* §6.6 puts them on the paper alone, and no act reads
    them.
  - *One placement for six keys.* The settings page places a namespace, as it does Fleet's report keys, so the six take
    one line where §13.2 counted six. A key of the module that has no section yet falls into its «إعدادات أخرى», as in
    every other department. The descriptions name the award sheet already, since the third signatory signs nothing else.
  - *No refusal word on the web,* since no screen can meet these refusals before P3.W1, which brings them with its
    dialogs.
  - *Files outside §13's list:* none beyond the specs. `rfq.model.ts`, already in it, changes one type, the signatory's
    role, and its comment.
  - *Tests.* New specs for the papers, the events and the signatories, now in §12.1. `administration-rfqs.spec.ts` goes
    from 31 cases to 54: the issue and each of its refusals; the close; the cancel from each status; the paper of a
    draft, an issued and a cancelled RFQ; the keys and the branch of each route. The races §12 asks: two issues of one
    draft; an issue against an edit and against a cancel, in both orders; the close against a cancel and against another
    close; two cancels; twenty issues at once beside one repeated and one refused, taking twenty numbers with no gap and
    none twice. The year turns at Cairo's midnight, to the millisecond, and a counter lost is lifted back by the next
    issue and by the seed. The settings page's specs and the settings inventory read the six new keys.
  - *Teeth.* The specs were run with each of these rules taken out and seen to fail: each thing a draft may lack; the
    response time's boundary; the sources and the retired references judged again; the words and the signatories copied
    at the issue; the number inside the transaction; the counter ensured before it, and by the seed; the year taken in
    Cairo; the close's time and the disabled act it explains; the reason; the event of each act, and its silence for a
    draft; the version and the statuses inside the one write; the answer to a write that missed; each act's own key;
    and, on the paper, the draft's live signatories, the issued one's kept ones, the third one left out, the invited
    supplier named in capitals, and the draft cancelled. The statuses inside the write are held by the guard spec alone,
    since the version in the same filter already stops every race an integration case can drive. The answer to a cancel
    that another cancel overtook had no case at first and gained one.
  - *The review.* Two lenses, behaviour and plan, read `8ec282b8d`; their seven findings were checked against the code,
    and all seven are fixed, without a change to what the code does. The branch is merged with main: §5's
    `errors/index.ts` row keeps main's correction beside this slice's three rows, and the pins that main moved are set
    again. Five rules had no test and gained one: the 204 to whoever may issue an RFQ or close it and not open it; the
    signatories that a closed or a cancelled RFQ was issued with; the branch's name, read again at the issue; the
    purchase request that a cancel after the issue lets go, and that until then refuses its own with the RFQ's number;
    and the seed's new step, whose failure must not stop the boot. Taking each of the slice's rules out again found a
    sixth, the branch scope inside the write that moves a status. The guard spec holds it, since the load before that
    write already refuses every case an integration spec can drive. Two sentences of the re-detail are corrected: a
    rollback frees the purchase requests a stranded RFQ cites only if it includes P3.2 (§15), and the words of P3.2's
    and P3.3's refusals are P3.W1's (§13.2).
  - *Pins that moved* (RK-17): §12.3's P3.3 rows. The events catalogue names six of the module's, with the lexicon's
    `rfq`; the settings inventory goes from 67 to 73, the settings page from 77 to 83, each one above this slice's first
    count since main brought a setting of Fleet's, and the page's departments from seven to eight, a pin §12.3 had left
    out. The route census goes from five RFQ routes to eight; the index spec's list of
    writing methods gains `moveStatus`, and its order of the seed's steps the RFQ counter; and the scope guards read
    each act's own key. The re-detail's own pins into this slice's files are set to the lines they quote.
  - *Rollback* (RK-30): revert the change. An RFQ issued meanwhile keeps its status and number, but the code before this
    slice closes and cancels none, so the purchase requests it cites stay held until the slice is back. The six settings
    and the year's counter row stay, unread.
- **P3.4 built** (2026-12-22). Suppliers' quotations are recorded on an issued RFQ, corrected, given a new file and
  withdrawn, as the P3 re-detail's §3 row says ([administration-module-phase-3.md](administration-module-phase-3.md)):
  `administration_quotations` with its two unique indexes; Q1, Q2, and Q4 by a cancel; the seven routes under
  `/rfqs/:id/quotations`; the category `administration-quotations` and the `rfq` file authorizer; `recordQuotation` on
  the RFQ's record; the settlement by a cancel; the topic `administration.quotation`; and four test hooks. Contracts and
  API, with one row of the web's invalidation registry; the screens are P3.W2's. The owner's answer to P3Q-6 (§16.12) is
  what is built: whoever may open an RFQ sees its prices and files, and opening a file writes no audit row. Where the
  code had to choose, or to leave the re-detail's words:
  - *Every cancel is one transaction,* a draft's too, whose settlement finds no quotation. The plan kept a draft's as
    one plain write (corrected in §4.2). *Rejected:* two write paths for one act, told apart by a status that the write
    itself has yet to check.
  - *Which file holds what.* `rfq-files.ts` holds the category, the authorizer, the check before a link, the upload, the
    replacement and the bytes, and beside them the two loads every quotation act starts from, since the service calls
    this file and never the reverse. The quotations' functions ask nothing of the RFQ: the touch-write before them is
    what keeps an offer off an RFQ that has moved on. The file link's five fields are written out again in the
    quotation's model, because `quotations` may not import `rfqs`.
  - *Rules before duplicates.* A recording answers everything wrong with it in one 422, and only then the 409 of a
    second live quotation (stated in §4.2). The unique index's refusal, which is what decides between two recordings at
    once, is turned into the same 409 by the read that gives the early one. The two fields have their own list in
    contracts, beside the master rows' three.
  - *What is taken as it came.* An offer already past its validity, one from a supplier retired since the issue, and one
    whose file is still being scanned are recorded, and the award will judge them. The supplier's tax number, commercial
    registry and address are copied that day; a later edit of the register does not reach them.
  - *`expired` on an ended RFQ* is judged on the Cairo day of the quotation's own `settledAt`. A withdrawn one has none
    and is judged on today (stated in §7.6).
  - *A replacement that a close overtakes* has stored its version already. A healthy file's is answered `frozen`; an
    infected one's 409, because the act is still allowed and the caller has only to ask again. The version stays in
    Files, and the next replacement follows the group's latest. That is found through Files' version list, under the
    authorizer's read rule, so there alone a caller who holds `.edit` and not `.view` is refused (stated in §4.2).
    *Rejected:* a new read in Files that asks nobody, for a case none of the ready-made roles can meet.
  - *A file archived or deleted since* leaves its quotation with no scan state and its file a 404. It takes no new
    version, so while bidding is open `replaceFile` is shown disabled and refused, both with `fileUnavailable`; while
    the offers are compared it is `frozen`. The quotation is withdrawn, or an archived file restored (§4.3).
  - *Files' refusals are answered from the act judged again.* A cancel that lands between the judgement and the call
    makes the `rfq` authorizer refuse, and its 403 would say that the caller lacks a key they hold: they are told the
    RFQ's status. On a replacement Files has written a `permissionDenied` row by then, which stays. *Rejected:* a change
    to Files, which cannot know why its authorizer refused.
  - *A save of the same facts* leaves no audit row and sends its signal: every quotation's act raises the RFQ's version,
    and a colleague who has the RFQ open is refused its close or cancel until they read it again (§10).
  - *What may be offered of one line* is bounded by the most an RFQ line can ask for, 100 sources of 1,000,000 each, and
    not by one request's line (§5).
  - *An upload that is not one file under `file`* is 400 where multer's error made it 500. The intake is the module's,
    so the supplier's and the purchase request's uploads answer the same.
  - *`currency` is required* though EGP alone passes, so that a body written for another currency is refused and not
    read as pounds. A line's notes are bounded at 2,000 characters, as an RFQ line's are.
  - *No refusal word on the web,* since no screen can meet these refusals before P3.W2, which brings them with its
    editor (stated in §13.2).
  - *Files outside §13's list:* `shared/master-data.ts` and `shared/file-upload.ts`, now in it. The 409 of a duplicate,
    and the re-read after an index refused, were typed for the master rows' three fields and take the quotation's two as
    well; the intake is the bullet above.
  - *Tests.* New specs for the quotation's lifecycle, rules, guards and audit, and for the RFQ's files; the audit's is
    now in §12.1. `administration-quotations.spec.ts`, 53 cases, takes each route through its path, its authorization,
    its validation and each refusal of §4.4, with every file a real one. The races §12 asks, driven by the hooks in both
    orders: the close against a recording, and against a file's replacement, an infected one's too where the close lands
    first; a cancel against a recording; two recordings for one supplier; one file recorded twice. Recordings are also
    sent together, two for one supplier and three for three. An edit and a withdrawal have no hook: they are overtaken,
    by a close, a cancel, an edit or a second withdrawal, as the act readies its collection. A replacement is overtaken
    by an edit and by a withdrawal after its version is stored, and it and an upload by a cancel before Files is asked.
    The two exposures of the re-detail's §1.4 item 15 are pinned as accepted, the `awarded` one with the slice that
    awards.
  - *Teeth.* The specs were run with each of these rules taken out and seen to fail. Of the offer: a quantity above what
    was asked; a line offered twice; a note under an adjustment of either sign, and one an edit clears; a sum whose
    lines do not fit left unsaid; a supplier's id in capitals; the last day of its validity, and `expired` on the day it
    was settled. Of its file: the RFQ's own, its category, its latest version, archived, infected; the frozen rule, and
    the judgment repeated after a close; a new version following the group's latest; the category ensured again once an
    operator removed it; no caching of the bytes. Of the acts: the key's reach over the branch; `.edit` on a write; the
    RFQ's status before the quotation's and both before the version; the statuses a withdrawal is allowed from; the 204
    without `.view`; the quotation found under its own RFQ alone. Of the writes: the RFQ's status inside the
    touch-write, its version raised, and the touch-write's answer heeded by the recording, the edit and the withdrawal;
    the session of the cancel's write; the index's refusal answered 409; both partial filters; the settlement of
    `received` ones alone, at the cancel's instant, each with its audit row. None survived. The review then took out
    every line of the slice that refuses, scopes, guards or copies, one at a time: some 260, in the API, the contracts
    and the web's one row. What nothing held has its test now: the version under an edit, a withdrawal and a
    replacement, `expired` on Cairo's day, the two terms an edit changes, the ids of lines an edit leaves out, the
    file read's own scope, who settled an offer, a supplier the register does not hold, and a withdrawal's unknown
    field.
  - *Pins that moved* (RK-17): §12.3's P3.4 rows. The module has three file entities and, with P3.5's, ten collections; the RFQ
    router goes from eight routes to fifteen; the index spec has its third exemption set, the uniques that are live by
    status, and its writing methods gain `touch` and `settle`; the scope guards have the kind `child`; the isolation
    spec has `quotations` never importing `rfqs`, and `purchase-requests` neither, a pair §12.3 had left out. The guard
    spec of the RFQ counts six transactions where it had the issue's alone. The act lists of an issued RFQ in
    `administration-rfqs.spec.ts` begin with `recordQuotation`. The re-detail's own pins into this slice's files are set
    to the lines they quote.
  - *Rollback* (RK-30): revert the change. The quotations recorded meanwhile stay in `administration_quotations`, and
    their files under their RFQ in Files, where the revert leaves no authorizer, so that the platform's own file keys
    alone open them until the slice is back. An RFQ cancelled during the revert settles none of its quotations, which
    would then read `received` under a cancelled RFQ once the slice is back.
- **P3.5 built** (2026-12-22). The procurement policy ships as the P3 re-detail's §3 row says
  ([administration-module-phase-3.md](administration-module-phase-3.md)): the record with its default and the seed's
  step; `GET` and `PATCH /procurement-policy`; `PATCH /procurement-policy/signatories` over P3.3's six settings; the
  key, its page and its place in the master-data administrator's bundle; the topic with its web row. Contracts and API;
  the page is P3.W3's, and no award reads the bands before P3.6. Where the code had to choose, or to leave the
  re-detail's words:
  - *One function reads the policy,* `ensure`, for the seed, the page and the award that P3.6 brings. It writes the
    default when it finds none. Two first readers cannot write two: `ux_key` refuses the second, which then answers the
    first's. It takes no caller, so the award will not need the policy's key. The default is nobody's act: no user on
    the row, and no audit row (stated in §6.3).
  - *The default is declared in pounds,* as the contracts speak, and stored in piasters by the conversion an edit uses.
    *Rejected:* a second constant in piasters.
  - *The limits rise strictly.* Two bands up to one amount would leave the second unreachable. A limit of zero is taken,
    since §5 wants every amount to be zero or more.
  - *A save that changes nothing writes nothing,* so it leaves no audit row and sends no signal (stated in §4.2 and
    §8.3). This departs from the module's other records, whose version such a save raises: here one row is shared by
    every holder, and a version raised without a signal would refuse the next save of another's open page. An empty list
    of signatories is taken as such a save.
  - *The signatories are compared by the server,* so a page that sends back all six values writes the one that changed.
    A value is left unwritten only when it is already both stored and in force: the stored values are read in one query
    past the settings' cache, and those in force through it (§8.3 says why both). A blank name sent for a name already
    blank is no change.
  - *The caller gains `setting.edit` in a copy of their context,* handed to the settings service alone, once the
    policy's key has passed: ATM's four lines, repeated because no module imports another. The audit reads the actor
    from the request, so each `settingChanged` row is the caller's. The same person is still refused at the generic
    settings route, and a case says so.
  - *The authority's message* is «one register and one policy serve the whole company» for every key it checks.
    *Rejected:* a message per key, for a sentence no screen shows.
  - *The audit row is written in the service.* §13.1 lists no audit file for the feature, and it has one audited act.
  - *Files outside this slice's rows of §13:* `shared/signatories.ts`, which exports the map of each role's two
    settings. A second copy could part from the one that reads them (§13.1 now says so).
  - *Tests.* A new unit spec for the service; the bands' and the signatories' schemas in the contracts' spec, where
    §12.1 had put them in the unit one; and fourteen cases in `administration-rfqs.spec.ts`. These hold the seed run
    twice and after an edit; a failed seed and the reads after it, four together and two racing; the stale version; two
    saves at once, with the rival held between the check and the write, and with neither held; the same bands sent
    again; one value of six, and none; a value put back while the cache still holds it; a save whose cache failed to
    clear, saved again, then an issue; what a paper prints before and after a new name; and a branch's holder, a
    delegate, `setting.edit` alone and no key, each refused on all three routes.
  - *Teeth.* The specs were run with each of these rules taken out and seen to fail: the key asked on each route; the
    default written once and after its index; the other reader's row answered, and another failure let through; the
    version, checked and inside the write; the silence of a save that changes nothing; the values left out; the two
    comparisons, with the stored value and with the one in force, and a blank name's in the second; the signal, and a
    cut-short save's; the added permission; the caller as the actor; the seed's step; `ux_key` itself; and, in the
    contracts, each rule of the bands and of the signatories.
  - *The review.* Two lenses, behaviour and plan, read `14baab6ae`; their four findings were checked against the code,
    seen to fail, and fixed. Saving the bands as they stood raised the version and told no open page, so another
    holder's next edit was refused for a change nobody made: such a save now writes nothing. The signatories' save
    compared with a cached value, so for up to a minute it could answer 204 to a value put back and leave the other one
    stored: it now compares with the stored ones. Cut short, it sent no signal, though its first values were in: it now
    sends it whatever came of it.
  - *The recheck of those fixes* found one more, seen to fail and fixed. Compared with the stored values alone, a save
    whose write landed and whose cache then failed to clear could not be completed: saving again answered 204 and wrote
    nothing, so the old name stayed in force for up to a minute, and an RFQ issued in it kept that name for good. Now
    both are compared, and the second write clears the cache. What saving again still cannot repair is stated in §8.3:
    the audit row lost with the first save. The settings service saves every setting in that order, and it is left as it
    is here: it is shared by every module and outside §13.
  - *Pins that moved* (RK-17): §12.3's P3.5 rows, each with its slice named in the spec: the module's key, page, router,
    collection, bundle, topic and route census; the whole-collection uniques and the order of the seed's steps; the
    scope guards' `master` rows; the organization keys and their message; the seeded bundle; the web keys and rows; and
    the page registry's report. The re-detail's line numbers into the files that P3.4 changed at the same time were set
    once, when P3.4 took this slice in.
  - *Rollback* (RK-30): revert the change. The policy's row stays in `administration_procurement_policies`, which
    nothing reads after the revert, and an edited policy is found as it was when the slice is back. The signatories stay
    as settings, on the generic settings page. The next start takes the key off the ready-made role.
- **P3.6 built** (2026-12-22). An RFQ's offers are compared and awarded, as the P3 re-detail's §3 row says
  ([administration-module-phase-3.md](administration-module-phase-3.md)): the pure comparison and its read; RF4 with Q3
  and Q4, under the new key `administrationRfq.award`, which the procurement manager's bundle alone gains; the award
  sheet's data; its signed copy, with three routes and the category `administration-signed-papers`; the authorizer's
  `.award` clause; the acts `award` and `signedCopy` on the RFQ's record; the event `administration.rfq.awarded`; and
  three test hooks. Contracts and API; the screens are P3.W2's, and with them the refusals' words (§13.2). The owner's
  answer to P3Q-7 (§16.12) is what is built: the minimum counts the valid quotations of the whole RFQ. Where the code
  had to choose, or to leave the re-detail's words:
  - *The award is judged from the comparison,* not from the documents a second time: what the buyer reads and what the
    server refuses are one definition of a valid quotation and of the lowest offer. The function is `judgeAward`, and it
    answers either every refusal or what the award stores (stated in §7.5). *Rejected:* the re-detail's `awardProblem`
    over the raw documents, a second judge that could part from the first.
  - *One instant* judges the offers' expiry and stamps `awardedAt`, on whose Cairo day the award is read afterwards. An
    award sent just before midnight cannot be judged on one day and read back on the next.
  - *The comparison answers the RFQ's `version`,* read before the offers. An award sent back with it is refused if any
    quotation has changed since the buyer compared them. It also says of each quotation whether it is valid, so the
    dialog need not work it out from four flags, nor guess at an awarded RFQ's (both stated in §7.6).
  - *The minimum is judged last.* Its band follows from the total of the chosen offers, so while a selection names no
    offer the shortfall is not mentioned. An expired offer is refused as such and asked for no justification. A reason
    given where none was needed is kept (all stated in §7.5).
  - *`notSourceable` at the award* asks whether each source may still be bought, not whether as much is still to buy: an
    award claims nothing, and P4's orders judge the quantity.
  - *The settlement counts what it changed.* The chosen quotations must all still be `received` inside the transaction,
    else nothing of the award stands and the answer is 409. No act of the module can bring that about, since each one
    writes the RFQ first. The cancel's settlement gains the same check.
  - *The award's figures sit once,* in the comparison's `awardFigures`; the award sheet carries the comparison and does
    not repeat them (corrected in §6.6). The bands are answered until the RFQ ends, and the figures after an award.
  - *The award sheet prints whenever bidding has closed,* also of an RFQ cancelled after it: the RFQ's record lists it
    among `papers` from then on. A draft's or an open RFQ's is refused, `kind` · `notAvailable`.
  - *The signed copy's link goes through the RFQ's one conditional write,* the one that moves a status, here with a link
    and no status, so the version, the guard set and the scope are asked in one place. *Rejected:* a second write.
  - *A signed copy archived or deleted in Files* reads as unavailable, and the next upload is a file of its own, for
    Files gives such a file no new version. Withdrawing or reading a copy that is not there is 404 (stated in §4.2 and
    §4.4). *Rejected:* 409, IT's answer, since the caller's version is not what is stale.
  - *An audit that fails after the signed copy's link has landed* is answered as the error it is, and withdraws nothing.
    The file is soft-deleted only when the link itself failed.
  - *The authorizer reads the RFQ once per key,* first under `.edit` and then under `.award`, each with its own scope
    and statuses. A caller who holds both over different branches is answered in each by the key that reaches it.
  - *Files outside §13's list:* none. `administration.mappers.ts`, which is in it, imported `fromMinorUnits` twice after
    the merge of P3.5 into P3.4, and did not compile; the second import is removed here as it is on P3.4's branch.
  - *Tests.* A new spec for the comparison, and new cases in the contracts' three specs and the feature's unit specs for
    its rules, acts, guards, files, papers, events and audit. `administration-quotations.spec.ts` gains 38 cases: the
    path of §12.2, from the approved request to the signed sheet; the comparison in every status, and after the award
    when the policy, a file, a supplier and the day have changed; each refusal of §4.4 with its real cause, several at
    once; the bands below, at and above a limit; a tie; the turn of Cairo's day between the read and the award; the
    largest amounts; a settlement that fails, and one that counts another number; the signed copy's three routes; and
    who may do each. The races, in both orders where §12 asks: two awards; an award against a withdrawal and against a
    cancel; and two signed copies. §1.4 item 15's second exposure, an awarded RFQ's quotation file changed by `.award`
    beside the platform's own file key, is pinned as accepted.
  - *Teeth.* The specs were run with each of these rules taken out, seventy in all, and seen to fail. Of the
    comparison: a withdrawn offer left out; an expired one out of the ranking, and no tie at the lowest price; the
    lowest whether it may be chosen or not; a partial offer; the award's own choice; the day of the award and of the
    cancel; the valid quotations the award stored, and none after a cancel; a pending scan accepted; the archived file
    and the retired supplier; the bands answered only until the end. Of the award: every code of §4.4; the limit inside
    its band; the total of the chosen lines and not of their quotations; the count of valid quotations alone; the
    offers' day, read at the award; its key on the route and in its load; its version; the session of both its writes;
    its answer when overtaken; the settlement of the others and its count; the row of each quotation; the event. Of the
    signed copy: its status and version; the key's reach; a new version after the first; a file of its own after an
    archived one; the file withdrawn with the link, and after a link that missed; the 404 of none and of an archived
    one. Of the rest: the acts' statuses and keys; the authorizer's two clauses, each with its status and its reach; the
    sheet refused while bidding is open; the ids named once; the audit's reasons and signal; the bundle; and, in the
    contracts, the two guard sets, the bodies' known fields and their bound, and the event's status. One case was
    missing, an expired offer at the lowest price, and is there now. The guard set inside the RFQ's conditional write is
    held by the guard spec alone: each act raises the version, so no race can tell the two filters apart.
  - *The review.* Its eight findings on `f8c96667c` were checked against the code. One changes an answer. An awarder
    without `.view` was answered 404 on each later upload of the signed copy once the copy on record was not its group's
    latest, as after an upload whose link missed: Files lists versions to whoever may read the RFQ. That one read is now
    made with `.view` added to a copy of the caller's context, as the policy's save adds `setting.edit`, and the new
    version still asks for the write in the caller's own name (§4.2). *Rejected:* a new question to Files beside
    `statesOf`, in a platform file outside §13. A quotation's replacement keeps the limit P3.4 stated. The award sheet
    gains `awardedAt`, the instant whose day its offers were judged on (§6.6). Three rules had no test and gained one:
    the act judged again when Files refuses a signed copy, an audit that fails after its link, and the scope of the
    link's write. Taking the slice's lines out again, one at a time, found a fourth: an award that chooses nothing is
    asked for no shortfall reason. The re-detail's lists of specs and of pins, and its row on the refusals' words, left
    P3.6 out or named it where nothing changed, and are corrected. The eighth said that why an offer did not count is
    written nowhere after an award. In part it was: §7.6 then said where, and that `valid`, not a file or supplier flag,
    is what a reprinted sheet reads. The award kept no reason of its own, which was left to the owner. No answer of
    theirs is logged (§16.12). P3.7 stores the reasons as a working default (below), and the re-detail's criterion 15
    puts it to the owner at P3's close.
  - *The recheck of those fixes* found one gap, in the re-detail alone. §8.2's table, from which P3.W2 will compose the
    award sheet, named neither the award's date nor `valid` as the mark of the offers that did not count. It names both
    now, and the cancel's date on a cancelled sheet, whose offers' expiry is judged on that day. The paper's data
    already carried all three, so no code changed.
  - *Pins that moved* (RK-17): §12.3's P3.6 rows. The list of keys no role can hold yet is empty; the module has its new
    key, its bundle's pin and three event names; the lexicon has `awarded`; the RFQ router goes from fifteen routes to
    twenty; the seed's steps have the second category; the guard spec counts seven transactions, the award's among them;
    the scope guards have the award's act and its status move, the signed copy's link, and the comparison among the
    callers of the quotations' index. In `administration-rfqs.spec.ts` a draft's record has the award's fields, empty,
    and an RFQ whose bidding has closed lists the award sheet among its papers, cancelled or not.
    `scripts/check-page-registry.mjs` reports 496 of 526.
  - *Rollback* (RK-30): revert the change. Awarded RFQs and their quotations stay as the award left them, and P3.4 reads
    both, without the award's figures. The signed copies stay under their RFQs in Files, whose authorizer then lets
    nobody change an awarded RFQ's files. The next start takes the key off the ready-made role.
- **P3.W1 built** (2026-12-22). The requests for quotation have their screens, as the P3 re-detail's §3 row says
  ([administration-module-phase-3.md](administration-module-phase-3.md) §9), from the slice's UI plan: the queue
  «بانتظار الشراء», the register, the record, the draft's editor, the issue, close and cancel dialogs, `SupplierPicker`,
  the letterhead with the request's paper, the module's seventh navigation row «طلبات عروض الأسعار» on
  `administrationRfq.view` with the `chat` glyph (173 → 174) and its home tile. No route, key, contract or stored field
  changes. Where the code had to choose what the re-detail leaves open:
  - *A draft starts in the queue and nowhere else.* The queue's lines are ticked under their requests and the create
    opens the editor. A create refused in the queue names each line by its item, since nothing there numbers them, and
    the ticks stay unless the refusal says the line left the queue. An empty register names the queue in its sentence.
  - *The branch, said before a tick.* While the top bar's branch is not the account's own, the reason stands above the
    table, and beside the disabled button once something is ticked, once at a time.
  - *The acts drawn are the ones these screens can run.* `RFQ_RECORD_ACTS` picks and orders them from
    `availableActions`, so `recordQuotation`, which the API lists since P3.4, and P3.6's `award` and `signedCopy` draw no
    button before P3.W2 gives them one.
  - *The record reads itself again at the response time.* The close is disabled by a time, and nothing is written when
    it comes, so no signal says so. The record's query waits for it, never under a minute nor over an hour, and stops;
    a time that came while the tab was hidden is read when the reader returns, so a hidden tab asks for nothing.
  - *Dialogs.* A draft's cancel asks no reason; from the issue on it asks one, by the live status, so a draft that
    someone else issues while the dialog is open starts to ask. What the act dialogs of the two documents share, a
    refusal's alert and the close of a dialog whose act is gone, now has one home, `components/act-dialogs.ts`, taken
    out of the purchase request's and used by both. A refusal names its lines, requests and suppliers as the record
    stood at the press, since a re-read may move them under it.
  - *The editor.* A line exists through its sources: its quantity is their sum, and removing the last removes it. A
    half-typed date and time is stopped before the save, since the browser reports it as empty and the save would clear
    the stored one in silence. A time already past is advice, as only the issue refuses it. A refusal stands beside
    the line, the quantity or the supplier it names, found by what was sent, so one moved since is still found, and one
    removed, or a quantity typed anew, is said no more. A draft is its branch's, so two buyers may hold one: a stale
    save merges the lines source by source and the invited supplier by supplier, and each side's additions, changes and
    removals stay. A source or a supplier the other save took off stays off, even where this reader had typed on it.
    What is typed while the save or its re-read is out is merged with the rest. Where the two sides together pass twenty
    suppliers or a hundred sources, the list says how many to take off, and the save stops there before it is sent.
  - *An answer that never came.* A create that met none may have saved its draft, so it is never titled "not created":
    the page warns that the outcome is unknown and reads the queue again.
  - *A read that fails over an open record* leaves the record, and the dialog on it with what was typed. A line above
    the record says that it could not be read again, with a retry, and an act refused then for a moved version says the
    same, never that the page shows the RFQ as it is now. A read that is refused takes both away. An editor's save
    answered 204 goes to the department's home.
  - *Lines from the queue inside the editor* open in a dialog with rows of its own, not the page's table, which has no
    disabled tick: a line the form already holds is ticked, disabled and marked «مدرج في طلب العروض هذا», judged on the
    form and not on the stored draft. Its ticks are kept from page to page, with their number above the list.
  - *The paper.* One per invited supplier, in Arabic, on the module's own letterhead, in the layout the owner approved
    for IT's papers. The tab opens within the click and is filled when the answer comes; a refusal closes it. Each page
    carries its number, which Chromium draws from the style alone. A blank signatory leaves a line for the pen.
  - *The purchase request's cancel* (§9.4 of the re-detail): the RFQ's number is cut out of its finished sentence and
    drawn whole, left to right, as a link for a holder of `administrationRfq.view`. The frame's `error` stays text,
    since it is what scrolls the alert into view, and `errorContent` draws it.
  - *Words.* «طلب العروض» in a sentence and «طلب عروض الأسعار» in titles, never «الطلب» alone, which is the purchase
    request on the same screens. «المتبقي للشراء» is what is left after cuts and orders, apart from the record's
    «المتبقي», after cuts alone. The names are drafts under OD-67 for the owner to read on staging, «بانتظار الشراء»
    first, since no document had given the queue one. The unit lock's two sentences (`FRIENDLY` and the item form's)
    now name an RFQ beside a purchase request, which P3.2 had left out; every RFQ code already had its words in
    `FRIENDLY`, and what was missing is the sentence per detail in `lib/refusals.ts`.
  - *Corrected or stated in the re-detail:* the stamps carry ids and the web reads the names (§6.6); what the
    letterhead's file holds (§8.2); the selection, the buyer's branch, the bound of a hundred, the minutes, and the 204
    of every write (§9.4); the specs (§12.1), the pins (§12.3) and the files (§13.2) this slice adds.
  - *Files outside §13.2's list,* each with its row there now: the queue's and the picker's reads
    (`api/purchase-requests-*.ts`, `api/suppliers-*.ts`, `api/administration-keys.ts`); `SourcingLinesDialog.tsx` and
    `RfqCitations.tsx`, split from the listed components; `act-dialogs.ts`, `PurchaseRequestActionDialogs.tsx`,
    `lib/purchase-request-view.ts` and `AdministrationDialogFrame.tsx`; `CatalogSelect.tsx` and `SuppliersPage.tsx`, for
    one constant that no component imports from a page; and the specs' `rfq-fixtures.ts` and `screen-fixtures.tsx`.
  - *Looked at in Chromium,* on invented data behind a mocked API, not the real one: each page in Arabic and English, at
    1280 by 720 and at 390 and 360 pixels, light and dark, and the paper as a draft, numbered, cancelled and at a
    hundred lines. It changed three things: the register's search hint was cut in both languages; in the editor's
    dialog a long item name pressed the tick box and its mark ran into the next column; and on a phone the paper's
    headings broke inside a word in the tab. No other browser and no device was looked at.
  - *Tests.* Twelve new specs, in §12.1. The web's specs render without a DOM. What a press changes in the draft is a
    pure function of `lib/rfq-form.ts`, tested there. The boxes, the ticks, the buttons and the dialogs are watched as
    the page draws them: a case runs what a press would run, then draws the page again over the state it left. So run
    the boxes, the saves, a stale save's merge and the save after it, the three acts, the queue's create, the filters
    and the pages. What needs a real element, an effect or a request under way is held by pins on the source, and was
    pressed in the browser, above: the focus, the scroll into view, a half-typed time, a dialog that opens empty, an
    invited supplier's own remove, the retry of a first read, and the buttons that wait for an answer.
  - *Teeth.* The specs were run with each of these rules taken out and seen to fail: a pick joined by item and notes,
    and skipped when cited; the bound of a hundred; the box's minutes; an emptied field cleared; a refusal placed by
    what was sent; the last source taking its line; the reason by status, and none sent for a draft; the branch, and its
    reason said once; the wait for the response time and the read on return; an unknown act undrawn; the links under
    their key; a line judged on the form; the queue read only while its dialog is open; a half-typed time; no form
    without the edit; the editor's guard; the 204 of the create and of an act; a dialog whose act is gone; twenty
    suppliers; and, on the paper, the digits, the cancelled mark, the blanks and the refused tab. Three had nothing to
    hold them at first and gained it: the record's wiring to the response time, the active suppliers alone asked for,
    and a line removed and picked again counting as no change in a stale save.
  - *After the review* (2026-12-22). A stale save had replaced whole lists, so the second buyer's lines or suppliers
    undid the first's; it merges now. The issue's refusal named a line by a number the record never shows; it names the
    item and the purchase request. The lost create, the failed re-read and the editor's 204 are as said above. The item
    dialog opens each page at its top; the supplier box takes the focus back after a pick, and the sentence that says
    the list is full takes it after the twentieth; and the words on a half-typed time go once the box is whole or empty.
    The specs gained what nothing held: the three dialogs' refusals and versions, what the editor takes from the item
    dialog and the supplier box, who closed the bidding and who cancelled, and the paper's fixed words and page number.
    A list of the slice's rules, older ones among them, was then taken out one at a time. That gave a spec to the
    cancel's required reason, a save over an empty quantity, a refused supplier found by what was sent, the day a
    cancelled paper carries, the words of the unit's lock, and the re-read whose own read was dropped. Sections of the
    plan cited wrongly in comments are corrected. The changed behaviour was looked at in Chromium again, in Arabic, at
    1280 by 720 and 390 by 844.
  - *After the recheck* (2026-12-23). That list was not every rule, as this entry had said: the editor could lose its
    merge, a box or a button its page, and every spec stayed green. A script has since taken out, one at a time, each
    handler, statement and condition and the main properties in the seven files that draw these pages, 278 in all. Of
    those, 81 passed at first. Each now has a run or a pin but two, which change nothing a reader or the API meets: a
    line's key in the queue, which draws none, and a guard the lookup after it repeats. Undoing each fix below, by hand,
    fails a spec too. The fixes: a failed re-read is said above the record; a merge past an RFQ's bounds is stopped
    before it is sent; a refusal's names stand still under a re-read; and what is typed while a stale save is out is
    kept. The purchase request's editor lost the last as this one did; it was outside this slice, and is fixed in the
    entry after this one. The four were looked at in Chromium, at 1280 by 720 and 390 by 844, in Arabic and in English,
    but the names, which the specs alone show.
  - *After the last look* (2026-12-23). Nine points, each fixed, and each fix undone in turn to see a spec fail. In the
    editor: a line both buyers hold keeps its key through a stale save's merge, or its card was drawn anew and the box
    being typed in lost the focus; and a refusal the reader has answered, by taking off what it names or typing another
    quantity, is said nowhere, since the alert put its old number on the line that had taken it. In the act dialogs: a
    press refused for a moved version said that the page shows the RFQ as it is now before the re-read had answered;
    the dialog now waits for it, saying nothing, and its confirm waits too; and a cancel's reason stays when those
    words send the reader to the page and back. In words: the reason a create is held back sent the reader to «كل
    الفروع», which the top bar's list never shows, and names «الشركة كلها» and «كل فروعي» as it does. In layout: a
    source's number, a line's note and a supplier's name each start on the page's side whatever script they open with.
    And the record writes its four stamps as days, as the purchase request's does; the response time keeps its minute.
    Looked at in Chromium, on invented data behind a mocked API: the layout and the stamps at 1280 by 900 and 390 by
    844, in Arabic and in English, and the editor and the dialogs in use at 1280, in Arabic. The purchase request's
    screens had four of these too, a removed line's number, the words before the re-read has answered, the reason lost,
    and «كل الفروع»; the next entry fixes them.
  - *Pins that moved* (RK-17): §12.3's P3.W1 rows. The navigation goes from 173 to 174, since main had brought a row of
    HR's, and the module's rows from six to seven; the module's routes from eleven paths to fifteen, with a third
    editor guard; the client's routers from seven to eight; the home's untiled screens gain three; the lists of printed
    papers, of Latin-digit files (both) and of remembered filters gain theirs. The cases of `actGoneAfterRefusal` move
    with it to `act-dialogs.spec.ts`. The re-detail's own pins into these files are set to the lines they quote.
  - *Left for others, as found:* the tick boxes of every selectable table are named in English to a screen reader; a
    failed search in a picker reads as no result; and no editor of the app warns before it is left. The purchase
    request's toast after a decision answered 204, cut in its title, is fixed in the next entry.
  - *Rollback* (RK-30): revert the change. It adds no key, collection or migration. RFQs already made stay as they are,
    reached through the API alone until the screens are back. The seed adds rows and removes none, so the sidebar keeps
    the register's row, which then opens the page for an address that does not exist.
- **The purchase request's screens take the fixes found in the RFQ's** (2026-12-23). P3.W1's screens were written after
  P2's, and its reviews found faults that P2's had too. Each was found in the code before it was fixed. No route, key,
  contract or stored field changes, and no sentence but those below.
  - *The editor.* A refusal the reader has answered is said nowhere, and once none is left the alert goes. A line is
    looked up by its key among those the press sent (`refusalStands`, `lib/purchase-request-form.ts`), and its refusal
    goes with the line or with a change to what was refused: the item's by another item, the quantity's by another
    quantity. A detail's place therefore names that part (`lib/refusals.ts`). A cut's refusal is the decision dialog's,
    and stands as it did. A stale save's merge goes over the form as it is when the re-read answers, and takes the lines
    one by one ("After a check", below). A line both sides hold already kept its key, which is its stored id; a spec
    holds that now.
  - *The act dialogs.* The wait for the re-read is one rule, `awaitsReread`, in `components/act-dialogs.ts`, for both
    documents. A dialog refused for a moved version says nothing until the re-read has answered, and its confirm waits;
    one that failed is said as such, naming the retry at the top of the page. The reason or the comment typed is there
    when the dialog opens again. The decision and its cuts are not: they are made on the lines and the rung as they now
    stand, so they are chosen anew.
  - *The record.* A failed re-read leaves it, and the dialog on it, with a line above it and a retry; a 403 or a 404
    takes both away. `readRefused` in `lib/refusals.ts` tells the two apart, for the RFQ's record too. The files' two
    dialogs had been closed by the error panel and now outlive a failed re-read, so they wait and say so as the acts do.
  - *Words.* The save refused for the branch names «الشركة كلها» and «كل فروعي», the top bar's own choices. No other
    sentence of the module names a choice the bar lacks; the warehouses' «كل الفروع» is that page's own filter. A 204's
    second sentence is the toast's description, which wraps, and no longer opens with the «و» that joined it to the
    first.
  - *Layout.* A direction set on a block sends its text to the far side when the script is the other one. It sits on an
    inner span now for a supplier document's label, which P2.W2 had left on the block, for the codes on the
    supplier's record and the employee's code on the request's, and for a return's reason and an earlier round's
    comment. No other block of text in the module's screens carries a direction.
  - *Specs.* `purchase-request-action-dialogs.spec.tsx` and `purchase-request-file-dialogs.spec.tsx` are new; the
    editor's and the record's are watched as the RFQ's are, a press run and the page drawn again. The fixes and the
    rules under them were undone one at a time, 48 changes in all, and a spec failed each time.
  - *Looked at in Chromium,* before and after, on invented data behind a mocked API: the editor, the dialogs, the
    record, the toast and the supplier's record, in Arabic and in English, at 1280 by 720 and 390 by 844. The toast's
    title was cut in English at both widths; the Arabic one fitted. No other browser and no device was looked at.
  - *After a check* (2026-12-23). Five points, each fixed.
    - *The lines of a stale save.* They were merged as one value, so a note typed on one line put back every other line
      as it had been opened: a quantity raised in the requester's other window went back down, and a line taken off
      there came back under an id the request no longer had, which refused every save after it. They are merged by the
      id each keeps (`mergedLines`, `lib/purchase-request-form.ts`). The other save's lines stand, each with the item,
      the quantity or the note this reader changed on it, and this reader's new lines come last. A line either side took
      off stays off, as an RFQ's source does. An item is taken whole from one side, with its name, its unit and its
      kind. The two sides together can now pass a hundred lines: the sentence that gives the cap turns red, takes the
      focus, and no save is sent. The stale sentence says that a change typed on a line removed there is not kept, on
      the RFQ's editor too, whose merge has the same rule.
    - *A save stored though its answer was lost.* The next Save is then refused as stale by the reader's own, and the
      merge just described would have added its new lines a second time: the request asked for double. Found in a second
      check, before this was merged. The page keeps the form of a save that no answer came to, or that the server broke
      on (`maybeStored`, `lib/refusals.ts`), and each new line of it answers for one stored line that says the same,
      whose id it takes. A line changed or removed since is changed or removed on the stored one. A value stored as that
      save sent it is the reader's own, so one put back since stays as typed. A refused save stored nothing, so nothing
      is compared with it. *Known limit:* a new line that another window changed before the next Save says otherwise by
      then, so both lines are on the form, for the reader to remove one; one that window removed is sent again.
    - *A file on a request sent meanwhile.* The server asks the status before the version, so it answers 422
      `ADMINISTRATION_INVALID_TRANSITION`, and the two file dialogs said that the page shows where the request stands
      while it still showed a draft. They wait for that refusal's re-read too.
    - *A later read that fails.* Once the re-read has answered, a scan's or a signal's read that failed made the dialog
      say that the page still shows the request as it was. It says so now only while the page shows the version that was
      refused (`rereadFailed`, `components/act-dialogs.ts`): for the request's acts, its files and the RFQ's three acts.
    - *The retry on a phone.* The approver's buttons stand under the approval chain, and with them in view the retry was
      about 500 pixels above the screen at 390 by 844, so the sentence says that it is at the top of the page. The
      RFQ's acts stand in its header, its retry in view with them, and its sentence is as it was.
    - *«إرفاق ملف» opened again* after a moved version keeps the label and the file, as the acts keep their reason. The
      shared dialog takes its body away as it closes, and the picker's own list with it, so the shared `FileUpload`
      takes the files it starts from (`initialFiles`): a file kept and not listed would be sent unseen.
    - *Looked at in Chromium,* on invented data behind a mocked API: the merge, the file sent meanwhile, the later read
      and the attach dialog, on the request's screens before and after; the cap and the retry's place after only. The
      later read on the RFQ's dialogs and the save whose answer was lost are held by specs. The fixes were undone one at
      a time, 59 changes, and a spec failed each time.
  - *Rollback* (RK-30): revert the change.
- **P3.7 built** (2026-12-23). The comparison of an RFQ's offers leaves as a CSV file, as the P3 re-detail's §3 row says
  ([administration-module-phase-3.md](administration-module-phase-3.md) §8.4): `GET /rfqs/:id/comparison/export` under
  the new key `administrationRfq.export`, which the internal auditor's bundle alone gains, and
  `procurement/rfqs/rfq-export.ts`. And an award stores why each live quotation that did not count did not, which P3.6's
  review had raised. API only; the button is P3.W2's. Where the code had to choose, or to leave the re-detail's words:
  - *Why an offer did not count is stored with the award,* one field, `invalidQuotations`: each live quotation that was
    not valid, with every one of P3.6's four reasons that held at that instant. The need (the owner's rule on fields):
    the award stored `validQuotationIds` alone, while a file and a supplier go on changing. So a comparison exported or
    a sheet reprinted later could say `not valid` beside an offer with no visible defect, or show a defect beside one
    that had counted. An awarded RFQ's four flags are now read from what it stored, and §7.6's rule that an ended RFQ
    reads as it ended is wholly true of an award. The comparison, its file and the award sheet follow together, since
    one function answers all three. A cancel judges nothing, stores nothing and reads as before.
  - *It sits beside `validQuotationIds`,* and does not replace it. The RFQ's record counts the valid quotations without
    reading any, and an award made between P3.6 and this slice stored that list alone. The two together name each live
    quotation once, so one in neither belongs to such an award, with no marker and no version to say so. *Rejected:* one
    list of every quotation with its reasons, an empty one meaning valid, from which `valid` would follow: it changes
    the shape of what P3.6 stored, for the same reading; and the reasons in the award's audit row, which no comparison
    reads.
  - *An award without the reasons* needs no migration, and production has none (P3Q-5). Its valid offers read with no
    flag. Any other is expired or not on the award's day, and says nothing of its file or its supplier: there alone may
    an offer be not valid with nothing beside it (stated in §7.6). A lean read gives such a row no field at all,
    whatever the schema's default, so the model marks it as one that may be absent.
  - *One row per offer, literally.* A line nobody offered for has no row, and `rowCount` counts offers. The line's
    number is a column, the one the request's paper prints, so a gap in the numbers is that line. *Rejected:* a row of
    blanks, which a reader would count as an offer, and which every filter on the flags would have to leave out.
  - *Two columns §8.4 did not name,* the line's notes and the quotation's. One item asked for twice differs by its
    line's notes alone, and an adjustment is explained only in its quotation's. The quotation's tax and terms, and an
    offer's own note, stay out: §8.4 asks for none of them. The headers of the unit price, the line total and the
    adjustment name the pound, and say that they are before tax.
  - *The headers are in the reader's language,* as HR's attendance report writes its own, with the names and the yes and
    no: the account's `locale`, declared beside each column. *Rejected:* English for everybody. ATM's headers are the
    workbook's that its file replaces, and the audit export's are the names of fields; this file replaces no sheet. Its
    Arabic words are drafts under OD-67 for the owner to read.
  - *A negative adjustment stays a number.* The guard sees a leading minus, and lets a plain number through: a
    spreadsheet reads `-50.00` as -50 and adds it up. The same sign on typed text is guarded, `-50 خصم` for one. Opened
    in LibreOffice 24.2, not in Excel: the amounts, the largest among them, came in as numbers, the days as dates, the
    Arabic whole, and nothing ran.
  - *The shared guard gains the line feed.* It stopped a tab and a carriage return at the start of a cell and let a line
    feed by, of the same family. The contracts trim what is typed, so no such text is stored through this module; the
    guard is for what came in another way. It is one character in `apps/api/src/shared/utils/csv.ts`, and ATM's and HR's
    files gain it too. *Rejected:* a guard of the module's own, a second place to fix a security rule (§1.4 item 8).
  - *Everything is read and built before the first header,* so a refusal, a read that fails and a row that cannot be
    written are ordinary errors, with no file and no audit row. `HEAD` goes the same way and writes nothing. The audit
    row is written after the file has gone, also when the client left or the response broke, with the rows handed over
    until then.
  - *`.export` opens the file alone,* one key per route: its holder needs no `.view`, and does not read the RFQ with it.
    A department's grant takes the file of its branch's RFQs, as it reads them, a delegate's too, and an `own` grant
    none.
  - *Files outside §13's list:* `apps/api/src/shared/utils/csv.ts` with its spec, for the line feed and then for the
    other separators (below), and ATM's `atm-efficiency-register.md`, whose DEC-17 lists what the guard stops. The first
    has its row in §13.1 now.
  - *Tests.* `rfq-export.spec.ts` is new, 43 cases. `administration-quotations.spec.ts` gains 10: the file read back by
    a spreadsheet library and compared with the comparison, cell by cell, and its first row again in Arabic, whose
    headers and cells the unit spec holds whole; every status; a name and notes that are formulas, or hold quotes,
    commas and line breaks; the largest amounts and their negative; `HEAD`; a refusal and a failed read; a client that
    leaves before the first byte; and who may take it. The path of §12.2 now ends with the export. The case of an
    awarded RFQ read later is rewritten: four offers, one that fails twice over and one expired, everything about them
    changed since, and the comparison and the sheet are what they were; then the stored reasons taken off, as P3.6 left
    such a row.
  - *Teeth.* The unit specs were run with each of these rules taken out, thirty-five in all, and seen to fail: the mark,
    the guard, the escaping, the two decimals, the line's number, the language of the headers, of each name and of the
    flags, each empty cell, a lead time of 0, a column that reads its neighbour's flag, `HEAD`, `no-store`, a draft's
    name, the count and the completion of a download cut short, its audit row, that row's entity and number, the stored
    flags, an award without them, every reason and not the first, the invalid ones alone, the key on the route and in
    the load, the bundle, and the line feed. One survived, a test of the status before the stored lists are read, which
    nothing needed then, since an award alone writes them. It went, and the review brought it back (below).
  - *The review.* Three lenses, behaviour, plan and the file itself, read `3d7b426f9`. Their nine findings were checked
    against the code, and each held.
    - *A spreadsheet need not split on the comma.* In LibreOffice 24.2, whose dialog splits on the comma, the semicolon
      and the tab together, a note that held a semicolon moved the rest of its row by a column. Where the semicolon
      splits alone, as in Excel under many locales, a note `x;=1+1;y` ran; so did a formula on a note's second line,
      which the finding had not named, since the quotes around it are not seen there. The shared escaping now quotes a
      cell that holds a semicolon or a tab, and the shared guard stops whatever could begin a cell inside one (§8.4).
      The same notes, taken through this file and opened again in both languages, split on the three together and on
      each alone: no row moved where the comma splits, and nothing ran. Excel itself was not tried. *Rejected:* every
      cell quoted, as in HR's report, which is not seen where the semicolon splits; and a guard of the module's own.
    - *A size such as `1/2` opened as a date,* where a line's note may be all that tells it from another. What was typed
      and is digits and their marks alone now takes the guard's apostrophe.
    - *The figures did not say that they are before tax,* so a reader who added them up missed the tax without a word of
      it. Their three headers say so. *Rejected:* the quotation's tax and total as columns, which §8.4 does not ask for.
    - *An infected file that someone had then archived* was unavailable and not blocked, so an award would have stored
      for good that it was not. The comparison is now given the file's state and its scan apart, and both flags are
      raised, stored, and named when an award chooses such an offer.
    - *An award made before this slice* showed today's file and supplier beside an offer it had not counted, which the
      contract and §8.2 would have had P3.W2 print as the award's reason. It shows neither now. An RFQ still being
      compared is in neither list too, so the test of the status is back, and a spec fails without it.
    - *Two rules had no test:* each Arabic header over its own column, which was compared with itself, and today's file
      and supplier flags on a cancelled RFQ. Both are pinned, the headers as literals.
    - *Two records were wrong.* The CHANGELOG said that an older award reads as it did. P3.6's entry above had lost that
      storing the reasons was left to the owner; it says so again, and that no answer is logged.
    - Each fix, and each rule above, was taken out again, in seventy runs. Two passed: the item among the columns of
      typed text, which has its case now, and a reading of the valid list for the flags, which changed no answer and is
      gone.
  - *The recheck of those fixes* found one gap: the rule for a typed size knew Latin digits alone. Free text is kept as
    it was typed, and an Arabic keyboard types «١/٢», which LibreOffice 24.2 set to Arabic (Egypt) opened as a date,
    «١٠:٣٠» as a time and «٠١٠٥» as 105. The rule now reads the text with `asciiDigits`, the contracts' own folding, and
    the file still holds what was typed. Opened again there, all three were text, and «٨٠» was the number 80. The spec
    was seen to fail without each half of it. Excel was not tried. A last read found that a line numbered `(1)` opened
    as -1, `1E5` as 100000, and a number of over fifteen digits without its last ones: the rule covers them too.
  - *Pins that moved* (RK-17): §12.3's P3.7 rows, three of them new to the table. The module has its new key and label.
    The auditor's bundle, pinned to read and nothing else, reads and exports, and no other bundle exports. The RFQ
    router goes from twenty routes to twenty-one and the RFQ's loads from three to four. The flags of an awarded RFQ,
    pinned as today's, are the stored ones. The page registry's report goes from 496 of 526 keys to 497 of 527.
  - *Rollback* (RK-30): revert the change. Awards made since keep their reasons, which P3.6 does not read: their file
    and supplier flags show today's state again. The next start takes the key off the auditor's ready-made role.
- **P3.8 built** (2026-12-23). Procurement is told of what waits for it, as the P3 re-detail's §3 row and §11 say
  ([administration-module-phase-3.md](administration-module-phase-3.md)): the approved notice's audience under
  PRQ-2 (a); `administration.rfq.awaitingAward`, sent by the close of bidding; `administration.rfq.biddingDue`, sent by
  the module's second scheduled task, `administration.rfqBiddingDue`; and the RFQ in `ENTITY_ROUTES`. Contracts and
  API. Where the code had to choose, or to leave the re-detail's words:
  - *Two shared files.* The sweep of the RFQs would have written the purchase requests' loop a second time, and their
    notices two small helpers, so both moved: the paging, the counts, the passed-over failure and the run's one line are
    `shared/daily-sweep.ts`, and what every notice says is `shared/notices.ts`. The purchase requests' sweep keeps what
    it judges and its spec, unchanged; only the words of its log line for a request it could not sweep differ.
  - *An RFQ is judged twice,* when its page is read and just before its send, which the purchase requests' sweep does
    not do (the P2.7 entry above). Its reminder says that bidding is still open and is never sent again, so a wrong one
    would be the only one. What closes between that second read and the send, an instant, is still told. *Rejected:* the
    send inside a transaction that locks the RFQ, for a notice.
  - *One key per RFQ, with no day in it.* The code lets no response time move after the issue: only a draft's content is
    edited, and nothing returns to a draft. A morning missed is made good by the next run. Of two runs at once, the
    notifications' unique index lets one write; the other fails and its retry finds the notice, as P2.7's does.
  - *On the response day itself nobody is reminded,* whatever the hour, though bidding may be closed from that hour on.
  - *Who is not told.* `listUserIdsWithPermission` at organization scope reads whole-company roles, so a branch's holder
    and a delegate hear of neither an approval nor a close, though a branch's holder of `.award` may award in their
    branch, and one whose grant reaches "Every site" in all of them. A person with the key twice is told once. The
    officer's bundle holds `administrationRfq.create`, so the officer now hears of each approval beside the manager.
  - *The issuer who has left or moved.* The reminder goes to the login that issued the RFQ, whatever its state and
    whatever it still holds, as a purchase request's notices go to its requester: nothing in the module or the platform
    turns a disabled account away, and nobody else is told. Whether someone should be is a question for the owner.
  - *The number is written bare,* as in every other notice: it starts with Latin letters, so in the app it reads left to
    right inside the Arabic sentence with no isolate around it. The email is another matter (the review, below).
  - *A notice that fails.* The close's is swallowed after its commit; the sweep's fails its run for the scheduler to
    retry, once the rest are swept. The RFQ's two templates are a step of the seed of their own, so neither feature's
    failure is the other's.
  - *Files outside §13's list:* the two shared files and `purchase-request-sweeps.ts`, now in §13.1. `rfq.service.ts`,
    `rfq.repository.ts`, `rfq-events.ts` (a comment), the RFQ's index and the module's four files were in it already.
  - *Tests.* `rfq-notices.spec.ts` and `rfq-sweeps.spec.ts` are new; the shared loop is held by the two sweeps' specs.
    `administration-rfqs.spec.ts` gains 14 cases on a real database: the close's audience, with a holder by two roles
    who closes it, a branch's holder and a delegate; a close with nothing left to award; both notices' words, whole;
    each notice failing for a template out of use; the reminder on the day, the day after, five days late, on a rerun
    and the next morning; two runs held until both are about to send; an RFQ closed, cancelled or awarded before the
    run, and one closed while it runs; an issuer whose account is disabled or whose role was revoked; and the page read.
    The block stands last in the file, since its requests would push the queue's case past the one page that it reads.
  - *Teeth.* The specs were run with each of these rules taken out, 21 changes in all, and seen to fail: the day after,
    and the day taken in Cairo; the second read, its status and a missing row; the key; the close's swallow; each
    audience's key and scope; an RFQ with nobody to tell; the run failed at its end, and not before; the cursor and the
    next page; the close's send; the seed's step, its templates and their categories; the page's statuses; and the
    task's own sweep.
  - *Pins that moved* (RK-17): §12.3's P3.8 rows, with two left out of it until now: the contracts' list of templates
    and the approved notice's audience in the integration suite; and the order of the close's steps in
    `rfq-guards.spec.ts` (§12.1). The index spec's list of writing methods is unchanged: the sweep writes nothing.
    `scripts/automation-templates.mjs` checks the automation packages and names no notification template.
  - *Changed in its review* (2026-12-23). A close with no offer left to award told every awarder that the RFQ awaited
    them, which was false and stayed so; it now tells nobody. Both audiences took in holders who could not open the
    record their notice links to; they now keep only those who can, by `centralHolders` in `shared/notices.ts`, as the
    stuck notice does. Specs now hold what none held: whoever approved is told of it too, a delegate and an "Every site"
    holder are not, and an approval whose notice fails stands and is announced. The rules were taken out again, in 38
    changes under the unit specs, 13 under the integration suites and four in the contracts, and a spec failed each
    time. The re-detail's §11 states both changes, and its line references that this slice moved are set again.
    `rfq-notices.ts` joins the quotations' callers pinned in `administration-scope-guards.spec.ts` (§12.3).
  - *Changed in the recheck of that review* (2026-12-23). An offer whose file was deleted no longer counts as one left
    to award: Files restores no deleted file, and after the close only an infected one takes a new version, so the
    notice would have stayed as false as for an expired offer. The close asks `statesOf`, which leaves out a deleted
    file and answers for an archived one, so an offer whose file is archived or blocked still counts, as does one whose
    supplier is retired. Six changes to that rule each failed `rfq-notices.spec.ts`, and two the integration suite. The
    words that P3.W2 owes a record not found (§11) name «كل فروعي» beside «الشركة كلها», which the top bar does not
    offer to an account of several branches that is not organization-wide.
  - *Found in its review, and left.* A notice opened under another branch's top bar meets a 404 that does not mention
    it: P3.W2's (§11). The Arabic email of a notice whose sentence goes on after the number shows its two halves in the
    wrong order in a mail client that starts from the left, because the platform's email shell names no direction. That
    is so of P3.8's two and of the older ones, and the platform is not this slice's to change (§14): it is row 15 of the
    findings about other modules (the last entries of this section).
  - *Rollback* (RK-30): first pause the task
    (`POST /api/v1/platform/scheduled-tasks/administration.rfqBiddingDue/pause`), as P2.7's entry says of its own; then
    revert the change. The approved notice goes to the `.cancel` holders again, a notice already sent for an RFQ opens
    the inbox, and the two templates and the notices stay.
- **P3.W3 built** (2026-12-23). The procurement policy has its page, as the P3 re-detail's §3 row says
  ([administration-module-phase-3.md](administration-module-phase-3.md) §9.4), from the slice's UI plan: «سياسة
  المشتريات», with the value bands' card and the signatories' under it; the module's eighth navigation row, last, on
  `administrationProcurementPolicy.manage` with the `settings` glyph (174 → 175); and its home tile. It is built before
  P3.W2. No route, key, contract or stored field changes. Where the code had to choose what the re-detail leaves open:
  - *One read, two forms.* The policy's `GET` serves both cards, and each has its own Save, as the API has two writes.
    Saving one touches nothing in the other.
  - *A wrong band is said before it is sent,* since the API's plain 400 names no box. What typing on cannot cure is
    marked at once: a limit past the contract's ceiling, a minimum that is not 1 to 20. A limit not above the band
    before it waits for a press, since 5,000 passes through 5 and 50 as it is typed. The later row is the wrong one, as
    in the contract.
  - *The bands of two holders are never merged.* An RFQ's lines carry ids and its editor merges them; the bands carry
    none, and a limit moved by one holder and a band added by the other look the same. So the reader's bands stay whole,
    and the words offer the two ways out: save again over what is stored, or show it. While nothing is typed the card
    follows a newer policy by itself, but never in the middle of a word: one read while a box is typed in waits until
    the box is left, since a 20 typed over a 2 is that 2 for one key (found in review: the newer bands took the box
    between the two keys). *Rejected:* a merge by limit, which would leave a set of bands neither chose.
  - *A stale save waits for its re-read,* as the RFQ's dialogs do: nothing is said and Save stays busy until the policy
    was read again, and a re-read that failed is said, with a retry. A policy that arrives by itself after that ends
    the sentence.
  - *The boxes stay open while a save or its re-read is out,* as in the RFQ's editor, where the UI plan closed them.
    What is typed then is kept, also what is typed back to the value from before.
  - *A save that failed may be stored all the same,* its answer lost, so any failure but a moved version is said at once
    and the policy is read again behind it, on both cards (the bands' since the review). What is found stored stops
    being a change. A save refused for the version that the reader's own lost save had moved goes over it in the same
    press, where it blamed someone else. Until a read answers, each box is judged against what the lost save sent too,
    so the value from before typed back is still to save. *Rejected:* a retry of its own beside the alert, since Save is
    already the way out.
  - *Only the last press is said to be saved* (found in the recheck). The bands' card announced any lost save it found
    stored, so a reader whose next press had failed was told that this one was saved, and its error was taken away. Now
    a lost save is announced only when it is what the last press sent, as the signatures' card had it. An earlier one is
    still the reader's own, and the last press's failure stays. Where that press was refused only because of the earlier
    save, and the policy could not be read at once, the card says that it is not saved and asks for another press. A
    press that went over an earlier save and was lost in its turn is found as the reader's own too, where it was called
    someone else's. And the words for a policy that could not be read again no longer say that someone else saved it.
    *Rejected:* sending it from the retry, which nobody pressed as a save.
  - *Any later read settles a lost save* (found in the recheck), the same version read again too. The bands' card took
    that from the save's own re-read or a newer version alone, so one whose re-read had failed kept its alert, and Save
    awake, over bands that were the stored ones. It now goes by when the policy was read, as the signatures' card does.
  - *A refusal is said until it is answered.* An edit after which nothing is left to save takes it away, since Save then
    sleeps and no press could, and the marks of a refused press go with it. The one whose policy is still unread stays,
    with its retry.
  - *A row keeps its key and its text* while its limit is there, whatever is read under it: a band removed renumbers the
    others, and a mark by number would pass to the next one.
  - *The signatories have no version,* so the form holds each title and each name on its own: what someone else saved
    shows in every box the reader has not typed in and is never sent back. A save cut short is a 500 that has changed
    something; what a read then finds stored is no longer a change, and a second Save completes the first. The policy's
    values carry no sign of who saved them, so the card goes by when they were read. A read that came while a save was
    out may be from before it and is passed over; every other is taken as it is, once, also when it answers the old
    value: then someone put it back, or the setting's old value is still in force (§8.3 there), and the one who saved
    the new one sees it. A box typed in since the press is the reader's throughout.
  - *Any script may sign.* The six boxes write from the right and take no Arabic-letters rule: a name on a paper is its
    owner's to spell.
  - *Corrected or stated in the re-detail:* the page's rules and the branch holder's refusal (§9.4); the card in place
    of the generic settings page, and what it shows after a save (§8.3); the slices past 500 lines (§3, and risk P3-R5
    of §17); who may open the page (criterion 12 of §16, which §9.4 contradicted); the specs (§12.1), the pins (§12.3)
    and the files (§13.2).
  - *Files outside §13.2's list,* each with its row there now: `components/QuotationBandsCard.tsx`, since the page would
    hold two forms; `lib/procurement-policy-form.ts`, the two forms' rules, pure; `api/procurement-policy-queries.ts`,
    as every feature of the module has; and the policy's key in `api/administration-keys.ts`.
  - *Looked at* in Chromium, on invented data behind a mocked API, in Arabic and in English, light and dark, at 1280 by
    720 and at 390 and 360 pixels: one, three and ten bands; each message on its band; a stale save before and after its
    re-read, the retry, and the saved bands shown; the box being typed in through all of that; a save of the signatures
    cut short, one with no connection, and a name typed back while a save and its re-read are out; each card saved with
    the other half typed; the branch holder's refusal; the tile and the row; and a reader of Arabic-Indic digits, who
    gets them in the bands' numbers and counts, with the amounts in Latin. Looked at again after the review: a minimum
    and a limit typed through the old number with a newer policy waiting, a save of each card that was stored though it
    failed, with and without its re-read, and marks after an undone press; then two hundred rounds of presses and typing
    at random, with answers late, lost and out of order, in which no key was lost and no save of the reader's own was
    called someone else's. And after the recheck: its two cases and the ones beside them, in both languages and at 360
    pixels, and a run made of lost saves, a hundred rounds at a time: the code before it said "saved" of another save
    six times and "saved elsewhere" of the reader's own twice, and the code after it neither. Not looked at by the
    slice: the page over a real API (the review did, over the seeded API), another browser, a device, and a paper
    printed after a name is cleared, which P3.W1's specs hold.
  - *Tests.* Four new specs, in §12.1. The rules of both forms are pure and tested as such, the bands' against the
    contract's own schema. The two cards are pressed as they are drawn and drawn again over what the press left, as
    P3.W1's editor is. Held by a pin on the source, for want of a page: the scroll into view, React's key of a row, and
    what the page's retry does. The first specs drew no page between a save's answer and its re-read, and a name typed
    back while the save was out was lost there with every spec green. That is fixed, and three cases of the signatures'
    card now draw it.
  - *Teeth.* A script took out or turned, one at a time, each handler, statement, condition, comparison and effect input
    and the main properties in the slice's new files; and rules were broken by hand, such as a rebase over the form the
    press sent, the route's guard and the sidebar's row. The first run, of 289 and 53, called what still passed
    harmless, but had not tried enough. The review found five breaks that no spec saw: a re-read answered from a
    policy held as fresh; the page's retry; its read asked once; a box typed before a save that failed, when someone
    else saves the same one; and boxes, bins and the button closed while a save is out. Each has a case or a pin now.
    The rerun over the code after the review, 530 by script and 40 by hand, found fourteen more at first, a read during
    the signatures' save among them, and they have cases too. Each now fails a spec but seven. One re-reads for ever
    after a failed read, and hangs its spec instead. Six change nothing a reader or the API meets: a count of the bands
    that the open one settles by itself, two checks for null that the contract's schema repeats, two empty values that
    the request leaves out, and a wait at the end of a save that nothing follows. After the recheck the bands' rules and
    their card were broken again, 270 times by script and 13 by hand. Two passed, and neither changes anything: the
    count of the bands again, and whose the bands a card opens on are, which nothing reads before a save.
  - *Pins that moved* (RK-17): §12.3's P3.W3 rows. The navigation goes from 174 to 175 and the module's rows from seven
    to eight; the module's routes from fifteen paths to sixteen, with no guard more; the client's routers from eight to
    nine; the policy's page joins the screens without filters. The untiled screens stay as they are. The home spec's
    case of the RFQs' tile no longer calls it the last (left out of §12.3).
  - *Left for others:* P3.W2 adds the RFQs' key to what the bands' save re-reads, once the comparison shows the bands.
    The bound of 160 characters is written three times, in the contract, in the six settings and in these boxes: the
    contract exports none. No editor of the app warns before it is left, as P3.W1 found, and this page does not either.
  - *Rollback* (RK-30): revert the change. The bands and the names already saved stay and keep working through the API,
    the names also on the generic settings page. The seed adds rows and removes none, so the sidebar keeps the policy's
    row, which then opens the page for an address that does not exist.
- **P3.W2 built** (2026-12-23). An RFQ's quotations, their comparison, the award and its signed copy have their screens,
  as the P3 re-detail's §3 row says ([administration-module-phase-3.md](administration-module-phase-3.md) §9.4), from
  the slice's UI plan: on the record, the cards «عروض الأسعار», «مقارنة العروض», the award's and «محضر الترسية الموقّع»;
  the quotation's editor on two routes; the withdrawal, the replacement of a file and the award as dialogs; the award
  sheet; the export's button; and what the policy asks, in the issue and close dialogs. No route, key, contract or
  stored field changes. Where the code had to choose what the re-detail leaves open:
  - *The figures are the paper's.* The editor sums them as they are typed, by the contracts' own function, says the
    difference and never fills it in, and stops a save over a difference before the file is uploaded. The file goes up
    once, however many presses follow. What is typed stays when the act goes away, and a stale save rebases the form
    field by field on the quotation as it now is.
  - *The comparison draws and the server judges.* The offers of a line stand in the order they were recorded, whatever
    their price: the lowest is a mark, and it may stand on an offer nobody can choose. The lines with no standing offer
    are named under the table, which is shared and has no row for a group without rows. The line's item stays at the
    start while the table scrolls sideways, and the columns are narrow enough that on a phone 360 pixels wide the
    supplier, the price and its mark are seen before any scroll. With a hundred lines and twenty suppliers it draws two
    thousand offers in one table, not in pages.
  - *A choice is asked where nobody can make it for the reader.* The award opens on the one lowest valid offer. A tie,
    or a lowest that cannot be chosen, is a missing value until it is answered, for a line sent out unanswered goes
    without an award for good; the module's rule is unchanged. The confirm waits while no line is awarded.
  - *The dialogs read the comparison again at each opening,* since the policy's bands move without the RFQ's version and
    their signal reaches only the holders of the policy's key. The award waits for that read; the issue and the close do
    not, and say when it failed. An award refused for a moved version waits for the comparison, keeps the choices and
    the words, says which line changed, and lets go only a choice that can no longer be awarded.
  - *What came back.* A refusal of the award is found by the order the choices were sent in and stands beside the choice
    while that is still the choice; one about a line with no box is said by its item. A lost answer reads the RFQ again,
    since it may have been awarded.
  - *The award's card* gives the figures the award stored and who won each line, by the winner's whole name, with its
    justification. Its one amount is the total, for the comparison above it has the prices.
  - *The sheet* (§8.2) prints a discount in words, repeats a line's head on each page it runs over, and keeps the
    signatures with the figures. The request's and the sheet's prints share one flow, `printRfqPaper`.
  - *The signed copy* is filed, filed again or taken off by one act. After each the focus goes to the button that files,
    since the button pressed is gone.
  - *The export's button* asks for `administrationRfq.export` itself, as no document lists that act. Among the
    ready-made roles only the internal auditor's holds the key; the super-admin, who holds every key, and a role given
    it by hand see the button too.
  - *One viewer of a stored file,* `components/ModuleFileViewer.tsx`, for the purchase request's files, the supplier's
    papers, a quotation's file and the signed copy, by the answer to the UI plan's one question. The first two keep
    their words and behaviour; each still says "being scanned" of a blocked file, which the two new ones tell apart.
  - *The policy's signal* reads the RFQs again too (§10 of the re-detail). The policy's page, P3.W3's, merged first, so
    its two saves read them again from here on too, by `PROCUREMENT_POLICY_SUBTREES`: whoever saves the bands sees them
    in the comparison with no signal received.
  - *Words.* Drafts under OD-67 for the owner to read on staging: «ترسية طلب العروض», «تسجيل الترسية», «دون ترسية», «عرض
    صالح واحد», «مبررات الاختيار», «أرساه», «الحد الأدنى لعدد العروض الصالحة» and «محضر الترسية الموقّع» first. The
    headings of a unit price, a line's total, their sum and the adjustment say «قبل الضريبة», six of them where the
    plan's wording had left it out. A quotation's own total includes its tax: its card, which shows no tax, says
    «الإجمالي شامل الضريبة», and in the comparison and on the sheet it stands after the tax.
  - *Corrected or stated in the re-detail:* a deleted file has no way back on the web (§4.3); what a refusal's index
    counts, and whose act each is (§4.4); what the flags mean and where a line's note is (§7.6); the sheet (§8.2); the
    record, the dialogs, the editor, the signed copy, the viewer and the digits of money (§9.4); the policy's topic
    (§10); the specs (§12.1), the pins (§12.3) and the files (§13.2) this slice adds.
  - *Files outside §13.2's list,* each with its row there now: `api/administration-keys.ts`, `lib/rfq-view.ts`,
    `pages/RfqDetailPage.tsx`, `rfq-fixtures.ts` and `invalidation-registry.ts`, whose rows named other slices;
    `QuotationLineFields.tsx` and `ReplaceQuotationFileDialog.tsx`, split from the listed components; the viewer with
    the two components it serves; from the review, `components/RecordErrorState.tsx` and `screen-fixtures.tsx`; and
    `lib/purchase-request-view.ts` with the purchase request's page, for one function that would have had a third copy.
    `errors.ts` is on the list and did not change.
  - *Looked at in Chromium,* on invented data behind a mocked API: each card, dialog and page in Arabic and in English,
    at 1280 by 720, 390 and 360 pixels, in the dark theme and with Arabic-Indic digits chosen; a hundred lines of twenty
    suppliers; a quotation changed and an RFQ ended under an open award; the keyboard alone; and the sheet before, after
    and without an award, from two lines to a hundred. It changed these: on a phone the cards' buttons had left their
    title one letter; a price was drawn away from its mark, and a chip broke over two lines; the winner's name was cut;
    the signatures could stand alone on the sheet's last page, and its foot could make a page of its own; and with a
    hundred lines the award's radios answered slowly, for every key drew every line again. After P3.W3 merged, a minimum
    saved on the policy's page was in the RFQ's comparison on the way back to it. Not looked at: a screen reader,
    another browser, a device, and a comparison open in another tab while the policy is saved, which waits for the
    signal.
  - *Tests.* Eight new specs, in §12.1, without a DOM, as P3.W1's: a case runs what a press would run, then draws the
    page again over the state it left. So run the paper from an empty form to its recording, a stale save's merge, the
    lost answers, the award's choices over a comparison read again, each refusal at its place, and each dialog's wait
    for its re-read. What needs a real element, or a request under way, is held by pins on the source, and was pressed
    in the browser, above.
  - *Teeth.* A script took out or turned round each condition, statement and attribute of the code this slice wrote in
    fifteen files, one at a time, 1,829 in all, and ran their specs. 500 passed unseen at first: most were a box's name,
    direction, limit or red mark, and all of those have a case now. Of the rest, these had nothing to hold them and
    gained it: four of the fields an edit sends; how long a read waits for a scan; the reads kept off a draft; a code
    the server may gain later, which is no other rule's words; an edit's refusal placed by the stored lines; what an
    unanswered save sent, forgotten once merged, and what a refused one sent, never counted; and the way to the
    quotations, offered beside no other refusal. One was a fault: the replacement of a file said twice, in its alert and
    at its box, that the file could not be read; the box alone says it now. About a hundred still pass, and change
    nothing a reader meets: a check for the type's sake, two values that are empty together, an icon.
  - *After the review* (2026-12-23). Thirteen faults, each fixed.
    In the award: a line whose one valid offer was withdrawn under the open dialog asked for an answer and had none to
    give, so nothing could be awarded; it goes without an award, and says so. The reason for a shortfall, once the
    server had asked for it, stayed required whatever was chosen or read after, so a false one could be printed for
    signature; the refusal asks for it only over the choices and the figures it was made on. A refusal that the re-read
    had answered left the dialog silent; it says that nothing was recorded. An award that landed and whose answer was
    lost told its own author, in red, that the act was no longer available; the dialog says whose award the record
    shows.
    On the pages: the line for a record not found under one branch's top bar, owed until now, is on both records and on
    the quotation's editor, by `components/RecordErrorState.tsx`. A draft said that it could not be read again when only
    its issue dialog's comparison had failed. The editor's Save turned grey with its reason a form away, at the top; it
    is written beside it too. An offered quantity past its bounds was refused in two kinds of digits at once.
    On the sheet, a cheaper offer that had expired stood unexplained under a dearer «أقل سعر» until the award; it says
    so on every sheet.
    In focus and layout: the two dialogs that take a file made their picker anew as they opened, and the focus they had
    given it fell to the page; the file goes as the dialog closes now. A withdrawal left the focus nowhere; it goes to
    the supplier's name. Long terms and notes were squeezed into columns that made a row taller than the screen. And a
    long Arabic file name was cut at its beginning.
    The words said here and in the CHANGELOG of tax on every price are corrected above. All of it was looked at again in
    Chromium, in Arabic and in English, at 1280 and at 390 pixels wide, with the focus followed by keyboard through the
    two dialogs and after a withdrawal. The script took out each condition, statement and attribute the review changed,
    154 in all, and 23 more changes were made by hand to words, digits and order: three passed unseen and have a case
    now, and four that still pass change nothing a reader meets.
    Not changed: the editors of a purchase request and of an RFQ's draft keep the plain sentence when theirs is not
    found, for no notice opens them.
  - *After the recheck* (2026-12-23). An award answered by the server's own error may be stored all the same: once the
    award is made, the server reads the RFQ for its answer, and that read may fail. The page read the RFQ again only at
    a signal or when a second press was refused; coming back to the tab reads one only when its response time came, or a
    signal was missed, while the tab was hidden. With no signal, the dialog went on saying that the server had failed,
    over an award already made. It is read again at once now, as after no answer at all, and so are a recorded quotation
    and the create of an RFQ, whose callbacks are the same (`maybeStored`). The RFQ's other acts are not: a second press
    of one is refused, for the version or the status, and reads the RFQ then. Looked at in Chromium over a mocked API:
    an award stored in the reader's own name, one in another's, one not stored, and one after which nothing could be
    read.
  - *After the last look* (2026-12-23), by three readers who had not built it, one of them in Chromium over the real API
    and an empty database: every fault above is gone there, and the figures of the screen, the sheet, the file and the
    database agree. Two small faults were left, both of words. A line whose offers were all withdrawn, and an RFQ whose
    quotations were, were said to have been offered nothing: «لم يُقدَّم عرض لهذا البند.» and «لم يُقدَّم أي عرض.» on
    the sheet three people sign, and «لم يُسجَّل أي عرض.» on the page, under the withdrawn quotation itself. They say
    now that no offer stands: «لا يوجد عرض قائم لهذا البند.», «لا توجد عروض قائمة.», «بنود بلا عروض قائمة» and «لا توجد
    عروض قائمة للمقارنة.». And a recording answered by the server's own error said only that the server had failed, over
    its own quotation, by then read again into the list and in the way of the next Save; it says that the quotation may
    have been recorded, with the way to the RFQ's quotations, as after a lost answer. Its sentence begins «لم يؤكد
    الخادم الحفظ» for both. Seven sentences of this entry, of the re-detail and of the CHANGELOG said more than the
    screens do, or pointed beside their line, and are corrected in place.
  - *Pins that moved* (RK-17): §12.3's P3.W2 rows, with those it had left out. The module's routes go from sixteen to
    eighteen and its editor guards from three to five; the home's untiled screens from nine to eleven; the calls of
    `rfqs-api.ts` gain thirteen and the module's third `del`; the hooks that write go from five to thirteen; an RFQ's
    acts are drawn but for `signedCopy`; the toasts' titles go from eight to sixteen; and the policy's topic and its
    saves read two subtrees. In the review the unawarded and the cancelled sheet gained the expired offer's mark, which
    their pins had held to nothing; an act gone after a lost answer is an RFQ that was cancelled, no longer an award;
    and the RFQ's record hands a first read that failed to `RecordErrorState`, no longer to the shared `ErrorState`
    itself. The navigation keeps its 175 rows. `realtime.spec.ts`, `errors.spec.ts` and the verbatim list of
    `formal-arabic.spec.ts` did not move.
  - *Left for others, as found:* the purchase request's and the supplier's viewers call a blocked file one still being
    scanned; a create of an RFQ that the server's own error answered is titled «لم يُنشأ طلب عروض الأسعار», though the
    queue, read again behind it, may show its draft; no editor of the app warns before it is left; a disabled button's
    reason is a tooltip, which a phone and a keyboard do not show (the quotation's editor says its Save's in the open
    since the review); the focus is lost when a button is disabled while it waits, and after an award recorded by
    keyboard; an act that was stored and whose answer was lost, and that the record then no longer offers, is told in
    red as no longer available, by each dialog of `useClosedWhenActGone` but the award's; the counts of recorded
    quotations leave out the withdrawn ones, so a card may read «العروض المسجلة: 0 · العروض المسحوبة: 1»; the lead
    time's bound is always in Latin digits; the supplier's note on a line is not in the exported file; and the foot, or
    the signatures, can still stand alone on the last page of the RFQ's request and of the papers other modules print on
    the same frame.
  - *Rollback* (RK-30): revert the change. It adds no key, collection, index or migration. Quotations, awards and signed
    copies already made stay as they are, and are reached again when it is put back; until then the API alone serves
    them.
- **P2 built, its acceptance owed** (written at P3's close, 2026-12-23; "P2.W2 built" set it after P2.W2's merge, on
  2026-11-29, and the P2 re-detail's §13 after the staging run too, which is still owed). Purchase requests are merged
  in the eleven pull requests of the P2 re-detail's §3
  ([administration-module-phase-2.md](administration-module-phase-2.md)): P2.0 (#804), P2.1 (#805), P2.2 (#807), P2.W0
  (#809), P2.6 (#810), P2.3 (#811), P2.4 (#814), P2.5 (#817), P2.7 (#819), P2.W1 (#821) and P2.W2 (#822), whose one CI
  job took 29m05s. The questions they left open were answered and built after them (#824, above). "P2.W2 built" says how
  each criterion of the re-detail's §16 stands, and with this entry, written before the staging run and not after it, 14
  is met too. Two are owed, 8, the contention run on staging, and 15, the owner's acceptance there: a "P2 closed" entry
  records both here when they are given.
- **P3 built, its acceptance owed** (2026-12-23). Requests for quotation, suppliers' quotations and the award are
  merged, in the twelve slices of the re-detail's §3
  ([administration-module-phase-3.md](administration-module-phase-3.md)), from the queue of approved lines to the signed
  award sheet. Its criteria (§16 there) 1 to 14 are met but for two clauses: 9's exported file has been opened in
  LibreOffice and not yet in Microsoft Excel itself, and 13's CI minutes are not in the pull requests before #964, and
  are recorded below. 15, the owner's acceptance on staging, is not met: a "P3 closed" entry records it here, with their
  words, when it is given.
  - *How the criteria were checked.* Three readers read the code and the specs against each criterion's own words before
    P3.W2 merged, a further pass read what that slice brings, and a clause held by reading alone, or by a test weaker
    than it, got a test, in a new case or a wider one, in `administration-quotations.spec.ts`,
    `administration-rfqs.spec.ts` and the web's new `list-exports-branch.spec.ts` (the re-detail's §12.2 names them).
    None found a fault in the code. All but one were run against code broken on purpose, and failed; the one, of a file
    moved between categories, pins what Files does today. Three more readers then checked this record against the code,
    and their corrections are in it.
  - *What the check corrected in the words.* Criterion 7 allowed nothing above `MONEY_MAX_AMOUNT`, and an award's total,
    which adds up several suppliers' lines, may pass it. Criterion 2 said that `expired` is never stored, and an award
    keeps the word among the reasons an offer did not count. Criterion 12 gave the policy's bands to an RFQ's readers in
    the comparison alone, and the award sheet's answer carries that comparison. Criterion 11 and §1.4 item 15 named two
    ways round the rules of an RFQ's files, and there is a third: Files' own edit moves a file into the quotations'
    category, or out of it, without asking any category's types or size, so a quotation may stand on a file the upload
    would have refused. No module bundle holds the keys it needs and Files audits it, so it is accepted by name and
    pinned, and the fix is left to Files (row 16 of the findings below).
  - *CI* (RK-01), from the check runs on each merged head, as minutes from the first job's start to the last one's end /
    minutes of all the jobs together: the re-detail (#944) 9.7 / 59.5, P3.1 (#951) 9.7 / 55.8, P3.0 (#952) 10.9 / 57.1,
    P3.2 (#956) 10.2 / 59.9, P3.3 (#958) 11.2 / 57.2, the answers to P3Q-6 and P3Q-7 (#959) 10.7 / 57.5, P3.5 (#961)
    10.9 / 61.6, P3.4 (#963) 10.5 / 63.4, P3.W1 (#964) 10.0 / 55.0, P3.6 (#965) 8.8 / 50.5, the purchase requests'
    screens (#966) 10.1 / 54.7, P3.7 (#967) 10.4 / 61.9, P3.8 (#970) 10.6 / 60.6, P3.W3 (#973) 14.4 / 55.4 and P3.W2
    (#982) 11.3 / 56.8. The pull requests before #964 did not state theirs. A run stays near ten minutes; P3.W3's took
    longer from start to end, though not in its jobs' own minutes.
  - *The owner's answers.* P3Q-1 to P3Q-5, on 2026-12-22: «yes work with your recommendations». P3Q-6 (a), suppliers'
    offers are not confidential inside the company, and P3Q-7 (a), the minimum counts the valid quotations of the whole
    RFQ, the same day: «Do your recommendation». All seven are logged in §16.12.
  - *To put to the owner with the close's report*, each built as a working default with no answer logged: an award
    stores why each offer that did not count did not; nobody is reminded in the place of an RFQ's issuer who has left or
    moved to other work; and a close with no offer left to award tells nobody. With them, the re-detail's §1.2 again,
    whose three departures from the adopted words are that ECMS does not judge whether an offer complies, so that any
    choice but the lowest price needs a written reason, that it keeps no record of how a request was sent, and that it
    sends one reminder instead of one a day.
  - *Owed before the acceptance.* On staging, §15's set-up: the ready-made roles of §9.3 given to test users for the
    whole company (a role given at a branch, every branch included, hears neither of an approval nor of a close), the
    signatories' names typed on the policy's page, and an approved purchase request of several lines. In production, the
    check of who holds the five ready-made roles the phase widened, since each holder has the new keys from the deploy:
    §9.3 set it before P3.0, the owner was asked for it on 2026-12-22, and no list is recorded. One exported comparison
    opened in Microsoft Excel itself: only LibreOffice has read one, and a Windows whose list separator is a semicolon
    may show it in one column. The module's Arabic names stay drafts until the owner has read them (OD-67).
  - *Still owed from before.* P2's criterion 8, the contention run on staging, and 15, the owner's acceptance; and Phase
    1's criterion 9, the owner's acceptance. P3 changes none of them. P2's closing entry is written with this one,
    above.
  - *Rollback* (RK-30): this entry comes with tests and documents alone, so a revert changes nothing that runs. Each
    slice's own entry says what reverting it does.
- **P4 re-detailed** (2026-12-23). Phase 4, purchase orders, is re-detailed in
  [administration-module-phase-4.md](administration-module-phase-4.md), as §18 and §21 ask, under the owner's adoption
  of every recommended default (§16.12) and their answer to P3's closing report, «اعمل مقترحاتك وكمل». Its drift check
  read `main` at `27e2cc50`. It plans fourteen code pull requests, P4.0 to P4.8, with P4.5 in two parts, and P4.W1 to
  P4.W4. It raised nine business questions, P4Q-1 to P4Q-9; each is built as a working default, its own recommendation,
  and put to the owner at the close, the first of them being that a real order cannot be received in ECMS before P5. The
  details the adopted defaults leave open are settled in its §1.2, each with the rejected reading, its reason and the
  cost of changing it later; two depart from the adopted words: an order records no channel (OD-31 A), as P3's request
  does not, and it carries two company signatures and the supplier's, which OD-59 (i) keeps to other papers.
  - *The design review*, Full preset, on 2026-12-23, had two rounds and a second run of its last stage: 118 findings, no
    Blocker; one was dropped, since OD-28 decides it, and every other that was valid is fixed, none contested or left
    open (the re-detail's §18).
  - *Departures from the plan of record*, each with its rejected alternative in the re-detail's §1.4 or §8.3: nothing
    closes in P4, since every close needs a receipt, so the route, both `.closed` events and their writers move to P5; a
    policy's band stores the number that names its approval type, so that a band added in the middle moves no chain, and
    a new band takes a number that has none; what a purchase request's chain and an RFQ's signed copy do is lifted to
    shared code first, in a pull request that changes no behavior; an approver of an order reads the RFQ behind it under
    the RFQ's own key, which is given with the order's `.approve`, and §11.3's reading through the order waits for the
    first chain with a rung below the company's level; one award may feed several orders, and each submission writes its
    RFQ's version before it sums them, so that two of them cannot both pass on what was offered; each purchase request
    is claimed in one write per order, not in one per source; a request's remainder cancel is one conditional write, not
    a transaction; a line may be split by store; `ix_delivery_receipt` waits for the phase that reads it; the register's
    export has its own route and streams; a print that meets a cancelled order prints its «ملغى», where §11.6.6 answers
    409; the order's topic also refreshes the RFQs and senior management's page, on which orders are listed, with their
    amount only for whoever may open them.
  - *Corrections to the frozen text.* P4 reads these as shown, and the re-detail cites them as C1 to C21; the design
    files are not edited:
    - C1: §18.2's and §18.3's rows, and the P3 re-detail's §1.3, give P4 the close, the short-close and both `.closed`
      events; each needs a receipt, and they are P5's.
    - C2: §18.2, §18.3, §6.4 and §6.7 keep the policy in settings, behind `asSettingsEditor`; it is a record of the
      module since P3.5, and P4 adds a number to its bands.
    - C3: §9.2 proposes no topic for the policy and §10.2 gives its save `settingChanged`; it has the topic
      `administration.procurementPolicy` and an `update` row.
    - C4: §9.4's row of `.purchaseOrder` also invalidates `rfqs`, whose record shows its orders.
    - C5: §2.5's order line has a required `itemId` (OD-14 C).
    - C6: §2.1's `approvalChainShape` is a list of the engine's steps, not `string[]`.
    - C7: §2.5's order gains `adjustmentMinor`, `taxMinor` and `finalTotalMinor`; `totalMinor` stays the net sum of its
      lines, and is what the band is judged on.
    - C8: §5.6 row 6 records a channel, as OD-31 A does; P4 records none.
    - C9: §2.5 and §4.2 allow an order with no RFQ and cite OD-23 and OD-27, neither of which names it; P4 has none.
    - C10: §4.2.3's live set holds an awarded RFQ "without a PO yet"; the code's holds every awarded one, and stays, and
      the queue's hint says which is ordered, and which only a draft names.
    - C11: after a rejected or cancelled order, §5.5 names a new RFQ or a direct order; the same award may be ordered
      again (P4Q-8), and the next approver sees the earlier order.
    - C12: §5.6 row 12's "supplier notice" is the paper of a cancelled order, printed «ملغى».
    - C13: §6.4's `band<N>` is the number stored on the band, not its place.
    - C14: OD-18's split-purchase report is in no phase; it goes with P9's reports.
    - C15: §10.2 puts `administrationPrint` after ATM's verb; it goes last in the list, which has grown since.
    - C16: §9.3 sends `goodsReceipt` signals from an order's acts; the topic is P5's, which adds them.
    - C17: §13.3 lists the policy's row before the orders'; the policy stays last.
    - C18: §14.5 puts the register's export under `/reports`; it is on the orders' own route.
    - C19: §14.3 says that the platform has no cross-module inbox; senior management's page of waiting decisions is one,
      and no part of this design names it.
    - C20: §13.6 brings the warehouse picker with P5; an order's lines need it in P4.
    - C21: §6.6's pair B3 binds an approval; a return for amendment asks pair A1 alone.
  - *Pins that moved.* §16.12's two new rows move every later line of this file by two, and this entry moves what
    follows it. The pins that other documents hold into those lines are left as they are, for the next change of each
    file.
- **P4.0 built** (2026-12-23). P4's first code pull request ships as the P4 re-detail's §3 row says: the audit verb
  `administrationPrint`, last in `AUDIT_ACTIONS`, with its English and Arabic labels. Nothing writes it. P4.6 will, and
  only once this is deployed (RK-29): the worker checks an audit job against the verbs it knows, so one that predates a
  verb refuses the job. The verb stays out of `REALTIME_BROADCAST_ACTIONS`, since the order's own branch signal
  refreshes its screens. A web spec pins that it is declared, and that its words are not an export's.
  - *Rollback* (RK-30): revert the change, but never once a row or a waiting job holds the verb (§15 of the re-detail).
- **P4.1 built** (2026-12-23). The lifts of the P4 re-detail's §1.4 item 7 and §13.1, with no change of behavior: the
  same refusals in the same order, the same filters and writes, the same audit rows. Eight new files under
  `apps/api/src/modules/administration/shared/` hold what the purchase request and the RFQ had each for itself, and
  `document-number.ts` there and `people/placement.ts` take one function each. Where the code had to choose, or shows
  more than the re-detail says:
  - *The chain's writes are a repository base.* `ApprovalHostRepository` (`shared/approval-host.ts`) holds the one
    conditional write of a trail, on the version read, the statuses that wait and the round as it was read, and its two
    callers: the append of a decision and the archive of a round. The purchase request's repository extends it and says
    which statuses wait. Each act takes an optional session for the order, whose decision gives quantities back to its
    requests in one transaction; no caller passes one yet.
  - *A signed copy is a flow with a host.* `SignedPapers` (`shared/signed-papers.ts`) files, withdraws and reads one
    document's copy. The document gives it what is its own: how it is judged, its conditional write, the wait for its
    collection, the upload under its literal entity pair, which the realtime scan still finds, and its audit row. The
    RFQ's award sheet is the first.
  - *The scans that read source text now read the shared files*, and pin what they pinned: one writer of a request's
    status, the trail's filter, A1 before B1, the order of a signed copy's steps. One case is new, in
    `administration-indexes.spec.ts`: a signed copy waits for its document's collection before a byte is stored. It
    names the hosts, so an order that files its copy joins it.
  - *No test was lost.* Thirteen cases of `purchase-request-rules.spec.ts` and three of
    `purchase-request-sweeps.spec.ts` moved with their functions; `rfq-files.spec.ts` and `rfq-export.spec.ts` are as
    they were, and run the shared flow through the RFQ. The review compared every function with the one it came from.
  - *Rollback* (RK-30): revert the change, once what stands on it is reverted. It writes nothing of its own and migrates
    nothing.
- **P4.2 built** (2026-12-23). A band's approval number, the ten approval types, the key
  `administrationPurchaseOrder.approve` with its page, and each band's chains on the policy's page, as the P4
  re-detail's §6.4 and §9.1 say. The page is declared with no screen behind it and no navigation row, which come with
  P4.W1. Where the code had to choose, or shows more than the re-detail says:
  - *The rules are one pure file.* `policy-bands.ts` reads a row that has no number as its place, finds the band of a
    total, and numbers the bands of a save. The service reads which numbers have a chain, active or not, and hands them
    in.
  - *A band put in the middle.* The page adds a row before the open one alone, and a limit must rise, so a band goes in
    the middle by typing its limit over the next one's and that one's in the new row. The new row then takes the number
    of the stored band it now is, and the row typed over is looked at the same way. The review found that, before this,
    each later band's chain went to the band below it, which is what §1.4 item 3 has the numbers for.
  - *A band whose row was taken out* is the row typed over with its limit: whoever takes out the wrong row and types
    its limit over the one left has mended the slip, and each order goes to the desk it went to. So the first band
    raised to the second's limit, with the second taken out, sends the second's number. Any other row whose limit moved
    keeps its own.
  - *What a press sent stays with its row.* A stale save that finds a policy whose limits moved meanwhile keeps the
    numbers it was pressed with, whether the policy is someone else's or an earlier save of the reader's own. The two
    rules above come before that: a row pressed with the limit that a band no row holds has by now takes that band's
    number, and a row without one takes the number of the band at just its limit, even from the row that holds it. The
    numbers that earlier save stored are handed to the rows it sent before any limit of the newer policy is looked at.
    Without that, a new band it had stored seemed to belong to no row, and its number went to a row typed over with its
    limit since.
  - *No save goes by itself on a path the page did not show.* A stale save over an earlier one of the reader's own goes
    again by itself, but not where a band would now stand under another number than the one it was shown with at the
    press, or, shown with none, under one that has a chain: the rows are drawn again, each with its own desks, and wait
    for a new Save. Where the press held just the bands that earlier save had stored, there is nothing left to send: it
    is said to be saved, and the rows are drawn with their own desks.
  - *A limit on its way.* `5000` is on the way to `50000`, so a row takes a stored band's number only once its box is
    left; and a row whose save was stored late, and met only as a stale refusal, takes the number of what it was sent
    as.
  - *A chain names a place that was deleted.* The platform's list of chains read a deleted department or branch as none,
    which means every one: the policy's page would have said that a band is covered while its orders are refused.
    `approvalService` now reads the name in any state, as other records of a retired place do, and `/system/approvals`
    gains by it too. The engine matches ids and did not change. The re-detail names no file of the platform for P4.2.
  - *A file more on the web:* the row of `platform.approvalWorkflow` in `invalidation-registry.ts` also reads the policy
    again, for the reader who holds `approval.configure`.
  - *Rollback* (RK-30): revert the change, once P4.4 and what stands on it are reverted; no migration. A band's number
    is a field that older code does not read, and a save of the policy made by older code drops it: once the change is
    back the bands are numbered by their places again, so the chains are then looked over beside them. A chain set for a
    band stays, and nothing asks for it. The next start takes `administrationPurchaseOrder.approve` off the affairs
    manager's ready-made role.
- **P4.3 built** (2026-12-23). What orders take of a purchase request and give back, and the cancel of what is left of
  one, as the P4 re-detail's §4.4, §7.5 and §7.7 say. No order calls either yet: P4.5a gives back and P4.5b claims.
  Where the code had to choose, or shows more than the re-detail says:
  - *A claim counts the lines that pass.* The database reads a comparison with a line that is not there as true, so the
    claim's filter asks that exactly one line with that id has the quantity open.
  - *One helper moves a line's counter.* An approver's cut, the claim, the give-back and this cancel each move a
    counter through an array filter by line id, so the four are written once.
  - *The claim does not say which line failed.* It throws one error, a stale document's, and the order that asked reads
    its sources again to answer, as §7.5 has it.
  - *A cancel of what is left that loses to an order* is judged again on the lines as they stand: it answers that more
    was asked than is open, with what is open, or that nothing is. Only a change that leaves its quantities good answers
    409.
  - *The act with no button.* The record's answer lists it from this slice, and the screens draw no button before P4.W3,
    which builds its dialog. The record draws the acts it names, as the RFQ's does.
  - *The words of `ordered`* are said once, of the request, however many of its lines are ordered. The orders' numbers
    in that refusal come with P4.4, which has the orders to ask. The cancel's dialog closes once the record no longer
    lists the act, and it closes with these words, not with «the request changed», where an order is why.
  - *Files §13 does not list:* `purchase-request-citations.ts`, whose header names this cancel too; and, brought forward
    from P4.W3 so that no screen says a wrong thing meanwhile, the web's `PurchaseRequestActionDialogs.tsx`,
    `PurchaseRequestDetailPage.tsx` and `lib/purchase-request-view.ts`.
  - *Rollback* (RK-30): revert the change. No counter is raised before P4.5b, so no request holds an ordered quantity.
    The cancel of what is left refuses every request while nothing is ordered, so it has written nothing to keep or
    clean.
- **P4.4 built** (2026-12-23). A purchase order's draft, written from an award, changed and cancelled; the register and
  the record; what may be ordered of an award now; and what the orders answer to the item, the warehouse, the request
  and the RFQ they name, as the P4 re-detail's §4, §6 and §7.8 say. Where the code had to choose, or shows more than the
  re-detail says:
  - *Reverse questions go through registries.* A request, an RFQ, an item and a warehouse never import the orders: each
    asks what the orders registered with it (`purchase-request-orders.ts`, `rfq-orders.ts`, the item locks and the
    warehouse holds).
  - *An edit that leaves the lines out refuses nothing in them.* It keeps them as they are and reads their names again,
    so a request cut or a warehouse retired since does not stop the buyer from saving a word. A line sent again is
    judged as it stands now, and the submission judges them all.
  - *The quotation's words are the draft's* unless the body says others: a term or a note left out copies the
    quotation's, and `null` writes none.
  - *What may be ordered has two doors.* For a new draft it asks `.create` and an RFQ the caller may open; for the draft
    being edited, `.edit` on the order, and reads its RFQ without a scope, since the order cites it already. That second
    answer holds the draft's own quotation alone: whoever edits an order need not be able to open its RFQ, and an order
    never changes its quotation.
  - *What is wrong with the lines, the note and the total comes in one answer*, as §4.2 step 6 asks. The final total is
    judged once every line names an offer, since until then it has no price to add up.
  - *A draft's cancel is the only one here.* It holds no quantity, so it is one conditional write. An order past its
    draft answers 422 until P4.5a, whose cancel gives back what it holds.
  - *The mark of §6.2 has a reader's end:* an order that was rejected or cancelled carries nothing, so its own record
    shows no mark, and a draft is counted on its own record alone.
  - *Snapshots of a warehouse* are read by a small file of the warehouses' feature, `warehouse-snapshots.ts`. The shape
    in which a document keeps its paper's signatories moved to `shared/signatory-snapshot.ts`, which the RFQ's model
    now shares.
  - *The test of an offer's last day* moved from the quotations' lifecycle to `shared/cairo-day.ts`: the order asks it
    too, and no feature but the RFQ's imports the quotations'.
  - *The RFQ's comparison* answers what is still to buy of each line until the RFQ ends, and null after (§6.7); the
    award's dialog says it from P4.W1.
  - *Files §13 does not list:* beside the four named above, `purchase-order-award.ts`, what an award still offers an
    order; `purchase-order-readers.ts`, who may open an order named on another record; `grantsOver` in
    `shared/branch-scope.ts`, what a reader's keys do on a document of a branch; `people/placement.ts`, which also
    answers the department's name; `rfq-rules.ts`, what is still to buy; `quotation-lifecycle.ts` and `rfq.model.ts`,
    whose pieces moved; the warehouses' `index.ts` and `warehouse-rules.ts`; and the `purchaseOrders` subtree of the
    web's `administration-keys.ts`, brought forward from P4.W1 because the topic's row in the invalidation registry
    names it.
  - *Rollback* (RK-30): revert the change. It adds a collection, `administration_purchase_orders`, with its indexes and
    its year's counter, and four keys in four ready-made roles; no migration. A draft written meanwhile holds nothing of
    a request and stays unread in its collection. The next start takes the keys off the ready-made roles.
- **P4.5a built** (2026-12-24). The ways out of a submitted order: its decisions rung by rung on its band's chain, its
  return for amendment, and its cancel, each giving back what it held in the act's own transaction; the current round
  and the archived ones on the record; the list of what awaits a decision; pair B3; and three events, as the P4
  re-detail's §4, §7.5, §7.6 and §10.3 say. No order can be submitted yet, so nothing in use reaches them: the tests
  submit theirs through the claim and the chain themselves. Where the code had to choose, or shows more than the
  re-detail says:
  - *An act names itself to the pairs.* The request's two calls said whether B1 binds; each now names the act, and one
    table says which pairs bind it: a decision A1, B1 and B3, a return A1 alone. Whoever two pairs bar is told the first
    of them in that order.
  - *One judgement of a decision's button and a return's* (`shared/chain-acts.ts`), moved from the request's rules, so
    the two documents show one reason for one situation: out of reach, then the pairs, then the rung.
  - *An override stands in for `.approve` on a decision and a return,* the load inside them included, and opens no
    record: whoever holds it and may not open orders decides, and is answered 204.
  - *A cancel gives back what each source still holds,* not what the order bought: the remainder's cancel (P4.7) will
    have given back part already, from the newest need first, and `heldSourcesOf` counts it.
  - *The trail names what was given back:* the request, its line, the item and the quantity, once for each source, on
    the rejection's row, the return's and the cancel's alike. A request's own trail says nothing of it; its record shows
    the quantity open again, and the order still listed under its new status.
  - *What moved is said to both screens.* Each act that gives back signals the orders and, for each request written,
    that request's branch.
  - *An order whose department left its branch* opens with no trail, and its decision and return answer 422 `copyMoved`,
    which is typed now for both documents. Its cancel is not asked about the department, so it always has a way out.
  - *Files §13 does not give this slice:* `shared/chain-acts.ts`, above; the request's rules, lifecycle and service,
    which ask it now and name the act to the pairs; and `purchase-order-readers.ts`, whether one key finds an order.
  - *Rollback* (RK-30): revert the change. It adds no field, index, key or migration, and no order can have used it.
    Once P4.5b is in use, a revert of this one takes P4.5b with it, and what live orders hold stays held; P4.5b alone
    may be reverted (§15 of the re-detail).
- **P4.5b built** (2026-12-24). An order's submission (PO2): the draft judged whole again, then its number, its claims
  on the requests and on the award, and its band's chain, all in one transaction or not at all; and the event
  `administration.purchaseOrder.submitted`, as the P4 re-detail's §4.2, §4.4, §6.4, §7.5, §7.6, §7.8 and §8.4 say.
  From here an order can be sent, decided, returned and cancelled over the API; its paper and its issue come in P4.6,
  its screens in P4.W1 to P4.W4. Where the code had to choose, or shows more than the re-detail says:
  - *The draft is stored again as it is judged:* the names of its branch, supplier, items and warehouses, and its
    totals, are read on the day it is sent. The prices stay the award's.
  - *Everything a draft lacks is told at once,* beside what its lines are refused for: no line, a line without a
    warehouse, a delivery day missing or past, an offer that has expired without the word that its price still holds.
    What it names that was retired since is told after those, all of it together.
  - *The band is named to whoever is refused,* by the number of its chain on «مسارات الموافقة», since a buyer reads no
    policy.
  - *Whoever made the award is taken off the first step,* with the creator and the submitter: were they alone on it, the
    order would wait for somebody who may not decide it (pair B3), so it is refused as `noEligibleApprover`.
  - *What a submission loses to another act is said by a second reading:* the status, the version, then each line with
    what is left of it. Two submissions of one award meet on the RFQ's row, so the second counts what the first took;
    its number is not used up.
  - *The RFQ's version moves with each submission* of its award, so its screen is signalled too, on its own branch.
  - *The measurement P2 still owes* (`scripts/measure-purchase-request-contention.mjs`) goes on to ten orders of one
    award sent at once, when it is given a buyer and an awarded RFQ (P4-R4). Run against a local server, with twenty
    requests claimed by each, the slowest took 1.6 seconds; the staging run is still to do.
  - *Files §13 does not give this slice:* `shared/approvals.ts`, whose refusal of a chain names an order's band, and
    which takes off a step whomever the document's own pairs bar; `shared/separation-of-duties.ts`, which names them for
    an act; and `shared/signatories.ts`, which reads the roles one paper needs.
  - *Rollback* (RK-30): revert the change. It adds no field, index, key or migration. Orders sent meanwhile keep their
    number, their claims and their round, and P4.5a, which stays, still decides, returns and cancels them; a returned
    one waits as a draft that nothing can send. Reverting P4.5a too would strand what they hold, so they are cancelled
    before that (§15 of the re-detail).
- **P4.6 built** (2026-12-24). An order's paper, its issue to the supplier (PO6) and the copy that comes back signed, as
  the P4 re-detail's §4.2, §7.3, §7.4, §8.1 to §8.4, §9 and §10 say, with the event
  `administration.purchaseOrder.issued` and the keys `.print` and `.issue`. Its screens come in P4.W4. Where the code
  had to choose, or shows more than the re-detail says:
  - *A line's warehouse keeps its branch's name too,* read with the warehouse's own at each save and at the submission.
    The paper prints it, and reads nothing but the order (§8.3).
  - *What prints is one function,* `printsAs`: a preview, a record, or nothing. The act, its counter and the offer on
    the record read it, and the counter's filter repeats it. An order cancelled between the reading and the count is
    counted, and prints as cancelled, since the paper is composed from what the count answered.
  - *A preview is composed and not counted:* no write, no audit row. A draft's shows the signatories in force, and any
    other those its submission stored.
  - *`PO_ISSUABLE`* (approved) stands beside the guard sets of §7.4, which has no name for the issue's own.
  - *A lost issue is answered by a second reading of the order,* as a submission is: what it became, or a newer version.
    A print asks no version, and nothing an approved order becomes takes its paper away, so one that finds no order is a
    404.
  - *The authorizer of an order's files tells a delete apart from a write* (`understandsDelete`, ADR-023), so an
    ordinary delete through Files is refused too once the order is closed; the re-detail refused it on the order's own
    route alone. Files asks its archive (`file.edit`) and its audited purge (`file.purge`) as a write, which a closed
    order allows for the replacement of §8.2: they stay open to whoever holds that key and `.issue` both, the exposure
    that §1.4 item 17 of the re-detail takes over from P3. While an order names no copy, a file left under it by an
    upload that a cancel overtook may be removed, in any status; beside a copy that the order names, it stays in Files
    as history.
  - *A line's note is not on the paper:* the list of §8.3 has none. The order's own notes are.
  - *Files §13 does not give this slice:* `shared/file-http.ts`, which holds the upload and the inline answer that the
    supplier's, the request's and the RFQ's controllers each wrote for themselves; `shared/signed-papers.ts`, which
    tells its host whether a copy is filed or withdrawn, since the two are open in different statuses; and
    `warehouses/warehouses/warehouse-snapshots.ts` and `warehouse.service.ts`, whose reading of a branch's name moved
    from the second to the first.
  - *Rollback* (RK-30): revert the change. It adds two keys, which the boot takes back out of the two ready-made buying
    roles, one event, and the branch's name on a line's warehouse; no index and no migration. An order submitted while
    it is reverted keeps no such name, and its paper prints the warehouse without its branch from then on. Orders issued
    meanwhile stay issued, and P4.5a, which stays, still cancels them. Their signed copies stay in Files, where only its
    own keys guard them until this is back, since the order's authorizer went with the change.
- **P4.7 built** (2026-12-24). The cancel of what is left of an order (OD-26 A), and the register as a CSV file (OD-60
  A), as the P4 re-detail's §4.2, §4.4, §7.5, §8.5 and §9 say, with the key `.export`. Their screens come in P4.W3 and
  P4.W4. Where the code had to choose, or shows more than the re-detail says:
  - *The trail names each line cut by its item and its store,* since an item may be split by warehouse, and then two
    lines of one order hold the same item.
  - *A cancel of a remainder that another one overtook is judged again on what is left now:* it is told the quantity
    left, or a newer version where its own lines would still fit. It never lands on figures that its sender did not see.
  - *A line's room is asked in the write too,* received quantities included, though nothing receives before P5.
  - *An issue's event and a cancel's name no warehouse or branch whose lines were all cancelled before them,* since
    nothing goes there any more. `lineCount` still counts every line of the order.
  - *The record and the paper both say what was cancelled, in money, as `cancelledTotal`.* One function works it out, in
    `administration.mappers.ts`. The record names the last cancel of a remainder, as a purchase request's does, and the
    trail has each.
  - *In the file, a draft with no line yet has one row,* its line's cells empty, since the register shows it. Its
    status, its headings and its names are in the language of the reader's account, and its buyers are named by the
    platform's directory. A file is named by the Cairo day it was taken on.
  - *Files §13 does not give this slice:* `shared/line-moves.ts`, which moves a line's counter within its room, taken
    from the purchase request's repository and its claim; `shared/csv-cells.ts` and `procurement/rfqs/rfq-export.ts`,
    since both files now build their columns with the same few lines; `purchase-order-paper.ts`, whose sum of what was
    cancelled is now the mappers' one function; `purchase-order-events.ts`, for the lines cancelled whole; and the
    comment of `apps/api/src/shared/utils/stream-rows.ts`, which names who shares it.
  - *Rollback* (RK-30): revert the change. It adds one key, which the boot takes back out of the auditor's ready-made
    role, and no field, event, index or migration. Quantities cancelled meanwhile stay cancelled, since P4.5a's cancel
    and P4.6's paper already count them.
- **P4.W1 built** (2026-12-24). The purchase orders have their register and their record, as the P4 re-detail's §9.2,
  §9.4 and §13.2 say, with a draft's cancel, the navigation row «أوامر الشراء» with its new `cart` icon and the home
  page's tile. The requests' and the RFQs' records list their orders. No route, key or contract of the API changes.
  Where the code had to choose, or shows more than the re-detail says:
  - *An act that no screen runs yet draws nothing.* The API lists every act an order takes; `PURCHASE_ORDER_RECORD_ACTS`
    picks the ones these screens can run, here a draft's cancel alone. An order submitted since is not cancelled from
    here: its cancel says more to whoever presses it, so it comes with P4.W3, and a dialog left open on a draft that
    was submitted meanwhile closes, saying why.
  - *A draft goes by the word «مسودة»,* and one cancelled before it took a number by «بلا رقم», as in the module's two
    other registers, where the re-detail asked for a dash.
  - *The branch shows only to whoever reads more than one,* as the re-detail asks. The two other registers always show
    it, and stay as they are.
  - *What was taken of a draft since* is asked for whoever may edit it, since the award's reading is given to nobody
    else (§7.8). It is judged by the submission's own two rules, over the whole order, and marks a line without
    refusing anything. Its reading fails apart from the order's: the lines' card says so with a retry of its own, and a
    refusal because the draft moved reads the order again. A purchase request's own signal does not read an order
    again, so a quantity cancelled there reaches an open draft's mark at its next read.
  - *A filter by supplier* that an address holds is said on a chip to whoever may not search suppliers, so no list is
    narrowed unsaid. The picker keeps the filter bar to one line (`ReferencePicker`'s `inBar`).
  - *What each request still holds of a line* is worked out in the browser, by the server's rule (OD-25): the record
    sends the cancelled quantity of the line, not of each source.
  - *A refused cancel of a request names its orders,* from the refusal, or from the record's own list where the refusal
    named none. The names may include an order that its reader cannot open, as the API's refusal does already.
  - *Lifted:* `DocumentFacts.tsx` and `EarlierRounds.tsx`, from the records of a request and an RFQ, whose drawing does
    not change.
  - *Rollback* (RK-30): revert the change. The navigation row stays in the menu, and opens nothing, until it is back.
- **P4.W2 built** (2026-12-24). A purchase order is written from its award, edited while it is a draft and submitted, as
  the P4 re-detail's §9.2, §9.4 and §13.2 say. No route, key or contract of the API changes. Where the code had to
  choose, or does other than the re-detail says:
  - *Submit stands on the draft's record,* not in the editor: every act of an order comes from its record, and what is
    submitted is the stored draft. The dialog checks nothing before the press; the server answers in turn: first all that
    the draft lacks, in one answer, then what it names that is retired, then that somebody can decide it. The dialog
    names each line by its item.
  - *"Write the order" is drawn from the award's reading* (§7.8), once for each supplier with something left. A supplier
    who already has a draft keeps the button, since a draft holds nothing (P4Q-8).
  - *A draft may be saved with no line, no date and no warehouse,* as the API allows; the form says beside the date, and
    at each line that has no warehouse yet, that the submission asks for them. A quantity above what is left stops the
    save of a new order, and of a draft whose lines changed; on a draft whose lines stand as they were it is marked and
    lets the save through, as the API judges it (§7.3).
  - *A line is never taken off the form, but left out of the order:* its row stays, marked «غير مدرج في الأمر», so that
    it can be put back. While a line has two rows or more, any of them can be taken off.
  - *One warehouse for every line* is a box over the lines: a pick there goes to them all at once, and it shows the
    warehouse they share. Splitting a line and this box are offered to whoever may search warehouses.
  - *After a stale save* the form is laid over the order as it now is, box by box and source by source, so neither
    buyer's work is undone. A line the other one removed stays removed, and the alert says so; one that the reader's
    own save took off, whose answer was lost, stays when they have ordered it again.
  - *A new order whose save was never answered* may be stored already, and the API has no key to tell the second press
    from the first: the alert says so and links to the orders of that request for quotation. The link opens a tab of its
    own, so that what was typed waits; the quotation's editor, which has the same alert since P3, now does so too.
  - *The picker of a warehouse finds one by code and name,* since `GET /warehouses` searches nothing else, and shows the
    branch. It offers what the reader reaches under the branch chosen in the top bar; the store of a stored line stays
    said to whoever may not search.
  - *Lifted:* `Figure`, from the quotation's editor into `DocumentFacts.tsx`; the quotation form's readers of a typed
    amount are shared with this form. The module's dialogs can now write each thing they were refused for on a line of
    its own; the order's submission does.
  - *Review:* read by others, in the code and on the running app, it had no defect above a minor one. What they found is
    fixed, but for three things: the empty table of the shared `DataTable` (row 24 of the cross-module findings); the
    one refused read of what is left that follows each submission, which the read's own comment explains; and «في مكان
    آخر», the words the five editors share, said of a reader's own save whose answer was lost.
  - *Rollback* (RK-30): revert the change. Drafts written meanwhile stay, readable and cancellable from P4.W1's pages.
- **P4.W3 built** (2026-12-24). An order is decided on, returned, and cancelled whole or in part from its record; the
  orders that await a decision have their page; and a request offers the cancel of what is left to buy, as the P4
  re-detail's §7.7, §9.2, §9.4 and §13.2 say. No route, key or contract of the API changes. Where the code had to
  choose, or does other than the re-detail says:
  - *An act asks what the order's status asks,* and by the order as it now stands: a draft submitted while its cancel is
    open keeps the dialog, which then asks for a reason and says that the quantities go back.
  - *A dialog closes by itself only after a press.* When a refused press finds the act gone, it closes and says that the
    order moved on. When a press was never confirmed and the order, read again, shows it in the reader's name, it closes
    as done and points to the page. The cancel of a part can be done twice, so there the reading must also show the
    quantities that were sent, and only after a press that no answer came to. On the order as read again a press would
    cancel as much once more, so the dialog closes as that reading shows the cancel, and never offers its confirm over
    it. Before the reading answers, the confirm waits: a press then carries the old version, which the API refuses.
  - *A decision is made on the order as the page shows it.* Its dialog reads the live order, and its press carries the
    version on the page: an order returned, changed and submitted again under the open dialog would have been approved
    as it had become. The dialog now says that the order changed and asks for the choice again. The purchase request's
    decision (P2) had the same gap, and has the same answer.
  - *One press at a time,* in every dialog on the module's frame: the confirm waits from the click until the press has
    been answered and told. A double click sent the act twice, and the API refused the second. A click after the answer
    and before its telling carried the version just read, and could have cancelled a part twice.
  - *Why a decision is held is written under its buttons,* in the approval panel or the page's header, on the order and
    on the request, beside the button's title, which a phone never shows.
  - *The awaiting page names the lines and the branch too.* §6.7 lists the lines; the branch shows by the register's
    rule, asked of the `.approve` grant, so that an approver who may not open the register still sees it. "Waiting
    since" counts Cairo days from when the current step began to wait; the order of the list is that of submission, so
    the column need not descend.
  - *Read anew on returning to the tab:* the awaiting list and the order's record. An approver without `.view` gets no
    signal of a change (§10.1). The request's own approvers are left as P2 made them: no list of theirs is read so.
  - *A part's cancel of an order needs something left on it,* as the API asks (§4.4): the dialog holds the confirm and
    points to the order's own cancel; with one unit left the act is listed, disabled, with that reason.
  - *The act that cancels part of an order* is «إلغاء جزء من أمر الشراء»; a request's is «إلغاء المتبقي للشراء», since
    what the orders hold of it stays.
  - *Lifted:* the decision's choice and the reason, from the request's dialogs into `DecideFields.tsx`; the refusals of
    both cancels of a part are worded in one place. `lib/remainder-form.ts`, which holds the rules of the boxes, is not
    in §13.2's list.
  - *The home's* count of requests says in English that it counts requests, beside the orders' count; the Arabic did
    already.
  - *Rollback* (RK-30): revert the change. What was decided, returned or cancelled meanwhile stays, and P4.W1's pages
    read it.
- **P4.8 built** (2026-12-24). Whom an order's acts tell, its approvers' daily reminder, and its place on senior
  management's page, as the P4 re-detail's §11 says: eleven templates, the scheduled task
  `administration.purchaseOrderApprovals`, the desk `administration.purchaseOrder` and the figure
  `purchaseOrdersAwaiting`. Where the code had to choose, or does other than the re-detail says:
  - *The words of five notices* differ from the re-detail's, and §11.1 is corrected. A cancelled remainder is
    quantities that had not been ordered yet, and not "what had not been ordered yet", since part of what is left may be
    cancelled and the rest stay to be bought (§7.7). An award says that an order can be written for each supplier it was
    made to, since an order is of one supplier's offer. An issued order no longer says in English that what was
    requested has been ordered, since it may hold a part of it. In Arabic an RFQ is what is awarded, and an order's
    steps are «مسار الموافقة», as its screens say.
  - *Whose requests an order tells of:* those it still holds something of when it is issued or cancelled. A request
    whose whole part was cancelled out of the order first is no longer in it, and hears nothing of what follows.
  - *One notice per request and order* holds because an order is issued once and cancelled once. The two that tell a
    requester of an order therefore carry no key against repeats, unlike the reminder and the stuck notice, which a
    second run of the task would send again. A cancelled remainder carries none either, for another reason: one request
    may have several, and each is told.
  - *An order stopped twice at one rung in one day* (returned, submitted again, and stopped there again) is told of the
    second time only the next morning: the key holds the rung and the day, as a request's does, and not the round.
  - *The request's own rules are shared with the order:* who hears that nobody can decide, the key that tells a stop
    once, and the page of waiting documents the daily run reads. They are now in `shared/notices.ts` and
    `shared/approval-host.ts`.
  - *A row on management's page* names the buyer in the place of the requester and no department: the one an order keeps
    is the buyers' own, held for its approval unit alone. The supplier and the total go to whoever's own `.view` or
    `.approve` reaches the order (OD-73 A).
  - *The dialog that decides there* says all that the row says: the number, the buyer, the supplier and the total. Two
    orders of two lines each share a title, and the decision cannot be taken back. Its buttons and its answers name no
    kind of document («اعتماد», «تم الاعتماد»), where they said «الطلب». Both hold for every module's requests there.
  - *An order's own acts mark management's page to be read again* in the tab they were done in, and a decision taken on
    that page marks what the tab holds of the request's module. Elsewhere the order's signal re-reads the page for
    whoever holds `.view`, and the five-minute read for anyone else. The figure is read anew every five minutes, as the
    others are.
  - *A note beside an order opens the order*, and one beside a purchase request the request, by the desk's `recordOf`.
    It opened the page itself, which an order's approver need not have the key of, and named no request. A leave
    request's note still opens the page: that desk is the human resources module's.
  - *A decision refused on that page* says that the list has been refreshed, and one on an order sent again meanwhile
    that it is to be opened again from there. The module's own words send the reader to load a record again, and that
    page has none; the shared toast, which said them beside the dialog, no longer comes with a decision or a note.
  - *An answer keeps to the request it was given for,* whatever its module: the dialog may be closed, and opened
    again, while a press is out. The first one's answer is then told by a toast that names it. Before, it closed the
    second dialog, or said there that its request was no longer waiting. The page's follow-ups and appointments, which
    are no request's, keep both faults; they are listed for their owners with P4.W4's findings.
  - *The printed brief* cuts a supplier's name at 24 letters, so that five orders keep the one page it promises.
  - *A suspended login is still told* as one who may issue or write orders, or may step in, until its roles are taken
    away: the platform's list of a key's holders does not ask whether an account is active, though that of a rung's
    approvers does. The same was so of the requests' and the RFQs' notices. It is row 25 of the findings below, for the
    platform's owners.
  - *Rollback* (RK-30): revert the change. The acts tell nobody again, and approvers find what waits on the awaiting
    page. The templates already seeded stay, unused, and notices already sent stay readable; one that opens an order
    loses its link.
- **P4.W4 built** (2026-12-24). An order is printed and issued to its supplier from its record, the copy its supplier
  signed is kept there, and the register is taken away as a file, as the P4 re-detail's §8, §9.4 and §13.2 say. No
  route, key or contract of the API changes. Where the code had to choose, or does other than the re-detail says:
  - *The paper stands in two columns,* the supplier beside the order and the money beside the terms, where the RFQ's
    papers have one fact under another. An order of up to about three lines is then usually signed on the page that
    lists them; in one column, one of two lines ran to a second page that held only the approvals and the signatures.
    Long terms, long names of stores or a cancelled part can still push a short order to a second page. The totals,
    the terms, the approvals and the signatures then go there together, so whoever signs sees what the order comes to.
    Only terms and notes near their longest (more than about 2,600 characters in all) part them: the signatures then
    stand alone on the last page, over the order's number.
  - *The foot of every page names the order,* before the copy's words and the page's number out of how many, so a loose
    page of prices is still its order's (§8.3 had the words and the page alone).
  - *An order cancelled whole says nothing of a part cancelled before that,* on its paper and in its page's totals: the
    part's figures alone would read as all that was cancelled.
  - *The first print asks nothing; from the second on* a dialog says how many there were and when the last was. A tab
    the browser blocked is said so, and nothing is counted. A print that may have been counted though no paper came of
    it is said so too: the next one is then a copy. So is one whose tab the reader closed before the paper came. The
    next press goes by the highest number the server answered with, before the page has been read again; and after a
    print that may have been counted it asks, and says that the number shown may be too low, until then.
  - *The issue warns, and does not wait:* an order whose paper was not printed since its approval, or was last printed
    before a part of it was cancelled, says so over a confirm that stays open.
  - *Both cancels of an issued order* now ask for the paper to be printed after the cancel and sent to the supplier,
    where they only said to tell them (§8.3).
  - *The signed copy's card is the RFQ's,* moved to `SignedCopyCard.tsx`, with each document's words and calls handed
    in. It shows on an issued order, with a copy or without, and later while the order holds one. A filing that no
    answer came to is told by the new file's size, since its name does not come back as it was sent. If the reader
    presses again before that is known and is refused for a moved version, the dialog says that the order moved, not
    that the copy was filed (until the change below). The award sheet's copy is read again after a lost answer too, and
    its removal is sent once by a double click, as every other act's is since P4.W3.
  - *A refusal that comes after its dialog was closed is told,* by a message that names the act and the document and
    says why, for every act on an order or a request, and both signed copies. A dialog can be closed while its press is
    out, and until now only the answer that took the act was told. One no answer came to is called not confirmed, since
    it may have been done; one refused for a moved version says only that the document changed, since the reader may be
    on another's page by then. Whichever way it went, it closes no other dialog opened since. The acts on an RFQ and
    its quotations, the award, and a request's files kept what they did until the change below.
  - *Lifted:* the table, the facts, the signature blocks and their rules, from the RFQ's papers into
    `lib/administration-letterhead.ts`. The request's and the award sheet's papers print as they did.
  - *Not fitted:* an amount above 999,999,999.99, which the contract allows, is wider than its column, as on the award
    sheet.
  - *Rollback* (RK-30): revert the change. The counts of prints, the issues and the signed copies stay stored, and
    P4.W1's pages read the order.
- **The same of P3's dialogs and a request's files** (2026-12-24), after P4.W4. An RFQ's issue, close and cancel, its
  award, a quotation's withdrawal and its new file, and a request's file added or removed told nothing of a refusal
  that came after the dialog was closed, and a late answer on the RFQ's page or a quotation's row closed whichever
  dialog was open. Each now does as P4.W4's do. The message names a draft RFQ by its subject, a quotation by its RFQ's
  number and its supplier, and a file to remove by its label; a draft request has nothing yet to be named by.
  - *Each opening of a dialog is its own.* A refusal that finds the dialog open again is told by the message too, and is
    not shown in it: whoever opened it again has pressed nothing there yet. The orders' dialogs now do the same. One
    file's refusal is not shown over the question about the next. And an act that can be done again (a file added, a
    quotation's new file, a signed copy, the cancel of a part) no longer closes, as it lands, its own dialog opened
    again meanwhile for the next one.
  - *What was entered* is let go as the dialog closes, not as it opens again. A moved version alone keeps it, since its
    words ask the reader to try again: refused before the dialog was closed, or after, the reason, the comment, the file
    and the award's choices are there at the next opening. A decision's own answer and the quantities it cuts, and those
    of the cancel of a part, are entered anew over the document as it then is. Nothing is put back under a dialog that
    is open by then.
  - *A file no answer came to is told by the request,* once it is read again: the new file of that label and size is
    attached, or the file to remove is gone. The dialog closes and says so, where it asked for the same press again. Any
    other act on a request, an RFQ or a quotation that is offered no more after a lost answer is not called refused: it
    may be what took it away. A press made again before the record was read is refused for what the first one changed,
    the version or the status. The dialog still remembers that the first may have landed: without that, a request's file
    could be attached twice, and a signed copy that was filed was not said to be.
  - *What the second reading of P4.W4 found*, in the running app. An act on a purchase request or an RFQ that no answer
    came to did not read the document again, so that the page the reader was sent to look at could still show it as it
    was, where the live signals did not reach it either. It does now, as an order's acts do. After a print that may have
    been counted, the question before the next one no longer gives the day of an earlier print, and once a later print
    has its number the count is in no doubt.
  - *Accepted.* What the page knows of a print that its record does not say yet is kept while the page is open. Left
    while the record cannot be read, and opened again, it goes by the record. A quotation's new file whose answer was
    lost may be sent once more: the same file takes its own place. A request's file whose answer was lost, and whose
    label the reader then changed before pressing again, is not recognised as attached, and may be attached under both.
    After a lost answer, a second press refused for a reason of its own once the dialog was closed is told as not
    confirmed, without that reason. And a dialog opened while another act of the same document is still out stays open
    once that act lands, though its own is offered no more, as it does when someone else has acted: its press is
    refused, changes nothing, and closes it saying so.
  - *Rollback* (RK-30): revert the change. P4.W4 stands without it.
- **P4 built, its acceptance owed** (2026-12-24). Purchase orders are merged, in the fourteen slices of the re-detail's §3
  ([administration-module-phase-4.md](administration-module-phase-4.md)), from an award to an order that is approved,
  printed, issued to its supplier and filed with the copy they signed. Its criteria (§16 there) 1 to 16 are met as they
  now read. 17, the owner's acceptance on staging, is not: a "P4 closed" entry records it here, with their words, when
  it is given.
  - *How the criteria were checked.* Four readers read the code and the specs against each criterion's own words, 127
    clauses that held as they stood and 40 that they questioned. None is a fault of the code. Where a clause was held by
    reading alone, or by a test weaker than it, it got a test if one could tell a fault: the three rows of the machine
    that wait for a receipt, with `closed` and the received quantity that nothing writes; pair B1 refused to a delegate
    who decided the step below; the award read by whoever holds the order's `.approve` alone; a request stored before
    P4's fields existed; and the general manager's ready-made role, which carries no key of another module. The words of
    the eleven notices were compared with §11.1's table by reading, and a spec would only repeat them.
  - *What the check corrected in the words.* Criterion 11 left out Files' own archive and audited purge, which take a
    signed copy away for whoever holds Files' keys beside the order's `.issue`, as its §1.4 item 17 says and accepts.
    Criterion 12 left out the order's `.print` and `.export`, each of which gives amounts without `.view`, and the audit
    log; the ready-made roles that hold either hold `.view` too. §15 said that the seed's log always shows the five
    indexes, that a role over a branch is told of nothing, and that one rehearsal discharges all that is owed on
    staging. Two rollback notes of this section were true on their day and are not now: P4.3's, that no request holds an
    ordered quantity, and P4.4's, that a draft holds nothing. §15's order of reverts there is the one to follow.
  - *Pins that others moved too* (its §12.3). HR's slices since `27e2cc50` added a navigation row, two pages, a setting
    and three keys, and Marketing's first slice its own, so the counts stand higher than the table's; the module's own
    shares are as planned: 9 rows, 1 page and 8 keys more. The orders' cases of senior management's page are in
    `administration-purchase-orders.spec.ts`, beside the acts that make them, and not in `executive.spec.ts`.
  - *CI* (RK-01), from the check runs on each merged head, as minutes from the first job's start to the last one's end /
    minutes of all the jobs together: the re-detail (#990) 11.2 / 60.2, P4.0 (#991) 10.4 / 56.6, P4.1 (#994) 9.3 / 53.0,
    P4.2 (#1013) 10.1 / 55.0, P4.3 (#1015) 10.3 / 53.5, P4.4 (#1016) 9.4 / 53.4, P4.5a (#1017) 10.6 / 56.5, P4.5b
    (#1018) 9.1 / 51.3, P4.6 (#1019) 11.3 / 55.6, P4.7 (#1021) 10.1 / 54.9, P4.W1 (#1023) 9.4 / 54.1, P4.W2 (#1024)
    10.9 / 53.1, P4.W3 (#1031) 9.4 / 53.9, P4.8 (#1034) 9.3 / 51.4, P4.W4 (#1035) 10.1 / 56.3 and the change after it
    (#1036) 10.2 / 57.8. A run stays near ten minutes.
  - *Order of the merges* (criterion 1, RK-29). P4.0 was merged on 2026-12-23 and its first writer, P4.6, fifteen hours
    later. That it was deployed first is in the host's log, not here.
  - *The owner's answers.* One, on 2026-12-24, to the allowlist's entry (§16.12). None yet to P4Q-1 to P4Q-9.
  - *To put to the owner with the close's report:* the nine working defaults of the re-detail's §2, the first of them
    being that a real order cannot be received in ECMS before P5; the readings of its §1.2, with the two that depart, an
    order that records no channel and one that carries two company signatures and the supplier's; the paper in two
    columns (P4.W4 above); and §15's list before the first real order.
  - *Owed before the acceptance.* On staging, §15's set-up and one rehearsal from a request to the signed copy, with a
    chain of two steps at least, and with the general manager's page. In production, the list of who holds the four
    ready-made roles the phase widened, asked for since 2026-12-22 and not recorded.
  - *Still owed from before.* P3's criterion 15, with one exported comparison opened in Microsoft Excel itself; P2's 8,
    the contention run on staging, and 15; and Phase 1's 9. The order register's file waits for Excel too (criterion
    13): one of 942 rows opened in LibreOffice 24.2 with its Arabic, its amounts as numbers and its days as dates.
  - *Rollback* (RK-30): this entry comes with tests and documents alone, so a revert changes nothing that runs.
- **P5 re-detailed** (2026-12-25). Phase 5, goods receipts, supplier returns, opening balances, stock adjustments and
  the stock ledger behind them, is re-detailed in [administration-module-phase-5.md](administration-module-phase-5.md),
  as §18 and §21 ask, under the owner's adoption of every recommended default (§16.12) and their word to start it, «أه
  كمل». Its drift check read `main` at `98809ba34`. It plans nineteen code pull requests, P5.1 to P5.12, with P5.3 in
  two parts, and P5.W1 to P5.W6, after a decision record of the ledger, ADR-050, which is merged before the first of
  them. It raised nine business questions, P5Q-1 to P5Q-9; each is built as a working default, its own recommendation.
  The owner is told of all nine as the re-detail merges and again at the close, and no store starts before three of them
  are answered: whether stock adjustments ship in this phase (§18.1 A11, which §16.12 never logged), how goods that came
  before it are received, and when a store starts. The last slice, P5.12, holds that in code: until it is merged no
  ready-made role can start a store. The details the adopted defaults leave open are settled in its §1.2, each with the
  rejected reading, its reason and the cost of changing it later; four depart from the adopted words or from §6.5:
  nobody is sent a digest of what is below its minimum (OD-61 A), a cancelled adjustment is not printed (OD-58 (i)), the
  affairs manager's role gets the opening balance's key too (OD-78 A), and whoever writes an opening sees its costs
  (OD-73 A).
  - *The design review*, Full preset, on 2026-12-24 and 2026-12-25, had two rounds and a second run of its last stage:
    122 findings, no Blocker; one was dropped, since it asked for this entry and the row of §16.12, and every other that
    was valid is fixed, none contested or left open (the re-detail's §18).
  - *Departures from the plan of record*, each with its rejected alternative in the re-detail's §1.3 or §1.5: an entry
    error on an order that was ended short leaves it closed and gives the quantity back to the requests; a quantity
    given back to a closed request does not reopen it, and its requester is told that a new one is needed; a document's
    store is chosen once; a create carries no key against a second press; what corrects a posted document ships before
    what posts it; the two keys that start a store join the ready-made roles in a slice of their own; low stock is a
    filter of the stock list, not a report; the lists' files are taken from the lists' own routes; no nightly check runs
    before P9; and the daily sweeps of the three documents that wait on a chain share one body.
  - *Corrections to the frozen text.* P5 reads these as shown, and the re-detail cites them as C1 to C32; the design
    files are not edited:
    - C1: §4.3.2, §4.3.3, §5.7 and §18.2 write the events of a posted receipt and return reliably; they are in-process,
      as §8.2's catalog says, since nothing listens, so PC-1 is not needed.
    - C2: §5.6, §8.2 and §10.2 let a remainder cancel that leaves nothing to come close the order; it is refused, and
      names the cancel or the short-close.
    - C3: §5.12 tests `notReceived` first; "nothing is to come on any line" is tested before it.
    - C4: P4's plan puts "nothing was ever received" in the cancel's own write; it is asked of the receipts inside the
      act's transaction.
    - C5: §5.4's race-free close needs every request an order still held something of to be written, one that gets
      nothing back too.
    - C6 and C7: §13.4, §14.5 and §18.3 make low stock a report, and take the lists' files from `/reports`; it is the
      stock list filtered, and each list's file has its own route.
    - C8: §11.2 and §11.4 give a receipt's files two categories; each document has one.
    - C9: §2.6 gives an opening a `source` and prints its as-of date; it has neither, since OD-68 B loads no file and an
      opening has no paper.
    - C10: §4.3.2 and §7.10 show a unit price on the keeper's list to whoever may see the order; it shows none.
    - C11: §2.4.2's `MOVEMENT_LEGS` holds fourteen kinds; the code's holds the six P5 writes.
    - C12: §2.4.1, §2.4.3, §2.4.4 and §4.3.2 give a movement `counterpartWarehouseId`, a balance `inTransitQty`, and a
      frozen row its refusal; P7 adds all three.
    - C13: §2.4.4 ensures the balance rows by an upsert; those that exist are read, and only the missing are inserted.
    - C14: §9.3 signals a request only when a receipt closes it; each request of the order is signaled whenever the
      order's status changes.
    - C15: §6.6's pair for an opening has no id; it is `OB1`.
    - C16: §2.5's and §2.6's fields and indexes gain or lose the ones the re-detail's §6 names, each with its reader.
    - C17: §4.3.7 lets the engine's audit row stay for a decision that never landed; the module writes that row itself,
      after its commit.
    - C18: §2.1, §2.6 and §15.3.3 keep `signatories` on a store's paper; each name is a field beside its id, and the
      named keeper's employee id brings the documents into HR's census.
    - C19: §20's ADR-039 is ADR-050.
    - C20: §18.2's `go_live_runs` is not built (OD-68 B).
    - C21: §18.1 A3 ships notices with each approval type; those of adjustments ship in P5.11, before a chain is set.
    - C22: §2.4.4's `{ have, asked }` is a detail's `field`, `code` and `message`, as the API's details are.
    - C23: §14.9's cap of 50,000 rows and the receiving list's required range are left out, as on the orders' file.
    - C24: §11.4 rules out an authorizer that knows the status; the four documents have one, as P4's order has.
    - C25: §3.6's graph gains the arrow from `warehouses/stock` to the orders, for what is on order.
    - C26: §11.2 and §15.3.6 split `administration-signed-papers`; OD-77 A keeps both kinds for ever, so it is not
      split.
    - C27: §17's RK-33 answers a slow posting with a series per branch; the legs go in one `bulkWrite` first.
    - C28: P4's plan makes a request's remainder cancel one write; it is a transaction, since it may close the request.
    - C29: §2.4.8 puts right a balance that disagrees with its movements by an adjustment; an adjustment moves both
      alike, so an operator's command does it, once the owner approves.
    - C30: §4.3.2 and §7.10 read an order's receipts under the order's `.view`; `.approve` reads them too, as it reads
      the order.
    - C31: §4.3.2 says that an adjustment never corrects a receipt; it does where nothing else can, for goods that came
      on an order since ended short.
    - C32: P4's plan has a receipts' refusal take the place of the tick «لم يصل من المورد شيء مما سيُلغى.»; the tick
      stays, since goods with no receipt yet are known to the reader alone.
  - *Pins that moved.* §16.12's one new row moves every later line of this file by one, and this entry moves what
    follows it. The pins that other documents hold into those lines are left as they are, for the next change of each
    file.
- **P5.1 built** (2026-12-25). The stock ledger, as the P5 re-detail's §6.1, §6.2 and §7.6 and ADR-050 say: the
  movements, the balances, the one function that writes both, the lint block and the specs that keep its door, the
  first movement's mark on an item, and what the four documents share (the machine of a document that posts once, the
  counters of a document's lines, a counter's `ensure` that writes only when there is something to raise). No route, no
  key and no screen: nothing posts before P5.3b. Where the code had to choose, or does other than the re-detail says:
  - *A refusal is explained inside the transaction,* not after it was undone (§7.6, corrected there). The rows are read
    on the posting's own session, and what the posting had moved so far is taken off them first. So every short line,
    and every item that had moved already, is judged from the stock as it stood before the document, and a short line is
    named with what the lines before it left, as `shortLines` will answer for an adjustment before it is posted. No
    second read can find another stock.
  - *A line that hands over what its kind does not keep is stopped as a bug of ours:* a cost on a return, an adjustment
    or a write-off, a reason on a receipt or an opening, or a cost without its currency (§6.1; ADR-050 decision 9). A
    movement cannot be put right after.
  - *A line of a unit that changed is refused too when it moves nothing,* as a receipt's of a service: its receipt would
    keep the old unit's word. The store alone is not asked for such a line (§7.6, step 2).
  - *The two owners' functions answer rows that are missing by leaving them out;* the ledger answers 404. Neither can
    happen from a screen, since items and stores are never deleted.
  - *An item that first moves in two stores by one posting is raised once,* since all items are written in one write. An
    edit needs only that the version moved.
  - *`shortLines` is not exported from the folder yet:* the adjustment that asks it comes with P5.3b.
  - *The races between a posting and an edit of its item,* of its unit and of whether it is stocked, are held here at
    the ledger, with the edit made through its route between the rows and the transaction. The documents' own hooks come
    with each of them (§12.2).
  - *A file §13 does not give this slice:* `procurement/purchase-requests/purchase-request-progress.ts`, whose private
    `everyLineHolds` is now the shared one of `shared/line-moves.ts`, with the same filter.
  - *Rollback* (RK-30): revert the change. The two collections stay, empty, and nothing reads them. Once a document has
    posted, the ledger is not reverted (§15).
- **P5.2 built** (2026-12-25). What the stores hold, read, as the P5 re-detail's §4.1, §6.12, §7.5, §7.14 and §9.1 say:
  the key `administrationStock.view` with its page and its four roles; the balances with their two levels and what is on
  order; the movements with the totals of one item; the topic `administration.stock` and the one function that signals
  it; "holds stock" for a store that retires, asked after every document that names it; and, once an item has moved, its
  unit and whether it is a stock item no longer change. The lists are empty until P5.3b posts. Where the code had to
  choose, or does other than the re-detail says:
  - *A unit's topic and its writes read the stock again too, and so do an order's* (§10, corrected there): a row of the
    stock names the unit, as an item's row does, and says what orders are still to bring.
  - *The two levels leave out a retired item and a retired store* (§7.14, corrected there): they are read for what to buy
    again, and neither takes any more. The list without a level still shows them.
  - *A pair that nothing is coming for reads 0 with a level,* and null for a reader whose key of the orders reaches no
    branch: the first says that nothing is on its way on the orders they see, the second that they are not told.
  - *The movements have an index of their own time,* `ix_at` (§6.10, corrected there): the list is bounded by its days,
    and no other index of the ledger bounds them for a reader of the whole company.
  - *Whether a movement's document opens* is judged from the keys that open each of the four documents, of which three
    documents' are not declared yet. `administration.module.spec.ts` lists those, so each slice that declares one takes
    it off the list.
  - *The two reads run on a real database only* (§12.1, corrected there): a mocked aggregation would prove its own
    words. The unit specs hold whose scope each is given and what a reader is not told.
  - *Files §13 does not give this slice:* `purchase-orders/purchase-order-to-come.ts`, what is on order under the
    reader's own scope; `shared/branch-scope.ts`, `purchase-order-readers.ts` and `purchase-order.service.ts`, whose
    test of the branches a reader's key finds is now shared; `stock-balance.data.ts` and `stock-movement.repository.ts`,
    what the holds, the locks and the totals ask of the ledger.
  - *Rollback* (RK-30): revert the change. Nothing is written by it but two indexes, `ix_delivery_receipt` and `ix_at`,
    which stay, and the key in four managed roles, which the next boot takes back. Once a store holds stock this slice
    is not reverted: it keeps such a store from retiring (§15).
- **P5.3a built** (2026-12-25). The stock adjustment as a draft, as the P5 re-detail's §4.1 to §4.4, §6.7, §7.3 and §9.1
  say: written on one store, changed, given its evidence and cancelled; its register and its record, which says beside
  each line that takes stock out what the store holds now; the keys `administrationStockAdjustment.view` and `.create`,
  their page and three roles; the stores a writer may file on, and the item list filtered to stock items; the topic; the
  store it holds from retiring; and the list of a draft's files, moved from the purchase request to
  `shared/attachments.ts`, over a host that each document gives. Nothing is submitted and nothing moves stock before
  P5.3b. Where the code had to choose, or does other than the re-detail says:
  - *The collection has every field of §6.7 at once,* the approval's, the posting's and the signed copy's among them, so
    P5.3b adds no field to a document already written.
  - *After draft nobody writes a file of it.* The signed copy is P5.3b's, and so is the rest of §4.3's rule for it: an
    upload once the document has a paper, and a signed copy that may not be taken from a draft still naming it.
  - *An edit asks the store again,* as a create does (§4.4), and copies its name afresh. The department waits for the
    submission (§6.7).
  - *A department's grant writes on no store.* It reads its branch, and no write check takes it to reach one (OD-10,
    *department* (i)): its create is a 403, its record offers every act `outOfReach`, and its list of stores is empty.
  - *Files §13 did not give this slice,* added there: `shared/evidence.ts`, the one category; the warehouse's snapshots
    and repository, which name the store a document is filed on and the stores in use; `stock-balance.data.ts`, what is on
    hand of several items; and `shared/file-link.ts`, where the shape of a listed file now lives for every document.
  - *A file refused because the draft ended while it was sent* is answered as the ended draft, a 422, and no longer as a
    missing key, a 403. The purchase request's files gain it too, since the list is one now.
  - *Rollback* (RK-30): revert the change. The drafts stay in a collection that nothing reads, and hold no number and no
    stock; their files stay in Files, and the two keys leave the managed roles at the next boot.
- **P5.3b built** (2026-12-25). The stock adjustment from its submission on, as the P5 re-detail's §4.1 to §4.4, §7.3,
  §7.6 and §9.1 say: numbered and sent to the chain of its store's department, or of its branch where the store names none;
  decided step by step, with A1 and B1 on a decision and A1 on a return; returned, rejected or cancelled; posted by the
  approval that settles the chain, in the transaction that writes it; its signed copy; the list of what awaits a
  decision; the key `administrationStockAdjustment.approve` and the approval type `administration.stockAdjustment`; five
  events, of which `administration.item.belowMin` is the ledger's. Where the code had to choose, or does other than the
  re-detail says:
  - *A line that cannot post is refused at the submission already* (§4.4, corrected there): an item that is no longer a
    stock item, and a store retired since. Too little stock is no such reason: more may come while it waits, so it is
    asked at the last approval alone. A unit that was changed since the line was written is refused at both
    (§4.4, corrected there), and the record says it beside the line while the adjustment waits.
  - *A quantity stands in the unit its writer was shown* (§4.4, corrected there). A line that is kept keeps its unit
    whatever the item's became, and each line sent names the unit it was written in; a form that was open while the unit
    changed cannot turn 40 pieces into 40 boxes. `itemCopyOf` says which stands, for the opening's lines too.
  - *A last approval is told that the store is short only while the adjustment still waits.* When two approve at once,
    the first one's posting may be what took the stock, and the second is then told that it is posted.
  - *Evidence that Files no longer gives does not count* (§4.4, corrected there), as a file found infected does not.
  - *`postedAt` is the posting's instant,* the movements' `at`, and not that of the step beside it. The two are
    milliseconds apart, and what an adjustment says is what the ledger says.
  - *A signed copy filed while it waits raises the version,* so an approver who read the record before it came reads it
    again first.
  - *Only the step that waits is asked for an approver at the submission,* as an order's. A later step held by nobody
    but whoever wrote it is met when it is reached: another is given the key, or the adjustment is cancelled.
  - *An adjustment whose department left the branch while it waited* is neither decided nor returned (`copyMoved`), and
    may be cancelled.
  - *A draft that is cancelled is no event,* one returned for amendment among them; one that waits is.
  - *No chain is made by the system.* Every submission is refused `noChain` until one is set, which §15 of the re-detail
    does before the first store starts, and after the storekeeper's role has left whoever must not write yet.
  - *Files §13 did not give this slice,* added there: the ledger's own `stock-events.ts`, `stock-posting.ts`,
    `stock-balance.data.ts` and `index.ts`, for what a posting announces and what a store is short of; and the
    warehouse's snapshots, which name its keeper.
  - *Rollback* (RK-30): revert the change while nothing is posted. What waits for a decision holds no stock, stays as it
    is, and may still be cancelled by P5.3a's route; the chain set on `/system/approvals` stays, unused; the key leaves
    the managed role at the next boot. Once an adjustment is posted the ledger keeps what it moved, and the slice is
    changed forward and not reverted.
- **P5.W1a built** (2026-12-25). What the stores hold and every movement have their pages, as the P5 re-detail's §9.2,
  §9.4 and §13.2 say, with the navigation row «المخزون», the home page's tile, the card «الرصيد في المخازن» on an item's
  page, and the refusal of a locked kind beside its box. No route, key or contract of the API changes. Where the code
  had to choose, or does other than the re-detail says:
  - *P5.W1 is built in three pull requests* (§3 of the re-detail, corrected there): the stock, which only reads; then
    the adjustments' register, record and acts; then their editor. The phase then has twenty-one pull requests of code.
    The acts come before the editor, so that no draft begins on a screen that no screen can submit or decide.
  - *That the balance leaves out what was issued on paper* (P5Q-9) is said above the filters, not under the title: the
    title of a page carries no second line in this module. It says also that a stock adjustment may record it, or the
    sentence would deny a balance that one has put right. The card on an item's page says it too, since a balance is
    read there without the stock's page (P5-R8).
  - *The level is «بلغ الحد الأدنى»,* the word of a row's own mark and of IT's store: an item at its minimum is low, and
    is not under it.
  - *The item is searched for, not picked, over the balances:* the search box reads its code and its name, and one item
    alone comes from the address, as a chip that can be taken off; no page writes one yet. The movements, whose search
    box reads the document's number, pick theirs in a box.
  - *A filter by store or by item finds retired ones too,* each marked, since what moved in one stays in the lists. The
    pickers of a form still offer the active alone.
  - *The movements keep neither their days nor their item for the next visit:* they open on the last 30 days, today
    among them. A balance's row whose item has not moved in those days brings days of its own, from its last movement
    on, or it would open on an empty list. A date typed at the keyboard changes the list once its year is whole.
  - *A document's number is text until its record has a page,* even for a reader whose key opens it: the API says who
    may open it, and the pages come with P5.W1b and the slices after it.
  - *One item's totals stand over its movements,* a figure for each of the six kinds, over every page. Without an item
    there are none, for the quantities of two items do not add up. They leave the table two rows on a window of 1280 by
    720, and the frame then scrolls.
  - *The card on an item's page is drawn for a stock item alone,* and under the stock's key alone: a service never
    enters a store, and an empty card would say that it may. Its rows open the movements, as the stock's own do.
  - *The box of an item's kind stays open* until Save is refused, as the unit's does: the form is not told of a
    movement.
  - *Lifted:* `LinkChip.tsx`, from the orders' register, whose drawing does not change. The store filter of a list's bar
    is one hook in `WarehousePicker.tsx`, for the lists of P5.W1b and after.
  - *Rollback* (RK-30): revert the change. The navigation row stays in the menu, and opens nothing, until it is back.
- **P5.W1b built** (2026-12-25). The stock adjustments have their register «التسويات المخزنية», their record with its
  evidence and its four acts, and their place in the page of what awaits a decision, as the P5 re-detail's §9.2, §9.4
  and §13.2 say, with the navigation row, the home page's tile and the count of those awaiting a decision. No route, key
  or contract of the API changes. Where the code had to choose, or does other than the re-detail says:
  - *No screen begins an adjustment, or edits one.* The register has no button for a new one, and the record draws
    nothing for the edit that the server already offers: both come with the editor, P5.W1c, which merges right after.
    Until then the register is an empty list for whoever holds its key.
  - *Nor does the record say anything of a signed copy,* which the server offers and answers too. Its paper comes with
    P5.W6.
  - *The branch's column asks the key of its own list:* the register's `.view`, and `.approve` for what awaits a
    decision. The two may reach differently.
  - *What the store holds now stands beside each line that takes stock out,* while the adjustment is a draft or waits. A
    line is marked short by the rule the posting has: an item's lines are taken in their order, each after those before
    it.
  - *A line whose item changed its unit since says so,* with the new one, under its unit on the record and under its
    quantity where the last approval says what it moves: nothing posts it until it is written again (§4.4, as P5.3b
    corrected it).
  - *A refusal names a line by its item,* since the record numbers none.
  - *A decision that no answer came to is not sent again on the same reading,* for the last approval moves stock and no
    act takes it back: the confirm waits until the record is read again, also when the window was closed in between.
  - *A movement of an adjustment now opens it,* for whoever the API says may open it. The numbers of the other
    documents stay text until their records have their pages.
  - *The sentence on a missing approval chain names the branch too* (§9.4 of the re-detail, corrected there). It is
    every document's: the adjustments of a store that names no department are approved by its branch's chain, or by the
    company's where the branch has none.
  - *What awaits a decision goes back to the last page there is* once the last row of its last page is decided: it said
    before that nothing waits, while the pages before it still held some. All three documents' lists do.
  - *Lifted:* `DocumentAttachments.tsx`, from the purchase request's card of files, whose drawing does not change. The
    request keeps a thin card of its own over it. `DayBox.tsx`, one day of a filter's period, from the movements, so
    that a date typed at the keyboard changes the register once its year is whole there too, and the registers of the
    requests and the orders, which read the server four times for one date, with it. And
    `shared/lib/useBackToLastPage.ts`, from the executive pages, which work as before.
  - *Rollback* (RK-30): revert the change. The navigation row stays in the menu, and opens nothing, until it is back.
    What was submitted or posted meanwhile stays as the API keeps it.
- **P5.W1c built** (2026-12-26). An adjustment is written on screen, as the P5 re-detail's §9.4 and §13.2 say: one form
  for a new one and for a stored draft, on two pages with no navigation row, opened by the register's button and by the
  record's edit. With it the box that names a store offers those a writer may choose, and the item's box those that
  stores keep. No route, key or contract of the API changes. Where the code had to choose, or does other than the
  re-detail says:
  - *Another store keeps the lines,* for a line belongs to none; only what is on hand is asked again. Once stored, a
    draft keeps its store for good, so there it is text.
  - *What is on hand is said only as far as it is known.* It is the draft's own figure for an item it already takes out,
    else the stock's, under `administrationStock.view`. Where the stock answers no row the line says that none shows for
    the reader, never 0: the answer is the same for an item that never moved there and for a store the reader's stock
    key does not reach. A figure not read, or not to be read, is not mentioned.
  - *Too little on hand stops no save.* The line is marked by the rule the record has, and the sentence says that the
    last approval is refused while the stock stays as it is.
  - *A save asks for the store, and for each line's kind, item, quantity and reason.* The words of «أخرى» and the file
    of a write-off are asked for at the submission, as the server asks for them. The words box says so.
  - *A kind, its reason and the words are one value when two saves meet.* Taken apart, one side's kind could meet the
    other's reason, a pair that the server refuses without naming a box.
  - *A quantity stands in the unit it was written in.* Each line sends that unit (§4.4). Where the item is counted in
    another, changed since the draft was saved or picked anew, the box is empty and says what was written; so is one
    that two saves would lay beside the other's unit. An item refused for its unit is picked again, and what the item's
    box found before is dropped for that, so the old unit is not offered while the items are read anew.
  - *A refusal is found by the line that was sent,* not by its number, which another line may have once the answer comes.
    It is said until the reader changes what it names; a line taken off takes its refusal with it.
  - *One press, one draft.* A second press sends nothing while a save is out, nor once one was taken. The module's other
    editors rely on the button alone, which waits only once it is drawn again (done since: see below). A new
    adjustment whose save got no answer may be sent again, after a warning that it may be there already, with a link to
    the drafts.
  - *What the reader typed stays on the page* when the draft is submitted or cancelled elsewhere, or its branch goes out
    of reach, while the form is open: Save is held back with a word over it, and the red box says the status it has now
    or the reason, with a link to its record.
  - *A save answered after the reader left* says what became of it and takes them nowhere. The module's four other
    editors still take them to the record; theirs is a change of its own (done since: see below), with what is
    typed while a save is out, which all five let go once it is taken.
  - *A box that searches* (`ReferencePicker.tsx`) tells a search that could not be read from one that found nothing, on
    every form that has one: the list of the writable stores is read once, so the false sentence would have stayed.
  - *Rollback* (RK-30): revert the change. The drafts written meanwhile stay, and are submitted, decided or cancelled
    from their record.
- **P5.4 built** (2026-12-25). The opening balance of a store, as the P5 re-detail's §4.1 to §4.4, §6.6, §7.2, §7.7,
  §7.12 and §9.1 say: written on one store as it was counted, changed, given its evidence and cancelled; posted by
  somebody who neither wrote nor edited it (OB1), which takes its number and moves its stock in one transaction; its
  register and its record; the key `administrationStock.openBalance`, which counts at organization scope alone (OD-69 A)
  and is in no ready-made role until P5.12; its topic; the store its draft holds from retiring; and the stores and the
  items it is written of, opened to its key. P5Q-2, P5Q-8 and P5Q-9 are built on what the re-detail recommends, and wait
  for the owner's word. Where the code had to choose, or does other than the re-detail says:
  - *The list of who prepared it is written whole* by the edit's versioned write (§6.6, corrected there), and not by
    `$addToSet`: the write matches only the version that the list was read at. An edit that changes nothing the trail
    compares still makes its editor one of them; a file added or taken off does not.
  - *The posting asks no rule of an item or a store itself* (§7.7, corrected there). A retired item or store, an item no
    longer stocked, a unit that changed and an item that has moved are the ledger's to refuse, inside the transaction,
    in its own codes. The save asks what it may at once, and says `NOT_FIRST` in the ledger's own words.
  - *The status is written before the lines,* so of one draft posted twice the later is told that it is posted, and not
    that its items have moved.
  - *The key is asked before the store.* Whoever holds it for less than the company is refused with a 403 on any store,
    on file or not, and is offered none by `/warehouses/writable`.
  - *Whoever writes a draft may cancel it,* for no pair names a cancel.
  - *Each line sent names the unit it was counted in,* by the rule of an adjustment's (§4.4, corrected there): the item's
    own, or the one its line is stored in. Where an item's unit has changed since, the posting refuses the opening until
    that line is sent in the new one: nobody approves an opening, and nothing undoes one. The record says the item's unit
    beside such a line. An edit that sends no lines keeps them, and refreshes the items' names.
  - *The trail names a line's unit,* as an adjustment's does since P5.3b: a save that changes the unit alone leaves its
    row and its signal.
  - *The counted sheet opens to whoever reads the record* (§4.3). A cost written on it is seen there by a reader whom
    the record tells none.
  - *A filter's last day may not be 9999-12-31,* on any list of the module: the day after it, up to which a list reads,
    has five digits in its year, and the request ended in a 500. The contract refuses it now, as it does a day that is
    not one. A date that a document stores, as a quotation's last day, may still be it.
  - *Files §13 did not give this slice,* added there: `opening-balance-warehouse-hold.ts`, and the ledger's
    `stock-posting.ts` and `index.ts`. Its integration cases are two files of their own (§12.2, corrected there).
  - *Rollback* (RK-30): revert the change while nothing is posted. The drafts stay in a collection that nothing reads,
    and hold no number and no stock; their files stay in Files. No ready-made role loses a key, for none had this one.
    Once an opening is posted the ledger keeps what it moved, and the slice is changed forward and not reverted.
- **The module's editors after a late answer** (2026-12-26). The editors of a purchase request, an RFQ, a quotation and
  a purchase order have the adjustment's two rules: one press sends one save, and a save answered after the reader left
  says what became of it and takes them nowhere. The five share `components/editor-save.ts`. A late refusal, the
  adjustment's too, names the document where something does: its number, an RFQ draft's subject, else the RFQ and the
  supplier of a quotation or an order; and a line by its item, a quotation's by its number. After a save that got no
  answer, one that meets a newer version is «not confirmed». A new quotation is recorded though the reader left while
  its file went up; if the upload failed, nothing was, and it says so. What is typed while a save is out is still let go
  once it is taken. No API call and no string changes. *Rollback* (RK-30): revert the change.
- **P5.5 built** (2026-12-26). What a goods receipt will do to a purchase order and to the requests it buys for, as the
  P5 re-detail's §4.1 to §4.4, §6.8, §6.12 and §7.4 to §7.11 say: the one file that writes a received quantity; the
  close of an order by the receipt that completes it; its short-close, `POST /purchase-orders/:id/close`; the cancel of
  an issued order, for one that no receipt was ever posted on; the reopening after a receipt entered in error; the close
  of a request, by the end of its last order or by its own cancel of what is left; the two `.closed` events and the
  stamps; and `receiptStatus` on the register's filter and on a request's orders. No receipt exists before P5.6, so an
  order that nothing was received of behaves as P4 left it, and nobody can end one short yet. Where the code had to
  choose, or does other than the re-detail says:
  - *The act is `close`* on the record and in its route, as its key and its hook are named; the row of the machine keeps
    the design's `shortClose`.
  - *The question to the receipts is a registry of one reader,* the last that registers (§7.10), and not a list as the
    one beside it: two answers to "was a receipt ever posted?" could not be told apart. It fails when its reader fails,
    and is never read as "none".
  - *The cancel and the short-close ask that question after their own write,* in its transaction (§7.10, added there): an
    order that the last receipt closed meanwhile is said to be closed, whatever draft stands on it.
  - *A receipt already posted is named by the number of the latest,* one reversed since among them; and a draft by its
    store's code, whoever wrote it and its day, in one line, since the refusal's `message` is one string. The plan gives
    neither, and P5.6, which writes the answer, settles both.
  - *A receiving problem has its own list,* `ADMINISTRATION_PURCHASE_ORDER_RECEIVE_PROBLEMS` (§5, corrected there), for
    the order refuses the receipt; P5.6 joins its own to it.
  - *The settlement takes the instant of the act* (§7.11, corrected there), and the requests an order held apart from
    what goes back to them, so nothing that goes back can be left out unseen.
  - *A cancel of part of an order is offered only while more than one unit is to come* (§7.10, corrected there). P4
    counted what stays ordered, which beside the new refusal would offer an act that can only be refused.
  - *The whole of the give-back is here,* all of §7.9's table with the reopening, and tested; what calls it, its audit
    row and its signals are P5.7's (§12.3, corrected there).
  - *A request's cancel of what is left closes it where no order holds any of it,* so three cases of the requests' file
    and one of the RFQs' that gave a request an ordered quantity with no order behind it now say that an order holds it
    (§12.3, corrected there).
  - *`closedRequests` names a closed request while the order still holds something of it* (§6.12 there says "its
    requests"): one whose whole part went back has nothing on the order that could be ordered again.
  - *The requester's notice goes before the closed event,* as the other acts of the request send them.
  - *Files §13 did not give this slice,* added there: `purchase-order-desk.ts`, which reads the acts an order offers, an
    answer that now waits for the registry; and `shared/lifecycle.ts`, whose comment says that a row the system writes
    has an instant and nobody beside it.
  - *The web gains words and no act:* the dialogs that cancel an order say the two new refusals, and `draftReceipt` has
    its reason. The short-close has no button before P5.W5, whose words it needs are that slice's.
  - *Its integration cases are two files,* over one world (§12.2, corrected there): the acts that end an order, and what
    the receipts and the returns will move.
  - *Rollback* (RK-30; §15 there): revert the change while no receipt is posted. No order and no request can have closed
    before then, and the fields it adds are null or absent. Once one is posted, P4's cancel would give back to the
    requests what has arrived, so the slice is changed forward and not reverted.
- **P5.W2 built** (2026-12-26). The opening balance of a store, on screen, as the P5 re-detail's §9.2 to §9.4 and §13.2
  say: its register, opened from the stock's page and by no navigation row; its record, with the evidence, the posting
  and the cancel; and one form for a new one and for a stored draft. They stand on what P5.4 built: no route, key or
  contract of the API changes. Where the code had to choose, or does other than the re-detail says:
  - *Nobody fills in the count date.* An empty one is asked for like any box; a day put there by the page would pass for
    the day of the count. A day after today, on Cairo's calendar, is said beside the box before any save. A year that
    is not in four digits is said there once Save has asked for the day: typed as «26», it is the year 26 to the box,
    and the API would take one of three digits.
  - *An item stands on one line.* A second line of it is marked as soon as it is picked, and holds the save, which the
    server would refuse. The items offered are the stocked ones that are not retired, a third offer of the item's box
    (§9.4, corrected there).
  - *A changed unit empties the quantity and the cost together,* for both were said of the old one, and each says what
    it was. Save waits for the quantity alone: a cost may be left empty, for nobody may know it. The record and the
    posting's dialog say the same: the quantity is written again before the posting, and the cost if it is known. Where
    a save is refused for such a unit, the red box over the form names the item in the opening's own words, for the
    code's sentence speaks of an approval, and an opening has none.
  - *A Save that changes nothing sends nothing,* and goes back to the record with no word of "saved" (decided in the
    slice's review, 2026-12-27). A save of no change would be an edit all the same, and whoever pressed it could no
    longer post the opening. After a save that no answer came to, one is sent: that one may have landed, and the draft
    then holds what was put back on the form since.
  - *Two saves meet by item,* since an item stands on one line. One that both sides added stays on both cards, the
    second marked: which count is right is the writer's to say. A line that the writer put back, after a save of theirs
    that no answer came to had gone without it, stays: that save may be what took it off.
  - *A refusal that only an edit can answer says whose edit it is.* Whoever edits an opening can no longer post it, so
    the posting's dialog tells its reader to ask whoever wrote it, or to cancel it.
  - *The posting's dialog adds the quantities up unit by unit,* for the check against the counted sheet, and lists every
    line. No dialog says a cost, whoever reads it.
  - *A posting that no answer came to is not sent again until the record was read again,* also when its dialog was
    closed in between: nothing undoes one. A version that moved while the dialog stood open is said in it, and the press
    is not held: it goes with the version that the page now shows. Where the record lists the posting no more, posted or
    cancelled meanwhile or edited by this reader, the dialog says that instead, and the press is held.
  - *A refusal told once its form or its dialog is gone names the opening by its store* while it is a draft, for a draft
    has no number: a save's, the two acts', and that of a file to attach. A file to remove is named by its own label.
  - *The button of a new one is offered by the key alone.* Whoever holds the key for less than the company sees it, and
    the form then offers them no store (P5.4). Before P5.12 no ready-made role but the system administrator's holds the
    key.
  - *What the adjustment's screens had alone is shared now,* and nothing in them changes: the card of a line and its
    boxes, a figure in the unit it was written in, the red box over a form, the list of what a posting moves, and the
    save that forgets what the item's box found (§13.2, corrected there). One badge is there for an opening, a receipt
    and a return, whose statuses are the same.
  - *Rollback* (RK-30): revert the change. The drafts written meanwhile stay, and the API reads, posts and cancels them.
    What was posted stays in the ledger, and is put right by an adjustment.
- **P5.6a built** (2026-12-26). The goods receipt of a store as a draft, as the P5 re-detail's §4.1 to §4.4, §6.4, §6.12,
  §7.10 and §9.1 say: written on one order that was sent and one store it delivers to, changed, given its files and
  cancelled; its register and its record; the page `administration.goods-receipts` with its keys `.view`, in five
  ready-made roles, and `.create`, in none until P5.12; its number's counter, its topic, the category
  `administration-delivery-documents`, the store its draft holds from retiring, and its answer to the acts that end an
  order. It moves no stock and nothing of an order, and P5.8 posts it. P5.6 is two pull requests (§3, corrected there):
  what is due at a store, and the signal that refreshes it, are P5.6b. Where the code had to choose, or does other than
  the re-detail says:
  - *What P5.5 left open is settled* (§7.10, corrected there). An order that receipts were posted on is told the number
    of the last by `postedAt`, one reversed since among them; a draft is told by its store's code, whoever began it, by
    their Arabic name, and its Cairo day. A posted receipt with no number ends the act in a 500, and is never read as
    "none".
  - *From this slice a draft stops the buyer,* and nobody can write one but whoever holds every key, or a role made by
    hand. The words that the web has for it since P5.5 say to post it or to cancel it; no screen does either before
    P5.W3, and its cancel goes by the route. The dialog of an order's cancel that is refused for one closes in those
    words, with the store, the writer and the day, and no longer as an order that changed.
  - *A draft begun or cancelled signals its order too* (§10.1, added there), on the buyer's branch: it changes which acts
    the order's record offers, and whoever may end the order can be of another branch than the store's, or read no
    receipt.
  - *A draft may leave a refusal without its reason,* and the posting asks for it (§6.4, corrected there): a line is
    saved as it is counted.
  - *A line copies the order's,* and not the item, at each save that sends it: what came is held against what was
    ordered. Where the item is counted in another unit since, the record says so beside the line, as the other two
    documents' do, and only the posting refuses it.
  - *A store that none of the order's lines goes to is refused before the caller's reach over it is asked,* a 422 before
    the 403, as §4.2's table has it. It is asked of the store itself, since with no line sent the orders' own rule has
    nothing to judge.
  - *An order out of reach is answered as one that does not exist,* and the top bar's branch is asked of the store
    alone: judged on the order as well, its 400 could hardly be met.
  - *An edit that sends no lines asks whether the order still receives,* and judges no stored line again: the record says
    what is to come of each now, and the posting judges them all.
  - *The same note's receipts are looked for over the whole company* (§6.12, corrected there), and one that the reader may
    not open is told by its number and status alone.
  - *Once a receipt has ended its record says nothing of its order as it stands,* nor of other receipts: it is what was.
  - *No price on any read* (§9.3, corrected there). The order's price of each line is stored from the first save, and
    P5.8 adds the field with the rule of who sees it.
  - *`shared/link-write.ts` and `shared/snapshot-schemas.ts` are lifted* from the openings, the adjustments and the
    orders, whose behaviour does not change: the one write of a listed file, and the schemas of a copied store and of a
    name. The order as a draft meets it is read in `purchase-order-receiving.ts`, beside what the posting moves of it.
  - *Rollback* (RK-30; §15 there): revert the change while no receipt is posted. The drafts stay in a collection that
    nothing reads, hold no number and no stock, and stop no order any more; their files stay in Files. Once one is
    posted the orders would hear that nothing was received, so the slice is changed forward and not reverted.
- **P5.6b built** (2026-12-27). What is due at a store, as the P5 re-detail's §4.1, §6.12, §9.3 and §10.1 say:
  `GET /goods-receipts/receivable`, the lines still to come of the issued orders, by order and store, for whoever holds
  `administrationGoodsReceipt.create` over the store's branch; and the signal that the issue, the cut, the short-close
  and the cancel of an order send to each branch its goods were to go to. P5.6 is whole with it, and P5.W3 shows it.
  Where the code had to choose, or does other than the re-detail says:
  - *It lists what a create would take* (§4.1, corrected there): the lines that go to a branch the key reaches whole,
    under the top bar's choice. A key held over a department is shown nothing, for its create is refused there.
  - *The reach is asked twice,* of the orders and of each of their lines, since one order may bring goods to stores of
    several branches. `branchScopeMatchOn` in `shared/branch-scope.ts` asks the shared rule of another field than
    `branchId`, in each alternative of a reach too; `twoBranchScopeMatch` still waits for P7.
  - *A search finds a group, and the group is shown whole:* by the start of the order's number, or any part of the code
    or the name that an item has now. A line names its item as the order does.
  - *A retired item's line stays listed,* and is found by a search: its goods are still ordered. Only a receipt that
    accepts units of it is refused (OD-70 A; §4.4 there).
  - *`mayPost` speaks of pair A2 alone.* It is false for whoever approved the order, and the rest of what a posting asks
    is P5.8's to judge.
  - *A draft holds nothing back:* what is to come is the same beside it, and its group names it.
  - *The stores hear only of what was due to them* (§10.1, corrected there). An approved order may be cut or cancelled
    before it is sent, and nothing is signalled of it then. `signalDeliveries` does not ask the status itself: P5.7
    corrects an order that had closed already, P5.8 closes one by a receipt, and each will call it as it is.
  - *A holder of `.create` without `.view` hears no signal,* for the topic asks `.view`; their list is read again when
    they come back to it. No ready-made role will hold the one without the other (§9.1 there).
  - *`deliveredTo` moved to `purchase-order-progress.ts`,* which loads the contracts alone. The audit file needs it now,
    and would have loaded the event bus from the events' file, or the people feature from the rules'.
  - *What it reads.* Measured on 607 orders, 103 of them issued: a reader of one branch gets `ix_delivery_receipt` and
    examines only the issued orders that go to its stores. A reader of the whole company names no branch and examines
    all 607, unless the top bar names one, or the filter an order or a supplier. Accepted while the orders are few.
    `receiptStatus`, the index's third key, is not asked: an issued order always has something to come.
  - *Rollback* (RK-30; §15 there): revert the change. It writes nothing; it reads and it signals.
- **P5.W3a built** (2026-12-27). The goods receipts on screen, but for their form, as the P5 re-detail's §9.2 to §9.4 and
  §13.2 say: what is due at the reader's stores, «بانتظار التوريد»; the register «أذون الاستلام»; and the record, with
  the supplier's papers and a draft's cancel. With them come the navigation row, the home page's tile, the count of what
  is due, and the link from a movement to the receipt that made it. They stand on what P5.6 built: no route, key or
  contract of the API changes. Where the code had to choose, or does other than the re-detail says:
  - *P5.W3 is two pull requests* (§3, corrected there). No screen begins a receipt or edits one before the form, P5.W3b,
    which merges right after. Until then the lines due have no «تسجيل الاستلام», the register says of an empty list only
    that there is none, and the record draws nothing for the edit that the server lists. The sentence above a draft says
    already that it can be edited; it loses those words if the form is held up by more than a day.
  - *No button posts a receipt, and none stands disabled in its place.* A draft says it instead, first of all and to
    every reader: nothing entered the store by it, the system does not post it yet, and its order cannot be cancelled
    while it stands. The buyer reads there why their order cannot be. P5.W4 takes the sentence out.
  - *Once its order takes no more goods, a draft says only that,* with the order's status, and to cancel it. The server
    lists the edit of such a draft all the same, and refuses it; P5.8, which opens those rules again, is to list it with
    its reason. A status that is null says nothing of the order.
  - *What the posting will ask for is marked on the line,* and refuses nothing: more accepted than is still to come now,
    goods refused with no reason, «أخرى» with no words, and an item counted in another unit since. What is still to come
    is a column of a draft alone, and one that is not known is a dash and never 0.
  - *A receipt out of the reader's reach is said, and not opened:* that the same note number stands on it, with its
    number where it has one, and with no writer, no day and no link. The sentence names both causes, the reader's
    permission and the branch chosen in the top bar, since the server narrows by both and does not say which it was.
  - *Whoever approved the order is told only that they may not post its receipt* (§9.4, corrected there), and not that
    they may write it: the ready-made role that approves orders holds no `.create`, and an order that has ended takes
    no receipt from anybody.
  - *The receipts' register goes back to its last page* from one past it, as the lines due do: choosing a branch in the
    top bar keeps the page's number. The module's other registers did not yet; they do since "Registers mended", below.
  - *The lines due say what was cancelled too* (§9.4, corrected there), under what was ordered, or the figures would not
    add up. A group's heading names no branch, and does not say that its reader approved the order: the record does.
  - *The order's number is text on both lists,* since whoever keeps a store holds no key of orders. The record links it
    for whoever may read orders.
  - *The order a link asks about is a chip,* and is not remembered. Where no row names it, its own record is asked, by
    whoever may read orders alone.
  - *The filters find what was retired:* a supplier, by the box of the orders' register, which draws what it drew; and
    any item, one that no store keeps among them.
  - *What is due is read again when its reader comes back to the page,* since a holder of `.create` without `.view`
    hears no signal; and so is a record, whose draft shows what is still to come.
  - *Three files that §13.2 did not name* (added there): `GoodsReceiptNotes.tsx`, what is said above a draft, which the
    form will say too; `OrderChip.tsx`; and `SupplierFilter.tsx`, lifted from the orders' register.
  - *A page remembers no filter that it says it leaves out.* `remembered-filters-coverage.spec.ts` checks it now, for
    every module: the order remembered on the receipts' register had passed it.
  - *What the buyer reads of a refused cancel stays* until P5.W4 makes it true: to post the draft or to cancel it.
  - *Rollback* (RK-30): revert the change. The drafts stay, and the API reads and cancels them; but one that stands
    still holds its order's cancel back, and no screen cancels it then.
- **P5.W3b built** (2026-12-27). The form that writes a goods receipt and edits its draft, as the P5 re-detail's §9.4
  and §13.2 say: one form on two pages with no navigation row, opened by «تسجيل الاستلام» on the lines due and by the
  record's edit. An empty register now sends whoever may write one to the lines due. P5.W3 is whole with it. No route,
  key or contract of the API changes. Where the code had to choose, or does other than the re-detail says:
  - *The cards are the order's lines,* as the server lists what is due, then what the draft holds of lines due there no
    more. None is added or taken off: one left empty did not come, and is not sent. A receipt with no line at all is
    saved, for a draft may wait for its count.
  - *What is accepted follows what was delivered until somebody types in its box.* From there on 0 is an answer, and an
    emptied box asks for a number; it follows again only once both boxes are empty, so no typed figure vanishes. What a
    stored draft says was accepted is somebody's own, and follows nothing.
  - *What is still to come is said only where it is known.* An order that ended, one delivered whole, and one of another
    branch than the top bar's are all read as nothing at all, so the card then says nothing of it, never 0, and no save
    is held for it. The form says of all of them alike that nothing on the order can be received for its warehouse now,
    in words of its own (`editor.emptyOrder`): those of the lines due speak of all the reader's warehouses, and the
    order may still bring goods to another of them.
  - *Save waits for the two counts alone.* More accepted than is still to come holds it only where the save sends the
    lines: whoever mends the note's number answers for no line of an older day, which the server does not judge either.
    Nor does it hold where the last reading of what is due failed, for its figures may be old: the server is asked.
  - *The reason is never chosen for the writer, and holds no save* (§9.4, corrected there): a draft may lack it, and the
    posting will ask for it. More delivered than is still to come is marked, and the mark names «زائد عن المطلوب». Once
    nothing is refused the reason's boxes go and keep their text, and none of it is sent.
  - *An edit sends what changed,* its lines whole once any of them differs, their order aside. A Save that changes
    nothing sends nothing, as an opening's (P5.W2).
  - *Two saves of a draft meet by the order's line.* What was delivered with what was accepted is one value, so that one
    side's accepted never ends above the other's delivered; the reason with its words is another. This writer's two
    counts, where they are kept, bring their reason over a line that refuses nothing on the other side, and their notes
    too over one taken off there. A reason given here to a line taken off there keeps its counts with it, for alone it
    would be of nothing. An accepted count that nobody typed still follows after it, unless it is what the draft holds
    now.
  - *A refusal is found by the order's line among those that were sent,* for its number there is not its card's. A count
    that nobody typed follows a newer reading by itself, and may be right again before its writer has looked: the red
    box over the form then still says why nothing was saved, until they type.
  - *A save refused for its order, its store or a retired item reads the receipts again too:* the figures that the form
    judged by are not those that the server did.
  - *A form that is open stays open.* A reading that brings nothing more, or fails, takes away nothing that was typed. A
    stored draft opens on its own lines where what is due cannot be read, and says over them that only those are shown.
  - *Once its order takes no more goods a draft cannot be saved,* and the form says so with the order's status. The
    server lists the edit of such a draft all the same, as P5.W3a found; P5.8 is to list it with its reason.
  - *Above the form stands what stands above the record,* by the same `GoodsReceiptNotes.tsx`, and its links open in a
    tab of their own, so that nothing typed is left. That the note's number is on another receipt is known of a stored
    draft alone, and said while its box holds the number that was read: no route answers for a number being typed. A new
    receipt hears of it on its record, right after its first save (§9.4, corrected there). The red box of a refused save
    stands over them, where an opening's stands under its note: a note that goes with a newer reading would otherwise
    take the box out of view, once it was brought there.
  - *«تسجيل الاستلام» needs both of the receipt's keys,* as the form's route does. Whoever holds `.create` alone reads
    what is due and has no button to a page that would refuse them.
  - *What the stock documents' forms share takes the receipt too* (§13.2, corrected there): the red box and the save
    that answers one press as they were, and the card of a line, which now may leave its bin out, where the lines are
    not the writer's to take off. `quotation-form.ts` exports its reading of a whole number.
  - *P5.W4 takes two sentences out:* `goodsReceipts.draftNote`, above a draft's record, and
    `goodsReceipts.editor.draftOnly`, above a new form. Both say that the system does not post a receipt yet.
  - *Rollback* (RK-30): revert the change. The drafts stay, the record shows them and cancels them, and the API edits
    them. With P5.W3a reverted too no screen cancels one, and a draft that stands holds its order's cancel back.
- **P5.7a built** (2026-12-27). The supplier return as a draft, as the P5 re-detail's §4.1 to §4.4, §6.5, §6.12, §7.9
  and §9.1 say: goods of a posted receipt given back to their supplier, or a line of it that was entered wrongly
  corrected; written on that receipt, changed, given its files and cancelled; its register and its record; the page
  `administration.supplier-returns` with its keys `.view`, in three ready-made roles, and `.create`, the storekeeper's;
  its number's counter, its topic and the store its draft holds from retiring. With it, what is left to return of a
  posted receipt, `GET /goods-receipts/returnable-lines`, and what a posted receipt's record says of its returns. It
  moves nothing. P5.7 is two pull requests (§3, corrected there): the posting is P5.7b, and comes before P5.8. Where the
  code had to choose, or does other than the re-detail says:
  - *Nobody can write one yet,* since no receipt can be posted before P5.8. The storekeeper's role has the key all the
    same: it starts no store, as the openings' and the receipts' would (§3 there).
  - *A receipt with nothing accepted stands as it was posted.* No line of it can be returned (`qty` is at least 1), so
    one that was refused whole, or that is wrong only in what it says came or was refused, is corrected by nothing.
    **A question for the owner,** with this default, which holds nothing back.
  - *A draft return says no price to anybody* (§9.3, corrected there), as a draft receipt's record says none. The price
    of each line is stored from the first save, copied from the receipt's. Once the return is posted its record says it
    to whoever's `administrationPurchaseOrder.view` reaches the order's branch.
  - *A posted receipt's record is filled here* (§6.12), which the re-detail gave to no slice: `movedStock`, what was
    returned of each line and what may still be, and its returns. It gains no price: that is P5.8's.
  - *A return that the reader may not open is named all the same,* by its number, its day and its reasons, without its
    id: what it took back is in the receipt's own lines.
  - *What is left stands on a draft return's lines too* (§6.12, added there), so that a refused line can be explained
    there: the returnable lines leave out a line with nothing left. It is what is left now, and this draft holds none
    of it back.
  - *The returnable lines of a receipt that is not posted are a 422,* `goodsReceiptId` · `notPosted`, the create's own
    words; of one with nothing left to return, an empty list (§4.1, corrected there). Four outcomes are named for what
    becomes of the quantity on the order: `comesAgain`, `reopensOrder`, `backToRequests`, `orderUnchanged`.
  - *Each of that read's two keys finds the receipt within its own reach.* A key of returns held over a department finds
    it there, and is refused at the create, which asks the whole branch.
  - *A receipt out of reach is answered as one that does not exist* (§4.2's 404), the branch chosen in the top bar
    included: a receipt says its own branch, so there is no other to refuse in a 400.
  - *A retired store or item refuses no draft.* What came in may go back. The ledger refuses the posting into a retired
    store, and only where a line moves stock.
  - *An edit that sends no lines judges none:* the posting judges them all.
  - *A draft return signals its own topic alone.* It holds nothing of its receipt or of its order, so neither has
    anything new to say.
  - *A line in the trail says which line it is of* (§10.2, added there): a return's the receipt's, and from here a
    receipt's the order's, which P5.6a left out. Both can hold two lines of one item, and an edit from one to the other
    left no row and told nobody.
  - *A receipt's record lists the act `return` before it has a screen* (P5.W4). The web draws the acts it has one for,
    `GOODS_RECEIPT_RECORD_ACTS`, and has words for those alone.
  - *Files §13 there did not name:* `supplier-return-warehouse-hold.ts` and `supplier-return-receipt-answer.ts`; the
    receipts' `goods-receipt-returning.ts`, through which a return reads its receipt, and `goods-receipt-returnable.ts`;
    `purchase-order-rules.ts` and the orders' `index.ts`, for what becomes of the quantity. `supplier-return-events.ts`
    is P5.7b's.
  - *Rollback* (RK-30; §15 there): revert the change while no return is posted, and not once P5.8 is merged. The drafts,
    if there are any, stay in a collection that nothing reads, and hold no number, no stock and no store any more;
    their files stay in Files.
- **Registers mended** (2026-12-27). Two faults of the module's lists, found in the reviews of P5.6 and P5.W3a. A search
  that held a NUL, U+2028 or U+2029 was answered 500, on every list of the module; and a list whose page was emptied
  under its reader said that it holds nothing, though earlier pages did. No route or key of the API changes, and a
  search with no control character finds what it found, or more. Where the code had to choose:
  - *A character that nobody looks for reads as a space.* MongoDB refuses the three in a pattern: the driver a NUL, and
    the server the two separators, which JavaScript hands it as an escape that it does not know. The other control
    characters failed nothing, and are read alike: a tab or a line break was already passed over in an Arabic name, by
    its folded key, and in a Latin one it found only a name stored with the same. A run of them is one space, before the
    trim and the bound, so a search of nothing else is no search, and what was typed around it stays as it was typed.
  - *A space of a search matches any gap of the stored text,* a run of blanks and control characters (`escapeRegExp` in
    the module's `shared/master-data.ts`). A name or an RFQ's subject may hold a tab, pasted from two cells of a sheet,
    and would no longer be found by its own text. A Latin name or a subject stored with either separator is found by its
    parts alone: a search that held one failed before, and JavaScript hands MongoDB no pattern that it can match one by.
  - *The search is written once,* `administrationSearch` in the contracts, with its bound as its argument: 100 for the
    people and the purchase requests and 200 for the others, as before. Every search of the module is that one, the
    pickers' among them, and `administration-search.spec.ts` holds a schema to come to it. No other text of a query
    reaches a pattern.
  - *Other modules' searches are as they were,* HR's register of people too, which the module's picker asks with a
    search already read this way. The same three characters fail there, and wait for their own change.
  - *Every paged list of the module goes back to its last page* once its page's own answer is in and is empty, as the
    awaiting-decision lists did (P5.W1b) and the receipts' two (P5.W3a): what waits to be bought, the purchase
    requests, the RFQs, the orders, the stock, its movements, its adjustments, the opening balances, the items, the
    suppliers, the warehouses, and the units and categories, each tab by its own list. The address is replaced, so that
    Back does not lead to the emptied page. The answer of another page, kept while this one is read, calls no list empty,
    nor does its own from an earlier visit while it is read again: the list is loading. Only the first page, which has
    none before it, keeps its empty words while it is read again.
  - *Two lists keep their page to themselves, and go back alike:* the RFQ editor's dialog of lines still to be bought,
    and the stores on an item's page. The first is emptied as its page is; the second hardly ever, for a store that an
    item entered leaves that list only with its reader's reach, but one rule for all is one that a new list can be held
    to: `paged-lists.spec.ts` reads every file of the module that draws a pager.
  - *What waits to be bought is counted in requests,* as the server pages it, and not in the lines that the table shows.
  - *A list that asks nothing is not empty.* The warehouses wait for the branches of their filter, and one that is no
    longer offered goes from the address by itself, with its page. The purchase requests wait for the names of the
    departments, and where those cannot be read their error stays in view, with its retry.
  - *Rollback* (RK-30): revert the change. Nothing is stored by it.
- **P5.11a built** (2026-12-27). What a stock adjustment tells, as the P5 re-detail's §11 says: seven templates, the
  scheduled task `administration.stockAdjustmentApprovals`, and its place on senior management's page, the desk
  `administration.stockAdjustment` with the figure `stockAdjustmentsAwaiting`. No screen of the module changes. It came
  ahead of its place, for it needs nothing of a receipt, and closes the gap of §1.5 C21 there. What a delivery tells is
  P5.11b, after P5.7 and P5.8 (§3, corrected there). Where the code had to choose, or does other than the re-detail
  says:
  - *One sweep for the three documents on a chain,* `shared/approval-sweep.ts`: what each one hands in is whom it waits
    on, its two sends and the words of its log. The requests and the orders moved onto it with their specs untouched;
    then one case of the requests' was made to tell the rungs left of a chain from the whole of it.
  - *Two English bodies say "the warehouse's balances",* and §11.1 is corrected there: they said "the store's", and a
    store is a warehouse in everything that a user reads.
  - *What became of it is told to whoever wrote it* (`createdBy`), as an order's buyer is, and not to a colleague who
    edited or submitted it for them.
  - *One that awaits its decision is told of to people, never to a key:* the engine names its approvers. A store with no
    department goes to its branch's chain, or to the company's. One whose department has left the branch tells nobody,
    and the sweep's log names it.
  - *Nobody can decide one of a store with no department:* while a department's rung is left on its chain, those who may
    step in over the whole company are told, and not those over its branch alone, for no act on that rung is theirs
    (found in review). Where that rung stands empty below the branch's, they are not told either, though they may act on
    the branch's: the rungs are counted from the first unsettled one, and the P2 plan accepts that limit (§1.2, item 24).
    A request and an order always have a department.
  - *An act tells after its audit row, and before its event.* A posting signals the stock first, and what it says of an
    item below its minimum comes last. An act's notice that could not be sent is not sent again, as those of P2 to P4
    are not. The next morning's reminder makes good the approvers'.
  - *An adjustment stopped twice at one rung in one day* is told of the second time only the next morning, as an order.
  - *The sweep has no index of its own.* It names no branch and walks the adjustments by `_id`, as the two before it do,
    keeping those that wait. `ix_branch_status_created` does not serve it (§6.10, corrected there). Accepted while the
    adjustments are few; each run's log line says how many it swept.
  - *Four scheduled tasks and not five.* The late deliveries' code is P5.11b's and its manifest entry P5.12's. A case
    checks that it is not there yet.
  - *A row on management's page hides nothing,* for an adjustment holds no amount: who wrote it, how many lines it has
    and its warehouse, to whoever opens the page. It names no department. Approving there posts it, and an approval that
    takes out more than there is, is refused there in words.
  - *A note beside an adjustment opens its record,* and reaches whom it waits on.
  - *On paper a long warehouse name is cut* as an order's supplier is, so that the row stays one line.
  - *The adjustment's signal re-reads management's page* for whoever holds `.view`, and the five-minute read for anyone
    else, as the order's.
  - *A page of «الإدارة العليا» left open over the deploy is reloaded once.* The older page does not know the new figure:
    where it shows Administrative Affairs' own, the next read of them ends on the error screen, whose button reloads.
    The orders' figure did the same. The guard against it is the page's owners' (row 29 of the findings below).
  - *Until a chain is set on `/system/approvals` nothing of this is sent:* no adjustment can be submitted (P5 re-detail
    §15).
  - *Still owed:* the fact that P5Q-2 asks for, before any store starts (given on 2026-12-28, §16.12). P5Q-1 and P5Q-9
    were answered on 2026-12-27 (§16.12), and the re-detail's §2 and §15 say so.
  - *Rollback* (RK-30): revert the change. The approvers find the adjustments on the awaiting page, as before. The
    templates stay seeded and nothing sends them; notices already sent stay, and their link opens nothing until the
    change is back.
- **P5.7b built** (2026-12-27). A supplier return posted, as the P5 re-detail's §7.7, §7.9 and §10 say:
  `POST /supplier-returns/:id/post`, under the one key that writes it. In one transaction it takes its number, raises
  what went back of its receipt's lines, gives the order the quantity back where §7.9 says so, an entry error's
  reopening and its requests' shares among it, and takes the goods out of the stock. After it, its row, `return`, the
  reopened order's own, the signals, and the event `administration.supplierReturn.posted`. It is the third document that
  moves stock. P5.8, whose receipts it needs, comes next. Where the code had to choose, or does other than the re-detail
  says:
  - *Nobody has one to post yet,* since no receipt is posted before P5.8. What the posting does is held by tests that
    write their receipts themselves.
  - *A second press hears that it is posted,* and never that its lines ask for too much. Its own twin may have taken the
    quantity between the reading of the return and that of its receipt, so before any refusal of the lines the return is
    read again and answers first (§7.7, added there). Inside the transaction the return is written before its receipt,
    which gives the same.
  - *What the receipt refuses is asked twice, by one rule:* before the transaction, and inside it when the write on the
    receipt matched nothing, on the transaction's own session. The later of two returns of one line is so told what is
    left of it as it then stands, and stays a draft without a number.
  - *Whoever wrote a return may post it.* No pair names it (OD-21 B, §7.12).
  - *Every line counts on the receipt and on the order,* also one that moved no stock when it came. The stock lets go of
    the others alone, each named by its place in the return.
  - *Whether the order got it back is said once for the return,* `gaveBack`, and not on each line (§10.2, corrected
    there): its lines all correct or none does. A line says which requests got it back only on an order ended short, and
    by their numbers.
  - *Who sees the price on a posted receipt or a posted return is one rule of the orders,* `seesOrderPrices`, which P5.8
    uses for its receipts.
  - *The names of the poster and of the store's keeper are stored and shown by no record.* They are for the paper
    (P5.9), which prints them as they were that day.
  - *The store's name and code on a return are its last save's,* and its posting does not read them again: §6.3 copies
    them on a draft, and the posting asks its store for its keeper alone.
  - *How a return posted by mistake is put right* is §7.2's, and nothing here undoes one. Where it gave the quantity
    back and the order is issued, a new receipt alone puts back both the order and the stock. Otherwise the goods enter
    by an adjustment, `entryCorrection`; a line that moved no stock is left as it stands.
  - *Left to P5.8a:* the whole chain of a line typed wrongly on an order since ended short, from the receipt to the
    adjustment, through the routes. It needs a receipt posted by its own route. The return's own step of it is here.
  - *Files §13 there did not name:* the orders' `purchase-order-readers.ts`, for what a posting waits for and who sees
    a price, `purchase-order-audit.ts`, for what is told of the order after the commit, and `purchase-order-receiving.ts`,
    which also answers with the order as it stood and with the order's line of each share; and the receipts'
    `goods-receipt-returning.ts` and `index.ts`.
  - *Rollback* (RK-30; §15 there): revert the change while no return is posted, and not once P5.8 is merged. Until then
    no return can be posted, so nothing is left behind.
- **P5.8a built** (2026-12-27). A goods receipt posted, as the P5 re-detail's §7.7, §7.8, §7.12, §9.3 and §10 say:
  `POST /goods-receipts/:id/post`, under the one key that writes it. In one transaction it takes its number, raises what
  its order received, closes the order once nothing more is to come and with it the requests that nothing is left of,
  and brings what was accepted into the stock at the order's price. After it, its row, `receive`, the rows of what it
  closed, the signals, and the event `administration.goodsReceipt.posted` ahead of those of the closes. It is the fourth
  document that moves stock, and the last of P5. P5.8 is two pull requests (§3, corrected there): the receipts of an
  order are P5.8b. Where the code had to choose, or does other than the re-detail says:
  - *Whoever approved the order never posts its receipt,* pair A2, in whichever round it was, and by an override too.
    They are told so before anything that the order or the draft refuses. Whoever sent the order back has approved
    nothing, and may.
  - *Everything that the order and the draft refuse is told in one answer:* first the order's part, each line at its
    place, then what the draft lacks, a line, a reason or the words of another. So the orders' `receivingRefusal` gives
    its details apart, `receivingProblems`, and a save still answers with them alone. What the ledger refuses, a retired
    item or store or a unit that changed, is found inside the transaction and told by itself.
  - *An order that cannot be read is told as one that receives nothing,* 422 `purchaseOrderId` · `notReceivable`, where
    an edit says 404. No order is ever deleted, so either is a fault in the data.
  - *A second press hears that it is posted,* and never that its order is full: its own twin may have filled it. As for
    a return, the draft is read again before a refusal is thrown (§7.7, added there), and a draft's edit does so now
    too.
  - *The edit of a draft whose order takes no more goods is held as well,* `notReceivable`, which P5.W3a's entry and
    P5.W3b's asked of this slice (§4.4, corrected there). The record's button stands disabled with its reason, and the
    editor opened by its address says the same in place of its form. A note alone is refused as before; the draft still
    takes files, and its cancel lets it go. Of several reasons one is told: the reach, then the pair, then the order.
  - *The posting is offered of a draft whose own lines would be refused,* for the refusal names what each one lacks.
  - *Goods that were all refused are posted,* with a number. Nothing moves; the order's version rises all the same, so
    an end of the order that was judged before it is refused. From then on that order is closed, short, and not
    cancelled.
  - *A balance row is made ready for every line that accepted something,* of an item that no store keeps too, whose kind
    is asked only inside (§7.7, added there). It stays at nought, and no list shows it.
  - *The store's name and code on a receipt are its last save's,* as on a return, and the posting does not read them
    again.
  - *The prices came with the posting and not after it:* the first receipt posted says them, on its record alone, to
    whoever sees the orders of the branch that bought. No draft, row, signal, event or refusal says one. §10.2 had the
    trail say amounts; the receipt's rows say none (added there).
  - *A closed request's row names the order,* not the receipt (§10.2, corrected there): a requester may be able to read
    no receipt, and the order's own row names it.
  - *What closes an order by its goods is told to every branch that its lines name* (§10.1, corrected there), that of a
    line cut whole before among them, and so is a return that gives something back to an order that had ended, P5.7b's.
    A draft begun before the cut may stand there, held or let go on by the order, and its keeper opens no order. The
    orders' own acts still tell only the branches whose goods were due, as P5.6b built them: a draft that stands holds
    back both the cancel and the short-close.
  - *The names of the poster and of the store's keeper are stored and shown by no record,* as a return's are, until the
    paper (P5.9).
  - *The number's day and year are read before the transaction,* as an opening's are. A posting that runs over midnight
    keeps the day it began on. No case holds that one.
  - *Until P5.W4 no page posts.* The server lists the act and the page draws nothing for it, and a draft's page still
    says that the system does not post it yet. Of the web only words changed, and the edit that is held.
  - *The chain that P5.7b left* is held through the routes: a line typed for another on an order since ended short, the
    return, the adjustment that names the receipt, and what its requests still ask for
    (`administration-goods-receipt-corrections.spec.ts`).
  - *The tests are four files more,* by act (§12.2, corrected there). A receipt is posted by its routes wherever a case
    needs one, and written by hand only for what no route gives and in the files of the orders' own functions, where
    the routes would add ten seconds to one that is long already. Those are three now: the races of P5.5's
    `administration-order-receiving.spec.ts` have moved, case for case, to a file of their own,
    `administration-order-receiving-races.spec.ts`, for the one took over a minute. After every case the ledger is
    compared, over the whole database, with what the posted receipts and returns say of it.
  - *Files §13 there did not name:* the orders' `purchase-order-rules.ts`, for the details apart;
    `purchase-order-audit.ts` and `purchase-order-events.ts`, for what is told of the order and its requests after the
    commit; and their `index.ts`.
  - *Rollback* (RK-30; §15 there): revert the change while no receipt is posted and nothing that stands on it is merged.
    Once a receipt is posted it is not reverted, nor are P5.1, P5.2, P5.5 and P5.6. To stop receiving, the key is taken
    from whoever holds it; before P5.12 no ready-made role but the system administrator's does.
- **P5.8b built** (2026-12-27). The receipts of an order, as the P5 re-detail's §4.1, §6.12, §9.3 and §10.1 say. Under
  either key that reads an order, `GET /goods-receipts/of-order/:id` lists the drafts and the posted receipts that stand
  on it, the first begun first, each with the returns posted of it. With it, every posted return tells its order, and a
  draft receipt's record says of each line whether a store keeps its item. Nothing new is stored, and no page reads any
  of it before P5.W5 and P5.W4. P5.8 is whole. Where the code had to choose, or does other than the re-detail says:
  - *The order is found as its own record finds it,* through one function over the record's own read,
    `purchaseOrderWithin`: by either key, each within its reach and under the top bar's choice. Anywhere else the answer
    is the 404 of an order that does not exist. No key of receipts is asked, and whoever holds those alone is refused,
    403.
  - *A receipt out of reach says more here than elsewhere* (§6.12, added there): its number, its status, its store,
    whoever began it and its day, and only its id is null. Whoever reads an order is owed what became of it, and its
    lines name its stores already. The receipts' key opens a receipt, and the returns' own key a return.
  - *Whoever began a receipt is named, and its day is that of its posting,* or of its beginning while it is a draft. The
    re-detail said "writer and day" and no more, so this is a working default.
  - *No price is said,* not to a reader who sees the order's either.
  - *The answer is one plain list,* with no page and no query, for the order's page shows all of it in one card. The
    receipts, what went back of them and the names of their writers are asked for once each, however many there are.
  - *Every posted return tells its order,* one that gave nothing back among them (§10.1, corrected there; §1.5 C14):
    P5.7b told it only where a quantity came back, as design §9.3 says. The order's page names the returns of its
    receipts, and a buyer with no key of receipts or of returns may be in no other room that hears of one. Of a return
    that gave nothing back the order's signal goes alone: no row on the order, and nothing to the branches that its
    lines name or to its requests. For the same reason P5.W5 reads the list again on the order's topic, and not on the
    receipts' alone; the order's row in the web's registry has named the receipts since P5.6.
  - *`stockTracked` is said of the item as it is now,* also on a line that accepted nothing, and of an item that has
    retired. It is null where the item is no longer on file, and once the receipt has ended: of a posted one
    `movedStock` says what the posting did. P5.W4 asked for it, so that the dialog of §9.4 there says before the press
    what will be added. The posting asks the item again, inside its transaction.
  - *The tests are one file more,* `administration-goods-receipts-of-order.spec.ts` (§12.2, corrected there); what a
    draft says of its items is in `administration-goods-receipt-holds.spec.ts`. The receipts of
    `administration-order-closing.spec.ts` are now begun, posted and cancelled by the routes, so the one that is written
    by hand is left to the two files of the orders' own functions and to what no route gives.
  - *Files §13 there did not name:* the receipts' service, for `stockTracked`.
  - *Rollback* (RK-30; §15 there): revert the change while nothing that stands on it is merged. P5.W5 reads the list and
    P5.W4 `stockTracked`, and P5.W5 is itself never reverted while a receipt is posted. It stores nothing, so nothing is
    left behind.
- **P5.W5a built** (2026-12-27). What has arrived of a purchase order, on screen, as the P5 re-detail's §9.4 and §13.2
  say: its supply and its lateness on the record and in the register, what was received of each line and what is still
  to come, how it closed, and the card «أذون الاستلام» with the returns of each receipt; beside the orders of a purchase
  request, what has arrived of each, and the day the request closed; and why a closed order's signed copy stays. It
  reads what P5.8b built (`GET /goods-receipts/of-order/:id`): no route, key or contract of the API changes, and no page
  is new. Where the code had to choose, or does other than the re-detail says:
  - *P5.W5 was built in two parts and merged as one pull request* (§3, corrected there): what has arrived, then how an
    order ends. No screen posts a receipt before P5.W4.
  - *The supply is said of an order that is issued or closed,* and of no other. The server keeps `notReceived` on one
    that was never sent, where it would read as goods still awaited. One rule decides it (`showsSupply`) for the fact,
    the card and its read, the register's cell and the request's row.
  - *The register's filter answers as the server keeps the word,* so «لم يصل منه شيء» finds drafts and cancelled orders
    too, each with a dash; the filter of status narrows them. The file follows the filter and has no column of supply.
  - *Late is worked out on the page,* by the calendar in Cairo and the server's own test: an issued order whose day has
    passed, one that partly arrived too. The day itself is not late. It is a grey note on the record and a red badge in
    the register, and nothing filters or orders by it. The request's card does not say it, for a request's answer holds
    no delivery day.
  - *«المتبقي توريده» stands where something came or was cancelled and more may come:* on an approved order with a part
    cancelled too, and as 0 under a line that came whole while the order waits for its others.
  - *Two labels turned untrue once goods came, and changed their words but not their figures* (§9.4, corrected there):
    what the order comes to after a cancel, on the supplier's paper too, and what each request holds of a line.
  - *Nobody closes an order that its last receipt completed,* so that step has its day and a note and names nobody. One
    ended short says by whom, as the server names them, and why; the name is a dash once their account is gone. Nobody
    closes a request, whose day stands alone.
  - *The card's read is the page's, and its failure is the card's alone.* Refused, it shows nothing it held, says so
    with a retry, and the order is asked for again. Failed over a list it held, it says so under the rows, beside the
    app's own toast. The alert above the page, the lines and the dialogs speak of the order, and never hear of it. The
    page's own retry asks for the receipts too where neither came.
  - *A receipt out of the reader's reach is listed all the same,* in the same words and with no link: a gap would read
    as nothing arrived. It has no id and a draft has no number, so a row is told from the next by its place.
  - *The card cannot say how much a receipt brought, refused or gave back,* nor what «أخرى» was: the answer holds no
    figure and no note. An issued order whose only receipt refused everything, or whose goods all went back, says
    «لم يصل منه شيء», and the card under it shows the receipt; one that has closed says «لم يبقَ منه ما يُورَّد» all the
    same. Nor does the card say who began a posted one.
  - *A return says what the order did by the server's word,* `gaveBack`, and never by its kind, for goods sent back
    while the order was open are to come again as a correction's are. A correction gives no reason beside its kind. Its
    number is text until P5.W4 gives a return its page.
  - *The receipts are read again on the return to the tab.* Whoever holds the orders' `.approve` and not their `.view`
    opens an order and joins no room, so no signal reaches them (§10, added there).
  - *The signed copy's sentence is said to whoever may replace the copy now.* One whose act is held back cannot, and a
    reader has nothing to look for. The reason that holds that act back is still in the button's title alone, since
    P4.W4: a small mend of its own, owed.
  - *Files that §13.2 did not name for this slice* (added there): `OrderReceipts.tsx`, `GoodsReceiptReturns.tsx`,
    `SignedCopyCard.tsx` and `administration-keys.ts`.
  - *Owed to P5.W4:* the link of a return's number, and `GoodsReceiptReturns` on the receipt's record; "post it or
    cancel it first", which a held cancel says of a draft receipt, turns true then.
  - *Rollback* (RK-30; §15 there): one revert takes both parts, while no goods receipt is posted, and not once P5.W4 is
    merged, which stands on it.
- **P5.W5b built** (2026-12-27, one pull request with P5.W5a). How a purchase order ends once goods came, on screen, as
  the P5 re-detail's §9.4 and §13.2 say: the short-close «إنهاء أمر الشراء» with its dialog, the second wording of the
  remainder's cancel and its count, the requests that have closed already, and why an act is held, in words. It calls
  what P5.5 built (`POST /purchase-orders/:id/close`): no route, key or contract of the API changes, and no page is new.
  Where the code had to choose, or does other than the re-detail says:
  - *The act that ends an order is the one its record lists,* held or not (`endingActOf`), and never read off what was
    received: an order whose only receipt refused everything has nothing received and is still ended short. The body of
    the remainder's dialog, its held reason and what it says of a cut that leaves nothing to come follow it; its refusal
    follows the act that the server names. Its count takes off what has arrived, as the server's does.
  - *The two `nothingLeftClose` change their first half too* (§9.4, corrected there): they say that nothing is still to
    come, where the first wording says that nothing is left of the order, untrue once goods came.
  - *The short-close asks no tick.* Its body says that the rest will not arrive, which is what the tick asks of a
    cancel. It lists no line with nothing to come, and no price.
  - *It opens on its heading,* not on its first box, as a dialog that has one does. Its only box, the reason, stands
    under the lines, and the focus there scrolled the sentence and the notices out of sight: on a phone from three lines
    on, on a computer from six. The shared frame has an option for it, `opensOnHeading`, which no other dialog takes.
  - *It says that the supplier is owed the paper,* in words of its own, for the order is ended and not cancelled. The
    re-detail did not name this.
  - *A cancel overtaken by a posting says so.* Where the record read again lists the short-close, the dialog closes on
    «رُحِّل على أمر الشراء هذا إذن استلام — استخدم «إنهاء أمر الشراء»», whichever version the press carried. The server
    says that sentence only to a reader whose page had read the posting.
  - *The last receipt, posted while the dialog is open,* leaves nothing to list: the dialog says that the order moved on
    and holds its confirm. It says none of it while a press is out, nor of a press that landed, for that press is then
    what closed the order.
  - *An order that a receipt closed is never taken for an unanswered short-close that landed.* The two are told apart by
    the reason, which a receipt's closing has none of, and not by who closed it.
  - *The cancel reads the order again on a refusal by a draft receipt,* as the short-close does. The list of the other
    acts leaves that code out, and whoever hears no signal would have kept a button that is refused each time.
  - *The requests that have closed are named only where something of theirs is still to come* (found in the review). One
    whose lines have all come loses nothing by the short-close, nor by the cancel of a part; one that no line names is
    kept, since nothing says that it loses nothing (`closedRequestsToLose` in `lib/remainder-form.ts`).
  - *The cancel of a part judges no box while its own press is out,* and says nothing of what is left (found in the
    review). The live signal may have the record read again before the answer comes, and the dialog then refused in red
    what the press had just cancelled. It had done so since P4.W3, of an order and of a request alike.
  - *Every held act of the header says why in words,* not only those that end or cut the order, each reason once, and
    the chain's own by its buttons. On an order whose decision stands in the approval's panel, a reason both share is
    said in both places.
  - *The paper's `lines.left` is «بعد الإلغاء: {{qty}}»* (§9.4, added there): what was ordered less what was cancelled,
    whatever has come of it. No screen uses it any more.
  - *Files that §13.2 did not name for this slice* (added there): `ClosePurchaseOrderDialog.tsx`, `OrderLineFacts.tsx`,
    `lib/refusals.ts` and `shared/ui/FormDialog.tsx`.
  - *Owed:* the reason that holds back the signed copy's act, in its title alone since P4.W4. *Owed to P5.W4:* the link
    of a return's number; `GoodsReceiptReturns` on the receipt's record; `stockReasonKey` for a return's reasons; and
    "post it or cancel it first", which turns true once a screen posts a receipt.
  - *Rollback* (RK-30; §15 there): with P5.W5a, in one revert, while no goods receipt is posted and P5.W4 is not merged.
    Once a receipt is posted it is not reverted: this page alone ends such an order, and counts what is left of it.
- **P5.W4a built** (2026-12-27). The supplier returns on screen, but for their form, as the P5 re-detail's §9.2 to §9.4
  and §13.2 say: the register «مرتجعات المشتريات»; and the record, with its files, its posting and its cancel. With them
  come the navigation row, the home page's tile, and the link from a movement to the return that made it, its reason in
  words. A posted receipt's record says what went back of each line, lists its returns, and says its prices. They stand
  on what P5.7 and P5.8 built: no route, key or contract of the API changes. Where the code had to choose, or does other
  than the re-detail says:
  - *P5.W4 is two pull requests* (§3, corrected there), and the way out comes first: a return can be posted on screen
    before any receipt can. No screen begins a return, edits one or posts a receipt before P5.W4b, which merges right
    after. Until then the register has no button and says of an empty list only that there is none; the return's record
    draws nothing for the `edit` that the server lists, nor the receipt's for `post` and `return`; and the sentence
    above a draft receipt stays, for it is still true.
  - *What becomes of the quantity on the order is the server's word,* never worked out from the order or from the kind
    of return. Of a posted one it is `gaveBack`. Of a draft it is what the receipt's own read answers now
    (`returnable-lines`, `outcome`), asked by whoever holds either of that read's two keys and only once the draft has a
    line. Where no answer came, or the last one failed, nothing is said. That read sits under `goodsReceipts` (§10,
    added there): it follows the order, whose topic reaches no return.
  - *The posting says first what leaves the balance and why,* goods that go back or a receipt typed wrong; then what
    becomes of the order; then how much, by unit and line by line. A line that never entered the balance is not listed,
    and it is said that it takes nothing off; where no line did, that no balance changes. Such a return is posted all
    the same, for the order counts it. Of a draft with no line it says that it has none, and the server refuses it.
  - *The confirm is held whenever the record now lists no posting that may be made,* its version moved or not. An
    opening's asks it of a moved version alone. One still listed says its own reason; one listed no more, that it moved
    on.
  - *A press no answer came to waits for the record to be read again,* over a close of the dialog too, and its confirm
    stays shut while that reading has failed, as an opening's (P5.W2). Where the record then shows it done, the dialog
    says in whose name it stands.
  - *A refusal names its item and its figure:* what is left to return, or what is on hand. A unit that changed is not
    said in the words of its code, which ask for the quantity to be written again: a return is in its receipt's unit, so
    it waits until the item's is put back.
  - *Nothing is said beforehand of an item, a unit or a warehouse that changed since.* The server names none of them on
    a return's lines. A retired item goes back all the same, and a retired warehouse refuses only what moves stock.
  - *The prices are drawn where the record names a currency,* on both records, under «قيمة المقبول قبل الضريبة» and
    «قيمة المرتجع قبل الضريبة». Nobody else has a column of them, and no row adds the lines up.
  - *«المرتجع» is a column of a receipt once something of it went back.* What is still left to return of each of its
    lines is not drawn there: the return's own record says it.
  - *The kind of the document decides the words of a reason* (`stockReasonKey`). An adjustment and a return share the
    codes `damaged`, `expired` and `other`, and each says them in its own words. Until now the movements said those
    three of a return in the adjustment's, and nothing of its other two.
  - *One arrow for the row and the tile, turned with the reading direction* (`ReturnIcon`, §9.2, corrected there).
    `UndoIcon` itself does not turn, and its other users draw it as they did.
  - *The files stand under «المستندات المؤيدة»,* as an opening's do.
  - *The receipt a link asks about is a chip,* and is not remembered (`ReceiptChip.tsx`, after `OrderChip.tsx`).
  - *What P5.W5 left to P5.W4 is here but for one sentence:* a return's number is a link, on its receipt and on its
    order, for whoever may open it; the receipt's record draws `GoodsReceiptReturns`; and a return's reasons have their
    words.
  - *Files that §13.2 did not name* (added there): `SupplierReturnActionDialogs.tsx`, `ReceiptChip.tsx`,
    `lib/supplier-return-view.ts`, `api/administration-keys.ts` and the pieces of other documents that now take a return
    too.
  - *Owed to P5.W4b:* the return's form, with its button on the record and «مرتجع إلى المورد» on the receipt's; the
    receipt's «ترحيل», which takes `goodsReceipts.draftNote` and `goodsReceipts.editor.draftOnly` out, and makes "post
    it or cancel it first", the sentence that P5.W5 left, true; and the way on from an empty register.
  - *Rollback* (RK-30): revert the change, after P5.W4b if that is merged, and while no goods receipt is posted. Once
    one is, this stays (the re-detail's §15, added there): the API alone may then write a return, and it still has to be
    read, posted or cancelled.
- **P5.W4b built** (2026-12-27). The form that writes a supplier return and edits its draft, and the button that posts a
  goods receipt, as the P5 re-detail's §9.2, §9.4 and §13.2 say. The form is one on two pages with no navigation row,
  opened by «مرتجع إلى المورد» on a posted receipt's record and by «تعديل مرتجع المشتريات» on a draft's; «ترحيل» is a
  dialog on the receipt's. With them P5.W4 is whole, and so is the way of a delivery on screen: written, posted, given
  back or put right. No route, key or contract of the API changes. Where the code had to choose, or does other than the
  re-detail says:
  - *The question comes first and is never answered for the writer:* goods that go back, or a receipt typed wrong. It is
    asked of the whole return, and no line is drawn before it is answered. The server stores no answer, so a draft's
    lines say it, and one with no line asks again, which holds no save of its notes. Answered the other way, the form
    keeps every quantity, note and hidden reason, and a correction sends its one reason on every line.
  - *What becomes of the quantity stands under the answer,* in the server's word for that answer (`returnable-lines`,
    `outcome`), and nothing is said of the order where none came.
  - *The cards are the receipt's lines:* what is left to return, in the server's order; then what the draft holds of
    lines with nothing left; then a line that a newer reading dropped, once somebody typed on it. No quantity is filled
    in. A card with neither a quantity nor a note is not sent, and a return with no line is saved.
  - *What is left is always the newest reading's,* on a draft too, for other returns of the receipt may be posted while
    it is written. Not known is never 0. More than is left holds a save only where the save sends the lines, and not
    where the last reading failed: the server is asked. A receipt read again with nothing left closes no form, and takes
    away no card that somebody typed on.
  - *A line of goods says why before it is saved,* since the contract takes none without a reason; the words of «أخرى»
    wait for the posting, as a receipt's do.
  - *An edit sends what changed,* its lines whole once any of them differs, and never the receipt, which a draft keeps
    for good. A Save that changes nothing sends nothing, unless an earlier one got no answer.
  - *Two saves of a draft meet by the receipt's line, and the answer is one value for the whole return:* line by line,
    the two would leave a correction and goods on one. A draft that holds no line now says nothing of it, so the answer
    given here stays. The quantity is one value, the reason with its words another, the notes a third. Goods kept here
    over the lines of a correction keep the reasons given here, and Save asks for each that has none. The merge is told
    what every unanswered save sent, not the last alone, for any of them may be the one that is stored.
  - *That a return mixes the two is said once, at the question,* and not on each of its lines.
  - *A save refused for its receipt reads the receipts again too,* with what is left of each: another return may have
    taken it, and the figures that the form judged by are not those that the server did.
  - *The posting lists what is added, and nothing else* (`stockTracked` of a draft's line, P5.8b): what was refused is
    not there, nor what no store keeps, which a sentence under the list then says. Where nothing is added it says so,
    and why: nothing was accepted, or no store keeps what was. Such a receipt is posted all the same, for it records a
    delivery, and what no store keeps is still taken off what is to come. Of a draft with no line it says that it has
    none, and the server refuses it. An item on file no more is listed: nothing says that no store keeps it, and the
    server refuses the posting.
  - *Once somebody else posted the receipt under the open dialog,* the list is of what that posting moved (`movedStock`;
    added 2026-12-28). Until the review it showed an item that no store keeps as if it entered the balance.
  - *An item's signal and an item's write read the goods receipts again too* (§10, added there; 2026-12-28): a draft
    says of its lines which of them a store keeps, and the posting lists by it. The review of P5.8b found it.
  - *What corrects a quantity accepted by mistake is named before it is posted,* as an opening's dialog does: a return
    of the kind «تصحيح خطأ في إدخال الاستلام». Of too little accepted it says nothing (§7.2 there).
  - *A reason that nobody gave to a refused quantity holds no press.* It is marked where its line is listed, and the
    server says which line lacks it.
  - *The record's two warnings stand in the dialog again,* another draft of the order and the same note entered before,
    from the same `GoodsReceiptNotes.tsx`, with links that open in a tab of their own.
  - *The confirm is held whenever the record now lists no posting that this reader may make,* its version moved or not,
    as a return's is (P5.W4a). An order may close or end while the dialog stands open, and the receipt's version does
    not move with it: the dialog then says the order's reason, and never that the receipt changed.
  - *Whoever approved the order is told once.* Their «ترحيل» is disabled with that reason under it; where another reason
    holds it, or they have no such button, the note above the draft says it, as it does above the form.
  - *A posting refused for what moved under it reads the receipts again* (`GOODS_RECEIPT_POST_REREADS`): its order,
    whoever approved it, a retired item, a changed unit, a retired store. The cancel reads them again only where the
    receipt itself moved on.
  - *«مرتجع إلى المورد» needs the returns' `.view` too,* as the form's route does. The server lists `return` to whoever
    holds `.create` alone, and a button to a page that refuses them is worse than none.
  - *An empty register says where a return starts,* to whoever may write one: from a posted receipt. It still has no
    button, for a return is of a receipt.
  - *`goodsReceipts.draftNote` and `goodsReceipts.editor.draftOnly` are gone,* as P5.W3a and P5.W3b left it to P5.W4. A
    draft with nothing to warn of draws no note. The keeper reads no more that a draft holds its order's cancel back:
    the buyer does, on the order. What the buyer reads of that refused cancel, to post the draft or to cancel it
    (P5.W3a, P5.W5b), is true from here on; and the act `return`, which the record passed over since P5.7a, has its
    button.
  - *Files that §13.2 did not name* (added there): `StockLineBoxes.tsx`, whose card of a line now has its item as text
    for a receipt's form and a return's alike; `lib/refusals.ts`; `api/catalog-queries.ts` and
    `invalidation-registry.ts`, for what an item's change reads again; and the pages that lead to the form.
  - *Owed:* what is typed while a save is out is lost when that save succeeds, in this editor as in the module's others;
    one follow-up for all of them. What puts right a return posted by mistake is the re-detail's §7.2, and no screen
    says it: it is for the owner's guide. No ready-made role posts a receipt before P5.12.
  - *Rollback* (RK-30): revert the change, by itself, whatever is posted. A receipt is then posted, and a return written
    or edited, through the API alone, and so is a posted receipt put right. P5.W4a therefore stays once a receipt is
    posted: it reads, posts and cancels what stands.
- **P5.9 built** (2026-12-28). The papers of the stores, and the signed copies of a goods receipt and of a supplier
  return, through the API alone, as the P5 re-detail's §4.1, §4.3, §6.12 and §8.1 say. `POST /:id/print` of a receipt, a
  return and an adjustment answers with all that its paper says, as data. The receipt's is a paper of record, counted
  and audited, under a key of its own, `administrationGoodsReceipt.print`, which the storekeeper's role gains; the other
  two are forms under each document's `.view`. A posted receipt and a posted return take a signed copy, by the three
  routes that an adjustment has. No page prints or files any of it before P5.W6: the server lists the acts, and the
  three records draw nothing for them. It was built in two parts, the papers and then the copies, and goes as one pull
  request (§3, added there). Where the code had to choose, or does other than the re-detail says:
  - *A paper is made of its document and of nothing else,* as that stored its item, its store, its supplier and its
    people; no price, movement or note of a line is on any of the three. A refused quantity has its reason's words
    beside the reason (§8.1, added there), since «أخرى» alone says nothing.
  - *The count comes first, and the receipt's paper is made of what the count answered.* So two prints at once have a
    number each, and a paper says the receipt as it stood when it was counted. The version stays as it was, so a print
    refuses nobody who has the record open.
  - *A print whose audit row cannot be written gives its paper all the same,* under its number, as an order's does: a
    lost row is alarmed and refuses no act, so the trail says nothing of that number. One whose answer is lost has used
    its number up too (§8.1, added there). The next print is one further on.
  - *The receipt's key must reach the store's branch for a draft's preview too,* though a preview writes nothing: the
    order's asks the same. Whoever holds it over a department is refused, 403, and the record says `outOfReach`. Neither
    the end of the order nor pair A2 holds a print back.
  - *A form asks for no more than to be read* (§4.4, corrected there): a department's reader prints it. Whoever opens an
    adjustment by `.approve` alone prints nothing of it. One that still waits is printed with the steps approved so far.
  - *A document with no paper answers as §4.4 there says,* `ADMINISTRATION_TRANSITION_BLOCKED` with `status` ·
    `notAvailable`; one that takes no signed copy as every write does, `ADMINISTRATION_INVALID_TRANSITION` with the
    status that it is in.
  - *A keeper's line is blank where the store had none,* and where the staff directory could name nobody for the
    keeper's id. A later print may say «موظف محذوف» where an earlier one named a person: HR's permanent delete rewrites
    the names that a document stores (§6.9, added there).
  - *A signed copy is judged under `.create`, from posted alone,* and raises the version, which a print does not.
    Neither the end of the order nor pair A2 holds it back. A filing is refused in this order: the key, before the body
    is read; the body, 422 `FILE_TOO_LARGE` above 15 MB and 400 for its form; the document as §4.2 there says; and last
    the file's type and its own limit of 10 MB.
  - *An empty file is refused with the body's form,* 400 `file` · `INVALID` (P3 re-detail §4.4, added there): until the
    review one was filed, and took the place of a good copy. The intake is the module's (`shared/file-http.ts`), so
    every file that it takes is held to this. Files itself still takes one from any other module.
  - *A return posted while its receipt's copy is being filed makes that copy stale,* since it writes on the receipt:
    409, and it is filed again; the file of a first copy is deleted, and that of a later one stays in Files as history.
    The other way round both stand. A return posted later leaves no mark on the copy, for it has a paper of its own.
  - *Of two later copies at once the one refused stays in Files as history,* and Files may call it the latest; the
    record names the other, and the next copy follows on.
  - *What Files' own routes may do to a posted receipt or return* (§4.3, added there) is what they may do to an
    adjustment. Nothing that came with it is replaced, archived or deleted. An upload is let in and linked to nothing.
    The linked copy is never deleted, but whoever holds Files' own key for it beside the document's `.create` may
    archive or purge it; the record then names a file that does not open, until another copy is filed.
  - *Until P5.12 a storekeeper prints a receipt and cannot file its signed copy,* since no ready-made role holds the
    receipts' `.create`. Nothing is held back by it, for the same key posts one. A return's copy they file.
  - *Working defaults, for the owner:* the receipt's word and who signs the three papers (P5Q-6); that whoever approves
    adjustments and may not read them prints none, though the ready-made manager holds both keys; that a posted
    document's copy may be withdrawn at any time; and that a return which corrects a typing error prints as goods sent
    back do, with its reason on every line. P5.W6 may leave out its line for the supplier's representative.
  - *Moved, and doing what they did:* `approvalsOnPaper`, from the order's paper to `shared/approval-trail.ts`, for the
    adjustment's prints the same; and, in the receipts' service, the question whether a key finds a receipt and reaches
    it, which a print asks without the status and the version that a write asks after it.
  - *The tests are two files more* (§12.2, corrected there): `administration-stock-papers.spec.ts`, 14 cases of the
    receipt's paper and the return's, and `administration-stock-signed-copies.spec.ts`, 25 of the copies, eleven for
    each of the two by one table and three of what a return and an order's end do to them. The adjustment's form is in
    `administration-stock-adjustments.spec.ts`. After every case over the receipts' and the returns' worlds, a signed
    copy stands on a posted one alone, and a receipt's count is that of its rows on the trail.
  - *Files §13 there did not name* (added there): the three `-rules.ts`, `shared/approval-trail.ts`,
    `shared/file-http.ts`, and the orders' `purchase-order-paper.ts`. Of the web only two fixtures and one spec changed.
  - *Rollback* (RK-30; §15 there): revert the change while P5.W6, which prints and files by it, is not merged. The
    counts of prints and the links to the copies stay stored and are read by nothing, the filed copies stay in Files,
    and the key leaves the storekeeper's role at the next start.
- **P5.10a built** (2026-12-28). The stock and the goods receipts as files, through the API alone, as the P5 re-detail's
  §4.1, §7.14, §8.3 and §9.3 say. `GET /stock-balances/export`, `/stock-movements/export` and `/goods-receipts/export`
  answer with a CSV file of all that their list's filters find, under two keys of their own:
  `administrationStock.export`, which the affairs manager's role and the auditor's gain, and
  `administrationGoodsReceipt.export`, the auditor's alone. The purchase orders' file, which people take already, says
  how much of each line was received. No page has a button for the three before P5.W6. P5.10 is two pull requests (§3,
  corrected there); the cards and the integrity report are the second. Where the code had to choose, or does other than
  the re-detail says:
  - *A file is its list without the pages, under a key of its own.* It takes the list's filters, refuses a page, and
    finds what `.export` reaches, whatever `.view` does. The key opens no list, and a list's key opens no file.
  - *What a reader may not see has no column:* a movement's cost, but for a reader of the whole company's orders; what
    is on order, but with a level and for a reader of orders; a receipt's prices, but for a reader of orders. A price's
    cell is empty where that key does not reach the branch that bought, and on a receipt that is not posted.
  - *The names of a file of the stock are read once, before its first header,* so one that cannot be read is an error
    and no file. A row that was posted meanwhile is kept, with an empty cell for each name that was not asked, and for
    what is on order: 0 there would say that nothing is coming. The receipts' file has the names that each receipt
    holds.
  - *«المستوى» is one column:* «نفد الرصيد» at 0, with a minimum or without, before «بلغ الحد الأدنى».
  - *What left a store is below zero in the movements' file,* so that its column adds up. A return that was `damaged` is
    «تالف» and a write-off «تلف», so a reason has its words by the kind of its movement.
  - *The receipts' file has every status,* a draft with no line as one row. A filter by item finds receipts, and gives
    them with all their lines, as the register finds them. A range is of days of posting, so it leaves out what is not
    posted. What came is «المُسلَّم من المورد» there: in the orders' file «الكمية المستلمة» is what was accepted.
  - *A minute of MongoDB's work, and its disk to sort on* (`shared/whole-read.ts`; §8.3, added there), as Gold's report
    has. The api's own ceiling of 30 seconds does not reach a cursor, and still holds the names read before it. There is
    no cap on rows (C23 there).
  - *A code that reads as a day stays text* (§8.3, added there): a store may be coded `OCT-01`, which a spreadsheet
    turns into the first of October. The helper is shared, so the files of the orders, of the requests for quotation and
    of Marketing's contracts have it too.
  - *A download has its row of the trail once it is over,* with the rows handed over and whether it ended: one that
    broke, or that its reader left, says that it did not. A row that cannot be written is alarmed and refuses nothing,
    for the file has gone by then. A `HEAD` gets the headers alone and leaves no row.
  - *One spec of the web turned over here and not in P5.W6* (§12.3, corrected there):
    `administration-api-contract.spec.ts` counts the routes of the stock's file.
  - *Working defaults, for the owner:* that a receipt's price is empty in the file until the receipt is posted, and on a
    cancelled one; that the file has every status; that a filter by item gives whole receipts; and that a reader of the
    whole company who chooses a branch in the top bar finds no price of an order that another branch bought, and still
    every movement's cost, as on the screens.
  - *Seen, and left as it is:* whoever reads the orders of one branch alone finds 0 on order of goods that another
    branch bought for its store, in the file as in the list (P5.2); «رحَّله» of a receipt is the one name that the
    receipt stored, the same in both languages; and the purchase orders' file has no limit of time.
  - *Not measured on real data* (§12.4, added there): the company has no staging, and no store starts before P5.12. On a
    developer's machine, shared with other work, a file of 40,000 movements took about five seconds.
  - *The tests are one file more* (§12.2, corrected there), `administration-stock-exports.spec.ts`, 24 cases over the
    returns' world, which read each file as Excel does: what it says in both languages, that it holds what its list
    lists, who takes it and what is in theirs, and what the trail has of a download that was left, broken or refused.
  - *Size:* about 1,050 lines of code and 2,990 of specs. A run of CI takes about 11 minutes.
  - *Files §13 there did not name* (added there): `shared/whole-read.ts`, and the receipts' repository and lifecycle.
  - *Rollback* (RK-30; §15 there): revert the change, after P5.10b and while P5.W6 is not merged. Nothing is stored but
    rows of the trail, which stay. The two keys leave the ready-made roles at the next start, and the orders' file loses
    its column.
- **P5.10b built** (2026-12-28). The two cards of the stock, «كارت صنف» and «كارت مخزن», each with its file, and the
  integrity report, «مطابقة الأرصدة», through the API alone, as the P5 re-detail's §7.13, §7.15, §8.3 and §9.3 say, on
  the router that no phase had needed yet, `/administration/reports`. The cards open to `administrationStock.view` over
  the store's branch and their files to `.export`; the report opens to `.view` held for the whole company, and to nobody
  else. The integrity report is also asked after every case of the suites of the stores. No page draws any of it before
  P5.W6. Where the code had to choose, or does other than the re-detail says:
  - *A card is the ledger's alone, and does not ask the balance whether it agrees:* that is the report's to ask, and a
    posting between the two reads would look like a fault.
  - *In one store the rows go by their place, and the range is cut by the clock* (§7.13, added there). Two servers'
    clocks may disagree around a midnight, and a card of some days may then open, or pass, below 0; it closes right.
  - *The whole range is read for every page of an item's card,* since each balance follows from all before it. In one
    store there is no limit on the days; over every store within reach there is, 366.
  - *Whoever reads an item's card is told the supplier* of a receipt or a return, though its document may not open for
    them. No card says a cost or a price, to anybody.
  - *Two things of the files came after the screens were reviewed* (§8.3, added there). The item card's file has the
    store's code before its name, «كود المخزن», since two stores of two branches may share a name. And a card's file is
    named by the code of its item or its store beside the day: two cards of one day had one name.
  - *A card's file is made whole before its first header,* as the comparison's of P3 is, so a read that fails is an
    error and no file. Its row of the trail counts the movements and not the two balances around them.
  - *The report has four checks of design §2.4.8's six:* the balances, the documents, the counters and the requests (2
    and 3 are P7's). It reads them all, reads again what differs, both sides in one transaction, and tells only what
    differs still: a document that posts meanwhile is no difference. For one store the last two do not run, and it says
    so. What a hand wrote without a document to cite, or without an id, is told too, and stops nothing (§7.15).
  - *It corrects nothing and leaves nothing written,* no row of the trail either. What it finds is a fault of the system
    or a hand on the database, for people to look into (§7.15's remedies).
  - *Each feature answers for its own documents* (`-reports.ts` beside each), and what it answers the report without a
    reader's scope nobody else may ask.
  - *Working defaults, for the owner:* the supplier's name on the item card, for every reader of the stock; and the
    report for whoever sees the stock of the whole company, whatever branch the top bar names.
  - *Not measured on real data* (§12.4): the company has no staging, and no store starts before P5.12. On a developer's
    machine, shared with other work, the card of an item that moved 60,000 times in one store took between one and four
    seconds a page, and its file between two and five; a report over some 1,200 receipts, two differences in each, took
    under a second. The first case to look at is many people on one very long card, for each page holds all of it in
    memory. Nothing limits how many reports are asked for at once.
  - *The tests are two files more* (§12.2, corrected there): `administration-stock-reports.spec.ts`, 28 cases of the
    cards and their files, and `administration-stock-integrity.spec.ts`, 32 of the report: each fault that a hand on the
    database can leave, told by its document or by its store and item, and nothing found beside a posting. After every
    case of the files of the stores the report runs over the whole database, and may find only what the file's own world
    wrote past the routes, such as a movement of no document, a document of the year 2024 that moved nothing, or an
    order's counter set by hand.
  - *Size:* about 2,560 lines of code and 6,300 of specs. It stays one pull request (§3, added there). A run of CI takes
    about 11 minutes.
  - *Files §13 there did not name* (added there): `shared/report-read.ts`, `warehouses/stock/stock-ledger-sums.ts`,
    `reports/stock-integrity-rules.ts` and `card-export.ts`, and the six `-reports.ts`.
  - *Rollback* (RK-30; §15 there): revert the change, while P5.W6 is not merged. Nothing is stored but the trail's rows
    of the cards' files, which stay; no key and no index goes with it, for P5.10a and the slices before it own them.
- **P5.W6a1 built** (2026-12-28). A goods receipt, a supplier return and a stock adjustment are printed from their
  records, as the P5 re-detail's §8.1, §9.4 and §13.2 say. It stands on what P5.9 built: no route, key, topic, page or
  contract changes. Where the code had to choose, or does other than the re-detail says:
  - *P5.W6 is three pull requests* (§3, corrected there): these papers; then the signed copies of the same three
    documents, with the files of the three lists; then the two cards and the integrity report.
  - *The three papers are one,* `warehousePaper` in `lib/administration-letterhead.ts`: the number and its mark, two
    columns of facts, the lines, the notes, and the block that is signed, the store's keeper first. Each composer hands
    in its facts, its lines and its other signers. It took from the order's composer what the four share: the cells of
    an item, the approved steps, the words of a copy, the foot. The order's and the RFQ's two papers come out byte for
    byte as before.
  - *Nobody signs a sheet without goods.* The last line, the notes and the block that is signed are the last group of
    the table (`linesTable`), which a printer keeps on one sheet, under the table's own head. A note longer than a sheet
    is the one exception. The order's paper is as it was: its block follows its terms and its totals, and may stand on a
    sheet of its own with them.
  - *One print, in the letterhead* (`printAdministrationPaper`): the tab first, then the paper. A tab that was blocked,
    a paper that was refused, and a counted paper whose tab was closed before it came are each told apart once, for five
    composers. So the module's composers no longer import the print door by themselves, and the census that lists who
    does (`print-window.spec.ts`) names the letterhead in their place and asks each of the five that it prints through
    it. The re-detail counted fifteen composers there, and did not say that two of the twelve would leave.
  - *A paper of record and a form* (`components/paper-print.ts`). The order's and the receipt's prints are counted, and
    one that may have been counted though nobody has the paper says so, by the document's number, in place of why it
    failed. The page then asks before the next one: where the lost print was the original, the next is a copy whose
    original nobody holds. The RFQ's two, the return's and the adjustment's are counted by nobody, and their buttons
    wait while one is out.
  - *A draft posted while its page stood open* prints as what it now is, an original with a number: the page counts it,
    and names it by the number that the paper brought.
  - *What refuses a print reads the record again:* a paper that the document no longer has, a key or a reach that was
    lost, a document that is gone. A print goes by no version. A receipt's reads again what its other acts read; a
    form's, which writes nothing, the record alone.
  - *An adjustment's mark goes by its status:* while it awaits its decision it says «غير معتمد» whatever steps have
    approved it, for the balances move with the last. Once posted it bears none: the approvals on it say the rest, and
    nobody counts it.
  - *A return that corrects a receipt has the line of the supplier's representative too,* blank: P5.9 left that open.
    The titles «القائم بالترحيل», «القائم بالتسليم», «مندوب المورد المستلم» and «مقدِّم التسوية» are the composers'
    words. Both are for the owner to read on the first print.
  - *Whoever may read a receipt sees how many times it was printed, and when last,* once it was.
  - *Files that §13.2 did not name* (added there): `components/paper-print.ts`; `lib/rfq-print.ts` and
    `purchase-order-print.ts`, which gave what the papers share, with their two pages; `lib/refusals.ts` and the three
    `-view.ts`; and `paper-fixtures.ts`, by which the specs read a paper.
  - *Owed:* the three papers on a real printer (§12.4).
  - *Size:* about 1,080 lines of code and words and 1,430 of specs.
  - *Rollback* (RK-30; §15 there): revert the change, after P5.W6b and P5.W6a2 where they are merged, and whatever is
    posted: it holds no data, no setting and no permission. A print that was counted stays counted.
- **P5.W6a2 built** (2026-12-28). The copy that was signed is kept on the record of a goods receipt, of a supplier
  return and of a stock adjustment, and the balances, the movements and the receipts are taken away as files, as the P5
  re-detail's §8.1, §8.3, §9.4 and §13.2 say. It stands on what P5.3b, P5.9 and P5.10a built: no route, key, topic, page
  or contract changes. Where the code had to choose, or does other than the re-detail says:
  - *The signed copy's card is the RFQ's and the order's,* `SignedCopyCard.tsx`, with three thin wrappers in a file of
    their own (`StockDocumentSignedCopies.tsx`). A receipt's and a return's take the whole width, after the document's
    files; an adjustment's stands last in the column of its chain. Nothing keeps one from being taken off by whoever may
    file it. An adjustment that takes no copy now, a draft it was returned to among them, goes on showing the one it had
    (`showsAdjustmentSignedCopy`).
  - *The adjustment's column stays on its page while it holds nothing,* out of sight: a dialog open on the copy of an
    adjustment that is returned meanwhile has yet to say why it closes.
  - *A copy filed before the last submission says so, and holds nothing back.* Whoever decides reads what they decide
    on, and the copy may still be the right one.
  - *Why a copy's buttons are held stands in words in the card,* once for the three of them. It was in their title alone
    since P4.W4, which a finger cannot read; P5.W5b's entry left it owed. The order's and the RFQ's have it too.
  - *A copy that another reader took off already* is refused, 404 `NOT_FOUND`, and the record is read again, as for a
    moved version. And the wait for a scan, by which the record of an RFQ asks again, now covers the signed copy of the
    three records with their files (`documentScanDelay` in `api/rfqs-queries.ts`).
  - *An empty file is said at the file's box* wherever the module takes one. P5.9 refuses it, 400 `file` · `INVALID`,
    and only a quotation's file and a signed copy had the words for that. A document's attachments and a supplier's
    papers now say the same sentence, by the same `fileMissingKey`, under the alert that they had; both go once another
    file is picked. The supplier's card is the shared `RecordPapers`, which knows no module: it takes the sentence
    through one optional prop, `fileProblem`. Marketing's cards do not hand it in and are as they were. Files still
    takes an empty file from every other module (P5.9), so the shared picker does not refuse one either.
  - *Whoever may read a document opens its copy.* An approver who holds the adjustments' `.approve` alone opens the copy
    and has no print button: the paper goes by `.view`, and an act whose key is not held is not listed.
  - *The files go by the address of the list:* the filters that the server takes and no page of it, a value it does not
    know left out as the list leaves it out. The movements' button is held while the days chosen are refused, with the
    page's own sentence as its title. A file reaches as far as the export's key, which may be further than the list or
    less far, and the prices in it are the server's to give (§8.3 there): the page says nothing of either.
  - *Files that §13.2 did not name* (added there): `components/StockDocumentSignedCopies.tsx`; `api/rfqs-queries.ts` and
    `lib/stock-adjustment-view.ts`; for the empty file, `components/DocumentAttachments.tsx`, `SupplierDocuments.tsx`
    and `apps/web/src/shared/ui/RecordPapers.tsx`; and, by their comments alone, `lib/refusals.ts` and
    `components/ModuleFileViewer.tsx`.
  - *Owed:* the three files opened in Excel (§12.4).
  - *Size:* about 760 lines of code and words and 1,810 of specs.
  - *Rollback* (RK-30; §15 there): revert the change, after P5.W6b where it is merged, and whatever is posted: it holds
    no data, no setting and no permission. A copy that was filed stays filed, and opens through the API.
- **P5.W6b built** (2026-12-28). The item card «كارت صنف» and the warehouse card «كارت مخزن», each with its print and
  its file, and the integrity report «مطابقة الأرصدة» have their pages, as the P5 re-detail's §8.2, §8.3, §9.4 and §13.2
  say. It stands on what P5.10b built: no route of the API, key, topic, contract or navigation row changes. P5.W6 is
  whole with it. Where the code had to choose, or does other than the re-detail says:
  - *The balances on a card are the server's.* The opening and the closing are the whole range's on every page, and
    nothing is worked out from the rows of one. So on a card of several pages the first row does not follow from the
    opening, and two quiet lines say how many movements stand on the earlier pages and on the later ones. The pager, and
    the way back from a page past the last, count movements and never the lines drawn.
  - *An item's whole history in one store has a word in the address,* `from=start`, for an address with no `from` means
    the last 30 days. It is never sent to the server, means nothing without a store, and goes when the store does.
  - *That nothing moved is said between the two balances,* in one of three sentences: over every store within reach, in
    one during the days, or in one ever. The last is said only of a history read to today. The warehouse card's empty
    sentence speaks of the end of the days and not of the days, since an item that moved before them alone has a row
    with nothing in and nothing out; it names the category where one is chosen.
  - *The store's column is on the card of every store alone,* and so on its paper, which is then turned wide: on an
    upright sheet nine columns cut each number over three lines. Any other item's card is printed upright.
  - *The card of one store says over its table which store that is,* by its name, its code and its branch, out of the
    answer (`CardWarehouse`). The box of the bar has the name alone, and stores of two branches may share one.
  - *An earlier answer is kept from page to page of one card, and never from card to card.* The rows of a card do not
    say whose they are, so the last item's balances would stand under the next one's name while it is read.
  - *Why goods went back is not said under «الطرف الآخر»,* though the answer has it: it is not whom they went back to.
    Of a receipt and a return the supplier stands there, and of an adjustment the reason.
  - *The tab opens first, then the card is read* (§8.2, corrected there): `openFleetReport`, and not `printFleetReport`,
    whose tab a browser blocks once an answer has come in between. A card is read a hundred rows at a time, one page
    after another, since the server folds the item's whole history for each. Where the count of rows changed between two
    of them, or a page failed, the tab is closed and the toast says why: a part is never printed as the card. One of
    more than two hundred such pages is not printed either, and the toast has the words of a read too long.
  - *A posting of an item already on a warehouse card leaves the count as it was,* so its print may hold rows read
    seconds apart, each right for its own moment.
  - *A paper is read without its page,* so it says what stood around it. The card of every store is of every store for
    whoever holds the key for the whole company, and otherwise of those within the reach of the account that printed it,
    for «نطاقك» on a filed sheet is nobody's. Then comes the branch chosen in the top bar, where it narrows what this
    reader reads (`narrowingBranch`: one that another account left on the same computer narrows nothing, and the server
    passes it over); and, on a store's card, the category. A name that could not be read fails the print. In Arabic and
    in Latin figures, whatever the reader's.
  - *It is printed on Fleet's form,* the first file of another module that this one imports, as IT, ATM and Operations
    do: §8.2 there settles it, and the composer's head says so. The module's own letterhead stays that of its documents.
  - *Neither the print nor the file is offered before an item or a store is chosen.* While the days are refused both are
    held, with the page's own sentence as their title, as the movements' file is.
  - *The page names a card's file as the server does* (§8.3, added there), by the code that the card itself brought.
    Before a card has come, or where it could not be read, the day alone names it, and never the code of the card before
    it.
  - *The integrity report runs on a press alone.* Its key is under no subtree that a write or a signal reads again. The
    press is a fetch of its own and never `refetch()`: with an answer held and no connection that one waits, says
    nothing, and reads the whole ledger by itself once the server is back. A failure is tried once, and is said on the
    page and in no toast. An answer is kept for ten minutes, each store's by itself; while a check runs, or after it
    failed, no older one stands under it.
  - *Its page looks at the scope itself,* `holdsOrgWide`, since `can()` knows none: a narrower holder is told why, with
    nothing asked, and has no button to it on the stock page.
  - *What the report says of itself comes from the answer:* its store and when it was read, never the box. A check that
    is not of one store says that it did not run, and its zeroes are not drawn. While a branch is chosen the page says
    that it does not narrow the report.
  - *A difference is said to need an operator's command that the owner approves,* and never an adjustment, which moves
    the balance and the ledger alike (§1.5 C29 there). It has no button and no link to the item's card, which reads the
    same movements and would seem to settle it. The count of a request's line has the words of the request's own page,
    «المدرج في أوامر شراء». Its document opens for whoever holds a key of that document's record: of an adjustment, an
    order or a request `.approve` alone serves.
  - *What a hand wrote is drawn as the report tells it* (§7.15 there). A movement of no document has a dash in the
    document's place, 0 expected and what it moved recorded, and the sentence of that check says that every such one is
    looked for. An item or a store that is on file no more, or came by what is no id, is «صنف غير موجود» or «مخزن غير
    موجود».
  - *The ways in:* a button on each balance's row, whose press does not also open the movements, on the days that hold
    the last of them; the item's record, for a stock item; the movements, once an item is chosen, on the same store and
    days; the stock page's header; each row of the warehouses, for a closed one too. The seed's spec holds a link to
    each of the three pages.
  - *Lifted:* the cells of a movement and the refusal of its days (`components/StockMovementCells.tsx`), and the item's
    filter of a list's bar (`useStockedItemFilter`, in `components/ItemPicker.tsx`), both from the movements' page,
    which draws as it did; `daysOfBalance`, `wasNotFound`, `holdsOrgWide` and `narrowingBranch`, each out of a function
    that had it inside.
  - *Files that §13.2 did not name* (added there): the two `-view.ts` of the cards and the report, the cells, and those
    that the lift touched.
  - *Owed:* both cards on a real printer, and their two files opened in Excel (§12.4). On Fleet's form a code may break
    after its hyphen where a column or the line under the title runs short, and a second sheet repeats the head of the
    table but not whose card it is: both are of the form that other modules print on. The report is several reads of up
    to a minute each, and a gateway may cut it before the server answers; the page then has the words of a lost
    connection, and the press is free again. No row of the sidebar is lit on the report's page, for its address lies
    under none: the crumb leads to the stock.
  - *Size:* about 2,640 lines of code and words and 3,770 of specs. Half of the code is the three pages.
  - *Rollback* (RK-30; §15 there): revert the change, by itself, at any time: it holds no data, no setting and no
    permission. P5.10b is not reverted before it, or the three pages answer that nothing was found; nor are P5.W6a2 and
    P5.W6a1.
- **P5.11b built** (2026-12-28). What the deliveries of an order tell, as the P5 re-detail's §11 says: six notices, in
  the system and by e-mail. A posted goods receipt tells the buyer of its order, and whoever asked for the goods it
  accepted. A posted supplier return tells the buyer and, where it corrects a receipt of an order that was ended short,
  whoever asked for what it gives back. An order ended short tells whoever asked for what will not come, and a part
  cancelled of an order that a correction opened again tells those of them whose request has closed. The last two are of
  late deliveries: the morning after an order's delivery date, its buyer and whoever receives at its stores are to be
  told that something is still to come. **No late delivery is told of before P5.12,** the start of the stores: the code
  is here, and nothing runs it. With it comes the script that measures contention, which now posts five goods receipts
  too. No page, route, key, field, index, event or word of the trail is new. Where the code had to choose, or does other
  than the re-detail says:
  - *Nobody is left out for having done it,* as since P2: a buyer who posted the receipt of their own order hears of it
    as its buyer. The buyer is whoever wrote the order (`createdBy`).
  - *A notice says one number, and opens a page that its reader may open:* the buyer's the order, a requester's their
    own request, without the order's number, and a keeper's «بانتظار التوريد» with that order's lines alone, for a
    keeper may not open an order. No notice names the receipt or the return, a price or the supplier.
  - *Whose goods came is read from the order as the receipt left it* (`requestsReceivedFor`): what has arrived of a line
    goes to its requests in their order, the oldest first (OD-25 A), so of two receipts at one moment each tells its own
    part. Goods that were all refused are told to the buyer alone.
  - *What will not come is told of what was given back,* to closed requests too. A part cancelled is told only where the
    request has closed by the time it is read, after the commit: on any other it can be ordered again. An order
    cancelled whole says what it said before the receipts, and nothing more.
  - *They go after the commit, the audit rows and the signals, and before the events.* One that cannot be sent undoes
    nothing and holds back none of the others, and is not sent again, as those of P2 to P4 are not.
  - *A late delivery is told once* for a person, an order and its delivery date, so a morning with no run is made good
    by the next. The order is read again just before, and only the stores that still wait for something are told. Its
    two notices are both tried before the failure of either fails the run; a template that is switched off fails it
    every morning until it is on again. Two runs at one moment leave one notice each, though either may be recorded as
    failed; the next finds nothing left to say.
  - *Why it is not armed:* until receipts are recorded every order past its date would be called late, whatever came,
    and its one notice would be spent. The module still has four scheduled tasks, a case fails if it has a fifth, and
    the route that runs a task by hand answers 404 for this one. **Its first run after P5.12 tells** each buyer, once
    for each order, of every issued order of theirs that is past its delivery date and not recorded as received in full,
    whatever came of it on paper; and whoever may then post a receipt at a store of such an order. The storekeeper's
    role has no holder at that moment (§15 there), so a keeper hears on the first run after they get it.
  - *The page that a keeper's notice opens* (§11.3, added there) is empty while another branch is chosen in the top bar,
    and said then that nothing of the order was still to come to their warehouses. Its two sentences for a list that no
    filter narrows now speak of the branch chosen there, in the words of the item's own stock and of its card. Nothing
    else of the web changes.
  - *No index serves that sweep* (§6.10, added there): each run walks the orders' collection by `_id`, as the sweeps
    before it walk theirs, and one line of the log says how many orders it swept and what came of them. Each late order
    it reads again, asks who receives at each of its branches, and looks up one key a person, every morning until its
    goods are recorded. On a developer's machine, shared with other work, over 500 issued orders of 5 and then of 100
    lines: none late, 0.2 and 1.5 seconds; 50 late, about 7.5 seconds on the first morning, for 300 notices, and 1.2 and
    2.4 on the next; all 500 late, about 65 seconds for 2,700 notices, for 50 of the orders had been told of already,
    and 11 and 13 on the next. With 5,000 closed orders beside them, and 50 late that had been told of, 1.3 seconds.
    The first run is the long one. If the orders grow many, an index is the remedy.
  - *The script,* `scripts/measure-purchase-request-contention.mjs`, posts five receipts of a hundred lines at once,
    beside its ten submissions of requests and ten of orders. **It now checks and stops unless it is given `--write`,**
    for the first two halves too: whoever ran it before has to add it. It takes no other argument. It reads the API's
    address from `ECMS_STAGING_URL`, a name older than the decision below, and the logins' tokens from the variables
    that its header lists: for the receipts `ECMS_KEEPER_TOKENS` and `ECMS_ISSUED_ORDER_IDS`, five of each, every order
    another one, or neither. Made by hand first: five issued orders, each of a hundred lines of items kept in stock, its
    hundred to one store, the same for the five or another for each; and five keepers who approved none of them, under a
    role that holds `administrationItem.view`, and `administrationGoodsReceipt.create` and `.view` over the store's
    branch, for without the last a keeper who writes a draft is answered with no record. All of it is read before the
    first write, with every login, so that one that has run out ends a dry run too; a token with a line break in it is
    refused by its place in the list and is not printed. A run that breaks off while it drafts says how many drafts it
    leaves, for each holds what it names until somebody cancels it. **What it posts is for good,** and an item that it
    moved can never take an opening balance in that store: so never in production, and never with the stores or the
    items of the rehearsal. It refuses a shell whose `NODE_ENV` is `production` and prints the address it would write
    to, but the API does not say which environment it is, so that is for whoever runs it to read.
  - *Its figures on a developer's machine,* where the API and its database ran beside other work: ten requests of a
    hundred lines submitted at once, the slowest in 0.7 seconds; ten orders of a hundred lines, 2.1; five receipts of a
    hundred lines into one store, 1.2. All committed, and their numbers followed one another. The mark is five seconds.
    They show that the script works and that the postings do not stand in one another's way there; they settle neither
    criterion 13 of the re-detail nor criterion 8 of P2.
  - *There is no staging* (§1 there, corrected). The company has production alone, as its owner was told on 2026-12-02
    when they decided where the trial of offline use runs (ADR-043, decision 11), and the re-detail, like this design
    (§18.3.2), the plans of P2 to P4 and the entries above, asked for the measurement, the rehearsal and the owner's
    acceptance there. Each place of the re-detail that did now says where the thing can be tried, or that it cannot be
    measured until the owner names a place. *Still owed by the owner:* that place (no longer waited for: on 2026-12-28
    they chose to start the stores without the measurement and the rehearsal, §16.12).
  - *Working defaults, for the owner:* that a requester is not told that their request has closed; that one whose goods
    went back and came again hears twice that goods arrived; that a keeper who gets the key later is told of each order
    that is late at their store by then; that a keeper who approved an order, and so may not post its receipt, is told
    that it is late all the same, for a colleague may; and that whoever is the buyer, a requester and a keeper of one
    order hears as each.
  - *Seen, and left as it is:* the platform puts a notice in the inbox of an account that is disabled too, and these are
    no exception. And no act moves the delivery date of an issued order today, so that a late one is told of again after
    its date moves is tried only on a date that a test writes.
  - *The tests are two files more* (§12.2, corrected there): `administration-delivery-notices.spec.ts`, 14 cases of the
    receipts, the returns and the goods that will not come, each of which lists every notice that its act wrote; and
    `administration-late-deliveries.spec.ts`, 13 of the daily run, which the file calls by itself. The script has a spec
    of its own, `administration-contention-script.spec.ts`, among the module's, for the API's runner reads none under
    `scripts/`: 37 cases, against a server that the spec plays.
  - *Size:* about 750 lines of code and 2,630 of specs. A run of CI takes about 11 minutes.
  - *Files §13 there did not name* (added there): `procurement/purchase-orders/purchase-order-progress.ts`, and a
    comment in the audit file of the receipts and in that of the returns.
  - *Rollback* (RK-30; §15 there): revert the change, and not while P5.12 stands, which arms the late deliveries' task.
    Nobody is told of a delivery then, as before it. The templates stay seeded and nothing sends them; notices already
    sent stay, and a keeper's, if any was sent, opens nothing until the change is back.
- **P5 built, its start and its acceptance owed** (2026-12-28). Goods receipts, supplier returns, opening balances,
  stock adjustments and the ledger behind them are merged, in twenty-nine of the thirty pull requests of code of the
  re-detail's §3 ([administration-module-phase-5.md](administration-module-phase-5.md)): from the count that opens a
  store to the receipt that closes an order and the requests it ends, with their papers, files and notices. The
  thirtieth, P5.12, starts the stores: the owner gave the word on 2026-12-28, without a rehearsal, and it was merged
  once they said, the same day, that §15's steps 3 to 5 there are done (§16.12). Until then no ready-made role but the
  system administrator's could post an opening or a receipt, and no late delivery was told of. A "P5 closed" entry
  records the owner's acceptance here, with their words, when it is given.
  - *The criteria* (§16 there), as they now read. 1 to 12, 15, 17 and 22 to 24 are met, but for what P5.12 brings: the
    late deliveries' notice, which it arms (22), the pins of §12.3 that move with it (23), and its own entry here (24).
    14, 16, 18, 19 and 20 are met as far as a test can say, and each waits for a person: a keeper and the owner at the
    first store's first receipts, whoever prints the papers and the cards on a real printer, and whoever opens the files
    in Microsoft Excel. 14 waited for P5.12 too, for its case added to the storekeeper's role the key that receives,
    which the role has only since then (P5.12's entry, below). 21 was met as it read before P5.12. 13, the hundred
    lines, is not met: it cannot be measured without a place for it, and the owner starts the stores without it. 25 is
    the owner's.
  - *How they were checked.* Five readers read the code and the specs against each criterion's own words, 169 clauses,
    and one more tried to refute what they questioned: 128 held as they stood, and 41 were questioned. None is a fault
    of the API. Six were held by a test weaker than the clause. Three of them, the ledger's one door, are closed by a
    scan of every write call in its folder and of the whole API for whoever reaches it from outside; one, the sentences
    that say which act ends an order, by their words held in both languages. The five seconds of the contention script
    have had their case in its own spec since P5.11b's last mends, which came after the readers looked; and that the
    report of the events is a report and fails nothing is accepted, for each event of the module is held where it is
    sent. The rest are words, corrected, or owed by a person or to P5.12, as told below.
  - *The one fault that is mended* was on a page. No reader raised it, and P5.11b's documents had noted it as owed
    before P5.12: «بانتظار التوريد» said that nothing was still to come to the reader's warehouses while another branch
    was chosen in the top bar. It is mended with P5.11b, above.
  - *What the check corrected in the words,* for the most part. Two criteria named a file that does not hold them
    (3, 7), and four not all that does (6, 8, 19, 20). An opening's line whose cost nobody typed has no currency either
    (6); an act asked of an order in another state is answered with that state (8); an opening's pair has neither
    override nor delegate to be refused through (11); the audit trail says an opening's cost in clear (15); and the
    rehearsal had no goods that came before their receipt (18; §15 there).
  - *Two pull requests beside the thirty:* the module's older editors after a late answer (#1056), and its registers
    mended (#1065), each with its entry above.
  - *Size,* as added and removed lines over the thirty-three merges: +47,518/−4,959 of code and words, +94,086/−3,758 of
    tests, about two lines for each of code, and +6,085/−858 of documents. Each pull request states its own, and which
    files hold it together.
  - *CI* (RK-01), from the check runs on each merged head, as minutes from the first job's start to the last one's end /
    minutes of all the jobs together: the re-detail (#1040) 10.8 / 58.7, ADR-050 (#1041) 10.6 / 55.9, P5.1 (#1042) 11.1
    / 54.5, P5.2 (#1043) 11.0 / 56.9, P5.3a (#1048) 10.2 / 60.1, P5.3b (#1049) 9.5 / 53.6, P5.W1a (#1051) 11.0 / 54.7,
    P5.W1b (#1053) 10.2 / 63.5, P5.W1c (#1054) 10.6 / 53.4, P5.4 (#1055) 10.8 / 60.0, the older editors (#1056) 9.9 /
    56.6, P5.5 (#1058) 11.2 / 66.0, P5.W2 (#1059) 11.9 / 64.6, P5.6a (#1060) 11.6 / 63.9, P5.6b (#1061) 11.9 / 62.9,
    P5.W3a (#1062) 10.9 / 58.4, P5.W3b (#1063) 9.4 / 55.5, P5.7a (#1064) 10.9 / 58.1, the registers (#1065) 9.9 / 54.2,
    P5.11a (#1066) 11.2 / 55.0, P5.7b (#1068) 11.7 / 64.2, P5.8a (#1069) 9.3 / 55.0, P5.8b (#1070) 11.5 / 65.6, P5.W5
    (#1071) 14.6 / 65.7, P5.W4a (#1072) 12.1 / 66.0, P5.W4b (#1073) 12.0 / 66.6, P5.9 (#1074) 11.9 / 64.5, P5.10a
    (#1075) 11.8 / 65.8, P5.10b (#1076) 21.5 / 62.1, P5.W6a1 (#1077) 12.0 / 63.0, P5.W6a2 (#1078) 15.9 / 74.5, P5.W6b
    (#1079) 12.3 / 68.7 and P5.11b (#1080) 12.7 / 68.5. A run stays near eleven minutes. #1076's is long because of its
    one re-run: the gold portal's database elected no primary, and the shard passed the second time. The slowest job is
    a shard of the API's integration specs in all but three: the second of the four in seventeen, the first in nine, the
    third in three and the fourth in one. The three are the API's unit specs in #1049, the web's in #1063, and the
    static gates and the build in #1078.
  - *The owner's answers* (§16.12). P5Q-1 and P5Q-9, on 2026-12-27, each its recommendation; and on 2026-12-28 the fact
    that P5Q-2 asks for: nobody has worked on the system in this department yet, so no real order was issued from ECMS
    and no goods came on one. The same day they chose to start the stores with no rehearsal and with nothing timed. None
    yet to P5Q-3 to P5Q-8, nor to P4Q-1 to P4Q-9: what was built on the recommendation stands.
  - *To put to the owner with the close's report:* the working defaults of the re-detail's §2 and those that the entries
    above name; the readings of its §1.2, with the four that depart; that one keeper alone can lower a store's stock by
    a return; that whoever reads the audit trail reads an opening's cost there; what a balance does not show until P6;
    and that the first run of the late deliveries tells of every order that is late by then.
  - *Owed before a store starts* (§15 there, steps 3 to 5; step 2 is left out by the owner's word), and done by their
    word of the same day (§16.12): each item's kind and unit read once more; the storekeeper's role taken off whoever
    holds it, and then the chain of the adjustments; and the opening's two holders, and who keeps the stores of each
    branch. *Owed beside those steps:* the list of who holds the ready-made roles, which §3 there wanted read before
    P5.2, asked for since 2026-12-22 and not recorded, though roles have widened since, six of them in this phase. P5.12
    widens three of the six again.
  - *Still owed from before.* The owner's acceptance of Phase 1 (criterion 9), P2 (15), P3 (15) and P4 (17); P2's 8, the
    contention run, which has no place either; and P3's comparison and P4's register opened in Microsoft Excel. Neither
    has a file to open yet, for nothing real is written in them (§16.12): the first real ones will be opened.
  - *Rollback* (RK-30): this entry comes with tests and documents alone, so a revert changes nothing that runs.
- **P5.12 built** (2026-12-28), the start of the stores, on the owner's word of that day (§16.12). It waited, green,
  until they said that §15's steps 3 to 5 of the re-detail are done, and is merged on that word (§16.12). Two keys join
  the ready-made roles: `administrationGoodsReceipt.create` the storekeeper's, and `administrationStock.openBalance` the
  affairs manager's and the master-data administrator's. And the fifth daily task is armed,
  `administration.lateDeliveries`, at the hour of the other four.
  - *Why it waits for those steps.* The boot sync gives a role's new key at once to whoever holds the role. A keeper who
    receives before the store is counted moves the item, and its opening is then refused for good. No code keeps the two
    in order: the storekeeper's role does, which nobody holds in a branch before the openings of its stores are posted
    (§15 there, steps 4 and 7).
  - *What stands in the rehearsal's place* (`administration-store-start.spec.ts`): people who hold one ready-made role
    each and no other key do the acts of §15 there in their order. The master-data administrator writes the count less
    what came on an open order, and may not post it; the affairs manager posts it. The keeper receives that delivery and
    the next, which was typed one too many and closed the order; an entry error opens it again and the last one closes
    it; a damaged one goes back; what left on paper leaves by an adjustment that the manager approves. The balances end
    as the shelf does and the integrity report finds nothing. The others are refused the opening and the receipt, and
    the keeper the decision of their own adjustment. It is a test's data on a test's database: what a person makes of
    the pages, of the papers and of a real count is still not tried.
  - *The first run of the task* finds no order today, for none was issued (§16.12). It tells of whatever is late by
    then.
  - *Tests.* The spec of the manifest holds who has the two keys, that no key of the module is out of every bundle, and
    the task; the case of the keeper alone (criterion 14 there) signs in with the role and no key beside it; and the
    late deliveries' last case has the scheduler run the task by its name.
  - *Files §13 there did not name* (added there): a comment of `purchase-order-sweeps.ts` and of the orders' `index.ts`,
    and the lines of the bounded contexts and of the module hierarchy.
  - *Rollback* (RK-30; §15 there): a revert takes the two keys off the roles at the next boot and disarms the task, and
    leaves what was posted. The stores that have begun can then receive nothing, which is §15's lasting way to stop them
    all; so once a store has begun, a fault is mended forward. To stop the stores of one branch, with no deploy, the
    storekeeper's role is taken off whoever holds it there.
- **P6 re-detailed** (2027-01-01). Phase 6, material requests, stock issues and stock returns, is re-detailed in
  [administration-module-phase-6.md](administration-module-phase-6.md), as §18 and §21 ask, under the owner's adoption
  of every recommended default (§16.12) and their word to start it, «ايوة كمل المرحلة السادسة كامله». Its drift check
  read `main` at `e48831991`. It plans nineteen code pull requests, ten of the API and nine of the screens. The first,
  P6.0, moves what a purchase request and a material request share, and adds nothing. What corrects a posted document is
  built before what posts it, and the ten new keys join the ready-made roles in the last slice, P6.8. It raised seven
  business questions, P6Q-1 to P6Q-7; each is built as a working default, its own recommendation, and none holds a slice
  up. The owner is told of all seven as the re-detail merges, and again at the close.
  - *The design review*, Full preset, on 2027-01-01, had two rounds and a second run of its last stage: 152
    findings, one of them a Blocker, a department that the movements' file was to name and nothing kept. Every one that
    was valid is fixed; one is accepted, two nits are declined, and none is contested or left open (the re-detail's
    §18).
  - *Departures from the plan of record*, each with its rejected alternative in the re-detail's §1.3 or §1.5: a request
    has no reason and no needed-by date, and no paper; the recipient is checked at the draft and at the posting; the
    keeper's list is the requests' own register; consumption is counted by the department that asked, whoever took the
    goods; none of the three registers has a file; and no pair separates whoever approves a request from whoever issues
    it.
  - *Corrections to the frozen text.* P6 reads these as shown, and the re-detail cites them as C1 to C10; the design
    files are not edited:
    - C1: §5.8 lets a remainder cancel pass whatever drafts stand; one that would close the request waits for a draft
      issue on it.
    - C2 and C3: §2.6 gives a material request four indexes; it has a fifth, by its state and its issue state, and the
      register's ends in the day of creation.
    - C4: §15.4 reads a leaver with their exit's date; the state `exited` is the whole test.
    - C5: §14.5 puts a report of issues in P6; it comes with the other reports, in P9.
    - C6: §2.6 and §8.2 give an issue, its event and its index the recipient's department; they carry the asking
      department too, and the index is on that one.
    - C7: §5.8 tells the approvers alone of a cancel; the requester is told when somebody else ended their request.
    - C8: §18.3 names no route for the store list, a request's issues or a return's files; there are three.
    - C9: §7.8 adds up the keys of the people's list; each document asks it within its own key.
    - C10: §9.3 signals a request from a posted issue alone; a draft issue and a posted return signal it too.
- **P6.0 built** (2027-01-02). What a purchase request and a material request share has one place, as the P6
  re-detail's §3.1 lists it, before the second of them is written: the rules of a request's lines over the counter that
  served them, who may cancel or withdraw, a request's attachments and its requester; and in the contracts a line, a cut
  and a remainder. So have the two steps that the decisions of a purchase request, an order and a stock adjustment each
  held a copy of: loading what somebody decides, and telling whoever decides next. No route, key, page, word or answer
  changes. The code is some 270 lines longer for it, comments and what each document hands in; what it saves comes with
  the material request. Where the code had to choose:
  - *A decision of a request meets its state and its version inside the load now,* where the order's and the
    adjustment's always did. The answers and their order are the ones they were: the integration specs of the three
    features pass unchanged.
  - *What `shared/` may not import is handed in.* The requester is read through the directory, so they are in
    `people/requester.ts`; the two steps of a decision are given each document's loader, notices and states.
  - *A retired store is refused in one place,* which names the document. The adjustment and the opening balance each
    had the words.
  - *The guards follow the text.* Four specs that read a feature's source for a rule now ask it of the shared file, and
    of each feature that it hands the file its own keys and states. `line-cuts`, `withdrawal` and `decision-steps` have
    specs over a document that is none of the three, so nothing there can come to know one of them by name.
  - *Rollback* (RK-30): a revert changes nothing that runs, until P6.1 stands on it.
- **P6.1 built** (2027-01-02). The material request as a draft, as the P6 re-detail's §4.1 to §4.4, §6.1, §6.2, §7.2,
  §7.3 and §9.1 say: written on a store of its requester's own branch, edited by them alone, given its files, and
  cancelled or withdrawn; its register, its record and the acts it offers; the stores its form may offer, and the item
  list, which its key opens; the keys `administrationMaterialRequest.view`, `.create`, `.edit` and `.cancel`, with
  their page; the topic; the unit an item keeps while a request names it, and the store a request holds from retiring.
  Nothing is submitted before P6.2. Where the code had to choose, or does other than the re-detail says:
  - *The collection has every field of §6.1 at once,* the approval's, the issue's and the remainder's among them, so no
    later slice adds a field to a request already written. The same goes for the state table, whose nine rows ship whole.
  - *An edit asks the store again,* as a create does (§4.2), and copies its name afresh: a draft on a store that has
    retired since is not saved until it names another.
  - *A line keeps its id, and its counters with it,* when an edit sends the id back; a line sent without one is new.
  - *A cancel's write is the draft's own,* under the draft's condition, and its miss is read again in the cancel's words.
    P6.2 gives the cancels of a submitted and an approved request a write of their own.
  - *None of the module's ready-made roles holds the keys* until P6.8 (§9.1). Three checks that want every key in a role
    name these four as waiting, and fail for any other key that no role has.
  - *Files §13 did not give this slice,* changed there: `shared/refusals.ts`, where the refusal of a line that is not a
    stock item or names a stored line twice now stands for two documents, and the adjustment's rules, which ask it there.
  - *Rollback* (RK-30): revert the change. The drafts stay in a collection that nothing reads, and hold no number and no
    stock; an item they name may change its unit again, a store they ask may retire, and the four keys leave the
    managed roles at the next boot.
- **P6.2 built** (2027-01-02). The material request decided, as the P6 re-detail's §4.1, §4.2, §4.4, §7.2, §7.3, §10 and
  §11 say: submitted under its number to its department's chain; decided rung by rung, with cuts; returned, its cuts
  folded; cancelled by the key's holder while nothing was given out of it, and withdrawn by its requester until the
  first decision; the list of what awaits a decision; the key `administrationMaterialRequest.approve`, which opens a
  request too; four events; eight notices and the daily task `administration.materialRequestApprovals`; its row, its
  decision, its note and its figure on senior management's page. Where the code had to choose, or does other than the
  re-detail says:
  - *Two cancels have two writes.* A draft's is held to the draft's condition, P6.1's. A submitted or an approved
    request's is held to its status, its version **and** to nothing given out of any line, so an issue that lands
    between the read and the write leaves it standing even where the version did not say so (P6.5 gives the issue).
  - *A cut is counted in the decision's own write,* as an increment of each line it names, so no decision reads a
    quantity and writes it back.
  - *The refusals of a submission keep §4.2's order:* the store before the lines, the lines all at once, then the units,
    then the chain. A number is taken only once all of them have passed, inside the transaction that submits.
  - *Its acts answer 204 to whoever may not open it,* an override's holder with no reading key, and a requester whose
    only key is `.create`, as the stock adjustment's do.
  - *Files §13 did not give this slice,* changed there: `rfq-sweeps.spec.ts` and the integration spec of the late
    deliveries, which count the module's tasks too, as §12.3 now says; and the test world of the stock adjustments,
    whose writer of a chain now takes the document's type. The executive module's design changed in more than the one
    key §13.3 gives it, for it counts the decisions and the figures of its page.
  - *Rollback* (RK-30): revert the change. A request that was submitted stays in the state it had, under its number,
    and nothing moves it until the change is back; it still holds its store and its items' units. Cancelling those
    that wait first leaves none behind. The chains written for it in Settings stay, and decide nothing.
- **P6.W1a built** (2027-01-02). The material requests have their register «طلبات الصرف», their record, and their place
  in the page of what awaits a decision, as the P6 re-detail's §9.3, §9.4 and §13.2 say, with the navigation row, the
  home page's tile and the count of those awaiting a decision. A purchase request that the system cancelled will say
  «النظام» too (§7.10). Where the code had to choose, or does other than the re-detail says:
  - *The screens are read only.* The record draws no button for an act, whatever the server lists: the dialogs come
    with P6.W1b, and the editor with its two buttons with P6.W2. The one thing written here is a draft's files, whose
    card every document shares. Until P6.W2 the register is an empty list for whoever holds its key.
  - *The register takes `departmentIds`,* a comma list, where P6.1 took one `departmentId`. A request is filed on its
    requester's copy of a department, one a branch, so the box of a company's department asks for all of its copies, as
    the purchase requests' does. Nothing had read the one it replaces.
  - *What is the same for any request is said in the purchase requests' words,* and by their pill: the statuses, the
    facts and steps of a record, the columns, the filters and the words of its files. None of them names the kind. What
    is the request's own has words of its own: what was issued, what is left, its empty lists, its unit that changed,
    and what a file of it may be. §13.2's `MaterialRequestStatusBadge` is not written.
  - *What was issued is said once the request is approved or closed* (`MR_SAYS_ISSUE`), as a state in the register and
    as two figures on the record. Before that nothing can be issued, and one rejected or cancelled never will be: the
    register says «—», and the filter by that state does not find it, for every draft is kept as not issued too.
  - *The register draws no box of warehouses for whoever may not search them.* The stores' own registers say in its
    place which right is missing. Here that reader is most of the audience, for the coordinator of a department holds
    no warehouse key (§9.1), and the sentence would stand on every visit. A warehouse that an address holds is a chip.
  - *The register has no «بانتظار الصرف» button yet.* It is the keeper's list, and comes with the issues it leads to
    (P6.W3a), as §13.2 has it.
  - *The home's count of the purchase requests now says which they are:* «طلبات شراء بانتظار قرار ضمن نطاقك», for two
    documents are called a request since. It replaces the words that the owner's answer D4 kept (§16.12), which were
    true while there was one; the owner is told in the phase's report.
  - *Lifted:* `components/DepartmentFilter.tsx`, from the purchase requests' register, which draws it as it did; its
    spec is unchanged.
  - *Files §13 did not give this slice,* changed there: the contract of the warehouses and the request's service, for
    `departmentIds` and for what an issue state finds; and `api/administration-keys.ts`, for the keys of the lists.
  - *Rollback* (RK-30): revert the change. The navigation row stays in the menu, and opens nothing, until it is back.
    The register's query takes `departmentId` again and refuses `departmentIds`, which only a page left open sends.
- **P6.W1b built** (2027-01-02). A material request is submitted, decided, returned, cancelled and withdrawn from its
  record, as the P6 re-detail's §9.3, §9.4 and §13.2 say. Where the code had to choose, or does other than the
  re-detail says:
  - *The dialogs are the purchase request's.* Each is one component for either kind, handed the kind's write and the
    words of its refusals; `MaterialRequestActionDialogs.tsx` hands them a material request's. What a dialog does with
    a version that moved, with what was typed and with a late answer is written once. The purchase request's own specs
    pass over it unchanged but for two cases that read its source text.
  - *The titles, questions and outcomes are said in the purchase requests' words,* for none of them names the kind (as
    in P6.W1a). A refusal has words of its own only where the kind, or its warehouse, is what it is about.
  - *`lib/material-request-refusals.ts` is written here, and not with the editor* (§13.2 gave it to P6.W2): a
    submission refuses the same lines that a save does. The editor adds which of them stand beside a box.
  - *A line's refusal names its item,* as the stock documents' do, and not its number, as the purchase requests' do:
    the record numbers no line.
  - *A submission refused over an item, a store or a unit re-reads the record,* which marks a retired item and a
    changed unit behind the dialog; what else holds it back is said in the refusal alone. A cancel refused because
    something was issued re-reads it too, for that refusal may come with no version moved. The other acts re-read only
    when the request has moved on.
  - *A cancel refused because something was issued says that,* and not that the request moved on, also where the issue
    gave out all that was left and so closed it (`materialCancelGoneKey`).
  - *The purchase requests' Arabic says «مسار الموافقة» and «خطوة»,* as every later document's does, where it said
    «سلسلة اعتماد» and «مستوى»: six strings, three of which a material request's record shows beside the chain's own
    panel, and the general sentences of three refusals of an approval.
  - *The edit has no button yet,* though the server lists it: its editor comes with P6.W2.
  - *Rollback* (RK-30): revert the change. The record is read only again. Whoever holds a key can still act through the
    API, and nothing written from the page needs it back.
- **P6.W2 built** (2027-01-02). A material request is written on screen, from the register and from a draft's record, as
  the P6 re-detail's §9.2, §9.4 and §13.2 say. Where the code had to choose, or does other than the re-detail says:
  - *The store is a short list, not a search.* A requester need hold no key of the warehouses, so the box offers what
    `GET …/warehouses` answers, whole. A chosen store that is not in the answer stays named, and the box says so at
    once, since every save is refused until another is chosen. Of a draft it is said to be retired, for a draft's
    branch is its own for good and so is a store's. A new request's list follows its writer's branch, and they may have
    been moved since, so it says only that the store is no longer among the active ones of their branch. Where the
    answer is empty the box says that, whatever a refusal said, and whom to ask: there is none to choose instead.
  - *A new request opens no form before that answer comes.* It is where the server says who may begin none, and the page
    says it in the refusal's own words, with the way back to the register. So does a branch with no store to ask.
  - *A draft opens without it.* If the stores cannot be read, the box names the draft's own store alone, a red box
    offers the read again, and everything else of the draft can still be changed.
  - *A save asks for the store alone, and for what each line that stands lacks.* A request with no line is saved as a
    draft, as the API allows, and the submission asks for the lines.
  - *An item retired since is advice and not a refusal,* in amber under its box: a save takes the line that has it, and
    the submission does not. `LineItemBox` takes that word, and the stock documents' editors do not use it.
  - *A refusal is worded for where it is read.* The record's dialogs say "edit the request and choose another
    warehouse"; the editor says only what is wrong with the box that it stands at.
  - *The merge of a draft's lines is one,* `lib/stock-line-merge.ts`, out of the adjustment's form: the kind and
    the reason of an adjustment's line, one value, are handed to it as a box of its own. The adjustment's specs pass
    over it unchanged.
  - *The empty register names the button,* to whoever may press it. Its seven siblings name theirs, or say where one
    is begun.
  - *Rollback* (RK-30): revert the change. Drafts that were written stay, and are read, submitted and cancelled from
    their records.
- **P6.3 built** (2027-01-02). The stock issue as a draft, as the P6 re-detail's §4.1 to §4.4, §6.2, §6.6, §7.2, §7.3,
  §7.5 and §9.1 say: written on an approved request by whoever gives goods out of its store, whatever department asked;
  edited, and cancelled; its register, its record and the acts it offers; what is left to issue of a request, with what
  the store holds; the issues of one request, for whoever reads it; the recipient's box; the keys
  `administrationStockIssue.view` and `.create`, with their page; the topic; the store a draft holds from retiring, and
  its request from a cancel; and the notice `readyToIssue`. Nothing is posted before P6.5. Where the code had to choose,
  or does other than the re-detail says:
  - *The collection has every field of §6.2 at once,* the posting's, the paper's and the returns' among them, so no
    later slice adds a field to an issue already written.
  - *A request's cancel writes first and asks after,* in one transaction: then a request that ended or moved meanwhile
    says that, and one that a draft holds back is left as it was. A submitted request can have no issue, and no question
    is asked of it.
  - *A draft may still meet that cancel,* between its request's read and its own write. It is left on a request that
    gives nothing out, where its record says so, no edit is taken, and its keeper cancels it (§7.5).
  - *A recipient's reach is asked when a save names somebody new.* The draft's own recipient, named again, is refused
    only once they have left: another keeper may have chosen them within a wider reach. The recipient's copy is HR's as
    of the save that names them; the store's is taken afresh by every save.
  - *What the store holds is told to whoever could write the issue,* in the record as in `issuable-lines`, and to no
    other reader of either (§1.3 item 8).
  - *`issuable-lines` of a request that is not to be issued answers with no line and no draft,* and is no refusal:
    whoever opens the form from an old page is told there. Out of reach, or under another branch in the top bar, it is
    a 404.
  - *The register filters by `departmentIds`,* as the requests' does since P6.W1a, and not by one id.
  - *The people's reads take `for`, and answer by the keys of that document alone.* The gate is the keys of both;
    whoever holds only the other document's is refused. A page left open asks with no `for`, which is the warehouse's.
  - *Files §13 did not give this slice:* `shared/draft-refs.ts`, which names a draft by its writer and its day, out of
    the goods receipt's rules, which now ask it there, as do its service and its receivable lines;
    `people/person-copy.ts`, the copy of a person as a store's document keeps it, with its line in `people/index.ts`;
    `material-request-readers.ts`, the reads of a request that the issues are handed; the request's controller and its
    desk, for what its acts are judged by; `WarehouseFormDialog.tsx`, which tells the picker whose box it is; and the
    words below, in `i18n.ts`, `lib/material-request-refusals.ts` and `MaterialRequestActionDialogs.tsx`.
  - *The request's page says what holds its cancel back,* under the button and in the dialog that was refused, by the
    draft's writer and its day, as an order's page does of a draft receipt; for the page is in use since P6.W1b. It
    draws no button for the issue, which the server lists from now on, before the issue's editor is there (P6.W3a).
  - *Rollback* (RK-30): revert the change. The drafts stay in a collection that nothing reads, and hold no number and no
    stock; a request that one stood on may be cancelled and its store may retire, and the two keys leave the managed
    roles at the next boot.
- **P6.4a built** (2027-01-02). The stock return as a draft, as the P6 re-detail's §4.1 to §4.4, §6.3, §6.6, §7.7 and
  §9.1 say: written on a posted issue by whoever takes goods back into its store; edited, and cancelled; its evidence;
  its register, its record and the acts it offers; what may still come back of an issue; what the issue's record says of
  its returns, and the act `return` it offers; what came back, beside what was issued, on the request's page; the
  returner's box; the keys `administrationStockReturn.view` and `.create`, with their page; the topic; and the store a
  draft holds from retiring. Nothing is posted before P6.4b, and no issue is before P6.5, so there is none to write a
  return on yet: the tests plant theirs. Where the code had to choose, or does other than the re-detail says:
  - *The collection has every field of §6.3 at once,* as the issues' has, the posting's and the paper's among them.
  - *What an issue refuses of an edit's lines is said of a draft that still stands.* The draft is read again before that
    refusal is given: of two presses of one posting, the later would otherwise be told that its own goods had come back
    already (P6.4b).
  - *The reach over a returner is not asked twice,* as over a recipient: whoever received the goods is taken wherever
    they work, and so is the draft's own returner named again.
  - *A store or an item that has retired refuses no draft.* What went out may come back; the store is asked by the
    posting, and a line whose item is counted in another unit now says so (`unitNow`).
  - *`returnable-lines` opens under either of two keys, each within its own reach:* the first that finds the issue
    answers. It is refused of an issue that is not posted, as a save is, and is an empty list of one whose goods have
    all come back. Whoever opens returns and writes none has no use for it, and is refused.
  - *The act `return` is offered while something may still come back,* to a holder of the returns' key, and disabled
    with `outOfReach` where that key does not write. It moves no status of the issue's, and no screen draws it before
    P6.W4a.
  - *The register filters by `departmentIds`,* as the issues' does.
  - *A request is told of a return by `of-request`'s lines alone* (§6.6). A draft return signals its own topic and
    nothing else, for it changes nothing that an issue or a request says.
  - *Files §13 did not give this slice:* none. `-of-request.ts` did not change, since `stock-issue-rules.ts` builds its
    answer, nor did the web's `people-api.ts` and `people-queries.ts`, whose `for` takes its values from the contract.
  - *Rollback* (RK-30): revert the change. The drafts stay in a collection that nothing reads, and hold no number and no
    stock; a store that one held may retire, and the two keys leave the managed roles at the next boot.
- **P6.4b built** (2027-01-02). A stock return posted, as the P6 re-detail's §4.4, §7.7, §7.11 and §10 say:
  `POST /stock-returns/:id/post`, under the one key that writes it. In one transaction it takes its number, raises what
  came back of its issue's lines, and puts the goods into the stock, damaged and sound. After it, its row, `return`, the
  signals of the return, the stock, the issue and the request, and the event `administration.stockReturn.posted`. It is
  the fifth document that moves stock, and `issueReturn` the seventh kind of movement, with its words on the stock pages
  and in their files. No issue is posted before P6.5, so there is none to post a return of yet, and the tests plant
  theirs. Where the code had to choose, or does other than the re-detail says:
  - *A second press hears that it is posted,* and never that its own goods had come back already: before any refusal of
    the lines the draft is read again and answers first, and inside the transaction the return is written before its
    issue. What the issue refuses is asked twice, by one rule, as a supplier return's receipt is (P5.7b).
  - *The returner is read again with no reach asked.* The draft took them within its writer's, and whoever posts may be
    another. One who has left is taken; one whom HR no longer has is told, 404.
  - *The request hears of a return and is not asked:* its page shows what came back, so its topic is signalled.
  - *The store's name on a return is its last save's,* as a supplier return's is; the posting asks its store for its
    keeper alone. The keeper's and the poster's names are for the paper (P6.6), and no record shows them.
  - *A return tells nobody and sends no minimum,* for it brings goods in. Its kind joins the documents that
    `administration.item.belowMin` may name all the same, whose list follows the stock's documents.
  - *What moves one item stands in two rows of four above the movements,* `StockMovementsPage`, where six kinds stood in
    one: the strip has room for six, and P6.5 makes the kinds eight. The second row costs 60 px, so the page's frame
    scrolls on a window of 1366 or 1024 by 768 too, and no longer only on one of 1280 by 720 (P5.W1a).
  - *Until later slices:* a return's line gives its reason in no words on the page (P6.W4a), though in the file it does;
    the integrity report names a return by its movement's word, and as text, until it has a paper and a page (P6.6,
    P6.W4a); the item's card says nothing of the other side of a return (P6.5), before which no movement of one exists.
  - *Files §13 did not give this slice:* `pages/StockMovementsPage.tsx`; `stock-issues/stock-issue-audit.ts`, the one
    signal of an issue and its request; `stock-issue-returnable.ts`, whose two reads moved to `-returning.ts`; a comment
    of `shared/line-moves.ts`; and the item card's other party, `reports/card-export.ts` and `lib/stock-card-view.ts`,
    where why goods came back stood as whom they came from.
  - *Rollback* (RK-30): revert the change while no return is posted, which none can be before P6.5 is merged. Once one
    is, its movements are of a kind that the older code does not know.
- **P6.5a built** (2027-01-02). A stock issue posted, as the P6 re-detail's §4.4, §7.4, §7.6, §7.11 and §10 say:
  `POST /stock-issues/:id/post`, under the one key that writes it. In one transaction it takes its number, counts what
  went out on its request's lines, closes the request when nothing of it is left, and takes the goods off the stock.
  After it, its row, `assign`; the request's, `complete`, when it closed; the signals of the issue, the request and the
  stock; the notice `issued` to whoever asked; `administration.materialRequest.closed`,
  `administration.stockIssue.posted` and, of an item that it took to its minimum, `administration.item.belowMin`. It is
  the sixth document that moves stock, and `issue` the eighth kind of movement. Where the code had to choose, or does
  other than the re-detail says:
  - *P6.5 is two pull requests.* This one posts an issue. P6.5b is the remainder cancel under its two keys (§7.5), the
    asking department on an item's card and in the movements' file, and the three checks of the integrity report that
    compare the request's and the issue's counters (§7.11). The phase's code slices are twenty, no longer nineteen.
  - *Two hints of §7.6 are left to the ledger,* whose own refusals say the same inside the transaction: a store that is
    retired and an item whose unit changed. The draft and the request both hold the store, and the request holds the
    units, so neither is met but by a write in the database. Whether a store still keeps an item at all is asked with
    what is on hand, for nothing holds that while the item has never moved: one that no store keeps any more is refused
    as such, and not as a shortage of it, at an adjustment's last approval too.
  - *What is refused is said in one order:* who takes the goods, the lines of the issue, its request, and last what is
    on hand. A second press hears that the issue is posted, and never that its own goods ran out.
  - *The request is asked twice, by one rule,* as a return's issue is (P6.4b): before the transaction as a hint, and
    inside it after the claim on its lines found nothing, when it says which line, and why.
  - *The recipient is read again, and their name copied as of the posting;* one who has left is refused, and one whom HR
    no longer has is told, 404. The names of the poster and the keeper are for the paper (P6.6), and no record shows
    them.
  - *The number of the issue that completed a request is on the request's `complete` row alone.* An issue that leaves
    something to issue signals the request and writes it no row: the issue's own row says what went out of it.
  - *The notice is the request's own,* `notifyIssued` in `material-request-notices.ts`, and §13.1's
    `stock-issue-notices.ts` was not made.
  - *The tests of issues and returns post their issues for real.* What P6.3 and P6.4 had written by hand in the
    collection is gone, but for the few states that no route can reach yet.
  - *Files §13 did not give this slice:* `material-request-readers.ts`, whose read takes the transaction, and the web's
    `lib/stock-integrity-view.ts`, where the issue is named by its movement's word until it has a paper and a page
    (P6.6, P6.W3a); `pages/MaterialRequestDetailPage.tsx`, where a request says the day it closed, which nothing did
    before; and `catalog/items/item-posting-facts.ts`, whose read may come before a transaction.
  - *Rollback* (RK-30): revert the change while no issue is posted. Once one is, its movements are of a kind that the
    older code does not know, and a fault is mended forward.
- **P6.5b built** (2027-01-02). What is left of a request, ended, and what the reports say of issues and returns, as the
  P6 re-detail's §4.4, §7.5, §7.11 and §10 say: `POST /material-requests/:id/cancel-remainder`, which whoever holds the
  cancel of requests or the writing of stock issues may ask, and which the first of the two that reaches the request
  does. In one write it cuts what is sent, or all that is left, and closes the request when nothing is. After it, its
  row, `cancel` with its scope, its key and its cuts; the notice `unissuedCancelled` to whoever asked, when somebody
  else did it; and `administration.materialRequest.closed` when it closed. The asking department stands on an item's
  card, a field beside the supplier's, and in the movements' file, a column of its own; and the integrity report
  compares three figures more. Where the code had to choose, or does other than the re-detail says:
  - *Which of the two keys the act runs under is asked in one place,* `remainderDoorOf`, by the act and by the record
    that offers it, so the button never names a key that the act would not use. The department's is asked as its own
    routes ask it, with what the top bar chose; the store's key must write in the whole of its branch.
  - *A draft issue is asked about after the write, inside the transaction,* as the cancel of a request asks (P6.3), and
    only where the cut leaves nothing. A draft may still meet that cut, between its request's read and its own write, as
    it may a cancel (P6.3): it is left on a closed request, and its keeper cancels it.
  - *A second cut of one request overwrites the four fields that say who made the first.* The audit log keeps both, and
    the record shows the last (§6.1).
  - *The departments of movements are registered,* as §7.11 says: the issues and the returns each tell
    `warehouses/stock/movement-departments.ts` how to name theirs. The item's card asks the same registry, so
    `reports/` imports neither for it.
  - *`fullyIssued` reads «لم يبقَ منه ما يُصرف»,* as an order's `fullyReceived` does: a request may come to it with part
    of it issued and the rest cancelled. A purchase request's `fullyOrdered` still says «مدرج بالكامل في أوامر الشراء»,
    though its remainder can be cancelled too: that is older, and is left for the slice that next touches its screens.
  - *A document that no reader finds leaves its cell empty,* and a read that fails is an error, as of the other names.
  - *The report's two kinds of request are compared by one check,* `requests`, whose words on the page speak of both;
    and `returnedQty` says «المرتجع», for a receipt's line and for an issue's (§3).
  - *The item's card shows the department with the returns' screens* (P6.W4a): the page draws the other side of the two
    kinds empty until then, and its file names it from now on.
  - *Files §13 did not give this slice:* `procurement/purchase-requests/purchase-request-reports.ts`, where `bought` is
    now `served`, a word for both kinds; `shared/test-hooks.ts`; and the web's `lib/material-request-view.ts` and its
    fixtures, for the act and the four fields.
  - *Rollback* (RK-30): revert the change. What it wrote are fields and quantities that the older code reads and
    counts; a request that it closed stays closed.
- **P6.6 built** (2027-01-02). The papers of a stock issue and of a stock return, and the signed copies of both, through
  the API alone, as the P6 re-detail's §4.3, §6.6 and §8 say. `POST /:id/print` of either answers with all that its
  paper says, as data: the issue's is a paper of record, counted and audited, under a key of its own,
  `administrationStockIssue.print`, which no ready-made role holds before P6.8; the return's is a form under its
  `.view`. A posted one of either takes a signed copy, by the three routes that a goods receipt has. No page prints or
  files any of it before P6.W5b. What P5.9 settled of a receipt's paper, of a return's form and of their copies holds
  for these two: the count comes before the paper that says it, a lost audit row refuses no print, and a copy raises
  the version, which a print does not. Where the code had to choose, or does other than the re-detail says:
  - *A return of an issue posted while that issue's copy is being filed makes the copy stale,* since it writes what came
    back on the issue's lines: 409, and it is filed again. The other way round both stand.
  - *An issue's files are closed to a write while it is a draft,* for it has no list of them (§4.3): a receipt's and a
    return's are open then, for their evidence.
  - *A preview names the recipient as the draft's last save had them,* and no keeper and no poster, whom only the
    posting names. A paper of record asks HR for nothing.
  - *The return's paper names whoever brought the goods by their name alone,* as §8 says; the record has their code, job
    title and department.
  - *The eleven cases of a signed copy's life are one file,* `tests/integration/helpers/signed-copies-cases.ts`, which
    the receipts' and the supplier returns' suite and the new one of these two both run.
  - *Both papers print the notes of the whole document* beside those of its lines, as the receipt's and the supplier
    return's do; §8 now says so.
  - *Rollback* (RK-30): revert the change. The counts of an issue's prints and the links to the signed copies, of issues
    and of returns, stay stored and are read by nothing; the filed copies stay in Files.
- **P6.7 built** (2027-01-02). What a leaver leaves behind, as the P6 re-detail's §7.9 and §7.10 say: the module's first
  event subscription, which writes a row in the history of each store whose named keeper has left, and its seventh daily
  task, which cancels the drafts of leavers. No route, no key and no screen is new, and the records of both kinds of
  request already say «ألغاه: النظام» of a cancel by nobody (P6.W1a). Where the code had to choose, or does other than
  the re-detail says:
  - *The cancel is written once,* in `shared/leaver-drafts.ts`, for both kinds: the words, the null canceller and the
    version are the same of each. A kind hands over its collection and its audit row, in a `-leavers.ts` of its own.
  - *The log counts drafts and not people,* one line a kind, as every daily task of the module counts what it read.
  - *The directory is asked about the requesters of each page together,* before the first of them is written. Somebody
    marked as having left after that is read the next morning.
  - *A failure to ask HR fails the task,* which the scheduler then runs again: an answer that names nobody is not a
    failure, and cancels nothing.
  - *The query for a keeper's stores names the `$type` of its partial index,* as that of an RFQ's orders does: an
    equality alone read every store.
  - *Files §13 did not give this slice,* added there: the two `-leavers.ts`; `shared/nobody.ts`;
    `shared/approval-host.ts`, whose read of a page now serves the drafts too; and `people/people.service.ts`, which
    says who has left. The two services did not change. HR's `separation-closeout.spec.ts`, which names whoever listens
    to an exit, names the stores' listener too.
  - *Rollback* (RK-30): revert the change. The drafts that were cancelled stay cancelled, with their reason, and the
    rows stay in the stores' histories; the index is dropped by hand, or left.
- **P6.W3a built** (2027-01-02). The stock issues have their register «أذون الصرف», their record with a draft's cancel,
  and their place on a material request's record, as the P6 re-detail's §9.2 to §9.4 and §13.2 say, with the navigation
  row, the home page's tile, the keeper's list «بانتظار الصرف» and its count. Where the code had to choose, or does
  other than the re-detail says:
  - *A request's issues are kept under the request* in the page's memory, and not under the issues: who asked for the
    materials may hold no key of the issues, joins no room of theirs, and hears the request's signal alone. Their card
    is read again with the record that stands over it.
  - *The record reads the request again when its issues are refused.* Then the request is out of the reader's reach, and
    its own read says so. A read that failed is no refusal, and the card offers it again.
  - *The record draws the cancel alone,* whatever the server lists, for it draws no act that has no screen yet: the
    edit comes with P6.W3b, the posting with P6.W5a, the paper and the signed copy with P6.W5b, the return with P6.W4b.
    The request's record has no «صرف» button before P6.W3b, for the same reason.
  - *What is left and what is on hand are columns only while the server tells them:* of a draft, and the second to
    whoever could write it. A line that gives more than either is marked in amber and not refused, as the save of a
    draft takes it. Once the request takes no issue the note above says so, and no line says it again.
  - *The register names the department that asked as the record does,* «الإدارة الطالبة», where the requests' register
    says «الإدارة»: whoever took the goods stands beside it, and may be of another department. In English it is the
    "Asking department", the name of that column in the movements' file (§7.11).
  - *The request's number is text in the register,* for the row opens the issue, whose record opens the request.
  - *The register's item box searches the stocked items alone,* as the movements' does, and not every item, as the
    receipts': an item that no warehouse keeps is neither asked of a store nor issued.
  - *«بانتظار الصرف» is a link with both states in it,* and with the store that is chosen. The count on the home page
    takes the key that reads the requests as well as the one that issues, since it is a count of their register.
  - *The rule of a short line is the adjustments',* `shortNow`, whose lines may now be of any document: of two lines of
    one item, the second is measured by what the first leaves.
  - *Files §13 did not give this slice,* added there: `components/StockIssueNotes.tsx`, for what is said above a draft,
    which the editor will say too; for the links and the marks, `components/StockMoves.tsx`, `lib/stock-view.ts` and
    `lib/stock-adjustment-view.ts`; and `lib/material-request-view.ts` and `api/administration-keys.ts`, for the
    keeper's list and the place where a request's issues are kept.
  - *Rollback* (RK-30): revert the change. The navigation row stays in the menu, and opens nothing, until it is back.
- **P6.W3b built** (2027-01-02). The form that writes a stock issue and edits its draft, as the P6 re-detail's §6.6,
  §9.2, §9.4 and §13.2 say: one form on two pages with no navigation row, opened by «صرف» on an approved request's
  record and by «تعديل إذن الصرف» on a draft's. No route, key or contract of the API changes. Where the code
  had to choose, or does other than the re-detail says:
  - *The cards are the request's lines,* as a supplier return's are its receipt's: what is left to issue, in the
    server's order; then what the draft holds of lines with nothing left; then a line that a newer reading dropped, while
    its card says anything, a quantity that the form filled in included. None is added and none is taken off, and one with
    neither a quantity nor a note is not sent.
  - *A new issue is filled once,* from a reading that is not being asked again, for a kept one may be older than another
    issue of the request. What a later reading says stands under the boxes, and moves nothing in them. What the store
    does not hold at all opens empty.
  - *What is left holds a save, and what the store holds does not.* The server refuses the first and takes the second,
    which only the posting refuses. Where the last reading of what is left failed, its figures hold no save either.
  - *An edit that leaves the lines alone is not held by them:* a draft of which others issued since keeps its lines, and
    its notes or its recipient may be changed. The line says all the same, in amber, that it gives more than is left.
  - *The recipient starts empty where the server names nobody,* with a word of why, and whoever writes the issue names
    them. HR's answer is the server's at the save: a recipient who has left since is refused at their box.
  - *Two saves of a draft meet by the request's line,* the quantity one value and the note another, as two edits of a
    supplier return do.
  - *A save refused for its request reads the requests again too,* with what is left of each: another issue may have
    taken it.
  - *The draft keeps a form whose request ended open,* with what was typed, and says so in the red box alone; the note
    that the record shows for that is not said a second time.
  - *The person box calls nobody a keeper on a document.* Its two sentences named the warehouse's keeper; those of a
    stock document name nobody, and serve the return's too.
  - *«صرف» is a primary button,* as the submission and the decision are: it is what an approved request is
    opened for by whoever issues goods.
  - *Files §13 did not give this slice,* added there: the changes of the shared parts of a stock document's editor.
  - *Rollback* (RK-30): revert the change. Drafts that were written stay, and are read and cancelled as before.
- **P6.W4a built** (2027-01-02). The stock returns on screen, as the P6 re-detail's §6.6, §9.2, §9.4 and §13.2 say:
  the register and the record, a draft's files, its posting and its cancel, what came back on an issue's record, the
  links among the movements, the menu's row and the home's tile. No route, key or contract of the API changes. Where
  the code had to choose, or does other than the re-detail says:
  - *The rules of a posting are written once,* in `components/use-posting.ts`, and not in `act-dialogs.ts` as the
    re-detail said: `act-dialogs-late.spec.tsx`, which draws the three postings too, watches two hooks of that file, and
    would not see them called from inside it. The specs of the three stand as they were, but for the case the next
    line adds.
  - *One of the three dialogs moved with it.* An opening balance whose record no longer lists the posting is held, and
    says why, even where its version is the one that was read. The other two did so already.
  - *The posting is on screen before the editor.* A draft is posted here as soon as one is written; P6.W4b writes it.
  - *What the posting refuses is worded here,* in a file of its own that the re-detail gave to the editor's slice. The
    editor adds to it where each refusal stands beside its box.
  - *Goods that came back damaged are said wherever the return is:* a mark in the register and on its issue's record, a
    sentence in the posting's window, and a note on the posted record, which leads whoever may write an adjustment to a
    new one. The note stays for as long as the record is read: nothing ties a write-off to the return that it answers.
  - *A posting that finds nothing says of whom.* The server reads whoever brought the goods again, and answers as for a
    record that is not there when HR holds them no more: the window names both, and says to cancel the draft.
  - *Two departments stand on a record,* the one that had asked for the goods and the one of whoever brought them, and
    each is named as such.
  - *The register leads to the posted issues,* of the warehouse it is filtered by, whoever writes returns and reads
    issues. It has no button of its own that begins a return: one begins from its issue.
  - *An issue's returns stand last on its record,* and only once one is posted: the server tells no draft there. One
    that the reader may not open is named all the same, as text.
  - *Files §13 did not give this slice,* added there: the mark of damaged goods, and `api/administration-keys.ts`.
  - *Rollback* (RK-30): revert the change. The returns stay, and the API goes on answering for them.
- **P6.W4b built** (2027-01-02). The form that writes a stock return and edits its draft, as the P6 re-detail's §6.6,
  §9.2, §9.4 and §13.2 say: one form on two pages with no navigation row, opened by «مرتجع إلى المخزن» on a posted
  issue's record and by «تعديل مرتجع الصرف» on a draft's. No route, key or contract of the API changes. Where the code
  had to choose, or does other than the re-detail says:
  - *The cards are the issue's lines,* as a supplier return's are its receipt's: what may still come back, in the
    server's order; then what the draft holds of lines with nothing left; then a line that a newer reading dropped,
    while its card says anything. None is added and none is taken off. A line stands once on a return, so goods of it
    that came back in two conditions are two returns.
  - *Nothing of the goods is filled in,* unlike an issue's, whose lines open with what is left: what came back is
    counted by whoever takes it, and a figure already there would be taken as counted.
  - *The condition and the reason hold a save,* once anything is typed on a card, for the contract takes no line without
    both, and neither is chosen for the writer. The words of «أخرى» do not: the posting asks for them.
  - *Whoever brought the goods starts with the issue's recipient, who may have left.* The person box finds only who
    works here today, and could not name them again once emptied: a button under it does, and on a draft that names
    somebody else another one names that person. The server takes the recipient of the issue, and the draft's own
    returner, whether they work here or not.
  - *A save that finds nothing says of whom,* as the posting does: the recipient that a new return starts with may have
    been erased from the employee records since, and another may be named in their place.
  - *More than may come back holds a save only where the save sends the lines,* and where the last reading of it did not
    fail. Whoever mends the notes alone answers for no return that was posted since.
  - *Two saves of a draft meet by the issue's line,* in four values: the quantity, the condition, the reason with its
    words, and the note. A line that the other save took off keeps the condition and the reason that it has here. A card
    filled here and emptied again says nothing of a line that the other save added: the condition and the reason it kept
    replaced that save's. The form of a return to a supplier did the same with the reason, and is mended with it.
  - *The button asks for the returns' view key too,* as the form's two routes do: whoever writes returns and reads none
    would meet a closed page. The server lists the act to them all the same.
  - *A draft names no other draft of its issue.* Neither its record nor what may still come back of the issue tells
    them, as an issue's two answers do. After a save that no answer came to, the alert leads to the issue's draft
    returns.
  - *A top bar on another branch has no words of its own here,* unlike an issue's: the API finds no issue to return on
    from there, and answers as for what was not found.
  - *What may still come back is read with the stock issues' calls,* since the issue answers it, and not with the
    returns'.
  - *Files §13 did not give this slice,* added there: the calls and the keys, the acts of an issue, the headers of the
    parts that the stock documents' editors share, and the supplier return's form, mended as said above.
  - *Rollback* (RK-30): revert the change. Drafts that were written stay, and are posted, cancelled and read as before.
- **P6.W5a built** (2027-01-02). The posting of a stock issue, the cancel of what is left of a material request, and the
  home page's count of the balances at their minimum, as the P6 re-detail's §7.5, §9.4 and §13.2 say. No route, key or
  contract of the API changes. Where the code had to choose, or does other than the re-detail says:
  - *The posting is the fifth on `usePosting`,* after an opening's, a receipt's and the two returns'. It names the
    request's other drafts, as a receipt's names its order's: two drafts of one request are how it is given twice.
  - *A posting that finds nothing says of whom,* as a stock return's save and posting do: the recipient may have been
    erased from the employee records since the draft was written.
  - *An item that no store keeps now is refused as that,* by its name: a draft may hold an item that never moved, and
    its kind may be changed until it does. The issue has words of its own for it, since nobody chooses an item there.
  - *The cancel of an issue says why it is held,* where the record lists it so, and no more that the issue «moved on»:
    a top bar moved to another branch under an open window holds it with the issue as it was.
  - *The button's name comes with the act's key,* which the record lists: the department's where both of the reader's
    keys reach the request. An open window keeps the name it opened with though the record, read again, lists the act no
    more; and the request says under which name it was last done. An older cancel of a part is in the audit log alone.
  - *The boxes open filled with all that is left,* as a purchase request's do, and what is sent never covers more than
    the record said was left: the server refuses a line of which more was issued meanwhile.
  - *What was left may be all a draft issue would give.* The window then says to have the warehouse cancel that draft,
    or to keep what it is to issue; the act stays listed meanwhile, for a part may still be cancelled.
  - *The count is of balances, and not of items,* as the register under the same filter lists them: an item short in two
    warehouses counts twice. The re-detail said «the items»; the home's words say the balances.
  - *Files §13 did not give this slice,* added there: the calls and their queries, what each record lists and words, and
    the headers that named the slice to come.
  - *Rollback* (RK-30): revert the change. What was posted stays posted, what was cancelled stays cancelled, and the
    API goes on answering both acts.
- **Findings about other modules** (not this design's work, and not in `docs/10-reviews/technical-debt.md`, which
  holds only items someone decided to defer) are listed for their owners in
  `docs/10-reviews/2026-11-administration-design-cross-module-findings.md`.
- **Conditional revisions already identified** (recorded here when the owner's answer triggers them): under OD-23 A,
  `administrationProcurementPolicy.manage`, its page and the band thresholds move from P4 to P3; under §18.1 A11, stock
  adjustments move from P7 to P5; under OD-01 B, the supplier registry becomes a platform service (a platform ADR and a
  staged migration replace Phase 1b's module collection); under OD-06 B, a materialized `path` on
  `administration_item_categories` (§2.3.3), the depth rule of `item-category-rules.spec.ts` and the category cases of
  §19.7; under OD-07 B or C, the item's unit sub-document and its pure spec (§2.3.4, §19.7); under OD-08 B,
  scaled-integer quantity types (§2.3.4), the integer rule of `item-rules.spec.ts` (§19.7) and the quantity inputs'
  `Input rule="integer"` (§13.6). Each of the last three re-opens Phase 1 for the part it names (§19.2).
-
