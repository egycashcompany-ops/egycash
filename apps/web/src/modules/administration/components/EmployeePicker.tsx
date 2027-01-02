// The box of the people a form names (design §7.8, OD-10 A; ADR-019 rule 5): a warehouse's keeper, a stock
// issue's recipient, and whoever hands the goods of a stock return back (P6 plan §4.1). It searches the
// server, and the browser never holds the staff list to filter it. Written after IT's `EmployeePicker`, over
// the module's OWN endpoint — `/administration/people`, under the module's own keys — never HR's list under
// `employee.view`, and never IT's.
//
// WHO IT FINDS: the people who work here today, within the reach of the keys of the document it serves,
// `of`, that the reader holds (the server's `peopleScopesOf`). It names nobody who has left: the endpoint
// takes no status, and the server refuses a leaver as a keeper and as an issue's recipient
// (`ADMINISTRATION_EMPLOYEE_EXITED`). A return takes one, whom its form offers under the box. Whoever a
// stored document names is shown by the caller from that document, so no read of them is needed here.
//
// WHO MAY OPEN IT: exactly whoever holds a key of that document, as the endpoint answers it. Without one
// the box says so, rather than searching into a 403 the reader could not interpret.
//
// HOW IT IS DRAWN: by the module's `ReferencePicker` (P2 re-detail §9.4), which owns the chip, the
// search box, the results and the no-access sentence; this file gives it the keys, the search, the
// words and the rows.
import { type AdministrationPeopleDocument, type AdministrationPersonDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { Badge } from '../../../shared/ui/Badge';
import { peopleSearchFor } from '../api/people-queries';
import { ReferencePicker } from './ReferencePicker';

/** The keys `GET /administration/people` answers to, by the document it is asked for (the server's). */
export const PEOPLE_KEYS: Record<AdministrationPeopleDocument, readonly string[]> = {
  warehouse: ['administrationWarehouse.create', 'administrationWarehouse.edit'],
  stockIssue: ['administrationStockIssue.create'],
  stockReturn: ['administrationStockReturn.create'],
};

/** Each document's search, made once: the box hands it on as a hook, which must stay the same one. */
const SEARCHES: Record<AdministrationPeopleDocument, ReturnType<typeof peopleSearchFor>> = {
  warehouse: peopleSearchFor('warehouse'),
  stockIssue: peopleSearchFor('stockIssue'),
  stockReturn: peopleSearchFor('stockReturn'),
};

/**
 * What the box says of the person it names: a warehouse's is its keeper, and whoever a stock document names
 * is called by no office, for the field's own label says what they do with the goods.
 */
const WORDS: Record<AdministrationPeopleDocument, { noAccess: string; clearPick: string }> = {
  warehouse: {
    noAccess: 'administration.people.noAccess',
    clearPick: 'administration.people.clearPick',
  },
  stockIssue: {
    noAccess: 'administration.people.noAccessDocument',
    clearPick: 'administration.people.clearName',
  },
  stockReturn: {
    noAccess: 'administration.people.noAccessDocument',
    clearPick: 'administration.people.clearName',
  },
};

/** The label a pick carries to the caller's chip — «محمد أحمد (9910052)». */
export const pickerLabel = (person: Pick<AdministrationPersonDto, 'fullNameAr' | 'code'>): string =>
  `${person.fullNameAr} (${person.code})`;

export const EmployeePicker = ({
  of,
  value,
  valueLabel,
  onChange,
  error = false,
  searchLabel,
}: {
  /** The document whose form this is: whose keys open the box, and how far it reaches. */
  of: AdministrationPeopleDocument;
  /** The picked employee id, '' when none. */
  value: string;
  /** Label for the current pick, kept by the caller so the chip survives a refetch. */
  valueLabel: string;
  onChange: (employeeId: string, label: string) => void;
  /** The field around it carries a refusal: the chip says so in its colour too. */
  error?: boolean;
  /** The search box's accessible name: whom it finds, for no label of a form names a picker. */
  searchLabel?: string;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const allowed = PEOPLE_KEYS[of].some((grant) => can(grant));

  return (
    <ReferencePicker
      value={value}
      valueLabel={valueLabel}
      onChange={onChange}
      error={error}
      {...(searchLabel === undefined ? {} : { searchLabel })}
      allowed={allowed}
      useSearch={SEARCHES[of]}
      rowId={(person) => person.employeeId}
      rowLabel={pickerLabel}
      renderRow={(person) => (
        <>
          <span className="flex items-center gap-2">
            <span>{person.fullNameAr}</span>
            {person.status === 'exited' && (
              <Badge size="sm">{t('administration.people.exited')}</Badge>
            )}
          </span>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400" dir="ltr">
            {person.code}
          </span>
        </>
      )}
      texts={{
        placeholder: 'administration.people.placeholder',
        noResults: 'administration.people.noResults',
        ...WORDS[of],
      }}
    />
  );
};
