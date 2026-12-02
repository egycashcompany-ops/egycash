# Remediation plan: real company data in the two public repositories

> No sensitive value appears in this plan. It lists paths, field names, counts and kinds of data only.

## 0. Summary for the owner (Arabic)

**الخلاصة:** الغلط ده غلطي أنا. حطيت داتا الشركة الحقيقية جوه الريبو العام عشان الـ deploy يستوردها لوحده. ده يشمل كروت البنزين (الرقم الكامل والرقم السري والرصيد وصورة كل كارت)، وبيانات السواقين وصور رخصهم، وسجل العربيات، وخطوط الموبايل وسيريال الشرايح، وعُهد الـ IT. كمان نسخت قيم حقيقية جوه الاختبارات والتعليقات والوثائق. الداتا دي كلها متسجلة أصلاً في قاعدة البيانات، فمفيش أي داعي إنها تكون في الريبو.

**المطلوب منك النهارده:**
1. تحوّل الريبوهين لـ Private.
2. تكلم وطنية وتشيل أوت يغيروا الأرقام السرية لكل الكروت، أو يطلعوا كروت جديدة.
3. تغيّر باسورد السوبر أدمن وباسورد HR على السيستم.
4. تطلب من شركات المحمول قفل تغيير الشريحة (SIM-swap) على خطوط الشركة.

**بعد كده:** أعمل PR يشيل كل ده، ويحط فحص في CI يمنع إن ده يتكرر. وبعدين، بموافقتك، نمسح التاريخ من GitHub.

**«المحافظ الإلكترونية»:** ملقتش أي أرقام محافظ (فودافون كاش أو غيره) في الريبوهين. أقرب حاجة ليها هي كروت البنزين المشحونة برصيد. لو تقصد حاجة تانية قولي وأنا أدور عليها.

---

## Verification status (rechecked read-only by the planner)

**Confirmed in the code:**

- **The build copies all the data.** `apps/api/tsup.config.ts` has `publicDir: 'assets'`, so all of `apps/api/assets` goes into `dist/` on every build. That is 932 tracked files, 76 MB: fleet-go-live 922, it-go-live 6, operations-go-live 4.
- **Every boot runs the imports.** `apps/api/src/server.ts` starts 33 go-live steps and `apps/api/src/worker.ts` starts 30. The only gate is `isTest` (`NODE_ENV === 'test'`). So `npm run dev`, staging, preview or a restore against an empty database imports the real data.
- **What a step does when its file is missing.** Each fleet step finds its folder by checking for `cars.json`. If the folder or file is missing, it logs an error and returns before it claims a run (`go-live/fuel-cards.ts:51-64`). It reads and parses its file before it looks at the mark.
- **What the run mark means.** `fleet_go_live_runs` has status `running` or `done`. `claimGoLiveRun` returns false once a step is `done`, and the step then writes nothing. IT and Operations keep their own collections (`it_go_live_runs`, `operations_go_live_runs`) and have no HTTP status route. Fleet has `GET /api/v1/fleet/go-live`.
- **Which steps read files.** 23 boot steps read files: 15 in Fleet, 7 in IT and 1 in Operations. The code-only steps read no file and stay: Fleet accidents-clear, violations-restore, odometer-fix, readings-fix and dealership-backfill; IT asset-restart, consumable-types, consumable-counter-types and screen-grants; HR working-hours-grants.
- **One reader runs on requests.** It is `fleet/fuel-cards/fuel-card-thumbs.ts`, used by `fuel-card.service.ts` `readThumb` and `hasThumb`; `hasThumb` sets the `imageThumb` flag in every card DTO. The browser back-fill also exists: `FuelCardImage.tsx` `useThumbBackfill` runs for a holder of edit + reveal.
- **What the site serves without login.** Express serves only `WEB_STATIC_DIR` (`app.ts:275-279`), so `apps/api/assets` cannot be reached by URL. Everything in `apps/web/public` can, including `id-card/card-front-template.png`, which carries the executive's signature (`card-render.ts:5`).
- **The fuel-card file.** `fuel-cards-2026-10-04.json` holds 426 cards with 426 distinct numbers and 311 non-empty PINs (Wataniya 216, Chill Out 210). 812 committed image files are named by a 16-digit number.
- **The PIN in the database.** `fuel-card.model.ts:51,89` stores the PIN as a plain `String`. The ATM register already seals its secrets with `getSecretStore().seal()` (`atm/register/register-secrets.ts`).
- **The secrets gate.** `scripts/check-secrets.mjs` has 15 credential-shape rules and 2 forbidden-path rules, skips binary files, and its allowlist is empty. It is the first step of the CI `static` job. `.gitignore` has no rule for assets, data files, `.wip-notes` or `*.pem`.
- **Seed and HR settings.** In `env.ts`, the seeded admin and HR passwords have defaults, and the production guard covers only JWT, storage-signing and encryption keys. The `HR_ONLY_USER_IDENTIFIERS` default holds 4 real staff e-mails. `seed-data.ts:92` turns TOTP enforcement off. The deployment guide tells you to run the seed in production.
- **The fleet repo.** It has one commit. `key.pem` is a real unencrypted private key, and `contad_app.js:65-70` uses it for HTTPS. The session secret is a tutorial placeholder. `config/database.js` holds a LAN MongoDB URI with no credentials.
- **E-wallets.** No e-wallet data exists in either repo. "wallet" appears only as an icon name and in prose.
- **The local clone is shallow** (6 graft points). History findings are therefore a lower bound.

**Not checkable offline (each needs the owner or an approved read-only check):**
- the production marks;
- whether the 6d card-number repair was executed;
- when the repos became public, and whether forks exist;
- which PRs are open, and the Railway deployments and environments;
- whether the production admin and HR passwords were ever changed from the defaults;
- what Sentry holds;
- whether the national IDs in the workforce specs and in one commit message are real.

---

