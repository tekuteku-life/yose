/**
 * Yoseatsume Kakeibo - Settings panel for keys, PIN, the GAS connection and passkeys.
 */

import { captureRenderSession, readInRenderSession } from './render_session.js';
import { encryptMasterKeysWithPin, exportKeyRaw, exportPrivateKeyPkcs8 } from '../crypto.js';

export function setupKeysAndPin(ctrl) {
	// Generate new key
	document.getElementById('btn-generate-key')?.addEventListener('click', async () => {
		if (confirm('新しいEd25519鍵ペアを生成しますか？\n（GAS側の USER_PUBLIC_KEYS の更新が必要になります）')) {
			await ctrl.authController.generateNewKeyPair();
		}
	});

	// Copy public key; notify only after the clipboard operation completes.
	document.getElementById('btn-copy-public-key')?.addEventListener('click', async () => {
		const txt = document.getElementById('txt-public-key');

		txt.select();
		try {
			if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
			await navigator.clipboard.writeText(txt.value);
			alert('公開鍵をクリップボードにコピーしました！');
		} catch (error) {
			alert('公開鍵をコピーできませんでした。選択されている公開鍵を手動でコピーしてください。');
		}
	});

	// PIN protection
	document.getElementById('btn-save-pin')?.addEventListener('click', async () => {
		const pinInput = document.getElementById('input-pin');
		const pin = pinInput.value;
		const root = document.getElementById('form-save-pin');
		const operation = ctrl.beginSettingsOperation(root, document.getElementById('btn-save-pin'));
		if (!operation) return;
		const valid = operation.valid;
		const dmk = ctrl.db.encryptionKey, privateKey = ctrl.authController.privateKey, publicKeyAtStart = ctrl.authController.publicKeyBase64;
		let dmkRaw, privPkcs8;
		try {
			if (!pin || pin.length < 4) { alert('PINコードは4桁以上を入力してください'); return; }
			if (!dmk || !privateKey) { alert('秘密鍵またはDB暗号化鍵がロードされていません。ロック中の場合は先に解除してください。'); return; }
			const expectedSecurityKeys = await ctrl.db.getSecurityKeyStates(['master_keys_package'], { isSessionValid: valid });
			if (!valid()) return;
			expectedSecurityKeys.public_key_base64 = { exists: true, value: publicKeyAtStart };
			dmkRaw = await exportKeyRaw(dmk);
			if (!valid()) return;
			privPkcs8 = await exportPrivateKeyPkcs8(privateKey);
			if (!valid()) return;
			const pkg = await encryptMasterKeysWithPin({ dmkRaw, privateKeyPkcs8: privPkcs8 }, pin);
			if (!valid()) return;
			await ctrl.db.saveSecurityKey('master_keys_package', pkg, { isSessionValid: valid, expectedSecurityKeys });
			if (!valid()) return;
			pinInput.value = '';
			ctrl.authController.updateKeyDisplay();
			alert('PINコードを正常に更新しました！\n秘密鍵およびDB暗号化鍵が新しいPINで保護されました。');
		} catch (error) { if (valid()) alert(`PIN更新に失敗しました: ${error.message}`); }
		finally { dmkRaw?.fill(0); privPkcs8?.fill(0); ctrl.endSettingsOperation(root, operation); }
	});

	document.getElementById('btn-lock-now')?.addEventListener('click', async () => {
		await ctrl.authController.lockPrivateKey();
	});
}

