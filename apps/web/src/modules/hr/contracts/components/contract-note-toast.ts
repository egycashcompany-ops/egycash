// Why a printed hiring set — or a hire — carries no contract (`HiringPackContractNote`), said as a
// warning. One place for the three screens that raise it: «طباعة المستندات», the employee's
// «طباعة العقد والمستندات» and the candidate's «تعيين».
//
// A toast's title is one line, cut short with … past its width. The company facts' note (A29) says
// where to complete them, which a cut title would hide, so it is a short title with the rest as its
// description, which wraps. Every other note keeps its one-line title.
import type { HiringPackContractNote } from '@ecms/contracts';
import { toast } from '../../../../shared/ui/toast/toast-store';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** Raise the note's warning; nothing when there is none. */
export const toastContractNote = (t: Translate, note: HiringPackContractNote | null): void => {
  if (note === null) return;
  if (note === 'missingCompanyFacts') {
    toast.warning(
      t('hiringPack.note.missingCompanyFactsTitle'),
      t('hiringPack.note.missingCompanyFacts'),
    );
    return;
  }
  toast.warning(t(`hiringPack.note.${note}`));
};
