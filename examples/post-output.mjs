import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {createDeferredPostOutputExecutor} from '../src/headless/deferred-post-output.js';

if(process.argv[2]==='--self-test')await import('../tests/hub-deferred-output.mjs');
else{
 const [hostPath,jobPath]=process.argv.slice(2);
 if(!hostPath||!jobPath)throw new Error('Usage: post-output.mjs --self-test OR host-adapter.mjs accepted-job.json');
 const {createHost}=await import(pathToFileURL(path.resolve(hostPath)).href);
 const executor=createDeferredPostOutputExecutor(await createHost());
 const status=await executor.execute(JSON.parse(await readFile(jobPath,'utf8')));
 process.stdout.write(JSON.stringify({state:status.state})+'\n');
}
