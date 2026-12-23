# Deploying ECMS on Railway

The monorepo deploys as **two Railway services from the same repo** plus managed data
stores. The web bundle is served **same-origin by the api** (`WEB_STATIC_DIR`) — this is
deliberate: the refresh cookie is `SameSite=Strict`, so a split web/api across two Railway
domains would break silent session refresh. Each service's build and deploy settings are set
**in the service's settings on Railway**, and recorded in
[`infra/railway/services.json`](../../infra/railway/services.json) (§0):

| Service | Name on Railway | Runs |
|---|---|---|
| **app** (public) | `Egycash ECMS` | api + serves the built web + Socket.IO |
| **worker** (private) | `Worker` | BullMQ consumers + the scheduler |

(A third, **optional** service — the National-ID OCR sidecar, `OCR` on Railway — is covered in
§6. Skip it and the platform runs exactly as before, with National-ID scanning reporting
`available: false`.)

Railpack's "No start command detected" error on a raw deploy is expected — the workspace
has four packages; the build and start commands in the service's settings (§0) tell it what to
build and run.

## 0. The services' settings — set on Railway, recorded in the repository

Railway stops reading Config as Code — a `railway.json` or `railway.toml` in the repository — on
**2027-01-01** (docs.railway.com/config-as-code). The repository had four such files. On
2026-12-15 the owner chose to set the same values directly in each service's settings and to
delete the files; the values were set on Railway and read back first. Nothing in the repository
configures Railway any more: **the settings live on Railway**.

[`infra/railway/services.json`](../../infra/railway/services.json) records them. **Railway does
not read it** — it is not named `railway.json` or `railway.toml` and sits at no service's root.
It is the reference for reviewers and for the specs; `null` there is a setting left empty.

It records the services Railway builds from this repository, and of each the settings the code
depends on — the table below. It does not record:

- **Image and database services** — `Redis`, and n8n's `ecms-n8n` and its database when the
  automation module deploys them ([design](../12-planning/automation-module-design.md) §12).
  Railway builds nothing of theirs from this repository; their settings are kept on Railway
  alone.
- **Variables** (§3), and a service's domains, private networking endpoint, region, volumes and
  memory: set on Railway alone, as §1–§7 describe.

| Setting | **app** (`Egycash ECMS`) | **worker** (`Worker`) | OCR (`OCR`, §6) |
|---|---|---|---|
| Root Directory | — (the repository root) | — (the repository root) | `/spikes/national-id-ocr` |
| Railway Config File | — (empty) | — (empty) | — (empty) |
| Builder | Railpack | Railpack | Dockerfile |
| Build environment | V3 | V3 | V3 |
| Dockerfile Path | — | — | `Dockerfile` |
| Custom Build Command | `npm run build -w packages/contracts && npm run build -w apps/api && npm run build -w apps/web` | `npm run build -w packages/contracts && npm run build -w apps/api` | — |
| Watch Paths | — | — | `/spikes/national-id-ocr/**` |
| Pre-deploy Command | `npm run db:sync-indexes -w apps/api` | — | — |
| Custom Start Command | `npm run start -w apps/api` | `npm run start:worker -w apps/api` | — (the image starts itself) |
| Healthcheck Path | `/health/ready` | — | — |
| Healthcheck Timeout | 300 s | — | — |
| Pre-deploy Timeout | — (empty; if set, 660 s or more — §4a) | — | — |
| Restart Policy | On Failure, 10 retries | On Failure, 10 retries | On Failure, 10 retries |
| Replicas | 1 | 1 | 1 |

