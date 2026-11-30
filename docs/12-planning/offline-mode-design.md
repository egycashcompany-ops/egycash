# Offline mode — Design (v1.0, PROPOSED)

> **Status: PROPOSED, awaiting the owner's answers in §8 and the ADR approvals of §5.** No code
> exists. Implementation follows §7, slice by slice, after the design-review skill has been run on
> this document and both ADRs.

The installed app opens on a phone **without internet**, for the person who signed in on that
phone before: it shows a locked, encrypted copy of their own data, marked with when it was last
updated, and keeps the forms they fill until the network returns. The server stays the only
authority for sign-in, time, permissions and every decision. Nothing on the phone is ever accepted
by the API as a credential.

---

## 1. What the owner asked and decided

### 1.1 The request

«هل الـ APP بيشتغل Offline ؟ ويقدر الشخص يدخل على بروفايله ويكمل شغله لحد ما يعمل Sync للبيانات !؟
ومثلاً اليوزر يبقى محفوظ أو متكيش (معموله كاش هو والبيانات)», then «يعني مينفعش تسجيل الدخول يبقي
أوفلاين !؟». A proposal was put to him (OM1–OM7 below) and he accepted it. He then answered the two
questions it left: «72 ساعة ولكل الموظفين».

### 1.2 Decisions

