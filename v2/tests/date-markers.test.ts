import {describe,it,expect} from 'vitest';
import {detectPII} from '../src/lib/detect';
import {maskText} from '../src/lib/replace';
import {scanPartialDates} from '../src/lib/partial-dates';
import {restoreForReview} from '../src/lib/restore-for-review';
import {restoreShiftedDates} from '../src/lib/dates';
import {screenRestoration} from '../src/lib/restore-screen';

function mask(source:string,offset=42){
  return maskText(source,detectPII(source,'locale'),{},{
    dateShiftEnabled:true,offsetDays:offset,numericOrder:'locale',markShiftedDates:true
  });
}
describe('standalone month recognition and marked dates',()=>{
  it('recognizes August without a preposition, in a sentence and after temporal cues',()=>{
    for(const text of ['August','August wurde er zurückverlegt','seit August','bis August','ab August','im August.']){
      expect(scanPartialDates(text).map(x=>x.text),text).toEqual(['August']);
      const result=mask(text);
      expect(result.text,text).toContain('[September]');
      expect(result.text,text).not.toContain('August');
    }
    expect(scanPartialDates('Herr August antwortete.')).toEqual([]);
  });
  it('keeps approximations intact rather than double matching the month',()=>{
    const result=mask('Anfang August');
    expect(result.text).toBe('[Mitte September]');
    expect(result.replacementSpans).toEqual([{start:0,end:17,text:'[Mitte September]',mode:'shift-date'}]);
  });
  it('marks full and partial dates in the exported text and removes only successfully restored markers',()=>{
    const source='August; Anfang August; 10.12.2024; 10.03.';
    const result=mask(source);
    expect(result.text).toBe('[September]; [Mitte September]; [21.01.2025]; [21.04.]');
    const restored=restoreForReview(result.text,result.mapping,result.dates.map(x=>x.shiftedIso),result.partialDates,42,'locale');
    expect(restored.text).toBe(source);
    expect(restored.warnings).toEqual([]);
    expect(screenRestoration(restored.text,restored.restoredSpans,restored.issueSpans,'locale')).toEqual([]);
  });
  it('restores translated months and dates even if brackets are removed by AI',()=>{
    const result=mask('August; 10.12.2024');
    const restore=(text:string)=>restoreForReview(text,result.mapping,result.dates.map(x=>x.shiftedIso),result.partialDates,42,'locale').text;
    expect(restore('En [septembre], le [21/01/2025].')).toBe('En août, le 10/12/2024.');
    expect(restore('En septembre, le 21/01/2025.')).toBe('En août, le 10/12/2024.');
  });
  it('preserves unrelated brackets and ambiguous date markers',()=>{
    expect(restoreShiftedDates('[05/08/2025] [note]',['2025-08-05','2025-05-08'],30,{numericOrder:'locale'}).text).toBe('[05/08/2025] [note]');
  });
  it('protects an unchanged month period rather than leaking it',()=>{
    const result=mask('August',365);
    expect(result.text).toBe('[DATE_001]');
  });
});

describe('individual date restoration choices (#26)',()=>{
  it('keeps known and marked derived dates automatic, leaves independent dates unchanged, and allows opting out',()=>{
    const result=mask('10.12.2024');
    const reply='[21.01.2025]; [22.01.2025]; 15.06.2026';
    const restore=(disabled:string[]=[])=>restoreForReview(reply,result.mapping,result.dates.map(x=>x.shiftedIso),result.partialDates,42,'locale',true,'square',disabled);
    const initial=restore();
    expect(initial.text).toBe('10.12.2024; 11.12.2024; 15.06.2026');
    expect(initial.dateChoices).toHaveLength(2);
    const changed=restore([initial.dateChoices[1].key]);
    expect(changed.text).toBe('10.12.2024; [22.01.2025]; 15.06.2026');
    expect(changed.dateChoices.map(x=>x.enabled)).toEqual([true,false]);
    expect(restore().text).toBe(initial.text);
  });
});
