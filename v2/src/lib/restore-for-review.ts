import {restoreShiftedDates,type NumericDateOrder} from './dates';
import {restoreShiftedPartialDates,type ShiftedPartial} from './partial-dates';
import {restoreText,type MappingEntry} from './replace';
import {dateMarkerSpan,markedExpressions,type MarkerStyle} from './date-markers';
import type {RestorationSpan,RestorationEdit} from './restoration-spans';

export interface RestorationChange {
  start:number;
  end:number;
  value:string;
  status:'restored'|'derived'|'review';
}

export function restoreForReview(reply:string,mapping:readonly MappingEntry[],shiftedDates:readonly string[],partialDates:readonly ShiftedPartial[],offset:number,numericOrder:NumericDateOrder,requireDerivedMarkers=false,markerStyle:MarkerStyle='square',original?:string){
  const candidates:RestorationChange[]=[];
  // Scan the reply in every stage. Text produced by one replacement must never
  // be interpreted as another placeholder or newly formed date.
  function collect<T extends {text:string}>(run:(observe:(edit:RestorationEdit)=>void)=>T){
    const edits:RestorationEdit[]=[];
    const result=run(edit=>edits.push(edit));
    for(const edit of edits){
      candidates.push({
        start:edit.start,end:edit.end,
        value:result.text.slice(edit.outputStart,edit.outputEnd),
        status:edit.restored?(edit.derived?'derived':'restored'):'review'
      });
    }
    return result;
  }
  const full=collect(observe=>restoreShiftedDates(reply,shiftedDates,offset,{numericOrder,requireDerivedMarkers,markerStyle,
    limitUnmarkedYears:true,restoreDerivedDates:requireDerivedMarkers?partialDates.some(entry=>!entry.period):partialDates.length>0},observe));
  const partial=collect(observe=>restoreShiftedPartialDates(reply,partialDates,{numericOrder,offsetDays:offset,shiftedFullDates:shiftedDates,requireDerivedMarkers,markerStyle},observe));
  const dateChanges=new Set(candidates);
  const tokens=collect(observe=>restoreText(reply,mapping,observe));
  const literalMarkers=new Set(markedExpressions(original??'',markerStyle).map(span=>span.text));
  const changes:RestorationChange[]=[];
  const restoredSpans:RestorationSpan[]=[],issueSpans:RestorationSpan[]=[];
  let text='',pos=0;
  for(const candidate of candidates.sort((a,b)=>a.start-b.start||b.end-a.end)){
    if(candidate.start<pos)continue;
    const span=dateMarkerSpan(reply,candidate.start,candidate.end,markerStyle);
    const input=reply.slice(span.start,span.end);
    const collides=literalMarkers.has(input);
    const change=collides?{...candidate,value:reply.slice(candidate.start,candidate.end),status:'review' as const}:candidate;
    text+=reply.slice(pos,change.start);
    const output={start:text.length,end:text.length+change.value.length,text:change.value};
    (change.status==='review'?issueSpans:restoredSpans).push(output);
    changes.push(change);
    text+=change.value;
    pos=change.end;
  }
  return {...tokens,hasDerivedDate:changes.some(change=>change.status==='derived'&&dateChanges.has(change)),text:text+reply.slice(pos),changes,restoredSpans,issueSpans,warnings:[...partial.warnings,...full.warnings]};
}
