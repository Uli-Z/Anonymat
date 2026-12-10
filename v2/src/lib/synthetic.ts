import type { Kind } from './detect-types';
import givenNames from '../data/given-names.json';
import familyNames from '../data/family-names.json';
import cities from '../data/europe-cities.json';
import streets from '../data/street-names.json';

/** Only categories with a meaningful, locally available surrogate lexicon. */
export function supportsSynthetic(kind:Kind):boolean {
  return kind==='PERSON'||kind==='FIRST_NAME'||kind==='LAST_NAME'
    ||kind==='CITY'||kind==='STREET'||kind==='ADDRESS';
}

const fold=(value:string)=>value.normalize('NFC').toLocaleLowerCase('de');
const knownGiven=new Set([...givenNames,'Ulrich'].map(fold));
const knownFamily=new Set(familyNames.map(fold));

// Match writing systems, not languages or presumed origins. Ignore combining
// marks, spaces and punctuation when classifying letters. Mixed/unsupported
// scripts use the existing typed-placeholder fallback rather than a wrong script.
type NameScript='Latin'|'Cyrillic';
function nameScript(value:string):NameScript|null {
  const letters=value.normalize('NFC').replace(/[^\p{L}]/gu,'');
  if(/^\p{Script=Latin}+$/u.test(letters))return 'Latin';
  if(/^\p{Script=Cyrillic}+$/u.test(letters))return 'Cyrillic';
  return null;
}
function partitionNames(values:readonly string[]):Record<NameScript,string[]>{
  const pools:Record<NameScript,string[]>={Latin:[],Cyrillic:[]};
  for(const value of values){
    const script=nameScript(value);
    if(script)pools[script].push(value);
  }
  return pools;
}
// Partition once, not on every replacement; release lexica are much larger
// than the checked-in development seeds.
const namePools={given:partitionNames(givenNames),family:partitionNames(familyNames)};


function hash(seed:number,key:string):number {
  let value=(2166136261 ^ (seed>>>0))>>>0;
  for(let i=0;i<key.length;i++){
    value=Math.imul(value ^ key.charCodeAt(i),16777619)>>>0;
  }
  return value>>>0;
}
function escapeRegExp(value:string):string {
  return value.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&');
}
function presentInSource(source:string,value:string):boolean {
  const pattern=new RegExp('(^|[^\\p{L}\\p{N}\\p{M}])'+escapeRegExp(value)+'(?=$|[^\\p{L}\\p{N}\\p{M}])','iu');
  return pattern.test(source);
}
function matchCase(value:string,original:string):string {
  if(original===original.toUpperCase() && original!==original.toLowerCase())return value.toLocaleUpperCase('de');
  if(original===original.toLowerCase() && original!==original.toUpperCase())return value.toLocaleLowerCase('de');
  return value;
}
function pick(
  family:'given'|'family'|'city'|'street',original:string,
  seed:number,source:string,assignments:Map<string,string>
):string|null{
  const key=family+':'+fold(original);
  const script=family==='given'||family==='family'?nameScript(original):null;
  const values=family==='given'||family==='family'
    ? (script?namePools[family][script]:[])
    : family==='city'?cities:streets;
  if(!values.length)return null;
  const assigned=assignments.get(key);
  
  // A dictionary entry may itself be a compound. Avoid retaining any
  // identifying source component, including hyphen/apostrophe-separated ones.
  const nameParts=(value:string)=>fold(value).split(/[^\p{L}\p{M}]+/u).filter(Boolean);
  const originalParts=new Set(nameParts(original));
  const safeName=(choice:string)=>!script || nameParts(choice).every(part=>
    !originalParts.has(part) && !presentInSource(source.normalize('NFC'),part));
  if(assigned!==undefined && (!script||nameScript(assigned)===script) && safeName(assigned))return assigned;
  const start=hash(seed,key)%values.length;
  const occupied=new Set([...assignments.values()].map(fold));
  for(let i=0;i<values.length;i++){
    const choice=values[(start+i)%values.length];
    if(fold(choice)===fold(original)||occupied.has(fold(choice))||presentInSource(source,choice)||!safeName(choice))continue;
    assignments.set(key,choice);
    return choice;
  }
  return null;
}
function surnameStem(value:string):{root:string;ending:string}{
  const apostrophe=/^(.+)(['’]s)$/iu.exec(value);
  if(apostrophe && knownFamily.has(fold(apostrophe[1])))return {root:apostrophe[1],ending:apostrophe[2]};
  if(value.endsWith('s') && knownFamily.has(fold(value.slice(0,-1))))
    return {root:value.slice(0,-1),ending:'s'};
  return {root:value,ending:''};
}
function surname(value:string,seed:number,source:string,assignments:Map<string,string>):string|null{
  const stem=surnameStem(value);
  const selected=pick('family',stem.root,seed,source,assignments);
  return selected?matchCase(selected,stem.root)+stem.ending:null;
}
function firstname(value:string,seed:number,source:string,assignments:Map<string,string>):string|null{
  const selected=pick('given',value,seed,source,assignments);
  return selected?matchCase(selected,value):null;
}

/**
 * A document-specific seed comes from Web Crypto in the UI. The same source
 * value and its name components keep a stable surrogate across rescans.
 * No generated pseudonym may reproduce another original word in this document.
 */
export function syntheticReplacement(
  kind:Kind,original:string,seed:number,source:string,assignments:Map<string,string>
):string|null{
  if(!supportsSynthetic(kind))return null;
  if(kind==='FIRST_NAME')return firstname(original,seed,source,assignments);
  if(kind==='LAST_NAME')return surname(original,seed,source,assignments);
  if(kind==='CITY'||kind==='STREET'){
    const selected=pick(kind==='CITY'?'city':'street',original,seed,source,assignments);
    return selected?matchCase(selected,original):null;
  }
  if(kind==='ADDRESS'){
    const match=/^(.+?)\s+(\d{1,4})([a-zA-Z]?)$/u.exec(original);
    if(!match)return null; // Unknown structured addresses stay typed tokens.
    const street=syntheticReplacement('STREET',match[1],seed,source,assignments);
    if(!street)return null;
    const number=1+(hash(seed,'house:'+fold(original))%199);
    return street+' '+number+match[3];
  }
  // Preserve only standalone, interior particles; never copy a name component
  // merely because another component is a particle.
  const names=original.trim().split(/\s+/u);
  if(!names.length || !names.every(name=>/^\p{L}[\p{L}\p{M}'’-]*$/u.test(name)))return null;
  const particles=new Set(['von','van','de','zu','der','den','del','della','di','da','dos','das','du','la','le','ten','ter']);
  const isParticle=(name:string)=>particles.has(fold(name));
  if(isParticle(names[0]) || isParticle(names.at(-1)!))return null;
  if(names.length===1){
    return knownGiven.has(fold(names[0]))
      ?firstname(names[0],seed,source,assignments)
      :surname(names[0],seed,source,assignments);
  }
  let familyPart=false;
  const aliases=names.map((name,index)=>{
    if(index>0 && index<names.length-1 && isParticle(name)){
      familyPart=true;
      return name;
    }
    return familyPart || index===names.length-1
      ?surname(name,seed,source,assignments)
      :firstname(name,seed,source,assignments);
  });
  return aliases.some(name=>!name)?null:aliases.join(' ');
}
