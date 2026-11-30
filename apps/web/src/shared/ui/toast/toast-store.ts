// Lightweight toast store — a framework-free external store consumed via useSyncExternalStore.
// Kept outside React so non-component code (the global Query/Mutation error handler) can raise
// toasts. This is the client-side "notification" sink; server notifications (the inbox/bell) are
// a separate feature.
//
// Bare `setTimeout`, not `window.setTimeout`: the same call in a browser, and the only thing that
// tied this store to a DOM. Without it the store is as environment-free as it claims to be, which
// is what lets its own rules be tested in the suite's `node` environment — the web suite runs no
// jsdom by design (`vitest.config.ts`). The handle is deliberately not kept: a toast is dismissed
// by id, and a timer that fires on one already gone is a no-op.
import { useSyncExternalStore } from 'react';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface Toast {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
}

type Listener = () => void;

let toasts: Toast[] = [];
const listeners = new Set<Listener>();
const emit = (): void => listeners.forEach((l) => l());

const subscribe = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = (): Toast[] => toasts;

let counter = 0;

/**
 * The pending expiry per toast, so a life can be RESTARTED and not merely extended.
 *
 * Without this the refresh below did nothing: scheduling a second expiry left the first one
 * pending, and it still dismissed the toast at its original moment — a repeat at 7s looked
 * refreshed and vanished at 8s anyway.
 */
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export const dismissToast = (id: string): void => {
  const pending = timers.get(id);
  if (pending !== undefined) {
    clearTimeout(pending);
    timers.delete(id);
  }
  toasts = toasts.filter((t) => t.id !== id);
  emit();
};

/** Start this toast's life over: whatever was due to dismiss it is dropped first. */
const expireIn = (id: string, ttlMs: number): void => {
  const pending = timers.get(id);
  if (pending !== undefined) clearTimeout(pending);
  timers.delete(id);
  if (ttlMs <= 0) return; // 0 means "stays until dismissed"
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      dismissToast(id);
    }, ttlMs),
  );
};

/**
 * The same toast raised twice reads as two problems, and it is one.
 *
 * A refusal can reach here more than once for reasons the raiser cannot see — a second press while
 * the first request is still in flight, a retried mutation, two components reacting to one failure.
 * An error lingers 8 seconds, so each repeat stacked another identical red box: the grant dialog
 * showed the same escalation refusal twice and read as two separate failures. Nothing is swallowed
 * — the toast on screen IS the message, and its life restarts so a repeat still draws the eye.
 *
 * Identity is the whole of what a reader can see (variant, title, description); anything that
 * differs by a word is a different toast and stacks as before.
 */
const liveTwin = (toast: Omit<Toast, 'id'>): Toast | undefined =>
  toasts.find(
    (live) =>
      live.variant === toast.variant &&
      live.title === toast.title &&
      live.description === toast.description,
  );

const pushToast = (toast: Omit<Toast, 'id'>, ttlMs: number): string => {
  const twin = liveTwin(toast);
  if (twin !== undefined) {
    // Move it to the end so a repeat is not missed under older toasts, and restart its life below.
    toasts = [...toasts.filter((live) => live.id !== twin.id), twin];
    emit();
    expireIn(twin.id, ttlMs);
    return twin.id;
  }
  const id = `toast-${(counter += 1)}`;
  toasts = [...toasts, { ...toast, id }];
  emit();
  expireIn(id, ttlMs);
  return id;
};

const make = (variant: ToastVariant, title: string, description?: string): Omit<Toast, 'id'> =>
  description === undefined ? { variant, title } : { variant, title, description };

/** Fire-and-forget toasts. Errors linger longer so they are not missed. */
export const toast = {
  info: (title: string, description?: string): string => pushToast(make('info', title, description), 5000),
  success: (title: string, description?: string): string => pushToast(make('success', title, description), 5000),
  warning: (title: string, description?: string): string => pushToast(make('warning', title, description), 7000),
  error: (title: string, description?: string): string => pushToast(make('error', title, description), 8000),
};

export const useToasts = (): Toast[] => useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
