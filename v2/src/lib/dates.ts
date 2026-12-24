import type { RestorationObserver } from './restoration-spans';
import {dateMarkerSpan,hasDateMarker,type MarkerStyle} from './date-markers';
/** Locale-independent calendar-day shifting. Never use local timestamps or Date.parse. */
export type DateLanguage='de'|'en'|'fr'|'es'|'ru';
import {resolveNumericDateOrder,usesLocalePolicy,type NumericDateOrder,type FixedDateOrder} from './date-locale';
export type {NumericDateOrder} from './date-locale';
export interface DateOptions{numericOrder?:NumericDateOrder;restoreDerivedDates?:boolean;requireDerivedMarkers?:boolean;limitUnmarkedYears?:boolean;shiftedIsos?:readonly string[];markerStyle?:MarkerStyle}
interface ResolvedDateOptions extends DateOptions{resolvedOrder:FixedDateOrder;ledger?:ReadonlySet<string>;shortLedger?:ReadonlySet<string>}
type Style='iso'|'numeric'|'day-first'|'month-first';
export interface DateMatch{
  start:number;end:number;text:string;iso:string;language:DateLanguage;style:Style;
  separator?:string;padDay?:boolean;padMonth?:boolean;dayDot?:boolean;
  monthAbbreviated?:boolean;monthDot?:boolean;yearDigits?:2|4;weekday?:string;weekdayPrefix?:string;yearSuffix?:string;
}
export interface DateIssue{start:number;end:number;text:string;reason:string}
export interface DateScan{matches:DateMatch[];issues:DateIssue[]}
export interface DateReplacement{original:string;shifted:string;shiftedIso:string}
export interface DateRestoreResult{text:string;warnings:string[];changed:number}
const LANGUAGES:DateLanguage[]=['de','en','fr','es','ru'];
export const MONTHS:Record<DateLanguage,readonly string[]>={
  de:['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'],
  en:['January','February','March','April','May','June','July','August','September','October','November','December'],
  fr:['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'],
  es:['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'],
  ru:['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря']
};
export const SHORT_MONTHS:Record<DateLanguage,readonly string[]>={
  de:['Jan','Feb','Mär','Apr','Mai','Jun','Jul','Aug','Sep','Okt','Nov','Dez'],
  en:['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],
  fr:['janv','févr','mars','avr','mai','juin','juil','août','sept','oct','nov','déc'],
  es:['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'],
  ru:['янв','февр','мар','апр','мая','июн','июл','авг','сент','окт','нояб','дек']
};
export const WEEKDAYS:Record<DateLanguage,readonly string[]>={
  de:['Sonntag','Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag'],
  en:['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'],
  fr:['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'],
  es:['domingo','lunes','martes','miércoles','jueves','viernes','sábado'],
  ru:['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота']
};
export const SHORT_WEEKDAYS:Record<DateLanguage,readonly string[]>={
  de:['So','Mo','Di','Mi','Do','Fr','Sa'],
  en:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],
  fr:['dim','lun','mar','mer','jeu','ven','sam'],
  es:['dom','lun','mar','mié','jue','vie','sáb'],
  ru:['вс','пн','вт','ср','чт','пт','сб']
};
function clean(word:string):string{
  return word.replace(/\.$/,'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
}
const months=new Map<string,{language:DateLanguage;month:number;short:boolean}[]>();
for(const language of LANGUAGES)MONTHS[language].forEach((full,i)=>{
  for(const [word,short] of [[full,false],[SHORT_MONTHS[language][i],true]] as const){
    const key=clean(word),entries=months.get(key)??[];
    if(!entries.some(item=>item.language===language&&item.month===i+1))
      entries.push({language,month:i+1,short});
    months.set(key,entries);
  }
});
months.set('maerz',[{language:'de',month:3,short:false}]);
months.set('mrz',[{language:'de',month:3,short:true}]);
// Russian nominative forms for month/year expressions and common abbreviations.
for(const [i,word] of ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'].entries()){
  months.set(clean(word),[{language:'ru',month:i+1,short:false}]);
}
for(const [word,month] of [['фев',2],['сен',9],['ноя',11]] as const)months.set(clean(word),[{language:'ru',month,short:true}]);
const weekdayWords=[...new Set(LANGUAGES.flatMap(lang=>[...WEEKDAYS[lang],...SHORT_WEEKDAYS[lang]]))]
  .sort((a,b)=>b.length-a.length);
const weekdayPattern=weekdayWords.map(word=>word.replace(/[-/\\^$*+?.()|[\]{}]/g,'\\$&')).join('|');
const prefix='(?:(?<weekday>'+weekdayPattern+')\\.?\\s*,?\\s+)?';
// Allow a missing space after a complete calendar date (10.03.2026wurde).
// Do not treat one- or two-letter ID suffixes as a word glued to a date.
// A missing space after frequent date cues is also accepted (am10.03.2026).
const left='(?:(?<![\\p{L}\\p{N}])|(?<=\\b(?:am|vom|bis|seit|geb\\.?)))';
const right='(?:(?![\\p{L}\\p{N}])|(?=(?:[\\p{L}]{3,}|am|um|im|ab|an|in|zu)(?![\\p{L}\\p{N}])))';
const SCANNERS=[
  {style:'numeric',re:new RegExp(left+prefix+'(?<body>(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[./-]\\d{1,2}[./-](?:\\d{4}|\\d{2})))'+right,'giu')},
  {style:'day-first',re:new RegExp(left+prefix+'(?<body>\\d{1,2}\\.?\\s+(?:de\\s+)?[\\p{L}]+\\.?\\s+(?:de\\s+)?\\d{4}(?:\\s+г(?:ода|\\.)?(?![\\p{L}\\p{N}]))?)'+right,'giu')},
  {style:'month-first',re:new RegExp(left+prefix+'(?<body>[\\p{L}]+\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\s*,?\\s+\\d{4})'+right,'giu')}
] as const;
function toIso(y:number,m:number,d:number):string|null{
  if(!Number.isInteger(y)||y<1000||y>9999||m<1||m>12||d<1||d>31)return null;
  const value=new Date(0);value.setUTCHours(0,0,0,0);value.setUTCFullYear(y,m-1,d);
  if(value.getUTCFullYear()!==y||value.getUTCMonth()!==m-1||value.getUTCDate()!==d)return null;
  return String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
}
function parts(iso:string):[number,number,number]{return iso.split('-').map(Number) as [number,number,number];}
function weekdayOf(iso:string):number{
  const [y,m,d]=parts(iso),value=new Date(0);value.setUTCFullYear(y,m-1,d);return value.getUTCDay();
}
export function shiftIsoDay(iso:string,offset:number):string|null{
  if(!Number.isSafeInteger(offset)||!/^\d{4}-\d{2}-\d{2}$/.test(iso))return null;
  const [y,m,d]=parts(iso);if(!toIso(y,m,d))return null;
  const value=new Date(0);value.setUTCHours(0,0,0,0);value.setUTCFullYear(y,m-1,d+offset);
  return toIso(value.getUTCFullYear(),value.getUTCMonth()+1,value.getUTCDate());
}
function weekdayInfo(word:string,language:DateLanguage):{day:number;short:boolean}|null{
  const w=clean(word),full=WEEKDAYS[language].findIndex(x=>clean(x)===w);
  if(full>=0)return {day:full,short:false};
  const shorter=SHORT_WEEKDAYS[language].findIndex(x=>clean(x)===w);
  return shorter>=0?{day:shorter,short:true}:null;
}
function chooseMonth(word:string,hint:DateLanguage|null,weekday:string|undefined,englishFirst:boolean){
  let options=months.get(clean(word))??[];
  if(englishFirst)options=options.filter(item=>item.language==='en');
  if(hint)options=options.filter(item=>item.language===hint);
  if(weekday)options=options.filter(item=>weekdayInfo(weekday,item.language)!==null);
  return options[0]??null;
}
function issue(hit:RegExpMatchArray,reason:string):DateIssue{
  const start=hit.index??0;
  return {start,end:start+hit[0].length,text:hit[0],reason};
}
function parseCandidate(hit:RegExpMatchArray,style:typeof SCANNERS[number]['style'],options:ResolvedDateOptions):DateMatch|DateIssue|null{
  const body=hit.groups?.body??'',weekday=hit.groups?.weekday;
  let iso:string|null=null,language:DateLanguage='de',format:Style='numeric';
  let separator:string|undefined,padDay=false,padMonth=false,dayDot=false,monthAbbreviated=false,monthDot=false;
  let yearDigits:2|4|undefined,yearSuffix:string|undefined;
  if(style==='numeric'){
    const canonical=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(body);
    if(canonical){format='iso';iso=toIso(+canonical[1],+canonical[2],+canonical[3]);}
    else{
      const number=/^(\d{1,2})([./-])(\d{1,2})([./-])(\d{4}|\d{2})$/.exec(body);
      if(!number)return null;
      const [,a,sep,b,sep2,year]=number;
      yearDigits=year.length===2?2:4;
      // Stable century window: 00–49 => 2000–2049, 50–99 => 1950–1999.
      // Keep the source's two-digit presentation when formatting shifted dates.
      const fullYear=yearDigits===2?(+year<50?2000:1900)+Number(year):Number(year);
      if(sep!==sep2)return issue(hit,'Gemischte Datumstrennzeichen');
      separator=sep;
      let order:FixedDateOrder=sep==='.'?'DMY':options.resolvedOrder;
      if(sep!=='.' && usesLocalePolicy(options.numericOrder)){
        const dmy=toIso(fullYear,+b,+a),mdy=toIso(fullYear,+a,+b);
        const known=(candidate:string|null)=>candidate!==null && (yearDigits===2
          ?options.shortLedger?.has(candidate.slice(2)):options.ledger?.has(candidate));
        const knownDmy=known(dmy),knownMdy=known(mdy);
        if(knownDmy&&knownMdy&&dmy!==mdy)return issue(hit,'Mehrdeutiges numerisches Datum');
        if(knownDmy&&!knownMdy)order='DMY';
        else if(knownMdy&&!knownDmy)order='MDY';
        else if(dmy&&!mdy)order='DMY';
        else if(mdy&&!dmy)order='MDY';
      }
      if(order==='auto'){
        if(+a>12&&+b<=12)order='DMY';
        else if(+b>12&&+a<=12)order='MDY';
        else if(+a<=12&&+b<=12)return issue(hit,'Mehrdeutiges numerisches Datum');
        else return issue(hit,'Ungültiges numerisches Datum');
      }
      language=order==='MDY'?'en':'de';
      iso=order==='MDY'?toIso(fullYear,+a,+b):toIso(fullYear,+b,+a);
      padDay=(order==='MDY'?b:a).length===2;
      padMonth=(order==='MDY'?a:b).length===2;
    }
  }else if(style==='day-first'){
    const p=/^(\d{1,2})(\.)?\s+(?:(de)\s+)?([\p{L}]+\.?)\s+(?:(de)\s+)?(\d{4})(\s+г(?:ода|\.)?)?$/iu.exec(body);
    if(!p)return null;
    const [,day,dot,pre,monthWord,post,year,suffix]=p;
    // "mai" is French and "Mai" German; preserve the source language.
    const hint:DateLanguage|null=(pre||post)?'es':dot?'de':
      /^[a-zà-ÿ]/u.test(monthWord)?'fr':null;
    const month=chooseMonth(monthWord,hint,weekday,false);
    if(!month || (suffix && month.language!=='ru'))return null;
    yearSuffix=suffix;
    language=month.language;format='day-first';dayDot=!!dot;
    monthDot=monthWord.endsWith('.');monthAbbreviated=month.short||monthDot;
    padDay=day.startsWith('0');iso=toIso(+year,month.month,+day);
  }else{
    const p=/^([\p{L}]+\.?)\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s+(\d{4})$/iu.exec(body);
    if(!p)return null;
    const [,monthWord,day,year]=p,month=chooseMonth(monthWord,'en',weekday,true);
    if(!month)return null;
    language='en';format='month-first';monthDot=monthWord.endsWith('.');
    monthAbbreviated=month.short||monthDot;padDay=day.startsWith('0');iso=toIso(+year,month.month,+day);
  }
  if(!iso)return issue(hit,'Ungültiger Kalendertag');
  if(weekday){
    const info=weekdayInfo(weekday,language);
    if(!info||info.day!==weekdayOf(iso))return issue(hit,'Wochentag widerspricht dem Datum');
  }
  const weekdayPrefix=weekday?hit[0].slice(0,hit[0].indexOf(body)):undefined;
  const start=hit.index??0;
  return {start,end:start+hit[0].length,text:hit[0],iso,language,
    style:format,separator,padDay,padMonth,dayDot,monthAbbreviated,monthDot,yearDigits,weekday,weekdayPrefix,yearSuffix};
}
export function scanDates(source:string,options:DateOptions={}):DateScan{
  const resolved:ResolvedDateOptions={...options,resolvedOrder:resolveNumericDateOrder(options.numericOrder,source),
    ledger:options.shiftedIsos?new Set(options.shiftedIsos):undefined,
    shortLedger:options.shiftedIsos?new Set(options.shiftedIsos.map(iso=>iso.slice(2))):undefined};
  const proposals:(DateMatch|DateIssue)[]=[];
  for(const scanner of SCANNERS)for(const hit of source.matchAll(scanner.re)){
    const parsed=parseCandidate(hit,scanner.style,resolved);if(parsed)proposals.push(parsed);
  }
  proposals.sort((a,b)=>a.start-b.start||(b.end-b.start)-(a.end-a.start));
  const matches:DateMatch[]=[],issues:DateIssue[]=[];let next=0;
  for(const item of proposals){
    if(item.start<next)continue;
    if('iso' in item)matches.push(item);else issues.push(item);
    next=item.end;
  }
  return {matches,issues};
}
export function parseDate(text:string,options:DateOptions={}):DateMatch|null{
  return scanDates(text,options).matches.find(m=>m.start===0&&m.end===text.length)??null;
}
/** Signed difference of two validated UTC calendar days. */
export function calendarDayDifference(fromIso:string,toIso:string):number|null{
  if(!shiftIsoDay(fromIso,0)||!shiftIsoDay(toIso,0))return null;
  const [fy,fm,fd]=parts(fromIso),[ty,tm,td]=parts(toIso);
  return (Date.UTC(ty,tm-1,td)-Date.UTC(fy,fm-1,fd))/86400000;
}
export function formatLike(iso:string,template:DateMatch):string{
  const [y,m,d]=parts(iso),day=String(d).padStart(template.padDay?2:1,'0');
  const month=String(m).padStart(template.padMonth?2:1,'0');
  let body:string;
  if(template.style==='iso')body=iso;
  else if(template.style==='numeric'){
    const sep=template.separator??'.';
    const year=template.yearDigits===2?String(y%100).padStart(2,'0'):String(y);
    body=template.language==='en'&&sep!=='.'
      ?month+sep+day+sep+year:day+sep+month+sep+year;
  }else{
    let name=(template.monthAbbreviated?SHORT_MONTHS:MONTHS)[template.language][m-1];
    if(template.monthDot)name+='.';
    if(template.style==='month-first')body=name+' '+day+', '+y;
    else if(template.language==='es')body=day+' de '+name+' de '+y;
    else body=day+(template.dayDot?'.':'')+' '+name+' '+y+(template.yearSuffix??'');
  }
  if(!template.weekday)return body;
  const short=weekdayInfo(template.weekday,template.language)?.short;
  const name=(short?SHORT_WEEKDAYS:WEEKDAYS)[template.language][weekdayOf(iso)];
  const adjusted=template.weekday===template.weekday.toUpperCase()?name.toUpperCase():
    /^\p{Lu}/u.test(template.weekday)?name[0].toUpperCase()+name.slice(1):name;
  return adjusted+(template.weekdayPrefix??' ').slice(template.weekday.length)+body;
}
export function formatIsoDate(iso:string,language:DateLanguage,style:'text'|'numeric'='text'):string{
  const [y,m,d]=parts(iso);if(!toIso(y,m,d))throw new Error('Invalid ISO date');
  if(style==='numeric')return language==='en'?String(m).padStart(2,'0')+'/'+String(d).padStart(2,'0')+'/'+y:
    String(d).padStart(2,'0')+'.'+String(m).padStart(2,'0')+'.'+y;
  const word=MONTHS[language][m-1];
  if(language==='en')return word+' '+d+', '+y;
  if(language==='es')return d+' de '+word+' de '+y;
  return d+(language==='de'?'. ':' ')+word+' '+y;
}
/** Uniform nonzero random offset from Web Crypto. */
export function randomDateOffset():number{
  const c=globalThis.crypto;
  if(!c?.getRandomValues)throw new Error('Web Crypto is required');
  const count=2*(365-30+1),limit=Math.floor(0x100000000/count)*count;
  const buffer=new Uint32Array(1);
  do{c.getRandomValues(buffer);}while(buffer[0]>=limit);
  const n=buffer[0]%count;
  return (n<count/2?-1:1)*(30+n%(count/2));
}
/**
 * Reverse every complete date using the actual session offset, including
 * derived/repeated dates which were not in the input. Missing input dates are
 * normal in summaries and never produce errors.
 *
 * The shifted-date ledger (or a separate partial-date ledger via the explicit
 * option) gates this feature: arbitrary AI dates must not be changed without
 * evidence that the input dates were shifted.
 */
export function restoreShiftedDates(
  source:string,shiftedIsos:readonly string[],offset:number,options:DateOptions={},observe?:RestorationObserver
):DateRestoreResult{
  if((!shiftedIsos.length&&!options.restoreDerivedDates)||
    !Number.isSafeInteger(offset)||offset===0||Math.abs(offset)>3650)
    return {text:source,warnings:[],changed:0};
  const scan=scanDates(source,{...options,shiftedIsos});
  const warnings=scan.issues.map(item=>'Datum "'+item.text+'": '+item.reason+'.');
  const knownDates=new Set(shiftedIsos);
  // Unmarked follow-ups can cross New Year. Distant independent
  // dates need an explicit marker before applying this document's offset.
  const nearbyYears=new Set<number>();
  if(options.limitUnmarkedYears)for(const iso of knownDates){
    const year=Number(iso.slice(0,4));
    for(const delta of [-1,0,1])nearbyYears.add(year+delta);
  }
  const shortDates=new Map<string,Set<string>>();
  for(const iso of knownDates){
    const key=iso.slice(2),group=shortDates.get(key)??new Set<string>();
    group.add(iso);shortDates.set(key,group);
  }
  let text='',pos=0,changed=0;
  for(const match of scan.matches){
    // A shifted two-digit year can cross the parser's 1950/2050 pivot.
    // Prefer a unique exact day/month/two-digit-year match from the ledger.
    const shortMatches=match.yearDigits===2
      ? [...(shortDates.get(match.iso.slice(2))??[])]
      : [];
    if(shortMatches.length>1){
      text+=source.slice(pos,match.start);
      observe?.({start:match.start,end:match.end,outputStart:text.length,outputEnd:text.length+match.text.length,restored:false});
      text+=match.text;
      warnings.push('Datum "'+match.text+'": Mehrdeutiges zweistelliges Jahr.');
      pos=match.end;
      continue;
    }
    const known=shortMatches.length===1||knownDates.has(match.iso);
    const distant=nearbyYears.size>0&&!nearbyYears.has(Number(match.iso.slice(0,4)));
    if((options.requireDerivedMarkers||distant)&&!known&&!hasDateMarker(source,match.start,match.end,options.markerStyle)){
      text+=source.slice(pos,match.start);
      observe?.({start:match.start,end:match.end,outputStart:text.length,outputEnd:text.length+match.text.length,restored:false});
      text+=match.text;
      warnings.push('Unbekannte Datumsangabe ohne Markierung "'+match.text+'" bleibt unverändert.');
      pos=match.end;
      continue;
    }
    const original=shiftIsoDay(shortMatches[0]??match.iso,-offset);
    const span=original?dateMarkerSpan(source,match.start,match.end,options.markerStyle):match;
    text+=source.slice(pos,span.start);
    if(original){const value=formatLike(original,match);observe?.({start:span.start,end:span.end,outputStart:text.length,outputEnd:text.length+value.length,restored:true,derived:!known});text+=value;changed++;}
    else{
      observe?.({start:match.start,end:match.end,outputStart:text.length,outputEnd:text.length+match.text.length,restored:false});
      text+=match.text;
      warnings.push('Datum "'+match.text+'" kann nicht zurückverschoben werden.');
    }
    pos=span.end;
  }
  return {text:text+source.slice(pos),warnings,changed};
}
