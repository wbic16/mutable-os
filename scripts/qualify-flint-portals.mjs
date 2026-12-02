// Optional ordinary-Flint qualification in the existing real-input benchmark.
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import express from 'express';

export async function portalStorageFixture(profile) {
  const root=path.join(profile,'portal-store'),folder=path.join(root,'benchmark');
  await mkdir(folder,{recursive:true});
  const api=express();
  const moduleSource=`
    import {WorkspaceSession} from '/src/application/workspace-session.ts';
    import {WorkspacePresentationView} from '/src/application/workspace-presentation-view.tsx';
    import {materializeLocalWorkspace} from '/src/reactive-editor/workspace-manifest.ts';
    import {nativeDocumentSession} from '/src/persistence/native-session.ts';
    import {render} from 'solid-js/web';import {createComponent} from 'solid-js';
    import '/src/index.css';import '/src/demo/workspace-demo.css';
    const session=new WorkspaceSession(materializeLocalWorkspace({type:'workspace-block',children:[{type:'workspace-object-bank-block',children:[]}]}),{features:{compactCanonicalText:true,nativeKnowledge:false,sqliteKnowledge:false}});
    const editor=session.editor,native=nativeDocumentSession(editor);
    const id=await native.open({folder:'benchmark',filename:'letter.ink'});
    editor.commandRegistry.execute('flint.open',{targetKey:session.projection.state.rootKey,args:{documentId:id}});
    const dispose=render(()=>createComponent(WorkspacePresentationView,{session}),document.querySelector('main'));editor.installGateway(document);
    window.cold={editor,native};window.proof={session,dispose};
  `;
  return {folder,plugin:{name:'flint-portal-store',resolveId:id=>id==='/__portal-cold.js'?'\0portal-cold':undefined,
    load:id=>id==='\0portal-cold'?moduleSource:undefined,
    configureServer(server){server.middlewares.use('/api/native',api);server.middlewares.use(async(req,res,next)=>{
      if(req.url!=='/__portal-cold')return next();
      res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml(req.url,'<html><body><main class="workspace-demo workspace-demo--canonical"></main><script type="module" src="/__portal-cold.js"></script></body></html>'));
    });}},
    async connect(server){const {createNativeDocumentStore}=await server.ssrLoadModule('/server/native-document-store.mjs');
      api.use(createNativeDocumentStore({root,defaultVault:'benchmark',nativeDiscoveryWorker:false,establishVault:async()=>({vault:'benchmark'})}).router);}
  };
}


export async function preparePortals({evaluate,wait}) {
  await evaluate(`(()=>{
    const launch=document.querySelector('.portal-launch'), box=launch.getBoundingClientRect();
    if(!launch.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)))throw Error('Portal launcher obscured');
    const label=(name,root=proof.root)=>[...root.querySelectorAll('[aria-label]')].find(el=>el.getAttribute('aria-label')===name);
    const click=(text,root=proof.root)=>{const btn=[...root.querySelectorAll('button')].find(b=>b.textContent.trim()===text&&!b.disabled);if(!btn)throw Error('Button unavailable '+text+' '+root.innerText.slice(-500));btn.click();};
    const field=(name, value)=>{const el=label(name);if(!el)throw Error('Missing '+name);el.value=value;el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));};
    proof.portalUI={label,click,field}; click('Portals');field('New cluster name','Historical sources');click('Create cluster');
    const sel=label('Portal source block');if(!sel)throw Error('No block picker');field('Portal source block',proof.text.placementKey);
    field('Portal title','Letter in context');click('Add Portal');
  })()`);
  await wait("proof.root.querySelector('.flint-portal .reactive-standoff-flow')");
  await evaluate('proof.mount.focus();proof.mount.restoreInlineSelection({anchor:100,head:100})');
}

