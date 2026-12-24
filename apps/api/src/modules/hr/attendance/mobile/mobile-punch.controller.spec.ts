// What the controller hands the service about the browser a request came from: the three headers the
// «phone only» rule reads (`isPhoneUserAgent`), each under its own name.
import { type Request, type Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PHONE_DESKTOP_SITE_HEADER } from '@ecms/contracts';

const deviceOptions = vi.fn((_ctx: unknown, _client: unknown) => Promise.resolve({}));
vi.mock('./mobile-punch.service', () => ({ mobilePunchService: { deviceOptions } }));
vi.mock('../../../../platform/auth', () => ({ authContext: () => ({ userId: 'u-1' }) }));
vi.mock('../../../../platform/web', () => ({
  ok: vi.fn(),
  noContent: vi.fn(),
  validated: vi.fn(),
}));

const { mobileDeviceOptions } = await import('./mobile-punch.controller');

const request = (headers: Record<string, string>): Request => {
  const sent = new Headers(headers);
  return { get: (name: string) => sent.get(name) ?? undefined, ip: '10.0.0.7' } as Request;
};

beforeEach(() => {
  deviceOptions.mockClear();
});

describe('the browser a check-in request came from', () => {
  it('reads the page’s word that this is a phone asking for the desktop site', async () => {
    await mobileDeviceOptions(
      request({ 'User-Agent': 'Macintosh', [PHONE_DESKTOP_SITE_HEADER]: '1' }),
      {} as Response,
    );
    expect(deviceOptions.mock.calls[0]?.[1]).toEqual({
      userAgent: 'Macintosh',
      clientHintMobile: null,
      phoneDesktopSite: '1',
      ip: '10.0.0.7',
    });
  });

  it('says null for what was not sent', async () => {
    await mobileDeviceOptions(request({ 'Sec-CH-UA-Mobile': '?1' }), {} as Response);
    expect(deviceOptions.mock.calls[0]?.[1]).toEqual({
      userAgent: null,
      clientHintMobile: '?1',
      phoneDesktopSite: null,
      ip: '10.0.0.7',
    });
  });
});
