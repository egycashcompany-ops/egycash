// What a client's writes leave behind: one row per act (`shared/record-audit.ts`), and a paper or a
// link added or removed is one `update` row naming it, not the whole list.
import { auditService } from '../../../platform/audit';
import { MASTER_DATA_AUDIT_ACTION } from '../../../shared/base/master-data';
import { auditCreated, auditEdited } from '../shared/record-audit';
import { type MarketingClientDoc } from './client.model';

/** The audited client, and the entity its papers are filed under: one LITERAL pair. */
export const clientEntityRef = (id: string) => ({
  moduleId: 'marketing',
  entityType: 'client',
  entityId: id,
});

/** The client's facts as the trail compares them. `nameKey` is the Arabic name folded, so it is out. */
const snapshot = (client: MarketingClientDoc) => ({
  code: client.code,
  'name.ar': client.name.ar,
  'name.en': client.name.en,
  kind: client.kind,
  address: client.address,
  taxNumber: client.taxNumber,
  commercialRegistry: client.commercialRegistry,
  contacts: client.contacts,
  notes: client.notes,
  isActive: client.isActive,
});

export const auditClientCreated = (client: MarketingClientDoc): Promise<void> =>
  auditCreated(clientEntityRef(String(client._id)), snapshot(client));

export const auditClientEdited = (
  before: MarketingClientDoc,
  after: MarketingClientDoc,
): Promise<void> =>
  auditEdited(clientEntityRef(String(after._id)), snapshot(before), snapshot(after));

/** A paper by its label, or a link as `source:name`; `old` or `new` is null as it came or went. */
export const auditClientListChange = async (
  id: string,
  field: 'paper' | 'link',
  change: { old: string | null; new: string | null },
): Promise<void> => {
  await auditService.record({
    entityRef: clientEntityRef(id),
    action: MASTER_DATA_AUDIT_ACTION.edit,
    changes: [{ field, ...change }],
  });
};
