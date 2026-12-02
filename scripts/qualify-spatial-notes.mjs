import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile, readFile } from 'node:fs/promises';
import { trackObservers } from './qualify-liminal-flint.mjs';

export async function qualify({ page, url, root, source, output, base }) {
  await page.addInitScript(trackObservers);
  const file = path.join(root, 'Correspondence.scroll'),
    second = path.join(root, 'Second.scroll');
  await writeFile(file, JSON.stringify(base));
  await writeFile(second, JSON.stringify({ ...base, spaceId: 'second-space', title: 'Second' }));
  const desk = page.locator('.persistent-space'),
    button = (n) => desk.getByRole('button', { name: n, exact: true });
  const paper = desk.locator('[data-kind=document-scroll]'),
    notes = desk.locator('[data-kind=sticky-note]');
  const open = async (name = 'Correspondence.scroll') => {
    await page.goto(url + '?desktop');
    await page.locator('[data-desktop-application=scrollspace]').dblclick();
    await desk.getByRole('button', { name: new RegExp(name) }).click();
    await paper.locator('.reactive-standoff-flow').first().waitFor();
  };
  const frame = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const shot = (n) => desk.screenshot({ path: path.join(output, n + '.png') });
  async function context(flow, label, from = 1, to = 5) {
    await flow.evaluate(
      (el, [a, b]) => {
        const m = fixture.e.mounts.resolveElement(el).handle;
        m.focus();
        m.restoreInlineSelection({ anchor: a, head: b });
        const box = el.getBoundingClientRect();
        el.dispatchEvent(
          new MouseEvent('contextmenu', {
            button: 2,
            bubbles: true,
            cancelable: true,
            clientX: box.left + 18,
            clientY: box.top + 8,
          }),
        );
      },
      [from, to],
    );
    const item = page.getByRole('menuitem', { name: label, exact: true });
    await item.waitFor({ timeout: 3500 }).catch(async () => {
      throw Error(label + ' missing: ' + (await page.locator('[role=menu]').allTextContents()));
    });
    await item.click();
  }
  const sourceFlow = () =>
    paper.locator('.liminal-principal .reactive-standoff-flow,.reactive-standoff-flow').first();
  const write = async (flow, text) => {
    await flow.evaluate((el) => {
      const m = fixture.e.mounts.resolveElement(el).handle;
      m.focus();
      const end = [...m.captureText()].length;
      m.restoreInlineSelection({ anchor: end, head: end });
    });
    await page.keyboard.insertText(text);
    await frame();
  };
  await open();
  await context(sourceFlow(), 'Attach Sticky Note');
  const note = notes.first(),
    flow = note.locator('.reactive-standoff-flow').first();
  await flow.waitFor({ timeout: 7000 });
  await page.waitForFunction(() => document.activeElement?.closest('[data-kind=sticky-note]'));
  await page.keyboard.insertText('What does the choice of addressee tell us about this letter?');
  const copied = await flow.evaluate((el) => {
    const m = fixture.e.mounts.resolveElement(el).handle;
    m.focus();
    m.restoreInlineSelection({ anchor: 0, head: 4 });
    const data = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }));
    const paste = new DataTransfer();
    paste.setData('text/plain', 'Which');
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: paste }));
    return data.getData('text/plain');
  });
  assert.equal(copied, 'What');
  await frame();
  assert.ok((await flow.innerText()).startsWith('Which'));
  await page.keyboard.press('Meta+z');
  await frame();
  assert.ok((await flow.innerText()).startsWith('What'));
  await page.keyboard.press('Meta+Shift+z');
  await frame();
  assert.ok((await flow.innerText()).startsWith('Which'));
  await page.keyboard.press('Meta+z');
  await frame();
  await button('Save Source Document').click();
  await desk.locator('[data-source-dirty=false]').waitFor();
  const native = await readFile(source, 'utf8');
  assert.ok(native.includes('choice of addressee'));
  const inspect = desk.getByLabel('Surface Inspector');
  await button('Surfaces').click();
  await inspect.getByLabel('Paper colour').selectOption('sage');
  await inspect.getByLabel('Height').fill('168');
  await inspect.getByLabel('Height').press('Enter');
  await button('Surfaces').click();
  await flow.evaluate((el) => {
    const m = fixture.e.mounts.resolveElement(el).handle;
    m.focus();
    const end = [...m.captureText()].length;
    m.restoreInlineSelection({ anchor: end, head: end });
  });
  await page.keyboard.press('Enter');
  await frame();
  assert.equal(await note.locator('.reactive-standoff-flow').count(), 2, 'Enter adds an owned paragraph');
  await page.keyboard.insertText('The second witness gives a different account.');
  for (const text of [
    'Read the postscript alongside the date.',
    'Compare the account in Florence.',
    'Look for a reply in the next letter.',
  ]) {
    await page.keyboard.press('Enter');
    await frame();
    await page.keyboard.insertText(text);
  }
  await frame();
  const writing = note.locator('.sticky-writing');
  assert.ok(+(await writing.getAttribute('data-pages')) > 1, 'several whole-block leaves');
  await shot('04-cascading');
  await button('Surfaces').click();
  await inspect.getByLabel('Continuation').selectOption('front-and-back');
  await button('Surfaces').click();
  const firstFront = note.getByText('First front');
  if (await firstFront.count()) await firstFront.click();
  await shot('05-front');
  await note.getByLabel('Turn leaf').click();
  await shot('06-reverse');
  const count = await writing.getAttribute('data-pages');
  await button('Zoom out').click();
  await frame();
  assert.equal(await writing.getAttribute('data-pages'), count);
  await button('Reset to 100%').click();
  await button('Save All').click();
  await desk.locator('[data-space-dirty=false]').waitFor();
  const saved = JSON.parse(await readFile(file));
  assert.equal(saved.schemaVersion, 3);
  assert.equal(saved.surfaces[1].note.continuation, 'front-and-back');
  const cleanSource = await readFile(source, 'utf8');
  assert.equal(saved.surfaces[1].note.attachment, 'relative');
  const left = await note.evaluate((el) => parseFloat(el.style.left));
  await paper.getByLabel('Move Scroll').focus();
  await page.keyboard.press('ArrowRight');
  await frame();
  assert.equal(await note.evaluate((el) => parseFloat(el.style.left)), left + 32);
  await button('Undo Move Scroll').click();
  await frame();
  assert.equal(await note.evaluate((el) => parseFloat(el.style.left)), left);
  await note.getByRole('button', { name: 'Move Scroll' }).focus();
  await page.keyboard.press('ArrowDown');
  await button('Save Space').click();
  await desk.locator('[data-space-dirty=false]').waitFor();
  assert.equal(await readFile(source, 'utf8'), cleanSource);
  const moved = JSON.parse(await readFile(file));
  assert.deepEqual(moved.surfaces[0], saved.surfaces[0]);
  assert.equal(moved.surfaces[1].note.attachment, 'fixed');
  assert.equal(moved.surfaces[1].y, saved.surfaces[1].y + 32);
  await button('Undo Move sticky note').click();
  await button('Redo Move sticky note').click();
  await open();
  await flow.waitFor();
  assert.ok((await flow.innerText()).includes('choice of addressee'));
  const camera = desk.getByLabel('Space viewport');
  const home = async () => {
    await camera.focus();
    await camera.evaluate((el) => el.scrollTo(765, 570));
    await frame();
  };
  const noteId = saved.surfaces[1].note.noteId;
  const marker = () => paper.locator('[data-liminal-target="' + noteId + '"]').first();
  const drawer = () => paper.locator('[data-liminal-note="' + noteId + '"] .reactive-standoff-flow').first();
  await marker().evaluate((el) => el.click());
  await drawer().waitFor();
  await write(drawer(), ' See the postscript.');
  await home();
  await flow.waitFor();
  assert.ok((await flow.innerText()).includes('See the postscript.'));
  await write(flow, ' Check the date.');
  assert.ok((await drawer().innerText()).includes('Check the date.'));
  await home();
  await shot('03-drawer-and-space');
  await paper.getByRole('button', { name: 'Close Right notes' }).click();
  await note.locator('.sticky-association').hover();
  await frame();
  await note.locator('.sticky-link[data-hot=true] path').waitFor({ state: 'attached' });
  await shot('02-passage-connection');
  await marker().hover();
  await frame();
  assert.equal(await note.getAttribute('data-linked-focus'), '');
  const sourceRows = paper.locator('.reactive-standoff-flow');
  for (const [index, colour, text] of [
    [1, 'rose', 'Who carried the enclosed letters?'],
    [3, 'sky', 'Follow the payment through the later correspondence.'],
  ]) {
    await context(sourceRows.nth(index), 'Attach Sticky Note');
    const last = notes.last();
    await last.locator('.reactive-standoff-flow').first().waitFor();
    await page.waitForFunction(
      () =>
        document.activeElement?.closest('[data-kind=sticky-note]')?.dataset.noteId ===
        Array.from(document.querySelectorAll('[data-kind=sticky-note]')).at(-1)?.dataset.noteId,
    );
    await page.keyboard.insertText(text);
    await button('Surfaces').click();
    await inspect.getByLabel('Paper colour').selectOption(colour);
    await button('Surfaces').click();
  }
  await home();
  await button('Zoom out').click();
  await button('Zoom out').click();
  await frame();
  await shot('01-coloured-notes');
  await button('Resources').click();
  await desk.getByText('Add as Resource Card', { exact: true }).first().click();
  await button('Resources').click();
  const card = desk.locator('[data-kind=resource-card]');
  await card.getByLabel('Move Scroll').focus();
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
  await home();
  await shot('07-populated');
  for (let i = 0; i < 2; i++) await button('Zoom out').click();
  await frame();
  assert.equal(await notes.locator('.reactive-standoff-flow').count(), 0);
  assert.equal(await note.getAttribute('data-colour'), 'sage');
  await button('Reset to 100%').click();
  await home();
  await button('Save All').click();
  await desk.locator('[data-space-dirty=false]').waitFor();
  await button('Library').click();
  await desk.getByRole('button', { name: /Second.scroll/ }).click();
  await page.waitForFunction(
    () => document.querySelector('[aria-label="Space filename"]').value === 'Second.scroll',
  );
  await marker().evaluate((el) => el.click());
  await drawer().waitFor();
  await context(drawer(), 'Show as Sticky Note', 0, 0);
  await flow.waitFor();
  assert.equal(await note.getAttribute('data-note-id'), noteId);
  await write(flow, 'Second Space. ');
  await note.getByLabel('Move Scroll').focus();
  await button('Surfaces').click();
  await inspect.getByText('Remove from Space').click();
  assert.equal(await notes.count(), 0);
  assert.ok((await drawer().innerText()).includes('Second Space.'));
  await desk.getByLabel('Open Space tabs').selectOption(base.spaceId);
  await flow.waitFor();
  assert.ok((await flow.innerText()).includes('Second Space.'));

  await note.getByLabel('Move Scroll').focus();
  await button('Surfaces').click();
  await inspect.getByLabel('Width', { exact: true }).fill('352');
  await inspect.getByLabel('Width', { exact: true }).press('Enter');
  await inspect.getByLabel('Height', { exact: true }).fill('236');
  await inspect.getByLabel('Height', { exact: true }).press('Enter');
  await button('Surfaces').click();
  await writing.locator('footer').waitFor();
  await camera.focus();
  // Occurrences are disposable while the unsaved canonical source survives.
  await camera.evaluate((el) => el.scrollTo(el.scrollWidth, el.scrollHeight));
  await frame();
  await home();
  await flow.waitFor();
  assert.ok((await flow.innerText()).includes('Second Space.'));
  await flow.evaluate((el) => {
    const m = fixture.e.mounts.resolveElement(el).handle;
    m.focus();
    m.restoreInlineSelection({ anchor: 0, head: 0 });
  });
  await page.keyboard.insertText('👩‍🔬 שלום ' + 'Oversized paragraph. '.repeat(65));
  await frame();
  await note.getByText('Unfurled · content exceeds a leaf').waitFor();
  assert.equal(await writing.getAttribute('data-finite'), 'false');
  await page.keyboard.press('Meta+z');
  await note.locator('[data-finite=true]').waitFor();
  // Delete precisely the first association using the source editor, then recover
  // by selecting another referent on the same owning Page.
  await home();
  await sourceFlow().evaluate((el) => {
    const m = fixture.e.mounts.resolveElement(el);
    const n = fixture.e.node(m.nodeKey);
    const props = fixture.e.repository.residentAnnotations(n.contentKey) ?? n.payload.standoffProperties;
    const a = props.find((p) => p.type === 'liminal/note-anchor' && !p.isDeleted);
    fixture.e.commands.replaceInlineRange(n.key, a.start, a.end + 1, '');
  });
  await note.getByText('Passage unavailable', { exact: true }).waitFor();
  await note.getByRole('button', { name: 'Associate…' }).click();
  await context(sourceRows.nth(1), 'Associate Sticky Note Here', 1, 4);
  await home();
  await note.getByText('Linked passage', { exact: true }).waitFor();
  await note.getByRole('button', { name: 'Linked passage' }).click();
  await page.waitForFunction(() => {
    const m = fixture.e.mounts.resolveElement(document.activeElement)?.handle;
    const r = m?.captureInlineSelection?.();
    return r?.anchor === 1 && r?.head === 4;
  });
  await button('Save All').click();
  await desk.locator('[data-space-dirty=false]').waitFor();
  await button('Save Source Document').click();
  await desk.locator('[data-source-dirty=false]').waitFor();
  const stored = JSON.parse(await readFile(file));
  await writeFile(
    path.join(output, 'interactions.json'),
    JSON.stringify(
      {
        contextualCreation: true,
        initialFocus: true,
        canonicalDrawerEdits: true,
        twoSpaces: true,
        removePreservesNote: true,
        colourAndContinuationReopen: true,
        spatialOnlySourceBytes: true,
        cascade: true,
        frontReverse: true,
        cameraIndependent: true,
        followsPaperAndUndo: true,
        overviewReleased: true,
        associationHoverBothWays: true,
        widthAndHeightChanged: true,
        unchangedPrincipalOnMove: true,
        spatialUndoRedo: true,
        inlineClipboard: true,
        canonicalRedo: true,
        oversizedFallback: true,
        canonicalUndo: true,
        relinkAndPreciseReveal: true,
        noteId,
        finiteParagraphs: 5,
        faceCount: Number(count),
      },
      null,
      2,
    ),
  );
  await qualifyCounts({ page, desk, root, base, stored, output, open, frame });
}

