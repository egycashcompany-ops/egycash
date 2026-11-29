// A purchase request's editor, proven against what it renders (P2 plan §9.2, §9.5): a page, not a
// dialog, titled for a new request or an edit under the module and the register; the shared form,
// its banner and the module's refusal box above the fields; the request's three fields; the lines
// as cards in the order entered, each with the item box, a whole-number quantity in the item's unit
// and its notes, removable; «Add line» until the hundredth, then disabled with the cap said; Save
// and Cancel at the form's end, Save enabled; the edit of a request whose `edit` is not enabled
// drawing no form; and what a save sends, a stale one rebasing on the request as it now is.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { translate } from '../../../platform/localization/i18n';
import { purchaseRequestKey } from '../api/administration-keys';
import { ar, renderScreen } from '../screen-fixtures';
import { act, purchaseRequestDetail, requestLine } from '../purchase-request-fixtures';
import { PurchaseRequestEditorPage } from './PurchaseRequestEditorPage';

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
  it('is titled for an edit, its crumbs leading back to the record it edits', () => {
    const html = editing();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.editor.editTitle`)}</h1>`, 'u'));
    expect(html).toMatch(
      new RegExp(
        `href="/administration/purchase-requests/pr-1"[^>]*>${ar(`${P}.unnumbered`)}</a>`,
        'u',
      ),
    );
    expect(html).toContain(ar(`${P}.editor.editCrumb`));
    expect(html).toContain('value="2026-12-10"');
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
    expect(SOURCE).toContain('if (base !== null && isStaleRefusal(error)) {');
    expect(SOURCE).toContain(
      'setForm(carryEdits(requestFormFrom(base), form, requestFormFrom(fresh)));',
    );
    expect(SOURCE).toContain('t(`${P}.editor.stale`)');
  });

  it('words a line’s refusal beside that line, by the index the save sent it at', () => {
    expect(SOURCE).toContain('setSentKeys(form.lines.map((line) => line.key));');
    expect(SOURCE).toContain('requestRefusalAt(words, { line: index })');
    expect(SOURCE).toContain('error={refusal !== undefined}');
  });
});
