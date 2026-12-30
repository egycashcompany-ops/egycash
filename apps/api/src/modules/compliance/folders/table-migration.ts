// Folders saved before a folder could open on a table (compliance-negative-lists-design.md §1).
//
// The owner had already made the folder «القوائم السلبية» and filed the workbook in it when they
// asked for the table, so that folder opens on it from the first boot; every other one opens on its
// files, as it did. Each folder is settled ONCE — what the responsible person then chooses in the
// folder's form is never touched again, whatever the folder is called.
import { foldName } from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { ComplianceFolderModel } from './folder.model';

const NEGATIVE_LISTS_NAME = 'القوائم السلبية';

export const settleFolderTables = async (): Promise<void> => {
  try {
    const unsettled = { table: { $exists: false } };
    const opened = await ComplianceFolderModel.collection.updateMany(
      { ...unsettled, nameKey: foldName(NEGATIVE_LISTS_NAME) },
      { $set: { table: 'negativeLists' } },
    );
    await ComplianceFolderModel.collection.updateMany(unsettled, { $set: { table: null } });
    if (opened.modifiedCount > 0) {
      logger.info(
        { module: 'compliance', folders: opened.modifiedCount },
        'the negative lists folder now opens on its table',
      );
    }
  } catch (err) {
    logger.warn({ module: 'compliance', err }, 'the folders’ tables were not settled this boot');
  }
};
