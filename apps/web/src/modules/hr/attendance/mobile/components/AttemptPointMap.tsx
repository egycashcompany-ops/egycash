// Where one phone punch was — a refused attempt, or an accepted punch: the point, its accuracy circle, and the areas around it.
//
// LAZY ON PURPOSE. This module pulls in Leaflet and its stylesheet, and Leaflet reads `window` the
// moment it loads — `PhonePosition` mounts it through `React.lazy` inside a `Suspense`, and
// only once it is running in a browser, so the bytes arrive when a reviewer opens an attempt and
// never before (the `BranchMapPicker` precedent).
//
// It only SHOWS: no drawing, no dragging, nothing to save. The areas are drawn for context — the
// active ones in emerald, the nearest of them heavier, since that is the one the list measured the
// distance to. If that nearest area has been paused since, it is still drawn (grey, dashed): the
// reviewer was told «350 m from X» and must be able to see X.
//
// BUILT ONCE. The `L.map` is created on mount; a prop change redraws the layers in place and the
// tiles being looked at are never torn down. It frames the point and its nearest area together
// once, and again only when what it frames changes — an areas refetch does not yank the view away
// from somebody who has panned.
//
// TILES COME FROM OPENSTREETMAP (`osm-tiles.ts`, the CSP's one allowed tile host). Helmet sends
// `no-referrer` and OSM's tile policy expects a Referer, hence the tile layer's referrer policy, as
// on the ATM map. The attribution is a licence condition and is never styled away.
//
// The map stays light in dark mode: nothing inside the frame carries a `dark:` class. `dir="ltr"`
// on Leaflet's host, because `leaflet.css` has no RTL rules. An area's name reaches the map only
// as `textContent`, never as markup.
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { type AttendanceAreaDto } from '@ecms/contracts';
import { OSM_ATTRIBUTION, OSM_TILE_URL } from '../../../../../shared/lib/osm-tiles';

export interface AttemptPointMapProps {
  /** What the map is of, for a screen reader. */
  label: string;
  point: { lat: number; lng: number; accuracyMeters: number };
  areas: readonly AttendanceAreaDto[];
  /** The area the punch was accepted in, or the attempt measured against — drawn heavier, and kept in the frame. */
  nearestAreaId: string | null;
}

/** As close as the frame goes: enough to tell which building, not which paving stone. */
const MAX_FRAME_ZOOM = 17;
/** A 3 m fix would otherwise frame a doorway; the frame never spans less than this. */
const MIN_FRAME_METERS = 60;

// Tailwind's red-600 / red-500 / emerald-600 / slate-500, as Leaflet needs them: plain colours.
const POINT = '#dc2626';
const ACCURACY = '#ef4444';
const AREA = '#059669';
const PAUSED = '#64748b';

const areaStyle = (area: AttendanceAreaDto, nearest: boolean): L.PathOptions =>
  area.isActive
    ? {
        color: AREA,
        weight: nearest ? 3 : 2,
        fillColor: AREA,
        fillOpacity: nearest ? 0.2 : 0.1,
      }
    : { color: PAUSED, weight: 2, dashArray: '6 4', fillColor: PAUSED, fillOpacity: 0.08 };

const areaLayer = (area: AttendanceAreaDto, nearest: boolean): L.Path | null => {
  const style = areaStyle(area, nearest);
  if (area.shape === 'circle') {
    if (area.center === null || area.radiusMeters === null) return null;
    return L.circle([area.center.lat, area.center.lng], { ...style, radius: area.radiusMeters });
  }
  if (area.points.length < 3) return null;
  return L.polygon(
    area.points.map((p): L.LatLngTuple => [p.lat, p.lng]),
    style,
  );
};

/** The box an area occupies — computed from its data, so it needs no map to be measured. */
const areaBox = (area: AttendanceAreaDto): L.LatLngBounds | null => {
  if (area.shape === 'circle') {
    return area.center === null || area.radiusMeters === null
      ? null
      : L.latLng(area.center.lat, area.center.lng).toBounds(area.radiusMeters * 2);
  }
  return area.points.length === 0
    ? null
    : L.latLngBounds(area.points.map((p): L.LatLngTuple => [p.lat, p.lng]));
};

