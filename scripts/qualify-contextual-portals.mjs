// Real block menus, system clipboard, retained editor mounts and native files.
import assert from 'node:assert/strict';
import { readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';

export async function qualify({ evaluate, wait, send, sessionId, artifacts, storage }) {
  const act = (body) => evaluate('(async()=>{' + body + '})()');
  const shot = async (name) =>
    writeFile(
      path.join(artifacts, name + '.png'),
      Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, sessionId)).data, 'base64'),
    );
  await send('Browser.grantPermissions', {
    origin: await evaluate('location.origin'),
    permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
  });
  await act(`const {documentApplicationPorts}=await import('/src/application/document-application-ports.ts');
   const p=window.proof,port=documentApplicationPorts(p.editor).ports()[0];p.app=port.application;p.appPort=port;p.owner=p.app.activeDocumentId();
   p.live=(id,blockId)=>{
    const s=p.editor.documentSessions.sessions().find(s=>s.host.port?.kind==='flint-tab' && s.host.activity().visible && (s.projection.node(s.rootKey).payload.metadata?.documentId??s.projection.node(s.rootKey).payload.id)===id);
    const n=s&&Object.values(s.projection.state.nodes).find(n=>n.payload.id===blockId);return n&&p.editor.mounts.get(n.key);};
   p.openMenu=mount=>{if(!mount)throw Error('Missing paragraph mount');mount.focus();const e=mount.focusElement,r=e.getBoundingClientRect();e.dispatchEvent(new MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true,clientX:r.left+35,clientY:Math.max(80,r.top+12)}));};
   p.menu=name=>{const b=[...document.querySelectorAll('[role=menuitem]')].find(b=>b.textContent.trim()===name);if(!b)throw Error('Missing '+name+' '+document.querySelector('[role=menu]')?.innerText);b.click();};
   p.lib=()=>p.editor.repository.findDocumentResource(p.owner).payload.metadata?.flintPortals;
   p.closeSource=()=>{const tab=p.appPort.documentTabs().find(t=>t.documentId==='support');if(!tab)throw Error('Missing ordinary source tab');p.appPort.closeTab(tab.key);};
   p.openMenu(p.mount);`);
  if(process.env.PORTAL_PHASE_2==='1')return (await import('./qualify-bounded-portals.mjs')).qualifyBounded({act,evaluate,wait,shot,storage,artifacts,send,sessionId});
  if (process.env.CONTEXTUAL_PORTALS === '0') {
    await wait("document.querySelector('[role=menuitem]')");
    assert.equal(
      await evaluate(
        "[...document.querySelectorAll('[role=menuitem]')].some(b=>b.textContent.includes('Portal'))",
      ),
      false,
    );
    assert.ok(await evaluate("!!document.querySelector('.portal-launch')"));
    return;
  }
  await wait(
    "[...document.querySelectorAll('[role=menuitem]')].some(b=>b.textContent==='Create Portal from Block')",
  );
  await shot('create-from-block');
  const original = await evaluate('proof.mount.captureText()');
  const creation = await act(`proof.rev=proof.editor.repository.state.revision;
    const start=performance.now();proof.menu('Create Portal from Block');const dispatchMs=performance.now()-start;
    await new Promise(r=>requestAnimationFrame(r));return {dispatchMs,frameMs:performance.now()-start};`);
  await wait("proof.root.querySelector('.portal-body .reactive-standoff-flow')");
  const first = await evaluate('({lib:proof.lib(),delta:proof.editor.repository.state.revision-proof.rev})');
  assert.equal(first.delta, 1);
  assert.equal(first.lib.clusters.length, 1);
  assert.ok(original.includes(first.lib.definitions[0].title));
  assert.equal(first.lib.clusters[0].members.length, 1);
  await act(
    `proof.editor.repository.undo();if(proof.lib()?.clusters.length || proof.root.querySelector('.flint-portal'))throw Error('Creation undo retained working cluster');proof.editor.repository.redo();`,
  );
  await wait("proof.root.querySelector('.portal-body .reactive-standoff-flow')");
  assert.equal(await evaluate('proof.mount.captureText()'), original);
  await shot('working-cluster');
  await act(`const original=window.prompt,click=(root,text)=>[...root.querySelectorAll('button')].find(b=>b.textContent.trim()===text).click();
    try{
      const p=proof.root.querySelector('.flint-portal');p.querySelector('[aria-label="Portal actions"]').click();
      window.prompt=()=> 'Manuscript opening';click(p,'Rename Portal');p.querySelector('[aria-label="Portal actions"]').click();
      proof.root.querySelector('.portal-launch').click();window.prompt=()=> 'Working correspondence';click(proof.root,'Rename cluster');
      click(proof.root,'Show cluster');
    }finally{window.prompt=original;}
    if(proof.lib().definitions[0].title!=='Manuscript opening'||proof.lib().clusters[0].name!=='Working correspondence')throw Error('Rename failed');`);
  await act(`proof.openMenu(proof.mount);proof.menu('Create Portal from Block');`);
  await wait("proof.root.querySelectorAll('.portal-body').length===2");
  assert.equal(await evaluate('proof.lib().clusters.length'), 1);
  await act(`proof.editor.repository.undo();
   const bank=Object.values(proof.session.projection.state.nodes).find(n=>n.viewType==='workspace-object-bank-block');
   proof.editor.commands.insert({id:'support',type:'document-block',metadata:{documentId:'support',title:'Florentine bibliography'},children:[{id:'citation',type:'standoff-editor-block',text:'Archivio Buonarroti. Carteggi e documenti, Firenze.'}]},{kind:'at',parentKey:bank.key,index:0});
   const doc=proof.editor.repository.findDocumentResource('support');
   proof.editor.commands.setPayloadField([...proof.editor.repository.ownedPlacementKeys(doc.key)][0],'metadata',{...doc.payload.metadata,title:'Florentine bibliography'},'Name source');
   await proof.native.save('support',{folder:'benchmark',filename:'sources.ink'});
   proof.app.openDocument('support');`);
  await wait("proof.live('support','citation')");
  await act(`proof.openMenu(proof.live('support','citation'));proof.menu('Copy as Portal');`);
  await wait("proof.root.querySelector('.portal-notice')?.textContent.includes('copied')");
  const ref = await evaluate('navigator.clipboard.readText()');
  assert.equal(
    JSON.parse(decodeURIComponent(ref.slice('mutable-portal:'.length))).target.documentId,
    'support',
  );
  await act(`proof.app.openDocument(proof.owner);`);
  await wait("proof.live(proof.owner,proof.text.payload.id) && proof.root.querySelector('.portal-body')");
  // Ordinary paste stays on Flint's text clipboard path. Undo restores that edit.
  const ordinary = await act(`const m=proof.live(proof.owner,proof.text.payload.id),prior=m.captureText();
    m.focus();m.restoreInlineSelection({anchor:0,head:0});
    const data=new DataTransfer();data.setData('text/plain',await navigator.clipboard.readText());
    m.focusElement.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    await new Promise(r=>setTimeout(r,30));
    const text=m.captureText(),panels=proof.root.querySelectorAll('.flint-portal').length;
    proof.editor.repository.undo();return {literal:text.startsWith('mutable-portal:'),panels,restored:m.captureText()===prior};`);
  assert.deepEqual(ordinary, { literal: true, panels: 1, restored: true });
  if (process.env.PORTAL_LIFECYCLE_PROOF==='1') {
    const result=await act(`const p=proof,e=p.editor,win=p.appPort.windowId(),tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const session=e.documentSessions.sessions().find(s=>!s.host.port && s.sourceDocumentId===p.owner);
      const key=session.rootKey;
      e.windowManager.lifecycle.minimize(win);await tick();
      if(e.mounts.get(key) || session.element.querySelector('.reactive-standoff-flow'))throw Error('Hidden Portal retained editor');
      e.commands.replaceInlineRange(key,0,0,'Ω');
      const definitions=p.lib().definitions.length;
      e.windowManager.lifecycle.reveal(win);await tick();
      if(!e.mounts.get(key)?.captureText().startsWith('Ω') || p.lib().definitions.length!==definitions)throw Error('Portal failed to restore current source');
      e.commands.replaceInlineRange(key,0,1,'');
      return {hiddenMounts:0,sameSession:session.current(),definitions};`);
    await writeFile(path.join(artifacts,'portal-lifecycle.json'),JSON.stringify(result));
  }
  // A late clipboard permission result belongs to the old destination occurrence.
  await act(`const clipboard=navigator.clipboard,read=clipboard.read.bind(clipboard);
    clipboard.read=async()=>{await new Promise(r=>proof.finishRead=r);return read();};
    proof.openMenu(proof.live(proof.owner,proof.text.payload.id));proof.menu('Paste Portal');
    if(!proof.finishRead)throw Error('Clipboard delay was bypassed');
    proof.app.openDocument('support');clipboard.read=read;proof.finishRead();
    await new Promise(r=>setTimeout(r,50));proof.app.openDocument(proof.owner);`);
  await wait("proof.live(proof.owner,proof.text.payload.id) && proof.root.querySelector('.portal-body')");
  assert.equal(await evaluate('proof.lib().definitions.length'), 1);
  await act(`proof.openMenu(proof.live(proof.owner,proof.text.payload.id));proof.menu('Paste Portal');`);
  await wait("proof.root.querySelector('[data-portal-source=support] .reactive-standoff-flow')");
  await act(`proof.cross=()=>{const el=proof.root.querySelector('[data-portal-source=support] .reactive-standoff-flow');const s=el&&proof.editor.documentSessions.forElement(el);return s&&proof.editor.mounts.get(s.rootKey);};
   proof.cross().focus();proof.cross().restoreInlineSelection({anchor:0,head:0});`);
  await send('Input.imeSetComposition', { text: 'é', selectionStart: 1, selectionEnd: 1 }, sessionId);
  await act('proof.closeSource();');
  await send('Input.insertText', { text: 'é' }, sessionId);
  await wait("proof.cross()?.captureText().includes('é')");
  await act(`if(proof.appPort.documentTabs().some(t=>t.documentId==='support'))proof.closeSource();`);
  await wait("!proof.appPort.documentTabs().some(t=>t.documentId==='support')");
  assert.ok(await evaluate("proof.native.isDirty('support')"));
  const cross =
    await act(`const s=proof.editor.documentSessions.sessions().filter(s=>s.host.port?.kind==='flint-tab' && s.projection.node(s.rootKey).payload.id==='support');
   if(s.length)throw Error('Hidden ordinary source projection remains');proof.cross().focus();proof.cross().restoreInlineSelection({anchor:0,head:0});return proof.cross().captureText();`);
  await send('Input.insertText', { text: 'Verified. ' }, sessionId);
  const edited = 'Verified. ' + cross;
  assert.equal(await evaluate('proof.cross().captureText()'), edited);
  await shot('closed-source');
  await act(
    `const p=proof.root.querySelector('[data-portal-source=support]').closest('article');p.querySelector('[aria-label="Portal actions"]').click();[...p.querySelectorAll('button')].find(b=>b.textContent==='Save Source').click();`,
  );
  await wait("!proof.native.isDirty('support')");
  assert.ok((await readFile(path.join(storage.folder, 'sources.ink'), 'utf8')).includes('Verified.'));
  await act(`await proof.app.files.save();proof.app.openDocument('support');`);
  await wait("proof.live('support','citation')");
  assert.equal(await evaluate("proof.live('support','citation').captureText()"), edited);
  await act(`proof.app.openDocument(proof.owner);proof.closeSource();`);
  await wait('proof.cross()');
  const cycle = await act(`const before=proof.editor.documentSessions.size;
    const b=()=>proof.root.querySelector('[data-portal-source=support]')?.closest('article')??[...proof.root.querySelectorAll('.flint-portal')].at(-1);
    for(let i=0;i<4;i++){b().querySelector('[aria-label="Collapse Portal"]').click();if(proof.editor.documentSessions.size!==before-1)throw Error('Leak');b().querySelector('[aria-label="Expand Portal"]').click();}
    proof.cross().focus();proof.cross().restoreInlineSelection({anchor:0,head:0});return before;`);
  await send('Input.insertText', { text: 'Dirty. ' }, sessionId);
  await act(
    `proof.root.querySelector('[data-portal-source=support]').closest('article').querySelector('[aria-label="Close Portal"]').click();`,
  );
  const finalDirty = await act(`const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);
   return {protected:e.defaultPrevented,dirty:proof.native.isDirty('support'),released:proof.editor.documentSessions.size===${cycle}-1};`);
  assert.deepEqual(finalDirty, { protected: true, dirty: true, released: true });
  await act(`proof.app.openDocument('support');`);
  await wait("proof.live('support','citation')");
  assert.ok((await evaluate("proof.live('support','citation').captureText()")).startsWith('Dirty.'));
  await act(`await proof.app.files.save();const listing=(await (await fetch('/api/native/vault/discover',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({vault:'benchmark'})})).json()).Data;
 const s=listing.documents.find(d=>d.resourceId==='support');const result=await proof.native.relocateVault({operationId:crypto.randomUUID(),vault:'benchmark',kind:'pair',source:'benchmark/sources.ink',destination:'benchmark/renamed.ink',baselines:[{resourceId:s.resourceId,baseline:s.baseline}]});if(result.phase!=='relocated')throw Error(JSON.stringify(result));`);
  const coldUrl = await evaluate("location.origin+'/__portal-cold'");
  const coldOpen = async () => {
    await evaluate('proof.dispose();proof.session.dispose()');
    await send('Page.navigate', { url: coldUrl }, sessionId);
    await wait(
      "window.cold && document.querySelector('.portal-launch') && document.querySelector('.flint-tree-document')",
    );
    await act(
      `document.querySelector('.portal-launch').click();const sel=document.querySelector('[aria-label="Portal cluster"]');sel.value=sel.options[1].value;sel.dispatchEvent(new Event('change',{bubbles:true}));[...document.querySelectorAll('button')].find(b=>b.textContent==='Show cluster').click();`,
    );
  };
  await coldOpen();
  await wait("document.querySelector('[data-portal-source=support] .reactive-standoff-flow')");
  assert.equal(await evaluate("cold.native.location('support').filename"), 'renamed.ink');
  assert.equal(
    await evaluate(
      "cold.editor.documentSessions.sessions().filter(s=>s.host.port?.kind==='flint-tab').length",
    ),
    1,
  );
  await rename(path.join(storage.folder, 'renamed.ink'), path.join(storage.folder, 'offline.bin'));
  await coldOpen();
  await wait(
    "document.querySelector('[data-portal-source=support]')?.innerText.includes('unavailable') && document.querySelector('.portal-notice')?.textContent.includes('Source Document missing')",
  );
  await writeFile(
    path.join(artifacts, 'acceptance.json'),
    JSON.stringify(
      {
        creationRevisionDelta: first.delta,
        creation,
        ordinaryPaste: ordinary,
        stalePasteCancelled: true,
        renamedTitleAndCluster:true,
        title: first.lib.definitions[0].title,
        clipboard: JSON.parse(decodeURIComponent(ref.slice(15))),
        undoRedo: true,
        separateSourceSave: 'sources.ink',
        finalDirty,
        imeCommit: true,
        coldRenamedSource: 'renamed.ink',
        coldOrdinaryTabs: 1,
        missingPlaceholder: true,
      },
      null,
      2,
    ),
  );
}
