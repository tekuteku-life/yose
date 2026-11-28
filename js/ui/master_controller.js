/**
 * Yoseatsume Kakeibo - Master Data Controller
 * Manages Master Data settings, CRUD modals (Accounts, Categories, Recurring Rules, Holidays, Assets), and GAS sync.
 */

import { captureRenderSession, readInRenderSession } from './render_session.js';
import { beginFormBusy } from './form_busy.js';
import * as accountForm from './master_account_form.js';
import * as categoryForms from './master_category_forms.js';
import * as recurringForm from './master_recurring_form.js';
import {
	JAPANESE_HOLIDAYS_PRESET,
	parseHolidayTextOrCsv,
	groupHolidaysByYear,
	syncInsuranceRecurringRule,
	escapeHtml,
	yen
} from '../logic.js';

/** A row button names an item from the rendered list; it may have been removed on another device since. */
function found(item, label) {
	if (!item) throw new Error(`${label}が変更されました。一覧を更新してください。`);
	return item;
}

export class MasterController {
	constructor(coordinator) {
		this.coordinator = coordinator;
		this.openGeneration = 0;
		this.submittingVersion = null;
		this.initialValues = null;
		this.pendingOperations = new Map();
	}

	get db() {
		return this.coordinator.db;
	}

	get syncManager() {
		return this.coordinator.syncManager;
	}

	setupMasterTabs() {
		const tabBtns = document.querySelectorAll('.master-tab-btn');
		const panels = document.querySelectorAll('.master-panel');

		tabBtns.forEach(btn => {
			btn.addEventListener('click', () => {
				const masterType = btn.dataset.master;
				tabBtns.forEach(b => b.classList.remove('active'));
				panels.forEach(p => p.classList.remove('active'));

				btn.classList.add('active');
				const panel = document.getElementById(`panel-master-${masterType}`);
				panel.classList.add('active');
			});
		});

		document.getElementById('btn-close-master-modal')?.addEventListener('click', () => {
			this.requestClose();
		});

		document.getElementById('btn-add-account')?.addEventListener('click', () => this.openFromControl('account'));

		document.getElementById('btn-add-category')?.addEventListener('click', () => this.openFromControl('category'));

		document.getElementById('btn-add-recurring')?.addEventListener('click', () => this.openFromControl('recurring'));

		this.bindMasterAction('btn-add-holiday', async valid => {
			const input = document.getElementById('input-new-holiday');
			const val = input?.value;
			if (!val) {
				alert('祝日の日付を選択してください');
				return;
			}
			const config = await readInRenderSession(valid, () => this.db.getMasterConfig());
			if (!valid()) return;
			const expectedConfig = structuredClone(config);
			config.holidays = config.holidays || [];
			if (!config.holidays.includes(val)) {
				config.holidays.push(val);
				config.holidays.sort();
				await this.saveMasterConfigAndSync(config, expectedConfig, valid);
				if (!valid()) return;
				input.value = '';
			} else {
				alert('指定された日付は既に祝日に登録されています');
			}
		});

		// Preset Japanese Holidays Import
		this.bindMasterAction('btn-import-holidays-preset', async valid => {
			const config = await readInRenderSession(valid, () => this.db.getMasterConfig());
			if (!valid()) return;
			const expectedConfig = structuredClone(config);
			config.holidays = config.holidays || [];
			const beforeCount = config.holidays.length;
			const set = new Set([...config.holidays, ...JAPANESE_HOLIDAYS_PRESET]);
			config.holidays = Array.from(set).sort();
			const addedCount = config.holidays.length - beforeCount;
			await this.saveMasterConfigAndSync(config, expectedConfig, valid);
			if (!valid()) return;
			alert(`公式祝日プリセットから ${addedCount} 件の祝日を登録しました（合計: ${config.holidays.length} 件）`);
		});

		// Open/Close Holiday Modal
		document.getElementById('btn-open-holiday-modal')?.addEventListener('click', () => {
			document.getElementById('modal-holiday-import')?.classList.add('active');
		});

		document.getElementById('btn-close-holiday-modal')?.addEventListener('click', () => {
			document.getElementById('modal-holiday-import')?.classList.remove('active');
		});

		// Fetch from Online Holiday API
		this.bindMasterAction('btn-fetch-holiday-api', async valid => {
			const btn = document.getElementById('btn-fetch-holiday-api');
			btn.textContent = '取得中...';
			try {
				const res = await fetch('https://holidays-jp.github.io/api/v1/date.json');
				if (!valid()) return;
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				const data = await res.json();
				if (!valid()) return;
				const txt = document.getElementById('txt-holiday-import-input');
				txt.value = JSON.stringify(data, null, 2);
				alert('祝日APIから最新データを取得しました。「インポート実行」を押して反映してください。');
			} catch (err) {
				if (valid()) alert(`祝日取得エラー: ${err.message} (オフライン時はプリセットインポートをご利用ください)`);
			} finally {
				if (valid()) btn.textContent = '🌐 オンラインAPIから最新祝日を取得';
			}
		});

		// Confirm Holiday Import from Textarea
		this.bindMasterAction('btn-confirm-import-holidays', async valid => {
			const txt = document.getElementById('txt-holiday-import-input');
			const raw = txt?.value || '';
			const parsed = parseHolidayTextOrCsv(raw);
			if (parsed.length === 0) {
				alert('有効な日付が見つかりませんでした (形式例: 2026-01-01 または 2026/01/01)');
				return;
			}
			const config = await readInRenderSession(valid, () => this.db.getMasterConfig());
			if (!valid()) return;
			const expectedConfig = structuredClone(config);
			config.holidays = config.holidays || [];
			const beforeCount = config.holidays.length;
			const set = new Set([...config.holidays, ...parsed]);
			config.holidays = Array.from(set).sort();
			const addedCount = config.holidays.length - beforeCount;
			await this.saveMasterConfigAndSync(config, expectedConfig, valid);
			if (!valid()) return;
			document.getElementById('modal-holiday-import')?.classList.remove('active');
			txt.value = '';
			alert(`${parsed.length} 件の日付から新規に ${addedCount} 件の祝日を登録しました（合計: ${config.holidays.length} 件）`);
		});
	}

