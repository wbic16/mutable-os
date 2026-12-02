import { Portal } from 'solid-js/web';
import { SemanticDrawer } from '../semantic-drawers/shell';
import { dockNoteDrawers } from '../semantic-drawers/preferences';
import { drawerInteraction } from '../semantic-drawers/interaction';
import { openDrawerForPage, pageDrawer } from '../../rendering/page-drawer-state';
import { documentOf } from '../ghosts/commands';
import { AssociationPicker, ReferentNavigator, noteText, type NoteChoice } from './navigator';
import { For, Show, createComputed, createEffect, createMemo, on, createSignal, onCleanup, onMount, useContext, type JSX } from 'solid-js';
import { createStore } from 'solid-js/store';
import { useReactiveView } from '../../reactive-editor/context';
import { BlockOutlet } from '../../rendering/block-outlet';
import { revealMatch } from '../../runtime/reveal-match';
import type { SearchMatch } from '../../runtime/text-search';
import { edges, edgeTitles, isPage, isNote, noteLabel, notePrefix, type LiminalEdge } from './model';
import { addSpaceParagraph, addNote, associateNote, removeAssociation, createSpace, slotKey, type NoteSelection } from './commands';
import { noteRange, orderedSources, type NoteOccurrence } from './anchors';
import { registerHost, type LiminalHost } from './presentation';
import { marginalLayout } from './marginal-layout';
import { PrincipalScrollport } from './viewport';
import { useDocumentSession } from '../../rendering/document-session-context';
import { workingState } from './working-state';
import './view.css';
import { PaperMargins } from './adaptive-margins';

