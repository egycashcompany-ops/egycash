// Where each department's own screens open, and the key that opens them. A reader of the company's
// figures does not necessarily hold a department's own keys: the button is drawn only for somebody
// it would let in.
import { type CompanyDepartment } from '@ecms/contracts';

export const DEPARTMENT_SCREEN: Record<CompanyDepartment, { to: string; permission: string }> = {
  operations: { to: '/operations', permission: 'operationsShipment.view' },
  atm: { to: '/atm', permission: 'atmReplenishment.view' },
  fleet: { to: '/fleet', permission: 'fleetDashboard.view' },
  hr: { to: '/attendance/daily', permission: 'attendance.view' },
  security: { to: '/security/dashboard', permission: 'securityReport.view' },
  it: { to: '/it', permission: 'itAsset.view' },
  gold: { to: '/gold', permission: 'goldReport.view' },
  administration: { to: '/administration', permission: 'administrationPurchaseRequest.view' },
};
