# Offline mode — Design (v1.6, ACCEPTED as to §8 Q1–Q6, its two confirmations and OM10)

> **Status: ACCEPTED as to §8 Q1–Q6, its two confirmations and OM10; ADR-043 Proposed pending
> S0; ADR-044 Accepted.** The owner answered §8 on 2026-12-01 (Q1, Q2 and Q5 as recommended; Q3
> and Q4 were not put to him, and their defaults stand) and set the rollout (OM10: the switch ships
> off). The design review of the two ADRs (Review trail) then raised §8 Q6 (the PIN residual) and
> asked him to confirm how two of his answers are read (Q1's "oldest phone", Q2's steps); both were
> put to him on 2026-12-01, and he answered the same day, each as recommended: Q6 «موافق»
> (accepted), Q1's reading «اللي ما اتصلش من أطول مدة» (the phone least recently in contact with
> the server), Q2's reading «موافق». On 2026-12-02 he settled where OM10's trial runs: there is no
> staging, so it runs in production on named test accounts (`auth.offline.pilotAccounts`) while the
> switch stays off for everyone else (OM10, §3.13, §8). On 2026-12-06 he replaced S0's
> measurement of the PIN's PBKDF2 cost with a calibration on each phone when the PIN is set
> («الموبايل يقيس نفسه», §3.5, §8), and had turning offline use off on a phone warn first when its
> copy still holds unsent forms, as the sign-out does («أيوه، نفس التحذير», §3.3, §3.8, §8); a
> PIN typed in Arabic digits is read as the same PIN (§3.3).
> [ADR-043](../03-decisions/ADR-043-offline-copy-on-an-enrolled-phone.md) stays Proposed until
> slice S0's results are in (its acceptance condition 2; conditions 1 and 3 hold).
> [ADR-044](../03-decisions/ADR-044-mutations-fail-offline.md) (engineering-only) was accepted on
> 2026-12-01, once that review was complete, without waiting for ADR-043. Each has its index row,
> and where this design and an ADR differ, the ADR governs (§5). Slice S1 (§7) waits for neither
> §8 nor ADR-043: it fixes risks that exist today. Its items 1–3 are built with this design and
> may merge, ADR-044 being accepted; item 4, the platform sign-out, is its own PR before S2. The
> other slices follow §7.

The installed app opens on a phone **without internet**, for the person who signed in on that
phone before: it shows a locked, encrypted copy of their own data, marked with when it was last
updated, and keeps the attendance regularization requests they fill until the network returns. The
server stays the only authority for sign-in, time, permissions and every decision. Nothing the
phone stores is ever accepted as a sign-in or as a session; the check secret is a bearer secret
scoped to one grant (§3.8).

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
weak signal), who today meet the sign-in page when they open or reload the app without a network,
and can neither read their attendance and leave nor file a correction until the network returns
(§2).

### 1.2 Decisions

| # | Owner | Decision | Why |
|---|---|---|---|
| **OM1** | «يعني مينفعش تسجيل الدخول يبقي أوفلاين !؟» — accepted: the first sign-in on a phone is online, because the password is checked on the server. | The first sign-in on a phone, and every sign-in after the copy expired or was wiped, is today's online sign-in (password, TOTP where the account needs it, or the ADR-035 passkey). Opening the copy offline is a **local unlock**: it creates no session and no token, and is never sent to the server as a sign-in. Nothing the phone stores is ever accepted as a sign-in or as a session; the check secret is a bearer secret scoped to one grant (§3.8). | A password can only be checked where its hash is. Sessions are born in one place ([auth-account-lifecycle-design](./auth-account-lifecycle-design.md) §16.2); a second birthplace on the phone would be a credential the server never issued. |
| **OM2** | Accepted: after that, a person who signed in before opens the installed app without internet, unlocking it with the phone's fingerprint or screen lock, or a PIN they choose. | The fingerprint path uses the WebAuthn PRF extension on the person's **sign-in passkey** (§3.4); a **six-digit app PIN** is offered where that path is unavailable (§3.3). One method per copy. | PRF releases a secret only after the phone's own user verification, so the fingerprint is a cryptographic gate, not a screen that page script can skip. |
| **OM3** | Accepted: they see the last data saved, marked «آخر تحديث الساعة …». | A read-only copy. Every page drawn from it shows «آخر تحديث الساعة …» from the oldest query on the page; the day is added when it is not today, and the line turns amber after 24 hours (§3.6). | Attendance changes as reader scans arrive; a day whose scans have not synced must not read as absent. |
| **OM4** | Accepted: personal data only, encrypted on the device, wiped at sign-out. | The copy holds only data that is the caller's **by construction** (§3.6), plus the leave-type catalog that labels it, encrypted on the device (HPKE, §3.5). One function wipes it (§3.8); the platform sign-out (S1 item 4) calls it, offline too. | A list scoped by permission (My Leave's request list for a manager) would put other people's data on a phone. |
| **OM5** | Accepted: when the network returns the app checks with the server; if the session was closed, the account stopped or permissions changed, it closes and wipes the device copy. | A per-phone **offline grant** on the server answers wipe or keep before anything is unlocked (§3.8). A **deliberate sign-out** on the phone, a **decision about the phone or the account** (its session or copy removed by the person, an administrator's reset or force sign-out, a password change elsewhere) or a **stopped account** wipes the whole copy. Three cases keep the person's unsent forms, as the owner approved in §8 Q1 («موافق», 2026-12-01): a session closed **only by the inactivity rule**, or by the **stolen-cookie check** (which a reply lost on a weak network also sets off, §3.8), asks the person to sign in again and keeps the copy; **changed permissions** delete the cached reads at once and keep the unsent forms for the server to re-check. | The inactivity window (at most 1440 minutes) is always shorter than 72 hours, so read literally the rule would wipe the copy, unsent forms included, after any offline stretch longer than the window (30 minutes by default). |
| **OM6** | Accepted: forms that will be synced are filled offline and sent automatically when the network returns. | One closed **send queue** («بانتظار الإرسال», §3.7). v1 holds the attendance regularization request. It is sent from the open app as soon as a session is live. After a short drop there is no step while the app stays open, and one unlock after a reload. After a drop longer than the inactivity window the person first confirms it is them: one fingerprint touch, or the password (then the authenticator code where the account has one) and then, for a PIN copy with forms waiting, the PIN — approved by the owner in §8 Q2 («لمسة بصمة واحدة», 2026-12-01). He named only the fingerprint touch, so this reading was put back to him the same day, and he confirmed it: «موافق» (§8, confirmation 2). | ADR-039 is kept: offline use never moves the server's inactivity clock, so the session is closed when the person returns after the window, and something must reopen it. |
| **OM7** | Accepted: never offline — the phone check-in (the time must be the server's; an offline punch would trust a phone clock the employee can change), approvals, anything with money, anything that needs an immediate server answer. | Every mutation fails at once offline (`networkMode: 'always'`, ADR-044); only the send queue defers a write, and its list of kinds is closed by a spec (§3.10). | Before S1, TanStack Query paused **every** mutation while offline and resent it on reconnect, approvals and money screens included (§2). |
| **OM8** | «72 ساعة» | Offline access ends **72 hours after the last authenticated contact with the server**, counted from the server's time at that contact; offline, the phone counts the time since then with its own clock, under the rules of §3.9. After that an online sign-in is required. Every authenticated contact (a sign-in, or an online open that resumes a live session) slides the window; an anonymous check does not. `OFFLINE_MAX_HOURS = 72` is a contracts constant, not a setting. | The owner fixed the number. A person who signs in at least once every 72 hours never meets the limit. |
| **OM9** | «ولكل الموظفين» | Every account with an employee behind it and no external identity (ADR-017, ADR-027), with no role gating, in the installed app on a phone or tablet. The copy is the same set for an ordinary employee and an HR director. One organization switch, `auth.offline.enabled`, turns the mode on for everyone; it ships off (OM10), and while it is off only the pilot accounts of `auth.offline.pilotAccounts` have the mode. The emergency off is the switch off with that list emptied (§3.13). | Because the copy is own-data only, no role carries more onto a phone than the person's own data, which is why the mode needs no role gating. The system super-admin (no employee), gold customers and applicants are out. |
| **OM10** | «مقفولة لحد التجربة» (2026-12-01), on being told the mode needs trying on real iPhone and Android phones before everyone gets it, and that the build cannot be tried on a phone from here; and on 2026-12-02, on being told there is no staging environment (Railway has production only), that the trial runs in production on his own phones with named test accounts only (§8) | `auth.offline.enabled` ships **off** (default `false`). *As built (the decision of 2026-12-02):* the owner, or IT on his behalf, runs the phone QA script (§6) on one iPhone and one Android phone **in production**, with the switch **off**, on the test accounts named in `auth.offline.pilotAccounts` (up to 20 usernames, §3.13). While the switch is off, a listed account is treated exactly as if it were on, and every other employee is offered nothing. Once the trial passes, the switch is turned on for everyone on the settings page, and the list is emptied in the same visit, so that afterwards the switch alone is the emergency off (§3.13). Removing an account from the list, or emptying it while the switch is off, wipes its phones at their next contact. | The mode depends on what each phone's browser supports (PRF, persistent storage, Web Locks), which only real phones show (S0's matrix). With no staging, the switch itself cannot be turned on for a trial without offering the mode to every employee; the list keeps the trial to the testers. |

Decided on security and engineering grounds, recorded in ADR-043 and ADR-044 (§5), with the options
weighed in §3.15:
- No token is persisted (ADR-006 stands).
- The service worker still caches no API response (`apps/web/public/sw.js:9-14` stands, and its
  two specs with it); it changes only in when it replaces its cached shell (§3.6).
- The server's inactivity rule is unchanged (ADR-039 stands).
- One copy per phone: signing in with another account wipes the previous one.
- The mode needs Web Locks, IndexedDB and WebCrypto; a browser without them is not offered it.

---

## 2. How it works today

| What | Today | Where |
|---|---|---|
| Opening with no network | The bootstrap refresh is tried 3 times over about 4 s and ends `unavailable`. `bootstrapSession` returns `null` for that exactly as for `signedOut`, the app dispatches `signedOut`, and `RequireAuth` redirects to `/login` after a blank screen. | `apps/web/src/shared/lib/api-client.ts` (`REFRESH_RETRY_DELAYS_MS`, `refreshWithRetry`, `refreshAtBootstrap`); `apps/web/src/platform/auth/api.ts` (`bootstrapSession`); `apps/web/src/platform/app/App.tsx:89-102`; `apps/web/src/platform/router/RequireAuth.tsx:13-17` |
| Service worker | Caches the HTML shell (network first, re-cached at every successful navigation) and hashed `/assets/` (cache first, only once fetched), and deliberately **no API response**: «A cached API response is one user's data sitting in a shared browser profile». Pinned by specs. | `apps/web/public/sw.js:9-23,40-42,67-83`; `apps/web/src/platform/app/service-worker.spec.ts:167-178`; `apps/web/src/platform/app/installable.spec.ts:117-123,184-219` |
| Tokens | Access JWT (15 min) in memory only; refresh token in `ecms_refresh`, httpOnly, Secure, SameSite=Strict, path `${BASE_PATH}/api/v1/auth`, 7-day sliding. JS can neither read nor clear it. | `api-client.ts:1-25`; `apps/api/src/platform/auth/auth.controller.ts:33-51`; `apps/api/src/infrastructure/config/env.ts:136-137` |
| Inactivity | `auth.session.idleMinutes`, 10–1440, default 30, no off switch. The server revokes a stale session at its next renewal (`idle-timeout`, `AUTH_SESSION_IDLE`); only a person's renewal moves `lastUsedAt` (a refresh sent with `presence: false` rotates the token without counting as activity, ADR-039 decision 6). The web guard counts down and signs out locally, offline too; online its sign-out is a plain `POST /auth/logout`, recorded as `logout`. | `apps/api/src/platform/auth/auth.settings.ts:25`; `apps/api/src/platform/auth/auth.service.ts:845-884,949-955`; `apps/web/src/platform/auth/IdleSessionGuard.tsx` (`endSession`) |
| Why a session ended | A session already revoked answers `AUTH_SESSION_REVOKED` **whatever its reason**, checked before the inactivity rule; until 2026-12-23 so did the loser of two rotations at once, which is now taken on the previous token (ADR-006, amended); rows are TTL-deleted at `expiresAt`. A refresh code therefore cannot tell «stepped away» from «phone reported lost». Nothing is pushed to devices. | `auth.service.ts:837-842,921-924`; `apps/api/src/platform/auth/session.model.ts:53`; `apps/api/src/platform/notifications/notification.socket.ts:23-49` |
| Refresh across tabs | Serialized across tabs by S1's refresh lock, made with this design: `refreshOnce` runs each rotation inside `navigator.locks.request('ecms-auth-refresh')`, held for one request; a lock the browser refuses answers `unavailable` and sends nothing, and so does a wait for it longer than `REFRESH_LOCK_WAIT_MS` (15 s), while the rotation holding it is never cut short; without Web Locks each tab keeps its own single flight, as before. Before the lock, on 2026-11-25, every tab refreshed at once, the parallel rotations read as token reuse, and 13 sessions were revoked (recorded at `auth.service.ts:1027-1030`; the cross-tab race was the known limitation in `docs/12-planning/auth-account-lifecycle-design.md`'s review trail). Since 2026-12-23 the last used token is taken until the new one is exchanged; an older one still closes the session (ADR-006, amended). | `api-client.ts` (`REFRESH_LOCK`, `refreshOnce`, `sharedRefresh`); `apps/web/src/shared/lib/api-client.spec.ts` («renewals take turns across tabs»); `auth.service.ts:800-833` |
| Mutations offline | Before S1 (commit `fb475b7b`), no `networkMode` anywhere, so all 393 `useMutation` sites paused after the browser's `offline` event and fired on `online` — approvals and money screens included: an implicit default, held in memory and lost on reload. S1 (ADR-044, built with this design) runs every mutation with `networkMode: 'always'`, so one sent without a network fails at once and is never replayed (§3.8). | `apps/web/src/shared/lib/query-client.ts:15-33` at `fb475b7b`; `@tanstack/query-core` 5.101.2 `onlineManager.js`, `retryer.js:10-11,42-43` |
| A screen never opened online | Its lazy chunk is not cached. Before S1 the failed import was read as a stale deploy and the page reloaded — offline, into `/login`. S1 makes no reload until the api answers, and shows `pageNotSaved` instead (§3.8). | `apps/web/src/platform/app/stale-build.ts`; `apps/web/src/platform/app/ErrorBoundary.tsx`; `apps/web/src/main.tsx`; `App.tsx:25-71` |
| Sign-out | Scattered: Topbar, the idle guard, `onAuthLost`, the login page (which clears the cache at sign-in), two portal shells. Offline, `/auth/logout` cannot be reached, so the server session and the cookie survive. Per-account `localStorage` keys survive sign-out. S1 item 4 makes the deliberate sign-out one platform step for every account (§3.8). | As at `edd83b12`, before S1 item 4: `apps/web/src/platform/layout/Topbar.tsx:41-51`; `IdleSessionGuard.tsx:88-92`; `main.tsx:21-24`; `apps/web/src/platform/auth/LoginPage.tsx:51-58`; `apps/web/src/platform/navigation/NavPrefs.tsx:12-22`; `apps/web/src/platform/auth/passkeys.ts:117` |
| Browser storage | IndexedDB holds only the phone's attendance key (`ecms-attendance`, **one key a phone, not a person**), reached through `apps/web/src/shared/lib/idb.ts` since S3a.1. Drafts live in `sessionStorage` so they die with the tab. | `apps/web/src/modules/hr/attendance/mobile/lib/device-key.ts:1-43`; `apps/web/src/modules/it/mobile/vehicle-check-draft.ts:1-17`; `apps/web/src/modules/fleet/lib/draft-storage.ts:1-18` |
| Idempotency | API Standards §6 promises an `Idempotency-Key` store with a 24-hour replay; it is not built. The one client request id is the IT vehicle check's (`clientRequestId`, a unique index, a repeat answered before the car is judged). | `docs/04-standards/api-standards.md:87-90`; `apps/api/src/modules/it/vehicle-checks/vehicle-check.service.ts:115-119` |
| Regularization | Every ESS employee may file one. The same dialog and route serve HR's direct edit (D7), which names another `employeeId` and is approved in the same call. The duplicate guard is a non-atomic `findOne` over a non-unique index; the schema is `.strict()` with no client id. | `apps/api/src/modules/hr/ess-grants.spec.ts:42`; `apps/api/src/modules/hr/attendance/regularizations/regularization.service.ts:81-162`; `apps/api/src/modules/hr/attendance/regularizations/regularization.model.ts:57`; `packages/contracts/src/modules/hr-attendance.ts:1339-1352`; `apps/web/src/modules/hr/attendance/components/RegularizationDialog.tsx:13-22,40` |
| My Attendance's photo | Fixed with this design (S1). The page read the photo from `/hr/employees/:id/photo`, which needs `employee.view`, so an ordinary employee got a 403 and an audited `permissionDenied` on every visit. It now reads `useMyPhotoUrl()` (`/hr/employees/me/photo`), and a spec pins that. | `apps/web/src/modules/hr/attendance/pages/MyAttendancePage.tsx:53-60`; `apps/web/src/modules/hr/attendance/attendance-routes.spec.ts:155-158`; `apps/api/src/modules/hr/employee-management/employees/employee.routes.ts:316-322`; `apps/api/src/platform/rbac/rbac.middleware.ts:32-38` |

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
  shapeVersion: number; // raised with any change to the entry's contract type (§3.6)
  // an exact predicate, never a prefix; as built (S3a.2), asked about a moment, `now`
  matches: (queryKey: QueryKey, me: MeDto, now: number) => boolean;
  prefetch: (client: QueryClient, me: MeDto) => Promise<void>;
}
export const ME_SHAPE_VERSION: number; // the platform's version for the `me` record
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
starts registering fails them until the pin is edited and reviewed. `allow-list.spec.ts` also pins
each entry's `shapeVersion`, and `ME_SHAPE_VERSION`, beside a complete fixture of the entry's
contract type (`satisfies Required<Dto>`) and its hash, so a change to that type without a raised
version fails CI; specs are exempt from the
import guard (§6). `platform/offline` is the only code that touches the `ecms-offline` database,
and a source-guard spec says so.

*As built (S3a.2).* Each `modules/<module>/offline.ts` exports `registerOffline()`, the name the pin
spec calls, and `App.tsx` calls HR's beside `registerRecruitmentNavProviders()`. A read's predicate
takes the moment it is asked about (`now`), because HR's attendance months move with the Cairo day
(§3.6): the persister asks about the time of the write, the prefetch about the moment it starts
(a read's `prefetch` is given that moment and fetches the keys of it, never of a clock read after
its chunk has loaded) and its sweep about the time it runs, and hydration about the time the
record was written. A key two reads claim is claimed by
neither, so an ambiguous key is never written. A read registered again under its id replaces the
earlier one. The fetches the prefetches make are the screens' own: the hooks of the nine keys
take their key and fetch from one `…Query()` value beside them (`queryOptions`), in
`attendance-queries.ts`, `leave-queries.ts`, `home-api.ts` and `me-applications-queries.ts`, so
the copy is written under the very key the screen reads.

**Start-up.** Every offline trigger that is not a screen's starts in one place, `startOffline()`
(`apps/web/src/platform/offline/start.ts`), called once from `main.tsx` after
`startConnectivity()`. From S3a.3 it starts the `BroadcastChannel('ecms-offline')` listener (lock
every tab; close connections on `wipe`), the clock rules at boot and on `visibilitychange` (§3.9),
the open copy's lock for as long as the status is `offline` (§3.4), and the chunk warm (§3.6). From
S3a.4 it adds `persist()` at each launch (§3.5), `persist.ts`'s cache subscription, the prefetch
after each move to `signedIn` with a copy and every 15 minutes while online and visible (§3.6), and
the reconnect sequence on connectivity's return to `online` (§3.8). From S4 it registers the send
runner (`setRunQueue`, §3.7) and its triggers.
`start.spec.ts` pins each trigger with injected fakes, and that `main.tsx` calls `startOffline()`
once.

*As built (S3a.3).* `RequireAuth` draws what `route-gate.ts` answers for the status and the
location's path, and decides nothing itself; the statuses that existed before answer as they did
(nothing while `unknown`, the sign-in redirect, the first-login gate, and the session with
`IdleSessionGuard` and `PresenceHeartbeat`). An offline route matches as the router matches it: the
whole path, never a prefix, with the letter case and a trailing slash ignored. The first-login gate
is not asked while `offline`: it is a session's rule, and there is none. The two reducers make only
the moves the diagram draws (`copyLocked` from `unknown`, `signedOut`, `offline` and `locked`;
`copyUnlocked` only from `locked`) and ignore any other, so a lock another tab broadcasts never
locks a signed-in page. A locked page whose copy has gone (wiped from another tab) dispatches
`signedOut`: with no copy, the sign-in page is the screen.

*As built (S3a.3), the start-up chunk.* The unlock, the lock and what they import (`copy.ts`,
`prf.ts`, HPKE, the IndexedDB helpers, the unlock screen) are in the entry script, for every user,
on purpose: `start.ts` must run at boot, and `RequireAuth` must draw the unlock screen on a page
opened with no network. Offline, the shell is kept only with the files it names (§3.6), so the code
a locked page needs must be among them; in a lazy chunk, a deploy's new shell could be kept before
that chunk was cached, and the locked page would never open.

### 3.2 Who, where, and the switch

The offer depends on three conditions:
1. `me.offlineEnabled === true`. This is a new optional MeDto field, `offlineEnabled?: boolean`,
   which `buildMe` always fills: true when the switch is on for the account, `employeeId !== null`
   and `external === null` (the test `useHasEmployee` already makes, `apps/web/src/platform/home/home-api.ts:22-27`).
   The switch is on for the account when `auth.offline.enabled` is on, or, while it is off, when
   the account's username is in `auth.offline.pilotAccounts` (OM10 as built, §3.13); one server
   function decides it (`offline-grant.service.ts` `isSwitchedOnFor`).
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
Screen app keeps its own storage. Otherwise nothing is shown. *As built (S3a.2):* `installFirst` is
answered on a touch device only (`pointer: coarse`); a desktop browser, installed or not, is
offered nothing, since the mode is for phones and the string asks for the Home Screen.

The server enforces the first condition itself when it issues a grant, and again at every contact
(§3.8: the switch off for the account, a stopped account, lost eligibility), each through the same
`isSwitchedOnFor`, so the offer, the issue, the check and the renew cannot disagree about one
account. It cannot see the second or third, which only shape the offer.

### 3.3 Enrolment (`offer.title`, «استخدم التطبيق دون إنترنت»)

**Where it is offered.** A card on the welcome page under the punch card
(`apps/web/src/platform/home/WelcomePage.tsx:430`). It is shown per account on this phone;
`offer.notNow` hides it for 30 days in `ecms.offlineOffer.<userId>`, after which it shows once more,
as the passkey offer does (`passkeys.ts:113-142`). Unlike the passkey offer's, which ADR-035
decision 5 holds for thirty days on that browser, the offline offer's «not now» also ends at a
deliberate sign-out, which forgets the account on the phone (S1 item 4). A section
`security.title` in `apps/web/src/platform/account/SecurityPage.tsx` turns it on and off.

1. **Choose the method.**
   - `method.passkey` when passkeys are switched on (`GET /auth/passkeys` meta `enabled`) and
     `PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()`.
   - `method.pin` only when that path is unavailable: no platform authenticator, no PRF result
     (step 2), or passkeys switched off (§3.13). From S3b the path also counts as unavailable
     where the page is not the relying party's address (`pageMatchesRelyingParty`, below), since
     `get()` could only fail there: the PIN is offered instead. A request for the relying party's
     options that fails (a network blip, a deploy's `5xx`, a `429` from the renewal ceiling an
     office behind one address shares) says nothing of the phone: it is asked once more after
     3 s, and failing again nothing is offered on that page, as before S3b; the next page asks
     again (`use-offline-phone.ts` `readRelyingParty`, re-review of S3b). The PIN is never put in
     the fingerprint's place for it, since it would lock that copy by a PIN for its whole life
     on a phone the fingerprint could unlock (§4: the PIN only where PRF is unavailable). The PIN
     ships in its own slice (S3b, §7); before it, a phone or a deployment where the fingerprint
     path is unavailable was shown no offer.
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
   - Six digits, entered twice. The digits are folded to ASCII before anything else is done with
     them (`asciiDigits` from `@ecms/contracts`, the owner's decision of 2026-12-06): a phone set
     to Arabic types `٠`–`٩`, so a PIN set in one script opens in the other, and is never counted
     as a wrong try (§3.4) for being typed the other way.
   - Refused (`pin.weak`): one digit repeated, an ascending or descending run, the last six digits
     of the employee code, and the birth date as `ddmmyy` or `yymmdd` (from the cached summary).
     *As built (S3b, `pin.ts` `pinWeakness`):* a run wraps around (`890123` and `098765` are
     runs); the employee code means its digits, the last six, padded with zeros when shorter; and
     where the summary cannot be read, only the two patterns are checked. A weak PIN is refused
     before the enrolment awaits the calibration, derives or sends anything (the form may already
     have started the calibration, below, which only times random bytes).
   - The person proves they are present: the current password, and the TOTP code where the account
     has one, entered in `OfflineEnrolCard` or `OfflineSecuritySection` and sent with the grant
     (step 4). Otherwise anyone holding an unattended phone with a live session could set a PIN of
     their own on the owner's copy. The fingerprint path needs no such step: its proof is the
     account's own user-verified passkey answer (step 2). *As built (S3b, review):* the PIN's
     fields are text fields, never password fields, and a hidden, read-only field marked
     `autocomplete="username"` stands before the password, holding the account's email (else its
     username): Chrome and iOS AutoFill take a login form's username from that field, or else from
     the last text field before the password, which would be the PIN typed again (Chrome does not
     honour `autocomplete="off"` there). So no "save password?" prompt names the six digits, and
     nothing is filled into the PIN's fields. It is never typed, disabled or sent.
   - When the PIN is set, the phone calibrates PBKDF2's iteration count for itself (§3.5: about
     1 s on that phone, never below 600,000 iterations), and this takes a few seconds: the
     calibration starts in the background when the form is shown and is awaited at submit, so a
     mistyped password does not run it again, and the KEK is derived from the PIN with the count
     it found. The form says `pin.settingUp` meanwhile. The count, the salt and the KEK are made
     before the grant is issued (step 4), so a phone whose WebCrypto fails leaves no grant.
     *As built (re-review of S3b):* the form makes them ahead (`enrol.ts` `preparePinKey`), once
     its two PINs agree and are not easy to guess, while the password and the code are typed, and
     the enrolment uses that key when it was made for the PIN sent (otherwise it makes its own,
     before the issue, as above). The derivation takes about a second by design, and the server
     takes a TOTP code only within its own 30-second step (otplib's default window of 0, as at
     the sign-in page), so a code typed last would otherwise reach it a second or more later, be
     refused more often in the last seconds of its step, and spend one of the ten guesses the
     sign-in shares, with a `loginFailed` row. The key made ahead is held with the form, dropped
     with it, and never used for a second copy.
4. **Grant.** `POST /auth/offline/grants` sends
   `{ deviceLabel, unlockMethod, boundCredentialId?, password?, totpCode? }` and receives
   `{ grantId, checkSecret, serverTime, expiresAt }`. The server checks that `boundCredentialId` is
   one of the caller's passkeys, and for a `pin` grant runs the step-up that adding a passkey uses
   (§3.11). No challenge is needed: the proof and the grant travel in one request. A `passkey`
   grant carries no password or code, and a `pin` grant names no passkey (§3.12).
5. **The copy** (§3.5).
   - Build the key pair and wrap its private half.
   - Write the header.
   - Ask for persistent storage (`requestPersist()` in `apps/web/src/shared/lib/idb.ts`, §3.5).
   - Warm the offline route chunks.
   - Prefetch the allow-listed queries.
   - Show `enabled` ("Offline use is on…").

