// The gold vault's «are you sure?» — the old system's own confirm, not the browser's.
//
// The standalone system never asked through `window.confirm`. Every destructive step opened its own
// modal (ToastHost.jsx + Modal.jsx): titled «تأكيد», the question, a grey «إلغاء», and a confirm
// button that carried the ACTION'S WORD — «حذف», «تراجع», «استرجاع», «توليد» — drawn red when the
// step destroys something. The word is the point: an operator reading «حذف» on the button knows
// what pressing it does without re-reading the sentence, and the red tells a delete from a key
// return at a glance. The browser's OK/Cancel, in the browser's language, says neither.
//
// It is built on the shared `Dialog` and `Button`, not drawn by hand, so it portals to <body> like
// every other dialog — which is where `html[data-module='gold']` reaches it — and closes the way they
// all do: the ×, Escape, or a click outside. Each of those is a «no», as the old modal's `onClose`
// was.
//
// The waiting question lives in a small controller outside React rather than in component state,
// for two reasons: `confirm()` must hand back the same promise however many renders happen while it
// is open, and the suite runs with no DOM — the controller is what its specs drive directly.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useT } from '../../../platform/localization/useT';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';

export interface GoldConfirmOptions {
  /** The question, already translated — the screen owns its own wording. */
  message: string;
  /** The action's word on the confirm button. Defaults to «تأكيد», the old modal's default. */
  confirmLabel?: string;
  /** A step that destroys or undoes something: the confirm button is red. */
  danger?: boolean;
  /** Defaults to «تأكيد». */
  title?: string;
}

/** A question on screen, and the promise its answer settles. */
export interface GoldConfirmRequest extends GoldConfirmOptions {
  settle: (answer: boolean) => void;
}

export interface GoldConfirmController {
  confirm: (options: GoldConfirmOptions) => Promise<boolean>;
  /** Answer the question on screen. A no-op when nothing is waiting. */
  answer: (value: boolean) => void;
  current: () => GoldConfirmRequest | null;
  subscribe: (listener: () => void) => () => void;
}

export const createGoldConfirmController = (): GoldConfirmController => {
  let pending: GoldConfirmRequest | null = null;
  const listeners = new Set<() => void>();
  const emit = (): void => listeners.forEach((listener) => listener());

  const answer = (value: boolean): void => {
    const request = pending;
    if (request === null) return;
    pending = null;
    request.settle(value);
    emit();
  };

  return {
    confirm: (options) =>
      new Promise<boolean>((resolve) => {
        // ONE question at a time. A second ask while the first is still open (a double-click on a
        // row's delete) takes its place, and the first is answered «no» rather than left hanging —
        // an unsettled promise is an `await` that never returns and a handler that never finishes.
        answer(false);
        pending = { ...options, settle: resolve };
        emit();
      }),
    answer,
    current: () => pending,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

/** The modal itself, for whichever controller is asking. */
export const GoldConfirmDialog = ({
  controller,
}: {
  controller: GoldConfirmController;
}): JSX.Element | null => {
  const t = useT();
  const request = useSyncExternalStore(
    controller.subscribe,
    controller.current,
    controller.current,
  );
  if (request === null) return null;
  const no = (): void => controller.answer(false);
  return (
    <Dialog
      open
      onClose={no}
      title={request.title ?? t('gold.common.confirmTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={no}>
            {t('gold.common.cancel')}
          </Button>
          <Button
            variant={request.danger === true ? 'danger' : 'primary'}
            onClick={() => controller.answer(true)}
          >
            {request.confirmLabel ?? t('common.confirm')}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        {request.message}
      </p>
    </Dialog>
  );
};

/**
 * `const { confirm, confirmElement } = useGoldConfirm();` — render `confirmElement` once, anywhere
 * in the page, and `await confirm({ message, confirmLabel, danger })` where `window.confirm` was.
 */
export const useGoldConfirm = (): {
  confirm: (options: GoldConfirmOptions) => Promise<boolean>;
  confirmElement: JSX.Element;
} => {
  const [controller] = useState(createGoldConfirmController);
  // A page that unmounts with the question still open (navigated away by the sidebar) answers it
  // «no», so the handler awaiting it finishes instead of waiting forever on a modal that is gone.
  useEffect(() => () => controller.answer(false), [controller]);
  return {
    confirm: controller.confirm,
    confirmElement: <GoldConfirmDialog controller={controller} />,
  };
};
