# Account Lifecycle (Authentication & Employee Accounts)

Companion to `docs/02-architecture/platform-identity.md`, governed by the frozen design
`docs/12-planning/auth-account-lifecycle-design.md` (Revisions 1–6). This document carries
the complete lifecycle **state diagram** and the **sequence diagrams** required by §16.7.

Vocabulary: the stored **user status** is `invited → active → suspended → archived`
("disable, never delete"). The **derived** admin-facing `accountStatus`
(Not Invited / Invitation Sent / Activated / Expired / Locked — §15.4) is computed from the
stored status, the pending-link state, and the lockout window; it is never persisted.

## 1. Account state diagram

```mermaid
stateDiagram-v2
    direction LR
    [*] --> invited : employee created /\nlegacy invite\n(setup link delivered)
    invited --> active : POST /auth/activate\n(one-time token + own password)
    invited --> suspended : employee exits /\nadmin disable\n(pending link revoked)
    invited --> archived : soft delete\n(pending link revoked)
    active --> suspended : employee exits /\nadmin disable\n(sessions revoked)
    suspended --> active : rehire / re-enable
    active --> archived : soft delete
    suspended --> archived : soft delete
    archived --> [*]

    note right of invited
        accountStatus: Invitation Sent
        (or Expired once the link's
        TTL passes / the sweep runs)
    end note
    note right of active
        accountStatus: Activated —
        or Invitation Sent/Expired while
        an admin reset's fresh link is
        pending, Locked during lockout
    end note
    note right of suspended
        accountStatus: Locked
    end note
```

Derivation rules (§15.4, first match wins): `suspended`/`archived` → **Locked**;
`lockedUntil` in the future → **Locked**; awaiting a link (invited, or active with the
credential cleared by a reset) → **Invitation Sent** while a valid link is pending, else
**Expired**; otherwise **Activated**. An employee with no linked login renders as
**Not Invited** on the employee page.

## 2. Employee creation → provisioning

Provisioning never blocks employee creation (§13 R13); failures are audited and the manual
create-login override (D7) remains.

```mermaid
sequenceDiagram
    participant HR as HR user
    participant E as Employee service
    participant U as User service
    participant D as Credentials delivery
    HR->>E: create employee (hire / direct registration)
    E->>U: createProvisioned(username = Employee Code,\nhashed one-time token, TTL window)
    U-->>E: user (status: invited)
    Note over U: audits accountAutoCreated + invitationCreated
    E->>D: deliver setup link (transient, in memory)
    D->>D: render admin-editable template\n(platform.credentialsDelivery)
    par channels are independent (R16)
        D-->>D: WhatsApp (provider-agnostic)
    and
        D-->>D: Email (SMTP)
    end
    D-->>E: per-channel outcomes (never the link)
    E->>U: persist outcomes (Account panel §16.5)
    Note over D: audits credentialsDelivered (mode: initial)
    E-->>HR: employee + {username, delivery[]}
```

## 3. Invitation (resend / expiry)

```mermaid
sequenceDiagram
    participant A as Admin
    participant API as Users API
    participant U as User service
    participant S as Hourly sweep
    A->>API: POST /platform/users/:id/credentials/resend
    alt a link is pending
        API->>U: resendSetupLink
        U->>U: new token replaces (and invalidates) the old
        Note over U: audits invitationResent — the supersession record (§16.1)
        U-->>A: fresh delivery outcomes
    else nothing pending (already activated / swept)
        API-->>A: 422 — use reset instead
    end
    S->>U: sweepExpiredInvitations (hourly)
    U->>U: clear expired pending tokens\n(stale secrets never linger)
    Note over U: audits invitationExpired once per invitation;\nsentAt + delivery outcomes SURVIVE (§16.1)
```

## 4. Activation

One-time (§15.1), device-independent (§16.3), MFA-independent (§15.8), and **never** a
session mint (§16.2). The URL carries only the token (§15.6).

