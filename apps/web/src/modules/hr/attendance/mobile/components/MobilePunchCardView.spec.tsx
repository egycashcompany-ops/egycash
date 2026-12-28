// What the attendance card SAYS in each of its main states.
//
// Rendered statically, the way the welcome page's own spec renders it: the decision is pinned in
// `punch-card-view.spec.ts`; this file pins the words, the times and the one button that may be
// pressed — the punch lives only when the location is good.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type Locale,
  type MeDto,
  MOBILE_PUNCH_REFUSALS,
  type MyEmployeeSummaryDto,
  type MyPunchDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../../../store/localeSlice';
import { authSlice } from '../../../../../store/authSlice';
import { uiSlice } from '../../../../../store/uiSlice';
import { translate } from '../../../../../platform/localization/i18n';
import { PLURAL_FORMS } from '../../../../../shared/lib/plural';
import { NavPrefsProvider } from '../../../../../platform/navigation/NavPrefs';
import { WelcomePage } from '../../../../../platform/home/WelcomePage';
import { MY_SUMMARY_KEY } from '../../../../../platform/home/home-api';
import { MobilePunchCardView } from './MobilePunchCardView';
import { type PhoneSystem } from '../lib/this-device';
import { type PunchCardView, type PunchDay } from './punch-card-view';

const DAY: PunchDay = {
  workDate: '2026-11-29',
  shift: { name: 'وردية الصباح', startTime: '09:00', endTime: '17:00', crossesMidnight: false },
  checkIn: null,
  checkOut: null,
  next: 'in',
};

const FROM_PHONE: MyPunchDto = {
  at: '2026-11-29T06:42:00Z',
  origin: 'mobile',
  areaName: 'المقر الرئيسي',
  direction: 'in',
};
const FROM_DEVICE: MyPunchDto = {
  at: '2026-11-29T15:05:00Z',
  origin: 'device',
  areaName: null,
  direction: 'out',
};

const noop = (): void => undefined;

const render = (
  view: PunchCardView,
  locale: Locale = 'ar',
  offline = false,
  phone: PhoneSystem = 'android',
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: null, status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <MobilePunchCardView
        view={view}
        onRegister={noop}
        onConfirm={noop}
        onPunch={noop}
        onAllowLocation={noop}
        onRetryLocation={noop}
        onRetryLoad={noop}
        offline={offline}
        phone={phone}
      />
    </Provider>,
  );
};

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

/** The big button's opening tag — to read whether it may be pressed. */
const primaryButton = (html: string): string => {
  const tag = /<button[^>]*data-primary-action="true"[^>]*>/.exec(html)?.[0];
  if (tag === undefined) throw new Error('no primary action on the card');
  return tag;
};

/** The location box's opening tag — its colours. */
const locationBox = (html: string): string => {
  const tag = /<div[^>]*data-location="[^>]*>/.exec(html)?.[0];
  if (tag === undefined) throw new Error('no location box on the card');
  return tag;
};

const readyView = (
  over: Partial<Extract<PunchCardView, { state: 'ready' }>> = {},
): PunchCardView => ({
  state: 'ready',
  ...DAY,
  kind: 'in',
  location: { state: 'ok', meters: 12 },
  place: null,
  opensAt: null,
  opensFor: null,
  minPunchGapMinutes: 10,
  canPunch: true,
  canRetryLocation: false,
  busy: null,
  problem: null,
  ...over,
});

const otherPhone = (
  over: Partial<Extract<PunchCardView, { state: 'otherPhone' }>> = {},
): PunchCardView => ({
  state: 'otherPhone',
  ...DAY,
  registeredLabel: 'Samsung SM-A546E · Chrome 131',
  busy: null,
  problem: null,
  ...over,
});

describe('every state: the title, the server’s date and the shift', () => {
  it('names the card, the work date and the shift with its times left to right', () => {
    const html = render(readyView());
    expect(html).toContain(ar('attendance.mobile.title'));
    expect(html).toContain('الأحد، 29 نوفمبر 2026');
    expect(html).toContain('<bdi class="font-medium">وردية الصباح</bdi>');
    expect(html).toMatch(/<span dir="ltr"[^>]*>09:00–17:00<\/span>/);
  });

  it('says when a night shift ends the next day', () => {
    const html = render(
      readyView({
        shift: { name: 'وردية الليل', startTime: '22:00', endTime: '06:00', crossesMidnight: true },
      }),
    );
    expect(html).toContain(ar('attendance.mobile.shiftNextDay'));
  });

  it('leaves the shift line out when the person has no shift', () => {
    expect(render(readyView({ shift: null }))).not.toContain('09:00–17:00');
  });

  it('shows a pattern’s hours under «مواعيد العمل», naming no shift', () => {
    // The department's working hours or the branch's default pattern: real hours, no shift
    // document behind them, so `name` is null and the card must not print an empty name.
    const html = render(
      readyView({
        shift: { name: null, startTime: '08:00', endTime: '16:00', crossesMidnight: false },
      }),
    );
    expect(html).toContain(ar('attendance.mobile.workingHours'));
    expect(html).toMatch(/<span dir="ltr"[^>]*>08:00–16:00<\/span>/);
    expect(html).not.toContain('<bdi class="font-medium">');
    // A named shift keeps its own name, and never the generic words.
    expect(render(readyView())).not.toContain(ar('attendance.mobile.workingHours'));
  });
});

