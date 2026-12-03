/** Local provenance for successful restorations and known failures.
 * Offsets refer to UTF-16 indices, as in the main screening engine.
 */
export interface RestorationSpan {start:number;end:number;text:string}
export interface RestorationEdit {
  start:number;end:number;outputStart:number;outputEnd:number;
  restored:boolean;
  derived?:boolean;
}
export type RestorationObserver=(edit:RestorationEdit)=>void;
