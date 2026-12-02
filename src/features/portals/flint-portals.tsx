import { For, Show, mapArray, onMount, createEffect, createMemo, createSignal, onCleanup, untrack } from 'solid-js';
import { insert } from 'solid-js/web';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import { ReactiveViewProvider, useReactiveView } from '../../reactive-editor/context';
import { plainTextItem } from '../../rendering/virtual-text-flow';
import { BlockOutlet } from '../../rendering/block-outlet';
import { equal } from '../../block-tree/commit-capture';
import { contentUnits } from '../../block-tree/inline-sequence';
import { DocumentSessionContext } from '../../rendering/document-session-context';
import {
  portalBlockChoices,
  readPortalLibrary,
  documentPortalLibrary,
  resolvePortalBlock,
  type PortalLibrary,
  type PortalMember,
  type PortalTarget,
} from './model';
import { registerPortalContext, copyPortal, readPortal } from './context';
import {installPassiveInput} from '../../runtime/passive-presentation';
import { boundedMembers, boundedText, createBoundedTarget, passageDefinition, portalStart } from './bounded';
import { initialPortalPosition } from './position';
import './portals.css';

export interface SpatialPortal {
  occurrenceId: string;
  definitionId(): string;
  relink(ownerId: string, portalId: string): void;
}
export interface PortalHost {
  place?(portalId: string, anchor?: Element): void;
  editor: ReactiveEditor;
  ownerKey: string;
  ownerId: string;
  activeClusters: Map<string, string>;
  windowId(): string;
  documents(): readonly { id: string; title: string }[];
  source(id: string): { contentKey: string; placement?: string; title: string } | undefined;
  location(id: string): PortalTarget['locationHint'];
  ensureSource(id: string, signal: AbortSignal, hint?: PortalTarget['locationHint'], refresh?: boolean): Promise<void>;
  readOnly(): boolean;
  editableSource(id: string): boolean;
  save(id: string): Promise<boolean>;
  reveal(target: PortalTarget): Promise<void>;
}

function ParagraphOccurrence(props: {
  host: PortalHost;
  sourceId: string;
  slot: string;
  placement: string;
  passive: boolean;
}) {
  const parent = useReactiveView(),
    editor = props.host.editor,
    store = editor.documentSessions!;
  const session = store.mount(
    {
      ownerKey: props.host.ownerKey,
      slotKey: props.slot,
      windowId: props.host.windowId(),
      sourceDocumentId: props.sourceId,
      placement: props.placement,
      coordinates: parent.coordinates!,
    },
    (session) => {
      createEffect(() => {
        const window = editor.windowManager?.registry.windows[session.host.windowId];
        const visible = window?.visible ?? true;
        const active = visible && (window?.active ?? true);
        untrack(() => session.host.update(visible, active));
      });
      const [released, release] = createSignal(false);
      const lifecycle=editor.windowManager?.lifecycle;
      if (editor.features.minimizedFlintRelease && lifecycle) {
        let eligible=false;
        onCleanup(lifecycle.subscribe(event=>{
          if (event.windowId!==session.host.windowId) return;
          if (event.type==='minimizing') {
            const node=session.projection.node(session.rootKey);
            eligible=!!node && !node.children.length && !Object.keys(node.ownedRelations).length &&
              plainTextItem(node.key,{editor,projection:session.projection}) &&
              !session.element.contains(document.activeElement) && !editor.selectionGestures.owner() &&
              !editor.currentTextOperation.active() && !editor.focus.revealPending && !editor.focus.pendingTarget && lifecycle.canTransfer(event.windowId);
          } else if (event.type==='minimized' && eligible) release(true);

        }));
      }
      createEffect(()=>{ if (released() && session.host.activity().visible) release(false); });
      insert(session.element, () => (
        <DocumentSessionContext.Provider value={session}>
          <ReactiveViewProvider
            editor={editor}
            projection={session.projection}
            coordinates={parent.coordinates}
            passive={props.passive}
            activity={session.host.activity}
          >
            <Show when={!released()}><BlockOutlet nodeKey={session.rootKey} /></Show>
          </ReactiveViewProvider>
        </DocumentSessionContext.Provider>
      ));
    },
  );
  store.saveHandlers.set(session.id, () => props.host.save(props.sourceId));
  onCleanup(() => {
    store.saveHandlers.delete(session.id);
    store.release(session);
  });
  return session.element;
}