describe('ready — the punch', () => {
  it('offers the check-in, live, once the location is good', () => {
    const html = render(readyView());
    expect(html).toContain('data-punch-card="ready"');
    expect(html).toContain(ar('attendance.mobile.punch.in'));
    expect(html).toContain(ar('attendance.mobile.location.ok', { meters: '12' }));
    expect(primaryButton(html)).not.toContain('disabled=""');
  });

  it('says which area the person is inside, in green, with how precise that is', () => {
    const html = render(readyView({ place: { state: 'inside', area: 'المقر الرئيسي' } }));
    expect(html).toContain('data-place="inside"');
    expect(html).toContain(
      ar('attendance.mobile.place.inside', { area: '\u2068المقر الرئيسي\u2069' }),
    );
    expect(html).toContain(ar('attendance.mobile.location.ok', { meters: '12' }));
    expect(locationBox(html)).toContain('emerald');
    expect(primaryButton(html)).not.toContain('aria-describedby');
  });

  it('says how far outside, what to do, and keeps the button for HR to see the attempt', () => {
    const place = {
      state: 'outside',
      area: 'فرع المعادي',
      meters: 337,
      mayBeInside: false,
    } as const;
    const html = render(readyView({ place }));
    expect(html).toContain('data-place="outside"');
    // To the ten: a phone does not know its place to the metre.
    expect(html).toContain(
      'أنت خارج مناطق الحضور، على بعد 340 م تقريبًا من \u2068فرع المعادي\u2069',
    );
    expect(html).toContain(ar('attendance.mobile.place.closer'));
    expect(locationBox(html)).toContain('amber');
    expect(locationBox(html)).not.toContain('emerald');
    expect(primaryButton(html)).not.toContain('disabled=""');
    expect(primaryButton(html)).toContain('aria-describedby');
    expect(render(readyView({ place }), 'en')).toContain(
      'about 340 m from \u2068فرع المعادي\u2069',
    );
  });

  it('writes a short distance as it is, and a long one in kilometres', () => {
    const at = (meters: number): string =>
      render(readyView({ place: { state: 'outside', area: 'المقر', meters, mayBeInside: false } }));
    expect(at(37)).toContain('37 م');
    expect(at(4_812)).toContain('4.8 كم');
  });

  it('tells a person whose phone may be wrong to wait, not to walk', () => {
    const html = render(
      readyView({
        location: { state: 'ok', meters: 80 },
        place: { state: 'outside', area: 'المقر', meters: 60, mayBeInside: true },
      }),
    );
    expect(html).toContain(ar('attendance.mobile.place.settle', { meters: '80' }));
    expect(html).not.toContain(ar('attendance.mobile.place.closer'));
  });

  it('sends a person to HR when no area is active: there is nowhere to walk to', () => {
    const html = render(readyView({ place: { state: 'noArea' } }));
    expect(html).toContain(ar('attendance.mobile.place.noArea'));
    expect(html).not.toContain('data-place-hint');
  });

  it('is not green over a position nobody has measured against the areas yet', () => {
    const html = render(readyView());
    expect(html).toContain(ar('attendance.mobile.location.ok', { meters: '12' }));
    expect(html).not.toContain('data-place=');
    expect(locationBox(html)).not.toContain('emerald');
    expect(primaryButton(html)).not.toContain('disabled=""');
  });

  it('holds the button while the position is being found', () => {
    const html = render(readyView({ location: { state: 'locating' }, canPunch: false }));
    expect(html).toContain(ar('attendance.mobile.location.locating'));
    expect(primaryButton(html)).toContain('disabled=""');
  });

  it('asks for the location with its own button', () => {
    const html = render(readyView({ location: { state: 'needsPermission' }, canPunch: false }));
    expect(html).toContain(ar('attendance.mobile.location.allow'));
    expect(primaryButton(html)).toContain('disabled=""');
  });

  it('says how to allow a blocked location, and offers to try again', () => {
    const html = render(
      readyView({ location: { state: 'denied' }, canPunch: false, canRetryLocation: true }),
    );
    expect(html).toContain('data-location="denied"');
    expect(html).toContain(ar('attendance.mobile.location.denied'));
    expect(html).toContain(ar('attendance.mobile.location.retry'));
    expect(primaryButton(html)).toContain('disabled=""');
  });

  it('says to turn the GPS on, and to turn precise location on', () => {
    expect(
      render(
        readyView({ location: { state: 'unavailable' }, canPunch: false, canRetryLocation: true }),
      ),
    ).toContain(ar('attendance.mobile.location.unavailable'));
    expect(
      render(readyView({ location: { state: 'imprecise', meters: 1500 }, canPunch: false })),
    ).toContain(ar('attendance.mobile.location.imprecise', { meters: '1,500' }));
  });

  describe('the way to a location that can be used', () => {
    const blocked = readyView({
      location: { state: 'denied' },
      canPunch: false,
      canRetryLocation: true,
    });
    const rough = readyView({ location: { state: 'imprecise', meters: 2000 }, canPunch: false });
    const steps = (html: string): string[] =>
      [...(/<ol[^>]*>(.*)<\/ol>/.exec(html)?.[1] ?? '').matchAll(/<li>(.*?)<\/li>/g)].map(
        (match) => match[1] ?? '',
      );
    const said = (locale: Locale, keys: readonly string[]): string[] =>
      keys.map((key) =>
        // As React writes it into the page.
        translate(locale, `attendance.mobile.${key}`).replaceAll('&', '&amp;'),
      );
    const kinds = [
      {
        kind: 'allow',
        view: blocked,
        android: [
          'allow.android.site',
          'allow.android.choose',
          'allow.android.phone',
          'allow.reopen',
        ],
        ios: ['allow.ios.services', 'allow.ios.browser', 'allow.ios.safari', 'allow.reopen'],
      },
      {
        kind: 'precise',
        view: rough,
        android: [
          'precise.android.appInfo',
          'precise.android.permission',
          'precise.android.site',
          'precise.reopen',
        ],
        ios: [
          'precise.ios.services',
          'precise.ios.browser',
          'precise.ios.turnOn',
          'precise.reopen',
        ],
      },
    ] as const;

    describe.each(kinds)('$kind', ({ kind, view, ...byPhone }) => {
      it.each([
        ['android', 'ar'],
        ['android', 'en'],
        ['ios', 'ar'],
        ['ios', 'en'],
      ] as const)('names the phone’s own settings — %s, %s', (phone, locale) => {
        const html = render(view, locale, false, phone);
        expect(html).toContain(`data-location-steps="${kind}"`);
        expect(html).toContain(`data-phone="${phone}"`);
        expect(steps(html)).toEqual(said(locale, byPhone[phone]));
        // `translate` hands a missing key back, so the lists above would agree with a raw key.
        expect(html).not.toContain(`attendance.mobile.${kind}.`);
        expect(html).toContain(translate(locale, `attendance.mobile.${kind}.still`));
      });

      it('waits behind its question: the card stays short until somebody asks', () => {
        const html = render(view);
        expect(html).toContain(ar(`attendance.mobile.${kind}.show`));
        expect(html).toContain('<details');
        expect(html).not.toMatch(/<details[^>]* open/);
      });
    });

    it('is offered above the button that tries again', () => {
      const html = render(blocked);
      expect(html.indexOf('data-location-steps')).toBeLessThan(
        html.indexOf(ar('attendance.mobile.location.retry')),
      );
    });

    it('is said only when the location is blocked or too rough', () => {
      for (const state of ['needsPermission', 'locating', 'unavailable'] as const) {
        expect(render(readyView({ location: { state }, canPunch: false }))).not.toContain(
          'data-location-steps',
        );
      }
      expect(render(readyView())).not.toContain('data-location-steps');
    });
  });

  it('offers the check-out with the check-in already counted under it, and where it came from', () => {
    const html = render(
      readyView({ kind: 'out', checkIn: { ...FROM_DEVICE, at: '2026-11-29T06:42:00Z' } }),
    );
    expect(html).toContain(ar('attendance.mobile.punch.out'));
    expect(html).toContain('data-counted-in="true"');
    expect(html).toContain(ar('attendance.mobile.checkedInAt', { time: '08:42' }));
    expect(html).toContain(ar('attendance.mobile.origin.device'));
  });

  it('says from when a check-out can be made, right after the check-in', () => {
    const html = render(
      readyView({
        kind: 'out',
        checkIn: FROM_PHONE,
        opensAt: '2026-11-29T06:52:00.000Z',
        opensFor: 'checkOut',
        minPunchGapMinutes: 10,
        canPunch: false,
      }),
    );
    expect(html).toContain('data-opens-at="2026-11-29T06:52:00.000Z"');
    expect(html).toContain('data-opens-for="checkOut"');
    expect(html).toContain(
      ar('attendance.mobile.punch.outOpensAt.few', { time: '08:52', minutes: 10 }),
    );
    expect(primaryButton(html)).toContain('disabled=""');
    // Not said once nothing holds the punch back.
    expect(render(readyView({ kind: 'out', checkIn: FROM_PHONE }))).not.toContain('data-opens-at');
  });

  it('says from when the day’s punches open, before its window does', () => {
    // The first night of a 22:00 shift, at noon: no day can count a punch before 16:00, and the
    // server would write none. The words are the day's, not the re-tap gap's.
    const html = render(
      readyView({ opensAt: '2026-11-29T14:00:00.000Z', opensFor: 'day', canPunch: false }),
    );
    expect(html).toContain('data-opens-for="day"');
    expect(html).toContain(ar('attendance.mobile.punch.dayOpensAt', { time: '16:00' }));
    expect(html).not.toContain('من الحضور بصمةً واحدة');
    expect(primaryButton(html)).toContain('disabled=""');
  });

  it('says from when, measured from a later scan the punch would be folded into', () => {
    // A reader's «انصراف» pressed on arrival at 08:50: the check-in waits until 09:00, and the
    // words name the last scan, not the check-in.
    const html = render(
      readyView({
        opensAt: '2026-11-29T07:00:00.000Z',
        opensFor: 'retap',
        minPunchGapMinutes: 10,
        canPunch: false,
      }),
    );
    expect(html).toContain('data-opens-for="retap"');
    expect(html).toContain(
      ar('attendance.mobile.punch.retapOpensAt.few', { time: '09:00', minutes: 10 }),
    );
    expect(html).not.toContain('من الحضور بصمةً واحدة');
    expect(primaryButton(html)).toContain('disabled=""');
  });

  it('ties a held button to the words that say why, for a screen reader', () => {
    const held = render(
      readyView({ opensAt: '2026-11-29T14:00:00.000Z', opensFor: 'day', canPunch: false }),
    );
    const describedBy = /aria-describedby="([^"]+)"/.exec(primaryButton(held))?.[1];
    expect(describedBy).toBeDefined();
    expect(held).toContain(`id="${String(describedBy)}" role="status"`);
    // The location, when that is what holds it.
    const locating = render(readyView({ location: { state: 'locating' }, canPunch: false }));
    const locationId = /aria-describedby="([^"]+)"/.exec(primaryButton(locating))?.[1];
    expect(locating).toContain(
      `<span id="${String(locationId)}">${ar('attendance.mobile.location.locating')}`,
    );
    // A live button needs no explanation.
    expect(primaryButton(render(readyView()))).not.toContain('aria-describedby');
  });

  it('offers the check-out over a departure that is only the last scan', () => {
    // The reader's 08:40 and a lunch-break code at 13:00: the day row's departure until somebody
    // checks out, not a check-out. The phone asks for the check-out, under the counted check-in.
    const html = render(
      readyView({
        kind: 'out',
        checkIn: { ...FROM_DEVICE, at: '2026-11-29T06:40:00Z', direction: 'in' },
        checkOut: { ...FROM_DEVICE, at: '2026-11-29T11:00:00Z', direction: 'unknown' },
      }),
    );
    expect(html).toContain(ar('attendance.mobile.punch.out'));
    expect(html).toContain(ar('attendance.mobile.checkedInAt', { time: '08:40' }));
    expect(primaryButton(html)).not.toContain('disabled=""');
  });

  it('counts the organization’s gap in Arabic’s own forms', () => {
    // The gap is a setting, so the sentence meets any count: «10 دقيقة» would be wrong Arabic.
    const said = (minutes: number): string =>
      render(
        readyView({
          kind: 'out',
          checkIn: FROM_PHONE,
          opensAt: '2026-11-29T06:52:00.000Z',
          minPunchGapMinutes: minutes,
          canPunch: false,
        }),
      );
    expect(said(1)).toContain('خلال دقيقة من الحضور');
    expect(said(2)).toContain('خلال دقيقتين من الحضور');
    expect(said(10)).toContain('خلال 10 دقائق من الحضور');
    expect(said(15)).toContain('خلال 15 دقيقة من الحضور');
    expect(said(120)).toContain('خلال 120 دقيقة من الحضور');
  });

  it('says what is happening while the fingerprint is checked', () => {
    const html = render(readyView({ busy: 'verifying', canPunch: false }));
    expect(html).toContain(ar('attendance.mobile.busy.verifying'));
    expect(html).toContain(ar('attendance.mobile.busy.verifyingHint'));
    expect(primaryButton(html)).toContain('aria-busy="true"');
  });

  it('shows a refusal in plain words, above the button — the distance is the location’s to say', () => {
    const html = render(readyView({ problem: { kind: 'refusal', reason: 'outsideAreas' } }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-refusal="outsideAreas"');
    expect(html).toContain(ar('attendance.mobile.refusal.outsideAreas'));
    expect(html.indexOf('role="alert"')).toBeLessThan(html.indexOf('data-primary-action'));
  });

  it('has words for every refusal', () => {
    for (const reason of MOBILE_PUNCH_REFUSALS) {
      const html = render(readyView({ problem: { kind: 'refusal', reason } }));
      expect(html).toContain(ar(`attendance.mobile.refusal.${reason}`));
    }
  });

  it('speaks English with Western digits', () => {
    const html = render(readyView({ kind: 'out', checkIn: FROM_PHONE }), 'en');
    expect(html).toContain(translate('en', 'attendance.mobile.punch.out'));
    expect(html).toContain('Sunday, 29 November 2026');
    expect(html).toContain(translate('en', 'attendance.mobile.checkedInAt', { time: '08:42' }));
  });
});

