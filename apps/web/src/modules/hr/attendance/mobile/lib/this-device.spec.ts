// Which devices may punch, and how the phone names itself to the HR reviewer.
//
// Real user-agent strings, as the phones in the field send them. Chrome's reduced string hides the
// model («Android 10; K»), which is why the client hints' model is a parameter.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canAskFingerprint,
  describeUserAgent,
  desktopSitePhone,
  inMainBrowser,
  isPhone,
  isTooOld,
  phoneSystem,
} from './this-device';

const UA = {
  chromeAndroidReduced:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  chromeAndroidTabletReduced:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  chromeAndroidFull:
    'Mozilla/5.0 (Linux; Android 13; SM-A546E Build/TP1A.220624.014) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36',
  samsungInternet:
    'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36',
  firefoxAndroid: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  edgeAndroid:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0',
  facebookAndroid:
    'Mozilla/5.0 (Linux; Android 13; CPH2387 Build/TP1A.220905.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.40.79;]',
  miBrowser:
    'Mozilla/5.0 (Linux; Android 15; Redmi 14C Build/AP3A.240905.015.A2) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.7049.79 Mobile Safari/537.36 XiaoMi/MiuiBrowser/14.68.1-gn',
  oppoBrowser:
    'Mozilla/5.0 (Linux; U; Android 14; ar-eg; CPH2363 Build/TP1A.220905.001) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.5970.168 Mobile Safari/537.36 HeyTapBrowser/45.15.2.1',
  vivoBrowser:
    'Mozilla/5.0 (Linux; Android 15; V2529) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.200 Mobile Safari/537.36 VivoBrowser/16.9.4.0',
  android6Chrome:
    'Mozilla/5.0 (Linux; Android 6.0; CPH1609) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/106.0.0.0 Mobile Safari/537.36',
  android6Opera:
    'Mozilla/5.0 (Linux; U; Android 6.0; CPH1609 Build/MRA58K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/106.0.5249.126 Mobile Safari/537.36 OPR/99.9.2254.3510',
  insideAnotherApp:
    'Mozilla/5.0 (Linux; Android 11; RMX2101 Build/RKQ1.201217.002) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/159.0.8154.107 Mobile Safari/537.36',
  insideAnotherAppCapitals:
    'Mozilla/5.0 (Linux; Android 15; Z2469N Build/AP3A.240905.015.A2; WV) AppleWebKit/537.36(KHTML,like Gecko)Version/4.0 Chrome/159.0.8154.107 Mobile Safari/537.36',
  googleAppIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/390.0.817388646 Mobile/15E148 Safari/604.1',
  oldAndroidLocale:
    'Mozilla/5.0 (Linux; U; Android 4.0.3; ko-kr; LG-L160L Build/IML74K) AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Mobile Safari/534.30',
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iphoneHomeScreen:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  ipadDesktopMode:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  iphoneChromeDesktopSite:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/149 Version/11.1.1 Safari/605.1.15',
  androidDesktopSite:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
  samsungDesktopSite:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/31.0 Chrome/148.0.0.0 Safari/537.36',
  windowsChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  windowsEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
};

describe('phoneSystem: whose settings the person is told to open', () => {
  it.each([
    ['Safari on an iPhone', UA.iphoneSafari, 'ios'],
    ['Chrome on an iPhone', UA.iphoneChrome, 'ios'],
    ['an iPhone home-screen app', UA.iphoneHomeScreen, 'ios'],
    ['Chrome on an Android phone', UA.chromeAndroidReduced, 'android'],
    ['Samsung Internet', UA.samsungInternet, 'android'],
    ['Firefox on Android', UA.firefoxAndroid, 'android'],
    ['a phone that does not say what it is', '', 'android'],
  ])('%s', (_name, userAgent, system) => {
    expect(phoneSystem({ userAgent })).toBe(system);
  });
});

