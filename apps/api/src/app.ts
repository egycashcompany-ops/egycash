// Express app assembly (no listen) — global middleware, platform + module routes,
// central error handling.
import path from 'node:path';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import mongoSanitize from 'express-mongo-sanitize';
import { env } from './infrastructure/config/env';
import { installClientIp } from './infrastructure/http/client-ip';
import { responseCompression } from './infrastructure/http/compression';
import { logger } from './infrastructure/logging/logger';
import { newRequestId, runWithContext } from './infrastructure/http/request-context';
import { errorHandler, notFoundHandler } from './infrastructure/http/error-handler';
import { mongoReady } from './infrastructure/database/mongo';
import { ACTIVE_BRANCH_HEADER, buildAuthRouter } from './platform/auth';
import { buildUsersRouter } from './platform/users';
import {
  buildPermissionsRouter,
  buildRoleAssignmentsRouter,
  buildDelegationsRouter,
  buildRolesRouter,
} from './platform/rbac';
import {
  buildBranchesRouter,
  buildDepartmentCatalogRouter,
  buildDepartmentsRouter,
  buildSectionCatalogRouter,
  buildCostCentersRouter,
  buildJobTitlesRouter,
  buildOrgChartRouter,
  buildOrganizationRouter,
  buildSectionsRouter,
} from './platform/organization';
import { buildApplicationsRouter } from './platform/applications';
import { buildApplicationCategoriesRouter } from './platform/application-categories';
import { buildApplicationSectionsRouter } from './platform/application-sections';
import { buildDepartmentApplicationsRouter } from './platform/department-applications';
import { buildUserApplicationsRouter } from './platform/user-applications';
import { buildMeRouter } from './platform/me';
import { buildPresenceRouter } from './platform/presence';
import { buildFeatureFlagsRouter, buildSettingsRouter } from './platform/settings';
import { buildMessagingRouter } from './platform/messaging';
import { buildSoftwareStackRouter } from './platform/software-stack';
import {
  buildActivityLogsRouter,
  buildAuditLogsRouter,
  buildTimelineRouter,
} from './platform/audit';
import { buildApprovalsRouter } from './platform/approvals';
import { buildDirectoryRouter } from './platform/directory';
import { buildScheduledTasksRouter } from './platform/scheduler';
import { buildFileCategoriesRouter, buildFilesRouter } from './platform/files';
import {
  buildNotificationPreferencesRouter,
  buildNotificationsRouter,
  buildNotificationTemplatesRouter,
  buildPushRouter,
} from './platform/notifications';
import { getRegisteredModules } from './platform/kernel/module-registry';

/**
 * Whether a file in the web bundle is one of Vite's content-hashed build outputs.
 *
 * That is the whole test for "may this be frozen in a cache forever?". A hashed name is a promise
 * the file can keep — change the bytes and you change the name — and everything the bundle ships
 * outside `assets/` keeps its name across deploys instead, so it must be revalidated.
 *
 * Exported so the rule can be asserted directly; `setHeaders` gives a test nothing to hold.
 */
export const isHashedAsset = (filePath: string): boolean =>
  filePath.includes(`${path.sep}assets${path.sep}`);

/**
 * Whether a GET that matched no file is answered with the SPA's HTML shell.
 *
 * Every client route is, so a deep link or a refresh on `/employees/42` renders the app. A missing
 * file under `assets/` is NOT: that is a chunk an older build named and a newer deploy removed,
 * asked for by a tab opened before the deploy. Answering it with the shell — HTML, with a 200 —
 * told the browser "here is your script" and handed it a web page; the import failed with no
 * honest reason, and the service worker, which caches build output first and forever, could
 * file that HTML under the chunk's name. A 404 is the truth, fails the import at once, and is
 * never cached; the page's stale-build recovery takes it from there.
 *
 * Exported so the rule can be asserted directly; the middleware gives a test nothing to hold.
 */
export const answersWithShell = (pathname: string, basePath: string): boolean => {
  const underBase = basePath === '' || pathname === basePath || pathname.startsWith(`${basePath}/`);
  const reserved =
    pathname.startsWith(`${basePath}/api/`) ||
    pathname.startsWith(`${basePath}/health/`) ||
    pathname.startsWith('/health/') ||
    pathname.startsWith(`${basePath}/assets/`);
  return underBase && !reserved;
};

