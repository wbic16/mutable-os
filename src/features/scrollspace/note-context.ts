import { graphemeBoundaries } from '../../input/graphemes';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import type { BlockMenuItem } from '../../runtime/block-menu-types';
import type { NoteSelection } from '../liminal/commands';
import { noteTargets } from '../liminal/presentation';
import { edges, isNote, isPage, spaceSlot, type LiminalEdge } from '../liminal/model';
import type { BlockNode, RepositoryState } from '../../block-tree/types';

export interface NoteLocation {
  placement: string;
  owner: string;
  edge: LiminalEdge;
}
/** Only owned Drawer entries of this Document are eligible. Never descend into
 * another Document, an external reference, inline cells, or a Drawer entry. */
export function locateNote(state: RepositoryState, document: string, id: string): NoteLocation | undefined {
  const found: NoteLocation[] = [];
  const seen = new Set<string>();
  function visit(pk: string) {
    const placement = state.placements[pk];
    if (
      !placement ||
      seen.has(pk) ||
      (placement.kind !== 'owned' && !(pk === document && placement.resourceRegistration)) ||
      placement.externalReference ||
      placement.resolvedReference
    )
      return;
    seen.add(pk);
    const row = state.contents[placement.contentKey];
    if (!row || (pk !== document && row.viewType === 'document-block')) return;
    if (pk === document || isPage(row.viewType)) {
      for (const edge of edges) {
        const drawer = state.placements[row.ownedRelations[spaceSlot(edge)]];
        if (!drawer || drawer.kind !== 'owned' || drawer.externalReference || drawer.resolvedReference)
          continue;
        for (const key of state.contents[drawer.contentKey]?.children ?? []) {
          const p = state.placements[key],
            entry = p && state.contents[p.contentKey];
          if (
            p?.kind === 'owned' &&
            !p.externalReference &&
            !p.resolvedReference &&
            entry?.payload.id === id &&
            isNote(entry.payload)
          )
            found.push({ placement: key, owner: pk, edge });
        }
      }
    }
    if (row.viewType !== 'standoff-editor-block') row.children.forEach(visit);
  }
  visit(document);
  return found.length === 1 ? found[0] : undefined;
}

interface Desk {
  accepts(source: string): boolean;
  project(paper: string | undefined, source: string, noteId: string): void;
  attach(paper: string, owner: BlockNode, selection: NoteSelection[]): void;
  relinking(paper: string): boolean;
}
const desks = new WeakMap<ReactiveEditor, Map<string, Desk>>();
export function registerNoteDesk(editor: ReactiveEditor, owner: string, desk: Desk) {
  let map = desks.get(editor);
  if (!map) desks.set(editor, (map = new Map()));
  map.set(owner, desk);
  return () => {
    if (map.get(owner) === desk) map.delete(owner);
  };
}
export function stickyActions(
  editor: ReactiveEditor,
  key: string,
  selection?: { anchor: number; head: number },
): BlockMenuItem[] {
  if (!editor.features.spatialMarginalia || !editor.features.liminalSpaces) return [];
  const s = editor.documentSessions?.forNode(key),
    node = editor.node(key),
    root = s?.projection.node(s.rootKey);
  const source =
    s?.sourceDocumentId ??
    (root?.viewType === 'document-block'
      ? String((root.payload.metadata as { documentId?: string })?.documentId ?? root.payload.id)
      : undefined);
  if (!s || !node || !source || editor.mounts.get(key)?.composing) return [];
  const desksForEditor = desks.get(editor);
  const own = desksForEditor?.get(s.host.ownerKey);
  if (isNote(node.payload)) {
    const candidates = own ? [own] : [...(desksForEditor?.values() ?? [])].filter((d) => d.accepts(source));
    if (candidates.length !== 1) return [];
    return [
      {
        label: 'Show as Sticky Note',
        restoreFocus: false,
        run: () => candidates[0].project(own ? s.host.slotKey : undefined, source, String(node.payload.id)),
      },
    ];
  }
  if (!own || s.host.port?.kind !== 'scrollspace' || !selection || selection.anchor === selection.head)
    return [];
  const targets = noteTargets(editor, key, selection);
  if (!targets) return [];
  return [
    {
      label: own.relinking(s.host.slotKey) ? 'Associate Sticky Note Here' : 'Attach Sticky Note',
      restoreFocus: false,
      run: () => {
        for (const span of targets.captured) {
          const text = editor.mounts.get(span.key)?.captureText?.();
          if (typeof text !== 'string') throw Error('Select a mounted text passage.');
          if (typeof Intl.Segmenter !== 'function' && /[^\x00-\x7f]/u.test(text))
            throw Error('Unicode segmentation is unavailable for this selection.');
          const bounds = graphemeBoundaries(text);
          if (!bounds.includes(span.anchor) || !bounds.includes(span.head))
            throw Error('Select complete graphemes for a sticky note.');
        }
        own.attach(s.host.slotKey, targets.owner, targets.captured);
      },
    },
  ];
}
