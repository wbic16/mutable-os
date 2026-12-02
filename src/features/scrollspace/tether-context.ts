import type { ReactiveEditor } from '../../reactive-editor/editor';
import type { BlockMenuItem } from '../../runtime/block-menu-types';
import type { TetherEndpoint, LogicalTarget } from './tethers';
import { portalBlockChoices, resolvePortalBlock } from '../portals/model';
import { isNote } from '../liminal/model';
import { durablePassage } from '../portals/bounded';
export interface Capture {
  endpoint: TetherEndpoint;
  selection?: { placement: string; content: string; revision: number; start: number; end: number };
}
type Desk = { choose(c: Capture): void; connecting(): boolean };
const hosts = new WeakMap<ReactiveEditor, Map<string, Desk>>();
export function registerTetherDesk(e: ReactiveEditor, id: string, desk: Desk) {
  let map = hosts.get(e);
  if (!map) hosts.set(e, (map = new Map()));
  map.set(id, desk);
  return () => map.delete(id);
}
export function captureTextEndpoint(
  e: ReactiveEditor,
  key: string,
  selection?: { anchor: number; head: number },
): Capture | undefined {
  const session = e.documentSessions?.forNode(key),
    n = e.node(key);
  if (
    !session?.sourceDocumentId ||
    !n ||
    n.viewType !== 'standoff-editor-block' ||
    e.mounts.get(key)?.composing
  )
    return;
  const state = e.repository.readState(),
    p = state.placements[n.placementKey];
  if (
    !p ||
    p.kind !== 'owned' ||
    p.externalReference ||
    p.resolvedReference ||
    typeof n.payload.id !== 'string'
  )
    return;
  let parent: typeof n | undefined = n;
  while (parent && !isNote(parent.payload)) parent = session.projection.parentOf(parent.key);
  const noteId = parent?.payload.id;
  const target: LogicalTarget = {
    kind: 'block',
    documentId: session.sourceDocumentId,
    blockId: n.payload.id,
    ...(typeof noteId === 'string' ? { noteId } : {}),
    ...(p.placementId ? { placementId: p.placementId } : {}),
  };
  const range =
    selection && selection.anchor !== selection.head
      ? {
          placement: p.key,
          content: p.contentKey,
          revision: state.contents[p.contentKey].inlineRevision,
          start: Math.min(selection.anchor, selection.head),
          end: Math.max(selection.anchor, selection.head),
        }
      : undefined;
  return {
    endpoint: { binding: 'logical', target, preferredOccurrenceId: session.host.slotKey },
    selection: range,
  };
}
export function tetherMenu(
  e: ReactiveEditor,
  key: string,
  selection?: { anchor: number; head: number },
): BlockMenuItem[] {
  if (!e.features.spatialTethers) return [];
  const session = e.documentSessions?.forNode(key),
    desk = session && hosts.get(e)?.get(session.host.ownerKey);
  if (!desk || e.crossText.range() || (e.selections.sets[key]?.items.length ?? 0) > 1) return [];
  const c = captureTextEndpoint(e, key, selection);
  return c
    ? [
        {
          label: desk.connecting() ? 'Connect Tether Here' : 'Create Tether from Here',
          restoreFocus: false,
          run: () => desk.choose(c),
        },
      ]
    : [];
}
export function confirmEndpoint(
  e: ReactiveEditor,
  c: Capture,
  documentPlacement: string | undefined,
  writable: boolean,
  waypointId?: string,
): TetherEndpoint {
  const ep = c.endpoint;
  if (ep.binding !== 'logical' || ep.target.kind === 'resource' || ep.target.kind === 'note') return ep;
  const state = e.repository.readState(),
    doc = documentPlacement && state.placements[documentPlacement],
    t = ep.target;
  if (!doc) throw Error('Source unavailable. Reveal it and retry.');
  const rows = portalBlockChoices(state, doc.contentKey, true),
    key = resolvePortalBlock(rows, t);
  if (!key) throw Error('Block missing or ambiguous. Select the endpoint again.');
  const r = c.selection;
  if (!r) return ep;
  if (
    key !== r.placement ||
    state.placements[key].contentKey !== r.content ||
    state.contents[r.content].inlineRevision !== r.revision
  )
    throw Error('Passage changed. Select the endpoint again.');
  const anchor = durablePassage(e, key, documentPlacement, t, r.start, r.end, writable, waypointId).scope;
  if (anchor?.kind !== 'passage') throw Error('Passage could not be anchored.');
  return { ...ep, target: { ...t, kind: 'passage', anchorId: anchor.anchorId } };
}
