# ADR-043: Every mutation fails at once when there is no network, and one connectivity state decides when queries pause

**Status:** Proposed. It is engineering-only: it implements OM7, which the owner accepted, and needs
no further answer from him. It is accepted once its design review (Full preset, run with
ADR-042's) is complete, and it ships on its own in slice S1 of the
[offline-mode design](../12-planning/offline-mode-design.md) (§7). · **Date:** 2026-11-30 ·
**Relates to:** [ADR-013](ADR-013-frontend-state.md) (TanStack Query for server state),
[ADR-042](ADR-042-offline-copy-on-an-enrolled-phone.md) (the send queue, the one write that
waits), [API Standards](../04-standards/api-standards.md) §6 (an `Idempotency-Key` store, not
built), the [offline-mode design](../12-planning/offline-mode-design.md) §1.2 (OM7), §2, §3.8 and
§3.10

Section numbers (§) are the offline-mode design's unless another document is named.

## Context

No `networkMode` is set anywhere in the web app (`apps/web/src/shared/lib/query-client.ts:15-33`),
so TanStack Query's default applies to all 393 `useMutation` sites: after the browser's `offline`
event a mutation is paused, and it is sent when the `online` event comes. Approvals and money
screens are included. The pause is implicit, held in memory and lost on reload. A person cannot tell
whether what they tapped will still be sent, and when it is, it is sent later than they meant.

TanStack's own `onlineManager` starts as online and changes only on the window's `online` and
`offline` events (`@tanstack/query-core` 5.101.2, `onlineManager.js`). A page opened already
offline receives no `offline` event, so to TanStack it is online: its queries run, fail and are
toasted one by one, and a network the browser reports as up but that does not answer is never
noticed. Today such a page still reaches the sign-in page after the bootstrap's three attempts
(§2).

While the offline mode was being designed, the owner accepted a proposal (OM7, §1.2): never offline
— the attendance check-in from a phone (its time must be the server's, not a phone clock the
employee can change), approvals, anything with money, anything that needs an immediate server
answer. These decisions need nothing else from that design. The risk exists today, for every user.

## Decision

1. **Mutations run with `networkMode: 'always'`.** It is set once, as
   `defaultOptions.mutations.networkMode` in `apps/web/src/shared/lib/query-client.ts`. A mutation
   sent while there is no network fails with the fetch `TypeError`, and is never paused or
   replayed. "No network" means the browser reports none: the fetch then fails at once. On a
   network the browser reports as up but that does not answer, it fails when the connection does.
2. **The failure says why, and never claims more than is known.**
   - `OFFLINE` («هذا الإجراء يحتاج إلى اتصال بالإنترنت.», "This action needs an internet
     connection.") is said only for a request known not to have left: one that was to be sent
     while the browser reported no network. No other error, a programming `TypeError` included,
     is worded `OFFLINE`.
   - A write that was sent and got no answer may have reached the server. Its message never says
     the action was not done: it says the outcome is unknown and asks the person to check before
     repeating it. Other failures keep today's `NETWORK` message («خطأ في الشبكة — تحقق من
     اتصالك.», "Network error — please check your connection.").
3. **The session bootstrap query also runs with `networkMode: 'always'`.** It is the one query that
   does. It handles a missing network itself (`refreshAtBootstrap` ends `unavailable` after its
   retries, and the page goes to the sign-in page). Under decision 4 a page opened offline is not
   online from its first moment, so under the default the bootstrap would pause, and `RequireAuth`
   would wait at `unknown` on a blank screen for as long as the network stayed away.
4. **One connectivity state decides when queries pause.** A connectivity store
   (`apps/web/src/platform/offline/connectivity.ts`) has three states: `offline` (the browser
   reports no network), `unreachable` (it reports one, but requests fail or the API's
   `/health/live` probe gets no answer) and `online`. It drives TanStack's `onlineManager`, so
   while it is not `online`, queries pause on the data they hold instead of failing, a page opened
   already offline included. The query cache's error toast is skipped while not online, and one
   banner says so instead. One failed request leaves `online`; one answer, or a 2xx from the probe,
   returns to it. The probe runs at once on entering `unreachable`, and every 30 s while not online
   and the page is visible (§3.8).
5. **Nothing else defers a write.** The one write that may wait for the network is ADR-042's send
   queue, which is not a mutation retry: it has its own closed list of kinds, each held to that
   ADR's rule for a kind. Until ADR-042 is accepted and its queue is built, nothing waits. No call
   site sets its own `networkMode`: a source-guard spec allows it only in `query-client.ts` and in
   the bootstrap query of `apps/web/src/platform/app/App.tsx`.

## Alternatives considered

- **Keep the default.** The pause and the replay are the risk: an approval or a money action tapped
  after the browser's `offline` event is sent minutes or hours later, from memory, with nothing on
  screen saying it is waiting for the network, and is lost if the page reloads.
- **Opt in screen by screen** (`networkMode: 'always'` on the approval and money mutations only).
  The safe behaviour would then rest on each of 393 call sites, and a screen that forgets keeps
  today's risk. A write that should wait is the exception, and ADR-042 makes it an explicit,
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

## Consequences

- An approval, a money action or any other write tapped without a network fails at once with
  `OFFLINE` and is never sent later. The person repeats it once connected.
- A write that was sent and lost its answer, because the signal dropped mid-request or a network
  the browser reports as up did not answer, may have been done. The person is told to check before
  repeating it; for a create with no replay protection, a repeat makes a second record.
- The banner's "not online" also covers `unreachable`. There a failed write is not worded
  `OFFLINE`, because it may have reached the server: the banner and the message can differ, on
  purpose.
- Every query in the app now pauses while connectivity is not online, not only after the browser's
  `offline` event, and its error toast is skipped. A false `unreachable` (one spurious failed
  request) pauses every query until the probe answers, which it does at once when the server is up.
- Queries other than the bootstrap keep TanStack's default `networkMode`.
- With S1 alone, before ADR-042's copy exists, a page opened offline still reaches the sign-in page
  after the bootstrap's three attempts (§2).
- A mutation fired by an effect rather than a tap (the inbox marks a notification read when it is
  opened from a push, `apps/web/src/platform/notifications/pages/NotificationsInboxPage.tsx`) also
  fails at once offline and is not retried later. Such a call site handles the reconnect itself, or
  raises no toast for a failure nobody caused.
- Specs pin each decision (§6): a new `apps/web/src/shared/lib/query-client.spec.ts` (the mutation
  mode and the toast rule), `apps/web/src/shared/lib/errors.spec.ts` (the wording),
  `apps/web/src/platform/offline/connectivity.spec.ts` (every transition), a new
  `apps/web/src/platform/app/bootstrap.spec.ts` (the bootstrap query's mode), and the source guard
  of decision 5.
- It changes nothing on the server and needs no answer from the owner, so it ships in slice S1
  without ADR-042. It supersedes no ADR. ADR-013 stands: `networkMode` and `onlineManager` are
  TanStack Query's own options.