| # | Owner | Decision | Why |
|---|---|---|---|
| **OM1** | «يعني مينفعش تسجيل الدخول يبقي أوفلاين !؟» — accepted: the first sign-in on a phone is online, because the password is checked on the server. | The first sign-in on a phone, and every sign-in after the copy expired or was wiped, is today's online sign-in (password, TOTP where the account needs it, or the ADR-035 passkey). Opening the copy offline is a **local unlock**: it creates no session and no token, and is never sent to the server as a sign-in. | A password can only be checked where its hash is. Sessions are born in one place (auth-account-lifecycle-design §16.2); a second birthplace on the phone would be a credential the server never issued. |
| **OM2** | Accepted: after that, a person who signed in before opens the installed app without internet, unlocking it with the phone's fingerprint or screen lock, or a PIN they choose. | The fingerprint path uses the WebAuthn PRF extension on the person's **sign-in passkey** (§3.4); a phone without PRF uses a **six-digit app PIN**. One method per copy. | PRF releases a secret only after the phone's own user verification, so the fingerprint is a cryptographic gate, not a screen that page script can skip. |
| **OM3** | Accepted: they see the last data saved, marked «آخر تحديث الساعة …». | A read-only copy. Every page drawn from it shows «آخر تحديث الساعة …» from the oldest query on the page; the day is added when it is not today, and the line turns amber after 24 hours. | Attendance changes as reader scans arrive; a day whose scans have not synced must not read as absent. |
| **OM4** | Accepted: personal data only, encrypted on the device, wiped at sign-out. | The copy holds only data that is the caller's **by construction** (§3.6), encrypted with AES-GCM (§3.5). One function wipes it (§3.8); sign-out calls it, offline too. | A list scoped by permission (My Leave's request list for a manager) would put other people's data on a phone. |
| **OM5** | Accepted: when the network returns the app checks with the server; if the session was closed, the account stopped or permissions changed, it closes and wipes the device copy. | A per-phone **offline grant** on the server answers wipe or keep before anything is unlocked (§3.8). A session **closed on purpose** (sign-out, revoked by the person or an administrator, a password reset or change, a stolen-cookie signal) or a **stopped account** wipes the whole copy. **Changed permissions** delete the cached reads at once and keep the person's unsent forms for the server to re-check. A session closed **only by the inactivity rule** asks the person to sign in again and keeps the copy — **pending §8 Q1**. | The inactivity window (at most 1440 minutes) is always shorter than 72 hours, so read literally the rule would wipe the copy, unsent forms included, after almost every offline stretch. |
| **OM6** | Accepted: forms that will be synced are filled offline and sent automatically when the network returns. | One closed **send queue** («بانتظار الإرسال», §3.7). v1 holds the attendance regularization request. It is sent from the open app as soon as a session is live: with no step after a short drop, and after **one fingerprint touch** (or the password) after a drop longer than the inactivity window — **pending §8 Q2**. | ADR-039 is kept: offline use never moves the server's inactivity clock, so the session is closed when the person returns after the window, and something must reopen it. |
| **OM7** | Accepted: never offline — the phone check-in (the time must be the server's; an offline punch would trust a phone clock the employee can change), approvals, anything with money, anything that needs an immediate server answer. | Every mutation fails at once offline (`networkMode: 'always'`); only the send queue defers a write, and its list of kinds is closed by a spec (§3.10). | Today TanStack Query pauses **every** mutation while offline and resends it on reconnect, approvals and money screens included (§2). |
| **OM8** | «72 ساعة» | Offline access ends **72 hours after the last authenticated contact with the server, by the server's clock**; after that an online sign-in is required. Every online contact slides the window. `OFFLINE_MAX_HOURS = 72` is a contracts constant, not a setting. | The owner fixed the number. A person who comes online daily never meets the limit. |
| **OM9** | «ولكل الموظفين» | Every account with an employee behind it and no external identity (ADR-017, ADR-027), with no role gating, in the installed app on a phone or tablet. The copy is the same set for an ordinary employee and an HR director. One organization switch, `auth.offline.enabled` (default **on**), is the emergency off. | Because the copy is own-data only, no role carries more onto a phone, which is what makes everyone safe. The system super-admin (no employee), gold customers and applicants are out. |

Decided on security and engineering grounds, recorded in ADR-042 and ADR-043 (§5):
- No token is persisted (ADR-006 stands).
- The service worker still caches no API response (`apps/web/public/sw.js:9-14` stands, and its
  two specs with it).
- The server's inactivity rule is unchanged (ADR-039 stands).
- One copy per phone: signing in with another account wipes the previous one.
- The mode needs Web Locks, IndexedDB and WebCrypto; a browser without them is not offered it.

---

## 2. How it works today

| What | Today | Where |
|---|---|---|
| Opening with no network | The bootstrap refresh is tried 3 times over about 4 s and ends `unavailable`. `bootstrapSession` returns `null` for that exactly as for `signedOut`, the app dispatches `signedOut`, and `RequireAuth` redirects to `/login` after a blank screen. | `apps/web/src/shared/lib/api-client.ts:177-229,296`; `apps/web/src/platform/auth/api.ts:162-169`; `apps/web/src/platform/app/App.tsx:89-102`; `apps/web/src/platform/router/RequireAuth.tsx:13-17` |
| Service worker | Caches the HTML shell (network first) and hashed `/assets/` (cache first, only once fetched), and deliberately **no API response**: «A cached API response is one user's data sitting in a shared browser profile». Pinned by specs. | `apps/web/public/sw.js:9-23,40-42`; `apps/web/src/platform/app/service-worker.spec.ts:167-178`; `installable.spec.ts:117-123,184-219` |
| Tokens | Access JWT (15 min) in memory only; refresh token in `ecms_refresh`, httpOnly, Secure, SameSite=Strict, path `${BASE_PATH}/api/v1/auth`, 7-day sliding. JS can neither read nor clear it. | `api-client.ts:1-25`; `apps/api/src/platform/auth/auth.controller.ts:33-51`; `apps/api/src/infrastructure/config/env.ts:136-137` |
| Inactivity | `auth.session.idleMinutes`, 10–1440, default 30, no off switch. The server revokes a stale session at its next renewal (`idle-timeout`, `AUTH_SESSION_IDLE`); only a person's renewal moves `lastUsedAt`. The web guard counts down and signs out locally, offline too. | `apps/api/src/platform/auth/auth.settings.ts:25`; `auth.service.ts:845-884`; `apps/web/src/platform/auth/IdleSessionGuard.tsx:72-95` |
| Why a session ended | A session already revoked answers `AUTH_SESSION_REVOKED` **whatever its reason**, checked before the inactivity rule; a concurrent rotation also answers `AUTH_SESSION_REVOKED`; rows are TTL-deleted at `expiresAt`. A refresh code therefore cannot tell «stepped away» from «phone reported lost». Nothing is pushed to devices. | `auth.service.ts:837-842,921-924`; `session.model.ts:53`; `apps/api/src/platform/notifications/notification.socket.ts:23-49` |
| Refresh across tabs | Single flight per tab only. On 2026-11-25 every tab refreshed at once, the parallel rotations read as token reuse, and 13 sessions were revoked. | `api-client.ts:231-285`; `auth.service.ts:1027-1030` |
| Mutations offline | No `networkMode` anywhere, so all 393 `useMutation` sites pause after the browser's `offline` event and fire on `online` — approvals and money screens included. It is an in-memory queue nobody chose, lost on reload. | `apps/web/src/shared/lib/query-client.ts:15-33`; `@tanstack/query-core` 5.101.2 `onlineManager.js`, `retryer.js:10-11,42-43` |
| A screen never opened online | Its lazy chunk is not cached; the failed import is read as a stale deploy and the page reloads — offline, into `/login`. | `apps/web/src/platform/app/stale-build.ts:20-60`; `apps/web/src/main.tsx:35-37`; `App.tsx:25-71` |
| Sign-out | Scattered: Topbar, the idle guard, `onAuthLost`, the login page, two portal shells. Offline, `/auth/logout` cannot be reached, so the server session and the cookie survive. Per-account `localStorage` keys survive sign-out. | `apps/web/src/platform/layout/Topbar.tsx:41-51`; `IdleSessionGuard.tsx:88-92`; `main.tsx:21-24`; `LoginPage.tsx:51-58`; `apps/web/src/platform/navigation/NavPrefs.tsx:12-22`; `passkeys.ts:117` |
| Browser storage | IndexedDB holds only the phone's attendance key (`ecms-attendance`, **one key a phone, not a person**). Drafts live in `sessionStorage` so they die with the tab. | `apps/web/src/modules/hr/attendance/mobile/lib/device-key.ts:1-31`; `apps/web/src/modules/it/mobile/vehicle-check-draft.ts:1-17`; `apps/web/src/modules/fleet/lib/draft-storage.ts:1-18` |
| Idempotency | API Standards §6 promises an `Idempotency-Key` store with a 24-hour replay; it is not built. The one client request id is the IT vehicle check's (`clientRequestId`, a unique index, a repeat answered before the car is judged). | `docs/04-standards/api-standards.md:87-90`; `apps/api/src/modules/it/vehicle-checks/vehicle-check.service.ts:115-119` |
| Regularization | Every ESS employee may file one. The duplicate guard is a non-atomic `findOne` over a non-unique index; the schema is `.strict()` with no client id. | `apps/api/src/modules/hr/ess-grants.spec.ts:42`; `regularization.service.ts:108-118`; `regularization.model.ts:57`; `packages/contracts/src/modules/hr-attendance.ts:1339-1352` |
| Pre-existing bug | My Attendance loads the photo from `/hr/employees/:id/photo`, which needs `employee.view`: an ordinary employee gets a 403 and an audited `permissionDenied` on every visit. | `apps/web/src/modules/hr/attendance/pages/MyAttendancePage.tsx:59`; `employee.routes.ts:316-322`; `rbac.middleware.ts:32-38` |

---

## 3. The design

### 3.1 The shape

```mermaid
stateDiagram-v2
  [*] --> unknown
  unknown --> signedIn: refresh renewed
  unknown --> locked: a copy on this phone, and no live session
  unknown --> signedOut: no copy
  signedOut --> locked: «فتح النسخة المحفوظة» on the sign-in page, not online
  locked --> offline: unlock (fingerprint PRF or PIN), only while not online
  offline --> locked: idle · hidden 5 min · «قفل الآن» · 72 h · clock suspect
  locked --> signedIn: online sign-in (one fingerprint touch, or the password)
  offline --> signedIn: network back, session renewed or signed in again
  signedIn --> signedOut: sign-out · online idle expiry (unchanged)
  locked --> signedOut: wipe
  offline --> signedOut: wipe
```

`authSlice` (`apps/web/src/store/authSlice.ts:6-24`) gains two statuses:
- **`locked`**: a copy exists on this phone, no session is live, and nothing is decrypted.
- **`offline`**: the copy is unlocked and no session is live.

`signedIn` is unchanged, and a signed-in page that loses the network stays `signedIn`: its data is
in memory and was fetched under a live session. Connectivity is a separate store (§3.8).

Everything new on the web lives in one platform folder, `apps/web/src/platform/offline/`. It is the
only code that touches the `ecms-offline` database, and a source-guard spec says so.

### 3.2 Who, where, and the switch

Offered only when **all** hold:
- `me.offlineEnabled` is true. This is a new MeDto field: the setting is on, `employeeId !== null`
  and `external === null` (the test `useHasEmployee` already makes, `apps/web/src/platform/home/home-api.ts:22-27`).
- The installed app on a touch device: `matchMedia('(display-mode: standalone)')` or
  `navigator.standalone`, and `matchMedia('(pointer: coarse)')`. On iOS in a Safari tab the card
  says to install first, because a Home Screen app keeps its own storage.
- `navigator.locks`, `indexedDB` and `crypto.subtle` (ECDH, HKDF, PBKDF2, AES-GCM) exist.

The server enforces the first condition itself when it issues a grant. It cannot see the second or
third, which only shape the offer.

### 3.3 Enrolment («استخدم التطبيق دون إنترنت»)

**Where it is offered.** A card on the welcome page under the punch card
(`apps/web/src/platform/home/WelcomePage.tsx:430`). It shows once per account and «ليس الآن» is
remembered for 30 days in `ecms.offlineOffer.<userId>`, as the passkey offer does (`passkeys.ts:117-142`).
A section «الاستخدام دون اتصال» in `apps/web/src/platform/account/SecurityPage.tsx` turns it on
and off.

1. **Choose the method.**
   - «البصمة أو قفل الشاشة» when `PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()`.
   - «رمز من 6 أرقام» otherwise, or by choice.
2. **Fingerprint path.**
   - The person needs a sign-in passkey. Without one, the existing «add a passkey» flow runs first
     (`passkeys.ts:72-100`); its server options now ask for `extensions: { prf: {} }` (§3.11).
   - `rpId` comes from `POST /auth/passkeys/authentication/options`; that challenge is left to
     expire unused.
   - A **local** `navigator.credentials.get` runs with these options:
     - `challenge`: 32 random bytes made on the phone;
     - `rpId`: from the options above;
     - `allowCredentials: []` (discoverable, as sign-in);
     - `userVerification: 'required'`;
     - `extensions: { prf: { eval: { first: prfSalt } } }`, where `prfSalt` is 32 random bytes
       passed as a `Uint8Array`. `@simplewebauthn/browser` 13.3.0 passes extensions through
       unchanged (`startAuthentication.js:34-38,111`).
   - The answer is accepted only when both hold:
     - `getClientExtensionResults().prf.results.first` is present;
     - `response.userHandle` equals `SHA-256('ecms-passkey-user:' + me.id)`, the handle the server
       stamps (`apps/api/src/platform/auth/passkey.service.ts:91-92`). On a shared phone this stops
       a colleague's passkey from becoming this account's key.
   - No PRF result: «لا يدعم هذا الهاتف الفتح بالبصمة دون اتصال…», and the PIN path is offered.
3. **PIN path.**
   - Six digits, entered twice.
   - Refused: one digit repeated, an ascending or descending run, the last six digits of the
     employee code, and the birth date as `ddmmyy` or `yymmdd` (from the cached summary).
4. **Grant.** `POST /auth/offline/grants` sends `{ deviceLabel, unlockMethod, boundCredentialId? }`
   and receives `{ grantId, checkSecret, serverTime, expiresAt }`. The server checks that
   `boundCredentialId` is one of the caller's passkeys.
5. **Vault** (§3.5).
   - Build the key pair and wrap its private half.
   - Write the header.
   - Call `navigator.storage.persist()`, as `device-key.ts` does.
   - Warm the offline route chunks.
   - Prefetch the allow-listed queries.
   - «تم التفعيل. يمكنك فتح التطبيق دون إنترنت حتى {{until}}.»

**Turning it off** («إيقاف الاستخدام دون اتصال على هذا الهاتف») sends any queued form first, then
calls `DELETE /auth/offline/grants/:id` and wipes. **Changing the method** is turning it off and
on again.

### 3.4 Unlock and lock

**The unlock screen** (`UnlockScreen.tsx`) is rendered by `RequireAuth` for every protected route
while the status is `locked`. It shows no name and no photo: nothing personal is stored in plain
text. It shows:
- «النسخة المحفوظة على هذا الهاتف»;
- the last update and «متاح دون اتصال حتى …»;
- the count of queued forms (from plain metadata);
- one primary action.

What the action is depends on connectivity:
- **Not online.**
  - Fingerprint: [«افتح بالبصمة أو قفل الشاشة»]. It always waits for the tap, because WebKit is
    believed to require a user gesture. The call is `navigator.credentials.get` with:
    - a local challenge;
    - the stored `rpId`;
    - `allowCredentials: [boundCredentialId]`;
    - `userVerification: 'required'`;
    - `prf.eval.first = prfSalt`.

    Then `KEK = HKDF-SHA256(results.first, salt = prfSalt, info = 'ecms-offline-kek-v1')`. The
    KEK unwraps the private key as **non-extractable**, into memory only. The assertion's signature
    is not checked, and the assertion never leaves the phone (ADR-035 §6 as amended, §5).
  - PIN: `PBKDF2-SHA256(PIN, pinSalt, pbkdf2Iterations)` unwraps it. Failures:
    - the 3rd wrong PIN starts a 30-second wait;
    - the 4th warns that the next wrong PIN deletes the copy and its unsent forms;
    - the 5th wipes the copy.
  - Then the clock rules run (§3.9), `me` and `queries` are decrypted and hydrated, and the status
    becomes `offline`.
- **Online** (the session closed for inactivity, or the person reloaded while signed out).
  - [«تابع بالبصمة»] is a real server passkey sign-in, `PasskeySignIn`'s ceremony: a server
    challenge, `allowCredentials` narrowed client-side to the bound credential, and the same
    `prf.eval.first`. `prf` is deleted from `clientExtensionResults` before the POST; the server
    ignores extension results anyway (`webauthn-shared.ts:83-126`). **One touch yields a session
    and the vault key.**
  - [«الدخول بكلمة المرور»] goes to `/login`. A PIN user then types the PIN only if forms are
    waiting.
  - The copy is never opened offline-style while the server is reachable.

**Locking keeps the copy.** The copy locks:
- after the inactivity window last told by the server (`header.idleMinutes`), counted on the same
  activity record as the online guard (`ecms.session.lastActivityAt`, `idleStateAt`,
  `apps/web/src/platform/auth/idle-session.ts:58-73`);
- after 5 minutes hidden;
- on «قفل الآن»;
- at the 72-hour limit or on a suspect clock.

Locking:
- saves an open regularization form as an encrypted draft (`draft:<kind>`), which is never sent
  and which the dialog restores when it reopens;
- drops the private key and calls `queryClient.clear()`;
- broadcasts on `BroadcastChannel('ecms-offline')`, so every tab locks.

While `offline`, `RequireAuth` mounts `OfflineIdleLock` instead of `IdleSessionGuard` and
`PresenceHeartbeat`. **`IdleSessionGuard` is not changed.** Online it signs out as today, never
touches IndexedDB, and `idle-session-wiring.spec.ts` stands. The in-memory key is dropped whenever
the status leaves `signedIn` or `offline`.

### 3.5 Storage and encryption

**One IndexedDB database, `ecms-offline`, schema v1, with two stores.** It is never Cache Storage,
never `localStorage`, and never `ecms-attendance`.

- **`header`**: one row, in plain text, holding no personal data beyond the opaque account id:
  - `v`, `grantId`, `checkSecret`, `userId`, `rpId`, `build` (`VITE_APP_BUILD`);
  - `unlockMethod`, `boundCredentialId?`, `prfSalt?`, `pinSalt?`, `pbkdf2Iterations?`;
  - `wrappedPrivateKey`, `wrapIv`, `publicKeyJwk`;
  - `lastContactServerAt`, `lastContactDeviceAt`, `expiresAt`, `highWaterDeviceAt`, `expired`;
  - `idleMinutes`, `failedPinAttempts`, `pinRetryNotBefore`;
  - `queueSummary` (counts and kinds only);
  - `usage` (unlocks, failed PINs, clock anomalies, first and last unlock on the device clock).
- **`records`**: key → envelope `{ v: 1, epk, iv, ct }`. The keys are:
  - `me` (the MeDto);
  - `queries` (the dehydrated allow-listed state);
  - `queue:<uuid>` (one queued form each);
  - `draft:<kind>` (a form left open at a lock; never sent, deleted when the form is sent or
    dismissed).

**Hybrid encryption, so the online app keeps the copy fresh without asking for an unlock.** Most
online opens resume through the cookie with no ceremony. If writing needed the unlock, the copy
would freeze at enrolment.
- The vault key is an ECDH P-256 pair. Its private half is wrapped (`pkcs8`, AES-GCM-256) under the
  KEK from PRF or the PIN.
- **Writing needs only the public half.** For each write:
  1. generate an ephemeral ECDH pair;
  2. `key = HKDF-SHA256(ECDH(ephemeral, vaultPublic), info = 'ecms-offline-rec-v1|' + recordKey)`;
  3. AES-GCM-256 with a fresh 96-bit IV and AAD `ecms-offline:v1:<grantId>:<recordKey>`.

  The AAD mirrors platform-crypto's mandatory context (`docs/02-architecture/platform-crypto.md:25-42`),
  so a record cannot be moved to another key, grant or account.
- **Reading needs the private half**, held as a non-extractable `CryptoKey` in memory while
  unlocked.
- Everything is WebCrypto, which Node 22 also has. The round-trip specs therefore run in the
  node-only test suite (`apps/web/vitest.config.ts:1-16`).

**Never stored:**
- the access token, or anything else token-like (the refresh cookie is unreadable anyway);
- the PRF output, the PIN, the KEK;
- a server challenge;
- plain text of any server data.

**Eviction.** `persist()` is asked for at enrolment and at each launch; the Security section shows
the result. A copy the phone evicted reads as «لم تعد النسخة المحفوظة موجودة على هذا الهاتف…», and
its queued forms are lost with it (§4).

### 3.6 What the copy holds, and what it never holds

**Allow-list** (`platform/offline/allow-list.ts`). Each entry is an exact key predicate, never a
prefix; the persister checks the signed-in `me`; a spec pins the set.

| # | Query key | Endpoint | Why it is safe |
|---|---|---|---|
| 1 | `me` record (Redux session state, not a query) | `GET /auth/me` | The caller's own account; drives the shell and the offline `<Can>` gates, which are UX only |
| 2 | `['me','applications']` | `GET /platform/me/applications` | Own by construction; without it the Sidebar shows an error (`Sidebar.tsx:902,910`) |
| 3 | `['hr','employees','me','summary']` | `GET /hr/employees/me/summary` | Deliberately narrow: no national ID, contact or salary (`employee.controller.ts:291-303`) |
| 4 | `['hr','attendanceEmployeePeriod','list',{from,to,me:1}]` and `['hr','attendanceEmployeeSummary','list',{from,to,me:1}]` | `/hr/attendance/days/me/period`, `/days/me/summary` | Only the `me: 1` variants (the HR variants share the prefix and must never match), only the current and previous Cairo month (`attendance-queries.ts:198,219`) |
| 5 | `['hr','attendanceMyRegularizations','list',{page:1,pageSize:25}]` | `/hr/attendance/regularizations/me` | The controller drops every employee filter (`regularization.controller.ts:50-58`) |
| 6 | `['hr','leave','balances',<employeeId>,'current']` when `employeeId === me.employeeId`, and `['hr','leaveTypes','list',{}]` | `/hr/employees/:id/leave-balances`, `/hr/leave-types` | Own balances; the types are a catalog needed to label them (`leave-queries.ts:22,64`) |

**Persisting** (`persist.ts`) uses TanStack's own `dehydrate`/`hydrate` from
`@tanstack/react-query` 5.101.2. There is one `QueryClient` and no new dependency (ADR-013).
- **Writing.** On a `queryCache` success for an allow-listed key, wait 2 s, then
  `dehydrate(queryClient, { shouldDehydrateQuery: (q) => isAllowed(q.queryKey, me) && q.state.status === 'success' })`
  and write the `queries` record. `me` is written at every bootstrap and sign-in.
- **Reading.** Hydration happens only after unlock, and only when `header.build` matches the
  running build. Offline the running build is the cached shell of the last online load, which
  wrote the copy.

**Keeping it fresh.** After each online bootstrap with a copy, and at most every 15 minutes while
online and visible, `prefetch.ts` prefetches every allow-listed query. That includes both months
via `periodRange('thisMonth')` and `periodRange('lastMonth')` (`components/period.ts:70-80`), so the
copy holds pages the person did not open that day. `thisMonth` ends **today**, so its key changes
daily. Offline, My Attendance therefore offers only the periods present in the cache, under their
cached keys.

**Offline routes:** `/`, `/attendance`, `/attendance/me`, `/leave`, `/employees/me`. Every other
route renders `OfflineRouteBlocked` («هذه الصفحة تحتاج إلى اتصال بالإنترنت»), never a spinner or a
reload. What each page shows offline:
- `/employees/me` shows the summary card and «بقية الملف تحتاج إلى اتصال».
- `/leave` shows the balances. Its request list is not cached, because that list is scoped by
  `leave.view` and a manager's holds other people (`leave-request.controller.ts:60-68`). The
  request button is disabled with the reason.
- The home page shows the punch card's offline notice (§3.10).

**Never in the copy**, each excluded by the allow-list spec:
- the full profile `GET /hr/employees/me`: masked national ID, addresses, religion, and salary for
  `employee.viewCompensation` holders (`employee.mapper.ts:55-90`);
- payslips, loans and adjustments (money, §8 Q3);
- medical data, performance reviews, the ID card, sealed values, and every `gcTime: 0` query
  (ADR-034);
- notifications: approver notices name other employees (`leave-request.service.ts:741-751`);
- the My Leave request list;
- account security;
- the phone check-in status;
- the photo (initials offline in v1; the server sends it `no-store` so a replaced photo never
  outlives the change);
- the IT car list (§8 Q4);
- every screen that is not self-service.

**Chunks** (`warm-chunks.ts`) are warmed after enrolment and after each online bootstrap that runs
a new build, once `navigator.serviceWorker.controller` is set:
- it calls the offline routes' lazy loaders, which `App.tsx` exports;
- it fetches the document's own script and `modulepreload` URLs.

The existing `cacheFirstAsset` keeps them. **sw.js is not changed.**

**Size.** Under 0.5 MB.

### 3.7 The send queue (the outbox)

It is named the **send queue** in code and «بانتظار الإرسال» on screen, because "outbox" already
means ADR-008's server-side event tier (`docs/03-decisions/ADR-008-event-bus.md:17`).

**The rule for a kind** (ADR-043). A kind may join the queue only when all five hold:
1. the subject is the caller's own and they file it themselves;
2. it involves no money and no approval or decision;
3. it means something without an immediate server answer;
4. the server is idempotent on a client-generated id with a unique index, and answers a repeat
   with the existing record before any rule;
5. the server stamps its own time.

**v1: one kind, `attendanceRegularization`.** It has no date window, balance or freeze check at
create (`regularization.service.ts:75-118`). It is the manager- and HR-approved substitute for a
missed check-in, never an offline check-in.
- **Leave is not queued.** The seeded 3-day notice and backdating rules sit exactly inside a 72-hour
  delay, and soft rules block self-service (L8). The form needs the eligibility preflight. A resend
  reads as an overlap 422.
- The IT vehicle check is §8 Q4.

**An item** is a `queue:<id>` record, encrypted like every record:
- `id` is a UUID v4 and **is** the `clientRequestId`;
- `kind`, `userId`;
- `createdAtDevice`, a claim shown only to the person;
- `body`, already parsed by the contract schema;
- `state`, `attempts`, `lastError {code, message}`.

Adding an item needs only the public key. The plain text of items added in this page session stays
in memory, so they can be sent without an unlock.

**Filling one.** `RegularizationDialog.tsx` keeps one form.
- It generates the `clientRequestId` when it opens, online too. The id is kept across network
  retries and replaced after an edit or a definitive 4xx, the IT precedent
  (`apps/web/src/modules/it/lib/vehicle-check-form.ts:228`).
- When not online, it queues the form and confirms «حُفظ الطلب على هذا الهاتف، وسيُرسل تلقائيًا
  عند عودة الاتصال. لم يصل إلى مديرك بعد.»
- It warns, without blocking, when the cached list already holds a pending request for that day.
- Queued items appear in My Attendance's regularization table as their own rows, never as «قُدّم».

**Sending** (`send-queue/runner.ts`):
- **Where.** Only from an open page with a live session: `signedIn`, after a renewal or a sign-in,
  with `me.id === header.userId`. The run holds `navigator.locks.request('ecms-send-queue')`.
- **Never from the worker.** The service worker never sends: it has no token (ADR-006) and never
  touches `/api/`. There is no Background Sync, which iOS does not ship and which could not
  authenticate anyway.
- **Triggers:**
  - a reconnect that succeeded;
  - a sign-in;
  - `visibilitychange` to visible;
  - while items wait and the page is visible: 30 s, 2 min, then 5 min.
- **Order:** FIFO, one item at a time.

| Answer | State | Shown |
|---|---|---|
| 201, or 200 for a repeat of the same id | removed; the attendance queries are invalidated | «تم إرسال الطلبات المنتظرة ({{count}}).» |
| 400 / 404 / 409 / 422 | `refused`, never retried by itself | «لم يقبله النظام: {{message}}», with «تعديل وإعادة الإرسال» (a new id) and «حذف» |
| 403 | `refused` | «لم تعد تملك صلاحية تقديم هذا الطلب.» |
| 401 | kept; handed to the reconnect flow | «بانتظار تأكيد الدخول» |
| network, 5xx, 408, 429 | kept; backs off with the same id | «بانتظار الإرسال» |

After a reload the queue is encrypted. With a live session and items waiting, the banner reads
«لديك طلبات لم تُرسل ({{count}}). افتح القفل لإرسالها.» One touch or the PIN starts the send.

### 3.8 Reconnect, revocation and wipe

**Connectivity** (`connectivity.ts`) is a pure state machine with three states: `online`,
`unreachable`, `offline`.
- **Inputs:**
  - the window's `online` and `offline` events;
  - request outcomes (a `TypeError`, or a gateway's HTML page read as a `SyntaxError`);
  - `GET /health/live`, which sw.js never intercepts (`apps/api/src/app.ts:200-206`), probed every
    30 s while not online and on `visibilitychange`.
- **It drives** TanStack's `onlineManager.setEventListener`, so queries pause on the hydrated data
  instead of failing. That also covers a page opened already offline, which receives no `offline`
  event.
- **It replaces toasts.** The query cache's error toast is skipped while not online; one banner
  says it instead (`OfflineBanner`, in `AppShell.tsx` and `PhoneShell.tsx`).
- **No reload offline.** `stale-build` does not reload while not online; it shows «هذه الصفحة غير
  محفوظة على هذا الهاتف».

**Refresh is serialized across tabs.** `refreshOnce` runs inside
`navigator.locks.request('ecms-auth-refresh')`. The cookie jar is shared, so a waiting tab sends
the cookie already rotated and gets its own token: no parallel rotations, so no reuse revocation.
This lands in OM-1 for every user.

**The sequence.** It runs once across tabs, under `navigator.locks.request('ecms-offline-reconnect')`,
with the outcome broadcast. It runs at every app open with a copy or a pending sign-out, on
returning to `online`, and on a successful sign-in.

0. **A pending sign-out goes first.** `localStorage['ecms.signOutPending'] = {grantId, checkSecret}`
   is written by an offline sign-out; it holds nothing personal.
   - Send `POST /auth/offline/check { grantId, checkSecret, wiped: true }`.
   - Refresh without presence. If renewed, `POST /auth/logout`, which revokes the session and
     clears the cookie.
   - Clear the marker.

   The next person on a shared phone is therefore never resumed into the previous session.
1. **Refresh.**
   - `renewed`: `GET /auth/me`, then `POST /auth/offline/grants/:id/renew`, then go to 3. A
     `me.id` other than `header.userId` is an account switch (below), never a resume.
   - `unavailable`: stay `locked` or `offline`.
   - `signedOut` (any code): go to 2. **No wipe is ever decided from a refresh code** (§2, «Why a
     session ended»).
2. **The grant check** is `POST /auth/offline/check { grantId, checkSecret, usage }`. It is
   anonymous, needs no session, and runs before any unlock is offered online. A thief who brings
   the phone online therefore triggers the wipe first.
   - `wipe`: go to 4.
   - `keep`: `expired` and `permissionsChanged` are applied at once (the reads are deleted, the
     wraps and the queue kept; §3.9). Then the status becomes or stays `locked` (or `offline`
     with a bottom sheet, when the reads are still there). The sheet says
     «عاد الاتصال. أكّد دخولك لإرسال ما ملأته وتحديث بياناتك.» with [تابع بالبصمة]
     [الدخول بكلمة المرور] [لاحقًا]. «لاحقًا» keeps reading offline, and queued items show
     «بانتظار تأكيد الدخول».
3. **Status known** (from renew, or from check followed by a sign-in), acted on in this order:
   1. `wipe`: go to 4.
   2. `expired`: the reads were already deleted on the phone (§3.9); clear `header.expired` and
      rebuild them from fresh `/auth/me` and the prefetch.
   3. `permissionsChanged`: send the queue (the server re-authorizes each item,
      `rbac.middleware.ts:25`), then delete `me` and `queries`, then rebuild them from fresh
      `/auth/me` and the prefetch.
   4. Otherwise: status `signedIn`, `onlineManager` online, realtime keys marked stale (ADR-029),
      send the queue, prefetch.
4. **Wipe.**
   - If this page holds a live session **and** the vault key, send the queue first. Only a
     non-security reason can find both, because every security close also revokes the sessions.
   - Then show the reason screen with the count and kinds of discarded forms, never their content.
   - Then call `wipeDeviceCopy(reason)` and go to `/login?reason=closed`.

**The server's answer** (`offline-grant.service.ts` `status(grant, user)`, shared by check and
renew):

| Condition | Answer | Reason |
|---|---|---|
| Grant unknown, purged, or secret wrong | `wipe` | `unknown` (same shape; not an oracle) |
| Grant revoked | `wipe` | the stored reason, below |
| Account not active (computed live) | `wipe`, and the grant is revoked | `accountNotActive` |
| `auth.offline.enabled` off | `wipe`, and the grant is revoked | `offlineDisabled` |
| Server now > `expiresAt` | `keep`, `expired: true` | — |
| User's `permissionVersion` ≠ the grant's | `keep`, `permissionsChanged: true` | — |
| Otherwise | `keep` | — |

The check **never** moves `lastContactAt` or `expiresAt`: only an authenticated renew does, so
bringing a phone online without signing in extends nothing.

**What revokes a grant, and with which reason.** Each revocation is audited.

| Trigger | Where | Reason |
|---|---|---|
| Sign-out on this phone (`logout`) | `revokeSession` hook, for the grant linked to the session | `signedOut` |
| The person revokes the phone, from its grant or its session | `DELETE /auth/offline/grants/:id`, which also revokes the linked live session; `DELETE /auth/sessions/:id` | `userRevoked` |
| Password changed on another device | `changePassword`: every grant except the one linked to `ctx.sessionId` (`auth.service.ts:959-981`) | `passwordChanged` |
| Stolen-cookie signal (`refresh-reuse`) | `revokeSession` hook | `refreshReuse` |
| Suspend, archive, exit, delete (`UserStatusChanged`, `UserDeleted`, `auth.service.ts:1126-1157`); refresh finding the account inactive | `revokeAllSessionsForUser` hook, `UserDeleted` handler, `revokeSession` hook | `accountNotActive` |
| Admin password reset, TOTP reset, TOTP required, force logout (`user.controller.ts:95-147`) | `revokeAllSessionsForUser` hook — every grant of the user, including those whose session already closed | `adminRevoked` |
| The bound passkey removed: by the person, or by ADR-035 §8's bulk removals | `passkeyStore` removal hook | `passkeyRemoved` |
| A newer grant on the same phone (`replacesGrantId`), or a fourth active grant | `issue` | `replaced` |
| The phone reports its own wipe | `check { wiped: true }` | `wipedOnDevice` |
| Inactivity (`idle-timeout`) | **nothing** | — |

**Wipe** (`wipe.ts`, `wipeDeviceCopy(reason)`):
- `indexedDB.deleteDatabase('ecms-offline')`. If the delete is blocked, broadcast `wipe` so the
  other tabs close their connections, then retry.
- Drop the in-memory key and call `queryClient.clear()`.
- Remove the `localStorage` keys that name the account: `ecms.nav.recent.<userId>`,
  `ecms.passkeyOffer.<userId>`, `ecms.offlineOffer.<userId>`, and `ecms.session.lastActivityAt`.
- **Never** touch `ecms-attendance`, the service-worker caches, `ecms.theme` or `ecms.locale`.
  Active-branch and filter memories hold no personal data and stay.

It is called from:
- the Topbar sign-out (online after `logoutRequest`; offline with the marker of step 0, behind
  «لا يوجد اتصال. سيُحذف كل ما على هذا الهاتف الآن، ومعه الطلبات غير المرسلة ({{count}})…»);
- a `wipe` answer;
- the PIN limit;
- turning offline use off;
- an account switch.

It is **not** called from `IdleSessionGuard` or `onAuthLost`: `onAuthLost` keeps clearing memory
and, with a copy, starts the sequence.

**One copy per phone.** When `LoginPage.finish` (`LoginPage.tsx:51-58`) finds
`me.id !== header.userId`, it warns before dispatching `signedIn`: «على هذا الهاتف نسخة محفوظة
لحساب آخر، وفيها طلبات لم تُرسل ({{count}}). الدخول بحساب آخر يحذفها.»
- Cancel logs out the new session.
- Confirm sends `check { wiped: true }`, then wipes.

A different account never inherits the copy, the queue or the grant.

**A lost phone.**
- The employee: the Security section lists «الهواتف التي تحمل نسخة محفوظة» with label, enabled at,
  last contact and «متاح حتى», each with «إلغاء النسخة على هذا الهاتف». The session list alone is
  not enough: a phone whose session closed for inactivity has dropped out of it
  (`auth.service.ts:306-325`).
- An administrator: force-logout (`user.manageSessions`) revokes every grant.
- Revocation reaches the phone at its next contact. A thief who keeps it offline keeps what the
  unlock factor opens until the 72-hour limit (§4).

### 3.9 The 72-hour cap and the phone's clock

**The anchor.** Each authenticated renew sets `expiresAt = server now + 72 h`. Each answer (renew
or check) gives `serverTime`, stored as `lastContactServerAt` with the phone's `Date.now()` as
`lastContactDeviceAt`.

**On the phone** (`clock.ts`, pure, tested by table):
- `effectiveServerNow = lastContactServerAt + (Date.now() − lastContactDeviceAt)`.
- **Expired** when `effectiveServerNow ≥ expiresAt`.
- **Clock suspect** when `Date.now() < highWaterDeviceAt − 5 min` or
  `Date.now() < lastContactDeviceAt − 5 min`. Offline unlock is then refused with «ساعة الهاتف غير
  مضبوطة. اتصل بالإنترنت للمتابعة.» Nothing is deleted, because the person may be innocent. The
  anomaly is counted for the usage report. `idle-session.ts:58-73` is the precedent for refusing a
  clock that jumped.
- `highWaterDeviceAt` is the largest device time seen. It is updated at each unlock, every 60 s
  while unlocked, on lock and on `visibilitychange`.
- The rules are checked at boot, at unlock, every 60 s while unlocked, and on `visibilitychange`.

**Announced.**
- Always: «متاح دون اتصال حتى {{until}}» on the unlock screen and the banner.
- In the last 24 hours: amber, «ينتهي الاستخدام دون اتصال {{until}}. اتصل بالإنترنت قبل ذلك ليتجدد
  تلقائيًا.»
- In the last 6 hours: red, with the count of waiting forms.

**At expiry:**
- lock;
- delete `me` and `queries`;
- set `header.expired`;
- **keep the key wraps and the queue**, so the same person's forms still go after their next
  online sign-in;
- show «انتهت مدة الاستخدام دون اتصال (72 ساعة). اتصل بالإنترنت وسجّل الدخول للمتابعة. ما ملأته
  محفوظ وسيُرسل بعد الدخول.»

Offline unlock is refused from then on. If the phone opens more than 7 days after `expiresAt`, the
whole copy is wiped. The server purges a grant 30 days after its expiry or revocation.

**What cannot be prevented offline.** A clock set **slow before** the phone went offline, and never
moved back, stretches the window undetected. This is the same reason the check-in stays online.
The damage is bounded:
- the copy is small and holds only the person's own data;
- every open needs the person's unlock factor;
- the server enforces its own clock at the next contact;
- the usage report (unlocks, failed PINs, clock anomalies, first and last unlock) arrives with the
  next check or renew as **unverified device claims** (ADR-012 extension). A `SECURITY` log line is raised
  when it reports a clock anomaly, three or more failed PINs, or unlocks claimed after `expiresAt`.

### 3.10 Never offline

| Action | How it is kept online |
|---|---|
| The phone check-in | It needs a server challenge bound to the session and purpose, the WebAuthn assertion and the device signature (`mobile-punch.service.ts:633-693`). It never goes through the queue: a spec forbids `apps/web/src/modules/hr/attendance/mobile/**` from importing `platform/offline/send-queue`. Offline, `apps/web/src/modules/hr/attendance/mobile/components/MobilePunchCard.tsx` shows «تسجيل الحضور يحتاج إلى اتصال بالإنترنت، لأن وقت التسجيل يؤخذ من الخادم.» and «إذا فاتك التسجيل، يمكنك تقديم طلب تصحيح.», which opens the queueable regularization. |
| Approvals and decisions; anything with money (loans, adjustments, payroll, fuel and Fleet money, purchase requests, gold); the captain's stops; the security routes; leave requests; IT tickets; cancellations | `defaultOptions.mutations.networkMode = 'always'` in `apps/web/src/shared/lib/query-client.ts`: offline they fail at once with «هذا الإجراء يحتاج إلى اتصال بالإنترنت.» and are never replayed. The kind registry is closed: `send-queue/kinds.spec.ts` pins it to `['attendanceRegularization']` and rejects any kind matching `/loan|payroll|adjust|approv|decid|punch|leave|purchase|fuel|vault|shipment/`, in the style of `ess-grants.spec.ts`. |
| Anything that needs an immediate server answer | Same two controls. |

### 3.11 Server changes

**New collection `offline_grants`** (`apps/api/src/platform/auth/offline-grant.model.ts`), named
like `sessions` and `passkey_credentials`.

| Field | Meaning |
|---|---|
| `userId`, `employeeId` | Owner |
| `sessionId` | The session that last issued or renewed it; a revocation of that session reaches it |
| `deviceLabel`, `userAgent`, `ip` | At issue, for the Security list |
| `checkSecretHash` | SHA-256 of the 32-byte secret, compared with `timingSafeEqual` |
| `unlockMethod` (`passkey` \| `pin`), `boundCredentialId` | The passkey whose removal revokes the grant |
| `permissionVersion` | `user.security.permissionVersion` at the last renew |
| `createdAt`, `lastContactAt`, `expiresAt` | `expiresAt = lastContactAt + OFFLINE_MAX_HOURS` |
| `revokedAt`, `revokedReason`, `revokedBy` | A reason that outlives the session row |
| `purgeAt` | TTL: `expiresAt` + 30 days, or `revokedAt` + 30 days |

Indexes:
- `{ userId: 1, revokedAt: 1 }`;
- `{ sessionId: 1 }`;
- `{ boundCredentialId: 1 }`, partial on strings;
- TTL `{ purgeAt: 1 }`.

**Routes**, added to `auth.routes.ts` under `/api/v1/auth`:

| Method | Path | Auth | Does |
|---|---|---|---|
| `POST` | `/offline/grants` | session | Issue. Refused unless eligible (§3.2). A `passkey` method needs `boundCredentialId` among the caller's passkeys. `replacesGrantId` (own) is revoked; beyond three active grants the oldest is `replaced`. Returns `checkSecret` once. |
| `POST` | `/offline/grants/:id/renew` | session, own grant | Body `{ usage? }`, audited as claims. `status()` first. On `keep`: `lastContactAt = now`, `expiresAt = now + 72 h`, `permissionVersion = current`, `sessionId = ctx.sessionId`. A revoked grant is never revived. |
| `GET` | `/offline/grants` | session | Own active grants, with `current` marking the caller's session's grant |
| `DELETE` | `/offline/grants/:id` | session, own grant | Revoke (`userRevoked`) and revoke its linked live session |
| `POST` | `/offline/check` | public, secret-bearing | `status()`, `wiped`, `usage`. Moves nothing. |

**Rate limits:**
- issue: 10 per user per 5 minutes;
- renew: 20 per user per 5 minutes;
- check: 30 per grant per 5 minutes, under the per-IP ceiling of the public auth routes.

**Hooks:**
- `auth.service.ts` `revokeSession` (273-287): for any reason but `idle-timeout`, revoke the grant
  linked to that session.
- `revokeAllSessionsForUser` (289-305): revoke every grant of the user, so admin and status paths
  are covered even for a phone whose session already closed.
- `changePassword` (959-981): revoke every grant except the current session's.
- The `UserDeleted` handler revokes every grant.
- `passkeyStore` removal: revoke the grants bound to the removed credential(s).
- `passkey.service.ts` registration options gain `extensions: { prf: {} }`. Verification still reads
  no extension results (`webauthn-shared.ts:83-126`). Sign-in options are unchanged.
- `buildMe` (`auth.service.ts:1063-1093`) fills `offlineEnabled`.

**Regularization idempotency:**
- `regularization.model.ts`: `clientRequestId: string | null` and a partial unique index
  `ux_clientRequestId` on `{ clientRequestId: 1 }` where it is a string (existing rows have none).
  The index is added by `attendance.migration.ts`.
- `regularization.service.ts` `create`: a given `clientRequestId` is looked up **first**, before the
  pending-day guard.
  - The same filer gets 200 with the existing request, whatever was decided since.
  - Anyone else gets 409 `ATTENDANCE_REGULARIZATION_REQUEST_REUSED`.
  - An E11000 on that index resolves to the existing request.

  This is `vehicle-check.service.ts:115-124`'s pattern. Without an id, today's behaviour is
  unchanged.

**Not changed:**
- refresh and the inactivity rule (ADR-039);
- the token model (ADR-006);
- the sign-in passkey ceremony;
- the punch endpoints;
- every approval and money route;
- sw.js and its no-cache serving (`apps/api/src/app-static-cache.spec.ts:34-40`);
- the socket.

### 3.12 Contracts

| File | Change |
|---|---|
| `packages/contracts/src/platform/auth-offline.ts` (new, exported from the index) | `OFFLINE_MAX_HOURS = 72`. `OFFLINE_WIPE_REASONS` = `signedOut · userRevoked · passwordChanged · refreshReuse · accountNotActive · adminRevoked · passkeyRemoved · offlineDisabled · replaced · wipedOnDevice · unknown`. `IssueOfflineGrantSchema` `{ deviceLabel (1–80), unlockMethod, boundCredentialId?, replacesGrantId? }`, refined so `passkey` ⇒ `boundCredentialId`. `IssuedOfflineGrantDto` `{ grantId, checkSecret, serverTime, expiresAt }`. `OfflineUsageSchema` `{ unlocks, failedPins, clockAnomalies (ints 0–10000), firstUnlockAt?, lastUnlockAt? }`. `OfflineCheckSchema` `{ grantId, checkSecret, wiped?: true, usage? }`. `OfflineRenewSchema` `{ usage? }`. `OfflineGrantStatusDto` `{ action: 'keep'\|'wipe', reason, serverTime, expiresAt, expired, permissionsChanged }`, answered by both check and renew. `OfflineGrantDto` `{ id, deviceLabel, unlockMethod, createdAt, lastContactAt, expiresAt, current }`. All `.strict()`. |
| `packages/contracts/src/platform/auth.ts` | `MeDto.offlineEnabled: boolean`; `PasskeyCreationOptionsDto.extensions?: { prf: Record<string, never> }` |
| `packages/contracts/src/platform/settings.ts` | `SettingKeys.OfflineEnabled = 'auth.offline.enabled'` |
| `packages/contracts/src/errors/index.ts` | `AUTH_OFFLINE_DISABLED` (403), `AUTH_OFFLINE_NOT_ELIGIBLE` (403), `AUTH_OFFLINE_CREDENTIAL_UNKNOWN` (422), `ATTENDANCE_REGULARIZATION_REQUEST_REUSED` (409) |
| `packages/contracts/src/modules/hr-attendance.ts` | `CreateAttendanceRegularizationSchema` gains `clientRequestId: z.string().uuid().optional()` |

The API serves the SPA from the same deploy (`apps/api/src/app.ts:279-302`), so no old client ever
sends `clientRequestId` to a server that `.strict()` would make refuse it.

### 3.13 Permissions, settings, audit

- **Permissions.** No new key.
  - The grant routes are identity-owned, like notifications: `authenticate`, and the grant must
    belong to `ctx.userId`.
  - The check is public and secret-bearing.
  - Administrators act through the existing force-logout under `user.manageSessions`.
  - ESS gains nothing, so `ess-grants.spec.ts` is unchanged.
  - No page or nav row is added: the new UI sits on the welcome and Security pages, so the
    page-registry and nav counts do not move.
- **Setting.** `auth.offline.enabled`: boolean, default `true`, organization scope. It is declared
  in `apps/api/src/platform/auth/auth.settings.ts` beside `auth.passkeys.enabled`, so it shows
  under «الدخول وكلمات المرور».
  - Off: issue is refused, `offlineEnabled` is false, and every grant answers `wipe` at its next
    contact. A phone still holding a live session and the key sends its queue first.
  - **The passkey switch (ADR-036) does not govern the local unlock**, which is not a sign-in. With
    passkeys off, [تابع بالبصمة] is refused by the server and the password is offered.
- **Audit** (`docs/06-security/security-architecture.md` §5):
  - `offlineGrantIssued`;
  - `offlineGrantRevoked` (reason, actor);
  - `offlineCopyWiped`;
  - `offlineUseReported`: the device's times are stored as claims, and the server's receipt time is
    authoritative.

  Renewals are not audited; `lastContactAt` on the row is their record.

### 3.14 Strings

Keys go under `platform.offline.*` in `apps/web/src/platform/localization/i18n.ts`, in both
locales. The Arabic is formal and passes `scripts/check-formal-arabic.mjs`. Counts are written as
«(…{{count}})» so no plural agreement is needed.

| Key | ar | en |
|---|---|---|
| `offer.title` | استخدم التطبيق دون إنترنت | Use the app without internet |
| `offer.body` | يمكنك فتح التطبيق على هذا الهاتف ورؤية آخر بياناتك المحفوظة عند انقطاع الإنترنت، لمدة تصل إلى 72 ساعة من آخر اتصال. تسجيل الحضور والموافقات وكل ما يتعلق بالمال يحتاج دائمًا إلى اتصال. | Open the app on this phone and see your last saved data when the internet is down, for up to 72 hours after your last connection. Check-in, approvals and anything involving money always need a connection. |
| `offer.installFirst` | ثبّت التطبيق على الشاشة الرئيسية أولًا لاستخدامه دون إنترنت. | Add the app to your Home Screen first to use it without internet. |
| `method.passkey` / `method.pin` | البصمة أو قفل الشاشة / رمز من 6 أرقام | Fingerprint or screen lock / A 6-digit code |
| `method.noPrf` | لا يدعم هذا الهاتف الفتح بالبصمة دون اتصال. يمكنك استخدام رمز من 6 أرقام. | This phone cannot unlock offline with a fingerprint. You can use a 6-digit code. |
| `pin.weak` | هذا الرمز سهل التخمين. اختر رمزًا آخر. | This code is easy to guess. Choose another. |
| `enabled` | تم التفعيل. يمكنك فتح التطبيق دون إنترنت حتى {{until}}. | Done. You can open the app without internet until {{until}}. |
| `unlock.title` | النسخة المحفوظة على هذا الهاتف | The copy saved on this phone |
| `unlock.passkey` | افتح بالبصمة أو قفل الشاشة | Unlock with fingerprint or screen lock |
| `unlock.iosHint` | سيعرض الهاتف طلب "تسجيل الدخول"؛ وهذا يفتح النسخة المحفوظة على هذا الهاتف فقط. | The phone will show a "Sign in" prompt; it only opens the copy saved on this phone. |
| `unlock.wrongPin` | الرمز غير صحيح. المحاولات المتبقية: {{left}}. | Wrong code. Tries left: {{left}}. |
| `unlock.lastTry` | محاولة أخيرة: الرمز الخاطئ الآن يحذف النسخة المحفوظة والطلبات غير المرسلة ({{count}}). | Last try: a wrong code now deletes the saved copy and the unsent requests ({{count}}). |
| `banner` | أنت تعمل دون اتصال · آخر تحديث {{at}} | You are offline · last updated {{at}} |
| `lastUpdated` | آخر تحديث الساعة {{time}} | Last updated at {{time}} |
| `stale` | قد لا تكون هذه البيانات حديثة. | This data may not be current. |
| `attendanceNote` | قد لا تظهر بصمات أجهزة الحضور المسجلة بعد هذا الوقت قبل عودة الاتصال. | Reader scans after this time may not show until the connection returns. |
| `pageNeedsConnection` | هذه الصفحة تحتاج إلى اتصال بالإنترنت. | This page needs an internet connection. |
| `actionNeedsConnection` | هذا الإجراء يحتاج إلى اتصال بالإنترنت. | This action needs an internet connection. |
| `punch` | تسجيل الحضور يحتاج إلى اتصال بالإنترنت، لأن وقت التسجيل يؤخذ من الخادم. | Checking in needs an internet connection, because the time is taken from the server. |
| `punchRegularize` | إذا فاتك التسجيل، يمكنك تقديم طلب تصحيح. | If you missed it, you can file a correction request. |
| `queue.saved` | حُفظ الطلب على هذا الهاتف، وسيُرسل تلقائيًا عند عودة الاتصال. لم يصل إلى مديرك بعد. | Saved on this phone; it will be sent automatically when the connection returns. Your manager has not received it yet. |
| `queue.chip` | بانتظار الإرسال ({{count}}) | Waiting to send ({{count}}) |
| `queue.refused` / `queue.forbidden` | لم يقبله النظام: {{message}} / لم تعد تملك صلاحية تقديم هذا الطلب. | Not accepted: {{message}} / You no longer have permission to file this request. |
| `queue.unlockToSend` | لديك طلبات لم تُرسل ({{count}}). افتح القفل لإرسالها. | You have unsent requests ({{count}}). Unlock to send them. |
| `reconnect.signIn` | عاد الاتصال. أكّد دخولك لإرسال ما ملأته وتحديث بياناتك. | You are back online. Confirm it is you to send what you filled in and refresh your data. |
| `reconnect.passkey` / `reconnect.password` / `reconnect.later` | تابع بالبصمة / الدخول بكلمة المرور / لاحقًا | Continue with fingerprint / Sign in with password / Later |
| `expiry.soon` | ينتهي الاستخدام دون اتصال {{until}}. اتصل بالإنترنت قبل ذلك ليتجدد تلقائيًا. | Offline use ends {{until}}. Connect before then to renew it automatically. |
| `expiry.ended` | انتهت مدة الاستخدام دون اتصال (72 ساعة). اتصل بالإنترنت وسجّل الدخول للمتابعة. ما ملأته محفوظ وسيُرسل بعد الدخول. | Offline use has ended (72 hours). Connect and sign in to continue. What you filled in is kept and will be sent after you sign in. |
| `clock` | ساعة الهاتف غير مضبوطة. اتصل بالإنترنت للمتابعة. | The phone's clock is wrong. Connect to the internet to continue. |
| `wipe.closed` / `wipe.accountStopped` | أُغلق الدخول على هذا الهاتف، فحُذفت البيانات المحفوظة عليه. / حسابك موقوف حاليًا، لذلك حُذفت البيانات المحفوظة على هذا الهاتف. | Access on this phone was closed, so its saved data was deleted. / Your account is suspended, so the data saved on this phone was deleted. |
| `wipe.discarded` | حُذفت معها طلبات لم تُرسل ({{count}}). | Unsent requests were deleted with it ({{count}}). |
| `switchAccount` | على هذا الهاتف نسخة محفوظة لحساب آخر، وفيها طلبات لم تُرسل ({{count}}). الدخول بحساب آخر يحذفها. | This phone holds a saved copy for another account, with unsent requests ({{count}}). Signing in with another account deletes it. |
| `signOutOffline` | لا يوجد اتصال. سيُحذف كل ما على هذا الهاتف الآن، ومعه الطلبات غير المرسلة ({{count}}). يُغلق الدخول على الخادم عند أول اتصال. | No connection. Everything on this phone is deleted now, with the unsent requests ({{count}}). The server session is closed at the next connection. |
| `lockNow` | قفل الآن | Lock now |
| `security.title` / `security.devices` / `security.revoke` | الاستخدام دون اتصال / الهواتف التي تحمل نسخة محفوظة / إلغاء النسخة على هذا الهاتف | Offline use / Phones holding a saved copy / Remove the copy on this phone |
| `evicted` | لم تعد النسخة المحفوظة موجودة على هذا الهاتف، وربما حذفها الهاتف لتوفير المساحة. | The saved copy is no longer on this phone; the phone may have removed it to free space. |

---

## 4. Threat model (security-architecture §6)

| Threat | Control | What remains |
|---|---|---|
| Lost or stolen phone kept offline | Own, minimal data; the unlock factor for every open; the idle and hidden lock; no token on the phone; the grant revocable by the person or an administrator; at first contact the anonymous check wipes before any unlock is offered | Up to 72 hours of reading the person's own copy by someone who has their fingerprint or phone screen lock (PRF) or the app PIN |
| Shared phone | One copy per phone; an account switch wipes it after a warning; the user-handle check binds the passkey to the account | Anyone who knows the phone's screen lock passes PRF user verification, as ADR-035 already accepts for passkeys |
| Fired or suspended employee offline | The server revokes sessions and grants at once; the copy is own-data only | Read access to their own copy until contact or 72 hours; their queued forms are discarded |
| Clock moved back, or kept slow | The high-water mark and the suspect rule; the server's clock at every contact; device claims and an alert | A clock set slow in advance cannot be caught offline |
| PIN guessed from copied files (rooted phone) | PRF preferred; trivial PINs refused; PBKDF2 tuned in OM-0 | 10^6 PINs fall to offline guessing whatever the cost. The PIN deters casual use; it does not protect against forensics. Argon2id (CSP already allows `'wasm-unsafe-eval'`, `app.ts:166-178`) is a later upgrade. |
| XSS while unlocked | CSP `script-src 'self'` and the raw-HTML ban stay the control; keys are non-extractable; lock on idle and when hidden; nothing token-like stored | Script in the page reads what is decrypted, and can add queue items with the public key — no more than it can already POST with the in-memory token |
| Someone who can write the origin's storage | Out of model: they could rewrite the cached app code too | — |
| Stale RBAC on the phone | Own data only; a fixed list of offline routes; every queued item re-authorized at send; `permissionsChanged` deletes the reads | Offline `<Can>` gates may show a button the server will refuse (a 403 shown to the person) |
| Duplicate submission on replay | `clientRequestId` with a unique index, the repeat answered first | — |
| Reconnect storm revoking sessions | Cross-tab Web Lock on every refresh; the mode requires Web Locks; no wipe decided from a refresh code | — |
| Offline sign-out leaving a live cookie | The pending marker; at the next online open: check `wiped`, then refresh and logout, before bootstrap | — |
| Approvals or money replayed later | `networkMode: 'always'`; the closed registry; the punch isolation spec | — |
| The check endpoint as an oracle | Secret-bearing, hashed, constant-time; an unknown grant and a wrong secret answer the same `wipe`; rate-limited | — |
| Storage evicted, app uninstalled | `persist()`; the waiting count is always shown; every entry point is guarded; the copy is wiped 7 days after expiry; a wipe never relies on uninstall | Queued forms are lost with an evicted copy |

---

## 5. ADRs

The index ends at ADR-041 (`docs/03-decisions/README.md`); confirm the numbers at PR time. ADRs are
immutable (`docs/README.md:40`), so what this mode changes is superseded in part, never edited.

**ADR-042 — Offline use on an enrolled phone: a locked, encrypted copy of one's own data for 72
hours from the last server contact.**

It decides:
- eligibility (§3.2);
- the allow-listed, read-only copy (§3.6), held in IndexedDB `ecms-offline` under the ECDH/HKDF/AES-GCM
  scheme (§3.5);
- unlock by PRF on the sign-in passkey or by a six-digit PBKDF2 PIN;
- lock is not wipe;
- the per-phone offline grant, which is a record and never a credential, and the anonymous check;
- the reason table (§3.8);
- 72 hours by the server's clock, with the device clock rules;
- one copy per phone, and one wipe function that spares `ecms-attendance`;
- deferred, device-reported usage;
- the switch `auth.offline.enabled`.

It supersedes **in part**:
- **ADR-006**, only its consequences that revocation and permission changes take effect within 15
  minutes (`ADR-006-jwt-refresh-tokens.md:20-21,35-36`). For data already on an enrolled phone the bound
  becomes «at the next contact, at most 72 hours by the server's clock». Its token decisions
  **stand**: the access token in memory; the httpOnly SameSite=Strict cookie on `/api/v1/auth`;
  nothing token-like in storage. It adds that nothing persisted (the grant id, the check secret,
  the wraps) is ever accepted by the API as authentication.
- **ADR-035 §6–§8, as applied to the local unlock only.**
  - §6: the local unlock uses a challenge made on the phone and never counts as a sign-in.
  - §7: the locked, suspended, archived and cleared-password barriers reach the phone at its next
    contact.
  - §8: passkey removal reaches it at its next contact, as a `passkeyRemoved` wipe.
  - Asking for `prf` at registration is additive.
  - §1–§5 and §10, and every server ceremony, stand.

It **keeps** ADR-039 unchanged and records why: no session is kept alive offline; offline activity
never moves `lastUsedAt` (the client-reported activity time stays rejected, `ADR-039-inactivity-window-is-a-setting.md:87-91`);
the offline countdown locks; returning after the window needs a sign-in, which is not a wipe.

It is **compatible**, and says so, with:
- ADR-013: TanStack's own `dehydrate`/`hydrate` on the one `QueryClient`; MeDto stays Redux session
  state, restored from the vault;
- ADR-012 (deferred claims);
- ADR-017 and ADR-027 (who);
- ADR-029 (reconcile on return);
- ADR-034 (sealed values excluded);
- ADR-036 (the passkey switch governs sign-in, not the local unlock);
- the sw.js «no API response» rule, which stands with its specs. Its header gains one comment line
  pointing at the app's encrypted store; no code changes.

**ADR-043 — Forms filled offline go through one closed send queue, idempotent by a client request
id per entity; every other mutation fails at once offline.**

It decides:
- the five-part rule of §3.7, and v1's single kind;
- `defaultOptions.mutations.networkMode = 'always'`;
- sending only from an open page with a live session, under a Web Lock, with no service-worker
  replay and no Background Sync;
- refusals are shown, never retried by themselves;
- the queue against a wipe (§3.8, step 4);
- a per-entity `clientRequestId` with a unique index, answered first, as **the** mechanism for
  queued kinds. A 24-hour `Idempotency-Key` replay (API Standards §6) is not built and would not
  cover 72 hours.

It supersedes no ADR. `docs/04-standards/api-standards.md` §6 gains a note.

---

## 6. Test plan

**Contracts** (`auth-offline.spec.ts`, `hr-attendance.spec.ts`):
- the schemas are strict;
- `passkey` ⇒ `boundCredentialId`;
- `OFFLINE_MAX_HOURS === 72`;
- a non-UUID `clientRequestId` is refused.

**API unit** (`offline-grant.service.spec.ts`):
- **Issue:**
  - eligibility: no employee, external, inactive, or the setting off;
  - the bound credential must be the caller's;
  - `replacesGrantId`;
  - a fourth grant replaces the oldest;
  - the secret is returned once and stored hashed.
- **`status()`:** every row of the §3.8 table, by an injected clock.
- **Renew:**
  - slides the window and updates the permission version and session;
  - never revives a revoked grant;
  - reports `permissionsChanged` once.
- **Check:**
  - never moves `lastContactAt`;
  - a wrong secret and an unknown id answer the same;
  - `wiped` revokes;
  - `usage` is audited as claims.

**API integration** (`apps/api/tests/integration/auth-offline.spec.ts`, end to end):
- every hook of the §3.8 revocation table, including:
  - password change keeping the current grant;
  - admin paths reaching a grant whose session already closed;
  - `idle-timeout` leaving the grant;
  - passkey removal;
- `DELETE` revoking the linked session;
- the check working after the session row is deleted;
- rate limits.

**Passkeys and regularization:**
- `passkey.service.spec.ts`: registration options carry `extensions.prf`; verification still
  ignores extension results; sign-in options are unchanged.
- `regularization` integration:
  - a same-filer replay answers 200 with the existing request, after a decision too;
  - another filer gets 409;
  - an E11000 race resolves to the existing request;
  - no id keeps today's behaviour;
  - the partial index ignores existing rows.

**Web (node, pure functions):**
- `vault-crypto.spec.ts`, on real Node WebCrypto:
  - envelope round trip;
  - AAD binding: another record key or another grant fails;
  - a wrong PIN fails;
  - the PRF KEK is deterministic;
  - the unwrapped key is non-extractable.
- `clock.spec.ts`: expired, back by more than 5 minutes, forward then back, and a time-zone change
  that is not a jump.
- `allow-list.spec.ts`:
  - the exact keys pass;
  - the HR `me`-less variants fail;
  - balances pass for the own employee only;
  - every excluded key of §3.6 fails.
- `persist.spec.ts`: only allowed successful queries are written; a build mismatch discards the
  reads.
- `reconnect.spec.ts`: the decision table of §3.8, steps 0–4, including "no wipe from a refresh
  code".
- `wipe.spec.ts`: never `ecms-attendance`; the per-account keys go; theme and locale stay.
- `send-queue/runner.spec.ts`: FIFO, the answer table, never without a live session, the lock.
- `kinds.spec.ts`: the closed registry.
- `query-client.spec.ts`: `networkMode: 'always'`.
- `api-client.spec.ts`: the refresh runs inside `navigator.locks` when present, and the bootstrap
  still never raises auth loss.
- `stale-build.spec.tsx`: no reload while not online.
- `connectivity.spec.ts`: the state machine and the `onlineManager` listener.
- `prf.spec.ts`:
  - the salt is a `Uint8Array`;
  - `prf` is stripped before any POST body;
  - a user-handle mismatch is refused.

**Guards:**
- `indexedDB` appears only under `platform/offline/**` and in `device-key.ts`;
- `ecms-offline` appears only under `platform/offline/**`;
- `modules/hr/attendance/mobile/**` never imports `send-queue`.
- `service-worker.spec.ts`, `installable.spec.ts`, `idle-session-wiring.spec.ts`,
  `it-mobile-quality.spec.tsx` and the operations mobile specs stay green **unedited**. An edit to
  any of them is a regression signal.

**On real phones** (OM-0's matrix, then QA before each slice merges):
- open in airplane mode;
- unlock by fingerprint and by PIN;
- five wrong PINs;
- expiry by a clock moved forward, and the suspect rule by one moved back;
- reconnect after more than the inactivity window: one touch, then the queue sends;
- a grant revoked from another device, then reconnect: the wipe comes before any unlock;
- an account switch;
- an offline sign-out, then an online open: the marker runs;
- two tabs reconnecting at once;
- a deploy between two offline opens.

---

## 7. Implementation plan

Each slice is one PR. Each passes `npm run typecheck`, `npm run lint`, every workspace's tests and
`.github/workflows/ci.yml`. Auth slices need a second reviewer (security-architecture §6). Each
adds a `CHANGELOG.md` entry.

### OM-0 — Docs and the device matrix (no product code merged)

- **Files.**
  - `docs/03-decisions/ADR-042-offline-copy-on-an-enrolled-phone.md` and
    `ADR-043-offline-send-queue.md`.
  - The `docs/03-decisions/README.md` rows.
  - `docs/06-security/security-architecture.md`: §1, the local unlock is not a session; §3, the
    device copy and its data classes; §5, deferred claims.
  - `docs/04-standards/api-standards.md` §6 note.
  - The `docs/README.md` planning row.
- **Matrix.** A throwaway build on staging runs it on the company's real phones: iPhone, iOS 17 and
  18+, Home Screen app and Safari tab; Android Chrome with Google Password Manager; Samsung Pass
  if in use; the slowest phone. It records:
  - PRF results at `get()` on passkeys created **without** `prf`;
  - PRF at `create()` and `get()` with it;
  - an assertion in airplane mode;
  - whether a gesture is required;
  - `persist()`;
  - `navigator.locks`;
  - the PBKDF2 iterations that take about 1 s on the slowest phone.

  The results go in a table here.
- **Done when.**
  - The owner has answered §8 and both ADRs are accepted.
  - The design-review skill has run on this document and both ADRs.
  - The matrix decides the unlock. If PRF fails on existing passkeys, prf is asked for at
    registration and people re-add a passkey. If PRF fails on the platform itself, that phone gets
    PIN only. If PRF fails on most phones, ADR-042 is revisited with security before OM-3.

### OM-1 — Groundwork (useful to everyone, no copy yet)

- **Files.**
  - `apps/web/src/shared/lib/query-client.ts`: mutations `networkMode: 'always'`; the query toast
    skipped while not online.
  - `apps/web/src/shared/lib/errors.ts`: the `OFFLINE` message.
  - `apps/web/src/shared/lib/api-client.ts`:
    - `refreshOnce` inside `navigator.locks.request('ecms-auth-refresh')`, per-tab as today when
      absent;
    - `RenewOutcome` failures carry the `ApiError` code;
    - outcomes feed connectivity.
  - New `apps/web/src/platform/offline/connectivity.ts`.
  - `apps/web/src/platform/app/stale-build.ts` and `ErrorBoundary.tsx`: no reload while not online.
  - `apps/web/src/platform/auth/api.ts`: `bootstrapSession` returns `{ me } | { outcome, code }`.
  - `App.tsx`: same behaviour, the tagged result.
  - New `OfflineBanner.tsx` (connectivity only), in `AppShell.tsx` and `apps/web/src/shared/ui/PhoneShell.tsx`.
  - `MobilePunchCard.tsx`: the offline notice.
  - `MyAttendancePage.tsx:59`: `useMyPhotoUrl` (`home-api.ts:48`) instead of `useEmployeePhotoUrl`.
  - `i18n.ts`.
- **Contracts.** None.
- **Tests.** `query-client.spec.ts`, `api-client.spec.ts`, `connectivity.spec.ts`,
  `stale-build.spec.tsx`, and a markup spec of the punch card's offline state.
- **Done when:**
  - an approval tapped in airplane mode fails at once and is never sent later;
  - two tabs refreshing together keep the session;
  - an unopened screen offline shows the notice instead of reloading into `/login`;
  - My Attendance no longer writes a `permissionDenied` row for an ordinary employee.

### OM-2 — Server grants

- **Files.**
  - New `apps/api/src/platform/auth/offline-grant.model.ts`, `offline-grant.service.ts`,
    `offline-grant.controller.ts`.
  - `auth.routes.ts` (the five routes).
  - `auth.service.ts` (the hooks, `buildMe`).
  - `passkey.service.ts` (`prf` at registration, the removal hook).
  - `auth.settings.ts`.
  - The audit action map.
  - `docs/05-database/database-design.md`.
  - `docs/02-architecture/account-lifecycle.md` (revocation closes grants).
- **Contracts.** `auth-offline.ts`, `auth.ts` (`offlineEnabled`, creation `extensions`),
  `settings.ts`, `errors/index.ts`.
- **Tests.** `offline-grant.service.spec.ts`, `auth-offline.spec.ts` (integration),
  `passkey.service.spec.ts`, contracts.
- **Done when** every row of the §3.8 tables is an integration case and passes, and an idle-timeout
  is proven to leave the grant alone.

### OM-3 — Vault, unlock, the read-only copy, reconnect and wipe

- **Files.**
  - New in `apps/web/src/platform/offline/`:
    - `eligibility.ts`, `vault-crypto.ts`, `vault-store.ts`, `vault.ts`;
    - `prf.ts`, `pin.ts`, `clock.ts`;
    - `allow-list.ts`, `persist.ts`, `prefetch.ts`, `warm-chunks.ts`;
    - `reconnect.ts`, `wipe.ts`, `grant-api.ts`;
    - `OfflineEnrolCard.tsx`, `OfflineSecuritySection.tsx`, `UnlockScreen.tsx`, `PinPad.tsx`;
    - `OfflineIdleLock.tsx`, `OfflineRouteBlocked.tsx`, `SignInAgainSheet.tsx`, `WipeNotice.tsx`,
      `LastUpdated.tsx`.
  - Changed:
    - `store/authSlice.ts` (`locked`, `offline`);
    - `router/RequireAuth.tsx` (UnlockScreen, the offline route list, `OfflineIdleLock`);
    - `App.tsx` (exported lazy loaders, the bootstrap branches);
    - `main.tsx` (persist and the `onlineManager` wiring; the marker before bootstrap; `onAuthLost`
      starts the sequence);
    - `Topbar.tsx` (sign-out wipes, the offline marker);
    - `LoginPage.tsx` (account switch, «فتح النسخة المحفوظة» when not online);
    - `auth/passkeys.ts` (PRF inputs and stripping for the one-touch sign-in);
    - `WelcomePage.tsx`, `SecurityPage.tsx`;
    - `MyAttendancePage.tsx` (cached periods, `LastUpdated`, the note);
    - `MyLeavePage.tsx` (list hidden and request disabled offline);
    - `MyProfilePage.tsx` (the offline summary card);
    - `i18n.ts`.
- **Contracts.** None beyond OM-2.
- **Tests.** The web specs and guards of §6, except the send queue's.
- **Done when** the phone QA script passes on one iPhone and one Android phone from the matrix:
  - open, unlock and lock in airplane mode;
  - expiry;
  - the clock rules;
  - a revoked grant wiped before unlock;
  - an account switch;
  - an offline sign-out;
  - a one-touch return.

### OM-4 — The send queue and the regularization

- **Files.**
  - `apps/api/src/modules/hr/attendance/regularizations/regularization.model.ts`,
    `regularization.service.ts`, `regularization.controller.ts` (201/200).
  - `attendance.migration.ts` (the index).
  - New `apps/web/src/platform/offline/send-queue/queue.ts`, `runner.ts`, `kinds.ts`,
    `kinds/attendance-regularization.ts`, `PendingSendsSheet.tsx`.
  - `RegularizationDialog.tsx`, `RegularizationsTable.tsx`, `attendance-queries.ts` (the id online
    too).
  - `OfflineBanner.tsx` (the chip).
  - `docs/12-planning/attendance-module-design.md` §7 (the client request id), and
    `docs/05-database/database-design.md`.
- **Contracts.** `hr-attendance.ts` `clientRequestId`; the error code.
- **Tests.** The regularization integration cases, `runner.spec.ts`, `kinds.spec.ts`, the punch
  isolation guard.
- **Done when:**
  - a regularization filed in airplane mode arrives exactly once after reconnecting, both within
    and beyond the inactivity window;
  - a lost reply followed by a resend makes no second request;
  - a refusal is shown with the server's message and never retried by itself.

**Deferred, each needing its own GO:**
- the vehicle check (§8 Q4);
- payslips (§8 Q3);
- the photo;
- own-subject notifications;
- a `/hr/leave-requests/me` endpoint, which would also fix My Leave listing other people's requests
  for managers (pre-existing);
- an administrator's per-user list of grants;
- pushing revocation to open sockets;
- Argon2id.

---

## 8. Open questions for the owner

1. **"If the session was closed".** The design wipes the phone's copy when access was closed **on purpose**:
   sign-out, closed by the employee or an administrator, a password reset or change, or a stopped
   account. A session closed only because nobody used it for the inactivity period (30 minutes now)
   asks the person to sign in again and keeps their copy and unsent requests. Otherwise almost
   every offline period would end with everything deleted.
   «عند إغلاق الجلسة لعدم الاستخدام فقط، يُطلب تسجيل الدخول مرة أخرى وتبقى البيانات والطلبات غير
   المرسلة، ولا تُحذف إلا إذا أُغلق الدخول عمدًا أو أُوقف الحساب. هل توافق؟»
2. **"Sent automatically".** After a short disconnection, requests go with no step. After one longer
   than the inactivity period, one fingerprint touch (or the password) is needed first, because the
   server has closed the session. Sending with no step at all would mean keeping sessions open for
   72 hours, which this design advises against.
   «بعد انقطاع أطول من مدة عدم الاستخدام، يلزم لمس البصمة مرة واحدة قبل الإرسال. هل هذا مقبول؟»
3. **Payslips.** "Anything with money" was said about actions. May the employee **read** their latest
   payslip offline? The default is no.
   «هل يظهر آخر كشف مرتب على الهاتف دون إنترنت؟»
4. **The IT vehicle check offline.** It is the best-suited form technically, but filling it offline
   needs the list of active cars on the phones of those who file it. That is company data, not
   personal data, an exception to "personal data only". The default is no.
   «هل نسمح بحفظ قائمة السيارات على هواتف من يملؤون فحص أجهزة السيارة، لملئه دون إنترنت؟»

---

## Review trail

v1.0 (2026-11-30). Three drafts were judged against the owner's decisions, security, simplicity
and delivery risk, each scored out of 5:

| Draft | Correctness | Security | Simplicity | Delivery | Total |
|---|---|---|---|---|---|
| Simplest MVP | 3 | 3 | 5 | 4 | **15** |
| Security-first | 5 | 5 | 2 | 2 | 14 |
| Employee UX | 4 | 3 | 3 | 3 | 13 |

**Base: the simplest MVP.** It changes no existing security decision: tokens, the inactivity rule
and sw.js stay as they are. It uses TanStack's own `dehydrate`, `networkMode: 'always'`, the
public-key write path, and one platform folder. Its weakness was deciding wipe or keep from refresh
codes, which lose the reason (§2). It had no per-phone handle for a lost phone either.

**Grafted:**
- From security-first and employee UX:
  - the per-phone grant, with a reason that outlives the session;
  - the revocation hooks;
  - the anonymous check run before any unlock;
  - "no wipe from a refresh code".
- From security-first:
  - Web Locks as a requirement;
  - the punch isolation spec;
  - the switch independent of the passkey switch.
- From employee UX:
  - one touch that signs in and unlocks;
  - the expiry announcements;
  - the item states and strings;
  - `/health/live` connectivity.

**Rejected:**
- The server-held escrow key (both): a new decryption secret per phone. Keeping the wraps through
  expiry gives the same recovery for the queue.
- Security-first's proof-of-possession challenge and signed sign-out endpoint: the hashed check
  secret and the existing logout suffice, because the check reveals one grant's answer only.
- Security-first's observed-time counter.
- Employee UX's online idle lock: it would supersede ADR-039's web half.
- Employee UX's check that extends the 72 hours: it would let a thief keep the copy alive by going
  online.
- The simplest MVP's refresh-code tweak and `REFRESH_TTL_DAYS` rule: unneeded once the grant decides.
