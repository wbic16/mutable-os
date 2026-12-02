import {
  For,
  Show,
  createEffect,
  createMemo,
  createRoot,
  createSignal,
  onCleanup,
  onMount,
  untrack,
} from 'solid-js';
import { createStore } from 'solid-js/store';
import { captureTextEndpoint, confirmEndpoint, registerTetherDesk, type Capture } from './tether-context';
import {
  candidates,
  eligibleDisplay,
  chooseOccurrence,
  endpointView,
  tetherWork,
  type GeometryHost,
  type EndpointView,
} from './tether-geometry';
import {
  defaultTetherStyle,
  tetherFonts,
  tetherPath,
  type Point,
  type Tether,
  type TetherEndpoint,
  type TetherStyle,
} from './tethers';
import type { SpaceSession } from './resource';
import type { SpaceSurface } from './manifest';
import type { Rect } from '../folio/threads';

type Side = 'a' | 'b';
type Draft = { first?: Capture; origin?: Point; relink?: { id: string; side: Side } };
interface Host extends GeometryHost {
  overview(): boolean;
  inspectorOpen(): boolean;
  showInspector(open: boolean): void;
  owner: string;
  space: SpaceSession;
  readOnly(id: string): boolean;
  document(id: string): Promise<string | undefined>;
  reveal(s: SpaceSurface, open: boolean): void;
  notify(s: string): void;
  current(id: string): boolean;
}
const empty: Tether[] = [];
const styleNames = {
  routing: 'Routing',
  stroke: 'Stroke',
  marker: 'Endpoint marker',
  font: 'Font family',
  align: 'Label alignment',
};
function edge(box: Rect, other: Rect): Point {
  const x = (box.left + box.right) / 2,
    y = (box.top + box.bottom) / 2;
  const dx = (other.left + other.right) / 2 - x,
    dy = (other.top + other.bottom) / 2 - y;
  const factor =
    1 /
    Math.max(
      1,
      Math.abs(dx) / Math.max(1, (box.right - box.left) / 2),
      Math.abs(dy) / Math.max(1, (box.bottom - box.top) / 2),
    );
  return { x: x + dx * factor, y: y + dy * factor };
}
const label = (e: TetherEndpoint) =>
  e.binding === 'occurrence' ? 'Occurrence ' + e.occurrenceId : e.target.kind + ' in ' + e.target.documentId;
