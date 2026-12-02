// In-memory native resource, real Flint tab and input gateway from the typing harness.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';

export function paragraphFixture(bytes, count) {
  const file = JSON.parse(bytes);
  const doc = file.document, root = doc.blocks.find(block => block.id === doc.root.target.blockId);
  const paragraphs = doc.blocks.filter(b => b.inline?.some(a => a.text?.length > 100));
  const blocks = Array.from({length:count}, (_, i) => {
    const block = structuredClone(paragraphs[i % paragraphs.length]);
    if (process.env.SCROLLSPACE_FIT_STRESS === '1' && i > 0) {
      block.inline = [{kind:'text', text:'A short paragraph in the fit-to-document fixture.'}];
      block.properties.standoffProperties = [];
    }
    block.id = crypto.randomUUID();
    for (const prop of block.properties.standoffProperties ?? []) prop.id = crypto.randomUUID();
    return block;
  });
  root.children = blocks.map(b => ({kind:'owned', placementId:crypto.randomUUID(), target:{kind:'local', blockId:b.id}}));
  doc.blocks = [root, ...blocks];
  file.definitionOwnerBlockIds = [];
  return Buffer.from(JSON.stringify(file));
}

// Installed in the fixture's JS realm around the actual gateway typing burst.
export function monitorVaultRows() {
  const p=window.proof, calls=[], restores=[];
  for(const method of ['browseVault','discoverVault']) {
    const original=p.native[method];
    p.native[method]=function(...args){calls.push(method);return original.apply(this,args)};
    restores.push(()=>{p.native[method]=original});
  }
  let updates=0;
  const rows=[...p.root.querySelectorAll('.flint-tree-document')].filter(row=>row.textContent.includes('Unopened letter'));
  const observer=new MutationObserver(records=>{updates+=records.length});
  for(const row of rows) observer.observe(row,{attributes:true,childList:true,characterData:true,subtree:true});
  p.finishVaultRows=()=>{updates+=observer.takeRecords().length;observer.disconnect();restores.forEach(f=>f());return {calls,updates,rows:rows.length}};
}

export async function enterScrollspace({evaluate,wait}) {
  await evaluate(`proof.scrollEntry=performance.now();
    if(window.proofObservers) {
      const viewport=proof.flow.closest('.reactive-document-occurrence__content');
      const handlers=new Map();proof.viewportListeners=()=>[...handlers.values()].reduce((total,set)=>total+set.size,0);
      for(const [method,operation] of [['addEventListener','add'],['removeEventListener','delete']]) {
        const original=viewport[method];viewport[method]=function(type,fn,...rest) {
          if(['wheel','pointerdown','keydown'].includes(type)){if(!handlers.has(type))handlers.set(type,new Set());handlers.get(type)[operation](fn)}
          return original.call(this,type,fn,...rest);
        };
      }
    }
    document.querySelector('[aria-label="Open in Scroll"]').click()`);
  await wait('document.querySelector(".scrollspace-active")');
  await evaluate(`proof.frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    proof.enterMs=performance.now()-proof.scrollEntry;proof.frame()`);
}

