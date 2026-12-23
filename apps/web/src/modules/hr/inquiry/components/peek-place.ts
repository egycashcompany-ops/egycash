// Where the notes open: under the person, or over them when there is no room below; as wide as their
// card, against the edge the mark is on, and never off the screen. PURE.
export interface PeekPlace {
  top: number;
  left: number;
  width: number;
}

const GAP = 8;
const NARROWEST = 280;
const WIDEST = 420;

export const placePeek = ({
  anchor,
  height,
  view,
  rtl,
}: {
  anchor: { top: number; bottom: number; left: number; right: number };
  height: number;
  view: { width: number; height: number };
  rtl: boolean;
}): PeekPlace => {
  const width = Math.min(
    Math.max(anchor.right - anchor.left, NARROWEST),
    WIDEST,
    view.width - 2 * GAP,
  );
  const below = anchor.bottom + GAP;
  const above = anchor.top - GAP - height;
  const top = below + height + GAP <= view.height || above < GAP ? below : above;
  const wanted = rtl ? anchor.left : anchor.right - width;
  return { top, left: Math.min(Math.max(wanted, GAP), view.width - width - GAP), width };
};