export function createTetherDesk(h: Host) {
  const items = createMemo(() => h.space.state().tethers ?? empty);
  const byId = createMemo(() => new Map(items().map((t) => [t.id, t])));
  const [draft, setDraft] = createSignal<Draft>(),
    [pointer, setPointer] = createSignal<Point>();
  const [incident, setIncident] = createSignal('');
  const open = h.inspectorOpen, inspect = h.showInspector;
  const [selected, select] = createSignal(''),
    [hover, emphasise] = createSignal('');
  const [tethers, showTethers] = createSignal(true),
    [liminal, showLiminal] = createSignal(true);
  const [busy, setBusy] = createSignal(false),
    [status, setStatus] = createSignal('');
  const [views, setViews] = createStore<Record<string, { a: EndpointView; b: EndpointView }>>({});
  const editing = () => byId().get(selected());
  let alive = true,
    generation = 0;
  function message(s: string) {
    setStatus(s);
    h.notify(s);
  }
  function cancel() {
    generation++;
    setDraft(undefined);
    setPointer(undefined);
    setBusy(false);
    setStatus('');
  }
  onCleanup(() => {
    alive = false;
    generation++;
  });
  function save(label: string, rows: Tether[]) {
    h.space.change(label, { ...h.space.state(), schemaVersion: h.space.state().schemaVersion >= 5 ? h.space.state().schemaVersion : 4, tethers: rows });
  }
  function edit(id: string, patch: Partial<Tether>, name: string) {
    if (byId().has(id))
      save(
        name,
        items().map((t) => (t.id === id ? { ...t, ...patch } : t)),
      );
  }
  function pick(id: string) {
    select(id);
    inspect(true);
  }
  function start(c?: Capture, origin?: Point) {
    cancel();
    setDraft({ first: c, origin });
    inspect(false);
  }
  function beginRelink(t: Tether, side: Side) {
    cancel();
    setDraft({ relink: { id: t.id, side } });
    inspect(false);
  }
  const surfaceEndpoint = (s: SpaceSurface): Capture => ({
    endpoint: { binding: 'occurrence', occurrenceId: s.id },
  });
  function initialPoint(c: Capture) {
    const s = chooseOccurrence(c.endpoint, h).surface;
    if (!s) return;
    const b = h.bounds(s);
    if (c.selection) {
      const se = h.session(s.id),
        node = se?.projection.nodeForPlacement(c.selection.placement);
      const m = node && h.editor.mounts.get(node.key);
      if (node && m) {
        const rect = h.editor.measurements.retainedRangeRects(
          node.key,
          c.selection.start,
          c.selection.end,
          c.selection.revision,
          m.focusElement.getBoundingClientRect(),
          h.scale(),
        )[0];
        if (rect) {
          const field = h.port().querySelector('.space-field')!.getBoundingClientRect(),
            o = h.origin();
          return {
            x: (rect.right - field.left) / h.scale() + o.x,
            y: (rect.top + rect.height / 2 - field.top) / h.scale() + o.y,
          };
        }
      }
    }
    return { x: b.x + b.width, y: b.y + b.height / 2 };
  }
  function choose(c: Capture) {
    if (busy()) return;
    const d = draft();
    if (!d?.first && !d?.relink) {
      start(c, initialPoint(c));
      h.port().focus({ preventScroll: true });
      return;
    }
    void commit(d, c);
  }
  async function commit(d: Draft, c: Capture) {
    const token = ++generation,
      inputs = d.relink ? [c] : [d.first!, c];
    setBusy(true);
    try {
      const sources = new Map<string, string | undefined>();
      for (const { endpoint: e } of inputs)
        if (e.binding === 'logical' && !sources.has(e.target.documentId)) {
          sources.set(e.target.documentId, await h.document(e.target.documentId));
        }
      if (!alive || token !== generation) return;
      const finish = (capture: Capture) => {
        const e = capture.endpoint;
        if (e.binding === 'occurrence' && !h.records().has(e.occurrenceId))
          throw Error('Occurrence removed. Choose an endpoint again.');
        if (e.binding === 'logical' && !sources.get(e.target.documentId))
          throw Error('Source unavailable. Choose an endpoint again.');
        return confirmEndpoint(
          h.editor,
          capture,
          e.binding === 'logical' ? sources.get(e.target.documentId) : undefined,
          e.binding === 'logical' && !h.readOnly(e.target.documentId),
        );
      };
      if (d.relink && !byId().has(d.relink.id)) throw Error('Tether removed.');
      const a = finish(inputs[0]);
      let id: string;
      if (d.relink) {
        id = d.relink.id;
        edit(id, { [d.relink.side]: a }, 'Relink Tether');
      } else {
        const b = finish(c);
        id = crypto.randomUUID();
        save('Create Tether', [
          ...items(),
          { id, a, b, label: '', position: 0.5, style: { ...defaultTetherStyle }, visible: true },
        ]);
      }
      cancel();
      pick(id);
    } catch (error) {
      if (alive && token === generation)
        message(
          String(error) +
            ' Retry the endpoint or Escape to cancel. Any completed source anchor remains available.',
        );
    } finally {
      if (token === generation) setBusy(false);
    }
  }
  onCleanup(registerTetherDesk(h.editor, h.owner, { choose, connecting: () => !!draft() }));
  onMount(() => {
    const port = h.port();
    tetherWork.set(port, { resolutions: 0, measurements: 0, elementReads: 0, paths: 0 });
    function move(e: PointerEvent) {
      if (!draft()?.first) return;
      const field = port.querySelector('.space-field')!.getBoundingClientRect();
      setPointer({ x: (e.clientX - field.left) / h.scale(), y: (e.clientY - field.top) / h.scale() });
    }
    function guard(e: Event) {
      if (
        draft() &&
        e.target instanceof Element &&
        port.contains(e.target) &&
        e.target.closest('.space-sheet')
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
    function key(e: KeyboardEvent) {
      if (!draft()) return;
      if (e.key === 'Escape') {
        cancel();
        e.preventDefault();
        e.stopPropagation();
      } else if (
        e.target instanceof Element &&
        e.target.closest('[contenteditable]') &&
        port.contains(e.target) &&
        !['Shift', 'Control', 'Alt', 'Meta', 'Tab', 'ContextMenu'].includes(e.key) &&
        !e.key.startsWith('Arrow')
      )
        guard(e);
    }
    function click(e: MouseEvent) {
      if (
        !draft() ||
        !(e.target instanceof Element) ||
        e.target.closest('button,input,select,textarea,[role=menu]')
      )
        return;
      const sheet = e.target.closest<HTMLElement>('[data-occurrence]'),
        s = sheet && h.records().get(sheet.dataset.occurrence!);
      if (!s) return;
      const m = h.editor.mounts.resolveElement(e.target);
      const c = m
        ? captureTextEndpoint(h.editor, m.nodeKey, m.handle.captureInlineSelection?.() ?? undefined)
        : undefined;
      e.preventDefault();
      e.stopImmediatePropagation();
      choose(c ?? surfaceEndpoint(s));
    }
    function mark(e: Event) {
      const el = e.target instanceof Element ? e.target : undefined;
      setIncident(el?.closest<HTMLElement>('[data-occurrence]')?.dataset.occurrence ?? '');
    }
    const clear = () => setIncident('');
    port.addEventListener('focusin', mark);
    port.addEventListener('pointerover', mark);
    port.addEventListener('pointerleave', clear);
    port.addEventListener('focusout', clear);
    port.addEventListener('pointermove', move);
    port.addEventListener('click', click, true);
    createEffect(() => {
      if (!draft()) return;
      const events = [
        'beforeinput',
        'compositionstart',
        'compositionupdate',
        'compositionend',
        'paste',
        'cut',
        'drop',
      ];
      for (const name of events) window.addEventListener(name, guard, true);
      window.addEventListener('keydown', key, true);
      onCleanup(() => {
        for (const name of events) window.removeEventListener(name, guard, true);
        window.removeEventListener('keydown', key, true);
      });
    });
    onCleanup(() => {
      port.removeEventListener('focusin', mark);
      port.removeEventListener('pointerover', mark);
      port.removeEventListener('pointerleave', clear);
      port.removeEventListener('focusout', clear);
      port.removeEventListener('pointermove', move);
      port.removeEventListener('click', click, true);
    });
  });
  function binding(t: Tether, side: Side) {
    const ep = t[side],
      s = chooseOccurrence(ep, h).surface;
    if (!s || s.type==='portal') return;
    edit(
      t.id,
      {
        [side]:
          ep.binding === 'logical'
            ? surfaceEndpoint(s).endpoint
            : {
                binding: 'logical',
                preferredOccurrenceId: s.id,
                target: s.note
                  ? { kind: 'note', documentId: h.source(s), noteId: s.note.noteId }
                  : { kind: 'resource', documentId: h.source(s) },
              },
      },
      'Change Tether binding',
    );
  }
  async function reveal(e: TetherEndpoint, t: string, side: Side) {
    const { surface: s, status } = chooseOccurrence(e, h);
    if (!s) {
      message(status + '. Choose a new display occurrence or relink.');
      return;
    }
    if (e.binding === 'logical' && 'blockId' in e.target && s.type === 'resource-card') {
      message('Unfurl the resource card to reveal this target.');
      h.reveal(s, false);
      return;
    }
    h.reveal(s, e.binding === 'logical' && 'blockId' in e.target);
    if (e.binding === 'occurrence' || !('blockId' in e.target)) return;
    const valid = () => alive && h.current(s.id) && byId().get(t)?.[side] === e;
    for (let i = 0; i < 120 && valid() && !views[t]?.[side]?.key; i++)
      await new Promise(requestAnimationFrame);
    const v = views[t]?.[side];
    if (!valid() || !v?.key) {
      if (valid()) message(v?.status ?? 'Target unavailable');
      return;
    }
    await h.editor.focus.ensureRendered(v.key, valid);
    if (!valid()) return;
    const m = h.editor.mounts.get(v.key);
    if (!m) return;
    h.editor.focus.request(v.key, { reason: 'reveal-tether-endpoint', valid });
    if (v.range) m.restoreInlineSelection?.({ anchor: v.range.start, head: v.range.end });
    m.focusElement.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (v.range) {
      const node = h.editor.node(v.key);
      if (!node) return;
      const revision = h.editor.repository.state.contents[node.contentKey].inlineRevision;
      const scale = h.scale();
      const local = m.focusElement.closest<HTMLElement>('[data-mode="constrained"] .space-local');
      for (const port of local ? [local, h.port()] : [h.port()]) {
        const fragment = h.editor.measurements.retainedRangeRects(
          v.key,
          v.range.start,
          v.range.end,
          revision,
          m.focusElement.getBoundingClientRect(),
          scale,
        )[0];
        if (!fragment) break;
        const frame = port.getBoundingClientRect();
        if (fragment.top < frame.top || fragment.bottom > frame.bottom)
          port.scrollTop += (fragment.top - frame.top - frame.height / 2 + fragment.height / 2) / scale;
      }
    }
  }
  // Placement and size edits preserve incidence. Only membership, representation,
  // source identity and owned-note identity affect this index.
  const membership = createMemo(h.records, new Map<string, SpaceSurface>(), {
    equals: (previous, next) => {
      if (previous.size !== next.size) return false;
      for (const [id, s] of next) {
        const old = previous.get(id);
        if (!old || old.type !== s.type || old.ref !== s.ref || old.section !== s.section || old.note?.noteId !== s.note?.noteId)
          return false;
      }
      return true;
    },
  });
  const indexHost = { records: membership, source: h.source, sectionContains:h.sectionContains };
  const byOccurrence = createMemo(() => {
    const index = new Map<string, Set<string>>();
    for (const t of items())
      if (t.visible)
        for (const endpoint of [t.a, t.b]) {
          for (const surface of candidates(endpoint, indexHost)) {
            let ids = index.get(surface.id);
            if (!ids) {
              ids = new Set();
              index.set(surface.id, ids);
            }
            ids.add(t.id);
          }
        }
    return index;
  });
  const renderIds = createMemo(() => {
    const ids = new Set<string>();
    if (tethers())
      for (const visible of h.visible()) for (const id of byOccurrence().get(visible) ?? []) ids.add(id);
    if (open() && editing()) ids.add(selected());
    return [...ids];
  });
  // Multiple visible links to the same address share its mounted geometry and observers.
  const endpoints = new Map<
    string,
    { value: ReturnType<typeof endpointView>; references: number; dispose: () => void }
  >();
  function sharedEndpoint(read: () => TetherEndpoint) {
    const current = createMemo(() => {
      const ep = read(),
        key = JSON.stringify(ep);
      let entry = endpoints.get(key);
      if (!entry) {
        entry = createRoot((dispose) => ({ value: endpointView(h, () => ep), dispose, references: 0 }));
        endpoints.set(key, entry);
      }
      const retained = entry;
      retained.references++;
      onCleanup(() => {
        if (--retained.references === 0) {
          endpoints.delete(key);
          retained.dispose();
        }
      });
      return retained.value;
    });
    return { view: () => current().view(), surface: () => current().surface() };
  }
  function Link(p: { id: string }) {
    const t = createMemo(() => byId().get(p.id)!);
    const a = sharedEndpoint(createMemo(() => t().a)),
      b = sharedEndpoint(createMemo(() => t().b));
    createEffect(() => {
      setViews(p.id, { a: a.view(), b: b.view() });
    });
    onCleanup(() => setViews(p.id, undefined!));
    const ends = createMemo(() => {
      const x = a.view().rect,
        y = b.view().rect;
      return x && y ? { start: edge(x, y), end: edge(y, x) } : undefined;
    });
    const routing = createMemo(() => t().style.routing);
    const d = createMemo(() => {
      const v = ends();
      if (!v) return '';
      const work = tetherWork.get(h.port());
      if (work) work.paths++;
      return tetherPath(v.start, v.end, routing());
    });
    const hot = () => hover() === p.id || (open() && selected() === p.id);
    createEffect(() => {
      if (!hot() || !tethers() || !t().visible) return;
      const layer = 'tether:' + p.id;
      const ranges: ReturnType<typeof h.editor.textRanges.snapshot>[] = [];
      for (const endpoint of [a, b]) {
        const v = endpoint.view(),
          s = endpoint.surface();
        if (!s || !v.rect) continue;
        const el = h.port().querySelector<HTMLElement>('[data-occurrence="' + CSS.escape(s.id) + '"]');
        if (el) {
          el.classList.add('tether-highlight');
          onCleanup(() => el.classList.remove('tether-highlight'));
        }
        if (v.key && v.range)
          try {
            ranges.push(h.editor.textRanges.snapshot(v.key, v.range.start, v.range.end));
          } catch {
            /* A released mount will invalidate the endpoint. */
          }
      }
      if (ranges.length) untrack(() => h.editor.decorations.attachRanges(layer, ranges));
      onCleanup(() => h.editor.decorations.disposeSession(layer));
    });
    const showLabel = createMemo(() => !!t().label && (!h.overview() || hot()));
    let path!: SVGPathElement;
    const [at, setAt] = createSignal<Point>({ x: 0, y: 0 });
    createEffect(() => {
      d();
      const ratio = t().position;
      if (!showLabel()) return;
      const frame = requestAnimationFrame(() => {
        if (path?.isConnected) {
          const q = path.getPointAtLength(path.getTotalLength() * ratio);
          setAt({ x: q.x, y: q.y });
        }
      });
      onCleanup(() => cancelAnimationFrame(frame));
    });
    const marker = 'tether-' + crypto.randomUUID();
    return (
      <Show when={tethers() && t().visible && d()}>
        <g
          data-tether-id={p.id}
          data-emphasis={hot() || (!!incident() && [a.surface()?.id, b.surface()?.id].includes(incident()))}
          onPointerEnter={() => emphasise(p.id)}
          onPointerLeave={() => emphasise('')}
        >
          <defs>
            <marker
              id={marker}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <Show
                when={t().style.marker === 'arrow'}
                fallback={<circle cx="5" cy="5" r="4" fill={t().style.colour} />}
              >
                <path d="M0 0L10 5L0 10Z" fill={t().style.colour} />
              </Show>
            </marker>
          </defs>
          <path
            ref={path}
            d={d()}
            fill="none"
            stroke={t().style.colour}
            stroke-width={t().style.width}
            stroke-dasharray={t().style.stroke === 'dashed' ? '6 5' : undefined}
            marker-end={t().style.marker === 'none' ? undefined : 'url(#' + marker + ')'}
          />
          <path
            class="tether-hit"
            d={d()}
            fill="none"
            stroke="transparent"
            stroke-width="6"
            onClick={() => pick(p.id)}
          >
            <title>{t().label || 'Unlabelled Tether'}</title>
          </path>
          <Show when={showLabel()}>
            <text
              x={at().x}
              y={at().y - 5}
              text-anchor={t().style.align}
              fill={t().style.textColour}
              font-family={t().style.font}
              font-size={String(t().style.fontSize)}
            >
              {t().label}
            </text>
          </Show>
        </g>
      </Show>
    );
  }
  function Layer() {
    return (
      <svg class="tether-layer" aria-hidden="true">
        <For each={renderIds()}>{(id) => <Link id={id} />}</For>
        <Show when={draft()?.origin && pointer()}>
          {(end) => {
            const start = () => draft()!.origin!,
              o = h.origin;
            return (
              <path
                class="tether-preview"
                d={tetherPath({ x: start().x - o().x, y: start().y - o().y }, end(), 'curved')}
              />
            );
          }}
        </Show>
      </svg>
    );
  }
  function VisibilityControls() {
    return <>
          <label>
            <input
              type="checkbox"
              checked={liminal()}
              onChange={(e) => showLiminal(e.currentTarget.checked)}
            />
            Liminal associations
          </label>
          <label>
            <input
              type="checkbox"
              checked={tethers()}
              onChange={(e) => showTethers(e.currentTarget.checked)}
            />
            Authored Tethers
          </label>
    </>;
  }
  const hint = () => busy()
              ? 'Confirming…'
              : draft()?.relink
                ? 'Choose replacement endpoint'
                : draft()?.first
                  ? 'From ' +
                    (draft()!.first!.selection ? 'passage' : label(draft()!.first!.endpoint)) +
                    '. Choose destination.'
                  : 'Choose first endpoint';
  createEffect(() => {
    if (open() && !editing() && items().length) select(items()[0].id);
  });
  function Inspector() {
    return (
      <Show when={open()}>
        <aside class="tether-inspector" aria-label="Tether Inspector">
          <label>
            Tether{' '}
            <select
              aria-label="Select Tether"
              value={selected()}
              onKeyDown={(e) => {
                const el = e.currentTarget,
                  last = el.options.length - 1;
                if (last < 0 || e.altKey || e.metaKey || e.ctrlKey) return;
                const index = {
                  Home: 0,
                  End: last,
                  ArrowUp: Math.max(0, el.selectedIndex - 1),
                  ArrowDown: Math.min(last, el.selectedIndex + 1),
                }[e.key];
                if (index === undefined) return;
                e.preventDefault();
                e.stopPropagation();
                el.selectedIndex = index;
                select(el.value);
              }}
              onChange={(e) => select(e.currentTarget.value)}
            >
              <For each={items()}>
                {(t, i) => (
                  <option selected={selected() === t.id} value={t.id}>
                    {t.label || 'Tether ' + (i() + 1)}
                  </option>
                )}
              </For>
            </select>
          </label>
          <Show when={editing()}>
            {(get) => {
              const update = (patch: Partial<Tether>) => edit(get().id, patch, 'Edit Tether'),
                style = (patch: Partial<TetherStyle>) => update({ style: { ...get().style, ...patch } });
              return (
                <>
                  <label>
                    Label{' '}
                    <input
                      value={get().label}
                      maxlength={2048}
                      onChange={(e) => update({ label: e.currentTarget.value })}
                    />
                  </label>
                  <label>
                    Label position{' '}
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step=".01"
                      value={get().position}
                      onChange={(e) => update({ position: e.currentTarget.valueAsNumber })}
                    />
                  </label>
                  <For each={['routing', 'stroke', 'marker', 'font', 'align'] as const}>
                    {(field) => (
                      <label>
                        {styleNames[field]}{' '}
                        <select
                          aria-label={styleNames[field]}
                          value={get().style[field]}
                          onChange={(e) => style({ [field]: e.currentTarget.value })}
                        >
                          <For
                            each={
                              {
                                routing: ['straight', 'curved', 'orthogonal'],
                                stroke: ['solid', 'dashed'],
                                marker: ['none', 'dot', 'arrow'],
                                font: tetherFonts,
                                align: ['start', 'middle', 'end'],
                              }[field]
                            }
                          >
                            {(opt) => <option>{opt}</option>}
                          </For>
                        </select>
                      </label>
                    )}
                  </For>
                  <For each={['colour', 'textColour'] as const}>
                    {(field) => (
                      <label>
                        {field === 'colour' ? 'Line colour' : 'Label colour'}{' '}
                        <input
                          type="color"
                          value={get().style[field]}
                          onChange={(e) => style({ [field]: e.currentTarget.value })}
                        />
                      </label>
                    )}
                  </For>
                  <For each={['width', 'fontSize'] as const}>
                    {(field) => (
                      <label>
                        {field === 'width' ? 'Line width' : 'Font size'}{' '}
                        <input
                          type="number"
                          min={field === 'width' ? 0.5 : 9}
                          max={field === 'width' ? 12 : 40}
                          step={field === 'width' ? 0.5 : 1}
                          value={get().style[field]}
                          onChange={(e) => {
                            if (
                              e.currentTarget.validity.valid &&
                              Number.isFinite(e.currentTarget.valueAsNumber)
                            )
                              style({ [field]: e.currentTarget.valueAsNumber });
                          }}
                        />
                      </label>
                    )}
                  </For>
                  <label>
                    <input
                      type="checkbox"
                      checked={get().visible}
                      onChange={(e) => update({ visible: e.currentTarget.checked })}
                    />
                    Show this Tether
                  </label>
                  <For each={['a', 'b'] as const}>
                    {(side) => (
                      <fieldset>
                        <legend>Endpoint {side.toUpperCase()}</legend>
                        <small>{label(get()[side])}</small>
                        <output>{views[get().id]?.[side]?.status}</output>
                        <button onClick={() => void reveal(get()[side], get().id, side)}>
                          Reveal {side.toUpperCase()}
                        </button>
                        <button onClick={() => beginRelink(get(), side)}>Relink {side.toUpperCase()}</button>
                        <button disabled={chooseOccurrence(get()[side],h).surface?.type==='portal'} onClick={() => binding(get(), side)}>
                          {get()[side].binding === 'logical'
                            ? 'Bind to occurrence'
                            : 'Bind to logical target'}
                        </button>
                        <Show when={get()[side].binding === 'logical'}>
                          <label>
                            Display occurrence{' '}
                            <select
                              value={
                                (get()[side] as Extract<TetherEndpoint, { binding: 'logical' }>)
                                  .preferredOccurrenceId ?? ''
                              }
                              onChange={(e) =>
                                update({
                                  [side]: {
                                    ...get()[side],
                                    preferredOccurrenceId: e.currentTarget.value || undefined,
                                  },
                                })
                              }
                            >
                              <option value="">Automatic</option>
                              <For
                                each={[...h.records().values()].filter((s) => {
                                  const ep = get()[side];
                                  return ep.binding === 'logical' && eligibleDisplay(ep.target, s, h);
                                })}
                              >
                                {(s) => (
                                  <option value={s.id}>
                                    {s.type} · {s.id}
                                  </option>
                                )}
                              </For>
                            </select>
                          </label>
                        </Show>
                      </fieldset>
                    )}
                  </For>
                  <button
                    onClick={() => {
                      save(
                        'Delete Tether',
                        items().filter((t) => t.id !== get().id),
                      );
                      select(items()[0]?.id ?? '');
                    }}
                  >
                    Delete Tether
                  </button>
                </>
              );
            }}
          </Show>
          <Show when={status()}>
            <output>{status()}</output>
          </Show>
        </aside>
      </Show>
    );
  }
  return { Layer, VisibilityControls, Inspector, choose, liminal, draft, start, cancel, hint, editing, reveal, surfaceEndpoint };
}
