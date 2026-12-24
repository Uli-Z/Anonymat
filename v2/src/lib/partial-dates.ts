import type { RestorationObserver } from './restoration-spans';
import {dateMarkerSpan,hasDateMarker,type MarkerStyle} from './date-markers';
/**
 * Partial calendar expressions: dates containing a day and month can be
 * shifted against a fixed, internal leap year (2000). The original year is
 * intentionally not guessed, displayed or added to the exported text.
 * Month periods are shifted as intervals and rendered at comparable precision.
 * Their exact interval and original wording are retained locally for restoration.
 * Other incomplete expressions still use reversible tokens.
 */
import { isClinicalMeasurement, isClinicalTerm } from './clinical-context';
import {dateContext,resolveNumericDateOrder,usesLocalePolicy,type FixedDateOrder} from './date-locale';
import {
  MONTHS, SHORT_MONTHS, scanDates, shiftIsoDay, calendarDayDifference,
  type DateLanguage, type NumericDateOrder
} from './dates';

export type PartialPrecision='day-month'|'month-year'|'month-only'|'day-only'|'year-only'|'ambiguous';
export type PartialStyle='numeric'|'day-first'|'month-first'|'month-year'|'year-month'|'month-only'|'day-only'|'year-only';
export type MonthPart='early'|'mid'|'late'|'whole';
export interface MonthPeriod{month:number;year?:number;part:MonthPart}
export interface PartialMatch{
  start:number;end:number;text:string;precision:PartialPrecision;
  language:DateLanguage;style:PartialStyle;month:number;day?:number;year?:number;
  separator?:string;endDot?:boolean;dayDot?:boolean;padDay?:boolean;padMonth?:boolean;
  short?:boolean;monthDot?:boolean;reason?:string;approximation?:Exclude<MonthPart,'whole'>;
}
export interface PartialDateOptions{numericOrder?:NumericDateOrder;offsetDays?:number;requireDerivedMarkers?:boolean;shiftedFullDates?:readonly string[];shiftedPartialDates?:readonly string[];markerStyle?:MarkerStyle;sensitiveReview?:boolean}
export interface ShiftedPartial{
  original:string;shifted:string;originalIso:string;shiftedIso:string;
  period?:{original:MonthPeriod;shifted:MonthPeriod;originalStart:string;originalEnd:string;shiftedStart:string;shiftedEnd:string;language:DateLanguage};
}
export interface PartialRestoreResult{text:string;warnings:string[];changed:number}
type MonthInfo={language:DateLanguage;month:number;short:boolean};
const aliases=new Map<string,MonthInfo[]>();
function clean(s:string):string{return s.replace(/\.$/,'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();}
for(const lang of ['de','en','fr','es','ru'] as const){
  MONTHS[lang].forEach((full,i)=>{
    for(const [value,short] of [[full,false],[SHORT_MONTHS[lang][i],true]] as const){
      const key=clean(value),items=aliases.get(key)??[];
      if(!items.some(item=>item.language===lang && item.month===i+1)){
        items.push({language:lang,month:i+1,short});aliases.set(key,items);
      }
    }
  });
}
aliases.set('maerz',[{language:'de',month:3,short:false}]);
aliases.set('mrz',[{language:'de',month:3,short:true}]);
for(const [i,word] of ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'].entries())
  aliases.set(clean(word),[{language:'ru',month:i+1,short:false}]);
for(const [i,word] of ['январе','феврале','марте','апреле','мае','июне','июле','августе','сентябре','октябре','ноябре','декабре'].entries())
  aliases.set(clean(word),[{language:'ru',month:i+1,short:false}]);
for(const [word,month] of [['фев',2],['сен',9],['ноя',11]] as const)
  aliases.set(clean(word),[{language:'ru',month,short:true}]);
const left='(?<![\\p{L}\\p{N}])',right='(?![\\p{L}\\p{N}])';
const scanners=[
  // Approximate dates represent a coarse interval, never an asserted exact day.
  {kind:'approx-month',re:new RegExp(left+'(?<body>(?:Anfang|Mitte|Ende|early|mid[- ]?|late|début|milieu|mi(?=-)|fin|(?:a\\s+)?(?:principios|mediados|finales)\\s+de|начало|середина|конец|в начале|в середине|в конце)(?:\\s+(?:de|du|of))?[-\\s]*[\\p{L}]{3,}(?:\\s+(?:de\\s+)?\\d{4})?)'+right,'giu')},
  // All patterns require month or day and are excluded if part of a full date.
  {kind:'numeric-day',re:new RegExp(left+'(?<body>\\d{1,2}[./]\\d{1,2}\\.?)'+right,'gu')},
  {kind:'day-text',re:new RegExp(left+'(?<body>\\d{1,2}\\.?\\s+(?:de\\s+)?[\\p{L}]{3,}\\.?)'+right,'giu')},
  {kind:'month-day',re:new RegExp(left+'(?<body>[\\p{L}]{3,}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?)'+right,'giu')},
  {kind:'month-year',re:new RegExp(left+'(?<body>[\\p{L}]{3,}\\.?\\s+(?:de\\s+)?\\d{4})'+right,'giu')},
  {kind:'numeric-month-year',re:new RegExp(left+'(?<body>\\d{1,2}[./]\\d{4}|\\d{4}[-/]\\d{1,2})'+right,'gu')},
  {kind:'context-month',re:new RegExp(left+'(?:im|in|en|durante|в|seit|ab|bis|von|since|until|from|depuis|jusqu’en|desde|hasta)\\s+\\[?\\s*(?<body>[\\p{L}]{3,}\\.?)'+right,'giu')},
  // Full month names are meaningful even without a preposition (e.g. "August wurde...").
  // Ambiguous everyday words in other languages require context or explicit brackets.
  {kind:'bare-month',re:new RegExp(left+'(?<body>'+[...new Set([...Object.values(MONTHS).flat(),'январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь','Maerz'])].sort((a,b)=>b.length-a.length).join('|')+')'+right,'giu')},
  {kind:'context-day',re:new RegExp(left+'(?:am|on\\s+the|le|el)\\s+(?<body>\\d{1,2}(?:st|nd|rd|th)?\\.?)'+right,'giu')},
  {kind:'context-year',re:new RegExp(left+'(?:im\\s+Jahr|in|en|durante\\s+el\\s+año)\\s+(?<body>\\d{4})'+right,'giu')}
] as const;
function monthInfo(raw:string,hint?:DateLanguage):MonthInfo|null{
  const found=aliases.get(clean(raw))??[];
  return (hint?found.find(m=>m.language===hint):undefined)??found[0]??null;
}
function daysInMonth(month:number,year:number):number{
  // All partial day-month values need to be possible in at least one year.
  const d=new Date(0);d.setUTCFullYear(year,month,0);return d.getUTCDate();
}
function validMonthDay(day:number,month:number):boolean{
  return Number.isInteger(day)&&Number.isInteger(month)&&month>=1&&month<=12&&day>=1&&day<=daysInMonth(month,2024);
}
function atLineStart(source:string,index:number):boolean{
  while(index>0 && /[ \t\u00a0]/u.test(source[index-1]))index--;
  return index===0 || /[\r\n]/u.test(source[index-1]);
}
function numericContext(source:string,index:number,body:string,englishContext:boolean,style:MarkerStyle='square'):boolean{
  // Plain 10.03 could be a decimal value; require a calendar cue.
  if(hasDateMarker(source,index,index+body.length,style))return true;
  if(body.endsWith('.') && (!englishContext || atLineStart(source,index) || body.includes('/')))return true;
  return /(?:\bam|\bvom|\bzum|\bseit|\bbis|\bab|\bon|\ble|\bel|\bdu|\bau|\bdesde|\bhasta)\s*$/iu.test(source.slice(Math.max(0,index-15),index));
}
function getParsed(
  source:string,kind:typeof scanners[number]['kind'],full:string,start:number,options:PartialDateOptions,resolvedOrder:FixedDateOrder,knownDayMonths:ReadonlySet<string>,englishContext:boolean,germanContext:boolean
):PartialMatch|null{
  const base={start,end:start+full.length,text:full,language:'de' as DateLanguage,
    style:'day-first' as PartialStyle,month:0};
  if(kind==='approx-month'){
    const p=/([\p{L}]{3,})(?:\s+(?:de\s+)?(\d{4}))?$/u.exec(full);
    if(!p)return null;
    const prefix=full.slice(0,p.index).trim().toLocaleLowerCase().replace(/[-\s]+$/u,'').replace(/^a\s+(?=(?:principios|mediados|finales)\b)/u,'');
    const language:DateLanguage=/^(anfang|mitte|ende)/u.test(prefix)?'de':
      /^(early|mid|late)/u.test(prefix)?'en':/^(début|milieu|mi$|fin)/u.test(prefix)?'fr':
      /^(principios|mediados|finales)/u.test(prefix)?'es':'ru';
    const month=monthInfo(p[1],language);
    if(!month||month.language!==language)return null;
    const approximation:Exclude<MonthPart,'whole'>=/^(anfang|early|début|principios|начало|в начале)/u.test(prefix)?'early':
      /^(mitte|mid|milieu|mi$|mediados|середина|в середине)/u.test(prefix)?'mid':'late';
    return {...base,precision:p[2]?'month-year':'month-only',style:p[2]?'month-year':'month-only',
      month:month.month,year:p[2]?+p[2]:undefined,language,approximation};
  }
  if(kind==='numeric-day'){
    const p=/^(\d{1,2})([./])(\d{1,2})(\.)?$/.exec(full);
    if(!p)return null;
    const [,a,sep,b,dot]=p;
    if(!numericContext(source,start,full,englishContext,options.markerStyle)){
      // Bare dd.mm also occurs in timelines and German prose. Keep
      // decimals, units, version strings and impossible dates out.
      if(sep!=='.'||a.length!==2||b.length!==2||!validMonthDay(+a,+b))return null;
      if(!germanContext && !atLineStart(source,start))return null;
      if(/[+−.,/]/u.test(source[start-1]??'') || /^[ \t]*(?:%|€|(?:kg|mg|g|ml|cm|mm|EUR|USD|Uhr)\b)/iu.test(source.slice(start+full.length,start+full.length+12)))return null;
    }
    let order:FixedDateOrder=sep==='.'?'DMY':resolvedOrder;
    if(sep!=='/' && sep!=='.')return null;
    if(sep==='/' && usesLocalePolicy(options.numericOrder)){
      const dmy=validMonthDay(+a,+b),mdy=validMonthDay(+b,+a);
      const key=(m:number,d:number)=>String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
      const kd=dmy&&knownDayMonths.has(key(+b,+a)),km=mdy&&knownDayMonths.has(key(+a,+b));
      if(kd&&km&&+a!==+b)order='auto';
      else if(kd&&!km)order='DMY';
      else if(km&&!kd)order='MDY';
      else if(dmy&&!mdy)order='DMY';
      else if(mdy&&!dmy)order='MDY';
    }
    if(order==='auto'){
      if(+a>12 && +b<=12)order='DMY';
      else if(+b>12 && +a<=12)order='MDY';
      else order='auto';
    }
    const day=order==='MDY'?+b:+a,month=order==='MDY'?+a:+b;
    const result:PartialMatch={...base,style:'numeric',precision:order==='auto'?'ambiguous':'day-month',
      month,day,separator:sep,endDot:!!dot,language:order==='MDY'?'en':'de',
      padDay:(order==='MDY'?b:a).startsWith('0') || (sep==='.'&&!dot&&a.length===2),
      padMonth:(order==='MDY'?a:b).startsWith('0') || (sep==='.'&&!dot&&b.length===2)};
    if(order==='auto')result.reason='Zahlenformat Tag/Monat nicht eindeutig';
    else if(!validMonthDay(day,month)){result.precision='ambiguous';result.reason='Ungültiger Tag oder Monat';}
    return result;
  }
  if(kind==='numeric-month-year'){
    const first=/^(\d{1,2})([./])(\d{4})$/.exec(full);
    const second=/^(\d{4})([-/])(\d{1,2})$/.exec(full);
    if(!first&&!second)return null;
    const month=first?+first[1]:+second![3],year=first?+first[3]:+second![1];
    if(month<1||month>12||year<1000||year>9999)return null;
    return {...base,precision:'month-year',month,year,
      style:first?'numeric':'year-month',separator:first?first[2]:second![2],
      padMonth:(first?first[1]:second![3]).startsWith('0')};
  }
  if(kind==='month-year'){
    const p=/^([\p{L}]{3,}\.?)(?:\s+(de))?\s+(\d{4})$/iu.exec(full);
    if(!p)return null;
    const month=monthInfo(p[1],p[2]?'es':englishContext?'en':/^[a-zà-ÿ]/u.test(p[1])?'fr':undefined);
    if(!month||+p[3]<1000)return null;
    return {...base,precision:'month-year',style:'month-year',month:month.month,year:+p[3],
      language:month.language,short:month.short,monthDot:p[1].endsWith('.')};
  }
  if(kind==='context-year'){
    const year=+full;
    if(year<1000||year>9999)return null;
    return {...base,precision:'year-only',style:'year-only',year,month:0};
  }
  if(kind==='context-day'){
    const p=/^(\d{1,2})(?:st|nd|rd|th)?\.?$/iu.exec(full);
    if(!p)return null;
    const day=+p[1];
    if(day<1||day>31)return null;
    return {...base,precision:'day-only',style:'day-only',day,month:0};
  }
  if(kind==='context-month'||kind==='bare-month'){
    const cue=source.slice(Math.max(0,start-48),start).replace(/\[\s*$/u,'');
    const hint:DateLanguage|undefined=/\bim\s*$/iu.test(cue)?'de':/\b(?:in)\s*$/iu.test(cue)&&englishContext?'en':/\ben\s*$/iu.test(cue)?'fr':undefined;
    const marker=hasDateMarker(source,start,start+full.length,options.markerStyle);
    const bareHint:DateLanguage|undefined=englishContext?'en':/^\p{Lu}/u.test(full)?'de':undefined;
    const month=monthInfo(full,hint??bareHint);
    if(!month)return null;
    if(kind==='bare-month'&&!marker){
      if(/(?:Herrn?|Frau|Dr\.?|Prof\.?|Mr\.?|Mrs\.?|Ms\.?|Monsieur|Madame|Sr\.?|Sra\.?)\s*$/iu.test(cue))return null;
      if(month.short)return null;
      // August can be a given name, but a standalone capitalized German month
      // in temporal prose is a date; explicit personal titles take precedence.
      if(/^(?:may|march|mars|mai|marzo|abril|junio|julio|agosto)$/iu.test(full)&&month.language!=='de'&&!options.sensitiveReview&&!(/^(?:marzo|abril|junio|julio|agosto)$/iu.test(full)&&/\b(?:fue|ingresó|alta|paciente|hospital|dado|desde|hasta)\b/iu.test(source)))return null;
      if(month.language==='de'&&!/^\p{Lu}/u.test(full))return null;
    }
    return {...base,precision:'month-only',style:'month-only',month:month.month,
      language:month.language,short:month.short,monthDot:full.endsWith('.')};
  }
  if(kind==='day-text'){
    const p=/^(\d{1,2})(\.)?\s+(?:(de)\s+)?([\p{L}]{3,}\.?)$/iu.exec(full);
    if(!p)return null;
    const month=monthInfo(p[4],p[3]?'es':p[2]?'de':
      /^[a-zà-ÿ]/u.test(p[4])?'fr':undefined);
    if(!month)return null;
    const day=+p[1];
    const result:PartialMatch={...base,precision:'day-month',style:'day-first',month:month.month,
      day,language:month.language,short:month.short,dayDot:!!p[2],monthDot:p[4].endsWith('.'),
      padDay:p[1].startsWith('0')};
    if(!validMonthDay(day,month.month)){result.precision='ambiguous';result.reason='Ungültiger Tag oder Monat';}
    return result;
  }
  const p=/^([\p{L}]{3,}\.?)\s+(\d{1,2})(?:st|nd|rd|th)?$/iu.exec(full);
  if(!p)return null;
  const month=monthInfo(p[1],'en');if(!month || month.language!=='en')return null;
  const day=+p[2];
  const result:PartialMatch={...base,precision:'day-month',style:'month-first',
    month:month.month,day,language:'en',short:month.short,monthDot:p[1].endsWith('.'),
    padDay:p[2].startsWith('0')};
  if(!validMonthDay(day,month.month)){result.precision='ambiguous';result.reason='Ungültiger Tag oder Monat';}
  return result;
}
/** Positions refer to the exact identified sub-expression; context words stay outside. */
export function scanPartialDates(source:string,options:PartialDateOptions={}):PartialMatch[]{
  const full=scanDates(source,{numericOrder:options.numericOrder,shiftedIsos:options.shiftedFullDates});
  // Compute language evidence once per document, not once per candidate.
  const {english:englishContext,german:germanContext}=dateContext(source);
  const resolvedOrder=options.numericOrder==='locale-us'?(englishContext?'MDY':'DMY'):resolveNumericDateOrder(options.numericOrder,source);
  const knownDayMonths=new Set((options.shiftedPartialDates??[]).map(iso=>iso.slice(5)));
  const protectedSpans=[...full.matches,...full.issues].sort((a,b)=>a.start-b.start);
  // scanDates produces non-overlapping spans; find the first ending after start.
  function overlapsFull(start:number,end:number):boolean{
    let lo=0,hi=protectedSpans.length;
    while(lo<hi){const mid=(lo+hi)>>>1;if(protectedSpans[mid].end<=start)lo=mid+1;else hi=mid;}
    return lo<protectedSpans.length&&protectedSpans[lo].start<end;
  }
  const proposals:PartialMatch[]=[];
  for(const scanner of scanners)for(const hit of source.matchAll(scanner.re)){
    const rawBody=hit.groups?.body;
    if(!rawBody)continue;
    let body=rawBody;
    // A period after a spelled-out month ("10. Mai.") is sentence punctuation,
    // not part of the date. Keep the period for genuine short forms ("10. Mrz.").
    if((scanner.kind==='day-text'||scanner.kind==='context-month') && body.endsWith('.')){
      const word=/([\p{L}]+)\.$/u.exec(body)?.[1];
      if(word && monthInfo(word)?.short===false)body=body.slice(0,-1);
    }
    const start=(hit.index??0)+hit[0].indexOf(body);
    // Reject incomplete prefixes of full calendar dates, including bad dates.
    const end=start+body.length;
    if(overlapsFull(start,end))continue;
    if(isClinicalTerm(source,start,end))continue;
    if(scanner.kind.startsWith('numeric-') && isClinicalMeasurement(source,start,end))continue;
    const parsed=getParsed(source,scanner.kind,body,start,options,resolvedOrder,knownDayMonths,englishContext,germanContext);
    if(parsed)proposals.push(parsed);
  }
  proposals.sort((a,b)=>a.start-b.start||(b.end-b.start)-(a.end-a.start));
  const kept:PartialMatch[]=[];
  for(const hit of proposals){
    if(!kept.length||kept[kept.length-1].end<=hit.start)kept.push(hit);
  }
  return kept.sort((a,b)=>a.start-b.start);
}
export function parsePartialDate(text:string,options:PartialDateOptions={}):PartialMatch|null{
  return scanPartialDates(text,options).find(hit=>hit.start===0 && hit.end===text.length)??null;
}
/** A leap-year anchor supports 29 February and permits an exact reversible shift. */
export const INTERNAL_PARTIAL_REFERENCE_YEAR=2000;
export function partialOriginalIso(
  match:PartialMatch,referenceYear:number|null|undefined=INTERNAL_PARTIAL_REFERENCE_YEAR
):string|null{
  if(match.precision!=='day-month'||referenceYear===null||referenceYear===undefined||
    !Number.isInteger(referenceYear)||referenceYear<1000||referenceYear>9999)return null;
  const iso=String(referenceYear).padStart(4,'0')+'-'+String(match.month).padStart(2,'0')+'-'+String(match.day).padStart(2,'0');
  return shiftIsoDay(iso,0);
}

/** A month period has deliberately coarse precision. The midpoint is only a
 * deterministic rendering anchor; the exact shifted endpoints stay local.
 */
export function monthPeriod(match:PartialMatch):MonthPeriod|null{
  if(match.precision!=='month-only'&&match.precision!=='month-year')return null;
  return {month:match.month,year:match.year,part:match.approximation??'whole'};
}
export function monthPeriodKey(period:MonthPeriod):string{
  return (period.year??'*')+'-'+period.month+'-'+period.part;
}
function periodIso(year:number,month:number,day:number):string{
  return String(year).padStart(4,'0')+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
}
function initialCase(value:string,template:string):string{
  if(template===template.toUpperCase())return value.toUpperCase();
  return /^\p{Lu}/u.test(template)?value[0].toUpperCase()+value.slice(1):value;
}
export function formatMonthPeriod(period:MonthPeriod,template:PartialMatch):string{
  const {month,year,part}=period;
  const monthNumber=String(month).padStart(template.padMonth?2:1,'0');
  if(part==='whole'&&template.style==='numeric')return monthNumber+(template.separator??'/')+year;
  if(part==='whole'&&template.style==='year-month')return year+(template.separator??'-')+monthNumber;
  const word=(template.short?SHORT_MONTHS:MONTHS)[template.language][month-1];
  let value=word;
  if(part!=='whole'){
    const index=part==='early'?0:part==='mid'?1:2;
    const prefix:Record<DateLanguage,string[]>={
      de:['Anfang ','Mitte ','Ende '],en:['early ','mid-','late '],
      fr:['début ','mi-','fin '],es:/^a\s/iu.test(template.text)?['a principios de ','a mediados de ','a finales de ']:['principios de ','mediados de ','finales de '],
      ru:/^в\s/iu.test(template.text)?['в начале ','в середине ','в конце ']:['начало ','середина ','конец ']
    };
    value=prefix[template.language][index]+word;
  }else if(template.language==='ru'){
    const prepositional=['январе','феврале','марте','апреле','мае','июне','июле','августе','сентябре','октябре','ноябре','декабре'];
    const nominative=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
    if(prepositional.includes(template.text.toLowerCase()))value=prepositional[month-1];
    else if(!template.short)value=nominative[month-1];
  }
  if(template.monthDot)value+='.';
  if(year!==undefined)value+=(template.language==='es'?' de ':' ')+year;
  return initialCase(value,template.text);
}
export function shiftMonthPeriod(match:PartialMatch,offset:number):ShiftedPartial|null{
  const original=monthPeriod(match);
  if(!original||!Number.isSafeInteger(offset)||offset===0||Math.abs(offset)>3650)return null;
  const year=original.year??INTERNAL_PARTIAL_REFERENCE_YEAR;
  const lastDay=daysInMonth(original.month,year);
  const first=original.part==='mid'?11:original.part==='late'?21:1;
  const last=original.part==='early'?10:original.part==='mid'?20:lastDay;
  const originalStart=periodIso(year,original.month,first),originalEnd=periodIso(year,original.month,last);
  const originalIso=periodIso(year,original.month,Math.floor((first+last)/2));
  const shiftedStart=shiftIsoDay(originalStart,offset),shiftedEnd=shiftIsoDay(originalEnd,offset),shiftedIso=shiftIsoDay(originalIso,offset);
  if(!shiftedStart||!shiftedEnd||!shiftedIso)return null;
  const [y,m,d]=shiftedIso.split('-').map(Number);
  const shifted:MonthPeriod={month:m,year:original.year===undefined?undefined:y,
    part:original.part==='whole'?'whole':d<=10?'early':d<=20?'mid':'late'};
  // A rounded expression which would reveal the same original period is
  // protected with a token rather than pretending it was pseudonymized.
  if(monthPeriodKey(original)===monthPeriodKey(shifted))return null;
  return {original:match.text,shifted:formatMonthPeriod(shifted,match),originalIso,shiftedIso,
    period:{original,shifted,originalStart,originalEnd,shiftedStart,shiftedEnd,language:match.language}};
}

/**
 * When editing two yearless dates, choose the nearest calendar displacement.
 * This handles transitions like 11 November → 10 January as +60 rather than
 * -306 days. Larger displacements are ambiguous without a real year and can
 * instead be entered in the advanced settings as a numeric offset.
 */
export function nearestPartialDateOffset(from:PartialMatch,to:PartialMatch):number|null{
  const source=partialOriginalIso(from);
  if(!source||to.precision!=='day-month')return null;
  const candidates:number[]=[];
  for(const year of [1999,2000,2001]){
    const projected=shiftIsoDay(
      String(year)+'-'+String(to.month).padStart(2,'0')+'-'+String(to.day).padStart(2,'0'),0
    );
    if(projected){
      const distance=calendarDayDifference(source,projected);
      if(distance!==null)candidates.push(distance);
    }
  }
  candidates.sort((a,b)=>Math.abs(a)-Math.abs(b)||a-b);
  return candidates[0]??null;
}

/** Reconstruct a shifted day/month expression in the language and syntax of the input. */
export function formatPartialLike(iso:string,template:PartialMatch):string{
  const [,monthText,dayText]=iso.split('-');
  const month=+monthText,day=+dayText;
  const d=String(day).padStart(template.padDay?2:1,'0');
  if(template.style==='numeric'){
    const m=String(month).padStart(template.padMonth?2:1,'0');
    const separator=template.separator??'.';
    return (template.language==='en'?m+separator+d:d+separator+m)+(template.endDot?'.':'');
  }
  let word=(template.short?SHORT_MONTHS:MONTHS)[template.language][month-1];
  if(template.monthDot)word+='.';
  if(template.style==='month-first')return word+' '+d;
  if(template.language==='es')return d+' de '+word;
  return d+(template.dayDot?'.':'')+' '+word;
}
/**
 * Reidentify known yearless dates and, when a valid session offset is supplied,
 * derive new dates created by the AI from the same calendar displacement.
 * Omissions and repeated dates are normal, not data-integrity errors.
 */
export function restoreShiftedPartialDates(
  source:string,ledger:readonly ShiftedPartial[],options:PartialDateOptions={},observe?:RestorationObserver
):PartialRestoreResult{
  const anchors=[...ledger.map(entry=>entry.shiftedIso),...(options.shiftedFullDates??[])]
    .filter(iso=>shiftIsoDay(iso,0)!==null);
  if(!anchors.length)return {text:source,warnings:[],changed:0};
  const knownByDayMonth=new Map<string,Map<string,string>>();
  const knownPeriods=new Map<string,ShiftedPartial[]>();
  const key=(iso:string)=>iso.slice(5);
  function rememberDay(shifted:string,original:string):void{
    const group=knownByDayMonth.get(key(shifted))??new Map<string,string>();
    group.set(key(original),original);knownByDayMonth.set(key(shifted),group);
  }
  for(const entry of ledger){
    if(entry.period){
      const periodKey=monthPeriodKey(entry.period.shifted);
      const entries=knownPeriods.get(periodKey)??[];
      entries.push(entry);knownPeriods.set(periodKey,entries);continue;
    }
    rememberDay(entry.shiftedIso,entry.originalIso);
  }
  const offset=options.offsetDays;
  const canDerive=Number.isSafeInteger(offset)&&offset!==0&&Math.abs(offset as number)<=3650;
  if(canDerive)for(const iso of options.shiftedFullDates??[]){
    const original=shiftIsoDay(iso,-(offset as number));
    if(original)rememberDay(iso,original);
  }
  const exactAnchors=[...ledger.filter(entry=>!entry.period).map(entry=>entry.shiftedIso),...(options.shiftedFullDates??[])].filter(iso=>shiftIsoDay(iso,0)!==null);
  const derivationAnchors=options.requireDerivedMarkers?exactAnchors:anchors;
  const years=new Set<number>();
  for(const anchor of derivationAnchors){
    const year=Number(anchor.slice(0,4));
    for(const delta of [-1,0,1])years.add(year+delta);
  }
  let text='',pos=0,changed=0;
  const warnings:string[]=[];
  for(const match of scanPartialDates(source,{...options,shiftedPartialDates:[...ledger.filter(entry=>!entry.period).map(entry=>entry.shiftedIso),...(options.shiftedFullDates??[])]})){
    const period=monthPeriod(match);
    if(period){
      const entries=knownPeriods.get(monthPeriodKey(period))??[];
      if(!entries.length){
        if(options.requireDerivedMarkers){
          const span=dateMarkerSpan(source,match.start,match.end,options.markerStyle);
          const value=source.slice(span.start,span.end);
          text+=source.slice(pos,span.start);
          observe?.({start:span.start,end:span.end,outputStart:text.length,outputEnd:text.length+value.length,restored:false});
          text+=value;pos=span.end;
          if(hasDateMarker(source,match.start,match.end,options.markerStyle))warnings.push('Unbekannte verschobene Monatsangabe "'+match.text+'" bitte manuell prüfen.');
        }
        continue;
      }
      const unique=new Set(entries.map(entry=>monthPeriodKey(entry.period!.original)));
      const known=entries.find(entry=>entry.shifted===match.text)??entries[0];
      const value=unique.size===1
        ? (known.shifted===match.text?known.original:formatMonthPeriod(known.period!.original,match))
        : match.text;
      const success=unique.size===1;
      const span=success?dateMarkerSpan(source,match.start,match.end,options.markerStyle):match;
      text+=source.slice(pos,span.start);
      observe?.({start:span.start,end:span.end,outputStart:text.length,outputEnd:text.length+value.length,restored:success});
      text+=value;pos=span.end;
      if(success)changed++;else warnings.push('Mehrdeutige verschobene Monatsangabe "'+match.text+'" bitte manuell prüfen.');
      continue;
    }
    if(match.precision!=='day-month' && match.precision!=='ambiguous')continue;
    const dayMonth=String(match.month).padStart(2,'0')+'-'+String(match.day).padStart(2,'0');
    const known=match.precision==='day-month'?knownByDayMonth.get(dayMonth):undefined;
    const ambiguousKnown=(known?.size??0)>1;
    const mayDerive=!options.requireDerivedMarkers||hasDateMarker(source,match.start,match.end,options.markerStyle);
    let originalIso=known?.size===1?[...known.values()][0]:null;
    if(!originalIso && !ambiguousKnown && match.precision==='day-month' && canDerive && mayDerive && derivationAnchors.length){
      // Pick a valid calendar year closest to known shifted days, handling
      // Feb 29 and New Year's crossings without a current-year assumption.
      let distance=Infinity;
      const inverseDays=new Map<string,string>();
      for(const year of years){
        const candidate=shiftIsoDay(String(year).padStart(4,'0')+'-'+dayMonth,0);
        if(!candidate)continue;
        const closest=derivationAnchors.reduce((nearest,anchor)=>
          Math.min(nearest,Math.abs(calendarDayDifference(anchor,candidate)??Infinity)),Infinity);
        const inverse=shiftIsoDay(candidate,-(offset as number));
        if(!inverse||closest>distance)continue;
        if(closest<distance)inverseDays.clear();
        distance=closest;
        inverseDays.set(key(inverse),inverse);
      }
      if(inverseDays.size===1)originalIso=[...inverseDays.values()][0];
    }
    const span=originalIso?dateMarkerSpan(source,match.start,match.end,options.markerStyle):match;
    text+=source.slice(pos,span.start);
    if(originalIso){
      const value=formatPartialLike(originalIso,match);
      observe?.({start:span.start,end:span.end,outputStart:text.length,outputEnd:text.length+value.length,restored:true,derived:!known});
      text+=value;
      changed++;
    }else{
      observe?.({start:match.start,end:match.end,outputStart:text.length,outputEnd:text.length+match.text.length,restored:false});
      text+=match.text;
      if(match.precision==='ambiguous'||ambiguousKnown)
        warnings.push('Uneindeutige unvollständige Datumsangabe "'+match.text+'" nicht zurückverschoben.');
      else if(options.requireDerivedMarkers)warnings.push('Unbekannte unvollständige Datumsangabe "'+match.text+'" bleibt unverändert.');
    }
    pos=span.end;
  }
  return {text:text+source.slice(pos),warnings,changed};
}
