// Clients (design §5.1): add, correct, retire. The code «CL-00001» is taken from the module's counter
// as the first write of the create's transaction, so a refused create gives its number back.
import {
  foldName,
  formatMarketingClientCode,
  type CreateMarketingClient,
  type ListMarketingClientsQuery,
  type MarketingClientContact,
  type MarketingClientLink,
  type Paginated,
  type UpdateMarketingClient,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { assertCurrentVersion, isDuplicateWrite } from '../../../shared/base/master-data';
import { type AppError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { ensureCounter, nextNumber } from '../shared/counter';
import { searchClause } from '../shared/name-search';
import { duplicateRefusal, linkTakenRefusal, retiredReferenceRefusal } from '../shared/refusals';
import { auditClientCreated, auditClientEdited, auditClientListChange } from './client-audit';
import { linkAuditValue, sourceRowOf } from './client-links';
import { type MarketingClientContactSub, type MarketingClientDoc } from './client.model';
import { marketingClientRepository as repository } from './client.repository';

const CODE_COUNTER = 'client:global';

/** The code counter, raised to the highest code given: at every boot, and before every create. */
export const ensureClientCodeCounter = async (): Promise<void> => {
  await ensureCounter(CODE_COUNTER, await repository.highestCodeNumber());
};

/** A contact as it is stored: what it was not given is null. */
const contactsFrom = (contacts: readonly MarketingClientContact[]): MarketingClientContactSub[] =>
  contacts.map((contact) => ({
    name: contact.name,
    role: contact.role ?? null,
    phone: contact.phone ?? null,
    email: contact.email ?? null,
  }));

class MarketingClientService {
  async list(query: ListMarketingClientsQuery): Promise<Paginated<MarketingClientDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.kind !== undefined) filter.kind = query.kind;
    if (query.isActive !== undefined) filter.isActive = query.isActive;
    const search = searchClause(query.search, foldName, [
      'code',
      'name.ar',
      'name.en',
      'taxNumber',
      'commercialRegistry',
    ]);
    if (search !== null) filter.$or = search;
    return repository.list({
      filter,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      sortableFields: ['code', 'name.ar', 'createdAt'],
    });
  }

  getById(id: string): Promise<MarketingClientDoc> {
    return repository.getById(id);
  }

  /** These clients by id, a retired one's included, for the contracts that name them. */
  async byIds(ids: readonly string[]): Promise<ReadonlyMap<string, MarketingClientDoc>> {
    const clients = await repository.findByIdsSystem(ids);
    return new Map(clients.map((client) => [String(client._id), client]));
  }

  /** The clients a search names, for a register that shows them beside its own rows. */
  async idsMatching(search: string): Promise<Types.ObjectId[]> {
    const named = searchClause(search, foldName, ['code', 'name.ar', 'name.en']);
    return named === null ? [] : repository.idsWhere(named);
  }

  /** It may be chosen anew: 404 for a client that does not exist, 422 for a retired one. */
  async assertChoosable(id: string): Promise<void> {
    const client = await repository.getById(id);
    if (!client.isActive) throw retiredReferenceRefusal('clientId', [id.toLowerCase()]);
  }

  async create(input: CreateMarketingClient, ctx: AuthContext): Promise<MarketingClientDoc> {
    const nameKey = foldName(input.name.ar);
    const row = input.link === undefined ? null : await sourceRowOf(input.link);
    const conflict = () => this.conflict(nameKey, undefined, input.link);
    await this.refuse(conflict);

    await repository.ensureCollection();
    await ensureClientCodeCounter();
    let client: MarketingClientDoc;
    try {
      client = await unitOfWork(async (session) => {
        const seq = await nextNumber(CODE_COUNTER, session);
        return repository.create(
          {
            code: formatMarketingClientCode(seq),
            name: input.name,
            nameKey,
            kind: input.kind,
            address: input.address ?? null,
            taxNumber: input.taxNumber ?? null,
            commercialRegistry: input.commercialRegistry ?? null,
            contacts: contactsFrom(input.contacts),
            links:
              input.link === undefined
                ? []
                : [
                    {
                      source: input.link.source,
                      sourceId: new Types.ObjectId(input.link.sourceId),
                    },
                  ],
            papers: [],
            notes: input.notes ?? null,
            isActive: true,
          },
          { by: ctx.userId, session },
        );
      });
    } catch (error) {
      throw (isDuplicateWrite(error) ? await conflict() : null) ?? error;
    }
    await auditClientCreated(client);
    if (input.link !== undefined && row !== null) {
      await auditClientListChange(String(client._id), 'link', {
        old: null,
        new: linkAuditValue(input.link.source, row.name.ar),
      });
    }
    return client;
  }

  async update(
    id: string,
    input: UpdateMarketingClient,
    ctx: AuthContext,
  ): Promise<MarketingClientDoc> {
    const before = await repository.getById(id);
    assertCurrentVersion(before, input.version);
    const { version, name, contacts, ...fields } = input;
    const nameKey = name === undefined ? before.nameKey : foldName(name.ar);
    const conflict = () => this.conflict(nameKey, id, undefined);
    await this.refuse(conflict);

    const set: Partial<MarketingClientDoc> = Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined),
    );
    if (name !== undefined) {
      set.name = name;
      set.nameKey = nameKey;
    }
    if (contacts !== undefined) set.contacts = contactsFrom(contacts);
    await repository.ensureCollection();
    let after: MarketingClientDoc;
    try {
      after = await repository.updateById(id, set, { by: ctx.userId, version });
    } catch (error) {
      throw (isDuplicateWrite(error) ? await conflict() : null) ?? error;
    }
    await auditClientEdited(before, after);
    return after;
  }

  /**
   * Why this write would be refused, or null: another client has the name, or the row. Asked before
   * the write, and again when a unique index refused one that raced past the first answer.
   */
  private async conflict(
    nameKey: string,
    exceptId: string | undefined,
    link: MarketingClientLink | undefined,
  ): Promise<AppError | null> {
    if (await repository.nameIsTaken(nameKey, exceptId)) return duplicateRefusal('name');
    const holder = link === undefined ? null : await repository.holderOf(link);
    return holder === null ? null : linkTakenRefusal(holder.code);
  }

  private async refuse(conflict: () => Promise<AppError | null>): Promise<void> {
    const refusal = await conflict();
    if (refusal !== null) throw refusal;
  }
}

export const marketingClientService = new MarketingClientService();
