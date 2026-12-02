import {isSpaceFilename} from '../scrollspace/manifest';
import { For, Show, createEffect, createMemo, createSignal, on } from 'solid-js';
import {filesByFolder} from './vault-files';
import type { ApplicationVault, DocumentApplicationInstance } from '../../feature-api/document-application';
import { useCurrentCavern } from '../../application/cavern-startup';
import type { DocumentFormat } from '../document-formats/model';
const path = (l: {folder:string;filename:string}) => l.folder === '.' ? l.filename : `${l.folder}/${l.filename}`;
const location = (p:string) => { const parts=p.split('/'), filename=parts.pop()!; return {folder:parts.join('/')||'.',filename}; };
function groupByFolder<T>(rows: readonly T[], folder: (row:T)=>string) {
  const groups = new Map<string,T[]>();
  for (const row of rows) { const key=folder(row); const group=groups.get(key); if(group)group.push(row);else groups.set(key,[row]); }
  return groups;
}
const join = (folder:string,name:string) => folder==='.'?name:`${folder}/${name}`;

export function VaultView(props:{vault:ApplicationVault; compact?:boolean; activeLocation?:()=>{folder:string;filename:string}|undefined}) {
  const cavern = useCurrentCavern();
  const [panel, setPanel] = createSignal('');
  let controls!: HTMLElement;
  const showPanel = (value: string) => { setPanel(panel() === value ? '' : value); queueMicrotask(() => controls.querySelector<HTMLElement>(`[data-vault-panel="${value}"] input, [data-vault-panel="${value}"] select`)?.focus()); };
  const [root,setRoot]=createSignal('.'), [folder,setFolder]=createSignal('.'), [selected,setSelected]=createSignal('');
  const [name,setName]=createSignal('Document.mutable.json'), [title,setTitle]=createSignal('Untitled'), [directory,setDirectory]=createSignal('New folder');
  const [format,setFormat]=createSignal<DocumentFormat>('page');
  const [destination,setDestination]=createSignal('.'), [moveName,setMoveName]=createSignal(''), [importSource,setImportSource]=createSignal(''), [tag,setTag]=createSignal('');
  const [working,setWorking]=createSignal(false), [error,setError]=createSignal('');
  const state=createMemo(()=>props.vault.state()), busy=()=>working()||props.vault.loading?.()||state()?.busy, readOnly=()=>state()?.readOnly;
  const run=async(action:()=>Promise<unknown>)=>{if(busy())return;setWorking(true);setError('');try{await action();}catch(e){setError(String(e));}finally{setWorking(false);}};
  createEffect(on(createMemo(()=>state()?.root),r=>{if(r){setRoot(r);setFolder(r);setDestination(r);setSelected('');}}));
  createEffect(()=>{const s=state();if(s && folder()!==s.root&&!s.folders.includes(folder()))setFolder(s.root);});
  const folders=createMemo(()=>state()?[state()!.root,...state()!.folders]:[]);
  const tags=createMemo(()=>[...new Set(state()?.documents.flatMap(d=>d.tags)??[])].sort());
  const documents=createMemo(()=>state()?.documents), candidates=createMemo(()=>[...(state()?.candidates??[]),...(state()?.spaces??[])]);
  const files=createMemo(()=>filesByFolder(documents()?.filter(d=>!tag()||d.loaded&&d.tags.includes(tag()))??[],candidates()??[]));
  const childFolders=createMemo(()=>groupByFolder(state()?.folders??[],f=>location(f).folder));
  const pickFolder=(p:string)=>{setFolder(p);setSelected('');setMoveName(p.split('/').pop()!);setDestination(state()!.root);};
  const Folder=(p:{path:string})=> <details class="flint-tree-folder" open={p.path===state()?.root}><summary><button aria-pressed={folder()===p.path&&!selected()} onClick={()=>pickFolder(p.path)}>{p.path===state()?.root?(cavern?.current()?.name ?? (p.path==='.'?'Cavern':p.path)):p.path.split('/').pop()}</button></summary>
    <For each={childFolders().get(p.path)}>{f=><Folder path={f}/>}</For>
    <For each={files().get(p.path)}>{d=>typeof d!=='string'?<div class="flint-tree-document"><button title={`${d.title} · ${path(d.location)} · ${d.state}`} aria-current={props.activeLocation?.() && path(props.activeLocation()!)===path(d.location) ? "page" : undefined} aria-label={`Open ${path(d.location)}`} disabled={busy()||!state()!.complete||d.state==='ambiguous'||d.state==='pending'} onClick={()=>{setSelected(path(d.location));setFolder(d.location.folder);setDestination(d.location.folder);setMoveName(d.location.filename);void run(()=>props.vault.openFile(d.location));}}>{d.title}<small>{d.location.filename} · {d.state}</small></button><Show when={d.state==='pending'}><button disabled={busy()||readOnly()} onClick={()=>void run(()=>props.vault.recoverNative(d.location))}>Recover {d.location.filename}</button></Show></div>
      :<div class="flint-tree-document"><button aria-label={`Open ${d}`} disabled={busy() || (isSpaceFilename(d) && !props.vault.openSpace)} onClick={()=>{setSelected('');setFolder(location(d).folder);void run(async()=>{if(props.vault.openSpace && isSpaceFilename(d)){await props.vault.openSpace(location(d));return;}if(!props.vault.openCandidate)throw Error('Content recognition is unavailable');await props.vault.openCandidate(location(d));});}}>{location(d).filename}<small>{isSpaceFilename(d)?'Scroll Space':'File · recognize on Open'}</small></button></div>}</For>
  </details>;
  return <section ref={controls} class="flint-vault-controls" aria-label="Filesystem Cavern" onKeyDown={event=>{if(props.compact&&panel()&&event.key==='Escape'){event.preventDefault();event.stopPropagation();setPanel('');controls.querySelector<HTMLButtonElement>('[data-new-document]')?.focus();}}}>
    <Show when={props.compact}><div class="flint-file-actions" role="group" aria-label="File actions">
      <button data-new-document aria-label="New Document in selected folder" title="New Document / Document formats" disabled={!state()||busy()||readOnly()} onClick={()=>showPanel('new')}>＋</button>
      <button aria-label="New folder" title="New folder" disabled={!state()||busy()||readOnly()} onClick={()=>showPanel('directory')}>▱＋</button>
      <button aria-label="Refresh files" title="Refresh files" disabled={!state()||busy()||state()?.checking} onClick={()=>void run(()=>props.vault.refresh())}>↻</button>
      <select aria-label="File actions" value="" onChange={event=>{showPanel(event.currentTarget.value);event.currentTarget.value='';}}>
        <option value="">Actions…</option><option value="move" disabled={!state()}>Rename / move selected item</option><option value="new" disabled={!state()}>Import Markdown…</option><option value="options">Cavern &amp; filters…</option>
      </select>
    </div><Show when={panel()}><button class="flint-close-file-form" onClick={()=>setPanel('')}>Close file controls ×</button></Show></Show>
    <Show when={props.vault.loading?.()}><p role="status">Loading Vault contents…</p></Show>
    <Show when={props.vault.error?.()}><p role="alert">Could not load Vault contents: {props.vault.error!()}</p><Show when={props.vault.retry}><button disabled={busy()} onClick={()=>void run(()=>props.vault.retry!())}>Retry</button></Show></Show>
    <details data-vault-panel="options" hidden={props.compact && panel()!=='options'} class="flint-vault-options" open={!props.compact || panel()==='options'}><summary>Cavern &amp; filters</summary>
    <Show when={props.vault.choose}><button disabled={busy()} onClick={()=>props.vault.choose!()}>Open Another Cavern…</button><p>{cavern?.current()?.path ?? 'Choose a directory in the server Documents store.'}</p></Show>
    <Show when={!cavern}><details><summary>Open by managed relative path</summary><label>Managed directory<input aria-label="Vault directory" value={root()} onInput={e=>setRoot(e.currentTarget.value)}/></label>
    <button disabled={busy()} onClick={()=>void run(()=>props.vault.open(root()))}>Open Cavern</button></details></Show>
    <Show when={state()}><button disabled={busy()||state()?.checking} onClick={()=>void run(()=>props.vault.refresh())}>Refresh</button><Show when={props.vault.verify}><button disabled={busy()||state()?.checking} title="Read every native document and compare its checksum" onClick={()=>void run(()=>props.vault.verify!())}>Verify files</button></Show><Show when={!cavern}><button disabled={busy()} onClick={()=>props.vault.close()}>Close Cavern</button></Show>
      <Show when={state()?.checking || state()?.cached}><p role="status">{state()?.checking?'Checking for file changes…':'Showing the last saved Library listing.'}</p></Show>
      <p>Vault: {state()!.root} <Show when={readOnly()}><strong>Read-only storage. Local edits cannot be saved.</strong></Show></p>
      <label>Tag filter<select aria-label="Tag filter" value={tag()} onChange={e=>setTag(e.currentTarget.value)}><option value="">All tags</option><For each={tags()}>{t=><option value={t}>{t}</option>}</For></select></label>
      <Show when={state()!.documents.some(d=>!d.loaded)}><p>Tag filtering covers opened Documents only.</p></Show>
    </Show></details>
    <Show when={state()}>
      <Show when={state()!.complete&&!state()!.documents.length}><p role="status">No enrolled native Documents in this Cavern. Existing files remain browsable; Open recognizes compatible Document content without converting the source.</p></Show>
      <Folder path={state()!.root}/>
      <p hidden={props.compact && !panel()}>Selected folder: <output aria-label="Selected folder">{folder()}</output></p>
      <details data-vault-panel="new" hidden={props.compact && panel()!=='new'} open={props.compact && panel()==='new'}><summary>New Document / import</summary>
        <Show when={props.vault.documentFormats}><label>Document format<select aria-label="New Document format" value={format()} disabled={busy()||readOnly()} onChange={e=>setFormat(e.currentTarget.value as DocumentFormat)}>
          <For each={props.vault.documentFormats}>{item=><option value={item.id}>{item.label}{item.id==='framed'?' — Illuminated Manuscript':''}</option>}</For>
        </select></label></Show>
        <label>Authored title<input aria-label="New Document title" value={title()} onInput={e=>setTitle(e.currentTarget.value)}/></label>
        <label>Native filename<input aria-label="New Document filename" value={name()} onInput={e=>setName(e.currentTarget.value)}/></label>
        <button disabled={busy()||readOnly()} onClick={()=>void run(()=>props.vault.createDocument(folder(),name(),title(),format()))}>New Document</button>
        <label>Standalone Markdown<select aria-label="Markdown source" value={importSource()} onChange={e=>setImportSource(e.currentTarget.value)}><option value="">Choose source</option><For each={state()!.markdown}>{p=><option value={p}>{p}</option>}</For></select></label>
        <button disabled={busy()||readOnly()||!importSource()} onClick={()=>void run(()=>props.vault.importMarkdown(location(importSource()),{folder:folder(),filename:name()}))}>Import into new native Document</button>
        <p>Import preserves the source. Choose a fresh destination filename in the selected folder.</p>
      </details>
      <details data-vault-panel="directory" hidden={props.compact && panel()!=='directory'} open={props.compact && panel()==='directory'}><summary>Create directory</summary><label>Directory name<input aria-label="New directory name" value={directory()} onInput={e=>setDirectory(e.currentTarget.value)}/></label><button disabled={busy()||readOnly()} onClick={()=>void run(()=>props.vault.createDirectory(folder(),directory()))}>Create directory</button></details>
      <details data-vault-panel="move" hidden={props.compact && panel()!=='move'} open={props.compact && panel()==='move'}><summary>Rename / move</summary><p>{selected()||folder()}</p>
        <label>Destination folder<select aria-label="Move destination folder" value={destination()} onChange={e=>setDestination(e.currentTarget.value)}><For each={folders()}>{f=><option value={f}>{f}</option>}</For></select></label>
        <label>{selected()?'Native filename':'Directory name'}<input aria-label="Move destination name" value={moveName()} onInput={e=>setMoveName(e.currentTarget.value)}/></label>
        <button disabled={busy()||readOnly()||!moveName()||(!selected()&&folder()===state()!.root)} onClick={()=>void run(async()=>{
          if(selected()){await props.vault.relocateDocument(location(selected()),{folder:destination(),filename:moveName()});if(state()!.documents.some(d=>path(d.location)===join(destination(),moveName()))){setSelected(join(destination(),moveName()));setFolder(destination());}}
          else {await props.vault.relocateDirectory(folder(),join(destination(),moveName()));if(state()!.folders.includes(join(destination(),moveName())))setFolder(join(destination(),moveName()));}
        })}>Apply rename / move</button><p>This changes physical location only. Authored titles and native reference IDs stay unchanged; existing Markdown links are not rewritten.</p>
      </details>
      <For each={state()!.documentSaves??[]}>{o=><p>Document Save pending: {o.path}<button disabled={busy()} onClick={()=>void run(()=>props.vault.recoverDocumentSave!(o.resourceId,o.generation))}>Recover Document</button></p>}</For>
      <For each={state()!.operations.filter(o=>o.phase==='pending')}>{o=><p>Pending relocation: {o.operationId}<button disabled={busy()||readOnly()} onClick={()=>void run(()=>props.vault.recoverOperation(o.operationId))}>Recover relocation</button></p>}</For>
      <For each={state()!.diagnostics}>{d=><p role="alert">{d}</p>}</For>
      <p role="status">{busy()?'Cavern operation in progress…':state()!.notice}</p>
    </Show><Show when={error() && error() !== props.vault.error?.()}><p role="alert">{error()}</p></Show>
  </section>;
}

