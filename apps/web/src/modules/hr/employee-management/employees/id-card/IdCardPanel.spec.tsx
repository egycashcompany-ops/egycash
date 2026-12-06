// The ID card panel and the protected signature («التوقيع يتحفظ محمي») — a markup spec of what the
// panel asks for and offers, at the three moments that matter:
//   · a session without the card's print grant never asks for the signature (nor the settings);
//   · a signature on file keeps «طباعة» disabled until it is drawn — a card is never printed
//     unsigned by a press that came a moment too early;
//   · no signature on file, or one on file that could not be read (removed meanwhile, refused):
//     the card prints unsigned, and the panel says so above the button.
// The data hooks are stubbed; the signature's own hook is the real one, over a stubbed
// `useAuthedImage`, so what is asserted is the request the panel would make. Every person and
// value here is invented.
import { type EmployeeDto, type IdCardSettingsDto, type MeDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../../../../platform/localization/i18n';
import { authSlice, signedIn } from '../../../../../store/authSlice';
import { localeSlice } from '../../../../../store/localeSlice';
import { ID_CARD_SIGNATURE_PATH } from './id-card-settings-api';
import { IdCardPanel } from './IdCardPanel';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

/** What the stubbed image hook was asked for, and what the signature answers. */
const images = vi.hoisted(() => ({
  asked: [] as (string | null)[],
  signature: { url: null as string | null, loading: false, missing: false },
}));
vi.mock('../../../../../shared/lib/authed-image', () => ({
  useAuthedImage: (path: string | null) => {
    images.asked.push(path);
    if (path === '/hr/id-card/signature') return images.signature;
    return { url: path === null ? null : 'blob:photo', loading: false, missing: false };
  },
}));

/** The settings the server would answer — or none, for a session that may not read them. */
const settingsState = vi.hoisted(() => ({
  enabledWith: [] as boolean[],
  data: undefined as IdCardSettingsDto | undefined,
}));
vi.mock('./id-card-settings-api', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('./id-card-settings-api');
  return {
    ...actual,
    useIdCardSettings: (enabled: boolean) => {
      settingsState.enabledWith.push(enabled);
      return {
        data: enabled ? settingsState.data : undefined,
        isLoading: false,
        isError: false,
        error: null,
        refetch: () => undefined,
      };
    },
  };
});

const mutation = { mutate: () => undefined, mutateAsync: async () => undefined, isPending: false };
vi.mock('../api/employee-id-card', () => ({
  useEmployeeIdCard: () => ({
    data: {
      employeeId: 'e-1',
      code: '9900012',
      employeeNumber: '12',
      fullNameAr: 'سامح عبد الرؤوف تجريبي',
      jobTitle: { ar: 'موظف تجريبي', en: 'Test clerk' },
      nationalId: '29001010100001',
      hasPhoto: true,
      summary: {
        receivedCount: 0,
        lastReceivedAt: null,
        awaitingHandover: false,
        receiptPrintedAt: null,
        printCount: 0,
        firstPrintedAt: null,
        lastPrintedAt: null,
        lastPrintedBy: null,
      },
    },
    isLoading: false,
    isError: false,
    error: null,
    refetch: () => undefined,
  }),
  useRecordIdCardPrint: () => mutation,
  useConfirmIdCardHandover: () => mutation,
  useRecordIdCardReceipt: () => mutation,
}));
vi.mock('../api/employee-queries', () => ({ useEmployee: () => ({ data: undefined }) }));
// The canvases are drawn in the browser; here the card is «ready» at once.
vi.mock('./IdCardPreview', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('./IdCardPreview');
  return {
    ...actual,
    IdCardPreview: () => null,
    useIdCardCanvases: () => ({
      canvases: { front: null, back: null },
      frontUrl: null,
      backUrl: null,
      ready: true,
    }),
  };
});
vi.mock('../components/EmployeePhoto', () => ({ PhotoDialog: () => null }));

const EMPLOYEE = {
  id: 'e-1',
  code: '9900012',
  personal: { fullNameAr: 'سامح عبد الرؤوف تجريبي', photoFileId: 'f-photo' },
  placement: { branch: null, department: null },
  idCard: null,
} as unknown as EmployeeDto;

