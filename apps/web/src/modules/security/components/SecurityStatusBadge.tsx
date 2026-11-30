// A person's employment status as the security screens print it. HR's fact, read fresh through
// `/security/employees`; this only picks the tone and the label, and never infers a status from
// any other field.
//
// `exited` is the one that matters most here, and for a reason particular to this department: a
// licence the company extracted in somebody's name outlives the employment that justified it, so
// a leaver stays on these screens long after they stop appearing anywhere else. A row that did
// not say so would read as a current guard.
import { type EmployeeStatus } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { StatusBadge, type Tone } from '../../../shared/ui/Badge';

const TONES: Readonly<Record<EmployeeStatus, Tone>> = {
  probation: 'info',
  active: 'success',
  onLeave: 'brand',
  suspended: 'warning',
  exited: 'neutral',
};

export const SecurityStatusBadge = ({ status }: { status: EmployeeStatus }): JSX.Element => {
  const t = useT();
  return <StatusBadge tone={TONES[status]} label={t(`security.employees.status.${status}`)} />;
};
