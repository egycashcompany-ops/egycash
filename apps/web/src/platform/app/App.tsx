// App root: session bootstrap (silent refresh + /auth/me), locale/direction sync, and the top
// route split — /login vs the authenticated recruitment module (lazy-loaded for code splitting).
import { lazy, Suspense, useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAppSelector } from '../../store';
import { selectDigits } from '../../store/digitsSlice';
import { bootstrapSession } from '../auth/api';
import { LoginPage } from '../auth/LoginPage';
import { ActivationPage } from '../auth/ActivationPage';
import { SelfActivationPage } from '../auth/SelfActivationPage';
import { LandingPage } from './pages/LandingPage';
import { RequireAuth } from '../router/RequireAuth';
import { RealtimeProvider } from '../realtime/RealtimeProvider';
import { LoadingState } from '../../shared/ui/states/LoadingState';
import { registerRecruitmentNavProviders } from '../../modules/hr/recruitment/counters/register-nav-providers';
import { registerOffline as registerHrOffline } from '../../modules/hr/offline';
import { reconnect, useStepZeroAtOpen } from '../offline/reconnect';
import { SignInAgainSheet } from '../offline/SignInAgainSheet';
import { WipeNotice } from '../offline/WipeNotice';

// The sidebar renders on EVERY authenticated page, so the recruitment stage menus and their live
// counters must be registered eagerly. Registering them from inside the lazy recruitment chunk
// left the badges — and the Employees Ready row — missing until the user happened to open a
// recruitment page. The registry itself is a few lines; the counters query is shared.
registerRecruitmentNavProviders();

// What each module contributes to the offline copy (offline-mode design §3.1): the reads it may
// hold and the routes that open from it. Registration only, the way the nav providers above are:
// nothing is fetched, written or shown until this phone holds a copy, and none can be made yet.
registerHrOffline();

const RecruitmentRoutes = lazy(() => import('../../modules/hr/recruitment/routes'));
const EmployeeManagementRoutes = lazy(() => import('../../modules/hr/employee-management/routes'));
const EmployeeFilesRoutes = lazy(() => import('../../modules/hr/employee-management/files-routes'));
const OrganizationRoutes = lazy(() => import('../../modules/organization/routes'));
const LeaveManagementRoutes = lazy(() => import('../../modules/hr/leave-management/routes'));
const AttendanceRoutes = lazy(() => import('../../modules/hr/attendance/routes'));
const PayrollRoutes = lazy(() => import('../../modules/hr/payroll/routes'));
const TrainingRoutes = lazy(() => import('../../modules/hr/training/routes'));
const PerformanceRoutes = lazy(() => import('../../modules/hr/performance/routes'));
const MedicalRoutes = lazy(() => import('../../modules/hr/medical/routes'));
const ContractsRoutes = lazy(() => import('../../modules/hr/contracts/routes'));
const HrDashboardRoutes = lazy(() => import('../../modules/hr/dashboard/routes'));
const HrSettingsRoutes = lazy(() => import('../../modules/hr/settings/routes'));
const FleetRoutes = lazy(() => import('../../modules/fleet/routes'));
const OperationsRoutes = lazy(() => import('../../modules/operations/routes'));
const AtmRoutes = lazy(() => import('../../modules/atm/routes'));
const ItRoutes = lazy(() => import('../../modules/it/routes'));
// A download of its own: these pages open without the rest of IT, and show their own skeleton.
const FingerprintRoutes = lazy(() => import('../../modules/it/fingerprint-routes'));
const AdministrationRoutes = lazy(() => import('../../modules/administration/routes'));
const MarketingRoutes = lazy(() => import('../../modules/marketing/routes'));
const ComplianceRoutes = lazy(() => import('../../modules/compliance/routes'));
const ExecutiveRoutes = lazy(() => import('../../modules/executive/routes'));
const SecurityRoutes = lazy(() => import('../../modules/security/routes'));
const GoldRoutes = lazy(() => import('../../modules/gold/routes'));
// The customer portal is a SEPARATE surface, not a page of the app: its own login, its own
// chrome, no sidebar. Neither route is wrapped in RequireAuth — that guard redirects to the
// STAFF login, which is not where a customer belongs.
const PortalLoginPage = lazy(async () => ({
  default: (await import('../../modules/gold/portal/PortalLoginPage')).PortalLoginPage,
}));
const GoldPortalRoutes = lazy(() => import('../../modules/gold/portal/routes'));
const SystemAdminRoutes = lazy(() => import('../../modules/system-admin/routes'));
const VerifyContractPage = lazy(
  () => import('../../modules/hr/contracts/pages/VerifyContractPage'),
);
const ApplicantPortalLoginPage = lazy(() =>
  import('../../modules/hr/recruitment/applicant-portal/ApplicantPortalLoginPage').then((m) => ({
    default: m.ApplicantPortalLoginPage,
  })),
);
const ApplicantPortalRoutes = lazy(
  () => import('../../modules/hr/recruitment/applicant-portal/routes'),
);
const PublicApplyPage = lazy(() =>
  import('../../modules/hr/recruitment/recruitment-form/pages/PublicApplyPage').then((m) => ({
    default: m.PublicApplyPage,
  })),
);
const AccountRoutes = lazy(() => import('../account/routes'));
// The shell around `/`, lazy like every other signed-in area. The landing page itself is eager:
// it is a few lines, and it is the first thing every sign-in renders.
const AppShell = lazy(() => import('../layout/AppShell').then((m) => ({ default: m.AppShell })));
const NotificationRoutes = lazy(() => import('../notifications/routes'));

