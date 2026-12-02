import { createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { clippedRect, threadCurve, type Rect } from '../folio/threads';
import type { DrawerInteraction, Endpoint } from './interaction';
import { threadPreferences as prefs } from './preferences';
import { observeFontLayout } from '../../rendering/font-layout';
import { useReactiveView } from '../../reactive-editor/context';

type Stroke = { x: number; y: number; tx: number; ty: number; path: string };
const center = (r: Rect) => ({x:(r.left+r.right)/2, y:(r.top+r.bottom)/2});

export function SemanticThreadLayer(props: {scope: DrawerInteraction; shell: HTMLElement; notice(message: string): void}) {
  const { coordinates } = useReactiveView();
  const scope = props.scope;
  const [strokes, draw] = createSignal<Stroke[]>([]);
  const [visible, show] = createSignal(false);
  const [stage, setStage] = createSignal<HTMLElement>();
  let svg!: SVGSVGElement, fade: ReturnType<typeof setTimeout> | undefined;
  onMount(() => {
    setStage(props.shell.closest<HTMLElement>('.page-drawer-layer,.liminal-frame') ?? props.shell.parentElement!);
  });
  createEffect(() => {
    const active = scope.active[0](), host = stage(), expanded = scope.expanded[0]();
    scope.membership[0]();
    if (!active || !host) return;
    const edge = props.shell.dataset.edge ?? 'south';
    const side = edge === 'west' || edge === 'east';
    const peers = scope.counterparts(active);
    const endpoints = [active.origin, ...peers];
    const relevant = endpoints.some(p => p.role === 'entry' && props.shell.contains(p.element));
    if (!relevant && expanded) {
      if (active.origin.role === 'anchor' && prefs.indicators.get()) {
        props.notice('Open the linked entry to view it'); onCleanup(() => props.notice(''));
      }
      return;
    }
    const highlighted = expanded ? endpoints.map(p => p.element) : [props.shell.querySelector('header')!];
    if (prefs.highlights.get()) {
      for (const el of highlighted) el.toggleAttribute('data-semantic-highlight', true);
      onCleanup(() => { for (const el of highlighted) el.removeAttribute('data-semantic-highlight'); });
    }
    if (expanded && !peers.length && active.origin.role === 'entry' && prefs.indicators.get()) {
      props.notice('Reference outside this view'); onCleanup(() => props.notice(''));
    }
    if (!expanded || !peers.length || !prefs.threads.get()) return;
    let frame = 0, ready = false, last = '';
    const doc = host.ownerDocument;
    // Ancestor scrollports clip each occurrence independently, including nested notes.
    const clips = new Map<Endpoint, HTMLElement[]>();
    const observed = new Set<Element>([host, props.shell]);
    function layout() {
      frame = 0;
      if (!svg?.isConnected) return;
      const cache = new Map<Element, DOMRect>();
      const rect = (el: Element) => {
        let box = cache.get(el);
        if (!box) cache.set(el, box = el.getBoundingClientRect());
        return box;
      };
      const stageBox = rect(svg), shellBox = rect(props.shell);
      const screen = {left:0, top:0, right:innerWidth, bottom:innerHeight};
      const positions = new Map<Endpoint, Rect>();
      let notice = '';
      for (const ep of endpoints) {
        const el = ep.element;
        const inShell = props.shell.contains(el);
        const mark = ep.role === 'entry' ? el.querySelector('.liminal-backlink,.ghost-mark') : el.querySelector('.ghost-marker-glyph');
        const bounds = rect(mark ?? el);
        const limits = [screen, stageBox, ...clips.get(ep)!.map(rect)];
        if (!inShell && host!.classList.contains('page-drawer-layer')) {
          if (edge === 'north') limits.push({...screen,top:shellBox.bottom});
          else if (edge === 'west') limits.push({...screen,left:shellBox.right});
          else if (edge === 'east') limits.push({...screen,right:shellBox.left});
          else limits.push({...screen,bottom:shellBox.top});
        }
        const clip = clippedRect(limits[0], ...limits.slice(1));
        const shown = clip && clippedRect(bounds,clip);
        if (shown) positions.set(ep,shown);
        else if (ep !== active!.origin) {
          const left = clip && bounds.right <= clip.left, right = clip && bounds.left >= clip.right;
          if (left || right) {
            notice = (left ? '← ' : '→ ') + (ep.role === 'anchor' ? 'Reference' : 'Entry') + (left ? ' to the left' : ' to the right');
            continue;
          }
          const above = bounds.bottom <= (clip?.top ?? stageBox.top);
          notice = (above ? '↑ ' : '↓ ') + (ep.role === 'anchor' ? 'Reference' : 'Entry') + (above ? ' above visible text' : ' below visible text');
        }
      }
      const strokes: Stroke[] = [];
      const source = positions.get(active!.origin);
      if (source && stageBox.width && stageBox.height) for (const peer of peers) {
        const dest = positions.get(peer);
        if (!dest) continue;
        const a = center(source), b = center(dest);
        const x=a.x-stageBox.left, y=a.y-stageBox.top, tx=b.x-stageBox.left, ty=b.y-stageBox.top;
        strokes.push({x,y,tx,ty,path:threadCurve(x,y,tx,ty,!side)});
      }
      const signature = JSON.stringify([stageBox.width,stageBox.height,strokes,notice]);
      if (signature === last) return;
      last = signature;
      svg.setAttribute('viewBox', `0 0 ${stageBox.width} ${stageBox.height}`);
      clearTimeout(fade); draw(strokes); show(strokes.length>0);
      props.notice(prefs.indicators.get() ? notice : '');
    }
    const schedule = () => { if (ready && !frame) frame = requestAnimationFrame(layout); };
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    const fontListeners: Array<() => void> = [];
    const mutations = new MutationObserver(schedule);
    const shifts = typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('layout-shift')
      ? new PerformanceObserver(schedule) : undefined;
    // Only a sustained relationship inspects clip ancestors or installs observers.
    const start = () => {
      ready = true; schedule();
      for (const endpoint of endpoints) {
        const ancestors: HTMLElement[] = [];
        for (let el = endpoint.element.parentElement; el && el !== doc.body; el = el.parentElement) {
          if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(el).overflowY)) ancestors.push(el);
        }
        clips.set(endpoint, ancestors);
        for (const el of [endpoint.element, endpoint.element.parentElement!, ...ancestors]) observed.add(el);
      }
      for (const endpoint of endpoints) {
        fontListeners.push(observeFontLayout(endpoint.element,schedule));
        if (endpoint.role === 'anchor' && endpoint.element.parentElement)
          mutations.observe(endpoint.element.parentElement,{subtree:true,childList:true,characterData:true});
      }
      shifts?.observe({type:'layout-shift'});
      for (const el of observed) resize?.observe(el);
      doc.addEventListener('scroll',schedule,true);
      window.addEventListener('resize',schedule);
      doc.addEventListener('transitionend',schedule,true);
      doc.addEventListener('animationend',schedule,true);
      doc.fonts?.addEventListener('loadingdone',schedule);
    };
    const timer = setTimeout(start, active.immediate ? 0 : prefs.delay());
    createEffect(() => { coordinates?.scale(); schedule(); });
    onCleanup(() => {
      clearTimeout(timer); cancelAnimationFrame(frame); resize?.disconnect();
      shifts?.disconnect(); mutations.disconnect(); fontListeners.forEach(stop=>stop());
      doc.removeEventListener('scroll',schedule,true); window.removeEventListener('resize',schedule);
      doc.removeEventListener('transitionend',schedule,true); doc.removeEventListener('animationend',schedule,true);
      doc.fonts?.removeEventListener('loadingdone',schedule);
      show(false); props.notice(''); clearTimeout(fade); fade=setTimeout(() => draw([]),140);
    });
  });
  onCleanup(() => clearTimeout(fade));
  return <Show when={stage()}>{host => <Portal mount={host()}>
    <svg ref={svg} aria-hidden="true" class="semantic-thread-layer" preserveAspectRatio="none"
      data-visible={visible()} data-animate={prefs.animate.get()}>
      <For each={strokes()}>{s => <g><path d={s.path}/><circle cx={s.x} cy={s.y} r="2"/><circle cx={s.tx} cy={s.ty} r="2"/></g>}</For>
    </svg>
  </Portal>}</Show>;
}
