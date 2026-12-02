import type { LiminalEdge } from '../liminal/model';
import { createSignal, untrack } from 'solid-js';
import type { BlockNode } from '../../block-tree/types';

export type EndpointRole = 'anchor' | 'entry';
export interface Binding { resource: string; relationship?: string }
export interface Endpoint { element: HTMLElement; role: EndpointRole; bindings: Binding[] }
type Interaction = { origin: Endpoint; immediate: boolean; relationship?: string };

export class DrawerInteraction {
  readonly active = createSignal<Interaction>();
  readonly membership = createSignal(0);
  readonly expanded = createSignal(true);
  private readonly resources = new Map<string, Set<Endpoint>>();
  private readonly mounted = new Map<HTMLElement, { endpoint: Endpoint; release(): void }>();
  private hovered?: Endpoint;
  private focused?: Endpoint;
  private timer?: ReturnType<typeof setTimeout>;

  private nearest(target: EventTarget | null) {
    for (let el = target instanceof HTMLElement ? target : null; el; el = el.parentElement) {
      const mounted = this.mounted.get(el);
      if (mounted) return mounted.endpoint;
    }
  }

  private refresh() {
    clearTimeout(this.timer);
    const origin = this.hovered ?? this.focused;
    if (origin !== untrack(this.active[0])?.origin || untrack(this.active[0])?.immediate)
      this.active[1](origin && { origin, immediate: false });
  }

  clear() {
    this.hovered = this.focused = undefined;
    this.refresh();
  }

  // Native scrollIntoView cannot see the fixed drawer covering the reading surface.
  // This correction runs only for an explicit backlink navigation.
  private revealReference(origin: Endpoint, relationship?: string) {
    const entry = this.counterparts({origin,immediate:true,relationship}).find(p => p.role === 'entry');
    const shell = entry?.element.closest<HTMLElement>('.semantic-drawer');
    const layer = shell?.closest<HTMLElement>('.page-drawer-layer');
    if (!shell || !layer || shell.contains(origin.element)) return;
    const symbol = origin.element.querySelector('.ghost-marker-glyph') ?? origin.element;
    const edge = shell.dataset.edge ?? 'south';
    const box = shell.getBoundingClientRect(), mark = symbol.getBoundingClientRect();
    if (!box.width || !box.height || mark.right <= box.left || mark.left >= box.right ||
      mark.bottom <= box.top || mark.top >= box.bottom) return;
    const side = edge === 'west' || edge === 'east';
    let gap = edge === 'south' ? mark.bottom-box.top+8 : edge === 'north' ? mark.top-box.bottom-8
      : edge === 'east' ? mark.right-box.left+8 : mark.left-box.right-8;
    for (let port = origin.element.parentElement; port && port !== document.body; port = port.parentElement) {
      const position = side ? 'scrollLeft' : 'scrollTop';
      const remaining = side ? port.scrollWidth-port.clientWidth : port.scrollHeight-port.clientHeight;
      if (remaining <= 0 || !/auto|scroll/.test(getComputedStyle(port)[side?'overflowX':'overflowY'])) continue;
      const scale = side ? port.getBoundingClientRect().width/port.offsetWidth || 1 : port.getBoundingClientRect().height/port.offsetHeight || 1;
      const advance = Math.max(-port[position], Math.min(remaining-port[position], gap/scale));
      port[position] += advance;
      gap -= advance*scale;
      if (Math.abs(gap)<1) return;
    }
    this.expanded[1](false);
  }

  pulse(resource: string, role: EndpointRole, relationship?: string) {
    const origin = [...this.resources.get(resource) ?? []].find(p => p.role === role &&
      p.bindings.some(b => b.resource === resource && (!relationship || !b.relationship || b.relationship === relationship)));
    if (!origin) return;
    if (role === 'anchor') this.revealReference(origin, relationship);
    clearTimeout(this.timer);
    this.active[1]({ origin, immediate: true, relationship });
    this.timer = setTimeout(() => this.refresh(), 1100);
  }

  counterparts(active: Interaction) {
    const result = new Set<Endpoint>();
    for (const binding of active.origin.bindings) {
      if (active.relationship && binding.relationship && active.relationship !== binding.relationship) continue;
      for (const other of this.resources.get(binding.resource) ?? []) {
        if (other.role !== active.origin.role && other.bindings.some(b => b.resource === binding.resource &&
          (!b.relationship || !binding.relationship || b.relationship === binding.relationship))) result.add(other);
      }
    }
    return [...result];
  }

  register(element: HTMLElement, role: EndpointRole, bindings: Binding[]) {
    const existing = this.mounted.get(element);
    if (existing && existing.endpoint.role === role && existing.endpoint.bindings.length === bindings.length &&
      existing.endpoint.bindings.every((b,i) => b.resource === bindings[i].resource && b.relationship === bindings[i].relationship)) return;
    this.remove(element);
    if (!bindings.length) return;
    const endpoint = { element, role, bindings };
    for (const {resource} of bindings) {
      let set = this.resources.get(resource);
      if (!set) this.resources.set(resource, set = new Set());
      set.add(endpoint);
    }
    const enter = () => { this.hovered = endpoint; this.refresh(); };
    const leave = (e: PointerEvent) => { if (this.hovered === endpoint) { this.hovered = this.nearest(e.relatedTarget); this.refresh(); } };
    const focus = (e: FocusEvent) => { this.focused = this.nearest(e.target); this.refresh(); };
    const blur = (e: FocusEvent) => {
      if (!element.contains(e.relatedTarget as Node | null) && this.focused === endpoint) { this.focused = undefined; this.refresh(); }
    };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') this.clear(); };
    element.addEventListener('pointerenter', enter); element.addEventListener('pointerleave', leave);
    element.addEventListener('focusin', focus); element.addEventListener('focusout', blur);
    element.addEventListener('keydown', escape);
    const changed = () => {
      if (untrack(this.active[0])?.origin.bindings.some(b => bindings.some(v => b.resource === v.resource))) this.membership[1](n => n + 1);
    };
    this.mounted.set(element, { endpoint, release: () => {
      element.removeEventListener('pointerenter', enter); element.removeEventListener('pointerleave', leave);
      element.removeEventListener('focusin', focus); element.removeEventListener('focusout', blur); element.removeEventListener('keydown', escape);
      for (const {resource} of bindings) {
        const set = this.resources.get(resource);
        set?.delete(endpoint);
        if (!set?.size) this.resources.delete(resource);
      }
      if (this.hovered === endpoint) this.hovered = undefined;
      if (this.focused === endpoint) this.focused = undefined;
      if (untrack(this.active[0])?.origin === endpoint) this.refresh();
      changed();
    }});
    changed();
  }

  remove(element: HTMLElement) {
    this.mounted.get(element)?.release();
    this.mounted.delete(element);
  }
}

const scopes = new WeakMap<BlockNode, Map<string, DrawerInteraction>>();
export function drawerInteraction(owner: BlockNode, kind: LiminalEdge | 'ghosts') {
  let kinds = scopes.get(owner);
  if (!kinds) scopes.set(owner, kinds = new Map());
  let scope = kinds.get(kind);
  if (!scope) kinds.set(kind, scope = new DrawerInteraction());
  return scope;
}
