import {describe,expect,it} from 'vitest';
import {detectPII} from '../src/lib/detect';
import type {Finding} from '../src/lib/detect-types';
import {maskText,presentMarkers,restoreText} from '../src/lib/replace';
import {restoreForReview} from '../src/lib/restore-for-review';
import {changeKey,mergeReviewChanges,remapCorrections,reviewParts} from '../src/lib/restoration-review';
import {screenRestoration} from '../src/lib/restore-screen';
import {reviewDocument} from '../src/lib/session';

describe('synthetic release regression corpus',()=>{
  it.each(['Anna von Falkenstein Müller','Anne-Marie van der Rossum','Luisa de la Vega Montoya'])(
    'keeps no identifying component of %s in the exported text',original=>{
      const hit:Finding={id:'name',kind:'PERSON',origin:'manual',start:0,end:original.length,text:original};
      const source='Frau '+original+' antwortete.';
      const marked=maskText(source,[{...hit,start:5,end:5+original.length}],{}, {defaultReplacementMode:'synthetic',syntheticSeed:42});
      expect(marked.mapping).toHaveLength(1);
      const {token}=marked.mapping[0];
      const privateParts=original.split(/[ -]+/u).filter(part=>!['von','van','der','de','la'].includes(part));
      for(const part of privateParts)expect(token.toLocaleLowerCase()).not.toContain(part.toLocaleLowerCase());
      expect(restoreText(marked.text,marked.mapping).text).toBe(source);
    }
  );

  it('finds Unicode and common name spelling variants anchored by an explicit name',()=>{
    const source='Frau Müller antwortete. Dieselbe Mueller schrieb. Danach meldete sich Mu\u0308ller.';
    const hits=detectPII(source).filter(hit=>hit.confidence!=='review');
    expect(hits.map(hit=>hit.text)).toEqual(['Müller','Mueller','Mu\u0308ller']);
  });

  it('keeps only the uncovered part of a structured finding visible for review',()=>{
    const source='anna@example.org und anna@example.net';
    const manual:Finding={id:'explicit',kind:'FIRST_NAME',origin:'manual',start:0,end:4,text:'anna'};
    const result=reviewDocument(source,[manual],[],[]);
    expect(result.active.map(hit=>hit.text)).toEqual(['anna','anna']);
    expect(result.pending.map(hit=>hit.text)).toEqual(['@example.org','@example.net']);
    const ignored=reviewDocument(source,[manual],[],['anna@example.org']);
    expect(ignored.pending.map(hit=>hit.text)).toEqual(['@example.net']);
    expect(restoreText(maskText(source,result.active).text,maskText(source,result.active).mapping).text).toBe(source);
  });

  it('protects clinical context while still detecting actual homonyms and preserving manual overrides',()=>{
    const clinical='Morbus Parkinson, Glasgow Coma Scale, Berlin-Definition, Wells-Score, Child-Pugh, Ringer-Laktat, Mayo-Score. CT, MRT, ZVK. CRP: 12 → 34; Dosis 0,5mg; 15 µg/kg/min; RR 120/80mmHg.';
    const source=clinical+' Frau Wells aus Essen.';
    const report=reviewDocument(source,[],[],[],'locale',true,[],{NUMBER:true});
    expect(report.active.filter(hit=>hit.start<clinical.length)).toEqual([]);
    expect(report.active.filter(hit=>hit.start>=clinical.length).map(hit=>hit.text)).toEqual(['Wells','Essen']);
    const start=source.indexOf('Parkinson');
    const manual:Finding={id:'p',text:'Parkinson',start,end:start+9,kind:'OTHER',origin:'manual'};
    expect(reviewDocument(source,[manual],[],[]).active).toContainEqual(manual);
  });

  it('keeps exact aliases distinct, derives unambiguous forms and exposes collisions',()=>{
    const result=restoreForReview("SCHMIDT; Schmidts; Schmidt’s; Berlin-Definition; nach Berlin; Muller; KLEIN; Klein",[
      {kind:'LAST_NAME',token:'Schmidt',original:'Weber'},
      {kind:'CITY',token:'Berlin',original:'Bremen'},
      {kind:'LAST_NAME',token:'Müller',original:'Yildiz'},
      {kind:'LAST_NAME',token:'Klein',original:'Meier'},
      {kind:'LAST_NAME',token:'klein',original:'Lorenz'}
    ],[],[],30,'locale',true);
    expect(result.text).toBe('Weber; Webers; Weber’s; Berlin-Definition; nach Bremen; Muller; KLEIN; Meier');
    expect(result.changes.map(change=>change.status)).toEqual(['derived','derived','derived','review','restored','review','review','restored']);
  });

  it.each([
    ['locale','[01.03.2024]','29.02.2024','[02.03.2024]','01.03.2024','14.07.1789'],
    ['locale','[1 March 2024]','29 February 2024','[2 March 2024]','1 March 2024','14 July 1789'],
    ['locale-us','[March 1, 2024]','February 29, 2024','[March 2, 2024]','March 1, 2024','July 14, 1789'],
    ['locale','[1 mars 2024]','29 février 2024','[2 mars 2024]','1 mars 2024','14 juillet 1789'],
    ['locale','[1 de marzo de 2024]','29 de febrero de 2024','[2 de marzo de 2024]','1 de marzo de 2024','14 de julio de 1789'],
    ['locale','[1 марта 2024]','29 февраля 2024','[2 марта 2024]','1 марта 2024','14 июля 1789']
  ] as const)('handles %s with known, derived and independent dates (%s)',(order,known,original,derived,reversed,independent)=>{
    const ledger=['2024-03-01'];
    const reply=known+'; '+known.slice(1,-1)+'; '+derived+'; '+independent;
    const result=restoreForReview(reply,[],ledger,[],1,order,true);
    expect(result.text).toBe([original,original,reversed,independent].join('; '));
    expect(result.changes.map(change=>change.status)).toEqual(['restored','restored','derived','review']);
    expect(restoreForReview(derived,[],ledger,[],1,order,true,'square',derived).text).toBe(derived);
    expect(restoreForReview(derived.slice(1,-1),[],ledger,[],1,order,true,'none').text).toBe(derived.slice(1,-1));
  });

  it('keeps omitted fields silent and tracks corrections per occurrence in a long, freely edited answer',()=>{
    const source='Frau Müller, Kontakt anna@example.org.';
    const outgoing=presentMarkers(maskText(source,detectPII(source)),'unicode',source);
    expect(outgoing.text).not.toContain('Müller');
    expect(outgoing.text).not.toContain('anna@example.org');
    const reply='🩺 Befund.\n'.repeat(250)+'⟦PERSON_001⟧ und ⟦PERSON_001⟧; ⟦EMAIL_999⟧';
    const restored=restoreForReview(reply,outgoing.mapping,[],[],30,'locale',true,'unicode',source);
    const issues=screenRestoration(restored.text,restored.restoredSpans,restored.issueSpans,'locale',{},[],source,'unicode');
    expect(issues.map(hit=>hit.text)).toEqual(['⟦EMAIL_999⟧']);
    const changes=mergeReviewChanges(reply,restored.changes,issues,[]);
    const corrections=[{...changes[1],value:'Meier'}];
    const parts=reviewParts(reply,mergeReviewChanges(reply,restored.changes,issues,corrections));
    expect(parts.map(part=>part.input).join('')).toBe(reply);
    expect(parts.map(part=>part.output).join('')).toMatch(/Müller und Meier; ⟦EMAIL_999⟧$/u);
    const prefixed='Zusammenfassung: '+reply;
    const carried=remapCorrections(reply,prefixed,corrections);
    expect(prefixed.slice(carried[0].start,carried[0].end)).toBe('⟦PERSON_001⟧');
    expect(changeKey(carried[0])).not.toBe(changeKey(corrections[0]));
    expect(remapCorrections(reply,reply.replace('und ⟦PERSON_001⟧','und unabhängig'),corrections)).toEqual([]);
    expect(restoreForReview('Kurze Antwort.',outgoing.mapping,[],[],30,'locale',true).issueSpans).toEqual([]);
  });

  it('does not silently move a correction onto a surviving repeated placeholder',()=>{
    const text='[PERSON_001] [PERSON_001]';
    const first={start:0,end:12,value:'Meier'};
    const second={start:13,end:25,value:'Müller'};
    expect(remapCorrections(text,'[PERSON_001]',[first,second])).toEqual([]);
    expect(remapCorrections(text,'[PERSON_001]',[first,second],{start:0,end:13})).toEqual([{...second,start:0,end:12}]);
  });

  it('recognizes structured data conservatively',()=>{
    const source='Patienten-ID: 4321; MRN: ABCD; Tel: 123 456;\nAufnahme: 07:25; Adresse: tulpenweg 14; 2001:db8::1; [::ffff:192.0.2.1]; IBAN: DE88370400440532013000; alias [at] example [dot] org; hxxps://example[.]org.';
    const {active,pending}=reviewDocument(source,[],[],[]);
    for(const text of ['4321','ABCD','123 456','07:25','tulpenweg 14','2001:db8::1','::ffff:192.0.2.1'])
      expect(active.map(hit=>hit.text)).toContain(text);
    expect(pending.map(hit=>hit.text)).toEqual(expect.arrayContaining(['DE88370400440532013000','alias [at] example [dot] org','hxxps://example[.]org']));
    expect(detectPII('Die Patienten kamen. RR 120/80 mmHg; 12:45; CRP 4321.').filter(hit=>['IP','ID','TIME'].includes(hit.kind))).toEqual([]);
  });
});

it('offers a plausible OCR spelling in a personal context as a review suggestion',()=>{
  const text='Frau Müller wurde informiert. Müllre antwortete. CT unauffällig.';
  expect(reviewDocument(text,[],[],[]).pending.map(hit=>hit.text)).toContain('Müllre');
  expect(reviewDocument(text,[],[],[]).active.map(hit=>hit.text)).not.toContain('Müllre');
});
