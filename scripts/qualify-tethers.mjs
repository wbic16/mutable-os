import assert from 'node:assert/strict';
import { writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { trackObservers } from './qualify-liminal-flint.mjs';

export async function qualify({ page, url, root, source, output, base }) {
  await page.addInitScript(trackObservers);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.error(e.stack);
  });
  const paper = base.surfaces[0];
  Object.assign(paper, { x: -120, y: -40, width: 570 });
  base.surfaces.push({
    ...paper,
    id: 'card',
    x: 620,
    y: 450,
    width: 270,
    z: 1,
    type: 'resource-card',
    presentation: undefined,
  });
  const filename = path.join(root, 'Study.scroll');
  await writeFile(filename, JSON.stringify(base));
  const desk = page.locator('.persistent-space'),
    sheet = desk.locator('[data-occurrence="' + paper.id + '"]'),
    card = desk.locator('[data-occurrence=card]');
  const button = (name) => desk.getByRole('button', { name, exact: true });
  const frame = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  async function open() {
    await page.goto(url + '?desktop');
    await page.locator('[data-desktop-application=scrollspace]').dblclick();
    await desk.getByRole('button', { name: /Study.scroll/ }).click();
    await sheet.locator('.reactive-standoff-flow').first().waitFor();
  }
  await open();
  const flow = sheet.locator('.reactive-standoff-flow').first();
  async function menu(label, a = 1, b = 5, target = flow) {
    await target.evaluate(
      (el, [a, b]) => {
        const m = fixture.e.mounts.resolveElement(el).handle;
        m.focus();
        m.restoreInlineSelection({ anchor: a, head: b });
        const rect = el.getBoundingClientRect();
        el.dispatchEvent(
          new MouseEvent('contextmenu', {
            button: 2,
            bubbles: true,
            cancelable: true,
            clientX: rect.x + 8,
            clientY: rect.y + 8,
          }),
        );
      },
      [a, b],
    );
    await page.getByRole('menuitem', { name: label, exact: true }).click();
    await frame();
  }
  await menu('Attach Sticky Note');
  const note = desk.locator('[data-kind=sticky-note]');
  await note.locator('.reactive-standoff-flow').first().waitFor();
  await page.keyboard.insertText('Compare the date with the next letter.');
  const home = async () => {
    await desk.getByLabel('Space viewport').evaluate((el) => el.scrollTo(770, 578));
    await frame();
  };
  await home();
  const measure = () =>
    sheet.evaluate((el) => {
      const page = el.querySelector('.reactive-page'),
        f = el.querySelector('.reactive-standoff-flow'),
        r = f.getBoundingClientRect(),
        p = el.getBoundingClientRect();
      return {
        paper: p.width,
        body: r.width,
        bodyX:
          (r.x - el.closest('.space-field').getBoundingClientRect().x) / (p.width / el.offsetWidth) -
          parseFloat(el.closest('.space-field').style.backgroundPositionX),
        grid: getComputedStyle(page.querySelector('.liminal-frame')).gridTemplateColumns,
        local: getComputedStyle(el.querySelector('.space-local')).paddingInline,
        frame: page.querySelector('.liminal-frame').getBoundingClientRect().width,
        padding: getComputedStyle(page).paddingInline,
        open: !!page.querySelector('.liminal-open'),
        lineHeight: el.querySelectorAll('.reactive-standoff-flow')[3]?.offsetHeight,
        worldX: el.style.left,
      };
    });
  if (process.env.MARGIN_BASELINE) {
    await desk.screenshot({ path: path.join(output, 'margin-before.png') });
    await writeFile(path.join(output, 'margin-before.json'), JSON.stringify(await measure(), null, 2));
    return;
  }
  const savedSource = async () => {
    await button('Save All').click();
    await desk.locator('[data-space-dirty=false]').waitFor();
    return await readFile(source, 'utf8');
  };
  const native = await savedSource();
  await home();
  const left = sheet.getByRole('button', { name: 'Left margin', exact: true }),
    right = sheet.getByRole('button', { name: 'Right margin', exact: true });
  const revision = () => page.evaluate(() => fixture.e.repository.state.revision);
  const savedRevision = await revision();
  const results = {};
  const geometry = async (key) => {
    await frame();
    results[key] = await measure();
    console.log(key, results[key]);
  };
  await geometry('closed');
  await desk.screenshot({ path: path.join(output, 'margin-after.png') });
  await right.click();
  await geometry('right');
  await desk.screenshot({path:path.join(output,'margin-right.png')});
  await left.click();
  await geometry('both');
  await desk.screenshot({ path: path.join(output, 'margins-both.png') });
  await right.click();
  await geometry('left');
  await left.click();
  await geometry('closedAgain');
  await writeFile(path.join(output, 'margins.json'), JSON.stringify(results, null, 2));
  assert.ok(results.closed.body > 350);
  for (const name of ['left', 'both', 'right', 'closedAgain']) {
    assert.ok(Math.abs(results[name].body - results.closed.body) < 2, name + ' body width');
    assert.equal(results[name].lineHeight, results.closed.lineHeight);
    assert.equal(results[name].bodyX, results.closed.bodyX);
  }
  assert.ok(results.both.paper > results.right.paper && results.right.paper > results.closed.paper);
  assert.equal(await revision(), savedRevision);
  assert.equal(await readFile(source, 'utf8'), native);
  await sheet.getByLabel('Constrain').click();
  await right.click();
  await geometry('constrained');
  assert.equal(results.constrained.paper, 570);
  await right.click();
  await sheet.getByLabel('Unfurl').click();
  await sheet.getByLabel('Move Scroll').focus();
  await button('Surfaces').click();
  const surfaceInspector = desk.getByLabel('Surface Inspector'),
    width = surfaceInspector.getByLabel('Width', { exact: true });
  await width.fill('660');
  await width.press('Tab');
  await geometry('resized');
  assert.equal(results.resized.paper, 660);
  await right.click();
  await geometry('resizedRight');
  assert.equal(results.resized.body, results.resizedRight.body);
  await desk.getByLabel('Zoom out').click();
  await geometry('zoom80');
  assert.ok(Math.abs(results.zoom80.body - results.resizedRight.body * 0.8) < 2);
  await desk.getByLabel('Reset to 100%').click();
  await right.click();
  await width.fill('570');
  await width.press('Tab');
  await button('Surfaces').click();
  await home();
  await button('Tether').click();
  const guarded = await flow.evaluate((el) => {
    const m = fixture.e.mounts.resolveElement(el).handle;
    m.focus();
    const before = m.captureText();
    el.dispatchEvent(
      new InputEvent('beforeinput', { inputType: 'insertText', data: 'x', bubbles: true, cancelable: true }),
    );
    return before === m.captureText();
  });
  assert.ok(guarded);
  await sheet.getByRole('button', { name: 'Choose surface endpoint' }).click();
  await page.keyboard.press('Escape');
  assert.equal(await desk.locator('.tether-layer g[data-tether-id]').count(), 0);
  await menu('Create Tether from Here', 1, 5);
  await card.getByRole('button', { name: 'Choose surface endpoint' }).click();
  const inspector = desk.getByLabel('Tether Inspector');
  await inspector.getByLabel('Label', { exact: true }).waitFor();
  await inspector.getByLabel('Label', { exact: true }).fill('Compare these accounts');
  await inspector.getByLabel('Label', { exact: true }).press('Tab');
  await inspector.getByLabel('Routing', { exact: true }).selectOption('orthogonal');
  await inspector.getByLabel('Endpoint marker', { exact: true }).selectOption('arrow');
  await button('Save Space').click();
  await desk.locator('[data-space-dirty=false]').waitFor();
  const stored = JSON.parse(await readFile(filename));
  assert.equal(stored.tethers.length, 1);
  assert.equal(stored.tethers[0].a.target.kind, 'passage');
  assert.equal(stored.tethers[0].b.occurrenceId, 'card');
  assert.equal(await readFile(source, 'utf8'), native);
  await button('Save All').click();
  await desk.locator('[data-source-dirty=false]').waitFor();
  await button('Tethers').click();
  await home();
  await desk.locator('.tether-layer g[data-tether-id] path.tether-hit').waitFor({ state: 'attached' });
  await desk.screenshot({ path: path.join(output, 'labelled-tether.png') });
  await open();
  await button('Tethers').click();
  await inspector.getByLabel('Label', { exact: true }).waitFor();
  assert.equal(await inspector.getByLabel('Label', { exact: true }).inputValue(), 'Compare these accounts');
  await inspector.getByRole('button', { name: 'Reveal A', exact: true }).click();
  await frame();
  await page.waitForFunction(() => {
    const m = fixture.e.mounts.resolveElement(document.activeElement)?.handle?.captureInlineSelection?.();
    return m?.anchor === 1 && m.head === 5;
  });
  const endpoint = inspector.locator('fieldset').first().locator('output');
  const currentSelection = () =>
    page.evaluate(() =>
      fixture.e.mounts.resolveElement(document.activeElement)?.handle?.captureInlineSelection?.(),
    );
  async function revealAt(a, b) {
    await inspector.getByRole('button', { name: 'Reveal A', exact: true }).click();
    await frame();
    assert.deepEqual(await currentSelection(), { anchor: a, head: b });
  }
  async function changeText(a, b, text) {
    await flow.evaluate(
      (el, v) => {
        const m = fixture.e.mounts.resolveElement(el);
        fixture.e.commands.replaceInlineRange(m.nodeKey, v[0], v[1], v[2]);
      },
      [a, b, text],
    );
    await frame();
  }
  const undo = async () => {
    await page.evaluate(() => fixture.e.repository.undo());
    await frame();
  };
  await sheet.getByLabel('Constrain').click();
  await sheet.locator('.space-local').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await endpoint.getByText('Hidden in constrained paper').waitFor();
  await revealAt(1, 5);
  await endpoint.getByText('Passage', { exact: true }).waitFor();
  await sheet.getByLabel('Unfurl').click();
  await changeText(0, 0, 'abc');
  await revealAt(4, 8);
  await undo();
  await changeText(3, 3, 'Q');
  await revealAt(1, 6);
  await undo();
  await changeText(2, 4, 'X');
  await revealAt(1, 4);
  await undo();
  await changeText(4, 5, 'Z');
  await revealAt(1, 5);
  await undo();
  await changeText(1, 5, '');
  await endpoint.getByText('Missing or ambiguous target').waitFor();
  await undo();
  await revealAt(1, 5);
  await page.evaluate(() => fixture.e.repository.redo());
  await frame();
  assert.match(await endpoint.innerText(), /Missing/);
  await undo();
  await flow.evaluate((el) => {
    const m = fixture.e.mounts.resolveElement(el);
    fixture.e.commands.splitStandoff(m.nodeKey, 1);
  });
  await frame();
  await revealAt(0, 4);
  await undo();
  await flow.evaluate((el) => {
    const m = fixture.e.mounts.resolveElement(el);
    fixture.e.commands.splitStandoff(m.nodeKey, 3);
  });
  await frame();
  assert.match(await endpoint.innerText(), /Missing/);
  await undo();
  await flow.evaluate((el) => {
    const e = fixture.e,
      m = e.mounts.resolveElement(el),
      se = e.documentSessions.forNode(m.nodeKey),
      n = e.node(m.nodeKey),
      parent = se.projection.parentOf(n.key),
      next = parent.children[parent.children.indexOf(n.key) + 1];
    e.commands.move(n.key, { kind: 'after', anchorKey: next });
  });
  await frame();
  await revealAt(1, 5);
  await undo();
  const fieldB = inspector.locator('fieldset').nth(1).locator('output');
  await card.getByRole('button', { name: 'Unfurl Document', exact: true }).click();
  await card.locator('.reactive-standoff-flow').first().waitFor();
  await card.getByLabel('Constrain').click();
  await card.getByLabel('Unfurl').click();
  await card.getByLabel('Move Scroll').focus();
  await button('Surfaces').click();
  await surfaceInspector.getByRole('button', { name: 'Make resource card' }).click();
  await surfaceInspector.getByRole('button', { name: 'Remove from Space' }).click();
  await fieldB.getByText('Missing occurrence').waitFor();
  await button('Undo Remove occurrence').click();
  await button('Surfaces').click();
  await revealAt(1, 5);
  await sheet.getByLabel('Move Scroll').focus();
  await button('Surfaces').click();
  await surfaceInspector.getByRole('button', { name: 'Make resource card' }).click();
  await endpoint.getByText('Passage or block on resource card').waitFor();
  await button('Undo Make resource card').click();
  await button('Surfaces').click();
  await revealAt(1, 5);
  for (let i = 0; i < 4; i++) await desk.getByLabel('Zoom out').click();
  await endpoint.getByText('Passage', { exact: true }).waitFor();
  await desk.getByLabel('Reset to 100%').click();
  await revealAt(1, 5);
  await flow.evaluate((el, id) => {
    const e = fixture.e,
      other = el.closest('.space-sheet').querySelectorAll('.reactive-standoff-flow')[1],
      m = e.mounts.resolveElement(other),
      n = e.node(m.nodeKey);
    const copy = JSON.parse(JSON.stringify(n.payload.standoffProperties ?? []));
    copy.push({ id: crypto.randomUUID(), type: 'portal/passage', annotationId: id, start: 1, end: 3 });
    e.commands.setPayloadField(n.key, 'standoffProperties', copy);
  }, stored.tethers[0].a.target.anchorId);
  await endpoint.getByText('Missing or ambiguous target').waitFor();
  await undo();
  await revealAt(1, 5);
  const permissions = await flow.evaluate(async (el) => {
    const e = fixture.e,
      m = e.mounts.resolveElement(el),
      se = e.documentSessions.forNode(m.nodeKey),
      root = se.projection.node(se.rootKey),
      { captureTextEndpoint, confirmEndpoint } = await import('/src/features/scrollspace/tether-context.ts');
    const capture = (a, b) => captureTextEndpoint(e, m.nodeKey, { anchor: a, head: b });
    const reused = confirmEndpoint(e, capture(1, 5), root.placementKey, false);
    let denied = false;
    try {
      confirmEndpoint(e, capture(7, 10), root.placementKey, false);
    } catch (error) {
      denied = String(error).includes('read-only');
    }
    return { reused: reused.target.anchorId, denied };
  });
  assert.equal(permissions.reused, stored.tethers[0].a.target.anchorId);
  assert.ok(permissions.denied);
  await inspector.getByRole('button', { name: 'Relink B', exact: true }).click();
  await note.getByRole('button', { name: 'Choose surface endpoint' }).click();
  await button('Undo Relink Tether').click();
  await button('Connections').click();
  await desk.getByLabel('Authored Tethers', { exact: true }).uncheck();
  assert.equal(await desk.locator('g[data-tether-id]').count(), 0);
  await desk.getByLabel('Authored Tethers', { exact: true }).check();
  await button('Connections').click();
  await inspector.getByText('Delete Tether', { exact: true }).click();
  await button('Undo Delete Tether').click();
  await button('Redo Delete Tether').click();
  await writeFile(
    path.join(output, 'interactions.json'),
    JSON.stringify(
      {
        cancel: true,
        independentSaves: true,
        draftInputGuard: true,
        constrainedReveal: true,
        duplicateAnchorRecovery: true,
        manualAnchorSave: true,
        reopen: true,
        sourceEdits: true,
        movesAndSplits: true,
        deletedAnchorUndoRedo: true,
        readOnlyReuseAndRefusal: true,
        transformations: true,
        overview: true,
        missingOccurrence: true,
        relinkToSticky: true,
        revealExact: true,
        spatialUndoRedo: true,
        manifest: stored.tethers[0],
      },
      null,
      2,
    ),
  );
  await button('Save All Sources').click();
  await desk.locator('[data-source-dirty=false]').waitFor();
  await page.evaluate(async (id) => {
    const n = fixture.n,
      listing = await n.discoverVault('letters'),
      row = listing.documents.find((r) => r.resourceId === id);
    const result = await n.relocateVault({
      operationId: crypto.randomUUID(),
      vault: 'letters',
      kind: 'pair',
      source: 'letters/letter.ink',
      destination: 'letters/relocated.ink',
      baselines: [{ resourceId: id, baseline: row.baseline }],
    });
    if (result.phase !== 'relocated') throw Error(JSON.stringify(result));
  }, stored.tethers[0].a.target.documentId);
  await open();
  await button('Tethers').click();
  await revealAt(1, 5);
  await writeFile(
    path.join(output, 'relocation.json'),
    JSON.stringify({ identity: stored.tethers[0].a.target.documentId, restoredAfterRename: true }, null, 2),
  );
  await writeFile(path.join(output, 'margins.json'), JSON.stringify(results, null, 2));
  // Exercise a passage whose canonical note remains mounted across finite faces.
  await note.getByLabel('Move Scroll').focus();
  await button('Surfaces').click();
  await surfaceInspector.getByLabel('Height').fill('168');
  await surfaceInspector.getByLabel('Height').press('Enter');
  await button('Surfaces').click();
  const noteFlows = note.locator('.reactive-standoff-flow');
  await noteFlows.first().evaluate((el) => {
    const m = fixture.e.mounts.resolveElement(el).handle;
    m.focus();
    const end = m.captureText().length;
    m.restoreInlineSelection({ anchor: end, head: end });
  });
  for (const text of [
    'Read the postscript alongside the date.',
    'Compare the account in Florence.',
    'Look for a reply in the next letter.',
  ]) {
    await page.keyboard.press('Enter');
    await frame();
    await page.keyboard.insertText(text);
  }
  await menu('Create Tether from Here', 1, 5, noteFlows.last());
  await card.getByRole('button', { name: 'Choose surface endpoint' }).click();
  await inspector.getByLabel('Label', { exact: true }).waitFor();
  await note.getByRole('button', { name: 'Previous note face' }).click();
  await endpoint.getByText('Another note face').waitFor();
  await revealAt(1, 5);
  assert.equal(await noteFlows.last().evaluate((el) => el === document.activeElement), true);
  await writeFile(
    path.join(output, 'finite-note.json'),
    JSON.stringify({ hiddenFace: true, revealedExactRange: true }, null, 2),
  );
  const samples = [];
  for (const total of [1, 100, 1000]) {
    const distant = [0, 1].map((i) => ({ ...stored.surfaces[0], id: 'far' + i, x: 4800 + i * 900 }));
    const outside = Array.from({ length: total - 1 }, (_, i) => ({
      ...stored.tethers[0],
      id: 'remote-' + i,
      a: { binding: 'occurrence', occurrenceId: 'far0' },
      b: { binding: 'occurrence', occurrenceId: 'far1' },
    }));
    await writeFile(
      filename,
      JSON.stringify({
        ...stored,
        surfaces: [...stored.surfaces, ...distant],
        tethers: [stored.tethers[0], ...outside],
      }),
    );
    await open();
    await desk.locator('.tether-hit').waitFor({ state: 'attached' });
    await frame();
    const unrelated = sheet.locator('.reactive-standoff-flow').nth(1);
    const sample = await unrelated.evaluate(async (el) => {
      const e = fixture.e,
        m = e.mounts.resolveElement(el).handle;
      m.focus();
      m.restoreInlineSelection({ anchor: 3, head: 3 });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const diagnostic = (await import('/src/features/scrollspace/tether-geometry.ts')).tetherWork.get(
        el.closest('.space-camera'),
      );
      const type = (insert) =>
        el.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: insert ? 'insertText' : 'deleteContentBackward',
            data: insert ? 'x' : null,
          }),
        );
      const cold = { ...diagnostic };
      type(true);
      await new Promise(requestAnimationFrame);
      type(false);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const warm = { ...diagnostic };
      const field = el.closest('.space-field'),
        before = field.dataset.visibilityPasses,
        restored = m.captureText(),
        counters = { snapshots: 0, sourceLookups: 0, rangeQueries: 0, fetches: 0 };
      const own = (o, k, n) => {
        const old = o[k];
        o[k] = function (...args) {
          counters[n]++;
          return old.apply(this, args);
        };
        return () => (o[k] = old);
      };
      const stop = [
        own(e.repository, 'snapshot', 'snapshots'),
        own(e.repository, 'findDocumentResource', 'sourceLookups'),
        own(e.measurements, 'retainedRangeRects', 'rangeQueries'),
        own(window, 'fetch', 'fetches'),
      ];
      const times = [];
      try {
        for (let i = 0; i < 40; i++) {
          const at = performance.now();
          el.dispatchEvent(
            new InputEvent('beforeinput', {
              bubbles: true,
              cancelable: true,
              inputType: i % 2 ? 'deleteContentBackward' : 'insertText',
              data: i % 2 ? null : 'x',
            }),
          );
          times.push(performance.now() - at);
          await new Promise(requestAnimationFrame);
        }
      } finally {
        stop.forEach((f) => f());
      }
      return {
        firstDirty: {
          resolutions: warm.resolutions - cold.resolutions,
          measurements: warm.measurements - cold.measurements,
        },
        resolutions: diagnostic.resolutions - warm.resolutions,
        measurements: diagnostic.measurements - warm.measurements,
        counters,
        visibilityPasses: Number(field.dataset.visibilityPasses) - Number(before),
        restored: restored === m.captureText(),
        paths: field.querySelectorAll('.tether-hit').length,
        editors: field.querySelectorAll('.reactive-standoff-flow').length,
        projections: e.projections.size,
        subscribers: e.repository.changeSubscribers.size,
        observers: { ...window.proofObservers },
        times,
      };
    });
    assert.equal(sample.resolutions, 0);
    assert.equal(sample.measurements, 0);
    assert.equal(sample.paths, 1);
    assert.equal(sample.visibilityPasses, 0);
    assert.ok(sample.restored);
    assert.deepEqual(sample.counters, { snapshots: 0, sourceLookups: 0, rangeQueries: 0, fetches: 0 });
    if (samples.length)
      for (const k of ['editors', 'projections', 'subscribers', 'observers'])
        assert.deepEqual(sample[k], samples[0][k]);
    samples.push({ total, ...sample });
    await writeFile(path.join(output, 'typing.json'), JSON.stringify(samples, null, 2));
  }
  await menu('Create Tether from Here', 8, 12);
  const camera = desk.getByLabel('Space viewport');
  await camera.evaluate((el) => el.scrollTo(5650, 600));
  const far = desk.locator('[data-occurrence=far0]');
  await far.getByRole('button', { name: 'Choose surface endpoint' }).waitFor();
  await sheet.waitFor({ state: 'detached' });
  await far.getByRole('button', { name: 'Choose surface endpoint' }).click();
  await inspector.getByLabel('Label', { exact: true }).waitFor();
  assert.equal(await sheet.count(), 0);
  await button('Save Space').click();
  await desk.locator('[data-space-dirty=false]').waitFor();
  assert.equal(JSON.parse(await readFile(filename)).tethers.at(-1).b.occurrenceId, 'far0');
  await button('Open in Flint').click();
  const flint = page.locator('.flint-application:not(.space-stage)').last();
  const ordinaryLeft = flint.getByRole('button', { name: 'Left margin', exact: true }).first(),
    ordinaryRight = flint.getByRole('button', { name: 'Right margin', exact: true }).first();
  await ordinaryLeft.waitFor();
  assert.equal(await ordinaryLeft.getAttribute('aria-pressed'), 'false');
  assert.equal(await ordinaryRight.getAttribute('aria-pressed'), 'false');
  await ordinaryLeft.click();
  assert.equal(await ordinaryLeft.getAttribute('aria-pressed'), 'true');
  assert.equal(await ordinaryRight.getAttribute('aria-pressed'), 'false');
  await ordinaryRight.click();
  assert.equal(await ordinaryRight.getAttribute('aria-pressed'), 'true');
  await ordinaryLeft.click();
  await ordinaryRight.click();
  const target = stored.surfaces.find((s) => s.note).note.noteId;
  await flint
    .locator('[data-liminal-target="' + target + '"]')
    .first()
    .evaluate((el) => el.click());
  await flint
    .locator('[data-liminal-note="' + target + '"] .reactive-standoff-flow')
    .first()
    .waitFor();
  await writeFile(
    path.join(output, 'navigation.json'),
    JSON.stringify(
      { firstEndpointCulledAtCommit: true, flintMarginsIndependent: true, flintDrawerNote: true },
      null,
      2,
    ),
  );
  assert.deepEqual(errors, []);
}
