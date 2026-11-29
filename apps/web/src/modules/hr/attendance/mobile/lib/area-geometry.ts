// The attendance areas' geometry: where a phone punch is accepted («مناطق الحضور»).
//
// HR draws the areas on a map — an outline traced point by point, or a centre and a radius for a
// single building — and any employee may punch in from inside any ACTIVE one. This file is what
// the areas screen (and the refused-attempts review) needs to reason about those shapes: whether a
// point is inside, how far outside it is, the box a map fits, and what a drawn shape may be saved
// as. Pure: no Leaflet, no DOM, no clock — every rule here is pinned in `area-geometry.spec.ts`.
//
// ONE GEOMETRY WITH THE REST OF THE APP. Inside a polygon is decided by the contracts'
// `pointInPolygon`, and whether an outline crosses itself by `zoneGeometryIssues` — the functions
// the ATM zones are saved with, which run in the plane Leaflet draws (x = lng, y = the Mercator
// latitude). A shape the screen accepts is therefore a shape the map shows the way it is stored.
// Distances on the ground are great-circle distances (haversine, the mean Earth radius the
// contracts use), never degrees.
//
// EVERY POINT IS ROUNDED ON THE WAY IN. The server stores six decimals (≈ 0.11 m); each point that
// enters a draft is rounded here, so the browser's checks are made on the numbers that are saved.
import {
  ATM_MAP_EARTH_RADIUS_METERS,
  ATTENDANCE_AREA_MAX_POINTS,
  ATTENDANCE_AREA_MAX_RADIUS_M,
  ATTENDANCE_AREA_MIN_RADIUS_M,
  ATTENDANCE_AREA_NAME_MAX,
  asciiDigits,
  pointInPolygon,
  round6,
  segmentsIntersect,
  zoneGeometryIssues,
  type AttendanceAreaDto,
  type AttendanceAreaShape,
  type CreateAttendanceArea,
  type GeoPoint,
  type LatLngBox,
  type Locale,
  type UpdateAttendanceArea,
} from '@ecms/contracts';

/** The fields of an area that say where it is — a stored area and a draft both have them. */
export type AreaGeometry = Pick<AttendanceAreaDto, 'shape' | 'points' | 'center' | 'radiusMeters'>;

/** The box a map fits: south/north latitudes, west/east longitudes. */
export type AreaBounds = LatLngBox;

/** The schema's own limit on a note (`AreaFields.note`). */
export const ATTENDANCE_AREA_NOTE_MAX = 500;
/** A new circle starts at this radius: one office building, with the GPS's usual error around it. */
export const DEFAULT_CIRCLE_RADIUS_M = 100;
/** «تراجع» keeps at most this many earlier outlines. */
export const AREA_HISTORY_MAX = 100;

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** A point as it is stored: six decimals. */
export const roundPoint = (p: { lat: number; lng: number }): GeoPoint => ({
  lat: round6(p.lat),
  lng: round6(p.lng),
});

const sameSpot = (a: GeoPoint, b: GeoPoint): boolean =>
  round6(a.lat) === round6(b.lat) && round6(a.lng) === round6(b.lng);

// ── Distances on the ground ──────────────────────────────────────────────────

/** Great-circle distance in metres (the api's `haversineMeters`, the same radius). */
export const haversineMeters = (
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number => {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * ATM_MAP_EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** The point `meters` from `origin` along the initial bearing `bearingDeg` (0 = north, clockwise). */
const destination = (origin: GeoPoint, meters: number, bearingDeg: number): GeoPoint => {
  const delta = meters / ATM_MAP_EARTH_RADIUS_METERS;
  const theta = bearingDeg * RAD;
  const lat1 = origin.lat * RAD;
  const lng1 = origin.lng * RAD;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(delta) + Math.cos(lat1) * Math.sin(delta) * Math.cos(theta),
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(theta) * Math.sin(delta) * Math.cos(lat1),
      Math.cos(delta) - Math.sin(lat1) * Math.sin(lat2),
    );
  return { lat: lat2 * DEG, lng: ((((lng2 * DEG + 540) % 360) + 360) % 360) - 180 };
};

/**
 * A circle as a ring of `segments` points, clockwise from north — for a consumer that can only
 * draw or test polygons. The map itself draws a circle as a circle.
 */
export const circleToPolygon = (
  center: GeoPoint,
  radiusMeters: number,
  segments = 64,
): GeoPoint[] => {
  const n = Math.max(3, Math.floor(segments));
  return Array.from({ length: n }, (_, i) => roundPoint(destination(center, radiusMeters, (360 * i) / n)));
};

/**
 * The closest point of the segment ab to p, as a point on the ground. Measured in a flat plane
 * about p (metres east and north), which at an area's size is exact to well under a metre; the
 * distance itself is then the haversine to that point.
 */
const closestOnSegment = (p: GeoPoint, a: GeoPoint, b: GeoPoint): GeoPoint => {
  const kx = Math.cos(p.lat * RAD);
  const ax = (a.lng - p.lng) * kx;
  const ay = a.lat - p.lat;
  const bx = (b.lng - p.lng) * kx;
  const by = b.lat - p.lat;
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
  return { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) };
};

