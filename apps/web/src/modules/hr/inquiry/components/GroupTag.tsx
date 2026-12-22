// What somebody is to the company — employee, applicant, past applicant — told apart by its mark and
// its weight. Colour is left to say how they stand.
import { type ComponentType, type SVGProps } from 'react';
import { type InquiryGroup } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { BadgeIcon, ClipboardIcon, HistoryIcon } from '../../../../shared/ui/icons';

const ICON: Record<InquiryGroup, ComponentType<SVGProps<SVGSVGElement>>> = {
  applicants: ClipboardIcon,
  employees: BadgeIcon,
  past: HistoryIcon,
};

export const GroupTag = ({ of }: { of: InquiryGroup }): JSX.Element => {
  const t = useT();
  const Icon = ICON[of];
  return (
    <span className="iq-tag" data-g={of}>
      <Icon />
      {t(`inquiry.is.${of}`)}
    </span>
  );
};
