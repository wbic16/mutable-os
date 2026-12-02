import { batch, createEffect, createMemo, createSignal, onCleanup, untrack } from 'solid-js';
import type { RetainedDocumentSession } from '../../application/document-sessions';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import type { SpaceSurface } from './manifest';
import type { Point, TetherEndpoint } from './tethers';
import { clippedRect, type Rect } from '../folio/threads';
import { portalBlockChoices, resolvePortalBlock } from '../portals/model';
import { observeFontLayout } from '../../rendering/font-layout';
import { passageDefinition, portalStart } from '../portals/bounded';

export const tetherWork = new WeakMap<
  HTMLElement,
  { resolutions: number; measurements: number; elementReads: number; paths: number }
>();
type ReadBounds = (element: Element) => DOMRect;
type MeasureEndpoint = (read: ReadBounds) => void;

/** One read phase per Space. Solid publishes the changed SVG geometry after every endpoint has read layout. */
export function endpointFrames(port: () => HTMLElement) {
  const pending = new Set<MeasureEndpoint>();
  let frame = 0;
  function flush() {
    frame = 0;
    const work = [...pending];
    pending.clear();
    const bounds = new Map<Element, DOMRect>();
    const read: ReadBounds = (element) => {
      let box = bounds.get(element);
      if (!box) {
        const work = tetherWork.get(port());
        if (work) work.elementReads++;
        box = element.getBoundingClientRect();
        bounds.set(element, box);
      }
      return box;
    };
    batch(() => {
      for (const measure of work) measure(read);
    });
  }
  onCleanup(() => {
    cancelAnimationFrame(frame);
    pending.clear();
  });
  return {
    schedule(measure: MeasureEndpoint) {
      pending.add(measure);
      if (!frame) frame = requestAnimationFrame(flush);
    },
    cancel(measure: MeasureEndpoint) {
      pending.delete(measure);
    },
  };
}
export interface GeometryHost {
  editor: ReactiveEditor;
  frames: ReturnType<typeof endpointFrames>;
  port(): HTMLElement;
  scale(): number;
  visible(): readonly string[];
  records(): Map<string, SpaceSurface>;
  source(s: SpaceSurface): string;
  sectionContains?(s: SpaceSurface, target: {blockId: string; placementId?: string}): boolean;
  availability(s: SpaceSurface): string | undefined;
  westMargin(s: SpaceSurface): number;
  watchAnchor(id: string): () => number;
  session(id: string): RetainedDocumentSession | undefined;
  viewport(): { x: number; y: number; width: number; height: number };
  bounds(s: SpaceSurface): { x: number; y: number; width: number; height: number };
  origin(): Point;
}
/** Watch segment membership separately from offsets. A split or an explicit
 * duplicate can make the same durable ID ambiguous in another paragraph. */