```mermaid
sequenceDiagram
    participant Emp as Employee (any device)
    participant W as /activate page
    participant API as POST /auth/activate (rate-limited)
    participant U as User service
    Emp->>W: opens link {WEB_PUBLIC_URL}/activate?token=…
    W->>API: {token, chosen password}
    API->>U: activateWithToken
    alt token matches, account eligible, not expired
        U->>U: policy-check password (422 keeps the token alive)
        U->>U: store argon2id hash, status → active,\nclear tokenHash (single-use, atomic)
        Note over U: audits invitationUsed + firstLogin + statusChange
        API-->>W: 204 — NO session tokens
        W-->>Emp: "activated — sign in"
    else invalid / expired / ineligible
        Note over U: audits invitationAttemptInvalid when attributable
        API-->>W: 422 AUTH_ACTIVATION_TOKEN_INVALID
    end
```

## 5. Login

```mermaid
sequenceDiagram
    participant Emp as Employee
    participant API as POST /auth/login (rate-limited)
    participant AU as Auth service
    Emp->>API: {identifier (username / email / Employee Code), password}
    API->>AU: login
    alt unknown identifier OR wrong password
        AU-->>Emp: 401 AUTH_INVALID_CREDENTIALS (identical — no enumeration, §16.6)
    else lockout window active
        AU-->>Emp: 401 AUTH_ACCOUNT_LOCKED
    else invited (never activated)
        AU-->>Emp: 401 AUTH_ACCOUNT_NOT_ACTIVATED — "use your setup link" (§15.3)
    else suspended / archived
        AU-->>Emp: 401 AUTH_ACCOUNT_NOT_ACTIVE
    else credentials OK
        AU->>AU: TOTP challenge / forced enrollment when required
        AU->>AU: create session, stamp lastLoginAt (§16.5)
        Note over AU: audits login (failures: loginFailed / lockout)
        AU-->>Emp: access + refresh tokens
    end
```

## 6. Password reset (admin)

```mermaid
sequenceDiagram
    participant A as Admin (user.resetPassword)
    participant API as Users API
    participant U as User service
    participant AU as Auth service
    A->>API: POST /platform/users/:id/reset-password (no body)
    API->>U: resetViaSetupLink
    U->>U: clear password hash (lock out),\nissue fresh one-time token
    Note over U: audits passwordReset + invitationCreated (mode: reset)
    API->>AU: revoke ALL sessions (§16.2)
    U-->>A: delivery outcomes only — admin never sees a credential
    Note over U: employee re-establishes their own password at /activate
```

## 7. Account disable & employee exit

```mermaid
sequenceDiagram
    participant Src as Admin action / Exit engine
    participant U as User service
    participant AU as Auth service (event handler)
    Src->>U: changeStatus → suspended (or archived)
    Note over U: works from active AND invited (§15.5)
    U->>U: revoke any pending setup link\nin the same operation
    Note over U: audits statusChange (+ invitationRevoked when a link died)
    U-->>AU: UserStatusChanged event
    AU->>AU: revoke ALL sessions immediately (§16.2)
    Note over Src: exits keep history — accounts are\nsuspended, never deleted; rehire re-enables
```

## 8. Offline grants: which decisions revoke them (ADR-043)

A phone set up for offline use holds an **offline grant** on the server (`offline_grants`,
[offline-mode design](../12-planning/offline-mode-design.md) §3.8, §3.11). The grant is a record,
never a session: closing a session does not by itself revoke one. Only a decision about a phone or
an account does, each where that decision is made, with the reason its caller already passes. A
revoked grant is never revived, so the first revocation's reason stays; each revocation is audited
as `offlineGrantRevoked`. The phone learns of it at its next contact (the anonymous check, or the
renew after a sign-in) and is told only `closed` or `accountStopped`.

