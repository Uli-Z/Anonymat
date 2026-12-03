import type { NumericDateOrder } from './dates';
import { findReviewRemainders, overlaps, type Finding, type Kind } from './detect';
import type { LearnedRule } from './learned-rules';
import type { DetectionSettings } from './detect-types';

export interface TermGroup {
  key: string;
  text: string;
  kind: Kind;
  count: number;
  activeCount: number;
  manual: boolean;
  learned: boolean;
  review: boolean;
}
export interface ReviewedDocument {
  findings: Finding[];
  active: Finding[];
  pending: Finding[];
  groups: TermGroup[];
}
/**
 * Exclusions are decisions, NOT detections. A locally ignored mark remains
 * anchored in the document and a globally ignored term affects all occurrences.
 */
export function reviewDocument(
  source: string,
  manualAnchors: readonly Finding[],
  ignoredPlaces: readonly Finding[],
  ignoredTerms: readonly string[],
  numericOrder: NumericDateOrder = 'auto',
  enableCities = true,
  learnedRules: readonly LearnedRule[] = [],
  enabledKinds: DetectionSettings = {}
): ReviewedDocument {
  // Resolve collisions first: disabling IBAN or DATE must not reveal their
  // constituent digits as automatic NUMBER replacements.
  const excluded=new Set(ignoredTerms.map(term=>term.normalize('NFC').toLocaleLowerCase('de')));
  const enabled=(hit:Finding)=>hit.origin==='manual'||enabledKinds[hit.kind]!==false;
  const eligible=(hit:Finding)=>enabled(hit)
    && !excluded.has(hit.text.normalize('NFC').toLocaleLowerCase('de'))
    && !ignoredPlaces.some(place=>overlaps(place,hit));
  const findings=findReviewRemainders(eligible,source,manualAnchors,numericOrder,enableCities,
    learnedRules,enabledKinds.NUMBER===true,enabledKinds.smallIntegerLimit).filter(enabled);
  const active=findings.filter(hit=>(hit.origin==='manual'||hit.confidence!=='review')&&eligible(hit));
  const pending=findings.filter(hit=>hit.confidence==='review'&&hit.origin!=='manual'&&eligible(hit));
  const activeIds=new Set(active.map(hit=>hit.id));
  const map = new Map<string,TermGroup>();
  for(const hit of findings){
    const key=hit.kind+':'+hit.text.normalize('NFC').toLocaleLowerCase('de');
    let group=map.get(key);
    if(!group){
      group={key,text:hit.text,kind:hit.kind,count:0,activeCount:0,manual:false,learned:false,review:false};
      map.set(key,group);
    }
    group.count++;
    if(activeIds.has(hit.id))group.activeCount++;
    if(hit.origin==='manual')group.manual=true;
    if(hit.origin==='learned')group.learned=true;
    if(hit.confidence==='review')group.review=true;
  }
  return {findings,active,pending,groups:[...map.values()]};
}
