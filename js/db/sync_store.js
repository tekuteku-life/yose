/**
 * Yoseatsume Kakeibo - Commits of received server state, master synchronization and sync acknowledgements.
 */

import { computeStateVersion } from '../crypto.js';
import { dataIntegrity } from '../logic/data_integrity.js';
import { canonicalJsonStringify } from '../logic/canonical_json.js';
import { SHARED_MASTER_FIELDS, sharedMasterConfig, mergeMasterConfigs } from '../logic/master_sync.js';
import { businessChanges, countBusinessChanges } from '../logic/sync_changes.js';
import { DEFAULT_MASTER_CONFIG } from './defaults.js';
import { BackupMerger } from './backup_merger.js';
import { BusinessStateStore, transactionTimestamp } from './business_state.js';

export class SyncStore extends BusinessStateStore {
	async hasUnsyncedMasterConfig() {
		const base = await this.getMasterSyncBase() || sharedMasterConfig(DEFAULT_MASTER_CONFIG);
		return canonicalJsonStringify(sharedMasterConfig(await this.getMasterConfig())) !== canonicalJsonStringify(base);
	}

	buildRemoteCandidate(state, submittedLocal, acceptedShared, remoteState = null) {
		if (acceptedShared != null && (typeof acceptedShared !== 'object' || Array.isArray(acceptedShared))) throw new Error('受信設定の形式が不正です。');
		const next = structuredClone(state);
		const accepted = sharedMasterConfig(acceptedShared || state.master_config);
		const merged = mergeMasterConfigs(sharedMasterConfig(submittedLocal || state.master_config), sharedMasterConfig(state.master_config), accepted);
		if (merged.conflicts.length) throw new Error('設定が変更されました。最新の設定を再確認してください。');
		for (const field of SHARED_MASTER_FIELDS) delete next.master_config[field];
		Object.assign(next.master_config, merged.config);
		if (remoteState) {
			const records = [...(remoteState.archived_transactions || []), ...(remoteState.pending_diffs || [])];
			if (new Set(records.map(record => record.id)).size !== records.length) throw new Error('受信明細IDが重複しています。');
			const map = new Map(next.transactions.map(tx => [tx.id, tx]));
			for (const remote of records) {
				const current = map.get(remote.id);
				const localTime = transactionTimestamp(current?.updated_at), remoteTime = transactionTimestamp(remote.updated_at);
				if (current && (localTime > remoteTime || (localTime === remoteTime && current.sync_status === 'unsynced'))) continue;
				const candidate = { ...remote, sync_status: 'synced' };
				delete candidate.previous_target_month; delete candidate.reclose_approved_months;
				map.set(candidate.id, candidate);
			}
			next.transactions = [...map.values()];
			if (Object.hasOwn(remoteState, 'snapshot')) next.summary_snapshot = structuredClone(remoteState.snapshot);
		}
		return next;
	}

	async validateRemoteState(acceptedShared, remoteState, submittedLocal = null) {
		const state = await this.decodeBusinessState(await this.captureImportState());
		const next = this.buildRemoteCandidate(state, submittedLocal, acceptedShared, remoteState);
		dataIntegrity.assertChange(state, next, { allowArchivedReferences: true });
		return next;
	}

