// Permission route guard: renders the route when the user holds the permission, otherwise the
// 403 page. UX only — every underlying API call is independently authorized server-side.
//
// `anyOf` is for a page several keys lead to — the ATM data-edit page serves Operations
// (`atmRefLabel.*`, `atmMachine.moveArea`) and administrators (`atmMachine.manage`), and each
// action on it is gated again by its own key. Exactly one of `permission` / `anyOf` is given; the
// type refuses both and neither, so a guard can never be accidentally open.
//
// A KEY GIVEN SINCE THE PAGE WAS OPENED. The session's keys are read once, as it opens; the sidebar asks
// the server again every few minutes. So a page given to somebody at work (a role granted, or the
// reporting lines naming them a manager) appeared in their sidebar and answered 403 until they signed
// in again. The keys are therefore read once more before «no permission» is said, once per visit.
import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from 'react-redux';
import { useLocation } from 'react-router-dom';
import { type RootState, useAppSelector } from '../../store';
import { signedIn } from '../../store/authSlice';
import { LoadingState } from '../../shared/ui/states/LoadingState';
import { fetchMe } from '../auth/api';
import { useCan } from '../rbac/Can';
import { ForbiddenPage } from '../app/pages/ForbiddenPage';

type Gate =
  { permission: string; anyOf?: never } | { anyOf: readonly string[]; permission?: never };

/** What reading the keys again needs of the store. */
interface SessionStore {
  getState: () => Pick<RootState, 'auth'>;
  dispatch: (action: ReturnType<typeof signedIn>) => unknown;
}

/** The keys the server gives this account now, unless the session changed while they were read. */
export const readKeysAgain = async (store: SessionStore): Promise<void> => {
  const me = await fetchMe();
  const { auth } = store.getState();
  if (auth.status === 'signedIn' && auth.me?.id === me.id) store.dispatch(signedIn(me));
};

const KeysReadAgain = (): JSX.Element => {
  const store = useStore<RootState>();
  // Only a session has keys to read again: the offline copy holds the ones it was made with.
  const live = useAppSelector((state) => state.auth.status === 'signedIn');
  const [reading, setReading] = useState(live);
  useEffect(() => {
    if (!live) return;
    void readKeysAgain(store)
      // Not answered: the keys held are the ones there are.
      .catch(() => undefined)
      .finally(() => setReading(false));
    // Once per visit, whatever the answer: a second look would only repeat the first.
  }, []);
  return reading ? <LoadingState /> : <ForbiddenPage />;
};

/** Keyed by the address: two guarded routes are one component to React, and each is its own visit. */
const NotHeld = (): JSX.Element => <KeysReadAgain key={useLocation().pathname} />;

export const RequirePermission = (props: Gate & { children: ReactNode }): ReactNode => {
  const can = useCan();
  const allowed =
    props.anyOf !== undefined ? props.anyOf.some((p) => can(p)) : can(props.permission);
  return allowed ? props.children : <NotHeld />;
};
