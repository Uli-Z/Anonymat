import {restoreShiftedDates,type NumericDateOrder} from './dates';
import {restoreShiftedPartialDates,type ShiftedPartial} from './partial-dates';
import {restoreText,type MappingEntry} from './replace';
import type {MarkerStyle} from './date-markers';
import {collectStage,type RestorationSpan,type RestorationEdit} from './restoration-spans';

export function restoreForReview(reply:string,mapping:readonly MappingEntry[],shiftedDates:readonly string[],partialDates:readonly ShiftedPartial[],offset:number,numericOrder:NumericDateOrder,requireDerivedMarkers=false,markerStyle:MarkerStyle='square'){
  let restoredSpans:RestorationSpan[]=[],issueSpans:RestorationSpan[]=[];
  let edits:RestorationEdit[]=[];
  const collect=(text:string)=>{
    restoredSpans=collectStage(restoredSpans,edits,text,true);
    issueSpans=collectStage(issueSpans,edits,text,false);
    edits=[];
  };
  // Both scanners read the original reply. A restored partial date adjacent to
  // a year must not become a fresh full-date candidate and shift twice.
  const partialEdits:RestorationEdit[]=[],fullEdits:RestorationEdit[]=[];
  const partial=restoreShiftedPartialDates(reply,partialDates,{numericOrder,offsetDays:offset,shiftedFullDates:shiftedDates,requireDerivedMarkers,markerStyle},edit=>partialEdits.push(edit));
  const full=restoreShiftedDates(reply,shiftedDates,offset,{numericOrder,requireDerivedMarkers,markerStyle,
    restoreDerivedDates:requireDerivedMarkers?partialDates.some(entry=>!entry.period):partialDates.length>0},edit=>fullEdits.push(edit));
  const replacements=[
    ...fullEdits.map(edit=>({edit,value:full.text.slice(edit.outputStart,edit.outputEnd),priority:0})),
    ...partialEdits.map(edit=>({edit,value:partial.text.slice(edit.outputStart,edit.outputEnd),priority:1}))
  ].sort((a,b)=>a.edit.start-b.edit.start||a.priority-b.priority||b.edit.end-a.edit.end);
  let dateText='',pos=0;
  for(const {edit,value} of replacements){
    if(edit.start<pos)continue;
    dateText+=reply.slice(pos,edit.start);
    const outputStart=dateText.length;
    dateText+=value;pos=edit.end;
    edits.push({...edit,outputStart,outputEnd:dateText.length});
  }
  dateText+=reply.slice(pos);collect(dateText);
  const result=restoreText(dateText,mapping,edit=>edits.push(edit));
  collect(result.text);
  return {...result,restoredSpans,issueSpans,warnings:[...partial.warnings,...full.warnings]};
}