const AttemptPointMap = ({
  label,
  point,
  areas,
  nearestAreaId,
}: AttemptPointMapProps): JSX.Element => {
  const host = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const drawn = useRef<L.LayerGroup | null>(null);
  /** What the view was last framed on; the same again leaves the reviewer's pan alone. */
  const framedOn = useRef<string | null>(null);
  // Where the map OPENS, captured on first render; the drawing effect frames it properly.
  const openedAt = useRef(point);

  useEffect(() => {
    const element = host.current;
    if (element === null || map.current !== null) return;
    const start = openedAt.current;
    const instance = L.map(element, { attributionControl: false }).setView(
      [start.lat, start.lng],
      MAX_FRAME_ZOOM,
    );
    L.tileLayer(OSM_TILE_URL, {
      maxZoom: 19,
      attribution: OSM_ATTRIBUTION,
      // Helmet sends `no-referrer`; OSM's policy expects a Referer (DM-28, GM-2).
      referrerPolicy: 'strict-origin-when-cross-origin',
    }).addTo(instance);
    // Only «© OpenStreetMap» — Leaflet's own prefix is a link to Leaflet. A licence condition.
    L.control.attribution({ prefix: false, position: 'bottomright' }).addTo(instance);
    drawn.current = L.layerGroup().addTo(instance);
    map.current = instance;
    // The dialog is still settling when this mounts, and its width changes with the screen: a map
    // measured once at the wrong size leaves grey bands where tiles should be.
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => instance.invalidateSize());
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      instance.remove();
      map.current = null;
      drawn.current = null;
      framedOn.current = null;
    };
    // Built once — what changes is drawn by the effect below.
  }, []);

  useEffect(() => {
    const instance = map.current;
    const group = drawn.current;
    if (instance === null || group === null) return;
    group.clearLayers();

    const shown = areas.filter((area) => area.isActive || area.id === nearestAreaId);
    // Areas first, so the point and its circle sit on top of them.
    for (const area of shown) {
      const layer = areaLayer(area, area.id === nearestAreaId);
      if (layer === null) continue;
      const name = document.createElement('span');
      name.textContent = area.name;
      layer.bindTooltip(name, { sticky: true, direction: 'top' });
      group.addLayer(layer);
    }

    const at = L.latLng(point.lat, point.lng);
    if (point.accuracyMeters > 0) {
      group.addLayer(
        L.circle(at, {
          radius: point.accuracyMeters,
          color: ACCURACY,
          weight: 1.5,
          dashArray: '4 4',
          fillColor: ACCURACY,
          fillOpacity: 0.08,
          interactive: false,
        }),
      );
    }
    group.addLayer(
      L.circleMarker(at, {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: POINT,
        fillOpacity: 1,
        interactive: false,
      }),
    );

    // The point with its accuracy, and the area it was measured against — so «350 m from X» is
    // one picture. Framed again only when one of those changes, or once the area has arrived.
    const nearest = shown.find((area) => area.id === nearestAreaId);
    const nearestBox = nearest === undefined ? null : areaBox(nearest);
    const key = `${String(point.lat)}|${String(point.lng)}|${String(point.accuracyMeters)}|${
      nearestBox === null ? '' : nearestBox.toBBoxString()
    }`;
    if (framedOn.current === key) return;
    framedOn.current = key;
    const frame = at.toBounds(Math.max(point.accuracyMeters, MIN_FRAME_METERS) * 2);
    if (nearestBox !== null) frame.extend(nearestBox);
    instance.fitBounds(frame, { padding: [24, 24], maxZoom: MAX_FRAME_ZOOM, animate: false });
  }, [point.lat, point.lng, point.accuracyMeters, areas, nearestAreaId]);

  return (
    <div
      ref={host}
      dir="ltr"
      role="region"
      aria-label={label}
      className="isolate h-72 w-full overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
    />
  );
};

export default AttemptPointMap;
