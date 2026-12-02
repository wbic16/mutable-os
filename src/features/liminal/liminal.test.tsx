import { afterEach, expect, it, vi } from 'vitest';
import { render } from 'solid-js/web';
import { ReactiveEditor } from '../../reactive-editor/editor';
import { registerCoreViews } from '../../rendering/register-core-views';
import { DocumentStyleBar } from '../../rendering/document-style-bar';
import { ReactiveTreeView } from '../../rendering/reactive-tree-view';
import { captureNative, decodeNative, nativeText } from '../../persistence/native-resource';
import { resourceToRepository } from '../../history/durable-core';
import { encodeDocument } from '../../block-tree/codecs';
import { addNote } from './commands';
import { hostFor, noteActions } from './presentation';
import { serializeSelection } from '../../interchange/serializer';
import { packageFragment } from '../../interchange/package/native';
import { materializeFragment } from '../../interchange/materialize';
import { exportFragment } from '../../interchange/export-plan';
import { publicProjection } from '../../publication/projection';
import { scopeNodes, resolveSearchScope } from '../../runtime/text-search';
import { revealMatch } from '../../runtime/reveal-match';
import { workingState } from './working-state';
import { edges, spaceSlot } from './model';

const disposers: (() => void)[] = [];
afterEach(() => { while (disposers.length) disposers.pop()!(); document.body.replaceChildren(); });
function setup(compact: boolean, direct = true, flat = false) {
  const paragraphs = [
    {id: 'p', type: 'standoff-editor-block', text: 'a😀bc'},
    {id: 'other', type: 'standoff-editor-block', text: 'Other'},
  ];
  const editor = new ReactiveEditor({id: 'doc', type: flat ? 'main-list-block' : 'document-block',
    children: flat ? paragraphs : [{id: 'page', type: 'page-block', children: paragraphs}]}, { features: { compactCanonicalText: compact, directDomCharacterCells: direct } });
  registerCoreViews(editor);
  const projection = editor.createView('liminal-test');
  const root = document.body.appendChild(document.createElement('div'));
  const dispose = render(() => <ReactiveTreeView editor={editor} projection={projection}/>, root);
  disposers.push(() => { dispose(); editor.dispose(); });
  const node = (id: string) => Object.values(projection.state.nodes).find(n => n.payload.id === id)!;
  return {editor, root, projection, node};
}
it.each([false, true])('creates an anchored page note atomically, navigates, edits and reopens it (compact=%s)', async compact => {
  const { editor, root, node } = setup(compact);
  const source = node('p'), page = node('page'), principal = editor.mounts.get(source.key)!.root;
  const snapshots = vi.spyOn(editor.repository, 'snapshot');
  const captured = noteActions(editor, source.key, { anchor: 3, head: 1 });
  captured[0].children.find(x => x.label === 'Footnotes')!.run();
  await Promise.resolve();
  expect(editor.mounts.get(source.key)?.root).toBe(principal);
  expect(source.payload.standoffProperties).toMatchObject([{start:1,end:2,type:'liminal/note-anchor'}]);
  const note = root.querySelector<HTMLElement>('[data-liminal-note]')!;
  const paragraph = note.querySelector<HTMLElement>('[data-block-type="standoff-editor-block"]')!;
  const textKey = paragraph.dataset.runtimeKey!;
  expect(editor.focus.state.focusedKey).toBe(textKey);
  editor.commands.replaceInlineRange(textKey, 0, 0, 'Letter');
  const fold = root.querySelector<HTMLButtonElement>('[aria-label="Close Footnotes"]')!;
  fold.click();
  expect(root.querySelector('.liminal-south')).toBeNull();
  root.querySelector<HTMLButtonElement>('.liminal-marker')!.click();
  await Promise.resolve();
  expect(root.querySelector('.liminal-south')!.textContent).toContain('Letter');
  root.querySelector<HTMLButtonElement>('.liminal-backlink')!.click();
  await vi.waitFor(() => expect(editor.focus.state.focusedKey).toBe(source.key));
  expect(editor.decorations.nodes[source.key]?.[0].range).toMatchObject({start:1,end:3});
  editor.commands.replaceInlineRange(source.key, 0, 0, 'x');
  expect((editor.repository.readState().contents[source.contentKey].payload.standoffProperties as any[])[0].start).toBe(2);
  editor.repository.undo();
  const saved = nativeText(captureNative(editor.repository.readState(), 'doc'));
  const restored = encodeDocument(resourceToRepository(decodeNative(new TextEncoder().encode(saved))));
  expect((restored.children![0].relation![spaceSlot('south')] as any).children[0].text).toBe('Letter');
  editor.repository.undo(); editor.repository.undo();
  expect(page.ownedRelations[spaceSlot('south')]).toBeUndefined();
  expect(source.payload.standoffProperties ?? []).toHaveLength(0);
  editor.repository.redo();
  expect(page.ownedRelations[spaceSlot('south')]).toBeTruthy();
  expect(snapshots).not.toHaveBeenCalled();
});
it('opens four independent empty surfaces with zero commits and preserves the principal mount', () => {
  const {editor, root, node} = setup(false);
  const mount = editor.mounts.get(node('p').key);
  const revision = editor.repository.state.revision;
  for (const edge of edges) hostFor(editor,node('page').key)!.reveal(edge);
  expect(root.querySelectorAll('.liminal-panel')).toHaveLength(4);
  expect(editor.repository.state.revision).toBe(revision);
  expect(editor.mounts.get(node('p').key)).toBe(mount);
});

