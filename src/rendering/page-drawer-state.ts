import { createSignal, type Signal } from 'solid-js';
import type { BlockNode } from '../block-tree/types';
import type { ReactiveEditor } from '../reactive-editor/editor';
import type { LiminalEdge } from '../features/liminal/model';

export type DrawerKind = 'ghosts' | LiminalEdge;
export interface PageDrawer {
  page: BlockNode;
  kind: DrawerKind;
  layer: HTMLElement;
  close: () => void;
  select: (kind: DrawerKind) => void;
}
const drawers = new WeakMap<BlockNode, Signal<PageDrawer | undefined>>();
export function pageDrawer(doc: BlockNode) {
  let value = drawers.get(doc);
  if (!value) drawers.set(doc, value = createSignal<PageDrawer>());
  return value;
}

type DrawerOpener = (owner: BlockNode, kind: DrawerKind) => boolean;
const openers = new WeakMap<ReactiveEditor, Set<DrawerOpener>>();

export function registerDrawerOpener(editor: ReactiveEditor, open: DrawerOpener) {
  let registered = openers.get(editor);
  if (!registered) openers.set(editor, registered = new Set());
  registered.add(open);
  return () => registered.delete(open);
}

export function openDrawerForPage(editor: ReactiveEditor, owner: BlockNode, kind: DrawerKind) {
  for (const open of openers.get(editor) ?? []) if (open(owner, kind)) return true;
  return false;
}
