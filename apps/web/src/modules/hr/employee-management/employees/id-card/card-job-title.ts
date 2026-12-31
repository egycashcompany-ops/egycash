// The job as the company ID card says it: the title alone. Job titles carry notes HR needs in the
// system and a card holder does not («اخصائى صراف الى ( موتوسيكل )»), so the card leaves out
// whatever is between brackets, and a crew leader of any kind is «قائد طاقم» and nothing more.
//
// The card only. The job keeps its full name in the profile, the contract and the signed receipt.

/** One pair of brackets with no other bracket inside it, so nested pairs go from the inside out. */
const BRACKETED = /[([{（][^()[\]{}（）]*[)\]}）]/gu;
/** A bracket nobody closed, with everything after it. */
const UNCLOSED = /[([{（].*$/su;
const STRAY_CLOSING = /[)\]}）]/gu;
/** A dash or a comma that only led to the brackets. */
const DANGLING = /[\s\-–—،,/]+$/u;
const CREW_LEADER = /^(قائد طا?قم)(?![\p{L}\p{M}])/u;

export const cardJobTitle = (title: string): string => {
  let short = title;
  for (let before = ''; before !== short;) {
    before = short;
    short = short.replace(BRACKETED, ' ');
  }
  short = short
    .replace(UNCLOSED, '')
    .replace(STRAY_CLOSING, ' ')
    .replace(/\s+/gu, ' ')
    .replace(DANGLING, '')
    .trim();
  // A title that is nothing but brackets still names the job: better whole than blank.
  if (short === '') return title.trim();
  return CREW_LEADER.exec(short)?.[1] ?? short;
};
