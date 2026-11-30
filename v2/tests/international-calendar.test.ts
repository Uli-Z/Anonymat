import {describe,it,expect} from 'vitest';
import {detectPII} from '../src/lib/detect';
import {maskText,restoreText} from '../src/lib/replace';
import {scanDates,restoreShiftedDates,type NumericDateOrder} from '../src/lib/dates';
import {scanPartialDates,restoreShiftedPartialDates} from '../src/lib/partial-dates';

function mask(source:string,offsetDays=30){
 return maskText(source,detectPII(source),{}, {dateShiftEnabled:true,offsetDays});
}
function back(text:string,masked:ReturnType<typeof mask>,offset=30,numericOrder:NumericDateOrder='auto'){
 const shiftedFullDates=masked.dates.map(x=>x.shiftedIso);
 const partial=restoreShiftedPartialDates(text,masked.partialDates,{offsetDays:offset,shiftedFullDates,numericOrder});
 const full=restoreShiftedDates(partial.text,shiftedFullDates,offset,{numericOrder,restoreDerivedDates:masked.partialDates.length>0});
 return {text:restoreText(full.text,masked.mapping).text,warnings:[...partial.warnings,...full.warnings],changed:partial.changed+full.changed};
}
const english=['January','February','March','April','May','June','July','August','September','October','November','December'];
const russian=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
describe('Independent UK, US and Russian month matrix',()=>{
 for(let i=0;i<12;i++){
  const m=String(i+1).padStart(2,'0'),source='19.'+m+'.2026';
  const cases=[
   ['UK text','20 '+english[i]+' 2026','19 '+english[i]+' 2026'],
   ['UK numeric','20/'+m+'/2026','19/'+m+'/2026'],
   ['US text',english[i]+' 20, 2026',english[i]+' 19, 2026'],
   ['US numeric',m+'/20/2026',m+'/19/2026'],
   ['Russian text','20 '+russian[i]+' 2026 г.','19 '+russian[i]+' 2026 г.'],
   ['Russian numeric','20.'+m+'.2026 г.','19.'+m+'.2026 г.']
  ];
  for(const [name,reply,expected] of cases)it(name+' month '+m,()=>{
   const masked=mask(source,1);
   expect(masked.text).toBe('20.'+m+'.2026');
   expect(back(reply,masked,1)).toEqual({text:expected,warnings:[],changed:1});
  });
 }
});
describe('International full dates, ranges and safety',()=>{
 const full=[
  ['ISO timestamp','2026-04-09T12:30:00Z','2026-03-10T12:30:00Z'],
  ['year-first slash','2026/04/09','2026/03/10'],
  ['British ordinal','9th of April 2026','10 March 2026'],
  ['Russian inflected ordinal','9-го апреля 2026 года','10 марта 2026 года'],
  ['Russian abbreviated','9 апр. 2026 г.','10 мар. 2026 г.'],
  ['Russian weekday','четверг, 9 апреля 2026','вторник, 10 марта 2026'],
  ['Russian weekday numeric','четверг, 09.04.2026','вторник, 10.03.2026'],
  ['Russian attached year abbreviation','09.04.2026г.','10.03.2026г.'],
  ['UK weekday disambiguation','Thursday 09/04/2026','Tuesday 10/03/2026'],
  ['US weekday disambiguation','Thursday 04/09/2026','Tuesday 03/10/2026'],
  ['numbered list','1. 09.04.2026','1. 10.03.2026']
 ];
 for(const [name,reply,expected] of full)it(name,()=>{
  expect(back(reply,mask('10.03.2026'))).toEqual({text:expected,warnings:[],changed:1});
 });
 const ranges=[
  ['French','du 4 au 9 avril 2026','du 28 mars 2026 au 2 avril 2026'],
  ['Spanish','del 4 al 9 de abril de 2026','del 28 de marzo de 2026 al 2 de abril de 2026'],
  ['British','4–9 April 2026','28 March 2026–2 April 2026'],
  ['American','April 4–9, 2026','March 28, 2026–April 2, 2026'],
  ['German','4.–9. April 2026','28. März 2026–2. April 2026'],
  ['Russian','с 4 по 9 апреля 2026 г.','с 28 марта 2026 по 2 апреля 2026 г.']
 ];
 for(const [name,reply,expected] of ranges)it(name+' compact range crosses month on restoration',()=>{
  const masked=mask('28.03.2026 bis 02.04.2026',7);
  expect(masked.text).toBe('04.04.2026 bis 09.04.2026');
  expect(back(reply,masked,7)).toEqual({text:expected,warnings:[],changed:2});
 });
 it('recognizes two independent endpoints in a compact original',()=>{
  const source='du 9 au 14 avril 2026';
  const masked=mask(source);
  expect(masked.dates).toHaveLength(2);
  expect(masked.text).toBe('du 9 mai 2026 au 14 mai 2026');
  expect(back(masked.text,masked).text).toBe('du 9 avril 2026 au 14 avril 2026');
 });
 it('preserves invalid or backwards compact ranges and warns',()=>{
  const reply='du 28 au 3 avril 2026';
  const restored=back(reply,mask('10.03.2026'));
  expect(restored.text).toBe(reply);
  expect(restored.changed).toBe(0);
  expect(restored.warnings.join(' ')).toContain('Mehrdeutiger Datumsbereich');
 });
 for(const [reply,expected] of [
  ['du 9 au 14 avril','du 10 mars au 15 mars'],
  ['9–14 April','10 March–15 March'],
  ['April 9–14','March 10–March 15'],
  ['del 9 al 14 de abril','del 10 de marzo al 15 de marzo'],
  ['с 9 по 14 апреля','с 10 марта по 15 марта']
 ])it('yearless range '+reply,()=>{
  expect(back(reply,mask('10.03.2026'))).toEqual({text:expected,warnings:[],changed:2});
 });
 it('preserves ambiguous US/UK numeric order unless chosen or uniquely validated',()=>{
  const masked=mask('10.03.2026');
  for(const value of ['09/04/2026','04/09/2026','09-04-26','09/09/2026']){
   const restored=back(value,masked);
   expect(restored.text).toBe(value);
   expect(restored.changed).toBe(0);
   expect(restored.warnings).not.toHaveLength(0);
  }
  expect(back('09/04/2026',masked,30,'DMY').text).toBe('10/03/2026');
  expect(back('04/09/2026',masked,30,'MDY').text).toBe('03/10/2026');
 });
 it('leaves wrong Russian weekdays unchanged with a warning',()=>{
  const text='понедельник, 9 апреля 2026';
  const restored=back(text,mask('10.03.2026'));
  expect(restored.text).toBe(text);
  expect(restored.warnings).toHaveLength(1);
 });
 it('handles Russian partial day and month across February',()=>{
  expect(back('9 апреля',mask('10. März'))).toEqual({text:'10 марта',warnings:[],changed:1});
  const masked=mask('29.02.2024',1);
  expect(back('1 марта 2024 года',masked,1).text).toBe('29 февраля 2024 года');
 });
});
describe('Non-calendar numeric expressions must not become dates',()=>{
 const values=[
  'Hb 10.03 mg/dl','INR 2.03.','pH 7.45','TA 12/8','RR 120/80','BP 120/80',
  'Dose 12.03.25 mg','Dosis 12.03.25 mg','доза 12.03.25 мг',
  'Poids 12.03 kg','Peso 12.03 kg','вес 12.03 кг','Цена 12.03 ₽',
  '12.3456','12.03','10/03','12.03 mg','12.03. mg',
  'Version 1.02.03','v1.02.03','version 10.12.24','версия 10.12.24',
  'IP 10.12.24.56','10.12.24.56','192.168.10.12','ID 12/03/2026','ref: 12.03.2026',
  '1.234.567,89 €','12.2026 €','ratio 12/2026','12/2026 patients',
  'In 2026 patients','En 2026 pacientes','в 2026 пациентов','le 12 patients',
  'May 5 mg','may 5 patients participate?','5 may cause symptoms','Mar 10 mg',
  '12:03:25','15:30','3–5 mg','1. 2. 3.','1/2 tablet','SSW 12/3',
  'yesterday; tomorrow; 3 days ago; in 2 weeks','gestern; vor 3 Tagen; in 2 Wochen',
  'hier; il y a 3 jours; dans 2 semaines','ayer; hace 3 días; dentro de 2 semanas',
  'вчера; 3 дня назад; через 2 недели','2026','20260310','12.03.2026ABC'
 ];
 for(const value of values)it(value,()=>{
  expect(scanDates(value).matches).toEqual([]);
  expect(scanPartialDates(value)).toEqual([]);
  expect(detectPII(value,'auto',true,true).filter(x=>x.kind==='DATE')).toEqual([]);
  expect(back(value,mask('10.03.2026'))).toEqual({text:value,warnings:[],changed:0});
 });
 it('keeps mixed measurements while restoring genuine dates in a medical paragraph',()=>{
  const reply='Le 9 avril 2026 : Hb 10.03 g/dl, TA 120/80, dose 12.03 mg, pH 7.45.';
  expect(back(reply,mask('10.03.2026'))).toEqual({
   text:'Le 10 mars 2026 : Hb 10.03 g/dl, TA 120/80, dose 12.03 mg, pH 7.45.',warnings:[],changed:1});
 });
});


