import {isClinicalTerm} from './clinical-context';
import {findTerms,foldName} from './term-index';
import {resolveNumericDateOrder} from './date-locale';
import {markShiftedDate,wrapMarker,type MarkerStyle} from './date-markers';
import type { RestorationObserver } from './restoration-spans';
import { parseDate, scanDates, shiftIsoDay, calendarDayDifference, formatLike, WEEKDAYS, SHORT_WEEKDAYS, type NumericDateOrder, type DateReplacement } from './dates';
import type { Finding, Kind } from './detect';
import { syntheticReplacement, supportsSynthetic } from './synthetic';
import { scanPartialDates, parsePartialDate, partialOriginalIso, formatPartialLike, shiftMonthPeriod, monthPeriodKey, type ShiftedPartial } from './partial-dates';
import {
  replacementKey, validateCustomToken,
  type ReplacementRule
} from './replacement-strategies';

export interface MappingEntry {
  token: string;
  original: string;
  kind: Kind;
  /** Surrogate may legitimately appear adjacent to a hyphen in a compound. */
  hyphenComponent?:boolean;
  /** Explicitly rendered token, even in bracket-free presentation. */
  opaque?:boolean;
}
export interface MaskedResult {
  text: string;
  mapping: MappingEntry[];
  dates: DateReplacement[];
  partialDates: ShiftedPartial[];
  warnings: string[];
  /** Positions in the masked output that remain unmodified, unconfirmed review proposals. */
  reviewSpans: Array<{start:number;end:number;text:string}>;
  /** Exact output offsets for every committed replacement, including shifted dates. */
  replacementSpans: ReplacementSpan[];
}
export interface ReplacementSpan {
  start:number;
  end:number;
  text:string;
  mode:'token'|'synthetic'|'shift-date';
}
export interface RestoredResult {
  text: string;
  missing: string[];
  unknown: string[];
}
export interface DateMaskOptions {
  dateShiftEnabled?: boolean;
  /** App exports label shifted dates; low-level callers may omit markers. */
  markShiftedDates?:boolean;
  offsetDays?: number;
  numericOrder?: NumericDateOrder;
  defaultReplacementMode?: 'token' | 'synthetic';
  syntheticSeed?: number;
}
const TOKEN_PATTERN = /\[[A-Z][A-Z0-9_]{2,63}\]/g;

const weekdayNames=new Set(Object.keys(WEEKDAYS).flatMap(language=>
  [...WEEKDAYS[language as keyof typeof WEEKDAYS],...SHORT_WEEKDAYS[language as keyof typeof SHORT_WEEKDAYS]]
    .map(value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase())
));
/** Without a year there is no reliable weekday to validate or recalculate. */
function hasAdjacentWeekday(source:string,start:number,end:number):boolean{
  const previous=source.slice(Math.max(0,start-22),start).match(/([\p{L}]+)\.?\s*,?\s*$/u);
  const following=source.slice(end,end+22).match(/^\s*,?\s*([\p{L}]+)\.?/u);
  return [previous?.[1],following?.[1]].some(raw=>raw &&
    weekdayNames.has(raw.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()));
}

/**
 * Replacement stage. The default is a typed, reversible token.
 * Date shifting is an opt-in global strategy with per-term overrides;
 * time shifting and synthetic values are not implemented.
 */