(On Failure with 10 retries is also Railway's default restart policy.)

Why the values are what they are — `apps/api/src/railway-services.spec.ts` and
`apps/api/src/operator-cli-build.spec.ts` hold the record to each of these:

- **Both build commands run `npm run build -w apps/api`.** The api's build regenerates the
  manifest of «البرمجيات والإصدارات» (`/system/stack`) from the lockfile, so every deploy bundles
  what is installed ([design](../12-planning/system-stack-page.md) §13). The contracts build
  first: the api compiles against their output. Only the app builds the web, which it serves.
- **Both start commands go through npm.** `npm run` sets `npm_config_user_agent`, which is where
  `/system/stack` reads the npm version; `node dist/server.js` as the start command would leave the
  page without it.
- **The app's pre-deploy command is the index sync** (§4a), run from the built image. Its
  timeout stays empty, or at least a minute beyond the sync's own ten-minute limit: a shorter one
  kills the step and fails the deploy.
- **The app runs one replica.** Area names are checked and written one at a time inside the
  process (`area.service.ts`); a second replica would not share that lock, so it moves out of the
  process before the count goes up (§8). One worker is the reviewed configuration.
- **The app's healthcheck is the readiness route the api serves** (`app.ts`), and 300 s is the
  window the boot is written to: nothing slow is awaited before the port opens (`server.ts`).
- **OCR builds its own Dockerfile from its own folder, and has no start command** (§6).
- **The worker's Chromium** for contract PDFs comes from two variables,
  `RAILPACK_DEPLOY_APT_PACKAGES` and `CHROMIUM_PATH` (§3), not from a setting.

The specs also fail if a `railway.json` or `railway.toml` appears anywhere in the repository — any
file git tracks, or a new one it does not ignore: until 2027-01-01 Railway would read one at the
repository's root or a service's root, and what it says would silently win over the service's
settings; after that Railway reads none, and the file would only mislead.

### Switching the worker over — once, when the files were deleted

The **app** and **OCR** never had a Railway Config File set: Railway read `/railway.json` and
`spikes/national-id-ocr/railway.json` for them, which say what their settings now say, and from
the deploy of the commit that deleted them it reads nothing. (That commit also rebuilds OCR: the
deleted file is under its watch path.) The **worker** is different. Its Railway Config File names
`/railway.worker.json`, which that commit deletes, and the order of the two steps matters.

- **Never deploy the worker with that field empty on a commit that still holds `/railway.json`.**
  With no Config File set, Railway reads a `railway.json` at the service's root or the
  repository's root, and what it says wins over the settings. For the worker that is the app's
  file. The worker would then build the web as well, run the index sync as its pre-deploy step
  with the worker's variables, start `npm run start -w apps/api` and be health-checked on
  `/health/ready`: a second api, and no queue consumers or scheduler (notifications, the outbox
  relay, scheduled actions) until a good deploy replaces it. Clearing the field and deploying that
  change before the merge does exactly this, and so does any worker deploy in that window —
  another merge, a redeploy.
- **The safe order:**
  1. **Merge with the field still set.** The merge's worker build fails with "config file not
     found" (the file is gone from that commit), and the running worker deployment keeps running.
     The field may instead be cleared before the merge, provided the change stays **staged, not
     deployed,** until the merge commit is on `main`.
  2. **Clear the worker's Railway Config File, and deploy so the worker builds the merge commit or
     a later one.** Watch the build: if it names an older commit, or runs
     `npm run build -w apps/web`, abort it before it deploys.
  3. **Read it back on that deployment:** its commit is the merge or later; the build runs
     `npm run build -w packages/contracts && npm run build -w apps/api` and not the web's build;
     there is no pre-deploy step; the deploy log shows `worker running`, never `api listening`.
- **Until 2027-01-01, never build the worker from a commit made before that merge** — a revert of
  the change, or a redeploy of a deployment from before it. That commit holds `/railway.json`, and
  the worker would silently run as an api again; a revert also removes the specs that object to
  the file. From 2027-01-01 Railway reads no such file.

### Changing a setting safely

1. **One pull request changes `infra/railway/services.json`** and the table above. The specs say
   whether the code still agrees with it, and the reviewer sees the change as a diff.
2. **Change the same setting on Railway** (the service → Settings) when that pull request merges.
   A setting the new code needs — a new script, a new route — goes on once the merge's deploy has
   succeeded, followed by a redeploy of the service; a setting the running code works with either
   way can go on first. A change made in the dashboard waits, staged, until it is deployed: deploy
   it, never leave it staged.
3. **Read it back.** The service's Settings page shows the value; the build log prints the build
   command, the deploy log the pre-deploy command and the healthcheck path. It must equal the
   record.
4. **A change made on Railway first** — an emergency — gets its pull request the same day, so the
   record never describes something Railway is not doing.
5. **Never add a `railway.json` or `railway.toml`** to make a change: put it in the service's
   settings and in the record.

### Later: Infrastructure as Code

Railway's successor to Config as Code is Infrastructure as Code: a `.railway/railway.ts` that the
Railway CLI compares with the live project and applies when someone runs it (a merge applies
nothing, and Railway does not read `.railway/` during deploys). It is **not adopted now**: its
TypeScript SDK (`railway` on npm) is in beta, announces breaking changes, and releases several
times a week. It is the later option: once it settles, the record above is what that file would
declare, and adopting it is a change of its own.

## 1. Data stores

- **MongoDB — must be a replica set.** The platform uses real multi-document transactions
  (ADR-005), which standalone MongoDB rejects. Use **MongoDB Atlas** (the free M0 tier is
  a replica set) — or any replica-set-enabled cluster. Railway's basic MongoDB template is
  a standalone instance and **will fail on the first hire/registration**.
- **Redis** — add Railway's Redis template to the project (cache, rate limiting, queues).

## 2. Create the services

1. **New Project → Deploy from GitHub repo** → pick this repo. That first service becomes
   **app**. Set its settings from the table in §0 — build command, pre-deploy command, start
   command, healthcheck path and timeout, restart policy — before its first deploy. Generate a
   public domain for it (Settings → Networking).
2. **Add a second service from the same repo** → name it **worker** → set its settings from §0.
   Leave **Railway Config File** empty: the repository has no config file. No public domain.
3. Attach a **Volume** to **app** (e.g. mount path `/data`) for uploaded files.

> ⚠️ **This topology has a known defect — see [ADR-020](../03-decisions/ADR-020-shared-file-storage.md).**
> A Railway volume attaches to exactly one service, but the file store is shared between **both**:
> the worker writes contract PDFs and evaluation-batch packages that the app must serve, and reads
> the company logo and applicant attachments the app uploaded. With a volume on **app** only, those
> worker-written files are unreachable from the app and the worker's own reads fail silently.
> Separately, if the volume is missing altogether, `STORAGE_DRIVER=railway` falls back to a
> directory *inside* the container, which every deploy erases. The fix is an object store shared by
> both services — designed in
> [shared-file-storage-design.md](../12-planning/shared-file-storage-design.md), pending a decision.

## 3. Environment variables

**app** and **worker** share most values (use a shared variable group if you like):

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `MONGO_URI` | the Atlas connection string (includes the db name). Each process names itself to Atlas (`appName`: `ecms-server`, `ecms-worker`, `ecms-sync-indexes`, an operator CLI by its file name), over any `appName` in the string; the `mongo connected` log line shows it |
| `REDIS_URL` | `${{Redis.REDIS_URL}}?family=0` |
| `JWT_ACCESS_SECRET` | long random secret (required in production) |
| `STORAGE_SIGNING_SECRET` | long random secret (required in production) |
| `PLATFORM_ENCRYPTION_KEYS` / `PLATFORM_ENCRYPTION_ACTIVE_KEY` | the master key ring that seals stored secrets — `id:<base64 of 32 random bytes>` entries, comma-separated (`openssl rand -base64 32`) — and the id of its active key. **The same values on both services.** Production refuses the published dev key, and the app does not start when the active id is not in the ring (§4d) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_SECURE` | your mail provider |
| `NOTIFICATIONS_EMAIL_FROM` | e.g. `EGYCASH <no-reply@yourdomain>` |
| `WHATSAPP_PROVIDER` | `disabled` until Meta/Twilio credentials exist (`meta`/`twilio` + `WHATSAPP_API_TOKEN`, `WHATSAPP_ACCOUNT_ID`, `WHATSAPP_FROM_NUMBER`) |
| `ETISALAT_SMS_URL` | empty until Etisalat Egypt's API page gives the SMS endpoint. The template id and the token are entered on `/system/messaging` («الرسائل التلقائية»), not here; while this is empty every SMS answers `sms endpoint not configured` without a request |

**app only:**

| Variable | Value |
|---|---|
| `VITE_API_BASE_URL` | `/api/v1` (baked into the web build — same-origin) |
| `WEB_STATIC_DIR` | `/app/apps/web/dist` (absolute — `npm start -w` runs with cwd `apps/api`, so a relative path resolves wrong) |
| `API_PUBLIC_URL` | `https://<app-domain>` (signed download URLs) |
| `WEB_PUBLIC_URL` | `https://<app-domain>` (the setup/activation links in messages; also the domain passkeys belong to — ADR-035) |
| `WEBAUTHN_RP_ID` | leave unset — passkeys use the host of `WEB_PUBLIC_URL`. Set it only to share passkeys with a parent domain. Changing the host later orphans every passkey (people sign in with their password and add the device again) |
| `CORS_ORIGINS` | `https://<app-domain>` |
| `COOKIE_SECURE` | `true` |
| `STORAGE_DRIVER` | `railway` (local disk rooted at the volume; Railway injects `RAILWAY_VOLUME_MOUNT_PATH`) |
| `MONGO_QUERY_TIME_LIMIT_MS` | optional; default `30000` (30 s), the api's ceiling on one database read (MongoDB `maxTimeMS`, 0 to 600000); `0` turns it off. A read stopped there logs `mongo operation stopped at its time limit` (command, collection, duration); a request that fails on it answers 503 `QUERY_TIMEOUT` and logs `query time limit reached` (path). The worker and the operator CLIs never set it |
| `ATM_CREW_LISTS_IMPORT` | leave unset. Set for one release only, to load the ATM crew's sectors and lines once at boot, and removed after it ([atm-crew-lists.md §4.2](../12-planning/atm-crew-lists.md)). The boot log says `atm: crew lists added` with the counts |
| `VITE_APP_VERSION` / `VITE_APP_BUILD` | leave unset — see below |

`PORT` is injected by Railway and honored automatically. Changing `VITE_API_BASE_URL` or
any `VITE_*` value requires a **redeploy** — it is a build-time value.

**The version on screen.** The user menu, the crash screen and the captain's phone screens show
«Version 2.2.0 · 5f1e139» — displayed only to somebody signed in; no public page shows it — the
root `package.json` version and the commit the bundle was built
from. Both are stamped by `apps/web/vite.config.ts` at build time, so nothing needs setting. The
commit comes from `RAILWAY_GIT_COMMIT_SHA`, which Railway provides to a build deployed from
GitHub; a `railway up` upload carries no commit, and then only the version shows. Set
`VITE_APP_VERSION` or `VITE_APP_BUILD` only to show something else. After a deploy, open the
user menu: the hash there should be the commit you deployed.

> **Why `?family=0` on `REDIS_URL`:** Railway private networking is IPv6-only; without it
> ioredis resolves the private hostname over IPv4 and the queues fail with
> `connect ETIMEDOUT`. `family=0` lets ioredis use whichever family DNS returns.

**worker only — contract PDF rendering (optional but recommended):**

The Contracts module renders its PDFs in the **worker** through headless chromium. Without
these variables generation still completes and the print view serves exports — only the
downloadable PDF is skipped.

| Variable | Value |
|---|---|
| `RAILPACK_DEPLOY_APT_PACKAGES` | `chromium fonts-noto fonts-noto-color-emoji` (installs the browser + Arabic-capable Noto fonts into the deploy image) |
| `CHROMIUM_PATH` | `/usr/bin/chromium` |

**worker only — outbound to three public hosts (no variable):** the software check behind
«البرمجيات والإصدارات» (`/system/stack`) runs in the **worker** — nightly at 01:20 UTC, two minutes
after a deploy that changed what is installed, and on «فحص الآن» — and asks `registry.npmjs.org`,
`pypi.org` and `endoflife.date` for latest releases, advisories and end-of-support dates, sending
package names and versions only
([ADR-045](../03-decisions/ADR-045-software-stack-checks-reach-public-registries.md)). Nothing to
set: those hosts are allowed by the check's own policy, not by
`OUTBOUND_HTTP_ALLOWLIST`, and the npm version the page shows comes from `npm_config_user_agent`,
which npm itself sets for `npm run start`. Where the worker cannot reach them, the page reads
«لم يُفحص» and still shows what is installed. To turn the check off, pause the scheduled task
`platform.softwareStack.check` (`scheduledTask.manage`, `POST
/api/v1/platform/scheduled-tasks/platform.softwareStack.check/pause`): no nightly run, no run after
a deploy, and «فحص الآن» refused until it is resumed. Both services' build runs
`npm run build -w apps/api`, which regenerates the page's manifest from the lockfile: keep that
command in both services' build command (§0; [design](../12-planning/system-stack-page.md) §13).

## 4. First boot

1. Deploy both services; **app** reports healthy on `/health/ready`.
2. Seed the initial accounts once — service shell (or `railway run` locally):

   ```bash
   node apps/api/dist/seed.js
   ```

   This creates the super-admin/HR logins from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`
   (+ `SEED_HR_*`). **Set both passwords as service variables before seeding**, each to a
   password of its own: the defaults are published in the repository (`env.ts`, `.env.example`),
   and with `NODE_ENV=production` the seed refuses them — and refuses one password for both
   accounts — before it writes anything. In production the seed also leaves «two-step sign-in
   enforced for privileged accounts» ON; outside production it switches that off so the dev
   logins work without an authenticator. Sign in, enrol two-step sign-in, and change both
   passwords. Boot-time seeds (permissions, navigation, notification templates, settings) run
   automatically and idempotently on every deploy.

   **`HR_ONLY_USER_IDENTIFIERS`** (api **and** worker): the comma-separated e-mails of the
   accounts confined to the HR module (`apps/api/src/hr-only-access.ts`). It has **no default** —
   the accounts are named in the service variables, never in the repository — and an empty value
   confines nobody. Set it before the first deploy of a release that relies on it.

3. Open `https://<app-domain>` → log in with the seeded admin.

## 4a. Indexes — built before every deploy

`autoIndex` is off in production, so the indexes the schemas declare exist only if something
builds them. The **app**'s pre-deploy command (§0) runs the index sync, in its own container with
the app's variables, before the new deployment starts:

```bash
npm run db:sync-indexes -w apps/api      # = node apps/api/dist/sync-indexes.cli.js
```

| `INDEX_SYNC_MODE` | What the pre-deploy step does |
|---|---|
| `report` (default) | Lists every missing index in the deploy log — `index sync: would build` — and builds nothing. |
| `apply` | Builds the missing indexes one at a time — `index sync: built`. |

Neither mode drops or changes an index. A unique index that existing rows violate is **not**
built: a warning, `index sync: unique index NOT built — existing rows violate it`, names the
collection, the index and up to five document ids per duplicate group (never the duplicated
values) for someone to resolve; the deploy goes on. For a new TTL index the report says how many
documents it would delete the moment it exists (`wouldRemoveNow`); for a partial TTL index, only
the rows its filter covers.

Two more warnings name an index the step leaves alone, in both modes:

- `index NOT built — its keys are indexed under another name` (`conflictsWith`): an index already
  on the server, built by hand or under MongoDB's default name, is the same index to MongoDB, so
  a build under the declared name would be refused on every deploy. Someone decides whether to
  replace it.
- `index differs from its declaration — left as it is` (`differs`): an index has the declared
  name but another definition. `differs` lists which of its keys, `unique`, partial filter,
  `sparse` or TTL. The step never rebuilds it; the old definition stays in force until someone
  does. Partial filters are compared as written, so one written in another but equivalent form (an
  `$in` list in another order, say) shows here too.

`index not built` is a build the server refused or a scan that ran out of time; its `reason` gives
the server's error code and message, with any quoted duplicate key removed (a duplicate-key
refusal is recorded as `existing rows violate the unique index`). `indexes not read — the
collection was skipped` means the collection's index list could not be read for a reason other
than the collection not existing yet; its declarations were neither reported nor built.

