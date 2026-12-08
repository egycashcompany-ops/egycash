// The offline grant's five routes (offline-mode design §3.11, ADR-043 decision 7), through the
// shared api client. A grant is a record on the server for one phone, never a session.
//
//   · issue  — `POST /auth/offline/grants`, from a live session. Its answer holds the check secret,
//              given this once; the phone keeps it in the copy's header (§3.5) and nowhere else.
//              A PIN grant (S3b) also carries the current `password`, and the `totpCode` where the
//              account has TOTP: the server's step-up, as adding a passkey asks (§3.3, §3.11). They
//              are sent as given and kept nowhere; the PIN itself is never sent.
//   · renew  — `POST /auth/offline/grants/:id/renew`, beside a live session, with the secret.
//              Restarts the 72 hours.
//   · list   — `GET /auth/offline/grants`: the person's own phones, `current` marking this one.
//   · revoke — `DELETE /auth/offline/grants/:id`.
//   · check  — `POST /auth/offline/check`: anonymous and secret-bearing; keep or wipe, and moves
//              nothing. `wiped: true` is the phone's report of a wipe it made itself (§3.8 step 0).
//
// Nothing here decides anything or stores anything: the reconnect sequence (`reconnect.ts`: the
// check and the renew), the wipe's report (`wipe.ts`) and the enrolment (S3a.4) do.
import {
  type IssuedOfflineGrantDto,
  type IssueOfflineGrant,
  type OfflineCheck,
  type OfflineGrantDto,
  type OfflineGrantStatusDto,
} from '@ecms/contracts';
import { del, get, post } from '../../shared/lib/api-client';

const GRANTS = '/auth/offline/grants';

/** A grant id as a path segment. */
const grantPath = (grantId: string): string => `${GRANTS}/${encodeURIComponent(grantId)}`;

/** Turn offline use on for this phone: a passkey grant, or a PIN grant with its step-up. */
export const issueOfflineGrant = (body: IssueOfflineGrant): Promise<IssuedOfflineGrantDto> =>
  post<IssuedOfflineGrantDto>(GRANTS, body);

/** Restart this phone's 72 hours, beside a live session, with its check secret. */
export const renewOfflineGrant = (
  grantId: string,
  checkSecret: string,
): Promise<OfflineGrantStatusDto> =>
  post<OfflineGrantStatusDto>(`${grantPath(grantId)}/renew`, { checkSecret });

/** The person's own phones holding a copy. */
export const listOfflineGrants = (): Promise<OfflineGrantDto[]> => get<OfflineGrantDto[]>(GRANTS);

/** Remove one phone's copy: this phone's (turning offline use off) or another's. */
export const revokeOfflineGrant = (grantId: string): Promise<void> => del<void>(grantPath(grantId));

/** Ask whether this phone keeps its copy, or report a wipe it made itself (`wiped: true`). */
export const checkOfflineGrant = (body: OfflineCheck): Promise<OfflineGrantStatusDto> =>
  post<OfflineGrantStatusDto>('/auth/offline/check', body);
