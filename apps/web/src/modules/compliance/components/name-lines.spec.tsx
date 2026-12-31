// Every other name on Compliance «الملفات» comes with the person's job title — «عايز أزود المسمي
// الوظيفى لكل أسم بيظهر» (the picker's own names are in `people-picker.spec.tsx`):
//   · the seen report writes it on its own line, right under the name and above when they last saw
//     the file — for the folder's people and for those it is no longer shared with alike — and
//     writes nothing for one with no title on file;
//   · a folder's «مشارك مع» writes each name as a sentence lists it, «الاسم (المسمى)», the names
//     joined by «، ».
// The title is the reader's language, the Arabic when the English is blank.
//
// No DOM here, as in every web spec: both dialogs are rendered with `renderToStaticMarkup`, their
// reads seeded in the query cache. The shared `Dialog` portals to `document.body`, which a static
// render cannot draw, so it is drawn in place (as `fleet-daily-roster.spec.tsx` does); closed, it
// draws nothing, so the folder's closed dialogs stay out of the markup.
import { describe, expect, it, vi } from 'vitest';
import { type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type ComplianceDocumentDto,
  type ComplianceFolderDto,
  type CompliancePersonDto,
  type ComplianceSeenReportDto,
  type ComplianceViewerReportDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { translate } from '../../../platform/localization/i18n';
import { folderDocumentsKey, folderKey, seenReportKey } from '../api/compliance-keys';
import { FolderDialog } from './FolderDialog';
import { SeenReportDialog } from './SeenReportDialog';

vi.mock('../../../shared/ui/Dialog', async () => {
  const { createElement } = await import('react');
  return {
    Dialog: (props: {
      open: boolean;
      title: string;
      description?: string;
      footer?: unknown;
      children?: unknown;
    }) =>
      props.open
        ? createElement(
            'div',
            { role: 'dialog', 'data-dialog-title': props.title },
            createElement('h2', null, props.title),
            props.description === undefined ? null : createElement('p', null, props.description),
            props.children as never,
            createElement('footer', null, props.footer as never),
          )
        : null,
  };
});

const person = (over: Partial<CompliancePersonDto>): CompliancePersonDto => ({
  employeeId: 'e-0',
  code: 'E-0000',
  name: 'م',
  jobTitle: null,
  hasActiveAccount: true,
  isEmployed: true,
  ...over,
});

const MONA = person({
  employeeId: 'e-1',
  code: 'E-0001',
  name: 'منى حسن',
  jobTitle: { ar: 'مديرة فرع', en: 'Branch manager' },
});
// No English on file: the Arabic is shown in both languages.
const KARIM = person({
  employeeId: 'e-2',
  code: 'E-0002',
  name: 'كريم سعد',
  jobTitle: { ar: 'أمين خزينة', en: ' ' },
});
// No job title on file: nothing is written for it.
const HALA = person({ employeeId: 'e-3', code: 'E-0003', name: 'هالة نبيل' });
// No longer on the folder's list, and titled.
const SAMI = person({
  employeeId: 'e-4',
  code: 'E-0004',
  name: 'سامي فؤاد',
  jobTitle: { ar: 'محاسب', en: 'Accountant' },
});

const LAST_AT = '2026-12-01T09:30:00.000Z';

const viewer = (who: CompliancePersonDto, seen: boolean): ComplianceViewerReportDto => ({
  person: who,
  seen,
  viewCount: seen ? 2 : 0,
  downloadCount: seen ? 1 : 0,
  firstAt: seen ? LAST_AT : null,
  lastAt: seen ? LAST_AT : null,
  events: seen ? [{ action: 'view', at: LAST_AT }] : [],
});

const DOCUMENT: ComplianceDocumentDto = {
  id: 'd-1',
  folderId: 'f-1',
  name: 'لائحة الحضور',
  fileName: 'لائحة الحضور.pdf',
  kind: 'pdf',
  mime: 'application/pdf',
  size: 2048,
  uploadedAt: LAST_AT,
  seen: { seenBy: 1, sharedWith: 3 },
  version: 0,
};

const REPORT: ComplianceSeenReportDto = {
  documentId: DOCUMENT.id,
  viewers: [viewer(MONA, false), viewer(HALA, false), viewer(KARIM, true)],
  former: [viewer(SAMI, true)],
};

const FOLDER: ComplianceFolderDto = {
  id: 'f-1',
  name: 'لوائح الفروع',
  hasCover: false,
  coverVersion: null,
  documentCount: 1,
  lastUploadedAt: LAST_AT,
  viewers: [MONA, HALA, KARIM],
  table: null,
  tableRows: null,
  createdAt: LAST_AT,
  updatedAt: LAST_AT,
  version: 0,
};

/** `node`'s markup for a reader holding `permissions`, in `locale`, the cache seeded by `seed`. */
const render = (
  node: ReactElement,
  {
    locale,
    permissions = ['complianceFile.manage'],
    seed,
  }: { locale: Locale; permissions?: readonly string[]; seed: (qc: QueryClient) => void },
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: {
        me: {
          id: 'u-1',
          permissions: Object.fromEntries(permissions.map((key) => [key, 'organization'])),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
    },
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  seed(qc);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>{node}</QueryClientProvider>
    </Provider>,
  );
};

// ── The seen report ─────────────────────────────────────────────────────────

const NAME_CLASS = 'block truncate text-sm font-semibold text-slate-900 dark:text-slate-100';
const TITLE_CLASS = 'block text-xs text-slate-500 dark:text-slate-400';

const seenReport = (locale: Locale, report: ComplianceSeenReportDto = REPORT): string =>
  render(<SeenReportDialog document={DOCUMENT} onClose={() => undefined} />, {
    locale,
    seed: (qc) => qc.setQueryData(seenReportKey(DOCUMENT.id), report),
  });

/** One person's line of the report, from their name to the end of its row. */
const lineOf = (markup: string, name: string): string => {
  const start = markup.indexOf(`>${name}</span>`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  return markup.slice(start, markup.indexOf('</li>', start));
};

/** The title line, exactly as the report writes it. */
const titleLine = (title: string): string =>
  `<span class="${TITLE_CLASS}" data-job-title="">${title}</span>`;

describe('the seen report’s names', () => {
  const markup = seenReport('ar');
  const never = translate('ar', 'compliance.seen.never');

  it('writes the job title on its own line, right under the name and above the seen line', () => {
    expect(markup).toContain(
      `<span class="${NAME_CLASS}">منى حسن</span>${titleLine('مديرة فرع')}<span class="${TITLE_CLASS}">${never}</span>`,
    );
  });

  it('keeps the title line under the name of one who has seen the file, above when they last did', () => {
    const line = lineOf(markup, 'كريم سعد');
    expect(line.startsWith(`>كريم سعد</span>${titleLine('أمين خزينة')}`)).toBe(true);
    const lastAt = line.indexOf(translate('ar', 'compliance.seen.lastAt', { at: '' }).trim());
    expect(lastAt).toBeGreaterThan(line.indexOf('data-job-title'));
  });

  it('writes no title line for one with no title on file', () => {
    expect(markup).toContain(
      `<span class="${NAME_CLASS}">هالة نبيل</span><span class="${TITLE_CLASS}">${never}</span>`,
    );
    expect(lineOf(markup, 'هالة نبيل')).not.toContain('data-job-title');
  });

  it('writes the title of one the folder is no longer shared with, under their own heading', () => {
    const former = markup.slice(markup.indexOf(translate('ar', 'compliance.seen.former')));
    expect(former).toContain(`<span class="${NAME_CLASS}">سامي فؤاد</span>${titleLine('محاسب')}`);
  });

  it('writes one title line per titled person, and no more', () => {
    expect(markup.match(/data-job-title=""/gu)).toHaveLength(3);
  });

  it('writes the English title in English, and the Arabic where there is no English', () => {
    const english = seenReport('en');
    expect(lineOf(english, 'منى حسن')).toContain(titleLine('Branch manager'));
    expect(lineOf(english, 'كريم سعد')).toContain(titleLine('أمين خزينة'));
    expect(lineOf(english, 'سامي فؤاد')).toContain(titleLine('Accountant'));
    expect(lineOf(english, 'هالة نبيل')).not.toContain('data-job-title');
  });

  it('writes the Arabic title to an English reader when the English is empty, not only blank', () => {
    const english = seenReport('en', {
      ...REPORT,
      viewers: [viewer({ ...KARIM, jobTitle: { ar: 'أمين خزينة', en: '' } }, false)],
      former: [],
    });
    expect(lineOf(english, 'كريم سعد')).toContain(titleLine('أمين خزينة'));
  });
});

// ── A folder's «مشارك مع» ─────────────────────────────────────────────────────

const folderDialog = (
  locale: Locale,
  folder: ComplianceFolderDto = FOLDER,
  permissions?: readonly string[],
): string =>
  render(<FolderDialog folder={folder} onClose={() => undefined} />, {
    locale,
    ...(permissions === undefined ? {} : { permissions }),
    seed: (qc) => {
      qc.setQueryData(folderKey(folder.id), folder);
      qc.setQueryData(folderDocumentsKey(folder.id), {
        pages: [
          {
            items: [DOCUMENT],
            meta: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
          },
        ],
        pageParams: [1],
      });
    },
  });

/** The text of the folder's «مشارك مع» line, or null where the dialog draws none. */
const sharedWith = (markup: string): string | null => {
  const found = /<p[^>]*data-shared-with=""[^>]*>.*?<span>(.*?)<\/span><\/p>/u.exec(markup);
  return found?.[1] ?? null;
};

describe('a folder’s «مشارك مع»', () => {
  it('writes each name as «الاسم (المسمى)», the untitled alone, joined by «، »', () => {
    expect(sharedWith(folderDialog('ar'))).toBe(
      translate('ar', 'compliance.folder.sharedWith', {
        names: 'منى حسن (مديرة فرع)، هالة نبيل، كريم سعد (أمين خزينة)',
      }),
    );
  });

  it('reads «مشارَك مع: name (title)، name2» for a titled person and an untitled one', () => {
    expect(sharedWith(folderDialog('ar', { ...FOLDER, viewers: [MONA, HALA] }))).toBe(
      'مشارَك مع: منى حسن (مديرة فرع)، هالة نبيل',
    );
  });

  it('writes the English title in English, and the Arabic where there is no English', () => {
    expect(sharedWith(folderDialog('en'))).toBe(
      'Shared with: منى حسن (Branch manager)، هالة نبيل، كريم سعد (أمين خزينة)',
    );
  });

  it('is the responsible person’s alone: a reader’s folder names nobody', () => {
    const markup = folderDialog('ar', FOLDER, []);
    expect(markup).toContain('لوائح الفروع');
    expect(sharedWith(markup)).toBeNull();
    expect(markup).not.toContain('مديرة فرع');
  });
});
