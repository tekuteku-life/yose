/**
 * Yoseatsume Kakeibo - Business state reads and the atomic mutate loop shared by every repository layer.
 */

import { dataIntegrity } from '../logic/data_integrity.js';
import { canonicalJsonStringify } from '../logic/canonical_json.js';
import { StorageEngine } from './storage_engine.js';

export const transactionTimestamp = value => typeof value === 'string' ? Date.parse(value) || 0 : 0;

export class BusinessStateStore extends StorageEngine {
	// --- Master Config ---
	async getMasterConfig() {
		const raw = await this.getRaw('master_config', 'current');
		return await this.decryptRecord(raw);
	}

	async decodeBusinessState(raw) {
		const [master_config, summary_snapshot, transactions] = await Promise.all([
			this.decryptRecord(raw.master), this.decryptRecord(raw.snapshot), Promise.all(raw.transactions.map(record => this.decryptRecord(record)))
		]);
		return { master_config, summary_snapshot, transactions };
	}

	/** Encrypts a transaction with the search metadata kept beside the ciphertext. */
	encryptTransaction(tx) {
		return this.encryptRecord(tx, { id: tx.id, target_month: tx.target_month, date: tx.date, sync_status: tx.sync_status, is_deleted: Boolean(tx.is_deleted) });
	}

	/**
	 * Encodes `after` for storage, reusing the stored record of every row whose content is unchanged.
	 * `changed` reports any difference from `before` in content, order or count; `encrypted` counts re-encrypted rows.
	 * With `upgradePlaintext`, an unchanged row still stored as plaintext is encrypted while a key is set.
	 */
	async encodeTransactions(expectedRaw, before, after, { upgradePlaintext = false } = {}) {
		const key = this.encryptionKey;
		const previous = new Map(before.map((tx, i) => [tx.id, { tx, raw: expectedRaw[i] }]));
		let changed = after.length !== before.length, encrypted = 0;
		const rows = await Promise.all(after.map((tx, i) => {
			const old = previous.get(tx.id);
			if (old && (!upgradePlaintext || !key || old.raw.encrypted) && canonicalJsonStringify(old.tx) === canonicalJsonStringify(tx)) {
				if (before[i]?.id !== tx.id) changed = true;
				return old.raw;
			}
			changed = true; encrypted++;
			return this.encryptTransaction(tx);
		}));
		return { rows, changed, encrypted };
	}

	async mutateBusiness(build, { allowArchivedReferences = false, strict = false, isSessionValid = null } = {}) {
		const key = this.encryptionKey, generation = this.keyGeneration;
		const valid = () => this.encryptionKey === key && this.keyGeneration === generation && (!isSessionValid || isSessionValid());
		while (true) {
			if (!valid()) throw new Error('認証鍵または処理状態が変更されました。ロック解除後に確認し直してください。');
			const expected = await this.captureImportState();
			const before = await this.decodeBusinessState(expected);
			const { state: after, result } = build(structuredClone(before), before);
			dataIntegrity.assertChange(before, after, { strict, allowArchivedReferences });
			const replacements = {};
			if ((key && !expected.master?.encrypted) || canonicalJsonStringify(before.master_config) !== canonicalJsonStringify(after.master_config)) replacements.master = await this.encryptRecord(after.master_config);
			if ((key && !expected.snapshot?.encrypted) || canonicalJsonStringify(before.summary_snapshot) !== canonicalJsonStringify(after.summary_snapshot)) replacements.snapshot = await this.encryptRecord(after.summary_snapshot);
			const transactions = await this.encodeTransactions(expected.transactions, before.transactions, after.transactions, { upgradePlaintext: true });
			if (transactions.changed) replacements.transactions = transactions.rows;
			if (!valid()) throw new Error('暗号化中に認証鍵または処理状態が変更されました。');
			if (await this.replaceImportBatch(expected, replacements, valid)) return result;
		}
	}

	async captureImportState() {
		const [transactions, master, snapshot, pending, base] = await Promise.all([
			this.getAllRaw('transactions'), this.getRaw('master_config', 'current'), this.getRaw('summary_snapshot', 'current'), this.getRaw('master_config', 'pending_import'), this.getRaw('master_config', 'sync_base')
		]);
		return { transactions, master, snapshot, pending, base };
	}

	async getMasterSyncBase() {
		return this.decryptRecord(await this.getRaw('master_config', 'sync_base'));
	}

	// --- Summary Snapshot ---
	async getSnapshot() {
		const raw = await this.getRaw('summary_snapshot', 'current');
		return await this.decryptRecord(raw);
	}

	// --- Transactions ---
	async getTransaction(id) {
		const raw = await this.getRaw('transactions', id);
		return await this.decryptRecord(raw);
	}

	async getTransactions(filter = {}) {
		const all = await this.getAllRaw('transactions');
		const candidateItems = all.filter(raw => {
			if (!filter.includeDeleted && raw.is_deleted) return false;
			if (filter.target_month && raw.target_month && raw.target_month !== filter.target_month) return false;
			if (filter.sync_status && raw.sync_status && raw.sync_status !== filter.sync_status) return false;
			return true;
		});

		const decrypted = [];
		for (let start = 0; start < candidateItems.length; start += 128) {
			decrypted.push(...await Promise.all(candidateItems.slice(start, start + 128).map(item => this.decryptRecord(item))));
		}

		return decrypted.filter(t => {
			if (!filter.includeDeleted && t.is_deleted) return false;
			if (filter.target_month && t.target_month !== filter.target_month) return false;
			if (filter.status && t.status !== filter.status) return false;
			if (filter.group_id && t.group_id !== filter.group_id) return false;
			if (filter.sync_status && t.sync_status !== filter.sync_status) return false;
			if (filter.type && t.type !== filter.type) return false;
			if (filter.account_id && t.account_id !== filter.account_id && t.to_account_id !== filter.account_id) return false;
			return true;
		});
	}

	async getUnsyncedTransactions() {
		return await this.getTransactions({ sync_status: 'unsynced', includeDeleted: true });
	}

	async getPendingImport() {
		return this.decryptRecord(await this.getRaw('master_config', 'pending_import'));
	}
}
