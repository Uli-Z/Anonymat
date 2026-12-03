import {describe,expect,it} from 'vitest';
import {detectPII} from '../src/lib/detect';
import {parseDate,scanDates,formatLike,formatIsoDate,restoreShiftedDates} from '../src/lib/dates';
import {scanPartialDates,restoreShiftedPartialDates} from '../src/lib/partial-dates';
import {maskText,restoreText} from '../src/lib/replace';

describe('next release calendar regression cases',()=>{
  it('shifts and restores a Russian date with weekday and year suffix',()=>{
    const source='вторник, 10 марта 2026 г.';
    const date=parseDate(source);
    expect(date?.iso).toBe('2026-03-10');
    expect(date?.language).toBe('ru');
    expect(formatLike('2026-04-09',date!)).toBe('четверг, 9 апреля 2026 г.');
    const masked=maskText(source,detectPII(source),{}, {dateShiftEnabled:true,offsetDays:30});
    expect(masked.text).toBe('четверг, 9 апреля 2026 г.');
    expect(restoreShiftedDates(masked.text,masked.dates.map(x=>x.shiftedIso),30).text).toBe(source);
  });
  it('restores a translated Russian date and a newly derived one',()=>{
    const shifted=['2026-04-09'];
    expect(formatIsoDate(shifted[0],'ru')).toBe('9 апреля 2026');
    const reply='9 апреля 2026 года; 2 мая 2026 г.';
    const restored=restoreShiftedDates(reply,shifted,30);
    expect(restored.text).toBe('10 марта 2026 года; 2 апреля 2026 г.');
    expect(restored.warnings).toEqual([]);
  });
  it('supports yearless Russian day/month expressions',()=>{
    const source='10 марта';
    const masked=maskText(source,detectPII(source),{}, {dateShiftEnabled:true,offsetDays:30});
    expect(masked.text).toBe('9 апреля');
    expect(restoreShiftedPartialDates(masked.text,masked.partialDates).text).toBe(source);
  });
  it('shifts approximate month intervals without inventing an exact day',()=>{
    for(const source of ['Anfang Januar','Mitte März 2026','Ende Dezember','early January','début janvier','principios de enero','в начале января']){
      const findings=detectPII(source).filter(hit=>hit.kind==='DATE');
      expect(findings.map(hit=>hit.text),source).toEqual([source]);
      const masked=maskText(source,findings,{}, {dateShiftEnabled:true,offsetDays:30});
      expect(masked.text,source).not.toContain('[DATE');
      expect(masked.text,source).not.toBe(source);
      expect(masked.dates).toEqual([]);
      expect(masked.partialDates[0]?.period).toBeDefined();
      expect(restoreShiftedPartialDates(masked.text,masked.partialDates).text).toBe(source);
    }
    expect(scanPartialDates('Anfang der Behandlung')).toEqual([]);
  });
  it('does not parse clinical decimal or ratio values with sentence punctuation as partial dates',()=>{
    for(const source of ['pH 7.45.','Hb 10.03.','RR 110/65.','Natrium 12.03 mmol/l.']){
      expect(scanPartialDates(source),source).toEqual([]);
      expect(scanDates(source).matches,source).toEqual([]);
    }
    expect(scanPartialDates('Am 10.03.')).toHaveLength(1);
  });
  it('restores two-digit dates across the century pivot, and warns on collisions',()=>{
    const source='31.12.49';
    const masked=maskText(source,detectPII(source),{}, {dateShiftEnabled:true,offsetDays:1});
    expect(masked.text).toBe('01.01.50');
    expect(masked.dates[0]?.shiftedIso).toBe('2050-01-01');
    expect(restoreShiftedDates(masked.text,['2050-01-01'],1).text).toBe(source);
    const ambiguous=restoreShiftedDates(masked.text,['1950-01-01','2050-01-01'],1);
    expect(ambiguous.text).toBe(masked.text);
    expect(ambiguous.warnings).toHaveLength(1);
  });
  it('restores British and US numeric dates with explicitly selected ordering',()=>{
    for(const [reply,order,expected] of [
      ['09/04/2026','DMY','10/03/2026'],
      ['04/09/2026','MDY','03/10/2026']
    ] as const){
      expect(restoreShiftedDates(reply,['2026-04-09'],30,{numericOrder:order}).text).toBe(expected);
    }
  });
});