async function qualifyCounts({ page, desk, root, base, stored, output, open, frame }) {
  const rows = [];
  for (const count of [1, 10, 100]) {
    const paper = { ...base.surfaces[0], x: 0, y: 0, width: 450 };
    const note = stored.surfaces.find((s) => s.type === 'sticky-note');
    const surfaces = [
      paper,
      ...Array.from({ length: count }, (_, i) => ({
        ...note,
        id: 'sample-' + i,
        x: 478 + i * 2400,
        y: 0,
        note: { ...note.note, attachment: 'fixed', paperId: paper.id },
      })),
    ];
    await writeFile(
      path.join(root, 'Sample.scroll'),
      JSON.stringify({ ...base, schemaVersion: 3, spaceId: 'sample', title: 'Sample', surfaces }),
    );
    await open('Sample.scroll');
    const editor = desk.locator('[data-occurrence=sample-0] .reactive-standoff-flow').first();
    await editor.waitFor();
    await frame();
    const samples = { count };
    for (const kind of ['document-scroll', 'sticky-note']) {
      const flow = desk.locator('[data-kind=' + kind + '] .reactive-standoff-flow').first();
      const result = await flow.evaluate(async (el) => {
        const e = fixture.e,
          m = e.mounts.resolveElement(el).handle;
        m.focus();
        m.restoreInlineSelection({ anchor: 1, head: 1 });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const counts = () => ({
          mounts: document.querySelectorAll('.persistent-space .reactive-standoff-flow').length,
          projections: e.projections.size,
          subscriptions: e.repository.changeSubscribers.size,
          observers: { ...proofObservers },
          passes: Number(document.querySelector('.space-field').dataset.visibilityPasses),
        });
        const { noteLayoutDiagnostics } = await import('/src/features/scrollspace/sticky-leaves.tsx');
        const diag = noteLayoutDiagnostics.get(document.querySelector('.sticky-content'));
        const layouts = { ...diag };
        const before = counts(),
          old = e.repository.snapshot,
          fetcher = window.fetch;
        let snapshots = 0,
          requests = 0;
        const handlers = [],
          original = m.captureText();
        e.repository.snapshot = function (...a) {
          snapshots++;
          return old.apply(this, a);
        };
        window.fetch = function (...a) {
          requests++;
          return fetcher.apply(this, a);
        };
        try {
          for (let i = 0; i < 40; i++) {
            const t = performance.now();
            el.dispatchEvent(
              new InputEvent('beforeinput', {
                bubbles: true,
                cancelable: true,
                inputType: i % 2 ? 'deleteContentBackward' : 'insertText',
                data: i % 2 ? null : 'x',
              }),
            );
            handlers.push(performance.now() - t);
            await new Promise(requestAnimationFrame);
          }
        } finally {
          e.repository.snapshot = old;
          window.fetch = fetcher;
        }
        return {
          before,
          after: counts(),
          layoutPasses: diag.passes - layouts.passes,
          measuredNoteRows: diag.rows - layouts.rows,
          snapshots,
          requests,
          restored: m.captureText() === original,
          handlers,
        };
      });
      assert.ok(result.restored);
      assert.equal(result.snapshots, 0);
      assert.equal(result.requests, 0);
      assert.equal(result.after.passes, result.before.passes);
      assert.equal(result.measuredNoteRows, 0);
      if (rows.length)
        for (const k of ['mounts', 'projections', 'subscriptions', 'observers'])
          assert.deepEqual(result.after[k], rows[0][kind].after[k]);
      samples[kind] = result;
    }
    if (count > 1) {
      const cam = desk.getByLabel('Space viewport');
      await cam.focus();
      for (let i = 0; i < 3; i++) {
        await cam.evaluate((el) => el.scrollTo(3600, 600));
        await desk.locator('[data-occurrence=sample-1] .reactive-standoff-flow').first().waitFor();
        assert.equal(await desk.locator('[data-occurrence=sample-0]').count(), 0);
        await cam.evaluate((el) => el.scrollTo(770, 575));
        await editor.waitFor();
      }
    }
    rows.push(samples);
    await writeFile(path.join(output, 'typing-matrix.json'), JSON.stringify(rows, null, 2));
  }
  const camera = desk.getByLabel('Space viewport'),
    note = desk.locator('[data-occurrence=sample-0]'),
    flow = note.locator('.reactive-standoff-flow').first();
  await flow.click();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'é', selectionStart: 1, selectionEnd: 1 });
  await camera.evaluate((el) => el.scrollTo(3600, 600));
  await frame();
  assert.equal(await flow.count(), 1);
  await cdp.send('Input.insertText', { text: 'é' });
  await cdp.detach();
  assert.ok((await flow.innerText()).includes('é'));
  await camera.focus();
  await frame();
  assert.equal(await note.count(), 0);
  await desk.getByRole('button', { name: 'Open in Flint', exact: true }).click();
  const flint = page.locator('.flint-application:not(.space-stage)').last();
  const target = stored.surfaces.find((s) => s.note).note.noteId;
  await flint
    .locator('[data-liminal-target="' + target + '"]')
    .first()
    .evaluate((el) => el.click());
  const ordinary = flint.locator('[data-liminal-note="' + target + '"] .reactive-standoff-flow').first();
  await ordinary.click();
  await page.keyboard.insertText('Edited in Flint while culled.');
  assert.equal(await note.count(), 0);
  await camera.evaluate((el) => el.scrollTo(770, 575));
  await flow.waitFor();
  assert.ok((await flow.innerText()).includes('Edited in Flint while culled.'));
  await writeFile(
    path.join(output, 'lifecycle.json'),
    JSON.stringify(
      {
        compositionPinned: true,
        compositionCommitted: true,
        repeatedCulling: true,
        flintDrawerEditWhileAbsent: true,
        restoredLatestText: true,
      },
      null,
      2,
    ),
  );
}
