import { MAP_STYLE } from '../components/MapView.tsx';
import type { Spot } from './geo.ts';
import { tilesAround } from './tiles.ts';

interface Style {
  sources: Record<string, { url?: string; type: string; tiles?: string[] }>;
  sprite?: string;
  glyphs?: string;
  layers: { layout?: { 'text-font'?: unknown } }[];
}

/** Fetch the map around the event once. The service worker keeps every file it sees from the map host. */
export async function saveMap(centre: Spot, onProgress: (percent: number) => void): Promise<void> {
  if (!navigator.serviceWorker?.controller) throw new Error('Reload the page once, then try again.');
  const get = async (url: string) => {
    const reply = await fetch(url);
    if (!reply.ok) throw new Error('The map service is not answering. Please try again later.');
    return reply;
  };
  const style: Style = await (await get(MAP_STYLE)).json();
  const files: string[] = [];
  for (const source of Object.values(style.sources)) {
    if (source.type !== 'vector' || !source.url) continue;
    const info: { tiles: string[] } = await (await get(source.url)).json();
    for (const [z, x, y] of tilesAround(centre))
      files.push(info.tiles[0].replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`));
  }
  if (style.sprite) for (const end of ['.json', '.png', '@2x.json', '@2x.png']) files.push(style.sprite + end);
  if (style.glyphs) {
    const fonts = new Set(style.layers.flatMap((l) => (Array.isArray(l.layout?.['text-font']) ? l.layout['text-font'] : [])));
    for (const font of fonts)
      for (const range of ['0-255', '256-511', '2304-2559'])
        if (typeof font === 'string') files.push(style.glyphs.replace('{fontstack}', encodeURIComponent(font)).replace('{range}', range));
  }
  let done = 0;
  const queue = [...files];
  const work = async () => {
    for (let url = queue.pop(); url; url = queue.pop()) {
      await fetch(url).catch(() => null); // one missing picture does not spoil the rest
      onProgress(Math.round((++done / files.length) * 100));
    }
  };
  await Promise.all(Array.from({ length: 6 }, work));
}
