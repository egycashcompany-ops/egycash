// The attendance areas' geometry, pinned case by case: inside or outside, how far outside, the
// box a map fits, the «lat, lng» a person types, and what a drawn shape may be saved as.
import { describe, expect, it } from 'vitest';
import {
  ATTENDANCE_AREA_MAX_POINTS,
  ATTENDANCE_AREA_MAX_RADIUS_M,
  ATTENDANCE_AREA_MIN_RADIUS_M,
  type AttendanceAreaDto,
  type GeoPoint,
} from '@ecms/contracts';
import {
  addPoint,
  areaBounds,
  areaDateTimeText,
  areaNumberText,
  circleToPolygon,
  coordinatesText,
  createAreaBody,
  distanceToAreaMeters,
  draftGeometry,
  draftIsDirty,
  draftIssues,
  draftOfArea,
  drawingWouldCross,
  edgeMidpoints,
  geometryIssues,
  haversineMeters,
  insertPoint,
  insideArea,
  isolate,
  movePoint,
  nearestArea,
  newAreaDraft,
  parseCoordinates,
  removePoint,
  sortAreas,
  unionBounds,
  updateAreaBody,
  type AreaDraft,
  type AreaGeometry,
} from './area-geometry';

// A square of about 111 m × 96 m in Cairo (0.001° of latitude ≈ 111 m; of longitude ≈ 96 m here).
const SQUARE: GeoPoint[] = [
  { lat: 30.044, lng: 31.235 },
  { lat: 30.044, lng: 31.236 },
  { lat: 30.045, lng: 31.236 },
  { lat: 30.045, lng: 31.235 },
];
const POLYGON: AreaGeometry = {
  shape: 'polygon',
  points: SQUARE,
  center: null,
  radiusMeters: null,
};
const CENTRE: GeoPoint = { lat: 30.0444, lng: 31.2357 };
const CIRCLE: AreaGeometry = { shape: 'circle', points: [], center: CENTRE, radiusMeters: 100 };

const area = (over: Partial<AttendanceAreaDto> = {}): AttendanceAreaDto => ({
  id: 'a1',
  name: 'Head office',
  shape: 'polygon',
  points: SQUARE,
  center: null,
  radiusMeters: null,
  isActive: true,
  note: null,
  punchesLast30Days: 12,
  updatedAt: '2026-11-29T08:00:00.000Z',
  updatedByName: 'HR',
  ...over,
});

describe('haversineMeters', () => {
  it('is zero for one point and about 111 km per degree of latitude', () => {
    expect(haversineMeters(CENTRE, CENTRE)).toBe(0);
    const d = haversineMeters({ lat: 30, lng: 31 }, { lat: 31, lng: 31 });
    expect(d).toBeGreaterThan(111_000);
    expect(d).toBeLessThan(111_400);
  });
});

describe('insideArea', () => {
  it('a polygon contains its middle and its boundary, not a point beyond it', () => {
    expect(insideArea({ lat: 30.0445, lng: 31.2355 }, POLYGON)).toBe(true);
    expect(insideArea({ lat: 30.044, lng: 31.2355 }, POLYGON)).toBe(true);
    expect(insideArea({ lat: 30.0455, lng: 31.2355 }, POLYGON)).toBe(false);
  });

  it('a circle contains what lies within its radius on the ground', () => {
    // 0.0008° of latitude ≈ 89 m.
    expect(insideArea({ lat: CENTRE.lat + 0.0008, lng: CENTRE.lng }, CIRCLE)).toBe(true);
    // 0.001° ≈ 111 m.
    expect(insideArea({ lat: CENTRE.lat + 0.001, lng: CENTRE.lng }, CIRCLE)).toBe(false);
  });

  it('a shape missing what it needs contains nothing', () => {
    expect(insideArea(CENTRE, { ...CIRCLE, center: null })).toBe(false);
    expect(insideArea(CENTRE, { ...CIRCLE, radiusMeters: null })).toBe(false);
    expect(insideArea(CENTRE, { ...POLYGON, points: SQUARE.slice(0, 2) })).toBe(false);
  });
});

