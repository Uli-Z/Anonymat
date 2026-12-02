import {scanDocument} from './detect';
import {scanDates,type NumericDateOrder} from './dates';
import {scanPartialDates} from './partial-dates';
import type {DetectionSettings} from './detect-types';
import type {LearnedRule} from './learned-rules';
import type {RestorationSpan} from './restoration-spans';

export function screenRestoration(text:string,restored:readonly RestorationSpan[],issues:readonly RestorationSpan[],numericOrder:NumericDateOrder,enabled:DetectionSettings={},learned:readonly LearnedRule[]=[]):RestorationSpan[]{
  const sorted=[...restored].sort((a,b)=>a.start-b.start);
  function covered(span:RestorationSpan):boolean{
    let pos=span.start,matched=false;
    // Successful output spans are disjoint; skip preceding entries in O(log n).
    let low=0,high=sorted.length;
    while(low<high){
      const mid=(low+high)>>>1;
      if(sorted[mid].end<=span.start)low=mid+1;else high=mid;
    }
    for(let i=low;i<sorted.length;i++){
      const entry=sorted[i];
      if(entry.end<=pos)continue;
      if(entry.start>=span.end)break;
      if(entry.start>pos && (!matched||!/^[\s'’.-]*$/u.test(text.slice(pos,entry.start))))return false;
      matched=true;
      pos=Math.max(pos,entry.end);
      if(pos>=span.end)return true;
    }
    return false;
  }
  const candidates:RestorationSpan[]=[
    ...issues,
    ...scanDocument(text,[],numericOrder,enabled.CITY!==false,learned,enabled.NUMBER===true,enabled.smallIntegerLimit).filter(hit=>enabled[hit.kind]!==false),
    ...scanDates(text,{numericOrder}).issues,
    ...scanPartialDates(text,{numericOrder}).filter(hit=>hit.precision==='ambiguous'),
  ];
  // Catch altered conventional placeholders even if the AI has changed case,
  // spacing or separator. No guessed restoration is attempted.
  for(const match of text.matchAll(/\[(?:PERSON|FIRST_NAME|LAST_NAME|DATE|TIME|EMAIL|PHONE|IBAN|ADDRESS|STREET|CITY|POSTAL_CODE|URL|IP|BIC|ID|LICENSE_PLATE|NUMBER|OTHER)[ _-]+\d+\s*\]/giu)){
    candidates.push({start:match.index,end:match.index+match[0].length,text:match[0]});
  }
  const out:RestorationSpan[]=[];
  for(const span of candidates.filter(span=>!covered(span)&&span.start>=0&&span.end<=text.length&&span.start<span.end).sort((a,b)=>a.start-b.start||b.end-a.end)){
    const last=out.at(-1);
    if(last && span.start<last.end){last.end=Math.max(last.end,span.end);last.text=text.slice(last.start,last.end);}
    else out.push({start:span.start,end:span.end,text:text.slice(span.start,span.end)});
  }
  return out;
}
