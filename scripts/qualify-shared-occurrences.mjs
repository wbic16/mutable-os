// Runs inside the real Flint benchmark's browser. Only the stress cluster is seeded.
export async function prepareOccurrence(condition) {
  const { editor, root, view, text } = proof;
  const settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  if (condition === 'space-independent' || condition.startsWith('culling-')) {
    if (document.querySelector('.flint-document-tabs') || editor.documentSessions.sessions().some(s => s.host.port?.kind === 'flint-tab')) throw Error('Unexpected Flint host');
  } else if (condition.startsWith('space-')) {
    const original = root.closest('[data-mwm-window]');
    const id = original.dataset.mwmWindow;
    if (condition === 'space-alone') {
      root.querySelector('.flint-document-tab__close').click();
    } else if (condition === 'space-hidden' || condition === 'space-released') {
      editor.windowManager.lifecycle.minimize(id);
      if (editor.windowManager.registry.windows[id].visible) throw Error('Flint still visible');
    } else {
      // The fixture desktop is wide enough to display both full-width papers.
      const space = document.querySelector('.persistent-space').closest('[data-mwm-window]');
      space.style.translate = '1480px 0';
    }
  } else if (condition.startsWith('portals-')) {
    const node = view.node(view.state.rootKey);
    const meta = editor.repository.readState().contents[node.contentKey].payload.metadata ?? {};
    const choices = Object.values(view.state.nodes).filter(
      (n) => n.viewType === 'standoff-editor-block' && n.contentKey !== text.contentKey,
    );
    const unrelated = condition === 'portals-unrelated';
    const count = ['portals-collapsed', 'portals-hidden', 'portals-unrelated'].includes(condition)
      ? 5
      : Number(condition.split('-')[1]);
    const definitions = Array.from({ length: count }, (_, i) => {
      const target = unrelated ? choices[i % choices.length] : text;
      const p = editor.repository.readState().placements[target.placementKey];
      return {
        id: 'ref-' + i,
        title: 'Reference ' + (i + 1),
        target: {
          documentId: meta.documentId ?? node.payload.id,
          blockId: target.payload.id,
          ...(p.placementId ? { placementId: p.placementId } : {}),
        },
      };
    });
    const layer = root.querySelector('.flint-portals');
    const top =
      Math.ceil(
        (proof.mount.root.getBoundingClientRect().bottom - layer.getBoundingClientRect().top) /
          (layer.getBoundingClientRect().width / layer.clientWidth),
      ) + 10;
    const style = document.createElement('style');
    style.textContent = '.flint-portal .portal-body{max-height:150px}';
    document.head.append(style);
    const members = definitions.map((d, i) => ({
      portalId: d.id,
      x: (i % 5) * 223,
      y: top + Math.floor(i / 5) * 220,
      width: 220,
    }));
    editor.commands.setPayloadField(node.placementKey, 'metadata', {
      ...meta,
      flintPortals: {
        version: 1,
        definitions,
        clusters: [{ id: 'stress', name: 'Stress fixture', members }],
      },
    });
    root.querySelector('.portal-launch').click();
    const group = root.querySelector('[aria-label="Portal cluster"]');
    group.value = 'stress';
    group.dispatchEvent(new Event('change', { bubbles: true }));
    const button = (name) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === name);
    button('Show cluster').click();
    await settle();
    if (root.querySelectorAll('.portal-body .reactive-standoff-flow').length !== count)
      throw Error('Stress portals did not mount');
    if (condition === 'portals-collapsed')
      for (const b of root.querySelectorAll('[aria-label="Collapse Portal"]')) b.click();
    if (condition === 'portals-hidden') {
      root.querySelector('.portal-launch').click();
      button('Hide cluster').click();
    }
  }
  await settle();
  proof.editor.focus.request(proof.text.key);
  proof.mount.focus();
  proof.mount.restoreInlineSelection({ anchor: 100, head: 100 });
  if (!proof.flow.isConnected) throw Error('Missing active editor');
  const sessions = editor.documentSessions.sessions();
  if (condition === 'space-alone' && sessions.length !== 1) throw Error('Expected one Space session');
  const papers = sessions
    .filter((s) => s.host.port?.kind)
    .map((s) => {
      const node = s.projection.nodeForPlacement(proof.text.placementKey),
        el = node && editor.mounts.get(node.key)?.focusElement;
      if (!el) return { kind: s.host.port.kind, hit: false };
      const r = el.getBoundingClientRect();
      const hit = [0.1, 0.5, 0.9].some((f) =>
        el.contains(document.elementFromPoint(r.x + f * r.width, r.top + Math.min(8, r.height / 2))),
      );
      return { kind: s.host.port.kind, hit, bounds: [r.x, r.y, r.width, r.height] };
    });
  if (condition === 'space-visible' && (papers.length !== 2 || papers.some((p) => !p.hit)))
    throw Error('Both papers must be exposed: ' + JSON.stringify(papers));
  if (condition.startsWith('portals-') && !papers[0]?.hit)
    throw Error('Active paragraph obscured by stress fixture');
  const panels = [...root.querySelectorAll('.flint-portal')].map((p) => {
    const r = p.getBoundingClientRect();
    if (!p.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 12)))
      throw Error('Portal not exposed');
    return [r.x, r.y, r.width, r.height];
  });
  return {
    placementFixture: 'below-paragraph',
    papers,
    userAgent: navigator.userAgent,
    windowBounds: [...document.querySelectorAll('[data-mwm-window]')].map((w) => {
      const r = w.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height];
    }),
    sessions: sessions.map((s) => ({ kind: s.host.port?.kind ?? 'portal', ...s.host.activity() })),
    views: editor.projections.size,
    flows: document.querySelectorAll('.reactive-standoff-flow').length,
    observers: { ...window.proofObservers },
    subscribers: editor.repository.changeSubscribers?.size,
    panels,
  };
}

