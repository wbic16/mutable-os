import { DrawerIcon } from '../semantic-drawers/icon';
import { drawerInteraction } from '../semantic-drawers/interaction';
import { indexedResourceLookup, resourceOwner } from '../../block-tree/resource-identity';
import { For, Show, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import type { BlockNode, JsonObject } from '../../block-tree/types';
import { useReactiveView } from '../../reactive-editor/context';
import { GhostMark, RetirementDate, retirementDate, preview } from './inscription';
import { flowCellAt, retainInlineMarkers } from '../../rendering/character-address';
import { deleteGhost, detach, documentOf, ghostEntries } from './commands';
import { ghostMetadata, isGhostAnchor } from './model';
import { ghostSession, highlightedGhost, viewGhost } from './presentation';
import { ActionMenu } from './action-menu';
import './view.css';

export function GhostMarkers(props: {
  source: BlockNode;
  flow: HTMLElement;
  annotations: readonly JsonObject[];
  presented: (i: number) => number;
}) {
  const { editor } = useReactiveView(),
    doc = documentOf(editor, props.source);
  if (!doc) return null;
  const state = ghostSession(editor, doc),
    buttons = new Map<string, HTMLButtonElement>();
  const [active, setActive] = createSignal<string>(),
    [error, setError] = createSignal('');
  const groups = createMemo(() => {
    const list = new Map<number, JsonObject[]>();
    if (state.visible[0]())
      for (const p of props.annotations)
        if (isGhostAnchor(p)) {
          const index = props.presented(Number(p.start));
          const group = list.get(index) ?? [];
          group.push(p);
          list.set(index, group);
        }
    return [...list].map(([index, items]) => ({ index, items, key: String(items[0].id) }));
  });
  const resolve = (p: JsonObject) => {
    // Transcluded paragraphs can be displayed in another Document. Resolve
    // their canonical registry only when the reader inspects the marker.
    const local = ghostEntries(editor,doc).find(n=>n.payload.id===p.value);
    if (local) return local;
    const repo = editor.repository;
    const owner = resourceOwner(repo.readState(), props.source.contentKey, indexedResourceLookup(repo));
    if (!owner || owner.key===doc.contentKey) return;
    for (const view of editor.projections.values()) {
      for (const sourceDoc of view.nodesForContent(owner.key)) {
        const ghost = ghostEntries(editor,sourceDoc).find(n=>n.payload.id===p.value);
        if (ghost) return ghost;
      }
    }
  };
  const semantic = editor.features.semanticDrawers ? drawerInteraction(doc,'ghosts') : undefined;
  const release = retainInlineMarkers(props.flow);
  createEffect(() => {
    const retained = new Set<string>();
    for (const { index, items, key } of groups()) {
      retained.add(key);
      let button = buttons.get(key);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.contentEditable = 'false';
        button.className = 'ghost-marker';
        const glyph = document.createElement('span');
        glyph.className = 'ghost-marker-glyph';
        glyph.setAttribute('aria-hidden','true');
        button.append(glyph);
        button.dataset.inlineMarker = '';
        button.onpointerdown = (e) => e.stopPropagation();
        button.onkeydown = (e) => {
          if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault();
            e.stopPropagation();
            setActive(key);
          } else if ([' ', 'Enter'].includes(e.key)) {
            e.preventDefault();
            e.stopPropagation();
            button!.click();
          }
        };
        button.oncontextmenu = e => {
          e.preventDefault();
          e.stopPropagation();
          setError('');
          setActive(key);
        };
        buttons.set(key, button);
      }
      semantic?.register(button,'anchor',items.map(p=>({resource:String(p.value),relationship:String(p.id)})));
      const label = `Retired text · ${items.length} Ghost Block${items.length === 1 ? '' : 's'}`;
      button.setAttribute('aria-label', label);
      button.onpointerenter = button.onfocus = () => {
        const n = resolve(items[0]);
        const date = n && retirementDate(ghostMetadata(n.payload)!.retiredAt);
        button!.title = [label, n && preview(editor, n), date && 'Retired ' + date, 'Click to inspect Ghost Block'].filter(Boolean).join('\n');
      };
      button.onclick = (e) => {
        e.stopPropagation();
        const node = resolve(items[0]);
        if (node) viewGhost(editor, documentOf(editor, node)!, node.key, props.source, String(items[0].id));
        setError('');
        setActive(node ? undefined : key);
      };
      button.setAttribute('aria-expanded', String(active() === key));
      const next = flowCellAt(props.flow, index) ?? null;
      if (button.parentNode !== props.flow || button.nextElementSibling !== next)
        props.flow.insertBefore(button, next);
    }
    for (const [key, button] of buttons)
      if (!retained.has(key)) {
        semantic?.remove(button); button.remove();
        buttons.delete(key);
      }
  });
  const highlighted = highlightedGhost(props.source)[0];
  createEffect(() => {
    const id = highlighted();
    for (const group of groups()) {
      buttons.get(group.key)?.toggleAttribute('data-ghost-highlighted', !!id && group.items.some(p => p.value === id));
    }
  });
  onCleanup(() => {
    for (const button of buttons.values()) { semantic?.remove(button); button.remove(); }
    release();
  });
  return (
    <Show when={groups().find((g) => g.key === active())}>
      {(group) => (
        <aside
          ref={el => queueMicrotask(() => { if (el.isConnected) el.querySelector('button')?.focus({ preventScroll: true }); })}
          class="ghost-popover"
          aria-label="Ghost Anchor actions"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              buttons.get(group().key)?.focus();
              setActive(undefined);
            }
          }}
        >
          <For each={group().items}>
            {(p) => (
              <Show when={resolve(p)} keyed fallback={<p>Open the source Document to inspect this Ghost Block.</p>}>
                {(node) => (
                  <div>
                    <div class="ghost-meta"><GhostMark/><RetirementDate value={ghostMetadata(node.payload)!.retiredAt}/></div>
                    <div class="ghost-popover-actions"><button type="button" onClick={() => {
                      viewGhost(editor, documentOf(editor, node)!, node.key, props.source, String(p.id));
                      setActive(undefined);
                    }}><Show when={editor.features.semanticDrawers}><DrawerIcon/> </Show>View Ghost Block<Show when={group().items.length > 1}> · {preview(editor, node, 32)}</Show></button>
                    <ActionMenu label="Ghost Block actions" trigger={<span aria-hidden="true">⋯</span>}>
                      <button type="button" onClick={() => {
                        try { detach(editor, props.source.key, String(p.id)); editor.focus.request(props.source.key); }
                        catch (e) { setError((e as Error).message); }
                      }}>Detach anchor</button>
                      <button type="button" class="ghost-danger" onClick={() => {
                        try {
                          deleteGhost(editor, node.key, msg => window.confirm(msg));
                          if (ghostMetadata(node.payload)?.deletedAt) editor.focus.request(props.source.key);
                        }
                        catch (e) { setError((e as Error).message); }
                      }}>Delete Ghost Block…</button>
                    </ActionMenu></div>
                  </div>
                )}
              </Show>
            )}
          </For>
          <footer><button type="button"
            onClick={() => {
              buttons.get(group().key)?.focus();
              setActive(undefined);
            }}
          >
            Close
          </button></footer>
          <span role="status">{error()}</span>
        </aside>
      )}
    </Show>
  );
}