describe('distanceToAreaMeters', () => {
  it('is 0 inside', () => {
    expect(distanceToAreaMeters({ lat: 30.0445, lng: 31.2355 }, POLYGON)).toBe(0);
    expect(distanceToAreaMeters(CENTRE, CIRCLE)).toBe(0);
  });

  it('is the distance to the nearest edge of an outline', () => {
    // 0.0005° north of the top edge ≈ 55.6 m.
    const d = distanceToAreaMeters({ lat: 30.0455, lng: 31.2355 }, POLYGON);
    expect(d).toBeGreaterThan(54);
    expect(d).toBeLessThan(57);
  });

  it('is the distance to the nearest corner when the point is off a corner', () => {
    const p = { lat: 30.0455, lng: 31.2365 };
    const corner = haversineMeters(p, { lat: 30.045, lng: 31.236 });
    expect(distanceToAreaMeters(p, POLYGON)).toBeCloseTo(corner, 0);
  });

  it('is the distance to the rim of a circle', () => {
    // ≈ 222 m from the centre, so ≈ 122 m from the rim.
    const d = distanceToAreaMeters({ lat: CENTRE.lat + 0.002, lng: CENTRE.lng }, CIRCLE);
    expect(d).toBeGreaterThan(120);
    expect(d).toBeLessThan(124);
  });

  it('is Infinity with nothing to measure to', () => {
    expect(distanceToAreaMeters(CENTRE, { ...CIRCLE, center: null })).toBe(Infinity);
    expect(distanceToAreaMeters(CENTRE, { ...POLYGON, points: [] })).toBe(Infinity);
  });

  it('measures to the one point, or the one segment, of an unfinished outline', () => {
    const one = { ...POLYGON, points: [SQUARE[0] as GeoPoint] };
    expect(distanceToAreaMeters(CENTRE, one)).toBeCloseTo(
      haversineMeters(CENTRE, SQUARE[0] as GeoPoint),
      6,
    );
    const two = { ...POLYGON, points: SQUARE.slice(0, 2) };
    expect(distanceToAreaMeters({ lat: 30.0441, lng: 31.2355 }, two)).toBeLessThan(12);
  });
});

describe('nearestArea', () => {
  it('names the closest area with a shape, and 0 for one the point is inside', () => {
    const far = { ...CIRCLE, center: { lat: 30.1, lng: 31.3 } };
    expect(nearestArea({ lat: 30.0445, lng: 31.2355 }, [far, POLYGON])?.distanceMeters).toBe(0);
    expect(nearestArea(CENTRE, [{ ...CIRCLE, center: null }])).toBeNull();
  });
});

describe('areaBounds', () => {
  it('boxes an outline by its points', () => {
    expect(areaBounds(POLYGON)).toEqual({
      south: 30.044,
      north: 30.045,
      west: 31.235,
      east: 31.236,
    });
  });

  it('boxes a circle by its radius on the ground, wider in longitude', () => {
    const box = areaBounds(CIRCLE);
    expect(box).not.toBeNull();
    if (box === null) return;
    const north = haversineMeters(CENTRE, { lat: box.north, lng: CENTRE.lng });
    const east = haversineMeters(CENTRE, { lat: CENTRE.lat, lng: box.east });
    expect(north).toBeCloseTo(100, 0);
    expect(east).toBeCloseTo(100, 0);
    expect(box.east - CENTRE.lng).toBeGreaterThan(box.north - CENTRE.lat);
  });

  it('is null with nothing to box, and the union skips those', () => {
    expect(areaBounds({ ...CIRCLE, center: null })).toBeNull();
    expect(areaBounds({ ...POLYGON, points: [] })).toBeNull();
    expect(unionBounds([null, null])).toBeNull();
    const union = unionBounds([
      areaBounds(POLYGON),
      null,
      { south: 29, north: 29.5, west: 31.5, east: 32 },
    ]);
    expect(union).toEqual({ south: 29, north: 30.045, west: 31.235, east: 32 });
  });
});

describe('circleToPolygon', () => {
  it('rings the centre at the radius', () => {
    const ring = circleToPolygon(CENTRE, 250, 16);
    expect(ring).toHaveLength(16);
    for (const p of ring) expect(haversineMeters(CENTRE, p)).toBeCloseTo(250, -0.5);
    // The ring and the circle agree about a point well inside, and one well outside.
    const asPolygon: AreaGeometry = {
      shape: 'polygon',
      points: ring,
      center: null,
      radiusMeters: null,
    };
    expect(insideArea({ lat: CENTRE.lat + 0.001, lng: CENTRE.lng }, asPolygon)).toBe(true);
    expect(insideArea({ lat: CENTRE.lat + 0.003, lng: CENTRE.lng }, asPolygon)).toBe(false);
  });
});

