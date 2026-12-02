import { scrollPanel, scrollSave } from './qualify-scroll-controls.mjs';
import assert from 'node:assert/strict';
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
export async function qualify({ page, url, root, source, output, base }) {
  const file = path.join(root, 'Composition.scroll'),
    a = base.surfaces[0];
  Object.assign(a, { id: 'letter', width: 450 });
  base.principalOccurrenceId = a.id;
  const florence = path.join(root, 'Florence.ink');
  await copyFile('vaults/imported/documents/michelangelo-letters/1525-[660c227c].ink', florence);
  base.resources.push({
    ref: 'florence',
    kind: 'document',
    resourceId: JSON.parse(await readFile(florence)).resourceId,
    locationHint: 'letters/Florence.ink',
  });
  base.surfaces.push({
    ...a,
    id: 'florence',
    ref: 'florence',
    x: 3100,
    y: 0,
    z: 1,
  });
  await writeFile(file, JSON.stringify(base));
  const desk = page.locator('.persistent-space'),
    btn = (name) => desk.getByRole('button', { name, exact: true }),
    surf = (id) => desk.locator('[data-occurrence="' + id + '"]'),
    flow = (id) => surf(id).locator('.reactive-standoff-flow'),
    port = desk.getByLabel('Space viewport');
  const frame = () =>
    page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))),
        ),
    );
  const shot = async (name) => {
    await frame();
    await desk.screenshot({ path: path.join(output, name + '.png') });
  };
  let firstLaunch = true;
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const open = async () => {
    await page.goto(url + '?desktop');
    const launch = page.getByRole('button', { name: 'Scroll', exact: true });
    await launch.waitFor();
    if (firstLaunch) {
      assert.match(await launch.getAttribute('title'), /drafting table/);
      await page.screenshot({ path: path.join(output, '00-desktop.png') });
      firstLaunch = false;
    }
    await launch.dblclick();
    await desk.getByRole('button', { name: /Composition.scroll/ }).click();
    await flow('letter').first().waitFor();
  };
  const save = async () => {
    await scrollSave(desk,'Save Space');
    await desk.locator('[data-space-dirty=false]').waitFor();
    return JSON.parse(await readFile(file));
  };
  const choose = async (id) => {
    let s = surf(id);
    if (!(await s.count())) {
      await scrollPanel(desk,'Surfaces');
      const panel = desk.getByLabel('Surface Inspector');
      await panel.locator('button[data-occurrence-id="' + id + '"]').click();
      await scrollPanel(desk,'Surfaces',false);
    }
    await s.getByLabel('Move Scroll').focus();
    await frame();
  };
  const cut = async (id, skip, capture) => {
    await choose(id);
    await btn('Scissors').click();
    await desk.locator('.cut-preview').waitFor();
    if (capture) for (let i = 0; i < skip; i++) await port.press('ArrowDown');
    await frame();
    if (capture) await shot('02-cut-preview');
    if (capture) await port.press('Enter');
    else {
      const row = flow(id).nth(skip + 1);
      await row.scrollIntoViewIfNeeded();
      await row.click({ position: { x: 12, y: 2 } });
    }
    await desk.locator('.cut-preview').waitFor({ state: 'detached' });
    await frame();
  };
  let baseline;
  await open();
  await page.getByRole('region', { name: 'Scroll application' }).waitFor();
  await shot('01-original');
  const count = await flow(a.id).count();
  async function menu(id, i, name, start = 1, end = 5) {
    await flow(id)
      .nth(i)
      .evaluate(
        (el, [start, end]) => {
          const m = fixture.e.mounts.resolveElement(el).handle;
          m.focus();
          m.restoreInlineSelection({ anchor: start, head: end });
          const b = el.getBoundingClientRect();
          el.dispatchEvent(
            new MouseEvent('contextmenu', {
              button: 2,
              bubbles: true,
              cancelable: true,
              clientX: b.left + 5,
              clientY: b.top + 5,
            }),
          );
        },
        [start, end],
      );
    await page.getByRole('menuitem', { name, exact: true }).click();
    await frame();
  }
  await menu(a.id, 3, 'Attach Sticky Note');
  const sticky = desk.locator('[data-kind=sticky-note]');
  await sticky.locator('.reactive-standoff-flow').first().waitFor();
  await page.keyboard.insertText('Compare the two dates.');
  await menu(a.id, 3, 'Create Tether from Here');
  await sticky.getByRole('button', { name: 'Choose surface endpoint' }).click();
  const tetherPanel = desk.getByLabel('Tether Inspector');
  await tetherPanel.waitFor();
  await scrollPanel(desk,'Tethers',false);
  // Keep the note beside the composition in this fixture. Real authoring and source saves precede the byte comparison.
  await scrollSave(desk,'Save All Sources');
  await desk.locator('[data-source-dirty=false]').waitFor();
  const authored = await save();
  const ns = authored.surfaces.find((s) => s.note);
  Object.assign(ns, { x: 980, y: 180, width: 250 });
  ns.note.attachment = 'fixed';
  await writeFile(file, JSON.stringify(authored));
  await open();
  baseline = await readFile(source, 'utf8');
  const revision = () => page.evaluate(() => fixture.e.repository.state.revision);
  // Admit both source Documents before measuring authoring. Native admission itself advances the workspace revision.
  await choose('florence');
  await flow('florence').first().waitFor();
  await choose(a.id);
  await flow(a.id).first().waitFor();
  const secondBefore = await readFile(florence);
  await page.setViewportSize({ width: 1650, height: 1400 });
  const maximize = page.getByRole('button', { name: 'Maximize window', exact: true });
  if (await maximize.count()) await maximize.first().click();
  await frame();
  const canonicalBefore = await revision();
  await choose(a.id);
  await btn('Scissors').click();
  await port.press('Escape');
  await desk.locator('[data-space-dirty=false]').waitFor();
  await cut(a.id, 1, true);
  let state = await save();
  let g = state.composition.groups[0],
    b = g.sections[1].id;
  assert.equal(state.surfaces.find((s) => s.note).note.paperId, b);
  assert.equal(state.tethers[0].a.preferredOccurrenceId, b);
  assert.equal(await flow(a.id).count(), 2);
  assert.equal(await flow(b).count(), count - 2);
  await choose(b);
  for (let i = 0; i < 15; i++) await surf(b).getByLabel('Move Scroll').press('ArrowRight');
  await shot('03-separated');
  const preDrag = await save();
  for (const movingId of [a.id, b]) {
    await choose(movingId);
    const grip = surf(movingId).getByLabel('Move Scroll');
    await grip.scrollIntoViewIfNeeded();
    const upper = await surf(a.id).boundingBox(), lower = await surf(b).boundingBox();
    const r = await grip.boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    const sign = movingId === b ? 1 : -1;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + sign * (upper.x - lower.x), y + sign * (upper.y + upper.height - lower.y), { steps: 8 });
    await surf(movingId).locator('.cut-edge[data-magnetic=snapped]').waitFor();
    await page.mouse.up();
    await btn('Undo Rejoin Sections').waitFor();
    assert.equal(await surf(a.id).getAttribute('data-selected'), 'true');
    assert.equal(await flow(a.id).count(), count);
    const joined = await save();
    assert.equal(joined.composition.groups.length, 0);
    assert.equal(joined.surfaces.some(s => s.id === b), false);
    const paper = joined.surfaces.find(s => s.id === a.id);
    assert.equal(paper.section, undefined);
    assert.equal(paper.x, preDrag.surfaces.find(s => s.id === (movingId === b ? a.id : b)).x);
    assert.equal(joined.surfaces.find(s => s.note).note.paperId, a.id);
    assert.equal(joined.tethers[0].a.preferredOccurrenceId, a.id);
    assert.equal(await revision(), canonicalBefore);
    await btn('Undo Rejoin Sections').click();
    assert.deepEqual((await save()).surfaces, preDrag.surfaces);
    await btn('Redo Rejoin Sections').click();
    assert.deepEqual((await save()).surfaces, joined.surfaces);
    await btn('Undo Rejoin Sections').click();
    assert.deepEqual((await save()).composition, preDrag.composition);
  }
  await cut(b, 2);
  state = await save();
  g = state.composition.groups[0];
  const tail = g.sections[2].id;
  assert.equal(g.cuts.length, 2);
  assert.equal(g.sections[1].top !== undefined && g.sections[1].bottom !== undefined, true);
  await btn('Zoom out').click();
  await frame();
  const panel = desk.getByLabel('Composition Inspector');
  async function inspector(id, target) {
    if (await panel.count()) await btn('Close composition').click();
    await choose(id);
    await btn('Composition').click();
    if (target) await panel.getByLabel('Attach material').selectOption(target);
  }
  await inspector(a.id, tail);
  await btn('Read selected then target').click();
  state = await save();
  assert.deepEqual(state.composition.groups[0].proposed, [a.id, tail, b]);
  await panel.getByLabel('Canonical order').check();
  assert.ok((await desk.locator('.composition-lines [data-kind=canonical]').count()) > 0);
  await shot('04-alternative');
  await panel.getByLabel('Canonical order').uncheck();
  await btn('Close composition').click();
  // Use the actual pointer and cut-edge highlights at the composed camera scale.
  await btn('Zoom out').click();
  await choose(tail);
  await surf(tail).getByLabel('Move Scroll').scrollIntoViewIfNeeded();
  await frame();
  const rect = await surf(a.id).boundingBox(),
    moving = await surf(tail).boundingBox(),
    grip = await surf(tail).getByLabel('Move Scroll').boundingBox();
  const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + rect.x - moving.x + 3, from.y + rect.y + rect.height - moving.y + 3, {
    steps: 8,
  });
  await frame();
  const seam = surf(tail).locator('.cut-edge.top');
  await surf(tail).locator('.cut-edge.top[data-magnetic=snapped]').waitFor();
  await page.keyboard.down('Alt');
  await frame();
  assert.equal(await seam.getAttribute('data-magnetic'), null);
  await page.keyboard.up('Alt');
  await frame();
  assert.equal(await seam.getAttribute('data-magnetic'), 'snapped');
  await page.mouse.up();
  await btn('Undo Join Sections').waitFor();
  state = await save();
  assert.deepEqual(state.composition.groups[0].joins, [{ a: a.id, b: tail }]);
  await shot('05-joined');
  const aligned = async () => {
    await frame();
    const upper = await surf(a.id).boundingBox(),
      lower = await surf(tail).boundingBox();
    assert.ok(
      Math.abs(upper.x - lower.x) < 1 && Math.abs(upper.y + upper.height - lower.y) < 1,
      JSON.stringify({ upper, lower }),
    );
  };
  await aligned();
  await btn('Undo Join Sections').click();
  await btn('Redo Join Sections').click();
  await aligned();
  await btn('Zoom in').click();
  await aligned();
  // Increase and restore the upper paper's content height while its lower neighbor remains attached.
  const originalHeight = (await surf(a.id).boundingBox()).height;
  await surf(a.id)
    .locator('.space-local')
    .evaluate((el) => (el.style.paddingBottom = '120px'));
  await aligned();
  assert.ok((await surf(a.id).boundingBox()).height > originalHeight + 20);
  await surf(a.id)
    .locator('.space-local')
    .evaluate((el) => el.style.removeProperty('padding-bottom'));
  await aligned();
  async function tug(dx, { alt = false, cancel = false } = {}) {
    const grip = surf(tail).getByLabel('Move Scroll');
    await grip.scrollIntoViewIfNeeded();
    const r = await grip.boundingBox();
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    if (alt) await page.keyboard.down('Alt');
    await page.mouse.move(r.x + r.width / 2 + dx, r.y + r.height / 2);
    await frame();
    if (cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
    if (alt) await page.keyboard.up('Alt');
    await frame();
  }
  await tug(30, { cancel: true });
  await tug(15);
  await aligned();
  await desk.locator('[data-space-dirty=false]').waitFor();
  await tug(4, { alt: true });
  await btn('Undo Separate Sections').click();
  await aligned();
  await tug(22);
  await btn('Undo Separate Sections').click();
  await aligned();
  await btn('Zoom out').click();

  await inspector(a.id, tail);
  await panel.getByRole('button', { name: /^Separate/ }).click();
  await inspector(a.id, b);
  await panel.getByLabel('Extend strand').selectOption('below');
  await btn('Attach strand').click();
  await inspector(b, tail);
  await panel.getByLabel('Extend strand').selectOption('below');
  await btn('Attach strand').click();
  await inspector(b, 'florence');
  await panel.getByLabel('Extend strand').selectOption('right');
  await btn('Attach strand').click();
  state = await save();
  assert.equal(state.composition.junctions.length, 3);
  await panel.getByLabel('Continuity Lines').uncheck();
  await panel.getByLabel('Proposed sequence').uncheck();
  await btn('Close composition').click();
  await btn('Zoom out').click();
  await port.evaluate((el) => el.scrollTo(780, 600));
  await frame();
  await port.evaluate((el) => el.scrollTo(780, 585));
  await frame();
  await shot('06-strands');
  await btn('Zoom in').click();
  await inspector(b, 'florence');
  await panel.getByRole('button', { name: /^Detach right/ }).click();
  await btn('Undo Detach strand').click();
  await btn('Redo Detach strand').click();
  await btn('Undo Detach strand').click();
  await btn('Restore original paper').click();
  assert.equal(await flow(a.id).count(), count);
  await btn('Undo Restore original paper').click();
  state = await save();
  assert.equal(await readFile(source, 'utf8'), baseline);
  assert.equal(await revision(), canonicalBefore);
  assert.deepEqual(await readFile(florence), secondBefore);
  await btn('Space menu').click();
  await btn('Close Space').click();
  await open();
  assert.deepEqual((await save()).composition, state.composition);
  console.log('Authoring, sequences and persistence passed', count);
  await scrollPanel(desk,'Tethers',true);
  await tetherPanel.getByRole('button', { name: 'Reveal A' }).click();
  await frame();
  assert.equal(
    await page.evaluate(() => document.activeElement.closest('[data-occurrence]')?.dataset.occurrence),
    b,
  );
  await scrollPanel(desk,'Tethers',false);
  async function edit(id, i, text) {
    const el = flow(id).nth(i);
    await el.evaluate((el) => {
      const h = fixture.e.mounts.resolveElement(el).handle;
      h.focus();
      h.restoreInlineSelection({ anchor: 1, head: 1 });
    });
    await page.keyboard.insertText(text);
    await frame();
  }
  await inspector(a.id, tail);
  await btn('Join below').click();
  await btn('Close composition').click();
  await aligned();
  const beforeTyping = (await surf(a.id).boundingBox()).height;
  await edit(a.id, 0, 'A letter from Florence. '.repeat(12));
  await aligned();
  assert.ok((await surf(a.id).boundingBox()).height > beforeTyping + 8, 'Typing must grow the upper Section');
  await page.evaluate(() => fixture.e.repository.undo());
  await aligned();
  assert.ok(Math.abs((await surf(a.id).boundingBox()).height - beforeTyping) < 1);
  await btn('Undo Join Sections').click();
  await edit(a.id, 0, 'P5A');
  await edit(b, 1, 'P5B');
  await desk.locator('[data-source-dirty=true]').waitFor();
  await choose(b);
  await surf(b).getByLabel('Move Scroll').press('ArrowLeft');
  assert.ok(
    await flow(b)
      .nth(1)
      .innerText()
      .then((t) => t.includes('P5B')),
  );
  await btn('Undo Move Scroll').click();
  assert.ok((await flow(b).nth(1).innerText()).includes('P5B'));
  await page.evaluate(() => fixture.e.repository.undo());
  await frame();
  assert.ok(!(await flow(b).nth(1).innerText()).includes('P5B'));
  assert.ok((await flow(a.id).first().innerText()).includes('P5A'));
  await save();
  assert.equal(await readFile(source, 'utf8'), baseline);
  await scrollSave(desk,'Save All Sources');
  await desk.locator('[data-source-dirty=false]').waitFor();
  assert.notEqual(await readFile(source, 'utf8'), baseline);
  // An interior split belongs to its Section. At the cut the new paragraph awaits an explicit assignment.
  const split = async (id, i) => {
    await flow(id)
      .nth(i)
      .evaluate((el) => {
        const e = fixture.e;
        e.commands.splitStandoff(e.mounts.resolveElement(el).nodeKey, 1);
      });
    await frame();
  };
  const beforeRows = await flow(b).count();
  const edgeRevision = await revision();
  for (const [id, i, end] of [
    [a.id, 1, true],
    [b, 0, false],
  ])
    await flow(id)
      .nth(i)
      .evaluate((el, end) => {
        const m = fixture.e.mounts.resolveElement(el).handle;
        const n = end ? fixture.e.node(fixture.e.mounts.resolveElement(el).nodeKey).inlineContent.length : 0;
        m.focus();
        m.restoreInlineSelection({ anchor: n, head: n });
        el.dispatchEvent(
          new InputEvent('beforeinput', {
            inputType: end ? 'deleteContentForward' : 'deleteContentBackward',
            bubbles: true,
            cancelable: true,
          }),
        );
      }, end);
  await frame();
  assert.equal(await revision(), edgeRevision, 'Deleting across a cut must preserve both paragraphs.');
  await flow(b)
    .first()
    .evaluate((el) => {
      const e = fixture.e,
        se = e.documentSessions.forNode(e.mounts.resolveElement(el).nodeKey),
        first = se.projection.node(e.mounts.resolveElement(el).nodeKey),
        next = e.adjacentSibling(first.key, 1);
      e.commands.joinStandoff(first.key, next.key);
    });
  await frame();
  assert.equal(await flow(b).count(), beforeRows - 1);
  await inspector(b, tail);
  await panel.getByText(/recorded paragraph.*unavailable/).waitFor();
  await page.evaluate(() => fixture.e.repository.undo());
  await frame();
  assert.equal(await flow(b).count(), beforeRows);
  await btn('Close composition').click();
  await split(b, 1);
  assert.equal(await flow(b).count(), beforeRows + 1);
  await page.evaluate(() => fixture.e.repository.undo());
  await frame();
  assert.equal(await flow(b).count(), beforeRows);
  await split(a.id, 1);
  await inspector(a.id, b);
  const unassigned = panel.getByRole('button', { name: /Assign unassigned/ });
  await unassigned.waitFor();
  assert.equal(await flow(a.id).count(), 2);
  await unassigned.click();
  assert.equal(await flow(a.id).count(), 3);
  await btn('Undo Assign boundary paragraph').click();
  await unassigned.waitFor();
  await page.evaluate(() => fixture.e.repository.undo());
  await frame();
  assert.equal(await unassigned.count(), 0);
  await btn('Close composition').click();
  await scrollSave(desk,'Save All Sources');
  await desk.locator('[data-source-dirty=false]').waitFor();
  await performanceProof({
    page,
    state,
    open,
    frame,
    file,
    output,
    port,
    flow,
  });
  await writeFile(
    path.join(output, 'acceptance.json'),
    JSON.stringify(
      {
        originalParagraphs: count,
        cuts: g.cuts.length,
        sourceBytesUnchanged: true,
        sections: g.sections.map((s) => s.id),
        junctions: state.composition.junctions.length,
        magneticDrag: true,
        twoSectionRejoinFromEitherGripAndUndo: true,
        magneticModifierAndCancellation: true,
        magneticReleaseHysteresis: true,
        joinedContentGrowthAndUndo: true,
        independentSavesAndUndo: true,
        passageAndMarginaliaFollowCut: true,
        interiorSplitAndBoundaryAssignment: true,
        cutBoundaryDeleteGuard: true,
        canonicalMergeAndRecovery: true,
      },
      null,
      2,
    ),
  );
  assert.deepEqual(errors, []);
}

