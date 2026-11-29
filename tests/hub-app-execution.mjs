import assert from 'node:assert/strict';
import {createAppExecution} from '../src/adapters/app-execution.js';
import {APP_PROTOCOL,APP_CAPABILITIES} from '../src/adapters/app-execution-protocol.js';
import {HUB_VERSION} from '../src/version.js';
import {randomUUID} from 'node:crypto';
import {createAppJudge} from '../src/scene/app-judge.js';
function surface(){const data=new Map(),document=new EventTarget(),window=new EventTarget();document.visibilityState='visible';window.self=window;window.top=window;window.location={origin:'https://st.invalid',protocol:'https:'};window.crypto={randomUUID};window.localStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};return {window,document,data};}
function harness(){const env=surface(),packets=[],events=[];let binding='source-a',applied=0,local=0,failSubmit=false,state='completed';
 env.window.SceneReaderExecutionBridge={request:async p=>{packets.push(p);if(p.method==='hello')return {protocol:APP_PROTOCOL,version:1,nonce:p.nonce,origin:p.origin,mainFrame:true,runtimeVersion:HUB_VERSION,scope:'account-a',capabilities:APP_CAPABILITIES};if(p.method==='submit'&&failSubmit)throw Error('PRIVATE');return {protocol:APP_PROTOCOL,version:1,scope:p.scope,jobId:p.jobId,binding:p.binding,state:p.method==='cancel'?'cancelled':p.method==='submit'?'accepted':state};}};
 const make=()=>createAppExecution({...env,pollMs:1,rpcMs:20,snapshot:async()=>({binding,payload:{private:'PRIVATE_SOURCE'}}),apply:async(_job,_now,guard)=>{guard();applied++;return 'result';},report:(stage,e)=>events.push({stage,...e})});
 return {...env,packets,events,make,run:client=>client.run({},undefined,async()=>{local++;return 'local';}),get applied(){return applied;},get local(){return local;},set binding(v){binding=v;},set failSubmit(v){failSubmit=v;},set state(v){state=v;}};
}
// Output-only notification events never count as an execution bridge.
for(const mode of ['denied','malformed']){const h=harness();delete h.window.SceneReaderExecutionBridge;h.window.localStorage.getItem=()=>{if(mode==='denied')throw Error('Unavailable');return '{malformed';};const c=h.make();assert.equal(await h.run(c),'local');assert.equal(h.local,1);assert.equal(h.packets.length,0);c.dispose();}
{const h=harness();delete h.window.SceneReaderExecutionBridge;h.window.OutputNotifications={request(){throw Error('must not call');}};const c=h.make();assert.equal(await h.run(c),'local');assert.equal(h.packets.length,0);assert.equal(h.data.size,0);c.dispose();}
{const h=harness();h.window.top={};const c=h.make();assert.equal(await h.run(c),'local');assert.equal(h.packets.length,0);c.dispose();}
for(const change of [{origin:'https://other.invalid'},{version:2},{runtimeVersion:'unsupported'}]){const h=harness(),original=h.window.SceneReaderExecutionBridge.request;h.window.SceneReaderExecutionBridge.request=async p=>({...await original(p),...change});const c=h.make();assert.equal(await h.run(c),'local');assert.equal(h.packets.filter(p=>p.method==='submit').length,0);c.dispose();}
{const h=harness();h.window.SceneReaderExecutionBridge.request=async p=>({...p,mainFrame:true,scope:'a',runtimeVersion:HUB_VERSION,capabilities:[]});const c=h.make();assert.equal(await h.run(c),'local');c.dispose();}
{const h=harness(),c=h.make();assert.equal(await h.run(c),'result');assert.equal(h.local,0);assert.equal(h.applied,1);assert.equal(h.data.size,0);await c.resume();assert.equal(h.applied,1);assert.doesNotMatch(JSON.stringify(h.events),/PRIVATE/);c.dispose();}
// Lost acknowledgement and reload attach to the SAME job, never a local run.
{const h=harness(),c=h.make();h.failSubmit=true;await assert.rejects(h.run(c),{code:'APP_PENDING'});assert.equal(h.data.size,1);assert.doesNotMatch([...h.data.values()].join(''),/PRIVATE_SOURCE/);c.dispose();h.failSubmit=false;const next=h.make();assert.equal(await h.run(next),'result');assert.equal(h.packets.filter(p=>p.method==='submit').length,1);assert.equal(h.local,0);next.dispose();}
{const h=harness(),c=h.make();h.failSubmit=true;await assert.rejects(h.run(c));delete h.window.SceneReaderExecutionBridge;await assert.rejects(h.run(c),{code:'APP_PENDING'});assert.equal(h.local,0);c.dispose();}
{const h=harness(),c=h.make();const original=h.window.SceneReaderExecutionBridge.request;h.window.SceneReaderExecutionBridge.request=p=>p.method==='submit'?new Promise(()=>{}):original(p);await assert.rejects(h.run(c),{code:'APP_PENDING'});assert.equal(h.local,0);assert.equal(h.data.size,1);c.dispose();}
{const h=harness(),c=h.make();h.failSubmit=true;await assert.rejects(h.run(c));h.failSubmit=false;h.state='unknown';await assert.rejects(h.run(c),{code:'APP_PENDING'});assert.equal(h.data.size,1);h.state='completed';h.binding='edited';await assert.rejects(h.run(c),{code:'APP_STALE'});assert.equal(h.applied,0);assert.equal(h.data.size,0);c.dispose();}
{const h=harness(),c=h.make();h.state='running';const controller=new AbortController();const running=c.run({},controller.signal,()=>{throw Error('local');});setTimeout(()=>controller.abort(new Error('stop')),5);await assert.rejects(running,/stop/);await new Promise(r=>setTimeout(r,2));assert.ok(h.packets.some(p=>p.method==='cancel'));assert.equal(h.applied,0);c.dispose();}
{const h=harness(),c=h.make();h.document.visibilityState='hidden';const controller=new AbortController();const running=c.run({},controller.signal,()=>{throw Error('local');});await new Promise(r=>setTimeout(r,8));assert.equal(h.packets.filter(p=>p.method==='status').length,0);h.document.visibilityState='visible';h.document.dispatchEvent(new Event('visibilitychange'));assert.equal(await running,'result');const count=h.packets.length;await new Promise(r=>setTimeout(r,8));assert.equal(h.packets.length,count,'no idle polling');c.dispose();}
console.log('Application bridge: absent/old app, version/capabilities/frame gates, durable ID, ACK loss/reload, unknown, stale source, cancellation, hidden suspension, private logs and no idle polling passed.');

