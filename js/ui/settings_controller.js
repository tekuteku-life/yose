/**
 * Yoseatsume Kakeibo - Settings & Environment Controller
 * Manages Settings tab, Key Management (3 Subcards), Annual Budgets, Backup Import/Export, and PWA Update.
 */

import { BackupImportController } from './backup_import_controller.js';
import { captureRenderSession, readInRenderSession } from './render_session.js';
import { beginFormBusy } from './form_busy.js';
import { escapeHtml } from '../logic.js';
import { canonicalJsonStringify } from '../crypto.js';
import { CURRENT_APP_VERSION } from '../version.js';
import * as appPanel from './settings_app_panel.js';
import * as dataPanel from './settings_data_panel.js';
import * as securityPanel from './settings_security_panel.js';

export class SettingsController {
	constructor(coordinator) {
		this.coordinator = coordinator;
		this.backupImportController = new BackupImportController(coordinator);
		this.gasUrlDirty = false;
		this.gasUrlGeneration = 0;
		this.savingGasUrl = false;
		this.pointDefaultsGeneration = 0;
		this.pointDefaultsDirty = false;
		this.savingPointDefaults = false;
		this.pointDefaultsConfig = null;
		this.pointDefaultsOriginal = null;
		this.releasePointDefaults = null;
		this.settingsOperations = new Map();
		this.jsonGeneration = 0;
		this.jsonExpectedConfig = null;
	}

	get db() {
		return this.coordinator.db;
	}

	get syncManager() {
		return this.coordinator.syncManager;
	}

	get authController() {
		return this.coordinator.authController;
	}

	setupSettingsView() {
		this.backupImportController.setup();
		document.getElementById('select-point-offset-category').addEventListener('change', () => {
			if (this.savingPointDefaults) return;
			this.pointDefaultsDirty = true; this.pointDefaultsGeneration++;
			this.populatePointDefaultChildren(null);
		});
		document.getElementById('select-point-offset-subcategory').addEventListener('change', () => { if (!this.savingPointDefaults) { this.pointDefaultsDirty = true; this.pointDefaultsGeneration++; } });
		document.getElementById('btn-save-point-defaults').addEventListener('click', () => this.savePointDefaults());
		document.getElementById('btn-reload-point-defaults').addEventListener('click', () => this.reloadPointDefaults());
		// Panels register their listeners in the original order.
		securityPanel.setupKeysAndPin(this);
		securityPanel.setupGasConnection(this);
		dataPanel.setupDataTransfer(this);
		securityPanel.setupPasskeys(this);
		dataPanel.setupMasterJson(this);
		appPanel.setupAppUpdate(this);
		appPanel.setupTheme(this);
	}

	async renderPendingImport({ isSessionValid = null } = {}) {
		const valid = captureRenderSession(this.coordinator, isSessionValid);
		if (!valid()) return;
		await this.backupImportController.renderPending({ isSessionValid: valid });
	}

	beginSettingsOperation(root, button) {
		const session = captureRenderSession(this.coordinator);
		if (!session() || this.settingsOperations.has(root)) return null;
		const operation = { release: beginFormBusy(root, button, '保存中…'), valid: () => session() && this.settingsOperations.get(root) === operation };
		this.settingsOperations.set(root, operation);
		return operation;
	}

	endSettingsOperation(root, operation) {
		if (this.settingsOperations.get(root) !== operation) return false;
		operation.release(); this.settingsOperations.delete(root); return true;
	}

	cancelPendingOperations() {
		this.backupImportController.cancel();
		for (const operation of this.settingsOperations.values()) operation.release();
		this.settingsOperations.clear();
		document.getElementById('file-import-input').value = '';
		this.savingGasUrl = false; this.gasUrlGeneration++;
		this.jsonGeneration++; this.jsonExpectedConfig = null;
		document.getElementById('master-json-editor').style.display = 'none';
		document.getElementById('txt-master-json').value = '';
		this.pointDefaultsGeneration++;
		this.releasePointDefaults?.(); this.releasePointDefaults = null;
		this.savingPointDefaults = false; this.pointDefaultsDirty = false;
	}

	populatePointDefaultChildren(current) {
		const parent = this.pointDefaultsConfig?.categories?.find(item => item.id === document.getElementById('select-point-offset-category').value);
		const select = document.getElementById('select-point-offset-subcategory');
		select.innerHTML = '<option value="">内訳なし</option>' + (parent?.subcategories || []).filter(item => !item.is_archived || item.id === current).map(item => `<option value="${escapeHtml(item.id)}" ${item.is_archived ? 'disabled' : ''}>${escapeHtml(item.name)}${item.is_archived ? '（アーカイブ済み・現在値）' : ''}</option>`).join('');
		select.value = current || '';
		select.disabled = !parent;
	}