// Count work only in the first burst. Keep timing of the warm burst uninstrumented.
export function startOccurrenceAttribution(sampleStacks = false) {
  const counts = { sessionInventories: 0, rects: 0, ranges: 0, sourceDom: 0, peerDom: 0, svg: 0, canonicalCalls: 0, canonicalMs: 0 };
  const restore = [];
  const stacks = {};
  function wrap(obj, key, counter, timing = false) {
    const old = obj[key];
    if (typeof old !== 'function') return;
    obj[key] = function (...args) {
      counts[counter]++;
      if (sampleStacks && (counter === 'ranges' || counter === 'rects') && counts[counter] <= 100) {
        const stack = String(new Error().stack)
          .split('\n')
          .slice(2, 6)
          .join(' ')
          .replace(/http:\/\/127\.0\.0\.1:\d+/g, '');
        stacks[stack] = (stacks[stack] || 0) + 1;
      }
      if (!timing) return old.apply(this, args);
      const t = performance.now();
      try {
        return old.apply(this, args);
      } finally {
        counts.canonicalMs += performance.now() - t;
      }
    };
    restore.push(() => {
      obj[key] = old;
    });
  }
  wrap(proof.editor.documentSessions, 'sessions', 'sessionInventories');
  wrap(Element.prototype, 'getBoundingClientRect', 'rects');
  for (const key of ['getClientRects', 'getBoundingClientRect']) wrap(Range.prototype, key, 'ranges');
  for (const method of ['commit', 'commitResidentText'])
    wrap(proof.editor.repository, method, 'canonicalCalls', true);
  const observer = new MutationObserver(collect);
  function collect(records) {
    for (const r of records) {
      const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (el?.closest('svg')) counts.svg++;
      else if (el?.closest('.reactive-standoff-flow') === proof.flow) counts.sourceDom++;
      else if (el?.closest('.reactive-standoff-flow')) counts.peerDom++;
    }
  }
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  proof.endOccurrence = () => {
    collect(observer.takeRecords());
    observer.disconnect();
    restore.forEach((f) => f());
    return sampleStacks ? { ...counts, stacks } : counts;
  };
}

// Optional lifecycle proof after the timing samples. GC is outside both bursts.
export async function qualifyOccurrenceRelease({ evaluate, send, sessionId }) {
  const act = (body) => evaluate('(async()=>{' + body + '})()');
  const sample = async () => {
    await send('HeapProfiler.collectGarbage', {}, sessionId);
    const dom = await send('Memory.getDOMCounters', {}, sessionId);
    return {
      listeners: dom.jsEventListeners,
      ...(await act(`return {views:proof.editor.projections.size,
      sessions:proof.editor.documentSessions.size,subscribers:proof.editor.repository.changeSubscribers.size,
      observers:{...proofObservers},flows:document.querySelectorAll('.reactive-standoff-flow').length};`)),
    };
  };
  const before = await sample(),
    cycles = [];
  for (let i = 0; i < 4; i++) {
    await act(`const s=proof.editor.documentSessions.sessions().find(s=>!s.host.port);
      const ticket=s.host.ticket();proof.root.querySelector('[aria-label="Collapse Portal"]').click();
      if(s.current() || ticket() || proof.editor.mounts.get(s.rootKey))throw Error('Stale consumer survived collapse');`);
    const collapsed = await sample();
    await act(
      `proof.root.querySelector('[aria-label="Expand Portal"]').click();await new Promise(requestAnimationFrame);`,
    );
    cycles.push({ collapsed, restored: await sample() });
  }
  await act(`proof.root.querySelector('[aria-label="Collapse Portal"]').click();
    proof.mount.focus();proof.mount.restoreInlineSelection({anchor:0,head:0});
    proof.flow.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:'Z'}));
    proof.root.querySelector('[aria-label="Expand Portal"]').click();
    const peer=proof.editor.documentSessions.sessions().find(s=>!s.host.port);
    if(!proof.editor.mounts.get(peer.rootKey).captureText().startsWith('Z'))throw Error('Stale restored text');
    proof.editor.repository.undo();proof.root.querySelector('[aria-label="Collapse Portal"]').click();
    proof.editor.commands.remove(proof.text.placementKey);proof.root.querySelector('[aria-label="Expand Portal"]').click();
    if(!proof.root.querySelector('.portal-body')?.innerText.includes('unavailable'))throw Error('Deleted target restored');
    proof.editor.repository.undo();if(!proof.root.querySelector('.portal-body .reactive-standoff-flow'))throw Error('Restored source did not remount');`);
  return {
    before,
    cycles,
    missedEditRestored: true,
    deletedTargetUnavailable: true,
    staleTicketsRejected: true,
  };
}
