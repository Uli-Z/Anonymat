import { screenRestoration } from '../lib/restore-screen';
import { analyze } from '../lib/analysis-engine';
import { bundledCityCount, commonCityCollisionCount } from '../lib/geography';
import { bundledGivenNameCount, bundledFamilyNameCount } from '../lib/person-names';
import { bundledStreetCount } from '../lib/street-lexicon';
import type { AnalysisMessage, WorkerRequest } from '../lib/analysis-protocol';

function send(message:AnalysisMessage):void{self.postMessage(message);}
send({type:'ready',counts:{
  cities:bundledCityCount,cityHomonyms:commonCityCollisionCount,
  first:bundledGivenNameCount,last:bundledFamilyNameCount,streets:bundledStreetCount
}});
self.addEventListener('message',(event:MessageEvent<WorkerRequest>)=>{
  const request=event.data;
  if(!request)return;
  try{
    if(request.type==='screen-restoration'){
      send({type:'screen-result',id:request.id,spans:screenRestoration(request.text,request.restored,request.issues,request.numericOrder,request.enabledKinds,request.learned,request.original,request.markerStyle)});
      return;
    }
    const result=analyze(request,(stage,completed)=>send({type:'stage',id:request.id,stage,completed}));
    send({type:'result',id:request.id,...result});
  }catch(error){
    send({type:'error',id:request.id,message:error instanceof Error?error.message:'Unbekannter Fehler'});
  }
});
