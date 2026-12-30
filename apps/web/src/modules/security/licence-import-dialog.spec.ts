// The four properties the licence import's safety rests on, pinned at the source.
//
// Driving the dialog would not reach any of them: every interesting state is behind a mutation
// that resolves against a server, and what matters here is not what a render looks like but what
// the component is wired to do — which is plainly readable, and is what a later edit would break.
// The roster import next door is pinned the same way, for the same reason.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (relative: string): string => readFileSync(join(HERE, relative), 'utf8');

const DIALOG = read('components/LicenceImportDialog.tsx');
const WEAPON_PAGE = read('pages/SecurityWeaponLicensesPage.tsx');
const PRACTICE_PAGE = read('pages/SecurityProfessionalLicencesPage.tsx');

describe('the licence import dialog', () => {
  /**
   * A click beside the panel must not end a run. Reading eleven sheets takes a while, and the
   * preview that comes back is the only chance to see what the upload would write.
   */
  it('does not close on a click outside the panel', () => {
    expect(DIALOG).toContain('dismissOnOutsideClick={false}');
  });

  /**
   * THE PREVIEW AND THE RUN MUST BE THE SAME RUN. The files are held in this component between the
   * two calls and posted again — nothing of the sheet sits on the server in between, so a second
   * upload could differ from the preview somebody agreed to.
   */
  it('posts the files it is holding, for the preview and for the apply alike', () => {
    expect(DIALOG).toContain('const [files, setFiles] = useState<File[]>([]);');
    expect(DIALOG).toMatch(
      /importLicenceSheets\(register, files, \{ apply, branch, decisions \}\)/u,
    );
    // One mutation, called with `false` then `true` — not two paths that could drift apart.
    expect(DIALOG).toContain('run.mutate(false)');
    expect(DIALOG).toContain('run.mutate(true)');
  });

  /**
   * A STALE REPORT IS THE ONE THING NOBODY MUST PRESS APPLY ON. Changing the sheets, or the branch
   * the nameless sheet falls back to, makes the report on the screen a report about something else.
   */
  it('throws the report away when the sheets or the fallback branch change', () => {
    const onFiles = DIALOG.slice(DIALOG.indexOf('onFiles={'), DIALOG.indexOf('</label>'));
    expect(onFiles).toContain('setFiles(next)');
    expect(onFiles).toContain('setReport(null)');
    const onBranch = DIALOG.slice(DIALOG.indexOf('setBranch(e.target.value)'));
    expect(onBranch.slice(0, 120)).toContain('setReport(null)');
  });

  /** Apply is offered only once there is a report, and never twice over the same one. */
  it('offers apply only against a report, and not against one already applied', () => {
    expect(DIALOG).toContain('report === null ? (');
    expect(DIALOG).toContain('disabled={applied || run.isPending || (counts?.matched ?? 0) === 0}');
  });

  /** An applied run has written the ticks, so pressing apply again must not write them twice. */
  it('clears the operator’s ticks once they have been written', () => {
    const onSuccess = DIALOG.slice(DIALOG.indexOf('onSuccess:'), DIALOG.indexOf('const applied'));
    expect(onSuccess).toContain("next.mode === 'applied'");
    expect(onSuccess).toContain('setTicked(new Map())');
    expect(onSuccess).toContain('onApplied()');
  });
});

describe('the button that opens it', () => {
  /**
   * ITS OWN KEY ON EACH REGISTER. One upload rewrites a register across every branch at once, which
   * is not the authority to correct one row — so `weaponLicense.edit` must not open it.
   */
  it('is gated on the register’s own import key, not on edit', () => {
    expect(WEAPON_PAGE).toContain("can('weaponLicense.import')");
    expect(PRACTICE_PAGE).toContain("can('professionalLicence.import')");
  });

  it('stands on both registers and opens the register it stands on', () => {
    expect(WEAPON_PAGE).toContain('register="weapon"');
    expect(PRACTICE_PAGE).toContain('register="practice"');
    for (const page of [WEAPON_PAGE, PRACTICE_PAGE]) {
      expect(page).toContain("t('security.licenceImport.action')");
      expect(page).toContain('setImportOpen(true)');
    }
  });

  /** Opened twice a year, drawn every day: the dialog's weight stays out of the table's chunk. */
  it('loads the dialog on the click rather than with the page', () => {
    for (const page of [WEAPON_PAGE, PRACTICE_PAGE]) {
      expect(page).toMatch(/const LicenceImportDialog = lazy\(\(\) =>/u);
      expect(page).toContain('<Suspense fallback={null}>');
    }
  });

  /** What was just written is on the page behind the dialog, so that page is stale. */
  it('reloads the register it wrote into', () => {
    expect(WEAPON_PAGE).toContain('onApplied={() => void refetch()}');
    expect(PRACTICE_PAGE).toContain('onApplied={() => void licences.refetch()}');
  });
});
