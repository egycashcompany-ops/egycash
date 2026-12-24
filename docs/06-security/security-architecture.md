# Security Architecture

ECMS handles identity documents, salaries, and cash-operations data. Security is a platform
property — implemented once in Layer 1, inherited by every module. Aligned with OWASP ASVS L2.

## 1. Authentication

Design per [ADR-006](../03-decisions/ADR-006-jwt-refresh-tokens.md); summary:

```mermaid
sequenceDiagram
    participant B as Browser (SPA)
    participant A as API (auth)
    participant R as Redis
    participant M as MongoDB

    B->>A: POST /auth/login (credentials)
    A->>M: verify user + argon2id hash
    A->>M: create session (hashed refresh token, family)
    A-->>B: access JWT (15m, in memory) + refresh cookie (httpOnly, 7d)
    Note over B: access token expires
    B->>A: POST /auth/refresh (cookie)
    A->>M: validate + ROTATE token (same family; at most once a minute)
    alt token given up before the previous one (theft)
        A->>M: revoke entire family
        A->>R: denylist sessionIds
        A-->>B: 401 AUTH_SESSION_REVOKED (+ audit + alert)
    else valid
        A-->>B: new access JWT + new refresh cookie
    end
```

The token before the current one is still taken, at most ten times in ten minutes, until the current
one is itself exchanged: a phone that is closed before it has written the new cookie down comes back
with the old one (ADR-006, amended 2026-12-23, with what this costs). An older token, or one time
more, closes the session and is reported once.

Controls: argon2id hashing · configurable password policy (settings) · per-IP and per-account
login rate limits · lockout with backoff · session list & revocation UI · **inactivity timeout**
· every auth event audited · TOTP 2FA · **passkey sign-in** (fingerprint / Face ID, WebAuthn —
[ADR-035](../03-decisions/ADR-035-passkey-sign-in.md), counts as the second factor). Designed-in
extension point: OIDC SSO.

**«تفعيل الحساب» creates a login and never replaces one** (`self-activation.service.ts`). An employee
who has never signed in gives their code, mobile and national ID, and chooses a password. A code
nobody has, a national ID that does not match and somebody who has left get one answer. Three say
more: the mobile alone is different; all three matched and the account already has a password (sign
in with it); and the five failed attempts per employee per 15 minutes are used up (wait). The last
comes as soon for a code nobody has. A code may be typed in Arabic digits, without its leading zeros
or by its number alone, and every spelling counts against the same five (`employeeCodeKey`).