describe('parseCoordinates', () => {
  it('reads «lat, lng» the way a maps app copies it', () => {
    expect(parseCoordinates('30.0444, 31.2357')).toEqual({ lat: 30.0444, lng: 31.2357 });
    expect(parseCoordinates('30.0444,31.2357')).toEqual({ lat: 30.0444, lng: 31.2357 });
    expect(parseCoordinates('  30.0444   31.2357 ')).toEqual({ lat: 30.0444, lng: 31.2357 });
    expect(parseCoordinates('(30.0444, 31.2357)')).toEqual({ lat: 30.0444, lng: 31.2357 });
    expect(parseCoordinates('-33.8688; 151.2093')).toEqual({ lat: -33.8688, lng: 151.2093 });
  });

  it('reads Arabic digits, the Arabic decimal mark and the Arabic comma', () => {
    expect(parseCoordinates('٣٠٫٠٤٤٤، ٣١٫٢٣٥٧')).toEqual({ lat: 30.0444, lng: 31.2357 });
  });

  it('rounds to the six decimals a point is stored with', () => {
    expect(parseCoordinates('30.04441234, 31.23579999')).toEqual({ lat: 30.044412, lng: 31.2358 });
  });

  it('refuses anything that is not two numbers in range', () => {
    for (const text of [
      '',
      'Cairo',
      '30.0444',
      '30.0444, 31.2357, 5',
      '91, 31',
      '30, 181',
      '30.0.1, 31',
      'x30, 31',
    ]) {
      expect(parseCoordinates(text)).toBeNull();
    }
  });

  it('writes a point back with six decimals', () => {
    expect(coordinatesText({ lat: 30.0444, lng: 31.2357 })).toBe('30.044400, 31.235700');
  });
});

describe('drawing an outline', () => {
  it('adds points, rounded, and refuses one on the same spot as the last', () => {
    const first = addPoint([], { lat: 30.04441234, lng: 31.2357 });
    expect(first).toEqual({ ok: true, points: [{ lat: 30.044412, lng: 31.2357 }] });
    expect(addPoint([{ lat: 30.044412, lng: 31.2357 }], { lat: 30.0444121, lng: 31.2357 })).toEqual(
      {
        ok: false,
        reason: 'DUPLICATE_POINT',
      },
    );
  });

  it('refuses a side that crosses the path drawn so far', () => {
    // A zig-zag whose next side would cut back across the first one.
    const open: GeoPoint[] = [
      { lat: 30.044, lng: 31.235 },
      { lat: 30.044, lng: 31.236 },
      { lat: 30.045, lng: 31.236 },
    ];
    expect(drawingWouldCross(open, { lat: 30.043, lng: 31.2355 })).toBe(true);
    expect(addPoint(open, { lat: 30.043, lng: 31.2355 })).toEqual({
      ok: false,
      reason: 'SELF_INTERSECTION',
    });
    expect(addPoint(open, { lat: 30.045, lng: 31.235 }).ok).toBe(true);
  });

  it('refuses running back along the side just drawn, and a point on an earlier point', () => {
    const open: GeoPoint[] = [
      { lat: 30.044, lng: 31.235 },
      { lat: 30.044, lng: 31.237 },
    ];
    expect(drawingWouldCross(open, { lat: 30.044, lng: 31.236 })).toBe(true);
    const three = [...open, { lat: 30.045, lng: 31.237 }];
    expect(drawingWouldCross(three, { lat: 30.044, lng: 31.235 })).toBe(true);
  });

  it('stops at the most points an outline may have', () => {
    const many = Array.from({ length: ATTENDANCE_AREA_MAX_POINTS }, (_, i) => ({
      lat: 30 + Math.cos((2 * Math.PI * i) / ATTENDANCE_AREA_MAX_POINTS) / 100,
      lng: 31 + Math.sin((2 * Math.PI * i) / ATTENDANCE_AREA_MAX_POINTS) / 100,
    }));
    expect(addPoint(many, { lat: 30, lng: 31 })).toEqual({ ok: false, reason: 'TOO_MANY_POINTS' });
  });
});

