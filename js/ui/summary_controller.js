/**
 * Yoseatsume Kakeibo - Summary & Analytics Controller
 * Manages Summary dashboard, KPI cards, multi-granularity analytics, quick month picker, and recurring generation.
 */

import { calculateBalancesAndSummaries, calculateTotalAssetSummary, formatDate } from '../logic.js';
import { applyInvestmentValuations } from '../logic/investment.js';
import { buildCategoryTrend } from '../logic/category_trend.js';
import { captureRenderSession, readInRenderSession } from './render_session.js';
import * as operations from './summary_operations.js';
import * as cashflowView from './summary_cashflow_view.js';
import * as budgetView from './summary_budget_view.js';
import * as assetView from './summary_asset_view.js';
import * as breakdowns from './summary_breakdowns.js';
import * as controls from './summary_controls.js';

export class SummaryController {
	constructor(coordinator) {
		this.coordinator = coordinator;
		this.tagSearchQuery = '';
		this.categoryType = 'expense';
		this.incomeBreakdown = [];
		this.lastTransactions = null;
		this.assetPeriod = 'month';
		this.renderVersion = 0;
		this.closingMonths = false; this.closingAuthGeneration = null;
	}

	get db() {
		return this.coordinator.db;
	}

	get syncManager() {
		return this.coordinator.syncManager;
	}

	get chartController() {
		return this.coordinator.chartController;
	}

