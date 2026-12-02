import { afterEach, expect, it, vi } from 'vitest';
import { render } from 'solid-js/web';
import { ReactiveEditor } from '../reactive-editor/editor';
import { ReactiveTreeView } from './reactive-tree-view';
import { registerCoreViews } from './register-core-views';
import { unwrite, detach } from '../features/ghosts/commands';
import { ghostMetadata } from '../features/ghosts/model';
import { edges } from '../features/liminal/model';
import type { ExistingBlockDto, JsonObject } from '../block-tree/types';

const cleanups: (() => void)[] = [];
afterEach(() => { cleanups.splice(0).reverse().forEach(f => f()); document.body.replaceChildren(); localStorage.clear(); });
const paragraph = (id: string, text: string) => ({ id, type: 'standoff-editor-block', text });
function fixture(tabs = false) {
  const pages = ['a','b'].map(id => ({id, type:'page-block', children:[paragraph(id + '-text', id + ' passage')],
    relation: Object.fromEntries(edges.map(edge => ['liminal:' + edge, {type:'container-block', children:[paragraph(id + edge, id + ' ' + edge)]}]))}));
  const doc: ExistingBlockDto = {id:'doc',type:'document-block',children:tabs?[{id:'tabs',type:'document-tab-row-block',children:pages.map(p=>({
    id:p.id+'-tab',type:'document-tab-block',metadata:{name:p.id,active:p.id==='a'},children:[p]}))}]:pages};
  const editor = new ReactiveEditor({type:'document-window-block',children:[doc]});
  registerCoreViews(editor);
  const projection = editor.createView('drawer-test'), host = document.body.appendChild(document.createElement('div'));
  const dispose = render(() => <ReactiveTreeView editor={editor} projection={projection}/>, host);
  cleanups.push(() => { dispose(); editor.dispose(); });
  const node = (id: string) => Object.values(projection.state.nodes).find(n => n.payload.id === id)!;
  const picker = host.querySelector<HTMLButtonElement>('button[aria-label=Drawers]')!;
  const choose = (kind: string) => { picker.click(); host.querySelector<HTMLButtonElement>(kind ? '[data-kind="'+kind+'"]' : '.drawer-close-all')!.click(); };
  const layer = () => host.querySelector<HTMLElement>('.liminal-frame.liminal-open,.page-drawer-layer:has(.page-drawer-panel)');
  return {editor,host,node,picker,choose,layer};
}

it('docks one page-owned drawer at the chosen edge without a content edit or a second note mount', async () => {
  const {editor,host,node,picker,choose,layer} = fixture();
  picker.click();
  expect([...host.querySelectorAll('[role=menuitemcheckbox]')].map(o=>o.getAttribute('data-kind'))).toEqual([...edges,'ghosts']);
  picker.click();
  expect(picker.dataset.drawer).toBe('');
  editor.focus.request(node('b-text').key);
  const principal = editor.mounts.get(node('b-text').key);
  const revision = editor.repository.state.revision;
  const snapshot = vi.spyOn(editor.repository,'snapshot');
  for (const edge of edges) {
    choose(edge);
    expect(layer()?.querySelector<HTMLElement>('.semantic-drawer')?.dataset.edge).toBe(edge);
    expect(layer()?.querySelector('.liminal-panel')?.textContent).toContain('b ' + edge);
    expect(layer()?.querySelector('.liminal-panel')?.textContent).not.toContain('a ' + edge);
    expect(host.querySelectorAll('.semantic-drawer')).toHaveLength(1);
    expect(host.querySelectorAll('[data-block-id="b'+edge+'"]')).toHaveLength(1);
    expect(host.querySelector('.liminal-frame.liminal-open > .liminal-principal')).toBeTruthy();
    expect(editor.mounts.get(node('b-text').key)).toBe(principal);
  }
  expect(editor.repository.state.revision).toBe(revision);
  expect(snapshot).not.toHaveBeenCalled();
  choose('');
  await vi.waitFor(() => expect(layer()).toBeNull());
  choose('south'); editor.focus.request(node('a-text').key);
  expect(layer()).toBeNull();
  choose('south'); expect(layer()?.textContent).toContain('a south');
});

