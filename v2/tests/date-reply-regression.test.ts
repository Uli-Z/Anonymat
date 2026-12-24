import {expect,it} from 'vitest';
import {detectPII} from '../src/lib/detect';
import {maskText} from '../src/lib/replace';
import {restoreForReview} from '../src/lib/restore-for-review';

const dates=(text:string)=>detectPII(text,'locale',true,true).filter(hit=>hit.kind==='DATE').map(hit=>hit.text);

it('does not split an acronym into an academic title and hyphenated surname',()=>{
  const text='PDK-Anlage und PDK-Entfernung durch PD Dr. Müller';
  expect(detectPII(text).map(hit=>hit.text)).toEqual(['Müller']);
  expect(detectPII('PDMüller').map(hit=>hit.text)).toContain('Müller');
});

it('recognizes valid dd.mm at line starts and in German running text',()=>{
  expect(dates('10.12')).toEqual(['10.12']);
  expect(dates('Plan\r\n  29.02 Visite\n01.01 Kontrolle')).toEqual(['29.02','01.01']);
  expect(dates('Die Aufnahme erfolgte 10.12 und die Entlassung 15.12')).toEqual(['10.12','15.12']);
  expect(dates('31.04\n00.12\n10.13\n29.02.2025')).toEqual([]);
  expect(dates('Der Hb 10.12 und die Dosis 10.12 mg, Wert 10.12 mmol/l')).toEqual([]);
  expect(dates('The value was 10.12.')).toEqual([]);
  expect(detectPII('The value was 10.12 today','locale',true,true)).toContainEqual(expect.objectContaining({kind:'NUMBER',text:'10.12'}));
});

it('keeps dd.mm readable through a year boundary and restores new dates',()=>{
  const source='Die Aufnahme erfolgte 30.12';
  const result=maskText(source,detectPII(source,'locale',true,true),{},{dateShiftEnabled:true,offsetDays:5,numericOrder:'locale'});
  expect(result.text).toBe('Die Aufnahme erfolgte 04.01');
  const reply=restoreForReview('04.01\nDie Kontrolle erfolgt 06.01',[],[],result.partialDates,5,'locale');
  expect(reply.text).toBe('30.12\nDie Kontrolle erfolgt 01.01');
  expect(reply.changes.map(c=>c.status)).toEqual(['restored','derived']);
});

it('restores marked and unmarked follow-ups across leap day and languages',()=>{
  for(const [input,expected] of [['01.03.2024','28.02.2024'],['March 1, 2024','February 28, 2024'],['1 mars 2024','28 février 2024'],['1 de marzo de 2024','28 de febrero de 2024'],['1 марта 2024','28 февраля 2024']]){
    const result=restoreForReview(input+'; ['+input+']',[],['2024-02-29'],[],2,'locale',false);
    expect(result.text,input).toBe(expected+'; '+expected);
    expect(result.changes.map(c=>c.status)).toEqual(['derived','derived']);
  }
});

it('keeps distant independent dates while restoring nearby follow-ups',()=>{
  const result=restoreForReview('02.01.2026, 14.07.1789, [02.01.2029]',[],['2025-12-31'],[],2,'locale');
  expect(result.text).toBe('31.12.2025, 14.07.1789, 31.12.2028');
  expect(result.changes.map(c=>c.status)).toEqual(['derived','review','derived']);
});