describe('isPhone: only a phone may punch', () => {
  it.each([
    ['Chrome on an Android phone', UA.chromeAndroidReduced],
    ['Samsung Internet', UA.samsungInternet],
    ['Firefox on Android', UA.firefoxAndroid],
    ['Safari on an iPhone', UA.iphoneSafari],
    ['an iPhone home-screen app', UA.iphoneHomeScreen],
  ])('%s is a phone', (_name, userAgent) => {
    expect(isPhone({ userAgent })).toBe(true);
  });

  it.each([
    ['an Android tablet', UA.chromeAndroidTabletReduced],
    ['an iPad', UA.ipad],
    ['an iPad asking for the desktop site', UA.ipadDesktopMode],
    ['a Windows computer', UA.windowsChrome],
  ])('%s is not', (_name, userAgent) => {
    expect(isPhone({ userAgent })).toBe(false);
  });

  it('the client hints are believed when they say «mobile»', () => {
    expect(
      isPhone({ userAgent: UA.chromeAndroidTabletReduced, userAgentData: { mobile: true } }),
    ).toBe(true);
    expect(isPhone({ userAgent: UA.windowsChrome, userAgentData: { mobile: false } })).toBe(false);
  });

  it('no navigator at all (the server render) is not a phone', () => {
    expect(isPhone()).toBe(false);
  });
});

describe('a phone whose browser asks for the desktop site is still a phone', () => {
  const IPHONE = { maxTouchPoints: 5, screen: { width: 393, height: 852 } };
  const ANDROID = { maxTouchPoints: 5, screen: { width: 412, height: 915 } };

  it.each([
    // Safari sends an iPhone and an iPad the same string: the screen tells them apart.
    ['an iPhone in Safari', UA.ipadDesktopMode, IPHONE, 'ios'],
    ['an iPhone in Chrome', UA.iphoneChromeDesktopSite, IPHONE, 'ios'],
    ['an Android phone in Chrome', UA.androidDesktopSite, ANDROID, 'android'],
    ['an Android phone in Samsung Internet', UA.samsungDesktopSite, ANDROID, 'android'],
  ])('%s', (_name, userAgent, device, kind) => {
    const probe = { userAgent, userAgentData: { mobile: false }, ...device };
    expect(desktopSitePhone(probe)).toBe(kind);
    expect(isPhone(probe)).toBe(true);
    const { width, height } = device.screen;
    expect(isPhone({ ...probe, screen: { width: height, height: width } })).toBe(true);
    // The steps to a precise location are its own system's, not those of the computer it names.
    expect(phoneSystem(probe)).toBe(kind);
  });

  it.each([
    ['an iPad mini', UA.ipadDesktopMode, 5, 744, 1133],
    ['an Android tablet', UA.androidDesktopSite, 5, 800, 1280],
    ['a Mac', UA.ipadDesktopMode, 0, 1440, 900],
    ['a Mac with a small screen', UA.ipadDesktopMode, 0, 400, 800],
    ['a Linux computer', UA.androidDesktopSite, 0, 1920, 1080],
    ['a small Windows computer with a touch screen', UA.windowsChrome, 10, 853, 480],
  ])('%s is not', (_name, userAgent, maxTouchPoints, width, height) => {
    const probe = { userAgent, maxTouchPoints, screen: { width, height } };
    expect(desktopSitePhone(probe)).toBeNull();
    expect(isPhone(probe)).toBe(false);
  });

  it('a phone that names itself needs no such word', () => {
    expect(desktopSitePhone({ userAgent: UA.iphoneSafari, ...IPHONE })).toBeNull();
    expect(desktopSitePhone({ userAgent: UA.chromeAndroidReduced, ...ANDROID })).toBeNull();
  });

  it('is named to HR as the phone it is, not as a computer', () => {
    expect(describeUserAgent(UA.ipadDesktopMode, undefined, 'ios')).toEqual({
      label: 'iPhone · Safari 18',
      platform: 'ios',
    });
    expect(describeUserAgent(UA.androidDesktopSite, undefined, 'android')).toEqual({
      label: 'Android · Chrome 159',
      platform: 'android',
    });
  });
});

