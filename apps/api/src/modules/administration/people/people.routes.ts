// The people the module names (see people.service.ts). Read-only by construction: the module
// writes nothing about a person, so there is no POST and no PATCH here at all.
import { Router } from 'express';
import {
  AdministrationPersonIdParamSchema,
  AdministrationPersonQuerySchema,
  ListAdministrationPeopleQuerySchema,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorizeAny } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { getAdministrationPerson, listAdministrationPeople } from './people.controller';
import { ADMINISTRATION_PEOPLE_GRANTS } from './people.service';

/**
 * `/administration/people` — the picker of the people a form names (§7.8, §19.3; P6 plan §4.1): a
 * warehouse's keeper, by `administrationWarehouse.create` or `.edit`, a stock issue's recipient, by
 * `administrationStockIssue.create`, and whoever hands the goods of a stock return back, by
 * `administrationStockReturn.create`. `for` says whose, and the answer is within the reach of that
 * document's own keys. A reader of any of them alone has no use for it and does not get it — each record
 * already carries the person it names.
 */
export const buildAdministrationPeopleRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorizeAny(...ADMINISTRATION_PEOPLE_GRANTS),
    validate({ query: ListAdministrationPeopleQuerySchema }),
    asyncHandler(listAdministrationPeople),
  );
  router.get(
    '/:employeeId',
    authenticate,
    authorizeAny(...ADMINISTRATION_PEOPLE_GRANTS),
    validate({
      params: AdministrationPersonIdParamSchema,
      query: AdministrationPersonQuerySchema,
    }),
    asyncHandler(getAdministrationPerson),
  );
  return router;
};
