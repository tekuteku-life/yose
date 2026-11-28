import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildInstallmentGroupUpdate } from '../../js/logic/installment_group.js';

const NOW = '2026-10-20T00:00:00.000Z';
const payment = (extra = {}) => ({ id: 'pay', type: 'transfer', amount: 300, memo: '[前払一括支払] 保険', tags: ['前払費用支払'], amortization_meta: { is_payment_record: true, total_amount: 300 }, ...extra });
const month = (id, target_month, extra = {}) => ({ id, type: 'expense', amount: 100, target_month, date: target_month ? `${target_month}-01` : undefined, memo: '[前払分割 1/3] 保険', amortization_meta: { total_amount: 300 }, ...extra });

describe('buildInstallmentGroupUpdate', () => {
	it('spreads a new total over the monthly rows by accounting month, putting the remainder first', () => {
		const rows = [month('m3', '2026-12'), payment(), month('m1', '2026-10'), month('m2', '2026-11')];
		const updated = buildInstallmentGroupUpdate(rows, { memo: '[前払分割 2/3] 火災保険', tags: ['保険'] }, { newTotalAmount: 1000 }, null, NOW);
		assert.deepEqual(updated.map(tx => [tx.id, tx.amount]), [['pay', 1000], ['m1', 334], ['m2', 333], ['m3', 333]]);
		assert.equal(updated[0].memo, '[前払一括支払] 火災保険'); assert.deepEqual(updated[0].tags, ['保険', '前払費用支払']);
		assert.ok(updated.slice(1).every(tx => tx.memo === '火災保険' && tx.amortization_meta.total_amount === 1000 && tx.updated_at === NOW && tx.sync_status === 'unsynced' && tx.amount_pending === false));
		assert.equal(updated[0].amortization_meta.total_amount, 1000);
	});

	it('accepts a zero total and treats a non-numeric payment total as zero', () => {
		assert.deepEqual(buildInstallmentGroupUpdate([payment(), month('m1', '2026-10')], {}, { newTotalAmount: 0 }, null, NOW).map(tx => tx.amount), [0, 0]);
		assert.equal(buildInstallmentGroupUpdate([payment()], { amount: 'unknown' }, null, null, NOW)[0].amount, 0);
	});

	it('orders legacy rows without an accounting month by date, and rows with neither first', () => {
		const rows = [month('dated', undefined, { date: '2026-11-05' }), month('month', '2026-10'), month('neither', undefined, { date: undefined })];
		assert.deepEqual(buildInstallmentGroupUpdate(rows, { category_id: 'cat_insurance' }, null, null, NOW).map(tx => tx.id), ['neither', 'month', 'dated']);
	});

	it('applies the edited record only when it belongs to the updated rows', () => {
		const rows = [payment(), month('m1', '2026-10')];
		assert.equal(buildInstallmentGroupUpdate(structuredClone(rows), {}, null, { id: 'm1', memo: '手動修正' }, NOW)[1].memo, '手動修正');
		const outside = buildInstallmentGroupUpdate(structuredClone(rows), {}, null, { id: 'elsewhere', memo: '別の明細' }, NOW);
		assert.ok(outside.every(tx => tx.memo !== '別の明細'));
	});
});
