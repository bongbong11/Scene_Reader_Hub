import assert from 'node:assert/strict';
import {createHeadlessPostOutputExecutor} from '../src/headless/post-output-executor.js';
import {createPostOutputStorage} from '../src/headless/post-output-storage.js';
import {outputHash,POST_OUTPUT_OPERATION} from '../src/headless/post-output-contract.js';
import {HUB_VERSION} from '../src/version.js';

const copy=value=>structuredClone(value);
export function setup({profile=false,continuity=true,independent=true,enabled=true,paused=false,mode='rp',partial=false,failEmotion=false,failSession=false,vault=false}={}){
 const text='Aster answers calmly.'+(profile?'':'\n[[SR_STATE]]\nC0|a10|c80|anger0|joy25|fear0|sadness0|shame0|interest20\n[[/SR_STATE]]');
 const context={chat:[{is_user:true,mes:'Please explain.',extra:{sceneReaderMessageId:'user'}},{is_user:false,mes:text,swipe_id:0,extra:{sceneReaderMessageId:'reply'}}]};
 const record={preferences:{profileEmotionJudgment:profile},characterStateEvents:[],pendingPlan:{inputKey:'input'},lastJudgment:{inputKey:'input',payload:'Synthetic preparation'},appExecutionV1:{jobId:'prior-preparation',binding:'prior',scope:'synthetic',state:'completed'}};
 const cycle={chatKey:'room',mode,startedAt:'2026-01-01T00:00:00Z',inputKey:'input',stateRoster:[{id:'a',code:'C0',name:'Aster',trackArousal:true}],stateCollectorMode:profile?'profile-output':'main-output',stateCaptureEnabled:!profile,stateCollectionPaused:paused};
 const identity={origin:'https://example.invalid',chatKey:'room',generationId:'generation',messageId:'reply',messageRevision:1,contextRevision:'context',settingsRevision:'settings',preparationSource:'app',preparationJobId:'prior-preparation',preparationReceipt:'prior',swipeId:0,rawOutputHash:outputHash(text)};
 const input={contract:1,runtimeVersion:HUB_VERSION,operation:POST_OUTPUT_OPERATION,identity,rawOutput:text,completion:{state:'completed',source:'authenticated-host',finishReason:'stop',receipt:'completed-receipt'},context,record,history:[],settings:{enabled,continuityEnabled:continuity,reasonerProfileId:'synthetic'},characterStore:{enabled:true,characters:[{id:'a',name:'Aster'}],npcs:[]},cycle,independentEmotion:independent,integrations:[]};
 input.binding=outputHash(JSON.stringify(identity));const job={jobId:'output',scope:'synthetic',binding:input.binding,input};
 let saved={chat:copy(record),history:[],storageV2:{active:true,revision:1}},emotion={data:{characterStateEvents:[],characterStateCapture:null},revision:1},output={text,revision:1},valid=true,terminal=null,claimed=false,calls=[],writes=0,onRequest=()=>{};
 const lease={current:async()=>valid,run:async(request,fn)=>{request.signal?.throwIfAborted();if(!valid)throw Object.assign(Error('stale'),{code:'APP_STALE'});return fn();}};
 const session={read:async()=>copy(saved),compareAndCommit:async request=>{assert.deepEqual(request.expected.chat,saved.chat);assert.equal(request.expected.storageV2.revision,saved.storageV2.revision);if(failSession)throw Error('synthetic');saved={chat:copy(request.chat),history:copy(request.history),storageV2:{active:true,revision:saved.storageV2.revision+1}};writes++;}};
 const storage=createPostOutputStorage({session,lease,
  output:{read:async()=>copy(output),compareAndCommit:async request=>{assert.deepEqual(request.expected,output);output={text:request.text,revision:output.revision+1};writes++;}},
  emotions:independent?{read:async()=>copy(emotion),compareAndCommit:async request=>{assert.deepEqual(request.expected,emotion);if(failEmotion)throw Error('synthetic');emotion={data:copy(request.data),revision:emotion.revision+1};writes++;}}:undefined,
  ledger:{claim:async()=>{if(terminal)return {state:'terminal',status:copy(terminal)};if(claimed)return {state:'running'};claimed=true;return {state:'owned'};},recordReceipt:async request=>{assert.ok(request.receipt);},finish:async request=>{terminal=copy(request.status);}},
 });
 if(vault)input.integrations=[{name:'vault',version:'0.1.0'}];
 const executor=createHeadlessPostOutputExecutor({storage,integrations:vault?{vault:{version:'0.1.0',isEnabled:()=>true,beginAnalysis:()=>({token:'audit',system:'Audit',input:{},count:1}),analysisCurrent:()=>true,commitAnalysis:async()=>{if(vault==='failed')throw Error('PRIVATE_BODY');return {status:'succeeded'};}}}:{},createBindings:async()=>({getContext:()=>{throw Error('Visible context prohibited');},connectionRequestService:{},requestWithConnectionProfile:async(service,id,system,body)=>{calls.push({system,body});await onRequest();return {result:system.includes('current_situation')?{current_situation:'They are talking.',...(partial?{}:{remaining_effects:'No unresolved pressure.'})}:{states:[{code:'C0',a:10,c:80,anger:0,joy:25,fear:0,sadness:0,shame:0,interest:20}]}};}})});
 return {executor,job,get saved(){return saved;},get emotion(){return emotion;},get output(){return output;},get calls(){return calls;},get writes(){return writes;},set valid(value){valid=value;},set onRequest(value){onRequest=value;}};
}
for(const profile of [false,true])for(const continuity of [false,true])for(const independent of [false,true]){
 const f=setup({profile,continuity,independent});const [a,b]=await Promise.all([f.executor.execute(f.job),f.executor.execute(f.job)]);
 assert.equal(a,b);assert.equal(a.state,'completed');assert.equal(a.results.emotion.state,'completed');assert.equal(a.results.continuity.state,continuity?'completed':'skipped');
 assert.equal(f.calls.length,Number(profile)+Number(continuity));assert.ok(a.receipts.session.verified);
 const emotions=independent?f.emotion.data:f.saved.chat;assert.equal(emotions.characterStateEvents.at(-1).states[0].values.joy,25);
 if(independent)assert.equal(f.saved.chat.characterStateEvents,undefined);
 assert.equal(f.saved.chat.appExecutionV1.jobId,'prior-preparation');
 if(!profile){assert.equal(f.output.text,'Aster answers calmly.');assert.notEqual(a.receipts.output.rawHash,a.receipts.output.cleanHash);}
 const count=f.calls.length;assert.equal((await f.executor.execute(f.job)).state,'completed');assert.equal(f.calls.length,count,'terminal duplicate never calls models');
}
for(const options of [{enabled:false},{paused:true,continuity:false},{mode:'ooc_skip',continuity:false}]){
 const f=setup(options),result=await f.executor.execute(f.job);assert.equal(result.results.emotion.state,'skipped');assert.equal(f.calls.length,0);
}
{
 const f=setup({profile:true,partial:true});const result=await f.executor.execute(f.job);assert.equal(result.state,'partial');assert.equal(result.results.emotion.state,'completed');assert.equal(result.results.continuity.state,'partial');assert.equal(f.calls.length,2);
}
for(const options of [{failEmotion:true},{failSession:true}]){
 const f=setup({profile:true,...options}),result=await f.executor.execute(f.job);assert.equal(result.state,'partial');
 assert.equal(result.results.emotion.state,options.failEmotion?'failed':'completed');assert.equal(result.results.continuity.state,options.failSession?'failed':'completed');
}
for(const vault of [true,'failed']){
 const f=setup({vault}),result=await f.executor.execute(f.job);assert.equal(result.results.vault.state,vault==='failed'?'failed':'completed');assert.equal(result.state,vault==='failed'?'partial':'completed');
}
{
 const f=setup({profile:true});f.onRequest=()=>{f.valid=false;};await assert.rejects(f.executor.execute(f.job),{code:'APP_STALE'});assert.equal(f.writes,0);
}
{
 const f=setup({profile:true}),controller=new AbortController();f.onRequest=()=>controller.abort();await assert.rejects(f.executor.execute(f.job,{signal:controller.signal}),{code:'APP_CANCELLED'});assert.equal(f.writes,0);
}
{
 const f=setup({profile:true});let release,finished=false;const gate=new Promise(resolve=>{release=resolve;});f.onRequest=()=>gate;
 const pending=f.executor.execute(f.job).then(value=>{finished=true;return value;});await new Promise(resolve=>setImmediate(resolve));assert.equal(finished,false);assert.equal(f.writes,0,'registration is not terminal completion');release();await pending;assert.equal(finished,true);
}
{
 const f=setup();const bad=copy(f.job);bad.input.runtimeVersion='old';await assert.rejects(f.executor.execute(bad),{code:'APP_VERSION_MISMATCH'});
 bad.input.runtimeVersion=HUB_VERSION;bad.input.rawOutput='Changed';await assert.rejects(f.executor.execute(bad),{code:'APP_OUTPUT_NOT_COMPLETE'});assert.equal(f.writes,0);
}
{
 const f=setup({continuity:false});const message=f.job.input.context.chat[1];
 f.job.input.cycle.stateCaptureEnabled=false;
 const result=await f.executor.execute(f.job);assert.equal(result.results.emotion.state,'skipped');assert.equal(f.calls.length,0,'missing main capture never calls the profile collector');assert.ok(!f.output.text.includes('[[SR_STATE]]'));
}
{
 const f=setup();f.job.input.context.chat[1].is_hidden=true;
 const result=await f.executor.execute(f.job);assert.equal(result.results.emotion.state,'skipped');assert.equal(result.results.continuity.state,'skipped');assert.equal(f.calls.length,0);
}
for(const change of [input=>{input.context.chat[1].swipe_id=1;},input=>{input.context.chat.splice(1,1);},input=>{input.cycle.chatKey='another-room';}]){
 const f=setup();change(f.job.input);await assert.rejects(f.executor.execute(f.job),{code:'APP_INPUT_MISMATCH'});assert.equal(f.calls.length,0);assert.equal(f.writes,0);
}
{
 const f=setup();f.job.input.identity.preparationSource='browser';f.job.input.identity.preparationReceipt=outputHash(JSON.stringify(f.job.input.record.lastJudgment));f.job.binding=f.job.input.binding=outputHash(JSON.stringify(f.job.input.identity));assert.equal((await f.executor.execute(f.job)).state,'completed');
}
{
 const f=setup();f.job.input.record.appExecutionV1.state='prepared';await assert.rejects(f.executor.execute(f.job),{code:'APP_INPUT_MISMATCH'});assert.equal(f.writes,0);
}
console.log('Post-output runtime: both emotion modes, continuity/settings combinations, independent storage, full completion, partial save, duplicate, version, cancel and stale-source guards passed.');
