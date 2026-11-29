# Headless judgment runtime

This is an execution API, not an Android lifecycle implementation. It imports
the SAME `src/scene/execution.js` pipeline as the browser. No window, DOM,
visible page, bridge RPC or notification channel is required to execute it.
The native host remains responsible for durable jobs, authentication, source
leases, process survival and notifications.

## Entry point

```js
import {createHeadlessExecutor} from '../src/headless/executor.js';
import {createHeadlessStorage} from '../src/headless/storage.js';

const storage = createHeadlessStorage({post: authenticatedStoragePost, lease});
const executor = createHeadlessExecutor({createBindings, storage, integrations});
const status = await executor.execute(acceptedJob, {signal: cancelSignal});
// Persist status in the native job store. Do not log acceptedJob or raw results.
```

`acceptedJob` is `{jobId,scope,binding,input}` from the execution bridge contract.
The input contract is 1, and input.runtimeVersion must equal the installed
HUB_VERSION. Validation happens before bindings or model calls. Input.identity's
SHA-256 must match binding. Never advertise a mismatched runtime as supported.
The executor calls `createSceneExecution(deps,{headless:true})`; this does not
construct or call the browser dispatch bridge and cannot delegate recursively.

The executor runs context, scene gate, retrieval, decision, policy, assembly and
storage. NSFW pause and cached/OOC branches use the same core branches. UI callbacks
are suppressed; the existing core's prepared-payload receipt is maintained in
memory, not claimed as an actual main-model request receipt. Final prompt
placement and actual request inclusion still occur in the browser on resume.

## Host binding contract

`createBindings(input,{signal,integrations,runtime})` returns the ordinary scene dependency
object. It is called once per fresh job, after source validation. Reuse the Hub
module exports and factories listed below; do NOT rewrite questions or policies
in native code. The host's job is to bind external I/O and snapshot-local state.
`src/headless/bindings.js` exports the minimum host-method list and validates it.
The full capability selections in `src/scene/execution.js` are authoritative for
this version; an upgrade must ship those modules together, not mix versions.
The runtime argument is filled with executor-owned record/history/storage and
preparation methods before execution starts. Factories such as OOC handling
MUST resolve their state and write callbacks through this runtime object, rather
than capturing a visible-page repository or an unguarded host write function.

| Dependency | How to supply it |
| --- | --- |
| `settings`, `characterStore`, current world | Restore the immutable input settings/characters/world. Load referenced paged records and world versions through authenticated storage. Keep IDs, preferences and source contracts unchanged. |
| `getContext()` | Return a snapshot-local plain ST context, with the same selected chat, message order/text/visibility/swipe and speaker identities as input.identity. Read missing host metadata from the authenticated ST account and verify it against the snapshot. No DOM queries. |
| `currentInputKey`, `recentContext` | Bind existing `src/context/runtime.js` / `messages.js` helpers to that context and options; keep the same pending-input, OOC and generation-cycle rules. |
| `selectedWorld`, catalog | Bind `src/world/selection.js`, `catalog.js`, `shared-library.js` to the selected world revision. Do not silently substitute a different or empty world. |
| `stableFingerprint`, normal helpers | Reuse `src/decision/policy.js`, `prompt-library.js`, `src/character/index.js`, decision/scene/character modules and their existing factories exactly as in browser bootstrap. No new semantic validation gates. |
| Jev `callJev` | Reuse `src/adapters/jev-client.js` with an authenticated host fetch/storage adapter. Resolve official and subscription Jev keys from their existing separate stores. Preserve subscription-only validation and provider/model selection. Pass the cancellation signal. |
| `vectorRetrieval` | Use `createVectorRetrieval` from `src/retrieval/vectors.js`, with getSettings/getRequestHeaders and an authenticated host fetch adapter. Preserve NanoGPT's plugin-private key path; do not fall back to a general chat-profile key. |
| profiles | Supply a service implementing getSupportedProfiles/getProfile/validateProfile/sendRequest and bind `createConnectionProfileClient` from `src/adapters/connection-profile.js`. sendRequest resolves the selected host profile without changing another profile, preserves non-stream/extractData/includePreset/includeInstruct behavior and returns the same parsed text envelope. Do not require a visible connection-settings UI. |
| `readCharacterLorebooks`, `worldInfoModule`, linked books/revisions | Supply a plain data adapter with the existing world-info semantics and book revisions; use the existing memory reader. Ensure identical scan/case/whole-word/context behavior; missing required lore is an error, not an empty successful result. |
| `readCharm`, `mergeMemory` | Reuse `src/context/memory.js`, with integrations.charm implementing the existing bridge contract. Native job data must identify the same memory source/version; unavailable enabled memory must be reported rather than fabricated. |
| `ownerPrompt` | Resolve the authenticated account's existing private owner instructions. Never expose them to another user or logs. Do not replace them with a fixed empty string when enabled. |
| optional integrations | Pass integrations.vault / integrations.charm using their existing method contracts. Other enabled host integrations must be restored for the captured context or the job must fail before committing. No implicit access to a visible window. |
| OOC handling | Supplied by the executor using the existing `src/lifecycle/ooc.js` module and snapshot-local state. Do not substitute visible-page callbacks. |

