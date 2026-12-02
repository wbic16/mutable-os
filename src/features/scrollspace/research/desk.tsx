import { portalBlockChoices as portalRows, resolvePortalBlock as resolveBlock } from '../../portals/model';
import { createSignal, createMemo, createEffect, onCleanup, For, Show, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';
import { endpointView, type EndpointView, type GeometryHost } from '../tether-geometry';
import { tetherPath } from '../tethers';
import type { SpaceManifest, SpaceSurface } from '../manifest';
import { revealSpaceChild } from '../../liminal/presentation';
import { resolveWaypoint } from './waypoints';
import type { Stop } from './model';
import type { ResearchController } from './controller';
import { summarize, evidenceClaims, entityRelationships, type Summary, type MapItem } from './cartography';
type Mode = 'Auto' | 'Textual' | 'Structural' | 'Semantic';
const overlays = [
  'Structure',
  'Entities',
  'Claims',
  'Relationships',
  'Waypoints',
  'Trail connections',
  'Spatial connections',
] as const;
export function createResearchDesk(
  d: ResearchController,
  h: GeometryHost & {
    manifest(): SpaceManifest;
    active(): SpaceSurface | undefined;
    zoom(): number;
    editing(id: string, restore?: boolean): void;
    resolve(id: string): Promise<string | undefined>;
    title(s: SpaceSurface): string;
  },
) {
  const e = h.editor,
    l = d.library,
    [mode, setMode] = createSignal<Mode>('Auto');
  const [layers, toggle] = createStore(
    Object.fromEntries(overlays.map((k) => [k, true])) as Record<(typeof overlays)[number], boolean>,
  );
  const level = () =>
    mode() === 'Auto' ? (e.features.scrollGeometricRendering || h.zoom() >= 0.5 ? 'Textual' : h.zoom() >= 0.28 ? 'Structural' : 'Semantic') : mode();
  const [summaries, cache] = createStore<Record<string, Summary | undefined>>({});
  const requests = new Map<string, number>();
  const life = new AbortController();
  onCleanup(() => life.abort());
  const [work, setWork] = createSignal(0);
  let inventories = 0;
  function local(id: string, root: string) {
    const summary = summarize(e, root);
    cache(id, summary);
    setWork(++inventories);
    return summary;
  }
  async function refresh(s: SpaceSurface) {
    const id = h.source(s),
      ticket = (requests.get(id) ?? 0) + 1;
    requests.set(id, ticket);
    const root = await h.resolve(id);
    if (life.signal.aborted || requests.get(id) !== ticket || !root) return;
    const summary = local(id, root);
    if (e.features.sqliteKnowledge && e.features.sqliteSemanticServices) {
      try {
        const results = await Promise.allSettled([
          evidenceClaims(l().folder, id, life.signal),
          entityRelationships(l().folder, summary.items, life.signal),
        ]);
        const claims = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
        if (results.some((r) => r.status === 'rejected') && !life.signal.aborted)
          d.status('Some saved knowledge could not be loaded.');
        if (!life.signal.aborted && requests.get(id) === ticket && claims.length)
          cache(id, 'items', [
            ...summary.items,
            ...claims.filter((c) => !summary.items.some((i) => i.id === c.id)),
          ]);
      } catch {
        if (!life.signal.aborted) d.status('Saved knowledge unavailable. Showing source annotations.');
      }
    }
  }
  const spaceId = createMemo(() => h.manifest().spaceId),
    trailId = createMemo(() => h.manifest().trailId);
  const trail = () => l().trail(trailId() ?? '');
  createEffect(() => {
    const id = trailId();
    if (id)
      untrack(() =>
        d.run(async () => {
          await l().load();
          if (!life.signal.aborted) {
            d.resume(id);
            if (!l().trail(id)) d.status('Saved Trail unavailable in this vault.');
          }
        }),
      );
  });
  const index = createMemo(() => {
    const byDoc = new Map<string, Set<string>>(),
      visits = new Map<string, number[]>();
    const whole = new Map<string, string[]>(),
      byStop = new Map<string, string>(),
      routes = new Map<string, Set<string>>();
    const edges = new Map<string, { a: Stop; b: Stop; text?: string }[]>();
    const t = trail(),
      jots = new Map(t?.jottings.map((j) => [j.from + j.to, j.text]));
    t?.stops.forEach((s, i) => {
      const w = l().waypoint(s.waypointId);
      if (!w || w.retired) return;
      const doc = w.target.documentId;
      byStop.set(s.id, w.id);
      if (w.target.kind === 'resource' && !visits.has(w.id)) {
        if (!whole.has(doc)) whole.set(doc, []);
        whole.get(doc)!.push(w.id);
      }
      const previous = t.stops[i - 1],
        from = previous && l().waypoint(previous.waypointId);
      if (from && !from.retired) {
        if (!edges.has(from.id)) edges.set(from.id, []);
        edges.get(from.id)!.push({ a: previous, b: s, text: jots.get(previous.id + s.id) });
        if (from.target.documentId !== doc) {
          if (!routes.has(from.target.documentId)) routes.set(from.target.documentId, new Set());
          routes.get(from.target.documentId)!.add(doc);
        }
      }
      if (!byDoc.has(doc)) byDoc.set(doc, new Set());
      byDoc.get(doc)!.add(w.id);
      if (!visits.has(w.id)) visits.set(w.id, []);
      visits.get(w.id)!.push(i + 1);
    });
    return { byDoc, visits, whole, byStop, edges, routes };
  });
  // Mount/release and marker identity changes are the only reasons to refresh incidence.
  // Per-character DOM mutations are outside this observer's attribute filter.
  const [mountedMarkers, setMountedMarkers] = createSignal<string[]>([]);
  createEffect(() => {
    if (!trailId()) return;
    const port = h.port();
    let frame = 0;
    const sample = () => {
      frame = 0;
      const ids = new Set<string>();
      for (const el of port.querySelectorAll<HTMLElement>('[data-local-waypoint]'))
        el.dataset.localWaypoint?.split(' ').forEach((id) => ids.add(id));
      setMountedMarkers((old) =>
        old.length === ids.size && old.every((id) => ids.has(id)) ? old : [...ids],
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(sample);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(port, { attributes: true, attributeFilter: ['data-local-waypoint'], subtree: true });
    const stop = e.mounts.subscribe(schedule, schedule);
    schedule();
    onCleanup(() => {
      stop();
      observer.disconnect();
      cancelAnimationFrame(frame);
    });
  });
  const visiblePoints = createMemo(() => {
    if (!layers.Waypoints && !layers['Trail connections']) return [];
    const idx = index(),
      set = new Set<string>();
    if (!idx.byDoc.size) return [];
    for (const id of h.visible()) {
      const s = h.records().get(id);
      if (s && s.type !== 'portal') for (const w of idx.whole.get(h.source(s)) ?? []) set.add(w);
    }
    for (const w of mountedMarkers()) if (idx.visits.has(w)) set.add(w);
    return [...set];
  });
  const [views, setView] = createStore<Record<string, EndpointView | undefined>>({});
  const hot = createMemo(() => index().byStop.get(d.hover()));
  function Indicator(p: { id: string }) {
    const w = () => l().waypoint(p.id)!;
    const endpoint = createMemo(() => {
      const t = w().target;
      return {
        binding: 'logical' as const,
        target:
          t.kind === 'note'
            ? { kind: 'block' as const, documentId: t.documentId, blockId: t.noteId, noteId: t.noteId }
            : t,
      };
    });
    const point = endpointView(h, endpoint);
    const shown = createMemo<EndpointView>(() => {
      const view = point.view(),
        target = w().target;
      if (target.kind === 'block' || target.kind === 'passage') {
        const node = point.part()?.node;
        if (!node) return { status: 'Target not mounted' };
        const c = e.repository.state.contents[node.contentKey];
        const meta = c?.payload.metadata as { researchWaypoints?: string[] } | undefined;
        if (target.kind === 'block' && !meta?.researchWaypoints?.includes(p.id))
          return { status: 'Missing local marker' };
        if (target.kind === 'passage') {
          void c?.inlineRevision;
          const props = e.repository.residentAnnotations(node.contentKey) ?? c?.payload.standoffProperties;
          if (
            !Array.isArray(props) ||
            !props.some(
              (a) =>
                !a.isDeleted &&
                a.annotationId === target.anchorId &&
                a.metadata?.researchWaypoints?.includes(p.id),
            )
          )
            return { status: 'Missing local marker' };
        }
      }
      return view;
    });
    createEffect(() => {
      const v = shown();
      untrack(() => setView(p.id, () => v));
    });
    onCleanup(() => setView(p.id, undefined));
    const range = e.temporaryRanges.createCollection('trail-' + crypto.randomUUID());
    onCleanup(() => range.dispose());
    const key = createMemo(() => (layers.Waypoints && shown().rect ? shown().key : undefined));
    createEffect(() => {
      const k = key(),
        el = k && e.mounts.get(k)?.focusElement;
      if (el) {
        const n = Number(el.dataset.trailMarks ?? 0) + 1;
        el.dataset.trailMarks = String(n);
        el.classList.add('trail-marked');
        onCleanup(() => {
          const n = Number(el.dataset.trailMarks) - 1;
          el.dataset.trailMarks = String(n);
          if (!n) el.classList.remove('trail-marked');
        });
      }
    });
    createEffect(() => {
      const k = key(),
        el = k && e.mounts.get(k)?.focusElement;
      if (el && hot() === p.id) {
        el.classList.add('trail-emphasis');
        onCleanup(() => el.classList.remove('trail-emphasis'));
      }
    });
    createEffect(() => {
      const k = key(),
        r = point.range();
      if (k && r) {
        const n = e.node(k);
        if (!n) return;
        void e.repository.state.contents[n.contentKey]?.inlineRevision;
        untrack(() =>
          range.replace([
            {
              id: p.id,
              range: e.textRanges.snapshot(k, r.start, r.end),
              renderers: [{ id: 'passage', name: 'svg-highlight', params: { color: '#eeb558' } }],
            },
          ]),
        );
        onCleanup(() => untrack(() => range.replace([])));
      }
    });
    return (
      <Show when={layers.Waypoints && shown().rect}>
        {(rect) => (
          <g
            class="trail-pin"
            transform={'translate(' + (rect().left + 4) + ' ' + (rect().top + 9) + ')'}
            data-hot={hot() === p.id}
          >
            <circle r="11" />
            <text>{index().visits.get(p.id)?.join('·')}</text>
            <Show when={d.hover() && hot() === p.id && h.zoom() >= 0.5}>
              <text class="trail-callout" x="16" y="-14">
                {w().title.slice(0, 48)}
              </text>
            </Show>
          </g>
        )}
      </Show>
    );
  }
  const transitions = createMemo(() => {
    const shown = new Set(visiblePoints()),
      result = [];
    for (const id of shown)
      for (const edge of index().edges.get(id) ?? []) {
        if (shown.has(edge.b.waypointId)) result.push(edge);
      }
    return result;
  });
  const overviewPaths = createMemo(() => {
    const t = trail();
    if (!t || level() === 'Textual' || !layers['Trail connections']) return [];
    const shown = new Map(
      h
        .visible()
        .map((id) => h.records().get(id)!)
        .filter((s) => s && !s.note && s.type !== 'portal')
        .map((s) => [h.source(s), s]),
    );
    const links = new Map<string, string>(),
      o = h.origin();
    for (const [doc, aSurface] of shown)
      for (const target of index().routes.get(doc) ?? []) {
        const bSurface = shown.get(target);
        if (!bSurface) continue;
        const a = h.bounds(aSurface),
          b = h.bounds(bSurface);
        links.set(
          aSurface.id + bSurface.id,
          tetherPath(
            { x: a.x + a.width / 2 - o.x, y: a.y - o.y + 18 },
            { x: b.x + b.width / 2 - o.x, y: b.y - o.y + 18 },
            'curved',
          ),
        );
      }
    return [...links.values()];
  });
  function Layer() {
    return (
      <svg class="trail-layer" aria-label="Trail transitions">
        <For each={overviewPaths()}>{(path) => <path d={path} />}</For>
        <Show when={layers['Trail connections']}>
          <For each={transitions()}>
            {(edge) => {
              const ends = () => {
                const a = views[edge.a.waypointId]?.rect,
                  b = views[edge.b.waypointId]?.rect;
                return a && b
                  ? {
                      a: { x: a.right, y: (a.top + a.bottom) / 2 },
                      b: { x: b.left, y: (b.top + b.bottom) / 2 },
                    }
                  : undefined;
              };
              return (
                <Show when={ends()}>
                  {(p) => (
                    <g data-hot={d.hover() === edge.a.id || d.hover() === edge.b.id}>
                      <path d={tetherPath(p().a, p().b, 'curved')} />
                      <Show when={h.zoom() >= 0.5 && edge.text}>
                        <text x={(p().a.x + p().b.x) / 2} y={(p().a.y + p().b.y) / 2 - 5}>
                          {edge.text}
                        </text>
                      </Show>
                    </g>
                  )}
                </Show>
              );
            }}
          </For>
        </Show>
        <For each={visiblePoints()}>{(id) => <Indicator id={id} />}</For>
      </svg>
    );
  }
  let serial = 0;
  async function reveal(id: string, locate: (root: string) => ReturnType<typeof resolveWaypoint>) {
    const ticket = ++serial,
      valid = () => ticket === serial && !life.signal.aborted;
    const s =
      [...h.records().values()].find((s) => h.source(s) === id && !s.note && !s.section && s.type !== 'portal') ??
      [...h.records().values()].find((s) => h.source(s) === id && s.type !== 'portal');
    if (!s) {
      d.status('Unavailable source');
      return;
    }
    let root;
    try {
      root = await h.resolve(id);
    } catch {
      if (valid()) d.status('Unavailable source');
      return;
    }
    if (!valid()) return;
    if (!root) {
      d.status('Unavailable source');
      return;
    }
    const v = locate(root);
    d.status(v.status);
    if (!v.pk || v.status !== 'Available target') return;
    setMode('Textual');
    h.editing(s.id, false);
    for (let i = 0; i < 100 && valid() && !h.session(s.id); i++) await new Promise(requestAnimationFrame);
    const se = h.session(s.id),
      node = se?.projection.nodeForPlacement(v.pk);
    if (!valid() || !se || !node) return;
    if (v.pk === root) return;
    for (
      let child = node, parent = se.projection.parentOf(child.key);
      parent;
      child = parent, parent = se.projection.parentOf(parent.key)
    )
      revealSpaceChild(e, parent, child.key);
    await e.focus.ensureRendered(node.key, valid);
    if (!valid()) return;
    const m = e.mounts.get(node.key);
    if (!m) {
      d.status('Target is unavailable in this presentation');
      return;
    }
    e.focus.request(node.key, { reason: 'traverse-waypoint', valid });
    m.focusElement.scrollIntoView({ block: 'nearest' });
    if (v.range) m.restoreInlineSelection?.({ anchor: v.range.start, head: v.range.end });
  }
  createEffect(() => {
    const r = d.request();
    if (!r) {
      serial++;
      return;
    }
    if (r.spaceId === spaceId())
      untrack(() =>
        d.run(() => reveal(r.waypoint.target.documentId, (root) => resolveWaypoint(e, root, r.waypoint))),
      );
  });
  function sourceItem(s: SpaceSurface, item: Pick<MapItem, 'blockId' | 'placementId' | 'propertyId'>) {
    if (!item.blockId) return;
    const id = h.source(s);
    void reveal(id, (root) => {
      const rows = portalRows(
        e.repository.readState(),
        e.repository.readState().placements[root].contentKey,
        true,
      );
      const pk = resolveBlock(rows, {
        documentId: id,
        blockId: item.blockId!,
        placementId: item.placementId,
      });
      const st = e.repository.readState(),
        key = pk && st.placements[pk].contentKey;
      const props =
        key && (e.repository.residentAnnotations(key) ?? st.contents[key].payload.standoffProperties);
      const p =
        item.propertyId &&
        Array.isArray(props) &&
        props.find((v) => !v.isDeleted && v.id === item.propertyId);
      return {
        pk,
        range: p && Number.isInteger(p.start) ? { start: p.start, end: p.end + 1 } : undefined,
        status: pk ? 'Available target' : 'Deleted or ambiguous target',
      };
    });
  }
  function Overview(p: { surface: SpaceSurface }) {
    const s = () => p.surface,
      id = () => h.source(s()),
      sum = () => summaries[id()];
    createEffect(() => {
      const doc = id();
      untrack(() => {
        if (!summaries[doc]) {
          const b = e.repository.readCanonicalResourceBoundary(doc);
          if (b.status === 'ready') local(doc, b.rootPlacementKey);
        }
      });
    });
    const stops = () => [...(index().byDoc.get(id()) ?? [])];
    return (
      <section class="research-map" aria-label={level() + ' overview'}>
        <small>{level()} overview</small>
        <h3>{h.title(s())}</h3>
        <Show
          when={sum()}
          fallback={<button onClick={() => d.run(() => refresh(s()))}>Load source overview</button>}
        >
          {(data) => (
            <>
              <Show when={layers.Structure}>
                <p>
                  {data().partial ? 'Sample of ' : ''}
                  {data().paragraphs.length} paragraphs · {data().notes} notes
                </p>
                <Show when={data().divisions.length}>
                  <p>{data().divisions.slice(0, 4).join(' · ')}</p>
                </Show>
                <div class="density">
                  {data()
                    .paragraphs.slice(0, 40)
                    .map((row, i) => (
                      <button
                        title={'Paragraph ' + (i + 1) + ' · ' + row.annotations + ' annotations'}
                        style={{ width: Math.min(98, 18 + Math.sqrt(row.length) * 4) + '%' }}
                        onClick={() => sourceItem(s(), row)}
                      />
                    ))}
                </div>
              </Show>
              <Show when={level() === 'Semantic'}>
                <For each={['Entities', 'Claims', 'Relationships'] as const}>
                  {(kind) => (
                    <Show when={layers[kind] && data().items.some((i) => i.category === kind)}>
                      <h4>{kind}</h4>
                      <For
                        each={data()
                          .items.filter((i) => i.category === kind)
                          .slice(0, 6)}
                      >
                        {(item) => (
                          <button disabled={!item.blockId} onClick={() => sourceItem(s(), item)}>
                            {item.label}
                            {item.count > 1 ? ' ×' + item.count : ''}
                          </button>
                        )}
                      </For>
                    </Show>
                  )}
                </For>
                <Show when={!data().items.length}>
                  <p>No linked semantic records in this summary.</p>
                </Show>
              </Show>
            </>
          )}
        </Show>
        <Show when={layers.Waypoints}>
          <For each={stops()}>
            {(key) => (
              <p>
                ◉ {index().visits.get(key)?.join(', ')} · {l().waypoint(key)?.title}
              </p>
            )}
          </For>
        </Show>
        <button onClick={() => d.run(() => refresh(s()))}>Refresh summary</button>
        <button
          onClick={() => {
            setMode('Textual');
            h.editing(s().id);
          }}
        >
          Return to editing
        </button>
      </section>
    );
  }
  function MapSettings() {
    return (
          <div class="research-map-settings">
            <label>
              Representation{' '}
              <select
                value={mode()}
                onChange={(ev) => {
                  const m = ev.currentTarget.value as Mode;
                  setMode(m);
                  const s = h.active();
                  if (m === 'Textual' && h.zoom() < 0.5 && s) h.editing(s.id);
                }}
              >
                <For each={['Auto', 'Textual', 'Structural', 'Semantic']}>{(v) => <option>{v}</option>}</For>
              </select>
            </label>
            <For each={overlays}>
              {(k) => (
                <label>
                  <input
                    type="checkbox"
                    checked={layers[k]}
                    onChange={(ev) => toggle(k, ev.currentTarget.checked)}
                  />
                  {k}
                </label>
              )}
            </For>
          </div>
    );
  }
  function documentPoint() {
    const s = h.active();
    if (!s) return;
    const id = h.source(s);
    d.run(async () => {
      const root = await h.resolve(id);
      if (root)
        await d.capture(
          'Create Waypoint',
          {
            endpoint: {
              binding: 'logical',
              target: s.note
                ? { kind: 'note', documentId: id, noteId: s.note.noteId }
                : { kind: 'resource', documentId: id },
            },
          },
          root,
          h.title(s),
        );
    });
  }
  return {
    Layer,
    MapSettings,
    Overview,
    level,
    layers,
    work,
    documentPoint,
    marked: () => !!trail() && layers.Waypoints,
  };
}
