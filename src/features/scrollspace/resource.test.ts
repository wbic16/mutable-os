import { afterEach, expect, it, vi } from 'vitest';
import { decodeSpace, newSpace } from './manifest';
import { spaceSession } from './resource';
afterEach(() => vi.unstubAllGlobals());
it('accepts an empty Space and refuses dangling identities, nonfinite coordinates and unsupported features', () => {
  expect(decodeSpace(newSpace('Empty')).principalOccurrenceId).toBeUndefined();
  const m = newSpace('Letters', 'id', 'letters/document.ink');
  for (const value of [
    { ...m, principalOccurrenceId: 'missing' },
    { ...m, resources: [] },
    { ...m, schemaVersion: 5 },
    { ...m, document: {} },
    { ...m, surfaces: [{ ...m.surfaces[0], x: Infinity }] },
    { ...m, resources: [{ ...m.resources[0], locationHint: '../lost.ink' }] },
  ])
    expect(() => decodeSpace(value)).toThrow();
});
it('captures the saved state during I/O, rejects overlapping writes and preserves history when a save conflicts', async () => {
  let respond!: (value: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve;
        }),
    ),
  );
  const s = spaceSession(newSpace('Letters', 'id')),
    loc = { folder: '.', filename: 'Letters.scroll' };
  s.move(-16, -24);
  s.move(-16, -24);
  const first = s.save(loc);
  await expect(s.save(loc)).rejects.toThrow('progress');
  s.move(-40, 10);
  respond(Response.json({ Success: true, Data: { hash: 'saved-generation' } }));
  await first;
  expect(s.dirty()).toBe(true);
  s.undo();
  expect(s.dirty()).toBe(false);
  s.redo();
  expect(s.dirty()).toBe(true);
  const conflict = s.save(loc);
  respond(Response.json({ Success: false, Error: 'Conflict' }, { status: 409 }));
  await expect(conflict).rejects.toThrow('Conflict');
  expect(s.binding()?.hash).toBe('saved-generation');
  s.undo();
  s.undo();
  expect(s.state().surfaces[0].x).toBe(0);
});

it('reconciles a published capture after a lost reply before saving intervening edits', async () => {
  const m = newSpace('Letters', 'id'),
    s = spaceSession(m),
    location = { folder: '.', filename: 'Letters.scroll' };
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('Connection closed'))
    .mockResolvedValueOnce(Response.json({ Success: true, Data: { manifest: m, hash: 'first' } }))
    .mockResolvedValueOnce(Response.json({ Success: true, Data: { hash: 'second' } }));
  vi.stubGlobal('fetch', fetch);
  await expect(s.save(location)).rejects.toThrow('Connection closed');
  s.move(64, -32);
  await s.save(location);
  expect(JSON.parse(fetch.mock.calls[2][1].body).expectedHash).toBe('first');
  expect(s.dirty()).toBe(false);
  expect(s.binding()?.hash).toBe('second');
});

it('migrates a single authored paper without publishing and independently histories repeated occurrences', () => {
  const current = newSpace('Archive', 'a'),
    seed = current.surfaces[0];
  const { presentation, ...oldPaper } = seed;
  const legacy = { ...current, schemaVersion: 1, surfaces: [{ ...oldPaper, x: -420, y: 35, z: 7 }] };
  const m = decodeSpace(legacy),
    s = spaceSession(m, { location: { folder: '.', filename: 'Archive.scroll' }, hash: 'old' });
  expect(s.dirty()).toBe(false);
  expect(legacy.surfaces[0]).not.toHaveProperty('presentation');
  expect(m.surfaces[0]).toMatchObject({ id: seed.id, x: -420, z: 7, presentation: { mode: 'unfurled' } });
  const id = s.addOccurrence('a', 'a.ink', -1, -2, 'resource-card');
  s.update(id, 'Unfurl', { type: 'document-scroll', presentation: { mode: 'unfurled' } });
  s.update(id, 'Constrain', { presentation: { mode: 'constrained', height: 350 } });
  s.move(35, 50, id);
  expect(s.state().surfaces[0]).toEqual(m.surfaces[0]);
  expect(s.state().resources).toHaveLength(1);
  s.remove(seed.id);
  expect(s.state().principalOccurrenceId).toBeUndefined();
  expect(s.state().surfaces[0]).toMatchObject({
    id,
    x: 35,
    y: 50,
    presentation: { mode: 'constrained', height: 350 },
  });
  s.undo();
  s.undo();
  s.undo();
  s.undo();
  s.undo();
  expect(s.dirty()).toBe(false);
  s.redo();
  expect(s.state().surfaces[1]).toMatchObject({ id, type: 'resource-card' });
  for (const invalid of [
    { ...m, surfaces: [seed, seed] },
    { ...m, resources: [...m.resources, ...m.resources] },
    { ...m, surfaces: [{ ...seed, presentation: { mode: 'constrained', height: -1 } }] },
  ])
    expect(() => decodeSpace(invalid)).toThrow();
});

it('keeps independent Portal placements and their occurrence identities through relink, removal and Undo', () => {
  const space = spaceSession(newSpace('Study', 'owner', 'owner.ink'));
  const first = space.placePortal('source', 'definition', 75, 120);
  const second = space.placePortal('source', 'definition', 25, 310);
  expect(first).not.toBe(second);
  const m = space.state();
  expect(decodeSpace(JSON.parse(JSON.stringify(m)))).toEqual(m);
  const portal = m.surfaces[1];
  for (const patch of [
    { portalId: '' },
    { ref: 'missing' },
    { presentation: { mode: 'unfurled' } },
    { section: 'paper-section' },
  ])
    expect(() => decodeSpace({ ...m, surfaces: [{ ...portal, ...patch }] })).toThrow();
  expect(() => decodeSpace({ ...m, schemaVersion: 6 })).toThrow();
  space.relinkPortal(first, 'source', 'replacement');
  expect(space.state().surfaces.find((s) => s.id === second)?.portalId).toBe('definition');
  space.remove(first);
  space.undo();
  expect(space.state().surfaces.find((s) => s.id === first)).toMatchObject({
    portalId: 'replacement',
    x: 75,
    y: 120,
  });
  space.undo();
  expect(space.state()).toEqual(m);
});
