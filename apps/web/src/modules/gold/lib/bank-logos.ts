// The banks' own marks, for an owner that is a bank and has no logo of its own uploaded.
//
// Gold owners are typed in by hand, so the bank is recognised from its NAME. The list is the banks
// that work in Egypt, and it says nothing about who EgyCash's customers are. The files ship with the
// client (`public/bank-logos/`), referenced by URL under `BASE_URL` and never imported, as the mobile
// networks' marks are. They are the banks' trademarks, shown only to tell one owner from another.
//
// A wrong bank's mark beside a customer's gold is worse than none, so a name is matched from its
// first word, whole words only, and the longest match wins: «صندوق … بنك مصر» is a fund, not the bank.

interface Bank {
  /** The owner's name begins with one of these. */
  names: string[];
  /** The owner's name is exactly one of these: too short to be told apart by its beginning. */
  whole?: string[];
}

/** By the mark's file name. */
const BANKS: Record<string, Bank> = {
  aaib: {
    names: ['البنك العربي الأفريقي الدولي', 'Arab African International Bank'],
    whole: ['AAIB'],
  },
  abc: {
    names: ['بنك المؤسسة العربية المصرفية', 'بنك ABC', 'Bank ABC', 'Arab Banking Corporation'],
  },
  abe: { names: ['البنك الزراعي المصري', 'Agricultural Bank of Egypt'], whole: ['ABE'] },
  abk: { names: ['البنك الأهلي الكويتي', 'Al Ahli Bank of Kuwait'], whole: ['ABK', 'ABK Egypt'] },
  adcb: { names: ['بنك أبوظبي التجاري', 'Abu Dhabi Commercial Bank'], whole: ['ADCB'] },
  adib: {
    names: ['مصرف أبوظبي الإسلامي', 'بنك أبوظبي الإسلامي', 'Abu Dhabi Islamic Bank'],
    whole: ['ADIB'],
  },
  aib: {
    names: ['المصرف العربي الدولي', 'Arab International Bank'],
    whole: ['AIB'],
  },
  alex: { names: ['بنك الإسكندرية', 'Bank of Alexandria', 'Alexbank', 'Alex Bank'] },
  arab: { names: ['Arab Bank PLC'], whole: ['البنك العربي', 'البنك العربي مصر', 'Arab Bank'] },
  attijari: { names: ['التجاري وفا بنك', 'التجاري وفا', 'Attijariwafa Bank'] },
  baraka: { names: ['بنك البركة', 'Al Baraka Bank', 'AlBaraka Bank'] },
  bdc: { names: ['بنك القاهرة', 'Banque du Caire'], whole: ['BDC'] },
  bm: { names: ['بنك مصر', 'Banque Misr'] },
  ca: { names: ['بنك كريدي أجريكول', 'كريدي أجريكول', 'Credit Agricole', 'Crédit Agricole'] },
  cib: {
    names: ['البنك التجاري الدولي', 'بنك CIB', 'Commercial International Bank', 'CIB Bank'],
    whole: ['CIB', 'CIB Egypt'],
  },
  citi: { names: ['سيتي بنك', 'Citibank', 'Citi Bank'] },
  ealb: { names: ['البنك العقاري المصري العربي', 'Egyptian Arab Land Bank'], whole: ['EALB'] },
  ebank: {
    names: ['البنك المصري لتنمية الصادرات', 'Export Development Bank of Egypt'],
    whole: ['EBank', 'EBE'],
  },
  egbank: { names: ['البنك المصري الخليجي', 'Egyptian Gulf Bank', 'EG Bank'], whole: ['EGBANK'] },
  enbd: { names: ['بنك الإمارات دبي الوطني', 'الإمارات دبي الوطني', 'Emirates NBD'] },
  fab: { names: ['بنك أبوظبي الأول', 'First Abu Dhabi Bank'], whole: ['FAB', 'FABMISR'] },
  faisal: { names: ['بنك فيصل الإسلامي', 'بنك فيصل', 'Faisal Islamic Bank'] },
  hdb: {
    names: ['بنك التعمير والإسكان', 'بنك الإسكان والتعمير', 'Housing and Development Bank'],
    whole: ['HDB'],
  },
  hsbc: { names: ['بنك HSBC', 'بنك إتش إس بي سي', 'إتش إس بي سي', 'HSBC'] },
  idb: { names: ['بنك التنمية الصناعية', 'Industrial Development Bank'], whole: ['IDB'] },
  mashreq: { names: ['بنك المشرق', 'Mashreq'] },
  nasser: { names: ['بنك ناصر الاجتماعي', 'بنك ناصر', 'Nasser Social Bank'] },
  nbe: {
    names: ['البنك الأهلي المصري', 'National Bank of Egypt'],
    whole: ['البنك الأهلي', 'NBE'],
  },
  nbk: { names: ['بنك الكويت الوطني', 'National Bank of Kuwait'], whole: ['NBK', 'NBK Egypt'] },
  nib: { names: ['بنك الاستثمار القومي', 'National Investment Bank'] },
  nxt: { names: ['بنك نكست', 'بنك NXT', 'Bank NXT'] },
  onebank: { names: ['وان بنك', 'onebank'] },
  qnb: { names: ['بنك قطر الوطني', 'بنك QNB', 'QNB'] },
  saib: {
    names: ['بنك الشركة المصرفية العربية الدولية', 'الشركة المصرفية العربية الدولية', 'بنك saib'],
    whole: ['saib'],
  },
  scb: { names: ['بنك قناة السويس', 'Suez Canal Bank'], whole: ['SCB'] },
  tub: { names: ['المصرف المتحد', 'The United Bank', 'United Bank of Egypt'] },
};

