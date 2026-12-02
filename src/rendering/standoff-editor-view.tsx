import { PaperDetailContext, visualLines, lineInk, layoutStyleChanges } from './block-render-geometry';
import { readingRuns } from './reading-runs';
import { inlineText, logicalInline } from '../block-tree/inline-sequence';
import { waypointMenu } from '../features/scrollspace/research/waypoints';
import { portalActions } from '../features/portals/context';
import { GhostMarkers } from '../features/ghosts/view';
import { ghostActions } from '../features/ghosts/presentation';
import { tetherMenu } from '../features/scrollspace/tether-context';
import { stickyActions } from '../features/scrollspace/note-context';
import { noteActions } from '../features/liminal/presentation';
import { flowCellAt, flowCellCount } from './character-address';
import { NoteMarkers } from '../features/liminal/markers';
import {anchorAt,sessionFor} from '../features/pivot/model';
import { unwrap } from 'solid-js/store';
import { cellWork } from '../block-tree/cell-diagnostics';
import { addressesFor, characterIndex, characterSelector, bindCharacterIndex } from './character-address';
import { updateSurvivingStyles, type CharacterStyles } from './character-style-changes';
import { isReadingRelation } from "../block-tree/inline-alternative";
import { QuillSurface } from '../features/quill/surface';
import { QUILL_TYPE, validQuill, sourceRole } from '../features/quill/model';
import {Dynamic,render} from 'solid-js/web';
import {InlineAlternativeView} from './inline-alternative-view';
import {InlineReadingLayout} from './inline-alternative-context';
import {compactComposition} from "./compact-composition";
import {fontLayoutVersion, observeFontLayout} from './font-layout';
import { CharacterSurfaceHost, type CharacterSurfaceRequest } from './character-surface-host';
import { TaskControl, StandaloneTaskDisclosure } from './task-control';
import { taskState } from '../runtime/tasks';
import { managedAsset } from '../interchange/managed-asset';
import type { ProvisionalCells } from '../features/autocomplete/provisional-cells';
import { createRangeRendering, RangeEffectLayer, classesAt, type RangeEffectSource } from "./range-rendering";
import { allocateUnderlineLane, type UnderlineLane } from "./standoff-styles";
import type { AnnotationRange } from "../runtime/annotation-range-events";
import { localFragment } from "../runtime/local-coordinates";
import { immutable } from "../runtime/effect-contributions";
import { For, Show, useContext, getOwner, runWithOwner, createEffect, createRenderEffect, createMemo, createSignal, untrack, onCleanup, onMount } from "solid-js";
import type { BlockNode, BlockViewProps, NodeKey } from "../block-tree/types";
import { useReactiveView } from "../reactive-editor/context";
import { BlockOutlet, ChildBlocks, RelationBlocks } from "./block-outlet";
import {
  highlightShapes,
  outlineShapes,
  rainbowShapes,
  spikyOutlineShapes,
  underlineShapes,
  type DecorationShape,
  type VisualFragment,
} from "./decorations";
import { DirectCharacterCells, type CharacterCellPresentation } from "./direct-character-cells";
import { blockAppearance } from "./appearance";
import { compileCellStyleRuns, cellStyleAt, hasActiveRange, standoffStyleSchema, standoffSvgStyles, type StandoffAnnotation } from "./standoff-styles";
import "./candidate-exclusions.css";
import { exclusionPosition } from "./candidate-exclusion-layout";
import { removeTextSuperposition, textSuperpositions, toggleSuperpositionReading, toggleSuperpositionVisibility, type TextSuperposition } from "../runtime/text-superposition";

function pointBoundary(root: HTMLElement, node: Node | null, offset: number): number {
  if (!node) return 0;
  if (node instanceof HTMLElement && node.hasAttribute('data-inline-marker')) {
    let previous = node.previousElementSibling;
    while (previous && characterIndex(previous) === undefined) previous = previous.previousElementSibling;
    return previous ? characterIndex(previous)! + 1 : 0;
  }
  if (node === root) {
    const childOffset = Math.max(0, Math.min(offset, root.childNodes.length));
    if (!childOffset) return 0;
    let preceding = 0;
    // During native composition there may be a few unowned children. Walk
    // only those neighbours, stopping at the nearest known character.
    for (let child: ChildNode | null = root.childNodes[childOffset-1]; child; child = child.previousSibling) {
      if (!(child instanceof HTMLElement)) continue;
      const projectedEnd = Number(child.dataset.superpositionEnd);
      if (Number.isInteger(projectedEnd)) return projectedEnd + 1 + preceding;
      const index = characterIndex(child);
      if (index !== undefined) return index + 1 + preceding;
      preceding += child.classList.contains("reactive-inline-image") ? 1 : [...(child.textContent ?? "")].length;
    }
    return preceding;
  }
  const element = node instanceof Element ? node : node.parentElement;
  let cell = element?.closest<HTMLElement>(characterSelector);
  while(cell&&cell.parentElement!==root)cell=cell.parentElement?.closest<HTMLElement>(characterSelector)??undefined;
  if (cell && root.contains(cell)) {
    const index = characterIndex(cell) ?? 0;
    const projectedEnd = Number(cell.dataset.superpositionEnd);
    if (Number.isInteger(projectedEnd)) return offset > 0 ? projectedEnd + 1 : index;
    if (cell.classList.contains("reactive-inline-alternative-cell")) return index+(offset>0?1:0);
    if (cell.classList.contains("reactive-inline-image")) return index + (offset > 0 ? 1 : 0);
    if (node.nodeType === Node.TEXT_NODE) {
      return index + [...(node.textContent ?? "").slice(0, offset)].length;
    }
    const range = document.createRange();
    try {
      range.setStart(cell, 0);
      range.setEnd(node, offset);
      return index + [...range.toString()].length;
    } catch {
      return index + (offset > 0 ? 1 : 0);
    }
  }
  return 0;
}

function restoreBoundary(root: HTMLElement, index: number): { node: Node; offset: number } {
  const addresses = addressesFor(root);
  if (addresses?.length) {
    const at = Math.max(0, Math.min(index,addresses.length));
    const cell = addresses.elementAt(Math.min(at, addresses.length-1))!;
    const text = cell.firstChild;
    if (text?.nodeType === Node.TEXT_NODE && !cell.hasAttribute('aria-hidden') && !cell.hasAttribute('contenteditable'))
      return {node:text, offset:at === addresses.length ? text.nodeValue!.length : 0};
  }
  if (root.hasAttribute('data-inline-markers')) {
    const next = flowCellAt(root, index);
    const r = root.ownerDocument.createRange();
    if (next) r.setStartBefore(next);
    else { r.selectNodeContents(root); r.collapse(false); }
    return {node:r.startContainer, offset:r.startOffset};
  }
  const bounded = Math.max(0, Math.min(index, root.childNodes.length));
  return { node: root, offset: bounded };
}

function rangeFragments(
  flow: HTMLElement,
  origin: DOMRect,
  scroll: {scrollLeft:number; scrollTop:number},
  start: number,
  endInclusive: number,
  scale = 1,
): VisualFragment[] {
  const length = flowCellCount(flow);
  if (!length) return [];
  const at = (index:number) => flowCellAt(flow, index)!;
  const startCell = at(Math.max(0, Math.min(start,length-1)));
  const endCell = at(Math.max(0, Math.min(endInclusive,length-1)));
  // Exact single-Cell decorations use the same visual box as the surface.
  // Mixed text/surface ranges retain the established policy for this increment.
  if(startCell===endCell&&startCell.hasAttribute('data-character-surface'))return [localFragment(startCell.getBoundingClientRect(),origin,scroll,scale)];
  const startNode = startCell.firstChild ?? startCell;
  const endNode = endCell.firstChild ?? endCell;
  const range = document.createRange();
  range.setStart(startNode, 0);
  range.setEnd(
    endNode,
    endNode.nodeType === Node.TEXT_NODE ? endNode.textContent?.length ?? 0 : endNode.childNodes.length,
  );
  const rects = typeof range.getClientRects === "function" ? [...range.getClientRects()] : [];
  const fragments = rects
    .filter((rect) => rect.width > 0 || rect.height > 0)
    .map((rect) => localFragment(rect, origin, scroll, scale));
  return fragments.reduce<VisualFragment[]>((merged, fragment) => {
    const previous = merged.at(-1);
    const sameLine = previous && Math.abs(previous.y - fragment.y) < 2 && Math.abs(previous.height - fragment.height) < 2;
    if (sameLine && fragment.x <= previous.x + previous.width + 2 && fragment.x + fragment.width >= previous.x - 2) {
      const right = Math.max(previous.x + previous.width, fragment.x + fragment.width);
      previous.x = Math.min(previous.x, fragment.x);
      previous.width = right - previous.x;
    } else {
      merged.push({ ...fragment });
    }
    return merged;
  }, []);
}

function DecorationLayer(props: { class: string; shapes: DecorationShape[]; blendMode?: "color-dodge"; active?: (key: string) => boolean }) {
  // A new measurement may leave most SVG paths identical. Preserve their
  // objects so Solid keeps their DOM nodes, paint state and attributes.
  const paths = createMemo<DecorationShape[]>(previous => {
    const prior = new Map(previous.map(shape => [shape.key, shape]));
    return props.shapes.map(shape => {
      const old = prior.get(shape.key);
      if (!old) return shape;
      const keys = Object.keys(shape) as (keyof DecorationShape)[];
      return keys.length === Object.keys(old).length && keys.every(key => shape[key] === old[key]) ? old : shape;
    });
  }, []);
  return (
    <svg class={props.class} aria-hidden="true" style={{ "mix-blend-mode": props.blendMode }}>
      <For each={paths()}>
        {(shape) => (
          <path
            data-property-type={shape.propertyType}
            data-decoration-key={shape.key}
            d={shape.path}
            stroke={shape.stroke ?? "none"}
            fill={shape.fill ?? "none"}
            stroke-width={shape.strokeWidth}
            opacity={shape.caretOpacity && shape.annotationKey ? (props.active?.(shape.annotationKey) ? shape.caretOpacity.inside : shape.caretOpacity.outside) : shape.opacity}
            stroke-dasharray={shape.dashArray}
            stroke-linejoin="round"
            classList={{ "reactive-decoration--marching": shape.animated }}
          />
        )}
      </For>
    </svg>
  );
}