// Real judgment adapter requires authenticated storage readback, never trusts
// a native completion string as an injection or skips the existing verifier.
for(const scenario of ['normal','missing-marker','edited-during-read','skip-clear','skip-retain']){
 const env=surface(),context={chat:[{mes:'PRIVATE_ROLEPLAY',is_user:true}]},records=new Map(),history=new Map();
 let job,stored,applied=0,verified=0,cleared=0;
 const deps={...env,getContext:()=>context,record:()=>records.get('room')||{preferences:{}},selectedWorld:()=>({id:'world'}),stateChatKey:()=> 'room',currentInputKey:()=> 'input',settings:{enabled:true,apiKey:'PRIVATE_KEY'},characterStore:{enabled:true,characters:[],npcs:[]},loadStateHistory:async()=>[],chatRecords:records,stateHistoryCache:history,STATE_HISTORY_LIMIT:20,storagePost:async()=>{if(scenario==='edited-during-read')context.chat[0].mes='edited';return {chat:stored,history:[]};},applyStoredInjection:async({validate})=>{validate();applied++;return {applied:true,inputKey:'input',sourceKey:'source',payloadChars:4};},clearInjection:async()=>{cleared++;},renderAll(){},updateStatus(){}};
 env.window.SceneReaderExecutionBridge={request:async p=>{
  if(p.method==='hello')return {protocol:APP_PROTOCOL,version:1,nonce:p.nonce,origin:p.origin,mainFrame:true,runtimeVersion:HUB_VERSION,scope:'account',capabilities:APP_CAPABILITIES};
  if(p.method==='submit'){job=p;assert.doesNotMatch(JSON.stringify(p),/PRIVATE_KEY/);stored={appExecutionV1:scenario==='missing-marker'?{}:{jobId:p.jobId,binding:p.binding,scope:p.scope},lastJudgment:{inputKey:'input',sourceKey:'source',payload:'test'}};}
  return {protocol:APP_PROTOCOL,version:1,scope:p.scope,jobId:p.jobId,binding:p.binding,state:p.method==='submit'?'accepted':scenario.startsWith('skip-')?'skipped':'completed',...(scenario.startsWith('skip-')?{disposition:scenario==='skip-clear'?'clear':'retain'}:{})};
 }};
 const app=createAppJudge(deps,{sourceRevisionKey:()=> 'source',verifyAppliedJudgment:async(run)=>{run.assert();verified++;}});
 const promise=app.run({},undefined,()=>{throw Error('unexpected browser fallback');});
 if(scenario==='normal'){assert.equal((await promise).payload,'test');assert.equal(applied,1);assert.equal(verified,1);assert.equal(records.get('room'),stored);}
 else if(scenario.startsWith('skip-')){assert.equal(await promise,undefined);assert.equal(cleared,scenario==='skip-clear'?1:0);assert.equal(applied,scenario==='skip-retain'?1:0);}
 else {await assert.rejects(promise,{code:scenario==='missing-marker'?'APP_PENDING':'APP_STALE'});assert.equal(applied,0);}
 app.dispose();assert.ok(job);
}
console.log('App judgment readback, marker/source checks, actual placement callback and retained verifier passed.');

// A cancellation acknowledged after reconnect must terminate reconciliation.
{const h=harness(),c=h.make();h.failSubmit=true;await assert.rejects(h.run(c));const [key,raw]=[...h.data][0];h.data.set(key,JSON.stringify({...JSON.parse(raw),cancelRequested:true}));h.failSubmit=false;assert.equal(await h.run(c),undefined);assert.equal(h.data.size,0);assert.equal(h.applied,0);c.dispose();}
