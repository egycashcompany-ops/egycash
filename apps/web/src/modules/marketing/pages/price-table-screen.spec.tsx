// A price table's page, proven against what it renders (design §5.7, §10): the cells and what they were,
// the areas without a price, what is still missing, who may write, and what it says when the currencies
// do not answer or newer prices came into force.
import { describe, expect, it, vi } from 'vitest';
import {
  MARKETING_PRICE_MAX_UNITS,
  type MarketingContractDetailDto,
  type MarketingPriceTableDto,
} from '@ecms/contracts';
import { agreementKey, priceTableKey } from '../api/marketing-keys';
import { PriceRowDialog } from '../components/PriceRowDialog';
import { PriceUnitDialog } from '../components/PriceUnitDialog';
import { RebaseDialog } from '../components/RebaseDialog';
import {
  PRICES,
  ar,
  contractDetail,
  headings,
  oid,
  priceTable,
  priceWords,
  renderScreen,
  rowOf,
  text,
} from '../screen-fixtures';
import { PriceTablePage } from './PriceTablePage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const KEYS = ['marketingContract.view', 'marketingPrice.view', 'marketingPrice.edit'];
const P = 'marketing.prices';
const BASE = { ...PRICES, id: oid(50), effectiveFrom: '2026-01-01' };

const page = (
  over: Partial<MarketingPriceTableDto> = {},
  acts: MarketingContractDetailDto['acts'] = [],
): string => {
  const table = priceTable(over);
  return renderScreen({
    element: <PriceTablePage />,
    route: '/marketing/contracts/:id/prices/:tableId',
    path: `/marketing/contracts/${table.contract.id}/prices/${table.id}`,
    keys: KEYS,
    seed: [
      [priceTableKey(table.id), table],
      [agreementKey('contract', table.contract.id), contractDetail({ acts })],
    ],
  });
};

describe('a price table’s page', () => {
  it('has a row for each group of areas and a column for each unit', () => {
    const html = page();
    expect(headings(html)).toEqual(expect.arrayContaining(['ألف جنيه', 'مئة دولار']));
    const [areas = '', pounds = '', dollars = ''] = rowOf(html, 'داخل القاهرة، الجيزة').map(text);
    expect(areas).toContain(ar(`${P}.covers`, { areas: 'الهرم' }));
    expect(pounds).toContain('2');
    expect(pounds).toContain('الحد الأدنى 10 وحدات');
    expect(dollars).toContain('دولار');
    // One priced service: its column would say the same on every row.
    expect(headings(html)).not.toContain(ar(`${P}.row.service`));
    expect(html).toContain('data-unpriced-areas="1"');
    expect(html).toContain('الدلتا');
  });

  it('says beside a price what it was in the table it was copied from', () => {
    const [row] = PRICES.rows;
    if (row === undefined) throw new Error('no row');
    const raised = {
      ...row,
      lines: row.lines.map((line) => (line.unitKey === 'egp' ? { ...line, price: 3 } : line)),
    };
    const html = page({ base: BASE, rows: [raised] });
    expect(html.split('data-price-was').length - 1).toBe(1);
    expect(page({ base: BASE })).not.toContain('data-price-was');
    expect(page({ base: BASE, rows: [] })).toContain(
      ar(`${P}.removed`, { names: 'داخل القاهرة، الجيزة' }),
    );
    expect(page({ base: BASE, rows: [row, { ...row, key: 'b' }] })).toContain(ar(`${P}.new`));
  });

  it('is written by who the server says may, and sent by who its document lets', () => {
    const add = ar(`${P}.unit.add`);
    const send = ar('marketing.agreements.acts.submit');
    expect(page()).toContain(add);
    expect(page()).not.toContain(`${send}<`);
    expect(page({}, ['submit'])).toContain(`${send}<`);
    const read = page({ mayEdit: false, status: 'active' });
    expect(read).not.toContain(add);
    expect(read).not.toContain(ar(`${P}.save`));
    expect(read).not.toContain(`${ar('common.edit')} —`);
  });

  it('names what is missing before it may be sent, and nothing on a table that is only read', () => {
    expect(page({ units: [], rows: [] })).toContain('data-price-problem="serviceUnpriced"');
    expect(page()).not.toContain('data-price-problem');
    expect(page({ units: [], rows: [], mayEdit: false })).not.toContain('data-price-problem');
  });

  it('is read and not written while the currencies do not answer', () => {
    const html = page({ currencies: null });
    expect(html).toContain(ar(`${P}.currenciesFailed`));
    expect(html).not.toContain(ar(`${P}.unit.add`));
    expect(html).toContain(ar(`${P}.unknownCurrency`));
  });

  it('says that newer prices came into force, and that later ones start', () => {
    expect(page({ outdated: true })).toContain('data-price-outdated');
    expect(page({ outdated: true })).toContain(ar(`${P}.outdated`));
    // Nobody can copy them again while it waits on its approval.
    const sent = page({ outdated: true, mayEdit: false, status: 'underApproval' });
    expect(sent).toContain(ar(`${P}.outdatedSent`));
    expect(sent).not.toContain(ar(`${P}.outdated`));
    const later = { id: oid(53), effectiveFrom: '2027-07-01', annexNo: 2 };
    expect(page({ laterTable: later })).toContain(ar('marketing.annexes.numbered', { no: '2' }));
  });

  it('says which service a row was priced for, whatever left the contract since', () => {
    const [row] = PRICES.rows;
    if (row === undefined) throw new Error('no row');
    // The rows name one service alone, and the table they were copied from another.
    const base = { ...BASE, rows: [{ ...row, serviceId: oid(98) }] };
    const html = page({ base });
    expect(headings(html)).toContain(ar(`${P}.row.service`));
    expect(html).toContain(ar(`${P}.was`, { value: ar(`${P}.serviceNotInContract`) }));
    expect(headings(page({ base: BASE }))).not.toContain(ar(`${P}.row.service`));
  });

  it('says why nothing more can be added to a full list', () => {
    const [unit] = PRICES.units;
    if (unit === undefined) throw new Error('no unit');
    const units = Array.from({ length: MARKETING_PRICE_MAX_UNITS }, (_, at) => ({
      ...unit,
      key: `u${at}`,
    }));
    const full = ar(`${P}.unit.full`, { max: String(MARKETING_PRICE_MAX_UNITS) });
    expect(page({ units })).toContain(full);
    expect(page({ units, mayEdit: false })).not.toContain(full);
    expect(page()).not.toContain(full);
  });

  it('copies prices again on an annex alone: a contract has nothing to copy from', () => {
    const again = ar(`${P}.rebase.action`);
    expect(page()).not.toContain(again);
    const annex = { id: oid(61), no: 1, kind: 'renewal' as const, subject: 'تجديد' };
    expect(page({ annex })).toContain(again);
  });
});

