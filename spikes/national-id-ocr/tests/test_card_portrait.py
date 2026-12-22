"""The holder's portrait, cut from the front of a card found by its print.

On a card cut out by its print the portrait is always in the same place, so only a face there is
taken, and where none is found that place is cut as printed. Made-up cards only: the face finder is
replaced where a face is needed.
"""

from __future__ import annotations

import base64
import sys
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from nidocr import carddesign, portrait  # noqa: E402
from nidocr import service as service_module  # noqa: E402

CARD_W, CARD_H = 600, 378


def _card() -> np.ndarray:
    """A made-up card: grey, with a green block where the portrait is printed."""
    card = np.full((CARD_H, CARD_W, 3), 225, np.uint8)
    cv2.rectangle(card, (40, 60), (160, 180), (0, 200, 0), -1)
    return card


def _photo_with_card() -> tuple[np.ndarray, np.ndarray]:
    photo = np.full((800, 1000, 3), 70, np.uint8)
    photo[150 : 150 + CARD_H, 200 : 200 + CARD_W] = _card()
    left, top, right, bottom = 200, 150, 200 + CARD_W - 1, 150 + CARD_H - 1
    return photo, np.float32([[left, top], [right, top], [right, bottom], [left, bottom]])


def _found_as(side: str, corners: np.ndarray):
    return lambda image, sides: carddesign.Found(side, corners, (True, True, True, True), 120, True)


def _jpeg(image: np.ndarray) -> str:
    ok, buffer = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 95])
    assert ok
    return base64.b64encode(buffer.tobytes()).decode("ascii")


def _decoded(value: str) -> np.ndarray:
    image = cv2.imdecode(np.frombuffer(base64.b64decode(value), np.uint8), cv2.IMREAD_COLOR)
    assert image is not None
    return image


# ── Where the portrait is taken from ─────────────────────────────────────────


def test_only_a_face_where_the_portrait_is_printed_is_taken(monkeypatch):
    # The print's «face» (bottom middle) is as large as the portrait's: size alone would pick it.
    print_face = (350, 250, 120, 117)
    real_face = (42, 64, 120, 117)
    monkeypatch.setattr(portrait, "_detect_faces", lambda image: [print_face, real_face])
    crop = portrait.find_card_portrait(_card())
    assert crop.shape[:2] == portrait._crop_around(_card(), real_face).shape[:2]


def test_with_no_face_in_place_the_printed_place_is_cut(monkeypatch):
    monkeypatch.setattr(portrait, "_detect_faces", lambda image: [(450, 40, 80, 80)])
    crop = portrait.find_card_portrait(_card())
    left, top, right, bottom = portrait.PORTRAIT_AS_PRINTED
    assert crop.shape[:2] == (
        int(bottom * CARD_H) - int(top * CARD_H),
        int(right * CARD_W) - int(left * CARD_W),
    )
    # The green block printed in the portrait's place is in it.
    assert float(crop[:, :, 1].mean()) > float(crop[:, :, 0].mean()) + 20


def test_the_old_finder_still_takes_the_largest_face(monkeypatch):
    monkeypatch.setattr(portrait, "_detect_faces", lambda image: [(10, 10, 20, 20), (300, 200, 60, 60)])
    crop = portrait.find_portrait(_card())
    assert crop is not None
    assert crop.shape[:2] == portrait._crop_around(_card(), (300, 200, 60, 60)).shape[:2]


# ── /cut hands it back only when asked, and only for a front ─────────────────


def test_a_front_found_by_its_print_comes_back_with_its_portrait_when_asked(monkeypatch):
    photo, corners = _photo_with_card()
    monkeypatch.setattr(carddesign, "find", _found_as("front", corners))
    monkeypatch.setattr(portrait, "_detect_faces", lambda image: [])
    status, answer = service_module.run_cut({"imageBase64": _jpeg(photo), "returnPortrait": True})
    assert status == 200
    assert answer["side"] == "front"
    face = _decoded(answer["portraitBase64"])
    left, top, right, bottom = portrait.PORTRAIT_AS_PRINTED
    assert abs(face.shape[1] - (right - left) * answer["width"]) <= 2
    assert abs(face.shape[0] - (bottom - top) * answer["height"]) <= 2


def test_no_portrait_unless_asked(monkeypatch):
    photo, corners = _photo_with_card()
    monkeypatch.setattr(carddesign, "find", _found_as("front", corners))
    _, answer = service_module.run_cut({"imageBase64": _jpeg(photo)})
    assert "portraitBase64" not in answer


def test_no_portrait_from_a_back(monkeypatch):
    photo, corners = _photo_with_card()
    monkeypatch.setattr(carddesign, "find", _found_as("back", corners))
    _, answer = service_module.run_cut({"imageBase64": _jpeg(photo), "returnPortrait": True})
    assert answer["side"] == "back"
    assert "portraitBase64" not in answer


def test_no_portrait_from_a_photo_with_no_card(monkeypatch):
    monkeypatch.setattr(carddesign, "find", lambda image, sides: None)
    _, answer = service_module.run_cut(
        {"imageBase64": _jpeg(np.full((300, 400, 3), 90, np.uint8)), "returnPortrait": True}
    )
    assert "portraitBase64" not in answer


# ── The read's portrait uses the same cut ────────────────────────────────────


def test_the_read_takes_the_portrait_from_the_card_cut_by_its_print(monkeypatch):
    photo, corners = _photo_with_card()
    monkeypatch.setattr(carddesign, "find", _found_as("front", corners))
    monkeypatch.setattr(portrait, "_detect_faces", lambda image: [])
    face = service_module._card_portrait(photo)
    assert face is not None
    # From the card, not the whole photo: the photo's dark surround is not in it.
    assert float(face.mean()) > 120


def test_the_read_falls_back_to_the_face_finder_when_no_card_is_found(monkeypatch):
    monkeypatch.setattr(carddesign, "find", lambda image, sides: None)
    monkeypatch.setattr(portrait, "_detect_faces", lambda image: [])
    assert service_module._card_portrait(np.full((300, 400, 3), 90, np.uint8)) is None
