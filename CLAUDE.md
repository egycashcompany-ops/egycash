# ECMS — working notes for Claude

EGYCASH's Enterprise Cash Management System: an npm-workspaces monorepo. The rules that get a
change rejected are in [CONTRIBUTING.md](CONTRIBUTING.md) §5 and [docs/04-standards](docs/04-standards);
follow them, do not restate them here.

## Layout

| Path                 | What                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| `packages/contracts` | Shared types and Zod schemas. **Build it first** — the apps import its `dist/`.                   |
| `apps/api`           | Express + Mongoose + BullMQ. Two entrypoints: `src/server.ts` (app) and `src/worker.ts` (queues). |
| `apps/web`           | React + Vite. Every UI string goes in `src/platform/localization/i18n.ts`, Arabic and English.    |
| `docs/`              | Design, ADRs, guides. A change in behaviour updates its doc and `CHANGELOG.md` in the same PR.    |

Useful entry points: environment `apps/api/src/infrastructure/config/env.ts` · every outbound HTTP
call `apps/api/src/infrastructure/http/outbound.ts` · automatic SMS/WhatsApp messages
`apps/api/src/platform/messaging/text-message.ts`.

## Fast loop — check only what you changed

Dependencies are installed by the cloud environment's setup script. If `node_modules` is missing:
`npm ci && npm run build -w packages/contracts`.
The repository is on Node 24 (`.nvmrc`). When `node -v` says 22, start every command with
`export PATH=/opt/node24/bin:$PATH &&`: an export does not last to the next command.

```bash
cd apps/api && npx vitest run src/path/to/file.spec.ts        # one API spec, ~2 s
cd apps/web && npx vitest run src/path/to/file.spec.ts        # one web spec, ~4 s
node --max-old-space-size=6144 ./node_modules/eslint/bin/eslint.js <changed files>   # ~10 s
npx prettier --write <changed files>                          # never reformat untouched files
npm run typecheck -w apps/api                                 # or -w apps/web
```

Run the full gates in CONTRIBUTING.md §3 (`lint`, `typecheck`, `test:unit`, `build`,
`check:permission-matrix`, …) once, before pushing — not after every edit. They take minutes.

## Working style

- Keep reviews proportionate: a multi-agent workflow only when the task is a review, an audit, or
  explicitly asks for one.
- Production runs on Railway, project «EgyCash ECMS»: service «Egycash ECMS» (app) and «Worker»,
  both deployed from `main`.
