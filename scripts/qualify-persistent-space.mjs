// Run against an isolated copy of a real letter and the production storage routers.
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,copyFile,mkdir,rm,rename} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {performance} from 'node:perf_hooks';
import express from 'express';
import {createServer} from 'vite';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root=await mkdtemp(path.join(tmpdir(),'mutable-space-'));
const output=process.env.BENCHMARK_OUTPUT || '/tmp/persistent-space';
await mkdir(output,{recursive:true});
const sample='vaults/imported/documents/michelangelo-letters/1507-02-13-[a7a41cd3].ink';
const defaultVault=process.env.SPACE_LIFECYCLE_PROOF ? 'letters' : '.';
const files=path.join(root,defaultVault);
await mkdir(files,{recursive:true});
const source=path.join(files,'letter.ink');
if(process.env.SCROLLSPACE_PARAGRAPHS) {
  const {paragraphFixture}=await import('./qualify-scrollspace.mjs');
  await writeFile(source,paragraphFixture(await readFile(sample),Number(process.env.SCROLLSPACE_PARAGRAPHS)));
} else await copyFile(sample,source);
const initial=await readFile(source,'utf8');
const id=JSON.parse(initial).resourceId;
const research=process.env.SPACE_LIFECYCLE_PROOF==='research';
const tetherReview=process.env.SPACE_LIFECYCLE_PROOF==='tether-review'||research;
const api=express();api.use(express.json({limit:'32mb'}));
const entry=`
import {render} from 'solid-js/web';
import {createComponent} from 'solid-js';
import {WorkspaceSession} from '/src/application/workspace-session.ts';
import {materializeLocalWorkspace} from '/src/reactive-editor/workspace-manifest.ts';
import {WorkspacePresentationView} from '/src/application/workspace-presentation-view.tsx';
import {nativeDocumentSession} from '/src/persistence/native-session.ts';
import '/src/index.css';import '/src/demo/workspace-demo.css';
const s=new WorkspaceSession(materializeLocalWorkspace({type:'workspace-block',children:${process.env.SPACE_LIFECYCLE_PROOF ? '[]' : "[{type:'workspace-object-bank-block',children:[]}]"}}),{features:{scrollPortalSurfaces:${process.env.SCROLL_PORTAL_SURFACES!=='0'},scrollGeometricRendering:${process.env.SCROLL_GEOMETRY_BASELINE!=='1'},populatedSpaces:${!!process.env.SPACE_LIFECYCLE_PROOF},nativeKnowledge:${tetherReview},sqliteKnowledge:${tetherReview},compactCanonicalText:true}});
const e=s.editor,n=nativeDocumentSession(e);
window.fixture={s,e,n};
const file=new URLSearchParams(location.search).get('space');
if(!file && !new URLSearchParams(location.search).has('desktop')){await n.open({folder:'.',filename:'letter.ink'});
e.commandRegistry.execute('flint.open',{targetKey:s.projection.state.rootKey,args:{documentId:${JSON.stringify(id)}}});}
render(()=>createComponent(WorkspacePresentationView,{session:s}),document.querySelector('main'));e.installGateway(document);
if(file)await e.commandRegistry.execute('scrollspace.open',{targetKey:s.projection.state.rootKey,args:{location:{folder:'.',filename:file}}});
`;
const vite=await createServer({plugins:[{name:'space-proof',
  resolveId:id=>id==='/space-proof.js'?'\0space-proof':undefined,load:id=>id==='\0space-proof'?entry:undefined,
  configureServer(server){server.middlewares.use('/api',api);server.middlewares.use(async(req,res,next)=>{
    if(req.url.split('?')[0]!=='/__space')return next();
    res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml(req.url,'<html><body><main class="workspace-demo workspace-demo--canonical" data-window-work-area></main><script type="module" src="/space-proof.js"></script></body></html>'));
  });}}],server:{host:'127.0.0.1',port:0,hmr:false,watch:{ignored:()=>true}}});