## 1. URGENT containment (only the owner can do or approve these)

### 1.1 Today, in this order

1. **Make both repositories private:** `egycashcompany-ops/egycash` and `egycashcompany-ops/fleet`.
   - First open Insights → Forks. Public forks stay public when the parent goes private. Any fork needs a takedown request to GitHub under its private-information policy.
   - Cost: on GitHub Free for organizations, private repos lose enforced branch protection and required reviews, and Actions minutes get a monthly quota. The CI is heavy, so decide whether to move to GitHub Team.
   - This takes minutes and stops new exposure. It does not undo copies already taken.
2. **Fuel cards: call Wataniya and Chill Out.**
   - Change the PIN of every card. 311 PINs were public, and treat all 426 cards as known.
   - Better: block and reissue every card whose photo was committed (406). The photos show the full number, the embossed name and the expiry, and per our own code comments the PIN sticker.
   - Ask for statements since 2026-10-04 and look for unusual fills. The fuel reconcile screens can compare them with the car logs.
   - Enter new PINs only on the card screen, never in a sheet sent to chat. Stop writing PINs on stickers.
3. **ECMS logins.** The default seed passwords for the super-admin and HR accounts have been public since 2026-07-09.
   - Change both production passwords now.
   - Check in settings that "TOTP enforced for privileged accounts" is ON; the seed turns it off.
   - Review recent sign-ins in the audit log.
4. **Telecom.** Ask Vodafone, Etisalat and Orange for a SIM-swap / port-out lock on all 392 company lines, starting with the 18 GPS-tracker SIMs in the cash vans.
   - Set or change the business-account PIN on the 4 exposed carrier accounts.
   - If any company line has a mobile wallet, change that wallet's PIN.
5. **Legacy fleet server (LAN).** The TLS private key has been public since 2026-02-01.
   - Make a new key and certificate on the server, outside the repo.
   - Replace the placeholder session secret with a random one.
   - Turn on MongoDB authentication and firewall port 27017 to the app host.
6. **Radio provider.** Ask whether the 172 exposed TETRA ISSI / radio-serial pairs of the cash vans need re-provisioning.
7. **Staff ID card.** Anyone can download the blank card artwork with the executive's real signature from the production website, without login; making the repo private does not fix this.
   - Approve swapping it today for an unsigned template. Cards print unsigned until the private-signature change (W6) lands.
   - Consider a new signature or card design, and tell guard posts to check staff cards.
8. **Drivers (legal decision).** 41 personal driving-licence scans (identity documents) and about 500 driver phone numbers were public. Decide whether to notify the affected drivers under PDPL 151/2020.
9. **Non-production databases.** Every database that booted the API since 2026-09-15 outside tests imported the real data automatically: developers' local MongoDB volumes, and any staging or preview environment.
   - Drop those databases or wipe the fleet and IT collections and their Files.
   - Tell me which Railway environments exist besides production.

### 1.2 What can and cannot be undone

Dates are the earliest commits visible in a shallow clone. GitHub's audit log shows when each repo became public.

| Exposure | Public since | Can it be made harmless? |
|---|---|---|
| Fuel-card PINs (311), card numbers (426), balances, expiry, embossed names, 406 card photos, 812 file names = card numbers | 2026-10-04 (17 numbers also in code since 2026-11-02) | PINs: **yes**, by changing them. Numbers, names and expiry: only by **reissue**. |
| Seeded admin and HR default passwords | 2026-07-09 | **Yes**, by changing them (and keeping TOTP on). |
| Fleet repo TLS private key | 2026-02-01 | **Yes**, by replacing the key. |
| Mobile lines: 392 numbers, 319 SIM serials, 4 carrier accounts, 18 tracker SIMs | 2026-10-20 | **Partly**: SIM-swap locks and account PINs. The numbers stay known. |
| Radio ISSI and serials (172) | 2026-09-15 | **Partly**, if the provider re-provisions. |
| Executive's signature on the ID-card template (also on the live site) | 2026-11-10 | **No** for the copies. A new signature or design limits forged cards. |
| Driver licence scans (41), vehicle licence scans (56), driver names and phones (277 + 152 rows), plates, chassis and engine numbers (213 cars) | 2026-09-15 / 09-29 | **No.** These facts cannot be rotated. Only notification and vigilance help. |
| Legacy books: odometer, workshop, violations and accidents, with driver names and amounts | 2026-09-16 to 10-01 | **No.** |
| IT inventory: about 124 holder names with ranks, 57 name-to-code pairs, internal locations | 2026-10-07 | **No.** |
| Real values copied into specs, comments, docs and **commit messages** | 2026-07-29 onward | **No** for copies. Commit messages are also in GitHub's public event archives. |
| Bank branch lists | 2026-11-23 | Mostly public information already. |

**Reduces risk from now on (does not undo copies):**
- making the repos private;
- removing the data from the tree (section 2);
- the history purge and the GitHub Support request (section 3);
- the CI guard;
- deleting old Railway images.

Third-party archives (for example Software Heritage) may hold copies, and removal can be requested from them.

---

## 2. The code change (PR-1, plus one small prerequisite)

### 2.0 Preconditions (all must hold before PR-1 merges)

1. **Every file-reading mark is `done` in production.**
   - **Fleet** (check on `GET /api/v1/fleet/go-live`): `vehicles:v3`, `driver-photos:v2`, `odometer:v4`, `maintenance:v3`, `violations:v3`, `accidents:v3`, `vehicle-changes:v1`, `drivers:v1`, `odometer-sync:v1`, `maintenance-sync:v1`, `violations-reload:v1`, `accidents-reload:v1`, `drivers-extra:v1`, `fuel-cards:v1`, `fuel-card-photos:v1`. All keys carry the `go-live:` prefix.
   - **IT** (in `it_go_live_runs`, which needs a DB read): `it-inventory-2026-10:v1`, `it-mobile-lines-2026-10:v1`, `it-mobile-lines-confirmed-2026-11:v1` (merged 2026-11-30; it re-reads the mobile-lines file), `it-aio-october-2026-10:v1`, `it-asset-specs-2026-10:v1`, `it-branch-custody-2026-11:v1`, `it-consumables-opening-2026-10:v1`.
   - **Operations** (in `operations_go_live_runs`): `operations-bank-branches-2026-11:<bank>:v1` for each of the 4 banks.
   - The code is strong evidence that they ran: later steps refuse until earlier marks exist, the sync steps say the books were "shipped and imported", and the 6d repair acted on live records the go-live wrote. Proof is reading the marks. A step that is not done would never finish once its file is gone, so let one more deploy run it first.
