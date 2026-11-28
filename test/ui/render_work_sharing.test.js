import assert from 'node:assert/strict';
import { useBrowser, seed, transaction } from '../helpers/ui_fixture.js';
import { uiCase67 } from '../helpers/ui_workflows67.js';
import { gateMethod, waitGate, releaseGate, unlockWorkflow } from '../helpers/workflow_ui_fixture.js';
const f = useBrowser();

// Counts settings reads while `expression` runs; the original read is restored afterwards.
const readsDuring = (d, expression, { failFirst = false } = {}) => d.evaluate(`(async()=>{
	const app=window.__yose_app,read=app.db.getMasterConfig;let reads=0;
	app.db.getMasterConfig=function(...args){reads++;if(${failFirst}&&reads===1)return Promise.reject(new Error('read failed'));return read.apply(this,args);};
	try{await (${expression});}finally{app.db.getMasterConfig=read;}
	return reads;
})()`);
const options = id => d => d.evaluate(`Array.from(document.getElementById(${JSON.stringify(id)}).options).map(option=>option.value)`);

uiCase67(f, 'fills every input option from one settings read', async d => {
	await d.evaluate('document.getElementById("select-category").value="cat_food"');
	assert.equal(await readsDuring(d, 'window.__yose_app.txInputController.populateMasterDropdowns()'), 1);
	assert.ok((await options('select-account')(d)).length > 0);
	assert.ok((await options('select-category')(d)).includes('cat_food'));
	assert.ok((await options('select-subcategory')(d)).length > 1, 'subcategories come from the same read');
	assert.equal(await readsDuring(d, 'window.__yose_app.txInputController.switchInputMode("point")'), 1);
	assert.equal(await readsDuring(d, 'window.__yose_app.txInputController.switchInputMode("normal")'), 1);
});

uiCase67(f, 'applies a remembered memo category and both subcategories from one settings read', async d => {
	await d.evaluate(`(async()=>{
		const app=window.__yose_app,config=await app.db.getMasterConfig(),food=config.categories.find(c=>c.id==='cat_food');
		app.txInputController.memoHistoryMap={'昼食67':{category_id:'cat_food',subcategory_id:food.subcategories[0].id}};
		document.getElementById('input-type').value='expense';document.getElementById('input-memo').value='昼食67';
		document.getElementById('chk-sync-actual-category').checked=true;window.__sub67=food.subcategories[0].id;
	})()`);
	assert.equal(await readsDuring(d, 'window.__yose_app.txInputController.handleMemoChange("昼食67")'), 1);
	assert.equal(await d.evaluate('document.getElementById("select-subcategory").value'), await d.evaluate('window.__sub67'));
	assert.equal(await d.evaluate('document.getElementById("select-actual-subcategory").value'), await d.evaluate('window.__sub67'));
});

uiCase67(f, 'opens the edit form and changes its type with one settings read each', async d => {
	await seed(d, [transaction('share_edit67', { category_id: 'cat_food', actual_category_id: 'cat_food' })]);
	assert.equal(await readsDuring(d, 'window.__yose_app.txEditController.openEditTransactionModal("share_edit67")'), 1);
	assert.equal(await d.isVisible('#modal-edit-tx'), true);
	assert.ok((await options('edit-tx-subcategory')(d)).length > 1);
	await d.evaluate('document.getElementById("edit-tx-type").value="income"');
	assert.equal(await readsDuring(d, 'window.__yose_app.txEditController.populateTypeCategories("income")'), 1);
	assert.ok((await options('edit-tx-category')(d)).includes('cat_income_main'), 'income categories are listed');
	await d.evaluate('window.__yose_app.txEditController.close()');
});

uiCase67(f, 'sets theme and panes from one settings read and falls back per step when that read fails', async d => {
	await d.evaluate('window.__yose_app.db.mutateMasterConfig(c=>({...c,theme:"dark",collapsed_panes:{...c.collapsed_panes,"card-theme-setting":true}}))');
	assert.equal(await readsDuring(d, 'window.__yose_app.initDisplayState()'), 1);
	assert.equal(await d.evaluate('window.__yose_app.currentThemePreference'), 'dark');
	assert.equal(await d.evaluate('document.getElementById("card-theme-setting").classList.contains("collapsed")'), true);
	// A failed shared read leaves each step to read again, so both still apply the saved state.
	await d.evaluate('window.__yose_app.applyTheme("light")');
	assert.equal(await readsDuring(d, 'window.__yose_app.initDisplayState()', { failFirst: true }), 3);
	assert.equal(await d.evaluate('window.__yose_app.currentThemePreference'), 'dark');
	await d.evaluate('window.__yose_app.db.mutateMasterConfig(c=>({...c,theme:"system",collapsed_panes:{...c.collapsed_panes,"card-theme-setting":false}}))');
	await d.evaluate('window.__yose_app.initDisplayState()');
});

