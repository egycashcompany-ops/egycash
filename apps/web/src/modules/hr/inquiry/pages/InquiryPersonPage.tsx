// One person's whole story: where they stand now and why, the road they walked in each chapter of
// it, and their details — with links to the files the records live in. Read only, but for the notes
// beside the road.
import { Link, useParams } from 'react-router-dom';
import { InquiryGroupSchema, type InquiryGroup, type InquiryPersonDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { NotFoundPage } from '../../../../platform/app/pages/NotFoundPage';
import { formatDate, localized } from '../../../../shared/lib/format';
import { CloseIcon } from '../../../../shared/ui/icons';
import { ErrorState } from '../../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../../shared/ui/states/LoadingState';
import { PersonalView } from '../../employee-management/employees/components/PersonalView';
import { useInquiryPerson, useInquiryPhoto } from '../api/inquiry-queries';
import { ApplicantFacts } from '../components/ApplicantFacts';
import { ApplicationStory } from '../components/ApplicationStory';
import { Dotted } from '../components/Dotted';
import { EmployeeStory } from '../components/EmployeeStory';
import { GroupTag } from '../components/GroupTag';
import { journeyOf } from '../components/journey';
import { JourneyRing } from '../components/JourneyRing';
import { InquiryFloor } from '../components/look';
import { NotesPanel } from '../components/NotesPanel';
import { PastStory } from '../components/PastStory';
import { chaptersOf, nameOf, newestOf } from '../components/person';
import { useStandingWords } from '../components/standing-words';

/** Why they were refused: the first thing the reader came to ask. */
const Why = ({ title, person }: { title: string; person: InquiryPersonDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const [application] = person.applications;
  const ending = application?.ending ?? null;
  const signed = [
    ending?.by == null ? null : localized(ending.by, locale),
    ending?.at == null ? null : formatDate(ending.at, locale),
  ].filter((part) => part !== null);
  return (
    <section className="iq-why">
      <h2>
        <span aria-hidden>
          <CloseIcon className="h-4 w-4" />
        </span>
        {title}
      </h2>
      <p dir="auto">{ending?.reason ?? t('pastApplications.history.noReason')}</p>
      {signed.length > 0 && (
        <small>
          <Dotted parts={signed} />
        </small>
      )}
    </section>
  );
};

const Hero = ({ person }: { person: InquiryPersonDto }): JSX.Element | null => {
  const locale = useAppSelector((s) => s.locale.locale);
  const words = useStandingWords();
  const photo = useInquiryPhoto(person.photo);
  const row = newestOf(person);
  if (row === null) return null;
  const journey = journeyOf(row);
  const refused = journey.tone === 'bad';
  const groups = [...new Set(chaptersOf(person).map((c) => c.group))];
  const where = [row.job, row.branch].flatMap((v) => (v === null ? [] : [localized(v, locale)]));
  return (
    <section className="iq-panel iq-hero" data-why={refused}>
      <div className="iq-who">
        <JourneyRing journey={journey} name={localized(row.name, locale)} url={photo} large />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap gap-2">
            {!refused && (
              <span className="iq-pill" data-tone={journey.tone}>
                {words(row)}
              </span>
            )}
            {groups.map((g) => (
              <GroupTag key={g} of={g} />
            ))}
          </div>
          {where.length > 0 && (
            <p className="text-base font-bold">
              <Dotted parts={where} />
            </p>
          )}
          {row.group !== 'past' && (
            <p className="iq-where">
              <bdi className="font-mono">{row.code}</bdi>
            </p>
          )}
        </div>
      </div>
      {refused && <Why title={words(row)} person={person} />}
    </section>
  );
};

const Person = ({
  person,
  group,
  id,
}: {
  person: InquiryPersonDto;
  group: InquiryGroup;
  id: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const [employee] = person.employees;
  const [latest] = person.applications;
  const name = localized(nameOf(person), locale);
  return (
    <InquiryFloor title={name} back="/inquiry" cards="path">
      <Hero person={person} />
      <div className="iq-story">
        <div className="iq-beside">
          <div className="iq-chapters">
            {person.employees.map((e) => (
              <EmployeeStory key={e.id} employee={e} />
            ))}
            {person.applications.map((a, index) => (
              <ApplicationStory
                key={a.applicant.id}
                application={a}
                reasonSaid={index === 0 && employee === undefined}
              />
            ))}
            {person.past.map((record) => (
              <PastStory key={record.id} record={record} />
            ))}
            {person.unconfirmedPast > 0 && latest !== undefined && (
              <section className="iq-panel iq-body flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-semibold">{t('inquiry.unconfirmed')}</p>
                <Link to={`/applicants/${latest.applicant.id}`} className="iq-link">
                  {t('inquiry.review')}
                </Link>
              </section>
            )}
          </div>
          <NotesPanel group={group} id={id} notes={person.notes} />
        </div>
      </div>
      {employee !== undefined ? (
        <PersonalView personal={employee.personal} />
      ) : (
        latest !== undefined && <ApplicantFacts applicant={latest.applicant} />
      )}
    </InquiryFloor>
  );
};

const Loaded = ({ group, id }: { group: InquiryGroup; id: string }): JSX.Element => {
  const t = useT();
  const { data, isError, error, refetch } = useInquiryPerson(group, id);
  if (data !== undefined) return <Person person={data} group={group} id={id} />;
  return (
    <InquiryFloor title={t('inquiry.title')} back="/inquiry">
      <div className="iq-panel iq-body">
        {isError ? <ErrorState error={error} onRetry={() => void refetch()} /> : <LoadingState />}
      </div>
    </InquiryFloor>
  );
};

export const InquiryPersonPage = (): JSX.Element => {
  const { group, id = '' } = useParams();
  const asked = InquiryGroupSchema.safeParse(group);
  return asked.success ? <Loaded group={asked.data} id={id} /> : <NotFoundPage />;
};