/**
 * The page's language, direction and digits.
 *
 * «الأرقام» is selected HERE, at the root, on purpose: the shared formatters read the reader's
 * digits at call time (`shared/lib/format`), so a change needs nothing but a re-render — and
 * selecting it in `App` re-renders the whole tree below it, the shell and the open screen
 * included, without remounting anything (no form loses what was typed). The `data-digits` stamp
 * is for the record and for styling; nothing reads it back.
 */
const useDirection = (): void => {
  const { locale, dir } = useAppSelector((state) => state.locale);
  const digits = useAppSelector(selectDigits);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
    document.documentElement.dataset.digits = digits;
  }, [locale, dir, digits]);
};

// Subpath deployments: the router mirrors Vite's base (BASE_URL is '/' at the root).
const BASENAME = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';

export const App = (): JSX.Element => {
  useDirection();
  const status = useAppSelector((state) => state.auth.status);
  // Step 0 of an open (offline-mode design §3.8): a wipe this phone made itself is reported before
  // the bootstrap, when one is waiting and the page is online. Otherwise there is nothing to wait
  // for, and the bootstrap runs at once, as it always did.
  const stepZeroSettled = useStepZeroAtOpen();

  // Session bootstrap: silent refresh + /auth/me (permissions + flags).
  //
  // `networkMode: 'always'`: it runs whatever the connection, and handles a missing one itself
  // (`refreshAtBootstrap` ends `unavailable` after its retries, and the page goes to sign-in).
  // Under the default it would pause while `onlineManager` is offline, which a page opened with no
  // network is from its first moment (`platform/offline/connectivity.ts`), and `RequireAuth`
  // would wait at `unknown` on a blank screen for as long as the network stayed away.
  const { data, isFetched } = useQuery({
    queryKey: ['platform', 'auth', 'bootstrap'],
    queryFn: bootstrapSession,
    enabled: status === 'unknown' && stepZeroSettled,
    staleTime: Infinity,
    retry: false,
    networkMode: 'always',
  });

  // The bootstrap is step 1 of the open (`platform/offline/reconnect.ts` `afterBootstrap`). A
  // session resumes as `signedIn`; none is `signedOut`, as always, on a phone holding no copy. With
  // a copy, the page is `locked` while not online, or the grant is checked first otherwise (a
  // revoked one is wiped before any unlock is offered). A session of another account than the
  // copy's is not resumed: the sign-in page puts the switch. A half-done renewal's token is dropped
  // by the bootstrap itself (`bootstrapSession`), never here: `/login` is open while the bootstrap
  // is out, and a token held now may be a sign-in's made there, still finishing.
  const settling = useRef(false);
  useEffect(() => {
    if (status !== 'unknown' || !isFetched || settling.current) return;
    settling.current = true;
    void reconnect.afterBootstrap(data ?? null);
  }, [status, isFetched, data]);

  // React Router 7 wraps every location update in React.startTransition unless told otherwise.
  // Kept synchronous, as on version 6: IdleSessionGuard's flushSync (sign-out and navigation in
  // one render) and the filter boxes bound to the address depend on it.
  return (
    <BrowserRouter basename={BASENAME} useTransitions={false}>
      {/* Renders nothing — holds the realtime socket while a session is signed in (ADR-029). */}
      <RealtimeProvider />
      {/* The offline copy's reconnect (§3.8): the reason screen of a wipe, and the sheet over an
          open copy whose session is gone. Both draw nothing on a phone holding no copy. */}
      <WipeNotice />
      <SignInAgainSheet />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/activate" element={<ActivationPage />} />
        <Route path="/activate/self" element={<SelfActivationPage />} />
        {/* The per-source application link's target. No session: the token is the credential. */}
        <Route
          path="/apply/:token"
          element={
            <Suspense
              fallback={
                <div className="grid min-h-screen place-items-center">
                  <LoadingState />
                </div>
              }
            >
              <PublicApplyPage />
            </Suspense>
          }
        />
        {/* A23 — public document verification (the PDF QR's target). */}
        <Route
          path="/verify/contract"
          element={
            <Suspense
              fallback={
                <div className="grid min-h-screen place-items-center">
                  <LoadingState />
                </div>
              }
            >
              <VerifyContractPage />
            </Suspense>
          }
        />
        {/* بوابة العملاء — the vault's customers. Public in the same sense /login is: the guard is
            inside, and it sends an unauthenticated visitor to the PORTAL's login rather than the
            staff one. Declared here, above the catch-all, so `/portal/*` is never swallowed by it. */}
        <Route
          path="/portal/login"
          element={
            <Suspense
              fallback={
                <div className="grid min-h-screen place-items-center">
                  <LoadingState />
                </div>
              }
            >
              <PortalLoginPage />
            </Suspense>
          }
        />
        {/* بوابة المتقدمين — the candidates'. Public in the same sense /login is: the guard is
            inside, and it sends an unauthenticated visitor to the CANDIDATE's login rather than
            the staff one. Declared here, above the catch-all, for the same reason /portal is. */}
        <Route
          path="/applicant-portal/login"
          element={
            <Suspense
              fallback={
                <div className="grid min-h-screen place-items-center">
                  <LoadingState />
                </div>
              }
            >
              <ApplicantPortalLoginPage />
            </Suspense>
          }
        />
        <Route
          path="/applicant-portal/*"
          element={
            <Suspense
              fallback={
                <div className="grid min-h-screen place-items-center">
                  <LoadingState />
                </div>
              }
            >
              <ApplicantPortalRoutes />
            </Suspense>
          }
        />
        <Route
          path="/portal/*"
          element={
            <Suspense
              fallback={
                <div className="grid min-h-screen place-items-center">
                  <LoadingState />
                </div>
              }
            >
              <GoldPortalRoutes />
            </Suspense>
          }
        />
        <Route
          path="/organization/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <OrganizationRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/employees/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <EmployeeManagementRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/leave/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <LeaveManagementRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        {/* «الرئيسية» — HR's own home page. */}
        <Route
          path="/hr-dashboard/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <HrDashboardRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        {/* «الإعدادات» — HR's configuration screens, one page of tabs. */}
        <Route
          path="/hr-settings/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <HrSettingsRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        {/* Their old addresses: a bookmark lands on the same screen, now a tab of «الإعدادات». */}
        <Route
          path="/announcements/*"
          element={<Navigate to="/hr-settings/announcements" replace />}
        />
        <Route
          path="/notification-rules/*"
          element={<Navigate to="/hr-settings/notification-rules" replace />}
        />
        {/* The inbox a push lands on. Every account has one; the server scopes it to the caller. */}
        <Route
          path="/notifications/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <NotificationRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/attendance/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <AttendanceRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/payroll/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <PayrollRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/training/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <TrainingRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/performance/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <PerformanceRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/medical/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <MedicalRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/contracts/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <ContractsRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/fleet/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <FleetRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/operations/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <OperationsRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/atm/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <AtmRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/it/fingerprint-machines/*"
          element={
            <RequireAuth>
              {/* A moment at most (the frame and a skeleton), so the empty canvas and no spinner. */}
              <Suspense fallback={<div className="min-h-screen bg-slate-50 dark:bg-slate-950" />}>
                <FingerprintRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/it/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <ItRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/administration/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <AdministrationRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/marketing/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <MarketingRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/compliance/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <ComplianceRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/executive/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <ExecutiveRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/security/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <SecurityRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/gold/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <GoldRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/system/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <SystemAdminRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        {/* The account area gained a second page in P9-B, so this became a wildcard: the exact
            `/account/security` it used to declare could never have matched a sibling. */}
        <Route
          path="/account/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <AccountRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/employee-files/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <EmployeeFilesRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
        {/* `/` belongs to the platform, not to a module. It used to fall through to the catch-all
            below, which made HR's recruitment overview everybody's front door — an empty HR page
            for somebody granted only the fleet. It now lands each person on the first page of
            their own menu. Inside the shell, so a person who holds nothing yet still has the top
            bar: their name, the language, and the way out. */}
        <Route
          path="/"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <AppShell />
              </Suspense>
            </RequireAuth>
          }
        >
          <Route index element={<LandingPage />} />
        </Route>
        <Route
          path="/*"
          element={
            <RequireAuth>
              <Suspense
                fallback={
                  <div className="grid min-h-screen place-items-center">
                    <LoadingState />
                  </div>
                }
              >
                <RecruitmentRoutes />
              </Suspense>
            </RequireAuth>
          }
        />
      </Routes>
    </BrowserRouter>
  );
};
