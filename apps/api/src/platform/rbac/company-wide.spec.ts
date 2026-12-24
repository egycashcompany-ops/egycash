// The company-wide gate: signed in, holding one of the route's keys, and holding it for the whole
// company. A key held for one branch is refused, and the refusal is audited, since a permission
// probe is a signal.
import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type DataScope } from '@ecms/contracts';
import { AppError } from '../../shared/errors';

const seen = vi.hoisted(() => ({
  ctx: null as { userId: string; permissions: Record<string, string> } | null,
  audited: [] as { action: string; changes: { new: unknown }[] }[],
}));

vi.mock('../auth', () => ({
  authenticate: (_req: Request, _res: Response, next: NextFunction) => next(),
  authContextOrNull: () => seen.ctx,
}));
vi.mock('../audit', () => ({
  auditService: {
    record: async (row: (typeof seen.audited)[number]) => {
      seen.audited.push(row);
    },
  },
  flagBreakGlassUse: async () => undefined,
}));
vi.mock('./rbac.service', () => ({ rbacService: { isBreakGlassPermission: () => false } }));

const { companyWide } = await import('./company-wide');

const app = express();
app.get('/one', ...companyWide('marketingClient.view'), (_req, res) => res.json({ ok: true }));
app.get('/either', ...companyWide('marketingCatalog.view', 'marketingClient.view'), (_req, res) =>
  res.json({ ok: true }),
);
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  res.status(error instanceof AppError ? error.httpStatus : 500).end();
});

const as = (permissions: Record<string, DataScope> | null): void => {
  seen.ctx = permissions === null ? null : { userId: 'u1', permissions };
};
const status = async (path: string): Promise<number> => (await request(app).get(path)).status;

beforeEach(() => {
  seen.audited.length = 0;
});

describe('companyWide', () => {
  it('passes a key held for the company', async () => {
    as({ 'marketingClient.view': 'organization' });
    expect(await status('/one')).toBe(200);
    expect(seen.audited).toEqual([]);
  });

  it('refuses nobody signed in with 401, and a caller without the key with 403', async () => {
    as(null);
    expect(await status('/one')).toBe(401);
    as({ 'marketingCatalog.view': 'organization' });
    expect(await status('/one')).toBe(403);
  });

  it('refuses the key held for one branch, and says so in the audit', async () => {
    as({ 'marketingClient.view': 'branch' });
    expect(await status('/one')).toBe(403);
    expect(seen.audited).toHaveLength(1);
    expect(seen.audited[0]).toMatchObject({
      action: 'permissionDenied',
      changes: [{ new: 'marketingClient.view@organization' }],
    });
  });

  it('takes any one of several keys, held for the company', async () => {
    as({ 'marketingClient.view': 'organization' });
    expect(await status('/either')).toBe(200);
    as({ 'marketingCatalog.view': 'branch', 'marketingClient.view': 'organization' });
    expect(await status('/either')).toBe(200);
    as({ 'marketingCatalog.view': 'branch', 'marketingClient.view': 'department' });
    expect(await status('/either')).toBe(403);
  });
});
