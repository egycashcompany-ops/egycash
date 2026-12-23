// One mark for each group, and for everybody: on its door, its title and a person's tag.
import { type ComponentType, type SVGProps } from 'react';
import { type InquiryGroup } from '@ecms/contracts';
import { BadgeIcon, ClipboardIcon, HistoryIcon, UsersIcon } from '../../../../shared/ui/icons';

export const GROUP_ICON: Record<InquiryGroup | 'all', ComponentType<SVGProps<SVGSVGElement>>> = {
  all: UsersIcon,
  applicants: ClipboardIcon,
  employees: BadgeIcon,
  past: HistoryIcon,
};

export const GroupTile = ({ of }: { of: InquiryGroup | 'all' }): JSX.Element => {
  const Icon = GROUP_ICON[of];
  return (
    <span className="iq-tile" aria-hidden>
      <Icon />
    </span>
  );
};