export function maskText(
  source: string,
  active: readonly Finding[],
  rules: Readonly<Record<string, ReplacementRule>> = {},
  dateOptions: DateMaskOptions = {},
  pending: readonly Finding[] = []
): MaskedResult {
  const matches = [...active].sort((a,b)=>a.start-b.start);
  const counts: Partial<Record<Kind,number>> = {};
  const existing = new Map<string,string>();
  const used = new Map<string,string>();
  // Prevent O(document size × number of unique replacements) rescans.
  const preexistingTokens=new Set(source.match(TOKEN_PATTERN) ?? []);
  const mapping: MappingEntry[] = [];
  const dates: DateReplacement[] = [];
  const partialDates: ShiftedPartial[] = [];
  const replacementSpans:ReplacementSpan[]=[];
  const syntheticAssignments=new Map<string,string>();
  // Resolve contextual partials by original offsets (e.g. "im März" marks just "März").
  const partialBySpan=new Map(scanPartialDates(source,{numericOrder:dateOptions.numericOrder})
    .map(hit=>[hit.start+':'+hit.end,hit] as const));
  const fullScan=scanDates(source,{numericOrder:dateOptions.numericOrder});
  const completeDates=fullScan.matches;
  const completeBySpan=new Map(completeDates.map(hit=>[hit.start+':'+hit.end,hit] as const));
  const documentOrder=resolveNumericDateOrder(dateOptions.numericOrder,source);
  const embeddedTerms=new Set(matches.filter(hit=>/[\p{L}\p{M}\p{N}]/u.test(
    source.slice(Math.max(0,hit.start-1),hit.start)+source.slice(hit.end,hit.end+1)
  )).map(hit=>hit.kind+':'+hit.text));
  // Detect collisions before rendering rounded periods. Two different originals
  // must never become indistinguishable pseudonyms.
  const periodBySpan=new Map<string,ShiftedPartial>();
  const periodOriginalsByShifted=new Map<string,Set<string>>();
  for(const [span,partial] of partialBySpan){
    if(!dateOptions.offsetDays)continue;
    const shifted=shiftMonthPeriod(partial,dateOptions.offsetDays);
    if(!shifted?.period)continue;
    periodBySpan.set(span,shifted);
    const key=monthPeriodKey(shifted.period.shifted);
    const originals=periodOriginalsByShifted.get(key)??new Set<string>();
    originals.add(monthPeriodKey(shifted.period.original));periodOriginalsByShifted.set(key,originals);
  }
  // In "28.02.-02.03.2025" the year of 28 February is inferable from the
  // complete second date. This keeps independent replacements chronologically
  // consistent across leap days and year boundaries.
  function yearOfConnectedShortDate(partial:import('./partial-dates').PartialMatch):number|undefined{
    if(partial.precision!=='day-month'||partial.style!=='numeric'||!partial.endDot)return undefined;
    const following=completeDates.find(full=>full.start>partial.end
      && full.start-partial.end<=8
      && /^\s*[-–—]\s*$/u.test(source.slice(partial.end,full.start)));
    if(!following)return undefined;
    const [year,month,day]=following.iso.split('-').map(Number);
    const firstYear=partial.month>month || (partial.month===month && (partial.day??0)>day)
      ?year-1:year;
    const first=partialOriginalIso(partial,firstYear);
    const length=first?calendarDayDifference(first,following.iso):null;
    return length!==null && length>=0 && length<=366 ?firstYear:undefined;
  }
  const warnings: string[] = [];
  for(const item of fullScan.issues){
    warnings.push('Datum "'+item.text+'": '+item.reason+' – bitte manuell prüfen.');
  }
  let pos = 0;
  let output = '';
  const pendingSorted=[...pending].sort((a,b)=>a.start-b.start);
  const reviewSpans:Array<{start:number;end:number;text:string}>=[];
  let reviewIndex=0;
  // Record exact output positions while copying unchanged source fragments;
  // this is reliable even when tokens or shifted dates change their length.
  function appendUnchanged(end:number):void{
    const offset=output.length;
    while(reviewIndex<pendingSorted.length && pendingSorted[reviewIndex].end<=pos)reviewIndex++;
    while(reviewIndex<pendingSorted.length && pendingSorted[reviewIndex].start<end){
      const hit=pendingSorted[reviewIndex++];
      if(hit.start<pos || hit.end>end || source.slice(hit.start,hit.end)!==hit.text)continue;
      reviewSpans.push({start:offset+hit.start-pos,end:offset+hit.end-pos,text:hit.text});
    }
    output+=source.slice(pos,end);
  }

  function appendReplacement(sourceStart:number,sourceEnd:number,value:string,mode:ReplacementSpan['mode']):void{
    appendUnchanged(sourceStart);
    if(mode==='shift-date'&&dateOptions.markShiftedDates)value=markShiftedDate(value);
    replacementSpans.push({start:output.length,end:output.length+value.length,text:value,mode});
    output+=value;
    pos=sourceEnd;
  }

  // Reserve names requested by user rules to prevent generated token clashes.
  const reserved = new Set(Object.values(rules)
    .filter((rule): rule is Extract<ReplacementRule, {mode:'custom-token'}> => rule.mode === 'custom-token')
    .map(rule => rule.token));

  for(const match of matches){
    if(match.start<pos || source.slice(match.start,match.end)!==match.text)continue;
    const spec = rules[replacementKey(match.kind,match.text)];
    const shiftThisDate = match.kind==='DATE' &&
      (spec?.mode==='shift-date' ||
       (dateOptions.dateShiftEnabled && spec?.mode!== 'token' && spec?.mode!=='custom-token'));
    if(shiftThisDate){
      const parsed=completeBySpan.get(match.start+':'+match.end)??parseDate(match.text,{numericOrder:documentOrder});
      const offset=dateOptions.offsetDays;
      const validOffset=Number.isSafeInteger(offset) && offset!==0 && Math.abs(offset as number)<=3650;
      const changed=parsed && validOffset ?shiftIsoDay(parsed.iso,offset as number):null;
      if(changed && parsed){
        const shifted=formatLike(changed,parsed);
        appendReplacement(match.start,match.end,shifted,'shift-date');
        dates.push({original:match.text,shifted,shiftedIso:changed});
        continue;
      }
      const partial=!parsed
        ? partialBySpan.get(match.start+':'+match.end)
          ?? parsePartialDate(match.text,{numericOrder:documentOrder})
        :null;
      const shiftedPeriod=partial?periodBySpan.get(match.start+':'+match.end):undefined;
      if(shiftedPeriod?.period && validOffset && !hasAdjacentWeekday(source,match.start,match.end)
        && periodOriginalsByShifted.get(monthPeriodKey(shiftedPeriod.period.shifted))?.size===1){
        appendReplacement(match.start,match.end,shiftedPeriod.shifted,'shift-date');
        partialDates.push(shiftedPeriod);
        continue;
      }
      const originalIso=partial?partialOriginalIso(partial,yearOfConnectedShortDate(partial)):null;
      const weekdayNear=!!partial && hasAdjacentWeekday(source,match.start,match.end);
      const shiftedIso=originalIso && validOffset && !weekdayNear
        ?shiftIsoDay(originalIso,offset as number):null;
      if(shiftedIso && originalIso && partial){
        const shifted=formatPartialLike(shiftedIso,partial);
        appendReplacement(match.start,match.end,shifted,'shift-date');
        partialDates.push({original:match.text,shifted,originalIso,shiftedIso});
        continue;
      }
      if(weekdayNear){
        warnings.push('Unvollständiges Datum "'+match.text+'" mit Wochentag wird nicht verschoben; bitte als Token prüfen.');
      }else if(partial && ['month-year','month-only'].includes(partial.precision)){
        warnings.push('Monatsangabe "'+match.text+'" konnte nicht eindeutig pseudonymisiert werden; stattdessen als Token ersetzt.');
      }else if(partial && ['year-only','day-only'].includes(partial.precision)){
        warnings.push('"' + match.text + '" enthält keinen bestimmten Kalendertag und wird als Token ersetzt.');
      }else{
        warnings.push('Datum "'+match.text+'" konnte nicht sicher verschoben werden; stattdessen als Token ersetzt.');
      }
    }
    const key=match.kind+':'+match.text; // exact spelling for a lossless restore
    const adjacent=source.slice(Math.max(0,match.start-1),match.start)+source.slice(match.end,match.end+1);
    const hyphenComponent=adjacent.includes('-');
    const embedded=embeddedTerms.has(key);
    let token=existing.get(key);
    if(!token){
      const wantsSynthetic=spec?.mode==='synthetic' || (!spec && dateOptions.defaultReplacementMode==='synthetic');
      if(wantsSynthetic && supportsSynthetic(match.kind) && !embedded){
        const proposed=syntheticReplacement(match.kind,match.text,dateOptions.syntheticSeed??0,source,syntheticAssignments);
        // A single source word may be classified as PERSON at one place and
        // LAST_NAME at another. Sharing its pseudonym is intentional.
        const previous=proposed?used.get(proposed):undefined;
        const sameOriginal=previous?.slice(previous.indexOf(':')+1)===match.text;
        if(proposed && (!previous || sameOriginal) && !preexistingTokens.has(proposed))token=proposed;
        else warnings.push('Für "'+match.text+'" war kein eindeutiges Pseudonym verfügbar; stattdessen Platzhalter verwendet.');
      }
      if(!token && spec?.mode==='custom-token') {
        const error=validateCustomToken(spec.token);
        if(error || preexistingTokens.has(spec.token) || used.has(spec.token)) {
          warnings.push('Ersatzwert für '+match.text+' ist nicht eindeutig oder ungültig.');
        } else token=spec.token;
      }
      if(!token){
        let next=(counts[match.kind]??0)+1;
        token='['+match.kind+'_'+String(next).padStart(3,'0')+']';
        while(preexistingTokens.has(token) || used.has(token) || reserved.has(token)){
          next++;
          token='['+match.kind+'_'+String(next).padStart(3,'0')+']';
        }
        counts[match.kind]=next;
      }
      existing.set(key,token);
      used.set(token,key);
      mapping.push({token,original:match.text,kind:match.kind,...(hyphenComponent&&!token.startsWith('[')?{hyphenComponent:true}:{})});
    }
    if(hyphenComponent&&!token.startsWith('[')){
      const entry=mapping.find(item=>item.token===token);
      if(entry)entry.hyphenComponent=true;
    }
    appendReplacement(match.start,match.end,token,token.startsWith('[')?'token':'synthetic');
  }
  appendUnchanged(source.length);
  return {text:output,mapping,dates,partialDates,warnings,reviewSpans,replacementSpans};
}

