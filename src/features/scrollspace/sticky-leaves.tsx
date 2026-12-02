import { createEffect, createMemo, createSignal, onCleanup, onMount, Show } from 'solid-js';
import type { RetainedDocumentSession } from '../../application/document-sessions';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import { useReactiveView } from '../../reactive-editor/context';
import { installPassiveInput } from '../../runtime/passive-presentation';
import { BlockContextMenuLayer } from '../../rendering/block-context-menu';
import { BlockOutlet } from '../../rendering/block-outlet';
import type { StickyPresentation } from './manifest';

export const noteLayoutDiagnostics = new WeakMap<HTMLElement, { passes: number; rows: number }>();
export interface LeafRow {
  key: string;
  top: number;
  bottom: number;
}
export function leafBreaks(rows: readonly LeafRow[], height: number) {
  const leaves: { top: number; bottom: number; keys: string[] }[] = [];
  for (const row of rows) {
    if (row.bottom - row.top > height + 0.5) return;
    let leaf = leaves.at(-1);
    if (!leaf || row.bottom - leaf.top > height + 0.5)
      leaves.push((leaf = { top: row.top, bottom: row.bottom, keys: [] }));
    leaf.bottom = row.bottom;
    leaf.keys.push(row.key);
  }
  return leaves;
}

/** Keep the native occurrence mounted. A leaf is a window on complete rows.
 * A row which cannot fit gets its full native writing surface. */