**Turning it off** (`turnOff`) first asks, when this phone's copy still holds forms in its send
queue, with the warning the sign-out gives (§3.8): `turnOffUnsent` and `wipe.unsentWarning`, with
their count read from the header before anything is sent, and a cancel changes nothing (the
owner's decision of 2026-12-06, «أيوه، نفس التحذير», §8; a copy of either method). It then sends
any queued form, calls `DELETE /auth/offline/grants/:id` for this phone's own grant, which revokes
the grant and not the session in use (§3.11), and wipes. **Changing the method** is turning it off
and on again.

*As built (S3a.4).* The card is `OfflineEnrolCard.tsx`, the section `OfflineSecuritySection.tsx`,
and what they decide and do is `enrol.ts` (`enrolOffer`, `enrolThisPhone`, `turnOffThisPhone`).
Each component draws nothing at all unless a session is live and `me.offlineEnabled` is true, so
with the switch off for the account (off, and the account not a pilot, §3.13) no header is read and
no request is made.
- `installFirst` and `addPasskeyFirst` are also shown only where the fingerprint path is
  available (passkeys on and a platform authenticator), since until S3b installing gives nothing
  else. «Not now» hides the card in each of its forms. From S3b, `installFirst` is shown wherever
  eligibility answers it, the passkeys unasked, since installing then always gives something;
  `addPasskeyFirst` stays the fingerprint path's.
- `rpId` is fetched before the tap, and nothing is offered on a page that is not the address the
  passkeys answer on (`pageMatchesRelyingParty`), where `get()` could only fail. The passkey list
  and `rpId` are asked for only once the header says this phone holds no copy, and only where
  something can be offered (`rpId` only where turning it on is), so a phone that holds a copy asks
  the server nothing here. A card hidden by «Not now» mounts nothing at all: no header read and no
  request.
- After the passkey's answer (`get()` is called inside the tap, before anything is awaited), steps
  4–5 run under the Web Lock `ecms-offline-enrol`, and a phone that already holds a copy enrols
  nothing. A copy that cannot be made deletes the database (`wipe.ts` `discardHalfCopy`, so the
  database is still deleted in one file) and revokes the grant. A revoke that gets no answer leaves
  the grant as a wipe report (step 0 of §3.8), which revokes it at the next contact, so no grant is
  orphaned there.
- An issue whose answer was lost (no answer, or a `5xx`) may still have made a grant, whose secret
  the phone never saw. The enrolment lists the person's grants and revokes the one marked
  `current` (this session's; the phone holds no copy, read under the lock). If that also gets no
  answer, the grant stays listed until it expires or the next enrolment from this session replaces
  it (`replaced`, §3.11).
- The evicted grant's revoke (`revokeFirst`), when it fails, is the failure told to the person, in
  the app's own words for the network or the server, never as the device's.
- The warm and the first prefetch are started and not awaited, so a slow network does not hold
  `enabled` back. `me` is written before `enabled` shows.
- A grant's `deviceLabel` is the kind of phone read from the browser (`iPhone`, `iPad`,
  `Android · <model>`, else `Phone`), never anything of the person. An iPad, whose Safari and Home
  Screen apps name a Mac by default, is told by its touch screen (`navigator.maxTouchPoints`). The
  fallback `Phone` (`UNNAMED_DEVICE_LABEL`), which the server needs non-blank, is shown on the
  Security page as `account.security.unknownDevice` in the person's language, never as stored.
- `turnOff`, whose revoke fails or gets no answer, changes nothing on the phone and says why. A
  revoke answered `404` (the grant already gone) is off all the same. Once off, this phone's grant
  leaves the section's list at once, before the header and the list are read again, so the copy
  just wiped is never read as `evicted`; and `enabled` is said only while the copy that tap made
  is still on the phone, so a turn-off in the same visit shows the offer again.

*As built (S3b), what the card and the section decide and do* (`enrol.ts`):
- `enrolOffer`, in this order: nothing unless the switch is on for the account and eligibility
  answers; `installFirst` straight from eligibility; nothing while the passkeys or the platform
  authenticator are still unknown, so nothing flickers; the fingerprint path (`addPasskeyFirst`
  for an account with no passkey, else `offer`) where passkeys are on and the phone has a platform
  authenticator; otherwise `offerPin`. The screens also turn `offer` into the PIN where the
  relying party is not the page's address, and after a passkey that gave no PRF result
  (`method.noPrf`, then `method.noPrfPin` and the form), the Security section in its `evicted`
  state too. A relying party that cannot be had, asked twice, shows nothing (step 1).
- `enrolThisPhoneWithPin(me, { pin, password, totpCode?, facts }, { revokeFirst? })` never
  rejects. The PIN is folded and judged first: `weakPin` with nothing done, and a PIN that is not
  six digits once folded is `failed`. Then, under the same Web Lock `ecms-offline-enrol` as the
  fingerprint path: a phone already holding a copy enrols nothing (`exists`), and an evicted
  copy's grant is revoked first; the phone's count (`pin.ts` `pinIterations`, the calibration the
  form started), a fresh 32-byte salt and the KEK; the issue
  `{ deviceLabel, unlockMethod: 'pin', password, totpCode? }`, the code folded to ASCII and left
  out when empty; then `makeCopy` with `pinSalt` and `pbkdf2Iterations`, and the steps after it as
  for the fingerprint (persistent storage, the warm, `me`, the first prefetch). The two methods
  share every step from the issue on (`enrolWithKek`), so a lost reply revokes the unseen grant,
  and a copy that cannot be made is discarded and its grant revoked, the same way for both. The
  step-up's refusals (`AUTH_INVALID_CREDENTIALS`, `AUTH_TOTP_INVALID`, `AUTH_ACCOUNT_LOCKED`,
  `RATE_LIMITED`) are `failed` with their `ApiError`, and made nothing; the screens word them as
  the sign-in page does. The password goes in the issue's body alone and is kept nowhere; the PIN
  becomes the KEK and is never stored or sent.
- `turnOffThisPhone` reads the header first and, when its `queueCount` is above 0, asks
  `confirmUnsent(count)` before anything is sent; a cancel answers `cancelled`, with nothing
  changed. Answered, it reads the header again (another tab may have changed the copy), then sends
  the queue, revokes and wipes as before. The Security section passes its question,
  `turnOffUnsent` and `wipe.unsentWarning` with that count, as the online sign-out asks
  `signOutUnsent` (§3.8). The count is the one read before the send, so a form the send then
  delivers is counted in the warning although it is not lost.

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
    ADR-043, §5.1).
  - PIN (S3b): `unlock.pin`, the PIN pad and [`unlock.pinAction`], and no `unlock.iosHint`. The
    digits typed are folded to ASCII (§3.3), and `PBKDF2-SHA256(PIN, pinSalt, pbkdf2Iterations)`
    unwraps the key, with the count recorded when the copy was made, whatever it is: a copy made
    under an older floor still opens, and its count rises only when the copy is next made (turned
    off and on, §3.5). Failures:
    - the 3rd wrong PIN starts a 30-second wait (`pin.wait`), with the pad disabled until it ends;
    - the 4th warns that the next wrong PIN deletes the copy and its unsent forms (`unlock.lastTry`,
      with their count), and so does the screen opened after four wrong tries;
    - the 5th wipes the copy, leaving the wipe report (§3.8). The page goes to the sign-in page
      with the notice drawn over it (`pin.wiped`, with `wipe.discarded` and the count when forms
      went with it). `pin.wiped` says the code was entered five times without opening the copy,
      which also holds for the wipe of a spent count (below).

    The counter and the wait are the header's (`failedPinAttempts`, `pinRetryNotBefore`), so the
    unlock screen, `PendingSendsSheet` (§3.7) and every tab share them. Every try is counted in one
    read and write of the header BEFORE its PIN is derived (review of S3b), so tries made at once,
    from tabs or from both screens, are each counted before any is answered and together never get
    past five, and a reload while a PIN is derived undoes nothing (the try stays counted: it fails
    closed); a try while the wait runs is answered at once, with nothing derived and nothing
    counted; a count of 5 or more already stored (spent: a 5th try cut short, even a right one,
    or a wipe that did not finish) wipes the copy on the next try, whatever its PIN, without
    deriving it, and the screens say so first (`unlock.spent`: the next try deletes the copy and
    its unsent forms, with their count, even with the right code), never `unlock.lastTry`, whose
    «a wrong code» would not hold (re-review of S3b); a right PIN starts the count again.
  - Then the clock rules run (§3.9), `me` and the query records are decrypted and hydrated (§3.6),
    and the status becomes `offline`.

*As built (S3a.3).*
- The last update the unlock screen shows is the copy's last **authenticated** contact,
  `expiresAt − 72 h` read on the phone's clock: every issue and renew sets `expiresAt` to the
  server's time plus 72 hours, and the anonymous check moves neither. The records that would date
  it exactly are sealed until the unlock, and the header's `lastContact*` fields move at a check
  too, which refreshes no data. The line follows `LastUpdated`'s rule (amber past 24 hours).
- The count of queued forms is not drawn until S4: it is always 0, and its words (`queue.chip`)
  are S4's.
- The clock rules are read from the header before the tap too, and again when the page comes back
  into view: an expired copy shows `expiry.ended`, a suspect clock `clock`, and neither offers the
  unlock. After a tap the screen says `notSaved`, `afterUpdate`, `method.noPrf` (a passkey that
  gave no PRF result) or, for any other refusal, `platform.auth.passkey.deviceFailed`; a dismissed
  prompt says nothing. `unlock.iosHint` is shown on iOS and iPadOS only, and `expiry.soon` as on
  the banner (§3.9).
- The unlock names the bound credential alone, and CTAP 2.1 then lets the authenticator leave the
  user handle out: an answer with none is accepted, because its credential id is checked and the
  handle was checked for that credential at enrolment, and one with a handle must name this
  account (`prf.ts`). Enrolment's discoverable request still requires the handle (§3.3).
- The banner's facts (the header's timing fields and the oldest `dataUpdatedAt` hydrated) are
  handed over by `openCopy` just before the status becomes `offline`, and dropped with the key
  (`open-copy.ts`), so the banner reads no header; it draws them only while the status is
  `offline`.
- The open copy's lock (`offline-lock.ts` `watchOfflineLock`) runs from `start.ts` for as long as
  the status is `offline`, on every route: not only the protected ones, since a copy left open on a
  route `RequireAuth` does not wrap (the sign-in page, which S3a.4's way into the saved copy leaves
  in the history) must lock too. It fails closed: a window it cannot read from the header, or clock
  rules that fail, lock the copy (`unreadable`) rather than leave it open while in view.
- Beyond an unlock under way, the key is held only while the status is `signedIn` or `offline`
  (`KEY_HOLDERS` in `copy.ts`). An open that finds the status no longer `locked` keeps the key
  under those two and drops it under any other (a sign-out while the prompt was open, which
  `start.ts` would never drop since the status has already left both); an open that rejects (an
  IndexedDB error, a record that would not open) drops the key, and clears what it hydrated unless
  a session came meanwhile.

