/**
 * Yoseatsume Kakeibo - Summary monthly operations: recurring generation and month closing.
 */

import { captureRenderSession } from './render_session.js';
import { formatDate } from '../logic.js';

export async function handleGenerateRecurring(ctrl) {
	if (ctrl.generatingRecurring || ctrl.coordinator.isKeyLocked) return;
	const operation = ctrl.recurringOperation = (ctrl.recurringOperation || 0) + 1;
	const valid = captureRenderSession(ctrl.coordinator, () => operation === ctrl.recurringOperation);
	ctrl.generatingRecurring = true;
	const button = document.getElementById('btn-generate-recurring');
	button.disabled = true;
	try { await ctrl.generateRecurring(valid); }
	catch (error) { if (valid()) alert(`定期予定の生成に失敗しました: ${error.message}`); }
	finally { if (operation === ctrl.recurringOperation) { ctrl.generatingRecurring = false; button.disabled = false; } }
}

export function cancelRecurring(ctrl) {
	ctrl.recurringOperation = (ctrl.recurringOperation || 0) + 1;
	ctrl.generatingRecurring = false;
	const button = document.getElementById('btn-generate-recurring');
	button.disabled = false;
}

export async function generateRecurring(ctrl, isSessionValid = null) {
	const valid = captureRenderSession(ctrl.coordinator, isSessionValid);
	if (!valid()) return;
	const targetMonth = ctrl.coordinator.currentMonth;
	const config = await ctrl.db.getMasterConfig();
	if (!valid()) return;
	const { generated, skipped_count } = await ctrl.db.generateRecurringForMonth(targetMonth, config, { isSessionValid: valid });
	if (!valid()) return;
	if (generated.length === 0) {
		alert(`${targetMonth} の定期予定はすでに生成または入力済みであるか、対象ルールがありません。\n入力済みのため除外 ${skipped_count} 件`);
		return;
	}
	try { await ctrl.coordinator.refreshAfterTransactionChange({ isSessionValid: valid }); }
	catch (error) {
		if (valid()) alert(`定期予定 ${generated.length} 件は保存済みです。\n入力済みのため除外 ${skipped_count} 件\n表示の更新に失敗しました: ${error.message}`);
		return;
	}
	if (valid()) alert(`${generated.length} 件の定期予定（planned）を生成しました。\n入力済みのため除外 ${skipped_count} 件`);
}

export async function handleCloseMonth(ctrl) {
	const btn = document.getElementById('btn-close-month');
	if (ctrl.closingMonths || btn.disabled || ctrl.coordinator.isKeyLocked) return;
	ctrl.closingMonths = true;
	btn.disabled = true;
	const annual = ctrl.coordinator.analyticsGranularity === 'yearly';
	const year = ctrl.coordinator.selectedYear;
	const months = annual ? Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`) : [ctrl.coordinator.currentMonth];
	const completed = [];
	let submitted = false;
	let current = months[0];
	const authGeneration = ctrl.coordinator.authController.authGeneration;
	ctrl.closingAuthGeneration = authGeneration;
	const valid = captureRenderSession(ctrl.coordinator);
	const assertSession = () => {
		if (!valid()) throw new Error('認証状態が変更されました。ロックを解除して再実行してください。');
	};
	try {
		const plans = [];
		for (const month of months) {
			current = month;
			const records = await ctrl.db.getTransactions({ target_month: month });
			assertSession();
			if (records.some(tx => tx.amount_pending)) { alert(`${month}: 金額未入力の予定があります。金額を入力してから月締めしてください。`); return; }
			plans.push(records.filter(tx => tx.status === 'planned'));
		}
		if (annual) {
			const count = plans.reduce((sum, planned) => sum + planned.length, 0);
			const future = months.at(-1) > formatDate(new Date()).slice(0, 7) ? '\n未来の月も対象です。締めた月には定期予定を生成できなくなります。' : '';
			if (!confirm(`${year}年の12か月（${months[0]}〜${months.at(-1)}）を1月から順に月締めします。\n手元の未確定の予定 ${count} 件を確定します。締め済みの月は再締めします。${future}\n途中で失敗した場合、完了済みの月締めは保持されます。実行しますか？`)) return;
		} else if (plans[0].length && !confirm(`${months[0]} には未確定の予定が ${plans[0].length} 件あります。内容を確認して確定・月締めしますか？`)) return;
		for (const [index, month] of months.entries()) {
			current = month; assertSession();
			if (annual) btn.textContent = `🔒 ${month} を月締め中（${index + 1}/12）`;
			submitted = true;
			await ctrl.syncManager.closeMonth(month, { approvedPlanned: plans[index] });
			if (!valid()) return;
			completed.push(month);
		}
		alert(annual ? `${year}年の12か月の月締めが完了しました。アーカイブが保存されました。` : `${months[0]} の月締めが正常に完了しました！アーカイブが保存されました。`);
	} catch (error) {
		if (valid()) alert(annual ? `年の一括月締めに失敗しました。\n完了済み: ${completed.join('、') || 'なし'}\n停止した月: ${current}\n${error.message}\n停止した月のサーバー反映状況を同期で確認してから再実行してください。` : `月締めに失敗しました: ${error.message}`);
	} finally {
		if (submitted && valid()) {
			try { await ctrl.coordinator.refreshAllViews({ generateSettlements: false, isSessionValid: valid }); }
			catch (error) { if (valid()) alert(`月締めの処理結果は変更されませんが、表示更新に失敗しました。再表示してください: ${error.message}`); }
		}
		if (valid() && ctrl.closingAuthGeneration === authGeneration) {
			ctrl.closingMonths = false; ctrl.closingAuthGeneration = null;
			btn.disabled = false;
			ctrl.renderClosingAction();
		}
	}
}

export function cancelClosing(ctrl) {
	ctrl.closingMonths = false; ctrl.closingAuthGeneration = null;
	const btn = document.getElementById('btn-close-month');
	btn.disabled = false;
	ctrl.renderClosingAction();
}

export function renderClosingAction(ctrl) {
	if (ctrl.closingMonths) return;
	const annual = ctrl.coordinator.analyticsGranularity === 'yearly';
	document.getElementById('monthly-operations-title').textContent = annual ? '年次アクション' : '月次アクション';
	document.getElementById('btn-close-month').textContent = annual ? `🔒 ${ctrl.coordinator.selectedYear}年を一括月締めする (GASへ送信)` : '🔒 この月を月締めする (GASへ送信)';
	document.getElementById('closing-scope-notice').textContent = annual ? `${ctrl.coordinator.selectedYear}年の1〜12月が対象です。定期予定の生成は選択月のみが対象です。` : `${ctrl.coordinator.currentMonth} が月締め・定期予定生成の対象です。`;
}
