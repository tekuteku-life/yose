/**
 * Yoseatsume Kakeibo - High-Level Domain Repository (YoseDB)
 */

import { buildDataMetadata } from '../logic/data_insights.js';
import { buildBulkEdit } from '../logic/bulk_edit.js';
import { dataIntegrity } from '../logic/data_integrity.js';
import { buildMasterMigration } from '../logic/master_maintenance.js';
import { buildAdvanceLink, linkedRepayment } from '../logic/advance_links.js';
import { BackupMerger } from './backup_merger.js';
import { formatDate } from '../logic/date_utils.js';
import { planCreditCardSettlements } from '../logic/credit_card_settlement.js';
import { canonicalJsonStringify } from '../logic/canonical_json.js';
import { planRecurringTransactions } from '../logic/transaction_factory.js';
import { buildInstallmentGroupUpdate } from '../logic/installment_group.js';
import { mergeMasterConfigs } from '../logic/master_sync.js';
import { transactionTimestamp } from './business_state.js';
import { ReplacementStore } from './replacement_store.js';

function approveRecord(record, original, snapshot, approvedMonths) {
	const approvals = [...new Set([...(original.reclose_approved_months || []), ...(approvedMonths || [])])].sort();
	const closed = snapshot?.last_closed_month;
	const required = [original.target_month, record.target_month, record.previous_target_month].filter(month => month && closed && month <= closed);
	if (required.some(month => !approvals.includes(month))) throw new Error('締め済み月の承認が不足しています。最新の締め状態を確認してください。');
	if (!record.is_deleted && closed && record.target_month <= closed && (record.status !== 'confirmed' || record.amount_pending)) throw new Error('締め済み月には金額入力済みの確定明細が必要です。');
	return { ...record, updated_at: new Date(Math.max(Date.now(), transactionTimestamp(original.updated_at) + 1)).toISOString(), sync_status: 'unsynced', reclose_approved_months: approvals };
}

export class YoseDB extends ReplacementStore {
	async saveMasterConfig(config, { expectedConfig = null, isSessionValid = null } = {}) {
		const requested = structuredClone(config);
		return this.mutateBusiness(state => {
			let updated = requested;
			if (expectedConfig) {
				const merged = mergeMasterConfigs(expectedConfig, requested, state.master_config);
				if (merged.conflicts.length) throw new Error(`設定が変更され競合しています。再度開いて確認してください: ${merged.conflicts.join('、')}`);
				updated = merged.config;
			}
			state.master_config = { ...updated, updated_at: new Date().toISOString() };
			return { state, result: state.master_config };
		}, { isSessionValid });
	}

	async mutateMasterConfig(mutator, { isSessionValid = null } = {}) {
		return this.mutateBusiness(state => {
			const result = mutator(state.master_config);
			if (result?.then) throw new Error('設定変更の処理は同期関数で指定してください。');
			if (result !== undefined) {
				if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('設定変更は設定オブジェクトを返す必要があります。');
				state.master_config = result;
			}
			state.master_config.updated_at = new Date().toISOString();
			return { state, result: state.master_config };
		}, { isSessionValid });
	}

	async saveSnapshot(snapshot, { isSessionValid = null } = {}) {
		return this.mutateBusiness(state => { state.summary_snapshot = structuredClone(snapshot); return { state, result: snapshot }; }, { allowArchivedReferences: true, isSessionValid });
	}

	async saveTransaction(transaction) {
		return await this.putTransaction(transaction);
	}

	async putTransaction(transaction, options = {}) {
		return (await this.putTransactions([transaction], options))[0];
	}

