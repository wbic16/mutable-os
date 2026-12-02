import { createStore } from 'solid-js/store';
import { canCreateFirstPage } from '../../runtime/document-pages';
import { presentationEligible } from '../../runtime/presentation-eligibility';
import type { BlockNode } from '../../block-tree/types';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import { edges, edgeTitles, isPage, isSpaceOwner, spaceSlot, type LiminalEdge } from './model';
import type { NoteChoice } from './navigator';
import type { NoteOccurrence } from './anchors';
import { addFirstPageNote, type NoteSelection } from './commands';

export interface LiminalHost {
  owner: BlockNode;
  title(edge: LiminalEdge): string;
  count(edge: LiminalEdge): number;
  shown(edge: LiminalEdge): boolean;
  closeAll(): void;
  isOpen(edge: LiminalEdge): boolean;
  reveal(edge: LiminalEdge, noteId?: string, referent?: NoteOccurrence): void;
  ordinal(id: string): { edge: LiminalEdge; number: number; label: string } | undefined;
  passage(note: string, source: string, segment: string): NoteOccurrence | undefined;
  choices(): NoteChoice[];
  associate(choice: NoteChoice, selection: readonly NoteSelection[]): void;
  pick(selection: readonly NoteSelection[], owners: LiminalHost[]): void;
  add(edge: LiminalEdge, selection: readonly NoteSelection[]): void;
}

// A retained text occurrence can acquire its first Page during a structural
// edit. Subscribe markers to registration of that Page as well as its ancestry.
type HostRegistry = ReturnType<typeof createStore<Record<string, (() => LiminalHost) | undefined>>>;
const registries = new WeakMap<ReactiveEditor, HostRegistry>();
function hostRegistry(editor: ReactiveEditor) {
  let registry = registries.get(editor);
  if (!registry) registries.set(editor, registry = createStore<Record<string, (() => LiminalHost) | undefined>>({}));
  return registry;
}
export function hostFor(editor: ReactiveEditor, key: string) {
  return hostRegistry(editor)[0][key]?.();
}
export function registerHost(editor: ReactiveEditor, host: LiminalHost) {
  const [, setHost] = hostRegistry(editor);
  setHost(host.owner.key, () => () => host);
  return () => { if (hostFor(editor, host.owner.key) === host) setHost(host.owner.key, undefined); };
}

function principalOwner(editor: ReactiveEditor, key: string) {
  let node = editor.node(key);
  const view = node && editor.projections.get(node.viewId);
  while (node && !isSpaceOwner(node.viewType)) {
    const parent = view?.parentOf(node.key);
    if (parent && spaceEdgeForChild(parent, node.key)) return;
    // Only the Document's ordinary children become children of its first Page.
    if (parent?.viewType === 'document-block' && !parent.children.includes(node.key)) return;
    node = parent;
  }
  return node;
}

export function sourceHosts(editor: ReactiveEditor, key: string) {
  const owner = principalOwner(editor, key);
  const host = owner && isPage(owner.viewType) && hostFor(editor, owner.key);
  return host ? [host] : [];
}

export function noteTargets(editor: ReactiveEditor, key: string, selection?: {anchor: number; head: number}) {
  if (!editor.features.liminalSpaces || editor.mounts.get(key)?.composing) return;
  const set = editor.selections.sets[key];
  let cross = editor.crossText.segments[key] ? editor.crossText.range() : undefined;
  if (!cross && !(set?.items.length > 1)) {
    const native = editor.mounts.get(key)?.root.ownerDocument.getSelection();
    const endpoint = (node: Node | null, offset: number) => {
      const mount = editor.mounts.resolveElement(node instanceof Element ? node : node?.parentElement ?? null);
      const at = node && mount?.handle.inlinePoint?.(node, offset);
      return mount && typeof at === 'number' ? editor.crossText.position(mount.nodeKey, at) : undefined;
    };
    if (native && !native.isCollapsed && native.anchorNode?.parentElement !== native.focusNode?.parentElement) {
      const anchor = endpoint(native.anchorNode, native.anchorOffset), head = endpoint(native.focusNode, native.focusOffset);
      if (anchor && head && anchor.occurrenceKey !== head.occurrenceKey && [anchor.occurrenceKey,head.occurrenceKey].includes(key)) {
        cross = {anchor, head, viewId:editor.node(key)!.viewId};
      }
    }
  }
  let segments: {key: string; anchor: number; head: number}[];
  if (cross) {
    try {
      segments = editor.crossText.resolve(cross.anchor, cross.head)
        .map(s => ({key: s.nodeKey, anchor: s.start, head: s.end}));
    } catch { return; }
  } else if (set?.items.length > 1) {
    segments = set.items.map(item => ({key, anchor: item.anchor.boundary.index, head: item.head.boundary.index}));
  } else segments = selection ? [{key, ...selection}] : [];
  if (!segments.length) return;
  const passageId = cross ? crypto.randomUUID() : undefined;
  const captured = segments.map(s => ({...s, passageId, revision: editor.repository.readState().contents[editor.node(s.key)!.contentKey].revision}));
  const keys = [...new Set(segments.map(segment => segment.key))];
  const owner = principalOwner(editor, key);
  if (!owner || !keys.every(k => presentationEligible(editor, k) && (k === key || principalOwner(editor, k)?.key === owner.key))) return;
  if (isPage(owner.viewType)) {
    const host = hostFor(editor, owner.key);
    if (host) return {owner, captured, title: host.title, add: (edge: LiminalEdge) => host.add(edge, captured), associate: () => host.pick(captured, [host])};
    return;
  }
  if (!canCreateFirstPage(editor, owner)) return;
  return {owner, captured, title: (edge: LiminalEdge) => edgeTitles[edge], add: (edge: LiminalEdge) => {
    const {page, id} = addFirstPageNote(editor, owner, edge, captured);
    editor.crossText.clear();
    queueMicrotask(() => {
      const pageNode = editor.nodeForPlacementInView(page, owner.viewId);
      if (pageNode) hostFor(editor, pageNode.key)?.reveal(edge, id);
    });
  }};
}

export function noteActions(editor: ReactiveEditor, key: string, selection?: {anchor: number; head: number}) {
  const targets = noteTargets(editor, key, selection);
  if (!targets) return [];
  const children = edges.map(edge => ({label: targets.title(edge), restoreFocus: false, run: () => targets.add(edge)}));
  if (targets.associate) children.push({label: 'Associate with existing note…', restoreFocus: false, run: targets.associate});
  return [{label: 'Add note to page', children}];
}

export function revealSpaceChild(editor: ReactiveEditor, parent: BlockNode, child: string) {
  const host = hostFor(editor, parent.key);
  if (!host) return;
  const edge = spaceEdgeForChild(parent, child);
  if (edge) host.reveal(edge);
}

export function spaceEdgeForChild(parent: BlockNode, key: string) {
  if (!isSpaceOwner(parent.viewType)) return;
  return edges.find(edge => parent.ownedRelations[spaceSlot(edge)] === key);
}

export function foldedSpace(editor: ReactiveEditor, parent: BlockNode, key: string) {
  const edge = spaceEdgeForChild(parent, key);
  return edge && (parent.viewType === 'document-block' || hostFor(editor, parent.key)?.isOpen(edge) === false);
}
