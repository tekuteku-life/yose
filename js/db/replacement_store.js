/**
 * Yoseatsume Kakeibo - Full replacement import and its pending outbox.
 */

import { dataIntegrity } from '../logic/data_integrity.js';
import { canonicalJsonStringify } from '../logic/canonical_json.js';
import { sharedMasterConfig } from '../logic/master_sync.js';
import { prepareReplacementData, assertReplacementReferences, IMPORT_CONFIRMATION_WORD } from './backup_replacement.js';
import { transactionTimestamp } from './business_state.js';
import { SyncStore } from './sync_store.js';

export class ReplacementStore extends SyncStore {
	_replacementPlans = new WeakMap();

	async prepareReplacementImport(input, { replacePending = false } = {}) {
		const encryptionKey = this.encryptionKey, keyGeneration = this.keyGeneration;
		if (!encryptionKey) throw new Error('データがロックされています。解除してから確認してください。');
		const { data, detectedType } = prepareReplacementData(input);
		const expected = await this.captureImportState();
		if (expected.pending) {
			if (!replacePending) throw new Error('完全インポートが送信待ちです。先に同期するか、送信待ちのやり直しを選択してください。');
			const previous = await this.decryptRecord(expected.pending);
			if (detectedType !== previous.detectedType && detectedType !== 'full_backup') throw new Error('送信待ちと同じ種別、または全データのJSONを選択してください。');
		}
		const currentMaster = await this.decryptRecord(expected.master);
		const currentSnapshot = await this.decryptRecord(expected.snapshot);
		const master = data.master_config || (data.annual_budgets ? { ...currentMaster, annual_budgets: data.annual_budgets } : currentMaster);
		const snapshot = data.summary_snapshot || currentSnapshot;
		const transactions = data.transactions || await Promise.all(expected.transactions.map(raw => this.decryptRecord(raw)));
		assertReplacementReferences(master, transactions, snapshot);
		if (this.encryptionKey !== encryptionKey || this.keyGeneration !== keyGeneration) throw new Error('確認中に認証鍵または世代が変更されました');
		const content = { id: crypto.randomUUID(), created_at: new Date().toISOString(), data, detectedType, expected, master, snapshot, transactions };
		const plan = { ...content, encryptionKey };
		this._replacementPlans.set(plan, { version: canonicalJsonStringify(content), encryptionKey, keyGeneration });
		return plan;
	}

	async commitReplacementImport(plan, { confirmation = '', isSessionValid = () => Boolean(true) } = {}) {
		if (confirmation !== IMPORT_CONFIRMATION_WORD) throw new Error('確認の文字が一致しません');
		const prepared = this._replacementPlans?.get(plan);
		const version = prepared?.version;
		const contentOf = value => ({ id: value.id, created_at: value.created_at, data: value.data, detectedType: value.detectedType, expected: value.expected, master: value.master, snapshot: value.snapshot, transactions: value.transactions });
		const unchanged = () => Boolean(version && canonicalJsonStringify(contentOf(plan)) === version);
		if (!unchanged()) throw new Error('確認内容が変更されました。ファイルを選択して確認し直してください。');
		const encryptionKey = prepared.encryptionKey;
		const valid = () => Boolean(encryptionKey && plan.encryptionKey === encryptionKey && this.encryptionKey === encryptionKey && this.keyGeneration === prepared.keyGeneration && isSessionValid());
		if (!valid()) throw new Error('認証または同期状態が変更されました');
		const content = structuredClone(contentOf(plan));
		const { data, detectedType } = prepareReplacementData(content.data);
		assertReplacementReferences(content.master, content.transactions, content.snapshot);
		const replacements = {};
		if (data.transactions) {
			const now = new Date(content.transactions.reduce((latest, tx) => Math.max(latest, transactionTimestamp(tx.updated_at)), Date.now()) + 1).toISOString();
			data.transactions = data.transactions.map(tx => {
				const next = { ...tx, created_at: tx.created_at || now, updated_at: now, sync_status: 'unsynced' };
				delete next.previous_target_month;
				delete next.reclose_approved_months;
				return next;
			});
			replacements.transactions = await Promise.all(data.transactions.map(tx => this.encryptTransaction(tx)));
		}
		if (data.master_config || data.annual_budgets) replacements.master = await this.encryptRecord(content.master);
		if (data.summary_snapshot || data.transactions) replacements.snapshot = await this.encryptRecord(content.snapshot);
		const pendingData = structuredClone(data);
		if (pendingData.master_config) pendingData.master_config = sharedMasterConfig(pendingData.master_config);
		const pending = { id: content.id, created_at: content.created_at, detectedType, data: pendingData };
		replacements.pending = await this.encryptRecord(pending);
		if (!valid()) throw new Error('暗号化中に認証または同期状態が変更されました');
		if (!unchanged()) throw new Error('暗号化中に確認内容が変更されました。確認し直してください。');
		if (!await this.replaceImportBatch(content.expected, replacements, valid)) throw new Error('確認中にデータが変更されました。ファイルを選択して確認し直してください。');
		this._replacementPlans.delete(plan);
		return { success: true, detectedType, transactionCount: data.transactions?.length || 0 };
	}

