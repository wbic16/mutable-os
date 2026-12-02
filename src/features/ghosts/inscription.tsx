import type { BlockNode } from '../../block-tree/types';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import { contentSlice, inlineText } from '../../block-tree/inline-sequence';
import { Show } from 'solid-js';
import { BlockOutlet } from '../../rendering/block-outlet';

const dates = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export function retirementDate(value: string) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? dates.format(time) : undefined;
}
export function RetirementDate(props: { value: string }) {
  return <Show when={retirementDate(props.value)}>{label =>
    <time dateTime={props.value}>Retired {label()}</time>}
  </Show>;
}

export function GhostMark() {
  return <svg class="ghost-mark" width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="m9 2 6.5 8L9 18l-6.5-8L9 2Z" stroke="currentColor" stroke-width="1.5"/>
    <path d="m13 3 5.5 7-5.5 7" stroke="currentColor" stroke-opacity=".55" stroke-width="1.25"/>
  </svg>;
}

/** The outlet owns the original occurrence, including its annotations and input protections. */
export function GhostBlockContent(props: { nodeKey: string; onHover: (value: boolean) => void }) {
  return <div class="ghost-inscription" onPointerEnter={() => props.onHover(true)} onPointerLeave={() => props.onHover(false)}><BlockOutlet nodeKey={props.nodeKey}/></div>;
}

export function preview(editor: ReactiveEditor, node: BlockNode, limit = 80) {
  const state = editor.repository.readState(),
    record = state.contents[node.contentKey];
  return inlineText(contentSlice(state, record, 0, limit));
}
