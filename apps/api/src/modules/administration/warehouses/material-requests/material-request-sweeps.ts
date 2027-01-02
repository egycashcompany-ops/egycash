// The daily sweep of the material requests waiting on their chains (P6 plan §11.2; OD-61 A; ADR-041 decision
// 3): the module's scheduled task `administration.materialRequestApprovals`, declared in the manifest. It is
// the sweep every document on a chain shares (`shared/approval-sweep.ts`), over the requests.
import { sweepApprovals } from '../../shared/approval-sweep';
import { materialRequestApprovers } from './material-request-approval';
import { sendReminder, sendStuck } from './material-request-notices';
import type { AdministrationMaterialRequestDoc } from './material-request.model';
import { administrationMaterialRequestRepository as repository } from './material-request.repository';

class MaterialRequestSweeps {
  /** One run over every request waiting on its chain, at `now`: one instant, so one Cairo date. */
  async run(now: Date = new Date()): Promise<void> {
    await sweepApprovals<AdministrationMaterialRequestDoc>(
      {
        name: 'the material-request sweep',
        noun: 'request',
        idField: 'materialRequestId',
        pageAfter: (lastId) => repository.pendingApprovalAfter(lastId),
        approversOf: materialRequestApprovers,
        movedMessage: 'the department of a waiting material request no longer lies in its branch',
        remind: sendReminder,
        stuck: sendStuck,
      },
      now,
    );
  }
}

export const materialRequestSweeps = new MaterialRequestSweeps();
