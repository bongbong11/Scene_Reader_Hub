import {outputHash,postOutputError as fail} from './post-output-contract.js';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const receipt=value=>({revision:String(value?.revision??'').slice(0,128)});
// session is createHeadlessStorage; ledger/output belong to the authenticated
// native host. emotions uses the existing independent emotion document path.
export function createPostOutputStorage({session,emotions,output,ledger,lease}){
 for(const [adapter,methods]of [[session,['read','compareAndCommit']],[output,['read','compareAndCommit']],[ledger,['claim','recordReceipt','finish']],[lease,['current','run']]])
  if(methods.some(method=>typeof adapter?.[method]!=='function'))throw fail('POST_OUTPUT_STORAGE_REQUIRED');
 const guard=async request=>{request.signal?.throwIfAborted();if(!await lease.current(request))throw fail('APP_STALE');request.signal?.throwIfAborted();};
 const lane=(request,task)=>lease.run(request,async()=>{await guard(request);return task();});
 return {
  guard:async request=>{await guard(request);return true;},
  claim:request=>ledger.claim(request),
  finish:request=>lane(request,()=>ledger.finish(request)),
  async read(chatKey,request){
   await guard(request);const saved=await session.read(chatKey,request),source=await output.read(request);
   if(outputHash(source?.text)!==request.identity.rawOutputHash||source.revision!==request.identity.messageRevision)throw fail('APP_STALE');
   const emotion=emotions?await emotions.read(chatKey,request):undefined;await guard(request);
   return {...saved,output:source,...(emotion?{emotion}:{})};
  },
  async publish(request){
   const {chatKey}=request.identity,results=structuredClone(request.results),receipts={};
   const failed=keys=>{for(const key of keys)results[key]={state:'failed',reasonCode:'POST_OUTPUT_SAVE_FAILED'};};
   await guard(request);
   // Clean raw metadata only under the same source guard as the saved reply.
   try{
    await lane(request,async()=>{
     const current=await output.read(request);
     if(!same(current,request.expected.output))throw fail('APP_STALE');
     if(request.output.rawHash!==request.output.cleanHash)await output.compareAndCommit({...request,expected:current,text:request.output.text});
     const check=await output.read(request);
     if(outputHash(check?.text)!==request.output.cleanHash)throw fail('POST_OUTPUT_READBACK_FAILED');
     receipts.output={...receipt(check),rawHash:request.output.rawHash,cleanHash:request.output.cleanHash};
     await ledger.recordReceipt({...request,lane:'output',receipt:receipts.output});
    });
   }catch(error){if(request.signal?.aborted||error.code==='APP_STALE')throw error;failed(['emotion','continuity']);return {results,receipts};}
   if(request.emotion){
    try{
     if(!emotions)throw fail('POST_OUTPUT_EMOTION_REQUIRED');
     await lane(request,async()=>{
      const current=await emotions.read(chatKey,request);
      if(!same(current,request.expected.emotion))throw fail('APP_STALE');
      await emotions.compareAndCommit({...request,chatKey,expected:current,data:request.emotion});
      const check=await emotions.read(chatKey,request);
      if(!same(check?.data,request.emotion))throw fail('POST_OUTPUT_READBACK_FAILED');
      receipts.emotion=receipt(check);
      await ledger.recordReceipt({...request,lane:'emotion',receipt:receipts.emotion});
     });
    }catch(error){if(request.signal?.aborted||error.code==='APP_STALE')throw error;failed(['emotion']);}
   }
   try{
    await guard(request);
    await session.compareAndCommit({...request,chatKey,expected:request.expected,chat:request.chat,history:request.history});
    const check=await session.read(chatKey,request);
    if(!same(check?.chat,request.chat)||!same(check?.history,request.history))throw fail('POST_OUTPUT_READBACK_FAILED');
    receipts.session={verified:true,...receipt({revision:check.storageV2?.sessionRevision??check.storageV2?.revision})};
    await ledger.recordReceipt({...request,lane:'session',receipt:receipts.session});
   }catch(error){if(request.signal?.aborted||error.code==='APP_STALE')throw error;failed(request.emotion?['continuity']:['emotion','continuity']);}
   await guard(request);return {results,receipts};
  },
 };
}
