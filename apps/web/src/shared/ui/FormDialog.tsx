// The form-dialog frame: the shared `Dialog` with Cancel and Save. Administrative Affairs' own frame
// (administration-module-design §13.6 E, §19.8), shared since Marketing's dialogs need the same — a
// module imports no other module's code. That module keeps its name for it, with its own marks.
//
// A dialog that is FILLED IN keeps its typing: only the × and Escape close it
// (`dismissOnOutsideClick={false}`). Save stays ENABLED (`required-fields.tsx`): pressing it with a
// required value missing names what is missing in the banner and marks each box, and nothing is
// sent. A refusal from the server is said in the alert box above the fields in the reader's language
// (`errorMessage`, the shared `FRIENDLY` table); the field it names, if any, is worded beside that
// field by the dialog.
//
// AN ACT'S DIALOG says its own word on the confirm button («إرسال», «اعتماد», «رفض»), in the danger
// colour for an act that ends something. A confirm is disabled only for what no missing value
// explains, and the dialog says why beside it; a missing value still leaves the button enabled and
// names itself. Where the act's word is «إلغاء الطلب», the dismiss says «إغلاق», so «إلغاء» never
// stands twice.
//
// ONE PRESS AT A TIME (`usePress`): the confirm waits from the click until the press has been answered
// and the dialog has said so, not only while `busy`. The request is out a moment after the click, and
// answered a moment before the dialog knows: pressed again in either, the act was sent twice.
//
// A REFUSAL IS BROUGHT INTO VIEW when it lands: the confirm sits below a body that can scroll, so a
// refusal drawn at the top would otherwise be said out of sight, as the missing-fields banner
// already guards against for its own.
//
// THE FOCUS MOVES IN, AND COMES BACK. The shared `Dialog` moves no focus when it opens and keeps no
// Tab inside it (the platform's to fix for every dialog). Until it does, the frame does the first
// half: on open the focus goes to the body's first control the reader can see — or, where the body
// holds none, to the dialog's heading, never to the footer, whose confirm may be the danger one that
// one Enter would send. An act whose only box stands under words to be read before it opens on its
// heading too (`opensOnHeading`): the focus on that box would scroll them out of sight. On close it
// goes back to whatever held it when the dialog opened, if that is still on the page
// (`useOpenerFocus`, which a dialog drawn on the shared `Dialog` itself — a file's viewer and its
// removal — calls too).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '../../platform/localization/useT';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { MissingFieldsBanner, type RequiredFields } from './required-fields';

/** What may take the focus inside a dialog's body, as Operations' trap counts it. */
const CONTROLS =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Where the focus goes when a dialog opens: its body's first control the reader can see (a hidden
 * file input has no `offsetParent`), else its heading, made focusable for it — never the footer. A
 * link in the last opening's alert is no such control: the alert goes as the dialog opens again.
 * `onHeading` is a dialog's own word that it opens on its heading, whatever its body holds.
 */
export const openingFocus = (body: HTMLElement | null, onHeading = false): HTMLElement | null => {
  if (body === null) return null;
  const control = Array.from(body.querySelectorAll<HTMLElement>(CONTROLS)).find(
    (element) => element.offsetParent !== null && element.closest('[role="alert"]') === null,
  );
  if (control !== undefined && !onHeading) return control;
  const heading = body.closest('[role="dialog"]')?.querySelector<HTMLElement>('h2') ?? null;
  heading?.setAttribute('tabindex', '-1');
  return heading;
};

/**
 * Where the focus goes as a dialog closes: back to whatever held it as the dialog opened, while that
 * is still on the page and stays there; else to `fallback`, if there is one. Pure over stand-ins, so
 * a spec reaches it without a browser.
 */
export const closingFocus = <E extends { isConnected: boolean }>(
  opener: E | null,
  openerLeaves: boolean,
  fallback: E | null,
): E | null => (opener !== null && opener.isConnected && !openerLeaves ? opener : fallback);

/** What holds the focus now, if anything on the page does — never the page's body; no DOM, nothing. */
const focusedElement = (): HTMLElement | null => {
  if (typeof document === 'undefined' || typeof HTMLElement === 'undefined') return null;
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
};

/**
 * The focus's way back as a dialog closes (`closingFocus`). The opener is read in the render that
 * opens the dialog, before anything in it mounts: a footer button's `autoFocus` takes the focus as
 * it mounts, before any effect runs, so an effect would keep that button and lose the opener.
 * `openerLeaves` says, before a close, that the opener is going with it — a removed file's row
 * takes its own button — so the focus goes to `fallback`.
 */
