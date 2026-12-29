// Every wording the owner's «ملاحظات» column actually holds, and what each one becomes. The
// requirement these cases exist for is his: nothing written on the paper may be dropped.
import { describe, expect, it } from 'vitest';
import { readRow } from './reading';

describe('readRow', () => {
  it('reads the kind, in every spelling the eleven sheets use', () => {
    for (const written of ['مؤمنة', 'مؤمنه', 'مومنة', 'مومنه']) {
      expect(readRow({ note: written }).kind).toBe('secured');
    }
    for (const written of ['مؤقتة', 'مؤقته', 'موقتة', 'موقته']) {
      expect(readRow({ note: written }).kind).toBe('temporary');
    }
  });

  it('keeps «وفاة» as a note and still reads the kind beside it', () => {
    // One row reads «مؤمنة/وفاة». The owner asked for the word to be kept: «أكتب «وفاة» في
    // الملاحظات عشان متضيعش» (2026-12-24). Dropping it to read the kind would lose the fact.
    const read = readRow({ note: 'مؤمنة/وفاة' });
    expect(read.kind).toBe('secured');
    expect(read.notes).toContain('وفاة');
  });

  it('marks a leaver and keeps the word, because the row is still imported', () => {
    const read = readRow({ note: 'مغادرة' });
    expect(read.leaver).toBe(true);
    expect(read.notes).toContain('مغادرة');
  });

  it('keeps a bare date as a note and takes the kind off the job cell', () => {
    // Three rows hold only a date in «ملاحظات» and carry their kind on «الوظيفة» instead. Both
    // facts survive: the date as written, the kind as a kind.
    const read = readRow({ note: '1/12/2021', job: 'اخصائى/ مؤمنة' });
    expect(read.kind).toBe('secured');
    expect(read.notes).toBe('1/12/2021');
  });

  it('does not read the job cell when the note already said something else', () => {
    // The job cell is a fallback for three rows, not a second source for every row.
    expect(readRow({ note: 'مؤقته', job: 'اخصائى/ مؤمنة' }).kind).toBe('temporary');
  });

  it('reads «شخصى» as the holder’s own licence', () => {
    expect(readRow({ note: 'شخصى' }).ownership).toBe('personal');
    expect(readRow({ note: 'مؤمنة' }).ownership).toBe('company');
  });

  it('reads an exemption as the holder’s own licence, with no expiry', () => {
    // 52 weapon rows carry «إعفاء ق . م» where the expiry belongs. «إعفاء ق م» is a fact about a
    // personal licence, so the row belongs on that half — and there is no expiry to store.
    const read = readRow({ expiry: 'إعفاء ق . م', issued: '1/1/2022' });
    expect(read.ownership).toBe('personal');
    expect(read.exemption).toBe('إعفاء ق . م');
    expect(read.expiresAt).toBeNull();
    // 33 of those 52 carry an issue date too, and it is kept: the register holds both halves' dates.
    expect(read.issuedAt).toBe('2022-01-01');
  });

  it('reads the licence number as written, and «-» as nothing', () => {
    expect(readRow({ licenceNumber: '493/2' }).licenceNumber).toBe('493/2');
    expect(readRow({ licenceNumber: '-' }).licenceNumber).toBeNull();
    expect(readRow({ licenceNumber: '  ' }).licenceNumber).toBeNull();
  });

  it('reports a cell it could not read rather than dropping it', () => {
    const read = readRow({ issued: 'كلام', expiry: '1/1/25' });
    expect(read.unreadable).toHaveLength(2);
    expect(read.unreadable.join(' ')).toContain('كلام');
  });

  it('reports an exemption written in the ISSUE column, which means nothing defined', () => {
    expect(readRow({ issued: 'إعفاء ق . م' }).unreadable.join(' ')).toContain('إعفاء');
  });

  it('leaves an empty row empty, with nothing invented', () => {
    const read = readRow({});
    expect(read).toMatchObject({
      kind: null,
      licenceNumber: null,
      issuedAt: null,
      expiresAt: null,
      exemption: null,
      ownership: 'company',
      notes: null,
      leaver: false,
    });
    expect(read.unreadable).toHaveLength(0);
  });
});
