import type { PaperDetail } from '../../rendering/block-render-geometry';

/** Thresholds are effective CSS pixels of type. Projected work raises the
 * thresholds under load; the distinct entry/exit bands prevent zoom chatter. */
export function paperDetail(
  previous: PaperDetail,
  pixels: number,
  documents: number,
  blocks: number,
  annotationsPerBlock = 0,
): PaperDetail {
  const pressure = Math.min(2, Math.max(1, documents / 4, blocks / 32, annotationsPerBlock / 12));
  const proxy = (previous === 'proxy' ? 5.6 : 4.7) * pressure;
  if (pixels < proxy) return 'proxy';
  const interactive = (previous === 'live' ? 8.2 : 9.7) * Math.min(1.3, pressure);
  return pixels < interactive ? 'text' : 'live';
}
