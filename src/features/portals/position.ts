// Called once per creation. Compare two margins and the free slots below visible
// panels, using host-local pixels even when the desktop is scaled.
export function initialPortalPosition(layer: HTMLElement, source?: Element) {
  const box = layer.getBoundingClientRect(),
    scale = box.width / (layer.clientWidth || 1) || 1;
  const at = source?.getBoundingClientRect(),
    width = Math.min(340, Math.max(220, layer.clientWidth - 16));
  // The body scrolls at 30vh. Reserve the header, padding and border before
  // mounting the new paragraph, including for a source near the bottom edge.
  const viewportHeight = layer.ownerDocument?.defaultView?.innerHeight ?? layer.clientHeight;
  const height = Math.min(Math.ceil(viewportHeight * 0.3) + 72, layer.clientHeight);
  const maxX = Math.max(0, layer.clientWidth - width - 8),
    maxY = Math.max(0, layer.clientHeight - height - 8);
  const clamp = (y: number) => Math.round(Math.max(0, Math.min(maxY, y)));
  const anchor = clamp(at ? (at.top - box.top) / scale : 16);
  const panels = Array.from(layer.querySelectorAll<HTMLElement>('article.flint-portal'), (p) => ({
    x: p.offsetLeft,
    y: p.offsetTop,
    w: p.offsetWidth,
    h: p.offsetHeight,
  }));
  const xs = [Math.min(8, maxX), maxX];
  const left = at ? (at.left - box.left) / scale : 0,
    right = at ? (at.right - box.left) / scale : 0;
  const top = at ? (at.top - box.top) / scale : anchor;
  const bottom = at ? (at.bottom - box.top) / scale : anchor;
  const ys = [
    anchor,
    clamp(bottom + 8),
    clamp(top - height - 8),
    ...panels.flatMap((p) => [clamp(p.y + p.h + 8), clamp(p.y - height - 8)]),
  ];
  let best = { x: xs[0], y: anchor, width },
    score = Infinity;
  for (const x of xs)
    for (const y of ys) {
      const overlap = panels.reduce(
        (sum, p) =>
          sum +
          Math.max(0, Math.min(x + width, p.x + p.w) - Math.max(x, p.x)) *
            Math.max(0, Math.min(y + height, p.y + p.h) - Math.max(y, p.y)),
        0,
      );
      const textCover = Math.max(0, Math.min(x + width, right) - Math.max(x, left));
      const cost =
        overlap * 1000 +
        textCover * Math.max(0, Math.min(y + height, bottom) - Math.max(y, top)) +
        Math.abs(y - anchor);
      if (cost < score) {
        score = cost;
        best = { x, y, width };
      }
    }
  return best;
}