2. **The 6d card-number repair** («تصحيح أرقام الكروت») shows every unit as **done** on its screen, which means its `dataFix` lines exist. If it does not, the owner executes it from the screen before PR-1 (it is owner-triggered).
3. **Railway variable `HR_ONLY_USER_IDENTIFIERS`** is set on the api and worker services before PR-1 deploys. Otherwise removing the default would silently drop the HR-only confinement.
4. **Production settings** already hold the custody-paper signatories, licence-memo signatures, report preparer and approver, ID-card signer and hiring-paper representatives. Code defaults are being emptied, so any unset value must be entered in the settings screens first.
5. **P0 has deployed** and its mark is `done` (next section).

### 2.1 P0: prerequisite deploy, go-live thumbnails into Files (small; adds no data)

- **Why first:** the thumbnails are the only request-time reader of the assets. Deleting them first would remove the thumbnail for every go-live card for viewers without `fleetFuelCard.reveal`: the endpoint answers 404 and the number-repair review loses its thumbnails.
- **The new step:** `apps/api/src/modules/fleet/go-live/fuel-card-thumbs-to-files.ts`, mark `go-live:fuel-card-thumbs-files:v1`, waiting for `fuel-card-photos:v1`.
  - It acts on every live card whose `image` matches a manifest entry (by name and size) and whose `image.thumb` is null.
  - For each, it reads the committed thumb, checks it with `validateThumb`, and stores it through the same path as `setThumb`/`uploadThumb`, as a `fuelCardThumb` Files entity behind `fuelCardThumbFileAuthorizer`.
  - It sets `image.thumb`. The outcome holds counts only, no numbers.
  - A spec uses synthetic thumbs in a temp dir.
  - It starts from `server.ts` and `worker.ts`.
- **Check after deploy:** the mark is `done`, and no live go-live card has `imageThumb: false`.
- **Alternative if the owner wants a single PR:** skip P0 and accept missing thumbnails for view-only users until a reveal holder opens each card; the browser back-fill then heals it.

### 2.2 What each item becomes

| Item (egycash) | Reader today | Replacement |
|---|---|---|
| `apps/api/assets/fleet-go-live/*.json` (12), `license-photos/` (56), `driver-license-photos/` (41), `fuel-card-photos/` (406) | Boot steps only | **Delete.** Rows are in Mongo, and scans and photos are private Files entities on the Railway volume behind per-module access checks. Future imports use the existing operator-CLI pattern (`fleet-vehicles-import.cli.ts --file … --photos …`) with a file placed on the private volume, or an admin upload screen. Never git. |
| `fleet-go-live/fuel-card-photo-thumbs/` + `manifest.json` | **Request time** | Moved to Files by P0. Remove the `goLiveThumbs`/`goLiveThumbOf` fallback so `hasThumb` = `image.thumb != null` and `readThumb` reads Files only. Delete the folder and `scripts/make-fuel-card-thumbs.sh`. |
| `apps/api/assets/it-go-live/*` (6), `operations-go-live/*` (4) | Boot steps only | **Delete** once their marks are done. Bank lists are public information but go with the folder, so the whole `apps/api/assets` disappears. |
| `tsup.config.ts` `publicDir: 'assets'` | Build | **Remove.** No data reaches `dist/` or the image. |
| The 23 file-reading start calls in `server.ts` / `worker.ts` (see 2.3) | Every boot | **Remove.** A step whose file is missing is a no-op, but removing the calls stops about 22 error lines per boot and the Operations step counting a failure on each boot. It also guarantees no future build can import real data into an empty database. Step modules stay dormant, callable only with an explicit `dataDir`, and get a later cleanup PR. Code-only steps keep their calls. |
| `fleet/fuel-cards/number-repair/table-6d.json` | Spec only | **Delete.** |
| `number-repair/number-repair-definition.ts` (17 real numbers), `reconcile/compare-card-links.ts` `FUEL_CARD_LINKS_IN_REPAIR` (2) | Runtime | With 6d done: **delete the repair feature**: the API module and its route mount, the contracts types, the web screen, page-registry and navigation entries, the i18n keys and the specs. Set `FUEL_CARD_LINKS_IN_REPAIR` to `[]`. If the owner will not run 6d, re-key the definition by card record id + car code + last 4, and resolve full numbers from the database inside the transaction. |
| `apps/web/src/modules/fleet/lib/fuel-card-number.ts` (1 real number) | Runtime example | Synthetic. |
| `apps/web/public/id-card/card-front-template.png` (signed) | Runtime, **public** | Unsigned template under a **new file name**, because the old blob is purged from history. The signature becomes a private Files entity behind the HR ID-card print grant, drawn onto the canvas only in an authorised session. Signer name and title move to HR settings. |
| Runtime defaults with real names: `packages/contracts/src/modules/fleet-custody-paper-defaults.ts`, `web fleet/lib/license-expense-memo.ts` + `api fleet/license-expenses/license-expense.service.ts`, `api fleet/fleet.settings.ts`, `api hr/contracts/hiring-templates/hiring-papers.ts` (names + social-insurance establishment number) | Runtime, and in the public web bundle | Empty or role placeholders and template variables. The values live in the existing DB settings (precondition 4). |
| `env.ts` `HR_ONLY_USER_IDENTIFIERS` default, `.env.example` | Runtime | Default `''`, with the value in a Railway variable (precondition 3). Synthetic `@ecms.local` addresses in `.env.example` and specs. |
| `env.ts` seed password defaults, `seed.ts`, `seed-data.ts` | Seed | In production, the seed refuses unless both passwords are set and differ from the published dev values (same pattern as `env.ts:380-389`), and it never turns TOTP enforcement off when `NODE_ENV=production`. The deployment guide changes to match. |
| Go-live outcomes and logs with full card numbers (`fuel-cards.ts`, `fuel-card-photos.ts`, `fuel-cards-import.ts`, `driver-details-import.ts`) | Runtime (`GET /fleet/go-live`) | Mask to the last 4. Never put a whole row in a refusal. A one-off mark-guarded step `go-live:mask-outcomes:v1` masks the existing `fleet_go_live_runs.outcome` rows; this is a DB write and needs approval. |
| `infrastructure/observability/sentry.ts` | Runtime | Strip `password`, `newPassword`, `currentPassword`, `nationalId`, `phone`, `phone2`, `simSerial` and `accountNumber`. Never capture bodies for `/api/v1/fleet/fuel-cards` or `/api/v1/auth`. Share one PII list with the Pino logger. |
| Real values in specs, comments, docs and CHANGELOG (about 45 files) | CI and readers | Synthetic values in the reserved shapes (2.4). Docs and CHANGELOG describe cases without identifiers. |
| `.gitignore` | none | Add `apps/api/assets/`, `**/*-go-live/`, `*.xlsx`, `*.xls`, `*.csv`, `*.rar`, `*.zip`, `*.7z`, `*.msg`, `*.bson`, `.wip-notes/`, `*.pem`, `*.key`. No such files are tracked today, so nothing breaks. |

