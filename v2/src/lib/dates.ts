/** Locale-independent calendar-day shifting. Never use local timestamps or Date.parse. */
export type DateLanguage='de'|'en'|'fr'|'es'|'ru';
export type NumericDateOrder='auto'|'DMY'|'MDY';
export interface DateOptions{numericOrder?:NumericDateOrder;restoreDerivedDates?:boolean}
type Style='iso'|'numeric'|'day-first'|'month-first';
export interface DateMatch{
  start:number;end:number;text:string;iso:string;language:DateLanguage;style:Style;
  separator?:string;padDay?:boolean;padMonth?:boolean;dayDot?:boolean;
  numericOrder?:'DMY'|'MDY';frenchOrdinal?:boolean;
  monthAbbreviated?:boolean;monthDot?:boolean;yearDigits?:2|4;weekday?:string;weekdayPrefix?:string;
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
  ru:['янв','фев','мар','апр','мая','июн','июл','авг','сент','окт','нояб','дек']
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
export const RUSSIAN_MONTH_FORMS=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
export const RUSSIAN_MONTH_LOCATIVE=['январе','феврале','марте','апреле','мае','июне','июле','августе','сентябре','октябре','ноябре','декабре'];
RUSSIAN_MONTH_FORMS.forEach((word,i)=>months.set(clean(word),[{language:'ru',month:i+1,short:false}]));
months.set('сен',[{language:'ru',month:9,short:true}]);
months.set('ноя',[{language:'ru',month:11,short:true}]);
months.set('setiembre',[{language:'es',month:9,short:false}]);
months.set('sept',[...(months.get('sept')??[]),{language:'en',month:9,short:true}]);
const weekdayWords=[...new Set(LANGUAGES.flatMap(lang=>[...WEEKDAYS[lang],...SHORT_WEEKDAYS[lang]]))]
  .sort((a,b)=>b.length-a.length);
const weekdayPattern=weekdayWords.map(word=>word.replace(/[-/\\^$*+?.()|[\]{}]/g,'\\$&')).join('|');
const prefix='(?:(?<weekday>'+weekdayPattern+')\\.?\\s*,?\\s+)?';
// Allow a missing space after a complete calendar date (10.03.2026wurde).
// Do not treat one- or two-letter ID suffixes as a word glued to a date.
// A missing space after frequent date cues is also accepted (am10.03.2026).
const left='(?:(?<![\\p{L}\\p{N}])|(?<=\\b(?:am|vom|bis|seit|geb\\.?)))';
const right='(?:(?![\\p{L}\\p{N}])|(?=T\\d{2}:\\d{2})|(?=(?:wurde|wurden|war|waren|ist|sind|erfolgte|erfolgt|begann|endet|statt|geplant|dabei|Patient(?:in|en)?|Entlassung|Aufnahme|Untersuchung|Kontrolle|Termin|am|um|im|ab|an|in|zu)(?![\\p{L}\\p{N}])))';
/** Exclude numeric chains and explicitly non-calendar quantities before parsing.
 * Full isolated date shapes remain recognized; a bare two-part decimal/ratio
 * requires stronger evidence in the partial-date scanner. */
export function nonCalendarNumericContext(source:string,start:number,end:number):boolean{
  const before=source.slice(Math.max(0,start-48),start);
  const after=source.slice(end,end+40);
  if(/[\d][./:]$/u.test(before)||/^[./:]\d/u.test(after))return true;
  if(/(?:^|[^\p{L}\p{N}])(?:v(?:ersion)?|versione|versión|версия|build|release|firmware|ip|ipv4|id|ref|réf|reference|referencia|référence|код|артикул|серия|artikelnummer|fallnummer|patienten-?id|aktenzeichen|bestellnummer|rechnung(?:snummer)?|invoice|account|iban|zip|postal(?:\s+code)?|postcode|plz|phone|tel(?:efon)?|téléphone|teléfono|телефон)\s*[:#№=]?\s*$/iu.test(before))return true;
  if(/(?:^|[^\p{L}\p{N}])(?:hb|hba1c|ph|inr|crp|na|kreatinin|creatinine|créatinine|glucose|glucosa|глюкоза|гемоглобин|weight|gewicht|poids|peso|вес|dose|dosage|dosis|доза|result(?:\s+is)?|value|wert(?:\s+beträgt)?|beträgt|amount|betrag|price|preis|résultat|valeur|resultado|valor|результат|значение|сумма|цена|count|anzahl|total|summe|cantidad|bp|rr|ta|bd|ад|ratio|quotient|fraction|verhältnis|rapport|relación|отношение|kw|week|semaine|semana|неделя)\s*[:=]?\s*$/iu.test(before))return true;
  if(/^\s*(?:%|€|\$|£|₽|(?:mmol|mol|mg|mcg|µg|μg|мг|кг|kg|g|ml|mL|мл|dl|l|cm|mm|см|мм|km|km\/h|mmHg|bpm|IU|IE|EUR|USD|GBP|RUB|руб|euros?|dollars?|days?|jours?|días?|дней|дня|Tage|Wochen|weeks?|semaines?|semanas?|hours?|heures?|horas?|часов|лет)(?![\p{L}\p{N}]))/iu.test(after))return true;
  return false;
}
const SCANNERS=[
  {style:'numeric',re:new RegExp(left+prefix+'(?<body>(?:\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[./-]\\d{1,2}[./-](?:\\d{4}|\\d{2})))'+right,'giu')},
  {style:'day-first',re:new RegExp(left+prefix+'(?<body>\\d{1,2}(?:er|ᵉʳ|st|nd|rd|th|\\.?(?:º|°)|-го|-е|\\.)?\\s+(?:(?:de|of)\\s+)?[\\p{L}\\p{M}]+\\.?\\s+(?:de\\s+)?\\d{4})'+right,'giu')},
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
  if(weekday)options=options.filter(item=>weekdayInfo(weekday,item.language)!==null);
  // Casing is a preference, not evidence that an unambiguous English or
  // Spanish month is invalid. Weekday language takes precedence over casing.
  return (hint?options.find(item=>item.language===hint):undefined)??
    (hint==='fr'?options.find(item=>item.language==='en'):undefined)??options[0]??null;
}
function issue(hit:RegExpMatchArray,reason:string):DateIssue{
  const start=hit.index??0;
  return {start,end:start+hit[0].length,text:hit[0],reason};
}
function parseCandidate(hit:RegExpMatchArray,style:typeof SCANNERS[number]['style'],options:DateOptions):DateMatch|DateIssue|null{
  const body=hit.groups?.body??'',weekday=hit.groups?.weekday;
  let iso:string|null=null,language:DateLanguage='de',format:Style='numeric';
  let separator:string|undefined,padDay=false,padMonth=false,dayDot=false,monthAbbreviated=false,monthDot=false;
  let yearDigits:2|4|undefined,numericOrder:'DMY'|'MDY'|undefined,frenchOrdinal=false;
  if(style==='numeric'){
    const canonical=/^(\d{4})([-/.])(\d{1,2})([-/.])(\d{1,2})$/.exec(body);
    if(canonical){
      if(canonical[2]!==canonical[4])return issue(hit,'Gemischte Datumstrennzeichen');
      format='iso';separator=canonical[2];iso=toIso(+canonical[1],+canonical[3],+canonical[5]);
    }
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
      let order:NumericDateOrder=sep==='.'?'DMY':options.numericOrder??'auto';
      if(order==='auto'){
        if(+a>12&&+b<=12)order='DMY';
        else if(+b>12&&+a<=12)order='MDY';
        else if(+a<=12&&+b<=12){
          if(+a===+b)order='DMY';
          else if(weekday){
            const dmy=toIso(fullYear,+b,+a),mdy=toIso(fullYear,+a,+b);
            const days=new Set(LANGUAGES.map(lang=>weekdayInfo(weekday,lang)?.day).filter(day=>day!==undefined));
            const dmyValid=!!dmy&&days.has(weekdayOf(dmy)),mdyValid=!!mdy&&days.has(weekdayOf(mdy));
            if(dmyValid===mdyValid)return issue(hit,'Mehrdeutiges numerisches Datum');
            order=dmyValid?'DMY':'MDY';
          }else return issue(hit,'Mehrdeutiges numerisches Datum');
        }
        else return issue(hit,'Ungültiges numerisches Datum');
      }
      numericOrder=order;
      language=order==='MDY'?'en':'de';
      iso=order==='MDY'?toIso(fullYear,+a,+b):toIso(fullYear,+b,+a);
      padDay=(order==='MDY'?b:a).length===2;
      padMonth=(order==='MDY'?a:b).length===2;
    }
  }else if(style==='day-first'){
    const p=/^(\d{1,2})(er|ᵉʳ|st|nd|rd|th|\.?(?:º|°)|-го|-е|\.)?\s+(?:(de|of)\s+)?([\p{L}\p{M}]+\.?)\s+(?:(de)\s+)?(\d{4})$/iu.exec(body);
    if(!p)return null;
    const [,day,suffix,pre,monthWord,post,year]=p;
    const dot=suffix==='.';
    frenchOrdinal=/^(?:er|ᵉʳ)$/iu.test(suffix??'');
    // "mai" is French and "Mai" German; preserve the source language.
    const hint:DateLanguage|null=pre?.toLowerCase()==='of'?'en':(pre||post||/[º°]/u.test(suffix??''))?'es':frenchOrdinal?'fr':/^-/u.test(suffix??'')?'ru':dot?'de':suffix?'en':
      /^[a-zà-ÿ]/u.test(monthWord)?'fr':'en';
    const month=chooseMonth(monthWord,hint,weekday,false);
    if(!month)return null;
    if(frenchOrdinal && (+day!==1 || month.language!=='fr'))return issue(hit,'Ungültiger Kalendertag');
    if(pre?.toLowerCase()==='of' && month.language!=='en')return null;
    if((pre?.toLowerCase()==='de'||post) && month.language!=='es')return null;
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
    if(style==='numeric' && !weekdayInfo(weekday,language)){
      language=LANGUAGES.find(lang=>weekdayInfo(weekday,lang)!==null)??language;
    }
    const info=weekdayInfo(weekday,language);
    if(!info||info.day!==weekdayOf(iso))return issue(hit,'Wochentag widerspricht dem Datum');
  }
  const weekdayPrefix=weekday?hit[0].slice(0,hit[0].indexOf(body)):undefined;
  const start=hit.index??0;
  return {start,end:start+hit[0].length,text:hit[0],iso,language,
    style:format,separator,padDay,padMonth,dayDot,monthAbbreviated,monthDot,yearDigits,numericOrder,frenchOrdinal,weekday,weekdayPrefix};
}
export function scanDates(source:string,options:DateOptions={}):DateScan{
  const proposals:(DateMatch|DateIssue)[]=[];
  for(const scanner of SCANNERS)for(const hit of source.matchAll(scanner.re)){
    if(scanner.style==='numeric' && nonCalendarNumericContext(source,hit.index??0,(hit.index??0)+hit[0].length))continue;
    const parsed=parseCandidate(hit,scanner.style,options);if(parsed)proposals.push(parsed);
  }
  // A shared named month and year unambiguously identify both endpoints.
  // Expand the short endpoint to a complete date when shifting. This is
  // essential when the offset crosses a month or year boundary.
  for(const endpoint of [...proposals]){
    if(!('iso' in endpoint)||endpoint.style!=='day-first'||endpoint.weekday)continue;
    const context=source.slice(Math.max(0,endpoint.start-40),endpoint.start);
    const lead=/(?<![\p{L}\p{N}./])(\d{1,2})(?:er|ᵉʳ|\.)?\s*(?:[-–—]|(?:au|al|to|bis|по)\s+)\s*$/iu.exec(context);
    if(!lead)continue;
    const start=endpoint.start-context.length+lead.index;
    const text=lead[0].match(/^\d{1,2}(?:er|ᵉʳ|\.)?/iu)![0];
    const [y,m,lastDay]=parts(endpoint.iso);
    const firstDay=+lead[1],iso=toIso(y,m,firstDay);
    if(!iso||firstDay>lastDay){
      proposals.push({start,end:endpoint.end,text:source.slice(start,endpoint.end),reason:'Mehrdeutiger Datumsbereich'});
      continue;
    }
    proposals.push({...endpoint,start,end:start+text.length,text,iso,padDay:lead[1].startsWith('0'),
      weekday:undefined,weekdayPrefix:undefined,frenchOrdinal:/er|ᵉʳ/iu.test(text)});
  }
  // US-style shared month before the range: April 9–14, 2026.
  const usRange=/(?<![\p{L}\p{N}])([\p{L}\p{M}]+\.?)\s+(\d{1,2})(?:st|nd|rd|th)?\s*(?:[-–—]|\bto\b)\s*(\d{1,2})(?:st|nd|rd|th)?\s*,?\s+(\d{4})(?![\p{L}\p{N}])/giu;
  for(const hit of source.matchAll(usRange)){
    const [,word,first,last,year]=hit,month=chooseMonth(word,'en',undefined,true);
    if(!month)continue;
    const start=hit.index??0;
    const firstText=hit[0].match(/^[\p{L}\p{M}]+\.?\s+\d{1,2}(?:st|nd|rd|th)?/iu)![0];
    const remainder=hit[0].slice(firstText.length),tail=remainder.match(/\d{1,2}(?:st|nd|rd|th)?\s*,?\s+\d{4}$/iu)![0];
    const firstIso=toIso(+year,month.month,+first),lastIso=toIso(+year,month.month,+last);
    if(!firstIso||!lastIso||+first>+last){
      proposals.push({start,end:start+hit[0].length,text:hit[0],reason:'Mehrdeutiger Datumsbereich'});
      continue;
    }
    const base={language:'en' as const,style:'month-first' as const,monthAbbreviated:month.short,monthDot:word.endsWith('.')};
    proposals.push({...base,start,end:start+firstText.length,text:firstText,iso:firstIso,padDay:first.startsWith('0')});
    proposals.push({...base,start:start+hit[0].length-tail.length,end:start+hit[0].length,text:tail,iso:lastIso,padDay:last.startsWith('0')});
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
  if(template.style==='iso')body=iso.replace(/-/g,template.separator??'-');
  else if(template.style==='numeric'){
    const sep=template.separator??'.';
    // Outside the two-digit pivot window, expand to four digits so a later
    // parse cannot silently mistake 2050 for 1950 (or 1949 for 2049).
    const year=template.yearDigits===2&&y>=1950&&y<=2049?String(y%100).padStart(2,'0'):String(y);
    body=(template.numericOrder??(template.language==='en'?'MDY':'DMY'))==='MDY'&&sep!=='.'
      ?month+sep+day+sep+year:day+sep+month+sep+year;
  }else{
    let name=(template.monthAbbreviated?SHORT_MONTHS:MONTHS)[template.language][m-1];
    if(template.monthDot)name+='.';
    if(template.style==='month-first')body=name+' '+day+', '+y;
    else if(template.language==='es')body=day+' de '+name+' de '+y;
    else body=day+(template.frenchOrdinal&&d===1?'er':template.dayDot?'.':'')+' '+name+' '+y;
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
  source:string,shiftedIsos:readonly string[],offset:number,options:DateOptions={}
):DateRestoreResult{
  if((!shiftedIsos.length&&!options.restoreDerivedDates)||
    !Number.isSafeInteger(offset)||offset===0||Math.abs(offset)>3650)
    return {text:source,warnings:[],changed:0};
  const scan=scanDates(source,options);
  const warnings=scan.issues.map(item=>'Datum "'+item.text+'": '+item.reason+'.');
  let text='',pos=0,changed=0;
  for(const match of scan.matches){
    text+=source.slice(pos,match.start);
    const original=shiftIsoDay(match.iso,-offset);
    if(original){text+=formatLike(original,match);changed++;}
    else{
      text+=match.text;
      warnings.push('Datum "'+match.text+'" kann nicht zurückverschoben werden.');
    }
    pos=match.end;
  }
  return {text:text+source.slice(pos),warnings,changed};
}
