// The removals' indexes, built at every start.
//
// `autoIndex` is off in production and the deploy's index step only reports unless an operator
// switched it on, while `ux_open_removal` is what refuses a second open removal when two people
// press at the same moment, and the queue reads its machines by the others every few seconds.
//
// The shared sync never throws: an index it could not build is a line in the log, and the start
// goes on. Every press still looks for an open removal first, as it did before.
import { type Model } from 'mongoose';
import { logger } from '../../../infrastructure/logging/logger';
import { reportLines, reportSummary, syncDeclaredIndexes } from '../../../shared/base/index-sync';
import { ItFpRemovalModel } from './fleet.model';

export const buildRemovalIndexes = async (): Promise<void> => {
  const report = await syncDeclaredIndexes('apply', [ItFpRemovalModel as unknown as Model<never>]);
  for (const line of [...reportLines(report), reportSummary(report)]) {
    logger[line.level]({ module: 'it', ...line.fields }, line.msg);
  }
};
