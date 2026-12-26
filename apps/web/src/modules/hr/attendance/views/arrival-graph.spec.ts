import { describe, expect, it } from 'vitest';
import { arrivalAxis, arrivalsOf, arrivalWave } from './arrival-graph';

const NINE = 9 * 60;

describe('the arrivals graph', () => {
  it('draws nothing when nobody has come', () => {
    expect(arrivalAxis([], NINE)).toBeNull();
  });

  it('stands every person in exactly one column', () => {
    const slots = [
      { slot: 480, count: 3, late: 0, lateDone: 0 },
      { slot: 535, count: 7, late: 0, lateDone: 0 },
      { slot: 560, count: 4, late: 4, lateDone: 0 },
      { slot: 700, count: 1, late: 1, lateDone: 0 },
    ];
    const axis = arrivalAxis(slots, NINE);
    const sum = (key: 'onTime' | 'late'): number =>
      axis?.columns.reduce((all, one) => all + one[key], 0) ?? 0;
    expect([sum('onTime'), sum('late')]).toEqual([10, 5]);
  });

  it('marks where people of other hours start, with whose hours they are', () => {
    const security = { name: { ar: 'الأمن', en: 'Security' }, branches: null };
    const slots = [
      { slot: 520, count: 3, late: 0, lateDone: 0 },
      { slot: 1300, count: 2, late: 0, lateDone: 0 },
      { slot: 1320, count: 1, late: 1, lateDone: 0 },
    ];
    const axis = arrivalAxis(slots, NINE, slots, [
      { at: NINE, departments: [] },
      { at: 550, departments: [security] },
      { at: 1000, departments: [] },
      { at: 1320, departments: [] },
    ]);
    const starts = axis?.times.filter((one) => one.start !== null);
    // Most people's needs no name, and an hour nobody came near is not on the graph.
    expect(starts?.map((one) => [one.at, one.start])).toEqual([
      [NINE, []],
      [550, [security]],
      [1320, []],
    ]);
    // Ten minutes after the first, so its words go a line lower.
    expect(starts?.map((one) => one.low)).toEqual([false, true, false]);
  });

  it('widens the columns for a long day, so they can still be pressed', () => {
    const narrow = arrivalAxis([{ slot: 500, count: 1, late: 0, lateDone: 0 }], NINE);
    const wide = arrivalAxis(
      [
        { slot: 0, count: 1, late: 0, lateDone: 0 },
        { slot: 1435, count: 1, late: 1, lateDone: 0 },
      ],
      NINE,
    );
    expect(narrow?.columns[0]).toMatchObject({ from: 500, to: 505 });
    expect(wide?.columns.length).toBeLessThanOrEqual(40);
    expect(wide?.columns.at(-1)).toMatchObject({ to: 1440, late: 1 });
  });

  it('cuts out the empty hours between the morning and the night shift', () => {
    const slots = [
      { slot: 530, count: 5, late: 0, lateDone: 0 },
      { slot: 1315, count: 2, late: 0, lateDone: 0 },
    ];
    const axis = arrivalAxis(slots, NINE);
    expect(axis?.columns.filter((one) => one.afterGap).map((one) => one.from)).toEqual([1315]);
    expect(axis?.columns[0]).toMatchObject({ from: 510, to: 515 });
    expect(axis?.times.map((one) => one.at)).toEqual([510, 540, 570, 1320]);
  });

  it('writes only as many times as there is room for, on a day people came all through', () => {
    const allDay = Array.from({ length: 22 }, (_, i) => ({
      slot: 180 + i * 60,
      count: 5,
      late: 0,
      lateDone: 0,
    }));
    for (const slots of [allDay, allDay.slice(0, 9), allDay.slice(3, 6)]) {
      const times = arrivalAxis(slots, null)?.times ?? [];
      const nearest = (of: typeof times): number =>
        Math.min(...of.slice(1).map((one, i) => one.along - (of[i]?.along ?? 0)));
      expect(times.length).toBeGreaterThan(3);
      expect(nearest(times)).toBeGreaterThanOrEqual(0.085);
      const onPhone = times.filter((one) => !one.minor);
      expect(onPhone.length).toBeGreaterThan(1);
      expect(nearest(onPhone)).toBeGreaterThanOrEqual(0.24);
    }
  });

  it('stands a few arrivals inside a stretch of the day, not across the whole graph', () => {
    const axis = arrivalAxis([{ slot: 595, count: 2, late: 0, lateDone: 0 }], null);
    const came = axis?.columns.filter((one) => one.onTime > 0);
    expect(came).toHaveLength(1);
    expect(axis?.columns.length).toBeGreaterThanOrEqual(8);
    expect(came?.[0]?.along).toBeGreaterThan(0.3);
    expect(came?.[0]?.along).toBeLessThan(0.7);
  });

  it('keeps the hours where they are when only the late are drawn', () => {
    const everybody = [
      { slot: 480, count: 3, late: 0, lateDone: 0 },
      { slot: 560, count: 7, late: 4, lateDone: 2 },
    ];
    const late = arrivalsOf(everybody, 'late');
    expect(late).toEqual([{ slot: 560, count: 4, late: 4, lateDone: 0 }]);
    expect(arrivalsOf(everybody, 'onTime')).toEqual([
      { slot: 480, count: 3, late: 0, lateDone: 0 },
      { slot: 560, count: 1, late: 0, lateDone: 0 },
    ]);
    expect(arrivalsOf(everybody, 'lateDone')).toEqual([
      { slot: 560, count: 2, late: 0, lateDone: 2 },
    ]);
    const all = arrivalAxis(everybody, NINE);
    const some = arrivalAxis(late, NINE, everybody);
    expect(some?.times).toEqual(all?.times);
    expect(some?.columns.map((one) => one.from)).toEqual(all?.columns.map((one) => one.from));
  });

  it('marks the start of work only where there is one', () => {
    const slots = [{ slot: 510, count: 1, late: 0, lateDone: 0 }];
    const start = arrivalAxis(slots, NINE)?.times.find((one) => one.start !== null);
    expect(start?.along).toBeCloseTo(30 / 65);
    expect(arrivalAxis(slots, null)?.times.some((one) => one.start !== null)).toBe(false);
  });
});

