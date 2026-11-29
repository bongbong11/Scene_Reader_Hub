# Optional application execution bridge, version 1

This is an optional, application-neutral execution protocol.
Clients without this protocol retain the existing browser pipeline.

## Native trust boundary

Expose `window.SceneReaderExecutionBridge.request(packet): Promise<object>`
only to the authenticated, explicitly allowlisted SillyTavern origin and only
its main frame. Native code MUST validate the calling WebView origin and frame
for EVERY call (including redirects/navigation); packet.origin is not proof.
Do not expose a general execute-JavaScript, arbitrary URL or filesystem API.
Do not expose this interface to iframes or through notification channels/postMessage.
JavaScript detection is defense in depth, not native caller authentication.
Native responses must be JSON-compatible objects, never executable strings.

## Negotiation

Request: `{protocol:"scene-reader.execution", version:1, method:"hello",
nonce, origin, runtimeVersion}`.

Response: `{protocol:"scene-reader.execution", version:1, nonce, origin,
mainFrame:true, runtimeVersion, scope, capabilities}`.

Echo nonce/origin. scope is a stable opaque identifier for the authenticated
ST user at that origin, 1–128 ASCII letters/digits/underscore/hyphen. It MUST
change on account changes. runtimeVersion must equal the installed Hub version.
Required capabilities:
`durable-jobs`, `idempotent-submit`, `status-query`, `explicit-cancel`,
`judge-runtime-v1`, `guarded-cas-commit`, `headless-postprocess`,
`origin-main-frame`.

Do not advertise capabilities merely because a native networking client exists.
An unsupported/missing hello leaves the browser path in place, unless an
unresolved earlier app job is recorded. A four-second hello timeout is not a
job execution timeout. It is safe to use the browser only before any submission.

## Shared executor

For the separate optional completed-answer collection operation, see
[post-output runtime and ownership](post-output-runtime.md). Its additional
capabilities are independent of judge-runtime-v1; `headless-postprocess` alone
does not mean the host supports collectors triggered by the later main answer.
The deferred collection operation stores results privately and applies them in
the foreground; it negotiates separately without guarded-cas-commit. This does
not relax the direct judgment/storage contract below.

Use `src/headless/executor.js` and its `createHeadlessExecutor` entry point.
[Headless runtime adapters, guarded storage and executable examples](headless-runtime.md)
provide the host binding contract. Do not reimplement decision criteria in the app.

## Scope of judge-runtime-v1

The operation is a complete Hub **judgment preparation** job: existing context,
OOC/empty-input handling, NSFW gate, Jev, retrieval, decision policy, injection
material assembly, response interpretation and verified persistence. Use the
same Hub version's modules, prompts, settings and normal output contracts.
The native implementation must supply an isolated authenticated ST host context
(profiles, lore/memory/optional integrations and storage adapters included).
Do not run the app executor through the visible page's runJudge, which would
delegate recursively. A headless executor must bypass the app dispatch adapter
and run the ordinary pipeline with isolated host adapters.

Native code owns retries/cancellation and postprocessing of requests started
inside this job. Keep job state and results even if the visible page disconnects.
Browser visibility or RPC connection closure MUST NOT cancel execution.
Native background lifecycle support must be implemented by the app, according to
its platform requirements; a JavaScript promise alone is insufficient.

This operation does NOT generate the main RP answer or relocate collectors
triggered by a later RP output. Final ST prompt assembly, macros, other extension
hooks and main generation remain in the visible browser when it resumes.
Do not claim background main-answer generation. Background response handling
here means Jev/embedding/auxiliary responses belonging to the judgment job.
Future output jobs require a separately negotiated operation, not an ambiguous
reuse of submit. Existing browser emotion/continuity output collectors remain.

## Job packets

Every submit/status/cancel includes protocol, version, origin, scope, jobId,
binding. jobId is a UUID generated and durably recorded BEFORE submit.
binding is SHA-256 of the captured source identity.

`submit` additionally includes input:

```
{contract:1, runtimeVersion, binding,
 identity:{chatKey, messages, sourceKey, inputKey, pending},
 options:{force,pendingUserText,cycleSalt},
 settings, record, world, characters, history}
```

