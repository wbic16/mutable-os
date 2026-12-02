import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function qualifyBounded({ act, evaluate, wait, shot, storage, artifacts, send, sessionId }) {
  await act(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    const p=proof,bank=Object.values(p.session.projection.state.nodes).find(n=>n.viewType==='workspace-object-bank-block');
    p.editor.commands.insert({id:'support',type:'document-block',metadata:{documentId:'support',title:'Source notes'},children:
      [{id:'first',type:'standoff-editor-block',text:'The letter arrived in 1506. The letter arrived in 1506.'},
       {id:'second',type:'standoff-editor-block',text:'A second witness records a different year.'},
       {id:'third',type:'standoff-editor-block',text:'Outside the section.'}]},{kind:'at',parentKey:bank.key,index:0});
    await p.native.save('support',{folder:'benchmark',filename:'sources.ink'});p.app.openDocument('support');`);
  await wait("proof.live('support','first')");
  await act(`const p=proof,m=p.live('support','first');p.openSelection=(action,start,end)=>{
    m.focus();m.restoreInlineSelection({anchor:start,head:end});
    const el=m.focusElement,r=el.getBoundingClientRect();el.dispatchEvent(new MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true,clientX:r.left+20,clientY:r.top+8}));
    p.menu(action);
  };p.openSelection('Create Portal from Selection',22,26);`);
  await wait("document.querySelector('.bounded-portal')");
  const text = () => evaluate("document.querySelector('.bounded-portal')?.innerText.trim()");
  assert.equal(await text(), '1506');
  await shot('passage-created');
  await act(`const p=proof,e=p.editor,m=p.live('support','first');
    p.sourceKey=Object.values(e.documentSessions.forElement(m.root).projection.state.nodes).find(n=>n.payload.id==='first').key;
    e.commands.replaceInlineRange(p.sourceKey,25,26,'7');`);
  await wait("document.querySelector('.bounded-portal')?.innerText.trim()==='1507'");
  await act("proof.editor.commands.replaceInlineRange(proof.sourceKey,0,0,'New: ');");
  assert.equal(await text(), '1507');
  await act("proof.openSelection('Copy Selection as Portal',27,31);");
  await wait("document.querySelector('.portal-notice')?.textContent.includes('copied')");
  const link = await evaluate('navigator.clipboard.readText()'),
    ref = JSON.parse(decodeURIComponent(link.slice(15)));
  assert.equal(ref.schemaVersion, 2);
  assert.equal(ref.target.scope.kind, 'passage');
  await act('await proof.app.files.save();proof.app.openDocument(proof.owner);');
  await wait('proof.live(proof.owner,proof.text.payload.id)');
  await act("proof.openMenu(proof.live(proof.owner,proof.text.payload.id));proof.menu('Paste Portal');");
  await wait("document.querySelector('[data-portal-source=support] .bounded-portal')");
  assert.equal(await text(), '1507');
  assert.equal(
    await evaluate(
      "document.querySelector('.bounded-portal').querySelectorAll('[contenteditable],textarea,input').length",
    ),
    0,
  );
  const guarded =
    await act(`const node=document.querySelector('.bounded-portal'),e=proof.editor,before=e.repository.state.revision;node.focus();
    const event=new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:'x'});node.dispatchEvent(event);
    const paste=new ClipboardEvent('paste',{bubbles:true,cancelable:true});node.dispatchEvent(paste);
    return before===e.repository.state.revision && event.defaultPrevented && paste.defaultPrevented;`);
  assert.ok(guarded);
  await shot('passage-pasted');
  const openInSource = async (label) => {
    await act(`const card=[...document.querySelectorAll('.flint-portal')].find(card=>card.querySelector('.bounded-portal')?.innerText.includes(${JSON.stringify(label)}));
      const menu=card.querySelector('[aria-label="Portal actions"]');if(menu.getAttribute('aria-expanded')!=='true')menu.click();
      [...card.querySelectorAll('button')].find(b=>b.textContent.trim()==='Open in Source').click();`);
  };
  await act('await proof.app.files.save();');
  await openInSource('1507');
  await wait(
    "proof.live('support','first')?.captureInlineSelection()?.anchor===27 && proof.live('support','first')?.captureInlineSelection()?.head===31",
  );
  await wait("proof.live('support','first')");
  await act(`const p=proof,e=p.editor,s=e.documentSessions.forElement(p.live('support','first').root);
    const byId=id=>Object.values(s.projection.state.nodes).find(n=>n.payload.id===id);
    const a=byId('first'),b=byId('second');
    p.live('support','first').focus();
    e.blockSelection.select(a.key);e.blockSelection.select(b.key,'range');
    const el=p.live('support','first').focusElement,r=el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true,clientX:r.left+20,clientY:r.top+8}));p.menu('Create Section Portal');`);
  await wait(
    "Array.from(document.querySelectorAll('.bounded-portal')).some(el=>el.innerText.includes('second witness'))",
  );
  assert.ok(
    !(
      await evaluate("Array.from(document.querySelectorAll('.bounded-portal')).map(e=>e.innerText).join(' ')")
    ).includes('Outside the section'),
  );
  await shot('sibling-section');
  await openInSource('second witness');
  await wait(
    "proof.live('support','first')?.captureInlineSelection()?.anchor===0 && proof.live('support','first')?.captureInlineSelection()?.head===60",
  );
  await act(`const p=proof,e=p.editor,session=e.documentSessions.forElement(p.live('support','second').root);
    const second=Object.values(session.projection.state.nodes).find(n=>n.payload.id==='second');
    e.commands.insert({id:'extra-witness',type:'standoff-editor-block',text:'An intervening witness.'},{kind:'before',anchorKey:second.key});`);
  await wait(
    "Array.from(document.querySelectorAll('.bounded-portal')).some(el=>el.innerText.includes('An intervening witness.'))",
  );
  await act('proof.editor.repository.undo();');
  await wait(
    "!Array.from(document.querySelectorAll('.bounded-portal')).some(el=>el.innerText.includes('An intervening witness.'))",
  );
  await act(`const p=proof,e=p.editor,s=e.documentSessions.forElement(p.live('support','first').root),n=Object.values(s.projection.state.nodes).find(n=>n.payload.id==='first');
    e.commands.replaceInlineRange(n.key,27,31,'');`);
  await wait("document.querySelector('.portal-body')?.innerText.includes('unavailable')");
  await act('proof.editor.repository.undo();');
  await wait("document.querySelector('.bounded-portal')?.innerText.trim()==='1507'");
  const command = async (body) => {
    await act(
      `const p=proof,e=p.editor,s=e.documentSessions.forElement(p.live('support','first').root);
      const byId=id=>Object.values(s.projection.state.nodes).find(n=>n.payload.id===id);` + body,
    );
  };
  for (const edit of [
    "e.commands.remove(byId('second').key);",
    "e.commands.move(byId('second').key,{kind:'before',anchorKey:byId('first').key});",
  ]) {
    await command(edit);
    await wait(
      "Array.from(document.querySelectorAll('.portal-body')).some(el=>el.innerText.includes('unavailable'))",
    );
    await act('proof.editor.repository.undo();');
    await wait(
      "Array.from(document.querySelectorAll('.bounded-portal')).some(el=>el.innerText.includes('second witness'))",
    );
  }
  await command("e.commands.splitStandoff(byId('first').key,7);");
  await wait("document.querySelector('.bounded-portal')?.innerText.trim()==='1507'");
  await act('proof.editor.repository.undo();');
  await command("e.commands.splitStandoff(byId('first').key,29);");
  await wait("document.querySelector('.portal-body')?.innerText.includes('unavailable')");
  await act('proof.editor.repository.undo();');
  await wait("document.querySelector('.bounded-portal')?.innerText.trim()==='1507'");
  const permissionChecks = await act(`const e=proof.editor;
    const s=e.documentSessions.forElement(proof.live('support','first').root);
    const row=Object.values(s.projection.state.nodes).find(n=>n.payload.id==='first');
    const root=s.projection.node(s.rootKey);
    const {portalBlockChoices}=await import('/src/features/portals/model.ts');
    const {createBoundedTarget}=await import('/src/features/portals/bounded.ts');
    const rows=portalBlockChoices(e.repository.readState(),root.contentKey),target={documentId:'support',blockId:'first'};
    const anchor=(a,b,write)=>createBoundedTarget(e,rows,target,[e.textRanges.snapshot(row.key,a,b)],write);
    const existing=anchor(27,31,false);let denied=false,partial=false;
    try { anchor(0,3,false); } catch(error) {denied=String(error).includes('read-only');}
    const end=row.inlineContent.length;
    e.commands.replaceInlineRange(row.key,end,end,'👩‍🔬');
    try {anchor(end,end+1,true);} catch(error) {partial=String(error).includes('grapheme');}
    const emoji=anchor(end,end+3,true);
    e.repository.undo();e.repository.undo();
    return {denied,existing:existing.scope.kind==='passage',partial,emoji:emoji.scope.excerpt};`);
  assert.deepEqual(permissionChecks, { denied: true, existing: true, partial: true, emoji: '👩‍🔬' });
  await command(`const root=s.projection.node(s.rootKey);
    const definitions={...root.payload.linkedAnnotations};
    delete definitions[${JSON.stringify(ref.target.scope.anchorId)}];
    e.commands.setPayloadField(root.key,'linkedAnnotations',definitions);`);
  await wait("document.querySelector('.portal-body')?.innerText.includes('unavailable')");
  await act('proof.editor.repository.undo();');
  await wait("document.querySelector('.bounded-portal')?.innerText.trim()==='1507'");
  await act(`await proof.app.files.save();const listing=(await (await fetch('/api/native/vault/discover',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({vault:'benchmark'})})).json()).Data.documents.find(s=>s.resourceId==='support');
    const result=await proof.native.relocateVault({operationId:crypto.randomUUID(),vault:'benchmark',kind:'pair',source:'benchmark/sources.ink',destination:'benchmark/renamed.ink',baselines:[{resourceId:'support',baseline:listing.baseline}]});if(result.phase!=='relocated')throw Error(JSON.stringify(result));`);
  const url = await evaluate("location.origin+'/__portal-cold'");
  await act('proof.dispose();proof.session.dispose();');
  await send('Page.navigate', { url }, sessionId);
  await wait(
    "window.cold && document.querySelector('.portal-launch') && document.querySelector('.flint-tree-document')",
  );
  await act(
    `document.querySelector('.portal-launch').click();const sel=document.querySelector('[aria-label="Portal cluster"]');sel.value=sel.options[1].value;sel.dispatchEvent(new Event('change',{bubbles:true}));[...document.querySelectorAll('button')].find(b=>b.textContent==='Show cluster').click();`,
  );
  await wait("document.querySelector('.bounded-portal')?.innerText.trim()==='1507'");
  assert.equal(await evaluate("cold.native.location('support').filename"), 'renamed.ink');
  assert.equal(
    await evaluate(
      "cold.editor.documentSessions.sessions().filter(s=>s.host.port?.kind==='flint-tab').length",
    ),
    1,
  );
  await shot('cold-relocated-passage');
  assert.ok(
    (await readFile(path.join(storage.folder, 'renamed.ink'), 'utf8')).includes(ref.target.scope.anchorId),
  );
  await writeFile(
    path.join(artifacts, 'bounded.json'),
    JSON.stringify(
      {
        liveCorrection: '1507',
        duplicateQuote: true,
        precedingInsertion: true,
        portableVersion: 2,
        readOnly: true,
        section: true,
        passageSourceSelection: [27, 31],
        sectionSourceSelection: true,
        intactAnchorAfterSplit: true,
        sectionBoundaryDeletion: true,
        reversedSiblings: true,
        splitRecovery: true,
        passiveCommandGuard: guarded,
        coldRenamed: true,
        definitionRemovalUndo: true,
        sourcePermissionsAndGraphemes: permissionChecks,
      },
      null,
      2,
    ),
  );
}
