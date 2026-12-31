// The front and the back of an ID card filed the wrong way round: when the card offers to trade
// them, and to whom.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  nationalIdCardTag,
  type ApplicantDto,
  type FileDto,
  type MeDto,
  type NationalIdCardSide,
} from '@ecms/contracts';
import { authSlice } from '../../../../../store/authSlice';
import { localeSlice } from '../../../../../store/localeSlice';
import { uiSlice } from '../../../../../store/uiSlice';
import { translate } from '../../../../../platform/localization/i18n';
import { detailKey } from '../../../../../shared/lib/query-keys';
import { NationalIdCardPanel, swappableSides } from './NationalIdCardPanel';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const image = (id: string, side: NationalIdCardSide): FileDto =>
  ({
    id,
    tags: [nationalIdCardTag(side)],
    fileVersion: 2,
    uploadedAt: '2026-12-15T10:00:00.000Z',
    extension: '.jpg',
  }) as unknown as FileDto;

const APPLICANT = {
  id: 'app-1',
  fullNameAr: 'مُرشَّح تجريبي',
  fullNameEn: null,
} as unknown as ApplicantDto;

const panel = (files: FileDto[], grants: string[]): string => {
  const store = configureStore({
    reducer: { auth: authSlice.reducer, locale: localeSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      auth: {
        me: {
          permissions: Object.fromEntries(grants.map((g) => [g, 'organization'])),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData([...detailKey('hr', 'applicants', APPLICANT.id), 'attachments'], files);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <NationalIdCardPanel applicant={APPLICANT} />
      </QueryClientProvider>
    </Provider>,
  );
};

const SWAP = translate('ar', 'applicants.idCard.swap.open');
const REVIEW = ['applicantDocument.review'];

describe('which two images trade places', () => {
  it('is the front and the back as the screen shows them', () => {
    expect(
      swappableSides([
        { file: image('p', 'portrait'), side: 'portrait' },
        { file: image('b', 'back'), side: 'back' },
        { file: image('f', 'front'), side: 'front' },
      ]),
    ).toEqual({ frontFileId: 'f', backFileId: 'b' });
  });

  it('is none when a side is missing, or is on file twice', () => {
    const front = { file: image('f', 'front'), side: 'front' as const };
    const back = { file: image('b', 'back'), side: 'back' as const };
    expect(swappableSides([front])).toBeNull();
    expect(swappableSides([back])).toBeNull();
    expect(swappableSides([front, front, back])).toBeNull();
    expect(swappableSides([front, back, back])).toBeNull();
  });
});

describe('the button on the card', () => {
  it('is there for whoever may change the card, when both sides are on file', () => {
    expect(panel([image('f', 'front'), image('b', 'back')], REVIEW)).toContain(SWAP);
  });

  it('is not there with one side only, nor for whoever may only look', () => {
    expect(panel([image('f', 'front')], REVIEW)).not.toContain(SWAP);
    const looking = panel([image('f', 'front'), image('b', 'back')], ['applicant.view']);
    expect(looking).toContain(translate('ar', 'applicants.idCard.title'));
    expect(looking).not.toContain(SWAP);
  });
});