| Decision | Where | Recorded reason |
|---|---|---|
| Sign-out on the phone (the Topbar, or «Sign out now»), an account switch, the PIN limit, an open more than 7 days after expiry | the phone wipes its copy and reports it (`POST /auth/offline/check { wiped: true }`); on a grant already revoked it changes nothing | `wiped-on-device` |
| The person removes another phone's copy | `DELETE /auth/offline/grants/:id`, which also closes that phone's session while it is live | `user-revoked` |
| The person closes another phone's session on the Security page | `revokeOwnSession` (`DELETE /auth/sessions/:id`): the grant that session last issued or renewed | `user-revoked` |
| The person turns offline use off on this phone | `DELETE /auth/offline/grants/:id` of this phone's own grant: the grant only, the session in use stays | `user-revoked` |
| The person changes their password | `changePassword`: every grant but the one linked to the session that changed it | `password-changed` |
| Suspend, archive (§7); an administrator's password reset, TOTP reset, TOTP made required, force sign-out | `revokeAllSessionsForUser`: every grant of the account, also those whose session already closed | the reason passed: `user-suspended`, `user-archived`, `admin-password-reset`, `admin-totp-reset`, `admin-totp-required`, `admin-force-logout` |
| Delete | the passkey removal and the session hook both reach it: a delete announces `archived` before the delete itself | `user-deleted` or `user-archived`, whichever hook arrives first; `user-not-active` if a contact finds the account gone first |
| The bound passkey removed (by the person, or by ADR-035 §8's bulk removals) | the passkey store's removal | `passkey-removed`, or the bulk removal's reason |
| A fourth active grant | the issue, or the renew of an expired grant while three others are active: the one least recently in contact, a session's grants counted once | `replaced` |
| A new grant from the same session (a retried enrolment: one session is one phone's storage) | the issue: that session's other grants, all but the one whose request began last | `replaced` |
| A contact finds the account not active, no longer eligible (no employee, or an external identity), or `auth.offline.enabled` off for it (off, and its username not in `auth.offline.pilotAccounts`) | the grant's own answer, at its next contact; no person is the actor | `user-not-active`, `not-eligible`, `offline-disabled` |
| HR's permanent delete of the employee («مسح نهائي»), or the workforce reset | `offline_grants` is classified `purge` (`workforce-reset/targets.ts`): the rows are deleted, not revoked, and the phone hears `closed` | — |

A revocation that races an issue or a renew still reaches the grant: the issue (or renew) reads
the bound passkey and its session again after its write, and revokes the grant with the reason
of a passkey removal or of the session's close (unless that close keeps grants, below).

**What keeps the grant** (owner's answer to the design's §8 Q1): the inactivity rule (`idle-timeout`
on the server, or the browser's countdown, which is a plain `POST /auth/logout`), and the
stolen-cookie check (`refresh-reuse`). The session closes, the person signs in again, and the copy
and its unsent forms stay. A plain `POST /auth/logout` carries no grant logic. Changed permissions
revoke nothing either: the grant answers `permissionsChanged`, and the phone deletes its saved reads
and keeps the unsent forms for the server to re-check.

## 9. Audit map (quick reference)

| Lifecycle moment | Audit actions |
|---|---|
| Provisioning / legacy invite | `accountAutoCreated`, `invitationCreated`, `credentialsDelivered` |
| Resend | `invitationResent`, `credentialsDelivered` |
| Expiry (hourly sweep) | `invitationExpired` |
| Activation | `invitationUsed`, `firstLogin`, `statusChange` (or `passwordChanged` post-reset) |
| Failed activation attempt | `invitationAttemptInvalid` (when attributable) |
| Login | `login` / `loginFailed` / `lockout` |
| Admin reset | `passwordReset`, `invitationCreated`, `sessionRevoked` |
| Disable / exit / delete | `statusChange` / `delete`, `invitationRevoked`, `sessionRevoked` |
| TOTP | `totpEnrolled` / `totpDisabled` / `totpReset` / `totpRequiredChanged` |
| Offline use on a phone (ADR-043) | `offlineGrantIssued`; `offlineGrantRevoked` with the recorded reason (§8). Renewals are not audited |
