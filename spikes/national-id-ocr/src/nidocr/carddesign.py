"""Finding the card by its own printed design: the one thing every card has in the same place.

Every Egyptian ID card of a side carries the same print. On the front: the green title, the
pyramids and the Sphinx, the pattern along the bottom. On the back: the emblem on the left, the
eagle on the right, and the thick bars that start and end every barcode. Matched against a photo,
that print says exactly where the card's corners are and which way up it lies, whatever it lies
on: jeans, a patterned cloth, a page of writing, a white desk, with fingers over its edges. Looking
for the card's edges instead was right on plain tables and wrong on patterned ones, where the
pattern's own lines win, and on the back it stopped at the barcode and cut off the strip below it.

A design is a set of points on the card (SIFT keypoints, in a 1200 x 757 frame of the card) that
were found in the same place on several different cards: printed matter that differs from card to
card, the portrait, the name, the numbers, the address, the barcode's own data, is never among them.
Each file holds only those points and their descriptors: no picture of any card.

Without a design file for a side, `find` finds nothing and the caller falls back to the edges.
"""

from __future__ import annotations

import os
import threading
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

#: The card's frame: ID-1 proportions, 1200 px wide.
WIDTH, HEIGHT = 1200, 757
FRAME = np.float32([[0, 0], [WIDTH, 0], [WIDTH, HEIGHT], [0, HEIGHT]])

#: Where the design files are: `<side>.npz` with `points` (n x 2) and `descriptors` (n x 128).
DESIGNS = Path(os.environ.get("NIDOCR_CARD_DESIGNS", str(Path(__file__).resolve().parents[2] / "profiles" / "designs")))

#: Long sides the photo is searched at, in turn, until the card is clearly found. Small first: it is
#: fast, and it smooths away a fabric's weave (on a card lying on jeans, 51 points agreed at 1000 px
#: and none at 1400). Larger after, for a card that is only a small part of a big photo.
SEARCH_SIZES = (1000, 1600, 2400)
#: Features kept, and how faint one may be.
SEARCH_FEATURES = 5000
SEARCH_CONTRAST = 0.03
#: The photo is cut into this many squares along its long side, and each square may give only its
#: share of the features. Without it, a back's barcode, a dense random pattern, takes nearly all of
#: them, and the emblem and the eagle that say where the card is get none.
SEARCH_SPREAD = 24
#: Once roughly placed, the card is laid flat and matched again point by point, near where each
#: point belongs. Far more points agree then, and the corners land within a few pixels.
REFINE_FEATURES = 3500
REFINE_CONTRAST = 0.025

#: How many design points must agree for the card to count as found. Measured on real fronts in
#: hard made-up photos and on 80 photos of other things: a card was found with 13 to 241 points
#: agreeing at first (2 % under 41), anything else with at most 10.
LEAST_FOUND = 12
#: ...and, matched again on the flattened card, at least this many (cards 57 to 360).
LEAST_CONFIRMED = 50
#: So many agreeing make the side certain: the other side is not searched (anything else: at most 57).
SURE_CONFIRMED = 2 * LEAST_CONFIRMED
#: Proportions the found corners must have: ID-1 (1.59), seen at an angle.
CARD_SHAPE = (1.40, 1.80)

#: How far a side is looked for on either side of where the print puts it, as a share of the card's
#: width: the print sits within about 1 % of the cut edge, and the match within about 1 %.
OUTWARD_REACH = 0.022
#: A side is never moved further IN than this: a line printed near the edge must not pull it in.
INWARD_REACH = 0.010


@dataclass(frozen=True)
class Found:
    """A card found by its design."""

    #: The side whose design it matched: 'front' or 'back'.
    side: str
    #: Its corners in the photo, TL TR BR BL of the card standing upright.
    corners: np.ndarray
    #: For each side of the card (top, right, bottom, left): was its own edge seen?
    edges_seen: tuple[bool, bool, bool, bool]
    #: How many design points agreed.
    points: int
    #: Whether they covered the design. If not (part of the card hidden), the corners are rougher.
    sure: bool = True