**Sign-in failures are named, not merged (owner's decision).** The login endpoint used to answer
an unknown identifier and a wrong password identically, so that nobody could learn which accounts
exist by trying addresses at the login page. It no longer does: `AUTH_IDENTIFIER_UNKNOWN` and
`AUTH_INVALID_CREDENTIALS` are distinct, and the screen tells the person which of the two boxes
was wrong. The owner weighed the enumeration risk against staff who could not tell why they were
refused, and chose to name it.

What carries the weight instead: a limit on **failed sign-ins per address**
(`AUTH_FAILED_LOGIN_LIMIT_PER_IP`, 30 per five minutes — an unknown identifier or a wrong
password; once used up, every sign-in from that address is refused until the window ends, correct
passwords included), **ten attempts per five minutes per identifier**, a ceiling of 200 sign-in
requests per five minutes per address, an audit row and an `AuthLoginFailed` event for every
attempt, and account lockout with backoff after repeated failures. The address is the one the
edge saw (`X-Real-IP`), not one the caller wrote. Every other account state (locked, suspended,
never activated) already had its own code and has only become visible in the UI. When the owner
decided, the limit was ten sign-in attempts of any kind per address, and the decision was to be
revisited if the login page became reachable from outside the company network. **It is**
(ecms.egycash.com.eg), so the owner should re-confirm it with the limits above in mind.

**Inactivity timeout (the setting `auth.session.idleMinutes`, default 30, from 10 to 1440 minutes;
[ADR-039](../03-decisions/ADR-039-inactivity-window-is-a-setting.md)).** It is set on the settings
page under «عام» → «الدخول وكلمات المرور»; it replaced the `SESSION_IDLE_MINUTES` deployment
variable, and nothing switches it off. A session whose `lastUsedAt` is older than the window is
**revoked** at its next renewal — not merely refused,
because a valid cookie that survives the deadline is the hole the control exists to close. The
reason is recorded (`idle-timeout`) and a `sessionRevoked` row is written, so an administrator
reading the log can tell «stepped away» from «taken over» (`refresh-reuse`).

The clock is `lastUsedAt`, which the browser keeps fresh by renewing **while somebody is there**
and stops the moment they are not (`platform/auth/idle-session.ts`): a renewal only happens when
there has been activity since the previous one, so a working session never times out however long
it lasts, and an abandoned one is not held open by a timer. Only a person moves that clock: a
renewal that a request needed after its access token expired (a badge poll, say) says
`presence: false`. It rotates the token but leaves `lastUsedAt` where the last person left it, so
polls cannot keep an abandoned screen open on the server, even with a window longer than the
15-minute token. The window travels to the browser in every sign-in and refresh response. A
renewal is judged by the longer of the current setting and the window that session's screen was
last told (`sessions.idleMinutesTold`). A person's renewal brings the current value in, together
with the clock; a request's renewal keeps telling the longer one. So a lowered setting never
closes a session before its screen has counted down, and from a person's renewal on, the countdown
on screen and the rule on the server are the same number. Saving the setting clears its cache, so the next renewal reads the new
value. The last minute is a warning with a
countdown, which is also what protects unsaved work from vanishing without notice.

The guard (`platform/auth/IdleSessionGuard.tsx`) is mounted on **every** signed-in surface: the
staff app (`RequireAuth`) and both portals (`RequirePortal` for gold customers,
`RequireApplicantPortal` for candidates), each sending an expired session back to its own sign-in
with `?reason=idle`. A surface without it renews only when its 15-minute access token runs out —
later than a window at the 10-minute floor — so the server would read a working portal session
as abandoned and close it mid-use.

## 2. Authorization

Model per [ADR-004](../03-decisions/ADR-004-permission-based-authorization.md); enforcement is
**layered — deny by default at every layer**:

| Layer | Check |
|---|---|
| Route middleware | `authenticate` → `authorize('applicant.edit')` — no route mounts without a permission declaration (kernel validates at boot) |
| Service | business-rule + record-level checks (e.g., transition guard permissions) |
| Repository | data scope (`own/branch/company/all`) applied automatically to every query |
| Frontend | `<Can>` gates (UX only — server remains the authority) |

Failure modes: 401 unauthenticated; 403 unauthorized; 404 where existence itself is sensitive.
All 403s are audited (permission probing is a signal).

## 3. Data protection

- **In transit:** TLS everywhere (Railway-terminated), HSTS.
- **At rest:** the database provider's disk encryption, and beneath it:
  - **Sealed by the platform secret store** — envelope encryption, AES-256-GCM, a data key per
    value under a master key from `PLATFORM_ENCRYPTION_KEYS`
    ([platform crypto](../02-architecture/platform-crypto.md),
    [secret store](../02-architecture/secret-store.md)). Each value is bound to its record and
    field, so a copy moved to another record does not open. Sealed: the automation credentials,
    the ATM register's safe-door combination, the maintenance mailbox's client secret, the SMS
    token, **every fuel card's PIN** (DB-6, since 2026-12), and **every account's TOTP secret**
    (DB-4, since 2026-12), with the enrolment's pending secret in the cache. IT's fingerprint
    transfers and removal backups are sealed with the same primitive directly. Every key that was
    ever active is kept for as long as a backup could be restored (platform crypto, «Keep every key
    that was ever active»).
  - **The TOTP secret is still stored in the clear too, for one release** (DB-4 step 1 of 2): the
    plaintext is written beside the sealed copy so that rolling back to the release before signs
    everybody in. Step 2 removes it after a soak the owner decides. Until then a copy of the
    database still reveals every TOTP secret.
  - **A fuel card's PIN is stored only sealed** (DB-6). The api seals at its boot any PIN an earlier
    release left in the clear and clears it; there is no second copy. An earlier release rolled back
    to stores the PINs typed on it in the clear, until this one boots again and seals them. A PIN
    that another replaces stays on the card, sealed, and only an operator can bring it back. The PIN
    is shown only to `fleetFuelCard.reveal`, and an edit that changes it is audited without either
    value. **Its reveal is a `GET` that writes no audit row**, unlike the register combination's:
    the open exception recorded in
    [ADR-034](../03-decisions/ADR-034-audited-reveal-of-a-sealed-value.md). **Not covered:** the full
    photo of a card shows its PIN sticker, and Files stores it as it is (it opens for the same
    grant); and the PINs committed to the repository before 2026-12 are in its git history, so they
    have to be changed with the bank.
  - **Hashed, never stored:** passwords (argon2id), TOTP backup codes, refresh tokens and offline
    check secrets (SHA-256).
  - **What sealing protects against:** a database-only compromise — an Atlas user, Data Explorer,
    a backup copy or an export. **Not** a compromise of the Railway environment, where the master
    keys live, nor of the running api, which opens what it needs. Snapshots, the point-in-time
    window and dumps taken before step 2 keep the plaintext TOTP secrets, and those taken before
    DB-6 the plaintext PINs, until they age out.
  - **Production does not boot without a usable key**, because signing in depends on it: an api
    whose active key is not in the ring stops before it listens, and Railway keeps the deployment
    before it serving ([deployment guide](../09-guides/railway-deployment.md) §4d).
- **PII handling:** national IDs, phones, addresses classified as PII → redacted from system logs
  (Pino redaction paths), never in URLs, masked by default in list views
  (`298*******4567`) with `*.viewSensitive`-style permissions for full display where required.
  The first such surface is IT's custody acknowledgment, which prints the holder's national ID:
  `itAsset.viewNationalId` decides who receives it in full (the receipt is otherwise read on
  `itAsset.view`), and HR hands it over through a directory lookup of its own rather than as a
  field of the shared `DirectoryEmployee` shape. A mobile line's acknowledgment prints it too, under
  its own grant since the lines got their own permissions (2026-11-17):
  `itMobileLine.viewNationalId`, the paper otherwise read on `itMobileLine.view`. The employees'
  Excel export carries it in full for everybody its filters match (the owner, 2026-12-23), behind
  `employee.export` alone and one audit row per export.
- **Files:** no static serving; authorized endpoint + short-lived signed URLs; per-category mime
  and size validation; checksum integrity; **virus scanning by ClamAV** on every upload when
  `CLAMAV_HOST` is set (`platform/files/virus-scan.processor.ts` behind the `virusScan` extension
  point of [ADR-010](../03-decisions/ADR-010-file-storage.md)). The scan runs in the worker; a file
  is `pending` until the daemon answers and is **withheld from every download path** meanwhile
  (`FILE_SCAN_PENDING`), `blocked` on a hit (`FILE_BLOCKED`), and rescanned every fifteen minutes
  if the daemon was down. A scanner that could not answer never yields `clean`.

## 4. Application security controls

| Threat | Control |
|---|---|
| Injection (NoSQL operator) | Zod validation at edge; repositories accept typed filters only; `express-mongo-sanitize` as belt-and-braces |
| Injection (regular expression) | Typed search text is escaped before it reaches `$regex` or `new RegExp`: a search box is text, never a pattern (IT's and Security's registers through `registerSearchPattern`, `shared/utils/register-search.ts`, where a digit also finds its Arabic-Indic forms). Since 2026-12 this holds for the ATM machine list, «المواقف الأمنية», «حركة الزوار» and «حركة الأجهزة» too, which had handed `search` to `$regex` as it came. `apps/api/src/infrastructure/database/regex-literal-guard.spec.ts` fails on a bare name or property handed to `$regex`, a `$regexMatch` `regex` or `new RegExp(` unless the spec names it, each named one read by hand. It reads one line at a time, so a template literal or a value on the next line is not checked |
| XSS | React escaping; no `dangerouslySetInnerHTML` (lint-banned); CSP via Helmet; access token never in storage APIs |
| CSRF | Refresh cookie `SameSite=Strict` + CORS allowlist; state changes require Bearer token (not cookie-authenticated) |
| SSRF | Every outbound request leaves through `infrastructure/http/outbound.ts` ([ADR-033](../03-decisions/ADR-033-outbound-http-one-door.md)): host allowlist (the configured base URLs, the SaaS hosts the code names, `OUTBOUND_HTTP_ALLOWLIST`), refusal of any destination resolving to a private/loopback/link-local address, redirects re-judged per hop; a guard spec forbids a bare `fetch` anywhere else. Browser-supplied Web Push endpoints must be public HTTPS. A caller that needs a public host nobody else may reach brings a **per-call policy** instead of widening the deployment's: the Google Maps short-link resolver, and the software check behind `/system/stack` (`SOFTWARE_STACK_POLICY`: exactly `registry.npmjs.org`, `pypi.org` and `endoflife.date`, no private address, worker only, with its own deadline, body cap and one retry per call; [ADR-045](../03-decisions/ADR-045-software-stack-checks-reach-public-registries.md)) |
| Brute force / abuse | Redis rate limiting per route class; lockouts; alerting |
| Mass assignment | DTOs are explicit Zod schemas — unknown keys stripped (`strict()`) |
| IDOR | Scope filtering in BaseRepository + record-level ownership checks in services |
| Dependency risk | Lockfile; `scripts/dependency-audit.mjs` fails CI on any **high or critical** advisory in production dependencies (waivable by id, with a reason and an expiry that itself fails CI once past) and **fails on a registry outage** unless a dated outage waiver is recorded; automated update PRs (Dependabot) are **off by the owner's decision** (2026-10-04) — dependency updates are made deliberately, in a change that is tested for them, and the audit gate above is the control that cannot be skipped; minimal dependency policy. **«البرمجيات والإصدارات» (`/system/stack`)** shows the same advisories every day, development and the OCR sidecar's Python packages included, with each waiver's end date, beside each component's latest release and end of support ([design](../12-planning/system-stack-page.md)); a guard spec fails when a declared dependency has no row on it |
| Secrets leakage | `.env` never committed; env schema validation; `scripts/check-secrets.mjs` scans every tracked file before `npm ci` and fails CI on a credential shape (private key, cloud/API keys, a connection string with a password, a JWT, a tracked `.env` or key file) — false positives are allowlisted by fingerprint with a reason. **Since 2026-12 it also guards personal and company data** (see below) |
| Personal and company data in the repository | Owner data is never committed: imports read a private volume or an upload. `scripts/check-secrets.mjs` normalises digits (Arabic-Indic, Persian, spaced, dashed, bracketed, dotted or underscored groups) and looks for card numbers, PIN fields (also as an assertion, `expect(card.pin).toBe(…)`), Egyptian mobiles, national IDs and SIM serials outside their **reserved synthetic shapes**. **What fails, where:** on the whole tree (every push and pull request) it fails on a credential, a card number that passes the Luhn check, a PIN field, a SIM serial and a forbidden path — a tracked `apps/api/assets/` or `*-go-live/` path, `.wip-notes/`, an owner's file (sheets, documents, mail, archives, database exports: `xlsx`, `csv`, `docx`, `pptx`, `msg`, `pst`, `zip`, `tar`, `gz`, `bson`, `sql`, `sqlite`, `db`, `archive` …), a file named with 11+ digits, an image, SVG or PDF that is not an approved file, or the signed ID-card artwork under any name; mobiles, national IDs and 16-digit numbers that fail Luhn are only **counted** there (hundreds of older synthetic ones predate the reserved shapes; moving them is a follow-up, after which the tree runs `--strict`). In **diff mode** — every pull request, and every push to `main` or `develop` — every rule fails on a value the change ADDS, in every blob any commit added (a merge's own resolution included) and every commit message. It never prints a digit of what it finds, not even in a file name, and its fingerprints hash the line's shape, never the value; the allowlist (maintainer-reviewed, CODEOWNERS) takes a reason with every entry, its paths are folders or exact files, and a path entry never covers a commit message. Reserved shapes, the only ones specs, fixtures, docs and messages use: card = issuer's 9-digit prefix + `000000` + one digit; PIN `0000`; mobile `0100000` + 4 digits; SIM `8920` + ≥ 10 zeros + a short index (19–20 digits); national ID `2 900101 GG 000 S K` (e.g. `29001010100001`); invented names; employee codes outside the live range (`99000xx`); obvious test plates; `TEST-` serials; ATM terminals `9999xxxx`. Error reports and logs share one personal-data field list (`PERSONAL_DATA_FIELD_NAMES`), and Sentry never captures an auth or fuel-card request body |