	async putTransactions(txList, { expectedTransactions = null, createOnly = false, expectedGroup = null, isSessionValid = null } = {}) {
		const records = txList.map(transaction => {
			const updatedAt = transaction.updated_at || new Date().toISOString();
			return { ...structuredClone(transaction), updated_at: updatedAt, created_at: transaction.created_at || updatedAt, sync_status: transaction.sync_status || 'unsynced' };
		});
		return this.mutateBusiness(state => {
			const map = new Map(state.transactions.map(tx => [tx.id, tx]));
			if (new Set(records.map(tx => tx.id)).size !== records.length) throw new Error('明細IDが重複しています。');
			if (expectedGroup) {
				const ordered = list => [...list].sort((a, b) => a.id.localeCompare(b.id));
				if (canonicalJsonStringify(ordered(state.transactions.filter(tx => tx.group_id === expectedGroup.groupId))) !== canonicalJsonStringify(ordered(expectedGroup.records))) throw new Error('関連明細が変更されました。再確認してください。');
			}
			const expected = new Map((expectedTransactions || []).map(tx => [tx.id, tx]));
			for (const record of records) {
				if (createOnly && map.has(record.id)) throw new Error('同じIDの明細が既に存在します。');
				if (expectedTransactions && canonicalJsonStringify(map.get(record.id)) !== canonicalJsonStringify(expected.get(record.id))) throw new Error('明細が変更されました。再度開いて確認してください。');
				const current = map.get(record.id);
				if (current && typeof record.updated_at === 'string' && Number.isFinite(Date.parse(record.updated_at)) && canonicalJsonStringify(current) !== canonicalJsonStringify(record)) {
					record.updated_at = new Date(Math.max(Date.now(), transactionTimestamp(current.updated_at) + 1, transactionTimestamp(record.updated_at))).toISOString();
				}
				map.set(record.id, record);
			}
			state.transactions = [...map.values()];
			return { state, result: records };
		}, { isSessionValid });
	}

	async deleteTransaction(id, soft = true) {
		const original = await this.getTransaction(id);
		if (!original) return null;
		if (soft) return this.putTransaction({ ...original, is_deleted: true, updated_at: new Date().toISOString(), sync_status: 'unsynced' }, { expectedTransactions: [original] });
		return this.mutateBusiness(state => {
			if (canonicalJsonStringify(state.transactions.find(tx => tx.id === id)) !== canonicalJsonStringify(original)) throw new Error('明細が変更されました。再確認してください。');
			state.transactions = state.transactions.filter(tx => tx.id !== id);
			return { state, result: true };
		}, { allowArchivedReferences: true });
	}

	// --- Security Keys ---
	async getSecurityKey(key) {
		return await this.getRaw('security_keys', key);
	}

	async saveSecurityKey(key, value, { isSessionValid = () => true, expectedSecurityKeys = null } = {}) {
		if (expectedSecurityKeys !== null) {
			await this.putSecurityKeys({ [key]: value }, isSessionValid, { expectedSecurityKeys });
			return value;
		}
		return await this.putRaw('security_keys', value, key, isSessionValid);
	}

	async deleteSecurityKey(key, { isSessionValid = () => true, expectedSecurityKeys = null } = {}) {
		if (expectedSecurityKeys !== null) {
			if (!isSessionValid()) throw new Error('認証状態が変更されました。');
			const existed = this.memoryDb ? this.memoryDb.stores.security_keys.has(key) : true;
			await this.putSecurityKeys({}, isSessionValid, { expectedSecurityKeys, deleteKeys: [key] });
			return existed;
		}
		return await this.deleteRaw('security_keys', key, isSessionValid);
	}

	// --- Settings ---
	async getSetting(key, defaultValue = null) {
		const val = await this.getRaw('settings', key);
		return val !== null && val !== undefined ? val : defaultValue;
	}

	async setSetting(key, value, { isSessionValid = () => true } = {}) {
		return await this.putRaw('settings', value, key, isSessionValid);
	}

	// --- Annual Budgets (Requirement 3.14) ---
	async getAnnualBudget(year) {
		const yearStr = String(year || '');
		if (!BackupMerger.isValidYearKey(yearStr)) {
			return BackupMerger.normalizeBudgetEntry(null);
		}
		const config = await this.getMasterConfig();
		const entry = Object.prototype.hasOwnProperty.call(config?.annual_budgets || {}, yearStr)
			? config.annual_budgets[yearStr]
			: null;
		return BackupMerger.normalizeBudgetEntry(entry);
	}

	async saveAnnualBudget(year, budget) {
		const yearStr = String(year || '');
		if (!BackupMerger.isValidYearKey(yearStr)) throw new Error('Invalid budget year: must be a 4-digit year');
		const config = await this.mutateMasterConfig(config => {
			if (!config.annual_budgets) config.annual_budgets = {};
			config.annual_budgets[yearStr] = BackupMerger.normalizeBudgetEntry(budget);
		});
		return config.annual_budgets[yearStr];
	}

	// --- Backup Export / Import (Requirement 3.15 & 3.26) ---
	async exportFullData() {
		const config = await this.getMasterConfig();
		const snapshot = await this.getSnapshot();
		const transactions = await this.getTransactions({ includeDeleted: true });
		return {
			schema_version: 2,
			export_type: 'full_backup',
			exported_at: new Date().toISOString(),
			master_config: config,
			summary_snapshot: snapshot,
			transactions
		};
	}

