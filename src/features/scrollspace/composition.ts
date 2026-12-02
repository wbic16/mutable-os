import type { SpaceManifest, SpaceSurface } from './manifest';
import type { RepositoryState } from '../../block-tree/types';
import { isPage } from '../liminal/model.js';

export interface Member {
  placementId: string;
  blockId: string;
}
export interface BodyRow extends Member {
  placement: string;
  parent: string;
}
export interface Section {
  id: string;
  members: Member[];
  top?: string;
  bottom?: string;
}
interface Cut {
  id: string;
  sourceSection: string;
  createdSection: string;
  upperMembers: Member[];
  lowerMembers: Member[];
  before: Member;
  after: Member;
  upperEdge: string;
  lowerEdge: string;
}
export interface Group {
  id: string;
  ref: string;
  original: Member[];
  originalPaper: Pick<SpaceSurface, 'id' | 'x' | 'y' | 'width' | 'z'>;
  sections: Section[];
  cuts: Cut[];
  proposed: string[];
  joins: { a: string; b: string }[];
}
export type Direction = 'left' | 'right' | 'below';
export interface Junction {
  id: string;
  a: string;
  b: string;
  direction: Direction;
}
export interface Composition {
  groups: Group[];
  junctions: Junction[];
  layers: {
    historical: boolean;
    canonical: boolean;
    proposed: boolean;
    junctions: boolean;
  };
}
export const emptyComposition = (): Composition => ({
  groups: [],
  junctions: [],
  layers: {
    historical: true,
    canonical: false,
    proposed: true,
    junctions: true,
  },
});
const identity = () => crypto.randomUUID();
const address = (r: Member): Member => ({
  placementId: r.placementId,
  blockId: r.blockId,
});
const key = (r: Member) => JSON.stringify([r.placementId, r.blockId]);
const unique = (items: string[]) => new Set(items).size === items.length;

// The editable boundary is a complete, owned body paragraph. Inventory never follows
// annotations, characters, references, or the Document's owned Drawers.
export function bodyInventory(state: RepositoryState, root: string) {
  const rows: BodyRow[] = [];
  let supported = true;
  const containers = new Map<string, string[]>();
  function visit(parent: string, pages: boolean, ancestors: string[]) {
    containers.set(parent, ancestors);
    const content = state.contents[state.placements[parent]?.contentKey];
    for (const pk of content?.children ?? []) {
      const p = state.placements[pk],
        c = p && state.contents[p.contentKey];
      if (!c || p.kind !== 'owned' || p.externalReference || p.resolvedReference) {
        supported = false;
        continue;
      }
      if (pages && isPage(c.viewType)) visit(pk, false, [...ancestors, parent]);
      else if (
        pages &&
        ['document-tab-row-block', 'document-tab-block'].includes(c.viewType) &&
        content.children.length === 1 &&
        c.children.length === 1
      )
        visit(pk, true, [...ancestors, parent]);
      else if (
        c.viewType === 'standoff-editor-block' &&
        !c.children.length &&
        p.placementId &&
        typeof c.payload.id === 'string'
      )
        rows.push({
          placement: pk,
          parent,
          placementId: p.placementId,
          blockId: c.payload.id,
        });
      else supported = false;
    }
  }
  visit(root, true, []);
  return {
    rows,
    containers,
    supported: supported && unique(rows.map((r) => r.placementId)),
  };
}

