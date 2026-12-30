import type { Point } from '../components/Map';
import { tilesAround } from './tiles';

export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
export const MAP_CREDIT = '<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

interface Style {
  sources: Record<string, { url?: string; type: string }>;
  sprite?: string;
  glyphs?: string;
  layers: { layout?: { 'text-font'?: unknown } }[];
}

const get = async (url: string) => {
  const reply = await fetch(url);
  if (!reply.ok) throw new Error('The map service is not answering. Please try again later.');
  return reply;
};

async function mapFiles(centre: Point): Promise<string[]> {
  const style: Style = await (await get(MAP_STYLE)).json();
  const files: string[] = [];
  for (const source of Object.values(style.sources)) {
    if (source.type !== 'vector' || !source.url) continue;
    const info: { tiles: string[] } = await (await get(source.url)).json();
    for (const [z, x, y] of tilesAround(centre)) {
      files.push(info.tiles[0].replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`));
    }
  }
  if (style.sprite) files.push(...['.json', '.png', '@2x.json', '@2x.png'].map((end) => style.sprite + end));
  const fonts = new Set(style.layers.flatMap((l) => (Array.isArray(l.layout?.['text-font']) ? l.layout['text-font'] : [])));
  for (const font of fonts) {
    if (!style.glyphs || typeof font !== 'string') continue;
    // Latin and Devanagari, the scripts on this map.
    for (const range of ['0-255', '256-511', '2304-2559']) {
      files.push(style.glyphs.replace('{fontstack}', encodeURIComponent(font)).replace('{range}', range));
    }
  }
  return files;
}

/** Fetch the map around the event and the place lists once. The service worker (public/sw.js) keeps them. */
export async function saveForOffline(centre: Point, categories: string[], onProgress: (percent: number) => void) {
  if (!navigator.serviceWorker?.controller) throw new Error('Reload the page once, then try again.');
  const pageFiles = performance.getEntriesByType('resource').map((entry) => entry.name)
    .filter((name) => new URL(name).origin === location.origin && new URL(name).pathname.startsWith('/assets/'));
  const files = [
    ...await mapFiles(centre), ...pageFiles, '/api/event', '/api/camps',
    ...categories.map((category) => `/api/places?category=${category}`),
  ];
  const queue = [...files];
  let done = 0;
  const work = async () => {
    for (let url = queue.pop(); url; url = queue.pop()) {
      await fetch(url).catch(() => null); // one missing file does not spoil the rest
      onProgress(Math.round((++done / files.length) * 100));
    }
  };
  await Promise.all(Array.from({ length: 6 }, work));
}