_LOADED: dict[str, dict[str, np.ndarray] | None] = {}
_LOCK = threading.Lock()


def design(side: str) -> dict[str, np.ndarray] | None:
    """The design of one side, or None when there is no file for it."""
    with _LOCK:
        if side not in _LOADED:
            path = DESIGNS / f"{side}.npz"
            if path.is_file():
                with np.load(path) as data:
                    descriptors = data["descriptors"].astype(np.float32)
                    descriptors /= np.linalg.norm(descriptors, axis=1, keepdims=True) + 1e-9
                    points = data["points"].astype(np.float32)
                    _LOADED[side] = {"points": points, "descriptors": descriptors, "where": _near(points)}
            else:
                _LOADED[side] = None
        return _LOADED[side]


#: The flattened card is laid out with this margin (share of its width) when it is matched again.
CONFIRM_MARGIN = 0.04
#: ...and looked at only this close (px of the 1200 px frame) to the design's own points: what is
#: printed elsewhere, the writing and the barcode's data, differs from card to card anyway.
CONFIRM_NEAR = 24


def _near(points: np.ndarray) -> np.ndarray:
    """Mask of the flattened card (with CONFIRM_MARGIN) that is set near the design's points."""
    pad = CONFIRM_MARGIN * WIDTH
    mask = np.zeros((round(HEIGHT + 2 * pad), round(WIDTH + 2 * pad)), np.uint8)
    for x, y in np.round(points + pad).astype(int):
        cv2.circle(mask, (int(x), int(y)), CONFIRM_NEAR, 255, -1)
    return mask


