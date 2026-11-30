import {describe,it,expect} from 'vitest';
import {detectPII} from '../src/lib/detect';
import {maskText,restoreText} from '../src/lib/replace';
import {parseDate,restoreShiftedDates,type NumericDateOrder} from '../src/lib/dates';
import {restoreShiftedPartialDates} from '../src/lib/partial-dates';

// Independent expected translations: do not use the production formatter to
// manufacture the response, otherwise parser/formatter bugs can cancel out.
const months=[
 ['Januar','January','janvier','enero'],
 ['Februar','February','février','febrero'],
 ['März','March','mars','marzo'],
 ['April','April','avril','abril'],
 ['Mai','May','mai','mayo'],
 ['Juni','June','juin','junio'],
 ['Juli','July','juillet','julio'],
 ['August','August','août','agosto'],
 ['September','September','septembre','septiembre'],
 ['Oktober','October','octobre','octubre'],
 ['November','November','novembre','noviembre'],
 ['Dezember','December','décembre','diciembre'],
];
function mask(source:string,offsetDays:number){
 return maskText(source,detectPII(source),{}, {dateShiftEnabled:true,offsetDays});
}
function back(reply:string,masked:ReturnType<typeof mask>,offset:number,numericOrder:NumericDateOrder='auto'){
 const shiftedFullDates=masked.dates.map(x=>x.shiftedIso);
 const partial=restoreShiftedPartialDates(reply,masked.partialDates,{offsetDays:offset,shiftedFullDates,numericOrder});
 const full=restoreShiftedDates(partial.text,shiftedFullDates,offset,{numericOrder,restoreDerivedDates:masked.partialDates.length>0});
 return {text:restoreText(full.text,masked.mapping).text,warnings:[...partial.warnings,...full.warnings],changed:partial.changed+full.changed};
}
describe('German source, independently translated dates, actual mask and restore pipeline',()=>{
 for(const [i,[de,en,fr,es]] of months.entries()){
  const source='10.'+String(i+1).padStart(2,'0')+'.2026';
  const variants=[
    ['de','11. '+de+' 2026','10. '+de+' 2026'],
    ['en','On '+en+' 11, 2026','On '+en+' 10, 2026'],
    ['fr','Le 11 '+fr+' 2026','Le 10 '+fr+' 2026'],
    ['es','El 11 de '+es+' de 2026','El 10 de '+es+' de 2026'],
  ];
  for(const [language,reply,expected] of variants){
   it(de+' → '+language,()=>{
    const masked=mask(source,1);
    expect(masked.text).toBe('11.'+String(i+1).padStart(2,'0')+'.2026');
    expect(masked.dates).toHaveLength(1);
    expect(masked.warnings).toEqual([]);
    expect(back(reply,masked,1)).toEqual({text:expected,warnings:[],changed:1});
   });
  }
 }
 const cases=[
  {id:'French ordinal',source:'02.03.2026',offset:30,shifted:'01.04.2026',reply:'Le 1er avril 2026.',expected:'Le 2 mars 2026.'},
  {id:'French ordinal with weekday',source:'31.03.2026',offset:1,shifted:'01.04.2026',reply:'mercredi 1er avril 2026',expected:'mardi 31 mars 2026'},
  {id:'French weekday and numeric DMY',source:'10.03.2026',offset:30,shifted:'09.04.2026',reply:'jeudi 09/04/2026',expected:'mardi 10/03/2026',order:'DMY'},
  {id:'English weekday and numeric MDY',source:'10.03.2026',offset:30,shifted:'09.04.2026',reply:'Thursday 04/09/2026',expected:'Tuesday 03/10/2026',order:'MDY'},
  {id:'English lower-case day-first',source:'10.03.2026',offset:30,shifted:'09.04.2026',reply:'9 april 2026',expected:'10 March 2026'},
  {id:'English ordinal day-first',source:'31.03.2026',offset:1,shifted:'01.04.2026',reply:'1st April 2026',expected:'31 March 2026'},
  {id:'French leap day and abbreviation',source:'29.02.2024',offset:1,shifted:'01.03.2024',reply:'1er mars 2024',expected:'29 février 2024'},
  {id:'French nonbreaking spaces',source:'10.03.2026',offset:30,shifted:'09.04.2026',reply:'9\u202favril\u00a02026',expected:'10 mars 2026'},
  {id:'French accent in decomposed Unicode',source:'01.08.2026',offset:1,shifted:'02.08.2026',reply:'2 aou\u0302t 2026',expected:'1 août 2026'},
  {id:'French abbreviated accented month',source:'01.01.2026',offset:31,shifted:'01.02.2026',reply:'1 févr. 2026',expected:'1 janv. 2026'},
  {id:'Negative offset across year',source:'01.01.2027',offset:-3,shifted:'29.12.2026',reply:'29 décembre 2026',expected:'1 janvier 2027'},
  {id:'Short year crosses 2049/2050 pivot',source:'31.12.49',offset:1,shifted:'01.01.2050',reply:'1er janvier 2050',expected:'31 décembre 2049'},
  {id:'Short year crosses 1950/1949 pivot',source:'01.01.50',offset:-1,shifted:'31.12.1949',reply:'31 décembre 1949',expected:'1 janvier 1950'},
  {id:'Spanish cross year',source:'31.12.2026',offset:3,shifted:'03.01.2027',reply:'3 de enero de 2027',expected:'31 de diciembre de 2026'},
 ] as const;
 for(const c of cases)it(c.id,()=>{
  const masked=mask(c.source,c.offset);
  expect(masked.text).toBe(c.shifted);
  expect(masked.dates).toHaveLength(1);
  expect(back(c.reply,masked,c.offset,'order' in c?c.order:'auto')).toEqual({text:c.expected,warnings:[],changed:1});
 });
 it('restores French interval endpoints and a newly derived date, preserving measurements',()=>{
  const masked=mask('10.03.2026 bis 15.03.2026; 20.03.2026',30);
  expect(masked.text).toBe('09.04.2026 bis 14.04.2026; 19.04.2026');
  expect(back('Du 9 avril 2026 au 14 avril 2026. Contrôle le 21 avril 2026. Hb 8,2 g/dl; TA 120/80.',masked,30)).toEqual({
    text:'Du 10 mars 2026 au 15 mars 2026. Contrôle le 22 mars 2026. Hb 8,2 g/dl; TA 120/80.',warnings:[],changed:3});
 });
 it('preserves ambiguous slash dates until explicit DMY or MDY is selected',()=>{
  const masked=mask('10.03.2026',30);
  const ambiguous=back('09/04/2026',masked,30);
  expect(ambiguous.text).toBe('09/04/2026');
  expect(ambiguous.changed).toBe(0);
  expect(ambiguous.warnings.join(' ')).toContain('Mehrdeutiges');
  expect(back('09/04/2026',masked,30,'DMY').text).toBe('10/03/2026');
  expect(back('04/09/2026',masked,30,'MDY').text).toBe('03/10/2026');
 });
 it('warns without changing contradictory weekday and invalid French dates',()=>{
  const masked=mask('10.03.2026',30);
  const reply='lundi 9 avril 2026; 31 février 2026; 2er avril 2026';
  const restored=back(reply,masked,30);
  expect(restored.text).toBe(reply);
  expect(restored.changed).toBe(0);
  expect(restored.warnings).toHaveLength(3);
 });
 it('never restores without a shifted-date ledger',()=>{
  const masked=mask('Texte sans date.',30);
  expect(back('Le 1er avril 2026.',masked,30)).toEqual({text:'Le 1er avril 2026.',warnings:[],changed:0});
 });
 it('restores yearless French ordinal and a complete date in one response',()=>{
  const masked=mask('02.03. und 02.03.2026',30);
  expect(masked.partialDates).toHaveLength(1);
  expect(masked.dates).toHaveLength(1);
  expect(back('Le 1er avril; puis le 1er avril 2026.',masked,30)).toEqual({text:'Le 2 mars; puis le 2 mars 2026.',warnings:[],changed:2});
 });
 it('refuses conflicting yearless ledger mappings rather than selecting one',()=>{
  const ledger=[
   {original:'29.02.',shifted:'01.03.',originalIso:'2024-02-29',shiftedIso:'2024-03-01'},
   {original:'28.02.',shifted:'01.03.',originalIso:'2025-02-28',shiftedIso:'2025-03-01'}
  ];
  const result=restoreShiftedPartialDates('1er mars',ledger,{offsetDays:1});
  expect(result.text).toBe('1er mars');
  expect(result.changed).toBe(0);
  expect(result.warnings).toHaveLength(1);
 });
 it('parses French dates with a correct calendar weekday',()=>{
  expect(parseDate('mercredi 1er avril 2026')?.iso).toBe('2026-04-01');
  expect(parseDate('lundi 1er avril 2026')).toBeNull();
 });
});