describe('which browser the phone is in', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['Chrome on Android', UA.chromeAndroidReduced],
    ['Chrome asking for the desktop site', UA.androidDesktopSite],
    ['Safari', UA.iphoneSafari],
    ['Safari asking for the desktop site', UA.ipadDesktopMode],
    ['Chrome on an iPhone', UA.iphoneChrome],
  ])('%s is one the system works in', (_name, userAgent) => {
    expect(inMainBrowser({ userAgent })).toBe(true);
  });

  it('an iPhone’s home-screen app is Safari; a page inside another app says the same and is not', () => {
    const userAgent = UA.iphoneHomeScreen;
    expect(inMainBrowser({ userAgent, standalone: true })).toBe(true);
    expect(inMainBrowser({ userAgent, standalone: false })).toBe(false);
    expect(inMainBrowser({ userAgent })).toBe(false);
  });

  it.each([
    ['Xiaomi’s', UA.miBrowser],
    ['OPPO’s', UA.oppoBrowser],
    ['vivo’s', UA.vivoBrowser],
    ['Samsung Internet', UA.samsungInternet],
    ['Firefox', UA.firefoxAndroid],
    ['a page inside Facebook', UA.facebookAndroid],
    ['a page inside another app', UA.insideAnotherApp],
    ['a page inside another app, in capitals', UA.insideAnotherAppCapitals],
    ['a page inside the Google app on an iPhone', UA.googleAppIphone],
    ['one that does not say what it is', ''],
  ])('%s may be why a fingerprint failed', (_name, userAgent) => {
    expect(inMainBrowser({ userAgent })).toBe(false);
  });

  it('can ask for a fingerprint only with both halves of the browser’s interface', () => {
    const create = (): void => undefined;
    const credential = function PublicKeyCredential(): void {
      // Only its being there is read.
    };
    vi.stubGlobal('navigator', { userAgent: UA.chromeAndroidReduced, credentials: { create } });
    vi.stubGlobal('PublicKeyCredential', credential);
    expect(canAskFingerprint()).toBe(true);

    vi.stubGlobal('navigator', { userAgent: UA.miBrowser });
    expect(canAskFingerprint()).toBe(false);

    vi.stubGlobal('navigator', { userAgent: UA.miBrowser, credentials: { create } });
    vi.stubGlobal('PublicKeyCredential', undefined);
    expect(canAskFingerprint()).toBe(false);
  });
});

describe('isTooOld: no browser on the phone can ask for a fingerprint', () => {
  it('says so of an Android before 7, whichever browser it is asked from', () => {
    expect(isTooOld({ userAgent: UA.android6Chrome })).toBe(true);
    expect(isTooOld({ userAgent: UA.android6Opera })).toBe(true);
    expect(isTooOld({ userAgent: UA.android6Chrome.replace('Android 6.0', 'Android 5.1.1') })).toBe(
      true,
    );
  });

  it('says so of one asking for the desktop site, which names no Android, by its last Chrome', () => {
    const desktop = (chrome: number) =>
      `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome}.0.0.0 Safari/537.36`;
    const phone = { maxTouchPoints: 5, screen: { width: 360, height: 640 } };
    expect(isTooOld({ ...phone, userAgent: desktop(106) })).toBe(true);
    // A later Chrome is on a later Android, another browser may have Chrome beside it, and a
    // computer is not a phone.
    expect(isTooOld({ ...phone, userAgent: desktop(107) })).toBe(false);
    expect(isTooOld({ ...phone, userAgent: `${desktop(106)} OPR/72.0.0.0` })).toBe(false);
    expect(isTooOld({ userAgent: desktop(106), maxTouchPoints: 0 })).toBe(false);
  });

  it('not of Android 7 or later, an iPhone, or a browser that does not say', () => {
    for (const userAgent of [
      UA.android6Chrome.replace('Android 6.0', 'Android 7.0'),
      UA.chromeAndroidReduced,
      UA.miBrowser,
      UA.googleAppIphone,
      '',
    ]) {
      expect(isTooOld({ userAgent })).toBe(false);
    }
  });
});