### 2.3 Work packages with strict file ownership

No file belongs to two packages. A package that needs a change in another package's file sends the text to that owner. W1 lands first, with the reserved shapes and the guard in **report-only** mode, which prints the hits per package. W2–W6 then run in parallel, and W1 flips the guard to **enforcing** in the last commit.

**W1: build, boot, guard, platform config, docs.** W1 owns:
- `apps/api/assets/**` (delete), `apps/api/tsup.config.ts`, `apps/api/src/server.ts`, `apps/api/src/worker.ts`.
- `.gitignore`, `scripts/**` (`check-secrets.mjs`, its allowlist, a new `.d.mts`, and deleting `make-fuel-card-thumbs.sh`), `.github/workflows/ci.yml`, `.github/CODEOWNERS` (guard and allowlist need maintainer review).
- `apps/api/src/infrastructure/config/env.ts`, `.env.example`, `apps/api/src/seed.ts`, `apps/api/src/seed-data.ts`, `apps/api/src/infrastructure/observability/sentry.ts` (+spec), `apps/api/src/infrastructure/logging/logger.ts`.
- `apps/api/src/hr-only-policy.spec.ts`, `apps/api/tests/integration/hr-only-access.spec.ts`, `apps/api/tests/integration/auth-seed-login.spec.ts`.
- `docs/**`: railway-deployment, it-module-design (serials), attendance-history-import (codes), atm-legacy-history-import and atm-operations-port (terminal numbers, live counts), operations-legacy-discovery (legacy LAN DB address), deployment-strategy (n8n host).
- `CHANGELOG.md`: mask the existing last-4s, serials and crew names, and add the single release entry.
- The new guard spec `apps/web/src/platform/security/check-secrets.spec.ts`, following the existing `formal-arabic.spec.ts`, which imports a root script.

Calls to remove, in both files where present:
- **Fleet:** `startVehicleGoLive`, `startDriverPhotosGoLive`, `startOdometerGoLive`, `startMaintenanceGoLive`, `startViolationsGoLive`, `startAccidentsGoLive`, `startVehicleChangesGoLive`, `startDriverDetailsGoLive`, `startOdometerSyncGoLive`, `startMaintenanceSyncGoLive`, `startViolationsReloadGoLive`, `startAccidentsReloadGoLive`, `startDriversExtraGoLive`, `startFuelCardsGoLive`, `startFuelCardPhotosGoLive`.
- **IT:** `startItInventoryGoLive`, `startItMobileLinesGoLive`, `startItMobileLinesConfirmedGoLive`, `startItAioOctoberGoLive`, `startItAssetSpecsGoLive`, `startItBranchCustodyGoLive`, `startItConsumablesOpeningGoLive`.
- **Operations:** `startOperationsBankBranchesGoLive` (server only).
- Also remove P0's start call once its mark is done.

**W2: Fleet go-live.** W2 owns:
- `apps/api/src/modules/fleet/go-live/**`:
  - Masking in `fuel-cards.ts`, `fuel-card-photos.ts`, `fuel-cards-import.ts` and `driver-details-import.ts`.
  - The new `mask-outcomes` step.
  - The real phone and names in the `driver-details-import.ts` comments, and the code in the `driver-photos.ts` comment.
  - Rewrites of `go-live.spec.ts` (drop the `publicDir` guard at line 481 and the start-call and "data in repo" assertions to match W1), `fuel-cards-import.spec.ts` (real PIN + numbers), `driver-details-import.spec.ts`, `accidents-reload.spec.ts`, `maintenance-sync-import.spec.ts`, `odometer-sync-import.spec.ts`, `vehicle-changes-import.spec.ts`, `violations-reload.spec.ts`, `odometer-import.spec.ts`, `accidents-import.spec.ts` and `maintenance-import.spec.ts`. All move to small synthetic fixtures written to a temp dir.
- `apps/api/tests/integration/fleet-go-live-*.spec.ts`:
  - fuel-cards: the factory default PIN is a real one; replace it, the real card and the photo name.
  - driver-photos and vehicle-changes: `REAL_SCAN` becomes a generated JPEG.
  - odometer, odometer-sync, driver-details, ledgers and the rest: names.
