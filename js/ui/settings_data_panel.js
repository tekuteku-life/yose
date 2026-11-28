/**
 * Yoseatsume Kakeibo - Settings panel for backup export/import and the master JSON editor.
 */

import { captureRenderSession, readInRenderSession } from './render_session.js';
import { formatDate } from '../logic.js';

export function setupDataTransfer(ctrl) {
	// Helper function to trigger download of JSON
	const downloadJsonFile = (data, filename) => {
		const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = filename;
		a.click();
		URL.revokeObjectURL(url);
	};

	// Export modal open / close (Requirement 3.26)
	const modalExport = document.getElementById('modal-export-json');
	document.getElementById('btn-open-export-modal')?.addEventListener('click', () => {
		modalExport?.classList.add('active');
	});
	document.getElementById('btn-close-export-modal')?.addEventListener('click', () => {
		modalExport?.classList.remove('active');
	});

	// One export boundary retains the origin for every format and reports active failures.
	const exportJson = async (read, filename) => {
		const valid = captureRenderSession(ctrl.coordinator);
		try {
			const data = await readInRenderSession(valid, read);
			if (!valid()) return;
			downloadJsonFile(data, `${filename}_${formatDate(new Date())}.json`);
			modalExport?.classList.remove('active');
		} catch (error) {
			if (valid()) alert(`エクスポートに失敗しました: ${error.message}`);
		}
	};
	const handleExportFull = () => exportJson(() => ctrl.db.exportFullData(), 'yose_backup');
	document.getElementById('btn-export-backup')?.addEventListener('click', handleExportFull);
	document.getElementById('btn-export-full')?.addEventListener('click', handleExportFull);
	document.getElementById('btn-export-transactions')?.addEventListener('click', () => exportJson(() => ctrl.db.exportTransactionsData(), 'yose_transactions'));
	document.getElementById('btn-export-master')?.addEventListener('click', () => exportJson(() => ctrl.db.exportMasterConfigData(), 'yose_master_config'));
	document.getElementById('btn-export-budgets')?.addEventListener('click', () => exportJson(() => ctrl.db.exportAnnualBudgetsData(), 'yose_annual_budgets'));
	document.getElementById('btn-export-snapshot')?.addEventListener('click', () => exportJson(() => ctrl.db.exportSummarySnapshotData(), 'yose_snapshot'));

	// Import backup trigger
	const fileInput = document.getElementById('file-import-input');
	document.getElementById('btn-import-trigger')?.addEventListener('click', () => {
		fileInput?.click();
	});

	fileInput?.addEventListener('change', async (e) => {
		const file = e.target?.files?.[0];
		if (!file) return;
		const mode = document.getElementById('select-import-mode').value;
		const operation = ctrl.beginSettingsOperation(fileInput, document.getElementById('btn-import-trigger'));
		if (!operation) return;
		const valid = operation.valid;
		try {
			const text = await readInRenderSession(valid, () => file.text());
			if (!valid()) return;
			let data;
			try {
				data = JSON.parse(text);
			} catch (parseErr) {
				throw new Error('不正なJSONファイル形式です: ' + parseErr.message);
			}
			if (mode === 'replace') {
				await ctrl.backupImportController.preview(data, { isSessionValid: valid });
				return;
			}
			const res = await ctrl.db.importFullData(data, { isSessionValid: valid });
			if (!valid()) return;
			const s = res.stats;
			const typeNames = {
				full_backup: '全データ',
				transactions: '取引明細',
				master_config: 'マスタ設定',
				annual_budgets: '年間予算',
				summary_snapshot: '残高スナップショット'
			};
			const typeLabel = typeNames[res.detectedType];
			const msg = [
				`【${typeLabel}差分ORマージ完了】`,
				`・明細: 追加 ${s.addedTransactions}件 / 更新 ${s.updatedTransactions}件 / スキップ ${s.skippedTransactions}件`,
				`・口座マスタ: 追加 ${s.addedAccounts}件`,
				`・大項目マスタ: 追加 ${s.addedCategories}件 (内訳中項目: 追加 ${s.addedSubcategories}件)`,
				`・定期ルール: 追加 ${s.addedRecurringRules}件`,
				`・祝日: 新規追加 ${s.addedHolidays}件`,
				`・年間予算: 追加/更新 ${s.addedBudgets}件`
			].join('\n');
			alert(msg);
			await ctrl.coordinator.refreshAllViews({ isSessionValid: valid });
		} catch (err) {
			if (valid()) alert(`インポート失敗: ${err.message}`);
		} finally {
			if (ctrl.endSettingsOperation(fileInput, operation)) fileInput.value = '';
		}
	});
}

export function setupMasterJson(ctrl) {
	// View / Edit Master JSON
	const btnViewMaster = document.getElementById('btn-view-master-json');
	const editor = document.getElementById('master-json-editor');
	const txtMaster = document.getElementById('txt-master-json');
	const btnSaveMaster = document.getElementById('btn-save-master-json');

	btnViewMaster?.addEventListener('click', async () => {
		const session = captureRenderSession(ctrl.coordinator);
		if (!session() || ctrl.settingsOperations.has(editor)) return;
		const generation = ++ctrl.jsonGeneration;
		const valid = () => session() && generation === ctrl.jsonGeneration;
		if (editor.style.display !== 'none') { editor.style.display = 'none'; return; }
		try {
			const config = await readInRenderSession(valid, () => ctrl.db.getMasterConfig());
			if (!valid()) return;
			ctrl.jsonExpectedConfig = structuredClone(config);
			txtMaster.value = JSON.stringify(config, null, 2);
			editor.style.display = 'block';
		} catch (error) { if (valid()) alert(`マスタJSONを開けませんでした: ${error.message}`); }
	});

	btnSaveMaster?.addEventListener('click', async () => {
		const operation = ctrl.beginSettingsOperation(editor, btnSaveMaster);
		if (!operation) return;
		const generation = ++ctrl.jsonGeneration, valid = () => operation.valid() && generation === ctrl.jsonGeneration;
		const expectedConfig = structuredClone(ctrl.jsonExpectedConfig);
		try {
			const config = JSON.parse(txtMaster.value);
			const saved = await ctrl.coordinator.masterController.saveMasterConfigAndSync(config, expectedConfig, valid);
			if (!valid()) return;
			ctrl.jsonExpectedConfig = structuredClone(saved);
			txtMaster.value = JSON.stringify(saved, null, 2);
			alert('マスタ設定を保存しました');
		} catch (err) {
			if (valid()) alert(`マスタ設定の保存に失敗しました: ${err.message}`);
		}
		finally { ctrl.endSettingsOperation(editor, operation); }
	});
}
