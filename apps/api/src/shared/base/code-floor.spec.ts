// The floor of a master code's counter, read back from the pipeline's answer. The pipeline itself is
// run against a database by each module that numbers its rows (Administrative Affairs' items and
// suppliers, Marketing's clients).
import { describe, expect, it } from 'vitest';
import { codeFloorFrom, highestCodePipeline } from './code-floor';

const parse = (code: string): number | null => {
  const match = /^CL-(\d+)$/u.exec(code);
  return match === null ? null : Number(match[1]);
};

const pattern = (): RegExp => {
  const [match] = highestCodePipeline('CL', 5) as [{ $match: { code: { $regex: string } } }];
  return new RegExp(match.$match.code.$regex);
};

describe('the codes the floor is read from', () => {
  it('takes the formatter’s spelling at any width, and nothing wider that starts with 0', () => {
    expect(['CL-00001', 'CL-99999', 'CL-100000'].every((code) => pattern().test(code))).toBe(true);
    expect(
      ['CL-1', 'CL-000042', 'XCL-00001', 'CL-00001x', 'SUP-00001'].some((code) =>
        pattern().test(code),
      ),
    ).toBe(false);
  });
});

describe('codeFloorFrom', () => {
  it('is the highest code’s number', () => {
    expect(codeFloorFrom([{ top: 'CL-00042' }], parse)).toBe(42);
  });

  it('is 0 with no code, or with one the module does not write', () => {
    expect(codeFloorFrom([], parse)).toBe(0);
    expect(codeFloorFrom([{}], parse)).toBe(0);
    expect(codeFloorFrom([{ top: 'XX-00042' }], parse)).toBe(0);
  });
});
