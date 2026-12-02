import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export async function qualifyLifecycle({ page, url, root, source, id, initial, mode }) {
  await page.goto(url + '?desktop');
  const icon = page.locator('[data-desktop-application="scrollspace"]');
  // Vite can invalidate a dependency response during cold optimisation.
  // Retrying the empty desktop precedes every resource open and edit.
  try {
    await icon.waitFor({ timeout: 20000 });
  } catch {
    await page.reload();
    await icon.waitFor({ timeout: 60000 });
  }
  await icon.dblclick();
  const shell = page.locator('.persistent-space');
  const button = (name) => shell.getByRole('button', { name, exact: true });
  const open = () => shell.getByRole('button', { name: /Direct.scroll/ }).click();
  const bankCount = () => page.evaluate(() => Object.values(fixture.e.repository.state.contents)
    .filter(c => c.viewType === 'workspace-object-bank-block').length);
  assert.equal(await bankCount(), 0);
  await button('Add Document from Vault').click();
  await shell.getByRole('searchbox', {name:'Find a Document'}).fill('letter.ink');
  await button('Add as Scroll').click();
  await shell.locator('.reactive-standoff-flow').first().waitFor();
  page.once('dialog', async (dialog) => dialog.accept());
  await button('Space menu').click();
  await button('Close Space').click();
  assert.equal(await bankCount(), 1);
  await page.reload();
  await icon.dblclick();
  assert.equal(await bankCount(), 0);
  await open();
  const flow = shell.locator('.reactive-standoff-flow').first();
  await flow.waitFor();
  async function independent() {
    const kinds = await page.evaluate(() =>
      fixture.e.documentSessions.sessions().map((s) => s.host.port.kind),
    );
    assert.deepEqual(kinds, ['scrollspace']);
    assert.equal(
      await page.evaluate(() =>
        Object.values(fixture.s.projection.state.nodes).some(
          (n) => n.viewType === 'flint-application-block',
        ),
      ),
      false,
    );
  }
  await independent();
  await flow.click();
  await page.keyboard.insertText('Independence');
  await shell.locator('[data-source-dirty=true]').waitFor();
  await page.keyboard.press('Meta+z');
  assert.ok(!(await flow.innerText()).includes('Independence'));
  await page.keyboard.press('Meta+Shift+z');
  assert.ok((await flow.innerText()).includes('Independence'));
  const move = button('Move Scroll');
  await move.focus();
  await move.press('ArrowLeft');
  await move.press('Control+z');
  assert.equal(await shell.getByLabel('Scroll position').innerText(), '0, 0');
  await move.press('Control+Shift+z');
  assert.equal(await shell.getByLabel('Scroll position').innerText(), '-32, 0');
  await button('Save Space').click();
  await shell.locator('[data-space-dirty=false]').waitFor();
  assert.equal(await readFile(source, 'utf8'), initial);
  const arrangement = await readFile(path.join(root, 'Direct.scroll'), 'utf8');
  await button('Save Source Document').click();
  await shell.locator('[data-source-dirty=false]').waitFor();
  assert.notEqual(await readFile(source, 'utf8'), initial);
  assert.equal(await readFile(path.join(root, 'Direct.scroll'), 'utf8'), arrangement);
  await button('Close Space').click();
  await open();
  await flow.waitFor();
  await independent();
  assert.ok((await flow.innerText()).includes('Independence'));
  assert.equal(await shell.getByLabel('Scroll position').innerText(), '-32, 0');
  const saved = await readFile(source, 'utf8');
  await flow.click();
  await page.keyboard.insertText('StillInMemory');
  await button('Close Space').click();
  assert.ok(await page.evaluate((id) => fixture.n.isDirty(id) && !fixture.e.documentSessions.size, id));
  await open();
  await flow.waitFor();
  await independent();
  assert.ok((await flow.innerText()).includes('StillInMemory'));
  assert.equal(await readFile(source, 'utf8'), saved);
  const result = {
    emptyDesktopBeforeOpen: true,
    newSpaceFromNativeVault: true,
    lastDirtySourceRetained: true,
    independent: true,
    sourceId: id,
    canonicalAndSpatialHistory: true,
    separateWrites: true,
    reopened: true,
  };
  if (mode !== 'independent') Object.assign(result, await qualifyRelease(page, shell));
  return result;
}

