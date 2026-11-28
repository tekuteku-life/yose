/**
 * Yoseatsume Kakeibo - Summary breakdown lists: tags, accrual/actual matrix, categories and accounts.
 */

import { calculateCrossAccrualActualSummary, calculateTagSummary, escapeHtml } from '../logic.js';
import { captureRenderSession } from './render_session.js';

export function periodTransactions(ctrl, transactions) {
	const annual = ctrl.coordinator.analyticsTarget === 'budget' || ctrl.coordinator.analyticsGranularity === 'yearly';
	return transactions.filter(tx => {
		const period = tx.target_month || tx.date || '';
		return annual ? period.startsWith(ctrl.coordinator.selectedYear) : period.slice(0, 7) === ctrl.coordinator.currentMonth;
	});
}

export function renderTagAnalytics(ctrl, transactions) {
	const list = document.getElementById('tag-breakdown-list');


	const relevantTxs = ctrl.periodTransactions(transactions);

	const tagSummary = calculateTagSummary(relevantTxs, {
		searchQuery: ctrl.tagSearchQuery || '',
		filterTag: ctrl.tagSearchQuery || ''
	});

	const tagsList = tagSummary.tagList;

	if (tagsList.length === 0) {
		list.innerHTML = '<div style="color: var(--text-muted); padding: 12px; text-align: center;">該当するタグの取引はありません</div>';
	} else {
		list.innerHTML = tagsList.map(t => {
			const tagName = t.tag;
			const expenseAmt = t.expense;
			const incomeAmt = t.income;
			const netAmt = t.net;
			return `
				<div class="tx-item clickable" data-filter-tag="${escapeHtml(tagName)}" title="タッチしてこのタグの明細一覧を表示">
					<div class="tx-info">
						<span class="tx-title">🏷️ ${escapeHtml(tagName)} <span style="font-size: 0.75rem; color: var(--text-muted);">🔍</span></span>
						<span class="tx-meta">${t.count}件 (収入: ¥${incomeAmt.toLocaleString()})</span>
					</div>
					<div style="text-align: right;">
						<div style="font-weight: 700; color: var(--danger);">支出: ¥${expenseAmt.toLocaleString()}</div>
						<div style="font-size: 0.8rem; color: ${netAmt >= 0 ? 'var(--success)' : 'var(--danger)'};">
							差引: ¥${netAmt.toLocaleString()}
						</div>
					</div>
				</div>
			`;
		}).join('');

		list.querySelectorAll('.tx-item[data-filter-tag]').forEach(item => {
			item.addEventListener('click', () => {
				const tagVal = item.dataset.filterTag;
				if (tagVal && tagVal !== '(未設定)') {
					ctrl.applyDrilldownFilter({ tag: tagVal });
				}
			});
		});
	}

	ctrl.chartController.renderChartForTags(tagSummary);
}

export function renderCrossMatrix(ctrl, transactions, config) {
	const container = document.getElementById('cross-matrix-table-container');


	const relevantTxs = ctrl.periodTransactions(transactions);

	const categories = config?.categories || [];
	const summary = calculateCrossAccrualActualSummary(relevantTxs, categories);

	if (summary.categories.length === 0) {
		container.innerHTML = '<div style="color: var(--text-muted); padding: 12px; text-align: center;">費目マスタが設定されていません</div>';
		return;
	}

	const theadHtml = `
		<thead>
			<tr>
				<th>計上 ＼ 実態</th>
				${summary.categories.map(c => `<th>${escapeHtml(c.name)}</th>`).join('')}
				<th class="cross-matrix-total-col">計上合計</th>
			</tr>
		</thead>
	`;

	const tbodyHtml = `
		<tbody>
			${summary.categories.map(rCat => `
				<tr>
					<th>${escapeHtml(rCat.name)}</th>
					${summary.categories.map(cCat => {
						const amt = summary.matrix[rCat.id]?.[cCat.id] || 0;
						return `<td>${amt > 0 ? '¥' + amt.toLocaleString() : '-'}</td>`;
					}).join('')}
					<td class="cross-matrix-total-col">¥${(summary.accrualTotals[rCat.id] || 0).toLocaleString()}</td>
				</tr>
			`).join('')}
		</tbody>
	`;

	const tfootHtml = `
		<tfoot>
			<tr class="cross-matrix-total-row">
				<th>実態合計</th>
				${summary.categories.map(cCat => `<td>¥${(summary.actualTotals[cCat.id] || 0).toLocaleString()}</td>`).join('')}
				<td class="cross-matrix-total-col">¥${summary.grandTotal.toLocaleString()}</td>
			</tr>
		</tfoot>
	`;

	container.innerHTML = `<table class="cross-matrix-table">${theadHtml}${tbodyHtml}${tfootHtml}</table>`;
}

