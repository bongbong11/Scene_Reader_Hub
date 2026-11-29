import {createOutputEvents} from '../lifecycle/output.js';
import {createEmotionRuntime} from '../character/emotion-runtime.js';
import {createAuxiliaryRuntime} from '../continuity/auxiliary-runtime.js';
import {collectMainOutputState} from '../character/state-main-output.js';
import {collectProfileOutputState} from '../character/state-profile-output.js';
import {selectedStateSwipe,storeStateEvent,latestStateForChat} from '../character/state-contract.js';
import {stateCollectorMode} from '../character/state-collector.js';
import {stableFingerprint} from '../decision/policy.js';
import {messageSnapshot} from '../context/message-identity.js';
import {isMessageHidden} from '../context/visibility.js';
import {createWriteQueue} from '../lifecycle/jobs.js';
import {createConnectionProfileClient} from '../adapters/connection-profile.js';
import {POST_OUTPUT_OPERATION,validatePostOutputJob,outputHash,postOutputError as fail} from './post-output-contract.js';
import {emotionResult,continuityResult,postOutputState} from './post-output-result.js';
import {HUB_VERSION} from '../version.js';
import {vaultAnalysisBridge} from '../integration/vault-output.js';

const clone=value=>structuredClone(value),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Native hosts own durable completion evidence, job ownership and authenticated I/O.
// This executor owns ONLY the existing collectors and their snapshot-local state.
export function createHeadlessPostOutputExecutor({createBindings,storage,integrations={},report=()=>{}}){
 for(const method of ['claim','read','guard','publish','finish'])if(typeof storage?.[method]!=='function')throw fail('POST_OUTPUT_STORAGE_REQUIRED');
 if(typeof createBindings!=='function')throw fail('HEADLESS_BINDINGS_REQUIRED');
 const active=new Map();
 function execute(job,{signal}={}){
  try{validatePostOutputJob(job);}catch(error){return Promise.reject(error);}
  const existing=active.get(job.jobId);
  if(existing)return existing.binding===job.binding&&existing.scope===job.scope?existing.promise:Promise.reject(fail('APP_INPUT_MISMATCH'));
  const promise=run(clone(job),signal).catch(error=>{throw fail(signal?.aborted?'APP_CANCELLED':/^[A-Z][A-Z0-9_]{0,70}$/.test(error?.code||'')?error.code:'POST_OUTPUT_FAILED');}).finally(()=>active.delete(job.jobId));
  active.set(job.jobId,{binding:job.binding,scope:job.scope,promise});return promise;
 }
 async function run(job,signal){
  const {input,index}=validatePostOutputJob(job),identity=input.identity,chatKey=identity.chatKey;
  const request={jobId:job.jobId,scope:job.scope,binding:job.binding,identity,completion:input.completion,operation:POST_OUTPUT_OPERATION,runtimeVersion:HUB_VERSION,collectorMode:input.cycle.stateCollectorMode||null,signal};
  const guard=async()=>{signal?.throwIfAborted();if(!await storage.guard(request))throw fail('APP_STALE');signal?.throwIfAborted();};
  await guard();
  const claimed=await storage.claim(request);await guard();
  if(claimed?.state==='terminal'){
   const status=claimed.status;
   if(status?.jobId!==job.jobId||status.binding!==job.binding||status.scope!==job.scope||status.runtimeVersion!==HUB_VERSION||status.operation!==POST_OUTPUT_OPERATION)throw fail('APP_INPUT_MISMATCH');
   return status;
  }
  if(claimed?.state!=='owned')throw fail('APP_PENDING');
  const saved=await storage.read(chatKey,request);await guard();
  if(!same(saved.chat,input.record)||!same(saved.history||[],input.history||[]))throw fail('APP_STALE');
  if(input.independentEmotion&&!saved.emotion)throw fail('POST_OUTPUT_EMOTION_REQUIRED');
  for(const required of input.integrations)if(!integrations[required.name]||integrations[required.name].version!==required.version)throw fail('HEADLESS_INTEGRATION_MISSING');
  if(input.integrations.some(item=>item.name!=='vault'))throw fail('HEADLESS_INTEGRATION_MISSING');
  const vaultEnabled=input.integrations.some(item=>item.name==='vault');
  if(vaultEnabled&&!vaultAnalysisBridge({KnowledgeVaultV1:integrations.vault}))throw fail('HEADLESS_INTEGRATION_MISSING');
  const runtime={},bindings=await createBindings(input,{runtime,signal,integrations});
  // Never inherit browser write functions or page-bound collector callbacks.
  const deps=Object.create(bindings||null),context=clone(input.context),records=new Map([[chatKey,clone(saved.chat)]]),histories=new Map([[chatKey,clone(saved.history||[])]]);
  const queueWrite=createWriteQueue();let emotion=clone(saved.emotion?.data||{}),emotionDirty=false,vaultResult={state:'skipped',reasonCode:'NO_VAULT_WORK'};
  const vault=vaultEnabled?new Proxy(integrations.vault,{get(target,key){
   if(key==='beginAnalysis')return (...args)=>{const work=target.beginAnalysis(...args);if(work)vaultResult={state:'unknown',reasonCode:'VAULT_UNSETTLED'};return work;};
   if(key==='commitAnalysis')return async(...args)=>{await guard();const result=await target.commitAnalysis(...args);await guard();vaultResult={state:['succeeded','completed','verified'].includes(result?.status)?'completed':['partial','degraded'].includes(result?.status)?'partial':result?.status==='failed'?'failed':'unknown'};return result;};
   const value=target[key];return typeof value==='function'?value.bind(target):value;
  }}):undefined;
  const strip=rec=>{if(!input.independentEmotion)return rec;const next={...rec};delete next.characterStateEvents;delete next.characterStateCapture;return next;};
  const requestClient=bindings?.requestWithConnectionProfile||createConnectionProfileClient();
  const guardedRequest=async(...args)=>{await guard();const options=args[4]||{};const controller=new AbortController();const abort=()=>controller.abort();
   for(const source of [signal,options.signal]){if(source?.aborted)controller.abort();else source?.addEventListener('abort',abort,{once:true});}
   try{args[4]={...options,signal:controller.signal};const response=await requestClient(...args);await guard();return response;}
   finally{for(const source of [signal,options.signal])source?.removeEventListener('abort',abort);}
  };
  const values={settings:clone(input.settings),characterStore:clone(input.characterStore),window:{KnowledgeVaultV1:vault},document:undefined,
   hub:{snapshot:()=>({state:{status:'idle'}})},isGenerationBusy:()=>false,queueWrite,
   getContext:()=>context,stateChatKey:()=>chatKey,record:()=>records.get(chatKey),chatRecords:records,stateHistoryCache:histories,
   loadStateHistory:async()=>histories.get(chatKey)||[],STATE_HISTORY_LIMIT:12,STATE_COLLECTOR_MODE:input.cycle.stateCollectorMode,
   activeGenerationCycle:clone(input.cycle),generationMode:input.cycle.mode,pendingGenerationType:input.generationType||'normal',
   debugInjectionArmed:false,messageSnapshots:new Map(),messageSnapshot,stableFingerprint,fingerprint:stableFingerprint,
   selectedStateSwipe,storeStateEvent,latestStateForChat,collectMainOutputState,collectProfileOutputState,stateCollectorMode,
   pendingProfileStateRequests:new Map(),pendingProfileStateCollection:null,profileStateSequence:0,
   requestWithConnectionProfile:guardedRequest,loadReasonerProfiles:async()=>{throw fail('PROFILE_UNAVAILABLE');},
   renderAll:()=>{},renderCharacterTurnResults:()=>{},notifySceneReaderToast:()=>{},updateStatus:()=>{},updateActivity:()=>{},clearInjection:async()=>{},
   waitForOutputChanges:async()=>{},
   noteDiagnostic:(stage,event={})=>{if(stage==='analysis_vault')vaultResult={state:['failed','degraded','partial'].includes(event.status)?event.status==='failed'?'failed':'partial':event.phase==='commit'?'completed':vaultResult.state,...(event.reasonCode?{reasonCode:event.reasonCode}:{})};try{report({stage,module:event.module,code:/^[A-Z0-9_]+$/.test(event.code||'')?event.code:undefined,status:/^[a-z_]+$/.test(event.status||'')?event.status:undefined});}catch{/* diagnostics only */}},
   emotionStorage:{state:rec=>input.independentEmotion?emotion:rec,view:rec=>input.independentEmotion?{...rec,...emotion}:rec,enabled:()=>input.independentEmotion,blocked:()=>false,save:async()=>{await guard();emotionDirty=true;return true;}},
   persistChat:async(key=chatKey,rec=records.get(chatKey))=>{await guard();if(key!==chatKey)throw fail('APP_INPUT_MISMATCH');records.set(chatKey,strip(clone(rec)));},
   // createSessionTransaction publishes its own maps only AFTER the transport
   // resolves. Changing those maps here would look like a competing writer.
   storagePost:async(route,body)=>{await guard();if(route!=='transaction'||body.chatKey!==chatKey)throw fail('HEADLESS_STORAGE_ROUTE_UNSUPPORTED');return {ok:true};},
  };
  for(const [key,value]of Object.entries(values))Object.defineProperty(deps,key,{value,writable:true,configurable:true});
  Object.setPrototypeOf(runtime,deps);
  const collector=createEmotionRuntime(deps);deps.scheduleProfileStateCollection=collector.scheduleProfileStateCollection;
  deps.analysis=createAuxiliaryRuntime(deps);
  const cancel=()=>{deps.analysis.cancel('cancelled');for(const task of deps.pendingProfileStateRequests.values())task.cancel?.();};
  signal?.addEventListener('abort',cancel,{once:true});
  try{
   await guard();
   await createOutputEvents(deps,{completeCollections:true}).onCharacterMessageReceived(index);
   await Promise.all([...deps.pendingProfileStateRequests.values()]);await guard();
   const rec=deps.record(),message=context.chat[index];
   const eligible=input.cycle.mode==='rp'&&!message.is_user&&!isMessageHidden(message)&&!rec.nonRpOutputIndices?.includes(index);
   const captured=input.independentEmotion?emotion.characterStateCapture:rec.characterStateCapture;
   const results={emotion:!input.settings.enabled||!input.characterStore.enabled||!eligible?{state:'skipped',reasonCode:'COLLECTION_DISABLED'}:emotionResult(captured?.outputIndex===index?captured:null),continuity:continuityResult(rec.lastContinuityTrace?.outputIndex===index?rec.lastContinuityTrace:null,input.settings.enabled&&input.settings.continuityEnabled,eligible)};
   if(vaultEnabled)results.vault=vaultResult;
   const published=await storage.publish({...request,expected:saved,chat:strip(rec),history:histories.get(chatKey)||[],...(emotionDirty?{emotion}:{}),output:{rawHash:identity.rawOutputHash,text:message.mes,cleanHash:outputHash(message.mes)},results});
   await guard();
   if(!published?.results||!published.receipts||!same(Object.keys(published.results).sort(),Object.keys(results).sort())||Object.values(published.results).some(item=>!['completed','partial','skipped','failed','cancelled','unknown'].includes(item?.state)))throw fail('POST_OUTPUT_READBACK_FAILED');
   const status={protocol:'scene-reader.execution',version:1,runtimeVersion:HUB_VERSION,operation:POST_OUTPUT_OPERATION,jobId:job.jobId,scope:job.scope,binding:job.binding,identity:{messageId:identity.messageId,swipeId:identity.swipeId,rawOutputHash:identity.rawOutputHash,messageRevision:identity.messageRevision},state:published.delivery==='deferred'?'ready':postOutputState(published.results),...(published.delivery==='deferred'?{delivery:'deferred',collectionState:postOutputState(published.results)}:{}),results:published.results,receipts:published.receipts};
   await storage.finish({...request,status});return status;
  }finally{signal?.removeEventListener('abort',cancel);cancel();}
 }
 return {execute};
}
