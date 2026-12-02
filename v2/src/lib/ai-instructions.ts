/** Optional clipboard prefix, deliberately independent of the UI language. */
export const AI_INSTRUCTIONS = 'The following text contains pseudonyms and shifted dates. Treat identifiers in square brackets as opaque placeholders. Preserve them exactly as written, including brackets, capitalization, digits and underscores. Keep any realistic pseudonyms and shifted dates unchanged unless a change is essential to the requested task. Make only the changes necessary for the task; do not infer original identities or add identifying information. Return the requested result without repeating these instructions.';
export function clipboardText(text:string,includeInstructions:boolean):string{
  return includeInstructions ? AI_INSTRUCTIONS+'\n\n---\n\n'+text : text;
}
