import { dockNoteDrawers } from '../features/semantic-drawers/preferences';
import { DrawerIcon } from '../features/semantic-drawers/icon';
import { createEffect, createMemo, createSignal, createUniqueId, For, onCleanup, onMount, Show } from 'solid-js';
import type { ReactiveEditor } from '../reactive-editor/editor';
import type { BlockNode } from '../block-tree/types';
import { edges, edgeTitles } from '../features/liminal/model';
import { hostFor } from '../features/liminal/presentation';
import { documentOf, pageGhostEntries } from '../features/ghosts/commands';
import { ghostSession, rememberGhostCaret } from '../features/ghosts/presentation';
import { pageForNode } from '../runtime/minimap';
import { presentationEligible } from '../runtime/presentation-eligibility';
import { pageDrawer, registerDrawerOpener, type DrawerKind } from './page-drawer-state';
import './page-drawer.css';

const choices = [...edges, 'ghosts'] as const;
const pageSelector = '[data-block-type="page-block"], [data-block-type="fixed-size-page-block"]';

// The layer is a sibling of the scrollport. Its paint containment gives fixed
// panels a document-local containing block, including in transformed windows.
function overlayLayer(content: HTMLElement, toolbar: HTMLElement | null) {
  let viewport = content;
  if (content.classList.contains('reactive-document-occurrence__content')) {
    for (let el: HTMLElement | null = content; el && el !== document.body; el = el.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(el).overflowY)) { viewport = el; break; }
    }
  }
  const parent = viewport.parentElement!;
  const layer = document.createElement('div');
  layer.className = 'page-drawer-layer';
  const place = () => {
    const container = layer.offsetParent as HTMLElement | null;
    const box = viewport.getBoundingClientRect(), base = container?.getBoundingClientRect();
    const scaleX = base && container?.offsetWidth ? base.width / container.offsetWidth || 1 : 1;
    const scaleY = base && container?.offsetHeight ? base.height / container.offsetHeight || 1 : 1;
    const top = toolbar && viewport.contains(toolbar) ? Math.max(box.top, toolbar.getBoundingClientRect().bottom) : box.top;
    Object.assign(layer.style, {
      left: ((box.left - (base?.left ?? 0)) / scaleX + (container?.scrollLeft ?? 0) - (container?.clientLeft ?? 0)) + 'px',
      top: ((top - (base?.top ?? 0)) / scaleY + (container?.scrollTop ?? 0) - (container?.clientTop ?? 0)) + 'px',
      width: box.width / scaleX + 'px', height: Math.max(0, box.bottom - top) / scaleY + 'px',
    });
  };
  const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place);
  const release = () => { resize?.disconnect(); layer.remove(); };
  function present(floating: boolean) {
    if (!floating) { if (layer.isConnected) release(); return; }
    if (layer.parentElement === parent) return;
    parent.append(layer);
    place();
    resize?.observe(viewport); resize?.observe(parent);
    if (toolbar) resize?.observe(toolbar);
  }
  return {layer,present,release};
}