	async commitMasterSync(submittedLocal, acceptedShared, { isSessionValid = null, remoteState = null, includeChanges = false } = {}) {
		const key = this.encryptionKey, generation = this.keyGeneration;
		const valid = () => this.encryptionKey === key && this.keyGeneration === generation && (!isSessionValid || isSessionValid());
		const versionMatches = typeof remoteState?.state_version === 'string' && remoteState.state_version === await computeStateVersion(remoteState);
		while (true) {
			if (!valid()) throw new Error('認証がロックまたは変更されました。解除後に確認し直してください。');
			const expected = await this.captureImportState();
			const before = await this.decodeBusinessState(expected);
			const next = this.buildRemoteCandidate(before, submittedLocal, acceptedShared, remoteState);
			dataIntegrity.assertChange(before, next, { allowArchivedReferences: true });
			const changeIds = businessChanges(before, next), changes = countBusinessChanges(changeIds);
			let downloadedCount = 0;
			// Keep the stored ciphertext of unchanged settings and base, as mutateBusiness does, so a receive without changes writes nothing.
			const base = sharedMasterConfig(acceptedShared), replacements = {};
			if ((key && !expected.master?.encrypted) || canonicalJsonStringify(before.master_config) !== canonicalJsonStringify(next.master_config)) replacements.master = await this.encryptRecord(next.master_config);
			if (!expected.base || (key && !expected.base.encrypted) || canonicalJsonStringify(await this.decryptRecord(expected.base)) !== canonicalJsonStringify(base)) replacements.base = await this.encryptRecord(base);
			if (remoteState) {
				if (Object.hasOwn(remoteState, 'archive_months')) {
					if (!Array.isArray(remoteState.archive_months) || remoteState.archive_months.some(month => typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) throw new Error('受信アーカイブ月の形式が不正です。');
					replacements.archiveMonths = structuredClone(remoteState.archive_months);
				}
				replacements.snapshot = await this.encryptRecord(next.summary_snapshot);
				if (replacements.snapshot.encrypted && versionMatches && Array.isArray(remoteState.archived_transactions) && Array.isArray(remoteState.pending_diffs) && Array.isArray(remoteState.archive_months)) {
					replacements.snapshot.archiveHistoryComplete = true;
					replacements.snapshot.archiveMonths = structuredClone(remoteState.archive_months);
				}
				const transactions = await this.encodeTransactions(expected.transactions, before.transactions, next.transactions);
				replacements.transactions = transactions.rows;
				downloadedCount = transactions.encrypted;
			}
			if (!valid()) throw new Error('認証がロックまたは変更されました。解除後に確認し直してください。');
			if (await this.replaceImportBatch(expected, replacements, valid)) {
				return includeChanges ? { config: next.master_config, changes, change_ids: changeIds, downloaded_count: downloadedCount } : next.master_config;
			}
		}
	}

	async commitSyncResponse(submitted, response, { isSessionValid = null } = {}) {
		const originals = new Map((Array.isArray(submitted) ? submitted : submitted ? [submitted] : []).map(tx => [tx.id, tx]));
		const ids = new Set(response.accepted_ids || []);
		return this.mutateBusiness((state, before) => {
			let synced = 0;
			for (const tx of state.transactions) {
				if (ids.has(tx.id) && tx.sync_status === 'unsynced' && canonicalJsonStringify(tx) === canonicalJsonStringify(originals.get(tx.id))) {
					tx.sync_status = 'synced'; delete tx.previous_target_month; delete tx.reclose_approved_months; synced++;
				}
			}
			const records = [...(response.conflicts || []), ...(response.archived_transactions || []), ...(response.pending_diffs || [])];
			const next = this.buildRemoteCandidate(state, state.master_config, state.master_config, { pending_diffs: records, ...(Object.hasOwn(response, 'snapshot') ? { snapshot: response.snapshot } : {}) });
			const map = new Map(state.transactions.map(tx => [tx.id, tx]));
			const downloaded = next.transactions.filter(tx => canonicalJsonStringify(tx) !== canonicalJsonStringify(map.get(tx.id))).length;
			const changeIds = businessChanges(before, next);
			return { state: next, result: { synced_count: synced, downloaded_count: downloaded, changes: countBusinessChanges(changeIds), change_ids: changeIds } };
		}, { allowArchivedReferences: true, isSessionValid });
	}

	async approveTransactionReclose(submitted, months, { isSessionValid = null } = {}) {
		return this.mutateBusiness(state => {
			const current = state.transactions.find(tx => tx.id === submitted.id);
			if (canonicalJsonStringify(current) !== canonicalJsonStringify(submitted)) return { state, result: false };
			current.reclose_approved_months = months;
			return { state, result: true };
		}, { allowArchivedReferences: true, isSessionValid });
	}

	async mergeRemoteTransactions(records) {
		BackupMerger.validateImportData({ transactions: records }, 'transactions');
		return this.mutateBusiness(state => {
			const next = this.buildRemoteCandidate(state, state.master_config, state.master_config, { pending_diffs: records });
			const current = new Map(state.transactions.map(tx => [tx.id, tx]));
			const count = next.transactions.filter(tx => canonicalJsonStringify(tx) !== canonicalJsonStringify(current.get(tx.id))).length;
			return { state: next, result: count };
		}, { allowArchivedReferences: true });
	}

	async markTransactionsSynced(ids, submittedTransactions = null) {
		if (!Array.isArray(ids) || ids.length === 0) return 0;
		const originals = submittedTransactions || (await this.getTransactions({ includeDeleted: true })).filter(tx => ids.includes(tx.id));
		return (await this.commitSyncResponse(originals, { accepted_ids: ids })).synced_count;
	}
}
