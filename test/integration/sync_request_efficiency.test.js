import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { YoseDB } from '../../js/db.js';
import { SyncManager } from '../../js/sync.js';
import { generateDatabaseMasterKey, generateEd25519KeyPair, exportPublicKeyBase64, computeStateVersion } from '../../js/crypto.js';
import { sharedMasterConfig } from '../../js/logic/master_sync.js';
import { transaction } from '../helpers/ui_fixture.js';
import { MockGasEnvironment } from '../helpers/gas_mock.js';

const gas = createRequire(import.meta.url)('../../gas/Code.gs');
const renameWallet = name => config => { config.accounts.find(account => account.id === 'acc_wallet').name = name; };
const serverWalletName = () => gas.loadJsonFile('master_config.json').accounts.find(account => account.id === 'acc_wallet').name;

describe('R/E/I-4.10 synchronization sends only the requests that can change the result', () => {
	let env, db, sync, actions, responses;
	beforeEach(async () => {
		env = new MockGasEnvironment(); env.setupGlobals();
		db = new YoseDB(); await db.init(); db.setEncryptionKey(await generateDatabaseMasterKey());
		await db.saveSnapshot({ ...await db.getSnapshot(), last_closed_month: null });
		const keys = await generateEd25519KeyPair();
		PropertiesService.getScriptProperties().setProperty('USER_PUBLIC_KEYS', await exportPublicKeyBase64(keys.publicKey));
		assert.equal(gas.handleUpdateMaster({ master_config: await db.getMasterConfig(), base_version: JSON.stringify({ schema_version: 2 }) }).success, true);
		gas.saveJsonFile('summary_snapshot.json', await db.getSnapshot());
		gas.saveJsonFile('pending_diffs.json', { schema_version: 2, transactions: [] });
		actions = []; responses = [];
		sync = new SyncManager({ db, privateKey: keys.privateKey, gasUrl: 'https://gas.test', customFetch: async (_url, options) => {
			const action = JSON.parse(options.body).action, response = gas.doPost({ postData: { contents: options.body } });
			actions.push(action); responses.push({ action, response });
			return { ok: true, text: async () => JSON.stringify(response) };
		} });
	});
	afterEach(() => env.teardownGlobals());
	const settle = async () => { assert.equal((await sync.syncBidirectional()).status, 'synced'); actions.length = 0; responses.length = 0; };

	it('receives once when neither side has anything to send, and still applies changes from another device', async () => {
		assert.equal((await sync.syncBidirectional()).status, 'synced');
		assert.deepEqual(actions, ['fetch_state'], 'an unchanged first device has no settings or transactions to send');
		actions.length = 0;
		assert.equal((await sync.syncBidirectional()).status, 'synced');
		assert.deepEqual(actions, ['fetch_state']);
		actions.length = 0;
		gas.saveJsonFile('pending_diffs.json', { schema_version: 2, transactions: [transaction('other_device')] });
		const result = await sync.syncBidirectional();
		assert.deepEqual(actions, ['fetch_state']);
		assert.equal(result.downloaded_count, 1);
		assert.equal((await db.getTransaction('other_device')).sync_status, 'synced');
		assert.equal((await db.getAnalyticsState()).historyOptions.historyComplete, true, 'the single receive keeps the complete-history proof');
	});

	it('sends local transactions between two receives without fetching settings that are already settled', async () => {
		await settle();
		await db.putTransaction(transaction('local_new'));
		const result = await sync.syncBidirectional();
		assert.deepEqual(actions, ['fetch_state', 'push_diff', 'fetch_state']);
		assert.equal(result.synced_count, 1);
		assert.equal((await db.getTransaction('local_new')).sync_status, 'synced');
		assert.ok(gas.loadJsonFile('pending_diffs.json').transactions.some(tx => tx.id === 'local_new'));
		assert.equal((await db.getAnalyticsState()).historyOptions.historyComplete, true);
	});

	it('re-receives after uploading changed settings even when no transaction is pending', async () => {
		await settle();
		await db.mutateMasterConfig(renameWallet('財布（更新）'));
		assert.equal((await sync.syncBidirectional()).status, 'synced');
		assert.deepEqual(actions, ['fetch_state', 'update_master', 'fetch_state']);
		assert.equal(serverWalletName(), '財布（更新）');
		assert.equal(await db.hasUnsyncedMasterConfig(), false);
	});

	it('uploads a settings edit made after the first receive before the transactions that may use it', async () => {
		await settle();
		const commit = db.commitMasterSync.bind(db); let edited = false;
		db.commitMasterSync = async (...args) => {
			const result = await commit(...args);
			if (!edited) {
				edited = true;
				await db.mutateMasterConfig(config => { config.accounts.push({ id: 'acc_added_mid_sync', name: '同期中に追加', type: 'bank', is_asset: true, initial_balance: 0 }); });
				await db.putTransaction(transaction('uses_added_account', { account_id: 'acc_added_mid_sync' }));
			}
			return result;
		};
		const result = await sync.syncBidirectional();
		assert.equal(result.status, 'synced');
		assert.deepEqual(actions, ['fetch_state', 'fetch_master', 'update_master', 'push_diff', 'fetch_state']);
		assert.ok(gas.loadJsonFile('master_config.json').accounts.some(account => account.id === 'acc_added_mid_sync'));
		assert.equal((await db.getTransaction('uses_added_account')).sync_status, 'synced');
	});

	describe('push-only sending', () => {
		it('fetches the server settings before a standalone send even when the local settings are unchanged', async () => {
			await settle();
			await db.putTransaction(transaction('after_save'));
			assert.equal((await sync.syncPendingDiffs()).status, 'synced');
			assert.deepEqual(actions, ['fetch_master', 'push_diff'], 'the response may reference settings that only the server has');
		});
		it('uploads locally changed settings first', async () => {
			await settle();
			await db.mutateMasterConfig(renameWallet('送信前に変更'));
			await db.putTransaction(transaction('after_settings_edit'));
			assert.equal((await sync.syncPendingDiffs()).status, 'synced');
			assert.deepEqual(actions, ['fetch_master', 'update_master', 'push_diff']);
			assert.equal(serverWalletName(), '送信前に変更');
		});
		it('reconciles settings on a device that has never synchronized them', async () => {
			await db.mutateMasterConfig(config => { config.accounts.push({ id: 'acc_first_device', name: '初回端末の口座', type: 'bank', is_asset: true, initial_balance: 0 }); });
			await db.putTransaction(transaction('first_push', { account_id: 'acc_first_device' }));
			assert.equal(await db.getMasterSyncBase(), null);
			assert.equal((await sync.syncPendingDiffs()).status, 'synced');
			assert.deepEqual(actions, ['fetch_master', 'update_master', 'push_diff'], 'without an accepted base the server may lack the referenced account');
			assert.ok(gas.loadJsonFile('pending_diffs.json').transactions.some(tx => tx.id === 'first_push'));
		});
	});

	// A send outside a bidirectional attempt has not received the server settings yet. Its response may hold rows that use
	// settings another device added after this device's base, so those settings must be fetched before the send.
	describe('standalone sending after another device changed the server settings', () => {
		const addServerCategory = () => {
			const config = gas.loadJsonFile('master_config.json');
			config.categories.push({ id: 'cat_other_device', type: 'expense', name: '他端末の費目', sort_order: 99, is_archived: false, subcategories: [] });
			gas.saveJsonFile('master_config.json', config);
		};
		const usesOther = (id, extra = {}) => transaction(id, { category_id: 'cat_other_device', actual_category_id: 'cat_other_device', updated_at: '2026-10-25T00:00:00Z', ...extra });
		const hasOtherCategory = async () => (await db.getMasterConfig()).categories.some(category => category.id === 'cat_other_device');

		it('commits a push_diff conflict that uses a category added on another device', async () => {
			await settle();
			await db.putTransaction(transaction('shared_row', { updated_at: '2026-10-21T00:00:00Z' }));
			addServerCategory();
			gas.saveJsonFile('pending_diffs.json', { schema_version: 2, transactions: [usesOther('shared_row')] });
			assert.equal((await sync.syncPendingDiffs()).status, 'synced');
			assert.deepEqual(actions, ['fetch_master', 'push_diff']);
			assert.equal(await hasOtherCategory(), true);
			assert.equal((await db.getTransaction('shared_row')).category_id, 'cat_other_device');
		});

		it('closes the month locally when the closed records use a category added on another device', async () => {
			await settle();
			await db.putTransaction(transaction('before_close', { date: '2026-09-10', target_month: '2026-09' }));
			addServerCategory();
			gas.saveJsonFile('pending_diffs.json', { schema_version: 2, transactions: [usesOther('other_device_closed', { date: '2026-09-12', target_month: '2026-09' })] });
			await sync.closeMonth('2026-09');
			assert.deepEqual(actions, ['fetch_master', 'push_diff', 'close_month']);
			assert.equal(gas.loadJsonFile('summary_snapshot.json').last_closed_month, '2026-09');
			assert.equal((await db.getSnapshot()).last_closed_month, '2026-09');
			assert.equal((await db.getTransaction('other_device_closed')).category_id, 'cat_other_device');
		});

		it('commits a retroactive conflict that uses a category added on another device', async () => {
			await settle();
			const original = await db.putTransaction(transaction('retro_shared', { updated_at: '2026-10-21T00:00:00Z' }));
			addServerCategory();
			// Newer than the locally re-stamped edit, so the server keeps its row and returns it as the conflict.
			gas.saveJsonFile('pending_diffs.json', { schema_version: 2, transactions: [usesOther('retro_shared', { updated_at: '2099-01-01T00:00:00Z' })] });
			await sync.sendRetroactiveUpdate({ ...original, amount: 321 });
			assert.deepEqual(actions, ['fetch_master', 'retroactive_update']);
			assert.equal((await db.getTransaction('retro_shared')).category_id, 'cat_other_device');
			assert.equal(await hasOtherCategory(), true);
		});

		it('relies on the settings received earlier in the same bidirectional attempt', async () => {
			await settle();
			addServerCategory();
			gas.saveJsonFile('pending_diffs.json', { schema_version: 2, transactions: [usesOther('received_first')] });
			await db.putTransaction(transaction('sent_after_receive'));
			assert.equal((await sync.syncBidirectional()).status, 'synced');
			assert.deepEqual(actions, ['fetch_state', 'push_diff', 'fetch_state']);
			assert.equal(await hasOtherCategory(), true);
		});

		it('fetches the settings before closing a month even when nothing is pending', async () => {
			await settle();
			addServerCategory();
			gas.saveJsonFile('pending_diffs.json', { schema_version: 2, transactions: [usesOther('other_sep', { date: '2026-09-12', target_month: '2026-09' })] });
			assert.deepEqual(await db.getUnsyncedTransactions(), []);
			await sync.closeMonth('2026-09');
			assert.deepEqual(actions, ['fetch_master', 'close_month']);
			assert.equal((await db.getSnapshot()).last_closed_month, '2026-09');
			assert.equal((await db.getTransaction('other_sep')).category_id, 'cat_other_device');
		});

		// Settings received before a user confirmation may be outdated once the user answers.
		it('fetches the settings again after waiting for a reclose confirmation', async () => {
			gas.handleAction('close_month', { target_month: '2026-08', approved_planned: [] });
			await settle();
			await db.putTransaction(transaction('local_aug', { date: '2026-08-20', target_month: '2026-08' }));
			const result = await sync.syncBidirectional({ approveReclose: async () => {
				addServerCategory();
				assert.equal(gas.handleAction('retroactive_update', { transaction: usesOther('other_aug', { date: '2026-08-12', target_month: '2026-08', reclose_approved_months: ['2026-08'] }) }).success, true);
				return true;
			} });
			assert.equal(result.status, 'synced', result.error);
			assert.deepEqual(actions, ['fetch_state', 'fetch_master', 'push_diff', 'fetch_state']);
			assert.equal((await db.getTransaction('local_aug')).sync_status, 'synced');
			assert.ok((await db.getSnapshot()).monthly_summaries['2026-08'].by_category.cat_other_device);
		});

		it('fetches the settings again after waiting for a settings conflict choice', async () => {
			await settle();
			await db.mutateMasterConfig(renameWallet('手元の財布'));
			const server = gas.loadJsonFile('master_config.json');
			server.accounts.find(account => account.id === 'acc_wallet').name = 'サーバーの財布';
			gas.saveJsonFile('master_config.json', server);
			await db.putTransaction(transaction('shared_row', { updated_at: '2026-10-21T00:00:00Z' }));
			const result = await sync.syncBidirectional({ approveMasterConflict: async (_paths, details) => {
				addServerCategory();
				gas.saveJsonFile('pending_diffs.json', { schema_version: 2, transactions: [usesOther('shared_row')] });
				return Object.fromEntries(details.map(detail => [detail.id, 'remote']));
			} });
			assert.equal(result.status, 'synced', result.error);
			assert.deepEqual(actions, ['fetch_state', 'fetch_master', 'push_diff', 'fetch_state']);
			assert.equal((await db.getTransaction('shared_row')).category_id, 'cat_other_device');
			assert.equal(await hasOtherCategory(), true);
		});
	});

	describe('local writes of received settings', () => {
		const rawSettings = async () => ({ master: await db.getRaw('master_config', 'current'), base: await db.getRaw('master_config', 'sync_base') });
		it('keeps the stored ciphertext of unchanged settings and base on a receive or a settings fetch', async () => {
			await settle();
			const before = await rawSettings();
			assert.equal(before.master.encrypted, true); assert.equal(before.base.encrypted, true);
			await sync.syncBidirectional();
			await sync.syncMaster();
			assert.deepEqual(await rawSettings(), before);
		});
		it('rewrites only the record whose content changed', async () => {
			await settle();
			const before = await rawSettings();
			const server = gas.loadJsonFile('master_config.json');
			server.accounts.find(account => account.id === 'acc_wallet').name = '他端末で変更';
			gas.saveJsonFile('master_config.json', server);
			await sync.syncBidirectional();
			const after = await rawSettings();
			assert.notDeepEqual(after.master, before.master); assert.notDeepEqual(after.base, before.base);
			assert.equal((await db.getMasterSyncBase()).accounts.find(account => account.id === 'acc_wallet').name, '他端末で変更');
		});
		it('encrypts settings and base that are still stored in plain form', async () => {
			await settle();
			await db.putRaw('master_config', await db.getMasterConfig(), 'current');
			await db.putRaw('master_config', await db.getMasterSyncBase(), 'sync_base');
			assert.equal((await rawSettings()).base.encrypted, undefined);
			await sync.syncBidirectional();
			const after = await rawSettings();
			assert.equal(after.master.encrypted, true); assert.equal(after.base.encrypted, true);
		});
	});

	describe('state version digest', () => {
		it('reports the SHA-256 of the canonical received state instead of echoing the state', async () => {
			gas.saveJsonFile('pending_diffs.json', { schema_version: 2, transactions: [transaction('多言語_😀', { memo: '家計簿メモ 😀   "quoted"' })] });
			gas.saveJsonFile('archives/2026-08.json', { schema_version: 2, transactions: [transaction('archived_digest', { date: '2026-08-01', target_month: '2026-08' })] });
			await sync.syncBidirectional();
			const fetched = responses.find(entry => entry.action === 'fetch_state').response;
			assert.match(fetched.state_version, /^[0-9a-f]{64}$/);
			assert.equal(fetched.state_version, await computeStateVersion(fetched));
			const withoutVersion = { ...fetched }; delete withoutVersion.state_version;
			assert.ok(JSON.stringify(fetched).length < JSON.stringify(withoutVersion).length + 100, 'the version must not duplicate the state');
			assert.equal((await db.getAnalyticsState()).historyOptions.historyComplete, true);
		});
		it('rejects a complete import bound to a version in the previous full-text format', async () => {
			const current = gas.handleAction('fetch_state', {});
			const legacyBase = gas.canonicalJsonStringify({ master_config: current.master_config, snapshot: current.snapshot, pending_diffs: current.pending_diffs, archived_transactions: current.archived_transactions, archive_months: current.archive_months });
			const data = { schema_version: 2, export_type: 'master_config', master_config: sharedMasterConfig(await db.getMasterConfig()) };
			const before = gas.handleAction('fetch_state', {}).state_version;
			const stale = gas.handleAction('replace_import', { import_id: 'legacy-base', base_version: legacyBase, data });
			assert.equal(stale.success, false); assert.match(stale.error, /競合/);
			assert.equal(gas.handleAction('fetch_state', {}).state_version, before);
			assert.equal(gas.handleAction('replace_import', { import_id: 'digest-base', base_version: before, data }).success, true);
		});
	});
});
