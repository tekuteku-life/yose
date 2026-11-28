/**
 * Yoseatsume Kakeibo - Yen amount formatting shared by every screen.
 * The locale is fixed so amounts read the same in every browser language.
 */

export function yen(value) {
	return `¥${value.toLocaleString('ja-JP')}`;
}

/** null and undefined mean "not calculated", never zero. */
export function yenOrUnknown(value) {
	return value == null ? '未算出' : yen(value);
}

/** A plus sign for zero and gains; losses keep the number's own minus sign (¥-1,234). */
export function signedYen(value) {
	return `${value >= 0 ? '+' : ''}${yen(value)}`;
}
