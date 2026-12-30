import type { Spot } from './geo.ts';

const MAX_ZOOM = 14; // OpenFreeMap has no tiles beyond this; the map scales them up
const RADIUS_KM = 12;

export function tilesAround(centre: Spot, radiusKm = RADIUS_KM, maxZoom = MAX_ZOOM): [number, number, number][] {
  const dLat = radiusKm / 111;
  const dLon = dLat / Math.cos((centre.lat * Math.PI) / 180);
  const column = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
  const row = (lat: number, z: number) => {
    const r = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
  };
  const tiles: [number, number, number][] = [];
  for (let z = 0; z <= maxZoom; z++)
    for (let x = column(centre.lon - dLon, z); x <= column(centre.lon + dLon, z); x++)
      for (let y = row(centre.lat + dLat, z); y <= row(centre.lat - dLat, z); y++) tiles.push([z, x, y]);
  return tiles;
}