## 5. Auditability & monitoring

- 100% of mutations and all security events (logins, failures, permission denials, exports,
  file downloads) audited with actor/IP/requestId ([ADR-012](../03-decisions/ADR-012-logging-audit.md)).
- Security alerts (worker jobs): refresh-token reuse, repeated 403s per user, lockout storms,
  export spikes, dead-letter growth. Each is an `alertRaised` audit row plus the
  `platform.audit.alertRaised` event, which the notifications service delivers as a **critical**
  notification (bypassing quiet hours) to everyone with organization-wide audit-log visibility.
- **Break-glass use pages at once.** `authorize()` writes a `breakGlassUsed` audit row when a
  break-glass key (`file.purge`, `user.setupLink`, `user.manageSessions`, or a module's) is the
  authority a request passed on, and raises the `breakGlassUsed` signal from the request itself —
  not from the hourly sweep, which is the net under it. One alert per person per hour; every use
  keeps its row, naming the key and the route.
- `Applicant.Export`/`Print`-class permissions exist precisely so bulk data egress is a
  *granted, audited* capability — every export records who, what filter, and when.
- **Offline use on a phone** ([ADR-043](../03-decisions/ADR-043-offline-copy-on-an-enrolled-phone.md)).
  Turning it on for a phone is audited as `offlineGrantIssued` (the grant, its device label, its
  unlock method), and every revocation of that phone's grant as `offlineGrantRevoked`, with the
  recorded reason and the actor: the person, an administrator, the grant's owner for the phone's
  own wipe report, or no one when a contact with the grant (the anonymous check, or a renew beside
  the person's session) found the account stopped, no longer eligible or the switch off, or when
  an issue or a renew found it had raced a revocation (the reason is then that revocation's). A
  grant is revoked once; a later decision about it writes no second row. **Grant renewals are not
  audited**, as session refreshes are not: `lastContactAt` on the grant is their record. Which
  decisions revoke a grant: [account lifecycle](../02-architecture/account-lifecycle.md) §8. The
  check secret is a bearer value of which the server keeps only the SHA-256: error tracking never
  captures a body under `/api/v1/auth/offline` and scrubs `checkSecret` from every event, and the
  logger redacts it (DEC-34's mechanism).

## 6. Secure development lifecycle

- Security review is part of the PR checklist ([Development Workflow](../09-guides/development-workflow.md));
  changes touching auth/rbac/files require a second reviewer.
- Threat-model note required in design docs for new platform services.
- Production data never used in development; seed data is synthetic.