def features(
    image: np.ndarray, most: int, contrast: float, *, where: np.ndarray | None = None, spread: int = 0
) -> tuple[np.ndarray, np.ndarray]:
    """SIFT points and RootSIFT descriptors (unit length, so likeness is a dot product).

    `where`: only where this mask is set. `spread`: the image cut into that many squares along its
    long side, each giving at most its share, so one busy part cannot take all `most` points.
    """
    grey = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
    grey = cv2.createCLAHE(2.0, (8, 8)).apply(grey)
    # Every point, then the strongest kept: OpenCV's own cap would keep them before applying the mask.
    keypoints, descriptors = cv2.SIFT_create(0, contrastThreshold=contrast).detectAndCompute(grey, where)
    if descriptors is None or len(keypoints) == 0:
        return np.zeros((0, 2), np.float32), np.zeros((0, 128), np.float32)
    order = np.argsort([-point.response for point in keypoints], kind="stable")
    if spread and len(order) > most:
        side = max(grey.shape) / spread
        share = max(4, round(2.5 * most / spread**2))
        taken: dict[tuple[int, int], int] = {}
        kept = []
        for index in order:
            x, y = keypoints[index].pt
            square = (int(x // side), int(y // side))
            if taken.get(square, 0) < share:
                taken[square] = taken.get(square, 0) + 1
                kept.append(index)
        order = np.array(kept, dtype=int)
    order = order[:most]
    keypoints, descriptors = [keypoints[index] for index in order], descriptors[order]
    if descriptors is None or len(keypoints) == 0:
        return np.zeros((0, 2), np.float32), np.zeros((0, 128), np.float32)
    descriptors = np.sqrt(descriptors / (descriptors.sum(axis=1, keepdims=True) + 1e-6)).astype(np.float32)
    return np.float32([point.pt for point in keypoints]), descriptors


def lay_out(image: np.ndarray, corners: np.ndarray, margin: float = 0.0) -> np.ndarray:
    """The card along `corners` in the design's frame, with `margin` (share of its width) around it."""
    pad = margin * WIDTH
    to_frame = cv2.getPerspectiveTransform(np.float32(corners), FRAME + np.float32(pad))
    big = float(np.linalg.norm(corners[1] - corners[0])) > WIDTH
    return cv2.warpPerspective(
        image, to_frame, (round(WIDTH + 2 * pad), round(HEIGHT + 2 * pad)),
        flags=cv2.INTER_AREA if big else cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE,
    )


def _fit(source: np.ndarray, target: np.ndarray, tolerance: float) -> tuple[np.ndarray | None, np.ndarray]:
    if len(source) < 8:
        return None, np.zeros(len(source), bool)
    matrix, inliers = cv2.findHomography(source, target, cv2.USAC_MAGSAC, tolerance, maxIters=5000, confidence=0.9999)
    if matrix is None:
        return None, np.zeros(len(source), bool)
    return matrix, inliers.ravel().astype(bool)


def _mutual_likes(likeness: np.ndarray, ratio: float) -> tuple[np.ndarray, np.ndarray]:
    """Rows whose best column is clearly better than their second best → (rows, their columns)."""
    two = np.argpartition(-likeness, 1, axis=1)[:, :2]
    values = np.take_along_axis(likeness, two, 1)
    order = values.argmax(axis=1)
    rows = np.arange(len(likeness))
    best, second = 2 - 2 * values[rows, order], 2 - 2 * values[rows, 1 - order]
    clear = best < ratio**2 * second
    return np.flatnonzero(clear), two[rows, order][clear]


#: Points agreeing at which a search stops trying larger sizes.
CLEARLY_THERE = 40


def _search(designs: dict[str, dict[str, np.ndarray]], photo: np.ndarray) -> dict[str, tuple[np.ndarray, int]]:
    """Where each side's design is in the photo, roughly → {side: (corners, points agreeing)}.

    Both sides are matched against the same points of the photo: finding them is the slow part.
    """
    best: dict[str, tuple[np.ndarray, int]] = {}
    searched_whole = False
    for long_side in SEARCH_SIZES:
        scale = min(1.0, long_side / max(photo.shape[:2]))
        if searched_whole:
            break
        searched_whole = scale == 1.0
        view = cv2.resize(photo, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else photo
        points, descriptors = features(view, SEARCH_FEATURES, SEARCH_CONTRAST, spread=SEARCH_SPREAD)
        if len(points) < 20:
            continue
        for side, known in designs.items():
            likeness = known["descriptors"] @ descriptors.T
            mine, theirs = _mutual_likes(likeness, 0.82)
            theirs_back, mine_back = _mutual_likes(likeness.T, 0.75)
            pairs = np.array(sorted(set(zip(mine.tolist(), theirs.tolist())) | set(zip(mine_back.tolist(), theirs_back.tolist()))))
            if len(pairs) < 8:
                continue
            matrix, inliers = _fit(known["points"][pairs[:, 0]], points[pairs[:, 1]] / scale, 4.0 / scale)
            if matrix is None:
                continue
            corners = cv2.perspectiveTransform(FRAME[None], matrix)[0]
            agreeing = len(set(pairs[inliers, 0].tolist()))
            if cv2.isContourConvex(corners) and cv2.contourArea(corners) > 2000 and agreeing > best.get(side, (None, 0))[1]:
                best[side] = (corners, agreeing)
        if any(agreeing >= CLEARLY_THERE for _, agreeing in best.values()):
            break
    return best


def _nearest_alike(points: np.ndarray, descriptors: np.ndarray, others: np.ndarray, their_descriptors: np.ndarray, reach: float, worst: float) -> np.ndarray:
    """For each point, the most alike of `others` within `reach` of it; -1 where none is alike enough."""
    found = np.full(len(points), -1)
    cells: dict[tuple[int, int], list[int]] = {}
    for index, cell in enumerate(map(tuple, (others // reach).astype(int))):
        cells.setdefault(cell, []).append(index)
    groups: dict[tuple[int, int], list[int]] = {}
    for index, cell in enumerate(map(tuple, (points // reach).astype(int))):
        groups.setdefault(cell, []).append(index)
    for (x, y), mine in groups.items():
        near = [index for dx in (-1, 0, 1) for dy in (-1, 0, 1) for index in cells.get((x + dx, y + dy), ())]
        if not near:
            continue
        mine_, near_ = np.array(mine), np.array(near)
        distance = 2 - 2 * descriptors[mine_] @ their_descriptors[near_].T
        distance[np.linalg.norm(points[mine_][:, None] - others[near_][None], axis=2) > reach] = 9.0
        best = distance.argmin(axis=1)
        alike = distance[np.arange(len(mine_)), best] < worst
        found[mine_[alike]] = near_[best[alike]]
    return found


#: The points that agree must spread over at least this share of the design's own extent, across
#: and down. A fit held up by one end of the card alone (fingers over the other end) can tilt that
#: other end by several per cent, and the cut would run through the card there.
COVERAGE = 0.5


#: The exact look normally moves a corner by under 1.4 % of the card's width (9 in 10). When it
#: moves one further than this, one look is wrong: on 300 hard photos the rough one was more often
#: right, and the cut is then made with wider strips kept.
AGREE = 0.025


def _covers(design: np.ndarray, used: np.ndarray) -> bool:
    """Do the agreeing points reach across and down the design, not just one end of it?"""
    if len(used) < 8:
        return False
    for axis in (0, 1):
        low, high = np.percentile(design[:, axis], (5, 95))
        used_low, used_high = np.percentile(used[:, axis], (5, 95))
        if used_high - used_low < COVERAGE * (high - low):
            return False
    return True


def _confirm(known: dict[str, np.ndarray], photo: np.ndarray, corners: np.ndarray) -> tuple[np.ndarray, int, bool]:
    """The rough corners made exact: matched again on the flattened card.

    → (corners, points agreeing, whether they cover the design). When they do not, the rough
    corners are kept: they came from points all over the photo, these from one end of the card.
    """
    agreeing, reach, covered = 0, 22.0, False
    for _ in range(2):
        flat = lay_out(photo, corners, CONFIRM_MARGIN)
        points, descriptors = features(flat, REFINE_FEATURES, REFINE_CONTRAST, where=known["where"])
        points = points - CONFIRM_MARGIN * WIDTH
        if len(points) < 30:
            break
        match = _nearest_alike(known["points"], known["descriptors"], points, descriptors, reach, 0.55)
        matched = match >= 0
        matrix, inliers = _fit(known["points"][matched], points[match[matched]], 2.5)
        if matrix is None or int(inliers.sum()) <= agreeing:
            break  # a second look that agrees less is no better than the first
        if not _covers(known["points"], known["points"][matched][inliers]):
            if not covered:
                agreeing = int(inliers.sum())  # the design is there; where exactly, these cannot say
            break
        agreeing, covered = int(inliers.sum()), True
        to_photo = cv2.getPerspectiveTransform(FRAME, np.float32(corners))
        corners = cv2.perspectiveTransform(cv2.perspectiveTransform(FRAME[None], matrix), to_photo)[0]
        reach = 10.0
    return corners, agreeing, covered


def _proportions(corners: np.ndarray) -> float:
    sides = [float(np.linalg.norm(corners[(i + 1) % 4] - corners[i])) for i in range(4)]
    return (sides[0] + sides[2]) / max(sides[1] + sides[3], 1e-6)


def _meet(first: tuple[np.ndarray, np.ndarray], second: tuple[np.ndarray, np.ndarray]) -> np.ndarray:
    (a, b), (c, d) = first, second
    r, s = b - a, d - c
    return a + r * ((c - a)[0] * s[1] - (c - a)[1] * s[0]) / (r[0] * s[1] - r[1] * s[0])


def settle(photo: np.ndarray, corners: np.ndarray) -> tuple[np.ndarray, tuple[bool, bool, bool, bool]]:
    """Each side moved onto the card's own edge, where one runs along it near where the print says.

    → (corners, for each side whether its edge was seen). A side whose edge is not seen (a white card
    on a white desk, fingers along it, the photo's own border) stays where the print puts it.
    """
    pad = 0.06
    flat = lay_out(photo, corners, pad)
    lab = cv2.cvtColor(cv2.GaussianBlur(flat, (0, 0), 1.6), cv2.COLOR_BGR2LAB).astype(np.float32)
    offset = pad * WIDTH
    out_reach, in_reach = round(OUTWARD_REACH * WIDTH), round(INWARD_REACH * WIDTH)
    span = np.arange(-out_reach - 3, out_reach + 4)
    to_photo = cv2.getPerspectiveTransform(FRAME + np.float32(offset), np.float32(corners))
    height, width = photo.shape[:2]
    along = np.linspace(0.07, 0.93, 90)
    box = FRAME + offset
    lines, seen = [], []
    for index in range(4):
        start, end = box[index], box[(index + 1) % 4]
        direction = (end - start) / np.linalg.norm(end - start)
        outward = np.array([direction[1], -direction[0]])
        samples = (start + along[:, None] * (end - start))[:, None] + span[None, :, None] * outward
        colours = cv2.remap(lab, samples[..., 0].astype(np.float32), samples[..., 1].astype(np.float32), cv2.INTER_LINEAR)
        change = np.minimum(np.linalg.norm(colours[:, 6:] - colours[:, :-6], axis=2), 45.0)
        # Beyond the photo's own border there is nothing to see: those points say nothing.
        where = cv2.perspectiveTransform(samples[:, 3:-3].reshape(-1, 1, 2).astype(np.float32), to_photo)
        where = where.reshape(len(along), -1, 2)
        inside = (where[..., 0] > 2) & (where[..., 0] < width - 3) & (where[..., 1] > 2) & (where[..., 1] < height - 3)
        change[~inside] = 0.0
        best = None
        for first in range(-in_reach, out_reach + 1, 2):
            for tilt in range(-8, 9, 2):
                last = first + tilt
                if not -in_reach <= last <= out_reach:
                    continue
                columns = np.round(first + along * tilt).astype(int) + out_reach
                values = change[np.arange(len(along)), columns]
                score = np.median(values) + 0.5 * np.percentile(values, 25) - 0.10 * abs(first + last) / 2
                if best is None or score > best[0]:
                    best = (score, first, last, float(np.median(values)))
        surface = float(np.median(change[inside])) if inside.any() else 0.0
        clear = best is not None and best[3] > max(7.0, 2.0 * surface)
        first, last = (best[1], best[2]) if clear else (0, 0)
        seen.append(bool(clear))
        lines.append((start + first * outward, end + last * outward))
    settled = np.float32([_meet(lines[(i - 1) % 4], lines[i]) for i in range(4)])
    return cv2.perspectiveTransform(settled[None], to_photo)[0], tuple(seen)  # type: ignore[return-value]


def find(photo: np.ndarray, sides: tuple[str, ...] = ("front", "back")) -> Found | None:
    """The card, found by the design of one of `sides` (the first is tried first when both are
    there). None when no design is clearly there."""
    designs = {side: known for side in sides if (known := design(side)) is not None}
    searched = _search(designs, photo) if designs else {}
    order = sorted(searched, key=lambda side: (-searched[side][1], sides.index(side)))
    best: Found | None = None
    for side in order:
        rough, agreeing = searched[side]
        if agreeing < LEAST_FOUND:
            continue
        corners, confirmed, covered = _confirm(designs[side], photo, rough)
        moved = max(float(np.linalg.norm(a - b)) for a, b in zip(corners, rough)) / float(np.linalg.norm(rough[1] - rough[0]))
        if moved > AGREE:
            corners, covered = rough, False  # the two looks disagree: the rough one was right more often
        if confirmed < LEAST_CONFIRMED or not CARD_SHAPE[0] <= _proportions(corners) <= CARD_SHAPE[1]:
            continue
        if best is None or confirmed > best.points:
            settled, seen = settle(photo, corners)
            best = Found(side, settled, seen, confirmed, covered)
        if confirmed >= SURE_CONFIRMED and covered:
            break  # clearly this side: confirming the other would only cost time
    return best
