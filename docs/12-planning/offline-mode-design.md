# Offline mode — Design (v1.2, ACCEPTED)

> **Status: ACCEPTED.** The owner answered §8 on 2026-12-01 (Q1, Q2 and Q5 as recommended; OM10 sets the
> rollout), and ADR-042 is accepted with them (§5.1).
> ADR-042 (Proposed) and ADR-043 (Accepted, engineering-only, §5.2) are written with this design,
> each with its index row. Slice S1 (§7) waits for neither §8 nor ADR-042: it fixes risks that
> exist today. Two of its changes are made with this design (My Attendance's photo call and the
> cross-tab refresh lock), and its one remaining PR rests on ADR-043 alone. The other slices follow
> §7 once the design-review skill
> ([`.claude/skills/design-review/SKILL.md`](../../.claude/skills/design-review/SKILL.md)), already
> run on this document (Review trail), has also run on ADR-042.

The installed app opens on a phone **without internet**, for the person who signed in on that
phone before: it shows a locked, encrypted copy of their own data, marked with when it was last
updated, and keeps the attendance regularization requests they fill until the network returns. The
server stays the only authority for sign-in, time, permissions and every decision. Nothing on the
phone is ever accepted by the API as a credential.

---

## 1. What the owner asked and decided

### 1.1 The request

«هل الـ APP بيشتغل Offline ؟ ويقدر الشخص يدخل على بروفايله ويكمل شغله لحد ما يعمل Sync للبيانات !؟
ومثلاً اليوزر يبقى محفوظ أو متكيش (معموله كاش هو والبيانات)», then «يعني مينفعش تسجيل الدخول يبقي
أوفلاين !؟». A proposal was put to him (OM1–OM7 below) and he accepted it. He then answered the two
questions it left: «72 ساعة ولكل الموظفين».

In English: does the app work offline; can a person open their profile and carry on working until
the data is synced; can the user and their data be kept (cached) on the device; and can signing in
itself not be offline? His answers: 72 hours, and for every employee. The people in question are
employees whose phones lose the network during the day (in the field, in a basement office, on a
weak signal), who today are thrown back to the sign-in page and can neither read their attendance
and leave nor file a correction until the network returns (§2).

### 1.2 Decisions

| # | Owner | Decision | Why |
|---|---|---|---|
| **OM1** | «يعني مينفعش تسجيل الدخول يبقي أوفلاين !؟» — accepted: the first sign-in on a phone is online, because the password is checked on the server. | The first sign-in on a phone, and every sign-in after the copy expired or was wiped, is today's online sign-in (password, TOTP where the account needs it, or the ADR-035 passkey). Opening the copy offline is a **local unlock**: it creates no session and no token, and is never sent to the server as a sign-in. | A password can only be checked where its hash is. Sessions are born in one place ([auth-account-lifecycle-design](./auth-account-lifecycle-design.md) §16.2); a second birthplace on the phone would be a credential the server never issued. |
| **OM2** | Accepted: after that, a person who signed in before opens the installed app without internet, unlocking it with the phone's fingerprint or screen lock, or a PIN they choose. | The fingerprint path uses the WebAuthn PRF extension on the person's **sign-in passkey** (§3.4); a **six-digit app PIN** is offered where that path is unavailable (§3.3). One method per copy. | PRF releases a secret only after the phone's own user verification, so the fingerprint is a cryptographic gate, not a screen that page script can skip. |
| **OM3** | Accepted: they see the last data saved, marked «آخر تحديث الساعة …». | A read-only copy. Every page drawn from it shows «آخر تحديث الساعة …» from the oldest query on the page; the day is added when it is not today, and the line turns amber after 24 hours (§3.6). | Attendance changes as reader scans arrive; a day whose scans have not synced must not read as absent. |
| **OM4** | Accepted: personal data only, encrypted on the device, wiped at sign-out. | The copy holds only data that is the caller's **by construction** (§3.6), encrypted with AES-GCM (§3.5). One function wipes it (§3.8); sign-out calls it, offline too. | A list scoped by permission (My Leave's request list for a manager) would put other people's data on a phone. |
| **OM5** | Accepted: when the network returns the app checks with the server; if the session was closed, the account stopped or permissions changed, it closes and wipes the device copy. | A per-phone **offline grant** on the server answers wipe or keep before anything is unlocked (§3.8). A session **closed on purpose** (sign-out, revoked by the person or an administrator, a password reset or change) or a **stopped account** wipes the whole copy. Three cases keep the person's unsent forms, as the owner approved in §8 Q1 («موافق», 2026-12-01): a session closed **only by the inactivity rule**, or by the **stolen-cookie check** (which a reply lost on a weak network also sets off, §3.8), asks the person to sign in again and keeps the copy; **changed permissions** delete the cached reads at once and keep the unsent forms for the server to re-check. | The inactivity window (at most 1440 minutes) is always shorter than 72 hours, so read literally the rule would wipe the copy, unsent forms included, after any offline stretch longer than the window (30 minutes by default). |
| **OM6** | Accepted: forms that will be synced are filled offline and sent automatically when the network returns. | One closed **send queue** («بانتظار الإرسال», §3.7). v1 holds the attendance regularization request. It is sent from the open app as soon as a session is live. After a short drop there is no step while the app stays open, and one unlock after a reload. After a drop longer than the inactivity window the person first confirms it is them: one fingerprint touch, or the password (then the authenticator code where the account has one) and then, for a PIN copy with forms waiting, the PIN — approved by the owner in §8 Q2 («لمسة بصمة واحدة», 2026-12-01). | ADR-039 is kept: offline use never moves the server's inactivity clock, so the session is closed when the person returns after the window, and something must reopen it. |
| **OM7** | Accepted: never offline — the phone check-in (the time must be the server's; an offline punch would trust a phone clock the employee can change), approvals, anything with money, anything that needs an immediate server answer. | Every mutation fails at once offline (`networkMode: 'always'`, ADR-043); only the send queue defers a write, and its list of kinds is closed by a spec (§3.10). | Today TanStack Query pauses **every** mutation while offline and resends it on reconnect, approvals and money screens included (§2). |
| **OM8** | «72 ساعة» | Offline access ends **72 hours after the last authenticated contact with the server**, counted from the server's time at that contact; offline, the phone counts the time since then with its own clock, under the rules of §3.9. After that an online sign-in is required. Every authenticated contact (a sign-in, or an online open that resumes a live session) slides the window; an anonymous check does not. `OFFLINE_MAX_HOURS = 72` is a contracts constant, not a setting. | The owner fixed the number. A person who signs in at least once every 72 hours never meets the limit. |
| **OM9** | «ولكل الموظفين» | Every account with an employee behind it and no external identity (ADR-017, ADR-027), with no role gating, in the installed app on a phone or tablet. The copy is the same set for an ordinary employee and an HR director. One organization switch, `auth.offline.enabled`, turns the mode on and is the emergency off; it ships off (OM10). | Because the copy is own-data only, no role carries more onto a phone than the person's own data, which is why the mode needs no role gating. The system super-admin (no employee), gold customers and applicants are out. |
| **OM10** | «مقفولة لحد التجربة» (2026-12-01), on being told the mode needs trying on real iPhone and Android phones before everyone gets it, and that the build cannot be tried on a phone from here | `auth.offline.enabled` ships **off** (default `false`). The owner, or IT on his behalf, runs the phone QA script (§6) on one iPhone and one Android phone with the switch turned on for the test, then turns it on for everyone on the settings page. Nothing is offered to anyone while it is off. | The mode depends on what each phone's browser supports (PRF, persistent storage, Web Locks), which only real phones show (S0's matrix). |

Decided on security and engineering grounds, recorded in ADR-042 and ADR-043 (§5), with the options
weighed in §3.15:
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
| Opening with no network | The bootstrap refresh is tried 3 times over about 4 s and ends `unavailable`. `bootstrapSession` returns `null` for that exactly as for `signedOut`, the app dispatches `signedOut`, and `RequireAuth` redirects to `/login` after a blank screen. | `apps/web/src/shared/lib/api-client.ts` (`REFRESH_RETRY_DELAYS_MS`, `refreshWithRetry`, `refreshAtBootstrap`); `apps/web/src/platform/auth/api.ts:162-169`; `apps/web/src/platform/app/App.tsx:89-102`; `apps/web/src/platform/router/RequireAuth.tsx:13-17` |
| Service worker | Caches the HTML shell (network first, re-cached at every successful navigation) and hashed `/assets/` (cache first, only once fetched), and deliberately **no API response**: «A cached API response is one user's data sitting in a shared browser profile». Pinned by specs. | `apps/web/public/sw.js:9-23,40-42,67-83`; `apps/web/src/platform/app/service-worker.spec.ts:167-178`; `apps/web/src/platform/app/installable.spec.ts:117-123,184-219` |
| Tokens | Access JWT (15 min) in memory only; refresh token in `ecms_refresh`, httpOnly, Secure, SameSite=Strict, path `${BASE_PATH}/api/v1/auth`, 7-day sliding. JS can neither read nor clear it. | `api-client.ts:1-25`; `apps/api/src/platform/auth/auth.controller.ts:33-51`; `apps/api/src/infrastructure/config/env.ts:136-137` |
| Inactivity | `auth.session.idleMinutes`, 10–1440, default 30, no off switch. The server revokes a stale session at its next renewal (`idle-timeout`, `AUTH_SESSION_IDLE`); only a person's renewal moves `lastUsedAt` (a refresh sent with `presence: false` rotates the token without counting as activity, ADR-039 decision 6). The web guard counts down and signs out locally, offline too; online its sign-out is a plain `POST /auth/logout`, recorded as `logout`. | `apps/api/src/platform/auth/auth.settings.ts:25`; `apps/api/src/platform/auth/auth.service.ts:845-884,949-955`; `apps/web/src/platform/auth/IdleSessionGuard.tsx:72-95` |
| Why a session ended | A session already revoked answers `AUTH_SESSION_REVOKED` **whatever its reason**, checked before the inactivity rule; a concurrent rotation also answers `AUTH_SESSION_REVOKED`; rows are TTL-deleted at `expiresAt`. A refresh code therefore cannot tell «stepped away» from «phone reported lost». Nothing is pushed to devices. | `auth.service.ts:837-842,921-924`; `apps/api/src/platform/auth/session.model.ts:53`; `apps/api/src/platform/notifications/notification.socket.ts:23-49` |
| Refresh across tabs | Serialized across tabs by S1's refresh lock, made with this design: `refreshOnce` runs each rotation inside `navigator.locks.request('ecms-auth-refresh')`, held for one request; a lock the browser refuses answers `unavailable` and sends nothing; without Web Locks each tab keeps its own single flight, as before. Before the lock, on 2026-11-25, every tab refreshed at once, the parallel rotations read as token reuse, and 13 sessions were revoked (recorded at `auth.service.ts:1027-1030`; the cross-tab race was the known limitation in `docs/12-planning/auth-account-lifecycle-design.md`'s review trail). A presented used token still has no grace window. | `api-client.ts` (`REFRESH_LOCK`, `refreshOnce`, `sharedRefresh`); `apps/web/src/shared/lib/api-client.spec.ts` («renewals take turns across tabs»); `auth.service.ts:800-833` |
| Mutations offline | No `networkMode` anywhere, so all 393 `useMutation` sites pause after the browser's `offline` event and fire on `online` — approvals and money screens included. It is an implicit default, held in memory and lost on reload. | `apps/web/src/shared/lib/query-client.ts:15-33`; `@tanstack/query-core` 5.101.2 `onlineManager.js`, `retryer.js:10-11,42-43` |
| A screen never opened online | Its lazy chunk is not cached; the failed import is read as a stale deploy and the page reloads — offline, into `/login`. | `apps/web/src/platform/app/stale-build.ts:20-60`; `apps/web/src/main.tsx:35-37`; `App.tsx:25-71` |
| Sign-out | Scattered: Topbar, the idle guard, `onAuthLost`, the login page (which clears the cache at sign-in), two portal shells. Offline, `/auth/logout` cannot be reached, so the server session and the cookie survive. Per-account `localStorage` keys survive sign-out. | `apps/web/src/platform/layout/Topbar.tsx:41-51`; `IdleSessionGuard.tsx:88-92`; `main.tsx:21-24`; `apps/web/src/platform/auth/LoginPage.tsx:51-58`; `apps/web/src/platform/navigation/NavPrefs.tsx:12-22`; `apps/web/src/platform/auth/passkeys.ts:117` |
| Browser storage | IndexedDB holds only the phone's attendance key (`ecms-attendance`, **one key a phone, not a person**). Drafts live in `sessionStorage` so they die with the tab. | `apps/web/src/modules/hr/attendance/mobile/lib/device-key.ts:1-31`; `apps/web/src/modules/it/mobile/vehicle-check-draft.ts:1-17`; `apps/web/src/modules/fleet/lib/draft-storage.ts:1-18` |
| Idempotency | API Standards §6 promises an `Idempotency-Key` store with a 24-hour replay; it is not built. The one client request id is the IT vehicle check's (`clientRequestId`, a unique index, a repeat answered before the car is judged). | `docs/04-standards/api-standards.md:87-90`; `apps/api/src/modules/it/vehicle-checks/vehicle-check.service.ts:115-119` |
| Regularization | Every ESS employee may file one. The same dialog and route serve HR's direct edit (D7), which names another `employeeId` and is approved in the same call. The duplicate guard is a non-atomic `findOne` over a non-unique index; the schema is `.strict()` with no client id. | `apps/api/src/modules/hr/ess-grants.spec.ts:42`; `apps/api/src/modules/hr/attendance/regularizations/regularization.service.ts:81-162`; `apps/api/src/modules/hr/attendance/regularizations/regularization.model.ts:57`; `packages/contracts/src/modules/hr-attendance.ts:1339-1352`; `apps/web/src/modules/hr/attendance/components/RegularizationDialog.tsx:13-22,40` |
| My Attendance's photo | Fixed with this design (S1). The page read the photo from `/hr/employees/:id/photo`, which needs `employee.view`, so an ordinary employee got a 403 and an audited `permissionDenied` on every visit. It now reads `useMyPhotoUrl()` (`/me/photo`), and a spec pins that. | `apps/web/src/modules/hr/attendance/pages/MyAttendancePage.tsx:53-60`; `apps/web/src/modules/hr/attendance/attendance-routes.spec.ts:155-158`; `apps/api/src/modules/hr/employee-management/employees/employee.routes.ts:316-322`; `apps/api/src/platform/rbac/rbac.middleware.ts:32-38` |

---

## 3. The design

### 3.1 The shape

```mermaid
stateDiagram-v2
  [*] --> unknown
  unknown --> signedIn: refresh renewed
  unknown --> locked: a copy, no live session, not online
  unknown --> signedOut: no copy · or online, a copy, no live session, and the check answered keep
  signedOut --> locked: «فتح النسخة المحفوظة» (open the saved copy) on the sign-in page, not online
  signedOut --> signedIn: sign-in (with the bound passkey it also opens the copy)
  locked --> offline: unlock (fingerprint PRF or PIN)
  locked --> signedIn: network back, session renewed
  locked --> signedOut: network back with no live session (the check answered keep) · wipe
  offline --> locked: idle · hidden 5 min · «قفل الآن» · 72 h · clock suspect
  offline --> signedIn: network back, session renewed or signed in again
  signedIn --> signedOut: sign-out, which wipes · inactivity expiry or auth lost, which keep the copy
  offline --> signedOut: wipe
```

`authSlice` (`apps/web/src/store/authSlice.ts:6-24`) gains two statuses:
- **`locked`**: a copy exists on this phone, no session is live, the server is not reachable, and
  nothing is decrypted.
- **`offline`**: the copy is unlocked and no session is live.

`signedIn` is unchanged, and a signed-in page that loses the network stays `signedIn`: its data is
in memory and was fetched under a live session. **One screen per connectivity state:** with a copy
on the phone and no live session, the sign-in page (`signedOut`) is the screen whenever the server
is reachable (after an inactivity expiry, an auth loss, or an open or reconnect whose check answered
`keep`), and the unlock screen (`locked`) only while it is not. The copy and its queue are kept on
the sign-in page (§3.8). There, its passkey sign-in is the one touch of §3.4, which also releases
the copy key; not online, the page offers «فتح النسخة المحفوظة». A reload starts again at
`unknown`. Connectivity is its own small store, fed by a pure state machine (§3.8).

Everything new on the web lives in one platform folder, `apps/web/src/platform/offline/`. It holds
the mechanism and knows no module: each module registers what it contributes from
`modules/<module>/offline.ts`, called from `App.tsx` at start-up the way the nav-children providers
are registered (`apps/web/src/platform/navigation/nav-children.ts:24-35`, from `App.tsx:16,22`). In
v1 only HR registers (`apps/web/src/modules/hr/offline.ts`). Each route registration carries its own
lazy loader, the same `import()` that `App.tsx` lazy-loads, so Vite emits one chunk for both,
`App.tsx` exports nothing new, and nothing in `platform/offline` imports `App.tsx`:

```ts
// apps/web/src/platform/offline/allow-list.ts (S3a)
export interface OfflineRead {
  id: string; // pinned by allow-list.spec.ts
  matches: (queryKey: QueryKey, me: MeDto) => boolean; // an exact predicate, never a prefix
  prefetch: (client: QueryClient, me: MeDto) => Promise<void>;
}
export interface OfflineRoute {
  path: string; // e.g. '/attendance'
  load: () => Promise<unknown>; // the route's lazy import, given by the module that registers it
}
export const registerOfflineReads: (reads: OfflineRead[]) => void;
export const registerOfflineRoutes: (routes: OfflineRoute[]) => void;

// apps/web/src/platform/offline/send-queue/kinds.ts (S4)
export interface QueueKind<Body> {
  kind: string; // pinned by kinds.spec.ts
  schema: ZodType<Body>;
  send: (body: Body, clientRequestId: string) => Promise<unknown>;
  invalidates: QueryKey[];
  editPath: (itemId: string) => string; // where `queue.editResend` opens the item's form (§3.7)
}
export const registerQueueKind: <Body>(kind: QueueKind<Body>) => void;
```

The pin specs (`allow-list.spec.ts`, `kinds.spec.ts`) import every
`apps/web/src/modules/*/offline.ts` they find and pin the whole registered set, so a module that
starts registering fails them until the pin is edited and reviewed; specs are exempt from the
import guard (§6). `platform/offline` is the only code that touches the `ecms-offline` database,
and a source-guard spec says so.

**Start-up.** Every offline trigger that is not a screen's starts in one place, `startOffline()`
(`apps/web/src/platform/offline/start.ts`), called once from `main.tsx` after
`startConnectivity()`. From S3a.3 it starts the `BroadcastChannel('ecms-offline')` listener (lock
every tab; close connections on `wipe`), the clock rules at boot and on `visibilitychange` (§3.9),
and the chunk warm (§3.6). From S3a.4 it adds `persist()` at each launch (§3.5), `persist.ts`'s
cache subscription, the prefetch after each move to `signedIn` with a copy and every 15 minutes
while online and visible (§3.6), and the reconnect sequence on connectivity's return to `online`
(§3.8). From S4 it registers the send runner (`setRunQueue`, §3.7) and its triggers.
`start.spec.ts` pins each trigger with injected fakes, and that `main.tsx` calls `startOffline()`
once.

### 3.2 Who, where, and the switch

The offer depends on three conditions:
1. `me.offlineEnabled === true`. This is a new optional MeDto field, `offlineEnabled?: boolean`,
   which `buildMe` always fills: true when the setting is on, `employeeId !== null` and
   `external === null` (the test `useHasEmployee` already makes, `apps/web/src/platform/home/home-api.ts:22-27`).
   It is optional so that the web specs that build a MeDto literal without a cast (about twenty,
   `topbar-responsive.spec.tsx:29` among them) compile unchanged; absent reads as false.
2. The installed app on a touch device: `matchMedia('(display-mode: standalone)')` or
   `navigator.standalone`, and `matchMedia('(pointer: coarse)')`.
3. `navigator.locks`, IndexedDB (`idbAvailable()` in `idb.ts`, §3.5) and `crypto.subtle` (ECDH,
   HKDF, PBKDF2, AES-GCM) exist.

`eligibility.ts` takes all of these (`matchMedia`, `navigator.standalone`, `navigator.locks`,
`idbAvailable`, `crypto.subtle`) as one environment argument, so its spec runs in the node suite.

