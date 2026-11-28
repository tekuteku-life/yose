import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { signedYen, yen, yenOrUnknown } from '../../js/logic/format.js';
import { formatDoughnutTooltipLabel } from '../../js/logic/aggregator.js';

describe('yen formatting', () => {
	it('writes yen with Japanese digit grouping whatever the runtime locale', () => {
		assert.equal(yen(1234567), '¥1,234,567');
		assert.equal(yen(0), '¥0');
		assert.equal(yen(-85000), '¥-85,000');
		// The grouping must not follow the runtime's default locale.
		const original = Number.prototype.toLocaleString;
		Number.prototype.toLocaleString = function (locale, ...rest) { return original.call(this, locale ?? 'de-DE', ...rest); };
		try { assert.equal(yen(1234567), '¥1,234,567'); }
		finally { Number.prototype.toLocaleString = original; }
	});

	it('shows 未算出 for null and undefined but formats zero', () => {
		assert.equal(yenOrUnknown(null), '未算出');
		assert.equal(yenOrUnknown(undefined), '未算出');
		assert.equal(yenOrUnknown(0), '¥0');
		assert.equal(yenOrUnknown(4200), '¥4,200');
	});

	it('marks zero and gains with a plus and keeps the minus sign of losses', () => {
		assert.equal(signedYen(0), '+¥0');
		assert.equal(signedYen(1500), '+¥1,500');
		assert.equal(signedYen(-1500), '¥-1,500');
	});

	it('formats the doughnut tooltip amount with the same helper', () => {
		assert.equal(formatDoughnutTooltipLabel('食費', 45000, [45000, 95000]), '食費: ¥45,000 (32.1%)');
	});
});
