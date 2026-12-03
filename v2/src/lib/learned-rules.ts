import type { Kind } from './detect-types';

/** Only explicit terms and their classification persist; never source documents or token mappings. */
export interface LearnedRule {
  key: string;
  term: string;
  kind: Kind;
  updatedAt: number;
}

export function normalizedKey(term:string):string {
  return term.trim().normalize('NFC').toLocaleLowerCase('de');
}

export function makeRule(term:string,kind:Kind):LearnedRule|null {
  const cleaned=term.trim().normalize('NFC');
  if(cleaned.length<2 || cleaned.length>200 || !/[\p{L}\p{N}]/u.test(cleaned))return null;
  return {key:normalizedKey(cleaned),term:cleaned,kind,updatedAt:Date.now()};
}

const DB_NAME='anonymat-learned-rules';
const STORE='rules';
// Keep schema v1 compatible with the stable release on the same origin.
const CONSENT_KEY='\u0000anonymat-memory-consent';
export type MemoryConsent='on'|'off';
let connection:Promise<IDBDatabase>|null=null;
function database():Promise<IDBDatabase>{
  if(!connection){
    connection=new Promise<IDBDatabase>((resolve,reject)=>{
      if(typeof indexedDB==='undefined'){reject(new Error('IndexedDB nicht verfügbar'));return;}
      const request=indexedDB.open(DB_NAME,1);
      request.onupgradeneeded=()=>{
        if(!request.result.objectStoreNames.contains(STORE)){
          request.result.createObjectStore(STORE,{keyPath:'key'});
        }
      };
      request.onsuccess=()=>{
        const db=request.result;
        // A tab or browser may close the database unexpectedly. Reopen on
        // subsequent operations rather than keeping a stale connection.
        const invalidate=()=>{connection=null;};
        db.onversionchange=()=>{db.close();invalidate();};
        db.onclose=invalidate;
        resolve(db);
      };
      request.onerror=()=>reject(request.error ?? new Error('Speicher kann nicht geöffnet werden'));
      request.onblocked=()=>reject(new Error('Speicherzugriff blockiert'));
    }).catch(error=>{connection=null;throw error;});
  }
  return connection!;
}
async function transact<T>(
  mode:IDBTransactionMode,
  execute:(store:IDBObjectStore,resolve:(value:T)=>void,reject:(reason?:unknown)=>void)=>void
):Promise<T>{
  const db=await database();
  return new Promise<T>((resolve,reject)=>{
    const tx=db.transaction(STORE,mode);
    let value:T;
    let received=false;
    tx.oncomplete=()=>received?resolve(value):reject(new Error('Unvollständige Speicheroperation'));
    tx.onerror=()=>reject(tx.error ?? new Error('Speicheroperation fehlgeschlagen'));
    tx.onabort=()=>reject(tx.error ?? new Error('Speicheroperation abgebrochen'));
    try{
      execute(tx.objectStore(STORE),next=>{value=next;received=true;},reject);
    }catch(error){
      try{tx.abort();}catch{/* transaction already inactive */}
      reject(error);
    }
  });
}
export async function loadLearnedRules():Promise<LearnedRule[]>{
  return transact('readonly',(store,resolve,reject)=>{
    const request=store.getAll();
    request.onsuccess=()=>{
      // Earlier stored entries had an autoApply flag. Learning now always applies.
      const rules=(request.result as Array<LearnedRule & {autoApply?:boolean}>)
        .filter(rule=>rule && typeof rule.term==='string' && rule.key===normalizedKey(rule.term)
          && typeof rule.kind==='string')
        .map(({key,term,kind,updatedAt})=>({key,term,kind,updatedAt}));
      resolve(rules);
    };
    request.onerror=()=>reject(request.error);
  });
}
export async function saveLearnedRules(rules:readonly LearnedRule[]):Promise<void>{
  if(!rules.length)return;
  await transact<void>('readwrite',(store,resolve)=>{
    // Svelte $state entries are Proxies and cannot be structured-cloned by IndexedDB.
    for(const rule of rules)store.put({key:rule.key,term:rule.term,kind:rule.kind,updatedAt:rule.updatedAt});
    resolve();
  });
}
export async function deleteLearnedRule(key:string):Promise<void>{
  await transact<void>('readwrite',(store,resolve)=>{store.delete(key);resolve();});
}
export async function clearLearnedRules():Promise<void>{
  await transact<void>('readwrite',(store,resolve,reject)=>{
    const request=store.openCursor();
    request.onsuccess=()=>{
      const cursor=request.result;
      if(!cursor){resolve();return;}
      if(cursor.key!==CONSENT_KEY)cursor.delete();
      cursor.continue();
    };
    request.onerror=()=>reject(request.error);
  });
}

/** Authoritative consent is persisted in the same database as the rules.
 * localStorage is used only to migrate existing v1 installations. A missing
 * legacy preference is never interpreted as permission to use stored terms.
 */
export async function loadMemoryConsent():Promise<MemoryConsent|null>{
  return transact<MemoryConsent|null>('readonly',(store,resolve,reject)=>{
    const request=store.get(CONSENT_KEY);
    request.onsuccess=()=>{
      const value=request.result?.consent;
      resolve(value==='on'||value==='off'?value:null);
    };
    request.onerror=()=>reject(request.error);
  });
}
export async function saveMemoryConsent(value:MemoryConsent,rules:readonly LearnedRule[]=[]):Promise<void>{
  await transact<void>('readwrite',(store,resolve)=>{
    // This reserved record intentionally has no term or kind: older releases
    // ignore it, and it cannot be used as a learned replacement.
    store.put({key:CONSENT_KEY,consent:value});
    if(value==='on')for(const rule of rules)store.put({key:rule.key,term:rule.term,kind:rule.kind,updatedAt:rule.updatedAt});
    resolve();
  });
}
