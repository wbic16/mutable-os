import type { JsonObject } from '../../block-tree/types';

export const isNote = (payload: JsonObject | undefined) => (payload?.metadata as JsonObject | undefined)?.liminalNote === true;

// Paragraph continuations inherit formatting. Only the original block owns the note identity.
export function clearNoteIdentity(payload: JsonObject) {
  if (!isNote(payload)) return;
  const metadata = {...payload.metadata as JsonObject};
  delete metadata.liminalNote;
  delete metadata.previouslyAnchored;
  payload.metadata = metadata;
}

export const noteMergeMessage = 'Use Delete note in the note options to remove its links and paragraph together.';

export const edges = ['north', 'west', 'east', 'south'] as const;
export type LiminalEdge = typeof edges[number];
export const notePrefix: Record<LiminalEdge,string> = {south:'F',north:'H',west:'L',east:'R'};
export const edgeTitles: Record<LiminalEdge, string> = {
  north: 'Headnotes', west: 'Left notes', east: 'Right notes', south: 'Footnotes',
};
export const anchorType = 'liminal/note-anchor';
export const spaceSlot = (edge: LiminalEdge) => 'liminal:' + edge;
export function slotEdge(name: string) {
  return edges.find(edge => name === spaceSlot(edge));
}

export function noteLabel(ordinal: number, alphabetic: boolean) {
  if (!alphabetic) return String(ordinal);
  let label = '';
  for (let n = ordinal; n > 0; n = Math.floor((n - 1) / 26)) label = String.fromCharCode(97 + (n - 1) % 26) + label;
  return label;
}

export function isPage(type: string | undefined) {
  return type === 'page-block' || type === 'fixed-size-page-block';
}

export function isSpaceOwner(type: string | undefined) {
  return isPage(type) || type === 'document-block';
}