export const buildApp = (): Express => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  // `req.ip` from the edge's own `X-Real-IP`, not the client-writable X-Forwarded-For — see
  // client-ip.ts. Before the request context below, which records it on every audit row.
  installClientIp(app, env.CLIENT_IP_HEADER);

  // Request context: one requestId traces api → queue → worker (ADR-012).
  app.use((req, res, next) => {
    const requestId = newRequestId();
    res.setHeader('X-Request-Id', requestId);
    runWithContext(
      {
        requestId,
        actor: {
          userId: null,
          ip: req.ip ?? null,
          userAgent: req.headers['user-agent'] ?? null,
        },
      },
      () => {
        const startedAt = Date.now();
        res.on('finish', () => {
          logger.info(
            {
              method: req.method,
              path: req.path,
              status: res.statusCode,
              durationMs: Date.now() - startedAt,
            },
            'http request',
          );
        });
        next();
      },
    );
  });

  // gzip/brotli for the api's JSON and the web bundle — before every route and the static files,
  // so it wraps them all. The auth routes are left out on purpose; see compression.ts.
  app.use(responseCompression(env.BASE_PATH));

  // Helmet's defaults, with ONE directive widened.
  //
  // In a single-service deployment this process also serves the SPA, so this Content-Security-
  // Policy governs the app itself — and the default `img-src 'self' data:` has no `blob:`. Every
  // file picker in the console previews the chosen file before uploading it, and an object URL is
  // the only way to show bytes that exist nowhere but in the tab. Without `blob:` that preview is
  // a broken image, which is what the applicant-source icon picker showed.
  //
  // `blob:` widens nothing an attacker can reach: a blob URL is minted by this page's own script,
  // is unguessable, and is readable only from the document that created it — it cannot name a
  // remote host, which is what `img-src` exists to restrict.
  //
  // The OpenStreetMap tile host is the ONE remote host on this list, and it is here so an
  // operations clerk can click a bank branch's location on a map instead of pasting coordinates.
  // A map tile is an `<img>`, so `img-src` is what decides whether the map draws at all.
  //
  // Narrow on purpose. It is a single host pattern, `https:` only, and it appears under `img-src`
  // and nowhere else — that host may put PICTURES on the page and can do nothing else: no script,
  // no styles, no frames, no requests the app makes to it. Leaflet itself is bundled from
  // node_modules and served same-origin, so no external script host is involved.
  //
  // `frame-src` is what lets a PDF the app fetched show inside the page — a vehicle supply
  // contract's pages, IT's receipt preview. The bytes are fetched with the session and handed to an
  // `<iframe>` as a `blob:` URL; without an explicit `frame-src` the browser falls back to
  // `default-src 'self'`, which does not cover `blob:`, and refuses the frame with no visible error.
  // Same-origin and `blob:` only: no remote page can be framed.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          'img-src': ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org'],
          'frame-src': ["'self'", 'blob:'],
          // The HR photo's face finder runs as WebAssembly in the page (MediaPipe, served from this
          // origin): compiling it needs 'wasm-unsafe-eval'. It allows WebAssembly only — JavaScript
          // eval stays refused — and no script host is added.
          'script-src': ["'self'", "'wasm-unsafe-eval'"],
        },
      },
    }),
  );
  app.use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true,
      // Readable by a web client on another origin (local dev): the attendance export answers with
      // it, and the saved file is named from it.
      exposedHeaders: [ACTIVE_BRANCH_HEADER],
    }),
  );
  // A custody memo («مذكرة») is the one write whose contract-valid body can pass 1mb, so the
  // app-wide parser leaves its path alone: the memo router reads that body itself, with room for
  // it, only AFTER `authenticate` and `authorize` — nobody unauthenticated makes the server buffer
  // more than anywhere else (see `custody-memo.routes.ts`). Every other path keeps the 1mb limit.
  const jsonUpTo1mb = express.json({ limit: '1mb' });
  const memoPath = `${env.BASE_PATH}/api/v1/fleet/custody/memos`;
  app.use((req, res, next) => {
    if (req.path === memoPath || req.path.startsWith(`${memoPath}/`)) {
      next();
      return;
    }
    jsonUpTo1mb(req, res, next);
  });
  app.use(cookieParser());
  app.use(mongoSanitize());

  // Health endpoints (Deployment Strategy §1) — always at the root so platform probes
  // (e.g. Railway's healthcheck) work regardless of a BASE_PATH; aliased under the
  // prefix too so a fronting reverse proxy can monitor through its own route.
  const healthLive = (_req: express.Request, res: express.Response): void => {
    res.json({ status: 'ok' });
  };
  const healthReady = (_req: express.Request, res: express.Response): void => {
    const ready = mongoReady();
    res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'not-ready' });
  };
  app.get('/health/live', healthLive);
  app.get('/health/ready', healthReady);
  if (env.BASE_PATH !== '') {
    app.get(`${env.BASE_PATH}/health/live`, healthLive);
    app.get(`${env.BASE_PATH}/health/ready`, healthReady);
  }

  // Routers are built here — after every feature module finished evaluating —
  // so cross-feature middleware references are safe (no import-cycle reads).
  const api = Router();
  api.use('/auth', buildAuthRouter());
  api.use('/platform/users', buildUsersRouter());
  api.use('/platform/users/:userId/applications', buildUserApplicationsRouter());
  api.use('/platform/me', buildMeRouter());
  // Who is on the system now — the heartbeat every staff page sends, and the page that reads it.
  api.use('/platform/presence', buildPresenceRouter());
  api.use('/platform/roles', buildRolesRouter());
  api.use('/platform/role-assignments', buildRoleAssignmentsRouter());
  api.use('/platform/permissions', buildPermissionsRouter());
  api.use('/platform/delegations', buildDelegationsRouter());
  api.use('/platform/approvals', buildApprovalsRouter());
  api.use('/platform/organization', buildOrganizationRouter());
  api.use('/platform/branches', buildBranchesRouter());
  // The company-wide catalogs, mounted BEFORE the per-branch units so the more specific path wins
  // no matter how Express is feeling — `/platform/departments/:id` would otherwise be a candidate
  // for nothing here, but the ordering costs nothing and removes the question.
  api.use('/platform/department-catalog', buildDepartmentCatalogRouter());
  api.use('/platform/section-catalog', buildSectionCatalogRouter());
  api.use('/platform/departments', buildDepartmentsRouter());
  api.use('/platform/departments/:departmentId/applications', buildDepartmentApplicationsRouter());
  api.use('/platform/sections', buildSectionsRouter());
  api.use('/platform/job-titles', buildJobTitlesRouter());
  // P-ORG-3 — the company org chart (ADR-038).
  api.use('/platform/org-chart', buildOrgChartRouter());
  api.use('/platform/cost-centers', buildCostCentersRouter());
  api.use('/platform/application-categories', buildApplicationCategoriesRouter());
  api.use('/platform/application-sections', buildApplicationSectionsRouter());
  api.use('/platform/applications', buildApplicationsRouter());
  api.use('/platform/settings', buildSettingsRouter());
  api.use('/platform/feature-flags', buildFeatureFlagsRouter());
  // «الرسائل التلقائية» — how the automatic text messages travel (SMS / WhatsApp / both).
  api.use('/platform/messaging', buildMessagingRouter());
  api.use('/platform/audit-logs', buildAuditLogsRouter());
  // Display identity for anyone already signed in — not user administration (see the router).
  api.use('/platform/directory', buildDirectoryRouter());
  api.use('/platform/activity-logs', buildActivityLogsRouter());
  api.use('/platform/timeline', buildTimelineRouter());
  api.use('/platform/scheduled-tasks', buildScheduledTasksRouter());
  api.use('/platform/files', buildFilesRouter());
  api.use('/platform/file-categories', buildFileCategoriesRouter());
  api.use('/platform/notification-templates', buildNotificationTemplatesRouter());
  api.use('/platform/notifications', buildNotificationsRouter());
  api.use('/platform/notification-preferences', buildNotificationPreferencesRouter());
  api.use('/platform/push', buildPushRouter());
  // «البرمجيات والإصدارات» — the software the system runs, its versions and known advisories.
  api.use('/platform/software-stack', buildSoftwareStackRouter());

  // Layer 2 modules mount under /api/v1/<module-id> from their manifests.
  for (const manifest of getRegisteredModules()) {
    for (const route of manifest.routes) {
      api.use(route.prefix, route.router);
    }
  }

  app.use(`${env.BASE_PATH}/api/v1`, api);

  // Single-service deployment: serve the built web bundle same-origin so the
  // strict-SameSite refresh cookie needs no cross-site exception. Hashed assets are
  // immutable; the HTML shell must revalidate so deploys take effect immediately.
  // With a BASE_PATH everything lives under the prefix (subpath deployments).
  if (env.WEB_STATIC_DIR !== '') {
    const webRoot = path.resolve(env.WEB_STATIC_DIR);
    app.use(
      env.BASE_PATH === '' ? '/' : env.BASE_PATH,
      express.static(webRoot, {
        index: false,
        maxAge: '1y',
        immutable: true,
        setHeaders: (res, filePath) => {
          // Only the build's own output is safe to freeze for a year: Vite content-hashes those
          // filenames, so the bytes behind a name never change and a new build asks for new names.
          //
          // Everything else the bundle ships keeps a STABLE name across deploys — the HTML shell,
          // `sw.js`, `manifest.webmanifest`, the app icons — and `immutable` on a stable name is a
          // promise the file cannot keep. The service worker is the sharp edge: a year-long
          // immutable copy of it would keep serving the install and caching rules of whatever
          // deploy a browser happened to meet first, with no way to correct it from the server.
          if (!isHashedAsset(filePath)) res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
    if (env.BASE_PATH !== '') {
      app.get('/', (_req, res) => res.redirect(`${env.BASE_PATH}/`));
    }
    app.use((req, res, next) => {
      if (req.method !== 'GET' || !answersWithShell(req.path, env.BASE_PATH)) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(webRoot, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};
