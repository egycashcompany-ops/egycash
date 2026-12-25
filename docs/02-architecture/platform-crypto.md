# Platform Crypto — envelope encryption

**Layer 1 (platform) · `apps/api/src/platform/crypto/`** · delivered by **A-1**

For values ECMS must **store and later use**: workflow credentials, integration tokens, anything a
service has to present to a third party. Not for passwords — those are hashed, never encrypted, and
that stays in `user.model.ts`.

A platform service on purpose. Automation needs it first, but Files, Notifications, OCR and every
future integration store secrets too, and two implementations would mean two places a key can leak
from and two places to remember when rotating.

## Using it

```ts
import { cryptoService } from '../../platform/crypto';

const sealed = cryptoService.seal(apiKey, `automation_credentials:${doc.id}:value`);
// …persist `sealed` (a SealedValue document)…
const apiKey = cryptoService.open(sealed, `automation_credentials:${doc.id}:value`);
```

The second argument is the **context**, and it is required. See below.

## Why envelope encryption

Each value gets its own random data key; only the data key is encrypted under the master key. That
buys three things a single-key scheme cannot:

- **Rotation without re-entering secrets.** `rewrap()` unwraps and re-wraps the *data key*, so a
  scheduled job can roll every stored credential without a human and without any plaintext.
- **Blast radius.** A leaked data key exposes one value. The master key never touches ciphertext,
  so it can move into a KMS later without changing a single caller.
- **Key-usage limits.** GCM must never reuse a (key, IV) pair. One key per value makes that
  structurally impossible rather than something a counter has to get right.

## Why the context is mandatory

Every sealed value is bound to `<collection>:<id>:<field>` as AES-GCM additional authenticated
data. Without it, someone with write access to a collection could copy the encrypted blob from
credential **A** into credential **B**'s row, and the system would decrypt it happily and start
authenticating with the wrong secret. With it, the same move fails authentication.

`seal()` has no overload that omits the context, and `open()` compares the expected context against
the stored one before any crypto runs — turning "decryption failed" into a specific, actionable
error instead of an indistinguishable one.

## Key ring and rotation

```bash
PLATFORM_ENCRYPTION_KEYS="a:<base64-32-bytes>,b:<base64-32-bytes>"
PLATFORM_ENCRYPTION_ACTIVE_KEY="b"
```

More than one key so rotation has an **overlap window**: the retired key still decrypts what has
not been re-wrapped, while everything new is sealed under the active one. A single-key scheme forces
a big-bang migration, which is how rotations get postponed indefinitely.

To rotate: add the new key to the ring, point `ACTIVE_KEY` at it, run `rewrap()` over stored values
(`keyId` is in the clear precisely so they can be *found* without decrypting), then drop the old key.

The `rewrap()` step runs unattended, as nightly scheduled tasks in the **worker** that touch the
data key only — no plaintext exists at any point:

| Task | Re-wraps | When |
|---|---|---|
| `automation.rotateCredentialKeys` | automation credentials | 02:30 |
| `fleet.rotateFuelCardPinKeys` | every fuel card's sealed PIN, and the earlier PINs a card keeps, deleted cards included (DB-6) | 02:40 |
| `atm.rotateRegisterCombinationKeys` | the ATM register's safe-door combinations, soft-deleted entries included ([Efficiency register spec](../12-planning/atm-efficiency-register.md) DEC-33), and the maintenance mailbox's client secret ([ATM port §6a](../12-planning/atm-operations-port.md)) | 02:45 |
| `platform.messaging.rotateSmsTokenKey` | the SMS token of «الرسائل التلقائية» (`/system/messaging`) | 02:50 |
| `platform.users.rotateTotpSecretKeys` | every account's sealed TOTP secret, deleted accounts included (DB-4) | 02:55 |

The automation, ATM and SMS sweeps move a bounded batch a night and log
`{ provider, currentKeyId, rotated, failed }` only when they found work; the next night continues
where they stopped. The fuel-card and TOTP sweeps reach every stale value in one run — they page by
`_id`, so a row that keeps failing never holds the rest back — and log that line every night, zeros
included; the fuel-card one counts refs, so a card that keeps earlier PINs counts once for each. A
`rotation pass skipped` warning means the worker's store has no usable key: the api refuses to boot
in that state, the worker does not, and none of the five sweeps runs until its
`PLATFORM_ENCRYPTION_*` variables are corrected.

A person may read two of the sealed values. The register's combination is opened only through an
audited reveal ([ADR-034](../03-decisions/ADR-034-audited-reveal-of-a-sealed-value.md)). A fuel
card's PIN is the exception that ADR records: it is read by `GET /fleet/fuel-cards/:id/password`
under `fleetFuelCard.reveal`, and no audit row says who read it. Either one stranded on a dropped key
surfaces as a failed reveal naming the missing key.

**Drop the old key only when all of these hold:**

