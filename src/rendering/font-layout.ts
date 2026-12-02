/** Inherited font changes can alter glyph bounds without resizing a Block.
 * Notify existing measurement owners, scoped to the changed presentation. */
const eventName='mutable:font-layout';
const revisions = new WeakMap<Element, number>();
let revision = 0;

export function notifyFontLayoutChange(scope: HTMLElement) {
  revisions.set(scope, ++revision);
  scope.dispatchEvent(new CustomEvent(eventName, { bubbles: true }));
}

/** Includes font changes scoped to an ancestor, even when a styled descendant
 * inherits different metrics from its enclosing flow. */
export function fontLayoutVersion(element: Element) {
  let latest = 0;
  for (let scope: Element | null = element; scope; scope = scope.parentElement) {
    latest = Math.max(latest, revisions.get(scope) ?? 0);
  }
  return latest;
}
export function observeFontLayout(element:Element,refresh:()=>void){
 const doc=element.ownerDocument;
 const changed=(event:Event)=>{if(event.target instanceof Element&&event.target.contains(element))refresh();};
 doc.addEventListener(eventName,changed);
 return ()=>doc.removeEventListener(eventName,changed);
}