// A run of new paragraphs inherits a Section only between two surviving
// members of that Section. Changes at a cut or an outer boundary need a choice.
export function resolveMembers(group: Group, rows: BodyRow[]) {
  const seed = new Map(group.sections.flatMap((s) => s.members.map((m) => [key(m), s.id] as const)));
  const owners = rows.map((r) => seed.get(key(r)));
  for (let i = 0; i < rows.length; ) {
    if (owners[i]) {
      i++;
      continue;
    }
    const start = i;
    while (i < rows.length && !owners[i]) i++;
    if (start && i < rows.length && owners[start - 1] === owners[i]) owners.fill(owners[i], start, i);
  }
  const members = new Map<string, BodyRow[]>(),
    unassigned: BodyRow[] = [],
    canonical: string[] = [];
  rows.forEach((r, i) => {
    const id = owners[i];
    if (!id) {
      unassigned.push(r);
      return;
    }
    if (!members.has(id)) members.set(id, []);
    members.get(id)!.push(r);
    if (canonical.at(-1) !== id || (i && !owners[i - 1])) canonical.push(id);
  });
  return { members, unassigned, canonical };
}
export function withComposition(m: SpaceManifest, c: Composition, surfaces = m.surfaces): SpaceManifest {
  return {
    ...m,
    schemaVersion: m.schemaVersion >= 6 ? m.schemaVersion : 5,
    tethers: m.tethers ?? [],
    composition: c,
    surfaces,
  };
}
export function cutPaper(
  m: SpaceManifest,
  paper: SpaceSurface,
  rows: BodyRow[],
  index: number,
  offset: number,
) {
  const c = m.composition ?? emptyComposition(),
    existing = c.groups.find((g) => g.id === paper.section);
  if (paper.type !== 'document-scroll' || paper.presentation?.mode !== 'unfurled')
    throw Error('Unfurl the paper to cut it.');
  const group: Group = existing ?? {
    id: identity(),
    ref: paper.ref,
    original: rows.map(address),
    originalPaper: { id: paper.id, x: paper.x, y: paper.y, width: paper.width, z: paper.z },
    sections: [{ id: paper.id, members: rows.map(address) }],
    cuts: [],
    proposed: [paper.id],
    joins: [],
  };
  const section = group.sections.find((s) => s.id === paper.id)!;
  const body = resolveMembers(group, rows).members.get(paper.id) ?? [];
  if (!Number.isInteger(index) || index < 1 || index >= body.length)
    throw Error('Choose a boundary between two paragraphs.');
  const id = identity(),
    upperEdge = identity(),
    lowerEdge = identity();
  const last = body[index - 1],
    first = body[index];
  const present = new Set(body.map(key));
  const retained = section.members.filter((m) => !present.has(key(m)));
  const split: Section[] = [
    {
      ...section,
      members: [...body.slice(0, index).map(address), ...retained],
      bottom: upperEdge,
    },
    {
      id,
      members: body.slice(index).map(address),
      top: lowerEdge,
      ...(section.bottom ? { bottom: section.bottom } : {}),
    },
  ];
  const g: Group = {
    ...group,
    sections: group.sections.flatMap((s) => (s.id === paper.id ? split : [s])),
    cuts: [
      ...group.cuts,
      {
        id: identity(),
        sourceSection: paper.id,
        createdSection: id,
        upperMembers: body.slice(0, index).map(address),
        lowerMembers: body.slice(index).map(address),
        before: address(last),
        after: address(first),
        upperEdge,
        lowerEdge,
      },
    ],
    proposed: group.proposed.flatMap((i) => (i === paper.id ? [i, id] : [i])),
    joins: group.joins.map((j) => (j.a === paper.id ? { a: id, b: j.b } : j)),
  };
  const next = { ...paper, section: g.id },
    other = {
      ...next,
      id,
      y: Math.min(1e6, paper.y + Math.max(100, Math.round(offset)) + 36),
      z: Math.max(...m.surfaces.map((s) => s.z)) + 1,
    };
  return withComposition(
    m,
    {
      ...c,
      groups: existing ? c.groups.map((a) => (a === existing ? g : a)) : [...c.groups, g],
    },
    m.surfaces.flatMap((s) => (s.id === paper.id ? [next, other] : [s])),
  );
}
export function propose(g: Group, a: string, b: string, join: boolean): Group {
  if (a === b || ![a, b].every((id) => g.proposed.includes(id)))
    throw Error('Choose two different Sections of this composition.');
  const proposed = g.proposed.filter((id) => id !== b);
  proposed.splice(proposed.indexOf(a) + 1, 0, b);
  const joins = g.joins.filter(
    (j) => proposed[proposed.indexOf(j.a) + 1] === j.b && !(j.a === a && j.b === b),
  );
  if (join) joins.push({ a, b });
  return { ...g, proposed, joins };
}

