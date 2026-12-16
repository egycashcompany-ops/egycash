"""The picture of the card that is KEPT: the card alone, upright, at the photo's own size.

`extract` already finds the card, lays it flat and turns it, to read it. What it shows of that is a
small preview cut a hair INSIDE the edges. This module makes the copy that is filed instead, and
its rules are different, because a bad read can be corrected and a bad cut cannot be seen:

  * nothing of the card is lost: the cut runs OUTSIDE the edges, by `KEEP_MARGIN`;
  * nothing is shrunk: the card keeps the most pixels any of its sides has in the photo;
  * when in doubt, leave it: a photo is cut only when the outline is believable as the card's, and
    turned only when the card itself says which way is up. Otherwise it is returned as it came.

No text is read here, so it needs no model and takes a fraction of a second.
"""

from __future__ import annotations

import itertools
from dataclasses import dataclass, field

import cv2
import numpy as np

from . import carddesign
from .geometry import (
    ID1_ASPECT,
    REFINE_LONG_SIDE,
    _meet,
    _view,
    find_card_outline,
    orient_landscape,
)
from .orientation import barcode_turn, face_turn, looks_like_back, turn

#: Photo kept around the card, as a share of its size. The outline lands within 1-2 % of the real
#: edge; this keeps the whole card, rounded corners included, with a thin strip of what it lies on.
KEEP_MARGIN = 0.03

#: Kept around a side whose edge is not clear (a pale card on a pale table): a wider strip of table
#: is untidy, a missing strip of card is a loss.
UNSURE_MARGIN = 0.12

#: How far outside a side the card's real edge is looked for, as a share of the card's long side.
#: The outline is drawn to the STRONGEST edge near it, and on the back that is often the barcode's:
#: the white strip below the barcode is 4-5 % of the card, and it was cut off.
OUTWARD_REACH = 0.10
#: Width of the strips compared on either side of a possible edge. Wide enough to average a printed
#: page or a checked cloth into one colour, so their own lines are not taken for the card's edge.
STRIP = 0.02
#: Colour difference (Lab units) between the two strips that makes it an edge. On a smooth surface
#: far less is needed than on a busy one, and a pale card on a pale table has no more to give: it is
#: `EDGE_OVER_NOISE` times what the surface itself does, kept between these two.
EDGE_MIN = (3.5, 8.0)
EDGE_OVER_NOISE = 2.5
#: How far one end of the edge may be from where the other end puts it.
TILT = 0.03
#: Points looked at along a side, and how many edges of one side are weighed against each other.
SAMPLES = 48
MAX_EDGES = 3

#: What lies beyond an edge must differ this much (Lab units) from the card's own stock beside it.
#: Closer than that, the "edge" may be something printed on the card, with more card beyond it.
STOCK_DIFFERENCE = 12.0

#: The proportions an outline must have to be the card's: ID-1, with room for perspective.
CARD_ASPECT = (1.42, 1.76)
#: How many of the four sides must clearly be where the card ends. A face alone is not enough to cut
#: along: the finder can build a "card" around a face imagined in a pattern, which has no edges.
MIN_CLEAR = 3
#: The same for turning the whole photo, which loses nothing but must not go the wrong way.
MIN_CLEAR_TO_TURN = 2

#: The card must be at least this many pixels wide to be worth cutting out: below it, the photo is
#: too poor for anyone, and the original shows that better than a cut does.
MIN_CARD_WIDTH = 240


@dataclass(frozen=True)
class CardCut:
    """What became of one photo."""

    image: np.ndarray
    #: 'cut' (straightened, cut out, upright), 'turned' (the whole photo, stood upright) or 'kept'
    #: (the photo exactly as it came).
    action: str
    #: Which side the card showed: 'front', 'back', or None when it could not be told.
    side: str | None
    #: Clockwise turn the photo needed for the card to stand upright: 0, 90, 180 or 270.
    turned: int
    #: Is `turned` what the card itself said (its face, its barcode), or only left as it was?
    upright_known: bool
    #: The card's corners in the photo (TL, TR, BR, BL of the upright card), shares of its size.
    corners: list[list[float]] | None = None
    #: What was kept around the card: top, right, bottom, left, shares of its width.
    margins: tuple[float, ...] | None = None
    #: Why it was not cut, or what was not certain. Geometry only, never anything printed.
    notes: tuple[str, ...] = field(default_factory=tuple)


