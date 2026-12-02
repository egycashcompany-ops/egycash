# P0 hand-off — go-live fuel-card thumbnails into Files (plan §2.1). NO VALUES IN THIS FILE.

Status: built, review findings verified and fixed, full gate green, ONE local signed commit on
`claude/fleet-progress-status-yvgr3f`. Not pushed, no PR.

## Files

New:
- `apps/api/src/modules/fleet/go-live/fuel-card-thumbs-to-files.ts` — the boot step, mark
  `go-live:fuel-card-thumbs-files:v1`, lease 30 min. Exports: `runFuelCardThumbsToFilesGoLive(dataDir?)`,
  `startFuelCardThumbsToFilesGoLive()`, `resolveGoLiveThumbsDir()`, pure `isGoLivePhoto`,
  `planThumbsToFiles`, `applyThumbsToFiles` (takes the store function, so it is unit-testable),
  `fuelCardThumbsFilesContext`, `failedCount`.
- `apps/api/src/modules/fleet/go-live/fuel-card-thumbs-to-files.spec.ts` — unit (24 cases).
- `apps/api/tests/integration/fleet-go-live-fuel-card-thumbs-files.spec.ts` — integration on
  mongodb-memory-server (23 cases).

Changed:
- `apps/api/src/modules/fleet/fuel-cards/fuel-card.service.ts` — `setThumb` takes an optional 4th
  argument `onlyFor: { fileId, fileName, size } | null = null`. With it, 409 `ConflictError` before
  anything is stored unless the card still holds THAT photo and has NO thumbnail. The controller call
  is unchanged (no 4th argument), so the route behaves exactly as before.
- `apps/api/src/server.ts` — import + `startFuelCardThumbsToFilesGoLive();` right after
  `startFuelCardPhotosGoLive();` (not awaited). **The api only** (review F1): `worker.ts` is NOT
  changed and does not start it.
- `apps/api/src/modules/fleet/go-live/go-live.spec.ts` — new `API_ONLY_STARTERS` list: server.ts starts
  it after `bootPlatform(`, not awaited; worker.ts does not start it; no short-lived entrypoint and
  no module seed starts it.
- `CHANGELOG.md` — one entry at the top of [Unreleased] → «### Changed».

Untouched on purpose: `hasThumb`, `readThumb`, `goLiveThumbs`, `goLiveThumbOf` and the rest of
`fuel-card-thumbs.ts` (the request-time fallback stays until PR-1 deletes the folder). `worker.ts`.

## What the step does (order = the house pattern)

1. Mark already `done` → return silently (a boot after the move, folder gone or not, says nothing).
2. Thumbs folder: `join(dataDir, 'fuel-card-photo-thumbs')`, or without `dataDir` the two places
   `goLiveThumbs` looks, found by `manifest.json` (not by `cars.json`). Missing → `logger.error`,
   return, no row (the «folder absent» no-op).
3. Manifest unreadable (bad JSON / no `files` object) → refusal row `{ reason: 'manifest' }`.
4. `waitForGoLiveRuns([FUEL_CARD_PHOTOS_GO_LIVE_MARK])` false → refusal `{ reason: 'photos-not-attached' }`.
5. Seeded admin missing → refusal `{ reason: 'no-admin' }` (no e-mail on the row or in the log).
6. `claimGoLiveRun` (false → return). All refusals are above the claim (asserted by the unit spec).
7. After the claim: live cards with a photo (`{ isDeleted: false, image: { $ne: null } }`, `_id` order).
   Match = goLiveThumbOf's rule: manifest has the photo's file name AND `sourceBytes === image.size`.
   Matched with `image.thumb` present → skipped `hasThumb`; the rest → todo.
8. Per todo card: plain-file-name check, read the committed thumb, `validateThumb`, then
   `fleetFuelCardService.setThumb(ctx, cardId, thumb, onlyFor)` — i.e. exactly `uploadThumb`
   (entityType `fuelCardThumb`, cards' Files category, `visibility: 'private'`, behind
   `fuelCardThumbFileAuthorizer`) + `image.thumb` via `updateById` with the card's version.
   `ConflictError`/`NotFoundError` → `changed`; `StaleDocumentError` → re-run (3 attempts) → then
   failed `store`; other errors → failed `store`. One failure never stops the next card.
