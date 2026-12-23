// A value once it has stood still for a moment: what a preview asks the server about, so that a form
// being filled in does not send a request for every key pressed.
import { useEffect, useState } from 'react';

export const useSettled = (value: string, ms: number): string => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
};
