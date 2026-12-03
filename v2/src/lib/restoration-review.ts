import type {RestorationChange} from './restore-for-review';
import type {RestorationSpan} from './restoration-spans';

export interface RestorationCorrection {
  start:number;
  end:number;
  value:string;
}

export type ReviewChange=Omit<RestorationChange,'status'>&{status:RestorationChange['status']|'manual'};
export const changeKey=({start,end}:RestorationCorrection)=>start+':'+end;

export function mergeReviewChanges(reply:string,changes:readonly RestorationChange[],issues:readonly RestorationSpan[],corrections:readonly RestorationCorrection[]):ReviewChange[]{
  const events:ReviewChange[]=[...changes];
  let input=0,output=0,index=0;
  // Screening uses output offsets. Only unmodified gaps can be projected
  // directly onto the reply; existing replacements already have provenance.
  function reviewGap(end:number){
    const limit=output+end-input;
    while(index<issues.length && issues[index].end<=output)index++;
    while(index<issues.length && issues[index].start<limit){
      const issue=issues[index];
      const start=input+Math.max(issue.start,output)-output;
      const stop=input+Math.min(issue.end,limit)-output;
      if(start<stop)events.push({start,end:stop,value:reply.slice(start,stop),status:'review'});
      if(issue.end>limit)break;
      index++;
    }
    output=limit;
  }
  for(const change of changes){
    reviewGap(change.start);
    input=change.end;
    output+=change.value.length;
  }
  reviewGap(reply.length);
  const manual=[...corrections].sort((a,b)=>a.start-b.start);
  let correctionIndex=0;
  const kept=events.sort((a,b)=>a.start-b.start).filter(event=>{
    while(correctionIndex<manual.length && manual[correctionIndex].end<=event.start)correctionIndex++;
    return correctionIndex===manual.length || manual[correctionIndex].start>=event.end;
  });
  return [...kept,...manual.map(change=>({...change,status:'manual' as const}))].sort((a,b)=>a.start-b.start);
}

export function reviewParts(reply:string,changes:readonly ReviewChange[]){
  const parts:{input:string;output:string;change?:ReviewChange}[]=[];
  let pos=0;
  for(const change of changes){
    if(change.start>pos){
      const plain=reply.slice(pos,change.start);
      parts.push({input:plain,output:plain});
    }
    parts.push({input:reply.slice(change.start,change.end),output:change.value,change});
    pos=change.end;
  }
  parts.push({input:reply.slice(pos),output:reply.slice(pos)});
  return parts;
}

/** Preserve exact source anchors. If a browser edit is ambiguous across
 * repeated text, keep only the decisions that map to the same occurrence. */
export function remapCorrections(before:string,after:string,corrections:readonly RestorationCorrection[],selection?:{start:number;end:number}){
  if(before===after||!corrections.length)return [...corrections];
  const delta=after.length-before.length;
  let prefix=0,suffix=0;
  const length=Math.min(before.length,after.length);
  while(prefix<length&&before[prefix]===after[prefix])prefix++;
  while(suffix<length&&before[before.length-1-suffix]===after[after.length-1-suffix])suffix++;
  const removed=before.length-Math.min(length,prefix+suffix);
  const unambiguous=selection && selection.end-selection.start===removed
    && selection.start<=prefix && selection.end>=before.length-suffix;
  const start=unambiguous?selection.start:Math.min(prefix,length-suffix);
  const end=unambiguous?selection.end:Math.max(before.length-suffix,prefix+Math.max(0,-delta));
  return corrections.flatMap(change=>{
    if(change.end<=start)return [change];
    if(change.start>=end)return [{...change,start:change.start+delta,end:change.end+delta}];
    return [];
  });
}
