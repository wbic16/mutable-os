import type { LiminalEdge } from '../liminal/model';
import { DrawerIcon } from './icon';
import { createEffect, createSignal, createUniqueId, onMount, onCleanup, Show, type JSX } from 'solid-js';
import { preferredExtent, savePreference, threadPreferences as prefs } from './preferences';
import type { DrawerInteraction } from './interaction';
import { SemanticThreadLayer } from './thread-layer';
import './view.css';

export function SemanticDrawer(props: {
  title: string; count: number; settingsKey: string; initialSize?: number; edge?: LiminalEdge; scope: DrawerInteraction; class: string;
  onSideExtent?(width:number):void; close(): void; actions?: JSX.Element; settings?: JSX.Element; children: JSX.Element;
  onEntry?(root: HTMLElement, previous: EventTarget | null): void; focusControl?(button: HTMLButtonElement): void;
}) {
  const id = createUniqueId();
  const edge = props.edge ?? 'south';
  const side = edge === 'west' || edge === 'east';
  const axis = side ? 'width' : 'height';
  const sign = edge === 'north' || edge === 'west' ? 1 : -1;
  const minimum = side ? 180 : 90;
  const preferred = preferredExtent(props.settingsKey,axis,0);
  const [extent,setExtent] = createSignal(preferred || props.initialSize || 312);
  const [maximized, maximize] = createSignal(false), [notice,setNotice] = createSignal('');
  const [expanded, expand] = props.scope.expanded;
  const [root, setRoot] = createSignal<HTMLElement>();
  let content!: HTMLDivElement, menu!: HTMLDetailsElement, settings!: HTMLDivElement;
  let start: { at: number; size: number; scale: number; max: number } | undefined;
  const limit = () => {
    const host = root()?.closest<HTMLElement>('.page-drawer-layer,.liminal-frame');
    const availableHeight = host?.classList.contains('liminal-frame') ? innerHeight * .76 : host?.clientHeight || innerHeight;
    return Math.max(minimum, side ? (host?.clientWidth || innerWidth)-110 : availableHeight-80);
  };
  const resize = (value: number) => {
    expand(true); maximize(false); setExtent(Math.min(start?.max ?? limit(),Math.max(minimum,value)));
  };
  const save = () => savePreference(props.settingsKey + '.' + axis, String(extent()));
  onMount(() => {
    const host = root()!.closest<HTMLElement>('.page-drawer-panel,.liminal-frame')!;
    const variable = host.classList.contains('liminal-frame') ? '--semantic-'+edge : '--semantic-extent';
    createEffect(() => {
      const size = !expanded() ? 48 : maximized() ? (side ? innerWidth : innerHeight) : extent();
      if(side)props.onSideExtent?.(size);
      host.style.setProperty(variable, size+'px');
    });
    if (!preferred && props.edge && !side) queueMicrotask(()=>{if(host.isConnected && root()?.isConnected)fitContent(false);});
    const outside = (e: PointerEvent) => { if (menu.open && !menu.contains(e.target as Node)) menu.open = false; };
    document.addEventListener('pointerdown', outside,true);
    onCleanup(() => { document.removeEventListener('pointerdown',outside,true); host.style.removeProperty(variable); expand(true); });
  });
  const fitContent = (persist = true) => {
    expand(true);
    const notes = content.querySelector<HTMLElement>('.liminal-body');
    if (side) { resize(props.initialSize ?? 270); save(); return; }
    if (notes && props.edge) {
      const cards = [...notes.children].filter(el => el.classList.contains('liminal-item'));
      const natural = Math.max(0,...cards.map(el => (el as HTMLElement).offsetHeight));
      resize(Math.min(Math.max(95,natural+76),limit())); if(persist)save(); return;
    }
    const scrollport = notes ?? content;
    const last = notes?.querySelector<HTMLElement>('.liminal-item:nth-last-child(2)') ?? content.lastElementChild;
    if (!last) return;
    const box = scrollport.getBoundingClientRect();
    const scale = box.height / scrollport.offsetHeight || 1;
    const extent = (last.getBoundingClientRect().bottom - box.top) / scale + scrollport.scrollTop;
    resize(Math.ceil(extent + (notes ? 78 : 54))); save();
  };
  const placeSettings = () => {
    if (!settings?.isConnected || !settings.showPopover) return;
    if (!menu.open) { settings.hidePopover(); return; }
    settings.showPopover();
    const anchor = menu.getBoundingClientRect();
    const box = settings.getBoundingClientRect();
    const top = anchor.bottom+box.height+4 <= innerHeight ? anchor.bottom+3 : Math.max(4,anchor.top-box.height-3);
    settings.style.top=top+'px';
    settings.style.left=Math.max(4,Math.min(anchor.right-box.width,innerWidth-box.width-4))+'px';
  };
  const finish = () => { if (start) { start=undefined; save(); } };
  return <section ref={setRoot} class={'semantic-drawer ' + props.class} aria-label={props.title} data-collapsed={!expanded()} data-edge={edge}
    onPointerDown={e=>props.onEntry?.(e.currentTarget, document.activeElement)} onFocusIn={e=>props.onEntry?.(e.currentTarget,e.relatedTarget)}>
    <button type="button" class="semantic-resize" aria-label={'Adjust ' + props.title + ' '+axis} title="Drag to resize or double-click to fit"
      onPointerDown={e=>{
        if (e.button!==0) return;
        const el=root()!, r=el.getBoundingClientRect();
        const size = side ? el.offsetWidth : el.offsetHeight;
        start={at:side ? e.clientX : e.clientY,size,scale:r[axis]/size || 1,max:limit()};
        e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault();
      }} onPointerMove={e=>{if(start) resize(start.size+sign*((side?e.clientX:e.clientY)-start.at)/start.scale);}}
      onPointerUp={finish} onLostPointerCapture={finish}
      onDblClick={()=>fitContent()}
      onKeyDown={e=>{const keys=side?['ArrowLeft','ArrowRight']:['ArrowUp','ArrowDown']; if(keys.includes(e.key)){e.preventDefault();resize(extent()+sign*(e.key===keys[0]?-24:24));save();}}}/>
    <header class="semantic-header">
      <DrawerIcon/><h3>{props.title}</h3><span class="semantic-count">{props.count}</span>
      <div class="semantic-actions">{props.actions}
        <details ref={menu} class="semantic-settings" onToggle={placeSettings} onKeyDown={e=>{if(e.key==='Escape' && menu.open){e.stopPropagation();menu.open=false;menu.querySelector('summary')!.focus();}}}>
          <summary title="Drawer settings" aria-label={props.title+' settings'}>⚙</summary>
          <div ref={settings} popover="manual">{props.settings}
            <label>{side?'Width':'Height'} <input type="range" min={minimum} max={Math.max(extent(),Math.min(900,side?innerWidth:innerHeight))} step="1" aria-label={'Resize '+props.title}
              value={extent()} onInput={e=>resize(e.currentTarget.valueAsNumber)} onChange={save}/></label>
            <label><input type="checkbox" checked={prefs.threads.get()} onChange={e=>prefs.threads.set(e.currentTarget.checked)}/>Semantic threads</label>
            <label><input type="checkbox" checked={prefs.highlights.get()} onChange={e=>prefs.highlights.set(e.currentTarget.checked)}/>Highlight counterparts</label>
            <details class="semantic-thread-settings"><summary>Thread preferences</summary><div>
              <label>Hover delay (ms) <input type="number" min="0" max="1000" step="50" value={prefs.delay()} onChange={e=>prefs.setDelay(e.currentTarget.valueAsNumber)}/></label>
              <label><input type="checkbox" checked={prefs.indicators.get()} onChange={e=>prefs.indicators.set(e.currentTarget.checked)}/>Off-screen indicators</label>
              <label><input type="checkbox" checked={prefs.animate.get()} onChange={e=>prefs.animate.set(e.currentTarget.checked)}/>Animate connections</label>
            </div></details>
            <button type="button" onClick={()=>{maximize(v=>!v);expand(true);menu.open=false;}}>{maximized()?'Restore size':'Maximise drawer'}</button>
          </div>
        </details>
        <button ref={el=>props.focusControl?.(el)} type="button" title={(expanded()?'Collapse ':'Expand ')+props.title} aria-controls={id} aria-expanded={expanded()} aria-label={(expanded()?'Collapse ':'Expand ')+props.title} onClick={()=>expand(v=>!v)}>{expanded()?'⌄':'⌃'}</button>
        <button type="button" title={'Close '+props.title} aria-label={'Close '+props.title} onClick={props.close}>×</button>
      </div>
    </header>
    <div ref={content} id={id} class="semantic-content" hidden={!expanded()}>{props.children}</div>
    <Show when={notice()}><small class="semantic-direction" role="status">{notice()}</small></Show>
    <Show when={root()}>{el=><SemanticThreadLayer scope={props.scope} shell={el()} notice={setNotice}/>}</Show>
  </section>;
}
