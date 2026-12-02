import { equal } from '../../block-tree/commit-capture';
import type { ContentRecord, RepositoryOperation, RepositoryState } from '../../block-tree/types';

export interface PortalTarget {
  documentId: string;
  blockId: string;
  scope?: {kind:'passage';anchorId:string;excerpt:string} | {kind:'section';parentBlockId:string;members:string[]};
  placementId?: string;
  locationHint?: { folder: string; filename: string };
}
export interface PortalDefinition {
  id: string;
  title: string;
  target: PortalTarget;
}
export interface PortalMember {
  portalId: string;
  x: number;
  y: number;
  width: number;
}
export interface PortalCluster {
  id: string;
  name: string;
  members: PortalMember[];
}
export interface PortalLibrary {
  version: 1;
  definitions: PortalDefinition[];
  clusters: PortalCluster[];
}

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const name = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const unique = (ids: string[]) => new Set(ids).size === ids.length;
const keys = (record: object, allowed: string[]) => Object.keys(record).every((key) => allowed.includes(key));
const isLocation = (v: unknown) =>
  object(v) &&
  keys(v, ['folder', 'filename']) &&
  name(v.folder) &&
  name(v.filename) &&
  !v.folder.startsWith('/') &&
  !v.folder.split('/').includes('..') &&
  !/[\\\0]/.test(v.folder) &&
  !/^\.|[\/\\\0]/.test(v.filename);
export const isPortalTarget = (t: unknown): t is PortalTarget =>
  object(t) &&
  keys(t, ['documentId', 'blockId', 'placementId', 'locationHint','scope']) &&
  (t.scope===undefined || object(t.scope) && (
    t.scope.kind==='passage' && keys(t.scope,['kind','anchorId','excerpt']) && name(t.scope.anchorId) && typeof t.scope.excerpt==='string' && t.scope.excerpt.length<=256 ||
    t.scope.kind==='section' && keys(t.scope,['kind','parentBlockId','members']) && name(t.scope.parentBlockId) &&
      Array.isArray(t.scope.members) && t.scope.members.length>=2 && t.scope.members.length<=64 &&
      t.scope.members[0]===t.placementId && t.scope.members.every(name) && unique(t.scope.members))) &&
  name(t.documentId) &&
  name(t.blockId) &&
  (t.placementId === undefined || name(t.placementId)) &&
  (t.locationHint === undefined || isLocation(t.locationHint));
const isDefinition = (d: unknown): d is PortalDefinition =>
  object(d) && keys(d, ['id', 'title', 'target']) && name(d.id) && name(d.title) && isPortalTarget(d.target);
const isMember = (m: unknown): m is PortalMember =>
  object(m) &&
  keys(m, ['portalId', 'x', 'y', 'width']) &&
  name(m.portalId) &&
  typeof m.x === 'number' &&
  Number.isFinite(m.x) &&
  typeof m.y === 'number' &&
  Number.isFinite(m.y) &&
  typeof m.width === 'number' &&
  m.width >= 220 &&
  m.width <= 720;
const isCluster = (c: unknown): c is PortalCluster =>
  object(c) &&
  keys(c, ['id', 'name', 'members']) &&
  name(c.id) &&
  name(c.name) &&
  Array.isArray(c.members) &&
  c.members.every(isMember) &&
  unique(c.members.map((m) => m.portalId));

/** Decline edits to newer or malformed libraries instead of rewriting user data. */
export function readPortalLibrary(value: unknown): PortalLibrary | undefined {
  if (value === undefined) return { version: 1, definitions: [], clusters: [] };
  if (
    !object(value) ||
    !keys(value, ['version', 'definitions', 'clusters']) ||
    value.version !== 1 ||
    !Array.isArray(value.definitions) ||
    !value.definitions.every(isDefinition) ||
    !Array.isArray(value.clusters) ||
    !value.clusters.every(isCluster)
  )
    return;
  const ids = new Set(value.definitions.map((d) => d.id));
  if (
    ids.size !== value.definitions.length ||
    !unique(value.clusters.map((c) => c.id)) ||
    !value.clusters.every((c) => c.members.every((m) => ids.has(m.portalId)))
  )
    return;
  return value as unknown as PortalLibrary;
}

export function documentPortalLibrary(metadata: unknown) {
  return readPortalLibrary(object(metadata) ? metadata.flintPortals : undefined);
}

/** Descend owned block slots only. Cells, reference targets, nested Documents and
 * Portal metadata cannot become recursive editing surfaces through this selector. */
export function portalBlockChoices(state: RepositoryState, source: string, includeParents = false) {
  const result: { id: string; placement: string; placementId?: string }[] = [];
  const seen = new Set<string>();
  const visit = (pk: string) => {
    if (seen.has(pk)) return;
    seen.add(pk);
    const p = state.placements[pk];
    if (!p || p.externalReference || p.resolvedReference || p.kind !== 'owned') return;
    const row = state.contents[p.contentKey];
    if (!row || row.viewType === 'document-block' || row.viewType === 'portal-block') return;
    const children = [...row.children, ...Object.values(row.ownedRelations)];
    if (row.viewType === 'standoff-editor-block' && (includeParents || !children.length) && name(row.payload.id)) {
      result.push({ id: row.payload.id, placement: pk, placementId: p.placementId });
    }
    children.forEach(visit);
  };
  const root = state.contents[source];
  if (root?.viewType === 'document-block')
    [...root.children, ...Object.values(root.ownedRelations)].forEach(visit);
  return result;
}

export function resolvePortalBlock(rows: ReturnType<typeof portalBlockChoices>, target: PortalTarget) {
  const matching = rows.filter(
    (row) => row.id === target.blockId && (!target.placementId || row.placementId === target.placementId),
  );
  return matching.length === 1 ? matching[0].placement : undefined;
}

/** Prove that a forward or inverse operation changes only the validated
 * spatial library on one Document. Scope and identity fields stay exact. */
export function portalMetadataOwner(state: RepositoryState, ops: RepositoryOperation[]): string | undefined {
  const op = ops[0];
  if (ops.length !== 1 || op.kind !== 'put-content' || op.record.viewType !== 'document-block') return;
  const before = state.contents[op.record.key],
    after = op.record;
  if (before?.viewType !== 'document-block') return;
  const a = before.payload.metadata === undefined ? {} : before.payload.metadata;
  const b = after.payload.metadata === undefined ? {} : after.payload.metadata;
  if (!object(a) || !object(b)) return;
  if (
    equal(a?.flintPortals, b?.flintPortals) ||
    !readPortalLibrary(a?.flintPortals) ||
    !readPortalLibrary(b?.flintPortals)
  )
    return;
  const strip = (c: ContentRecord, m: Record<string, unknown> | undefined) => {
    const { flintPortals, ...other } = m ?? {};
    return { ...c, revision: 0, payload: { ...c.payload, metadata: other } };
  };
  return equal(strip(before, a), strip(after, b)) ? after.key : undefined;
}
