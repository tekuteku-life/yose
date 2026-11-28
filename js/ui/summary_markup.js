/**
 * Yoseatsume Kakeibo - Markup shared by the summary views. Callers escape user text before passing it in.
 */

import { signedYen, yen } from '../logic.js';

const STAT_CARDS = [['label-stat-income', 'stat-income'], ['label-stat-expense', 'stat-expense'], ['label-stat-net', 'stat-net-income'], ['label-stat-savings-rate', 'stat-confirmed-balance']];

/** Sets the four cash-flow cards in order: income, expense, net and the balance or savings-rate card. */
export function setStatCards(cards) {
	cards.forEach(([label, value], index) => {
		const [labelId, valueId] = STAT_CARDS[index];
		document.getElementById(labelId).textContent = label;
		document.getElementById(valueId).textContent = value;
	});
}

export function summaryTable(headers, rows) {
	return `<table class="summary-table"><thead><tr>${headers.map(header => `<th>${header}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
}

/** A signed amount, green for zero and gains and red for losses. */
export function signedAmountCell(value) {
	return `<td style="font-weight: 600; color: ${value >= 0 ? '#10b981' : 'var(--danger)'};">${signedYen(value)}</td>`;
}

export function emptyState(message) {
	return `<div style="color: var(--text-muted); padding: 12px; text-align: center;">${message}</div>`;
}

/** A row that opens the transaction list filtered by `attribute`; `target` names what is filtered (タグ, 口座). */
export function drillItem(attribute, target, title, meta, amounts) {
	return `<div class="tx-item clickable" ${attribute} title="タッチしてこの${target}の明細一覧を表示"><div class="tx-info"><span class="tx-title">${title} <span style="font-size: 0.75rem; color: var(--text-muted);">🔍</span></span><span class="tx-meta">${meta}</span></div><div style="text-align: right;">${amounts}</div></div>`;
}

export function expenseAndNet(expense, net) {
	return `<div style="font-weight: 700; color: var(--danger);">支出: ${yen(expense)}</div><div style="font-size: 0.8rem; color: ${net >= 0 ? 'var(--success)' : 'var(--danger)'};">差引: ${yen(net)}</div>`;
}
