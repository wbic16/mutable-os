import { drawerInteraction, type DrawerInteraction } from '../semantic-drawers/interaction';
import { createEffect, onCleanup } from 'solid-js';
import type { BlockNode, JsonObject } from '../../block-tree/types';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import { flowCellAt, retainInlineMarkers } from '../../rendering/character-address';
import { checkedRange, noteRange } from './anchors';
import { anchorType, notePrefix, type LiminalEdge } from './model';
import { sourceHosts } from './presentation';

const name: Record<LiminalEdge, string> = {south:'Footnote', north:'Headnote', west:'Left note', east:'Right note'};

export function NoteMarkers(props: {editor: ReactiveEditor; source: BlockNode; annotations: readonly JsonObject[];
  flow: HTMLElement; presented(index: number): number; invalidate(): void}) {
  const {editor, source, flow} = props;
  const layer = 'liminal-marker:' + source.key;
  const clear = () => editor.decorations.disposeSession(layer);
  const buttons = new Map<string, HTMLButtonElement>();
  const scopes = new Map<string, DrawerInteraction>();
  const release = retainInlineMarkers(flow);
  createEffect(() => {
    const length = source.inlineContent.length;
    const host = sourceHosts(editor, source.key)[0];
    const retained = new Set<string>();
    const nextAt = new Map<number, Element | null>();
    let changed = false;
    // Insert backwards so co-located marks retain authored order and DOM focus.
    for (let i = props.annotations.length - 1; i >= 0; i--) {
      const p = props.annotations[i];
      if (!host || p.type !== anchorType || p.isDeleted || typeof p.id !== 'string' || typeof p.value !== 'string') continue;
      const ordinal = host.ordinal(p.value), passage = host.passage(p.value, source.key, p.id);
      const range = checkedRange(p, length);
      if (!ordinal || !passage || !range) continue;
      const id = p.id, note = p.value;
      retained.add(id);
      let button = buttons.get(id);
      if (!button) {
        button = flow.ownerDocument.createElement('button');
        button.type = 'button';
        button.className = 'liminal-marker';
        button.dataset.inlineMarker = '';
        button.dataset.liminalTarget = note;
        button.dataset.liminalSegment = id;
        button.dataset.liminalPassage = String(p.passageId ?? id);
        button.contentEditable = 'false';
        button.onpointerdown = event => event.stopPropagation();
        button.onkeydown = event => {
          if (!event.isComposing && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            event.stopPropagation();
            button!.click();
          }
        };
        button.onfocus = button.onpointerenter = () => {
          const r = noteRange(editor, source.key, id, note);
          if (r && r.end > r.start) editor.decorations.attachRanges(layer, [editor.textRanges.snapshot(source.key, r.start, r.end)]);
        };
        button.onblur = button.onpointerleave = clear;
        buttons.set(id, button);
      }
      const semantic = editor.features.semanticDrawers ? drawerInteraction(host.owner,ordinal.edge) : undefined;
      if (scopes.get(id) !== semantic) {
        scopes.get(id)?.remove(button); scopes.delete(id);
        if (semantic) scopes.set(id, semantic);
      }
      semantic?.register(button,'anchor',[{resource:note,relationship:id}]);
      const label = notePrefix[ordinal.edge] + ordinal.label;
      if (button.dataset.label !== label) {
        button.dataset.label = label;
        button.setAttribute('aria-label', name[ordinal.edge] + ' ' + ordinal.label);
        changed = true;
      }
      button.onclick = event => { event.stopPropagation(); clear(); if (semantic) editor.focus.adopt(source.key); host.reveal(ordinal.edge, note, passage); };
      const end = props.presented(range.end);
      const next = nextAt.get(end) ?? flowCellAt(flow, end) ?? null;
      if (button.parentNode !== flow || button.nextElementSibling !== next) {
        flow.insertBefore(button, next);
        changed = true;
      }
      nextAt.set(end, button);
    }
    for (const [id, button] of buttons) if (!retained.has(id)) {
      scopes.get(id)?.remove(button); scopes.delete(id);
      button.remove(); buttons.delete(id); changed = true;
    }
    if (changed) props.invalidate();
    // Rebased text can move a marker on the same line without changing its
    // neighbouring cell or the element's observed size.
    if (editor.features.spatialMarginalia && buttons.size && flow.closest('.space-sheet')) {
      editor.repository.state.contents[source.contentKey]?.inlineRevision;
      flow.dispatchEvent(new CustomEvent('sticky-marker-layout', { bubbles: true, detail: source.key }));
    }
  });
  onCleanup(() => {
    clear();
    for (const [id,button] of buttons) { scopes.get(id)?.remove(button); button.remove(); }
    release();
    props.invalidate();
  });
  return null;
}