9. **Re-read and re-plan (review F2 / safety-F2).** The cards still go-live and without a thumbnail
   that did NOT fail (changed under the write, or given a go-live photo meanwhile) get ONE more pass
   with their current values; then the cards are read again → `left`. Failed cards are held in
   memory only (ids never on the row or in a log) so none is counted twice.
10. Outcome (counts only): `{ manifest, photos, matched, stored, skipped: { hasThumb, changed },
    retried, left, failed, failedBy: { unreadable, invalid, store } }`. `failed > 0 || left > 0` →
    `recordGoLiveFailure` (lease left to lapse, next boot retries only what is left); else
    `finishGoLiveRun`. So **`done` means exactly «no live go-live card lacks a thumbnail»**.
    The `start…` catch logs the error's kind (`error.name`) only.

## Decisions (for review)

- **API only (F1).** The app serves the thumbnail; with `STORAGE_DRIVER=railway|local` the store is
  local to a container and not shared with the worker (ADR-020, deployment guide §2). Starting from
  the api only is correct under every storage driver; the lease still elects one api replica.
- **Race safety / "never touch a card that already has a thumb".** The step's own check plus
  `setThumb`'s `onlyFor` guard (read inside `setThumb`, before the upload) plus the card version on the
  update. A thumbnail an editor sends between the step's read and its write is never replaced and the
  editor's file is never soft-deleted.
- **One residual, pre-existing behaviour:** if the card's version moves between `setThumb`'s read and its
  update (a charge, an edit, a concurrent pass), `setThumb`'s existing catch soft-deletes the thumbnail
  file it just created (an orphan nothing points at), then the step retries. Same path an upload takes
  today; no file a card or a person points at is ever deleted. The concurrent-pass spec shows exactly
  one LIVE thumbnail per card, the one the card links.
- **Side effects are those of an uploaded thumbnail, nothing more:** per stored card `__v + 1`,
  `updatedAt`, `updatedBy` = seeded admin; one card audit line `imageThumb: null → <thumb file id>`
  (actor null — a boot write has no request, same as the photos step); the Files `create` audit row.
- **Matching rule re-implemented as pure `isGoLivePhoto`** (same rule as `goLiveThumbOf`); the
  integration spec now proves the two agree (cards written = cards the real fallback served).
- **Imports from `fuel-cards/fuel-card-thumbs.ts`:** `FUEL_CARD_PHOTO_THUMBS_DIR`, `validateThumb`,
  `FuelCardThumbManifest`. When PR-1 drops the fallback it must keep these (or move them into the
  step), or the typecheck names this file. The step's `THUMBS_DIR_CANDIDATES` is asserted equal to
  `fuel-card-thumbs.ts`'s `DATA_DIR_CANDIDATES` by the unit spec — if PR-1 deletes that constant, drop
  that one unit case with it.
