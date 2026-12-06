import { type ClientSession } from 'mongoose';
import { BaseRepository } from '../../../../../shared/base/base.repository';
import {
  ID_CARD_SETTINGS_KEY,
  IdCardSettingsModel,
  type IdCardSettingsDoc,
} from './id-card-settings.model';

class IdCardSettingsRepository extends BaseRepository<IdCardSettingsDoc> {
  constructor() {
    // The company's card, not a branch's: the card's print grant decides (see the service).
    super(IdCardSettingsModel, {});
  }

  /** The one live row, in `session` when given; `null` before anybody saved. */
  async findCurrent(session?: ClientSession): Promise<IdCardSettingsDoc | null> {
    return this.model
      .findOne({ key: ID_CARD_SETTINGS_KEY, isDeleted: false })
      .session(session ?? null)
      .lean<IdCardSettingsDoc>()
      .exec();
  }
}

export const idCardSettingsRepository = new IdCardSettingsRepository();
