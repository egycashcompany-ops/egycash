// One writer of the chart's places at a time (P-ORG-4 §4.1).
//
// A line, a move and a removal each change ONE row after judging the whole chart, so two of them in the
// same instant write different documents, MongoDB sees no conflict, and both commit: a line to a box
// just removed, two lines that close a circle between them, or a manager made in two halves. Every
// such transaction therefore also writes this one document. The second to commit conflicts, is run
// again by `withTransaction`, and judges the chart the first one left.
import { type ClientSession, model, Schema } from 'mongoose';

interface JobPlaceLockDoc {
  _id: string;
  writes: number;
}

const JobPlaceLockModel = model<JobPlaceLockDoc>(
  'JobPlaceLock',
  new Schema<JobPlaceLockDoc>(
    { _id: { type: String }, writes: { type: Number, default: 0 } },
    { versionKey: false },
  ),
  'job_title_place_locks',
);

/** Call it in the transaction that changes a place or a line, before it commits. */
export const lockJobPlaces = async (session: ClientSession): Promise<void> => {
  await JobPlaceLockModel.updateOne(
    { _id: 'places' },
    { $inc: { writes: 1 } },
    { session, upsert: true },
  ).exec();
};