	setSelectedMonth(month) {
		this.coordinator.txListController.calendarMonthFilter = null;
		const day = Number(this.coordinator.selectedDate.slice(8, 10));
		const [year, monthNumber] = month.split('-').map(Number);
		const lastDay = new Date(year, monthNumber, 0).getDate();
		this.coordinator.currentMonth = month;
		this.coordinator.selectedYear = month.slice(0, 4);
		this.coordinator.selectedDate = `${month}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
		this.coordinator.txListController.currentPage = 1;
	}

	usesYearNavigation() {
		if (this.coordinator.analyticsTarget === 'assets') return this.assetPeriod === 'year';
		return this.coordinator.analyticsTarget === 'budget' || this.coordinator.analyticsGranularity === 'yearly';
	}

	setupSummaryView() {
		return controls.setupSummaryView(this);
	}

	handleGenerateRecurring() {
		return operations.handleGenerateRecurring(this);
	}

	cancelRecurring() {
		return operations.cancelRecurring(this);
	}

	generateRecurring(isSessionValid) {
		return operations.generateRecurring(this, isSessionValid);
	}

	handleCloseMonth() {
		return operations.handleCloseMonth(this);
	}

	cancelClosing() {
		return operations.cancelClosing(this);
	}

	renderClosingAction() {
		return operations.renderClosingAction(this);
	}

	async renderSummary({ isSessionValid = null } = {}) {
		const valid = captureRenderSession(this.coordinator, isSessionValid);
		if (!valid()) return;
		const renderId = ++this.renderVersion;
		const target = this.coordinator.analyticsTarget;
		const granularity = this.coordinator.analyticsGranularity;
		this.renderClosingAction();

		const periodDisplay = document.getElementById('period-display');
		{
			if (target === 'budget') {
				periodDisplay.textContent = `📅 ${this.coordinator.selectedYear}年 (年間予算・進捗) ▾`;
			} else if (target === 'assets') {
				periodDisplay.textContent = `📅 ${this.coordinator.currentMonth} (現在残高・推移) ▾`;
			} else if (granularity === 'daily') {
				periodDisplay.textContent = `📅 ${this.coordinator.currentMonth} (日別) ▾`;
			} else if (granularity === 'monthly') {
				periodDisplay.textContent = `📅 ${this.coordinator.currentMonth} (月別推移) ▾`;
			} else {
				periodDisplay.textContent = `📅 ${this.coordinator.selectedYear}年 (年別推移) ▾`;
			}
		}

		const assetState = await readInRenderSession(valid, () => this.db.getAnalyticsState());
		if (!valid() || !assetState || renderId !== this.renderVersion) return;
		const snapshot = assetState.summary_snapshot;
		const config = { ...assetState.master_config, accounts: assetState.master_config.accounts || [] };
		const transactions = assetState.transactions.filter(tx => !tx.is_deleted);

		const today = formatDate(new Date());
		const summary = calculateBalancesAndSummaries(snapshot, target === 'assets' ? transactions.filter(tx => tx.status !== 'confirmed' || tx.date <= today) : transactions, this.coordinator.currentMonth);
		if (target === 'assets') {
			const valued = applyInvestmentValuations(summary.confirmed_balances, config.accounts, transactions, today, snapshot, assetState.historyOptions);
			for (const account of config.accounts.filter(a => a.type === 'investment')) {
				summary.projected_balances[account.id] = (summary.projected_balances[account.id] || 0) + (valued[account.id] || 0) - (summary.confirmed_balances[account.id] || 0);
			}
			summary.confirmed_balances = valued;
		}
		// Only the asset tab shows the total asset summary.
		const totalAssetSummary = target === 'assets' ? calculateTotalAssetSummary(
			summary.confirmed_balances,
			config.accounts,
			snapshot?.external_assets || []
		) : null;

		// Top KPI card grids: exclusive visibility per tab
		const assetStatGrid = document.getElementById('asset-stat-grid');
		const cashflowGrid = document.getElementById('cashflow-stat-grid');
		const budgetGrid = document.getElementById('budget-stat-grid');

		assetStatGrid.style.display = target === 'assets' ? 'grid' : 'none';
		cashflowGrid.style.display = target === 'cashflow' ? 'grid' : 'none';
		budgetGrid.style.display = target === 'budget' ? 'grid' : 'none';

		// Update asset KPI cards when target === 'assets'
		if (target === 'assets') {
			const statTotal = document.getElementById('stat-total-assets');
			const statLiquid = document.getElementById('stat-liquid-assets');
			const statExt = document.getElementById('stat-external-assets');
			const statLiab = document.getElementById('stat-liabilities');

			statTotal.textContent = `¥${totalAssetSummary.total_net_assets.toLocaleString()}`;
			statLiquid.textContent = `¥${totalAssetSummary.total_liquid_assets.toLocaleString()}`;
			statExt.textContent = `¥${totalAssetSummary.total_investment_assets.toLocaleString()}`;
			statLiab.textContent = `¥${totalAssetSummary.total_liabilities.toLocaleString()}`;
		}

		// Cards visibility
		const historyCard = document.getElementById('asset-history-card');
		historyCard.style.display = target === 'assets' ? 'block' : 'none';
		document.getElementById('investment-record-card').style.display = target === 'assets' ? 'block' : 'none';
		document.getElementById('furusato-card').style.display = 'none';
		if (target === 'budget') await this.coordinator.furusatoController.render(assetState, { isSessionValid: valid });
		if (target === 'assets') { this.coordinator.insightsController.renderInvestment(config); await this.renderAssetHistory(assetState, { isSessionValid: valid }); }
		if (!valid() || renderId !== this.renderVersion) return;
		const cardPeriodControls = document.getElementById('card-period-controls');
		const granularityRow = document.getElementById('granularity-control-row');
		const catCard = document.getElementById('card-category-breakdown');
		const budgetCatCard = document.getElementById('card-budget-category-progress');
		const tagCard = document.getElementById('card-tag-analytics');
		const crossCard = document.getElementById('card-cross-matrix');
		const monthlyOpsCard = document.getElementById('card-monthly-operations');
		const monthTxListCard = document.getElementById('card-month-tx-list');
		const chartCard = document.getElementById('card-summary-chart');
		const breakdownTableCard = document.getElementById('card-breakdown-table');
		const accountBalancesCard = document.getElementById('card-account-balances');

		const chartTitle = document.getElementById('chart-title');
		const tableTitle = document.getElementById('table-title');
		const accountBalancesTitle = document.getElementById('account-balances-title');

		// Monthly operations is shown ONLY on cashflow tab
		monthlyOpsCard.style.display = target === 'cashflow' ? 'block' : 'none';

		// Granularity selector (daily/monthly/yearly) is relevant for cashflow
		granularityRow.style.display = target === 'cashflow' ? 'flex' : 'none';

		// Tag and Cross matrix cards are primarily for cashflow
		tagCard.style.display = target === 'cashflow' ? 'block' : 'none';
		crossCard.style.display = target === 'cashflow' ? 'block' : 'none';
		monthTxListCard.style.display = target === 'cashflow' ? 'block' : 'none';

		if (target === 'budget') {
			catCard.style.display = 'none';
			budgetCatCard.style.display = 'block';
			chartTitle.textContent = `${this.coordinator.selectedYear}年 年間予算・貯蓄目標の進捗推移`;
			tableTitle.textContent = `${this.coordinator.selectedYear}年 月別予算消化・貯蓄実績一覧`;
			accountBalancesTitle.textContent = '口座別予算・実績';
			this.renderBudgetAnalytics(transactions, snapshot, config);
		} else if (target === 'cashflow') {
			budgetCatCard.style.display = 'none';
			catCard.style.display = 'block';
			accountBalancesTitle.textContent = '口座別支出（収支）';
			const type = this.categoryType, typeName = type === 'income' ? '収入' : '支出';
			const scope = document.getElementById('category-trend-scope');
			scope.textContent = granularity === 'daily' ? `${this.coordinator.currentMonth}の取得済み明細を取引日で集計します。未取得の日別明細は含みません。` : `計上月と保存済み月次集計に基づく取得済み範囲の${typeName}推移です。`;
			const title = document.getElementById('category-trend-title');
			title.textContent = `${granularity === 'daily' ? this.coordinator.currentMonth + ' 取引日別' : granularity === 'monthly' ? this.coordinator.selectedYear + '年 月別' : '年別'} 費目ごとの${typeName}推移（${this.coordinator.useActualCategoryAxis ? '実態分類' : '計上分類'}）`;
			document.getElementById('category-trend-chart').setAttribute('aria-label', `費目ごとの${typeName}推移`);
			const options = { type, granularity, month: this.coordinator.currentMonth, year: this.coordinator.selectedYear, actualAxis: this.coordinator.useActualCategoryAxis, includePlanned: this.coordinator.showPlanned, historyOptions: assetState.historyOptions };
			const trend = buildCategoryTrend(transactions, snapshot, config, options);
			this.chartController.renderCategoryTrend({ ...trend, type });
			const breakdownTrend = type === 'income' && granularity === 'yearly' ? buildCategoryTrend(transactions, snapshot, config, { ...options, granularity: 'monthly' }) : trend;
			this.incomeBreakdown = breakdownTrend.series.map(row => ({ id: row.id, name: row.name, amount: row.values.reduce((sum, value, index) => sum + (granularity !== 'monthly' || breakdownTrend.labels[index] === this.coordinator.currentMonth ? value : 0), 0) }));


			if (granularity === 'daily') {
				chartTitle.textContent = `${this.coordinator.currentMonth} 日別収支推移・内訳`;
				tableTitle.textContent = `${this.coordinator.currentMonth} 日別集計表`;
				this.renderDailyAnalytics(transactions, summary, config, renderId);
			} else if (granularity === 'monthly') {
				chartTitle.textContent = `${this.coordinator.selectedYear}年 月別収支推移 (当月: ${this.coordinator.currentMonth})`;
				tableTitle.textContent = `${this.coordinator.selectedYear}年 月別集計表`;
				this.renderMonthlyAnalytics(transactions, snapshot, summary, config, renderId);
			} else {
				chartTitle.textContent = `${this.coordinator.selectedYear}年 年別収支推移・貯蓄率推移`;
				tableTitle.textContent = '年次推移集計表';
				this.renderYearlyAnalytics(transactions, snapshot, config, renderId);
			}
		} else {
			// Assets Target
			budgetCatCard.style.display = 'none';
			catCard.style.display = 'none';
			chartTitle.textContent = '資産構成比・内部口座/外部資産内訳';
			tableTitle.textContent = '資産種別・口座別残高一覧';
			accountBalancesTitle.textContent = '口座別残高';
			this.renderAssetsAnalytics(totalAssetSummary, config, snapshot?.external_assets || []);
		}

		// Render Account Balances / Expenses / Budget Breakdown
		await this.renderAccountBalances(summary, transactions, config, { isSessionValid: valid });
		if (!valid() || renderId !== this.renderVersion) return;

		// Render Tag Analytics & Breakdown (when in cashflow)
		if (target === 'cashflow') {
			this.lastTransactions = transactions;
			this.renderTagAnalytics(transactions);
			this.renderCrossMatrix(transactions, config);
			await this.coordinator.txListController.renderMonthTransactions({ isSessionValid: valid });
		}
	}

	renderAssetHistory(assetState, options) {
		return assetView.renderAssetHistory(this, assetState, options);
	}

	async applyDrilldownFilter({ accountId = 'all', categoryId = 'all', tag = 'all', type = 'all' } = {}) {
		const valid = captureRenderSession(this.coordinator);
		if (!valid()) return;
		if (this.coordinator.analyticsTarget !== 'cashflow') {
			this.coordinator.analyticsTarget = 'cashflow';
			const tabBtns = document.querySelectorAll('.tab-btn');
			tabBtns.forEach(b => {
				b.classList.toggle('active', b.dataset.analyticsTarget === 'cashflow' || b.dataset.tab === 'tab-cashflow');
			});
			await this.renderSummary({ isSessionValid: valid });
			if (!valid()) return;
		}

		this.coordinator.txListController.currentPage = 1;
		const statusSelect = document.getElementById('select-status-filter');
		const accSelect = document.getElementById('select-account-filter');
		const catSelect = document.getElementById('select-category-filter');
		const tagSelect = document.getElementById('select-tag-filter');
		const searchInput = document.getElementById('input-tx-search');

		document.getElementById('select-type-filter').value = type;
		this.coordinator.txListController.calendarMonthFilter = type === 'income' && this.coordinator.analyticsGranularity === 'daily' ? this.coordinator.currentMonth : null;
		statusSelect.value = 'all';
		searchInput.value = '';

		await this.coordinator.txListController.renderMonthTransactions({ isSessionValid: valid });
		if (!valid()) return;

		accSelect.value = accountId;
		catSelect.value = categoryId;
		tagSelect.value = tag;

		await this.coordinator.txListController.renderMonthTransactions({ isSessionValid: valid });
		if (!valid()) return;

		const txCard = document.getElementById('card-month-tx-list');
		await this.coordinator.setPaneCollapsed('card-month-tx-list', false, { isSessionValid: valid });
		if (!valid()) return;
		txCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	periodTransactions(transactions) {
		return breakdowns.periodTransactions(this, transactions);
	}

	renderTagAnalytics(transactions) {
		return breakdowns.renderTagAnalytics(this, transactions);
	}

	renderCrossMatrix(transactions, config) {
		return breakdowns.renderCrossMatrix(this, transactions, config);
	}



	renderDailyAnalytics(transactions, summary, config, renderId) {
		return cashflowView.renderDailyAnalytics(this, transactions, summary, config, renderId);
	}

	renderMonthlyAnalytics(transactions, snapshot, summary, config, renderId) {
		return cashflowView.renderMonthlyAnalytics(this, transactions, snapshot, summary, config, renderId);
	}

	renderYearlyAnalytics(transactions, snapshot, config, renderId) {
		return cashflowView.renderYearlyAnalytics(this, transactions, snapshot, config, renderId);
	}

	renderBudgetAnalytics(transactions, snapshot, config) {
		return budgetView.renderBudgetAnalytics(this, transactions, snapshot, config);
	}

	renderAssetsAnalytics(totalAssetSummary, config, externalAssets) {
		return assetView.renderAssetsAnalytics(this, totalAssetSummary, config, externalAssets);
	}

	renderCategoryBreakdownList(categoriesData, config, renderId, options) {
		return breakdowns.renderCategoryBreakdownList(this, categoriesData, config, renderId, options);
	}

	renderAccountBalances(summary, transactions, config, options) {
		return breakdowns.renderAccountBalances(this, summary, transactions, config, options);
	}
}

