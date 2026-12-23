// The people under a title for what they are: the applicants, the employees, the past applicants. Each
// is a face in its journey ring, their job and branch, and where they stand in words. The same parts
// make a line or a card; the floor says which.
import { Link } from 'react-router-dom';
import { INQUIRY_GROUPS, type InquiryGroup, type InquiryListRowDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { localized } from '../../../../shared/lib/format';
import { ChevronEndIcon } from '../../../../shared/ui/icons';
import { useInquiryPhoto } from '../api/inquiry-queries';
import { GroupTile } from './group-icons';
import { journeyOf } from './journey';
import { JourneyRing } from './JourneyRing';
import { NotedPerson } from './NotedPerson';
import { useStandingWords } from './standing-words';

const Person = ({ row }: { row: InquiryListRowDto }): JSX.Element => {
  const locale = useAppSelector((s) => s.locale.locale);
  const words = useStandingWords();
  const name = localized(row.name, locale);
  const journey = journeyOf(row);
  const photo = useInquiryPhoto(row.photo);
  return (
    <NotedPerson name={name} notes={row.notes}>
      <Link to={`/inquiry/${row.group}/${row.id}`} className="iq-card">
        <JourneyRing journey={journey} name={name} url={photo} />
        <span className="iq-id">
          <span className="iq-name block">{name}</span>
          {row.group !== 'past' && <bdi className="iq-code">{row.code}</bdi>}
        </span>
        <span className="iq-where">
          {row.job !== null && <bdi>{localized(row.job, locale)}</bdi>}
        </span>
        <span className="iq-where">
          {row.branch !== null && <bdi>{localized(row.branch, locale)}</bdi>}
        </span>
        <span className="iq-says" data-tone={journey.tone}>
          {words(row)}
        </span>
        <span className="iq-room" aria-hidden />
        <ChevronEndIcon className="iq-go" />
      </Link>
    </NotedPerson>
  );
};

const Group = ({
  of,
  rows,
}: {
  of: InquiryGroup;
  rows: readonly InquiryListRowDto[];
}): JSX.Element => {
  const t = useT();
  return (
    <section className="iq-group">
      <h2 className="iq-title">
        <GroupTile of={of} />
        {t(`inquiry.group.${of}`)}
      </h2>
      <div className="iq-cols" aria-hidden>
        <span className="iq-first">{t('inquiry.col.name')}</span>
        <span>{t('inquiry.col.job')}</span>
        <span>{t('inquiry.col.branch')}</span>
        <span>{t('inquiry.col.standing')}</span>
      </div>
      <ul className="iq-people">
        {rows.map((row) => (
          <Person key={row.id} row={row} />
        ))}
      </ul>
    </section>
  );
};

export const PeopleList = ({
  rows,
  stale = false,
}: {
  rows: readonly InquiryListRowDto[];
  /** The last answer, still up while the next one is on its way. */
  stale?: boolean;
}): JSX.Element => (
  <div className="iq-groups" data-stale={stale}>
    {INQUIRY_GROUPS.map((of) => ({ of, own: rows.filter((row) => row.group === of) }))
      .filter(({ own }) => own.length > 0)
      .map(({ of, own }) => (
        <Group key={of} of={of} rows={own} />
      ))}
  </div>
);
