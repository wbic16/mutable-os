import { createStore } from 'solid-js/store';
import type { JsonObject } from '../../block-tree/types';
import { anchorType } from './model';

interface Segment { note: string; id: string; passage: string; order: number }

/** Sparse reverse lookup. Populate it while the projection already admits a
 * text block. Only membership and relative order are reactive. */
export class NoteSourceIndex {
  constructor(private readonly type: string = anchorType) {}
  private readonly sources = new Map<string, Segment[]>();
  private readonly store = createStore<Record<string, Record<string, Segment[]>>>({});
  private readonly marked = createStore<Record<string, boolean | undefined>>({});
  hasAnchors(content: string) { return !!this.marked[0][content]; }
  entries(note: string) { return this.store[0]['note:' + note]; }
  count(content: string) { return this.sources.get(content)?.length ?? 0; }

  update(content: string, properties: unknown) {
    const before = this.sources.get(content);
    if ((!Array.isArray(properties) || !properties.length) && !before) return;
    const rows: JsonObject[] = Array.isArray(properties) ? properties.filter(p => p?.type === this.type &&
      !p.isDeleted && typeof p.value === 'string' && typeof p.id === 'string') : [];
    const next = rows.sort((a,b) => Number(a.start) - Number(b.start))
      .map((p, order) => ({note: String(p.value), id: String(p.id), passage: String(p.passageId || p.id), order}));
    if (!before && !next.length || before?.length === next.length && before.every((p,i) => p.id === next[i].id && p.note === next[i].note && p.passage === next[i].passage)) return;
    if (!!before?.length !== !!next.length) this.marked[1](content, next.length ? true : undefined);
    if (next.length) this.sources.set(content, next); else this.sources.delete(content);
    const ids = new Set([...(before ?? []).map(p => p.note), ...next.map(p => p.note)]);
    for (const id of ids) {
      const key = 'note:' + id, part = next.filter(p => p.note === id);
      if (!this.store[0][key]) this.store[1](key, {});
      this.store[1](key, content, part.length ? part : undefined!);
      if (!Object.keys(this.store[0][key]).length) this.store[1](key, undefined!);
    }
  }
  clear() { for (const key of this.sources.keys()) this.update(key, []); }
}
