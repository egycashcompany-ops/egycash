// The module's records as the API answers them. Pure, so each shape is tested without a database.
import {
  CLIENT_SOURCES,
  type LocalizedString,
  type MarketingAreaDto,
  type MarketingClientDetailDto,
  type MarketingClientDto,
  type MarketingClientLinkDto,
  type MarketingListRowDto,
  type MarketingServiceDto,
  type ScanStatus,
} from '@ecms/contracts';
import { type MarketingClientDoc } from './clients/client.model';
import {
  type MarketingAreaDoc,
  type MarketingListRowDoc,
  type MarketingServiceDoc,
} from './lists/list-row.model';

const nameOf = (name: LocalizedString): LocalizedString => ({ ar: name.ar, en: name.en });

/** What every record of the module answers beside its own fields. */
const recordOf = (doc: MarketingListRowDoc | MarketingClientDoc) => ({
  id: String(doc._id),
  name: nameOf(doc.name),
  isActive: doc.isActive,
  version: doc.__v,
  createdAt: doc.createdAt.toISOString(),
  updatedAt: doc.updatedAt.toISOString(),
});

export const toMarketingListRowDto = (row: MarketingListRowDoc): MarketingListRowDto => ({
  ...recordOf(row),
  sortOrder: row.sortOrder,
});

export const toMarketingAreaDto = (
  row: MarketingAreaDoc,
  /** The areas around them, by id. */
  names: ReadonlyMap<string, LocalizedString>,
): MarketingAreaDto => {
  const insideAreaId = row.insideAreaId == null ? null : String(row.insideAreaId);
  const around = insideAreaId === null ? undefined : names.get(insideAreaId);
  return {
    ...toMarketingListRowDto(row),
    insideAreaId,
    insideAreaName: around === undefined ? null : nameOf(around),
  };
};

export const toMarketingServiceDto = (row: MarketingServiceDoc): MarketingServiceDto => ({
  ...toMarketingListRowDto(row),
  line: row.line,
});

export const toMarketingClientDto = (client: MarketingClientDoc): MarketingClientDto => ({
  ...recordOf(client),
  code: client.code,
  kind: client.kind,
  taxNumber: client.taxNumber,
  commercialRegistry: client.commercialRegistry,
  linkedSources: CLIENT_SOURCES.filter((source) =>
    client.links.some((link) => link.source === source),
  ),
});

/** What a client's page reads beside the record: its links now, its papers' scans, their kinds. */
export interface ClientDetailFacts {
  links: MarketingClientLinkDto[];
  /** By file id; null for a file that is gone. */
  scanStates: ReadonlyMap<string, ScanStatus | null>;
  kindNames: ReadonlyMap<string, LocalizedString>;
}

export const toMarketingClientDetailDto = (
  client: MarketingClientDoc,
  facts: ClientDetailFacts,
): MarketingClientDetailDto => ({
  ...toMarketingClientDto(client),
  address: client.address,
  contacts: client.contacts.map(({ name, role, phone, email }) => ({ name, role, phone, email })),
  notes: client.notes,
  links: facts.links,
  papers: client.papers.map((paper) => {
    const kindName = facts.kindNames.get(String(paper.kindId));
    return {
      paperId: String(paper.paperId),
      kindId: String(paper.kindId),
      kindName: kindName === undefined ? null : nameOf(kindName),
      label: paper.label,
      fileName: paper.fileName,
      mime: paper.mime,
      size: paper.size,
      addedByUserId: String(paper.addedByUserId),
      addedAt: paper.addedAt.toISOString(),
      scanStatus: facts.scanStates.get(String(paper.fileId)) ?? null,
    };
  }),
});
