"""The picture of a VEHICLE LICENCE (رخصة تسيير) that is kept: the licence alone, upright, cut out.

The national ID card is found by its printed design (carddesign.py). The vehicle licence has its own
print, and one mark that does both jobs at once: the QR code printed in its lower left corner. A QR
code carries three finder squares, so the code is found at any angle AND says which way up it is;
and it sits at the same place on every licence, so it also says where the licence's edges are.

  * found: the edges are put where the QR code says, then each is moved to the licence's own edge
    when one is clearly seen near there (the same edge settling the ID card cut uses);
  * not found (no QR code: the other side, a blurred or covered code, not a licence): the photo is
    returned as it came. A licence cut along edges alone could stand on its head, and nobody would
    notice until it was needed.

No text is read and nothing printed is returned: geometry only, like the ID card cut.
"""

from __future__ import annotations

import cv2
import numpy as np

from .cardcut import NOT_WHOLE, CardCut, _laid_turn, lay_flat, settle_edges

#: The licence's corners measured from its QR code, in QR sides: x along the code's top edge, y down
#: its left edge, from the code's top-left corner. Measured on scans of real licences (the spread
#: between them is about 0.05 of a side, under 1 % of the licence's width).
LICENCE_LEFT, LICENCE_RIGHT = -0.31, 5.93
LICENCE_TOP, LICENCE_BOTTOM = -2.85, 1.14

#: The edges are looked for from this far inside where the QR code puts them (share of the licence's
#: width): settling only ever moves a side OUT, so it starts just inside.
SETTLE_INSET = 0.03
#: A settled corner further than this from where the QR code puts it (share of the licence's width)
#: is some other edge — a table line, the paper's own border — and the QR code's corners are kept.
SETTLE_AGREE = 0.05

#: Kept around a side settled on the licence's own edge, and around one placed from the QR code
#: alone: shares of the licence's width. The QR code puts an edge within about 1 %.
EDGE_MARGIN = 0.02
QR_MARGIN = 0.04

#: Smallest QR code worth trusting, in photo pixels per side: below it the licence is too small to
#: be of use, and the original shows that better than a cut does.
MIN_QR_SIDE = 40

#: Photos are looked at no larger than this (long side) when hunting the QR code; the cut itself is
#: made from the full photo.
QR_LOOK_LONG_SIDE = 2400


def _qr_detector():
    """The ArUco-based detector where this OpenCV has it (finds small and tilted codes better)."""
    if hasattr(cv2, "QRCodeDetectorAruco"):
        return cv2.QRCodeDetectorAruco()
    return cv2.QRCodeDetector()


def find_qr(photo: np.ndarray) -> np.ndarray | None:
    """The QR code's corners in `photo`, in the code's own order (TL, TR, BR, BL), or None.

    The order is the code's own, read from its finder squares, so it holds whichever way the photo
    was taken: the code's top edge runs from corner 0 to corner 1.
    """
    grey = cv2.cvtColor(photo, cv2.COLOR_BGR2GRAY) if photo.ndim == 3 else photo
    scale = min(1.0, QR_LOOK_LONG_SIDE / max(grey.shape[:2]))
    looks = [(grey, 1.0)]
    if scale < 1.0:
        looks.insert(0, (cv2.resize(grey, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA), scale))
    detector = _qr_detector()
    for image, factor in looks:
        ok, points = detector.detect(image)
        if ok and points is not None and np.asarray(points).size >= 8:
            corners = np.asarray(points, dtype=np.float64).reshape(-1, 2)[:4] / factor
            if _is_square(corners):
                return corners
    return None


def _is_square(corners: np.ndarray) -> bool:
    """Four corners that make a believable QR code: near-equal sides, of a usable size."""
    sides = [float(np.linalg.norm(corners[(i + 1) % 4] - corners[i])) for i in range(4)]
    return min(sides) >= MIN_QR_SIDE and max(sides) / max(min(sides), 1e-6) <= 1.35


def licence_from_qr(qr: np.ndarray) -> np.ndarray:
    """The licence's corners (TL, TR, BR, BL of the upright licence) where its QR code puts them."""
    across = ((qr[1] - qr[0]) + (qr[2] - qr[3])) / 2.0
    down = ((qr[3] - qr[0]) + (qr[2] - qr[1])) / 2.0
    origin = qr[0]
    spots = (
        (LICENCE_LEFT, LICENCE_TOP),
        (LICENCE_RIGHT, LICENCE_TOP),
        (LICENCE_RIGHT, LICENCE_BOTTOM),
        (LICENCE_LEFT, LICENCE_BOTTOM),
    )
    return np.array([origin + x * across + y * down for x, y in spots], dtype=np.float64)


def _inset(outline: np.ndarray, share: float) -> np.ndarray:
    """`outline` drawn in towards its centre by `share` of its width on every side."""
    width = float(np.linalg.norm(outline[1] - outline[0]))
    height = float(np.linalg.norm(outline[3] - outline[0]))
    across = (outline[1] - outline[0]) / max(width, 1e-6)
    down = (outline[3] - outline[0]) / max(height, 1e-6)
    step = share * width
    signs = ((1, 1), (-1, 1), (-1, -1), (1, -1))
    return np.array(
        [corner + sx * step * across + sy * step * down for corner, (sx, sy) in zip(outline, signs)]
    )


def _settle(photo: np.ndarray, placed: np.ndarray) -> tuple[np.ndarray, tuple[float, ...], bool]:
    """→ (the outline to cut along, the margins to keep, whether the licence's own edges were used)."""
    width = float(np.linalg.norm(placed[1] - placed[0]))
    try:
        settled = settle_edges(photo, _inset(placed, SETTLE_INSET).astype(np.float32))
    except Exception:  # noqa: BLE001 - the QR code's corners are a good answer on their own
        settled = None
    if settled is not None:
        corners, edges = settled
        corners = corners.astype(np.float64)
        agree = float(np.max(np.linalg.norm(corners - placed, axis=1))) <= SETTLE_AGREE * width
        if agree and sum(edge.clear for edge in edges) >= 3:
            margins = tuple(EDGE_MARGIN if edge.clear else QR_MARGIN for edge in edges)
            return corners, margins, True
    return placed, (QR_MARGIN,) * 4, False


def cut_vehicle_licence(photo: np.ndarray) -> CardCut:
    """The licence in `photo`, upright and cut out; or the photo as it came. Never raises."""
    try:
        return _cut_vehicle_licence(photo)
    except Exception:  # noqa: BLE001 - tidying a photo is never a reason to lose it
        return CardCut(photo, "kept", None, 0, False, notes=("failed",))


def _cut_vehicle_licence(photo: np.ndarray) -> CardCut:
    qr = find_qr(photo)
    if qr is None:
        return CardCut(photo, "kept", None, 0, False, notes=("qr-not-found",))
    placed = licence_from_qr(qr)
    outline, margins, own_edges = _settle(photo, placed)
    height, width = photo.shape[:2]
    beyond = NOT_WHOLE * float(np.linalg.norm(placed[1] - placed[0]))
    whole = bool(((placed >= -beyond) & (placed <= np.array([width, height]) - 1 + beyond)).all())
    return CardCut(
        image=lay_flat(photo, outline.astype(np.float32), margins),
        action="cut",
        side="licence",
        turned=_laid_turn(outline),
        upright_known=True,
        corners=[[round(float(x) / width, 4), round(float(y) / height, 4)] for x, y in outline],
        margins=margins,
        notes=("found-by-qr",)
        + (() if own_edges else ("edge-not-seen",))
        + (() if whole else ("card-not-whole-in-photo",)),
    )
