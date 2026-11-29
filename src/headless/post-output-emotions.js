import {createPagedTransport} from '../storage/paged-transport.js';
import {chatRef,documentKey,envelope,decode} from '../storage/shared-document.js';
import {postOutputError as fail} from './post-output-contract.js';

// Same independent emotion document and chunk/CAS transport as emotion-storage.
// The caller holds the authenticated source lease while compareAndCommit runs.
export function createPostOutputEmotionStorage({post}){
 const paged=createPagedTransport(post),key=chatKey=>documentKey('emotion',chatRef(chatKey));
 async function read(chatKey,{signal}={}){
  const value=await paged.read(key(chatKey),{signal});
  if(!value)return null;
  return {data:decode(value,'emotion',chatRef(chatKey)).data,revision:paged.revision(key(chatKey))};
 }
 return {read,async compareAndCommit(request){
  const current=await read(request.chatKey,request);
  if(JSON.stringify(current)!==JSON.stringify(request.expected))throw fail('APP_STALE');
  await paged.write(key(request.chatKey),envelope('emotion',chatRef(request.chatKey),request.data),{signal:request.signal,chatKey:request.chatKey});
 }};
}
