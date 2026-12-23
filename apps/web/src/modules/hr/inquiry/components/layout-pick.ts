// Line by line, or the other way (cards of people, the path of one person): the reader's own choice,
// kept on this device for each page apart. It changes how things are laid out, never who is shown.
import { useState } from 'react';

export type LayoutPick = 'lines' | 'cards';
/** The people page and the person page: a choice on one says nothing about the other. */
export type LayoutPage = 'cards' | 'path';
export const layoutKey = (page: LayoutPage): string => `ecms.inquiry.layout.${page}`;

export const readLayout = (stored: string | null): LayoutPick =>
  stored === 'cards' ? 'cards' : 'lines';

export const useLayoutPick = (page: LayoutPage): [LayoutPick, (next: LayoutPick) => void] => {
  const [pick, setPick] = useState(() =>
    readLayout(typeof localStorage === 'undefined' ? null : localStorage.getItem(layoutKey(page))),
  );
  return [
    pick,
    (next) => {
      localStorage.setItem(layoutKey(page), next);
      setPick(next);
    },
  ];
};