it('renumbers by passage order, moves the same note and restores its placement on undo', async () => {
  const {editor, root, node} = setup(true);
  const source = node('p');
  const create = (at: number) => noteActions(editor, source.key, {anchor:at, head:at})[0].children[3].run();
  create(3); create(0); await Promise.resolve();
  const saved = (source.payload.standoffProperties as any[]).map(p => ({...p}));
  expect(saved).toMatchObject([{start:3,end:3,isZeroWidth:true},{start:0,end:0,isZeroWidth:true}]);
  const row = root.querySelector<HTMLElement>('[data-liminal-note="' + saved[0].value + '"]')!;
  expect(row.querySelector('.liminal-backlink')!.textContent).toBe('F2');
  const initial = node(saved[0].value);
  const nested = initial.key;
  editor.commands.replaceInlineRange(nested,0,0,'Moved');
  editor.focus.request(nested);
  editor.mounts.get(nested)!.restoreInlineSelection!({anchor:1,head:4});
  const move = row.querySelector('select')!;
  move.value = 'east'; move.dispatchEvent(new Event('change', {bubbles:true}));
  await Promise.resolve();
  const moved = root.querySelector<HTMLElement>('.liminal-east [data-liminal-note]')!;
  expect(moved.dataset.liminalNote).toBe(saved[0].value);
  expect(node(saved[0].value).placementKey).toBe(initial.placementKey);
  const movedText = node(saved[0].value).key;
  expect(editor.focus.state.focusedKey).toBe(movedText);
  expect(editor.mounts.get(movedText)!.captureInlineSelection!()).toEqual({anchor:1,head:4});
  expect(source.payload.standoffProperties).toEqual(saved);
  const layout = root.querySelector<HTMLSelectElement>('[aria-label="Layout of Right notes"]')!;
  const paragraph = moved.querySelector<HTMLElement>('[data-block-type="standoff-editor-block"]')!;
  layout.value = 'anchored'; layout.dispatchEvent(new Event('change',{bubbles:true}));
  expect(moved.querySelector('[data-block-type="standoff-editor-block"]')).toBe(paragraph);
  editor.repository.undo();
  expect(root.querySelector('.liminal-south [data-liminal-note="' + saved[0].value + '"]')).toBeTruthy();
});

it('places a single endpoint on a cross-paragraph passage and restores its full range', async () => {
  const {editor, node, root} = setup(false);
  const a = node('p'), b = node('other');
  editor.crossText.enable(true);
  editor.crossText.set(editor.crossText.position(a.key, 2), editor.crossText.position(b.key, 3));
  noteActions(editor, a.key)[0].children[2].run(); await Promise.resolve();
  const note = root.querySelector<HTMLElement>('.liminal-east [data-liminal-note]')!;
  expect(note.textContent).toContain('1 referent');
  expect(root.querySelectorAll('.liminal-marker')).toHaveLength(1);
  const marker = editor.mounts.get(b.key)!.focusElement.querySelector<HTMLButtonElement>('.liminal-marker')!;
  expect(marker.dataset.label).toBe('R1');
  expect(marker.previousElementSibling?.textContent).toBe('h');
  expect(editor.crossText.range()).toBeUndefined();
  editor.crossText.enable(false);
  note.querySelector<HTMLButtonElement>('.liminal-backlink')!.click();
  await vi.waitFor(() => expect(editor.crossText.range()?.anchor.boundary.index).toBe(2));
  expect(editor.crossText.range()?.head).toMatchObject({occurrenceKey:b.key, boundary:{index:3}});
  editor.crossText.clear();
  note.querySelector<HTMLButtonElement>('[aria-label="Remove selected referent"]')!.click();
  expect(root.querySelectorAll('.liminal-marker')).toHaveLength(0);
  expect(a.payload.standoffProperties).toHaveLength(0);
  editor.repository.undo();
  editor.commands.replaceInlineRange(a.key, 0, 4, '');
  editor.commands.replaceInlineRange(b.key, 0, 5, '');
  expect(note.isConnected).toBe(true);
  expect(root.querySelectorAll('.liminal-marker')).toHaveLength(0);
  expect(note.textContent).toContain('Detached note');
  expect(note.querySelector('[aria-label="Remove selected referent"]')).toBeNull();
});

