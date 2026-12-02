import type { ReactiveEditor } from '../../reactive-editor/editor';
import type { CodexFeature } from '../../feature-api';
import type { BlockMenuItem } from '../../runtime/block-menu-types';
import { isPortalTarget, type PortalTarget } from './model';
import { readAsyncClipboard, writeAsyncClipboard, canWriteAsync } from '../../interchange/transport';

const commands = {
  create: 'Create Portal from Block',
  copy: 'Copy as Portal',
  paste: 'Paste Portal',
};
import type { TextRangeSnapshot } from '../../runtime/text-ranges';
type BoundedAction = 'createSelection' | 'copySelection' | 'createSection' | 'copySection';
type Action = BoundedAction | keyof typeof commands;
type Host = {
  documentId: string;
  canWrite(): boolean;
  run(action: Action, key: string, ranges?: readonly TextRangeSnapshot[]): Promise<void>;
};
const hosts = new WeakMap<ReactiveEditor, Map<string, Host>>();
export function registerPortalContext(editor: ReactiveEditor, owner: string, host: Host) {
  let map = hosts.get(editor);
  if (!map) {
    map = new Map();
    hosts.set(editor, map);
  }
  map.set(owner, host);
  return () => {
    if (map.get(owner) === host) map.delete(owner);
  };
}

function hostFor(editor: ReactiveEditor, key: string) {
  const session = editor.documentSessions?.forNode(key);
  const kind = session?.host.port?.kind;
  if (!session || !session.host.activity().visible || editor.node(key)?.viewType !== 'standoff-editor-block') return;
  if (kind !== 'flint-tab' && !(kind === 'scrollspace' && editor.features.scrollPortals)) return;
  const host = hosts.get(editor)?.get(session.host.ownerKey);
  if (kind === 'scrollspace' && session.sourceDocumentId !== host?.documentId) return;
  return host;
}
/** Resolve the handle selection here. Capture text ranges only on explicit creation. */
export function selectedPortalAction(editor: ReactiveEditor, key: string) {
  if (!editor.features.contextualPortals || !editor.features.flintPortals) return;
  if (!key || editor.blockSelection.state.leadKey !== key || !editor.blockSelection.isSelected(key)) return;
  const host = hostFor(editor, key);
  if (!host?.canWrite()) return;
  const items = editor.blockSelection.state.items;
  if (items.length === 1) return {label:'Create Portal', run:() => host.run('create', key)};
  if (!editor.features.boundedPortals || items.length > 64) return;
  const first = editor.repository.locationOf(items[0].placementKey);
  if (first?.slot.kind !== 'children' || first.index === undefined) return;
  const siblings = editor.repository.state.contents[first.ownerContentKey]?.children;
  if (!items.every((item,i) => siblings?.[first.index! + i] === item.placementKey && hostFor(editor,item.nodeKey) === host)) return;
  return {label:'Create Section Portal', run:() => {
    const ranges = items.map(item => editor.textRanges.snapshot(item.nodeKey, 0, editor.node(item.nodeKey)!.inlineContent.length));
    return host.run('createSection', key, ranges);
  }};
}
export function portalCreationFeature(editor: ReactiveEditor): CodexFeature {
  return {
    id: 'contextual-portals',
    activate(scope) {
      for (const action of Object.keys(commands) as (keyof typeof commands)[]) {
        scope.own(
          editor.commandRegistry.register(
            {
              id: 'portal.' + action,
              label: commands[action],
              canExecute: ({ targetKey }) => {
                const host = hostFor(editor, targetKey);
                return !!host && (action === 'copy' || host.canWrite());
              },
              execute: ({ targetKey }) => hostFor(editor, targetKey)?.run(action, targetKey),
            },
            scope.owner,
          ),
        );
      }
    },
  };
}
export function portalActions(
  editor: ReactiveEditor,
  key: string,
  selection?: { anchor: number; head: number },
): BlockMenuItem[] {
  if (!editor.features.contextualPortals || !editor.features.flintPortals) return [];
  const context = { targetKey: key, args: undefined };
  const bounded: BlockMenuItem[] = [];
  const host = hostFor(editor, key);
  if (editor.features.boundedPortals && host) {
    const cross = editor.crossText.range();
    const blocks = editor.blockSelection.state.items;
    const selectedBlocks =
      blocks.length > 1 &&
      blocks.length <= 64 &&
      blocks.every(
        (b) =>
          b.type === 'standoff-editor-block' &&
          editor.node(b.nodeKey)?.inlineContent.length &&
          hostFor(editor, b.nodeKey) === host,
      ) &&
      blocks.some((b) => b.nodeKey === key);
    const ranges = selectedBlocks
      ? blocks.map((b) =>
          editor.textRanges.snapshot(b.nodeKey, 0, editor.node(b.nodeKey)!.inlineContent.length),
        )
      : cross
        ? editor.crossText
            .resolve(cross.anchor, cross.head)
            .filter((s) => s.end > s.start)
            .map((s) => editor.textRanges.snapshot(s.nodeKey, s.start, s.end))
        : selection && selection.head !== selection.anchor
          ? [
              editor.textRanges.snapshot(
                key,
                Math.min(selection.head, selection.anchor),
                Math.max(selection.head, selection.anchor),
              ),
            ]
          : [];
    if (
      ranges.length &&
      ranges.length <= 64 &&
      ranges.some((r) => r.nodeKey === key) &&
      ranges.every((r) => hostFor(editor, r.nodeKey) === host)
    ) {
      const section = ranges.length > 1;
      if (host.canWrite())
        bounded.push({
          label: section ? 'Create Section Portal' : 'Create Portal from Selection',
          run: () => host.run(section ? 'createSection' : 'createSelection', key, ranges),
        });
      bounded.push({
        label: section ? 'Copy Section as Portal' : 'Copy Selection as Portal',
        run: () => host.run(section ? 'copySection' : 'copySelection', key, ranges),
      });
    }
  }
  return bounded.concat(
    (Object.keys(commands) as (keyof typeof commands)[])
      .filter((action) => editor.commandRegistry.canExecute('portal.' + action, context))
      .map((action) => ({
        label: commands[action],
        run: async () => {
          await editor.commandRegistry.execute('portal.' + action, context);
        },
      })),
  );
}

