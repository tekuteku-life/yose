/**
 * Yoseatsume Kakeibo - Summary cashflow views for daily, monthly and yearly periods.
 */

import { aggregateDailySummaries, aggregateMonthlySummaries, aggregateYearlySummaries, yen } from '../logic.js';
import { emptyState, setStatCards, signedAmountCell, summaryTable } from './summary_markup.js';

export function renderDailyAnalytics(ctrl, transactions, summary, config = null, renderId = ctrl.renderVersion) {
	const dailyData = aggregateDailySummaries(transactions, ctrl.coordinator.currentMonth);

	const totalConf = Object.values(summary.confirmed_balances).reduce((a, b) => a + b, 0);
	const totalProj = Object.values(summary.projected_balances).reduce((a, b) => a + b, 0);
	setStatCards([
		['当月収入 (確定/予定込)', `${yen(summary.income_confirmed)} / ${yen(summary.income_total)}`],
		['当月支出 (確定/予定込)', `${yen(summary.expense_confirmed)} / ${yen(summary.expense_total)}`],
		['当月収支差額 (貯蓄)', yen(summary.income_total - summary.expense_total)],
		['現在確定残高 / 予測', `${yen(totalConf)} / ${yen(totalProj)}`]
	]);

	const tableContainer = document.getElementById('breakdown-table-container');
	const days = Object.values(dailyData.days).filter(d => d.income_total > 0 || d.expense_total > 0);
	if (days.length === 0) {
		tableContainer.innerHTML = emptyState('当月の日別取引データはありません');
	} else {
		tableContainer.innerHTML = summaryTable(['日付', '確定収入', '確定支出', '予定支出', '収支差額'], days.map(d => `
			<tr class="clickable-row ${ctrl.coordinator.selectedDate === d.date ? 'active' : ''}" data-date="${d.date}" style="cursor: pointer;">
				<td><strong>${d.date.slice(5)}</strong></td>
				<td style="color: #10b981;">${yen(d.income_confirmed)}</td>
				<td style="color: var(--danger);">${yen(d.expense_confirmed)}</td>
				<td style="color: var(--text-muted);">${yen(d.expense_planned)}</td>
				${signedAmountCell(d.net)}
			</tr>
		`).join(''));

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

	// Category breakdown list
	ctrl.renderCategoryBreakdownList(ctrl.coordinator.useActualCategoryAxis ? summary.by_actual_category : summary.by_category, config, renderId);

	// Chart
	ctrl.chartController.renderChartForDaily(dailyData);
}

/** `aggregated` is the same year's aggregate when the caller already built it for this render. */
export function renderMonthlyAnalytics(ctrl, transactions, snapshot, summary, config = null, renderId = ctrl.renderVersion, aggregated = null) {
	const monthlyData = aggregated || aggregateMonthlySummaries(transactions, ctrl.coordinator.selectedYear, snapshot?.monthly_summaries || {});

	// Current month stats with the selected year's savings rate
	if (summary) {
		const rate = monthlyData.total_income > 0 ? Math.round((monthlyData.total_net / monthlyData.total_income) * 1000) / 10 : 0;
		setStatCards([
			[`当月収入 (${ctrl.coordinator.currentMonth})`, `${yen(summary.income_confirmed)} / ${yen(summary.income_total)}`],
			[`当月支出 (${ctrl.coordinator.currentMonth})`, `${yen(summary.expense_confirmed)} / ${yen(summary.expense_total)}`],
			['当月収支差額 (貯蓄)', yen(summary.income_total - summary.expense_total)],
			[`年間貯蓄率 (${ctrl.coordinator.selectedYear}年)`, `${rate}% (確定残高: ${yen(Object.values(summary.confirmed_balances).reduce((a, b) => a + b, 0))})`]
		]);
	}

	let cumulative = 0;
	document.getElementById('breakdown-table-container').innerHTML = summaryTable(['月', '収入', '支出', '収支差額', '累積差額'], Object.values(monthlyData.months).map(m => {
		cumulative += m.net;
		const isCurrentSelected = m.month === ctrl.coordinator.currentMonth;
		return `
			<tr style="${isCurrentSelected ? 'background: var(--bg-hover); font-weight: 700;' : ''}">
				<td><strong>${m.month}${isCurrentSelected ? ' 📍' : ''}</strong></td>
				<td style="color: #10b981;">${yen(m.income_total)}</td>
				<td style="color: var(--danger);">${yen(m.expense_total)}</td>
				${signedAmountCell(m.net)}
				<td style="font-weight: 600;">${yen(cumulative)}</td>
			</tr>
		`;
	}).join(''));

	// Category breakdown list: aggregate for currentMonth in monthly mode to match selected month
	const catData = summary ? (ctrl.coordinator.useActualCategoryAxis ? summary.by_actual_category : summary.by_category) : {};
	ctrl.renderCategoryBreakdownList(catData, config, renderId);

	// Chart
	ctrl.chartController.renderChartForMonthly(monthlyData);
}

/** `aggregated` is the yearly aggregate when the caller already built it for this render. */
export function renderYearlyAnalytics(ctrl, transactions, snapshot, config = null, renderId = ctrl.renderVersion, aggregated = null) {
	const yearlyData = aggregated || aggregateYearlySummaries(transactions, snapshot?.monthly_summaries || {});
	const selectedYear = ctrl.coordinator.selectedYear;
	const targetYearData = yearlyData[selectedYear] || { income: 0, expense: 0, net: 0, savings_rate: 0 };

	setStatCards([
		[`${selectedYear}年 年間収入`, yen(targetYearData.income || 0)],
		[`${selectedYear}年 年間支出`, yen(targetYearData.expense || 0)],
		[`${selectedYear}年 年間純貯蓄`, yen(targetYearData.net || 0)],
		[`${selectedYear}年 貯蓄率`, `${targetYearData.savings_rate || 0}%`]
	]);

	const years = Object.values(yearlyData).sort((a, b) => a.year.localeCompare(b.year));
	document.getElementById('breakdown-table-container').innerHTML = summaryTable(['年', '収入', '支出', '年間収支差額', '貯蓄率'], years.map(y => `
		<tr>
			<td><strong>${y.year}年</strong></td>
			<td style="color: #10b981;">${yen(y.income)}</td>
			<td style="color: var(--danger);">${yen(y.expense)}</td>
			${signedAmountCell(y.net)}
			<td style="font-weight: 600;">${y.savings_rate}%</td>
		</tr>
	`).join(''));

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