it('offers no Document fallback for a whole-document selection across Pages', () => {
  const {editor, node} = setup(true);
  editor.commands.insert({id:'second-page', type:'page-block', children:[
    {id:'next-page-text', type:'standoff-editor-block', text:'Another page'},
  ]}, {kind:'at', parentKey:node('doc').key, index:1});
  const first = node('p'), last = node('next-page-text');
  editor.crossText.enable(true);
  expect(editor.crossText.selectDocument(first.key)).toBe(true);
  expect(editor.crossText.segments[last.key]).toBeDefined();
  const actions = noteActions(editor, first.key);
  expect(actions).toEqual([]);
  expect(node('doc').ownedRelations[spaceSlot('south')]).toBeUndefined();
  expect(node('page').ownedRelations[spaceSlot('south')]).toBeUndefined();
});

it('does no full planning, snapshots, principal remounts or unrelated annotation reads while editing a note', async () => {
  const {editor, root, node, projection} = setup(false), source = node('p');
  const unrelated = node('other');
  const unrelatedPayload = vi.spyOn(editor.repository.readState().contents[unrelated.contentKey], 'payload', 'get');
  const rebuild = vi.spyOn(editor.repository as any, 'rebuildReferences');
  const snapshot = vi.spyOn(editor.repository, 'snapshot'), build = vi.spyOn(projection as any, 'build');
  noteActions(editor, source.key, {anchor:0, head:1})[0].children[3].run(); await Promise.resolve();
  const reads = vi.spyOn(editor.repository, 'residentAnnotations');
  const note = root.querySelector<HTMLElement>('.liminal-body [data-block-type="standoff-editor-block"]')!;
  editor.commands.replaceInlineRange(note.dataset.runtimeKey!, 0, 0, 'x');
  editor.repository.undo();
  expect(reads.mock.calls.filter(([key]) => key === unrelated.contentKey)).toHaveLength(0);
  editor.repository.undo(); editor.repository.redo();
  expect(snapshot).not.toHaveBeenCalled(); expect(rebuild).not.toHaveBeenCalled(); expect(build).not.toHaveBeenCalled();
  expect(unrelatedPayload).not.toHaveBeenCalled(); unrelatedPayload.mockRestore();
});

it('reopens a folded Find result, exports a renamed appendix and remaps copied note targets', async () => {
  const {editor, node, root} = setup(false);
  const source = node('p');
  noteActions(editor, source.key, {anchor: 1, head: 4})[0].children[3].run();
  await Promise.resolve();
  const panel = root.querySelector<HTMLElement>('.liminal-south')!;
  const para = panel.querySelector<HTMLElement>('[data-block-type="standoff-editor-block"]')!.dataset.runtimeKey!;
  editor.commands.replaceInlineRange(para, 0, 0, 'Supplementary evidence');
  const field = panel.querySelector('header input') as HTMLInputElement;
  field.value = 'Evidence & sources'; field.dispatchEvent(new Event('change', {bubbles:true}));
  panel.querySelector<HTMLButtonElement>('[aria-label="Close Evidence & sources"]')!.click();
  expect(panel.isConnected).toBe(false);
  const scope = resolveSearchScope(editor, source.key, 'document');
  const result = scopeNodes(editor, scope).found.find(r => r.node.key === para)!;
  expect(scopeNodes(editor, {...scope, region:'main'}).found.some(r => r.node.key === para)).toBe(false);
  expect(await revealMatch(editor, {path:result.path, ranges:[{nodeKey:para,start:0,coordinate:'cell'}]} as any)).toBe(true);
  const snapshot = captureNative(editor.repository.readState(), 'doc'), fragment = packageFragment(snapshot, 'vault');
  for (const format of ['html','markdown','text'] as const) {
    const {text} = exportFragment(fragment, format);
    expect(text).toContain('Supplementary evidence');
    expect(text).toContain(format === 'html' ? 'Evidence &amp; sources' : format === 'markdown' ? 'Evidence \\& sources' : 'Evidence & sources');
  }
  const copy = materializeFragment(fragment);
  const copied = Object.values(copy.state.contents);
  const note = copied.find(c => (c.payload.metadata as any)?.liminalNote)!;
  const anchor = copied.flatMap(c => c.payload.standoffProperties as any[] ?? []).find(p => p.type === 'liminal/note-anchor');
  expect(anchor.value).toBe(note.payload.id);
  expect(anchor.value).not.toBe((source.payload.standoffProperties as any[])[0].value);
  const bytes = new TextEncoder().encode(nativeText(snapshot));
  const profile = {title:'Essay',route:'index.html',images:false,outboundLinks:false,includeMargins:true};
  expect(publicProjection(bytes, {...profile,includeNoteSpaces:true}, 'vault').html).toContain('Supplementary evidence');
  const excluded = publicProjection(bytes, profile, 'vault');
  expect(excluded.html).not.toContain('Supplementary evidence');
  expect(excluded.diagnostics.join(' ')).toContain('Note spaces');
  const disabled = new ReactiveEditor(encodeDocument(resourceToRepository(decodeNative(bytes))), {features:{liminalSpaces:false}});
  registerCoreViews(disabled);
  const view = disabled.createView(), host = document.body.appendChild(document.createElement('div'));
  const dispose = render(() => <ReactiveTreeView editor={disabled} projection={view}/>, host);
  disposers.push(() => {dispose(); disabled.dispose();});
  expect(view.noteSources).toBeUndefined();
  const disabledSource = Object.values(view.state.nodes).find(n => n.payload.id === 'p')!;
  expect(noteActions(disabled, disabledSource.key, {anchor: 0, head: 1})).toEqual([]);
  expect(host.querySelector('.liminal-controls, .liminal-marker')).toBeNull();
  expect(host.textContent).toContain('Supplementary evidence');
  expect(disabled.encodeDocument().children?.[0].relation?.[spaceSlot('south')]).toMatchObject({metadata:{title:'Evidence & sources'}});
});

