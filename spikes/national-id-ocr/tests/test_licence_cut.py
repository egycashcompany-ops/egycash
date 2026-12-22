"""The vehicle licence cut: found by its QR code, which also says which way up it is.

Every picture here is made up: a plain pale card with a generated QR code where a real licence
prints one (its lower left corner), a red mark in the card's top-right corner to tell which way
up the cut came out, laid on a white page or a grey table at the four quarter turns.
"""

from __future__ import annotations

import base64
import sys
from pathlib import Path

import cv2
import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from nidocr import licencecut  # noqa: E402
from nidocr import service as service_module  # noqa: E402

#: The made-up licence's QR code side, in pixels. The code's place follows the licence's measured
#: layout, so the corners the cut puts from the code are the made-up card's own.
QR_SIDE = 120


def _qr(side: int) -> np.ndarray:
    code = cv2.QRCodeEncoder.create().encode("ECMS TEST LICENCE 0000")
    # The encoder adds a white quiet zone; the measured layout is of the code's own black square,
    # and the card's pale stock around it is quiet zone enough.
    ys, xs = np.nonzero(code < 128)
    code = code[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    code = cv2.resize(code, (side, side), interpolation=cv2.INTER_NEAREST)
    return cv2.cvtColor(code, cv2.COLOR_GRAY2BGR)


def _licence() -> np.ndarray:
    width = round((licencecut.LICENCE_RIGHT - licencecut.LICENCE_LEFT) * QR_SIDE)
    height = round((licencecut.LICENCE_BOTTOM - licencecut.LICENCE_TOP) * QR_SIDE)
    card = np.full((height, width, 3), (205, 225, 215), np.uint8)
    # A table line across it, as the real licence prints: an edge the cut must not stop at.
    cv2.rectangle(card, (20, 60), (width - 20, height - 20), (30, 30, 30), 3)
    cv2.rectangle(card, (width - 90, 15), (width - 30, 50), (0, 0, 255), -1)
    left = round(-licencecut.LICENCE_LEFT * QR_SIDE)
    top = round(-licencecut.LICENCE_TOP * QR_SIDE)
    card[top : top + QR_SIDE, left : left + QR_SIDE] = _qr(QR_SIDE)
    return card


def _photo(turns: int, background: int) -> np.ndarray:
    """The licence pasted on a page (or a table), the whole photo turned `turns` quarters clockwise."""
    card = _licence()
    photo = np.full((1400, 1100, 3), background, np.uint8)
    photo[300 : 300 + card.shape[0], 150 : 150 + card.shape[1]] = card
    for _ in range(turns):
        photo = cv2.rotate(photo, cv2.ROTATE_90_CLOCKWISE)
    return photo


def _red_centre(image: np.ndarray) -> tuple[float, float]:
    """Where the red mark is in `image`: the centre of its red pixels."""
    blue, green, red = (image[..., channel].astype(int) for channel in range(3))
    ys, xs = np.nonzero((red > 170) & (blue < 90) & (green < 90))
    assert xs.size > 0, "the red mark is not in the cut"
    return float(xs.mean()), float(ys.mean())


def _jpeg(image: np.ndarray) -> str:
    ok, buffer = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 95])
    assert ok
    return base64.b64encode(buffer.tobytes()).decode("ascii")


@pytest.mark.parametrize("turns", [0, 1, 2, 3])
@pytest.mark.parametrize("background", [250, 80])
def test_a_licence_is_cut_out_and_stood_upright(turns, background):
    cut = licencecut.cut_vehicle_licence(_photo(turns, background))
    assert cut.action == "cut"
    assert cut.upright_known
    assert "found-by-qr" in cut.notes
    assert cut.turned == (360 - 90 * turns) % 360
    height, width = cut.image.shape[:2]
    assert width > height  # lying, as a licence is read
    # The red mark is the licence's top-right corner: upright, it is there.
    x, y = _red_centre(cut.image)
    assert x > 0.8 * width and y < 0.2 * height
    # Cut close: little of the page or table is kept around the licence.
    card_width = (licencecut.LICENCE_RIGHT - licencecut.LICENCE_LEFT) * QR_SIDE
    assert width <= card_width * 1.15


def test_a_photo_with_no_qr_code_is_kept_as_it_came():
    photo = np.full((900, 1200, 3), 230, np.uint8)
    cv2.rectangle(photo, (200, 200), (900, 640), (40, 40, 40), 4)
    cut = licencecut.cut_vehicle_licence(photo)
    assert cut.action == "kept"
    assert cut.notes == ("qr-not-found",)
    assert cut.image is photo


def test_a_licence_partly_out_of_the_photo_says_so():
    # The licence starts at x 150 and its QR code at 187: from 180 on, its left strip is not in it.
    photo = np.ascontiguousarray(_photo(0, 250)[:, 180:])
    cut = licencecut.cut_vehicle_licence(photo)
    assert cut.action == "cut"
    assert "card-not-whole-in-photo" in cut.notes


def test_the_service_cuts_a_licence_when_asked_for_one():
    status, answer = service_module.run_cut({"imageBase64": _jpeg(_photo(1, 250)), "kind": "vehicleLicence"})
    assert status == 200
    assert answer["kind"] == "vehicleLicence"
    assert answer["action"] == "cut"
    assert answer["foundByQr"] is True
    assert answer["foundByDesign"] is False
    assert answer["turned"] == 270
    assert answer["imageBase64"].startswith("/9j/")
    assert len(answer["corners"]) == 4
    assert "portraitBase64" not in answer


def test_the_service_still_cuts_id_cards_by_default():
    status, answer = service_module.run_cut({"imageBase64": _jpeg(_photo(0, 250))})
    assert status == 200
    assert answer["kind"] == "nationalId"
    assert answer["foundByQr"] is False


def test_an_unknown_kind_is_a_400():
    status, answer = service_module.run_cut({"imageBase64": "aGk=", "kind": "passport"})
    assert status == 400
    assert answer == {"error": "kind must be 'nationalId' or 'vehicleLicence'"}
