import { createContext } from 'solid-js';
import type { CellStyleRun } from './standoff-styles';
import type { VisualFragment } from './decorations';

export type PaperDetail = 'live' | 'text' | 'proxy';
export interface PaperRendering {
  detail(): PaperDetail;
  active?(): boolean;
  sample?(content: string, fontSize: number, annotations: number): void;
}
export const PaperDetailContext = createContext<PaperRendering>();

/** Range fragments are in reading order. Union vertically overlapping glyphs
 * on a baseline, including smaller superscripts and RTL fragments. */
export function visualLines(fragments: readonly VisualFragment[], preserveGaps = false): VisualFragment[] {
  const lines: VisualFragment[] = [];
  for (const box of [...fragments].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (box.width <= 0 || box.height <= 0) continue;
    const line = lines.at(-1);
    const bottom = box.y + box.height;
    if (
      line &&
      (!preserveGaps || (box.x <= line.x + line.width + 1 && box.x + box.width >= line.x - 1)) &&
      Math.min(bottom, line.y + line.height) - Math.max(box.y, line.y) >=
        Math.min(line.height, box.height) * 0.45
    ) {
      const right = Math.max(line.x + line.width, box.x + box.width);
      const floor = Math.max(line.y + line.height, bottom);
      line.x = Math.min(line.x, box.x);
      line.y = Math.min(line.y, box.y);
      line.width = right - line.x;
      line.height = floor - line.y;
    } else lines.push({ ...box });
  }
  return lines;
}

export function lineInk(lines: readonly VisualFragment[]) {
  return lines
    .map(({ x, y, width, height }) => {
      const thickness = height * 0.29;
      return `M${x},${y + height * 0.45}h${width}v${thickness}h${-width}Z`;
    })
    .join('');
}

export function layoutStyleChanges(runs: readonly CellStyleRun[]) {
  const changes: [number, string][] = [];
  let previous = '[]';
  for (const { start, style } of runs) {
    const metrics = Object.entries(style)
      .filter(([name]) =>
        /font|spacing|vertical|display|white-space|transform|line-height|padding|margin|word-break/.test(
          name,
        ),
      )
      .sort(([a], [b]) => a.localeCompare(b));
    const signature = JSON.stringify(metrics);
    if (signature === previous) continue;
    changes.push([start, signature]);
    previous = signature;
  }
  return changes;
}

const fontGenerations = new WeakMap<Document, { generation: number }>();

/** Session cache of unscaled geometry only. A content occurrence may be
 * re-mounted at another width or with a different inherited type style. */
export class BlockRenderGeometry {
  private entries = new Map<
    string,
    {
      stamp: string;
      height: number;
      lines: VisualFragment[];
      path: string;
      ranges: Record<string, VisualFragment[]>;
    }
  >();
  readonly diagnostics = { hits: 0, builds: 0, replacements: 0 };
  fontGeneration(document: Document) {
    let state = fontGenerations.get(document);
    if (!state) {
      const entry = { generation: 0 };
      document.fonts?.addEventListener('loadingdone', () => entry.generation++);
      fontGenerations.set(document, entry);
      state = entry;
    }
    return state.generation;
  }
  valid(key: string, stamp: string) {
    return this.entries.get(key)?.stamp === stamp;
  }
  get(key: string, stamp: string, height: number, read: () => VisualFragment[]) {
    const prior = this.entries.get(key);
    if (prior?.stamp === stamp) {
      this.diagnostics.hits++;
      return prior;
    }
    const lines = visualLines(read());
    const result = {
      stamp,
      height,
      lines,
      path: lineInk(lines),
      ranges: Object.create(null) as Record<string, VisualFragment[]>,
    };
    this.entries.delete(key);
    this.entries.set(key, result);
    if (this.entries.size > 4096) this.entries.delete(this.entries.keys().next().value!);
    this.diagnostics.builds++;
    if (prior) this.diagnostics.replacements++;
    return result;
  }
}
