/**
 * Yoseatsume Kakeibo - Option labels shared by the master, input and edit forms.
 */

import { escapeHtml } from '../logic.js';

/** The escaped name, marked when the item is archived but still selectable. */
export function optionLabel(item) {
	return `${escapeHtml(item.name)}${item.is_archived ? '（アーカイブ済み）' : ''}`;
}

/** Keeps a saved id selectable after its item was removed from the settings. */
export function withUnknownOption(items, current) {
	return current && !items.some(item => item.id === current) ? [...items, { id: current, name: `不明な項目 (${current})`, is_archived: true }] : items;
}
