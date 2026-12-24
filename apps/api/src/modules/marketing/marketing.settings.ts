// The module's two settings (docs/12-planning/marketing-module-design.md §7.1, §7.2), each one value for
// the whole company, declared as the manifest loads.
import { MarketingSettingKeys, integer, isYmd, zod3Number } from '@ecms/contracts';
import { z } from 'zod';
import { declareSetting, settingsService } from '../../platform/settings';

export const registerMarketingSettings = (): void => {
  declareSetting({
    key: MarketingSettingKeys.EndWarningDays,
    description:
      'Contracts — days of warning before a contract’s notice period, or before its end when it states none',
    schema: zod3Number().check(integer()).min(0).max(365),
    defaultValue: 30,
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: MarketingSettingKeys.LastRegisteredSigningDay,
    description:
      'Contracts — the last signing day (YYYY-MM-DD) a contract may be registered with, without approval; empty allows none',
    schema: z
      .string()
      .trim()
      .refine((day) => day === '' || isYmd(day), { message: 'must be a real YYYY-MM-DD date' }),
    defaultValue: '',
    allowedScopes: ['organization'],
  });
};

/** The company's own value: neither is a branch's or a reader's. */
const valueOf = <T>(key: string): Promise<T> =>
  settingsService.resolve<T>(key, { userId: null, branchId: null });

export const endWarningDays = (): Promise<number> =>
  valueOf<number>(MarketingSettingKeys.EndWarningDays);

/** Null: nothing may be registered. */
export const lastRegisteredSigningDay = async (): Promise<string | null> => {
  const day = await valueOf<string>(MarketingSettingKeys.LastRegisteredSigningDay);
  return day === '' ? null : day;
};