- **No integrity check against the manifest's `thumbBytes` / SHA** — `validateThumb` only, as an upload.
- **Stale comments after P0 (PR-1's files, left alone):** `fuel-card.model.ts` and the header of
  `fuel-card-thumbs.ts`.
- **PR-1:** remove `startFuelCardThumbsToFilesGoLive` from `server.ts` and from `API_ONLY_STARTERS`
  in `go-live.spec.ts` (and the unit spec's two boot-file cases) once the mark is `done` in production.

## Check after deploy (counts only — before PR-1 deletes anything)

1. `GET /api/v1/fleet/go-live`: `go-live:fuel-card-thumbs-files:v1` is `done`, with `failed: 0` and
   `left: 0`. (`stored + skipped.hasThumb = matched` holds when `skipped.changed = 0`.)
2. The rule, as a count: no live card whose photo matches the manifest has `image.thumb` null. Do
   NOT check «photos − matched»: a photo uploaded since 6d with its browser thumbnail breaks it (F5).
3. **Read through the app, not the database (F1):** no `fuelCardThumb` file has `scanStatus`
   `pending` or `blocked`; and `GET /api/v1/fleet/fuel-cards/:id/image/thumb` with a view-only token
   answers 200 `image/jpeg` for a sample (better: all) of the go-live cards.
4. Open one go-live photo through the reveal grant (the photos step had the same exposure).
5. Only then may PR-1 remove the folder.

## Review verdicts (2026-12-02)

| id | verdict | what was done |
|---|---|---|
| correct-F1 (major) | VALID — cannot be confirmed from here, but the documented topology (volume on the app only) makes it real | Step started by `server.ts` only; `worker.ts` untouched; `go-live.spec.ts` `API_ONLY_STARTERS` + unit cases assert the worker does not start it; post-deploy checks 3-4 added. |
| correct-F2 (minor) | VALID | Re-read + re-plan; one more pass for cards still to do that did not fail; `done` only when `failed = 0` and `left = 0`; `retried`/`left` on the row. Integration: a one-off 409 is retried and finishes; a persistent 409 keeps the run unfinished. Sabotage: dropping the second pass fails 2 cases. |
| correct-F3 (minor) | VALID | The suggested `vi.mock` of `goLiveThumbs` would not reach `hasThumb`/`goLiveThumbOf` (they call the module-local binding). Instead the spec redirects `fileURLToPath` for that one module into the temp folder, so the REAL fallback runs over synthetic data. Asserts: the fallback's folder is the temp one; cards written = cards the fallback served (1, 2), plus card 3 with the editor's; same bytes before and after; still served once the folder's files are removed; 4 and 5 false both times. |
| correct-F4 (minor) | VALID (coverage only) | Added: two boots at once (one row, one live thumbnail per card, nothing soft-deleted); two passes at once with the real `setThumb` (stored + changed = 2 × cards, one live thumbnail per card, the one linked); `onlyFor` with another `fileId`, then another `size` → 409, nothing written. |
| correct-F5 (nit) | VALID | Post-deploy check reworded (check 2 above). |
| correct-F6 (nit) | VALID | Folder found by `manifest.json` in `goLiveThumbs`'s two places (no `cars.json` dependency); a `done` mark returns silently before the folder is looked for. Unit cases for both. |
| safety-F1 (minor) | VALID — same root cause as correct-F3 | Fixed by the same change; the spec header now states how the fallback is kept off the real folder, and a case asserts it. |
| safety-F2 (minor) | VALID — same as correct-F2 | Fixed by the same change. Integration: `NotFoundError('File category not found')` on every call keeps the run unfinished (`left: 1`), then a later boot finishes it. Sabotage: dropping `left > 0` from the condition fails that case. |
| safety-F3 (minor) | VALID for the PR, not for this local commit | The workflow asked for one local commit with the work AND `.wip-notes/` on this branch; it is not pushed. **Before any PR:** build the P0 branch from `e88fd738` with only the 7 P0 paths (3 new files, the service, `server.ts`, `go-live.spec.ts`, `CHANGELOG.md`), never `e9b6c0dc` or `.wip-notes/`; check `git diff --name-only e88fd738..HEAD` lists no `.wip-notes` path. Optionally add `.wip-notes/` to `.git/info/exclude` (local only). |

## Spec and tool results (2026-12-02, each run alone under `flock /tmp/ecms-heavy.lock`, `--maxWorkers=1`)

- `npm run build -w packages/contracts`: rc 0. `npm run typecheck -w apps/api`: rc 0.
- eslint on the 3 new files, the service, server.ts, worker.ts, go-live.spec.ts: 0 problems.
- prettier: new files, service, server, worker clean. `go-live.spec.ts` and `CHANGELOG.md` carry
  PRE-EXISTING drift from main; the drift is identical before and after these edits.
- `node scripts/check-secrets.mjs`: OK (tracked files only). New/changed lines checked by hand: no run
  of 11+ digits, no phone shape. `node scripts/check-formal-arabic.mjs`: OK.
- NEW unit `fuel-card-thumbs-to-files.spec.ts`: 24/24. NEW integration
  `fleet-go-live-fuel-card-thumbs-files.spec.ts`: 23/23.
- Existing: `go-live.spec.ts` 127/127 (was 129: the 4 shared-starter cases of this step became 2
  api-only cases); `fuel-card-thumbs.spec.ts` 5/5; integration `fleet-fuel-card-photo-access.spec.ts`
  7/7 (the `setThumb` route); integration `fleet-go-live-fuel-cards.spec.ts` 8/8.
- Fleet module unit suite `npx vitest run src/modules/fleet --maxWorkers=1`: 124 files, 1854/1854.
- Synthetic data only: card numbers built at run time in the reserved shape, PIN '0000' on one card,
  header-only JPEGs in a temp folder. Neither new spec reads the committed folder, the fallback included.