describe('the phone binding', () => {
  it('explains the one-time registration, with its button', () => {
    const html = render({ state: 'unregistered', ...DAY, busy: null, problem: null });
    expect(html).toContain(ar('attendance.mobile.register.title'));
    expect(html).toContain(ar('attendance.mobile.register.body'));
    expect(html).toContain(ar('attendance.mobile.register.action'));
    expect(primaryButton(html)).not.toContain('disabled=""');
  });

  it('promises no code and no wait for HR: the phone is the person’s at once', () => {
    expect(ar('attendance.mobile.register.body')).not.toMatch(/رمز|الموارد البشرية|اعتماد/);
    expect(translate('en', 'attendance.mobile.register.body')).not.toMatch(
      /\bcode\b|\bHR\b|Human Resources|approv/i,
    );
  });

  it('a browser without the key: names the registered phone and lets it confirm itself', () => {
    const html = render(otherPhone());
    expect(html).toContain('data-punch-card="otherPhone"');
    expect(html).toContain(ar('attendance.mobile.otherPhone.title'));
    expect(html).toMatch(/<bdi dir="ltr"[^>]*>Samsung SM-A546E · Chrome 131<\/bdi>/);
    // The registered phone in another browser: one button, and its fingerprint answers.
    expect(html).toContain(ar('attendance.mobile.otherPhone.body'));
    expect(html).toContain(ar('attendance.mobile.otherPhone.action'));
    expect(primaryButton(html)).not.toContain('disabled=""');
    // Changing the registered phone is HR's: they remove it, then this card offers to register.
    expect(html).toContain(ar('attendance.mobile.otherPhone.changed'));
    expect(html.match(/<button/g)).toHaveLength(1);
  });

  it('never says the phone is not the person’s: the browser cannot know that', () => {
    expect(ar('attendance.mobile.otherPhone.title')).not.toContain('غير مسجّل');
    expect(translate('en', 'attendance.mobile.otherPhone.title')).not.toMatch(/not registered/i);
  });

  it('while the phone confirms itself: the button waits, and says what to do', () => {
    for (const busy of ['preparing', 'confirming'] as const) {
      const html = render(otherPhone({ busy }));
      expect(html).toContain(ar(`attendance.mobile.busy.${busy}`));
      expect(primaryButton(html)).toContain('disabled=""');
    }
    expect(render(otherPhone({ busy: 'confirming' }))).toContain(
      ar('attendance.mobile.busy.registeringHint'),
    );
  });

  it('a phone that did not confirm is told what to do next, and may try again', () => {
    const text = ar('attendance.mobile.otherPhone.notConfirmed');
    const html = render(otherPhone({ problem: { kind: 'message', text } }));
    expect(html).toContain('role="alert"');
    expect(html).toContain(text);
    expect(primaryButton(html)).not.toContain('disabled=""');
  });

  it('still shows what was punched today beside the other phone’s note', () => {
    const html = render(otherPhone({ checkIn: FROM_DEVICE }));
    expect(html).toContain('data-punch-day="true"');
    expect(html).toContain('17:05');
  });

  it('a browser that cannot ask for a fingerprint: says which to open, and offers no button', () => {
    for (const [phone, browser] of [
      ['android', 'Chrome'],
      ['ios', 'Safari'],
    ] as const) {
      for (const locale of ['ar', 'en'] as const) {
        const html = render(
          { state: 'otherBrowser', ...DAY, registeredLabel: null },
          locale,
          false,
          phone,
        );
        expect(html).toContain('data-punch-card="otherBrowser"');
        expect(html).toContain(translate(locale, 'attendance.mobile.otherBrowser.title'));
        expect(html).toContain(translate(locale, `attendance.mobile.otherBrowser.${phone}`));
        expect(html).toContain(browser);
        expect(html).not.toContain('<button');
        expect(html).not.toContain('data-registered-phone');
      }
    }
  });

  it('a phone too old for any browser: sends the person to the fingerprint device, not to Chrome', () => {
    for (const locale of ['ar', 'en'] as const) {
      const html = render(
        { state: 'oldPhone', ...DAY, checkIn: FROM_DEVICE, registeredLabel: null },
        locale,
      );
      expect(html).toContain('data-punch-card="oldPhone"');
      expect(html).toContain(translate(locale, 'attendance.mobile.oldPhone.title'));
      expect(html).toContain(translate(locale, 'attendance.mobile.oldPhone.body'));
      expect(html).toContain('17:05');
      expect(html).not.toContain('Chrome');
      expect(html).not.toContain('<button');
    }
  });

  it('there too, names the registered phone and what was punched today', () => {
    const html = render({
      state: 'otherBrowser',
      ...DAY,
      checkIn: FROM_DEVICE,
      registeredLabel: 'Samsung SM-A546E · Chrome 131',
    });
    expect(html).toMatch(/<bdi dir="ltr"[^>]*>Samsung SM-A546E · Chrome 131<\/bdi>/);
    expect(html).toContain('17:05');
  });

  it('after a fingerprint that failed elsewhere than Chrome or Safari, names the one to open', () => {
    expect(ar('attendance.mobile.tryBrowser.android')).toContain('Chrome');
    expect(ar('attendance.mobile.tryBrowser.ios')).toContain('Safari');
    // The card says it instead of the plain words, for a registration and a confirmation alike.
    const card = readFileSync(
      fileURLToPath(new URL('./MobilePunchCard.tsx', import.meta.url)),
      'utf8',
    );
    expect(card).toMatch(
      /if \(inMainBrowser\(\)\) fail\(result\.error\);\s*else tryMainBrowser\(\);/,
    );
    expect(card).toMatch(/result\.outcome === 'notConfirmed' && !inMainBrowser\(\)/);
  });

  it('says the phone is being registered while it is', () => {
    const html = render({ state: 'unregistered', ...DAY, busy: 'registering', problem: null });
    expect(html).toContain(ar('attendance.mobile.busy.registering'));
    expect(primaryButton(html)).toContain('disabled=""');
  });
});

