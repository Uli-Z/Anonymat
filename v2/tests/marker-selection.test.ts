import {describe,it,expect} from 'vitest';
import {chooseMarker,wrapMarker,MARKER_PAIRS,type MarkerStyle} from '../src/lib/date-markers';
import {maskText,presentMarkers} from '../src/lib/replace';
import {detectPII} from '../src/lib/detect';
import {restoreForReview} from '../src/lib/restore-for-review';
import {screenRestoration} from '../src/lib/restore-screen';
import {scanPartialDates,parsePartialDate,shiftMonthPeriod} from '../src/lib/partial-dates';
import {clipboardText,instructionModes} from '../src/lib/ai-instructions';
describe('marker selection and Spanish restoration',()=>{
  it('selects a delimiter absent from the source',()=>{
    expect(chooseMarker('plain','auto')).toBe('square');
    expect(chooseMarker('[note]','auto')).toBe('doubleCurly');
    expect(chooseMarker('[note] {{note}}','auto')).toBe('unicode');
  });
  it.each(Object.keys(MARKER_PAIRS) as MarkerStyle[])('round trips a known token and dates with %s',(style)=>{
    const source='Frau Müller; 10.12.2024; Anfang August.';
    const raw=maskText(source,detectPII(source),{},{dateShiftEnabled:true,offsetDays:42,markShiftedDates:true});
    const result=presentMarkers(raw,style,source);
    const restored=restoreForReview(result.text,result.mapping,result.dates.map(x=>x.shiftedIso),result.partialDates,42,'locale',true,style);
    expect(restored.text).toBe(source);
    expect(screenRestoration(restored.text,restored.restoredSpans,restored.issueSpans,'locale',{},[],source,style)).toEqual([]);
    const clipboard=clipboardText(result.text,true,instructionModes(result),style);
    expect(clipboard).toContain(wrapMarker('PERSON_001',style));
    expect(clipboard).toContain('BEGIN PSEUDONYMIZED TEXT');
    for(const span of result.replacementSpans)expect(result.text.slice(span.start,span.end)).toBe(span.text);
  });
  it('recognizes full Spanish temporal phrase with leading preposition',()=>{
    expect(scanPartialDates('[A principios de agosto]')[0]?.text).toBe('A principios de agosto');
    const entry=shiftMonthPeriod(parsePartialDate('Anfang August')!,30)!;
    const restored=restoreForReview('[A principios de septiembre]',[],[],[entry],30,'locale',true);
    expect(restored.text).toBe('A principios de agosto');
  });
  it('flags unknown month, Spanish name, and leftover markers even with categories disabled',()=>{
    const source='Frau Müller.';
    const reply='El Sr. Zorbelfix. [A principios de agosto] fue dado de alta; [unparsed].';
    const hits=screenRestoration(reply,[],[],'locale',{PERSON:false,DATE:false},[],source,'square');
    expect(hits.map(x=>x.text)).toEqual(expect.arrayContaining(['Zorbelfix','[A principios de agosto]','[unparsed]']));
  });
  it('does not warn about unchanged original bracket expressions',()=>{
    expect(screenRestoration('[note]',[],[],'locale',{},[],'[note]','square')).toEqual([]);
  });
  it('flags isolated Spanish month in sensitive review',()=>{
    expect(screenRestoration('Agosto',[],[],'locale',{},[],'Text','square').map(x=>x.text)).toEqual(['Agosto']);
  });
  it('does not restore a new unmarked date by guessing',()=>{
    const restored=restoreForReview('20.10.2025',[],['2025-10-18'],[],30,'locale',true,'none');
    expect(restored.text).toBe('20.10.2025');
    expect(restored.issueSpans).toHaveLength(1);
  });
  it('keeps literal brackets and original identifiers intact with bare mode',()=>{
    const source='[note] PERSON_001; Frau Müller.';
    const raw=maskText(source,detectPII(source),{},{dateShiftEnabled:true,offsetDays:42,markShiftedDates:true});
    const result=presentMarkers(raw,'none',source);
    expect(result.mapping.find(x=>x.original==='Müller')?.token).not.toBe('PERSON_001');
    expect(restoreForReview(result.text,result.mapping,[],[],42,'locale',true,'none').text).toBe(source);
  });
});