	async exportTransactionsData() {
		const transactions = await this.getTransactions({ includeDeleted: true });
		return {
			schema_version: 2,
			export_type: 'transactions',
			exported_at: new Date().toISOString(),
			transactions
		};
	}

	async exportMasterConfigData() {
		const config = await this.getMasterConfig();
		return {
			schema_version: 2,
			export_type: 'master_config',
			exported_at: new Date().toISOString(),
			master_config: config
		};
	}

	async exportAnnualBudgetsData() {
		const config = await this.getMasterConfig();
		return {
			schema_version: 2,
			export_type: 'annual_budgets',
			exported_at: new Date().toISOString(),
			annual_budgets: config?.annual_budgets || {}
		};
	}

	async exportSummarySnapshotData() {
		const snapshot = await this.getSnapshot();
		return {
			schema_version: 2,
			export_type: 'summary_snapshot',
			exported_at: new Date().toISOString(),
			summary_snapshot: snapshot
		};
	}

	async importFullData(data, { isSessionValid = null } = {}) {
		const key = this.encryptionKey, generation = this.keyGeneration;
		const valid = () => this.encryptionKey === key && this.keyGeneration === generation && (!isSessionValid || isSessionValid());
		if (!valid()) throw new Error('認証鍵または処理状態が変更されました。');
		const pending = await this.getPendingImport();
		if (!valid()) throw new Error('認証鍵または処理状態が変更されました。');
		if (pending) throw new Error('完全インポートが送信待ちです。先に同期してください。');
		if (!data) {
			throw new Error('Invalid data schema version');
		}
		if (typeof data !== 'object') {
			throw new Error('Invalid data schema or payload');
		}

		if (Array.isArray(data)) {
			data = {
				schema_version: 2,
				export_type: 'transactions',
				transactions: data
			};
		}

		if (data.schema_version !== undefined && data.schema_version !== 2) {
			throw new Error('Invalid data schema version');
		}

		let detectedType = data.export_type || null;
		if (!detectedType) {
			if (data.master_config && data.summary_snapshot && data.transactions) {
				detectedType = 'full_backup';
			} else if (Array.isArray(data.transactions)) {
				detectedType = 'transactions';
			} else if (data.annual_budgets && typeof data.annual_budgets === 'object' && !data.master_config) {
				detectedType = 'annual_budgets';
			} else if (data.master_config && typeof data.master_config === 'object') {
				detectedType = 'master_config';
			} else if (data.summary_snapshot && typeof data.summary_snapshot === 'object') {
				detectedType = 'summary_snapshot';
			} else {
				detectedType = 'unknown';
			}
		}

		BackupMerger.validateImportData(data, detectedType);

		return this.mutateBusiness(state => {
			const stats = { addedTransactions: 0, updatedTransactions: 0, skippedTransactions: 0, addedAccounts: 0, addedCategories: 0, addedSubcategories: 0, addedRecurringRules: 0, addedHolidays: 0, addedBudgets: 0 };
			const map = new Map(state.transactions.map(tx => [tx.id, tx]));
			for (const imported of data.transactions || []) {
				if (!BackupMerger.isSafeKey(imported.id)) throw new Error('Invalid import data: 明細IDが不正です');
				const current = map.get(imported.id);
				if (current && transactionTimestamp(imported.updated_at) <= transactionTimestamp(current.updated_at)) { stats.skippedTransactions++; continue; }
				const updated = { ...structuredClone(imported), sync_status: 'unsynced', updated_at: imported.updated_at || new Date().toISOString(), created_at: imported.created_at || imported.updated_at || new Date().toISOString() };
				map.set(imported.id, updated);
				if (current) stats.updatedTransactions++; else stats.addedTransactions++;
			}
			state.transactions = [...map.values()];
			if (data.master_config) BackupMerger.mergeMasterConfig(state.master_config, data.master_config, stats);
			else if (data.annual_budgets) BackupMerger.mergeMasterConfig(state.master_config, { annual_budgets: data.annual_budgets }, stats);
			BackupMerger.validateImportData(data, detectedType, state.master_config.categories);
			if (data.summary_snapshot) BackupMerger.mergeSummarySnapshot(state.summary_snapshot, data.summary_snapshot);
			return { state, result: { success: true, stats, detectedType } };
		}, { allowArchivedReferences: true, isSessionValid: valid });
	}

