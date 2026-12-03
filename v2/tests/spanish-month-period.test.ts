import {describe,expect,it} from 'vitest';
import {detectPII} from '../src/lib/detect';
import {maskText,presentMarkers} from '../src/lib/replace';
import {restoreForReview} from '../src/lib/restore-for-review';
import {screenRestoration} from '../src/lib/restore-screen';

describe('Spanish restoration of distinct March expressions',()=>{
  it.each([
    ['A finales de marzo','A principios de septiembre'],
    ['Finales de marzo','Principios de septiembre'],
    ['Al final de marzo','A principios de septiembre'],
    ['Al finales de marzo','A principios de septiembre']
  ])('restores a bare month and the period %s to their separate original dates',(period,restoredPeriod)=>{
    const source='Die Verlegung erfolgte am 10.2.2023. Im August wurde sie erneut aufgenommen. Anfang September rief sie zurück.';
    const offset=-158;
    const masked=presentMarkers(maskText(source,detectPII(source,'locale'),{}, {dateShiftEnabled:true,offsetDays:offset,markShiftedDates:true,numericOrder:'locale'}),'square',source);
    expect(masked.text).toContain('[März]');
    expect(masked.text).toContain('[Ende März]');

    const reply='El traslado se realizó el [5 de septiembre de 2022]. En [marzo] la paciente volvió a ser ingresada. ['+period+'] devolvió la llamada.';
    const result=restoreForReview(reply,masked.mapping,masked.dates.map(date=>date.shiftedIso),masked.partialDates,offset,'locale',true,'square',source);
    expect(result.text).toBe('El traslado se realizó el 10 de febrero de 2023. En agosto la paciente volvió a ser ingresada. '+restoredPeriod+' devolvió la llamada.');
    expect(result.restoredSpans.map(span=>span.text)).toContain(restoredPeriod);
    expect(screenRestoration(result.text,result.restoredSpans,result.issueSpans,'locale',{},[],source)).toEqual([]);
  });

  it('does not partially restore a bare month inside an unrecognised marked expression',()=>{
    const source='Im August wurde sie aufgenommen.';
    const offset=-158;
    const masked=maskText(source,detectPII(source,'locale'),{}, {dateShiftEnabled:true,offsetDays:offset});
    const unresolved='[En algún momento de marzo]';
    const reply='En [marzo] ingresó la paciente. '+unresolved+' llamó.';
    const result=restoreForReview(reply,masked.mapping,[],masked.partialDates,offset,'locale',true,'square',source);
    expect(result.text).toBe('En agosto ingresó la paciente. '+unresolved+' llamó.');
    expect(screenRestoration(result.text,result.restoredSpans,result.issueSpans,'locale',{},[],source))
      .toEqual([{start:result.text.indexOf(unresolved),end:result.text.indexOf(unresolved)+unresolved.length,text:unresolved}]);
  });
});
