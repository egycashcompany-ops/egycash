// The module's dialog frame, on the one thing its dialogs cannot say of themselves (P4.W3): a press is made
// once, and holds the confirm until it has been answered and told. `busy` is drawn a moment after the click
// and gone a moment before the answer is told, and a click in either sent the act twice: the first the API
// refused, and the second, on a record read again in between, cancelled a part of an order once more.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import { renderScreen } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
/** The confirm's click and whether it waits, as the last drawing gave them. */
const drawn = vi.hoisted(() => ({
  confirm: null as (() => void) | null,
  waits: false,
  /** Whether a press is out: the frame's own state, its first, kept from one drawing to the next. */
  out: false,
  asked: 0,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) =>
      drawn.asked++ === 0
        ? [drawn.out, (next: boolean) => (drawn.out = next)]
        : actual.useState(initial),
  };
});
vi.mock('../../../shared/ui/Button', async (importOriginal) => {
  const actual = await importOriginal<typeof ButtonModule>();
  return {
    ...actual,
    Button: (props: Record<string, unknown>) => {
      if ('data-administration-save' in props) {
        drawn.confirm = props.onClick as () => void;
        drawn.waits = props.loading as boolean;
      }
      return null;
    },
  };
});

const frameOver = (onSave: () => unknown): (() => void) => {
  drawn.asked = 0;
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
  drawn.out = false;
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

  it('waits from the click until the press has ended, though nothing else holds it', async () => {
    let answer = (): void => undefined;
    const save = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    frameOver(save)();
    // `busy` is false in every drawing here, as it is in the one between the answer and its telling.
    frameOver(save);
    expect(drawn.waits).toBe(true);
    answer();
    await vi.waitFor(() => {
      frameOver(save);
      expect(drawn.waits).toBe(false);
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
