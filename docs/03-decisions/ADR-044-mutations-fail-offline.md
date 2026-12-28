# ADR-044: Every mutation fails at once when there is no network, and one connectivity state decides when queries pause

**Status:** Accepted (accepted 2026-12-01 after its design review). It is engineering-only and
needs no answer from the owner. Decisions 1, 2 and 5 carry out OM7, which he accepted. Decisions 3
and 4 are groundwork for ADR-043's offline pages, and they change what every user sees while not
online (one banner in place of a toast per failed screen). The design review recorded in the
[offline-mode design](../12-planning/offline-mode-design.md)'s Review trail (Full preset, run with
ADR-043's) is complete, with nothing open for this record; its acceptance did not wait for
ADR-043. Slice S1 of that design (§7), which carries it out, may therefore merge. ·
**Date:** 2026-11-30 ·
**Relates to:** [ADR-013](ADR-013-frontend-state.md) (TanStack Query for server state),
[ADR-043](ADR-043-offline-copy-on-an-enrolled-phone.md) (the send queue, the one write that
waits), [API Standards](../04-standards/api-standards.md) §6 (an `Idempotency-Key` store, not
built), the [offline-mode design](../12-planning/offline-mode-design.md) §1.2 (OM7), §2, §3.8 and
§3.10

Section numbers (§) are the offline-mode design's unless another document is named.

## Context

Before slice S1, no `networkMode` was set anywhere in the web app (`apps/web/src/shared/lib/query-client.ts:15-33`
at commit `fb475b7b`), so TanStack Query's default applied to all 393 `useMutation` sites: after
the browser's `offline` event a mutation was paused, and it was sent when the `online` event came.
Approvals and money screens were included. The pause was implicit, held in memory and lost on
reload. A person could not tell whether what they tapped would still be sent, and when it was, it
was sent later than they meant. That risk existed for every user, whatever ADR-043 decides.

TanStack's own `onlineManager` starts as online and changes only on the window's `online` and
`offline` events (`@tanstack/query-core` 5.101.2, `onlineManager.js`). A page opened already
offline receives no `offline` event, so to TanStack it is online: its queries run, fail and are
toasted one by one, and a network the browser reports as up but that does not answer is never
noticed. Such a page reaches the sign-in page after the bootstrap's three attempts (§2).

While the offline mode was being designed, the owner accepted a proposal (OM7, §1.2): never offline
— the attendance check-in from a phone (its time must be the server's, not a phone clock the
employee can change), approvals, anything with money, anything that needs an immediate server
answer. This ADR needs nothing else from that design.

## Decision

1. **Mutations run with `networkMode: 'always'`.** It is set once, as
   `defaultOptions.mutations.networkMode` in `apps/web/src/shared/lib/query-client.ts`. A mutation
   sent while there is no network fails at once, and is never paused or replayed. On a network the
   browser reports as up but that does not answer, it fails when the browser gives the connection
   up. The client sets no timeout of its own, by choice: a timeout would end a request that may
   still reach the server, whose outcome would then be unknown all the same.
