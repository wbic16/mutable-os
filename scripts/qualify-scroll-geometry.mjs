import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function qualify({ page, url, root, source, output, base }) {
  const baseline = process.env.SCROLL_GEOMETRY_BASELINE === '1';
  const label = baseline ? 'before' : 'after';
  const count = Number(process.env.SCROLL_GEOMETRY_DOCUMENTS || 2);
  const sourceFolder = 'vaults/imported/documents/michelangelo-letters';
  const files = (await readdir(sourceFolder))
    .filter((f) => f.endsWith('.ink') && !f.includes('a7a41cd3') && !f.includes('footnote'))
    .sort();
  if (process.env.SCROLLSPACE_PARAGRAPHS) {
    await writeFile(path.join(root, 'Long.scroll'), JSON.stringify(base));
    await page.goto(url + '?desktop');
    await page.locator('[data-desktop-application=scrollspace]').dblclick();
    const shell = page.locator('.persistent-space');
    await shell.getByRole('button', { name: /Long.scroll/ }).click();
    await shell.locator('[data-virtual-text-flow] [contenteditable=true]').first().waitFor();
    const count = () => shell.locator('.reactive-standoff-flow[contenteditable=true]').count();
    const liveBefore = await count();
    await shell.getByRole('button', { name: 'Fit', exact: true }).click();
    const start = Date.now();
    await shell.getByRole('button', { name: 'Fit Document', exact: true }).click();
    await shell.locator('.block-geometric-ink').first().waitFor();
    const firstInkMs = Date.now() - start;
    assert.ok((await count()) < 4);
    await page.waitForFunction(() => document.querySelectorAll('[data-reading-flow]').length > 950, null, {
      timeout: 120000,
    });
    const stats = {
      paragraphs: Number(process.env.SCROLLSPACE_PARAGRAPHS),
      liveBefore,
      liveAfter: await count(),
      firstInkMs,
      completionMs: Date.now() - start,
      reader: await shell.locator('[data-reading-flow]').count(),
      zoom: await shell.getByRole('button', { name: 'Reset to 100%' }).innerText(),
    };
    await writeFile(path.join(output, 'long-fit.json'), JSON.stringify(stats, null, 2));
    await shell.getByRole('button', { name: 'Reset to 100%' }).click();
    await shell.locator('[data-virtual-text-flow] [contenteditable=true]').first().waitFor();
    assert.ok((await count()) < 65);
    return;
  }
  const first = JSON.parse(await readFile(source));
  const paragraphs = first.document.blocks.filter((b) => b.type === 'standoff-editor-block');
  for (const [index, block] of paragraphs.entries()) {
    block.properties.blockProperties = [
      ...(block.properties.blockProperties ?? []),
      { type: 'block/alignment', value: ['right', 'center', 'left', 'justify'][index % 4] },
    ];
    if (index === 2) block.properties.blockProperties.push({ type: 'block/indent', value: 2 });
  }
  const owner = first.document.blocks.find((b) => b.id === first.document.root.target.blockId);
  const illustration = crypto.randomUUID();
  first.document.blocks.push({
    id: illustration,
    type: 'image-block',
    properties: {
      metadata: {
        alt: 'Seal',
        url:
          'data:image/svg+xml,' +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="30"><circle cx="15" cy="15" r="12" fill="#896954"/></svg>',
          ),
      },
    },
  });
  owner.children.push({
    kind: 'owned',
    placementId: crypto.randomUUID(),
    target: { kind: 'local', blockId: illustration },
  });
  await writeFile(source, JSON.stringify(first));
  const template = base.surfaces[0];
  template.width = 445;
  for (let i = 1; i < count; i++) {
    const filename = files[i - 1],
      bytes = await readFile(path.join(sourceFolder, filename));
    const id = JSON.parse(bytes).resourceId,
      ref = 'letter-' + i;
    await writeFile(path.join(root, filename), bytes);
    base.resources.push({ ref, resourceId: id, kind: 'document', locationHint: 'letters/' + filename });
    base.surfaces.push({ ...template, id: ref, ref, x: (i % 10) * 495, y: Math.floor(i / 10) * 1250, z: i });
  }
  base.schemaVersion = 4;
  base.tethers = [
    {
      id: 'letter-block-tether',
      a: {
        binding: 'logical',
        target: { kind: 'block', documentId: first.resourceId, blockId: paragraphs[0].id },
      },
      b: { binding: 'occurrence', occurrenceId: base.surfaces[1].id },
      label: '',
      position: 0.5,
      visible: true,
      style: {
        colour: '#566b74',
        width: 2,
        stroke: 'solid',
        routing: 'straight',
        marker: 'none',
        font: 'Georgia',
        fontSize: 14,
        textColour: '#30434a',
        align: 'middle',
      },
    },
  ];
  await writeFile(path.join(root, 'Letters.scroll'), JSON.stringify(base));
  await page.addInitScript(() => {
    const metrics = { elements: 0, ranges: 0 };
    for (const [prototype, method, field] of [
      [Element.prototype, 'getBoundingClientRect', 'elements'],
      [Range.prototype, 'getClientRects', 'ranges'],
    ]) {
      const original = prototype[method];
      prototype[method] = function (...args) {
        metrics[field]++;
        return original.apply(this, args);
      };
    }
    window.geometryMetrics = metrics;
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '?desktop');
  await page.locator('[data-desktop-application=scrollspace]').dblclick();
  const shell = page.locator('.persistent-space');
  await shell.getByRole('button', { name: /Letters.scroll/ }).click();
  await shell.locator('.space-sheet .reactive-standoff-flow').first().waitFor();
  const maximize = page.getByRole('button', { name: 'Maximize window', exact: true });
  if (await maximize.count()) await maximize.first().click();
  const port = shell.getByLabel('Space viewport'),
    paper = shell.locator('.space-sheet').first();
  const frames = (n = 3) =>
    page.evaluate(
      (n) =>
        new Promise((resolve) => {
          function tick() {
            if (--n <= 0) resolve();
            else requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
        }),
      n,
    );
  async function scale(value) {
    await port.evaluate((el, value) => {
      const z = Number(getComputedStyle(el).getPropertyValue('--scrollspace-scale'));
      const box = el.getBoundingClientRect();
      el.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          clientX: box.left + 2,
          clientY: box.top + 2,
          deltaY: -100 * Math.log(value / z),
        }),
      );
    }, value);
    await page.waitForFunction(
      ([p, z]) => Math.abs(parseFloat(p.style.getPropertyValue('--scrollspace-scale')) - z) < 0.001,
      [await port.elementHandle(), value],
    );
  }
  await port.evaluate((el) => {
    const a = el.querySelector('.space-sheet');
    el.scrollTo(a.offsetLeft - 38, a.offsetTop - 26);
  });
  await frames(5);
  const geometry = () =>
    paper.evaluate((el) => {
      const z = Number(el.closest('.space-camera').style.getPropertyValue('--scrollspace-scale') || 1);
      const root = el.getBoundingClientRect();
      return {
        height: root.height / z,
        width: root.width / z,
        blocks: [...el.querySelectorAll('.reactive-standoff-flow')].map((flow) => {
          const rect = flow.getBoundingClientRect();
          const ranges = document.createRange(),
            walker = document.createTreeWalker(flow, NodeFilter.SHOW_TEXT),
            rects = [];
          while (walker.nextNode()) {
            ranges.selectNodeContents(walker.currentNode);
            rects.push(...ranges.getClientRects());
          }
          const rows = [];
          for (const r of rects.sort((a, b) => a.top - b.top || a.left - b.left)) {
            if (r.width <= 0 || r.height <= 0) continue;
            const row = rows.at(-1);
            if (
              row &&
              Math.min(row.b, r.bottom) - Math.max(row.t, r.top) > 0.45 * Math.min(row.b - row.t, r.height)
            ) {
              row.l = Math.min(row.l, r.left);
              row.r = Math.max(row.r, r.right);
              row.b = Math.max(row.b, r.bottom);
              row.t = Math.min(row.t, r.top);
            } else rows.push({ l: r.left, r: r.right, t: r.top, b: r.bottom });
          }
          return {
            id: flow.closest('[data-block-id]').dataset.blockId,
            x: (rect.x - root.x) / z,
            y: (rect.y - root.y) / z,
            lines: rows.map((a) => [(a.l - root.x) / z, (a.t - root.y) / z, (a.r - a.l) / z]),
          };
        }),
      };
    });
  const original = await geometry(),
    results = [];
  const edited = paper.locator('.reactive-standoff-flow').nth(1);
  if (!baseline && count === 2) {
    await edited.evaluate((el) => {
      const m = fixture.e.mounts.resolveElement(el);
      m.handle.focus();
      m.handle.restoreInlineSelection({ anchor: 2, head: 7 });
      document.querySelector('.space-camera').focus({ preventScroll: true });
    });
  }
  const tether = shell.locator('[data-tether-id="letter-block-tether"] > path').first();
  const startPoint = () =>
    tether.evaluate((path) => {
      const p = path.getPointAtLength(0);
      return [p.x, p.y];
    });
  const originalPoint = await startPoint();
  const image = paper.locator('figure img');
  const imageBounds = () =>
    image.evaluate((el) => {
      const b = el.getBoundingClientRect(),
        p = el.closest('.space-sheet').getBoundingClientRect(),
        z = Number(el.closest('.space-camera').style.getPropertyValue('--scrollspace-scale'));
      return [(b.x - p.x) / z, (b.y - p.y) / z, b.width / z, b.height / z];
    });
  const originalImage = await imageBounds();
  const semanticBounds = () =>
    paper.evaluate((el) => {
      const root = el.getBoundingClientRect();
      const scale = Number(el.closest('.space-camera').style.getPropertyValue('--scrollspace-scale'));
      return [...el.querySelectorAll('.reactive-annotation-layer path')].map((path) => {
        const rect = path.getBoundingClientRect();
        return {
          block: path.closest('[data-block-id]').dataset.blockId,
          paint: [path.getAttribute('stroke'), path.getAttribute('fill')],
          box: [
            (rect.x - root.x) / scale,
            (rect.y - root.y) / scale,
            rect.width / scale,
            rect.height / scale,
          ],
        };
      });
    });
  const nativeMarks = await semanticBounds();
  const nativeWidth = await paper.evaluate((el) => el.offsetWidth);
  for (const percent of [100, 52, 40, 25, 10]) {
    const start = await page.evaluate(() => ({ t: performance.now(), ...window.geometryMetrics }));
    if (percent !== 100) await scale(percent / 100);
    const cameraMs = await page.evaluate((t) => Math.round(performance.now() - t), start.t);
    await frames(5);
    if (!baseline && percent <= 25) {
      await shell.locator('.block-geometric-ink').first().waitFor({ state: 'attached' });
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('.space-sheet[data-detail=proxy]')].every(
            (el) =>
              el.querySelector('.space-local .reactive-document-occurrence') ||
              el.textContent.includes('unavailable'),
          ),
        null,
        { timeout: 90000 },
      );
    }
    const stats = await page.evaluate((start) => {
      const el = document.querySelector('.space-field'),
        sheets = el.querySelectorAll('.space-sheet');
      return {
        timeMs: Math.round(performance.now() - start.t),
        elements: geometryMetrics.elements - start.elements,
        ranges: geometryMetrics.ranges - start.ranges,
        nodes: el.querySelectorAll('*').length,
        editors: el.querySelectorAll('.reactive-standoff-flow[contenteditable=true]').length,
        papers: sheets.length,
        reader: el.querySelectorAll('[data-reading-flow]').length,
        proxy: el.querySelectorAll('.block-geometric-ink').length,
        summaries: el.querySelectorAll('.research-map').length,
        cache: { ...fixture.e.measurements.blockGeometry?.diagnostics },
        heapMiB: Math.round(performance.memory.usedJSHeapSize / 1048576),
      };
    }, start);
    stats.cameraMs = cameraMs;
    if (count === 2) await shell.screenshot({ path: path.join(output, label + '-' + percent + '.png') });
    const current = await geometry();
    stats.paperHeight = current.height;
    if (!baseline && count === 2) {
      assert.equal(stats.summaries, 0);
      assert.equal(current.blocks.length, original.blocks.length);
      stats.maxLineError = 0;
      for (let i = 0; i < current.blocks.length; i++) {
        assert.equal(
          current.blocks[i].lines.length,
          original.blocks[i].lines.length,
          'visual lines for paragraph ' + i + ' at ' + percent,
        );
        for (let j = 0; j < current.blocks[i].lines.length; j++)
          for (let axis = 0; axis < 3; axis++)
            stats.maxLineError = Math.max(
              stats.maxLineError,
              Math.abs(current.blocks[i].lines[j][axis] - original.blocks[i].lines[j][axis]),
            );
      }
      assert.equal(await paper.evaluate((el) => el.offsetWidth), nativeWidth);
      assert.ok(
        (await imageBounds()).every((n, i) => Math.abs(n - originalImage[i]) < 1.1),
        'image geometry',
      );
      assert.ok(await tether.getAttribute('d'), 'block tether has a resolved path at ' + percent);
      assert.ok(
        (await startPoint()).every((v, i) => Math.abs(v - originalPoint[i]) < 2),
        'tether attachment moved',
      );
      const marks = await semanticBounds();
      assert.ok(nativeMarks.length > 0);
      assert.equal(marks.length, nativeMarks.length);
      stats.maxAnnotationError = 0;
      // Superscripts may be emitted earlier in the SVG paint order. Match
      // fragments on the same block by colour and physical footprint.
      const remaining = [...nativeMarks];
      for (const mark of marks) {
        const distances = remaining.map((reference) =>
          reference.block === mark.block && reference.paint.every((v, i) => v === mark.paint[i])
            ? Math.max(...mark.box.map((v, i) => Math.abs(v - reference.box[i])))
            : Infinity,
        );
        const distance = Math.min(...distances);
        assert.ok(Number.isFinite(distance), 'semantic colour/owner match');
        remaining.splice(distances.indexOf(distance), 1);
        stats.maxAnnotationError = Math.max(stats.maxAnnotationError, distance);
      }
      assert.ok(
        stats.maxAnnotationError < 2,
        'annotation drift ' + stats.maxAnnotationError + ' at ' + percent,
      );
      if (percent <= 25) {
        const ink = await paper
          .locator('.reactive-standoff-surface:has(.block-geometric-ink)')
          .evaluateAll((els) =>
            els.map((el) => {
              const z = Number(el.closest('.space-camera').style.getPropertyValue('--scrollspace-scale'));
              const paper = el.closest('.space-sheet').getBoundingClientRect(),
                svg = el.querySelector('.block-geometric-ink').getBoundingClientRect();
              return {
                id: el.closest('[data-block-id]').dataset.blockId,
                lines: [
                  ...el
                    .querySelector('.block-geometric-ink path')
                    .getAttribute('d')
                    .matchAll(/M([^,]+),([^h]+)h([^v]+)v([^h]+)h[^Z]+Z/g),
                ].map((m) => [
                  (svg.left - paper.left) / z + Number(m[1]),
                  (svg.top - paper.top) / z + Number(m[2]) - (Number(m[4]) * 0.45) / 0.29,
                  Number(m[3]),
                ]),
              };
            }),
          );
        stats.maxInkError = 0;
        for (const row of ink) {
          const reference = original.blocks.find((b) => b.id === row.id);
          assert.equal(row.lines.length, reference.lines.length, 'proxy drew the original visual lines');
          for (let j = 0; j < row.lines.length; j++)
            for (let axis = 0; axis < 3; axis++)
              stats.maxInkError = Math.max(
                stats.maxInkError,
                Math.abs(row.lines[j][axis] - reference.lines[j][axis]),
              );
        }
      }
      assert.ok((stats.maxInkError ?? 0) < 2, 'proxy ink drift ' + stats.maxInkError);
      assert.ok(stats.maxLineError < 2, 'line drift ' + stats.maxLineError + ' at ' + percent);
      assert.ok(
        Math.abs(current.height - original.height) < 1.1,
        'height ' + original.height + ' -> ' + current.height + ' at ' + percent,
      );
      if (percent === 40) assert.ok(stats.reader > 0 && stats.proxy === 0);
    }
    results.push({ percent, ...stats });
    await writeFile(
      path.join(output, label + '-' + count + '.json'),
      JSON.stringify({ results, errors }, null, 2),
    );
  }
  if (!baseline) {
    await frames(8);
    const start = await page.evaluate(() => ({
      ...fixture.e.measurements.blockGeometry.diagnostics,
      ranges: geometryMetrics.ranges,
    }));
    await scale(0.105);
    await frames();
    await scale(0.1);
    await frames();
    const after = await page.evaluate(() => ({
      ...fixture.e.measurements.blockGeometry.diagnostics,
      ranges: geometryMetrics.ranges,
    }));
    assert.equal(after.builds, start.builds);
    assert.equal(after.ranges, start.ranges);
    if (count === 2) {
      await paper.dblclick({ position: { x: 12, y: 20 } });
      await frames();
      await edited.waitFor();
      await page.waitForFunction((el) => document.activeElement === el, await edited.elementHandle());
      assert.deepEqual(
        await edited.evaluate((el) => fixture.e.mounts.resolveElement(el).handle.captureInlineSelection()),
        { anchor: 2, head: 7 },
      );
      await page.evaluate(() => {
        const repo = fixture.e.repository,
          counts = { snapshots: 0, boundaries: 0, requests: 0 };
        const snapshot = repo.snapshot,
          boundary = repo.readCanonicalResourceBoundary,
          fetch = window.fetch;
        repo.snapshot = function (...args) {
          counts.snapshots++;
          return snapshot.apply(this, args);
        };
        repo.readCanonicalResourceBoundary = function (...args) {
          counts.boundaries++;
          return boundary.apply(this, args);
        };
        window.fetch = (...args) => {
          counts.requests++;
          return fetch(...args);
        };
        const builds = fixture.e.measurements.blockGeometry.diagnostics.builds;
        window.finishTyping = () => {
          repo.snapshot = snapshot;
          repo.readCanonicalResourceBoundary = boundary;
          window.fetch = fetch;
          return { ...counts, builds: fixture.e.measurements.blockGeometry.diagnostics.builds - builds };
        };
      });
      await page.keyboard.insertText('Test of reflow');
      await frames(4);
      const typing = await page.evaluate(() => finishTyping());
      assert.deepEqual(typing, { snapshots: 0, boundaries: 0, requests: 0, builds: 0 });
      await port.focus();
      await scale(0.25);
      await frames(6);
      const proxy = paper.locator('.block-geometric-ink');
      await proxy.first().waitFor({ state: 'attached' });
      assert.ok(
        await page.evaluate(
          (builds) => fixture.e.measurements.blockGeometry.diagnostics.builds > builds,
          start.builds,
        ),
        'edited block gets fresh geometry',
      );
      const pan = await page.evaluate(() => ({
        ...fixture.e.measurements.blockGeometry.diagnostics,
        ranges: geometryMetrics.ranges,
      }));
      await port.evaluate((el) => {
        el.scrollBy(45, 35);
        el.dispatchEvent(new Event('scroll'));
      });
      await frames();
      const panned = await page.evaluate(() => ({
        ...fixture.e.measurements.blockGeometry.diagnostics,
        ranges: geometryMetrics.ranges,
      }));
      assert.deepEqual(panned, pan);
      await edited.evaluate((el) => {
        const editor = fixture.e,
          node = editor.node(editor.mounts.resolveElement(el).nodeKey);
        const previous = JSON.parse(JSON.stringify(node.payload.standoffProperties ?? []));
        editor.commands.setPayloadField(node.key, 'standoffProperties', [
          ...previous,
          {
            id: 'geometry-paint-check',
            type: 'style/underline',
            start: 1,
            end: 5,
          },
        ]);
      });
      await frames(5);
      assert.equal(
        await page.evaluate(() => fixture.e.measurements.blockGeometry.diagnostics.builds),
        panned.builds,
        'a paint-only underline reuses line geometry',
      );
      // A paper resize and a scoped font change each need new line bounds.
      const changedWidth = await paper.evaluate((el) => {
        el.style.width = el.offsetWidth - 65 + 'px';
        return el.offsetWidth;
      });
      assert.ok(changedWidth < nativeWidth);
      await page.waitForFunction(
        (n) => fixture.e.measurements.blockGeometry.diagnostics.builds > n,
        panned.builds,
      );
      await frames(4);
      const resized = await page.evaluate(() => fixture.e.measurements.blockGeometry.diagnostics.builds);
      await paper.evaluate(async (el) => {
        const { notifyFontLayoutChange } = await import('/src/rendering/font-layout.ts');
        el.style.setProperty('font-family', 'monospace');
        notifyFontLayoutChange(el);
      });
      await page.waitForFunction((n) => fixture.e.measurements.blockGeometry.diagnostics.builds > n, resized);
      await shell.getByRole('button', { name: 'Reset to 100%' }).click();
      await edited.evaluate((el) => {
        const m = fixture.e.mounts.resolveElement(el).handle;
        m.focus();
        m.restoreInlineSelection({ anchor: 1, head: 5 });
        const b = el.getBoundingClientRect();
        el.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            button: 2,
            clientX: b.x + 8,
            clientY: b.y + 8,
          }),
        );
      });
      await page.getByRole('menuitem', { name: 'Attach Sticky Note', exact: true }).click();
      const note = shell.locator('.space-sheet[data-kind=sticky-note]').first();
      await page.waitForFunction(() => document.activeElement?.closest('[data-kind=sticky-note]'));
      await page.keyboard.insertText('Letter comparison');
      await port.focus();
      await scale(0.25);
      await note.getByRole('button', { name: 'Linked passage', exact: true }).waitFor();
      await paper.locator('[data-liminal-segment]').first().waitFor();
      assert.match(await note.textContent(), /Letter comparison/);
      await writeFile(
        path.join(output, 'interaction.json'),
        JSON.stringify(
          {
            typing,
            paintOnlyRebuilds: 0,
            resizeReflow: true,
            fontReflow: true,
            linkedStickyAt25: true,
            selection: [2, 7],
            warmPan: panned.ranges - pan.ranges,
            warmZoom: after.ranges - start.ranges,
          },
          null,
          2,
        ),
      );
    }
  }
  assert.deepEqual(errors, []);
}
