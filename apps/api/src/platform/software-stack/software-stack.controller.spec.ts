// The two handlers answer the service's page in the envelope, and tell every cache to keep no copy:
// the list names each package and version the system runs and the advisories against them.
import { type Request, type Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type AuthContext } from '../../shared/types';

const service = vi.hoisted(() => ({
  getOverview: vi.fn(async () => ({ components: [], marker: 'overview' })),
  requestCheck: vi.fn(async () => ({ components: [], marker: 'requested' })),
}));
vi.mock('./software-stack.service', () => ({ softwareStackService: service }));

const { getSoftwareStack, requestSoftwareStackCheck } = await import('./software-stack.controller');

const ctx = { userId: 'u-1', permissions: {} } as unknown as AuthContext;

const call = async (
  handler: (req: Request, res: Response) => Promise<void>,
): Promise<{ status: number; headers: Record<string, string>; body: unknown }> => {
  const seen = { status: 0, headers: {} as Record<string, string>, body: undefined as unknown };
  const res = {
    set: (name: string, value: string) => {
      seen.headers[name.toLowerCase()] = value;
      return res;
    },
    status: (code: number) => {
      seen.status = code;
      return res;
    },
    json: (body: unknown) => {
      seen.body = body;
      return res;
    },
  } as unknown as Response;
  await handler({ authContext: ctx } as unknown as Request, res);
  return seen;
};

beforeEach(() => {
  service.getOverview.mockClear();
  service.requestCheck.mockClear();
});

describe('GET /platform/software-stack', () => {
  it('answers the page in the envelope, never cached', async () => {
    expect(await call(getSoftwareStack)).toEqual({
      status: 200,
      headers: { 'cache-control': 'no-store' },
      body: { success: true, data: { components: [], marker: 'overview' } },
    });
    expect(service.getOverview).toHaveBeenCalledWith(ctx);
  });
});

describe('POST /platform/software-stack/checks', () => {
  it('answers the page after the request, never cached', async () => {
    expect(await call(requestSoftwareStackCheck)).toEqual({
      status: 200,
      headers: { 'cache-control': 'no-store' },
      body: { success: true, data: { components: [], marker: 'requested' } },
    });
    expect(service.requestCheck).toHaveBeenCalledWith(ctx);
  });
});