/** Does the stored shape carry what its kind needs (a ring of three, a centre and a radius)? */
const usableCircle = (
  area: AreaGeometry,
): area is AreaGeometry & { center: GeoPoint; radiusMeters: number } =>
  area.shape === 'circle' &&
  area.center !== null &&
  area.radiusMeters !== null &&
  Number.isFinite(area.radiusMeters) &&
  area.radiusMeters > 0;

/**
 * Is the point inside the area? A polygon as Leaflet draws it (`pointInPolygon`, its boundary
 * counting as inside); a circle when the point is within the radius of the centre on the ground.
 * A shape missing what it needs contains nothing.
 */
export const insideArea = (point: GeoPoint, area: AreaGeometry): boolean => {
  if (area.shape === 'circle') {
    return usableCircle(area) && haversineMeters(point, area.center) <= area.radiusMeters;
  }
  return area.points.length >= 3 && pointInPolygon(point, area.points);
};

/**
 * How far the point is from the area, in metres: 0 inside it; otherwise the distance to the
 * nearest edge of the outline, or to the circle's rim. `Infinity` for a shape with nothing to
 * measure to (no centre, no point).
 */
export const distanceToAreaMeters = (point: GeoPoint, area: AreaGeometry): number => {
  if (insideArea(point, area)) return 0;
  if (area.shape === 'circle') {
    if (!usableCircle(area)) return Infinity;
    return Math.max(0, haversineMeters(point, area.center) - area.radiusMeters);
  }
  const ring = area.points;
  if (ring.length === 0) return Infinity;
  if (ring.length === 1) return haversineMeters(point, ring[0] as GeoPoint);
  let best = Infinity;
  // Two points are one segment; three or more are a closed ring (the last edge back to the first).
  const edges = ring.length === 2 ? 1 : ring.length;
  for (let i = 0; i < edges; i += 1) {
    const a = ring[i] as GeoPoint;
    const b = ring[(i + 1) % ring.length] as GeoPoint;
    best = Math.min(best, haversineMeters(point, closestOnSegment(point, a, b)));
  }
  return best;
};

/** The nearest of `areas` to the point and how far it is (0 inside), or null when none has a shape. */
export const nearestArea = <T extends AreaGeometry>(
  point: GeoPoint,
  areas: readonly T[],
): { area: T; distanceMeters: number } | null => {
  let found: { area: T; distanceMeters: number } | null = null;
  for (const area of areas) {
    const distanceMeters = distanceToAreaMeters(point, area);
    if (!Number.isFinite(distanceMeters)) continue;
    if (found === null || distanceMeters < found.distanceMeters) found = { area, distanceMeters };
  }
  return found;
};

// ── Boxes ────────────────────────────────────────────────────────────────────

/**
 * The area's bounding box, for the map to fit. A circle's box is its centre ± the radius on the
 * ground (wider in longitude the further from the equator). Null for a shape with nothing to box.
 */
export const areaBounds = (area: AreaGeometry): AreaBounds | null => {
  if (area.shape === 'circle') {
    if (!usableCircle(area)) return null;
    const { center, radiusMeters } = area;
    const dLat = (radiusMeters / ATM_MAP_EARTH_RADIUS_METERS) * DEG;
    const cos = Math.cos(center.lat * RAD);
    const dLng = cos < 1e-9 ? 180 : Math.min(180, dLat / cos);
    return {
      south: Math.max(-90, center.lat - dLat),
      north: Math.min(90, center.lat + dLat),
      west: center.lng - dLng,
      east: center.lng + dLng,
    };
  }
  if (area.points.length === 0) return null;
  const box = { south: Infinity, north: -Infinity, west: Infinity, east: -Infinity };
  for (const p of area.points) {
    box.south = Math.min(box.south, p.lat);
    box.north = Math.max(box.north, p.lat);
    box.west = Math.min(box.west, p.lng);
    box.east = Math.max(box.east, p.lng);
  }
  return box;
};

