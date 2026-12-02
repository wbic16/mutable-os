// Loaded by the real Flint browser benchmark. No persisted document is changed.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';

// Count explicit observer lifetimes without retaining observed Elements.
export function trackObservers() {
  const live = window.proofObservers = {};
  for (const name of ['ResizeObserver','IntersectionObserver','MutationObserver']) {
    const Original=window[name];
    if(!Original)continue;
    live[name]=0;
    window[name]=class extends Original {
      targets=new WeakSet();
      total=0;
      observe(target,...args){
        super.observe(target,...args);
        if(!this.targets.has(target)){ if(!this.total++)live[name]++; this.targets.add(target); }
      }
      unobserve(target){
        super.unobserve(target);
        if(this.targets.delete(target) && !--this.total)live[name]--;
      }
      disconnect(){
        super.disconnect();
        if(this.total)live[name]--;
        this.total=0; this.targets=new WeakSet();
      }
    };
  }
}

async function seed({count, sourcesOnly}) {
  const {editor,view} = window.proof;
  const pageElement = window.proof.flow.closest('[data-block-type="page-block"],[data-block-type="fixed-size-page-block"]');
  const owner = view.node(pageElement.dataset.runtimeKey);
  const sources = [...new Map(Object.values(view.state.nodes).filter(n => n.viewType === 'standoff-editor-block' &&
    pageElement.contains(editor.mounts.get(n.key)?.root ?? null) && n.inlineContent.length > 8).map(n => [n.contentKey,n])).values()];
  const notes = {west:[],east:[],north:[],south:[]}, properties = new Map();
  const keys = Object.keys(notes);
  for (let i=0;i<count;i++) {
    const id=crypto.randomUUID(), edge=keys[i%4], source=sources[i%sources.length];
    notes[edge].push({id,type:'container-block',metadata:{liminalNote:true,previouslyAnchored:true},
      children:[{id:crypto.randomUUID(),type:'standoff-editor-block',text:'Commentary '+(i+1)}]});
    if (!properties.has(source)) properties.set(source,[...(editor.repository.readState().contents[source.contentKey].payload.standoffProperties ?? [])]);
    const end=1+(i*11)%(source.inlineContent.length-2);
    properties.get(source).push({id:crypto.randomUUID(),type:'liminal/note-anchor',value:id,start:end-1,end});
  }
  editor.commands.boundedStructuralTransaction('Populate benchmark fixture', () => {
    for(const [source,annotations] of properties) editor.commands.setPayloadField(source.key,'standoffProperties',annotations);
    if (sourcesOnly) return;
    for(const [edge,children] of Object.entries(notes)) editor.commands.setRelation(owner.key,'liminal:'+edge,{
      id:crypto.randomUUID(),type:'container-block',metadata:{title:edge},children});
  });
  if (sourcesOnly) return;
  window.proof.liminalFrame = [...window.proof.root.querySelectorAll('.liminal-frame')].find(f=>
    f.querySelector(':scope > details summary')?.textContent==='Page notes' && f.contains(window.proof.flow));
}

async function present(scenario) {
  const {editor,text,liminalFrame:frame} = window.proof, start=performance.now();
  const paint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const timings=[];
  async function action(name,fn){
    const start=performance.now(); fn(); const handler=performance.now()-start;
    await Promise.all(frame.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{})));
    await paint(); timings.push({name,handler,completion:performance.now()-start});
  }
  const revision=editor.repository.state.revision;
  const edges=['west','east','south','north'];
  const opened=scenario==='B'?[]:scenario==='C'||scenario==='E'||scenario==='G'?['east']:scenario==='D'?edges:['west','east'];
  for(const edge of edges){
    const panel=()=>frame.querySelector(':scope > .liminal-'+edge);
    if(!!panel()!==opened.includes(edge)) await action(panel()?'fold':'unfold',()=>{
      if(panel()) panel().querySelector('[aria-label^="Collapse "]').click();
      else [...frame.querySelectorAll(':scope > details button')].find(b=>b.textContent.startsWith(edge)).click();
    });
    if(!panel())continue;
    const layout=panel().querySelector('[aria-label^="Layout of "]');
    const mode=['E','F'].includes(scenario)?'anchored':'independent';
    if(layout && layout.value!==mode) await action('layout',()=>{layout.value=mode;layout.dispatchEvent(new Event('change',{bubbles:true}));});
  }
  const range=frame.querySelector(':scope > section input[type=range]');
  if(range)await action('resize',()=>{range.value=range.value==='240'?'250':'240';range.dispatchEvent(new Event('input',{bubbles:true}));});
  const key=scenario==='G'?frame.querySelector('.liminal-east [data-block-type="standoff-editor-block"]').dataset.runtimeKey:text.key;
  const mount=editor.mounts.get(key);
  editor.focus.request(key); mount.restoreInlineSelection({anchor:Math.min(100,mount.captureText().length),head:Math.min(100,mount.captureText().length)});
  window.proof.sampleTarget={editor,mount,flow:mount.focusElement};
  if(revision!==editor.repository.state.revision)throw Error('Panel operation changed canonical content');
  if(editor.mounts.get(text.key)!==window.proof.mount)throw Error('Principal remounted');
  return {timings,elapsed:performance.now()-start,panels:frame.querySelectorAll(':scope > section').length,
    noteEditors:frame.querySelectorAll('.liminal-body .reactive-standoff-flow').length};
}

