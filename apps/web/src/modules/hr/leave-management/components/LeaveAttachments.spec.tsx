// A leave request's files, as the request page lists them: nothing to fetch while the request lists
// none; each file by its name and date with a download; a file still being scanned or found infected
// says so and offers no download. The query hook is stubbed; every file here is invented.
import { type LeaveAttachmentDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../../../platform/localization/i18n';
import { localeSlice } from '../../../../store/localeSlice';
import { LeaveAttachments } from './LeaveAttachments';

const state = vi.hoisted(() => ({
  files: [] as LeaveAttachmentDto[],
  enabledWith: [] as boolean[],
}));
vi.mock('../api/leave-queries', () => ({
  useLeaveAttachments: (_id: string, enabled: boolean) => {
    state.enabledWith.push(enabled);
    return {
      data: enabled ? state.files : undefined,
      isLoading: false,
      isError: false,
      refetch: () => undefined,
    };
  },
}));

const file = (over: Partial<LeaveAttachmentDto>): LeaveAttachmentDto => ({
  id: 'f-1',
  name: 'medical-report.pdf',
  mime: 'application/pdf',
  size: 2048,
  uploadedAt: '2026-12-01T09:00:00.000Z',
  scanStatus: 'clean',
  ...over,
});

const render = (count: number): string => {
  const store = configureStore({ reducer: { locale: localeSlice.reducer } });
  return renderToStaticMarkup(
    <Provider store={store}>
      <LeaveAttachments requestId="r-1" count={count} />
    </Provider>,
  );
};

const ar = (key: string): string => translate('ar', key);

beforeEach(() => {
  state.files = [];
  state.enabledWith = [];
});

describe('LeaveAttachments', () => {
  it('fetches nothing and says so while the request lists no file', () => {
    const html = render(0);
    expect(state.enabledWith).toEqual([false]);
    expect(html).toContain(ar('leave.detail.noAttachments'));
  });

  it('lists each file by its name with a download, and none for a file not yet served', () => {
    state.files = [
      file({ id: 'f-1', name: 'medical-report.pdf' }),
      file({ id: 'f-2', name: 'scan.jpg', mime: 'image/jpeg', scanStatus: 'pending' }),
      file({ id: 'f-3', name: 'bad.pdf', scanStatus: 'blocked' }),
    ];
    const html = render(3);
    expect(state.enabledWith).toEqual([true]);
    expect(html).toContain('medical-report.pdf');
    expect(html).toContain(`aria-label="${ar('common.download')} — medical-report.pdf"`);
    expect(html).toContain(ar('leave.detail.scanPending'));
    expect(html).toContain(ar('leave.detail.scanBlocked'));
    expect(html).not.toContain(`aria-label="${ar('common.download')} — scan.jpg"`);
    expect(html).not.toContain(`aria-label="${ar('common.download')} — bad.pdf"`);
  });
});
