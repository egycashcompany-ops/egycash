// A question before something typed is dropped: what goes, a way back, and the act in the danger colour.
// The focus lands on the way back, and returns to what opened the question as it closes.
import { type ReactNode } from 'react';
import { Button } from '../../../shared/ui/Button';
import { Dialog } from '../../../shared/ui/Dialog';
import { useOpenerFocus } from '../../../shared/ui/FormDialog';

export const AskDialog = ({
  open,
  title,
  keep,
  drop,
  onKeep,
  onDrop,
  children,
}: {
  open: boolean;
  title: string;
  /** The way back's word, and the act's. */
  keep: string;
  drop: string;
  onKeep: () => void;
  onDrop: () => void;
  children: ReactNode;
}): JSX.Element => {
  useOpenerFocus(open);
  return (
    <Dialog
      open={open}
      onClose={onKeep}
      title={title}
      footer={
        <>
          <Button variant="secondary" autoFocus onClick={onKeep}>
            {keep}
          </Button>
          <Button variant="danger" onClick={onDrop}>
            {drop}
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{children}</p>
    </Dialog>
  );
};