def _sides(outline: np.ndarray) -> tuple[float, float]:
    """The longer of the two long sides and the longer of the two short ones, in photo pixels."""
    top, right = np.linalg.norm(outline[1] - outline[0]), np.linalg.norm(outline[2] - outline[1])
    bottom, left = np.linalg.norm(outline[2] - outline[3]), np.linalg.norm(outline[3] - outline[0])
    return float(max(top, bottom)), float(max(left, right))


def _proportions(outline: np.ndarray) -> float:
    top, right = np.linalg.norm(outline[1] - outline[0]), np.linalg.norm(outline[2] - outline[1])
    bottom, left = np.linalg.norm(outline[2] - outline[3]), np.linalg.norm(outline[3] - outline[0])
    return float((top + bottom) / max(left + right, 1e-6))


def _strip_contrast(colours: np.ndarray, strip: int) -> np.ndarray:
    """Along each row of colours: how much the `strip` before a point differs from the one after it."""
    total = np.cumsum(np.pad(colours, ((0, 0), (1, 0), (0, 0))), axis=1)
    mean = (total[:, strip:] - total[:, :-strip]) / strip
    return np.linalg.norm(mean[:, strip:] - mean[:, :-strip], axis=2)


@dataclass(frozen=True)
class Edge:
    """A place one side of the card may be."""

    #: A point on it and its direction, in the shrunk copy's pixels.
    line: tuple[np.ndarray, np.ndarray]
    #: Does the card clearly end here: an edge, with something beyond it that is not card?
    clear: bool
    #: Is it the outermost edge near this side? One further in is only taken with a wide margin.
    outermost: bool = True


def _corners(lines: list[tuple[np.ndarray, np.ndarray]]) -> np.ndarray | None:
    """Where four sides (top, right, bottom, left) meet: TL, TR, BR, BL."""
    corners = [_meet(lines[(index - 1) % 4], lines[index]) for index in range(4)]
    if any(corner is None for corner in corners):
        return None
    found = np.asarray(corners)
    return found if cv2.isContourConvex(found.astype(np.float32)) else None


def _choose(sides: list[list[Edge]]) -> tuple[np.ndarray, list[Edge]] | None:
    """One place for each side: the outermost, unless that is not a card's shape.

    On a checked cloth or a printed page the outermost "edge" can be the pattern's own. The card's
    proportions are known, so the fewest sides are moved back in that restore them.
    """
    best: tuple[tuple[int, float], np.ndarray, list[Edge]] | None = None
    for picked in itertools.product(*sides):
        corners = _corners([edge.line for edge in picked])
        if corners is None:
            continue
        shape = _proportions(corners)
        if not CARD_ASPECT[0] <= shape <= CARD_ASPECT[1]:
            continue
        cost = (sum(not edge.outermost for edge in picked), abs(float(np.log(shape / ID1_ASPECT))))
        if best is None or cost < best[0]:
            best = (cost, corners, list(picked))
    return None if best is None else (best[1], best[2])


def _stock(lab: np.ndarray, located: np.ndarray) -> np.ndarray:
    """The colour of the card's own stock: the lighter part of what is inside the outline."""
    mask = np.zeros(lab.shape[:2], np.uint8)
    cv2.fillPoly(mask, [np.round(located).astype(np.int32)], 255)
    inside = lab[mask > 0]
    if len(inside) == 0:
        return np.zeros(3)
    return np.median(inside[inside[:, 0] >= np.percentile(inside[:, 0], 60)], axis=0)


