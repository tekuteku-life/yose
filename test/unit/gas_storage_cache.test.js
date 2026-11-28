import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DEFAULT_MASTER_CONFIG, DEFAULT_SUMMARY_SNAPSHOT } from '../../js/db.js';
import { createSignedRequest, generateEd25519KeyPair, exportPublicKeyBase64, computeStateVersion, canonicalJsonStringify } from '../../js/crypto.js';
import { MockGasEnvironment, MockSheet, MockSpreadsheet } from '../helpers/gas_mock.js';
import { transaction } from '../helpers/ui_fixture.js';

const gas = createRequire(import.meta.url)('../../gas/Code.gs');
const MONTHS = ['2026-06', '2026-07', '2026-08'];

describe('R/E/I-4.10 GAS reads each stored sheet once per request', () => {
	let env, keys, reads, lookups, restore;
	async function post(action, payload) { const signed = await createSignedRequest(action, payload, keys.privateKey); return gas.doPost({ postData: { contents: JSON.stringify(signed) } }); }
	const text = name => env.spreadsheet.getSheetByName(name).rows.join('');
	beforeEach(async () => {
		env = new MockGasEnvironment(); env.setupGlobals(); keys = await generateEd25519KeyPair();
		PropertiesService.getScriptProperties().setProperty('USER_PUBLIC_KEYS', await exportPublicKeyBase64(keys.publicKey));
		gas.saveJsonFile('master_config.json', structuredClone(DEFAULT_MASTER_CONFIG));
		gas.saveJsonFile('summary_snapshot.json', { ...structuredClone(DEFAULT_SUMMARY_SNAPSHOT), last_closed_month: '2026-08' });
		gas.saveJsonFile('pending_diffs.json', { schema_version: 2, transactions: [transaction('open_row')] });
		for (const month of MONTHS) gas.saveJsonFile(`archives/${month}.json`, { schema_version: 2, transactions: [transaction(`closed_${month}`, { date: `${month}-10`, target_month: month })] });
		reads = new Map(); lookups = [];
		const getRange = MockSheet.prototype.getRange, getSheetByName = MockSpreadsheet.prototype.getSheetByName;
		MockSheet.prototype.getRange = function (...args) {
			const range = getRange.apply(this, args), name = this.name, getValues = range.getValues;
			range.getValues = () => { reads.set(name, (reads.get(name) || 0) + 1); return getValues(); };
			return range;
		};
		MockSpreadsheet.prototype.getSheetByName = function (name) { lookups.push(name); return getSheetByName.call(this, name); };
		restore = () => { MockSheet.prototype.getRange = getRange; MockSpreadsheet.prototype.getSheetByName = getSheetByName; };
	});
	afterEach(() => { restore(); env.teardownGlobals(); });

	it('reads every business sheet exactly once while push_diff validates the state before and after the change', async () => {
		const response = await post('push_diff', { transactions: [transaction('pushed_row')] });
		assert.equal(response.success, true, response.error);
		for (const name of ['master_config', 'summary_snapshot', 'pending_diffs', ...MONTHS.map(month => `arch_${month}`)]) assert.equal(reads.get(name), 1, name);
		assert.equal(reads.get('replacement_journal'), 1, 'the journal is read back from the sheet once after writing it');
		assert.ok((reads.get('replacement_commit') || 0) <= 2, 'the marker is read at the start and again after each commit-point write');
		assert.deepEqual(lookups.filter(name => name.startsWith('arch_')), [], 'archive sheets come from the single sheet listing');
		assert.deepEqual(gas.loadJsonFile('pending_diffs.json').transactions.map(tx => tx.id), ['open_row', 'pushed_row']);
	});

	it('does not keep stored text between requests or outside a request', async () => {
		assert.equal((await post('fetch_state', {})).archived_transactions.length, MONTHS.length);
		gas.saveJsonFile('archives/2026-07.json', { schema_version: 2, transactions: [] });
		const later = await post('fetch_state', {});
		assert.deepEqual(later.archived_transactions.map(tx => tx.id), ['closed_2026-06', 'closed_2026-08']);
		reads.clear();
		gas.loadJsonFile('pending_diffs.json'); gas.loadJsonFile('pending_diffs.json');
		assert.equal(reads.get('pending_diffs'), 2, 'direct administrative calls always read the sheet');
	});

	it('creates a new archive month inside a cached request and lists it in the next request', async () => {
		const response = await post('push_diff', { transactions: [transaction('new_closed_month', { date: '2026-05-10', target_month: '2026-05', reclose_approved_months: ['2026-05'] })] });
		assert.equal(response.success, true, response.error);
		assert.deepEqual((await post('fetch_state', {})).archive_months, ['2026-05', ...MONTHS]);
	});

	it('does not cache a failed read as an empty or successful value', async () => {
		const sheet = env.spreadsheet.getSheetByName('arch_2026-07'), getLastRow = sheet.getLastRow.bind(sheet);
		let failures = 1;
		sheet.getLastRow = () => { if (failures-- > 0) throw new Error('transient sheet failure'); return getLastRow(); };
		const before = text('pending_diffs');
		const failed = await post('push_diff', { transactions: [transaction('blocked_by_read')] });
		assert.equal(failed.success, false); assert.match(failed.error, /archives\/2026-07\.json.*読み取れません/);
		assert.equal(text('pending_diffs'), before);
		assert.equal((await post('push_diff', { transactions: [transaction('after_recovery')] })).success, true);
	});

	it('stores compact JSON and still reads previously indented JSON', async () => {
		const legacy = { schema_version: 2, transactions: [transaction('legacy_indented')] };
		env.spreadsheet.getSheetByName('pending_diffs').rows = [JSON.stringify(legacy, null, 2)];
		const fetched = await post('fetch_state', {});
		assert.deepEqual(fetched.pending_diffs.map(tx => tx.id), ['legacy_indented']);
		assert.equal((await post('push_diff', { transactions: [transaction('compact_row')] })).success, true);
		const stored = text('pending_diffs');
		assert.equal(stored, JSON.stringify(JSON.parse(stored)), 'new saves contain no indentation');
		assert.deepEqual(JSON.parse(stored).transactions.map(tx => tx.id), ['legacy_indented', 'compact_row']);
	});

	it('falls back to the default only for files outside the protected business data', () => {
		gas.saveJsonFile('notes.json', { kept: true });
		assert.deepEqual(gas.loadJsonFile('notes.json', { fallback: true }), { kept: true });
		for (const rows of [['   '], ['{broken']]) {
			env.spreadsheet.getSheetByName('notes').rows = rows;
			assert.deepEqual(gas.loadJsonFile('notes.json', { fallback: true }), { fallback: true });
			env.spreadsheet.getSheetByName('pending_diffs').rows = rows;
			assert.throws(() => gas.loadJsonFile('pending_diffs.json', {}), /pending_diffs\.json.*読み取れません/);
		}
	});

	it('computes the same state version as the client, with and without the Utilities service', async () => {
		gas.saveJsonFile('pending_diffs.json', { schema_version: 2, transactions: [transaction('unicode', { memo: '家計 😀   "q" \\ é' })] });
		const state = gas.handleAction('fetch_state', {});
		assert.equal(state.state_version, await computeStateVersion(state));
		const canonical = canonicalJsonStringify({ master_config: state.master_config, snapshot: state.snapshot, pending_diffs: state.pending_diffs, archived_transactions: state.archived_transactions, archive_months: state.archive_months });
		const utilities = globalThis.Utilities;
		delete globalThis.Utilities;
		try { assert.equal(gas.stateDigest(canonical), state.state_version); }
		finally { globalThis.Utilities = utilities; }
	});
});
