import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { CircleMarker, MapContainer, Marker, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';

const BaseMap = lazy(() => import('./BaseMap'));
// Old phones without WebGL get plain picture tiles, which may not be saved for offline use.
const canDrawVectors = Boolean(document.createElement('canvas').getContext('webgl2'));

export type Point = [lat: number, lon: number];

export const LEVEL_COLORS = { low: '#0aac23', moderate: '#fbb315', high: '#f18a59', critical: '#dc3c3d' } as const;

/** A labelled pin made with CSS, so no image files are needed. */
function pin(text: string, color: string) {
  const span = document.createElement('span');
  span.textContent = text;
  span.style.cssText = `display:grid;place-items:center;width:28px;height:28px;border-radius:50% 50% 50% 4px;
    transform:rotate(-45deg);background:${color};border:2px solid #fff;box-shadow:0 1px 4px #0006`;
  const inner = document.createElement('b');
  inner.textContent = text;
  inner.style.cssText = 'transform:rotate(45deg);color:#fff;font-size:12px;line-height:1';
  span.replaceChildren(inner);
  return L.divIcon({ html: span, className: '', iconSize: [28, 28], iconAnchor: [14, 32], popupAnchor: [0, -30] });
}

export function Pin({ at, text = '', color = '#0b5a73', children }:
  { at: Point; text?: string; color?: string; children?: ReactNode }) {
  return <Marker position={at} icon={pin(text, color)}>{children && <Popup>{children}</Popup>}</Marker>;
}

export function Dot({ at, color, radius = 6, label, children }:
  { at: Point; color: string; radius?: number; label?: string; children?: ReactNode }) {
  return (
    <CircleMarker center={at} radius={radius} pathOptions={{ color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 }}>
      {label && <Tooltip>{label}</Tooltip>}
      {children && <Popup>{children}</Popup>}
    </CircleMarker>
  );
}

function Fit({ points }: { points: Point[] }) {
  const map = useMap();
  const key = JSON.stringify(points);
  useEffect(() => {
    const wanted = JSON.parse(key) as Point[];
    if (wanted.length === 1) map.setView(wanted[0], Math.max(map.getZoom(), 15), { animate: false });
    else if (wanted.length) map.fitBounds(wanted, { padding: [40, 40], maxZoom: 16, animate: false });
  }, [map, key]);
  return null;
}

/** Leaflet measures its box once. Cards and side panels change size later, which leaves a grey strip. */
function FollowSize() {
  const map = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ animate: false }));
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

/** Yesterday's picture from space. Today's is only complete after the satellite has passed. */
export function SatelliteLayer() {
  const map = useMap();
  useEffect(() => {
    const before = map.getZoom();
    if (before > 9) map.setZoom(9);
    return () => { map.setZoom(before); };
  }, [map]);
  const [date] = useState(() => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10));
  return <TileLayer maxNativeZoom={9} opacity={0.85} zIndex={300} attribution={`Satellite picture of ${date}: NASA GIBS`}
    url={`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${date}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`} />;
}

export const TrafficLayer = () => <TileLayer url="/api/traffic/{z}/{x}/{y}.png" minZoom={9} maxNativeZoom={18} zIndex={310} attribution="Traffic &copy; TomTom" />;

function Clicks({ onPick }: { onPick: (point: Point) => void }) {
  useMapEvents({ click: ({ latlng }) => onPick([latlng.lat, latlng.lng]) });
  return null;
}

export default function Map({ center, zoom = 14, fit = [], onPick, className = 'h-96', children }: {
  center: Point; zoom?: number; fit?: Point[]; onPick?: (point: Point) => void; className?: string; children?: ReactNode;
}) {
  return (
    <div className={`overflow-hidden rounded-xl border border-line ${className}`}>
      <MapContainer center={center} zoom={zoom} className="h-full w-full" maxZoom={19} zoomAnimation={false}>
        {canDrawVectors ? <Suspense><BaseMap /></Suspense> : (
          <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19}
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />)}
        <FollowSize />
        <Fit points={fit} />
        {onPick && <Clicks onPick={onPick} />}
        {children}
      </MapContainer>
    </div>
  );
}