export function watchPassageMembership(editor: ReactiveEditor) {
  const watches = new Map<string, { users: number; revision: ReturnType<typeof createSignal<number>> }>();
  const stop = editor.repository.subscribeChanges((change) => {
    if (!watches.size || (change.residentPayload && !change.annotationOrigins?.size)) return;
    for (const [key, previous] of change.previousContents) {
      if (previous?.inlineKind !== 'standoff') continue;
      const counts = new Map<string, number>();
      function count(values: unknown, sign: number) {
        if (!Array.isArray(values)) return;
        for (const p of values)
          if (
            p?.type === 'portal/passage' &&
            !p.isDeleted &&
            !p.externalDefinition &&
            watches.has(p.annotationId)
          )
            counts.set(p.annotationId, (counts.get(p.annotationId) ?? 0) + sign);
      }
      count(previous.payload.standoffProperties, -1);
      count(
        editor.repository.residentAnnotations(key) ??
          editor.repository.readState().contents[key]?.payload.standoffProperties,
        1,
      );
      for (const [id, delta] of counts) if (delta) watches.get(id)!.revision[1]((value) => value + 1);
    }
  });
  onCleanup(stop);
  return (id: string) => {
    let entry = watches.get(id);
    if (!entry) {
      entry = { users: 0, revision: createSignal(0) };
      watches.set(id, entry);
    }
    entry.users++;
    onCleanup(() => {
      if (--entry.users === 0) watches.delete(id);
    });
    return entry.revision[0];
  };
}
type Occurrences = Pick<GeometryHost, 'records' | 'source' | 'sectionContains'>;
export function eligibleDisplay(
  target: Extract<TetherEndpoint, { binding: 'logical' }>['target'],
  s: SpaceSurface,
  h: Occurrences,
) {
  if (s.type === 'portal' || h.source(s) !== target.documentId) return false;
  if (target.kind === 'note') return s.note?.noteId === target.noteId;
  if (target.kind === 'resource') return !s.note;
  if(s.section && h.sectionContains && !h.sectionContains(s,target)) return false;
  return !s.note || s.note.noteId === target.noteId;
}
export function candidates(e: TetherEndpoint, h: Occurrences): SpaceSurface[] {
  const rows = h.records();
  if (e.binding === 'occurrence') {
    const occurrence = rows.get(e.occurrenceId);
    return occurrence ? [occurrence] : [];
  }
  const target = e.target;
  const preferred = e.preferredOccurrenceId && rows.get(e.preferredOccurrenceId);
  if (preferred && eligibleDisplay(target, preferred, h)) return [preferred];
  const choices = [...rows.values()].filter((s) => eligibleDisplay(target, s, h));
  if (target.kind === 'resource' || target.kind === 'note') return choices;
  const preferredKind = target.noteId ? 'sticky-note' : 'document-scroll';
  const papers = choices.filter((s) => s.type === preferredKind);
  return papers.length ? papers : choices;
}
export function chooseOccurrence(e: TetherEndpoint, h: Occurrences & Pick<GeometryHost, 'visible'>) {
  const choices = candidates(e, h);
  if (e.binding === 'occurrence') return { surface: choices[0], status: 'Missing occurrence' };
  if (choices.length === 1) return { surface: choices[0], status: '' };
  const visible = choices.filter((s) => h.visible().includes(s.id));
  const unique = visible.length === 1 ? visible[0] : undefined;
  return {
    surface: unique,
    status: choices.length ? 'Choose a display occurrence' : 'Source has no occurrence',
  };
}
export function sourcePart(h: GeometryHost, ep: TetherEndpoint, session: RetainedDocumentSession) {
  if (ep.binding !== 'logical' || !('blockId' in ep.target)) return;
  const t = ep.target,
    doc = h.editor.repository.findDocumentResource(t.documentId);
  if (!doc) return;
  const work = tetherWork.get(h.port());
  if (work) work.resolutions++;
  const rows = portalBlockChoices(h.editor.repository.readState(), doc.key, true);
  const pk =
    t.kind === 'passage'
      ? portalStart(h.editor, rows, { ...t, scope: { kind: 'passage', anchorId: t.anchorId, excerpt: '' } })
      : resolvePortalBlock(rows, t);
  const node = pk && session.projection.nodeForPlacement(pk);
  return node ? { node, owner: doc.key } : undefined;
}
export interface EndpointView {
  status: string;
  rect?: Rect;
  key?: string;
  range?: { start: number; end: number };
}
export function endpointView(h: GeometryHost, endpoint: () => TetherEndpoint) {
  const picked = createMemo(() => chooseOccurrence(endpoint(), h)),
    surface = () => picked().surface;
  const session = createMemo(() => {
    const s = surface();
    return s && h.visible().includes(s.id) ? h.session(s.id) : undefined;
  });
  const membership = createMemo(() => {
    const ep = endpoint();
    return session() && ep.binding === 'logical' && ep.target.kind === 'passage'
      ? h.watchAnchor(ep.target.anchorId)
      : undefined;
  });
  const part = createMemo(() => {
    const ep = endpoint(),
      se = session();
    if (!se || ep.binding !== 'logical' || !('blockId' in ep.target)) return;
    membership()?.();
    se.projection.structureVersion();
    return untrack(() => sourcePart(h, ep, se));
  });
  const range = createMemo(() => {
    const n = part(),
      ep = endpoint();
    if (!n || ep.binding !== 'logical' || ep.target.kind !== 'passage') return;
    const id = ep.target.anchorId,
      repo = h.editor.repository,
      c = repo.state.contents[n.node.contentKey];
    if (!c || !passageDefinition(h.editor, n.owner, id)) return;
    void c.inlineRevision;
    const properties = repo.residentAnnotations(c.key) ?? c.payload.standoffProperties;
    const matches = (Array.isArray(properties) ? properties : []).filter(
      (p) => p.type === 'portal/passage' && p.annotationId === id && !p.isDeleted && !p.externalDefinition,
    );
    const p = matches[0];
    if (
      matches.length === 1 &&
      Number.isInteger(p.start) &&
      Number.isInteger(p.end) &&
      p.start >= 0 &&
      p.end >= p.start
    )
      return { start: p.start as number, end: (p.end as number) + 1 };
  });
  const inViewport = createMemo(() => {
    const s = surface();
    if (!s || !h.visible().includes(s.id)) return false;
    const b = h.bounds(s),
      vp = h.viewport();
    return b.x + b.width > vp.x && b.x < vp.x + vp.width && b.y + b.height > vp.y && b.y < vp.y + vp.height;
  });
  // Keep fragments relative to the paper. Pan, zoom and paper translation can then
  // clip/reposition them using the already sampled world viewport.
  const state = createMemo(() => {
    const s = surface(),
      ep = endpoint();
    if (!s) return picked().status;
    if (ep.binding === 'occurrence' && s.type === 'portal') return 'Surface';
    if (!inViewport()) return 'Outside viewport';
    const issue = ep.binding === 'logical' && h.availability(s);
    if (issue) return issue;
    if (ep.binding !== 'logical' || !('blockId' in ep.target)) return 'Surface';
    if (s.type === 'resource-card') return 'Passage or block on resource card';
    if (!session()) return 'Occurrence unmounted';
    return part() ? 'Text' : 'Missing or ambiguous target';
  });
  type LocalFragments = {
    status: string;
    key?: string;
    range?: { start: number; end: number };
    fragments?: Rect[];
  };
  const [local, setLocal] = createSignal<LocalFragments>({ status: 'Locating endpoint' });
  createEffect(() => {
    if (state() !== 'Text') return;
    const se = session()!,
      n = part()!,
      key = n.node.key,
      ep = endpoint();
    const el = se.element.closest<HTMLElement>('.space-sheet')!;
    const port = h.port();
    setLocal({ status: 'Locating endpoint' });
    const ro = new ResizeObserver(schedule);
    const width = createMemo(() => {
      const s = surface()!;
      const b = h.bounds(s);
      return [s.width, b.width, h.westMargin(s), s.presentation?.mode].join('/');
    });
    createEffect(() => {
      width();
      range();
      h.editor.repository.state.contents[n.node.contentKey]?.inlineRevision;
      schedule();
    });
    function layout(read: ReadBounds) {
      const r = range(),
        c = h.editor.repository.readState().contents[n.node.contentKey];
      if (!c || (ep.binding === 'logical' && ep.target.kind === 'passage' && !r)) {
        setLocal({ status: 'Missing or ambiguous target' });
        return;
      }
      const m = h.editor.mounts.get(key);
      if (!m) {
        setLocal({ status: 'Block unmounted', key, range: r });
        return;
      }
      const work = tetherWork.get(port);
      if (work) work.measurements++;
      const scale = h.scale(),
        paper = read(el),
        flow = m.focusElement,
        box = read(flow);
      const rects = r
        ? h.editor.measurements.retainedRangeRects(key, r.start, r.end, c.inlineRevision, box, scale)
        : [box];
      const cut = flow.closest<HTMLElement>('.sticky-cut');
      const clip = cut?.closest('[data-finite=true]')
        ? cut
        : surface()?.presentation?.mode === 'constrained'
          ? flow.closest<HTMLElement>('.space-local')
          : undefined;
      const fragments = (clip ? rects.map((f) => clippedRect(f, read(clip))).filter((f) => !!f) : rects).map(
        (f) => ({
          left: (f.left - paper.left) / scale,
          right: (f.right - paper.left) / scale,
          top: (f.top - paper.top) / scale,
          bottom: (f.bottom - paper.top) / scale,
        }),
      );
      setLocal({
        key,
        range: r,
        fragments,
        status: fragments.length
          ? r
            ? 'Passage'
            : 'Block'
          : clip
            ? cut
              ? 'Another note face'
              : 'Hidden in constrained paper'
            : 'Outside viewport',
      });
    }
    function schedule() {
      h.frames.schedule(layout);
    }
    let stopFont: (() => void) | undefined;
    let observed: HTMLElement | undefined;
    function observe() {
      const m = h.editor.mounts.get(key);
      if (observed) ro.unobserve(observed);
      stopFont?.();
      observed = m?.focusElement;
      if (observed) {
        ro.observe(observed);
        stopFont = observeFontLayout(observed, fontLoaded);
      }
      schedule();
    }
    ro.observe(el);

    const content = el.querySelector('.sticky-content,.space-local > :first-child');
    if (content) ro.observe(content);
    observe();
    const stop = h.editor.mounts.subscribe(
      (k) => {
        if (k === key) observe();
      },
      (k) => {
        if (k === key) observe();
      },
    );
    el.addEventListener('scroll', schedule, true);

    el.addEventListener('note-face-layout', schedule);
    function fontLoaded() {
      h.editor.measurements.invalidateRanges(key);
      schedule();
    }
    document.fonts?.addEventListener('loadingdone', fontLoaded);
    onCleanup(() => {
      stop();
      ro.disconnect();
      h.frames.cancel(layout);
      el.removeEventListener('scroll', schedule, true);
      stopFont?.();
      el.removeEventListener('note-face-layout', schedule);
      document.fonts?.removeEventListener('loadingdone', fontLoaded);
    });
  });
  const view = createMemo<EndpointView>(
    () => {
      const status = state(),
        s = surface();
      if (!s || (status !== 'Surface' && status !== 'Text')) return { status };
      const b = h.bounds(s),
        o = h.origin();
      if (status === 'Surface')
        return {
          status,
          rect: { left: b.x - o.x, top: b.y - o.y, right: b.x + b.width - o.x, bottom: b.y + b.height - o.y },
        };
      const { key, range, fragments, status: localStatus } = local();
      if (!fragments?.length) return { status: localStatus, key, range };
      const vp = h.viewport(),
        clip = {
          left: vp.x - b.x,
          top: vp.y - b.y,
          right: vp.x + vp.width - b.x,
          bottom: vp.y + vp.height - b.y,
        };
      for (const fragment of fragments) {
        const f = clippedRect(fragment, clip);
        if (f)
          return {
            status: localStatus,
            key,
            range,
            rect: {
              left: f.left + b.x - o.x,
              right: f.right + b.x - o.x,
              top: f.top + b.y - o.y,
              bottom: f.bottom + b.y - o.y,
            },
          };
      }
      return { status: 'Outside viewport', key, range };
    },
    { status: 'Locating endpoint' },
    {
      equals: (a, b) =>
        !!a &&
        a.status === b.status &&
        a.key === b.key &&
        a.range?.start === b.range?.start &&
        a.range?.end === b.range?.end &&
        a.rect?.left === b.rect?.left &&
        a.rect?.right === b.rect?.right &&
        a.rect?.top === b.rect?.top &&
        a.rect?.bottom === b.rect?.bottom,
    },
  );
  return { view, surface, part, range };
}
