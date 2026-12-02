// Runs after native typing and Undo, outside the timing interval.
export async function checkCulling() {
  const { editor: e, culling: c, distant, view, text, mount } = proof,
    target = distant.at(-1);
  const settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const counts = () => ({
    sessions: e.documentSessions.size,
    projections: e.projections.size,
    subscribers: e.repository.changeSubscribers.size,
    observers: { ...window.proofObservers },
    virtualFlows: c.host.querySelectorAll('[data-virtual-text-flow]').length,
    editors: document.querySelectorAll('.reactive-standoff-flow').length,
    visiblePapers: c.host.children.length,
  });
  const baseline = counts();
  const assert = (v, msg) => {
    if (!v) throw Error(msg);
  };
  assert(c.visibilityPasses() === proof.visibilityBefore, 'Typing enumerated spatial records');
  c.move({ x: target.x, y: 0 });
  await settle();
  assert(!c.host.children.length, 'Y culling');
  c.move({ x: 0, y: target.y });
  await settle();
  assert(!c.host.children.length, 'X culling');
  mount.focus();
  mount.restoreInlineSelection({ anchor: 0, head: 0 });
  proof.flow.dispatchEvent(
    new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertText',
      data: 'Ω',
    }),
  );
  c.move(target);
  await settle();
  const admitted = counts();
  const s = e.documentSessions.sessions().find((s) => s.host.slotKey === target.id);
  assert(
    s && s.sourceDocumentId === target.resourceId && admitted.visiblePapers === 1,
    'surface admission/ownership',
  );
  const key = s.projection.nodeForPlacement(text.placementKey).key;
  await e.focus.ensureRendered(key);
  const peer = e.mounts.get(key);
  assert(
    peer?.captureText() === mount.captureText() && peer.captureText().startsWith('Ω'),
    'current text on reveal',
  );
  e.focus.request(key);
  peer.focus();
  peer.restoreInlineSelection({ anchor: 3, head: 3 });
  c.move({ x: 0, y: 0 });
  await settle();
  assert(c.host.children.length === 1, 'focus pin');
  const editable = peer.focusElement;
  editable.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
  mount.focus();
  await settle();
  assert(c.host.children.length === 1, 'composition pin');
  editable.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }));
  await settle();
  proof.editor.focus.request(text.key);
  mount.focus();
  await settle();
  assert(!c.host.children.length && !s.current(), 'release after composition');
  const released = counts();
  assert(
    released.projections === baseline.projections &&
      released.sessions === baseline.sessions &&
      released.subscribers === baseline.subscribers,
    'resource leak',
  );
  const mark = { version: e.repository.state.contents[text.contentKey].revision, anchor: 3, head: 3 };
  const superseded = c.activate(target.id, text.placementKey, mark);
  c.move({ x: 0, y: 0 });
  assert(!(await superseded) && !c.host.contains(document.activeElement), 'superseded activation');
  assert(await c.activate(target.id, text.placementKey, mark), 'repeat activation');
  const activated = e.mounts.resolveElement(document.activeElement);
  assert(
    activated?.handle.captureInlineSelection()?.head === 3 && c.host.contains(document.activeElement),
    'logical caret restore',
  );
  c.close();
  return {
    distant: distant.length,
    sources: new Set(distant.map((s) => s.resourceId)).size,
    baseline,
    admitted,
    released,
  };
}

export async function checkIndependentSources() {
  const p = proof,
    e = p.editor;
  const { prototype } = await import('/experiments/scrollspace-culling/prototype.tsx');
  const { admitNative } = await import('/src/persistence/native-resource.ts');
  const replacements = new Map();
  const copy = (await (await fetch('/__letter')).text()).replace(
    /[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}/gi,
    (id) => {
      if (!replacements.has(id)) replacements.set(id, crypto.randomUUID());
      return replacements.get(id);
    },
  );
  const id = JSON.parse(copy).resourceId;
  const bank = Object.values(p.session.projection.state.nodes).find(
    (n) => n.viewType === 'workspace-object-bank-block',
  );
  admitNative(e.repository, new TextEncoder().encode(copy), bank.contentKey);
  const second = { id: 'second-source', resourceId: id, x: -640, y: 320 };
  const first = { ...p.distant[0], x: second.x + 480, y: second.y };
  const proto = prototype(e, p.session.projection, [first, second]),
    tick = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  try {
    proto.move(second);
    await tick();
    const papers = [...proto.host.querySelectorAll('[data-prototype-paper]')];
    const flows = papers.map((el) => ({
      id: el.dataset.prototypePaper,
      rows: el.querySelectorAll('.reactive-standoff-flow').length,
      virtual: !!el.querySelector('[data-virtual-text-flow]'),
    }));
    if (papers.length !== 2 || flows.some((p) => !p.virtual || !p.rows || p.rows >= 64))
      throw Error('Per-surface virtual rows ' + JSON.stringify(flows));
    const secondSession = e.documentSessions.sessions().find((s) => s.host.slotKey === second.id);
    const tab = secondSession.projection,
      last = Object.values(tab.state.nodes)
        .filter((n) => n.viewType === 'standoff-editor-block')
        .at(-1);
    const port = papers.find((el) => el.dataset.prototypePaper === first.id),
      scroll = port.scrollTop;
    if (!(await e.focus.ensureRendered(last.key))) throw Error('Virtual surface target unavailable');
    const m = e.mounts.get(last.key),
      prior = m.captureText(),
      source = p.mount.captureText();
    e.focus.request(last.key);
    m.focus();
    m.restoreInlineSelection({ anchor: 0, head: 0 });
    m.focusElement.dispatchEvent(
      new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: 'Δ',
      }),
    );
    if (m.captureText() !== 'Δ' + prior || p.mount.captureText() !== source || port.scrollTop !== scroll)
      throw Error('Independent source edit or scroll ownership');
    return { flows, resources: 2, verifiedIndependentInput: true, otherSurfaceScroll: scroll };
  } finally {
    proto.close();
  }
}
