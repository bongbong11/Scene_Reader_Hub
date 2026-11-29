import {HUB_VERSION} from '../version.js';
export const APP_PROTOCOL='scene-reader.execution';
export const APP_CAPABILITIES=['durable-jobs','idempotent-submit','status-query','explicit-cancel','judge-runtime-v1','guarded-cas-commit','headless-postprocess','origin-main-frame'];
export const appError=code=>Object.assign(new Error({APP_PENDING:'앱 판독 접수 여부 또는 결과를 확인 중입니다. 브라우저에서 중복 실행하지 않습니다.',APP_STALE:'앱 판독의 원본이 변경되어 결과를 적용하지 않았습니다.',APP_FAILED:'앱 판독이 실패했습니다. 작업 상태를 확인한 뒤 다시 판독하세요.',APP_CANCEL_PENDING:'앱 판독 취소 확인 중입니다.',APP_STORAGE:'앱 작업 정보를 보관하지 못해 시작하지 않았습니다.'}[code]||'앱 판독 응답을 확인하지 못했습니다.'),{code});
export function supportedApp(value,origin,nonce){return value?.protocol===APP_PROTOCOL&&value.version===1&&value.nonce===nonce&&value.origin===origin&&value.mainFrame===true&&value.runtimeVersion===HUB_VERSION&&typeof value.scope==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value.scope)&&APP_CAPABILITIES.every(c=>value.capabilities?.includes(c));}
export function validateAppStatus(value,job){
 if(value?.protocol!==APP_PROTOCOL||value.version!==1||value.jobId!==job.jobId||value.binding!==job.binding||value.scope!==job.scope||!['accepted','running','completed','skipped','failed','cancelled','unknown'].includes(value.state))throw appError('APP_PENDING');
 return value;
}
