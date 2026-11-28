import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { historicalCategoryAmount, historicalExpense, historicalIncome } from '../../js/logic/historical_summary.js';
import { aggregateMonthlySummaries, aggregateYearlySummaries } from '../../js/logic/aggregator.js';
import { calculateAnnualBudgetDefaults, calculateAnnualBudgetProgress, generateAnnualTrajectory } from '../../js/logic/budget_engine.js';
import { buildCategoryTrend } from '../../js/logic/category_trend.js';

describe('historical summary readers', () => {
	it('reads a category amount as a number or as total before confirmed, keeping a stored zero', () => {
		assert.equal(historicalCategoryAmount(1200), 1200);
		assert.equal(historicalCategoryAmount({ total: 800, confirmed: 500 }), 800);
		assert.equal(historicalCategoryAmount({ total: 0, confirmed: 5 }), 0);
		assert.equal(historicalCategoryAmount({ confirmed: 5 }), 5);
		assert.equal(historicalCategoryAmount({}), 0);
		assert.equal(historicalCategoryAmount(undefined), 0);
	});

	it('reads income and expense totals through the accepted legacy field names in order', () => {
		assert.equal(historicalIncome({ income_total: 0, income_confirmed: 9, total_income: 8 }), 0);
		assert.equal(historicalIncome({ income_confirmed: 9, total_income: 8 }), 9);
		assert.equal(historicalIncome({ total_income: 8 }), 8);
		assert.equal(historicalExpense({ expense_total: 0, expense_confirmed: 9, total_expense: 8 }), 0);
		assert.equal(historicalExpense({ expense_confirmed: 9, total_expense: 8 }), 9);
		assert.equal(historicalExpense({ total_expense: 8 }), 8);
		assert.equal(historicalIncome(undefined), 0);
	});

	it('gives the monthly, yearly and budget views the same amount for an inconsistent legacy month', () => {
		// The yearly view used to fall through a stored total of 0 to confirmed and show 5.
		const history = { '2025-03': { income_total: 300, expense_total: 0, by_category: { cat_food: { total: 0, confirmed: 5 }, cat_rent: { confirmed: 70 } }, by_actual_category: { cat_food: { total: 0, confirmed: 5 } } } };
		const monthly = aggregateMonthlySummaries([], '2025', history).months['2025-03'];
		const yearly = aggregateYearlySummaries([], history)['2025'];
		assert.deepEqual(monthly.by_category, { cat_food: 0, cat_rent: 70 });
		assert.deepEqual(yearly.by_category, monthly.by_category);
		assert.deepEqual(yearly.by_actual_category, monthly.by_actual_category);
		assert.equal(yearly.income, 300);
		// Budget defaults used to read 0 for a confirmed-only legacy amount.
		const defaults = calculateAnnualBudgetDefaults({ previousYearSummary: { by_category: { cat_rent: { confirmed: 70000 } } }, categories: [{ id: 'cat_rent', type: 'expense' }] });
		assert.equal(defaults.category_budgets.cat_rent, 70000);
		const progress = calculateAnnualBudgetProgress({ categoryBudgets: { cat_rent: 100000 }, categoryActuals: { cat_rent: { confirmed: 70000 } } });
		assert.equal(progress.category_progress.cat_rent.actual, 70000);
	});

	it('reads legacy monthly totals in the budget trajectory and no longer reads unvalidated field names', () => {
		const rows = generateAnnualTrajectory({ year: '2025', monthlySummaries: { '2025-01': { total_expense: 4000, total_income: 9000 }, '2025-02': { expense: 7000, income: 8000 } } });
		assert.equal(rows[0].monthly_expense, 4000); assert.equal(rows[0].monthly_savings, 5000);
		assert.equal(rows[1].monthly_expense, 0); assert.equal(rows[1].monthly_savings, 0);
	});

	it('reads the stored income total of a legacy month without a category map', () => {
		const trend = buildCategoryTrend([], { monthly_summaries: { '2025-04': { income_confirmed: 250 } } }, {}, { type: 'income', year: '2025', month: '2025-04' });
		assert.deepEqual(trend.series.map(row => [row.kind, row.values[3]]), [['unknown', 250]]);
	});
});
