import { createEffect, createSignal, onCleanup, Show, untrack } from 'solid-js';
import type { RetainedDocumentSession } from '../../application/document-sessions';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import { threadCurve } from '../folio/threads';
import { noteRange } from '../liminal/anchors';
import type { StickyPresentation } from './manifest';

export function passageParts(session: RetainedDocumentSession | undefined, note: StickyPresentation) {
  const entries = session?.projection.noteSources?.entries(note.noteId);
  return Object.entries(entries ?? {})
    .flatMap(([content, parts]) => {
      return session!.projection
        .nodesForContent(content)
        .flatMap((node) => parts.map((p) => ({ key: node.key, id: p.id, passage: p.passage })));
    })
    .sort((a, b) => Number(b.passage === note.passageId) - Number(a.passage === note.passageId));
}
export function StickyAssociation(p: {
  editor: ReactiveEditor;
  note: StickyPresentation;
  session(): RetainedDocumentSession | undefined;
  article(): HTMLElement;
  scale(): number;
  invalidate(): unknown;
  align(y: number): void;
  reveal(): void;
  relink(): void;
}) {
  const [path, draw] = createSignal(''),
    [message, status] = createSignal('Reveal passage');
  const [hot, emphasise] = createSignal(false);
  const layer = 'sticky:' + crypto.randomUUID();
  createEffect(() => {
    const session = p.session(),
      parts = passageParts(session, p.note),
      note = p.note,
      article = p.article();
    p.invalidate();
    if (!article || !session || !parts.length) {
      draw('');
      status(session ? 'Passage unavailable' : 'Reveal passage');
      return;
    }
    const paper = session.element.closest<HTMLElement>('.space-sheet');
    if (!paper) return;
    let frame = 0,
      marker: HTMLElement | undefined,
      choice: (typeof parts)[number] | undefined,
      hover = false;
    function highlight(on: boolean) {
      hover = on;
      emphasise(on);
      article.toggleAttribute('data-linked-focus', on);
      p.editor.decorations.disposeSession(layer);
      if (!on || !choice) return;
      const range = noteRange(p.editor, choice.key, choice.id, note.noteId);
      if (range && range.end > range.start)
        p.editor.decorations.attachRanges(layer, [
          p.editor.textRanges.snapshot(choice.key, range.start, range.end),
        ]);
    }
    const enter = () => highlight(true),
      leave = () => highlight(false);
    function layout() {
      frame = 0;
      const candidates = parts.map((part) => ({
        part,
        mark: p.editor.mounts
          .get(part.key)
          ?.focusElement.querySelector<HTMLElement>('[data-liminal-segment="' + CSS.escape(part.id) + '"]'),
      }));
      const current = candidates.find((c) => c.mark?.isConnected);
      if (marker !== current?.mark) {
        marker?.removeEventListener('pointerenter', enter);
        marker?.removeEventListener('pointerleave', leave);
        marker?.removeEventListener('focus', enter);
        marker?.removeEventListener('blur', leave);
        marker = current?.mark ?? undefined;
        choice = current?.part;
        marker?.addEventListener('pointerenter', enter);
        marker?.addEventListener('pointerleave', leave);
        marker?.addEventListener('focus', enter);
        marker?.addEventListener('blur', leave);
        if (hover) highlight(true);
      }
      if (!marker) {
        draw('');
        status('Reveal passage');
        return;
      }
      const scale = p.scale();
      const m = marker.getBoundingClientRect(),
        box = article.getBoundingClientRect(),
        source = paper!.getBoundingClientRect();
      const x = (m.left + m.width / 2 - box.left) / scale,
        y = (m.top + m.height / 2 - box.top) / scale;
      const constrained = paper!.querySelector<HTMLElement>('.space-local');
      const clip =
        constrained && paper!.dataset.mode === 'constrained'
          ? constrained.getBoundingClientRect()
          : undefined;
      if (clip && (m.bottom < clip.top || m.top > clip.bottom)) {
        draw('');
        status('Reveal passage');
        return;
      }
      const left = x < box.width / scale / 2 ? 0 : box.width / scale;
      draw(note.connections ? threadCurve(left, 18, x, y) : '');
      status('Linked passage');
      if (note.attachment === 'relative') p.align((m.top - source.top) / scale);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(layout);
    }
    const ro = new ResizeObserver(schedule);
    ro.observe(paper);
    ro.observe(article);
    for (const part of parts) {
      const m = p.editor.mounts.get(part.key);
      if (m) ro.observe(m.focusElement);
    }
    const stop = p.editor.mounts.subscribe((key) => {
      if (parts.some((part) => part.key === key)) schedule();
    });
    const markerChanged = (event: Event) => {
      if (parts.some((part) => part.key === (event as CustomEvent<string>).detail)) schedule();
    };
    paper.addEventListener('sticky-marker-layout', markerChanged);
    paper.addEventListener('scroll', schedule, true);
    article.addEventListener('pointerenter', enter);
    article.addEventListener('pointerleave', leave);
    article.addEventListener('focusin', enter);
    article.addEventListener('focusout', leave);
    untrack(schedule);
    onCleanup(() => {
      stop();
      ro.disconnect();
      cancelAnimationFrame(frame);
      paper.removeEventListener('sticky-marker-layout', markerChanged);
      paper.removeEventListener('scroll', schedule, true);
      marker?.removeEventListener('pointerenter', enter);
      marker?.removeEventListener('pointerleave', leave);
      marker?.removeEventListener('focus', enter);
      marker?.removeEventListener('blur', leave);
      article.removeEventListener('pointerenter', enter);
      article.removeEventListener('pointerleave', leave);
      article.removeEventListener('focusin', enter);
      article.removeEventListener('focusout', leave);
      highlight(false);
    });
  });
  return (
    <>
      <Show when={path()}>
        <svg class="sticky-link" aria-hidden="true" data-hot={hot()}>
          <path d={path()} />
        </svg>
      </Show>
      <button class="sticky-association" onClick={p.reveal}>
        {message()}
      </button>
      <button title="Associate with another selected passage" onClick={p.relink}>
        Associate…
      </button>
    </>
  );
}