describe('the wave', () => {
  const waveOf = (slots: Parameters<typeof arrivalAxis>[0]) => {
    const axis = arrivalAxis(slots, NINE);
    if (axis === null) throw new Error('nobody came');
    return { axis, wave: arrivalWave(axis) };
  };

  it('stands at the true count of every column', () => {
    const { axis, wave } = waveOf([
      { slot: 520, count: 2, late: 0, lateDone: 0 },
      { slot: 535, count: 8, late: 0, lateDone: 0 },
      { slot: 560, count: 1, late: 1, lateDone: 0 },
    ]);
    const heightOf = (from: number): number =>
      wave.heights[axis.columns.findIndex((one) => one.from === from)] ?? NaN;
    expect(heightOf(520) / heightOf(535)).toBeCloseTo(2 / 8);
    expect(heightOf(525)).toBe(0);
    // The scale is the same one: its «8» is as high as the column of eight.
    expect(wave.scale.map((one) => one.count)).toEqual([2, 4, 6, 8]);
    expect(wave.scale.at(-1)?.height).toBeCloseTo(heightOf(535));
  });

  it('keeps the two lines together until somebody is late', () => {
    const onTime = waveOf([{ slot: 535, count: 9, late: 0, lateDone: 0 }]).wave;
    expect(onTime.allLine).toBe(onTime.onTimeLine);
    const late = waveOf([{ slot: 560, count: 9, late: 4, lateDone: 0 }]).wave;
    expect(late.doneLine).toBe(late.onTimeLine);
    expect(late.allLine).not.toBe(late.onTimeLine);
    const done = waveOf([{ slot: 560, count: 9, late: 0, lateDone: 4 }]).wave;
    expect(done.allLine).toBe(done.doneLine);
    expect(done.doneLine).not.toBe(done.onTimeLine);
  });
});
