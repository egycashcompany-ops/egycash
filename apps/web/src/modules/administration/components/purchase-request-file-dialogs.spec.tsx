// The two dialogs of a draft's files — «إرفاق ملف» and a file's removal — once their write is refused
// (P2 plan §4.3, §9.5), proven against what they render: as the act dialogs, each says nothing of a
// moved version, and waits, until the request has been read again, and never says that the page shows
// the request as it now is while it could not be. What each asks and sends is the record's spec's.
//
// The suite runs in node with no DOM, so nothing is pressed: React's `useState` is replaced by one
// that starts the card with a dialog open, and that dialog with its refusal. Each state is known by
// the component that asks for it, which the call's own stack names.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { ErrorCodes, type AdministrationPurchaseRequestDetailDto } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { act, purchaseRequestDetail, requestFile } from '../purchase-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { PurchaseRequestAttachments } from './PurchaseRequestAttachments';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
/** What each component's states start at, in the order it asks for them. */
const starts = vi.hoisted(() => ({ of: {} as Record<string, unknown[]> }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const caller = /\n\s+at (\w+)/u.exec(
        (new Error().stack ?? '').replace(/^[^]*?useState.*/u, ''),
      );
      const states = starts.of[caller?.[1] ?? ''] ?? [];
      return actual.useState(states.length > 0 ? states.shift() : initial);
    },
  };
});

const P = 'administration.purchaseRequests';
const EDIT = 'administrationPurchaseRequest.edit';
const FILE = requestFile();
const DRAFT = purchaseRequestDetail({
  status: 'draft',
  version: 3,
  attachments: [FILE],
  availableActions: [act('edit', EDIT)],
});

afterEach(() => {
  starts.of = {};
});

/** The dialog open on `request`, its write refused with `error` when the request was `DRAFT`. */
const refused = (
  which: 'add' | 'remove',
  error: ApiError,
  {
    request = DRAFT,
    unread = false,
    rereading = false,
  }: {
    request?: AdministrationPurchaseRequestDetailDto;
    unread?: boolean;
    rereading?: boolean;
  } = {},
): { alert: string | null; waits: boolean } => {
  const failure = { error, request: DRAFT };
  starts.of =
    which === 'add'
      ? {
          PurchaseRequestAttachments: [true, null, null],
          AddFileDialog: ['', null, false, failure],
        }
      : { PurchaseRequestAttachments: [false, null, FILE], RemoveFileDialog: [failure] };
  const html = renderScreen({
    element: (
      <PurchaseRequestAttachments
        request={request}
        unread={unread}
        rereading={rereading}
        onScanPending={() => undefined}
      />
    ),
    route: '/',
    path: '/',
    keys: [EDIT],
  });
  expect(Object.values(starts.of).flat(), 'a state nothing asked for').toEqual([]);
  const dialog = html.slice(html.indexOf('role="dialog"'));
  const alert = /<p role="alert"[^>]*>([\s\S]*?)<\/p>/u.exec(dialog)?.[1];
  const word = which === 'add' ? ar('common.save') : ar('common.remove');
  const confirm = [...dialog.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gu)].find(
    (button) => text(button[1] ?? '') === word,
  );
  expect(confirm, `${which}: its confirm`).toBeDefined();
  return {
    alert: alert === undefined ? null : text(alert),
    waits: confirm?.[0].includes('disabled=""') === true,
  };
};

describe('a file’s write refused for a moved version', () => {
  const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409);

  it.each(['add', 'remove'] as const)('waits for the request to be read again — %s', (which) => {
    for (const unread of [false, true]) {
      expect(refused(which, stale, { rereading: true, unread })).toEqual({
        alert: null,
        waits: true,
      });
    }
    // It answered: the page does show the request as it now is, and the confirm carries its version.
    for (const rereading of [false, true]) {
      const now = { ...DRAFT, version: 4 };
      expect(refused(which, stale, { request: now, rereading })).toEqual({
        alert: ar(`${P}.refusals.stale`),
        waits: false,
      });
    }
  });

  it.each(['add', 'remove'] as const)('says that it could not be read again — %s', (which) => {
    const words = { alert: ar(`${P}.refusals.staleUnread`), waits: false };
    expect(refused(which, stale, { unread: true })).toEqual(words);
    const sent = new ApiError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 'x', 422);
    expect(refused(which, sent, { unread: true })).toEqual(words);
    expect(refused(which, sent).alert).toBe(ar(`${P}.refusals.moved`));
  });
});