describe('the day, read-only', () => {
  it('on a computer: today’s counted punches, and that a punch is made from the phone', () => {
    const html = render({
      state: 'desktop',
      ...DAY,
      checkIn: FROM_PHONE,
      device: 'active',
      registeredLabel: 'Samsung SM-A546E · Chrome 131',
    });
    expect(html).toContain(ar('attendance.mobile.desktop.only'));
    expect(html).toContain('08:42');
    // The area is the company's own name: isolated, so it keeps its order in either language.
    expect(html).toContain(`${ar('attendance.mobile.origin.mobile')} · <bdi>المقر الرئيسي</bdi>`);
    expect(html).toContain(ar('attendance.mobile.notYet'));
    expect(html).not.toContain('data-primary-action');
  });

  it('on a computer: a departure that is only the last scan says so under its time', () => {
    // The day row reports 13:00 as the departure until somebody checks out; read bare, «الانصراف
    // 13:00» would say the day was closed while the phone is still asking for the check-out.
    const html = render({
      state: 'desktop',
      ...DAY,
      checkIn: { ...FROM_DEVICE, at: '2026-11-29T06:40:00Z', direction: 'in' },
      checkOut: { ...FROM_DEVICE, at: '2026-11-29T11:00:00Z', direction: 'unknown' },
      next: 'out',
      device: 'active',
      registeredLabel: 'Samsung SM-A546E · Chrome 131',
    });
    expect(html).toContain('13:00');
    expect(html).toContain('data-last-scan="true"');
    expect(html).toContain(ar('attendance.mobile.lastScanSoFar'));
  });

  it('a last scan the phone can no longer check out over is the day’s as it stands', () => {
    // The phone's one check-out is spent (folded into a reader scan synced after it): the card
    // offers nothing more, so «آخر بصمة حتى الآن» would promise a check-out it cannot make.
    const html = render({
      state: 'done',
      ...DAY,
      checkIn: FROM_PHONE,
      checkOut: { ...FROM_DEVICE, at: '2026-11-29T14:58:00Z', direction: 'unknown' },
      next: null,
    });
    expect(html).toContain('16:58');
    expect(html).not.toContain('data-last-scan');
  });

  it('on a computer, before any phone is registered: register it from the phone', () => {
    const html = render({
      state: 'desktop',
      ...DAY,
      device: 'none',
      registeredLabel: null,
    });
    expect(html).toContain(ar('attendance.mobile.desktop.none'));
    expect(html).not.toContain('data-registered-phone');
    expect(translate('ar', 'attendance.mobile.desktop.none')).not.toMatch(/الموارد البشرية|اعتماد/);
  });

  it('done: both times, each with where it came from', () => {
    const html = render({
      state: 'done',
      ...DAY,
      checkIn: FROM_PHONE,
      checkOut: FROM_DEVICE,
      next: null,
    });
    expect(html).toContain(ar('attendance.mobile.done'));
    // The card may speak for yesterday (a night with its check-out, until today's window opens):
    // the words say «this day», never «today».
    expect(ar('attendance.mobile.done')).toContain('لهذا اليوم');
    expect(translate('en', 'attendance.mobile.done')).not.toMatch(/\btoday\b/i);
    expect(html).toContain('08:42');
    expect(html).toContain('17:05');
    expect(html).toContain(ar('attendance.mobile.origin.device'));
    expect(html).not.toContain('data-primary-action');
    // A real check-out is not a «last scan».
    expect(html).not.toContain('data-last-scan');
  });
});

