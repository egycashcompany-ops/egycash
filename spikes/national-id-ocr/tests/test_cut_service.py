"""POST /cut: one card photo → the card alone, upright, cut out whole, to be filed in its place.

Every picture here is made up: a plain card drawn with a marked corner, or the synthetic fixtures.
The real design files cannot be matched against a made-up card, so where a found card is needed,
`carddesign.find` is replaced by one that says where the card is, and what is checked is what the
cut does with that: the turn, the size, the margins, the notes and the answer's shape.
"""

from __future__ import annotations

import base64
import json
import sys
import threading
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path

import cv2
import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from nidocr import carddesign, cardcut  # noqa: E402
from nidocr import service as service_module  # noqa: E402

FIXTURES = ROOT / "fixtures" / "synthetic"

#: The made-up card: ID-1 proportions, a red mark in its top-left corner.
CARD_W, CARD_H = 600, 378


def _card() -> np.ndarray:
    card = np.full((CARD_H, CARD_W, 3), 225, np.uint8)
    cv2.rectangle(card, (20, 20), (110, 90), (0, 0, 255), -1)
    return card


def _photo_with_card(upside_down: bool) -> tuple[np.ndarray, np.ndarray]:
    """A grey photo with the card pasted at (200, 150), and its corners TL TR BR BL as it stands."""
    photo = np.full((800, 1000, 3), 70, np.uint8)
    card = _card()
    if upside_down:
        card = cv2.rotate(card, cv2.ROTATE_180)
    photo[150 : 150 + CARD_H, 200 : 200 + CARD_W] = card
    left, top, right, bottom = 200, 150, 200 + CARD_W - 1, 150 + CARD_H - 1
    corners = [[left, top], [right, top], [right, bottom], [left, bottom]]
    if upside_down:
        # The card's own top-left is at the photo's bottom-right.
        corners = [[right, bottom], [left, bottom], [left, top], [right, top]]
    return photo, np.float32(corners)


def _found(corners: np.ndarray, *, side: str = "back", sure: bool = True) -> carddesign.Found:
    return carddesign.Found(side, corners, (True, True, True, True), 120, sure)


def _jpeg(image: np.ndarray) -> str:
    ok, buffer = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 95])
    assert ok
    return base64.b64encode(buffer.tobytes()).decode("ascii")


def _decoded(value: str) -> np.ndarray:
    image = cv2.imdecode(np.frombuffer(base64.b64decode(value), np.uint8), cv2.IMREAD_COLOR)
    assert image is not None
    return image


def _is_red(patch: np.ndarray) -> bool:
    blue, green, red = (float(channel) for channel in patch.reshape(-1, 3).mean(axis=0))
    return red > 180 and blue < 80 and green < 80


# ── What the cut does with a card that was found ─────────────────────────────


@pytest.mark.parametrize("upside_down", [False, True])
def test_a_found_card_comes_back_upright_whole_and_tight(monkeypatch, upside_down):
    photo, corners = _photo_with_card(upside_down)
    monkeypatch.setattr(carddesign, "find", lambda image, sides: _found(corners))

    status, answer = service_module.run_cut({"imageBase64": _jpeg(photo), "side": "back"})

    assert status == 200
    assert answer["action"] == "cut"
    assert answer["side"] == "back"
    assert answer["turned"] == (180 if upside_down else 0)
    assert answer["foundByDesign"] is True
    assert answer["notes"] == ["found-by-design"]
    image = _decoded(answer["imageBase64"])
    height, width = image.shape[:2]
    assert (answer["width"], answer["height"]) == (width, height)
    # The card at its own size (never shrunk) plus the thin strip kept on each side.
    margin = round(cardcut.DESIGN_MARGIN * CARD_W)
    assert abs(width - (CARD_W + 2 * margin)) <= 2
    # Upright: the card's marked corner is at the top-left of what is filed.
    assert _is_red(image[margin + 30 : margin + 60, margin + 40 : margin + 80])


def test_a_card_partly_outside_the_photo_says_so(monkeypatch):
    photo, corners = _photo_with_card(False)
    # The card's left edge 60 px beyond the photo's border: about 10 % of its width.
    corners = corners - np.float32([260, 0])
    monkeypatch.setattr(carddesign, "find", lambda image, sides: _found(corners))

    status, answer = service_module.run_cut({"imageBase64": _jpeg(photo)})

    assert status == 200
    assert "card-not-whole-in-photo" in answer["notes"]


