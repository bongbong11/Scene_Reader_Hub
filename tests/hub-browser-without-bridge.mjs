import assert from 'node:assert/strict';
import {createOutputEvents as beforeBridge} from './fixtures/output-before-app.mjs';
import {createOutputEvents} from '../src/lifecycle/output.js';
import {createDeferredPostOutputBridge} from '../src/adapters/deferred-post-output.js';
import {collectMainOutputState} from '../src/character/state-main-output.js';
import {latestStateForChat,storeStateEvent} from '../src/character/state-contract.js';
import {messageSnapshot} from '../src/context/message-identity.js';
import {stableFingerprint} from '../src/decision/policy.js';

async function run(factory,{profile,independent,mode,paused,cache}){
 const window={location:{origin:'https://example.invalid',protocol:'https:'}};window.self=window;window.top=window;
 let cacheReads=0,listeners=0;
 Object.defineProperty(window,'localStorage',{get(){cacheReads++;if(cache==='denied')throw Error('Unavailable');return {getItem(){return 'malformed previous app state';}};}});
 window.addEventListener=()=>listeners++;
 const context={chat:[{is_user:true,mes:'A question.'},{is_user:false,mes:'A reply.\n[[SR_STATE]]\nC0|a0|c90|anger0|joy10|fear0|sadness0|shame0|interest10\n[[/SR_STATE]]',swipe_id:0}]};
 const record={preferences:{},pendingPlan:{inputKey:'input'}},emotion={},events=[],profileTask=new Promise(()=>{});
 const cycle={chatKey:'room',mode,startedAt:'time',inputKey:'input',stateRoster:[{id:'person',code:'C0',name:'Character',trackArousal:true}],stateCollectorMode:profile?'profile-output':'main-output',stateCaptureEnabled:!profile,stateCollectionPaused:paused};
 const deps={window,getContext:()=>context,stateChatKey:()=> 'room',settings:{enabled:mode!=='disabled'},record:()=>record,activeGenerationCycle:cycle,pendingGenerationType:'normal',generationMode:mode,
  STATE_COLLECTOR_MODE:cycle.stateCollectorMode,collectMainOutputState,storeStateEvent,latestStateForChat,messageSnapshot,stableFingerprint,messageSnapshots:new Map(),
  emotionStorage:{state:()=>independent?emotion:record,enabled:()=>independent,save:async()=>events.push('emotion-save')},
  scheduleProfileStateCollection:()=>{events.push('profile');return profileTask;},persistChat:async()=>events.push('session-save'),renderAll:()=>{},noteDiagnostic:()=>{},updateStatus:()=>{},updateActivity:()=>{},clearInjection:async()=>events.push('clear'),
  analysis:{cancellationToken:0,observe:async()=>events.push('continuity-register'),queue:()=>{throw Error('Browser must not wait for full collection');}}};
 const bridge=createDeferredPostOutputBridge(deps);bridge.init();assert.equal(bridge.resume(),undefined);
 let timer;try{await Promise.race([factory(deps,{claimOutput:bridge.claim}).onCharacterMessageReceived(1),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Unmodified browser path waited for a detached task')),1000);})]);}finally{clearTimeout(timer);}
 assert.equal(cacheReads,0);assert.equal(listeners,0);
 return JSON.parse(JSON.stringify({context,record,emotion,events,pendingGenerationType:deps.pendingGenerationType,generationMode:deps.generationMode,cycle:deps.activeGenerationCycle}));
}
let scenarios=0;
for(const profile of [false,true])for(const independent of [false,true])for(const mode of ['rp','ooc_skip','disabled'])for(const paused of [false,true])for(const cache of ['denied','malformed']){
 const options={profile,independent,mode,paused,cache};
 assert.deepEqual(await run(createOutputEvents,options),await run(beforeBridge,options),JSON.stringify(options));scenarios++;
}
console.log(`No-app browser parity: ${scenarios} cases match pre-bridge behavior; no bridge-storage reads/listeners/waits, both emotion paths, independent storage, OOC, disabled and paused modes.`);