export async function qualifyPortals({evaluate,wait,send,sessionId,artifacts,storage}) {
  const act = body=>evaluate('(async()=>{const {click,label,field}=proof.portalUI;'+body+'})()');
  const saved={};
  const screenshot=async name=>{
    const {data}=await send('Page.captureScreenshot',{format:'png'},sessionId);
    await writeFile(path.join(artifacts,name+'.png'),Buffer.from(data,'base64'));
  };
  const getText = () => evaluate('proof.mount.captureText()');
  const original=await getText();
  await act(`proof.first=proof.root.querySelector('.portal-body');
    proof.portalSession=()=>proof.editor.documentSessions.forElement(proof.root.querySelector('.portal-body .reactive-standoff-flow'));
    proof.portalMount=()=>proof.editor.mounts.get(proof.portalSession().rootKey);
    proof.portalMount().focus();proof.portalMount().restoreInlineSelection({anchor:0,head:0});`);
  await send('Input.insertText',{text:'Q'},sessionId);
  assert.equal(await getText(),'Q'+original);
  const key=async(k,mods=0)=>{await send('Input.dispatchKeyEvent',{type:'keyDown',key:k,code:'Key'+k.toUpperCase(),modifiers:mods},sessionId);await send('Input.dispatchKeyEvent',{type:'keyUp',key:k,code:'Key'+k.toUpperCase(),modifiers:mods},sessionId);};
  await key('z',4);assert.equal(await getText(),original);
  await key('Z',12);assert.equal(await getText(),'Q'+original);
  await act(`proof.portalMount().focus();proof.portalMount().restoreInlineSelection({anchor:0,head:0});
    const rev=proof.editor.repository.state.revision;
    proof.portalMount().focusElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    if(rev!==proof.editor.repository.state.revision)throw Error('Split escaped the whole-block Portal');`);
  await send('Input.imeSetComposition',{text:'é',selectionStart:1,selectionEnd:1},sessionId);
  await act(`label('Close Portal').click();if(!proof.root.querySelector('.portal-body'))throw Error('Composing Portal closed');`);
  await send('Input.insertText',{text:'é'},sessionId);
  assert.ok((await getText()).startsWith('éQ'));
  await act(`label('Dismiss Portal notice')?.click();
    const {documentApplicationPorts}=await import('/src/application/document-application-ports.ts');
    const port=documentApplicationPorts(proof.editor).ports().find(p=>p.applicationId==='flint');
    proof.portalApp=port.application;proof.portalOwner=port.application.activeDocumentId();
    const bank=Object.values(proof.session.projection.state.nodes).find(n=>n.viewType==='workspace-object-bank-block');
    proof.editor.commands.insert({id:'source-root',type:'document-block',metadata:{documentId:'supporting-source',title:'Florentine bibliography'},children:[
      {id:'bibliographical-record',type:'standoff-editor-block',text:'Archivio Buonarroti. Carteggi e documenti, Firenze.'},
      {id:'source-replacement',type:'standoff-editor-block',text:'Michelangelo, correspondence. Supporting edition.'}
    ]},{kind:'at',parentKey:bank.key,index:0});
    // Refresh the host's Document catalogue through a canonical metadata command.
    const b=proof.editor.repository.findDocumentResource('supporting-source');
    const pk=[...proof.editor.repository.ownedPlacementKeys(b.key)][0];
    proof.editor.commands.setPayloadField(pk,'metadata',{...b.payload.metadata,title:'Bibliography'},'Title source');
    await proof.native.save('supporting-source',{folder:'benchmark',filename:'sources.ink'});
    proof.savedFiles=[];const originalFetch=window.fetch;
    window.fetch=(url,opt)=>{if(String(url)==='/api/native/save')proof.savedFiles.push(JSON.parse(opt.body));return originalFetch(url,opt);};
    click('Portals');field('Portal source Document','supporting-source');field('Portal title','Bibliographical reference');click('Add Portal');`);
  await wait("proof.root.querySelectorAll('.flint-portal .reactive-standoff-flow').length===2");
  await act(`const body=proof.root.querySelector('[data-portal-source="supporting-source"]');const session=proof.editor.documentSessions.forElement(body.querySelector('.reactive-standoff-flow'));
    if(session.sourceDocumentId!=='supporting-source')throw Error('Child-rooted Save binding incorrect');proof.cross=proof.editor.mounts.get(session.rootKey);proof.cross.focus();proof.cross.restoreInlineSelection({anchor:0,head:0});`);
  await send('Input.insertText',{text:'F.'},sessionId);
  await key('s',4);await wait("proof.savedFiles.length===1 && !proof.native.isDirty('supporting-source')");
  const request=await evaluate('proof.savedFiles[0]');
  assert.equal(request.location.filename,'sources.ink');assert.equal(request.generation.resourceId,'supporting-source');assert.ok(request.generation.native.includes('F.Archivio'));
  const drag=await act(`proof.portalApp.renameDocument('supporting-source','Firenze · Bibliography');
    const p=proof.root.querySelector('[data-portal-source="supporting-source"]').closest('article'),handle=label('Move Portal',p),rect=handle.getBoundingClientRect();
    const x=rect.x+rect.width/2,y=rect.y+rect.height/2,hit=document.elementFromPoint(x,y);
    if(!handle.contains(hit))throw Error('Move handle obscured '+hit?.outerHTML.slice(0,220)+' '+JSON.stringify(rect));
    proof.moveEvidence=[];
    proof.stopMoveEvidence=proof.editor.repository.subscribeChanges(change=>proof.moveEvidence.push(!!change.structural?.portalMetadataOwner));
    return {x,y,revision:proof.editor.repository.state.revision};`);
  const press=()=>send('Input.dispatchMouseEvent',{type:'mousePressed',x:drag.x,y:drag.y,button:'left',buttons:1,clickCount:1},sessionId);
  await press();
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:drag.x+30,y:drag.y+20,buttons:1},sessionId);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'},sessionId);
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:drag.x+30,y:drag.y+20,button:'left',clickCount:1},sessionId);
  assert.equal(await evaluate('proof.editor.repository.state.revision'),drag.revision);
  await press();
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:drag.x+430,y:drag.y+70,buttons:1},sessionId);
  assert.equal(await evaluate('proof.editor.repository.state.revision'),drag.revision);
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:drag.x+430,y:drag.y+70,button:'left',clickCount:1},sessionId);
  assert.equal(await evaluate('proof.editor.repository.state.revision'),drag.revision+1);
  assert.deepEqual(await evaluate('proof.stopMoveEvidence();proof.moveEvidence'),[true]);
  await act(`const p=proof.root.querySelector('[data-portal-source="supporting-source"]').closest('article');
    const handle=label('Move Portal',p);handle.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'ArrowRight'}));
    label('Portal actions',p).click();click('Widen',p);label('Portal actions',p).click();`);
  await screenshot('floating-portals');
  await act(`click('Portals');`);
  await screenshot('named-cluster');
  await act(`click('Show cluster');
    await proof.portalApp.files.save();
    const last=proof.savedFiles.at(-1);if(last.generation.resourceId!==proof.portalOwner)throw Error('Wrong arrangement owner');
    const saved=JSON.parse(last.generation.native);
    const lib=saved.document.blocks.find(b=>b.properties.metadata?.flintPortals).properties.metadata.flintPortals;
    if(lib.clusters[0].members.length!==2||lib.clusters[0].members[1].width!==520||lib.clusters[0].members[1].x<=64)throw Error('Arrangement missing from file');
    if(last.generation.native.includes('F.Archivio'))throw Error('Owner copied cross-document text');
    proof.savedLibrary=lib;
    const p=proof.root.querySelector('[data-portal-source="supporting-source"]').closest('article');label('Portal actions',p).click();click('Open in Source',p);`);
  await wait("proof.portalApp.activeDocumentId()==='supporting-source'");
  await act(`proof.portalApp.openDocument(proof.portalOwner);click('Portals');field('Portal cluster',proof.savedLibrary.clusters[0].id);click('Show cluster');`);
  await wait("proof.root.querySelectorAll('.flint-portal .reactive-standoff-flow').length===2");
  saved.sameDocumentText=true;saved.crossDocumentText=true;saved.undoRedo=true;saved.compositionCloseGuard=true;saved.sourceSave=request.location.filename;saved.ownerSave=await evaluate('proof.savedFiles.at(-1).location.filename');
  await act(`const body=proof.root.querySelector('[data-portal-source="supporting-source"]'),s=proof.editor.documentSessions.forElement(body.querySelector('.reactive-standoff-flow'));
    proof.editor.commands.remove(proof.editor.node(s.rootKey).placementKey);`);
  await wait("proof.root.querySelector('[data-portal-source=\"supporting-source\"]').innerText.includes('unavailable')");
  await act(`const body=proof.root.querySelector('[data-portal-source="supporting-source"]');click('Relink',body);field('Portal source Document','supporting-source');click('Apply relink');`);
  await wait("proof.root.querySelector('[data-portal-source=\"supporting-source\"] .reactive-standoff-flow')");
  saved.brokenAndRelinked=true;saved.dragPreviewAndCancelCommits=0;saved.completedDragCommits=1;
  saved.sessionCycles=await act(`const before=proof.editor.documentSessions.size;
    for(let i=0;i<6;i++){label('Collapse Portal').click();if(proof.editor.documentSessions.size!==before-1)throw Error('Portal session retained');label('Expand Portal').click();if(proof.editor.documentSessions.size!==before)throw Error('Portal session leaked');}
    return 6;`);
  const ownerBytes=await readFile(path.join(storage.folder,'letter.ink'),'utf8');
  const sourceBytes=await readFile(path.join(storage.folder,'sources.ink'),'utf8');
  assert.equal(sourceBytes,request.generation.native);assert.equal(ownerBytes,await evaluate('proof.savedFiles[1].generation.native'));
  const href=await act(`const scan=(await (await fetch('/api/native/vault/discover',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({vault:'benchmark'})})).json()).Data;
    const source=scan.documents.find(d=>d.resourceId==='supporting-source');
    const r=await proof.native.relocateVault({operationId:crypto.randomUUID(),vault:'benchmark',kind:'pair',source:'benchmark/sources.ink',destination:'benchmark/renamed.ink',baselines:[{resourceId:source.resourceId,baseline:source.baseline}]});
    if(r.phase!=='relocated')throw Error(JSON.stringify(r));return location.origin+'/__portal-cold';`);
  assert.equal(await readFile(path.join(storage.folder,'renamed.ink'),'utf8'),sourceBytes);
  assert.equal(await readFile(path.join(storage.folder,'letter.ink'),'utf8'),ownerBytes);
  await evaluate('proof.dispose();proof.session.dispose()');
  await send('Page.navigate',{url:href},sessionId);
  await wait("window.cold && document.querySelector('.portal-launch') && document.querySelector('.flint-tree-document')");
  await evaluate(`document.querySelector('.portal-launch').click();const sel=document.querySelector('[aria-label="Portal cluster"]');sel.value=sel.options[1].value;sel.dispatchEvent(new Event('change',{bubbles:true}));[...document.querySelectorAll('button')].find(b=>b.textContent==='Show cluster').click();`);
  await wait("document.querySelectorAll('.flint-portal .reactive-standoff-flow').length===2");
  assert.equal(await evaluate("cold.native.location('supporting-source').filename"),'renamed.ink');
  assert.ok((await evaluate("document.querySelector('[data-portal-source=\"supporting-source\"]').textContent")).includes('F.Archivio'));
  saved.coldReopenAfterFileRename=true;saved.initialDisposition='Native bytes read from two isolated files; reopened in a fresh WorkspaceSession.';
  await writeFile(path.join(artifacts,'portal-qualification.json'),JSON.stringify(saved,null,2));
}