export function setupGasConnection(ctrl) {
	// Save GAS URL
	document.getElementById('input-gas-url')?.addEventListener('input', () => { ctrl.gasUrlDirty = true; ctrl.gasUrlGeneration++; });
	document.getElementById('btn-save-gas-url')?.addEventListener('click', async () => {
		const urlInput = document.getElementById('input-gas-url');
		const url = urlInput.value.trim();
		const generation = ctrl.gasUrlGeneration;
		const button = document.getElementById('btn-save-gas-url');
		const root = document.getElementById('details-gas-url');
		const operation = ctrl.beginSettingsOperation(root, button);
		if (!operation) return;
		const manager = ctrl.syncManager, valid = () => operation.valid() && ctrl.syncManager === manager;
		ctrl.savingGasUrl = true;
		try {
			await ctrl.db.setSetting('gas_url', url, { isSessionValid: valid });
			if (!valid()) return;
			manager.setGasUrl(url);
			if (ctrl.gasUrlGeneration === generation) { ctrl.gasUrlDirty = false; urlInput.value = url; }
			ctrl.gasUrlGeneration++;
			alert('GAS URLを保存しました');
		} catch (error) { if (valid()) alert(`GAS URLを保存できませんでした: ${error.message}`); }
		finally { if (ctrl.endSettingsOperation(root, operation)) ctrl.savingGasUrl = false; }
	});

	// Manual sync button
	document.getElementById('btn-manual-sync')?.addEventListener('click', async () => {
		await ctrl.coordinator.syncStatusController.handleManualSync();
	});
}

export function setupPasskeys(ctrl) {
	// Owner-controlled setup never sends registration requests to the public endpoint.
	document.getElementById('btn-show-gas-key-setup')?.addEventListener('click', () => {
		alert('GASを公開前に、公開鍵をコピーし、GASエディタの「プロジェクトの設定」→「スクリプト プロパティ」で USER_PUBLIC_KEYS に登録してください。鍵の更新もGAS管理画面で行います。');
	});

	// Toggle key details
	document.getElementById('btn-toggle-key-details')?.addEventListener('click', () => {
		const details = document.getElementById('key-mgmt-details');
		details.dataset.userOpened = 'true';
		details.style.display = details.style.display === 'none' ? 'block' : 'none';
	});

	// Register a verified credential and its optional device-local PRF key wrap together.
	document.getElementById('btn-register-webauthn')?.addEventListener('click', async () => {
		const pending = ctrl.authController.registerPasskey();
		const valid = captureRenderSession(ctrl.coordinator);
		try {
			const supportsUnlock = await pending;
			if (!valid()) return;
			alert(supportsUnlock ? 'パスキーを登録しました。次回からPINを入力せずに解除できます。' : 'パスキーを登録しました。この環境ではPRFに対応していないため、データの復号にはPINを使用します。');
			await ctrl.renderSettings({ isSessionValid: valid });
		} catch (error) { if (valid()) alert(`WebAuthn登録エラー: ${error.message}`); }
	});

	// WebAuthn Passkey clear / unregister
	document.getElementById('btn-clear-webauthn')?.addEventListener('click', async () => {
		const origin = captureRenderSession(ctrl.coordinator);
		if (!origin()) return;
		if (!confirm('登録済みのWebAuthn (Passkey) 連携を解除しますか？\n（解除後もPINコードによるロック解除は継続して利用可能です）')) {
			return;
		}
		if (!origin()) return;
		const publicKeyAtStart = ctrl.authController.publicKeyBase64;
		ctrl.authController.beginAuthentication();
		const valid = captureRenderSession(ctrl.coordinator);
		if (!valid()) return;
		try {
			const expectedSecurityKeys = await ctrl.db.getSecurityKeyStates(['master_keys_package', 'webauthn_credential', 'webauthn_vault'], { isSessionValid: valid });
			if (!valid()) return;
			expectedSecurityKeys.public_key_base64 = { exists: true, value: publicKeyAtStart };
			await ctrl.db.putSecurityKeys({}, valid, { expectedSecurityKeys, deleteKeys: ['webauthn_credential', 'webauthn_vault'] });
			if (!valid()) return;
			const config = await readInRenderSession(valid, () => ctrl.db.getMasterConfig());
			if (!valid()) return;
			if (config && config.synced_passkey_bundle) {
				await ctrl.db.mutateMasterConfig(current => { delete current.synced_passkey_bundle; return current; }, { isSessionValid: valid });
				if (!valid()) return;
			}
			alert('WebAuthn連携を解除しました');
			await ctrl.renderSettings({ isSessionValid: valid });
		} catch (err) {
			if (valid()) alert(`WebAuthn解除エラー: ${err.message}`);
		}
	});
}