describe('the keys the card builds from a value', () => {
  // A key built from a value — `attendance.mobile.refusal.<reason>` — is invisible to the module's
  // literal-key scan (attendance-i18n.spec), and `translate` falls back to the key: a missing label
  // would ship as `attendance.mobile.refusal.outsideAreas`. So they are listed from the values.
  const built = [
    ...MOBILE_PUNCH_REFUSALS.map((reason) => `attendance.mobile.refusal.${reason}`),
    ...['mobile', 'device', 'correction', 'manual'].map((o) => `attendance.mobile.origin.${o}`),
    ...['registering', 'confirming', 'preparing', 'verifying'].map(
      (busy) => `attendance.mobile.busy.${busy}`,
    ),
    ...['needsPermission', 'locating', 'denied', 'unavailable'].map(
      (state) => `attendance.mobile.location.${state}`,
    ),
    ...['notConfirmed', 'noStorage'].map((outcome) => `attendance.mobile.otherPhone.${outcome}`),
    ...['android', 'ios'].flatMap((phone) => [
      `attendance.mobile.otherBrowser.${phone}`,
      `attendance.mobile.tryBrowser.${phone}`,
    ]),
    ...['otherBrowser', 'oldPhone'].map((state) => `attendance.mobile.${state}.title`),
    ...['in', 'out', 'registered'].map((kind) => `attendance.mobile.toast.${kind}`),
    // `pluralKey` builds these from the organization's gap.
    ...PLURAL_FORMS.map((form) => `attendance.mobile.punch.outOpensAt.${form}`),
    ...PLURAL_FORMS.map((form) => `attendance.mobile.punch.retapOpensAt.${form}`),
  ];

  for (const locale of ['ar', 'en'] as const) {
    it(`resolves every one of them — ${locale}`, () => {
      expect(built.filter((key) => translate(locale, key) === key)).toEqual([]);
    });
  }

  it('says each one in Arabic, not in English', () => {
    expect(built.filter((key) => translate('ar', key) === translate('en', key))).toEqual([]);
  });
});

