import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildCategoryTrend } from '../../js/logic/category_trend.js';
import { aggregateMonthlySummaries, aggregateYearlySummaries, buildAssetHistory } from '../../js/logic/aggregator.js';
import { applyInvestmentValuations, investmentAtDate } from '../../js/logic/investment.js';
import { transaction } from '../helpers/ui_fixture.js';

const config = { categories: [{ id: 'salary', name: '給与', type: 'income' }, { id: 'bonus', name: '賞与', type: 'income' }, { id: 'side', name: '副業', type: 'income' }, { id: 'cat_food', name: '食費' }] };
const income = (id, month, category, amount, extra = {}) => transaction(id, { type: 'income', target_month: month, date: `${month}-10`, category_id: category, actual_category_id: null, amount, ...extra });
const totals = series => series.map(row => [row.id, row.kind, row.name, row.values.reduce((sum, value) => sum + value, 0)]);

describe('summary work shared within one render', () => {
	it('breaks down the selected year from the yearly income trend exactly as a separate monthly build would', () => {
		// Other years add categories (side) that must not appear; equal amounts keep the monthly build's order.
		const rows = [income('a', '2025-12', 'side', 900), income('b', '2026-02', 'bonus', 300), income('c', '2026-01', 'salary', 300), income('d', '2026-03', 'salary', 200), income('e', '2026-04', 'side', 0)];
		const snapshot = { last_closed_month: '2025-12', monthly_summaries: { '2026-01': { income_total: 300 }, '2025-11': { income_total: 50 } } };
		for (const actualAxis of [false, true]) {
			const options = { type: 'income', year: '2026', month: '2026-04', actualAxis, historyOptions: { archiveMonths: ['2026-01'] } };
			const yearly = buildCategoryTrend(rows, snapshot, config, { ...options, granularity: 'yearly' });
			const monthly = buildCategoryTrend(rows, snapshot, config, { ...options, granularity: 'monthly' });
			assert.deepEqual(totals(yearly.yearSeries), totals(monthly.series));
			assert.equal(monthly.yearSeries, undefined);
		}
		const unknown = buildCategoryTrend(rows, { monthly_summaries: { '2026-05': { income_total: 75 } } }, config, { type: 'income', year: '2026', granularity: 'yearly' });
		assert.deepEqual(totals(unknown.yearSeries).at(-1), [null, 'unknown', '収入内訳未取得', 75]);
	});

	it('reuses a monthly or yearly aggregate only when planned rows are included', () => {
		const rows = [transaction('f1', { category_id: 'cat_food', amount: 120 }), transaction('f2', { category_id: 'cat_food', amount: 80, status: 'planned' })];
		for (const granularity of ['monthly', 'yearly']) {
			const options = { granularity, year: '2026', month: '2026-10' };
			const aggregated = granularity === 'monthly' ? aggregateMonthlySummaries(rows, '2026', {}) : aggregateYearlySummaries(rows, {});
			assert.deepEqual(buildCategoryTrend(rows, {}, config, { ...options, aggregated }), buildCategoryTrend(rows, {}, config, options));
			// With planned rows shown, the passed aggregate is used as is: a deliberately empty one yields no series.
			const wrong = granularity === 'monthly' ? aggregateMonthlySummaries([], '2026', {}) : aggregateYearlySummaries([], {});
			assert.deepEqual(buildCategoryTrend(rows, {}, config, { ...options, aggregated: wrong }).series, []);
			// Hiding planned rows changes the input, so a passed aggregate (here a wrong one) must be ignored.
			const hidden = buildCategoryTrend(rows, {}, config, { ...options, includePlanned: false, aggregated: wrong });
			assert.deepEqual(hidden, buildCategoryTrend(rows, {}, config, { ...options, includePlanned: false }));
			assert.equal(hidden.series[0].values.reduce((sum, value) => sum + value, 0), 120);
		}
	});

	it('values investment accounts through a caller-supplied lookup when one is given', () => {
		const accounts = [{ id: 'inv', type: 'investment', investment_history: { '2026-10-01': { market_value: 1000, acquisition_cost: 900 } } }, { id: 'bank', type: 'bank' }];
		const asked = [];
		const valued = applyInvestmentValuations({ inv: 0, bank: 50 }, accounts, [], '2026-10-31', {}, {}, account => { asked.push(account.id); return { valuation: 4321 }; });
		assert.deepEqual(valued, { inv: 4321, bank: 50 });
		assert.deepEqual(asked, ['inv']);
		assert.deepEqual(applyInvestmentValuations({ inv: 0 }, accounts, [], '2026-10-31', {}), { inv: investmentAtDate(accounts[0], [], '2026-10-31', {}).valuation });
	});

	it('keeps asset history points identical with each account valued once per date', () => {
		const accounts = [{ id: 'inv', type: 'investment', initial_balance: 0, investment_history: { '2026-09-30': { market_value: 1000, acquisition_cost: 900 } } }, { id: 'bank', type: 'bank', initial_balance: 100 }];
		const rows = [transaction('buy', { type: 'transfer', account_id: 'bank', to_account_id: 'inv', amount: 50, date: '2026-10-05', target_month: '2026-10' })];
		const history = buildAssetHistory({}, rows, accounts, { today: '2026-10-31', mode: 'month' });
		const last = history.points.at(-1);
		assert.equal(last.investment_acquisition_cost, 900);
		assert.equal(last.investment_valuation, 1050);
	});
});