def _card_ends(colours: np.ndarray, at: np.ndarray, strip: int, card: np.ndarray) -> bool:
    """Is the photo just beyond the edge clearly not the card's stock?

    It is compared with the stock beside it, which has the same light on it, and with the whole
    card's: beside the barcode there is no stock, and the white strip below it was taken for table.
    `colours`: samples across the side, one row per point along it; `at`: the edge's column in each.
    """
    rows = np.arange(len(colours))[:, None]
    last = colours.shape[1] - 1
    beyond = colours[rows, np.clip(at[:, None] + np.arange(2, strip + 2), 0, last)].mean(axis=1)
    inside = colours[rows, np.clip(at[:, None] - np.arange(2, strip + 2), 0, last)].mean(axis=1)
    # Beside the edge the card is stock and print; the stock is the lighter part of it.
    stock = np.median(inside[inside[:, 0] >= np.percentile(inside[:, 0], 66)], axis=0)
    return all(
        float(np.median(np.linalg.norm(beyond - reference, axis=1))) >= STOCK_DIFFERENCE
        for reference in (stock, card)
    )


def settle_edges(photo: np.ndarray, outline: np.ndarray) -> tuple[np.ndarray, list[Edge]] | None:
    """The outline with each side moved out to the last edge near it, and what is known of each.

    Sides are in corner order: top, right, bottom, left. A side never moves in, and never past the
    photo's own border. None when no choice of edges has a card's proportions.
    """
    lab, scale = _view(photo, "lab3", REFINE_LONG_SIDE)
    height, width = lab.shape[:2]
    located = outline.astype(np.float64) * scale
    centre = located.mean(axis=0)
    long_side = max(_sides(located))
    strip = max(2, round(STRIP * long_side))
    reach = max(4, round(OUTWARD_REACH * long_side))
    inside = strip + max(1, round(0.01 * long_side))
    offsets = np.arange(-inside, reach + strip + 1, dtype=np.float64)
    along = np.linspace(0.08, 0.92, SAMPLES)
    card = _stock(lab, located)
    sides = []
    for index in range(4):
        start, end = located[index], located[(index + 1) % 4]
        direction = (end - start) / max(float(np.linalg.norm(end - start)), 1e-6)
        normal = np.array([-direction[1], direction[0]])
        if np.dot(normal, centre - (start + end) / 2) > 0:
            normal = -normal  # pointing out of the card
        points = (start + along[:, None] * (end - start))[:, None, :] + offsets[None, :, None] * normal
        colours = cv2.remap(
            lab, points[..., 0].astype(np.float32), points[..., 1].astype(np.float32),
            cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE,
        )
        choices = []
        for rank, (from_start, from_end) in enumerate(_edges_along(colours, offsets, along, strip, long_side)):
            at = np.round(from_start + along * (from_end - from_start) - offsets[0]).astype(int)
            a, b = start + max(0.0, from_start) * normal, end + max(0.0, from_end) * normal
            line = (a, (b - a) / max(float(np.linalg.norm(b - a)), 1e-6))
            choices.append(Edge(line, _card_ends(colours, at, strip, card), outermost=rank == 0))
        sides.append(choices or [Edge((start, direction), clear=False)])
    chosen = _choose(sides)
    if chosen is None:
        return None
    corners, edges = chosen
    corners[:, 0] = np.clip(corners[:, 0], min(0.0, located[:, 0].min()), max(width, located[:, 0].max()))
    corners[:, 1] = np.clip(corners[:, 1], min(0.0, located[:, 1].min()), max(height, located[:, 1].max()))
    return (corners / scale).astype(np.float32), edges


