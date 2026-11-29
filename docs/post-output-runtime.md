# Deferred answer collection for application hosts

The default app route collects emotion and continuity into a **private app result**.
On return, the visible extension checks the target answer and applies the result
through its existing session/emotion save functions. The app does not rewrite ST
answers, Hub sessions, history or emotion documents in the background.

Ordinary browsers and unsupported apps retain the existing browser collectors.
They do not enter the deferred result path or read its private bookkeeping.
There is no app-use checkbox and no idle or hidden-page polling.

## App execution

```js
import {createDeferredPostOutputExecutor} from '../src/headless/deferred-post-output.js';
const executor = createDeferredPostOutputExecutor({createBindings, resultStore});
const status = await executor.execute(acceptedJob, {signal});
// status.state === 'ready' means collected and privately retained, NOT applied.
```

The executor reuses the existing output lifecycle, both emotion collectors and
continuity runtime. Questions, prompts and parsers are unchanged. It supplies
snapshot-local context and writes; no DOM or visible-page collector is used.
The complete-collection path waits for the emotion task before continuity so
that snapshot-local registration does not race another collector's mutation.
The ordinary browser's detached timing remains unchanged.

`acceptedJob` retains the existing post-output-v1 input contract:

- `{jobId,scope,binding,input}`, with opaque IDs and authenticated account scope.
- `input.contract=1`, exact installed runtimeVersion, operation `post-output-v1`.
- `identity`: origin, chatKey, generationId, stable messageId, messageRevision,
  contextRevision, settingsRevision, selected swipeId and SHA-256 rawOutputHash.
- For RP, preparationSource (`app`/`browser`), preparationJobId and preparationReceipt.
  App preparation verifies the completed appExecutionV1 marker; browser preparation
  uses SHA-256 of JSON.stringify(record.lastJudgment). Cycle inputKey must match.
- `rawOutput`, authenticated completion evidence (`state`, `source`, `finishReason`,
  durable `receipt`), context with ordered source messages, record and history.
- Captured settings, characterStore and original generation cycle with mode,
  startedAt, inputKey, stateRoster, stateCollectorMode, stateCaptureEnabled and
  stateCollectionPaused. Do not infer missing RP generation metadata.
- `independentEmotion` and, when enabled, `emotionSnapshot:{data,revision}` from
  the existing independent document. The existing storage mode is preserved.
- `integrations:[]`. Required external output integrations are not committed by
  this deferred route; request ordinary browser execution for those outputs.

binding equals SHA-256 of JSON.stringify(identity), both inside and outside
input. It is not an authentication token. The host authenticates origin/account,
links the real completed answer to its generation/preparation, and supplies the
original snapshot. An output notification alone is not completion evidence.

createBindings supplies the existing authenticated connection-profile service
and optional requestWithConnectionProfile, as in [headless runtime](headless-runtime.md).
API keys and model authentication stay in host-owned credential storage, not in
job packets or logs. Use isolated host/transport instances per account.

The app implements four private resultStore methods:

- `current(request)`: current authenticated scope and cancellation/supersession.
  This does not claim to lock the live ST answer or protect server writes.
- `claim(request)`: durable exclusive ownership shared with browser claims.
  Return `{state:'owned'}`, `{state:'terminal',status}`, or an unresolved state.
- `put({...request,bundle})`: privately persist the result bundle before ready.
- `finish({...request,status})`: retain the safe status and delivery acknowledgement.

An accepted job survives disconnect/reload. Same IDs join one execution. Native
ownership also deduplicates the same completed output across different delivery
attempts. Unknown upstream execution after process loss is not automatically
reissued. Cancellation prevents ready delivery; late results cannot undo it.

## Browser handoff and return

Negotiate the usual scene-reader.execution version-1 hello, exact runtime version,
nonce/origin echo and mainFrame, plus these capabilities:

`durable-jobs`, `idempotent-submit`, `status-query`, `explicit-cancel`,
`origin-main-frame`, `completed-output-source-v1`, `post-output-deferred-v1`.

**guarded-cas-commit is not required for this deferred collection operation.**
It is still required by the separate direct judgment/storage operation. Never
advertise direct guarded storage merely to enable deferred collection.

All deferred RPC envelopes contain protocol, version, runtimeVersion,
operation `post-output-deferred-v1`, actual allowed origin and authenticated scope.
The native host validates the real calling frame/origin for every request.

| Method | Request / response |
| --- | --- |
| output-claim | Request identity `{chatKey,messageId,outputIndex,swipeId,rawOutputHash}`, target digest and browserOnly. Reply echoes target and grants `owner:'native'` with jobId/binding, or `owner:'browser'` with an exclusive leaseId. |
| output-release | Browser finishes its existing collectors, then sends identity/target/leaseId and `settled` or `unknown`. Settled means task promises finished, not that every collector succeeded. |
| output-pending | Request chatKey; return `jobs:[{jobId,binding}]` for this authenticated chat, at most 32 per response. Include unacknowledged ready results. |
| output-result | Request jobId/binding; echo them and return state. `ready` also includes the private result bundle produced by the executor. |
| output-ack | Request jobId/binding and `applied` or `discarded`; persist and echo that acknowledgement. |

Echo protocol/version/runtimeVersion/operation/scope on every response. Binding
and job ownership cannot change on reconnect. Do not infer identity from the
auxiliary outputIndex alone. browserOnly is set for active unsupported output
integrations; grant the normal browser route without starting a native collector.
The deferred executor rejects required integrations before starting model calls.

Returning to the page, generation completion, chat loading and preparation of a
next answer trigger a result query. A dedicated `scene-reader-output-ready` window
event may hint that visible results are ready; the extension still queries the
trusted bridge and validates the response. Event data is never accepted as a result.
No polling is needed while no work exists or the page is hidden.

The visible extension matches the original chat/message/swipe/content and source
context. It also checks captured settings/characters and affected stored fields.
It merges only collector-owned changes into the current record and calls the
existing saveSession path, preserving unrelated settings, character files and
independent emotion storage. Metadata cleanup uses the existing parser semantics.
A mismatch is discarded; it does not invoke the models again. While a foreground
operation is busy, application waits for the next normal reconciliation trigger.

Duplicate delivery compares before/after values, so an ACK loss does not append
or collect twice. A partial save can be retried without another model request.
Only acknowledge applied after ordinary foreground saving returns successfully.
Ready, collected, partially collected and applied remain distinct statuses.

This is the normal foreground saving model, not an atomic cross-client server
transaction. It does not claim to lock out simultaneous edits made elsewhere.
The older direct-storage executor/adapter remains available only for hosts that
actually provide its stronger atomic source/storage contract; it is not the
automatic completed-output route described here.

## Examples and validation

```
node examples/post-output.mjs --self-test
node examples/post-output.mjs ./host-adapter.mjs ./accepted-job.json
node tests/hub-deferred-output.mjs
node tests/hub-browser-without-bridge.mjs
```

The host module exports createHost returning createBindings/resultStore/report.
Tests compare the no-app browser against the pre-bridge lifecycle, and exercise
private collection, both emotion modes, normal foreground save, duplicate results,
partial-save retry, source changes and return reconciliation without direct server
writes. Real Android answer reception, background lifetime and completion evidence
must be tested by the app. No server plugin update is required by this deferred route.

Never log the job, bundle, answer, collected prose, private instructions, keys or
raw provider errors. Keep only stage/module names and safe error codes in logs.
