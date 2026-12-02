import { createContext } from 'solid-js';

/** Only unfurled occurrences allocate additional world-space paper. */
export const PaperMargins = createContext<(page: string, left: number, right: number) => void>();
