import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './hub-post-output.mjs';
import {createDeferredPostOutputExecutor} from '../src/headless/deferred-post-output.js';
import {createDeferredOutputApplication} from '../src/storage/deferred-output.js';
import {createDeferredPostOutputBridge,DEFERRED_OUTPUT_CAPABILITIES} from '../src/adapters/deferred-post-output.js';
import {createOutputEvents} from '../src/lifecycle/output.js';
import {HUB_VERSION} from '../src/version.js';
const copy=value=>structuredClone(value);

async function collect(options={}){
 const f=setup(options),job=copy(f.job);job.input.emotionSnapshot={data:{sourceScope:'synthetic',characterStateEvents:[],characterStateCapture:null},revision:1};
 let bundle,status,calls=0,current=true;
 const executor=createDeferredPostOutputExecutor({resultStore:{current:async()=>current,claim:async()=>status?{state:'terminal',status}: {state:'owned'},put:async request=>{bundle=copy(request.bundle);},finish:async request=>{status=copy(request.status);}},
  createBindings:async()=>({getContext:()=>{throw Error('Visible context prohibited');},storagePost:()=>{throw Error('Shared write prohibited');},persistChat:()=>{throw Error('Shared write prohibited');},connectionRequestService:{},requestWithConnectionProfile:async(service,id,system)=>{calls++;return {result:system.includes('current_situation')?{current_situation:'They are talking.',remaining_effects:'A question remains.'}:{states:[{code:'C0',a:10,c:80,anger:0,joy:25,fear:0,sadness:0,shame:0,interest:20}]}};}})});
 const [a,b]=await Promise.all([executor.execute(job),executor.execute(job)]);assert.equal(a,b);assert.equal(a.state,'ready');assert.equal(a.delivery,'deferred');assert.ok(bundle);assert.equal(f.writes,0,'detached collection makes no shared/server writes');
 await executor.execute(job);assert.equal(calls,Number(Boolean(options.profile))+Number(options.continuity!==false));
 return {job,bundle,get calls(){return calls;},executor,set current(value){current=value;}};
}
function foreground(f){
 let rec=copy(f.job.input.record),history=copy(f.job.input.history||[]),emotions={characterStateEvents:[],characterStateCapture:null},saves=0,fail=false;
 const context=copy(f.job.input.context),deps={getContext:()=>context,stateChatKey:()=>f.job.input.identity.chatKey,settings:copy(f.job.input.settings),characterStore:copy(f.job.input.characterStore),record:()=>rec,loadStateHistory:async()=>history,waitForOutputChanges:async()=>{},messageSnapshots:new Map(),renderAll:()=>{},
  emotionStorage:{enabled:()=>f.job.input.independentEmotion,state:()=>emotions},saveSession:async(key,next,nextHistory)=>{saves++;rec=copy(next);history=copy(nextHistory);if(f.job.input.independentEmotion){delete rec.characterStateEvents;delete rec.characterStateCapture;}if(fail){fail=false;throw Error('Synthetic independent save failure');}if(f.job.input.independentEmotion)emotions={characterStateEvents:copy(next.characterStateEvents),characterStateCapture:copy(next.characterStateCapture)};}};
 return {deps,context,get rec(){return rec;},get emotions(){return emotions;},get saves(){return saves;},set fail(value){fail=value;}};
}
for(const profile of [false,true])for(const independent of [false,true]){
 const f=await collect({profile,independent}),b=foreground(f),app=createDeferredOutputApplication(b.deps);b.rec.unrelated='preserve';
 assert.equal((await app.apply(f.bundle)).state,'applied');assert.equal(b.saves,1);assert.equal(b.rec.unrelated,'preserve');assert.equal((independent?b.emotions:b.rec).characterStateEvents.at(-1).states[0].values.joy,25);
 assert.equal((await app.apply(f.bundle)).state,'applied');assert.equal(b.saves,1,'duplicate delivery does not write or collect twice');assert.equal(f.calls,Number(profile)+1);
}
{
 const f=await collect({profile:true}),b=foreground(f),app=createDeferredOutputApplication(b.deps);b.fail=true;
 await assert.rejects(app.apply(f.bundle));assert.equal((await app.apply(f.bundle)).state,'applied');assert.equal(b.emotions.characterStateEvents.length,1);assert.equal(f.calls,2,'save retry never repeats models');
}
for(const alter of [b=>{b.context.chat[1].mes='Edited';},b=>{b.context.chat[1].swipe_id=1;},b=>{b.context.chat.splice(0,1);},b=>{b.deps.settings.continuityEnabled=false;}]){
 const f=await collect(),b=foreground(f);alter(b);assert.equal((await createDeferredOutputApplication(b.deps).apply(f.bundle)).state,'discarded');assert.equal(b.saves,0);
}
function surface(){const window=new EventTarget(),document=new EventTarget(),data=new Map();document.visibilityState='visible';window.self=window;window.top=window;window.location={protocol:'https:',origin:'https://example.invalid'};window.crypto={randomUUID};window.localStorage={getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value)};return {window,document};}
{
 const env=surface();Object.defineProperty(env.window,'localStorage',{get(){throw Error('Bridge storage must not be read');}});
 const bridge=createDeferredPostOutputBridge({...env});assert.equal(bridge.claim({}),undefined);assert.equal(bridge.resume(),undefined);bridge.init();
}
{
 const f=await collect(),b=foreground(f),env=surface(),packets=[];let acknowledged=false;
 env.window.SceneReaderExecutionBridge={request:async p=>{packets.push(p);if(p.method==='hello')return {protocol:p.protocol,version:1,runtimeVersion:HUB_VERSION,nonce:p.nonce,origin:p.origin,mainFrame:true,scope:f.job.scope,capabilities:DEFERRED_OUTPUT_CAPABILITIES};
 const base={protocol:p.protocol,version:1,runtimeVersion:HUB_VERSION,operation:p.operation,scope:p.scope};
 if(p.method==='output-pending')return {...base,jobs:acknowledged?[]:[{jobId:f.job.jobId,binding:f.job.binding}]};
 if(p.method==='output-claim')return {...base,target:p.target,owner:'native',jobId:f.job.jobId,binding:f.job.binding};
 if(p.method==='output-result')return {...base,jobId:p.jobId,binding:p.binding,state:'ready',bundle:f.bundle};
 if(p.method==='output-ack'){acknowledged=true;return {...base,jobId:p.jobId,binding:p.binding,state:p.state};}
 throw Error('Unexpected method');}};
 const connected={...b.deps,...env},bridge=createDeferredPostOutputBridge(connected);env.document.visibilityState='hidden';assert.equal(bridge.resume(),undefined);assert.equal(packets.length,0);
 env.document.visibilityState='visible';connected.pendingGenerationType='normal';
 assert.equal((await bridge.claim({chatKey:f.job.input.identity.chatKey,message:b.context.chat[1],outputIndex:1})).local,false);assert.equal(b.saves,0,'native ownership skips browser collection and waits for return/idle');
 connected.pendingGenerationType='';await bridge.resume();assert.equal(b.saves,1);assert.ok(acknowledged);await bridge.resume();assert.equal(b.saves,1);assert.ok(!DEFERRED_OUTPUT_CAPABILITIES.includes('guarded-cas-commit'));
}
{
 const f=await collect(),b=foreground(f),old=copy(f.bundle);old.runtimeVersion='old';await assert.rejects(createDeferredOutputApplication(b.deps).apply(old),{code:'APP_INPUT_MISMATCH'});assert.equal(b.saves,0);
}
console.log('Deferred output: private collection only, both emotion modes, ordinary foreground save, partial-save retry, duplicate delivery, stale sources, absent bridge fast path and return reconciliation passed.');