export async function renderCategoryBreakdownList(ctrl, categoriesData, config = null, renderId = ctrl.renderVersion, { isSessionValid = null } = {}) {
	const valid = captureRenderSession(ctrl.coordinator, isSessionValid);
	if (!valid()) return;
	const list = document.getElementById('category-breakdown-list');


	config = config || await ctrl.db.getMasterConfig();
	if (!valid() || renderId !== ctrl.renderVersion) return;
	const catMap = new Map();
	for (const c of config?.categories || []) {
		catMap.set(c.id, c.name);
		if (c.subcategories) {
			for (const s of c.subcategories) {
				catMap.set(s.id, s.name);
			}
		}
	}

	const income = ctrl.categoryType === 'income';
	const items = income ? ctrl.incomeBreakdown : Object.entries(categoriesData || {}).map(([id, data]) => ({ id, name: catMap.get(id) || id, amount: data.total || 0 }));
	const sorted = items.slice().sort((a, b) => b.amount - a.amount), total = sorted.reduce((sum, item) => sum + item.amount, 0);
	ctrl.chartController.renderChartForCategoryBreakdown(sorted);
	list.innerHTML = sorted.length ? sorted.map(item => {
		const pct = total > 0 ? Math.round(item.amount / total * 1000) / 10 : 0;
		return `<div class="tx-item ${item.id === null ? '' : 'clickable'}" ${item.id === null ? 'data-income-unknown' : `data-filter-category="${escapeHtml(item.id)}"`}><div class="tx-info"><span class="tx-title">${escapeHtml(item.name)}</span><span class="tx-meta">構成比: ${pct}%${item.id === null ? '・過去月の収入内訳を取得できていません。' : ''}</span></div><div style="font-weight:700">¥${item.amount.toLocaleString()}</div></div>`;
	}).join('') : '<div>内訳データはありません</div>';
	list.querySelectorAll('[data-filter-category]').forEach(item => item.addEventListener('click', () => { void ctrl.applyDrilldownFilter({ categoryId: item.dataset.filterCategory, type: income ? 'income' : 'all' }); }));

}

