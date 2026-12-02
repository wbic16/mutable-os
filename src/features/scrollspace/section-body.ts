import { createContext } from 'solid-js';
/** Only the Document and its body Pages are partitioned. Owned Drawers retain their normal controls. */
export const SectionBody = createContext<(parent: string, keys: readonly string[]) => readonly string[]>();
