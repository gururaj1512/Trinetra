import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { HINDI } from './hindi.ts';

const PILGRIM_FILES = [
  'App',
  ...['Assistant', 'Layout', 'MapView', 'MatchCard', 'PlacePicker', 'StatusSteps', 'ui'].map((f) => `components/${f}`),
  ...['CasePage', 'Family', 'Hazards', 'Home', 'Login', 'LostFound', 'MapPage', 'Report', 'Sos'].map((f) => `pages/${f}`),
];

/** The quoted strings inside every t(...) call. */
export function textsIn(source: string): string[] {
  const texts: string[] = [];
  for (const start of source.matchAll(/\bt\(/g)) {
    let depth = 1;
    let i = start.index + 2;
    while (depth > 0 && i < source.length) {
      const c = source[i];
      if (c === "'") {
        const end = source.indexOf("'", i + 1);
        const isCompared = /[=!]==?\s*$/.test(source.slice(0, i));
        if (!isCompared) texts.push(source.slice(i + 1, end));
        i = end;
      } else if (c === '(') depth++;
      else if (c === ')') depth--;
      i++;
    }
  }
  return texts;
}

test('every text on the public and pilgrim pages has a Hindi version', () => {
  const texts = PILGRIM_FILES.flatMap((file) => textsIn(readFileSync(`src/${file}.tsx`, 'utf8')));
  expect(texts.length).toBeGreaterThan(200);
  expect([...new Set(texts)].filter((text) => !HINDI[text])).toEqual([]);
});

test('Hindi versions keep the same placeholders', () => {
  const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
  expect(Object.entries(HINDI).filter(([en, hi]) => holes(en) !== holes(hi))).toEqual([]);
});
