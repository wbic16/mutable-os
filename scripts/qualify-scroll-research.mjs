import { scrollSave } from './qualify-scroll-controls.mjs';
import assert from 'node:assert/strict';
import { readFile, writeFile, copyFile, readdir, rename } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import path from 'node:path';
import Database from 'better-sqlite3';
export async function qualify({ page, url, root, source, output, base }) {
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.stack);
  });
  const second = path.join(root, 'Florence.ink');
  await copyFile('vaults/imported/documents/michelangelo-letters/1525-[660c227c].ink', second);
  const letter = JSON.parse(await readFile(source)),
    other = JSON.parse(await readFile(second)),
    before = await readFile(source, 'utf8');
  const db = new Database(path.join(root, '.mutable', 'mutable.db'));
  // Pre-existing knowledge in the disposable vault, before launching Scroll.
  // An unannotated copy of the second letter exercises the structural fallback.
  for (const b of other.document.blocks)
    if (b.properties?.standoffProperties)
      b.properties.standoffProperties = b.properties.standoffProperties.filter(
        (p) => !['codex/entity-reference', 'codex/claim-reference'].includes(p.type),
      );
  await writeFile(second, JSON.stringify(other));
  const blocks = letter.document.blocks.filter((b) => b.type === 'standoff-editor-block');
  const people = [
    ...new Set(
      blocks.flatMap((b) =>
        b.properties.standoffProperties
          .filter((p) => p.type === 'codex/entity-reference')
          .map((p) => p.value),
      ),
    ),
  ];
  for (const id of people)
    db.prepare('INSERT OR IGNORE INTO Entity(guid,name,nameKey) VALUES(?,?,?)').run(
      id,
      id === people[1] ? 'Buonarroto' : id === people[0] ? 'Letter date' : 'Florence correspondent',
      id,
    );
  for (const id of people.slice(0, 4))
    db.prepare(
      'INSERT INTO Relationship(guid,sourceEntityGuid,typename,targetEntityGuid) VALUES(?,?,?,?)',
    ).run(randomUUID(), id, 'catalogued with', people.at(-1));
  const claim = randomUUID();
  db.prepare('INSERT INTO Claim(guid,expression) VALUES(?,?)').run(
    claim,
    'The letter records a February date.',
  );
  db.prepare(
    "INSERT INTO ClaimEvidence(guid,claimGuid,resourceGuid,blockGuid,sourceContentHash,startIndex,endIndex,coordinate,evidenceKind) VALUES(?,?,?,?,?,0,3,'cell','qualification')",
  ).run(
    randomUUID(),
    claim,
    letter.resourceId,
    blocks[0].id,
    createHash('sha256').update(before).digest('hex'),
  );
  const counts = () =>
    db
      .prepare(
        'SELECT (select count(*) from Relationship) as relationships,(select count(*) from Claim) as claims',
      )
      .get();
  const initial = counts();
  Object.assign(base.surfaces[0], { id: 'bologna', width: 510 });
  base.principalOccurrenceId = 'bologna';
  base.resources.push({
    ref: 'f',
    resourceId: other.resourceId,
    kind: 'document',
    locationHint: 'letters/Florence.ink',
  });
  base.surfaces.push({ ...base.surfaces[0], id: 'florence', ref: 'f', x: 540, z: 1 });
  await writeFile(path.join(root, 'Correspondence.scroll'), JSON.stringify(base));
  await page.setViewportSize({ width: 1700, height: 1080 });
  const desk = page.getByLabel('Scroll application', { exact: true }),
    panel = desk.getByLabel('Research navigation'),
    btn = (name) => desk.getByRole('button', { name, exact: true });
  const frame = () =>
    page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))),
        ),
    );
  async function open(name) {
    await page.goto(url + '?desktop');
    await page.getByRole('button', { name: 'Scroll', exact: true }).dblclick();
    await desk
      .getByRole('button', { name: new RegExp(name + '.scroll') })
      .first()
      .click();
    await desk.locator('.reactive-standoff-flow').first().waitFor();
    const max = page.getByRole('button', { name: 'Maximize window', exact: true });
    if (await max.count()) await max.first().click();
    await frame();
  }
  const shot = async (name) => {
    await frame();
    await page.screenshot({ path: path.join(output, name + '.png') });
  };
  const flow = (id) => desk.locator('[data-occurrence="' + id + '"] .reactive-standoff-flow');
  async function menu(id, i, start, end, label, capture) {
    const node = flow(id).nth(i);
    await node.evaluate(
      (el, [a, b]) => {
        const h = fixture.e.mounts.resolveElement(el).handle;
        h.focus();
        h.restoreInlineSelection({ anchor: a, head: b });
        const r = el.getBoundingClientRect();
        el.dispatchEvent(
          new MouseEvent('contextmenu', {
            button: 2,
            bubbles: true,
            cancelable: true,
            clientX: r.left + 10,
            clientY: r.top + 5,
          }),
        );
      },
      [start, end],
    );
    const item = page.getByRole('menuitem', { name: label, exact: true });
    await item.waitFor();
    if (capture) await shot('01-create-waypoint');
    await item.click();
    await frame();
  }
  await open('Correspondence');
  await btn('Mark source').click();
  await panel.waitFor();
  await btn('Save Waypoints').click();
  await btn('Close research').click();
  await menu('bologna', 3, 1, 5, 'Attach Sticky Note');
  const sticky = desk.locator('[data-kind=sticky-note]').first();
  await sticky.waitFor();
  await sticky.getByLabel('Move Scroll').focus();
  await btn('Mark source').click();
  await btn('Save Waypoints').click();
  await frame();
  const points = await Promise.all(
    (await readdir(root))
      .filter((f) => f.endsWith('.waypoint'))
      .map(async (f) => JSON.parse(await readFile(path.join(root, f)))),
  );
  assert.ok(points.some((w) => w.target.kind === 'resource'));
  assert.ok(points.some((w) => w.target.kind === 'note'));
  await btn('Reveal Waypoint').click();
  await panel.getByText('Available target', { exact: true }).waitFor();
  await btn('Close research').click();
  await menu('bologna', 0, 4, 18, 'Start Trail Here', true);
  await panel.waitFor();
  await panel.getByLabel('Trail title').fill('Letters between Bologna and Florence');
  await panel.getByLabel('Trail title').press('Tab');
  await menu('florence', 0, 1, 1, 'Add Waypoint to Trail');
  await menu('bologna', 1, 3, 20, 'Add Waypoint to Trail');
  const stops = panel.locator('.trail-stop');
  assert.equal(await stops.count(), 3);
  const jot = panel.getByLabel('Jotting after stop 1');
  await jot.fill('Compare the dating of the two letters.');
  await jot.press('Tab');
  await btn('Save Waypoints').click();
  await btn('Save Trail').click();
  await frame();
  assert.equal(await readFile(source, 'utf8'), before);
  await scrollSave(desk,'Save All Sources');
  await desk.locator('[data-source-dirty=false]').waitFor();
  await shot('02-trail');
  const trailFile = (await readdir(root)).find((f) => f.endsWith('.trail')),
    trail = JSON.parse(await readFile(path.join(root, trailFile)));
  await btn('First').click();
  await panel.getByText('Available target', { exact: true }).waitFor();
  await btn('Next').click();
  await frame();
  await btn('Previous').click();
  await frame();
  await shot('03-sequential');
  await panel.locator('li').nth(1).getByLabel('Move stop later').click();
  assert.equal(await panel.locator('details').count(), 1);
  await panel.locator('li').nth(2).getByLabel('Move stop earlier').click();
  assert.equal(await jot.inputValue(), 'Compare the dating of the two letters.');
  await btn('Insert before current').click();
  assert.equal(await stops.count(), 4);
  await panel.locator('li').first().getByLabel('Remove stop').click();
  await btn('New Trail').click();
  await btn('Append visit').click();
  assert.equal(await stops.count(), 1);
  await btn('Save Trail').click();
  await panel.getByLabel('Active Trail').selectOption(trail.id);
  await btn('Open Trail in Scroll').click();
  await desk.locator('.trail-layer .trail-pin circle').first().waitFor();
  await frame();
  assert.equal(await desk.locator('.space-sheet[data-mode=unfurled]').count(), 2);
  await desk.locator('.trail-layer path').first().waitFor();
  assert.ok(await desk.locator('.trail-layer').getByText('Compare the dating of the two letters.').count());
  const revision = () => page.evaluate(() => fixture.e.repository.state.revision);
  const rev = await revision();
  await shot('04-synoptic');
  const studyCamera = desk.getByLabel('Space viewport');
  await studyCamera.focus();
  await studyCamera.evaluate(el=>{
    const z=Number(el.style.getPropertyValue('--scrollspace-scale')) || 1, r=el.getBoundingClientRect();
    el.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,deltaY:-100*Math.log(.2/z),clientX:r.left+2,clientY:r.top+2}));
  });
  await desk.locator('.block-geometric-ink').first().waitFor({state:'attached'});
  await desk.locator('.trail-layer .trail-pin circle').first().waitFor();
  assert.ok(await desk.locator('.trail-layer > path,.trail-layer g path').count());
  assert.equal(await desk.locator('.research-map').count(),0);
  await btn('Reset to 100%').click();await frame();
  await desk
    .locator('.space-sheet')
    .first()
    .screenshot({ path: path.join(output, '05-waypoint-context.png') });
  await stops.first().hover();
  await desk.locator('.trail-emphasis').first().waitFor();
  await shot('06-focus');
  await btn('Overview').click();
  await desk.getByLabel('Trail connections', { exact: true }).uncheck();
  assert.equal(await desk.locator('.trail-layer path').count(), 0);
  await desk.getByLabel('Trail connections', { exact: true }).check();
  const mode = desk.getByLabel('Representation');
  await mode.selectOption('Structural');
  await desk.getByLabel('Structural overview').first().waitFor();
  await shot('07-structural');
  await mode.selectOption('Semantic');
  await desk.getByLabel('Semantic overview').first().getByRole('button', { name: 'Refresh summary' }).click();
  await desk
    .getByLabel('Semantic overview')
    .first()
    .getByText('The letter records a February date.')
    .waitFor();
  await desk
    .getByLabel('Semantic overview')
    .first()
    .getByText(/catalogued with/)
    .first()
    .waitFor();
  await desk
    .getByLabel('Semantic overview')
    .last()
    .getByText('No linked semantic records in this summary.')
    .waitFor();
  await shot('08-semantic');
  await desk.getByLabel('Semantic overview').first().getByText('The letter records a February date.').click();
  await desk.locator('.trail-marked').first().waitFor();
  assert.equal(await revision(), rev);
  const moved = desk.locator('.space-sheet').first();
  await moved.getByLabel('Move Scroll').press('ArrowRight');
  await frame();
  const filename = desk.getByLabel('Space filename');
  await btn('Space menu').click();
  await filename.fill('Reading.scroll');
  await scrollSave(desk,'Save Space');
  await desk.locator('[data-space-dirty=false]').waitFor();
  const arrangement = JSON.parse(await readFile(path.join(root, 'Reading.scroll')));
  assert.equal(arrangement.trailId, trail.id);
  assert.equal(arrangement.resources.length, 2);
  assert.equal(arrangement.surfaces[0].x, base.grid.spacing);
  const upper = arrangement.surfaces[0].id;
  // Remove the authored local passage segment without touching its global resource.
  await flow(upper)
    .first()
    .evaluate((el) => {
      const e = fixture.e,
        n = e.node(e.mounts.resolveElement(el).nodeKey);
      e.commands.setPayloadField(
        n.placementKey,
        'standoffProperties',
        JSON.parse(JSON.stringify(n.payload.standoffProperties.filter((p) => p.type !== 'portal/passage'))),
      );
    });
  await stops.first().click();
  await panel.getByText('Missing local marker', { exact: true }).waitFor();
  await btn('Relink Waypoint').click();
  await menu(upper, 0, 4, 18, 'Relink Waypoint Here');
  await btn('Save Waypoints').click();
  await scrollSave(desk,'Save All Sources');
  await desk.locator('[data-source-dirty=false]').waitFor();
  await page.evaluate(async () => {
    const doc = (await fixture.n.discoverVault('letters')).documents.find(
      (d) => d.location.filename === 'letter.ink',
    );
    const r = await fixture.n.relocateVault({
      operationId: crypto.randomUUID(),
      vault: 'letters',
      kind: 'pair',
      source: 'letters/letter.ink',
      destination: 'letters/Relocated.ink',
      baselines: [{ resourceId: doc.resourceId, baseline: doc.baseline }],
    });
    if (r.phase !== 'relocated') throw Error(JSON.stringify(r));
  });
  await open('Reading');
  await btn('Research trails').click();
  await stops.first().waitFor();
  await stops.first().click();
  await panel.getByText('Available target', { exact: true }).waitFor();
  const stable = await readFile(path.join(root, 'Relocated.ink'), 'utf8');
  const work = [];
  for (const distant of [0, 100]) {
    const m = structuredClone(arrangement),
      t = structuredClone(trail);
    for (let i = 0; i < distant; i++) {
      const id = randomUUID(),
        ref = randomUUID(),
        point = randomUUID(),
        surface = randomUUID();
      m.resources.push({ ref, kind: 'document', resourceId: id });
      m.surfaces.push({ ...m.surfaces[0], id: surface, ref, x: 8000 + i * 550 });
      t.stops.push({ id: randomUUID(), waypointId: point });
      await writeFile(
        path.join(root, point + '.waypoint'),
        JSON.stringify({
          kind: 'waypoint',
          version: 1,
          id: point,
          title: 'Distant source ' + i,
          description: '',
          retired: false,
          target: { kind: 'resource', documentId: id },
        }),
      );
    }
    await writeFile(path.join(root, 'Reading.scroll'), JSON.stringify(m));
    await writeFile(path.join(root, trailFile), JSON.stringify(t));
    await open('Reading');
    await desk.locator('.trail-pin').first().waitFor();
    await btn('Research trails').click();
    await panel.waitFor();
    await frame();
    const requests = [];
    const track = (r) => {
      if (r.url().includes('/api/')) requests.push(new URL(r.url()).pathname);
    };
    page.on('request', track);
    const sample = await flow(upper)
      .nth(4)
      .evaluate(async (el) => {
        const e = fixture.e,
          port = el.closest('.space-camera'),
          paper = el.closest('.space-desk'),
          handle = e.mounts.resolveElement(el).handle;
        handle.focus();
        handle.restoreInlineSelection({ anchor: 1, head: 1 });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const tw = (await import('/src/features/scrollspace/tether-geometry.ts')).tetherWork.get(port);
        const start = tw.resolutions,
          before = paper.dataset.mapInventories,
          original = handle.captureText();
        const snap = e.repository.snapshot;
        let snapshots = 0;
        e.repository.snapshot = function (...args) {
          snapshots++;
          return snap.apply(this, args);
        };
        try {
          for (let i = 0; i < 10; i++) {
            el.dispatchEvent(
              new InputEvent('beforeinput', {
                bubbles: true,
                cancelable: true,
                inputType: i % 2 ? 'deleteContentBackward' : 'insertText',
                data: i % 2 ? null : 'x',
              }),
            );
            await new Promise(requestAnimationFrame);
          }
        } finally {
          e.repository.snapshot = snap;
        }
        return {
          inventories: Number(paper.dataset.mapInventories) - Number(before),
          resolutions: tw.resolutions - start,
          snapshots,
          editors: port.querySelectorAll('.reactive-standoff-flow').length,
          occurrences: port.querySelectorAll('.space-sheet').length,
          restored: original === handle.captureText(),
        };
      });
    await desk.locator('.space-camera').evaluate((port) => port.scrollBy(10, 0));
    await frame();
    await desk.locator('.space-camera').evaluate((port) => port.scrollBy(-10, 0));
    await frame();
    page.off('request', track);
    assert.deepEqual(requests, []);
    assert.equal(sample.inventories + sample.resolutions + sample.snapshots, 0);
    assert.ok(sample.restored);
    assert.equal(sample.occurrences, 2);
    if (work.length) assert.equal(sample.editors, work[0].editors);
    work.push({ distant, ...sample, requests: requests.length });
  }
  assert.equal(await readFile(path.join(root, 'Relocated.ink'), 'utf8'), stable);
  await panel.locator('.trail-stop').last().click();
  await panel.getByText('Unavailable source', { exact: true }).waitFor();
  await stops.first().click();
  await panel.getByText('Available target', { exact: true }).waitFor();
  await btn('Retire Waypoint').click();
  await stops.first().click();
  await panel.getByText('Retired Waypoint', { exact: true }).waitFor();
  await btn('Restore Waypoint').click();
  await btn('Open in Flint').click();
  const flint = page.locator('.flint-compact .reactive-standoff-flow').first();
  await flint.waitFor();
  await flint.evaluate((el) => {
    const h = fixture.e.mounts.resolveElement(el).handle;
    h.focus();
    h.restoreInlineSelection({ anchor: 1, head: 1 });
    const r = el.getBoundingClientRect();
    el.dispatchEvent(
      new MouseEvent('contextmenu', {
        button: 2,
        bubbles: true,
        cancelable: true,
        clientX: r.left + 4,
        clientY: r.top + 4,
      }),
    );
  });
  await page.getByRole('menuitem', { name: 'Open research trails', exact: true }).click();
  await panel.waitFor();
  const api = new URL('/api/scrollspace/research-save', url).href;
  const record = { ...trail, id: randomUUID() };
  const create = await page.request.post(api, {
    data: { folder: 'letters', value: record, expectedHash: null },
  });
  assert.ok(create.ok());
  const stale = await page.request.post(api, {
    data: { folder: 'letters', value: { ...record, title: 'Changed externally' }, expectedHash: null },
  });
  assert.equal(stale.status(), 409);
  assert.deepEqual(counts(), initial);
  assert.deepEqual(errors, []);
  db.close();
  await writeFile(
    path.join(output, 'results.json'),
    JSON.stringify(
      {
        sourceRelocation: true,
        missingMarkerAndRelink: true,
        independentSaves: true,
        repeatedAndInsertedVisits: true,
        displacedJottings: true,
        synopticDocuments: 2,
        presentationRevisionUnchanged: true,
        semanticCounts: initial,
        documentAndOwnedNoteWaypoints: true,
        flintContext: true,
        structuralFallback: true,
        unavailableAndRetired: true,
        staleWriteRejected: true,
        rearrangedAndReopened: true,
        work,
        errors,
      },
      null,
      2,
    ),
  );
}