	async updatePendingImport(submitted, replacement, { isSessionValid = () => Boolean(true) } = {}) {
		const encryptionKey = this.encryptionKey, keyGeneration = this.keyGeneration;
		if (!encryptionKey) throw new Error('データがロックされています');
		const expected = await this.captureImportState();
		if (canonicalJsonStringify(await this.decryptRecord(expected.pending)) !== canonicalJsonStringify(submitted)) return false;
		if (replacement.id !== submitted.id || canonicalJsonStringify(replacement.data) !== canonicalJsonStringify(submitted.data)) throw new Error('送信待ちデータの変更はできません');
		const pending = await this.encryptRecord(replacement);
		const valid = () => this.encryptionKey === encryptionKey && this.keyGeneration === keyGeneration && isSessionValid();
		if (!valid()) throw new Error('認証鍵が変更されました');
		return this.replaceImportBatch(expected, { pending }, valid);
	}

	async acknowledgePendingImport(submitted, acceptedMaster = undefined, { isSessionValid = () => Boolean(true), importedAt = null, importedSnapshot = undefined } = {}) {
		const encryptionKey = this.encryptionKey, keyGeneration = this.keyGeneration;
		if (!encryptionKey) throw new Error('データがロックされています');
		if (importedAt !== null && (typeof importedAt !== 'string' || !Number.isFinite(Date.parse(importedAt)))) throw new Error('完全インポートの確定日時が不正です');
		const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
		if (acceptedMaster !== undefined && !object(acceptedMaster)) throw new Error('完全インポートの設定マスタ応答が不正です');
		if (importedSnapshot !== undefined && !object(importedSnapshot)) throw new Error('完全インポートの集計 snapshot 応答が不正です');
		const submission = structuredClone(submitted);
		const accepted = acceptedMaster === undefined ? undefined : sharedMasterConfig(structuredClone(acceptedMaster));
		const snapshot = importedSnapshot === undefined ? undefined : structuredClone(importedSnapshot);
		const expected = await this.captureImportState();
		if (canonicalJsonStringify(await this.decryptRecord(expected.pending)) !== canonicalJsonStringify(submission)) return false;
		prepareReplacementData(submission.data);
		const state = await this.decodeBusinessState(expected);
		if (accepted !== undefined) assertReplacementReferences(accepted, submission.data.transactions || [], snapshot === undefined ? submission.data.summary_snapshot || {} : snapshot);
		const next = structuredClone(state);
		const replacements = { pending: null };
		if (snapshot !== undefined) next.summary_snapshot = snapshot;
		if (submission.data.transactions) {
			const sent = new Map(submission.data.transactions.map(tx => [tx.id, tx]));
			for (const current of next.transactions) {
				const submittedTransaction = sent.get(current.id);
				if (!submittedTransaction) continue;
				const matches = canonicalJsonStringify(current) === canonicalJsonStringify(submittedTransaction);
				if (!matches && !importedAt) continue;
				current.updated_at = importedAt ? (matches ? importedAt : new Date(Math.max(transactionTimestamp(current.updated_at), Date.parse(importedAt) + 1)).toISOString()) : current.updated_at;
				current.sync_status = matches ? 'synced' : 'unsynced';
			}
		}
		dataIntegrity.assertChange(state, next, { allowArchivedReferences: true });
		if (snapshot !== undefined) replacements.snapshot = await this.encryptRecord(next.summary_snapshot);
		if (submission.data.transactions) {
			replacements.transactions = (await this.encodeTransactions(expected.transactions, state.transactions, next.transactions)).rows;
		}
		if (accepted !== undefined && ['full_backup', 'master_config', 'annual_budgets'].includes(submission.detectedType)) replacements.base = await this.encryptRecord(accepted);
		const valid = () => this.encryptionKey === encryptionKey && this.keyGeneration === keyGeneration && isSessionValid();
		if (!valid()) throw new Error('認証鍵が変更されました');
		return this.replaceImportBatch(expected, replacements, valid);
	}
}
