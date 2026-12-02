import {restoreShiftedDates,type NumericDateOrder} from './dates';
import {restoreShiftedPartialDates,type ShiftedPartial} from './partial-dates';
import {restoreText,type MappingEntry} from './replace';
import {collectStage,type RestorationSpan,type RestorationEdit} from './restoration-spans';

export function restoreForReview(reply:string,mapping:readonly MappingEntry[],shiftedDates:readonly string[],partialDates:readonly ShiftedPartial[],offset:number,numericOrder:NumericDateOrder){
  let restoredSpans:RestorationSpan[]=[],issueSpans:RestorationSpan[]=[];
  let edits:RestorationEdit[]=[];
  const collect=(text:string)=>{
    restoredSpans=collectStage(restoredSpans,edits,text,true);
    issueSpans=collectStage(issueSpans,edits,text,false);
    edits=[];
  };
  const partial=restoreShiftedPartialDates(reply,partialDates,{numericOrder,offsetDays:offset,shiftedFullDates:shiftedDates},edit=>edits.push(edit));
  collect(partial.text);
  const full=restoreShiftedDates(partial.text,shiftedDates,offset,{numericOrder,restoreDerivedDates:partialDates.length>0},edit=>edits.push(edit));
  collect(full.text);
  const result=restoreText(full.text,mapping,edit=>edits.push(edit));
  collect(result.text);
  return {...result,restoredSpans,issueSpans,warnings:[...partial.warnings,...full.warnings]};
}
