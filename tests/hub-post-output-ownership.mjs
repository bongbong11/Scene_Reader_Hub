import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createPostOutputOwnership,POST_OUTPUT_CAPABILITIES} from '../src/adapters/post-output-ownership.js';
import {APP_PROTOCOL,APP_CAPABILITIES} from '../src/adapters/app-execution-protocol.js';
import {HUB_VERSION} from '../src/version.js';
import {createOutputEvents} from '../src/lifecycle/output.js';
import {messageSnapshot} from '../src/context/message-identity.js';
import {stableFingerprint} from '../src/decision/policy.js';
function surface(){
 const packets=[],data=new Map(),window={location:{origin:'https://example.invalid',protocol:'https:'},crypto:{randomUUID},localStorage:{getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value)}};window.self=window;window.top=window;
 let owner='native',supported=true,lose=false,onClaim=()=>{};
 window.SceneReaderExecutionBridge={request:async packet=>{packets.push(packet);if(packet.method==='hello')return {protocol:APP_PROTOCOL,version:1,runtimeVersion:HUB_VERSION,scope:'synthetic',nonce:packet.nonce,origin:packet.origin,mainFrame:true,capabilities:[...APP_CAPABILITIES,...(supported?POST_OUTPUT_CAPABILITIES:[])]};if(packet.method==='output-claim'){await onClaim();if(lose)throw Error('PRIVATE_BODY');return {protocol:APP_PROTOCOL,version:1,runtimeVersion:HUB_VERSION,scope:packet.scope,...packet.identity,owner,leaseId:'lease'};}return {ok:true};}};
 return {window,packets,set owner(value){owner=value;},set supported(value){supported=value;},set lose(value){lose=value;},set onClaim(value){onClaim=value;}};
}
const target={chatKey:'room',message:{mes:'PRIVATE_BODY',swipe_id:0,extra:{sceneReaderMessageId:'reply'}},outputIndex:1};
{const h=surface();delete h.window.SceneReaderExecutionBridge;assert.equal((await createPostOutputOwnership(h)(target)).local,true);assert.equal(h.packets.length,0);}
{const h=surface();delete h.window.SceneReaderExecutionBridge;Object.defineProperty(h.window,'localStorage',{get(){throw Error('Unavailable');}});assert.equal((await createPostOutputOwnership(h)(target)).local,true);}
{const h=surface();h.supported=false;assert.equal((await createPostOutputOwnership(h)(target)).local,true);assert.equal(h.packets.length,1);}
{const h=surface();h.window.top={};assert.equal((await createPostOutputOwnership(h)(target)).local,true);assert.equal(h.packets.length,0);}
{const h=surface();assert.equal((await createPostOutputOwnership(h)(target)).local,false);assert.ok(!JSON.stringify(h.packets).includes('PRIVATE_BODY'));}
{const h=surface();h.lose=true;const logs=[];await assert.rejects(createPostOutputOwnership({...h,report:(...value)=>logs.push(value)})(target),{code:'APP_PENDING'});assert.ok(!JSON.stringify(logs).includes('PRIVATE_BODY'));assert.equal(h.packets.filter(p=>p.method==='output-claim').length,1);}
{const h=surface();await createPostOutputOwnership(h)(target);delete h.window.SceneReaderExecutionBridge;await assert.rejects(createPostOutputOwnership(h)(target),{code:'APP_PENDING'});}
console.log('Legacy direct-commit ownership adapter checks passed.');
