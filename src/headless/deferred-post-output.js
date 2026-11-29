import {createHeadlessPostOutputExecutor} from './post-output-executor.js';
import {validatePostOutputJob,postOutputError as fail} from './post-output-contract.js';
import {createDeferredResult} from '../storage/deferred-output.js';

// Only private app job storage is writable here. No ST/session/emotion writer.
export function createDeferredPostOutputExecutor({createBindings,resultStore,report=()=>{}}){
 for(const key of ['current','claim','put','finish'])if(typeof resultStore?.[key]!=='function')throw fail('POST_OUTPUT_STORAGE_REQUIRED');
 const active=new Map();
 function execute(job,{signal}={}){
  job=structuredClone(job);
  try{validatePostOutputJob(job);if(job.input.integrations.length)throw fail('DEFERRED_INTEGRATION_UNSUPPORTED');}catch(error){return Promise.reject(error);}
  const existing=active.get(job.jobId);
  if(existing)return existing.binding===job.binding&&existing.scope===job.scope?existing.promise:Promise.reject(fail('APP_INPUT_MISMATCH'));
  const input=structuredClone(job.input);
  if(input.independentEmotion&&!input.emotionSnapshot)return Promise.reject(fail('POST_OUTPUT_EMOTION_REQUIRED'));
  const snapshot={chat:input.record,history:input.history||[],...(input.independentEmotion?{emotion:input.emotionSnapshot}:{})};
  const storage={guard:request=>resultStore.current(request),claim:request=>resultStore.claim(request),read:async()=>structuredClone(snapshot),
   publish:async request=>{const bundle=createDeferredResult(job,request);await resultStore.put({...request,bundle});return {delivery:'deferred',results:request.results,receipts:{privateResult:true}};},
   finish:request=>resultStore.finish(request)};
  const executor=createHeadlessPostOutputExecutor({createBindings,storage,report});
  const promise=executor.execute(job,{signal}).finally(()=>active.delete(job.jobId));
  active.set(job.jobId,{binding:job.binding,scope:job.scope,promise});return promise;
 }
 return {execute};
}
