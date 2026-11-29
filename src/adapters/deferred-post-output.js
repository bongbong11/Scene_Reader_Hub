import {HUB_VERSION} from '../version.js';
import {APP_PROTOCOL} from './app-execution-protocol.js';
import {withRequestLifetime} from './request-lifetime.js';
import {digest} from '../storage/shared-document.js';
import {messageSnapshot} from '../context/message-identity.js';
import {outputHash,postOutputError as fail} from '../headless/post-output-contract.js';
import {createDeferredOutputApplication} from '../storage/deferred-output.js';
import {vaultAnalysisBridge} from '../integration/vault-output.js';

export const DEFERRED_OUTPUT_CAPABILITIES=['durable-jobs','idempotent-submit','status-query','explicit-cancel','origin-main-frame','completed-output-source-v1','post-output-deferred-v1'];
const operation='post-output-deferred-v1',cacheKey='sceneReader.deferredOutput.v1';
export function createDeferredPostOutputBridge(deps,{timeoutMs=4000}={}){
 const {window,document}=deps,application=createDeferredOutputApplication(deps);let initialized=false,resuming=null;
 const hasBridge=()=>Boolean(window&&window.top===window.self&&['http:','https:'].includes(window.location?.protocol)&&typeof window.SceneReaderExecutionBridge?.request==='function');
 const emit=code=>{try{deps.noteDiagnostic?.('app_execution',{module:'src/adapters/deferred-post-output.js',code});}catch{/* diagnostics only */}};
 const read=()=>{try{const value=JSON.parse(window.localStorage.getItem(cacheKey)||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw 0;return Object.assign(Object.create(null),value);}catch{throw fail('APP_STORAGE');}};
 const save=(job,remove=false)=>{const entries=read();if(remove)delete entries[job.jobId];else entries[job.jobId]={jobId:job.jobId,scope:job.scope,binding:job.binding,chatHash:job.chatHash};if(Object.keys(entries).length>64)throw fail('APP_PENDING');try{window.localStorage.setItem(cacheKey,JSON.stringify(entries));}catch{throw fail('APP_STORAGE');}};
 const rpc=(connection,method,extra={})=>withRequestLifetime(()=>connection.bridge.request({protocol:APP_PROTOCOL,version:1,runtimeVersion:HUB_VERSION,operation,origin:window.location.origin,scope:connection.scope,method,...extra}),{timeoutMs});
 async function connect(){
  if(!hasBridge())return null;const bridge=window.SceneReaderExecutionBridge,nonce=window.crypto.randomUUID(),origin=window.location.origin;
  let reply;try{reply=await withRequestLifetime(()=>bridge.request({protocol:APP_PROTOCOL,version:1,runtimeVersion:HUB_VERSION,method:'hello',nonce,origin}),{timeoutMs});}catch{return null;}
  return reply?.protocol===APP_PROTOCOL&&reply.version===1&&reply.runtimeVersion===HUB_VERSION&&reply.nonce===nonce&&reply.origin===origin&&reply.mainFrame===true&&typeof reply.scope==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(reply.scope)&&DEFERRED_OUTPUT_CAPABILITIES.every(cap=>reply.capabilities?.includes(cap))?{bridge,scope:reply.scope}:null;
 }
 function validEnvelope(reply,connection){return reply?.protocol===APP_PROTOCOL&&reply.version===1&&reply.runtimeVersion===HUB_VERSION&&reply.operation===operation&&reply.scope===connection.scope;}
 async function retrieve(connection,job){
  if(job.scope!==connection.scope||job.chatHash!==digest(deps.stateChatKey()))return;
  const reply=await rpc(connection,'output-result',{jobId:job.jobId,binding:job.binding});
  if(!validEnvelope(reply,connection)||reply.jobId!==job.jobId||reply.binding!==job.binding)throw fail('APP_PENDING');
  if(['failed','cancelled','discarded','applied'].includes(reply.state)){save(job,true);return;}
  if(reply.state!=='ready')return;
  const bundle=reply.bundle;
  if(bundle?.jobId!==job.jobId||bundle.binding!==job.binding||bundle.scope!==connection.scope||bundle.identity?.origin!==window.location.origin)throw fail('APP_INPUT_MISMATCH');
  // Applying waits for ordinary foreground writes, never runs the collectors again.
  const result=await application.apply(bundle);
  if(result.state==='pending')return;
  const ack=await rpc(connection,'output-ack',{jobId:job.jobId,binding:job.binding,state:result.state});
  if(!validEnvelope(ack,connection)||ack.jobId!==job.jobId||ack.binding!==job.binding||ack.state!==result.state)throw fail('APP_PENDING');
  save(job,true);emit(result.state==='applied'?'APP_POSTOUTPUT_APPLIED':'APP_POSTOUTPUT_DISCARDED');
 }
 function resume(){
  // Ordinary browsers do not read bridge storage or enter an async bridge path.
  if(!hasBridge()||document?.visibilityState==='hidden'||deps.hub?.snapshot().state.status==='running'||deps.pendingGenerationType)return;
  if(resuming)return resuming;
  resuming=(async()=>{
   const connection=await connect();if(!connection)return;
   const chatHash=digest(deps.stateChatKey()),pending=await rpc(connection,'output-pending',{chatKey:deps.stateChatKey()});
   if(!validEnvelope(pending,connection)||!Array.isArray(pending.jobs)||pending.jobs.length>32)throw fail('APP_PENDING');
   for(const job of pending.jobs){if(typeof job.jobId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(job.jobId)||typeof job.binding!=='string')throw fail('APP_INPUT_MISMATCH');save({...job,scope:connection.scope,chatHash});}
   for(const job of Object.values(read()))await retrieve(connection,job);
  })().catch(()=>emit('APP_POSTOUTPUT_PENDING')).finally(()=>{resuming=null;});return resuming;
 }
 function init(){
  if(!hasBridge()||initialized)return;initialized=true;
  const notify=()=>{const task=resume();task?.catch(()=>emit('APP_POSTOUTPUT_PENDING'));};
  document?.addEventListener?.('visibilitychange',notify);window.addEventListener?.('pageshow',notify);window.addEventListener?.('scene-reader-output-ready',notify);notify();
 }
 function claim({chatKey,message,outputIndex}){
  if(!hasBridge())return; // No storage access, handshake, wait or behavior change.
  const signature=digest(messageSnapshot(deps.getContext().chat)),cycle=deps.activeGenerationCycle;
  return (async()=>{
   const connection=await connect();if(!connection)return {local:true};init();
   // Unsupported integrations request the normal browser path under ownership.
   const browserOnly=Boolean(vaultAnalysisBridge(window));
   const identity={chatKey,messageId:message?.extra?.sceneReaderMessageId||message?.send_date||null,outputIndex,swipeId:message?.swipe_id??0,rawOutputHash:outputHash(message?.mes||'')};
   const target=digest(identity),entries=read();
   if(Object.values(entries).some(job=>job.scope!==connection.scope&&job.chatHash===digest(chatKey)))throw fail('APP_PENDING');
   const reply=await rpc(connection,'output-claim',{identity,target,browserOnly});
   if(!validEnvelope(reply,connection)||reply.target!==target||!['native','browser'].includes(reply.owner))throw fail('APP_PENDING');
   const assert=()=>{if(chatKey!==deps.stateChatKey()||cycle!==deps.activeGenerationCycle||signature!==digest(messageSnapshot(deps.getContext().chat)))throw fail('APP_STALE');};
   if(reply.owner==='native'){
    if(browserOnly)throw fail('DEFERRED_INTEGRATION_UNSUPPORTED');
    if(typeof reply.jobId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(reply.jobId)||typeof reply.binding!=='string')throw fail('APP_PENDING');
    const job={jobId:reply.jobId,binding:reply.binding,scope:connection.scope,chatHash:digest(chatKey)};save(job);emit('APP_POSTOUTPUT_OWNED');
    if(document?.visibilityState!=='hidden'&&!deps.pendingGenerationType&&deps.hub?.snapshot().state.status!=='running')await retrieve(connection,job);return {local:false};
   }
   if(typeof reply.leaseId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(reply.leaseId))throw fail('APP_PENDING');
   return {local:true,wait:true,assert,async finish(state){try{await rpc(connection,'output-release',{identity,target,leaseId:reply.leaseId,state});}catch{emit('APP_POSTOUTPUT_PENDING');}}};
  })();
 }
 return {claim,resume,init};
}
