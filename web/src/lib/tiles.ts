import type { Point } from '../components/map/Map';

const MAX_ZOOM = 14; // OpenFreeMap has no tiles beyond this; the map scales them up
const RADIUS_KM = 12;

/** Every map tile within a radius, for all zoom levels. */
export function tilesAround([lat, lon]: Point, radiusKm = RADIUS_KM, maxZoom = MAX_ZOOM): [number, number, number][] {
  const dLat = radiusKm / 111;
  const dLon = dLat / Math.cos((lat * Math.PI) / 180);
  const column = (x: number, z: number) => Math.floor(((x + 180) / 360) * 2 ** z);
  const row = (y: number, z: number) => {
    const r = (y * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
  };
  const tiles: [number, number, number][] = [];
  for (let z = 0; z <= maxZoom; z++)
    for (let x = column(lon - dLon, z); x <= column(lon + dLon, z); x++)
      for (let y = row(lat + dLat, z); y <= row(lat - dLat, z); y++) tiles.push([z, x, y]);
  return tiles;
}
