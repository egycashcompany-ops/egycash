// The module's dialog frame, on the one thing its dialogs cannot say of themselves (P4.W3): a double click on
// the confirm is one press. `busy` is drawn a moment after the press, so until then the button takes a second
// click, which sent the act twice; the API refused the second, and the dialog told of a refusal.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ButtonModule from '../../../shared/ui/Button';
import { renderScreen } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
/** The confirm's click, as the last drawing gave it. */
const drawn = vi.hoisted(() => ({ confirm: null as (() => void) | null }));
vi.mock('../../../shared/ui/Button', async (importOriginal) => {
  const actual = await importOriginal<typeof ButtonModule>();
  return {
    ...actual,
    Button: (props: Record<string, unknown>) => {
      if ('data-administration-save' in props) drawn.confirm = props.onClick as () => void;
      return null;
    },
  };
});

const frameOver = (onSave: () => unknown): (() => void) => {
  renderScreen({
    element: (
      <AdministrationDialogFrame
        open
        onClose={() => undefined}
        title="act"
        required={{
          missing: [],
          isMissing: () => false,
          attempt: 0,
          guard: (save) => () => void Promise.resolve(save()).catch(() => undefined),
        }}
        onSave={onSave}
        busy={false}
        error={null}
      >
        {null}
      </AdministrationDialogFrame>
    ),
    route: '/',
    path: '/',
    keys: [],
  });
  if (drawn.confirm === null) throw new Error('no confirm drawn');
  return drawn.confirm;
};
beforeEach(() => {
  drawn.confirm = null;
});

describe('the confirm of a dialog', () => {
  it('is pressed once by a double click, and again once the first press was answered', async () => {
    const answers: (() => void)[] = [];
    const save = vi.fn(() => new Promise<void>((resolve) => answers.push(resolve)));
    const click = frameOver(save);
    click();
    click();
    expect(save).toHaveBeenCalledOnce();
    answers[0]?.();
    await vi.waitFor(() => {
      click();
      expect(save).toHaveBeenCalledTimes(2);
    });
  });

  it('is given back by a press that failed, or sent nothing', async () => {
    const save = vi.fn(() => Promise.reject(new Error('refused')));
    const click = frameOver(save);
    click();
    await vi.waitFor(() => {
      click();
      expect(save).toHaveBeenCalledTimes(2);
    });
    const nothing = vi.fn(() => undefined);
    const again = frameOver(nothing);
    again();
    await Promise.resolve();
    again();
    expect(nothing).toHaveBeenCalledTimes(2);
  });
});
