import { createSignal } from 'solid-js';

function stored(key: string) {
  try { return localStorage.getItem('mutable.drawer.' + key); } catch { return null; }
}
export function savePreference(key: string, value: string) {
  try { localStorage.setItem('mutable.drawer.' + key, value); } catch { /* Optional browser storage. */ }
}
export function preferredExtent(key: string, dimension: string, initial: number) {
  const height = Number(stored(key + '.' + dimension));
  return Number.isFinite(height) && height >= 90 ? height : initial;
}
function togglePreference(key: string) {
  const [get, set] = createSignal(stored(key) !== 'false');
  return { get, set(value: boolean) { set(value); savePreference(key, String(value)); } };
}
const storedDelay = stored('delay');
const [hoverDelay, setDelay] = createSignal(storedDelay !== null && Number.isFinite(Number(storedDelay))
  ? Math.max(0,Math.min(1000,Number(storedDelay))) : 250);
export const dockNoteDrawers = togglePreference('dockNotes');
export const threadPreferences = {
  threads: togglePreference('threads'), highlights: togglePreference('highlights'),
  indicators: togglePreference('indicators'), animate: togglePreference('animate'),
  delay: hoverDelay,
  setDelay(value: number) {
    if (!Number.isFinite(value)) return;
    const delay = Math.max(0,Math.min(1000,value));
    setDelay(delay); savePreference('delay',String(delay));
  },
};