export async function qualifyScrollspace({evaluate,wait,send,sessionId,artifacts}) {
  const results = {entryMs:await evaluate('proof.enterMs'), zoom:[]};
  const init = await evaluate(`(()=>{
    const p=proof, root=p.root.querySelector('.scrollspace-active');
    p.port=root.querySelector('[aria-label="Space viewport"]');
    p.paper=root.querySelector('.scrollspace-paper');
    p.command=label=>{const button=[...root.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);if(!button)throw Error(label);button.click()};
    p.geometry=()=>({scale:p.port.getBoundingClientRect().width/p.port.offsetWidth,portHeight:p.port.clientHeight,
      paperHeight:p.paper.offsetHeight,mounted:p.paper.querySelectorAll('.reactive-standoff-flow[contenteditable=true]').length,
      virtual:!!p.paper.querySelector('[data-virtual-text-flow]'), same:p.mount===p.editor.mounts.get(p.text.key)});
    p.flow.focus();p.mount.restoreInlineSelection({anchor:10,head:14});
    p.editor.decorations.attachRanges('scrollspace-check',[p.editor.textRanges.snapshot(p.text.key,10,11)]);
    p.alignment=()=>{
      const a=p.mount.inlineBoundary(10),b=p.mount.inlineBoundary(11),range=document.createRange();
      range.setStart(a.node,a.offset);range.setEnd(b.node,b.offset);
      const glyph=[...range.getClientRects()].find(r=>r.width>0);
      const shape=p.mount.root.querySelector('.reactive-search-layer :is(path,rect)');
      if(!shape||!glyph)return null;
      const box=shape.getBoundingClientRect();return Math.max(Math.abs(box.left-glyph.left),Math.abs(box.right-glyph.right),Math.abs(box.top-glyph.top),Math.abs(box.bottom-glyph.bottom));
    };
    return {revision:p.editor.repository.state.revision,...p.geometry()};
  })()`);
  const stress=!!process.env.SCROLLSPACE_PARAGRAPHS;
  if(stress) assert.ok(init.virtual,'expected virtual flow');
  // Alt-wheel around a fixed point can request arbitrary ratios through the real camera.
  let expectedRevision=init.revision;
  const editedScales=new Set();
  for(const scale of [.5,1,1.25,2,1,.5,1]) {
    const row=await evaluate(`(async()=>{
      const p=proof,previous=p.geometry().scale,r=p.port.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+100;
      const point=()=>{const sheet=p.paper.getBoundingClientRect(),z=sheet.width/p.paper.offsetWidth;return [(x-sheet.left)/z,(y-sheet.top)/z]};
      const before=point();
      p.port.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,altKey:true,clientX:r.left+r.width/2,clientY:r.top+100,deltaY:-Math.log(${scale}/previous)/.002}));
      await new Promise(r=>setTimeout(r,190));await p.frame();
      const after=point();
      return {...p.geometry(),anchorDrift:Math.max(...before.map((v,i)=>Math.abs(v-after[i])))*${scale},alignment:p.alignment(),selection:p.mount.captureInlineSelection(),revision:p.editor.repository.state.revision};
    })()`);
    assert.ok(Math.abs(row.scale-scale)<.006,JSON.stringify(row));assert.ok(row.same);
    assert.deepEqual(row.selection,{anchor:10,head:14});assert.equal(row.revision,expectedRevision);
    if (stress) {
      assert.ok(row.virtual);
      // A screen of single-line paragraphs includes more rows than the long annotated fixture.
      // Both budgets are independent of the number of paragraphs in the document.
      const mountBudget = process.env.SCROLLSPACE_FIT_STRESS === '1' ? 64 : 32;
      assert.ok(row.mounted <= mountBudget,'expected a bounded editing window: '+JSON.stringify(row));
    }
    assert.ok(row.anchorDrift<3,JSON.stringify(row));
    assert.ok(row.alignment!==null && row.alignment<=1,JSON.stringify(row));
    if (stress && !editedScales.has(scale)) {
      editedScales.add(scale);
      const before=await evaluate('proof.mount.captureText()');
      await send('Input.insertText',{text:'K'},sessionId);
      const after=before.slice(0,10)+'K'+before.slice(14);
      assert.equal(await evaluate('proof.mount.captureText()'),after);
      await evaluate('proof.editor.repository.undo();proof.frame()');
      assert.equal(await evaluate('proof.mount.captureText()'),before);
      await evaluate('proof.editor.repository.redo();proof.frame()');
      assert.equal(await evaluate('proof.mount.captureText()'),after);
      expectedRevision=await evaluate(`(async()=>{
        const p=proof;p.editor.repository.undo();await p.frame();
        p.mount.restoreInlineSelection({anchor:10,head:14});
        p.editor.decorations.attachRanges('scrollspace-check',[p.editor.textRanges.snapshot(p.text.key,10,11)]);
        return p.editor.repository.state.revision;
      })()`);
      row.editUndoRedo=true;
    }
    results.zoom.push(row);
  }
  await evaluate("proof.editor.decorations.disposeSession('scrollspace-check')");
  await send('Input.insertText',{text:'Scroll'},sessionId);
  assert.ok(await evaluate(`proof.mount.captureText().slice(10,16)==='Scroll'`));
  await evaluate('proof.editor.repository.undo();proof.editor.repository.redo();proof.frame()');
  assert.ok(await evaluate(`proof.mount.captureText().slice(10,16)==='Scroll'`));
  await evaluate('proof.editor.repository.undo();proof.frame()');
  if (process.env.SCROLLSPACE_INTERACTIONS === '1') {
    results.navigation = await exerciseNavigation({evaluate,send,sessionId});
    results.input = await exerciseInput({evaluate,send,sessionId});
  }
  if(stress) {
    results.reveals=[];
    await send('Performance.enable',{},sessionId);
    const metrics=async()=>Object.fromEntries((await send('Performance.getMetrics',{},sessionId)).metrics.map(m=>[m.name,m.value]));
    for (const [scale,fromEnd] of [[.5,true],[1,false],[1.25,true],[2,false]]) {
      await evaluate(`(async()=>{
        const p=proof,r=p.port.getBoundingClientRect();
        p.port.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,altKey:true,clientX:r.left+80,clientY:r.top+60,deltaY:-Math.log(${scale}/p.geometry().scale)/.002}));
        await new Promise(resolve=>setTimeout(resolve,220));
      })()`);
      const before=await metrics();
      const far=await evaluate(`(async()=>{
        const p=proof,start=performance.now(),key=p.view.parentOf(p.text.key).children.at(${fromEnd?-1:0});
        const targetLookupMs=performance.now()-start,preMounted=!!p.editor.mounts.get(key);
        const orig=Range.prototype.getClientRects;let nativeRangeReads=0;
        Range.prototype.getClientRects=function(){nativeRangeReads++;return orig.call(this);};
        let firstMount=preMounted?0:null;
        const stop=p.editor.mounts.subscribe(k=>{if(k===key && firstMount===null && p.editor.mounts.get(key))firstMount=performance.now()-start;});
        const initialReads=p.editor.measurements.rangeDiagnostics?.reads;
        const ready=p.editor.focus.ensureRendered(key);const initialRequestMs=performance.now()-start;
        await ready;const ensureMs=performance.now()-start;
        p.editor.focus.request(key,{caret:{start:17,end:17,direction:'none'}});
        const focusMs=performance.now()-start-ensureMs;
        await p.frame();const frame1=performance.now()-start;await p.frame();stop();
        Range.prototype.getClientRects=orig;
        const m=p.editor.mounts.get(key),box=m?.root.getBoundingClientRect(),port=p.port.getBoundingClientRect();
        return {ms:performance.now()-start,targetLookupMs,initialRequestMs,nativeRangeReads,preMounted,firstMount,ensureMs,focusMs,frame1,rangeReads:p.editor.measurements.rangeDiagnostics?.reads-initialReads,visible:!!box&&box.top<port.bottom&&box.bottom>port.top,selection:m?.captureInlineSelection(),...p.geometry()};
      })()`);
      const after=await metrics();
      far.browser=Object.fromEntries(['LayoutDuration','RecalcStyleDuration','LayoutCount','ScriptDuration'].map(k=>[k,after[k]-before[k]]));
      assert.ok(far.visible,JSON.stringify(far));assert.equal(far.selection?.head,17);
      results.reveals.push(far);
    }
  }
  await evaluate('proof.command("Return to Scroll");proof.frame()');
  const screenshot=async name=>{const {data}=await send('Page.captureScreenshot',{format:'png'},sessionId);await writeFile(path.join(artifacts,name+'.png'),Buffer.from(data,'base64'));};
  await screenshot('reading');
  await evaluate('proof.command("Fit Width");proof.frame()');
  const fitWidth=await evaluate('proof.port.getBoundingClientRect().width-proof.paper.getBoundingClientRect().width');
  assert.ok(Math.abs(fitWidth-48)<4,'Fit Width gutter '+fitWidth);
  results.fitWidthGutter=fitWidth;
  const needsOverview = await evaluate('Math.min((proof.port.clientWidth*proof.geometry().scale-48)/proof.paper.offsetWidth,(proof.port.clientHeight*proof.geometry().scale-48)/proof.paper.offsetHeight)<.5');
  if (needsOverview) {
    results.overview = await exerciseOverview({evaluate, send, sessionId, screenshot});
  } else if (!stress) {
    await evaluate('proof.command("Fit Document");proof.frame()');
    await screenshot('overview');
  }
  const restored = await evaluate(`(async()=>{
    const p=proof, old={left:p.port.scrollLeft,top:p.port.scrollTop}, revision=p.editor.repository.state.revision;
    p.command('Return to Flint');await p.frame();
    if(p.root.querySelector('.scrollspace-active'))throw Error('return failed');
    p.root.querySelector('[aria-label="Open in Scroll"]').click();await p.frame();
    return {old,now:{left:p.port.scrollLeft,top:p.port.scrollTop},revisionDelta:p.editor.repository.state.revision-revision};
  })()`);
  assert.deepEqual(restored.now,restored.old);assert.equal(restored.revisionDelta,0);
  results.roundTrip=restored;
  if (process.env.SCROLLSPACE_INTERACTIONS === '1') {
    results.cycles=await evaluate(`(async()=>{
      const p=proof,cycles=[];
      for(let i=0;i<4;i++){
        const start=performance.now();p.command('Return to Flint');await p.frame();
        const outside={...window.proofObservers,viewportListeners:p.viewportListeners()};p.root.querySelector('[aria-label="Open in Scroll"]').click();await p.frame();
        cycles.push({outside,inside:{...window.proofObservers,viewportListeners:p.viewportListeners()},ms:performance.now()-start,same:p.mount===p.editor.mounts.get(p.text.key)});
      }
      return cycles;
    })()`);
    for(const cycle of results.cycles){assert.equal(cycle.outside.viewportListeners,0);assert.equal(cycle.inside.viewportListeners,3);}
    if (!stress) results.mixed=await qualifyMixed({evaluate,send,sessionId});
  }
  await writeFile(path.join(artifacts,'scrollspace.json'),JSON.stringify(results,null,2));
  console.log('Scrollspace qualification passed',JSON.stringify(results));
}

