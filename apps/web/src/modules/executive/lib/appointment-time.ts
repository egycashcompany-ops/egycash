// «٩:٣٠ ص» — an appointment's «HH:mm» as a reader says a time. A wall-clock time with no zone of
// its own, so it is formatted in UTC from a UTC moment and never moves.
import { type Locale } from '@ecms/contracts';
import { readerDateTimeFormat } from '../../../shared/lib/format';

export const appointmentTime = (time: string, locale: Locale): string =>
  readerDateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(
    new Date(`2000-01-01T${time}:00Z`),
  );
