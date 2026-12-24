// The contact people a record holds: what the form keeps as text, and what is sent. Administrative
// Affairs' supplier form, shared since a client of Marketing's has the same rows.

/** One contact person as the form holds it: every part text, empty for «not given». */
export interface ContactRow {
  name: string;
  role: string;
  phone: string;
  email: string;
}

/** A person as the API answers one. */
export interface ContactPerson {
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
}

/** A person as the contracts take one: a part not given is left out. */
export interface ContactBody {
  name: string;
  role?: string | undefined;
  phone?: string | undefined;
  email?: string | undefined;
}

export const EMPTY_CONTACT: ContactRow = { name: '', role: '', phone: '', email: '' };

/** The contracts' bounds, so a long value stops at the box rather than at a 400. */
export const CONTACT_MAX = { name: 120, role: 120, phone: 30, email: 200 } as const;

export const contactRows = (people: readonly ContactPerson[]): ContactRow[] =>
  people.map(({ name, role, phone, email }) => ({
    name,
    role: role ?? '',
    phone: phone ?? '',
    email: email ?? '',
  }));

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

export const contactsBody = (rows: readonly ContactRow[]): ContactBody[] =>
  rows.map((row) => {
    const contact: ContactBody = { name: row.name.trim() };
    const role = orNull(row.role);
    if (role !== null) contact.role = role;
    const phone = orNull(row.phone);
    if (phone !== null) contact.phone = phone;
    const email = orNull(row.email);
    if (email !== null) contact.email = email;
    return contact;
  });

/** Whether what would be sent is what the record already holds. */
export const sameContacts = (a: readonly ContactBody[], b: readonly ContactPerson[]): boolean =>
  a.length === b.length &&
  a.every(
    (contact, i) =>
      contact.name === b[i]?.name &&
      (contact.role ?? null) === b[i]?.role &&
      (contact.phone ?? null) === b[i]?.phone &&
      (contact.email ?? null) === b[i]?.email,
  );

/**
 * An e-mail the server would refuse as no address at all — told beside its box on Save rather than
 * after a round trip. Loose on purpose: the server's own check decides, this only catches a slip.
 */
export const looksLikeEmail = (value: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(value.trim());

/** Whether an e-mail box holds something that is no address; an empty one holds nothing. */
export const emailWrong = (value: string): boolean => value.trim() !== '' && !looksLikeEmail(value);