The step never fails the deploy because of the database, a duplicate or a slow build: a database
it cannot reach, or a run still going after ten minutes, is logged as `index sync failed` /
`still running after ten minutes` and the deploy goes on. An invalid app environment
(`INDEX_SYNC_MODE=APPLY`, say) fails it like any deploy; the app would not start with it either.
Leave the app service's **Pre-deploy Timeout** empty, or set it to 660 s (eleven minutes) or more:
a shorter one can stop the step before its own ten-minute limit, and the deploy fails.

**Switching it on.** Leave `report` for the first deploy, read the summary line
(`index sync: REPORT ONLY …`) and the warnings and `would build` lines in the deploy log — the
duplicates, conflicts, drifted indexes and TTL counts above all — then set `INDEX_SYNC_MODE=apply`
on the **app** service. Every deploy after that builds whatever a code change declared.

## 4b. Go-live imports — finished, and no longer in the build

> **NOTHING TO RUN, AND NO DATA SHIPS.** The Fleet, IT and Operations go-live imports read the
> owner's sheets and scans from `apps/api/assets/`, which the build copied into `dist/`. They all
> ran in production (every `go-live:*` mark `done` on `GET /api/v1/fleet/go-live`, and in
> `it_go_live_runs` / `operations_go_live_runs`), and with PR-1 of the 2026-12 security
> remediation the folder, the copy (`publicDir`) and their start calls are gone: no build carries
> company data and no boot imports it into an empty database. The rows live in MongoDB, the scans
> and photos in Files behind each module's access checks.
>
> **What still starts at boot** reads only the database: the Fleet repairs (`accidents-clear`,
> `violations-restore`, `odometer-fix`, `readings-fix`, `dealership-backfill`), the one-off cleans
> of the stored run reports — Fleet's (`go-live:mask-outcomes:v1`: a full card number or phone in
> an outcome becomes its last four) and IT's (`go-live:it-mask-outcomes:v1`: every phone number,
> SIM serial and device serial, tag, printed label or IMEI in an `it_go_live_runs` outcome becomes
> its last four, the api only, right after Fleet's) — IT's register restart, consumable types and
> screen grants, HR's working-hours grants, Fleet's «حدد السائق» grant
> (`violation-name-driver-grants`, the api only, below) and Fleet's driver licence grant
> (`driver-licence-narrow-grants`, the api only, right after it, below). Each is versioned in its
> run collection, so a redeploy repeats none of them; each writes its outcome (counts only) where
> `GET /api/v1/fleet/go-live` or its own collection shows it. The Fleet seed also still runs the
> reset (`go-live:reset:v2`, once per database) and the house vocabulary (create-if-missing, every
> boot); both read only code. On a database that never went live (a developer's, a fresh
> install, CI), the five Fleet repairs close at once as `notLive` and write nothing; IT's clean
> records zeros where there is no IT run row.
>
> **«حدد السائق» is given once, from the database (owner, 2026-12-14, B6).** The release that adds
> `fleetViolation.nameDriver` (a branch user names the driver of an «مجهول» fine) runs
> `go-live:violation-name-driver-grants:v1` once, on the api only, on Fleet's run lease
> (`fleet_go_live_runs`). It reads only roles. It looks for the role the branch users share: a role
> that grants `fleetOdometer.view`, has at least one active assignment at BRANCH scope over named
> branches, and none at organization scope or over every branch. It never touches an
> organization-wide role, a delegation, `super-admin`, `platform-admin` or an HR-only role.
> Production could not be inspected before the release, and the owner expects exactly one such
> role, so the step is conservative. Its outcomes, all `done` and all counts only:
>
> - **exactly one role** (the expected first boot): that role gains the key and nothing else —
>   `{ matchedRoles: 1, rolesChanged: 1, holders }`, `holders` being the number of people who hold
>   the role. The role change is audited under the seeding admin;
> - **more than one role: HOLD** — nothing changes, `{ held: true, matchedRoles, rolesChanged: 0 }`
>   and a log warning. A held run is finished: give the key by hand on the roles screen;
> - **no role** — nothing changes, `{ matchedRoles: 0, rolesChanged: 0 }`. Give the key by hand if
>   it is needed (on a developer's or a fresh database this is the normal outcome).
>
> With no seeded admin it records a `no-admin` refusal, claims nothing and tries again at the next
> boot; on an error it records `reason: 'error'` and the next boot retries after the lease. A
> redeploy repeats nothing, and a key an administrator removes later stays removed. The checks are
> in §4c.
>
> **The driver licence keys are given once, from the database (owner, 2026-12-22: «التحديث
> يديهم»).** The release that keeps branch users outside «المهندسين» from editing «السيارات» and
> «السائقين» adds two keys, `fleetDriver.editLicenseExpiry` («تعديل تاريخ انتهاء رخصة السائق») and
> `fleetDriver.uploadLicenseImage` («رفع صورة رخصة السائق أو تغييرها»). It runs
> `go-live:driver-licence-narrow-grants:v1` once, on the api only, on Fleet's run lease
> (`fleet_go_live_runs`), started right after the «حدد السائق» step. It picks the role by the SAME
> rule as that step (the same code, `selectNameDriverRoles`), so it finds the same role unless the
> roles changed in between. It never touches an organization-wide role, a delegation,
> `super-admin`, `platform-admin` or an HR-only role. Its outcomes, all `done` and all counts only:
>
> - **exactly one role** (the expected first boot, when the «حدد السائق» step's row shows
>   `matchedRoles: 1`): that role gains the two keys and nothing else —
>   `{ matchedRoles: 1, rolesChanged: 1, holders, roleHoldsDriverView }`. `holders` is the number
>   of people who hold the role. `roleHoldsDriverView` is `true` when the role also grants
>   `fleetDriver.view`; without it the two keys reach no driver. The role change is audited under
>   the seeding admin;
> - **more than one role: HOLD** — nothing changes, `{ held: true, matchedRoles, rolesChanged: 0 }`
>   and a log warning. A held run is finished: give the two keys by hand on the roles screen;
> - **no role** — nothing changes, `{ matchedRoles: 0, rolesChanged: 0 }`. Give the keys by hand if
>   they are needed (on a developer's or a fresh database this is the normal outcome).
>
> No seeded admin, an error, a redeploy and a key removed later behave as in the «حدد السائق»
> step. The same release adds the setting `fleet.edit.fullEditBranchName` (default «المهندسين»):
> nothing to set on Railway, and nothing is written for it at boot. The checks are in §4c.
>
> **The two one-off copies of the signatories ran and are gone.** PR-1 shipped a step that copied
> the names the papers printed into their settings (Fleet's custody papers, licence-expense memo
> and printed reports) and one that copied the ID card's signer into HR's ID-card settings. Both
> ran once in production (`done`, with names written) and the next release (security step 3)
> deleted them and their start calls. The settings they wrote stay in the database and are changed
> from their screens; the code's defaults name nobody, so a fresh database prints the offices over
> blank lines until somebody saves the names.
>
> **The company's facts on the hiring papers are copied once, from the database (A29).** The
> contract, form 1 and the bank letter printed the company's facts from text in their code; the
> code now prints them from `{{company.*}}` placeholders filled from «بيانات الشركة في أوراق
> التعيين» (`hr_hiring_paper_settings`). On the first boot of that release, the api — **only** the
> api, and **awaited, right before** the hiring-template sync, because the sync's rewrite of the
> three rows erases the only copy — runs `go-live:hr-hiring-paper-facts-to-db:v1` once
> (`hr_go_live_runs`, counts only). It reads **only the database**: each value from the stored
> template row, found by matching the new papers' text, with the facts' placeholders as capture
> groups, against the old row; the step's source holds no value. It writes only empty facts, in
> one transaction with its run row, audited under the seeding admin with a `source` line. Its
> statuses: `done` (`{ rows, written, alreadySet, edited }`), `done` with `notLive: true` on a
> database that never printed a hiring paper (nothing copied; the values leave its rows),
> `alreadyDone`, `noAdmin` and `held`. **`held`, `noAdmin` and an error keep the papers as they
> were** — each with its own log line: a row that does not match word for word (or reads two ways)
> or a contract already generated from the old contract row (`held`), no seeded admin (`noAdmin`)
> or any error (`copying the company's facts failed`) writes nothing, records no run, and holds the
> three papers' new revisions, so they keep printing exactly as before; the next boot tries again (a
> generated contract holds it until a code decision). While they are held, the card names each
> one as still printing its previous text. The release after production shows `done` deletes the
> step.
>
> **No rollback past that release once the step shows `done`.** The three rewritten rows print from
> `{{company.*}}`; the previous release resolves those keys to nothing, raises no issue, and its
> sync never rewrites a row whose revision is above its own. So it prints empty boxes and dotted
> lines on form 1 and the bank letter, and generates a contract with an empty first party, frozen
> for good. The deploy itself has that window: the new api runs the copy and the sync before it
> listens, while the previous deployment still serves — generate no contract until the new
> deployment is healthy. If a rollback is ever forced, generate no contract and print no hiring
> paper until rolling forward.
>
> **An import in the future** reads a file the operator places on the service's private volume
> for the run, or an upload screen — never a file committed to git. `scripts/check-secrets.mjs`
> fails CI on a tracked `*-go-live/` folder, an owner's file (`xlsx`, `csv`, `docx`, `zip`, `gz`,
> a database export …), a file named by a card or phone number, a picture that is not an approved
> file, and on card numbers that pass Luhn, PIN fields and SIM serials anywhere in the tree. Phones,
> national IDs and other 16-digit numbers fail when a change ADDS them: on a pull request and on a
> push to `main` / `develop`, it reads every commit, every added blob and every commit message.
>
> **A non-production database** that booted the api before PR-1 (a developer's volume, a staging
> or preview environment) imported the real data automatically: drop it, or wipe the fleet and IT
> collections and their Files.

