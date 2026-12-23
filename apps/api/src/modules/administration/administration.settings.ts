// The module's settings (P3 plan §8.3), declared as the manifest loads, before boot resolves any
// value: who signs its papers. For each of three roles, a title and a name, one value for the whole
// company, in the shape of Fleet's signature block.
//
// People move and posts are renamed, so neither is code. A title is required: a signature block
// stands over an office. A name may stay blank, where Fleet refuses one: an office must be able to
// print before anyone has typed its holder, over a blank line for the pen (P3 plan §1.4 item 5).
// The names default to blank, since people's names do not belong in the code.
//
// Read through `signatoriesInForce` (`shared/signatories.ts`) alone, but for the policy page's save,
// which compares what it is sent with the stored values too (`procurement-policy`).
import { AdministrationSettingKeys, utf16Max } from '@ecms/contracts';
import { z } from 'zod';
import { declareSetting } from '../../platform/settings';

/** One line of a signature block. */
const line = z.string().trim().check(utf16Max(160));

export const registerAdministrationSettings = (): void => {
  const title = (key: string, description: string, defaultValue: string): void =>
    declareSetting({
      key,
      description,
      schema: line.min(1),
      defaultValue,
      allowedScopes: ['organization'],
    });
  const name = (key: string, description: string): void =>
    declareSetting({
      key,
      description,
      schema: line,
      defaultValue: '',
      allowedScopes: ['organization'],
    });

  title(
    AdministrationSettingKeys.ProcurementOfficerTitle,
    'Purchasing papers — the title of the procurement officer who signs',
    'مسؤول المشتريات',
  );
  name(
    AdministrationSettingKeys.ProcurementOfficerName,
    'Purchasing papers — the name of the procurement officer who signs',
  );
  title(
    AdministrationSettingKeys.ProcurementManagerTitle,
    'Purchasing papers — the title of the procurement manager who signs',
    'مدير المشتريات',
  );
  name(
    AdministrationSettingKeys.ProcurementManagerName,
    'Purchasing papers — the name of the procurement manager who signs',
  );
  title(
    AdministrationSettingKeys.AffairsManagerTitle,
    'Purchasing papers — the title of the Administrative Affairs manager who signs',
    'مدير الشئون الإدارية',
  );
  name(
    AdministrationSettingKeys.AffairsManagerName,
    'Purchasing papers — the name of the Administrative Affairs manager who signs',
  );
};
