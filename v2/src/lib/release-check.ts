// Public, read-only release metadata. No document, mapping, identifier or preferences in requests.
export const RELEASES_API='https://api.github.com/repos/Uli-Z/Anonymat/releases';
const RELEASE_PAGE='https://github.com/Uli-Z/Anonymat/releases/tag/';
export interface ReleaseInfo {version:string;url:string;prerelease:boolean}
type Version={core:number[];pre:string[]};
function parseVersion(raw:string):Version|null{
  const match=/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(raw);
  if(!match)return null;
  const core=match.slice(1,4).map(Number);
  const pre=match[4]?.split('.')??[];
  if(core.some(n=>!Number.isSafeInteger(n))||pre.some(p=>/^0\d+$/.test(p)))return null;
  return {core,pre};
}
function compareParsed(a:Version,b:Version):number{
  for(let i=0;i<3;i++){if(a.core[i]!==b.core[i])return a.core[i]<b.core[i]?-1:1;}
  if(!a.pre.length||!b.pre.length)return a.pre.length===b.pre.length?0:a.pre.length?-1:1;
  for(let i=0;i<Math.max(a.pre.length,b.pre.length);i++){
    const x=a.pre[i],y=b.pre[i];
    if(x===undefined)return -1;
    if(y===undefined)return 1;
    if(x===y)continue;
    const nx=/^\d+$/.test(x),ny=/^\d+$/.test(y);
    if(nx&&ny)return x.length!==y.length?(x.length<y.length?-1:1):x<y?-1:1;
    if(nx!==ny)return nx?-1:1;
    return x<y?-1:1;
  }
  return 0;
}
export function compareVersions(a:string,b:string):number{
  const x=parseVersion(a),y=parseVersion(b);
  if(!x||!y)throw new Error('Invalid release version');
  return compareParsed(x,y);
}
export function isPrerelease(version:string):boolean{
  return Boolean(parseVersion(version)?.pre.length);
}
export function chooseRelease(payload:unknown,includePrereleases:boolean):ReleaseInfo{
  const items=Array.isArray(payload)?payload:[payload];
  let best:ReleaseInfo|undefined;
  for(const item of items){
    if(!item||typeof item!=='object')continue;
    const {tag_name,draft,prerelease}=item as Record<string,unknown>;
    if(typeof tag_name!=='string'||draft!==false||typeof prerelease!=='boolean'||!parseVersion(tag_name))continue;
    const pre=isPrerelease(tag_name)||prerelease;
    if(pre&&!includePrereleases)continue;
    const version=tag_name.replace(/^v/,'');
    if(!best||compareVersions(version,best.version)>0)
      best={version,url:RELEASE_PAGE+encodeURIComponent(tag_name),prerelease:pre};
  }
  if(!best)throw new Error('No matching published release');
  return best;
}
export async function fetchRelease(includePrereleases:boolean):Promise<ReleaseInfo>{
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),10000);
  try{
    const response=await fetch(RELEASES_API+(includePrereleases?'?per_page=100':'/latest'),{
      method:'GET',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
      redirect:'error',signal:controller.signal,headers:{Accept:'application/vnd.github+json'}
    });
    if(!response.ok)throw new Error('Release request failed');
    return chooseRelease(await response.json(),includePrereleases);
  }finally{clearTimeout(timeout);}
}
