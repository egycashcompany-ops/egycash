// The calls of a contract and of an annex (ADR-013), one per endpoint of
// `apps/api/src/modules/marketing/shared/agreement.routes.ts` and `contracts/contract.routes.ts`. The two
// kinds of document have the same paths under their own prefix, and every write but a deletion answers
// the document's whole detail, its version and what may be done next included.
import {
  type CreateMarketingAnnex,
  type CreateMarketingContract,
  type DecideMarketingAgreement,
  type Locale,
  type MarketingAgreementKind,
  type MarketingAnnexDetailDto,
  type MarketingContractDetailDto,
  type MarketingContractDto,
  type Paginated,
  type TerminateMarketingContract,
  type UpdateMarketingAnnex,
  type UpdateMarketingContract,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  downloadExport,
  fetchBlob,
  get,
  getPage,
  patch,
  post,
  upload,
} from '../../../shared/lib/api-client';
import { type MarketingListParams } from './lists-api';

/** What each kind's page reads. */
export interface AgreementDetails {
  contract: MarketingContractDetailDto;
  annex: MarketingAnnexDetailDto;
}
export type AgreementDetail<K extends MarketingAgreementKind = MarketingAgreementKind> =
  AgreementDetails[K];

const BASES: Readonly<Record<MarketingAgreementKind, string>> = {
  contract: '/marketing/contracts',
  annex: '/marketing/annexes',
};

/** A document as an act names it: which one, and the version it was read at. */
export interface AgreementRef<K extends MarketingAgreementKind = MarketingAgreementKind> {
  kind: K;
  id: string;
  version: number;
}
type Answer<K extends MarketingAgreementKind> = Promise<AgreementDetails[K]>;
const pathOf = ({ kind, id }: Pick<AgreementRef, 'kind' | 'id'>): string => `${BASES[kind]}/${id}`;

export const listContracts = (
  params: MarketingListParams,
): Promise<Paginated<MarketingContractDto>> =>
  getPage<MarketingContractDto>(`/marketing/contracts${buildQuery(params)}`);

/** The register as a file: what the filters leave, and no price. */
export const exportContracts = (params: MarketingListParams, locale: Locale): Promise<void> =>
  downloadExport(
    `/marketing/contracts/export${buildQuery({ ...params, locale })}`,
    'contracts.csv',
  );

export const getAgreement = <K extends MarketingAgreementKind>(kind: K, id: string): Answer<K> =>
  get<AgreementDetails[K]>(`${BASES[kind]}/${id}`);

export const createContract = (
  body: CreateMarketingContract,
): Promise<MarketingContractDetailDto> =>
  post<MarketingContractDetailDto>('/marketing/contracts', body);

export const createAnnex = (
  contractId: string,
  body: CreateMarketingAnnex,
): Promise<MarketingAnnexDetailDto> =>
  post<MarketingAnnexDetailDto>(`/marketing/contracts/${contractId}/annexes`, body);

export const updateContract = (
  id: string,
  body: UpdateMarketingContract,
): Promise<MarketingContractDetailDto> =>
  patch<MarketingContractDetailDto>(`/marketing/contracts/${id}`, body);

export const updateAnnex = (
  id: string,
  body: UpdateMarketingAnnex,
): Promise<MarketingAnnexDetailDto> =>
  patch<MarketingAnnexDetailDto>(`/marketing/annexes/${id}`, body);

/** `?version=`, since a DELETE carries no body. */
export const deleteAgreement = (of: AgreementRef): Promise<void> =>
  del<void>(`${pathOf(of)}${buildQuery({ version: of.version })}`);

// ── The acts ────────────────────────────────────────────────────────────────

export const submitAgreement = <K extends MarketingAgreementKind>(of: AgreementRef<K>): Answer<K> =>
  post<AgreementDetails[K]>(`${pathOf(of)}/submission`, { version: of.version });

export const withdrawAgreement = <K extends MarketingAgreementKind>(
  of: AgreementRef<K>,
): Answer<K> =>
  del<AgreementDetails[K]>(`${pathOf(of)}/submission${buildQuery({ version: of.version })}`);

export const reopenAgreement = <K extends MarketingAgreementKind>(of: AgreementRef<K>): Answer<K> =>
  post<AgreementDetails[K]>(`${pathOf(of)}/reopening`, { version: of.version });

export const decideAgreement = <K extends MarketingAgreementKind>(
  of: AgreementRef<K>,
  choice: Omit<DecideMarketingAgreement, 'version'>,
): Answer<K> =>
  post<AgreementDetails[K]>(`${pathOf(of)}/approval-decisions`, {
    ...choice,
    version: of.version,
  });

/** Multipart: the signed copy named `file`, with the day and the version beside it. */
export const activateAgreement = <K extends MarketingAgreementKind>(
  of: AgreementRef<K>,
  { how, signedOn, file }: { how: 'signing' | 'registration'; signedOn: string; file: File },
): Answer<K> => {
  const form = new FormData();
  form.append('file', file);
  form.append('signedOn', signedOn);
  form.append('version', String(of.version));
  return upload<AgreementDetails[K]>(`${pathOf(of)}/${how}`, form);
};

export const terminateContract = (
  id: string,
  body: TerminateMarketingContract,
): Promise<MarketingContractDetailDto> =>
  post<MarketingContractDetailDto>(`/marketing/contracts/${id}/termination`, body);

// ── Papers ──────────────────────────────────────────────────────────────────

/** Multipart: the file part named `file`, with the text fields the contract reads beside it. */
export const addAgreementPaper = <K extends MarketingAgreementKind>(
  of: AgreementRef<K>,
  { file, kindId, label }: { file: File; kindId: string; label: string },
): Answer<K> => {
  const form = new FormData();
  form.append('file', file);
  form.append('kindId', kindId);
  form.append('label', label);
  form.append('version', String(of.version));
  return upload<AgreementDetails[K]>(`${pathOf(of)}/papers`, form);
};

export const removeAgreementPaper = <K extends MarketingAgreementKind>(
  of: AgreementRef<K>,
  paperId: string,
): Answer<K> =>
  del<AgreementDetails[K]>(`${pathOf(of)}/papers/${paperId}${buildQuery({ version: of.version })}`);

/** A paper's bytes, for a reader who sees the prices the signed copy shows. */
export const fetchAgreementPaper = (
  of: Pick<AgreementRef, 'kind' | 'id'>,
  paperId: string,
): Promise<Blob> => fetchBlob(`${pathOf(of)}/papers/${paperId}`);
