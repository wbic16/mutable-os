import type { ContentRecord, JsonObject, RepositoryState } from '../../block-tree/types';
import { ghostMetadata, ghostSlot, isGhostAnchor } from './model';

/** Validate the local historical references of an imported Document registry.
 * Detached resources have no incoming edge. Only nonempty registries are visited. */
export function validateGhostRegistry(state: RepositoryState, owner: ContentRecord) {
  const slot = owner.ownedRelations[ghostSlot];
  if (!slot) return;
  const block = (pk: string) => state.contents[state.placements[pk]?.contentKey];
  const registry = block(slot);
  if (owner.viewType !== 'document-block' || registry?.viewType !== 'container-block')
    throw Error('Invalid Ghost registry.');
  const targets = new Map<string, string[]>();
  for (const pk of registry.children) {
    const node = block(pk),
      meta = node && ghostMetadata(node.payload),
      id = node?.payload.id;
    if (
      !meta ||
      node.viewType !== 'standoff-editor-block' ||
      typeof id !== 'string' ||
      targets.has(id) ||
      typeof meta.retiredAt !== 'string'
    )
      throw Error('Invalid Ghost Block.');
    const annotations = (node.payload.standoffProperties ?? []) as JsonObject[];
    targets.set(
      id,
      annotations.filter(isGhostAnchor).map((p) => String(p.value)),
    );
  }
  // Iterative depth-first traversal also works for deeply nested history.
  const done = new Set<string>(),
    visiting = new Set<string>();
  for (const root of targets.keys()) {
    if (done.has(root)) continue;
    const stack = [{ id: root, exit: false }];
    while (stack.length) {
      const item = stack.pop()!;
      if (item.exit) {
        visiting.delete(item.id);
        done.add(item.id);
        continue;
      }
      if (done.has(item.id)) continue;
      if (visiting.has(item.id)) throw Error('Cyclic Ghost containment.');
      const children = targets.get(item.id);
      if (!children) throw Error('Nested Ghost target is outside its Document registry.');
      visiting.add(item.id);
      stack.push({ ...item, exit: true });
      for (const id of children) stack.push({ id, exit: false });
    }
  }
}