const me = (permissions: readonly string[]): MeDto =>
  ({
    id: 'u-1',
    email: 'hr@ecms.local',
    username: null,
    mustChangePassword: false,
    name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
    locale: 'ar',
    navLayout: 'launchpad',
    theme: 'system',
    branchId: null,
    branchIds: [],
    employeeId: null,
    permissions: Object.fromEntries(permissions.map((key) => [key, 'organization' as const])),
    isPrivileged: false,
    flags: {},
    totpEnabled: true,
  }) as unknown as MeDto;

const SETTINGS: IdCardSettingsDto = {
  signerName: 'موقّع تجريبي',
  signerTitle: 'مدير تجريبي',
  hasSignature: true,
  signatureUploadedAt: '2026-12-01T10:00:00.000Z',
  version: 1,
  canEdit: true,
};

const ar = (key: string): string => translate('ar', key);

const render = (permissions: readonly string[]): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  store.dispatch(signedIn(me(permissions)));
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <IdCardPanel employee={EMPLOYEE} />
      </QueryClientProvider>
    </Provider>,
  );
};

/** Is the «طباعة الكارنيه» button disabled? Its attribute, not its `disabled:` classes. */
const printDisabled = (html: string): boolean => {
  const label = ar('employees.idCard.print');
  const at = html.indexOf(label);
  expect(at, 'the print button is shown').toBeGreaterThan(-1);
  const open = html.lastIndexOf('<button', at);
  return /\sdisabled=""/.test(html.slice(open, html.indexOf('>', open) + 1));
};

const PRINTER = ['employee.view', 'employee.editPersonal'];

beforeEach(() => {
  images.asked = [];
  images.signature = { url: null, loading: false, missing: false };
  settingsState.enabledWith = [];
  settingsState.data = SETTINGS;
});

describe('the ID card panel and the protected signature', () => {
  it('a session without the print grant never asks for the signature, nor the settings', () => {
    render(['employee.view']);
    expect(settingsState.enabledWith.every((enabled) => !enabled)).toBe(true);
    expect(images.asked).not.toContain(ID_CARD_SIGNATURE_PATH);
    // The photo is still asked for: only the signature is the print grant's.
    expect(images.asked).toContain('/hr/employees/e-1/photo');
  });

  it('a holder of the grant asks for the signature on file', () => {
    images.signature = { url: 'blob:signature', loading: false, missing: false };
    render(PRINTER);
    expect(settingsState.enabledWith).toContain(true);
    expect(images.asked).toContain(ID_CARD_SIGNATURE_PATH);
  });

  it('a signature on file keeps «طباعة» disabled until it is drawn', () => {
    images.signature = { url: null, loading: true, missing: false };
    const html = render(PRINTER);
    expect(printDisabled(html)).toBe(true);
    expect(html).not.toContain(ar('employees.idCard.unsigned'));
  });

  it('a signature drawn: «طباعة» is enabled and nothing says unsigned', () => {
    images.signature = { url: 'blob:signature', loading: false, missing: false };
    const html = render(PRINTER);
    expect(printDisabled(html)).toBe(false);
    expect(html).not.toContain(ar('employees.idCard.unsigned'));
  });

  it('no signature on file: the card prints unsigned and the panel says so, with the upload', () => {
    settingsState.data = { ...SETTINGS, hasSignature: false, signatureUploadedAt: null };
    const html = render(PRINTER);
    expect(images.asked).not.toContain(ID_CARD_SIGNATURE_PATH);
    expect(html).toContain(ar('employees.idCard.unsigned'));
    expect(html).toContain(ar('employees.idCard.settings.upload'));
    expect(printDisabled(html)).toBe(false);
  });

  it('a signature on file that could not be read: unsigned, said so — never a silent unsigned card', () => {
    images.signature = { url: null, loading: false, missing: true };
    const html = render(PRINTER);
    expect(html).toContain(ar('employees.idCard.unsigned'));
    expect(printDisabled(html)).toBe(false);
  });

  it('only a holder of the grant company-wide is offered the upload beside the warning', () => {
    settingsState.data = {
      ...SETTINGS,
      hasSignature: false,
      signatureUploadedAt: null,
      canEdit: false,
    };
    const html = render(PRINTER);
    expect(html).toContain(ar('employees.idCard.unsigned'));
    expect(html).not.toContain(ar('employees.idCard.settings.upload'));
  });
});
