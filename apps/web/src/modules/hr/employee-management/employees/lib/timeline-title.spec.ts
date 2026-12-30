// What an entry of the employee's timeline is called. A leave showed a raw catalogue key
// («employeeFiles.event.ANNUAL»), because its type is a leave type code.
import { describe, expect, it } from 'vitest';
import { type EmployeeTimelineItemDto, type Locale } from '@ecms/contracts';
import { translate } from '../../../../../platform/localization/i18n';
import { timelineTitle } from './timeline-title';

const title = (locale: Locale, source: EmployeeTimelineItemDto['source'], type: string): string =>
  timelineTitle((key, params) => translate(locale, key, params), { source, type });

describe('the title of a timeline entry', () => {
  it('names a leave by its type, in both languages', () => {
    expect(title('ar', 'leave', 'ANNUAL')).toBe('إجازة: سنوية');
    expect(title('en', 'leave', 'ANNUAL')).toBe('Leave: Annual');
  });

  it('shows the code of a leave type the company added, as the leave pages do', () => {
    expect(title('ar', 'leave', 'STUDY-1')).toBe('إجازة: STUDY-1');
  });

  it.each([
    ['action', 'transfer', 'employees.actionType.transfer'],
    ['personal', 'personalDataUpdated', 'employees.timeline.personalDataUpdated'],
    ['note', 'note', 'employeeFiles.event.note'],
    ['recruitment', 'employeeCreated', 'employeeFiles.event.employeeCreated'],
  ] as const)('keeps the title of the other sources: %s', (source, type, key) => {
    expect(title('ar', source, type)).toBe(translate('ar', key));
    expect(title('ar', source, type)).not.toBe(key);
  });
});
