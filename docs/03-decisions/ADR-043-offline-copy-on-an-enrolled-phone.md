# ADR-043: Offline use on an enrolled phone: a locked, encrypted copy of one's own data for 72 hours from the last authenticated contact, and one closed send queue

**Status:** Proposed; accepted once the three conditions below hold (since 2026-12-01 only
condition 2, the S0 results, is open); revised 2026-12-06: the PIN's PBKDF2 count is calibrated on
each phone, and turning offline use off warns first when unsent forms would go (the owner's
decisions). · **Date:** 2026-11-30 ·
**Supersedes in part, once accepted:** [ADR-006](ADR-006-jwt-refresh-tokens.md)'s bound on
revocation (its "Revocation" bullet and its 15-minute consequence), for data already on an enrolled
phone; [ADR-035](ADR-035-passkey-sign-in.md) §6–§8, as applied to the local unlock only ·
**Relates to:** [ADR-004](ADR-004-permission-based-authorization.md) (`permissionVersion`),
[ADR-008](ADR-008-event-bus.md) (why the queue is not called an outbox),
[ADR-012](ADR-012-logging-audit.md) (two audit actions),
[ADR-013](ADR-013-frontend-state.md) (one `QueryClient`),
[ADR-017](ADR-017-platform-identity-and-access-control.md) and
[ADR-027](ADR-027-external-identities.md) (who is eligible),
[ADR-029](ADR-029-realtime-invalidation-over-the-audit-chokepoint.md) (reconcile on return),
[ADR-034](ADR-034-audited-reveal-of-a-sealed-value.md) (sealed values kept out),
[ADR-036](ADR-036-passkey-switch-keeps-own-list-and-removal.md) (the passkey switch),
[ADR-039](ADR-039-inactivity-window-is-a-setting.md) (kept unchanged),
[ADR-044](ADR-044-mutations-fail-offline.md) (every other write fails offline),
[security architecture](../06-security/security-architecture.md) §1, §3 and §6,
[API Standards](../04-standards/api-standards.md) §6, the
[offline-mode design](../12-planning/offline-mode-design.md)

**Accepted when:**
1. the owner has answered Q6 of the design's §8 (the PIN residual) and confirmed how two of his
   answers are read (Q1 and Q2, under "The owner's answers" below);
2. the "S0 results" table of the design's §7 records, for each phone model, its unlock (`PRF` or
   `PIN`) and the share of staff who carry it, as IT reports it, and the passkey unlock (WebAuthn
   PRF, decision 5) works for at least half of the staff. If it works for fewer, this record and
   the design's §3.3–§3.4 are revised while still Proposed and reviewed again;
3. the design review (Full preset) has run on this record, and the offline-mode design has been
   brought in line with it.

