// Every notification this module SENDS has a template behind it (P2 plan §11.1, §12.1; P3 plan §11;
// P4 plan §11.1; P5 plan §11.1; RK-22), in the `hr.seed.spec.ts` shape.
//
// The failure it prevents is silent. `notificationsService.notify()` throws on a template that was
// never seeded, and every send here swallows that on purpose — a notice must never undo an act that
// was rightly recorded — so a sent key nobody seeded tells nobody anything, and no test fails. The
// send site and the seed live in different files, and only this connects them.
//
// It reads the source rather than running the sends: a runtime check sees only the notices a test
// happens to trigger, and the ones that go quiet are the ones no test triggers.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdministrationTemplates } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return entry.name.endsWith('.ts') && !entry.name.includes('.spec.') ? [full] : [];
  });

/** Code only — prose naming a template must not be what satisfies "this template is sent". */
const code = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');

const SEED = code(readFileSync(resolve(HERE, 'administration.seed.ts'), 'utf8'));

/** `template: AdministrationTemplates.X` at any send site of the module, as `Group.Member`. */
const sentReferences = (): string[] => {
  const found = new Set<string>();
  for (const file of sources(HERE)) {
    for (const match of code(readFileSync(file, 'utf8')).matchAll(
      /template:\s*(Administration[A-Za-z]*Templates)\.([A-Za-z0-9_]+)/g,
    )) {
      found.add(`${match[1] ?? ''}.${match[2] ?? ''}`);
    }
  }
  return [...found].sort();
};

/** `key: AdministrationTemplates.X` in the seed: each template it ensures. */
const seededReferences = (): string[] =>
  [...SEED.matchAll(/key:\s*(Administration[A-Za-z]*Templates)\.([A-Za-z0-9_]+)/g)]
    .map((match) => `${match[1] ?? ''}.${match[2] ?? ''}`)
    .sort();

/** One template's ensure call in the seed: the variables its texts interpolate, and its category. */
const ensured = (member: string) => {
  const block = SEED.slice(SEED.indexOf(`key: AdministrationTemplates.${member},`));
  const ensure = block.slice(0, block.indexOf('});'));
  return {
    variables: [...ensure.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]),
    declared: ensure.includes("variables: ['number']"),
    category: /category: '(\w+)'/.exec(ensure)?.[1],
    channels: ensure.includes("channels: ['inApp', 'email']"),
  };
};

/** One template's words as the seed writes them, each its subject and then its body. */
const wordsOf = (member: string): Record<'ar' | 'en', string[]> => {
  const block = SEED.slice(SEED.indexOf(`key: AdministrationTemplates.${member},`));
  const ensure = block.slice(0, block.indexOf('});'));
  const said = (locale: 'ar' | 'en'): string[] =>
    [...ensure.matchAll(new RegExp(`\\b${locale}: (['"])(.*?)\\1`, 'g'))].map(
      ([, , words = '']) => words,
    );
  return { ar: said('ar'), en: said('en') };
};

/**
 * The notices files, code only: the purchase request's (P2), the RFQ's (P3.8), the order's (P4.8), the
 * stock adjustment's (P5.11a), the goods receipt's and the supplier return's (P5.11b).
 */
const NOTICES = code(
  readFileSync(resolve(HERE, 'procurement/purchase-requests/purchase-request-notices.ts'), 'utf8'),
);
const RFQ_NOTICES = code(readFileSync(resolve(HERE, 'procurement/rfqs/rfq-notices.ts'), 'utf8'));
const ORDER_NOTICES = code(
  readFileSync(resolve(HERE, 'procurement/purchase-orders/purchase-order-notices.ts'), 'utf8'),
);
const ADJUSTMENT_NOTICES = code(
  readFileSync(resolve(HERE, 'warehouses/stock-adjustments/stock-adjustment-notices.ts'), 'utf8'),
);
const RECEIPT_NOTICES = code(
  readFileSync(resolve(HERE, 'warehouses/goods-receipts/goods-receipt-notices.ts'), 'utf8'),
);
const RETURN_NOTICES = code(
  readFileSync(resolve(HERE, 'warehouses/supplier-returns/supplier-return-notices.ts'), 'utf8'),
);

