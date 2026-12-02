import type { JsonObject } from '../../block-tree/types';

export const ghostSlot = 'mutable:ghosts';
export const ghostAnchorType = 'text/ghost';
export const isGhostAnchor = (p: JsonObject) =>
  p?.type === ghostAnchorType && p.isZeroWidth === true && !p.isDeleted;
export interface GhostMetadata {
  sourceDocumentId: string;
  sourceBlockId: string;
  sourcePageId?: string;
  retiredAt: string;
  deletedAt?: string;
}
export function ghostMetadata(payload: JsonObject): GhostMetadata | undefined {
  return (payload.metadata as { ghost?: GhostMetadata } | undefined)?.ghost;
}

// A structural replacement has two surviving boundaries, potentially in different
// paragraphs. Clip the ordinary annotations separately. Every ghost belongs to
// exactly one side, including outward-facing points at the very ends of a block.
export function structuralGhostAnchors(
  sources: readonly { properties: unknown; start: number; end: number }[],
) {
  const prefix: JsonObject[] = [],
    suffix: JsonObject[] = [];
  sources.forEach(({ properties, start, end }, i) => {
    if (!Array.isArray(properties)) return;
    for (const p of properties) {
      if (!p || !isGhostAnchor(p)) continue;
      const x = Number(p.start),
        left = p.affinity === 'before';
      const before = i === 0 && (x < start || (x === start && left));
      const after = i === sources.length - 1 && (x > end || (x === end && !left));
      const inPrefix = before || (!after && left);
      const offset = inPrefix ? (before ? x : sources[0].start) : after ? x - end : 0;
      (inPrefix ? prefix : suffix).push({ ...p, start: offset, end: offset });
    }
  });
  return { prefix, suffix };
}

// Portable copies receive fresh block identities. Remap local provenance, and keep
// the original identifier when its source is outside the copied resource.
export function remapGhostProvenance(payload: JsonObject, ids: ReadonlyMap<string, string>) {
  const remap = (value: unknown, field: string) => {
    if (!value || typeof value !== 'object') return;
    const obj = value as JsonObject,
      id = obj[field];
    if (typeof id === 'string' && ids.has(id)) obj[field] = ids.get(id);
  };
  const ghost = ghostMetadata(payload);
  remap(ghost, 'sourceDocumentId');
  remap(ghost, 'sourceBlockId');
  remap(ghost, 'sourcePageId');
  remap(payload.ghostOrigin, 'sourceBlockId');
  remap(payload.restoredFrom, 'ghostId');
}
