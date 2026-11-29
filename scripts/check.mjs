import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
for(const test of ['tests/hub-affect-delivery.mjs','tests/hub-independent-delivery.mjs','tests/hub-character-interpretation.mjs','tests/hub-emotion-fields-v2.mjs','tests/hub-emotion-completion.mjs','tests/hub-emotion-storage-links.mjs','tests/hub-independent-emotions.mjs','tests/hub-emotion-preparation.mjs']){
    const result=spawnSync(process.execPath,[test],{cwd:root,stdio:'inherit'});
    if(result.status!==0)process.exit(result.status||1);
}
async function files(dir){
    const found=[];
    for(const entry of await readdir(dir,{withFileTypes:true})){
        if(['.git','node_modules','downloads','artifacts'].includes(entry.name))continue;
        const file=path.join(dir,entry.name);
        if(entry.isDirectory())found.push(...await files(file));
        else if(/\.(?:mjs|cjs|js)$/.test(entry.name))found.push(file);
    }
    return found;
}
for(const file of await files(root)){
    const result=spawnSync(process.execPath,['--check',file],{cwd:root,stdio:'inherit'});
    if(result.status!==0)process.exit(result.status||1);
}
for(const test of ['tests/hub-browser-without-bridge.mjs','tests/hub-deferred-output.mjs','tests/hub-post-output.mjs','tests/hub-post-output-ownership.mjs','tests/hub-headless.mjs','tests/hub-headless-storage.mjs','tests/hub-app-execution.mjs','tests/hub-native-transport.mjs','tests/hub-preset-entry-host.mjs','tests/hub-entry-macro.mjs','tests/hub-injection-placement.mjs','tests/hub-console.mjs','tests/hub-compact-continuity.mjs','tests/hub-rp-projection.mjs','tests/hub-emotion-isolation.mjs','tests/hub-message-recovery.mjs','tests/hub-storage-recovery.mjs','tests/hub-seasonal.mjs','tests/hub-behavior-toggle.mjs','tests/hub-character-context.mjs','tests/hub-character-macro.mjs','tests/hub-shared-vector.mjs','tests/hub-nanogpt-vector.mjs','tests/hub-embedding-timeouts.mjs','tests/hub-negative-context.mjs','tests/hub-plugin-updater.mjs','tests/hub-npc-reference.mjs','tests/hub-retrieval-scheduling.mjs','tests/hub-story-direction.mjs','tests/hub-cast-binding.mjs','tests/hub-background-boundaries.mjs','tests/hub-world-agency.mjs','tests/hub-role-refactor.mjs','tests/hub-visibility-transport.mjs','tests/hub-visibility-lifecycle.mjs','tests/hub-auxiliary-preservation.mjs','tests/hub-continuity-output.mjs','tests/hub-continuity-fields.mjs','tests/hub-retired-collection.mjs','tests/hub-topic-balance.mjs','tests/hub-character-deletion.mjs','tests/hub-preference-scopes.mjs','tests/hub-room-display-backups.mjs','tests/hub-storage-reclaim.mjs','tests/hub-storage-maintenance.mjs','tests/hub-reclaim-pass.mjs','tests/hub-room-restore.mjs','tests/hub-storage-v2-features.mjs','tests/hub-storage-v2.mjs','tests/hub-shared-storage.mjs','tests/companion-storage.test.js','tests/hub-current-status.mjs','tests/hub-storage-status-links.mjs','tests/hub-knowledge-vault.mjs','tests/hub-recovery-and-presence.mjs','tests/hub-emotion-context.mjs','tests/hub-record-protection.mjs','tests/hub-preset-slots.mjs','tests/hub-compiler-prompts.mjs','tests/hub-emotion-recovery.mjs','tests/hub-mixed-emotions.mjs','tests/hub-character-bundles.mjs','tests/hub-jev-providers.mjs','tests/hub-nanogpt-jev.mjs','tests/hub-runtime.mjs','tests/hub-slash-commands.mjs','tests/hub-draw-opportunities.mjs','tests/hub-request-regression.mjs','tests/hub-diagnostics.mjs','tests/hub-window-size.mjs','tests/hub-parity.mjs','tests/hub-storage-swap.mjs','test.mjs','tests/regression/world-bank.mjs','tests/regression/unified.mjs','tests/regression/storage-lifecycle.mjs','tests/regression/character-phase1.mjs','tests/regression/retrieval-core.mjs','tests/regression/vector-retrieval.mjs','tests/regression/character-volume.mjs','tests/regression/injection-limits.mjs','tests/regression/progress-intensity.mjs','tests/regression/jev-assembly.mjs','tests/regression/character-live-current.mjs','tests/regression/character-transfer.mjs','tests/regression/character-state.mjs','tests/regression/scene-gate.mjs','tests/regression/scene-gate-runtime.mjs','tests/regression/lifecycle-races.mjs','tests/regression/sexual-conduct.mjs','tests/regression/release-integration.mjs','tests/regression/judgment-lifecycle.mjs']){
    const result=spawnSync(process.execPath,[test],{cwd:root,stdio:'inherit'});
    if(result.status!==0)process.exit(result.status||1);
}
const continuityRecovery=spawnSync(process.execPath,['tests/hub-continuity-recovery.mjs'],{cwd:root,stdio:'inherit'});
const continuityDiagnostics=spawnSync(process.execPath,['tests/hub-continuity-diagnostics.mjs'],{cwd:root,stdio:'inherit'});
if(continuityDiagnostics.status!==0)process.exit(continuityDiagnostics.status||1);
if(continuityRecovery.status!==0)process.exit(continuityRecovery.status||1);
const embeddingPreparation=spawnSync(process.execPath,['tests/hub-embedding-preparation.mjs'],{cwd:root,stdio:'inherit'});
if(embeddingPreparation.status!==0)process.exit(embeddingPreparation.status||1);
const classificationChecks=spawnSync(process.execPath,['tests/hub-classification-routing.mjs'],{cwd:root,stdio:'inherit'});
if(classificationChecks.status!==0)process.exit(classificationChecks.status||1);
const stopChecks=spawnSync(process.execPath,['tests/hub-stop-boundaries.mjs'],{cwd:root,stdio:'inherit'});
if(stopChecks.status!==0)process.exit(stopChecks.status||1);
const opportunityChecks=spawnSync(process.execPath,['tests/hub-opportunity-upgrade.mjs'],{cwd:root,stdio:'inherit'});
if(opportunityChecks.status!==0)process.exit(opportunityChecks.status||1);
const negativeRoutingChecks=spawnSync(process.execPath,['tests/hub-negative-routing.mjs'],{cwd:root,stdio:'inherit'});
if(negativeRoutingChecks.status!==0)process.exit(negativeRoutingChecks.status||1);
for(const test of ['tests/hub-npc-delivery.mjs','tests/hub-request-ownership.mjs','tests/hub-progression-flexibility.mjs']){
    const result=spawnSync(process.execPath,[test],{cwd:root,stdio:'inherit'});
    if(result.status!==0)process.exit(result.status||1);
}
console.log('All source syntax and regression checks passed. Browser integration: npm run test:browser.');
