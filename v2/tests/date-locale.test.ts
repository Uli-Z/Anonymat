import {describe,it,expect} from 'vitest';
import {isEnglishDateContext} from '../src/lib/date-locale';
import {scanDates,restoreShiftedDates,parseDate} from '../src/lib/dates';
import {scanPartialDates,restoreShiftedPartialDates} from '../src/lib/partial-dates';
import {detectPII} from '../src/lib/detect';
import {maskText} from '../src/lib/replace';
import {restoreForReview} from '../src/lib/restore-for-review';
import {screenRestoration} from '../src/lib/restore-screen';

describe('document-wide numeric date preference',()=>{
  const texts=[
    ['Die Verlegung erfolgte am 05/08/2025.','2025-08-05'],
    ['Le patient a été transféré le 05/08/2025.','2025-08-05'],
    ['El paciente fue trasladado el 05/08/2025.','2025-08-05'],
    ['Пациент был переведён 05/08/2025.','2025-08-05'],
    ['The patient was transferred on 05/08/2025.','2025-05-08'],
    ['05/08/2025','2025-08-05']
  ] as const;
  for(const [text,us] of texts)it('interprets '+text,()=>{
    expect(scanDates(text,{numericOrder:'locale'}).matches[0]?.iso).toBe('2025-08-05');
    expect(scanDates(text,{numericOrder:'locale-us'}).matches[0]?.iso).toBe(us);
  });
  it('does not use interface language or isolated names as English evidence',()=>{
    expect(isEnglishDateContext('John Smith 05/08/2025')).toBe(false);
    expect(isEnglishDateContext('The patient was transferred on 05/08/2025.')).toBe(true);
    expect(isEnglishDateContext('Die Verlegung von Herrn Miller erfolgte nach Bremen.')).toBe(false);
  });
  it('always preserves dot and ISO ordering and accepts only valid calendar interpretations',()=>{
    for(const text of ['The patient was admitted on 05.08.2025.','The patient was admitted on 2025-08-05.'])
      expect(scanDates(text,{numericOrder:'locale-us'}).matches[0]?.iso).toBe('2025-08-05');
    for(const text of ['23/08/2025','08/23/2025'])
      expect(parseDate(text,{numericOrder:'locale'})?.iso).toBe('2025-08-23');
    expect(scanDates('31/31/2025',{numericOrder:'locale'}).matches).toHaveLength(0);
  });
  it('uses the entire document rather than reparsing an isolated English date',()=>{
    const source='The patient was transferred on 05/08/2025.';
    const result=maskText(source,detectPII(source,'locale-us'),{}, {dateShiftEnabled:true,offsetDays:30,numericOrder:'locale-us'});
    expect(result.dates[0]?.shiftedIso).toBe('2025-06-07');
    expect(result.text).toContain('06/07/2025');
  });
  it('restores a French slash-date translation of the German transfer example',()=>{
    const source='die Verlegung von Herrn Müller erfolgte nach Bremen-Ost am 10.12.2024. Anfang August wurde er dann zurückverlegt';
    const masked=maskText(source,detectPII(source,'locale-us'),{}, {dateShiftEnabled:true,offsetDays:30,numericOrder:'locale-us'});
    expect(masked.dates[0]?.shiftedIso).toBe('2025-01-09');
    const result=restoreForReview('Le transfert de Monsieur [PERSON_001] a eu lieu le 09/01/2025, puis le 12/02/2025.',masked.mapping,masked.dates.map(x=>x.shiftedIso),masked.partialDates,30,'locale-us');
    expect(result.text).toContain('10/12/2024');
    expect(result.text).toContain('13/01/2025');
    expect(result.warnings).toEqual([]);
  });
  it('gives a uniquely matching ledger date precedence over the language preference',()=>{
    expect(restoreShiftedDates('The patient was admitted on 09/04/2026.',['2026-04-09'],30,{numericOrder:'locale-us'}).text).toContain('10/03/2026');
    expect(restoreShiftedDates('04/09/2026',['2026-04-09'],30,{numericOrder:'locale'}).text).toBe('03/10/2026');
  });
  it('warns and highlights a genuine ledger collision instead of guessing',()=>{
    const result=restoreForReview('05/08/2025',[],['2025-08-05','2025-05-08'],[],30,'locale');
    expect(result.text).toBe('05/08/2025');
    expect(result.warnings).toHaveLength(1);
    expect(screenRestoration(result.text,result.restoredSpans,result.issueSpans,'locale').map(x=>x.text)).toContain('05/08/2025');
  });
  it('uses the same preference for contextual yearless dates and restores known dates',()=>{
    expect(scanPartialDates('The appointment was on 05/08.',{numericOrder:'locale-us'})[0]?.month).toBe(5);
    expect(scanPartialDates('Le rendez-vous est le 05/08.',{numericOrder:'locale-us'})[0]?.month).toBe(8);
    const ledger=[{original:'10. März',shifted:'9. April',originalIso:'2000-03-10',shiftedIso:'2000-04-09'}];
    expect(restoreShiftedPartialDates('Le rendez-vous est le 04/09.',ledger,{numericOrder:'locale'}).text).toBe('Le rendez-vous est le 03/10.');
  });
  it('does not classify ordinary clinical ratios as yearless dates',()=>{
    expect(scanPartialDates('RR 110/65. Hb 10.03 mg/dl.',{numericOrder:'locale-us'})).toEqual([]);
  });
});
