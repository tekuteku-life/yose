/**
 * Yoseatsume Kakeibo - Summary period, granularity and filter controls.
 */

import { addMonthsToMonthStr } from '../logic.js';

export function setupSummaryView(ctrl) {
	document.getElementById('select-asset-period').addEventListener('change', event => {
		ctrl.assetPeriod = event.target.value;
		document.getElementById('asset-custom-period').style.display = ctrl.assetPeriod === 'range' ? 'flex' : 'none';
		ctrl.renderAssetHistory();
	});
	document.getElementById('btn-apply-asset-period').addEventListener('click', () => ctrl.renderAssetHistory());
	// Granularity toggle: Daily vs Monthly vs Yearly
	document.querySelectorAll('#control-granularity .segment-btn').forEach(btn => {
		btn.addEventListener('click', () => {
			document.querySelectorAll('#control-granularity .segment-btn').forEach(b => b.classList.remove('active'));
			btn.classList.add('active');
			ctrl.coordinator.txListController.calendarMonthFilter = null;
			ctrl.coordinator.analyticsGranularity = btn.dataset.granularity;
			{
				ctrl.coordinator.txListController.currentPage = 1;
			}
			ctrl.renderSummary();
		});
	});

	// Period Navigator (Requirement 3.16 & 3.36)
	document.getElementById('btn-period-prev').addEventListener('click', () => {
		if (ctrl.usesYearNavigation()) {
			ctrl.coordinator.selectedYear = String(Number(ctrl.coordinator.selectedYear) - 1);
			ctrl.setSelectedMonth(`${ctrl.coordinator.selectedYear}-${ctrl.coordinator.currentMonth.slice(5, 7)}`);
		} else {
			// daily and monthly both shift by 1 month and update selectedYear
			ctrl.setSelectedMonth(addMonthsToMonthStr(ctrl.coordinator.currentMonth, -1));
		}
		ctrl.renderSummary();
	});

	document.getElementById('btn-period-next').addEventListener('click', () => {
		if (ctrl.usesYearNavigation()) {
			ctrl.coordinator.selectedYear = String(Number(ctrl.coordinator.selectedYear) + 1);
			ctrl.setSelectedMonth(`${ctrl.coordinator.selectedYear}-${ctrl.coordinator.currentMonth.slice(5, 7)}`);
		} else {
			// daily and monthly both shift by 1 month and update selectedYear
			ctrl.setSelectedMonth(addMonthsToMonthStr(ctrl.coordinator.currentMonth, 1));
		}
		ctrl.renderSummary();
	});

	// Quick Month Picker direct jump (Requirement 3.16)
	const periodDisplay = document.getElementById('period-display');
	const periodPicker = document.getElementById('input-period-picker');
	periodDisplay.addEventListener('click', () => {
		{
			periodPicker.value = ctrl.coordinator.currentMonth;
			if (typeof periodPicker.showPicker === 'function') {
				periodPicker.showPicker();
			} else {
				periodPicker.focus();
				periodPicker.click();
			}
		}
	});

	periodPicker.addEventListener('change', (e) => {
		const val = e.target.value;
		if (val && /^\d{4}-\d{2}$/.test(val)) {
			ctrl.setSelectedMonth(val);
			ctrl.renderSummary();
		}
	});

	const btnPlanned = document.getElementById('btn-toggle-planned');
	btnPlanned.addEventListener('click', () => {
		ctrl.coordinator.showPlanned = !ctrl.coordinator.showPlanned;
		btnPlanned.textContent = `予定: ${ctrl.coordinator.showPlanned ? 'ON' : 'OFF'}`;
		ctrl.renderSummary();
	});

	document.getElementById('category-trend-type').addEventListener('change', event => { ctrl.categoryType = event.target.value; void ctrl.renderSummary(); });
	document.getElementById('select-type-filter').addEventListener('change', () => { ctrl.coordinator.txListController.currentPage = 1; void ctrl.coordinator.txListController.renderMonthTransactions(); });
	const btnAxis = document.getElementById('btn-toggle-axis');
	btnAxis.addEventListener('click', () => {
		ctrl.coordinator.useActualCategoryAxis = !ctrl.coordinator.useActualCategoryAxis;
		btnAxis.textContent = ctrl.coordinator.useActualCategoryAxis ? '📦 実態分類ベース' : '🏷️ 計上分類ベース';
		ctrl.renderSummary();
	});

	document.getElementById('select-status-filter').addEventListener('change', () => {
		ctrl.coordinator.txListController.currentPage = 1;
		ctrl.coordinator.txListController.renderMonthTransactions();
	});

	document.getElementById('select-account-filter').addEventListener('change', () => {
		ctrl.coordinator.txListController.currentPage = 1;
		ctrl.coordinator.txListController.renderMonthTransactions();
	});

	document.getElementById('select-category-filter').addEventListener('change', () => {
		ctrl.coordinator.txListController.currentPage = 1;
		ctrl.coordinator.txListController.renderMonthTransactions();
	});

	document.getElementById('select-tag-filter').addEventListener('change', () => {
		ctrl.coordinator.txListController.currentPage = 1;
		ctrl.coordinator.txListController.renderMonthTransactions();
	});

	document.getElementById('input-tx-search').addEventListener('input', () => {
		ctrl.coordinator.txListController.currentPage = 1;
		ctrl.coordinator.txListController.renderMonthTransactions();
	});

	// Recurring generation button
	document.getElementById('btn-generate-recurring').addEventListener('click', async () => {
		await ctrl.handleGenerateRecurring();
	});

	// Month close button
	document.getElementById('btn-close-month').addEventListener('click', async () => {
		await ctrl.handleCloseMonth();
	});

	// Tag search filter listener (Requirement 3.18)
	document.getElementById('input-tag-search').addEventListener('input', (e) => {
		ctrl.tagSearchQuery = (e.target.value || '').trim();
		if (ctrl.lastTransactions) {
			ctrl.renderTagAnalytics(ctrl.lastTransactions);
		}
	});
}