/** Banks whose names begin like another's and whose mark is not here: they show their initial. */
const NO_MARK = ['بنك مصر إيران', 'بنك القاهرة عمان', 'المصرف العربي الدولي للتجارة'];

/** One spelling per name: hamza, ta marbuta, final ya, diacritics, «ال» and punctuation set aside. */
const words = (name: string): string =>
  name
    .normalize('NFKD')
    .toLowerCase()
    // Diacritics, hamzas (NFKD sets them apart from their letter) and the stretching line.
    .replace(/\p{M}|\u0640/gu, '')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    // «أبو ظبي» and «و الإسكان» are written both joined and apart.
    .replace(/ابو\s+ظبي/g, 'ابوظبي')
    .replace(/(^|\s)و\s+/g, '$1و')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => (word.length > 4 && word.startsWith('ال') ? word.slice(2) : word))
    .join(' ');

const STARTS: [string, string | null][] = [
  ...Object.entries(BANKS).flatMap(([key, bank]) =>
    bank.names.map((name): [string, string] => [words(name), key]),
  ),
  ...NO_MARK.map((name): [string, null] => [words(name), null]),
].sort((a, b) => b[0].length - a[0].length);

const WHOLE = new Map(
  Object.entries(BANKS).flatMap(([key, bank]) =>
    (bank.whole ?? []).map((name): [string, string] => [words(name), key]),
  ),
);

export const BANK_LOGO_KEYS: readonly string[] = Object.keys(BANKS);

/** Which bank an owner's name is, or null when it is not a bank this list knows. */
export const bankOf = (ownerName: string): string | null => {
  const name = words(ownerName);
  const whole = WHOLE.get(name);
  if (whole !== undefined) return whole;
  return STARTS.find(([start]) => name === start || name.startsWith(`${start} `))?.[1] ?? null;
};

/** The address of the bank's mark for an owner's name, or null. */
export const bankLogoUrl = (ownerName: string): string | null => {
  const bank = bankOf(ownerName);
  return bank === null ? null : `${import.meta.env.BASE_URL}bank-logos/${bank}.webp`;
};
