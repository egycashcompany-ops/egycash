// The last entry of every reduced workbook (`one-sheet-zip.ts`, and the ATM register's own
// `modules/atm/register/import/read-register-workbook.ts`): a block of zeros that ExcelJS's
// streaming reader skips. It is there so that unzipper cannot reach the end of the zip while a
// sheet is still waiting to be handed over.
//
// WHY. ExcelJS's `WorkbookReader` (exceljs/lib/stream/xlsx/workbook-reader.js) takes the zip's
// entries from unzipper's `Parse` stream through its own `iterateStream`
// (exceljs/lib/utils/iterate-stream.js). That loop pauses the stream while ExcelJS reads an entry,
// and it stops at the stream's `end` event. unzipper's `Parse` emits `end` as soon as it has
// parsed the zip's LAST byte (on its writable side's `finish`), not when it has handed over every
// entry. So an entry that it queued while ExcelJS was busy with an earlier one is dropped, and the
// sheet is never read. A small reduced zip is parsed whole almost at once. unzipper 0.10 happened
// to hand each entry over before it parsed on. unzipper 0.12 (a rewrite; 0.12.4 fixes
// GHSA-2756-j7rr-9464) parses on while ExcelJS is still on the shared strings and reaches the end
// first, so every small upload read as a sheet with no rows at all. With either version, a reader
// that yields to the event loop between rows lost a later sheet.
//
// THE TRAILER. unzipper writes an entry's bytes into a stream that holds at most one high-water
// mark (`getDefaultHighWaterMark`, 64 KiB on Node 22) for a reader. It does not move past the
// entry until a reader has taken the rest. An entry four times that size, written after the last
// sheet, therefore holds unzipper back until ExcelJS drains it. ExcelJS drains it only after it
// has met every entry before it, so the end of the zip can no longer arrive while a sheet is
// queued, however slowly the rows are read. ExcelJS drains an entry it does not know
// (`autodrain`) without reading it, and the name below is none it knows. It is STORE, as the rest
// of the reduction: 256 KiB of zeros, never inflated from an upload.
import { getDefaultHighWaterMark } from 'node:stream';

/** The trailer's path: no part that ExcelJS's streaming reader reads. */
export const READER_TRAILER_PATH = 'ecms/reader-trailer.bin';

/** Four high-water marks of unzipper's entry stream (256 KiB on Node 22). */
export const READER_TRAILER_BYTES = 4 * getDefaultHighWaterMark(false);

/** A trailer of zeros, for one reduction. */
export const readerTrailer = (): Buffer => Buffer.alloc(READER_TRAILER_BYTES);