def _edges_along(
    colours: np.ndarray, offsets: np.ndarray, along: np.ndarray, strip: int, long_side: float
) -> list[tuple[float, float]]:
    """Edges near one side, outermost first → (distance out at its start, at its end), in pixels."""
    contrast = _strip_contrast(colours.astype(np.float64), strip)
    # contrast[:, k] is the edge at offsets[k + strip]; the first one looked at is just inside.
    first, steps = float(offsets[strip]), contrast.shape[1]
    rows = np.arange(len(along))[:, None]
    found: list[tuple[float, float, float]] = []  # where, how strong, tilt
    for tilt in np.linspace(-TILT, TILT, 13) * long_side:
        columns = np.arange(steps)[None, :] + np.round(tilt * (along - 0.5)).astype(int)[:, None]
        valid = (columns >= 0) & (columns < steps)
        values = np.where(valid, contrast[rows, np.clip(columns, 0, steps - 1)], 0.0)
        # Two thirds of the side must show the edge: a finger or a glare may hide the rest.
        profile = np.percentile(values, 33, axis=0)
        least = float(np.clip(EDGE_OVER_NOISE * np.median(profile), *EDGE_MIN))
        for k in range(steps):
            near = profile[max(0, k - strip):k + strip + 1]
            if profile[k] >= least and profile[k] >= near.max():
                found.append((first + k, float(profile[k]), float(tilt)))
    # The same edge shows at several tilts: the sharpest of them is the one that lies along it.
    kept: list[tuple[float, float, float]] = []
    for edge in sorted(found, key=lambda item: item[1], reverse=True):
        if all(abs(edge[0] - other[0]) > strip for other in kept):
            kept.append(edge)
    kept.sort(key=lambda item: item[0], reverse=True)
    return [(at - tilt / 2, at + tilt / 2) for at, _, tilt in kept[:MAX_EDGES]]


def lay_flat(
    photo: np.ndarray, outline: np.ndarray, margins: tuple[float, float, float, float] = (KEEP_MARGIN,) * 4
) -> np.ndarray:
    """The card along `outline`, flat, at ID-1 proportions, with some of the photo kept around it.

    `margins`: top, right, bottom, left, as shares of the card's width.
    """
    across, down = _sides(outline)
    # Whichever side has the most pixels sets the size: no part of the card is ever shrunk.
    width = round(max(across, down * ID1_ASPECT))
    height = round(width / ID1_ASPECT)
    above, after, below, before = (round(margin * width) for margin in margins)
    target = np.float32(
        [[before, above], [before + width, above], [before + width, above + height], [before, above + height]]
    )
    return cv2.warpPerspective(
        photo,
        cv2.getPerspectiveTransform(outline.astype(np.float32), target),
        (width + before + after, height + above + below),
        flags=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_REPLICATE,
    )


def _laid_turn(outline: np.ndarray) -> int:
    """The clockwise turn of the photo that laying the card flat along `outline` already makes."""
    dx, dy = (outline[1] - outline[0]).astype(float)
    along = round(float(np.degrees(np.arctan2(dy, dx))) / 90.0) % 4 * 90
    return (360 - along) % 360


def _which_way_up(flat: np.ndarray) -> tuple[int | None, str | None]:
    """→ (0 or 180: the turn that stands the flat card upright, or None; the side it showed).

    The front is told by its face and the back by its barcode. Each can be imagined in the other's
    print, so when both are seen neither is believed.
    """
    face = face_turn(flat, turns=(0, 180))
    barcode = barcode_turn(flat) if looks_like_back(flat) else None
    # A flat card is upright or upside down: a barcode "pointing" sideways is not the barcode.
    barcode = barcode if barcode in (0, 180) else None
    if (face is None) == (barcode is None):
        return None, None
    return (face, "front") if face is not None else (barcode, "back")


def cut_card(photo: np.ndarray, side: str = "") -> CardCut:
    """The card in `photo`, upright and cut out whole; or the photo as it came. Never raises.

    `side`: the box it was uploaded in, 'front' or 'back'. Only a hint: people mix them up, so what
    the card itself shows wins.
    """
    try:
        return _cut_card(photo, side)
    except Exception:  # noqa: BLE001 - tidying a photo is never a reason to lose it
        return CardCut(photo, "kept", None, 0, False, notes=("failed",))


#: Kept around a side whose own edge was seen next to the matched print, and around one whose edge
#: was not (the print alone puts it within about 1 %): shares of the card's width.
DESIGN_MARGIN = 0.012
DESIGN_UNSEEN_MARGIN = 0.03
#: ...and around every side when the print was matched at one end of the card only (fingers or a
#: glare over the rest): its corners are then good to a few per cent, not to one.
DESIGN_UNSURE_MARGIN = 0.05
#: A corner further than this (share of the card's width, about 2 mm) beyond the photo's border means
#: part of the card was not photographed: the cut cannot show it, and says so. The corners are
#: rounded, so a card whose corner only touches the border already has its corner point 1.4 % out.
NOT_WHOLE = 0.025