interface RegionEffect extends VisualFragment {
  annotationKey:string;
  key: string;
  type: string;
  filter: string;
  opacity: number;
  blendMode: string;
  limitation?: string;
}

function RegionEffectLayer(props: { regions: RegionEffect[] }) {
  return (
    <div class="reactive-standoff-effect-layer reactive-standoff-blur-layer" aria-hidden="true">
      <For each={props.regions}>
        {(region) => <span
          class="reactive-standoff-effect"
          classList={{ "reactive-standoff-blur": region.type === "style/blur" }}
          data-property-type={region.type}
          data-decoration-key={region.key}
          data-effect-limitation={region.limitation}
          style={{
            left: `${region.x}px`,
            top: `${region.y}px`,
            width: `${region.width}px`,
            height: `${region.height}px`,
            "--standoff-region-filter": region.filter,
            "--standoff-region-opacity": region.opacity,
            "--standoff-region-blend": region.blendMode,
          }}
        />}
      </For>
    </div>
  );
}

interface NoiseRegion extends VisualFragment {
  annotationKey:string;
  key: string;
  type: string;
  frequency: number;
  octaves: number;
  opacity: number;
  seed: number;
  blendMode: "multiply" | "soft-light";
  scanlineOpacity?: number;
}

const filterId = (key: string) => `standoff-noise-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
const scanlineId = (key: string) => `standoff-scanlines-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`;

function NoiseLayer(props: { regions: NoiseRegion[] }) {
  return <svg class="reactive-standoff-noise-layer" aria-hidden="true">
    <defs>
      <For each={props.regions}>{region => <filter id={filterId(region.key)} x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency={region.frequency} numOctaves={region.octaves} seed={region.seed} />
        <feColorMatrix type="saturate" values="0" />
      </filter>}</For>
      <For each={props.regions.filter(region => !!region.scanlineOpacity)}>{region => <pattern id={scanlineId(region.key)} width="1" height="3" patternUnits="userSpaceOnUse">
        <line x1="0" y1="2.5" x2="1" y2="2.5" stroke="black" stroke-width="1" opacity={region.scanlineOpacity} />
      </pattern>}</For>
    </defs>
    <For each={props.regions}>{region => <rect
      data-property-type={region.type}
      data-decoration-key={region.key}
      x={region.x}
      y={region.y}
      width={region.width}
      height={region.height}
      filter={`url(#${filterId(region.key)})`}
      opacity={region.opacity}
      style={{ "mix-blend-mode": region.blendMode }}
    />}</For>
    <For each={props.regions.filter(region => !!region.scanlineOpacity)}>{region => <rect
      data-property-type={region.type}
      data-decoration-key={`${region.key}:scanlines`}
      x={region.x}
      y={region.y}
      width={region.width}
      height={region.height}
      fill={`url(#${scanlineId(region.key)})`}
      style={{ "mix-blend-mode": "multiply" }}
    />}</For>
  </svg>;
}

interface SuperpositionAnchor extends VisualFragment {
  key: string;
  property: TextSuperposition;
  alternativeKey: NodeKey;
}

function SuperpositionLayer(props: { owner: () => BlockNode | undefined; anchors: SuperpositionAnchor[] }) {
  const { editor } = useReactiveView();
  return <div class="reactive-superposition-layer" aria-label="Alternative readings">
    <For each={props.anchors}>{anchor => <section
      class="reactive-superposition-editor"
      data-superposition-id={anchor.property.id}
      data-native-context-menu
      style={{ left: `${anchor.x}px`, top: `${anchor.y + anchor.height + 5}px` }}
    >
      <header>
        <strong>Alternative</strong>
        <button type="button" onClick={() => { const owner = props.owner(); if (owner) toggleSuperpositionReading(editor, owner, anchor.property.id); }}>
          {anchor.property.active === "source" ? "Use alternative" : "Use source"}
        </button>
        <button type="button" aria-label="Hide alternative editor" title="Hide alternative editor" onClick={() => { const owner = props.owner(); if (owner) toggleSuperpositionVisibility(editor, owner, anchor.property.id); }}>×</button>
        <button type="button" class="reactive-superposition-editor__remove" onClick={() => { const owner = props.owner(); if (owner) removeTextSuperposition(editor, owner, anchor.property.id); }}>Remove</button>
      </header>
      <div class="reactive-superposition-editor__reading"><BlockOutlet nodeKey={anchor.alternativeKey} /></div>
    </section>}</For>
  </div>;
}

function parameter(annotation: StandoffAnnotation, name: string, fallback: number, minimum: number, maximum: number): number {
  const value = Number(annotation[name]);
  return Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, value)) : fallback;
}

function regionAppearance(annotation: StandoffAnnotation): Pick<RegionEffect, "filter" | "opacity" | "blendMode" | "limitation"> | undefined {
  switch (annotation.type) {
    case "style/blur": return { filter: `blur(${parameter(annotation, "amount", 3, 0, 32)}px)`, opacity: 1, blendMode: "normal" };
    case "style/motion-blur": {
      const x = parameter(annotation, "x", 6, 0, 24), y = parameter(annotation, "y", 0, 0, 24);
      return { filter: `blur(${Math.max(x, y) * .6}px)`, opacity: 1, blendMode: "normal", limitation: "isotropic-backdrop-fallback" };
    }
    case "style/grayscale": return { filter: `grayscale(${parameter(annotation, "amount", .75, 0, 1)})`, opacity: 1, blendMode: "normal" };
    case "style/sepia": return { filter: `sepia(${parameter(annotation, "amount", .8, 0, 1)})`, opacity: 1, blendMode: "normal" };
    case "style/invert": return { filter: `invert(${parameter(annotation, "amount", 1, 0, 1)})`, opacity: 1, blendMode: "normal" };
    case "style/contrast-brightness": return {
      filter: `contrast(${parameter(annotation, "contrast", 1.4, 0, 3)}) brightness(${parameter(annotation, "brightness", 1.1, 0, 3)})`,
      opacity: 1,
      blendMode: "normal",
    };
  }
}

function noiseAppearance(annotation: StandoffAnnotation): Pick<NoiseRegion, "frequency" | "octaves" | "opacity" | "seed" | "blendMode" | "scanlineOpacity"> | undefined {
  switch (annotation.type) {
    case "style/grain": return {
      frequency: parameter(annotation, "frequency", .75, .01, 1),
      octaves: Math.round(parameter(annotation, "octaves", 2, 1, 4)),
      opacity: parameter(annotation, "opacity", .12, 0, .5),
      seed: Math.round(parameter(annotation, "seed", 2, 0, 1000)),
      blendMode: "multiply",
    };
    case "style/ink-bleed": return {
      frequency: .55,
      octaves: 2,
      opacity: parameter(annotation, "roughness", .35, 0, 1) * .16,
      seed: 7,
      blendMode: "multiply",
    };
    case "style/turbulence": return {
      frequency: parameter(annotation, "frequency", .025, .005, .25),
      octaves: Math.round(parameter(annotation, "octaves", 2, 1, 4)),
      opacity: parameter(annotation, "opacity", .14, 0, .4),
      seed: Math.round(parameter(annotation, "seed", 4, 0, 1000)),
      blendMode: "soft-light",
    };
    case "amber-crt": return {
      frequency: .8,
      octaves: 2,
      opacity: parameter(annotation, "noise", .02, 0, .12),
      seed: 2,
      blendMode: "soft-light",
      scanlineOpacity: parameter(annotation, "scanlines", .1, 0, .3),
    };
  }
}

function ProjectedAlternative(props: { nodeKey: NodeKey; cellKey: string; sourceIndex: number; sourceEnd: number; propertyId: string; classes?:string }) {
  const { editor, projection } = useReactiveView();
  const node = () => projection.state.nodes[props.nodeKey];
  const runs = createMemo(() => compileCellStyleRuns(
    ((node()?.payload.standoffProperties as StandoffAnnotation[] | undefined) ?? [])
      .map(property => property.type === "mutable/gloss" ? editor.gloss.resolve(property, props.nodeKey) : editor.linkedAnnotations.resolve(property, node()?.contentKey) as StandoffAnnotation),
  ));
  return <span
    class={["reactive-superposition-projection",props.classes].filter(Boolean).join(" ")}
    data-inline-key={props.cellKey}
    ref={el => { if (editor.features.identityDomCharacterAddressing) bindCharacterIndex(el, () => props.sourceIndex); }}
    data-inline-index={editor.features.identityDomCharacterAddressing ? undefined : props.sourceIndex}
    data-superposition-end={props.sourceEnd}
    data-superposition-id={props.propertyId}
    contentEditable={false}
    aria-label="Active alternative reading"
  ><For each={node()?.inlineContent ?? []}>{(cellKey, index) => {
    const cell = () => projection.state.nodes[cellKey];
    return <span style={cellStyleAt(runs(), index())}>{String(cell()?.payload.text ?? "")}</span>;
  }}</For></span>;
}

