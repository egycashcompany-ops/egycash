// The gold confirm against the old system's (ToastHost.jsx + Modal.jsx): titled «تأكيد», a grey
// «إلغاء», a confirm button carrying the action's word and red for a destructive step — and every
// way out other than that button is a «no».
//
// The suite runs in node with no DOM, so nothing is clicked. The dialog is rendered to markup with
// the portal flattened (as the other dialog specs here do), and the buttons' and the dialog's own
// handlers are taken from the props `Dialog` was handed and called directly — the same functions a
// click or an Escape would call.
import { describe, expect, it, vi } from 'vitest';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { type Locale } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import type * as DialogModule from '../../../shared/ui/Dialog';
import { createGoldConfirmController, GoldConfirmDialog } from './GoldConfirm';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

/** The props the shared Dialog was last rendered with — its `onClose` is the ×, Escape and outside click. */
const seen = vi.hoisted(() => ({
  dialog: null as null | { onClose: () => void; footer: unknown },
}));
vi.mock('../../../shared/ui/Dialog', async () => {
  const actual = await vi.importActual<typeof DialogModule>('../../../shared/ui/Dialog');
  return {
    Dialog: (props: Parameters<typeof actual.Dialog>[0]) => {
      seen.dialog = { onClose: props.onClose, footer: props.footer };
      return actual.Dialog(props);
    },
  };
});

const render = (
  controller: ReturnType<typeof createGoldConfirmController>,
  locale: Locale = 'ar',
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  seen.dialog = null;
  return renderToStaticMarkup(
    <Provider store={store}>
      <GoldConfirmDialog controller={controller} />
    </Provider>,
  );
};

/** The footer's two buttons, in order: cancel, then confirm. */
const footerButtons = (): ReactElement<{ onClick: () => void }>[] => {
  const footer = seen.dialog?.footer;
  if (!isValidElement<{ children: ReactNode }>(footer)) throw new Error('no footer');
  return (footer.props.children as ReactNode[]).filter(
    (child): child is ReactElement<{ onClick: () => void }> => isValidElement(child),
  );
};

const buttonsOf = (html: string): string[] => html.match(/<button[^>]*>.*?<\/button>/gu) ?? [];

describe('the gold confirm', () => {
  it('draws nothing while no question is waiting', () => {
    expect(render(createGoldConfirmController())).toBe('');
  });

  it('reads like the old modal: «تأكيد», the question, a grey «إلغاء» and the action word', () => {
    const controller = createGoldConfirmController();
    void controller.confirm({ message: 'حذف هذا السجل نهائيًا؟', confirmLabel: 'حذف' });
    const html = render(controller);
    expect(html).toContain('aria-label="تأكيد"');
    expect(html).toContain('حذف هذا السجل نهائيًا؟');
    const [, cancel, confirm] = buttonsOf(html); // the first is the dialog's own ×
    expect(cancel).toContain('data-variant="secondary"');
    expect(cancel).toContain('إلغاء');
    expect(confirm).toContain('>حذف</button>');
  });

  it('falls back to the old default word «تأكيد», and takes a title of its own', () => {
    const controller = createGoldConfirmController();
    void controller.confirm({ message: 'حذف "شركة"؟' });
    const [, , confirm] = buttonsOf(render(controller));
    expect(confirm).toContain('>تأكيد</button>');
    expect(confirm).toContain('data-variant="primary"');

    void controller.confirm({ message: 'x', title: 'سجل' });
    expect(render(controller)).toContain('aria-label="سجل"');
  });

  it('is red when the step is dangerous, and only then', () => {
    const controller = createGoldConfirmController();
    void controller.confirm({ message: 'تراجع؟', confirmLabel: 'تراجع', danger: true });
    const [, , confirm] = buttonsOf(render(controller));
    expect(confirm).toContain('data-variant="danger"');
  });

  it('speaks English too, with no raw key', () => {
    const controller = createGoldConfirmController();
    void controller.confirm({ message: 'Delete?' });
    const html = render(controller, 'en');
    expect(html).toContain('Please confirm');
    expect(html).toContain('Cancel');
    expect(html).not.toMatch(/gold\.common\.|common\.confirm/u);
  });

  it('answers yes from the confirm button', async () => {
    const controller = createGoldConfirmController();
    const answer = controller.confirm({ message: 'q', confirmLabel: 'حذف', danger: true });
    render(controller);
    footerButtons()[1]?.props.onClick();
    await expect(answer).resolves.toBe(true);
    expect(controller.current()).toBeNull();
    expect(render(controller)).toBe('');
  });

  it('answers no from «إلغاء»', async () => {
    const controller = createGoldConfirmController();
    const answer = controller.confirm({ message: 'q' });
    render(controller);
    footerButtons()[0]?.props.onClick();
    await expect(answer).resolves.toBe(false);
  });

  it('answers no when the dialog is closed — the ×, Escape or a click outside', async () => {
    const controller = createGoldConfirmController();
    const answer = controller.confirm({ message: 'q' });
    render(controller);
    seen.dialog?.onClose();
    await expect(answer).resolves.toBe(false);
  });

  it('keeps one question at a time: a second ask answers the first «no»', async () => {
    const controller = createGoldConfirmController();
    const first = controller.confirm({ message: 'first' });
    const second = controller.confirm({ message: 'second' });
    await expect(first).resolves.toBe(false);
    expect(render(controller)).toContain('second');
    controller.answer(true);
    await expect(second).resolves.toBe(true);
  });

  it('ignores an answer when nothing is waiting', () => {
    const controller = createGoldConfirmController();
    expect(() => controller.answer(true)).not.toThrow();
    expect(controller.current()).toBeNull();
  });
});
