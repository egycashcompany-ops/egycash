## What & why

Every go-live fuel card's 160 px thumbnail is still read at request time from the go-live thumbnails
folder committed with the build (`fuel-card-photo-thumbs/` + `manifest.json`), and no go-live card
has `image.thumb`. That folder is going to leave the repository. If it went first, every viewer
without `fleetFuelCard.reveal` would lose the thumbnail of every go-live card (404), and the number
repair review would lose its thumbnails too.

This PR adds a one-off boot step, `go-live:fuel-card-thumbs-files:v1`
(`apps/api/src/modules/fleet/go-live/fuel-card-thumbs-to-files.ts`). It stores each go-live card's
thumbnail exactly as a thumbnail uploaded today is stored:

- through `fleetFuelCardService.setThumb` → `uploadThumb`;
- checked by `validateThumb`;
- kept as a private `fuelCardThumb` Files entity in the cards' category, behind
  `fuelCardThumbFileAuthorizer`;
- linked from `image.thumb`.

Once the mark is `done` in production, nothing is served from the folder any more, and the next PR
can remove it.

## ما يجب أن يعرفه صاحب الطلب

- الصور الصغيرة بتاعة كروت البنزين اللي اتسجلت وقت التشغيل كانت لسه بتتقري من فولدر جوه الكود نفسه. التعديل ده بيخلي السيستم يحفظ كل صورة منهم كملف محمي جوه الملفات، بالظبط زي أي صورة صغيرة بتترفع النهارده، ويربطها بالكارت بتاعها.
- ده بيحصل مرة واحدة بس، لوحده، أول ما السيستم يشتغل بعد النشر. مش هيلمس أي كارت عنده صورة صغيرة خلاص، ومش هيغير أي حاجة تانية في أي كارت، ومش هيمسح أي حاجة.
- مفيش أي تغيير في الشاشات. اللي بيشوف الكروت من غير صلاحية الصورة الكاملة هيفضل يشوف الصورة الصغيرة زي ما هو متعود.
- بعد النشر هنتأكد إن الخطوة خلصت من غير ولا غلطة، وإن الصور الصغيرة بتفتح فعلاً من السيستم نفسه. بعد كده بس نشيل الفولدر من الكود في التعديل الجاي.
- مش محتاجين منك غير الموافقة على النشر.

## Scope

- Sprint / phase: security remediation, step P0 (the prerequisite deploy before the go-live data
  leaves the repository).
- Type: feat
- Files (7): the new step, its unit spec, its integration spec,
  `fuel-cards/fuel-card.service.ts` (`setThumb` gets an optional `onlyFor` guard), `server.ts` (starts
  the step), `go-live/go-live.spec.ts` (an api-only starter list), `CHANGELOG.md`.
- Not changed: `hasThumb`, `readThumb`, `goLiveThumbs`, `goLiveThumbOf`. The request-time fallback
  stays until the folder is removed. `worker.ts` is not changed either; see the notes.
- No data change other than the new thumbnail files and `image.thumb` on the go-live cards that had
  none.

## Review checklist (Development Workflow §4)

- [x] Layer rules respected: the step stores through the service (`setThumb`); no repository or
      model write of its own except the run row.
- [x] No cross-module imports; platform features through their `index.ts` (`platform/files`,
      `platform/users`).
- [x] Permissions: no new route and no new permission. The step acts with `fleetFuelCard.edit`,
      which is what the thumbnail's Files authorizer asks for, and never holds `fleetFuelCard.reveal`.
- [x] Validation at the boundary: every committed thumbnail goes through `validateThumb`, as an
      upload does; the manifest is parsed defensively and refused when unreadable.
- [x] Mutations audited: per stored card, the card's `imageThumb` audit line and the Files create
      record, exactly as an upload writes them.
- [x] Tests: unit for the match, plan, store loop and wiring; integration against mongo for the
      run, the refusals, the retry, the guard, concurrency and the served bytes.
