// Is the form an answer is for still the one on screen? A dialog can be closed, and another opened in
// its place, while a save is on its way: the late answer must not close the other one — what was typed
// into it would go too — nor mark its name as taken.
import { useEffect, useRef } from 'react';

/**
 * `form` — what the dialog is open on (an id, or a word for a new one); null while it is closed. Call
 * the result when the save is SENT; the function it gives says whether that opening still stands.
 */
export const useOwnForm = (form: string | null): (() => () => boolean) => {
  const opening = useRef(0);
  useEffect(() => {
    opening.current += 1;
  }, [form]);
  return () => {
    const mine = opening.current;
    return () => opening.current === mine;
  };
};