export async function renderAccountBalances(ctrl, summary, transactions = [], config = null, { isSessionValid = null } = {}) {
	const valid = captureRenderSession(ctrl.coordinator, isSessionValid);
	if (!valid()) return;
	const list = document.getElementById('account-balances-list');

	const cfg = config || await ctrl.db.getMasterConfig();
	if (!valid()) return;
	const accounts = (cfg?.accounts || []).filter(a => !a.is_archived);
	const target = ctrl.coordinator.analyticsTarget;

	if (target === 'cashflow') {
		// Filter transactions for relevant period (daily/monthly: currentMonth, yearly: selectedYear)
		const relevantTxs = ctrl.periodTransactions(transactions).filter(tx => !tx.is_deleted);

		// Calculate expenses and inflows per account
		const accStats = {};
		for (const a of accounts) {
			accStats[a.id] = { expense: 0, income: 0, count: 0 };
		}
		for (const tx of relevantTxs) {
			const amt = Number(tx.amount) || 0;
			if (tx.type === 'expense' && tx.account_id && accStats[tx.account_id]) {
				accStats[tx.account_id].expense += amt;
				accStats[tx.account_id].count++;
			} else if (tx.type === 'income' && tx.account_id && accStats[tx.account_id]) {
				accStats[tx.account_id].income += amt;
				accStats[tx.account_id].count++;
			}
		}

		list.innerHTML = accounts.map(acc => {
			const stat = accStats[acc.id];
			const net = stat.income - stat.expense;
			return `
				<div class="tx-item clickable" data-filter-account="${escapeHtml(acc.id)}" title="タッチしてこの口座の明細一覧を表示">
					<div class="tx-info">
						<span class="tx-title">${escapeHtml(acc.name)} <span style="font-size: 0.75rem; color: var(--text-muted);">🔍</span></span>
						<span class="tx-meta">${escapeHtml(acc.type)} (${stat.count}件 / 収入: ¥${stat.income.toLocaleString()})</span>
					</div>
					<div style="text-align: right;">
						<div style="font-weight: 700; color: var(--danger);">支出: ¥${stat.expense.toLocaleString()}</div>
						<div style="font-size: 0.8rem; color: ${net >= 0 ? 'var(--success)' : 'var(--danger)'};">
							差引: ¥${net.toLocaleString()}
						</div>
					</div>
				</div>
			`;
		}).join('');
	} else if (target === 'budget') {
		// Annual account expense actuals and monthly average for selectedYear
		const yearTxs = ctrl.periodTransactions(transactions).filter(tx => !tx.is_deleted && tx.type === 'expense');
		const accExpenses = {};
		let totalExp = 0;
		for (const a of accounts) {
			accExpenses[a.id] = 0;
		}
		for (const tx of yearTxs) {
			if (tx.account_id && accExpenses[tx.account_id] !== undefined) {
				const amt = Number(tx.amount) || 0;
				accExpenses[tx.account_id] += amt;
				totalExp += amt;
			}
		}

		list.innerHTML = accounts.map(acc => {
			const exp = accExpenses[acc.id] || 0;
			const monthlyAvg = Math.round(exp / 12);
			const share = totalExp > 0 ? Math.round((exp / totalExp) * 1000) / 10 : 0;
			return `
				<div class="tx-item clickable" data-filter-account="${escapeHtml(acc.id)}" title="タッチしてこの口座の明細一覧を表示">
					<div class="tx-info">
						<span class="tx-title">${escapeHtml(acc.name)} <span style="font-size: 0.75rem; color: var(--text-muted);">🔍</span></span>
						<span class="tx-meta">年間構成比: ${share}% / 月割平均: ¥${monthlyAvg.toLocaleString()}/月</span>
					</div>
					<div style="text-align: right;">
						<div style="font-weight: 700; color: var(--primary);">年間支出: ¥${exp.toLocaleString()}</div>
					</div>
				</div>
			`;
		}).join('');
	} else {
		// Assets: Confirmed and Projected Balances
		list.innerHTML = accounts.map(acc => {
			const conf = summary?.confirmed_balances?.[acc.id] || 0;
			const proj = summary?.projected_balances?.[acc.id] || 0;
			const insInfo = acc.type === 'insurance' && acc.maturity_date
				? ` | 満期: ${escapeHtml(acc.maturity_date)}`
				: '';
			return `
				<div class="tx-item clickable" data-filter-account="${escapeHtml(acc.id)}" title="タッチしてこの口座の明細一覧を表示">
					<div class="tx-info">
						<span class="tx-title">${escapeHtml(acc.name)} <span style="font-size: 0.75rem; color: var(--text-muted);">🔍</span></span>
						<span class="tx-meta">${escapeHtml(acc.type)}${insInfo}</span>
					</div>
					<div style="text-align: right;">
						<div style="font-weight: 700; color: var(--primary);">¥${conf.toLocaleString()}</div>
						<div style="font-size: 0.8rem; color: var(--text-muted);">月末予測: ¥${proj.toLocaleString()}</div>
					</div>
				</div>
			`;
		}).join('');
	}

	list.querySelectorAll('.tx-item[data-filter-account]').forEach(item => {
		item.addEventListener('click', () => {
			const accId = item.dataset.filterAccount;
			if (accId) {
				ctrl.applyDrilldownFilter({ accountId: accId });
			}
		});
	});
}