- [x] ar + en translations: no UI text.
- [x] Docs: CHANGELOG [Unreleased] → Changed.

## Verification

Each command ran alone under the shared lock, one spec file per run, API specs with
`--maxWorkers=1`:

- `npm run build -w packages/contracts`: passed. `npm run typecheck -w apps/api`: passed.
- eslint on every new and touched file: 0 problems. Prettier: clean on the new files, the service
  and `server.ts`. `go-live.spec.ts` and `CHANGELOG.md` already differ from Prettier on main, and
  this PR adds no new difference.
- `node scripts/check-secrets.mjs`: OK. `node scripts/check-formal-arabic.mjs`: OK.
- New `fuel-card-thumbs-to-files.spec.ts`: 24/24. New `fleet-go-live-fuel-card-thumbs-files.spec.ts`:
  23/23.
- `go-live.spec.ts`: 127/127. `fuel-card-thumbs.spec.ts`: 5/5. `fleet-fuel-card-photo-access.spec.ts`:
  7/7. `fleet-go-live-fuel-cards.spec.ts`: 8/8.
- Fleet module unit suite (`npx vitest run src/modules/fleet`): 124 files, 1854/1854.
- Sabotage: dropping the second pass fails 2 integration cases. Dropping `left > 0` from the
  «unfinished» condition fails 1. Both were restored.

## Notes for reviewers

- **The api only, not the worker.** The app serves the thumbnail. With a container-local store
  (`STORAGE_DRIVER=railway` or `local`), the worker's files are not the app's (ADR-020), so a worker
  that won the claim would store every thumbnail where the app cannot read it. Under S3 or MinIO,
  starting from the api alone costs nothing. The lease still elects one api replica.
- **«Done» means nothing is left.** After its pass the step reads the cards again. A card that is
  still a go-live photo with no thumbnail, and did not fail (it changed under its write, or got a
  go-live photo meanwhile), is tried once more with its current values. The run is `done` only when
  `failed = 0` and `left = 0`; otherwise it records the counts and leaves the lease for the next
  boot, as every go-live step does on failure.
- **It never overwrites.** With `onlyFor`, `setThumb` answers 409 before anything is stored unless
  the card still has that photo and no thumbnail. The card's version catches a write that lands in
  between. The route does not pass `onlyFor` and behaves as before.
- **One soft delete can still happen.** If a card's version moves between `setThumb`'s read and its
  write, `setThumb` soft-deletes the thumbnail it just created and nothing points to. That is how
  an upload behaves today. The concurrency spec shows exactly one live thumbnail per card, the one
  the card links.
- **Counts only.** The run's row and the log hold counts (`manifest, photos, matched, stored,
  skipped: { hasThumb, changed }, retried, left, failed, failedBy`), never a number, file name or id.
- **Hermetic specs.** Synthetic card numbers in the reserved shape and header-only JPEGs in a temp
  folder. The integration spec points the real request-time fallback at that temp folder and
  asserts it. It then proves the step writes exactly the cards the fallback served, with the same
  bytes, and that they are still served once the folder's files are gone.
- **After deploy, before the folder is removed:**
  1. The mark is `done` with `failed: 0` and `left: 0`.
  2. No `fuelCardThumb` file is `pending` or `blocked`.
  3. `GET /api/v1/fleet/fuel-cards/:id/image/thumb` with a view-only token answers 200 `image/jpeg`
     for a sample of go-live cards (better: all of them).
  4. One go-live photo opens through the reveal grant.
- **For the next PR:** remove the start call from `server.ts` and from the api-only list in
  `go-live.spec.ts` once the mark is `done`. Keep `FUEL_CARD_PHOTO_THUMBS_DIR`, `validateThumb` and
  `FuelCardThumbManifest`, or move them into the step.

---
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01KFPypEQevKkuq5Lx1xvJ1B