*As built (S3b), the PIN's tries* (`pin.ts`, which the screens call):
- `unlockKeyWithPin(typed)`, the sheet's, holds the copy key in memory and changes no status;
  `unlockCopyWithPin(typed)`, the unlock screen's, does the same and then `copy.ts` `openCopy`.
  They answer `held` (or the open's own outcome), `wrong` (`left`, the wait it started, `lastTry`),
  `wait` or `wiped` (with the forms discarded). What is not six digits once folded is refused
  (`PinError` `shape`) and counted as no try; a copy that is not a PIN copy is `method`.
- `pinGate(header, now)` says where the tries stand on the phone's clock, for the screens and the
  count: how many are `left` and `lastTry`, the wait and its end, or `spent`. A stored count of 5
  or more is `spent`, whatever wait is stored with it: the next try wipes, whatever its PIN
  (above), and the screens draw `unlock.spent` alone (`PinPad.tsx` `pinTryLines`), never
  `unlock.lastTry` or `unlock.wrongPin`. A wait that would end more than 30 s from now was set
  before the phone's clock went back, and is over: the wait is a pause, not a lock.
- The count (`countTry`) is one `updateHeader`: refused while the wait runs, the wipe at a stored 5
  or more, otherwise one more try, with the wait from the 3rd (so the wait runs from the 3rd try,
  about a second before its answer). A count that cannot be written is no try: it rejects, and
  nothing is derived. A derivation that fails after the count leaves the try counted.
- At the 5th wrong PIN, and at a stored 5 or more, the forms still queued are counted from the
  header, the copy is wiped through `wipe.ts` with its report (sent at once when online), and the
  notice is set on `reconnect.ts` (`{ reason: 'pinLimit' }`, with that count) before the answer
  `wiped` comes back. A copy made again while the PIN was derived (another tab turned offline use
  off and on) is not the one tried: it is answered `noCopy` and not wiped, and a right PIN resets
  nothing of it.
- A right PIN whose reset of the count cannot be written still holds the key, and its try stays
  counted: the next right PIN resets it, unless that try was the 5th, when the count is spent and
  the next try wipes the copy, whatever its PIN (fail closed).
- The screens keep the header as each answer left it (`PinPad.tsx` `afterPinTry`). After a right
  PIN they show the tries starting again even when the open (the unlock screen) or the send (the
  sheet) then fails, and after a try that failed for another reason (the device, the storage) they
  read the header again, since the try may have been counted.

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

*As built (S3a.4).* `passkeyAssertion` takes the PRF result out through `prf.ts` `takePrf`, only
from an answer that names its user (a discoverable request always does) and only when it is
32 bytes. The hook keeps it for the callback only when the answer is the bound credential's with
the account's handle (`boundPrfFirst`), and zeroes it otherwise. The sign-in page reads the header
and turns the result into the copy key (`sign-in-copy.ts` `copyAtSignIn`, which re-reads the
header at the sign-in) before it dispatches `signedIn`. A result that does not open the key, or a
header that cannot be read within 3 s, signs in as today, except while this page holds the copy
key (the copy open, or its one touch under a session): then whose copy it is comes from the
store's `me`, with nothing read, and another account's sign-in is the switch at once. When
`prf` arrives while the autofill's field is in use, the hook re-arms the autofill at the next
freshness check once the field is free (`rearmsForPrf`). The library's own type of the extension
inputs predates `prf`, so the request is typed with the DOM's own type.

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
  form as an encrypted draft (`draft:<kind>`), never sent and restored when a dialog for the same
  day reopens. The
  saves run first because the status change below makes `RequireAuth` render `UnlockScreen`,
  which unmounts the dialog;
- sets the status to `locked`, drops the private key and calls `queryClient.clear()`;
- broadcasts on `BroadcastChannel('ecms-offline')`, so every tab locks the same way.

While `offline`, `RequireAuth` mounts neither `IdleSessionGuard` nor `PresenceHeartbeat`. The
copy's own lock runs from `start.ts` (§3.1) for as long as the status is `offline`, whatever the
route.

**`IdleSessionGuard` (S1 item 4).** Its one exit, `endSession`, served both the countdown (the
tick's `expired` branch) and the warning's «Sign out now» (`auth.idle.signOutNow`;
`IdleSessionGuard.tsx:157-159,191-198` as at `edd83b12`, before S1 item 4). The two are split:
- The countdown's `endSession` stays as it is: a plain `logoutRequest()`, recorded as `logout`, and
  no wipe. No close of a session revokes a grant by itself (§3.8), so the server needs no marker
  telling an idle sign-out from a deliberate one.
- «Sign out now» calls `useSignOut` instead (`apps/web/src/platform/auth/useSignOut.ts`, the
  platform sign-out of §3.8, which the Topbar uses too):
  `useSignOut(signInPath: string): { signOut: (whileAsking?: WhileAsking) => Promise<boolean>; confirmation: JSX.Element | null }`.
  `signOut` ends the session (`logoutRequest()`, or the pending sign-out when the server cannot be
  reached), clears the account's `localStorage` keys (S1 item 4), dispatches `signedOut`, clears
  the cache and goes to `signInPath`. It resolves whether that call signed the page out: `false`
  while an earlier tap's sign-out is under way, and, from S3a, when the person cancels the
  confirmation, so the guard hands its countdown back. Each caller renders `confirmation`, which
  stays null until S3a.4 makes it the `signOutOffline` dialog, and, from 2026-12-06, the
  `signOutUnsent` one too (§3.8). The Topbar passes `'/login'`;
  the guard passes its `signedOutPath` with `?reason=idle` removed, so a portal's people land on
  the portal's own sign-in. A deliberate sign-out from the warning therefore, from S3a, wipes the
  copy like the Topbar's (§3.8).
- While that confirmation is open, the guard's countdown runs on beneath it (2026-12-06), as it
  runs beneath the Topbar's: the guard passes `whileAsking`, which the hook calls as the question
  opens, with a way to take it down unanswered, and with null as it closes, before the sign-out
  goes on. Open, the tick renews on activity, since online the server's clock runs on while the
  person reads, but puts no warning up over the question: the question is the person's own
  sign-out, already asked, and the two `Dialog`s, each saving the page's scroll as it finds it and
  giving it back as it closes, could leave the page unable to scroll once both had closed (the
  re-review of 2026-12-06). With nobody answering by the end of the window, the tick takes the
  question down unanswered (a cancel: nothing wiped), that sign-out returns `false`, and the next
  tick ends the session through `endSession`, the copy kept. Closed, answered or taken down, the
  countdown stops again until that sign-out returns, so nothing renews or signs out beside a
  confirmed sign-out. From the tap until the question opens (the header read, at most 3 s) it is
  stopped too, as before.

Otherwise the guard signs out as today, and it never touches IndexedDB itself: the wipe is
`useSignOut`'s. Its one `flushSync` with its one `dispatch(signedOut())` stays, so
`idle-session-wiring.spec.ts` stands unedited. The in-memory key is dropped whenever the status
leaves `signedIn` or `offline`.

### 3.5 Storage and encryption

**One IndexedDB database, `ecms-offline`, schema v1, with two stores.** It is never Cache Storage,
never `localStorage`, and never `ecms-attendance`. It is opened through a small shared helper,
`apps/web/src/shared/lib/idb.ts`, extracted in S3a.1 from
`apps/web/src/modules/hr/attendance/mobile/lib/device-key.ts` (`openDb`, `inStore`, `keepFirst`
and `askToPersist`, at lines 66-104,142-161,188-196 as at `3c6654b0`, before S3a.1):
- `openDatabase(name, version, upgrade): Promise<IDBDatabase>`, closing on `versionchange`;
- `inTransaction<T>(db, stores, mode, run: (tx: IDBTransaction) => T): Promise<T>`, settled when the
  transaction completes, so a read and a conditional write can share one transaction (as
  `keepFirst` does);
- `deleteDatabase(name): Promise<'deleted' | 'blocked'>`;
- `requestPersist(): Promise<boolean>`, which returns the answer that `askToPersist()` dropped;
- `idbAvailable(): boolean`, the `typeof indexedDB` test `openDb` made (`device-key.ts:68` as at
  `3c6654b0`), for eligibility (§3.2).
- *(As built in S3a.1, beyond the list above.)* `IdbError`, with `failure`: `unavailable`, `open`,
  `refused` or `aborted`. A browser error the helper has to hand passes as it is: an open's or a
  delete's, an aborted transaction's, and that of the request `run` returned. Otherwise the
  rejection is an `IdbError`, a failed request that `run` did not return included (`refused`: the
  transaction's own `error` is set only at its abort, after the promise has settled), so a caller
  that needs a request's own `DOMException` returns that request or reads `.error` in its own
  handler. `device-key.ts` turns `IdbError` back into the messages it had, so its errors are
  unchanged. `upgrade` is `(db, oldVersion) => void`; what it throws aborts the upgrade and rejects
  the open.

`device-key.ts` then uses it too, so the phone's punch key moves onto it. That extraction is its own
PR, S3a.1, with a storage round-trip spec of `device-key.ts` (§6), because a regression
there loses the key and forces the phone to be registered again (`device-key.ts:24-27`). `idb.ts` is
the only file that calls `indexedDB` (§6, guards).

- **`header`**: one row, in plain text. It holds the account id, the grant id and its check secret,
  key material, timing fields and the count of queued forms; no API response and no name:
  - `v`, `grantId`, `checkSecret`, `userId`, `rpId`, `chunksBuild` (§3.6);
  - `unlockMethod`, `boundCredentialId?`, `prfSalt?`, `pinSalt?`, `pbkdf2Iterations?`;
  - `wrappedPrivateKey`, `wrapIv`, `publicKeyJwk`;
  - `lastContactServerAt`, `lastContactDeviceAt`, `expiresAt`, `highWaterDeviceAt`, `expired`;
  - `idleMinutes`, `failedPinAttempts`, `pinRetryNotBefore`;
  - `queueCount`.

  *As built (S3b), `copy-store.ts` `isCopyHeader`:* the method decides the key fields, both ways.
  A fingerprint header holds `rpId`, `boundCredentialId` and `prfSalt`, and nothing of the PIN; a
  PIN header holds a 32-byte `pinSalt` and a whole `pbkdf2Iterations` of at least 1, and nothing
  of the passkey, `rpId` included (it is optional in the type, and `prf.ts` refuses a header
  without it as `notPasskey`). A header that breaks either rule is refused as not a header
  (`format`). The method, the salts and the count are fixed for the copy's life; of the PIN's
  fields only the two counters move (`updateHeader`).
- **`records`**: key → envelope `{ v: 1, shape, enc, ct }`: `shape` is the shape version of the
  entry that wrote it (§3.6), `enc` the HPKE encapsulated key and `ct` the sealed bytes. There is
  no build stamp and no separate IV. The keys are:
  - `me` (the MeDto);
  - `query:<queryHash>` (one dehydrated allow-listed query each, §3.6);
  - `queue:<uuid>` (one queued form each);
  - `draft:<kind>` (a form left open at a lock; never sent, deleted once its own form takes it
    back, on opening or on filing; another form, a regularization of another day, leaves it).

**Public-key encryption, so the online app keeps the copy fresh without asking for an unlock.**
Most online opens resume through the cookie with no ceremony. If writing needed the unlock, the
copy would be refreshed only on the opens where the person unlocks it, and never by those resumes
(§3.15 rejects one symmetric data key for that reason).
- The copy key is an ECDH P-256 pair. Its private half is wrapped (`pkcs8`, AES-GCM-256, with
  `header.wrapIv`) under the KEK from PRF or the PIN.
- **Each record is sealed with HPKE** in base mode, single-shot (RFC 9180): the suite
  DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-256-GCM. Its `info` is the ASCII string
  `ecms-offline-v1`, and its associated data is the UTF-8 string
  `ecms-offline:v1:<grantId>:<recordKey>`, which mirrors platform-crypto's mandatory context
  (`docs/02-architecture/platform-crypto.md:37-46`), so a record cannot be moved to another key,
  grant or account. The envelope's `enc` is HPKE's encapsulated key.
- **Writing needs only the public half**; **reading needs the private half**, held as a
  non-extractable `CryptoKey` in memory while unlocked.
- HPKE is built in `copy-crypto.ts` on WebCrypto, with no new dependency, and checked against RFC
  9180's published DHKEM(P-256) test vectors (`copy-crypto.spec.ts`). WebCrypto is in Node 22 too,
  so the round-trip specs run in the node-only test suite (`apps/web/vitest.config.ts:1-16`).
- *As built (S3a.2).* RFC 9180's text prints the DHKEM(P-256, HKDF-SHA256), HKDF-SHA256 base-mode
  vector with AES-128-GCM only (Appendix A.3), but the JSON its Appendix A publishes the vectors in
  ([TestVectors]: `test-vectors.json` at commit `5f503c5` of `cfrg/draft-irtf-cfrg-hpke`) also holds
  the copy's own suite, AES-256-GCM (`mode 0, kem_id 16, kdf_id 1, aead_id 2`). The spec checks
  both, every intermediate value (the key pairs, `enc`, the shared secret, the key schedule, the
  first ciphertext and its opening); the AES-256-GCM vector runs with `COPY_AEAD` itself, so it
  pins what A.3 cannot, the AEAD's id in the suite id and the 32-byte key. The AEAD is a parameter
  of `copy-crypto.ts`'s HPKE so that A.3 runs through the same KEM, KDF and key schedule. Both
  vectors are copied byte for byte from that JSON; A.3's also agree with the appendix as printed
  in the CFRG draft's source (the RFC Editor's site could not be reached). The sealed bytes are
  the UTF-8 JSON `{"shape":<n>,"value":<record>}`, so a `shape` changed in the clear does not
  open, while the associated data stays the string above. A query record's `value` is the read
  that wrote it, the phone's time of the write and TanStack's dehydrated query (§3.6).

**The PIN's KEK (S3b; the owner's decision of 2026-12-06, «الموبايل يقيس نفسه», §8).** The KEK of a
PIN copy is a non-extractable AES-GCM-256 key that only wraps and unwraps, derived by
PBKDF2-SHA256 over the UTF-8 of the six ASCII digits (folded from what was typed, §3.3), salted
with `pinSalt` (32 random bytes, made for each copy), with `pbkdf2Iterations` iterations
(`copy-crypto.ts` `kekFromPin`; the PIN's bytes are zeroed once imported). The iteration count is
not a constant: each phone calibrates its own when the PIN is set, and the header records it.
There is no measured constant, and S0 measures nothing for it (§7).
- **The bounds** (`pin.ts`): `PIN_PBKDF2_TARGET_MS = 1000`, the time the count should take on the
  phone that sets the PIN; `PIN_PBKDF2_MIN_ITERATIONS = 600,000`, the owner's floor (OWASP's 2023
  figure for PBKDF2-HMAC-SHA256), so a slow phone takes longer than 1 s rather than less; and
  `PIN_PBKDF2_MAX_ITERATIONS = 6,000,000`, ten times the floor. The cap is an engineering choice
  made with S3b, not the owner's: the copy is only ever opened on the phone that calibrated it, so
  the cap bounds a probe that measured wrong (a coarse or broken timer, a short burst of speed),
  the same phone running slower at an unlock than at enrolment (battery saving, heat), and the
  length of the five tries. Above it, the person's wait would grow exactly as fast as a guesser's
  cost, while the residual of §4 is the size of the keyspace.
- **The calibration** (`calibratePinIterations`), over a fresh random 32-byte password and salt,
  never the PIN: each probe (`copy-crypto.ts` `pbkdf2Probe`) derives 256 bits with PBKDF2-SHA256,
  the KEK's own primitive and size, and is timed with `performance.now()`, which is monotonic
  (never `Date.now()`, which the person can move). It starts at 100,000 iterations and grows,
  `n = min(cap, n × clamp(ceil(300 ms / elapsed), 2, 8))`, while a probe takes under 250 ms, the
  cap is not reached, fewer than 8 probes have run and less than 4 s has passed. At the final size
  two more probes run, within the 4 s, and the fastest of the three counts (jank only adds time;
  at 250 ms a 1 ms timer is off by under 0.5%). The count is `n × 1000 / fastest`, rounded down
  to a multiple of 10,000 and held between the floor and the cap. The cap reached still under
  250 ms gives the cap; the 4 s spent before any probe reached 250 ms gives an estimate from the
  longest probe when it took 50 ms or more, and the floor otherwise. No clock, a reading that is
  not a number or runs backwards, or a failed probe gives the floor, and so does the cap reached
  with a reading of zero (no clock measures that). It never fails the enrolment. *As built (S3b,
  review):* only time in view counts (`document.visibilityState`). A probe waits while the page is
  out of view, and one the page left view during (the person switched to a password manager to
  copy the password, or the page was frozen) is timed again, up to 8 times, past which the count
  is the floor; the time out of view is left out of the 4 s. Without this, a probe that spanned a
  minute in the background would read as a very slow phone and give the floor for the copy's
  life.
- **When it runs.** Once per page (`pinIterations`): the PIN form starts it in the background when
  it is shown and awaits it at submit (§3.3). It takes about a second; the KEK's derivation then
  takes about one more.
- **The unlock** always uses the recorded count, whatever it is, as long as it is a whole number
  of at least 1: a copy made under an older floor still opens, and one above the cap too, since it
  is what the copy was made with. The count is never raised in place: re-wrapping would need the
  private key in a form that can be exported, which `copy-crypto.ts` rules out. It rises the next
  time the copy is made (turned off and on). Changing the count in the header is out of the threat
  model (someone who can write the origin's storage, §4).

**Never stored:**
- the access token, or anything else token-like (the refresh cookie is unreadable anyway);
- the PRF output, the PIN, the KEK;
- a server challenge;
- any API response in plain text.

**Eviction.** `persist()` is asked for at enrolment and at each launch (`start.ts`, §3.1); the
Security section shows the result (`security.persisted` or `security.notPersisted`). A browser
evicts an origin's storage whole, so an evicted copy leaves nothing on the phone to notice it by;
the server's grant list notices it instead. When the Security section's `GET /auth/offline/grants`
holds a grant marked `current` and this phone holds no header, the section shows `evicted` and
offers to turn offline use on again, which first revokes that grant as `turnOff` does. The copy's
queued forms are lost with it (§4). `current` marks the grant of the session in use, so this works
only while the session that last renewed the grant is still the one in use. After a new sign-in on
that phone, the evicted grant is listed as another phone's until it expires, and the person can
remove it.

*As built (S3a.4).* The section lists the phones on any device, so a lost phone can be removed
from a computer. This phone's row is marked and carries no `security.revoke`: there `turnOff`
stands for it, since it also wipes the copy here. The section asks `persist()` again when it is
shown on a phone holding the copy (the answer is the browser's, as at launch). Turning it on
again after `evicted` revokes the evicted grant inside the enrolment, after the passkey's answer,
so that no network call stands between the tap and `get()`. Removing another phone's copy also
closes that phone's session on the server, so the Sessions card beside the section is read again.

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

*As built (S3a.2).* Each key of rows 4 and 6 is a read of its own, because each holds its own
contract type and so its own shape version: `platform.myApplications` (row 2), `hr.mySummary`,
`hr.myAttendancePeriod`, `hr.myAttendanceSummary`, `hr.myRegularizations`, `hr.myLeaveBalances` and
`hr.leaveTypes`, each at version 1, and `ME_SHAPE_VERSION` 1 — 2 since «الأرقام» (8 December
2026), when `MeDto` gained `digits`: a copy saved before then reads `afterUpdate` until one online
open writes `me` again. `hr.myAttendancePeriod` is at 2 since 23 December 2026, when a scan gained
`place`, the person's own position at their own phone punch.

**Persisting** (`persist.ts`) uses TanStack's own `dehydrate`/`hydrate` from
`@tanstack/react-query` 5.101.2 on the one `QueryClient` (ADR-013: TanStack Query is the only cache
of server state). `@tanstack/query-persist-client-core` is not used: its persister writes the whole
serialized cache through a storage interface and restores it at start-up, while here each key is
its own record, encrypted to the public key, stamped with its entry's shape version, and restored
only after an unlock. What is left to write by hand is one cache subscription with a 2-s debounce
and the version check.
- **Writing.** On a `queryCache` success for an allow-listed key, wait 2 s, then dehydrate that one
  query (`shouldDehydrateQuery: (q) => q.queryHash === hash && isAllowed(q.queryKey, me) && q.state.status === 'success'`)
  and write its `query:<queryHash>` record, stamped with its entry's `shapeVersion` (§3.1).
  Because each key is its own record, a cache emptied at sign-in (`LoginPage.finish` calls
  `queryClient.clear()`, `LoginPage.tsx:56`) never overwrites a key it has not fetched again. `me`
  is written at every bootstrap and sign-in, stamped with `ME_SHAPE_VERSION`. When a prefetch
  finishes, records whose key is no longer allowed (a month that has left the window) are deleted.
  *As built (S3a.2):* nothing is written unless, at the write, a session is live, `me.offlineEnabled`
  is true, the phone holds a copy whose `header.userId` is `me.id` (another account never writes
  into it), the copy is not `expired` (its reads are rebuilt only once the flag is cleared, §3.8
  step 3b), and the query is not a `gcTime: 0` one; with no copy, no database is made. The sweep
  reads each key back from its record key, so it needs no unlock. It deletes nothing before what
  replaces it is written: once every prefetch has succeeded, the prefetch writes, at one moment
  (`writeQueryRecordNow`, without the persister's 2 s, which a page closed or a session ended
  within them would never reach; the persister then writes the same data again), the record of
  each key that succeeded during its run and that the allow-list claims at its start or at that
  moment, under the conditions above but for the `me` it was run for, as `persistMe` writes the
  `me` it is given, and sweeps at that same moment only once every one of them is written. The
  reads fetch the keys of the prefetch's start, so when the Cairo day turns during the run, in
  either order against a read's chunk loading, the `thisMonth` it fetched is no longer allowed,
  is not written, and nothing is swept; a key worked out from a clock read after the day turned
  is claimed at the end, is written, and is what replaces yesterday's month. So nothing is deleted
  when a prefetch fails, when a record is not written (the copy expired or went meanwhile, a write
  failed, the Cairo day turned after the months were worked out): the record it would have
  replaced stays until a prefetch succeeds, so the copy is never left without the current
  month. Every write of a query record, the persister's and the prefetch's, goes through one chain
  per key, so two writes of a key never land out of order. The header holds its own fields and
  nothing else: `createCopy` refuses any other field, and a `publicKeyJwk` that is not exactly
  `{ kty: 'EC', crv: 'P-256', x, y }`.
- **Reading.** After an unlock, each record whose `shape` is a version the running build declares
  for its entry is hydrated, with `defaultOptions.queries.gcTime: Infinity`, so a restored query
  with no observer is never garbage-collected while the copy is unlocked; the lock's
  `queryClient.clear()` removes them (§3.4). A record whose version the running build does not
  declare is not hydrated: offline the running build is the cached shell, which sw.js re-caches at
  every successful online navigation, signed in or not (`sw.js:67-83`), so it can be newer than the
  record. A page whose record was not hydrated shows `notSaved` in place of that data until an
  online open with a session rewrites it. If `me`'s version is not declared, the unlock screen
  shows `afterUpdate` and the copy stays locked until such an open. A deploy that raises no
  version leaves the copy usable. *As built (S3a.2):* a record's entry is the read whose id it
  sealed, and that read must still claim the record's key for the copy's `me` as of the time it was
  written, so yesterday's `thisMonth` opens offline today under its own key; a record whose read is
  gone, or that does not open (moved to another key, another grant, another copy key), is left
  stored and not hydrated; so is one in an envelope this build cannot read (another envelope
  version, written by a newer build while this shell was kept), one record at a time, so it never
  fails the whole unlock. A missing `me` record, or one of another account, shows nothing
  (`notSaved`); a `me` in an envelope this build cannot read is treated as an undeclared version
  (`afterUpdate`). `hydrateCopy` answers which records were hydrated, for S3a.3's unlock.

**Keeping it fresh.** After each move to `signedIn` with a copy, and at most every 15 minutes
while online and visible (`start.ts`, §3.1), `prefetch.ts` runs every registered prefetch. That
includes both months via `periodRange('thisMonth')` and `periodRange('lastMonth')`
(`apps/web/src/modules/hr/attendance/components/period.ts:70-80`), so the copy holds pages the
person did not open that day. `thisMonth` ends **today**, so its key changes daily. Offline, My
Attendance therefore offers only the periods present in the cache, under their cached keys.
*As built (S3a.2):* every prefetch is a request even when the cache holds the key fresh
(`fetchForCopy`, `staleTime: 0`), so a copy made after the screen was read still gets its record;
and the prefetch asks for nothing unless the phone holds an unexpired copy of `me`'s account and
`me.offlineEnabled` is true.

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

*As built (S3a.3).*
- `OfflineRouteBlocked` replaces the shell, as `pageNotSaved` does, and offers `common.backHome`
  (through the router, never a load) and `lockNow`, since the banner that carries the lock is the
  shell's.
- My Attendance offers each month the cache holds whole (its days and its figures, both under
  `me: 1`), the latest key of each month (yesterday's `thisMonth` and today's can both be held),
  newest first, labelled by its month, with no arrows, presets or typed range. The period it opens
  on falls back to the newest held, and with none held the page says `notSaved`. My Leave does not
  ask for its request list while `offline` (`useLeaveRequests` takes `enabled`). My Profile's card
  shows the code, the name, the job title, the department and the site, with the initials for the
  photo.
- `LastUpdated` draws nothing for keys that hold no data, and draws `stale` as a sentence of its
  own under the line. The home page `/` draws it above the greeting, for the summary card and the
  applications it shows. The banner's `banner` line is dated by the oldest `dataUpdatedAt` of what
  the unlock hydrated, and is `bannerPlain` when nothing dated was.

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
them. A drop before the warm finishes leaves the new build's offline routes uncached; such a route
shows `pageNotSaved` (§3.8), never a reload.

**The cached shell is replaced only once its code is cached** (`apps/web/public/sw.js`, S3a.3). The
page runs only once its entry script has arrived, so the page cannot repair a shell that names
code the phone does not hold. `networkFirstShell` therefore reads the new shell's HTML for the
assets it names under `BASE/assets/` (its entry script, stylesheets and `modulepreload` URLs),
fetches each into `ASSET_CACHE`, and only then `cache.put(SHELL_URL, …)`. If any fetch fails, the
previous shell stays cached; the current navigation still gets the new response. `VERSION` is
unchanged, and the worker still caches no API response.

*As built (S3a.3).* The shell is kept only when the answer is `ok` and this origin's own (`basic`),
and names at least one script under `BASE/assets/`, so an error or maintenance page served with a
200 never replaces it. Files that did arrive stay in `ASSET_CACHE` when another fails, so the next
open fetches only what is missing. The navigation waits for the check, as it waited for the
`cache.put` before; and a shell whose body breaks off after its headers fails the navigation over
to the cached shell, as the `cache.put` that read it did. **Left open:** the `install` handler
still adds the network's shell unchecked when a new `sw.js` installs (with `VERSION` unchanged it
lands in the same cache). S3a.3 changes only `networkFirstShell`, as this section says, so that
handler waits for the next change to `sw.js`; until then the window is a deploy that also changes
`sw.js` and drops before the page's own asset requests have filled `ASSET_CACHE`. `sw.js`'s header
says so beside its rule.

**Size.** Estimated at a few dozen kilobytes per record (two months of attendance days are about 62
rows), well under 0.5 MB in all; slice S0 measures it on real data.

**Load.** The prefetch makes the same nine GETs the offline pages make when opened, at most once
per 15 minutes per enrolled phone while the app is visible. Add one renew per online open with a
session and one check per reconnect. A phone that is not enrolled makes no new request.

### 3.7 The send queue

It is named the **send queue** in code and «بانتظار الإرسال» on screen, because "outbox" already
means ADR-008's server-side event tier (`docs/03-decisions/ADR-008-event-bus.md:17`).

**The rule for a kind** (ADR-043). A kind may join the queue only when all five hold:
1. the record's employee is the caller's own employee, and the caller files it;
2. it involves no money and no approval or decision;
3. nothing the person must see before filing comes from the server (no preflight, balance or
   availability answer), and waiting cannot change whether it is valid (no notice period or date
   window that a delay could cross);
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
  `queue.ts`'s `saveDraft(kind, values)`, and on opening it restores
  `takeDraft(kind, userId, accept)`, which deletes only a draft `accept` takes as the form's own.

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
`runQueue()` sends. For a PIN copy of this account, with a live session (S3b), the sheet shows the
pad and [`unlock.pinAction`] in place of the fingerprint and calls `pin.ts` `unlockKeyWithPin`,
which counts its tries on the header's counter and wait, shared with the unlock screen (§3.4):
`held` sends, and a wrong PIN, the wait and the last try read as on the unlock screen. The 5th
wrong PIN wipes the copy there too, the owner's own case (§8 Q1, «إدخال رمز التطبيق خطأً خمس
مرات»), although the person has just signed in with the password: the session stays, and the
notice says what went (`pin.wiped`, `wipe.discarded`).

**`PendingSendsSheet`** (`send-queue/PendingSendsSheet.tsx`) opens from the banner's `queue.chip`
or `queue.unlockToSend`. It lists the items, each with its date and state (`queue.waiting`,
`queue.awaitingSignIn`, `queue.refused` with the server's message, `queue.forbidden`), and offers
`queue.editResend` and `queue.delete` on a refused one. `queue.editResend` goes to the kind's
`editPath` (§3.1); HR's is `/attendance/me?resend=<id>`, where My Attendance opens
`RegularizationDialog` on the item's body with a new id.

*As built (S4), where the code departs from the text above or the text is silent.*
- **The kind's interface** (`send-queue/kinds.ts`). `schema` is a `BodySchema<Body>`, the
  `safeParse` a contracts schema answers, not `ZodType<Body>`: the web holds no zod of its own, and
  importing it would be a new dependency. A kind also names `titleKey`, the i18n key of its form's
  title, which `PendingSendsSheet` names an item by.
- **`header.queueCount`** is kept by `copy-store.ts` alone: the queue writes and deletes its
  records through `writeQueueRecord` and `deleteQueueRecords`, which count the `queue:` records
  again in their own transaction. `writeRecord` and `deleteRecords` are unchanged.
- **The plain text this page holds** is that of the items added in this page session, kept across
  a lock as this section says, and forgotten at a wipe (`wipe.ts`); any other item is read only
  while the copy key is held, and what the key opened is dropped with it. Each plain text is kept
  with the envelope it was read from or written as, and stands only while the record is still that
  envelope (each seal is a fresh HPKE encapsulation, so any tab's write makes a new one; the
  channel carries nothing of an item). A record another tab has written since (its runner marked
  the item `refused` or `forbidden`, or counted an attempt) is opened again with the key, and
  without the key it is sealed to this page: counted, offered the unlock, and never sent from the
  stale copy (S4 review).
- **Order** is the phone's `createdAtDevice`, ties by id, so every tab sends in the same order.
- **The runner sends only while online** (`notOnline` otherwise): a send could only fail, and the
  return to `online` runs the reconnect, which sends. A refusal is any 4xx but 401, 403, 408 and
  429 (the table names 400, 404, 409 and 422); an answer that is not one is retried as no answer.
  A refusal stops nothing behind it; no answer, a 5xx, 408, 429 or 401 stops the run. A body the
  running build's schema no longer takes is marked refused without a send, under the contract's
  `VALIDATION_FAILED`, which reads «بعض الحقول تحتاج إلى مراجعة.» (never «try again»: only
  `queue.editResend` or `queue.delete` moves it).
- **The server's message** kept with a refused item is the API's own text, as the online dialog
  shows it; an empty one reads as the app's wording of its code.
- **The sheet** offers `queue.delete` on a `forbidden` item too (editing it would not help), and
  reads a waiting item as `queue.awaitingSignIn` on a page that is online with no session.
- **The banner** draws the queue on a line of its own with a session and no copy open, online as
  well: `queue.chip`, or `queue.unlockToSend` when some items are sealed.
- **The dialog's rules** are in `modules/hr/attendance/components/regularization-form.ts` (the IT
  vehicle check's `vehicle-check-form.ts` is the precedent). A self-service filing that should wait
  but finds no copy of this account on the phone is sent, and offline that fails at once. HR's
  direct edit goes through the same `filingRoute`, which always answers `send` for it. A draft is
  taken only by a dialog of the draft's own day (`takeDraftOfDay`, through `takeDraft`'s
  `accept`), which restores it on opening and deletes it once that day is filed. A dialog opened
  for another day, from the punch card's `punchRegularize` or another row of My Attendance, files
  the day it was opened for, and leaves the draft as stored, neither restored nor deleted, opening
  or filing, for the dialog of its own day (S4 re-review: deleting it lost what was typed). There
  is one draft per kind, so a lock in that other dialog replaces it. Without the copy key nothing is
  taken, opening or filing: the draft stays for the unlock.
- **The punch card** imports the dialog statically, so it opens on `/` with no network: the
  attendance queries and api are in the start-up chunk through it, and `modules/hr/offline.ts`
  imports them statically too (an `import()` there would move nothing, and Vite warned so). It
  offers `punchRegularize` only where a filing could wait: the phone holds a copy of this account
  (`useFilingCanWait`, the queue's snapshot of the copy's plain header). Elsewhere, every account
  while the switch is off, the card says `punch` alone, as in S1.

### 3.8 Reconnect, revocation and wipe

**Connectivity** (`apps/web/src/platform/offline/connectivity.ts`, S1, ADR-044 decision 4) is a
module store fed by a pure state machine, `nextConnectivity`, with three states. `offline` means
the browser reports no network. `unreachable` means it reports one, but the api's `/health/live`
probe got no answer (nothing within 10 s, or nothing that is the api's own `{status: 'ok'}`).
`online` is neither. The two are «not online» alike and are treated the same everywhere; the
distinction only decides when to probe.
- **Its interface** is a module store, like `apps/web/src/platform/realtime/realtime-status.ts`:
  `connectivity.subscribe`, `getSnapshot` and `getServerSnapshot` for `useSyncExternalStore`;
  `useConnectivity()`; `isOnline()`; `askApi()`, one probe now whose answer moves the state, for a
  caller about to act on the network (a reload); and `startConnectivity()`, called once from
  `main.tsx`, which adds the window listeners, the probe and the `onlineManager` listener.
- **Inputs:**
  - the window's `online` and `offline` events, and `navigator.onLine` for the initial state;
  - request outcomes. The api client stays free of store imports: `setOnRequestOutcome(handler)`,
    registered in `main.tsx` like `setOnAuthLost` (`api-client.ts`), reports `reached: false` for
    a `TypeError` (JSON that is not the api's envelope, such as an edge proxy's own error body,
    included) or a `SyntaxError` (an HTML page read as JSON), and `reached: true` once an answer's
    body is read (the envelope, text, blob or binary), error codes included. A request this page
    aborted reports nothing;
  - the probe (below).
- **The probe** is a `GET` of `healthLiveUrl()` (`api-client.ts`): `VITE_API_BASE_URL` with its
  trailing `/api/v1` removed, plus `/health/live`. So `/ecms/api/v1` probes `/ecms/health/live`,
  `/api/v1` probes `/health/live`, and the dev default probes the API's own port. The API serves
  that path at the root and under `BASE_PATH` (`apps/api/src/app.ts:197-212`), and sw.js never
  intercepts it. It is sent without the api client, with no cookie and `cache: 'no-store'`. Only a
  2xx whose body is the api's own `{status: 'ok'}` is an answer, because a captive portal or a
  proxy's maintenance page can answer any URL with a 200 of its own; anything else, or nothing
  within 10 s, is none. One probe runs at a time, and everyone who asks meanwhile shares its
  answer. It runs every 30 s while not online and the page is visible, when the page comes back
  into view, when a request meets no answer while `online`, and when a caller asks (`askApi()`).
- **A request that gets no answer asks; it does not decide.** While `online`, a request with no
  answer only starts the probe, and only the probe's silence leaves `online`: one request's failure
  can be its own, such as a heavy report that outruns the proxy's timeout while the api answers
  everything else. A probe's silence is outweighed by an answer the api gave meanwhile. Before
  `startConnectivity()` has run there is no probe, and the request's own word stands.
- **Transitions.** The initial state is `online` when `navigator.onLine` is true, `offline`
  otherwise. The pure `nextConnectivity` is unchanged by the rule above, which decides only what
  reaches it; `connectivity.spec.ts` pins every row, and the store's wiring:

  | Input | From `online` | From `unreachable` | From `offline` |
  |---|---|---|---|
  | The browser reports no network (`offline`, or `navigator.onLine` false when re-read on `visibilitychange`) | `offline` | `offline` | `offline` |
  | The browser reports a network (`online`, or `navigator.onLine` true when re-read) | `online` | `unreachable` | `online` |
  | The api answered: a request's answer, or a probe's `{status: 'ok'}` | `online` | `online` | `online` |
  | The probe got no answer (a request with no answer reaches the machine only through the probe) | `unreachable` | `unreachable` | `offline` |

- **It drives** TanStack's `onlineManager.setEventListener` (from S1), so a query that holds data
  pauses on it instead of failing. That also covers a page opened already offline, which receives
  no `offline` event. A query with nothing cached runs with `networkMode: 'always'`, set per query
  in `query-client.ts` from what the cache holds for its key: it fails, its screen shows its error
  and its Retry, and it loads itself on reconnect, because a paused first load reads as loaded and
  empty. The session bootstrap query sets `networkMode: 'always'` itself: it handles a missing
  network itself (`refreshAtBootstrap` ends `unavailable`), so a page opened offline is never left
  paused at `unknown` behind a blank `RequireAuth`. A read somebody awaits in a handler
  (`fetchQuery`; every caller in the app awaits it) runs with `networkMode: 'always'` too, set in
  `query-client.ts` whatever the cache holds, and a fetch of its key already under way, paused or
  a refetch in flight on the data held (which runs in the default mode, so its retry can pause), is
  cancelled rather than joined: paused, its promise would neither settle nor fail, and the handler
  would finish by itself once the api answered again. The two screens that awaited a `refetch()` a
  person had asked for (the ATM legacy history's «تراجع», the crew board's type colours) read with
  `fetchQuery` instead; a read of theirs that fails leaves the rows they hold on screen. No other
  call site sets `networkMode` (ADR-044 decision 5).
- **It replaces toasts.** The query cache's error toast is skipped while `onlineManager.isOnline()`
  is false; one banner says it instead (`OfflineBanner`, in `AppShell.tsx` and `PhoneShell.tsx`).
- **No reload without the api's word.** `reloadIntoNewBuild()` (`stale-build.ts`) refuses while
  not online, and within its cooldown. Otherwise it asks the api (`askApi()`) and reloads only on
  its answer, because a network can be gone while the browser still says it is there. Silent, the
  reload is called off (`onReloadCalledOff`), and the cooldown is spent only by a reload actually
  made. The one top-level `ErrorBoundary` (`main.tsx`), which sees every lazy import, each
  module's route bundle included, shows `pageNotSaved` full screen when the failed import came
  while not online, or when the reload is called off for want of an answer. That screen offers
  `common.backHome`, which goes to `/` in place (a history entry and a reset of the boundary, never
  a load, because a load offline ends on `/login`); the phone's back gesture also resets it. It
  reloads only once connectivity is `online` **and** the api has answered a probe
  (`loadOnceTheApiAnswers`), because React keeps a failed lazy import for the life of the page. A
  boundary with a fallback of its own keeps it.
- **What a failure with no answer says** (ADR-044 decision 2). The api client records, as each
  request is sent, what a failure with no answer will mean (`unansweredAs` in `api-client.ts`),
  and `errors.ts` words it; `navigator.onLine` is never read when the error is worded, because by
  then the browser may report something else:
  - `notSent`: the browser reported no network as the request was about to go, whatever its
    method. It never left: `OFFLINE` (`actionNeedsConnection`, «هذا الإجراء يحتاج إلى اتصال
    بالإنترنت.»).
  - `outcomeUnknown`: a write (any method but `GET`, `HEAD` and `OPTIONS`) that left and met no
    answer, a dropped connection or a page that is not the api's. It may have been done:
    `OUTCOME_UNKNOWN` asks the person to check before trying again, and never says it was not
    done. With no `Idempotency-Key` store (API Standards §6), a repeated create is a second record.
  - Anything else keeps today's wording: a `TypeError` (a read with no answer, or a programming
    error) reads `NETWORK`.

  The words are held in `errors.ts`'s own `FRIENDLY` table, because the global toast runs outside
  React (§3.14).
- **A write the page makes on its own** (not on a person's tap) declares its own `onError`, so the
  global toast never reports a failure the person did not cause; it is not retried, and runs again
  the next time its effect does (ADR-044 decision 5). In S1 that is the inbox's mark-read when a
  notification is opened from a push
  (`apps/web/src/platform/notifications/pages/NotificationsInboxPage.tsx`): the effect gets its own
  `useMutation` with `onError: () => undefined`, and the row's mark-read button keeps `readOne`
  and its toast. A notification opened from a push while offline stays unread until it is opened
  again online. A request the page sends by itself as somebody edits or opens a form, whose answer
  is only drawn, declares `onError: toastUnlessUnanswered` (`query-client.ts`): a failure that met
  no answer while not online is not toasted, because the banner says it; one that met none while
  online (a gateway's 504, a blip) has no banner, so it is toasted, worded `NETWORK` because it
  changed nothing; and the api's own refusal still is. In S1 those are the HR contract
  previews (`contract-queries.ts`; a candidate's print, a tap, keeps the toast) and the
  notification rule's check (`RuleEditor.tsx`).

**Refresh is serialized across tabs.** `refreshOnce` runs inside
`navigator.locks.request('ecms-auth-refresh')`. The cookie jar is shared, so a waiting tab sends
the cookie already rotated and gets its own token: no parallel rotations, so no reuse revocation
from them, in browsers with Web Locks; elsewhere the per-tab single flight stays (the offline mode
itself requires Web Locks, §3.2). A lock the browser refuses answers `unavailable` and sends
nothing. The wait for the lock is bounded: a tab that has waited `REFRESH_LOCK_WAIT_MS` (15 s)
answers `unavailable`, sends nothing and asks again later, so one rotation hung on a stalled api
cannot hold every other tab's renewals and page loads with it. The rotation that holds the lock is
never cut short, because ended while it may still reach the server, its reply would be lost (below).
It is in `api-client.ts` for every user, made with this design (S1, §7).

**A lost reply no longer reads as reuse** (since 2026-12-23, ADR-006 amended). If a rotated token's
reply is lost (the request reached the server, the answer did not come back), the phone keeps the old
cookie, and the server takes it until the new one is exchanged. The reconnect sequence refreshes once,
under the lock. A cookie further behind still closes the session as `refresh-reuse`; because that does
not revoke the grant (below), it costs a sign-in, never the copy or the queue.

**The sequence.** It runs once across tabs, under `navigator.locks.request('ecms-offline-reconnect')`,
with the outcome broadcast. It runs at every app open with a copy or a pending wipe report, on
returning to `online`, and on a successful sign-in.

**A sign-out made without the network** (the platform sign-out, S1 item 4, for every account,
with or without a copy). When `/auth/logout` cannot be reached (the page is not online, so it is
not tried, or it failed: no answer, a `5xx`, or a `401` for a token the silent refresh could not
renew or for no token at all), `useSignOut` signs the page out all the same and leaves a pending
sign-out, `localStorage['ecms.pendingSignOut']`, which holds no grant data and nothing personal
(`apps/web/src/platform/auth/pending-sign-out.ts`). A logout refused as `AUTH_SESSION_REVOKED`
leaves none: the session its token names is already closed (signed out in another tab, for one),
and by then the jar's cookie may be another person's sign-in, which a completion would log out.
The pending sign-out is completed through the phone's own cookie: a refresh with `presence: false`
(a renewal that does not count as the person's activity, ADR-039 decision 6), and if renewed,
`POST /auth/logout`, which revokes the session and clears the cookie. It runs before the bootstrap
at every app open, and again when connectivity returns to `online`, once across tabs: under the
Web Lock `ecms-pending-sign-out` (in the tab's own queue without Web Locks), and the mark is read
again once the lock is held. A sign-out that left it while the page was online tries it once more
at once (`useSignOut`): a logout refused while the api still answers changes no connectivity, so
no return to `online` would come on that page.
- While it is pending the bootstrap does not run: the status is `signedOut`, so the next person on
  a shared phone is never resumed into the previous session, whatever the completion's own refresh
  answered. `main.tsx` sets it before the first render, so the sign-in page shows at once, offline
  too, and `bootstrapSession` itself returns `null` while one is pending.
- A successful sign-in drops it first: the new sign-in replaced the cookie, so refreshing and
  logging out would end the new person's session. It is dropped where each answer that opens a
  session lands (`apps/web/src/platform/auth/api.ts`: the password, the TOTP code, the passkey and
  a portal's code), before the passkey offer, and each such sign-in is sent in its turn with a
  completion, under the same lock: a refresh answered after the sign-in's would put the old
  session's cookie back, and the logout after it would clear the new one. A sign-in that only asked
  for the TOTP code, or was refused, replaced nothing, and leaves it.
- It is cleared once the logout has answered, a refused refresh or the logout's own `401` included
  (the session is already closed), or the sign-in has dropped it. No answer, or a `5xx`, leaves it
  for the next trigger. A logout done whose answer was lost is completed by the next refresh, which
  is refused as revoked (never read as reuse).
- Every other tab of the browser signs out as soon as it is left, offline too: the `storage` event
  of `ecms.pendingSignOut` (`startPendingSignOut`), so none goes on showing the account. The tab
  that completes it signs out once more. A sign-out that closed the session at once leaves no mark,
  so it announces itself the same way: `ecms.signedOut`, written and removed at once
  (`announceSignOut`). A tab signed out by either drops its token too.
- It is left only for the session behind the cookie. Each sign-in that opens a session marks itself
  the browser's latest (`localStorage['ecms.latestSignIn']`, a random value, nothing personal, kept
  across sign-outs), where it drops the mark; a page holds the latest it found when it loaded, or
  the one it made since. A page that no longer holds it shows a session another sign-in has
  replaced in the jar (a tab that missed that session's sign-out, asleep in the background):
  `useSignOut` there signs only that page out, and leaves no mark and announces nothing
  (`holdsLatestSignIn`). A completion would log the later sign-in's person out, and the tabs that
  show their session are not the ones signing out.

**At an app open, App's bootstrap is step 1** (S3a). Its query runs only when no sign-out is
pending (S1 item 4: with one pending the page starts `signedOut`, and the query never runs on that
load) and once step 0 has settled. On `null`, App drops any token the renewal left
(`setAccessToken(null)`): a renewal whose `GET /auth/me` then failed also returns `null`
(`bootstrapSession` in `apps/web/src/platform/auth/api.ts`). With a copy, the status becomes
`locked` when not online, and step 2 runs otherwise. Without a copy, `null` is today's
`signedOut`.

0. **A wipe the phone made itself is reported first.** Every wipe decided on the phone without the
   server (a deliberate sign-out, an account switch, the PIN limit, an open more than 7 days after
   expiry) leaves the wipe report, `localStorage['ecms.offlineWipeReport'] = {grantId, checkSecret}`;
   it holds nothing personal.
   - Send `POST /auth/offline/check { grantId, checkSecret, wiped: true }`, at once when online and
     otherwise at the next trigger. It revokes the grant as `wiped-on-device`.
   - The report never ends a session (that is the pending sign-out's), so a report still waiting
     after someone else's sign-in only checks.
   - The report is cleared once the check has answered.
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
   - If this page holds a live session, send the queue first (`runQueue()`). Only a wipe that
     leaves this phone's session live can: the setting turned off, lost eligibility, the bound
     passkey removed, or the grant replaced by a newer phone's. Every other wipe also closes the
     sessions. As built (S4 review): the runner sends what this page can read, the forms added in
     this page session (§3.7) and, with the copy key in memory, the rest; the step no longer asks
     for the key itself.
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
| Account no longer eligible: no employee, or an external identity (§3.2) | `wipe`, and the grant is revoked (`not-eligible`) | `closed` |
| `auth.offline.enabled` off for the account: off, and its username not in `auth.offline.pilotAccounts` (OM10) | `wipe`, and the grant is revoked (`offline-disabled`) | `closed` |
| Server now > `expiresAt` | `keep`, `expired: true` | — |
| The user's `permissionVersion` ≠ the grant's | `keep`, `permissionsChanged: true` | — |
| Otherwise | `keep` | — |

The account is checked before the grant's own revocation, so a suspended employee is told
`accountStopped` whichever hook revoked the grant first. `permissionVersion` is bumped by
`rbac.service.ts` `invalidateUser` (`apps/api/src/platform/rbac/rbac.service.ts:1285-1288`) on every
change to the person's roles, a role's permissions, or their delegated grants. A deploy can raise it
with no administrator's edit: the role syncs that run at start-up raise it for every holder of a
role whose keys they change (`addSystemRoleGrants` on the employee self-service role, which every
eligible employee holds; `dropRetiredKeysFromRoles`; `ensureManagedRole`), so such a deploy answers
`permissionsChanged` on every enrolled phone at its next contact (§4).

The check **never** moves `lastContactAt` or `expiresAt`: only an authenticated renew does, so
bringing a phone online without signing in extends nothing.

**What revokes a grant.** Only decisions about a phone or an account do, each where that
decision is made (ADR-043 decision 8); no close of a session revokes a grant by itself, and
`revokeSession` and `logout` carry no grant logic. Each revocation is audited as
`offlineGrantRevoked` with the recorded reason. A revoked grant is never revived, so the first
revocation's reason stays. Every hook records the reason its caller already passes (the reason
`revokeAllSessionsForUser` or `passkeyStore.removeAllForUser` is given; `revokeOwnSession` records
`user-revoked`; `removeOne`, whose caller gives none, records `passkey-removed`), so no mapping
table exists, and `admin-password-reset`, which removes passkeys and then sessions
(`apps/api/src/platform/users/user.controller.ts:102-103`), is recorded the same whichever hook
runs first. The phone is never told the recorded reason; it is told only `closed` or
`accountStopped` (above).

| Trigger | Where | Recorded reason |
|---|---|---|
| Sign-out on this phone: the Topbar, or «Sign out now» in the inactivity warning | the phone wipes its copy and reports it, `check { wiped: true }`, sent at once when online and otherwise at the next contact (step 0) | `wiped-on-device` |
| Another wipe the phone decides itself: an account switch, the PIN limit, an open more than 7 days after expiry | the same report; on a grant already revoked it changes nothing | `wiped-on-device` |
| The person removes another phone's copy | `DELETE /auth/offline/grants/:id`, which then also closes that phone's linked session | `user-revoked` |
| The person closes another phone's session on the Security page | `revokeOwnSession` (`DELETE /auth/sessions/:id`), which revokes the grant whose `sessionId` is that session in the same call | `user-revoked` |
| The person turns offline use off on this phone | `DELETE /auth/offline/grants/:id` of the caller's current grant: the grant only | `user-revoked` |
| Password changed on another device | `changePassword`: every grant except the one linked to `ctx.sessionId` (`auth.service.ts:959-981`) | `password-changed` |
| Suspend, archive, exit (`UserStatusChanged`, `auth.service.ts:1126-1135`); an administrator's password reset, TOTP reset, TOTP required, force logout (`user.controller.ts:95-147`) | `revokeAllSessionsForUser` — every grant of the user, including those whose session already closed | the reason passed: `user-suspended`, `user-archived`, …, `admin-password-reset`, `admin-totp-reset`, `admin-totp-required`, `admin-force-logout` |
| Delete (`UserDeleted`) | the `passkeyStore` removal hook, which the existing handler already reaches (`auth.service.ts:1153-1156`), for a fingerprint grant; `status()` at the next contact for a PIN grant (the account is not active). As built (S2): `softDelete` announces `UserStatusChanged` `archived` before `UserDeleted` (`user.service.ts` `softDelete`), so the archive's hooks (`revokeAllSessionsForUser`, the passkey removal) reach every grant too, and whichever arrives first records its reason | `user-deleted` or `user-archived`, or `user-not-active` |
| A contact finding the account not active | `status()` | `user-not-active` |
| The bound passkey removed: by the person, or by ADR-035 §8's bulk removals | `passkeyStore` removal hook | `passkey-removed`, or the bulk removal's reason |
| A fourth active grant | `issue`, or the renew of an expired grant while three others are active, a session's grants counted once (§3.11) | `replaced` |
| A new grant from the same session (a retried or repeated enrolment: one session is one phone's storage, which holds one copy) | `issue`: that session's other grants, every one but the one whose request began last (§3.11) | `replaced` |
| The setting turned off | `status()`, at the grant's next contact | `offline-disabled` |
| Eligibility lost (no employee, or an external identity) | `status()`, at the grant's next contact | `not-eligible` |
| Inactivity (`idle-timeout`, the server's rule; the browser's countdown, a plain `POST /auth/logout` recorded as `logout`) and the stolen-cookie signal (`refresh-reuse`) | **nothing**: the session closes and the grant stays (§8 Q1, approved) | — |

**Wipe** (`wipe.ts`, `wipeDeviceCopy()`) removes the copy and nothing else:
- Delete the `ecms-offline` database (`deleteDatabase` in `idb.ts`). If the delete is blocked,
  broadcast `wipe` so the other tabs close their connections, then retry.
- Drop the in-memory key and call `queryClient.clear()`.
- When the wipe was decided on the phone, write the wipe report of step 0 (`{grantId, checkSecret}`).
- **Never** touch `ecms-attendance`, the service-worker caches, `ecms.theme` or `ecms.locale`.
  The account's `localStorage` keys (`ecms.nav.recent.<userId>`, `ecms.offlineOffer.<userId>`,
  `ecms.session.lastActivityAt`) are the platform sign-out's to clear (S1 item 4), not the wipe's.
  Active-branch and filter memories hold no personal data and stay, and so do the two account keys
  the sign-out keeps on purpose (S1 item 4).

It is called from:
- the deliberate sign-out, `useSignOut` (§3.4: the Topbar, and «Sign out now» in the inactivity
  warning), when this phone's copy is the signed-in account's (`header.userId === me.id`): online,
  after `logoutRequest`, with its report sent at once, and, when that copy holds forms not yet
  sent, only once the person has confirmed `signOutUnsent` (the owner's decision of 2026-12-06,
  below); not online, after the `signOutOffline` confirmation (`SignOutOfflineDialog.tsx`, the
  hook's `confirmation`), leaving the wipe report beside the pending sign-out. Any other sign-out,
  a portal account's included (no portal account is eligible, §3.2), is the platform's and touches
  no copy;
- a `wipe` answer;
- the PIN limit (the 5th wrong PIN, on the unlock screen or in `PendingSendsSheet`, §3.4), leaving
  the wipe report, sent at once when online;
- an open more than 7 days after expiry (§3.9), leaving the wipe report;
- turning offline use off (§3.3), and, when the copy still holds forms not yet sent, only once the
  person has confirmed `turnOffUnsent` with `wipe.unsentWarning` (the owner's decision of
  2026-12-06, «أيوه، نفس التحذير», below);
- an account switch, leaving the wipe report.

It is **not** called from `IdleSessionGuard`'s countdown or from `onAuthLost`: `onAuthLost` keeps
clearing memory and, with a copy, starts the sequence (as built, only on a page with a session:
see «An auth loss» in the as-built notes below).

**One copy per phone.** When `LoginPage.finish` (`LoginPage.tsx:51-58`) finds
`me.id !== header.userId`, it shows `switchAccount` (with `wipe.unsentWarning` when forms wait, S4)
before dispatching `signedIn`.
- Cancel logs out the new session (`logoutRequest()`).
- Confirm wipes, and its report (`check { wiped: true }`) is sent at once.

A different account never inherits the copy, the queue or the grant.

*As built (S3a.4), where the code departs from the text above or the text is silent.*
- **The account switch at the sign-in page** is asked for any account on the staff sign-in page
  (`LoginPage.tsx`), before anything of the new account is shown. Its cancel ends the new session
  through `useSignOut.ts` `endSessionHere` (its logout, or the pending sign-out when the server
  cannot be reached), not a bare `logoutRequest()`, so a cancel without a network still closes
  that session. **At an open**, a resumed session of another account than the copy's is not
  resumed: the status becomes `signedOut` and the bootstrap's token is dropped (below), nothing is
  logged out or wiped, and the sign-in page puts the switch to the person. This applies only when
  `me.offlineEnabled` is true, so a portal or ineligible account resumes as before.
- **The bootstrap's token is the bootstrap's to drop**, not App's on `null`. A renewal whose
  `GET /auth/me` failed drops the token it set in `bootstrapSession` (`api.ts`
  `dropBootstrapToken`), and the account switch at an open drops it the same way. Neither drops a
  token a sign-in has set since the bootstrap began: `/login` is open while the bootstrap is out
  (its renewal retries for seconds on a weak network), and a sign-in there can set its token and
  still be finishing (its copy read, its passkey offer) when the bootstrap answers. A `null`
  bootstrap leaves any token alone, with or without a copy. So does a wipe on a page with no
  session (step 4): every way to such a page drops the page's own token (a refusal, a renewal
  whose `me` failed, another account's session, a sign-out), so one it holds is a sign-in's still
  under way, on the sign-in page or the sheet, which is not the copy's to end.
- **Step 1 at a reconnect** uses the renewal without presence (`presence: false`), so it never
  counts as activity (ADR-039), and is skipped while a sign-out is pending.
- **Step 2, `keep`, on an open copy whose reads were just deleted** (`expired`,
  `permissionsChanged`): the copy closes to the sign-in page (`signedOut`, the key dropped, the
  cache cleared) rather than staying `offline` with reads the phone no longer holds. With its
  reads still there, it stays `offline` with the sheet, as above.
- **A renew whose answer never came** (no answer, or a `5xx`) may have spent the server's
  once-only `permissionsChanged` (S2 review), so this page reads the next answer it hears for that
  grant as `permissionsChanged`.
- **Step 4 with a live session** (the switch turned off, lost eligibility, the bound passkey
  removed, the grant replaced) shows the reason screen and wipes, but stays on the page instead of
  going to `/login`: those wipes close no session.
- **Two tabs** share each answer on the channel `ecms-offline-reconnect`: a tab whose turn comes
  after another tab's answer, heard after it asked, takes that answer instead of asking again.
  Each tab still renews its own access token. Before and after are the tab's own count of runs
  and of answers heard, never the phone's clock (§3.9): a clock set back can neither hand a run an
  old answer nor stop its refresh. The answers on the channel carry no time.
- **A blocked delete.** The wipe empties the header and the records first (`copy-store.ts`
  `clearCopy`), so a delete another connection blocks leaves nothing to read. It then tells the
  other tabs and asks for the delete once more, waiting at most 3 s. A header read slower than
  the wipe's 3 s still leaves the report when it answers (unless another report is waiting by
  then), so the grant of a wipe the phone decided is still revoked at the next contact.
- **An auth loss** (`main.tsx` `onAuthLost`) on a page with a session clears memory (`signedOut`,
  the cache) and starts the sequence, as above. On a page showing the copy (`offline`, `locked`)
  it changes nothing and starts nothing: that page holds no session, and the refused refresh was
  made for it (step 1's own, or the pending sign-out's completion), whose trigger runs the
  sequence. Starting it again there would refresh again, be refused again, and loop. The sequence
  also takes a refusal it heard after a run was asked as that run's answer (as it takes a check's
  answer), so no wiring can make it refresh twice for one refusal. That order is the tab's count of
  runs, as above, so a clock set back after a refusal never stops a later run's refresh.
- **The sign-in-again sheet's sign-in** is the copy's account's only when it is the account of the
  copy open on the page (its `me`, no read needed). With no copy open the header says, and a header
  that cannot be read within 2 s is read as another account's: the switch is asked, never a sign-in
  over the copy. The switch is the sequence's (`reconnect.ts` `switchAccount`: the wipe, its report
  sent at once, the cache cleared, then `signedIn`; `keepCopy`: `cancelAccountSwitch`).
- **The deliberate sign-out fails closed.** For an account that can hold a copy
  (`me.offlineEnabled`), a header that cannot be read within 3 s is read as its copy: not online
  it is asked about, and the wipe runs either way (on a phone with none it deletes nothing).
  Online, an unreadable header asks nothing (the count of forms waiting is unknown): the logout is
  sent, then the header is read again and, still unreadable or this account's, wiped. The header
  is read before anything is sent, and only for an account that can hold a copy: not online since
  a cancel must change nothing, and online, from 2026-12-06, to count the forms waiting (below).
  Any other account is signed out at the tap with nothing read first: online the logout, as before
  S3a.4 (a copy of its own found after it still goes), and not online the pending sign-out, as S1
  item 4 leaves it, a copy of its own left from before (the switch turned off since) being wiped by
  the next contact's check.
- **The online sign-out warns before it wipes forms not yet sent** (the owner's decision of
  2026-12-06, «أيوه، حذّر قبل المسح», §8). Online, when the signed-in account's copy still holds
  forms in its send queue (the header's `queueCount`: every form there whatever its state, the ones
  waiting to be sent, sealed ones awaiting `queue.unlockToSend` among them, and the `refused` and
  `forbidden` ones not yet edited), `useSignOut` asks before anything is sent: the same
  `SignOutOfflineDialog`, its `unsent` variant, says `signOutUnsent` (that signing out deletes the
  saved copy, never that there is no connection) and `wipe.unsentWarning` (that those forms go with
  it) with the count read from that header, the one the decision was made on (the dialog reads it
  nowhere else). A cancel changes nothing at all: no logout, no
  wipe, no key forgotten, nothing announced to the other tabs, and the inactivity guard takes its
  countdown back. Confirmed, the sign-out goes on as above: the logout, then the header read again
  and the wipe, with its report sent at once. If the network went while the header was read or the
  question was open, the logout is not tried: the sign-out is left pending and the wipe report
  beside it, as one made without the network. With none waiting nothing is asked, and the logout
  follows the read at once, so the common case still ends the session at the tap but for that read
  (milliseconds where IndexedDB is healthy, at most 3 s). The count is the one read at the tap: a
  form another tab queued between that read and the wipe goes with the copy unasked. While either
  question is open from the inactivity warning's «Sign out now», the guard's countdown runs on
  beneath it, with no warning put up over it (§3.4): online the server's clock runs on while the
  person reads, so activity there renews the session, and with nobody answering by the end of the
  window the guard takes the question down unanswered, a cancel, and signs out as its countdown
  does, the copy kept.
- **Turning offline use off warns the same way** (S3b, the owner's decision of 2026-12-06,
  «أيوه، نفس التحذير», §8), for a copy of either method. On the Security page, when this phone's
  copy still holds forms in its send queue (the header's `queueCount`, as above), `turnOff` asks
  before anything is sent: `turnOffUnsent` (that turning it off deletes the saved copy) and
  `wipe.unsentWarning` with the count read from that header; a cancel changes nothing (no send, no
  revoke, no wipe). Confirmed, it goes on as before: the queue sent, this phone's grant revoked,
  the copy wiped (§3.3). Before, it wiped without a word whatever its page could not send: sealed
  forms awaiting the unlock, and refused or forbidden ones not yet edited.
- **Who wipes says so first, never after** (`wipe.ts`'s rule): `wipe.unsentWarning` before a
  sign-out made without the network (`signOutOffline`), before one made online while forms wait
  (`signOutUnsent`), before turning offline use off while forms wait (`turnOffUnsent`), and
  before an account switch; `unlock.lastTry`, with the count, before the 5th wrong PIN, and
  `unlock.spent`, with the count, before a try on a spent count (§3.4). Two say it after, with
  `wipe.discarded` and the count: the reason screen of a wipe the server answered, which nobody on
  the phone decides, and the PIN limit's notice (`pin.wiped`), whose warning was the last try's
  (or the spent count's).
- **The sign-in page asks about the copy before the passkey offer**: a password sign-in of another
  account meets the switch first, and after a confirmed switch the offer waits for the next
  sign-in.
- **Reading the header costs a wait** where IndexedDB is slow: a null bootstrap waits for it (at
  most 2 s) before `signedOut`, since that read decides between `signedOut`, `locked` and the check;
  and every staff sign-in waits for it (at most 3 s) before the session is shown, since the switch
  must come first. It is milliseconds where IndexedDB is healthy; no synchronous signal says
  whether a copy is there.
- **A renew's `permissionsChanged` or `expired` whose reads could not be deleted** is read as
  `permissionsChanged` at the next answer for that grant (the renew spent the server's flag). A
  check's delete that fails moves the page as if it had worked (an open copy closes): the check
  spends nothing, so the next one says it again.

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
`lastContactDeviceAt`, and resets `highWaterDeviceAt` to that same `lastContactDeviceAt`, so a
clock put right at a contact is not then read as one set back.

**On the phone** (`clock.ts`, pure, tested by table):
- `effectiveServerNow = lastContactServerAt + (Date.now() − lastContactDeviceAt)`. A clock that
  was already wrong at the last contact cancels out: both terms read the same clock.
- **Expired** when `effectiveServerNow ≥ expiresAt`.
- **Clock suspect** when `Date.now() < highWaterDeviceAt − 5 min` or
  `Date.now() < lastContactDeviceAt − 5 min`. Offline unlock is then refused with `clock`. Nothing
  is deleted, because the person may be innocent. `idle-session.ts:58-73` is the precedent for not
  trusting a clock that jumped (it clamps a future activity time).
- `highWaterDeviceAt` is the largest device time seen since the last contact. It is updated at
  each unlock, every 60 s while unlocked, on lock and on `visibilitychange`, and reset at each
  contact (above).
- The rules are checked at boot, at unlock, every 60 s while unlocked, and on `visibilitychange`.

**Announced.**
- Always: `unlock.until` on the unlock screen and the banner.
- In the last 24 hours: amber, `expiry.soon`.
- In the last 6 hours: red; `expiry.last`, with the count, when forms wait (S4), and `expiry.soon`
  otherwise.

*As built (S3a.3).* The banner says `unlock.until` and warns while the status is `offline`, whatever
the connectivity: the copy stays open until it locks or a session returns. `expiry.soon` is a line
under the strip, amber in the last 24 hours and red in the last 6, read again every minute. The
time shown is `expiresAt` as the phone's own clock will read it, with the day when it is not today.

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

The owner accepted this residual (§8 Q5, «مقبول», 2026-12-01).

### 3.10 Never offline

| Action | How it is kept online |
|---|---|
| The phone check-in | It needs a server challenge bound to the session and purpose, the WebAuthn assertion and the device signature (`apps/api/src/modules/hr/attendance/mobile/mobile-punch.service.ts:633-693`). It never goes through the queue: a spec forbids `apps/web/src/modules/hr/attendance/mobile/**` from importing `platform/offline/send-queue`. Offline, the card (`apps/web/src/modules/hr/attendance/mobile/components/MobilePunchCard.tsx`, drawn by `MobilePunchCardView.tsx`) shows `punch` (S1) and, from S4, `punchRegularize`, which opens the queueable regularization, where the phone holds a copy of this account (the filing can wait there; elsewhere it would fail at once offline, so `punch` stands alone). |
| Approvals and decisions, HR's direct regularization edit among them; anything with money (loans, adjustments, payroll, fuel and Fleet money, purchase requests, gold); the captain's stops; the security routes; leave requests; IT tickets; cancellations | `defaultOptions.mutations.networkMode = 'always'` in `apps/web/src/shared/lib/query-client.ts` (ADR-044): offline they fail at once with `actionNeedsConnection` and are never replayed. The kind registry is closed: `send-queue/kinds.spec.ts` pins the registered kinds to `['attendanceRegularization']`, so a new kind needs an edit to the spec and a review against the rule of §3.7. |
| Anything that needs an immediate server answer | Same two controls. |

### 3.11 Server changes

**New collection `offline_grants`** (`apps/api/src/platform/auth/offline-grant.model.ts`), named
like `sessions` and `passkey_credentials`.

| Field | Meaning |
|---|---|
| `userId`, `employeeId` | Owner |
| `sessionId` | The session that last issued or renewed it: `revokeOwnSession` of that session revokes the grant, and the list marks it `current` for that session |
| `deviceLabel`, `userAgent`, `ip` | At issue, for the Security list |
| `checkSecretHash` | SHA-256 of the 32-byte secret, compared with `timingSafeEqual` |
| `unlockMethod` (`passkey` \| `pin`), `boundCredentialId` | The passkey whose removal revokes the grant |
| `permissionVersion` | `user.security.permissionVersion` at the last renew |
| `createdAt`, `lastContactAt`, `expiresAt` | `expiresAt = lastContactAt + OFFLINE_MAX_HOURS`. As built (S2 re-review): each is taken when the issue or renew began, which orders a session's grants |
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
| `POST` | `/offline/grants` | session | Issue. Refused unless eligible (§3.2). A `passkey` method needs `boundCredentialId` among the caller's passkeys. A `pin` method needs `password`, and `totpCode` where the account has TOTP, checked by the step-up below (S3b). Only unrevoked, unexpired grants count toward three: issuing a fourth replaces the active grant with the oldest `lastContactAt` (`replaced`). One session is one phone's storage, so it keeps one grant: of the caller's session's grants, the one whose request began last stays and the others are replaced first (`replaced`), and a retried enrolment whose answer was lost leaves no grant whose secret nobody holds taking another phone's place. As built (S2 re-review): began last, not written last, so `createdAt` and the first `lastContactAt` are the time the request began. The phone sends a second issue only once the first has failed (S3a), so it holds the retry's answer even when the first, stalled on the server, writes its grant after it. While two issues from one session overlap, before one of them is replaced, the cap counts their session once, so neither takes another phone's place. Returns `checkSecret` once. |
| `POST` | `/offline/grants/:id/renew` | session, own grant, and its secret | Body `{ checkSecret }`, so only the phone that holds the grant renews it. `status()` first. On `keep`: `lastContactAt = now`, `expiresAt = now + 72 h`, `permissionVersion = current`, `sessionId = ctx.sessionId`. Renewing an expired grant while three others are active replaces the one with the oldest `lastContactAt` (`replaced`). A revoked grant is never revived. `permissionsChanged` is therefore answered once: a renew whose answer is lost on the way loses it (S2 review, open for S3a: for example, the phone treats a renew it sent and never heard back from as `permissionsChanged` at its next answer, which needs no server change). |
| `GET` | `/offline/grants` | session | Own active grants, with `current` marking the caller's session's grant |
| `DELETE` | `/offline/grants/:id` | session, own grant | Revoke (`user-revoked`). When the grant is not the caller's current one, also revoke its linked live session. |
| `POST` | `/offline/check` | public, secret-bearing | `status()`, and `wiped` (revoke as `wiped-on-device`). Moves nothing. |

**Logout is unchanged.** `POST /auth/logout` reads no body (`auth.controller.ts:158-162`) and
revokes the session as `logout`, with no grant logic. A deliberate sign-out ends its grant through
the phone's own wipe report (`check { wiped: true }`, §3.8), so the server never has to tell an
idle sign-out from a deliberate one, and the logout contract carries no claim from the client
(§3.15).

**Rate limits**, in the shape of the existing auth routes (`auth.routes.ts:60-74`):
- issue: 10 per 5 minutes per access token, keyed on the hashed bearer header before
  `authenticate`, as the passkey registration routes are (`auth.routes.ts:133-137,252-266`), under
  the `env.AUTH_RATE_LIMIT_PER_IP` ceiling;
- renew: 20 per 5 minutes, keyed and capped the same way;
- check: 30 per grant per 5 minutes, keyed on the hash of the body's `grantId` (lower-cased, as
  MongoDB reads it, so another spelling of one id is the same bucket) and `checkSecret`, under the
  `env.AUTH_REFRESH_RATE_LIMIT_PER_IP` ceiling, the one renewals use, because a whole office
  reconnects at once. As built (S2, review): the 256-bit secret is not guessable, so this bucket
  guards against no guessing and only stops one phone hammering its grant; keyed on the secret as
  well, a caller who knows only a grant's id (ids appear in the audit trail) fills a bucket of its
  own and never locks the phone out of its keep-or-wipe answer.

**Hooks** (each records the reason its caller passes, §3.8). `revokeSession` and `logout` carry
none:
- `auth.service.ts` `revokeOwnSession` (328): revoke the grant whose `sessionId` is the session
  closed, as `user-revoked`, in the same call.
- `revokeAllSessionsForUser` (289-305): revoke every grant of the user, with the reason it is
  given, so admin and status paths are covered even for a phone whose session already closed.
- `changePassword` (959-981): revoke every grant except the one linked to `ctx.sessionId`.
- `passkeyStore` removal. `removeOne(id)` keeps its signature (so `passkey.service.spec.ts`'s fake
  store is unchanged) but deletes with `findOneAndDelete`, which hands back the row: the grants
  whose `boundCredentialId` is its `credentialId` (the WebAuthn id, not the Mongo `_id`) are
  revoked as `passkey-removed`. `removeAllForUser(userId, reason)` revokes every grant of the user
  that is bound to a passkey, with the reason it is given.
- `passkey.service.ts` registration options gain `extensions: { prf: {} }`. Verification still reads
  no extension results (`webauthn-shared.ts:83-126`). Sign-in options are unchanged.
- `buildMe` (`auth.service.ts:1063-1093`) fills `offlineEnabled`.
- `issue` and `renew` (`replaced`), `status()` (`user-not-active`, `offline-disabled`,
  `not-eligible`) and `check { wiped: true }` (`wiped-on-device`) revoke in
  `offline-grant.service.ts` itself. `status()`'s three are audited with no person as actor, also
  inside a renew, whose request actor is the caller.
- As built (S2, review): **a revocation that races an issue or a renew still reaches it.** The hooks
  find the grants to revoke, and that find can run before an issue's insert lands, or before a
  renew moves the grant to the caller's session. Every hook changes its own row first (the passkey
  deleted, the session closed) and only then revokes grants, so after its write the service reads
  those rows again: a bound passkey gone revokes the new grant as `passkey-removed`, and the
  session closed by a decision that revokes grants revokes it with the session's reason (a close
  that keeps grants, `logout`, `idle-timeout` or `refresh-reuse`, changes nothing). The renew then
  answers `wipe`. No person is recorded as actor, since who decided is not known there.

**The step-up for a PIN grant** (S3b). The proof that adding a passkey asks for today
(`passkeyService.registrationOptions`, `passkey.service.ts:311-345`) is taken out into one
`authService` function that both callers use: a locked account refused (`AUTH_ACCOUNT_LOCKED`); a
wrong password refused (`AUTH_INVALID_CREDENTIALS`) and counted toward the lockout
(`countFailedPassword`); for an account with TOTP, the code checked under the sign-in's
per-account bucket (`RATE_LIMITED` past it) and a wrong one refused (`AUTH_TOTP_INVALID`) with a
`loginFailed` audit row. It runs whatever the passkey switch says, because the PIN path must work
with passkeys switched off (ADR-036); passkey registration still checks the switch first, as
today.

*As built (S3b).*
- **Where it lives.** The body is `apps/api/src/platform/auth/step-up.ts` `proveItIsThem(user,
  proof, step, countFailedPassword)`, behind `authService.stepUp(ctx, proof, step)`, which reads
  the account (`getById`) and passes the auth service's own `countFailedPassword`, so the lockout
  policy stays in one place. Its order is the registration's, unchanged: a locked account is
  refused (`AUTH_ACCOUNT_LOCKED`) with no audit row and nothing counted; no password hash, or a
  wrong password, is refused (`AUTH_INVALID_CREDENTIALS`), and counted with its step only when a
  hash exists; for an account with TOTP, one guess is taken from the sign-in's per-account bucket
  (`TOTP_GUESS_LIMIT`: `auth-totp`, 10 per 5 minutes, keyed on `account:<id>`; moved there from
  `passkey.service.ts`), `RATE_LIMITED` past it, and a missing, malformed or wrong code is refused
  (`AUTH_TOTP_INVALID`) with a `loginFailed` row. It reads no setting, and a successful step-up
  clears no failed-password count, as before.
- **Its audit.** The steps are `passkey-step-up` (unchanged) and `offline-pin-step-up`. A wrong
  password writes `loginFailed`, or `lockout` at the threshold, with `{ step }`, and emits
  `AuthLoginFailed` with the reason `<step>-bad-password` or `locked`; a wrong or missing code
  writes `loginFailed` with `<step>-totp`. A locked account and `RATE_LIMITED` write no row. A
  PIN grant's success is the `offlineGrantIssued` row, with `unlockMethod: pin`. No code reads the
  step or reason strings.
- **Its receipt.** The step-up answers `SteppedUp { userId, step }`, a branded type that only
  `proveItIsThem` makes. The controller takes the proof off the body
  (`const { password, totpCode, ...grant } = body`), runs
  `authService.stepUp(ctx, { password: password ?? '', totpCode }, 'offline-pin-step-up')` for a
  `pin` grant, and hands its receipt to `offlineGrantService.issue(ctx, grant, receipt)`. `issue`
  refuses a `pin` grant without a receipt, or with another account's or another step's
  (`BusinessRuleError`, 422), so a later caller that forgets the step-up cannot issue one on a
  session alone. The password and the code reach neither the grant nor its audit row.
- **The PIN grant.** It is written with `unlockMethod: 'pin'` and `boundCredentialId: null`, with
  no passkey look-up, so no passkey removal reaches it; the check that a revocation raced the
  insert (`revokedMeanwhile`) reads only its session. The cap of three, the per-session replace
  and `offlineGrantIssued` are as for a fingerprint grant, across the two methods: a PIN
  enrolment from a session replaces that session's fingerprint grant, and back.
- **The order.** The step-up runs before the grant's own checks (eligibility, the switch), as
  this section orders it, so a switched-off or ineligible account still has its password checked
  and counted, which is harmless. The issue's `now`, which orders a session's grants, is therefore
  taken after the step-up.
- `passkeyService.registrationOptions` is `assertEnabled`, `assertAudience`, then
  `authService.stepUp(ctx, proof, 'passkey-step-up')`, the rest unchanged: with passkeys switched
  off it checks no password.

**Dependency direction.** `offline-grant.service.ts` imports its model, `PasskeyModel` (to check
`boundCredentialId`), `SessionModel` (only to read a session's close after an issue or renew, the
race above), and the user and settings lookups, and from S3b the step-up's receipt type
(`step-up.ts`, a type only); it imports nothing from `auth.service.ts` or `passkey.store.ts`,
which call into it. `DELETE /offline/grants/:id` for another phone is
orchestrated by `offline-grant.controller.ts`: `offlineGrantService.revoke`, then
`authService.revokeOwnSession(ctx, grant.sessionId)` (`auth.service.ts:328`), whose hook finds the
grant already revoked. As built (S2), the controller calls it only while that session is among the
caller's live sessions (`authService.listSessions`): `revokeOwnSession` closes whatever row it finds,
so a session that already closed (for inactivity, say) would have its reason overwritten with
`user-revoked`, and one TTL-deleted since would answer 404. The controller likewise runs the PIN step-up (`authService`) before
`offlineGrantService.issue`.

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
- `regularization.service.ts` `create`: a given `clientRequestId` is looked up **first** in the
  service, after the route's `authenticate` and `validate` and before the service's permission
  checks and the pending-day guard (rule 4 of §3.7: a repeat is answered before any rule). As built
  (S4 review): the look-up's filter is `{ clientRequestId: { $eq: id, $type: 'string' } }`
  (`byClientRequestId`, beside the model), so MongoDB matches it to the partial index; an equality
  alone does not imply the index's `$type` condition and was read by scanning the collection.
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
- sw.js's no-cache serving (`apps/api/src/app-static-cache.spec.ts:34-40`); sw.js itself changes
  only in when it replaces its cached shell (§3.6);
- the socket.

### 3.12 Contracts

`packages/contracts/src/platform/auth-offline.ts` (new, exported from the index), every schema
`.strict()`:
- `OFFLINE_MAX_HOURS = 72`.
- `OFFLINE_WIPE_REASONS = ['closed', 'accountStopped']` — what the phone is told; the recorded
  reason stays on the server (§3.8).
- `IssueOfflineGrantSchema`
  `{ deviceLabel (1–80), unlockMethod, boundCredentialId?, password?, totpCode? }`, refined so
  `passkey` ⇒ `boundCredentialId` and `pin` ⇒ `password` (S2 shipped the schema without `password`
  and `totpCode`, its refinement refusing `pin` outright, as the service did; S3b adds them with
  the PIN). `deviceLabel` is trimmed; `boundCredentialId` is base64url, at most 1364 characters.
  *As built (S3b):* `password` (1–256 characters) and `totpCode` (six digits) are passkey
  registration's own fields (`PasskeyRegistrationOptionsSchema.shape`), so the two step-ups take
  the same proof. The refinements, each issued on its own field's path: `passkey` ⇒
  `boundCredentialId`, and no `password` or `totpCode` (the passkey is the proof, and a stray
  password would be one more secret in a request that does not need it); `pin` ⇒ `password`, and
  no `boundCredentialId`. The schema stays strict.
- `IssuedOfflineGrantDto` `{ grantId, checkSecret, serverTime, expiresAt }`.
- `OfflineCheckSchema` `{ grantId, checkSecret, wiped?: true }`.
- `OfflineRenewSchema` `{ checkSecret }`. The secret is 43 base64url characters (32 bytes).
- `OfflineGrantIdParamSchema` `{ id }`, for the two `:id` routes (added in S2).
- `OfflineGrantStatusDto` `{ action: 'keep' | 'wipe', reason, serverTime, expiresAt, expired, permissionsChanged }`,
  answered by both check and renew. As built (S2): a `wipe` answers `expiresAt: null` and both flags
  false, so every wipe has one shape; on `keep`, `expired` and `permissionsChanged` are each
  computed, so both may be true (the wipe rows of §3.8's table are first-match).
- `OfflineGrantDto` `{ id, deviceLabel, unlockMethod, createdAt, lastContactAt, expiresAt, current }`.

Other files:

| File | Change |
|---|---|
| `packages/contracts/src/platform/auth.ts` | `MeDto.offlineEnabled?: boolean` (optional, §3.2); `PasskeyCreationOptionsDto.extensions?: { prf: Record<string, never> }` |
| `packages/contracts/src/platform/settings.ts` | `SettingKeys.OfflineEnabled = 'auth.offline.enabled'`; as built (2026-12-02, OM10), `SettingKeys.OfflinePilotAccounts = 'auth.offline.pilotAccounts'` |
| `packages/contracts/src/platform/audit.ts` | `AUDIT_ACTIONS` gains `offlineGrantIssued` and `offlineGrantRevoked` (§3.13) |
| `packages/contracts/src/index.ts` | exports `./platform/auth-offline.js` |
| `packages/contracts/src/errors/index.ts` | S2: `AUTH_OFFLINE_DISABLED` (403), `AUTH_OFFLINE_NOT_ELIGIBLE` (403), `AUTH_OFFLINE_CREDENTIAL_UNKNOWN` (422). S4: `ATTENDANCE_REGULARIZATION_REQUEST_REUSED` (409). The PIN step-up (S3b) uses the existing `AUTH_ACCOUNT_LOCKED`, `AUTH_INVALID_CREDENTIALS`, `AUTH_TOTP_INVALID` and `RATE_LIMITED` |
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
- **Setting.** `auth.offline.enabled`: boolean, default `false`, organization scope. It ships off
  (OM10). As built (the owner's decision of 2026-12-02): there is no staging, so the phone QA runs
  in production with the switch **off**, on the pilot accounts below, and the switch is turned on
  for everyone once it passes. Turned on for a test, it would offer the mode to every employee,
  and turning it off again would wipe whoever had enrolled. It is declared
  in `apps/api/src/platform/auth/auth.settings.ts` beside `auth.passkeys.enabled`, so it shows
  under «الدخول وكلمات المرور». Every setting needs a title and a description in both locales
  (`apps/web/src/modules/system-admin/settings/pages/SettingsPage.spec.tsx:294-309`); §3.14 gives
  them. Two specs pin the declared set: `apps/api/src/platform/settings/settings-inventory.spec.ts`
  (64 settings, the auth keys listed in `EXPECTED.auth`) and `SettingsPage.spec.tsx` (73 keys,
  each with a `SHAPES` entry); S2 moves them to 65 and 74.
  - **The pilot accounts** (as built, 2026-12-02, OM10): `auth.offline.pilotAccounts`, a list of
    usernames, default `[]`, organization scope, declared beside the switch. Each entry is
    trimmed and must be a username by the account rules (`UsernameSchema`), at most 20, and none
    twice when compared without regard to case; a refused list is a 422 `SETTING_INVALID_VALUE`
    naming the entry and the rule. The settings page edits it as its comma-separated list field
    (the username and duplicate checks are a refinement, and `settings.service.ts` `typeOf`
    reports the array under it, so the row keeps the list editor). The counts above move to 66
    and 75.
    - On: everyone eligible, as before; the list is not read.
    - Off, and the account's username in the list (case-insensitive): the account is treated
      exactly as if the switch were on. It is offered the mode, may issue, and its grants answer
      `keep` or `wipe` by the rest of `status()`.
    - Off, and the account not in the list, or the list empty: exactly the switch off, below.
    - Eligibility (§3.2) applies on top: a listed account with no employee behind it, or with an
      external identity, is refused as `AUTH_OFFLINE_NOT_ELIGIBLE` and wiped as `not-eligible`.
    - The server keeps no copy of who was listed. Taking an account off the list, emptying it, or
      renaming a listed account to a username not on it reads as the switch off for that account:
      its grants answer `wipe` at their next contact, recorded as `offline-disabled`, and putting
      it back restores nothing.
    - Every read goes through one function, `offline-grant.service.ts` `isSwitchedOnFor(user)`:
      the offer (`offeredTo`), the issue, and `status()`, which the check and the renew share.
    - A change is audited as every setting is: the settings module's `settingChanged` row on
      `platform/setting/auth.offline.pilotAccounts`, with the old and the new list. Nothing new.
    - While the switch is off, the list is the only other way in, so while the list holds anyone
      the emergency off is the switch off **and** the list emptied: the switch off alone leaves
      the listed accounts their offline use. **Going live** (OM10): when the trial passes, the
      switch is turned on for everyone and the list is emptied in the same visit. With the switch
      on the list is not read, so emptying it changes nothing for anyone, and afterwards the switch
      alone is the emergency off again.
    - `GET /settings/me`, open to every session, sends the list only to a holder of
      `setting.view`, the settings page's own permission (`viewersOnly` on the declaration,
      `settings.registry.ts`): it names production accounts, and no other screen reads it. The
      server's own reads (`settingsService.resolve`) are not affected.
    - A refused entry is named in the 422 (`"pilot two" is not a username (…)`, `"Ali" is listed
      twice …`), since the page shows only the first refusal and the list may hold twenty; the
      message is the server's English, as for every setting.
    - A change reaches every read within the settings cache's minute (`settings.service.ts`,
      `CACHE_TTL_SECONDS` = 60): a read that races the save can keep the old list cached that long,
      as it can for the switch itself. A contact in that minute may still answer `keep` (and a
      renew move `expiresAt`); the first contact after it answers `wipe`.
  - Off (for an account not in the pilot list): issue is refused, `offlineEnabled` is false, and
    every grant answers `wipe` at its next contact. A phone still holding a live session sends its
    queue first (what its page can read, §3.8 step 4).
  - Turning it off **cannot be undone for the phones**: turning it back on restores nothing, and
    every phone enrols again. Unsent forms are discarded on every phone that, at that contact,
    holds no live session, and on one that does, those its page cannot read: sealed, as every
    form is after a reload until the next unlock. Any holder of `setting.edit` can turn it off (`settings.routes.ts:22`). With the pilot
    list emptied (above), it is the emergency off, for when the copies must leave the phones
    (§3.15).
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
  As built (S2, review): both rows are recorded on the account itself (`platform/user/<id>`), so
  the account's Activity tab reads them too, and it labels only the actions in its own
  `TRANSLATED_ACTIONS` set (`UserActivityTab.tsx`); both are in it, beside the passkey actions,
  and `system-admin-i18n.spec.ts` pins that.
- **Error tracking** (DEC-34, `apps/api/src/infrastructure/observability/sentry.ts`). As built (S2,
  review): Sentry attaches request bodies to error events, so no body under `/api/v1/auth/offline`
  is ever captured (the check and the renew carry the check secret), `checkSecret` is scrubbed from
  every event at any depth, and the logger redacts `*.checkSecret` as a backstop
  (`apps/api/src/infrastructure/logging/logger.ts`). The server keeps only the secret's SHA-256,
  and nothing it sends elsewhere holds more. As built (S3b): the PIN's issue
  (`POST …/auth/offline/grants`) carries the current password and the TOTP code; no body under
  `/api/v1/auth/` is ever captured (the 2026-12 security review, which also scrubs the passwords
  and the personal-data names by name, at any depth). S3b adds `totpCode` to the names scrubbed,
  and runs the scrub as `beforeSend` and as `beforeSendTransaction` (review of S3b): the SDK calls
  `beforeSend` for error events only, while a sampled transaction (`tracesSampleRate: 0.1`)
  carries the request's body too (`requestDataIntegration` copies it onto every event), so until
  then about one request in ten on a route whose body is captured reached Sentry unscrubbed.
  `sentry-init.spec.ts` pins both hooks. `code` is not on the list: it would also remove the error
  codes events carry. The logger, which already redacted `*.password`, now redacts `*.totpCode`
  too.

### 3.14 Strings

Keys go under `platform.offline.*` in `apps/web/src/platform/localization/i18n.ts`, in both
locales, except the rows that name another home. This table is the reviewed draft that the
body cites by key; once a slice lands, `i18n.ts` (and `errors.ts` for `OFFLINE`,
`OUTCOME_UNKNOWN` and the three `AUTH_OFFLINE_*` codes) holds the strings and is the copy to change. §7 says which slice adds which keys. The Arabic is formal and passes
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
| `pin.choose` (S3b, the PIN form's first field) | اختر رمزًا من 6 أرقام | Choose a 6-digit code |
| `pin.confirm` (S3b, its second) | أعد إدخال الرمز | Enter the code again |
| `pin.mismatch` (S3b) | الرمزان غير متطابقين. أدخلهما مرة أخرى. | The two codes do not match. Enter them again. |
| `pin.stepUp` (S3b, above the password, with `platform.auth.gate.current` and, where the account has TOTP, `platform.auth.login.totpCode` for the fields) | أكّد هويتك أولًا بكلمة المرور الحالية. | Confirm it is you first with your current password. |
| `pin.submit` (S3b) | التفعيل بهذا الرمز | Turn on with this code |
| `pin.settingUp` (S3b, while the phone calibrates and derives, §3.3) | جارٍ إعداد النسخة المحفوظة، وقد يستغرق ذلك بضع ثوانٍ. | Setting up the saved copy. This can take a few seconds. |
| `pin.wiped` (S3b, the PIN limit's notice, with `wipe.discarded` when forms went with it; worded to hold for a spent count too, re-review of S3b) | أُدخل الرمز خمس مرات دون فتح النسخة المحفوظة، فحُذفت من هذا الهاتف. | The code was entered five times without opening the saved copy, so it was deleted from this phone. |
| `enabled` | تم التفعيل. يمكنك فتح التطبيق دون إنترنت حتى {{until}}. | Offline use is on. You can open the app without internet until {{until}}. |
| `turnOff` | إيقاف الاستخدام دون اتصال على هذا الهاتف | Turn off offline use on this phone |
| `openCopy` | فتح النسخة المحفوظة | Open the saved copy |
| `unlock.title` | النسخة المحفوظة على هذا الهاتف | The copy saved on this phone |
| `unlock.until` | متاح دون اتصال حتى {{until}} | Available offline until {{until}} |
| `unlock.passkey` | افتح بالبصمة أو قفل الشاشة | Unlock with fingerprint or screen lock |
| `unlock.iosHint` | سيعرض الهاتف طلب "تسجيل الدخول"؛ وهذا يفتح النسخة المحفوظة على هذا الهاتف فقط. | The phone will show a "Sign in" prompt; it only opens the copy saved on this phone. |
| `unlock.pin` (S3b, over the PIN pad) | أدخل الرمز المكوّن من 6 أرقام | Enter your 6-digit code |
| `unlock.pinAction` (S3b, on the unlock screen and in `PendingSendsSheet`) | افتح بالرمز | Unlock with the code |
| `unlock.wrongPin` | الرمز غير صحيح. المحاولات المتبقية: {{left}}. | Wrong code. Tries left: {{left}}. |
| `unlock.lastTry` | محاولة أخيرة: الرمز الخاطئ الآن يحذف النسخة المحفوظة والطلبات غير المرسلة ({{count}}). | Last try: a wrong code now deletes the saved copy and the unsent requests ({{count}}). |
| `unlock.spent` (S3b re-review, five tries already counted: a 5th cut short, §3.4) | أُدخل الرمز خمس مرات دون فتح النسخة المحفوظة. المحاولة التالية تحذفها مع الطلبات غير المرسلة ({{count}})، حتى بالرمز الصحيح. | The code was entered five times without opening the saved copy. The next try deletes it and the unsent requests ({{count}}), even with the right code. |
| `afterUpdate` | حُدّث التطبيق بعد آخر حفظ لبياناتك. اتصل بالإنترنت وسجّل الدخول لتحديثها. | The app was updated after your data was last saved. Connect and sign in to refresh it. |
| `bannerPlain` (S1, before any copy exists) | أنت تعمل دون اتصال | You are offline |
| `banner` | أنت تعمل دون اتصال · آخر تحديث {{at}} | You are offline · last updated {{at}} |
| `lastUpdated` | آخر تحديث الساعة {{time}} | Last updated at {{time}} |
| `stale` | قد لا تكون هذه البيانات حديثة. | This data may not be current. |
| `attendanceNote` | قد لا تظهر بصمات أجهزة الحضور المسجلة بعد هذا الوقت قبل عودة الاتصال. | Reader scans after this time may not show until the connection returns. |
| `notSaved` | لم تُحفظ هذه البيانات على هذا الهاتف بعد. | This data has not been saved on this phone yet. |
| `profileNeedsConnection` | بقية الملف تحتاج إلى اتصال. | The rest of the profile needs a connection. |
| `pageNeedsConnection` | هذه الصفحة تحتاج إلى اتصال بالإنترنت. | This page needs an internet connection. |
| `pageNotSaved` (S1, for every device) | هذه الصفحة غير محفوظة على هذا الجهاز. | This page is not saved on this device. |
| `leaveNeedsConnection` (under My Leave's disabled request button) | تقديم طلب الإجازة يحتاج إلى اتصال بالإنترنت. | Requesting leave needs an internet connection. |
| `actionNeedsConnection` (in `apps/web/src/shared/lib/errors.ts`'s `FRIENDLY` table as `OFFLINE`; a request that never left, §3.8) | هذا الإجراء يحتاج إلى اتصال بالإنترنت. | This action needs an internet connection. |
| `OUTCOME_UNKNOWN` (S1, in `errors.ts`'s `FRIENDLY` table; a write that left and met no answer, §3.8) | انقطع الاتصال قبل وصول رد الخادم، وقد يكون الإجراء قد نُفِّذ. يُرجى التحقق قبل إعادة المحاولة. | The connection was lost before the server answered, so this may already have been done. Please check before trying again. |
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
| `wipe.unsentWarning` (under `switchAccount` and `signOutOffline` when forms wait, and under `signOutUnsent`; from S3b also under `turnOffUnsent`) | ستُحذف معها طلبات لم تُرسل ({{count}}). | Unsent requests will be deleted with it ({{count}}). |
| `switchAccount` | على هذا الهاتف نسخة محفوظة لحساب آخر. الدخول بحساب آخر يحذفها. | This phone holds a saved copy for another account. Signing in with another account deletes it. |
| `signOutOffline` | لا يوجد اتصال. سيُحذف كل ما على هذا الهاتف الآن، ويُغلق الدخول على الخادم عند أول اتصال. | No connection. Everything on this phone will be deleted now, and the server session is closed at the next connection. |
| `signOutUnsent` (2026-12-06, the online sign-out while forms wait, §3.8; with `platform.shell.signOut` for its title and button and `common.cancel`) | تسجيل الخروج يحذف النسخة المحفوظة على هذا الهاتف. | Signing out deletes the saved copy on this phone. |
| `turnOffUnsent` (S3b, the owner's decision of 2026-12-06: the question turning offline use off asks while forms wait, over `wipe.unsentWarning`, §3.3, §3.8) | إيقاف الاستخدام دون اتصال يحذف النسخة المحفوظة على هذا الهاتف. | Turning off offline use deletes the saved copy on this phone. |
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
| `AUTH_OFFLINE_DISABLED` (S2, in `errors.ts`'s `FRIENDLY` table) | الاستخدام دون اتصال غير مفعّل في إعدادات الشركة. | Offline use is turned off in the company’s settings. |
| `AUTH_OFFLINE_NOT_ELIGIBLE` (S2, in `errors.ts`'s `FRIENDLY` table) | لا يمكن استخدام التطبيق دون اتصال بهذا الحساب. | This account cannot use the app offline. |
| `AUTH_OFFLINE_CREDENTIAL_UNKNOWN` (S2, in `errors.ts`'s `FRIENDLY` table) | جهاز الدخول بالبصمة هذا غير مسجّل لحسابك. أضفه من صفحة الأمان، ثم أعد المحاولة. | This fingerprint sign-in device is not registered to your account. Add it on the Security page, then try again. |
| `systemAdmin.settings.descriptions.auth.offline.enabled` (S2, the setting's description; its second sentence as changed on 2026-12-02, OM10) | عند التفعيل، يمكن للموظف أن يحتفظ على هاتفه بنسخة مقفلة من بياناته الشخصية ويفتحها دون إنترنت لمدة تصل إلى 72 ساعة من آخر دخول له وهو متصل. وعند الإيقاف، لا يمكن تفعيل الاستخدام دون اتصال إلا للحسابات المدرجة في «حسابات تجربة الاستخدام دون اتصال»، وتُحذف النسخة من كل هاتف آخر عند أول اتصال له. | When on, employees can keep a locked copy of their own data on their phone and open it without internet for up to 72 hours after they last signed in while connected. When off, only the accounts listed in «Test accounts for offline use» can turn offline use on, and the copy on every other phone is deleted the next time that phone connects. |
| `systemAdmin.settings.keys.auth.offline.pilotAccounts` (2026-12-02, OM10, the setting's title) | حسابات تجربة الاستخدام دون اتصال | Test accounts for offline use |
| `systemAdmin.settings.descriptions.auth.offline.pilotAccounts` (2026-12-02, OM10, the setting's description) | أثناء إيقاف «السماح بالاستخدام دون اتصال على هواتف الموظفين»، لا يتاح الاستخدام دون اتصال إلا للحسابات المدرجة أسماء مستخدميها هنا، وذلك لتجربته على هواتف فعلية قبل إتاحته لجميع الموظفين. افصل بين أسماء المستخدمين بفواصل، بحد أقصى 20 حسابًا. وعند حذف حساب من القائمة تُحذف النسخة من هواتفه عند أول اتصال لكل منها. وأثناء تفعيل الإعداد الرئيسي يمكن لكل موظف استخدامه، ولا يُعتد بهذه القائمة. | While «Allow offline use on employees' phones» is off, only the accounts whose usernames are listed here can use the app offline, so that it can be tried on real phones before every employee gets it. Separate usernames with commas, up to 20. Removing an account from the list deletes the copy on its phones the next time each of them connects. While the main switch is on, every employee can use it and this list is ignored. |

### 3.15 Alternatives considered

| Fork | Rejected option | Why it was rejected |
|---|---|---|
| What releases the copy key | A separate, local-only WebAuthn credential made just for the copy | It would be a second «ECMS» passkey in the phone's password manager that the server does not know, so signing in with it fails and people cannot tell the two apart; the one touch could not both sign in and unlock; and ADR-035 §8's removals (an administrator's reset, a suspension) would not reach it. |
| What releases the copy key | PRF only, with no PIN | Phones without PRF would get no offline mode, against OM9 «ولكل الموظفين» and the PIN accepted in OM2. The PIN is built after the fingerprint path instead (slice S3b), with its PBKDF2 cost calibrated on each phone at enrolment (§3.5). |
| What releases the copy key | A longer passcode, or Argon2id now | A passcode long enough to resist offline guessing (§4) would be typed at every open; a six-digit PIN is the phone's own habit and deters casual use. Argon2id needs a WebAssembly build and raises the cost of 10^6 guesses by a constant only; it is deferred (§7), and each phone's own calibration sets the PBKDF2 cost meanwhile. |
| The PIN's cost | One PBKDF2 count, measured by S0's matrix on the slowest phone and kept as a constant in `pin.ts` | The owner chose a count each phone measures for itself when the PIN is set (2026-12-06, «الموبايل يقيس نفسه», §8): a constant fit for the slowest phone takes far less than 1 s on a fast one, so each guess there costs less, and S3b would wait for the matrix. The floor keeps a slow phone from going below 600,000 iterations (§3.5). |
| How the server reaches the phone | Extend the session row, or keep sessions alive for 72 hours | A session is a credential: keeping one alive would keep a refresh cookie valid on the phone and supersede ADR-039. The session row is also TTL-deleted at `expiresAt`, so its reason does not outlive it. The grant is a record, never accepted as a sign-in or a session; its check secret is a bearer secret scoped to one grant. |
| How the server reaches the phone | Let the anonymous check slide the 72 hours | A thief could keep the copy alive by going online. |
| How the server reaches the phone | No cap on active grants | Each grant is a phone holding personal data. Three unrevoked, unexpired grants cover a phone, a tablet and a replacement; beyond that the least recently contacted is `replaced`, so a phone still in daily use is not the one emptied (the owner confirmed this reading of his "oldest phone" on 2026-12-01, §8). |
| How long | `OFFLINE_MAX_HOURS` as a setting | The owner fixed the number (OM8), and the residuals of §4 are sized on it; a setting would let an administrator change the exposure the owner accepted. |
| How records are written | One symmetric data key, wrapped under the KEK | Simpler than a public-key write, but a record could then be written only while the copy is unlocked. Most online opens resume through the cookie with no unlock, so the copy would be refreshed only on the opens where the person unlocks it (§3.5). |
| How records survive a deploy | Stamp each record with the build that wrote it | Every deploy would empty every copy until an online open with a session wrote it again, although most deploys change no registered shape. A shape version per entry, pinned beside its contract type, empties only what changed (§3.6). |
| How the shell stays startable | Leave `sw.js` alone and warm the new build's code from the page | The page runs only once its entry script has arrived. A drop between the new shell and its entry script would leave a cached shell that cannot start offline, and no page would run to repair it (§3.6). |
| Shared phones | The one touch narrowed to the bound passkey (`allowCredentials: [boundCredentialId]`) | A colleague on the phone could no longer sign in with their own passkey (ADR-035) and would be sent to the password. Discoverable credentials, with the PRF result used only for the bound credential, keep both (§3.4). |
| Online with a copy and no session | A second online screen beside the sign-in page | Two screens for one state, chosen only by whether the page was reloaded, running the same ceremony. Online, the sign-in page serves every case; the unlock screen is for not online only (§3.1). |
| Shared phones | One copy per account on the phone | The colleagues on a shared phone know its screen lock, which passes PRF user verification for every passkey on it (§4), so each extra copy would be readable by the others. One copy per phone limits that to the last person who signed in; the switch warning shows their unsent forms first. |
| Replay safety | A platform `Idempotency-Key` store (API Standards §6) with a TTL longer than 72 hours | It needs a new collection holding responses for every POST, a server middleware in front of the creates and a key sent by every create call site in the web, for one queueable kind. A per-entity id answers a repeat with the record as it is now, decision included, not with a stale response. The IT vehicle check already answers a repeat this way, before any rule about the car, though its route checks the filer's permission first (`vehicle-check.routes.ts`). |
| Platform | A native wrapper with the OS keystore and a monotonic clock | It would close the clock gap of §3.9, but it is a new app per platform, store distribution and a second codebase, while the installed web app is what the company uses, the phone check-in included. |
| Security closes | Lock and keep the queue on every close | The remaining wipes are deliberate decisions that the phone be emptied, or a stopped account that will not sign in again to send (OM5). Only the closes that are not a decision about the phone keep it (§3.8, §8 Q1 approved). |
| Security closes | Revoke the grant whenever its session is revoked, with a sign-out marker (`logout { idle: true }`) for the inactivity countdown | It needs a change to the logout contract and a reason the client claims, only to spare the grant that the hook would otherwise revoke. The deliberate sign-out already reports its own wipe (§3.8), so only decisions about a phone or an account revoke a grant, each where it is made. |
| The off switch | A reversible switch that only suspends the copies, with the wipe a separate step | The switch, with the pilot list emptied (§3.13), is the emergency off, for when the copies must leave the phones; a suspended copy would stay on them. Its cost, that it cannot be undone for the phones, is stated in §3.13. |
| Wording a failure with no answer | Word every `TypeError` as `OFFLINE` while `navigator.onLine` is false | A write whose reply was lost as the signal dropped would read as not done, and repeating it can create a second record, because the `Idempotency-Key` store is not built. The api client records at send time whether the request left (§3.8, ADR-044). |
| Leaving `online` | One request with no answer is enough | One route's failure, such as a gateway's 504 on a heavy report, would pause every query and show the banner; the reconnect would refetch that query, it would fail again, and the page would go round that loop. The probe decides instead (§3.8, ADR-044). |

---

## 4. Threat model (security-architecture §6)

| Threat | Control | What remains |
|---|---|---|
| Lost or stolen phone kept offline | Own, minimal data; the unlock factor for every open; the idle and hidden lock; no token on the phone; the grant revocable by the person or an administrator, and a revoked grant answered `wipe` by the anonymous check before any unlock is offered | Up to 72 hours (longer with a clock set back, §3.9) of reading the person's own copy by someone who has their fingerprint or phone screen lock (PRF) or the app PIN |
| Shared phone | One copy per phone; an account switch wipes it after a warning; the user-handle check binds the passkey to the account; a colleague's own passkey signs in, but only the bound one releases the copy key | Anyone who knows the phone's screen lock passes PRF user verification, as ADR-035 already accepts for passkeys. On a PIN copy, anyone who can unlock the phone can also attach a debugger and guess the PIN on a computer (next row; accepted by the owner, §8 Q6) |
| Fired or suspended employee offline | The server revokes sessions and grants at once; the copy is own-data only | Read access to their own copy until contact or 72 hours; their queued forms are discarded |
| Clock moved back, or kept slow | The high-water mark and the suspect rule while the app runs; a clock wrong at the last contact cancels out; the server's clock at every contact | A clock set back while the app is closed stretches the limit until the next contact (§3.9, §8 Q5) |
| PIN guessed from copied files | PRF preferred; the PIN only where PRF is unavailable; trivial PINs refused; the password and TOTP step-up to set one (§3.3); PBKDF2 calibrated on each phone at enrolment to about 1 s, never below 600,000 iterations (§3.5) | Anyone who can unlock the phone and attach a debugger, no root needed (Android's USB debugging, Safari's Web Inspector on the installed app), colleagues on a shared phone included, can reset the attempt count in the plain header and copy the wrapped key and its salt. Each guess costs about 1 s of that phone's own time (the count it calibrated, never below 600,000 iterations), so the 10^6 PINs take about 11 days on that phone and far less on a computer working in parallel: the small keyspace, not the cost, is the limit. The attempt counter is a casual deterrent only. The owner accepted this residual (§8 Q6, «موافق», 2026-12-01), so S3b may be built. Argon2id (CSP already allows `'wasm-unsafe-eval'`, `app.ts:166-178`) is a later upgrade. |
| XSS | CSP `script-src 'self'` and the raw-HTML ban stay the control; keys are non-extractable; lock on idle and when hidden; nothing token-like stored | Script in an unlocked page reads what is decrypted. Because writes need only the public key, script on the origin can also, at any time and on a locked page, add queue items or forge records; queued items are then sent under the person's name after their next unlock |
| Someone who can write the origin's storage | Out of model: they could rewrite the cached app code too | — |
| Stale RBAC on the phone | Own data only; a fixed list of offline routes; every queued item re-authorized at send; `permissionsChanged` deletes the reads | Offline `<Can>` gates may show a button the server will refuse (a 403 shown to the person). `permissionVersion` rises on any change to a widely held role, and on a deploy whose start-up role syncs change one (§3.8), so such a change empties the reads of every holder's copy at their next contact, even when the copy's own data is unchanged |
| Duplicate submission on replay | `clientRequestId` with a unique index, the repeat answered first | — |
| Reconnect storm revoking sessions | Cross-tab Web Lock on every refresh; the mode requires Web Locks; no wipe decided from a refresh code; `refresh-reuse` keeps the grant | A cookie more than one token behind still revokes the session as reuse and raises an alert; it costs a sign-in. One reply lost on a weak network no longer does (ADR-006, amended 2026-12-23) |
| Offline sign-out leaving a live cookie | The platform's pending sign-out (S1 item 4): at the next online open, a refresh with `presence: false` and a logout, before the bootstrap, which never runs while it is pending; a new sign-in drops it. The wipe report, separately, revokes the grant (§3.8) | — |
| Approvals or money replayed later | `networkMode: 'always'` (ADR-044); the closed registry; no `employeeId` in a queued body; the punch isolation spec | — |
| The check endpoint as an oracle | Secret-bearing, hashed, constant-time; an unknown grant and a wrong secret answer the same `wipe`; rate-limited | — |
| Storage evicted, app uninstalled | `persist()`; the waiting count is always shown; every read of the copy handles its absence (`evicted`); the copy is wiped 7 days after expiry; a wipe never relies on uninstall | Queued forms are lost with an evicted copy |

---

## 5. ADRs

ADR-043 and ADR-044 are written with this design, each with its row in
`docs/03-decisions/README.md`; the rows of ADR-006 and ADR-035 note the part ADR-043 supersedes
"when accepted". ADRs are immutable once accepted (`docs/README.md:40`), so what this mode changes
in an accepted ADR is superseded in part, never edited. ADR-044 was accepted on 2026-12-01 (§5.2).
ADR-043 is still Proposed, so it can be revised until it is accepted; accepting it changes only its
status and its index rows (S0, §7). Each decision lives in its ADR, and this design holds the mechanisms that carry it out. Where
the two differ, the ADR governs.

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

### 5.1 ADR-043 — Offline use on an enrolled phone

[ADR-043](../03-decisions/ADR-043-offline-copy-on-an-enrolled-phone.md) decides who may use the
copy and how it is turned on, the local unlock, what the copy holds and how it is encrypted, the
grant and what revokes it, the 72 hours, the wipe, the switch, and the send queue with its replay
mechanism. It supersedes in part ADR-006's bound on revocation and ADR-035 §6–§8 as applied to
the local unlock, keeps ADR-039 unchanged, and lists the ADRs it is compatible with. It is Proposed,
and is accepted under its three conditions: the owner's answer to §8 Q6 and his confirmation of
how Q1 and Q2 are read (given on 2026-12-01, each as recommended); the "S0 results" (§7) showing
the passkey unlock working for at least half of the staff; and this design brought in line with its
design review (done in v1.3, Review trail). Only the S0 results remain.

### 5.2 ADR-044 — Every mutation fails at once when there is no network

[ADR-044](../03-decisions/ADR-044-mutations-fail-offline.md) decides that every mutation runs with
`networkMode: 'always'` and is never paused or replayed; what a failure with no answer says
(`OFFLINE` only for a request that never left, `OUTCOME_UNKNOWN` for a write that may have been
done); that the session bootstrap query sets the same mode itself; that one connectivity store
drives TanStack's `onlineManager`, with a query that holds data pausing on it, a query with nothing
cached running `'always'`, and the query error toast skipped while not online in favour of one
banner; and that nothing else defers a write. It is the control behind OM7, and engineering-only.
It was accepted on 2026-12-01, once the design review of the two ADRs was complete with nothing open
for it (Review trail), without waiting for ADR-043; S1 items 1–3 (§7), which carry it out, may
therefore merge.

---

## 6. Test plan

Each spec sits beside the file it tests. Web specs are in `apps/web/src/platform/offline/` unless a
path is given; §7 says which slice adds each.

**Contracts** (`packages/contracts/src/platform/auth-offline.spec.ts` and
`packages/contracts/src/platform/auth.spec.ts`, both new;
`packages/contracts/src/modules/hr-attendance.spec.ts`):
- the schemas are strict;
- `passkey` ⇒ `boundCredentialId`; from S3b, `pin` ⇒ `password` (with or without a six-digit
  code), a `pin` grant naming a passkey and a `passkey` grant carrying a password or a code
  refused, each on its own field's path, the code six digits and the password 1–256 characters,
  as passkey registration takes them;
- `OFFLINE_MAX_HOURS === 72`;
- a non-UUID `clientRequestId` is refused, and so is a `clientRequestId` with `employeeId`; the
  queue kind's schema refuses `employeeId`.

**API unit** (`apps/api/src/platform/auth/offline-grant.service.spec.ts`, new):
- **Issue:**
  - eligibility: no employee, external, inactive, or the setting off;
  - the bound credential must be the caller's;
  - only unrevoked, unexpired grants count toward three; a fourth replaces the active grant with
    the oldest `lastContactAt`, and so does renewing an expired grant while three others are
    active;
  - a second issue from the same session replaces that session's earlier grant, and of two racing
    from one session exactly one stays (S2 review): the one whose request began last, also when
    the first stalls before its insert, and no other phone is replaced while the two overlap (S2
    re-review);
  - a passkey removal or a revoking session close that raced the insert still revokes the new
    grant, with its reason; a close that keeps grants does not (S2 review);
  - the secret is returned once and stored hashed;
  - from S3b, a PIN grant issued on the step-up's receipt, bound to no passkey and needing none;
    refused without a receipt, or with another person's or another step's; the account,
    eligibility and the switch checked for it as for any grant; a revoking session close that
    raced its insert still revoking it, with no passkey read, and a `logout` close keeping it;
    the cap of three and the per-session replace across both methods.
- **The step-up** (`apps/api/src/platform/auth/step-up.spec.ts`, new in S3b; audit mocked, the
  real in-memory rate limiter): a locked account refused with no password checked and nothing
  counted, and checked again once the lock has run out; a wrong password refused and counted with
  its step; a password an administrator cleared refused and not counted; the password checked
  before the code, so a wrong password spends no code guess; a missing, malformed or wrong code
  refused with a `<step>-totp` row; the 11th code guess `RATE_LIMITED`, in the bucket the
  sign-in's TOTP step uses; the right password on an account without TOTP passing, any code
  ignored and no guess spent; and no setting read.
- **`status()`:** every row of the §3.8 answer table, in its order, by an injected clock; a
  suspended account answers `accountStopped` even when its grant was revoked first by a passkey
  removal; a deleted account answers `accountStopped`; an account no longer eligible answers
  `wipe` with `closed`, and its grant is revoked as `not-eligible`.
- **Renew:**
  - refused without the grant's secret;
  - slides the window and updates the permission version and session;
  - never revives a revoked grant;
  - reports `permissionsChanged` once;
  - a revocation `status()` finds during a renew records no person as its actor (S2 review);
  - a revoking close of the session the renew moves the grant to answers `wipe` (S2 review).
- **Check:**
  - never moves `lastContactAt`;
  - a wrong secret and an unknown id answer the same;
  - `wiped` revokes an active grant as `wiped-on-device`, and changes nothing on a revoked one.

**API integration** (`apps/api/tests/integration/auth-offline.spec.ts`, new, end to end):
- every row of the §3.8 revocation table, including:
  - password change keeping the current grant;
  - admin paths reaching a grant whose session already closed;
  - an admin password reset recording `admin-password-reset` whichever hook runs first;
  - `revokeOwnSession` revoking the grant linked to that session as `user-revoked`;
  - `idle-timeout` from the server's rule, and a plain `POST /auth/logout`, each leaving the grant;
  - the phone's report (`check { wiped: true }`) revoking it as `wiped-on-device`;
  - `refresh-reuse` leaving the grant;
  - passkey removal, and a deleted account;
  - the bulk passkey removal on its own (`passkeyStore.removeAllForUser`), PIN grants untouched
    (S2 review);
- from S3b, a `pin` issue with the step-up: `201` on the current password, bound to no passkey,
  with no password kept in the grant or its audit row; `201` with passkeys switched off; a wrong
  password answered `401` `AUTH_INVALID_CREDENTIALS`, with no grant written, `failedLogins`
  raised and the row's step `offline-pin-step-up`; the lockout at the threshold (a `lockout`
  row), after which even the right password is refused `AUTH_ACCOUNT_LOCKED`; for a TOTP account,
  a missing or wrong code refused with its row and the right one issued, and the 11th guess
  answered `429`, sharing the bucket with `/totp/challenge`; a malformed issue answered `400`
  before any password is checked; and the step-up before the grant's own checks, so a refused
  grant still counts a wrong password;
- `DELETE` of another phone's grant revoking its linked session; `DELETE` of the caller's current
  grant leaving the session in use;
- the check working after the session row is deleted;
- `offline_grants`' indexes built before the first issue;
- rate limits: per token for issue and renew (another session of the same person has its own
  bucket); per grant and secret for the check, so a caller with only the id never spends the
  phone's bucket and another spelling of the id shares it; the check under the renewal ceiling per
  address, not the sign-in one (S2 review).

**Passkeys and regularization:**
- `apps/api/src/platform/auth/passkey.service.spec.ts`: registration options carry `extensions.prf`;
  verification still ignores extension results; sign-in options are unchanged. From S3b its
  step-up cases run the real `step-up.ts` through the stubbed `authService.stepUp`, under the
  step names `passkey-step-up` and `passkey-step-up-totp`, and with passkeys switched off, or for
  an account that may not use them, no password is checked.
- `apps/api/src/infrastructure/observability/sentry.spec.ts` and
  `apps/api/src/infrastructure/logging/logger.spec.ts` (S3b): the issue's body is never captured,
  nor the sign-in's, the passkey step-up's, the password change's or the account setup's;
  `totpCode` is scrubbed from a captured body and from `extra` and `contexts` at any depth, while
  `code` is kept; the logger redacts `*.totpCode`. New
  `apps/api/src/infrastructure/observability/sentry-init.spec.ts` (review of S3b): `initSentry`
  hands the scrub to the SDK as `beforeSend` and as `beforeSendTransaction`; a sampled sign-in
  transaction leaves without its body, and one on another route without its password or TOTP code.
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
(`apps/web/vitest.config.ts:1-16`). Node 24 gives WebCrypto, `BroadcastChannel` and
`navigator.locks`, but not IndexedDB, `localStorage` or `navigator.credentials`. So:
- IndexedDB comes from `fake-indexeddb` `^6.2.8`, a dev dependency of `apps/web` added with the
  root `package-lock.json` (S3a.1), for the specs of `idb.ts`, `device-key.ts`, `copy-store.ts`,
  `persist.ts` and `wipe.ts`. Each of those specs starts with `import 'fake-indexeddb/auto'`; no
  setup file is added, so `apps/web/vitest.config.ts` is unchanged;
- `reconnect.ts`, `wipe.ts`, `offline-lock.ts`, `send-queue/runner.ts`, `prf.ts`, `eligibility.ts`
  and `start.ts` take the others as arguments (a `locks.request`-shaped function, a `Storage`, a
  `credentials.get`, `matchMedia`), and their specs pass the in-memory fakes of
  `platform/offline/test-fakes.ts`, which only specs import;
- `apps/web/src/shared/lib/api-client.spec.ts` stubs `navigator.locks` with `vi.stubGlobal`, as it
  stubs `fetch`. The path without Web Locks needs a `navigator` stubbed without them: Node 24 has
  real ones (Node 22 had none).

**Web specs** (all new unless marked existing):
- `apps/web/src/shared/lib/idb.spec.ts`: `inTransaction` settles when the transaction completes;
  `versionchange` closes the connection; `deleteDatabase` answers `blocked`; `requestPersist()`
  returns the browser's answer; `idbAvailable()`.
- `copy-store.spec.ts`: the header and the records round-trip; deleting the database. *As built
  (S3a.2), also:* a header with a field besides its own, or a key with more than the public half,
  is refused; a row this build cannot read reads as null, row by row, for hydration. *From S3b:*
  the method's key fields, both ways (a fingerprint header with its relying party, bound passkey
  and PRF salt and nothing of the PIN; a PIN header with a 32-byte salt and a whole count of at
  least 1 and nothing of the passkey), a stored header that breaks them read as an error, never as
  a copy, and a PIN copy's salt and count kept for its life while its counters move.
- `copy-crypto.spec.ts`, on real Node WebCrypto:
  - RFC 9180's published DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-256-GCM base-mode test
    vectors (as built, S3a.2: the entry of the vectors' JSON, run with `COPY_AEAD`, and Appendix
    A.3's AES-128-GCM vector besides, §3.5);
  - envelope round trip, with `info` `ecms-offline-v1`;
  - associated-data binding: another record key or another grant fails;
  - a wrong PIN fails; as built (S3b), the PIN's KEK is deterministic, equals PBKDF2-SHA256 of
    the PIN's UTF-8 with the salt and the count as 256 AES-GCM bits (checked against an
    independent derivation, itself checked against RFC 7914 §11's published PBKDF2-SHA256
    vectors), does not unwrap under another PIN, salt or count (`unwrap`), is non-extractable and
    only wraps and unwraps, zeroes the PIN's bytes once imported, and refuses a PIN that is not six
    ASCII digits, a salt that is not 32 bytes and a count that is not a whole number of at least
    1; the calibration's probe derives 256 bits with the count it is given, over fresh random
    bytes;
  - the PRF KEK is deterministic (as built, S3a.2: and is HKDF-SHA256 of the PRF result under
    `ecms-offline-kek-v1`, checked against a KEK derived independently);
  - the unwrapped key is non-extractable.
- `apps/web/src/modules/hr/attendance/mobile/lib/device-key.spec.ts`: the punch key survives a
  round trip through `idb.ts`; two concurrent makes keep the first.
- `copy.spec.ts`: an unlock (KEK, then a non-extractable key, the clock rules, hydration and
  `offline`); `unwrapKey` without a status change; a lock dropping the key. From S3b, a PIN copy
  made with its salt and count and nothing of the passkey, which its KEK opens.
- `pin.spec.ts` (S3b, new):
  - the PIN folded from Arabic-Indic (and extended Arabic-Indic) digits, anything else dropped;
  - the weak PINs: one digit repeated, runs up and down with wrap-around, the employee code's last
    six digits (a shorter code padded with zeros), the birth date as `ddmmyy` and `yymmdd`, a PIN
    typed in Arabic digits judged as the one it opens with, and only the patterns without the
    summary;
  - the gate: the count down to the last try, a stored 5 or more `spent` (whatever wait is stored
    with it), the wait, and a wait set more than 30 s ahead (a clock set back) over;
  - the tries: the 1st and 2nd wrong PIN leaving 4 and 3, each counted before it is answered; the
    3rd starting the wait, during which a try neither derives nor counts; the 4th the last try;
    the 5th wiping the copy for real on `fake-indexeddb`, its report sent at once online and left
    for the next contact offline, with the notice and the forms that went; the right PIN holding
    the key with no status changed and starting the count again; a PIN typed in Arabic digits
    opening a copy set in ASCII; a count below the floor still opening; two wrong tries at once
    counted twice; what is not six digits not counted; a fingerprint copy (`method`) and no copy
    (`noCopy`) refused; the unlock screen's try opening the copy;
  - every try counted before its PIN is derived (review of S3b): the counters read during the
    derivation already hold the try; eight tries at once derive three and the other five wait,
    the right PIN among them untried; at the last try, the other of two at once wipes the copy
    untried, even the right PIN; a stored count of 5 or more wiping on the next try, whatever its
    PIN, untried; a count that cannot be written rejecting with nothing derived; a right PIN whose
    reset cannot be written still holding the key, its try counted until the next right PIN; and
    a copy made again while a PIN was derived neither wiped by the 5th (`noCopy`) nor reset by a
    right PIN;
  - the calibration, on a fake clock and probe: about 1 s of the phone's own PBKDF2, probes
    growing to 250 ms and then three at that size; rounding down to 10,000; the floor on a slow
    phone and the cap on a fast one; the cap reached under 250 ms; a 100 ms coarse timer within
    two thirds and one and a half times the truth; one janky sample passed over; no timer, or one
    with no usable reading, the floor; the 4-second budget spent before 250 ms; the samples within
    the budget; a probe the page left view during timed again, out of the budget; a page out of
    view waiting to be back before it probes; the floor past 8 timings again; the phone's own
    clock (`performance.now()`, stubbed) used when none is given; the probe never given the PIN;
    and one calibration per page.
- `clock.spec.ts`: expired, back by more than 5 minutes, forward then back, a clock wrong at the
  last contact cancelling out, a time-zone change that is not a jump, and each answer, check or
  renew, setting `highWaterDeviceAt = lastContactDeviceAt`. *As built (S3a.2), also:* back by more
  than 5 minutes before the contact with the high water below it, so the contact's own bound
  decides.
- `eligibility.spec.ts`: each of the three conditions alone; `installFirst`; nothing offered.
- `allow-list.spec.ts`:
  - imports every `apps/web/src/modules/*/offline.ts` and pins the registered set;
  - pins each entry's `shapeVersion`, and `ME_SHAPE_VERSION`, beside a complete fixture of its
    contract type (`satisfies Required<Dto>`) and the fixture's hash, so a contract change without
    a raised version fails;
  - the exact keys pass;
  - the HR `me`-less variants fail;
  - balances pass for the own employee only;
  - every excluded key of §3.6 fails.
  - *As built (S3a.2):* the fixtures are complete at every depth (`Complete<Dto>`, a deep
    `Required`), the hash is of the fixture's shape (field names and JSON kinds, not values); the
    months turn at midnight in Cairo; a key two reads claim is claimed by none; every route
    loads the very module App.tsx lazy-loads for it; and App.tsx imports each module's
    `registerOffline()` eagerly and calls it at the top level.
- `grant-api.spec.ts` (as built, S3a.2): each of the five grant routes sends its method, path and
  body through the api client, the check with no session. From S3b, a PIN grant's issue sends the
  step-up's password and TOTP code as given, and no PIN.
- `enrol.spec.ts` (S3a.4; from S3b): the offer's table (the fingerprint path where passkeys are on
  and the phone has a platform authenticator, the PIN otherwise, `installFirst` in a browser tab
  whatever its passkeys); the enrolment by PIN (a weak PIN refused before the enrolment awaits the
  calibration, derives or sends anything, and taking no lock; a PIN that is not six digits refused
  before anything runs; the count, the salt and the KEK before the issue, then the copy,
  persistence and the prefetch, the header carrying the calibrated count; given no count of its
  own, the page's calibration (`pinIterations`, which the form started) awaited and recorded; a
  key made ahead for this PIN (`preparePinKey`) used, with nothing calibrated or derived between
  the form sent and the issue, and one made for another PIN, or that failed, not used; a key made
  ahead only for a PIN; the TOTP code sent folded to ASCII; a failed derivation
  issuing nothing; a refused step-up making nothing; a lost reply revoking this session's grant; a
  copy that could not be made deleted and its grant revoked or reported; `revokeFirst` and
  `exists`; and no PIN or password in IndexedDB or `localStorage`); and turning off while forms
  wait, for a copy of either method (asked first with their count, a cancel changing nothing,
  confirmed the queue, the revoke and the wipe; nothing asked with none waiting; a copy gone while
  asked is off, with nothing revoked).
- The screens (S3b): `offline-screens.spec.tsx` (a PIN copy offered the pad in place of the
  fingerprint, replacing S3a.3's case that offered it nothing; a wrong PIN, the wait with the pad
  disabled, the last try with its count, also when the screen opens after four; after five
  already counted, `unlock.spent` alone, never the last try or the tries left; expiry and the
  clock still blocking; after a right PIN the tries shown start again whatever the open answered,
  and after a failure the header is read again); `offline-enrol-screens.spec.tsx` (the `offerPin`
  form, its TOTP field only for an account with TOTP; after `noPrf`, `noPrfPin` and the form; a
  mismatch, a weak PIN, and the step-up's refusals in the sign-in page's words; what the form sends
  (`pinEnrolInput`: the PIN folded, the password, the code only with TOTP, the facts, and the key
  made ahead only when it was made for that PIN); the key made ahead once the two PINs agree and
  are not easy to guess (`pinToPrepare`); the relying party read before any tap, asked once more
  after a failure and `unknown` (nothing offered, never the PIN) when that fails too
  (`readRelyingParty`, `shownOffer`); and the hidden `autocomplete="username"` field naming the
  account just before the password);
  `send-queue/queue-screens.spec.tsx` (the sheet's PIN unlock, the header read again after a try
  that failed; and the turn-off question with the count, its cancel, asked once, the header read
  in time, and the section's wiring); and `reconnect-screens.spec.tsx` (the `pinLimit` notice).
- `persist.spec.ts`: only allowed successful queries are written, one record per key, stamped with
  their entry's shape version; a cache emptied at sign-in never overwrites a key it has not
  fetched; a record with an undeclared shape version is not hydrated, and the others are; an
  undeclared `me` version keeps the copy locked with `afterUpdate`; a hydrated query with no
  observer survives past 5 minutes while unlocked, and the lock removes it. *As built (S3a.2),
  also:* nothing written without a copy (and no database made), into another account's or an
  expired copy, with no session or offline use off, or for a `gcTime: 0` query; a record moved to
  another key or grant does not open; an allowed query whose refetch failed before its write is
  not written, and a record whose query had not succeeded, or that another read id now claims,
  is not hydrated; a record, or `me`, in an envelope this build cannot read leaves the unlock
  `opened` (that record not hydrated) or `afterUpdate`; and the never-stored list of §3.5 (no
  token, PRF output or KEK, and no response in plain text), asserted on the raw IndexedDB
  contents.
- `prefetch.spec.ts`: every registered prefetch runs, both months included; records whose key left
  the window are deleted. *As built (S3a.2), also:* nothing is asked for without a copy of the
  account's; a failed prefetch deletes nothing; what replaces a month is written before it is
  deleted, with no persister running; nothing is deleted when a fetched record is not written
  (the copy expired meanwhile, a write failed) or the Cairo day turns during the prefetch, after
  the reads worked their months out or before (they fetch the months of the prefetch's moment);
  and a key a read worked out from a clock read after the day turned is written before the day
  before's is deleted.
- `warm-chunks.spec.ts`: every registered `load()` and the document's script and `modulepreload`
  URLs are fetched; `header.chunksBuild` is set only when every fetch answered.
- `start.spec.ts`: each trigger of §3.1's start-up calls its module, the open copy's lock running
  exactly while the status is `offline`; and, read as source, `main.tsx` calls `startOffline()`
  once, after `startConnectivity()`.
- `route-gate.spec.ts`: `locked` renders the unlock screen on every protected route; `offline`
  renders a registered route and any other as `OfflineRouteBlocked`; `signedIn` and `signedOut` as
  today.
- `apps/web/src/platform/router/require-auth-wiring.spec.ts` (a source spec): `RequireAuth`
  goes through `route-gate.ts`; `IdleSessionGuard` and `PresenceHeartbeat` only on the signed-in
  branch, and no idle lock of the copy on any.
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
  - only the database, the copy key and the cache go: never `ecms-attendance`, the theme, the
    locale or the account's `localStorage` keys; a wipe decided on the phone leaves the report
    `{grantId, checkSecret}`;
  - the deliberate sign-out: online, logout, then the wipe, with its report sent at once; not
    online, the wipe and a report, beside the platform's pending sign-out;
  - the online sign-out with forms not yet sent (2026-12-06): asked first, with the header's count,
    before the logout; a cancel does nothing at all; confirmed, the logout, then the wipe; no
    question with none waiting, for another account's copy, for a header that cannot be read (wiped
    after the logout), or for an account that cannot hold a copy (nothing read before the logout);
    no logout tried when the network went during the read, nothing asked, or the question;
  - the account switch: cancel logs the new session out; confirm wipes and sends its report.
- `apps/web/src/platform/auth/sign-out-wiring.spec.ts` (a source spec, S1 item 4): the countdown's
  `endSession` keeps its plain `logoutRequest()`; «Sign out now» calls `useSignOut`, never
  `endSession`, with the guard's `signedOutPath` less `?reason=idle`; the Topbar uses
  `useSignOut('/login')`; both render its `confirmation`; from 2026-12-06, the guard passes
  `whileAsking`, so its tick runs while that confirmation is open and stops again as it closes,
  puts no warning up over it, and its `expired` branch takes an open question down before it calls
  `endSession`.
- `apps/web/src/platform/auth/useSignOut.spec.ts` (S1 item 4): the per-account keys
  (`ecms.nav.recent.<userId>`, `ecms.offlineOffer.<userId>`, `ecms.session.lastActivityAt`) are
  cleared, and theme, locale, the passkey offer's «not now» and an ATM zone draft stay; a logout
  that cannot reach the server leaves the pending sign-out, and one refused as revoked leaves
  none; the pending sign-out is completed (a refresh with `presence: false`, then logout) by the
  app open and by the return to `online` on their own, never by a word while online, before the
  next bootstrap, which does not run while it is pending; another tab signs out at every
  deliberate sign-out, left pending or not; a successful sign-in drops it, and a tab whose session
  such a sign-in replaced leaves none and signs no other tab out, so the new person's session
  survives; from 2026-12-06, `askQuestion` tells its caller as the question opens (with a way to
  take it down, which is a cancel) and as it closes, before the answer is given back, and is
  answered once.
- `prf.spec.ts`:
  - from S3b, a header with no relying party is `notPasskey`;
  - the salt is a `Uint8Array`;
  - a user-handle mismatch is refused;
  - the PRF result is kept only for the bound credential;
  - an answer passed through it keeps no `prf`.
- `apps/web/src/platform/auth/passkeys.spec.tsx` (existing): `passkeyAssertion`'s answer, the one
  posted, carries no `prf`; without a salt (the gold portal) no extension is sent; the hook re-arms
  the autofill when `prf` arrives.
- `send-queue/queue.spec.ts`: add, list and remove; `useQueuedItems`; `header.queueCount`; a draft
  saved through `onBeforeLock` at a lock and restored with `takeDraft`; one its form declines
  stays as stored.
- `send-queue/runner.spec.ts`: FIFO, the answer table, never without a live session, the lock.
- `send-queue/kinds.spec.ts`: imports every `apps/web/src/modules/*/offline.ts`; the registered
  kinds are exactly `['attendanceRegularization']`; the kind's schema has no `employeeId`.
- `apps/web/src/shared/lib/query-client.spec.ts`: mutations run `networkMode: 'always'`; a query
  with nothing cached runs `'always'` and one that holds data keeps the default; a read awaited
  with `fetchQuery` runs at once, held data or not, and never joins a paused refetch or one in
  flight on held data, and decides whether it fetches as TanStack does; no query toast
  while `onlineManager` is offline; and the source guard of ADR-044 decision 5: `networkMode`
  appears only in `query-client.ts` and once in `App.tsx`, on the bootstrap query.
- `apps/web/src/shared/lib/errors.spec.ts` (existing): a failure the api client recorded as
  `notSent` reads `OFFLINE`, one recorded as `outcomeUnknown` reads `OUTCOME_UNKNOWN`, and any
  other `TypeError` reads `NETWORK`, whatever `navigator.onLine` says when it is worded.
- `apps/web/src/shared/lib/api-client.spec.ts` (existing): the refresh runs inside
  `navigator.locks` when present, and the bootstrap still never raises auth loss (both already
  there, S1); request outcomes are reported, `reached: true` once a JSON, text, blob or binary body
  is read; a request sent while the browser reports no network is recorded `notSent`, whatever its
  method; a write that left and met no answer is recorded `outcomeUnknown`, and a read is not;
  JSON that is not the envelope is no answer; a tab that waits `REFRESH_LOCK_WAIT_MS` for the lock
  gives up the wait, and the rotation holding it is never cut short; `healthLiveUrlOf` for a
  relative, a sub-path and the dev base URL.
- `apps/web/src/shared/lib/api-client-progress.spec.ts` (existing): an upload with progress
  reports its outcome like every request; one dropped, or answered by a page that is not the api's,
  is recorded `outcomeUnknown`.
- `apps/web/src/platform/app/bootstrap.spec.ts` (a source spec): the bootstrap query runs with
  `networkMode: 'always'`.
- `apps/web/src/platform/app/stale-build.spec.tsx` (existing): no reload while not online, and
  none without the api's answer (the reload called off); `pageNotSaved` offers `common.backHome`,
  goes home without a load, and reloads only once online and the api has answered.
- `connectivity.spec.ts`: every row of §3.8's transition table, the initial state, the probe's URL,
  `{status: 'ok'}` as the only answer, its timeout, a request with no answer while online only
  starting the probe, one probe at a time, and the `onlineManager` listener.
- `apps/web/src/platform/notifications/inbox-mark-read.spec.ts` (S1, new): the mark-read of a
  notification opened from a push has its own mutation that raises no toast, and the row's
  mark-read button keeps the toast.
- `apps/web/src/modules/hr/contracts/previews-quiet-offline.spec.tsx` (S1, new): the contract
  previews raise no toast when no answer came while not online, toast one that came while online
  worded `NETWORK`, and still toast the api's refusal; a candidate's print keeps the toast, and the
  notification rule's check declares the same `onError`.
- `apps/web/src/modules/fleet/lib/vehicle-contract-save.spec.ts` (existing): a file whose upload
  met no answer once sent is named apart from the failed ones, as one that may be attached.
- `apps/web/src/modules/atm/legacy-history-card.spec.tsx` (existing): a failed read of the rows
  held keeps them on screen.
- `apps/web/src/platform/app/service-worker.spec.ts` (existing, S3a.3): the new shell is cached
  only once every asset it names under `BASE/assets/` is in `ASSET_CACHE`; one that fails keeps
  the previous shell, and the navigation still gets the new response; still no API response
  cached.
- `apps/web/src/modules/hr/attendance/mobile/components/MobilePunchCardView.spec.tsx` (existing):
  with `offline`, the `punch` notice in place of the punch button, and in place of the spinner or
  the error when nothing is cached; from S4, `punchRegularize`.
- `apps/web/src/modules/hr/attendance/components/RegularizationDialog.spec.tsx` (a markup spec):
  it queues only without `employeeId`.
- `apps/api/src/platform/settings/settings-inventory.spec.ts` and
  `apps/web/src/modules/system-admin/settings/pages/SettingsPage.spec.tsx` (both existing): the new
  setting (§3.13).

**Guards** (`apps/web/src/platform/offline/offline-guards.spec.ts`, new; as built, S3a.2 creates it
with the first three guards below and a fourth, that `test-fakes.ts` is imported by specs only; S4
adds the punch isolation guard). It reads the source tree
of `apps/web/src`, `*.spec.*` files excluded, and strips comments before it matches (as built,
S3a.2: the comments are found with TypeScript's own parser, so a `/*` or `//` inside a string, a
template, a regular expression or JSX text never hides the code after it; the spec checks its
stripper on samples of each):
- `/\bindexedDB\b/` matches only in `apps/web/src/shared/lib/idb.ts`;
- the string `ecms-offline` appears only under `apps/web/src/platform/offline/`;
- no file under `apps/web/src/platform/offline/` imports a path containing `/modules/`;
- no file under `apps/web/src/modules/hr/attendance/mobile/` imports a path containing
  `send-queue`;
- from S3b, `kekFromPin` is named only under `apps/web/src/platform/offline/`, and PBKDF2 (in any
  case, the names `pbkdf2Probe`, `pbkdf2Iterations` and `PIN_PBKDF2_*` aside) only in
  `copy-crypto.ts`, whose raw bits (`pbkdf2`, exported for RFC 7914's vectors) no other file
  reads.

`installable.spec.ts`, `idle-session-wiring.spec.ts`, `it-mobile-quality.spec.tsx` and the
operations mobile specs stay green **unedited**, and so does `service-worker.spec.ts` until S3a.3
adds the shell cases above. An edit to any of them otherwise is a regression signal.

**The phone QA script** (on real phones: slice S0's matrix, then QA of each slice once it is
merged and deployed; in production, with `auth.offline.enabled` **off** and the testers' own
accounts named in `auth.offline.pilotAccounts`, so no other employee is offered anything — OM10 as
built, the owner's decision of 2026-12-02. Production deploys from `main`, so with no staging a
slice is tried on phones only after it merges):
- open in airplane mode;
- open an allow-listed page more than 5 minutes after unlocking: its data is still there;
- unlock by fingerprint and by PIN;
- set a PIN (S3b): record the count the phone picked (the header's `pbkdf2Iterations`, read
  through the remote inspector) and how long an unlock takes, on the slowest phone at hand too;
  the phone does not offer to save the PIN as a password, and Chrome on Android shows no "save
  password?" prompt carrying the PIN as the username once the PIN is set (it names the account);
  a PIN typed in Arabic digits opens the copy; two tabs (or the unlock screen and the sheet) given
  wrong PINs at once still wipe at the fifth in all;
- five wrong PINs;
- turning offline use off on the Security page with forms waiting: asked first with their count,
  and a cancel keeps everything;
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
- a deploy between two offline opens, with an online open in between that does not sign in;
- an entry chunk that fails to fetch after the new shell has loaded: the next offline open still
  starts, on the previous shell;
- a notification opened from a push while offline: no toast, and it stays unread until it is
  opened again online (S1).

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

**Order.** S1 runs on its own: items 1–3 at any time, and item 4, the platform sign-out, as its
own PR before S2. The rest is one chain: S0 → S2 → S3a → S4 → S3b. S3b waits for nothing of S0
since 2026-12-06: each phone calibrates its own PIN cost (§3.5), so the matrix measures none.
S3b comes last because its last exit case, a password sign-in followed by the PIN to send, needs
S4's queue. Until S4, `reconnect.ts` calls a `runQueue()` that resolves at once, and
`header.queueCount` stays 0; S4 registers the runner's through `setRunQueue(run)` from `start.ts`,
so `reconnect.ts` does not change.

**Strings per slice** (§3.14):
- S1: `bannerPlain`, `punch`, `pageNotSaved`, and `OFFLINE` and `OUTCOME_UNKNOWN` in `errors.ts`;
- S2: the two `systemAdmin.users.audit.*` labels, and the setting's title and description
  (`systemAdmin.settings.keys.auth.offline.enabled`, `systemAdmin.settings.descriptions.auth.offline.enabled`);
- S3a: every other key, except those below;
- S4: `queue.*`, `punchRegularize`, `expiry.last`, `expiry.endedQueue`, `reconnect.queue`,
  `wipe.discarded`, `wipe.unsentWarning`; after it, `signOutUnsent` (2026-12-06, §8);
- S3b: `method.pin`, `method.noPrfPin`, `pin.*` (`pin.weak` and `pin.wait`, and, new with S3b,
  `pin.choose`, `pin.confirm`, `pin.mismatch`, `pin.stepUp`, `pin.submit`, `pin.settingUp` and
  `pin.wiped`), `unlock.pin`, `unlock.pinAction`, `unlock.wrongPin`, `unlock.lastTry`,
  `unlock.spent` (its re-review), and `turnOffUnsent` (the owner's decision of 2026-12-06). It reuses `platform.auth.gate.current`,
  `platform.auth.login.totpCode` and the sign-in page's own refusals (`platform.auth.login.*`),
  `platform.auth.passkey.deviceFailed`, `common.cancel`, `queue.unlockToSend`, `wipe.discarded`
  and `wipe.unsentWarning`.

### S0 — Docs and the device matrix (no product code merged)

- **Files.**
  - `docs/03-decisions/ADR-043-offline-copy-on-an-enrolled-phone.md`, written with this design
    and Proposed: its status set to Accepted at the end of S0, with its row in
    `docs/03-decisions/README.md`, and the rows of ADR-006 and ADR-035 no longer saying "when
    accepted".
  - `docs/12-planning/offline-mode-design.md` (this document): the "S0 results" table. §8's
    answers, Q6 and the two confirmations included, were all as recommended and are recorded
    (v1.4), so they call for no other change.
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
  - not the PIN's PBKDF2 cost, which is no longer measured here (the owner's decision of
    2026-12-06, «الموبايل يقيس نفسه», §8): each phone calibrates its own when a PIN is set (§3.5),
    `pin.ts` has no measured constant, and S3b's phone QA records each phone's count and unlock
    time. The slowest model stays in the matrix for its PRF results;
  - the size of each record: the probe seals the real JSON of the allow-listed reads of a test
    employee with the §3.5 envelope.

  The results go in a table under a heading "S0 results", added at the end of S0's section. It
  has one row per phone model, with its unlock (`PRF` or `PIN`) and the share of staff who carry
  it, as IT reports it.
- **Done when**, in this order:
  - the owner has answered Q6 of §8 and confirmed how his Q1 and Q2 answers are read (done,
    2026-12-01, each as recommended, §8); Q1–Q5 were answered the same day;
  - the "S0 results" table records, for each phone model, its unlock and the share of staff who
    carry it;
  - if the passkey unlock works for fewer than half of the staff in that table, the author and the
    second reviewer revise ADR-043 (still Proposed) and §3.3–§3.4, and both go back to design
    review;
  - if PRF fails only on passkeys made before S2, `method.readd` (§3.3) is added to S3a;
  - the design-review skill has run on ADR-043 (done, Review trail), this design is in line with
    it (v1.3), and ADR-043 is accepted.

### S1 — Groundwork (ships to every user; no copy)

Nothing in S1 waits for §8, ADR-043 or the matrix. Items 1–3 are built with this design, in one
PR with one `CHANGELOG.md` entry, which may merge: ADR-044 was accepted on 2026-12-01 (§5.2).
Item 4, the platform sign-out, is its own PR, and lands before S2.

1. **The photo call** (built). `apps/web/src/modules/hr/attendance/pages/MyAttendancePage.tsx`
   reads `useMyPhotoUrl()` (`apps/web/src/platform/home/home-api.ts:47`,
   `/hr/employees/me/photo`) in place of `useEmployeePhotoUrl`, and
   `apps/web/src/modules/hr/attendance/attendance-routes.spec.ts:155-158` pins it. My Attendance
   no longer writes a `permissionDenied` row for an ordinary employee.
2. **The cross-tab refresh lock** (built). In `apps/web/src/shared/lib/api-client.ts`, `refreshOnce`
   runs `rotateOnce` inside `navigator.locks.request('ecms-auth-refresh')`; a lock refused answers
   `unavailable`; without Web Locks each tab renews as before. `RenewOutcome` and every line
   `idle-session-wiring.spec.ts` pins are unchanged. `apps/web/src/shared/lib/api-client.spec.ts`
   («renewals take turns across tabs») shows two tabs refreshing together keeping the session.
3. **Mutations fail offline; the connectivity state.** Its decision record is ADR-044 (Accepted
   2026-12-01, §5.2), written with this design; the PR may merge, ADR-044 being accepted.
   - **Files:**
     - `apps/web/src/shared/lib/query-client.ts`: mutations `networkMode: 'always'`; a query with
       nothing cached `'always'` too, decided per query from what the cache holds; the query error
       toast skipped while `onlineManager.isOnline()` is false.
     - `apps/web/src/shared/lib/errors.ts`: `OFFLINE` and `OUTCOME_UNKNOWN` in `FRIENDLY` (en,
       ar), each worded from what the api client recorded at send time, never from
       `navigator.onLine` when the error is worded (§3.8).
     - `apps/web/src/shared/lib/api-client.ts`: `setOnRequestOutcome`; the send-time record of a
       request with no answer (`notSent`, `outcomeUnknown`, read by `unansweredAs`); and
       `readAnswer`, which reports `reached: true` once the api's envelope or a text, blob or
       binary body is read (§3.8). `healthLiveUrl()`, the probe's URL, is already there, made with
       the lock; this PR tests it.
     - New `apps/web/src/platform/offline/connectivity.ts`: the store, the probe (`{status: 'ok'}`
       only), `askApi()`, and the transition table of §3.8, with a request that gets no answer
       only starting the probe.
     - `apps/web/src/main.tsx`: `startConnectivity()`, and `setOnRequestOutcome` registered.
     - `apps/web/src/platform/app/stale-build.ts` and `apps/web/src/platform/app/ErrorBoundary.tsx`:
       no reload while not online, nor without the api's answer; `pageNotSaved` with
       `common.backHome`, and a reload once online and the api has answered (§3.8).
     - `apps/web/src/platform/notifications/pages/NotificationsInboxPage.tsx`: the mark-read of a
       notification opened from a push gets its own `useMutation` with `onError: () => undefined`;
       the row's mark-read button keeps `readOne` (ADR-044 decision 5, §3.8).
     - `apps/web/src/modules/hr/contracts/api/contract-queries.ts` and
       `apps/web/src/modules/hr/notification-rules/components/RuleEditor.tsx`: the previews and the
       rule's check declare `onError: toastUnlessUnanswered` (ADR-044 decision 5, §3.8).
     - `apps/web/src/modules/atm/api/settings-queries.ts`,
       `apps/web/src/modules/atm/components/settings/LegacyHistoryCard.tsx`,
       `apps/web/src/modules/operations/api/operations-queries.ts` and
       `apps/web/src/modules/operations/pages/CrewBoardPage.tsx`: the two reads a person waits on
       use `fetchQuery`, never a `refetch()` that pauses (§3.8); the card keeps the rows it holds
       when that read fails.
     - `apps/web/src/modules/fleet/lib/vehicle-contract-save.ts`,
       `apps/web/src/modules/fleet/pages/VehicleContractEditorPage.tsx` and
       `apps/web/src/modules/fleet/components/VehicleContractFilesSection.tsx`: an upload that met
       no answer once sent (a gateway's page) is said to be possibly attached, never «could not be
       uploaded», which invites a second copy (ADR-044 decision 2).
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
   - **Tests:** new `apps/web/src/shared/lib/query-client.spec.ts` (with the `networkMode`
     source guard); `apps/web/src/shared/lib/errors.spec.ts`;
     `apps/web/src/shared/lib/api-client.spec.ts` (request outcomes, the send-time record,
     `healthLiveUrlOf`); `apps/web/src/shared/lib/api-client-progress.spec.ts`; new
     `apps/web/src/platform/offline/connectivity.spec.ts`; new
     `apps/web/src/platform/offline/OfflineBanner.spec.tsx`;
     `apps/web/src/platform/app/stale-build.spec.tsx`; new
     `apps/web/src/platform/app/bootstrap.spec.ts`;
     `apps/web/src/modules/hr/attendance/mobile/components/MobilePunchCardView.spec.tsx`; new
     `apps/web/src/platform/notifications/inbox-mark-read.spec.ts`; new
     `apps/web/src/modules/hr/contracts/previews-quiet-offline.spec.tsx` (§6).
   - **Done when:**
     - an approval tapped in airplane mode fails at once with `OFFLINE` and is never sent later;
     - a write whose connection drops before the answer reads `OUTCOME_UNKNOWN`, never `OFFLINE`;
     - an unopened screen offline shows `pageNotSaved` instead of reloading into `/login`, and
       loads once the network returns and the api answers;
     - a notification opened from a push in airplane mode raises no toast;
     - with connectivity driving `onlineManager`, a page opened in airplane mode still reaches
       `/login` after the bootstrap's three attempts (§2).
4. **The platform sign-out, for every account** (its own PR, before S2). ADR-043 decision 10
   relies on it, and does not decide it. A deliberate sign-out leaves no per-account `localStorage`
   key but two it keeps on purpose and, even when made without the network, no live session
   (§3.8). The two: the passkey offer's «not now» (`ecms.passkeyOffer.<userId>`), which ADR-035
   decision 5 holds for thirty days on that browser, and an unsaved ATM zone draft
   (`ecms.atmMap.zoneDraft.<userId>.<branchId>`), which only its own author is offered back
   (`docs/12-planning/atm-map-zones.md` DM-29) and which a sign-out must not lose.
   - **Files:**
     - New `apps/web/src/platform/auth/useSignOut.ts`: the Topbar's sign-out, extracted, with the
       signature of §3.4. It clears `ecms.nav.recent.<userId>`, `ecms.offlineOffer.<userId>` and
       `ecms.session.lastActivityAt`, and when `/auth/logout` cannot be reached it leaves the
       pending sign-out (`ecms.pendingSignOut`, §3.8), tried once more at once when the page is
       online. Either way it signs the other tabs out, unless a later sign-in has replaced this
       page's session (§3.8).
     - New `apps/web/src/platform/auth/pending-sign-out.ts`: the pending sign-out (§3.8): its key,
       its completion under the `ecms-pending-sign-out` lock, `signInTurn` for the answers that
       open a session, the latest sign-in (`holdsLatestSignIn`), `announceSignOut`, and
       `startPendingSignOut`, called from `main.tsx`, which also signs the page out when another
       tab signs out.
     - `apps/web/src/shared/lib/api-client.ts`: `renewWithoutPresence()`, the completion's refresh:
       the shared single flight and the `ecms-auth-refresh` lock, with `presence: false`.
     - `apps/web/src/platform/layout/Topbar.tsx`: `useSignOut('/login')`, rendering its
       `confirmation`.
     - `apps/web/src/platform/auth/IdleSessionGuard.tsx`: «Sign out now» calls `useSignOut` with
       the guard's `signedOutPath` less `?reason=idle`, and the guard renders its
       `confirmation`; the countdown's `endSession` is unchanged (§3.4). The tick stops once a
       sign-out is under way, and starts again if the person cancels it.
     - `apps/web/src/modules/gold/portal/PortalShell.tsx` and
       `apps/web/src/modules/hr/recruitment/applicant-portal/ApplicantPortalShell.tsx`: each
       portal's button calls `useSignOut` with the portal's own sign-in, since the sign-out is for
       every account.
     - `apps/web/src/main.tsx`: the pending sign-out completed before the bootstrap, which does not
       run while it is pending, and again on the return to `online`.
       `apps/web/src/platform/app/App.tsx` is unchanged: the page starts `signedOut` while one is
       pending, so the bootstrap query, enabled on `unknown`, never runs.
     - `apps/web/src/platform/auth/api.ts`: a successful sign-in drops it where its answer lands
       (`signInTurn`), so `apps/web/src/platform/auth/LoginPage.tsx` is unchanged, and the
       portals' sign-ins drop it too; `bootstrapSession` returns `null` while one is pending.
     - `apps/web/src/platform/navigation/NavPrefs.tsx` exports `recentKeyOf`, the name of its
       per-account key.
   - **Contracts:** none. **Server:** none; `POST /auth/logout` is unchanged.
   - **Tests:** new `apps/web/src/platform/auth/useSignOut.spec.ts` and
     `apps/web/src/platform/auth/sign-out-wiring.spec.ts` (§6);
     `apps/web/src/platform/app/landing.spec.tsx` holds the Topbar's cache clear in
     `useSignOut.ts`. `idle-session-wiring.spec.ts` stays unedited.
   - **Done when:** a sign-out in airplane mode, followed by an online open, leaves no live session
     on the server and no per-account key on the phone but the two kept on purpose; and a sign-out
     in airplane mode followed by someone else's sign-in as the network returns leaves their
     session live, and so does a sign-out made in a tab that still showed the account they
     replaced; a sign-out in one tab, online or not, signs every other tab out.

### S2 — Server grants

- **Files:**
  - New `apps/api/src/platform/auth/offline-grant.model.ts` (with `offlineGrantIndexesReady()`),
    `apps/api/src/platform/auth/offline-grant.service.ts` and
    `apps/api/src/platform/auth/offline-grant.controller.ts`.
  - `apps/api/src/platform/auth/auth.routes.ts`: the five routes with their limits (§3.11);
    `/logout` is unchanged.
  - `apps/api/src/platform/auth/auth.validation.ts`: re-exports the offline schemas, as it does
    every route schema.
  - `apps/api/src/platform/auth/auth.service.ts`: the grant hooks of §3.11 in `revokeOwnSession`,
    `revokeAllSessionsForUser` and `changePassword` (`revokeSession` and `logout` unchanged);
    `buildMe` filling `offlineEnabled`.
  - `apps/api/src/platform/auth/passkey.service.ts` (`prf` asked for at registration) and
    `apps/api/src/platform/auth/passkey.store.ts` (the removal hook: `removeOne` by
    `findOneAndDelete`, `removeAllForUser` with its reason, §3.11).
  - `apps/api/src/platform/auth/auth.settings.ts`: `auth.offline.enabled`, default `false`.
  - `apps/web/src/platform/localization/i18n.ts`: the S2 keys; `apps/web/src/shared/lib/errors.ts`:
    the wording of the three `AUTH_OFFLINE_*` codes in its `FRIENDLY` table (§3.14);
    `apps/web/src/modules/system-admin/users/components/UserActivityTab.tsx`: the two audit actions
    in `TRANSLATED_ACTIONS` (§3.13).
  - As built (S2, review): `apps/api/src/workforce-reset/targets.ts` classifies `offline_grants`
    (it has `employeeId`) as `purge`, a phone somebody may use the app offline on, so HR's
    permanent delete and the workforce reset delete a person's grants and do not refuse to start;
    `apps/api/src/infrastructure/observability/sentry.ts` and
    `apps/api/src/infrastructure/logging/logger.ts` keep the check secret out of error events and
    logs (§3.13).
  - `docs/05-database/database-design.md`; `docs/02-architecture/account-lifecycle.md` (which
    decisions about a phone or an account revoke grants); `docs/06-security/security-architecture.md`
    §5: grant renewals are not audited, as session refreshes are not.
- **Contracts:** new `packages/contracts/src/platform/auth-offline.ts`, exported from
  `packages/contracts/src/index.ts`; `packages/contracts/src/platform/auth.ts` (`offlineEnabled?`,
  creation `extensions`); `packages/contracts/src/platform/settings.ts`;
  `packages/contracts/src/platform/audit.ts`; `packages/contracts/src/errors/index.ts` (the three
  `AUTH_OFFLINE_*` codes).
- **Tests:** new `apps/api/src/platform/auth/offline-grant.service.spec.ts`; new
  `apps/api/tests/integration/auth-offline.spec.ts`;
  `apps/api/src/platform/auth/passkey.service.spec.ts`; new
  `packages/contracts/src/platform/auth-offline.spec.ts` and
  `packages/contracts/src/platform/auth.spec.ts`;
  `apps/api/src/platform/settings/settings-inventory.spec.ts` (64 settings become 65, with
  `SettingKeys.OfflineEnabled` in `EXPECTED.auth`);
  `apps/web/src/modules/system-admin/settings/pages/SettingsPage.spec.tsx` (73 keys become 74, with
  the `SHAPES` entry `{ type: 'boolean', defaultValue: false }`). As built (S2, review):
  `apps/api/src/workforce-reset/targets.spec.ts` (`offline_grants` purged),
  `apps/api/src/infrastructure/observability/sentry.spec.ts` and
  `apps/api/src/infrastructure/logging/logger.spec.ts` (the check secret), and
  `apps/web/src/modules/system-admin/system-admin-i18n.spec.ts` (the Activity tab's set).
- **Done when:**
  - every row of the §3.8 answer table passes in `offline-grant.service.spec.ts`;
  - every row of the §3.8 revocation table passes in `auth-offline.spec.ts`, including the
    inactivity and `refresh-reuse` row (the grant kept), a plain `POST /auth/logout` leaving the
    grant, and the phone's report revoking it as `wiped-on-device`.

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
    - `copy-crypto.ts`: make the copy key pair, wrap and unwrap its private half under a KEK, and
      seal and open an envelope with HPKE base mode (RFC 9180, §3.5); pure WebCrypto, no new
      dependency, no storage;
    - `copy-store.ts`: the `ecms-offline` database through `idb.ts`: the header, the records, and
      deleting the database;
    - `allow-list.ts`: the read and route registry of §3.1, the platform's entries 1–2,
      `ME_SHAPE_VERSION`, and `isAllowed(queryKey, me)`;
    - `persist.ts`: the cache subscription that writes records stamped with their shape version,
      and hydration by declared version, with `gcTime: Infinity`, after an unlock (§3.6);
    - `prefetch.ts`: runs every registered prefetch (as built: writes what it fetched, then
      sweeps the keys that left the window, §3.6);
    - `clock.ts`: the rules of §3.9;
    - `eligibility.ts`: the three conditions of §3.2, from its injected environment, answering
      `offer`, `installFirst` or `none`;
    - `grant-api.ts`: the request functions of the five grant routes;
    - `test-fakes.ts`: in-memory `locks`, `Storage`, `credentials.get` and `matchMedia`, imported
      only by specs.
  - New `apps/web/src/modules/hr/offline.ts`: HR's reads, prefetch and routes with their loaders
    (§3.1); `apps/web/src/platform/app/App.tsx` calls it at start-up.
  - *As built:* `apps/web/src/modules/hr/attendance/api/attendance-queries.ts`,
    `apps/web/src/modules/hr/leave-management/api/leave-queries.ts`,
    `apps/web/src/platform/home/home-api.ts` and
    `apps/web/src/platform/navigation/me-applications-queries.ts`: each hook of an allow-listed key
    takes its key and fetch from a `…Query()` value beside it, which the prefetch uses too (§3.1);
    the hooks are otherwise unchanged.
- **Tests:** new `copy-crypto.spec.ts`, `copy-store.spec.ts`, `clock.spec.ts`,
  `eligibility.spec.ts`, `allow-list.spec.ts`, `persist.spec.ts` and `prefetch.spec.ts` (§6). *As
  built, also:* new `grant-api.spec.ts`, `test-fakes.spec.ts` (the fakes' own behaviour), and
  `offline-guards.spec.ts` with its first four guards (§6, Guards).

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
    - `warm-chunks.ts`; `start.ts` with its S3a.3 triggers (§3.1), the open copy's lock among
      them; `UnlockScreen.tsx`, `OfflineRouteBlocked.tsx`, `LastUpdated.tsx`.
  - `apps/web/public/sw.js`: `networkFirstShell` replaces the cached shell only once the assets it
    names are in `ASSET_CACHE` (§3.6); `VERSION` unchanged.
  - `apps/web/src/platform/offline/OfflineBanner.tsx`: `banner` with the last update,
    `unlock.until`, `expiry.soon` in amber and then red (§3.9), and the `lockNow` button while
    `offline`.
  - `apps/web/src/main.tsx`: `startOffline()`, after `startConnectivity()`.
  - `apps/web/src/store/authSlice.ts`: `locked`, `offline`.
  - `apps/web/src/platform/router/RequireAuth.tsx`: through `route-gate.ts`, `UnlockScreen` when
    `locked`, the registered routes when `offline`; `<IdleSessionGuard>` keeps its place on the
    signed-in branch.
  - `apps/web/src/modules/hr/attendance/pages/MyAttendancePage.tsx`: cached periods, `LastUpdated`,
    and `attendanceNote`.
  - `apps/web/src/modules/hr/leave-management/pages/MyLeavePage.tsx`: the list hidden and the
    request disabled offline, with `leaveNeedsConnection`.
  - `apps/web/src/modules/hr/employee-management/employees/pages/MyProfilePage.tsx`: the offline
    summary card.
  - `apps/web/src/platform/localization/i18n.ts`.
- **Tests:** new `prf.spec.ts`, `copy.spec.ts`, `route-gate.spec.ts`, `offline-lock.spec.ts`,
  `warm-chunks.spec.ts` and `start.spec.ts`; new `apps/web/src/store/authSlice.spec.ts` and
  `apps/web/src/platform/router/require-auth-wiring.spec.ts`; the shell cases of
  `apps/web/src/platform/app/service-worker.spec.ts` (§6).
- *As built:* new also `open-copy.ts` (the open copy's facts for the banner, §3.4), and
  `apps/web/src/modules/hr/attendance/api/attendance-queries.ts` (`cachedMyPeriods`),
  `apps/web/src/modules/hr/attendance/components/EmployeePeriodView.tsx` (`savedPeriods`) and
  `apps/web/src/modules/hr/leave-management/api/leave-queries.ts` (`useLeaveRequests` takes
  `enabled`) for the pages, and `apps/web/src/platform/home/WelcomePage.tsx` (`LastUpdated` on
  `/`). `route-gate.spec.ts` holds the gate as a table; the rendered screens, the banner and
  `RequireAuth` for each status are new `offline-screens.spec.tsx`, the three HR pages new
  `apps/web/src/modules/hr/offline-pages.spec.tsx`, and `/` a case of
  `apps/web/src/platform/home/welcome.spec.tsx`. No `OfflineIdleLock.tsx`: the open copy's lock is
  `start.ts`'s (§3.4).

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
- **Tests:** new `reconnect.spec.ts` and `wipe.spec.ts`; `offline-guards.spec.ts` (made in S3a.2);
  `start.spec.ts` (the S3a.4 triggers); `apps/web/src/platform/auth/passkeys.spec.tsx` (§6).
- *As built:* new also `enrol.ts` (the offer's rules, the enrolment and turning off, §3.3),
  `sign-in-copy.ts` (what the sign-in page does with the copy, §3.4, §3.8) and
  `use-offline-phone.ts` (what the card and the section read), and `copy-store.ts` `clearCopy`.
  New specs: `enrol.spec.ts`, `sign-in-copy.spec.ts`, `reconnect-screens.spec.tsx`,
  `offline-enrol-screens.spec.tsx` and `apps/web/src/platform/auth/login-offline.spec.tsx`.
  Extended: `useSignOut.spec.ts`, `sign-out-wiring.spec.ts`,
  `apps/web/src/platform/app/bootstrap.spec.ts` and `apps/web/src/platform/home/welcome.spec.tsx`.
  `offline-guards.spec.ts` adds these guards:
  - the copy's database is deleted in `wipe.ts` only, and the wipe report is named there only;
  - neither the inactivity guard nor the auth loss wipes: neither names `wipeDeviceCopy`,
    `endSessionAndCopy` or `confirmAccountSwitch` (and `sign-out-wiring.spec.ts` holds the
    countdown's `endSession` and `main.tsx`'s auth loss to the same);
  - a passkey sign-in is posted only through `passkeys.ts`, from the sign-in hook;
  - a PRF result becomes a key only under `platform/offline/`;
  - a grant is issued only by `enrol.ts`;
  - the card and the section are mounted only on their two pages, each behind `me.offlineEnabled`.

**Contracts:** none beyond S2.

**Done when:** these cases of the phone QA script (§6) pass on one iPhone and one Android phone
from the matrix, in production with `auth.offline.enabled` off and the testers' accounts in
`auth.offline.pilotAccounts` (OM10 as built, 2026-12-02):
- open, unlock and lock in airplane mode;
- expiry, and the clock rules;
- a revoked grant wiped before any unlock;
- an online idle sign-out keeping the copy, and «Sign out now» wiping it;
- an account switch, and a colleague signing in with their own passkey on a shared phone;
- an offline sign-out followed by an online open, and by someone else's sign-in;
- the one touch: the sign-in page's passkey sign-in that also opens the copy (§3.4);
- a refresh whose reply is lost; two tabs reconnecting at once; a deploy between two offline opens;
  an entry chunk that fails after the new shell loaded; a page opened more than 5 minutes after
  unlocking.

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
    `onBeforeLock` and restored on opening for its own day (§3.7).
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
- *As built:* the reconnect sequence changed after all, in three places. Its step 4 counts the
  forms still queued once the queue was sent, before it wipes (`reconnect.ts` `discarded`), because
  the reason screen that says `wipe.discarded` is the one the sequence sets; the notice itself keeps
  its shape. After the S4 review, step 4 sends the queue whenever the page holds a live session,
  key or no key (§3.8), and a tab that takes another tab's renew answer still sends its own queue:
  the forms a tab added are in plain text in its memory alone, sealed to the tab that renewed.
  `wipe.unsentWarning` is read from the copy's plain header by `SignOutOfflineDialog.tsx` and
  `LoginPage.tsx`'s `SwitchAccountStep` as each is shown, so `useSignOut.ts` and
  `LoginPage.finish` are unchanged; the sign-in-again sheet's switch says it too. (That is the
  dialog's `offline` question, as S4 built it; since 2026-12-06 its online `unsent` question takes
  the count the sign-out read, and `useSignOut.ts` has changed: the entry below.) New also:
  `modules/hr/attendance/components/regularization-form.ts` (the dialog's rules) and the specs
  `send-queue/queue-screens.spec.tsx` (every S4 string where it is drawn, My Attendance's queued
  rows included, and the two toasts where each is raised: `queue.saved` by the dialog, pinned from
  its source, and `queue.sent` by the app's runner) and `RegularizationDialog.spec.tsx`. The
  done-when cases run in `send-queue/runner.spec.ts` through the real reconnect sequence; the HR
  direct edit's runs `fileRegularization` in `RegularizationDialog.spec.tsx` through the app's own
  mutation defaults, and the same spec pins from the dialog's source that the dialog hands its
  `employeeId` to that call.
- *Decided by the owner on 2026-12-06 (raised by the S4 review), «أيوه، حذّر قبل المسح»:* the
  online deliberate sign-out warns before it wipes a copy that still holds forms not yet sent. The
  S4 review had found that it asked nothing and wiped the copy with every form still queued (the
  sealed ones awaiting `queue.unlockToSend`, and the `refused` and `forbidden` ones not yet
  edited), as §3.14 then had it but against `wipe.ts`'s own rule that who wipes says so first.
  Built after S4, web only, with no server change (§3.8, «The online sign-out warns before it
  wipes forms not yet sent»):
  - `apps/web/src/platform/auth/useSignOut.ts`: `endSessionAndCopy`, online, reads this account's
    header before anything is sent (an account that can hold a copy only), and with
    `queueCount > 0` asks `confirm({ variant: 'unsent', unsent })` before the logout; a cancel
    answers null with nothing done; asked or not, the logout is tried only if the page is still
    online after the read. The not-online question is `confirm({ variant: 'offline' })`.
    The hook's `confirmation` stays the one element every caller renders, now with the question
    asked, put by `askQuestion`; `signOut(whileAsking?)` tells its caller as that question opens
    and closes.
  - `apps/web/src/platform/auth/IdleSessionGuard.tsx`: «Sign out now» passes `whileAsking`, so
    the countdown runs on beneath the question, either one (§3.4): before, it waited for the answer,
    which online left the server's clock running unrenewed and, with nobody answering, the account's
    screen up for good. It puts no warning up over the question (a second `Dialog` over it could
    leave the page unable to scroll once both had closed). At the end of the window the tick takes
    the question down unanswered, and the next tick ends the session through `endSession`, the
    copy kept.
  - `apps/web/src/platform/offline/SignOutOfflineDialog.tsx`: the `variant` prop (`offline` by
    default, or `unsent` with the count given), which says `signOutUnsent` instead of
    `signOutOffline`.
  - `apps/web/src/platform/localization/i18n.ts`: `platform.offline.signOutUnsent` (§3.14), which
    says the saved copy goes, so that `wipe.unsentWarning` under it («ستُحذف معها…», "with it")
    names the copy.
  - `apps/web/src/platform/offline/wipe.ts`: its rule that who wipes says so first names the online
    sign-out too.
  - Tests: the online cases of `wipe.spec.ts` (asked before the logout, a cancel doing nothing,
    the order, the network lost while asked or while the header was read, none waiting, another
    account's copy, an unreadable header, an account that cannot hold a copy, the offline question
    unchanged); `askQuestion` in `useSignOut.spec.ts`; the source pins of
    `apps/web/src/platform/auth/sign-out-wiring.spec.ts`, the guard's included; and the online
    question's words and count in both languages in `send-queue/queue-screens.spec.tsx`.

### S3b — The PIN

Built last (see Order), and only once the owner has accepted §8 Q6, the PIN residual: he accepted
it on 2026-12-01 («موافق»), so S3b may be built. Its PBKDF2 iteration count is calibrated on each
phone when the PIN is set, to about 1 s there, between `PIN_PBKDF2_MIN_ITERATIONS` (600,000) and
`PIN_PBKDF2_MAX_ITERATIONS` (6,000,000), and recorded in `pbkdf2Iterations` (the owner's decision
of 2026-12-06, «الموبايل يقيس نفسه», §3.5, §8), so S3b depends on S0 for nothing. It is offered
only where the fingerprint path is unavailable (§3.3), passkeys switched off included. With it
comes his second decision of that day, «أيوه، نفس التحذير»: turning offline use off on a phone
warns first when its copy still holds unsent forms (§3.8). The switch `auth.offline.enabled`
stays off, so the PIN reaches the pilot accounts only (OM10).

- **Files:**
  - Server:
    - New `apps/api/src/platform/auth/step-up.ts`: the step-up taken out of
      `passkeyService.registrationOptions` (`proveItIsThem`; `TOTP_GUESS_LIMIT`, moved there; the
      types `StepUpProof`, `StepUpStep` and the branded receipt `SteppedUp`, §3.11).
    - `apps/api/src/platform/auth/auth.service.ts`: `stepUp(ctx, proof, step)`;
      `countFailedPassword`'s comment covers both steps.
    - `apps/api/src/platform/auth/passkey.service.ts`: `registrationOptions` calls
      `authService.stepUp(ctx, proof, 'passkey-step-up')` after the switch and the audience; the
      imports nothing uses any more go.
    - `apps/api/src/platform/auth/offline-grant.controller.ts`: the step-up before a `pin` issue,
      with the password and the code taken off the body and the receipt handed to `issue`.
    - `apps/api/src/platform/auth/offline-grant.service.ts`: `issue(ctx, input, steppedUp)`; a
      `pin` grant needs the receipt and binds no passkey (`pinNeedsItsStepUp`); the passkey check
      moved into `ownPasskey`; `revokedMeanwhile` reads only a PIN grant's session.
    - `apps/api/src/platform/auth/auth.routes.ts`: a comment (the issue checks a password for a
      PIN grant; its limits are unchanged).
    - `apps/api/src/infrastructure/observability/sentry.ts` (`totpCode` scrubbed by name, and the
      scrub run on transactions too: `beforeSendTransaction` beside `beforeSend`) and
      `apps/api/src/infrastructure/logging/logger.ts` (`*.totpCode`), §3.13.
  - Web, in `apps/web/src/platform/offline/`:
    - new `pin.ts`: what a PIN is, the weak PINs, the calibration, the tries and the PIN limit
      (§3.3–§3.5);
    - `copy-crypto.ts`: `kekFromPin`, `pbkdf2Probe` and `PIN_SALT_BYTES`;
    - `copy-store.ts`: `rpId` optional, and the method's key fields, both ways (§3.5);
    - `copy.ts`: `makeCopy` for either method (`PasskeyCopyInput` or `PinCopyInput`);
    - `prf.ts`: a header without `rpId` is `notPasskey`;
    - `enrol.ts`: `offerPin`, `enrolThisPhoneWithPin`, the steps both methods share
      (`enrolWithKek`), and `turnOffThisPhone`'s question (`confirmUnsent`, §3.3);
    - `reconnect.ts`: the notice's reason `pinLimit`;
    - `wipe.ts`, `grant-api.ts` and `sign-in-copy.ts`: comments;
    - new `PinPad.tsx`: one masked digits field (`type="text"`, `inputMode="numeric"`,
      `autoComplete="off"`, never `type="password"`, so a password manager neither saves the PIN
      nor offers it in place of the account's password), which folds Arabic digits and submits at
      six;
    - new `PinSetupForm.tsx`: the PIN twice, the current password and, for an account with TOTP,
      the code; it starts the calibration when it mounts, and reads the employee code and the
      birth date from the cached summary for the weak-PIN check; a hidden, read-only
      `autocomplete="username"` field naming the account stands before the password, so no
      password manager takes the PIN for a username. The card and the section both use it;
    - `OfflineEnrolCard.tsx` and `OfflineSecuritySection.tsx`: `offerPin`, the PIN after
      `noPrf`, and `installFirst` wherever eligibility answers it; in the section, the PIN in its
      `evicted` state too, and the turn-off's question when forms wait (`turnOffUnsent`, with
      `wipe.unsentWarning` and the count);
    - `use-offline-phone.ts`: the relying party's options unavailable, or not the page's address,
      turn the offer into the PIN; a passkey answered `noPrf` falls back to it; the step-up's
      refusals are worded as the sign-in page words them;
    - `UnlockScreen.tsx`: the PIN method (§3.4); `send-queue/PendingSendsSheet.tsx`: the PIN
      unlock to send (§3.7); `WipeNotice.tsx`: the `pinLimit` notice (`pin.wiped`).
  - `apps/web/src/platform/localization/i18n.ts`: the S3b keys (above).
- **Contracts:** `packages/contracts/src/platform/auth-offline.ts`: `IssueOfflineGrantSchema` gains
  `password` and `totpCode?`, passkey registration's own fields, refined so `pin` ⇒ `password` and
  no `boundCredentialId`, and `passkey` ⇒ no `password` or `totpCode` (§3.12). No error code is
  added.
- **Tests** (§6): `packages/contracts/src/platform/auth-offline.spec.ts`, its case refusing the
  PIN replaced by the PIN's own; new `apps/api/src/platform/auth/step-up.spec.ts`; the step-up
  cases of `apps/api/src/platform/auth/passkey.service.spec.ts`, run on the real `step-up.ts`;
  the PIN grant in `offline-grant.service.spec.ts` and
  `apps/api/tests/integration/auth-offline.spec.ts`, each in place of its case refusing the PIN;
  `sentry.spec.ts`, new `sentry-init.spec.ts` and `logger.spec.ts`; new `pin.spec.ts` (the folded
  digits, the weak PINs, the attempt counter counted before the derivation, the 30-second wait,
  the fifth try wiping and leaving the report, and the calibration); the PIN's KEK and the probe in `copy-crypto.spec.ts`; `copy-store.spec.ts`,
  `copy.spec.ts`, `prf.spec.ts` and `grant-api.spec.ts`; `enrol.spec.ts` (the offer's table in
  place of its fingerprint-only case, the enrolment by PIN, the turn-off's question); the S3b
  guards of `offline-guards.spec.ts`; and the screens' specs.
- **Done when:** the phone QA script's PIN cases pass on a phone without PRF, or with passkeys
  switched off, in production on the pilot accounts (OM10): enrolment with the password (and the
  TOTP code where the account has one); unlock by PIN, typed in either script; five wrong PINs; a
  password sign-in followed by the PIN in `PendingSendsSheet` to send; and turning offline use off
  with forms waiting, asked first. The QA records, for each phone, the count it calibrated (the
  header's `pbkdf2Iterations`, read through the remote inspector) and how long an unlock takes,
  the slowest phone at hand among them.

### Rollback and turning it off

1. Turn `auth.offline.enabled` off, and empty `auth.offline.pilotAccounts` (while the switch is
   off, a listed account keeps offline use, §3.13). Grant issue is refused, and every phone is
   answered `wipe` at its next contact; a phone that still holds a live session sends first what
   its page can read (§3.8 step 4), and every other phone discards its unsent forms. This cannot be
   undone for the phones: turning the switch back on restores nothing, and every phone enrols again
   (§3.13).
2. Keep S2, S3a, S4 and S3b deployed for ten days after the switch goes off and the list is
   emptied: 72 hours for every grant to expire, then 7 days for a phone that stays offline to wipe
   its expired copy at its first open (§3.9).
3. Only then revert, if wanted, in reverse order: S3b, S4, S3a, S2. S1 stands alone. A full revert
   also needs a new ADR superseding ADR-043, and S0's and S2's document edits reverted
   (security-architecture §1, §3 and §5, the api-standards §6 note, account-lifecycle and
   database-design). A revert of S3a puts `sw.js`'s shell rule back as it was.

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

**Decided on 2026-12-02: where the trial runs (OM10).** The trial was to run on staging with the
switch turned on there. There is no staging environment: Railway has production only. The owner
decided that offline use is tried in production, on his own phones, with named test accounts
only, while every other employee sees nothing; once the phone QA passes, he turns
`auth.offline.enabled` on for everyone. As built: the switch stays off, and
`auth.offline.pilotAccounts` names the test accounts (up to 20 usernames). A listed account is
treated exactly as if the switch were on; every other account exactly as with it off, so taking an
account off the list, or emptying it, wipes its phones at their next contact (§3.13). When the
switch goes on for everyone the list is emptied in the same visit, so that the switch alone is the
emergency off afterwards (OM10, §3.13).

**Decided on 2026-12-06: the online sign-out warns before it wipes forms not yet sent.** The S4
review found that a deliberate sign-out made online deleted the copy with the forms still waiting
in it, without a word (§7 S4). Asked whether it should warn first, the owner answered
«أيوه، حذّر قبل المسح» (yes, warn before the wipe): when forms wait, the sign-out shows their count
before it signs out, like the question a sign-out without the network asks, and a cancel changes
nothing at all. As built: `signOutUnsent` (§3.8, §3.14).

**Decided on 2026-12-06: the PIN's cost is set on each phone, its Arabic digits are read as the
same PIN, and turning offline use off warns first.** These came with S3b, and the owner settled
them that day.
- **The PIN's cost.** The design had S0's matrix measure, on the slowest phone, the PBKDF2 count
  that takes about 1 s there, and every phone use that one constant. Asked how the cost should be
  set, the owner answered «الموبايل يقيس نفسه» (the phone measures itself). As built: each phone
  calibrates the count when the PIN is set, to about 1 s on itself, never below 600,000
  iterations, his floor, and records it with the copy, which always opens with the count it was
  made with. There is no measured constant, and S3b waits for nothing of S0 (§3.5, §7). The cap,
  6,000,000 (ten times the floor), is an engineering choice made with S3b, not one of his
  decisions. Q6's residual is unchanged: each guess costs about 1 s of that phone's own time, and
  the keyspace, not the cost, is the limit (§4).
- **Turning offline use off.** Turning offline use off on this phone from the Security page
  deleted the copy's unsent forms without a word, for a copy of either method (as S3a.4 and S4
  built it), and with the PIN it would meet the person who forgot theirs. Asked whether it should
  give the warning the sign-out gives (the decision above), he answered «أيوه، نفس التحذير» (yes,
  the same warning): when forms wait, it asks first, with their count (`wipe.unsentWarning`), and
  a cancel changes nothing (§3.3, §3.8).
- **Arabic digits.** A phone set to Arabic types `٠`–`٩`. He decided that they are folded to ASCII
  (`asciiDigits`) before a PIN is judged or derived, so a PIN set in one script opens in the
  other and is never counted as a wrong try for being typed the other way (§3.3, §3.4).

**Put to him on 2026-12-01, answered the same day.** The design review of ADR-043 and ADR-044
(Review trail) ran after he had answered, and raised three points: Q6, the PIN residual, which was
not before him when he answered; and two confirmations of how his Q1 and Q2 answers are read. He
answered all three as recommended: Q6 «موافق» (accepted); Q1's reading «اللي ما اتصلش من أطول مدة»
(the phone least recently in contact with the server); Q2's reading «موافق». ADR-043's condition 1
is therefore met, and S3b, which waited for Q6, may be built.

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
   yes. On a no, the three cases delete everything too: the server also revokes the grant on
   `idle-timeout` and `refresh-reuse`, the phone wipes at the inactivity countdown, and
   `permissionsChanged` discards the queue. §3.8 and §7 then go back to design review before S2.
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
6. **The 6-digit app code** (put to him on 2026-12-01; answered «موافق», accepted, the same day,
   as recommended, so S3b may be built). On phones that use the 6-digit app code because they
   cannot unlock with a fingerprint, anyone who can unlock the phone
   itself, colleagues on a shared phone included, can connect it to a computer, get past the
   five-try limit, guess the code on the computer, and then read the saved copy, which holds only
   the employee's own data. The code stops casual looking; it does not protect against someone
   holding the phone unlocked and a computer (§4). Do you accept this? The recommendation is to accept it. On a no, the app code is not built (no
   S3b), and phones that cannot unlock with a fingerprint get no offline mode.
   «التوصية: القبول. على الهواتف التي تستخدم رمز التطبيق المكوّن من 6 أرقام بدلًا من البصمة، يستطيع من
   يعرف قفل شاشة الهاتف، ومنهم الزملاء على هاتف مشترك، أن يوصله بحاسوب فيتجاوز حدّ المحاولات الخمس
   ويخمّن الرمز على الحاسوب، ثم يقرأ النسخة المحفوظة، وهي لا تحوي إلا بيانات الموظف الشخصية. فالرمز
   يمنع الاطلاع العابر، ولا يحمي من شخص معه الهاتف مفتوحًا وحاسوب. وإن لم توافق، لا يُبنى رمز
   التطبيق، ولا تحصل الهواتف التي لا تدعم الفتح بالبصمة على الاستخدام دون اتصال. هل توافق؟»

**Two confirmations** (put to him on 2026-12-01; the recommendation for each was yes, and he
confirmed both the same day):
- **Q1, "the oldest phone".** The list he approved in Q1 says a fourth phone «فيحل محل أقدم
  الهواتف» (replaces the oldest phone). The design reads "the oldest" as the phone least recently
  in contact with the server, not the first one enrolled, so that the copy on a phone still in
  daily use is not the one deleted (§3.11). On a no, the grant replaced is the one enrolled first
  (the oldest `createdAt`), a change to `issue` and `renew` made before S2 merges.
  «التوصية: الموافقة. في السؤال الأول وافقتَ على أن تفعيل الاستخدام دون اتصال على هاتف رابع يحل محل
  أقدم الهواتف. نقترح أن يكون الأقدم هو الهاتف الذي لم يتصل بالخادم منذ أطول مدة، لا أول هاتف فُعّل
  عليه الاستخدام، حتى لا تُحذف نسخة هاتف ما زال الموظف يستخدمه كل يوم. هل توافق؟»
  **Answered on 2026-12-01:** «اللي ما اتصلش من أطول مدة» (the one that has not been in contact
  for the longest time), the reading recommended: the grant replaced is the one least recently
  contacted, and nothing changes.
- **Q2, "one fingerprint touch".** His answer, «لمسة بصمة واحدة», is read as approving the
  recommended steps before sending after a long disconnection: one fingerprint touch for a copy
  opened by fingerprint; for a copy opened by the app code, because the phone cannot unlock with a
  fingerprint, the password, then the authenticator code where the account has one, then the app
  code (OM6). He named only the fingerprint touch. On a no, the steps for an app-code copy go back
  to design review before S3b, which builds them; the fingerprint path is unaffected.
  «التوصية: الموافقة. في السؤال الثاني كانت إجابتك: لمسة بصمة واحدة. نفهم منها موافقتك على الخطوات
  المقترحة قبل إرسال الطلبات بعد انقطاع طويل: لمسة بصمة واحدة لمن يفتح النسخة بالبصمة، أما من يستخدم
  رمز التطبيق لأن هاتفه لا يدعم الفتح بالبصمة فيُدخل كلمة المرور، ثم رمز المصادقة إن كان يستخدمه، ثم
  رمز التطبيق. هل هذا ما قصدته؟»
  **Answered on 2026-12-01:** «موافق» (approved), as recommended: the steps of OM6 stand, and
  nothing changes.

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

Stage E re-run (once, after the §7 rewrite): 54 findings, 16 duplicates merged, 0 dropped; 38 fixed (1 Blocker, 15 Majors, 22 Nits), 0 contested, 0 accepted, 0 declined, 0 open. Its main fixes: S1's photo call and refresh lock recorded as made with this design and ADR-043/043 as existing; the new setting's specs and labels; an optional `offlineEnabled`; the probe URL and transition table; `onBeforeLock`, `PendingSendsSheet`, `useSignOut`'s signature and `start.ts`; Q5's outcome on a no; S3a split into four PRs.

Dropped: AC:comprehension:13, under rule (b): ADR-035 §9 is already superseded by the merged
ADR-036; §5.1 says so.

**Fixed, A–C** (the 23 Majors; 41 Nits also fixed):
- The online idle sign-out reached the server as `logout` and would have wiped the copy:
  `logout { idle: true }` (§3.4, §3.11).
- Fixes needed today were held behind §8 and both ADRs: S1 waits for neither, and ADR-044 is only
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

v1.2 (2026-12-01): the owner's answers to §8 Q1, Q2 and Q5, and the rollout (OM10, the switch ships
off), recorded in the header, OM5, OM6, OM10 and §8.

v1.3 (2026-12-01): brought in line with ADR-043 and ADR-044 after their design review (below), as
ADR-043's acceptance condition 3 requires; where the two differed, the ADRs governed. The main
changes:
- Status: accepted as to §8 Q1–Q5 and OM10; ADR-043 Proposed until Q6, the two confirmations and
  S0; ADR-044 Proposed until its review is complete. §5.1 and §5.2 now point to the ADRs instead of
  restating them.
- Revocation: only decisions about a phone or an account revoke a grant (`revokeOwnSession`,
  `revokeAllSessionsForUser`, `changePassword`, the passkey store, `issue` and renew, `status()`,
  the phone's wipe report); `logout { idle: true }`, `LogoutSchema`, `idle-timeout-client` and the
  `revokeSession` hook are gone; a lost eligibility is answered `closed` and recorded
  `not-eligible` (§3.8, §3.11).
- The platform sign-out is S1 item 4, its own PR before S2: `useSignOut` for every account, the
  per-account keys cleared, and a pending sign-out completed before the next bootstrap. The wipe
  removes only the copy, and its report holds only `{grantId, checkSecret}` (§3.4, §3.8).
- Records: HPKE base mode (RFC 9180) built on WebCrypto, the envelope `{ v, shape, enc, ct }`, a
  shape version per entry in place of the build, and hydration with `gcTime: Infinity`; `sw.js`
  replaces its cached shell only once the new shell's assets are cached (§3.5, §3.6).
- The PIN: a password and TOTP step-up to set one, taken out of passkey registration (S3b), and
  the residual stated (§4) and put to the owner as §8 Q6.
- The grant cap counts unrevoked, unexpired grants and replaces the least recently contacted; each
  contact resets the clock's high-water mark; the role syncs at start-up and the eviction edge are
  stated; the off switch's cost is stated (§3.9, §3.11, §3.13).
- S0's gate counts staff, not phone models; the trial runs on staging (OM10, §6, §7).
- S1 describes the code as built: a request with no answer only starts the probe, the probe counts
  only `{status: 'ok'}`, a query with nothing cached runs `'always'`, `OFFLINE` and
  `OUTCOME_UNKNOWN` come from the api client's send-time record, `pageNotSaved` reloads only once
  online and the api answers, and the inbox's mark-read from a push declares its own `onError`
  (§3.8, §3.14, §6, §7).

v1.4 (2026-12-01): the owner's answers to §8 Q6 and the two confirmations (each as recommended), and ADR-044 accepted after its design review, recorded in the header, OM6, §3.15, §4, §5, §7 (S0, S1, S3b), §8 and the escalation list below.

v1.5 (2026-12-02): the owner's decision that there is no staging, so the trial runs in production
on named test accounts with the switch off (OM10 as built: `auth.offline.pilotAccounts`), recorded
in the header, OM9, OM10, §3.2, §3.3, §3.8's answer table, §3.12, §3.13, §3.14, §3.15, §6, §7
(S3a, rollback) and §8. S0's probe page still names staging's origin; where it runs is not settled
here.

v1.6 (2026-12-06): slice S3b, the PIN, and the owner's decisions that came with it, each recorded
in §8: the PIN's PBKDF2 cost is calibrated on each phone when the PIN is set, about 1 s there and
never below 600,000 iterations, in place of S0's measured constant («الموبايل يقيس نفسه»);
turning offline use off on a phone warns first when its copy still holds unsent forms, as the
sign-out does («أيوه، نفس التحذير»); and a PIN's Arabic-Indic digits are folded to ASCII before
anything is done with them. Recorded in the header, §3.3 (the PIN path, the
offer, the turn-off), §3.4 (the PIN's tries), §3.5 (the header's key fields, and the PIN's KEK and
its calibration), §3.7, §3.8 (the turn-off's warning, and who wipes says so first), §3.11 (the
step-up as built), §3.12, §3.13 (error tracking), §3.14, §3.15, §4, §6, §7 (Order, strings, S0,
S3b) and §8. Where S3b's build plan and this design differed, the plan's choices were taken and
are written here as built: the step-up's body in `step-up.ts` behind `authService.stepUp`, with a
receipt `issue` requires; the step-up before the grant's own checks; a passkey grant refusing a
password or a code; the header's key fields decided by the method, `rpId` optional; a run that
wraps around and the employee code's last six digits zero-padded; a wait set more than 30 s ahead
read as over; the cap of 6,000,000; Sentry scrubbing passwords and TOTP codes by name, which also
keeps a password sent to the sign-in or the password change out of error tracking. ADR-043
(decisions 5 and 6, the alternatives and the consequences) was revised with it, still Proposed.

Its code review (2026-12-06) changed, as built: every PIN try is counted in one write before its
PIN is derived, and a count of 5 or more already stored wipes on the next try without deriving it
(§3.4; until then tries made at once from tabs, or from both screens, each passed the gate before
any was counted, and a right PIN among them reset the count); Sentry's scrub runs on sampled
transactions too (`beforeSendTransaction`), which until then left a captured body unscrubbed in
about one request in ten (§3.13); a hidden `autocomplete="username"` field names the
account before the PIN form's password, so a password manager never takes the PIN for a username
(§3.3); the calibration counts only time in view, so a phone put aside while it ran is not given
the floor (§3.5); and the screens show the tries reset after a right PIN whose open or send failed,
and read the header again after any other failure (§3.4).

Its re-review (2026-12-06) changed, as built: a stored count of 5 or more is its own state
(`pinGate` `spent`), which the screens draw as `unlock.spent` (the next try deletes the copy, even
with the right code) rather than as the last try, whose «a wrong code» did not hold there, and
`pin.wiped` now says the code was entered five times without opening the copy, which holds for
both; a right PIN whose reset cannot be written, at the 5th try, leaves the count spent (§3.4);
a request for the relying party that fails is asked once more and, failing again, offers nothing
on that page, as before S3b, never the PIN in the fingerprint's place (§3.3 step 1); and the PIN
form makes the PIN's key ahead, once its two PINs agree, so the TOTP code typed last reaches the
server within its 30-second step as at the sign-in page (§3.3 step 3). The server's TOTP window
is unchanged.

The two records were drafted as ADR-042 and ADR-043. Main took ADR-042 the same day (weapon
licences), so they were renumbered before merging: the offline copy is ADR-043 and the
mutation rule is ADR-044. Every reference in this design, the records and the code was
updated with them; the review files in this trail keep their original numbers.

### Review of ADR-043 and ADR-044 (2026-11-30, Full preset)

The design-review skill, Full preset, on the two draft ADRs written with this design: ADR-043
(the offline copy and the send queue) and ADR-044 (mutations fail offline; the connectivity state).
Both were fixed directly, as drafts; this design is their companion document. Reviewers run, per
stage:
- A: `egm-zoom-out`;
- B: `egm-comprehension`;
- C: `egm-design`, `egm-structural`, `egm-style`;
- D: `egm-zoom-out`, with Stage A's findings;
- E: `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`.

Not run: none. Stage D–E's fixes changed both records materially (ADR-044's decisions 2 to 5 now
describe the S1 code as built), so step 7 of the skill allows one re-run of Stage E.

**Counts.**

| Stage | ADR | Findings | Duplicates merged | Dropped (a)–(d) | Fixed | Contested | Accepted | Declined | Escalated | Open |
|---|---|---|---|---|---|---|---|---|---|---|
| A–C | 042 | 67 | 17 | 0 | 49 | 0 | 0 | 0 | 1 | 0 |
| A–C | 043 | 22 | 6 | 0 | 16 | 0 | 0 | 0 | 0 | 0 |
| D–E | 042 | 50 | 23 | 0 | 26 | 0 | 0 | 0 | 1 | 0 |
| D–E | 043 | 21 | 13 | 0 | 8 | 0 | 0 | 0 | 0 | 0 |

Dropped: no finding whole. Parts of three D–E findings fell under rule (d), because the working
tree had moved on since they were read: `errors.ts` no longer reads `navigator.onLine` when it
words an error (the api client records `notSent` or `outcomeUnknown` as each request is sent), and
the `networkMode` source guard exists, in `query-client.spec.ts`. The rest of each was fixed
(DE:zoom-out-D:3, DE:impl-readiness:15, DE:impl-readiness:17).

**Fixed, A–C** (ADR-043):
- Revocation was moved off `revokeSession`: only decisions about a phone or an account revoke a
  grant, and `logout { idle: true }` was dropped.
- The platform sign-out was made a step for every account.
- HPKE replaced the hand-built envelope.
- Records carry a shape version, not the build.
- `sw.js` replaces its shell only once the new shell's assets are cached.
- Restored queries are never garbage-collected while unlocked.
- The S0 gate counts staff, not phone models.
- A PIN grant needs the password and TOTP step-up.
- The off switch's cost was stated, and the conditions for acceptance were restated, since an ADR
  is never reopened.
- Arabic was glossed and terms defined.

**Fixed, A–C** (ADR-044):
- The connectivity store and the bootstrap's mode were recorded.
- `OFFLINE` is said only for a request that never left, and a write that lost its answer is never
  worded as not done.
- The status became Proposed.

**Fixed, D–E** (ADR-043):
- The owner's 2026-12-01 answers and OM10 were recorded. The switch now ships off, and its trial
  runs on staging.
- Q3 and Q4 are defaults that stand. The acceptance gate names Q6 and the two readings put back to
  him.
- The record now says it governs where the design differs, and acceptance waits until the design
  is brought in line.
- HPKE is specified: built on WebCrypto, its `info` and associated data, and the RFC 9180 test
  vectors.
- Shape versions are declared per entry, pinned beside contract fixtures, with the unknown-`me`
  case covered.
- How `sw.js` learns the new shell's assets is stated.
- `hydrate` with `gcTime: Infinity`.
- Revocation names each call path (`revokeOwnSession`, `revokeAllSessionsForUser`,
  `changePassword`, the passkey store, issue, `status()`, the wipe report). The grant holds its
  session, and the contradiction in decision 8 is gone.
- The platform sign-out is a prerequisite S1 item, and the wipe clears only the copy.
- The PIN step-up is one function taken out of passkey registration, and it runs with passkeys
  switched off.
- Lost eligibility is answered `closed` and recorded `not-eligible`.
- The cap also applies when an expired grant is renewed.
- The high-water clock reset value is stated.
- The deploy-time role syncs that raise `permissionVersion` are stated.
- ADR-013 compatibility is explained, the vehicle-check precedent is qualified, the eviction edge
  is stated, and the Context no longer describes pre-S1 mutation pausing as today's behaviour.

**Fixed, D–E** (ADR-044):
- The status says what the record decides beyond OM7, and that S1 merges once ADR-044 is
  accepted.
- The Context is pinned to the code before S1 (commit `fb475b7b`).
- `OUTCOME_UNKNOWN` is quoted in both locales, with when it is recorded.
- A query with nothing cached runs `'always'`.
- Decision 4 now describes the store as built: a request with no answer only starts the probe, and
  the probe counts only the API's `{status: 'ok'}`.
- No client timeout, by choice.
- The source guard's file and rule are named.
- A write the page makes on its own declares its own `onError` (the inbox's mark-read in S1).

**Accepted, declined, open:** none.

**Escalated to the owner**, answered on 2026-12-01 (Q6 «موافق»; Q1's reading «اللي ما اتصلش من أطول مدة»; Q2's reading «موافق»; each as recommended):
- §8 Q6: the PIN residual (AC:design:4; recommended accept). It is not yet in §8, so it was not
  before him when he answered on 2026-12-01.
- Q1's reading: «فيحل محل أقدم الهواتف» read as the phone least recently in contact with the
  server, not the first one enrolled (DE:impl-readiness:10; recommended yes).
- Q2's reading: «لمسة بصمة واحدة» read as approving the recommended steps, one fingerprint touch
  for a passkey copy and the password, authenticator code and PIN for a PIN copy
  (DE:zoom-out-D:1; recommended yes).

ADR-043 stays Proposed until these are answered, S0's results are in, and this design matches it
(its acceptance conditions). ADR-044 stays Proposed until this review is complete.

Since that record, v1.3 has added Q6 and the two confirmations to §8, as questions put to the owner
on 2026-12-01 with their answers pending, and has brought this design in line with both ADRs.
v1.4 records his answers, given the same day (above): ADR-043's condition 1 is met, and with
condition 3 met in v1.3 it stays Proposed only until S0's results are in. This review is complete
with nothing open for ADR-044 (the counts above), which was accepted on 2026-12-01.
