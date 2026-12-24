// The window the daily sheet opens over itself: a person's record, or a report's choices. It closes on
// Escape, the × and a press outside, and gives the focus back to what opened it.
import { useEffect, useRef, type ReactNode } from 'react';
import { useT } from '../../../../platform/localization/useT';
import { CloseIcon } from '../../../../shared/ui/icons';

export const SheetWindow = ({
  title,
  about,
  face,
  lists = false,
  footer,
  onClose,
  children,
}: {
  title: string;
  /** A quieter line under the title. */
  about: ReactNode;
  face?: ReactNode;
  /** It holds drop-down lists, which may open past its edge. */
  lists?: boolean;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}): JSX.Element => {
  const t = useT();
  const closer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const back = document.activeElement;
    closer.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      if (back instanceof HTMLElement) back.focus();
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // A `Dialog` opened over this window (a phone scan's map) answers its own Escape.
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[data-dialog-root]') === null) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="att fps fpo ds dsq" role="presentation">
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('common.close')}
        className="dsq-shade"
        onClick={onClose}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="att-window-title"
        className="dsq-box"
        data-lists={lists}
      >
        <header className="dsq-top">
          {face}
          <div>
            <h2 id="att-window-title">{title}</h2>
            <p>{about}</p>
          </div>
          <button
            ref={closer}
            type="button"
            className="dsq-x"
            aria-label={t('common.close')}
            onClick={onClose}
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </header>
        <div className="dsq-body">{children}</div>
        {footer !== undefined && <footer className="dsq-foot">{footer}</footer>}
      </section>
    </div>
  );
};