def test_a_card_seen_only_in_part_keeps_a_wider_strip(monkeypatch):
    photo, corners = _photo_with_card(False)
    monkeypatch.setattr(carddesign, "find", lambda image, sides: _found(corners, sure=False))

    _, answer = service_module.run_cut({"imageBase64": _jpeg(photo)})

    assert "card-partly-hidden" in answer["notes"]
    margin = round(cardcut.DESIGN_UNSURE_MARGIN * CARD_W)
    assert abs(answer["width"] - (CARD_W + 2 * margin)) <= 2


def test_the_side_box_is_only_a_hint(monkeypatch):
    """Searched for the box's side first, but the card's own print decides what it shows."""
    photo, corners = _photo_with_card(False)
    asked: list[tuple[str, ...]] = []

    def find(image, sides):
        asked.append(tuple(sides))
        return _found(corners, side="front")

    monkeypatch.setattr(carddesign, "find", find)
    _, answer = service_module.run_cut({"imageBase64": _jpeg(photo), "side": "back"})

    assert asked == [("back", "front")]
    assert answer["side"] == "front"


# ── What is answered when there is nothing to do ─────────────────────────────


def test_a_photo_with_no_card_is_kept_and_no_picture_is_sent(monkeypatch):
    monkeypatch.setattr(carddesign, "find", lambda image, sides: None)
    plain = np.full((600, 800, 3), 128, np.uint8)

    status, answer = service_module.run_cut({"imageBase64": _jpeg(plain)})

    assert status == 200
    assert answer["action"] == "kept"
    assert answer["foundByDesign"] is False
    assert "imageBase64" not in answer


def test_a_made_up_card_is_never_taken_for_the_real_design():
    """The synthetic fixtures carry no real print, so the design must not be found on them."""
    photos = sorted(FIXTURES.glob("synthetic-00*-*.jpg"))
    if not photos:
        pytest.skip("run `make fixtures` first")
    for path in photos[:4]:
        status, answer = service_module.run_cut({"imageBase64": base64.b64encode(path.read_bytes()).decode()})
        assert status == 200
        assert answer["foundByDesign"] is False, path.name


def test_the_answer_carries_no_text_from_the_card(monkeypatch):
    photo, corners = _photo_with_card(False)
    monkeypatch.setattr(carddesign, "find", lambda image, sides: _found(corners))
    _, answer = service_module.run_cut({"imageBase64": _jpeg(photo)})
    assert set(answer) == {
        "kind", "action", "side", "turned", "uprightKnown", "foundByDesign", "foundByQr", "notes",
        "corners", "elapsedMs", "imageBase64", "width", "height",
    }


# ── Bad requests ─────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("payload", "message"),
    [
        ({}, "imageBase64 is required"),
        ({"imageBase64": "not base64!"}, "image is not valid base64"),
        ({"imageBase64": base64.b64encode(b"not a picture").decode()}, "image could not be read"),
        ({"imageBase64": "aGk=", "side": "top"}, "side must be 'front' or 'back'"),
    ],
)
def test_bad_requests_are_400(payload, message):
    status, answer = service_module.run_cut(payload)
    assert status == 400
    assert answer == {"error": message}


def test_the_photo_does_not_outlive_the_request(tmp_path, monkeypatch):
    monkeypatch.setattr("tempfile.tempdir", str(tmp_path))
    monkeypatch.setattr(carddesign, "find", lambda image, sides: None)
    service_module.run_cut({"imageBase64": _jpeg(np.full((300, 400, 3), 90, np.uint8))})
    service_module.run_cut({"imageBase64": base64.b64encode(b"not a picture").decode()})
    assert list(tmp_path.iterdir()) == []


# ── The route ────────────────────────────────────────────────────────────────


def test_the_route_answers_over_http(monkeypatch):
    monkeypatch.setattr(carddesign, "find", lambda image, sides: None)
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), service_module.Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        conn = HTTPConnection(*httpd.server_address, timeout=30)
        body = json.dumps({"imageBase64": _jpeg(np.full((300, 400, 3), 90, np.uint8))}).encode()
        conn.request("POST", "/cut", body, {"Content-Type": "application/json"})
        response = conn.getresponse()
        answer = json.loads(response.read().decode("utf-8"))
        conn.close()
    finally:
        httpd.shutdown()
        httpd.server_close()
    assert response.status == 200
    assert answer["action"] == "kept"
