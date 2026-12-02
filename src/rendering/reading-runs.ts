import { cellStyleAt, type CellStyleRun } from './standoff-styles';
import { classesAt, type ClassRun } from './range-rendering';

/** Keep native code-point boundaries while letting the browser shape a whole
 * run. DOM Range offsets are UTF-16; astral characters occupy two units. */
export function readingRuns(text: string, styles: readonly CellStyleRun[], classes: readonly ClassRun[]) {
  const offsets = [0];
  for (const character of text) offsets.push(offsets[offsets.length - 1] + character.length);
  const length = offsets.length - 1;
  const starts = [...new Set([0, ...styles.map((s) => s.start), ...classes.map((c) => c.start)])]
    .filter((start) => start < length)
    .sort((a, b) => a - b);
  const runs = starts.map((start, i) => ({
    start,
    text: text.slice(offsets[start], offsets[starts[i + 1] ?? length]),
    style: cellStyleAt(styles, start),
    classes: classesAt(classes, start),
  }));
  function boundary(flow: HTMLElement, index: number, cells: boolean) {
    const at = Math.max(0, Math.min(length, index));
    if (cells && length) {
      const text = flow.children[Math.min(at, length - 1)].firstChild!;
      return { node: text, offset: at === length ? text.textContent!.length : 0 };
    }
    let lo = 0,
      hi = runs.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (runs[mid].start <= at) lo = mid;
      else hi = mid;
    }
    const node = flow.children[lo]?.firstChild;
    return node ? { node, offset: offsets[at] - offsets[runs[lo].start] } : { node: flow, offset: 0 };
  }
  return { runs, length, boundary };
}
