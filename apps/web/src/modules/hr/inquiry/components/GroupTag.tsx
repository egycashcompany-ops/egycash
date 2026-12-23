// What somebody is to the company — employee, applicant, past applicant — told apart by its mark and
// its weight. Colour is left to say how they stand.
import { type InquiryGroup } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { GROUP_ICON } from './group-icons';

export const GroupTag = ({ of }: { of: InquiryGroup }): JSX.Element => {
  const t = useT();
  const Icon = GROUP_ICON[of];
  return (
    <span className="iq-tag" data-g={of}>
      <Icon />
      {t(`inquiry.is.${of}`)}
    </span>
  );
};