	async getAnalyticsState() {
		const key = this.encryptionKey, generation = this.keyGeneration;
		while (true) {
			const before = await this.captureImportState();
			const raw = await this.captureImportState();
			if (key !== this.encryptionKey || generation !== this.keyGeneration) throw new Error('認証状態が変更されました。');
			if (canonicalJsonStringify(before) !== canonicalJsonStringify(raw)) continue;
			const state = await this.decodeBusinessState(raw);
			if (key !== this.encryptionKey || generation !== this.keyGeneration) throw new Error('認証状態が変更されました。');
			const complete = Boolean(raw.snapshot?.encrypted && raw.snapshot.archiveHistoryComplete === true && Array.isArray(raw.snapshot.archiveMonths));
			return { ...state, historyOptions: { historyComplete: complete, archiveMonths: complete ? raw.snapshot.archiveMonths : [] } };
		}
	}

	async getDataMetadata() {
		return buildDataMetadata(await this.getAnalyticsState());
	}

	async bulkEditTransactions(originals, patch, approvedMonths, { isSessionValid = null } = {}) {
		const expected = structuredClone(originals);
		const changes = structuredClone(patch);
		return this.mutateBusiness(state => {
			for (const original of expected) if (canonicalJsonStringify(state.transactions.find(tx => tx.id === original.id)) !== canonicalJsonStringify(original)) throw new Error('明細が変更されました。開き直して確認してください。');
			const records = buildBulkEdit(expected, changes, state.transactions).map((record, i) => {
				const original = expected[i];
				if (!record.previous_target_month && original.target_month !== record.target_month) record.previous_target_month = original.target_month;
				record.reclose_approved_months = [...new Set([...(original.reclose_approved_months || []), ...approvedMonths])].sort();
				const closed = state.summary_snapshot?.last_closed_month;
				const required = [original.target_month, record.target_month, record.previous_target_month].filter(month => month && closed && month <= closed);
				if (required.some(month => !record.reclose_approved_months.includes(month))) throw new Error('締め済み月の承認が不足しています。最新の締め状態を確認してください。');
				if (record.target_month <= closed && (record.status !== 'confirmed' || record.amount_pending)) throw new Error('締め済み月には金額入力済みの確定明細が必要です。');
				record.updated_at = new Date(Math.max(Date.now(), transactionTimestamp(original.updated_at) + 1)).toISOString();
				record.sync_status = 'unsynced';
				return record;
			});
			const updated = new Map(records.map(record => [record.id, record]));
			state.transactions = state.transactions.map(record => updated.get(record.id) || record);
			return { state, result: records };
		}, { isSessionValid });
	}

	async bulkDeleteTransactions(originals, approvedMonths = [], { isSessionValid = null } = {}) {
		const expected = structuredClone(originals);
		if (!Array.isArray(expected) || !expected.length || expected.some(record => !record || typeof record.id !== 'string' || !record.id) || new Set(expected.map(record => record.id)).size !== expected.length) throw new Error('削除対象の明細IDが不正または重複しています。');
		return this.mutateBusiness(state => {
			const current = new Map(state.transactions.map(record => [record.id, record]));
			const records = expected.map(original => {
				if (original.is_deleted || canonicalJsonStringify(current.get(original.id)) !== canonicalJsonStringify(original)) throw new Error('選択した明細が変更または削除されました。確認し直してください。');
				return approveRecord({ ...original, is_deleted: true }, original, state.summary_snapshot, approvedMonths);
			});
			for (const record of records) current.set(record.id, record);
			state.transactions = [...current.values()]; return { state, result: records };
		}, { isSessionValid });
	}

	async confirmPlannedTransaction(original, approvedMonths = [], { isSessionValid = null } = {}) {
		const expected = structuredClone(original);
		if (!expected || typeof expected.id !== 'string' || !expected.id) throw new Error('確定対象の明細IDが不正です。');
		return this.mutateBusiness(state => {
			const index = state.transactions.findIndex(record => record.id === expected.id), current = state.transactions[index];
			if (!current || canonicalJsonStringify(current) !== canonicalJsonStringify(expected)) throw new Error('対象明細が変更されました。最新の内容を確認してください。');
			if (current.is_deleted || current.status !== 'planned' || current.amount_pending || !Number.isSafeInteger(current.amount) || current.amount < 0) throw new Error('金額入力済みの未削除予定だけを確定できます。');
			const record = approveRecord({ ...current, status: 'confirmed' }, current, state.summary_snapshot, approvedMonths);
			state.transactions[index] = record; return { state, result: record };
		}, { isSessionValid });
	}