	async saveMasterConfigAndSync(config, expectedConfig = null, isSessionValid) {
		const valid = captureRenderSession(this.coordinator, isSessionValid);
		if (!valid()) return;
		const saved = await this.db.saveMasterConfig(config, { expectedConfig, isSessionValid: valid });
		if (!valid()) return;
		await this.coordinator.refreshAllViews({ isSessionValid: valid });
		if (!valid()) return;
		void this.syncManager.queueMasterSync();
		return saved;
	}

	async mutateMasterConfigAndSync(mutator, isSessionValid) {
		const valid = captureRenderSession(this.coordinator, isSessionValid);
		if (!valid()) return;
		await this.db.mutateMasterConfig(mutator, { isSessionValid: valid });
		if (!valid()) return;
		await this.coordinator.refreshAllViews({ isSessionValid: valid });
		if (!valid()) return;
		void this.syncManager.queueMasterSync();
	}

	async runMasterOperation(root, button, handler, version) {
		const session = captureRenderSession(this.coordinator);
		if (!session() || (version !== null && version !== this.openGeneration) || this.pendingOperations.has(root)) return;
		const operation = { release: beginFormBusy(root, button, '処理中…') };
		this.pendingOperations.set(root, operation);
		const valid = () => session() && this.pendingOperations.get(root) === operation && (version === null || version === this.openGeneration);
		if (version !== null) this.submittingVersion = version;
		try { await handler(valid); }
		catch (error) { if (valid()) alert(`設定の保存に失敗しました: ${error.message}`); }
		finally {
			if (this.pendingOperations.get(root) === operation) {
				operation.release(); this.pendingOperations.delete(root);
				if (version !== null && this.submittingVersion === version) this.submittingVersion = null;
			}
		}
	}

	bindMasterAction(buttonId, handler) {
		const button = document.getElementById(buttonId);
		button?.addEventListener('click', () => this.runMasterOperation(button, button, handler, null));
	}

	/** Binds a master form whose `apply(config, valid)` edits a copy of the opened configuration, then saves and closes it. */
	bindMasterForm(formId, { expectedConfig, openVersion }, apply) {
		this.bindMasterSubmit(formId, async valid => {
			const config = structuredClone(expectedConfig);
			await apply(config, valid);
			await this.saveMasterConfigAndSync(config, expectedConfig, valid);
			if (!valid()) return;
			this.closeMasterModal(openVersion);
		});
	}

	bindMasterSubmit(formId, handler) {
		const form = document.getElementById(formId);
		const version = this.openGeneration;
		form?.addEventListener('submit', event => {
			event.preventDefault();
			const button = /** @type {HTMLButtonElement} */ (form.querySelector('button[type="submit"]'));
			return this.runMasterOperation(form, button, handler, version);
		});
	}

