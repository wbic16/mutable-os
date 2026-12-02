import { threadCurve } from '../folio/threads.js';

export type LogicalTarget =
  | { kind: 'resource'; documentId: string }
  | { kind: 'note'; documentId: string; noteId: string }
  | { kind: 'block'; documentId: string; blockId: string; noteId?: string; placementId?: string }
  | { kind: 'passage'; documentId: string; blockId: string; noteId?: string; placementId?: string; anchorId: string };
export type TetherEndpoint =
  | { binding: 'occurrence'; occurrenceId: string }
  | { binding: 'logical'; target: LogicalTarget; preferredOccurrenceId?: string };
export const tetherFonts = ['system-ui', 'Georgia', 'monospace'] as const;
export interface TetherStyle {
  colour: string;
  width: number;
  stroke: 'solid' | 'dashed';
  routing: 'straight' | 'curved' | 'orthogonal';
  marker: 'none' | 'dot' | 'arrow';
  font: (typeof tetherFonts)[number];
  fontSize: number;
  textColour: string;
  align: 'start' | 'middle' | 'end';
}
export interface Tether {
  id: string;
  a: TetherEndpoint;
  b: TetherEndpoint;
  label: string;
  position: number;
  style: TetherStyle;
  visible: boolean;
}
export const defaultTetherStyle: TetherStyle = {
  colour: '#566b74',
  width: 2,
  stroke: 'solid',
  routing: 'curved',
  marker: 'none',
  font: 'system-ui',
  fontSize: 14,
  textColour: '#30434a',
  align: 'middle',
};
const record = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const only = (v: Record<string, any>, fields: string[]) => Object.keys(v).every((k) => fields.includes(k));
const id = (v: unknown) => typeof v === 'string' && !!v.trim() && v.length <= 1024;
const number = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
export function validEndpoint(e: unknown): boolean {
  if (!record(e)) return false;
  if (e.binding === 'occurrence') return only(e, ['binding', 'occurrenceId']) && id(e.occurrenceId);
  if (
    e.binding !== 'logical' ||
    !only(e, ['binding', 'target', 'preferredOccurrenceId']) ||
    (e.preferredOccurrenceId !== undefined && !id(e.preferredOccurrenceId))
  )
    return false;
  const t = e.target;
  if (!record(t) || !id(t.documentId)) return false;
  if (t.kind === 'resource') return only(t, ['kind', 'documentId']);
  if (t.kind === 'note') return only(t, ['kind', 'documentId', 'noteId']) && id(t.noteId);
  return (
    ['block', 'passage'].includes(t.kind) &&
    only(t, [
      'kind',
      'documentId',
      'blockId',
      'noteId',
      'placementId',
      ...(t.kind === 'passage' ? ['anchorId'] : []),
    ]) &&
    id(t.blockId) &&
    (t.noteId === undefined || id(t.noteId)) &&
    (t.placementId === undefined || id(t.placementId)) &&
    (t.kind !== 'passage' || id(t.anchorId))
  );
}
export function validateTethers(value: unknown): asserts value is Tether[] {
  if (!Array.isArray(value)) throw Error('Invalid Tether collection.');
  const ids = new Set<string>(),
    colour = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  for (const t of value) {
    if (
      !record(t) ||
      !only(t, ['id', 'a', 'b', 'label', 'position', 'style', 'visible']) ||
      !id(t.id) ||
      ids.has(t.id) ||
      !validEndpoint(t.a) ||
      !validEndpoint(t.b) ||
      typeof t.visible !== 'boolean' ||
      typeof t.label !== 'string' ||
      t.label.length > 2048 ||
      !number(t.position, 0, 1)
    )
      throw Error('Invalid Tether or endpoint.');
    ids.add(t.id);
    const s = t.style;
    if (
      !record(s) ||
      !only(s, Object.keys(defaultTetherStyle)) ||
      !colour(s.colour) ||
      !colour(s.textColour) ||
      !number(s.width, 0.5, 12) ||
      !number(s.fontSize, 9, 40) ||
      !['solid', 'dashed'].includes(s.stroke) ||
      !['straight', 'curved', 'orthogonal'].includes(s.routing) ||
      !['none', 'dot', 'arrow'].includes(s.marker) ||
      !tetherFonts.includes(s.font) ||
      !['start', 'middle', 'end'].includes(s.align)
    )
      throw Error('Invalid Tether style.');
  }
}
export interface Point {
  x: number;
  y: number;
}
export function tetherPath(a: Point, b: Point, routing: TetherStyle['routing']) {
  if (routing === 'curved') return threadCurve(a.x, a.y, b.x, b.y);
  if (routing === 'orthogonal')
    return 'M ' + a.x + ' ' + a.y + ' H ' + (a.x + b.x) / 2 + ' V ' + b.y + ' H ' + b.x;
  return 'M ' + a.x + ' ' + a.y + ' L ' + b.x + ' ' + b.y;
}