The commands below are the manual path for a future import — a dry run against the live database
first, then the write. Their input file is placed on the service's private volume for the run and
deleted afterwards; it is never committed.

Both are **dry-run by default** — they read, resolve every name against the live database, print
exactly what they would do, and write nothing. `--write` is the only thing that applies them, and
both are **re-runnable**: a name already in a catalog is left alone, a car already in the registry
is updated rather than duplicated. A run that fails halfway is finished by running it again.

They are built into `dist/` for this reason — the image installs with `--omit=dev`, so `tsx` is
absent and the `npm run …` forms work only on a developer machine.

> **Set `HR_PROVISION_MISSING_LOGINS=false` first.** Both commands boot the platform, and the boot
> runs HR's login backfill — a login for every employed employee that has none, and a WhatsApp
> message and an email to each carrying a setup link. It defaults to `true`, it happens before
> either command reads a row, so a **dry run would send them too**, and nothing recalls a delivered
> message. Both commands refuse to start while it is on. Turn it back on afterwards.

```bash
# 1. The house vocabulary: workshops, work types, spare parts, mission types, insurers.
#    Flags «صيانة» and «صيانة + إصلاح» as resetting the maintenance counter.
node apps/api/dist/fleet-vocabulary.cli.js
node apps/api/dist/fleet-vocabulary.cli.js --write

# 2. The vehicles. Upload cars.json and the photo folder to the private volume first; delete both after.
#    REFUSES and names them if any branch in the data is missing from /system — add those first,
#    under the company's own branch codes; the importer will not invent one.
node apps/api/dist/fleet-vehicles-import.cli.js --file ./cars.json --photos ./cars_license_photos
node apps/api/dist/fleet-vehicles-import.cli.js --file ./cars.json --photos ./cars_license_photos --write
```

The import refuses, before writing anything, when a row cannot be read; when a branch it names is
not in `/system`; when a plate, chassis or motor number is already held by another vehicle; or when
a name it would create is one character from one already in a catalog (`--allow-near-duplicates`
says that was deliberate). It exits non-zero if any car was lost, so a script or a scheduler sees
it rather than reading the last line.

Afterwards, set each vehicle type's maintenance interval on `/fleet/settings`. The importer creates
them with `0`, which is how the alarm engine says «no service distance» — so the maintenance alarm
stays silent for every imported car until the number is filled in.

## 4c. Company data never goes into git — and the checks after the 2026-12 remediation deploy

