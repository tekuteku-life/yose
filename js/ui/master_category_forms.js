/**
 * Yoseatsume Kakeibo - Master editor forms for categories and subcategories.
 */

import { escapeHtml } from '../logic.js';

export function renderCategoryForm(ctrl, ctx) {
	const { config, item, title, body } = ctx;
	const isNew = !item;
	title.textContent = isNew ? '📁 新規費目の追加' : `📁 費目の編集: ${item.name}`;
	body.innerHTML = `
		<form id="form-master-category">
			<div class="form-group">
				<label class="form-label" for="m-cat-id">費目ID (英数記号)</label>
				<input type="text" id="m-cat-id" class="form-control" value="${escapeHtml(item?.id || 'cat_' + Date.now().toString(36))}" ${!isNew ? 'readonly' : ''}>
			</div>
			<div class="form-group">
				<label class="form-label" for="m-cat-name">費目名</label>
				<input type="text" id="m-cat-name" class="form-control" value="${escapeHtml(item?.name || '')}" placeholder="例: 食費" required>
			</div>
			<div class="form-group">
				<label class="form-label" for="m-cat-type">収支種別</label>
				<select id="m-cat-type" class="form-control">
					<option value="expense" ${item?.type === 'expense' ? 'selected' : ''}>支出 (expense)</option>
					<option value="income" ${item?.type === 'income' ? 'selected' : ''}>収入 (income)</option>
				</select>
			</div>
			<div style="display: flex; gap: 8px; margin-top: 16px;">
				<button type="submit" class="btn btn-primary btn-block">保存する</button>
			</div>
		</form>
	`;

	ctrl.bindMasterForm('form-master-category', ctx, async (config, valid) => {
		const id = document.getElementById('m-cat-id')?.value.trim() || item?.id || ('cat_' + Date.now().toString(36));
		const name = document.getElementById('m-cat-name').value.trim();
		const catType = document.getElementById('m-cat-type').value;

		config.categories = config.categories || [];
		const existingCat = item ? config.categories.find(c => c.id === item.id) : null;
		if (!existingCat) {
			config.categories.push({
				id,
				name,
				type: catType,
				sort_order: config.categories.length + 1,
				is_archived: false,
				subcategories: []
			});
		} else {
			existingCat.id = existingCat.id || id;
			existingCat.name = name;
			existingCat.type = catType;
		}

	});
}

export function renderSubcategoryForm(ctrl, ctx) {
	const { config, item, parentItem, title, body } = ctx;
	const isNew = !item;
	title.textContent = isNew ? `🏷️ 内訳項目の追加 (${parentItem?.name})` : `🏷️ 内訳の編集: ${item.name}`;
	body.innerHTML = `
		<form id="form-master-subcategory">
			<div class="form-group">
				<label class="form-label" for="m-sub-id">内訳ID (英数記号)</label>
				<input type="text" id="m-sub-id" class="form-control" value="${escapeHtml(item?.id || 'sub_' + Date.now().toString(36))}" ${!isNew ? 'readonly' : ''}>
			</div>
			<div class="form-group">
				<label class="form-label" for="m-sub-name">内訳名</label>
				<input type="text" id="m-sub-name" class="form-control" value="${escapeHtml(item?.name || '')}" placeholder="例: 自炊食材" required>
			</div>
			<div style="display: flex; gap: 8px; margin-top: 16px;">
				<button type="submit" class="btn btn-primary btn-block">保存する</button>
			</div>
		</form>
	`;

	ctrl.bindMasterForm('form-master-subcategory', ctx, async (config, valid) => {
		const id = document.getElementById('m-sub-id')?.value.trim() || item?.id || ('sub_' + Date.now().toString(36));
		const name = document.getElementById('m-sub-name').value.trim();

		const targetParent = config.categories.find(c => c.id === parentItem.id);
		targetParent.subcategories = targetParent.subcategories || [];
		if (isNew) {
			targetParent.subcategories.push({
				id,
				name,
				sort_order: targetParent.subcategories.length + 1,
				is_archived: false
			});
		} else {
			const sub = targetParent.subcategories.find(s => s.id === item.id);
			sub.id = sub.id || id;
			sub.name = name;
		}

	});
}
