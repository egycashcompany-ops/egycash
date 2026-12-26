// The one control a printed gold paper needs after printing (components/SignedPaper):
//
//   · no copy on file — the upload button, for who may file one;
//   · a copy on file — the stamp «موقّع», for everyone who sees the row;
//   · not known yet — nothing. A button there would let someone replace a copy they were never shown.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { type GoldSignedPaperDto } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { RecordSignedCopy } from './components/SignedPaper';

const view = vi.hoisted(() => ({
  copies: { data: undefined, isPlaceholderData: false } as {
    data: unknown;
    isPlaceholderData: boolean;
  },
  granted: true,
}));

vi.mock('../../platform/rbac/Can', () => ({ useCan: () => () => view.granted }));
vi.mock('./components/GoldConfirm', () => ({
  useGoldConfirm: () => ({ confirm: async () => Promise.resolve(false), confirmElement: null }),
}));
vi.mock('./api/gold-queries', () => {
  const mutation = () => ({ mutateAsync: async () => Promise.resolve(), isPending: false });
  return {
    useGoldSignedPapers: () => view.copies,
    useFileGoldSignedPaper: mutation,
    useWithdrawGoldSignedPaper: mutation,
  };
});

const copyOf = (ref: string): GoldSignedPaperDto => ({
  id: `copy-${ref}`,
  kind: 'receiving',
  ref,
  fileName: 'signed.jpg',
  mime: 'image/jpeg',
  size: 1000,
  uploadedAt: '2026-12-26T10:00:00.000Z',
  uploadedByName: null,
});

const render = (): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <RecordSignedCopy kind="receiving" refId="r-1" title="إيصال" />
    </Provider>,
  );
};

const UPLOAD = 'type="file"';
const STAMP = 'data-signed-stamp';

describe('the signed copy of a printed gold paper', () => {
  beforeEach(() => {
    view.granted = true;
  });

  it('offers the upload when no copy is on file', () => {
    view.copies = { data: [], isPlaceholderData: false };
    expect(render()).toContain(UPLOAD);
    expect(render()).not.toContain(STAMP);
  });

  it('shows the stamp in place of the upload once a copy is on file', () => {
    view.copies = { data: [copyOf('r-1')], isPlaceholderData: false };
    expect(render()).toContain(STAMP);
    expect(render()).not.toContain(UPLOAD);
  });

  it('draws nothing until it knows whether a copy is on file', () => {
    view.copies = { data: undefined, isPlaceholderData: false };
    expect(render()).toBe('');
    // The page before is still on screen while this one's copies are on their way.
    view.copies = { data: [copyOf('r-0')], isPlaceholderData: true };
    expect(render()).toBe('');
  });

  it('keeps the upload from who may not file, and still shows them the stamp', () => {
    view.granted = false;
    view.copies = { data: [], isPlaceholderData: false };
    expect(render()).toBe('');
    view.copies = { data: [copyOf('r-1')], isPlaceholderData: false };
    expect(render()).toContain(STAMP);
  });
});
