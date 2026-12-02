import { Show, createEffect, createSignal, createUniqueId, onCleanup, type JSX } from 'solid-js';

export function ActionMenu(props: { label: string; trigger: JSX.Element; children: JSX.Element }) {
  const [open, setOpen] = createSignal(false);
  const id = createUniqueId();
  let root!: HTMLDivElement, trigger!: HTMLButtonElement;
  const close = () => { setOpen(false); trigger.focus({ preventScroll: true }); };
  createEffect(() => {
    if (!open()) return;
    root.querySelector<HTMLButtonElement>('.ghost-menu-items button:not(:disabled)')?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => { if (!root.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside, true);
    onCleanup(() => document.removeEventListener('pointerdown', outside, true));
  });
  return <div ref={root} class="ghost-menu" onFocusOut={e => {
    if (e.relatedTarget && !root.contains(e.relatedTarget as Node)) setOpen(false);
  }} onKeyDown={e => {
    if (e.key === 'Escape' && open()) { e.preventDefault(); e.stopPropagation(); close(); }
  }}>
    <button ref={trigger} type="button" class="ghost-menu-trigger" aria-label={props.label}
      aria-expanded={open()} aria-controls={id} onClick={() => setOpen(v => !v)}>{props.trigger}</button>
    <Show when={open()}><div class="ghost-menu-items" role="group" aria-label={props.label} id={id}
      onClick={e => {
        if ((e.target as Element).closest('button')) {
          if (root.contains(document.activeElement) || (root.isConnected && document.activeElement === document.body)) close();
          else setOpen(false);
        }
      }}>{props.children}</div></Show>
  </div>;
}
