/** Small, offline language heuristic. Only confident English enables US order.
 * Unknown, short, mixed or non-English text keeps European order.
 * Never infer language from interface settings or personal names.
 */
export type NumericDateOrder='auto'|'DMY'|'MDY'|'locale'|'locale-us';
export type FixedDateOrder='auto'|'DMY'|'MDY';
const signals={
  en:'the and was were has have had been being with from into after before during until since then patient transferred transfer admitted admission discharged discharge returned back hospital treatment scheduled appointment on of for his her their he she they is are will would this that which as by january february march may june july august september october november december',
  de:'kontrolle verlauf termin wiedervorstellung nächste geplant untersuchung eingriff befund entlassen verlegt aufgenommen datum der die das den dem des ein eine einer eines und wurde wurden erfolgte nach zurückverlegt verlegung patientin herrn herr frau im am vom zum mit seit bis dann wegen behandlung entlassung aufnahme ist sind war waren nicht für januar februar märz mai juni juli august september oktober november dezember',
  fr:'le la les un une des du de au aux et est était été a ont avec dans après avant depuis puis vers chez transféré transfert transférée hospitalisé hospitalisée retour retourné patient patiente monsieur madame pour son sa ses janvier février mars avril mai juin juillet août septembre octobre novembre décembre',
  es:'el la los las un una unos unas de del al y es fue fueron ha han con después antes desde hasta para por su sus traslado trasladado trasladada ingreso alta paciente hospital señor señora enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'
} as const;
type Language=keyof typeof signals;
const uniqueSignals=new Map<string,Language|null>();
for(const lang of Object.keys(signals) as Language[]){
  for(const word of new Set(signals[lang].split(' '))){
    uniqueSignals.set(word,uniqueSignals.has(word)?null:lang);
  }
}
export function dateContext(text:string){
  const scores={en:0,de:0,fr:0,es:0};
  let cyrillic=0;
  // Stream tokens and use a single lookup per word; avoid a temporary array
  // of all words and per-word object/array allocations on large documents.
  for(const match of text.toLowerCase().matchAll(/[\p{L}\p{M}]+/gu)){
    const word=match[0],language=uniqueSignals.get(word);
    if(language)scores[language]++;
    else if(/\p{Script=Cyrillic}/u.test(word))cyrillic++;
  }
  return {
    english:scores.en>=2 && scores.en>=Math.max(scores.de,scores.fr,scores.es,cyrillic)+2,
    german:scores.de>Math.max(scores.en,scores.fr,scores.es,cyrillic)
  };
}
export function isEnglishDateContext(text:string):boolean{
  return dateContext(text).english;
}
export function usesLocalePolicy(order:NumericDateOrder|undefined):boolean{
  return order==='locale'||order==='locale-us';
}
export function resolveNumericDateOrder(order:NumericDateOrder|undefined,text:string):FixedDateOrder{
  if(order==='locale')return 'DMY';
  if(order==='locale-us')return isEnglishDateContext(text)?'MDY':'DMY';
  return order??'auto';
}