async function exerciseOverview({evaluate,send,sessionId,screenshot}) {
  const before = await evaluate(`(async()=>{
    const p=proof,rect=p.port.getBoundingClientRect();
    const flows=[...p.paper.querySelectorAll('.reactive-standoff-flow')];
    const target=flows.find(f=>{const b=f.getBoundingClientRect();return b.top>=rect.top&&b.bottom<=rect.bottom&&f.textContent.length>8})??flows[0];
    const hit=p.editor.mounts.resolveElement(target);p.previewMount=hit.handle;p.previewKey=hit.nodeKey;
    target.focus({preventScroll:true});hit.handle.restoreInlineSelection({anchor:3,head:8});await p.frame();
    p.previewText=hit.handle.captureText();p.previewChanges=0;
    p.stopPreviewWatch=p.editor.mounts.subscribe(()=>p.previewChanges++);
    return {mounted:p.geometry().mounted,scale:p.geometry().scale,top:p.port.scrollTop,left:p.port.scrollLeft,revision:p.editor.repository.state.revision};
  })()`);
  const preview = await evaluate(`(async()=>{
    const p=proof,start=performance.now();p.command('Fit Document');
    const handlerMs=performance.now()-start;await p.frame();await p.frame();
    return {handlerMs,ms:performance.now()-start,mounted:p.geometry().mounted,scale:p.geometry().scale,
      retained:p.editor.mounts.get(p.previewKey)===p.previewMount,selection:p.previewMount.captureInlineSelection(),
      reading:p.paper.querySelectorAll('[data-reading-flow]').length};
  })()`);
  assert.ok(preview.scale<.5 && preview.mounted<65 && preview.reading>0,JSON.stringify(preview));
  assert.ok(preview.retained);
  assert.deepEqual(preview.selection,{anchor:3,head:8});
  await screenshot('overview');
  const after = await evaluate(`(async()=>{
    const p=proof;p.command('Reset to 100%');await p.frame();p.stopPreviewWatch();
    return {selection:p.previewMount.captureInlineSelection(),same:p.editor.mounts.get(p.previewKey)===p.previewMount,
      text:p.previewMount.captureText()===p.previewText,revision:p.editor.repository.state.revision};
  })()`);
  assert.equal(after.revision,before.revision);
  assert.ok(after.same && after.text,JSON.stringify(after));assert.deepEqual(after.selection,{anchor:3,head:8});
  return {before,preview,after};
}

