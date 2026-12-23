# ADR-009: BullMQ worker process for all long-running work

**Status:** Accepted, amended · **Date:** 2026-07-08 · **Amended:** 2026-12-23 (schedules are job
schedulers)

## Context

OCR, PDF/Excel report generation, email fan-out, imports/exports, thumbnails, SLA timers, and
scheduled reports are all too slow or too bursty for the request path. Blocking Express requests
on them destroys latency; running them in-process risks memory/CPU starvation.

## Decision

- **All work >100ms of CPU or any external I/O chain runs as a BullMQ job** in a dedicated
  worker process (`apps/api/src/worker.ts`), deployed as a separate Railway service from day one.
- **Queue topology**: one queue per domain (`ocr`, `notifications`, `reports`, `files`, `outbox`,
  `scheduled`) — isolation prevents a report storm from delaying notifications.
- **Job contracts**: payloads are Zod-validated; every job carries `requestId` for log correlation.
- **Reliability**: exponential backoff retries, dead-letter queues with alerting, idempotent
  handlers, repeatable jobs for schedules (report schedules, SLA escalation ticks).
- **Job status API**: the platform exposes job progress (e.g., OCR extraction status) so the UI
  can poll or receive socket pushes.

## Alternatives considered

- **`setImmediate`/in-process async** — rejected: no retries, no persistence, dies with the process.
- **Agenda (Mongo-backed jobs)** — rejected: BullMQ (Redis) is faster, better maintained, and
  Redis is already in the stack.
- **Serverless functions for heavy work** — rejected: stack is Railway + Node; adds a second
  operational model for no current benefit.

## Consequences

- ✅ Flat API latency; heavy work retries safely; worker scales independently.
- ✅ The future microservice split inherits per-module/per-domain queues that already exist.
- ⚠️ Two processes to run locally — hidden behind a single `npm run dev` orchestration.
- ⚠️ Results are asynchronous; UI patterns (progress, notify-on-done) are standardized in the
  platform frontend components once.

## Amendment — 2026-12-23: schedules are BullMQ job schedulers

**Status:** Accepted · **Amends:** "repeatable jobs for schedules" in the Decision above, which
stands as written. What runs, when, and in which process does not change.

BullMQ 6 removes the repeat API (`add` with `repeat`, `removeRepeatable`, `getRepeatableJobs`). Its
[migration guide](https://docs.bullmq.io/guide/migrations/migrate-from-v5-to-v6) asks for every
repeat to move to a **job scheduler** (`upsertJobScheduler`) on version 5, live on every producer
and worker, before the package is raised. This is that first step; the package went to 6 in the
release after it. The deploys are in [Railway deployment §4e](../09-guides/railway-deployment.md).

- **A schedule's id is the key the repeat API gave it**, an md5 of the task's name and cron
  (`apps/api/src/infrastructure/queue/jobs.ts`), not a readable name. The two APIs keep their
  entries in the same place in Redis, so under the same id a release from before the change, rolled
  back to or still running during a deploy, arms the same entry and the same next job. Under any
  other id every task would run twice until the return.
- **The worker's boot makes the armed schedules exactly the active tasks** (`syncRepeatables`,
  called by the platform scheduler). Before, it only added, so the old entry of a cron changed in
  code and the entry of a deleted task went on firing. The boot then reads the registry again, and
  goes over the schedules once more if a task was paused or resumed meanwhile.
- **Neither a boot nor a resume drops a run that is due** for a task still on its schedule. Arming a
  schedule again takes its pending job out, even one already waiting to run, so a schedule whose
  next job is pending is left as it is. One the repeat API armed is converted in place, unless its
  run is due; then the next boot converts it.
- **A pause now stops the task.** The old call named the schedule wrongly, so it removed nothing: a
  paused task was marked paused and kept firing. A run already due when the pause comes finishes,
  and queues no other.
- ⚠️ What a queue keeps in Redis is checked in a real one
  (`apps/api/tests/integration/queue-schedules.spec.ts`), the only spec that needs it:
  [CONTRIBUTING §3](../../CONTRIBUTING.md).
