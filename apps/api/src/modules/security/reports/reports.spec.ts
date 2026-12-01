// The three decisions SEC-6 makes without a database, checked without one (design §8, §5.3).
//
// The dashboard's own work is counting, and counting is the database's job — so what is testable
// here is the part that is NOT a query: which of the two facts a licence is announced as, how the
// register's `$group` buckets become the owner's four standing figures, and where the warning
// window ends. Each of the three has been wrong in a way no query test would have caught.
import { describe, expect, it } from 'vitest';
import { licenceAnnouncement, practisingFigures, weaponFigures } from './index';
import { warnWindowEnd } from './warn-window';

const TODAY = '2026-12-01';
/** A Cairo day as the register stores it — UTC midnight of that day (`ymdToUtcDate`). */
const day = (ymd: string): Date => new Date(`${ymd}T00:00:00.000Z`);

describe('which fact a licence is announced as', () => {
  it('says nothing about a licence with no expiry on file', () => {
    // The register cannot say a dateless personal licence is expiring. Announcing one every night
    // for ever is how a department learns to ignore the notification.
    expect(licenceAnnouncement(null, TODAY, 60)).toBeNull();
  });

  it('announces a licence inside the window as expiring, with the days left', () => {
    expect(licenceAnnouncement(day('2026-12-20'), TODAY, 60)).toEqual({
      expired: false,
      expiry: '2026-12-20',
      daysLeft: 19,
    });
  });

  it('says nothing about a licence beyond the window', () => {
    // Not selected by the query either; this is the second line of the same rule, and the one that
    // still holds if somebody widens the query later.
    expect(licenceAnnouncement(day('2027-06-01'), TODAY, 60)?.expired).toBe(false);
    expect(licenceAnnouncement(day('2027-06-01'), TODAY, 0)).toBeNull();
  });

  it('counts a licence expiring TODAY as expiring, not expired', () => {
    // The day semantics the whole module uses: a licence is valid ON its expiry date, which is why
    // the live count reads `expiresAt >= today` and not `> today`. An `expired` announcement on the
    // morning of the last valid day would tell a supervisor to stand a guard down a day early.
    expect(licenceAnnouncement(day(TODAY), TODAY, 60)).toEqual({
      expired: false,
      expiry: TODAY,
      daysLeft: 0,
    });
  });

  it('announces a lapsed licence as expired, with a negative days-left', () => {
    expect(licenceAnnouncement(day('2026-11-20'), TODAY, 60)).toEqual({
      expired: true,
      expiry: '2026-11-20',
      daysLeft: -11,
    });
  });

  it('a window of 0 silences the early warning and NOT the expiry', () => {
    // §5.3's exception, and the reason it is written down: «this licence has run out» is not a
    // courtesy notice. A department that sets the window to zero is switching off the reminder,
    // not the alarm.
    expect(licenceAnnouncement(day('2026-12-20'), TODAY, 0)).toBeNull();
    expect(licenceAnnouncement(day('2026-11-20'), TODAY, 0)?.expired).toBe(true);
  });

  it('reads the expiry as the CAIRO day, not the UTC one', () => {
    // 22:30 UTC on the 30th is half past midnight on the 1st in Cairo. The mark key embeds this
    // day, so getting it wrong would announce one licence twice — once per side of midnight — and
    // print a date a day off the one on the licence.
    expect(licenceAnnouncement(new Date('2026-11-30T22:30:00.000Z'), TODAY, 60)).toEqual({
      expired: false,
      expiry: '2026-12-01',
      daysLeft: 0,
    });
  });
});

describe('the owner’s four standing figures', () => {
  it('reads both weapon-licence groups, and an absent group as zero', () => {
    expect(weaponFigures({ company: 7, personal: 192 })).toEqual({ company: 7, personal: 192 });
    // «No company licences on file» is a true answer; a missing figure on a printed sheet is not.
    expect(weaponFigures({})).toEqual({ company: 0, personal: 0 });
  });

  it('counts an issued licence with no kind recorded as a full one', () => {
    // The crew board's rule, asked of the whole register: the station issued SOMETHING, so «he
    // holds nothing» is the false answer. Dropping the bucket would under-count the department's
    // own licences and nobody reading the sheet would know a bucket had gone missing.
    expect(practisingFigures({ temporary: 4, secured: 9, null: 3 })).toEqual({
      temporary: 4,
      secured: 12,
    });
  });

  it('ignores a bucket that is neither kind', () => {
    // A value the enum does not know is a data fault, not a third figure to invent a column for.
    expect(practisingFigures({ temporary: 1, nonsense: 5 })).toEqual({ temporary: 1, secured: 0 });
  });
});

describe('where the warning window ends', () => {
  it('is the expiry date sixty days out, as a Cairo day', () => {
    expect(warnWindowEnd(TODAY, 60)).toEqual(day('2027-01-30'));
  });

  it('is today itself when the window is zero', () => {
    // Which is what makes a zero window select exactly the lapsed licences and the ones expiring
    // today — the `expiring` announcement is then suppressed by the rule above, not by the query.
    expect(warnWindowEnd(TODAY, 0)).toEqual(day(TODAY));
  });

  it('crosses a month and a year without arithmetic of its own', () => {
    expect(warnWindowEnd('2026-12-20', 30)).toEqual(day('2027-01-19'));
  });
});
