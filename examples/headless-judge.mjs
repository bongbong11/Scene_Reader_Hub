// Native hosts provide authenticated adapters; this CLI never accepts API keys
// or an arbitrary upstream URL in a job file.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {createHeadlessExecutor} from '../src/headless/executor.js';
if(process.argv[2]==='--self-test')await import('../tests/hub-headless.mjs');
else {
 const [hostPath,jobPath]=process.argv.slice(2);
 if(!hostPath||!jobPath)throw new Error('Usage: node examples/headless-judge.mjs --self-test OR host-adapter.mjs job.json');
 const {createHost}=await import(pathToFileURL(path.resolve(hostPath)).href);
 const host=await createHost(),executor=createHeadlessExecutor(host);
 const result=await executor.execute(JSON.parse(await readFile(jobPath,'utf8')));
 // State only: never log the job snapshot or generated material.
 process.stdout.write(JSON.stringify({state:result.state})+'\n');
}
