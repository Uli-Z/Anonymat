import {describe,expect,it} from 'vitest';
import {AI_INSTRUCTIONS,clipboardText} from '../src/lib/ai-instructions';

describe('optional AI instruction prefix',()=>{
  it('does not alter the copied text unless requested',()=>{
    const source='Frau [PERSON_001], 09.04.2026\n';
    expect(clipboardText(source,false)).toBe(source);
    expect(clipboardText(source,true)).toBe(AI_INSTRUCTIONS+'\n\n---\n\n'+source);
  });
  it('uses a single English instruction independently of UI language',()=>{
    expect(AI_INSTRUCTIONS).toContain('square brackets');
    expect(AI_INSTRUCTIONS).toContain('Preserve them exactly as written');
    expect(AI_INSTRUCTIONS).toContain('Make only the changes necessary');
  });
});
