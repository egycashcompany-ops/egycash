// «إعدادات الكارنيه» — a markup spec of the dialog, and the rules around it:
//   · whoever may print a card sees the signature and the signer that will be printed; only a
//     holder of the print grant company-wide (`canEdit`) is offered the upload, the removal and the
//     boxes to change the signer;
//   · with no signature on file the dialog says the card prints unsigned;
//   · every word it shows is in the catalogue, in both languages;
//   · the card's face takes its signer from these settings — none read, none printed;
//   · a picture the server would refuse is refused here first, with the server's own rule.
import { type IdCardSettingsDto, type Locale, type MeDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { describe, expect, it, vi } from 'vitest';
import { authSlice, signedIn } from '../../../../../store/authSlice';
import { localeSlice } from '../../../../../store/localeSlice';
import { IdCardSettingsDialog } from './IdCardSettingsDialog';
import { faceOf } from './IdCardPreview';
import { signatureFileProblem } from './id-card-settings-api';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const ME: MeDto = {
  id: 'user-1',
  email: null,
  username: 'hr.one',
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  branchId: null,
  branchIds: [],
  employeeId: null,
  permissions: { 'employee.editPersonal': 'organization' },
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
} as unknown as MeDto;

const SETTINGS: IdCardSettingsDto = {
  signerName: 'موقّع تجريبي',
  signerTitle: 'مدير تجريبي',
  hasSignature: true,
  signatureUploadedAt: '2026-12-01T10:00:00.000Z',
  version: 3,
  canEdit: true,
};

const render = (
  settings: IdCardSettingsDto,
  signatureUrl: string | null,
  locale: Locale = 'ar',
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  store.dispatch(signedIn(ME));
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <IdCardSettingsDialog
          open
          onClose={() => undefined}
          settings={settings}
          signatureUrl={signatureUrl}
        />
      </QueryClientProvider>
    </Provider>,
  );
};

describe('«إعدادات الكارنيه»', () => {
  it.each(['ar', 'en'] as const)('speaks only catalogue words (%s)', (locale) => {
    for (const settings of [SETTINGS, { ...SETTINGS, hasSignature: false, canEdit: false }]) {
      const html = render(settings, settings.hasSignature ? 'blob:signature' : null, locale);
      expect(html).not.toMatch(/employees\.idCard\./);
      expect(html).not.toMatch(/common\./);
    }
  });

  it('shows the signature on file, and offers its holder to replace or remove it', () => {
    const html = render(SETTINGS, 'blob:signature');
    expect(html).toContain('src="blob:signature"');
    expect(html).toContain('data-id-card-signature="shown"');
    expect(html).toContain('استبدال التوقيع');
    expect(html).toContain('حذف التوقيع');
    expect(html).toContain('value="موقّع تجريبي"');
    expect(html).toContain('value="مدير تجريبي"');
  });

  it('says the card prints unsigned when no signature is on file', () => {
    const html = render({ ...SETTINGS, hasSignature: false, signatureUploadedAt: null }, null);
    expect(html).toContain('data-id-card-signature="none"');
    expect(html).toContain('دون توقيع');
    expect(html).toContain('رفع التوقيع');
    expect(html).not.toContain('حذف التوقيع');
  });

  it('lets a printer without the company-wide grant read but change nothing', () => {
    const html = render({ ...SETTINGS, canEdit: false }, 'blob:signature');
    expect(html).toContain('src="blob:signature"');
    expect(html).not.toContain('استبدال التوقيع');
    expect(html).not.toContain('حذف التوقيع');
    expect(html).not.toMatch(/<input[^>]*type="file"/);
    // Both signer boxes are shown, and both are locked.
    expect(
      html.match(/<input[^>]*id="id-card-signer-(?:name|title)"[^>]*disabled=""/g),
    ).toHaveLength(2);
    expect(html).toContain('على مستوى الشركة');
  });
});

describe('the card takes its signer from the settings', () => {
  it('prints none until the settings are read, and none when none is set', () => {
    expect(faceOf(undefined, 'ar')).toMatchObject({ signerName: '', signerTitle: '' });
    expect(faceOf(undefined, 'ar', { signerName: '', signerTitle: '' })).toMatchObject({
      signerName: '',
      signerTitle: '',
    });
  });

  it('prints the signer HR keeps', () => {
    expect(faceOf(undefined, 'ar', SETTINGS)).toMatchObject({
      signerName: SETTINGS.signerName,
      signerTitle: SETTINGS.signerTitle,
    });
  });
});

describe('a picked signature', () => {
  it('is refused here when the server would refuse it', () => {
    expect(signatureFileProblem({ type: 'application/pdf', size: 10 })).toBe('notAnImage');
    expect(signatureFileProblem({ type: 'image/gif', size: 10 })).toBe('notAnImage');
    expect(signatureFileProblem({ type: 'image/png', size: 2 * 1024 * 1024 + 1 })).toBe('tooLarge');
  });

  it('is sent when it is a PNG, JPEG or WebP picture within the size', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
      expect(signatureFileProblem({ type, size: 2 * 1024 * 1024 })).toBeNull();
    }
  });
});