When all three hold, the offer is shown. When the first and third hold but the app is not installed
(for example on iOS in a Safari tab), the card shows `offer.installFirst` instead, because a Home
Screen app keeps its own storage. Otherwise nothing is shown.

The server enforces the first condition itself when it issues a grant. It cannot see the second or
third, which only shape the offer.

### 3.3 Enrolment (`offer.title`, «استخدم التطبيق دون إنترنت»)

**Where it is offered.** A card on the welcome page under the punch card
(`apps/web/src/platform/home/WelcomePage.tsx:430`). It is shown per account on this phone;
`offer.notNow` hides it for 30 days in `ecms.offlineOffer.<userId>`, after which it shows once more,
as the passkey offer does (`passkeys.ts:113-142`). A section `security.title` in
`apps/web/src/platform/account/SecurityPage.tsx` turns it on and off.

1. **Choose the method.**
   - `method.passkey` when passkeys are switched on (`GET /auth/passkeys` meta `enabled`) and
     `PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()`.
   - `method.pin` only when that path is unavailable: no platform authenticator, no PRF result
     (step 2), or passkeys switched off (§3.13). The PIN ships in its own slice (S3b, §7). Until
     then, a phone or a deployment where the fingerprint path is unavailable is shown no offer.
2. **Fingerprint path.**
   - The person needs a sign-in passkey. Without one, the card shows `offer.addPasskeyFirst` with a
     link to the Security page. Adding a passkey there asks for the password again, and the TOTP
     code where the account has one (`apps/web/src/platform/account/PasskeysCard.tsx:4-7,88-92`),
     before `passkeys.ts:91-100` runs, and the welcome card has no such form. The Security section
     (`security.title`) then turns offline use on. The registration options now ask for
     `extensions: { prf: {} }` (§3.11).
   - `rpId` comes from `POST /auth/passkeys/authentication/options`, which answers only while
     passkeys are on; that challenge is left to expire unused (five minutes, ADR-035 §6).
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
   - No PRF result: `method.noPrf`, and nothing is enrolled; from S3b, `method.noPrfPin` offers the
     PIN path under it.
   - If S0's matrix shows that PRF fails only on passkeys made before S2 asked for `prf`, the
     remedy is to remove this phone's passkey and add it again, and `method.readd` says so under
     `method.noPrf`. Removal comes first because today's registration excludes every existing
     passkey (`passkey.service.ts:365-368`), so a re-add on the same phone or keychain is refused
     (`PasskeySignIn.tsx:350-355`). The removal revokes no grant: a passkey that gave no PRF result
     has none bound to it.
3. **PIN path** (S3b).
   - Six digits, entered twice.
   - Refused (`pin.weak`): one digit repeated, an ascending or descending run, the last six digits
     of the employee code, and the birth date as `ddmmyy` or `yymmdd` (from the cached summary).
4. **Grant.** `POST /auth/offline/grants` sends `{ deviceLabel, unlockMethod, boundCredentialId? }`
   and receives `{ grantId, checkSecret, serverTime, expiresAt }`. The server checks that
   `boundCredentialId` is one of the caller's passkeys.
5. **The copy** (§3.5).
   - Build the key pair and wrap its private half.
   - Write the header.
   - Ask for persistent storage (`requestPersist()` in `apps/web/src/shared/lib/idb.ts`, §3.5).
   - Warm the offline route chunks.
   - Prefetch the allow-listed queries.
   - Show `enabled` ("Offline use is on…").

**Turning it off** (`turnOff`) sends any queued form first, then calls
`DELETE /auth/offline/grants/:id` for this phone's own grant, which revokes the grant and not the
session in use (§3.11), and wipes. **Changing the method** is turning it off and on again.

### 3.4 Unlock and lock

**The unlock screen** (`UnlockScreen.tsx`) is rendered by `RequireAuth` for every protected route
while the status is `locked`, which happens only while the server is not reachable (§3.1). It shows
no name and no photo, because the plain header holds no personal data beyond the opaque account id
(§3.5). It shows:
- `unlock.title` ("The copy saved on this phone");
- the last update and `unlock.until` ("Available offline until …");
- the count of queued forms (from the plain header; 0 until S4);
- one action, by the copy's method:
  - Fingerprint: [`unlock.passkey`]. It always waits for the tap, and nothing runs between the tap
    and `get()`: older iPhones drop a tap's permission across a network call
    (`apps/web/src/platform/auth/PasskeySignIn.tsx:3-6`), and slice S0's matrix records whether a
    prompt needs a gesture at all. The call is `navigator.credentials.get` with:
    - a local challenge;
    - the stored `rpId`;
    - `allowCredentials: [boundCredentialId]`;
    - `userVerification: 'required'`;
    - `prf.eval.first = prfSalt`.

    Then `KEK = HKDF-SHA256(results.first, salt = prfSalt, info = 'ecms-offline-kek-v1')`. The
    KEK unwraps the private key as **non-extractable**, into memory only. The assertion's signature
    is not checked, and the assertion never leaves the phone (ADR-035 §6, superseded in part by
    ADR-042, §5.1).
  - PIN (S3b): `PBKDF2-SHA256(PIN, pinSalt, pbkdf2Iterations)` unwraps it. Failures:
    - the 3rd wrong PIN starts a 30-second wait (`pin.wait`);
    - the 4th warns that the next wrong PIN deletes the copy and its unsent forms (`unlock.lastTry`);
    - the 5th wipes the copy.
  - Then the clock rules run (§3.9), `me` and the query records are decrypted and hydrated (§3.6),
    and the status becomes `offline`.

**Online, the sign-in page is the screen.** With a copy and no live session, while the server is
reachable, the status is `signedOut` and the sign-in page shows. No new offline unlock is offered
there; a copy already open stays readable (§3.8, step 2).
- Its passkey button and the username autofill keep discoverable credentials
  (`allowCredentials: []`, as today, `apps/web/src/platform/auth/passkeys.ts:72-84`). While a
  fingerprint copy is on the phone, both also ask for `prf.eval.first = header.prfSalt`.
- When the answer's credential id is `header.boundCredentialId` and its user handle is the one of
  `header.userId` (§3.3), the PRF result also releases the copy key: **one touch yields a session
  and the copy key.** This is the `reconnect.passkey` sign-in, and the sheet of §3.8 step 2 uses it
  too. Any other passkey signs in as today, so a colleague on a shared phone still signs in with
  their own passkey (ADR-035); their different account then meets the account switch (§3.8).
- `prf` is deleted from `clientExtensionResults` before the POST, because the PRF output must never
  leave the phone (§3.5); the server reads no extension results either
  (`apps/api/src/platform/auth/webauthn-shared.ts:83-126`).