export function instrument() {
  const {editor,view,text} = window.proof;
  const active=editor.focus.state.focusedKey;
  const sentinel=Object.values(view.state.nodes).find(n=>n.viewType==='standoff-editor-block'&&n.key!==active&&n.key!==text.key);
  const counts={commits:0,boundedInlineCommits:0,residentInlineCommits:0,referenceRebuilds:0,projectionRebuilds:0,unrelatedAnnotationReads:0,unrelatedPayloadReads:0};
  const restores=[];
  restores.push(editor.repository.subscribeChanges(change=>{
    counts.commits++;
    if(change.inlineOwner)counts.boundedInlineCommits++;
    if(change.residentPayload && change.inlineOwner)counts.residentInlineCommits++;
  }));
  function wrap(object,method,counter,countIf=()=>true){
    const prior=object[method];
    if(typeof prior!=='function')throw Error('Missing benchmark hook '+method);
    object[method]=function(...args){if(countIf(...args))counts[counter]++;return prior.apply(this,args);};
    restores.push(()=>{object[method]=prior;});
  }
  wrap(editor.repository,'rebuildReferences','referenceRebuilds');
  for(const v of editor.projections.values())wrap(v,'build','projectionRebuilds');
  if(sentinel){
    wrap(editor.repository,'residentAnnotations','unrelatedAnnotationReads',key=>key===sentinel.contentKey);
    const record=editor.repository.readState().contents[sentinel.contentKey];
    const descriptor=Object.getOwnPropertyDescriptor(record,'payload');
    if(descriptor?.configurable){
      Object.defineProperty(record,'payload',{configurable:true,enumerable:descriptor.enumerable,get(){counts.unrelatedPayloadReads++;return descriptor.get ? descriptor.get.call(this) : descriptor.value;}});
      restores.push(()=>Object.defineProperty(record,'payload',descriptor));
    }else counts.unrelatedPayloadReads=null;
  }
  const initial=editor.measurements.rangeDiagnostics?.reads;
  window.proof.finishCounters=()=>{restores.reverse().forEach(f=>f());return {...counts,geometryReads:initial===undefined?null:editor.measurements.rangeDiagnostics.reads-initial};};
}

export async function qualifyLiminal({evaluate,sampleTyping,send,sessionId,artifacts,count}){
  const invoke=(fn,arg)=>evaluate('('+fn.toString()+')('+JSON.stringify(arg)+')');
  const controlCount = Number(process.env.LIMINAL_CONTROL_COUNT ?? 0);
  if (count || controlCount) await invoke(seed,{count:count || controlCount, sourcesOnly:!count});
  const rows=[];
  await send('Performance.enable',{},sessionId);
  const metrics=async()=>Object.fromEntries((await send('Performance.getMetrics',{},sessionId)).metrics.map(m=>[m.name,m.value]));
  const diagnostic = process.env.LIMINAL_PROFILE_FOLDED === '1';
  if (diagnostic) await send('Profiler.enable',{},sessionId);
  for(const scenario of diagnostic ? ['B','B'] : count?['B','C','D','E','F','G','B']:['A']){
    const presentation=count?await invoke(present,scenario):{};
    await invoke(instrument,null);
    if (diagnostic) await send('Profiler.start',{},sessionId);
    const before=await metrics(), sample=await sampleTyping(), after=await metrics(), work=await evaluate('proof.finishCounters()');
    if (diagnostic) {
      const {profile} = await send('Profiler.stop',{},sessionId);
      await writeFile(path.join(artifacts,'folded-'+rows.length+'.cpuprofile'),JSON.stringify(profile));
    }
    assert.equal(sample.snapshots,0);assert.ok(sample.restored);assert.equal(work.referenceRebuilds,0);assert.equal(work.projectionRebuilds,0);
    assert.equal(work.unrelatedAnnotationReads,0);
    assert.equal(work.unrelatedPayloadReads,0);
    assert.equal(sample.serviceRequests,0);
    if (count && 'BCD'.includes(scenario)) assert.equal(work.geometryReads,0);
    if (scenario === 'B') assert.equal(presentation.noteEditors,0);
    await send('HeapProfiler.collectGarbage',{},sessionId);
    const observers=await evaluate('({...window.proofObservers})');
    const dom=await send('Memory.getDOMCounters',{},sessionId);
    rows.push({scenario,count,...(controlCount ? {sourceOnlyCount:controlCount} : {}),presentation,sync:sample.sync,settled:sample.settled,frame:sample.frame,queuedCaret:sample.queuedCaret,
      snapshots:sample.snapshots,serviceRequests:sample.serviceRequests,workers:sample.workerStarts,work,
      layoutCount:after.LayoutCount-before.LayoutCount,heapBytes:after.JSHeapUsedSize,mountedTextEditors:sample.paragraphs,observers,...dom});
    await writeFile(path.join(artifacts,'matrix.json'),JSON.stringify(rows,null,2));
  }
  if(count){
    await invoke(present,'C');
    if(count===10)await writeFile(path.join(artifacts,'independent.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'},sessionId)).data,'base64'));
    await evaluate('proof.sampleTarget=undefined;proof.editor.focus.request(proof.text.key);proof.mount.restoreInlineSelection({anchor:100,head:100})');
  }
}
