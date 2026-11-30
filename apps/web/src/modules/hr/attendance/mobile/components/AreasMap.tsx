// The attendance areas on a map: where a phone punch is accepted, and the editor HR draws them in.
//
// LAZY ON PURPOSE. This is the only file of the phone check-in that imports Leaflet (and its
// stylesheet), and Leaflet reads `window` the moment it loads — so a screen mounts it through
// `React.lazy(() => import('.../AreasMap'))` inside a `Suspense`, and the bytes arrive when a map
// is opened and never before (the `BranchMapPicker` / ATM `MapCanvas` precedent). Its prop types
// may be imported with `import type`, which leaves nothing behind at run time.
//
// BUILT ONCE. The `L.map` is created on mount and every changing value is read through a ref, so
// a prop change redraws layers in place and the tiles the person is looking at are never torn
// down. A drag moves its handle and the outline live, inside Leaflet, and tells the page once, when
// it ends — one step for «تراجع», and no React render per pointer move.
//
// No draw plugin: an outline is drawn by clicks on the map and reshaped with draggable `divIcon`
// handles, as the ATM zone editor does. The handles' markup is fixed (no data in it); an area's
// name reaches the map only as `textContent`.
//
// TILES COME FROM OPENSTREETMAP (`osm-tiles.ts`, the CSP's one allowed tile host). Helmet sends
// `no-referrer` and OSM's tile policy expects a Referer, hence the tile layer's referrer policy,
// as on the ATM map. The attribution is a licence condition and is never styled away.
//
// The map stays light in dark mode: nothing inside the frame carries a `dark:` class. `dir="ltr"`
// on Leaflet's host, because `leaflet.css` has no RTL rules.
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  round6,
  type AttendanceAreaDto,
  type AttendanceAreaShape,
  type GeoPoint,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { cn } from '../../../../../shared/lib/cn';
import { OSM_ATTRIBUTION, OSM_TILE_URL } from '../../../../../shared/lib/osm-tiles';
import {
  areaBounds,
  areaNumberText,
  edgeMidpoints,
  unionBounds,
  type AreaBounds,
  type AreaGeometry,
} from '../lib/area-geometry';

// ── Props ────────────────────────────────────────────────────────────────────

/** A point to show — the person's own location, a typed coordinate, a refused punch. */
export interface AreasMapMarker {
  lat: number;
  lng: number;
  /** Drawn as a circle of this radius around the point, when given and above 0. */
  accuracyMeters?: number | null | undefined;
}

/** Ask the map to move. A new `seq` is a new request; the same one again is ignored. */
export type AreasMapFocus =
  | { seq: number; kind: 'point'; lat: number; lng: number; zoom?: number | undefined }
  | { seq: number; kind: 'area'; areaId: string }
  | { seq: number; kind: 'all' };

/**
 * The shape being drawn or reshaped. The stored area it edits (`areaId`) is drawn from this
 * instead of from `areas`. Every callback fires once per finished gesture.
 */
export interface AreasMapEditing {
  /** The stored area this edits; null for a new one. */
  areaId: string | null;
  shape: AttendanceAreaShape;
  /** The outline (polygon). */
  points: readonly GeoPoint[];
  /** The outline is still being drawn: a click on the map adds a point; it is drawn open. */
  drawing: boolean;
  /** The centre (circle); null until placed — a click on the map places it. */
  center: GeoPoint | null;
  /** The radius to draw (circle); null draws the centre alone. */
  radiusMeters: number | null;
  /** Active areas are drawn emerald, paused ones grey and dashed. */
  isActive: boolean;
  /** The shape cannot be saved as it is: drawn red. */
  invalid: boolean;
  onAddPoint: (point: GeoPoint) => void;
  onMovePoint: (index: number, point: GeoPoint) => void;
  /** A point dragged out of the middle of the side that starts at point `edgeIndex`. */
  onInsertPoint: (edgeIndex: number, point: GeoPoint) => void;
  onRemovePoint: (index: number) => void;
  /** The first point clicked, or the map double-clicked, while drawing. */
  onFinishDrawing: () => void;
  /** The circle's centre placed by a click, or dragged. */
  onPlaceCenter: (point: GeoPoint) => void;
}

