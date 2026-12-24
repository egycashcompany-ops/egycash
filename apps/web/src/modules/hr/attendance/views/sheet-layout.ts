// Rows, or punch cards: the reader's own choice, kept on this device. It changes how people are laid
// out, never who is shown.
import { useState } from 'react';

export type SheetLayout = 'rows' | 'cards';
const KEY = 'ecms.attendance.sheet.layout';

export const readSheetLayout = (stored: string | null): SheetLayout =>
  stored === 'cards' ? 'cards' : 'rows';

export const useSheetLayout = (): [SheetLayout, (next: SheetLayout) => void] => {
  const [pick, setPick] = useState(() =>
    readSheetLayout(typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)),
  );
  return [
    pick,
    (next) => {
      localStorage.setItem(KEY, next);
      setPick(next);
    },
  ];
};