async function exerciseNavigation({evaluate,send,sessionId}) {
  const result = await evaluate(`(async()=>{
    const p=proof, port=p.port, e=p.editor, counts={ranges:0, elements:0, changes:0}, revision=e.repository.state.revision;
    const rangeRead=Range.prototype.getClientRects, elementRead=Element.prototype.getBoundingClientRect;
    Range.prototype.getClientRects=function(){counts.ranges++;return rangeRead.call(this)};
    Element.prototype.getBoundingClientRect=function(){counts.elements++;return elementRead.call(this)};
    const release=e.repository.subscribeChanges(()=>counts.changes++);
    const sample=async(action,n)=>{
      const initial={...counts},values=[];
      for(let i=0;i<n;i++){
        const before=performance.now();action(i);await new Promise(requestAnimationFrame);
        values.push(performance.now()-before);
      }
      values.sort((a,b)=>a-b);
      return {p50:values[Math.floor(n*.5)],p95:values[Math.floor(n*.95)],max:values.at(-1),
        over25ms:values.filter(t=>t>25).length, frames:n, ranges:counts.ranges-initial.ranges,elements:counts.elements-initial.elements};
    };
    try {
      const rect=port.getBoundingClientRect();
      const pan=await sample(()=>port.scrollLeft+=2,30);
      const zoom=await sample(i=>port.dispatchEvent(new WheelEvent('wheel',{altKey:true,bubbles:true,cancelable:true,
        clientX:rect.left+rect.width/2,clientY:rect.top+110,deltaY:i<15?-5:5})),30);
      await new Promise(r=>setTimeout(r,210));await p.frame();
      const idle=await sample(()=>{},30);
      return {pan,zoom,idle,changes:counts.changes,revisionDelta:e.repository.state.revision-revision,mount:p.mount===e.mounts.get(p.text.key)};
    }finally{release();Range.prototype.getClientRects=rangeRead;Element.prototype.getBoundingClientRect=elementRead;}
  })()`);
  // Translation and uniform zoom move already measured local SVG together with its text.
  assert.equal(result.pan.ranges,0);assert.equal(result.idle.ranges,0);
  assert.equal(result.changes,0);assert.equal(result.revisionDelta,0);assert.ok(result.mount);
  const point=await evaluate(`(()=>{const r=proof.port.getBoundingClientRect();return{x:r.left+12,y:r.top+15,left:proof.port.scrollLeft}})()`);
  for(const [type,dx] of [['mousePressed',0],['mouseMoved',40],['mouseReleased',40]]) {
    await send('Input.dispatchMouseEvent',{type,x:point.x+dx,y:point.y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1},sessionId);
  }
  const delta=await evaluate(`proof.port.scrollLeft-${point.left}`);
  assert.ok(delta < -25,'background drag failed: '+delta);
  return {...result,dragDelta:delta};
}