**The rule.** A sheet, scan, statement or export from the owner — and any value copied out of one
(a card number, PIN, phone, SIM serial, account, plate, chassis or engine number, serial, terminal,
employee code or person's name) — never enters the repository: not as data a deploy imports, not
in a spec, fixture, comment, document, CHANGELOG line or commit message. Real data reaches the
product only through the database: an import reads a file the operator places on the service's
private volume for the run (the operator CLIs below, `--file`), or an upload screen. A short list that
holds no secret and nobody's data (the ATM sectors' and lines' names) may come in a private variable
instead, set for one release and removed after it: `ATM_CREW_LISTS_IMPORT` (§3). Specs and
examples use the reserved synthetic shapes in the header of `scripts/check-secrets.mjs`; CI runs
that guard over the tree and, on a pull request, over every commit and commit message. Names the
papers print (signatories, the ID card's signer) are settings, saved from their screens — and so
are the hiring papers' company facts: the contract's legal representative and signatory and the
head office, the establishment's insurance number and address, the insured basic wage and the
payroll bank and the company's code there, saved on «بيانات الشركة في أوراق التعيين» («قوالب
العقود»).

**Before deploying PR-1** (the release that removed the data):

1. `HR_ONLY_USER_IDENTIFIERS` is set on the api **and** the worker (§4): the code no longer names
   anybody, and an empty value confines nobody.
2. Every file-reading go-live mark is `done` (Fleet on `GET /api/v1/fleet/go-live`, IT in
   `it_go_live_runs`, Operations in `operations_go_live_runs`), including
   `go-live:fuel-card-thumbs-files:v1`: a step whose file is gone can never finish.

**After the PR-1 deploy**, on production:

1. The boot logs show no `the go-live data is not in this build` line and no go-live error.
2. `GET /api/v1/fleet/go-live` lists `go-live:mask-outcomes:v1` as `done` (counts only), and no
   outcome shows more than a card's last four. (The two signatory copies (§4b) were checked
   `done`, with names written; security step 3 then removed both steps.)
3. A user who may view fuel cards but not reveal them still sees every go-live card's thumbnail
   (they are read from Files only now).
4. The custody papers («إعداد المذكرات»), a licence-expense memo and a printed Fleet report show the
   same signatories as before — now from their settings screens.
5. An HR-only account still reaches HR only.
6. An ID card prints with the same signer name and title, unsigned; after HR uploads the signature
   from «إعدادات الكارنيه» (on any card, `employee.editPersonal` company-wide), a card printed by a
   holder of the print grant carries it.
7. «تصحيح أرقام الكروت» still reads every unit as done.

**After the security step 3 deploy**, on production:

