import { validEndpoint, type LogicalTarget } from '../tethers.js';
export interface Waypoint {
  kind: 'waypoint';
  version: 1;
  id: string;
  title: string;
  description: string;
  target: LogicalTarget;
  retired: boolean;
}
export interface Stop {
  id: string;
  waypointId: string;
}
export interface Jotting {
  from: string;
  to: string;
  text: string;
}
export interface Trail {
  kind: 'trail';
  version: 1;
  id: string;
  title: string;
  description: string;
  stops: Stop[];
  jottings: Jotting[];
}
export type ResearchRecord = Waypoint | Trail;
export const researchId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id);
const string = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;
export function decodeResearch(v: any): ResearchRecord {
  if (!v || v.version !== 1 || !researchId(v.id) || !string(v.title, 1024) || !string(v.description, 16000))
    throw Error('Invalid research resource.');
  if (
    v.kind === 'waypoint' &&
    typeof v.retired === 'boolean' &&
    validEndpoint({ binding: 'logical', target: v.target })
  )
    return v;
  if (
    v.kind === 'trail' &&
    Array.isArray(v.stops) &&
    Array.isArray(v.jottings) &&
    v.stops.every((s: Stop) => s && researchId(s.id) && researchId(s.waypointId)) &&
    new Set(v.stops.map((s: Stop) => s.id)).size === v.stops.length &&
    v.jottings.every(
      (j: Jotting) => j && researchId(j.from) && researchId(j.to) && j.from !== j.to && string(j.text, 16000),
    ) &&
    new Set(v.jottings.map((j: Jotting) => j.from + j.to)).size === v.jottings.length
  )
    return v;
  throw Error('Invalid Waypoint, stop or transition.');
}
export function newTrail(): Trail {
  return {
    version: 1,
    kind: 'trail',
    id: crypto.randomUUID(),
    title: 'Untitled Trail',
    description: '',
    stops: [],
    jottings: [],
  };
}
export function setJotting(t: Trail, from: string, to: string, text: string): Trail {
  const rest = t.jottings.filter((j) => j.from !== from || j.to !== to);
  return { ...t, jottings: text ? [...rest, { from, to, text }] : rest };
}
export function displaced(t: Trail) {
  const adjacent = new Set(t.stops.slice(1).map((s, i) => t.stops[i].id + s.id));
  return t.jottings.filter((j) => !adjacent.has(j.from + j.to));
}
