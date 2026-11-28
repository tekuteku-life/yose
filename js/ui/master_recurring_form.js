/**
 * Yoseatsume Kakeibo - Master editor form for recurring rules.
 */

import { escapeHtml, formatDate } from '../logic.js';
import { optionLabel } from './option_markup.js';

export function renderRecurringForm(ctrl, ctx) {
	const { config, item, title, body } = ctx;
	const isNew = !item;
	const actualCategory = item?.actual_category_id || item?.category_id;
	const actualChild = item?.actual_subcategory_id !== undefined ? item.actual_subcategory_id : actualCategory === item?.category_id ? item?.subcategory_id : null;
	const sameClassification = isNew || (item.category_id === actualCategory && (item.subcategory_id || '') === (actualChild || ''));
	title.textContent = isNew ? '📅 新規定期ルールの追加' : `📅 定期ルールの編集: ${item.name}`;
	const options = (items, current, preserve = true) => items.filter(candidate => !candidate.is_archived || (preserve && candidate.id === current)).map(candidate => `<option value="${escapeHtml(candidate.id)}" ${candidate.id === current ? 'selected' : ''}>${optionLabel(candidate)}</option>`).join('');
	body.innerHTML = `
		<form id="form-master-recurring">
			<div class="form-group"><label class="form-label" for="m-rec-id">ルールID</label><input id="m-rec-id" class="form-control" value="${escapeHtml(item?.id || 'rec_' + Date.now().toString(36))}" ${isNew ? '' : 'readonly'} required></div>
			<div class="form-group"><label class="form-label" for="m-rec-name">ルール名</label><input id="m-rec-name" class="form-control" value="${escapeHtml(item?.name || '')}" required></div>
			<div class="form-row">
				<div class="form-group"><label class="form-label" for="m-rec-type">取引種別</label><select id="m-rec-type" class="form-control"><option value="expense">支出</option><option value="income">収入</option><option value="transfer">振替</option></select></div>
				<div class="form-group"><label class="form-label" for="m-rec-amount">想定金額 (円)</label><input type="number" id="m-rec-amount" class="form-control" value="${escapeHtml(item?.amount ?? '')}" required min="0" step="1"></div>
			</div>
			<div class="form-row">
				<div class="form-group"><label class="form-label" for="m-rec-account">決済口座</label><select id="m-rec-account" class="form-control" required>${options(config.accounts || [], item?.account_id)}</select></div>
				<div class="form-group" id="m-rec-to-group"><label class="form-label" for="m-rec-to-account">振替先口座</label><select id="m-rec-to-account" class="form-control"><option value="">振替先の指定が必要です</option>${options(config.accounts || [], item?.to_account_id)}</select></div>
			</div>
			<div id="m-rec-classification">
				<div class="form-row"><div class="form-group"><label class="form-label" for="m-rec-cat">計上費目</label><select id="m-rec-cat" class="form-control"></select></div><div class="form-group"><label class="form-label" for="m-rec-sub">計上中項目</label><select id="m-rec-sub" class="form-control"></select></div></div>
				<label class="form-label"><input type="checkbox" id="m-rec-sync-actual" ${sameClassification ? 'checked' : ''}> 実態分類を計上分類と同じにする</label>
				<div id="m-rec-actual-classification"><div class="form-row"><div class="form-group"><label class="form-label" for="m-rec-actual-cat">実態費目</label><select id="m-rec-actual-cat" class="form-control"></select></div><div class="form-group"><label class="form-label" for="m-rec-actual-sub">実態中項目</label><select id="m-rec-actual-sub" class="form-control"></select></div></div></div>
			</div>
			<div class="form-row">
				<div class="form-group"><label class="form-label" for="m-rec-day">発生日 (毎月何日: 1-31)</label><input type="number" id="m-rec-day" class="form-control" min="1" max="31" value="${escapeHtml(item?.day_of_month || 25)}" required></div>
				<div class="form-group"><label class="form-label" for="m-rec-holiday">休日補正ルール</label><select id="m-rec-holiday" class="form-control"><option value="none">補正なし</option><option value="before">前営業日へ前倒し</option><option value="after">翌営業日へ後ろ倒し</option></select></div>
			</div>
			<button type="submit" class="btn btn-primary btn-block">保存する</button>
		</form>`;
	const get = id => /** @type {HTMLInputElement & HTMLSelectElement} */ (document.getElementById(id));
	get('m-rec-type').value = item?.type || 'expense';
	get('m-rec-holiday').value = item?.holiday_adjustment || 'none';
	const updateChildren = (prefix, current = null, preserve = false) => {
		const category = (config.categories || []).find(candidate => candidate.id === get(`${prefix}-cat`).value);
		get(`${prefix}-sub`).innerHTML = '<option value="">（指定なし / 費目のみ）</option>' + options(category?.subcategories || [], current, preserve);
		get(`${prefix}-sub`).value = current || '';
	};
	const syncActualClassification = () => {
		const same = get('m-rec-sync-actual').checked;
		get('m-rec-actual-classification').hidden = same;
		get('m-rec-actual-cat').required = !same && get('m-rec-type').value !== 'transfer';
		if (same) {
			get('m-rec-actual-cat').innerHTML = get('m-rec-cat').innerHTML;
			get('m-rec-actual-cat').value = get('m-rec-cat').value;
			updateChildren('m-rec-actual', get('m-rec-sub').value, true);
		}
	};
	const updateClassifications = (preserve = false) => {
		const recType = get('m-rec-type').value;
		const transfer = recType === 'transfer';
		get('m-rec-to-group').hidden = !transfer;
		get('m-rec-to-account').required = transfer;
		get('m-rec-classification').hidden = transfer;
		for (const [prefix, categoryId, childId] of [
			['m-rec', item?.category_id, item?.subcategory_id],
			['m-rec-actual', actualCategory, actualChild]
		]) {
			const categories = (config.categories || []).filter(candidate => (candidate.type || 'expense') === recType);
			get(`${prefix}-cat`).innerHTML = options(categories, preserve ? categoryId : null, preserve);
			get(`${prefix}-cat`).required = !transfer;
			updateChildren(prefix, preserve ? childId : null, preserve);
		}
		syncActualClassification();
	};
	get('m-rec-type').addEventListener('change', () => updateClassifications());
	get('m-rec-cat').addEventListener('change', () => { updateChildren('m-rec'); syncActualClassification(); });
	get('m-rec-sub').addEventListener('change', syncActualClassification);
	get('m-rec-sync-actual').addEventListener('change', syncActualClassification);
	get('m-rec-actual-cat').addEventListener('change', () => updateChildren('m-rec-actual'));
	updateClassifications(true);
	ctrl.bindMasterForm('form-master-recurring', ctx, async (config, valid) => {
		const recType = get('m-rec-type').value;
		const same = get('m-rec-sync-actual').checked;
		const id = get('m-rec-id').value.trim();
		const next = {
			id, name: get('m-rec-name').value.trim(), type: recType,
			amount: Number(get('m-rec-amount').value), account_id: get('m-rec-account').value,
			to_account_id: recType === 'transfer' ? get('m-rec-to-account').value : null,
			category_id: recType === 'transfer' ? null : get('m-rec-cat').value,
			subcategory_id: recType === 'transfer' ? null : get('m-rec-sub').value || null,
			actual_category_id: recType === 'transfer' ? null : get(same ? 'm-rec-cat' : 'm-rec-actual-cat').value,
			actual_subcategory_id: recType === 'transfer' ? null : get(same ? 'm-rec-sub' : 'm-rec-actual-sub').value || null,
			day_of_month: Number(get('m-rec-day').value), holiday_adjustment: get('m-rec-holiday').value
		};
		if (recType === 'transfer' && (!next.to_account_id || next.to_account_id === next.account_id)) throw new Error('振替元とは異なる振替先口座を選択してください。');
		config.recurring_rules ||= [];
		if (item) Object.assign(config.recurring_rules.find(rule => rule.id === item.id), next);
		else config.recurring_rules.push({ is_active: true, start_date: formatDate(new Date()).slice(0, 7) + '-01', end_date: null, frequency: 'interval_months', interval_months: 1, amortize_months: 1, ...next });
	});
}
