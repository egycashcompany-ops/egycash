# ADR-006: JWT access tokens + rotating refresh tokens with reuse detection

**Status:** Accepted, amended · **Date:** 2026-07-08 · **Amended:** 2026-12-23 (the previous token)

## Context

The API must be stateless enough to scale horizontally, sessions must be revocable (employees
leave; devices are lost), and the client is a browser SPA — XSS-safe token storage matters.

## Decision

- **Access token**: JWT, 15-minute TTL, kept in SPA memory only (never localStorage). Carries
  `userId`, `sessionId`, permission-set version — not the permission list itself (kept small;
  permissions resolved server-side from Redis cache).
- **Refresh token**: opaque random value, 7-day sliding TTL, `httpOnly` + `Secure` + `SameSite=Strict`
  cookie scoped to the refresh endpoint. Stored **hashed** in the `sessions` collection per device.
- **Rotation with reuse detection**: every refresh issues a new token and invalidates the old; a
  presented already-used token proves theft → the entire session family is revoked and the event
  is audited + alerted.
- **Revocation**: deleting the session record kills the session at next refresh (≤15 min);
  a Redis denylist of `sessionId`s covers immediate force-logout.

## Alternatives considered

- **Server-side sessions only (cookies + Redis)** — rejected: couples every request to Redis and
  complicates future non-browser clients; JWT keeps request auth local to the process.
- **Long-lived JWTs without refresh** — rejected: unrevocable tokens are unacceptable in this domain.
- **localStorage tokens** — rejected: XSS-exfiltratable; the cookie+memory split is the standard
  hardened SPA pattern.

## Consequences

- ✅ Horizontal scaling with immediate-enough revocation and provable theft detection.
- ⚠️ Slightly more complex client (silent refresh on 401); implemented once in the platform API client.
- ⚠️ Permission changes take effect on next access-token issue (≤15 min) unless force-refreshed —
  acceptable, and the version claim lets us force it.

## Amendment — 2026-12-23: the previous token stays good until the new one is exchanged

**Status:** Accepted once the owner merges it · **Amends:** "every refresh issues a new token and
invalidates the old; a presented already-used token proves theft" in the Decision above.

**Why.** It proves theft only if a browser never loses an answer, and phones lose them all the time.
When the whole staff began signing in from their phones (2026-12-22), a stolen token was reported 32
times that day and 56 the next (until 18:30 UTC), against once or twice a day before. Those traced in
the request log were the staff's own phones, back seconds or minutes after a renewal that had been
answered.

- **Killed too soon.** Chromium writes a new cookie to disk about half a minute after it gets it. An
  app swiped away before that starts again from the old cookie. Reproduced: killed 1, 12 and 25
  seconds after a renewal, a browser came back with the previous token; after 45, with the new one.
- **Closed or reloaded** while the renewal was in flight: the answer had nobody to go to. (Part of
  one case is still open: «Not covered».)
- **A dead cookie sent again.** One browser, whose session was long closed, sent its cookie at every
  page load for two days and raised an alert each time.

**The rule** (`apps/api/src/platform/auth/refresh-rotation.ts`):

- **A token stays good until the one issued in its place has itself been exchanged.** Presented
  again, it is answered with a new token, and the one that was lost is spent. Any older token closes
  the session and is reported, as before.
- **The current token is exchanged at most once a minute**, longer than a browser takes to write a
  cookie down. Until then a renewal gives a new access token and the same refresh token. Otherwise a
  few page loads in a row would leave the disk two tokens behind.
- **The previous token is taken at most ten times in ten minutes.** Once more closes the session and
  is reported, as an older token is. Each time spends a token, and only the last 20 spent ones are
  kept: a copy could otherwise push the owner's token off that list within a second, and an unknown
  token closes nothing. A phone would have to lose eleven answers in ten minutes to meet this. Asking
  it to wait instead would let a copy of the same token use up the turns and keep its owner out.
- **Of renewals that arrive at once with one token, one exchanges it.** The others are answered with
  the token they sent. Whichever answer reaches the browser last, it holds a token that is good.
- **A session is reported for reuse once**, however many replays there are and also when something
  else had closed it: a thief who signs out when done is still reported. The current and the previous
  token of a closed session are only refused, as those are what an honest browser may have left.
- **Each time the previous token is taken, one line is logged** (`refresh: the previous token was
  taken`), with the session and how long after the exchange it came. No alert.

**What it costs.** A copy that sends the token it took looks exactly like a phone that lost the
answer. So a copied cookie is found out later than before, and in some cases not at all: the second
to come with the same token is let in too, and the session closes when the first comes back.

- **A copy of the current token** was always let in when it came before its owner. The owner's next
  renewal then closed the session and raised the alert. Now it takes one more use of the copy after
  that renewal. A copy used only once, or one that keeps sending the token it took while the owner is
  away and stops before they are back, is never found out: the log line above is all it leaves. Each
  use gives an access token, which lives 15 minutes.
- **A copy of the previous token** used to be refused at its first use. It now works until the
  owner's browser renews again, which closes the session and raises the alert.
- **While the owner is away**, a copy has the inactivity window to be used in (ADR-039; 30 minutes,
  10 to 1440), counted from the owner's last renewal, and steady use keeps the session open, as with
  a copy of the current token before. A copy that renews as fast as it is let pushes the owner's
  token off the list of spent ones in about ten minutes. The owner is then asked to sign in, and
  nothing is reported. A copy of the current token could already do that, in seconds.

**Alternatives.** A grace period of a few seconds: the traced phones came back after half a second to
10 minutes. Returning the same new token to every holder of the previous one: a copy could then
follow its owner step by step and never be found out. No rotation: gives up the detection altogether.

**Not covered.** These still sign the person out and raise a false alert:

- **An abandoned renewal that reaches the server late.** A page is reloaded on a slow connection, and
  the renewal of the page that is gone arrives when the new page's has already been answered. It
  spends the token the browser has just been given. To the server this is a copy of the previous
  token. (When both are being answered at the same moment, the rule above covers it.) Answering the
  late one with the token it sent, for as long as the current one is young, would avoid this; but a
  copy that sends its token about once a minute could then stay beside its owner for hours and never
  be found out.
- **Two cookie jars on one session**, which an iPhone may make when the site is added to the home
  screen. The log line of a reuse now says how many tokens behind it was (`tokensBehind`), which
  helps to tell this from a phone that lost cookies.
