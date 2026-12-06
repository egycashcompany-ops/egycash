// «إعدادات الكارنيه»: the signer printed under the card's signature, and the signature itself.
//
// The signature is a PRIVATE picture: the card's public artwork ships unsigned, and the picture is
// fetched — through `useAuthedImage`, with the session's token — only by a session holding the
// card's print grant (`employee.editPersonal`), only when the server says one is on file. Its
// query key is the upload's time, so a replaced signature is a new key and the old one is never
// fetched again. Changing either takes the same grant company-wide; the server decides that and
// says so in `canEdit`.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ID_CARD_SIGNATURE_MAX_MB,
  ID_CARD_SIGNATURE_MIME_TYPES,
  type IdCardSettingsDto,
  type SaveIdCardSettings,
} from '@ecms/contracts';
import { api, get, put, upload } from '../../../../../shared/lib/api-client';
import { useAuthedImage } from '../../../../../shared/lib/authed-image';

const MODULE = 'hr';

export const ID_CARD_SETTINGS_PATH = '/hr/id-card/settings';
export const ID_CARD_SIGNATURE_PATH = '/hr/id-card/signature';

export const idCardSettingsKey: readonly unknown[] = [MODULE, 'idCardSettings'];
const idCardSignatureKey = (uploadedAt: string | null): readonly unknown[] => [
  MODULE,
  'idCardSignature',
  uploadedAt,
];

/** What the upload accepts — the server's own rule, checked here before an upload it would refuse. */
export const ID_CARD_SIGNATURE_ACCEPT = ID_CARD_SIGNATURE_MIME_TYPES.join(',');
export { ID_CARD_SIGNATURE_MAX_MB };

/** Why a picked file would be refused, or null when it may be sent. Pure. */
export const signatureFileProblem = (file: {
  type: string;
  size: number;
}): 'notAnImage' | 'tooLarge' | null => {
  if (!(ID_CARD_SIGNATURE_MIME_TYPES as readonly string[]).includes(file.type)) {
    return 'notAnImage';
  }
  if (file.size > ID_CARD_SIGNATURE_MAX_MB * 1024 * 1024) return 'tooLarge';
  return null;
};

export const useIdCardSettings = (enabled: boolean) =>
  useQuery({
    queryKey: idCardSettingsKey,
    queryFn: () => get<IdCardSettingsDto>(ID_CARD_SETTINGS_PATH),
    enabled,
  });

/**
 * The signature's picture as an object URL — null when there is none, while it loads, or when this
 * session may not print the card (`allowed` false: nothing is fetched at all). `missing`: one is on
 * file but could not be read (removed meanwhile, or refused) — the card then prints unsigned.
 */
export const useIdCardSignatureUrl = (
  settings: IdCardSettingsDto | undefined,
  allowed: boolean,
): { url: string | null; loading: boolean; missing: boolean } => {
  const wanted = allowed && settings?.hasSignature === true;
  return useAuthedImage(
    wanted ? ID_CARD_SIGNATURE_PATH : null,
    idCardSignatureKey(settings?.signatureUploadedAt ?? null),
  );
};

const useAfterSettingsWrite = () => {
  const qc = useQueryClient();
  return (saved: IdCardSettingsDto): void => {
    qc.setQueryData(idCardSettingsKey, saved);
  };
};

export const useSaveIdCardSettings = () => {
  const after = useAfterSettingsWrite();
  return useMutation({
    mutationFn: (body: SaveIdCardSettings) => put<IdCardSettingsDto>(ID_CARD_SETTINGS_PATH, body),
    onSuccess: after,
    // The dialog says what went wrong, in place; the global toast would say it a second time.
    onError: () => undefined,
  });
};

export const useSetIdCardSignature = () => {
  const after = useAfterSettingsWrite();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return upload<IdCardSettingsDto>(ID_CARD_SIGNATURE_PATH, form);
    },
    onSuccess: after,
    onError: () => undefined,
  });
};

export const useRemoveIdCardSignature = () => {
  const after = useAfterSettingsWrite();
  return useMutation({
    mutationFn: () => api<IdCardSettingsDto>(ID_CARD_SIGNATURE_PATH, { method: 'DELETE' }),
    onSuccess: after,
    onError: () => undefined,
  });
};
