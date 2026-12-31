// Why a printed hiring set — or a hire — carries no contract (`HiringPackContractNote`), said as a
// warning. One place for the three screens that raise it: «طباعة المستندات», the employee's
// «طباعة العقد والمستندات» and the candidate's «تعيين».
//
// A toast's title is one line, cut short with … past its width. So the title is short and the same
// for every note, and why — with what to do about it — is the description, which wraps.
import type { HiringPackContractNote } from '@ecms/contracts';
import { toast } from '../../../../shared/ui/toast/toast-store';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** Raise the note's warning; nothing when there is none. */
export const toastContractNote = (t: Translate, note: HiringPackContractNote | null): void => {
  if (note === null) return;
  toast.warning(t('hiringPack.note.title'), t(`hiringPack.note.${note}`));
};
