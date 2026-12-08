// A person's round icon on «مهمات الموظفين» (docs/12-planning/it-employee-tasks-design.md §13.2): their
// HR employee photo when they have one, their initials otherwise, as before. On the board cards'
// assignee row, the task page's assignee panel and post, the thread's comments and the people
// picker's rows.
//
// THE PHOTO IS A PRIVATE FILE, read with the reader's token (`fetchEmployeeTaskPersonPhoto`) and shown
// from an object URL. One per person for the whole session, outside the polled queries
// (`createPersonPhotoCache`): two faces of one person share one read, a 404 is «no photo» for the
// session, and any other failure shows the initials and is read once more on the next page view —
// the board or a task page opened (`usePersonPhotoPageView`). Every URL is let go when the account
// signs out: whichever way it does (the sign-out button, the inactivity countdown, a session lost),
// the store's account changes, and the session's photos follow it (`signedInAs`).
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { store, useAppSelector } from '../../../store';
import { cn } from '../../../shared/lib/cn';
import { fetchEmployeeTaskPersonPhoto } from '../api/employee-tasks-api';
import {
  createPersonPhotoCache,
  createPersonPhotoSession,
  initialsOf,
  type PersonPhotoCache,
} from '../lib/employee-tasks';

const photoSession = createPersonPhotoSession(() =>
  createPersonPhotoCache({ read: fetchEmployeeTaskPersonPhoto }),
);

/** Whether the session's photos follow the store's account yet: from the first face drawn. */
let followingSignOut = false;

const photosOf = (owner: string | null): PersonPhotoCache => {
  if (!followingSignOut) {
    followingSignOut = true;
    store.subscribe(() => photoSession.signedInAs(store.getState().auth.me?.id ?? null));
  }
  return photoSession.of(owner);
};

/** One person's photo — its object URL, or null for the initials. Reads it once for the session. */
export const usePersonPhoto = (userId: string | null): string | null => {
  const owner = useAppSelector((state) => state.auth.me?.id ?? null);
  const photos = photosOf(owner);
  const subscribe = useCallback(
    (listener: () => void): (() => void) =>
      userId === null ? () => undefined : photos.subscribe(userId, listener),
    [photos, userId],
  );
  const current = (): string | null => (userId === null ? null : photos.url(userId));
  const url = useSyncExternalStore(subscribe, current, current);
  useEffect(() => {
    if (userId !== null) photos.want(userId);
  }, [photos, userId]);
  return url;
};

/**
 * A page view (§13.2): the board or a task page opened, or the task page moved to another task. A
 * photo whose read failed on an earlier view is read once more.
 */
export const usePersonPhotoPageView = (page: string): void => {
  useEffect(() => {
    photoSession.pageView();
  }, [page]);
};

/** The round icon, drawn from what it is given: the photo, or the initials of `name`. */
export const FaceView = ({
  name,
  photo,
  className,
}: {
  name: string;
  /** The photo's object URL, or null for the initials. */
  photo: string | null;
  /** The size, the colours and the letters' type, as each place draws its icons. */
  className: string;
}): JSX.Element => {
  // A photo the browser could not draw (a damaged file) falls back to the initials.
  const [broken, setBroken] = useState<string | null>(null);
  const shown = photo !== null && photo !== broken ? photo : null;
  return (
    <span
      aria-hidden="true"
      data-face-photo={shown === null ? undefined : ''}
      className={cn(
        'grid shrink-0 select-none place-items-center overflow-hidden rounded-full',
        className,
      )}
    >
      {shown === null ? (
        initialsOf(name)
      ) : (
        <img
          src={shown}
          alt=""
          draggable={false}
          onError={() => setBroken(shown)}
          className="h-full w-full object-cover"
        />
      )}
    </span>
  );
};

/**
 * A person's round icon: their photo once read, their initials until then and when they have none.
 * Decorative — the name is always beside it, or said to a screen reader by the place drawing it.
 * `userId` null (a thread row with nobody) reads no photo.
 */
export const PersonFace = ({
  userId,
  name,
  className,
}: {
  userId: string | null;
  name: string;
  className: string;
}): JSX.Element => {
  const photo = usePersonPhoto(userId);
  return <FaceView name={name} photo={photo} className={className} />;
};
