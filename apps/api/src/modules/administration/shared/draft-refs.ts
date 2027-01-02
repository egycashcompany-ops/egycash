// A draft that stands beside another document, as that one's reader is told of it (P5 plan §6.12; P6 plan
// §6.6). A draft has no number, so whoever began it and the day say which it is. Shared, so it imports no
// feature: a document hands in its own rows, and the names the directory answered for them.
import { cairoYmd, type DirectoryProfileDto, type LocalizedString } from '@ecms/contracts';

/** Whoever wrote drafts, as the directory names them now. Nobody whose account is gone is among them. */
export type Writers = ReadonlyMap<string, Pick<DirectoryProfileDto, 'displayName'>>;

/** Whoever began a document, by name: null once their account is gone. */
export const writerOf = (
  { createdBy }: { createdBy: unknown },
  writers: Writers,
): LocalizedString | null => writers.get(String(createdBy))?.displayName ?? null;

/** Another draft as a record names it. */
export const draftRefOf = (
  ref: { _id: unknown; createdBy: unknown; createdAt: Date },
  writers: Writers,
): { id: string; writtenBy: LocalizedString | null; day: string } => ({
  id: String(ref._id),
  writtenBy: writerOf(ref, writers),
  day: cairoYmd(ref.createdAt),
});

/**
 * A draft as a refusal says it, in the words of a detail's `message`: whoever began it, by the one name that
 * is on file, and the Cairo day.
 */
export const draftSaid = (
  ref: { createdBy: unknown; createdAt: Date },
  writers: Writers,
): { writtenBy: string; day: string } => {
  const name = writerOf(ref, writers);
  return {
    writtenBy: [name?.ar, name?.en].find((text) => text !== undefined && text !== '') ?? '—',
    day: cairoYmd(ref.createdAt),
  };
};
