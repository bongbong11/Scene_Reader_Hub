// These are host-bound entry points, not replacement decision rules.
// Pure question/policy/character/injection helpers come from existing Hub modules.
export const HEADLESS_HOST_METHODS=Object.freeze([
 'getContext','currentInputKey','recentContext','selectedWorld','stableFingerprint',
 'callJev','ownerPrompt','readCharm','readCharacterLorebooks','mergeMemory',
]);
export function validateHeadlessBindings(bindings){
 if(!bindings?.settings||!bindings?.characterStore||HEADLESS_HOST_METHODS.some(key=>typeof bindings[key]!=='function'))
  throw Object.assign(new Error('Headless host bindings are incomplete.'),{code:'HEADLESS_BINDINGS_MISSING'});
 if(bindings.settings.enabled&&typeof bindings.vectorRetrieval?.search!=='function')
  throw Object.assign(new Error('Headless retrieval adapter is unavailable.'),{code:'HEADLESS_BINDINGS_MISSING'});
 return bindings;
}
