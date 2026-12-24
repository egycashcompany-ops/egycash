// What the employee's own phone tells the server about itself.
//
// The server reads the user agent, and a phone whose browser asks for the desktop site names a
// computer there. The page knows better, and must say so on every write of the check-in: the
// registration, the confirmation and the punch are each refused from a computer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHONE_DESKTOP_SITE_HEADER } from '@ecms/contracts';
import {
  confirmMobileDevice,
  mobileDeviceConfirmOptions,
  mobileDeviceOptions,
  mobilePunch,
  mobilePunchOptions,
  registerMobileDevice,
  reportClientPunchRefusal,
} from './mobile-attendance-api';

const MACINTOSH =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3.1 Safari/605.1.15';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3.1 Mobile/15E148 Safari/604.1';

const fetchMock = vi.fn<typeof fetch>();

const browser = (userAgent: string, maxTouchPoints: number, width: number, height: number) => {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints, onLine: true });
  vi.stubGlobal('screen', { width, height });
};

/** Each request the check-in writes, by the end of its path. The body is the server's to judge. */
const body = {} as never;
const WRITES: [string, () => Promise<unknown>][] = [
  ['/device/options', () => mobileDeviceOptions()],
  ['/device', () => registerMobileDevice(body)],
  ['/device/confirm/options', () => mobileDeviceConfirmOptions()],
  ['/device/confirm', () => confirmMobileDevice(body)],
  ['/punch/options', () => mobilePunchOptions(body)],
  ['/punch', () => mobilePunch(body)],
  ['/attempts', () => reportClientPunchRefusal(body)],
];

const sent = () => {
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  return {
    url: String(url),
    init,
    declared: new Headers(init?.headers).get(PHONE_DESKTOP_SITE_HEADER),
  };
};

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ success: true, data: {} }), { status: 200 })),
  );
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the check-in says it is a phone when its browser names a computer', () => {
  it.each(WRITES)('%s, from an iPhone asking for the desktop site', async (path, write) => {
    browser(MACINTOSH, 5, 393, 852);
    await write();
    expect(sent().url.endsWith(`/hr/attendance/mobile/me${path}`)).toBe(true);
    expect(sent().init?.method).toBe('POST');
    expect(sent().declared).toBe('1');
  });

  it.each([
    ['an iPhone that names itself', IPHONE, 5, 393, 852],
    ['an iPad', MACINTOSH, 5, 820, 1180],
    ['a Mac', MACINTOSH, 0, 1440, 900],
  ])('%s says nothing', async (_name, userAgent, touch, width, height) => {
    browser(userAgent, touch, width, height);
    await mobilePunch(body);
    expect(sent().declared).toBeNull();
  });
});
