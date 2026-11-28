/**
 * Yoseatsume Kakeibo - Credit card auto settlement planning (Requirement 3.21).
 */

import { formatDate, calculateCreditCardDebitDate } from './date_utils.js';
import { createCreditCardSettlementTransaction } from './transaction_factory.js';

/**
 * Plans the settlement transfers that are due by `todayStr` and not yet recorded, without changing the inputs.
 * Each card is checked for its current and two previous billing cycles.
 * @param {any} config
 * @param {any[]} transactions
 * @param {string} todayStr
 * @returns {any[]}
 */
export function planCreditCardSettlements(config, transactions, todayStr) {
	if (!config || !Array.isArray(config.accounts)) return [];
	const creditCards = config.accounts.filter(a =>
		!a.is_archived &&
		a.type === 'credit_card' &&
		a.debit_account_id && config.accounts.some(paying => paying.id === a.debit_account_id && !paying.is_archived && ['bank', 'cash', 'asset'].includes(paying.type))
	);
	if (creditCards.length === 0) return [];

	const allTxs = transactions.filter(tx => !tx.is_deleted);
	const ids = new Set(transactions.map(tx => tx.id));
	const generatedSettlements = [];

	for (const card of creditCards) {
		const closingDay = card.closing_day || 15;
		const debitDay = card.debit_day || 10;
		const offset = card.debit_month_offset ?? 1;
		const debitAccountId = card.debit_account_id;

		const currentCycleInfo = calculateCreditCardDebitDate(todayStr, closingDay, debitDay, offset, config.holidays || []);

		// Check past 2 cycles and current cycle
		const prev1Date = new Date(currentCycleInfo.billingPeriodStart);
		prev1Date.setDate(prev1Date.getDate() - 1);
		const prev1 = calculateCreditCardDebitDate(formatDate(prev1Date), closingDay, debitDay, offset, config.holidays || []);
		const prev2Date = new Date(prev1.billingPeriodStart);
		prev2Date.setDate(prev2Date.getDate() - 1);
		const prev2 = calculateCreditCardDebitDate(formatDate(prev2Date), closingDay, debitDay, offset, config.holidays || []);

		for (const cycleInfo of [prev2, prev1, currentCycleInfo]) {
			if (todayStr < cycleInfo.debitDate) continue;

			// Check duplicate settlement
			const alreadySettled = allTxs.some(t =>
				!t.is_deleted &&
				t.type === 'transfer' &&
				t.to_account_id === card.id &&
				t.auto_settlement_meta?.card_id === card.id &&
				t.auto_settlement_meta?.billing_cycle === cycleInfo.billingCycle
			);
			if (alreadySettled) continue;

			// Sum expenses for that cycle
			const periodExpenses = allTxs.filter(t =>
				!t.is_deleted &&
				t.status === 'confirmed' && !t.amount_pending &&
				t.account_id === card.id &&
				t.type === 'expense' &&
				t.date >= cycleInfo.billingPeriodStart &&
				t.date <= cycleInfo.billingPeriodEnd
			);
			const totalAmount = periodExpenses.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

			if (totalAmount > 0) {
				const settlementTx = createCreditCardSettlementTransaction({
					payingAccountId: debitAccountId,
					creditCardId: card.id,
					amount: totalAmount,
					debitDate: cycleInfo.debitDate,
					billingCycle: cycleInfo.billingCycle,
					todayStr
				});
				if (ids.has(settlementTx.id)) continue;
				ids.add(settlementTx.id);
				allTxs.push(settlementTx);
				generatedSettlements.push(settlementTx);
			}
		}
	}
	return generatedSettlements;
}
