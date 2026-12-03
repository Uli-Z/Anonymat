import type {NumericDateOrder} from './date-locale';
import type { Finding } from './detect';
import type { ReviewedDocument } from './session';
import type { MaskedResult, DateMaskOptions } from './replace';
import type { ReplacementRule } from './replacement-strategies';
import type { LearnedRule } from './learned-rules';
import type { DetectionSettings } from './detect-types';
import type {MarkerStyle} from './date-markers';
export interface AnalysisRequest {
  type:'analyze';
  id:number;
  text:string;
  manual:Finding[];
  learned?:LearnedRule[];
  ignoredPlaces:Finding[];
  ignoredTerms:string[];
  numericOrder:NumericDateOrder;
  cityLexiconEnabled:boolean;
  /** Optional automatic detection categories; manual marks remain explicit. */
  enabledKinds?:DetectionSettings;
  rules:Record<string,ReplacementRule>;
  dateOptions:DateMaskOptions;
}
import type { RestorationSpan } from './restoration-spans';
export interface RestoreScreenRequest {
  type:'screen-restoration';id:number;text:string;
  restored:RestorationSpan[];issues:RestorationSpan[];
  numericOrder:NumericDateOrder;enabledKinds:DetectionSettings;learned?:LearnedRule[];original?:string;markerStyle?:MarkerStyle;
}
export type WorkerRequest=AnalysisRequest|RestoreScreenRequest;
export type AnalysisMessage =
  | {type:'ready';counts:{cities:number;cityHomonyms:number;first:number;last:number;streets:number}}
  | {type:'stage';id:number;stage:'detect'|'replace';completed:number}
  | {type:'result';id:number;reviewed:ReviewedDocument;prepared:MaskedResult;elapsedMs:number}
  | {type:'screen-result';id:number;spans:RestorationSpan[]}
  | {type:'error';id:number;message:string};
