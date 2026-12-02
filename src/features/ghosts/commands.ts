import { pageForNode } from '../../runtime/minimap';
import {
  contentLength,
  contentSlice,
  inlineText,
  clipCompactProperties,
} from '../../block-tree/inline-sequence';
import { indexedResourceLookup, resourceOwner } from '../../block-tree/resource-identity';
import { resolveLinkedProperty } from '../../block-tree/linked-annotations';
import type { BlockNode, ContentRecord, JsonObject } from '../../block-tree/types';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import { ghostAnchorType, ghostMetadata, ghostSlot, isGhostAnchor } from './model';

type Selection = { anchor: number; head: number };
const properties = (record: ContentRecord) => (record.payload.standoffProperties ?? []) as JsonObject[];
const point = (value: string, start: number) => ({
  id: crypto.randomUUID(),
  type: ghostAnchorType,
  value,
  start,
  end: start,
  affinity: 'before',
  isZeroWidth: true,
});

function insertAnchor(properties: JsonObject[], value: string, start: number) {
  const next = [...properties];
  const index = next.findIndex((p) => isGhostAnchor(p) && Number(p.start) > start);
  next.splice(index < 0 ? next.length : index, 0, point(value, start));
  return next;
}

export function documentOf(editor: ReactiveEditor, node: BlockNode) {
  const view = editor.projections.get(node.viewId);
  let owner: BlockNode | undefined = node;
  while (owner && owner.viewType !== 'document-block') owner = view?.parentOf(owner.key);
  return owner;
}

export function ghostEntries(editor: ReactiveEditor, doc: BlockNode) {
  const registry = editor.node(doc.ownedRelations[ghostSlot]);
  return (registry?.children ?? []).flatMap((key) => {
    const node = editor.node(key),
      metadata = node && ghostMetadata(node.payload);
    return node && metadata && !metadata.deletedAt ? [node] : [];
  });
}

function activeSource(editor: ReactiveEditor, key: string) {
  const node = editor.node(key),
    doc = node && documentOf(editor, node);
  if (
    !editor.features.ghostBlocks ||
    !node ||
    !doc ||
    node.viewType !== 'standoff-editor-block' ||
    !editor.canEditText(key) ||
    ghostMetadata(node.payload)
  )
    throw Error('Choose an editable text Block in the Document.');
  const repo = editor.repository,
    state = repo.readState();
  if (resourceOwner(state, node.contentKey, indexedResourceLookup(repo))?.key !== doc.contentKey)
    throw Error('Open the source Document to edit its history.');
  return { node, doc, state, record: state.contents[node.contentKey] };
}

export function unwrite(editor: ReactiveEditor, key: string, selection: Selection, revision?: number) {
  const { node, doc, state, record } = activeSource(editor, key);
  const start = Math.min(selection.anchor, selection.head),
    end = Math.max(selection.anchor, selection.head);
  const length = contentLength(record);
  if (
    (revision !== undefined && revision !== record.revision) ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > length ||
    start === end
  )
    throw Error('Select the passage again.');
  const cells = contentSlice(state, record, start, end);
  if (cells.some((cell) => cell.kind !== 'text'))
    throw Error('Unwrite requires a selection of character cells.');
  const pageKey = pageForNode(editor, key), page = pageKey && editor.node(pageKey);
  const sourcePageId = page && documentOf(editor, page)?.key === doc.key ? String(page.payload.id || crypto.randomUUID()) : undefined;
  const sourceBlockId = String(record.payload.id || crypto.randomUUID());
  const sourceDocumentId = String(doc.payload.id || crypto.randomUUID());
  const id = crypto.randomUUID(),
    transferred = new Set<unknown>();
  const inherited = properties(record).flatMap((original, index) => {
    const [slice] = clipCompactProperties([original], start, end, length);
    if (!slice) return [];
    if (isGhostAnchor(original)) {
      transferred.add(original.id);
      return [slice];
    }
    if (slice.type === 'text/superposition')
      throw Error('This selection owns alternative readings. Retire a passage outside that annotation.');
    const resolved = resolveLinkedProperty(
      state,
      original,
      node.contentKey,
      indexedResourceLookup(editor.repository),
    );
    const { annotationId, externalDefinition, ...snapshot } = resolved;
    const clipped = !original.isZeroWidth && (Number(original.start) < start || Number(original.end) >= end);
    return [
      {
        ...snapshot,
        start: slice.start,
        end: slice.end,
        id: crypto.randomUUID(),
        ghostOrigin: {
          sourceBlockId,
          propertyId: original.id ?? null,
          ordinal: index,
          ...(annotationId ? { annotationId } : {}),
          ...(externalDefinition ? { externalDefinition } : {}),
          clipped,
        },
      },
    ];
  });
  if (transferred.size) {
    const targets = new Set(ghostEntries(editor, doc).map((n) => n.payload.id));
    if (inherited.some((p) => isGhostAnchor(p) && !targets.has(p.value)))
      throw Error('An enclosed anchor has no target in this Document.');
  }
  const block = {
    id,
    type: 'standoff-editor-block',
    text: inlineText(cells),
    standoffProperties: inherited,
    metadata: { ghost: { sourceDocumentId, sourceBlockId, ...(sourcePageId ? {sourcePageId} : {}), retiredAt: new Date().toISOString() } },
  };
  const registry = editor.node(doc.ownedRelations[ghostSlot]);
  const retire = () => {
    if (sourcePageId && page && !page.payload.id) editor.commands.setPayloadField(page.key, 'id', sourcePageId);
    if (!record.payload.id) editor.commands.setPayloadField(key, 'id', sourceBlockId);
    if (!doc.payload.id) editor.commands.setPayloadField(doc.key, 'id', sourceDocumentId);
    if (registry)
      editor.commands.insert(block, { kind: 'at', parentKey: registry.key, index: registry.children.length });
    else editor.commands.setRelation(doc.key, ghostSlot, { type: 'container-block', children: [block] });
    editor.commands.replaceInlineRange(key, start, end, '');
    editor.commands.updateGhostProperties(key, (p) =>
      insertAnchor(
        p.filter((a) => !isGhostAnchor(a) || !transferred.has(a.id)),
        id,
        start,
      ),
    );
  };
  // Legacy identity assignment needs the repository's identity validation.
  if (!record.payload.id || !doc.payload.id || (sourcePageId && page && !page.payload.id)) editor.commands.structuralTransaction('Unwrite', retire);
  else editor.commands.boundedStructuralTransaction('Unwrite', retire);
  editor.selections.setPrimary(key, node.contentKey, node.viewId, start);
  editor.focus.request(key, { caret: { start, end: start, direction: 'none' } });
  return id;
}

