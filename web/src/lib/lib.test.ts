import { describe, expect, it } from 'vitest';
import { errorText, type User } from './api';
import { matchCommand } from './commands';
import { clock, distance, niceScale, timeAgo } from './format';
import { workGroups } from './navigation';
import { tilesAround } from './tiles';

describe('matchCommand', () => {
  it.each([
    ['Go home', '/'], ['open lost and found', '/lost-found'], ['show me the map please', '/map'],
    ['I need an ambulance', '/sos'], ['open the medical dashboard', '/medical'], ['रास्ता दिखाओ', '/map'],
    ['report a problem', '/report'], ['मौसम कैसा है', '/conditions'], ['open my space', '/account'],
    ['open chat', 'assistant'], ['sing a song', null], ['homework', null],
  ])('%s -> %s', (spoken, path) => expect(matchCommand(spoken)).toBe(path));
});

describe('format', () => {
  it('uses round axis steps', () => {
    expect(niceScale(704)).toEqual({ top: 800, step: 200 });
    expect(niceScale(7)).toEqual({ top: 8, step: 2 });
    expect(niceScale(0)).toEqual({ top: 1, step: 1 });
  });
  it('writes short values', () => {
    expect([distance(540), distance(8022), clock(75)]).toEqual(['540 m', '8.0 km', '1:15']);
    const now = Date.parse('2026-01-01T12:00:00Z');
    expect(timeAgo('2026-01-01T11:55:00Z', now)).toBe('5 min ago');
    expect(timeAgo(null)).toBe('never');
  });
});

describe('errorText', () => {
  it('explains field problems and hides server internals', () => {
    expect(errorText([{ loc: ['body', 'contact_phone'], msg: 'too short' }], 422)).toBe('contact phone: too short');
    expect(errorText(undefined, 500)).toMatch(/server had a problem/);
    expect(errorText('Wrong email or password', 401)).toBe('Wrong email or password');
  });
});

it('the staff menu holds only what the role may open', () => {
  const menu = (permissions: string[]) => workGroups({ role: 'volunteer', permissions } as unknown as User)
    .flatMap((group) => group.items.map((item) => item.to));
  expect(menu(['cases.view', 'incidents.work'])).toEqual(['/lost-found?tab=review', '/incidents', '/doctor']);
  expect(menu([])).toEqual([]);
  expect(workGroups(null)).toEqual([]);
});

it('offline tiles cover the area around a point at every zoom level', () => {
  const tiles = tilesAround([25.4266, 81.8876], 5);
  const near = tiles.filter(([z]) => z === 14);
  expect(tiles[0]).toEqual([0, 0, 0]);
  expect(near).toContainEqual([14, 11918, 6994]);
  expect(near.length).toBeLessThan(60);
});
