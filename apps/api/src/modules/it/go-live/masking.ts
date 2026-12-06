// What an IT go-live run's stored outcome may keep of a phone, a SIM card or a device: its last
// four, never the whole.
//
// The run rows (`it_go_live_runs`) are bookkeeping the owner reads from the database. Some steps
// listed the lines and devices they handed over, skipped or corrected — a line by its phone
// number, a device by its serial — whole. A phone number, a SIM card's serial (ICCID) and a
// device's serial or IMEI are what identify a line or a machine outside the register, so a run row
// names them the way Fleet's rows name a card or a driver's phone (`fleet/go-live/masking.ts`): by
// the last four, «•••• 1234». IT imports no other module, so the same rule is written here.
//
// TWO WAYS A VALUE IS FOUND, both applied to every text of an outcome:
//   · BY ITS KEY — a field named for a phone (`phoneNumber`, `mobile`, `msisdn`, `lineNumber`…), a
//     SIM (`simSerial`, `iccid`…) or a device (`serial`, `serialNumber`, `registerSerial`, `imei`,
//     the branch custody's `tag` and `externalTag`…) is cut whatever it looks like: a device's
//     serial has no fixed shape. An entry whose `field` is one of those names has what it holds of
//     that field cut the same way: a pair's `value`, a kept value's `register` and `sheetValue`, a
//     change's `old` and `new`. A number under such a name is cut too when it has six digits or
//     more (a sheet cell read the phone or serial as a number); a smaller one is a count, such as
//     the custody report's `filled.externalTag`, and is kept.
//   · BY ITS SHAPE, inside any other text — a refusal, a note, an error that quoted the value: an
//     Egyptian mobile (with or without its leading 0, or +20), a 19–20-digit ICCID and a 15-digit
//     IMEI, each standing alone (not part of a longer run, a word or an id).
// Nothing else changes: a name, an employee or asset code, a count, a date or an id is kept as it
// is. Masking a masked outcome changes nothing.

/** What a masked value is counted as. A device's IMEI is a device serial. */
export type MaskedKind = 'phone' | 'sim' | 'serial';

/** The fields that hold a line's phone number, whole. */
export const PHONE_KEYS: readonly string[] = [
  'phone',
  'phoneNumber',
  'mobile',
  'mobileNumber',
  'msisdn',
  'lineNumber',
];

/** The fields that hold a SIM card's serial (its ICCID), whole. */
export const SIM_KEYS: readonly string[] = ['simSerial', 'simSerialNumber', 'iccid'];

/**
 * The fields that hold a device's serial, IMEI or printed label, whole. The branch custody's `tag`
 * is a Dell's service tag, which the register keeps AS the device's serial (`newSerialOf` in
 * `branch-custody-import.ts`), and its `externalTag` is the line's other label — the serial itself
 * where the tag became the serial number.
 */
export const SERIAL_KEYS: readonly string[] = [
  'serial',
  'serialNumber',
  'registerSerial',
  'deviceSerial',
  'imei',
  'imei1',
  'imei2',
  'tag',
  'externalTag',
];

/**
 * The fields of an entry that hold a value of the field its `field` names: a pair's `value`, the
 * custody report's kept value (`register`, `sheetValue`), a history change (`old`, `new`).
 */
export const FIELD_VALUE_KEYS: readonly string[] = [
  'value',
  'register',
  'sheetValue',
  'old',
  'new',
];

const KIND_OF_KEY = new Map<string, MaskedKind>([
  ...PHONE_KEYS.map((key) => [key.toLowerCase(), 'phone'] as const),
  ...SIM_KEYS.map((key) => [key.toLowerCase(), 'sim'] as const),
  ...SERIAL_KEYS.map((key) => [key.toLowerCase(), 'serial'] as const),
]);

/** What a field of that name holds, or null for every other field. Case does not matter. */
export const kindOfKey = (key: string): MaskedKind | null =>
  KIND_OF_KEY.get(key.toLowerCase()) ?? null;

/** A phone, a SIM serial or a device serial as a run may name it: «•••• 1234». */
export const lastFour = (value: string): string =>
  `•••• ${value.replace(/[^\p{L}\p{N}]/gu, '').slice(-4)}`;

/** A value already cut to its last four — left as it is, and not counted again. */
const ALREADY_MASKED = /^•••• [\p{L}\p{N}]{0,4}$/u;

