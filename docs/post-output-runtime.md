# Completed-output collection for application hosts

This optional operation runs the existing emotion and continuity collectors after
an authenticated host has received and saved a complete RP answer. It does **not**
receive a model stream, generate the main answer, or make a WebView survive in the
background. Native answer reception, completion evidence, durable jobs, account
isolation, source leases and notifications remain host responsibilities.

Create transport/storage/executor instances per authenticated origin and account;
do not rebind a cached transport to another account. Use isolated module realms
for host factories that retain module-scoped state, as in the judgment runtime.

## Entry and execution

```js
import {createHeadlessPostOutputExecutor} from '../src/headless/post-output-executor.js';
import {createPostOutputStorage} from '../src/headless/post-output-storage.js';
import {createHeadlessStorage} from '../src/headless/storage.js';
import {createPostOutputEmotionStorage} from '../src/headless/post-output-emotions.js';

const session = createHeadlessStorage({post: authenticatedStoragePost, lease});
const emotions = createPostOutputEmotionStorage({post: authenticatedStoragePost});
const storage = createPostOutputStorage({session, emotions, output, ledger, lease});
const executor = createHeadlessPostOutputExecutor({createBindings, storage, integrations});
const status = await executor.execute(acceptedJob, {signal: cancellationSignal});
```

`createBindings(input,{runtime,signal,integrations})` supplies the authenticated
`connectionRequestService` and optionally `requestWithConnectionProfile`. Use the
existing profile adapter described in [headless runtime](headless-runtime.md).
The executor uses `createOutputEvents`, `collectMainOutputState`,
`createEmotionRuntime`, `collectProfileOutputState` and `createAuxiliaryRuntime`.
No questions, prompt prose or parsers are reimplemented by the host. No DOM,
visible getContext, bootstrap or browser collector delegation is used.

Settings, record/history, context and generation cycle are snapshot-local.
The executor supplies its own state maps, write queue and preparation-independent
idle state. It waits for actual collector tasks and continuity completion, not
only task registration. Model requests receive cancellation and source checks.
Main-output collection never switches to profile analysis when metadata is absent.
Partial values and zero values retain the existing parser semantics.

## Accepted input

The job is `{jobId,scope,binding,input}`; jobId/scope are 1–128 opaque ASCII
letters, digits, underscores or hyphens. scope identifies the authenticated account.

`input` contains:

| Field | Meaning |
| --- | --- |
| contract / runtimeVersion / operation | `1`, exact installed `HUB_VERSION`, `post-output-v1` |
| identity | origin, chatKey, generationId, stable messageId, messageRevision, contextRevision, settingsRevision, swipeId, rawOutputHash; RP additionally links preparationSource, preparationJobId and preparationReceipt |
| binding | SHA-256 of `JSON.stringify(identity)`; must equal the outer binding |
| completion | state `completed`, source, finishReason and authenticated durable completion/save receipt |
| rawOutput | actual unmodified answer, not a translation, display string or previously cleaned text |
| context | plain ST context with ordered messages, stable IDs, selected swipe, visibility, roles and source metadata |
| record / history | original Hub session and history, preserving existing identifiers and preparation marker |
| settings / characterStore | captured settings and character definitions/versions; enabled, continuityEnabled and characterStore.enabled are explicit booleans |
| cycle | original mode/startedAt/inputKey; for RP: stateRoster, stateCollectorMode, stateCaptureEnabled, stateCollectionPaused and original chatKey when present |
| independentEmotion | whether the existing independent emotion document is active |
| integrations | required output integrations as `{name,version}`; currently `vault` is supported; `[]` means none |

The host MUST validate the snapshot against authenticated live source versions,
selected profile/settings, completion receipt and the preparation receipt. A
nonempty receipt field is not evidence by itself. The binding is an identity
digest, **not** an authentication token. Never accept caller-provided API keys,
upstream URLs, paths or account overrides inside this input.

For RP, preparationSource is `app` or `browser`. The saved judgment inputKey must
match the original cycle. App preparation requires the matching completed
`appExecutionV1` jobId/scope and its binding as preparationReceipt. Browser
preparation uses SHA-256 of `JSON.stringify(record.lastJudgment)` as its receipt;
an old app marker must not be mistaken for the current browser preparation.
The native generation receipt must bind this preparation to the actual request.

The target is resolved by stable messageId and selected swipe; outputIndex is
only a hint in ownership queries. The raw hash must match the saved answer. Do
not manufacture a missing roster or RP cycle. Non-RP modes retain their existing
skip behavior and do not require a nonexistent RP preparation receipt.

## Storage, source protection and ownership

The supplied storage helper uses the ordinary shared session router and chunk/CAS
transport. Independent emotions retain their existing `emotion` document, fields
and sourceScope; they are not embedded into session/history. The independent
document must already exist when that mode is enabled; this executor does not
silently migrate storage mode. Existing `appExecutionV1` preparation data remains.

Native adapters implement:

- `lease.current(request)`: authenticated account, current raw/known-cleaned reply,
  context/settings/profile/character/source revisions and cancellation validity.
- `lease.run(request,fn)`: atomic source/job lease while a write and verification
  run. All relevant edit/delete/swipe/account/cancel paths must participate.
- `output.read(request)`: `{text,revision}` for the selected saved answer.
- `output.compareAndCommit({...request,expected,text})`: guarded revision-checked
  cleanup of raw metadata using the host's ordinary ST message-save semantics.
