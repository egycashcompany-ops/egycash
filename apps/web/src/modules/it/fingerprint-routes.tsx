// `/it/fingerprint-machines/*` — the fingerprint pages, loaded apart from the rest of IT.
//
// They used to sit in `routes.tsx`, which is one download holding every IT page: opening the network
// meant waiting for assets, tickets, licences and the rest of them too. Here the shell and the page's
// skeleton arrive first, then the one page that was asked for; the other two follow once it is up, so
// going from the network to a machine or to the leavers check is immediate.
//
//   /it/fingerprint-machines               itFingerprint.view   every branch's machines
//   /it/fingerprint-machines/leavers       itFingerprint.view   who left and is still on a machine
//   /it/fingerprint-machines/:machineKey   itFingerprint.view   one machine, full control
import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes, useParams } from 'react-router-dom';
import { NotFoundPage } from '../../platform/app/pages/NotFoundPage';
import { AppShell } from '../../platform/layout/AppShell';
import { RequirePermission } from '../../platform/router/RequirePermission';
import { useFleet, useMachine } from './api/fingerprint-fleet-api';
import { useLeaversCheck } from './api/fingerprint-leavers-api';
import { FpPageSkeleton } from './components/fp-skeleton';

const network = () => import('./pages/FingerprintMachinesPage');
const machine = () => import('./pages/FingerprintMachinePage');
const leavers = () => import('./pages/FingerprintLeaversPage');

const FingerprintMachinesPage = lazy(async () => ({
  default: (await network()).FingerprintMachinesPage,
}));
const FingerprintMachinePage = lazy(async () => ({
  default: (await machine()).FingerprintMachinePage,
}));
const FingerprintLeaversPage = lazy(async () => ({
  default: (await leavers()).FingerprintLeaversPage,
}));

/** How long after the first page the others are fetched: after its own data and pictures. */
const REST_AFTER_MS = 2_500;

// The skeletons ask for the page's data themselves, so it is fetched WHILE the page's code is, not
// after it. The page then finds the same query already answered or on its way.
const NetworkComing = (): JSX.Element => {
  useFleet();
  return <FpPageSkeleton page="network" />;
};
const MachineComing = (): JSX.Element => {
  useMachine(decodeURIComponent(useParams().machineKey ?? ''));
  return <FpPageSkeleton page="machine" />;
};
const LeaversComing = (): JSX.Element => {
  useLeaversCheck(true);
  return <FpPageSkeleton page="leavers" />;
};

export default function FingerprintRoutes(): JSX.Element {
  useEffect(() => {
    const timer = setTimeout(() => {
      // Only a head start: if it fails, the page is fetched again when it is opened.
      void Promise.all([network(), machine(), leavers()]).catch(() => undefined);
    }, REST_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Routes>
      <Route element={<AppShell />}>
        {/* «شبكة أجهزة البصمة» — every branch's fingerprint machines, as their branch servers report them. */}
        <Route
          index
          element={
            <RequirePermission permission="itFingerprint.view">
              <Suspense fallback={<NetworkComing />}>
                <FingerprintMachinesPage />
              </Suspense>
            </RequirePermission>
          }
        />
        {/* «فحص من انتهت خدمتهم» — who is still on the machines and no longer works here. BEFORE
            the ':machineKey' route: a literal segment is ranked above a dynamic one, and declaring
            it first says so plainly to anybody reading the file. */}
        <Route
          path="leavers"
          element={
            <RequirePermission permission="itFingerprint.view">
              <Suspense fallback={<LeaversComing />}>
                <FingerprintLeaversPage />
              </Suspense>
            </RequirePermission>
          }
        />
        {/* One machine, its own page: its people, enrolment, records, settings — full control. */}
        <Route
          path=":machineKey"
          element={
            <RequirePermission permission="itFingerprint.view">
              <Suspense fallback={<MachineComing />}>
                <FingerprintMachinePage />
              </Suspense>
            </RequirePermission>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