describe('describeUserAgent: the label HR reads', () => {
  it('names the model from the client hints when Chrome hides it, with its maker', () => {
    expect(describeUserAgent(UA.chromeAndroidReduced, 'SM-A546E')).toEqual({
      label: 'Samsung SM-A546E · Chrome 131',
      platform: 'android',
    });
    expect(describeUserAgent(UA.chromeAndroidReduced, 'Pixel 8').label).toBe(
      'Google Pixel 8 · Chrome 131',
    );
    expect(describeUserAgent(UA.chromeAndroidReduced, 'Redmi Note 12').label).toBe(
      'Redmi Note 12 · Chrome 131',
    );
  });

  it('without a model, says Android rather than the reduced «K»', () => {
    expect(describeUserAgent(UA.chromeAndroidReduced)).toEqual({
      label: 'Android · Chrome 131',
      platform: 'android',
    });
    expect(describeUserAgent(UA.chromeAndroidReduced, '').label).toBe('Android · Chrome 131');
  });

  it('reads the model from a full user agent, dropping the build', () => {
    expect(describeUserAgent(UA.chromeAndroidFull).label).toBe('Samsung SM-A546E · Chrome 120');
    expect(describeUserAgent(UA.oldAndroidLocale).label).toBe('LG-L160L · Android Browser');
  });

  it('names the browser before the engine it also mentions', () => {
    expect(describeUserAgent(UA.samsungInternet).label).toBe(
      'Samsung SM-S918B · Samsung Internet 23',
    );
    expect(describeUserAgent(UA.edgeAndroid, 'CPH2387').label).toBe('OPPO CPH2387 · Edge 131');
    expect(describeUserAgent(UA.firefoxAndroid).label).toBe('Android · Firefox 133');
    expect(describeUserAgent(UA.facebookAndroid).label).toBe('OPPO CPH2387 · Facebook 490');
    expect(describeUserAgent(UA.miBrowser).label).toBe('Redmi 14C · Mi Browser 14');
    expect(describeUserAgent(UA.oppoBrowser).label).toBe('OPPO CPH2363 · HeyTap Browser 45');
    expect(describeUserAgent(UA.vivoBrowser).label).toBe('vivo V2529 · vivo Browser 16');
    expect(describeUserAgent(UA.insideAnotherApp).label).toBe('realme RMX2101 · WebView 159');
  });

  it('an iPhone is an iPhone, in Safari, Chrome or on the home screen', () => {
    expect(describeUserAgent(UA.iphoneSafari)).toEqual({
      label: 'iPhone · Safari 18',
      platform: 'ios',
    });
    expect(describeUserAgent(UA.iphoneChrome).label).toBe('iPhone · Chrome 131');
    expect(describeUserAgent(UA.iphoneHomeScreen).label).toBe('iPhone · iOS 17');
    expect(describeUserAgent(UA.googleAppIphone).label).toBe('iPhone · Google app 390');
    // Client hints do not exist on iOS; a stray model must not rename the iPhone.
    expect(describeUserAgent(UA.iphoneSafari, 'SM-A546E').label).toBe('iPhone · Safari 18');
  });

  it('computers and tablets are described too, for the record', () => {
    expect(describeUserAgent(UA.windowsChrome)).toEqual({
      label: 'Windows · Chrome 131',
      platform: 'other',
    });
    expect(describeUserAgent(UA.windowsEdge).label).toBe('Windows · Edge 131');
    expect(describeUserAgent(UA.ipadDesktopMode)).toEqual({
      label: 'Mac · Safari 18',
      platform: 'other',
    });
    expect(describeUserAgent(UA.ipad)).toEqual({ label: 'iPad · Safari 17', platform: 'ios' });
  });

  it('always says something, and never more than the contract allows', () => {
    expect(describeUserAgent('').label).toBe('Unknown device');
    const long = describeUserAgent(UA.chromeAndroidReduced, 'X'.repeat(300)).label;
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long.endsWith(' · Chrome 131')).toBe(true);
  });
});