export function LiminalFrame(props: { ownerKey: string; children: JSX.Element }) {
  const { editor, projection, passive, coordinates } = useReactiveView();
  const node = projection.node(props.ownerKey);
  if (!editor.features.liminalSpaces || passive || !node || !isPage(node.viewType)) return props.children;
  const owner = node;
  const document = documentOf(editor, owner);
  const drawer = document && pageDrawer(document)[0];
  const overlay = createMemo(() => { const current = drawer?.(); return current?.page.key === owner.key ? current : undefined; });
  const visible = (edge: LiminalEdge) => overlay() ? overlay()!.kind === edge : panels[edge].open;
  const semantic = (edge: LiminalEdge) => drawerInteraction(owner, edge);
  const inGrid = (edge: LiminalEdge) => visible(edge) && (!overlay() || (editor.features.semanticDrawers && dockNoteDrawers.get()));
  const [drawerWidths,setDrawerWidth]=createStore<Partial<Record<LiminalEdge,number>>>({});
  const session = useDocumentSession();
  const root = session && projection.node(session.rootKey);
  const resourceId = (root?.payload.metadata as { documentId?: string } | undefined)?.documentId ?? root?.payload.id;
  const working = workingState(projection, owner.key, typeof resourceId === 'string' ? resourceId : undefined);
  const [panels, setPanel] = createStore(working.initial);
  let used = false;
  createEffect(() => {
    if (!overlay()) return;
    // The picker replaces any inline note panels previously unfolded on this page.
    for (const edge of edges) if (panels[edge].open) { used = true; setPanel(edge, 'open', false); }
  });
  const saveWorkingState = () => { if (used) working.save(panels); };
  onMount(() => { window.addEventListener('pagehide', saveWorkingState); onCleanup(() => window.removeEventListener('pagehide', saveWorkingState)); });
  const [selected, select] = createSignal('');
  const [referents, setReferent] = createStore<Record<string, NoteOccurrence | undefined>>({});
  const rememberReferent = (p: NoteOccurrence) => setReferent(p.note, {note:p.note, source:p.source, segment:p.segment});
  const [picker, setPicker] = createSignal<{selection: readonly NoteSelection[]; choices: NoteChoice[]; owners: LiminalHost[]}>();
  const [deleting, setDeleting] = createSignal('');
  const bodies = new Map<LiminalEdge, HTMLElement>();
  const space = (edge: LiminalEdge) => projection.node(slotKey(owner, edge));
  const title = (edge: LiminalEdge) => String((space(edge)?.payload.metadata as any)?.title || edgeTitles[edge]);
  const members = new Map(edges.map(edge => [edge, createMemo(() => (space(edge)?.children ?? []).filter(key => isNote(projection.node(key)?.payload)))]));
  const notes = (edge: LiminalEdge) => members.get(edge)!();

  const sources = createMemo(() => {
    const map = new Map<string, NoteOccurrence[]>();
    const ids = edges.flatMap(edge => notes(edge).map(key => String(projection.node(key)?.payload.id)));
    for (const p of ids.length ? orderedSources(projection, owner.key, ids) : []) {
      const occurrences = map.get(p.note);
      if (occurrences) occurrences.push(p); else map.set(p.note, [p]);
    }
    return map;
  });
  const ordering = createMemo(() => {
    const order = new Map<string, number>();
    for (const id of sources().keys()) order.set(id, order.size);
    const ordinals = new Map<string, {edge: LiminalEdge; number: number; label: string}>();
    for (const edge of edges) {
      const ids = notes(edge).map(key => String(projection.node(key)?.payload.id));
      ids.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));
      const alphabetic = (space(edge)?.payload.metadata as any)?.markerStyle === 'alphabetic';
      ids.forEach((id, i) => ordinals.set(id, { edge, number: i + 1, label: noteLabel(i + 1, alphabetic) }));
    }
    return ordinals;
  });
  let generation = 0;
  const timerOwner = 'liminal:' + owner.key;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clearHighlight = () => { clearTimeout(timer); editor.decorations.disposeSession(timerOwner); };
  const closing = new Map<LiminalEdge, Animation>();
  const cancelFold = (edge: LiminalEdge) => {
    const animation = closing.get(edge);
    if (!animation) return;
    closing.delete(edge); animation.cancel();
    const panel = bodies.get(edge)?.closest('section');
    if (panel) panel.inert = false;
  };
  const reveal = (edge: LiminalEdge, noteId?: string, referent?: NoteOccurrence) => {
    generation++;
    cancelFold(edge);
    if (editor.features.semanticDrawers) {
      semantic(edge).expanded[1](true);
      if (!overlay()) openDrawerForPage(editor,owner,edge);
    }
    const current = overlay();
    if (current) { if (current.kind !== edge) current.select(edge); } else setOpen(edge, true);
    if (!noteId) return;
    select(noteId);
    if (referent) rememberReferent(referent);
    const key = notes(edge).find(k => projection.node(k)?.payload.id === noteId);
    if (key) queueMicrotask(() => {
      if (!visible(edge) || selected() !== noteId) return;
      const note = projection.node(key);
      const target = note?.viewType === 'standoff-editor-block' ? key : note?.children[0] ?? key;
      editor.focus.request(target, { reason: 'open-note' });
      editor.mounts.get(target)?.root.scrollIntoView?.({block: 'nearest'});
      if (editor.features.semanticDrawers) semantic(edge).pulse(noteId, 'entry', referent?.segment);
    });
  };
  const add = (edge: LiminalEdge, selection?: readonly NoteSelection[]) => {
    const id = addNote(editor, owner, edge, selection);
    if (selection) editor.crossText.clear();
    reveal(edge, id);
  };
  function choices() {
    const ownerLabel = 'Page';
    return edges.flatMap(edge => notes(edge).map(key => ({ownerKey:owner.key, ownerLabel, key, edge, space:title(edge), text:noteText(editor,key),
      count:sources().get(String(projection.node(key)?.payload.id))?.length ?? 0})));
  }
  function associate(choice: NoteChoice, selection: readonly NoteSelection[]) {
    const id = String(projection.node(choice.key)?.payload.id);
    associateNote(editor,owner,choice.edge,choice.key,selection);
    editor.crossText.clear(); reveal(choice.edge,id);
  }
  function pick(selection: readonly NoteSelection[], owners: LiminalHost[]) {
    setPicker({selection, owners, choices:owners.flatMap(host=>host.choices())});
  }
  const endpoints = createMemo(() => {
    const map = new Map<string, Map<string, NoteOccurrence>>();
    for (const links of sources().values()) for (const link of links) {
      let segments = map.get(link.source);
      if (!segments) map.set(link.source, segments = new Map());
      segments.set(link.segment, link);
    }
    return map;
  });
  const host: LiminalHost = { passage: (id, source, segment) => {
    const link = endpoints().get(source)?.get(segment);
    return link?.note === id ? link : undefined;
  }, owner, title, reveal, add, pick, choices, associate, shown: visible, count: edge => notes(edge).length,
    closeAll: () => { for (const edge of edges) if (panels[edge].open) setOpen(edge,false); },
    isOpen: edge => visible(edge) && (!editor.features.semanticDrawers || semantic(edge).expanded[0]()), ordinal: id => ordering().get(id) };
  onCleanup(registerHost(editor, host));
  onCleanup(() => {
    generation++;
    for (const edge of edges) cancelFold(edge);
    clearHighlight();
    saveWorkingState();
  });
  function toggle(edge: LiminalEdge) {
    if (overlay()?.kind === edge) { overlay()!.close(); return; }
    if (!panels[edge].open || closing.has(edge)) {
      reveal(edge);
      const saved = panels[edge];
      if (saved.focus) queueMicrotask(() => {
        const mount = editor.mounts.get(saved.focus!);
        if (mount && bodies.get(edge)?.contains(mount.root)) {
          editor.focus.request(saved.focus!, { reason: 'unfold-notes' });
          if (saved.selection && editor.repository.readState().contents[projection.node(saved.focus!)!.contentKey]?.revision === saved.revision) mount.restoreInlineSelection?.(saved.selection);
        }
      });
      return;
    }
    generation++;
    const key = editor.focus.state.focusedKey;
    const mount = key && editor.mounts.get(key);
    if (mount && bodies.get(edge)?.contains(mount.root)) {
      if (mount.composing) return;
      setPanel(edge, { focus: key, revision: editor.repository.readState().contents[projection.node(key)!.contentKey]?.revision,
        selection: mount.captureInlineSelection?.() ?? editor.mounts.inlineSelection(key) });
      editor.focus.request(owner.key, {reason: 'fold-notes'});
    }
    const panel = bodies.get(edge)?.closest('section');
    if (panel?.animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      panel.inert = true;
      const axis = edge === 'north' || edge === 'south' ? 'Y' : 'X';
      const animation = panel.animate([{ transform: 'scale' + axis + '(1)' }, {transform: 'scale' + axis + '(0)', opacity: 0}], {duration: 120, easing: 'ease-in'});
      closing.set(edge, animation);
      animation.onfinish = () => {
        if (closing.get(edge) !== animation) return;
        closing.delete(edge); setOpen(edge, false);
      };
    } else setOpen(edge, false);

  }
  async function go(p: NoteOccurrence) {
    rememberReferent(p);
    const token = ++generation;
    const find = () => noteRange(editor, p.source, p.segment, p.note);
    let a = find();
    if (!a) return;
    const path: string[] = [];
    for (let n = projection.node(p.source); n; n = projection.parentOf(n.key)) path.unshift(n.key);
    const current = () => token === generation && !!projection.node(owner.key);
    if (!await revealMatch(editor, {path, ranges: [{nodeKey: p.source, coordinate: 'cell', start: Number(a.start)}]} as SearchMatch, current)) return;
    a = find();
    if (!a || !current()) return;
    const {start: from, end: to} = a;
    editor.crossText.clear();
    editor.focus.request(p.source, {reason: 'note-anchor'});
    editor.mounts.get(p.source)?.restoreInlineSelection?.({anchor: from, head: to});
    clearHighlight();
    const edge = ordering().get(p.note)?.edge;
    if (edge && editor.features.semanticDrawers) semantic(edge).pulse(p.note,'anchor',p.segment);
    const ranges = (p.parts ?? [p]).flatMap(part => {
      const range = noteRange(editor, part.source, part.segment, p.note);
      return range ? [{key:part.source, ...range}] : [];
    });
    if (ranges.length > 1) {
      const first = ranges[0], last = ranges[ranges.length - 1];
      if (first.key === last.key) {
        editor.mounts.get(first.key)?.restoreInlineSelection?.({anchor:first.start, head:last.end});
      } else try {
        editor.crossText.restoreRange(editor.crossText.position(first.key, first.start), editor.crossText.position(last.key, last.end));
      } catch {
        // The saved paragraphs may have moved to different lists. Their individual
        // highlights remain valid even when a contiguous selection is unavailable.
      }
    }
    if (ranges.some(r => r.end > r.start)) {
      editor.decorations.attachRanges(timerOwner, ranges.filter(r => r.end > r.start).map(r => editor.textRanges.snapshot(r.key, r.start, r.end)));
      timer = setTimeout(clearHighlight, 1800);
    }
  }
  function moveNote(key: string, edge: LiminalEdge) {
    const noteId = String(projection.node(key)!.payload.id);
    const focused = editor.focus.state.focusedKey;
    const active = focused && projection.node(focused);
    const mount = active && editor.mounts.get(active.key);
    const within = (child: string, ancestor: string) => {
      for (let n = projection.node(child); n; n = projection.parentOf(n.key)) if (n.key === ancestor) return true;
      return false;
    };
    const restore = active && mount && within(active.key,key) ? {content:active.contentKey,
      placement:active.placementKey, selection:mount.captureInlineSelection?.() ?? editor.mounts.inlineSelection(active.key)} : undefined;
    if (restore && mount && mount.composing) return;
    editor.commands.boundedStructuralTransaction('Move note to ' + title(edge), () => {
      const destination = space(edge)?.key ?? createSpace(editor, owner, edge, edgeTitles[edge], []);
      editor.commands.move(key, { kind: 'at', parentKey: destination, index: editor.commands.childrenOf(destination).length });
    });
    reveal(edge, noteId);
    if (restore) queueMicrotask(() => {
      if (!visible(edge) || selected() !== noteId) return;
      const moved = notes(edge).find(k => projection.node(k)?.payload.id === noteId);
      const target = moved && projection.nodesForContent(restore.content).find(n =>
        n.placementKey === restore.placement && within(n.key,moved));
      if (!target) return;
      editor.focus.request(target.key,{reason:'move-note'});
      if (restore.selection) editor.mounts.get(target.key)?.restoreInlineSelection?.(restore.selection);
    });
  }
  function markerStyle(edge: LiminalEdge, alphabetic: boolean) {
    const target = space(edge);
    if (!target) return;
    editor.commands.boundedStructuralTransaction('Change note markers', () => editor.commands.setPayloadField(target.key, 'metadata',
      {...target.payload.metadata as object, markerStyle: alphabetic ? 'alphabetic' : 'numeric'}));
  }
  const rename = (edge: LiminalEdge, value: string) => {
    const name = value.trim() || edgeTitles[edge];
    if (name === title(edge)) return;
    const target = space(edge);
    editor.commands.boundedStructuralTransaction('Rename note space', () => {
      if (target) editor.commands.setPayloadField(target.key, 'metadata', {...target.payload.metadata as object, title: name});
      else createSpace(editor, owner, edge, name, []);
    });
  };
  const Panel = (p: {edge: LiminalEdge}) => {
    const edge = p.edge, horizontal = edge === 'west' || edge === 'east';
    let body!: HTMLDivElement;
    const cards = new Map<string, HTMLElement>();
    const ordered = createMemo(() => {
      const keys = space(edge)?.children ?? [];
      if (edge !== 'south' && !panels[edge].anchored) return keys;
      const rank = (key: string) => ordering().get(String(projection.node(key)?.payload.id))?.number ?? Infinity;
      const numbered = notes(edge).slice().sort((a, b) => rank(a) - rank(b));
      let i = 0;
      return keys.map(key => rank(key) < Infinity ? numbered[i++] : key);
    });
    onMount(() => {
      bodies.set(edge, body); body.scrollTop = panels[edge].scroll;
      createEffect(() => {
        if (!panels[edge].anchored) return;
        marginalLayout(editor, body, () => coordinates?.scale() ?? 1, createMemo(() => {
          const linked = new Map<HTMLElement, NoteOccurrence>();
          for (const key of ordered()) {
            const row = cards.get(key), source = sources().get(String(projection.node(key)?.payload.id))?.[0];
            if (row && source) linked.set(row, source);
          }
          return linked;
        }));
      });
    });
    function writeInSpace() {
      const last = projection.node(space(edge)?.children.at(-1) ?? '');
      if (last?.viewType === 'standoff-editor-block' && !ordering().has(String(last.payload.id))) {
        editor.focus.request(last.key, {reason: 'write-in-space', caret: 'end'});
        return;
      }
      addSpaceParagraph(editor, owner, edge);
      const key = space(edge)?.children.at(-1);
      if (key) queueMicrotask(() => { if (visible(edge)) editor.focus.request(key, {reason: 'write-in-space', caret: 'start'}); });
    }
    onCleanup(() => bodies.delete(edge));
    const markers = () => <Show when={notes(edge).length}><label class="liminal-size">Markers <select aria-label={'Markers for ' + title(edge)}
        value={(space(edge)?.payload.metadata as any)?.markerStyle || 'numeric'} onChange={e => markerStyle(edge, e.currentTarget.value === 'alphabetic')}>
        <option value="numeric">1, 2, 3</option><option value="alphabetic">a, b, c</option>
      </select></label></Show>;
    const contents = () => <div class="liminal-body" ref={body} onScroll={() => {used = true; setPanel(edge, 'scroll', body.scrollTop);}}>
        <PrincipalScrollport.Provider value={() => body}><For each={ordered()}>{key => {
          const id = () => String(projection.node(key)?.payload.id);
          const links = () => sources().get(id()) ?? [];
          const [wide,setWide] = createSignal(false);
          const noteTitle = () => {
            const payload=projection.node(key)?.payload;
            const title=(payload?.metadata as {title?:string})?.title ?? payload?.title;
            return typeof title==='string' ? title : undefined;
          };
          const activeLink = () => links().find(link => link.source === referents[id()]?.source && link.segment === referents[id()]?.segment) ?? links()[0];
          onCleanup(() => cards.delete(key));
          return <section ref={el => {
            cards.set(key, el);
            if (editor.features.semanticDrawers) {
              createEffect(() => semantic(edge).register(el,'entry', links().flatMap(link =>
                (link.parts ?? [link]).map(part => ({resource:link.note,relationship:part.segment})))));
              onCleanup(() => semantic(edge).remove(el));
            }
          }} class="liminal-item" classList={{'liminal-selected': selected() === id(), 'liminal-card-wide': wide()}} data-liminal-note={ordering().has(id()) ? id() : undefined}>
            <Show when={ordering().get(id())}>{entry => <>
              <button class="liminal-backlink" type="button" disabled={!activeLink()} aria-label={(activeLink() ? 'Go to passage for note ' : 'Note ') + entry().label}
                title={activeLink()?'Locate source anchor':'Unanchored note'} onClick={() => { const link = activeLink(); if (link) void go(link); }}>{editor.features.semanticDrawers?notePrefix[edge]:''}{entry().label}</button>
              <details class="liminal-note-options"><summary aria-label={'Options for note ' + entry().label}>⋯</summary><div>
              <ReferentNavigator editor={editor} links={links} active={referents[id()]} navigate={p => void go(p)}
                detached={!!(projection.node(key)?.payload.metadata as any)?.previouslyAnchored}
                detach={p => removeAssociation(editor, projection.node(key)!, p)} />
              <select aria-label={'Move note ' + entry().number} value="" onChange={e => {
                const destination = edges.find(edge => edge === e.currentTarget.value);
                if (destination) moveNote(key, destination);
              }}><option value="">Move to…</option><For each={edges.filter(v => v !== edge)}>{v => <option value={v}>{title(v)}</option>}</For></select>
              <button type="button" onClick={() => setDeleting(id())}>Delete note…</button>
              <Show when={deleting() === id()}><span>Delete this note and its referents?</span>
                <button type="button" onClick={() => {setDeleting(''); removeAssociation(editor, projection.node(key)!);}}>Delete note</button>
                <button type="button" onClick={() => setDeleting('')}>Cancel</button></Show>
            </div></details></>}</Show>
            <Show when={editor.features.semanticDrawers && !horizontal && ordering().has(id())}>
              <button type="button" class="liminal-read" aria-expanded={wide()} onClick={()=>setWide(v=>!v)}>{wide()?'Compact':'Expand'}</button>
            </Show>
            <div class="liminal-text"><Show when={editor.features.semanticDrawers && noteTitle()}>{title=><strong class="liminal-note-title">{title()}</strong>}</Show><BlockOutlet nodeKey={key} /></div>
          </section>;
        }}</For>
          <button type="button" class="liminal-write" aria-label={'Write in ' + title(edge)} onClick={writeInSpace}>
            <Show when={!ordered().length}>Write here…</Show>
          </button>
        </PrincipalScrollport.Provider>
      </div>;
    const layoutSetting = () => <Show when={horizontal}><label class="liminal-size">Layout <select aria-label={'Layout of ' + title(edge)}
      value={panels[edge].anchored ? 'anchored' : 'independent'} onChange={e => {used = true; setPanel(edge, 'anchored', e.currentTarget.value === 'anchored');}}>
      <option value="independent">Independent</option><option value="anchored">Near passages</option>
    </select></label></Show>;
    if (editor.features.semanticDrawers) {
      return <SemanticDrawer title={title(edge)} count={notes(edge).length} scope={semantic(edge)} edge={edge}
        onSideExtent={editor.features.adaptiveDocumentMargins ? size=>setDrawerWidth(edge,size):undefined} class={'liminal-panel liminal-'+edge} initialSize={panels[edge].extent}
        settingsKey={JSON.stringify([document?.payload.id,owner.payload.id,edge==='south'?'footnotes':edge])} close={() => toggle(edge)}
        actions={<button type="button" class="drawer-add" onClick={() => add(edge)} title={'Add note to '+title(edge)} aria-label={'Add note to '+title(edge)}>＋ <span>Add</span></button>}
        settings={<><label>Title <input aria-label={'Rename '+edge+' note space'} value={title(edge)} maxLength={120} onChange={e=>rename(edge,e.currentTarget.value)}/></label>
          {layoutSetting()}{markers()}<Show when={overlay()}><label>Placement <select aria-label="Drawer placement" value={dockNoteDrawers.get()?'dock':'overlay'}
            onChange={e=>dockNoteDrawers.set(e.currentTarget.value==='dock')}><option value="dock">Docked</option><option value="overlay">Overlay</option></select></label></Show></>}>
        {contents()}
      </SemanticDrawer>;
    }
    return <section class={'liminal-panel liminal-' + edge} aria-label={title(edge)}>
      <header>
        <input aria-label={'Rename ' + edge + ' note space'} value={title(edge)} maxLength={120}
          onChange={e => { rename(edge, e.currentTarget.value); e.currentTarget.value = title(edge); }} />
        <button type="button" onClick={() => add(edge)} aria-label={'Add note to ' + title(edge)}>＋</button>
        <button type="button" onClick={() => toggle(edge)} aria-label={'Collapse ' + title(edge)}>×</button>
      </header>
      {layoutSetting()}
      <label class="liminal-size"><span>{horizontal ? 'Width' : 'Height'}</span><input type="range" min="100" max="600" step="10"
        aria-label={'Resize ' + title(edge)} value={panels[edge].extent} onInput={e => {used = true; setPanel(edge, 'extent', e.currentTarget.valueAsNumber);}} /></label>
      {markers()}
      {contents()}
    </section>;
  };
  const anyOpen = createMemo(() => edges.some(inGrid));
  const parentPort = useContext(PrincipalScrollport);
  let principal!: HTMLDivElement;
  function setOpen(edge: LiminalEdge, open: boolean) {
    used = true;
    setPanel(edge, 'open', open);
  }
  createComputed(on(anyOpen, opening => {
    if (!principal || coordinates?.scaledScrollport?.()) return;
    let outer: HTMLElement | null = principal.parentElement?.parentElement ?? null;
    while (outer && !/(auto|scroll)/.test(getComputedStyle(outer).overflowY)) outer = outer.parentElement;
    const page = editor.mounts.get(owner.key)?.root;
    if (!outer || !page) return;
    const offset = opening ? Math.max(0,(outer.getBoundingClientRect().top-page.getBoundingClientRect().top)/(coordinates?.scale() || 1)) : principal.scrollTop;
    if (!offset) return;
    queueMicrotask(()=>{
      if (anyOpen()!==opening || !principal.isConnected) return;
      if (opening) { outer.scrollTop-=offset; principal.scrollTop=offset; } else outer.scrollTop+=offset;
    });
  },{defer:true}));
  const principalPort = () => {
    const world = coordinates?.scaledScrollport?.();
    return world ? parentPort?.() ?? world : anyOpen() ? principal : parentPort?.();
  };
  const width=(edge:'west'|'east')=>inGrid(edge)?drawerWidths[edge]??panels[edge].extent:0;
  const reportMargins = useContext(PaperMargins);
  const adaptive = editor.features.adaptiveDocumentMargins;
  if (adaptive && reportMargins) {
    createEffect(() => reportMargins(owner.key, width('west'),width('east')));
    onCleanup(() => reportMargins(owner.key, 0, 0));
  }
  const switchMargin = (side:'east'|'west') => {
    const open = inGrid(side);
    overlay()?.close();
    cancelFold(side);
    if (!open) semantic(side).expanded[1](true);
    setOpen(side,!open);
  };
  return <>
    <Show when={adaptive}><div class="page-margin-switches" role="group" aria-label="Page margins">
      <button aria-label="Left margin" aria-pressed={inGrid('west')} title="Left margin" onClick={()=>switchMargin('west')}>◧</button>
      <button aria-label="Right margin" aria-pressed={inGrid('east')} title="Right margin" onClick={()=>switchMargin('east')}>◨</button>
    </div></Show>
    <div class="liminal-frame" classList={{'liminal-open': anyOpen()}}
    style={Object.fromEntries(edges.map(edge => ['--liminal-' + edge, inGrid(edge) ? (adaptive && (edge==='west'||edge==='east')?width(edge):panels[edge].extent) + 'px' : '0px']))}>
    <Show when={picker()}>{state => <AssociationPicker choices={state().choices} close={() => setPicker(undefined)} choose={choice => {
      const selected = state().owners.find(h=>h.owner.key===choice.ownerKey);
      if (!selected) throw Error('The owner is no longer available.');
      selected.associate(choice,state().selection); setPicker(undefined);
    }} />}</Show>
    <div ref={principal} class="liminal-principal"><PrincipalScrollport.Provider value={principalPort}>{props.children}</PrincipalScrollport.Provider></div>
    <For each={edges}>{edge => <Show when={inGrid(edge)}><Panel edge={edge} /></Show>}</For>
    <Show when={overlay()} keyed>{current => <Show when={current.kind !== 'ghosts' && !inGrid(current.kind)}>
      <Portal mount={current.layer}><div class="page-drawer-panel" style={{'--drawer-extent': panels[current.kind as LiminalEdge].extent + 'px'}}>
        <Panel edge={current.kind as LiminalEdge}/>
      </div></Portal>
    </Show>}</Show>
  </div></>;
}