describe('Calendar periods without a specific day',()=>{
 for(const period of ['KW 13/2026','Kalenderwoche 13 im Jahr 2026','week 13 of 2026','semaine 13 de 2026','semana 13 de 2026','13-я неделя 2026','Q1 2026','1. Quartal 2026','1st quarter of 2026','1er trimestre 2026','1-й квартал 2026']){
  it(period+' is protected but not shifted as a day',()=>{
   const dates=scanPartialDates(period);
   expect(dates.map(x=>[x.text,x.precision])).toEqual([[period,'period']]);
   const masked=mask(period);
   expect(masked.text).toBe('[DATE_001]');
   expect(masked.dates).toEqual([]);
   expect(masked.partialDates).toEqual([]);
   expect(restoreText(masked.text,masked.mapping).text).toBe(period);
  });
 }
 for(const source of ['10 March 2026','March 10, 2026','10 mars 2026','10 de marzo de 2026','10 марта 2026']){
  it(source+' can originate in a non-German document',()=>{
   const masked=mask(source);
   expect(masked.dates).toHaveLength(1);
   expect(masked.dates[0].shiftedIso).toBe('2026-04-09');
   expect(back('9 avril 2026',masked)).toEqual({text:'10 mars 2026',warnings:[],changed:1});
  });
 }
 for(const value of ['The result is 12.03.','Der Wert beträgt 12.03.','Le résultat : 12.03.','Результат: 12.03.']){
  it('decimal with final punctuation: '+value,()=>{
   expect(scanPartialDates(value)).toEqual([]);
   expect(back(value,mask('10.03.2026'))).toEqual({text:value,warnings:[],changed:0});
  });
 }
});
