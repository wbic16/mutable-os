import { paperDetail } from './detail';
import type {PaperDetail} from '../../rendering/block-render-geometry';
import { createEffect, createMemo, createSignal, untrack, onCleanup, onMount, Show } from 'solid-js';
import type { RetainedDocumentSession } from '../../application/document-sessions';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import type { CanvasCamera } from '../../reactive-editor/workspace-presentation';
import type { LocalCoordinates } from '../../runtime/local-coordinates';
import { createCanvasInteractions } from '../canvas/interactions';
import { attachScrollTrackpad } from './trackpad';
import { drawDocumentOverview } from './overview';
import './scrollspace.css';
import type {SpaceSession} from './resource';

/** All camera offsets are relative to the paper in world CSS pixels. The
 * scrollport itself is scaled so the browser and virtualiser agree on units. */
export function createScrollspace(editor: ReactiveEditor, session: RetainedDocumentSession, outer?: LocalCoordinates, space?: SpaceSession, openFlint?: (transfer?: boolean) => void) {
  const [requested, setActive] = createSignal(false);
  const eligible = () => session.host.port?.kind === 'flint-tab' &&
    !session.host.port.surfaceContainer;
  const active = () => !!space || requested() && eligible();
  const [scale, setScale] = createSignal(1);
  // The single-document Flint presentation supports native keyboard navigation
  // throughout its editing zoom range. Only an extreme fit needs lighter rows.
  const detail = createMemo<PaperDetail>(previous => {
    const effectiveScale = scale() * (outer?.scale() ?? 1);
    return active() && effectiveScale < .5 ? paperDetail(previous, 16 * effectiveScale, 1, 8) : 'live';
  }, 'live');
  const [notice, setNotice] = createSignal('');
  const [preview, setPreview] = createSignal<{ canvas: HTMLCanvasElement; zoom: number }>();
  let returnFromPreview: (() => void) | undefined;
  let port!: HTMLElement, paper!: HTMLElement;
  let cameraBookmark: CanvasCamera | undefined;
  let flintBookmark = { left: 0, top: 0 };
  const coordinates: LocalCoordinates = {
    scale: () => (outer?.scale() ?? 1) * (active() ? scale() : 1),
    scaledScrollport: () => active() ? port : undefined,
  };
  onCleanup(session.host.useContentCoordinates(coordinates));
  const camera = (): CanvasCamera => ({
    zoom: scale(), x: port.scrollLeft - paper.offsetLeft, y: port.scrollTop - paper.offsetTop,
  });
  const apply = (value: CanvasCamera) => {
    if (scale() !== value.zoom) {
      // Publish layout before resolving the padding at the new viewport size.
      port.style.setProperty('--scrollspace-scale', String(value.zoom));
      setScale(value.zoom);
    }
    port.scrollLeft = paper.offsetLeft + value.x;
    port.scrollTop = paper.offsetTop + value.y;
  };
  // A completed or cancelled composition ends its transition notice.
  createEffect(() => {
    if (!notice()) return;
    const dismiss = () => setNotice('');
    session.element.addEventListener('compositionend', dismiss);
    onCleanup(() => session.element.removeEventListener('compositionend', dismiss));
  });
  const input = createCanvasInteractions({
    available: () => active() && !preview(), parentScale: outer?.scale, layout: () => {
      const surface = space?.state().surfaces[0];
      return {camera:camera(), placements:surface ? [{id:surface.id,bounds:{x:surface.x,y:surface.y,width:surface.width,height:1},objectId:surface.ref,order:0}] : []};
    },
    camera: apply, bounds: (_id, bounds) => space?.move(bounds.x,bounds.y),
  });
  createEffect(() => {
    const preview = input.previewCamera();
    if (preview && active()) apply(preview);
  });
  onCleanup(input.cancel);
  const home = () => {
    input.finish();
    apply({ zoom: scale(), x: (paper.offsetWidth - port.clientWidth) / 2, y: -32 / scale() });
  };
  const closePreview = (focus = true) => {
    if (!preview()) return;
    setPreview(undefined);
    if (focus) returnFromPreview?.();
    returnFromPreview = undefined;
  };
  createEffect(() => { if (!active()) closePreview(false); });
  const navigate = (transfer = false) => {
    try {
      if (!eligible() && !space) return;
      if (space) { editor.documentSessions!.presentations.check(session); openFlint?.(transfer); return; }
      if (editor.features.persistentScrollspace && editor.commandRegistry.owner('scrollspace.open')) {
        editor.documentSessions!.presentations.check(session);
        const root = session.projection.node(session.rootKey)!;
        const documentId = (root.payload.metadata as {documentId?:string})?.documentId ?? root.payload.id;
        void Promise.resolve(editor.commandRegistry.execute('scrollspace.open',{targetKey:root.key,args:{documentId, originSession:session.id,transfer}}))
          .catch(error => setNotice(String(error)));
        return;
      }
      editor.documentSessions!.presentations.check(session);
      closePreview();
      const entering = !active();
      const key = editor.focus.state.focusedKey ?? editor.focus.state.lastFocusedKey;
      const mount = key && session.projection.node(key) ? editor.mounts.get(key) : undefined;
      const fromControl = document.activeElement instanceof HTMLButtonElement ||
        document.activeElement === port;
      const selection = fromControl && mount?.captureInlineSelection?.();
      const scroller = session.host.port?.scrollport ?? port;
      if (entering) flintBookmark = { left: scroller.scrollLeft, top: scroller.scrollTop };
      else { input.finish(); cameraBookmark = camera(); }
      setActive(entering);
      setNotice('');
      if (fromControl && mount?.root.isConnected) {
        mount.focusElement.focus({ preventScroll: true });
        if (selection) mount.restoreInlineSelection?.(selection);
      }
      if (entering) {
        if (cameraBookmark) apply(cameraBookmark);
        else home();
      } else {
        scroller.scrollLeft = flintBookmark.left;
        scroller.scrollTop = flintBookmark.top;
      }
    } catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
  };
  const zoom = (factor: number) => {
    const z = scale();
    input.zoom(factor, { x: port.clientWidth * z / 2, y: port.clientHeight * z / 2 });
  };
  const fit = (whole: boolean) => {
    input.finish();
    const width = port.clientWidth * scale(), height = port.clientHeight * scale();
    const z = Math.min(4, Math.max(1, width - 48) / paper.offsetWidth,
      whole ? Math.max(1, height - 48) / paper.offsetHeight : Infinity);
    if (!editor.features.scrollGeometricRendering && whole && z < .5) {
      try {
        editor.documentSessions!.presentations.check(session);
        const canvas = drawDocumentOverview(paper, z);
        const focused = document.activeElement;
        const key = editor.focus.state.focusedKey ?? editor.focus.state.lastFocusedKey;
        const node = key ? session.projection.node(key) : undefined;
        const mount = node ? editor.mounts.get(node.key) : undefined;
        const version = node && editor.repository.state.contents[node.contentKey]?.revision;
        const selection = mount?.captureInlineSelection?.();
        returnFromPreview = () => {
          const target = focused instanceof HTMLElement && port.contains(focused) ? focused : mount?.focusElement;
          (target?.isConnected ? target : port).focus({preventScroll: true});
          if (!selection || !node || !mount?.root.isConnected) return;
          if (editor.repository.state.contents[node.contentKey]?.revision === version) mount.restoreInlineSelection?.(selection);
          else {
            const set = editor.selections.sets[node.key], primary = set?.items.find(item => item.id === set.primaryId);
            if (primary) mount.restoreInlineSelection?.({anchor: primary.anchor.boundary.index, head: primary.head.boundary.index});
          }
        };
        setNotice('');
        setPreview({canvas, zoom:z});
        port.parentElement?.querySelector<HTMLButtonElement>('.scrollspace-resume')?.focus({preventScroll:true});
      } catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
      return;
    }
    apply({ zoom: z, x: (paper.offsetWidth - width / z) / 2, y: -24 / z });
  };
  const attach = (element: HTMLElement) => {
    port = element;
    const wheel = (event: WheelEvent) => {
      if (!active() || !event.altKey || event.ctrlKey || event.metaKey) return;
      // A self-managed editor or embedded scroller owns its local gestures.
      if (event.target instanceof Element && event.target.closest('textarea,input,select,.cm-editor,[contenteditable=false] iframe')) return;
      const rect = port.getBoundingClientRect(), parentScale = outer?.scale() ?? 1;
      input.wheel(event, { x: (event.clientX - rect.left) / parentScale, y: (event.clientY - rect.top) / parentScale }, true);
    };
    const pointer = (event: PointerEvent) => {
      if (active() && event.target instanceof Node && !paper.contains(event.target)) input.start(event, 'pan');
    };
    const key = (event: KeyboardEvent) => {
      if (!active() || event.target !== port || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      switch (event.key) {
        case '+': case '=': zoom(1.25); break;
        case '-': zoom(1 / 1.25); break;
        case '0': zoom(1 / scale()); break;
        case 'Home': home(); break;
        case 'ArrowLeft': port.scrollLeft -= 64 / scale(); break;
        case 'ArrowRight': port.scrollLeft += 64 / scale(); break;
        case 'ArrowUp': port.scrollTop -= 64 / scale(); break;
        case 'ArrowDown': port.scrollTop += 64 / scale(); break;
        default: return;
      }
      event.preventDefault();
    };
    createEffect(() => {
      if (!active() || preview()) return;
      port.addEventListener('wheel', wheel, { passive: false });
      onCleanup(attachScrollTrackpad(port, input, outer?.scale));
      port.addEventListener('pointerdown', pointer);
      port.addEventListener('keydown', key);
      onCleanup(() => {
        port.removeEventListener('wheel', wheel);
        port.removeEventListener('pointerdown', pointer);
        port.removeEventListener('keydown', key);
        input.cancel();
      });
    });
  };
  if (space) onMount(() => {
    let minX = 0, minY = 0, previousTop: number | undefined;
    const world = paper.parentElement!;
    const surface = createMemo(() => space.state().surfaces[0]);
    const width = createMemo(() => surface()?.width);
    createEffect(() => { const w=width(); if(w) paper.style.width = w+'px'; });
    createEffect(() => {
      const pos = input.previewBounds()?.bounds ?? surface();
      if (!pos) return;
      // Grow in integral chunks so fractional pointer samples cannot accumulate scroll rounding.
      const nextX = Math.min(minX,Math.floor(pos.x/256)*256), nextY = Math.min(minY,Math.floor(pos.y/256)*256);
      const left = nextX !== minX ? port.scrollLeft : 0, top = nextY !== minY ? port.scrollTop : 0;
      world.style.paddingLeft = (800 + pos.x - nextX) + 'px';
      const paddingTop=600 + pos.y - nextY;
      world.style.paddingTop = paddingTop + 'px';
      world.style.paddingRight = (800 + Math.max(0,-pos.x)) + 'px';
      world.style.paddingBottom = (600 + Math.max(0,-pos.y)) + 'px';
      world.style.setProperty('--space-origin-x',(800-nextX)+'px');
      world.style.setProperty('--space-origin-y',(600-nextY)+'px');
      if (minX !== nextX) port.scrollLeft = left + minX-nextX;
      if (minY !== nextY) port.scrollTop = top + minY-nextY;
      minX=nextX; minY=nextY;
      if (previousTop === undefined)
        untrack(()=>apply({zoom:scale(),x:(paper.offsetWidth-port.clientWidth)/2-pos.x,y:-32/scale()-pos.y}));
      if (previousTop !== paddingTop) {
        const delta=previousTop===undefined ? undefined : paddingTop-previousTop;
        untrack(()=>port.dispatchEvent(new CustomEvent('scrollspace-origin',{detail:delta})));
      }
      previousTop=paddingTop;
    });
    createEffect(() => {
      const grid=space.state().grid, z=scale();
      const step=grid.spacing * 2 ** Math.round(Math.log2(32/(grid.spacing*z)));
      world.dataset.grid=grid.style;
      world.style.backgroundSize=step+'px '+step+'px';
      const phase=grid.style==='dots' ? step/2 : 0;
      world.style.backgroundPosition='calc(var(--space-origin-x) - '+phase+'px) calc(var(--space-origin-y) - '+phase+'px)';
      world.style.setProperty('--grid-radius',(1/z)+'px');
    });
  });
  const handle = () => space && <button class="space-move" type="button" title="Drag to move scroll. Arrow keys move one grid interval." aria-label="Move Scroll"
    onPointerDown={event=>{const surface=space.state().surfaces[0]; if(surface)input.start(event,'move',surface.id);}}
    onKeyDown={event=>{const p=space.state().surfaces[0], step=space.state().grid.spacing;
      const delta:Record<string,number[]>={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
      if(p && delta[event.key]){event.preventDefault();event.stopPropagation();space.move(p.x+delta[event.key][0],p.y+delta[event.key][1]);}}}>⠿ Move scroll</button>;
  const toggle = () => navigate(false);
  const switchApplication = editor.features.persistentScrollspace && editor.commandRegistry.owner('scrollspace.open')
    ? () => navigate(true) : undefined;
  const controls = () => <>
    <Show when={active() && preview()}>{current =>
      <section class="scrollspace-overview" aria-label="Document overview">{current().canvas}</section>
    }</Show>
    <Show when={active()}><nav class="scrollspace-controls" aria-label="Space navigation" onMouseDown={e => e.preventDefault()}>
      <Show when={!preview()} fallback={<>
        <span>Document overview · {Math.max(.1,Math.round(preview()!.zoom * 1000) / 10)}%</span>
        <button type="button" class="scrollspace-resume" onClick={() => closePreview()}>Return to Editing</button>
      </>}>
      <Show when={!space}><span>Scroll</span></Show>
      <button type="button" aria-label="Zoom out" onClick={() => zoom(1 / 1.25)}>−</button>
      <button type="button" title="Reset to 100%" aria-label="Reset to 100%" onClick={() => zoom(1 / scale())}>{Math.round(scale() * 100)}%</button>
      <button type="button" aria-label="Zoom in" onClick={() => zoom(1.25)}>+</button>
      <button type="button" onClick={() => fit(false)}>Fit Width</button>
      <button type="button" onClick={() => fit(true)}>Fit Document</button>
      <button type="button" onClick={home}>Return to Scroll</button>
      </Show>
      <button type="button" onClick={toggle}>{space ? "Open in Flint" : "Return to Flint"}</button>
      <Show when={space && switchApplication}><button type="button" onClick={switchApplication}>Switch to Flint</button></Show>
    </nav></Show>
    <Show when={notice()}><span role="status" class="scrollspace-notice">{notice()}</span></Show>
  </>;
  return { handle, active, detail, eligible, toggle, switchApplication, preview, coordinates, attach, paper: (el: HTMLElement) => { paper = el; }, controls };
}
