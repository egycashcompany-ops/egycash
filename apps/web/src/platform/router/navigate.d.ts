// React Router 7 types navigate() as returning `void | Promise<void>`: the promise exists only
// under a data router (RouterProvider). This app routes with <BrowserRouter>
// (platform/app/App.tsx), whose navigate returns nothing, so the type says so. Adapted from the
// augmentation React Router documents for <BrowserRouter> (useNavigate, "Return Type
// Augmentation"), declared on 'react-router-dom', which re-exports 'react-router'. Without it,
// @typescript-eslint/no-floating-promises flags every bare navigate(...) statement.
// Moving to RouterProvider means deleting this file.
import type { NavigateOptions, To } from 'react-router-dom';

declare module 'react-router-dom' {
  interface NavigateFunction {
    (to: To, options?: NavigateOptions): void;
    (delta: number): void;
  }
}
