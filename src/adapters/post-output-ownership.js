import {APP_PROTOCOL,supportedApp} from './app-execution-protocol.js';
import {withRequestLifetime} from './request-lifetime.js';
import {HUB_VERSION} from '../version.js';
import {outputHash,postOutputError as fail} from '../headless/post-output-contract.js';

export const POST_OUTPUT_CAPABILITIES=['post-output-runtime-v1','post-output-ownership-v1','completed-output-source-v1'];
// Claim BEFORE either collector starts. A lost reply is uncertainty, not consent
// to collect locally. Native jobs and browser claims share one durable ledger.
export function createPostOutputOwnership({window,report=()=>{},timeoutMs=4000}){
 const key='sceneReader.postOutputOwnership.v1';
 const read=()=>{
  let raw;try{raw=window?.localStorage?.getItem(key);}catch{if(typeof window?.SceneReaderExecutionBridge?.request==='function')throw fail('APP_STORAGE');return {};}
  if(!raw)return {};
  try{const value=JSON.parse(raw);if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).some(([id,item])=>!/^[a-f0-9]{64}$/.test(id)||typeof item?.scope!=='string'||typeof item?.settled!=='boolean'))throw 0;return value;}catch{throw fail('APP_STORAGE');}
 };
 const remember=(id,value)=>{const entries=read();entries[id]=value;for(const old of Object.keys(entries))if(Object.keys(entries).length>64&&entries[old].settled)delete entries[old];if(Object.keys(entries).length>64)throw fail('APP_PENDING');try{window.localStorage.setItem(key,JSON.stringify(entries));}catch{throw fail('APP_STORAGE');}};
 const emit=code=>{try{report('app_execution',{module:'src/adapters/post-output-ownership.js',code});}catch{/* diagnostics only */}};
 return async function claim({chatKey,message,outputIndex}){
  const local={local:true},records=read();
  if(typeof window?.SceneReaderExecutionBridge?.request!=='function'&&!Object.keys(records).length)return local;
  const target=outputHash(JSON.stringify([chatKey,message?.extra?.sceneReaderMessageId||message?.send_date||null,message?.swipe_id??0,outputHash(message?.mes||'')]));
  const prior=records[target];
  let hello,bridge,origin;
  try{
   if(!window||window.top!==window.self||!['https:','http:'].includes(window.location?.protocol)){if(prior)throw fail('APP_PENDING');return local;}
   bridge=window.SceneReaderExecutionBridge;if(typeof bridge?.request!=='function'){if(prior)throw fail('APP_PENDING');return local;}
   origin=window.location.origin;const nonce=window.crypto.randomUUID();
   hello=await withRequestLifetime(()=>bridge.request({protocol:APP_PROTOCOL,version:1,method:'hello',origin,nonce,runtimeVersion:HUB_VERSION}),{timeoutMs});
   if(!supportedApp(hello,origin,nonce)||!POST_OUTPUT_CAPABILITIES.every(cap=>hello.capabilities.includes(cap))){if(prior)throw fail('APP_PENDING');return local;}
  }catch(error){if(prior||bridge)throw fail('APP_PENDING');return local;}
  const identity={chatKey,messageId:message?.extra?.sceneReaderMessageId||message?.send_date||null,outputIndex,swipeId:message?.swipe_id??0,rawOutputHash:outputHash(message?.mes||'')};
  const base={protocol:APP_PROTOCOL,version:1,runtimeVersion:HUB_VERSION,origin,scope:hello.scope,operation:'post-output-v1',identity};
  if(prior&&prior.scope!==hello.scope)throw fail('APP_PENDING');
  if(prior?.settled)return {local:false};
  remember(target,{scope:hello.scope,runtimeVersion:HUB_VERSION,settled:false});
  let reply;try{reply=await withRequestLifetime(()=>bridge.request({...base,method:'output-claim'}),{timeoutMs});}catch{emit('APP_POSTOUTPUT_PENDING');throw fail('APP_PENDING');}
  if(reply?.protocol!==APP_PROTOCOL||reply.version!==1||reply.runtimeVersion!==HUB_VERSION||reply.scope!==hello.scope||reply.rawOutputHash!==identity.rawOutputHash||reply.chatKey!==chatKey||reply.messageId!==identity.messageId||reply.swipeId!==identity.swipeId||!['native','browser'].includes(reply.owner))throw fail('APP_PENDING');
  if(reply.owner==='native'){if(reply.settled===true)remember(target,{scope:hello.scope,runtimeVersion:HUB_VERSION,settled:true});emit('APP_POSTOUTPUT_OWNED');return {local:false};}
  if(typeof reply.leaseId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(reply.leaseId))throw fail('APP_PENDING');
  emit('APP_POSTOUTPUT_BROWSER');
  return {local:true,wait:true,async finish(state){
   try{const ack=await withRequestLifetime(()=>bridge.request({...base,method:'output-release',leaseId:reply.leaseId,state}),{timeoutMs});if(state==='settled'&&ack?.settled===true&&ack.scope===hello.scope&&ack.leaseId===reply.leaseId)remember(target,{scope:hello.scope,runtimeVersion:HUB_VERSION,settled:true});}
   catch{emit('APP_POSTOUTPUT_PENDING');/* Never retry collectors on a lost release. */}
  }};
 };
}