/** One send function of a notices file, from its name to the next export. */
const notice = (name: string, file = NOTICES): string => {
  const start = file.indexOf(`export const ${name} =`);
  const end = file.indexOf('export const', start + 1);
  return file.slice(start, end === -1 ? undefined : end);
};

describe('the notification templates this module sends', () => {
  const sent = sentReferences();

  it('finds send sites at all — a scanner that matches nothing proves nothing', () => {
    expect(sent).toEqual(
      expect.arrayContaining([
        'AdministrationTemplates.PurchaseRequestAwaitingDecision',
        // P2.7: the daily sweep's.
        'AdministrationTemplates.PurchaseRequestReminder',
        // P2.4: the decision's and the return's.
        'AdministrationTemplates.PurchaseRequestApproved',
        'AdministrationTemplates.PurchaseRequestRejected',
        'AdministrationTemplates.PurchaseRequestReturned',
        'AdministrationTemplates.PurchaseRequestStuck',
        // P2.5: the cancel's.
        'AdministrationTemplates.PurchaseRequestCancelled',
        // P3.8: the RFQ's two.
        'AdministrationTemplates.RfqAwaitingAward',
        'AdministrationTemplates.RfqBiddingDue',
        // P4.8: the award's, the order's seven and what became of an approved request.
        'AdministrationTemplates.RfqAwaitingOrder',
        'AdministrationTemplates.PurchaseOrderAwaitingDecision',
        'AdministrationTemplates.PurchaseOrderReminder',
        'AdministrationTemplates.PurchaseOrderStuck',
        'AdministrationTemplates.PurchaseOrderApproved',
        'AdministrationTemplates.PurchaseOrderRejected',
        'AdministrationTemplates.PurchaseOrderReturned',
        'AdministrationTemplates.PurchaseOrderCancelled',
        'AdministrationTemplates.PurchaseRequestOrdered',
        'AdministrationTemplates.PurchaseRequestOrderCancelled',
        'AdministrationTemplates.PurchaseRequestRemainderCancelled',
        // P5.11a: the stock adjustment's seven.
        'AdministrationTemplates.StockAdjustmentAwaitingDecision',
        'AdministrationTemplates.StockAdjustmentReminder',
        'AdministrationTemplates.StockAdjustmentStuck',
        'AdministrationTemplates.StockAdjustmentApproved',
        'AdministrationTemplates.StockAdjustmentRejected',
        'AdministrationTemplates.StockAdjustmentReturned',
        'AdministrationTemplates.StockAdjustmentCancelled',
        // P5.11b: what the deliveries of an order tell.
        'AdministrationTemplates.PurchaseOrderGoodsReceived',
        'AdministrationTemplates.PurchaseOrderGoodsReturned',
        'AdministrationTemplates.PurchaseOrderDeliveryLate',
        'AdministrationTemplates.DeliveryDueLate',
        'AdministrationTemplates.PurchaseRequestGoodsReceived',
        'AdministrationTemplates.PurchaseRequestDeliveryEnded',
      ]),
    );
  });

  it('say what they say in both languages, each in its own letters', () => {
    const inLetters = (words: string) => ({
      ar: /[\u0621-\u064a]/.test(words),
      en: /[A-Za-z]/.test(words.replaceAll('{{number}}', '')),
    });
    for (const member of Object.keys(AdministrationTemplates)) {
      const { ar, en } = wordsOf(member);
      // A subject and a body.
      expect(ar.map(inLetters), member).toEqual([1, 2].map(() => ({ ar: true, en: false })));
      expect(en.map(inLetters), member).toEqual([1, 2].map(() => ({ ar: false, en: true })));
    }
  });

  it('call a store a warehouse in English, as every screen does (P5 plan, Terms)', () => {
    for (const member of Object.keys(AdministrationTemplates)) {
      expect(wordsOf(member).en.join(' '), member).not.toMatch(/\bstores?\b/i);
    }
  });

  it('are of a normal priority and never expire, so that whoever is away finds them all the same', () => {
    for (const member of Object.keys(AdministrationTemplates)) {
      const block = SEED.slice(SEED.indexOf(`key: AdministrationTemplates.${member},`));
      const ensure = block.slice(0, block.indexOf('});'));
      expect(ensure, member).toContain("priority: 'normal'");
      expect(ensure, member).toContain('defaultExpiryHours: null');
    }
  });

  /**
   * One way only: everything the scan SEES being sent is seeded. A send routed through a variable
   * is invisible to it, so the reverse would prove nothing, and a seeded template nobody sends
   * costs a row and misleads nobody. The silent failure is the sent one nobody seeded.
   */
  it('are every one of them seeded', () => {
    const seeded = seededReferences();
    expect(sent.filter((reference) => !seeded.includes(reference))).toEqual([]);
  });

  it('are keyed by the contracts’ constant, never a string a typo could part from it', () => {
    const declared = Object.keys(AdministrationTemplates).map(
      (member) => `AdministrationTemplates.${member}`,
    );
    expect(seededReferences().filter((reference) => !declared.includes(reference))).toEqual([]);
    expect(SEED).not.toMatch(/key:\s*'administration\./);
  });
});

describe('the approvers’ notice (P2 plan §11.1)', () => {
  /**
   * Who hears it is the live rung's eligible approvers, by login id, as the engine read them — never
   * a key's holders, who include every other rung's and the requester when they hold it.
   */
  it('goes to the users the submission found, never to a key', () => {
    const notices = code(
      readFileSync(
        resolve(HERE, 'procurement/purchase-requests/purchase-request-notices.ts'),
        'utf8',
      ),
    );
    expect(notices).toContain('to: { userIds: [...approvers] }');
    expect(notices).not.toMatch(/permission:/);
  });

  /** A notice points at the request; it is not a second copy of it, and names nobody. */
  it('interpolates the number and nothing else, in both languages', () => {
    expect(ensured('PurchaseRequestAwaitingDecision')).toMatchObject({
      variables: ['number', 'number'],
      category: 'approval',
    });
  });
});

describe('the daily sweep’s reminder (P2 plan §11.1, §11.2; P2.7)', () => {
  it('is seeded in-app and by email, an approver’s notice, interpolating the number alone', () => {
    expect(ensured('PurchaseRequestReminder')).toEqual({
      variables: ['number', 'number'],
      declared: true,
      category: 'approval',
      channels: true,
    });
  });

  it('goes to the approvers the sweep found, never to a key, keyed by its stop as the stuck notice is', () => {
    const reminder = notice('sendReminder');
    // The sweep's own send: a failure fails the run, for the scheduler to retry (P2 plan §11.2).
    expect(reminder).not.toContain('.catch(');
    expect(reminder).toContain('to: { userIds: [...approvers] }');
    expect(reminder).not.toMatch(/listUserIdsWithPermission|permission:/);
    // The key itself is the shared notices' (`shared/notices.spec.ts`), since the order has it too.
    expect(reminder).toContain(
      'idempotencyKey: stopKey(AdministrationTemplates.PurchaseRequestReminder, doc, stop)',
    );
  });
});

describe('the decision’s and the return’s notices (P2 plan §11.1; P2.4)', () => {
  it.each([
    ['PurchaseRequestApproved', 'workflow'],
    ['PurchaseRequestRejected', 'workflow'],
    ['PurchaseRequestReturned', 'workflow'],
    ['PurchaseRequestStuck', 'approval'],
  ])(
    '%s is seeded in-app and by email, in its category, interpolating the number alone',
    (member, category) => {
      expect(ensured(member)).toEqual({
        variables: ['number', 'number'],
        declared: true,
        category,
        channels: true,
      });
    },
  );

  it('the rejection and the return go to the requester’s login alone, never to a key', () => {
    for (const name of ['notifyRejected', 'notifyReturned']) {
      expect(notice(name), name).toContain('to: { userIds: [String(doc.requesterUserId)] }');
      expect(notice(name), name).not.toMatch(/listUserIdsWithPermission|permission:/);
    }
  });

  it('the approval goes to the requester and to the holders of the RFQ’s `.create` at organization scope who may open it, once each, swallowed (PRQ-2 (a); P3.8)', () => {
    const approved = notice('notifyApproved');
    expect(approved).toContain('centralHolders(RFQ_CREATE, [VIEW, APPROVE], doc.branchId)');
    expect(NOTICES).toContain("const RFQ_CREATE = 'administrationRfq.create';");
    // The `.cancel` holders', until P3.8 (P3 plan §11): no notice names that key any more.
    expect(NOTICES).not.toContain('administrationPurchaseRequest.cancel');
    // One list of users: the service de-duplicates it, so a requester who holds the key hears once.
    expect(approved).toContain('to: { userIds: [String(doc.requesterUserId), ...procurement] }');
    expect(approved).toContain('.catch(() => undefined)');
  });

  it('the stuck notice goes to the override holders of the audience who can also open the request, pair A1 left out, keyed by its stop (PRQ-2 (b))', () => {
    const stuck = notice('sendStuck');
    // Who they are among an audience, and the key, are the shared notices' (`shared/notices.spec.ts`).
    // The owner's answer of 2026-11-29: the requester is left out, a decider of the round is not.
    expect(stuck).toContain('stuckReaders(audience, [VIEW, APPROVE], pairA1Of(doc))');
    expect(stuck).not.toContain('barredFrom');
    // The sweep's key (P2 plan §11.2): the template, the request, the first unsettled rung, the day.
    expect(stuck).toContain(
      'idempotencyKey: stopKey(AdministrationTemplates.PurchaseRequestStuck, doc, stop)',
    );
    // The sweep sends it as it is, so a failure fails its run; a decision, through the swallow.
    expect(stuck).not.toContain('.catch(');
    expect(notice('notifyStuck')).toContain('sendStuck(...args).catch(() => undefined)');
  });
});

describe('the cancel’s notice (P2 plan §11.1; P2.5)', () => {
  it('is seeded in-app and by email, as the request’s own course, interpolating the number alone', () => {
    expect(ensured('PurchaseRequestCancelled')).toEqual({
      variables: ['number', 'number'],
      declared: true,
      category: 'workflow',
      channels: true,
    });
  });

  it('goes to the approvers the cancel found waiting, by login, never to a key', () => {
    const cancelled = notice('notifyCancelled');
    expect(cancelled).toContain('to: { userIds: [...approvers] }');
    expect(cancelled).not.toMatch(/listUserIdsWithPermission|permission:/);
  });
});

describe('the RFQ’s notices (P3 plan §11; P3.8)', () => {
  it.each([
    ['RfqAwaitingAward', 'approval'],
    ['RfqBiddingDue', 'workflow'],
  ])(
    '%s is seeded in-app and by email, in its category, interpolating the number alone',
    (member, category) => {
      expect(ensured(member)).toEqual({
        variables: ['number', 'number'],
        declared: true,
        category,
        channels: true,
      });
    },
  );

  it('bidding closed goes to the holders of `.award` at organization scope who may open the RFQ, nobody else left out, swallowed', () => {
    const awaiting = notice('notifyAwaitingAward', RFQ_NOTICES);
    expect(awaiting).toContain(
      'to: { userIds: await centralHolders(AWARD, [VIEW], rfq.branchId) }',
    );
    expect(RFQ_NOTICES).toContain("const AWARD = 'administrationRfq.award';");
    expect(awaiting).toContain('.catch(() => undefined)');
  });

  it('the daily sweep’s goes to whoever issued the RFQ alone, under a key with no day in it, and is not swallowed', () => {
    const due = notice('sendBiddingDue', RFQ_NOTICES);
    expect(due).toContain('to: { userId: String(doc.issuedByUserId) }');
    expect(due).not.toMatch(/listUserIdsWithPermission|permission:/);
    expect(due).toContain(
      "idempotencyKey: [AdministrationTemplates.RfqBiddingDue, String(doc._id)].join(':')",
    );
    expect(due).not.toContain('.catch(');
  });
});

describe('the notices of an order, and of a request whose items were ordered (P4 plan §11.1; P4.8)', () => {
  it.each([
    ['PurchaseOrderAwaitingDecision', 'approval'],
    ['PurchaseOrderReminder', 'approval'],
    ['PurchaseOrderStuck', 'approval'],
    ['PurchaseOrderApproved', 'workflow'],
    ['PurchaseOrderRejected', 'workflow'],
    ['PurchaseOrderReturned', 'workflow'],
    ['PurchaseOrderCancelled', 'workflow'],
    ['RfqAwaitingOrder', 'workflow'],
    ['PurchaseRequestOrdered', 'workflow'],
    ['PurchaseRequestOrderCancelled', 'workflow'],
    ['PurchaseRequestRemainderCancelled', 'workflow'],
  ])(
    '%s is seeded in-app and by email, in its category, interpolating the number alone',
    (member, category) => {
      expect(ensured(member)).toEqual({
        variables: ['number', 'number'],
        declared: true,
        category,
        channels: true,
      });
    },
  );

  // Each send's audience and what it says are the specs' beside it; here, that no act is undone by one.
  it('the sweeps’ throw, for their run to fail and be retried; every act’s own is swallowed', () => {
    for (const name of ['sendReminder', 'sendStuck', 'sendDeliveryLate', 'sendDeliveryDueLate']) {
      expect(notice(name, ORDER_NOTICES), name).not.toContain('.catch(');
    }
    for (const name of [
      'notifyAwaitingDecision',
      'notifyStuck',
      'notifyApproved',
      'notifyRejected',
      'notifyReturned',
      'notifyCancelled',
    ]) {
      expect(notice(name, ORDER_NOTICES), name).toContain('.catch(() => undefined)');
    }
    expect(notice('notifyAwaitingOrder', RFQ_NOTICES)).toContain('.catch(() => undefined)');
  });
});

describe('the notices of a stock adjustment (P5 plan §11.1; P5.11a)', () => {
  // Word for word: the seed writes a template once and never again, so one shipped wrong stays wrong.
  it.each([
    [
      'StockAdjustmentAwaitingDecision',
      'approval',
      ['تسوية مخزنية بانتظار قرارك', 'التسوية المخزنية {{number}} بانتظار قرارك.'],
      [
        'Stock adjustment awaiting your decision',
        'Stock adjustment {{number}} is awaiting your decision.',
      ],
    ],
    [
      'StockAdjustmentReminder',
      'approval',
      ['تسوية مخزنية ما زالت بانتظار قرارك', 'التسوية المخزنية {{number}} ما زالت بانتظار قرارك.'],
      [
        'Stock adjustment still awaiting your decision',
        'Stock adjustment {{number}} is still awaiting your decision.',
      ],
    ],
    [
      'StockAdjustmentStuck',
      'approval',
      [
        'تسوية مخزنية لا يوجد من يبت فيها',
        'التسوية المخزنية {{number}} متوقفة، ولا يوجد الآن في مسار الموافقة عليها من يستطيع البت فيها.',
      ],
      [
        'Stock adjustment with nobody to decide it',
        'Stock adjustment {{number}} is waiting, and nobody on its approval chain can decide it now.',
      ],
    ],
    [
      'StockAdjustmentApproved',
      'workflow',
      ['تم اعتماد تسوية مخزنية', 'تم اعتماد التسوية المخزنية {{number}} وتحديث أرصدة المخزن.'],
      [
        'Stock adjustment approved',
        "Stock adjustment {{number}} was approved, and the warehouse's balances were updated.",
      ],
    ],
    [
      'StockAdjustmentRejected',
      'workflow',
      ['تم رفض تسوية مخزنية', 'تم رفض التسوية المخزنية {{number}}، ولم تتغير أرصدة المخزن.'],
      [
        'Stock adjustment rejected',
        "Stock adjustment {{number}} was rejected. The warehouse's balances did not change.",
      ],
    ],
    [
      'StockAdjustmentReturned',
      'workflow',
      ['أُعيدت تسوية مخزنية للتعديل', 'أُعيدت إليك التسوية المخزنية {{number}} لتعديلها.'],
      [
        'Stock adjustment returned for amendment',
        'Stock adjustment {{number}} was returned to you for amendment.',
      ],
    ],
    [
      'StockAdjustmentCancelled',
      'workflow',
      ['تم إلغاء تسوية مخزنية', 'تم إلغاء التسوية المخزنية {{number}} التي كانت بانتظار قرارك.'],
      [
        'Stock adjustment cancelled',
        'Stock adjustment {{number}}, which was awaiting your decision, was cancelled.',
      ],
    ],
  ])(
    '%s is seeded in-app and by email, in its category, interpolating the number alone, in the plan’s own words',
    (member, category, ar, en) => {
      expect(wordsOf(member)).toEqual({ ar, en });
      expect(ensured(member)).toEqual({
        variables: ['number', 'number'],
        declared: true,
        category,
        channels: true,
      });
    },
  );

  it('what waits on somebody goes to whom the engine named, what became of it to whoever wrote it, and none to a key', () => {
    for (const name of ['notifyAwaitingDecision', 'sendReminder', 'notifyCancelled']) {
      expect(notice(name, ADJUSTMENT_NOTICES), name).toContain('to: { userIds: [...approvers] }');
    }
    for (const name of ['notifyApproved', 'notifyRejected', 'notifyReturned']) {
      expect(notice(name, ADJUSTMENT_NOTICES), name).toContain('to: { userIds: writerOf(doc) }');
    }
    expect(ADJUSTMENT_NOTICES).not.toMatch(/listUserIdsWithPermission|permission:/);
  });

  it('the sweep’s two throw, for its run to fail and be retried; every act’s own is swallowed', () => {
    for (const name of ['sendReminder', 'sendStuck']) {
      expect(notice(name, ADJUSTMENT_NOTICES), name).not.toContain('.catch(');
    }
    for (const name of [
      'notifyAwaitingDecision',
      'notifyStuck',
      'notifyApproved',
      'notifyRejected',
      'notifyReturned',
      'notifyCancelled',
    ]) {
      expect(notice(name, ADJUSTMENT_NOTICES), name).toContain('.catch(() => undefined)');
    }
  });
});

describe('the notices of a material request (P6 plan §11.1; P6.2)', () => {
  // Word for word, as the adjustment's are.
  it.each([
    [
      'MaterialRequestAwaitingDecision',
      'approval',
      ['طلب صرف بانتظار قرارك', 'طلب الصرف {{number}} بانتظار قرارك.'],
      [
        'Material request awaiting your decision',
        'Material request {{number}} is awaiting your decision.',
      ],
    ],
    [
      'MaterialRequestReminder',
      'approval',
      ['طلب صرف ما زال بانتظار قرارك', 'طلب الصرف {{number}} ما زال بانتظار قرارك.'],
      [
        'Material request still awaiting your decision',
        'Material request {{number}} is still awaiting your decision.',
      ],
    ],
    [
      'MaterialRequestStuck',
      'approval',
      [
        'طلب صرف لا يوجد من يبت فيه',
        'طلب الصرف {{number}} متوقف، ولا يوجد الآن في سلسلة اعتماده من يستطيع البت فيه.',
      ],
      [
        'Material request with nobody to decide it',
        'Material request {{number}} is waiting, and nobody on its approval chain can decide it now.',
      ],
    ],
    [
      'MaterialRequestApproved',
      'workflow',
      ['تم اعتماد طلب صرف', 'تم اعتماد طلب الصرف {{number}}.'],
      ['Material request approved', 'Material request {{number}} was approved.'],
    ],
    [
      'MaterialRequestRejected',
      'workflow',
      ['تم رفض طلب صرف', 'تم رفض طلب الصرف {{number}}.'],
      ['Material request rejected', 'Material request {{number}} was rejected.'],
    ],
    [
      'MaterialRequestReturned',
      'workflow',
      ['أُعيد طلب صرف للتعديل', 'أُعيد إليك طلب الصرف {{number}} لتعديله.'],
      [
        'Material request returned for amendment',
        'Material request {{number}} was returned to you for amendment.',
      ],
    ],
    [
      'MaterialRequestCancelled',
      'workflow',
      ['تم إلغاء طلب صرف', 'تم إلغاء طلب الصرف {{number}} الذي كان بانتظار قرارك.'],
      [
        'Material request cancelled',
        'Material request {{number}}, which was awaiting your decision, was cancelled.',
      ],
    ],
    [
      'MaterialRequestUnissuedCancelled',
      'workflow',
      [
        'أُلغي ما لم يُصرف من طلبك',
        'أُلغيت من طلب الصرف {{number}} كميات لم تُصرف، وتعرض صفحته السبب.',
      ],
      [
        'What was not issued of your request was cancelled',
        'Quantities of material request {{number}} that had not been issued were cancelled. Its record shows the reason.',
      ],
    ],
    [
      // The keepers' (P6.3), who give out what was approved.
      'MaterialRequestReadyToIssue',
      'workflow',
      ['طلب صرف بانتظار الصرف', 'اعتُمد طلب الصرف {{number}}، وهو بانتظار الصرف من المخزن.'],
      [
        'Material request to issue',
        'Material request {{number}} was approved and is waiting to be issued from the warehouse.',
      ],
    ],
    [
      // Whoever asked, each time the store gives some of it out (P6.5a).
      'MaterialRequestIssued',
      'workflow',
      [
        'صُرفت بنود من طلبك',
        'صرف المخزن بنودًا من طلب الصرف {{number}}، وتعرض صفحته ما صُرف وما بقي.',
      ],
      [
        'Items of your request were issued',
        'The warehouse issued items of material request {{number}}. Its record shows what was issued and what is left.',
      ],
    ],
  ])(
    '%s is seeded in-app and by email, in its category, interpolating the number alone, in the plan’s own words',
    (member, category, ar, en) => {
      expect(wordsOf(member)).toEqual({ ar, en });
      expect(ensured(member)).toEqual({
        variables: ['number', 'number'],
        declared: true,
        category,
        channels: true,
      });
    },
  );
});

describe('the notices of an order’s deliveries (P5 plan §11.1; P5.11b)', () => {
  // Word for word, as the adjustment's are.
  it.each([
    [
      'PurchaseOrderGoodsReceived',
      [
        'إذن استلام على أمر شراء',
        'رُحِّل إذن استلام على أمر الشراء {{number}}، وتعرض صفحته ما وصل وما بقي توريده.',
      ],
      [
        'Goods receipt on a purchase order',
        'A goods receipt was posted on purchase order {{number}}. Its record shows what arrived and what is still to come.',
      ],
    ],
    [
      'PurchaseOrderGoodsReturned',
      ['مرتجع مشتريات على أمر شراء', 'رُحِّل مرتجع مشتريات على أمر الشراء {{number}}.'],
      [
        'Supplier return on a purchase order',
        'A supplier return was posted on purchase order {{number}}.',
      ],
    ],
    [
      'PurchaseOrderDeliveryLate',
      [
        'أمر شراء تأخر توريده',
        'انقضى موعد تسليم أمر الشراء {{number}} ولم يُسجَّل استلام كل ما فيه بعد.',
      ],
      [
        'Purchase order past its delivery date',
        'The delivery date of purchase order {{number}} has passed, and not all of it is recorded as received.',
      ],
    ],
    [
      'DeliveryDueLate',
      [
        'توريد تأخر وصوله إلى مخزنك',
        'انقضى موعد تسليم أمر الشراء {{number}}، وما زالت فيه بنود لم يُسجَّل استلامها في المخزن.',
      ],
      [
        'A delivery to your warehouse is late',
        'The delivery date of purchase order {{number}} has passed, and items on it are not recorded as received at the warehouse.',
      ],
    ],
    [
      'PurchaseRequestGoodsReceived',
      ['وصلت بنود من طلبك', 'استلم المخزن بنودًا من طلب الشراء {{number}}.'],
      [
        'Items of your request have arrived',
        'The warehouse received items of your request {{number}}.',
      ],
    ],
    [
      'PurchaseRequestDeliveryEnded',
      [
        'بنود من طلبك لن تصل',
        'لن تصل بنود من طلب الشراء {{number}}. إن كان الطلب مغلقًا لزمها طلب جديد، وإلا أمكن شراؤها من جديد.',
      ],
      [
        'Items of your request will not arrive',
        'Items of your request {{number}} will not arrive. If the request is closed they need a new one; otherwise they can be ordered again.',
      ],
    ],
  ])(
    '%s is seeded in-app and by email, as its document’s own course, in the plan’s words, interpolating the number alone',
    (member, ar, en) => {
      expect(ensured(member)).toEqual({
        variables: ['number', 'number'],
        declared: true,
        category: 'workflow',
        channels: true,
      });
      expect(wordsOf(member)).toEqual({ ar, en });
    },
  );

  it('a posting’s own is swallowed, for a receipt or a return that was rightly posted stands', () => {
    for (const [name, file] of [
      ['notifyBuyerReceived', RECEIPT_NOTICES],
      ['notifyBuyerReturned', RETURN_NOTICES],
    ] as const) {
      expect(notice(name, file), name).toContain('.catch(() => undefined)');
    }
  });
});
