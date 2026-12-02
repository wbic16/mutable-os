import { drawerInteraction } from '../semantic-drawers/interaction';
import { openDrawerForPage, pageDrawer } from '../../rendering/page-drawer-state';
import { pageForNode } from '../../runtime/minimap';
import { batch, createSignal, type Signal } from 'solid-js';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import type { BlockNode } from '../../block-tree/types';
import type { BlockMenuItem } from '../../runtime/block-menu-types';
import { attach, documentOf, ghostAnchors, restore } from './commands';
import { ghostMetadata } from './model';

const visibility = new WeakMap<ReactiveEditor, Map<string, Signal<boolean>>>();
export type GhostStatus = 'Anchored' | 'Detached' | 'Nested';

function session(visible: Signal<boolean>) {
  return {
    visible,
    standalone: createSignal<BlockNode>(),
    query: createSignal(''),
    filter: createSignal<'All' | GhostStatus>('All'),
    selected: createSignal<string | undefined>(undefined, { equals: false }),
    caret: undefined as { key: string; index: number; revision: number } | undefined,
    insertion: createSignal<{ key: string; action: 'attach' | 'restore' }>(),
  };
}
const sessions = new WeakMap<BlockNode, ReturnType<typeof session>>();
export function ghostSession(editor: ReactiveEditor, doc: BlockNode) {
  let state = sessions.get(doc);
  if (!state) {
    let documents = visibility.get(editor);
    if (!documents) visibility.set(editor, documents = new Map());
    let visible = documents.get(doc.contentKey);
    if (!visible) documents.set(doc.contentKey, visible = createSignal(true));
    sessions.set(doc, state = session(visible));
  }
  return state;
}
export function rememberGhostCaret(editor: ReactiveEditor, doc: BlockNode, key = editor.focus.state.focusedKey) {
  const state = ghostSession(editor, doc);
  const node = key && editor.node(key);
  if (!node || node.viewType !== 'standoff-editor-block' || ghostMetadata(node.payload)
      || documentOf(editor, node)?.key !== doc.key) return;
  const primarySet = editor.selections.sets[node.key];
  const primary = primarySet?.items.find(item => item.id === primarySet.primaryId);
  const selection = editor.mounts.get(node.key)?.captureInlineSelection?.() ??
    (primary && { anchor: primary.anchor.boundary.index, head: primary.head.boundary.index }) ??
    editor.mounts.inlineSelection(node.key);
  const record = editor.repository.readState().contents[node.contentKey];
  if (!selection && state.caret?.key === node.key && state.caret.revision === record.inlineRevision) return;
  state.caret = selection && selection.anchor === selection.head && !editor.crossText.range() && editor.canEditText(node.key)
    ? { key: node.key, index: selection.head, revision: record.inlineRevision } : undefined;
}
// Only flows containing an anchor for the hovered passage need to update.
const highlights = new WeakMap<BlockNode, Signal<string | undefined>>();
export function highlightedGhost(source: BlockNode) {
  let value = highlights.get(source);
  if (!value) highlights.set(source, value = createSignal<string>());
  return value;
}

export function viewGhost(editor: ReactiveEditor, doc: BlockNode, key: string, source?: BlockNode, relationship?: string) {
  const state = ghostSession(editor, doc);
  rememberGhostCaret(editor, doc);
  const overlay = pageDrawer(doc)[0]();
  const localSource = source && documentOf(editor, source) === doc ? source : undefined;
  const sourcePage = localSource && pageForNode(editor, localSource.key);
  const node = editor.node(key);
  let page = sourcePage ? editor.node(sourcePage) : undefined;
  if (!page && (!source || localSource)) page = overlay?.page;
  if (!page && node) {
    for (const anchor of ghostAnchors(editor, doc, String(node.payload.id))) {
      const owner = pageForNode(editor, anchor.node.key);
      if (owner) { page = editor.node(owner); break; }
    }
  }
  const semantic = editor.features.semanticDrawers ? drawerInteraction(doc,'ghosts') : undefined;
  batch(() => {
    semantic?.expanded[1](true);
    const owner = page ?? doc;
    const opened = openDrawerForPage(editor, owner, 'ghosts');
    state.standalone[1](opened ? undefined : owner);
    state.query[1]('');
    state.filter[1]('All');
    state.selected[1](key);
    editor.focus.request(key, {reveal:true, reason:'view-ghost'});
  });
  queueMicrotask(() => {
    if (editor.focus.state.focusedKey === key && node) semantic?.pulse(String(node.payload.id),'entry',relationship);
    if (editor.focus.state.focusedKey === key)
      editor.mounts.get(key)?.root.closest('.ghost-card')?.scrollIntoView?.({block: 'nearest'});
  });
}

export function ghostActions(
  editor: ReactiveEditor,
  key: string,
  selection?: { anchor: number; head: number },
): BlockMenuItem[] {
  if (!editor.features.ghostBlocks || !selection || editor.crossText.range()) return [];
  const node = editor.node(key),
    doc = node && documentOf(editor, node);
  if (!node || !doc || ghostMetadata(node.payload) || !editor.canEditText(key)) return [];
  const revision = editor.repository.readState().contents[node.contentKey].revision;
  if (selection.anchor !== selection.head)
    return [
      {
        label: 'Unwrite',
        restoreFocus: false,
        run: () => {
          editor.commandRegistry.execute('ghost.unwrite', {
            targetKey: key,
            args: { ...selection, revision },
          });
        },
      },
    ];
  const state = ghostSession(editor, doc),
    pending = state.insertion[0]();
  if (!pending) return [];
  const drawer = pageDrawer(doc)[0]();
  if (drawer?.kind === 'ghosts' && drawer.page !== doc && pageForNode(editor, key) !== drawer.page.key) return [];
  return [
    {
      label: pending.action === 'attach' ? 'Reattach Ghost here' : 'Restore Ghost here',
      run: () => {
        if (editor.repository.readState().contents[node.contentKey]?.revision !== revision)
          throw Error('Choose the insertion point again.');
        (pending.action === 'attach' ? attach : restore)(editor, pending.key, key, selection.head);
        state.insertion[1](undefined);
      },
    },
  ];
}
