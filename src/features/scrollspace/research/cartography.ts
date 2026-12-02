import { cardexRequest } from '../../cardex/service';
import type { ReactiveEditor } from '../../../reactive-editor/editor';
import { contentSlice } from '../../../block-tree/inline-sequence';
import { linkedRegistry } from '../../../block-tree/linked-annotations';
import { isPage } from '../../liminal/model';
import { openSemanticServices } from '../../../application/semantic-services';
export type Category = 'Entities' | 'Claims' | 'Relationships';
export interface MapItem {
  category: Category;
  label: string;
  blockId?: string;
  placementId?: string;
  propertyId?: string;
  id: string;
  count: number;
}
export interface Summary {
  divisions: string[];
  partial: boolean;
  paragraphs: { blockId: string; placementId?: string; length: number; annotations: number }[];
  items: MapItem[];
  notes: number;
}
export function summarize(e: ReactiveEditor, root: string): Summary {
  const st = e.repository.readState(),
    owner = st.placements[root].contentKey,
    definitions = linkedRegistry(st, owner);
  // Sample owned structure only. Bound even Documents with many empty containers or long compact paragraphs.
  const rows: { id: string; placement: string; placementId?: string }[] = [],
    divisions: string[] = [];
  let visited = 0,
    partial = false;
  const seen = new Set<string>();
  function walk(pk: string) {
    if (partial || seen.has(pk)) return;
    if (++visited > 500 || rows.length >= 120) {
      partial = true;
      return;
    }
    seen.add(pk);
    const p = st.placements[pk],
      c = p && st.contents[p.contentKey];
    if (
      !c ||
      (pk !== root &&
        (p.kind !== 'owned' ||
          p.externalReference ||
          p.resolvedReference ||
          c.viewType === 'document-block' ||
          c.viewType === 'portal-block'))
    )
      return;
    if (isPage(c.viewType)) {
      const title = (c.payload.metadata as { title?: string })?.title;
      divisions.push(title || 'Page ' + (divisions.length + 1));
    }
    if (c.viewType === 'standoff-editor-block' && typeof c.payload.id === 'string')
      rows.push({ id: c.payload.id, placement: pk, placementId: p.placementId });
    for (const child of c.children) {
      walk(child);
      if (partial) break;
    }
    if (!partial)
      for (const child of Object.values(c.ownedRelations)) {
        walk(child);
        if (partial) break;
      }
  }
  walk(root);
  const items = new Map<string, MapItem>(),
    segments = new Map<string, string>();
  let notes = 0;
  const paragraphs = rows.map((r) => {
    const key = st.placements[r.placement].contentKey,
      c = st.contents[key];
    const annotations = e.repository.residentAnnotations(key) ?? c.payload.standoffProperties ?? [];
    let density = 0;
    if ((c.payload.metadata as { liminalNote?: boolean })?.liminalNote) notes++;
    for (const p of [
      ...(Array.isArray(annotations) ? annotations : []),
      ...(Array.isArray(c.payload.blockProperties) ? c.payload.blockProperties : []),
    ]) {
      if (p.isDeleted || p.externalDefinition) continue;
      const def = p.annotationId && definitions[p.annotationId];
      if (def?.isDeleted) continue;
      if (p.annotationId) segments.set(p.annotationId, r.id);
      density++;
      const type = def?.type ?? p.type,
        id = def?.value ?? p.value;
      const category =
        type === 'codex/entity-reference'
          ? 'Entities'
          : type === 'codex/claim-reference'
            ? 'Claims'
            : undefined;
      if (!category || typeof id !== 'string') continue;
      const old = items.get(category + id);
      if (old) {
        old.count++;
        continue;
      }
      const excerpt =
        Number.isInteger(p.start) && Number.isInteger(p.end)
          ? contentSlice(st, c, p.start, Math.min(p.end + 1, p.start + 80))
              .map((a) => (a.kind === 'text' ? a.text : ''))
              .join('')
          : '';
      items.set(category + id, {
        category,
        id,
        blockId: r.id,
        placementId: r.placementId,
        propertyId: p.id,
        count: 1,
        label:
          (def?.metadata ?? p.metadata)?.entityName || (def?.metadata ?? p.metadata)?.name || excerpt || id,
      });
    }
    return {
      blockId: r.id,
      placementId: r.placementId,
      length: c.compactInline
        ? c.compactInline.spans.reduce((sum, a) => sum + (a.kind === 'text' ? a.text.length : 1), 0)
        : c.inlineContent.length,
      annotations: density,
    };
  });
  if (e.features.glossMode && e.features.glossRelationships && Object.keys(definitions).length) {
    const graph = e.glossRelationships.document(owner);
    for (const edge of graph
      .allEdges()
      .filter((v) => v.active)
      .slice(0, 8)) {
      const from = graph.nodes(edge.sourceGlossId)[0],
        to = edge.targetGlossId && graph.nodes(edge.targetGlossId)[0];
      items.set(edge.key, {
        category: 'Relationships',
        id: edge.key,
        label:
          (from?.alias || from?.raw || edge.sourceGlossId) +
          ' · ' +
          edge.type +
          ' · ' +
          ((to && (to.alias || to.raw)) || edge.targetGlossId),
        count: 1,
        blockId: segments.get(edge.sourceDefinitionId),
      });
    }
  }
  return {
    paragraphs,
    divisions,
    partial,
    notes,
    items: [...items.values()].sort((a, b) => b.count - a.count),
  };
}
export async function evidenceClaims(folder: string, id: string, signal: AbortSignal): Promise<MapItem[]> {
  const api = await openSemanticServices({ vault: folder, signal });
  try {
    const evidence = await api.query('ClaimEvidence', { filters: { resourceGuid: id }, limit: 8 }, signal);
    return await Promise.all(
      evidence.items.map(async (ev) => {
        const guid = String(ev.claimGuid),
          c = (await api.claims.get(guid, signal)).record;
        return {
          category: 'Claims' as const,
          label: String(c?.expression || ev.excerpt || guid),
          blockId: String(ev.blockGuid),
          id: guid,
          count: 1,
        };
      }),
    );
  } finally {
    await api.dispose();
  }
}

export async function entityRelationships(folder: string, items: MapItem[], signal: AbortSignal) {
  const result = new Map<string, MapItem>();
  for (const entity of items.filter((i) => i.category === 'Entities').slice(0, 4)) {
    const page = await cardexRequest(folder, { op: 'relationships', id: entity.id }, signal);
    for (const row of page.rows.slice(0, 4))
      result.set(row.id, {
        ...entity,
        category: 'Relationships',
        id: row.id,
        count: 1,
        label: row.sourceName + ' · ' + row.type + ' · ' + row.targetName,
      });
  }
  return [...result.values()];
}
