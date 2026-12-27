// How a read that takes everything its filter finds is held (P5.10; as `gold-integrity.ts` holds its own):
// the module's files, whose sort has no page to stop at, the stock's cards, which add up a whole range
// whatever page of it is asked for, and the integrity report. It ends after a minute, and what does not fit
// in the server's memory is sorted on its disk.
//
// Said on the read itself: the api's own ceiling (`limitQueryTime`) does not reach a cursor, and is shorter
// where it does. MongoDB counts the time it works, over every batch, and not the time a slow download leaves
// the cursor idle.
export const WHOLE_READ = { maxTimeMS: 60_000, allowDiskUse: true } as const;
