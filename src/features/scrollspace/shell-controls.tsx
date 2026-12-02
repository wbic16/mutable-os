import { createSignal, Show, type JSX } from 'solid-js';
import { createStore } from 'solid-js/store';
import type { SpaceSession } from './resource';

export const inspectorPanels = ['Resources', 'Surfaces', 'Tethers', 'Connections'] as const;
export type InspectorPanel = typeof inspectorPanels[number];
type Preferences = { inspector: boolean; panel: InspectorPanel; palette: boolean; overview: boolean };
const preferenceKey = 'mutable.scroll.layout.v1';

export function createScrollChrome() {
  const initial: Preferences = { inspector: false, panel: 'Resources', palette: true, overview: false };
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey) ?? '{}');
    for (const key of ['inspector','palette','overview'] as const)
      if (typeof saved?.[key] === 'boolean') initial[key] = saved[key];
    if (inspectorPanels.includes(saved?.panel)) initial.panel = saved.panel;
  } catch { /* Local storage may be unavailable. */ }
  const [layout, setLayout] = createStore(initial);
  const [reading, read] = createSignal(false), [menu, open] = createSignal('');
  function prefer(change: Partial<Preferences>) {
    setLayout(change);
    try { localStorage.setItem(preferenceKey, JSON.stringify(layout)); } catch { /* Keep the session preference. */ }
  }
  function inspect(panel: InspectorPanel) {
    read(false);
    prefer({inspector:true, panel});
  }
  return {layout, prefer, reading, read, inspect, menu, open};
}
export type ScrollChrome = ReturnType<typeof createScrollChrome>;
type ActionProps = {label:string; tip?:string; icon: JSX.Element; text?:string; run():void; pressed?:boolean; expanded?:boolean; disabled?:boolean; class?:string};
export function Action(p: ActionProps) {
  return <button type="button" class={'scroll-action '+(p.class??'')} aria-label={p.label} title={p.tip ?? p.label}
    aria-pressed={p.pressed} aria-expanded={p.expanded} disabled={p.disabled} onClick={()=>p.run()}>
    {p.icon}<Show when={p.text}><span>{p.text}</span></Show>
  </button>;
}
export function Disclosure(p:{chrome:ScrollChrome; label:string; icon:JSX.Element; text?:string; class?:string; children:JSX.Element}) {
  const expanded=()=>p.chrome.menu()===p.label;
  return <div class={'scroll-disclosure '+(p.class??'')} data-expanded={expanded()}>
    <Action label={p.label} icon={p.icon} text={p.text} expanded={expanded()} run={()=>p.chrome.open(expanded()?'':p.label)}/>
    <Show when={expanded()}><div class="scroll-popover" role="group" aria-label={p.label}
      onClick={ev=>{if ((ev.target as Element).closest('button') && !ev.defaultPrevented) p.chrome.open('');}}>
      {p.children}
    </div></Show>
  </div>;
}
export function GridSettings(p:{space:SpaceSession}) {
  const grid=()=>p.space.state().grid;
  function update(patch:Partial<ReturnType<typeof grid>>) {
    p.space.change('Grid Change',{...p.space.state(), grid:{...grid(),...patch}});
  }
  return <>
    <label>Grid <select aria-label="Space grid" value={grid().style} onChange={e=>update({style:e.currentTarget.value as ReturnType<typeof grid>['style']})}>
      <option value="dots">Dots</option><option value="graph">Graph</option><option value="plain">Plain</option>
    </select></label>
    <label><input type="checkbox" checked={grid().snap} onChange={e=>update({snap:e.currentTarget.checked})}/> Snap to grid</label>
  </>;
}