function escapeRegex(value:string):string{
  return value.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&');
}
export function restoreText(input:string,mapping:readonly MappingEntry[],observe?:RestorationObserver):RestoredResult{
  const lookup=new Map(mapping.map(entry=>[entry.token,entry.original]));
  const seen=new Set<string>();
  const unknown:string[]=[];
  // Match all surrogates in one pass, longest first. Never rewrite text that
  // has already been restored, and avoid matching a name inside a longer word.
  const hyphenSurrogates=new Set(mapping.filter(entry=>entry.hyphenComponent||entry.opaque).map(entry=>entry.token));
  const opaque=new Set(mapping.filter(entry=>entry.opaque&&/^[^\p{L}\p{N}_]/u.test(entry.token)).map(entry=>entry.token));
  const bareOpaque=new Set(mapping.filter(entry=>entry.opaque&&/^[A-Z][A-Z0-9_]*$/u.test(entry.token)).map(entry=>entry.token));
  const alternatives=[...lookup.keys()].sort((a,b)=>b.length-a.length).map(value=>
    value.startsWith('[')||opaque.has(value)?escapeRegex(value):bareOpaque.has(value)?'(?<![\\p{L}\\p{N}\\p{M}_])'+escapeRegex(value)+'(?![\\p{L}\\p{N}\\p{M}_])':
      (hyphenSurrogates.has(value)?'(?<![\\p{L}\\p{N}\\p{M}])':'(?<![\\p{L}\\p{N}\\p{M}-])')+escapeRegex(value)+
      (hyphenSurrogates.has(value)?'(?![\\p{L}\\p{N}\\p{M}])':'(?![\\p{L}\\p{N}\\p{M}-])')
  );
  const pattern=new RegExp([...alternatives,'\\[[A-Z][A-Z0-9_]{2,63}\\]'].join('|'),'gu');
  const exact=Array.from(input.matchAll(pattern),match=>({
    start:match.index,value:match[0],token:match[0],original:lookup.get(match[0]),derived:false
  }));
  const forms=new Map<string,Map<string,{token:string;original:string;form:string}>>();
  function addForm(entry:MappingEntry,form:string,original:string){
    const key=foldName(form);
    const group=forms.get(key)??new Map();
    group.set(original.replaceAll('’',"'"),{token:entry.token,original,form});
    forms.set(key,group);
  }
  for(const entry of mapping){
    if(entry.opaque || !/^\p{L}[\p{L}\p{M} '’-]*$/u.test(entry.token))continue;
    addForm(entry,entry.token,entry.original);
    if(entry.kind!=='PERSON'&&entry.kind!=='LAST_NAME')continue;
    if(!/[sßxz]$/iu.test(entry.token)){
      addForm(entry,entry.token+'s',entry.original+(/[sßxz]$/iu.test(entry.original)?'’':'s'));
    }
    for(const suffix of ["'s",'’s'])addForm(entry,entry.token+suffix,entry.original+suffix);
  }
  const spelling=(value:string)=>value.normalize('NFC').toLocaleLowerCase('de')
    .replace(/[-‐‑]/gu,' ').replaceAll('’',"'");
  const variants=findTerms(input,[...forms.values()].map(group=>group.values().next().value!.form),foldName).flatMap(hit=>{
    if(lookup.has(hit.text)&&!isClinicalTerm(input,hit.start,hit.end))return [];
    const group=forms.get(foldName(hit.term))!;
    const option=group.values().next().value!;
    if(!hyphenSurrogates.has(option.token) && (input[hit.start-1]==='-'||input[hit.end]==='-')
      && !isClinicalTerm(input,hit.start,hit.end))return [];
    const unique=group.size===1&&spelling(hit.text)===spelling(option.form);
    const apostrophe=/(['’])s$/iu.exec(hit.text)?.[1];
    const original=apostrophe?option.original.replace(/['’]s$/iu,apostrophe+'s'):option.original;
    return [{start:hit.start,value:hit.text,token:option.token,original:unique?original:undefined,derived:true}];
  });
  const stripAccent=(value:string)=>spelling(value).normalize('NFD').replace(/\p{M}/gu,'');
  const accentedForms=[...forms.values()].map(group=>group.values().next().value!.form)
    .filter(form=>stripAccent(form)!==spelling(form));
  const uncertain=findTerms(input,accentedForms,stripAccent)
    .filter(hit=>spelling(hit.text)!==spelling(hit.term))
    .map(hit=>({start:hit.start,value:hit.text,token:hit.term,original:undefined,derived:true}));
  let text='',pos=0;
  for(const match of [...exact,...variants,...uncertain].sort((a,b)=>a.start-b.start||b.value.length-a.value.length)){
    const {start,value,token,derived}=match;
    if(start<pos)continue;
    const end=start+value.length;
    const safe=!isClinicalTerm(input,start,end);
    const original=safe?match.original:undefined;
    text+=input.slice(pos,start);
    const replacement=original??value;
    observe?.({start,end,outputStart:text.length,outputEnd:text.length+replacement.length,restored:original!==undefined,derived});
    text+=replacement;
    pos=end;
    if(original!==undefined)seen.add(token);
    else if(!unknown.includes(value))unknown.push(value);
  }
  return {
    text:text+input.slice(pos),
    missing:mapping.filter(entry=>!seen.has(entry.token)).map(entry=>entry.token),
    unknown
  };
}

export interface PreviewPart {
  value:string;
  token:boolean;
  review?:boolean;
  replaced?:boolean;
  mode?:ReplacementSpan['mode'];
}
export function splitForPreview(
  value:string,
  reviews:readonly {start:number;end:number;text:string}[]=[],
  replacements?:readonly ReplacementSpan[]
):PreviewPart[]{
  const parts:PreviewPart[]=[];
  const addPlain=(from:number,to:number):void=>{
    if(to<=from)return;
    const segment=value.slice(from,to);
    if(replacements!==undefined){
      parts.push({value:segment,token:false});
      return;
    }
    // Backward compatible helper for callers that do not supply output spans.
    let last=0;
    for(const match of segment.matchAll(TOKEN_PATTERN)){
      if(match.index>last)parts.push({value:segment.slice(last,match.index),token:false});
      parts.push({value:match[0],token:true});
      last=match.index+match[0].length;
    }
    if(last<segment.length)parts.push({value:segment.slice(last),token:false});
  };
  const events:Array<{start:number;end:number;text:string;review?:boolean;mode?:ReplacementSpan['mode']}>=
    [...reviews.map(entry=>({...entry,review:true})),
      ...(replacements??[]).map(entry=>({...entry,review:false}))];
  events.sort((a,b)=>a.start-b.start);
  let pos=0;
  for(const event of events){
    if(event.start<pos || event.end>value.length || event.start>=event.end
      || value.slice(event.start,event.end)!==event.text)continue;
    addPlain(pos,event.start);
    if(event.review)parts.push({value:event.text,token:false,review:true});
    else parts.push({value:event.text,token:event.mode==='token',replaced:true,mode:event.mode});
    pos=event.end;
  }
  addPlain(pos,value.length);
  return parts;
}

/** Re-render only the recorded replacement spans; original punctuation and review offsets survive.
 * Generated identifiers remain unique even in the optional bare format.
 * Realistic names remain unwrapped (their spelling is already the reversible surrogate).
 */
export function presentMarkers(result:MaskedResult,style:MarkerStyle,source:string):MaskedResult{
  if(style==='square')return result;
  const tokens=new Map<string,string>();
  const occupied=new Set(result.mapping.filter(entry=>!entry.token.startsWith('[')).map(entry=>entry.token));
  for(const entry of result.mapping){
    if(!/^\[[A-Z][A-Z0-9_]{2,63}\]$/.test(entry.token))continue;
    const body=entry.token.slice(1,-1);
    let next=wrapMarker(body,style),n=1;
    while(source.includes(next)||occupied.has(next))next=wrapMarker(body+'_P'+n++,style);
    tokens.set(entry.token,next);occupied.add(next);
  }
  let text='',pos=0,delta=0;
  const replacementSpans:ReplacementSpan[]=[];
  const edits:{end:number;delta:number}[]=[];
  for(const span of result.replacementSpans){
    text+=result.text.slice(pos,span.start);
    const value=span.mode==='token'?tokens.get(span.text)??span.text:
      span.mode==='shift-date'?wrapMarker(span.text.startsWith('[')&&span.text.endsWith(']')?span.text.slice(1,-1):span.text,style):span.text;
    const start=text.length;
    text+=value;pos=span.end;
    replacementSpans.push({...span,start,end:text.length,text:value});
    delta+=value.length-span.text.length;edits.push({end:span.end,delta});
  }
  text+=result.text.slice(pos);
  let index=0,shift=0;
  const reviewSpans=result.reviewSpans.map(span=>{
    while(index<edits.length&&edits[index].end<=span.start)shift=edits[index++].delta;
    return {...span,start:span.start+shift,end:span.end+shift};
  });
  const mapping=result.mapping.map(entry=>tokens.has(entry.token)?{...entry,token:tokens.get(entry.token)!,opaque:true}:entry);
  return {...result,text,replacementSpans,reviewSpans,mapping};
}
