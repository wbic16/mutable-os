import type { CanvasBoundsPreview } from '../canvas/interactions';
import {
  attract,
  connectEnds,
  defaultMagneticRadius,
  indexEdges,
  thresholds,
  type Attraction,
} from './magnetic-joins';
import { surfaceCoordinate } from './resource';
import { portalStart } from '../portals/bounded';
import { resolvePortalBlock } from '../portals/model';
import { createEffect, createMemo, createSignal, For, mapArray, onCleanup, Show, untrack } from 'solid-js';
import type { RetainedDocumentSession } from '../../application/document-sessions';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import type { SpaceSurface } from './manifest';
import type { SpaceSession } from './resource';
import {
  bodyInventory,
  cutPaper,
  emptyComposition,
  propose,
  resolveMembers,
  withComposition,
  type BodyRow,
  type Composition,
  type Group,
  type Direction,
} from './composition';
type Bounds = { x: number; y: number; width: number; height: number };
export const compositionWork = new WeakMap<
  HTMLElement,
  { inventories: number; paths: number; magneticCandidates: number }
>();
type Host = {
  editor: ReactiveEditor;
  space: SpaceSession;
  port(): HTMLElement;
  active(): string | undefined;
  session(id: string): RetainedDocumentSession | undefined;
  bounds(s: SpaceSurface): Bounds;
  origin(): { x: number; y: number };
  visible(): readonly string[];
  scale(): number;
  reveal(id: string): void;
  select(id: string): void;
  notify(message: string): void;
  composing(): boolean;
  preview(): CanvasBoundsPreview | undefined;
  west(s: SpaceSurface): number;
};
export function createCompositionDesk(h: Host) {
  const m = h.space.state,
    c = createMemo(() => m().composition ?? emptyComposition()),
    groups = createMemo(() => c().groups);
  const surfaces = createMemo(() => m().surfaces),
    byId = createMemo(() => new Map(surfaces().map((s) => [s.id, s]))),
    selected = () => byId().get(h.active() ?? '');
  const [panel, show] = createSignal(false),
    [target, setTarget] = createSignal(''),
    [direction, orient] = createSignal<Direction>('right'),
    [hover, highlight] = createSignal('');
  const work = { inventories: 0, paths: 0, magneticCandidates: 0 };
  createEffect(() => {
    const port = h.port();
    if (port) {
      compositionWork.set(port, work);
      onCleanup(() => compositionWork.delete(port));
    }
  });
  const scans = mapArray(groups, (g) => {
    const session = createMemo(() => g.sections.map((s) => h.session(s.id)).find(Boolean));
    const inventory = createMemo(() => {
      const se = session();
      if (!se) return;
      se.projection.structureVersion();
      return untrack(() => {
        work.inventories++;
        return bodyInventory(h.editor.repository.readState(), se.projection.rootPlacementKey);
      });
    });
    const membership = createMemo(() => {
      const inv = inventory();
      return inv && resolveMembers(g, inv.rows);
    });
    const missing = createMemo(() => {
      const inv = inventory();
      if (!inv) return 0;
      const live = new Map(inv.rows.map((r) => [r.placementId, r.blockId]));
      return g.sections.reduce(
        (n, s) => n + s.members.filter((r) => live.get(r.placementId) !== r.blockId).length,
        0,
      );
    });
    return { g, inventory, membership, missing };
  });
  const lookup = createMemo(() => new Map(scans().map((r) => [r.g.id, r])));
  const entry = (s: SpaceSurface | undefined) => (s?.section ? lookup().get(s.section) : undefined);
  const current = () => entry(selected());
  const section = (s: SpaceSurface) => entry(s)?.g.sections.find((v) => v.id === s.id);
  const rowsFor = (s: SpaceSurface) => entry(s)?.membership()?.members.get(s.id) ?? [];
  const label = (s: SpaceSurface) => {
    const group = entry(s)?.g;
    const name =
      m()
        .resources.find((r) => r.ref === s.ref)
        ?.locationHint?.split('/')
        .at(-1) ?? s.ref;
    return group ? name + ' · Section ' + (group.sections.findIndex((v) => v.id === s.id) + 1) : name;
  };
  const title = (id: string) => {
    const s = byId().get(id);
    return s ? label(s) : 'Unavailable';
  };
  function filter(surface: () => SpaceSurface, se: RetainedDocumentSession) {
    const scope = createMemo(() => {
      const s = surface(),
        e = entry(s);
      if (!s.section) return;
      const containers = e?.inventory()?.containers ?? new Map<string, string[]>(),
        allowed = new Set<string>();
      for (const r of rowsFor(s)) {
        allowed.add(r.placement);
        if (!allowed.has(r.parent)) {
          allowed.add(r.parent);
          for (const id of containers.get(r.parent) ?? []) allowed.add(id);
        }
      }
      return { containers, allowed };
    });
    function permits(parent: string, child: string) {
      const model = scope(),
        pk = se.projection.node(parent)?.placementKey;
      return (
        !model ||
        (!!model.containers.size &&
          (!pk ||
            !model.containers.has(pk) ||
            model.allowed.has(se.projection.node(child)?.placementKey ?? '')))
      );
    }
    createEffect(() => {
      if (!surface().section) return;
      se.projection.bodyChildVisible = permits;
      onCleanup(() => {
        if (se.projection.bodyChildVisible === permits) se.projection.bodyChildVisible = undefined;
      });
    });
    return (parent: string, children: readonly string[]) =>
      scope() ? children.filter((k) => permits(parent, k)) : children;
  }
  function contains(s: SpaceSurface, t: { blockId: string; placementId?: string; anchorId?: string }) {
    if (!s.section) return true;
    const e = entry(s),
      members = e?.membership() ? rowsFor(s) : section(s)?.members;
    const inv = e?.inventory();
    if (inv && t.anchorId) {
      const actual = untrack(() => {
        const repo = h.editor.repository,
          st = repo.readState();
        const matches = (r: BodyRow) => {
          const k = st.placements[r.placement]?.contentKey;
          const props = k && (repo.residentAnnotations(k) ?? st.contents[k]?.payload.standoffProperties);
          return (
            Array.isArray(props) &&
            props.some(
              (p) =>
                p.type === 'portal/passage' &&
                p.annotationId === t.anchorId &&
                !p.isDeleted &&
                !p.externalDefinition,
            )
          );
        };
        const hint = inv.rows.find(
          (r) => r.blockId === t.blockId && (!t.placementId || r.placementId === t.placementId),
        );
        return hint && matches(hint) ? hint : inv.rows.find(matches);
      });
      if (actual) return !!members?.some((r) => r.placementId === actual.placementId);
    }
    return !!members?.some(
      (r) => r.blockId === t.blockId && (!t.placementId || t.placementId === r.placementId),
    );
  }
  function save(name: string, value: Composition, items = surfaces()) {
    h.space.change(name, withComposition(m(), value, items));
  }
  function groupEdit(name: string, g: Group, items = surfaces()) {
    const old = groups().find((v) => v.id === g.id);
    const attached = new Set(g.joins.map((j) => j.b));
    const freed = new Set(old?.joins.filter((j) => !attached.has(j.b)).map((j) => j.b));
    const settled = freed.size
      ? items.map((s) => (freed.has(s.id) && s === byId().get(s.id) ? placed(s, h.bounds(s)) : s))
      : items;
    save(name, { ...c(), groups: groups().map((v) => (v.id === g.id ? g : v)) }, settled);
  }
  function safe(fn: () => void) {
    try {
      fn();
    } catch (e) {
      h.notify(e instanceof Error ? e.message : String(e));
    }
  }
  const [draft, setDraft] = createSignal<{
    id: string;
    rows: BodyRow[];
    indices: Map<string, number>;
    index: number;
    version: number;
    session: RetainedDocumentSession;
  }>();
  const [line, mark] = createSignal<number>();
  const paperEl = (id: string) =>
    h.port().querySelector<HTMLElement>('[data-occurrence="' + CSS.escape(id) + '"]');
  const point = (se: RetainedDocumentSession, r: BodyRow) => {
    const n = se.projection.nodeForPlacement(r.placement);
    return n && h.editor.mounts.get(n.key)?.focusElement;
  };
  function begin() {
    const s = selected(),
      se = s && h.session(s.id);
    if (!s || !se || s.presentation?.mode !== 'unfurled' || h.composing())
      throw Error('Open an editable unfurled paper to cut it.');
    const inv = bodyInventory(h.editor.repository.readState(), se.projection.rootPlacementKey);
    if (!inv.supported)
      throw Error(
        'Scissors supports Documents with owned body paragraphs directly on the paper or its Pages.',
      );
    const rows = s.section ? rowsFor(s) : inv.rows;
    if (rows.length < 2) throw Error('This paper needs two paragraphs to cut.');
    const index = rows.findIndex((r, i) => i > 0 && point(se, r));
    setDraft({
      id: s.id,
      rows,
      indices: new Map(rows.map((r, i) => [r.placement, i])),
      index: Math.max(1, index),
      version: se.projection.structureVersion(),
      session: se,
    });
    show(false);
    h.port().focus({ preventScroll: true });
  }
  function cancel() {
    setDraft(undefined);
    mark(undefined);
  }
  function adjust(index: number) {
    const d = draft();
    if (!d) return;
    index = Math.min(d.rows.length - 1, Math.max(1, index));
    if (index !== d.index) setDraft({ ...d, index });
  }
  createEffect(() => {
    const d = draft();
    if (!d) return;
    if (
      selected()?.id !== d.id ||
      h.session(d.id) !== d.session ||
      d.version !== d.session.projection.structureVersion()
    ) {
      cancel();
      return;
    }
    const paper = paperEl(d.id);
    if (!paper) return;
    let alive = true,
      frame = 0;
    const locate = () => {
      const el = point(d.session, d.rows[d.index]);
      mark(
        el ? (el.getBoundingClientRect().top - paper.getBoundingClientRect().top) / h.scale() - 2 : undefined,
      );
    };
    const schedule = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          locate();
        });
    };
    locate();
    if (!point(d.session, d.rows[d.index])) {
      const n = d.session.projection.nodeForPlacement(d.rows[d.index].placement);
      if (n)
        void h.editor.focus
          .ensureRendered(n.key, () => alive)
          .then(() => {
            if (alive) schedule();
          });
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(paper);
    h.port().addEventListener('scroll', schedule, true);
    onCleanup(() => {
      alive = false;
      observer.disconnect();
      cancelAnimationFrame(frame);
      h.port().removeEventListener('scroll', schedule, true);
    });
  });
  function confirm() {
    const d = draft(),
      s = selected();
    if (!d || !s || line() === undefined || h.composing()) return;
    const se = h.session(d.id);
    if (!se || se !== d.session || se.projection.structureVersion() !== d.version) {
      cancel();
      return;
    }
    const inv = bodyInventory(h.editor.repository.readState(), se.projection.rootPlacementKey);
    if (!inv.supported) {
      cancel();
      return;
    }
    const rows = s.section ? rowsFor(s) : inv.rows;
    if (
      rows[d.index]?.placement !== d.rows[d.index].placement ||
      rows[d.index - 1]?.placement !== d.rows[d.index - 1].placement
    ) {
      cancel();
      return;
    }
    const result = cutPaper(m(), s.section ? placed(s, h.bounds(s)) : s, inv.rows, d.index, line()!);
    // Resolve logical preferences while the entire original presentation is still available.
    const g = result.composition!.groups.find((g) => g.sections.some((v) => v.id === d.id))!;
    const owners = resolveMembers(g, inv.rows).members;
    const next = g.sections[g.sections.findIndex((v) => v.id === d.id) + 1].id;
    const lower = new Set(owners.get(next)?.map((r) => r.placement));
    const choices = inv.rows.map((r) => ({
      id: r.blockId,
      placement: r.placement,
      placementId: r.placementId,
    }));
    result.tethers = result.tethers?.map((t) => {
      const remap = (ep: typeof t.a) => {
        if (
          ep.binding !== 'logical' ||
          ep.preferredOccurrenceId !== s.id ||
          !('blockId' in ep.target) ||
          ep.target.documentId !== se.sourceDocumentId
        )
          return ep;
        const target = ep.target;
        const placement =
          target.kind === 'passage'
            ? portalStart(h.editor, choices, {
                ...target,
                scope: { kind: 'passage', anchorId: target.anchorId, excerpt: '' },
              })
            : resolvePortalBlock(choices, target);
        return placement && lower.has(placement) ? { ...ep, preferredOccurrenceId: next } : ep;
      };
      const a = remap(t.a),
        b = remap(t.b);
      return a === t.a && b === t.b ? t : { ...t, a, b };
    });
    result.surfaces = result.surfaces.map((v) => {
      if (v.note?.paperId !== s.id) return v;
      const entries = se.projection.noteSources?.entries(v.note.noteId);
      for (const [content, parts] of Object.entries(entries ?? {}))
        if (
          parts.some((p) => p.passage === v.note?.passageId) &&
          se.projection.nodesForContent(content).some((n) => lower.has(n.placementKey))
        )
          return {
            ...v,
            note: {
              ...v.note,
              paperId: next,
              paperY: result.surfaces.find((x) => x.id === next)!.y,
            },
          };
      return v;
    });
    cancel();
    h.space.change('Cut scroll', result);
  }
  const cutting = createMemo(() => !!draft());
  createEffect(() => {
    if (!cutting()) return;
    const port = h.port();
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stop(e);
        cancel();
      } else if (e.key === 'Enter') {
        stop(e);
        safe(confirm);
      } else if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
        stop(e);
        adjust(draft()!.index + (e.key === 'ArrowDown' ? 1 : -1));
      }
    };
    function samplePointer(e: PointerEvent) {
      const d = draft();
      if (!d || !(e.target instanceof Element) || e.target.closest('[data-occurrence]') !== paperEl(d.id))
        return;
      const mount = h.editor.mounts.resolveElement(e.target as HTMLElement),
        node = mount && d.session.projection.node(mount.nodeKey);
      const i = node ? (d.indices.get(node.placementKey) ?? -1) : -1;
      if (i >= 0) {
        const rect = mount!.handle.focusElement.getBoundingClientRect();
        adjust(i + (e.clientY > rect.top + rect.height / 2 ? 1 : 0));
      }
    }
    let latest: PointerEvent | undefined,
      frame = 0;
    function pointer(e: PointerEvent) {
      if (e.type === 'pointerdown') {
        const d = draft();
        if (!d || !(e.target instanceof Element) || e.target.closest('[data-occurrence]') !== paperEl(d.id))
          return;
        cancelAnimationFrame(frame);
        frame = 0;
        latest = undefined;
        samplePointer(e);
        stop(e);
        return;
      }
      latest = e;
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (latest) samplePointer(latest);
          latest = undefined;
        });
    }
    const click = (e: MouseEvent) => {
      if ((e.target as Element)?.closest('[data-occurrence]') === paperEl(draft()!.id)) {
        stop(e);
        safe(confirm);
      }
    };
    const guard = (e: Event) => {
      if (e.target instanceof Node && port.contains(e.target)) stop(e);
    };
    port.addEventListener('keydown', keys, true);
    port.addEventListener('pointermove', pointer, true);
    port.addEventListener('pointerdown', pointer, true);
    port.addEventListener('click', click, true);
    for (const name of ['beforeinput', 'paste', 'cut', 'compositionstart'])
      window.addEventListener(name, guard, true);
    onCleanup(() => {
      cancelAnimationFrame(frame);
      port.removeEventListener('keydown', keys, true);
      port.removeEventListener('pointermove', pointer, true);
      port.removeEventListener('pointerdown', pointer, true);
      port.removeEventListener('click', click, true);
      for (const name of ['beforeinput', 'paste', 'cut', 'compositionstart'])
        window.removeEventListener(name, guard, true);
    });
  });
  const choices = createMemo(() => surfaces().filter((s) => s.id !== selected()?.id && !s.note));
  const dest = () => choices().find((s) => s.id === target()) ?? choices()[0];
  const pair = () => {
    const a = selected(),
      b = dest();
    return a && b && a.section && a.section === b.section ? { a, b, g: entry(a)!.g } : undefined;
  };
  function align(a: SpaceSurface, b: SpaceSurface, d: Direction, gap: number) {
    const one = h.bounds(a),
      two = h.bounds(b);
    return {
      ...b,
      x: surfaceCoordinate(
        (d === 'below' ? one.x : d === 'right' ? one.x + one.width + gap : one.x - two.width - gap) +
          h.west(b),
      ),
      y: surfaceCoordinate(d === 'below' ? one.y + one.height + gap : one.y),
    };
  }
  function join(a: SpaceSurface, b: SpaceSurface, attach: boolean) {
    const g = entry(a)?.g;
    if (!g || a.section !== b.section) return;
    const placed = attach ? surfaces().map((s) => (s.id === b.id ? align(a, b, 'below', 0) : s)) : surfaces();
    groupEdit(attach ? 'Join Sections' : 'Propose sequence', propose(g, a.id, b.id, attach), placed);
  }
  function branch() {
    const a = selected(),
      b = dest(),
      d = direction();
    if (!a || !b) return;
    if (c().junctions.some((j) => j.a === a.id && j.direction === d))
      throw Error('Detach the existing branch on this side first.');
    const j = { id: crypto.randomUUID(), a: a.id, b: b.id, direction: d };
    save(
      'Attach strand',
      {
        ...c(),
        groups: groups().map((g) =>
          g.id === b.section && g.joins.some((link) => link.b === b.id)
            ? { ...g, joins: g.joins.filter((link) => link.b !== b.id) }
            : g,
        ),
        junctions: [...c().junctions, j],
      },
      surfaces().map((s) => (s.id === b.id ? align(a, b, d, 64) : s)),
    );
  }
  function restore(g: Group, snappedUpper?: Bounds) {
    const head = g.originalPaper.id,
      ids = new Set(g.sections.map((s) => s.id));
    const restored = surfaces()
      .filter((s) => !ids.has(s.id) || s.id === head)
      .map((s) => {
        if (s.id === head) {
          const { section, ...whole } = snappedUpper ? placed(s, snappedUpper) : { ...s, ...g.originalPaper };
          return {
            ...whole,
            type: 'document-scroll' as const,
            presentation: { mode: 'unfurled' as const },
          };
        }
        if (s.note && ids.has(s.note.paperId)) return { ...s, note: { ...s.note, paperId: head } };
        return s;
      });
    const next = withComposition(
      m(),
      {
        ...c(),
        groups: groups().filter((v) => v !== g),
        junctions: c().junctions.filter((j) => ![j.a, j.b].some((id) => id !== head && ids.has(id))),
      },
      restored,
    );
    if (ids.has(next.principalOccurrenceId ?? '')) next.principalOccurrenceId = head;
    next.tethers = next.tethers?.map((t) => {
      const ep = (v: typeof t.a) =>
        v.binding === 'logical' && v.preferredOccurrenceId && ids.has(v.preferredOccurrenceId)
          ? { ...v, preferredOccurrenceId: head }
          : v;
      return { ...t, a: ep(t.a), b: ep(t.b) };
    });
    h.space.change(snappedUpper ? 'Rejoin Sections' : 'Restore original paper', next);
    if (snappedUpper) h.select(head);
    else h.reveal(head);
  }
  const preference = 'scroll.magneticRadius';
  const minRadius = 16,
    maxRadius = 96;
  function readRadius() {
    try {
      const n = Number(localStorage.getItem(preference));
      if (Number.isFinite(n) && n >= minRadius && n <= maxRadius) return n;
    } catch {
      /* The desk can run with browser storage disabled. */
    }
    return defaultMagneticRadius;
  }
  const [radius, setRadius] = createSignal(readRadius());
  function configureRadius(n: number) {
    setRadius(n);
    try {
      localStorage.setItem(preference, String(n));
    } catch {
      /* Keep the session preference. */
    }
  }
  const edgeIndices = createMemo(() => new Map(groups().map((g) => [g.id, indexEdges(g)])));
  type Drag = { origin: Bounds; bounds: Bounds; held: boolean; attraction?: Attraction };
  const magnetic = createMemo<Drag | undefined>((previous) => {
    const p = h.preview(),
      move = p?.move;
    if (!p || !move || !h.editor.features.spatialComposition) return;
    const s = byId().get(p.id),
      idx = s?.section && edgeIndices().get(s.section);
    if (!s || !idx) return;
    const stillHeld =
      previous?.origin === move.origin ? previous.held : idx.above.has(s.id) || idx.below.has(s.id);
    const at = h.bounds(s);
    const displacement = Math.hypot(p.bounds.x - move.origin.x, p.bounds.y - move.origin.y) * move.scale;
    if (stillHeld && (!move.alt || displacement === 0) && displacement <= thresholds(radius()).release)
      return { origin: move.origin, bounds: at, held: true };
    const last = previous?.origin === move.origin ? previous.attraction : undefined;
    const attraction =
      !move.alt && s.type === 'document-scroll' && displacement > 0
        ? attract(
            s.id,
            { ...p.bounds, height: at.height },
            move.scale,
            radius(),
            idx,
            h.visible(),
            (id) => {
              work.magneticCandidates++;
              const target = byId().get(id);
              return target?.type === 'document-scroll' ? h.bounds(target) : undefined;
            },
            last?.snapped ? last : undefined,
          )
        : undefined;
    return { origin: move.origin, bounds: attraction?.bounds ?? p.bounds, held: false, attraction };
  });
  function preview() {
    const raw = h.preview(),
      drag = magnetic();
    return raw && drag ? { ...raw, bounds: drag.bounds } : raw;
  }
  function placed(s: SpaceSurface, at: Pick<Bounds, 'x' | 'y'>, grid?: ReturnType<typeof m>['grid']) {
    const coordinate = (n: number) => (grid ? surfaceCoordinate(n, grid) : Math.min(1e6, Math.max(-1e6, n)));
    return { ...s, x: coordinate(at.x + h.west(s)), y: coordinate(at.y) };
  }
  function releaseSection(g: Group, s: SpaceSurface, at: Bounds, seam?: Attraction) {
    if (seam?.original && g.sections.length === 2) {
      const upper = byId().get(seam.a)!;
      restore(g, upper.id === s.id ? at : h.bounds(upper));
      return true;
    }
    const joins = g.joins.filter((j) => j.a !== s.id && j.b !== s.id);
    if (!seam && joins.length === g.joins.length) return false;
    const next = { ...g, joins };
    const items = surfaces().map((v) => (v.id === s.id ? placed(v, at, seam ? undefined : m().grid) : v));
    groupEdit(seam ? 'Join Sections' : 'Separate Sections', seam ? connectEnds(next, seam) : next, items);
    return true;
  }
  function commitMove(id: string) {
    const drag = magnetic(),
      p = h.preview(),
      s = byId().get(id),
      g = entry(s)?.g;
    if (!drag || !p || !s || !g || p.id !== id) return false;
    if (drag.held || (p.bounds.x === drag.origin.x && p.bounds.y === drag.origin.y)) return true;
    if (releaseSection(g, s, drag.bounds, drag.attraction?.snapped ? drag.attraction : undefined))
      return true;
    h.space.move(drag.bounds.x + h.west(s), drag.bounds.y, id);
    return true;
  }
  function moveByKeyboard(x: number, y: number, id: string) {
    const s = byId().get(id),
      g = entry(s)?.g;
    if (s && g && releaseSection(g, s, { ...h.bounds(s), x: x - h.west(s), y })) return;
    h.space.move(x, y, id);
  }
  function Panel() {
    return (
      <Show when={panel()}>
        <aside class="composition-panel" aria-label="Composition Inspector">
          <header>
            <strong>Composition</strong>
            <button title="Close composition" aria-label="Close composition" onClick={() => show(false)}>
              ×
            </button>
          </header>
          <label title="Hold Alt or Option while dragging to suppress attraction">
            Attraction radius · {radius()} px
            <input
              type="range"
              aria-label="Attraction radius in screen pixels"
              min={minRadius}
              max={maxRadius}
              step="1"
              value={radius()}
              onInput={(e) => configureRadius(e.currentTarget.valueAsNumber)}
            />
          </label>
          <Show when={selected()}>
            {(s) => (
              <>
                <p>{label(s())}</p>
                <label>
                  Attach material
                  <select value={dest()?.id ?? ''} onChange={(e) => setTarget(e.currentTarget.value)}>
                    <For each={choices()}>
                      {(v) => (
                        <option selected={v.id === dest()?.id} value={v.id}>
                          {label(v)}
                        </option>
                      )}
                    </For>
                  </select>
                </label>
                <Show when={pair()}>
                  {(p) => (
                    <div>
                      <button onClick={() => safe(() => join(p().a, p().b, false))}>
                        Read selected then target
                      </button>
                      <button onClick={() => safe(() => join(p().a, p().b, true))}>Join below</button>
                    </div>
                  )}
                </Show>
                <Show when={dest() && !s().note}>
                  <label>
                    Extend strand
                    <select value={direction()} onChange={(e) => orient(e.currentTarget.value as Direction)}>
                      <option value="right">Right</option>
                      <option value="left">Left</option>
                      <option value="below">Below</option>
                    </select>
                  </label>
                  <button onClick={() => safe(branch)}>Attach strand</button>
                </Show>
              </>
            )}
          </Show>
          <Show when={current()}>
            {(e) => (
              <>
                <p>
                  Historical ·{' '}
                  {e()
                    .g.sections.map((_, i) => i + 1)
                    .join(' → ')}
                </p>
                <p>
                  Canonical ·{' '}
                  {e()
                    .membership()
                    ?.canonical.map((id) => e().g.sections.findIndex((v) => v.id === id) + 1)
                    .join(' → ') || 'Open a Section'}
                </p>
                <p>
                  Proposed ·{' '}
                  {e()
                    .g.proposed.map((id) => e().g.sections.findIndex((v) => v.id === id) + 1)
                    .join(' → ')}
                </p>
                <For each={e().g.joins}>
                  {(j) => (
                    <button
                      onClick={() =>
                        groupEdit(
                          'Separate Sections',
                          {
                            ...e().g,
                            joins: e().g.joins.filter((v) => v !== j),
                          },
                          surfaces().map((s) =>
                            s.id === j.b ? placed(s, { ...h.bounds(s), y: h.bounds(s).y + 52 }) : s,
                          ),
                        )
                      }
                    >
                      Separate {title(j.b)}
                    </button>
                  )}
                </For>
                <For each={e().membership()?.unassigned}>
                  {(r) => (
                    <button
                      onClick={() => {
                        const g = e().g;
                        groupEdit('Assign boundary paragraph', {
                          ...g,
                          sections: g.sections.map((s) =>
                            s.id === selected()?.id
                              ? {
                                  ...s,
                                  members: [
                                    ...s.members,
                                    {
                                      blockId: r.blockId,
                                      placementId: r.placementId,
                                    },
                                  ],
                                }
                              : s,
                          ),
                        });
                      }}
                    >
                      Assign unassigned paragraph {e().inventory()!.rows.indexOf(r) + 1} here
                    </button>
                  )}
                </For>
                <Show when={e().missing()}>
                  <p role="status">
                    {e().missing()} recorded paragraph(s) unavailable. Review the source in Flint or restore
                    the source edit.
                  </p>
                </Show>
                <Show when={e().inventory() && !e().inventory()?.supported}>
                  <p>Unsupported body structure. Open the source in Flint to review.</p>
                </Show>
                <button onClick={() => safe(() => restore(e().g))}>Restore original paper</button>
              </>
            )}
          </Show>
          <For each={c().junctions.filter((j) => j.a === selected()?.id || j.b === selected()?.id)}>
            {(j) => (
              <button
                onClick={() =>
                  save('Detach strand', {
                    ...c(),
                    junctions: c().junctions.filter((v) => v.id !== j.id),
                  })
                }
              >
                Detach {j.direction} strand · {title(j.b)}
              </button>
            )}
          </For>
          <fieldset>
            <legend>Connection layers</legend>
            <For each={['historical', 'canonical', 'proposed', 'junctions'] as const}>
              {(k) => (
                <label>
                  <input
                    type="checkbox"
                    checked={c().layers[k]}
                    onChange={(e) =>
                      save('Change composition layer', {
                        ...c(),
                        layers: { ...c().layers, [k]: e.currentTarget.checked },
                      })
                    }
                  />
                  {
                    {
                      historical: 'Continuity Lines',
                      canonical: 'Canonical order',
                      proposed: 'Proposed sequence',
                      junctions: 'Strand junctions',
                    }[k]
                  }
                </label>
              )}
            </For>
          </fieldset>
        </aside>
      </Show>
    );
  }
  function Layer() {
    const edges = createMemo(() => {
      const out: {
        id: string;
        a: string;
        b: string;
        kind: keyof Composition['layers'];
        dir?: Direction;
      }[] = [];
      const seq = (ids: string[], kind: 'canonical' | 'proposed', g: Group) =>
        ids.slice(1).forEach((b, i) => out.push({ id: g.id + kind + i, a: ids[i], b, kind }));
      for (const e of scans()) {
        const g = e.g;
        if (c().layers.historical)
          g.cuts.forEach((cut) => {
            const i = g.sections.findIndex((s) => s.bottom === cut.upperEdge);
            out.push({
              id: cut.id,
              a: g.sections[i].id,
              b: g.sections[i + 1].id,
              kind: 'historical',
            });
          });
        if (c().layers.canonical) seq(e.membership()?.canonical ?? [], 'canonical', g);
        if (c().layers.proposed) seq(g.proposed, 'proposed', g);
      }
      if (c().layers.junctions)
        c().junctions.forEach((j) => out.push({ ...j, kind: 'junctions', dir: j.direction }));
      return out;
    });
    const visible = createMemo(() => new Set(h.visible()));
    return (
      <svg class="composition-lines" aria-label="Composition connections">
        <For each={edges().filter((e) => visible().has(e.a) || visible().has(e.b))}>
          {(e) => {
            const coordinates = createMemo(
              () => {
                const a = byId().get(e.a),
                  b = byId().get(e.b);
                if (!a || !b) return undefined;
                const bounds = (s: SpaceSurface) =>
                    preview()?.id === s.id ? preview()!.bounds : h.bounds(s),
                  x = bounds(a),
                  y = bounds(b),
                  o = h.origin(),
                  offset = e.kind === 'historical' ? -18 : e.kind === 'proposed' ? 18 : 0;
                const side = e.dir === 'left' || e.dir === 'right';
                const ax =
                    (side ? x.x + (e.dir === 'right' ? x.width : 0) : x.x + x.width / 2 + offset) - o.x,
                  ay = (side ? x.y + x.height / 2 : x.y + x.height) - o.y;
                const bx = (side ? y.x + (e.dir === 'left' ? y.width : 0) : y.x + y.width / 2 + offset) - o.x,
                  by = (side ? y.y + y.height / 2 : y.y) - o.y;
                return { ax, ay, bx, by, side };
              },
              undefined,
              {
                equals: (a, b) =>
                  a === b ||
                  (!!a &&
                    !!b &&
                    a.ax === b.ax &&
                    a.ay === b.ay &&
                    a.bx === b.bx &&
                    a.by === b.by &&
                    a.side === b.side),
              },
            );
            const d = createMemo(() => {
              const points = coordinates();
              if (!points) return '';
              const { ax, ay, bx, by, side } = points;
              work.paths++;
              return side
                ? 'M ' + ax + ' ' + ay + ' H ' + (ax + bx) / 2 + ' V ' + by + ' H ' + bx
                : 'M ' + ax + ' ' + ay + ' V ' + (ay + by) / 2 + ' H ' + bx + ' V ' + by;
            });
            return (
              <path
                data-kind={e.kind}
                data-edge={e.id}
                classList={{ hot: hover() === e.id }}
                d={d()}
                onPointerEnter={() => highlight(e.id)}
                onPointerLeave={() => highlight('')}
              />
            );
          }}
        </For>
      </svg>
    );
  }
  const cutFor = (s: SpaceSurface, side: 'top' | 'bottom') =>
    entry(s)?.g.cuts.find((cut) =>
      side === 'top' ? cut.lowerEdge === section(s)?.top : cut.upperEdge === section(s)?.bottom,
    );
  function touching(s: SpaceSurface, side: 'top' | 'bottom') {
    const j = entry(s)?.g.joins.find((j) => (side === 'top' ? j.b === s.id : j.a === s.id));
    if (!j) return false;
    const a = byId().get(j.a),
      b = byId().get(j.b);
    if (!a || !b) return false;
    const upper = preview()?.id === a.id ? preview()!.bounds : h.bounds(a),
      lower = preview()?.id === b.id ? preview()!.bounds : h.bounds(b);
    return Math.abs(upper.x - lower.x) < 2 && Math.abs(upper.y + upper.height - lower.y) < 2;
  }
  function Edges(p: { surface: SpaceSurface }) {
    return (
      <>
        <For each={['top', 'bottom'] as const}>
          {(side) => (
            <Show when={cutFor(p.surface, side)}>
              {(cut) => (
                <div
                  class={'cut-edge ' + side}
                  data-edge={side === 'top' ? cut().lowerEdge : cut().upperEdge}
                  data-joined={touching(p.surface, side)}
                  data-magnetic={(() => {
                    const seam = magnetic()?.attraction;
                    return seam && (side === 'top' ? seam.b : seam.a) === p.surface.id
                      ? seam.snapped
                        ? 'snapped'
                        : 'near'
                      : undefined;
                  })()}
                  data-hot={hover() === cut().id}
                  onPointerEnter={() => highlight(cut().id)}
                  onPointerLeave={() => highlight('')}
                />
              )}
            </Show>
          )}
        </For>
        <Show when={draft()?.id === p.surface.id && line() !== undefined}>
          <div class="cut-preview" style={{ top: line() + 'px' }} />
        </Show>
      </>
    );
  }
  return {
    panel, show, startCut: () => safe(begin),
    Panel,
    Layer,
    Edges,
    label,
    filter,
    contains,
    section,
    work,
    preview,
    commitMove,
    moveByKeyboard,
    draft,
    cancel,
    highlighted: (s: SpaceSurface) =>
      !!hover() && ['top', 'bottom'].some((side) => cutFor(s, side as 'top' | 'bottom')?.id === hover()),
  };
}