describe('waiting and failing', () => {
  it('holds its place while the day loads', () => {
    expect(render({ state: 'loading' })).toContain(ar('common.loading'));
  });

  it('says the day could not be read, with a retry', () => {
    expect(render({ state: 'error', error: new Error('down') })).toContain(ar('common.retry'));
  });
});

// Offline-mode design §3.10: a check-in takes its time from the server, so it is never made without
// one and never queued for later. The card says why, and offers no punch.
describe('not online — the check-in needs the server', () => {
  const note = (html: string): string | undefined =>
    /<div[^>]*data-punch-offline="true"[^>]*>/.exec(html)?.[0];

  /** The card's punch button, if it draws one at all. */
  const punchButton = (html: string): string | undefined =>
    /<button[^>]*data-primary-action="true"[^>]*>/.exec(html)?.[0];

  it('says why in place of the punch button, in either language', () => {
    for (const locale of ['ar', 'en'] as const) {
      const html = render(readyView(), locale, true);
      expect(html).toContain(translate(locale, 'platform.offline.punch'));
      expect(note(html) ?? '').toContain('role="status"');
      // No button at all, not a greyed one: nothing to tap, nothing to wonder about.
      expect(punchButton(html)).toBeUndefined();
      expect(html).not.toContain('<button');
    }
  });

  it('offers no check-out either', () => {
    const html = render(readyView({ kind: 'out', checkIn: FROM_PHONE }), 'ar', true);
    expect(html).toContain(ar('platform.offline.punch'));
    expect(punchButton(html)).toBeUndefined();
    expect(html).not.toContain('<button');
  });

  it('says why instead of a spinner that never ends, or an error, when nothing was read yet', () => {
    const loading = render({ state: 'loading' }, 'ar', true);
    expect(loading).toContain(ar('platform.offline.punch'));
    expect(loading).not.toContain(ar('common.loading'));
    const failed = render({ state: 'error', error: new TypeError('Failed to fetch') }, 'ar', true);
    expect(failed).toContain(ar('platform.offline.punch'));
    expect(failed).not.toContain(ar('common.retry'));
  });

  it('adds nothing where no punch was on offer', () => {
    const done = render(
      { state: 'done', ...DAY, checkIn: FROM_PHONE, checkOut: FROM_DEVICE, next: null },
      'ar',
      true,
    );
    expect(note(done)).toBeUndefined();
  });

  it('says nothing of it while online', () => {
    for (const view of [readyView(), { state: 'loading' } as const]) {
      expect(note(render(view))).toBeUndefined();
    }
    expect(primaryButton(render(readyView()))).not.toContain('disabled=""');
  });
});