async function qualifyRelease(page, shell) {
  await shell.getByRole('button', { name: 'Open in Flint', exact: true }).click();
  const flint = page.locator('.flint-compact .reactive-standoff-flow');
  await flint.first().waitFor();
  await page.evaluate(() => {
    const e = fixture.e,
      sessions = e.documentSessions.sessions();
    const fl = sessions.find((s) => s.host.port.kind === 'flint-tab'),
      sp = sessions.find((s) => s.host.port.kind === 'scrollspace');
    const texts = Object.values(fl.projection.state.nodes).filter(
      (n) => n.viewType === 'standoff-editor-block',
    );
    const caret = texts[1],
      changed = texts[0],
      other = sp.projection.nodeForPlacement(changed.placementKey);
    fixture.release = {
      fl,
      sp,
      caret,
      changed,
      other,
      life: e.windowManager.lifecycle,
      point() {
        this.life.reveal(fl.host.windowId);
        const m = e.mounts.get(caret.key);
        e.focus.request(caret.key);
        m.focus();
        m.restoreInlineSelection({ anchor: 3, head: 3 });
      },
      async hide() {
        this.life.minimize(fl.host.windowId);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (fl.host.activity().visible || e.mounts.get(caret.key)) throw Error('Paper remained live');
      },
      show() {
        this.life.reveal(fl.host.windowId);
      },
    };
  });
  const timings = [];
  for (const edits of process.env.SPACE_REVERSE === '1' ? [4000, 40, 1] : [1, 40, 4000]) {
    await page.evaluate(async (count) => {
      const r = fixture.release,
        e = fixture.e;
      r.point();
      const port = r.fl.host.port.scrollport;
      port.style.maxHeight = '160px';
      port.style.overflow = 'auto';
      port.scrollTop = 28;
      r.top = port.scrollTop;
      if (!r.top) throw Error('Reading anchor fixture did not scroll');
      await r.hide();
      const m = e.mounts.get(r.other.key);
      r.before = m.captureText();
      const hidden = r.fl.element;
      let mutations = 0,
        geometry = 0;
      const geometryStacks = [];
      const obs = new MutationObserver((records) => (mutations += records.length));
      const paper = hidden.querySelector('.reactive-document-occurrence__content');
      obs.observe(paper, { subtree: true, childList: true, attributes: true, characterData: true });
      const undo = [];
      for (const proto of [Range.prototype, Element.prototype])
        for (const method of ['getBoundingClientRect', 'getClientRects']) {
          const fn = proto[method];
          proto[method] = function (...args) {
            const node = this instanceof Range ? this.commonAncestorContainer : this;
            if (hidden.contains(node)) {
              geometry++;
              if (geometryStacks.length < 2)
                geometryStacks.push([
                  node.nodeName,
                  node.className,
                  String(new Error().stack).slice(0, 1200),
                ]);
            }
            return fn.apply(this, args);
          };
          undo.push(() => (proto[method] = fn));
        }
      try {
        for (let i = 0; i < count; i++)
          e.commands.replaceInlineRange(r.other.key, 0, 1, i === count - 1 ? 'Ω' : i % 2 ? 'x' : 'y');
        e.repository.undo();
        e.repository.redo();
        r.expected = m.captureText();
        if (!r.expected.startsWith('Ω')) throw Error('Canonical Redo');
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      } finally {
        mutations += obs.takeRecords().length;
        obs.disconnect();
        undo.forEach((f) => f());
      }
      if (mutations || geometry)
        throw Error('Hidden work ' + JSON.stringify({ mutations, geometry, geometryStacks }));
    }, edits);
    const sample = await page.evaluate(async () => {
      const r = fixture.release,
        e = fixture.e,
        seen = { editorMounts: 0 };
      const unsubscribe = e.mounts.subscribe((key, handle) => {
        if (handle.inputPolicy === 'standoff' && r.fl.projection.node(key)) seen.editorMounts++;
      });
      const start = performance.now();
      r.start = start;
      r.show();
      let lastPosition = false;
      for (let i = 0; i < 60; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const visible = e.mounts.get(r.changed.key),
          m = e.mounts.get(r.caret.key),
          selection = m?.captureInlineSelection?.();
        const port = r.fl.host.port.scrollport,
          paper = port.getBoundingClientRect(),
          bounds = visible?.focusElement.getBoundingClientRect();
        if (
          visible?.captureText() === r.expected &&
          bounds?.width &&
          bounds.bottom > paper.top &&
          bounds.top < paper.bottom &&
          r.fl.host.activity().visible
        )
          seen.content ??= performance.now() - start;
        const position = seen.content != null && Math.abs(port.scrollTop - r.top) <= 1;
        if (position && lastPosition) seen.position ??= performance.now() - start;
        lastPosition = position;
        if (
          selection?.anchor === 3 &&
          selection?.head === 3 &&
          m.focusElement === document.activeElement
        ) {
          seen.caret ??= performance.now() - start;
          r.prior = m.captureText();
        }
        if (seen.caret != null && seen.position != null) {
          unsubscribe();
          return seen;
        }
      }
      unsubscribe();
      throw Error(
        'Incomplete restore ' +
          JSON.stringify({
            seen,
            top: r.top,
            now: r.fl.host.port.scrollport.scrollTop,
            focused: e.focus.state.focusedKey,
            target: r.caret.key,
            active: document.activeElement?.className,
            selection: e.mounts.get(r.caret.key)?.captureInlineSelection?.(),
          }),
      );
    });
    await page.keyboard.insertText('λ');
    const input = await page.evaluate(() => {
      const r = fixture.release,
        m = fixture.e.mounts.get(r.caret.key);
      if (m.captureText() !== r.prior.slice(0, 3) + 'λ' + r.prior.slice(3))
        throw Error('First native input missed target');
      const end = performance.now() - r.start;
      fixture.e.commands.replaceInlineRange(r.caret.key, 3, 4, '');
      fixture.e.commands.replaceInlineRange(r.other.key, 0, 1, r.before[0]);
      return end;
    });
    timings.push({ edits, ...sample, input });
  }
  const safeguards = await page.evaluate(async () => {
    const r = fixture.release,
      e = fixture.e,
      tick = () => new Promise((resolve) => requestAnimationFrame(resolve));
    r.point();
    const m = e.mounts.get(r.caret.key);
    m.focusElement.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
    r.life.minimize(r.fl.host.windowId);
    if (!r.fl.host.activity().visible || e.mounts.get(r.caret.key) !== m)
      throw Error('Composition lost on minimize');
    m.focusElement.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }));
    await tick();
    let finish;
    const unregister = e.focus.registerRenderer((key) =>
      key === r.caret.key ? new Promise((resolve) => (finish = resolve)) : undefined,
    );
    const pending = e.focus.ensureRendered(r.caret.key);
    r.life.minimize(r.fl.host.windowId);
    await tick();
    if (r.fl.host.activity().visible || e.mounts.get(r.caret.key) !== m)
      throw Error('Pending reveal lost mount');
    finish(true);
    await pending;
    unregister();
    r.show();
    await tick();
    r.point();
    await r.hide();
    const inserted = e.commands.insert(
      { id: crypto.randomUUID(), type: 'standoff-editor-block', text: 'Structural change' },
      { kind: 'after', anchorKey: r.other.key },
    );
    e.rangeAnnotations.apply([e.textRanges.snapshot(r.other.key, 0, 2)], 'style/rainbow');
    e.commands.remove(r.sp.projection.nodeForPlacement(r.caret.placementKey).key);
    r.show();
    await tick();
    await tick();
    const block = r.fl.projection.nodeForPlacement(inserted);
    if (
      e.mounts.get(block.key)?.captureText() !== 'Structural change' ||
      r.fl.projection.nodeForPlacement(r.caret.placementKey)
    )
      throw Error('Structural recovery');
    if (
      !r.fl.projection
        .node(r.changed.key)
        .payload.standoffProperties.some((p) => p.type === 'style/rainbow')
    )
      throw Error('Missing annotation');
    const selected = e.mounts.get(e.focus.state.focusedKey);
    if (
      !selected?.focusElement ||
      !r.fl.element.contains(document.activeElement) ||
      selected.captureInlineSelection()?.head !== 0
    )
      throw Error('Deleted bookmark fallback');
    r.life.minimize(r.fl.host.windowId);
    r.show();
    r.life.minimize(r.fl.host.windowId);
    r.life.reveal(r.sp.host.windowId);
    await tick();
    await tick();
    if (r.fl.host.activity().visible || r.fl.element.contains(document.activeElement))
      throw Error('Stale restoration stole focus');
    return {
      composition: true,
      pendingReveal: true,
      structure: true,
      annotation: true,
      deletedBookmark: true,
      rapidSwitch: true,
    };
  });
  await shell.getByRole('button', { name: 'Save Source Document', exact: true }).click();
  await shell.locator('[data-source-dirty=false]').waitFor();
  await shell.getByRole('button', { name: 'Open in Flint', exact: true }).click();
  await page.evaluate(() => {
    const r = fixture.release,
      e = fixture.e,
      m = e.mounts.get(r.changed.key);
    e.focus.request(r.changed.key);
    m.focus();
    m.restoreInlineSelection({ anchor: 4, head: 4 });
  });
  await page.keyboard.insertText('Θ');
  await page.getByRole('button', { name: 'Switch to Scroll', exact: true }).first().click();
  await page.waitForFunction(() =>
    fixture.e.documentSessions.sessions().every((s) => s.host.port?.kind !== 'flint-tab'),
  );
  assert.ok(
    await page.evaluate(() => {
      const r = fixture.release,
        e = fixture.e,
        m = e.mounts.get(r.other.key);
      return (
        m?.captureText()[4] === 'Θ' &&
        m.captureInlineSelection()?.head === 5 &&
        fixture.n.isDirty(r.sp.sourceDocumentId)
      );
    }),
    'Switch must carry the unsaved passage and caret',
  );
  const move = shell.getByRole('button', { name: 'Move Scroll', exact: true });
  await move.focus();
  await move.press('ArrowLeft');
  await shell.getByRole('button', { name: 'Switch to Flint', exact: true }).click();
  await page.waitForFunction(
    () =>
      fixture.e.documentSessions.sessions().some((s) => s.host.port?.kind === 'flint-tab') &&
      !document.querySelector('.persistent-space .reactive-standoff-flow'),
  );
  await page.getByRole('button', { name: 'Open in Scroll', exact: true }).first().click();
  await shell.locator('[data-space-dirty=true]').waitFor();
  assert.equal(await shell.getByLabel('Scroll position').innerText(), '-64, 0');
  await shell.locator('.reactive-standoff-flow').filter({hasText:'Θ'}).first().waitFor();
  await page.evaluate(() => {
    const session = fixture.e.documentSessions.sessions().find((s) => s.host.port?.kind === 'flint-tab');
    session.element.closest('[data-mwm-window]').querySelector('[aria-label="Close window"]').click();
  });
  await page.waitForFunction(
    () => !fixture.e.documentSessions.sessions().some((s) => s.host.port?.kind === 'flint-tab'),
  );
  assert.ok(
    await page.evaluate(() => {
      const e = fixture.e,
        s = e.documentSessions.sessions().find((s) => s.host.port?.kind === 'scrollspace');
      return (
        s?.current() && fixture.n.isDirty(s.sourceDocumentId) && s.element.textContent.includes('Θ')
      );
    }),
    'Closing Flint must preserve the unsaved source in the other application',
  );
  return { timings, safeguards, contextTransfers: true, flintCloseWhileSpaceDirty: true };
}
