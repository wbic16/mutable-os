import { graphemeBoundaries } from '../../input/graphemes';
import { unwrap } from 'solid-js/store';
import { linkedRegistry } from '../../block-tree/linked-annotations';
import { contentUnits } from '../../block-tree/inline-sequence';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import type { TextRangeSnapshot } from '../../runtime/text-ranges';
import { resolvePortalBlock, type PortalTarget, type portalBlockChoices } from './model';

const anchorType = 'portal/passage';
type Rows = ReturnType<typeof portalBlockChoices>;
const readUnits = (editor: ReactiveEditor, pk: string) => {
  const state = editor.repository.state,
    row = state.contents[state.placements[pk].contentKey];
  void row.revision;
  const units = [];
  for (const unit of contentUnits(state, row)) {
    if (unit.kind !== 'text') return;
    units.push(unit.text);
  }
  return units;
};
function properties(editor: ReactiveEditor, pk: string) {
  const row = editor.repository.state.contents[editor.repository.state.placements[pk].contentKey];
  void row.revision;
  return (row.payload.standoffProperties ?? []) as {
    id?: string;
    annotationId?: string;
    externalDefinition?: unknown;
    type: string;
    start: number;
    end: number;
    isDeleted?: boolean;
  }[];
}
function checkGraphemes(units: string[], start: number, end: number) {
  const text = units.join('');
  // Without Unicode segmentation, only ASCII or a complete paragraph has
  // independently verifiable endpoints.
  if (typeof Intl.Segmenter !== 'function' && /[^\x00-\x7F]/u.test(text))
    return start === 0 && end === units.length;
  const boundaries = graphemeBoundaries(text);
  return boundaries.includes(start) && boundaries.includes(end);
}
export function createBoundedTarget(
  editor: ReactiveEditor,
  rows: Rows,
  target: PortalTarget,
  ranges: readonly TextRangeSnapshot[],
  writable: boolean,
): PortalTarget {
  editor.textRanges.validate(ranges, 'cell');
  const selected = ranges.map((r) => rows.find((row) => row.placement === r.placementKey));
  if (selected.some((row) => !row)) throw Error('Select owned text in one source Document.');
  const first = selected[0]!;
  const base = { ...target, blockId: first.id, placementId: first.placementId };
  if (ranges.length > 1) {
    const state = editor.repository.state,
      location = editor.repository.locationOf(first.placement);
    const parent = location && state.contents[location.ownerContentKey];
    if (
      !location ||
      location.slot.kind !== 'children' ||
      !parent ||
      !parent.payload.id ||
      ranges.length > 64 ||
      selected.some(
        (row, i) =>
          !row!.placementId ||
          parent.children[(location.index ?? -1) + i] !== row!.placement ||
          !readUnits(editor, row!.placement),
      )
    )
      throw Error(
        'Select an adjacent sequence of supported text siblings with durable placement identities.',
      );
    return {
      ...base,
      scope: {
        kind: 'section',
        parentBlockId: String(parent.payload.id),
        members: selected.map((row) => row!.placementId!),
      },
    };
  }
  const { start, end, nodeKey } = ranges[0];
  const session = editor.documentSessions?.forNode(nodeKey),
    root = session?.projection.node(session.rootKey);
  return durablePassage(
    editor,
    first.placement,
    root?.viewType === 'document-block' ? root.placementKey : undefined,
    base,
    start,
    end,
    writable,
  );
}

/** Source-owned passage addresses can also be used by Space-owned Tethers. */
export function durablePassage(
  editor: ReactiveEditor,
  placement: string,
  documentPlacement: string | undefined,
  base: PortalTarget,
  start: number,
  end: number,
  writable: boolean,
  waypointId?: string,
): PortalTarget {
  const units = readUnits(editor, placement);
  if (!units || start < 0 || end <= start || end > units.length || !checkGraphemes(units, start, end))
    throw Error('Select whole text graphemes in a supported paragraph.');
  const props = properties(editor, placement);
  const owner = editor.repository.findDocumentResource(base.documentId);
  if (!owner) throw Error('Source Document unavailable.');
  let anchorId = props.find(
    (p) =>
      p.type === anchorType &&
      !p.isDeleted &&
      !p.externalDefinition &&
      p.start === start &&
      p.end === end - 1 &&
      p.annotationId &&
      passageDefinition(editor, owner.key, p.annotationId),
  )?.annotationId;
  if (waypointId && !writable) throw Error('A writable source is required for a local Waypoint marker.');
  if (anchorId && waypointId) {
    const next = structuredClone(unwrap(props)).map((p) => {
      if (p.annotationId !== anchorId || p.isDeleted) return p;
      const metadata = (p as { metadata?: { researchWaypoints?: string[] } }).metadata ?? {};
      return {
        ...p,
        metadata: {
          ...metadata,
          researchWaypoints: [...new Set([...(metadata.researchWaypoints ?? []), waypointId])],
        },
      };
    });
    editor.commands.setPayloadField(placement, 'standoffProperties', next);
  }
  if (!anchorId) {
    if (!writable)
      throw Error(
        'This read-only source has no durable anchor for the selected passage. Choose its block or surface.',
      );
    if (
      !documentPlacement ||
      editor.repository.readState().placements[documentPlacement]?.contentKey !== owner.key
    )
      throw Error('Open the selection in its source Document.');
    anchorId = crypto.randomUUID();
    const next = [
      ...structuredClone(unwrap(props)),
      {
        id: crypto.randomUUID(),
        type: anchorType,
        annotationId: anchorId,
        start,
        end: end - 1,
        ...(waypointId ? { metadata: { researchWaypoints: [waypointId] } } : {}),
      },
    ];
    const definitions = {
      ...structuredClone(unwrap(owner.payload.linkedAnnotations ?? {})),
      [anchorId]: { id: anchorId, type: anchorType },
    };
    editor.commands.structuralTransaction('Anchor passage', () => {
      editor.commands.setPayloadField(documentPlacement, 'linkedAnnotations', definitions);
      editor.commands.setPayloadField(placement, 'standoffProperties', next);
    });
  }
  return {
    ...base,
    scope: { kind: 'passage', anchorId, excerpt: units.slice(start, end).join('').slice(0, 256) },
  };
}

