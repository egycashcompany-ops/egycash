// «مستندات الموظف» on a screen (SEC-4), rendered over a seeded cache.
//
// What has to hold, and each line of it is a decision from §2.2 / D2 rather than a layout detail:
//
//   · the screen says «ما الناقص» — a row per type the job collects, the un-filed required ones
//     counted in one number, so a clerk chasing a packet reads the answer and not a list of what
//     is already there;
//   · «رفع صورة» appears ONLY on an empty slot, only for a holder of `employeeDocument.upload`,
//     and never once HR has closed the set. A filled slot is HR's to replace and the server
//     refuses it, so the button is not there to be pressed;
//   · a person with no set at all — most of the workforce, registered directly rather than through
//     recruitment — gets the sentence saying so, not an empty table reading as lost papers;
//   · «we cannot ask» is drawn as such. A 503 means no module owns hiring documents on this
//     deployment, and «he owes nothing» is the one answer that would be actively misleading;
//   · the subject is the URL's, so «بيانات الموظفين» can link straight into a file.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type Locale,
  type MeDto,
  type Paginated,
  type SecurityEmployeeDocumentsDto,
  type SecurityEmployeeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { detailKey, listKey } from '../../../shared/lib/query-keys';
import { SecurityAttachmentsPage } from './SecurityAttachmentsPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const GUARD = '507f1f77bcf86cd799439011';

const me = (permissions: string[]): MeDto =>
  ({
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
    permissions: Object.fromEntries(permissions.map((key) => [key, 'organization' as const])),
    isPrivileged: false,
    external: null,
    flags: {},
    totpEnabled: true,
  }) as unknown as MeDto;

const paper = (
  typeKey: string,
  required: boolean,
  filed: boolean,
): SecurityEmployeeDocumentsDto['documents'][number] => ({
  typeKey,
  typeName: { ar: `ورقة ${typeKey}`, en: `Paper ${typeKey}` },
  required,
  file: filed
    ? {
        fileId: `f-${typeKey}`,
        fileName: `${typeKey}.pdf`,
        fileVersion: 1,
        notes: null,
        uploadedAt: '2026-11-20T08:00:00.000Z',
      }
    : null,
});

const SET: SecurityEmployeeDocumentsDto = {
  employeeId: GUARD,
  employeeCode: '0100031',
  employeeName: 'محمود محمد محمود',
  setId: '507f1f77bcf86cd799439099',
  completed: false,
  documents: [
    paper('national-id-copy', true, true),
    paper('criminal-record', true, false),
    paper('army-papers', false, false),
  ],
};

const EMPLOYEES: Paginated<SecurityEmployeeDto> = {
  items: [
    {
      employeeId: GUARD,
      code: '0100031',
      fullNameAr: 'محمود محمد محمود',
    } as unknown as SecurityEmployeeDto,
  ],
  meta: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
};

const render = ({
  permissions,
  employeeId = GUARD,
  set = SET,
  error = null,
  locale = 'ar',
}: {
  permissions: string[];
  employeeId?: string | null;
  set?: SecurityEmployeeDocumentsDto | null;
  error?: Error | null;
  locale?: Locale;
}): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'dark' as const, sidebarOpen: false },
    },
  });
  const qc = new QueryClient({
    // `retryOnMount: false` is what makes a SEEDED error readable: without it a query in error
    // state retries the moment the hook mounts, and the render sees `pending` instead.
    defaultOptions: {
      queries: {
        retry: false,
        retryOnMount: false,
        staleTime: Infinity,
        refetchOnMount: false,
      },
    },
  });
  if (employeeId !== null && set !== null) {
    qc.setQueryData(detailKey('security', 'employeeDocuments', employeeId), set);
  }
  if (employeeId !== null && error !== null) {
    // The cache as a REJECTED request leaves it — the house pattern for a failed read.
    const query = qc
      .getQueryCache()
      .build(qc, { queryKey: detailKey('security', 'employeeDocuments', employeeId) });
    query.setState({
      ...query.state,
      status: 'error',
      error,
      errorUpdatedAt: 1,
      fetchStatus: 'idle',
    });
  }
  qc.setQueryData(
    listKey('security', 'employees', {
      page: 1,
      pageSize: 25,
      sortBy: 'name',
      sortDir: 'asc',
      status: 'all',
    }),
    EMPLOYEES,
  );
  const url =
    employeeId === null
      ? '/security/attachments'
      : `/security/attachments?employeeId=${employeeId}`;
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[url]}>
          <SecurityAttachmentsPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const VIEW = 'employeeDocument.view';