export const useOpenerFocus = (
  open: boolean,
  fallback?: () => HTMLElement | null,
): { openerLeaves: () => void } => {
  const opener = useMemo(() => (open ? focusedElement() : null), [open]);
  const leaves = useRef(false);
  useEffect(() => {
    if (!open) return undefined;
    leaves.current = false;
    return () => closingFocus(opener, leaves.current, fallback?.() ?? null)?.focus();
  }, [open]);
  return {
    openerLeaves: () => {
      leaves.current = true;
    },
  };
};

/**
 * A press, out until what it does has ended: whether one is, and the way to make it, which sends nothing
 * while one is. A mutation's own `isPending` ends before the code that awaits it goes on, and a drawing may
 * come between the two, over a record that shows the act already.
 */
export const usePress = (): [boolean, (send: () => unknown) => Promise<void>] => {
  const [out, setOut] = useState(false);
  const pressing = useRef(false);
  return [
    out,
    async (send) => {
      if (pressing.current) return;
      pressing.current = true;
      setOut(true);
      try {
        await send();
      } finally {
        pressing.current = false;
        setOut(false);
      }
    },
  ];
};

export interface FormDialogProps {
  /**
   * The module's own mark on the frame's two landmarks, `data-<mark>-save` and
   * `data-<mark>-refusal`, for its specs and its browser checks.
   */
  mark: string;
  open: boolean;
  onClose: () => void;
  title: string;
  /** What the dialog is about — an edit names its record. */
  description?: string;
  /** The form's required values (`useRequiredFields`): the banner and the guard on Save. */
  required: RequiredFields;
  /** The save itself; it runs only once every required value is in. */
  onSave: () => unknown;
  busy: boolean;
  /** The server's refusal, already in the reader's language, or null. */
  error: string | null;
  /**
   * What the alert box draws in place of `error`'s plain text — the same words, with a document they
   * name drawn as one (P3.W1). `error` still says whether there is a refusal and brings it into
   * view: a node is new at every render, and would scroll the box back under the reader's typing.
   */
  errorContent?: ReactNode;
  size?: 'md' | 'lg';
  /** For a form whose drop-down lists open inside it. */
  tall?: boolean;
  /**
   * For an act whose only box stands under what is to be read first: it opens at its top, with the
   * focus on its heading, and not on the box.
   */
  opensOnHeading?: boolean;
  /** The act's own word on the confirm button, in the reader's language; «حفظ» when none. */
  saveLabel?: string;
  saveVariant?: 'primary' | 'danger';
  /** A state no value fills in keeps the act from being sent; the dialog says why beside it. */
  saveDisabled?: boolean;
  /** The dismiss's word, in the reader's language; «إلغاء» when none. */
  dismissLabel?: string;
  children: ReactNode;
}

export const FormDialog = ({
  mark,
  open,
  onClose,
  title,
  description,
  required,
  onSave,
  busy,
  error,
  errorContent,
  size,
  tall = false,
  opensOnHeading = false,
  saveLabel,
  saveVariant = 'primary',
  saveDisabled = false,
  dismissLabel,
  children,
}: FormDialogProps): JSX.Element => {
  const t = useT();
  const alertRef = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => {
    if (error !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  useOpenerFocus(open);
  useEffect(() => {
    if (!open) return undefined;
    // After the panel has drawn, as Operations' trap waits for it.
    const frame = requestAnimationFrame(() =>
      openingFocus(bodyRef.current, opensOnHeading)?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [open]);
  const [pressed, press] = usePress();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      dismissOnOutsideClick={false}
      tall={tall}
      {...(description === undefined ? {} : { description })}
      {...(size === undefined ? {} : { size })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {dismissLabel ?? t('common.cancel')}
          </Button>
          <Button
            variant={saveVariant}
            loading={busy || pressed}
            disabled={saveDisabled}
            onClick={required.guard(() => press(onSave))}
            {...{ [`data-${mark}-save`]: '' }}
          >
            {saveLabel ?? t('common.save')}
          </Button>
        </>
      }
    >
      <div ref={bodyRef} className="space-y-4">
        <MissingFieldsBanner missing={required.missing} attempt={required.attempt} />
        {error !== null && (
          <p
            ref={alertRef}
            role="alert"
            {...{ [`data-${mark}-refusal`]: '' }}
            className="whitespace-pre-line rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
          >
            {errorContent ?? error}
          </p>
        )}
        {children}
      </div>
    </Dialog>
  );
};
