// The client form's state (design §5.1), mirroring the contracts: what the dialog holds as text, which
// values are missing or malformed, the body a create sends, and the fields an edit changes. Pure.
//
// No code field: the server takes «CL-00001» inside the create. Papers and links are kept on the
// client's page, each through its own call.
import {
  type ClientKind,
  type CreateMarketingClient,
  type MarketingClientDetailDto,
  type MarketingUnlinkedRowDto,
  type UpdateMarketingClient,
} from '@ecms/contracts';
import {
  contactRows,
  contactsBody,
  emailWrong,
  sameContacts,
  type ContactRow,
} from '../../../shared/lib/contact-people';

/** The contracts' bounds, so a long value stops at the box rather than at a 400. */
export const ADDRESS_MAX = 500;
export const REGISTRY_NUMBER_MAX = 50;
export const NOTES_MAX = 2000;

export interface ClientForm {
  nameAr: string;
  nameEn: string;
  kind: ClientKind | '';
  address: string;
  taxNumber: string;
  commercialRegistry: string;
  notes: string;
  contacts: ContactRow[];
  isActive: boolean;
}

export const clientFormFrom = (client: MarketingClientDetailDto | null): ClientForm => ({
  nameAr: client?.name.ar ?? '',
  nameEn: client?.name.en ?? '',
  kind: client?.kind ?? '',
  address: client?.address ?? '',
  taxNumber: client?.taxNumber ?? '',
  commercialRegistry: client?.commercialRegistry ?? '',
  notes: client?.notes ?? '',
  contacts: contactRows(client?.contacts ?? []),
  isActive: client?.isActive ?? true,
});

/** A new client made from a row waiting to be linked: its name and what it is, to check and complete. */
export const clientFormFromRow = (row: MarketingUnlinkedRowDto): ClientForm => ({
  ...clientFormFrom(null),
  nameAr: row.name.ar,
  nameEn: row.name.en,
  kind: row.kind,
});

export const clientRequired = (
  form: ClientForm,
): { nameAr: boolean; nameEn: boolean; kind: boolean; contacts: boolean[] } => ({
  nameAr: form.nameAr.trim() !== '',
  nameEn: form.nameEn.trim() !== '',
  kind: form.kind !== '',
  contacts: form.contacts.map((contact) => contact.name.trim() !== ''),
});

/** Which contacts' e-mail boxes hold something that is no address. */
export const contactEmailProblems = (form: ClientForm): boolean[] =>
  form.contacts.map((contact) => emailWrong(contact.email));

const TEXT_FIELDS = ['address', 'taxNumber', 'commercialRegistry', 'notes'] as const;

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());
const nameOf = (form: ClientForm) => ({ ar: form.nameAr.trim(), en: form.nameEn.trim() });

export const clientCreateBody = (
  form: ClientForm & { kind: ClientKind },
  row: MarketingUnlinkedRowDto | null,
): CreateMarketingClient => {
  const body: CreateMarketingClient = {
    name: nameOf(form),
    kind: form.kind,
    contacts: contactsBody(form.contacts),
  };
  for (const field of TEXT_FIELDS) {
    const value = orNull(form[field]);
    if (value !== null) body[field] = value;
  }
  if (row !== null) body.link = { source: row.source, sourceId: row.sourceId };
  return body;
};

/** What an edit changes; an emptied optional box is `null`, and the contacts go whole. */
export const clientChanges = (
  form: ClientForm,
  client: MarketingClientDetailDto,
): Omit<UpdateMarketingClient, 'version'> => {
  const changes: Omit<UpdateMarketingClient, 'version'> = {};
  const name = nameOf(form);
  if (name.ar !== client.name.ar || name.en !== client.name.en) changes.name = name;
  if (form.kind !== '' && form.kind !== client.kind) changes.kind = form.kind;
  for (const field of TEXT_FIELDS) {
    const value = orNull(form[field]);
    if (value !== client[field]) changes[field] = value;
  }
  const contacts = contactsBody(form.contacts);
  if (!sameContacts(contacts, client.contacts)) changes.contacts = contacts;
  if (form.isActive !== client.isActive) changes.isActive = form.isActive;
  return changes;
};