- `apps/api/src/fleet-vehicles-import.spec.ts` (plates) and `apps/api/src/modules/fleet/vehicles/vehicle-code-order.spec.ts` (check its reference to the folder).

**W3: Fleet fuel cards.** W3 owns:
- `apps/api/src/modules/fleet/fuel-cards/**`:
  - `fuel-card-thumbs.ts` (+spec) and `fuel-card.service.ts` (`readThumb`/`hasThumb`), which drop the fallback.
  - `fuel-card.routes.ts` (repair mount), `number-repair/**` (delete), `reconcile/compare-card-links.ts` (+spec) and `reconcile/fuel-sheet-codes.ts` (+spec; optionally drop the rank-named label).
  - `image-header.spec.ts` (generated JPEG bytes), `fuel-card-movement-repair.spec.ts`, `compare-fuel-sheet.spec.ts` and `read-fuel-sheet.spec.ts`.
- `packages/contracts` number-repair types.
- `apps/api/tests/integration/fleet-fuel-*.spec.ts` (photo-access, reconcile-links, reconcile, number-repair) and `tests/integration/helpers/fuel-number-repair-world.ts`.
- Web:
  - `apps/web/src/modules/fleet/lib/fuel-card-number.ts` (+spec), `fuel-number-repair-fixtures.ts`, `lib/fuel-number-repair*.ts`, `lib/fuel-reconcile-links*`.
  - `components/number-repair/**`, `pages/FuelNumberRepairPage.tsx`, `api/fuel-number-repair-*.ts`.
  - Specs: `pages/fuel-card-log-sheet.spec.tsx`, `fuel-cards-screen.spec.tsx`, `fuel-reconcile*.spec.tsx`, `fuel-number-repair.spec.tsx`, `receipts-screen.spec.tsx` (last-4s).
- The page-registry and navigation entries of the repair screen.
- The **i18n catalogue**. W3 is its only editor; W6 hands W3 any string it needs.

**W4: IT and Operations go-live data.** W4 owns:
- `apps/api/src/modules/it/**`:
  - The go-live specs: inventory, mobile-lines, mobile-lines-confirmed, aio-october, asset-specs, branch-custody(-import), consumables-opening, asset-restart. Each "committed file is the reviewed one" block becomes a synthetic fixture, and each "starts it" assertion matches W1.
  - The serials in the comments of `aio-october-import.ts` and `branch-custody-import.ts`, and the false "no person is named" comments in the `inventory.ts`/`mobile-lines.ts` headers.
  - `mobile-lines/line-custody.spec.ts`, `mobile-line.service.spec.ts`, `assets/custody-receipt.spec.ts`, `asset-import.spec.ts` and the custody-holder-label spec.
- `apps/api/src/modules/operations/go-live/**` specs (`bank-branches-banks`, `bank-branches-plan`).
- `apps/api/tests/integration/it-*.spec.ts` and `operations-go-live-*.spec.ts`.
- The comment at `packages/contracts/src/modules/it.ts:2558`.
- `apps/web/src/modules/it/**`:
  - The 6+ specs with real lines, SIM serials, carrier accounts and serials.
  - The comments in `mobile-line-register-export.ts`, `consumable-movement-register-export.ts` and `custody-receipt-print.ts`.

**W5: people and operations literals elsewhere.** W5 owns the rest of `apps/web/src/modules/fleet/**` that W3 does not own:
- The comments in `DriverViolationsPanel.tsx` and `DriverPerson.tsx`.
- The defaults in `license-expense-memo.ts`.
- The specs: driver-violations-sheet, go-live-notice, fleet-violations-split, accidents-screen, custody-dashboard, custody-papers-setup, custody-split, license-expenses-screen, roster-copies, custody-paper-letters and fleet-driver-card.

W5 also owns these Operations and ATM files:
- `apps/web/src/modules/operations/**`: the crew names and codes in requirements-page, RosterMemberCard, requirements, crew-plan-hover, crew-slot-picker, standing-crew-page, crew-board-head and distribution-van-card; the daily totals in BoardFigures and day-board; and the comments in `RequirementsPage.tsx` and `SecuredDistributionParts.tsx`.
- `apps/api/tests/integration/atm-register.spec.ts` (terminal number).

W5 also owns these HR files:
- `apps/web/src/modules/hr/**` except the `id-card/` folder: `photo-batch.spec.ts` and the `setup-link-message.ts` comment.
- `apps/api/src/modules/hr/**` except `id-card`: `directory-seams.ts`, `contracts/hiring-templates/hiring-papers.ts` (+ `hiring-templates.spec.ts`), `employee-name-match.spec.ts`, and `paddle-ocr-provider.spec.ts` if its ID is real.
- `apps/api/src/workforce-import/**` (`plan.ts` comments, `plan.spec.ts`) and `apps/api/src/weapon-licence-backfill/plan.ts`.

And these shared files:
- `apps/api/src/platform/directory/index.ts`, `apps/api/src/modules/fleet/license-expenses/**` and `apps/api/src/modules/fleet/fleet.settings.ts`.
- `packages/contracts/src/modules/fleet-custody-paper-defaults.ts`, `packages/contracts/src/common/name-parts.spec.ts` and `apps/web/src/shared/lib/input-rules.spec.ts` (plate).
- The integration specs fleet-license-expenses, fleet-maintenance, fleet-odometer, fleet-violations-split and fleet-custody-papers.

**W6: ID-card signature.** W6 owns:
- `apps/web/public/id-card/**`: the new unsigned template file and deleting the signed one.
- `apps/web/src/modules/hr/employee-management/employees/id-card/**`.
- A new `apps/api/src/modules/hr/employee-management/employees/id-card/**`: the signature file authorizer behind the ID-card print grant, and the signer settings.
- Their specs.

