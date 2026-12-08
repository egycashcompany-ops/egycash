// The offline grant's five routes (offline-mode design §3.11–§3.12): each request function sends
// the method, path and body the server's route takes (a PIN grant's step-up fields included, S3b),
// through the shared api client, and hands back its answer. `fetch` is stubbed; nothing reaches a
// server.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken } from '../../shared/lib/api-client';
import {
  checkOfflineGrant,
  issueOfflineGrant,
  listOfflineGrants,
  renewOfflineGrant,
  revokeOfflineGrant,
} from './grant-api';

const GRANT = '65f0c0ffee0000000000abcd';
const SECRET = 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I';

interface Sent {
  path: string;
  method: string;
  body: unknown;
  authorization: string | null;
}

let sent: Sent[];
let reply: { status: number; body: unknown };

beforeEach(() => {
  sent = [];
  reply = { status: 200, body: { success: true, data: { answered: true } } };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      sent.push({
        path: url.pathname.replace(/^\/api\/v1/, ''),
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        authorization: new Headers(init?.headers).get('Authorization'),
      });
      return reply.status === 204
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify(reply.body), {
            status: reply.status,
            headers: { 'Content-Type': 'application/json' },
          });
    }),
  );
});

afterEach(() => {
  setAccessToken(null);
  vi.unstubAllGlobals();
});

describe('the grant routes', () => {
  it('issue: POST /auth/offline/grants with the body, beside the session', async () => {
    setAccessToken('access-token');
    const answer = await issueOfflineGrant({
      deviceLabel: 'Phone',
      unlockMethod: 'passkey',
      boundCredentialId: 'Y3JlZA',
    });
    expect(answer).toEqual({ answered: true });
    expect(sent).toEqual([
      {
        path: '/auth/offline/grants',
        method: 'POST',
        body: { deviceLabel: 'Phone', unlockMethod: 'passkey', boundCredentialId: 'Y3JlZA' },
        authorization: 'Bearer access-token',
      },
    ]);
  });

  it('issue of a PIN grant (S3b): the step-up’s password and TOTP code, as given, and no PIN', async () => {
    setAccessToken('access-token');
    await issueOfflineGrant({
      deviceLabel: 'Android',
      unlockMethod: 'pin',
      password: 'MARKER-PASSWORD',
      totpCode: '123456',
    });
    expect(sent).toEqual([
      {
        path: '/auth/offline/grants',
        method: 'POST',
        body: {
          deviceLabel: 'Android',
          unlockMethod: 'pin',
          password: 'MARKER-PASSWORD',
          totpCode: '123456',
        },
        authorization: 'Bearer access-token',
      },
    ]);
    // Without TOTP on the account, no code is sent at all.
    sent = [];
    await issueOfflineGrant({ deviceLabel: 'Android', unlockMethod: 'pin', password: 'p' });
    expect(sent[0]?.body).toEqual({ deviceLabel: 'Android', unlockMethod: 'pin', password: 'p' });
  });

  it('renew: POST /auth/offline/grants/:id/renew with the check secret', async () => {
    setAccessToken('access-token');
    await renewOfflineGrant(GRANT, SECRET);
    expect(sent).toEqual([
      {
        path: `/auth/offline/grants/${GRANT}/renew`,
        method: 'POST',
        body: { checkSecret: SECRET },
        authorization: 'Bearer access-token',
      },
    ]);
  });

  it('list: GET /auth/offline/grants', async () => {
    setAccessToken('access-token');
    reply = { status: 200, body: { success: true, data: [] } };
    expect(await listOfflineGrants()).toEqual([]);
    expect(sent).toEqual([
      {
        path: '/auth/offline/grants',
        method: 'GET',
        body: undefined,
        authorization: 'Bearer access-token',
      },
    ]);
  });

  it('revoke: DELETE /auth/offline/grants/:id, answered with no content', async () => {
    setAccessToken('access-token');
    reply = { status: 204, body: null };
    await expect(revokeOfflineGrant(GRANT)).resolves.toBeUndefined();
    expect(sent).toEqual([
      {
        path: `/auth/offline/grants/${GRANT}`,
        method: 'DELETE',
        body: undefined,
        authorization: 'Bearer access-token',
      },
    ]);
  });

  it('check: POST /auth/offline/check, with no session, and the wipe report', async () => {
    await checkOfflineGrant({ grantId: GRANT, checkSecret: SECRET });
    await checkOfflineGrant({ grantId: GRANT, checkSecret: SECRET, wiped: true });
    expect(sent).toEqual([
      {
        path: '/auth/offline/check',
        method: 'POST',
        body: { grantId: GRANT, checkSecret: SECRET },
        authorization: null,
      },
      {
        path: '/auth/offline/check',
        method: 'POST',
        body: { grantId: GRANT, checkSecret: SECRET, wiped: true },
        authorization: null,
      },
    ]);
  });

  it('puts a grant id in its path as one segment', async () => {
    await renewOfflineGrant('a/b', SECRET).catch(() => undefined);
    expect(sent[0]?.path).toBe('/auth/offline/grants/a%2Fb/renew');
  });

  it('passes a refusal on as the api’s error', async () => {
    reply = {
      status: 403,
      body: { success: false, error: { code: 'AUTH_OFFLINE_DISABLED', message: 'off' } },
    };
    await expect(
      issueOfflineGrant({
        deviceLabel: 'Phone',
        unlockMethod: 'passkey',
        boundCredentialId: 'Y3JlZA',
      }),
    ).rejects.toMatchObject({ code: 'AUTH_OFFLINE_DISABLED', status: 403 });
  });
});