/** One box around all the given boxes (nulls skipped), or null when there is none. */
export const unionBounds = (boxes: readonly (AreaBounds | null)[]): AreaBounds | null => {
  let out: AreaBounds | null = null;
  for (const box of boxes) {
    if (box === null) continue;
    out =
      out === null
        ? { ...box }
        : {
            south: Math.min(out.south, box.south),
            north: Math.max(out.north, box.north),
            west: Math.min(out.west, box.west),
            east: Math.max(out.east, box.east),
          };
  }
  return out;
};

// ── «30.0444, 31.2357» ───────────────────────────────────────────────────────

const NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;

/**
 * A point typed as «latitude, longitude» — the way a maps app copies one. Arabic-Indic digits and
 * the Arabic decimal mark are read as their ASCII forms; the two numbers may be separated by a
 * comma (Latin or Arabic), a semicolon or spaces, and the pair may sit in parentheses. Null for
 * anything else, or for a latitude/longitude out of range — no place names: the page talks to no
 * geocoder (the CSP allows no other origin).
 */
export const parseCoordinates = (text: string): GeoPoint | null => {
  const folded = asciiDigits(text)
    .replace(/[٫]/g, '.')
    .replace(/[‎‏‪-‮⁦-⁩]/g, '')
    .trim()
    .replace(/^\((.*)\)$/, '$1')
    .trim();
  if (folded === '') return null;
  const parts = folded.split(/\s*[,،;]\s*|\s+/).filter((part) => part !== '');
  if (parts.length !== 2) return null;
  const [latText, lngText] = parts as [string, string];
  if (!NUMBER.test(latText) || !NUMBER.test(lngText)) return null;
  const lat = Number(latText);
  const lng = Number(lngText);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return roundPoint({ lat, lng });
};