// S4 (§3.10): not online, what can be done instead of the check-in is offered — a correction
// request, whose dialog may queue it on the phone — while the check-in itself stays refused.
describe('not online — the correction request instead (`punchRegularize`)', () => {
  const offering = (view: PunchCardView, locale: Locale = 'ar'): string => {
    const store = configureStore({
      reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
      preloadedState: {
        locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
        auth: { me: null, status: 'signedIn' as const },
        ui: { theme: 'light' as const, sidebarOpen: false },
      },
    });
    return renderToStaticMarkup(
      <Provider store={store}>
        <MobilePunchCardView
          view={view}
          onRegister={noop}
          onConfirm={noop}
          onPunch={noop}
          onAllowLocation={noop}
          onRetryLocation={noop}
          onRetryLoad={noop}
          offline
          phone="android"
          onRegularize={noop}
        />
      </Provider>,
    );
  };
  const action = (html: string): string | undefined =>
    /<button[^>]*data-punch-regularize="true"[^>]*>[^<]*<\/button>/.exec(html)?.[0];

  it('offers it under the reason, in either language, and still no check-in', () => {
    for (const locale of ['ar', 'en'] as const) {
      const html = offering(readyView(), locale);
      expect(html).toContain(translate(locale, 'platform.offline.punch'));
      expect(action(html)).toContain(translate(locale, 'platform.offline.punchRegularize'));
      expect(html).not.toContain('data-primary-action="true"');
    }
  });

  it('offers it when nothing was read yet too', () => {
    expect(action(offering({ state: 'loading' }))).toBeDefined();
    expect(
      action(offering({ state: 'error', error: new TypeError('Failed to fetch') })),
    ).toBeDefined();
  });

  it('is the only button the card draws offline: its action is the dialog, never a punch', () => {
    const otherBrowser: PunchCardView = { state: 'otherBrowser', ...DAY, registeredLabel: null };
    const oldPhone: PunchCardView = { ...otherBrowser, state: 'oldPhone' };
    for (const view of [readyView(), otherPhone(), otherBrowser, oldPhone]) {
      const html = offering(view);
      expect(action(html)).toBeDefined();
      expect(html.match(/<button/g)).toHaveLength(1);
    }
  });

  it('is not offered where the card is not given it, nor online', () => {
    expect(render(readyView(), 'ar', true)).not.toContain('data-punch-regularize');
    expect(
      renderToStaticMarkup(
        <Provider
          store={configureStore({
            reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
          })}
        >
          <MobilePunchCardView
            view={readyView()}
            onRegister={noop}
            onConfirm={noop}
            onPunch={noop}
            onAllowLocation={noop}
            onRetryLocation={noop}
            onRetryLoad={noop}
            phone="android"
            onRegularize={noop}
          />
        </Provider>,
      ),
    ).not.toContain('data-punch-regularize');
  });

  it('is given by the card only where a filing could wait: a copy of this account on the phone', () => {
    // Without one, the dialog could not queue the filing, and with no network it would fail at
    // once: the card then offers nothing more than it did before S4 (`useFilingCanWait`).
    const card = readFileSync(
      fileURLToPath(new URL('./MobilePunchCard.tsx', import.meta.url)),
      'utf8',
    );
    expect(card).toMatch(/const filingCanWait = useFilingCanWait\(\);/);
    expect(card).toMatch(
      /onRegularize=\{\s*canRegularize && filingCanWait \? \(\) => setRegularizing\(shownDay\) : undefined\s*\}/,
    );
  });

  it('the words are the reviewed ones', () => {
    expect(translate('ar', 'platform.offline.punchRegularize')).toBe(
      'إذا فاتك التسجيل، يمكنك تقديم طلب تصحيح.',
    );
    expect(translate('en', 'platform.offline.punchRegularize')).toBe(
      'If you missed it, you can file a correction request.',
    );
  });
});