it('switches to the visible page tab even when its editor has not been focused', () => {
  const {editor,host,node,choose,layer,picker} = fixture(true);
  editor.focus.request(node('a-text').key); choose('west');
  const tab = [...host.querySelectorAll<HTMLButtonElement>('[role=tab]')].find(t=>t.textContent?.trim()==='b')!;
  tab.click();
  expect(picker.dataset.drawer).toBe('');
  choose('west'); expect(layer()?.textContent).toContain('b west');
});

it('limits Ghosts to this page, including detached and nested passages, with bounded work on typing', () => {
  const {editor,node,choose,layer} = fixture();
  const a = node('a-text'), b = node('b-text');
  const first = unwrite(editor,a.key,{anchor:2,head:4});
  const outer = unwrite(editor,a.key,{anchor:0,head:4});
  const second = unwrite(editor,b.key,{anchor:1,head:3});
  const anchor = (b.payload.standoffProperties as JsonObject[]).find(p=>p.value===second)!;
  detach(editor,b.key,String(anchor.id));
  expect(ghostMetadata(node(second).payload)?.sourcePageId).toBe('b');
  const ids = () => [...layer()!.querySelectorAll<HTMLElement>('.ghost-card')].map(el=>el.dataset.ghostId);
  editor.focus.request(a.key); choose('ghosts');
  expect(ids()).toEqual([first,outer]);
  const firstCard = layer()!.querySelector('.ghost-card');
  const snapshot = vi.spyOn(editor.repository,'snapshot');
  const read = vi.spyOn(editor.repository.readState().contents[node(second).contentKey], 'payload', 'get');
  editor.commands.replaceInlineRange(a.key,1,1,'x');
  expect(snapshot).not.toHaveBeenCalled(); expect(read).not.toHaveBeenCalled();
  expect(layer()!.querySelector('.ghost-card')).toBe(firstCard);
  read.mockRestore(); snapshot.mockRestore();
  editor.focus.request(b.key); choose('ghosts'); expect(ids()).toEqual([second]);
});

it('edits the selected page through its existing note commands and can undo the edit', async () => {
  const {editor,node,choose,layer} = fixture();
  editor.focus.request(node('b-text').key); choose('south');
  const aNotes = node('a').ownedRelations['liminal:south'];
  const bNotes = node('b').ownedRelations['liminal:south'];
  layer()!.querySelector<HTMLButtonElement>('[aria-label="Add note to Footnotes"]')!.click();
  await Promise.resolve();
  expect(editor.node(aNotes)?.children).toHaveLength(1);
  expect(editor.node(bNotes)?.children).toHaveLength(2);
  expect(layer()!.contains(editor.mounts.get(editor.focus.state.focusedKey!)!.root)).toBe(true);
  editor.repository.undo();
  expect(editor.node(bNotes)?.children).toHaveLength(1);
});