	cancelPendingOperations() {
		for (const operation of this.pendingOperations.values()) operation.release();
		this.pendingOperations.clear();
		this.openGeneration++; this.submittingVersion = null; this.initialValues = null;
		document.getElementById('modal-master-item').classList.remove('active');
		document.getElementById('modal-holiday-import').classList.remove('active');
		document.getElementById('master-modal-body').replaceChildren();
	}

	captureValues() {
		return JSON.stringify(Array.from(document.querySelectorAll('#master-modal-body input, #master-modal-body select, #master-modal-body textarea'), element => [element.id, element.value, element instanceof HTMLInputElement && ['checkbox', 'radio'].includes(element.type) ? element.checked : null]));
	}

	requestClose() {
		if (this.submittingVersion === this.openGeneration) {
			this.coordinator.showToast('保存中です。完了してから閉じてください。');
			return false;
		}
		if (this.initialValues !== this.captureValues() && !confirm('編集中の変更を破棄して閉じますか？')) return false;
		this.closeMasterModal(this.openGeneration);
		return true;
	}

	closeMasterModal(version) {
		if (version !== this.openGeneration) return;
		document.getElementById('modal-master-item')?.classList.remove('active');
	}

	async renderMasterManagement({ isSessionValid = null } = {}) {
		const valid = captureRenderSession(this.coordinator, isSessionValid);
		if (!valid()) return;
		const config = await readInRenderSession(valid, () => this.db.getMasterConfig());
		if (!valid() || !config) return;

		// 1. Accounts
		const accList = document.getElementById('master-accounts-list');
		const accounts = config.accounts || [];
		accList.innerHTML = accounts.map(a => `
			<div class="master-item-row ${a.is_archived ? 'archived' : ''}">
				<div>
					<div style="font-weight: 600;">
						${escapeHtml(a.name)}
						<span style="font-size: 0.8rem; color: var(--text-muted); margin-left: 6px;">(${escapeHtml(a.id)})</span>
						${a.is_archived ? '<span class="badge badge-warning" style="margin-left: 6px;">アーカイブ</span>' : ''}
					</div>
					<div style="font-size: 0.8rem; color: var(--text-muted);">
						種別: ${escapeHtml(a.type)} | 初期残高: ${yen(Number(a.initial_balance || 0))}
					</div>
					${(() => {
						if (a.type !== 'credit_card') return '';
						const debitId = a.debit_account_id || a.settlement_account_id;
						const debitAcc = accounts.find(acc => acc.id === debitId);
						const debitInfo = debitAcc
							? `締: ${escapeHtml(a.closing_day || '-')}日 / 引落: ${escapeHtml(a.debit_day || '-')}日 (${escapeHtml(debitAcc.name)})`
							: '引落口座: 未設定';
						return `<div style="font-size: 0.8rem; color: var(--primary); margin-top: 2px;">💳 ${debitInfo}</div>`;
					})()}
				</div>
				<div style="display: flex; gap: 6px;">
					<button class="btn btn-secondary btn-sm btn-edit-account" data-id="${escapeHtml(a.id)}">編集</button>
					<button class="btn btn-secondary btn-sm btn-archive-account" data-id="${escapeHtml(a.id)}">
						${a.is_archived ? '復元' : 'アーカイブ'}
					</button>
				</div>
			</div>
		`).join('') || '<div style="color: var(--text-muted); padding: 8px;">口座が登録されていません</div>';

		accList.querySelectorAll('.btn-edit-account').forEach(btn => {
			btn.addEventListener('click', () => this.openFromControl('account', { id: btn.dataset.id }));
		});

		this.bindRowMutation(accList, '.btn-archive-account', (current, data) => {
			const acc = found(current.accounts.find(a => a.id === data.id), '口座');
			acc.is_archived = !acc.is_archived;
			if (acc.type === 'insurance') syncInsuranceRecurringRule(current, acc);
		});

		// 2. Categories & Subcategories
		const catList = document.getElementById('master-categories-list');
		const categories = config.categories || [];
		catList.innerHTML = categories.map(c => `
			<div class="master-item-row ${c.is_archived ? 'archived' : ''}" style="flex-direction: column; align-items: stretch; gap: 8px;">
				<div style="display: flex; justify-content: space-between; align-items: center;">
					<div>
						<span style="font-weight: 600;">${escapeHtml(c.name)}</span>
						<span style="font-size: 0.8rem; color: var(--text-muted); margin-left: 6px;">(${c.type === 'expense' ? '支出' : '収入'})</span>
						${c.is_archived ? '<span class="badge badge-warning" style="margin-left: 6px;">アーカイブ</span>' : ''}
					</div>
					<div style="display: flex; gap: 6px;">
						<button class="btn btn-secondary btn-sm btn-add-subcat" data-id="${escapeHtml(c.id)}">+ 内訳追加</button>
						<button class="btn btn-secondary btn-sm btn-edit-cat" data-id="${escapeHtml(c.id)}">編集</button>
						<button class="btn btn-secondary btn-sm btn-archive-cat" data-id="${escapeHtml(c.id)}">
							${c.is_archived ? '復元' : 'アーカイブ'}
						</button>
					</div>
				</div>
				<div class="subcat-list">
					${(c.subcategories || []).map(s => `
						<span class="subcat-pill ${s.is_archived ? 'archived' : ''}">
							${escapeHtml(s.name)}
							<button type="button" class="btn-edit-subcat" data-cat-id="${escapeHtml(c.id)}" data-sub-id="${escapeHtml(s.id)}" style="background:none;border:none;cursor:pointer;padding:0 2px;color:var(--primary);" title="編集">✏️</button>
							<button type="button" class="btn-archive-subcat" data-cat-id="${escapeHtml(c.id)}" data-sub-id="${escapeHtml(s.id)}" style="background:none;border:none;cursor:pointer;padding:0 2px;color:var(--text-muted);" title="${s.is_archived ? '復元' : 'アーカイブ'}">${s.is_archived ? '↩️' : '📦'}</button>
						</span>
					`).join('')}
				</div>
			</div>
		`).join('') || '<div style="color: var(--text-muted); padding: 8px;">費目が登録されていません</div>';

		catList.querySelectorAll('.btn-edit-cat').forEach(btn => {
			btn.addEventListener('click', () => this.openFromControl('category', { id: btn.dataset.id }));
		});

		this.bindRowMutation(catList, '.btn-archive-cat', (current, data) => {
			const cat = found(current.categories.find(c => c.id === data.id), '費目');
			cat.is_archived = !cat.is_archived;
		});

		catList.querySelectorAll('.btn-add-subcat').forEach(btn => {
			btn.addEventListener('click', () => this.openFromControl('subcategory', null, { id: btn.dataset.id }));
		});

		catList.querySelectorAll('.btn-edit-subcat').forEach(btn => {
			btn.addEventListener('click', () => this.openFromControl('subcategory', { id: btn.dataset.subId }, { id: btn.dataset.catId }));
		});

		this.bindRowMutation(catList, '.btn-archive-subcat', (current, data) => {
			const sub = found(current.categories.find(c => c.id === data.catId)?.subcategories?.find(s => s.id === data.subId), '中項目');
			sub.is_archived = !sub.is_archived;
		});

		// 3. Recurring Rules
		const recList = document.getElementById('master-recurring-list');
		const rules = config.recurring_rules || [];
		recList.innerHTML = rules.map(r => `
			<div class="master-item-row ${!r.is_active ? 'archived' : ''}">
				<div>
					<div style="font-weight: 600;">
						${escapeHtml(r.name)}
						<span class="badge ${r.is_active ? 'badge-success' : 'badge-warning'}" style="margin-left: 6px;">
							${r.is_active ? '有効' : '停止中'}
						</span>
					</div>
					<div style="font-size: 0.8rem; color: var(--text-muted);">
						毎月${escapeHtml(r.day_of_month)}日 | ${yen(Number(r.amount || 0))} | ${escapeHtml(r.type)} | 口座: ${escapeHtml(r.account_id)}
					</div>
				</div>
				<div style="display: flex; gap: 6px;">
					<button class="btn btn-secondary btn-sm btn-edit-recurring" data-id="${escapeHtml(r.id)}">編集</button>
					<button class="btn btn-secondary btn-sm btn-toggle-recurring" data-id="${escapeHtml(r.id)}">
						${r.is_active ? '無効化' : '有効化'}
					</button>
					<button class="btn btn-danger btn-sm btn-delete-recurring" data-id="${escapeHtml(r.id)}">削除</button>
				</div>
			</div>
		`).join('') || '<div style="color: var(--text-muted); padding: 8px;">定期ルールが登録されていません</div>';

		recList.querySelectorAll('.btn-edit-recurring').forEach(btn => {
			btn.addEventListener('click', () => this.openFromControl('recurring', { id: btn.dataset.id }));
		});

		this.bindRowMutation(recList, '.btn-toggle-recurring', (current, data) => {
			const rule = found(current.recurring_rules.find(r => r.id === data.id), 'ルール');
			rule.is_active = !rule.is_active;
		});

		this.bindRowMutation(recList, '.btn-delete-recurring', (current, data) => {
			current.recurring_rules = current.recurring_rules.filter(r => r.id !== data.id);
		}, 'この定期予定ルールを削除しますか？');

		// 4. Holidays
		const holList = document.getElementById('master-holidays-list');
		const holidays = config.holidays || [];
		const grouped = groupHolidaysByYear(holidays);
		const years = Object.keys(grouped).sort();

		if (years.length === 0) {
			holList.innerHTML = '<div style="color: var(--text-muted); padding: 8px;">祝日が登録されていません</div>';
		} else {
			holList.innerHTML = years.map(year => {
				const list = grouped[year];
				return `
					<details class="holiday-year-group">
						<summary>
							<span>📅 <strong>${escapeHtml(year)}年</strong> (${list.length}日)</span>
							<span style="font-size: 0.8rem; color: var(--text-muted);">開閉 ▼</span>
						</summary>
						<div class="holiday-year-content subcat-list">
							${list.map(h => `
								<span class="subcat-pill">
									${escapeHtml(h)}
									<span class="btn-icon-del btn-del-holiday" data-date="${escapeHtml(h)}" title="削除">&times;</span>
								</span>
							`).join('')}
						</div>
					</details>
				`;
			}).join('');

			this.bindRowMutation(holList, '.btn-del-holiday', (current, data) => {
				current.holidays = current.holidays.filter(h => h !== data.date);
			});
		}
	}