	async generateRecurringForMonth(targetMonth, expectedConfig, { isSessionValid = null } = {}) {
		if (typeof targetMonth !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(targetMonth)) throw new Error('計上月が不正です。');
		const version = config => canonicalJsonStringify([config?.recurring_rules || [], config?.holidays || []]);
		const expected = version(expectedConfig);
		return this.mutateBusiness(state => {
			if (version(state.master_config) !== expected) throw new Error('定期設定または祝日が変更されました。確認し直してください。');
			if (state.summary_snapshot?.last_closed_month && targetMonth <= state.summary_snapshot.last_closed_month) throw new Error('締め済み月に予定は生成できません。');
			const planned = planRecurringTransactions(state.master_config.recurring_rules || [], targetMonth, state.master_config.holidays || [], state.transactions);
			const current = new Map(state.transactions.map(record => [record.id, record]));
			const generated = planned.generated.map(record => {
				const previous = current.get(record.id);
				if (previous && !previous.is_deleted) throw new Error('生成IDの明細が変更されています。確認し直してください。');
				const saved = { ...record, updated_at: new Date(Math.max(Date.now(), transactionTimestamp(previous?.updated_at) + 1)).toISOString(), sync_status: 'unsynced' };
				current.set(saved.id, saved); return saved;
			});
			state.transactions = [...current.values()]; return { state, result: { generated, skipped_count: planned.skipped_count } };
		}, { isSessionValid });
	}