/** «30.044400, 31.235700» — six decimals, Latin digits, for a monospace left-to-right cell. */
export const coordinatesText = (p: GeoPoint): string =>
  `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;

// ── Drawing and reshaping an outline ─────────────────────────────────────────

/** Why a point was not added to, or taken from, an outline. */
export type AreaEditRefusal =
  | 'SELF_INTERSECTION'
  | 'DUPLICATE_POINT'
  | 'TOO_MANY_POINTS'
  | 'TOO_FEW_POINTS';

export type AreaEditResult =
  | { ok: true; points: GeoPoint[] }
  | { ok: false; reason: AreaEditRefusal };

/**
 * Would the side from the last drawn point to `next` cross the path drawn so far? Tested against
 * every earlier side (a crossing, or running back along the side it starts from), and a point
 * dropped on an earlier point (a pinch). The side that will close the ring is not judged here: the
 * outline is validated whole when it is finished and when it is saved.
 */
export const drawingWouldCross = (open: readonly GeoPoint[], next: GeoPoint): boolean => {
  const n = open.length;
  if (n === 0) return false;
  const last = open[n - 1] as GeoPoint;
  if (open.slice(0, -1).some((p) => sameSpot(p, next))) return true;
  if (n < 2 || sameSpot(last, next)) return false;
  for (let i = 0; i + 1 < n; i += 1) {
    if (segmentsIntersect(open[i] as GeoPoint, open[i + 1] as GeoPoint, last, next)) return true;
  }
  return false;
};

/** The outline with one more point at its end, or why not. */
export const addPoint = (points: readonly GeoPoint[], p: GeoPoint): AreaEditResult => {
  const point = roundPoint(p);
  const last = points[points.length - 1];
  if (last !== undefined && sameSpot(last, point)) return { ok: false, reason: 'DUPLICATE_POINT' };
  if (points.length >= ATTENDANCE_AREA_MAX_POINTS) return { ok: false, reason: 'TOO_MANY_POINTS' };
  if (drawingWouldCross(points, point)) return { ok: false, reason: 'SELF_INTERSECTION' };
  return { ok: true, points: [...points, point] };
};

/** The outline with point `index` moved to `p` (unchanged for an index it does not have). */
export const movePoint = (points: readonly GeoPoint[], index: number, p: GeoPoint): GeoPoint[] =>
  points.map((q, i) => (i === index ? roundPoint(p) : q));

/** The outline with `p` inserted on the side that starts at point `edgeIndex`, or why not. */
export const insertPoint = (
  points: readonly GeoPoint[],
  edgeIndex: number,
  p: GeoPoint,
): AreaEditResult => {
  if (edgeIndex < 0 || edgeIndex >= points.length) return { ok: true, points: [...points] };
  if (points.length >= ATTENDANCE_AREA_MAX_POINTS) return { ok: false, reason: 'TOO_MANY_POINTS' };
  const point = roundPoint(p);
  if (points.some((q) => sameSpot(q, point))) return { ok: false, reason: 'DUPLICATE_POINT' };
  return {
    ok: true,
    points: [...points.slice(0, edgeIndex + 1), point, ...points.slice(edgeIndex + 1)],
  };
};

/** The outline without point `index` — refused when it would be left with fewer than three. */
export const removePoint = (points: readonly GeoPoint[], index: number): AreaEditResult => {
  if (index < 0 || index >= points.length) return { ok: true, points: [...points] };
  if (points.length <= 3) return { ok: false, reason: 'TOO_FEW_POINTS' };
  return { ok: true, points: points.filter((_, i) => i !== index) };
};

/** The middle of each side of a closed outline: where a drag adds a point. */
export const edgeMidpoints = (
  points: readonly GeoPoint[],
): { edgeIndex: number; point: GeoPoint }[] => {
  if (points.length < 3) return [];
  return points.map((a, edgeIndex) => {
    const b = points[(edgeIndex + 1) % points.length] as GeoPoint;
    return { edgeIndex, point: roundPoint({ lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }) };
  });
};

// ── The draft the editor holds ───────────────────────────────────────────────

/**
 * What the editor is changing. The shape is chosen once, when the area is made: the update body
 * has no `shape`, so a circle stays a circle. `radiusMeters` is whatever was typed — possibly out
 * of range or NaN while the box is being filled in; the issues below say so.
 */
export interface AreaDraft {
  shape: AttendanceAreaShape;
  name: string;
  note: string;
  /** The outline (polygon). */
  points: GeoPoint[];
  /** A polygon still being drawn: a click on the map adds a point. */
  drawing: boolean;
  /** The centre (circle); null until placed. */
  center: GeoPoint | null;
  radiusMeters: number;
}

export const newAreaDraft = (shape: AttendanceAreaShape): AreaDraft => ({
  shape,
  name: '',
  note: '',
  points: [],
  drawing: shape === 'polygon',
  center: null,
  radiusMeters: DEFAULT_CIRCLE_RADIUS_M,
});

export const draftOfArea = (area: AttendanceAreaDto): AreaDraft => ({
  shape: area.shape,
  name: area.name,
  note: area.note ?? '',
  points: area.points.map(roundPoint),
  drawing: false,
  center: area.center === null ? null : roundPoint(area.center),
  radiusMeters: area.radiusMeters ?? DEFAULT_CIRCLE_RADIUS_M,
});

/** The draft as a shape — what the map draws and `insideArea` tests. */
export const draftGeometry = (draft: AreaDraft): AreaGeometry =>
  draft.shape === 'circle'
    ? {
        shape: 'circle',
        points: [],
        center: draft.center,
        radiusMeters: Number.isFinite(draft.radiusMeters) ? draft.radiusMeters : null,
      }
    : { shape: 'polygon', points: draft.points, center: null, radiusMeters: null };

export const AREA_DRAFT_ISSUES = [
  'NAME_REQUIRED',
  'NAME_TOO_LONG',
  'NOTE_TOO_LONG',
  'TOO_FEW_POINTS',
  'TOO_MANY_POINTS',
  'DUPLICATE_POINT',
  'SELF_INTERSECTION',
  'TOO_SMALL',
  'NO_CENTER',
  'RADIUS_OUT_OF_RANGE',
] as const;
export type AreaDraftIssue = (typeof AREA_DRAFT_ISSUES)[number];

/** The issues that are about the name and the note, not the shape. */
export const FIELD_ISSUES: readonly AreaDraftIssue[] = [
  'NAME_REQUIRED',
  'NAME_TOO_LONG',
  'NOTE_TOO_LONG',
];

export const radiusInRange = (radius: number): boolean =>
  Number.isInteger(radius) &&
  radius >= ATTENDANCE_AREA_MIN_RADIUS_M &&
  radius <= ATTENDANCE_AREA_MAX_RADIUS_M;

/**
 * Everything wrong with the draft's shape, or `[]`. An outline is judged by `zoneGeometryIssues`
 * — at least three points, at most 500, no doubled point, no side crossing another, and not a
 * slip of the mouse (under 100 m²); a circle needs a centre and a whole number of metres in range.
 */
export const geometryIssues = (draft: AreaDraft): AreaDraftIssue[] => {
  if (draft.shape === 'circle') {
    const issues: AreaDraftIssue[] = [];
    if (draft.center === null) issues.push('NO_CENTER');
    if (!radiusInRange(draft.radiusMeters)) issues.push('RADIUS_OUT_OF_RANGE');
    return issues;
  }
  return zoneGeometryIssues(draft.points);
};

/** Everything that keeps the draft from being saved, the name's issues first, or `[]`. */
export const draftIssues = (draft: AreaDraft): AreaDraftIssue[] => {
  const issues: AreaDraftIssue[] = [];
  const name = draft.name.trim();
  if (name === '') issues.push('NAME_REQUIRED');
  else if (name.length > ATTENDANCE_AREA_NAME_MAX) issues.push('NAME_TOO_LONG');
  if (draft.note.trim().length > ATTENDANCE_AREA_NOTE_MAX) issues.push('NOTE_TOO_LONG');
  return [...issues, ...geometryIssues(draft)];
};

const noteValue = (note: string): string | null => {
  const trimmed = note.trim();
  return trimmed === '' ? null : trimmed;
};

/** The create body for a draft with no issues; null when its shape is not there yet. */
export const createAreaBody = (draft: AreaDraft): CreateAttendanceArea | null => {
  const name = draft.name.trim();
  const note = noteValue(draft.note);
  if (draft.shape === 'circle') {
    if (draft.center === null || !radiusInRange(draft.radiusMeters)) return null;
    return {
      shape: 'circle',
      name,
      note,
      center: roundPoint(draft.center),
      radiusMeters: draft.radiusMeters,
    };
  }
  if (draft.points.length < 3) return null;
  return { shape: 'polygon', name, note, points: draft.points.map(roundPoint) };
};

const samePoints = (a: readonly GeoPoint[], b: readonly GeoPoint[]): boolean =>
  a.length === b.length && a.every((p, i) => sameSpot(p, b[i] as GeoPoint));

/**
 * The update body: only what the draft changed from the stored area (`{}` when nothing did). The
 * active flag is not the draft's — «إيقاف»/«تفعيل» sends it on its own.
 */
export const updateAreaBody = (area: AttendanceAreaDto, draft: AreaDraft): UpdateAttendanceArea => {
  const body: UpdateAttendanceArea = {};
  const name = draft.name.trim();
  if (name !== area.name) body.name = name;
  const note = noteValue(draft.note);
  if (note !== (area.note ?? null)) body.note = note;
  if (area.shape === 'circle') {
    if (
      draft.center !== null &&
      (area.center === null || !sameSpot(draft.center, area.center))
    ) {
      body.center = roundPoint(draft.center);
    }
    if (draft.radiusMeters !== area.radiusMeters) body.radiusMeters = draft.radiusMeters;
  } else if (!samePoints(draft.points, area.points)) {
    body.points = draft.points.map(roundPoint);
  }
  return body;
};

/** Has the draft anything worth keeping — something to lose if the editor closes now? */
export const draftIsDirty = (area: AttendanceAreaDto | null, draft: AreaDraft): boolean =>
  area === null
    ? draft.name.trim() !== '' ||
      draft.note.trim() !== '' ||
      draft.points.length > 0 ||
      draft.center !== null
    : Object.keys(updateAreaBody(area, draft)).length > 0;

// ── Words and numbers ────────────────────────────────────────────────────────

/** Western digits in both languages, as everywhere in the app. */
export const areaIntlLocale = (locale: Locale): string =>
  locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';

/** A whole number, grouped the reader's way, in Western digits. */
export const areaNumberText = (n: number, locale: Locale): string =>
  new Intl.NumberFormat(areaIntlLocale(locale), { maximumFractionDigits: 0 }).format(n);

/** When something happened, on Cairo's clock — never the browser's own zone. */
export const areaDateTimeText = (iso: string, locale: Locale): string => {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '—';
  return new Intl.DateTimeFormat(areaIntlLocale(locale), {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Cairo',
  }).format(at);
};

/**
 * A name typed by a person, set into a sentence of the other language: wrapped in Unicode
 * isolates (FSI … PDI), so an Arabic name in an English sentence — or the reverse — keeps its own
 * order and leaves the sentence's alone.
 */
export const isolate = (text: string): string => `\u2068${text}\u2069`;

/** Active areas first, then by name the way an Arabic reader sorts («2» before «10»). */
export const sortAreas = <T extends Pick<AttendanceAreaDto, 'isActive' | 'name'>>(
  areas: readonly T[],
): T[] => {
  const collator = new Intl.Collator('ar', { numeric: true, sensitivity: 'base' });
  return [...areas].sort(
    (a, b) => Number(b.isActive) - Number(a.isActive) || collator.compare(a.name, b.name),
  );
};
