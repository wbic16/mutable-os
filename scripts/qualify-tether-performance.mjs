import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

// Installed only inside one disposable browser page. Count native layout APIs, independent of feature counters.
async function instrument() {
  const camera = document.querySelector('.space-camera'),
    field = camera.querySelector('.space-field'),
    editor = fixture.e;
  const diagnostic = (await import('/src/features/scrollspace/tether-geometry.ts')).tetherWork.get(camera);
  let active, before;
  const hooks = [];
  function wrap(object, key, count) {
    const fn = object[key];
    object[key] = function (...args) {
      if (active) active[count]++;
      return fn.apply(this, args);
    };
    hooks.push(() => (object[key] = fn));
  }
  for (const key of ['getBoundingClientRect', 'getClientRects']) {
    wrap(Element.prototype, key, 'elementReads');
    wrap(Range.prototype, key, 'rangeReads');
  }
  wrap(editor.repository, 'snapshot', 'snapshots');
  const observer = new MutationObserver(tally);
  function tally(records) {
    if (!active) return;
    for (const m of records) {
      active.domMutations++;
      if (m.target instanceof Element && m.target.closest('.tether-layer')) active.connectionMutations++;
      if (m.type === 'attributes' && m.attributeName === 'd' && m.target.matches('.tether-hit'))
        active.changedPaths.add(m.target.closest('g').dataset.tetherId);
    }
  }
  const census = () => ({
    editors: field.querySelectorAll('.reactive-standoff-flow').length,
    projections: editor.projections.size,
    subscribers: editor.repository.changeSubscribers.size,
    observers: { ...window.proofObservers },
    drawn: field.querySelectorAll('.tether-hit').length,
  });
  window.matrix = {
    census,
    start() {
      before = { ...diagnostic };
      active = {
        elementReads: 0,
        rangeReads: 0,
        snapshots: 0,
        domMutations: 0,
        connectionMutations: 0,
        changedPaths: new Set(),
      };
      observer.observe(field, { childList: true, subtree: true, attributes: true, characterData: true });
    },
    end() {
      tally(observer.takeRecords());
      observer.disconnect();
      const result = {
        ...active,
        changedPaths: [...active.changedPaths],
        tether: Object.fromEntries(Object.keys(before).map((k) => [k, diagnostic[k] - before[k]])),
        census: census(),
      };
      active = undefined;
      return result;
    },
    dispose() {
      observer.disconnect();
      hooks.reverse().forEach((f) => f());
    },
  };
}
export async function qualifyPerformance({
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
  inspector,
  output,
  cross,
  paperLink,
}) {
  const samples = [];
  const first = stored.surfaces[0],
    support = stored.surfaces.find((s) => s.id === 'source-card');
  const extras = [
    { ...support, id: 'unrelated', x: 1200, y: 20 },
    ...['far-a', 'far-b'].map((id, i) => ({ ...first, id, x: 6000 + i * 520, y: 0 })),
  ];
  const visibleLinks = [cross, paperLink, ...stored.tethers.slice(1, 4).map((t) => t.id)].map((id) =>
    stored.tethers.find((t) => t.id === id),
  );
  for (const total of [1, 10, 100]) {
    const links = visibleLinks.slice(0, Math.min(total, visibleLinks.length));
    const remote = Array.from({ length: total - links.length }, (_, i) => ({
      ...links[0],
      id: 'remote-' + i,
      a: { binding: 'occurrence', occurrenceId: 'far-a' },
      b: { binding: 'occurrence', occurrenceId: 'far-b' },
    }));
    await writeFile(
      file,
      JSON.stringify({
        ...stored,
        surfaces: [...stored.surfaces, ...extras],
        tethers: [...links, ...remote],
      }),
    );
    await open();
    await home();
    await desk.locator('.tether-hit').first().waitFor({ state: 'attached' });
    await page.evaluate(instrument);
    await frame();
    const cold = await page.evaluate(() => matrix.census());
    assert.equal(cold.drawn, links.length);
    const row = { total, visible: links.length, distant: remote.length, cold, operations: {} };
    async function measure(name, work) {
      await frame();
      await page.evaluate(() => matrix.start());
      const details = await work();
      await frame();
      const counts = await page.evaluate(() => matrix.end());
      row.operations[name] = { ...counts, ...details };
      console.log(total, name, counts.tether, counts.rangeReads, counts.elementReads);
      return counts;
    }
    async function type(name, which) {
      const el = flow('bologna', which);
      await el.evaluate((el) => {
        const m = fixture.e.mounts.resolveElement(el).handle;
        m.focus();
        m.restoreInlineSelection({ anchor: 3, head: 3 });
      });
      const counts = await measure(name, () =>
        el.evaluate(async (el) => {
          const handle = fixture.e.mounts.resolveElement(el).handle,
            original = handle.captureText(),
            handler = [],
            frames = [];
          for (let i = 0; i < 24; i++) {
            const start = performance.now();
            el.dispatchEvent(
              new InputEvent('beforeinput', {
                inputType: i % 2 ? 'deleteContentBackward' : 'insertText',
                data: i % 2 ? null : 'X',
                bubbles: true,
                cancelable: true,
              }),
            );
            handler.push(performance.now() - start);
            await new Promise(requestAnimationFrame);
            frames.push(performance.now() - start);
          }
          const stats = (values) => {
            const sorted = [...values].sort((a, b) => a - b);
            return {
              n: sorted.length,
              median: sorted[Math.floor(sorted.length / 2)],
              p95: sorted[Math.ceil(0.95 * sorted.length) - 1],
              max: sorted.at(-1),
            };
          };
          return {
            handlerMs: stats(handler),
            nextFrameMs: stats(frames),
            restored: original === handle.captureText(),
          };
        }),
      );
      assert.ok(row.operations[name].restored);
      assert.equal(counts.snapshots, 0);
      return counts;
    }
    const unrelated = await type('unrelatedTyping', 3);
    assert.equal(unrelated.tether.measurements, 0);
    assert.equal(unrelated.tether.paths, 0);
    const anchored = await type('anchoredTyping', 0);
    assert.ok(anchored.tether.measurements > 0);
    await viewport.focus();
    await home();
    const pathFor = (id) => desk.locator('[data-tether-id="' + id + '"] .tether-hit');
    async function movement(id) {
      await surface(id)
        .getByLabel('Move Scroll')
        .evaluate((el) =>
          el.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
          ),
        );
      return {};
    }
    const start = await pathFor(cross).getAttribute('d');
    const moved = await measure('connectedMove', () => movement('bologna'));
    assert.notEqual(await pathFor(cross).getAttribute('d'), start);
    assert.ok(moved.tether.paths > 0);
    const other = await measure('unrelatedMove', () => movement('unrelated'));
    assert.equal(other.tether.paths, 0);
    assert.equal(other.tether.measurements, 0);
    const point = () => pathFor(cross).evaluate((p) => p.getAttribute('d'));
    const beforePan = await point();
    const pan = await measure('cameraPan', async () => {
      for (let i = 0; i < 8; i++) {
        await viewport.evaluate((el, i) => el.scrollBy(i % 2 ? -8 : 8, 0), i);
        await frame();
      }
      return { steps: 8 };
    });
    assert.equal(await point(), beforePan);
    assert.equal(pan.tether.measurements, 0);
    assert.equal(pan.tether.elementReads, 0);
    assert.equal(pan.tether.paths, 0);
    const zoom = await measure('cameraZoom', async () => {
      for (let i = 0; i < 4; i++) {
        await button(i % 2 ? 'Zoom out' : 'Zoom in').evaluate((el) => el.click());
        await frame();
      }
      return { steps: 4 };
    });
    assert.equal(await point(), beforePan);
    assert.equal(zoom.tether.measurements, 0);
    assert.equal(zoom.tether.elementReads, 0);
    assert.equal(zoom.tether.paths, 0);
    await measure('cull', async () => {
      await viewport.focus();
      await viewport.evaluate((el) => el.scrollTo(6770, 580));
      await surface('bologna').waitFor({ state: 'detached' });
      await surface('far-a').waitFor();
      return {};
    });
    await measure('reveal', async () => {
      await home();
      await flow('bologna').waitFor();
      await pathFor(cross).waitFor({ state: 'attached' });
      return {};
    });
    // Capturing browser API counts ends before evaluating independent geometry or DOM assertions.
    await measure('createDelete', async () => {
      for (let i = 0; i < 4; i++) {
        await connect('bologna', 'florence');
        await inspector.getByRole('button', { name: 'Delete Tether' }).click();
        await closeInspector();
      }
      await viewport.focus();
      await home();
      return { cycles: 4 };
    });
    assert.equal(row.operations.createDelete.census.drawn, cold.drawn);
    for (const key of ['projections', 'editors', 'subscribers', 'observers'])
      assert.deepEqual(row.operations.createDelete.census[key], cold[key], key + ' after release');
    if (samples.length)
      for (const key of ['editors', 'projections', 'subscribers'])
        assert.equal(cold[key], samples[0].cold[key]);
    if (samples.length === 2) assert.deepEqual(cold.observers, samples[1].cold.observers);
    samples.push(row);
    await writeFile(path.join(output, 'performance-matrix.json'), JSON.stringify(samples, null, 2));
    await page.evaluate(() => matrix.dispose());
  }
}
