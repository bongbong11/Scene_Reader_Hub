import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHeadlessStorage} from '../src/headless/storage.js';
import {chatRef,documentKey,envelope} from '../src/storage/shared-document.js';
import {createPostOutputEmotionStorage} from '../src/headless/post-output-emotions.js';
const require=createRequire(import.meta.url),tx=require('../server-plugin/storage/transactions.cjs'),chunks=require('../server-plugin/storage/chunks.cjs'),paths=require('../server-plugin/storage/paths.cjs');
const root=await mkdtemp(path.join(tmpdir(),'sr-headless-cas-')),key='legacy:sessions/'+chatRef('synthetic-room')+'.json';let valid=true,locked=0;
async function post(route,b){
 if(route==='bootstrap'){const meta=await tx.entry(root,key),data=(await tx.readDocuments(root,[key])).documents[key]?.value;return {ok:true,storageVersion:3,storageV2:{active:true,sessionRevision:meta?.revision||0},chat:data?.chat,history:data?.history||[],settings:{}};}
 if(route==='v2/capabilities')return {schemaVersion:2};
 if(route==='v2/metadata'){const documents={};for(const k of b.keys)documents[k]=await tx.entry(root,k);return {documents};}
 if(route==='v2/operations/begin')return {operation:await tx.begin(root,b)};
 if(route==='v2/operations/part'){await chunks.put(root,b.hash,b.text);return {ok:true};}
 if(route==='v2/operations/commit')return {operation:await tx.commit(root,b.operationId,b.roots)};
 if(route==='v2/operations/status')return {operation:await tx.status(root,b.operationId)};
 if(route==='v2/parts/read')return {parts:await Promise.all(b.hashes.map(async hash=>({hash,text:await readFile(paths.location(root,'chunks',hash),'utf8')})))};
 throw Error(route);
}
try{
 await tx.writeDocument(root,key,{chat:{preferences:{},unrelated:'preserve'},history:[]});
 const storage=createHeadlessStorage({post,lease:{current:async()=>valid,run:async(_request,fn)=>{assert.equal(locked++,0);try{return await fn();}finally{locked--;}}}});
 const expected=await storage.read('synthetic-room'),marker={jobId:'a',binding:'b',scope:'synthetic',state:'completed'};
 const request={chatKey:'synthetic-room',expected,chat:{...expected.chat,appExecutionV1:marker,lastJudgment:{payload:'synthetic'}},history:[]};
 await storage.compareAndCommit(request);
 const result=await storage.read('synthetic-room');assert.deepEqual(result.chat.appExecutionV1,marker);assert.equal(result.chat.unrelated,'preserve');
 await assert.rejects(storage.compareAndCommit(request),{code:'APP_STALE'});
 const emotionKey=documentKey('emotion',chatRef('synthetic-room'));
 await tx.writeDocument(root,emotionKey,envelope('emotion',chatRef('synthetic-room'),{sourceScope:'synthetic-source',characterStateEvents:[],characterStateCapture:null}));
 const emotions=createPostOutputEmotionStorage({post}),priorEmotion=await emotions.read('synthetic-room');
 const emotionWrite={chatKey:'synthetic-room',expected:priorEmotion,data:{...priorEmotion.data,characterStateCapture:{status:'collected',count:1}}};
 await emotions.compareAndCommit(emotionWrite);
 assert.deepEqual((await emotions.read('synthetic-room')).data,emotionWrite.data);
 await assert.rejects(emotions.compareAndCommit(emotionWrite),{code:'APP_STALE'});
 assert.equal((await storage.read('synthetic-room')).chat.characterStateCapture,undefined,'independent emotion never enters the session');
 valid=false;await assert.rejects(storage.compareAndCommit({...request,expected:result}),{code:'APP_STALE'});
 console.log('Headless storage: existing shared router and real chunk/CAS backend, readback marker, retained fields, stale revision and source/cancel guard passed.');
}finally{await rm(root,{recursive:true,force:true});}