export function ghostAnchors(editor: ReactiveEditor, doc: BlockNode, id: string) {
  const view = editor.projections.get(doc.viewId)!;
  return Object.entries(view.ghostSources?.entries(id) ?? {}).flatMap(([key, segments]) => {
    const node = view
      .nodesForContent(key)
      .find(
        (n) => documentOf(editor, n)?.contentKey === doc.contentKey && !ghostMetadata(n.payload)?.deletedAt,
      );
    return node ? segments.map((s) => ({ node, id: s.id })) : [];
  });
}

function currentGhost(editor: ReactiveEditor, key: string) {
  const node = editor.node(key),
    doc = node && documentOf(editor, node),
    meta = node && ghostMetadata(node.payload);
  if (
    !editor.features.ghostBlocks ||
    !node ||
    !doc ||
    !meta ||
    meta.deletedAt ||
    editor.projections.get(node.viewId)?.parentOf(key)?.key !== doc.ownedRelations[ghostSlot]
  )
    throw Error('This Ghost Block is no longer available.');
  return { node, doc, id: String(node.payload.id) };
}

export function detach(editor: ReactiveEditor, key: string, anchorId: string) {
  const node = editor.node(key);
  if (!editor.features.ghostBlocks || !node) throw Error('Anchor unavailable.');
  editor.commands.updateGhostProperties(
    key,
    (p) => p.filter((a) => !(a.id === anchorId && isGhostAnchor(a))),
    'Detach Ghost Anchor',
  );
}

export function attach(editor: ReactiveEditor, ghost: string, key: string, at: number) {
  const { doc, id } = currentGhost(editor, ghost),
    source = activeSource(editor, key);
  if (
    source.doc.contentKey !== doc.contentKey ||
    !Number.isInteger(at) ||
    at < 0 ||
    at > contentLength(source.record)
  )
    throw Error('Choose a caret in the same Document.');
  if (ghostAnchors(editor, doc, id).length) throw Error('Detach the existing anchor first.');
  editor.commands.updateGhostProperties(key, (p) => insertAnchor(p, id, at), 'Reattach Ghost Anchor');
}

export function restore(editor: ReactiveEditor, ghost: string, key: string, at: number) {
  const { node, doc, id } = currentGhost(editor, ghost),
    source = activeSource(editor, key);
  if (
    source.doc.contentKey !== doc.contentKey ||
    !Number.isInteger(at) ||
    at < 0 ||
    at > contentLength(source.record)
  )
    throw Error('Choose an insertion point in the same Document.');
  const record = source.state.contents[node.contentKey],
    length = contentLength(record);
  const text = inlineText(contentSlice(source.state, record, 0, length));
  const restored = properties(record)
    .filter((p) => !isGhostAnchor(p) && !p.isDeleted)
    .map((p) => {
      const { ghostOrigin, ...fields } = p;
      const clipped = (ghostOrigin as JsonObject | undefined)?.clipped;
      return {
        ...fields,
        ...(clipped && !String(p.type).startsWith('style/')
          ? { type: 'text/historical-fragment', originalType: p.type }
          : {}),
        id: crypto.randomUUID(),
        start: at + Number(p.start),
        end: at + Number(p.end),
        restoredFrom: { ghostId: id, propertyId: p.id },
      };
    });
  editor.commands.boundedStructuralTransaction('Restore Ghost text', () => {
    editor.commands.replaceInlineRange(key, at, at, text);
    editor.commands.updateGhostProperties(key, (p) => [
      ...p,
      ...restored,
      { id: crypto.randomUUID(), type: 'text/restored-from', value: id, start: at, end: at + length - 1 },
    ]);
  });
}

