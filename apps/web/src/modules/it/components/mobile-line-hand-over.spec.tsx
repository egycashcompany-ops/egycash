// «عند تسليم خطوط الموبايل عادى أظهر كلمة تسليم حتى لو مطبعش الإيصال» (2026-12-01) — a line's
// hand-over to an employee no longer waits for «طباعة الإيصال», as a device's has not since
// 2026-11-08 (`hand-over-paper.ts`). The acknowledgment is written every time; it carries the
// printed paper's number only while that paper still says what is recorded.
//
// The dialog renders as a static page here (no effects run), so what it says is proven by
// rendering; when it lets the hand-over go, and which number it sends, is pinned in its source.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ItMobileLineDto, type Locale, type MeDto } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { HandOverMobileLineDialog } from './MobileLineDialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const HERE = dirname(fileURLToPath(import.meta.url));
/** Source with comments stripped and whitespace collapsed: prose satisfies no rule here. */
const source = (file: string): string =>
  readFileSync(join(HERE, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n')
    .replace(/\s+/gu, ' ');

const me = {
  id: 'u-1',
  email: 'user@ecms.local',
  username: null,
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
  locale: 'ar',
  theme: 'system',
  navLayout: 'rail',
  branchId: null,
  branchIds: [],
  employeeId: null,
  permissions: { 'itMobileLine.view': 'organization', 'itMobileLine.assign': 'organization' },
  isPrivileged: false,
  flags: {},
  totpEnabled: true,
  external: null,
} as unknown as MeDto;

const LINE: ItMobileLineDto = {
  id: 'l-1',
  network: 'etisalat',
  phoneNumber: '01112345678',
  accountNumber: '9.000003',
  ratePlan: 'Business 500',
  simKind: 'physical',
  simSerial: '8920000000000050000',
  status: 'inStock',
  branchId: 'b-hq',
  notes: null,
  currentAssignmentId: null,
  holder: null,
  version: 0,
  createdAt: '2026-10-07T09:00:00.000Z',
  updatedAt: '2026-10-07T09:00:00.000Z',
};

/** The footer's buttons by their own labels (tags stripped) — not a word found anywhere on the page. */
const buttonLabels = (markup: string): string[] =>
  [...markup.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/gu)].map((match) =>
    (match[1] ?? '').replace(/<[^>]+>/gu, '').trim(),
  );

const render = (locale: Locale): string => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me, status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <HandOverMobileLineDialog open onClose={() => undefined} line={LINE} />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

describe('«تسليم خط» says the receipt can wait', () => {
  for (const locale of ['ar', 'en'] as Locale[]) {
    it(`offers «تسليم» and «طباعة الإيصال» side by side, and says the print is optional — ${locale}`, () => {
      const markup = render(locale);
      // The buttons themselves: «تسليم» is also inside the title «تسليم خط», which proves nothing.
      expect(buttonLabels(markup)).toContain(translate(locale, 'it.custody.receipt.handOver'));
      expect(buttonLabels(markup)).toContain(translate(locale, 'it.custody.receipt.print'));
      expect(markup).toContain('data-receipt-state="optional"');
      expect(markup).toContain(translate(locale, 'it.mobileLines.handOver.printOptional'));
      // Not the old rule, which told the reader to print before anything could be recorded.
      expect(markup).not.toContain(translate(locale, 'it.custody.receipt.printFirst'));
      // Every label resolves: `translate()` falls back to the key itself.
      expect(markup).not.toMatch(/it\.(mobileLines|custody)\.[A-Za-z.]+/u);
    });
  }

  it('names the line’s own screens for the print later, not the devices’ ones', () => {
    for (const locale of ['ar', 'en'] as Locale[]) {
      for (const key of [
        'it.mobileLines.handOver.printOptional',
        'it.mobileLines.handedOverUnprinted',
      ]) {
        const text = translate(locale, key);
        expect(text, `${key} — ${locale}`).toContain(translate(locale, 'it.nav.mobileLines'));
        expect(text, `${key} — ${locale}`).not.toContain(
          locale === 'ar' ? 'عهدة الأصول' : 'Asset custody',
        );
        // The employee's page is the devices' (`itAsset.view`): a keeper of the lines alone
        // cannot open it, so it is not offered as a place to print a line's paper.
        expect(text, `${key} — ${locale}`).not.toContain(
          locale === 'ar' ? 'صفحة الموظف' : 'employee’s page',
        );
      }
    }
  });
});

describe('the wiring, pinned', () => {
  const dialogs = source('MobileLineDialogs.tsx');
  const handOver = dialogs.slice(dialogs.indexOf('export const HandOverMobileLineDialog'));

  it('lets «تسليم» go once the holder is named, whether or not anything was printed', () => {
    expect(handOver).toContain('canSubmit={canHandOver(ready, printer.isPrinting)}');
    expect(handOver).not.toMatch(/canSubmit=\{[^}]*printed/u);
    expect(handOver).toContain(
      "const ready = toEmployee ? employeeId !== '' : code !== '' || plate !== '';",
    );
  });

  it('sends the printed paper’s number only while that paper still says what is recorded', () => {
    expect(handOver).toContain(
      'const toRecord = handOverPaper(printedFor, payloadKey, printedNumber);',
    );
    expect(handOver).toContain('const { formNumber } = toRecord;');
    expect(handOver).toContain('...(formNumber === null ? {} : { formNumber }),');
    expect(handOver).not.toContain('formNumber: printedNumber');
  });

  it('says, after a hand-over with nothing printed, where the paper prints from', () => {
    expect(handOver).toContain(
      "!toEmployee ? t('it.mobileLines.handedOverToCar') : formNumber === null ? t('it.mobileLines.handedOverUnprinted') : t('it.mobileLines.handedOver'),",
    );
  });

  it('after a change since printing, says the hand-over still records — on a new paper', () => {
    expect(handOver).toContain(
      ": changedSincePrint ? t('it.custody.receipt.changedSincePrintHandOver') : t('it.mobileLines.handOver.printOptional')",
    );
    expect(handOver).not.toContain("t('it.custody.receipt.changedSincePrint')");
  });
});
