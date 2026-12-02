// Fit is an explicit, one-shot visual preview. Its bitmap is bounded by the
// visible screen. Neither the editor scrollport nor the virtualiser is resized.
export function drawDocumentOverview(paper: HTMLElement, zoom: number) {
  const canvas = document.createElement('canvas');
  const width = paper.offsetWidth, height = paper.offsetHeight;
  const pixels = zoom * Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(width * pixels));
  canvas.height = Math.max(1, Math.round(height * pixels));
  canvas.style.aspectRatio = width + ' / ' + height;
  canvas.style.setProperty('--paper-aspect', String(width / height));
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Fitted document preview');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The document preview is unavailable in this browser.');
  ctx.scale(canvas.width / width, canvas.height / height);
  const origin = paper.getBoundingClientRect(), scale = origin.width / width;
  const box = (element: HTMLElement) => {
    const r = element.getBoundingClientRect();
    return { x: (r.left - origin.left) / scale, y: (r.top - origin.top) / scale,
      w: r.width / scale, h: r.height / scale };
  };

  // The virtualiser already knows the estimated/measured run of paragraphs.
  // Sample that run at preview resolution without materialising offscreen text.
  const virtuals = paper.querySelectorAll<HTMLElement>('[data-virtual-text-flow]');
  for (const flow of virtuals) {
    const {x,y,w,h} = box(flow), rowAt = virtualOverviewRows.get(flow);
    if (!rowAt || h <= 0) continue;
    ctx.fillStyle = '#68645d';
    const step = 1 / pixels;
    for (let offset = 0; offset < h;) {
      const row = rowAt(offset);
      if (!row) break;
      const lineHeight = Math.max(16, step);
      const bottom = Math.min(h, row.end);
      for (let line = Math.max(offset, row.start); line < bottom; line += lineHeight) {
        ctx.fillRect(x, y + line, w * .94, Math.min(bottom - line, lineHeight * .48));
      }
      offset = Math.max(bottom + row.gap, offset + step);
    }
  }

  // Use the retained blocks' real positions and type styles. At reading-like
  // preview sizes the bitmap contains actual text. Embedded controls are silhouettes.
  const blocks = paper.querySelectorAll<HTMLElement>('.reactive-standoff-flow,textarea,.cm-editor,img,video,iframe');
  for (const element of blocks) {
    const {x,y,w,h} = box(element);
    if (!w || !h) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x,y,w,h);
    ctx.clip();
    ctx.clearRect(x,y,w,h);
    if (element.matches('.reactive-standoff-flow,textarea')) {
      const style = getComputedStyle(element);
      const fontSize = parseFloat(style.fontSize) || 16;
      const leading = parseFloat(style.lineHeight) || fontSize * 1.4;
      ctx.font = [style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ');
      ctx.fillStyle = style.color;
      const value = element instanceof HTMLTextAreaElement ? element.value : element.textContent ?? '';
      let line = '', baseline = y + (leading + fontSize * .7) / 2;
      for (const word of value.split(/\s+/u)) {
        const next = line ? line + ' ' + word : word;
        if (line && ctx.measureText(next).width > w) {
          ctx.fillText(line,x,baseline,w);
          baseline += leading;
          if (baseline > y+h+fontSize/2) break;
          line = word;
        } else line = next;
      }
      if (line) ctx.fillText(line,x,baseline,w);
    } else {
      ctx.fillStyle = '#d3cfc8';
      ctx.fillRect(x,y,w,h);
    }
    ctx.restore();
  }
  return canvas;
}

/** Occurrence-local lookup of TanStack's existing cached bounds, in flow units. */
export const virtualOverviewRows = new WeakMap<HTMLElement, (offset: number) =>
  {start: number; end: number; gap: number} | undefined>();