2. **The failure says why, and never claims more than is known.** The api client
   (`apps/web/src/shared/lib/api-client.ts`) records, as each request is sent, what a failure with
   no answer will mean; `apps/web/src/shared/lib/errors.ts` words it. It is never read from
   `navigator.onLine` when the error is worded, because by then the browser may report something
   else.
   - `OFFLINE` («هذا الإجراء يحتاج إلى اتصال بالإنترنت.», "This action needs an internet
     connection.") is said only for a request that never left: the browser reported no network as
     it was about to be sent, whatever its method.
   - A write (any method but `GET`, `HEAD` and `OPTIONS`, file uploads included) that was sent and
     met no answer, a connection that dropped or a page that is not the API's, may have reached the
     server. It reads `OUTCOME_UNKNOWN` («انقطع الاتصال قبل وصول رد الخادم، وقد يكون الإجراء قد
     نُفِّذ. يُرجى التحقق قبل إعادة المحاولة.», "The connection was lost before the server answered,
     so this may already have been done. Please check before trying again."). It never says the
     action was not done.
   - Every other failure keeps today's wording: a `TypeError` that is neither, a read with no
     answer or a programming error, reads `NETWORK` («خطأ في الشبكة — تحقق من اتصالك.», "Network
     error — please check your connection.").
3. **The session bootstrap query sets `networkMode: 'always'` itself** (`apps/web/src/platform/app/App.tsx`),
   so it runs whatever its cache holds. It handles a missing network itself (`refreshAtBootstrap`
   ends `unavailable` after its retries, and the page goes to the sign-in page). Paused, it would
   leave `RequireAuth` waiting at `unknown` on a blank screen for as long as the network stayed
   away.
4. **One connectivity state decides when queries pause.** A connectivity store
   (`apps/web/src/platform/offline/connectivity.ts`) has three states: `offline` (the browser
   reports no network), `unreachable` (it reports one, but the API's `/health/live` probe got no
   answer: nothing within 10 s, or nothing that is the API's own `{status: 'ok'}`) and `online`. It
   drives TanStack's `onlineManager`.
   - The browser reporting no network (its `offline` event, or `navigator.onLine` read again when
     the page comes back into view) is believed at once. The browser reporting a network ends
     `offline` only, and never overrides a probe that found the API silent.
   - Any answer from the API, a request's or the probe's, is `online`.
   - A request that meets no answer while `online` (a `TypeError`, or a gateway's HTML page or any
     JSON that is not the API's envelope) only starts the probe, and only the probe's silence
     leaves `online`: one request's failure can be its own, such as a heavy report that outruns the
     proxy's timeout.
   - The probe runs every 30 s while not online and the page is visible, and when the page comes
     back into view. A caller about to act on the network, such as a reload, asks it first.
   - While not online, a query that holds data pauses on it. A query with nothing to show runs with
     `networkMode: 'always'`, set per query in `query-client.ts`: it fails, its screen shows its
     error and its Retry, and it loads itself on reconnect. Paused, a first load would read as
     loaded and empty.
   - A read somebody awaits in a handler (`fetchQuery`, which every caller in the app awaits) also
     runs with `networkMode: 'always'`, set in `query-client.ts`, whatever the cache holds, and a
     fetch of its key already under way (paused, or a refetch in flight on held data, whose retry
     can pause) is cancelled rather than joined. Paused, its promise would neither settle nor fail,
     and the handler would finish by itself once the API answered again.
   - The query cache's error toast is skipped while not online, and one banner says so instead
     (`apps/web/src/platform/offline/OfflineBanner.tsx`, in the app shell and the phone shell).
5. **Nothing else defers a write.** The one write that may wait for the network is ADR-043's send
   queue, which is not a mutation retry: it has its own closed list of kinds, each held to that
   ADR's rule for a kind. Until ADR-043 is accepted and its queue is built, nothing waits.
   - No call site sets its own `networkMode`. A source guard in
     `apps/web/src/shared/lib/query-client.spec.ts` reads every source file under `apps/web/src`
     (specs excluded, comments stripped) and allows the word `networkMode` only in `query-client.ts`
     and once in `App.tsx`, on the bootstrap query.
   - A write the page makes on its own, not on a person's tap, declares its own `onError`, as the
     fleet fuel card's thumbnail backfill already does
     (`apps/web/src/modules/fleet/api/fleet-queries.ts`). The global toast then never reports a
     failure the person did not cause. It is not retried, and it runs again the next time its
     effect does. In S1 that is the inbox's mark-read when a notification is opened from a push
     (`apps/web/src/platform/notifications/pages/NotificationsInboxPage.tsx`): it gets a mutation
     of its own, and the row's mark-read button keeps the toast.
   - A request the page sends by itself as somebody edits or opens a form, whose answer is only
     drawn, declares `onError: toastUnlessUnanswered` (`query-client.ts`): a failure that met no
     answer while not online is not toasted, because the banner says it; one met while online has
     no banner, so it is toasted, worded `NETWORK` because it changed nothing; and the API's own
     refusal still is. In S1 those are the HR contract
     previews (`apps/web/src/modules/hr/contracts/api/contract-queries.ts`; a candidate's print
     keeps the toast) and the notification rule's check
     (`apps/web/src/modules/hr/notification-rules/components/RuleEditor.tsx`).
   - **A sign-in is kept trying for twenty seconds** (amended 2026-12-24, and again 2026-12-26).
     `POST /auth/login`, a passkey's `authentication/verify`, and the `authentication/options` a tap
     on the fingerprint asks for, that met no answer are sent again once the API answers its probe,
     which is asked every two seconds until it does (`resendUnanswered`,
     `apps/web/src/platform/auth/sign-in-resend.ts`).
     - Each is sent three times at most, the first included: a mistyped password whose answer was
       lost counts toward the account lockout each time it arrives. Each send of a sign-in takes its
       own turn with a sign-out left pending (`signInTurn`).
     - Nothing is sent later than the person meant. They are waiting on the button, and after three
       seconds the page says it is still trying. A page that slept in the middle sends nothing when
       it wakes. A tap is an attempt that can be withdrawn (`signInAttempts`): leaving the screen,
       or signing in the other way, cuts its request, and no answer of it signs anybody in. A request
       already out is still waited for as long as the browser holds it (decision 1).
     - The return of the network also renews the old cookie (`reconnect.ts`, a sign-out left
       pending). A refusal of it that comes after the sign-in has set its token is not that
       session's, and signs nobody out (`rotateOnce`, `apps/web/src/shared/lib/api-client.ts`).
     - The challenge the page asks for as it opens, whose answer brings the fingerprint button, is
       kept trying as a tap is. The later ones, renewed while nobody waits, are sent once more at most.
     - Its repeat harms nothing if the first did arrive: a password opens another session, a spent
       challenge is refused as expired, and a challenge asked for twice expires unused. It is not
       extended to the steps that take a code, a backup code being spent by the first, nor to any
       other write.
     - Why: a sign-in page left open while the phone changes network sends its first request on a
       connection that no longer exists. In the morning rush of 2026-12-24 (07:28 to 08:12, Cairo)
       that is what the request log shows for at least 7 of some 120 password sign-ins from phones:
       the probe arrived alone, and the second tap, seconds later, signed in. The repeat was then
       one, at once, and for the two sign-ins only. On 2026-12-26 the log shows the message met
       still: a tap on the fingerprint, on a page open longer than its challenge lasts, asks for a
       new challenge first, which was not sent again.

## Alternatives considered

- **Keep the default.** The pause and the replay are the risk: an approval or a money action tapped
  after the browser's `offline` event is sent minutes or hours later, from memory, with nothing on
  screen saying it is waiting for the network, and is lost if the page reloads.
- **Opt in screen by screen** (`networkMode: 'always'` on the approval and money mutations only).
  The safe behaviour would then rest on each of 393 call sites, and a screen that forgets keeps
  today's risk. A write that should wait is the exception, and ADR-043 makes it an explicit,
  reviewed one.
- **`networkMode: 'offlineFirst'`.** It sends once, but pauses retries while offline and replays
  them on reconnect, so any mutation that sets `retry` would still be sent later. `'always'` never
  pauses.
- **Keep TanStack's own `onlineManager`, fed by the window's events only.** A page opened offline
  would run its queries and toast each failure, and a network that does not answer would pause
  nothing.
- **Word every `TypeError` as `OFFLINE` while the browser reports no network.** A write whose reply
  was lost as the signal dropped would read as not done, and repeating it can create a second
  record, because the `Idempotency-Key` store of API Standards §6 is not built.
- **Leave `online` on one request with no answer.** One route's failure, such as a gateway's 504 on
  a heavy report, would pause every query and show the banner; the reconnect would refetch that
  query, it would fail again, and the page would go round that loop. The probe decides instead.
- **Pause every query alike, a first load included.** A paused first load reads as loaded and
  empty: an ID card with no national ID, a log with no rows.
- **A client timeout on mutations.** It would end a request that may still reach the server, so
  the outcome would be unknown all the same, and a slow but working network would fail writes that
  would have succeeded.

## Consequences

- An approval, a money action or any other write tapped without a network fails at once with
  `OFFLINE` and is never sent later. The person repeats it once connected.
- A write that was sent and lost its answer, because the signal dropped mid-request or a network
  the browser reports as up did not answer, may have been done. `OUTCOME_UNKNOWN` tells the person
  to check before repeating it; for a create with no replay protection, a repeat makes a second
  record.
- Such a write stays pending for as long as the browser holds the connection, because there is no
  client timeout.
- The banner's "not online" also covers `unreachable`. There a failed write is not worded
  `OFFLINE`, because it may have reached the server: the banner and the message can differ, on
  purpose.
- While not online, every query that holds data pauses on it and its error toast is skipped, and a
  screen with nothing cached shows its error and its Retry rather than a page that reads as empty.
  A request that fails on its own costs one probe; only the probe's silence takes the app out of
  `online`.
- With S1 alone, before ADR-043's copy exists, a page opened offline still reaches the sign-in page
  after the bootstrap's three attempts (§2).
- A write the page makes on its own fails offline like any other, without a toast, and is not sent
  later: a notification opened from a push while offline stays unread until it is opened again
  online. A preview or a form's check drawn by the page fails offline without a toast too.
- A read somebody awaits (`fetchQuery`) fails at once while not online rather than pausing, so
  the handler waiting on it ends there, with its error, and never runs later by itself.
- Specs pin each decision (§6):
  - `apps/web/src/shared/lib/query-client.spec.ts`: the mutation mode, the per-query mode, the
    awaited read's mode, the toast rule and the source guard of decision 5;
  - `apps/web/src/platform/notifications/inbox-mark-read.spec.ts` and
    `apps/web/src/modules/hr/contracts/previews-quiet-offline.spec.tsx`: the quiet `onError` of
    decision 5;
  - `apps/web/src/shared/lib/api-client.spec.ts` and `apps/web/src/shared/lib/errors.spec.ts`: what
    is recorded as a request is sent, and its wording;
  - `apps/web/src/platform/offline/connectivity.spec.ts`: every transition;
  - `apps/web/src/platform/offline/OfflineBanner.spec.tsx`: the banner;
  - `apps/web/src/platform/app/bootstrap.spec.ts`: the bootstrap query's mode;
  - `apps/web/src/platform/auth/sign-in-resend.spec.ts`: the sign-in sent once more (decision 5).
- It changes nothing on the server and needs no answer from the owner, so it ships in slice S1
  without ADR-043. It supersedes no ADR. ADR-013 stands: `networkMode` and `onlineManager` are
  TanStack Query's own options.