it('restores independent dimensions, fold and scroll state across native document sessions', () => {
  const {projection, node} = setup(false), key = node('page').key;
  const state = workingState(projection, key, 'persistence-test');
  state.initial.east = {open:true,extent:345,scroll:72,anchored:true,focus:'transient-occurrence'};
  state.save(state.initial);
  try {
    const fresh = setup(false);
    expect(workingState(fresh.projection, fresh.node('page').key, 'persistence-test').initial.east)
      .toEqual({open:true,extent:345,scroll:72,anchored:true});
  } finally { localStorage.removeItem('mutable.liminal.v1.' + JSON.stringify(['persistence-test','page'])); }
});

it('associates an independent note, rejects stale picker coordinates, removes individual links and undoes deletion', async () => {
  const {editor, node, root} = setup(true);
  const page=node('page'), source=node('p'), other=node('other');
  const pageFrame=root.querySelector('.reactive-page .liminal-frame')!;
  hostFor(editor,page.key)!.reveal('east');
  pageFrame.querySelector<HTMLButtonElement>('[aria-label="Add note to Right notes"]')!.click();
  await Promise.resolve();
  const noteElement=pageFrame.querySelector<HTMLElement>('[data-liminal-note]')!;
  const note=node(noteElement.dataset.liminalNote!), text=note.key;
  editor.commands.replaceInlineRange(text,0,0,'Evidence in Florence');
  const choose=(source:typeof page, anchor:number, head:number) => {
    noteActions(editor,source.key,{anchor,head})[0].children.at(-1)!.run();
    const dialog=root.querySelector<HTMLDialogElement>('dialog')!;
    const input=dialog.querySelector<HTMLInputElement>('input')!;
    input.value='Florence'; input.dispatchEvent(new Event('input',{bubbles:true}));
    expect(dialog.querySelector('li')!.textContent).toContain('Right notes');
    dialog.querySelector<HTMLButtonElement>('li button')!.click();
  };
  choose(source,1,3); choose(other,0,0);
  expect(noteElement.textContent).toContain('Referent 1 of 2');
  const snapshots=vi.spyOn(editor.repository,'snapshot');
  root.querySelectorAll<HTMLButtonElement>('.liminal-marker')[1].click(); await Promise.resolve();
  expect(noteElement.textContent).toContain('Referent 2 of 2');
  noteElement.querySelector<HTMLButtonElement>('[aria-expanded]')!.click();
  const options=noteElement.querySelector<HTMLSelectElement>('[aria-label="Select referent"]')!;
  expect(options.options[1].textContent).toContain('Page 1 · Other');
  options.selectedIndex=0; options.dispatchEvent(new Event('change',{bubbles:true}));
  await vi.waitFor(() => expect(editor.focus.state.focusedKey).toBe(source.key));
  noteElement.querySelector<HTMLButtonElement>('[aria-label="Next referent"]')!.click();
  noteElement.querySelector<HTMLButtonElement>('[aria-label="Previous referent"]')!.click();
  noteElement.querySelector<HTMLButtonElement>('[aria-label="Next referent"]')!.click();
  await vi.waitFor(() => expect(editor.focus.state.focusedKey).toBe(other.key));
  noteElement.querySelector<HTMLButtonElement>('[aria-label="Remove selected referent"]')!.click();
  expect(other.payload.standoffProperties).toHaveLength(0);
  expect(source.payload.standoffProperties).toHaveLength(1);
  editor.repository.undo(); expect(other.payload.standoffProperties).toHaveLength(1);
  const actions=noteActions(editor,source.key,{anchor:1,head:1});
  actions[0].children.at(-1)!.run();
  editor.commands.replaceInlineRange(source.key,0,0,'!');
  root.querySelector<HTMLButtonElement>('dialog li button')!.click();
  expect(root.querySelector('dialog [role="alert"]')?.textContent).toContain('changed');
  root.querySelector<HTMLButtonElement>('dialog header button')!.click();
  const click=(name:string)=>[...noteElement.querySelectorAll('button')].find(b=>b.textContent===name)!.click();
  click('Delete note…'); click('Delete note');
  expect(node(noteElement.dataset.liminalNote!)).toBeUndefined();
  expect(other.payload.standoffProperties).toHaveLength(0);
  expect(source.payload.standoffProperties).toHaveLength(0);
  editor.repository.undo();
  expect(editor.mounts.get(text)?.captureText?.()).toBe('Evidence in Florence');
  expect(other.payload.standoffProperties).toHaveLength(1);
  editor.repository.redo(); expect(node(noteElement.dataset.liminalNote!)).toBeUndefined();
  expect(snapshots).not.toHaveBeenCalled();
});

