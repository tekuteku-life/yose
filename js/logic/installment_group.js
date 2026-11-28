/**
 * Yoseatsume Kakeibo - Recalculation of a prepaid / installment group after an edit (Requirement 3.22).
 */

/**
 * Applies an edit to the active records of one group and returns the changed records.
 * The given records are modified in place, so callers pass private copies.
 * @param {any[]} activeGroupTxs
 * @param {any} updates
 * @param {{ newTotalAmount?: number } | null} amountAdjustment
 * @param {any} editedTransaction
 * @param {string} [nowIso]
 * @returns {any[]}
 */
export function buildInstallmentGroupUpdate(activeGroupTxs, updates, amountAdjustment, editedTransaction, nowIso = new Date().toISOString()) {
	const paymentTx = activeGroupTxs.find(t => t.amortization_meta?.is_payment_record);
	const amortTxs = activeGroupTxs.filter(t => !t.amortization_meta?.is_payment_record && t.type === 'expense');

	let newTotal = amountAdjustment?.newTotalAmount;
	if (newTotal === undefined && paymentTx && updates.amount !== undefined) {
		newTotal = updates.amount;
	}
	if (newTotal === undefined && updates.total_amount !== undefined) {
		newTotal = updates.total_amount;
	}

	const cleanMemo = updates.memo !== undefined
		? String(updates.memo).replace(/^(\[(?:前払一括支払|前払分割\s*\d+\/\d+)\]\s*)+/, '')
		: undefined;

	const updatedTxs = [];

	if (paymentTx) {
		if (newTotal !== undefined) {
			paymentTx.amount = Math.round(Number(newTotal) || 0);
			paymentTx.tax_meta = null;
			// The payment record is identified by its amortization_meta, so the meta is always present.
			paymentTx.amortization_meta.total_amount = paymentTx.amount;
		}
		if (cleanMemo !== undefined) paymentTx.memo = `[前払一括支払] ${cleanMemo}`;
		if (updates.tags !== undefined) paymentTx.tags = Array.from(new Set([...updates.tags, '前払費用支払']));
		paymentTx.updated_at = nowIso;
		paymentTx.sync_status = 'unsynced';
		updatedTxs.push(paymentTx);
	}

	// With no monthly rows the loop below does nothing, so no separate guard is needed.
	const count = amortTxs.length;
	let monthlyBase = null;
	let remainder = 0;
	if (newTotal !== undefined) {
		monthlyBase = Math.floor(newTotal / count);
		remainder = newTotal - (monthlyBase * count);
	}

	// Sort by accounting month, falling back to the date for rows without one.
	const periodOf = tx => tx.target_month || tx.date || '';
	amortTxs.sort((a, b) => periodOf(a).localeCompare(periodOf(b)));

	for (let i = 0; i < amortTxs.length; i++) {
		const atx = amortTxs[i];
		if (monthlyBase !== null) {
			atx.amount = i === 0 ? monthlyBase + remainder : monthlyBase;
			atx.tax_meta = null;
			if (atx.amortization_meta) atx.amortization_meta.total_amount = newTotal;
		}
		if (updates.category_id !== undefined) atx.category_id = updates.category_id;
		if (updates.subcategory_id !== undefined) atx.subcategory_id = updates.subcategory_id;
		if (updates.actual_category_id !== undefined) atx.actual_category_id = updates.actual_category_id;
		if (updates.actual_subcategory_id !== undefined) atx.actual_subcategory_id = updates.actual_subcategory_id;
		if (cleanMemo !== undefined) atx.memo = cleanMemo;
		if (updates.tags !== undefined) atx.tags = updates.tags;
		atx.updated_at = nowIso;
		atx.sync_status = 'unsynced';
		updatedTxs.push(atx);
	}

	if (editedTransaction) {
		const target = updatedTxs.find(t => t.id === editedTransaction.id);
		if (target) Object.assign(target, editedTransaction);
	}
	for (const record of updatedTxs) {
		if (newTotal !== undefined && newTotal >= 0) record.amount_pending = false;
		if (updates.reclose_approved_months) record.reclose_approved_months = updates.reclose_approved_months;
	}
	return updatedTxs;
}
