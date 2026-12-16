"""The holder's photograph, cut out of the front of the card."""

from __future__ import annotations

import cv2
import numpy as np

from .orientation import _faces

#: A face this large in the photo, with almost no text, is a photo of a person, not of a document.
FACE_FILLS_FRAME = 0.06


def face_fills_frame(image: np.ndarray) -> bool:
    """Is most of this photo one face (a selfie, a portrait), rather than a document?"""
    grey = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
    height, width = grey.shape[:2]
    scale = min(1.0, 800 / max(height, width, 1))
    if scale < 1.0:
        grey = cv2.resize(grey, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        height, width = grey.shape[:2]
    smallest = max(24, int(min(height, width) * 0.15))
    faces = _faces().detectMultiScale(cv2.equalizeHist(grey), scaleFactor=1.1, minNeighbors=6, minSize=(smallest, smallest))
    return any(w * h / float(width * height) >= FACE_FILLS_FRAME for _, _, w, h in faces)


def _detect_faces(image: np.ndarray) -> list[tuple[int, int, int, int]]:
    grey = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
    height, width = grey.shape[:2]
    smallest = max(24, int(min(height, width) * 0.08))
    faces = _faces().detectMultiScale(
        cv2.equalizeHist(grey), scaleFactor=1.1, minNeighbors=6, minSize=(smallest, smallest)
    )
    return [tuple(int(v) for v in face) for face in faces]


def _crop_around(image: np.ndarray, face: tuple[int, int, int, int]) -> np.ndarray:
    """The face with the head, neck and a little of the shoulders, as the portrait is printed."""
    height, width = image.shape[:2]
    x, y, w, h = face
    centre_x = x + w / 2
    left = int(max(0, centre_x - w * 0.9))
    right = int(min(width, centre_x + w * 0.9))
    top = int(max(0, y - h * 0.55))
    bottom = int(min(height, y + h * 1.55))
    return image[top:bottom, left:right].copy()


def find_portrait(front: np.ndarray) -> np.ndarray | None:
    """The printed portrait from an upright front of the card, or None if no face is found."""
    faces = _detect_faces(front)
    if not faces:
        return None
    # The card's own portrait is the largest face; anything else is a smaller ghost image or noise.
    return _crop_around(front, max(faces, key=lambda face: face[2] * face[3]))


#: Where the CENTRE of the portrait's face may sit on the front of a card cut out by its print
#: (cardcut.py), as shares of the card's width and height: left, top, right, bottom. On 14 real
#: fronts the portrait's face was centred at x 0.15–0.18, y 0.29–0.34, about 0.20 × 0.31 of the
#: card. Two other «faces» were found, centred at (0.68, 0.83) and (0.89, 0.55) — the small ghost
#: portrait and the print — and one was as large as the real one, so «the largest face» is not
#: enough on its own.
PORTRAIT_FACE_AREA = (0.0, 0.10, 0.36, 0.60)

#: The portrait as printed, when no face is found where it should be (a blurred or glared photo):
#: the crop `_crop_around` makes around the measured face (left 0.07, top 0.17, 0.20 × 0.31).
PORTRAIT_AS_PRINTED = (0.0, 0.0, 0.35, 0.65)


def find_card_portrait(card: np.ndarray) -> np.ndarray:
    """The portrait from the front of a card CUT OUT BY ITS PRINT, so upright and in known proportions.

    Unlike `find_portrait`, which gets whatever the reading pipeline stood upright, this knows where
    the portrait is printed: only a face there is taken, and where none is found the printed place
    itself is cut, so a front always gives a portrait.
    """
    height, width = card.shape[:2]
    left, top, right, bottom = PORTRAIT_FACE_AREA
    inside = [
        face
        for face in _detect_faces(card)
        if left * width <= face[0] + face[2] / 2 <= right * width
        and top * height <= face[1] + face[3] / 2 <= bottom * height
    ]
    if inside:
        return _crop_around(card, max(inside, key=lambda face: face[2] * face[3]))
    x0, y0, x1, y1 = PORTRAIT_AS_PRINTED
    return card[int(y0 * height) : int(y1 * height), int(x0 * width) : int(x1 * width)].copy()