export function passageDefinition(editor: ReactiveEditor, ownerKey: string, anchorId: string) {
  const definition = linkedRegistry(editor.repository.state, ownerKey)[anchorId];
  return definition?.type === anchorType && !definition.isDeleted;
}

/** The block selector is a location hint for durable passages. A unique
 * source-owned segment can move intact to another supported paragraph. */
export function portalStart(editor: ReactiveEditor, rows: Rows, target: PortalTarget) {
  const scope = target.scope;
  if (scope?.kind !== 'passage') return resolvePortalBlock(rows, target);
  const owner = editor.repository.findDocumentResource(target.documentId);
  if (!owner || !passageDefinition(editor, owner.key, scope.anchorId)) return;
  let placement: string | undefined;
  for (const row of rows) {
    for (const property of properties(editor, row.placement)) {
      if (
        property.isDeleted ||
        property.externalDefinition ||
        property.type !== anchorType ||
        property.annotationId !== scope.anchorId
      )
        continue;
      if (placement) return;
      placement = row.placement;
    }
  }
  return placement ?? resolvePortalBlock(rows, target);
}

/** Recompute membership on structural changes. Only the returned paragraphs
 * participate in live text reads. A split anchor requires explicit recovery. */
export function boundedMembers(
  editor: ReactiveEditor,
  rows: Rows,
  target: PortalTarget,
  pk: string,
): string[] | undefined {
  const scope = target.scope;
  if (!scope) return;
  if (scope.kind === 'passage') return [pk];
  const state = editor.repository.readState(),
    location = editor.repository.locationOf(pk);
  if (location?.slot.kind !== 'children') return;
  const parent = state.contents[location.ownerContentKey];
  if (parent?.payload.id !== scope.parentBlockId) return;
  const byId = new Map(rows.map((r) => [r.placementId, r.placement]));
  const start = parent.children.indexOf(pk),
    end = parent.children.indexOf(byId.get(scope.members.at(-1)!) ?? '');
  if (start < 0 || end < start || end - start >= 64) return;
  const slice = parent.children.slice(start, end + 1),
    allowed = new Set(rows.map((r) => r.placement));
  if (!slice.every((k) => allowed.has(k))) return;
  let previous = -1;
  for (const id of scope.members) {
    const index = slice.indexOf(byId.get(id) ?? '');
    if (index <= previous) return;
    previous = index;
  }
  return slice;
}
export function boundedText(editor: ReactiveEditor, pk: string, target: PortalTarget) {
  const units = readUnits(editor, pk);
  if (!units) return;
  const props = properties(editor, pk),
    scope = target.scope;
  let start = 0,
    end = units.length;
  if (scope?.kind === 'passage') {
    const matches = props.filter(
      (p) => !p.isDeleted && p.type === anchorType && p.annotationId === scope.anchorId,
    );
    if (matches.length !== 1) return;
    start = matches[0].start;
    end = matches[0].end + 1;
    if (start < 0 || end <= start || end > units.length || !checkGraphemes(units, start, end)) return;
  }
  const styles = props.filter(
    (p) =>
      !p.isDeleted &&
      ['style/bold', 'style/italics', 'style/italic', 'style/underline'].includes(p.type) &&
      p.start < end &&
      p.end >= start,
  );
  const edges = [
    ...new Set([start, end, ...styles.flatMap((p) => [Math.max(start, p.start), Math.min(end, p.end + 1)])]),
  ].sort((a, b) => a - b);
  const runs = edges.slice(0, -1).map((at, i) => ({
    text: units.slice(at, edges[i + 1]).join(''),
    styles: styles.filter((p) => p.start <= at && p.end >= at).map((p) => p.type),
  }));
  return { start, end, runs };
}
