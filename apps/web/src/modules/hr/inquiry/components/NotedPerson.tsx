// A person on the list with notes on them: a mark with how many, and the newest ones shown while the
// mouse rests anywhere on the person («تظهر عند Hover على الكارت»). A finger and the keyboard have no
// hover, so the mark is a button that opens the same thing, and closes it again.
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { type InquiryListRowDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { formatNumber } from '../../../../shared/lib/format';
import { ChatIcon } from '../../../../shared/ui/icons';
import { NoteText } from './NoteText';
import { placePeek, type PeekPlace } from './peek-place';

/** A pointer crossing the page is not asking about everybody on its way. */
const OPEN_DELAY_MS = 250;

/** The one that is open, if any: opening another closes it. */
let closeOpen: (() => void) | null = null;

const Peek = ({
  id,
  anchor,
  notes: { count, latest },
}: {
  id: string;
  anchor: RefObject<HTMLElement | null>;
  notes: InquiryListRowDto['notes'];
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const panel = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<PeekPlace | null>(null);

  // It is drawn over everything, so nothing round the person can cut it off, and it follows them.
  useLayoutEffect(() => {
    const place = (): void => {
      if (anchor.current === null || panel.current === null) return;
      setAt(
        placePeek({
          anchor: anchor.current.getBoundingClientRect(),
          height: panel.current.offsetHeight,
          view: { width: window.innerWidth, height: window.innerHeight },
          rtl: getComputedStyle(panel.current).direction === 'rtl',
        }),
      );
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [anchor]);

  return createPortal(
    <div
      ref={panel}
      id={id}
      role="tooltip"
      style={at ?? { top: 0, left: 0, width: 320, visibility: 'hidden' }}
      className="pointer-events-none fixed z-50 animate-fade-in rounded-lg border border-slate-200 bg-white px-4 py-2 text-start shadow-elevated dark:border-slate-700 dark:bg-slate-900"
    >
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {latest.map((note) => (
          <li key={note.id} className="py-2.5">
            <NoteText note={note} brief />
          </li>
        ))}
      </ul>
      {count > latest.length && (
        <p className="border-t border-slate-100 py-2 text-[13px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
          {t('inquiry.notes.more', { n: formatNumber(count - latest.length, locale) })}
        </p>
      )}
    </div>,
    document.body,
  );
};

export const NotedPerson = ({
  name,
  notes,
  children,
}: {
  name: string;
  notes: InquiryListRowDto['notes'];
  children: ReactNode;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const id = useId();
  const anchor = useRef<HTMLLIElement>(null);
  const timer = useRef<number | undefined>(undefined);
  /** `held`: opened by a press, so the pointer leaving does not close it. */
  const [open, setOpen] = useState<'hover' | 'held' | null>(null);

  const close = useCallback((): void => {
    window.clearTimeout(timer.current);
    setOpen(null);
    if (closeOpen === close) closeOpen = null;
  }, []);
  const show = (how: 'hover' | 'held'): void => {
    window.clearTimeout(timer.current);
    if (closeOpen !== null && closeOpen !== close) closeOpen();
    closeOpen = close;
    setOpen(how);
  };
  useEffect(() => close, [close]);

  useEffect(() => {
    if (open === null) return undefined;
    const press = (e: PointerEvent): void => {
      if (!(e.target instanceof Node && anchor.current?.contains(e.target) === true)) close();
    };
    const escape = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('keydown', escape);
    };
  }, [open, close]);

  if (notes.count === 0) return <li className="iq-person">{children}</li>;
  const byMouse = (e: ReactPointerEvent, then: () => void): void => {
    if (e.pointerType === 'mouse') then();
  };
  return (
    <li
      ref={anchor}
      className="iq-person"
      data-noted
      onPointerEnter={(e) =>
        byMouse(e, () => {
          if (open === null) timer.current = window.setTimeout(() => show('hover'), OPEN_DELAY_MS);
        })
      }
      onPointerLeave={(e) =>
        byMouse(e, () => {
          if (open !== 'held') close();
        })
      }
    >
      {children}
      <button
        type="button"
        className="iq-mark"
        aria-expanded={open !== null}
        aria-describedby={open === null ? undefined : id}
        aria-label={t('inquiry.notes.of', { name, n: formatNumber(notes.count, locale) })}
        onClick={() => (open === 'held' ? close() : show('held'))}
        onBlur={() => {
          if (open === 'held') close();
        }}
      >
        <ChatIcon />
        {formatNumber(notes.count, locale)}
      </button>
      {open !== null && <Peek id={id} anchor={anchor} notes={notes} />}
    </li>
  );
};
