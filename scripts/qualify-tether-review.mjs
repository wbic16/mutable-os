import assert from 'node:assert/strict';
import path from 'node:path';
import Database from 'better-sqlite3';
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { trackObservers } from './qualify-liminal-flint.mjs';
import { qualifyPerformance } from './qualify-tether-performance.mjs';

export async function qualify({ page, url, root, source, output, base }) {
  await page.addInitScript(trackObservers);
  const errors = [],
    semanticWrites = [],
    semanticChanges = [];
  await page.exposeFunction('recordSemanticChange', (kind) => semanticChanges.push(kind));
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('request', (req) => {
    if (
      req.method() === 'POST' &&
      /\/api\/(?:sqlite\/)?(knowledge|entities|claims|relationships|cardex)/i.test(
        new URL(req.url()).pathname,
      ) &&
      /(?:"recordType"\s*:\s*"(?:Relationship|Claim|ClaimParticipant)"|"op"\s*:\s*"relationship-create")/.test(
        req.postData() ?? '',
      )
    )
      semanticWrites.push({ url: new URL(req.url()).pathname, body: req.postData()?.slice(0, 160) });
  });
  const second = path.join(root, 'Florence.ink'),
    file = path.join(root, 'Correspondence.scroll');
  await copyFile('vaults/imported/documents/michelangelo-letters/1525-[660c227c].ink', second);
  const secondId = JSON.parse(await readFile(second)).resourceId;
  function semanticCounts() {
    const db = new Database(path.join(root, '.mutable', 'mutable.db'), {
      readonly: true,
      fileMustExist: true,
    });
    try {
      return db
        .prepare(
          'SELECT (SELECT COUNT(*) FROM Claim) AS claims, (SELECT COUNT(*) FROM Relationship) AS relationships',
        )
        .get();
    } finally {
      db.close();
    }
  }
  const baselineSemantic = semanticCounts();
  const a = base.surfaces[0];
  Object.assign(a, { id: 'bologna', width: 440, x: 0, y: 0 });
  base.principalOccurrenceId = a.id;
  base.resources.push({
    ref: 'florence',
    kind: 'document',
    resourceId: secondId,
    locationHint: 'letters/Florence.ink',
  });
  base.surfaces.push(
    { ...a, id: 'florence', ref: 'florence', x: 760, z: 1 },
    {
      ...a,
      id: 'source-card',
      ref: 'florence',
      x: 486,
      y: 460,
      width: 240,
      z: 2,
      type: 'resource-card',
      presentation: undefined,
    },
  );
  await writeFile(file, JSON.stringify(base));
  const desk = page.locator('.persistent-space'),
    surface = (id) => desk.locator('[data-occurrence="' + id + '"]'),
    button = (name) => desk.getByRole('button', { name, exact: true }),
    inspector = desk.getByLabel('Tether Inspector'),
    picker = inspector.getByLabel('Select Tether'),
    viewport = desk.getByLabel('Space viewport'),
    flow = (id, i = 0) => surface(id).locator('.reactive-standoff-flow').nth(i);
  const frame = () =>
    page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))),
        ),
    );
  async function open() {
    await page.goto(url + '?desktop');
    await page.locator('[data-desktop-application=scrollspace]').dblclick();
    await desk.getByRole('button', { name: /Correspondence.scroll/ }).click();
    await flow(a.id).waitFor();
    await page.evaluate(async () => {
      const { watchSemanticChanges } = await import('/src/feature-api/semantic-changes.ts');
      watchSemanticChanges((_, kind) => window.recordSemanticChange(kind));
    });
    await button('Zoom out').click();
    await frame();
  }
  async function home() {
    await viewport.evaluate((el) => el.scrollTo(780, 580));
    await frame();
  }
  async function menu(id, row, start, end, command) {
    await flow(id, row).evaluate(
      (el, [start, end]) => {
        const m = fixture.e.mounts.resolveElement(el).handle;
        m.focus();
        m.restoreInlineSelection({ anchor: start, head: end });
        const r = el.getBoundingClientRect();
        el.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            button: 2,
            clientX: r.left + 6,
            clientY: r.top + 6,
          }),
        );
      },
      [start, end],
    );
    await page.getByRole('menuitem', { name: command, exact: true }).click();
    await frame();
  }
  async function save(all = false) {
    await button(all ? 'Save All' : 'Save Space').click();
    await desk.locator('[data-space-dirty=false]').waitFor();
    if (all) await desk.locator('[data-source-dirty=false]').waitFor();
    return JSON.parse(await readFile(file));
  }
  async function closeInspector() {
    if (await inspector.count()) await button('Tethers').click();
    await frame();
  }
  async function connect(first, last) {
    await closeInspector();
    await button('Tether').click();
    for (const id of [first, last])
      await surface(id).getByRole('button', { name: 'Choose surface endpoint' }).click();
    await picker.waitFor();
    return picker.inputValue();
  }
  async function style(label, route) {
    const input = inspector.getByLabel('Label', { exact: true });
    await input.fill(label);
    await input.press('Tab');
    await inspector.getByLabel('Routing').selectOption(route);
    await frame();
  }
  async function shot(name) {
    await frame();
    await desk.screenshot({ path: path.join(output, name + '.png') });
  }
  async function authorPassage(first, last) {
    await closeInspector();
    await menu(...first, 'Create Tether from Here');
    if (Array.isArray(last)) await menu(...last, 'Connect Tether Here');
    else await surface(last).getByRole('button', { name: 'Choose surface endpoint' }).click();
    await picker.waitFor();
    return picker.inputValue();
  }
  const revision = () => page.evaluate(() => fixture.e.repository.state.revision);
  const files = () => Promise.all([readFile(source, 'utf8'), readFile(second, 'utf8')]);
  await open();
  for (const [id, text] of [
    ['bologna', 'Check the date of the reply.'],
    ['florence', 'Who delivered the letters?'],
  ]) {
    await menu(id, 0, 1, 5, 'Attach Sticky Note');
    await page.keyboard.insertText(text);
    await frame();
  }
  const prepared = await save(true),
    notes = prepared.surfaces.filter((s) => s.note);
  assert.equal(notes.length, 2);
  // Set the opening camera composition of this disposable fixture, then author every link in the application.
  for (let i = 0; i < notes.length; i++) {
    Object.assign(notes[i], { x: 485, y: 50 + i * 220, width: 245 });
    notes[i].note.attachment = 'fixed';
    notes[i].note.leafHeight = 160;
  }
  await writeFile(file, JSON.stringify(prepared));
  await open();
  await home();
  const n1 = notes[0].id,
    n2 = notes[1].id;
  const before = await files(),
    rev = await revision();
  const paperLink = await connect('bologna', 'florence');
  await style('Compare the correspondence', 'curved');
  const paperCard = await connect('bologna', 'source-card');
  await style('Supporting source', 'orthogonal');
  await connect(n1, 'bologna');
  await style('Check this date', 'straight');
  await connect(n1, n2);
  const noteCard = await connect(n2, 'source-card');
  await style('Check the addressee', 'straight');
  const spatial = await save();
  assert.deepEqual(await files(), before);
  assert.equal(await revision(), rev);
  assert.equal(spatial.tethers.length, 5);
  await closeInspector();
  await home();
  await shot('surface-routes');
  await button('Tethers').click();
  await picker.selectOption(noteCard);
  await home();
  await shot('sticky-resource');
  const cross = await authorPassage(['bologna', 0, 1, 6], ['florence', 0, 1, 6]);
  await desk.locator('[data-source-dirty=true]').waitFor();
  const canonicalAfterAnchor = await revision();
  await button('Undo Create Tether').click();
  assert.equal(await revision(), canonicalAfterAnchor);
  assert.equal(await picker.locator('option').count(), 5);
  const anchorRev = await revision();
  await button('Redo Create Tether').click();
  assert.equal(await revision(), anchorRev);
  await picker.selectOption(cross);
  await style('Compare opening passages', 'curved');
  await save();
  assert.deepEqual(await files(), before);
  await save(true);
  const crossBytes = await files();
  assert.notEqual(crossBytes[0], before[0]);
  assert.notEqual(crossBytes[1], before[1]);
  await button('Zoom out').click();
  await home();
  await shot('tether-inspector');
  await closeInspector();
  await button('Zoom in').click();
  await home();
  const midpoint = await desk.locator('[data-tether-id="' + cross + '"] .tether-hit').evaluate((path) => {
    const { x, y } = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM());
    return { x, y };
  });
  await page.mouse.move(midpoint.x, midpoint.y);
  await shot('passages-across-documents');
  const within = await authorPassage(['bologna', 0, 1, 6], ['bologna', 1, 2, 7]);
  await style('Within this letter', 'straight');
  const passageNote = await authorPassage(['florence', 0, 1, 6], n2);
  const blockPassage = await authorPassage(['florence', 0, 2, 2], ['bologna', 1, 2, 7]);
  const stored = await save(true);
  const link = (id) => stored.tethers.find((t) => t.id === id);
  assert.ok(crossBytes[0].includes(link(cross).a.target.anchorId));
  assert.ok(crossBytes[1].includes(link(cross).b.target.anchorId));
  assert.notEqual(link(cross).a.target.documentId, link(cross).b.target.documentId);
  assert.equal(link(within).a.target.documentId, link(within).b.target.documentId);
  assert.equal(link(passageNote).b.occurrenceId, n2);
  assert.equal(link(blockPassage).a.target.kind, 'block');
  // Compare painted SVG endpoints with independently measured native ranges outside timing windows.
  async function contact() {
    return desk.evaluate((desk, id) => {
      const path = desk.querySelector('[data-tether-id="' + id + '"] .tether-hit');
      return ['bologna', 'florence'].map((occ, i) => {
        const el = desk.querySelector('[data-occurrence="' + occ + '"] .reactive-standoff-flow');
        const m = fixture.e.mounts.resolveElement(el).handle,
          a = m.inlineBoundary(1),
          b = m.inlineBoundary(6);
        const range = document.createRange();
        range.setStart(a.node, a.offset);
        range.setEnd(b.node, b.offset);
        const p = path.getPointAtLength(i ? path.getTotalLength() : 0).matrixTransform(path.getScreenCTM());
        const error = Math.min(
          ...[...range.getClientRects()].map((r) =>
            Math.hypot(Math.max(r.left - p.x, p.x - r.right, 0), Math.max(r.top - p.y, p.y - r.bottom, 0)),
          ),
        );
        return { x: p.x, y: p.y, error };
      });
    }, cross);
  }
  await closeInspector();
  await home();
  const geometry = {};
  async function checkGeometry(name) {
    await frame();
    const points = await contact();
    assert.ok(
      points.every((p) => p.error < 2),
      name + JSON.stringify(points),
    );
    geometry[name] = points;
  }
  await checkGeometry('original');
  await viewport.evaluate((el) => el.scrollBy(40, 15));
  await checkGeometry('cameraPan');
  await button('Zoom in').click();
  await checkGeometry('cameraZoom');
  await button('Zoom out').click();
  await home();
  const beforeOverview = await readFile(file, 'utf8');
  await viewport.focus();
  await page.mouse.move(0, 0);
  for (let i = 0; i < 3; i++) await button('Zoom out').click();
  await frame();
  assert.equal(await desk.locator('.tether-layer text').count(), 0);
  assert.ok((await desk.locator('.tether-hit').count()) > 0);
  await button('Reset to 100%').click();
  await button('Zoom out').click();
  await home();
  await checkGeometry('returnToEditing');
  assert.equal(await readFile(file, 'utf8'), beforeOverview);
  await surface('bologna').getByLabel('Left margin', { exact: true }).click();
  await checkGeometry('marginExpanded');
  await surface('bologna').getByLabel('Left margin', { exact: true }).click();
  await surface('bologna').getByLabel('Move Scroll').focus();
  await button('Surfaces').click();
  const w = desk.getByLabel('Surface Inspector').getByLabel('Width', { exact: true });
  await w.fill('500');
  await w.press('Tab');
  await button('Surfaces').click();
  await home();
  await checkGeometry('widthChanged');
  await flow('bologna').evaluate(async (el) => {
    el.style.fontFamily = 'monospace';
    el.style.fontSize = '22px';
    (await import('/src/rendering/font-layout.ts')).notifyFontLayoutChange(el.parentElement);
  });
  await checkGeometry('fontChanged');
  assert.notEqual(geometry.fontChanged[0].x, geometry.widthChanged[0].x);
  await writeFile(path.join(output, 'endpoint-contact.json'), JSON.stringify(geometry, null, 2));
  const resolveIds = stored.tethers.map((t) => t.id);
  await open();
  await home();
  await shot('reopened-correspondence');
  await button('Tethers').click();
  await picker.focus();
  await picker.press('Home');
  await picker.press('End');
  assert.equal(await picker.inputValue(), resolveIds.at(-1));
  await picker.selectOption(cross);
  for (const [side, id] of [
    ['A', 'bologna'],
    ['B', 'florence'],
  ]) {
    const control = inspector.getByRole('button', { name: 'Reveal ' + side });
    await control.focus();
    await control.press('Enter');
    await frame();
    const selection = await page.evaluate(() => {
      const el = document.activeElement;
      return {
        surface: el.closest('[data-occurrence]')?.dataset.occurrence,
        range: fixture.e.mounts.resolveElement(el)?.handle.captureInlineSelection?.(),
      };
    });
    assert.deepEqual(selection, { surface: id, range: { anchor: 1, head: 6 } });
  }
  await closeInspector();
  await home();
  await surface('source-card').getByRole('button', { name: 'Unfurl Document' }).click();
  await save();
  await button('Zoom out').click();
  await viewport.evaluate((el) => el.scrollTo(810, 770));
  await shot('transformed-resource');
  await button('Tethers').click();
  await picker.selectOption(paperCard);
  assert.match(await inspector.locator('fieldset').nth(1).innerText(), /source-card/);
  await picker.selectOption(cross);
  await inspector.getByRole('button', { name: 'Reveal B' }).click();
  await frame();
  assert.equal(
    await page.evaluate(() => document.activeElement.closest('[data-occurrence]')?.dataset.occurrence),
    'florence',
  );
  await closeInspector();
  await surface('source-card').getByLabel('Move Scroll').focus();
  await button('Surfaces').click();
  await desk.getByRole('button', { name: 'Remove from Space' }).click();
  await button('Surfaces').click();
  const broken = await save();
  await open();
  await button('Tethers').click();
  await picker.selectOption(paperCard);
  await inspector.locator('fieldset').nth(1).getByText('Missing occurrence').waitFor();
  await shot('unavailable-recovery');
  assert.deepEqual(broken.tethers, stored.tethers);
  assert.deepEqual(
    await picker.locator('option').evaluateAll((list) => list.map((o) => o.value)),
    resolveIds,
  );
  await page.setExtraHTTPHeaders({ 'X-Qualification-Source': 'readonly' });
  const immutable = await files();
  await open();
  assert.equal(
    await page.evaluate((id) => fixture.n.sourceReadOnly(id), stored.resources[0].resourceId),
    true,
  );
  const reused = await authorPassage(['bologna', 0, 1, 6], n1);
  const readonlySpace = await save();
  assert.equal(
    readonlySpace.tethers.find((t) => t.id === reused).a.target.anchorId,
    link(cross).a.target.anchorId,
  );
  await closeInspector();
  await menu('bologna', 0, 8, 12, 'Create Tether from Here');
  await surface(n1).getByRole('button', { name: 'Choose surface endpoint' }).click();
  await desk
    .getByText(/read-only source has no durable anchor/)
    .first()
    .waitFor();
  await page.keyboard.press('Escape');
  assert.deepEqual(await files(), immutable);
  await desk.locator('[data-space-dirty=false]').waitFor();
  assert.deepEqual(JSON.parse(await readFile(file)).tethers, readonlySpace.tethers);
  await page.setExtraHTTPHeaders({});
  const afterSemantic = semanticCounts();
  assert.deepEqual(afterSemantic, baselineSemantic);
  assert.deepEqual(baselineSemantic, { claims: 0, relationships: 0 });
  assert.deepEqual(semanticChanges, []);
  assert.deepEqual(semanticWrites, []);
  assert.deepEqual(errors, []);
  await writeFile(
    path.join(output, 'acceptance.json'),
    JSON.stringify(
      {
        surfaces: ['scroll–scroll', 'scroll–card', 'sticky–scroll', 'sticky–sticky', 'sticky–resource'],
        passages: ['within document', 'across documents', 'passage–sticky', 'block–passage'],
        simultaneousManifestations: true,
        keyboardRevealBoth: true,
        unavailableEndpointReopened: true,
        stableTetherIds: resolveIds,
        spatialOnlySourceBytesIdentical: true,
        spatialOnlyRepositoryRevisionDelta: 0,
        spatialUndoRedoCanonicalRevisionDelta: 0,
        semanticWrites,
        semanticChanges,
        semanticRowsBefore: baselineSemantic,
        semanticRowsAfter: afterSemantic,
        readOnlyStoreExactAnchorReuseAndFreshAnchorRefusal: true,
        sourceAnchorsSavedIndependently: true,
      },
      null,
      2,
    ),
  );
  await qualifyPerformance({
    page,
    file,
    desk,
    stored,
    open,
    home,
    frame,
    button,
    viewport,
    surface,
    flow,
    connect,
    closeInspector,
    picker,
    inspector,
    output,
    shot,
    cross,
    paperLink,
    n1,
    n2,
  });
  assert.deepEqual(errors, []);
}