The executor supplies its own Hub, cancellation scope, write queue, local record
and history maps, preparation receipt and storage hooks. It does not use a DOM
shim. Headless optional-integration handles are plain objects. Emotion values
come from the captured merged view; input.independentEmotion tells the executor
to strip embedded emotion events/capture before session writes, preserving the
existing independent emotion documents.

Factories with module-scoped catalogs must run in an isolated worker/module
realm per authenticated execution environment, or be strictly serialized and
reset between accounts/jobs. Do not share mutable catalogs across users. Do not
reuse browser bootstrap globals as a cross-user service container.

## Authenticated storage adapter

Use `createHeadlessStorage({post,lease})` to retain the existing shared router,
storyline/independent-room handling, paged storage and CAS checks. `post(route,
body,options)` is the authenticated Hub storage transport used by that ST user.
It must map only to the configured ST origin and existing plugin routes, never
to URLs or file paths supplied inside a job. Key material stays in host storage.

The returned object provides:

- `read(chatKey,{scope,signal})`: ordinary resolved bootstrap data.
- `guard(request)`: `lease.current(request)` checks current authenticated scope,
  selected source revisions and job cancellation/supersession.
- `compareAndCommit(request)`: checks the current chat/history/storage revision
  against expected, then uses the SAME router transaction and V2 CAS write.

The native host must provide **both** `lease.current(request)` and
`lease.run(request,fn)`. run executes fn under an authenticated source/job lease:
edits/deletes/swipe changes/account changes/cancellation cannot pass a stale
write while it holds the lease. Do not implement it as merely `fn()` in a real
host. The comparison also includes the expected V2 revision, so competing Hub
writes fail CAS even if the model response is otherwise valid. The adapter
requires active V2 storage and does not silently fall back to unguarded writes.

The source guard must distinguish the job's OWN Hub writes from changes to the
captured RP/settings/records. Its own prepared marker is not a source edit.
ST-host source changes outside the Hub document must also participate in the
source lease. If the native host cannot provide that guarantee, it must not
advertise guarded-cas-commit and therefore will not receive jobs automatically.

A custom storage adapter may implement the same read/guard/compareAndCommit API
directly, but it must provide the same authenticated source guard and atomic CAS
behavior. Reading a source once and then doing an unconditional file overwrite
does not satisfy this contract.

## Result and marker lifecycle

Each normal or NSFW branch writes its ordinary judgment through the guarded
transaction. The marker initially has state `prepared`. Only after all pipeline
processing and final readback succeed is it published with state completed or
skipped. The final marker is:

```
appExecutionV1 = {jobId,binding,scope,state,disposition?}
```

Readback verifies marker and lastJudgment. skipped includes clear/retain, as in
the bridge contract. Output is a bridge status object, with inputOptions for
safe reconnection; judgment text is not emitted as a log or status string.
Same in-process ID/binding joins one promise. A stored terminal marker returns
the original terminal result without another model call. A stored prepared
marker after interruption returns APP_PENDING, never reruns the model blindly.
The native durable job store must also deduplicate across processes/restarts.

Cancel signals invalidate the existing Hub run and are passed to model/storage
adapters. Check source validity again after model responses and before every
write. If an upstream helper cannot actually cancel, native job management must
track its unresolved execution and must not claim that it settled merely because
the frontend promise stopped waiting. Late results cannot pass the source/job
lease. Structured error codes are returned; raw exception bodies are not logged.

## Executable examples and regression checks

```
node examples/headless-judge.mjs --self-test
node examples/headless-judge.mjs ./my-host-adapter.mjs ./accepted-job.json
node tests/hub-headless.mjs
node tests/hub-headless-storage.mjs
node tests/hub-app-execution.mjs
```

The host module exports async createHost(), returning createBindings, storage
and optional integrations/report. It is an adapter implementation for the
chosen authenticated ST host, not a place for copied decision rules.

The self-test uses synthetic host/model responses, runs the actual normal and
NSFW pipelines both ways, compares complete questions and judgments/payloads,
and prohibits DOM access and recursive bridge calls during headless execution.
Storage tests use the actual chunk/CAS backend, retain unrelated fields, verify
markers and reject stale source/revision. Bridge tests cover unsupported or
mismatched runtimes, lost ACK/reload, unknown jobs, cancel/reconnect and stale
results. Fixed model responses are necessary for deterministic parity; live LLM
outputs are nondeterministic. Android lifecycle and native caller authentication
still require tests in the app implementation.