const named = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.length <= 1024;
const fields = (value: object, allowed: string[]) =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).every((k) => allowed.includes(k));
function member(v: Member) {
  return fields(v, ['blockId', 'placementId']) && named(v.blockId) && named(v.placementId);
}
export function validateComposition(c: Composition, surfaces: SpaceSurface[]) {
  const bad = () => {
    throw Error('Invalid Scroll composition.');
  };
  if (
    !fields(c, ['groups', 'junctions', 'layers']) ||
    !Array.isArray(c.groups) ||
    !Array.isArray(c.junctions) ||
    !fields(c.layers, ['historical', 'canonical', 'proposed', 'junctions']) ||
    !['historical', 'canonical', 'proposed', 'junctions'].every(
      (k) => typeof c.layers[k as keyof Composition['layers']] === 'boolean',
    )
  )
    bad();
  const surfaceMap = new Map(surfaces.map((s) => [s.id, s])),
    ids: string[] = [],
    allSections = new Set<string>();
  for (const g of c.groups) {
    if (
      !fields(g, ['id', 'ref', 'original', 'originalPaper', 'sections', 'cuts', 'proposed', 'joins']) ||
      !named(g.id) ||
      !Array.isArray(g.original) ||
      g.original.length < 2 ||
      !g.original.every(member) ||
      !unique(g.original.map(key)) ||
      !Array.isArray(g.sections) ||
      g.sections.length < 2 ||
      !Array.isArray(g.proposed) ||
      !Array.isArray(g.cuts) ||
      !Array.isArray(g.joins)
    )
      bad();
    const paper = g.originalPaper;
    if (
      !fields(paper, ['id', 'x', 'y', 'width', 'z']) ||
      paper.id !== g.sections[0]?.id ||
      ![paper.x, paper.y].every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6) ||
      !Number.isSafeInteger(paper.z) ||
      !(Number.isFinite(paper.width) && paper.width >= 240 && paper.width <= 4096)
    )
      bad();
    ids.push(g.id);
    const edges: string[] = [],
      members: string[] = [];
    for (const s of g.sections) {
      if (!fields(s, ['id', 'members', 'top', 'bottom'])) bad();
      const surface = surfaceMap.get(s.id);
      if (
        !surface ||
        surface.section !== g.id ||
        surface.ref !== g.ref ||
        surface.note ||
        allSections.has(s.id) ||
        !Array.isArray(s.members) ||
        !s.members.every(member)
      )
        bad();
      allSections.add(s.id);
      members.push(...s.members.map(key));
      for (const e of [s.top, s.bottom])
        if (e !== undefined) {
          if (!named(e)) bad();
          edges.push(e);
        }
    }
    const order = new Set(g.sections.map((s) => s.id));
    if (
      !unique(members) ||
      !unique(g.proposed) ||
      g.proposed.length !== order.size ||
      !g.proposed.every((id) => order.has(id)) ||
      g.cuts.length !== g.sections.length - 1
    )
      bad();
    const pairs = new Set<string>();
    for (const cut of g.cuts) {
      if (
        !fields(cut, [
          'id',
          'sourceSection',
          'createdSection',
          'upperMembers',
          'lowerMembers',
          'upperEdge',
          'lowerEdge',
          'before',
          'after',
        ]) ||
        !order.has(cut.sourceSection) ||
        !order.has(cut.createdSection) ||
        cut.sourceSection === cut.createdSection ||
        ![cut.upperMembers, cut.lowerMembers].every(
          (items) => Array.isArray(items) && items.length && items.every(member),
        ) ||
        !unique([...cut.upperMembers, ...cut.lowerMembers].map(key)) ||
        key(cut.upperMembers.at(-1)!) !== key(cut.before) ||
        key(cut.lowerMembers[0]) !== key(cut.after) ||
        !named(cut.id) ||
        !named(cut.upperEdge) ||
        !named(cut.lowerEdge) ||
        !member(cut.before) ||
        !member(cut.after)
      )
        bad();
      ids.push(cut.id, cut.upperEdge, cut.lowerEdge);
      pairs.add(cut.upperEdge);
      pairs.add(cut.lowerEdge);
      const i = g.sections.findIndex((s) => s.bottom === cut.upperEdge);
      if (i < 0 || g.sections[i + 1]?.top !== cut.lowerEdge) bad();
    }
    if (
      !unique(edges) ||
      pairs.size !== edges.length ||
      !edges.every((e) => pairs.has(e)) ||
      g.sections[0].top ||
      g.sections.at(-1)?.bottom
    )
      bad();
    if (
      !unique(g.joins.map((j) => j.a)) ||
      !g.joins.every(
        (j) =>
          fields(j, ['a', 'b']) &&
          order.has(j.a) &&
          order.has(j.b) &&
          g.proposed[g.proposed.indexOf(j.a) + 1] === j.b,
      )
    )
      bad();
  }
  if (surfaces.some((s) => s.section !== undefined && !allSections.has(s.id))) bad();
  const signatures: string[] = [];
  for (const j of c.junctions) {
    if (
      !fields(j, ['id', 'a', 'b', 'direction']) ||
      !named(j.id) ||
      j.a === j.b ||
      !['left', 'right', 'below'].includes(j.direction) ||
      ![j.a, j.b].every((id) => {
        const s = surfaceMap.get(id);
        return s && !s.note;
      })
    )
      bad();
    ids.push(j.id);
    signatures.push(JSON.stringify([j.a, j.direction]));
  }
  if (!unique(ids) || !unique(signatures)) bad();
}
