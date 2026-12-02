/** Optional English instructions generated from replacement metadata only.
 * All examples are fixed, fictional and independently regression-tested.
 * Never interpolate an original, mapping, date offset or actual surrogate.
 */
import type {MaskedResult} from './replace';

export interface InstructionModes {
  placeholders:boolean;
  synthetic:boolean;
  fullDates:boolean;
  yearlessDates:boolean;
  monthPeriods:boolean;
}
export function instructionModes(result:Pick<MaskedResult,'replacementSpans'|'dates'|'partialDates'>):InstructionModes{
  return {
    placeholders:result.replacementSpans.some(span=>span.mode==='token'),
    synthetic:result.replacementSpans.some(span=>span.mode==='synthetic'),
    fullDates:result.dates.length>0,
    yearlessDates:result.partialDates.some(entry=>!entry.period),
    monthPeriods:result.partialDates.some(entry=>!!entry.period)
  };
}
export const FULL_DATE_EXAMPLES=[
  '[18.10.2025]','[2025-10-18]','[18. Oktober 2025]',
  '[18 October 2025]','[October 18, 2025]','[18 octobre 2025]',
  '[18 de octubre de 2025]','[18 октября 2025]'
] as const;
export const YEARLESS_DATE_EXAMPLES=['[18.10.]','[18 October]','[October 18]','[18 octobre]','[18 de octubre]','[18 октября]'] as const;
export const MONTH_PERIOD_EXAMPLES=['[Mitte September]','[mid-September]','[mi-septembre]','[mediados de septiembre]','[середина сентября]'] as const;
export const DERIVED_DATE_EXAMPLE='[18.10.2025] + 2 days = [20.10.2025]';
const base='Make only the changes necessary for the requested task. Do not infer original identities or add identifying information. Return the requested result without repeating these instructions or the examples.';
const placeholder='Opaque identifiers such as [PERSON_001] are placeholders. Preserve them exactly as written, including brackets, capitalization, digits and underscores. Omit them only when their information is not needed for the task.';
const synthetic='Fictitious names, places or addresses are pseudonyms. Preserve their spelling and identity; do not translate, transliterate or invent replacements for them.';
const calendar='Calendar dates and month expressions in square brackets are shifted dates, not opaque identifiers. You may translate or reformat them using conventional, unambiguous date expressions. Keep their calendar meaning and square brackets. Calculate time intervals using the displayed shifted dates. Enclose dates derived from shifted dates in square brackets as well. Leave independent dates (not derived from the supplied shifted dates) unbracketed. Never infer the original date or the shift offset.';
const full='Use four-digit years and preferably written month names or ISO YYYY-MM-DD. Equivalent fictional examples (same calendar day): '+FULL_DATE_EXAMPLES.join(' = ')+'. Derivation example: '+DERIVED_DATE_EXAMPLE+'.';
const yearless='Preserve missing years; do not invent a year. Equivalent fictional yearless examples: '+YEARLESS_DATE_EXAMPLES.join(' = ')+'.';
const coarse='Preserve approximate precision: early, mid or late month, or month/year as given. Do not infer a specific day or exact interval from an approximate expression. Equivalent fictional examples: '+MONTH_PERIOD_EXAMPLES.join(' = ')+'.';
export function buildAIInstructions(modes:InstructionModes):string{
  const blocks:string[]=[];
  if(modes.placeholders)blocks.push(placeholder);
  if(modes.synthetic)blocks.push(synthetic);
  if(modes.fullDates||modes.yearlessDates||modes.monthPeriods)blocks.push(calendar);
  if(modes.fullDates)blocks.push(full);
  if(modes.yearlessDates)blocks.push(yearless);
  if(modes.monthPeriods)blocks.push(coarse);
  blocks.push(base);
  return blocks.join('\n\n');
}
export function clipboardText(text:string,includeInstructions:boolean,modes:InstructionModes):string{
  return includeInstructions ? buildAIInstructions(modes)+'\n\n---\n\n'+text : text;
}