describe('reshaping an outline', () => {
  it('moves one point, rounded', () => {
    const moved = movePoint(SQUARE, 1, { lat: 30.0440001, lng: 31.2371234 });
    expect(moved[1]).toEqual({ lat: 30.044, lng: 31.237123 });
    expect(moved[0]).toBe(SQUARE[0]);
  });

  it('inserts a point on a side, not on top of an existing one', () => {
    const result = insertPoint(SQUARE, 0, { lat: 30.044, lng: 31.2355 });
    expect(result.ok && result.points).toEqual([
      SQUARE[0],
      { lat: 30.044, lng: 31.2355 },
      SQUARE[1],
      SQUARE[2],
      SQUARE[3],
    ]);
    expect(insertPoint(SQUARE, 0, SQUARE[2] as GeoPoint)).toEqual({
      ok: false,
      reason: 'DUPLICATE_POINT',
    });
  });

  it('removes a point, but never below three', () => {
    const removed = removePoint(SQUARE, 3);
    expect(removed.ok && removed.points).toEqual(SQUARE.slice(0, 3));
    expect(removePoint(SQUARE.slice(0, 3), 0)).toEqual({ ok: false, reason: 'TOO_FEW_POINTS' });
  });

  it('puts a midpoint on every side of a closed outline', () => {
    const mids = edgeMidpoints(SQUARE);
    expect(mids).toHaveLength(4);
    expect(mids[3]).toEqual({ edgeIndex: 3, point: { lat: 30.0445, lng: 31.235 } });
    expect(edgeMidpoints(SQUARE.slice(0, 2))).toEqual([]);
  });
});