- `ledger.claim(request)`: atomically claim the durable shared browser/native
  output ledger; return `{state:'owned'}`, `{state:'terminal',status}`, or an
  unresolved state. Persist accepted input privately before ACK. Never grant
  native and browser execution simultaneously.
- `ledger.finish({...request,status})`: durably store a verified terminal status.
- `ledger.recordReceipt({...request,lane,receipt})`: persist each verified output,
  emotion or session save receipt as soon as that lane completes. This supports
  partial-save reconciliation after an interrupted later write. A lost receipt
  write remains unresolved and must be verified from storage, never replayed as
  a fresh model request.

The ledger deduplicates origin + authenticated scope + generationId + messageId +
swipeId + raw hash + operation + collectorMode + runtimeVersion. A duplicate must
resolve to the original job/status; different input for that job is rejected.
Process restart with an uncertain model request yields `unknown`, not a fresh
model call. The executor also joins same-ID in-process calls. Its input validation
and source guards run before any new collector request.

The source lease must recognize the job's own verified raw-to-clean transform
and saved Hub/emotion results without allowing unrelated source edits. Hub CAS
alone cannot protect ST message edits made outside its document. If a host cannot
provide the required source guard, it must not advertise this operation.

Cleanup, emotion and session are separate storage operations, not a fictitious
multi-document transaction. The helper verifies each write by readback. A failed
emotion save does not discard a valid continuity save, and conversely. A source
change or cancellation stops remaining writes; the durable native ledger must
retain any already completed receipts for reconciliation, without replaying
models. A publish/finish interruption is unresolved until the host verifies it.

Vault remains responsible for its own schema and persistence. Its authenticated
adapter must also use source/cancellation guards and verify its commit before
returning success. Unsupported required integrations fail explicitly. Failure or
partial Vault results are not reported as full collection success.

## Browser/native handoff

The ordinary execution `hello` remains compatible. To enable output ownership,
add ALL of these capabilities to the existing base capabilities:

`post-output-runtime-v1`, `post-output-ownership-v1`, `completed-output-source-v1`.

Do not advertise them until durable answer reception, the shared completion
ledger **and visible-state reconciliation** are implemented. Keep the bridge
available while native output jobs exist. Native jobs may run without a visible
page, but browser collectors must not run independently of this ledger.

Before collecting a browser MESSAGE_RECEIVED, the extension sends:

```
{protocol:"scene-reader.execution",version:1,runtimeVersion,origin,scope,
 operation:"post-output-v1",method:"output-claim",
 identity:{chatKey,messageId,outputIndex,swipeId,rawOutputHash}}
```

The native host resolves the authenticated generation and saved output. A null
stable ID may be used only to locate the true identity using the other evidence;
the host must not use outputIndex alone or grant a guessed target. Reply:

```
{protocol:"scene-reader.execution",version:1,runtimeVersion,scope,
 chatKey,messageId,swipeId,rawOutputHash,owner:"native"|"browser",leaseId?,settled?}
```

`native` means the app already owns the full collection or its terminal record;
the browser skips collection. `browser` grants an exclusive opaque leaseId only
after ruling out native ownership. When all browser tasks settle, the extension
sends `output-release` with the same envelope/identity, leaseId and state
`settled` or `unknown`. This means the promises settled, not that every collector
succeeded. Inspect existing saved result statuses before granting a terminal ACK.
A release ACK may contain `{scope,leaseId,settled:true}` only after verifying the
saved result and raw/clean transform. Never reassign an uncertain browser lease
to a native model call merely because the WebView disappeared.

Opaque hashed target/ownership records survive reload; no answer or key is stored
in them. Claim/release loss does not trigger local collection. Unresolved records
are retained; only settled entries may be pruned at the bounded 64-entry limit.
Unsupported bridges and ordinary browsers keep the existing path. An unresolved
prior claim prevents fallback if the bridge disappears or changes account.
There is no idle or hidden-page polling and no app-use checkbox.

On native completion/return, the app must reload the authenticated ST message and
Hub/emotion state, verify original or verified cleaned source/revisions, then
refresh the visible host state before allowing another generation. It must not
mark `settled:true` while a stale visible cache can overwrite native results.
This host synchronization is part of the required native capability; this
extension does not infer completion from output notification events.

## Results and checks

Terminal status contains protocol/version/runtimeVersion/operation/jobId/scope/
binding, safe target identity, results and receipts. Emotion and continuity each
have `completed`, `partial`, `skipped`, `failed`, `cancelled` or `unknown` with a
safe reasonCode. Overall `partial` preserves independently successful collectors.
`completed` requires all requested collectors and readback saves to succeed.
Receipts contain revision/verification metadata and raw/clean hashes, not model
prose. Log only stages, safe codes and module names; never job packets, credentials,
answer text, collected prose or raw host errors.

```
node examples/post-output.mjs --self-test
node examples/post-output.mjs ./host-adapter.mjs ./accepted-job.json
node tests/hub-post-output.mjs
node tests/hub-post-output-ownership.mjs
```

Synthetic checks cover both emotion modes, settings combinations, independent
storage, collection completion, partial saves, lost ownership replies, duplicate
jobs, version rejection, cancellation and source changes. These do not prove
Android background reception or lock-screen behavior; test those in the native
host using final reply hashes and durable save receipts.
