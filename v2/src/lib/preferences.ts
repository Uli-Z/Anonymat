// Non-sensitive application preferences, deliberately separate from learned terms.
const DB_NAME='anonymat-preferences';
const STORE='preferences';
const AI_KEY='ai-instructions-v1';
async function database():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(DB_NAME,1);
    request.onupgradeneeded=()=>request.result.createObjectStore(STORE);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(new Error('Preferences database blocked'));
  });
}
async function withPreference<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  const db=await database();
  try{
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction(STORE,mode);
      const request=run(tx.objectStore(STORE));
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error??new Error('Preference transaction aborted'));
      tx.onerror=()=>reject(tx.error??new Error('Preference transaction failed'));
    });
  }finally{db.close();}
}
export async function readAIInstructions():Promise<boolean|null>{
  const value:unknown=await withPreference('readonly',store=>store.get(AI_KEY));
  return typeof value==='boolean'?value:null;
}
export async function writeAIInstructions(value:boolean):Promise<void>{
  await withPreference('readwrite',store=>store.put(value,AI_KEY));
}
