// The switch over the reporting lines (P-ORG-4 E-1), declared at module load like every other HR setting.
import { z } from 'zod';
import { HrReportingSettingKeys } from '@ecms/contracts';
import { declareSetting, settingsService } from '../../../platform/settings';

export const registerHrReportingSettings = (): void => {
  // Organization only: a line reaches every branch that has the job, and a request that climbs can
  // cross from one branch to another.
  declareSetting({
    key: HrReportingSettingKeys.LinesActive,
    description:
      'Send requests by the org chart’s reporting lines — off sends them to the manager on the employee’s file',
    schema: z.boolean(),
    defaultValue: false,
    allowedScopes: ['organization'],
  });
};

export const linesActive = (): Promise<boolean> =>
  settingsService.resolve<boolean>(HrReportingSettingKeys.LinesActive, {
    userId: null,
    branchId: null,
  });
