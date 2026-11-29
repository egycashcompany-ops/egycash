// A purchase request's editor, proven against what it renders (P2 plan §9.2, §9.5): a page, not a
// dialog, titled for a new request or an edit under the module and the register; the shared form,
// its banner and the module's refusal box above the fields; the request's three fields; the lines
// as cards in the order entered, each with the item box, a whole-number quantity in the item's unit
// and its notes, removable; «Add line» until the hundredth, then disabled with the cap said; Save
// and Cancel at the form's end, Save enabled; the edit of a request whose `edit` is not enabled
// drawing no form; and what a save sends, a stale one rebasing on the request as it now is — or,
// when that re-read fails, saying so with a retry rather than claiming a rebase.
//
// The suite runs in node with no DOM, so nothing can be pressed: for the refused states React's
// `useState` is replaced by one that starts the first state seeded for a given starting value at
// that value — the refusal, and whether its re-read failed — as the decision dialog's spec does.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { ErrorCodes } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { purchaseRequestKey } from '../api/administration-keys';
import { ar, renderScreen } from '../screen-fixtures';
import { act, purchaseRequestDetail, requestLine } from '../purchase-request-fixtures';
import { PurchaseRequestEditorPage } from './PurchaseRequestEditorPage';

const seeds = vi.hoisted(() => ({
  list: [] as { when: (initial: unknown) => boolean; value: unknown }[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const at = seeds.list.findIndex((seed) => seed.when(initial));
      if (at === -1) return actual.useState(initial);
      const [seed] = seeds.list.splice(at, 1);
      return actual.useState(seed?.value);
    },
  };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'PurchaseRequestEditorPage.tsx'), 'utf8');

const VIEW = 'administrationPurchaseRequest.view';
const CREATE = 'administrationPurchaseRequest.create';
const EDIT = 'administrationPurchaseRequest.edit';
const REQUESTER = [VIEW, CREATE, EDIT];
const P = 'administration.purchaseRequests';

const fresh = (keys: string[] = REQUESTER): string =>
  renderScreen({
    element: <PurchaseRequestEditorPage />,
    route: '/administration/purchase-requests/new',
    path: '/administration/purchase-requests/new',
    keys,
  });

const DRAFT = purchaseRequestDetail({
  status: 'draft',
  number: null,
  approvalTrail: null,
  neededBy: '2026-12-10',
  availableActions: [act('edit', EDIT), act('submit', CREATE), act('withdraw', VIEW)],
});

const editing = (request = DRAFT, keys: string[] = REQUESTER): string =>
  renderScreen({
    element: <PurchaseRequestEditorPage />,
    route: '/administration/purchase-requests/:id/edit',
    path: '/administration/purchase-requests/pr-1/edit',
    keys,
    seed: [[purchaseRequestKey('pr-1'), request]],
  });

describe('a new request', () => {
  it('is a page titled for a new request, under the module and the register, «New» last', () => {
    const html = fresh();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.editor.newTitle`)}</h1>`, 'u'));
    expect(html).toContain('href="/administration"');
    expect(html).toContain('href="/administration/purchase-requests"');
    expect(html).toContain(ar(`${P}.editor.newCrumb`));
    expect(SOURCE).toContain('<PageContainer>');
    expect(SOURCE).not.toContain('fullHeight');
  });

  it('is the shared form — Save enabled, the banner above, Cancel and Save at its end', () => {
    const html = fresh();
    expect(html).toContain('<form novalidate=""');
    expect(html).toMatch(/<button type="submit"[^>]*>[^<]*حفظ<\/button>/u);
    expect(html).not.toMatch(/<button type="submit"[^>]*disabled=""/u);
    expect(html).toContain(`>${ar('common.cancel')}</button>`);
    expect(SOURCE).toContain('<Form onSubmit={required.guard(save)}>');
    expect(SOURCE).toContain(
      '<MissingFieldsBanner missing={required.missing} attempt={required.attempt} />',
    );
    expect(SOURCE).toContain('<FormActions>');
  });

  it('asks the request’s three fields, none of them required, and no line yet', () => {
    const html = fresh();
    expect(html).toContain(ar(`${P}.fields.neededBy`));
    expect(html).toContain('type="date" dir="ltr"');
    expect(html).toContain(ar(`${P}.fields.justification`));
    expect(html).toContain(ar(`${P}.fields.notes`));
    expect(html.match(/maxLength="2000"/gu)).toHaveLength(2);
    expect(html).toContain(ar(`${P}.editor.noLines`));
    expect(html).toContain(ar(`${P}.editor.addLine`));
  });

  it('never sends the requester, the branch or the department — the server reads them', () => {
    expect(SOURCE).not.toMatch(/requesterUserId|branchId|departmentId/u);
    expect(SOURCE).toContain('await create.mutateAsync(requestCreateBody(form));');
    expect(SOURCE).toContain('navigate(`${REGISTER}/${made.id}`);');
  });
});

