import 'maplibre-gl/dist/maplibre-gl.css';
import * as maplibre from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState } from 'react';
import type { Spot } from '../lib/geo.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { Route } from '../lib/types.ts';
import { Note } from './ui.tsx';

maplibre.setWorkerUrl(workerUrl);

export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const EMPTY_STYLE: maplibre.StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f5efe6' } }],
};
const COLOURS = {
  me: '#0369a1',
  good: '#15803d',
  warning: '#a16207',
  serious: '#c2410c',
  critical: '#b91c1c',
  place: '#7c2d12',
  medical: '#be123c',
  neutral: '#57534e',
};

export interface MapMarker extends Spot {
  id: string;
  label: string;
  colour: keyof typeof COLOURS;
  /** Always show the label next to the dot, not only on hover. */
  named?: boolean;
  onClick?: () => void;
}

interface Props {
  centre: Spot;
  zoom?: number;
  markers: MapMarker[];
  route?: Route['geometry'] | null;
  onPick?: (spot: Spot) => void;
  /** Zoom out until every marker is visible, again whenever one is added or removed. */
  fit?: boolean;
  className?: string;
  label: string;
}

function drawRoute(map: maplibre.Map, route: Props['route']) {
  const data: GeoJSON.Feature = {
    type: 'Feature',
    properties: {},
    geometry: route ?? { type: 'LineString', coordinates: [] },
  };
  const source = map.getSource<maplibre.GeoJSONSource>('route');
  if (source) return void source.setData(data);
  map.addSource('route', { type: 'geojson', data });
  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
  map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout, paint: { 'line-color': '#fff', 'line-width': 9 } });
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout, paint: { 'line-color': '#0369a1', 'line-width': 5 } });
}

export function MapView({ centre, zoom = 13, markers, route, onPick, fit, className = 'h-96', label }: Props) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibre.Map | null>(null);
  const latest = useRef({ route, onPick });
  const [plain, setPlain] = useState(false);
  const start = useRef({ centre, zoom });

  useEffect(() => {
    latest.current = { route, onPick };
  });

  useEffect(() => {
    if (!box.current) return;
    const { centre: at, zoom: level } = start.current;
    const made = new maplibre.Map({
      container: box.current,
      style: MAP_STYLE,
      center: [at.lon, at.lat],
      zoom: level,
      attributionControl: { compact: true },
    });
    map.current = made;
    made.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
    made.on('style.load', () => drawRoute(made, latest.current.route));
    let fellBack = false;
    made.on('error', () => {
      // Without the background pictures, markers and routes are still useful.
      if (fellBack || made.isStyleLoaded() || made.getSource('route')) return;
      fellBack = true;
      setPlain(true);
      made.setStyle(EMPTY_STYLE);
    });
    made.on('click', (event) => latest.current.onPick?.({ lat: event.lngLat.lat, lon: event.lngLat.lng }));
    return () => {
      map.current = null;
      made.remove();
    };
  }, []);

  useEffect(() => {
    map.current?.easeTo({ center: [centre.lon, centre.lat] });
  }, [centre.lat, centre.lon]);

  useEffect(() => {
    if (!map.current) return;
    const placed = markers.map((marker) => {
      const pin = document.createElement(marker.onClick ? 'button' : 'div');
      pin.className = 'group flex items-center gap-1 notranslate';
      const dot = document.createElement('span');
      dot.className = 'block size-4 shrink-0 rounded-full border-2 border-white shadow';
      dot.style.background = COLOURS[marker.colour];
      const text = document.createElement('span');
      text.textContent = marker.label;
      text.className = `rounded bg-white/95 px-1.5 py-0.5 text-xs font-semibold text-stone-900 shadow whitespace-nowrap ${
        marker.named ? '' : 'hidden group-hover:block group-focus:block'
      }`;
      pin.append(dot, text);
      if (marker.onClick) {
        pin.setAttribute('aria-label', marker.label);
        pin.addEventListener('click', (event) => {
          event.stopPropagation();
          marker.onClick?.();
        });
      }
      return new maplibre.Marker({ element: pin, anchor: 'left', offset: [-8, 0] })
        .setLngLat([marker.lon, marker.lat])
        .addTo(map.current!);
    });
    return () => placed.forEach((marker) => marker.remove());
  }, [markers]);

  const members = fit ? markers.map((m) => m.id).join() : '';
  const fitted = useRef('');
  useEffect(() => {
    if (!map.current || markers.length < 2 || fitted.current === members) return;
    fitted.current = members;
    const area = new maplibre.LngLatBounds();
    markers.forEach((marker) => area.extend([marker.lon, marker.lat]));
    map.current.fitBounds(area, { padding: { top: 50, bottom: 50, left: 50, right: 120 }, maxZoom: 15, duration: 0 });
  }, [markers, members]);

  useEffect(() => {
    const made = map.current;
    if (!made) return;
    if (made.getSource('route')) drawRoute(made, route);
    if (route && route.coordinates.length > 1) {
      const area = new maplibre.LngLatBounds(route.coordinates[0], route.coordinates[0]);
      route.coordinates.forEach((point) => area.extend(point));
      made.fitBounds(area, { padding: 60, maxZoom: 16 });
    }
  }, [route]);

  return (
    <div className="space-y-2">
      {plain && <Note tone="warning">{t('The background map could not load. Markers and routes still work.')}</Note>}
      <div ref={box} role="region" aria-label={label} className={`w-full overflow-hidden rounded-2xl border border-saffron-100 ${className}`} />
    </div>
  );
}