let browser,knowledge;
try {
  const {createWorkspaceStoreRouter}=await vite.ssrLoadModule('/server/workspace-store.ts');
  const {createNativeDocumentStoreRouter}=await vite.ssrLoadModule('/server/native-document-store.mjs');
  if(tetherReview){
    const {SqliteKnowledgeHost}=await vite.ssrLoadModule('/server/sqlite-knowledge-host.ts');
    knowledge=new SqliteKnowledgeHost({root,entitiesEnabled:true,semanticServicesEnabled:true,cardexEnabled:true});
    await knowledge.establish(defaultVault);
    api.use('/sqlite/knowledge',knowledge.router());
    const readonly=createNativeDocumentStoreRouter({root,defaultVault,nativeDiscoveryWorker:false,readOnly:true});
    api.use('/native',(req,res,next)=>req.get('X-Qualification-Source')==='readonly'?readonly(req,res,next):next());
  }
  api.use('/native',createNativeDocumentStoreRouter({root,defaultVault,nativeDiscoveryWorker:false}));
  api.use(createWorkspaceStoreRouter({documentRoot:root,workspaceRoot:root}));
  await vite.listen();
  browser=await chromium.launch({channel:'chrome',headless:process.env.BENCHMARK_HEADED!=='1'});
  const page=await browser.newPage({viewport:{width:1460,height:950}});
  page.setDefaultTimeout(20000);page.setDefaultNavigationTimeout(90000);
  page.on('pageerror',e=>console.error(e.message));
  page.on('requestfailed',r=>{if (!r.failure()?.errorText.includes('ABORTED')) console.error(r.url(),r.failure());});
  const url='http://127.0.0.1:'+vite.httpServer.address().port+'/__space';
  if(process.env.SPACE_LIFECYCLE_PROOF==='geometry') {
    const {newSpace}=await vite.ssrLoadModule('/src/features/scrollspace/manifest.ts');
    await (await import('./qualify-scroll-geometry.mjs')).qualify({page,url,root:files,source,output,base:newSpace('Letters',id,'letters/letter.ink')});
  } else if(process.env.SPACE_LIFECYCLE_PROOF==='ui') {
    const {newSpace}=await vite.ssrLoadModule('/src/features/scrollspace/manifest.ts');
    await (await import('./qualify-scroll-ui.mjs')).qualify({page,url,root:files,source,output,base:newSpace('Bologna correspondence',id,'letters/letter.ink')});
  } else if(process.env.SPACE_LIFECYCLE_PROOF==='scroll-portals') {
    const {newSpace}=await vite.ssrLoadModule('/src/features/scrollspace/manifest.ts');
    await (await import('./qualify-scroll-portals.mjs')).qualify({page,url,root:files,source,base:newSpace('Study',id,'letters/letter.ink')});
  } else if(research) {
    const {newSpace}=await vite.ssrLoadModule('/src/features/scrollspace/manifest.ts');
    await (await import('./qualify-scroll-research.mjs')).qualify({page,url,root:files,source,output,base:newSpace('Correspondence',id,'letters/letter.ink')});
  } else if (process.env.SPACE_LIFECYCLE_PROOF==='composition') {
    const {newSpace}=await vite.ssrLoadModule('/src/features/scrollspace/manifest.ts');
    await (await import('./qualify-composition.mjs')).qualify({page,url,root:files,source,output,base:newSpace('Composition',id,'letters/letter.ink')});
  } else if (process.env.SPACE_LIFECYCLE_PROOF==='tether-review') {
    const {newSpace}=await vite.ssrLoadModule('/src/features/scrollspace/manifest.ts');
    await (await import('./qualify-tether-review.mjs')).qualify({page,url,root:files,source,output,base:newSpace('Correspondence',id,'letters/letter.ink')});
  } else if (process.env.SPACE_LIFECYCLE_PROOF==='tethers') {
    const {newSpace}=await vite.ssrLoadModule('/src/features/scrollspace/manifest.ts');
    await (await import('./qualify-tethers.mjs')).qualify({page,url,root:files,source,id,output,base:newSpace('Study',id,'letters/letter.ink')});
  } else if (process.env.SPACE_LIFECYCLE_PROOF==='marginalia') {
    const {newSpace}=await vite.ssrLoadModule('/src/features/scrollspace/manifest.ts');
    const base=newSpace('Correspondence',id,'letters/letter.ink');base.surfaces[0].width=570;
    await (await import('./qualify-spatial-notes.mjs')).qualify({page,url,root:files,source,id,initial,output,base});
  } else if (process.env.SPACE_LIFECYCLE_PROOF==='populated') {
    await (await import('./qualify-populated-space.mjs')).qualify({page,url,root:files,source,id,initial,output,browser});
  } else if (process.env.SPACE_LIFECYCLE_PROOF) {
    const {newSpace}=await vite.ssrLoadModule('/src/features/scrollspace/manifest.ts');
    await writeFile(path.join(files,'Direct.scroll'),JSON.stringify(newSpace('Direct',id,path.posix.join(defaultVault,'letter.ink'))));
    const {qualifyLifecycle}=await import('./qualify-space-lifecycle.mjs');
    const result=await qualifyLifecycle({page,url,root:files,source,id,initial,mode:process.env.SPACE_LIFECYCLE_PROOF});
    await writeFile(path.join(output,'lifecycle.json'),JSON.stringify(result,null,2));
  } else {
  await page.goto(url);
  const start=performance.now();
  await page.getByRole('button',{name:'Open in Scroll',exact:true}).first().click();
  const shell=page.getByRole('region',{name:'Scroll application',exact:true});
  const button=name=>shell.getByRole('button',{name,exact:true});
  const flow=shell.locator('.reactive-standoff-flow').first();
  await flow.waitFor(); const entryMs=performance.now()-start;
  const stamp=()=>page.evaluate(()=>({revision:fixture.e.repository.state.revision,views:fixture.e.projections.size,sessions:fixture.e.documentSessions.size}));
  if(process.env.SCROLLSPACE_PARAGRAPHS) {
    await shell.locator('[data-virtual-text-flow]').first().waitFor();
    await button('Fit Document').click();await button('Reset to 100%').click();
    assert.ok(await shell.locator('.reactive-standoff-flow').count()<50);
  }
  const before=await stamp();
  await page.evaluate(()=>{
    const e=fixture.e,counters={snapshots:0,builds:0,cameraOriginUpdates:0},undo=[];
    fixture.work=counters;
    for(const [object,key,field] of [[e.repository,'snapshot','snapshots'],...[...e.projections.values()].map(v=>[v,'build','builds'])]){
      const prior=object[key];object[key]=function(...args){counters[field]++;return prior.apply(this,args)};undo.push(()=>object[key]=prior);
    }
    const port=document.querySelector('.persistent-space [aria-label="Space viewport"]');
    const origin=()=>counters.cameraOriginUpdates++;port.addEventListener('scrollspace-origin',origin);
    fixture.finish=()=>{undo.forEach(f=>f());port.removeEventListener('scrollspace-origin',origin);return counters;};
  });
  const move=button('Move Scroll');
  await move.focus();await move.press('ArrowLeft');await move.press('ArrowUp');
  assert.equal(await shell.getByLabel('Scroll position').innerText(),'-32, -32');
  await shell.getByLabel('Space grid').selectOption('graph');
  await shell.getByText('Snap',{exact:true}).click();
  await button('Undo Grid Change').click();await button('Redo Grid Change').click();
  const priorOrigin=await page.evaluate(()=>fixture.work.cameraOriginUpdates);
  await button('Zoom in').click();await button('Return to Scroll').click();
  assert.equal(await page.evaluate(()=>fixture.work.cameraOriginUpdates),priorOrigin);
  const box=await move.boundingBox(), mx=box.x+box.width/2,my=box.y+box.height/2;
  const origin=()=>shell.locator('.scrollspace-world').evaluate(el=>{
    const rect=el.getBoundingClientRect(),style=getComputedStyle(el),z=rect.width/el.offsetWidth;
    return [rect.left+z*parseFloat(style.getPropertyValue('--space-origin-x')),rect.top+z*parseFloat(style.getPropertyValue('--space-origin-y'))];
  });
  const fixed=await origin();
  await page.mouse.move(mx,my);await page.mouse.down();await page.mouse.move(mx-83,my-78,{steps:6});
  await page.keyboard.press('Escape');await page.mouse.up();
  assert.equal(await shell.getByLabel('Scroll position').innerText(),'-32, -32');
  await page.mouse.move(mx,my);await page.mouse.down();await page.mouse.move(mx-83,my-78,{steps:6});await page.mouse.up();
  assert.equal(await shell.getByLabel('Scroll position').innerText(),'-96, -96');
  const fixedAfter=await origin(), originError=Math.max(...fixed.map((n,i)=>Math.abs(fixedAfter[i]-n)));
  assert.ok(originError<=1.5,'Signed origin drift '+originError);
  await button('Undo Move Scroll').click();assert.equal(await shell.getByLabel('Scroll position').innerText(),'-32, -32');
  const afterMovement=await stamp();assert.deepEqual(afterMovement,before);
  const work=await page.evaluate(()=>fixture.finish());
  assert.equal(work.snapshots,0);assert.equal(work.builds,0);
  const spacefile=path.join(root,'Letters.scroll');
  const filenameControl=shell.getByLabel('Space filename');
  await filenameControl.focus();await filenameControl.press('End');await page.keyboard.insertText('x');
  await filenameControl.press('Meta+z');
  assert.equal(await shell.getByLabel('Scroll position').innerText(),'-32, -32');assert.equal((await stamp()).revision,before.revision);
  await filenameControl.fill('Letters.scroll');await button('Save Space').click();
  await shell.locator('[data-space-dirty=false]').waitFor();
  const first=JSON.parse(await readFile(spacefile,'utf8'));
  assert.deepEqual([first.surfaces[0].x,first.surfaces[0].y],[-32,-32]);
  assert.equal(first.grid.style,'graph'); assert.equal(first.grid.snap,true);
  assert.equal(first.resources[0].resourceId,id);assert.equal(await readFile(source,'utf8'),initial);
  await shell.getByLabel('Space grid').selectOption('dots');await button('Save Space').click();await shell.locator('[data-space-dirty=false]').waitFor();
  await shell.screenshot({path:path.join(output,'persistent-space.png')});
  await button('Close Space').click();await shell.getByRole('heading',{name:'Space library'}).waitFor();
  await shell.getByRole('button',{name:/Letters.scroll/}).click();await flow.waitFor();
  assert.equal(await shell.getByLabel('Scroll position').innerText(),'-32, -32');
  await button('Library').click();await button('New Space for this Document').click();await flow.waitFor();
  assert.equal(await shell.getByLabel('Scroll position').innerText(),'0, 0');
  await shell.getByLabel('Space filename').fill('Second.scroll');await button('Save Space').click();await shell.locator('[data-space-dirty=false]').waitFor();
  assert.notEqual(JSON.parse(await readFile(path.join(root,'Second.scroll'),'utf8')).spaceId,first.spaceId);
  await flow.click();await page.keyboard.insertText('Proof');
  await shell.locator('[data-source-dirty=true]').waitFor();
  await page.keyboard.press('Meta+z');assert.ok(!(await flow.innerText()).includes('Proof'));
  await page.keyboard.press('Meta+Shift+z');assert.ok((await flow.innerText()).includes('Proof'));
  assert.equal(await shell.locator('[data-space-dirty]').getAttribute('data-space-dirty'),'false');
  await page.keyboard.press('Control+s');await shell.locator('[data-source-dirty=false]').waitFor();
  assert.notEqual(await readFile(source,'utf8'),initial);
  await button('Open in Flint').click();
  const explorerFile=page.locator('.flint-tree-document').getByRole('button',{name:'Open Letters.scroll',exact:true});
  await explorerFile.click();
  await page.waitForFunction(()=>document.querySelector('[aria-label="Space filename"]')?.value==='Letters.scroll' && !document.querySelector('.space-library'));
  await flow.waitFor();
  await button('Open in Flint').click();
  await page.getByRole('button',{name:'Open in Scroll',exact:true}).first().click();
  await shell.getByRole('heading',{name:'Choose an associated Space'}).waitFor();
  await shell.getByRole('button',{name:/Letters.scroll/}).click();
  await page.waitForFunction(()=>document.querySelector('[aria-label="Space filename"]')?.value==='Letters.scroll' && !document.querySelector('.space-library'));await flow.waitFor();
  await move.focus();await move.press('ArrowLeft');
  await shell.locator('[data-space-dirty=true]').waitFor();
  await move.press('Control+z');assert.equal(await shell.getByLabel('Scroll position').innerText(),'-32, -32');
  await move.press('Control+Shift+z');await shell.locator('[data-space-dirty=true]').waitFor();
  await writeFile(spacefile,JSON.stringify({...first,title:'External version'}));
  await flow.click();await page.keyboard.insertText('B');
  await button('Save All').click();
  await shell.getByRole('status').filter({hasText:'Source saved · Space Save failed'}).waitFor();
  assert.equal(await shell.locator('[data-source-dirty]').getAttribute('data-source-dirty'),'false');
  assert.equal(await shell.locator('[data-space-dirty]').getAttribute('data-space-dirty'),'true');
  await shell.screenshot({path:path.join(output,'partial-save.png')});
  page.on('dialog',d=>d.accept());
  await button('Close Space').click();
  await page.evaluate(async()=>{
    const n=fixture.n, scan=await n.discoverVault('.');
    const doc=scan.documents.find(d=>d.location.filename==='letter.ink');
    const result=await n.relocateVault({operationId:crypto.randomUUID(),vault:'.',kind:'pair',source:'letter.ink',destination:'renamed.ink',
      baselines:[{resourceId:doc.resourceId,baseline:doc.baseline}]});
    if(result.phase!=='relocated')throw Error(JSON.stringify(result));
  });
  await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/__space?space=Letters.scroll');
  await flow.waitFor();assert.equal(await shell.getByLabel('Scroll position').innerText(),'-32, -32');
  await button('Close Space').click();await shell.getByRole('heading',{name:'Space library'}).waitFor();
  await rename(path.join(root,'renamed.ink'),path.join(root,'removed-source.tmp'));
  await shell.getByRole('button',{name:/Letters.scroll/}).click();
  await button('Retry source resolution').waitFor();
  const requestOpen=filename=>page.evaluate(async filename=>{
    await fixture.e.commandRegistry.execute('scrollspace.open',{
      targetKey:fixture.s.projection.state.rootKey,args:{location:{folder:'.',filename}},
    });
  },filename);
  // Let a second Open finish while the first verified read is still in transit.
  let resolveFirst,releaseFirst;
  const firstArrived=new Promise(resolve=>{resolveFirst=resolve});
  const resume=new Promise(resolve=>{releaseFirst=resolve});
  await page.route('**/api/scrollspace/open',async route=>{
    if(route.request().postDataJSON().filename==='Letters.scroll'){resolveFirst();await resume;}
    await route.continue();
  });
  const delayed=requestOpen('Letters.scroll');await firstArrived;await requestOpen('Second.scroll');
  releaseFirst();await delayed;await page.unroute('**/api/scrollspace/open');
  assert.equal(await shell.getByLabel('Space filename').inputValue(),'Second.scroll');
  await copyFile(spacefile,path.join(root,'Duplicate.scroll'));await requestOpen('Duplicate.scroll');
  await shell.getByRole('status').filter({hasText:'Duplicate Space identity'}).waitFor();
  assert.equal(await shell.getByLabel('Space filename').inputValue(),'Second.scroll');
  await writeFile(path.join(output,'qualification.json'),JSON.stringify({browser:browser.version(),entryMs,before,afterMovement,originError,work,virtualParagraphs:Number(process.env.SCROLLSPACE_PARAGRAPHS)||undefined,checks:['signed displacement','grid and snap persistence','spatial Undo/Redo','camera and movement retained sessions and revision','source bytes unchanged','close/open','two Spaces','source shortcut','associated chooser','partial Save All','missing source','fresh session after source rename','pointer cancellation','signed world origin stability at 125%','stale Open ignored','duplicate Space identity refused','Flint Explorer file dispatch','keyboard history ownership including native filename input']},null,2));
  }
} catch(error) {console.error(error); if(browser){const pages=browser.contexts()[0]?.pages()||[];console.error((await pages[0]?.locator('body').innerText())?.slice(-4500));}process.exitCode=1;}
finally{await browser?.close();await knowledge?.close();await vite.close();await rm(root,{recursive:true,force:true});}
