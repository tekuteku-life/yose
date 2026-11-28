/**
 * Yoseatsume Kakeibo - Master editor form for accounts, including insurance and investment details.
 */

import { escapeHtml, syncInsuranceRecurringRule } from '../logic.js';

export function renderAccountForm(ctrl, ctx) {
	const { config, item, title, body } = ctx;
	const isNew = !item;
	title.textContent = isNew ? '🏦 新規口座の追加' : `🏦 口座の編集: ${item.name}`;
	const activeExpenseCats = (config.categories || []).filter(c => c.id === item?.premium_category_id || (!c.is_archived && (!c.type || c.type === 'expense')));
	const activePayAccounts = (config.accounts || []).filter(a => a.id === item?.premium_pay_account_id || (!a.is_archived && a.id !== item?.id && !['loan', 'receivable', 'prepaid'].includes(a.type)));

	body.innerHTML = `
		<form id="form-master-account">
			<div class="form-group">
				<label class="form-label" for="m-acc-id">口座ID (英数記号)</label>
				<input type="text" id="m-acc-id" class="form-control" value="${escapeHtml(item?.id || 'acc_' + Date.now().toString(36))}" ${!isNew ? 'readonly' : ''}>
			</div>
			<div class="form-group">
				<label class="form-label" for="m-acc-name">口座名・表記</label>
				<input type="text" id="m-acc-name" class="form-control" value="${escapeHtml(item?.name || '')}" placeholder="例: メイン銀行口座" required>
			</div>
			<div class="form-row">
				<div class="form-group">
					<label class="form-label" for="m-acc-type">口座種別</label>
					<select id="m-acc-type" class="form-control">
						<option value="bank" ${item?.type === 'bank' ? 'selected' : ''}>銀行預金 (bank)</option>
						<option value="cash" ${item?.type === 'cash' ? 'selected' : ''}>現金 (cash)</option>
						<option value="electronic_money" ${item?.type === 'electronic_money' ? 'selected' : ''}>電子マネー (electronic_money)</option>
						<option value="investment" ${item?.type === 'investment' ? 'selected' : ''}>証券・投資信託・積立NISA (investment)</option>
						<option value="insurance" ${item?.type === 'insurance' ? 'selected' : ''}>保険・積立保険 (insurance)</option>
						<option value="credit_card" ${item?.type === 'credit_card' ? 'selected' : ''}>クレジットカード (credit_card)</option>
						<option value="loan" ${item?.type === 'loan' ? 'selected' : ''}>ローン・借入金 (loan / 負債)</option>
						<option value="point" ${item?.type === 'point' ? 'selected' : ''}>ポイント・電子マネー (point)</option>
						<option value="receivable" ${item?.type === 'receivable' ? 'selected' : ''}>立替債権 (receivable)</option>
						<option value="prepaid" ${item?.type === 'prepaid' ? 'selected' : ''}>前払費用 (prepaid)</option>
						<option value="asset" ${item?.type === 'asset' ? 'selected' : ''}>その他資産 (asset)</option>
					</select>
				</div>
				<div class="form-group">
					<label class="form-label" for="m-acc-init-bal">初期残高 (円)</label>
					<input type="number" id="m-acc-init-bal" class="form-control" value="${escapeHtml(item?.initial_balance ?? 0)}" step="1">
				</div>
			</div>
			<div id="m-acc-cc-fields" style="display: ${item?.type === 'credit_card' ? 'block' : 'none'}; border-top: 1px dashed var(--border); margin-top: 12px; padding-top: 12px;">
				<div style="font-weight: 600; font-size: 0.85rem; margin-bottom: 8px;">💳 クレジットカード引き落とし連携設定</div>
				<div class="form-row">
					<div class="form-group">
						<label class="form-label" for="m-acc-closing-day">締め日 (1〜28、99=末日)</label>
						<input type="number" id="m-acc-closing-day" class="form-control" value="${escapeHtml(item?.closing_day ?? '')}" placeholder="例: 15 (末日: 99)" min="1" max="99">
					</div>
					<div class="form-group">
						<label class="form-label" for="m-acc-debit-day">引き落とし日 (1〜28、99=末日)</label>
						<input type="number" id="m-acc-debit-day" class="form-control" value="${escapeHtml(item?.debit_day ?? '')}" placeholder="例: 10 (末日: 99)" min="1" max="99">
					</div>
				</div>
				<div class="form-row">
					<div class="form-group">
						<label class="form-label" for="m-acc-debit-offset">引き落とし月</label>
						<select id="m-acc-debit-offset" class="form-control">
							<option value="1" ${item?.debit_month_offset === 1 ? 'selected' : ''}>翌月 (標準)</option>
							<option value="2" ${item?.debit_month_offset === 2 ? 'selected' : ''}>翌々月</option>
							<option value="0" ${item?.debit_month_offset === 0 ? 'selected' : ''}>当月</option>
						</select>
					</div>
					<div class="form-group">
						<label class="form-label" for="m-acc-debit-account">引き落とし口座 (銀行)</label>
						<select id="m-acc-debit-account" class="form-control">
							<option value="">設定なし (自動振替オフ)</option>
							${(() => {
								const currentDebitId = item?.debit_account_id || item?.settlement_account_id || '';
								const eligible = (config.accounts || []).filter(a => a.id === currentDebitId || (!a.is_archived && a.id !== item?.id && ['bank', 'cash', 'asset'].includes(a.type)));
								return eligible.map(a => `<option value="${escapeHtml(a.id)}" ${currentDebitId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}${a.is_archived ? '（アーカイブ済み）' : ''} (${escapeHtml(a.type)})</option>`).join('');
							})()}
						</select>
					</div>
				</div>
			</div>
			<div id="m-acc-insurance-fields" style="display: ${item?.type === 'insurance' ? 'block' : 'none'}; border-top: 1px dashed var(--border); margin-top: 12px; padding-top: 12px;">
				<div style="font-weight: 600; font-size: 0.85rem; margin-bottom: 8px;">🛡️ 保険・満期および定期保険料の同時設定</div>
				<div class="form-row">
					<div class="form-group">
						<label class="form-label" for="m-acc-maturity-date">満期日 (任意)</label>
						<input type="date" id="m-acc-maturity-date" class="form-control" value="${escapeHtml(item?.maturity_date || '')}">
					</div>
					<div class="form-group">
						<label class="form-label" for="m-acc-maturity-amount">満期保険金額・目標額 (円)</label>
						<input type="number" id="m-acc-maturity-amount" class="form-control" value="${escapeHtml(item?.maturity_amount ?? '')}" placeholder="例: 3000000" min="0" step="1">
					</div>
				</div>
				<div class="form-row">
					<div class="form-group">
						<label class="form-label" for="m-acc-premium-amount">毎月の保険料 (円・定期出費連動)</label>
						<input type="number" id="m-acc-premium-amount" class="form-control" value="${escapeHtml(item?.premium_amount ?? '')}" placeholder="例: 15000 (0で定期連携なし)" min="0" step="1">
					</div>
					<div class="form-group">
						<label class="form-label" for="m-acc-premium-day">引落・支払日 (毎月何日: 1〜31)</label>
						<input type="number" id="m-acc-premium-day" class="form-control" value="${escapeHtml(item?.premium_day ?? 27)}" min="1" max="31" step="1">
					</div>
				</div>
				<div class="form-row">
					<div class="form-group">
						<label class="form-label" for="m-acc-premium-pay-account">保険料の引落元口座</label>
						<select id="m-acc-premium-pay-account" class="form-control">
							<option value="">設定なし (定期ルール未生成)</option>
							${activePayAccounts.map(a => `<option value="${escapeHtml(a.id)}" ${item?.premium_pay_account_id === a.id ? 'selected' : ''}>${escapeHtml(a.name)}${a.is_archived ? '（アーカイブ済み）' : ''} (${escapeHtml(a.type)})</option>`).join('')}
						</select>
					</div>
					<div class="form-group">
						<label class="form-label" for="m-acc-premium-cat">保険料の計上費目</label>
						<select id="m-acc-premium-cat" class="form-control">
							${activeExpenseCats.map(c => `<option value="${escapeHtml(c.id)}" ${item?.premium_category_id === c.id ? 'selected' : ''}>${escapeHtml(c.name)}${c.is_archived ? '（アーカイブ済み）' : ''}</option>`).join('')}
						</select>
					</div>
				</div>
				<div class="form-group"><label class="form-label" for="m-acc-premium-sub">保険料の計上中項目</label><select id="m-acc-premium-sub" class="form-control"></select></div>
			</div>
			<div style="display: flex; gap: 8px; margin-top: 16px;">
				<button type="submit" class="btn btn-primary btn-block">保存する</button>
			</div>
		</form>
	`;

	const updatePremiumChildren = (preserve = null) => {
		const category = config.categories?.find(candidate => candidate.id === document.getElementById('m-acc-premium-cat').value);
		const children = (category?.subcategories || []).filter(child => !child.is_archived || child.id === preserve);
		const select = document.getElementById('m-acc-premium-sub');
		select.innerHTML = '<option value="">（指定なし / 費目のみ）</option>' + children.map(child => `<option value="${escapeHtml(child.id)}">${escapeHtml(child.name)}${child.is_archived ? '（アーカイブ済み）' : ''}</option>`).join('');
		select.value = preserve || '';
	};
	updatePremiumChildren(item?.premium_subcategory_id);
	document.getElementById('m-acc-premium-cat').addEventListener('change', () => updatePremiumChildren());

	document.getElementById('m-acc-type')?.addEventListener('change', (e) => {
		const ccFields = document.getElementById('m-acc-cc-fields');
		const insFields = document.getElementById('m-acc-insurance-fields');
		ccFields.style.display = e.target.value === 'credit_card' ? 'block' : 'none';
		insFields.style.display = e.target.value === 'insurance' ? 'block' : 'none';
	});

	ctrl.bindMasterForm('form-master-account', ctx, async (config, valid) => {
		const id = document.getElementById('m-acc-id')?.value.trim() || item?.id || ('acc_' + Date.now().toString(36));
		const name = document.getElementById('m-acc-name').value.trim();
		const accType = document.getElementById('m-acc-type').value;
		const initBal = Number(document.getElementById('m-acc-init-bal').value) || 0;

		const closingDayVal = document.getElementById('m-acc-closing-day')?.value;
		const debitDayVal = document.getElementById('m-acc-debit-day')?.value;
		const closingDay = closingDayVal ? Number(closingDayVal) : null;
		const debitDay = debitDayVal ? Number(debitDayVal) : null;
		const debitOffset = Number(document.getElementById('m-acc-debit-offset').value);
		const debitAccId = document.getElementById('m-acc-debit-account')?.value || null;

		const maturityDate = document.getElementById('m-acc-maturity-date')?.value || null;
		const maturityAmtVal = document.getElementById('m-acc-maturity-amount')?.value;
		const maturityAmount = maturityAmtVal ? Number(maturityAmtVal) : null;
		const premiumAmtVal = document.getElementById('m-acc-premium-amount')?.value;
		const premiumAmount = premiumAmtVal ? Number(premiumAmtVal) : null;
		const premiumDay = Number(document.getElementById('m-acc-premium-day')?.value) || 27;
		const premiumPayAccId = document.getElementById('m-acc-premium-pay-account')?.value || null;
		const premiumCatId = document.getElementById('m-acc-premium-cat')?.value || null;
		const premiumSubId = document.getElementById('m-acc-premium-sub')?.value || null;

		const isAsset = !['credit_card', 'loan'].includes(accType);

		config.accounts = config.accounts || [];
		let targetAccount;
		const existingAcc = item ? config.accounts.find(a => a.id === item.id) : null;
		if (!existingAcc) {
			targetAccount = {
				id,
				name,
				type: accType,
				currency: 'JPY',
				initial_balance: initBal,
				is_asset: isAsset,
				closing_day: accType === 'credit_card' ? closingDay : null,
				debit_day: accType === 'credit_card' ? debitDay : null,
				debit_month_offset: accType === 'credit_card' ? debitOffset : 1,
				debit_account_id: accType === 'credit_card' ? debitAccId : null,
				settlement_account_id: accType === 'credit_card' ? debitAccId : null,
				maturity_date: accType === 'insurance' ? maturityDate : null,
				maturity_amount: accType === 'insurance' ? maturityAmount : null,
				premium_amount: accType === 'insurance' ? premiumAmount : null,
				premium_day: accType === 'insurance' ? premiumDay : null,
				premium_pay_account_id: accType === 'insurance' ? premiumPayAccId : null,
				premium_category_id: accType === 'insurance' ? premiumCatId : null,
				premium_subcategory_id: accType === 'insurance' ? premiumSubId : null,
				sort_order: config.accounts.length + 1,
				is_archived: false
			};
			config.accounts.push(targetAccount);
		} else {
			existingAcc.id = existingAcc.id || id;
			existingAcc.name = name;
			existingAcc.type = accType;
			existingAcc.initial_balance = initBal;
			existingAcc.is_asset = isAsset;
			existingAcc.closing_day = accType === 'credit_card' ? closingDay : null;
			existingAcc.debit_day = accType === 'credit_card' ? debitDay : null;
			existingAcc.debit_month_offset = accType === 'credit_card' ? debitOffset : 1;
			existingAcc.debit_account_id = accType === 'credit_card' ? debitAccId : null;
			existingAcc.settlement_account_id = accType === 'credit_card' ? debitAccId : null;
			existingAcc.maturity_date = accType === 'insurance' ? maturityDate : null;
			existingAcc.maturity_amount = accType === 'insurance' ? maturityAmount : null;
			existingAcc.premium_amount = accType === 'insurance' ? premiumAmount : null;
			existingAcc.premium_day = accType === 'insurance' ? premiumDay : null;
			existingAcc.premium_pay_account_id = accType === 'insurance' ? premiumPayAccId : null;
			existingAcc.premium_category_id = accType === 'insurance' ? premiumCatId : null;
			existingAcc.premium_subcategory_id = accType === 'insurance' ? premiumSubId : null;
			targetAccount = existingAcc;
		}

		syncInsuranceRecurringRule(config, targetAccount);

	});
}