	renderPointDefaults(config) {
		this.pointDefaultsConfig = config;
		if (this.pointDefaultsDirty || this.savingPointDefaults) return;
		const defaults = config?.point_payment_defaults ?? null;
		this.pointDefaultsOriginal = structuredClone(defaults);
		const parent = document.getElementById('select-point-offset-category');
		parent.innerHTML = '<option value="">未設定</option>' + (config?.categories || []).filter(item => item.type === 'income' && (!item.is_archived || item.id === defaults?.category_id)).map(item => `<option value="${escapeHtml(item.id)}" ${item.is_archived ? 'disabled' : ''}>${escapeHtml(item.name)}${item.is_archived ? '（アーカイブ済み・現在値）' : ''}</option>`).join('');
		parent.value = defaults?.category_id || '';
		this.populatePointDefaultChildren(defaults?.subcategory_id);
	}

	async savePointDefaults() {
		if (this.savingPointDefaults || this.coordinator.isKeyLocked) return;
		const category = document.getElementById('select-point-offset-category').value;
		const requested = category ? { category_id: category, subcategory_id: document.getElementById('select-point-offset-subcategory').value || null } : null;
		const original = structuredClone(this.pointDefaultsOriginal), generation = ++this.pointDefaultsGeneration;
		const valid = captureRenderSession(this.coordinator, () => generation === this.pointDefaultsGeneration);
		this.savingPointDefaults = true;
		this.releasePointDefaults = beginFormBusy(document.getElementById('card-point-payment-defaults'), document.getElementById('btn-save-point-defaults'), '保存中…');
		const errorNode = document.getElementById('point-defaults-error');
		errorNode.textContent = '';
		let committed = false;
		try {
			const config = await this.db.getMasterConfig();
			if (!valid()) return;
			if (canonicalJsonStringify(config.point_payment_defaults ?? null) !== canonicalJsonStringify(original)) throw new Error('ポイント相殺設定が変更されています。画面を開き直して確認してください。');
			if (requested) {
				const parent = config.categories.find(item => item.id === requested.category_id && item.type === 'income' && !item.is_archived);
				if (!parent || (requested.subcategory_id && !parent.subcategories?.some(item => item.id === requested.subcategory_id && !item.is_archived))) throw new Error('有効な収入費目と内訳を選択してください。');
			}
			const saved = await this.db.saveMasterConfig({ ...config, point_payment_defaults: requested }, { expectedConfig: config, isSessionValid: valid });
			committed = true;
			if (!valid()) return;
			this.pointDefaultsOriginal = structuredClone(requested); this.pointDefaultsConfig = saved; this.pointDefaultsDirty = false;
			this.coordinator.txInputController.pointPaymentConfig = saved;
			this.coordinator.txInputController.renderPointOffsetNotice();
			try { await this.coordinator.refreshAfterTransactionChange({ isSessionValid: valid }); }
			catch (error) { if (valid()) errorNode.textContent = `設定は保存済みです。表示を更新できませんでした: ${error.message}`; }
			if (!valid()) return;
			this.coordinator.showToast('ポイント相殺の分類を保存しました。');
			void this.syncManager.queueMasterSync();
		} catch (error) { if (valid()) errorNode.textContent = `${committed ? '設定は保存済みです。' : '設定を保存できませんでした。'}${error.message}`; }
		finally {
			if (generation === this.pointDefaultsGeneration) {
				this.releasePointDefaults(); this.releasePointDefaults = null; this.savingPointDefaults = false;
				if (committed) this.renderPointDefaults(this.pointDefaultsConfig);
			}
		}
	}

	async reloadPointDefaults() {
		if (this.savingPointDefaults || this.coordinator.isKeyLocked) return;
		if (this.pointDefaultsDirty && !confirm('入力中のポイント相殺設定を破棄し、保存済み設定を読み直しますか？')) return;
		const generation = ++this.pointDefaultsGeneration;
		const valid = captureRenderSession(this.coordinator, () => generation === this.pointDefaultsGeneration);
		this.savingPointDefaults = true;
		this.releasePointDefaults = beginFormBusy(document.getElementById('card-point-payment-defaults'), document.getElementById('btn-reload-point-defaults'), '読込中…');
		const errorNode = document.getElementById('point-defaults-error');
		errorNode.textContent = '';
		let loaded = null;
		try {
			const config = await this.db.getMasterConfig();
			if (!valid()) return;
			loaded = config;
			this.pointDefaultsDirty = false;
			this.coordinator.txInputController.pointPaymentConfig = config;
			this.coordinator.txInputController.renderPointOffsetNotice();
		} catch (error) { if (valid()) errorNode.textContent = `設定を読み直せませんでした: ${error.message}`; }
		finally {
			if (generation === this.pointDefaultsGeneration) {
				this.releasePointDefaults(); this.releasePointDefaults = null; this.savingPointDefaults = false;
				if (loaded) this.renderPointDefaults(loaded);
			}
		}
	}

