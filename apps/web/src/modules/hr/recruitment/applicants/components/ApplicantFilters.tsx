// Multi-filter bar for the applicants list: free-text search + status, source, intake channel,
// duplicate-only and has-attachments filters. Emits a flat filter state;
// the list page turns it into query params (empty values are dropped).
import {
  APPLICANT_INTAKE_CHANNELS,
  APPLICANT_STATUSES,
  type ApplicantIntakeChannel,
  type ApplicantSourceDto,
  type ApplicantStatus,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { localized } from '../../../../../shared/lib/format';
import { useAppSelector } from '../../../../../store';
import { FilterBar } from '../../../../../shared/ui/FilterBar';
import { SEARCH_FITS_TEXT } from '../../job-offers/components/OfferFilters';
import { SearchInput } from '../../../../../shared/ui/SearchInput';
import { Checkbox } from '../../../../../shared/ui/form';
import { MultiSelect } from '../../../../../shared/ui/MultiSelect';

export interface ApplicantFiltersState {
  search: string;
  status: ApplicantStatus[];
  sourceId: string[];
  intakeChannel: ApplicantIntakeChannel[];
  duplicateOnly: boolean;
  hasAttachments: boolean;
  /** Only the candidates no branch has picked up yet — their own queue. */
  unassignedOnly: boolean;
}

export const EMPTY_APPLICANT_FILTERS: ApplicantFiltersState = {
  search: '',
  status: [],
  sourceId: [],
  intakeChannel: [],
  duplicateOnly: false,
  hasAttachments: false,
  unassignedOnly: false,
};

const isActive = (f: ApplicantFiltersState): boolean =>
  f.search !== '' ||
  f.status.length > 0 ||
  f.sourceId.length > 0 ||
  f.intakeChannel.length > 0 ||
  f.duplicateOnly ||
  f.hasAttachments ||
  f.unassignedOnly;

export const ApplicantFilters = ({
  value,
  onChange,
  sources,
}: {
  value: ApplicantFiltersState;
  onChange: (next: ApplicantFiltersState) => void;
  sources: ApplicantSourceDto[];
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const set = (patch: Partial<ApplicantFiltersState>): void => onChange({ ...value, ...patch });

  return (
    <FilterBar onClear={() => onChange(EMPTY_APPLICANT_FILTERS)} hasActiveFilters={isActive(value)}>
      <SearchInput
        value={value.search}
        onChange={(search) => set({ search })}
        placeholder={t('applicants.filters.searchPlaceholder')}
        className={SEARCH_FITS_TEXT}
      />
      <MultiSelect
        label={t('applicants.filters.status')}
        value={value.status}
        onChange={(status) => set({ status: status as ApplicantStatus[] })}
        options={APPLICANT_STATUSES.map((s) => ({ value: s, label: t(`applicants.status.${s}`) }))}
      />
      <MultiSelect
        label={t('applicants.filters.source')}
        value={value.sourceId}
        onChange={(sourceId) => set({ sourceId })}
        options={sources.map((s) => ({ value: s.id, label: localized(s.name, locale) }))}
      />
      <MultiSelect
        label={t('applicants.filters.channel')}
        value={value.intakeChannel}
        onChange={(intakeChannel) => set({ intakeChannel: intakeChannel as ApplicantIntakeChannel[] })}
        options={APPLICANT_INTAKE_CHANNELS.map((c) => ({ value: c, label: t(`applicants.channel.${c}`) }))}
      />
      <Checkbox
        label={t('applicants.filters.duplicatesOnly')}
        checked={value.duplicateOnly}
        onChange={(e) => set({ duplicateOnly: e.target.checked })}
      />
      <Checkbox
        label={t('applicants.filters.hasAttachments')}
        checked={value.hasAttachments}
        onChange={(e) => set({ hasAttachments: e.target.checked })}
      />
      <Checkbox
        label={t('applicants.filters.unassignedOnly')}
        checked={value.unassignedOnly}
        onChange={(e) => set({ unassignedOnly: e.target.checked })}
      />
    </FilterBar>
  );
};
