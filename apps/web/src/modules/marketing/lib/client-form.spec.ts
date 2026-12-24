// The client form's state: a new client from a waiting row, what is required, the body a create sends
// as the contract reads it, and that an edit sends only what changed.
import { describe, expect, it } from 'vitest';
import { CreateMarketingClientSchema, UpdateMarketingClientSchema } from '@ecms/contracts';
import { EMPTY_CONTACT } from '../../../shared/lib/contact-people';
import { clientDetail, waitingRow } from '../screen-fixtures';
import {
  ADDRESS_MAX,
  NOTES_MAX,
  REGISTRY_NUMBER_MAX,
  clientChanges,
  clientCreateBody,
  clientFormFrom,
  clientFormFromRow,
  clientRequired,
  contactEmailProblems,
} from './client-form';

const ROW = waitingRow({ sourceId: 'a'.repeat(24) });

describe('a new client', () => {
  it('asks for both names and what it is, and a name for each contact added', () => {
    expect(clientRequired(clientFormFrom(null))).toEqual({
      nameAr: false,
      nameEn: false,
      kind: false,
      contacts: [],
    });
    const withContact = { ...clientFormFromRow(ROW), contacts: [EMPTY_CONTACT] };
    expect(clientRequired(withContact)).toEqual({
      nameAr: true,
      nameEn: true,
      kind: true,
      contacts: [false],
    });
  });

  it('made from a waiting row opens with its name and kind, and is linked to it in the same call', () => {
    const body = clientCreateBody({ ...clientFormFromRow(ROW), kind: 'bank' }, ROW);
    expect(body).toEqual({
      name: ROW.name,
      kind: 'bank',
      contacts: [],
      link: { source: 'operationsBank', sourceId: ROW.sourceId },
    });
    expect(CreateMarketingClientSchema.safeParse(body).success).toBe(true);
  });

  it('leaves an empty box out, and holds its boxes to the contract’s bounds', () => {
    const form = {
      ...clientFormFromRow(ROW),
      kind: 'bank' as const,
      address: 'أ'.repeat(ADDRESS_MAX),
      taxNumber: '1'.repeat(REGISTRY_NUMBER_MAX),
      commercialRegistry: '   ',
      notes: 'أ'.repeat(NOTES_MAX),
    };
    const body = clientCreateBody(form, null);
    expect(body).not.toHaveProperty('commercialRegistry');
    expect(body).not.toHaveProperty('link');
    expect(CreateMarketingClientSchema.safeParse(body).success).toBe(true);
    for (const field of ['address', 'taxNumber', 'notes'] as const) {
      const over = CreateMarketingClientSchema.safeParse({ ...body, [field]: `${form[field]}1` });
      expect(over.success, field).toBe(false);
    }
  });

  it('marks a contact’s e-mail that is no address', () => {
    const contacts = [
      { ...EMPTY_CONTACT, name: 'أ', email: 'x' },
      { ...EMPTY_CONTACT, name: 'ب', email: 'a@b.example' },
      { ...EMPTY_CONTACT, name: 'ج' },
    ];
    expect(contactEmailProblems({ ...clientFormFrom(null), contacts })).toEqual([
      true,
      false,
      false,
    ]);
  });
});

describe('an edit', () => {
  const saved = clientDetail();

  it('sends nothing when nothing changed', () => {
    expect(clientChanges(clientFormFrom(saved), saved)).toEqual({});
  });

  it('sends what changed: an emptied box as null, the contacts whole', () => {
    const form = {
      ...clientFormFrom(saved),
      address: ' ',
      isActive: false,
      contacts: [...clientFormFrom(saved).contacts, { ...EMPTY_CONTACT, name: 'هاني فؤاد' }],
    };
    const changes = clientChanges(form, saved);
    expect(Object.keys(changes).sort()).toEqual(['address', 'contacts', 'isActive']);
    expect(changes.address).toBeNull();
    expect(changes.contacts).toHaveLength(2);
    expect(UpdateMarketingClientSchema.safeParse({ ...changes, version: 4 }).success).toBe(true);
  });
});
