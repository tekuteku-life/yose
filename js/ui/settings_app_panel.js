/**
 * Yoseatsume Kakeibo - Settings panel for app version updates and the theme preference.
 */

import { CURRENT_APP_VERSION, checkAppVersion, purgeAppCacheAndReload } from '../version.js';

export function setupAppUpdate(ctrl) {
	// App Version & Forced Update Management
	const badgeVer = document.getElementById('badge-current-version');
	badgeVer.textContent = `v${CURRENT_APP_VERSION}`;

	const updateStatus = document.getElementById('update-status-msg');

	document.getElementById('btn-check-app-update')?.addEventListener('click', async () => {
		updateStatus.style.display = 'block';
		updateStatus.style.backgroundColor = 'var(--bg-card)';
		updateStatus.style.border = '1px solid var(--border)';
		updateStatus.style.color = 'var(--text-main)';
		updateStatus.textContent = '🔄 サーバー上のバージョンを確認中...';

		if (typeof navigator !== 'undefined' && !navigator.onLine) {
			updateStatus.style.backgroundColor = '#fff3cd';
			updateStatus.style.color = '#856404';
			updateStatus.style.border = '1px solid #ffeeba';
			updateStatus.textContent = '⚠️ オフラインのため確認できません。ネットワーク接続を確認してください。';
			return;
		}

		// checkAppVersion reports every fetch failure as res.error, so nothing here needs a catch.
		const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
		const timeoutId = controller ? setTimeout(() => controller.abort(), 5000) : null;
		const res = await checkAppVersion({
			currentVersion: CURRENT_APP_VERSION,
			isOnline: true,
			suppressRepeatedPrompt: false,
			sessionStorage: typeof sessionStorage !== 'undefined' ? sessionStorage : null,
			fetchFn: (url, opts) => fetch(url, { ...opts, signal: controller?.signal })
		});
		if (timeoutId) clearTimeout(timeoutId);

		if (res.updateAvailable) {
			ctrl.coordinator.availableUpdateVersion = res.serverVersion;
			updateStatus.style.backgroundColor = '#d4edda';
			updateStatus.style.color = '#155724';
			updateStatus.style.border = '1px solid #c3e6cb';
			updateStatus.textContent = `🚀 新しいバージョン (v${res.serverVersion}) が利用可能です！`;
			ctrl.coordinator.showUpdateModal(res.serverVersion);
		} else if (res.error) {
			updateStatus.style.backgroundColor = '#f8d7da';
			updateStatus.style.color = '#721c24';
			updateStatus.style.border = '1px solid #f5c6cb';
			updateStatus.textContent = `⚠️ バージョン確認エラー: ${res.error}`;
		} else {
			updateStatus.style.backgroundColor = '#d4edda';
			updateStatus.style.color = '#155724';
			updateStatus.style.border = '1px solid #c3e6cb';
			updateStatus.textContent = `✅ お使いのアプリは最新バージョン (v${CURRENT_APP_VERSION}) です。`;
		}
	});

	document.getElementById('btn-force-cache-clear')?.addEventListener('click', async () => {
		if (confirm('キャッシュストレージを全削除し、サーバーから最新版を強制再読み込みしますか？\n（IndexedDB内の家計データや認証鍵は保持されます）')) {
			ctrl.coordinator.allowNavigation = true;
			await purgeAppCacheAndReload({
				caches: typeof caches !== 'undefined' ? caches : null,
				swRegistration: ctrl.coordinator.swRegistration,
				sessionStorage: typeof sessionStorage !== 'undefined' ? sessionStorage : null,
				targetVersion: CURRENT_APP_VERSION,
				location: window.location
			});
		}
	});

	// Update modal action buttons
	document.getElementById('btn-confirm-app-update')?.addEventListener('click', async () => {
		ctrl.coordinator.allowNavigation = true;
		await purgeAppCacheAndReload({
			caches: typeof caches !== 'undefined' ? caches : null,
			swRegistration: ctrl.coordinator.swRegistration,
			sessionStorage: typeof sessionStorage !== 'undefined' ? sessionStorage : null,
			targetVersion: ctrl.coordinator.availableUpdateVersion || CURRENT_APP_VERSION,
			location: window.location
		});
	});

	document.getElementById('btn-dismiss-app-update')?.addEventListener('click', () => {
		ctrl.coordinator.hideUpdateModal();
	});

	document.getElementById('btn-close-app-update-modal')?.addEventListener('click', () => {
		ctrl.coordinator.hideUpdateModal();
	});
}

export function setupTheme(ctrl) {
	// Theme Preference Change (Requirement 3.24)
	document.querySelectorAll('input[name="theme-preference"]').forEach(radio => {
		radio.addEventListener('change', async (e) => {
			if (e.target.checked) {
				await ctrl.coordinator.setTheme(e.target.value);
			}
		});
	});
}
