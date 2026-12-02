import { attract, connectEnds, indexEdges } from './magnetic-joins';
import { describe, it, expect } from 'vitest';
import { newSpace, decodeSpace } from './manifest';
import { cutPaper, resolveMembers, propose, type BodyRow } from './composition';
import { spaceSession } from './resource';
const rows = 'ABCDEF'.split('').map(body);
function body(id: string): BodyRow {
  return {
    blockId: id,
    placementId: 'p' + id,
    placement: 'runtime' + id,
    parent: 'page',
  };
}
function fixture() {
  const m = newSpace('Letters', 'source');
  return cutPaper(m, m.surfaces[0], rows, 3, 200);
}
describe('spatial composition', () => {
  it('preserves provenance through another cut and a nonhistorical join', () => {
    const first = fixture(),
      m = cutPaper(first, first.surfaces[0], rows, 1, 80);
    const g = m.composition!.groups[0],
      [a, b, c] = g.sections.map((s) => s.id);
    expect(g.original.map((r) => r.blockId)).toEqual([...'ABCDEF']);
    expect(g.sections[1].bottom).toBe(first.composition!.groups[0].cuts[0].upperEdge);
    const alternative = propose(g, a, c, true);
    expect(alternative.proposed).toEqual([a, c, b]);
    expect(alternative.joins).toEqual([{ a, b: c }]);
    expect(resolveMembers(g, [rows[5], ...rows.slice(0, 5)]).canonical).toEqual([c, a, b, c]);
    expect(decodeSpace(JSON.parse(JSON.stringify(m)))).toEqual(m);
    expect(() => propose(g, a, a, true)).toThrow();
  });
  it('resolves interior insertions, external moves, missing boundaries and ambiguous additions without changing the file', () => {
    const m = fixture(),
      g = m.composition!.groups[0],
      [a, b] = g.sections.map((s) => s.id);
    const bytes = JSON.stringify(m),
      n = body('new'),
      gap = body('gap');
    const resolved = resolveMembers(g, [rows[0], n, rows[1], gap, ...rows.slice(3)]);
    expect(resolved.members.get(a)?.map((r) => r.blockId)).toEqual(['A', 'new', 'B']);
    expect(resolved.members.get(b)?.map((r) => r.blockId)).toEqual(['D', 'E', 'F']);
    expect(resolved.unassigned).toEqual([gap]);
    expect(JSON.stringify(m)).toBe(bytes);
    expect(resolveMembers(g, [...rows.slice(3), ...rows.slice(0, 3)]).canonical).toEqual([b, a]);
  });
  it('rejects corrupt edge pairs, double membership, invalid sequence and missing junctions', () => {
    for (const damage of [
      (g: any) => (g.cuts[0].upperEdge = 'missing'),
      (g: any) => g.sections[1].members.push(g.sections[0].members[0]),
      (g: any) => g.proposed.reverse().fill(g.proposed[0]),
      (g: any) => g.joins.push({ a: g.proposed[0], b: 'absent' }),
    ]) {
      const m = fixture();
      damage(m.composition!.groups[0]);
      expect(() => decodeSpace(m)).toThrow();
    }
    const m = fixture();
    m.composition!.junctions.push({
      id: 'j',
      a: 'a',
      b: 'b',
      direction: 'right',
    });
    expect(() => decodeSpace(m)).toThrow();
  });
  it('keeps one cut per spatial undo step and preserves earlier schema versions', () => {
    const m = newSpace('Original', 'letter'),
      s = spaceSession(m);
    s.change('Cut scroll', cutPaper(m, m.surfaces[0], rows, 1, 90));
    const ids = s.state().surfaces.map((s) => s.id);
    s.undo();
    expect(s.state()).toBe(m);
    s.redo();
    expect(s.state().surfaces.map((s) => s.id)).toEqual(ids);
  });
});

describe('magnetic cut edges', () => {
  function edges() {
    const m = fixture(),
      twice = cutPaper(m, m.surfaces[0], rows, 1, 80);
    const group = twice.composition!.groups[0],
      ids = group.sections.map((s) => s.id);
    return { group, ids, index: indexEdges(group) };
  }
  const box = (x: number, y: number) => ({ x, y, width: 80, height: 100 });
  it.each([0.25, 0.8, 1, 2.5])(
    'uses screen pixels for range, progressive attraction and capture at %sx',
    (scale) => {
      const {
        ids: [a, b],
        index,
      } = edges();
      const pull = (distance: number, radius = 48) =>
        attract(b, box(distance / scale, 100), scale, radius, index, [a], () => box(0, 0));
      expect(pull(49)).toBeUndefined();
      expect(pull(40)!.snapped).toBe(false);
      const fraction = (distance: number) => 1 - (pull(distance)!.bounds.x * scale) / distance;
      expect(fraction(20)).toBeGreaterThan(fraction(40));
      expect(pull(10)).toMatchObject({ a, b, snapped: true, bounds: { x: 0, y: 100 } });
      expect(pull(30, 24)).toBeUndefined();
    },
  );
  it('prefers the surviving historical mate, independent of traversal order, and attracts from either side', () => {
    const {
      ids: [a, b, c],
      index,
    } = edges();
    const pull = (targets: string[]) => attract(c, box(22, 100), 1, 48, index, targets, () => box(0, 0))!;
    expect(pull([a, b]).a).toBe(b);
    expect(pull([b, a]).a).toBe(b);
    expect(pull([b]).bounds.x).toBeLessThan(pull([a]).bounds.x);
    expect(attract(b, box(6, 0), 1, 48, index, [c], () => box(0, 100))).toMatchObject({
      a: b,
      b: c,
      snapped: true,
      bounds: { x: 0, y: 0 },
    });
    expect(
      attract(b, box(0, 0), 1, 48, index, ['foreign'], () => {
        throw Error('Unrelated geometry read');
      }),
    ).toBeUndefined();
    expect(attract(c, box(36, 136), 1, 48, index, [a], () => box(0, 0))).toBeUndefined();
  });
  it('holds a snapped seam through a wider band and leaves occupied edges alone', () => {
    const {
      ids: [a, b, c],
      group,
      index,
    } = edges();
    const test = (dx: number, latch?: { a: string; b: string }) =>
      attract(c, box(dx, 100), 1, 48, index, [a], () => box(0, 0), latch);
    expect(test(15)?.snapped).toBe(false);
    expect(test(15, { a, b: c })?.snapped).toBe(true);
    expect(test(20, { a, b: c })?.snapped).toBe(false);
    const joined = indexEdges(connectEnds(group, { a, b }));
    expect(attract(c, box(0, 100), 1, 48, joined, [a], () => box(0, 0))).toBeUndefined();
    expect(attract(b, box(20, 100), 1, 48, joined, [a], () => box(0, 0))).toBeUndefined();
  });
  it('preserves intact chains, edge identities and canonical membership when inserting an upper Section', () => {
    const {
      ids: [a, b, c],
      group,
    } = edges();
    const chain = connectEnds(group, { a: c, b });
    const joined = connectEnds(chain, { a, b: c });
    expect(joined.proposed).toEqual([a, c, b]);
    expect(joined.joins).toEqual([
      { a: c, b },
      { a, b: c },
    ]);
    expect(joined.cuts).toBe(group.cuts);
    expect(joined.sections).toBe(group.sections);
    expect(resolveMembers(joined, rows).canonical).toEqual([a, b, c]);
  });
});
