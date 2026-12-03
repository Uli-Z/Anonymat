import {describe,expect,it} from 'vitest';
import {chooseRelease,compareVersions,isPrerelease} from '../src/lib/release-check';
const release=(tag_name:string,prerelease=false,draft=false)=>({tag_name,prerelease,draft});
describe('manual release check',()=>{
  it('compares semantic versions instead of strings or publication order',()=>{
    expect(compareVersions('2.1.0-alpha.10','2.1.0-alpha.9')).toBeGreaterThan(0);
    expect(compareVersions('2.1.0','2.1.0-rc.2')).toBeGreaterThan(0);
    expect(compareVersions('2.10.0','2.9.9')).toBeGreaterThan(0);
    expect(compareVersions('v2.1.0+build','2.1.0')).toBe(0);
    expect(isPrerelease('2.1.0-alpha.5')).toBe(true);
    expect(()=>compareVersions('latest','2.1.0')).toThrow();
  });
  it('selects published versions only, respecting the chosen channel',()=>{
    const items=[release('v2.1.0-alpha.2',true),release('v2.0.1'),release('v2.1.0-alpha.10',true),release('v99.0.0',false,true)];
    expect(chooseRelease(items,false).version).toBe('2.0.1');
    expect(chooseRelease(items,true).version).toBe('2.1.0-alpha.10');
    expect(chooseRelease([...items,release('v2.1.0')],true).version).toBe('2.1.0');
  });
  it('rejects invalid metadata and constructs safe release links',()=>{
    expect(()=>chooseRelease([{tag_name:'https://example.org/',draft:false,prerelease:false}],true)).toThrow();
    expect(()=>chooseRelease([release('v2.1.0-alpha.5',false)],false)).toThrow();
    expect(chooseRelease({...release('v2.0.1'),html_url:'https://example.org/'},false).url)
      .toBe('https://github.com/Uli-Z/Anonymat/releases/tag/v2.0.1');
  });
});