describe('what a draft may be saved as', () => {
  const polygon = (over: Partial<AreaDraft> = {}): AreaDraft => ({
    ...newAreaDraft('polygon'),
    name: 'Head office',
    points: SQUARE,
    drawing: false,
    ...over,
  });
  const circle = (over: Partial<AreaDraft> = {}): AreaDraft => ({
    ...newAreaDraft('circle'),
    name: 'Branch',
    center: CENTRE,
    ...over,
  });

  it('a new polygon starts drawing; a new circle starts without a centre at 100 m', () => {
    expect(newAreaDraft('polygon')).toMatchObject({ drawing: true, points: [], center: null });
    expect(newAreaDraft('circle')).toMatchObject({
      drawing: false,
      center: null,
      radiusMeters: 100,
    });
  });

  it('needs a name, within its length, and a note within its length', () => {
    expect(draftIssues(polygon({ name: '   ' }))).toEqual(['NAME_REQUIRED']);
    expect(draftIssues(polygon({ name: 'x'.repeat(81) }))).toEqual(['NAME_TOO_LONG']);
    expect(draftIssues(polygon({ note: 'x'.repeat(501) }))).toEqual(['NOTE_TOO_LONG']);
    expect(draftIssues(polygon())).toEqual([]);
  });

  it('an outline needs three points that do not cross, and is not a slip of the mouse', () => {
    expect(geometryIssues(polygon({ points: SQUARE.slice(0, 2) }))).toEqual(['TOO_FEW_POINTS']);
    const bowTie = [SQUARE[0], SQUARE[2], SQUARE[1], SQUARE[3]] as GeoPoint[];
    expect(geometryIssues(polygon({ points: bowTie }))).toEqual(['SELF_INTERSECTION']);
    const tiny: GeoPoint[] = [
      { lat: 30.044, lng: 31.235 },
      { lat: 30.044, lng: 31.23505 },
      { lat: 30.04405, lng: 31.23505 },
    ];
    expect(geometryIssues(polygon({ points: tiny }))).toEqual(['TOO_SMALL']);
  });

  it('a circle needs a centre and a whole radius in range', () => {
    expect(geometryIssues(circle())).toEqual([]);
    expect(geometryIssues(circle({ center: null }))).toEqual(['NO_CENTER']);
    for (const radius of [
      ATTENDANCE_AREA_MIN_RADIUS_M - 1,
      ATTENDANCE_AREA_MAX_RADIUS_M + 1,
      50.5,
      Number.NaN,
    ]) {
      expect(geometryIssues(circle({ radiusMeters: radius }))).toEqual(['RADIUS_OUT_OF_RANGE']);
    }
    expect(geometryIssues(circle({ radiusMeters: ATTENDANCE_AREA_MIN_RADIUS_M }))).toEqual([]);
    expect(geometryIssues(circle({ radiusMeters: ATTENDANCE_AREA_MAX_RADIUS_M }))).toEqual([]);
  });

  it('builds the create body of each shape, trimmed, an empty note as null', () => {
    expect(createAreaBody(polygon({ name: '  Head office ', note: '  ' }))).toEqual({
      shape: 'polygon',
      name: 'Head office',
      note: null,
      points: SQUARE,
    });
    expect(createAreaBody(circle({ note: ' Gate 2 ', radiusMeters: 150 }))).toEqual({
      shape: 'circle',
      name: 'Branch',
      note: 'Gate 2',
      center: CENTRE,
      radiusMeters: 150,
    });
    expect(createAreaBody(circle({ center: null }))).toBeNull();
  });

  it('the update body carries only what changed', () => {
    const stored = area();
    const draft = draftOfArea(stored);
    expect(updateAreaBody(stored, draft)).toEqual({});
    expect(draftIsDirty(stored, draft)).toBe(false);
    expect(updateAreaBody(stored, { ...draft, name: ' Main office ', note: 'Back gate' })).toEqual({
      name: 'Main office',
      note: 'Back gate',
    });
    const moved = movePoint(draft.points, 0, { lat: 30.0439, lng: 31.235 });
    expect(updateAreaBody(stored, { ...draft, points: moved })).toEqual({ points: moved });

    const storedCircle = area({ shape: 'circle', points: [], center: CENTRE, radiusMeters: 100 });
    const circleDraft = draftOfArea(storedCircle);
    expect(updateAreaBody(storedCircle, { ...circleDraft, radiusMeters: 120 })).toEqual({
      radiusMeters: 120,
    });
    expect(
      updateAreaBody(storedCircle, { ...circleDraft, center: { lat: 30.05, lng: 31.24 } }),
    ).toEqual({ center: { lat: 30.05, lng: 31.24 } });
    expect(draftIsDirty(storedCircle, { ...circleDraft, note: 'x' })).toBe(true);
  });

  it('a new draft is worth keeping once anything is in it', () => {
    expect(draftIsDirty(null, newAreaDraft('polygon'))).toBe(false);
    expect(draftIsDirty(null, { ...newAreaDraft('polygon'), points: [CENTRE] })).toBe(true);
    expect(draftIsDirty(null, { ...newAreaDraft('circle'), name: 'x' })).toBe(true);
  });

  it('a draft is drawn as the shape it holds', () => {
    expect(draftGeometry(circle({ radiusMeters: Number.NaN }))).toEqual({
      shape: 'circle',
      points: [],
      center: CENTRE,
      radiusMeters: null,
    });
    expect(draftGeometry(polygon())).toEqual(POLYGON);
  });
});

describe('words and numbers', () => {
  it('Western digits in both languages; dates on Cairo time', () => {
    expect(areaNumberText(1234, 'ar')).toMatch(/^1.234$/);
    expect(areaNumberText(1234, 'en')).toBe('1,234');
    // 22:30 UTC is 00:30 the next day in Cairo (UTC+2 in winter).
    const text = areaDateTimeText('2026-11-29T22:30:00.000Z', 'en');
    expect(text).toContain('30 Nov 2026');
    expect(text).toContain('00:30');
    expect(areaDateTimeText('2026-11-29T22:30:00.000Z', 'ar')).not.toMatch(/[٠-٩]/);
    expect(areaDateTimeText('not a date', 'en')).toBe('—');
  });

  it('isolates a typed name inside a sentence of the other direction', () => {
    expect(isolate('المقر الرئيسي — التحرير')).toBe('\u2068المقر الرئيسي — التحرير\u2069');
  });

  it('lists active areas first, then by name with numbers in order', () => {
    const list = [
      { isActive: false, name: 'A' },
      { isActive: true, name: 'Site 10' },
      { isActive: true, name: 'Site 2' },
    ];
    expect(sortAreas(list).map((a) => a.name)).toEqual(['Site 2', 'Site 10', 'A']);
  });
});
