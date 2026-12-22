// The old applicants' sheet, built in-test with ExcelJS: the real file's own headers, spelled the
// way it spells them, an untitled column after the notes and a hidden line among the rows. Every
// name is invented — the owner's file and its people never come near a test.
import ExcelJS from 'exceljs';

export const PAST_APPLICANTS_HEADER = [
  'الإسم',
  'الوظيفة',
  'الموقع',
  'المقابلة الأولية',
  'موقف المواجهه',
  'موقف الأمنى',
  'موقف السواقة',
  'الموقف الطبى',
  'موقف التعيين',
  'التسليح',
  'ملاحظات',
] as const;

export interface PastApplicantLine {
  name?: string;
  job?: string;
  site?: string;
  first?: string;
  face?: string;
  security?: string;
  driving?: string;
  medical?: string;
  hiring?: string;
  armament?: string;
  notes?: string;
  /** Typed under no header at all. */
  untitled?: string;
  hidden?: boolean;
}

export const buildPastApplicantsSheet = async (
  lines: readonly PastApplicantLine[],
  header: readonly string[] = PAST_APPLICANTS_HEADER,
): Promise<Buffer> => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.addRow([...header]);
  for (const l of lines) {
    const row = ws.addRow([
      l.name,
      l.job,
      l.site,
      l.first,
      l.face,
      l.security,
      l.driving,
      l.medical,
      l.hiring,
      l.armament,
      l.notes,
      l.untitled,
    ]);
    if (l.hidden === true) row.hidden = true;
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
};