### 2.4 Reserved synthetic shapes (W1 defines and documents them; everyone uses only these)

Each shape must still pass the existing validators:
- **Card number:** the public issuer prefix (first 9 digits) + `000000` + one index digit.
- **PIN:** `0000` only.
- **Egyptian mobile:** `0100000` + 4 digits.
- **SIM serial:** an `89…` prefix followed by a zero block and a short index.
- **National ID:** one reserved shape that the existing validator accepts (for example a fixed serial block). The generated OCR-spike fixtures stay allowlisted by path.
- **Names:** plainly invented Arabic names that keep the features the tests rely on (word count, «عبد» compounds, alef/ya variants).
- **Employee codes:** outside the live range. **Plates:** an obvious test pattern. **Serials and terminals:** a `TEST-` prefix or the existing 99xxxxxx ATM convention.

### 2.5 The guard (extends `scripts/check-secrets.mjs`; same CI step, before `npm ci`)

- **Normalise digits first:** Arabic-Indic and Persian digits become ASCII, and spaces and dashes inside digit runs are removed.
- **Content rules (text files):**
  - 16-digit card numbers outside the reserved shape.
  - PIN fields: `password`, `pin`, `passcode` or «الرقم السري» keys with a 4–8 digit value, except `0000`.
  - Egyptian mobiles (`01[0125]` + 8 digits, also as `+20` / `0020` / 10-digit without the 0) outside the reserved range.
  - 14-digit national IDs outside the reserved shape.
  - 19–20 digit SIM serials (`89…`) outside the reserved shape.
- **Path rules:**
  - Any tracked path under `apps/api/assets/`, any `*-go-live/` folder, `.wip-notes/`, and data extensions (`xlsx`, `xls`, `csv`, `rar`, `zip`, `7z`, `msg`, `bson`, `sql`, `rdb`).
  - Any **file name** containing 11 or more consecutive digits; this catches card-number and phone file names.
  - Any image or PDF outside the approved folders: `apps/web/public/{icons,fleet-fuel-cards,it-mobile-lines,fleet-notices,id-card}` (logo and template only) and `spikes/national-id-ocr/fixtures/synthetic`.
- **Diff mode for PRs:** scan every blob *added* in `base..head` and every commit message in that range, not just the tip. That catches a value added and then removed inside a PR, a leak in a commit message, and an old-history push.
- **Allowlist:** stays fingerprint-based with a reason; `CODEOWNERS` requires maintainer review of the allowlist.
- **Never commit hashes of real values.** Phones and PINs are small enough to brute-force from a hash.
- **The guard's spec** builds its positive cases at runtime (for example it computes a card-shaped number in the test), so the spec contains no real-looking literal. Positive cases: a planted card number, PIN field, mobile, national ID and SIM serial; a `*-go-live/` path; a digit file name; an image outside the approved folders; a message with a phone. Negative cases: every reserved shape.
- **Fleet repo:** copy the same script and a minimal workflow.

### 2.6 Gate and acceptance for PR-1

1. `npm run check:secrets` passes in enforcing and diff mode, with no new allowlist entry without a reason.
2. `npm run lint`, `npm run typecheck`, `npm run test:unit`, `npm run test:integration`, `npm run format:check`, `npm run check:page-registry` and `npm run check:permission-matrix` all pass. The last two matter if the repair screen and its grant go.
3. `npm run build` passes, and `apps/api/dist` contains no `*-go-live` folder.
4. `git ls-files apps/api/assets` is empty.
5. An **offline value-match scan of the PR tip finds 0 hits.** It checks every card number, PIN line, phone, SIM serial, account number, plate, chassis/engine number, distinctive name, IT serial and ATM terminal from the real data. The scan script and the private reference copy live outside the repo, in an encrypted location, and are destroyed after section 3.
6. **After deploy:**
   - No go-live error lines at boot.
   - Every go-live card still shows its thumbnail to a view-only user.
   - Custody papers, licence memos, reports and hiring papers still print their signatories from settings.
   - HR-only confinement still applies.
   - ID cards print, unsigned or with the private signature.

### 2.7 PR-2, immediately after: secure in the database (the owner's «تكون سكيور»)

- **Fuel-card PIN:**
  - Seal it with the platform secret store, context `fleet_fuel_cards:<id>:password`, as the ATM register does.
  - Mark the field `select:false`, and open it only in `reveal()`.
  - Run a one-off migration that seals the existing rows and blanks the clear field. This is a DB write and needs approval.
  - Audit every PIN reveal and every full-photo read (without the value), and rate-limit both routes per user.
  - Review who holds `fleetFuelCard.reveal`.
- **TOTP secrets:** seal them the same way (`users:<id>:totpSecret`), with a migration.

---

## 3. History purge (needs the owner's go-ahead)

### 3.1 Order

1. Make the repos private (today).
2. Rotate the secrets (section 1).
3. Deploy P0, then merge and deploy PR-1, so the tip is clean and green. Purging first would delete the assets from the tip too and break the thumbnail reader and about 30 specs on main.
4. **Freeze:** merge or close every open PR, stop and archive every agent session, and announce that nobody pushes.
5. Run the purge in **one** `git filter-repo` pass, since every pass changes all SHAs.
6. Verify, force-push, file the GitHub Support request, and have everyone re-clone.
7. PR-2 can go before or after; after is simpler.

### 3.2 What to purge in egycash (exact)

