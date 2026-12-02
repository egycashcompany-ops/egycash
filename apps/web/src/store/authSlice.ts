// Redux owns SESSION state only (ADR-013): the signed-in identity + permission set.
// Server data lives in TanStack Query; the access token lives in memory (ADR-006).
//
// Two statuses belong to the offline copy (offline-mode design §3.1, ADR-043 decisions 2 and 6),
// and neither is a session:
//   · `locked`  — a copy is on this phone, no session is live, the server is not reachable, and
//                 nothing is decrypted. `me` is null: the plain header names no one.
//   · `offline` — the copy is unlocked (its key in memory, its reads in the cache) and no session
//                 is live. `me` is the copy's own record, read for the shell and the `<Can>` gates,
//                 which are UX only.
// Their reducers make only the moves §3.1 draws, and ignore any other: a page with a session is
// never locked (a signed-in page that loses the network stays `signedIn`), and only a locked copy
// is unlocked. `signedIn` and `signedOut` are unchanged, and reach every status, these two
// included (a network back with a session renewed, a wipe).
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { type MeDto } from '@ecms/contracts';

export type AuthStatus = 'unknown' | 'signedOut' | 'signedIn' | 'locked' | 'offline';

export interface AuthState {
  me: MeDto | null;
  status: AuthStatus;
}

const initialState: AuthState = { me: null, status: 'unknown' };

/** Where a lock comes from (§3.1): the open, the sign-in page not online, and an unlocked copy. */
const LOCKS_FROM: readonly AuthStatus[] = ['unknown', 'signedOut', 'offline', 'locked'];

export const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    signedIn(state, action: PayloadAction<MeDto>) {
      state.me = action.payload;
      state.status = 'signedIn';
    },
    signedOut(state) {
      state.me = null;
      state.status = 'signedOut';
    },
    /** The copy is locked, or found locked: nothing decrypted, no `me`. Never from a session. */
    copyLocked(state) {
      if (!LOCKS_FROM.includes(state.status)) return;
      state.me = null;
      state.status = 'locked';
    },
    /** The copy was unlocked (`copy.ts` `openCopy`): its `me`, and no session. Only from `locked`. */
    copyUnlocked(state, action: PayloadAction<MeDto>) {
      if (state.status !== 'locked') return;
      state.me = action.payload;
      state.status = 'offline';
    },
  },
});

export const { signedIn, signedOut, copyLocked, copyUnlocked } = authSlice.actions;
