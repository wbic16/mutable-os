import { emptyComposition } from '../composition';
import { vaultPath } from '../../../application/document-vault';
import { nativeDocumentSession } from '../../../persistence/native-session';
import { createSignal } from 'solid-js';
import type { ReactiveEditor } from '../../../reactive-editor/editor';
import type { Capture } from '../tether-context';
import { newSpace, type SpaceManifest } from '../manifest';
import { mark, researchContexts, waypointMenu, type Action } from './waypoints';
import { researchLibrary } from './library';
import type { Trail, Waypoint } from './model';
export function traversalSpace(
  t: Trail,
  points: Waypoint[],
  location: (id: string) => string | undefined = () => undefined,
) {
  const docs = [...new Set(points.map((w) => w.target.documentId))];
  const m = newSpace(t.title.trim() || 'Research Trail');
  m.trailId = t.id;
  m.schemaVersion = 6;
  m.tethers = [];
  m.composition = emptyComposition();
  docs.forEach((resourceId, i) => {
    const id = crypto.randomUUID(),
      ref = crypto.randomUUID();
    const hint = location(resourceId);
    m.resources.push({ kind: 'document', resourceId, ref, ...(hint ? { locationHint: hint } : {}) });
    m.surfaces.push({
      id,
      ref,
      type: 'document-scroll',
      presentation: { mode: 'unfurled' },
      x: i * 820,
      y: 0,
      width: 522,
      z: i,
    });
    m.principalOccurrenceId ??= id;
  });
  return m;
}
export function researchController(
  e: ReactiveEditor,
  h: {
    root(id?: string): string;
    activeSpace(): SpaceManifest | undefined;
    openWindow(id: string, root: string): Promise<void>;
    openSpace(m: SpaceManifest, root: string): void;
    notify(s: string): void;
  },
) {
  const libraries = new Map<string, ReturnType<typeof researchLibrary>>();
  function forRoot(root: string) {
    let lib = libraries.get(root);
    if (!lib) {
      lib = researchLibrary(root);
      libraries.set(root, lib);
    }
    return lib;
  }
  const library = () => forRoot(h.root());
  const [opened, show] = createSignal(false),
    [relink, setRelink] = createSignal<{ folder: string; id: string }>(),
    [hover, highlight] = createSignal(''),
    [current, setCurrent] = createSignal(''),
    [notice, status] = createSignal(''),
    [request, go] = createSignal<{ waypoint: Waypoint; spaceId?: string }>();
  function run(fn: () => unknown) {
    try {
      void Promise.resolve(fn()).catch((ex) => {
        status(String(ex));
        h.notify(String(ex));
      });
    } catch (ex) {
      status(String(ex));
      h.notify(String(ex));
    }
  }
  function resume(id: string) {
    library().activate(id);
    let stop = '';
    try {
      stop = sessionStorage.getItem('scroll.traverse.' + id) ?? '';
    } catch {}
    setCurrent(stop);
  }
  async function openPanel() {
    show(true);
    await library().load(true);
  }
  async function capture(action: Action, c: Capture, root: string, title: string, inScroll = true) {
    if (c.endpoint.binding !== 'logical') return;
    const doc = c.endpoint.target.documentId,
      folder = inScroll ? h.root() : h.root(doc),
      lib = forRoot(folder);
    await lib.load();
    const id = action === 'Relink Waypoint Here' ? relink()?.id : crypto.randomUUID();
    if (!id || (action === 'Relink Waypoint Here' && (relink()?.folder !== folder || !lib.waypoint(id))))
      throw Error('Select the Waypoint to relink in this vault.');
    const target = mark(e, c, root, id),
      old = lib.waypoint(id);
    const w: Waypoint = {
      kind: 'waypoint',
      version: 1,
      id,
      title,
      description: '',
      ...old,
      target,
      retired: false,
    };
    lib.put(w);
    lib.select(w.id);
    setRelink(undefined);
    if (action === 'Start Trail Here') lib.append(w, lib.start());
    else if (action === 'Add Waypoint to Trail' || (action === 'Create Waypoint' && lib.trail()))
      lib.append(w);
    if (!inScroll || !h.activeSpace()) await h.openWindow(doc, folder);
    show(true);
    status(old ? 'Waypoint relinked' : 'Waypoint created');
  }
  researchContexts.set(e, {
    browse: (doc, inScroll) =>
      run(async () => {
        if (!inScroll) await h.openWindow(doc, h.root(doc));
        await openPanel();
      }),
    relinking: () => !!relink(),
    invoke: (...args) => run(() => capture(...args)),
  });
  function keydown(ev: KeyboardEvent) {
    if (!(ev.metaKey || ev.ctrlKey) || !ev.altKey || ev.code !== 'KeyW' || ev.isComposing || ev.repeat)
      return;
    const key = ev.target instanceof Element && e.mounts.resolveElement(ev.target)?.nodeKey;
    if (!key) return;
    const action = waypointMenu(e, key, e.mounts.get(key)?.captureInlineSelection?.()).find(
      (a) => a.label === (ev.shiftKey ? 'Start Trail Here' : 'Create Waypoint'),
    );
    if (action) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      action.run?.();
    }
  }
  if (typeof window !== 'undefined') window.addEventListener('keydown', keydown, true);
  function openTrail() {
    const l = library(),
      t = l.trail();
    if (!t) return;
    const w = t.stops.flatMap((s) => l.waypoint(s.waypointId) ?? []);
    if (!w.length) throw Error('Add an available Waypoint before opening the Trail in Scroll.');
    h.openSpace(
      traversalSpace(t, w, (id) => {
        const loc = nativeDocumentSession(e).location(id);
        return loc && vaultPath(loc);
      }),
      l.folder,
    );
    show(true);
  }
  function revealPoint(w: Waypoint) {
    go(undefined);
    if (w.retired) {
      status('Retired Waypoint');
      return;
    }
    if (!h.activeSpace()?.resources.some((r) => r.resourceId === w.target.documentId)) {
      const loc = nativeDocumentSession(e).location(w.target.documentId);
      h.openSpace(
        newSpace(w.title || 'Waypoint', w.target.documentId, loc && vaultPath(loc)),
        library().folder,
      );
    }
    status('Resolving source…');
    go({ waypoint: w, spaceId: h.activeSpace()?.spaceId });
  }
  function visit(id: string) {
    const l = library(),
      t = l.trail(),
      stop = t?.stops.find((s) => s.id === id);
    if (!t || !stop) return;
    setCurrent(id);
    try {
      sessionStorage.setItem('scroll.traverse.' + t.id, id);
    } catch {}
    const w = l.waypoint(stop.waypointId);
    go(undefined);
    if (!w || w.retired) {
      status(w ? 'Retired Waypoint' : 'Missing global Waypoint');
      return;
    }
    l.select(w.id);
    if (!h.activeSpace()?.resources.some((r) => r.resourceId === w.target.documentId)) openTrail();
    revealPoint(w);
  }
  return {
    library,
    forRoot,
    opened,
    show,
    openPanel,
    current,
    resume,
    hover,
    highlight,
    request,
    visit,
    revealPoint,
    openTrail,
    notice,
    status,
    run,
    capture,
    relink: () => {
      const l = library();
      setRelink({ folder: l.folder, id: l.selected() });
      status('Select the replacement location and choose Relink Waypoint Here.');
    },
    dirty: () => [...libraries.values()].some((l) => [...l.records().keys()].some(l.dirty)),
    dispose: () => {
      researchContexts.delete(e);
      if (typeof window !== 'undefined') window.removeEventListener('keydown', keydown, true);
    },
  };
}
export type ResearchController = ReturnType<typeof researchController>;