- **Whole paths** (`--invert-paths`): `apps/api/assets/`, `apps/api/src/modules/fleet/fuel-cards/number-repair/table-6d.json`, `.wip-notes/`, `dump.rdb`. A path purge is required here because 812 file names are full card numbers, and content replacement cannot change file names.
- **Specific blobs** (`--strip-blobs-with-ids`): the single historic blob of `apps/web/public/id-card/card-front-template.png`, the signed artwork. W6 put the unsigned template under a new name, so it survives.
- **Content kept, values masked** (`--replace-text`, using an expressions file built **offline** from the real data before the purge, never committed, destroyed afterwards):
  - Every full card number, in plain, grouped and Arabic-Indic forms.
  - PIN lines: a regex masking 4-digit values of `password`/`pin` keys, plus exact-line literals for the two spec assertions.
  - Every phone in all formats, SIM serials, the 4 carrier accounts, and chassis/engine numbers.
  - Distinctive 4+ word real names, crew names, and name-to-code pairs. Mask codes only in those pair contexts; a global 7-digit replacement would corrupt code.
  - IT device serials, the 2 ATM terminal numbers, and the national ID in the OCR spec, if the owner confirms it is real.
- **Commit messages** (`--replace-message`, same expressions file): at least 02816bdd, 4157b977, d337e0e7, 2bec43f2, 5b019226, 077d26f0, 8f7fa4a5 and the 8 ATM commits named by the critic.

### 3.3 Procedure (runbook; nothing here has been run)

1. **Full mirror:** `git clone --mirror` of egycash. The local clone is shallow and unusable for this. The mirror also brings `refs/pull/*`.
2. **Re-run the audit scans on the mirror,** including `refs/pull/*`. Full history and the PR heads were never scanned. Add anything new to the expressions file.
3. **Rewrite:** `git filter-repo --sensitive-data-removal --invert-paths --path … --strip-blobs-with-ids … --replace-text … --replace-message …` (git-filter-repo 2.47 or later, for `--sensitive-data-removal`). Keep the "first changed commits" report it writes.
4. **Verify the mirror:** the value scan finds 0 hits over every blob and every message, and no tree in any commit has a 16-digit file name.
5. **Push:**
   - Temporarily allow force-pushes on the protected branches and rulesets.
   - `git push --force --mirror origin`. GitHub refuses `refs/pull/*`; those errors are expected.
   - Restore protection.
6. **GitHub Support** ("remove sensitive data"). Send:
   - the repo;
   - the first-changed-commits list;
   - the PR numbers whose `refs/pull/N/head` reach purged blobs (computed from the mirror);
   - a request to dereference those PR refs, purge cached commit, blob, compare and raw views, and run garbage collection.

   Only GitHub can do this; until then the old commits stay reachable through the PR refs.
7. **Old CI runs:** delete pre-purge Actions runs and artifacts. Their logs could show real values in failing-test diffs.

### 3.4 Effects

- **main:** every SHA from the first touched commit changes (from 2026-07-29 if the OCR message is rewritten, otherwise from 2026-09-15). Commit signatures on rewritten commits are dropped. PR numbers in docs and the CHANGELOG stay valid; commit SHAs quoted in file contents go stale.
- **Branches and PRs:**
  - All branches, including `claude/fleet-progress-status-yvgr3f`, are rewritten in the mirror and force-pushed.
  - Open PRs should be merged or closed before the freeze. Review comments on old commits become outdated.
  - Merged and closed PRs keep showing old commits until Support removes their refs; afterwards their diffs may show as unavailable.
- **Clones and sessions:**
  - Every existing clone must be **deleted and re-cloned**, never rebased or pulled. That covers developer machines, every agent session (including this one), CI caches and any local copy.
  - A push or merge from an old clone brings the data back. The new guard in diff mode rejects such a PR on its forbidden paths.
- **Railway:**
  - Every image built before PR-1 contains `dist/fleet-go-live` and the IT and Operations data. Delete those old deployments and never roll back to one.
  - Make the first post-purge build without cache (Railway supports a `NO_CACHE=1` variable for one build).
  - The Railway volume keeps the imported Files; that is the intended private store.
- **Not reachable by anyone:** forks (none are confirmed; check), third-party archives, GitHub's public event archives of commit messages, and anyone's existing copy.

### 3.5 Fleet repo (one commit)

- **Cleaning commit:** remove `key.pem`, `cert.pem`, `files.rar`, `views/fonts.rar` (commercial fonts), `contad_app copy.js`, the five `* copy*.ejs` views and `.vscode/`. Add a `.gitignore` (`.env*`, `*.pem`, `*.key`, `*.rar`, `node_modules/`) and the secrets gate.
- **Keep line numbers stable:** 99 ECMS files cite `contad_app.js` line numbers, so replace the hard-coded session secret, TLS paths and DB URI **in place on the same lines** (env reads), or change only the running server's own copy.
- **History, option (a):** one `git filter-repo` pass (`--invert-paths` for the removed files, plus `--replace-text` for the LAN IP, host names, the Windows user path and the 3 signatory names), force-push both branches, and a Support request if PR refs exist.
- **History, option (b):** create a new private repo from the clean tree and delete the old one. Deleting removes its PR refs and cached views, but is irreversible and loses issues and PRs.

---

## 4. What else I did wrong (priority order, each with its fix)

**In egycash (my work):**

1. **Real PINs in source code, outside the data folder.** `fuel-cards-import.spec.ts` asserts a real card's real PIN. `tests/integration/fleet-go-live-fuel-cards.spec.ts` uses another real card's PIN as the factory default and asserts it through the PIN endpoint.
   - Fix: synthetic `0000`, rotate those PINs (section 1), purge (section 3).
2. **Published default admin and HR passwords with no production guard.** The seed also turns TOTP enforcement off, and the deployment guide tells you to run that seed in production.
   - Fix: change the production passwords now, and add the guard and the TOTP rule in PR-1 (W1).
3. **Fuel-card PINs stored in plain text in MongoDB.** They load with every card query, and reveals and full-photo reads are not audited or rate-limited.
   - Fix: PR-2 (sealing, migration, `select:false`, audit and rate limit).
4. **The executive's signature in the staff ID-card template,** served from the production website without login.
   - Fix: unsigned template today, the private signature (W6) and a history purge of the blob.