it('shares note edits and preserves independent navigation, dimensions, scrolling and fold state in two occurrences', async () => {
  const {editor,root,node}=setup(false), second=editor.createView('second-occurrence');
  const host=document.body.appendChild(document.createElement('div'));
  const dispose=render(()=><ReactiveTreeView editor={editor} projection={second}/>,host);
  disposers.push(dispose);
  editor.crossText.enable(true);
  noteActions(editor,node('p').key,{anchor:1,head:2})[0].children[2].run();
  noteActions(editor,node('other').key,{anchor:1,head:2})[0].children.at(-1)!.run();
  root.querySelector<HTMLButtonElement>('dialog li button')!.click(); await Promise.resolve();
  expect(host.querySelector('.liminal-east')).toBeNull();
  host.querySelectorAll<HTMLButtonElement>('.liminal-marker')[1].click(); await Promise.resolve();
  expect(root.querySelector('.liminal-item')!.textContent).toContain('Referent 1 of 2');
  expect(host.querySelector('.liminal-item')!.textContent).toContain('Referent 2 of 2');
  const pane=host.querySelector<HTMLElement>('.liminal-east')!;
  const flow=pane.querySelector<HTMLElement>('[data-block-type="standoff-editor-block"]')!;
  expect(editor.focus.state.focusedKey).toBe(flow.dataset.runtimeKey);
  editor.commands.replaceInlineRange(flow.dataset.runtimeKey!,0,0,'Shared edit');
  expect(root.querySelector('.liminal-item')!.textContent).toContain('Shared edit');
  const slider=pane.querySelector<HTMLInputElement>('input[type=range]')!;
  slider.value='370';slider.dispatchEvent(new Event('input',{bubbles:true}));
  expect(root.querySelector<HTMLInputElement>('.liminal-east input[type=range]')!.value).not.toBe('370');
  const body=pane.querySelector<HTMLElement>('.liminal-body')!;
  body.scrollTop=11;body.dispatchEvent(new Event('scroll'));
  expect(root.querySelector<HTMLElement>('.liminal-east .liminal-body')!.scrollTop).toBe(0);
  pane.querySelector<HTMLButtonElement>('[aria-label^="Close"]')!.click();
  expect(host.querySelector('.liminal-east')).toBeNull();expect(root.querySelector('.liminal-east')).toBeTruthy();
});