- Where a phone gives no PRF result on the autofill prompt (S0's matrix records it), that sign-in
  still works, and forms waiting show `queue.unlockToSend`.
- `usePasskeySignIn` (`apps/web/src/platform/auth/PasskeySignIn.tsx:79-88`) gains an optional
  `prf: { salt: Uint8Array; credentialId: string; userHandle: string }`, and its callback becomes
  `onSignedIn(response, prfFirst: ArrayBuffer | null)`, with `prfFirst` set only for the bound
  credential.
  `passkeyAssertion(options, autofill, prfSalt?): Promise<{ response: AuthenticationResponseJSON; prfFirst: ArrayBuffer | null }>`
  adds the extension when given a salt, takes `results.first` out as `prfFirst`, and returns the
  answer with `prf` stripped, which is what is posted. The gold portal
  (`apps/web/src/modules/gold/portal/PortalLoginPage.tsx:84`) passes no `prf` and is unchanged.
- The header is read from IndexedDB after the sign-in page mounts, but the hook arms the autofill
  in its mount effect (`PasskeySignIn.tsx:190-201`). So the hook reads `prf` through a ref: the
  button reads it at the tap, and when `prf` first arrives the hook re-arms the autofill unless
  its field is in use, the rule `keepFresh` already follows (`PasskeySignIn.tsx:165-180`).
- [`reconnect.password`] is today's password sign-in. After it, a person with forms waiting unlocks
  once to send them (`queue.unlockToSend`, in `PendingSendsSheet` from the banner, §3.7): a PIN
  user types the PIN, a fingerprint user gives one touch.

**Locking keeps the copy.** The copy locks:
- after the inactivity window the last refresh answered (`idleMinutes` in its body, read by
  `rotateOnce` in `api-client.ts`), stored as `header.idleMinutes` and counted on the same
  activity record as the online guard (`ecms.session.lastActivityAt`, `apps/web/src/platform/auth/idle-session.ts:25`,
  with `idleStateAt`, `idle-session.ts:58-73`);
- after 5 minutes hidden;
- on `lockNow` («قفل الآن»), a button in `OfflineBanner` while the status is `offline`;
- at the 72-hour limit or on a suspect clock.

Locking, in this order:
- awaits every save registered with `offline-lock.ts`'s
  `onBeforeLock(save: () => Promise<void>): () => void`, each for at most 2 s, so a save that
  hangs never keeps the copy open. An open regularization dialog registers one (S4), which saves its
  form as an encrypted draft (`draft:<kind>`), never sent and restored when the dialog reopens. The
  saves run first because the status change below makes `RequireAuth` render `UnlockScreen`,
  which unmounts the dialog;
- sets the status to `locked`, drops the private key and calls `queryClient.clear()`;
- broadcasts on `BroadcastChannel('ecms-offline')`, so every tab locks the same way.

While `offline`, `RequireAuth` mounts `OfflineIdleLock` instead of `IdleSessionGuard` and
`PresenceHeartbeat`.

**`IdleSessionGuard` (S2).** Its one exit, `endSession`, serves both the countdown and the
warning's «Sign out now» (`auth.idle.signOutNow`, `IdleSessionGuard.tsx:157-159,191-198`). The two
are split:
- The countdown's `endSession` sends `logoutRequest({ idle: true })`, so the server records the
  close as the inactivity rule it is (`idle-timeout-client`, §3.11) and the grant is kept. The
  browser reaches its deadline before the server does
  (`ADR-039-inactivity-window-is-a-setting.md:87-91`), so without the marker every online idle
  sign-out would land as a deliberate `logout`.
- «Sign out now» calls `useSignOut` instead (`apps/web/src/platform/auth/useSignOut.ts`, the
  Topbar's sign-out, extracted):
  `useSignOut(signInPath: string): { signOut: () => Promise<void>; confirmation: JSX.Element | null }`.
  `signOut` sends `logoutRequest()`, then dispatches `signedOut`, clears the cache and goes to
  `signInPath`. Each caller renders `confirmation`, which stays null until S3a.4 makes it the
  `signOutOffline` dialog (§3.8). The Topbar passes `'/login'`; the guard passes its
  `signedOutPath` with `?reason=idle` removed, so a portal's people land on the portal's own
  sign-in. A deliberate sign-out from the warning is therefore recorded as `logout` and, from S3a,
  wipes the copy like the Topbar's (§3.8).

Otherwise the guard signs out as today, and it never touches IndexedDB itself: the wipe is
`useSignOut`'s. Its one `flushSync` with its one `dispatch(signedOut())` stays, so
`idle-session-wiring.spec.ts` stands unedited. The in-memory key is dropped whenever the status
leaves `signedIn` or `offline`.

### 3.5 Storage and encryption

**One IndexedDB database, `ecms-offline`, schema v1, with two stores.** It is never Cache Storage,
never `localStorage`, and never `ecms-attendance`. It is opened through a small shared helper,
`apps/web/src/shared/lib/idb.ts`, extracted from
`apps/web/src/modules/hr/attendance/mobile/lib/device-key.ts:66-104,142-161,188-196`:
- `openDatabase(name, version, upgrade): Promise<IDBDatabase>`, closing on `versionchange`;
- `inTransaction<T>(db, stores, mode, run: (tx: IDBTransaction) => T): Promise<T>`, settled when the
  transaction completes, so a read and a conditional write can share one transaction (as
  `keepFirst` does);
- `deleteDatabase(name): Promise<'deleted' | 'blocked'>`;
- `requestPersist(): Promise<boolean>`, which returns the answer that `askToPersist()` drops today;
- `idbAvailable(): boolean`, the `typeof indexedDB` test `device-key.ts:68` makes today, for
  eligibility (§3.2).

`device-key.ts` then uses it too, so the phone's punch key moves onto it. That extraction is its own
PR, S3a.1, with a storage round-trip spec of `device-key.ts` (§6), because a regression
there loses the key and forces the phone to be registered again (`device-key.ts:20-23`). `idb.ts` is
the only file that calls `indexedDB` (§6, guards).

- **`header`**: one row, in plain text. It holds the account id, the grant id and its check secret,
  key material, timing fields and the count of queued forms; no API response and no name:
  - `v`, `grantId`, `checkSecret`, `userId`, `rpId`, `chunksBuild` (§3.6);
  - `unlockMethod`, `boundCredentialId?`, `prfSalt?`, `pinSalt?`, `pbkdf2Iterations?`;
  - `wrappedPrivateKey`, `wrapIv`, `publicKeyJwk`;
  - `lastContactServerAt`, `lastContactDeviceAt`, `expiresAt`, `highWaterDeviceAt`, `expired`;
  - `idleMinutes`, `failedPinAttempts`, `pinRetryNotBefore`;
  - `queueCount`.
- **`records`**: key → envelope `{ v: 1, build, epk, iv, ct }`, where `build` is the
  `VITE_APP_BUILD` that wrote it. The keys are:
  - `me` (the MeDto);
  - `query:<queryHash>` (one dehydrated allow-listed query each, §3.6);
  - `queue:<uuid>` (one queued form each);
  - `draft:<kind>` (a form left open at a lock; never sent, deleted when the form is sent or
    dismissed).

**Hybrid encryption, so the online app keeps the copy fresh without asking for an unlock.** Most
online opens resume through the cookie with no ceremony. If writing needed the unlock, the copy
would be refreshed only on the opens where the person unlocks it, and never by those resumes.
- The copy key is an ECDH P-256 pair. Its private half is wrapped (`pkcs8`, AES-GCM-256) under the
  KEK from PRF or the PIN.
- **Writing needs only the public half.** For each write:
  1. generate an ephemeral ECDH pair;
  2. `key = HKDF-SHA256(ECDH(ephemeral, copyPublic), info = 'ecms-offline-rec-v1|' + recordKey)`;
  3. AES-GCM-256 with a fresh 96-bit IV and AAD `ecms-offline:v1:<grantId>:<recordKey>`.

  The AAD mirrors platform-crypto's mandatory context (`docs/02-architecture/platform-crypto.md:37-46`),
  so a record cannot be moved to another key, grant or account.
- **Reading needs the private half**, held as a non-extractable `CryptoKey` in memory while
  unlocked.
- Everything is WebCrypto, which Node 22 also has. The round-trip specs therefore run in the
  node-only test suite (`apps/web/vitest.config.ts:1-16`).

**Never stored:**
- the access token, or anything else token-like (the refresh cookie is unreadable anyway);
- the PRF output, the PIN, the KEK;
- a server challenge;
- any API response in plain text.

**Eviction.** `persist()` is asked for at enrolment and at each launch (`start.ts`, §3.1); the
Security section shows the result (`security.persisted` or `security.notPersisted`). A browser
evicts an origin's storage whole, so an evicted copy leaves nothing on the phone to notice it by;
the server's grant list notices it instead. When the Security section's `GET /auth/offline/grants` holds a grant marked
`current` and this phone holds no header, the section shows `evicted` and offers to turn offline
use on again, which first revokes that grant as `turnOff` does. The copy's queued forms are lost
with it (§4).

### 3.6 What the copy holds, and what it never holds

**Allow-list.** Each entry is an exact key predicate, never a prefix; the persister checks the
signed-in `me`; a spec pins the registered set. Entries 1–2 are the platform's
(`platform/offline/allow-list.ts`); entries 3–6 are registered by HR (`apps/web/src/modules/hr/offline.ts`, §3.1).

| # | Query key | Endpoint | Why it is own data |
|---|---|---|---|
| 1 | `me` record (Redux session state, not a query) | `GET /auth/me` | The caller's own account; drives the shell and the offline `<Can>` gates, which are UX only |
| 2 | `['me','applications']` | `GET /platform/me/applications` | Own by construction; without it the Sidebar shows an error (`apps/web/src/platform/layout/Sidebar.tsx:902,910`) |
| 3 | `['hr','employees','me','summary']` | `GET /hr/employees/me/summary` | Deliberately narrow: no national ID, contact or salary (`apps/api/src/modules/hr/employee-management/employees/employee.controller.ts:291-303`) |
| 4 | `['hr','attendanceEmployeePeriod','list',{from,to,me:1}]` and `['hr','attendanceEmployeeSummary','list',{from,to,me:1}]` | `/hr/attendance/days/me/period`, `/days/me/summary` | Only the `me: 1` variants (the HR variants share the prefix and must never match), only the current and previous Cairo month (`apps/web/src/modules/hr/attendance/api/attendance-queries.ts:198,219`) |
| 5 | `['hr','attendanceMyRegularizations','list',{page:1,pageSize:25}]` | `/hr/attendance/regularizations/me` | The controller drops every employee filter (`apps/api/src/modules/hr/attendance/regularizations/regularization.controller.ts:50-58`) |
| 6 | `['hr','leave','balances',<employeeId>,'current']` when `employeeId === me.employeeId`, and `['hr','leaveTypes','list',{}]` | `/hr/employees/:id/leave-balances`, `/hr/leave-types` | Own balances; the types are a catalog needed to label them (`apps/web/src/modules/hr/leave-management/api/leave-queries.ts:22,64`) |

**Persisting** (`persist.ts`) uses TanStack's own `dehydrate`/`hydrate` from
`@tanstack/react-query` 5.101.2 on the one `QueryClient` (ADR-013: TanStack Query is the only cache
of server state). `@tanstack/query-persist-client-core` is not used: its persister writes the whole
serialized cache through a storage interface and restores it at start-up, while here each key is
its own record, encrypted to the public key, stamped with its build, and restored only after an
unlock. What is left to write by hand is one cache subscription with a 2-s debounce and the build
check.
- **Writing.** On a `queryCache` success for an allow-listed key, wait 2 s, then dehydrate that one
  query (`shouldDehydrateQuery: (q) => q.queryHash === hash && isAllowed(q.queryKey, me) && q.state.status === 'success'`)
  and write its `query:<queryHash>` record, stamped with the running build. Because each key is
  its own record, a cache emptied at sign-in (`LoginPage.finish` calls `queryClient.clear()`,
  `LoginPage.tsx:56`) never overwrites a key it has not fetched again. `me` is written at every
  bootstrap and sign-in, stamped the same way. When a prefetch finishes, records whose key is no
  longer allowed (a month that has left the window) are deleted.
- **Reading.** After an unlock, each record whose `build` matches the running build is hydrated.
  A record from another build is not: offline the running build is the cached shell, which sw.js
  re-caches at every successful online navigation, signed in or not (`sw.js:67-83`), so it can be
  newer than the record. A page whose record was not hydrated shows `notSaved` in place of that
  data until an online open with a session rewrites it. If `me` itself is from another build, the
  unlock screen shows `afterUpdate` and stays locked.

**Keeping it fresh.** After each move to `signedIn` with a copy, and at most every 15 minutes
while online and visible (`start.ts`, §3.1), `prefetch.ts` runs every registered prefetch. That
includes both months via `periodRange('thisMonth')` and `periodRange('lastMonth')`
(`apps/web/src/modules/hr/attendance/components/period.ts:70-80`), so the copy holds pages the
person did not open that day. `thisMonth` ends **today**, so its key changes daily. Offline, My
Attendance therefore offers only the periods present in the cache, under their cached keys.

**Offline routes:** `/` (the platform's), and `/attendance`, `/attendance/me`, `/leave`,
`/employees/me` (registered by HR). Every other route renders `OfflineRouteBlocked`
(`pageNeedsConnection`), never a spinner or a reload. What each page shows offline:
- `/employees/me` shows the summary card and `profileNeedsConnection`.
- `/leave` shows the balances. Its request list is not cached, because that list is scoped by
  `leave.view` and a manager's holds other people
  (`apps/api/src/modules/hr/leave-management/leave-requests/leave-request.controller.ts:60-68`).
  The request button is disabled, with `leaveNeedsConnection` under it.
- The home page shows the punch card's offline notice (§3.10).

**When it was last updated.** Each offline page passes the keys it draws to `LastUpdated`, which
shows the oldest of their `dataUpdatedAt` as `lastUpdated` («آخر تحديث الساعة …»), with the day
added when it is not today. When that time is more than 24 hours old, the line turns amber and adds
`stale`. My Attendance adds `attendanceNote` under it on every offline view. This amber is about
the age of the data; the expiry warning of §3.9 is a separate notice.

**Never in the copy**, each excluded by the allow-list spec:
- the full profile `GET /hr/employees/me`: masked national ID, addresses, religion, and salary for
  `employee.viewCompensation` holders (`apps/api/src/modules/hr/employee-management/employees/employee.mapper.ts:55-90`);
- payslips, loans and adjustments (money, §8 Q3);
- medical data, performance reviews, the ID card, sealed values, and every `gcTime: 0` query
  (ADR-034 decision 5: nothing caches a revealed value, and its queries run at `gcTime: 0`);
- notifications: approver notices name other employees
  (`apps/api/src/modules/hr/leave-management/leave-requests/leave-request.service.ts:741-751`);
- the My Leave request list;
- account security;
- the phone check-in status;
- the photo (initials offline in v1; the server sends it `no-store` so a replaced photo never
  outlives the change);
- the IT car list (§8 Q4);
- every screen that is not self-service.

**Chunks** (`warm-chunks.ts`) are warmed after enrolment and, from `start.ts` (§3.1), at every
online load whose build differs from `header.chunksBuild`, signed in or not, once
`navigator.serviceWorker.controller` is set:
- it calls every registered route's `load()` (§3.1);
- it fetches the document's own script and `modulepreload` URLs.

`header.chunksBuild` is set when every fetch has answered. The existing `cacheFirstAsset` keeps
them. **sw.js is not changed.** A drop before the warm finishes leaves the new build's offline
routes uncached; such a route shows `pageNotSaved` (§3.8), never a reload.

**Size.** Estimated at a few dozen kilobytes per record (two months of attendance days are about 62
rows), well under 0.5 MB in all; slice S0 measures it on real data.

**Load.** The prefetch makes the same nine GETs the offline pages make when opened, at most once
per 15 minutes per enrolled phone while the app is visible. Add one renew per online open with a
session and one check per reconnect. A phone that is not enrolled makes no new request.

### 3.7 The send queue

It is named the **send queue** in code and «بانتظار الإرسال» on screen, because "outbox" already
means ADR-008's server-side event tier (`docs/03-decisions/ADR-008-event-bus.md:17`).

**The rule for a kind** (ADR-042). A kind may join the queue only when all five hold:
1. the subject is the caller's own and they file it themselves;
2. it involves no money and no approval or decision;
3. it means something without an immediate server answer;
4. the server is idempotent on a client-generated id with a unique index, and answers a repeat
   with the existing record before any rule;
5. the server stamps its own time.

**v1: one kind, `attendanceRegularization`, self-service only.** It has no date window, balance or
freeze check at create (`regularization.service.ts:81-118`). It is the manager- and HR-approved
substitute for a missed check-in, never an offline check-in. Rule 1 is enforced, not only stated:
- the kind's body schema is `CreateAttendanceRegularizationSchema` without `employeeId`;
- the dialog queues only when it has no `employeeId`. HR's direct edit (D7) names another employee
  and is approved in the same call (`regularization.service.ts:154-162`), so it is a decision: it
  fails at once offline, like every other mutation;
- the contract refuses `clientRequestId` together with `employeeId` (§3.12), so a direct edit can
  never be replayed.

Not queued:
- **Leave.** A request held up to 72 hours can cross the 3-day notice or the backdating limit
  before it reaches the server, and only HR filing on someone's behalf may override those soft
  rules (decision L8 of [leave-management-design](./leave-management-design.md)), so the employee
  could not put it right. The form also needs the eligibility preflight, which is an online answer,
  and a resend after a lost reply would be refused as overlapping the request it created (422).
- The IT vehicle check: §8 Q4.

**An item** is a `queue:<id>` record, encrypted like every record:
- `id` is a UUID v4 and **is** the `clientRequestId`;
- `kind`, `userId`;
- `createdAtDevice`, a claim shown only to the person;
- `body`, already parsed by the kind's schema;
- `state`, `attempts`, `lastError {code, message}`.

Adding an item needs only the public key. The plain text of items added in this page session stays
in memory, so they can be sent without an unlock.

**Filling one.** `RegularizationDialog.tsx` keeps one form.
- In self-service mode it generates the `clientRequestId` when it opens, online too. The id is kept
  across network retries and replaced after an edit or a definitive 4xx, the IT precedent
  (`apps/web/src/modules/it/lib/vehicle-check-form.ts:228`).
- When not online, it queues the form and confirms with `queue.saved`.
- It warns, without blocking, when the cached list already holds a pending request for that day
  (`queue.sameDay`).
- Queued items appear in My Attendance's regularization table as their own rows, marked with
  their state (`queue.waiting` and the others below), never with the existing «قُدّم» (submitted)
  status. `RegularizationsTable` gains an optional `queued` prop (each item's id, date, state and
  `createdAtDevice`), drawn after `rows`. Only `MyAttendancePage.tsx` passes it, from
  `send-queue/queue.ts`'s `useQueuedItems('attendanceRegularization')`; HR's queue page and the
  employee tab pass nothing, so they never show the HR user's own queue.
- While open in self-service mode it registers `onBeforeLock` (§3.4) to save its form with
  `queue.ts`'s `saveDraft(kind, values)`, and on opening it restores `takeDraft(kind)`.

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
| 201, or 200 for a repeat of the same id | removed; the attendance queries are invalidated | `queue.sent` |
| 400 / 404 / 409 / 422 | `refused`, never retried by itself | `queue.refused`, with `queue.editResend` (a new id) and `queue.delete` |
| 403 | `refused` | `queue.forbidden` |
| 401 | kept; handed to the reconnect flow | `queue.awaitingSignIn` |
| network, 5xx, 408, 429 | kept; backs off with the same id | `queue.waiting` |

**Unlock to send.** After a reload or a password sign-in, the queue is encrypted. With a live
session and items waiting, `OfflineBanner` (in `AppShell.tsx` and `PhoneShell.tsx`, so on `/` after
a sign-in too) shows `queue.unlockToSend`, online as well, and opens `PendingSendsSheet`. The sheet
runs the copy's own unlock: the bound-credential `get()` of `prf.ts` (S4) or `PinPad` (S3b). Then
`copy.ts`'s `unwrapKey(kek)` puts the key in memory without changing the status, and
`runQueue()` sends.

**`PendingSendsSheet`** (`send-queue/PendingSendsSheet.tsx`) opens from the banner's `queue.chip`
or `queue.unlockToSend`. It lists the items, each with its date and state (`queue.waiting`,
`queue.awaitingSignIn`, `queue.refused` with the server's message, `queue.forbidden`), and offers
`queue.editResend` and `queue.delete` on a refused one. `queue.editResend` goes to the kind's
`editPath` (§3.1); HR's is `/attendance/me?resend=<id>`, where My Attendance opens
`RegularizationDialog` on the item's body with a new id.

### 3.8 Reconnect, revocation and wipe

**Connectivity** (`apps/web/src/platform/offline/connectivity.ts`, S1) is a pure state machine
with three states. `offline` means the browser reports no network. `unreachable` means it reports
one, but requests fail (a `TypeError`, or a gateway's HTML page read as a `SyntaxError`) or
`/health/live` does not answer. `online` is neither. The two are «not online» alike and are treated the same everywhere; the distinction only
decides when to probe.
- **Its interface** is a module store, like `apps/web/src/platform/realtime/realtime-status.ts`:
  `connectivity.subscribe`, `getSnapshot` and `getServerSnapshot` for `useSyncExternalStore`;
  `useConnectivity()`; `isOnline()`; and `startConnectivity()`, called once from `main.tsx`, which
  adds the window listeners, the probe and the `onlineManager` listener.
- **Inputs:**
  - the window's `online` and `offline` events, and `navigator.onLine` for the initial state;
  - request outcomes. The api client stays free of store imports: `setOnRequestOutcome(handler)`,
    registered in `main.tsx` like `setOnAuthLost` (`api-client.ts`), reports `reached: false` for
    a `TypeError` or a `SyntaxError` and `reached: true` for any parsed answer, error codes
    included;
  - the probe (below).
- **The probe** is a `GET` of `healthLiveUrl()` (`api-client.ts`): `VITE_API_BASE_URL` with its
  trailing `/api/v1` removed, plus `/health/live`. So `/ecms/api/v1` probes `/ecms/health/live`,
  `/api/v1` probes `/health/live`, and the dev default probes the API's own port. The API serves
  that path at the root and under `BASE_PATH` (`apps/api/src/app.ts:197-212`), and sw.js never
  intercepts it. It is sent without the api client, with no cookie and `cache: 'no-store'`. Any
  2xx is an answer; anything else, or nothing within 10 s, is none. It runs at once on entering
  `unreachable`, every 30 s while not online and the page is visible, and when the page becomes
  visible.
- **Transitions.** The initial state is `online` when `navigator.onLine` is true, `offline`
  otherwise. One failed request is enough to leave `online`, and one answer to return to it.
  `connectivity.spec.ts` pins every row:

  | Input | From `online` | From `unreachable` | From `offline` |
  |---|---|---|---|
  | The browser reports no network (`offline`, or `navigator.onLine` false when re-read on `visibilitychange`) | `offline` | `offline` | `offline` |
  | The browser reports a network (`online`, or `navigator.onLine` true when re-read) | `online` | `unreachable` | `online` |
  | A request answered, or a probe got a 2xx | `online` | `online` | `online` |
  | A request failed (`TypeError`, `SyntaxError`), or a probe got no answer | `unreachable` | `unreachable` | `offline` |

- **It drives** TanStack's `onlineManager.setEventListener` (from S1), so queries pause on the data
  instead of failing. That also covers a page opened already offline, which receives no `offline`
  event. The session bootstrap query runs with `networkMode: 'always'`: it handles a missing
  network itself (`refreshAtBootstrap` ends `unavailable`), so a page opened offline is never left
  paused at `unknown` behind a blank `RequireAuth`.
- **It replaces toasts.** The query cache's error toast is skipped while `onlineManager.isOnline()`
  is false; one banner says it instead (`OfflineBanner`, in `AppShell.tsx` and `PhoneShell.tsx`).
- **No reload offline.** `reloadIntoNewBuild()` (`stale-build.ts`) refuses while not online,
  before its cooldown is consulted. The one top-level `ErrorBoundary` (`main.tsx:65-67`), which
  sees every lazy import, each module's route bundle included, then shows `pageNotSaved` full
  screen in place of the updating notice. That screen offers `common.backHome`, which goes to `/`
  in place (a history entry and a reset of the boundary, never a load, because a load offline
  ends on `/login`); the phone's back gesture also resets it. Once connectivity is `online` it
  reloads, because React keeps a failed lazy import for the life of the page. A boundary with a
  fallback of its own keeps it.
- **The `OFFLINE` message.** With `networkMode: 'always'`, a mutation sent while not online rejects
  with the fetch `TypeError`. `errors.ts` words a `TypeError` as `OFFLINE` while `navigator.onLine`
  is false, and as today's `NETWORK` otherwise (`errors.ts:443`). The words are
  `actionNeedsConnection`'s, held in `errors.ts`'s own `FRIENDLY` table, because the global toast
  runs outside React (§3.14).

**Refresh is serialized across tabs.** `refreshOnce` runs inside
`navigator.locks.request('ecms-auth-refresh')`. The cookie jar is shared, so a waiting tab sends
the cookie already rotated and gets its own token: no parallel rotations, so no reuse revocation
from them, in browsers with Web Locks; elsewhere the per-tab single flight stays (the offline mode
itself requires Web Locks, §3.2). A lock the browser refuses answers `unavailable` and sends
nothing. It is in `api-client.ts` for every user, made with this design (S1, §7).

**A lost reply still reads as reuse.** If a rotated token's reply is lost (the request reached the
server, the answer did not come back), the phone keeps the old cookie, and its next refresh is
answered as reuse: the session is revoked and a SECURITY alert is raised, as today
(`auth.service.ts:800-833`, which has no grace window). The reconnect sequence refreshes once, under
the lock. Because `refresh-reuse` does not revoke the grant (below), such a loss costs a sign-in,
never the copy or the queue.

**The sequence.** It runs once across tabs, under `navigator.locks.request('ecms-offline-reconnect')`,
with the outcome broadcast. It runs at every app open with a copy or a pending wipe report, on
returning to `online`, and on a successful sign-in.

**At an app open, App's bootstrap is step 1** (S3a). Its query is enabled only once step 0 has
settled. On `null`, App drops any token the renewal left (`setAccessToken(null)`): a renewal whose
`GET /auth/me` then failed also returns `null` (`api.ts:162-169`). With a copy, the status becomes
`locked` when not online, and step 2 runs otherwise. Without a copy, `null` is today's `signedOut`.
While a report holding `signOut` is pending, the bootstrap does not run at all: the status is
`signedOut` (the copy is already gone), and step 0 is tried again at the next trigger. The previous
person's session is therefore never resumed, whatever step 0's own refresh answered.

0. **A wipe the phone made itself is reported first.** Every wipe decided on the phone without the
   server (a sign-out while not online, the PIN limit, an open more than 7 days after expiry) leaves
   `localStorage['ecms.offlineWipeReport'] = {grantId, checkSecret, signOut}`; it holds nothing
   personal.
   - Send `POST /auth/offline/check { grantId, checkSecret, wiped: true }`.
   - For a sign-out only, refresh with `presence: false` (a renewal that does not count as the
     person's activity, ADR-039 decision 6), and if renewed, `POST /auth/logout`, which revokes the
     session and clears the cookie. At an app open this runs before the bootstrap, so the next
     person on a shared phone is never resumed into the previous session.
   - A successful sign-in first drops the `signOut` half: the new sign-in replaced the cookie, so
     refreshing and logging out would end the new person's session.
   - The marker is cleared once the check has answered and the `signOut` half, if any, has answered
     or been dropped.
1. **Refresh.**
   - `renewed`: `GET /auth/me`, then `POST /auth/offline/grants/:id/renew`, then go to 3. A
     `me.id` other than `header.userId` is an account switch (below), never a resume.
   - `unavailable`: `offline` stays as it is; `locked` stays while not online, and otherwise goes
     to 2.
   - Refused (any code): go to 2. **No wipe is ever decided from a refresh code** (§2, «Why a
     session ended»).
2. **The grant check** is `POST /auth/offline/check { grantId, checkSecret }`. It is anonymous,
   needs no session, and runs before any unlock is offered online. A thief who brings the phone
   online after the person or an administrator revoked its grant therefore meets the wipe before
   any unlock is offered; a phone not yet reported lost answers `keep`, and its unlock factor stays
   the gate (§4).
   - `wipe`: go to 4.
   - `keep`: `expired` and `permissionsChanged` are applied at once (the reads are deleted, the
     wraps and the queue kept; §3.9). Then `locked` becomes `signedOut` (the sign-in page, with the
     copy, §3.4); `signedOut` stays; `offline` stays, with a bottom sheet when the reads are still
     there. The sheet shows `reconnect.signIn` with [`reconnect.passkey`] (the one touch of §3.4)
     [`reconnect.password`] [`reconnect.later`].
     «لاحقًا» (Later) keeps the open copy readable; queued items show `queue.awaitingSignIn`, and the
     72 hours are not renewed until a sign-in.
   - No answer (network, 5xx): `locked` when not online, `signedOut` otherwise, and the check runs
     again at the next trigger.
3. **Status known** (from renew, or from check followed by a sign-in), acted on in this order:
   - a. `wipe`: go to 4.
   - b. `expired`: the reads were already deleted on the phone (§3.9); clear `header.expired` and
     rebuild them from fresh `/auth/me` and the prefetch.
   - c. `permissionsChanged`: send the queue (`runQueue()`, the seam S4 registers, §7; the server
     re-authorizes each item, `apps/api/src/platform/rbac/rbac.middleware.ts:25`), then delete `me`
     and the query records, then rebuild them from fresh `/auth/me` and the prefetch.
   - d. Otherwise: status `signedIn`, `onlineManager` online, realtime keys marked stale (ADR-029),
     send the queue (`runQueue()`), prefetch.
4. **Wipe.**
   - If this page holds a live session **and** the copy key, send the queue first (`runQueue()`).
     Only a wipe that leaves this phone's session live can find both: the setting turned off, the
     bound passkey removed, or the grant replaced by a newer phone's. Every other wipe also revokes
     the sessions.
   - Then show the reason screen (`wipe.closed`, or `wipe.accountStopped` when the answer's reason
     is `accountStopped`), with `wipe.discarded` and the count when forms were discarded (S4), never
     their content.
   - Then call `wipeDeviceCopy()` and go to `/login`. The reason screen has already said why, so
     the sign-in page reads no new reason.

**The server's answer** (`offline-grant.service.ts` `status(grant, user)`, shared by check and
renew), checked in this order:

| Condition | Answer | `reason` |
|---|---|---|
| Grant unknown, purged, or secret wrong | `wipe` | `closed` (the same shape as a revoked grant; not an oracle) |
| Account not active (computed live; a deleted account counts as not active) | `wipe`, and the grant is revoked (`user-not-active`) | `accountStopped` |
| Grant revoked | `wipe` | `closed` |
| `auth.offline.enabled` off | `wipe`, and the grant is revoked (`offline-disabled`) | `closed` |
| Server now > `expiresAt` | `keep`, `expired: true` | — |
| The user's `permissionVersion` ≠ the grant's | `keep`, `permissionsChanged: true` | — |
| Otherwise | `keep` | — |

The account is checked before the grant's own revocation, so a suspended employee is told
`accountStopped` whichever hook revoked the grant first. `permissionVersion` is bumped by
`rbac.service.ts` `invalidateUser` (`apps/api/src/platform/rbac/rbac.service.ts:1285-1288`) on every
change to the person's roles, a role's permissions, or their delegated grants.

The check **never** moves `lastContactAt` or `expiresAt`: only an authenticated renew does, so
bringing a phone online without signing in extends nothing.

**What revokes a grant.** Each revocation is audited as `offlineGrantRevoked` with the recorded
reason. A revoked grant is never revived, so the first revocation's reason stays. Every hook records
the reason its caller already passes (the session's `revokedReason`, or the reason
`passkeyStore.removeAllForUser` is given; `removeOne`, whose caller gives none, records
`passkey-removed`), so no mapping table exists, and `admin-password-reset`, which removes passkeys
and then sessions (`apps/api/src/platform/users/user.controller.ts:102-103`), is recorded the same
whichever hook runs first. The phone is never told the recorded reason; it is told only `closed` or
`accountStopped` (above).

| Trigger | Where | Recorded reason |
|---|---|---|
| Sign-out on this phone: the Topbar, or «Sign out now» in the inactivity warning | `revokeSession` hook, for the grant linked to the session | `logout` |
| The person removes another phone's copy, or its session | `DELETE /auth/offline/grants/:id`, which then also revokes that phone's linked session; `DELETE /auth/sessions/:id` through the hook | `user-revoked` |
| The person turns offline use off on this phone | `DELETE /auth/offline/grants/:id` of the caller's current grant: the grant only | `user-revoked` |
| Password changed on another device | `changePassword`: every grant except the one linked to `ctx.sessionId` (`auth.service.ts:959-981`) | `password-changed` |
| Suspend, archive, exit (`UserStatusChanged`, `auth.service.ts:1126-1135`); refresh finding the account inactive | `revokeAllSessionsForUser` hook, `revokeSession` hook | the reason passed: `user-suspended`, `user-archived`, …, `user-not-active` |
| Delete (`UserDeleted`) | the `passkeyStore` removal hook, which the existing handler already reaches (`auth.service.ts:1153-1156`), for a fingerprint grant; `status()` at the next contact for a PIN grant (the account is not active) | `user-deleted`, or `user-not-active` |
| Admin password reset, TOTP reset, TOTP required, force logout (`user.controller.ts:95-147`) | `revokeAllSessionsForUser` hook — every grant of the user, including those whose session already closed | the reason passed: `admin-password-reset`, `admin-totp-reset`, `admin-totp-required`, `admin-force-logout` |
| The bound passkey removed: by the person, or by ADR-035 §8's bulk removals | `passkeyStore` removal hook | `passkey-removed`, or the bulk removal's reason |
| A fourth active grant | `issue` | `replaced` |
| The phone reports its own wipe | `check { wiped: true }`; on a grant already revoked it changes nothing | `wiped-on-device` |
| The setting turned off | `status()`, at the grant's next contact | `offline-disabled` |
| Inactivity (`idle-timeout`: the server's rule; `idle-timeout-client`: the browser's countdown, `logout { idle: true }`) and the stolen-cookie signal (`refresh-reuse`) | **nothing**: the session closes and the grant stays (§8 Q1, approved) | — |

**Wipe** (`wipe.ts`, `wipeDeviceCopy()`):
- Delete the `ecms-offline` database (`deleteDatabase` in `idb.ts`). If the delete is blocked,
  broadcast `wipe` so the other tabs close their connections, then retry.
- Drop the in-memory key and call `queryClient.clear()`.
- Remove the `localStorage` keys that name the account: `ecms.nav.recent.<userId>`,
  `ecms.passkeyOffer.<userId>`, `ecms.offlineOffer.<userId>`, and `ecms.session.lastActivityAt`.
- When the wipe was decided on the phone, write the wipe report of step 0.
- **Never** touch `ecms-attendance`, the service-worker caches, `ecms.theme` or `ecms.locale`.
  Active-branch and filter memories hold no personal data and stay.

It is called from:
- the deliberate sign-out, `useSignOut` (§3.4: the Topbar, and «Sign out now» in the inactivity
  warning), when this phone's copy is the signed-in account's (`header.userId === me.id`): online
  after `logoutRequest`; not online after the `signOutOffline` confirmation
  (`SignOutOfflineDialog.tsx`, the hook's `confirmation`), leaving the wipe report. Any other
  sign-out, a portal account's included (no portal account is eligible, §3.2), is today's and
  touches no copy;
- a `wipe` answer;
- the PIN limit, leaving the wipe report;
- an open more than 7 days after expiry (§3.9), leaving the wipe report;
- turning offline use off;
- an account switch.

It is **not** called from `IdleSessionGuard`'s countdown or from `onAuthLost`: `onAuthLost` keeps
clearing memory and, with a copy, starts the sequence.

**One copy per phone.** When `LoginPage.finish` (`LoginPage.tsx:51-58`) finds
`me.id !== header.userId`, it shows `switchAccount` (with `wipe.unsentWarning` when forms wait, S4)
before dispatching `signedIn`.
- Cancel logs out the new session (`logoutRequest()`).
- Confirm sends `check { wiped: true }`, then wipes.

A different account never inherits the copy, the queue or the grant.

**A lost phone.**
- The employee: the Security section lists `security.devices` with label, `security.enabledAt`,
  `security.lastContact` and `security.until`, each with `security.revoke`. The session list alone
  is not enough: a phone whose session closed for inactivity has dropped out of it
  (`auth.service.ts:306-325`).
- An administrator: force-logout (`user.manageSessions`) revokes every grant.
- Revocation reaches the phone at its next contact. A thief who keeps it offline keeps what the
  unlock factor opens until the 72-hour limit (§3.9, §4).

### 3.9 The 72-hour cap and the phone's clock

**The anchor.** Each authenticated renew sets `expiresAt = server now + 72 h`. Each answer (renew
or check) gives `serverTime`, stored as `lastContactServerAt` with the phone's `Date.now()` as
`lastContactDeviceAt`.

**On the phone** (`clock.ts`, pure, tested by table):
- `effectiveServerNow = lastContactServerAt + (Date.now() − lastContactDeviceAt)`. A clock that
  was already wrong at the last contact cancels out: both terms read the same clock.
- **Expired** when `effectiveServerNow ≥ expiresAt`.
- **Clock suspect** when `Date.now() < highWaterDeviceAt − 5 min` or
  `Date.now() < lastContactDeviceAt − 5 min`. Offline unlock is then refused with `clock`. Nothing
  is deleted, because the person may be innocent. `idle-session.ts:58-73` is the precedent for not
  trusting a clock that jumped (it clamps a future activity time).
- `highWaterDeviceAt` is the largest device time seen. It is updated at each unlock, every 60 s
  while unlocked, on lock and on `visibilitychange`.
- The rules are checked at boot, at unlock, every 60 s while unlocked, and on `visibilitychange`.

**Announced.**
- Always: `unlock.until` on the unlock screen and the banner.
- In the last 24 hours: amber, `expiry.soon`.
- In the last 6 hours: red; `expiry.last`, with the count, when forms wait (S4), and `expiry.soon`
  otherwise.

**At expiry:**
- lock;
- delete `me` and the query records;
- set `header.expired`;
- **keep the key wraps and the queue**, so the same person's forms still go after their next
  online sign-in;
- show `expiry.ended`.

Offline unlock is refused from then on. If the phone opens more than 7 days after `expiresAt`, the
whole copy is wiped, leaving the wipe report of §3.8 step 0. The server purges a grant 30 days after
its expiry or revocation.

**What cannot be prevented offline.** The rules catch a clock moved back by more than 5 minutes
while the app runs. They cannot catch a clock set back while the app is closed, to just after
`highWaterDeviceAt`. Repeated before each open, that counts the 72 hours in time the copy is open,
not in calendar time, until the phone next reaches the server. No browser offers a clock the person
cannot set; this is also why the check-in stays online. What bounds the damage:
- the copy holds only the person's own data;
- every open needs the person's unlock factor;
- the server enforces its own clock at the next contact, and a revoked grant is wiped then.

§8 Q5 puts this residual to the owner.

### 3.10 Never offline

| Action | How it is kept online |
|---|---|
| The phone check-in | It needs a server challenge bound to the session and purpose, the WebAuthn assertion and the device signature (`apps/api/src/modules/hr/attendance/mobile/mobile-punch.service.ts:633-693`). It never goes through the queue: a spec forbids `apps/web/src/modules/hr/attendance/mobile/**` from importing `platform/offline/send-queue`. Offline, the card (`apps/web/src/modules/hr/attendance/mobile/components/MobilePunchCard.tsx`, drawn by `MobilePunchCardView.tsx`) shows `punch` (S1) and, from S4, `punchRegularize`, which opens the queueable regularization. |
| Approvals and decisions, HR's direct regularization edit among them; anything with money (loans, adjustments, payroll, fuel and Fleet money, purchase requests, gold); the captain's stops; the security routes; leave requests; IT tickets; cancellations | `defaultOptions.mutations.networkMode = 'always'` in `apps/web/src/shared/lib/query-client.ts` (ADR-043): offline they fail at once with `actionNeedsConnection` and are never replayed. The kind registry is closed: `send-queue/kinds.spec.ts` pins the registered kinds to `['attendanceRegularization']`, so a new kind needs an edit to the spec and a review against the rule of §3.7. |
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
| `POST` | `/offline/grants` | session | Issue. Refused unless eligible (§3.2). A `passkey` method needs `boundCredentialId` among the caller's passkeys. Beyond three active grants the oldest is `replaced`. Returns `checkSecret` once. |
| `POST` | `/offline/grants/:id/renew` | session, own grant, and its secret | Body `{ checkSecret }`, so only the phone that holds the grant renews it. `status()` first. On `keep`: `lastContactAt = now`, `expiresAt = now + 72 h`, `permissionVersion = current`, `sessionId = ctx.sessionId`. A revoked grant is never revived. |
| `GET` | `/offline/grants` | session | Own active grants, with `current` marking the caller's session's grant |
| `DELETE` | `/offline/grants/:id` | session, own grant | Revoke (`user-revoked`). When the grant is not the caller's current one, also revoke its linked live session. |
| `POST` | `/offline/check` | public, secret-bearing | `status()`, and `wiped` (revoke as `wiped-on-device`). Moves nothing. |

**Logout.** `POST /auth/logout` takes an optional body `{ idle: true }` (`LogoutSchema`), which the
`logout` controller reads (`auth.controller.ts:158-162` reads no body today). With it,
`authService.logout` revokes the session as `idle-timeout-client` and records a `sessionRevoked`
audit row with that reason, instead of `logout`. It is the server's inactivity rule reached first in
the browser, recorded as the browser's claim rather than as the server's own `idle-timeout`. Only
the countdown sends it (§3.4). Without a body, today's behaviour is unchanged. The marker can only
spare a grant: a deliberate sign-out wipes the copy on the phone itself, whatever the server
records.

**Rate limits**, in the shape of the existing auth routes (`auth.routes.ts:60-74`):
- issue: 10 per 5 minutes per access token, keyed on the hashed bearer header before
  `authenticate`, as the passkey registration routes are (`auth.routes.ts:133-137,252-266`), under
  the `env.AUTH_RATE_LIMIT_PER_IP` ceiling;
- renew: 20 per 5 minutes, keyed and capped the same way;
- check: 30 per grant per 5 minutes, keyed on the hashed `grantId` of the body, under the
  `env.AUTH_REFRESH_RATE_LIMIT_PER_IP` ceiling, the one renewals use, because a whole office
  reconnects at once.

**Hooks** (each records the reason its caller passes, §3.8):
- `auth.service.ts` `revokeSession` (281-287): for any reason but `idle-timeout`,
  `idle-timeout-client` and `refresh-reuse`, revoke the grant linked to that session.
- `revokeAllSessionsForUser` (289-305): revoke every grant of the user, so admin and status paths
  are covered even for a phone whose session already closed.
- `changePassword` (959-981): revoke every grant except the current session's.
- `passkeyStore` removal. `removeOne(id)` keeps its signature (so `passkey.service.spec.ts`'s fake
  store is unchanged) but deletes with `findOneAndDelete`, which hands back the row: the grants
  whose `boundCredentialId` is its `credentialId` (the WebAuthn id, not the Mongo `_id`) are
  revoked as `passkey-removed`. `removeAllForUser(userId, reason)` revokes every grant of the user
  that is bound to a passkey, with the reason it is given.
- `passkey.service.ts` registration options gain `extensions: { prf: {} }`. Verification still reads
  no extension results (`webauthn-shared.ts:83-126`). Sign-in options are unchanged.
- `buildMe` (`auth.service.ts:1063-1093`) fills `offlineEnabled`.

**Dependency direction.** `offline-grant.service.ts` imports its model, `PasskeyModel` (to check
`boundCredentialId`), and the user and settings lookups; it imports nothing from `auth.service.ts`
or `passkey.store.ts`, which call into it. `DELETE /offline/grants/:id` for another phone is
orchestrated by `offline-grant.controller.ts`: `offlineGrantService.revoke`, then
`authService.revokeOwnSession(ctx, grant.sessionId)` (`auth.service.ts:328`), whose hook finds the
grant already revoked.

**Indexes in production.** `autoIndex` is off in production, and the deploy's index sync only
reports unless an operator switches it on (`apps/api/src/infrastructure/database/mongo.ts:143`,
`apps/api/src/infrastructure/config/env.ts:194`). `offline_grants` is therefore built whole, once
per process, before the first issue, by `offlineGrantIndexesReady()` beside the model, as
`passkeyIndexesReady` does for `passkey_credentials` (`passkey.model.ts:58`). That includes the TTL
and `sessionId` indexes.

**Regularization idempotency:**
- `regularization.model.ts`: `clientRequestId: string | null` and a partial unique index
  `ux_clientRequestId` on `{ clientRequestId: 1 }` where it is a string (existing rows have none),
  declared on the model like attendance's other indexes
  (`apps/api/src/modules/hr/attendance/attendance.migration.ts:1-2`). Declared is not built in
  production (above), so `regularizationIndexesReady()` builds that one index by name before the
  first create that carries an id, as
  `apps/api/src/modules/hr/attendance/mobile/mobile-indexes.ts` does for the punch collection's
  index; the index sync keeps reporting the others. It uses that file's `buildDeclaredIndex`,
  which is not exported today: S4 moves it, unchanged, to
  `apps/api/src/shared/base/index-plan.ts` beside `indexBuildPlan` and `indexNameOf`, and exports
  it there for both.
- `regularization.service.ts` `create`: a given `clientRequestId` is looked up **first**, before the
  permission checks and the pending-day guard (rule 4 of §3.7: a repeat is answered before any
  rule).
  - The same filer (`createdBy`) gets 200 with the existing request, whatever was decided since.
  - Anyone else gets 409 `ATTENDANCE_REGULARIZATION_REQUEST_REUSED`.
  - A pending request for the day that the pending-day guard finds carrying the same id is that
    repeat: 200, never 422. This covers a resend that overlaps a first request still running.
  - An E11000 on that index resolves to the existing request.

  This is `vehicle-check.service.ts:112-124`'s pattern. `create` returns `{ doc, replayed }`, and
  the controller answers 200 when `replayed` and 201 (`created`) otherwise. Without an id, today's
  behaviour is unchanged. A direct edit cannot carry an id (§3.12).

**Not changed:**
- refresh and the inactivity rule (ADR-039);
- the token model (ADR-006);
- the server's sign-in passkey ceremony;
- the punch endpoints;
- every approval and money route;
- sw.js and its no-cache serving (`apps/api/src/app-static-cache.spec.ts:34-40`);
- the socket.

### 3.12 Contracts

`packages/contracts/src/platform/auth-offline.ts` (new, exported from the index), every schema
`.strict()`:
- `OFFLINE_MAX_HOURS = 72`.
- `OFFLINE_WIPE_REASONS = ['closed', 'accountStopped']` — what the phone is told; the recorded
  reason stays on the server (§3.8).
- `IssueOfflineGrantSchema` `{ deviceLabel (1–80), unlockMethod, boundCredentialId? }`, refined so
  `passkey` ⇒ `boundCredentialId`.
- `IssuedOfflineGrantDto` `{ grantId, checkSecret, serverTime, expiresAt }`.
- `OfflineCheckSchema` `{ grantId, checkSecret, wiped?: true }`.
- `OfflineRenewSchema` `{ checkSecret }`.
- `OfflineGrantStatusDto` `{ action: 'keep' | 'wipe', reason, serverTime, expiresAt, expired, permissionsChanged }`,
  answered by both check and renew.
- `OfflineGrantDto` `{ id, deviceLabel, unlockMethod, createdAt, lastContactAt, expiresAt, current }`.

Other files:

| File | Change |
|---|---|
| `packages/contracts/src/platform/auth.ts` | `MeDto.offlineEnabled?: boolean` (optional, §3.2); `PasskeyCreationOptionsDto.extensions?: { prf: Record<string, never> }`; `LogoutSchema` `{ idle?: true }` |
| `packages/contracts/src/platform/settings.ts` | `SettingKeys.OfflineEnabled = 'auth.offline.enabled'` |
| `packages/contracts/src/platform/audit.ts` | `AUDIT_ACTIONS` gains `offlineGrantIssued` and `offlineGrantRevoked` (§3.13) |
| `packages/contracts/src/index.ts` | exports `./platform/auth-offline.js` |
| `packages/contracts/src/errors/index.ts` | S2: `AUTH_OFFLINE_DISABLED` (403), `AUTH_OFFLINE_NOT_ELIGIBLE` (403), `AUTH_OFFLINE_CREDENTIAL_UNKNOWN` (422). S4: `ATTENDANCE_REGULARIZATION_REQUEST_REUSED` (409) |
| `packages/contracts/src/modules/hr-attendance.ts` | `CreateAttendanceRegularizationSchema` gains `clientRequestId: z.string().uuid().optional()`, refined so `clientRequestId` and `employeeId` are never sent together. It is `.strict().refine(…)` (`hr-attendance.ts:1339-1352`), so the object before the refinements is exported as `CreateAttendanceRegularizationObject`; the queue kind's schema is `CreateAttendanceRegularizationObject.omit({ employeeId: true })` with the same refinements applied again |

**Deploy.** The API serves the SPA from the same deploy (`apps/api/src/app.ts:279-302`), but during
a rolling deploy, or after a rollback, a page from the new build can still meet an instance on the
old one, whose `.strict()` schema refuses `clientRequestId` with a 400. An online filing then shows
the error and the person files again; a queued item is marked `refused` and offers
`queue.editResend`. The window is short and accepted.

### 3.13 Permissions, settings, audit

- **Permissions.** No new key.
  - The offline grant routes are identity-owned, like notifications: `authenticate`, and the grant
    must belong to `ctx.userId`.
  - The check is public and secret-bearing.
  - Administrators act through the existing force-logout under `user.manageSessions`.
  - ESS gains nothing, so `ess-grants.spec.ts` is unchanged.
  - No page or nav row is added: the new UI sits on the welcome and Security pages, so the
    page-registry and nav counts do not move.
- **Setting.** `auth.offline.enabled`: boolean, default `false` (OM10: it ships off until the phone QA passes), organization scope. It is declared
  in `apps/api/src/platform/auth/auth.settings.ts` beside `auth.passkeys.enabled`, so it shows
  under «الدخول وكلمات المرور». Every setting needs a title and a description in both locales
  (`apps/web/src/modules/system-admin/settings/pages/SettingsPage.spec.tsx:294-309`); §3.14 gives
  them. Two specs pin the declared set: `apps/api/src/platform/settings/settings-inventory.spec.ts`
  (64 settings, the auth keys listed in `EXPECTED.auth`) and `SettingsPage.spec.tsx` (73 keys,
  each with a `SHAPES` entry); S2 moves them to 65 and 74.
  - Off: issue is refused, `offlineEnabled` is false, and every grant answers `wipe` at its next
    contact. A phone still holding a live session and the key sends its queue first.
  - **The passkey switch (ADR-036) does not govern the local unlock of a phone already set up**,
    which is not a sign-in. With passkeys off, a phone can be set up with the PIN only, because
    fingerprint setup needs the passkey endpoints the switch closes (ADR-036 decision 1), and
    [`reconnect.passkey`] is refused by the server, so the password is offered.
- **Audit** (`docs/06-security/security-architecture.md` §5):
  - `offlineGrantIssued`;
  - `offlineGrantRevoked` (recorded reason, actor).

  Each needs a `systemAdmin.users.audit.<action>` label in both locales, because the audit
  screens label every declared action
  (`apps/web/src/modules/system-admin/system-admin-i18n.spec.ts:144-152`,
  `apps/web/src/modules/system-admin/audit/audit-screens.spec.tsx:361-367`); §3.14 gives them. The
  phone's own report of a wipe adds no row of its own: it revokes an active grant as
  `wiped-on-device`, recorded as `offlineGrantRevoked`, and a grant already revoked keeps the
  server's own earlier row. Renewals are not audited; `lastContactAt` on the row is their record.

### 3.14 Strings

Keys go under `platform.offline.*` in `apps/web/src/platform/localization/i18n.ts`, in both
locales, except the rows that name another home. This table is the reviewed draft that the
body cites by key; once a slice lands, `i18n.ts` (and `errors.ts` for `OFFLINE`) holds the strings
and is the copy to change. §7 says which slice adds which keys. The Arabic is formal and passes
`scripts/check-formal-arabic.mjs`. Counts are written as «(…{{count}})» so no plural agreement
is needed.

| Key | ar | en |
|---|---|---|
| `offer.title` | استخدم التطبيق دون إنترنت | Use the app without internet |
| `offer.body` | يمكنك فتح التطبيق على هذا الهاتف ورؤية آخر بياناتك المحفوظة عند انقطاع الإنترنت، لمدة تصل إلى 72 ساعة من آخر دخول لك وأنت متصل. تسجيل الحضور والموافقات وكل ما يتعلق بالمال يحتاج دائمًا إلى اتصال. | Open the app on this phone and see your last saved data when the internet is down, for up to 72 hours after you last signed in while connected. Check-in, approvals and anything involving money always need a connection. |
| `offer.installFirst` | ثبّت التطبيق على الشاشة الرئيسية أولًا لاستخدامه دون إنترنت. | Add the app to your Home Screen first to use it without internet. |
| `offer.notNow` | ليس الآن | Not now |
| `offer.addPasskeyFirst` (with a link to the Security page, §3.3) | أضف أولًا الدخول بالبصمة أو قفل الشاشة في صفحة الأمان، ثم فعّل الاستخدام دون اتصال من الصفحة نفسها. | First add fingerprint or screen-lock sign-in on the Security page, then turn on offline use on the same page. |
| `method.passkey` | البصمة أو قفل الشاشة | Fingerprint or screen lock |
| `method.pin` | رمز من 6 أرقام | A 6-digit code |
| `method.noPrf` | لا يدعم هذا الهاتف الفتح بالبصمة دون اتصال. | This phone cannot unlock offline with a fingerprint. |
| `method.noPrfPin` | يمكنك استخدام رمز من 6 أرقام بدلًا من ذلك. | You can use a 6-digit code instead. |
| `method.readd` (only if S0 calls for it, §3.3) | احذف جهاز الدخول بالبصمة لهذا الهاتف من صفحة الأمان، ثم أضفه مرة أخرى وأعد المحاولة. | Remove this phone's fingerprint sign-in on the Security page, add it again, then try again. |
| `pin.weak` | هذا الرمز سهل التخمين. اختر رمزًا آخر. | This code is easy to guess. Choose another. |
| `pin.wait` | محاولات كثيرة. انتظر 30 ثانية ثم حاول مرة أخرى. | Too many tries. Wait 30 seconds and try again. |
| `enabled` | تم التفعيل. يمكنك فتح التطبيق دون إنترنت حتى {{until}}. | Offline use is on. You can open the app without internet until {{until}}. |
| `turnOff` | إيقاف الاستخدام دون اتصال على هذا الهاتف | Turn off offline use on this phone |
| `openCopy` | فتح النسخة المحفوظة | Open the saved copy |
| `unlock.title` | النسخة المحفوظة على هذا الهاتف | The copy saved on this phone |
| `unlock.until` | متاح دون اتصال حتى {{until}} | Available offline until {{until}} |
| `unlock.passkey` | افتح بالبصمة أو قفل الشاشة | Unlock with fingerprint or screen lock |
| `unlock.iosHint` | سيعرض الهاتف طلب "تسجيل الدخول"؛ وهذا يفتح النسخة المحفوظة على هذا الهاتف فقط. | The phone will show a "Sign in" prompt; it only opens the copy saved on this phone. |
| `unlock.wrongPin` | الرمز غير صحيح. المحاولات المتبقية: {{left}}. | Wrong code. Tries left: {{left}}. |
| `unlock.lastTry` | محاولة أخيرة: الرمز الخاطئ الآن يحذف النسخة المحفوظة والطلبات غير المرسلة ({{count}}). | Last try: a wrong code now deletes the saved copy and the unsent requests ({{count}}). |
| `afterUpdate` | حُدّث التطبيق بعد آخر حفظ لبياناتك. اتصل بالإنترنت وسجّل الدخول لتحديثها. | The app was updated after your data was last saved. Connect and sign in to refresh it. |
| `bannerPlain` (S1, before any copy exists) | أنت تعمل دون اتصال | You are offline |
| `banner` | أنت تعمل دون اتصال · آخر تحديث {{at}} | You are offline · last updated {{at}} |
| `lastUpdated` | آخر تحديث الساعة {{time}} | Last updated at {{time}} |
| `stale` | قد لا تكون هذه البيانات حديثة. | This data may not be current. |
| `attendanceNote` | قد لا تظهر بصمات أجهزة الحضور المسجلة بعد هذا الوقت قبل عودة الاتصال. | Reader scans after this time may not show until the connection returns. |
| `notSaved` | لم تُحفظ هذه البيانات على هذا الهاتف بعد. | This data has not been saved on this phone yet. |
| `profileNeedsConnection` | بقية الملف تحتاج إلى اتصال. | The rest of the profile needs a connection. |
| `pageNeedsConnection` | هذه الصفحة تحتاج إلى اتصال بالإنترنت. | This page needs an internet connection. |
| `pageNotSaved` | هذه الصفحة غير محفوظة على هذا الهاتف. | This page is not saved on this phone. |
| `leaveNeedsConnection` (under My Leave's disabled request button) | تقديم طلب الإجازة يحتاج إلى اتصال بالإنترنت. | Requesting leave needs an internet connection. |
| `actionNeedsConnection` (in `apps/web/src/shared/lib/errors.ts`'s `FRIENDLY` table as `OFFLINE`) | هذا الإجراء يحتاج إلى اتصال بالإنترنت. | This action needs an internet connection. |
| `punch` | تسجيل الحضور يحتاج إلى اتصال بالإنترنت، لأن وقت التسجيل يؤخذ من الخادم. | Checking in needs an internet connection, because the time is taken from the server. |
| `punchRegularize` | إذا فاتك التسجيل، يمكنك تقديم طلب تصحيح. | If you missed it, you can file a correction request. |
| `queue.saved` | حُفظ الطلب على هذا الهاتف، وسيُرسل عند عودة الاتصال، وقد يُطلب منك تأكيد دخولك أولًا. لم يصل إلى مديرك بعد. | Saved on this phone. It will be sent when the connection returns; you may be asked to confirm it is you first. Your manager has not received it yet. |
| `queue.sameDay` | لديك طلب تصحيح قيد المراجعة لهذا اليوم. | You already have a correction request under review for this day. |
| `queue.waiting` | بانتظار الإرسال | Waiting to send |
| `queue.chip` | بانتظار الإرسال ({{count}}) | Waiting to send ({{count}}) |
| `queue.awaitingSignIn` | بانتظار تأكيد الدخول | Waiting for you to confirm it is you |
| `queue.sent` | تم إرسال الطلبات المنتظرة ({{count}}). | The waiting requests were sent ({{count}}). |
| `queue.refused` | لم يقبله النظام: {{message}} | Not accepted: {{message}} |
| `queue.forbidden` | لم تعد تملك صلاحية تقديم هذا الطلب. | You no longer have permission to file this request. |
| `queue.editResend` | تعديل وإعادة الإرسال | Edit and send again |
| `queue.delete` | حذف | Delete |
| `queue.unlockToSend` | لديك طلبات لم تُرسل ({{count}}). افتح القفل لإرسالها. | You have unsent requests ({{count}}). Unlock to send them. |
| `reconnect.signIn` | عاد الاتصال. أكّد دخولك لتحديث بياناتك وتجديد مدة الاستخدام دون اتصال. | You are back online. Confirm it is you to refresh your data and renew offline use. |
| `reconnect.queue` (S4, under `reconnect.signIn` when forms wait) | لديك طلبات بانتظار الإرسال ({{count}})، وتُرسل بعد تأكيد دخولك. | You have requests waiting to send ({{count}}); they are sent once you confirm it is you. |
| `reconnect.passkey` | تابع بالبصمة | Continue with fingerprint |
| `reconnect.password` | الدخول بكلمة المرور | Sign in with password |
| `reconnect.later` | لاحقًا | Later |
| `expiry.soon` | ينتهي الاستخدام دون اتصال {{until}}. سجّل الدخول وأنت متصل قبل ذلك لتجديده. | Offline use ends {{until}}. Sign in while connected before then to renew it. |
| `expiry.last` | ينتهي الاستخدام دون اتصال {{until}}، ولديك طلبات لم تُرسل ({{count}}). سجّل الدخول وأنت متصل قبل ذلك. | Offline use ends {{until}}, and you have unsent requests ({{count}}). Sign in while connected before then. |
| `expiry.ended` | انتهت مدة الاستخدام دون اتصال (72 ساعة). اتصل بالإنترنت وسجّل الدخول للمتابعة. | Offline use has ended (72 hours). Connect and sign in to continue. |
| `expiry.endedQueue` (S4, under `expiry.ended` when forms wait) | ما ملأته محفوظ وسيُرسل بعد الدخول. | What you filled in is kept and will be sent after you sign in. |
| `clock` | ساعة الهاتف غير مضبوطة. اتصل بالإنترنت للمتابعة. | The phone's clock is wrong. Connect to the internet to continue. |
| `wipe.closed` | أُغلق الدخول على هذا الهاتف، فحُذفت البيانات المحفوظة عليه. | Access on this phone was closed, so its saved data was deleted. |
| `wipe.accountStopped` | حسابك لم يعد نشطًا، لذلك حُذفت البيانات المحفوظة على هذا الهاتف. | Your account is no longer active, so the data saved on this phone was deleted. |
| `wipe.discarded` | حُذفت معها طلبات لم تُرسل ({{count}}). | Unsent requests were deleted with it ({{count}}). |
| `wipe.unsentWarning` (under `switchAccount` and `signOutOffline` when forms wait) | ستُحذف معها طلبات لم تُرسل ({{count}}). | Unsent requests will be deleted with it ({{count}}). |
| `switchAccount` | على هذا الهاتف نسخة محفوظة لحساب آخر. الدخول بحساب آخر يحذفها. | This phone holds a saved copy for another account. Signing in with another account deletes it. |
| `signOutOffline` | لا يوجد اتصال. سيُحذف كل ما على هذا الهاتف الآن، ويُغلق الدخول على الخادم عند أول اتصال. | No connection. Everything on this phone will be deleted now, and the server session is closed at the next connection. |
| `lockNow` | قفل الآن | Lock now |
| `security.title` | الاستخدام دون اتصال | Offline use |
| `security.devices` | الهواتف التي تحمل نسخة محفوظة | Phones holding a saved copy |
| `security.enabledAt` | فُعّل في | Turned on |
| `security.lastContact` | آخر اتصال | Last contact |
| `security.until` | متاح حتى | Available until |
| `security.revoke` | إلغاء النسخة على هذا الهاتف | Remove the copy on this phone |
| `security.persisted` | يحتفظ الهاتف بالنسخة المحفوظة ولا يحذفها لتوفير المساحة. | The phone keeps the saved copy and will not remove it to free space. |
| `security.notPersisted` | قد يحذف الهاتف النسخة المحفوظة إذا احتاج إلى مساحة. | The phone may remove the saved copy if it needs space. |
| `evicted` | لم تعد النسخة المحفوظة موجودة على هذا الهاتف، وربما حذفها الهاتف لتوفير المساحة. | The saved copy is no longer on this phone; the phone may have removed it to free space. |
| `systemAdmin.users.audit.offlineGrantIssued` (S2, the audit label) | فُعّل الاستخدام دون اتصال على هاتف | Offline use turned on for a phone |
| `systemAdmin.users.audit.offlineGrantRevoked` (S2, the audit label) | أُلغي الاستخدام دون اتصال على هاتف | Offline use removed from a phone |
| `systemAdmin.settings.keys.auth.offline.enabled` (S2, the setting's title) | السماح بالاستخدام دون اتصال على هواتف الموظفين | Allow offline use on employees' phones |
| `systemAdmin.settings.descriptions.auth.offline.enabled` (S2, the setting's description) | عند التفعيل، يمكن للموظف أن يحتفظ على هاتفه بنسخة مقفلة من بياناته الشخصية ويفتحها دون إنترنت لمدة تصل إلى 72 ساعة من آخر دخول له وهو متصل. وعند الإيقاف، لا يمكن تفعيل الاستخدام دون اتصال على أي هاتف، وتُحذف النسخة من كل هاتف عند أول اتصال له. | When on, employees can keep a locked copy of their own data on their phone and open it without internet for up to 72 hours after they last signed in while connected. When off, no phone can turn offline use on, and the copy on each phone is deleted the next time that phone connects. |

### 3.15 Alternatives considered

| Fork | Rejected option | Why it was rejected |
|---|---|---|
| What releases the copy key | A separate, local-only WebAuthn credential made just for the copy | It would be a second «ECMS» passkey in the phone's password manager that the server does not know, so signing in with it fails and people cannot tell the two apart; the one touch could not both sign in and unlock; and ADR-035 §8's removals (an administrator's reset, a suspension) would not reach it. |
| What releases the copy key | PRF only, with no PIN | Phones without PRF would get no offline mode, against OM9 «ولكل الموظفين» and the PIN accepted in OM2. The PIN is built after the fingerprint path instead (slice S3b), sized by slice S0's matrix. |
| What releases the copy key | A longer passcode, or Argon2id now | A passcode long enough to resist offline guessing (§4) would be typed at every open; a six-digit PIN is the phone's own habit and deters casual use. Argon2id needs a WebAssembly build and raises the cost of 10^6 guesses by a constant only; it is deferred until the matrix shows how slow the slowest phone is. |
| How the server reaches the phone | Extend the session row, or keep sessions alive for 72 hours | A session is a credential: keeping one alive would keep a refresh cookie valid on the phone and supersede ADR-039. The session row is also TTL-deleted at `expiresAt`, so its reason does not outlive it. The grant is a record that is never a credential. |
| How the server reaches the phone | Let the anonymous check slide the 72 hours | A thief could keep the copy alive by going online. |
| How the server reaches the phone | No cap on active grants | Each grant is a phone holding personal data. Three covers a phone, a tablet and a replacement; the oldest is `replaced` beyond that. |
| Shared phones | The one touch narrowed to the bound passkey (`allowCredentials: [boundCredentialId]`) | A colleague on the phone could no longer sign in with their own passkey (ADR-035) and would be sent to the password. Discoverable credentials, with the PRF result used only for the bound credential, keep both (§3.4). |
| Online with a copy and no session | A second online screen beside the sign-in page | Two screens for one state, chosen only by whether the page was reloaded, running the same ceremony. Online, the sign-in page serves every case; the unlock screen is for not online only (§3.1). |
| Shared phones | One copy per account on the phone | The colleagues on a shared phone know its screen lock, which passes PRF user verification for every passkey on it (§4), so each extra copy would be readable by the others. One copy per phone limits that to the last person who signed in; the switch warning shows their unsent forms first. |
| Replay safety | A platform `Idempotency-Key` store (API Standards §6) with a TTL longer than 72 hours | It needs a new collection holding responses for every POST and a middleware across 393 mutation sites, for one queueable kind. A per-entity id answers a repeat with the record as it is now, decision included, not with a stale response; the IT vehicle check already works this way. |
| Platform | A native wrapper with the OS keystore and a monotonic clock | It would close the clock gap of §3.9, but it is a new app per platform, store distribution and a second codebase, while the installed web app is what the company uses, the phone check-in included. |
| Security closes | Lock and keep the queue on every close | The remaining wipes are deliberate decisions that the phone be emptied, or a stopped account that will not sign in again to send (OM5). Only the closes that are not a decision about the phone keep it (§3.8, §8 Q1 approved). |

---

## 4. Threat model (security-architecture §6)

| Threat | Control | What remains |
|---|---|---|
| Lost or stolen phone kept offline | Own, minimal data; the unlock factor for every open; the idle and hidden lock; no token on the phone; the grant revocable by the person or an administrator, and a revoked grant answered `wipe` by the anonymous check before any unlock is offered | Up to 72 hours (longer with a clock set back, §3.9) of reading the person's own copy by someone who has their fingerprint or phone screen lock (PRF) or the app PIN |
| Shared phone | One copy per phone; an account switch wipes it after a warning; the user-handle check binds the passkey to the account; a colleague's own passkey signs in, but only the bound one releases the copy key | Anyone who knows the phone's screen lock passes PRF user verification, as ADR-035 already accepts for passkeys |
| Fired or suspended employee offline | The server revokes sessions and grants at once; the copy is own-data only | Read access to their own copy until contact or 72 hours; their queued forms are discarded |
| Clock moved back, or kept slow | The high-water mark and the suspect rule while the app runs; a clock wrong at the last contact cancels out; the server's clock at every contact | A clock set back while the app is closed stretches the limit until the next contact (§3.9, §8 Q5) |
| PIN guessed from copied files (rooted phone) | PRF preferred; the PIN only where PRF is unavailable; trivial PINs refused; PBKDF2 tuned in slice S0 | 10^6 PINs fall to offline guessing whatever the cost. The PIN deters casual use; it does not protect against forensics. Argon2id (CSP already allows `'wasm-unsafe-eval'`, `app.ts:166-178`) is a later upgrade. |
| XSS | CSP `script-src 'self'` and the raw-HTML ban stay the control; keys are non-extractable; lock on idle and when hidden; nothing token-like stored | Script in an unlocked page reads what is decrypted. Because writes need only the public key, script on the origin can also, at any time and on a locked page, add queue items or forge records; queued items are then sent under the person's name after their next unlock |
| Someone who can write the origin's storage | Out of model: they could rewrite the cached app code too | — |
| Stale RBAC on the phone | Own data only; a fixed list of offline routes; every queued item re-authorized at send; `permissionsChanged` deletes the reads | Offline `<Can>` gates may show a button the server will refuse (a 403 shown to the person) |
| Duplicate submission on replay | `clientRequestId` with a unique index, the repeat answered first | — |
| Reconnect storm revoking sessions | Cross-tab Web Lock on every refresh; the mode requires Web Locks; no wipe decided from a refresh code; `refresh-reuse` keeps the grant | A reply lost on a weak network still revokes the session as reuse and raises an alert, as today; it costs a sign-in |
| Offline sign-out leaving a live cookie | The wipe report; at the next online open, check `wiped`, then refresh and logout, before bootstrap; the bootstrap never runs while a `signOut` report is pending; after a new sign-in, only the check | — |
| Approvals or money replayed later | `networkMode: 'always'` (ADR-043); the closed registry; no `employeeId` in a queued body; the punch isolation spec | — |
| The check endpoint as an oracle | Secret-bearing, hashed, constant-time; an unknown grant and a wrong secret answer the same `wipe`; rate-limited | — |
| Storage evicted, app uninstalled | `persist()`; the waiting count is always shown; every read of the copy handles its absence (`evicted`); the copy is wiped 7 days after expiry; a wipe never relies on uninstall | Queued forms are lost with an evicted copy |

---

## 5. ADRs

ADR-042 and ADR-043 are written with this design, each with its row in
`docs/03-decisions/README.md`; the rows of ADR-006 and ADR-035 note the part ADR-042 supersedes
"when accepted". ADRs are immutable (`docs/README.md:40`), so what this mode changes is superseded
in part, never edited. ADR-042, still Proposed, can be revised until it is accepted; accepting it
changes only its status and its index rows (S0, §7).

The ADRs this design relies on:

| ADR | Title | Used for |
|---|---|---|
| [ADR-004](../03-decisions/ADR-004-permission-based-authorization.md) | Permission-based authorization (roles are only bundles) | `permissionVersion` |
| [ADR-006](../03-decisions/ADR-006-jwt-refresh-tokens.md) | JWT access tokens + rotating refresh tokens with reuse detection | the token model, kept; its revocation bound, superseded in part |
| [ADR-008](../03-decisions/ADR-008-event-bus.md) | Typed event bus + outbox for inter-module communication | why the queue is not called "outbox" |
| [ADR-013](../03-decisions/ADR-013-frontend-state.md) | TanStack Query for server state, Redux Toolkit for session/UI state | one `QueryClient`; MeDto stays Redux state |
| [ADR-017](../03-decisions/ADR-017-platform-identity-and-access-control.md), [ADR-027](../03-decisions/ADR-027-external-identities.md) | Platform identity; people outside the company confined to one surface | who is eligible |
| [ADR-029](../03-decisions/ADR-029-realtime-invalidation-over-the-audit-chokepoint.md) | Realtime screens by invalidation signals | realtime keys marked stale on return |
| [ADR-034](../03-decisions/ADR-034-audited-reveal-of-a-sealed-value.md) | A sealed value is revealed by an audited POST, never by a read | sealed values kept out of the copy |
| [ADR-035](../03-decisions/ADR-035-passkey-sign-in.md) | Sign-in with a passkey, counting as the second factor | PRF on the sign-in passkey; §6–§8 superseded in part |
| [ADR-036](../03-decisions/ADR-036-passkey-switch-keeps-own-list-and-removal.md) | With passkeys switched off, people can still see and remove their own | the switch governs sign-in and setup, not the local unlock |
| [ADR-039](../03-decisions/ADR-039-inactivity-window-is-a-setting.md) | The inactivity sign-out window is a setting, from 10 to 1440 minutes | kept unchanged |

### 5.1 ADR-042 — Offline use on an enrolled phone: a locked, encrypted copy of one's own data for 72 hours from the last server contact, and one closed send queue

It decides:
- eligibility (§3.2);
- the allow-listed, read-only copy (§3.6), registered by modules into one platform mechanism and
  held in IndexedDB `ecms-offline` under the ECDH/HKDF/AES-GCM scheme (§3.5);
- unlock by PRF on the sign-in passkey, or by a six-digit PBKDF2 PIN where that is unavailable;
- lock is not wipe;
- the per-phone offline grant, which is a record and never a credential, and the anonymous check;
- the revocation table and the two answers the phone is told (§3.8);
- 72 hours from the server's time at the last contact, with the device clock rules and their
  stated residual (§3.9);
- one copy per phone, and one wipe function that spares `ecms-attendance`;
- the switch `auth.offline.enabled`;
- the send queue: the rule for a kind and v1's single, self-service kind (§3.7); sending only from
  an open page with a live session, under a Web Lock, with no service-worker replay and no
  Background Sync; refusals shown, never retried by themselves; the queue against a wipe (§3.8,
  step 4);
- a per-entity `clientRequestId` with a unique index, answered first, as **the** replay mechanism
  for queued kinds (§3.15 gives why not the `Idempotency-Key` store).

It supersedes **in part**:
- **ADR-006**, only its bound on revocation: the Decision's «Revocation» bullet (deleting the session
  record kills the session at next refresh, ≤15 min) and the Consequence that permission changes
  take effect within 15 minutes (`ADR-006-jwt-refresh-tokens.md:20-21,35-36`). For data already on
  an enrolled phone the bound becomes «at the next contact, and at most 72 hours from the server's
  time at the last contact, counted offline by the phone's clock (§3.9)». Its token decisions
  **stand**: the access token in memory; the httpOnly SameSite=Strict cookie on `/api/v1/auth`;
  nothing token-like in storage; rotation with reuse detection. It adds that nothing persisted (the
  grant id, the check secret, the wraps) is ever accepted by the API as authentication.
- **ADR-035 §6–§8, as applied to the local unlock only.**
  - §6 says «every challenge is server-held and single-use». The local unlock uses a challenge
    made on the phone, its assertion is never sent, and it never counts as a sign-in.
  - §7 says «sign-in keeps every barrier the password path has», and refuses a locked,
    never-activated, suspended or archived account, and one whose password an administrator
    cleared, before any session is made. The local unlock is not a sign-in and checks nothing
    offline. The suspended, archived and cleared-password barriers reach the phone at its next
    contact (`accountStopped`, or the admin path's revocation). A lockout (`lockedUntil`) is a
    sign-in barrier only and, as for standing sessions, does not reach the copy.
  - §8 removes passkeys on an administrator's reset and on suspension, archiving or deletion. Such
    a removal reaches the copy at its next contact, as a revoked grant.
  - Asking for `prf` at registration is additive.
  - §1–§5 and §10, and every server ceremony, stand. §9 was already superseded by ADR-036, which
    this ADR keeps (below).

It **keeps** ADR-039 unchanged and records why: no session is kept alive offline; offline activity
never moves `lastUsedAt` (the client-reported activity time stays rejected, `ADR-039-inactivity-window-is-a-setting.md:87-91`);
the offline countdown locks; returning after the window needs a sign-in, which is not a wipe. The
browser's idle sign-out now tells the server it is the same rule (`logout { idle: true }`, recorded
as `idle-timeout-client`, §3.11).

It is **compatible** with:
- ADR-013: TanStack's own `dehydrate`/`hydrate` on the one `QueryClient`; MeDto stays Redux session
  state, restored from the copy;
- ADR-017 and ADR-027 (who);
- ADR-029 (reconcile on return);
- ADR-034 (sealed values excluded);
- ADR-036 (the passkey switch governs sign-in and fingerprint setup, not the local unlock);
- the sw.js «no API response» rule, which stands with its specs; sw.js is not changed.

It supersedes no other ADR. `docs/04-standards/api-standards.md` §6 gains a note that queued kinds
use a per-entity client request id.

### 5.2 ADR-043 — Every mutation fails at once when there is no network

It decides `defaultOptions.mutations.networkMode = 'always'` in
`apps/web/src/shared/lib/query-client.ts`: a mutation that meets no network fails at once with the
`OFFLINE` message (`actionNeedsConnection`) and is never paused or replayed. The one deferred write
is the send queue that ADR-042 proposes, which is not a mutation retry. The session bootstrap query
runs the same way (§3.8).

It is the control behind OM7, which the owner accepted, and it removes a risk that exists today: an
approval or a money action tapped without a network is resent on reconnect, later than the person
meant (§2). It needs nothing from §8 or ADR-042, so it ships in slice S1 on its own. It supersedes
no ADR. It is Accepted: engineering-only, and its decision is this section's, reviewed with this
design.

---

## 6. Test plan

Each spec sits beside the file it tests. Web specs are in `apps/web/src/platform/offline/` unless a
path is given; §7 says which slice adds each.

**Contracts** (`packages/contracts/src/platform/auth-offline.spec.ts` and
`packages/contracts/src/platform/auth.spec.ts`, both new;
`packages/contracts/src/modules/hr-attendance.spec.ts`):
- the schemas are strict;
- `passkey` ⇒ `boundCredentialId`;
- `OFFLINE_MAX_HOURS === 72`;
- `LogoutSchema` takes nothing but `idle: true`;
- a non-UUID `clientRequestId` is refused, and so is a `clientRequestId` with `employeeId`; the
  queue kind's schema refuses `employeeId`.

**API unit** (`apps/api/src/platform/auth/offline-grant.service.spec.ts`, new):
- **Issue:**
  - eligibility: no employee, external, inactive, or the setting off;
  - the bound credential must be the caller's;
  - a fourth grant replaces the oldest;
  - the secret is returned once and stored hashed.
- **`status()`:** every row of the §3.8 answer table, in its order, by an injected clock; a
  suspended account answers `accountStopped` even when its grant was revoked first by a passkey
  removal; a deleted account answers `accountStopped`.
- **Renew:**
  - refused without the grant's secret;
  - slides the window and updates the permission version and session;
  - never revives a revoked grant;
  - reports `permissionsChanged` once.
- **Check:**
  - never moves `lastContactAt`;
  - a wrong secret and an unknown id answer the same;
  - `wiped` revokes an active grant as `wiped-on-device`, and changes nothing on a revoked one.

**API integration** (`apps/api/tests/integration/auth-offline.spec.ts`, new, end to end):
- every row of the §3.8 revocation table, including:
  - password change keeping the current grant;
  - admin paths reaching a grant whose session already closed;
  - an admin password reset recording `admin-password-reset` whichever hook runs first;
  - `idle-timeout` from the server's rule, and `idle-timeout-client` from `logout { idle: true }`,
    each leaving the grant;
  - a plain logout (the Topbar, or «Sign out now») revoking it as `logout`;
  - `refresh-reuse` leaving the grant;
  - passkey removal, and a deleted account;
- `DELETE` of another phone's grant revoking its linked session; `DELETE` of the caller's current
  grant leaving the session in use;
- the check working after the session row is deleted;
- `offline_grants`' indexes built before the first issue;
- rate limits.

**Passkeys and regularization:**
- `apps/api/src/platform/auth/passkey.service.spec.ts`: registration options carry `extensions.prf`;
  verification still ignores extension results; sign-in options are unchanged.
- The regularization cases of `apps/api/tests/integration/hr-attendance.spec.ts`:
  - `ux_clientRequestId` is built before the first create that carries an id;
  - a same-filer replay answers 200 with the existing request, after a decision too;
  - another filer gets 409;
  - a resend overlapping a first request still running answers 200, never 422;
  - an E11000 race resolves to the existing request;
  - no id keeps today's behaviour;
  - a direct edit with an id is refused;
  - the partial index ignores existing rows.

**Web test infrastructure.** The web suite runs in node with no DOM
(`apps/web/vitest.config.ts:1-16`). Node 22 gives WebCrypto and `BroadcastChannel`, but not
IndexedDB, `localStorage`, `navigator.locks` or `navigator.credentials`. So:
- IndexedDB comes from `fake-indexeddb` `^6.2.8`, a dev dependency of `apps/web` added with the
  root `package-lock.json` (S3a.1), for the specs of `idb.ts`, `device-key.ts`, `copy-store.ts`,
  `persist.ts` and `wipe.ts`. Each of those specs starts with `import 'fake-indexeddb/auto'`; no
  setup file is added, so `apps/web/vitest.config.ts` is unchanged;
- `reconnect.ts`, `wipe.ts`, `offline-lock.ts`, `send-queue/runner.ts`, `prf.ts`, `eligibility.ts`
  and `start.ts` take the others as arguments (a `locks.request`-shaped function, a `Storage`, a
  `credentials.get`, `matchMedia`), and their specs pass the in-memory fakes of
  `platform/offline/test-fakes.ts`, which only specs import;
- `apps/web/src/shared/lib/api-client.spec.ts` stubs `navigator.locks` with `vi.stubGlobal`, as it
  stubs `fetch`.

**Web specs** (all new unless marked existing):
- `apps/web/src/shared/lib/idb.spec.ts`: `inTransaction` settles when the transaction completes;
  `versionchange` closes the connection; `deleteDatabase` answers `blocked`; `requestPersist()`
  returns the browser's answer; `idbAvailable()`.
- `copy-store.spec.ts`: the header and the records round-trip; deleting the database.
- `copy-crypto.spec.ts`, on real Node WebCrypto:
  - envelope round trip;
  - AAD binding: another record key or another grant fails;
  - a wrong PIN fails;
  - the PRF KEK is deterministic;
  - the unwrapped key is non-extractable.
- `apps/web/src/modules/hr/attendance/mobile/lib/device-key.spec.ts`: the punch key survives a
  round trip through `idb.ts`; two concurrent makes keep the first.
- `copy.spec.ts`: an unlock (KEK, then a non-extractable key, the clock rules, hydration and
  `offline`); `unwrapKey` without a status change; a lock dropping the key.
- `clock.spec.ts`: expired, back by more than 5 minutes, forward then back, a clock wrong at the
  last contact cancelling out, and a time-zone change that is not a jump.
- `eligibility.spec.ts`: each of the three conditions alone; `installFirst`; nothing offered.
- `allow-list.spec.ts`:
  - imports every `apps/web/src/modules/*/offline.ts` and pins the registered set;
  - the exact keys pass;
  - the HR `me`-less variants fail;
  - balances pass for the own employee only;
  - every excluded key of §3.6 fails.
- `persist.spec.ts`: only allowed successful queries are written, one record per key; a cache
  emptied at sign-in never overwrites a key it has not fetched; a record from another build is not
  hydrated, and the others are.
- `prefetch.spec.ts`: every registered prefetch runs, both months included; records whose key left
  the window are deleted.
- `warm-chunks.spec.ts`: every registered `load()` and the document's script and `modulepreload`
  URLs are fetched; `header.chunksBuild` is set only when every fetch answered.
- `start.spec.ts`: each trigger of §3.1's start-up calls its module; and, read as source,
  `main.tsx` calls `startOffline()` once, after `startConnectivity()`.
- `route-gate.spec.ts`: `locked` renders the unlock screen on every protected route; `offline`
  renders a registered route with `OfflineIdleLock` and any other as `OfflineRouteBlocked`;
  `signedIn` and `signedOut` as today.
- `apps/web/src/platform/router/require-auth-wiring.spec.ts` (a source spec): `RequireAuth`
  goes through `route-gate.ts`; `IdleSessionGuard` and `PresenceHeartbeat` only on the signed-in
  branch, `OfflineIdleLock` only on the offline one.
- `apps/web/src/store/authSlice.spec.ts`: every transition of §3.1 that the slice makes, and
  `me` cleared on `locked`.
- `offline-lock.spec.ts`: idle on `header.idleMinutes`, 5 minutes hidden, `lockNow`, the 72 hours,
  the clock, and the broadcast that locks another tab; the saves registered with `onBeforeLock` run
  before the status changes and before the cache is cleared, and one that hangs past 2 s does not
  hold the lock.
- `reconnect.spec.ts`: the decision table of §3.8, steps 0–4, including:
  - "no wipe from a refresh code";
  - "after a sign-in, a pending wipe report only checks, never logs out";
  - "the bootstrap never runs while a `signOut` report is pending";
  - a `null` bootstrap with a copy: `locked` not online, the check otherwise, and no token kept.
- `wipe.spec.ts`:
  - never `ecms-attendance`; the per-account keys go; theme and locale stay; a wipe decided on the
    phone leaves the report;
  - the deliberate sign-out: online, logout then wipe and no report; not online, wipe and a report
    with `signOut`;
  - the account switch: cancel logs the new session out; confirm checks `wiped`, then wipes.
- `apps/web/src/platform/auth/sign-out-wiring.spec.ts` (a source spec): the countdown's
  `endSession` sends `logoutRequest({ idle: true })`; «Sign out now» calls `useSignOut`, never
  `endSession`, with the guard's `signedOutPath` less `?reason=idle`; the Topbar uses
  `useSignOut('/login')`; both render its `confirmation`.
- `prf.spec.ts`:
  - the salt is a `Uint8Array`;
  - a user-handle mismatch is refused;
  - the PRF result is kept only for the bound credential;
  - an answer passed through it keeps no `prf`.
- `apps/web/src/platform/auth/passkeys.spec.tsx` (existing): `passkeyAssertion`'s answer, the one
  posted, carries no `prf`; without a salt (the gold portal) no extension is sent; the hook re-arms
  the autofill when `prf` arrives.
- `send-queue/queue.spec.ts`: add, list and remove; `useQueuedItems`; `header.queueCount`; a draft
  saved through `onBeforeLock` at a lock and restored with `takeDraft`.
- `send-queue/runner.spec.ts`: FIFO, the answer table, never without a live session, the lock.
- `send-queue/kinds.spec.ts`: imports every `apps/web/src/modules/*/offline.ts`; the registered
  kinds are exactly `['attendanceRegularization']`; the kind's schema has no `employeeId`.
- `apps/web/src/shared/lib/query-client.spec.ts`: `networkMode: 'always'`; no query toast while
  `onlineManager` is offline.
- `apps/web/src/shared/lib/errors.spec.ts` (existing): a `TypeError` reads `OFFLINE` while
  `navigator.onLine` is false, `NETWORK` otherwise.
- `apps/web/src/shared/lib/api-client.spec.ts` (existing): the refresh runs inside
  `navigator.locks` when present, and the bootstrap still never raises auth loss (both already
  there, S1); request outcomes are reported; `healthLiveUrlOf` for a relative, a sub-path and the
  dev base URL.
- `apps/web/src/platform/app/bootstrap.spec.ts` (a source spec): the bootstrap query runs with
  `networkMode: 'always'`.
- `apps/web/src/platform/app/stale-build.spec.tsx` (existing): no reload while not online;
  `pageNotSaved` offers `common.backHome`, goes home without a load, and reloads once online.
- `connectivity.spec.ts`: every row of §3.8's transition table, the initial state, the probe's URL,
  success and timeout, and the `onlineManager` listener.
- `apps/web/src/modules/hr/attendance/mobile/components/MobilePunchCardView.spec.tsx` (existing):
  with `offline`, the `punch` notice in place of the punch button, and in place of the spinner or
  the error when nothing is cached; from S4, `punchRegularize`.
- `apps/web/src/modules/hr/attendance/components/RegularizationDialog.spec.tsx` (a markup spec):
  it queues only without `employeeId`.
- `apps/api/src/platform/settings/settings-inventory.spec.ts` and
  `apps/web/src/modules/system-admin/settings/pages/SettingsPage.spec.tsx` (both existing): the new
  setting (§3.13).

**Guards** (`apps/web/src/platform/offline/offline-guards.spec.ts`, new). It reads the source tree
of `apps/web/src`, `*.spec.*` files excluded, and strips comments before it matches:
- `/\bindexedDB\b/` matches only in `apps/web/src/shared/lib/idb.ts`;
- the string `ecms-offline` appears only under `apps/web/src/platform/offline/`;
- no file under `apps/web/src/platform/offline/` imports a path containing `/modules/`;
- no file under `apps/web/src/modules/hr/attendance/mobile/` imports a path containing
  `send-queue`.

`service-worker.spec.ts`, `installable.spec.ts`, `idle-session-wiring.spec.ts`,
`it-mobile-quality.spec.tsx` and the operations mobile specs stay green **unedited**. An edit to any
of them is a regression signal.

**The phone QA script** (on real phones: slice S0's matrix, then QA before each slice merges):
- open in airplane mode;
- unlock by fingerprint and by PIN;
- five wrong PINs;
- expiry by a clock moved forward, and the suspect rule by one moved back;
- reconnect after more than the inactivity window: one touch, then the queue sends;
- an online idle sign-out, then a sign-in: the copy and the queue are still there;
- «Sign out now» in the inactivity warning: the copy is wiped;
- a refresh whose reply is lost (the network cut mid-request): the session closes, the copy and the
  queue stay;
- a grant revoked from another device, then reconnect: the wipe comes before any unlock;
- an account switch;
- on a shared phone, a colleague signing in with their own passkey while another person's
  fingerprint copy is there: they meet the account switch;
- an offline sign-out, then an online open: the report runs; an offline sign-out, then a sign-in by
  someone else as the network returns: their session survives;
- two tabs reconnecting at once;
- a deploy between two offline opens, with an online open in between that does not sign in.

---

## 7. Implementation plan

Each slice is one PR, except S1 and S3a, whose PRs are listed under them. Every PR passes
`npm run typecheck`, `npm run lint`, every workspace's tests and `.github/workflows/ci.yml`, and
adds a `CHANGELOG.md` entry. Every S1–S4 PR has a second reviewer: this design's rule, because each
changes auth code or what is sent under the session; security-architecture §6 requires one for the
PRs that touch auth. S0 is documents only. In **Files**, paths are from the repository root and
"New" marks a file the PR creates. In **Tests**, a bare spec name follows §6's location rule (beside
the file it tests, in `apps/web/src/platform/offline/` unless a path is given), and "new" marks a
spec the PR creates.

**Order.** S1 runs on its own, at any time. The rest is one chain: S0 → S2 → S3a → S4 → S3b.
S3b comes last because its last exit case, a password sign-in followed by the PIN to send, needs
S4's queue. Until S4, `reconnect.ts` calls a `runQueue()` that resolves at once, and
`header.queueCount` stays 0; S4 registers the runner's through `setRunQueue(run)` from `start.ts`,
so `reconnect.ts` does not change.

**Strings per slice** (§3.14):
- S1: `bannerPlain`, `punch`, `pageNotSaved`, and `OFFLINE` in `errors.ts`;
- S2: the two `systemAdmin.users.audit.*` labels, and the setting's title and description
  (`systemAdmin.settings.keys.auth.offline.enabled`, `systemAdmin.settings.descriptions.auth.offline.enabled`);
- S3a: every other key, except those below;
- S4: `queue.*`, `punchRegularize`, `expiry.last`, `expiry.endedQueue`, `reconnect.queue`,
  `wipe.discarded`, `wipe.unsentWarning`;
- S3b: `method.pin`, `method.noPrfPin`, `pin.*`, `unlock.wrongPin`, `unlock.lastTry`.

### S0 — Docs and the device matrix (no product code merged)

- **Files.**
  - `docs/03-decisions/ADR-042-offline-copy-on-an-enrolled-phone.md`, written with this design
    and Proposed: its status set to Accepted at the end of S0, with its row in
    `docs/03-decisions/README.md`, and the rows of ADR-006 and ADR-035 no longer saying "when
    accepted".
  - `docs/12-planning/offline-mode-design.md` (this document): the "S0 results" table, and any
    change §8's answers call for.
  - `docs/06-security/security-architecture.md`: §1, the local unlock is not a session; §3, the
    device copy and its data classes.
  - `docs/04-standards/api-standards.md`: the §6 note.
  - `docs/README.md`: the planning row.
- **The matrix.** A probe page on a branch that is never merged runs on the company's phones. It
  must run on staging's own origin: it calls `get()` on the tester's existing staging passkey,
  which answers only on its RP ID (`apps/web/src/platform/auth/passkeys.ts:53-65`, ADR-035 §4).
  Staging is deployed from `develop` after a merge
  (`docs/08-operations/deployment-strategy.md:26,38-41`), so the person who deploys staging deploys
  the probe branch to the staging service by hand for the test session only, and redeploys
  `develop`'s latest build when the session ends, the same day. Nothing else is tested on staging
  meanwhile. The phones:
  - iPhone on iOS 17 and on iOS 18 or later, as a Home Screen app and in a Safari tab;
  - Android Chrome with Google Password Manager;
  - Samsung Pass, where IT confirms it is in use;
  - the slowest model in the fleet, as IT names it.

  It records:
  - PRF results at `get()` on the tester's existing staging passkey, made **without** `prf`;
  - PRF at a local `create()` that asks for `prf` (a throwaway credential, never registered with
    the server and removed by the tester afterwards), and at `get()` on it;
  - PRF on the username autofill's (conditional) `get()`;
  - an assertion in airplane mode;
  - whether a prompt needs a gesture;
  - `persist()`'s answer, and `navigator.locks`;
  - the PBKDF2-SHA256 iterations that take about 1 s on the slowest phone. They become the
    constant `PIN_PBKDF2_ITERATIONS` in `pin.ts` (S3b); each header records the count it was made
    with (`pbkdf2Iterations`), so a later raise does not lock out an existing copy;
  - the size of each record: the probe seals the real JSON of the allow-listed reads of a test
    employee with the §3.5 envelope.

  The results go in a table under a heading "S0 results", added at the end of S0's section.
- **Done when**, in this order:
  - the owner has answered Q1–Q5 of §8 (each question states what changes on a no);
  - the "S0 results" table records, for each phone model, `PRF` or `PIN` as its unlock;
  - if PRF fails on more than half of the phone models in that table, the author and the second
    reviewer revise ADR-042 (still Proposed) and §3.3–§3.4, and both go back to design review;
  - if PRF fails only on passkeys made before S2, `method.readd` (§3.3) is added to S3a;
  - the design-review skill has run on ADR-042, and ADR-042 is accepted.

### S1 — Groundwork (ships to every user; no copy)

Nothing in S1 waits for §8, ADR-042 or the matrix. Items 1 and 2 are done, made with this design;
their `CHANGELOG.md` entry goes in with them. Item 3 is the one PR left.

1. **The photo call** (done). `apps/web/src/modules/hr/attendance/pages/MyAttendancePage.tsx`
   reads `useMyPhotoUrl()` (`apps/web/src/platform/home/home-api.ts:48`, `/me/photo`) in place of
   `useEmployeePhotoUrl`, and `apps/web/src/modules/hr/attendance/attendance-routes.spec.ts:155-158`
   pins it. My Attendance no longer writes a `permissionDenied` row for an ordinary employee.
2. **The cross-tab refresh lock** (done). In `apps/web/src/shared/lib/api-client.ts`, `refreshOnce`
   runs `rotateOnce` inside `navigator.locks.request('ecms-auth-refresh')`; a lock refused answers
   `unavailable`; without Web Locks each tab renews as before. `RenewOutcome` and every line
   `idle-session-wiring.spec.ts` pins are unchanged. `apps/web/src/shared/lib/api-client.spec.ts`
   («renewals take turns across tabs») shows two tabs refreshing together keeping the session.
3. **Mutations fail offline; the connectivity state.** Its decision record is ADR-043, accepted
   with this design (§5.2); the PR adds nothing under `docs/03-decisions/`.
   - **Files:**
     - `apps/web/src/shared/lib/query-client.ts`: mutations `networkMode: 'always'`; the query
       error toast skipped while `onlineManager.isOnline()` is false.
     - `apps/web/src/shared/lib/errors.ts`: `OFFLINE` in `FRIENDLY` (en, ar), and a `TypeError`
       worded `OFFLINE` while `navigator.onLine` is false (§3.8).
     - `apps/web/src/shared/lib/api-client.ts`: `setOnRequestOutcome` (§3.8). `healthLiveUrl()`,
       the probe's URL, is already there, made with the lock; this PR tests it.
     - New `apps/web/src/platform/offline/connectivity.ts`: the store, the probe and the
       transition table of §3.8.
     - `apps/web/src/main.tsx`: `startConnectivity()`, and `setOnRequestOutcome` registered.
     - `apps/web/src/platform/app/stale-build.ts` and `apps/web/src/platform/app/ErrorBoundary.tsx`:
       no reload while not online; `pageNotSaved` with `common.backHome`, and a reload once
       online (§3.8).
     - `apps/web/src/platform/app/App.tsx`: the bootstrap query with `networkMode: 'always'`.
     - New `apps/web/src/platform/offline/OfflineBanner.tsx` (`bannerPlain`), mounted in
       `apps/web/src/platform/layout/AppShell.tsx` and `apps/web/src/shared/ui/PhoneShell.tsx`.
     - `apps/web/src/modules/hr/attendance/mobile/components/MobilePunchCard.tsx` passes `offline`
       (from `useConnectivity()`) to
       `apps/web/src/modules/hr/attendance/mobile/components/MobilePunchCardView.tsx`, which draws
       `punch` in place of the punch button, and in place of the spinner or the error when nothing
       is cached. `punch-card-view.ts` is unchanged. `punchRegularize` waits for S4, whose queue
       makes it work offline.
     - `apps/web/src/platform/localization/i18n.ts`: the S1 keys.
   - **Contracts:** none.
   - **Tests:** new `apps/web/src/shared/lib/query-client.spec.ts`;
     `apps/web/src/shared/lib/errors.spec.ts`; `apps/web/src/shared/lib/api-client.spec.ts`
     (request outcomes, `healthLiveUrlOf`); new `apps/web/src/platform/offline/connectivity.spec.ts`;
     `apps/web/src/platform/app/stale-build.spec.tsx`; new
     `apps/web/src/platform/app/bootstrap.spec.ts`;
     `apps/web/src/modules/hr/attendance/mobile/components/MobilePunchCardView.spec.tsx`.
   - **Done when:**
     - an approval tapped in airplane mode fails at once with `OFFLINE` and is never sent later;
     - an unopened screen offline shows `pageNotSaved` instead of reloading into `/login`, and
       loads once the network returns;
     - with connectivity driving `onlineManager`, a page opened in airplane mode still reaches
       `/login` after the bootstrap's three attempts (§2).

### S2 — Server grants

- **Files:**
  - New `apps/api/src/platform/auth/offline-grant.model.ts` (with `offlineGrantIndexesReady()`),
    `apps/api/src/platform/auth/offline-grant.service.ts` and
    `apps/api/src/platform/auth/offline-grant.controller.ts`.
  - `apps/api/src/platform/auth/auth.routes.ts`: the five routes with their limits (§3.11);
    `LogoutSchema` on `/logout`.
  - `apps/api/src/platform/auth/auth.validation.ts`: re-exports `LogoutSchema` and the offline
    schemas, as it does every route schema.
  - `apps/api/src/platform/auth/auth.controller.ts`: `logout` reads its body.
  - `apps/api/src/platform/auth/auth.service.ts`: the grant hooks of §3.11 in `revokeSession`,
    `revokeAllSessionsForUser` and `changePassword`; `logout` with `idle`; `buildMe` filling
    `offlineEnabled`.
  - `apps/api/src/platform/auth/passkey.service.ts` (`prf` asked for at registration) and
    `apps/api/src/platform/auth/passkey.store.ts` (the removal hook: `removeOne` by
    `findOneAndDelete`, `removeAllForUser` with its reason, §3.11).
  - `apps/api/src/platform/auth/auth.settings.ts`: `auth.offline.enabled`.
  - `apps/web/src/platform/auth/api.ts`: `logoutRequest` takes `{ idle }`.
  - `apps/web/src/platform/auth/IdleSessionGuard.tsx`: the countdown sends
    `logoutRequest({ idle: true })`; «Sign out now» calls `useSignOut` with the guard's
    `signedOutPath` less `?reason=idle`, and the guard renders its `confirmation` (§3.4).
  - New `apps/web/src/platform/auth/useSignOut.ts`: the Topbar's sign-out, extracted, with the
    signature of §3.4; `apps/web/src/platform/layout/Topbar.tsx` uses `useSignOut('/login')` and
    renders its `confirmation`.
  - `apps/web/src/platform/localization/i18n.ts`: the S2 keys.
  - `docs/05-database/database-design.md`; `docs/02-architecture/account-lifecycle.md` (revocation
    closes grants); `docs/06-security/security-architecture.md`: §1, the recorded reason
    `idle-timeout-client`; §5, grant renewals are not audited, as session refreshes are not.
- **Contracts:** new `packages/contracts/src/platform/auth-offline.ts`, exported from
  `packages/contracts/src/index.ts`; `packages/contracts/src/platform/auth.ts` (`offlineEnabled?`,
  creation `extensions`, `LogoutSchema`); `packages/contracts/src/platform/settings.ts`;
  `packages/contracts/src/platform/audit.ts`; `packages/contracts/src/errors/index.ts` (the three
  `AUTH_OFFLINE_*` codes).
- **Tests:** new `apps/api/src/platform/auth/offline-grant.service.spec.ts`; new
  `apps/api/tests/integration/auth-offline.spec.ts`;
  `apps/api/src/platform/auth/passkey.service.spec.ts`; new
  `packages/contracts/src/platform/auth-offline.spec.ts` and
  `packages/contracts/src/platform/auth.spec.ts`; new
  `apps/web/src/platform/auth/sign-out-wiring.spec.ts`;
  `apps/api/src/platform/settings/settings-inventory.spec.ts` (64 settings become 65, with
  `SettingKeys.OfflineEnabled` in `EXPECTED.auth`);
  `apps/web/src/modules/system-admin/settings/pages/SettingsPage.spec.tsx` (73 keys become 74, with
  the `SHAPES` entry `{ type: 'boolean', defaultValue: true }`).
- **Done when:**
  - every row of the §3.8 answer table passes in `offline-grant.service.spec.ts`;
  - every row of the §3.8 revocation table passes in `auth-offline.spec.ts`, including the
    inactivity and `refresh-reuse` row (the grant kept) and «Sign out now» recorded as `logout`.

### S3a — The copy, the fingerprint unlock, reconnect and wipe

Four PRs, in order. Only the fourth mounts the offer card and the Security section, so nothing is
offered before reconnect and wipe exist. Until S3b the offer appears only where the fingerprint path
is available (§3.3).

**S3a.1 — The IndexedDB helper.** The punch key's storage moves, and is reviewed alone (§3.5).
- **Files:**
  - New `apps/web/src/shared/lib/idb.ts` (§3.5, `idbAvailable()` included);
    `apps/web/src/modules/hr/attendance/mobile/lib/device-key.ts` uses it.
  - `apps/web/package.json` and the root `package-lock.json`: the dev dependency `fake-indexeddb`
    `^6.2.8`, loaded by `import 'fake-indexeddb/auto'` in each spec that needs it;
    `apps/web/vitest.config.ts` is unchanged.
- **Tests:** new `apps/web/src/shared/lib/idb.spec.ts`; new
  `apps/web/src/modules/hr/attendance/mobile/lib/device-key.spec.ts`.

**S3a.2 — Storage, no screen.**
- **Files:**
  - New in `apps/web/src/platform/offline/`:
    - `copy-crypto.ts`: make the copy key pair, wrap and unwrap its private half under a KEK, seal
      and open an envelope (§3.5); pure WebCrypto, no storage;
    - `copy-store.ts`: the `ecms-offline` database through `idb.ts`: the header, the records, and
      deleting the database;
    - `allow-list.ts`: the read and route registry of §3.1, the platform's entries 1–2, and
      `isAllowed(queryKey, me)`;
    - `persist.ts`: the cache subscription that writes records, and hydration after an unlock
      (§3.6);
    - `prefetch.ts`: runs every registered prefetch;
    - `clock.ts`: the rules of §3.9;
    - `eligibility.ts`: the three conditions of §3.2, from its injected environment, answering
      `offer`, `installFirst` or `none`;
    - `grant-api.ts`: the request functions of the five grant routes;
    - `test-fakes.ts`: in-memory `locks`, `Storage`, `credentials.get` and `matchMedia`, imported
      only by specs.
  - New `apps/web/src/modules/hr/offline.ts`: HR's reads, prefetch and routes with their loaders
    (§3.1); `apps/web/src/platform/app/App.tsx` calls it at start-up.
- **Tests:** new `copy-crypto.spec.ts`, `copy-store.spec.ts`, `clock.spec.ts`,
  `eligibility.spec.ts`, `allow-list.spec.ts`, `persist.spec.ts` and `prefetch.spec.ts` (§6).

**S3a.3 — Unlock and lock.**
- **Files:**
  - New in `apps/web/src/platform/offline/`:
    - `prf.ts`: the salt, the local `get()` of the unlock, the user-handle check, `prf` stripped
      from an answer, and the PRF result kept only for the bound credential;
    - `copy.ts`: the copy's life: made at enrolment; unlocked, where `unwrapKey(kek)` puts the
      private key in memory and `openCopy()` runs the clock rules, hydrates and sets `offline`;
      locked; and the in-memory key holder;
    - `route-gate.ts`: what `RequireAuth` renders for a status and a path;
    - `offline-lock.ts`: when the copy locks, `onBeforeLock`, and the lock's order (§3.4);
    - `warm-chunks.ts`; `start.ts` with its S3a.3 triggers (§3.1); `UnlockScreen.tsx`,
      `OfflineIdleLock.tsx`, `OfflineRouteBlocked.tsx`, `LastUpdated.tsx`.
  - `apps/web/src/platform/offline/OfflineBanner.tsx`: `banner` with the last update,
    `unlock.until`, `expiry.soon` in amber and then red (§3.9), and the `lockNow` button while
    `offline`.
  - `apps/web/src/main.tsx`: `startOffline()`, after `startConnectivity()`.
  - `apps/web/src/store/authSlice.ts`: `locked`, `offline`.
  - `apps/web/src/platform/router/RequireAuth.tsx`: through `route-gate.ts`, `UnlockScreen` when
    `locked`, the registered routes and `OfflineIdleLock` when `offline`; `<IdleSessionGuard>`
    keeps its place on the signed-in branch.
  - `apps/web/src/modules/hr/attendance/pages/MyAttendancePage.tsx`: cached periods, `LastUpdated`,
    and `attendanceNote`.
  - `apps/web/src/modules/hr/leave-management/pages/MyLeavePage.tsx`: the list hidden and the
    request disabled offline, with `leaveNeedsConnection`.
  - `apps/web/src/modules/hr/employee-management/employees/pages/MyProfilePage.tsx`: the offline
    summary card.
  - `apps/web/src/platform/localization/i18n.ts`.
- **Tests:** new `prf.spec.ts`, `copy.spec.ts`, `route-gate.spec.ts`, `offline-lock.spec.ts`,
  `warm-chunks.spec.ts` and `start.spec.ts`; new `apps/web/src/store/authSlice.spec.ts` and
  `apps/web/src/platform/router/require-auth-wiring.spec.ts` (§6).

**S3a.4 — Reconnect, wipe, the account switch and the offer.**
- **Files:**
  - New in `apps/web/src/platform/offline/`: `reconnect.ts` (the sequence of §3.8, with
    `setRunQueue(run)`, whose default resolves at once), `wipe.ts` (`wipeDeviceCopy()`, the wipe
    report, the deliberate sign-out and the account switch), `OfflineEnrolCard.tsx` (with
    `offer.addPasskeyFirst` for a person with no passkey, §3.3), `OfflineSecuritySection.tsx` (the
    phones, `persist()`'s answer, and `evicted`, §3.5), `SignInAgainSheet.tsx`, `WipeNotice.tsx`,
    and `SignOutOfflineDialog.tsx` (`signOutOffline`).
  - `apps/web/src/platform/offline/start.ts`: its S3a.4 triggers (§3.1).
  - `apps/web/src/platform/app/App.tsx`: the bootstrap waits for step 0; on a `null` bootstrap,
    the token dropped and, with a copy, `locked` or the check (§3.8).
  - `apps/web/src/main.tsx`: `onAuthLost` starts the sequence.
  - `apps/web/src/platform/auth/useSignOut.ts`: the wipe when the copy is the signed-in account's,
    and `SignOutOfflineDialog` as its `confirmation` when not online (§3.8).
  - `apps/web/src/platform/auth/PasskeySignIn.tsx`: the `prf` input read through a ref, the
    autofill re-armed when it arrives, and the callback's PRF result (§3.4).
  - `apps/web/src/platform/auth/passkeys.ts`: `passkeyAssertion` with the signature of §3.4.
  - `apps/web/src/platform/auth/LoginPage.tsx`: the one touch with a fingerprint copy, the account
    switch, and `openCopy` when not online.
  - `apps/web/src/platform/home/WelcomePage.tsx` (the card) and
    `apps/web/src/platform/account/SecurityPage.tsx` (the section).
  - `apps/web/src/platform/localization/i18n.ts`.
- **Unchanged:** the gold portal (`apps/web/src/modules/gold/portal/PortalLoginPage.tsx`) passes no
  `prf`.
- **Tests:** new `reconnect.spec.ts`, `wipe.spec.ts` and `offline-guards.spec.ts`; `start.spec.ts`
  (the S3a.4 triggers); `apps/web/src/platform/auth/passkeys.spec.tsx` (§6).

**Contracts:** none beyond S2.

**Done when:** these cases of the phone QA script (§6) pass on one iPhone and one Android phone
from the matrix:
- open, unlock and lock in airplane mode;
- expiry, and the clock rules;
- a revoked grant wiped before any unlock;
- an online idle sign-out keeping the copy, and «Sign out now» wiping it;
- an account switch, and a colleague signing in with their own passkey on a shared phone;
- an offline sign-out followed by an online open, and by someone else's sign-in;
- the one touch: the sign-in page's passkey sign-in that also opens the copy (§3.4);
- a refresh whose reply is lost; two tabs reconnecting at once; a deploy between two offline opens.

### S4 — The send queue and the regularization

- **Files:**
  - `apps/api/src/modules/hr/attendance/regularizations/regularization.model.ts`: the
    `clientRequestId` field, `ux_clientRequestId` and `regularizationIndexesReady()`.
  - `apps/api/src/shared/base/index-plan.ts`: `buildDeclaredIndex`, moved there unchanged and
    exported; `apps/api/src/modules/hr/attendance/mobile/mobile-indexes.ts` imports it (§3.11).
  - `apps/api/src/modules/hr/attendance/regularizations/regularization.service.ts`: the replay rule,
    and `create` returning `{ doc, replayed }` (§3.11).
  - `apps/api/src/modules/hr/attendance/regularizations/regularization.controller.ts`: 201 for a new
    request, 200 when `replayed`.
  - New in `apps/web/src/platform/offline/send-queue/`: `queue.ts` (add, list and remove items,
    `useQueuedItems(kind)`, the drafts' `saveDraft` and `takeDraft`, and `header.queueCount`),
    `runner.ts` (the sending of §3.7), `kinds.ts` (the kind registry of §3.1) and
    `PendingSendsSheet.tsx` (§3.7).
  - `apps/web/src/platform/offline/start.ts`: `setRunQueue(runQueue)` and the runner's triggers.
  - `apps/web/src/modules/hr/offline.ts`: registers the regularization kind, with its `editPath`.
  - `apps/web/src/modules/hr/attendance/components/RegularizationDialog.tsx`: in self-service mode,
    the `clientRequestId` made on opening, the queue when not online, and the draft saved through
    `onBeforeLock` and restored on opening (§3.7).
  - `apps/web/src/modules/hr/attendance/components/RegularizationsTable.tsx`: the optional `queued`
    prop (§3.7).
  - `apps/web/src/modules/hr/attendance/pages/MyAttendancePage.tsx`: passes `queued`, and opens the
    dialog on `?resend=<id>`.
  - `apps/web/src/modules/hr/attendance/api/attendance-queries.ts`: sends `clientRequestId` online
    too.
  - `apps/web/src/modules/hr/attendance/mobile/components/MobilePunchCard.tsx` and
    `apps/web/src/modules/hr/attendance/mobile/components/MobilePunchCardView.tsx`:
    `punchRegularize`, whose action opens the regularization dialog.
  - In `apps/web/src/platform/offline/`: `OfflineBanner.tsx` (`queue.chip`, `expiry.last`, and
    `queue.unlockToSend` online too, opening `PendingSendsSheet`), `UnlockScreen.tsx` (the queued
    count and `expiry.endedQueue`), `SignInAgainSheet.tsx` (`reconnect.queue`), `wipe.ts` and
    `WipeNotice.tsx` (`wipe.discarded`), `SignOutOfflineDialog.tsx` (`wipe.unsentWarning`), and
    `copy-store.ts` (`header.queueCount` kept current).
  - `apps/web/src/platform/auth/LoginPage.tsx`: `wipe.unsentWarning` under `switchAccount`.
  - `apps/web/src/platform/localization/i18n.ts`: the S4 keys.
  - `docs/12-planning/attendance-module-design.md` §7 (the client request id), and
    `docs/05-database/database-design.md`.
- **Contracts:** `packages/contracts/src/modules/hr-attendance.ts`: `clientRequestId`, its
  refinement, and the exported base object (§3.12); `packages/contracts/src/errors/index.ts`:
  `ATTENDANCE_REGULARIZATION_REQUEST_REUSED`.
- **Tests:** the regularization cases of `apps/api/tests/integration/hr-attendance.spec.ts`;
  `packages/contracts/src/modules/hr-attendance.spec.ts`; new `send-queue/queue.spec.ts`,
  `send-queue/runner.spec.ts` and `send-queue/kinds.spec.ts`; new
  `apps/web/src/modules/hr/attendance/components/RegularizationDialog.spec.tsx`;
  `apps/web/src/modules/hr/attendance/mobile/components/MobilePunchCardView.spec.tsx`
  (`punchRegularize`); the punch isolation guard in `offline-guards.spec.ts` (§6).
- **Done when:**
  - a regularization filed in airplane mode arrives exactly once after reconnecting, both within
    and beyond the inactivity window;
  - a lost reply followed by a resend creates no second regularization;
  - a refusal is shown with the server's message and never retried by itself;
  - an HR direct edit in airplane mode fails at once and is never queued.

### S3b — The PIN

Built last (see Order). Its PBKDF2 iteration count is the one S0's matrix measured
(`PIN_PBKDF2_ITERATIONS`). It is offered only where the fingerprint path is unavailable (§3.3),
passkeys switched off included.

- **Files:** in `apps/web/src/platform/offline/`: new `pin.ts` and `PinPad.tsx`; `copy.ts` (the
  PBKDF2 wrap); `OfflineEnrolCard.tsx`, `OfflineSecuritySection.tsx` and `UnlockScreen.tsx` (the PIN
  method); `send-queue/PendingSendsSheet.tsx` (`PinPad` for a PIN copy's unlock to send, §3.7);
  `wipe.ts` (the PIN limit). `apps/web/src/platform/localization/i18n.ts`: the S3b keys.
- **Contracts:** none.
- **Tests:** new `pin.spec.ts` (the weak PINs, the attempt counter, the 30-second wait, the fifth
  try wiping and leaving the report); the wrong-PIN case of `copy-crypto.spec.ts`.
- **Done when:** the phone QA script's PIN cases pass on a phone without PRF, or with passkeys
  switched off: unlock by PIN, five wrong PINs, and a password sign-in followed by the PIN in
  `PendingSendsSheet` to send.

### Rollback and turning it off

1. Turn `auth.offline.enabled` off. Grant issue is refused, and every phone is answered `wipe` at
   its next contact; a phone that still holds a live session and the in-memory copy key sends its
   queue first (§3.13).
2. Keep S2, S3a, S4 and S3b deployed for ten days after the switch goes off: 72 hours for every
   grant to expire, then 7 days for a phone that stays offline to wipe its expired copy at its
   first open (§3.9).
3. Only then revert, if wanted, in reverse order: S3b, S4, S3a, S2. S1 stands alone. A full revert
   also needs a new ADR superseding ADR-042, and S0's and S2's document edits reverted
   (security-architecture §1, §3 and §5, the api-standards §6 note, account-lifecycle and
   database-design).

Any revert of S3a keeps one start-up call in `apps/web/src/main.tsx` that deletes the `ecms-offline`
database and `ecms.offlineWipeReport`, because a phone not opened since may still hold a copy. S4
is never reverted while the switch is on: an older API refuses `clientRequestId` with a 400
(§3.12), so queued items would be marked `refused`.

**Deferred, each needing its own GO:**
- the vehicle check (§8 Q4);
- payslips (§8 Q3);
- the person's photo in the copy (initials offline in v1, §3.6);
- notifications whose subject is the person only (approver notices name other employees, so v1
  holds none, §3.6);
- a `/hr/leave-requests/me` endpoint, which would also fix My Leave listing other people's requests
  for managers (pre-existing);
- an administrator's per-user list of grants;
- pushing revocation to open sockets;
- a short grace for the immediately previous refresh token, so a lost reply is not read as reuse
  (an auth design change, already proposed for the cross-tab race in
  `docs/12-planning/auth-account-lifecycle-design.md`'s review trail);
- Argon2id in place of PBKDF2 for the PIN wrap.

---

## 8. Questions for the owner, and his answers

**Answered on 2026-12-01.** Q1: «موافق». Q2: «لمسة بصمة واحدة». Q5: «مقبول». He also set the
rollout (OM10): «مقفولة لحد التجربة». Q3 and Q4 were not put to him: their defaults (no payslip and
no car list offline) stand, and each stays deferred (§7) until he asks for it.

1. **"If the session was closed".** The phone's copy, and the unsent requests with it, are deleted
   in these cases:
   - sign-out;
   - access closed by the employee or by an administrator;
   - a password reset, or a password change made on another device;
   - a stopped account;
   - offline use turned off in the company's settings;
   - the passkey that opens the copy removed;
   - offline use turned on for a fourth phone, which replaces the oldest;
   - the fifth wrong 6-digit app code;
   - an open more than 7 days after the 72 hours ended;
   - another account signing in on the same phone.

   The unsent requests are kept in three cases:
   - the session closed only because nobody used it for the inactivity period (30 minutes by
     default): the person signs in again, and the copy stays;
   - the session closed by the stolen-cookie check, which a reply lost on a weak network also sets
     off: the same;
   - the person's permissions changed: the saved data is deleted at once, and the unsent requests
     stay for the server to check again.

   Without the first, every offline period longer than the inactivity period would end with the
   unsent requests deleted; without the second, so would any reconnect whose refresh reply was
   lost. Do you approve keeping the unsent requests in these three cases? The recommendation is
   yes. On a no, the three cases delete everything
   too: the last row of the §3.8 revocation table revokes the grant, `permissionsChanged` also
   discards the queue, and S2 drops `logout { idle: true }`. §3.8 and §7 then go back to design
   review before S2.
   «يُحذف كل ما على الهاتف، ومعه الطلبات غير المرسلة، في الحالات الآتية: تسجيل الخروج، أو إغلاق
   الدخول من الموظف أو من المسؤول، أو إعادة تعيين كلمة المرور أو تغييرها من جهاز آخر، أو إيقاف
   الحساب، أو إيقاف الاستخدام دون اتصال في إعدادات الشركة، أو حذف البصمة التي تفتح النسخة، أو تفعيل
   الاستخدام دون اتصال على هاتف رابع فيحل محل أقدم الهواتف، أو إدخال رمز التطبيق خطأً خمس مرات، أو
   فتح التطبيق بعد أكثر من 7 أيام من انتهاء مدة 72 ساعة، أو الدخول بحساب آخر على الهاتف نفسه. وتبقى
   الطلبات غير المرسلة في ثلاث حالات: إذا أُغلقت الجلسة لعدم الاستخدام فقط، أو بسبب فحص أمني قد
   يسببه انقطاع الشبكة، فيُطلب تسجيل الدخول مرة أخرى وتبقى البيانات والطلبات؛ وإذا تغيّرت صلاحيات
   الموظف تُحذف البيانات المحفوظة وتبقى الطلبات ليراجعها النظام. التوصية: الموافقة. وإن لم توافق،
   يُحذف كل شيء في هذه الحالات الثلاث أيضًا. هل توافق؟»
2. **"Sent automatically".** After a disconnection shorter than the inactivity period, requests go
   with no step while the app stays open; if the app was closed or reloaded meanwhile, one
   fingerprint touch or the 6-digit app code unlocks them first. After a longer disconnection the
   server has closed the session, so the person confirms it is them before sending: one fingerprint
   touch; or the password, then the authenticator code for an account that uses one, then the
   6-digit app code for those who use the code. The alternative, sending with no step at all, would
   mean keeping sessions open for 72 hours: a live session is a credential, and keeping one alive
   would supersede ADR-039 (§3.15). Do you approve these steps before sending? The recommendation
   is yes. On a no, the design goes back to design review with an ADR superseding ADR-039 in part,
   before S3a; S2 is unaffected.
   «إذا انقطع الاتصال مدة أقصر من مدة عدم الاستخدام وبقي التطبيق مفتوحًا، تُرسل الطلبات دون أي خطوة،
   وإذا أُغلق التطبيق أو أُعيد تحميله في أثناء ذلك يلزم فتح القفل مرة واحدة بلمس البصمة أو برمز
   التطبيق المكوّن من 6 أرقام. وبعد انقطاع أطول من مدة عدم الاستخدام، يلزم تأكيد الدخول مرة واحدة قبل
   الإرسال: لمس البصمة، أو كلمة المرور ثم رمز المصادقة لمن يستخدمه ثم رمز التطبيق لمن يستخدم الرمز.
   والبديل إبقاء الجلسات مفتوحة 72 ساعة، ولا ننصح به لأن الجلسة المفتوحة تتيح الدخول دون كلمة المرور
   وتُضعف قاعدة الخروج عند عدم الاستخدام. التوصية: الموافقة. هل هذا مقبول؟»
3. **Payslips.** OM7's "anything with money" covers actions; it does not settle reads. May the
   employee **read** their latest payslip offline? The default is no, and a no changes nothing. On
   a yes, the latest payslip joins the allow-list after S4, as its own change reviewed against
   §3.6.
   «هل يظهر آخر كشف مرتب على الهاتف دون إنترنت؟ الافتراضي: لا يظهر.»
4. **The IT vehicle check offline.** It already meets §3.7's replay rule: a `clientRequestId`
   answered before any rule (`vehicle-check.service.ts:112-119`). Filling it offline needs the list
   of active cars on the phones of those who file it. That list is company data, not personal data.
   It would be an exception to OM4's "personal data only". May that list be kept on those phones,
   so the check can be filled offline? The default is no, and a no changes nothing. On a yes, the
   check joins the queue after S4, as its own change reviewed against §3.7.
   «هل نسمح بحفظ قائمة السيارات على هواتف من يملؤون فحص أجهزة السيارة، لملئه دون إنترنت؟ الافتراضي:
   لا.»
5. **The 72 hours and the phone's clock.** Offline, the phone counts the 72 hours with its own
   clock. Someone who deliberately sets the clock back each time before opening the app can keep
   reading the saved copy beyond 72 hours, until the phone next connects. Each opening still needs
   the employee's fingerprint, screen lock or code, only their own data is shown, and the server's
   clock applies at the next connection. No web app can prevent this; only a separate phone app
   could. Do you accept this? The recommendation is to accept it. On a no, offline mode is not
   built as designed: no slice after S1 starts, and the design goes back to design review with the
   native wrapper of §3.15 as the alternative.
   «يحسب الهاتف مدة 72 ساعة بساعته هو أثناء انقطاع الاتصال. من يُرجع ساعة الهاتف عمدًا قبل كل فتح
   يمكنه أن يواصل رؤية نسخته المحفوظة أكثر من 72 ساعة حتى يتصل الهاتف بالإنترنت، مع بقاء الفتح
   محتاجًا إلى بصمته أو قفل شاشته أو رمزه، ولا يظهر إلا بياناته الشخصية، ويُطبّق الخادم ساعته عند أول
   اتصال. ولا يمكن لتطبيق ويب منع ذلك؛ وحده تطبيق هاتف مستقل يستطيع. التوصية: القبول. وإن لم يُقبل،
   لا يُبنى الاستخدام دون اتصال بهذا التصميم، ونعيد دراسته على أساس تطبيق هاتف مستقل. هل هذا مقبول؟»

---

## Review trail

v1.0 (2026-11-30). Three drafts were judged on four criteria (correctness against the owner's
decisions, security, simplicity and delivery risk), each scored from 1 (fails the criterion) to 5
(fully meets it), so 5 for delivery risk means the lowest risk:

| Draft | Correctness | Security | Simplicity | Delivery risk (5 = lowest) | Total |
|---|---|---|---|---|---|
| Simplest MVP | 3 | 3 | 5 | 4 | **15** |
| Security-first | 5 | 5 | 2 | 2 | 14 |
| Employee UX | 4 | 3 | 3 | 3 | 13 |

**Base: the simplest MVP.** It changes no existing security decision beyond the two any offline
copy needs (the revocation bound of ADR-006 for data already on a phone, and the local unlock of
ADR-035 §6–§8; this document's §5.1): tokens, the inactivity rule and sw.js stay as they are. It
uses TanStack's `dehydrate`, `networkMode: 'always'`, the public-key write path, and one platform folder. Its
weakness was deciding wipe or keep from refresh codes, which lose the reason (§2). It had no
per-phone record for a lost phone either.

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
- The server-held escrow key (security-first and employee UX both had one): a new decryption
  secret per phone. Keeping the wraps through expiry gives the same recovery for the queue.
- Security-first's proof-of-possession challenge and signed sign-out endpoint: the hashed check
  secret and the existing logout suffice, because the check reveals one grant's answer only.
- Security-first's observed-time counter: like the high-water mark, it can count only time the app
  is running, so it closes none of the gap of §3.9 and adds a second record to keep.
- Employee UX's online idle lock: it would supersede the browser countdown of ADR-039.
- Employee UX's check that extends the 72 hours: it would let a thief keep the copy alive by going
  online.
- The simplest MVP's refresh-code change and its rule tied to `REFRESH_TTL_DAYS` (the refresh
  cookie's life, 7 days by default, `env.ts:137`): unneeded once the grant decides.

v1.1 (2026-11-30): the design review below and the changes it led to.

### Design review (2026-11-30, Full preset)

The design-review skill, Full preset, on this document. Reviewers run, per stage:
- A: `egm-zoom-out`;
- B: `egm-comprehension`;
- C: `egm-design`, `egm-structural`, `egm-style`;
- D: `egm-zoom-out`, with Stage A's findings;
- E: `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`.

Not run: none. Each stage's findings went through one verifier before triage. Stage E's fixes
changed §7 materially, so Stage E was re-run once, as step 7 of the skill allows (below). The
categories are the skill's (steps 5–6): a finding is dropped only under its rules (a)–(d);
accepted means true but needed only by a reader with no context, so nothing changes; declined
means a Nit recorded and not fixed.

**Counts.**

| | Findings | Duplicates merged | Dropped (a)–(d) | Fixed | Contested | Accepted | Declined | Open |
|---|---|---|---|---|---|---|---|---|
| A–C | 88 | 20 | 1 | 64 | 0 | 1 | 2 | 0 |
| D–E | 68 | 15 | 0 | 52 | 0 | 0 | 1 | 0 |

Stage E re-run (once, after the §7 rewrite): 54 findings, 16 duplicates merged, 0 dropped; 38 fixed (1 Blocker, 15 Majors, 22 Nits), 0 contested, 0 accepted, 0 declined, 0 open. Its main fixes: S1's photo call and refresh lock recorded as made with this design and ADR-042/043 as existing; the new setting's specs and labels; an optional `offlineEnabled`; the probe URL and transition table; `onBeforeLock`, `PendingSendsSheet`, `useSignOut`'s signature and `start.ts`; Q5's outcome on a no; S3a split into four PRs.

Dropped: AC:comprehension:13, under rule (b): ADR-035 §9 is already superseded by the merged
ADR-036; §5.1 says so.

**Fixed, A–C** (the 23 Majors; 41 Nits also fixed):
- The online idle sign-out reached the server as `logout` and would have wiped the copy:
  `logout { idle: true }` (§3.4, §3.11).
- Fixes needed today were held behind §8 and both ADRs: S1 waits for neither, and ADR-043 is only
  `networkMode`.
- The device usage report was unverified telemetry in the audit log: dropped.
- One auth PR holding every web change, with the PIN built first: S3a (fingerprint) and S3b (PIN,
  sized by the matrix).
- ADRs cited by bare number: §5's table, and ADR-035 §6–§8 quoted.
- Decision and slice ids collided: slices renamed S0–S4.
- "Refresh without presence" undefined: defined (ADR-039 decision 6).
- The state diagram missed the online paths into `locked`: redrawn.
- The clock residual did not follow from the formula: restated (§3.9).
- Strings without a gloss or a row: §3.14 completed.
- OM6 and Q2 understated the steps to send: the PIN user's password-then-PIN stated.
- A lost refresh reply read as theft would have wiped the copy: `refresh-reuse` keeps the grant.
- The 72 hours were not bounded in wall-clock time: stated, and put to the owner (Q5).
- Step 0 could sign out the next person: a sign-in drops its sign-out half.
- A brief online moment could empty or regress the copy: one record per key, stamped with its
  build.
- The queue could carry HR's direct edit: the kind refuses `employeeId`.
- No rejected alternatives recorded: §3.15.
- An offline open could stick at `unknown`: the bootstrap runs with `networkMode: 'always'`.
- Four wording overclaims (OM9's «everyone safe», the thief and the wipe, the deploy direction,
  the «locked» barrier) and OM5 recording an unapproved change: corrected, and OM5 marked pending
  §8 Q1.

**Fixed, D–E** (the 25 Majors; 27 Nits also fixed):
- «Sign out now» in the inactivity warning was recorded as inactivity and kept the copy: only the
  countdown sends `logout { idle: true }`, recorded as `idle-timeout-client`; the button uses the
  Topbar's `useSignOut()` and wipes (§3.4, §3.11).
- The one touch was narrowed to the bound passkey, blocking colleagues' passkeys, and two screens
  served one state: discoverable credentials, the PRF result used only for the bound credential,
  and one screen per connectivity state (§3.1, §3.4).
- Connectivity and `OFFLINE` had no interface: the module store, `setOnRequestOutcome`, S1 wiring
  `onlineManager`, and `errors.ts` wording a `TypeError` while offline (§3.8).
- S2's file list and wiring were incomplete: the controller, `auth.validation.ts`, `audit.ts`, the
  index, the audit labels, the dependency direction and the limiter keys (§3.11, §7).
- `PasskeySignIn.tsx` and the one-touch contract were missing: the `prf` input, the callback's PRF
  result, the autofill, and the gold portal unchanged (§3.4).
- Slice order unstated: S0 → S2 → S3a → S4 → S3b, with S3a's `runQueue()` seam (§7).
- S4's file list missed files, and the draft at lock had no slice: listed, and the draft is S4's.
- The regularization index would not exist in production: `regularizationIndexesReady()` and
  `offlineGrantIndexesReady()`, and the pending-day guard answers a same-id repeat (§3.11).
- No registry interfaces, and two owners for the route loaders: TypeScript interfaces in §3.1, each
  registration carrying its loader, and the pins importing every `modules/*/offline.ts`.
- Q1 and Q2 had no outcome for a no: each states it (§8).
- No rollback: "Rollback and turning it off" (§7).
- No specs for the routing that decides what is decrypted: `route-gate`, `require-auth-wiring`,
  `authSlice`, `offline-lock`, `sign-out-wiring` and the wipe cases (§6).
- The S0 fallback «re-add a passkey» is refused by `excludeCredentials`: remove first, then add,
  with `method.readd` (§3.3).
- A renewal whose `/auth/me` failed had no branch: App drops the token, and a copy goes to `locked`
  or the check (§3.8).
- The `idb.ts` API was unspecified and the punch key had no regression spec: the signatures, and
  the extraction as S3a's first PR with `device-key.spec.ts` (§3.5).
- A pending sign-out report did not stop the bootstrap: it now does (§3.8).
- Between S3a and S3b, phones without PRF were promised a PIN: no offer there until S3b, and
  `method.noPrf` no longer promises one.
- No test infrastructure for IndexedDB, locks or credentials in the node suite: `fake-indexeddb`
  and injected fakes (§6).
- File lists were not exact paths: every Files entry is a repository path, new files marked;
  Tests entries follow §6's location rule.
- Q1 asked the owner to accept an «only» list that left out six wipe causes: every case listed.
- Q2 hid the unlock after a reload and the authenticator code: both stated.
- S0's and S2's exits were not checkable: rewritten with a threshold, an actor and the right spec
  files.
- The Arabic questions dropped the defaults and recommendations: added.

Among the Nits fixed: S1 is three PRs and S3a three (the re-run made S3a four); the
`UserDeleted` grant handler and the `offlineCopyWiped` audit row were dropped; the guard spec is
named (`offline-guards.spec.ts`) and reads no `*.spec.*` file; strings are assigned per slice.

**Accepted:** AC:comprehension:8 (ESS, `<Can>`, gold customers, the captain's stops and reader scans
are ECMS vocabulary).

**Declined (Nits):**
- AC:zoom-out:9 and DE:zoom-out-D:7, the level of detail of the strings table and the file lists:
  ECMS designs carry them, and Stage E checks them against code. D's new point, the table called
  authoritative beside `i18n.ts`, is fixed: §3.14 is now the reviewed draft.
- AC:design:14: turning the setting off wipes each phone at its next contact (after sending its
  queue where a live session allows), which is what an emergency off is for.

**Open:** none.

**Escalated to the owner**, answered on 2026-12-01 (Q1 «موافق», Q2 «لمسة بصمة واحدة», Q5 «مقبول»; and the rollout, OM10):
- §8 Q1: which closes keep the unsent requests (widened in A–C; every wipe case listed in D–E).
- §8 Q2: the steps before sending after a disconnection (the PIN user's steps in A–C; the unlock
  after a reload and the authenticator code in D–E).
- §8 Q5: the clock residual of the 72 hours (added in A–C).