5. **Real full card numbers hard-coded in runtime code:** 17 in `number-repair-definition.ts`, 2 in `compare-card-links.ts`, 1 in web `fuel-card-number.ts`, plus `table-6d.json`.
   - Fix: W3 (run 6d, then delete the feature).
6. **"The data arrives with the deploy."** Every image carries all the real data (`publicDir`). Every boot imports it into any empty database: dev, staging, preview or restore.
   - Fix: W1, plus wiping non-production databases (section 1.1, item 9).
7. **Real values copied into about 45 specs, comments and docs:**
   - 13+ real card numbers in 12 specs;
   - 9 phones, including drivers' names paired with their own phones;
   - 2 SIM serials, the 4 carrier accounts and 6 cash-van plates;
   - about 32 distinctive real names;
   - the cash-in-transit crew roster: names, codes, weapon and licence flags;
   - an HR exit record and a photo-batch with name-to-code pairs;
   - 50 IT serials, 2 ATM terminals and a day's cash totals.
   - Fix: W2–W5 with reserved shapes, plus the guard.
8. **Real officers' names as runtime defaults inside the public web bundle:** custody-paper signatories, licence-memo signatures and report preparer/approver. Also the company representatives and the social-insurance establishment number inside the hiring template.
   - Fix: W5, with values only in DB settings.
9. **Real staff e-mails as a code default** (`HR_ONLY_USER_IDENTIFIERS`) and in `.env.example` and specs.
   - Fix: W1 plus the Railway variable.
10. **Personal data in commit messages:** a driver's name with part of his phone, employee codes, device serials, an ATM terminal, an exit record and possibly a real national ID.
    - Fix: `--replace-message` (section 3); the guard scans messages from now on.
11. **Full card numbers in go-live run reports and logs,** visible to `fleetVehicle.create` / `fleetDriver.manage` holders, who do not hold the card grants.
    - Fix: W2 masking plus a one-off clean of the stored rows.
12. **Sentry captures request bodies** and does not strip PINs, passwords, national IDs or phones on the fuel-card and auth routes.
    - Fix: W1. Check Sentry for fuel-card and auth events and delete them.
13. **TOTP secrets in plain text.** Fix: PR-2.
14. **Misleading comments.** The mobile-lines header says "no person is named", but employee codes are there and the inventory file maps 57 codes back to names, which ties 45 employees' phones to their names. The inventory header says "nothing from HR but a code", while holder names are present.
    - Fix: W4 (comments go away with the data).
15. **Weak process:**
    - I relied on a secrets gate that cannot see personal data, file names, images, history or commit messages.
    - I added no `.gitignore` rules for data.
    - I pushed scratch notes (`.wip-notes/`) on a branch and once committed a local Redis dump.
    - Fix: the guard (2.5), the `.gitignore` and the purge. The agent rule "an owner file never goes into git; imports read a private path or an upload" is written into the repo's agent instructions (`.claude/skills/owner-files`), with the owner's approval.
16. **Low:**
    - The production n8n host name in `.env.example` and docs.
    - The legacy LAN DB address copied into an egycash planning doc.
    - Dev compose MongoDB and Redis unauthenticated on all interfaces (dev only).
    - Fix: W1 docs.

**In the legacy fleet repo (not my code, but public):**

17. TLS private key committed. A placeholder session secret, with cookie `secure:false`. The DB URI in source, pointing at an unauthenticated MongoDB. Passwords stored and compared in plain text. Static serving of `views/`, `node_modules/` and `files/` without login. RAR backups, one with commercial fonts. 3 officials hard-coded as signatories. Internal host and Windows path names. No `.gitignore` beyond `node_modules` and no CI.
    - Fix: section 1.1 item 5 and section 3.5. Hash the legacy passwords or retire the legacy login, and make sure no user reuses a legacy password in ECMS.

---

## 5. What to ask the owner (minimal approvals)

1. **Make both repos private now?** Check forks first, and decide on the GitHub plan (branch protection and Actions minutes on private repos).
2. **Fuel cards:** change PINs only, or block and reissue? Will you call Wataniya and Chill Out today and request statements since 2026-10-04?
3. **ECMS passwords:** will you change the production super-admin and HR passwords now and confirm TOTP enforcement is on?
4. **Telecom and radio:** SIM-swap locks and account PINs with the 3 carriers, and the radio-provider question.
5. **Read-only check of production:** may I read `fleet_go_live_runs`, `it_go_live_runs`, `operations_go_live_runs`, the 6d `dataFix` lines and the five settings records? Or send screenshots of «تصحيح أرقام الكروت» and the go-live panel.
6. **6d repair:** if it is not done, will you execute it from its screen before PR-1?
7. **Railway:** may I set `HR_ONLY_USER_IDENTIFIERS` on the api and worker before PR-1 deploys? Which non-production environments exist, so their databases can be wiped? May I delete the old deployments after PR-1?
8. **P0:** the thumbnail migration as a separate small deploy first (recommended), or accept missing thumbnails until each card is opened?
9. **ID card:** swap to an unsigned template today? Will you consider a new signature or card design?
10. **Database writes:** may P0 move the thumbnails, PR-1 mask the stored go-live outcomes, and PR-2 migrate PINs and TOTP secrets to sealed storage?
11. **History purge:** go-ahead, a freeze window (no merges, all sessions archived, everyone re-clones), temporary force-push on main, and you filing the GitHub Support request from the owner account.
12. **Fleet repo:** rewrite it in place, or recreate it as a new private repo?
13. **Drivers:** notify them under PDPL, yes or no?
14. **Confirm whether these values are real:** the national IDs in `workforce-import/plan.spec.ts`, the one in commit 02816bdd and its OCR spec, and the one in `.claude/skills/owner-files/SKILL.md`.
15. **E-wallets:** did «المحافظ الإلكترونية» mean the fuel cards, or is there another dataset (for example wallets on company lines) you expected me to find?
