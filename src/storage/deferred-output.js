import {digest} from './shared-document.js';
import {messageSnapshot} from '../context/message-identity.js';
import {collectMainOutputState} from '../character/state-main-output.js';
import {outputHash,postOutputError as fail} from '../headless/post-output-contract.js';
import {HUB_VERSION} from '../version.js';

const fields=['progressionState','pendingPlan','nonRpOutputIndices','characterStateEvents','characterStateCapture','continuity','pendingContinuityCandidates','repetitionGuard','auxiliaryStateV1','lastReasonerSource','lastContinuityTrace','continuityDiagnosticsV1'];
const fingerprint=value=>digest(value??null),clone=value=>structuredClone(value);
const emotionFields=value=>({characterStateEvents:value?.characterStateEvents||[],characterStateCapture:value?.characterStateCapture||null});
export function createDeferredResult(job,request){
 const before=job.input.record,after=request.chat;
 const changed=Object.keys({...before,...after}).filter(key=>fingerprint(before[key])!==fingerprint(after[key]));
 if(changed.some(key=>!fields.includes(key)))throw fail('DEFERRED_UNEXPECTED_CHANGE');
 return {contract:1,runtimeVersion:HUB_VERSION,operation:'post-output-deferred-v1',jobId:job.jobId,scope:job.scope,binding:job.binding,identity:clone(job.input.identity),
  source:messageSnapshot(job.input.context.chat),settingsHash:digest(job.input.settings),charactersHash:digest(job.input.characterStore),independentEmotion:job.input.independentEmotion,
  changes:changed.map(key=>({key,before:fingerprint(before[key]),after:fingerprint(after[key]),...(Object.hasOwn(after,key)?{value:clone(after[key])}:{remove:true})})),
  history:{before:fingerprint(job.input.history||[]),after:fingerprint(request.history),value:clone(request.history)},
  ...(request.emotion?{emotion:{before:fingerprint(emotionFields(job.input.emotionSnapshot?.data)),after:fingerprint(emotionFields(request.emotion)),value:clone(emotionFields(request.emotion))}}:{}),
  output:clone(request.output),results:clone(request.results)};
}

// Foreground application uses the ordinary saveSession/emotion restoration path.
// It merges collector-owned fields, never replaces settings or character files.
export function createDeferredOutputApplication(deps){
 const active=new Map();
 function apply(bundle){
  const key=bundle?.jobId,existing=active.get(key);
  if(existing)return existing.binding===bundle.binding&&existing.scope===bundle.scope?existing.promise:Promise.reject(fail('APP_INPUT_MISMATCH'));
  const promise=run(bundle).finally(()=>active.delete(key));active.set(key,{binding:bundle?.binding,scope:bundle?.scope,promise});return promise;
 }
 async function run(bundle){
  if(bundle?.contract!==1||bundle.runtimeVersion!==HUB_VERSION||bundle.operation!=='post-output-deferred-v1'||!Array.isArray(bundle.changes)||!Array.isArray(bundle.source)||bundle.changes.some(item=>!fields.includes(item.key)))throw fail('APP_INPUT_MISMATCH');
  if(new Set(bundle.changes.map(item=>item.key)).size!==bundle.changes.length||outputHash(JSON.stringify(bundle.identity))!==bundle.binding)throw fail('APP_INPUT_MISMATCH');
  const busy=()=>deps.hub?.snapshot().state.status==='running'||Boolean(deps.pendingGenerationType);
  if(busy())return {state:'pending'};
  const chatKey=deps.stateChatKey(),identity=bundle.identity;
  if(!identity||identity.chatKey!==chatKey)return {state:'discarded'};
  const context=deps.getContext(),chat=context.chat||[],index=chat.findIndex(message=>(message.extra?.sceneReaderMessageId||message.send_date)===identity.messageId),message=chat[index];
  const valid=()=>{
   if(chatKey!==deps.stateChatKey()||deps.getContext().chat!==chat||chat[index]!==message||!message||(message.swipe_id??0)!==identity.swipeId)return false;
   if(digest(deps.settings)!==bundle.settingsHash||digest(deps.characterStore)!==bundle.charactersHash||Boolean(deps.emotionStorage?.enabled(chatKey))!==bundle.independentEmotion)return false;
   const hash=outputHash(message.mes);if(hash!==identity.rawOutputHash&&hash!==bundle.output.cleanHash)return false;
   const snapshot=messageSnapshot(chat);
   if(snapshot.length<bundle.source.length||snapshot.slice(bundle.source.length).some(item=>item.role!=='user'))return false;
   const expected=clone(bundle.source);if(hash===bundle.output.cleanHash&&expected[index])expected[index].fingerprint=snapshot[index]?.fingerprint;
   return fingerprint(snapshot.slice(0,expected.length))===fingerprint(expected);
  };
  if(!valid())return {state:'discarded'};
  if(outputHash(bundle.output.text)!==bundle.output.cleanHash||bundle.output.rawHash!==identity.rawOutputHash)throw fail('APP_INPUT_MISMATCH');
  if(outputHash(message.mes)===identity.rawOutputHash&&collectMainOutputState(message.mes,[]).text!==bundle.output.text)throw fail('APP_INPUT_MISMATCH');
  await deps.waitForOutputChanges();if(!valid())return {state:'discarded'};
  const current=deps.record(),history=await deps.loadStateHistory(chatKey),emotion=emotionFields(deps.emotionStorage?.state(current)||current);
  const match=(value,patch)=>[patch.before,patch.after].includes(fingerprint(value));
  if(!current||bundle.changes.some(patch=>!match(current[patch.key],patch))||!match(history,bundle.history)||bundle.emotion&&!match(emotion,bundle.emotion))return {state:'discarded'};
  const next=clone(current);let changed=false;
  for(const patch of bundle.changes){if(fingerprint(current[patch.key])!==patch.after)changed=true;if(patch.remove)delete next[patch.key];else next[patch.key]=clone(patch.value);if(fingerprint(next[patch.key])!==patch.after)throw fail('APP_INPUT_MISMATCH');}
  if(fingerprint(bundle.history.value)!==bundle.history.after)throw fail('APP_INPUT_MISMATCH');
  changed ||= fingerprint(history)!==bundle.history.after;
  if(bundle.emotion){if(fingerprint(bundle.emotion.value)!==bundle.emotion.after)throw fail('APP_INPUT_MISMATCH');changed ||= fingerprint(emotion)!==bundle.emotion.after;Object.assign(next,clone(bundle.emotion.value));}
  if(!valid())return {state:'discarded'};
  if(busy())return {state:'pending'};
  if(changed)await deps.saveSession(chatKey,next,bundle.history.value);
  if(!valid())return {state:'discarded'};
  // Same in-memory metadata cleanup as the ordinary output event.
  const raw=message.mes;message.mes=bundle.output.text;if(message.swipes?.[identity.swipeId]===raw)message.swipes[identity.swipeId]=bundle.output.text;
  deps.messageSnapshots.set(chatKey,messageSnapshot(chat));deps.renderAll();
  return {state:'applied'};
 }
 return {apply};
}