uiCase67(f, 'renders the transaction list once per drilldown and falls back to all for an id without an option', async d => {
	await seed(d, [transaction('drill67', { account_id: 'acc_wallet', category_id: 'cat_food', tags: ['旅行67'] })]);
	await d.evaluate(`(()=>{const list=window.__yose_app.txListController,render=list.renderMonthTransactions;window.__listRenders67=0;list.renderMonthTransactions=function(...args){window.__listRenders67++;return render.apply(this,args);};window.__restores67.push(()=>{list.renderMonthTransactions=render;});})()`);
	await d.evaluate('(async()=>{const app=window.__yose_app;Object.assign(app,{analyticsTarget:"cashflow",analyticsGranularity:"monthly",currentMonth:"2026-10",selectedYear:"2026"});await app.summaryController.renderSummary();window.__listRenders67=0;await app.summaryController.applyDrilldownFilter({accountId:"acc_wallet",tag:"旅行67"});})()');
	assert.equal(await d.evaluate('window.__listRenders67'), 1);
	assert.deepEqual(await d.evaluate('["select-account-filter","select-category-filter","select-tag-filter"].map(id=>document.getElementById(id).value)'), ['acc_wallet', 'all', '旅行67']);
	assert.equal(await d.evaluate('document.querySelectorAll("#month-tx-list .tx-item").length'), 1, 'only the drilled row is listed');
	await d.evaluate('window.__yose_app.summaryController.applyDrilldownFilter({accountId:"acc_removed67"})');
	assert.equal(await d.evaluate('document.getElementById("select-account-filter").value'), 'all');
});

uiCase67(f, 'keeps a drilldown selection when a newer list render supersedes the one that asked for it', async d => {
	await seed(d, [transaction('drill_race67', { account_id: 'acc_wallet', category_id: 'cat_food', tags: ['競合67'] })]);
	await d.evaluate('(async()=>{const app=window.__yose_app;Object.assign(app,{analyticsTarget:"cashflow",analyticsGranularity:"monthly",currentMonth:"2026-10",selectedYear:"2026"});await app.summaryController.renderSummary();})()');
	await gateMethod(d, 'window.__yose_app.db', 'getTransactions', { afterRead: true });
	try {
		await d.evaluate('void(window.__drill67=window.__yose_app.summaryController.applyDrilldownFilter({accountId:"acc_wallet",tag:"競合67"}))'); await waitGate(d);
		// A refresh (for example after a background sync) renders the list while the drilldown's read is held.
		await d.evaluate('window.__yose_app.txListController.renderMonthTransactions()');
		await releaseGate(d); await d.evaluate('window.__drill67');
	} finally { await d.evaluate('window.__workflowGates.forEach(g=>g.release?.())'); await d.evaluate('Promise.allSettled([window.__drill67])'); }
	assert.deepEqual(await d.evaluate('["select-account-filter","select-tag-filter"].map(id=>document.getElementById(id).value)'), ['acc_wallet', '競合67']);
	assert.equal(await d.evaluate('document.querySelectorAll("#month-tx-list .tx-item").length'), 1);
	assert.equal(await d.evaluate('window.__yose_app.txListController.pendingFilters'), null);
});

// A drilldown that its own session no longer owns must not filter a later list.
const resetFilters = d => d.evaluate('(async()=>{const app=window.__yose_app;Object.assign(app,{analyticsTarget:"cashflow",analyticsGranularity:"monthly",currentMonth:"2026-10",selectedYear:"2026"});for(const id of ["select-account-filter","select-category-filter","select-tag-filter"])document.getElementById(id).value="all";await app.summaryController.renderSummary();})()');
const accountFilter = d => d.evaluate('document.getElementById("select-account-filter").value');

