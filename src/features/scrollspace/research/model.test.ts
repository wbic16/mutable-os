import { describe, it, expect } from 'vitest';
import { decodeResearch, displaced, newTrail, setJotting, type Waypoint } from './model';
import { traversalSpace } from './controller';
import { decodeSpace } from '../manifest';
const wp = (documentId: string): Waypoint => ({
  kind: 'waypoint',
  id: crypto.randomUUID(),
  version: 1,
  title: 'Letter',
  description: '',
  retired: false,
  target: { kind: 'resource', documentId },
});
describe('independent research resources', () => {
  it('preserves displaced transition commentary by visit identity across reorder and removal', () => {
    const w = wp('a'),
      stops = [1, 2, 3].map(() => ({ id: crypto.randomUUID(), waypointId: w.id }));
    const t = setJotting({ ...newTrail(), stops }, stops[0].id, stops[1].id, 'Read together');
    for (const visits of [[stops[0], stops[2], stops[1]], stops.slice(1)])
      expect(displaced({ ...t, stops: visits })).toEqual(t.jottings);
    expect(displaced(t)).toEqual([]);
    expect(() => decodeResearch({ ...t, stops: [stops[0], stops[0]] })).toThrow();
  });
  it('gathers whole Documents once in first-visit order and persists only a Trail reference', () => {
    const a = wp('a'),
      b = wp('b'),
      t = newTrail(),
      m = traversalSpace(t, [b, a, b]);
    expect(decodeSpace(m).resources.map((r) => r.resourceId)).toEqual(['b', 'a']);
    expect(m.surfaces.map((s) => s.presentation?.mode)).toEqual(['unfurled', 'unfurled']);
    expect(m.trailId).toBe(t.id);
    expect(JSON.stringify(m)).not.toContain(a.id);
    expect(() => decodeSpace({ ...m, schemaVersion: 5 })).toThrow();
  });
  it('rejects invalid durable targets and malformed research identifiers', () => {
    const w = wp('source');
    expect(decodeResearch(w)).toBe(w);
    expect(() => decodeResearch({ ...w, id: '../paper' })).toThrow();
    expect(() =>
      decodeResearch({ ...w, target: { kind: 'passage', documentId: 'source', blockId: 'x' } }),
    ).toThrow();
  });
});
