const result=(state,reasonCode)=>({state,...(reasonCode?{reasonCode}:{})});
export function emotionResult(capture){
 if(!capture)return result('skipped','NO_CAPTURE');
 const code=capture.errorKind||capture.skipReason;
 if(['collected','empty'].includes(capture.status))return result('completed');
 if(['incomplete','partial'].includes(capture.status))return result('partial',code||'EMOTION_PARTIAL');
 if(['paused','skipped'].includes(capture.status))return result('skipped',code||'COLLECTION_PAUSED');
 if(capture.status==='cancelled')return result('cancelled',code);
 if(capture.status==='collecting')return result('unknown','EMOTION_UNSETTLED');
 return result('failed',code||'EMOTION_COLLECTION_FAILED');
}
export function continuityResult(trace,enabled,eligible){
 if(!enabled||!eligible)return result('skipped',enabled?'NO_RP_OUTPUT':'CONTINUITY_DISABLED');
 if(trace?.status==='verified')return result('completed');
 if(trace?.status==='partial')return result('partial',trace.errorCode||'CONTINUITY_PARTIAL_RESULT');
 if(trace?.status==='error')return result('failed',trace.errorCode||'CONTINUITY_FAILED');
 return result('skipped','NO_NEW_CONTINUITY');
}
export function postOutputState(results){
 const values=Object.values(results).map(item=>item.state);
 if(values.includes('unknown'))return 'unknown';
 if(values.every(state=>state==='skipped'))return 'skipped';
 if(values.every(state=>['completed','skipped'].includes(state)))return 'completed';
 if(values.some(state=>['completed','partial'].includes(state)))return 'partial';
 return values.includes('failed')?'failed':'cancelled';
}