export interface AreasMapProps {
  areas: readonly AttendanceAreaDto[];
  /** Drawn highlighted, on top of the others. */
  selectedId?: string | null | undefined;
  /** A click on an area; without it the areas are not clickable. */
  onSelect?: ((areaId: string) => void) | undefined;
  editing?: AreasMapEditing | null | undefined;
  marker?: AreasMapMarker | null | undefined;
  focus?: AreasMapFocus | null | undefined;
  /**
   * Fit every area (and the marker) once, when there first is something to fit. On by default;
   * without anything to fit the map opens on Cairo.
   */
  autoFit?: boolean | undefined;
  ariaLabel?: string | undefined;
  /** The frame's height and rounding — e.g. `h-[60vh]`. */
  className?: string | undefined;
}

// ── Drawing constants ────────────────────────────────────────────────────────

/** Where the map opens with nothing to show. */
const CAIRO: L.LatLngTuple = [30.0444, 31.2357];
const CAIRO_ZOOM = 12;
const POINT_ZOOM = 17;
const FIT_MAX_ZOOM = 18;
/** One area is fitted with this much room around it: the streets beside it say where it is. */
const AREA_PADDING_PX = 96;
/** More than this many tile errors within the window shows the notice (the ATM map's rule). */
const TILE_ERROR_LIMIT = 6;
const TILE_ERROR_WINDOW_MS = 10_000;
/** A side shorter than this on screen gets no midpoint handle: it would sit on its corners. */
const MIDPOINT_MIN_EDGE_PX = 36;

const ACTIVE = '#059669';
const ACTIVE_FILL = '#10b981';
const PAUSED = '#64748b';
const PAUSED_FILL = '#94a3b8';
const INVALID = '#dc2626';
const MARKER = '#2563eb';
const HALO = '#ffffff';

/**
 * Three panes over the tiles, in this order: the stored areas, the shape being edited, the marker.
 * A pane per kind keeps that order however often one of them is redrawn — paths sharing one SVG
 * stack in the order they were added, so a redrawn area would otherwise cover the edited shape.
 * Handles, tooltips and the marker's dot stay in Leaflet's own panes above all three.
 */
const AREAS_PANE = 'attendanceAreas';
const EDIT_PANE = 'attendanceAreaEdit';
const MARKER_PANE = 'attendanceAreaMarker';

type Tone = 'active' | 'paused' | 'invalid';

const strokeOf = (tone: Tone): string =>
  tone === 'active' ? ACTIVE : tone === 'paused' ? PAUSED : INVALID;
const fillOf = (tone: Tone): string =>
  tone === 'active' ? ACTIVE_FILL : tone === 'paused' ? PAUSED_FILL : INVALID;

const pathStyle = (tone: Tone, selected: boolean): L.PathOptions => ({
  color: strokeOf(tone),
  weight: selected ? 4 : 2,
  opacity: tone === 'paused' ? 0.9 : 1,
  fillColor: fillOf(tone),
  fillOpacity: tone === 'paused' ? (selected ? 0.2 : 0.08) : selected ? 0.3 : 0.16,
  lineJoin: 'round',
  ...(tone === 'paused' ? { dashArray: '6 6' } : {}),
});

const ll = (p: { lat: number; lng: number }): L.LatLngTuple => [p.lat, p.lng];
const toPoint = (p: L.LatLng): GeoPoint => ({ lat: round6(p.lat), lng: round6(p.lng) });
const toBounds = (box: AreaBounds): L.LatLngBounds =>
  L.latLngBounds([box.south, box.west], [box.north, box.east]);

