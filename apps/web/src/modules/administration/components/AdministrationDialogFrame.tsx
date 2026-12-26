// The module's form-dialog frame (design §13.6 E, §19.8), written once for its dialogs: the shared
// `FormDialog`, which was written here and moved when Marketing needed it, with the module's marks.
import { FormDialog, type FormDialogProps } from '../../../shared/ui/FormDialog';

export {
  closingFocus,
  openingFocus,
  useOpenerFocus,
  usePress,
} from '../../../shared/ui/FormDialog';

export const AdministrationDialogFrame = (props: Omit<FormDialogProps, 'mark'>): JSX.Element => (
  <FormDialog mark="administration" {...props} />
);