def _by_design(photo: np.ndarray, side: str) -> CardCut | None:
    """The card found by its printed design, which also says which way up it is. None if not seen."""
    sides = ("back", "front") if side == "back" else ("front", "back")
    found = carddesign.find(photo, sides)
    if found is None:
        return None
    height, width = photo.shape[:2]
    margins = tuple(DESIGN_MARGIN if seen else DESIGN_UNSEEN_MARGIN for seen in found.edges_seen)
    if not found.sure:
        margins = tuple(max(margin, DESIGN_UNSURE_MARGIN) for margin in margins)
    # Part of the card beyond the photo's own border: the photo should be taken again.
    beyond = NOT_WHOLE * float(np.linalg.norm(found.corners[1] - found.corners[0]))
    whole = bool(((found.corners >= -beyond) & (found.corners <= np.array([width, height]) - 1 + beyond)).all())
    return CardCut(
        image=lay_flat(photo, found.corners, margins),
        action="cut",
        side=found.side,
        turned=_laid_turn(found.corners),
        upright_known=True,
        corners=[[round(float(x) / width, 4), round(float(y) / height, 4)] for x, y in found.corners],
        margins=margins,
        notes=("found-by-design",)
        + (() if all(found.edges_seen) else ("edge-not-seen",))
        + (() if found.sure else ("card-partly-hidden",))
        + (() if whole else ("card-not-whole-in-photo",)),
    )


def _cut_card(photo: np.ndarray, side: str) -> CardCut:
    by_design = _by_design(photo, side)
    if by_design is not None:
        return by_design
    found: list[tuple[np.ndarray, list[Edge]]] = []
    refused = "card-not-found"
    # The hint first, then the other side: people put the two photos in the wrong boxes.
    for attempt in ("back", "front") if side == "back" else ("front", "back"):
        outline = find_card_outline(photo, side=attempt)
        if outline is None:
            continue
        settled = settle_edges(photo, orient_landscape(outline))
        if settled is None:
            refused = "not-card-shaped"
            continue
        if _sides(settled[0])[0] < MIN_CARD_WIDTH:
            refused = "card-too-small"
            continue
        if sum(edge.clear for edge in settled[1]) >= MIN_CLEAR:
            return _cut(photo, *settled)
        refused = "edges-not-clear"
        if sum(edge.clear for edge in settled[1]) >= MIN_CLEAR_TO_TURN:
            found.append(settled)
    # Not certain enough to cut. Whole photos can still be turned, which loses nothing.
    for outline, _ in found:
        upright, shown = _which_way_up(lay_flat(photo, outline))
        if upright is None:
            continue
        degrees = (_laid_turn(outline) + upright) % 360
        return CardCut(
            turn(photo, degrees), "turned" if degrees else "kept", shown, degrees, True, notes=(refused,)
        )
    return CardCut(photo, "kept", None, 0, False, notes=(refused,))


def _cut(photo: np.ndarray, outline: np.ndarray, edges: list[Edge]) -> CardCut:
    """The card cut out along an outline that is certainly its own."""
    height, width = photo.shape[:2]
    laid = _laid_turn(outline)
    upright, shown = _which_way_up(lay_flat(photo, outline))
    notes: list[str] = []
    if upright is None:
        # The card does not say. It is left the way the person held the camera, as near as a flat
        # card can be; a card that stood on its side has no such answer, so that photo is kept.
        if laid in (90, 270):
            return CardCut(photo, "kept", shown, 0, False, notes=("which-way-up-unknown",))
        upright = laid
        notes.append("which-way-up-unknown")
    if upright == 180:
        outline = np.roll(outline, 2, axis=0)
        edges = edges[2:] + edges[:2]
    margins = tuple(KEEP_MARGIN if edge.clear and edge.outermost else UNSURE_MARGIN for edge in edges)
    return CardCut(
        image=lay_flat(photo, outline, margins),
        action="cut",
        side=shown,
        turned=_laid_turn(outline),
        upright_known=not notes,
        corners=[[round(float(x) / width, 4), round(float(y) / height, 4)] for x, y in outline],
        margins=margins,
        notes=tuple(notes),
    )
