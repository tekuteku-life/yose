/**
 * Yoseatsume Kakeibo - Readers for stored monthly summaries of closed months.
 * Category amounts may be a number or an object from an older format; `total` wins over `confirmed`, so a stored 0 stays 0.
 * Stored summaries pass the data-integrity check, so every amount read here is already a finite number.
 */

export function historicalCategoryAmount(value) {
	return typeof value === 'number' ? value : Number(value?.total ?? value?.confirmed ?? 0);
}

export function historicalIncome(summary) {
	return Number(summary?.income_total ?? summary?.income_confirmed ?? summary?.total_income ?? 0);
}

export function historicalExpense(summary) {
	return Number(summary?.expense_total ?? summary?.expense_confirmed ?? summary?.total_expense ?? 0);
}