/**
 * A whole number under a named field that is a phone, an IMEI or a serial a sheet cell held as a
 * number: six digits or more. A smaller one is a count (`filled.externalTag`) and is kept.
 */
const NUMBER_AS_IDENTIFIER = /^\d{6,}$/u;

/** A run of digits standing on its own: no digit or Latin letter on either side. */
const ICCID_IN_TEXT = /(?<![0-9A-Za-z])\d{19,20}(?![0-9A-Za-z])/gu;
const IMEI_IN_TEXT = /(?<![0-9A-Za-z])\d{15}(?![0-9A-Za-z])/gu;
/** An Egyptian mobile: 01x and eight digits, the leading 0 optional, or after +20 / 20. */
const PHONE_IN_TEXT = /(?<![0-9A-Za-z+])(?:\+?20)?0?1[0125]\d{8}(?![0-9A-Za-z])/gu;

export interface MaskCounts {
  phones: number;
  sims: number;
  serials: number;
}

export interface MaskedText extends MaskCounts {
  text: string;
}

const NONE: MaskCounts = { phones: 0, sims: 0, serials: 0 };

/**
 * A free text with every mobile, ICCID and IMEI in it cut to its last four, and how many of each.
 * Masking a masked text changes nothing.
 */
export const maskText = (value: string): MaskedText => {
  let phones = 0;
  let sims = 0;
  let serials = 0;
  const text = value
    .replace(ICCID_IN_TEXT, (digits) => {
      sims += 1;
      return lastFour(digits);
    })
    .replace(IMEI_IN_TEXT, (digits) => {
      serials += 1;
      return lastFour(digits);
    })
    .replace(PHONE_IN_TEXT, (digits) => {
      phones += 1;
      return lastFour(digits);
    });
  return { text, phones, sims, serials };
};

/**
 * The whole value of a field named for a phone, a SIM or a device, cut to its last four. A blank
 * value, one with no letter or digit, and one already cut are kept as they are and not counted.
 */
export const maskKeyed = (value: string, kind: MaskedKind): MaskedText => {
  const kept = { text: value, ...NONE };
  if (ALREADY_MASKED.test(value) || !/[\p{L}\p{N}]/u.test(value)) return kept;
  return {
    text: lastFour(value),
    phones: kind === 'phone' ? 1 : 0,
    sims: kind === 'sim' ? 1 : 0,
    serials: kind === 'serial' ? 1 : 0,
  };
};

export interface MaskedOutcome<T = unknown> extends MaskCounts {
  value: T;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
};

/**
 * A stored outcome with every phone, SIM serial and device serial in it cut to its last four —
 * through every list and every nested object — and how many of each. Pure: the outcome handed in
 * is not changed. A boolean, a date, an id and a number (but one of six digits or more under a
 * named field) are kept as they are.
 */
export const maskOutcome = <T>(value: T): MaskedOutcome<T> => {
  const counts = { ...NONE };
  const add = (masked: MaskedText): string => {
    counts.phones += masked.phones;
    counts.sims += masked.sims;
    counts.serials += masked.serials;
    return masked.text;
  };
  const walk = (node: unknown, kind: MaskedKind | null): unknown => {
    if (typeof node === 'string')
      return add(kind === null ? maskText(node) : maskKeyed(node, kind));
    // A phone or a serial a sheet cell read as a number — under its field's name only.
    if (
      (typeof node === 'number' || typeof node === 'bigint') &&
      kind !== null &&
      NUMBER_AS_IDENTIFIER.test(String(node))
    )
      return add(maskKeyed(String(node), kind));
    // A list under a named field — several serials — is that field's, item by item.
    if (Array.isArray(node)) return node.map((child) => walk(child, kind));
    if (isPlainObject(node)) {
      // `{ field: 'phoneNumber', value: '…' }`, `{ field: 'externalTag', register: '…',
      // sheetValue: '…' }`: those values are what the field names.
      const fieldKind = typeof node['field'] === 'string' ? kindOfKey(node['field']) : null;
      return Object.fromEntries(
        Object.entries(node).map(([key, child]) => [
          key,
          walk(
            child,
            fieldKind !== null && FIELD_VALUE_KEYS.includes(key) ? fieldKind : kindOfKey(key),
          ),
        ]),
      );
    }
    return node;
  };
  const masked = walk(value, null) as T;
  return { value: masked, ...counts };
};
