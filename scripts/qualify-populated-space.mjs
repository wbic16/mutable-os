import { scrollPanel, scrollSave } from './qualify-scroll-controls.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { trackObservers } from './qualify-liminal-flint.mjs';
import { paragraphFixture } from './qualify-scrollspace.mjs';

export async function qualify({ page, url, root, source, id, initial, output, browser }) {
  await page.addInitScript(trackObservers);
  await page.addInitScript(() => {
    window.proofRanges = 0;
    for (const name of ['getBoundingClientRect', 'getClientRects']) {
      const old = Range.prototype[name];
      Range.prototype[name] = function (...args) {
        window.proofRanges++;
        return old.apply(this, args);
      };
    }
  });
  const dir = 'vaults/imported/documents/michelangelo-letters',
    files = (await readdir(dir)).filter((n) => n.endsWith('.ink') && !n.includes('a7a41cd3')).slice(0, 99);
  for (let i = 0; i < files.length; i++) {
    const sample = JSON.parse(await readFile(path.join(dir, files[i])));
    if (sample.document.blocks.some((b) => b.inline?.some((a) => a.text?.length > 100))) {
      [files[0], files[i]] = [files[i], files[0]];
      break;
    }
  }
  const sources = [{ id, file: 'letter.ink' }];
  for (const [index, file] of files.entries()) {
    const bytes = await readFile(path.join(dir, file));
    const name = index === 0 ? 'long-letter.ink' : file;
    await writeFile(path.join(root, name), index === 0 ? paragraphFixture(bytes, 128) : bytes);
    sources.push({ id: JSON.parse(bytes).resourceId, file: name });
  }
  assert.equal(sources.length, 100);
  const shell = page.locator('.persistent-space'),
    button = (n) => shell.getByRole('button', { name: n, exact: true });
  const sheet = shell.locator('.space-sheet'),
    camera = shell.getByLabel('Space viewport');
  const shot = (n) => shell.screenshot({ path: path.join(output, n + '.png') });
  const open = async (name) => {
    await page.goto(url + '?desktop');
    await page.locator('[data-desktop-application="scrollspace"]').dblclick();
    await shell.getByRole('button', { name: new RegExp(name) }).click();
  };
  const ticks = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  const inspector = shell.getByLabel('Surface Inspector'),
    explorer = shell.getByLabel('Resource Explorer');
  const row = (file) =>
    explorer.locator('div[draggable]').filter({ has: page.getByText('letters/' + file, { exact: true }) });
  if (!process.env.SPACE_MATRIX_ONLY) {
    const surfaces = Array.from({ length: 12 }, (_, i) => ({
      id: 'overlap-' + i,
      ref: 'letter',
      type: 'document-scroll',
      x: i * 9,
      y: i * 4,
      z: i,
      width: 410,
      presentation: { mode: 'unfurled' },
    }));
    const dense = {
      kind: 'mutable-scrollspace',
      schemaVersion: 2,
      spaceId: 'overlapping',
      title: 'Overlapping letters',
      principalOccurrenceId: surfaces[0].id,
      grid: { style: 'dots', snap: false, spacing: 24 },
      resources: [{ ref: 'letter', kind: 'document', resourceId: id, locationHint: 'letters/letter.ink' }],
      surfaces,
    };
    await writeFile(path.join(root, 'Overlap.scroll'), JSON.stringify(dense));
    await open('Overlap.scroll');
    await sheet.first().locator('.reactive-standoff-flow').first().waitFor();
    await page.waitForFunction(
      () => document.querySelectorAll('.space-sheet .reactive-standoff-flow[contenteditable=true]').length === 16,
    );
    assert.equal(await sheet.count(), 12);
    assert.equal(await shell.locator('.space-sheet[data-live=true]').count(), 2);
    await scrollPanel(shell, 'Surfaces', true);
    await page.evaluate(() => {
      const panel = document.querySelector('[aria-label="Surface Inspector"]');
      const choose = (i) =>
        [...panel.querySelectorAll('button')]
          .find((b) => b.innerText.endsWith('· ' + i * 9 + ', ' + i * 4))
          .click();
      const returnToScroll = () => {
        document.querySelector('[aria-label="More selection actions"]').click();
        [...document.querySelectorAll('.scroll-context .scroll-popover button')].find(b=>b.textContent.trim()==='Return to Scroll').click();
      };
      choose(10);
      returnToScroll();
      choose(9);
      returnToScroll();
      [...panel.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Remove from Space').click();
      choose(11);
      returnToScroll();
    });
    await page.waitForFunction(
      () => document.activeElement?.closest('.space-sheet')?.dataset.occurrence === 'overlap-11',
    );
    await ticks();
    assert.equal(await shell.locator('[data-occurrence=overlap-9]').count(), 0);
    assert.equal(await shell.locator('.space-sheet[data-live=true]').count(), 2);
    await writeFile(
      path.join(output, 'dense.json'),
      JSON.stringify(
        {
          overlappingPapers: 12,
          livePapers: 2,
          mountedLetterEditors: 16,
          supersededReveal: true,
          deletedPendingTarget: true,
          finalFocus: 'overlap-11',
        },
        null,
        2,
      ),
    );
    if (process.env.SPACE_DENSE_ONLY) return;
  }
  if (!process.env.SPACE_MATRIX_ONLY) {
    await open('^New Space$');
    const listing = page.waitForRequest(request =>
      request.url().endsWith('/api/native/vault/browse') && request.postDataJSON()?.mode === 'cached');
    await scrollPanel(shell, 'Resources', true);
    await listing;
    const search = explorer.getByRole('searchbox', { name: 'Find a Document' });
    await search.fill('no-such-qualification-letter');
    await explorer.getByText('No Documents match your search.').waitFor();
    await search.fill('letters/letter.ink');
    assert.equal(await explorer.locator('[draggable]').count(), 1);
    await row('letter.ink').getByText('Add as Scroll').click();
    await sheet.first().locator('.reactive-standoff-flow').first().waitFor();
    await search.fill('');
    await scrollPanel(shell, 'Surfaces', true);
    const width = inspector.getByLabel('Width');
    async function resize(n) {
      await width.fill(String(n));
      await width.press('Enter');
      await width.blur();
    }
    await resize(410);
    async function drop(file, x, y) {
      const data = await page.evaluateHandle(
        (id) => {
          const dt = new DataTransfer();
          dt.setData('application/x-mutable-resource', id);
          return dt;
        },
        sources.find((s) => s.file === file).id,
      );
      const r = await camera.boundingBox();
      await camera.dispatchEvent('drop', { dataTransfer: data, clientX: r.x + x, clientY: r.y + y });
      await data.dispose();
    }
    await drop('long-letter.ink', 425, 45);
    await sheet.nth(1).waitFor();
    await resize(430);
    await shell.locator('[data-virtual-text-flow]').waitFor();
    await scrollPanel(shell,'Surfaces',false);
    await button('More selection actions').click();
    await button('Return to Scroll').click();
    await camera.evaluate((el) => {
      el.scrollTo(768, 573);
    });
    await ticks();
    await shot('01-unfurled');
    const longId = await sheet.nth(1).getAttribute('data-occurrence');
    const long = shell.locator('[data-occurrence="' + longId + '"]');
    const virtual = long.locator('[data-virtual-text-flow]');
    const geometry = await long.evaluate((el) => ({
      top: el.offsetTop,
      width: el.offsetWidth,
      localOverflow: getComputedStyle(el.querySelector('.space-local')).overflowY,
    }));
    assert.ok(['visible', 'clip'].includes(geometry.localOverflow));
    const firstHeight = await virtual.evaluate((el) => el.offsetHeight);
    await scrollPanel(shell, 'Surfaces', true);
    await resize(670);
    await page.waitForFunction(
      ({ id, before }) => {
        const paper = document.querySelector('[data-occurrence="' + id + '"]');
        return (
          paper?.offsetWidth >= 670 && paper.querySelector('[data-virtual-text-flow]')?.offsetHeight < before
        );
      },
      { id: longId, before: firstHeight },
    );
    const widerHeight = await virtual.evaluate((el) => el.offsetHeight);
    await resize(430);
    await scrollPanel(shell, 'Surfaces', false);
    const originalTop = await camera.evaluate((el) => el.scrollTop);
    for (let retry = 0; retry < 4; retry++) {
      await camera.evaluate((el) => (el.scrollTop = el.scrollHeight - el.clientHeight));
      await ticks();
      if (await virtual.locator('[data-index="127"]').count()) break;
    }
    assert.equal(await virtual.locator('[data-index="127"]').count(), 1);
    await camera.evaluate((el, top) => (el.scrollTop = top), originalTop);
    await ticks();
    assert.equal(await virtual.locator('[data-index="0"]').count(), 1);
    await writeFile(
      path.join(output, 'geometry.json'),
      JSON.stringify(
        {
          paragraphs: 128,
          firstAndLastReached: true,
          widthBefore: geometry.width,
          heightBefore: firstHeight,
          widerWidth: 670,
          widerHeight,
          unfurledOverflow: geometry.localOverflow,
        },
        null,
        2,
      ),
    );
    if (process.env.SPACE_GEOMETRY_ONLY) return;
    const height = await virtual.evaluate((el) => el.offsetHeight);
    assert.ok(height > 4000);
    await camera.evaluate((el, h) => {
      el.scrollTop += h * 0.48;
    }, height);
    await ticks();
    await page.waitForFunction(
      (id) =>
        [...document.querySelectorAll('[data-occurrence="' + id + '"] [data-index]')].some(
          (el) => Number(el.dataset.index) > 35,
        ),
      longId,
    );
    assert.ok((await long.locator('.reactive-standoff-flow').count()) < 50);
    await shot('02-shared-camera');
    await long.getByRole('button', { name: 'Constrain', exact: true }).click();
    await ticks();
    assert.ok(
      (await long.locator('.space-local').evaluate((el) => el.scrollTop)) > 1000,
      'Constrain must retain the middle passage',
    );
    await scrollPanel(shell, 'Surfaces', true);
    const h = inspector.getByLabel('Height');
    await h.fill('260');
    await h.press('Enter');
    await h.blur();
    await scrollPanel(shell, 'Surfaces', false);
    await ticks();
    const mixedCounts = await sheet.evaluateAll((nodes) =>
      nodes.map((el) => el.querySelectorAll('.reactive-standoff-flow').length),
    );
    assert.ok(
      mixedCounts.every((n) => n > 0),
      'Both mixed papers should fit at reading scale: ' + mixedCounts,
    );

    await shot('03-constrained');
    await scrollPanel(shell, 'Resources', true);
    await row('letter.ink').getByText('Add as Resource Card').click();
    await shell.locator('[data-kind=resource-card]').waitFor();
    await scrollPanel(shell, 'Resources', false);
    const card = shell.locator('[data-kind=resource-card]'),
      cardId = await card.getAttribute('data-occurrence');
    await card.getByRole('button', { name: 'Move Scroll' }).focus();
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowDown');
    await shot('04-card');
    await card.getByRole('button', { name: 'Unfurl Document' }).click();
    const converted = shell.locator('[data-occurrence="' + cardId + '"]');
    await converted.locator('.reactive-standoff-flow').first().waitFor();
    await shot('05-card-unfurled');
    await scrollPanel(shell, 'Surfaces', true);
    await inspector.getByText('Make resource card').click();
    await scrollPanel(shell, 'Surfaces', false);
    await button('Space menu').click();
    await shell.getByLabel('Space filename').fill('Drafting.scroll');
    await scrollSave(shell, 'Save Space');
    await shell.locator('[data-space-dirty=false]').waitFor();
    assert.equal(await readFile(source, 'utf8'), initial);
    const saved = JSON.parse(await readFile(path.join(root, 'Drafting.scroll')));
    assert.equal(saved.resources.length, 2);
    assert.equal(saved.surfaces.length, 3);
    assert.equal(saved.surfaces.find((s) => s.id === longId).presentation.height, 260);
    await open('Drafting.scroll');
    await sheet.first().locator('.reactive-standoff-flow').first().waitFor();
    await shot('06-reopened');
    const firstSheet = shell.locator('[data-occurrence="' + saved.surfaces[0].id + '"]'),
      secondSheet = shell.locator('[data-occurrence="' + longId + '"]');
    const edit = async (s, t) => {
      const flow = s.locator('.reactive-standoff-flow').first();
      await flow.click();
      await page.keyboard.insertText(t);
      assert.ok((await flow.innerText()).includes(t));
    };
    const heightBefore = await firstSheet.evaluate((el) => el.offsetHeight);
    await edit(firstSheet, 'more words '.repeat(80));
    await ticks();
    assert.ok((await firstSheet.evaluate((el) => el.offsetHeight)) > heightBefore);
    await page.keyboard.press('Meta+z');
    await ticks();
    assert.ok((await firstSheet.evaluate((el) => el.offsetHeight)) <= heightBefore + 2);
    await edit(firstSheet, 'DraftOne');
    await edit(secondSheet, 'DraftTwo');
    await scrollSave(shell, 'Save All Sources');
    await page.waitForFunction(() =>
      document.querySelector('.space-status')?.textContent.includes('long-letter.ink saved'),
    );
    assert.ok((await readFile(source, 'utf8')).includes('DraftOne'));
    assert.ok((await readFile(path.join(root, 'long-letter.ink'), 'utf8')).includes('DraftTwo'));
    await edit(firstSheet, 'ConflictTest');
    await secondSheet.getByRole('button', { name: 'Unfurl', exact: true }).click();
    await writeFile(path.join(root, 'Drafting.scroll'), JSON.stringify({ ...saved, title: 'Conflict' }));
    await button('Save All').click();
    await shell.getByRole('status').filter({ hasText: 'Space Save failed' }).waitFor();
    assert.ok((await readFile(source, 'utf8')).includes('ConflictTest'));
  }
  if (!process.env.SPACE_MATRIX_ONLY) {
    const v1 = {
      kind: 'mutable-scrollspace',
      schemaVersion: 1,
      spaceId: 'old-file',
      title: 'Earlier arrangement',
      principalOccurrenceId: 'original',
      grid: { style: 'graph', spacing: 24, snap: true },
      resources: [{ ref: 's', kind: 'document', resourceId: id, locationHint: 'letters/letter.ink' }],
      surfaces: [{ id: 'original', type: 'document-scroll', ref: 's', x: -70, y: -100, width: 365, z: 9 }],
    };
    const file = path.join(root, 'Legacy.scroll'),
      bytes = JSON.stringify(v1);
    await writeFile(file, bytes);
    await open('Legacy.scroll');
    await sheet.locator('.reactive-standoff-flow').first().waitFor();
    assert.equal(await sheet.getAttribute('data-mode'), 'unfurled');
    assert.equal(await readFile(file, 'utf8'), bytes);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/scrollspace/save')),
      scrollSave(shell, 'Save Space'),
    ]);
    assert.equal(JSON.parse(await readFile(file)).schemaVersion, 2);
    const pair = {
      ...v1,
      schemaVersion: 2,
      spaceId: 'paired',
      resources: v1.resources,
      surfaces: [
        { ...v1.surfaces[0], presentation: { mode: 'unfurled' } },
        { ...v1.surfaces[0], id: 'twin', x: 320, presentation: { mode: 'constrained', height: 220 } },
        ...[
          { id: 'far-x', x: 20000, y: 0 },
          { id: 'far-y', x: 0, y: 18000 },
        ].map((b) => ({ ...v1.surfaces[0], ...b, presentation: { mode: 'unfurled' } })),
      ],
    };
    await writeFile(path.join(root, 'Pair.scroll'), JSON.stringify(pair));
    await open('Pair.scroll');
    const first = shell.locator('[data-occurrence=original]'),
      twin = shell.locator('[data-occurrence=twin]');
    const f = first.locator('.reactive-standoff-flow').first(),
      g = twin.locator('.reactive-standoff-flow').first();
    await f.click();
    await page.keyboard.insertText('paired-one');
    assert.ok((await g.innerText()).includes('paired-one'));
    await g.click();
    await page.keyboard.insertText('paired-two');
    assert.equal(await f.innerText(), await g.innerText());
    const visibleEditors = await shell.locator('.reactive-standoff-flow').count();
    const ime = await page.context().newCDPSession(page);
    await ime.send('Input.imeSetComposition', { text: 'é', selectionStart: 1, selectionEnd: 1 });
    await camera.evaluate((el) => {
      el.scrollTo(20800, 600);
    });
    await ticks();
    assert.equal(await twin.count(), 1);
    assert.ok((await twin.locator('.reactive-standoff-flow').count()) > 0);
    await ime.send('Input.insertText', { text: 'é' });
    await camera.focus();
    await ticks();
    assert.equal(await twin.count(), 0);
    await camera.evaluate((el) => {
      el.scrollTo(870, 18700);
    });
    await ticks();
    await shell.locator('[data-occurrence=far-y] .reactive-standoff-flow').first().waitFor();
    await camera.evaluate((el) => el.scrollTo(768, 573));
    await ticks();
    await g.waitFor();
    await ime.detach();
    await twin.getByRole('button', { name: 'Move Scroll' }).focus();
    await page.keyboard.press('ArrowUp');
    await scrollPanel(shell, 'Surfaces', true);
    await inspector.getByText('Bring forward').click();
    await inspector.getByText('Remove from Space').click();
    assert.equal(await sheet.count(), 1);
    await button('Undo Remove occurrence').click();
    await g.waitFor();
    assert.equal(await g.innerText(), await f.innerText());
    await scrollPanel(shell, 'Surfaces', false);
    await button('Fit').click();
    await button('Fit Space').click();
    await button('Zoom out').click();
    await button('Zoom out').click();
    await button('Zoom out').click();
    await button('Zoom out').click();
    await button('Zoom out').click();
    await shell.locator('.space-sheet[data-selected=true]').press('Enter');
    await shell.locator('.space-sheet[data-live=true] .reactive-standoff-flow').first().waitFor();
    const missing = {
      ...pair,
      spaceId: 'missing',
      resources: [{ ...v1.resources[0], resourceId: 'absent' }],
    };
    await writeFile(path.join(root, 'Missing.scroll'), JSON.stringify(missing));
    await open('Missing.scroll');
    await shell
      .getByText(/Source Document unavailable/)
      .first()
      .waitFor();
    const relocate = (from, to) =>
      page.evaluate(
        async ({ from, to, id }) => {
          const n = fixture.n,
            listing = await n.discoverVault('letters'),
            row = listing.documents.find((r) => r.resourceId === id);
          const result = await n.relocateVault({
            operationId: crypto.randomUUID(),
            vault: 'letters',
            kind: 'pair',
            source: 'letters/' + from,
            destination: 'letters/' + to,
            baselines: [{ resourceId: id, baseline: row.baseline }],
          });
          if (result.phase !== 'relocated') throw Error(JSON.stringify(result));
        },
        { from, to, id },
      );
    await relocate('letter.ink', 'relocated.ink');
    await open('Legacy.scroll');
    await f.waitFor();
    assert.equal(await page.evaluate((id) => fixture.n.location(id).filename, id), 'relocated.ink');
    await relocate('relocated.ink', 'letter.ink');
    await writeFile(
      path.join(output, 'interactions.json'),
      JSON.stringify(
        {
          verifiedDrop: true,
          sharedCameraMiddle: true,
          constrainedHeight: 260,
          repeatedSourceConsistency: true,
          twoLiveEditors: visibleEditors,
          compositionPinned: true,
          verticalAndHorizontalRelease: true,
          naturalHeightEditUndo: true,
          middleConstrain: true,
          spatialUndo: true,
          overviewReturn: true,
          coldRelocation: true,
          missingPlaceholder: true,
          v1OpenUnchanged: true,
          explicitV2Save: true,
          coordinatedSourceSave: true,
          partialFailure: true,
        },
        null,
        2,
      ),
    );
  }
  const matrix = [];
  const cdp = await page.context().newCDPSession(page);
  for (const distinct of [false, true])
    for (const count of [1, 10, 100]) {
      const manifest = {
        kind: 'mutable-scrollspace',
        schemaVersion: 2,
        spaceId: 'matrix',
        title: 'Culling',
        grid: { style: 'dots', spacing: 32, snap: false },
        resources: (distinct ? sources.slice(0, count) : sources.slice(0, 1)).map((s, i) => ({
          ref: 'ref' + i,
          resourceId: s.id,
          kind: 'document',
          locationHint: 'letters/' + s.file,
        })),
        surfaces: Array.from({ length: count }, (_, i) => ({
          id: 'o' + i,
          type: 'document-scroll',
          presentation: { mode: 'unfurled' },
          ref: 'ref' + (distinct ? i : 0),
          x: i % 2 ? i * 1300 : 0,
          y: i % 2 ? 0 : i * 2100,
          width: 550,
          z: i,
        })),
      };
      await writeFile(path.join(root, 'Matrix.scroll'), JSON.stringify(manifest));
      await open('Matrix.scroll');
      const flow = sheet.first().locator('.reactive-standoff-flow').first();
      await flow.click();
      await ticks();
      const before = await page.evaluate(() => {
        const field = document.querySelector('.space-field'),
          repo = fixture.e.repository;
        const counts = () => ({
          passes: +field.dataset.visibilityPasses,
          sessions: fixture.e.documentSessions.size,
          views: fixture.e.projections.size,
          docs: Object.values(repo.state.contents).filter((c) => c.viewType === 'document-block').length,
          mounts: field.querySelectorAll('.reactive-standoff-flow').length,
          subscriptions: repo.changeSubscribers?.size,
          observers: { ...proofObservers },
          ranges: proofRanges,
        });
        let mutations = 0;
        const observer = new MutationObserver((recs) => (mutations += recs.length));
        observer.observe(field, { subtree: true, childList: true, characterData: true, attributes: true });
        const handlers = [],
          frames = [];
        let snapshots = 0,
          requests = 0;
        const snapshot = repo.snapshot.bind(repo),
          fetch = window.fetch;
        repo.snapshot = (...args) => {
          snapshots++;
          return snapshot(...args);
        };
        window.fetch = (...args) => {
          requests++;
          return fetch(...args);
        };
        window.sampleKeys = async (flow) => {
          const before = flow.innerText;
          for (let i = 0; i < 40; i++) {
            const start = performance.now();
            flow.dispatchEvent(
              new InputEvent('beforeinput', {
                bubbles: true,
                cancelable: true,
                inputType: i % 2 ? 'deleteContentBackward' : 'insertText',
                data: i % 2 ? null : 'a',
              }),
            );
            handlers.push(performance.now() - start);
            await new Promise((resolve) => requestAnimationFrame(resolve));
            frames.push(performance.now() - start);
          }
          return before === flow.innerText;
        };
        window.endCounts = () => {
          observer.disconnect();
          repo.snapshot = snapshot;
          window.fetch = fetch;
          return { ...counts(), mutations, handlers, frames, snapshots, requests };
        };
        return counts();
      });
      assert.ok(await flow.evaluate((el) => sampleKeys(el)));
      await ticks();
      const after = await page.evaluate(() => endCounts());
      assert.equal(before.passes, after.passes);
      assert.equal(after.sessions, 1);
      assert.equal(after.docs, 1);
      assert.equal(after.snapshots, 0);
      assert.equal(after.requests, 0);
      // Compare against the single-paper control to catch proportional work
      // without imposing machine-dependent timing thresholds.
      const control = matrix[0];
      if (control) {
        for (const key of ['views', 'mounts', 'subscriptions', 'observers']) {
          assert.deepEqual(after[key], control.after[key], key + ' scaled with distant occurrences');
        }
        assert.equal(after.ranges - before.ranges, control.after.ranges - control.before.ranges);
        assert.equal(after.mutations, control.after.mutations);
      }
      const heap = [];
      for (let n = 0; n < 4 && count > 1; n++) {
        await camera.focus();
        await camera.evaluate((el, x) => {
          el.scrollLeft = x;
        }, 2100);
        await ticks();
        await sheet.locator('.reactive-standoff-flow').first().waitFor();
        await camera.evaluate((el) => {
          el.scrollLeft = 800;
        });
        await ticks();
        await flow.waitFor();
        await cdp.send('HeapProfiler.collectGarbage');
        heap.push((await cdp.send('Runtime.getHeapUsage')).usedSize);
      }
      matrix.push({ distinct, count, before, after, heap });
      await writeFile(
        path.join(output, 'production-culling.json'),
        JSON.stringify({ browser: browser.version(), matrix }, null, 2),
      );
    }
}
