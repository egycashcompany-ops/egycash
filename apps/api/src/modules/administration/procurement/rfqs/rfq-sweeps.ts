// The daily sweep of the RFQs whose bidding should have been closed (P3 plan §11; P3.8; OD-61 A): the
// module's scheduled task `administration.rfqBiddingDue`, declared in the manifest. Whoever issued an
// RFQ is reminded once, the morning after its response day, while its bidding is still open. Once,
// and not every morning: an RFQ may be left open past its time on purpose, for a late offer.
//
// IT ONLY NOTIFIES, as the purchase requests' sweep does: no RFQ is written and no audit row
// recorded. The notice's idempotency key names the RFQ and no day, so a rerun, a retry of a failed
// run or the run of any later morning sends nothing again, and a morning no run took place is made
// good by the next one. Of two runs at once one writes the notice; the other is refused by the
// notifications' unique index, fails, and finds it written when it is retried.
//
// IT IS JUDGED TWICE. Its pages are read ahead of their sends, and the notice says that bidding is
// still open, so an RFQ found due is read once more just before it: closed, cancelled or awarded
// since, it tells nobody.
import { RFQ_TAKES_QUOTATIONS } from '@ecms/contracts';
import { cairoYmd } from '../../shared/cairo-day';
import { runDailySweep } from '../../shared/daily-sweep';
import { sendBiddingDue } from './rfq-notices';
import type { AdministrationRfqDoc } from './rfq.model';
import { ISSUED_RFQ_PAGE, administrationRfqRepository as repository } from './rfq.repository';

/**
 * Whether the RFQ's response day is over on the Cairo day `today` ('YYYY-MM-DD'), whatever the hour:
 * not on the day itself, though its time has passed, but from the morning after.
 */
export const responseDayOver = (
  rfq: Pick<AdministrationRfqDoc, 'responseDueAt'>,
  today: string,
): boolean => rfq.responseDueAt !== null && cairoYmd(rfq.responseDueAt) < today;

/** What one RFQ's sweep did: `due`, its issuer told now or by an earlier run, or why nobody was. */
type Swept = 'due' | 'notDue' | 'movedOn';

class RfqSweeps {
  /** One run over every issued RFQ, at `now`: one instant, so one Cairo day for the whole run. */
  async run(now: Date = new Date()): Promise<void> {
    const today = cairoYmd(now);
    await runDailySweep<AdministrationRfqDoc, Swept>({
      name: 'the RFQ sweep',
      noun: 'RFQ',
      idField: 'rfqId',
      counts: { due: 0, notDue: 0, movedOn: 0 },
      pageSize: ISSUED_RFQ_PAGE,
      pageAfter: (lastId) => repository.issuedAfter(lastId),
      sweep: (doc) => this.sweep(doc, today),
    });
  }

  private async sweep(doc: AdministrationRfqDoc, today: string): Promise<Swept> {
    if (!responseDayOver(doc, today)) return 'notDue';
    const current = await repository.findById(String(doc._id));
    if (current === null || !RFQ_TAKES_QUOTATIONS[current.status]) return 'movedOn';
    await sendBiddingDue(current);
    return 'due';
  }
}

export const rfqSweeps = new RfqSweeps();
