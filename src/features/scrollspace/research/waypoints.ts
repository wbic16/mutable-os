import type { ReactiveEditor } from '../../../reactive-editor/editor';
import type { BlockMenuItem } from '../../../runtime/block-menu-types';
import { nativeDocumentSession } from '../../../persistence/native-session';
import { portalBlockChoices, resolvePortalBlock } from '../../portals/model';
import { passageDefinition } from '../../portals/bounded';
import { captureTextEndpoint, confirmEndpoint, type Capture } from '../tether-context';
import { locateNote } from '../note-context';
import type { LogicalTarget } from '../tethers';
import type { Waypoint } from './model';
export type Action =
  | 'Create Waypoint'
  | 'Add Waypoint to Trail'
  | 'Start Trail Here'
  | 'Relink Waypoint Here';
type Handler = {
  invoke(action: Action, capture: Capture, root: string, title: string, inScroll?: boolean): void;
  browse(doc: string, inScroll: boolean): void;
  relinking(): boolean;
};
export const researchContexts = new WeakMap<ReactiveEditor, Handler>();
export function waypointMenu(
  e: ReactiveEditor,
  key: string,
  selection?: { anchor: number; head: number },
): BlockMenuItem[] {
  const host = researchContexts.get(e),
    se = e.documentSessions?.forNode(key);
  if (!host || !se || e.crossText.range() || (e.selections.sets[key]?.items.length ?? 0) > 1) return [];
  const c = captureTextEndpoint(e, key, selection);
  if (!c) return [];
  const title = () => {
    const text = e.mounts.get(key)?.captureText?.() ?? '';
    return (
      (c.selection ? Array.from(text).slice(c.selection.start, c.selection.end).join('') : text)
        .trim()
        .slice(0, 96) || 'Waypoint'
    );
  };
  const actions: Action[] = ['Create Waypoint', 'Add Waypoint to Trail', 'Start Trail Here'];
  if (host.relinking()) actions.push('Relink Waypoint Here');
  const inScroll = se.host.port?.kind === 'scrollspace';
  return [
    ...actions.map((label) => ({
      label,
      restoreFocus: false,
      run: () => host.invoke(label, c, se.projection.rootPlacementKey, title(), inScroll),
    })),
    {
      label: 'Open research trails',
      restoreFocus: false,
      run: () => host.browse(se.sourceDocumentId!, inScroll),
    },
  ];
}
function metadata(e: ReactiveEditor, pk: string) {
  const state = e.repository.readState();
  return (state.contents[state.placements[pk].contentKey].payload.metadata ?? {}) as {
    researchWaypoints?: string[];
  };
}
export function mark(e: ReactiveEditor, c: Capture, root: string, id: string): LogicalTarget {
  const writable =
    c.endpoint.binding === 'logical' &&
    !nativeDocumentSession(e).sourceReadOnly(c.endpoint.target.documentId);
  const ep = confirmEndpoint(e, c, root, writable, id);
  if (ep.binding !== 'logical') throw Error('Choose a source location.');
  let t = ep.target;
  if (t.kind === 'passage') return t;
  if (t.kind === 'block' && t.noteId) t = { kind: 'note', documentId: t.documentId, noteId: t.noteId };
  const pk = targetPlacement(e, root, t);
  if (!pk) throw Error('Target deleted or ambiguous.');
  if (!writable) throw Error('A writable source is required to add a local marker.');
  const meta = metadata(e, pk);
  e.commands.setPayloadField(pk, 'metadata', {
    ...meta,
    researchWaypoints: [...new Set([...(meta.researchWaypoints ?? []), id])],
  });
  return t;
}
export function targetPlacement(e: ReactiveEditor, root: string, t: LogicalTarget) {
  const state = e.repository.readState(),
    doc = state.placements[root];
  if (!doc) return;
  if (t.kind === 'resource') return root;
  if (t.kind === 'note') return locateNote(state, root, t.noteId)?.placement;
  return resolvePortalBlock(portalBlockChoices(state, doc.contentKey, true), t);
}
export function resolveWaypoint(
  e: ReactiveEditor,
  root: string,
  w: Waypoint,
): { status: string; pk?: string; range?: { start: number; end: number } } {
  if (w.retired) return { status: 'Retired Waypoint' };
  const t = w.target,
    st = e.repository.readState(),
    doc = st.placements[root];
  if (!doc) return { status: 'Unavailable source' };
  if (t.kind === 'passage') {
    const rows = portalBlockChoices(st, doc.contentKey, true),
      hint = resolvePortalBlock(rows, t);
    if (passageDefinition(e, doc.contentKey, t.anchorId)) {
      let found;
      for (const row of rows) {
        const key = st.placements[row.placement].contentKey;
        const props = e.repository.residentAnnotations(key) ?? st.contents[key].payload.standoffProperties;
        for (const p of Array.isArray(props) ? props : []) {
          if (
            p.type !== 'portal/passage' ||
            p.annotationId !== t.anchorId ||
            p.isDeleted ||
            p.externalDefinition
          )
            continue;
          if (found) return { status: 'Deleted or ambiguous target' };
          found = {
            status: p.metadata?.researchWaypoints?.includes(w.id)
              ? 'Available target'
              : 'Missing local marker',
            pk: row.placement,
            range: { start: p.start, end: p.end + 1 },
          };
        }
      }
      if (found) return found;
    }
    return { status: hint ? 'Missing local marker' : 'Deleted or ambiguous target', pk: hint };
  }
  const pk = targetPlacement(e, root, t);
  return !pk
    ? { status: 'Deleted or ambiguous target' }
    : {
        pk,
        status: metadata(e, pk).researchWaypoints?.includes(w.id)
          ? 'Available target'
          : 'Missing local marker',
      };
}