export function PageDrawerPicker(props: { editor: ReactiveEditor; scopeKey?: string; preferred?: () => string | undefined; viewport?: () => HTMLElement | undefined }) {
  const { editor } = props;
  const [open, setOpen] = createSignal<{ doc: BlockNode; page: BlockNode; scope?: string }>();
  const [value, setValue] = createSignal<DrawerKind | ''>('');
  const [menuOpen, setMenuOpen] = createSignal(false);
  const menuId = createUniqueId();
  let picker!: HTMLButtonElement, menu!: HTMLDivElement;
  let surface: ReturnType<typeof overlayLayer> | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  function dismiss() {
    clearTimeout(timer);
    const current = open();
    if (current && pageDrawer(current.doc)[0]()?.layer === surface?.layer) pageDrawer(current.doc)[1](undefined);
    surface?.release(); surface = undefined;
    setOpen(undefined); setValue('');
  }
  function close() {
    if (!surface) return;
    setValue(''); surface.layer.inert = true;
    surface.layer.classList.add('page-drawer-closing');
    picker.focus({preventScroll:true});
    if (!surface.layer.isConnected || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) dismiss();
    else { clearTimeout(timer); timer = setTimeout(dismiss, 150); }
  }
  onCleanup(dismiss);
  const targets = (requested?: BlockNode) => {
    const scope = props.scopeKey && editor.node(props.scopeKey);
    const scopeRoot = scope && editor.mounts.get(scope.key)?.root;
    const viewport = props.viewport?.() ?? picker.closest('.reactive-document-occurrence')?.querySelector<HTMLElement>(':scope > .reactive-document-occurrence__content')
      ?? picker.closest('.reactive-window')?.querySelector<HTMLElement>('.reactive-window__content')
      ?? picker.closest('.workspace-demo')?.querySelector<HTMLElement>('.workspace-demo__document')
      ?? (scopeRoot instanceof HTMLElement ? scopeRoot : undefined);
    if (!viewport) return;
    const eligible = (node?: BlockNode) => !!node && presentationEligible(editor, node.key) &&
      !!editor.mounts.get(node.key)?.root && viewport.contains(editor.mounts.get(node.key)!.root);
    if (requested) {
      const doc = documentOf(editor, requested);
      if (doc && eligible(requested)) return { doc, page: requested, viewport };
      return;
    }
    let page: BlockNode | undefined;
    for (const key of [editor.focus.state.focusedKey, props.preferred?.(), open()?.page.key, editor.focus.state.lastFocusedKey]) {
      const pageKey = key && pageForNode(editor, key);
      const candidate = pageKey ? editor.node(pageKey) : undefined;
      if (eligible(candidate)) { page = candidate; break; }
    }
    if (!page) {
      // Only inspected on picker interaction. A tab can change without moving the caret.
      const visible = [...viewport.querySelectorAll<HTMLElement>(pageSelector)].filter(el => !el.closest('[hidden],[inert]'));
      const box = viewport.getBoundingClientRect();
      const first = visible.find(el => {
        const r = el.getBoundingClientRect();
        return r.bottom > box.top && r.top < box.bottom;
      }) ?? visible[0];
      if (first?.dataset.runtimeKey) page = editor.node(first.dataset.runtimeKey);
      else {
        const focused = editor.node(editor.focus.state.focusedKey ?? '');
        const doc = focused && documentOf(editor, focused);
        const root = viewport.matches('[data-block-type="document-block"]') ? viewport
          : viewport.querySelector<HTMLElement>('[data-block-type="document-block"]');
        page = eligible(doc) ? doc : root?.dataset.runtimeKey ? editor.node(root.dataset.runtimeKey) : undefined;
      }
    }
    const doc = page && documentOf(editor, page);
    if (doc && page) return { doc, page, viewport };
  };
  const select = (kind: DrawerKind, destination = targets()) => {
    if (!destination || (destination.page === destination.doc && kind !== 'ghosts')) {
      dismiss(); return;
    }
    const { doc, page, viewport } = destination;
    const current = pageDrawer(doc)[0]();
    if (current && current.layer === surface?.layer && current.page === page && !current.layer.inert) {
      if (current.kind !== kind) current.select(kind);
      return;
    }
    dismiss();
    const previous = pageDrawer(doc)[0]();
    previous?.close();
    if (editor.features.ghostBlocks) {
      rememberGhostCaret(editor, doc, props.preferred?.() ?? editor.focus.state.focusedKey);
      ghostSession(editor, doc).standalone[1](undefined);
    }
    surface = overlayLayer(viewport, picker.closest('nav'));
    const change = (next: DrawerKind) => {
      if (!surface) return;
      surface.present(next==='ghosts' || !editor.features.semanticDrawers || !dockNoteDrawers.get());
      setValue(next); surface.layer.dataset.edge = next === 'ghosts' ? 'south' : next;
      pageDrawer(doc)[1]({ page, kind: next, layer: surface.layer, close, select: change });
    };
    setOpen({doc, page, scope:props.scopeKey}); change(kind);
  };
  createEffect(() => {
    const current = open();
    if (!current) return;
    const focused = editor.focus.state.focusedKey;
    const focusedPage = focused && pageForNode(editor, focused);
    if (props.scopeKey !== current.scope || !editor.node(current.page.key) || !presentationEligible(editor, current.page.key) ||
      (focusedPage && focusedPage !== current.page.key && presentationEligible(editor, focusedPage) && documentOf(editor, editor.node(focusedPage)!)?.key === current.doc.key))
      dismiss();
  });
  onMount(() => onCleanup(registerDrawerOpener(editor, (owner, kind) => {
    if (!picker?.isConnected || picker.checkVisibility?.() === false) return false;
    const destination = targets(owner);
    if (!destination) return false;
    select(kind, destination);
    return true;
  })));
  createEffect(() => {
    const kind=value();
    if(kind) surface?.present(kind==='ghosts' || !editor.features.semanticDrawers || !dockNoteDrawers.get());
  });
  const [destination,setDestination] = createSignal<ReturnType<typeof targets>>();
  const closeMenu = (focus = false) => {
    setMenuOpen(false); setDestination(undefined);
    if (focus) picker.focus({preventScroll:true});
  };
  const toggleMenu = () => {
    if (menuOpen()) { closeMenu(true); return; }
    setDestination(targets()); setMenuOpen(true);
  };
  const pageHost = () => {
    const target = destination();
    return target && hostFor(editor,target.page.key);
  };
  const ghostCount = createMemo(() => {
    const target = destination();
    return target && editor.features.ghostBlocks ? pageGhostEntries(editor,target.doc,target.page).length : 0;
  });
  const active = (kind: DrawerKind) => {
    const target = destination();
    const drawer = target && pageDrawer(target.doc)[0]();
    return drawer?.page === target?.page && !!drawer && drawer.kind === kind ||
      (kind !== 'ghosts' && !!pageHost()?.shown(kind));
  };
  createEffect(() => {
    if (!menuOpen()) return;
    const box = picker.getBoundingClientRect();
    menu.showPopover?.();
    menu.style.top = Math.max(4, Math.min(box.bottom+4, window.innerHeight-menu.offsetHeight-4))+'px';
    menu.style.left = Math.max(4,Math.min(box.right-menu.offsetWidth,window.innerWidth-menu.offsetWidth-4))+'px';
    menu.querySelector<HTMLButtonElement>('[aria-checked=true],button:not(:disabled)')?.focus({preventScroll:true});
    const outside = (event: PointerEvent) => {
      if (!menu.contains(event.target as Node) && !picker.contains(event.target as Node)) closeMenu();
    };
    const reposition = () => closeMenu();
    document.addEventListener('pointerdown',outside,true);
    window.addEventListener('resize',reposition);
    onCleanup(()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('resize',reposition);});
  });
  return <Show when={editor.features.ghostBlocks || editor.features.liminalSpaces}><div class="page-drawer-picker">
    <button type="button" ref={picker} aria-label="Drawers" aria-haspopup="menu" aria-controls={menuId}
      aria-expanded={menuOpen()} data-drawer={value()} title="Drawers for the active page"
      onPointerDown={()=>{const t=targets();if(t && editor.features.ghostBlocks)rememberGhostCaret(editor,t.doc);}}
      onClick={toggleMenu} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();if(!menuOpen())toggleMenu();}}}>
      <DrawerIcon/> Drawers <span aria-hidden="true">⌄</span>
    </button>
    <Show when={menuOpen()}><div ref={menu} id={menuId} class="page-drawer-menu" popover="manual" role="menu" aria-label="Page drawers"
      onFocusOut={e=>{if(e.relatedTarget && !menu.contains(e.relatedTarget as Node) && e.relatedTarget!==picker)closeMenu();}}
      onKeyDown={e=>{
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeMenu(true);return;}
        if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
        const items=Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        if(!items.length)return;
        e.preventDefault();
        const index=items.indexOf(document.activeElement as HTMLButtonElement);
        const next=e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;
        items[next].focus();
      }}>
      <For each={choices}>{kind=><button type="button" role="menuitemcheckbox" data-kind={kind} aria-checked={active(kind)}
        disabled={!destination() || (kind==='ghosts'?!editor.features.ghostBlocks:!pageHost())}
        onClick={()=>{const target=destination();closeMenu(true);select(kind,target);}}>
        <span class="drawer-check" aria-hidden="true">{active(kind)?'✓':''}</span>
        {kind==='ghosts'?'Ghosts':(pageHost()?.title(kind) ?? edgeTitles[kind])}
        <span class="drawer-menu-count">{kind==='ghosts'?ghostCount():pageHost()?.count(kind) ?? 0}</span>
      </button>}</For>
      <button type="button" role="menuitem" class="drawer-close-all" onClick={()=>{
        const host=pageHost(), target=destination(); closeMenu(true); host?.closeAll();
        if(target) { pageDrawer(target.doc)[0]()?.close(); ghostSession(editor,target.doc).standalone[1](undefined); }
      }}>Close all Drawers</button>
    </div></Show>
  </div></Show>;
}