describe('on the welcome page — «فوق عيد ميلادك»', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const me = (employeeId: string | null): MeDto => ({
    id: 'u00000000000000000000001',
    email: 'ahmed@example.test',
    username: null,
    mustChangePassword: false,
    name: { firstName: { ar: 'أحمد', en: 'Ahmed' }, lastName: { ar: 'محمود', en: 'Mahmoud' } },
    locale: 'ar',
    navLayout: 'rail',
    theme: 'light',
    branchId: null,
    branchIds: [],
    employeeId,
    permissions: {},
    isPrivileged: false,
    flags: {},
    totpEnabled: false,
    external: null,
  });

  const summary: MyEmployeeSummaryDto = {
    employeeId: 'e1',
    code: '0100201',
    fullNameAr: 'أحمد محمود عبد الرحمن',
    fullNameEn: 'Ahmed Mahmoud Abdelrahman',
    birthDate: '1990-03-12',
    hasPhoto: false,
    photoFileId: null,
    jobTitle: null,
    department: null,
    branch: null,
    operatingBranch: null,
  };

  const page = (employeeId: string | null): string => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    });
    const store = configureStore({
      reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
      preloadedState: {
        locale: { locale: 'ar' as const, dir: 'rtl' as const },
        auth: { me: me(employeeId), status: 'signedIn' as const },
        ui: { theme: 'light' as const, sidebarOpen: false },
      },
    });
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
    });
    qc.setQueryData(['me', 'applications'], []);
    if (employeeId !== null) qc.setQueryData(MY_SUMMARY_KEY, summary);
    return renderToStaticMarkup(
      <Provider store={store}>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <NavPrefsProvider>
              <WelcomePage />
            </NavPrefsProvider>
          </MemoryRouter>
        </QueryClientProvider>
      </Provider>,
    );
  };

  it('sits between the greeting and the birthday, in the first column', () => {
    const html = page('e1');
    const greeting = html.indexOf(ar('home.greeting', { name: 'أحمد' }));
    const card = html.indexOf('data-punch-card=');
    const birthday = html.indexOf('data-birthday=');
    expect(greeting).toBeGreaterThan(-1);
    expect(card).toBeGreaterThan(greeting);
    expect(birthday).toBeGreaterThan(card);
  });

  it('is not there for an account with no employee behind it', () => {
    expect(page(null)).not.toContain('data-punch-card=');
  });
});