async function exerciseInput({evaluate,send,sessionId}) {
  const input=(method,params)=>send(method,params,sessionId);
  const arrow = async modifiers => {
    for (const type of ['keyDown','keyUp']) {
      await input('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39,modifiers});
    }
  };
  const left = await evaluate('proof.port.focus({preventScroll:true});proof.port.scrollLeft');
  await arrow(0);
  const keyboardPan = await evaluate('proof.port.scrollLeft') - left;
  assert.ok(keyboardPan > 60 && keyboardPan < 68);
  await evaluate('proof.mount.focus();proof.mount.restoreInlineSelection({anchor:3,head:3})');
  await arrow(8);
  const shiftSelection = await evaluate('proof.mount.captureInlineSelection()');
  assert.deepEqual(shiftSelection,{anchor:3,head:4});
  const clipboard=await evaluate(`(async()=>{
    const p=proof,m=p.mount,flow=m.focusElement;
    m.focus();m.restoreInlineSelection({anchor:3,head:9});
    p.editor.selections.setPrimary(p.text.key,p.text.contentKey,p.text.viewId,3,9);
    const original=m.captureText(),copy=new DataTransfer();
    flow.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:copy}));
    const paste=new DataTransfer();paste.setData('text/plain','Paste');
    flow.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:paste}));
    await p.frame();const pasted=m.captureText()===original.slice(0,3)+'Paste'+original.slice(9);
    p.editor.repository.undo();await p.frame();
    m.focus();m.restoreInlineSelection({anchor:3,head:3});
    return {copied:copy.getData('text/plain')===original.slice(3,9),pasted,undo:m.captureText()===original};
  })()`);
  assert.deepEqual(clipboard,{copied:true,pasted:true,undo:true});
  const original=await evaluate('proof.mount.captureText()');
  for(const commit of [false,true]) {
    await input('Input.imeSetComposition',{text:'漢',selectionStart:1,selectionEnd:1});
    assert.ok(await evaluate(`(async()=>{const p=proof;
      p.command('Zoom in');await p.frame();p.command('Return to Flint');
      return p.mount.composing&&p.mount===p.editor.mounts.get(p.text.key)&&!!p.root.querySelector('.scrollspace-active');
    })()`));
    if(commit) await input('Input.insertText',{text:'漢'});
    else await input('Input.imeSetComposition',{text:'',selectionStart:0,selectionEnd:0});
    await evaluate('proof.frame()');
    const text=await evaluate('proof.mount.captureText()');
    assert.equal(text,commit?original.slice(0,3)+'漢'+original.slice(3):original);
    if(commit) await evaluate('proof.editor.repository.undo();proof.frame()');
  }
  await evaluate('proof.command("Reset to 100%");proof.frame()');
  const growth=await evaluate(`(async()=>{
    const p=proof,m=p.mount,old=p.paper.offsetHeight;
    m.focus();m.restoreInlineSelection({anchor:0,head:0});
    const transfer=new DataTransfer();transfer.setData('text/plain','An additional line. '.repeat(200));
    m.focusElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
    await p.frame();const grown=p.paper.offsetHeight;p.editor.repository.undo();await p.frame();
    return {old,grown,restored:p.paper.offsetHeight};
  })()`);
  assert.ok(growth.grown>growth.old);assert.equal(growth.old,growth.restored);
  return {keyboardPan,shiftSelection,clipboard,imeCommit:true,imeCancel:true,growth};
}

export async function qualifyFirefox(modulePath,url,artifacts) {
  const {firefox}=await import(modulePath);
  const browser=await firefox.launch({headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1500,height:990}});
    await page.goto(url);
    await page.getByRole('button',{name:'Open in Scroll'}).waitFor();
    const initial=await page.evaluate(() => {
      const p=window.proof;
      p.source=p.host.querySelector('.reactive-document-occurrence .reactive-standoff-flow');
      p.key=p.editor.mounts.resolveElement(p.source).nodeKey;
      p.m=p.editor.mounts.get(p.key);
      p.source.focus();p.m.restoreInlineSelection({anchor:3,head:3});
      p.host.querySelector('[aria-label="Open in Scroll"]').click();
      return p.m.captureText();
    });
    const samples=[];
    for(const scale of [.5,1,1.25,2,1]) {
      const sample=await page.evaluate(async scale=>{
        const p=window.proof,port=p.host.querySelector('[aria-label="Space viewport"]');
        const z=Number(port.style.getPropertyValue('--scrollspace-scale'))||1,rect=port.getBoundingClientRect();
        port.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,altKey:true,clientX:rect.left+40,clientY:rect.top+30,deltaY:-Math.log(scale/z)/.002}));
        await new Promise(resolve=>setTimeout(resolve,220));
        return {scale:port.getBoundingClientRect().width/port.offsetWidth,selection:p.m.captureInlineSelection(),
          retained:p.editor.mounts.get(p.key)===p.m,mounted:port.querySelectorAll('.reactive-standoff-flow').length,virtual:!!port.querySelector('[data-virtual-text-flow]')};
      },scale);
      assert.ok(sample.retained && sample.virtual && sample.mounted<64);
      assert.ok(Math.abs(sample.scale-scale)<.01);assert.equal(sample.selection?.head,3);
      samples.push(sample);
    }
    await page.keyboard.insertText('X');
    assert.equal(await page.evaluate(()=>window.proof.m.captureText()),initial.slice(0,3)+'X'+initial.slice(3));
    await page.evaluate(()=>window.proof.editor.repository.undo());
    assert.equal(await page.evaluate(()=>window.proof.m.captureText()),initial);
    await page.evaluate(()=>{const p=window.proof;p.m.focus();p.m.restoreInlineSelection({anchor:3,head:8});});
    await page.getByRole('button',{name:'Fit Document',exact:true}).evaluate(el=>el.click());
    const port=page.getByRole('region',{name:'Space viewport'});
    await port.locator('[data-reading-flow]').first().waitFor({state:'attached'});
    const overview=await port.evaluate(el=>({
      mounted:el.querySelectorAll('.reactive-standoff-flow[contenteditable=true]').length,
      reading:el.querySelectorAll('[data-reading-flow]').length,
      selection:window.proof.m.captureInlineSelection()
    }));
    assert.ok(overview.mounted<65 && overview.reading>0);
    assert.deepEqual(overview.selection,{anchor:3,head:8});
    await writeFile(path.join(artifacts,'firefox.json'),JSON.stringify({version:browser.version(),samples,overview},null,2));
  } finally {await browser.close();}
}

