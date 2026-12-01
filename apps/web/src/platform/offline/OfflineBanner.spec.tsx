// «أنت تعمل دون اتصال» — one strip for every screen while not online (offline-mode design §3.8).
//
// The strip is drawn from the state it is given, so each state renders here as on a phone; the
// mounts are read from the two shells' source, which cannot be rendered whole in node.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { localeSlice } from '../../store/localeSlice';
import { translate } from '../localization/i18n';
import { type Connectivity } from './connectivity';
import { OfflineBanner, OfflineBannerView } from './OfflineBanner';

const render = (node: JSX.Element, locale: 'ar' | 'en' = 'ar'): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  return renderToStaticMarkup(<Provider store={store}>{node}</Provider>);
};

const read = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8').replace(
    /^\s*\/\/.*$/gm,
    '',
  );

describe('the offline banner', () => {
  it('says nothing while online', () => {
    expect(render(<OfflineBannerView state="online" />)).toBe('');
  });

  it.each<Connectivity>(['offline', 'unreachable'])(
    'says it once, in either language, when %s — the two read alike',
    (state) => {
      for (const locale of ['ar', 'en'] as const) {
        const html = render(<OfflineBannerView state={state} />, locale);
        expect(html).toContain(translate(locale, 'platform.offline.bannerPlain'));
        expect(html).toContain('role="status"');
        expect(html).toContain(`data-offline-banner="${state}"`);
      }
    },
  );

  it('the words are the reviewed ones', () => {
    expect(translate('ar', 'platform.offline.bannerPlain')).toBe('أنت تعمل دون اتصال');
    expect(translate('en', 'platform.offline.bannerPlain')).toBe('You are offline');
  });

  it('draws nothing outside a browser, which has no network to have lost', () => {
    // Static markup reads the store's server snapshot, always `online`: this pins that answer,
    // not that the banner follows the store, which the next test reads from the source.
    expect(render(<OfflineBanner />)).toBe('');
  });

  it('the shells’ banner draws the store’s state, never one of its own', () => {
    const banner = read('./OfflineBanner.tsx');
    const mounted = banner.slice(banner.indexOf('export const OfflineBanner ='));
    expect(mounted).toMatch(
      /const state = useConnectivity\(\);\s*return <OfflineBannerView state=\{state\} className=\{className\} \/>;/,
    );
  });

  it('is mounted under the console’s top bar and in the phone frame’s header', () => {
    const appShell = read('../layout/AppShell.tsx');
    expect(appShell).toMatch(/<Topbar [^\n]*\/>\s*(\{\/\*[\s\S]*?\*\/\}\s*)?<OfflineBanner /);
    const phoneShell = read('../../shared/ui/PhoneShell.tsx');
    const header = phoneShell.slice(phoneShell.indexOf('<header'), phoneShell.indexOf('</header>'));
    expect(header).toContain('<OfflineBanner />');
  });
});