export function DocumentProperties(props:{application:DocumentApplicationInstance}) {
  const app=props.application, [title,setTitle]=createSignal(''),[tags,setTags]=createSignal(''),[error,setError]=createSignal('');
  createEffect(on(createMemo(()=>JSON.stringify([app.properties()?.id,app.properties()?.title,app.properties()?.tags])),()=>{setTitle(app.properties()?.title??'');setTags(app.properties()?.tags.join('\n')??'');setError('');}));
  return <Show when={app.properties()}><aside class="flint-properties" aria-label="Document properties"><h2>Properties</h2>
    <label>Authored title<input aria-label="Document title" value={title()} onInput={e=>setTitle(e.currentTarget.value)}/></label>
    <label>Tags (one per line)<textarea aria-label="Document tags" disabled={!app.properties()!.tagsValid} value={tags()} onInput={e=>setTags(e.currentTarget.value)}/></label>
    <Show when={!app.properties()!.tagsValid}><p>Existing tag data is incompatible and has been preserved.</p></Show>
    <button disabled={!app.properties()!.tagsValid} onClick={()=>{try{app.setProperties(app.properties()!.id,{title:title(),tags:tags().split('\n')});setError('');}catch(e){setError(String(e));}}}>Apply properties</button>
    <p>Title edits do not rename files.</p><Show when={error()}><p role="alert">{error()}</p></Show>
    <dl><dt>Canonical ID</dt><dd data-flint-property="id">{app.properties()!.id}</dd><dt>Format</dt><dd>{app.properties()!.format}</dd><dt>Physical location</dt><dd data-flint-property="location">{app.properties()!.location?path(app.properties()!.location!):'No native file binding'}</dd><dt>Save status</dt><dd>{app.properties()!.status}</dd></dl>
    <Show when={app.properties()!.unsaved}><p>Unsaved native candidate. Use Storage details to choose a fresh native filename, then Save to selected destination. It is not yet a Cavern file.</p></Show>
  </aside></Show>;
}