describe('the dialogs', () => {
  const words = priceWords();
  const dialog = (element: JSX.Element): string =>
    renderScreen({ element, route: '/', path: '/', keys: KEYS });

  it('a unit: a new one asks how it counts, and one of cartons asks for no currency', () => {
    const { currencies } = words;
    const unit = (of: Parameters<typeof PriceUnitDialog>[0]['unit']): string =>
      dialog(
        <PriceUnitDialog
          open
          onClose={() => undefined}
          unit={of}
          currencies={currencies ?? []}
          onSave={() => undefined}
        />,
      );
    expect(unit(null)).toContain(ar(`${P}.unit.currency`));
    const box = { key: 'b', name: 'س', measure: 'cartons' as const, size: 1, roundUp: true };
    expect(unit(box)).not.toContain(ar(`${P}.unit.currency`));
  });

  it('a row: areas on both sides, and every unit with its way of charging', () => {
    const [row = null] = PRICES.rows;
    const html = dialog(
      <PriceRowDialog
        open
        onClose={() => undefined}
        row={row}
        units={PRICES.units}
        services={priceTable().services}
        words={words}
        onSave={() => undefined}
      />,
    );
    // A choice of service only where there is one, and every box says which unit's it is.
    expect(html).not.toContain(ar(`${P}.row.service`));
    expect(html).toContain(`aria-label="${ar(`${P}.row.price`)} (مئة دولار)"`);
    for (const shown of ['ألف جنيه', 'مئة دولار', ar(`${P}.row.from`), ar(`${P}.row.bothWays`)]) {
      expect(html, shown).toContain(shown);
    }
  });

  it('a row whose service left the contract: asks for another, though there is one alone', () => {
    const [row] = PRICES.rows;
    if (row === undefined) throw new Error('no row');
    const html = dialog(
      <PriceRowDialog
        open
        onClose={() => undefined}
        row={{ ...row, serviceId: oid(99) }}
        units={PRICES.units}
        services={priceTable().services}
        words={words}
        onSave={() => undefined}
      />,
    );
    expect(html).toContain(ar(`${P}.row.service`));
    expect(html).toContain(ar('common.select'));
  });

  it('a renewal’s prices copied again: opens with the raise of its contract', () => {
    const annex = { id: oid(61), no: 1, kind: 'renewal' as const, subject: 'تجديد' };
    const again = (raiseOf: number | null): string =>
      dialog(
        <RebaseDialog
          open
          onClose={() => undefined}
          table={priceTable({ annex })}
          raiseOf={raiseOf}
          onDone={() => undefined}
        />,
      );
    expect(again(750)).toContain('value="7.5"');
    expect(again(null)).not.toContain('value="7.5"');
  });
});