describe('a draft’s edit', () => {
  it('is titled for an edit, its crumbs ending in the record it edits, as the project’s editors end theirs', () => {
    const html = editing();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.editor.editTitle`)}</h1>`, 'u'));
    expect(html).toContain('href="/administration/purchase-requests"');
    // The last crumb names the record, unlinked; no «Edit» crumb after it.
    expect(html).not.toContain('href="/administration/purchase-requests/pr-1"');
    expect(html).toMatch(
      new RegExp(`<span[^>]*>${ar(`${P}.unnumbered`)}</span>\\s*</li>\\s*</ol>`, 'u'),
    );
    expect(SOURCE).toContain('{ label: title ?? t(`${P}.editor.newCrumb`) },');
    expect(SOURCE).not.toContain('editCrumb');
    expect(html).toContain('value="2026-12-10"');
  });

  it('caps the day box’s width rather than writing `w-auto`, which the box’s own `w-full` beats', () => {
    expect(editing()).toMatch(
      /<input class="[^"]*sm:max-w-xs" id="request-needed-by" type="date"/u,
    );
    expect(SOURCE).not.toContain('className="w-auto"');
  });

  it('names each line’s boxes by their line, for a screen reader among a hundred alike', () => {
    const html = editing();
    for (const n of ['١', '٢']) {
      expect(html).toContain(`aria-label="${translate('ar', `${P}.editor.lineQty`, { n })}"`);
      expect(html).toContain(`aria-label="${translate('ar', `${P}.editor.lineNotes`, { n })}"`);
      expect(html).toContain(`aria-label="${translate('ar', `${P}.editor.lineItem`, { n })}"`);
    }
  });

  it('shows each line as a card in its order: the item named from its own snapshot, the quantity in its unit', () => {
    const html = editing();
    const lines = [...html.matchAll(/data-request-line="([^"]+)"/gu)].map((m) => m[1]);
    expect(lines).toEqual(['6500000000000000000000a1', '6500000000000000000000a2']);
    // A stored line names its item from the line's snapshot: a retired item still names itself.
    expect(html).toContain('ورق تصوير (ITM-00001)');
    expect(html).toContain('أقلام جاف (ITM-00002)');
    expect(html).toContain(translate('ar', `${P}.editor.qtyHint`, { unit: 'رزمة' }));
    expect(html).toContain('data-input-rule="integer"');
    expect(html).toContain('value="10"');
    expect(html).toContain(`aria-label="${translate('ar', `${P}.editor.removeLine`, { n: '١' })}"`);
    expect(html.match(/maxLength="500"/gu)).toHaveLength(2);
  });

  it('stops adding at the hundredth line and says why', () => {
    const full = editing({
      ...DRAFT,
      lines: Array.from({ length: 100 }, (_, i) =>
        requestLine({ lineId: `l-${String(i)}`, itemCode: `ITM-${String(i)}` }),
      ),
    });
    expect(full).toContain(ar(`${P}.editor.linesFull`));
    expect(full).toMatch(
      new RegExp(`<button[^>]*disabled=""[^>]*>[\\s\\S]{0,400}${ar(`${P}.editor.addLine`)}`, 'u'),
    );
    expect(editing()).not.toContain(ar(`${P}.editor.linesFull`));
  });

  it('draws no form for a request whose edit the server does not offer, and says why', () => {
    const html = editing({
      ...DRAFT,
      status: 'pendingApproval',
      number: 'PR-2026-000014',
      availableActions: [],
    });
    expect(html).not.toContain('<form');
    expect(html).toContain(ar(`${P}.editor.notEditable`));
    expect(html).toContain('href="/administration/purchase-requests/pr-1"');
    const colleague = editing({ ...DRAFT, availableActions: [act('edit', EDIT, 'notRequester')] });
    expect(colleague).not.toContain('<form');
    expect(colleague).toContain(ar(`${P}.reasons.notRequester`));
  });

  it('sends what changed with the version it opened at, and rebases a stale save on the request as it now is', () => {
    expect(SOURCE).toContain('body: { ...requestChanges(form, base), version: base.version },');
    expect(SOURCE).toContain(
      'if (base !== null && isStaleRefusal(error)) await rebase(base, form);',
    );
    // The rebase itself is the library's, held there to the next Save's version and the typing.
    expect(SOURCE).toContain('const rebased = rebaseAfterStale(judged, typed, fresh);');
    expect(SOURCE).toContain('setBase(rebased.base);');
    expect(SOURCE).toContain('setForm(rebased.form);');
  });

  it('says a stale save rebased the form only once it did — a failed re-read says so, and offers it again', () => {
    const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409);
    const refused = (rereadFailed: boolean): string => {
      seeds.list = [
        { when: (initial) => initial === null, value: stale },
        { when: (initial) => initial === false, value: rereadFailed },
      ];
      const html = editing();
      seeds.list = [];
      return html;
    };
    const rebased = refused(false);
    expect(rebased).toContain(ar(`${P}.editor.stale`));
    expect(rebased).not.toContain(ar(`${P}.editor.staleUnread`));
    expect(rebased).not.toContain(`>${ar('common.retry')}</button>`);
    // The re-read failed: nothing was rebased, so nothing claims it was; the shared retry reads
    // the request again, and the page's own reload stays the reader's.
    const unread = refused(true);
    expect(unread).toContain(ar(`${P}.editor.staleUnread`));
    expect(unread).not.toContain(ar(`${P}.editor.stale`));
    expect(unread).toMatch(new RegExp(`role="alert"[\\s\\S]*>${ar('common.retry')}</button>`, 'u'));
    // On a phone the retry stands under the sentence, as the shared panel's does, never beside a
    // sentence squeezed into a narrow column; from `sm` it stands beside it.
    const box =
      /<div role="alert" data-administration-refusal="" class="([^"]*)"><p class="([^"]*)">/u.exec(
        unread,
      );
    expect(box?.[1]?.split(' ')).toEqual(
      expect.arrayContaining(['flex', 'flex-col', 'items-start', 'sm:flex-row', 'sm:items-center']),
    );
    expect(box?.[1]).not.toContain('flex-wrap');
    expect(box?.[2]?.split(' ')).toEqual(['min-w-0', 'sm:flex-1']);
    expect(SOURCE).toContain('onClick={() => void rebase(base, form)}');
    expect(SOURCE).toContain('setRereadFailed(fresh === null);');
  });

  it('brings each refusal into view: Save is pressed at the foot of up to a hundred lines', () => {
    const effect = SOURCE.slice(
      SOURCE.indexOf('useEffect(() => {'),
      SOURCE.indexOf('}, [failure]);'),
    );
    expect(effect).toContain(
      "if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });",
    );
    expect(SOURCE).toMatch(/<div\s+ref=\{alertRef\}\s+role="alert"/u);
  });

  it('keeps the form, and what was typed, when a re-read underneath fails', () => {
    // The error panel only while no request is held: TanStack keeps `data` on a failed refetch,
    // and `isError` alone would unmount the form.
    const route = SOURCE.slice(SOURCE.indexOf('const EditRoute'));
    expect(route).toContain('if (request === undefined) {');
    expect(route).not.toContain('isError');
  });

  it('words a line’s refusal beside that line, by the index the save sent it at', () => {
    expect(SOURCE).toContain('setSentKeys(form.lines.map((line) => line.key));');
    expect(SOURCE).toContain('requestRefusalAt(words, { line: index })');
    // …and keeps it out of the alert while its line is on the form (lib/refusals.spec).
    expect(SOURCE).toContain(
      'requestRefusalAlert(failure, locale, t, linesShownOnForm(sentKeys, form.lines));',
    );
    expect(SOURCE).toContain('error={refusal !== undefined}');
  });
});