export function StickyLeaves(p: {
  editor: ReactiveEditor;
  session: RetainedDocumentSession;
  note: StickyPresentation;
  scale(): number;
  inert?: boolean;
  bookmark(): string | undefined;
  remember(id: string): void;
}) {
  const { session, editor } = p;
  const view = useReactiveView();
  const diagnostics = { passes: 0, rows: 0 };
  let content!: HTMLDivElement,
    frame = 0,
    composing = false,
    waiting = false;
  const [page, turn] = createSignal(0),
    [expanded, expand] = createSignal(false);
  const [pages, setPages] = createSignal<ReturnType<typeof leafBreaks>>([]);
  const root = () => session.projection.node(session.rootKey);
  const keys = createMemo(() => [session.rootKey, ...(root()?.children ?? [])]);
  const capacity = () => p.note.leafHeight - 84;
  const finite = () => !!pages()?.length && !expanded();
  const current = createMemo(() => pages()?.[Math.min(page(), (pages()?.length ?? 1) - 1)]);
  const observed = new Map<string, Element>();
  const [pinned, pin] = createSignal(false);
  let observer: ResizeObserver | undefined;
  let restored = false;
  function follow(key?: string) {
    if (!key || composing) return;
    const n = pages()?.findIndex((leaf) => leaf.keys.includes(key)) ?? -1;
    if (n >= 0) turn(n);
  }
  function measure() {
    frame = 0;
    if (composing) {
      waiting = true;
      return;
    }
    if (!content?.isConnected) return;
    diagnostics.passes++;
    const nodes = keys(),
      rows: LeafRow[] = [];
    let eligible = nodes.length <= 64;
    const origin = content.getBoundingClientRect(),
      scale = p.scale();
    for (const key of nodes) {
      if (!eligible) break;
      const node = session.projection.node(key),
        mount = editor.mounts.get(key);
      if (
        node?.viewType !== 'standoff-editor-block' ||
        !mount ||
        (key !== session.rootKey && node.children.length) ||
        Object.keys(node.ownedRelations).length
      ) {
        eligible = false;
        break;
      }
      const el = mount.focusElement.closest('.reactive-standoff-surface');
      if (!el) {
        eligible = false;
        break;
      }
      diagnostics.rows++;
      const rect = el.getBoundingClientRect();
      rows.push({ key, top: (rect.top - origin.top) / scale, bottom: (rect.bottom - origin.top) / scale });
    }
    const previous = current()?.keys[0];
    const next = eligible ? leafBreaks(rows, capacity()) : undefined;
    setPages(next);
    const focused = editor.mounts.resolveElement(document.activeElement)?.nodeKey;
    const saved = !restored && next?.length ? p.bookmark() : undefined;
    const anchor = saved && nodes.find((k) => session.projection.node(k)?.payload.id === saved);
    follow(focused && nodes.includes(focused) ? focused : anchor || previous);
    if (next?.length) restored = true;
    turn((n) => Math.max(0, Math.min(n, (next?.length ?? 1) - 1)));
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(measure);
  }
  onMount(() => {
    createEffect(() => {
      if (view.passive && content.ownerDocument.defaultView)
        onCleanup(installPassiveInput(content.ownerDocument.defaultView));
    });
    noteLayoutDiagnostics.set(content, diagnostics);
    observer = new ResizeObserver(schedule);
    observer.observe(content);
    const observe = (key: string) => {
      const el = editor.mounts.get(key)?.focusElement.closest('.reactive-standoff-surface');
      if (el && observed.get(key) !== el) {
        const old = observed.get(key);
        if (old) observer!.unobserve(old);
        observed.set(key, el);
        observer!.observe(el);
      }
    };
    const stop = editor.mounts.subscribe(
      (key, handle) => {
        if (session.projection.node(key)) {
          observe(key);
          schedule();
        }
      },
      (key) => {
        const el = observed.get(key);
        if (el) {
          observer!.unobserve(el);
          observed.delete(key);
          schedule();
        }
      },
    );
    createEffect(() => {
      keys().forEach(observe);
      capacity();
      schedule();
    });
    document.fonts?.addEventListener('loadingdone', schedule);
    onCleanup(() => {
      stop();
      observer?.disconnect();
      cancelAnimationFrame(frame);
      document.fonts?.removeEventListener('loadingdone', schedule);
    });
  });
  createEffect(() => {
    const key = current()?.keys[0],
      id = key && session.projection.node(key)?.payload.id;
    if (typeof id === 'string') p.remember(id);
  });
  createEffect(()=>{current();expanded();if(content && editor.features.spatialTethers)content.dispatchEvent(new CustomEvent('note-face-layout',{bubbles:true}));});
  const count = () => pages()?.length ?? 1;
  const label = () =>
    p.note.continuation === 'cascading'
      ? 'Leaf ' + (page() + 1) + ' of ' + count()
      : 'Leaf ' +
        (Math.floor(page() / 2) + 1) +
        ' of ' +
        Math.ceil(count() / 2) +
        ' · ' +
        (page() % 2 ? 'Reverse' : 'Front');
  return (
    <div
      class="sticky-writing"
      data-sticky-root={session.rootKey}
      data-finite={finite()}
      data-pages={count()}
      data-stack={(pages()?.length ?? 0) > 1 && !expanded()}
      onFocusIn={(e) => follow(editor.mounts.resolveElement(e.target)?.nodeKey)}
      onCompositionStart={() => {
        composing = true;
        pin(true);
      }}
      onCompositionEnd={() => {
        composing = false;
        pin(false);
        if (waiting) {
          waiting = false;
          schedule();
        }
      }}
    >
      <div class="sticky-aperture" style={{ height: finite() ? capacity() + 'px' : undefined }}>
        <div
          class="sticky-cut"
          style={{ height: finite() ? current()!.bottom - current()!.top + 'px' : undefined }}
        >
          <div
            class="sticky-content" inert={p.inert}
            data-native-passive={view.passive ? '' : undefined}
            ref={content}
            style={{ transform: finite() ? 'translateY(-' + current()!.top + 'px)' : undefined }}
          >
            <BlockOutlet nodeKey={session.rootKey} />
          </div>
        </div>
      </div>
      <Show when={editor.features.spatialTethers && !view.passive}><BlockContextMenuLayer editor={editor} viewId={session.projection.viewId}/></Show>
      <footer>
        <Show
          when={finite()}
          fallback={<span>{pages() ? 'Unfurled' : 'Unfurled · content exceeds a leaf'}</span>}
        >
          <button
            type="button"
            aria-label="Previous note face"
            disabled={pinned() || page() === 0}
            onClick={() => turn((n) => n - 1)}
          >
            ‹
          </button>
          <span aria-live="polite">{label()}</span>
          <button
            type="button"
            aria-label={p.note.continuation === 'cascading' ? 'Next leaf' : 'Turn leaf'}
            disabled={pinned() || page() + 1 >= count()}
            onClick={() => turn((n) => n + 1)}
          >
            ›
          </button>
          <Show when={p.note.continuation === 'front-and-back' && page() > 0}>
            <button onClick={() => turn(0)}>First front</button>
          </Show>
        </Show>
        <Show when={pages()?.length}>
          <button onClick={() => expand(!expanded())}>{expanded() ? 'Read leaves' : 'Unfurl'}</button>
        </Show>
      </footer>
    </div>
  );
}
