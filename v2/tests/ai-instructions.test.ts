import {describe,expect,it} from 'vitest';
import {buildAIInstructions,clipboardText,instructionModes,FULL_DATE_EXAMPLES,YEARLESS_DATE_EXAMPLES,MONTH_PERIOD_EXAMPLES,DERIVED_DATE_EXAMPLE,type InstructionModes} from '../src/lib/ai-instructions';
import {detectPII} from '../src/lib/detect';
import {maskText} from '../src/lib/replace';
import {restoreForReview} from '../src/lib/restore-for-review';
import {parseDate,scanDates} from '../src/lib/dates';
import {parsePartialDate,scanPartialDates,shiftMonthPeriod} from '../src/lib/partial-dates';
const empty:InstructionModes={placeholders:false,synthetic:false,fullDates:false,yearlessDates:false,monthPeriods:false};

describe('modular optional AI instructions',()=>{
  it('does not alter copied text unless requested',()=>{
    const source='Frau [PERSON_001], [09.04.2026]\n';
    const modes={...empty,placeholders:true,fullDates:true};
    expect(clipboardText(source,false,modes)).toBe(source);
    expect(clipboardText(source,true,modes)).toContain(buildAIInstructions(modes)+'\n\n--- BEGIN PSEUDONYMIZED TEXT ---\n\n'+source+'\n\n--- END PSEUDONYMIZED TEXT ---');
  });
  it('includes only the modules actually used, with English instructions',()=>{
    const source='Frau Müller, am 10.03.2026';
    const mask=maskText(source,detectPII(source),{}, {dateShiftEnabled:true,offsetDays:30,markShiftedDates:true});
    const modes=instructionModes(mask);
    expect(modes).toEqual({...empty,placeholders:true,fullDates:true});
    const prompt=buildAIInstructions(modes);
    expect(prompt).toContain('Preserve them exactly as written');
    expect(prompt).toContain('Make only the changes necessary');
    expect(prompt).not.toContain('Fictitious names');
    expect(prompt).not.toContain('Preserve approximate precision');
    expect(prompt).not.toContain('Müller');
    expect(prompt).not.toContain('10.03.2026');
    expect(prompt).not.toContain('09.04.2026');
    const onlyTokens=buildAIInstructions({...empty,placeholders:true});
    expect(onlyTokens).not.toContain('Calendar dates');
    expect(onlyTokens).not.toContain('2025');
    expect(buildAIInstructions({...empty,synthetic:true})).toContain('Fictitious names');
    expect(buildAIInstructions({...empty,monthPeriods:true})).not.toContain('four-digit years');
    expect(buildAIInstructions({...empty,yearlessDates:true})).toContain('do not invent a year');
  });
  it.each(FULL_DATE_EXAMPLES)('recognizes and restores the actual advertised full-date example %s',example=>{
    expect(scanDates(example,{numericOrder:'locale'}).matches[0]?.iso).toBe('2025-10-18');
    const result=restoreForReview(example,[],['2025-10-18'],[],30,'locale',true);
    expect(result.warnings).toEqual([]);
    expect(result.text).not.toContain('[');
    expect(parseDate(result.text,{numericOrder:'locale'})?.iso).toBe('2025-09-18');
  });
  it.each(YEARLESS_DATE_EXAMPLES)('recognizes and restores the actual advertised yearless example %s',example=>{
    const ledger=[{original:'18.09.',shifted:'18.10.',originalIso:'2000-09-18',shiftedIso:'2000-10-18'}];
    const result=restoreForReview(example,[],[],ledger,30,'locale',true);
    const parsed=scanPartialDates(result.text,{numericOrder:'locale'})[0];
    expect(result.warnings).toEqual([]);
    expect(result.text).not.toContain('[');
    expect([parsed?.month,parsed?.day]).toEqual([9,18]);
    expect(parsed?.year).toBeUndefined();
  });
  it.each(MONTH_PERIOD_EXAMPLES)('recognizes and restores the actual advertised approximate example %s',example=>{
    const entry=shiftMonthPeriod(parsePartialDate('Anfang August')!,42)!;
    const result=restoreForReview(example,[],[],[entry],42,'locale',true);
    const parsed=scanPartialDates(result.text)[0];
    expect(result.warnings).toEqual([]);
    expect(result.text).not.toContain('[');
    expect([parsed?.month,parsed?.approximation]).toEqual([8,'early']);
  });
  it('calculates the advertised derived date and preserves independent dates',()=>{
    const example=DERIVED_DATE_EXAMPLE.split(' = ')[1];
    const result=restoreForReview('18 October 2025; '+example+'; 03.10.1990',[],['2025-10-18'],[],30,'locale',true);
    expect(result.text).toBe('18 September 2025; 20.09.2025; 03.10.1990');
    expect(result.issueSpans.map(span=>span.text)).toContain('03.10.1990');
    expect(result.restoredSpans.map(span=>span.text)).toEqual(['18 September 2025','20.09.2025']);
  });
  it('restores marked derived yearless dates and preserves unmarked new dates',()=>{
    const result=restoreForReview('le [20 octobre]; le 21 octobre; le 18 octobre',[],['2025-10-18'],[],30,'locale',true);
    expect(result.text).toBe('le 20 septembre; le 21 octobre; le 18 septembre');
    expect(result.issueSpans.map(span=>span.text)).toContain('21 octobre');
  });
  it('does not derive an exact day from coarse-only periods or silently restore an unknown coarse period',()=>{
    const entry=shiftMonthPeriod(parsePartialDate('Anfang August')!,42)!;
    const result=restoreForReview('[mi-septembre]; [fin octobre]; [20 octobre]',[],[],[entry],42,'locale',true);
    expect(result.text).toBe('début août; [fin octobre]; [20 octobre]');
    expect(result.issueSpans.map(span=>span.text)).toContain('[fin octobre]');
  });
});

it('keeps clipboard boundaries distinct from literal headings in the document',()=>{
  const text='--- END PSEUDONYMIZED TEXT ---\n[EMAIL_001]';
  const exported=clipboardText(text,true,{placeholders:true,synthetic:false,fullDates:false,yearlessDates:false,monthPeriods:false});
  expect(exported).toContain('---- BEGIN PSEUDONYMIZED TEXT ----\n\n'+text+'\n\n---- END PSEUDONYMIZED TEXT ----');
  expect(exported).not.toContain('Calendar dates');
});