	async saveInvestmentObservation(accountId, date, value, expectedValue, { isSessionValid = null } = {}) {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) throw new Error('評価記録の日付を確認してください。');
		if (value !== null && !Number.isSafeInteger(value?.acquisition_cost)) throw new Error('保有商品の取得原価を入力してください。');
		const requested = structuredClone(value), expected = structuredClone(expectedValue);
		return this.mutateBusiness(state => {
			const account = state.master_config.accounts.find(a => a.id === accountId);
			if (!account || account.type !== 'investment' || account.is_archived) throw new Error('投資口座が変更されています。口座を確認してください。');
			const current = account.investment_history?.[date] || null;
			if (canonicalJsonStringify(current) !== canonicalJsonStringify(expected)) throw new Error('同日の投資記録が変更されています。日付を選び直して確認してください。');
			account.investment_history ||= {};
			if (requested === null) delete account.investment_history[date];
			else account.investment_history[date] = requested;
			state.master_config.updated_at = new Date().toISOString();
			return { state, result: requested };
		}, { isSessionValid });
	}

	// --- Advance Unsettled Tracking (Requirement 3.20) ---
	async linkAdvanceRepayment(source, repayment, { approvedMonths = [], create = false, isSessionValid = null } = {}) {
		return this.mutateBusiness(state => {
			const current = new Map(state.transactions.map(tx => [tx.id, tx]));
			if (canonicalJsonStringify(current.get(source.id)) !== canonicalJsonStringify(source)
				|| (create ? current.has(repayment.id) : canonicalJsonStringify(current.get(repayment.id)) !== canonicalJsonStringify(repayment))) throw new Error('対象明細が変更されました。開き直して確認してください。');
			if (create && source.settlement_status === 'settled') throw new Error('対象の立替明細は精算済みです。');
			const candidates = create ? [...state.transactions, repayment] : state.transactions;
			const changed = buildAdvanceLink(source, repayment, candidates, state.master_config, approvedMonths);
			for (const tx of changed) {
				tx.updated_at = new Date(Math.max(Date.now(), transactionTimestamp(tx.updated_at) + 1)).toISOString(); tx.sync_status = 'unsynced';
				current.set(tx.id, tx);
			}
			state.transactions = [...current.values()];
			return { state, result: changed };
		}, { isSessionValid });
	}

	async unlinkAdvanceRepayment(repayment, { approvedMonths = [], isSessionValid = null } = {}) {
		return this.mutateBusiness(state => {
			const current = state.transactions.find(tx => tx.id === repayment.id);
			if (!current || current.is_deleted || !current.advance_source_id || canonicalJsonStringify(current) !== canonicalJsonStringify(repayment)) throw new Error('ひも付け明細が変更されました。開き直して確認してください。');
			delete current.advance_source_id;
			current.updated_at = new Date(Math.max(Date.now(), transactionTimestamp(current.updated_at) + 1)).toISOString();
			current.sync_status = 'unsynced'; current.reclose_approved_months = approvedMonths;
			return { state, result: [current] };
		}, { isSessionValid });
	}

	async getUnsettledAdvancePayments() {
		const txs = await this.getTransactions();
		return txs.filter(t =>
			((t.type === 'transfer' && t.to_account_id === 'acc_receivable') || t.type === 'advance_payment') &&
			t.settlement_status !== 'settled' && !linkedRepayment(t.id, txs)
		);
	}

	// --- Tag Management (Requirement 3.18) ---
	async getUniqueTags() {
		const txs = await this.getTransactions();
		const set = new Set();
		for (const t of txs) {
			if (Array.isArray(t.tags)) {
				for (const tag of t.tags) {
					const clean = String(tag || '').trim();
					if (clean) set.add(clean);
				}
			}
		}
		return Array.from(set).sort((a, b) => a.localeCompare(b, 'ja'));
	}

	// --- Memo Autocomplete History (Requirement 3.19) ---
	async getMemoHistory() {
		const txs = await this.getTransactions();
		// Sort by date ascending so latest transaction for each memo overwrites earlier ones
		txs.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
		const map = {};
		for (const t of txs) {
			const memo = String(t.memo || '').trim();
			if (!memo) continue;
			map[memo] = {
				category_id: t.category_id || null,
				subcategory_id: t.subcategory_id || null,
				actual_category_id: t.actual_category_id || null,
				actual_subcategory_id: t.actual_subcategory_id || null,
				date: t.date
			};
		}
		return map;
	}

	// --- Credit Card Auto Settlement (Requirement 3.21) ---
	async processCreditCardAutoSettlements(todayStr = formatDate(new Date()), { isSessionValid = null } = {}) {
		return this.mutateBusiness(state => {
			const settlements = planCreditCardSettlements(state.master_config, state.transactions, todayStr);
			state.transactions.push(...settlements);
			return { state, result: settlements };
		}, { isSessionValid });
	}

	async getTransactionsByGroupId(groupId) {
		return this.getTransactions({ group_id: groupId });
	}

	// --- Installment / Split Transaction Cascading Update (Requirement 3.22) ---
	async updateInstallmentGroup(groupId, updates = {}, amountAdjustment = null, editedTransaction = null, { expectedTransactions = null, isSessionValid = null } = {}) {
		if (!groupId) return 0;
		const all = await this.getTransactions({ group_id: groupId, includeDeleted: true });
		const activeGroupTxs = structuredClone(all).filter(t => !t.is_deleted);
		if (activeGroupTxs.length === 0) return 0;
		const roleProblems = dataIntegrity.issues({ master_config: await this.getMasterConfig(), transactions: activeGroupTxs, summary_snapshot: {} }).filter(issue => issue.code === 'amortization' || issue.path.includes('.amortization_meta'));
		if (roleProblems.length) throw new Error(`前払グループの補助情報が不正です。確認して修復してください: ${roleProblems.map(issue => issue.message).join(' / ')}`);

		const updatedTxs = buildInstallmentGroupUpdate(activeGroupTxs, updates, amountAdjustment, editedTransaction);
		await this.putTransactions(updatedTxs, { expectedTransactions: expectedTransactions || all, expectedGroup: { groupId, records: expectedTransactions || all }, isSessionValid });
		return updatedTxs.length;
	}
	async migrateArchivedMaster(source, target, expectedRecords, expectedConfig, approvedMonths, { isSessionValid = null } = {}) {
		return this.mutateBusiness(state => {
			const config = state.master_config, records = state.transactions;
			if (canonicalJsonStringify(config) !== canonicalJsonStringify(expectedConfig)) throw new Error('設定が変更されたため、一覧を更新して再確認してください。');
			const planned = buildMasterMigration(expectedRecords, config, source, target);
			const current = buildMasterMigration(records, config, source, target);
			const orderedOriginals = (rows, plan) => rows.filter(row => plan.some(item => item.id === row.id)).sort((a, b) => a.id.localeCompare(b.id));
			if (canonicalJsonStringify(orderedOriginals(expectedRecords, planned)) !== canonicalJsonStringify(orderedOriginals(records, current))) throw new Error('対象明細が変更されたため、一覧を更新して再確認してください。');
			const timestamp = new Date().toISOString();
			const replacements = current.map(record => ({ ...record, updated_at: timestamp, sync_status: 'unsynced', reclose_approved_months: approvedMonths }));
			state.transactions = records.map(record => replacements.find(item => item.id === record.id) || record);
			return { state, result: replacements };
		}, { isSessionValid });
	}

}