messages capture content, order, role, visibility and swipe selection/version.
sourceKey captures current Hub settings/person/world/source contracts. The native
executor must resolve required host-only context against the same snapshot or
fail the job; do not silently omit lore, owner instructions or integrations.
API secrets are resolved in the authenticated host, never copied to logs.
input contains PRIVATE RP and records. Store privately, restrict user access,
bound payload size/storage, and delete under the app's documented retention
policy. Browser metadata stores only jobId, scope, binding and non-content
options; never raw input, key or result text.

All responses:
`{protocol:"scene-reader.execution",version:1,jobId,binding,scope,state}`.
States: accepted, running, completed, skipped, failed, cancelled, unknown.
Completed/skipped status also returns `inputOptions:{pendingUserText}` from the
immutable accepted input, for safe reconstruction after reload. It is private
transport data, never log data. The browser re-hashes it with the current chat;
if nonempty it must still match the composer or the captured last user message.
An acceptance response means the job AND snapshot have been durably stored.
Deduplicate by (origin, authenticated user, jobId). Repeating submit/status or
reconnecting must not start additional model calls. The same jobId with a
different binding must be rejected. Native result/error strings are not logged
or evaluated by the extension.

Completed and skipped require verified ordinary Hub storage write, with:

```
chat.appExecutionV1 = {jobId,binding,scope}
chat.lastJudgment = <ordinary Hub judgment, including inputKey/sourceKey>
history = <ordinary Hub history>
```

Use existing CAS storage and preserve independently stored emotion data.
Immediately before writing, verify the authenticated user, chat/source revision
and superseding/cancelled job state. Never overwrite a newer output/edit or
another conversation. An unchanged opaque hash supplied by the client does not
by itself prove the server source is unchanged. If that check cannot be done,
fail without committing. Return skipped only for the ordinary empty/OOC/disabled
pipeline outcome, with `disposition:"clear"` or `disposition:"retain"` according
to that exact existing Hub branch. Persist OOC bookkeeping before acknowledging.
clear removes the current injection; retain re-registers and verifies the saved
prior judgment (e.g. explicit one-shot OOC retention). Never guess disposition.

The browser reads this result from authenticated Hub storage, validates the
marker and current input/source again, registers through existing injection
placement and verifies readback. completed means prepared and persisted, NOT
confirmed in a main model request. Duplicate completion never re-executes the
native job. The browser's ordinary request receipts still prove inclusion.

## Failure, cancellation and recovery

After submit has been attempted, lost/late acknowledgement, invalid response,
unknown job or bridge disappearance MUST NOT cause browser fallback. Retain the
opaque job record and query status. After native crash restore durable state;
if an upstream request may have executed, expose unknown and require resolution
instead of automatically repeating it. Do not expire unresolved job metadata
into an automatic fresh run.

Explicit cancellation is persisted by the browser before sending cancel.
Native cancel must atomically prohibit result publication and acknowledge
cancelled after it is safe. If already completed, cancellation discards that
result for this consumer and responds cancelled; do not restart it. A missing
cancel acknowledgement leaves a cancel-pending record, retried on reconnection.
Late completion cannot override cancellation. A failed job is terminal with its
upstream activity settled before exposing failed; a subsequent manual run uses
a new ID. Do not represent a still-running upstream call as a settled failure.

On resume/reload the browser queries existing jobs, compares the whole source
binding and never applies across chats, edited messages, changed swipe/settings
or different authenticated scopes. A source mismatch discards local application
of the result. Pending composer text must still match; if its reconstruction is
not possible after reload, reject as stale rather than guess.

No idle polling. Only an outstanding job is queried; pause queries while hidden,
resume on visibility/pageshow/startup. Native owns background work and durable
results. Stop all native wake/CPU work when no job or necessary completion work
exists. Do not hold CPU/wake resources merely to send status updates.

## Acceptance tests for an app implementation

Missing bridge/notification-only interface/version mismatch use original path. Test frame
and origin denial on native side, scoped account changes, lost submit ACK,
reconnect/reload, long hidden period, screen off, cancel ACK loss, late/duplicate
completion, source edit/delete/swipe/room switch, storage failure/CAS conflict,
native process restart, no duplicate billing calls, and zero idle polling.
Use synthetic test data. Extension mocks cannot validate native background lifecycle or
native origin enforcement; those remain mandatory app-side tests.