// The handles' markup is fixed — no data is ever written into it. Each is 28 px so a finger can
// take it, with the visible mark centred inside.
const HANDLE_HOST =
  'rounded-full outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-1';
const handleIcon = (html: string): L.DivIcon =>
  L.divIcon({ className: HANDLE_HOST, html, iconSize: [28, 28], iconAnchor: [14, 14] });

const VERTEX_ICON = {
  active: handleIcon(
    '<span class="flex h-7 w-7 cursor-move items-center justify-center"><span class="block h-3.5 w-3.5 rounded-sm border-2 border-emerald-600 bg-white shadow"></span></span>',
  ),
  paused: handleIcon(
    '<span class="flex h-7 w-7 cursor-move items-center justify-center"><span class="block h-3.5 w-3.5 rounded-sm border-2 border-slate-500 bg-white shadow"></span></span>',
  ),
  invalid: handleIcon(
    '<span class="flex h-7 w-7 cursor-move items-center justify-center"><span class="block h-3.5 w-3.5 rounded-sm border-2 border-red-600 bg-white shadow"></span></span>',
  ),
};
/** The first point while drawing: larger, because a click on it closes the outline. */
const FIRST_ICON = handleIcon(
  '<span class="flex h-7 w-7 cursor-pointer items-center justify-center"><span class="block h-5 w-5 rounded-full border-[3px] border-emerald-600 bg-white shadow"></span></span>',
);
const MIDPOINT_ICON = handleIcon(
  '<span class="flex h-7 w-7 cursor-copy items-center justify-center"><span class="block h-2.5 w-2.5 rotate-45 border-2 border-sky-600 bg-white/90 shadow-sm"></span></span>',
);
const CENTER_ICON = handleIcon(
  '<span class="flex h-7 w-7 cursor-move items-center justify-center"><span class="flex h-5 w-5 items-center justify-center rounded-full border-2 border-emerald-700 bg-white shadow"><span class="block h-1.5 w-1.5 rounded-full bg-emerald-700"></span></span></span>',
);
const MARKER_ICON = L.divIcon({
  className: '',
  html: '<span class="block h-4 w-4 rounded-full border-2 border-white bg-blue-600 shadow"></span>',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

/** The area's name as a tooltip — `textContent`, never markup. */
const nameElement = (name: string): HTMLElement => {
  const el = document.createElement('span');
  el.dir = 'auto';
  el.className = 'text-xs font-semibold';
  el.textContent = name;
  return el;
};

/** The shape of a stored area or a draft, or null when it lacks what its kind needs. */
const shapeLayer = (area: AreaGeometry, options: L.PathOptions): L.Path | null => {
  if (area.shape === 'circle') {
    if (area.center === null || area.radiusMeters === null || !(area.radiusMeters > 0)) {
      return null;
    }
    return L.circle(ll(area.center), { ...options, radius: area.radiusMeters });
  }
  if (area.points.length < 3) return null;
  return L.polygon(area.points.map(ll), options);
};

const editingGeometry = (editing: AreasMapEditing): AreaGeometry => ({
  shape: editing.shape,
  points: [...editing.points],
  center: editing.center,
  radiusMeters: editing.radiusMeters,
});

/** Arrow keys nudge a focused handle by a pixel (ten with Shift). */
const NUDGE: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

// ── The map ──────────────────────────────────────────────────────────────────

export function AreasMap(props: AreasMapProps): JSX.Element {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);

  const host = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const areasLayer = useRef<L.LayerGroup | null>(null);
  const editLayer = useRef<L.LayerGroup | null>(null);
  const markerLayer = useRef<L.LayerGroup | null>(null);
  /** The dashed side from the last drawn point to the pointer, while drawing. */
  const preview = useRef<L.Polyline | null>(null);
  const tileErrors = useRef<number[]>([]);
  /** Has the map been fitted (or sent somewhere) yet? The default view happens once. */
  const placed = useRef(false);
  /**
   * The handle a key just moved or removed. Every change redraws the handles, which would drop
   * the keyboard's focus on the page; the redraw gives it back to this one.
   */
  const refocus = useRef<{ kind: 'vertex' | 'center'; index: number } | null>(null);

  // Everything an event handler needs, read live: the map is built once.
  const current = useRef(props);
  current.current = props;
  const words = useRef({ t, locale });
  words.current = { t, locale };

  const [zoom, setZoom] = useState(CAIRO_ZOOM);
  const [tilesFailed, setTilesFailed] = useState(false);

  /** `padding`: room left around the box, so what surrounds an area stays in view. */
  const fitBox = (box: AreaBounds | null, animate: boolean, padding = 36): boolean => {
    const instance = map.current;
    if (instance === null || box === null) return false;
    const bounds = toBounds(box);
    if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
      instance.setView(bounds.getCenter(), POINT_ZOOM, { animate });
    } else {
      instance.fitBounds(bounds, { padding: [padding, padding], maxZoom: FIT_MAX_ZOOM, animate });
    }
    return true;
  };

  /** Every area, the shape being drawn and the marker; Cairo when there is nothing. */
  const fitAll = (animate: boolean): void => {
    const instance = map.current;
    if (instance === null) return;
    const { areas, editing, marker } = current.current;
    const boxes = areas
      .filter((area) => area.id !== editing?.areaId)
      .map((area) => areaBounds(area));
    if (editing !== null && editing !== undefined) boxes.push(areaBounds(editingGeometry(editing)));
    if (marker !== null && marker !== undefined) {
      boxes.push({ south: marker.lat, north: marker.lat, west: marker.lng, east: marker.lng });
    }
    if (!fitBox(unionBounds(boxes), animate)) instance.setView(CAIRO, CAIRO_ZOOM, { animate });
  };

  const fitArea = (areaId: string): void => {
    const { areas, editing } = current.current;
    if (editing !== null && editing !== undefined && editing.areaId === areaId) {
      if (fitBox(areaBounds(editingGeometry(editing)), true, AREA_PADDING_PX)) return;
    }
    const area = areas.find((a) => a.id === areaId);
    if (area !== undefined) fitBox(areaBounds(area), true, AREA_PADDING_PX);
  };

  // ── Build once ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (host.current === null || map.current !== null) return;
    const instance = L.map(host.current, { attributionControl: false, zoomControl: false }).setView(
      CAIRO,
      CAIRO_ZOOM,
    );
    const tiles = L.tileLayer(OSM_TILE_URL, {
      maxZoom: 19,
      attribution: OSM_ATTRIBUTION,
      referrerPolicy: 'strict-origin-when-cross-origin',
    }).addTo(instance);
    tiles.on('tileerror', () => {
      const now = Date.now();
      tileErrors.current = [
        ...tileErrors.current.filter((at) => now - at < TILE_ERROR_WINDOW_MS),
        now,
      ];
      if (tileErrors.current.length > TILE_ERROR_LIMIT) setTilesFailed(true);
    });
    tiles.on('tileload', () => {
      tileErrors.current = [];
      setTilesFailed(false);
    });

    // Only «© OpenStreetMap» — Leaflet's own prefix is a link to Leaflet.
    L.control.attribution({ prefix: false, position: 'bottomright' }).addTo(instance);
    const { t: tr } = words.current;
    L.control
      .zoom({
        position: 'topleft',
        zoomInTitle: tr('attendance.areas.map.zoomIn'),
        zoomOutTitle: tr('attendance.areas.map.zoomOut'),
      })
      .addTo(instance);
    // «عرض كل المناطق», under the zoom buttons.
    const FitControl = L.Control.extend({
      onAdd: () => {
        const bar = L.DomUtil.create('div', 'leaflet-bar leaflet-control');
        const button = L.DomUtil.create('a', '', bar) as HTMLAnchorElement;
        button.href = '#';
        button.setAttribute('role', 'button');
        button.title = words.current.t('attendance.areas.map.fitAll');
        button.setAttribute('aria-label', words.current.t('attendance.areas.map.fitAll'));
        button.textContent = '⤢';
        L.DomEvent.disableClickPropagation(bar);
        L.DomEvent.on(button, 'click', (event) => {
          L.DomEvent.preventDefault(event);
          fitAll(true);
        });
        return bar;
      },
    });
    new FitControl({ position: 'topleft' }).addTo(instance);

    instance.createPane(AREAS_PANE).style.zIndex = '410';
    instance.createPane(EDIT_PANE).style.zIndex = '420';
    instance.createPane(MARKER_PANE).style.zIndex = '430';
    areasLayer.current = L.layerGroup().addTo(instance);
    editLayer.current = L.layerGroup().addTo(instance);
    markerLayer.current = L.layerGroup().addTo(instance);

    // Once the person has moved the map or started drawing, the default view never takes it away.
    instance.on('dragstart', () => {
      placed.current = true;
    });
    instance.on('click', (event: L.LeafletMouseEvent) => {
      const editing = current.current.editing;
      if (editing === null || editing === undefined) return;
      placed.current = true;
      const point = toPoint(event.latlng);
      if (editing.shape === 'polygon' && editing.drawing) editing.onAddPoint(point);
      else if (editing.shape === 'circle' && editing.center === null) editing.onPlaceCenter(point);
    });
    // A double click closes the outline, as in every drawing tool; its two clicks land on one
    // spot, and the second is no new point.
    instance.on('dblclick', () => {
      const editing = current.current.editing;
      if (editing?.shape === 'polygon' && editing.drawing) editing.onFinishDrawing();
    });
    instance.on('mousemove', (event: L.LeafletMouseEvent) => {
      const line = preview.current;
      const editing = current.current.editing;
      if (line === null || editing === null || editing === undefined) return;
      const last = editing.points[editing.points.length - 1];
      if (last !== undefined) line.setLatLngs([ll(last), event.latlng]);
    });
    instance.on('mouseout', () => preview.current?.setLatLngs([]));
    instance.on('zoomend', () => setZoom(instance.getZoom()));

    const resize = new ResizeObserver(() => instance.invalidateSize());
    resize.observe(host.current);

    map.current = instance;
    return () => {
      resize.disconnect();
      instance.remove();
      map.current = null;
      areasLayer.current = null;
      editLayer.current = null;
      markerLayer.current = null;
      preview.current = null;
      placed.current = false;
    };
    // Built once — every changing value it needs is read through `current`.
  }, []);

  // ── The stored areas ──────────────────────────────────────────────────────
  const editing = props.editing ?? null;
  const editingAreaId = editing?.areaId ?? null;
  /** A click on the map places something: the areas let it through. */
  const placing =
    editing !== null &&
    ((editing.shape === 'polygon' && editing.drawing) ||
      (editing.shape === 'circle' && editing.center === null));
  const selectable = props.onSelect !== undefined && !placing;

  useEffect(() => {
    const group = areasLayer.current;
    if (group === null) return;
    group.clearLayers();
    const selectedId = props.selectedId ?? null;
    const shown = props.areas.filter((area) => area.id !== editingAreaId);
    // Paused under active, the selected one on top of everything.
    const order = [
      ...shown.filter((a) => !a.isActive && a.id !== selectedId),
      ...shown.filter((a) => a.isActive && a.id !== selectedId),
      ...shown.filter((a) => a.id === selectedId),
    ];
    for (const area of order) {
      const selected = area.id === selectedId;
      const tone: Tone = area.isActive ? 'active' : 'paused';
      if (selected) {
        const halo = shapeLayer(area, {
          pane: AREAS_PANE,
          color: HALO,
          weight: 8,
          opacity: 0.9,
          fill: false,
          interactive: false,
        });
        halo?.addTo(group);
      }
      const layer = shapeLayer(area, {
        ...pathStyle(tone, selected),
        pane: AREAS_PANE,
        interactive: selectable,
        bubblingMouseEvents: false,
      });
      if (layer === null) continue;
      layer.bindTooltip(nameElement(area.name), { sticky: true, direction: 'top', opacity: 0.95 });
      if (selectable) {
        layer.on('click', () => current.current.onSelect?.(area.id));
      }
      layer.addTo(group);
    }
  }, [props.areas, props.selectedId, editingAreaId, selectable]);

  // ── The shape being edited, and its handles ───────────────────────────────
  const editShape = editing?.shape ?? null;
  const editPoints = editing?.points ?? null;
  const editDrawing = editing?.drawing ?? false;
  const editCenter = editing?.center ?? null;
  const editRadius = editing?.radiusMeters ?? null;
  const editTone: Tone =
    editing === null
      ? 'active'
      : editing.invalid
        ? 'invalid'
        : editing.isActive
          ? 'active'
          : 'paused';

  useEffect(() => {
    const instance = map.current;
    const group = editLayer.current;
    if (instance === null || group === null) return;
    group.clearLayers();
    preview.current = null;
    if (editShape === null) return;
    const { t: tr, locale: lc } = words.current;
    const live = (): AreasMapEditing | null => current.current.editing ?? null;
    const stroke = strokeOf(editTone);

    const nudge = (marker: L.Marker, event: KeyboardEvent): L.LatLng | null => {
      const step = NUDGE[event.key];
      if (step === undefined) return null;
      event.preventDefault();
      event.stopPropagation();
      const scale = event.shiftKey ? 10 : 1;
      const px = instance.latLngToContainerPoint(marker.getLatLng());
      return instance.containerPointToLatLng(
        L.point(px.x + step[0] * scale, px.y + step[1] * scale),
      );
    };

    if (editShape === 'circle') {
      if (editCenter === null) return;
      const circle =
        editRadius !== null && editRadius > 0
          ? L.circle(ll(editCenter), {
              ...pathStyle(editTone, true),
              pane: EDIT_PANE,
              radius: editRadius,
              interactive: false,
            }).addTo(group)
          : null;
      const centre = L.marker(ll(editCenter), {
        icon: CENTER_ICON,
        draggable: true,
        keyboard: true,
        autoPan: true,
        zIndexOffset: 1000,
      }).addTo(group);
      centre.on('drag', () => circle?.setLatLng(centre.getLatLng()));
      centre.on('dragend', () => live()?.onPlaceCenter(toPoint(centre.getLatLng())));
      const element = centre.getElement();
      if (element !== undefined) {
        element.setAttribute('aria-label', tr('attendance.areas.map.center'));
        element.addEventListener('keydown', (event) => {
          const moved = nudge(centre, event);
          if (moved === null) return;
          refocus.current = { kind: 'center', index: 0 };
          live()?.onPlaceCenter(toPoint(moved));
        });
        if (refocus.current?.kind === 'center') element.focus({ preventScroll: true });
      }
      refocus.current = null;
      return;
    }

    // An outline: the shape, then the midpoints, then the corners on top.
    const ring: L.LatLng[] = (editPoints ?? []).map((p) => L.latLng(p.lat, p.lng));
    const fill =
      ring.length >= 3
        ? L.polygon(ring, {
            ...pathStyle(editTone, true),
            ...(editDrawing ? { stroke: false, fillOpacity: 0.12 } : {}),
            pane: EDIT_PANE,
            interactive: false,
          })
        : null;
    if (fill !== null && !editDrawing) {
      L.polygon(ring, {
        pane: EDIT_PANE,
        color: HALO,
        weight: 7,
        opacity: 0.9,
        fill: false,
        interactive: false,
      }).addTo(group);
    }
    fill?.addTo(group);
    const openLine = editDrawing
      ? L.polyline(ring, {
          pane: EDIT_PANE,
          color: stroke,
          weight: 3,
          interactive: false,
          lineJoin: 'round',
        }).addTo(group)
      : null;
    if (editDrawing) {
      preview.current = L.polyline([], {
        pane: EDIT_PANE,
        color: stroke,
        weight: 2,
        dashArray: '6 6',
        interactive: false,
      }).addTo(group);
    }
    /** Redraw the outline from `latlngs` while a handle is dragged. */
    const redraw = (latlngs: L.LatLng[]): void => {
      fill?.setLatLngs(latlngs);
      openLine?.setLatLngs(latlngs);
    };

    const mids: L.Marker[] = [];
    if (!editDrawing && ring.length >= 3) {
      for (const { edgeIndex, point } of edgeMidpoints(editPoints ?? [])) {
        const a = instance.latLngToContainerPoint(ring[edgeIndex] as L.LatLng);
        const b = instance.latLngToContainerPoint(ring[(edgeIndex + 1) % ring.length] as L.LatLng);
        if (a.distanceTo(b) < MIDPOINT_MIN_EDGE_PX) continue;
        const mid = L.marker(ll(point), {
          icon: MIDPOINT_ICON,
          draggable: true,
          keyboard: true,
          autoPan: true,
          zIndexOffset: 500,
        }).addTo(group);
        mid.on('drag', () => {
          redraw([...ring.slice(0, edgeIndex + 1), mid.getLatLng(), ...ring.slice(edgeIndex + 1)]);
        });
        mid.on('dragend', () => live()?.onInsertPoint(edgeIndex, toPoint(mid.getLatLng())));
        // Leaflet drops the click that ends a drag, so a click here is a plain click.
        mid.on('click', () => live()?.onInsertPoint(edgeIndex, point));
        const element = mid.getElement();
        if (element !== undefined) {
          element.setAttribute('aria-label', tr('attendance.areas.map.midpoint'));
          element.title = tr('attendance.areas.map.midpoint');
          element.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            event.stopPropagation();
            live()?.onInsertPoint(edgeIndex, point);
          });
        }
        mids.push(mid);
      }
    }

    ring.forEach((at, index) => {
      const first = editDrawing && index === 0 && ring.length >= 3;
      const vertex = L.marker(at, {
        icon: first ? FIRST_ICON : VERTEX_ICON[editTone],
        draggable: true,
        keyboard: true,
        autoPan: true,
        zIndexOffset: 1000,
      }).addTo(group);
      vertex.on('dragstart', () => {
        for (const mid of mids) mid.setOpacity(0);
      });
      vertex.on('drag', () => {
        const moved = [...ring];
        moved[index] = vertex.getLatLng();
        redraw(moved);
      });
      vertex.on('dragend', () => live()?.onMovePoint(index, toPoint(vertex.getLatLng())));
      vertex.on('click', () => {
        if (first) live()?.onFinishDrawing();
      });
      vertex.on('dblclick contextmenu', (event: L.LeafletEvent) => {
        const original = (event as L.LeafletMouseEvent).originalEvent as MouseEvent | undefined;
        if (original !== undefined) L.DomEvent.stop(original);
        live()?.onRemovePoint(index);
      });
      const element = vertex.getElement();
      if (element !== undefined) {
        element.setAttribute(
          'aria-label',
          tr('attendance.areas.map.vertex', { n: areaNumberText(index + 1, lc) }),
        );
        element.addEventListener('keydown', (event) => {
          if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault();
            event.stopPropagation();
            refocus.current = { kind: 'vertex', index: Math.max(0, index - 1) };
            live()?.onRemovePoint(index);
            return;
          }
          if (event.key === 'Enter' && first) {
            event.preventDefault();
            live()?.onFinishDrawing();
            return;
          }
          const moved = nudge(vertex, event);
          if (moved === null) return;
          refocus.current = { kind: 'vertex', index };
          live()?.onMovePoint(index, toPoint(moved));
        });
        if (refocus.current?.kind === 'vertex' && refocus.current.index === index) {
          element.focus({ preventScroll: true });
        }
      }
    });
    refocus.current = null;
  }, [editShape, editPoints, editDrawing, editCenter, editRadius, editTone, zoom]);

  // A click on the map places something while drawing: a crosshair says so, and a double click
  // closes the outline rather than zooming in.
  useEffect(() => {
    const instance = map.current;
    if (instance === null) return;
    instance.getContainer().style.cursor = placing ? 'crosshair' : '';
    const drawingOutline = editShape === 'polygon' && editDrawing;
    if (drawingOutline) instance.doubleClickZoom.disable();
    else instance.doubleClickZoom.enable();
  }, [placing, editShape, editDrawing]);

  // ── The marker ────────────────────────────────────────────────────────────
  const marker = props.marker ?? null;
  const markerLat = marker?.lat ?? null;
  const markerLng = marker?.lng ?? null;
  const markerAccuracy = marker?.accuracyMeters ?? null;
  useEffect(() => {
    const group = markerLayer.current;
    if (group === null) return;
    group.clearLayers();
    if (markerLat === null || markerLng === null) return;
    if (markerAccuracy !== null && markerAccuracy > 0) {
      L.circle([markerLat, markerLng], {
        pane: MARKER_PANE,
        radius: markerAccuracy,
        color: MARKER,
        weight: 1,
        opacity: 0.8,
        fillColor: MARKER,
        fillOpacity: 0.12,
        interactive: false,
      }).addTo(group);
    }
    L.marker([markerLat, markerLng], {
      icon: MARKER_ICON,
      interactive: false,
      keyboard: false,
      zIndexOffset: 2000,
    }).addTo(group);
  }, [markerLat, markerLng, markerAccuracy]);

  // ── Moving the view ───────────────────────────────────────────────────────
  const focusSeq = props.focus?.seq ?? null;
  useEffect(() => {
    const instance = map.current;
    const focus = current.current.focus;
    if (instance === null || focus === null || focus === undefined) return;
    placed.current = true;
    if (focus.kind === 'point') {
      instance.setView(
        [focus.lat, focus.lng],
        focus.zoom ?? Math.max(POINT_ZOOM, instance.getZoom()),
      );
    } else if (focus.kind === 'area') {
      fitArea(focus.areaId);
    } else {
      fitAll(true);
    }
  }, [focusSeq]);

  // The default view, once: every area (and the marker), when there first is one to fit.
  const autoFit = props.autoFit ?? true;
  const fittable = props.areas.length > 0 || marker !== null;
  useEffect(() => {
    if (!autoFit || placed.current || !fittable || map.current === null) return;
    placed.current = true;
    fitAll(false);
  }, [autoFit, fittable]);

  return (
    <div
      className={cn(
        'relative isolate overflow-hidden rounded-xl border border-slate-200 bg-[#f2efe9] dark:border-slate-700',
        props.className,
      )}
    >
      <div
        ref={host}
        dir="ltr"
        role="application"
        aria-label={props.ariaLabel ?? t('attendance.areas.map.aria')}
        className="h-full w-full bg-[#f2efe9]"
      />
      {tilesFailed && (
        <div className="pointer-events-none absolute inset-x-0 top-2 z-[1000] flex justify-center px-3">
          <p
            role="status"
            className="rounded-lg bg-white/95 px-3 py-1.5 text-xs font-medium text-red-700 shadow"
          >
            {t('attendance.areas.map.tilesFailed')}
          </p>
        </div>
      )}
    </div>
  );
}

export default AreasMap;
