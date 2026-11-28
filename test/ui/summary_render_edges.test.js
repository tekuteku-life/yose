import assert from 'node:assert/strict';
import { useBrowser, transaction } from '../helpers/ui_fixture.js';
import { uiCase67 } from '../helpers/ui_workflows67.js';
import { gateMethod, waitGate, releaseGate } from '../helpers/workflow_ui_fixture.js';
const f = useBrowser();
const html = (d, id) => d.evaluate(`document.getElementById(${JSON.stringify(id)}).innerHTML`);

// A breakdown that reads the settings itself must not draw after a newer render or an expired session.
uiCase67(f, 'drops a category breakdown whose settings read finishes after a newer summary render', async d => {
	const before = await html(d, 'category-breakdown-list');
	await gateMethod(d, 'window.__yose_app.db', 'getMasterConfig', { afterRead: true });
	try {
		await d.evaluate('void(window.__breakdown67=window.__yose_app.summaryController.renderCategoryBreakdownList({ cat_food: { total: 1234 } }, null))'); await waitGate(d);
		await d.evaluate('window.__yose_app.summaryController.renderVersion++');
		await releaseGate(d); await d.evaluate('window.__breakdown67');
		assert.equal(await html(d, 'category-breakdown-list'), before);
	} finally { await d.evaluate('window.__workflowGates.forEach(g=>g.release?.())'); await d.evaluate('Promise.allSettled([window.__breakdown67])'); }
});

uiCase67(f, 'drops account balances whose settings read finishes after the session expired', async d => {
	const rows = JSON.stringify([transaction('balance_probe67', { amount: 987654 })]);
	const before = await html(d, 'account-balances-list');
	await gateMethod(d, 'window.__yose_app.db', 'getMasterConfig', { afterRead: true });
	try {
		await d.evaluate(`window.__balancesValid67=true;void(window.__balances67=window.__yose_app.summaryController.renderAccountBalances(null, ${rows}, null, { isSessionValid: () => window.__balancesValid67 }))`); await waitGate(d);
		await d.evaluate('window.__balancesValid67=false');
		await releaseGate(d); await d.evaluate('window.__balances67');
		assert.equal(await html(d, 'account-balances-list'), before);
	} finally { await d.evaluate('window.__workflowGates.forEach(g=>g.release?.())'); await d.evaluate('Promise.allSettled([window.__balances67])'); }
	// The same call with a valid session does draw the probe amount, so the unchanged list above means the render stopped.
	await d.evaluate(`window.__yose_app.summaryController.renderAccountBalances(null, ${rows}, null)`);
	assert.match(await html(d, 'account-balances-list'), /987,654/);
});

uiCase67(f, 'ignores tag search input before the first summary render has loaded transactions', async d => {
	const before = await html(d, 'tag-breakdown-list');
	await d.evaluate('window.__yose_app.summaryController.lastTransactions=null');
	await d.fill('#input-tag-search', '食費');
	assert.equal(await d.evaluate('window.__yose_app.summaryController.tagSearchQuery'), '食費');
	assert.equal(await html(d, 'tag-breakdown-list'), before);
});
