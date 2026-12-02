import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, writeFile, readdir } from 'node:fs/promises';

export async function qualify({ page, url, root, source, base }) {
  const file = path.join(root, 'Study.scroll'),
    original = await readFile(source);
  // A second real source also owns an existing Portal which can replace a
  // missing definition without changing the Space occurrence or its Tethers.
  const folder = 'vaults/imported/documents/michelangelo-letters';
  const otherName = (await readdir(folder))
    .filter((f) => f.endsWith('.ink') && !f.includes('footnote') && !f.includes('a7a41cd3'))
    .sort()[0];
  const other = JSON.parse(await readFile(path.join(folder, otherName)));
  const otherDoc = other.document.blocks.find((b) => b.id === other.document.root.target.blockId);
  const thirdName = (await readdir(folder))
    .filter(
      (f) => f !== otherName && f.endsWith('.ink') && !f.includes('footnote') && !f.includes('a7a41cd3'),
    )
    .sort()[0];
  const target = JSON.parse(await readFile(path.join(folder, thirdName)));
  const targetBlock = target.document.blocks.find((b) => b.type === 'standoff-editor-block');
  const targetFile = path.join(root, 'external.ink');
  await writeFile(targetFile, JSON.stringify(target));
  otherDoc.properties.metadata.flintPortals = {
    version: 1,
    definitions: [
      {
        id: 'existing',
        title: 'Other letter Portal',
        target: {
          documentId: target.resourceId,
          blockId: targetBlock.id,
          locationHint: { folder: 'letters', filename: 'external.ink' },
        },
      },
    ],
    clusters: [],
  };
  const otherFile = path.join(root, 'other.ink');
  await writeFile(otherFile, JSON.stringify(other));
  base.resources.push({
    ref: 'other',
    kind: 'document',
    resourceId: other.resourceId,
    locationHint: 'letters/other.ink',
  });
  base.surfaces.push({
    id: 'other-paper',
    ref: 'other',
    type: 'document-scroll',
    x: -380,
    y: 0,
    width: 340,
    z: 1,
    presentation: { mode: 'constrained', height: 180 },
  });
  await writeFile(file, JSON.stringify(base));
  const shell = page.getByLabel('Scroll application', { exact: true });
  const paper = shell.locator('.space-sheet[data-kind=document-scroll]').first(),
    handles = paper.getByRole('button', { name: 'Select standoff editor Block' });
  const panels = shell.locator('.space-sheet[data-kind=portal]'),
    inspector = page.getByRole('region', { name: 'Selected Blocks' });
  async function open() {
    await page.goto(url + '?desktop');
    await page.locator('[data-desktop-application="scrollspace"]').dblclick();
    await shell.getByRole('button', { name: /Study.scroll/ }).click();
    await handles.first().waitFor();
  }
  await open();
  await handles.first().click();
  await paper.getByRole('button', { name: 'Create Portal', exact: true }).click();
  if (process.env.SCROLL_PORTAL_SURFACES === '0') {
    await shell.locator('article.flint-portal .reactive-standoff-flow').waitFor();
    assert.equal(await panels.count(), 0);
    await shell.locator('[data-space-dirty=false][data-source-dirty=true]').waitFor();
    assert.deepEqual(JSON.parse(await readFile(file)), base);
    return;
  }
  await panels.first().locator('.reactive-standoff-flow').waitFor();
  assert.equal(await panels.count(), 1);
  assert.equal(await inspector.getByRole('button', { name: 'Create Portal', exact: true }).count(), 1);
  await handles.nth(1).click({ modifiers: ['Shift'] });
  await inspector.getByRole('button', { name: 'Create Section Portal' }).click();
  await panels.nth(1).getByLabel('Read-only Portal').waitFor();
  assert.equal(await panels.nth(1).locator('.bounded-portal p').count(), 2);
  await inspector.getByRole('button', { name: 'Clear selection' }).click();
  const flow = panels.first().locator('.reactive-standoff-flow');
  await flow.click();
  await page.evaluate(() => {
    const repo = fixture.e.repository,
      counts = { snapshot: 0, boundary: 0, requests: 0 };
    const snapshot = repo.snapshot,
      boundary = repo.readCanonicalResourceBoundary,
      fetch = window.fetch;
    repo.snapshot = function (...args) {
      counts.snapshot++;
      return snapshot.apply(this, args);
    };
    repo.readCanonicalResourceBoundary = function (...args) {
      counts.boundary++;
      return boundary.apply(this, args);
    };
    window.fetch = (...args) => {
      counts.requests++;
      return fetch(...args);
    };
    window.endPortalTyping = () => {
      repo.snapshot = snapshot;
      repo.readCanonicalResourceBoundary = boundary;
      window.fetch = fetch;
      return counts;
    };
  });
  await page.keyboard.insertText('SharedPortalEdit');
  await paper
    .getByText(/SharedPortalEdit/)
    .first()
    .waitFor();
  assert.match(await panels.nth(1).innerText(), /SharedPortalEdit/);
  assert.deepEqual(await page.evaluate(() => endPortalTyping()), { snapshot: 0, boundary: 0, requests: 0 });
  assert.deepEqual(await readFile(source), original);
  assert.deepEqual(JSON.parse(await readFile(file)), base);
  await shell.locator('[data-space-dirty=true][data-source-dirty=true]').waitFor();
  await shell.getByRole('button', { name: 'Save options' }).click();
  await shell.getByRole('button', { name: 'Save Source Document', exact: true }).click();
  await shell.locator('[data-source-dirty=false]').waitFor();
  const saved = JSON.parse(await readFile(source));
  const lib = saved.document.blocks.find((b) => b.id === saved.document.root.target.blockId)?.properties
    .metadata.flintPortals;
  assert.equal(lib?.definitions.length, 2);
  assert.equal(lib.definitions[1].target.scope.members.length, 2);
  assert.equal(await page.locator('.flint-application__editor').count(), 0);
  // Selection and camera changes must leave the placed sessions and world bounds intact.
  const portal = panels.first(),
    move = portal.getByLabel('Move Portal'),
    viewport = shell.getByLabel('Space viewport');
  const occurrence = await portal.getAttribute('data-occurrence');
  await shell.locator('[data-occurrence="other-paper"]').getByLabel('Move Scroll').focus();
  assert.equal(await panels.count(), 2);
  const box = () =>
    portal.evaluate((el) => ({
      x: el.offsetLeft,
      y: el.offsetTop,
      width: el.offsetWidth,
      height: el.offsetHeight,
      screenX: el.getBoundingClientRect().x,
      screenWidth: el.getBoundingClientRect().width,
    }));
  await move.focus();
  const old = await box();
  await move.press('ArrowRight');
  assert.ok((await box()).x > old.x);
  await shell.getByRole('button', { name: 'Undo Move Portal', exact: true }).click();
  assert.equal((await box()).x, old.x);
  await shell.getByRole('button', { name: 'Redo Move Portal', exact: true }).click();
  await viewport.evaluate((el) =>
    el.dispatchEvent(
      new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        deltaY: 35,
        clientX: el.getBoundingClientRect().left + 50,
        clientY: el.getBoundingClientRect().top + 50,
      }),
    ),
  );
  await page.waitForFunction(
    () =>
      parseFloat(document.querySelector('.space-camera').style.getPropertyValue('--scrollspace-scale')) < 0.8,
  );
  const zoomed = await box();
  assert.ok(zoomed.screenWidth < old.screenWidth * 0.8);
  assert.equal(zoomed.width, old.width);
  await viewport.evaluate((el) =>
    el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 40, deltaY: 20 })),
  );
  await page.waitForFunction(
    ([el, x]) => Math.abs(el.getBoundingClientRect().x - x) > 4,
    [await portal.elementHandle(), zoomed.screenX],
  );
  assert.equal((await box()).x, zoomed.x);
  await shell.getByRole('button', { name: 'Reset to 100%', exact: true }).click();
  const resize = portal.getByLabel('Resize surface');
  await resize.scrollIntoViewIfNeeded();
  const corner = await resize.boundingBox();
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x + corner.width / 2 + 36, corner.y + corner.height / 2 + 24, { steps: 6 });
  await page.mouse.up();
  const resized = await box();
  assert.ok(resized.width > old.width + 20 && resized.height > old.height + 12);
  await portal.getByLabel('Create Tether from Here').click();
  await paper.getByLabel('Choose surface endpoint').click();
  const pathEl = shell.locator('[data-tether-id] > path').first();
  await pathEl.waitFor({ state: 'attached' });
  assert.ok(await pathEl.getAttribute('d'));
  assert.deepEqual(JSON.parse(await readFile(source)), saved);
  await shell.getByRole('button', { name: 'Save options' }).click();
  await shell
    .getByRole('group', { name: 'Save options' })
    .getByRole('button', { name: 'Save Space', exact: true })
    .click();
  await shell.locator('[data-space-dirty=false]').waitFor();
  const arrangement = JSON.parse(await readFile(file));
  assert.equal(arrangement.schemaVersion, 7);
  assert.ok(
    arrangement.tethers.some(
      (t) => t.a.occurrenceId === occurrence && t.b.occurrenceId === base.surfaces[0].id,
    ),
  );
  await open();
  await panels.first().locator('.reactive-standoff-flow').waitFor();
  assert.equal(await panels.first().getAttribute('data-occurrence'), occurrence);
  await pathEl.waitFor({ state: 'attached' });
  await shell.getByRole('button', { name: 'Portals', exact: true }).click();
  await shell.getByLabel('Portal cluster', { exact: true }).selectOption(lib.clusters[0].id);
  await panels.nth(1).getByLabel('Read-only Portal').waitFor();
  assert.equal(await panels.count(), 2);
  await shell.getByLabel('Saved Portal', { exact: true }).selectOption(lib.definitions[0].id);
  await shell.getByRole('button', { name: 'Place in this Space', exact: true }).click();
  await shell.getByRole('button', { name: 'Undo Place Portal', exact: true }).click();
  await shell.getByRole('button', { name: 'Fit', exact: true }).click();
  await shell.getByRole('button', { name: 'Fit Space', exact: true }).click();
  await panels.nth(1).waitFor();
  assert.equal(await panels.count(), 2);
  assert.deepEqual(JSON.parse(await readFile(source)), saved);
  // The placement and connection survive a missing definition. Rebind just
  // this occurrence to a definition in the other Document and edit its source.
  const offscreen = structuredClone(arrangement);
  offscreen.surfaces.find((s) => s.id === occurrence).x += 20000;
  await writeFile(file, JSON.stringify(offscreen));
  await open();
  await pathEl.waitFor({ state: 'attached' });
  assert.equal(await shell.locator('[data-occurrence="' + occurrence + '"]').count(), 0);
  await writeFile(file, JSON.stringify(arrangement));
  const owner = saved.document.blocks.find((b) => b.id === saved.document.root.target.blockId);
  owner.properties.metadata.flintPortals.definitions.shift();
  owner.properties.metadata.flintPortals.clusters[0].members.shift();
  await writeFile(source, JSON.stringify(saved));
  await open();
  const missing = shell.locator('[data-occurrence="' + occurrence + '"]');
  await missing.getByRole('button', { name: 'Relink placement' }).click();
  await missing.getByLabel('Portal owner Document').selectOption(other.resourceId);
  await missing.getByLabel('Replacement Portal').selectOption('existing');
  await missing.getByRole('button', { name: 'Apply relink' }).click();
  const replacement = missing.locator('[contenteditable=true]').first();
  await replacement.click();
  await page.keyboard.insertText('OtherPortalEdit');
  await shell.locator('[data-space-dirty=true][data-source-dirty=true]').waitFor();
  await page.keyboard.press('Meta+z');
  await page.waitForFunction(
    (el) => !el.textContent.includes('OtherPortalEdit'),
    await replacement.elementHandle(),
  );
  await page.keyboard.insertText('OtherPortalEdit');
  await shell.getByRole('button', { name: 'Save options' }).click();
  await shell.getByRole('button', { name: 'Save All Sources', exact: true }).click();
  await shell.locator('[data-source-dirty=false]').waitFor();
  assert.match(await readFile(targetFile, 'utf8'), /OtherPortalEdit/);
  assert.deepEqual(JSON.parse(await readFile(otherFile)), other);
  assert.deepEqual(JSON.parse(await readFile(source)), saved);
  assert.equal(await missing.getAttribute('data-occurrence'), occurrence);
  assert.equal((await box()).width, resized.width);
  assert.equal(
    JSON.parse(await readFile(file)).surfaces.find((s) => s.id === occurrence).portalId,
    arrangement.surfaces.find((s) => s.id === occurrence).portalId,
  );
  await shell.getByRole('button', { name: 'Undo Relink Portal placement', exact: true }).click();
  await missing.getByRole('button', { name: 'Relink placement' }).waitFor();
  // Passage selection uses the same spatial entry point and keeps its
  // existing read-only projection.
  await open();
  const paragraph = paper.locator('.reactive-standoff-flow[contenteditable=true]').first();
  const excerpt = await paragraph.evaluate((el) => {
    const mount = fixture.e.mounts.resolveElement(el).handle;
    mount.focus();
    mount.restoreInlineSelection({ anchor: 1, head: 7 });
    const b = el.getBoundingClientRect();
    el.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: b.x + 16,
        clientY: b.y + 8,
      }),
    );
    return Array.from(mount.captureText()).slice(1, 7).join('');
  });
  await page.getByRole('menuitem', { name: 'Create Portal from Selection', exact: true }).click();
  const passage = shell
    .locator('[data-kind=portal] [aria-label="Read-only Portal"]')
    .filter({ hasText: excerpt });
  await passage.last().waitFor();
  assert.ok((await passage.allTextContents()).includes(excerpt));
}
