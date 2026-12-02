import { threadPreferences } from '../semantic-drawers/preferences';
import { drawerInteraction } from '../semantic-drawers/interaction';
import { SemanticDrawer } from '../semantic-drawers/shell';
import { Portal } from 'solid-js/web';
import { pageDrawer } from '../../rendering/page-drawer-state';
import { pageForNode } from '../../runtime/minimap';
import { For, Show, createEffect, createMemo, createSignal, createUniqueId, mapArray, on, onCleanup, untrack } from 'solid-js';
import type { BlockNode, JsonObject } from '../../block-tree/types';
import { contentLength } from '../../block-tree/inline-sequence';
import { useReactiveView } from '../../reactive-editor/context';
import { deleteGhost, detach, documentOf, ghostAnchors, pageGhostEntries, restore } from './commands';
import { GhostBlockContent, GhostMark, preview, RetirementDate } from './inscription';
import { ghostMetadata, isGhostAnchor } from './model';
import { ghostSession, highlightedGhost, rememberGhostCaret, viewGhost, type GhostStatus } from './presentation';
import { ActionMenu } from './action-menu';
import './view.css';

type Row = { node: BlockNode; anchors: () => ReturnType<typeof ghostAnchors>; status: () => GhostStatus };
const pageSize = 16;

function GhostCard(props: { row: Row; doc: BlockNode; notice: (message: string) => void; afterRemoval: () => void }) {
  const { editor } = useReactiveView(), { node, anchors } = props.row;
  const state = ghostSession(editor, props.doc);
  const length = contentLength(editor.repository.readState().contents[node.contentKey]);
  const long = length > 600;
  const [expanded, setExpanded] = createSignal(!long);
  const [hovered, setHovered] = createSignal(false);
  createEffect(() => {
    if (!hovered() || !expanded() || (editor.features.semanticDrawers && !threadPreferences.highlights.get())) return;
    const id = String(node.payload.id);
    const contentKeys = new Set(anchors().map(ref => ref.node.contentKey));
    for (const projection of editor.projections.values()) {
      for (const key of contentKeys) {
        for (const source of projection.nodesForContent(key)) {
          if (editor.features.semanticDrawers && documentOf(editor, source) === props.doc) continue;
          const [current, set] = highlightedGhost(source);
          set(id);
          onCleanup(() => { if (untrack(current) === id) set(undefined); });
        }
      }
    }
  });
  const contentId = createUniqueId();
  createEffect(on(state.selected[0], key => { if (key === node.key) setExpanded(true); }));
  const run = (action: () => void) => {
    try { props.notice(''); action(); } catch (e) { props.notice(e instanceof Error ? e.message : String(e)); }
  };
  const position = (ref: ReturnType<typeof anchors>[number]) => {
    const ps = editor.repository.readState().contents[ref.node.contentKey].payload.standoffProperties as JsonObject[];
    const p = ps.find(a => isGhostAnchor(a) && a.id === ref.id);
    if (!p) throw Error('This anchor has moved.');
    return Number(p.start);
  };
  const restoreAtCaret = () => {
    const caret = state.caret, target = caret && editor.node(caret.key);
    const page = pageDrawer(props.doc)[0]();
    if (caret && target && (page?.kind !== 'ghosts' || page.page === props.doc || pageForNode(editor, target.key) === page.page.key) && editor.repository.readState().contents[target.contentKey]?.inlineRevision === caret.revision) {
      restore(editor, node.key, caret.key, caret.index);
      state.insertion[1](undefined);
      state.caret = undefined;
      editor.focus.request(caret.key, { reveal: true, caret: { start: caret.index + length, end: caret.index + length, direction: 'none' } });
    } else state.insertion[1]({ key: node.key, action: 'restore' });
  };
  const suffix = (index: number) => anchors().length > 1 ? ' ' + (index + 1) : '';
  const scope = drawerInteraction(props.doc,'ghosts');
  return <article ref={el=>{
    if (editor.features.semanticDrawers) {
      createEffect(()=>scope.register(el,'entry',anchors().map(a=>({resource:String(node.payload.id),relationship:a.id}))));
      onCleanup(()=>scope.remove(el));
    }
  }} class="ghost-card" data-status={props.row.status()} data-ghost-id={node.payload.id as string}>
    <header class="ghost-card-head">
      <div class="ghost-meta"><GhostMark/><strong>{props.row.status()}</strong><span aria-hidden="true">·</span>
        <RetirementDate value={ghostMetadata(node.payload)!.retiredAt}/></div>
      <ActionMenu label="Ghost Block actions" trigger={<span class="ghost-ellipsis" aria-hidden="true">⋯</span>}>
        <For each={anchors()}>{(ref, index) =>
          <button type="button" title="Remove the marker and keep the passage in the drawer."
            onClick={() => run(() => detach(editor, ref.node.key, ref.id))}>Detach anchor{suffix(index())}</button>}
        </For>
        <Show when={!anchors().length}><button type="button" onClick={() => state.insertion[1]({ key: node.key, action: 'attach' })}>Reattach at caret…</button></Show>
        <button type="button" class="ghost-danger" onClick={() => run(() => {
          deleteGhost(editor, node.key, message => window.confirm(message));
          if (ghostMetadata(node.payload)?.deletedAt) props.afterRemoval();
        })}>Delete Ghost Block…</button>
      </ActionMenu>
    </header>
    <div id={contentId}><Show when={expanded()}><GhostBlockContent nodeKey={node.key} onHover={setHovered}/></Show></div>
    <Show when={long}><button class="ghost-expand" type="button" aria-expanded={expanded()} aria-controls={contentId}
      onClick={() => setExpanded(v => !v)}>{expanded() ? 'Collapse passage' : 'Read passage'} <span>· {length.toLocaleString()} characters</span></button></Show>
    <footer class="ghost-card-foot">
      <For each={anchors()}>{(ref, index) => <button type="button" class="ghost-locate" onClick={() => run(() => {
        const at = position(ref);
        if (ghostMetadata(ref.node.payload)) viewGhost(editor, props.doc, ref.node.key);
        editor.focus.request(ref.node.key, { caret: { start: at, end: at, direction: 'none' }, reveal: true });
        void editor.focus.ensureRendered(ref.node.key, () => editor.focus.state.focusedKey === ref.node.key).then(ready => {
          if (!ready || editor.focus.state.focusedKey !== ref.node.key) return;
          const mount = editor.mounts.get(ref.node.key);
          const point = mount?.inlineBoundary?.(at);
          const cell = point?.node.nodeType === Node.TEXT_NODE ? point.node.parentElement : point?.node.childNodes[point.offset];
          (cell instanceof Element ? cell : mount?.root)?.scrollIntoView?.({block: 'nearest'});
          if (editor.features.semanticDrawers) scope.pulse(String(node.payload.id),'anchor',ref.id);
        });
      })}><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="8" cy="8" r="4.5"/><circle cx="8" cy="8" r="1.3"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2"/></svg> Go to anchor{suffix(index())}</button>}</For>
      <ActionMenu label="Restore" trigger={<>Restore <span aria-hidden="true">⌄</span></>}>
        <For each={anchors()}>{(ref, index) => <Show when={!ghostMetadata(ref.node.payload) && editor.canEditText(ref.node.key)}>
          <button type="button" onClick={() => run(() => restore(editor, node.key, ref.node.key, position(ref)))}>Restore at anchor{suffix(index())}</button>
        </Show>}</For>
        <button type="button" onClick={() => run(restoreAtCaret)}>Restore at caret…</button>
      </ActionMenu>
    </footer>
  </article>;
}

function Shelf(props: { page?: BlockNode; doc: BlockNode; entries: () => BlockNode[]; focusHeader: () => void }) {
  const { editor } = useReactiveView(), state = ghostSession(editor, props.doc);
  const [query, setQuery] = state.query, [filter, setFilter] = state.filter;
  const [limit, setLimit] = createSignal(pageSize), [notice, setNotice] = createSignal('');
  let search!: HTMLInputElement;
  const rows = createMemo(mapArray(props.entries, node => {
    const anchors = createMemo(() => ghostAnchors(editor, props.doc, String(node.payload.id)));
    const status = createMemo<GhostStatus>(() => anchors().length === 0 ? 'Detached'
      : anchors().some(a => ghostMetadata(a.node.payload)) ? 'Nested' : 'Anchored');
    // Base text is immutable for this Ghost. Extract it only when a search needs it.
    let text: string | undefined;
    const searchableText = () => text ??= preview(editor, node, Infinity).toLowerCase();
    return { node, anchors, status, searchableText };
  }));
  const counts = createMemo(() => {
    const result = { All: rows().length, Anchored: 0, Detached: 0, Nested: 0 };
    for (const row of rows()) result[row.status()]++;
    return result;
  });
  const needle = createMemo(() => query().trim().toLowerCase());
  const matches = createMemo(() => rows().filter(({ node, status, searchableText }) => {
    if (filter() !== 'All' && status() !== filter()) return false;
    if (!needle()) return true;
    return searchableText().includes(needle()) ||
      ((node.payload.standoffProperties ?? []) as JsonObject[]).some(p =>
        [p.type, p.value, (p.metadata as JsonObject)?.entityName].some(v => String(v ?? '').toLowerCase().includes(needle())));
  }));
  const [revealKey, setRevealKey] = createSignal<string>();
  createEffect(on(state.selected[0], key => {
    setRevealKey(key);
  }));
  const visible = createMemo(() => {
    const page = matches().slice(0, limit());
    const key = revealKey();
    const selected = key && matches().find(row => row.node.key === key);
    if (selected && !page.includes(selected)) page.push(selected);
    return page;
  });
  const refine = () => { setLimit(pageSize); setRevealKey(undefined); };
  return <>
    <p class="ghost-description">Retired passages preserved within this {props.page ? 'page' : 'document'}.</p>
    <div class="ghost-toolbar">
      <label class="ghost-search"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="6.8" cy="6.8" r="4.4"/><path d="m10.2 10.2 3.8 3.8"/></svg>
        <input ref={search} type="search" aria-label="Search retired text and annotations" placeholder="Find retired text or entities…"
          value={query()} onInput={e => { refine(); setQuery(e.currentTarget.value); }}/></label>
      <div class="ghost-filter-row"><div class="ghost-filters" role="group" aria-label="Ghost Block status">
        <For each={(['All', 'Anchored', 'Detached', 'Nested'] as const)}>{f =>
          <Show when={f !== 'Nested' || counts().Nested || filter() === 'Nested'}>
            <button type="button" aria-pressed={filter() === f} onClick={() => { refine(); setFilter(f); }}>{f} <span>{counts()[f]}</span></button>
          </Show>}</For>
      </div>
      <label class="ghost-visibility"><input type="checkbox" role="switch" checked={state.visible[0]()} onChange={e => state.visible[1](e.currentTarget.checked)}/> Show Ghost Anchors</label></div>
    </div>
    <div class="ghost-collection">
      <For each={visible()} fallback={<div class="ghost-empty">
        <Show when={props.entries().length} fallback={<><strong>No retired passages yet.</strong><p>Use Unwrite on selected text to preserve it as a Ghost Block.</p></>}>
          <Show when={needle()} fallback={<p>{filter() === 'Detached' ? 'All Ghost Blocks are currently anchored.' : 'No passages with this status.'}</p>}>
            <p>No Ghost Blocks match your search.</p><button type="button" onClick={() => { refine(); setQuery(''); search.focus(); }}>Clear search</button>
          </Show>
        </Show>
      </div>}>{row => <GhostCard row={row} doc={props.doc} notice={setNotice} afterRemoval={props.focusHeader}/>}</For>
      <Show when={visible().length < matches().length}><button type="button" class="ghost-more" onClick={() => setLimit(n => n + pageSize)}>Show more passages</button></Show>
    </div>
    <Show when={state.insertion[0]()}><div class="ghost-status" role="status">Place the caret in the document, then choose {state.insertion[0]()?.action === 'attach' ? 'Reattach Ghost here' : 'Restore Ghost here'} in its context menu. <button type="button" onClick={() => state.insertion[1](undefined)}>Cancel</button></div></Show>
    <Show when={notice()}><p class="ghost-status" role="status">{notice()}</p></Show>
  </>;
}

export function GhostDrawer(props: { doc: BlockNode }) {
  const { editor } = useReactiveView(), state = ghostSession(editor, props.doc);
  const drawer = pageDrawer(props.doc)[0];
  const overlay = createMemo(() => { const shown = drawer(); return shown?.kind === 'ghosts' ? shown : undefined; });
  const owner = () => overlay()?.page ?? state.standalone[0]();
  const page = () => owner() === props.doc ? undefined : owner();
  const scoped = () => pageGhostEntries(editor, props.doc, page());
  const id = createUniqueId();
  let trigger!: HTMLButtonElement;
  const rememberOnEntry = (drawer: HTMLElement, previous: EventTarget | null) => {
    if (previous instanceof Element && !drawer.contains(previous)) {
      const source = editor.mounts.resolveElement(previous);
      if (source?.handle.inputPolicy === 'standoff') rememberGhostCaret(editor, props.doc, source.nodeKey);
    }
  };
  const content = () => {
    const entries = createMemo(scoped);
    if (editor.features.semanticDrawers) {
      return <SemanticDrawer title="Ghosts" count={entries().length} scope={drawerInteraction(props.doc,'ghosts')}
        class="ghost-drawer" settingsKey={JSON.stringify([props.doc.payload.id,page()?.payload.id,'ghosts'])}
        onEntry={rememberOnEntry} focusControl={button=>trigger=button}
        close={()=>{const current=overlay();if(current)current.close();else state.standalone[1](undefined);}}>
        <Shelf page={page()} doc={props.doc} entries={entries} focusHeader={()=>trigger.focus()}/>
      </SemanticDrawer>;
    }
    return <aside class="ghost-drawer" aria-label="Ghosts"
      onPointerDown={e => rememberOnEntry(e.currentTarget, document.activeElement)}
      onFocusIn={e => rememberOnEntry(e.currentTarget, e.relatedTarget)}>
      <h3 class="ghost-heading"><button type="button" ref={trigger} aria-controls={id} aria-expanded="true" onClick={() => { const current = overlay(); if (current) current.close(); else state.standalone[1](undefined); }}>
        <GhostMark/> Ghosts <span class="ghost-count">{entries().length}</span><svg class="ghost-chevron" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m5.5 3 5 5-5 5"/></svg>
      </button></h3>
      <div id={id}><Shelf page={page()} doc={props.doc} entries={entries} focusHeader={() => trigger.focus()}/></div>
    </aside>;
  };
  return <Show when={overlay()} keyed fallback={<Show when={state.standalone[0]()}><div class="page-drawer-layer ghost-standalone" data-edge="south"><div class="page-drawer-panel">{content()}</div></div></Show>}>{current =>
    <Portal mount={current.layer}><div class="page-drawer-panel">{content()}</div></Portal>}
  </Show>;
}