	/**
	 * Binds a list row button that changes the latest settings. `mutate(current, button.dataset)` edits `current` in
	 * place; the operation lock, session check, save and sync request stay in runMasterOperation and mutateMasterConfigAndSync.
	 * With `confirmMessage`, nothing changes unless the user confirms.
	 */
	bindRowMutation(root, selector, mutate, confirmMessage = null) {
		root.querySelectorAll(selector).forEach(btn => {
			btn.addEventListener('click', () => this.runMasterOperation(btn, btn, async valid => {
				if (confirmMessage && !confirm(confirmMessage)) return;
				await this.mutateMasterConfigAndSync(current => { mutate(current, btn.dataset); return current; }, valid);
			}, null));
		});
	}

	/**
	 * Opens an editor from an add or list button. Items are passed by id; openMasterModal resolves them from the latest
	 * settings. An open failure is reported only while the starting session is still valid.
	 */
	openFromControl(type, item = null, parentItem = null) {
		const valid = captureRenderSession(this.coordinator);
		this.openMasterModal(type, item, parentItem).catch(error => { if (valid()) alert(`設定を開けませんでした: ${error.message}`); });
	}

	async openMasterModal(type, item, parentItem = null) {
		const modal = document.getElementById('modal-master-item');
		const title = document.getElementById('master-modal-title');
		const body = document.getElementById('master-modal-body');

		if (modal.classList.contains('active') && this.submittingVersion === this.openGeneration) return;
		const openVersion = ++this.openGeneration;
		const valid = captureRenderSession(this.coordinator, () => openVersion === this.openGeneration);
		if (!valid()) return;

		const config = await readInRenderSession(valid, () => this.db.getMasterConfig());
		if (!valid() || !config) return;
		const expectedConfig = structuredClone(config);
		if (parentItem) {
			const latestParent = (config.categories || []).find(category => category.id === parentItem.id);
			if (!latestParent) throw new Error('親費目が変更または削除されました。一覧を更新してください。');
			parentItem = latestParent;
		}
		if (item) {
			const collection = type === 'account' ? config.accounts : type === 'category' ? config.categories : type === 'recurring' ? config.recurring_rules : parentItem?.subcategories;
			const latestItem = collection?.find(candidate => candidate.id === item.id);
			if (!latestItem) throw new Error('編集対象が変更または削除されました。一覧を更新してください。');
			item = latestItem;
		}

		// Each form renders synchronously, so the captured initial values include every populated field.
		const ctx = { config, expectedConfig, item, parentItem, openVersion, title, body };
		const renderForm = { account: accountForm.renderAccountForm, category: categoryForms.renderCategoryForm, subcategory: categoryForms.renderSubcategoryForm, recurring: recurringForm.renderRecurringForm }[type];
		renderForm(this, ctx);

		this.initialValues = this.captureValues();
		modal.classList.add('active');
	}
}