it('keeps unknown relations, empty principal Pages and shared anchor targets through duplication and partial clipboard import', async () => {
  const {serializeSelection}=await import('../../interchange/serializer');
  const {addNote,associateNote}=await import('./commands');
  const {editor,node}=setup(false),p=node('p'), page=node('page');
  const selection=()=>({key:p.key,revision:editor.repository.readState().contents[p.contentKey].revision,anchor:1,head:3});
  const id=addNote(editor,page,'south',[selection()]);
  associateNote(editor,page,'south',node(id).key,[{...selection(),anchor:0,head:0}]);
  const state=editor.repository.readState(), pkg=packageFragment(captureNative(state,'doc'),'vault');
  const duplicate=Object.values(materializeFragment(pkg).state.contents);
  const newNote=duplicate.find(c=>(c.payload.metadata as any)?.liminalNote)!;
  const points=duplicate.flatMap(c=>c.payload.standoffProperties as any[]??[]).filter(p=>p.type==='liminal/note-anchor');
  expect(points.map(p=>p.value)).toEqual([newNote.payload.id,newNote.payload.id]);
  expect(newNote.payload.id).not.toBe(id);
  const fragment=serializeSelection(state,[{placementKey:p.placementKey}],{cavernId:'vault',resourceId:'doc'});
  const partial=Object.values(materializeFragment(fragment,{cavernId:'elsewhere'}).state.contents)
    .flatMap(c=>c.payload.standoffProperties as any[]??[]);
  expect(partial).toHaveLength(2);expect(partial.every(a=>a.type==='mutable/opaque-property')).toBe(true);
  const dto=editor.encodeDocument();
  const original=dto.children![0];original.children=[];original.relation!['custom:opaque']={data:[7,'older']};
  const disabled=new ReactiveEditor(dto,{features:{liminalSpaces:false}});
  try {
    const bytes=new TextEncoder().encode(nativeText(captureNative(disabled.repository.readState(),'doc')));
    const restored=encodeDocument(resourceToRepository(decodeNative(bytes)));
    expect(restored.children![0]).toMatchObject({children:[],relation:{'custom:opaque':{data:[7,'older']},'liminal:south':{children:[{id}]}}});
  } finally {disabled.dispose();}
});

it.each(['Page', 'Document'])('removes incoming anchors with a subtree-only %s note deletion and restores both on Undo', owner => {
  const {editor: author, node} = setup(false);
  const sourceNode = node('p');
  addNote(author, node(owner === 'Page' ? 'page' : 'doc'), 'south', [{key:sourceNode.key, anchor:0, head:1,
    revision:author.repository.readState().contents[sourceNode.contentKey].revision}]);
  const dto = author.encodeDocument();
  dto.children!.push({id:'another-page', type:'page-block', children:[{id:'unrelated-paragraph', type:'standoff-editor-block', text:'Unrelated'}]});
  const editor = new ReactiveEditor(dto);
  disposers.push(() => editor.dispose());
  const full = editor.createView();
  const note = Object.values(full.state.nodes).find(n => (n.payload.metadata as {liminalNote?: boolean})?.liminalNote)!;
  const source = Object.values(full.state.nodes).find(n => n.payload.id === 'p')!;
  const peer = Object.values(full.state.nodes).find(n => n.payload.id === 'unrelated-paragraph')!;
  const placement = note.placementKey, sourceKey = source.contentKey;
  editor.disposeView(full);
  const subtree = editor.createView('note-only', placement);
  const peerRecord = editor.repository.readState().contents[peer.contentKey];
  const originalPayload = peerRecord.payload;
  const peerPayload = vi.spyOn(peerRecord, 'payload', 'get').mockReturnValue(originalPayload);
  const snapshot = vi.spyOn(editor.repository, 'snapshot');
  editor.commands.remove(subtree.state.rootKey);
  if (owner === 'Page') expect(peerPayload).not.toHaveBeenCalled();
  expect(snapshot).not.toHaveBeenCalled();
  peerPayload.mockRestore();
  expect(editor.repository.readState().placements[placement]).toBeUndefined();
  expect(editor.repository.readState().contents[sourceKey].payload.standoffProperties).toHaveLength(0);
  editor.repository.undo();
  expect(editor.repository.readState().placements[placement]).toBeDefined();
  expect(editor.repository.readState().contents[sourceKey].payload.standoffProperties).toHaveLength(1);
});