	async renderSettings({ isSessionValid = null } = {}) {
		const valid = captureRenderSession(this.coordinator, isSessionValid), options = { isSessionValid: valid };
		if (!valid()) return;
		const gasUrlGeneration = this.gasUrlGeneration;
		await this.coordinator.insightsController?.renderMetadata(options);
		if (!valid()) return;
		await this.renderPendingImport(options);
		if (!valid()) return;
		this.authController.updateKeyDisplay();
		const badgeVer = document.getElementById('badge-current-version');
		badgeVer.textContent = `v${CURRENT_APP_VERSION}`;

		// Sync theme radio selection (Requirement 3.24)
		const savedTheme = this.coordinator.currentThemePreference || 'system';
		const themeRadio = document.querySelector(`input[name="theme-preference"][value="${savedTheme}"]`);
		if (themeRadio) themeRadio.checked = true;

		const gasUrl = await readInRenderSession(valid, () => this.db.getSetting('gas_url', ''));
		if (!valid()) return;
		const urlInput = document.getElementById('input-gas-url');
		if ((!this.gasUrlDirty) && (gasUrlGeneration === this.gasUrlGeneration)) urlInput.value = gasUrl;

		const detailsGasUrl = document.getElementById('details-gas-url');
		const badgeGasUrl = document.getElementById('gas-url-status-badge');
		if (gasUrlGeneration === this.gasUrlGeneration) {
			badgeGasUrl.textContent = gasUrl ? '設定済' : '未設定';
			if ((!gasUrl) || (!detailsGasUrl.dataset.userOpened)) detailsGasUrl.toggleAttribute('open', !gasUrl);
		}

		const keyConfiguredBadge = document.getElementById('key-configured-badge');
		const keyConfiguredSummary = document.getElementById('key-configured-summary');
		const keyMgmtDetails = document.getElementById('key-mgmt-details');

		if (this.authController.publicKeyBase64) {
			keyConfiguredBadge.style.display = 'inline-block';
			keyConfiguredSummary.style.display = 'block';
			if (!keyMgmtDetails.dataset.userOpened) keyMgmtDetails.style.display = 'none';
		} else {
			keyConfiguredBadge.style.display = 'none';
			keyConfiguredSummary.style.display = 'none';
			keyMgmtDetails.style.display = 'block';
		}

		const pointDefaultsGeneration = this.pointDefaultsGeneration;
		const config = await readInRenderSession(valid, () => this.db.getMasterConfig());
		if (!valid() || !config) return;
		if (pointDefaultsGeneration === this.pointDefaultsGeneration) this.renderPointDefaults(config);
		this.coordinator.syncStatusController.renderLastResult();
		const info = document.getElementById('master-summary-info');
		const accCount = (config.accounts || []).length;
		const catCount = (config.categories || []).length;
		const ruleCount = (config.recurring_rules || []).length;
		const holidayCount = (config.holidays || []).length;
		info.textContent = `登録数: 口座 ${accCount}件 / 費目 ${catCount}件 / 定期ルール ${ruleCount}件 / 祝日 ${holidayCount}件`;

		const credential = await readInRenderSession(valid, () => this.db.getSecurityKey('webauthn_credential'));
		if (!valid()) return;
		const btnClearWebauthn = document.getElementById('btn-clear-webauthn');
		btnClearWebauthn.style.display = credential ? 'inline-block' : 'none';
		const status = document.getElementById('synced-passkey-status');
		status.textContent = credential?.prfWrap ? 'パスキー登録済み・PIN入力なしで解除可能です' : credential ? '認証用パスキー登録済み・復号にはPINが必要です。PIN省略には対応パスキーを再登録してください。' : 'パスキー未登録・PINで利用可能です';

		await this.coordinator.budgetSettingsController.render(options);
		if (!valid()) return;
		await this.coordinator.masterController.renderMasterManagement(options);
	}

}
