// A leaver among the stores' keepers (P6 plan §7.9; design §8.6): each store whose named keeper they are gets
// a row in its history, and nothing of the store changes. HR sends the event before it saves the exit, on a
// tier that may lose it, so it is recorded and nothing else: nobody is told, and nothing depends on it. The
// store names them until somebody names another.
import { EmployeeExitedPayloadV1 } from '@ecms/contracts';
import { type EventHandler } from '../../../../platform/kernel/event-bus';
import { auditWarehouseKeeperLeft } from './warehouse-audit';
import { administrationWarehouseRepository as repository } from './warehouse.repository';

/** What the module does of `hr.employee.exited`. */
export const recordKeeperExit: EventHandler = async ({ payload }) => {
  const { employeeId } = EmployeeExitedPayloadV1.parse(payload);
  for (const warehouse of await repository.keptBy(employeeId)) {
    await auditWarehouseKeeperLeft(warehouse, employeeId);
  }
};
