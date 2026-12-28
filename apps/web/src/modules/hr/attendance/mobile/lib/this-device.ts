// What this device is: a phone or not, and how to name it for the HR reviewer.
//
// Only a phone may punch («from the phone only»). A tablet or a computer can open the welcome page
// like any other, but it is not something the person carries in their pocket to the door, so it
// is never offered the check-in. The test is the browser's own word where it gives one (UA client
// hints' `mobile`), else the user-agent string's — an iPhone, or an Android build that says
// «Mobile» (an Android tablet does not).
//
// A PHONE ASKING FOR THE DESKTOP SITE is still a phone. Safari's «Request Desktop Website», which an
// iPhone can have on for every site, and Chrome's «Desktop site» make the browser name a computer:
// «Macintosh» on an iPhone, «X11; Linux» on an Android. No page can turn that off, but the touch
// screen and its size are still told as they are, so they decide (`desktopSitePhone`): a real Mac
// has no touch screen, and an iPad's is larger. The server sees the user agent only, so the page
// tells it (`PHONE_DESKTOP_SITE_HEADER`, sent by `mobile-attendance-api.ts`).
//
// The label is what HR reads while the phone is in front of them — «Samsung SM-A546E · Chrome 131»
// — so it names the model and the browser and nothing else. Chrome's reduced user agent hides the
// model («Android 10; K»), so it is asked of the client hints first; the string is the fallback.
//
// `describeUserAgent` is pure (specced); `isPhone`, `canAskFingerprint`, `inMainBrowser` and
// `describeThisDevice` read `navigator` and are called from effects and handlers only.
// `phoneSystem` and `isTooOld` read it too, and may be called in a render: with no browser they
// answer «android» and no.

export type DevicePlatform = 'android' | 'ios' | 'other';

export interface DeviceDescription {
  label: string;
  platform: DevicePlatform;
}

/** UA client hints — Chromium only, and not in TypeScript's DOM library. */
interface UserAgentData {
  mobile?: boolean;
  getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string }>;
}

export type PhoneProbe = Pick<Navigator, 'userAgent'> & {
  userAgentData?: { mobile?: boolean } | undefined;
  maxTouchPoints?: number;
  screen?: { width: number; height: number };
  /** Safari's own: true in an app added to the iPhone's home screen. */
  standalone?: boolean | undefined;
};

/** The shorter side of a screen, in CSS px, from which it is a tablet's: an iPad's is 744 or more. */
const TABLET_SHORT_SIDE = 600;

const currentNavigator = ():
  (Navigator & { userAgentData?: UserAgentData; standalone?: boolean }) | undefined =>
  typeof navigator === 'undefined' ? undefined : navigator;

const currentProbe = (): PhoneProbe | undefined => {
  const nav = currentNavigator();
  if (nav === undefined) return undefined;
  return {
    userAgent: nav.userAgent,
    userAgentData: nav.userAgentData,
    maxTouchPoints: nav.maxTouchPoints,
    standalone: nav.standalone,
    ...(typeof screen === 'undefined'
      ? {}
      : { screen: { width: screen.width, height: screen.height } }),
  };
};

/** Which kind of phone this is when its browser asks for the desktop site; null when it does not. */
export const desktopSitePhone = (given?: PhoneProbe): 'ios' | 'android' | null => {
  const probe = given ?? currentProbe();
  if (probe?.screen === undefined || (probe.maxTouchPoints ?? 0) < 2) return null;
  const shortSide = Math.min(probe.screen.width, probe.screen.height);
  if (!(shortSide > 0 && shortSide < TABLET_SHORT_SIDE)) return null;
  if (/\(Macintosh;/.test(probe.userAgent)) return 'ios';
  if (/\(X11; Linux/.test(probe.userAgent)) return 'android';
  return null;
};

export const isPhone = (given?: PhoneProbe): boolean => {
  const probe = given ?? currentProbe();
  if (probe === undefined) return false;
  if (probe.userAgentData?.mobile === true) return true;
  const ua = typeof probe.userAgent === 'string' ? probe.userAgent : '';
  if (/iPhone|iPod/.test(ua) || /Android.*Mobile/.test(ua)) return true;
  return desktopSitePhone(probe) !== null;
};

// ── The label ───────────────────────────────────────────────────────────────

/** The contract's limit on the label. */
const LABEL_MAX = 120;
const MODEL_MAX = 60;

/** Spelled as each maker writes it, matched case-insensitively at the start of a model. */
const BRANDS = [
  'Samsung',
  'Google',
  'Xiaomi',
  'Redmi',
  'POCO',
  'OPPO',
  'realme',
  'vivo',
  'Huawei',
  'Honor',
  'Infinix',
  'TECNO',
  'itel',
  'Nokia',
  'OnePlus',
  'Motorola',
  'LG',
  'Sony',
  'Lenovo',
  'ZTE',
  'Alcatel',
] as const;

/** Model numbers that do not carry their maker's name, and whose maker they are. */
const MODEL_MAKERS: readonly (readonly [RegExp, string])[] = [
  [/^(?:SM|GT|SGH|SCH)-/i, 'Samsung'],
  [/^Pixel\b/i, 'Google'],
  [/^CPH\d/i, 'OPPO'],
  [/^RMX\d/i, 'realme'],
  [/^V2\d{3}/, 'vivo'],
  [/^M2\d{3}[A-Z0-9]{2,}$/, 'Xiaomi'],
  [/^2\d{5,}[A-Z0-9]*$/, 'Xiaomi'],
  [/^moto\b/i, 'Motorola'],
  [/^LM-/i, 'LG'],
  [/^XQ-/i, 'Sony'],
];

/** Tokens in an Android user agent's parenthesis that are not the model. */
const NOT_A_MODEL = [
  /^$/,
  /^K$/, // Chrome's reduced user agent: the model withheld
  /^(?:Linux|U|Mobile|Tablet|wv)$/i,
  /^rv:/i,
  /^[a-z]{2,3}(?:[-_][a-z]{2,4})?$/i, // a locale: ko-kr, en_US
];

const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The model named in an Android user agent, when it names one. */
const modelFromUserAgent = (ua: string): string | undefined => {
  const group = /\(([^)]*Android[^)]*)\)/.exec(ua)?.[1];
  if (group === undefined) return undefined;
  const tokens = group.split(';').map((token) => tidy(token.replace(/\s*Build\/.*$/, '')));
  const android = tokens.findIndex((token) => /^Android\b/.test(token));
  if (android === -1) return undefined;
  return tokens
    .slice(android + 1)
    .find((token) => !NOT_A_MODEL.some((pattern) => pattern.test(token)));
};

