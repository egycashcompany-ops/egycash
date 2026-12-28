// A button that opens a short menu of actions (the Topbar's menu, `platform/layout/Topbar.tsx`):
// «طباعة النوتس» with its three choices, Control's handover per bank, a route's options (§9.4,
// §9.7). Each item is a real button, so a print item's click is the user's click — the print tab
// is opened inside it (§8). Escape, or choosing an item, closes the menu and gives the focus back to
// its button (§9.10).
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../../../shared/lib/cn';
import { useOnClickOutside } from '../../../../shared/lib/useOnClickOutside';
import { Button, type ButtonProps } from '../../../../shared/ui/Button';
import { ChevronIcon } from '../../../../shared/ui/icons';
import { scrollBoxes } from '../../../../shared/ui/MultiSelect';

export interface MenuItem {
  key: string;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
}

/**
 * Pure: which side of its button a menu is held at, inside `boxes` — the screen and whatever clips
 * the button. The end, as every menu here; the start only when the end would take the menu past an
 * edge, as it did for «Print Notes» at the start of a line of its own on a phone.
 */
export const menuSide = (
  button: { left: number; right: number },
  width: number,
  boxes: readonly { left: number; right: number }[],
  rtl: boolean,
): 'start' | 'end' => {
  const left = Math.max(...boxes.map((box) => box.left));
  const right = Math.min(...boxes.map((box) => box.right));
  // How far the menu passes an edge, held at the button's left and at its right.
  const atLeft = Math.max(0, button.left + width - right);
  const atRight = Math.max(0, left - (button.right - width));
  const [atStart, atEnd] = rtl ? [atRight, atLeft] : [atLeft, atRight];
  return atStart < atEnd ? 'start' : 'end';
};

export const MenuButton = ({
  label,
  ariaLabel,
  items,
  variant = 'secondary',
  size = 'md',
  disabled = false,
  icon,
}: {
  label?: ReactNode;
  /** Required when `label` is an icon only (§9.10). */
  ariaLabel?: string;
  items: readonly MenuItem[];
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  disabled?: boolean;
  icon?: ReactNode;
}): JSX.Element => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOnClickOutside(ref, () => setOpen(false), open);
  const menuRef = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState<'start' | 'end'>('end');
  useLayoutEffect(() => {
    if (!open) return undefined;
    // Before the menu is seen, and again when the screen turns: the buttons wrap differently then.
    const place = (): void => {
      const box = ref.current;
      const menu = menuRef.current;
      if (box === null || menu === null) return;
      setSide(
        menuSide(
          box.getBoundingClientRect(),
          menu.offsetWidth,
          [{ left: 0, right: window.innerWidth }, ...scrollBoxes(box)],
          getComputedStyle(box).direction === 'rtl',
        ),
      );
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);
  return (
    <div
      className="relative"
      ref={ref}
      onKeyDown={(e) => {
        if (!open || e.key !== 'Escape') return;
        e.stopPropagation();
        setOpen(false);
        ref.current?.querySelector<HTMLButtonElement>('button[aria-haspopup]')?.focus();
      }}
    >
      <Button
        variant={variant}
        size={size}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        {...(ariaLabel === undefined ? {} : { 'aria-label': ariaLabel })}
        onClick={() => setOpen((v) => !v)}
      >
        {icon}
        {label}
        {label !== undefined && <ChevronIcon className="h-4 w-4" />}
      </Button>
      {open && (
        <div
          role="menu"
          ref={menuRef}
          className={cn(
            'absolute z-50 mt-1 min-w-56 rounded-lg border border-slate-200 bg-white py-1 shadow-elevated dark:border-slate-700 dark:bg-slate-800',
            side === 'end' ? 'end-0' : 'start-0',
          )}
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              disabled={item.disabled === true}
              onClick={() => {
                setOpen(false);
                // The item unmounts with the menu: its button takes the focus back first, so a
                // dialog the item opens returns the focus there when it closes (§9.10).
                ref.current?.querySelector<HTMLButtonElement>('button[aria-haspopup]')?.focus();
                item.onSelect();
              }}
              className={cn(
                'flex w-full items-center px-4 py-2 text-start text-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-slate-700',
                item.danger === true
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-700 dark:text-slate-200',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
