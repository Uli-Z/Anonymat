import {describe,expect,it} from 'vitest';
import {detectPII,scanDocument} from '../src/lib/detect';
import {scanPersonNames} from '../src/lib/person-names';
import {scanContextMarkers} from '../src/lib/context-markers';
import {scanCities} from '../src/lib/geography';
import {scanNumbers} from '../src/lib/numbers';
import {maskText,restoreText} from '../src/lib/replace';

describe('stability: clinical text without real personal data',()=>{
  it('does not turn conventional medical shorthand into person names or signatures',()=>{
    for(const word of ['MRT','CT','EKG','CRP','INR','TSH','NIV','Hb','eGFR','pH']){
      expect(scanPersonNames('Dr. '+word+'.'),word).toEqual([]);
      expect(scanContextMarkers('['+word+']'),word).toEqual([]);
      expect(scanContextMarkers(' /'+word),word).toEqual([]);
    }
    expect(scanPersonNames('Dr. Anna Müller').some(hit=>hit.text==='Anna Müller')).toBe(true);
  });
  it('protects explicitly labelled laboratory results and both blood pressure components',()=>{
    const source='Hb 8,2 g/dl; CRP: 120; Natrium 128; pH 7.45; RR 120/80 mmHg; Betrag 74 Euro.';
    expect(scanNumbers(source).map(hit=>hit.text)).toEqual(['74']);
    expect(detectPII(source,'auto',true,true).filter(hit=>hit.kind==='NUMBER').map(hit=>hit.text)).toEqual(['74']);
  });
  it('protects additional laboratory units, multilingual labels and unlabelled blood pressure',()=>{
    const source='CRP 423 mg/L; 150mg/l; 13,2 G/l; 220 G/L; 35 U/l; 45 µg/L; 120/80 mmHg; sodium 128; glycémie 120; creatinina 2,3; 74 Euro.';
    expect(scanNumbers(source).map(hit=>hit.text)).toEqual(['74']);
    expect(detectPII(source,'auto',true,true).filter(hit=>hit.kind==='NUMBER').map(hit=>hit.text)).toEqual(['74']);
    expect(scanNumbers('74 kg; 50 Euro; 13,5 mg; 37 Prozent.').map(hit=>hit.text)).toEqual(['74','50','13,5','37']);
  });
  it('recognizes a homonymous location after a hospital name prefix',()=>{
    for(const city of ['Bremen','Essen']){
      const source='Klinikum '+city+' Ost';
      const hits=scanCities(source,[city]);
      expect(hits).toEqual([{start:9,end:9+city.length,text:city}]);
    }
    const source='Klinikum Bremen Ost';
    expect(detectPII(source).some(hit=>hit.kind==='CITY' && hit.text==='Bremen')).toBe(true);
  });
  it('does not mistake substrings of ordinary compound words for streets or names',()=>{
    const source='Beatmungsentwöhnungsversuch und Bewegung. Atemweg und Zugangsweg.';
    expect(detectPII(source).filter(hit=>hit.confidence!=='review')).toEqual([]);
  });
  it('preserves explicit manual classification even for protected clinical shorthand',()=>{
    const source='CT';
    const hits=scanDocument(source,[{id:'m',origin:'manual',kind:'OTHER',text:'CT',start:0,end:2}]);
    const masked=maskText(source,hits);
    expect(masked.text).toBe('[OTHER_001]');
    expect(restoreText(masked.text,masked.mapping).text).toBe(source);
  });
  it('keeps real identifiers and clinical results independent',()=>{
    const source='Patienten-ID: AB123456; CRP 120; Hb 8,2 g/dl.';
    const hits=detectPII(source,'auto',true,true);
    expect(hits.some(hit=>hit.kind==='ID' && hit.text==='AB123456')).toBe(true);
    expect(hits.filter(hit=>hit.kind==='NUMBER')).toEqual([]);
  });
});