1. `it_go_live_runs` holds `go-live:it-mask-outcomes:v1` with an outcome of counts only —
   `{ rows, masked, phones, sims, serials, failed }`, `failed` 0 — and no IT run row's outcome
   shows more than a phone's, a SIM's or a device's last four («•••• 1234»), the branch custody's
   `tag` and `externalTag` included (a Dell's service tag is its serial). A row whose rewrite
   failed leaves no run row: the next boot of the api retries, finding less to do.
2. The custody papers, a licence-expense memo, a printed Fleet report and an ID card still show
   the same signatories: they are read from their settings, which the removed copies wrote.

**Before deploying the hiring papers' company facts (A29)**, on production — read-only, counts and
booleans only:

1. The contract, form 1 and the bank letter each have ONE row, untouched (`changedBy` and
   `updatedBy` null), at `paperRevision` 2 / 5 / 2, and each section equals the old code's
   (the fingerprint method of the survey): 3 × true.
2. `hr_contracts` rows with the contract's key and a non-null `pinnedTemplateVersion`: 0. Above 0,
   the copy holds the revisions (the deploy is still safe; the papers print as before).
3. The seeded admin exists (boolean); `hr_hiring_paper_settings` does not exist or has 0 rows.
4. `INDEX_SYNC_MODE` is known: `apply` builds `ux_hiring_paper_settings_key` before the deploy; the
   step builds it anyway.

**After that deploy**, on production — counts and booleans only:

1. The boot log has the step's `done` line and the sync's report with `revised` holding the three
   keys; no `held`, `noAdmin` or error line.
2. `hr_go_live_runs` holds `go-live:hr-hiring-paper-facts-to-db:v1` with the outcome
   `{ rows: 3, written: 8, alreadySet: 0, edited: 0 }` — counts, no value.
3. `hr_hiring_paper_settings`: one row, `key: 'default'`, every fact non-empty (booleans), the digit
   facts Latin digits only (boolean), `__v` 0.
4. The three rows are at 3 / 6 / 3, `templateVersion` 1, their placeholders holding the facts'
   keys; a whole-text-node count of the old literals over every template body is 0.
5. Putting the settings into the three rewritten rows, digits folded, equals the old code's text:
   3 × true. Checks 4 and 5 read the old code from git history (origin/main before A29): run them
   **before** the history purge (task #35), which removes it.
6. One audit entry `hiringPaperSettings` `create` with the `source` line; three SYSTEM `update`
   entries `paperRevision`.
7. The owner prints one hiring pack for a test candidate and sees the same contract first party,
   the same form 1 (both pages) and the same bank letter as before.
8. Contracts generated since the deploy whose pinned template's placeholders hold
   `company.signatoryName` but whose frozen `variables` have it empty: 0 (a count). Above 0, the
   previous deployment generated them during the overlap (§4b): HR amends each one.

**After the «حدد السائق» deploy** (Fleet, `fleetViolation.nameDriver`), on production — counts
and booleans only:

1. `GET /api/v1/fleet/go-live`, read by a user who holds `fleetVehicle.create` or
   `fleetDriver.manage` organization-wide, lists `go-live:violation-name-driver-grants:v1` as
   `done`. Its outcome is counts only, never a name or an id.
2. The expected outcome is `{ matchedRoles: 1, rolesChanged: 1, holders }`, with `holders` equal to
   the number of branch users the owner named. A later boot leaves the row as it is: the run is not
   repeated.
3. `held: true` (more than one role matched) or `matchedRoles: 0` (none did): nothing was changed.
   Give the key by hand on the roles screen to the role the branch users share, then check 4.
4. The number of roles that grant `fleetViolation.nameDriver`, other than `super-admin`: 1. No
   organization-wide role and no delegation gained it.
5. When the step gave the key (check 2): one audit entry, an `update` of that role, its actor the
   seeding admin. A key given by hand is audited under whoever gave it.
6. A branch user who holds the role opens «المخالفات» and sees only the «مجهول» drivers' fines of
   his branch, with «حدد السائق»; the organization-wide users see the screen as before.

**After the driver licence deploy** (Fleet, «السيارات» and «السائقين» for a branch user), on
production — counts and booleans only:

1. `GET /api/v1/fleet/go-live`, read as above, lists `go-live:driver-licence-narrow-grants:v1` as
   `done`. Its outcome is counts and one boolean only, never a name or an id.
2. The expected outcome is `{ matchedRoles: 1, rolesChanged: 1, holders, roleHoldsDriverView: true }`,
   with `holders` equal to the number of branch users the owner named, and to the «حدد السائق»
   row's `holders` when no one joined or left the role in between. A later boot leaves the row as
   it is.
3. `held: true` (more than one role matched) or `matchedRoles: 0` (none did): nothing was changed.
   Give the two keys by hand on the roles screen to the role the branch users share, then check 4.
   `roleHoldsDriverView: false`: the keys were given, but they act only beside `fleetDriver.view`;
   the owner decides whether that role should read «السائقين».
4. The number of roles that grant `fleetDriver.editLicenseExpiry`, and the number that grant
   `fleetDriver.uploadLicenseImage`, other than `super-admin`: 1 each. No organization-wide role and
   no delegation gained them.
5. When the step gave the keys (check 2): one audit entry, an `update` of that role, its actor the
   seeding admin.
6. «إعدادات الحركة» shows «الفرع الذي يعدّل السيارات والسائقين بالكامل» = «المهندسين», and the name
   matches an active branch on `/system`. A user of «المهندسين» still edits «السيارات» and
   «السائقين» as before; so do the organization-wide users.
7. A branch user who holds the role (and no grant over «المهندسين») sees «السيارات» with no add,
   edit, status, delete or picture action. On «السائقين» he sees, on his branch's drivers only, the
   pen of «تاريخ انتهاء الرخصة» and the upload or replace of «صورة رخصة السائق», and no delete.

## 4d. Secrets sealed at rest — the key ring, the boot refusal and the count

**The key ring.** `PLATFORM_ENCRYPTION_KEYS` and `PLATFORM_ENCRYPTION_ACTIVE_KEY` (§3) carry the
same values on the **app** and the **worker**: the worker's nightly sweeps re-wrap what the api
opens. Rotating a key and dropping an old one follow
[platform crypto](../02-architecture/platform-crypto.md), and every key that was ever active is
kept outside Railway for as long as a backup could be restored.

**The app does not start in production without a usable key** (since DB-4 step 1, which seals the
TOTP secret). When the active key id is not in the ring, or a key is not 32 bytes, the api stops
before it listens and before the boot writes anything, logging `api boot failed` with a message
that names the two variables. The deploy fails its `/health/ready` healthcheck and Railway keeps
the deployment before it serving, so nobody is locked out. Fix the variables on the app service and
redeploy. The worker does not make this check.

**The count.** From a service shell:

```bash
node apps/api/dist/secrets-at-rest.cli.js                     # dry run: counts only, writes nothing
node apps/api/dist/secrets-at-rest.cli.js --report ids.json   # and the ids to look at
node apps/api/dist/secrets-at-rest.cli.js --write             # app shell only: seal and repair
node apps/api/dist/secrets-at-rest.cli.js --restore-kept-pin <card id>   # alone; see DB-6 below
```

It does not boot the platform, so it runs on the app's and the worker's shells alike, with no other
variable to set (`HR_PROVISION_MISSING_LOGINS` stays as it is). It prints:

- `secrets at rest: the secret store on this service`: `provider`, `available`, `currentKeyId` and
  `keyRing`, which lists each key id with its key check (16 hex digits of an HMAC of the key, never
  the key).
- `secrets at rest: TOTP secrets`: `{ scanned, enabled, plaintextOnly, sealedOnly, both,
  bothMismatch, unopenable, enabledWithoutSecret, byKeyId }`, deleted accounts included.
  `unopenable` is counted on that service's own ring.
- `secrets at rest: fuel-card PINs`: `{ scanned, withPin, plaintextOnly, sealedOnly, both,
  bothMismatch, kept, unopenable, byKeyId }`, deleted cards included. `scanned` is every card,
  `kept` the cards that hold a PIN they had before beside their own (below); `unopenable` and
  `byKeyId` count the kept ones too.

`--write` seals every plaintext-only secret with the boot's own step, then gives every account
whose ref will not open, or opens to another secret, a new ref sealed from the plaintext. It then
seals and clears every fuel-card PIN still in the clear, with the boot's own step again, counts
both again, and exits 1 if anything failed. It seals under the shell's own active key, so it runs
on the **app**'s shell, and it refuses before connecting when the store has no usable key.
`--report` writes ObjectIds only — accounts grouped as `unopenable`, `mismatch` and
`enabledWithoutSecret`, fuel cards as `unopenable` and `kept` — to a file that lasts as long as the
shell's container.

**After the deploy of DB-4 step 1**, on production:

1. The app's new deployment is live: its log shows `api listening` and no `api boot failed`. If the
   deploy failed, the deployment before it is still serving (see above).
2. The first boot logs `users: plaintext TOTP secrets sealed` with
   `{ scanned, sealed, raced, failed, keyId }`, `failed` 0. A later boot logs it only when it found
   something to seal: a rollback and a return write plaintext-only rows again.
3. On the **app**'s shell, the count reads `plaintextOnly` 0, `bothMismatch` 0, `unopenable` 0 and
   `enabledWithoutSecret` 0, with every ref in `byKeyId` on the active key. `sealedOnly` stays 0
   until step 2.
4. On the **worker**'s shell, the same command shows the same `currentKeyId`, the same `check` for
   every key id and the same counts as the app's. An `unopenable` there that the app does not show
   means the two rings differ: correct the worker's variables before its next nightly run.
5. The next morning the worker's log has `users: TOTP secret key rotation pass` with
   `rotated: 0, failed: 0`. A `rotation pass skipped` warning instead means the worker's store has
   no usable key: correct its `PLATFORM_ENCRYPTION_*` variables (step 4 shows what is wrong).
6. A TOTP account signs in with a six-digit code and with a backup code, and passes a step-up
   (adding a passkey).

A count that is not 0: `--report` names the accounts, and `--write` on the app's shell repairs
`bothMismatch` and an `unopenable` ref that has a plaintext beside it. An account counted in
`enabledWithoutSecret`, or `unopenable` with no plaintext, cannot be repaired: it signs in with a
backup code only, and enrols again after an administrator resets its two-step sign-in (the reset
also removes its passkeys and signs it out).

**Rolling back.** Going back from step 1 to the release before it changes nothing for anybody: the
plaintext is still written and read. Step 2, after a soak the owner decides, stops writing and
reading it and removes it. From then on, **never redeploy anything older than step 1**: record step
1's deployment id.

### The fuel-card PINs (DB-6)

The release that seals them has no second copy: the api's first boot on it seals every PIN and
clears the one in the clear, and that cannot be undone from the database. The keys are then the only
way to read a PIN.

**A deploy that fails its healthcheck may have sealed the PINs already:** the sealing starts before
the app listens. The deployment that goes on serving then reads every sealed PIN as missing, though
nobody rolled anything back. If the failed deployment's log has the sealing line below, or cards that
had a PIN show none, treat the deployment still serving as one rolled back to («Rolling back», below)
and get this release live again.

**Before the deploy:**

1. The key ring is escrowed: every key id in `PLATFORM_ENCRYPTION_KEYS`, with its value and its key
   check, is kept somewhere the owner controls outside Railway
   ([platform crypto](../02-architecture/platform-crypto.md), «Keep every key that was ever active»).
2. The count, run on the **app**'s and the **worker**'s shells of the release before (it is there
   since DB-4), shows the same `currentKeyId` and the same `check` for every key id. Otherwise
   correct the worker's variables first: its nightly re-wrap would seal PINs the app cannot open.

**After the deploy**, on production — counts and card ids only:

1. The app's log has `fleet: fuel-card PINs held in the clear, sealed` with
   `{ scanned, sealed, cleared, emptied, kept, raced, failed, keyId }`: `sealed` is the cards that
   had a PIN, `kept` and `failed` are 0. It is not awaited, so it may follow `api listening`.
   `failed` above 0 leaves those cards as they were, still readable; the next boot tries again.
   `raced` above 0 is a card edited on the old deployment during the overlap: `--write`, or the next
   boot, seals it. A later boot logs the line only when it found something.
2. On the **app**'s shell, the fuel-card count reads `plaintextOnly` 0, `both` 0, `unopenable` 0 and
   `kept` 0, with `sealedOnly` equal to `withPin` and every ref in `byKeyId` on the active key. A
   card counted in `plaintextOnly` or `both` was edited on the old deployment during the overlap:
   `--write` seals it. A card counted in `kept` had its PIN changed since the deploy (below).
3. On the **worker**'s shell, the same command shows the same counts and the same key checks. An
   `unopenable` there that the app does not show means the two rings differ.
4. A holder of `fleetFuelCard.reveal` opens a card on «بطاقات الوقود» and sees its PIN.
5. The next morning the worker's log has `fleet: fuel-card PIN key rotation pass` with
   `rotated: 0, failed: 0`.

**`kept`** counts the cards whose PIN was replaced by another since this release first sealed it: the
one before stays on the card, sealed. A PIN changed on purpose is counted too and needs nothing. Two
ways of replacing one do need a look, because an earlier release sees no PIN on a sealed card and
asks for one on **any** edit, so what was typed may be anything:

- **the card was edited on an earlier release** (a rollback, or the old deployment during the
  overlap). What was typed is sealed as the card's PIN on this release's next boot, and a warning in
  the app's log, `fleet: these fuel cards hold a PIN typed on an earlier release`, names the card
  ids;
- **a card list or an edit window loaded from the earlier release was saved on this one**, during the
  overlap or after a return. No warning names it. The audit log does: after the deploy, and after
  every return from a rollback, look at the fuel cards' edits since then that changed «كلمة السر».

`--report` lists every card in `kept`. For each one that needs a look, somebody who has the card
checks which PIN is right:

- the one ECMS shows: nothing to do. The earlier one stays, sealed, and no screen shows it;
- an earlier one: `--restore-kept-pin <card id>` on the **app**'s shell swaps the card's PIN and the
  last one it had before. Run again, it brings back the one before that and, after the last of them,
  the PIN it started from; with one kept, that is swapping them back. Reveal the PIN on «بطاقات
  الوقود» after each run. It prints the card id and an outcome, never a PIN: `swapped`, or why
  nothing was (`notFound`, `noKeptPin`, `heldInTheClear` — run `--write` first — `keptUnopenable`,
  `raced`), and exits 1 then. It writes no audit entry, so note who ran it and why;
- neither: type the right one on the card.

**`unopenable` above 0** is a card with a PIN, its own or an earlier one, sealed on a key this ring
does not have, or whose stored value was altered. Revealing it answers a server error, never an empty
PIN. Put the key back if it is known, **before** anybody types a PIN on the card: typing one drops
the values that do not open. Otherwise type the PIN again on the card.

**Rolling back** to a release before this one locks nobody out, and no PIN is lost, but until this
release is back:

- every sealed PIN reads as missing: the card shows none, and there is nothing to reveal;
- **every edit of a card asks for its PIN**, whatever is being edited. What is typed is stored in
  the clear, and sealed when this release boots again (above). Once it is back, whoever has «بطاقات
  الوقود» open reloads the page: a list loaded before goes on asking for PINs;
- **do not run «تصحيح أرقام الكروت» there**: that release would move the numbers without their
  sealed PINs.

## 4e. Recurring tasks — moving to BullMQ 6 in two deploys

BullMQ 6 no longer has the API the recurring tasks were armed with until 2026-12-23
([ADR-009, amended](../03-decisions/ADR-009-bullmq-jobs.md)). So the move is two releases, never one:

- **A — the schedules move, on BullMQ 5.** Same package, new way of arming.
- **B — the package goes to 6.** Only after A is live on **both** services and the worker's log says
  every task is converted (below). A task still armed the old way when the worker starts on 6 may
  queue jobs without their data, and those fail.

**Deploying A.** A push to `main` deploys **app** and **worker**; the order does not matter and there
is nothing to set. Before it, look at the tasks marked paused on `GET
/api/v1/platform/scheduled-tasks` (`scheduledTask.view`): pausing used to mark a task and leave it
firing. From A on it stops, so resume any that should still run.

**The first `scheduler armed` line** in the **worker**'s log, one per boot (and one more when a task
is paused or resumed during it):

| Field | What it counts | At A's first boot | Later |
|---|---|---|---|
| `count` | tasks in the registry, paused ones included | as before | the same |
| `armed` | schedules converted, or armed for the first time | nearly all | 0, or a new task or cron |
| `kept` | already converted, left as they are | 0 | nearly all |
| `busy` | armed the old way and due at that moment: the run goes first, and the next boot converts it | 0 to a few | 0 |
| `removed` | armed but not wanted: a paused task, a deleted one, the old time of one whose time changed; a line, `recurring job disarmed`, names each | any | usually 0 |
| `failed` | refused by Redis; an error line, `recurring job could not be synced`, names each | 0 | 0 |

`kept`, `armed` and `busy` together are the active tasks. **Ready for B** is a line from A with
`busy` 0 and `failed` 0; when either is not, restart the worker and read the next line.

**Deploying B** (`bullmq` 6.7.13). Check that line first: it must come from A, with no older release
run on the worker since. Then a push to `main` deploys both services, in any order; jobs queued by
one version are run by the other. Its first `scheduler armed` line shows the same tasks as `kept`,
and `armed`, `busy` and `failed` 0. **Rolling B back to A is safe.** Going back further, to a release
before A, is safe as well, but the way forward again is A first, then its line, then B.

**Rolling A back is safe**, on either service or both. A schedule has the same id in Redis under both
releases, so the older one finds the entry and its next job already there and adds no second one; no
task runs twice, then or on the return. Pausing stops working again until the return.

## 5. Serving under a subpath — `https://egycash.com.eg/ecms`

The whole app can live under a path prefix on the company domain while still running on
Railway. Two pieces:

### 5.1 App configuration (prefix-aware build + runtime)

Set on the **app** service (replacing the corresponding §3 values), then redeploy:

| Variable | Value |
|---|---|
| `BASE_PATH` | `/ecms` — mounts the api (`/ecms/api/v1`), the web, and the refresh-cookie path under the prefix; `/health/*` also stays at the root for Railway's probe |
| `VITE_BASE_PATH` | `/ecms/` (asset base + router basename — build-time) |
| `VITE_API_BASE_URL` | `/ecms/api/v1` |
| `API_PUBLIC_URL` | `https://egycash.com.eg/ecms` |
| `WEB_PUBLIC_URL` | `https://egycash.com.eg/ecms` (activation links become `https://egycash.com.eg/ecms/activate?token=…`) |
| `CORS_ORIGINS` | `https://egycash.com.eg` |
| `COOKIE_SECURE` | `true` |

The worker needs no path-related variables.

### 5.2 Reverse proxy on the egycash.com.eg web server

Railway custom domains are host-based, so a *path* on an existing domain is delegated by
the server that already hosts `egycash.com.eg`. Nginx example — **the prefix is passed
through verbatim** (no rewriting; the app expects it), and the `Host` header must be the
Railway domain because Railway's edge routes by host:

```nginx
location /ecms {
    proxy_pass https://<app-service>.up.railway.app;   # no trailing URI part — path passed as-is
    proxy_set_header Host <app-service>.up.railway.app;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Client-IP $remote_addr;          # the caller, as nginx saw it — overwritten, never appended
    proxy_set_header X-Forwarded-Proto https;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;            # future websocket use
    proxy_set_header Connection "upgrade";
    client_max_body_size 30m;                          # ≥ MAX_UPLOAD_MB
}
```

Behind such a proxy, Railway's edge sees the proxy as the client, so its `X-Real-IP` is the
proxy's address for everybody, and every user would share one per-IP rate-limit bucket. Set
`CLIENT_IP_HEADER=x-client-ip` on the service: nginx writes that header itself from the address it
saw, replacing anything the caller sent. Do not point it at `X-Forwarded-For` (or leave it empty,
which falls back to that header's left-most entry): nginx appends to whatever the caller wrote
there, so the caller would choose its own address. The `<app-service>.up.railway.app` host stays
publicly reachable, and a caller who goes around nginx can send its own `X-Client-IP`; only
restricting the service to the proxy closes that. A custom domain pointed straight at Railway, as
production is, needs none of this: the default `x-real-ip` is right.

(Apache equivalent: `ProxyPass /ecms https://<app>.up.railway.app/ecms` +
`ProxyPreserveHost Off` + `RequestHeader set Host "<app>.up.railway.app"` +
`RequestHeader set X-Client-IP "expr=%{REMOTE_ADDR}"`.)

Verify after deploy: `https://egycash.com.eg/ecms/health/ready` answers `{"status":"ok"}`,
the login page loads at `https://egycash.com.eg/ecms`, and after signing in the browser
holds the `ecms_refresh` cookie scoped to `/ecms/api/v1/auth`.

## 6. Optional — the National-ID OCR sidecar

Scanning a National ID card is an **assisted** feature: it pre-fills the applicant form and a
human confirms every field in the review dialog. The reader is a separate Python container
(`spikes/national-id-ocr/`) with the PaddleOCR weights baked into the image, so it makes no
outbound calls at runtime. **Deploy it only if you want the scan button to work** — with
`NATIONAL_ID_OCR_URL` unset the api keeps its null provider and applicants are entered by hand,
which is the default everywhere.

1. **Add a third service from the same repo** → name it e.g. **nid-ocr** (production: `OCR`,
   private endpoint `nid-ocr`) → set its settings from §0: **Root Directory** =
   `/spikes/national-id-ocr`, **Builder** = Dockerfile, **Dockerfile Path** = `Dockerfile`,
   **Watch Paths** = `/spikes/national-id-ocr/**` (a push that changes nothing there does not
   rebuild it), restart On Failure with 10 retries. **No public domain** — the card images are
   personal data and only the api and the worker need to reach it.

   > **Set the Root Directory, not only a Dockerfile Path.** The Dockerfile copies
   > `requirements.txt`, `src/`, `profiles/` and the rest from its own folder, so that folder has to
   > be the build's root; a Dockerfile Path of `spikes/national-id-ocr/Dockerfile` from the
   > repository's root fails the build.

   Leave the **start command empty**: the Dockerfile declares `ENTRYPOINT ["python"]` with
   `CMD ["-m", "nidocr.service"]`, and a Railway start command would be layered onto the
   entrypoint rather than replacing it — an `npm …` one dies with **"The executable `npm` could not
   be found"**, because the sidecar image is `python:3.11-slim` and has no Node in it.
2. Variables on **nid-ocr**:

   | Variable | Value |
   |---|---|
   | `OCR_PORT` | `8099` |
   | `OCR_PRELOAD` | `1` (loads the model at boot instead of on a recruiter's first scan) |
   | `OCR_LAYOUT_PROFILE` | *leave unset.* The image already defaults to `/app/profiles/egypt-nid.json`, the geometry measured from a real card. Set it only to point at your own calibration — and note the file must exist in the container, because a profile that fails to load raises at start rather than falling back silently. |

3. Point **both** the app and the worker at it. The app reads a card while HR or the applicant
   waits; the **worker** cuts card photos out and turns them upright, both a few seconds after a
   card is filed and in «إصلاح صور البطاقات» on the applicant documents page — set the variables in
   the shared env group, or on both services:

   | Variable | Value |
   |---|---|
   | `NATIONAL_ID_OCR_URL` | `http://nid-ocr.railway.internal:8099` — the host is the service's **private networking endpoint** (Settings → Networking), not its name: production's `OCR` answers at `nid-ocr` |
   | `NATIONAL_ID_OCR_TIMEOUT_MS` | `20000` (default; raise only if the service runs cold) |
   | `NATIONAL_ID_OCR_ACCESS_CODE` | only when the sidecar has `OCR_ACCESS_CODE` set: the same code |

   > **A worker without `NATIONAL_ID_OCR_URL`** cuts nothing while the app still offers it: a new
   > card stays as it was uploaded, and «إصلاح صور البطاقات» stops at once with «خدمة المهام الخلفية
   > غير مربوطة بقارئ البطاقات». The worker's log says so at boot. Set the variable on the worker,
   > redeploy it, and press «متابعة» in that window: the run carries on where it stopped.

Sizing: the image carries the recognition weights and PaddlePaddle, so give the service more
memory than the api (it holds the model resident) and expect a slow first boot while it loads.
Model load happens once per container, not per request.

> **IPv6:** the sidecar binds `::` dual-stack for the same reason `REDIS_URL` needs `?family=0`
> — Railway's private network is IPv6-only, and a service bound to `0.0.0.0` is simply
> unreachable at `*.railway.internal`. Nothing to configure; noted because the symptom of
> getting it wrong is an OCR timeout that looks like a model problem.

Verify: the sidecar's deploy log ends with `nidocr listening on [::]:8099`, and in the app a
National-ID scan returns fields into the review dialog rather than "OCR unavailable".

## 7. Optional — the ClamAV virus scanner

Every upload is scanned before its bytes can be downloaded — **once a scanner is configured**
(Security Architecture §3). Without `CLAMAV_HOST` the files service runs exactly as it always
has: uploads are `unscanned` and served on the usual authorization alone. Deploy this when you
want the scan. It is one more service from the same repo, like the OCR sidecar.

1. **Add a service from the same repo** → name it **clamav** → set, in its settings:

   | Setting | Value |
   |---|---|
   | Root Directory | `/infra/clamav` |
   | Builder | Dockerfile |
   | Dockerfile Path | `Dockerfile` |
   | Watch Paths | `/infra/clamav/**` |
   | Custom Start Command | empty — the image's own init runs `freshclam` and `clamd` |
   | Restart Policy | On Failure, 10 retries |
   | Railway Config File | empty |
   | Volume | mounted at `/var/lib/clamav` (step 2) |
   | Memory | 2 GB (step 3) |

   **No public domain** — only the api and the worker talk to it, over the private network.
   Record the service in `infra/railway/services.json`, and name it in
   `apps/api/src/railway-services.spec.ts`, in the pull request that switches the scanner on (§0).

2. **Attach a Volume** at `/var/lib/clamav`. The signature database is ~300 MB and refreshes
   hourly; without the volume it downloads from scratch on every deploy, and the service answers
   nothing for those minutes.

3. Size it: `clamd` holds the signatures in memory — **give the service 2 GB**. A smaller
   allocation is the classic symptom of "clamd is not answering" in the api log with a healthy
   service card.

4. Point **both** the app and the worker at it. The worker runs the scan; the app has to know a
   scanner exists to mark an upload `pending` instead of `unscanned` — set the variables in the
   shared env group, or on both services:

   | Variable | Value |
   |---|---|
   | `CLAMAV_HOST` | `clamav.railway.internal` — the service's **private networking endpoint** (Settings → Networking), which need not be its name |
   | `CLAMAV_PORT` | `3310` |
   | `CLAMAV_TIMEOUT_MS` | `60000` (default; a 25 MB file scans in a few seconds) |

   `infra/clamav/Dockerfile` already sets `StreamMaxLength 500M`: above `MAX_UPLOAD_MB`, and equal
   to the largest PDF or ZIP ECMS builds for a security-check batch. If you raise either past
   that, raise it there too — a file larger than the stream limit fails its scan and sits at
   `pending`.

> **IPv6:** the Dockerfile binds clamd to `::`. The official image listens on `0.0.0.0`, which
> is unreachable at `*.railway.internal` — same reason the OCR sidecar binds `::` and
> `REDIS_URL` needs `?family=0`.

**What changes once it is on.** Every new upload is `pending` until the worker has streamed it
to clamd and heard back — a second or two — and a download in that window is refused with
`FILE_SCAN_PENDING` ("still being scanned, try again in a moment") rather than served on trust.
A hit is `blocked`, permanently, and the uploader's screen says so. A file the daemon could not
answer for (service restarting, signatures still loading) stays `pending` and is rescanned every
fifteen minutes until it has an answer.

**Files uploaded before the scanner existed stay `unscanned`** and keep serving as before —
nothing is scanned retroactively on its own, because withholding every old attachment at once
is a decision to take at a chosen hour. When you are ready, from the **app** service shell:

```bash
node apps/api/dist/rescan-files.cli.js            # dry run: how many files it would withhold
node apps/api/dist/rescan-files.cli.js --write     # mark them pending and queue the scans
```

(`HR_PROVISION_MISSING_LOGINS=false` must be set in the shell, as for every platform-booting
command.) Each file is withheld only until its own verdict lands — the worker gets through a
few files a second — and anything the queue dropped is picked up by the fifteen-minute sweep.

Verify: the api's deploy log says `virus scanner registered: clamd reachable` (or, while the
signatures load, `clamd is not answering — uploads will stay pending until it is`, which clears
on its own). Then upload any file and watch it go `pending → clean` in the file's details; the
EICAR test string in a `.txt` upload goes `pending → blocked`.

## 8. Notes

- **Worker is required**: notifications, the outbox relay, scheduled personnel actions,
  offer expiration and the invitation expiry sweep all run there. Without it the app works
  but nothing asynchronous happens.
- **Scaling**: `app` runs **one** replica (§0). Its state lives in Mongo/Redis, but
  area names are checked and written one at a time inside the process (`area.service.ts`): move
  that lock out of the process before adding a replica, and change the record and the spec that
  holds it in the same pull request. Keep **one** worker replica unless queues demand more (the
  scheduler tolerates replicas via locking, but one is the reviewed configuration).
- **Uploads** live on the app volume — attach the volume before enabling file features in
  production; losing the volume loses the files (S3/Azure drivers exist when object
  storage is preferred: `STORAGE_DRIVER=s3|minio|azure`).
- CI (`.github/workflows/ci.yml`) deploys nothing and reads nothing on Railway. Its api tests
  hold `infra/railway/services.json` to the code (§0); keeping the record equal to the services'
  settings is the pull request's job.
