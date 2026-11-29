import assert from 'node:assert/strict';
import {fixture} from './regression/audit-v012.mjs';
import {createSceneExecution} from '../src/scene/execution.js';
import {createHeadlessExecutor} from '../src/headless/executor.js';
import {sha256Fallback} from '../src/shared/security.js';
import {createSourceRevision} from '../src/context/source-revision.js';
import {HUB_VERSION} from '../src/version.js';
const originalDate=Date,originalRandom=Math.random;
globalThis.Date=class extends Date{constructor(...args){super(...(args.length?args:['2026-11-29T00:00:00Z']));}static now(){return 1795910400000;}};Math.random=()=>.2;
try{
 for(const paused of [false,true]){
  const requests=[[],[]],results=[];
  for(const native of [false,true]){
   let bindings;const f=fixture({sceneFactory:deps=>{bindings=deps;return createSceneExecution(deps);}});
   f.ctx.chat=[{is_user:true,mes:'A person enters the room.'}];
   f.sandbox.mockJev=async body=>{requests[Number(native)].push(JSON.parse(JSON.stringify(body)));return {answers:Object.fromEntries(Object.entries(body.questions).map(([key,q])=>[key,q.type==='noul'?{noul:0,confidence:1}:{choice:key==='scene_status'?(paused?'explicit_begin':'ordinary'):key==='scene_evidence'?(Object.keys(q.criteria||{}).find(x=>x!=='none')||'none'):q.criteria?.none?'none':q.criteria?.no?'no':Object.keys(q.criteria||{})[0],confidence:1}]))};};
   f.run('record(true);record().preferences.newGenerationEnabled=false;callJev=mockJev;');
   if(!native){results.push(JSON.parse(JSON.stringify(await f.run('runJudge({force:true})'))));continue;}
   let stored={chat:JSON.parse(JSON.stringify(f.run('record()'))),history:[]},writes=0,valid=true;
   const input={contract:1,runtimeVersion:HUB_VERSION,identity:{chatKey:bindings.stateChatKey(),inputKey:bindings.currentInputKey('',''),sourceKey:createSourceRevision(bindings).sourceRevisionKey(stored.chat,bindings.selectedWorld(stored.chat))},options:{force:true},record:stored.chat,history:[]};input.binding=sha256Fallback(JSON.stringify(input.identity));
   const job={jobId:'test',scope:'synthetic',binding:input.binding,input};
   const storage={read:async()=>structuredClone(stored),guard:async()=>valid,compareAndCommit:async x=>{assert.ok(valid);assert.deepEqual(x.expected,stored);stored={chat:x.chat,history:x.history};writes++;}};
   f.sandbox.document={getElementById(){throw Error('DOM access prohibited');}};
   f.sandbox.window.SceneReaderExecutionBridge={request(){throw Error('Recursive bridge delegation prohibited');}};
   const executor=createHeadlessExecutor({createBindings:async()=>bindings,storage});
   const [a,b]=await Promise.all([executor.execute(job),executor.execute(job)]);
   assert.equal(a,b,'one in-process job');assert.equal(a.state,'completed');assert.ok(writes);
   assert.equal(stored.chat.appExecutionV1.binding,job.binding);results.push(stored.chat.lastJudgment);
   const before=requests[1].length;assert.equal((await executor.execute(job)).state,'completed');assert.equal(requests[1].length,before,'stored completion never reruns models');
   await assert.rejects(executor.execute({...job,input:{...input,runtimeVersion:'wrong'}}),{code:'APP_VERSION_MISMATCH'});
   const beforeWrites=writes,originalJev=f.sandbox.mockJev;f.sandbox.changedJev=async(...args)=>{const result=await originalJev(...args);valid=false;return result;};f.run('callJev=changedJev;');await assert.rejects(executor.execute({...job,jobId:'changed-during-model'}),{code:'APP_STALE'});assert.equal(writes,beforeWrites,'source change during model response cannot publish');
   valid=false;await assert.rejects(executor.execute({...job,jobId:'stale'}),{code:'APP_STALE'});
  }
  assert.equal(results[0].sceneIntimacy.route,paused?'paused':'normal');
  assert.deepEqual(requests[1].slice(0,requests[0].length),requests[0],'same model questions');
  assert.deepEqual(JSON.parse(JSON.stringify(results[1])),results[0],'same full judgment and assembled payload');
 }
 for(const mode of ['ooc','empty','cancel']){
  let bindings;const f=fixture({sceneFactory:d=>{bindings=d;return createSceneExecution(d);}});
  f.ctx.chat=mode==='empty'?[]:[{is_user:true,mes:mode==='ooc'?'(OOC: Explain briefly.)':'A person enters the room.'}];
  f.run('record(true);record().preferences.newGenerationEnabled=false;');
  const controller=new AbortController();let calls=0,writes=0;
  f.sandbox.stopJev=async()=>{calls++;controller.abort();return {answers:{}};};f.run('callJev=stopJev;');
  let stored={chat:JSON.parse(JSON.stringify(f.run('record()'))),history:[]};
  const input={contract:1,runtimeVersion:HUB_VERSION,identity:{chatKey:bindings.stateChatKey(),inputKey:bindings.currentInputKey('',''),sourceKey:createSourceRevision(bindings).sourceRevisionKey(stored.chat,bindings.selectedWorld(stored.chat))},record:stored.chat,history:[],options:{force:true}};input.binding=sha256Fallback(JSON.stringify(input.identity));
  const executor=createHeadlessExecutor({createBindings:async()=>bindings,storage:{guard:async()=>!controller.signal.aborted,read:async()=>structuredClone(stored),compareAndCommit:async x=>{writes++;stored={chat:x.chat,history:x.history};}}});
  f.sandbox.document={getElementById(){throw Error('DOM prohibited');}};
  const pending=executor.execute({jobId:mode,scope:'synthetic',binding:input.binding,input},{signal:controller.signal});
  if(mode==='cancel'){await assert.rejects(pending,{code:'APP_CANCELLED'});assert.equal(writes,0);assert.equal(calls,1);}
  else if(mode==='empty'){await assert.rejects(pending,{code:'HEADLESS_EXECUTION_FAILED'});assert.equal(writes,0);assert.equal(calls,0);}
  else {const status=await pending;assert.equal(status.state,'skipped');assert.equal(status.disposition,'clear');assert.equal(calls,0);assert.equal(stored.chat.appExecutionV1.state,'skipped');}
 }
 console.log('Headless full-pipeline parity: normal/paused, no DOM or bridge recursion, same questions/results, CAS/readback, duplicate completion, version rejection and stale-source guard passed.');
}finally{globalThis.Date=originalDate;Math.random=originalRandom;}