it('opens the clicked anchor’s page directly and highlights only the hovered passage’s diamond', () => {
  const { editor, host, node, picker, choose, layer } = fixture();
  const a = node('a-text'), b = node('b-text');
  unwrite(editor, a.key, { anchor: 0, head: 1 });
  const first = unwrite(editor, b.key, { anchor: 0, head: 1 });
  const second = unwrite(editor, b.key, { anchor: 3, head: 5 });
  const markers = editor.mounts.get(b.key)!.root.querySelectorAll<HTMLButtonElement>('.ghost-marker');
  editor.focus.request(a.key);
  expect(host.querySelector('.ghost-drawer')).toBeNull();
  markers[1].click();
  expect(picker.dataset.drawer).toBe('ghosts');
  expect(layer()?.querySelectorAll('.ghost-card')).toHaveLength(2);
  expect(editor.focus.state.focusedKey).toBe(node(second).key);
  layer()!.querySelector<HTMLInputElement>('input[type="search"]')!.focus();
  const passage = layer()!.querySelector<HTMLElement>(`[data-ghost-id="${second}"]`)!;
  const snapshot = vi.spyOn(editor.repository, 'snapshot');
  const revision = editor.repository.state.revision;
  passage.dispatchEvent(new Event('pointerenter'));
  expect(markers[1].hasAttribute('data-semantic-highlight')).toBe(true);
  expect(host.querySelectorAll('.ghost-marker[data-semantic-highlight]')).toHaveLength(1);
  passage.dispatchEvent(new Event('pointerleave'));
  expect(host.querySelector('.ghost-marker[data-semantic-highlight]')).toBeNull();
  passage.dispatchEvent(new Event('pointerenter'));
  choose('north');
  expect(host.querySelector('.ghost-marker[data-semantic-highlight]')).toBeNull();
  markers[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(picker.dataset.drawer).toBe('ghosts');
  expect(editor.focus.state.focusedKey).toBe(node(first).key);
  expect(snapshot).not.toHaveBeenCalled();
  expect(editor.repository.state.revision).toBe(revision);
});

it('retains the native footnote editor on collapse, restores preferred height, and honours the clicked reference', async () => {
  const {editor,node,host,choose,layer,picker} = fixture();
  const {addNote} = await import('../features/liminal/commands');
  const source = node('b-text');
  const note = addNote(editor,node('b'),'south',[{key:source.key,anchor:0,head:2,revision:editor.repository.readState().contents[source.contentKey].revision}]);
  editor.focus.request(node('a-text').key);
  const marker = editor.mounts.get(source.key)!.root.querySelector<HTMLButtonElement>('.liminal-marker')!;
  const revision = editor.repository.state.revision;
  marker.click(); await Promise.resolve();
  expect(picker.dataset.drawer).toBe('south');
  const panel = layer()!.querySelector<HTMLElement>('.semantic-drawer')!;
  const row = panel.querySelector<HTMLElement>('[data-liminal-note]')!;
  expect(row.dataset.liminalNote).toBe(note);
  const mount = editor.mounts.get(node(note).key);
  panel.querySelector<HTMLButtonElement>('[aria-label="Collapse Footnotes"]')!.click();
  expect(panel.querySelector('.semantic-content')!.hasAttribute('hidden')).toBe(true);
  expect(editor.mounts.get(node(note).key)).toBe(mount);
  marker.dispatchEvent(new Event('pointerenter'));
  expect(panel.querySelector('header')!.hasAttribute('data-semantic-highlight')).toBe(true);
  marker.click(); await Promise.resolve();
  expect(panel.querySelector('.semantic-content')!.hasAttribute('hidden')).toBe(false);
  const slider = panel.querySelector<HTMLInputElement>('[aria-label="Resize Footnotes"]')!;
  slider.value = '246'; slider.dispatchEvent(new Event('input',{bubbles:true})); slider.dispatchEvent(new Event('change',{bubbles:true}));
  choose('north'); choose('south');
  expect(layer()!.querySelector<HTMLInputElement>('[aria-label="Resize Footnotes"]')!.value).toBe('246');
  expect(editor.repository.state.revision).toBe(revision);
  expect(host.querySelectorAll('.semantic-drawer')).toHaveLength(1);
});

it('uses only related endpoints for a sustained hover and performs no thread measurement on idle typing', async () => {
  const {editor,node,choose,layer} = fixture();
  const source = node('a-text');
  const first = unwrite(editor,source.key,{anchor:1,head:2});
  unwrite(editor,source.key,{anchor:3,head:4});
  editor.focus.request(source.key); choose('ghosts');
  const [marker,other] = editor.mounts.get(source.key)!.root.querySelectorAll<HTMLButtonElement>('.ghost-marker');
  const unrelated = vi.spyOn(other.firstElementChild!,'getBoundingClientRect'), linked = vi.spyOn(marker.firstElementChild!,'getBoundingClientRect');
  const snapshot = vi.spyOn(editor.repository,'snapshot');
  editor.commands.replaceInlineRange(source.key,0,0,'Z');
  expect(linked).not.toHaveBeenCalled(); expect(unrelated).not.toHaveBeenCalled();
  const row = layer()!.querySelector<HTMLElement>(`[data-ghost-id="${first}"]`)!;
  const focus = editor.focus.state.focusedKey;
  const revision = editor.repository.state.revision;
  row.dispatchEvent(new Event('pointerenter'));
  expect(marker.hasAttribute('data-semantic-highlight')).toBe(true);
  expect(linked).not.toHaveBeenCalled();
  await vi.waitFor(()=>expect(linked).toHaveBeenCalled());
  expect(unrelated).not.toHaveBeenCalled();
  row.dispatchEvent(new Event('pointerleave'));
  marker.focus();
  expect(row.hasAttribute('data-semantic-highlight')).toBe(true);
  marker.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  expect(row.hasAttribute('data-semantic-highlight')).toBe(false);
  expect(editor.focus.state.focusedKey).toBe(focus);
  expect(snapshot).not.toHaveBeenCalled(); expect(editor.repository.state.revision).toBe(revision);
});