// A portable text URL remains usable on browsers that only support plain text.
// Ordinary paste inserts literal text. Only the explicit command decodes the selector.
const prefix = 'mutable-portal:';
export function portalLink(target: PortalTarget) {
  if (!isPortalTarget(target)) throw Error('Invalid Portal selector.');
  const text =
    prefix +
    encodeURIComponent(
      JSON.stringify({ kind: 'mutable/portal-reference', schemaVersion: target.scope ? 2 : 1, target }),
    );
  if (text.length > 16384) throw Error('Portal reference exceeds the clipboard limit.');
  return text;
}
export function parsePortalLink(input: string): PortalTarget {
  const text = input.trim();
  if (text.length > 16384 || !text.startsWith(prefix))
    throw Error('Clipboard does not contain a supported Portal reference.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeURIComponent(text.slice(prefix.length)));
  } catch {
    throw Error('Invalid Portal reference encoding.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw Error('Invalid Portal reference.');
  const data = parsed as Record<string, unknown>;
  if (
    data.kind !== 'mutable/portal-reference' ||
    data.schemaVersion !== ((data.target as PortalTarget)?.scope ? 2 : 1) ||
    Object.keys(data).some((k) => !['kind', 'schemaVersion', 'target'].includes(k)) ||
    !isPortalTarget(data.target)
  )
    throw Error('Unsupported Portal reference or selector.');
  return data.target;
}
export async function copyPortal(target: PortalTarget) {
  const text = portalLink(target);
  if (canWriteAsync()) await writeAsyncClipboard({ 'text/plain': text });
  else await navigator.clipboard.writeText(text);
}
export async function readPortal() {
  const text =
    typeof navigator.clipboard?.read === 'function'
      ? (await readAsyncClipboard())['text/plain']
      : await navigator.clipboard.readText();
  return parsePortalLink(text ?? '');
}