it.each([false, true])('places the first toolbar note on a Page in a flat Document with one Undo (compact=%s)', async compact => {
  const {editor, root, node, projection} = setup(compact, true, true);
  const toolbar = document.body.appendChild(document.createElement('div'));
  disposers.push(render(() => <DocumentStyleBar editor={editor} scopeKey={projection.state.rootKey} />, toolbar));
  const doc = node('doc'), source = node('p'), original = [source.placementKey, node('other').placementKey];
  const snapshot = vi.spyOn(editor.repository, 'snapshot');
  editor.focus.request(source.key);
  editor.mounts.get(source.key)!.restoreInlineSelection!({anchor: 3, head: 1});
  editor.focus.adopt(doc.key);
  toolbar.querySelector<HTMLButtonElement>('[aria-label="Add footnote"]')!.click();
  await vi.waitFor(() => expect(root.querySelector('.liminal-south .reactive-standoff-flow')).toBe(document.activeElement));
  const page = projection.parentOf(node('p').key)!;
  expect(page.viewType).toBe('page-block');
  expect(page.children.map(k => projection.node(k)!.placementKey)).toEqual(original);
  const space = projection.node(page.ownedRelations[spaceSlot('south')])!;
  expect(node('p').payload.standoffProperties).toMatchObject([{start: 1, end: 2, value: projection.node(space.children[0])!.payload.id}]);
  expect(editor.mounts.get(node('p').key)!.root.querySelector('.liminal-marker')?.getAttribute('data-label')).toBe('F1');
  expect(doc.ownedRelations[spaceSlot('south')]).toBeUndefined();
  expect(snapshot).not.toHaveBeenCalled();
  editor.repository.undo();
  expect(doc.children.map(k => projection.node(k)!.placementKey)).toEqual(original);
  expect(node('p').payload.standoffProperties ?? []).toHaveLength(0);
  editor.repository.redo();
  expect(projection.parentOf(node('p').key)?.ownedRelations[spaceSlot('south')]).toBeTruthy();
  expect(root.querySelector('.liminal-marker')?.getAttribute('data-label')).toBe('F1');
});

it.each([false, true])('uses the four toolbar shortcuts and leaves ordinary space paragraphs unnumbered (compact=%s)', async compact => {
  const {editor, root, node, projection} = setup(compact);
  const toolbar = document.body.appendChild(document.createElement('div'));
  disposers.push(render(() => <DocumentStyleBar editor={editor} scopeKey={projection.state.rootKey} />, toolbar));
  const source = node('p'), page = node('page');
  const sourceMount = editor.mounts.get(source.key)!;
  for (const [edge, label, glyph] of [
    ['south', 'Add footnote', 'F+'], ['north', 'Add headnote', 'H+'],
    ['west', 'Add left note', 'L+'], ['east', 'Add right note', 'R+'],
  ] as const) {
    editor.focus.request(source.key);
    sourceMount.restoreInlineSelection!({anchor:1, head:edge === 'south' ? 3 : 1});
    const button = toolbar.querySelector<HTMLButtonElement>('[aria-label="' + label + '"]')!;
    expect(button.textContent).toBe(glyph);
    button.click();
    await Promise.resolve();
    const space = projection.node(page.ownedRelations[spaceSlot(edge)])!;
    const note = projection.node(space.children[0])!;
    expect(note.viewType).toBe('standoff-editor-block');
    expect(editor.focus.state.focusedKey).toBe(note.key);
    expect((source.payload.standoffProperties as any[]).at(-1)).toMatchObject({
      value:note.payload.id, start:1, end:edge === 'south' ? 2 : 1,
    });
  }
  expect(sourceMount.captureText!()).toBe('a😀bc');
  toolbar.querySelector<HTMLButtonElement>('[aria-label="Drawers"]')!.click();
  toolbar.querySelector<HTMLButtonElement>('[data-kind="south"]')!.click();
  const panel = root.querySelector('.liminal-south')!;
  panel.querySelector<HTMLButtonElement>('[aria-label="Write in Footnotes"]')!.click();
  await Promise.resolve();
  const space = projection.node(page.ownedRelations[spaceSlot('south')])!;
  const note = projection.node(space.children[0])!, prose = projection.node(space.children[1])!;
  expect(editor.focus.state.focusedKey).toBe(prose.key);
  editor.commands.replaceInlineRange(prose.key, 0, 0, 'Unnumbered prose');
  panel.querySelector<HTMLButtonElement>('.liminal-write')!.click();
  expect(space.children).toHaveLength(2);
  editor.commands.replaceInlineRange(note.key, 0, 0, 'Footnote');
  const slice = serializeSelection(editor.repository.readState(), [{placementKey: note.placementKey, start: 0, end: 4}]);
  expect((slice.blocks[0].data.metadata as any)?.liminalNote).toBeUndefined();
  editor.commands.replaceAcrossBlocks([{placementKey: note.placementKey, start: 4, end: 4}], '\n');
  expect(panel.querySelectorAll('[data-liminal-note]')).toHaveLength(1);
  editor.repository.undo();
  editor.commands.splitStandoff(note.key, 4);
  editor.commands.insertEmptyStandoffSibling(note.key, 'before');
  expect(panel.querySelectorAll('[data-liminal-note]')).toHaveLength(1);
  expect(panel.querySelector('.liminal-backlink')!.textContent).toBe('F1');
  expect(() => editor.commands.joinStandoff(space.children[0], note.key)).toThrow('Delete note');
  editor.repository.undo();
  editor.repository.undo();
  const saved = encodeDocument(resourceToRepository(decodeNative(new TextEncoder().encode(nativeText(captureNative(editor.repository.readState(), 'doc'))))));
  const children = (saved.children![0].relation![spaceSlot('south')] as any).children;
  expect(children.map((block: any) => [block.text, !!block.metadata?.liminalNote])).toEqual([['Footnote', true], ['Unnumbered prose', false]]);
});


