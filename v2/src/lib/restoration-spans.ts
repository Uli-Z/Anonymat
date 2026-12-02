/** Local provenance for successful restorations and known failures.
 * Offsets refer to UTF-16 indices, as in the main screening engine.
 */
export interface RestorationSpan {start:number;end:number;text:string}
export interface RestorationEdit {
  start:number;end:number;outputStart:number;outputEnd:number;
  restored:boolean;
}
export type RestorationObserver=(edit:RestorationEdit)=>void;

/** Carry earlier output positions through subsequent, non-overlapping edits. */
export function remapRestorationSpans(spans:readonly RestorationSpan[],edits:readonly RestorationEdit[],text:string):RestorationSpan[]{
  const sorted=[...edits].sort((a,b)=>a.start-b.start);
  const out:RestorationSpan[]=[];
  let index=0,delta=0;
  for(const span of [...spans].sort((a,b)=>a.start-b.start)){
    while(index<sorted.length && sorted[index].end<=span.start){
      const edit=sorted[index++];
      delta+=(edit.outputEnd-edit.outputStart)-(edit.end-edit.start);
    }
    if(index<sorted.length && sorted[index].start<span.end)continue;
    const start=span.start+delta,end=span.end+delta;
    if(text.slice(start,end)===span.text)out.push({start,end,text:span.text});
  }
  return out;
}
export function collectStage(spans:readonly RestorationSpan[],edits:readonly RestorationEdit[],text:string,restored:boolean):RestorationSpan[]{
  const carried=remapRestorationSpans(spans,edits,text);
  return [...carried,...edits.filter(edit=>edit.restored===restored).map(edit=>({
    start:edit.outputStart,end:edit.outputEnd,text:text.slice(edit.outputStart,edit.outputEnd)
  }))].sort((a,b)=>a.start-b.start);
}
