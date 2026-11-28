/**
 * Yoseatsume Kakeibo - Summary cashflow views for daily, monthly and yearly periods.
 */

import { aggregateDailySummaries, aggregateMonthlySummaries, aggregateYearlySummaries } from '../logic.js';

export function renderDailyAnalytics(ctrl, transactions, summary, config = null, renderId = ctrl.renderVersion) {
	const dailyData = aggregateDailySummaries(transactions, ctrl.coordinator.currentMonth);

	// Update cashflow stat cards
	const statInc = document.getElementById('stat-income');
	const statExp = document.getElementById('stat-expense');
	const statNet = document.getElementById('stat-net-income');
	const statBal = document.getElementById('stat-confirmed-balance');
	const lblInc = document.getElementById('label-stat-income');
	const lblExp = document.getElementById('label-stat-expense');
	const lblNet = document.getElementById('label-stat-net');
	const lblBal = document.getElementById('label-stat-savings-rate');

	lblInc.textContent = '当月収入 (確定/予定込)';
	statInc.textContent = `¥${summary.income_confirmed.toLocaleString()} / ¥${summary.income_total.toLocaleString()}`;
	lblExp.textContent = '当月支出 (確定/予定込)';
	statExp.textContent = `¥${summary.expense_confirmed.toLocaleString()} / ¥${summary.expense_total.toLocaleString()}`;
	lblNet.textContent = '当月収支差額 (貯蓄)';
	statNet.textContent = `¥${(summary.income_total - summary.expense_total).toLocaleString()}`;
	lblBal.textContent = '現在確定残高 / 予測';
	const totalConf = Object.values(summary.confirmed_balances).reduce((a, b) => a + b, 0);
	const totalProj = Object.values(summary.projected_balances).reduce((a, b) => a + b, 0);
	statBal.textContent = `¥${totalConf.toLocaleString()} / ¥${totalProj.toLocaleString()}`;

	// Table
	const tableContainer = document.getElementById('breakdown-table-container');
	{
		const days = Object.values(dailyData.days).filter(d => d.income_total > 0 || d.expense_total > 0);
		if (days.length === 0) {
			tableContainer.innerHTML = '<div style="color: var(--text-muted); padding: 12px; text-align: center;">当月の日別取引データはありません</div>';
		} else {
			tableContainer.innerHTML = `
				<table class="summary-table">
					<thead>
						<tr>
							<th>日付</th>
							<th>確定収入</th>
							<th>確定支出</th>
							<th>予定支出</th>
							<th>収支差額</th>
						</tr>
					</thead>
					<tbody>
						${days.map(d => `
							<tr class="clickable-row ${ctrl.coordinator.selectedDate === d.date ? 'active' : ''}" data-date="${d.date}" style="cursor: pointer;">
								<td><strong>${d.date.slice(5)}</strong></td>
								<td style="color: #10b981;">¥${d.income_confirmed.toLocaleString()}</td>
								<td style="color: var(--danger);">¥${d.expense_confirmed.toLocaleString()}</td>
								<td style="color: var(--text-muted);">¥${d.expense_planned.toLocaleString()}</td>
								<td style="font-weight: 600; color: ${d.net >= 0 ? '#10b981' : 'var(--danger)'};">
									${d.net >= 0 ? '+' : ''}¥${d.net.toLocaleString()}
								</td>
							</tr>
						`).join('')}
					</tbody>
				</table>
			`;

			tableContainer.querySelectorAll('.clickable-row').forEach(row => {
				row.addEventListener('click', () => {
					ctrl.coordinator.selectedDate = row.dataset.date;
					tableContainer.querySelectorAll('.clickable-row').forEach(r => r.classList.remove('active'));
					row.classList.add('active');
					ctrl.coordinator.txListController.currentPage = 1;
					ctrl.coordinator.txListController.renderMonthTransactions();
				});
			});
		}
	}

	// Category breakdown list
	ctrl.renderCategoryBreakdownList(ctrl.coordinator.useActualCategoryAxis ? summary.by_actual_category : summary.by_category, config, renderId);

	// Chart
	ctrl.chartController.renderChartForDaily(dailyData);
}

