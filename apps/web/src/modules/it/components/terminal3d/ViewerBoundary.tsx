// The 3D view is a picture, never the page: on a PC with no WebGL (a remote desktop, a VM without a
// GPU) three.js throws while it makes its renderer, and that error stops HERE — the stage keeps its
// own background, and every control around it stays. No three.js is imported by this file, so the
// view's chunk still loads only when the stage asks for it.
import { type ReactNode } from 'react';
import { ErrorBoundary } from '../../../../platform/app/ErrorBoundary';

/**
 * What the stage shows when the view cannot run: an empty layer. Never `null` — the boundary reads
 * a missing fallback as «use the app's crash screen», and `null ?? …` is missing to it.
 */
export const VIEWER_FALLBACK = <span aria-hidden className="absolute inset-0" />;

export const ViewerBoundary = ({ children }: { children: ReactNode }): JSX.Element => (
  <ErrorBoundary fallback={VIEWER_FALLBACK}>{children}</ErrorBoundary>
);
