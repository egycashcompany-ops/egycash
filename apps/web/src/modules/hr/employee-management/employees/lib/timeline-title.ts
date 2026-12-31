// What an entry of the employee's timeline is called. Each source names its type from its own list:
// a leave's type is a leave type code (`ANNUAL`), the others are entry or action types.
import { type EmployeeTimelineItemDto } from '@ecms/contracts';
import { type useT } from '../../../../../platform/localization/useT';
import { typeLabel } from '../../../leave-management/components/typeLabel';

export const timelineTitle = (
  t: ReturnType<typeof useT>,
  item: Pick<EmployeeTimelineItemDto, 'source' | 'type'>,
): string => {
  switch (item.source) {
    case 'action':
      return t(`employees.actionType.${item.type}`);
    case 'personal':
      return t('employees.timeline.personalDataUpdated');
    case 'note':
      return t('employeeFiles.event.note');
    case 'leave':
      return t('employees.timeline.leave', { type: typeLabel(t, item.type) });
    case 'recruitment':
      return t(`employeeFiles.event.${item.type}`);
  }
};
