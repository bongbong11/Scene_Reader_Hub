import {APP_PROTOCOL,supportedApp,validateAppStatus,appError} from './app-execution-protocol.js';
import {withRequestLifetime} from './request-lifetime.js';
import {HUB_VERSION} from '../version.js';
const KEY='sceneReader.appExecution.v1';
// Native transport is a dedicated main-frame object, never notification channels/postMessage.
export function createAppExecution({window,document,snapshot,apply,report=()=>{},pollMs=1500,rpcMs=4000}){
 let busy=false,disposed=false;const listeners=[];
 const emit=(code,status='info')=>report('app_execution',{module:'src/adapters/app-execution.js',code,status});
 const read=()=>{try{const raw=window.localStorage?.getItem(KEY);if(!raw)return null;const job=JSON.parse(raw);if(typeof job.jobId!=='string'||!job.binding||!job.scope)throw 0;return job;}catch{throw appError('APP_STORAGE');}};
 const save=job=>{try{window.localStorage.setItem(KEY,JSON.stringify(job));}catch{throw appError('APP_STORAGE');}};
 const remove=job=>{if(read()?.jobId===job.jobId)window.localStorage.removeItem(KEY);};
 const id=()=>window.crypto.randomUUID();
 async function connect(){
  try{
   if(window.top!==window.self||!['http:','https:'].includes(window.location.protocol))return null;
   const bridge=window.SceneReaderExecutionBridge;
   if(typeof bridge?.request!=='function')return null;
   const nonce=id(),origin=window.location.origin;
   const hello=await withRequestLifetime(()=>bridge.request({protocol:APP_PROTOCOL,version:1,method:'hello',nonce,origin,runtimeVersion:HUB_VERSION}),{timeoutMs:rpcMs});
   return supportedApp(hello,origin,nonce)?{bridge,scope:hello.scope,origin}:null;
  }catch{return null;}
 }
 const rpc=(connection,method,job,extra={})=>withRequestLifetime(()=>connection.bridge.request({protocol:APP_PROTOCOL,version:1,method,origin:connection.origin,scope:job.scope,jobId:job.jobId,binding:job.binding,...extra}),{timeoutMs:rpcMs});
 async function cancel(connection,job){
  save({...job,cancelRequested:true});emit('APP_CANCEL_REQUESTED');
  const value=validateAppStatus(await rpc(connection,'cancel',job),job);
  if(value.state==='cancelled'){remove(job);emit('APP_CANCELLED');return;}
  throw appError('APP_CANCEL_PENDING');
 }
 async function reconcile(connection,job,current,signal){
  if(connection.scope!==job.scope)throw appError('APP_PENDING');
  if(job.cancelRequested){await cancel(connection,job);return {done:true,result:undefined};}
  const value=validateAppStatus(await rpc(connection,'status',job),job);
  if(value.state==='unknown')throw appError('APP_PENDING');
  if(['failed','cancelled'].includes(value.state)){remove(job);emit(value.state==='failed'?'APP_FAILED':'APP_CANCELLED',value.state==='failed'?'failed':'info');if(value.state==='failed')throw appError('APP_FAILED');return {done:true,result:undefined};}
  if(!['completed','skipped'].includes(value.state))return null;
  const restored=value.inputOptions;
  const options=restored&&typeof restored.pendingUserText==='string'?{...current,pendingUserText:restored.pendingUserText,recovered:true}:current;
  const now=await snapshot(options);
  if(now.binding!==job.binding){remove(job);emit('APP_STALE','warning');throw appError('APP_STALE');}
  const guard=()=>{signal?.throwIfAborted();if(read()?.jobId!==job.jobId||read()?.cancelRequested)throw appError('APP_CANCEL_PENDING');};
  guard();const result=await apply(job,now,guard,value);guard();remove(job);emit('APP_RESULT_APPLIED');return {done:true,result};
 }
 async function run(options,signal,local){
  let job;
  try{job=read();}catch(error){if(typeof window.SceneReaderExecutionBridge?.request!=='function')return await local();throw error;}
  const connection=await connect();
  if(!connection){if(job)throw appError('APP_PENDING');return await local();}
  if(busy)throw appError('APP_PENDING');busy=true;
  const abort=()=>{if(job){save({...job,cancelRequested:true});if(connection)void cancel(connection,job).catch(()=>emit('APP_CANCEL_PENDING','warning'));}};
  try{
   if(signal?.aborted)throw signal.reason;
   signal?.addEventListener('abort',abort,{once:true});
   if(!job){
    const input=await snapshot(options);signal?.throwIfAborted();
    job={jobId:id(),binding:input.binding,scope:connection.scope,options:{pendingUserText:undefined,force:Boolean(options.force),cycleSalt:options.cycleSalt||''}};
    // Store only opaque IDs. Persist BEFORE submit; lost acknowledgement must not
    // cause a second execution, including after reload or bridge disappearance.
    save(job);emit('APP_SUBMITTING');
    let ack;try{ack=await rpc(connection,'submit',job,{input:input.payload});}catch{throw appError('APP_PENDING');}
    validateAppStatus(ack,job);if(!['accepted','running','completed','skipped'].includes(ack.state))throw appError('APP_PENDING');emit('APP_ACCEPTED');
   }
   while(!disposed){
    signal?.throwIfAborted();
    if(document.visibilityState==='hidden')await new Promise(resolve=>{const fn=()=>{if(document.visibilityState!=='hidden'){document.removeEventListener('visibilitychange',fn);signal?.removeEventListener('abort',stop);resolve();}};const stop=()=>{document.removeEventListener('visibilitychange',fn);resolve();};document.addEventListener('visibilitychange',fn);signal?.addEventListener('abort',stop,{once:true});});
    signal?.throwIfAborted();
    let result;try{result=await reconcile(connection,job,options,signal);}catch(error){if(error.code?.startsWith('APP_'))throw error;throw appError('APP_PENDING');}
    if(result?.done)return result.result;
    await new Promise(resolve=>{const timer=setTimeout(stop,pollMs);function stop(){clearTimeout(timer);signal?.removeEventListener('abort',stop);resolve();}signal?.addEventListener('abort',stop,{once:true});});
   }
   throw appError('APP_PENDING');
  }finally{signal?.removeEventListener('abort',abort);busy=false;}
 }
 async function resume(){
  if(disposed||busy||document.visibilityState==='hidden')return;
  let job;try{job=read();}catch{return;}if(!job)return;
  try{await run(job.options||{},undefined,()=>{throw appError('APP_PENDING');});}catch(error){emit(error.code?.startsWith('APP_')?error.code:'APP_PENDING','warning');}
 }
 for(const name of ['visibilitychange','pageshow']){const target=name==='pageshow'?window:document;if(target?.addEventListener){target.addEventListener(name,resume);listeners.push(()=>target.removeEventListener(name,resume));}}
 return {run,resume,dispose(){disposed=true;for(const off of listeners)off();}};
}