/** «SAMSUNG SM-S918B» → «Samsung SM-S918B», «SM-A546E» → «Samsung SM-A546E», «Pixel 8» → «Google Pixel 8». */
const withMaker = (model: string): string => {
  const [first = '', ...rest] = model.split(' ');
  const brand = BRANDS.find((name) => name.toLowerCase() === first.toLowerCase());
  if (brand !== undefined) return rest.length > 0 ? `${brand} ${rest.join(' ')}` : brand;
  const maker = MODEL_MAKERS.find(([pattern]) => pattern.test(model))?.[1];
  return maker === undefined ? model : `${maker} ${model}`;
};

const cleanModel = (model: string | undefined): string | undefined => {
  if (model === undefined) return undefined;
  const cleaned = tidy(model.replace(/\s*Build\/.*$/, ''));
  if (NOT_A_MODEL.some((pattern) => pattern.test(cleaned))) return undefined;
  return cleaned.slice(0, MODEL_MAX);
};

interface BrowserRule {
  name: string;
  /** Identifies the browser; its first group, when it has one, is the major version. */
  match: RegExp;
  /** Where the version is when `match` does not carry it. */
  version?: RegExp;
}

/** First match wins, so each browser comes before the engines it also names (all say «Safari»). */
const BROWSERS: readonly BrowserRule[] = [
  { name: 'Samsung Internet', match: /SamsungBrowser\/(\d+)/ },
  { name: 'Edge', match: /(?:EdgA|EdgiOS|Edg)\/(\d+)/ },
  { name: 'Opera', match: /(?:OPR|OPX|OPT|OPiOS)\/(\d+)/ },
  { name: 'Firefox', match: /(?:FxiOS|Firefox)\/(\d+)/ },
  { name: 'Mi Browser', match: /MiuiBrowser\/(\d+)/ },
  { name: 'Huawei Browser', match: /HuaweiBrowser\/(\d+)/ },
  { name: 'HeyTap Browser', match: /HeyTapBrowser\/(\d+)/ }, // OPPO, realme
  { name: 'vivo Browser', match: /VivoBrowser\/(\d+)/ },
  { name: 'Yandex', match: /YaBrowser\/(\d+)/ },
  // In-app browsers: a link opened inside Facebook or Instagram, where the fingerprint may not work.
  { name: 'Facebook', match: /\b(?:FBAN|FBAV|FB_IAB)\b/, version: /FBAV\/(\d+)/ },
  { name: 'Instagram', match: /\bInstagram\b/, version: /Instagram (\d+)/ },
  { name: 'Google app', match: /\bGSA\/(\d+)/ },
  // A page opened inside another app. Not every one says «wv»; Chrome itself never says «Version/».
  { name: 'WebView', match: /; wv\)|\bVersion\/[\d.]+ Chrome\//i, version: /Chrome\/(\d+)/ },
  { name: 'Chrome', match: /(?:CriOS|Chrome)\/(\d+)/ },
  // Android's stock browser of old also says «Version/… Safari»; it is not Safari.
  { name: 'Android Browser', match: /Android.*Version\/\d+.*\bSafari\// },
  { name: 'Safari', match: /Version\/(\d+).*\bSafari\// },
];

const browserOf = (ua: string): string | undefined => {
  for (const rule of BROWSERS) {
    const found = rule.match.exec(ua);
    if (found === null) continue;
    const version =
      found[1] ?? (rule.version === undefined ? undefined : rule.version.exec(ua)?.[1]);
    return version === undefined ? rule.name : `${rule.name} ${version}`;
  }
  // An app added to the iPhone's home screen says neither «Safari» nor a version: the system is
  // the browser there.
  const ios = /\bOS (\d+)_\d/.exec(ua)?.[1];
  if (ios !== undefined && /iPhone|iPad|iPod/.test(ua)) return `iOS ${ios}`;
  return undefined;
};

// ── Whether the browser can do it ───────────────────────────────────────────

/**
 * This browser can ask the phone for a fingerprint at all. Some makers' browsers and most pages
 * opened inside another app cannot, so nothing on the card can work there: another browser on the
 * same phone can, unless the phone `isTooOld`. A «yes» is the browser's word only (OPPO's says so and
 * then fails at once), which is what `inMainBrowser` is for.
 */
export const canAskFingerprint = (): boolean =>
  typeof PublicKeyCredential === 'function' &&
  typeof currentNavigator()?.credentials?.create === 'function';

/** The first Android whose Chrome can ask for a fingerprint, and the last Chrome made for the one before. */
const FIRST_ANDROID = 7;
const LAST_CHROME_BEFORE = 106;

/**
 * No browser on this phone can ask for a fingerprint, so there is no other one to send the person to.
 * Read only where `canAskFingerprint` says no. Chrome names the real Android up to version 109, so
 * always on a phone this old. Asking for the desktop site it names no Android at all: there a Chrome
 * no later than the last one made for such a phone is the sign, as the same Chrome on Android 7 can ask.
 */
export const isTooOld = (given?: PhoneProbe): boolean => {
  const probe = given ?? currentProbe();
  const ua = probe?.userAgent ?? '';
  const android = /\bAndroid (\d+)/.exec(ua)?.[1];
  if (android !== undefined) return Number(android) < FIRST_ANDROID;
  const chrome = /^Chrome (\d+)$/.exec(browserOf(ua) ?? '')?.[1];
  return (
    chrome !== undefined &&
    Number(chrome) <= LAST_CHROME_BEFORE &&
    desktopSitePhone(probe) === 'android'
  );
};

/**
 * This is a browser the system is known to work in: Chrome, or Safari, which an iPhone's home-screen
 * app is too. From any other, a fingerprint that failed may be the browser's doing, and the person is
 * told which browser to open instead. The home-screen app names the system alone («iOS 17»), as does
 * a page inside another app: `standalone` tells them apart.
 */
export const inMainBrowser = (given?: PhoneProbe): boolean => {
  const probe = given ?? currentProbe();
  const browser = browserOf(probe?.userAgent ?? '') ?? '';
  return (
    /^(?:Chrome|Safari)\b/.test(browser) ||
    (browser.startsWith('iOS ') && probe?.standalone === true)
  );
};

const deviceOf = (
  ua: string,
  model: string | undefined,
  desktopSite: 'ios' | 'android' | null,
): string => {
  if (/iPhone/.test(ua) || desktopSite === 'ios') return 'iPhone';
  if (/iPod/.test(ua)) return 'iPod';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua) || desktopSite === 'android') {
    const named = cleanModel(model) ?? cleanModel(modelFromUserAgent(ua));
    return named === undefined ? 'Android' : withMaker(named);
  }
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Unknown device';
};

