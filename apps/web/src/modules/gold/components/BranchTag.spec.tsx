// Who sees the branch beside a gold row — the old system's rule (`BranchTag.jsx`): a super admin
// looking at every branch, and nobody else. The port had kept only the empty-name check, so a
// single-branch clerk saw his own branch's name repeated down every list.
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { type MeDto } from '@ecms/contracts';
import { authSlice, type AuthStatus } from '../../../store/authSlice';
import { setActiveBranch } from '../../../shared/lib/api-client';
import { BranchTag } from './BranchTag';

const me = (isPrivileged: boolean): MeDto =>
  ({
    id: 'u-1',
    email: null,
    username: null,
    mustChangePassword: false,
    name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
    locale: 'ar',
    navLayout: 'rail',
    theme: 'system',
    branchId: null,
    branchIds: [],
    employeeId: null,
    permissions: {},
    isPrivileged,
    flags: {},
    totpEnabled: true,
    external: null,
  }) as MeDto;

const render = (viewer: MeDto | null, name: string | null = 'فرع القاهرة'): string => {
  const status: AuthStatus = viewer === null ? 'signedOut' : 'signedIn';
  const store = configureStore({
    reducer: { auth: authSlice.reducer },
    preloadedState: { auth: { me: viewer, status } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <BranchTag name={name} />
    </Provider>,
  );
};

afterEach(() => setActiveBranch(null));

describe('BranchTag', () => {
  it('shows « - <branch>» to a privileged account looking at every branch', () => {
    setActiveBranch(null);
    const html = render(me(true));
    expect(html.replace(/<[^>]*>/gu, '')).toBe(' - فرع القاهرة');
    expect(html).toContain('whitespace-nowrap');
    expect(html).toContain('text-xs');
  });

  it('hides it from an account that is not privileged', () => {
    expect(render(me(false))).toBe('');
    expect(render(null)).toBe('');
  });

  it('hides it from a privileged account narrowed to one branch', () => {
    setActiveBranch('branch-1');
    expect(render(me(true))).toBe('');
  });

  it('draws nothing for a row with no branch name', () => {
    expect(render(me(true), null)).toBe('');
    expect(render(me(true), '')).toBe('');
  });
});
