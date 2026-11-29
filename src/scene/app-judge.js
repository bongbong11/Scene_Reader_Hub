import {createAppExecution} from '../adapters/app-execution.js';
import {appError} from '../adapters/app-execution-protocol.js';
import {sha256Fallback} from '../shared/security.js';
import {HUB_VERSION} from '../version.js';
import {isMessageHidden} from '../context/visibility.js';
const copy=value=>JSON.parse(JSON.stringify(value));
export function createAppJudge(deps,{sourceRevisionKey,verifyAppliedJudgment}){
 async function snapshot(options={}){
  const context=deps.getContext(),base=deps.record(),rec=deps.emotionStorage?.view(base)||base,world=deps.selectedWorld(rec);
  const pending=options.pendingUserText??deps.document?.getElementById?.('send_textarea')?.value??'';
  if(options.recovered&&pending){const composer=deps.document?.getElementById?.('send_textarea')?.value||'';const lastUser=[...(context.chat||[])].reverse().find(m=>m.is_user);if(composer?composer!==pending:lastUser?.mes!==pending)throw appError('APP_STALE');}
  const messages=(context.chat||[]).map((m,index)=>({index,id:m.extra?.sceneReaderMessageId||m.send_date||null,mes:m.mes,is_user:m.is_user,hidden:isMessageHidden(m),swipe_id:m.swipe_id,extra:{ooc_chat:m.extra?.ooc_chat}}));
  const sourceKey=sourceRevisionKey(rec,world),inputKey=deps.currentInputKey(pending,options.cycleSalt||'');
  const identity={chatKey:deps.stateChatKey(),messages,sourceKey,inputKey,pending};
  const binding=sha256Fallback(JSON.stringify(identity));
  const baseline=copy(rec);
  const assertCurrent=()=>{const ctx=deps.getContext();const nowMessages=(ctx.chat||[]).map((m,index)=>({index,id:m.extra?.sceneReaderMessageId||m.send_date||null,mes:m.mes,is_user:m.is_user,hidden:isMessageHidden(m),swipe_id:m.swipe_id,extra:{ooc_chat:m.extra?.ooc_chat}}));const now={chatKey:deps.stateChatKey(),messages:nowMessages,sourceKey:sourceRevisionKey(baseline,deps.selectedWorld(deps.record())),inputKey:deps.currentInputKey(pending,options.cycleSalt||''),pending};if(sha256Fallback(JSON.stringify(now))!==binding)throw appError('APP_STALE');};
  const settings=Object.fromEntries(Object.entries(deps.settings).filter(([key])=>!/secret|password|api.?key|credential|access.?token/i.test(key)));
  return {binding,identity,assertCurrent,payload:copy({contract:1,runtimeVersion:HUB_VERSION,binding,identity,options:{force:Boolean(options.force),pendingUserText:pending,cycleSalt:options.cycleSalt||''},settings,independentEmotion:Boolean(deps.emotionStorage?.enabled(deps.stateChatKey())),record:rec,world,characters:deps.characterStore,history:await deps.loadStateHistory()})};
 }
 return createAppExecution({window:deps.window,document:deps.document,snapshot,report:deps.noteDiagnostic,
  apply:async(job,current,guard,status)=>{
   guard();
   const data=await deps.storagePost('bootstrap',{chatKey:current.identity.chatKey});
   const marker=data?.chat?.appExecutionV1,judgment=data?.chat?.lastJudgment;
   if(marker?.jobId!==job.jobId||marker.binding!==job.binding||marker.scope!==job.scope||(status?.state!=='skipped'&&(!judgment||judgment.inputKey!==current.identity.inputKey||judgment.sourceKey!==current.identity.sourceKey)))throw appError('APP_PENDING');
   if((await snapshot(current.payload.options)).binding!==job.binding)throw appError('APP_STALE');
   deps.chatRecords.set(current.identity.chatKey,deps.emotionStorage?.strip(data.chat,current.identity.chatKey)||data.chat);
   if(Array.isArray(data.history))deps.stateHistoryCache.set(current.identity.chatKey,data.history.slice(-deps.STATE_HISTORY_LIMIT));
   const validate=()=>{guard();current.assertCurrent();if(deps.stateChatKey()!==current.identity.chatKey)throw appError('APP_STALE');};
   if(status?.state==='skipped'){
    if(!['clear','retain'].includes(status.disposition))throw appError('APP_PENDING');
    if(status.disposition==='clear'){validate();await deps.clearInjection({chatKey:current.identity.chatKey,owns:()=>deps.stateChatKey()===current.identity.chatKey});return undefined;}
   }
   const receipt=await deps.applyStoredInjection({validate});validate();
   if(!receipt?.applied||receipt.inputKey!==judgment.inputKey||receipt.sourceKey!==judgment.sourceKey)throw appError('APP_STALE');
   await verifyAppliedJudgment({identity:current.identity.chatKey,assert:validate},judgment,receipt);
   deps.renderAll();deps.updateStatus('앱 판독 완료 · 주입 준비');
   return status?.state==='skipped'?undefined:judgment;
  }});
}
