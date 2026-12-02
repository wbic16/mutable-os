import { describe, it, expect } from 'vitest';
import { newSpace, decodeSpace, type SpaceSurface } from './manifest';
import { spaceSession } from './resource';
import { defaultTetherStyle, tetherPath, type Tether } from './tethers';
import { chooseOccurrence } from './tether-geometry';
const link: Tether = {
  id: 'line',
  a: { binding: 'occurrence', occurrenceId: 'gone' },
  b: {
    binding: 'logical',
    target: { kind: 'passage', documentId: 'source', blockId: 'p', anchorId: 'anchor' },
  },
  label: '',
  position: 0.5,
  style: defaultTetherStyle,
  visible: true,
};
describe('Space-owned Tethers', () => {
  it('round trips unresolved references through the codec, preserves IDs and independently undoes removal', () => {
    const old = newSpace('Letters', 'source'),
      space = spaceSession(old);
    space.change('Connect', { ...old, schemaVersion: 4, tethers: [link] });
    space.remove(old.surfaces[0].id);
    expect(decodeSpace(JSON.parse(JSON.stringify(space.state()))).tethers).toEqual([link]);
    space.undo();
    space.undo();
    expect(space.state()).toBe(old);
    space.redo();
    expect(space.state().tethers?.[0].id).toBe('line');
  });
  it('validates bindings and every persisted style, and rejects tether data in earlier wire versions', () => {
    const base = newSpace('Letters');
    for (const patch of [
      { id: '' },
      { style: { ...link.style, width: Infinity } },
      { a: { ...link.a, preferredOccurrenceId: 'other' } },
      { position: -1 },
      { style: { ...link.style, font: 'url(unsafe)' } },
      { label: 'x'.repeat(2049) },
    ])
      expect(() => decodeSpace({ ...base, schemaVersion: 4, tethers: [{ ...link, ...patch }] })).toThrow();
    expect(() => decodeSpace({ ...base, schemaVersion: 3, tethers: [link] })).toThrow();
    expect(() => decodeSpace({ ...base, schemaVersion: 4, tethers: [link, link] })).toThrow();
  });
  it('retains an explicit binding, prefers the selected display occurrence, and requires a choice between visible peers', () => {
    const first = newSpace('Letters', 'source').surfaces[0],
      second = { ...first, id: 'second' };
    const records = new Map<string, SpaceSurface>([
      [first.id, first],
      ['second', second],
    ]);
    const host = { records: () => records, visible: () => [first.id, 'second'], source: () => 'source' };
    expect(chooseOccurrence(link.a, host).status).toBe('Missing occurrence');
    expect(chooseOccurrence(link.b, host).status).toMatch(/Choose/);
    expect(
      chooseOccurrence(
        {
          ...link.b,
          binding: 'logical',
          target: { kind: 'resource', documentId: 'source' },
          preferredOccurrenceId: 'second',
        },
        host,
      ).surface,
    ).toBe(second);
    expect(chooseOccurrence(link.b, { ...host, visible: () => [first.id] }).surface).toBe(first);
  });
  it('can redisplay a passage on another occurrence of the same owned note', () => {
    const paper = newSpace('Desk', 'source').surfaces[0],
      note = {
        ...paper,
        id: 'copy',
        type: 'sticky-note' as const,
        note: { noteId: 'entry' } as NonNullable<SpaceSurface['note']>,
      };
    const records = new Map([
      [paper.id, paper],
      ['copy', note],
    ]);
    const endpoint: Tether['a'] = {
      binding: 'logical',
      target: { kind: 'passage', blockId: 'para', anchorId: 'anchor', documentId: 'source', noteId: 'entry' },
      preferredOccurrenceId: 'removed',
    };
    expect(
      chooseOccurrence(endpoint, {
        records: () => records,
        source: () => 'source',
        visible: () => [paper.id, 'copy'],
      }).surface,
    ).toBe(note);
  });
  it('routes the same endpoints through all three modes in signed world space', () => {
    const a = { x: -40, y: 20 },
      b = { x: 120, y: -10 };
    expect(tetherPath(a, b, 'curved')).toBe('M-40 20 C40 20 40 -10 120 -10');
    expect(tetherPath(a, b, 'straight')).toBe('M -40 20 L 120 -10');
    expect(tetherPath(a, b, 'orthogonal')).toBe('M -40 20 H 40 V -10 H 120');
  });
});
