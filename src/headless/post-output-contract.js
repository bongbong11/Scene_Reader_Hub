import {HUB_VERSION} from '../version.js';
import {sha256Fallback as hash} from '../shared/security.js';
import {stateCollectorMode} from '../character/state-collector.js';

export const POST_OUTPUT_OPERATION='post-output-v1';
export const postOutputError=code=>Object.assign(new Error(({APP_PENDING:'답변 후 수집의 작업 상태를 확인 중입니다. 중복 실행하지 않습니다.',APP_STALE:'답변이나 설정이 변경되어 수집 결과를 적용하지 않았습니다.',APP_STORAGE:'답변 후 수집의 작업 정보를 보관하지 못했습니다.',APP_CANCELLED:'답변 후 수집이 취소되었습니다.',APP_VERSION_MISMATCH:'앱과 확장의 실행 버전이 맞지 않습니다.',APP_OUTPUT_NOT_COMPLETE:'수집할 원본 답변의 완료 상태를 확인하지 못했습니다.'})[code]||'답변 후 수집을 확인하지 못했습니다.'),{code});
export const outputHash=text=>hash(String(text));
export function validatePostOutputJob(job){
 const input=job?.input,identity=input?.identity;
 if(input?.runtimeVersion!==HUB_VERSION)throw postOutputError('APP_VERSION_MISMATCH');
 if(input.contract!==1||input.operation!==POST_OUTPUT_OPERATION||!identity||!['jobId','scope'].every(key=>typeof job[key]==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(job[key])))throw postOutputError('APP_INPUT_MISMATCH');
 if(!identity.origin||!identity.chatKey||!identity.generationId||!identity.messageId||identity.messageRevision==null||identity.contextRevision==null||identity.settingsRevision==null||!Number.isInteger(identity.swipeId)||identity.swipeId<0)throw postOutputError('APP_INPUT_MISMATCH');
 if(typeof input.rawOutput!=='string'||identity.rawOutputHash!==outputHash(input.rawOutput)||!input.completion?.receipt||input.completion.state!=='completed'||!input.completion.source||!input.completion.finishReason)throw postOutputError('APP_OUTPUT_NOT_COMPLETE');
 if(job.binding!==input.binding||job.binding!==hash(JSON.stringify(identity)))throw postOutputError('APP_INPUT_MISMATCH');
 if(!Array.isArray(input.context?.chat)||!input.record||!input.settings||!input.characterStore||!input.cycle?.startedAt||typeof input.independentEmotion!=='boolean')throw postOutputError('APP_INPUT_MISMATCH');
 if(input.cycle.mode==='rp'&&(!identity.preparationJobId||!identity.preparationReceipt||!Array.isArray(input.cycle.stateRoster)||!['main-output','profile-output'].includes(input.cycle.stateCollectorMode)||typeof input.cycle.stateCaptureEnabled!=='boolean'||typeof input.cycle.stateCollectionPaused!=='boolean'))throw postOutputError('APP_INPUT_MISMATCH');
 const index=input.context.chat.findIndex(message=>(message.extra?.sceneReaderMessageId||message.send_date)===identity.messageId);
 const message=input.context.chat[index];
 if(index<0||input.context.chat.filter(message=>(message.extra?.sceneReaderMessageId||message.send_date)===identity.messageId).length!==1||message.mes!==input.rawOutput||(message.swipe_id??0)!==identity.swipeId)throw postOutputError('APP_INPUT_MISMATCH');
 if((input.cycle.chatKey&&input.cycle.chatKey!==identity.chatKey)||(input.cycle.mode==='rp'&&input.cycle.stateCollectorMode!==stateCollectorMode(input.record.preferences))||!Array.isArray(input.integrations))throw postOutputError('APP_INPUT_MISMATCH');
 if(![input.settings.enabled,input.settings.continuityEnabled,input.characterStore.enabled].every(value=>typeof value==='boolean')||!['rp','disabled','ooc_skip','ooc_debug','error'].includes(input.cycle.mode))throw postOutputError('APP_INPUT_MISMATCH');
 if(input.cycle.mode==='rp'){
  const judgment=input.record.lastJudgment,marker=input.record.appExecutionV1;
  if(!judgment||judgment.inputKey!==input.cycle.inputKey)throw postOutputError('APP_INPUT_MISMATCH');
  if(identity.preparationSource==='app'){
   if(marker?.jobId!==identity.preparationJobId||marker?.scope!==job.scope||marker?.state!=='completed'||marker?.binding!==identity.preparationReceipt)throw postOutputError('APP_INPUT_MISMATCH');
  }else if(identity.preparationSource!=='browser'||identity.preparationReceipt!==outputHash(JSON.stringify(judgment)))throw postOutputError('APP_INPUT_MISMATCH');
 }
 return {input,index};
}
