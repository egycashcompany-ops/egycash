// HR's side of the candidate documents. The staff surface, not the portal's.
//
// Every call here names an applicant, which is exactly the difference from
// `applicant-portal-api.ts`: a reviewer works through other people's files by definition, and it
// is a permission that lets them, not a session that happens to be theirs.
import {
  type ApplicantFolderDetailDto,
  type ApplicantFolderDto,
  type CardAutoFixOverviewDto,
  type CardAutoFixRunDto,
  type NationalIdCardAutoFixDto,
  type BulkDeleteApplicantFolders,
  type DeleteApplicantFolder,
  type DeleteApplicantFoldersResultDto,
  type DeletedApplicantFolderDto,
  type DownloadTicketDto,
  type NationalIdCardHistoryDto,
  type NationalIdCardSide,
  type ApplicantDocumentSetDto,
  type Paginated,
  type ReviewApplicantDocument,
  type SwapNationalIdCardSides,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  fetchBlob,
  get,
  getPage,
  post,
  upload,
} from '../../../../../shared/lib/api-client';

const BASE = '/hr/applicant-documents';

export interface ApplicantDocumentSetParams {
  page: number;
  pageSize: number;
  pendingOnly?: boolean;
  search?: string;
  [key: string]: string | number | boolean | undefined;
}

export const fetchApplicantDocumentSets = (
  params: ApplicantDocumentSetParams,
): Promise<Paginated<ApplicantDocumentSetDto>> => getPage(`${BASE}${buildQuery(params)}`);

export const fetchApplicantDocumentSet = (applicantId: string): Promise<ApplicantDocumentSetDto> =>
  get(`${BASE}/${applicantId}`);

export const reviewApplicantDocument = (input: {
  applicantId: string;
  typeId: string;
  body: ReviewApplicantDocument;
}): Promise<ApplicantDocumentSetDto> =>
  post(`${BASE}/${input.applicantId}/documents/${input.typeId}/review`, input.body);

// ── Folders: everything kept for each applicant ─────────────────────────────

export interface ApplicantFolderParams {
  page: number;
  pageSize: number;
  search?: string;
  [key: string]: string | number | boolean | undefined;
}

export const fetchApplicantFolders = (
  params: ApplicantFolderParams,
): Promise<Paginated<ApplicantFolderDto>> => getPage(`${BASE}/folders${buildQuery(params)}`);

export const fetchApplicantFolder = (applicantId: string): Promise<ApplicantFolderDetailDto> =>
  get(`${BASE}/folders/${applicantId}`);

/**
 * Empty one applicant's folder. `applicantDocument.delete`, and refused outright for a candidate
 * who was hired or is being hired — the API decides, so a disabled button is a courtesy.
 */
export const deleteApplicantFolder = (
  applicantId: string,
  body: DeleteApplicantFolder,
): Promise<DeletedApplicantFolderDto> => del(`${BASE}/folders/${applicantId}`, body);

/** Empty several. Partial by contract: the answer says what went and what was kept. */
export const bulkDeleteApplicantFolders = (
  body: BulkDeleteApplicantFolders,
): Promise<DeleteApplicantFoldersResultDto> => post(`${BASE}/folders/bulk-delete`, body);

/** A URL for one file's bytes, usable by <img>, a new tab or a download link. */
export const fileTicket = async (fileId: string): Promise<DownloadTicketDto> => {
  // Read through HR (`/hr/recruitment-files`), not the platform-wide `file.download` that HR
  // roles do not hold. The bytes become a same-origin object URL, which an <img>, a new tab and a
  // download link all accept exactly as they accepted the signed link.
  const blob = await fetchBlob(`/hr/recruitment-files/${fileId}/content`);
  return {
    url: URL.createObjectURL(blob),
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  };
};

// ── HR fixing a folder ──────────────────────────────────────────────────────

/** HR puts a file into a paper's slot (new or a clearer copy). The slot comes back accepted. */
export const staffPutDocument = (
  applicantId: string,
  typeId: string,
  file: File,
): Promise<ApplicantDocumentSetDto> => {
  const form = new FormData();
  form.append('file', file);
  return upload(`${BASE}/${applicantId}/documents/${typeId}/file`, form);
};

/** HR takes a paper out; the slot is empty again. */
export const staffRemoveDocument = (
  applicantId: string,
  typeId: string,
): Promise<ApplicantDocumentSetDto> => del(`${BASE}/${applicantId}/documents/${typeId}`);

/** HR's rotate / crop of one card image: the edited picture becomes the card's next version. */
export const editCard = (
  applicantId: string,
  side: NationalIdCardSide,
  image: Blob,
  note: string,
  /** The image that was edited: the edit is filed on it even if it changed sides meanwhile. */
  fileId: string,
): Promise<NationalIdCardHistoryDto> => {
  const form = new FormData();
  form.append('file', image, `${side}.jpg`);
  form.append('note', note);
  form.append('fileId', fileId);
  return upload(`${BASE}/${applicantId}/card/${side}/edit`, form);
};

/** Every version of one card image, newest first, with who made it and when. */
export const cardHistory = (
  applicantId: string,
  side: NationalIdCardSide,
): Promise<NationalIdCardHistoryDto> => get(`${BASE}/${applicantId}/card/${side}/history`);

/** Bring an earlier version back (as a new version — nothing is lost). */
export const restoreCard = (
  applicantId: string,
  side: NationalIdCardSide,
  fileId: string,
): Promise<NationalIdCardHistoryDto> =>
  post(`${BASE}/${applicantId}/card/${side}/restore`, { fileId });

/**
 * The front and the back were filed the wrong way round: they trade places. The body names the two
 * images as this screen shows them now, so pressing twice does not put them back.
 */
export const swapCardSides = (
  applicantId: string,
  seen: SwapNationalIdCardSides,
): Promise<{ swapped: boolean }> => post(`${BASE}/${applicantId}/card/swap`, seen);

/**
 * «Fix automatically»: the card found by its print, cut out whole and stood upright, filed as its
 * next version. When the card is not found nothing changes, and the outcome says so.
 */
export const autoFixCard = (
  applicantId: string,
  side: 'front' | 'back',
): Promise<NationalIdCardAutoFixDto> => post(`${BASE}/${applicantId}/card/${side}/auto-fix`, {});

/** «Fix every ID card photo»: whether it can run, how many cards there are, the last run. */
export const cardAutoFixOverview = (): Promise<CardAutoFixOverviewDto> =>
  get(`${BASE}/cards/auto-fix`);

/** Start the run over every card, or carry on the last one. */
export const startCardAutoFixRun = (): Promise<CardAutoFixRunDto> =>
  post(`${BASE}/cards/auto-fix`, {});

/** Stop the running run; what it already fixed stays fixed. */
export const stopCardAutoFixRun = (): Promise<CardAutoFixRunDto | null> =>
  post(`${BASE}/cards/auto-fix/stop`, {});

/** HR swaps one side of the National-ID card for a clearer photo. */
export const staffReplaceCard = (
  applicantId: string,
  side: 'front' | 'back' | 'portrait',
  file: File,
): Promise<{ fileId: string }> => {
  const form = new FormData();
  form.append('file', file);
  return upload(`${BASE}/${applicantId}/card/${side}`, form);
};