export function StandoffEditorView(props: BlockViewProps & {inline?:boolean}) {
  const {editor,projection}=useReactiveView();
  const [nativeMode,setNativeMode]=createSignal(false);
  const composition=createMemo(()=>{
    if(!editor.features.quill)return;
    const parent=projection.parentOf(props.nodeKey),data=parent?.payload.quill;
    return parent?.viewType===QUILL_TYPE && validQuill(data) && Array.isArray(parent.payload.blockProperties) && parent.payload.blockProperties.some(p=>data.sources.some(s=>s.role===sourceRole(p))&&p.value===projection.state.nodes[props.nodeKey]?.payload.id) ? parent.key : undefined;
  });
  const detail = useContext(PaperDetailContext)?.detail;
  const compactReading = () => {
    if (!detail || detail() === 'live' || props.inline || composition()) return false;
    if (editor.focus.state.focusedKey === props.nodeKey && editor.mounts.get(props.nodeKey)?.focusElement === document.activeElement) return false;
    const n = projection.node(props.nodeKey);
    if (!n || taskState(n) !== undefined || n.payload.mode || /rotate/.test(String(blockAppearance(n).style.transform ?? ''))) return false;
    const c = editor.repository.state.contents[n.contentKey];
    if (!c || Object.keys(n.ownedRelations).length || projection.noteSources?.hasAnchors(n.contentKey) || projection.ghostSources?.hasAnchors(n.contentKey)) return false;
    const annotations = editor.repository.residentAnnotations(n.contentKey) ?? c.payload.standoffProperties;
    if (Array.isArray(annotations) && annotations.some(p => !p.isDeleted && (/superposition|show-hide|character-surface/.test(p.type) || editor.visualEffects.type(p.type)?.renderers.some(r=>editor.visualEffects.renderer(r.name)?.target === 'character-surface')))) return false;
    return c.compactInline ? c.compactInline.spans.every(a => a.kind === 'text')
      : n.inlineContent.every(key => projection.node(key)?.viewType === 'text-cell');
  };
  return <Show when={compactReading()} fallback={<Show when={composition()} fallback={<NativeStandoffEditorView {...props}/>} keyed>{key=><Show when={!nativeMode()} fallback={<><button onClick={()=>setNativeMode(false)}>Return to SVG</button><NativeStandoffEditorView {...props}/></>}><QuillSurface nodeKey={props.nodeKey} compositionKey={key} onNative={()=>setNativeMode(true)}/></Show>}</Show>}>
    <NativeStandoffEditorView {...props} reading={detail}/>
  </Show>;
}
function NativeStandoffEditorView(props: BlockViewProps & {inline?:boolean; reading?:() => string}) {
  const paperDetail = useContext(PaperDetailContext);
  const inlineParentLayout=useContext(InlineReadingLayout),viewOwner=getOwner();
  const { editor, projection, coordinates, activity, passive:hostPassive } = useReactiveView();
  const passive = hostPassive || !!props.reading;
  const node = () => projection.state.nodes[props.nodeKey];
  if (!props.reading) onCleanup(untrack(()=>projection.acquireCompactInline(props.nodeKey)));
  const readingText = props.reading && createMemo(() => {
    const c = editor.repository.state.contents[node()!.contentKey];
    void c.inlineRevision;
    return inlineText(logicalInline(editor.repository.state,c));
  });
  const textLength = readingText ? createMemo(()=>Array.from(readingText()).length) : () => node()?.inlineContent.length ?? 0;
  const [draft,setDraft]=createSignal<ProvisionalCells>();
  const logical=(at:number)=>draft()?.fromPresentation(at)??at;
  const presented=(at:number)=>draft()?.toPresentation(at)??at;
  const annotationSource = createMemo(() => {
    const owner = node();
    return (owner && (editor.repository.residentAnnotations(owner.contentKey) ?? owner.payload.standoffProperties) || []) as StandoffAnnotation[];
  });
  const localWaypoints = createMemo(() => {
    if (!editor.features.researchNavigation) return;
    const ids = new Set((node()?.payload.metadata as {researchWaypoints?: string[]})?.researchWaypoints ?? []);
    for (const p of annotationSource()) {
      if (p.type !== 'portal/passage' || p.isDeleted) continue;
      for (const id of (p.metadata as {researchWaypoints?: string[]})?.researchWaypoints ?? []) ids.add(id);
    }
    return ids.size ? [...ids].join(' ') : undefined;
  });
  const annotations = createMemo(
    () => annotationSource().map(property => editor.linkedAnnotations.resolve(property, node()?.contentKey) as StandoffAnnotation),
  );
  const linkedLayoutInputs = createMemo(() => {
    const linked = annotations().filter(p => p.annotationId || p.type === "mutable/gloss" || p.type === "dialectic/range-anchor");
    return JSON.stringify(linked);
  });
  const identities = editor.features.standoffPropertyRendering ? editor.annotationIdentities.acquire(node()!.contentKey) : undefined;
  onCleanup(() => identities?.dispose());
  const annotationKey = (annotation: StandoffAnnotation, index: number) => identities?.keys()[index]
    ? JSON.stringify([props.nodeKey,identities.keys()[index]])
    : `${props.nodeKey}:${annotation.id ?? annotation.type ?? "property"}:${index}`;
  const rendering = createRangeRendering({registry:editor.visualEffects, events:editor.annotationEvents, nodeKey:props.nodeKey, eventsEnabled:!passive && editor.features.annotationRangeEvents, visible:source=>source.owner.kind==='annotation'||searchVisible,
    sources:()=>{
      if(!editor.features.standoffPropertyRendering)return [];
      const count=textLength();
      const result:RangeEffectSource[]=annotations().flatMap((annotation,index)=>{
        const definition=editor.visualEffects.type(annotation.type);
        const point=annotation.isZeroWidth===true&&!annotation.isDeleted&&Number.isInteger(annotation.start)&&Number(annotation.start)>=0&&Number(annotation.start)<=count;
        if(!definition||(!point&&(!hasActiveRange(annotation)||annotation.start>=count)))return [];
        const key=annotationKey(annotation,index);
        return [{key,owner:{kind:'annotation' as const,key:identities?.keys()[index]??key},start:Number(annotation.start),end:point?Number(annotation.start):Math.min(Number(annotation.end)+1,count),type:annotation.type!,definition,data:annotation,index}];
      });
      for(const d of editor.decorations.nodes[props.nodeKey]??[]){
        if(d.range.coordinate!=='cell'||d.range.start>=count)continue;
        const base=d.temporary&&!d.temporary.renderers?editor.visualEffects.type(d.type):undefined;
        result.push({key:d.runtimeKey,owner:{kind:'session',key:d.runtimeKey},start:d.range.start,end:Math.min(d.range.end,count),type:d.type,
          definition:{type:d.type,renderers:d.temporary?.renderers??base?.renderers??d.renderers,
            states:d.temporary?.states??base?.states,
            stateOrder:d.temporary?.stateOrder??(d.temporary?.states?Object.keys(d.temporary.states):base?.stateOrder),
            events:d.temporary?.events??base?.events},data:d.temporary??{id:d.id,type:d.type},index:result.length});
      }
      return result;
    }});
  const legacyAnnotations=createMemo(()=>annotations().map(annotation=>editor.features.standoffPropertyRendering&&editor.visualEffects.type(annotation.type)?{type:annotation.type,isDeleted:true}:annotation));
  // Removal is logical and synchronous; old measured legacy shapes must not
  // remain visible until the next animation frame.
  const activeVisualKeys=createMemo(()=>new Set(legacyAnnotations().flatMap((annotation,index)=>(standoffStyleSchema(annotation.type)?.regionEffect || standoffStyleSchema(annotation.type)?.noiseEffect) && hasActiveRange(annotation)?[annotationKey(annotation,index)]:[])));
  const legacySvgKeys=createMemo(()=>new Set(legacyAnnotations().flatMap((annotation,index)=>(editor.effects.get(annotation.type)||standoffStyleSchema(annotation.type)?.svg)&&hasActiveRange(annotation)?[annotationKey(annotation,index)]:[])));
  const temporaryLayout=createMemo(()=>JSON.stringify((editor.decorations.nodes[props.nodeKey]??[]).filter(d=>!editor.features.standoffPropertyRendering||d.excludable).map(d=>editor.features.standoffPropertyRendering
    ? [d.runtimeKey,d.range.start,d.range.end,d.excludable,d.excludeLabel,d.excludeTitle,d.active]
    : d)));
  const logicalRanges=createMemo(()=>{
    const ranges:AnnotationRange[]=[...rendering.eventRanges()];
    if(editor.features.annotationRangeEvents)legacyAnnotations().forEach((annotation,index)=>{
      if(!editor.effects.get(annotation.type)?.caretOpacity||!hasActiveRange(annotation)||annotation.start>=(textLength()))return;
      ranges.push({key:annotationKey(annotation,index),index,id:annotation.id,type:annotation.type!,start:annotation.start,end:Math.min(annotation.end,(textLength())-1)});
    });
    return ranges;
  },undefined,{equals:(a,b)=>JSON.stringify(a)===JSON.stringify(b)});
  createRenderEffect(()=>{const ranges=logicalRanges();untrack(()=>{if(editor.features.annotationRangeEvents)editor.annotationEvents.setRanges(props.nodeKey,ranges);});});

  // Collapsed primary/secondary carets have no SVG selection geometry. Moving
  // them should update opacity only, not schedule an annotation layout pass.
  const selectionGeometry = createMemo(() => {
    const set = editor.selections.sets[props.nodeKey];
    return JSON.stringify(set?.items.filter(item => item.anchor.boundary.index !== item.head.boundary.index)
      .map(item => [item.id,item.anchor.boundary.index,item.head.boundary.index,item.id === set.primaryId]) ?? []);
  });
  const superpositions = createMemo(() => editor.features.textSuperposition && !projection.isCompact(props.nodeKey) ? textSuperpositions(node()) : []);
  const showHideRanges = createMemo(() => annotations().map((annotation, index) => ({ annotation, id: annotation.id ?? index }))
    .filter(({ annotation }) => annotation.type === "style/show-hide" && hasActiveRange(annotation)));
  const concealedRanges = createMemo(() => showHideRanges().filter(({ id }) => !editor.showHide.shows(props.nodeKey, id)));
  const selectedShowHideRanges = createMemo(() => showHideRanges().filter(({ id }) => editor.showHide.shows(props.nodeKey, id) && editor.showHide.selectionActive(props.nodeKey, id)));
  const cellStyles = createMemo(() => compileCellStyleRuns(annotations()), undefined, {
    equals: (previous, next) => JSON.stringify(previous) === JSON.stringify(next),
  });
  const runs = readingText && createMemo(() => readingRuns(readingText(), cellStyles(), rendering.classes()));
  const [ink, setInk] = createSignal('');
  const [colouredInk, setColouredInk] = createSignal<{colour:string;path:string}[]>([]);
  const [measureCells, setMeasureCells] = createSignal(false);
  const [inkHeight, setInkHeight] = createSignal<number>();
  const cellLayout = () => props.reading?.() === 'text' || measureCells();
  const appearance = createMemo(() => blockAppearance(node()));
  let root!: HTMLElement;
  let surface!: HTMLElement;
  let flow!: HTMLElement;
  let disposeMount: (() => void) | undefined;
  let observer: ResizeObserver | undefined;
  let visibilityObserver: IntersectionObserver | undefined;
  let searchVisible = true;
  let frame = 0;
  let disposed = false;
  let characterHost: CharacterSurfaceHost | undefined;
  const [highlighterShapes, setHighlighterShapes] = createSignal<DecorationShape[]>([]);
  const [foregroundShapes, setForegroundShapes] = createSignal<DecorationShape[]>([]);
  const [regionEffects, setRegionEffects] = createSignal<RegionEffect[]>([]);
  const [noiseRegions, setNoiseRegions] = createSignal<NoiseRegion[]>([]);
  const [superpositionAnchors, setSuperpositionAnchors] = createSignal<SuperpositionAnchor[]>([]);
  const [selectionShapes, setSelectionShapes] = createSignal<DecorationShape[]>([]);
  const [searchShapes, setSearchShapes] = createSignal<DecorationShape[]>([]);
  const [exclusions,setExclusions] = createSignal<Array<{ owner: string; id: string; x: number; y: number; active: boolean; label?: string; title?: string; fragments: VisualFragment[] }>>([]);
  const [hovered,setHovered] = createSignal<string>();
  let measuredOrigin = { x: 0,y: 0 };
  const hoverCandidate = (event: PointerEvent) => {
    if (!exclusions().length) return;
    const scale = coordinates?.scale() ?? 1;
    const x = (event.clientX - measuredOrigin.x) / scale + surface.scrollLeft, y = (event.clientY - measuredOrigin.y) / scale + surface.scrollTop;
    const control = exclusions().find(c => (x >= c.x - 5 && x <= c.x + 25 && y >= c.y - 5 && y <= c.y + 25) || c.fragments.some(f => x >= f.x - 6 && x <= f.x + f.width + 10 && y >= f.y - 12 && y <= f.y + f.height + 6));
    setHovered(control ? `${control.owner}:${control.id}` : undefined);
  };

  const captureSelection = () => {
    const selection = document.getSelection();
    if (!selection || !selection.rangeCount || !flow.contains(selection.anchorNode) || !flow.contains(selection.focusNode)) return undefined;
    return {
      anchor: logical(pointBoundary(flow, selection.anchorNode, selection.anchorOffset)),
      head: logical(pointBoundary(flow, selection.focusNode, selection.focusOffset)),
    };
  };

  const restoreSelection = (selection: { anchor: number; head: number }) => {
    const nativeSelection = document.getSelection();
    if (!nativeSelection) return;
    const anchor = restoreBoundary(flow, presented(selection.anchor));
    const head = selection.anchor === selection.head ? anchor : restoreBoundary(flow, presented(selection.head));
    const samePoint = (current:Node|null, offset:number, target:typeof anchor, at:number) => {
      if (current === target.node && offset === target.offset) return true;
      // A native text end and its adjacent text start can denote the same
      // logical boundary with different visual affinity (especially in bidi).
      if (!addressesFor(flow) || !current) return false;
      if (current === flow) return pointBoundary(flow,current,offset) === at;
      const cell = current.parentElement;
      return current.nodeType === Node.TEXT_NODE && cell?.parentElement === flow
        && !cell.hasAttribute('contenteditable') && !cell.hasAttribute('aria-hidden')
        && pointBoundary(flow,current,offset) === at;
    };
    if (nativeSelection.rangeCount !== 1 ||
        !samePoint(nativeSelection.anchorNode,nativeSelection.anchorOffset,anchor,presented(selection.anchor)) ||
        !samePoint(nativeSelection.focusNode,nativeSelection.focusOffset,head,presented(selection.head))) {
      if (typeof nativeSelection.setBaseAndExtent === "function") {
        nativeSelection.setBaseAndExtent(anchor.node, anchor.offset, head.node, head.offset);
      } else {
        nativeSelection.removeAllRanges();
        const range = document.createRange();
        range.setStart(anchor.node, anchor.offset);
        range.collapse(true);
        nativeSelection.addRange(range);
        if (selection.anchor !== selection.head) nativeSelection.extend?.(head.node, head.offset);
      }
    }
    if (document.activeElement === flow) {
      if (selection.anchor === selection.head) editor.setCaret(props.nodeKey,selection.head);
      else editor.setCaret();
    }
  };

  // Seed the first handoff with the native layout, inside its existing frame.
  // Later typing never resamples the full paragraph for a future thumbnail.
  let seedNativeLayout = !!paperDetail && !props.reading && !props.inline;
  let inlineOverlayOffset = "";
  const measure = () => {
    frame = 0;
    if(disposed || !editor.visualEffects.alive() || activity && !activity().visible)return;
    characterHost?.measure();
    const scale = coordinates?.scale() ?? 1;
    const foreground: DecorationShape[] = [];
    const occupied: UnderlineLane[] = [];
    const highlighters: DecorationShape[] = [];
    const surfaceRect = surface.getBoundingClientRect();
    const scroll = {scrollLeft:surface.scrollLeft, scrollTop:surface.scrollTop};
    const fragmentCache = new Map<string, VisualFragment[]>();
    const collect = runs && props.reading?.() === 'proxy' || (seedNativeLayout && paperDetail?.active?.() !== false);
    const flowBox = runs || collect ? flow.getBoundingClientRect() : undefined;
    let cachedLayout: ReturnType<typeof editor.measurements.blockGeometry.get> | undefined;
    const fragmentsFor = (start: number, end: number) => {
      const key = `${start}:${end}`;
      let fragments = fragmentCache.get(key) ?? cachedLayout?.ranges[key];
      if (!fragments) {
        const d=draft();
        if (runs && flowBox) {
          const boxes = editor.measurements.retainedRangeRects(props.nodeKey,start,end+1,
            editor.repository.state.contents[node()!.contentKey].inlineRevision,flowBox,scale);
          fragments = boxes.map(r=>localFragment(r,surfaceRect,scroll,scale));
        } else {
          fragments = rangeFragments(flow, surfaceRect, scroll,
            d?d.toPresentation(d.canonicalToDraft(start)):start,
            d?d.toPresentation(d.canonicalToDraft(end+1,true))-1:end, scale);
        }
        fragmentCache.set(key,fragments);
      }
      return fragments;
    };
    if (collect && flowBox) {
      seedNativeLayout = false;
      const owner = node()!;
      const content = editor.repository.readState().contents[owner.contentKey];
      const style = getComputedStyle(flow);
      paperDetail?.sample?.(owner.contentKey,parseFloat(style.fontSize),annotations().length);
      const metrics = layoutStyleChanges(cellStyles());
      const width = Math.round(flowBox.width / scale * 64) / 64;
      const stamp = JSON.stringify([readingText ? readingText() : inlineText(logicalInline(editor.repository.readState(),content)),
        surface.clientWidth, width, flow.offsetLeft, flow.offsetTop, style.fontFamily,style.fontSize,style.fontWeight,
        style.fontStyle,style.fontStretch,style.lineHeight,style.letterSpacing,style.wordSpacing,style.fontKerning,
        style.textAlign,style.textIndent,style.direction,style.whiteSpace,style.fontFeatureSettings,style.fontVariationSettings,
        style.wordBreak,style.hyphens,style.tabSize,style.textTransform,style.writingMode,metrics,
        rendering.layoutClasses(),fontLayoutVersion(flow),editor.measurements.blockGeometry.fontGeneration(flow.ownerDocument)]);
      const geometry = editor.measurements.blockGeometry;
      const cacheKey = owner.contentKey + '/' + width;
      if (runs && !cellLayout() && !geometry.valid(cacheKey, stamp)) {
        // Cold width/content/font. Lay out this paragraph with the native Cell
        // boundaries in its actual formatting context before sampling next frame.
        setMeasureCells(true);
        editor.measurements.invalidateRanges(props.nodeKey);
        scheduleMeasure(false);
        return;
      }
      cachedLayout = geometry.get(cacheKey, stamp, flowBox.height/scale,()=> textLength() ? fragmentsFor(0,textLength()-1) : []);
    }
    standoffSvgStyles(legacyAnnotations(), textLength(), type => editor.effects.get(type), occupied).forEach(({ annotation, svg, offset, index }) => {
      const key = annotationKey(annotation,index);
      const fragments = fragmentsFor(annotation.start, annotation.end);
      let shapes: DecorationShape[] = [];
      switch (svg.kind) {
        case "contribution": shapes = [...svg.definition.render({ key, property: immutable(JSON.parse(JSON.stringify(annotation))), fragments: immutable(fragments), offset })]; break;
        case "rainbow": shapes = rainbowShapes(key, fragments, offset); break;
        case "underline": shapes = underlineShapes(key, fragments, svg.colour, offset); break;
        case "highlighter":
          highlighters.push(...highlightShapes(key, fragments, "yellow").map((shape) => ({ ...shape, annotationKey:key, opacity: 1, propertyType: annotation.type })));
          return;
        case "rectangle": shapes = outlineShapes(key, fragments, "red"); break;
        case "spiky": shapes = spikyOutlineShapes(key, fragments, "red"); break;
      }
      foreground.push(...shapes.map((shape) => ({ ...shape, propertyType: annotation.type, annotationKey:key,
        caretOpacity: editor.features.annotationRangeEvents && svg.kind === "contribution" ? svg.definition.caretOpacity : undefined })));
    });
    const regions: RegionEffect[] = [];
    const noises: NoiseRegion[] = [];
    annotations().forEach((annotation, annotationIndex) => {
      const schema = standoffStyleSchema(annotation.type);
      if ((!schema?.regionEffect && !schema?.noiseEffect) || !hasActiveRange(annotation) || annotation.start >= (textLength())) return;
      const key = annotationKey(annotation,annotationIndex);
      fragmentsFor(annotation.start, annotation.end).forEach((fragment, fragmentIndex) => {
        const region = schema.regionEffect ? regionAppearance(annotation) : undefined;
        if (region) regions.push({ ...fragment, ...region, annotationKey:key, key: `${key}:region:${fragmentIndex}`, type: String(annotation.type) });
        const noise = schema.noiseEffect ? noiseAppearance(annotation) : undefined;
        if (noise) noises.push({ ...fragment, ...noise, annotationKey:key, key: `${key}:noise:${fragmentIndex}`, type: String(annotation.type) });
      });
    });
    const superpositionRegions: SuperpositionAnchor[] = [];
    const inlineOrigin = props.inline ? surface.getClientRects()[0] : undefined;
    for (const property of superpositions()) {
      if (property.visible === false) continue;
      const alternativeKey = node()?.ownedRelations[property.alternatives[0]];
      if (!alternativeKey) continue;
      let fragment: VisualFragment | undefined;
      if (property.active === "source") fragment = fragmentsFor(property.start, property.end)[0];
      else {
        const element = [...flow.querySelectorAll<HTMLElement>("[data-superposition-id]")]
          .find(candidate => candidate.dataset.superpositionId === property.id);
        const rect = element?.getBoundingClientRect();
        if (rect) fragment = localFragment(rect, surfaceRect, surface, scale);
      }
      if (fragment) superpositionRegions.push({ ...fragment, key: `${props.nodeKey}:${property.id}`, property, alternativeKey });
    }
    const selectionSet = editor.selections.sets[props.nodeKey];
    const selected: DecorationShape[] = [];
    selectedShowHideRanges().forEach(({ annotation, id }) => {
      if (annotation.type !== "style/show-hide" || !hasActiveRange(annotation) || annotation.start >= (textLength())) return;
      const key = `${props.nodeKey}:show-hide:${id}`;
      const fragments = fragmentsFor(annotation.start, annotation.end);
      selected.push(...[
        ...highlightShapes(key, fragments, "#8bd7c4"),
      ].map(shape => ({ ...shape, propertyType: "editor/show-hide-selection" })));
    });
    const cross = editor.crossText.segments[props.nodeKey];
    if (cross && cross.end > cross.start) selected.push(...highlightShapes(`${props.nodeKey}:cross-text`, fragmentsFor(cross.start, cross.end - 1), "#75a9e8"));
    const preview = editor.overlays.overlays.find(overlay => overlay.ownerKey === props.nodeKey && overlay.viewType === "annotation-panel")?.annotationPreview;
    if (preview) selected.push(...highlightShapes(`${props.nodeKey}:annotation-preview`, fragmentsFor(preview.start, preview.end), "#f2c767"));
    selectionSet?.items.forEach((item) => {
      const start = Math.min(item.anchor.boundary.index, item.head.boundary.index);
      const end = Math.max(item.anchor.boundary.index, item.head.boundary.index);
      if (start === end) return;
      selected.push(
        ...highlightShapes(
          `${props.nodeKey}:${item.id}`,
          rangeFragments(flow, surfaceRect, scroll, presented(start), Math.max(presented(start), presented(end) - 1), scale),
          item.id === selectionSet.primaryId ? "#75a99a" : "#b692d1",
        ),
      );
    });
    const search: DecorationShape[] = [];
    const controls: ReturnType<typeof exclusions> = [];
    const origin = searchVisible && (editor.decorations.nodes[props.nodeKey] ?? []).some(d => d.excludable) ? surfaceRect : undefined;
    if (origin) measuredOrigin = { x: origin.left,y: origin.top };
    for (const decoration of searchVisible ? editor.decorations.nodes[props.nodeKey] ?? [] : []) {
      // Shared range renderers measure their own overlays. Cell colours require no rectangles.
      if (editor.features.standoffPropertyRendering && !decoration.excludable) continue;
      const fragments = fragmentsFor(decoration.range.start, decoration.range.end - 1);
      if(!editor.features.standoffPropertyRendering){
        search.push(...highlightShapes(decoration.id, fragments, decoration.fill).map(shape => ({ ...shape, propertyType: decoration.type })));
        if (decoration.active) search.push(...outlineShapes(`${decoration.id}:active`, fragments, "#8a5100"));
      }
      const position = decoration.excludable && origin ? exclusionPosition(fragments,{ left: origin.left / scale - surface.scrollLeft, top: origin.top / scale - surface.scrollTop, width: origin.width / scale },{ width: window.innerWidth / scale,height: window.innerHeight / scale }) : undefined;
      if (position) controls.push({ owner: decoration.owner,id: decoration.id,label: decoration.excludeLabel,title: decoration.excludeTitle,...position,active: decoration.active,fragments });
    }
    rendering.measure(fragmentsFor,(start,end,height)=>allocateUnderlineLane(occupied,start,end,height));
    if (runs && cachedLayout) {
      const marks: {colour:string;path:string}[] = [];
      const styled = runs().runs;
      const baseColour = getComputedStyle(flow).color;
      for (const [i,run] of styled.entries()) {
        if (!run.style.color && !run.classes) continue;
        const span = flow.children[cellLayout() ? run.start : i];
        if (!span) continue;
        const colour = getComputedStyle(span).color;
        if (colour === baseColour) continue;
        const fragments = fragmentsFor(run.start,(styled[i+1]?.start ?? textLength())-1);
        marks.push({colour,path:lineInk(visualLines(fragments,true))});
      }
      setColouredInk(marks);
    }
    if (cachedLayout) {
      // Copy only durable semantic ranges. Hover/caret/search geometry remains session-local.
      for (const a of annotations()) {
        if (a.isDeleted || a.start === undefined || a.end === undefined) continue;
        const key = a.start + ':' + a.end, measured = fragmentCache.get(key);
        if (measured) cachedLayout.ranges[key] = measured;
      }
    }
    if (runs) {
      setInk(cachedLayout?.path ?? '');
      setInkHeight(cachedLayout?.height);
      setMeasureCells(false);
    }
    // An inline containing block anchors absolutely positioned overlays at its
    // first fragment; shared range geometry uses the union's bounding origin.
    if (inlineOrigin) {
      const x = `${(surfaceRect.left - inlineOrigin.left) / scale}px`, y = `${(surfaceRect.top - inlineOrigin.top) / scale}px`;
      if (inlineOverlayOffset !== `${x},${y}`) { inlineOverlayOffset = `${x},${y}`; surface.style.setProperty('--inline-overlay-x', x); surface.style.setProperty('--inline-overlay-y', y); }
    }
    setHighlighterShapes(highlighters);
    setForegroundShapes(foreground);
    setRegionEffects(regions);
    setNoiseRegions(noises);
    setSuperpositionAnchors(superpositionRegions);
    setSelectionShapes(selected);
    setSearchShapes(search);
    setExclusions(controls);
    // Reading text can reflow later inline readings even when their canonical
    // content is unchanged. Reuse their existing layout owners and caches.
    if (!Object.keys(node()?.ownedRelations ?? {}).some(isReadingRelation)) return;
    for(const cellKey of node()?.inlineContent??[]){const cell=projection.node(cellKey);if(cell?.viewType!=='inline-alternative-cell')continue;
      for(const name of cell.payload.readings as string[])editor.mounts.get(node()!.ownedRelations[name])?.invalidateInlineLayout?.();
    }
  };

  let segmenter: Intl.Segmenter | undefined;
  let caretSurface: ReturnType<typeof editor.caretModes.mount> | undefined;
  const scheduleMeasure = (bubble=true) => {
    if(bubble)inlineParentLayout?.();
    if(props.inline)editor.measurements.invalidateRanges(props.nodeKey);
    if(disposed || !editor.visualEffects.alive())return;
    untrack(() => editor.caretModes.invalidateLayout(props.nodeKey));
    if (frame) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
      else clearTimeout(frame);
    }
    if (activity && !activity().visible) { frame = 0; return; }
    frame = typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(measure)
      : (setTimeout(measure, 0) as unknown as number);
  };
  createEffect(()=>{draft()?.revision();untrack(scheduleMeasure);});
  const onCandidateScroll = () => { if (searchVisible && (editor.decorations.nodes[props.nodeKey] ?? []).some(d => d.excludable)) scheduleMeasure(); };

  const mountNative = () => {
    if(editor.features.inlineCharacterSurfaces) createEffect(()=>{
      const sources=rendering.surfaces();
      const owner=node();
      const requests:CharacterSurfaceRequest[]=[];
      if(!draft())for(const item of sources){
        const {start,end,key}=item.source;
        if(end!==start+1||!Number.isInteger(start)||sources.some(other=>other!==item&&other.source.start<end+1&&other.source.end>start-1))continue;
        if(item.bindings.length!==1)continue;
        const binding=item.bindings[0],renderer=binding.renderer;
        if(renderer.target!=='character-surface')continue;
        const cellKey=owner?.inlineContent[start],cell=cellKey?projection.state.nodes[cellKey]:undefined;
        const text=String(cell?.payload.text??'');
        const nextKey=owner?.inlineContent[end],next=String(nextKey?projection.state.nodes[nextKey]?.payload.text??'':'');
        // A combining continuation is not a single-Cell grapheme.
        if(cell?.viewType!=='text-cell'||! /^[A-Z]$/.test(text)||/^[\p{Mark}\u200c\u200d\u202a-\u202e\u2066-\u2069]/u.test(next))continue;
        if(concealedRanges().some(r=>hasActiveRange(r.annotation)&&r.annotation.start<=start&&r.annotation.end>=start)||superpositions().some(r=>r.active!=='source'&&r.start<=start&&r.end>=start))continue;
        const element=(flowCellAt(flow, start)) as HTMLElement|undefined;
        if(!element||element.dataset.inlineKey!==cellKey)continue;
        requests.push({identity:key,cell:element,text,renderer,params:binding.params()});
      }
      untrack(()=>{
        if(!requests.length){characterHost?.dispose();characterHost=undefined;return;}
        characterHost??=new CharacterSurfaceHost(flow,scheduleMeasure);
        characterHost.update(requests);
      });
    });
    document.addEventListener("scroll",onCandidateScroll,true);
    const composition=projection.isCompact(props.nodeKey)?compactComposition(editor,props.nodeKey,flow,captureSelection,restoreSelection):undefined;
    onCleanup(()=>composition?.dispose());
    disposeMount = editor.mounts.register(props.nodeKey, {
      contextActions: origin => {
        const pivot=sessionFor(editor);
        if(passive)return [];
        const selection = captureSelection() ?? editor.mounts.inlineSelection(props.nodeKey);
        const actions = [...waypointMenu(editor,props.nodeKey,selection), ...tetherMenu(editor,props.nodeKey,selection), ...stickyActions(editor,props.nodeKey,selection), ...ghostActions(editor,props.nodeKey,selection), ...noteActions(editor, props.nodeKey, selection), ...portalActions(editor,props.nodeKey,selection)];
        if (!pivot) return actions;
        const hit=origin&&characterIndex(origin.target.closest(characterSelector));
        const caret=hit!==undefined?logical(hit):captureSelection()?.head??editor.mounts.inlineSelection(props.nodeKey)?.head;
        const anchor=typeof caret==='number'&&anchorAt(editor,props.nodeKey,caret,origin?.point);
        return anchor?[...actions, {label:'Unfold Pivot',restoreFocus:false,run:()=>{
          pivot.open(anchor);
          if(pivot.visible()&&pivot.anchor()?.nodeKey===props.nodeKey&&pivot.anchor()?.propertyId===anchor.propertyId&&typeof caret==='number'){
            flow.focus({preventScroll:true});restoreSelection({anchor:caret,head:caret});
          }
        }}]:actions;
      },
      compactComposition:composition?.phase,
      root,
      focusElement: flow,
      inputPolicy: passive ? "opaque-widget" : "standoff",
      invalidateInlineLayout:()=>scheduleMeasure(false),
      focus: () => flow.focus({ preventScroll: true }),
      captureInlineSelection: captureSelection,
      restoreInlineSelection: restoreSelection,
      presentProvisional: value=>{if(value&&!editor.canEditText(props.nodeKey))throw Error('Base text is protected; annotate the existing selection instead.');setDraft(value);scheduleMeasure();},
      finishProvisionalComposition:()=>{
        // Native composition can insert unowned Text nodes or alter an existing
        // text span. Reconcile within the character owner before applying the
        // composition result to the draft; the Solid fallback otherwise retains
        // its unchanged string binding and leaves native text behind.
        const d=draft();if(!d)return;
        for(const child of Array.from(flow.childNodes)){
          if(child.nodeType===Node.TEXT_NODE){child.remove();continue;}
          if(!(child instanceof HTMLElement))continue;
          const key=child.dataset.inlineKey??child.dataset.provisionalCell,cell=key&&d.cell(key);
          if(!cell||child.querySelector('img')||child.dataset.superpositionId)continue;
          if(child.firstChild?.nodeType===Node.TEXT_NODE&&child.childNodes.length===1)child.firstChild.nodeValue=cell.text;
          else child.replaceChildren(document.createTextNode(cell.text));
        }
      },
      inlinePoint: (node, offset) => flow.contains(node) ? logical(pointBoundary(flow, node, offset)) : undefined,
      inlinePointAt: (x, y) => {
        // Browser caret hit tests can remain pinned to the active editing host
        // while dragging. Resolve against the actual paragraph under the pointer.
        const addresses = addressesFor(flow);
        if (addresses) {
          const target = flow.ownerDocument.elementFromPoint?.(x,y)?.closest(characterSelector);
          const index = target && addresses.indexOf(target);
          if (target && typeof index === 'number') {
            for (const rect of target.getClientRects()) {
              if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)
                return logical(index + Number(x >= (rect.left+rect.right)/2));
            }
          }
        }
        let closest = 0, distance = Infinity;
        Array.from(flow.children).forEach(cell => {
          const index = characterIndex(cell);
          if (index === undefined) return;
          for (const rect of Array.from(cell.getClientRects())) {
            const dy = Math.max(rect.top - y, 0, y - rect.bottom);
            const dx = Math.max(rect.left - x, 0, x - rect.right);
            const score = dy * dy * 10000 + dx * dx;
            if (score < distance) { distance = score; closest = index + (x >= (rect.left + rect.right) / 2 ? 1 : 0); }
          }
        });
        return logical(closest);
      },
      adjacentGrapheme: (index,direction) => {
        const addresses = addressesFor(flow), owner = node();
        if (!addresses || !owner || draft()) return;
        const spans = editor.repository.readState().contents[owner.contentKey]?.compactInline?.spans;
        if (spans?.length !== 1 || spans[0].kind !== 'text') return;
        const text = spans[0].text, cell = addresses.elementAt(index);
        const offset = cell ? addresses.utf16Offset(cell)! : text.length;
        if (typeof Intl.Segmenter !== 'function') return Math.max(0,Math.min(index+direction,addresses.length));
        segmenter ??= new Intl.Segmenter(undefined,{granularity:'grapheme'});
        const part = segmenter.segment(text).containing(direction < 0 ? offset-1 : offset);
        if (part) return addresses.logicalOffset(part.index + (direction > 0 ? part.segment.length : 0));
      },
      inlineBoundary: index => {
        index=presented(index);
        if (addressesFor(flow)) return restoreBoundary(flow,index);
        const length = flowCellCount(flow);
        const cell = flowCellAt(flow, Math.min(index, length - 1));
        if (cell?.firstChild?.nodeType === Node.TEXT_NODE) return { node: cell.firstChild, offset: index < length ? 0 : cell.firstChild.textContent!.length };
        return restoreBoundary(flow, index);
      },
      captureText: () => {
        const provisional = draft();
        if (provisional) return provisional.text();
        let child = flow.firstElementChild;
        return (node()?.inlineContent ?? []).map((key, index) => {
          while (child?.hasAttribute('data-inline-marker')) child = child.nextElementSibling;
          const cell = child;
          child = child?.nextElementSibling ?? null;
          if (projection.state.nodes[key]?.viewType === 'inline-alternative-cell') return '\uFFFC';
          const projected = superpositions().some(p => p.active !== 'source' && p.start <= index && p.end >= index);
          return String((projected ? undefined : cell?.textContent) ?? projection.state.nodes[key]?.payload.text ?? '');
        }).join('');
      },
    });
    if (!passive && editor.features.caretModes) {
      caretSurface = editor.caretModes.mount(props.nodeKey, flow, root.closest('[data-block-type="document-block"], [data-block-type="main-list-block"], [data-block-type="membrane-block"]') ?? root.parentElement ?? root, () => coordinates?.scale() ?? 1);
      caretSurface.visible((!activity || activity().visible) && typeof IntersectionObserver === "undefined");
    }
  };
  onMount(() => {
    if (runs) {
      disposeMount = editor.mounts.register(props.nodeKey, {
        root, focusElement:flow, inputPolicy:'container', compactRangeGeometry:true, focus:()=>{},
        inlineBoundary:index=>runs().boundary(flow,index,cellLayout()),
      });
    } else mountNative();
    if (runs) {
      const fonts = () => {editor.measurements.invalidateRanges(props.nodeKey);scheduleMeasure();};
      document.fonts?.addEventListener('loadingdone',fonts);
      onCleanup(()=>document.fonts?.removeEventListener('loadingdone',fonts));
    }
    onCleanup(observeFontLayout(surface,()=>{editor.measurements.invalidateRanges(props.nodeKey);scheduleMeasure();}));
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => scheduleMeasure());
      observer.observe(surface);
    }
    if (typeof IntersectionObserver !== "undefined") {
      visibilityObserver = new IntersectionObserver(entries => {
        const visible = entries[0]?.isIntersecting ?? false;
        caretSurface?.visible(visible && (!activity || activity().visible));
        if (visible !== searchVisible) {
          searchVisible = visible;
          if (!coordinates?.scaledScrollport?.() || editor.decorations.nodes[props.nodeKey]?.length) scheduleMeasure();
        }
      });
      visibilityObserver.observe(surface);
    }
    scheduleMeasure();
    if (activity) createEffect(() => {
      const visible = activity().visible;
      untrack(() => {
        caretSurface?.visible(visible && searchVisible);
        scheduleMeasure();
      });
    });
  });

  createEffect(() => {
    // In a uniformly scaled scrollport the flow and its SVG share one transform.
    // Local fragments survive camera zoom. Exclusion controls clip in client space.
    if (!coordinates?.scaledScrollport?.() || editor.decorations.nodes[props.nodeKey]?.some(d => d.excludable)) coordinates?.scale();
    if (runs) {
      props.reading?.();
      runs();
      appearance();
      editor.measurements.invalidateRanges(props.nodeKey);
    }
    editor.effects.track();
    rendering.layout();
    rendering.layoutClasses();
    textLength();
    concealedRanges();
    selectedShowHideRanges();
    const owner = node();
    if (owner && editor.repository.residentAnnotations(owner.contentKey)) {
      editor.repository.state.contents[owner.contentKey]?.inlineRevision;
      // Local definitions are immutable for the lifetime of this resident
      // binding. External definitions can change between text edits.
      linkedLayoutInputs();
    } else JSON.stringify(annotations());
    for (const property of superpositions()) {
      const alternative = projection.state.nodes[node()?.ownedRelations[property.alternatives[0]] ?? ""];
      alternative?.inlineContent.length;
      JSON.stringify(alternative?.payload.standoffProperties);
    }
    selectionGeometry();
    temporaryLayout();
    editor.crossText.segments[props.nodeKey]?.start;
    editor.crossText.segments[props.nodeKey]?.end;
    const preview = editor.overlays.overlays.find(overlay => overlay.ownerKey === props.nodeKey && overlay.viewType === "annotation-panel")?.annotationPreview;
    preview?.start; preview?.end;
    scheduleMeasure();
  });

  onCleanup(() => {
    disposed = true;
    if(!projection.state.nodes[props.nodeKey])editor.decorations.removeOccurrence(props.nodeKey);
    document.removeEventListener("scroll",onCandidateScroll,true);
    characterHost?.dispose();
    caretSurface?.dispose();
    editor.measurements.releaseCaret(props.nodeKey);
    disposeMount?.();
    if (runs) editor.measurements.invalidateRanges(props.nodeKey);
    editor.annotationEvents.remove(props.nodeKey);
    observer?.disconnect();
    visibilityObserver?.disconnect();
    if (frame) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
      else clearTimeout(frame);
    }
  });

  // Solid owns the paragraph and its surrounding controls. The cell updater is
  // created after the flow element so initial cells exist before mount/selection
  // restoration, without a reactive owner for each character.
  const CharacterFlow = () => {
    let element!: HTMLElement;
    if (runs) {
      const el = <div ref={el=>{flow=el;}} class="reactive-standoff-flow" data-reading-flow=""
        style={{height:!cellLayout() && inkHeight() !== undefined ? inkHeight()+'px' : undefined}}
        data-empty-line={/^[\r\n]*$/.test(readingText!())} data-local-waypoint={localWaypoints()}
        data-geometric-ink={!!ink() && !cellLayout()} aria-readonly="true"/> as HTMLDivElement;
      createRenderEffect(()=>{
        const fragment = document.createDocumentFragment();
        const exact = cellLayout();
        for (const run of runs().runs) {
          const template = document.createElement('span');
          template.className = run.classes;
          for (const [key,value] of Object.entries(run.style)) template.style.setProperty(key,String(value));
          for (const text of exact ? run.text : [run.text]) {
            const span = template.cloneNode(false) as HTMLElement;
            span.textContent = text;
            fragment.append(span);
          }
        }
        el.replaceChildren(fragment);
      });
      return el;
    }
    const output = (
        <Dynamic component={props.inline?'span':'div'}
          ref={(el: HTMLElement) => { flow = el; element = el; }}
          class="reactive-standoff-flow"
          data-local-waypoint={localWaypoints()}
          contentEditable={!passive && editor.canEditText(props.nodeKey) && !editor.crossText.segments[props.nodeKey]}
          tabIndex={0}
          aria-readonly={passive || !editor.canEditText(props.nodeKey) || !!editor.crossText.segments[props.nodeKey]}
          role="textbox"
          aria-multiline="true"
          spellcheck={true}
        >
          {!editor.features.directDomCharacterCells && <For each={draft()?.sequence().map(c=>c.key)??node()?.inlineContent ?? []}>
            {(cellKey, index) => {
              const sourceIndex=()=>draft()?.cell(cellKey)?.canonicalIndex??index();
              const provisional=()=>draft()?.cell(cellKey)?.role;
              const cell = () => projection.state.nodes[cellKey]??(draft()?.cell(cellKey)?{viewType:'text-cell',payload:{text:draft()!.cell(cellKey)!.text}} as unknown as BlockNode:undefined);
              const projected = () => superpositions().find(property =>
                property.active !== "source" && sourceIndex() >= property.start && sourceIndex() <= property.end &&
                !!node()?.ownedRelations[property.active]);
              return (
                <Show when={!projected() || sourceIndex() === projected()!.start} fallback={<span
                  class={["reactive-superposition-source-cell",classesAt(rendering.classes(),sourceIndex())].filter(Boolean).join(" ")}
                  data-inline-key={cellKey}
                  ref={el => { if (editor.features.identityDomCharacterAddressing) bindCharacterIndex(el, index); }}
                      data-inline-index={editor.features.identityDomCharacterAddressing ? undefined : index()}
                  aria-hidden="true"
                >{String(cell()?.payload.text ?? "")}</span>}>
                  <Show when={projected()} fallback={<Show when={cell()?.viewType==='inline-alternative-cell'} fallback={<Show
                    when={cell()?.viewType === "image-cell"}
                    fallback={<span
                      data-inline-key={provisional()?undefined:cellKey}
                      data-provisional-cell={provisional()?cellKey:undefined}
                      ref={el => { if (editor.features.identityDomCharacterAddressing) bindCharacterIndex(el, index); }}
                      data-inline-index={editor.features.identityDomCharacterAddressing ? undefined : index()}
                      class={provisional()&&provisional()!=='draft-text'?'scry-bracket-cell':classesAt(rendering.classes(),sourceIndex())}
                      style={cellStyleAt(cellStyles(), sourceIndex())}
                      classList={{ "reactive-standoff-cell--concealed": concealedRanges().some(({ annotation }) => hasActiveRange(annotation) && annotation.start <= sourceIndex() && annotation.end >= sourceIndex()) }}
                    >{(cell()?.payload.text as string | undefined) ?? ""}</span>}
                  >
                    <span
                      class={["reactive-inline-image",classesAt(rendering.classes(),sourceIndex())].filter(Boolean).join(" ")}
                      data-inline-key={cellKey}
                      ref={el => { if (editor.features.identityDomCharacterAddressing) bindCharacterIndex(el, index); }}
                      data-inline-index={editor.features.identityDomCharacterAddressing ? undefined : index()}
                      contentEditable={false}
                      role="img"
                      data-image-placeholder={!managedAsset(cell()?.payload.asset) && !cell()?.payload.src ? "Image not loaded" : undefined}
                      aria-label={!managedAsset(cell()?.payload.asset) && !cell()?.payload.src
                        ? `Image not loaded${cell()?.payload.alt ? `: ${cell()!.payload.alt}` : ""}`
                        : String(cell()?.payload.alt || "Inline image")}
                    >
                      <img
                        ref={image => { createEffect(() => { const asset = managedAsset(cell()?.payload.asset); if (asset) { const release = editor.clipboard.assets.bind(image, asset); onCleanup(release); } }); }}
                        src={managedAsset(cell()?.payload.asset) ? undefined : String(cell()?.payload.src ?? "") || undefined}
                        alt={String(cell()?.payload.alt ?? "")}
                        width={cell()?.payload.width as number | undefined}
                        height={cell()?.payload.height as number | undefined}
                        onLoad={event => {
                          if (managedAsset(cell()?.payload.asset)) { scheduleMeasure(); return; }
                          // A cached image can finish after its transient view is disposed.
                          if (!event.currentTarget.isConnected || !cell()?.payload.src || !editor.node(cellKey)) return;
                          if(!passive)editor.commands.updateInlineImage(cellKey, { status: "ready" });
                          scheduleMeasure();
                        }}
                        onError={event => {
                          if (event.currentTarget.isConnected && cell()?.payload.src && editor.node(cellKey)) if(!passive)editor.commands.updateInlineImage(cellKey, { status: "failed" });
                        }}
                      />
                    </span>
                  </Show>}><span class="reactive-inline-alternative-cell" data-inline-key={cellKey} ref={el => { if (editor.features.identityDomCharacterAddressing) bindCharacterIndex(el, index); }}
                      data-inline-index={editor.features.identityDomCharacterAddressing ? undefined : index()} contentEditable={false} style={cellStyleAt(cellStyles(),sourceIndex())}><InlineAlternativeView hostKey={props.nodeKey} cellKey={cellKey} invalidate={scheduleMeasure}/></span></Show>}>{property => <ProjectedAlternative
                    cellKey={cellKey} nodeKey={node()!.ownedRelations[property().active]}
                    sourceIndex={index()}
                    sourceEnd={property().end}
                    propertyId={property().id}
                    classes={classesAt(rendering.classes(),sourceIndex())}
                  />}</Show>
                </Show>
              );
            }}
          </For>}
        </Dynamic>
    );
    if (editor.features.directDomCharacterCells) {
      const cells = new DirectCharacterCells(element, (key, status) => {
        if (managedAsset(editor.node(key)?.payload.asset)) { if (status === "ready") scheduleMeasure(); return; }
        if (!editor.node(key)?.payload.src) return;
        if(!passive)editor.commands.updateInlineImage(key, { status });
        if (status === "ready") scheduleMeasure();
      }, (image, asset) => editor.clipboard.assets.bind(image, asset),
        (element,key)=>render(()=>runWithOwner(viewOwner,()=> <InlineAlternativeView hostKey={props.nodeKey} cellKey={key} invalidate={scheduleMeasure}/>),element), editor.features.identityDomCharacterAddressing);
      if (cells.addresses) cells.addresses.lookupResident = (element,index) => {
        const owner = node();
        if (!draft() && owner && owner.inlineContent[index] === element.getAttribute('data-inline-key'))
          return editor.repository.residentCharacterAt(owner.contentKey,index);
      };
      let last: {keys: readonly string[]; paint:CharacterStyles} | undefined;
      createRenderEffect(() => {
        const owner = node();
        const styles = cellStyles();
        const classRuns = rendering.classes();
        const concealed = concealedRanges();
        const projected = superpositions().filter(property => property.active !== "source" && !!owner?.ownedRelations[property.active]);
        const alternatives = new Map(projected.map(property => {
          const alternative = projection.state.nodes[owner!.ownedRelations[property.active]];
          const runs = compileCellStyleRuns(((alternative?.payload.standoffProperties as StandoffAnnotation[] | undefined) ?? [])
            .map(annotation => editor.linkedAnnotations.resolve(annotation, alternative?.contentKey) as StandoffAnnotation));
          return [property.id, {
            id: property.id, end: property.end,
            cells: (alternative?.inlineContent ?? []).map((key, index) => ({
              key, text: String(projection.state.nodes[key]?.payload.text ?? ""), style: cellStyleAt(runs, index),
            })),
          }];
        }));
        const sequence = owner?.inlineContent ?? [];
        const keys = unwrap(sequence);
        const provisional = draft();
        const compact = cells.addresses && owner && editor.repository.state.contents[owner.contentKey]?.compactInline;
        const plain = !!compact && compact.spans.length <= 1 && (!compact.spans.length || compact.spans[0].kind === 'text')
          && !provisional && !concealed.length && !projected.length;
        const paint = {styles,classes:classRuns};
        const rawNodes = unwrap(projection.state.nodes);
        const plainCell = (index:number):CharacterCellPresentation => {
          if (cellWork) cellWork.characterDescriptors++;
          const key = keys[index];
          return {key,index,text:String(rawNodes[key].payload.text),classes:classesAt(classRuns,index),style:cellStyleAt(styles,index)};
        };
        const edit = projection.characterEdits.get(keys);
        if (plain && last && edit?.previous.deref() === last.keys && cells.addresses!.length === keys.length-edit.added+edit.end-edit.start) {
          cells.spliceText(edit.start, edit.end, Array.from({length:edit.added}, (_,i) => plainCell(edit.start+i)));
          updateSurvivingStyles(last.paint,paint,keys.length,edit.start,edit.end,edit.added,i=>cells.styleText(plainCell(i)));
        } else if (plain && last?.keys === keys && edit && keys.length === cells.addresses!.length) {
          updateSurvivingStyles(last.paint,paint,keys.length,keys.length,keys.length,0,i=>cells.styleText(plainCell(i)));
        } else if (plain) {
          cells.update(keys.map((_,i) => plainCell(i)));
        } else {
          const presentation=sequence.map((key, index): CharacterCellPresentation => {
            if (cellWork) cellWork.characterDescriptors++;
            const cell = projection.state.nodes[key];
            const classes=classesAt(classRuns,index);
            const property = projected.find(property => index >= property.start && index <= property.end);
            if (property) return { key, index, classes, text: String(cell?.payload.text ?? ""),
              hiddenSource: index !== property.start,
              alternative: index === property.start ? alternatives.get(property.id) : undefined };
            if(cell?.viewType==='inline-alternative-cell')return {key,index,text:'',slot:true,classes,style:cellStyleAt(styles,index)};
            if (cell?.viewType === "image-cell") return { key, index, classes, text: "", image: {
              asset: managedAsset(cell.payload.asset), src: String(cell.payload.src ?? ""), alt: String(cell.payload.alt ?? ""), label: String(cell.payload.alt ?? "Inline image"),
              width: cell.payload.width as number | undefined, height: cell.payload.height as number | undefined,
            } };
            return { key, index, text: String(cell?.payload.text ?? ""), classes, style: cellStyleAt(styles, index),
              concealed: concealed.some(({ annotation }) => hasActiveRange(annotation) && annotation.start <= index && annotation.end >= index) };
          });
          cells.update(provisional?.present(presentation)??presentation);
        }
        last = plain ? {keys,paint} : undefined;
      });
      onCleanup(() => cells.dispose());
    }
    return output;
  };

  return (
    <Dynamic component={props.inline?'span':'div'}
      ref={root}
      class={`abstract-block reactive-standoff-block ${props.inline?'native-inline-reading':''} ${appearance().classes.join(" ")}`}
      style={appearance().style}
      classList={{ "reactive-block--focused": editor.focus.state.focusedKey === props.nodeKey, "reactive-task-row": editor.features.taskLists && taskState(node()) !== undefined, "reactive-task-row--checked": editor.features.taskLists && taskState(node()) === true }}
      data-block-id={(node()?.payload.id as string | undefined) ?? ""}
      data-client-id={props.nodeKey}
      data-runtime-key={props.nodeKey}
      data-task-item={editor.features.taskLists && taskState(node()) !== undefined ? props.nodeKey : undefined}
      data-block-type="standoff-editor-block"
    >
      <Show when={editor.features.taskLists && taskState(node()) !== undefined}><StandaloneTaskDisclosure nodeKey={props.nodeKey} /><TaskControl nodeKey={props.nodeKey} /></Show>
      <Dynamic component={props.inline?'span':'div'} ref={surface} class="reactive-standoff-surface" onClick={(event:MouseEvent) => {
        if(editor.mounts.resolveEvent(event)?.nodeKey!==props.nodeKey)return;
        const pivot=sessionFor(editor);
        if(pivot&&!passive&&(event.altKey||pivot.picking())){
          const hit=characterIndex((event.target as Element).closest(characterSelector));
          const at=hit===undefined?captureSelection()?.head:logical(hit);
          const anchor=at!==undefined&&anchorAt(editor,props.nodeKey,at,{x:event.clientX,y:event.clientY});
          if(anchor){event.preventDefault();event.stopPropagation();pivot.open(anchor);return;}
        }
        if(!passive){editor.gloss.click(props.nodeKey,event);return;}
        const index=characterIndex((event.target as Element).closest(characterSelector));
        if (index === undefined) return;
        const link=annotations().find(p=>p.type==='reference/url'&&!p.isDeleted&&p.start!==undefined&&p.end!==undefined&&p.start<=index&&p.end>=index);
        if(link){try{const url=new URL(String(link.value));if(['http:','https:','mailto:'].includes(url.protocol)){event.preventDefault();window.open(url.href,'_blank','noopener,noreferrer');}}catch{/* Invalid links remain inert. */}}
      }} onPointerMove={hoverCandidate} onPointerLeave={() => setHovered(undefined)}>
        <Show when={!runs || highlighterShapes().length}><DecorationLayer class="reactive-annotation-layer reactive-annotation-layer--foreground" shapes={highlighterShapes().filter(shape=>!shape.annotationKey||legacySvgKeys().has(shape.annotationKey))} blendMode="color-dodge" /></Show>
        <Show when={!runs || selectionShapes().length}><DecorationLayer class="reactive-selection-layer" shapes={selectionShapes()} /></Show>
        <Show when={!runs || searchShapes().length}><DecorationLayer class="reactive-selection-layer reactive-search-layer" shapes={searchShapes()} /></Show>
        <For each={exclusions()}>{control => <button type="button" class="candidate-exclusion" data-candidate-exclusion data-native-context-menu aria-label={control.label ?? "Exclude this match"} title={control.title ?? "Exclude this match"} classList={{ "candidate-exclusion--visible": control.active || hovered() === `${control.owner}:${control.id}` }} style={{ left: `${control.x}px`,top: `${control.y}px` }}
          onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
          onClick={event => { event.preventDefault(); event.stopPropagation(); editor.decorations.exclude(control.owner,control.id, document.activeElement === event.currentTarget); }}
          onKeyDown={event => { event.stopPropagation(); if (event.key === "Enter" || event.key === " ") { event.preventDefault(); editor.decorations.exclude(control.owner,control.id, document.activeElement === event.currentTarget); } }}
        >×</button>}</For>
        <Show when={!runs || rendering.overlays().some(b=>b.source().owner.kind==='session')}><RangeEffectLayer class="reactive-selection-layer reactive-search-layer" bindings={rendering.overlays().filter(binding=>binding.source().owner.kind==='session')} /></Show>
        <CharacterFlow />
        <Show when={ink()}>{path=><svg class="reactive-selection-layer block-geometric-ink" aria-hidden="true"><path d={path()}/><For each={colouredInk()}>{mark=><path fill={mark.colour} d={mark.path}/>}</For></svg>}</Show>
        <SuperpositionLayer owner={node} anchors={superpositionAnchors()} />
        <Show when={!runs || rendering.overlays().some(b=>b.source().owner.kind==='annotation')}><RangeEffectLayer class="reactive-annotation-layer reactive-annotation-layer--foreground" bindings={rendering.overlays().filter(binding=>binding.source().owner.kind==='annotation')} /></Show>
        <RegionEffectLayer regions={regionEffects().filter(region=>activeVisualKeys().has(region.annotationKey))} />
        <NoiseLayer regions={noiseRegions().filter(region=>activeVisualKeys().has(region.annotationKey))} />
        <Show when={!runs || foregroundShapes().length}><DecorationLayer class="reactive-annotation-layer reactive-annotation-layer--foreground" shapes={foregroundShapes().filter(shape=>!shape.annotationKey||legacySvgKeys().has(shape.annotationKey))} active={key => editor.annotationEvents.isActive(props.nodeKey,key)} /></Show>
      </Dynamic>
      <Show when={!passive && projection.ghostSources?.hasAnchors(node()?.contentKey ?? '')}>
        <GhostMarkers flow={flow} source={node()!} annotations={annotationSource()} presented={presented}/>
      </Show>
      <Show when={editor.features.liminalSpaces && !passive && projection.noteSources?.hasAnchors(node()?.contentKey ?? '')}>
        <NoteMarkers flow={flow} presented={presented} invalidate={() => {
          editor.measurements.invalidateRanges(props.nodeKey);
          scheduleMeasure();
        }} editor={editor} source={node()!} annotations={annotationSource()} />
      </Show>
      <RelationBlocks parentKey={props.nodeKey} />
      <ChildBlocks parentKey={props.nodeKey} />
    </Dynamic>
  );
}
