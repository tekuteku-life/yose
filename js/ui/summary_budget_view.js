/**
 * Yoseatsume Kakeibo - Summary annual budget progress view.
 */

import { aggregateMonthlySummaries, calculateAnnualBudgetProgress, escapeHtml, generateAnnualTrajectory, resolveAnnualTargets } from '../logic.js';

export function renderBudgetAnalytics(ctrl, transactions, snapshot, config) {
	const currentYear = ctrl.coordinator.selectedYear;
	const budgetConfig = config?.annual_budgets?.[currentYear] || {};
	const monthlyData = aggregateMonthlySummaries(transactions, currentYear, snapshot?.monthly_summaries || {});
	const targets = resolveAnnualTargets(budgetConfig, monthlyData.total_income);
	const expenseBudget = targets.expense_budget, savingsTarget = targets.savings_target_amount, targetRate = targets.savings_target_rate;

	const money = value => value === null ? '未算出' : `¥${value.toLocaleString()}`;
	const expenseActual = monthlyData.total_expense;
	const incomeActual = monthlyData.total_income;
	const savingsActual = monthlyData.total_net;

	const now = new Date();
	const currentYearNum = Number(currentYear);
	let currentMonthIndex = 12;
	if (currentYearNum === now.getFullYear()) {
		currentMonthIndex = now.getMonth() + 1;
	} else if (currentYearNum > now.getFullYear()) {
		currentMonthIndex = 1;
	}

	const yearlyCategoryActuals = {};
	for (const m of Object.values(monthlyData.months)) {
		for (const [catId, amount] of Object.entries(m.by_category)) {
			yearlyCategoryActuals[catId] = (yearlyCategoryActuals[catId] || 0) + amount;
		}
	}

	const progress = calculateAnnualBudgetProgress({
		yearlySummary: {
			expense: expenseActual,
			income: incomeActual,
			net: savingsActual,
			by_category: yearlyCategoryActuals
		},
		budgetConfig: {
			goal_basis: budgetConfig.goal_basis,
			expense_budget: expenseBudget,
			savings_target_amount: savingsTarget,
			savings_target_rate: targetRate,
			category_budgets: budgetConfig.category_budgets || {}
		},
		currentMonth: currentMonthIndex,
		expenseBudget,
		expenseActual,
		savingsTargetAmount: savingsTarget,
		savingsTargetRate: targetRate,
		incomeActual,
		netSavingsActual: savingsActual,
		currentMonthIndex,
		categoryBudgets: budgetConfig.category_budgets || {},
		categoryActuals: yearlyCategoryActuals
	});

	// Update KPI cards
	const statExp = document.getElementById('stat-budget-expense');
	const barExp = document.getElementById('bar-budget-expense');
	const lblExpPace = document.getElementById('label-budget-expense-pace');
	const statSav = document.getElementById('stat-budget-savings');
	const barSav = document.getElementById('bar-budget-savings');
	const lblSavRate = document.getElementById('label-budget-savings-rate');
	const statRate = document.getElementById('stat-budget-rate');
	const lblRateEval = document.getElementById('label-budget-rate-eval');
	const statPaceStatus = document.getElementById('stat-budget-pace-status');
	const lblPaceDesc = document.getElementById('label-budget-pace-desc');

	{
		statExp.textContent = `${money(expenseBudget)} / ¥${expenseActual.toLocaleString()}`;
	}
	{
		barExp.style.width = `${Math.min(100, Math.max(0, progress.expense_consumption_rate))}%`;
		if (progress.pace_status === 'over_budget') {
			barExp.style.background = 'var(--danger)';
		} else if (progress.pace_status === 'caution') {
			barExp.style.background = '#f59e0b';
		} else {
			barExp.style.background = '#3b82f6';
		}
	}
	{
		lblExpPace.textContent = targets.valid ? `消化率: ${progress.expense_consumption_rate}% (基準ペース: ${progress.expected_pace_rate}%, 残: ${money(progress.expense_remaining)})` : '目標・残額は未算出です。';
	}

	{
		statSav.textContent = `${money(savingsTarget)} / ¥${savingsActual.toLocaleString()}`;
	}
	{
		barSav.style.width = `${Math.min(100, Math.max(0, progress.savings_achievement_rate))}%`;
		barSav.style.background = progress.is_deficit ? 'var(--danger)' : '#10b981';
	}
	{
		if (!targets.valid) {
			lblSavRate.textContent = '目標・残額は未算出です。';
		} else if (progress.is_deficit) {
			lblSavRate.textContent = `達成率: 0% (年間収支赤字: ¥${Math.abs(savingsActual).toLocaleString()})`;
		} else {
			lblSavRate.textContent = `達成率: ${progress.savings_achievement_rate}% (目標残: ${money(progress.savings_remaining)})`;
		}
	}

	{
		statRate.textContent = `${targetRate === null ? '未算出' : Math.round(targetRate * 100) / 100 + '%'} / ${progress.savings_actual_rate}%`;
	}
	{
		if (targetRate === null) {
			lblRateEval.textContent = '目標貯蓄率: 未算出';
		} else if (targetRate < 0) {
			lblRateEval.textContent = '目標貯蓄率: 赤字の派生率です。';
		} else if (targetRate === 0) {
			lblRateEval.textContent = budgetConfig.goal_basis && budgetConfig.goal_basis !== 'independent' ? '目標貯蓄率: 0%' : '目標貯蓄率: 未設定';
		} else if (progress.savings_rate_achieved) {
			lblRateEval.textContent = '✅ 目標貯蓄率を達成中';
		} else {
			const diff = Math.round((targetRate - progress.savings_actual_rate) * 10) / 10;
			lblRateEval.textContent = `⏳ 目標貯蓄率まであと ${diff}%`;
		}
	}

	{
		let paceText = targets.valid ? '順調' : '未算出';
		let paceColor = '#10b981';
		if (progress.pace_status === 'ahead') {
			paceText = '⚡ 抑制中 (余裕あり)';
			paceColor = '#3b82f6';
		} else if (progress.pace_status === 'caution') {
			paceText = '⚠️ ペース超過注意';
			paceColor = '#f59e0b';
		} else if (progress.pace_status === 'over_budget') {
			paceText = '🚨 予算超過';
			paceColor = 'var(--danger)';
		}
		statPaceStatus.textContent = paceText;
		statPaceStatus.style.color = paceColor;
	}
	{
		lblPaceDesc.textContent = !targets.valid ? '収入または目標の合計が計算範囲を超えています。' : `経過${currentMonthIndex}ヶ月時点 (標準消化ペース: ${progress.expected_pace_rate}%)${expenseBudget < 0 || savingsTarget < 0 ? '・目標に不足/赤字額があります。' : ''}`;
	}

	// Trajectory for table and chart
	const trajectory = generateAnnualTrajectory({
		year: currentYear,
		monthlySummaries: monthlyData.months,
		expenseBudget,
		savingsTarget,
		linked: budgetConfig.goal_basis && budgetConfig.goal_basis !== 'independent',
		targetsValid: targets.valid
	});

	// Table
	const tableContainer = document.getElementById('breakdown-table-container');
	{
		tableContainer.innerHTML = `
			<table class="summary-table">
				<thead>
					<tr>
						<th>月</th>
						<th>支出実績</th>
						<th>月割予算目安</th>
						<th>累積支出</th>
						<th>累積予算目安</th>
						<th>当月純貯蓄</th>
						<th>累積純貯蓄</th>
						<th>累積目標目安</th>
					</tr>
				</thead>
				<tbody>
					${trajectory.map(t => {
						const expExceeded = expenseBudget > 0 && t.cumulative_expense > t.cumulative_budget_pace;
						const savOnTrack = savingsTarget > 0 && t.cumulative_savings >= t.cumulative_savings_pace;
						return `
							<tr>
								<td><strong>${Number(t.month)}月</strong></td>
								<td style="color: var(--danger);">¥${t.monthly_expense.toLocaleString()}</td>
								<td style="color: var(--text-muted);">${money(t.monthly_budget_allowance)}</td>
								<td style="font-weight: 600; color: ${expExceeded ? 'var(--danger)' : 'var(--text-main)'};">
									¥${t.cumulative_expense.toLocaleString()}
								</td>
								<td style="color: var(--text-muted);">${money(t.cumulative_budget_pace)}</td>
								<td style="color: ${t.monthly_savings >= 0 ? '#10b981' : 'var(--danger)'};">
									${t.monthly_savings >= 0 ? '+' : ''}¥${t.monthly_savings.toLocaleString()}
								</td>
								<td style="font-weight: 600; color: ${t.cumulative_savings >= 0 ? '#10b981' : 'var(--danger)'};">
									¥${t.cumulative_savings.toLocaleString()}
								</td>
								<td style="color: var(--text-muted); font-weight: ${savOnTrack ? '600' : 'normal'};">
									${money(t.cumulative_savings_pace)}
								</td>
							</tr>
						`;
					}).join('')}
				</tbody>
			</table>
		`;
	}

	// Category budget progress breakdown list (Requirement 3.14)
	const catProgressContainer = document.getElementById('budget-category-progress-container');
	{
		const categories = (config?.categories || []).filter(c => !c.is_archived && (!c.type || c.type === 'expense'));
		const catMap = new Map();
		for (const c of categories) {
			catMap.set(c.id, c);
		}

		const catEntries = Object.entries(progress.category_progress);
		if (catEntries.length === 0) {
			catProgressContainer.innerHTML = `
				<div style="padding: 16px; text-align: center; color: var(--text-muted); font-size: 0.9rem;">
					費目別年間予算は未設定です。<br>「設定」タブの「🎯 年間予算・貯蓄目標の設定」から各費目の年間予算を設定できます。
				</div>
			`;
		} else {
			// Sort by budget descending
			catEntries.sort((a, b) => b[1].budget - a[1].budget);

			catProgressContainer.innerHTML = `
				<table class="summary-table">
					<thead>
						<tr>
							<th>費目</th>
							<th>年間予算</th>
							<th>支出実績</th>
							<th>残予算</th>
							<th>消化率 (進捗)</th>
							<th>ペース判定</th>
						</tr>
					</thead>
					<tbody>
						${catEntries.map(([catId, p]) => {
							const catObj = catMap.get(catId);
							const catName = catObj ? `${escapeHtml(catObj.icon || '🏷️')} ${escapeHtml(catObj.name)}` : escapeHtml(catId);
							let statusBadge = '<span class="badge badge-success">順調</span>';
							let barColor = '#10b981';
							if (p.pace_status === 'ahead') {
								statusBadge = '<span class="badge badge-info">抑制中</span>';
								barColor = '#3b82f6';
							} else if (p.pace_status === 'caution') {
								statusBadge = '<span class="badge badge-warning" style="background:#f59e0b; color:#fff;">注意</span>';
								barColor = '#f59e0b';
							} else if (p.pace_status === 'over_budget') {
								statusBadge = '<span class="badge badge-danger">予算超過</span>';
								barColor = 'var(--danger)';
							}

							return `
								<tr>
									<td><strong>${catName}</strong></td>
									<td style="font-weight: 600;">¥${p.budget.toLocaleString()}</td>
									<td style="color: var(--danger);">¥${p.actual.toLocaleString()}</td>
									<td style="color: ${p.remaining >= 0 ? 'var(--text-main)' : 'var(--danger)'};">
										¥${p.remaining.toLocaleString()}
									</td>
									<td style="min-width: 130px;">
										<div style="display: flex; align-items: center; gap: 8px;">
											<div style="flex: 1; background: #e2e8f0; height: 6px; border-radius: 3px; overflow: hidden;">
												<div style="background: ${barColor}; height: 100%; width: ${Math.min(100, Math.max(0, p.consumption_rate))}%;"></div>
											</div>
											<span style="font-size: 0.8rem; font-weight: 600; min-width: 38px;">${p.consumption_rate}%</span>
										</div>
									</td>
									<td>${statusBadge}</td>
								</tr>
							`;
						}).join('')}
					</tbody>
				</table>
			`;
		}
	}

	// Chart
	ctrl.chartController.renderChartForBudgetProgress(trajectory, currentYear, expenseBudget, savingsTarget);
}