Where they stand on 2026-12-01: condition 1 is met, since the owner answered Q6 and confirmed both
readings that day, each as recommended ("The owner's answers" below). Condition 3 is met: the
review ran (the design's Review trail), and the design was brought in line with it in its v1.3.
Condition 2 is open until S0's results on real phones are in.

Section numbers (§) are the offline-mode design's unless another document is named. This record
keeps the decisions, and the design the mechanisms that carry them out. Where the two differ, this
record governs, and condition 3 holds acceptance until they agree.

## Context

The owner asked: «هل الـ APP بيشتغل Offline ؟ ويقدر الشخص يدخل على بروفايله ويكمل شغله لحد ما يعمل Sync للبيانات !؟
ومثلاً اليوزر يبقى محفوظ أو متكيش (معموله كاش هو والبيانات)», then «يعني مينفعش تسجيل الدخول يبقي
أوفلاين !؟». In English: does the app work offline; can a person open their profile and carry on
working until the data is synced; can the user and their data be kept (cached) on the device; and
can signing in itself not be offline? A proposal (OM1–OM7, §1.2) was put to him and he accepted it.
He then answered the two questions it left: «72 ساعة ولكل الموظفين» — 72 hours, and every employee
(OM8, OM9). On 2026-12-01 he answered the design's §8 and set the rollout (OM10). Decision 2
answers his question about signing in; the read-only copy with one kind of queued form (decisions 3
and 12) is how far "carry on working" goes in v1 (see "Not in v1").

**The owner's decisions** (OM, §1.2), each accepted by him:

| # | What he accepted | Where it is used here |
|---|---|---|
| OM1 | The first sign-in on a phone is online, because the password is checked on the server | decision 2 |
| OM2 | A person who signed in before opens the installed app offline with the phone's fingerprint or screen lock, or a PIN they choose | decision 5 |
| OM3 | They see the last data saved, marked «آخر تحديث الساعة …» ("Last updated at …") | decision 3 |
| OM4 | Personal data only, encrypted on the device, wiped at sign-out | decisions 3, 4, 10 |
| OM5 | When the network returns, the app checks with the server and wipes the copy if the session was closed, the account stopped or permissions changed | decisions 7, 8 |
| OM6 | Forms filled offline are sent automatically when the network returns | decision 12 |
| OM7 | Never offline: the phone check-in, approvals, anything with money, anything that needs an immediate server answer | decision 12, ADR-044 |
| OM8 | «72 ساعة» (72 hours) | decision 9 |
| OM9 | «ولكل الموظفين» (every employee) | decision 1 |
| OM10 | «مقفولة لحد التجربة» (kept closed until the trial): the switch ships off, and is turned on for everyone only once the phone QA has passed on one iPhone and one Android phone; with no staging, that trial runs in production on the pilot accounts (2026-12-02) | decision 11 |

**The owner's answers** (§8, 2026-12-01; the last two rows 2026-12-06):

| Question | His answer | What it settles here |
|---|---|---|
| Q1: which closes keep the unsent forms | «موافق» (approved) | Decision 8's three cases keep the forms. The list he approved says a fourth phone «فيحل محل أقدم الهواتف» (replaces the oldest phone); decision 7 reads "the oldest" as the one least recently contacted. That reading was put back to him (condition 1), and he confirmed it on 2026-12-01: «اللي ما اتصلش من أطول مدة» (the one that has not been in contact for the longest time). |
| Q2: the steps before queued forms are sent after a disconnection | «لمسة بصمة واحدة» ("one fingerprint touch") | Read as approving the recommended steps (decision 12, Consequences): one fingerprint touch for a passkey copy; for a PIN copy, the password, then the authenticator code where the account has one, then the PIN. He named only the fingerprint touch, so this reading was put back to him (condition 1), and he confirmed it on 2026-12-01: «موافق» (approved). |
| Q5: the clock residual of the 72 hours | «مقبول» (accepted) | Decision 9 and its Consequence stand. |
| Q6: the PIN residual, raised by this record's design review after he had answered §8 and put to him on 2026-12-01 | «موافق» (accepted), the same day | The PIN of decision 5 is built (S3b), and its residual in Consequences stands. |
| Q3: may the latest payslip be read offline | Not put to him; the default (no) stands | Not in v1 (decision 3). Adding it later is its own reviewed change, made when he asks for it. |
| Q4: may the IT car list be kept on the phones of those who file the vehicle check | Not put to him; the default (no) stands | Not in v1 (decisions 3 and 12), on the same terms as Q3. |
| The PIN's cost (2026-12-06, with slice S3b): how the PIN's PBKDF2 iteration count is set, the design having had S0 measure one count on the slowest phone | «الموبايل يقيس نفسه» (the phone measures itself) | Decision 5: each phone calibrates its own count when the PIN is set, about 1 s there and never below 600,000 iterations, his floor; S0 measures none. The cap, ten times the floor, is an engineering choice, not his. |
| Turning offline use off while unsent forms wait (2026-12-06, with slice S3b): should it warn first, as the online sign-out has done since that same day | «أيوه، نفس التحذير» (yes, the same warning) | Decision 6: it asks first, with the count of forms that would go, and a cancel changes nothing. |

**Still open:** nothing with the owner. Q6, the PIN residual (Consequences), which this record's
design review raised after he had answered §8, was put to him on 2026-12-01 with the two readings
of condition 1, and he answered all three that day, each as recommended (above), so condition 1
holds. This record stays Proposed only until condition 2, S0's results on real phones.

**Today**, opening or reloading the app without a network shows the sign-in page: the bootstrap
refresh ends `unavailable`, which the app reads as signed out (§2). Until the network returns, the
person can read neither their attendance nor their leave, nor file an attendance correction. A page
that is already open keeps its session when the network drops (an `unavailable` renewal signs no
one out), but it holds only what it fetched before.

What constrains the answer:

- **A password can only be checked where its hash is.** So the first sign-in on a phone is online
  (OM1). The server is the only place that creates sessions; a session created on the phone would
  be a credential the server never issued.
- **A live session is a credential.** Keeping one open for 72 hours would keep a refresh cookie
  valid on the phone and supersede ADR-039, whose window (at most 1440 minutes) is always shorter.
- **A refresh code does not say why a session ended.** A revoked session answers
  `AUTH_SESSION_REVOKED` whatever its reason, and the row is TTL-deleted at `expiresAt` (§2). A
  refresh cannot tell "stepped away" from "phone reported lost".
- **The service worker caches no API response, on purpose**: a cached response is one user's data
  in a shared browser profile (`apps/web/public/sw.js:9-14`).
- **No mechanism held a write for later safely.** Before slice S1 (ADR-044), TanStack Query paused
  every mutation offline and replayed it on reconnect, approvals and money included. ADR-044 makes
  every mutation fail at once offline; the one write this ADR lets wait is the self-service
  attendance regularization.

## Decision

1. **Who, and how it is turned on** (§3.2, §3.3).
   - Eligible: every account with an employee behind it and no external identity (ADR-017; gold
     customers and applicants are ADR-027's external identities), with no role gating. The system
     super-admin, who has no employee, is not eligible.
   - The offer is shown only when three conditions hold:
     1. `me.offlineEnabled` is true, which the server sets when the offline switch (decision 11)
        is on for the account (on, or off with the account among its pilot accounts) and the
        account is eligible;
     2. the app is the installed app, on a phone or tablet;
     3. the browser has Web Locks, IndexedDB and WebCrypto.

     The server enforces condition 1 when it issues a grant and again at every contact
     (decision 7). It cannot see conditions 2 and 3, which only shape the offer.
   - It is opt-in. A card on the welcome page and a section on the Security page offer it; nothing
     is enrolled automatically, and while the switch is off, as it ships (OM10), nothing is offered
     but to the pilot accounts (decision 11).
     The phone decides the method: the passkey unlock (decision 5) where the person's sign-in
     passkey gives a PRF result, and the PIN otherwise, from slice S3b (until S3b such a phone is
     offered nothing). A person with no sign-in passkey is sent to add one on the Security page
     first, under ADR-035 §5's password and TOTP step-up. If S0 finds that a passkey created before
     S2 added `prf` to the registration options gives no PRF result, the person removes it and adds
     it again.
   - Enrolment checks that the person is present. The passkey unlock needs a user-verified answer
     from the account's own passkey on the phone (decision 5). A PIN grant carries the current
     password, and the TOTP code where the account has one, in the issue request itself; otherwise
     anyone holding an unattended phone with a live session could set a PIN of their own on the
     owner's copy. The server checks them with the step-up that adding a passkey uses (ADR-035 §5:
     a locked account is refused, a wrong password counts toward the lockout, and TOTP codes share
     the sign-in's per-account limit). That step-up is taken out of
     `passkeyService.registrationOptions` into one function both call, and it runs whatever the
     passkey switch says, because the PIN path must work with passkeys switched off (ADR-036). No
     challenge is needed: the proof and the grant travel in one request.
2. **Opening the app offline is a local unlock, never a sign-in.** It creates no session and no
   token, and is never sent to the server. The first sign-in on a phone, and every sign-in after the
   copy expired or was wiped, is today's online sign-in (OM1). Nothing the phone stores is ever
   accepted as a sign-in or as a session; the check secret only proves that the caller holds one
   grant (decision 7).
3. **The copy is read-only: the person's own data by construction, plus the leave-type catalog that
   labels it, and allow-listed** (§3.6).
   - Each query entry is an exact query-key predicate, never a prefix. The `me` record and the
     applications the sidebar lists are the platform's own entries. Every other module registers
     its entries into one platform folder, `apps/web/src/platform/offline/`, which imports no
     module code; in v1, HR is the only module that registers. A spec pins the whole registered
     set.
   - v1 holds `me`, the applications the sidebar lists (`GET /platform/me/applications`), the
     person's employee summary, their attendance for the current and previous Cairo month, their
     own attendance regularizations (corrections), and their leave balances with the leave-type
     catalog that labels them.
   - Not in it: a list scoped by permission (a manager's list of leave requests includes other
     employees), the full profile, medical data, sealed values (ADR-034), notifications. Not in
     v1: payslips and other money reads, and the IT car list (§8 Q3 and Q4, whose defaults stand).
   - Each query is its own record, written and restored with TanStack's own `dehydrate`/`hydrate`
     on the one `QueryClient` (ADR-013). Restored queries stay in memory until the copy locks:
     `hydrate` gives them `gcTime: Infinity`, and the lock removes them.
   - Each record carries its entry's shape version, not the build that wrote it. Every registered
     entry declares its own version, and the platform declares `me`'s. The spec that pins the
     registered set also pins each version beside a complete fixture of the entry's contract type,
     so a change to that type without a raised version fails CI. A record whose version the running
     build does not declare is not restored: its page says the data was not saved until an online
     open with a session writes it again. If `me`'s version is not declared, the copy stays locked,
     with the same message, until such an open. A deploy that leaves the shapes alone keeps the
     copy usable.
   - The service worker still caches no API response. It changes in one respect: it replaces its
     cached HTML shell only once the assets the new shell names (its entry script, stylesheets and
     module preloads, read from its HTML) are in its asset cache. If any of them fails, the old
     shell stays, so an offline open never starts a shell whose code is missing.
   - Every page drawn from the copy shows «آخر تحديث الساعة …» ("Last updated at …") from its
     oldest query (OM3).
4. **One IndexedDB database, `ecms-offline`, whose records are encrypted** (§3.5). Nothing of the
   copy goes in Cache Storage, `localStorage` or `ecms-attendance`.
   - **The copy** is that database and nothing else: a plain-text header, the read records (`me`
     and the queries), and the queue's items and drafts. The header holds the account id, the
     grant id and its check secret, key material (the wrapped private key, the public key, salts),
     timing fields and the count of queued forms; no API response and no name.
   - Every record is encrypted to the copy's public key. The copy's key pair is an ECDH P-256 pair;
     its private half, the **copy key**, is wrapped under a key-encryption key (KEK) and held in
     memory, non-extractable, only while the copy is unlocked. A write needs only the public key,
     so an online open keeps the copy fresh without an unlock; a read needs the copy key.
   - The construction is HPKE in base mode, single-shot (RFC 9180; DHKEM(P-256, HKDF-SHA256),
     HKDF-SHA256, AES-256-GCM). Its `info` is the ASCII string `ecms-offline-v1`, and its
     associated data is the UTF-8 string `ecms-offline:v1:<grantId>:<recordKey>`, so a record
     cannot be moved to another key, grant or account. It is built on WebCrypto in the copy's own
     code, with no new dependency, and checked against RFC 9180's published test vectors. The
     envelope's fields are the design's (§3.5).
   - Never stored: a token, the PRF output, the PIN, the KEK, a server challenge, or any API
     response in plain text.
5. **The unlock: the passkey unlock, or a six-digit PIN where that is unavailable** (§3.3, §3.4).
   One method per copy.
   - The passkey unlock asks the person's own ADR-035 sign-in passkey for the WebAuthn PRF
     extension, a secret the authenticator releases only after the phone's own user verification
     (fingerprint, face or screen lock). It uses a challenge made on the phone, the bound
     credential, and required user verification; the KEK is derived from the PRF result by HKDF. At
     enrolment the answer counts only when its user handle is this account's, so a colleague's
     passkey on a shared phone never becomes this account's key. The assertion never leaves the
     phone.
   - The PIN (slice S3b), six digits (Arabic-Indic digits read as their ASCII equals), derives the
     KEK by PBKDF2-SHA256 with an iteration count each phone calibrates for itself when the PIN is
     set (about 1 s on that phone, never below 600,000; the owner's decision of 2026-12-06),
     recorded with the copy so it always opens with the count it was made with. It refuses
     trivial PINs, and wipes the copy, unsent forms included, at the fifth wrong PIN. Each try is
     counted before its PIN is tried, so tries made at once, from tabs or from two screens, never
     get past five, and a count of five already recorded wipes on the next try, untried.
   - **One touch.** Online, with a copy and no session, the app shows the sign-in page. A passkey
     sign-in there with the bound passkey also releases the copy key, so one touch yields a session
     and the copy. The PRF output is removed from the answer before it is sent.
6. **Locking is not wiping, and each event removes a stated part of the copy** (§3.4, §3.8, §3.9).
   - An unlocked copy with no live session locks after the inactivity window that the last refresh
     returned, after 5 minutes hidden, on «قفل الآن» ("Lock now"), at the 72-hour limit, and on a
     suspect clock. Locking drops the copy key and the decrypted data in memory, in every tab;
     everything stored stays. In a live session, the copy key is dropped when the session ends.
   - What each event removes:

     | Event | Reads | Key wraps | Queue and drafts | Grant |
     |---|---|---|---|---|
     | Lock | kept | kept | kept | kept |
     | The session closed only by the inactivity rule (the server's, or the browser's own countdown) or by token-reuse detection (§8 Q1, approved) | kept | kept | kept | kept |
     | Changed permissions, when the phone receives that answer | deleted | kept | kept, re-authorized at send | kept |
     | Expiry (decision 9) | deleted | kept | kept | kept |
     | An open more than 7 days after expiry | deleted | deleted | deleted | revoked by the phone's report |
     | A deliberate sign-out (decision 10) | deleted | deleted | deleted | revoked by the phone's report |
     | Another account signs in on the phone, after a warning that shows the unsent forms | deleted | deleted | deleted | revoked by the phone's report |
     | The fifth wrong PIN | deleted | deleted | deleted | revoked by the phone's report |
     | The person turns offline use off on this phone, after a warning that shows the unsent forms (2026-12-06) | deleted | deleted | sent first, then deleted | revoked |
     | A `wipe` answer (decisions 7 and 8) | deleted | deleted | sent first only on decision 8's condition, then deleted | already revoked |
     | The browser evicts the storage | lost | lost | lost | kept until it expires (Consequences) |
7. **The offline grant is a record on the server, not a session** (§3.8, §3.11).
   - One `offline_grants` row per enrolled phone, issued from a live session. It holds the hash of
     a 32-byte check secret, the bound passkey, the session that issued or last renewed it, and the
     `permissionVersion` (ADR-004's per-account counter, raised on every change to the person's
     roles, a role's permissions or their delegated grants) at the last renew.
   - At most three unrevoked, unexpired grants exist per account. Issuing a fourth, or renewing an
     expired grant while three others are active, replaces the active grant least recently
     contacted (the owner's "oldest phone", as read under "The owner's answers").
   - The check secret is a bearer secret scoped to one grant. With the grant id it reads that
     grant's answer and revokes it (`check` with `wiped: true`), and it is required beside a live
     session to renew; it never yields a session and never reaches the account. The phone keeps it
     in plain text in the header, and in the wipe report after a wipe (decision 10); the server
     keeps only its hash.
   - Five routes under `/api/v1/auth`: issue (`POST /offline/grants`), renew
     (`POST /offline/grants/:id/renew`), the person's own list (`GET /offline/grants`), revoke one
     (`DELETE /offline/grants/:id`), and the anonymous check (`POST /offline/check`).
   - Only a renew moves `lastContactAt` and `expiresAt`. The check runs before any unlock is
     offered online; it moves neither, and an unknown grant or a wrong secret gets the same answer
     as a revoked grant.
   - Check and renew share one answer, computed at each contact: `wipe`, which tells the phone only
     `closed` or `accountStopped` (the reason screen it shows); or `keep`, possibly marked
     `expired` (decision 9) or `permissionsChanged`. Each contact finds a stopped account, answered
     `wipe` with `accountStopped`, and an account no longer eligible (decision 1), answered `wipe`
     with `closed` and recorded as `not-eligible`; either revokes the grant then.
8. **What revokes a grant; no wipe is decided from a refresh code** (the tables in §3.8).
   - Each revocation is audited (`offlineGrantRevoked`) with the reason its caller passes, and a
     revoked grant is never revived.
   - Only decisions about a phone or an account revoke a grant, each where that decision is made:
     - the person removing a phone's copy (`DELETE /auth/offline/grants/:id`, which also closes
       that phone's session when it is not the caller's own), or closing a phone's session on the
       Security page (`revokeOwnSession`, which revokes the grant linked to that session in the same
       call);
     - every path that closes all of an account's sessions (`revokeAllSessionsForUser`): an
       administrator's password reset, TOTP reset or force sign-out, and the suspend, archive and
       exit paths. It revokes every grant of the account, including one whose session had already
       closed;
     - a password change (`changePassword`): every grant but the one linked to the caller's own
       session, so a change made on another device reaches this phone;
     - the bound passkey's removal (the passkey store's removal);
     - a fourth grant (its issue, or the renew of an expired grant, decision 7);
     - at each contact (decision 7): the offline switch off for the account (decision 11), a
       stopped account, lost eligibility;
     - the phone's report of its own wipe (`check { wiped: true }`).
   - No other close of a session revokes a grant: not the inactivity rule (the server's, or the
     browser's countdown, which stays a plain `POST /auth/logout`), not token-reuse detection, and
     not the deliberate sign-out, which wipes the copy on the phone and reports it (decision 10).
     `revokeSession` and `logout` carry no grant logic.
   - Each revocation wipes the copy at the phone's next contact, unsent forms included. The queue is
     sent first only when the page holds both a live session and the copy key.
   - Three cases keep the unsent forms, as the owner approved (§8 Q1). A session closed only by the
     inactivity rule or by token-reuse detection (`refresh-reuse`) leaves its grant alone: the
     check answers `keep`, and the person signs in again. Changed permissions are a `keep` marked
     `permissionsChanged`: the phone deletes the reads when it receives that answer, and keeps the
     queue for the server to re-authorize each item when it is sent.
9. **72 hours from the server's time at the last authenticated contact** (OM8, §3.9).
   - `OFFLINE_MAX_HOURS = 72` is a constant in `packages/contracts`, not a setting. A sign-in, or
     an online open that resumes a live session, renews the grant and so restarts the 72 hours;
     the anonymous check does not.
   - Offline, the phone adds the time its own clock has counted since the last contact to the
     server time it was given then. Each contact, check or renew, re-anchors that count to the
     server's time and resets the highest device time seen to the phone's time at that contact.
     The unlock is refused, and nothing is deleted, when the clock reads more than 5 minutes
     earlier than the highest time it has seen since the last contact, or than the last contact
     itself.
   - At expiry the reads are deleted and the key wraps and the queue are kept, so the same person's
     forms are still sent after their next sign-in. An open more than 7 days after expiry wipes
     everything.
   - The clock residual is stated in Consequences; the owner accepted it (§8 Q5).
10. **One copy per phone, and one wipe** (§3.8).
    - Signing in with another account wipes the previous copy after a warning that shows its unsent
      forms. A different account never inherits the copy, the queue or the grant.
    - One wipe function (`wipeDeviceCopy()` in the design) deletes the whole `ecms-offline`
      database and drops the copy key and the in-memory cache, and nothing else. It never touches
      `ecms-attendance`: the phone's attendance device key, one non-extractable signing key per
      phone (not per person), whose public half the server holds as the phone's check-in
      registration. It holds nothing personal, and deleting it would force HR to register the phone
      again. The wipe also leaves the service-worker caches, the theme, the locale and the account's
      other `localStorage` keys, which are the sign-out's to clear.
    - The deliberate sign-out (the Topbar, or «Sign out now» in the inactivity warning) also wipes
      the copy when the phone holds the signed-in account's. The inactivity countdown's sign-out and
      a lost session never wipe. Sign-out itself is the platform's step for every account, a
      prerequisite built as its own item of slice S1 and not decided here: once it is built, a
      sign-out leaves no live session, even when it is made without the network, and no
      per-account `localStorage` key but two it keeps on purpose, the passkey offer's «not now»
      (ADR-035 decision 5) and an unsaved ATM zone draft for its own author (§2; the design's S1
      item 4). The copy's wipe is called from it.
    - A wipe that the phone decides without the server (a deliberate sign-out, an account switch,
      the fifth wrong PIN, an open more than 7 days after expiry) leaves a report holding the grant
      id and its check secret, and nothing personal. The phone sends it as `check { wiped: true }`,
      at once when online and otherwise at the next contact; that revokes the grant.
11. **One switch, `auth.offline.enabled`** (§3.13): an organization setting under
    «الدخول وكلمات المرور» (the "Sign-in and passwords" settings section), default off.
    - It ships off (OM10). It is turned on for everyone only once the phone QA script (§6) has
      passed on one iPhone and one Android phone. There is no staging (the owner's decision of
      2026-12-02), so that trial runs in production with the switch off, on the test accounts
      named in `auth.offline.pilotAccounts` (up to 20 usernames): while the switch is off, a
      listed account is treated exactly as if it were on. Turned on for a test, the switch would
      offer the mode to every employee, and turning it off again would wipe whoever had enrolled.
    - When it is off, for every account not in that list, the server refuses to issue grants,
      `me.offlineEnabled` is false, and the server answers `wipe` for every grant at its next
      contact (its cost is in Consequences); so taking an account off the list wipes its phones
      too.
    - While the list holds anyone, the emergency off is the switch off **and** the list emptied:
      the switch off alone leaves the listed accounts their offline use. So when the trial passes
      and the switch is turned on for everyone, the list is emptied in the same visit. With the
      switch on the list is not read, so emptying it changes nothing for anyone, and afterwards the
      switch alone is the emergency off again.
    - The list names production accounts, and no screen but the settings page reads it, so
      `GET /settings/me` sends it only to a holder of `setting.view`.
    - The passkey switch (ADR-036) governs sign-in and passkey setup, not the local unlock of a
      phone already set up.
12. **One closed send queue** («بانتظار الإرسال», "Waiting to send", §3.7).
    - A kind may join only when all five hold:
      1. the record's employee is the caller's own employee, and the caller files it;
      2. it involves no money and no approval or decision;
      3. nothing the person must see before filing comes from the server (no preflight, balance or
         availability answer), and waiting cannot change whether it is valid (no notice period or
         date window that a delay could cross);
      4. the server is idempotent on a client-generated id with a unique index, and answers a
         repeat with the existing record before any rule;
      5. the server stamps its own time.
    - v1 has one kind, `attendanceRegularization`, self-service only. Its queued body has no
      `employeeId`, and the contract refuses `clientRequestId` together with `employeeId`, so HR's
      direct edit, which is a decision, is never queued. A spec pins the registered kinds.
    - It is sent only from an open page with a live session for the same account, under a Web Lock,
      one item at a time; after a reload, the person unlocks once to send (§8 Q2, as read under
      "The owner's answers"). The service worker never sends, and there is no Background Sync.
    - A definitive answer from the server (a 4xx other than 401, 408 and 429; the platform's
      existing rule in `apps/web/src/shared/lib/api-client.ts` sets 408 and 429 apart) is shown and
      never retried by itself. A 401 keeps the item until the person signs in. No answer (a network
      failure, a 5xx, a 408 or a 429) keeps the item, which backs off and is sent again with the
      same id.
13. **A per-entity `clientRequestId` is the replay mechanism for queued kinds** (§3.11). The queue
    item's UUID is the id, and the entity's collection carries a partial unique index on it. After
    the route's authentication and validation, the service looks up a create that carries an id
    first, before its permission checks and every business rule. The same filer gets the existing
    record with a 200, whatever was decided since; any other account gets a 409 and never the
    record. API Standards §6 gains a note saying so.

**Not in v1** (each needs its own GO, §7):
- leave requests in the queue: a request held for up to 72 hours can cross the 3-day notice or the
  backdating limit, which only HR may override; its form needs the online eligibility check; and a
  resend after a lost reply would be refused as overlapping the first (rules 3 and 4 of
  decision 12);
- payslips and the IT vehicle check (§8 Q3 and Q4, whose defaults stand);
- the person's photo (initials offline), and notifications, because an approver's notice names
  other employees;
- a `/hr/leave-requests/me` endpoint, an administrator's per-user list of grants, revocation pushed
  to open sockets, a grace for the previous refresh token, and Argon2id for the PIN.

## What this changes in earlier ADRs

- **ADR-006, its bound on revocation only.** Superseded, for data already on an enrolled phone: the
  Decision's "Revocation" bullet, both halves (deleting the session record kills the session at
  the next refresh, ≤15 min; a Redis denylist of session ids covers immediate force-logout), and the
  Consequence that permission changes take effect within 15 minutes
  (`ADR-006-jwt-refresh-tokens.md:20-21,35-36`). Both halves still hold for sessions, and neither
  reaches data already on a phone. There, a revocation, a force-logout included, takes effect at
  the phone's next contact; offline, the copy can be opened for 72 hours from the server's time at
  the last authenticated contact, as the phone's clock counts them, and a clock set back while the
  app is closed extends that until the next contact (decision 9). Its token decisions stand: the
  access token in memory, the httpOnly SameSite=Strict cookie on `/api/v1/auth`, nothing
  token-like in storage (the check secret yields no session, decision 7), rotation with reuse
  detection.
- **ADR-035 §6–§8, as applied to the local unlock only.**
  - §6 ("every challenge is server-held and single-use"): the local unlock uses a challenge made on
    the phone. Its assertion is never sent and never counts as a sign-in.
  - §7 ("sign-in keeps every barrier the password path has"): the local unlock is not a sign-in and
    checks nothing offline. The suspended and archived barriers, and the one for a password an
    administrator cleared, reach the phone at its next contact. A lockout (`lockedUntil`) is a
    sign-in barrier only and, as for standing sessions, does not reach the copy.
  - §8 (passkeys removed on an administrator's reset and on suspension, archiving or deletion): such
    a removal reaches the copy at its next contact, as a revoked grant.
  - Asking for `prf` at registration is additive. §1–§5, §10 and every server ceremony stand. §9 was
    already superseded by ADR-036, which this ADR keeps.
- **ADR-039 is kept unchanged.** No session is kept alive offline. Offline activity never moves
  `lastUsedAt`: the client-reported activity time stays rejected
  (`ADR-039-inactivity-window-is-a-setting.md:87-91`). The offline countdown locks, and returning
  after the window needs a sign-in, which is not a wipe. The browser's own idle sign-out stays a
  plain `POST /auth/logout`: no close of a session but those decision 8 lists revokes a grant, so it
  needs no marker.
- **Compatible, unchanged:**
  - ADR-004 (`permissionVersion`);
  - ADR-008: the queue is not called an outbox, which is ADR-008's server-side event tier;
  - ADR-012: two audit actions join the audit stream; renewals are not audited, as session
    refreshes are not, and the grant row's `lastContactAt` is their record;
  - ADR-013: the copy uses TanStack's own `dehydrate`/`hydrate` on the one `QueryClient`. The grant
    calls and the queue's sends are session and device calls, not server state shown on a screen;
    they go through the api client directly, as the sign-out already does
    (`apps/web/src/platform/layout/Topbar.tsx`), and a sent item invalidates the queries it changes;
  - ADR-017, ADR-027, ADR-029 (realtime keys marked stale on return), ADR-034 and ADR-036;
  - the service worker's "no API response" rule with its specs; `sw.js` changes only in when it
    replaces its cached shell (decision 3).

  No other ADR is superseded.

## Alternatives considered

The design weighs each in §3.15, and the server-held escrow key in its Review trail.

- **A separate, local-only WebAuthn credential for the copy.** It would be a second ECMS passkey in
  the phone's password manager that the server does not know: signing in with it fails, people
  cannot tell the two apart, one touch could not both sign in and unlock, and ADR-035 §8's removals
  would not reach it.
- **PRF only, with no PIN.** Phones without PRF would get no offline mode, against
  «ولكل الموظفين» (every employee) and the PIN accepted in OM2.
- **A longer passcode, or Argon2id now.** A passcode long enough to resist offline guessing would be
  typed at every open. Argon2id needs a WebAssembly build and raises the cost of 10^6 guesses by a
  constant only; it is deferred, and each phone's own calibration sets the PBKDF2 cost meanwhile.
- **One PBKDF2 count for every phone, measured by S0 on the slowest.** It would take far less than
  1 s on a fast phone, so each guess there would cost less, and the PIN would wait for the
  matrix. The owner chose a count each phone sets for itself (2026-12-06).
- **One symmetric data key, wrapped under the KEK.** Simpler than a public-key write, but a record
  could then be written only while the copy is unlocked. Most online opens resume through the
  cookie with no unlock, so the copy would be refreshed only on the opens where the person unlocks
  it (§3.5).
- **Stamp each record with the build that wrote it.** Every deploy would empty every copy until an
  online open with a session wrote it again, although most deploys change no registered shape.
- **Leave `sw.js` alone and warm the new build's code from the page.** The page runs only once its
  entry script has arrived. A drop between the new shell and its entry script would leave a cached
  shell that cannot start offline, and no page would run to repair it.
- **The one touch narrowed to the bound passkey.** A colleague on the phone could no longer sign in
  with their own passkey (ADR-035) and would be sent to the password.
- **Keep sessions alive for 72 hours, or extend the session row.** A session is a credential, and
  this would supersede ADR-039. The session row is TTL-deleted at `expiresAt`, so its reason does
  not outlive it; the grant's does.
- **Let the anonymous check slide the 72 hours.** A thief could keep the copy alive by going online.
- **No cap on active grants.** Each grant is a phone holding personal data; three covers a phone, a
  tablet and a replacement.
- **`OFFLINE_MAX_HOURS` as a setting.** The owner fixed the number (OM8), and the residuals in
  Consequences are sized on it; a setting would let an administrator change the exposure the owner
  accepted.
- **A server-held escrow key per phone.** It would add a decryption secret per phone to the server;
  keeping the key wraps through expiry already lets the queue be sent after the next sign-in.
- **One copy per account on a shared phone.** Colleagues who know the phone's screen lock pass PRF
  user verification for every passkey on it, so each extra copy would be readable by the others.
- **A platform `Idempotency-Key` store (API Standards §6, not built).** It needs a new collection
  holding the response to every create, a server middleware in front of the creates, and a key sent
  by every create call site in the web, all for one queueable kind. A per-entity id answers a repeat
  with the record as it is now, decision included. The IT vehicle check
  (`apps/api/src/modules/it/vehicle-checks/vehicle-check.service.ts`) already answers a repeat this
  way, before any rule about the car; its route, unlike decision 13, checks the filer's permission
  first (`vehicle-check.routes.ts`).
- **A native wrapper with the OS keystore and a monotonic clock.** It would close the clock gap of
  decision 9, but it is a new app per platform, store distribution and a second codebase.
- **Lock and keep the queue on every close.** The closes that wipe are decisions that the phone be
  emptied, which a kept queue would contradict, or a stopped account, which can never sign in again
  to send it.
- **Revoke the grant whenever its session is revoked, with a sign-out marker for the inactivity
  countdown.** It needs a change to the logout contract and a reason the client claims, only to
  spare the grant that the hook would otherwise revoke; the deliberate sign-out already reports its
  own wipe (decision 10).
- **A reversible off switch that only suspends the copies.** The switch, with the pilot list
  emptied (decision 11), is the emergency off, for when the copies must leave the phones; a
  suspended copy would stay on them.

## Consequences

- A person's own data stays on an enrolled phone, encrypted, until a wipe or the app's first run
  after expiry; a phone whose app is never opened again keeps the encrypted records. Through the
  app, the copy can be opened for up to 72 hours from the last authenticated contact by whoever has
  the person's fingerprint, the phone's screen lock (which passes PRF user verification, as ADR-035
  already accepts for passkeys) or their app PIN. A revocation reaches an offline phone only at its
  next contact (§4).
- A clock set back while the app is closed stretches that limit until the next contact; the owner
  accepted this (§8 Q5). No browser offers a clock the person cannot set, which is also why the
  phone check-in stays online.
- The PIN, and its five-try limit, deter casual use only (§8 Q6; the owner accepted this on
  2026-12-01). Anyone who can
  unlock the phone, colleagues on a shared phone included, can attach a computer's debugger to the
  installed app without root (Android's USB debugging, Safari's Web Inspector), reset the attempt
  count in the plain header and copy the wrapped key and its salt. Each guess costs about 1 s of
  the phone's own time (the count it calibrated, never below 600,000 iterations), so the 10^6 PINs
  take about 11 days on that phone and far less on a computer working in parallel: the small
  keyspace, not the cost, is the limit.
- Because a write needs only the public key, script running on the origin can, even on a locked
  page, forge cached records and add queue items; the items are sent under the person's name after
  their next unlock. CSP `script-src 'self'` stays the control.
- Returning after the inactivity window costs a sign-in: one touch with the bound passkey, or the
  password (then the authenticator code where the account has one). Forms waiting after a password
  sign-in then need one unlock to be sent: the passkey unlock for a passkey copy, the PIN for a PIN
  copy, because only the queue needs the copy key, while the reads are refreshed with the public
  key (OM6; §8 Q2, as read under "The owner's answers").
- A reply lost on a weak network still sets off token-reuse detection, which revokes the session
  and raises an alert, as today. It costs a sign-in, and never the copy or the queue (§8 Q1).
- The offline `<Can>` gates (the web's permission-gated controls, UX only, security architecture
  §2) can show a button the server will refuse: a queued item is re-authorized at send and may be
  refused with a 403, which the person sees.
- `permissionVersion` rises on any change to a person's roles, a role's permissions or their
  delegated grants, so one edit to a widely held role empties the reads of every holder's copy at
  their next contact, even when the copy's own data is unchanged; a check with no sign-in after it
  leaves them with no copy until they sign in. A deploy can do the same to every enrolled phone
  with no administrator's edit: the role syncs that run at start-up raise `permissionVersion` for
  every holder of a role whose keys they change
  (`apps/api/src/platform/rbac/rbac.service.ts`: a key added to the employee self-service role,
  which every eligible employee holds; a retired key dropped from the roles that carry it; a
  managed role brought back to its declared keys).
- A deploy that raises a registered read's shape version empties that read from every copy until
  the person next opens the app online with a session. A deploy that raises none leaves the copies
  as they are, unless its role syncs raise `permissionVersion` (above).
- Turning `auth.offline.enabled` off cannot be undone for the phones. Each phone of an account not
  in `auth.offline.pilotAccounts` is answered `wipe` at its next contact (the emergency off empties
  the list too, decision 11), and turning the switch back on restores nothing: every phone enrols
  again. Unsent forms are discarded on every phone that, at that contact, holds no live session or
  has its copy locked, as it is after any reload until the next unlock. Any holder of
  `setting.edit` can turn it off, and empty the list.
- A copy whose storage the browser evicted loses its queued forms, and the phone keeps no trace of
  it. `persist()` is requested at enrolment and at each launch, and the Security section shows
  whether it was granted. The section learns of an eviction from the server's grant list, but only
  while the session that last renewed the grant is still the one in use. After a new sign-in on that
  phone, the evicted grant is listed as another phone's until it expires, and the person can remove
  it.
- Load: an enrolled phone makes at most nine GETs every 15 minutes while the app is visible, one
  renew per online open with a session and one check per reconnect. The check's rate limit, 30
  checks per grant per 5 minutes under the ceiling that renewals use
  (`AUTH_REFRESH_RATE_LIMIT_PER_IP`), lets a whole office reconnect at once. A phone that is not
  enrolled makes no new request.
- During a rolling deploy, or after a rollback, an instance on the older API refuses
  `clientRequestId` with a 400: an online filing shows the error, and a queued item is marked
  refused and can be edited and sent again.
- Rollback takes ten days after the switch is turned off and the pilot list emptied: 72 hours for
  every grant to expire, then 7 days for an offline phone to wipe its expired copy at its first
  open. The send queue cannot be reverted while the switch is on, and a revert of the copy keeps
  one start-up call that deletes any `ecms-offline` database left on a phone.
- The server gains one collection (`offline_grants`), five routes under `/api/v1/auth`, two audit
  actions (`offlineGrantIssued`, `offlineGrantRevoked`), two settings (the switch and its pilot
  accounts), and a `clientRequestId` on regularizations. No permission key, page or nav row is
  added.
