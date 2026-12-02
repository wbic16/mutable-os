// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { BlockRenderGeometry, layoutStyleChanges, visualLines } from './block-render-geometry';
import { paperDetail } from '../features/scrollspace/detail';
import { readingRuns } from './reading-runs';

it('unions wrapped, superscript and RTL fragments in physical coordinates', () => {
  const a = { x: 72, y: 4, width: 8, height: 8 },
    b = { x: 50, y: 6, width: 23, height: 16 },
    c = { x: 50, y: 29, width: 30, height: 16 };
  expect(visualLines([c, a, b, c])).toEqual([{ x: 50, y: 4, width: 30, height: 18 }, c]);
  expect(visualLines([b, { ...b, x: 91 }], true)).toHaveLength(2);
});

it('reuses layout across remounts and confines a changed stamp to one paragraph', () => {
  const cache = new BlockRenderGeometry(),
    read = vi.fn(() => [{ x: 5, y: 4, width: 80, height: 17 }]);
  for (let i = 0; i < 200; i++) cache.get(String(i), 'initial', 28, read);
  read.mockClear();
  expect(cache.get('5', 'initial', 28, read).height).toBe(28);
  cache.get('6', 'reflow', 40, read);
  expect(read).toHaveBeenCalledTimes(1);
  expect(cache.diagnostics).toEqual({ builds: 201, hits: 1, replacements: 1 });
  expect(JSON.parse(JSON.stringify(cache.get('6', 'reflow', 40, read))).lines[0].width).toBe(80);
});

it('maps code-point boundaries onto both exact Cells and compact styled runs', () => {
  const data = readingRuns('a😀b', [], [{ start: 2, classes: 'strong' }]);
  const flow = document.createElement('div');
  for (const r of data.runs) {
    const s = document.createElement('span');
    s.textContent = r.text;
    flow.append(s);
  }
  expect(data.boundary(flow, 2, false)).toEqual({ node: flow.lastChild!.firstChild, offset: 0 });
  expect(data.boundary(flow, 3, false).offset).toBe(1);
  flow.innerHTML = '<span>a</span><span>😀</span><span>b</span>';
  expect(data.boundary(flow, 1, true)).toEqual({ node: flow.children[1].firstChild, offset: 0 });
});

it('holds fidelity inside a hysteresis band and reacts to visible work', () => {
  expect(paperDetail('text', 5, 2, 12)).toBe('text');
  expect(paperDetail('proxy', 5, 2, 12)).toBe('proxy');
  expect(paperDetail('live', 7, 20, 100)).toBe('proxy');
  expect(paperDetail('text', 6.5, 2, 12, 48)).toBe('proxy');
});

it('retains both ends of a typographic range and ignores changes in paint inside it', () => {
  const bold = { 'font-weight': 'bold' } as const;
  const reference = layoutStyleChanges([
    { start: 2, style: bold },
    { start: 8, style: {} },
  ]);
  expect(
    layoutStyleChanges([
      { start: 2, style: bold },
      { start: 5, style: { ...bold, color: 'red' } },
      { start: 8, style: { color: 'blue' } },
    ]),
  ).toEqual(reference);
  expect(
    layoutStyleChanges([
      { start: 2, style: bold },
      { start: 6, style: {} },
    ]),
  ).not.toEqual(reference);
});