async function performanceProof({ page, state, open, frame, file, output, port, flow }) {
  const samples = [];
  for (const distant of [0, 10, 100]) {
    const m = structuredClone(state),
      g = m.composition.groups[0];
    const a = m.surfaces.find((s) => s.id === g.sections[0].id);
    for (let i = 0; i < distant / 2; i++) {
      const id = 'far-' + i,
        first = id + 'a',
        second = id + 'b',
        upper = id + 'u',
        lower = id + 'l',
        original = g.original;
      m.composition.groups.push({
        id,
        ref: g.ref,
        original,
        originalPaper: { id: first, x: 7000 + i * 500, y: 0, width: a.width, z: a.z },
        sections: [
          { id: first, members: original.slice(0, 2), bottom: upper },
          { id: second, members: original.slice(2), top: lower },
        ],
        cuts: [
          {
            id: id + 'c',
            sourceSection: first,
            createdSection: second,
            upperMembers: original.slice(0, 2),
            lowerMembers: original.slice(2),
            upperEdge: upper,
            lowerEdge: lower,
            before: original[1],
            after: original[2],
          },
        ],
        proposed: [first, second],
        joins: [{ a: first, b: second }],
      });
      for (const [j, occ] of [first, second].entries())
        m.surfaces.push({
          ...a,
          section: id,
          id: occ,
          x: 7000 + i * 500,
          y: j * 450,
        });
    }
    await writeFile(file, JSON.stringify(m));
    await open();
    await port.evaluate((el) => el.scrollTo(780, 570));
    await frame();
    const sample = await flow(a.id)
      .first()
      .evaluate(async (el) => {
        const e = fixture.e,
          h = e.mounts.resolveElement(el).handle,
          port = el.closest('.space-camera');
        h.focus();
        h.restoreInlineSelection({ anchor: 1, head: 1 });
        const stats = (await import('/src/features/scrollspace/composition-desk.tsx')).compositionWork.get(
          port,
        );
        const tethers = (await import('/src/features/scrollspace/tether-geometry.ts')).tetherWork.get(port);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const start = { ...stats },
          tetherStart = { ...tethers },
          original = h.captureText(),
          times = [];
        let snapshots = 0;
        const snap = e.repository.snapshot;
        e.repository.snapshot = function (...args) {
          snapshots++;
          return snap.apply(this, args);
        };
        try {
          for (let i = 0; i < 16; i++) {
            const t = performance.now();
            el.dispatchEvent(
              new InputEvent('beforeinput', {
                inputType: i % 2 ? 'deleteContentBackward' : 'insertText',
                data: i % 2 ? null : 'X',
                bubbles: true,
                cancelable: true,
              }),
            );
            times.push(performance.now() - t);
            await new Promise(requestAnimationFrame);
          }
        } finally {
          e.repository.snapshot = snap;
        }
        return {
          inventories: stats.inventories - start.inventories,
          magneticCandidates: stats.magneticCandidates - start.magneticCandidates,
          paths: stats.paths - start.paths,
          tetherPaths: tethers.paths - tetherStart.paths,
          snapshots,
          restored: h.captureText() === original,
          editors: port.querySelectorAll('.reactive-standoff-flow').length,
          projections: e.projections.size,
          handlersMs: times,
          distantMounted: port.querySelectorAll('[data-section^="far-"]').length,
        };
      });
    samples.push({ distant, ...sample });
    console.log('Distant Section qualification', distant, sample);
    for (const k of [
      'inventories',
      'magneticCandidates',
      'paths',
      'tetherPaths',
      'snapshots',
      'distantMounted',
    ])
      assert.equal(sample[k], 0, k);
    assert.ok(sample.restored);
    assert.equal(sample.editors, samples[0].editors);
    assert.equal(sample.projections, samples[0].projections);
  }
  await writeFile(path.join(output, 'bounded-work.json'), JSON.stringify(samples, null, 2));
}