uiCase67(f, 'drops a drilldown selection when the app locks while its list read is pending', async d => {
	await seed(d, [transaction('drill_lock67', { account_id: 'acc_wallet', category_id: 'cat_food' })]);
	await resetFilters(d);
	await gateMethod(d, 'window.__yose_app.db', 'getTransactions', { afterRead: true });
	try {
		await d.evaluate('void(window.__drill67=window.__yose_app.summaryController.applyDrilldownFilter({accountId:"acc_wallet"}))'); await waitGate(d);
		// Locking and unlocking starts a new session whose own refresh renders the list.
		await unlockWorkflow(d);
		await releaseGate(d); await d.evaluate('Promise.allSettled([window.__drill67])');
	} finally { await d.evaluate('window.__workflowGates.forEach(g=>g.release?.())'); await d.evaluate('Promise.allSettled([window.__drill67])'); }
	await d.evaluate('window.__yose_app.txListController.renderMonthTransactions()');
	assert.equal(await accountFilter(d), 'all');
	assert.equal(await d.evaluate('window.__yose_app.txListController.pendingFilters'), null);
});

uiCase67(f, 'drops a drilldown selection whose own list render failed', async d => {
	await seed(d, [transaction('drill_fail67', { account_id: 'acc_wallet', category_id: 'cat_food' })]);
	await resetFilters(d);
	await gateMethod(d, 'window.__yose_app.db', 'getTransactions', { reject: true });
	try {
		await d.evaluate('void(window.__drill67=window.__yose_app.summaryController.applyDrilldownFilter({accountId:"acc_wallet"}).then(()=>"done",error=>error.message))'); await waitGate(d);
		await releaseGate(d);
		assert.match(await d.evaluate('window.__drill67'), /WORKFLOW/);
	} finally { await d.evaluate('window.__workflowGates.forEach(g=>g.release?.())'); await d.evaluate('Promise.allSettled([window.__drill67])'); }
	assert.equal(await d.evaluate('window.__yose_app.txListController.pendingFilters'), null);
	await d.evaluate('window.__yose_app.txListController.renderMonthTransactions()');
	assert.equal(await accountFilter(d), 'all');
});

// When the shared read fails, each step reads again; a session that ends during that re-read must not change the display.
for (const [step, hold] of [['theme', 2], ['panes', 3]]) uiCase67(f, `leaves the display unchanged when the session ends during the ${step} re-read after a failed shared read`, async d => {
	await d.evaluate('window.__yose_app.db.mutateMasterConfig(c=>({...c,theme:"dark",collapsed_panes:{...c.collapsed_panes,"card-theme-setting":true}}))');
	// The stored fallback differs from the shown theme, so applying it after expiry would be visible.
	await d.evaluate('(()=>{const app=window.__yose_app;app.applyTheme("light");localStorage.setItem("yose_theme_preference","system");document.getElementById("card-theme-setting").classList.remove("collapsed");})()');
	await d.evaluate(`(()=>{
		const app=window.__yose_app,read=app.db.getMasterConfig;let calls=0;window.__displayValid67=true;window.__holdDisplay67=null;
		app.db.getMasterConfig=async function(...args){calls++;if(calls===1)throw new Error('shared read failed');const result=await read.apply(this,args);if(calls===${hold})await new Promise(resolve=>window.__holdDisplay67=resolve);return result;};
		window.__restores67.push(()=>{app.db.getMasterConfig=read;});
		window.__display67=app.initDisplayState({isSessionValid:()=>window.__displayValid67});
	})()`);
	await d.waitFor('typeof window.__holdDisplay67==="function"');
	await d.evaluate('window.__displayValid67=false;window.__holdDisplay67();');
	await d.evaluate('window.__display67');
	// The theme step finished before the panes re-read was held, so only the held step and the steps after it are skipped.
	assert.equal(await d.evaluate('window.__yose_app.currentThemePreference'), step === 'theme' ? 'light' : 'dark');
	assert.equal(await d.evaluate('document.getElementById("card-theme-setting").classList.contains("collapsed")'), false);
	await d.evaluate('window.__yose_app.db.mutateMasterConfig(c=>({...c,theme:"system",collapsed_panes:{...c.collapsed_panes,"card-theme-setting":false}}))');
	await d.evaluate('window.__yose_app.applyTheme("system")');
});
