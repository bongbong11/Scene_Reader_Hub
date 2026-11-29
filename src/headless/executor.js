import {createSceneExecution} from '../scene/execution.js';
import {createHub} from '../hub/orchestrator.js';
import {createJobScope,createWriteQueue,StaleRunError} from '../lifecycle/jobs.js';
import {sha256Fallback} from '../shared/security.js';
import {HUB_VERSION} from '../version.js';
import {createOocLifecycle} from '../lifecycle/ooc.js';
import {validateHeadlessBindings} from './bindings.js';

const fail=code=>Object.assign(new Error('Headless judgment could not be completed.'),{code});
const clone=value=>JSON.parse(JSON.stringify(value));
// The host supplies authenticated I/O and per-job bindings; the judgment pipeline
// and all its criteria remain the same modules used by browser execution.
export function createHeadlessExecutor({createBindings,storage,integrations={},report=()=>{}}){
 for(const fn of ['read','guard','compareAndCommit'])if(typeof storage?.[fn]!=='function')throw fail('HEADLESS_STORAGE_REQUIRED');
 if(typeof createBindings!=='function')throw fail('HEADLESS_BINDINGS_REQUIRED');
 const active=new Map();
 function execute(job,{signal}={}){
  if(job?.input?.runtimeVersion!==HUB_VERSION||job.input?.contract!==1) return Promise.reject(fail('APP_VERSION_MISMATCH'));
  if(typeof job.jobId!=='string'||! /^[a-zA-Z0-9_-]{1,128}$/.test(job.jobId)||typeof job.scope!=='string'||! /^[a-zA-Z0-9_-]{1,128}$/.test(job.scope)||!job.binding||job.binding!==job.input.binding||sha256Fallback(JSON.stringify(job.input.identity))!==job.binding)return Promise.reject(fail('APP_INPUT_MISMATCH'));
  const existing=active.get(job.jobId);
  if(existing)return existing.binding===job.binding&&existing.scope===job.scope?existing.promise:Promise.reject(fail('APP_INPUT_MISMATCH'));
  const promise=run(job,signal).catch(error=>{throw fail(signal?.aborted?'APP_CANCELLED':/^[A-Z][A-Z0-9_]{0,70}$/.test(error?.code||'')?error.code:'HEADLESS_EXECUTION_FAILED');}).finally(()=>active.delete(job.jobId));active.set(job.jobId,{binding:job.binding,scope:job.scope,promise});return promise;
 }
 async function run(job,signal){
  signal?.throwIfAborted();
  const input=clone(job.input),chatKey=input.identity.chatKey;
  const guard=async()=>{signal?.throwIfAborted();if(!await storage.guard({jobId:job.jobId,scope:job.scope,binding:job.binding,identity:input.identity,signal}))throw fail('APP_STALE');signal?.throwIfAborted();};
  await guard();
  const saved=await storage.read(chatKey,{scope:job.scope,signal});await guard();
  if(saved?.chat?.appExecutionV1?.jobId===job.jobId){
   const marker=saved.chat.appExecutionV1;
   if(marker.binding!==job.binding||marker.scope!==job.scope)throw fail('APP_INPUT_MISMATCH');
   if(!['completed','skipped'].includes(marker.state))throw fail('APP_PENDING');
   return response(marker.state,marker.disposition);
  }
  const runtime={};
  const bindings=validateHeadlessBindings(await createBindings(input,{signal,integrations,runtime}));
  const deps=Object.create(bindings);
  let payload='',lastWrite=saved,staged=input.record;
  const records=new Map([[chatKey,clone(input.record)]]),histories=new Map([[chatKey,clone(input.history||[])]]);
  const jobs=createJobScope(()=>chatKey),queueWrite=createWriteQueue();
  const hub=createHub({jobs,getIdentity:()=>chatKey,StaleRunError});
  for(const [key,value]of Object.entries({handledOocMarkers:[],generationMode:'rp',activeGenerationCycle:null}))Object.defineProperty(deps,key,{value,writable:true,configurable:true});
  const ui=['renderAll','updateStatus','updateActivity','showActivity','setBusy'];
  for(const key of ui)Object.defineProperty(deps,key,{value:()=>{},configurable:true});
  const overrides={window:{__charmBridge:integrations.charm,KnowledgeVaultV1:integrations.vault},document:undefined,hub,jobs,StaleRunError,queueWrite,
   stateChatKey:()=>chatKey,chatRecords:records,stateHistoryCache:histories,storageVersion:3,
   emotionStorage:{view:r=>r,enabled:()=>Boolean(input.independentEmotion),strip:r=>{if(!input.independentEmotion)return r;const copy={...r};delete copy.characterStateEvents;delete copy.characterStateCapture;return copy;}},
   record:()=>records.get(chatKey),loadStateHistory:async()=>histories.get(chatKey)||[],
   isStorageBusy:()=>false,waitForOutputChanges:async()=>{},judgeInFlight:false,judgeCompletionPromise:Promise.resolve(),
   clearInjection:async()=>{payload='';},
   persistChat:async(key,chat)=>{if(key!==chatKey)throw fail('APP_INPUT_MISMATCH');records.set(chatKey,chat);return commit(chat,histories.get(chatKey)||[],'prepared');},
   saveStateHistory:async(history)=>{histories.set(chatKey,history);return commit(records.get(chatKey),history,'prepared');},
   noteDiagnostic:(stage,event)=>{const code=/^[A-Z0-9_]+$/.test(event?.code||'')?event.code:undefined;try{report({stage:stage==='injection_applied'?'headless_prepared':stage,status:event?.status,code,module:event?.module});}catch{/* diagnostics only */}},
   applyStoredInjection:async({validate}={})=>{validate?.();const judgment=records.get(chatKey)?.lastJudgment;payload=judgment?.payload||'';return {applied:Boolean(judgment),inputKey:judgment?.inputKey,sourceKey:judgment?.sourceKey,payloadChars:payload.length,worldChars:judgment?.worldPayload?.length||0};},
   storagePost:async(route,body)=>{
    if(route==='bootstrap'){await guard();return await storage.read(chatKey,{scope:job.scope,signal});}
    if(route!=='transaction')throw fail('HEADLESS_STORAGE_ROUTE_UNSUPPORTED');
    if(body.chatKey!==chatKey)throw fail('APP_INPUT_MISMATCH');
    staged=body.chat;histories.set(chatKey,body.history||[]);
    return await commit(body.chat,body.history||[],'prepared');
   },
  };
  for(const [key,value]of Object.entries(overrides))Object.defineProperty(deps,key,{value,writable:true,configurable:true});
  Object.defineProperty(deps,'handleOocOnlySkip',{value:createOocLifecycle(deps).handleOocOnlySkip,configurable:true});
  Object.defineProperty(deps,'activeInjectionPayload',{get:()=>payload});
  Object.setPrototypeOf(runtime,deps);Object.defineProperty(runtime,'activeInjectionPayload',{get:()=>payload});
  const abort=()=>jobs.invalidate();signal?.addEventListener('abort',abort,{once:true});
  try{
   const execution=createSceneExecution(deps,{headless:true});
   if(deps.currentInputKey(input.options?.pendingUserText||'',input.options?.cycleSalt||'')!==input.identity.inputKey||execution.sourceRevisionKey(input.record,deps.selectedWorld(input.record))!==input.identity.sourceKey)throw fail('APP_INPUT_MISMATCH');
   const result=await execution.runJudge(input.options||{});await guard();
   if(result&&(result.inputKey!==input.identity.inputKey||result.sourceKey!==input.identity.sourceKey))throw fail('APP_INPUT_MISMATCH');
   const state=result?'completed':'skipped',disposition=result?undefined:payload?'retain':'clear';
   await commit(records.get(chatKey)||staged,histories.get(chatKey)||[],state,disposition);
   return response(state,disposition);
  }catch(error){throw fail(signal?.aborted?'APP_CANCELLED':/^[A-Z][A-Z0-9_]{0,70}$/.test(error?.code||'')?error.code:'HEADLESS_EXECUTION_FAILED');}
  finally{signal?.removeEventListener('abort',abort);jobs.invalidate();}
  async function commit(chat,history,state,disposition){
   await guard();
   const marker={jobId:job.jobId,binding:job.binding,scope:job.scope,state,...(disposition?{disposition}:{})};
   const value={chat:{...clone(chat),appExecutionV1:marker},history:clone(history)};
   // Host must guard source and cancellation atomically WITH its CAS write.
   await storage.compareAndCommit({chatKey,scope:job.scope,expected:lastWrite,identity:input.identity,jobId:job.jobId,binding:job.binding,...value,signal});
   await guard();const check=await storage.read(chatKey,{scope:job.scope,signal});
   if(JSON.stringify(check?.chat?.appExecutionV1)!==JSON.stringify(marker)||JSON.stringify(check?.chat?.lastJudgment)!==JSON.stringify(value.chat.lastJudgment))throw fail('HEADLESS_READBACK_FAILED');
   lastWrite=check;return {ok:true};
  }
  function response(state,disposition){return {protocol:'scene-reader.execution',version:1,jobId:job.jobId,scope:job.scope,binding:job.binding,state,...(disposition?{disposition}:{}),inputOptions:{pendingUserText:input.options?.pendingUserText||''}};}
 }
 return {execute};
}
