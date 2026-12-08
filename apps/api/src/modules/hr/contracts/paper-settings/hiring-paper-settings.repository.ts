import { type ClientSession } from 'mongoose';
import { BaseRepository } from '../../../../shared/base/base.repository';
import {
  HIRING_PAPER_SETTINGS_KEY,
  HiringPaperSettingsModel,
  type HiringPaperSettingsDoc,
} from './hiring-paper-settings.model';

class HiringPaperSettingsRepository extends BaseRepository<HiringPaperSettingsDoc> {
  constructor() {
    // The company's facts, not a branch's: the template grant company-wide decides (the service).
    super(HiringPaperSettingsModel, {});
  }

  /** The one live row, in `session` when given; `null` before anybody saved. */
  async findCurrent(session?: ClientSession): Promise<HiringPaperSettingsDoc | null> {
    return this.model
      .findOne({ key: HIRING_PAPER_SETTINGS_KEY, isDeleted: false })
      .session(session ?? null)
      .lean<HiringPaperSettingsDoc>()
      .exec();
  }
}

export const hiringPaperSettingsRepository = new HiringPaperSettingsRepository();
