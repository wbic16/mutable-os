import { createSignal } from 'solid-js';
import { decodeResearch, newTrail, type ResearchRecord, type Trail, type Waypoint } from './model';
async function request(action: string, body: unknown) {
  const response = await fetch('/api/scrollspace/research-' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || !result.Success) throw Error(result.Error || 'Research library unavailable.');
  return result.Data;
}
export function researchLibrary(folder: string) {
  const [records, set] = createSignal<Map<string, ResearchRecord>>(new Map());
  const [active, activate] = createSignal(''),
    [selected, select] = createSignal(''),
    [version, tick] = createSignal(0);
  const [unreadable, problems] = createSignal<string[]>([]);
  const saved = new Map<string, ResearchRecord>(),
    hashes = new Map<string, string>(),
    pending = new Map<string, Promise<void>>();
  let loaded = false,
    loading: Promise<void> | undefined;
  function put(v: ResearchRecord) {
    decodeResearch(v);
    set((old) => new Map(old).set(v.id, v));
  }
  function load(refresh = false): Promise<void> {
    if (loading) return loading;
    if (loaded && !refresh) return Promise.resolve();
    const base = new Map(saved);
    loading = (async () => {
      const { rows, unreadable } = await request('list', { folder });
      const map = new Map(records()),
        seen = new Set<string>();
      const clean = (id: string) =>
        !pending.has(id) && map.get(id) === saved.get(id) && saved.get(id) === base.get(id);
      for (const row of rows) {
        const v = decodeResearch(row.value);
        seen.add(v.id);
        if (clean(v.id) && hashes.get(v.id) !== row.hash) {
          saved.set(v.id, v);
          hashes.set(v.id, row.hash);
          map.set(v.id, v);
        }
      }
      for (const id of base.keys())
        if (!seen.has(id) && clean(id)) {
          saved.delete(id);
          hashes.delete(id);
          map.delete(id);
        }
      problems(unreadable);
      set(map);
      loaded = true;
    })().finally(() => {
      loading = undefined;
    });
    return loading;
  }
  async function save(id: string) {
    if (pending.has(id)) return pending.get(id);
    const value = records().get(id);
    if (!value || saved.get(id) === value) return;
    const p = request('save', { folder, value, expectedHash: hashes.get(id) ?? null })
      .then((r) => {
        hashes.set(id, r.hash);
        saved.set(id, value);
        tick((x) => x + 1);
      })
      .finally(() => pending.delete(id));
    pending.set(id, p);
    return p;
  }
  function trail(id = active()) {
    const v = records().get(id);
    return v?.kind === 'trail' ? v : undefined;
  }
  function waypoint(id: string) {
    const v = records().get(id);
    return v?.kind === 'waypoint' ? v : undefined;
  }
  function start() {
    const t = newTrail();
    put(t);
    activate(t.id);
    return t;
  }
  function append(w: Waypoint, t = trail(), at = t?.stops.length ?? 0) {
    if (!t) t = start();
    const stops = t.stops.slice();
    stops.splice(at, 0, { id: crypto.randomUUID(), waypointId: w.id });
    put({ ...t, stops });
    select(w.id);
  }
  const dirty = (id: string) => {
    version();
    return saved.get(id) !== records().get(id);
  };
  return {
    folder,
    records,
    unreadable,
    put,
    load,
    save,
    dirty,
    active,
    activate,
    selected,
    select,
    trail,
    waypoint,
    start,
    append,
    waypoints: () => [...records().values()].filter((v): v is Waypoint => v.kind === 'waypoint'),
    trails: () => [...records().values()].filter((v): v is Trail => v.kind === 'trail'),
  };
}
export type ResearchLibrary = ReturnType<typeof researchLibrary>;
