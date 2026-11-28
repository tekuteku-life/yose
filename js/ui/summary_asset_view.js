/**
 * Yoseatsume Kakeibo - Summary asset table and asset history view.
 */

import { buildAssetHistory, escapeHtml, formatDate } from '../logic.js';
import { captureRenderSession } from './render_session.js';

export function renderAssetsAnalytics(ctrl, totalAssetSummary, config, externalAssets = []) {
	const tableContainer = document.getElementById('breakdown-table-container');


	const totalNet = totalAssetSummary.total_net_assets || 1;
	const accounts = config?.accounts || [];
	const investmentTypes = new Set(['investment', 'insurance', 'asset', 'stock', 'mutual_fund', 'crypto']);
	const liabilityTypes = new Set(['credit_card', 'loan']);

	const liquidAccounts = accounts.filter(a => !a.is_archived && !liabilityTypes.has(a.type) && !investmentTypes.has(a.type));
	const investmentAccounts = accounts.filter(a => !a.is_archived && investmentTypes.has(a.type));
	const liabilityAccounts = accounts.filter(a => !a.is_archived && liabilityTypes.has(a.type));

	tableContainer.innerHTML = `
		<table class="summary-table">
			<thead>
				<tr>
					<th>資産 / 口座名</th>
					<th>分類・種別</th>
					<th>評価額 / 残高</th>
					<th>構成比</th>
				</tr>
			</thead>
			<tbody>
				<tr class="summary-category-header" style="font-weight: 700;">
					<td colspan="4">流動資産 (預貯金・現金等)</td>
				</tr>
				${liquidAccounts.map(a => {
					const bal = totalAssetSummary.confirmed_balances?.[a.id] || 0;
					const pct = Math.round((Math.max(0, bal) / Math.max(1, totalNet)) * 1000) / 10;
					return `
						<tr>
							<td>${escapeHtml(a.name)}</td>
							<td>${escapeHtml(a.type)}</td>
							<td style="font-weight: 600; color: var(--primary);">¥${bal.toLocaleString()}</td>
							<td>${pct}%</td>
						</tr>
					`;
				}).join('') || '<tr><td colspan="4" style="color:var(--text-muted); text-align:center;">登録なし</td></tr>'}
				<tr class="summary-category-header" style="font-weight: 700;">
					<td colspan="4">投資・保険資産 (証券・投信・NISA・積立保険等)</td>
				</tr>
				${investmentAccounts.map(a => {
					const bal = totalAssetSummary.confirmed_balances?.[a.id] || 0;
					const pct = Math.round((Math.max(0, bal) / Math.max(1, totalNet)) * 1000) / 10;
					const insMeta = a.type === 'insurance' && (a.maturity_date || a.maturity_amount)
						? `<div style="font-size: 0.75rem; color: var(--text-muted);">満期: ${escapeHtml(a.maturity_date || '未設定')}${a.maturity_amount ? ` / 満期額: ¥${Number(a.maturity_amount).toLocaleString()}` : ''}</div>`
						: '';
					return `
						<tr>
							<td>${escapeHtml(a.name)}${insMeta}</td>
							<td>${escapeHtml(a.type)}</td>
							<td style="font-weight: 600; color: #10b981;">¥${bal.toLocaleString()}</td>
							<td>${pct}%</td>
						</tr>
					`;
				}).join('')}
				${externalAssets.map(ast => {
					const val = Number(ast.market_value ?? ast.current_value ?? ast.amount ?? 0);
					const pct = Math.round((val / Math.max(1, totalNet)) * 1000) / 10;
					return `
						<tr>
							<td>${escapeHtml(ast.name)}</td>
							<td>外部資産</td>
							<td style="font-weight: 600; color: #10b981;">¥${val.toLocaleString()}</td>
							<td>${pct}%</td>
						</tr>
					`;
				}).join('')}
				<tr class="summary-category-header" style="font-weight: 700;">
					<td colspan="4">負債 (クレジットカード・ローン等)</td>
				</tr>
				${liabilityAccounts.map(a => {
					const bal = totalAssetSummary.confirmed_balances?.[a.id] || 0;
					const formattedBal = `${bal < 0 ? '-' : ''}¥${Math.abs(bal).toLocaleString()}`;
					return `
						<tr>
							<td>${escapeHtml(a.name)}</td>
							<td>負債 (${escapeHtml(a.type)})</td>
							<td style="font-weight: 600; color: var(--danger);">${formattedBal}</td>
							<td>-</td>
						</tr>
					`;
				}).join('')}
				<tr>
					<td><strong>負債合計</strong></td>
					<td>負債 (credit_card / loan)</td>
					<td style="font-weight: 700; color: var(--danger);">-¥${totalAssetSummary.liabilities.toLocaleString()}</td>
					<td>-</td>
				</tr>
			</tbody>
		</table>
	`;

	// Render Asset Allocation Chart
	ctrl.chartController.renderChartForAssets(totalAssetSummary);
}

export async function renderAssetHistory(ctrl, assetState = null, { isSessionValid = null } = {}) {
	const valid = captureRenderSession(ctrl.coordinator, isSessionValid);
	if (!valid()) return;
	const generation = ctrl.assetHistoryGeneration = (ctrl.assetHistoryGeneration || 0) + 1;
	try {
		const today = formatDate(new Date());
		const start = document.getElementById('asset-period-start'), end = document.getElementById('asset-period-end');
		if (!start.value) start.value = ctrl.coordinator.currentMonth + '-01';
		if (!end.value) end.value = today;
		const state = assetState || await ctrl.db.getAnalyticsState();
		const { summary_snapshot: snapshot, transactions, master_config: config, historyOptions } = state;
		if (!valid() || generation !== ctrl.assetHistoryGeneration) return;
		const history = buildAssetHistory(snapshot, transactions, config.accounts, {
			mode: ctrl.assetPeriod, month: ctrl.coordinator.currentMonth, year: ctrl.coordinator.selectedYear, start: start.value, end: end.value, today,
			...historyOptions, investmentAccountId: document.getElementById('asset-investment-account').value
		});
		ctrl.chartController.renderAssetHistory(history);
		document.getElementById('asset-history-notice').textContent = history.notice + (history.points.some(point => point.investment_acquisition_cost === null) ? ' 保有商品の取得原価が未記録の期間・口座があります。取得原価を記録してください。' : '');
		document.getElementById('asset-history-card').dataset.period = ctrl.assetPeriod;
	} catch (error) { if (valid() && generation === ctrl.assetHistoryGeneration) alert(error.message); }
}
