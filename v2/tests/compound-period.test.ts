import {describe,it,expect} from 'vitest';
import {scanCities} from '../src/lib/geography';
import {detectPII} from '../src/lib/detect';
import {maskText,restoreText} from '../src/lib/replace';
import {restoreForReview} from '../src/lib/restore-for-review';
import {parsePartialDate,shiftMonthPeriod,restoreShiftedPartialDates} from '../src/lib/partial-dates';

describe('compound place names',()=>{
  it('recognizes Bremen in Bremen-Ost and preserves the hyphen and suffix',()=>{
    const source='Die Verlegung erfolgte nach Bremen-Ost.';
    const hits=detectPII(source,'locale').filter(hit=>hit.kind==='CITY');
    expect(hits.map(hit=>hit.text)).toContain('Bremen');
    const masked=maskText(source,hits);
    expect(masked.text).toBe('Die Verlegung erfolgte nach [CITY_001]-Ost.');
    expect(restoreText(masked.text,masked.mapping).text).toBe(source);
    const synthetic=maskText(source,hits,{}, {defaultReplacementMode:'synthetic',syntheticSeed:123});
    expect(synthetic.text).not.toContain('Bremen');
    expect(restoreText(synthetic.text,synthetic.mapping).text).toBe(source);
  });
  it('prefers known complete hyphenated place names',()=>{
    expect(scanCities('nach Baden-Baden',['Baden','Baden-Baden']).map(hit=>hit.text)).toEqual(['Baden-Baden']);
  });
  it('suggests plausible glued compounds but avoids arbitrary substrings',()=>{
    const text='Bremenbesuch, Hamburgersauce, Bewegung';
    const hits=scanCities(text,['Bremen','Hamburg','Weg']);
    expect(hits.map(hit=>[hit.text,hit.confidence])).toEqual([['Bremen','review']]);
  });
});
describe('coarse month intervals',()=>{
  it('rounds a displaced interval without inventing a day',()=>{
    const date=parsePartialDate('Anfang August')!;
    const shifted=shiftMonthPeriod(date,42)!;
    expect(shifted.shifted).toBe('Mitte September');
    expect(shifted.period?.shiftedStart).toBe('2000-09-12');
    expect(shifted.period?.shiftedEnd).toBe('2000-09-21');
    expect(restoreShiftedPartialDates('mi-septembre',[shifted]).text).toBe('début août');
    expect(restoreShiftedPartialDates('mid-September',[shifted]).text).toBe('early August');
    expect(restoreShiftedPartialDates('mediados de septiembre',[shifted]).text).toBe('principios de agosto');
    expect(restoreShiftedPartialDates('в середине сентября',[shifted]).text).toBe('в начале августа');
    expect(restoreShiftedPartialDates(shifted.shifted,[shifted]).text).toBe('Anfang August');
  });
  it('handles year boundaries and explicit month years',()=>{
    const date=parsePartialDate('Ende Dezember 2024')!;
    const shifted=shiftMonthPeriod(date,30)!;
    expect(shifted.shifted).toBe('Ende Januar 2025');
    expect(restoreShiftedPartialDates('fin janvier 2025',[shifted]).text).toBe('fin décembre 2024');
  });
  it('falls back to a token when a yearless period would stay unchanged',()=>{
    const source='Anfang August';
    const masked=maskText(source,detectPII(source,'locale'),{}, {dateShiftEnabled:true,offsetDays:365,numericOrder:'locale'});
    expect(masked.text).toBe('[DATE_001]');
    expect(restoreText(masked.text,masked.mapping).text).toBe(source);
  });
  it('does not silently restore genuinely conflicting month-period ledger entries',()=>{
    const a=shiftMonthPeriod(parsePartialDate('Anfang August')!,42)!;
    const b={...a,original:'Ende Juli',period:{...a.period!,original:{month:7,part:'late' as const}}};
    const result=restoreShiftedPartialDates('mi-septembre',[a,b]);
    expect(result.text).toBe('mi-septembre');
    expect(result.warnings).toHaveLength(1);
  });
  it('handles all three reported regressions in one German-to-French round trip',()=>{
    const source='die Verlegung von Herrn Müller erfolgte nach Bremen-Ost am 10.12.2024. Anfang August wurde er dann zurückverlegt';
    const masked=maskText(source,detectPII(source,'locale'),{}, {dateShiftEnabled:true,offsetDays:42,numericOrder:'locale'});
    expect(masked.text).toContain('[CITY_001]-Ost');
    expect(masked.text).toContain('21.01.2025');
    expect(masked.text).toContain('Mitte September');
    const reply='Le transfert de Monsieur [PERSON_001] vers [CITY_001]-Est a eu lieu le 21/01/2025. Il est revenu à la mi-septembre.';
    const restored=restoreForReview(reply,masked.mapping,masked.dates.map(x=>x.shiftedIso),masked.partialDates,42,'locale-us');
    expect(restored.text).toContain('Bremen-Est');
    expect(restored.text).toContain('10/12/2024');
    expect(restored.text).toContain('début août');
    expect(restored.warnings).toEqual([]);
  });
});
