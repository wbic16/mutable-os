import { describe, expect, it } from 'vitest';
import { leafBreaks } from './sticky-leaves';
import { decodeSpace, newSpace, type StickyPresentation } from './manifest';
import { spaceSession } from './resource';
import { locateNote } from './note-context';
import { decodeBlockTree } from '../../block-tree/codecs';
import { mapStandoffPropertiesForReplacement } from '../../interchange/ranges';

describe('Spatial marginalia', () => {
  it('keeps authored note placement and spatial history separate from source identity and leaf turns', () => {
    const m = newSpace('Table', 'd'),
      p = m.surfaces[0],
      desk = spaceSession(m);
    const note: StickyPresentation = {
      noteId: 'note',
      paperId: p.id,
      colour: 'sage',
      attachment: 'relative',
      connections: true,
      paperX: 0,
      paperY: 0,
      anchorY: 24,
      continuation: 'front-and-back',
      leafHeight: 200,
    };
    const id = desk.placeNote(p, note, 800, 24);
    expect(desk.state().schemaVersion).toBe(3);
    desk.move(950, -10, id);
    expect(desk.state().surfaces[1]).toMatchObject({
      id,
      x: 950,
      y: -10,
      note: { noteId: 'note', attachment: 'fixed' },
    });
    desk.undo();
    expect(desk.state().surfaces[1].note).toEqual(note);
    const bytes = JSON.stringify(desk.state());
    expect(decodeSpace(JSON.parse(bytes))).toEqual(desk.state());
    expect(() => decodeSpace({ ...desk.state(), schemaVersion: 2 })).toThrow();
    expect(() =>
      decodeSpace({
        ...desk.state(),
        surfaces: [{ ...desk.state().surfaces[1], note: { ...note, leafHeight: -1 } }],
      }),
    ).toThrow();
    desk.remove(p.id);
    expect(desk.state().resources).toEqual(m.resources);
    expect(desk.state().surfaces[0].note).toEqual(note);
  });
  it('paginates actual intrinsic bounds, keeps blocks whole, and falls back for one oversized row', () => {
    const rows = [
      { key: 'a', top: 0, bottom: 40 },
      { key: 'b', top: 46, bottom: 90 },
      { key: 'c', top: 96, bottom: 162 },
    ];
    expect(leafBreaks(rows, 90)?.map((l) => l.keys)).toEqual([['a', 'b'], ['c']]);
    expect(leafBreaks(rows, 80)?.map((l) => l.keys)).toEqual([['a'], ['b'], ['c']]);
    expect(leafBreaks(rows, 65)).toBeUndefined();
  });
  it('resolves only owned Drawer notes inside the selected resource and refuses duplicate identities', () => {
    const note = { id: 'n', type: 'standoff-editor-block', metadata: { liminalNote: true } };
    const make = (copies: number) =>
      decodeBlockTree({
        id: 'd',
        type: 'document-block',
        children: [
          {
            id: 'p',
            type: 'page-block',
            relation: {
              'liminal:east': {
                type: 'container-block',
                children: Array.from({ length: copies }, () => ({ ...note })),
              },
            },
          },
          {
            id: 'foreign',
            type: 'document-block',
            relation: { 'liminal:east': { type: 'container-block', children: [note] } },
          },
        ],
      }).state;
    const state = make(1);
    expect(locateNote(state, state.rootPlacementKey, 'n')?.edge).toBe('east');
    const missing = make(0);
    expect(locateNote(missing, missing.rootPlacementKey, 'n')).toBeUndefined();
    const duplicate = make(2);
    expect(locateNote(duplicate, duplicate.rootPlacementKey, 'n')).toBeUndefined();
  });
  it('keeps the Liminal association on endpoint corrections and retires a deleted range', () => {
    const p = { type: 'liminal/note-anchor', id: 'segment', value: 'note', start: 4, end: 7 };
    expect(mapStandoffPropertiesForReplacement([p], 7, 8, 1, [])).toEqual([p]);
    expect(mapStandoffPropertiesForReplacement([p], 4, 8, 0, [])).toEqual([]);
  });
});
