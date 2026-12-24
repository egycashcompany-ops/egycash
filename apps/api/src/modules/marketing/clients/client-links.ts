// Linking a client to its rows in the three lists other modules keep (design §5.2; ADR-048): the rows
// nobody holds yet, one tied, one let go, and how each link reads now. Read through the
// `platform/clients` seam only; no row of those lists is copied, moved or edited.
import {
  CLIENT_SOURCES,
  MARKETING_CLIENT_MAX_LINKS,
  foldName,
  type AddMarketingClientLink,
  type ClientSourceKey,
  type MarketingClientLink,
  type MarketingClientLinkDto,
  type MarketingUnlinkedRowsDto,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { clientSourceRows, type ClientSourceRow } from '../../../platform/clients';
import { assertCurrentVersion, isDuplicateWrite } from '../../../shared/base/master-data';
import { NotFoundError, StaleDocumentError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import {
  limitRefusal,
  linkTakenRefusal,
  sourceUnavailableRefusal,
  unknownSourceRowRefusal,
} from '../shared/refusals';
import { auditClientListChange } from './client-audit';
import { type MarketingClientDoc, type MarketingClientLinkSub } from './client.model';
import { marketingClientRepository as repository } from './client.repository';

/** How the trail names a link: the list, and the row's name, or its id once the row is gone. */
export const linkAuditValue = (source: ClientSourceKey, row: string): string => `${source}:${row}`;

/** The row a link names, as its list has it now: 503 when the list is silent, 422 when it has none. */
export const sourceRowOf = async (link: MarketingClientLink): Promise<ClientSourceRow> => {
  const rows = await clientSourceRows(link.source);
  if (rows === null) throw sourceUnavailableRefusal(link.source);
  const wanted = link.sourceId.toLowerCase();
  const row = rows.find((entry) => entry.id === wanted);
  if (row === undefined) throw unknownSourceRowRefusal('sourceId', [wanted]);
  return row;
};

const stored = (link: MarketingClientLink): MarketingClientLinkSub => ({
  source: link.source,
  sourceId: new Types.ObjectId(link.sourceId),
});

const holds = (client: MarketingClientDoc, link: MarketingClientLinkSub): boolean =>
  client.links.some(
    (entry) => entry.source === link.source && String(entry.sourceId) === String(link.sourceId),
  );

class MarketingClientLinks {
  /** Every row no client holds, in its list's own order, and the lists that did not answer. */
  async unlinked(): Promise<MarketingUnlinkedRowsDto> {
    const [held, ...answers] = await Promise.all([
      repository.allLinks(),
      ...CLIENT_SOURCES.map(async (source) => ({ source, rows: await clientSourceRows(source) })),
    ]);
    const taken = new Set(held.map((link) => `${link.source}:${String(link.sourceId)}`));
    const waiting = answers.flatMap(({ source, rows }) =>
      (rows ?? [])
        .filter((row) => !taken.has(`${source}:${row.id}`))
        .map((row) => ({ source, row, nameKey: foldName(row.name.ar) })),
    );
    // A retired client is offered nowhere new, so it is not suggested either.
    const nameKeys = [...new Set(waiting.map((entry) => entry.nameKey))];
    const clients = new Map(
      (await repository.activeByNameKeys(nameKeys)).map((client) => [client.nameKey, client]),
    );
    return {
      rows: waiting.map(({ source, row, nameKey }) => {
        const client = clients.get(nameKey);
        return {
          source,
          sourceId: row.id,
          name: row.name,
          kind: row.kind,
          isActive: row.isActive,
          suggestedClient:
            client === undefined
              ? null
              : {
                  id: String(client._id),
                  code: client.code,
                  name: { ar: client.name.ar, en: client.name.en },
                  version: client.__v,
                },
        };
      }),
      unavailable: answers.filter(({ rows }) => rows === null).map(({ source }) => source),
    };
  }

  /** Each link of a client as its list answers for it now. */
  async states(client: MarketingClientDoc): Promise<MarketingClientLinkDto[]> {
    const sources = [...new Set(client.links.map((link) => link.source))];
    const answers = new Map(
      await Promise.all(
        sources.map(async (source) => [source, await clientSourceRows(source)] as const),
      ),
    );
    return client.links.map((link) => {
      const sourceId = String(link.sourceId);
      const rows = answers.get(link.source) ?? null;
      const row = rows?.find((entry) => entry.id === sourceId);
      return {
        source: link.source,
        sourceId,
        state: rows === null ? 'unavailable' : row === undefined ? 'missing' : 'linked',
        name: row?.name ?? null,
        isActive: row?.isActive ?? null,
      };
    });
  }

  async add(
    ctx: AuthContext,
    id: string,
    input: AddMarketingClientLink,
  ): Promise<MarketingClientDoc> {
    const client = await repository.getById(id);
    assertCurrentVersion(client, input.version);
    if (client.links.length >= MARKETING_CLIENT_MAX_LINKS) {
      throw limitRefusal('links', MARKETING_CLIENT_MAX_LINKS);
    }
    const row = await sourceRowOf(input);
    const assertFree = async (): Promise<void> => {
      const holder = await repository.holderOf(input);
      if (holder !== null) throw linkTakenRefusal(holder.code);
    };
    await assertFree();

    await repository.ensureCollection();
    let linked: MarketingClientDoc | null;
    try {
      linked = await repository.pushLink(id, input.version, stored(input), ctx.userId);
    } catch (error) {
      if (isDuplicateWrite(error)) await assertFree();
      throw error;
    }
    // Every other condition was judged on this version above, so a miss is a version that moved.
    if (linked === null) throw new StaleDocumentError();
    await auditClientListChange(String(linked._id), 'link', {
      old: null,
      new: linkAuditValue(input.source, row.name.ar),
    });
    return linked;
  }

  /** Let a row go. Its list is asked only for a name to write in the trail, so its silence is no bar. */
  async remove(
    ctx: AuthContext,
    id: string,
    link: MarketingClientLink,
    version: number,
  ): Promise<MarketingClientDoc> {
    const client = await repository.getById(id);
    assertCurrentVersion(client, version);
    const entry = stored(link);
    if (!holds(client, entry)) throw new NotFoundError('this client has no such link');
    const sourceId = String(entry.sourceId);
    const row = (await clientSourceRows(link.source))?.find((one) => one.id === sourceId);

    await repository.ensureCollection();
    const unlinked = await repository.pullLink(id, version, entry, ctx.userId);
    if (unlinked === null) throw new StaleDocumentError();
    await auditClientListChange(String(unlinked._id), 'link', {
      old: linkAuditValue(link.source, row?.name.ar ?? sourceId),
      new: null,
    });
    return unlinked;
  }
}

export const marketingClientLinks = new MarketingClientLinks();
