// The session slice's moves (offline-mode design §3.1, §6): every transition of §3.1's state diagram
// that the slice makes, `me` cleared on `locked`, and the moves the diagram does not draw refused.
import { type MeDto } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import {
  authSlice,
  copyLocked,
  copyUnlocked,
  signedIn,
  signedOut,
  type AuthState,
  type AuthStatus,
} from './authSlice';

const ME: MeDto = {
  id: 'user-1',
  email: 'person@example.com',
  username: 'person',
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  branchId: null,
  branchIds: [],
  employeeId: 'emp-1',
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  offlineEnabled: true,
};

const OTHER: MeDto = { ...ME, id: 'user-2' };

const reduce = authSlice.reducer;

/** The slice at `status`, with a `me` where that status holds one. */
const at = (status: AuthStatus): AuthState => ({
  status,
  me: status === 'signedIn' || status === 'offline' ? ME : null,
});

describe('authSlice', () => {
  it('starts unknown, with no one', () => {
    expect(reduce(undefined, { type: '@@init' })).toEqual({ me: null, status: 'unknown' });
  });

  describe('the moves of §3.1', () => {
    it.each<[string, AuthStatus, Parameters<typeof reduce>[1], AuthState]>([
      [
        'unknown → signedIn: refresh renewed',
        'unknown',
        signedIn(ME),
        { me: ME, status: 'signedIn' },
      ],
      [
        'unknown → locked: a copy, no live session, not online',
        'unknown',
        copyLocked(),
        { me: null, status: 'locked' },
      ],
      [
        'unknown → signedOut: no copy, or the check answered keep',
        'unknown',
        signedOut(),
        { me: null, status: 'signedOut' },
      ],
      [
        'signedOut → locked: «open the saved copy», not online',
        'signedOut',
        copyLocked(),
        { me: null, status: 'locked' },
      ],
      [
        'signedOut → signedIn: a sign-in',
        'signedOut',
        signedIn(ME),
        { me: ME, status: 'signedIn' },
      ],
      ['locked → offline: the unlock', 'locked', copyUnlocked(ME), { me: ME, status: 'offline' }],
      [
        'locked → signedIn: network back, session renewed',
        'locked',
        signedIn(ME),
        { me: ME, status: 'signedIn' },
      ],
      [
        'locked → signedOut: network back with no session, or a wipe',
        'locked',
        signedOut(),
        { me: null, status: 'signedOut' },
      ],
      [
        'offline → locked: idle, hidden, lock now, 72 h, clock',
        'offline',
        copyLocked(),
        { me: null, status: 'locked' },
      ],
      [
        'offline → signedIn: network back, signed in again',
        'offline',
        signedIn(OTHER),
        { me: OTHER, status: 'signedIn' },
      ],
      ['offline → signedOut: a wipe', 'offline', signedOut(), { me: null, status: 'signedOut' }],
      [
        'signedIn → signedOut: a sign-out, an inactivity expiry, an auth loss',
        'signedIn',
        signedOut(),
        { me: null, status: 'signedOut' },
      ],
    ])('%s', (_move, from, action, to) => {
      expect(reduce(at(from), action)).toEqual(to);
    });
  });

  it('clears `me` on `locked`: the plain header names no one', () => {
    const open = reduce(at('locked'), copyUnlocked(ME));
    expect(open.me).toEqual(ME);
    expect(reduce(open, copyLocked())).toEqual({ me: null, status: 'locked' });
  });

  it('never locks a page with a session: a signed-in page that loses the network stays signed in', () => {
    expect(reduce(at('signedIn'), copyLocked())).toEqual(at('signedIn'));
  });

  it('unlocks only a locked copy', () => {
    for (const from of ['unknown', 'signedOut', 'signedIn', 'offline'] as const) {
      expect(reduce(at(from), copyUnlocked(OTHER))).toEqual(at(from));
    }
  });

  it('keeps a lock a lock: locking again changes nothing', () => {
    expect(reduce(at('locked'), copyLocked())).toEqual(at('locked'));
  });

  it('leaves the existing moves as they were', () => {
    expect(reduce(at('signedIn'), signedIn(OTHER))).toEqual({ me: OTHER, status: 'signedIn' });
    expect(reduce(at('signedOut'), signedOut())).toEqual({ me: null, status: 'signedOut' });
  });
});
