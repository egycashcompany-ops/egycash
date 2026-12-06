// The company ID card's front, drawn without a browser: what the card prints about its signature.
//
// The owner's choice («التوقيع يتحفظ محمي»): the public artwork is unsigned, the signature is a
// private picture drawn onto the card only when a session holding the print grant hands it over,
// and the signer's name and title come from HR's settings — the code carries no signer at all.
// A recording 2D context stands in for the canvas, so the claims are about the calls the card makes.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as render from './card-render';
import {
  CARD_H,
  CARD_W,
  PAGE_H_PT,
  SIGNATURE_BOX_PT,
  drawFront,
  type IdCardFace,
} from './card-render';

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC_ID_CARD = join(HERE, '..', '..', '..', '..', '..', '..', 'public', 'id-card');
const K = CARD_W / 252;

interface Call {
  name: string;
  args: unknown[];
  composite: string;
}

/** A canvas whose 2D context records every call, with the blend in force when it was made. */
const recordingCanvas = (): { canvas: HTMLCanvasElement; calls: Call[] } => {
  const calls: Call[] = [];
  const state: Record<string, unknown> = { globalCompositeOperation: 'source-over' };
  const stack: unknown[] = [];
  const ctx = new Proxy(state, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      if (prop === 'measureText') {
        return (text: string) => ({ width: text.length * 10 });
      }
      return (...args: unknown[]) => {
        if (prop === 'save') stack.push(target.globalCompositeOperation);
        if (prop === 'restore') target.globalCompositeOperation = stack.pop() ?? 'source-over';
        calls.push({ name: prop, args, composite: String(target.globalCompositeOperation) });
      };
    },
    set(target, prop: string, value: unknown) {
      target[prop] = value;
      return true;
    },
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
  return { canvas, calls };
};

const picture = (width: number, height: number): HTMLImageElement =>
  ({ width, height }) as unknown as HTMLImageElement;

const FACE: IdCardFace = {
  name: 'موظف الكارنيه التجريبي',
  job: 'محاسب',
  number: '0015',
  code: '9900015',
  nationalId: '29001010100001',
  signerName: 'موقّع تجريبي',
  signerTitle: 'مدير تجريبي',
};

const drawnWith = (calls: Call[], image: HTMLImageElement): Call[] =>
  calls.filter((call) => call.name === 'drawImage' && call.args[0] === image);

/** Where a `drawImage(image, x, y, w, h)` put the picture. */
const rectOf = (call: Call | undefined): { dx: number; dy: number; dw: number; dh: number } => {
  const [, dx, dy, dw, dh] = (call?.args ?? []) as [unknown, number, number, number, number];
  return { dx, dy, dw, dh };
};

const texts = (calls: Call[]): string[] =>
  calls.filter((call) => call.name === 'fillText').map((call) => String(call.args[0]));

describe('the ID card artwork', () => {
  it('is the unsigned template, under its own name — the signed one is gone', () => {
    const source = readFileSync(join(HERE, 'card-render.ts'), 'utf8');
    expect(source).toContain("'/id-card/card-front-unsigned-template.png'");
    expect(source).not.toContain('card-front-template.png');
    expect(existsSync(join(PUBLIC_ID_CARD, 'card-front-unsigned-template.png'))).toBe(true);
    expect(existsSync(join(PUBLIC_ID_CARD, 'card-front-template.png'))).toBe(false);
  });

  it('carries no signer in the code', () => {
    expect('DEFAULT_SIGNER' in render).toBe(false);
  });
});

describe('drawFront and the signature', () => {
  it('draws no signature when none is given — the card prints unsigned', () => {
    const { canvas, calls } = recordingCanvas();
    const art = picture(1065, 675);
    drawFront(canvas, art, FACE, null);
    expect(drawnWith(calls, art)).toHaveLength(1);
    expect(calls.filter((call) => call.name === 'drawImage')).toHaveLength(1);
  });

  it('draws the given signature once, whole and centred inside its box, multiplied onto the art', () => {
    const { canvas, calls } = recordingCanvas();
    const signature = picture(400, 100);
    drawFront(canvas, picture(1065, 675), FACE, null, signature);

    const drawn = drawnWith(calls, signature);
    expect(drawn).toHaveLength(1);
    const { dx, dy, dw, dh } = rectOf(drawn[0]);
    const left = SIGNATURE_BOX_PT.left * K;
    const top = (PAGE_H_PT - SIGNATURE_BOX_PT.bottom - SIGNATURE_BOX_PT.height) * K;
    const right = left + SIGNATURE_BOX_PT.width * K;
    const bottom = top + SIGNATURE_BOX_PT.height * K;
    expect(dx).toBeGreaterThanOrEqual(left - 0.001);
    expect(dy).toBeGreaterThanOrEqual(top - 0.001);
    expect(dx + dw).toBeLessThanOrEqual(right + 0.001);
    expect(dy + dh).toBeLessThanOrEqual(bottom + 0.001);
    // Never stretched: the picture keeps its own proportions.
    expect(dw / dh).toBeCloseTo(4, 6);
    // Centred in the box.
    expect(dx - left).toBeCloseTo(right - (dx + dw), 6);
    expect(dy - top).toBeCloseTo(bottom - (dy + dh), 6);
    expect(drawn[0]?.composite).toBe('multiply');
  });

  it('leaves the blend as it found it, so nothing drawn after the signature is multiplied', () => {
    const { canvas, calls } = recordingCanvas();
    drawFront(canvas, picture(1065, 675), FACE, null, picture(300, 300));
    const after = calls.slice(calls.findIndex((call) => call.composite === 'multiply') + 1);
    expect(
      after.filter((call) => call.name === 'fillText').every((c) => c.composite !== 'multiply'),
    ).toBe(true);
  });

  it('stays inside the card for a very tall or very wide picture', () => {
    for (const signature of [picture(10, 2000), picture(5000, 10)]) {
      const { canvas, calls } = recordingCanvas();
      drawFront(canvas, picture(1065, 675), FACE, null, signature);
      const { dx, dy, dw, dh } = rectOf(drawnWith(calls, signature)[0]);
      expect(dx).toBeGreaterThanOrEqual(0);
      expect(dy).toBeGreaterThanOrEqual(0);
      expect(dx + dw).toBeLessThanOrEqual(CARD_W);
      expect(dy + dh).toBeLessThanOrEqual(CARD_H);
    }
  });
});

describe('drawFront and the signer', () => {
  it('prints the signer HR keeps under the signature', () => {
    const { canvas, calls } = recordingCanvas();
    drawFront(canvas, picture(1065, 675), FACE, null);
    expect(texts(calls)).toEqual(expect.arrayContaining([FACE.signerName, FACE.signerTitle]));
  });

  it('prints no signer line when none is set', () => {
    const { canvas, calls } = recordingCanvas();
    drawFront(canvas, picture(1065, 675), { ...FACE, signerName: '', signerTitle: '' }, null);
    expect(texts(calls)).not.toContain('');
  });
});