export function renderMonthlyAnalytics(ctrl, transactions, snapshot, summary, config = null, renderId = ctrl.renderVersion) {
	const monthlyData = aggregateMonthlySummaries(transactions, ctrl.coordinator.selectedYear, snapshot?.monthly_summaries || {});

	// Update cashflow stat cards: display currentMonth stats with year reference
	const statInc = document.getElementById('stat-income');
	const statExp = document.getElementById('stat-expense');
	const statNet = document.getElementById('stat-net-income');
	const statBal = document.getElementById('stat-confirmed-balance');
	const lblInc = document.getElementById('label-stat-income');
	const lblExp = document.getElementById('label-stat-expense');
	const lblNet = document.getElementById('label-stat-net');
	const lblBal = document.getElementById('label-stat-savings-rate');

	if (summary) {
		lblInc.textContent = `当月収入 (${ctrl.coordinator.currentMonth})`;
		statInc.textContent = `¥${summary.income_confirmed.toLocaleString()} / ¥${summary.income_total.toLocaleString()}`;
		lblExp.textContent = `当月支出 (${ctrl.coordinator.currentMonth})`;
		statExp.textContent = `¥${summary.expense_confirmed.toLocaleString()} / ¥${summary.expense_total.toLocaleString()}`;
		lblNet.textContent = `当月収支差額 (貯蓄)`;
		statNet.textContent = `¥${(summary.income_total - summary.expense_total).toLocaleString()}`;
		lblBal.textContent = `年間貯蓄率 (${ctrl.coordinator.selectedYear}年)`;
		const rate = monthlyData.total_income > 0 ? Math.round((monthlyData.total_net / monthlyData.total_income) * 1000) / 10 : 0;
		statBal.textContent = `${rate}% (確定残高: ¥${Object.values(summary.confirmed_balances).reduce((a, b) => a + b, 0).toLocaleString()})`;
	}

	// Table
	const tableContainer = document.getElementById('breakdown-table-container');
	{
		let cumulative = 0;
		const rows = Object.values(monthlyData.months);
		tableContainer.innerHTML = `
			<table class="summary-table">
				<thead>
					<tr>
						<th>月</th>
						<th>収入</th>
						<th>支出</th>
						<th>収支差額</th>
						<th>累積差額</th>
					</tr>
				</thead>
				<tbody>
					${rows.map(m => {
						cumulative += m.net;
						const isCurrentSelected = m.month === ctrl.coordinator.currentMonth;
						return `
							<tr style="${isCurrentSelected ? 'background: var(--bg-hover); font-weight: 700;' : ''}">
								<td><strong>${m.month}${isCurrentSelected ? ' 📍' : ''}</strong></td>
								<td style="color: #10b981;">¥${m.income_total.toLocaleString()}</td>
								<td style="color: var(--danger);">¥${m.expense_total.toLocaleString()}</td>
								<td style="font-weight: 600; color: ${m.net >= 0 ? '#10b981' : 'var(--danger)'};">
									${m.net >= 0 ? '+' : ''}¥${m.net.toLocaleString()}
								</td>
								<td style="font-weight: 600;">¥${cumulative.toLocaleString()}</td>
							</tr>
						`;
					}).join('')}
				</tbody>
			</table>
		`;
	}

	// Category breakdown list: aggregate for currentMonth in monthly mode to match selected month
	const catData = summary ? (ctrl.coordinator.useActualCategoryAxis ? summary.by_actual_category : summary.by_category) : {};
	ctrl.renderCategoryBreakdownList(catData, config, renderId);

	// Chart
	ctrl.chartController.renderChartForMonthly(monthlyData);
}

export function renderYearlyAnalytics(ctrl, transactions, snapshot, config = null, renderId = ctrl.renderVersion) {
	const yearlyData = aggregateYearlySummaries(transactions, snapshot?.monthly_summaries || {});
	const selectedYear = ctrl.coordinator.selectedYear;
	const targetYearData = yearlyData[selectedYear] || { income: 0, expense: 0, net: 0, savings_rate: 0 };

	const statInc = document.getElementById('stat-income');
	const statExp = document.getElementById('stat-expense');
	const statNet = document.getElementById('stat-net-income');
	const statBal = document.getElementById('stat-confirmed-balance');
	const lblInc = document.getElementById('label-stat-income');
	const lblExp = document.getElementById('label-stat-expense');
	const lblNet = document.getElementById('label-stat-net');
	const lblBal = document.getElementById('label-stat-savings-rate');

	lblInc.textContent = `${selectedYear}年 年間収入`;
	statInc.textContent = `¥${(targetYearData.income || 0).toLocaleString()}`;
	lblExp.textContent = `${selectedYear}年 年間支出`;
	statExp.textContent = `¥${(targetYearData.expense || 0).toLocaleString()}`;
	lblNet.textContent = `${selectedYear}年 年間純貯蓄`;
	statNet.textContent = `¥${(targetYearData.net || 0).toLocaleString()}`;
	lblBal.textContent = `${selectedYear}年 貯蓄率`;
	statBal.textContent = `${targetYearData.savings_rate || 0}%`;

	// Table
	const tableContainer = document.getElementById('breakdown-table-container');
	{
		const years = Object.values(yearlyData).sort((a, b) => a.year.localeCompare(b.year));
		tableContainer.innerHTML = `
			<table class="summary-table">
				<thead>
					<tr>
						<th>年</th>
						<th>収入</th>
						<th>支出</th>
						<th>年間収支差額</th>
						<th>貯蓄率</th>
					</tr>
				</thead>
				<tbody>
					${years.map(y => `
						<tr>
							<td><strong>${y.year}年</strong></td>
							<td style="color: #10b981;">¥${y.income.toLocaleString()}</td>
							<td style="color: var(--danger);">¥${y.expense.toLocaleString()}</td>
							<td style="font-weight: 600; color: ${y.net >= 0 ? '#10b981' : 'var(--danger)'};">
								${y.net >= 0 ? '+' : ''}¥${y.net.toLocaleString()}
							</td>
							<td style="font-weight: 600;">${y.savings_rate}%</td>
						</tr>
					`).join('')}
				</tbody>
			</table>
		`;
	}

	// Category breakdown list: aggregate for selectedYear in yearly mode to isolate current year
	const src = ctrl.coordinator.useActualCategoryAxis ? targetYearData.by_actual_category : targetYearData.by_category;
	const catObj = {};
	if (src) {
		for (const [k, v] of Object.entries(src)) {
			const val = v;
			catObj[k] = { total: val, total_confirmed: val, total_planned: 0 };
		}
	}
	ctrl.renderCategoryBreakdownList(catObj, config, renderId);

	// Chart
	ctrl.chartController.renderChartForYearly(yearlyData);
}
