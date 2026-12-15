# ADR-045: The software check reaches three public registries, from the worker, on its own policy

**Status:** Accepted (2026-12-14), with the pull request that builds «البرمجيات والإصدارات»
(`/system/stack`). Engineering-only: the owner asked for the page and for it to update when
something changes (his words are in the [design](../12-planning/system-stack-page.md)'s Status);
how the page learns what changed is this record. · **Date:** 2026-12-14 · **Relates to:**
[ADR-033](ADR-033-outbound-http-one-door.md) (the one door this goes through),
[ADR-009](ADR-009-bullmq-jobs.md) (the worker that runs it),
[Security Architecture §4](../06-security/security-architecture.md) (the SSRF and dependency-risk
rows), the [design](../12-planning/system-stack-page.md) §3, §4 and §11

## Context

The page lists the 89 pieces of software ECMS is made of or runs on. What is **installed** is known
from the repository: a manifest the build generates from the lockfile, the `package.json` files, the
OCR sidecar's requirements and the Dockerfiles, plus what the running servers report. What is
**newest**, what is **known against** an installed version, and **how long** a release line is
supported are not in the repository, and change every day. Three public sources answer them:

- the **npm registry** (`registry.npmjs.org`): each package's latest release, whether a release was
  deprecated by its authors, and the bulk advisory endpoint `npm audit` itself uses;
- **PyPI** (`pypi.org`): the latest release of the OCR sidecar's five Python packages, and the
  vulnerability records of each pinned release;
- **endoflife.date**: the release lines of Node.js, Python, MongoDB, Redis, React and NumPy, and
  when each one's support ends.

Until now the api reached only the base URLs an operator configured (n8n, the OCR sidecar), the SaaS
hosts the code names next to their callers, `OUTBOUND_HTTP_ALLOWLIST`, and Google Maps short links
under a policy of their own (`GOOGLE_MAPS_LINK_POLICY`). The registries were reached only in CI, by
`scripts/dependency-audit.mjs`. `outboundFetch` decides where a request may go; it has no timeout
and no size cap, by design (ADR-033), and PyPI's project documents for NumPy or Pillow are several
megabytes.

Asking a registry about a name and a version tells its operator that someone runs that version.
The list as a whole is the system's attack surface.

## Decision

1. **Only the worker asks, in one scheduled task.** `platform.softwareStack.check` runs nightly at
   01:20 UTC, two minutes after a deploy whose manifest the newest check did not see, and when a
   holder of `softwareStack.check` presses «فحص الآن» (six an hour per person, one run at a time,
   kept by Redis leases). The api server never calls these hosts, and a page read never waits for
   them: the read computes its statuses from the raw facts the last check stored.
2. **Exactly three hosts, under a per-call policy.** Every call goes through `outboundFetch` with
   `SOFTWARE_STACK_POLICY`: `allowHosts` `registry.npmjs.org`, `pypi.org` and `endoflife.date`; no
   pinned host; private addresses refused. The hosts are **not** added to the platform's named SaaS
   hosts, so no other caller can reach them, and `OUTBOUND_HTTP_ALLOWLIST` neither widens nor
   narrows this policy. Every redirect hop is judged again, two at most.
3. **Names and versions only.** What leaves the system is package names, versions and endoflife.date
   product ids: `GET`s, and one `POST` whose body is `{ "<name>": ["<version>", …] }`. The user
   agent is the generic `ecms-software-stack-check`; there is no cookie and no authorization, no
   hostname of ours, no personal data. The feature's own logs carry the host, the status and the
   kind of failure, never a body or a URL; a destination the door refuses — a host that does not
   resolve included — is logged by the door with its origin and path, as for every caller, which
   here names a package and often its version.
4. **Each call brings its own limits.** A deadline (8 to 20 s) that also bounds the DNS lookup, a
   body cap (1 to 8 MiB) enforced while the body streams, at most one retry (after a network error
   — a host that does not resolve included —, a timeout, a 5xx or a 429 whose `Retry-After` is 10 s
   or less), four calls at a time per host with the three hosts asked side by side, and a
   five-minute budget for the run. Only a refusal by the policy is recorded as `blocked`. The shared
   pieces are `infrastructure/http/outbound-limits.ts`.
5. **An answer is data.** Every answer is parsed by a schema that keeps only the fields used and
   caps every string and every list (aliases, fixed versions, records, release lines, advisories per
   package and per run), so no answer can push the stored run past MongoDB's 16 MB. A value that is
   matched is matched whole and cut only when stored: an advisory's range is read in full, since a
   range cut short matches nothing. An advisory's link is kept only when it is https on
   `github.com`, `osv.dev`, `nvd.nist.gov`, `www.npmjs.com` or `pypi.org`; otherwise the advisory
   is shown as text.
6. **A failure is «لم يُفحص», never an error.** A source that does not answer makes its items read
   «لم يُفحص», and the page names the source. When every source fails, the run is stored, then the
   scheduled task's last result is `failed`; it is not retried (`retry: false`): tomorrow's run and
   «فحص الآن» are the retry.
7. **No setting; the scheduled-task pause is the off switch.** Pausing
   `platform.softwareStack.check` (`scheduledTask.manage`) stops the nightly run, the run after a deploy (not queued, or skipped
   when its job runs) and «فحص الآن» (refused with `SOFTWARE_STACK_CHECK_PAUSED`, or skipped when it
   was queued before the pause). Each job says in its payload what queued it, so only an operator's
   explicit run-now on the paused task still reaches the registries. Resuming restores all three.

## Alternatives considered

- **Ask at build time** (in CI or in the Railway build). A registry outage would fail or slow the
  build, and the answer would be frozen until the next deploy: an advisory published on Tuesday
  would not show until someone deployed. CI already runs the blocking audit; this page is the daily
  view, so it belongs at run time. Rejected.
- **Ask from the browser.** Every administrator's browser would tell the registries what we run,
  under their own address, and the registries' CORS rules and the size of PyPI's documents would
  decide what works. Rejected.
- **Add the three hosts to the named SaaS hosts or to `OUTBOUND_HTTP_ALLOWLIST`.** Any caller
  could then reach them, and an operator's allowlist could be mistaken for this feature's. A
  per-call policy keeps the reach to the one caller that needs it, as the short-link resolver does.
  Rejected.
- **One advisory database for both ecosystems** (osv.dev, or GitHub's advisory API). It would give
  PyPI records a severity, but GitHub's needs a token and osv.dev is a fourth host. Left as a
  follow-up; it would amend this record.
- **A commercial dependency-scanning service.** A vendor and a credential for 89 rows. Not
  proposed.

## Consequences

- The page is as fresh as the newest check: a day old at most, minutes after a deploy or a press of
  «فحص الآن». What is installed is always current, since it comes with the build.
- The operators of the three sources see, from our egress address, the names and versions of what
  we run, about two hundred requests a day. These are public packages, and no data of ours is sent.
  Accepted.
- A deployment with closed egress reads «لم يُفحص» on every row's latest, security and support, and
  still shows what is installed. A paused task leaves the page on the last check's facts and date;
  whatever a deploy changes while it is paused reads «لم يُفحص».
- The scheduler now hands each task its job's payload (`ScheduledTaskDeclaration.handler(payload?)`)
  so the pause can tell the feature's own triggers from a run-now; the other tasks ignore it.
- endoflife.date's answer shape could not be verified when this was built (the build sandbox could
  not reach it); the parser is lenient and a mismatch reads «لم يُفحص».
- A new source is a new host and a new record; it does not widen this one silently.