export function deleteGhost(editor: ReactiveEditor, key: string, confirm: (message: string) => boolean) {
  const { node, doc, id } = currentGhost(editor, key),
    repo = editor.repository;
  const state = repo.readState(),
    revision = state.revision,
    sources: string[] = [];
  // A closed file may still refer to this definition. Keep its identity as a
  // tombstone, and inspect both placed and unplaced sources in loaded resources.
  let incoming = Math.max(0, repo.contentReferenceCount(node.contentKey) - 1),
    anchors = 0;
  for (const placement of Object.values(state.placements)) {
    if (placement.externalReference?.targetId === id) incoming++;
  }
  for (const record of Object.values(state.contents)) {
    if (record.viewType === 'text-cell' || record.viewType === 'image-cell') continue;
    const refs = properties(record).filter((p) => isGhostAnchor(p) && p.value === id);
    if (
      refs.length &&
      resourceOwner(state, record.key, indexedResourceLookup(repo))?.key === doc.contentKey
    ) {
      sources.push(record.key);
      anchors += refs.length;
    } else incoming += refs.length;
    if ((record.payload.metadata as { anchor?: { blockId?: string } } | undefined)?.anchor?.blockId === id)
      incoming++;
    for (const list of [
      record.payload.standoffProperties,
      record.payload.blockProperties,
      Object.values(record.payload.linkedAnnotations ?? {}),
    ])
      if (Array.isArray(list))
        incoming += list.filter(
          (p) =>
            p &&
            !p.isDeleted &&
            ['codex/block-reference', 'text/restored-from'].includes(p.type) &&
            p.value === id,
        ).length;
  }
  if (
    !confirm(
      `Delete this Ghost Block and detach ${anchors} anchor(s)? ${incoming} other loaded reference(s). Nested Ghost Blocks remain in the drawer. Undo is available.`,
    )
  )
    return;
  if (repo.readState().revision !== revision)
    throw Error('The Document changed. Review the references again.');
  const metadata = state.contents[node.contentKey].payload.metadata as JsonObject;
  editor.commands.boundedStructuralTransaction('Delete Ghost Block and anchor', () => {
    for (const source of sources) editor.commands.detachGhostTarget(source, id);
    editor.commands.updateGhostProperties(key, (p) => p.filter((a) => !isGhostAnchor(a)));
    editor.commands.setPayloadField(key, 'metadata', {
      ...metadata,
      ghost: { ...ghostMetadata(node.payload), deletedAt: new Date().toISOString() },
    });
  });
}

// A live anchor determines the page, including when its containing Ghost has moved.
// Detached legacy records can still be located through the original paragraph.
export function pageGhostEntries(editor: ReactiveEditor, doc: BlockNode, page?: BlockNode) {
  const entries = ghostEntries(editor, doc);
  if (!page || page === doc) return entries;
  const included = new Set<BlockNode>();
  const nested = new Map<string, BlockNode[]>();
  let legacySources: Set<unknown> | undefined;
  const sources = () => {
    if (legacySources) return legacySources;
    legacySources = new Set();
    const pending = [page];
    while (pending.length) {
      const node = pending.pop()!;
      legacySources.add(node.payload.id);
      for (const key of [...node.children, ...Object.values(node.ownedRelations)]) {
        const child = editor.node(key);
        if (child && child.viewType !== 'document-block' && child.viewType !== 'page-block' && child.viewType !== 'fixed-size-page-block') pending.push(child);
      }
    }
    return legacySources;
  };
  for (const node of entries) {
    const anchors = ghostAnchors(editor, doc, String(node.payload.id));
    if (!anchors.length) {
      const meta = ghostMetadata(node.payload)!;
      if (meta.sourcePageId ? meta.sourcePageId === page.payload.id : sources().has(meta.sourceBlockId)) included.add(node);
    }
    for (const ref of anchors) {
      if (ghostMetadata(ref.node.payload)) {
        const children = nested.get(ref.node.key) ?? [];
        children.push(node); nested.set(ref.node.key, children);
      } else if (pageForNode(editor, ref.node.key) === page.key) included.add(node);
    }
  }
  for (const parent of included) for (const child of nested.get(parent.key) ?? []) included.add(child);
  return entries.filter(node => included.has(node));
}