const UPLOAD = 'employeeDocument.upload';

describe('«مستندات الموظف» — the file, not a second copy of it', () => {
  it('titles the screen and says the papers are HR’s own', () => {
    const html = render({ permissions: [VIEW] });
    expect(html).toMatch(/<h1[^>]*>مستندات الموظف<\/h1>/);
    expect(html).toContain(ar('security.attachments.subtitle'));
    // The sentence a reader has to be able to find: one copy, HR's.
    expect(ar('security.attachments.subtitle')).toContain('لا صورة ثانية');
  });

  it('lists a row per type the job collects — filed and un-filed alike', () => {
    const html = render({ permissions: [VIEW] });
    for (const key of ['national-id-copy', 'criminal-record', 'army-papers']) {
      expect(html, key).toContain(`ورقة ${key}`);
    }
    expect(html).toContain(ar('security.attachments.filedState'));
    expect(html).toContain(ar('security.attachments.notFiled'));
  });

  it('counts the REQUIRED papers still missing, which is the question the screen answers', () => {
    const html = render({ permissions: [VIEW] });
    // One required paper is filed and one is not; the optional one is not counted.
    expect(html).toContain('data-missing-count');
    expect(html).toContain(ar('security.attachments.missing', { count: 1 }));
  });

  it('offers «رفع صورة» on an EMPTY slot only, and never on a filled one', () => {
    const html = render({ permissions: [VIEW, UPLOAD] });
    expect(html).toContain('data-file-document="criminal-record"');
    expect(html).toContain('data-file-document="army-papers"');
    // The filled one offers «عرض» and no filing: replacing HR's paper is HR's to do.
    expect(html).not.toContain('data-file-document="national-id-copy"');
    expect(html).toContain('data-open-document="national-id-copy"');
  });

  it('offers no filing at all to a reader who holds only `view`', () => {
    const html = render({ permissions: [VIEW] });
    expect(html).not.toContain('data-file-document');
    expect(html).toContain('data-open-document="national-id-copy"');
  });

  it('stops offering it once HR has closed the set, and says why', () => {
    const html = render({
      permissions: [VIEW, UPLOAD],
      set: { ...SET, completed: true },
    });
    expect(html).not.toContain('data-file-document');
    expect(html).toContain('data-set-completed');
    expect(html).toContain(ar('security.attachments.completed'));
  });

  it('says so when HR has opened no set — most of the workforce has none', () => {
    const html = render({
      permissions: [VIEW, UPLOAD],
      set: { ...SET, setId: null, documents: [paper('national-id-copy', true, false)] },
    });
    expect(html).toContain('data-no-set');
    expect(html).toContain(ar('security.attachments.noSet'));
    // The slots are still offered: filing the first paper is what opens the set.
    expect(html).toContain('data-file-document="national-id-copy"');
  });

  it('draws «we cannot ask» rather than an empty table when the seam has no provider', () => {
    const html = render({
      permissions: [VIEW],
      set: null,
      error: new Error('hiring documents are not available on this deployment'),
    });
    expect(html).toContain('data-documents-error');
    expect(html).toContain('hiring documents are not available on this deployment');
    // And not the sentence that would read as «he owes nothing».
    expect(html).not.toContain(ar('security.attachments.noTypes'));
  });

  it('asks whose file to open when the URL names nobody', () => {
    const html = render({ permissions: [VIEW], employeeId: null });
    expect(html).toContain('data-employee-picker');
    expect(html).toContain(ar('security.attachments.pickSomebody'));
    expect(html).toContain(`data-pick-employee="${GUARD}"`);
  });

  it('opens the named person’s file straight from the URL, with a way back to the picker', () => {
    const html = render({ permissions: [VIEW] });
    expect(html).not.toContain('data-employee-picker');
    expect(html).toContain('محمود محمد محمود');
    expect(html).toContain('0100031');
    expect(html).toContain('data-change-employee');
  });
});
