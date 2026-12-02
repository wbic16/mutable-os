// Isolated spatial lifetime experiment. No product manifest or desktop commands depend on it.
import { createMemo, createSignal, For, onCleanup } from 'solid-js';
import { render } from 'solid-js/web';
import { ReactiveViewProvider } from '../../src/reactive-editor/context';
import { RetainedDocumentHost } from '../../src/rendering/retained-document-view';
import { BlockOutlet } from '../../src/rendering/block-outlet';
import type { RetainedDocumentSession } from '../../src/application/document-sessions';
import type { ReactiveEditor } from '../../src/reactive-editor/editor';
import type { BlockTreeProjection } from '../../src/block-tree/projection';

type Surface = { id: string; resourceId: string; x: number; y: number };
type Point = { x: number; y: number };
const width = 640,
  height = 320;
function intersects(surface: Surface, camera: Point) {
  return (
    surface.x < camera.x + width &&
    surface.x + width > camera.x &&
    surface.y < camera.y + height &&
    surface.y + height > camera.y
  );
}

export function prototype(editor: ReactiveEditor, workspace: BlockTreeProjection, surfaces: Surface[]) {
  const host = document.createElement('div');
  Object.assign(host.style, {
    position: 'fixed',
    left: '1700px',
    top: '60px',
    width: width + 'px',
    height: height + 'px',
    overflow: 'hidden',
  });
  host.className = 'flint-application';
  document.body.append(host);
  const [camera, setCamera] = createSignal<Point>({ x: 0, y: 0 });
  const [focused, focus] = createSignal<string>(),
    [composition, compose] = createSignal<string>();
  let visibilityPasses = 0,
    generation = 0;
  const sessions = new Map<string, RetainedDocumentSession>();
  const move = (point: Point) => {
    ++generation;
    setCamera(point);
  };
  async function activate(
    id: string,
    placement: string,
    bookmark: { version: number; anchor: number; head: number },
  ) {
    const surface = surfaces.find((s) => s.id === id);
    if (!surface || (composition() && composition() !== id)) return false;
    move(surface);
    const request = generation,
      session = sessions.get(id),
      target = session?.projection.nodeForPlacement(placement);
    if (!session || !target) return false;
    const current = () => request === generation && session.current() && sessions.get(id) === session;
    const supersede = () => {
      ++generation;
    };
    document.addEventListener('focusin', supersede, true);
    document.addEventListener('pointerdown', supersede, true);
    try {
      if (!(await editor.focus.ensureRendered(target.key, current)) || !current()) return false;
    } finally {
      document.removeEventListener('focusin', supersede, true);
      document.removeEventListener('pointerdown', supersede, true);
    }
    const mount = editor.mounts.get(target.key);
    if (!mount?.root.isConnected) return false;
    const same = editor.repository.state.contents[target.contentKey]?.revision === bookmark.version;
    editor.focus.request(target.key, { reason: 'activate-spatial-occurrence', valid: current });
    mount.restoreInlineSelection?.(same ? bookmark : { anchor: 0, head: 0 });
    return true;
  }
  const dispose = render(() => {
    const live = createMemo(() => {
      visibilityPasses++;
      return surfaces.filter(
        (s) => intersects(s, camera()) || s.id === focused() || s.id === composition(),
      );
    });
    function Paper(props: { surface: Surface }) {
      const s = props.surface;
      const source = editor.repository.readCanonicalResourceBoundary(s.resourceId);
      if (source.status !== 'ready') return <div>Source Document unavailable</div>;
      let panel!: HTMLDivElement;
      const updateFocus = () =>
        focus(
          panel.contains(document.activeElement) ? s.id : focused() === s.id ? undefined : focused(),
        );
      onCleanup(() => {
        sessions.delete(s.id);
        if (focused() === s.id) focus(undefined);
        if (composition() === s.id) compose(undefined);
      });
      return (
        <div
          ref={panel}
          role="tabpanel"
          data-prototype-paper={s.id}
          onFocusIn={updateFocus}
          onFocusOut={() => queueMicrotask(updateFocus)}
          onCompositionStart={() => compose(s.id)}
          onCompositionEnd={() =>
            queueMicrotask(() => {
              if (composition() === s.id) compose(undefined);
            })
          }
          style={{
            position: 'absolute',
            left: s.x - camera().x + 'px',
            top: s.y - camera().y + 'px',
            width: width + 'px',
            height: height + 'px',
            overflow: 'auto',
          }}
        >
          <RetainedDocumentHost
            kind="scrollspace"
            ownerKey="culling-experiment"
            slotKey={s.id}
            sourceDocumentId={s.resourceId}
            placement={source.rootPlacementKey}
            selected={true}
            render={(session) => {
              sessions.set(s.id, session);
              return <BlockOutlet nodeKey={session.rootKey} />;
            }}
          />
        </div>
      );
    }
    return (
      <ReactiveViewProvider editor={editor} projection={workspace}>
        <For each={live()}>{(surface) => <Paper surface={surface} />}</For>
      </ReactiveViewProvider>
    );
  }, host);
  return {
    move,
    activate,
    host,
    visibilityPasses: () => visibilityPasses,
    close() {
      ++generation;
      dispose();
      host.remove();
    },
  };
}
