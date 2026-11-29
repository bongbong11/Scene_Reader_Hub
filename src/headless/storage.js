import {createSharedRouter} from '../storage/shared-router.js';
import {createWriteQueue} from '../lifecycle/jobs.js';
const conflict=()=>Object.assign(new Error('Headless source or storage revision changed.'),{code:'APP_STALE'});
// Uses the SAME shared/storyline/independent-room router and V2 CAS as the web.
// lease is supplied by the authenticated app host, not by untrusted job JSON.
export function createHeadlessStorage({post,lease}){
 if(typeof post!=='function'||typeof lease?.current!=='function'||typeof lease?.run!=='function')throw conflict();
 const router=createSharedRouter({post,queueWrite:createWriteQueue()});
 return {
  guard:request=>lease.current(request),
  read:(chatKey,{signal}={})=>router.post('bootstrap',{chatKey},{signal}),
  compareAndCommit:request=>lease.run(request,async()=>{
   request.signal?.throwIfAborted();if(!await lease.current(request))throw conflict();
   const current=await router.post('bootstrap',{chatKey:request.chatKey},{signal:request.signal});
   if(!current?.storageV2?.active||JSON.stringify([current.chat,current.history,current.storageV2])!==JSON.stringify([request.expected?.chat,request.expected?.history,request.expected?.storageV2]))throw conflict();
   if(!await lease.current(request))throw conflict();
   return router.post('transaction',{chatKey:request.chatKey,chat:request.chat,history:request.history},{signal:request.signal});
  }),
 };
}