1. **Every sweep has stopped finding values on it:** no rotation line from the automation, ATM and
   SMS sweeps, or `rotated: 0, failed: 0`, and a fuel-card and a TOTP line each reading
   `rotated: 0, failed: 0`. A ref a sweep cannot re-wrap is counted as `failed` night after night
   and never moves.
2. **The count shows nothing left on it:** `node apps/api/dist/secrets-at-rest.cli.js` on the
   api's shell, where neither the TOTP nor the fuel-card `byKeyId` names a ref on the old key
   (below).
3. **No sealing is running:** neither an api boot (it seals any TOTP secret and any fuel-card PIN
   still held only in the clear; the PINs' part goes on after `api listening`) nor the count's
   `--write`. Both seal under the active key, so starting a rotation — a new active key — is safe at
   any time; only the drop waits. A PIN's boot sealing, or an edit that changes a PIN, can also move
   a ref read a moment before the re-wrap among the kept ones, still on the old key: the count (2),
   run after it, shows one, and the next night's sweep moves it.
4. **The old key is escrowed** (below).
5. **No fingerprint removal backup sealed under it is still wanted.** IT's fingerprint transfers
   (`it_fp_transfers.payload`) and removal backups (`it_fp_removals.backup`) are sealed with
   `cryptoService` directly, and no sweep re-wraps them. A transfer's payload lives 24 hours at most;
   a removal backup is kept, one for each removal of the same person, and dropping the key it was
   sealed under strands it.

### Keep every key that was ever active

A database restored from a backup — an Atlas snapshot, a point-in-time restore, an operator's dump
— holds its refs as they were when it was taken, on the keys that were active then. A key dropped
from the ring since cannot open them. Once the plaintext TOTP copy is gone (DB-4 step 2), every
account whose ref is on that key is refused at its six-digit code (a server error; its backup codes
still sign it in) until the key is back. **A fuel card's PIN has had no other copy since DB-6:** on a
restored backup whose key is gone, revealing it is a server error until the key is back, and without
the key the PIN is lost to ECMS — it is typed again from the card, or from the bank. A backup taken
before DB-6 holds the PINs in the clear; the first boot on it seals and clears them.

So **every key id that has ever been active is kept, with its value, somewhere the owner controls
outside Railway, for at least as long as the oldest backup that could be restored** — Atlas's
snapshot retention and point-in-time window, and any dump an operator keeps. Write its key check
(below) beside it. Restoring such a backup means putting those keys back into
`PLATFORM_ENCRYPTION_KEYS`, not as the active key, on the api **and** the worker; the sweeps then
move the restored refs onto the active key, and the old key is dropped again under the rules above.

### Two services, one ring

The api opens what the worker's sweeps write, so both services carry the same
`PLATFORM_ENCRYPTION_KEYS` and `PLATFORM_ENCRYPTION_ACTIVE_KEY`. Comparing key ids is not enough:
one id with other bytes passes that comparison, and the worker's re-wrap would then seal values the
api cannot open. `cryptoService.keyChecks()` gives each key id a **key check** — the first 16 hex
digits of HMAC-SHA256(key, a fixed label), never the key and nothing it can be worked back from —
and the count prints them:

```bash
node apps/api/dist/secrets-at-rest.cli.js     # on the api's shell, then on the worker's
```

The two `secrets at rest: the secret store on this service` lines must show the same
`currentKeyId` and the same `check` for every `keyId`. The command reads only, does not boot the
platform and needs no other variable; [the deployment guide](../09-guides/railway-deployment.md)
§4d has the rest of what it prints, and its `--write`.

`keyId` is stored per value. Retiring a key too early is recoverable — put it back — and the error
names the missing key rather than saying "failed".

The dev default is a published, worthless key. **`env.ts` refuses to boot production with it**;
reaching production with a key from this repository would mean every stored credential is readable
by anyone who can read the source.

**The api refuses to start in production without a usable key** — when the active key id is not in
the ring, or a key is not 32 bytes (`platform/secrets/boot-check.ts`, owner approval 2026-12-15).
Signing in depends on the store since the TOTP secret is sealed: an account that must enrol cannot
enrol without it, and after DB-4 step 2 no six-digit code can be checked. The process stops before
it listens (`api boot failed`, naming the two variables), `/health/ready` never answers, the deploy
fails its healthcheck, and Railway keeps the deployment before it serving. The worker is not
checked; outside production an unavailable store refuses each write that needs it, as before.

## Reading the errors

| Error | Means |
|---|---|
| `CryptoUnavailableError` | No usable key — misconfiguration, not corruption |
| `…sealed for a different record or field` | Context mismatch: the value was moved, or the caller built the context differently |
| `key 'x' is not in the key ring` | Retired too early. Put it back |
| `authentication failed` | Wrong key or tampered ciphertext — deliberately not distinguished |

## Not covered here

Hardware or cloud KMS (the master key is env-supplied; the seam is ready), searchable encryption,
and field-level encryption at the Mongoose layer. All three are additive later.
