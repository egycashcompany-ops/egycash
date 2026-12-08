// What a go-live run may WRITE about a fuel card or a phone: its last four digits, never the whole.
//
// A run's row is read on `GET /fleet/go-live` by whoever may create a vehicle or manage a driver —
// people who do not hold `fleetFuelCard.reveal` — and its log lines go wherever the log goes. A
// card's whole number is exactly what that grant keeps, and a driver's phone is not the go-live
// screen's to show. So every refusal, failure and list a step writes names a card or a phone by
// its end only, the way the receipts table does («•••• 1234»), and a stored row written before
// this rule is masked once by `mask-outcomes.ts`.
//
// The full number is still what the steps JOIN on — a card by its number, a photo by its file
// name — in memory. Only what leaves the step is masked.

/** A card number or a phone as a run may name it: «•••• 1234». */
export const lastFour = (value: string): string => `•••• ${value.replace(/\D/gu, '').slice(-4)}`;

/**
 * A card number inside a text: twelve to nineteen digits standing on their own — not part of a
 * longer run, a word or an id (an ObjectId's digits always touch a letter or the id's ends).
 */
const CARD_IN_TEXT = /(?<![0-9A-Za-z])\d{12,19}(?![0-9A-Za-z])/gu;

/** An Egyptian mobile inside a text, with or without its leading zero. */
const PHONE_IN_TEXT = /(?<![0-9A-Za-z])0?1[0125]\d{8}(?![0-9A-Za-z])/gu;

export interface MaskedText {
  text: string;
  /** Card numbers replaced by their last four. */
  cards: number;
  /** Phones replaced by their last four. */
  phones: number;
}

/**
 * A text with every card number and every mobile in it cut to its last four — a file name
 * («<number>.jpg»), a «number — code» line, a driver's «name — phone», or an error message that
 * quoted the value (a duplicate-key error quotes the key). Masking a masked text changes nothing.
 */
export const maskText = (value: string): MaskedText => {
  let cards = 0;
  let phones = 0;
  const text = value
    .replace(CARD_IN_TEXT, (digits) => {
      cards += 1;
      return lastFour(digits);
    })
    .replace(PHONE_IN_TEXT, (digits) => {
      phones += 1;
      return lastFour(digits);
    });
  return { text, cards, phones };
};

/** `maskText` when only the text is wanted. */
export const masked = (value: string): string => maskText(value).text;
