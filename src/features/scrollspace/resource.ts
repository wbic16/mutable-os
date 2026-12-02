import { createSignal } from 'solid-js';
import { emptyComposition } from './composition';
import { decodeSpace, type StickyPresentation, type SpaceSurface, type SpaceManifest } from './manifest';
import { vaultPath, type VaultLocation } from '../../application/document-vault';

async function request(action: string, body: unknown, signal?: AbortSignal) {
  const response = await fetch('/api/scrollspace/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.headers.get('content-type')?.includes('json'))
    throw Error('Space storage is unavailable.');
  const result = await response.json();
  if (!response.ok || !result.Success) {
    throw Object.assign(Error(result.Error || 'Space storage is unavailable.'), {
      status: response.status,
    });
  }
  return result.Data;
}
export async function readSpace(location: VaultLocation, signal?: AbortSignal) {
  const result = await request('open', location, signal);
  return { manifest: decodeSpace(result.manifest), hash: String(result.hash), location };
}
export interface SpaceListing {
  location: VaultLocation;
  spaceId?: string;
  title?: string;
  sourceId?: string;
  error?: string;
}
export async function listSpaces(folder: string, signal?: AbortSignal): Promise<SpaceListing[]> {
  return (await request('list', { folder }, signal)).spaces;
}

export const initialPortalSize = { width: 360, height: 240 } as const;

export function surfaceCoordinate(value: number, grid?: SpaceManifest['grid']) {
  const n = grid?.snap ? Math.round(value / grid.spacing) * grid.spacing : Math.round(value);
  return Math.max(-1e6, Math.min(1e6, n));
}

export function spaceSession(manifest: SpaceManifest, file?: { location: VaultLocation; hash: string }) {
  const [state, set] = createSignal(manifest);
  const [saved, acknowledge] = createSignal(file ? manifest : undefined);
  const [binding, bind] = createSignal(file);
  const [saving, busy] = createSignal(false);
  let uncertain: { capture: SpaceManifest; location: VaultLocation } | undefined;
  type Step = { label: string; state: SpaceManifest };
  const [past, previous] = createSignal<Step[]>([]),
    [future, next] = createSignal<Step[]>([]);
  function change(label: string, value: SpaceManifest) {
    if (value === state()) return;
    decodeSpace(value);
    previous([...past(), { label, state: state() }]);
    next([]);
    set(value);
  }
  function move(x: number, y: number, id = state().surfaces[0]?.id) {
    const m = state(),
      paper = m.surfaces.find((s) => s.id === id);
    if (!paper) return;
    x = surfaceCoordinate(x, m.grid);
    y = surfaceCoordinate(y, m.grid);
    if (x !== paper.x || y !== paper.y || paper.note?.attachment === 'relative')
      update(id, paper.note ? 'Move sticky note' : paper.type === 'portal' ? 'Move Portal' : 'Move Scroll', {
        x,
        y,
        ...(paper.note ? { note: { ...paper.note, attachment: 'fixed' } } : {}),
      });
  }
  function update(id: string, label: string, patch: Partial<Omit<SpaceSurface, 'id' | 'ref'>>) {
    const m = state();
    if (!m.surfaces.some((s) => s.id === id)) return;
    change(label, { ...m, surfaces: m.surfaces.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  }
  function addOccurrence(
    resourceId: string,
    locationHint: string,
    x: number,
    y: number,
    type: 'resource-card' | 'document-scroll',
  ) {
    const m = state(),
      existing = m.resources.find((r) => r.resourceId === resourceId);
    const resource = existing ?? {
      ref: crypto.randomUUID(),
      kind: 'document' as const,
      resourceId,
      locationHint,
    };
    const id = crypto.randomUUID();
    const coordinate = (value: number) =>
      Math.max(
        -1e6,
        Math.min(1e6, m.grid.snap ? Math.round(value / m.grid.spacing) * m.grid.spacing : Math.round(value)),
      );
    const surface: SpaceSurface = {
      id,
      ref: resource.ref,
      type,
      x: coordinate(x),
      y: coordinate(y),
      width: type === 'resource-card' ? 270 : 760,
      z: m.surfaces.reduce((z, s) => Math.max(z, s.z), -1) + 1,
      ...(type === 'document-scroll' ? { presentation: { mode: 'unfurled' as const } } : {}),
    };
    change('Add occurrence', {
      ...m,
      resources: existing ? m.resources : [...m.resources, resource],
      surfaces: [...m.surfaces, surface],
    });
    return id;
  }
  function placeNote(paper: SpaceSurface, note: StickyPresentation, x: number, y: number) {
    const m = state();
    if (!m.surfaces.some((s) => s.id === paper.id && s.type === 'document-scroll'))
      throw Error('The source paper has closed.');
    const id = crypto.randomUUID();
    change('Place sticky note', {
      ...m,
      schemaVersion: m.schemaVersion >= 4 ? m.schemaVersion : 3,
      surfaces: [
        ...m.surfaces,
        {
          id,
          type: 'sticky-note',
          ref: paper.ref,
          x: Math.round(x),
          y: Math.round(y),
          width: 288,
          z: m.surfaces.reduce((max, s) => Math.max(max, s.z), 0) + 1,
          note,
        },
      ],
    });
    return id;
  }
  function placePortal(ref: string, portalId: string, x: number, y: number) {
    const m = state(),
      id = crypto.randomUUID();
    change('Place Portal', {
      ...m,
      schemaVersion: 7,
      tethers: m.tethers ?? [],
      composition: m.composition ?? emptyComposition(),
      surfaces: [
        ...m.surfaces,
        {
          id,
          type: 'portal',
          ref,
          portalId,
          x: surfaceCoordinate(x, m.grid),
          y: surfaceCoordinate(y, m.grid),
          width: initialPortalSize.width,
          z: m.surfaces.reduce((max, s) => Math.max(max, s.z), -1) + 1,
          presentation: { mode: 'constrained', height: initialPortalSize.height },
        },
      ],
    });
    return id;
  }
  function relinkPortal(id: string, ref: string, portalId: string) {
    const m = state(),
      old = m.surfaces.find((s) => s.id === id && s.type === 'portal');
    if (!old || (old.ref === ref && old.portalId === portalId)) return;
    change('Relink Portal placement', {
      ...m,
      surfaces: m.surfaces.map((s) => (s === old ? { ...s, ref, portalId } : s)),
    });
  }
  function remove(id: string) {
    const m = state(),
      surfaces = m.surfaces.filter((s) => s.id !== id);
    if (surfaces.length === m.surfaces.length) return;
    if (m.surfaces.find(s => s.id === id)?.section) throw Error('Restore the original paper before removing this Section.');
    const used = new Set(surfaces.map((s) => s.ref));
    change('Remove occurrence', {
      ...m,
      surfaces,
      ...(m.composition ? {composition:{...m.composition,junctions:m.composition.junctions.filter(j=>j.a!==id && j.b!==id)}} : {}),
      resources: m.resources.filter((r) => used.has(r.ref)),
      principalOccurrenceId: m.principalOccurrenceId === id ? undefined : m.principalOccurrenceId,
    });
  }
  function undo() {
    const step = past().at(-1);
    if (!step) return;
    next([...future(), { label: step.label, state: state() }]);
    previous(past().slice(0, -1));
    set(step.state);
  }
  function redo() {
    const step = future().at(-1);
    if (!step) return;
    previous([...past(), { label: step.label, state: state() }]);
    next(future().slice(0, -1));
    set(step.state);
  }
  async function save(location: VaultLocation, signal?: AbortSignal) {
    if (saving()) throw Error('Space Save already in progress.');
    const capture = state();
    busy(true);
    try {
      // A lost response can race later edits. Reconcile the previous capture
      // on manual retry before sending a newer generation to the same file.
      if (uncertain) {
        try {
          const disk = await readSpace(uncertain.location, signal);
          if (JSON.stringify(disk.manifest) === JSON.stringify(uncertain.capture)) {
            bind({ location: disk.location, hash: disk.hash });
            acknowledge(uncertain.capture);
          }
        } catch (error) {
          if ((error as { status?: number }).status !== 404) throw error;
        }
        uncertain = undefined;
      }
      const baseline = binding();
      if (baseline && vaultPath(baseline.location) !== vaultPath(location))
        throw Error('Space file binding changed.');
      try {
        const result = await request(
          'save',
          { ...location, manifest: capture, expectedHash: baseline?.hash ?? null },
          signal,
        );
        signal?.throwIfAborted();
        bind({ location, hash: result.hash });
        acknowledge(capture);
      } catch (error) {
        if (!(error as { status?: number }).status || (error as { status: number }).status >= 500)
          uncertain = { capture, location };
        throw error;
      }
    } finally {
      busy(false);
    }
  }
  return {
    state,
    change,
    move,
    update,
    addOccurrence,
    placeNote,
    placePortal,
    relinkPortal,
    remove,
    binding,
    dirty: () => state() !== saved(),
    saving,
    save,
    undo,
    redo,
    undoLabel: () => past().at(-1)?.label,
    redoLabel: () => future().at(-1)?.label,
  };
}
export type SpaceSession = ReturnType<typeof spaceSession>;
