// The module's two settings — the licence warning windows (SEC-6, design §5.3).
//
// Declared at module load, before boot resolves any value, as IT and Fleet declare theirs.
//
// ORGANIZATION SCOPE ONLY. «How many days before a licence runs out do we start chasing it» is a
// company policy about dealings with police stations, not a preference a branch sets for itself —
// and two branches with different windows would produce two renewal queues that disagree about
// the same licence.
import {
  SECURITY_LICENCE_WARN_DAYS_DEFAULT,
  SecuritySettingKeys,
  integer,
  zod3Number,
} from '@ecms/contracts';
import { declareSetting } from '../../../platform/settings';

export const registerSecuritySettings = (): void => {
  declareSetting({
    key: SecuritySettingKeys.WeaponLicenceWarnDays,
    description:
      'Days before a weapon licence expires that it joins the renewal queue and raises a notification. 0 disables the early warning; an expired licence is always announced',
    schema: zod3Number().check(integer()).min(0).max(365),
    defaultValue: SECURITY_LICENCE_WARN_DAYS_DEFAULT,
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: SecuritySettingKeys.PractisingLicenceWarnDays,
    description:
      'Days before a practising licence expires that it joins the renewal queue and raises a notification. 0 disables the early warning; an expired licence is always announced',
    schema: zod3Number().check(integer()).min(0).max(365),
    defaultValue: SECURITY_LICENCE_WARN_DAYS_DEFAULT,
    allowedScopes: ['organization'],
  });
};
