import { it, expect } from 'vitest';
import { parsePortalLink, portalLink } from './context';
import { initialPortalPosition } from './position';

it('round-trips only a versioned resource and block selector through plain text', () => {
  const target = {
    documentId: 'owner/β',
    blockId: 'block5',
    placementId: 'place3',
    locationHint: { folder: 'letters', filename: 'a.ink' },
  };
  const ref = portalLink(target);
  expect(parsePortalLink(ref)).toEqual(target);
  for (const invalid of [
    'ordinary text',
    ref + 'malformed',
    ref.replace('schemaVersion%22%3A1', 'schemaVersion%22%3A2'),
    ref.replace('letters', '..'),
    ref.replace('blockId', 'section'),
    ref + 'x'.repeat(16384),
  ]) {
    expect(() => parsePortalLink(invalid)).toThrow();
  }
});

it('places a new panel inside scaled margins and avoids an occupied margin', () => {
  const bound = (left: number, top: number, width: number, height: number) => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
  });
  const panels: { offsetLeft: number; offsetTop: number; offsetWidth: number; offsetHeight: number }[] = [];
  const layer = {
    clientWidth: 1200,
    clientHeight: 620,
    getBoundingClientRect: () => bound(40, 50, 600, 310),
    querySelectorAll: () => panels,
  } as unknown as HTMLElement;
  const source = { getBoundingClientRect: () => bound(220, 100, 255, 25) } as Element;
  const a = initialPortalPosition(layer, source);
  expect(a.y).toBe(100);
  expect(a.x + a.width).toBeLessThan(1200);
  panels.push({ offsetLeft: a.x, offsetTop: a.y, offsetWidth: a.width, offsetHeight: 180 });
  const b = initialPortalPosition(layer, source);
  const bottomSource = { getBoundingClientRect: () => bound(220, 340, 255, 20) } as Element;
  const bottom = initialPortalPosition(layer, bottomSource);
  expect(bottom.y + Math.ceil(layer.clientHeight * 0.3) + 72).toBeLessThanOrEqual(layer.clientHeight);
  expect(b).not.toEqual(a);
  expect(b.x + b.width <= a.x || b.x >= a.x + a.width || b.y >= a.y + 180).toBe(true);
});

it('versions durable passage and bounded sibling references independently of whole-block links', () => {
  const block = { documentId: 'one', blockId: 'p1', placementId: 'a' };
  for (const target of [
    { ...block, scope: { kind: 'passage' as const, anchorId: 'anchor', excerpt: 'same quote' } },
    { ...block, scope: { kind: 'section' as const, parentBlockId: 'page', members: ['a', 'b'] } },
  ]) {
    expect(parsePortalLink(portalLink(target))).toEqual(target);
    expect(() =>
      parsePortalLink(portalLink(target).replace('schemaVersion%22%3A2', 'schemaVersion%22%3A1')),
    ).toThrow();
  }
  expect(() =>
    portalLink({ ...block, scope: { kind: 'section', parentBlockId: 'page', members: ['a', 'a'] } }),
  ).toThrow();
});