export function FlintPortals(props: { host: PortalHost; surface?: SpatialPortal }) {
  const host = props.host,
    editor = host.editor,
    ownerId = host.ownerId;
  const [manager, setManager] = createSignal(false),
    [clusterId, setClusterId] = createSignal(
      editor.features.contextualPortals ? (host.activeClusters.get(ownerId) ?? '') : '',
    );
  const [hidden, setHidden] = createSignal<ReadonlySet<string>>(new Set()),
    [clusterName, setClusterName] = createSignal('');
  const [sourceId, setSourceId] = createSignal(ownerId),
    [block, setBlock] = createSignal(''),
    [title, setTitle] = createSignal('');
  const [relink, setRelink] = createSignal(''),
    [notice, setNotice] = createSignal('');
  const [structure, setStructure] = createSignal(0);
  const [picked, setPicked] = createSignal('');
  const owner = () => host.source(ownerId);
  const library = createMemo(() => {
    const doc = owner();
    if (doc?.placement) return documentPortalLibrary(editor.repository.state.contents[doc.contentKey]?.payload.metadata);
  });
  const cluster = () => library()?.clusters.find((c) => c.id === clusterId());
  const composeGuard = () => {
    const key = editor.focus.state.focusedKey ?? editor.focus.state.lastFocusedKey;
    if (key && (editor.mounts.get(key)?.composing || editor.currentTextOperation.active()?.owns(key))) {
      setNotice('Finish the current text operation first.');
      return false;
    }
    return true;
  };
  const update = (label: string, edit: (value: PortalLibrary) => void) => {
    const doc = owner();
    if (!doc?.placement || host.readOnly() || !composeGuard()) return false;
    const metadata = editor.repository.readState().contents[doc.contentKey]?.payload.metadata as
      | Record<string, unknown>
      | undefined;
    const lib = readPortalLibrary(metadata?.flintPortals);
    if (!lib) {
      setNotice('This Portal library requires a compatible reader.');
      return false;
    }
    const next: PortalLibrary = JSON.parse(JSON.stringify(lib));
    edit(next);
    if (equal(lib, next)) return true;
    if (!readPortalLibrary(next)) {
      setNotice('Portal arrangement is invalid.');
      return false;
    }
    const pk = doc.placement;
    const write = () =>
      editor.commands.setPayloadField(pk, 'metadata', { ...metadata, flintPortals: next }, label);
    if (editor.repository.hasValidStructuralEvidence)
      editor.commands.boundedStructuralTransaction(label, write);
    else write();
    setNotice('');
    return true;
  };
  const sourceBlocks = (id: string) => {
    structure();
    const doc = host.source(id);
    return doc?.placement ? portalBlockChoices(editor.repository.readState(), doc.contentKey) : [];
  };
  const choices = createMemo(() => {
    if (!manager()) return [];
    const state = editor.repository.readState();
    return sourceBlocks(sourceId()).map((choice) => {
      const row = state.contents[state.placements[choice.placement].contentKey];
      let excerpt = '';
      for (const unit of contentUnits(state, row)) {
        excerpt += unit.kind === 'text' ? unit.text : '￼';
        if (excerpt.length >= 58) break;
      }
      return { ...choice, excerpt: excerpt.trim() || choice.id };
    });
  });
  const requests = new Map<string, Promise<void>>();
  const lifetime = new AbortController();
  let queued = Promise.resolve();
  onCleanup(() => lifetime.abort());
  // Two Portals can request one missing source when reopening a cluster.
  // Verified native admission uses a generation ticket. Serialise admissions
  // in this host and release its waiters when the owning tab disappears.
  const load = (id: string, hint?: PortalTarget['locationHint'], refresh = false) => {
    const prior = requests.get(id);
    if (prior) return prior;
    const work = queued
      .then(async () => {
        lifetime.signal.throwIfAborted();
        await host.ensureSource(id, lifetime.signal, hint, refresh);
        if (!lifetime.signal.aborted) setStructure((n) => n + 1);
      })
      .catch((error) => {
        if (!lifetime.signal.aborted) setNotice(String(error));
      })
      .finally(() => requests.delete(id));
    requests.set(id, work);
    queued = work;
    return work;
  };
  // Canonical inline edits cannot add or remove addressable block placements.
  // A closed manager with no displayed cluster owns no structural observer.
  createEffect(() => {
    if (!props.surface && !manager() && !clusterId()) return;
    onCleanup(
      editor.repository.subscribeChanges((change) => {
        if (change.inlineOwner || change.taskStateOwner || change.structural?.portalMetadataOwner) return;
        if (
          change.resourceIds?.length &&
          !change.resourceIds.some(
            (id) =>
              id === ownerId ||
              id === sourceId() ||
              (props.surface && library()?.definitions.find(d=>d.id===props.surface!.definitionId())?.target.documentId === id) ||
              cluster()?.members.some(
                (m) => library()?.definitions.find((d) => d.id === m.portalId)?.target.documentId === id,
              ),
          )
        )
          return;
        if (
          change.changedPlacements?.length ||
          change.structural ||
          change.childrenOwner ||
          change.split ||
          change.resourceProvenanceChanged ||
          change.appendedChildrenOwner ||
          change.emptyParagraph ||
          change.listWrap ||
          [...change.previousContents].some(
            ([key, old]) => old?.payload.id !== editor.repository.readState().contents[key]?.payload.id,
          )
        )
          setStructure((n) => n + 1);
      }),
    );
  });
  const openCluster = (id: string) => {
    if (composeGuard()) {
      setClusterId(id);
      if (editor.features.contextualPortals) host.activeClusters.set(ownerId, id);
      setHidden(new Set<string>());
      setRelink('');
    }
  };
  const newCluster = () => {
    const name = clusterName().trim() || (editor.features.contextualPortals ? 'Working cluster' : '');
    if (!name) return;
    const id = crypto.randomUUID();
    if (update('Create Portal cluster', (lib) => lib.clusters.push({ id, name, members: [] }))) {
      openCluster(id);
      setClusterName('');
    }
  };
  const newMember = (id: string, index: number): PortalMember => ({
    portalId: id,
    x: 16 + (index % 3) * 48,
    y: 52 + (index % 4) * 60,
    width: 340,
  });
  const attach = () => {
    const choice = choices().find((row) => row.placement === block()) ?? choices()[0],
      group = cluster();
    if (!choice || !group) return;
    const hint = host.location(sourceId());
    const target = {
      documentId: sourceId(),
      blockId: choice.id,
      ...(hint ? { locationHint: hint } : {}),
      ...(choice.placementId ? { placementId: choice.placementId } : {}),
    };
    if (!resolvePortalBlock(choices(), target)) {
      setNotice('The selected block identity is ambiguous.');
      return;
    }
    const replacing = relink(),
      id = replacing || crypto.randomUUID();
    if (
      update(replacing ? 'Relink Portal' : 'Create Portal', (lib) => {
        if (replacing) {
          const old = lib.definitions.find((d) => d.id === replacing);
          if (old) old.target = target;
        } else {
          const g = lib.clusters.find((c) => c.id === group.id)!;
          lib.definitions.push({
            id,
            title: title().trim() || 'Passage ' + (choices().indexOf(choice) + 1),
            target,
          });
          g.members.push(newMember(id, g.members.length));
        }
      })
    ) {
      if (!replacing) host.place?.(id);
      setTitle('');
      setRelink('');
      setManager(false);
    }
  };
  const changeMember = (label: string, id: string, fn: (m: PortalMember) => void) => {
    return update(label, (lib) => {
      const m = lib.clusters.find((c) => c.id === clusterId())?.members.find((m) => m.portalId === id);
      if (m) fn(m);
    });
  };
  const remove = (id: string, all = false) => {
    if (all && !window.confirm('Delete this Portal definition from every cluster in this Document?')) return;
    update(all ? 'Delete Portal definition' : 'Remove Portal from cluster', (lib) => {
      if (all) lib.definitions = lib.definitions.filter((d) => d.id !== id);
      for (const c of lib.clusters)
        if (all || c.id === clusterId()) c.members = c.members.filter((m) => m.portalId !== id);
    });
  };
  let layer!: HTMLElement;
  const [newPanel, setNewPanel] = createSignal<string>();
  if (editor.features.contextualPortals && !props.surface) {
    const previewOwner = 'portal-create:' + crypto.randomUUID();
    let previewTimer: ReturnType<typeof setTimeout> | undefined;
    const clearPreview = () => {
      clearTimeout(previewTimer);
      setNewPanel(undefined);
      editor.decorations.disposeSession(previewOwner);
    };
    onCleanup(clearPreview);
    let generation = 0;
    onCleanup(() => {
      ++generation;
    });
    onCleanup(
      registerPortalContext(editor, host.ownerKey, {
        documentId: ownerId,
        canWrite: () => !host.readOnly() && !!library(),
        async run(action, key, ranges) {
          const ticket = ++generation,
            initialCluster = clusterId();
          const current = () =>
            !lifetime.signal.aborted &&
            ticket === generation &&
            clusterId() === initialCluster &&
            editor.documentSessions?.forNode(key)?.current();
          try {
            if (!composeGuard()) return;
            const node = editor.node(key);
            if (!node || !current()) return;
            let target: PortalTarget;
            let rows: ReturnType<typeof portalBlockChoices>;
            if (action === 'paste') {
              target = await readPortal();
              if (!current()) return;
              await host.ensureSource(target.documentId, lifetime.signal, target.locationHint);
              if (!current()) return;
              rows = sourceBlocks(target.documentId);
            } else {
              rows = sourceBlocks(ownerId);
              const row = rows.find((b) => b.placement === node.placementKey);
              if (!row) throw Error('Choose a whole paragraph in the current Document.');
              const hint = host.location(ownerId);
              target = {
                documentId: ownerId,
                blockId: row.id,
                ...(row.placementId ? { placementId: row.placementId } : {}),
                ...(hint ? { locationHint: hint } : {}),
              };
            }
            if(ranges?.length)target=createBoundedTarget(editor,rows,target,ranges,!host.readOnly() && host.editableSource(ownerId));
            if(target.scope && !editor.features.boundedPortals)throw Error('Bounded Portals are disabled.');
            if (!current()) return;
            const placement = portalStart(editor,rows,target);
            if (!placement) throw Error('Portal source is missing, ambiguous or unsupported.');
            if(target.scope && (!boundedMembers(editor,rows,target,placement)?.every(pk=>boundedText(editor,pk,target))))throw Error('Portal boundaries are unavailable or ambiguous.');
            if (action === 'copy' || action==='copySelection' || action==='copySection') {
              await copyPortal(target);
              if (current()) setNotice(target.scope?.kind==='passage'?'Passage reference copied. Save its source to retain the anchor.':'Portal reference copied.');
              return;
            }
            if (host.readOnly() || !composeGuard()) return;
            const state = editor.repository.readState();
            const record = state.contents[state.placements[placement].contentKey];
            let excerpt = '';
            for (const unit of contentUnits(state, record)) {
              if (unit.kind === 'text') excerpt += unit.text;
              if (excerpt.length >= 72) break;
            }
            const words = (target.scope?.kind==='passage'?target.scope.excerpt:excerpt).trim().split(/\s+/).slice(0, 8).join(' ').slice(0, 64);
            const id = crypto.randomUUID(),
              group = cluster()?.id ?? crypto.randomUUID();
            const source = editor.mounts.get(key)?.root;
            const member = host.place ? newMember(id, cluster()?.members.length ?? 0)
              : {portalId:id, ...initialPortalPosition(layer, source)};
            if (
              update('Create Portal from Block', (lib) => {
                let c = lib.clusters.find((c) => c.id === group);
                if (!c) {
                  c = { id: group, name: 'Working cluster', members: [] };
                  lib.clusters.push(c);
                }
                lib.definitions.push({
                  id,
                  title: words || host.source(target.documentId)?.title || 'Paragraph',
                  target,
                });
                c.members.push(member);
              })
            ) {
              setClusterId(group);
              host.activeClusters.set(ownerId, group);
              clearPreview();
              setNewPanel(id);
              previewTimer = setTimeout(clearPreview, 850);
              if (
                target.documentId === ownerId &&
                node.placementKey === placement &&
                node.inlineContent.length
              ) {
                const end = Math.min(16, node.inlineContent.length);
                editor.decorations.attachRanges(previewOwner, [editor.textRanges.snapshot(key, 0, end)]);
              }
              setManager(false);
              host.place?.(id, source);
            }
          } catch (error) {
            if (current()) setNotice(String(error));
          }
        },
      }),
    );
  }
  const [choosingPlacement, setChoosingPlacement] = createSignal(false);
  const Panel = (p: { id: string }) => {
    const def = () => library()?.definitions.find((d) => d.id === p.id)!;
    const member = () => cluster()!.members.find((m) => m.portalId === p.id)!;
    const target = () => def()?.target;
    const [fold, setFold] = createSignal(false),
      [moving, setMoving] = createSignal<{ x: number; y: number }>(),
      [more, setMore] = createSignal(false);
    const placement = createMemo(() => {
      const t = target();
      if (!t) return;
      const rows=sourceBlocks(t.documentId);
      if (t.scope?.kind === 'passage') {
        const owner = host.source(t.documentId);
        if (!owner || !passageDefinition(editor, owner.contentKey, t.scope.anchorId)) return;
      }
      return untrack(()=>portalStart(editor,rows,t));
    });
    const members=createMemo(()=>{
      if(editor.features.minimizedFlintRelease && editor.windowManager?.registry.windows[host.windowId()]?.visible===false)return;
      const pk=placement(),t=target();structure();
      if(pk && t?.scope && editor.features.boundedPortals)return untrack(()=>boundedMembers(editor,sourceBlocks(t.documentId),t,pk));
    });
    const portions=mapArray(members,pk=>createMemo(()=>boundedText(editor,pk,target())));
    const boundedReady=()=>{const parts=portions();return !!parts?.length && parts.every(part=>!!part());};
    const replaceReference=async()=>{
      const old=target(), next=await readPortal();
      if(lifetime.signal.aborted || target()!==old || next.scope?.kind!==old.scope?.kind)throw Error('Copy a Portal reference of the same scope first.');
      await host.ensureSource(next.documentId,lifetime.signal,next.locationHint);
      if(lifetime.signal.aborted || target()!==old)return;
      const rows=sourceBlocks(next.documentId),pk=portalStart(editor,rows,next);
      const members=pk && next.scope && boundedMembers(editor,rows,next,pk);
      if(!pk || next.scope && (!members || !members.every(k=>boundedText(editor,k,next))))throw Error('The replacement boundary is unavailable.');
      update('Relink bounded Portal',lib=>{lib.definitions.find(d=>d.id===p.id)!.target=next;});
    };
    const passive = () => host.readOnly() || !host.editableSource(target().documentId);
    createEffect(() => {
      const id = target()?.documentId;
      if (id && !host.source(id)?.placement) untrack(() => void load(id, target().locationHint));
    });
    let start:
      | {
          id: number;
          x: number;
          y: number;
          mouseX: number;
          mouseY: number;
          scale: number;
          maxX: number;
          maxY: number;
        }
      | undefined;
    let dragEvents: AbortController | undefined;
    const clearMove = () => {
      dragEvents?.abort();
      dragEvents = undefined;
      start = undefined;
      setMoving(undefined);
    };
    onCleanup(clearMove);
    const startMove = (e: PointerEvent) => {
      if (e.button !== 0 || !composeGuard()) return;
      const button = e.currentTarget as HTMLElement;
      const panel = button.closest<HTMLElement>('.flint-portal')!;
      const width = layer.clientWidth;
      start = {
        id: e.pointerId,
        x: panel.offsetLeft,
        y: panel.offsetTop,
        maxX: Math.max(0, width - panel.offsetWidth),
        maxY: Math.max(0, layer.clientHeight - 62),
        mouseX: e.clientX,
        mouseY: e.clientY,
        scale: layer.getBoundingClientRect().width / (width || 1),
      };
      dragEvents?.abort();
      dragEvents = new AbortController();
      const options = { capture: true, signal: dragEvents.signal };
      const events = button.ownerDocument.defaultView!;
      events.addEventListener(
        'pointermove',
        (event) => {
          const point = position(event);
          if (!point) return;
          setMoving(point);
          event.stopPropagation();
        },
        options,
      );
      events.addEventListener('pointerup', (event) => stopMove(event, true), options);
      events.addEventListener('pointercancel', (event) => stopMove(event, false), options);
      events.addEventListener('blur', clearMove, options);
      events.addEventListener(
        'keydown',
        (event) => {
          if (event.key !== 'Escape') return;
          clearMove();
          event.preventDefault();
          event.stopPropagation();
        },
        options,
      );
      button.setPointerCapture(e.pointerId);
      e.preventDefault();
      e.stopPropagation();
    };
    const position = (e: PointerEvent) =>
      start && e.pointerId === start.id
        ? {
            x: Math.round(
              Math.max(0, Math.min(start.maxX, start.x + (e.clientX - start.mouseX) / start.scale)),
            ),
            y: Math.round(
              Math.max(0, Math.min(start.maxY, start.y + (e.clientY - start.mouseY) / start.scale)),
            ),
          }
        : undefined;
    const stopMove = (e: PointerEvent, commit: boolean) => {
      const pos = position(e);
      if (!start || !pos) return;
      const changed = pos.x !== start.x || pos.y !== start.y;
      clearMove();
      if (commit && changed) changeMember('Move Portal', p.id, (m) => Object.assign(m, pos));
    };
    const moveKey = (e: KeyboardEvent) => {
      const delta = (
        { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] } as Record<
          string,
          number[]
        >
      )[e.key];
      if (!delta) return;
      e.preventDefault();
      e.stopPropagation();
      changeMember('Move Portal', p.id, (m) => {
        m.x = Math.max(0, m.x + delta[0]);
        m.y = Math.max(0, m.y + delta[1]);
      });
    };
    const action = async (fn: () => Promise<unknown>) => {
      if (!composeGuard()) return;
      try {
        await fn();
      } catch (e) {
        setNotice(String(e));
      }
    };
    const body = () => (
      <Show when={!fold()}>
        <div class="portal-body" data-portal-source={target().documentId}>
          <Show
            when={placement()}
            keyed
            fallback={
              <p>
                {target().scope ? 'Portal boundary unavailable or ambiguous.' : 'Source block unavailable.'}{' '}
                <button onClick={() => void load(target().documentId, target().locationHint, true)}>Retry</button>{' '}
                <button
                  disabled={host.readOnly()}
                  onClick={() => {
                    if (props.surface) setChoosingPlacement(true);
                    else {
                      setRelink(p.id);
                      setManager(true);
                    }
                  }}
                >
                  Relink
                </button>
              </p>
            }
          >
            {(pk) => (
              <Show
                when={!target().scope}
                fallback={
                  <Show
                    when={boundedReady()}
                    fallback={
                      <p>
                        Portal boundary unavailable or ambiguous. Restore the source boundary with Undo or
                        relink in Portal actions.{' '}
                        {target().scope?.kind === 'passage' && (
                          <q>{(target().scope as { excerpt: string }).excerpt}</q>
                        )}
                      </p>
                    }
                  >
                    <div
                      class="bounded-portal"
                      aria-label="Read-only Portal"
                      data-native-passive=""
                      tabindex="0"
                      ref={(el) =>
                        onMount(() => onCleanup(installPassiveInput(el.ownerDocument.defaultView!)))
                      }
                    >
                      <For each={portions()}>
                        {(part) => (
                          <p>
                            <For each={part()?.runs}>
                              {(run) => (
                                <span
                                  style={{
                                    'font-weight': run.styles.includes('style/bold') ? 'bold' : undefined,
                                    'font-style': run.styles.some((s) => s.includes('italic'))
                                      ? 'italic'
                                      : undefined,
                                    'text-decoration': run.styles.includes('style/underline')
                                      ? 'underline'
                                      : undefined,
                                  }}
                                >
                                  {run.text}
                                </span>
                              )}
                            </For>
                          </p>
                        )}
                      </For>
                    </div>
                  </Show>
                }
              >
                <Show
                  when={passive()}
                  fallback={
                    <ParagraphOccurrence
                      host={host}
                      slot={props.surface?.occurrenceId ?? p.id}
                      sourceId={target().documentId}
                      placement={pk}
                      passive={false}
                    />
                  }
                >
                  <ParagraphOccurrence
                    host={host}
                    slot={props.surface?.occurrenceId ?? p.id}
                    sourceId={target().documentId}
                    placement={pk}
                    passive={true}
                  />
                </Show>
              </Show>
            )}
          </Show>
        </div>
      </Show>
    );
    if (props.surface)
      return (
        <section class="spatial-portal-content" aria-label={'Portal ' + def().title}>
          <div class="spatial-portal-heading">
            <small>
              {target().scope || passive() ? 'Read-only' : 'Live source'} ·{' '}
              {host.source(target().documentId)?.title ?? target().documentId}
            </small>
            <button
              title="Portal actions"
              aria-label="Portal actions"
              aria-expanded={more()}
              onClick={() => setMore(!more())}
            >
              ⋯
            </button>
          </div>
          <Show when={more()}>
            <nav class="portal-actions">
              <button
                disabled={!placement() || (!!target().scope && !boundedReady())}
                onClick={() => void action(() => host.reveal(target()))}
              >
                Open in Source
              </button>
              <button
                disabled={!placement() || passive()}
                onClick={() =>
                  void action(async () => {
                    await host.save(target().documentId);
                  })
                }
              >
                Save Source
              </button>
              <button onClick={() => setChoosingPlacement(true)}>Relink placement</button>
              <Show when={!host.readOnly()}>
                <button onClick={() => void action(replaceReference)}>
                  Relink definition from Portal reference
                </button>
              </Show>
            </nav>
          </Show>
          {body()}
        </section>
      );
    return (
      <Show when={def() && member()}>
        <article
          class="flint-portal"
          classList={{ 'flint-portal--created': newPanel() === p.id }}
          aria-label={'Portal ' + def().title}
          style={{
            left:
              'clamp(0px, ' +
              (moving()?.x ?? member().x) +
              'px, max(0px, 100% - min(' +
              member().width +
              'px, 100%)))',
            top: 'clamp(0px, ' + (moving()?.y ?? member().y) + 'px, max(0px, 100% - 62px))',
            width: member().width + 'px',
          }}
        >
          <header>
            <button
              type="button"
              aria-label="Move Portal"
              disabled={host.readOnly()}
              title="Drag or use the arrow keys to move"
              class="portal-handle"
              on:pointerdown={startMove}
              on:lostpointercapture={clearMove}
              onKeyDown={moveKey}
            >
              ⠿
            </button>
            <div>
              <strong>{def().title}</strong>
              <small>
                {placement() ? (passive() ? 'Read-only' : 'Live source') : 'Unavailable'} ·{' '}
                {host.source(target().documentId)?.title ?? target().documentId}
              </small>
            </div>
            <button aria-label="Portal actions" aria-expanded={more()} onClick={() => setMore(!more())}>
              ⋯
            </button>
            <button
              aria-label={fold() ? 'Expand Portal' : 'Collapse Portal'}
              onClick={() => {
                if (composeGuard()) setFold(!fold());
              }}
            >
              {fold() ? '+' : '−'}
            </button>
            <button
              aria-label="Close Portal"
              onClick={() => {
                if (composeGuard()) setHidden(new Set([...hidden(), p.id]));
              }}
            >
              ×
            </button>
          </header>
          <Show when={more()}>
            <nav class="portal-actions">
              <Show when={editor.features.contextualPortals}>
                <button
                  disabled={host.readOnly()}
                  onClick={() => {
                    const title = window.prompt('Portal title', def().title)?.trim();
                    if (title)
                      update('Rename Portal', (lib) => {
                        lib.definitions.find((d) => d.id === p.id)!.title = title;
                      });
                  }}
                >
                  Rename Portal
                </button>
              </Show>
              <Show when={target().scope && !host.readOnly()}><button onClick={()=>void action(replaceReference)}>Relink from Portal reference</button></Show>
              <button disabled={!placement() || !!target().scope && !boundedReady()} onClick={() => void action(() => host.reveal(target()))}>
                Open in Source
              </button>
              <button
                disabled={!placement() || passive()}
                onClick={() =>
                  void action(async () => {
                    if (await host.save(target().documentId)) setNotice('Source Document saved.');
                  })
                }
              >
                Save Source
              </button>
              <button
                disabled={host.readOnly()}
                onClick={() =>
                  changeMember('Resize Portal', p.id, (m) => {
                    m.width = m.width < 500 ? 520 : 340;
                  })
                }
              >
                {member().width < 500 ? 'Widen' : 'Narrow'}
              </button>
              <button
                disabled={host.readOnly()}
                onClick={() => {
                  if (composeGuard()) {
                    setRelink(p.id);
                    setManager(true);
                  }
                }}
              >
                Relink
              </button>
              <button disabled={host.readOnly()} onClick={() => remove(p.id)}>
                Remove from cluster
              </button>
            </nav>
          </Show>
          {body()}
        </article>
      </Show>
    );
  };
  if (props.surface) {
    const surface = props.surface;
    const [replacementOwner, pickOwner] = createSignal(ownerId);
    const [replacementId, pickDefinition] = createSignal('');
    const definitions = createMemo(() => {
      if (!choosingPlacement()) return [];
      structure();
      const doc = host.source(replacementOwner());
      return doc ? documentPortalLibrary(editor.repository.state.contents[doc.contentKey]?.payload.metadata)?.definitions ?? [] : [];
    });
    onMount(() => {
      if (!owner()) void load(ownerId);
    });
    return (
      <>
        <Show
          when={library()?.definitions.find((d) => d.id === surface.definitionId())?.id}
          keyed
          fallback={
            <div class="portal-unavailable" role="status">
              Portal definition unavailable.
              <button onClick={() => void load(ownerId,undefined,true)}>Retry</button>
              <button onClick={() => setChoosingPlacement(true)}>Relink placement</button>
            </div>
          }
        >
          {(id) => <Panel id={id} />}
        </Show>
        <Show when={choosingPlacement()}>
          <section class="portal-relink" aria-label="Relink Portal placement">
            <select
              aria-label="Portal owner Document"
              value={replacementOwner()}
              onChange={(e) => {
                pickOwner(e.currentTarget.value);
                pickDefinition('');
                void load(replacementOwner());
              }}
            >
              <For each={host.documents()}>{(d) => <option value={d.id}>{d.title}</option>}</For>
            </select>
            <select
              aria-label="Replacement Portal"
              value={replacementId()}
              onChange={(e) => pickDefinition(e.currentTarget.value)}
            >
              <option value="">Choose Portal</option>
              <For each={definitions()}>{(d) => <option value={d.id}>{d.title}</option>}</For>
            </select>
            <button
              disabled={!definitions().some((d) => d.id === replacementId())}
              onClick={() => {
                if (!composeGuard()) return;
                setChoosingPlacement(false);
                surface.relink(replacementOwner(), replacementId());
              }}
            >
              Apply relink
            </button>
            <button onClick={() => setChoosingPlacement(false)}>Cancel</button>
          </section>
        </Show>
        <Show when={notice()}>
          <p role="status">{notice()}</p>
        </Show>
      </>
    );
  }
  return (
    <section ref={(el) => (layer = el)} class="flint-portals" aria-label="Document Portals">
      <button
        class="portal-launch"
        aria-expanded={manager()}
        onClick={() => {
          if (composeGuard()) setManager(!manager());
        }}
      >
        Portals
      </button>
      <Show when={manager()}>
        <section class="portal-manager" aria-label="Portal clusters">
          <header>
            <strong>Portal clusters</strong>
            <button aria-label="Close Portal manager" onClick={() => setManager(false)}>
              ×
            </button>
          </header>
          <Show
            when={library()}
            fallback={<p>Unsupported Portal library. The authored data is preserved.</p>}
          >
            <label>
              Cluster
              <select
                aria-label="Portal cluster"
                value={clusterId()}
                onChange={(e) => openCluster(e.currentTarget.value)}
              >
                <option value="">Choose cluster</option>
                <For each={library()!.clusters}>{(c) => <option value={c.id}>{c.name}</option>}</For>
              </select>
            </label>
            <div class="portal-inline">
              <input
                aria-label="New cluster name"
                placeholder="New cluster name"
                value={clusterName()}
                onInput={(e) => setClusterName(e.currentTarget.value)}
              />
              <button
                disabled={(!editor.features.contextualPortals && !clusterName().trim()) || host.readOnly()}
                onClick={newCluster}
              >
                Create cluster
              </button>
            </div>
            <Show when={cluster()}>
              <div class="portal-inline">
                <Show when={editor.features.contextualPortals}>
                  <button
                    disabled={host.readOnly()}
                    onClick={() => {
                      const name = window.prompt('Cluster name', cluster()?.name)?.trim();
                      if (name)
                        update('Rename Portal cluster', (lib) => {
                          lib.clusters.find((c) => c.id === clusterId())!.name = name;
                        });
                    }}
                  >
                    Rename cluster
                  </button>
                </Show>
                <Show when={!host.place}><button
                  onClick={() => {
                    setHidden(new Set<string>());
                    setManager(false);
                  }}
                >
                  Show cluster
                </button>
                <button
                  onClick={() => {
                    openCluster('');
                    setManager(false);
                  }}
                >
                  Hide cluster
                </button></Show>
              </div>
              <fieldset disabled={host.readOnly()}>
                <legend>{relink() ? 'Relink Portal' : 'Add a whole block'}</legend>
                <label>
                  Source
                  <select
                    aria-label="Portal source Document"
                    value={sourceId()}
                    onChange={(e) => {
                      setSourceId(e.currentTarget.value);
                      setBlock('');
                      void load(sourceId());
                    }}
                  >
                    <For each={host.documents()}>{(d) => <option value={d.id}>{d.title}</option>}</For>
                  </select>
                </label>
                <label>
                  Block
                  <select
                    aria-label="Portal source block"
                    value={block() || choices()[0]?.placement}
                    onChange={(e) => setBlock(e.currentTarget.value)}
                  >
                    <For each={choices()}>
                      {(b, i) => (
                        <option value={b.placement}>
                          {i() + 1} · {b.excerpt}
                        </option>
                      )}
                    </For>
                  </select>
                </label>
                <Show when={!relink()}>
                  <input
                    placeholder="Portal title"
                    aria-label="Portal title"
                    value={title()}
                    onInput={(e) => setTitle(e.currentTarget.value)}
                  />
                </Show>
                <button disabled={!choices().length} onClick={attach}>
                  {relink() ? 'Apply relink' : 'Add Portal'}
                </button>
              </fieldset>
            </Show>
            <Show when={library()!.definitions.length}>
              <label>
                Saved Portal
                <select
                  aria-label="Saved Portal"
                  value={picked()}
                  onChange={(e) => setPicked(e.currentTarget.value)}
                >
                  <option value="">Choose Portal</option>
                  <For each={library()!.definitions}>{(d) => <option value={d.id}>{d.title}</option>}</For>
                </select>
              </label>
              <div class="portal-inline">
                <Show when={host.place}><button disabled={!picked()} onClick={()=>{host.place!(picked());setManager(false);}}>Place in this Space</button></Show>
                <button
                  disabled={
                    !picked() ||
                    !cluster() ||
                    host.readOnly() ||
                    cluster()!.members.some((m) => m.portalId === picked())
                  }
                  onClick={() =>
                    update('Add Portal to cluster', (lib) => {
                      const c = lib.clusters.find((c) => c.id === clusterId())!;
                      c.members.push(newMember(picked(), c.members.length));
                    })
                  }
                >
                  Add to cluster
                </button>
                <button
                  disabled={!picked() || host.readOnly()}
                  onClick={() => {
                    remove(picked(), true);
                    setPicked('');
                  }}
                >
                  Delete definition
                </button>
              </div>
            </Show>
          </Show>
        </section>
      </Show>
      <For
        each={
          !host.place && cluster()
            ?.members.map((m) => m.portalId)
            .filter((id) => !hidden().has(id)) || []
        }
      >
        {(id) => <Panel id={id} />}
      </For>
      <Show when={notice()}>
        <div class="portal-notice" role="status">
          {notice()}{' '}
          <button aria-label="Dismiss Portal notice" onClick={() => setNotice('')}>
            ×
          </button>
        </div>
      </Show>
    </section>
  );
}
