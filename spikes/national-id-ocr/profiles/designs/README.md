# Card designs

`front.npz` and `back.npz` are how `nidocr/carddesign.py` finds an Egyptian National ID card in a
photo, and which way up it is: by the print that is the same on every card, not by its edges.

Each file holds two arrays and nothing else:

| array         | shape       | what it is                                                        |
| ------------- | ----------- | ----------------------------------------------------------------- |
| `points`      | `(n, 2)`    | where each point lies on a card laid flat at 1200 × 757 px         |
| `descriptors` | `(n, 128)`  | what the print looks like around that point (RootSIFT, normalized) |

There is no picture in them, and nothing personal:

* some places were never looked at. On the front: the holder's photo and the strip with the number,
  the birth date and the serial. On the back: the text column, the faint picture in the middle, the
  barcode's data and the "valid until" words. What is left is mostly the title, the pyramids and the
  Sphinx on the front; the emblem, the eagle and the barcode's two end bars on the back;
* a point was kept only when it was found in the same place on several cards: at least 3 of the 5
  fronts, at least 2 of the 4 backs. Writing that differs from card to card, a name or an address,
  does not line up across cards, so it is not in the design.

## Measured

On made-up hard photos of real cards, each card searched with a design built WITHOUT it: backs 290 of
300 cut right (upright, whole, a thin strip around it), fronts 392 of 400. On 160 photos of other
cards, the design was never found. When it is not found, `cardcut.py` falls back to the card's edges,
and the API files nothing it was not sure of.

## Rebuilding

More photos of real cards make both designs stronger, the back especially. The build is done outside
this repository, from photos that never enter it; only the two `.npz` files come back.
