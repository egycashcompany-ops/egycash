// Who did something, by the name the directory has for them today; no entry for an account that is
// gone or has no name.
import { type Types } from 'mongoose';
import { type LocalizedString } from '@ecms/contracts';
import { directoryProfileService } from '../../../platform/directory';

export const namesOf = async (
  userIds: readonly (Types.ObjectId | null)[],
): Promise<Map<string, LocalizedString>> => {
  const ids = userIds.flatMap((id) => (id === null ? [] : [String(id)]));
  const profiles = await directoryProfileService.resolve([...new Set(ids)]);
  return new Map(
    [...profiles].flatMap(([id, { displayName }]) =>
      displayName.ar.trim() === '' && displayName.en.trim() === '' ? [] : [[id, displayName]],
    ),
  );
};
