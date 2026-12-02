import type { createCanvasInteractions } from '../canvas/interactions';
type CameraInput = Pick<ReturnType<typeof createCanvasInteractions>, 'pinch' | 'wheel'>;
type WebKitGesture = MouseEvent & { scale: number };

/** Both event streams feed the same frame-batched, pointer-anchored camera. */
export function attachScrollTrackpad(port: HTMLElement, input: CameraInput, parentScale?: () => number) {
  let previousScale: number | undefined;
  function anchor(event: MouseEvent) {
    const rect = port.getBoundingClientRect(), outer = parentScale?.() ?? 1;
    return {
      x: (Number.isFinite(event.clientX) ? event.clientX - rect.left : rect.width / 2) / outer,
      y: (Number.isFinite(event.clientY) ? event.clientY - rect.top : rect.height / 2) / outer,
    };
  }
  function wheel(event: WheelEvent) {
    if (event.metaKey || event.defaultPrevented) return;
    if (!event.ctrlKey && previousScale === undefined) {
      // Give an unmodified swipe to the Space even over a locally scrollable paper.
      if (!event.altKey && !event.shiftKey) input.wheel(event);
      return;
    }
    // A browser emitting both streams must apply each scale change only once.
    if (previousScale === undefined) {
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? port.clientHeight : 1;
      if (!input.pinch(Math.exp(-event.deltaY * unit / 100), anchor(event))) return;
    }
    event.preventDefault();
  }
  function gesture(event: Event) {
    const sample = event as WebKitGesture;
    if (event.defaultPrevented || !Number.isFinite(sample.scale) || sample.scale <= 0) return;
    if (event.type !== 'gesturestart' && previousScale === undefined) return;
    const factor = event.type === 'gesturestart' ? 1 : sample.scale / previousScale!;
    if (input.pinch(factor, anchor(sample))) {
      previousScale = sample.scale;
      event.preventDefault();
    }
  }
  function reset() { previousScale = undefined; }
  function end(event: Event) { gesture(event); reset(); }
  const options = { passive: false };
  port.addEventListener('wheel', wheel, options);
  port.addEventListener('gesturestart', gesture, options);
  port.addEventListener('gesturechange', gesture, options);
  port.addEventListener('gestureend', end, options);
  window.addEventListener('blur', reset);
  return () => {
    port.removeEventListener('wheel', wheel);
    port.removeEventListener('gesturestart', gesture);
    port.removeEventListener('gesturechange', gesture);
    port.removeEventListener('gestureend', end);
    window.removeEventListener('blur', reset);
  };
}