const platformOf = (ua: string): DevicePlatform => {
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'other';
};

/** Whose settings the person is told to open: an iPhone's, or an Android phone's. */
export type PhoneSystem = Exclude<DevicePlatform, 'other'>;

/** An iPhone asking for the desktop site says «Macintosh», and is an iPhone all the same. */
export const phoneSystem = (given?: PhoneProbe): PhoneSystem => {
  const probe = given ?? currentProbe();
  const system = desktopSitePhone(probe) ?? platformOf(probe?.userAgent ?? '');
  return system === 'ios' ? 'ios' : 'android';
};

/**
 * The label and platform a user-agent string (and the client hints' model, when known) give.
 * `desktopSite` is the phone behind a user agent that names a computer (`desktopSitePhone`).
 */
export const describeUserAgent = (
  ua: string,
  model?: string,
  desktopSite: 'ios' | 'android' | null = null,
): DeviceDescription => {
  const browser = browserOf(ua);
  const device = deviceOf(ua, model, desktopSite);
  const label = browser === undefined ? device : `${device} · ${browser}`;
  return { label: label.slice(0, LABEL_MAX), platform: desktopSite ?? platformOf(ua) };
};

/** This device, described. Never throws: without client hints, the user-agent string is enough. */
export const describeThisDevice = async (): Promise<DeviceDescription> => {
  const nav = currentNavigator();
  const ua = nav?.userAgent ?? '';
  let model: string | undefined;
  try {
    const hints = nav?.userAgentData;
    if (typeof hints?.getHighEntropyValues === 'function') {
      const values = await hints.getHighEntropyValues(['model']);
      if (typeof values.model === 'string' && values.model.trim() !== '') model = values.model;
    }
  } catch {
    // The hints were refused (a permissions policy): the user-agent string answers alone.
  }
  return describeUserAgent(ua, model, desktopSitePhone());
};
