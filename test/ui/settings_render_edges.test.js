import assert from 'node:assert/strict';
import { useBrowser } from '../helpers/ui_fixture.js';
import { uiCase67 } from '../helpers/ui_workflows67.js';
import { gateMethod, waitGate, releaseGate, unlockWorkflow } from '../helpers/workflow_ui_fixture.js';
const f = useBrowser();

// renderSettings awaits each section; an older render that resumes after a newer unlock must stop before the next one.
// Each case observes the call that directly follows its awaited section.
for (const [label, objectPath, method, nextPath, nextMethod] of [['pending import', 'window.__yose_app.settingsController', 'renderPendingImport', 'window.__yose_app.authController', 'updateKeyDisplay'], ['budget settings', 'window.__yose_app.budgetSettingsController', 'render', 'window.__yose_app.masterController', 'renderMasterManagement']]) uiCase67(f, `stops an obsolete settings render after its ${label} section`, async d => {
	await gateMethod(d, objectPath, method, { afterRead: true });
	try {
		await d.evaluate('void(window.__oldSettings67=window.__yose_app.settingsController.renderSettings())'); await waitGate(d); await unlockWorkflow(d);
		await d.evaluate(`(()=>{const owner=${nextPath},name=${JSON.stringify(nextMethod)},original=owner[name];window.__nextCalls67=0;owner[name]=function(...args){window.__nextCalls67++;return original.apply(this,args);};window.__restoreNext67=()=>{owner[name]=original;};})()`);
		await releaseGate(d); await d.evaluate('window.__oldSettings67');
		assert.equal(await d.evaluate('window.__nextCalls67'), 0, `the obsolete render must stop before ${nextMethod}`);
	} finally { await d.evaluate('window.__workflowGates.forEach(g=>g.release?.())'); await d.evaluate('window.__restoreNext67?.()'); await d.evaluate('Promise.allSettled([window.__oldSettings67])'); }
});

uiCase67(f, 'opens the key setup details while no public key has been generated', async d => {
	const before = await d.evaluate('window.__yose_app.authController.publicKeyBase64');
	try {
		await d.evaluate('(async()=>{const app=window.__yose_app;app.authController.publicKeyBase64=null;await app.settingsController.renderSettings();})()');
		assert.deepEqual(await d.evaluate('["key-configured-badge","key-configured-summary","key-mgmt-details"].map(id=>document.getElementById(id).style.display)'), ['none', 'none', 'block']);
	} finally { await d.evaluate(`window.__yose_app.authController.publicKeyBase64=${JSON.stringify(before)}`); }
	await d.evaluate('window.__yose_app.settingsController.renderSettings()');
	assert.equal(await d.evaluate('document.getElementById("key-configured-badge").style.display'), 'inline-block');
});
