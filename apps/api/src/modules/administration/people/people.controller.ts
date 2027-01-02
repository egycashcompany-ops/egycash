// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type AdministrationPeopleDocument,
  type AdministrationPersonQuery,
  type ListAdministrationPeopleQuery,
} from '@ecms/contracts';
import { ok, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { ForbiddenError } from '../../../shared/errors';
import { type ScopeSelector } from '../../../shared/types';
import { administrationPeopleService, peopleScopesOf } from './people.service';

/**
 * The reach of one document's picker for this caller — the same reach a write naming a person is held to.
 * 403 to whoever holds no key of that document: the gate lets in the holders of any (P6 plan §4.1).
 */
const peopleScopes = (req: Request, document: AdministrationPeopleDocument): ScopeSelector[] => {
  const scopes = peopleScopesOf(authContext(req), document);
  if (scopes.length === 0) throw new ForbiddenError(`no key of a ${document} names a person`);
  return scopes;
};

export const listAdministrationPeople = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListAdministrationPeopleQuery>(req);
  const page = await administrationPeopleService.list(query, peopleScopes(req, query.for));
  ok(res, page.items, page.meta);
};

export const getAdministrationPerson = async (req: Request, res: Response): Promise<void> => {
  const { params, query } = validated<never, AdministrationPersonQuery, { employeeId: string }>(
    req,
  );
  ok(res, await administrationPeopleService.get(params.employeeId, peopleScopes(req, query.for)));
};
