import {describe,expect,it} from 'vitest';
import {restoreForReview} from '../src/lib/restore-for-review';
import {screenRestoration} from '../src/lib/restore-screen';
import {detectPII} from '../src/lib/detect';
import {maskText} from '../src/lib/replace';

function review(source:string,reply:string){
  const masked=maskText(source,detectPII(source),{}, {dateShiftEnabled:true,offsetDays:30});
  const result=restoreForReview(reply,masked.mapping,masked.dates.map(x=>x.shiftedIso),masked.partialDates,30,'auto');
  const hits=screenRestoration(result.text,result.restoredSpans,result.issueSpans,'auto');
  for(const hit of hits)expect(result.text.slice(hit.start,hit.end)).toBe(hit.text);
  return {...result,hits};
}

describe('restored response screening',()=>{
  it('does not warn about successfully restored names or translated/derived dates',()=>{
    const result=review('Frau Müller am 10.03.2026.', 'Madame [PERSON_001], le 9 avril 2026; 2 mai 2026.');
    expect(result.text).toBe('Madame Müller, le 10 mars 2026; 2 avril 2026.');
    expect(result.hits).toEqual([]);
  });
  it('marks unknown and malformed tokens and new private information without changing it',()=>{
    const result=review('Frau Müller.', '[PERSON_001]; [PERSON_999]; [person 003]; anna@example.org');
    expect(result.text).toBe('Müller; [PERSON_999]; [person 003]; anna@example.org');
    expect(result.hits.map(hit=>hit.text)).toEqual(['[PERSON_999]','[person 003]','anna@example.org']);
  });
  it('does not treat omitted known tokens as unresolved spans',()=>{
    const result=review('Frau Müller.', 'Keine weiteren Angaben.');
    expect(result.missing).toEqual(['[PERSON_001]']);
    expect(result.hits).toEqual([]);
  });
  it('marks ambiguous dates and preserves their original position after restoring other text',()=>{
    const result=review('Frau Müller am 10.03.2026.', '[PERSON_001]: 04/09/2026');
    expect(result.text).toBe('Müller: 04/09/2026');
    expect(result.hits.map(hit=>hit.text)).toEqual(['04/09/2026']);
  });
  it('keeps new names visible and avoids highlighting restored split names',()=>{
    const result=restoreForReview('[FIRST_NAME_001] [LAST_NAME_001] und Frau Meier.',[
      {token:'[FIRST_NAME_001]',original:'Anna',kind:'FIRST_NAME'},
      {token:'[LAST_NAME_001]',original:'Müller',kind:'LAST_NAME'}
    ],[],[],30,'auto');
    expect(screenRestoration(result.text,result.restoredSpans,result.issueSpans,'auto').map(x=>x.text)).toEqual(['Meier']);
  });
  it('re-screens a changed pseudonym rather than guessing its original identity',()=>{
    const result=restoreForReview('Herr Schmidt, Herr Schneider.',[{token:'Schmidt',original:'Müller',kind:'PERSON'}],[],[],30,'auto');
    expect(result.text).toBe('Herr Müller, Herr Schneider.');
    expect(screenRestoration(result.text,result.restoredSpans,result.issueSpans,'auto').map(x=>x.text)).toEqual(['Schneider']);
  });
});
