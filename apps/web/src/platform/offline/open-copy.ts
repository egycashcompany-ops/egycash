// What the open copy says about itself around its pages (offline-mode design §3.6, §3.9): its
// timing, for `unlock.until` and the expiry warning, and the oldest update of what the unlock
// hydrated, for the banner's `banner` line.
//
// `copy.ts` hands these over at the moment it opens the copy (`showOpenCopy`), from the header it
// read and the queries it hydrated, and drops them with the key (`forgetOpenCopy`). They are shown
// only while the status is `offline`: a copy whose key is held under a live session (S3a.4's one
// touch, S4's unlock to send) is not shown as open, and nothing of it is drawn on a signed-in page.
//
// Nothing here is personal: the timing is the plain header's, and the update is a time. The facts
// live in memory only, for the life of the open copy; a reload starts locked again (§3.1).
//
// A module store, read with `useSyncExternalStore` like the connectivity store, on the app's one
// session store: the shells' banner reads it without a Redux provider of its own, so a page drawn
// outside the app (markup specs) draws no copy unless one was opened there.
import { useSyncExternalStore } from 'react';
import { store } from '../../store';
import { type AuthStatus } from '../../store/authSlice';
import { type CopyTiming } from './clock';

export interface OpenCopyFacts {
  /** The header's timing fields as the unlock read them (§3.9). */
  timing: CopyTiming;
  /** The oldest `dataUpdatedAt` of the queries the unlock hydrated; null when none was. */
  lastUpdatedAt: number | null;
}

let facts: OpenCopyFacts | null = null;
const listeners = new Set<() => void>();

const announce = (): void => {
  for (const listener of listeners) listener();
};

/** The copy was opened with these facts (`copy.ts`, just before the status becomes `offline`). */
export const showOpenCopy = (next: OpenCopyFacts): void => {
  facts = next;
  announce();
};

/** The copy key was dropped: nothing is open any more. */
export const forgetOpenCopy = (): void => {
  if (facts === null) return;
  facts = null;
  announce();
};

/** The open copy's facts while the status (the app's own by default) is `offline`; else null. */
export const openCopyFacts = (
  status: AuthStatus = store.getState().auth.status,
): OpenCopyFacts | null => (status === 'offline' ? facts : null);

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  const unsubscribe = store.subscribe(listener);
  return () => {
    listeners.delete(listener);
    unsubscribe();
  };
};

/** The open copy's facts, re-read whenever they or the session's status change. */
export const useOpenCopy = (): OpenCopyFacts | null => {
  const read = (): OpenCopyFacts | null => openCopyFacts();
  return useSyncExternalStore(subscribe, read, read);
};