async function qualifyMixed({evaluate,send,sessionId}) {
  const setup=await evaluate(`(async()=>{
    const p=proof, e=p.editor;
    const id=crypto.randomUUID();
    const placement=e.commands.insert({type:'page-block',id,children:[
      {id:'scrollspace-page-p',type:'standoff-editor-block',text:'First page passage.'},
      {id:'scrollspace-page-q',type:'standoff-editor-block',text:'Second page passage.'},
      {id:'scrollspace-code',type:'standoff-code-mirror-block',text:'const value = 1;'},
      {id:'scrollspace-field',type:'plain-text-block',text:'A native field.'}],
      relation:{'liminal:east':{type:'container-block',metadata:{title:'Marginal notes'},children:[
        {id:'scrollspace-note',type:'standoff-editor-block',metadata:{liminalNote:true},text:'A marginal observation.'}]}}},
      {kind:'at',parentKey:p.view.state.rootKey,index:0});
    const fixed=e.commands.insert({type:'fixed-size-page-block',id:crypto.randomUUID(),blockProperties:[
      {type:'block/size',metadata:{width:420,height:240}}],children:[{type:'standoff-editor-block',text:'Fixed page'}]},
      {kind:'at',parentKey:p.view.state.rootKey,index:1});
    const page=p.view.nodeForPlacement(placement),fixedPage=p.view.nodeForPlacement(fixed);
    const {hostFor}=await import('/src/features/liminal/presentation.ts');
    hostFor(e,page.key).reveal('east');await p.frame();await p.frame();
    const dom=e.mounts.get(page.key).root,principal=dom.querySelector('.liminal-principal'),note=dom.querySelector('[data-block-id="scrollspace-note"]');
    const code=dom.querySelector('.cm-content'),field=dom.querySelector('textarea');
    p.mixed={page:page.key,code,field,note,dom};
    const [a,b]=page.children;e.crossText.enable(true);e.crossText.set(e.crossText.position(a,6),e.crossText.position(b,6));
    const expected=e.crossText.selectedText(),transfer=new DataTransfer();
    e.mounts.get(b).focusElement.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:transfer}));
    e.crossText.clear();code.focus();
    return {note:!!note,code:!!code,field:!!field,principal:getComputedStyle(principal).overflowY,
      crossCopy:transfer.getData('text/plain')===expected&&expected.includes('\\n'),fixed:[e.mounts.get(fixedPage.key).root.offsetWidth,e.mounts.get(fixedPage.key).root.offsetHeight]};
  })()`);
  assert.ok(setup.note && setup.code && setup.field && setup.crossCopy,JSON.stringify(setup));
  assert.equal(setup.principal,'visible');
  assert.deepEqual(setup.fixed,[420,240]);
  await send('Input.insertText',{text:'X'},sessionId);
  assert.ok(await evaluate('proof.mixed.code.textContent.includes("X")'));
  await evaluate('proof.mixed.field.focus();proof.mixed.field.select()');
  await send('Input.insertText',{text:'Native field edit'},sessionId);
  assert.equal(await evaluate('proof.mixed.field.value'),'Native field edit');
  const retained=await evaluate(`(async()=>{
    const p=proof,old=p.mixed;
    p.command('Return to Flint');await p.frame();
    p.root.querySelector('[aria-label="Open in Scroll"]').click();await p.frame();
    return old.dom.querySelector('.cm-content')===old.code&&old.note.isConnected&&old.field.value==='Native field edit';
  })()`);
  assert.ok(retained);
  return setup;
}
