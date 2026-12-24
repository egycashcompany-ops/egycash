// The module's records as the API answers them. Pure, so each shape is tested without a database.
import {
  CLIENT_SOURCES,
  marketingContractStanding,
  marketingTermEndsOn,
  type LocalizedString,
  type MarketingAgreementPaperDto,
  type MarketingAnnexDto,
  type MarketingAreaDto,
  type MarketingClientDetailDto,
  type MarketingClientDto,
  type MarketingClientLinkDto,
  type MarketingClientPaperDto,
  type MarketingContractDto,
  type MarketingListRowDto,
  type MarketingServiceDto,
  type ScanStatus,
} from '@ecms/contracts';
import { type MarketingAnnexDoc } from './annexes/annex.model';
import { type MarketingClientDoc } from './clients/client.model';
import { contractDatesOf, type MarketingContractDoc } from './contracts/contract.model';
import {
  type MarketingAreaDoc,
  type MarketingListRowDoc,
  type MarketingServiceDoc,
} from './lists/list-row.model';
import { type MarketingAgreementPaperSub } from './shared/agreement';
import { type MarketingPaperSub } from './shared/papers';

export const nameOf = (name: LocalizedString): LocalizedString => ({ ar: name.ar, en: name.en });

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

/** What a record's papers are shown with. */
export interface PaperFacts {
  /** By file id; null for a file that is gone. */
  scanStates: ReadonlyMap<string, ScanStatus | null>;
  kindNames: ReadonlyMap<string, LocalizedString>;
}

const paperCore = (
  paper: Omit<MarketingPaperSub, 'kindId'>,
  { scanStates }: PaperFacts,
): Omit<MarketingClientPaperDto, 'kindId' | 'kindName'> => ({
  paperId: String(paper.paperId),
  label: paper.label,
  fileName: paper.fileName,
  mime: paper.mime,
  size: paper.size,
  addedByUserId: String(paper.addedByUserId),
  addedAt: paper.addedAt.toISOString(),
  scanStatus: scanStates.get(String(paper.fileId)) ?? null,
});

const kindNameOf = (kindId: string | null, { kindNames }: PaperFacts): LocalizedString | null => {
  const name = kindId === null ? undefined : kindNames.get(kindId);
  return name === undefined ? null : nameOf(name);
};

/** What a client's page reads beside the record: its links now, and its papers' facts. */
export interface ClientDetailFacts extends PaperFacts {
  links: MarketingClientLinkDto[];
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
    const kindId = String(paper.kindId);
    return { ...paperCore(paper, facts), kindId, kindName: kindNameOf(kindId, facts) };
  }),
});

// ── Contracts and annexes ───────────────────────────────────────────────────

/** What a contract's row is shown with, read once for a whole page of them. */
export interface ContractFacts {
  clients: ReadonlyMap<string, MarketingClientDoc>;
  services: ReadonlyMap<string, MarketingServiceDoc>;
  /** The Cairo day, and the days of warning before a contract's notice period. */
  today: string;
  leadDays: number;
}

export const toMarketingContractDto = (
  contract: MarketingContractDoc,
  { clients, services, today, leadDays }: ContractFacts,
): MarketingContractDto => {
  const dates = contractDatesOf(contract);
  const client = clients.get(String(contract.clientId));
  return {
    id: String(contract._id),
    code: contract.code,
    title: contract.title,
    clientReference: contract.clientReference,
    client: {
      id: String(contract.clientId),
      code: client?.code ?? '',
      name: client === undefined ? { ar: '', en: '' } : nameOf(client.name),
    },
    services: contract.serviceIds.flatMap((id) => {
      const service = services.get(String(id));
      return service === undefined
        ? []
        : [{ id: String(id), name: nameOf(service.name), line: service.line }];
    }),
    status: contract.status,
    startsOn: contract.startsOn,
    endsOn: contract.endsOn,
    annexEndsOn: contract.annexEndsOn,
    termEndsOn: marketingTermEndsOn(dates, today),
    terminatedOn: contract.terminatedOn,
    termMonths: contract.termMonths,
    renewalMode: contract.renewal.mode,
    standing: marketingContractStanding(
      { ...dates, status: contract.status, noticeDays: contract.renewal.noticeDays },
      today,
      leadDays,
    ),
    registered: contract.registered,
    version: contract.__v,
    createdAt: contract.createdAt.toISOString(),
    updatedAt: contract.updatedAt.toISOString(),
  };
};

export const toMarketingAnnexDto = (
  annex: MarketingAnnexDoc,
  priceTableId: string | null,
): MarketingAnnexDto => ({
  id: String(annex._id),
  contractId: String(annex.contractId),
  no: annex.no,
  kind: annex.kind,
  subject: annex.subject,
  status: annex.status,
  signedOn: annex.signedOn,
  effectiveFrom: annex.effectiveFrom,
  newEndsOn: annex.newEndsOn,
  priceTableId,
  registered: annex.registered,
  version: annex.__v,
  createdAt: annex.createdAt.toISOString(),
  updatedAt: annex.updatedAt.toISOString(),
});

export const toMarketingAgreementPaperDto = (
  paper: MarketingAgreementPaperSub,
  facts: PaperFacts,
): MarketingAgreementPaperDto => {
  const kindId = paper.kindId === null ? null : String(paper.kindId);
  return {
    ...paperCore(paper, facts),
    kindId,
    kindName: kindNameOf(kindId, facts),
    isSignedCopy: paper.isSignedCopy,
  };
};
