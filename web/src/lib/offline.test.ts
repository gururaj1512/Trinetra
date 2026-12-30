import { expect, test } from 'vitest';
import { formatDistance, metresBetween } from './geo.ts';
import { pageFor } from './speech.ts';
import { tilesAround } from './tiles.ts';

test('the saved map covers the event and stays small', () => {
  const tiles = tilesAround({ lat: 25.4299, lon: 81.8864 }, 12, 14);
  expect(tiles).toContainEqual([14, 11918, 6994]);
  expect(tiles.length).toBeLessThan(400);
});

test('distances', () => {
  expect(metresBetween({ lat: 25, lon: 81 }, { lat: 25.01, lon: 81 })).toBeCloseTo(1112, -1);
  expect(formatDistance(847)).toBe('850 m');
  expect(formatDistance(1540)).toBe('1.5 km');
});

test('spoken commands open pages, questions do not', () => {
  expect(pageFor('Open map')).toBe('/map');
  expect(pageFor('go to disaster prediction')).toBe('/hazards');
  expect(pageFor('नक्शा खोलो')).toBe('/map');
  expect(pageFor('How do I open the map near the river')).toBeNull();
  expect(pageFor('Someone is lost')).toBeNull();
});