it.each([false, true])('keeps inline markers outside authored coordinates while typing and undoing (direct=%s)', async direct => {
  const {editor, root, node} = setup(true, direct);
  const source = node('p'), mount = editor.mounts.get(source.key)!, flow = mount.focusElement;
  const add = (edge: number, at: number) => noteActions(editor, source.key, {anchor:at, head:at})[0].children[edge].run();
  add(3, 0); add(0, 2); add(1, 2); add(2, 4);
  await Promise.resolve();
  const markers = () => [...flow.querySelectorAll<HTMLButtonElement>('.liminal-marker')];
  expect(markers().map(b => b.dataset.label)).toEqual(['F1','H1','L1','R1']);
  expect(markers()[0]).toBe(flow.firstElementChild);
  expect(markers()[1].previousElementSibling?.textContent).toBe('😀');
  expect(markers()[3]).toBe(flow.lastElementChild);
  expect(root.querySelector('.liminal-controls')).toBeNull();
  expect(mount.captureText!()).toBe('a😀bc');
  const unrelated = vi.spyOn(editor.repository,'snapshot');
  const geometry = vi.spyOn(editor.mounts.get(node('other').key)!.focusElement,'getBoundingClientRect');
  const retained = markers()[1];
  editor.commands.replaceInlineRange(source.key,1,1,'z');
  expect(markers()[1]).toBe(retained);
  expect(retained.previousElementSibling?.textContent).toBe('😀');
  expect(mount.captureText!()).toBe('az😀bc');
  for (let at=0; at<=5; at++) {
    mount.restoreInlineSelection!({anchor:at,head:at});
    expect(mount.captureInlineSelection!()).toEqual({anchor:at,head:at});
  }
  editor.repository.undo();
  expect(mount.captureText!()).toBe('a😀bc');
  expect(unrelated).not.toHaveBeenCalled();
  expect(geometry).not.toHaveBeenCalled();
});


it.each([false, true])('retains a start-of-paragraph point on an empty editor (direct=%s)', async direct => {
  const {editor, node} = setup(true, direct), source = node('other');
  const mount = editor.mounts.get(source.key)!;
  editor.commands.replaceInlineRange(source.key,0,5,'');
  noteActions(editor, source.key, {anchor:0,head:0})[0].children[3].run();
  await Promise.resolve();
  const marker = () => mount.focusElement.querySelector<HTMLButtonElement>('.liminal-marker');
  expect(marker()?.dataset.label).toBe('F1');
  expect(mount.captureText!()).toBe('');
  editor.commands.replaceInlineRange(source.key,0,0,'x');
  expect(marker()?.dataset.label).toBe('F1');
  expect(mount.captureText!()).toBe('x');
  editor.repository.undo();
  expect(marker()?.dataset.label).toBe('F1');
  expect(mount.captureText!()).toBe('');
});


it('anchors a backwards native selection across paragraphs at its reading-order endpoint', async () => {
  const {editor, root, node, projection} = setup(true);
  editor.crossText.enable(false);
  const first = node('p'), last = node('other');
  const bar = document.body.appendChild(document.createElement('div'));
  disposers.push(render(() => <DocumentStyleBar editor={editor} scopeKey={projection.state.rootKey} />, bar));
  editor.focus.request(last.key);
  const a = editor.mounts.get(last.key)!.inlineBoundary!(2), h = editor.mounts.get(first.key)!.inlineBoundary!(1);
  document.getSelection()!.setBaseAndExtent(a.node,a.offset,h.node,h.offset);
  bar.querySelector<HTMLButtonElement>('[aria-label="Add footnote"]')!.click();
  await Promise.resolve();
  expect(root.querySelectorAll('.liminal-marker')).toHaveLength(1);
  const marker = editor.mounts.get(last.key)!.focusElement.querySelector('.liminal-marker')!;
  expect(marker.previousElementSibling?.textContent).toBe('t');
  root.querySelector<HTMLButtonElement>('.liminal-backlink')!.click();
  await vi.waitFor(() => expect(editor.crossText.range()?.anchor).toMatchObject({occurrenceKey:first.key,boundary:{index:1}}));
  expect(editor.crossText.range()?.head).toMatchObject({occurrenceKey:last.key,boundary:{index:2}});
});
