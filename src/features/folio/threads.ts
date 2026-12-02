// Endpoints are occurrence-local geometry providers. Relationship kind and review status stay independent.
export interface ThreadLink {
  id:string; from:string; to:string;
  kind:'entity-mention'|'correspondence'|'retrieval'|'evidence'|'counter-evidence'|'inference';
  origin:'native-semantic-binding'|'lexical-match'|'retrieval-engine'|'ai-attributed'|'human-authored';
  review:'unverified'|'reviewed'|'not-applicable';
}
export interface Rect {left:number;right:number;top:number;bottom:number}
export interface ThreadEndpoint {occurrence:string;rects:readonly Rect[];clip:Rect}
export function clippedRect(rect: Rect, ...bounds: Rect[]): Rect | undefined {
  let { left, top, right, bottom } = rect;
  for (const bound of bounds) {
    left = Math.max(left, bound.left); top = Math.max(top, bound.top);
    right = Math.min(right, bound.right); bottom = Math.min(bottom, bound.bottom);
  }
  if (right > left && bottom > top) return { left, top, right, bottom };
}

export function threadCurve(x: number, y: number, tx: number, ty: number, vertical = false) {
  const mx = (x + tx) / 2, my = (y + ty) / 2;
  return vertical ? `M${x} ${y} C${x} ${my} ${tx} ${my} ${tx} ${ty}`
    : `M${x} ${y} C${mx} ${y} ${mx} ${ty} ${tx} ${ty}`;
}

export function resolveThreads(links:readonly ThreadLink[], endpoints:ReadonlyMap<string,ThreadEndpoint[]>,stage:Rect){
  const first = (endpoint: ThreadEndpoint) => {
    for (const rect of endpoint.rects) {
      const visible = clippedRect(rect, endpoint.clip, stage);
      if (visible) return visible;
    }
  };
  return links.flatMap(link=>(endpoints.get(link.from)??[]).flatMap(a=>(endpoints.get(link.to)??[]).flatMap(b=>{
    const start=first(a),end=first(b);if(!start||!end)return [];
    const right=start.left>end.left,x=(right?start.left:start.right)-stage.left,y=(start.top+start.bottom)/2-stage.top;
    const tx=(right?end.right:end.left)-stage.left,ty=(end.top+end.bottom)/2-stage.top;
    return [{...link,occurrences:[a.occurrence,b.occurrence],path:threadCurve(x,y,tx,ty)}];
  })));
}
